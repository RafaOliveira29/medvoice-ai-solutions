import hashlib
import importlib
import logging
import sys
import types
from pathlib import Path
from typing import Any, Callable, Optional
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from app.database import SessionLocal, engine
from app.exceptions import FalhaNaIA
from app.main import app, ciclo_de_vida
from app.models.consultation import LAUDO_MAXIMO
from app.models.enums import CausaErroProcessamento, StatusConsulta
from app.repositories.consultation import ConsultationRepository
from app.schemas.consultation import ConsultationInternalUpdate, VerificacaoLaudo
from app.schemas.me import MeConsultationResponse
from app.services.consultation import ConsultationService

BACKEND_DIR = Path(__file__).resolve().parents[1]
TEXTO_TRANSCRITO = "Paciente relata dor de cabeça há três dias."
BLOB_SINTETICO = b"nao-e-audio"
VERIFICACAO_SEM_APOIO = {"apoiado": False, "secoes_sem_apoio": ["conduta"], "numeros_sem_apoio": ["500"]}

def create_consultation(cliente_medico: TestClient) -> int:
    patient = cliente_medico.post("/patients/", json={"name": "Paciente Consulta", "email": "consulta@teste.com"})
    return cliente_medico.post("/consultations/", json={"paciente_id": patient.json()["id"]}).json()["id"]

def status_no_banco(consultation_id: int) -> Optional[str]:
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT status FROM consultations WHERE id = :id"), {"id": consultation_id}
        ).scalar_one()

def falha_no_banco(consultation_id: int) -> tuple[Optional[str], Optional[str], Optional[str]]:
    with engine.connect() as connection:
        return tuple(
            connection.execute(
                text("SELECT status, erro_detalhe, transcricao FROM consultations WHERE id = :id"),
                {"id": consultation_id},
            ).one()
        )

def pacote_substituto(monkeypatch: pytest.MonkeyPatch, pacote: str) -> types.ModuleType:
    # o __init__ real importa whisper/genai no topo: o substituto reaproveita a pasta e carrega só o base.py (as ABCs)
    substituto = types.ModuleType(f"app.services.{pacote}")
    substituto.__path__ = [str(BACKEND_DIR / "app" / "services" / pacote)]
    monkeypatch.setitem(sys.modules, f"app.services.{pacote}", substituto)
    return substituto

def preparar_pipeline_sem_ia(
    monkeypatch: pytest.MonkeyPatch,
    pasta_de_audios: Path,
    erro_na_transcricao: Optional[Exception] = None,
    erro_no_laudo: Optional[Exception] = None,
    laudo_gerado: Optional[str] = None,
    verificacao: Optional[dict[str, Any]] = None,
    durante_o_laudo: Optional[Callable[[], None]] = None,
) -> None:
    transcricao = pacote_substituto(monkeypatch, "transcription")
    laudo = pacote_substituto(monkeypatch, "report")
    base_da_transcricao = importlib.import_module("app.services.transcription.base")
    base_do_laudo = importlib.import_module("app.services.report.base")

    class TranscricaoFalsa(base_da_transcricao.BaseTranscriptionService):
        def transcribe(self, audio_path: str) -> str:
            if erro_na_transcricao is not None:
                raise erro_na_transcricao
            if not (Path(audio_path).is_file() and Path(audio_path).parent == pasta_de_audios.resolve()):
                raise RuntimeError("a transcrição não recebeu o arquivo gravado na pasta de áudios")
            return TEXTO_TRANSCRITO

    class LaudoFalso(base_do_laudo.BaseReportService):
        def generate_report(
            self, transcription: str, patient_info: Optional[dict] = None
        ) -> base_do_laudo.LaudoComVerificacao:
            if durante_o_laudo is not None:
                durante_o_laudo()
            if erro_no_laudo is not None:
                raise erro_no_laudo
            return base_do_laudo.LaudoComVerificacao(
                texto=laudo_gerado if laudo_gerado is not None else f"### Conduta\n{transcription}",
                verificacao=VerificacaoLaudo(**verificacao) if verificacao is not None else None,
            )

    transcricao.get_transcription_service = TranscricaoFalsa
    laudo.get_report_service = LaudoFalso

def enviar_audio(cliente_medico: TestClient, consultation_id: int) -> object:
    return cliente_medico.post(
        f"/consultations/{consultation_id}/audio", files={"file": ("gravacao.webm", BLOB_SINTETICO, "audio/webm")}
    )

def test_status_fora_do_vocabulario_e_recusado_pelo_update_interno() -> None:
    with pytest.raises(ValidationError):
        ConsultationInternalUpdate(status="banana")

def test_put_publico_ignora_status_transcricao_e_audio(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)
    # em processamento, o laudo enviado é só revisão: o status que vale é o do banco
    with engine.begin() as connection:
        connection.execute(text("UPDATE consultations SET status = 'processando' WHERE id = :id"), {"id": consultation_id})

    response = cliente_medico.put(
        f"/consultations/{consultation_id}",
        json={"status": "finalizada", "transcricao": "inventada", "audio_path": "outro.webm", "laudo": "revisado"},
    )

    assert response.status_code == 200
    assert response.json()["status"] == StatusConsulta.PROCESSANDO.value
    assert response.json()["transcricao"] is None
    assert response.json()["audio_path"] is None
    assert response.json()["laudo"] == "revisado"
    assert status_no_banco(consultation_id) == StatusConsulta.PROCESSANDO.value

def laudo_e_liberacao_no_banco(consultation_id: int) -> tuple[Optional[int], Optional[object]]:
    with engine.connect() as connection:
        return tuple(
            connection.execute(
                text("SELECT length(laudo), liberado_em FROM consultations WHERE id = :id"), {"id": consultation_id}
            ).one()
        )

def test_put_aceita_o_laudo_no_teto(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    response = cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": "A" * LAUDO_MAXIMO})

    assert response.status_code == 200
    assert laudo_e_liberacao_no_banco(consultation_id)[0] == LAUDO_MAXIMO

def test_put_recusa_o_laudo_acima_do_teto_sem_gravar_nem_repetir_o_valor(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)
    assert cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": "anterior"}).status_code == 200

    response = cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": "A" * (LAUDO_MAXIMO + 1)})

    assert response.status_code == 422
    erro = response.json()["detail"][0]
    assert erro["msg"] == "O laudo passa do limite de 100.000 caracteres e não foi salvo."
    assert "input" not in erro
    assert "AAAA" not in response.text
    assert laudo_e_liberacao_no_banco(consultation_id)[0] == len("anterior")

def test_put_sem_laudo_acima_do_teto_continua_valendo(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    sem_valor = cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": None})
    so_receitas = cliente_medico.put(f"/consultations/{consultation_id}", json={"prescription_ids": []})

    assert sem_valor.status_code == 200
    assert so_receitas.status_code == 200

def test_pipeline_grava_inteiro_o_laudo_que_estouraria_o_indice_e_termina_finalizado(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    laudo_gigante = " ".join(hashlib.md5(str(indice).encode()).hexdigest() for indice in range(50_000))
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, laudo_gerado=laudo_gigante)
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)

    assert falha_no_banco(consultation_id) == ("finalizada", None, TEXTO_TRANSCRITO)
    assert laudo_e_liberacao_no_banco(consultation_id) == (len(laudo_gigante), None)

def test_laudo_gerado_acima_do_teto_so_volta_a_ser_salvo_encurtado_e_as_receitas_continuam_valendo(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, laudo_gerado="A" * (LAUDO_MAXIMO + 1))
    consultation_id = create_consultation(cliente_medico)
    enviar_audio(cliente_medico, consultation_id)

    igual = cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": "A" * (LAUDO_MAXIMO + 1)})
    so_receitas = cliente_medico.put(f"/consultations/{consultation_id}", json={"prescription_ids": []})
    encurtado = cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": "A" * LAUDO_MAXIMO})

    assert igual.status_code == 422
    assert so_receitas.status_code == 200
    assert encurtado.status_code == 200
    assert laudo_e_liberacao_no_banco(consultation_id)[0] == LAUDO_MAXIMO

def test_status_e_gravado_pelo_valor_do_enum(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    with SessionLocal() as db:
        ConsultationService(db).atualizar_processamento(
            consultation_id, ConsultationInternalUpdate(status=StatusConsulta.FINALIZADA)
        )

    assert status_no_banco(consultation_id) == "finalizada"

def test_banco_recusa_status_concluida(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    with pytest.raises(IntegrityError, match="ck_consultations_status"):
        with engine.begin() as connection:
            connection.execute(
                text("UPDATE consultations SET status = 'concluída' WHERE id = :id"), {"id": consultation_id}
            )

def test_criar_consulta_ignora_status_e_laudo_enviados(cliente_medico: TestClient) -> None:
    patient = cliente_medico.post("/patients/", json={"name": "Paciente", "email": "p@teste.com"}).json()

    response = cliente_medico.post(
        "/consultations/", json={"paciente_id": patient["id"], "status": "finalizada", "laudo": "x"}
    )

    assert response.status_code == 201
    assert response.json()["status"] == StatusConsulta.PENDENTE.value
    assert response.json()["laudo"] is None
    assert status_no_banco(response.json()["id"]) == StatusConsulta.PENDENTE.value

def test_upload_e_pipeline_gravam_status_transcricao_e_laudo_sem_ia_real(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios)
    consultation_id = create_consultation(cliente_medico)

    upload = enviar_audio(cliente_medico, consultation_id)
    final = cliente_medico.get(f"/consultations/{consultation_id}").json()

    assert upload.status_code == 200
    assert upload.json()["status"] == StatusConsulta.PROCESSANDO.value
    assert final["status"] == StatusConsulta.FINALIZADA.value
    assert final["transcricao"] == TEXTO_TRANSCRITO
    assert final["laudo"] == f"### Conduta\n{TEXTO_TRANSCRITO}"
    assert status_no_banco(consultation_id) == "finalizada"
    assert [arquivo.read_bytes() for arquivo in pasta_de_audios.iterdir()] == [BLOB_SINTETICO]
    assert "whisper" not in sys.modules
    assert "google.generativeai" not in sys.modules

def verificacao_no_banco(consultation_id: int) -> Optional[dict[str, Any]]:
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT verificacao_laudo FROM consultations WHERE id = :id"), {"id": consultation_id}
        ).scalar_one()

def test_pipeline_grava_a_verificacao_do_laudo_e_a_equipe_a_recebe(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, verificacao=VERIFICACAO_SEM_APOIO)
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)
    final = cliente_medico.get(f"/consultations/{consultation_id}").json()
    da_ficha = cliente_medico.get(f"/patients/{final['paciente_id']}/consultations").json()

    assert final["verificacao_laudo"] == VERIFICACAO_SEM_APOIO
    assert [consulta["verificacao_laudo"] for consulta in da_ficha] == [VERIFICACAO_SEM_APOIO]
    assert verificacao_no_banco(consultation_id) == VERIFICACAO_SEM_APOIO

def test_consulta_sem_laudo_da_ia_vem_sem_verificacao_e_o_portal_nunca_a_recebe(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    resposta = cliente_medico.get(f"/consultations/{consultation_id}").json()

    assert resposta["verificacao_laudo"] is None
    assert "verificacao_laudo" not in MeConsultationResponse.model_fields

def test_medico_salvar_o_laudo_zera_a_verificacao_e_mexer_so_nas_receitas_nao(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, verificacao=VERIFICACAO_SEM_APOIO)
    consultation_id = create_consultation(cliente_medico)
    enviar_audio(cliente_medico, consultation_id)

    so_receitas = cliente_medico.put(f"/consultations/{consultation_id}", json={"prescription_ids": []})
    salvo = cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": "### Conduta\nRevisado"})

    assert so_receitas.json()["verificacao_laudo"] == VERIFICACAO_SEM_APOIO
    assert salvo.status_code == 200
    assert salvo.json()["verificacao_laudo"] is None
    assert verificacao_no_banco(consultation_id) is None

def test_audio_novo_zera_a_verificacao_mesmo_se_o_novo_laudo_falhar(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, verificacao=VERIFICACAO_SEM_APOIO)
    consultation_id = create_consultation(cliente_medico)
    enviar_audio(cliente_medico, consultation_id)
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, erro_no_laudo=FalhaNaIA(CausaErroProcessamento.LAUDO))

    enviar_audio(cliente_medico, consultation_id)

    assert falha_no_banco(consultation_id)[:2] == ("erro_processamento", "laudo")
    assert verificacao_no_banco(consultation_id) is None

def test_falha_no_pipeline_grava_erro_de_processamento(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, erro_na_transcricao=RuntimeError("falha simulada"))
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)

    assert status_no_banco(consultation_id) == StatusConsulta.ERRO_PROCESSAMENTO.value
    assert "whisper" not in sys.modules
    assert "google.generativeai" not in sys.modules

@pytest.mark.parametrize(
    ("erro_na_transcricao", "erro_no_laudo", "causa"),
    [
        (FalhaNaIA(CausaErroProcessamento.AUDIO_ILEGIVEL), None, CausaErroProcessamento.AUDIO_ILEGIVEL),
        (RuntimeError("falha simulada"), None, CausaErroProcessamento.TRANSCRICAO),
        (None, FalhaNaIA(CausaErroProcessamento.LAUDO_COTA), CausaErroProcessamento.LAUDO_COTA),
        (None, FalhaNaIA(CausaErroProcessamento.LAUDO_TEMPO_ESGOTADO), CausaErroProcessamento.LAUDO_TEMPO_ESGOTADO),
        (None, ValueError("falha simulada"), CausaErroProcessamento.LAUDO),
    ],
)
def test_falha_no_pipeline_grava_a_causa_e_a_api_a_devolve(
    cliente_medico: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    pasta_de_audios: Path,
    erro_na_transcricao: Optional[Exception],
    erro_no_laudo: Optional[Exception],
    causa: CausaErroProcessamento,
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, erro_na_transcricao, erro_no_laudo)
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)
    final = cliente_medico.get(f"/consultations/{consultation_id}").json()

    assert final["status"] == StatusConsulta.ERRO_PROCESSAMENTO.value
    assert final["erro_detalhe"] == causa.value
    assert "whisper" not in sys.modules
    assert "google.generativeai" not in sys.modules

def test_a_transcricao_fica_gravada_e_na_resposta_antes_do_laudo_com_a_consulta_processando(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    vistos: list[tuple[Any, ...]] = []

    def conferir_durante_o_laudo() -> None:
        lida = cliente_medico.get(f"/consultations/{consultation_id}")
        vistos.append((*falha_no_banco(consultation_id), lida.status_code, lida.json()["status"], lida.json()["transcricao"], lida.json()["laudo"]))

    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, durante_o_laudo=conferir_durante_o_laudo)
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)

    assert vistos == [("processando", None, TEXTO_TRANSCRITO, 200, "processando", TEXTO_TRANSCRITO, None)]
    assert falha_no_banco(consultation_id) == ("finalizada", None, TEXTO_TRANSCRITO)

def test_falha_ao_gravar_a_transcricao_encerra_em_erro_de_banco_sem_chamar_o_gemini(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    chamadas_ao_laudo: list[bool] = []
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, durante_o_laudo=lambda: chamadas_ao_laudo.append(True))
    gravar_de_verdade = ConsultationService.atualizar_processamento

    def gravacao_da_transcricao_falha(
        self: ConsultationService, consultation_id: int, dados: ConsultationInternalUpdate
    ) -> None:
        if dados.status is None:
            raise RuntimeError("gravação interrompida")
        gravar_de_verdade(self, consultation_id, dados)

    monkeypatch.setattr(ConsultationService, "atualizar_processamento", gravacao_da_transcricao_falha)
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)

    assert chamadas_ao_laudo == []
    assert falha_no_banco(consultation_id) == ("erro_processamento", "banco", TEXTO_TRANSCRITO)

def test_falha_no_laudo_guarda_a_transcricao_ja_feita(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, erro_no_laudo=FalhaNaIA(CausaErroProcessamento.LAUDO_COTA))
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)

    assert falha_no_banco(consultation_id) == ("erro_processamento", "laudo_cota", TEXTO_TRANSCRITO)

def test_transacao_abortada_pelo_banco_e_desfeita_antes_de_gravar_a_falha(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios)
    gravar_de_verdade = ConsultationService.atualizar_processamento
    tentativas: list[ConsultationInternalUpdate] = []

    def gravacao_do_laudo_aborta_a_transacao(
        self: ConsultationService, consultation_id: int, dados: ConsultationInternalUpdate
    ) -> None:
        tentativas.append(dados)
        if dados.laudo is not None:
            self.repository.db.execute(text("SELECT 1 / 0"))
        gravar_de_verdade(self, consultation_id, dados)

    monkeypatch.setattr(ConsultationService, "atualizar_processamento", gravacao_do_laudo_aborta_a_transacao)
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)

    assert [(dados.transcricao, dados.laudo is not None, dados.status) for dados in tentativas] == [
        (TEXTO_TRANSCRITO, False, None),
        (TEXTO_TRANSCRITO, True, StatusConsulta.FINALIZADA),
        (TEXTO_TRANSCRITO, False, StatusConsulta.ERRO_PROCESSAMENTO),
    ]
    assert falha_no_banco(consultation_id) == ("erro_processamento", "banco", TEXTO_TRANSCRITO)

def test_gravacao_da_falha_que_tambem_falha_nao_derruba_a_tarefa_e_fica_no_log(
    cliente_medico: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    pasta_de_audios: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios)

    def banco_fora_do_ar(self: ConsultationService, consultation_id: int, dados: ConsultationInternalUpdate) -> None:
        raise OperationalError("UPDATE consultations", {}, ConnectionError())

    consultation_id = create_consultation(cliente_medico)
    with SessionLocal() as db:
        ConsultationService(db).atualizar_processamento(
            consultation_id, ConsultationInternalUpdate(audio_path="gravacao.webm", status=StatusConsulta.PROCESSANDO)
        )
    monkeypatch.setattr(ConsultationService, "atualizar_processamento", banco_fora_do_ar)
    caplog.set_level(logging.INFO, logger="app")

    with SessionLocal() as db:
        ConsultationService(db).process_consultation_data(consultation_id)

    assert status_no_banco(consultation_id) == StatusConsulta.PROCESSANDO.value
    assert f"A consulta {consultation_id} ficou sem o registro da falha" in caplog.text

def test_log_da_falha_traz_o_id_e_a_causa_sem_a_mensagem_nem_o_dado_clinico(
    cliente_medico: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    pasta_de_audios: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, erro_no_laudo=ValueError("trecho do prompt do gemini"))
    consultation_id = create_consultation(cliente_medico)
    caplog.set_level(logging.INFO, logger="app")

    enviar_audio(cliente_medico, consultation_id)
    log = caplog.text

    assert f"Falha no processamento da consulta {consultation_id}: causa=laudo, tipo=ValueError" in log
    assert "trecho do prompt" not in log
    assert TEXTO_TRANSCRITO not in log
    assert "Traceback" not in log

def test_audio_novo_apaga_a_causa_da_falha_anterior(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios, erro_na_transcricao=RuntimeError("falha simulada"))
    consultation_id = create_consultation(cliente_medico)
    enviar_audio(cliente_medico, consultation_id)

    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios)
    upload = enviar_audio(cliente_medico, consultation_id)
    final = cliente_medico.get(f"/consultations/{consultation_id}").json()

    assert upload.json()["erro_detalhe"] is None
    assert final["status"] == StatusConsulta.FINALIZADA.value
    assert final["erro_detalhe"] is None

def test_banco_recusa_causa_fora_do_vocabulario(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    with pytest.raises(IntegrityError, match="ck_consultations_erro_detalhe"):
        with engine.begin() as connection:
            connection.execute(
                text("UPDATE consultations SET erro_detalhe = 'desconhecida' WHERE id = :id"), {"id": consultation_id}
            )

def test_inicio_do_servidor_encerra_so_as_consultas_em_processamento(cliente_medico: TestClient) -> None:
    patient = cliente_medico.post("/patients/", json={"name": "Paciente Varredura", "email": "varredura@teste.com"})
    situacoes = {
        "pendente": {},
        "processando": {"status": StatusConsulta.PROCESSANDO},
        "finalizada": {"status": StatusConsulta.FINALIZADA},
        "erro": {"status": StatusConsulta.ERRO_PROCESSAMENTO, "erro_detalhe": CausaErroProcessamento.LAUDO},
    }
    ids = {}
    for nome, dados in situacoes.items():
        ids[nome] = cliente_medico.post("/consultations/", json={"paciente_id": patient.json()["id"]}).json()["id"]
        with SessionLocal() as db:
            ConsultationService(db).atualizar_processamento(ids[nome], ConsultationInternalUpdate(**dados))
    app_de_teste = FastAPI(lifespan=ciclo_de_vida)

    with TestClient(app_de_teste):
        pass

    assert falha_no_banco(ids["pendente"])[:2] == ("pendente", None)
    assert falha_no_banco(ids["processando"])[:2] == ("erro_processamento", "interrompido")
    assert falha_no_banco(ids["finalizada"])[:2] == ("finalizada", None)
    assert falha_no_banco(ids["erro"])[:2] == ("erro_processamento", "laudo")

def test_o_app_principal_roda_a_varredura_ao_subir(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)
    with SessionLocal() as db:
        ConsultationService(db).atualizar_processamento(
            consultation_id, ConsultationInternalUpdate(status=StatusConsulta.PROCESSANDO)
        )

    with TestClient(app):
        pass

    assert falha_no_banco(consultation_id)[:2] == ("erro_processamento", "interrompido")

def test_inicio_do_servidor_sobe_mesmo_se_a_varredura_falhar(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def banco_fora_do_ar(self: ConsultationRepository) -> int:
        raise OperationalError("UPDATE consultations", {}, ConnectionError())

    monkeypatch.setattr(ConsultationRepository, "encerrar_processamentos_interrompidos", banco_fora_do_ar)
    caplog.set_level(logging.INFO, logger="app")

    with TestClient(FastAPI(lifespan=ciclo_de_vida)) as cliente:
        resposta = cliente.get("/rota-inexistente")

    assert resposta.status_code == 404
    assert "A varredura das consultas interrompidas não rodou (tipo=OperationalError)" in caplog.text
