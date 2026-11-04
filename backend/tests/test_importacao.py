import sys
import types
from datetime import date, datetime, time, timezone
from pathlib import Path
from typing import Any
import pytest
from fastapi.testclient import TestClient
from app.config import settings
from app.models.consultation import LAUDO_MAXIMO
from app.schemas.consultation import LAUDO_IMPORTADO_MINIMO
from app.schemas.me import MeConsultationResponse
from app.services.consultation import process_consultation_in_background
from app.utils.datetime import combinar, fuso_local
from tests.conftest import vincular_conta_do_paciente

LAUDO = "Laudo emitido por outra clínica, com o texto colado pelo médico."
CAMPOS_DO_IMPORTADO = {"origem", "titulo", "clinica_origem", "medico_externo", "data_documento"}

def criar_paciente(cliente: TestClient, email: str = "importacao@teste.com") -> int:
    resposta = cliente.post("/patients/", json={"name": "Paciente Importação", "email": email})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def corpo(**campos: Any) -> dict[str, Any]:
    return {
        "titulo": "Laudo cardiológico",
        "clinica_origem": "Clínica Externa",
        "data_documento": "2019-03-15",
        "laudo": LAUDO,
        **campos,
    }

def importar(cliente: TestClient, paciente_id: int, **campos: Any) -> Any:
    return cliente.post(f"/patients/{paciente_id}/consultations/import", json=corpo(**campos))

def test_importa_o_laudo_com_o_contrato_inteiro(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    medico_id = cliente_medico.get("/auth/me").json()["id"]

    resposta = importar(cliente_medico, paciente_id, medico_externo="Dra. Externa")

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert laudo["paciente_id"] == paciente_id
    assert laudo["medico_id"] == medico_id
    assert laudo["origem"] == "importado"
    assert laudo["status"] == "finalizada"
    assert laudo["titulo"] == "Laudo cardiológico"
    assert laudo["clinica_origem"] == "Clínica Externa"
    assert laudo["medico_externo"] == "Dra. Externa"
    assert laudo["data_documento"] == "2019-03-15"
    assert laudo["laudo"] == LAUDO
    assert laudo["audio_path"] is None
    assert laudo["transcricao"] is None
    assert laudo["liberado_em"] is None
    assert laudo["erro_detalhe"] is None

def test_a_data_e_a_do_documento_ao_meio_dia_local(cliente_medico: TestClient) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico))

    data = datetime.fromisoformat(resposta.json()["data"])
    assert data == combinar(date(2019, 3, 15), time(12))
    assert data.astimezone(fuso_local()).time() == time(12)

def test_tira_os_espacos_das_bordas_e_medico_externo_em_branco_vira_nulo(cliente_medico: TestClient) -> None:
    resposta = importar(
        cliente_medico,
        criar_paciente(cliente_medico),
        titulo="  Laudo  ",
        clinica_origem="  Clínica  ",
        medico_externo="   ",
        laudo=f"  {LAUDO}\n",
    )

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert (laudo["titulo"], laudo["clinica_origem"], laudo["laudo"]) == ("Laudo", "Clínica", LAUDO)
    assert laudo["medico_externo"] is None

def test_tira_os_espacos_das_bordas_do_medico_externo(cliente_medico: TestClient) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), medico_externo="  Dra. Externa  ")

    assert resposta.json()["medico_externo"] == "Dra. Externa"

def test_medico_externo_nulo_ou_ausente_e_aceito(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)

    nulo = importar(cliente_medico, paciente_id, medico_externo=None)
    ausente = importar(cliente_medico, paciente_id)

    assert (nulo.status_code, ausente.status_code) == (201, 201)
    assert nulo.json()["medico_externo"] is None
    assert ausente.json()["medico_externo"] is None

def test_campos_de_sistema_enviados_no_corpo_sao_ignorados(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    medico_id = cliente_medico.get("/auth/me").json()["id"]
    outro_id = cliente_outro_medico.get("/auth/me").json()["id"]

    resposta = importar(
        cliente_medico,
        paciente_id,
        audio_path="audio.webm",
        medico_id=outro_id,
        status="pendente",
        origem="ia_local",
        liberado_em="2026-01-01T00:00:00Z",
    )

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert laudo["audio_path"] is None
    assert laudo["medico_id"] == medico_id
    assert laudo["status"] == "finalizada"
    assert laudo["origem"] == "importado"
    assert laudo["liberado_em"] is None

def test_recepcao_e_paciente_nao_importam(
    cliente_medico: TestClient, cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    assert importar(cliente_recepcionista, paciente_id).status_code == 403
    assert importar(cliente_paciente, paciente_id).status_code == 403
    assert cliente_medico.get(f"/patients/{paciente_id}/consultations").json() == []

def test_paciente_inexistente_devolve_404(cliente_medico: TestClient) -> None:
    assert importar(cliente_medico, 999).status_code == 404

@pytest.mark.parametrize(
    "campos",
    [
        {"titulo": "A"},
        {"titulo": "  A  "},
        {"titulo": "A" * 121},
        {"clinica_origem": "A"},
        {"clinica_origem": "  A  "},
        {"clinica_origem": "A" * 121},
        {"medico_externo": "A" * 121},
        {"data_documento": "15/03/2019"},
        {"data_documento": "2019-02-30"},
    ],
)
def test_campo_fora_do_contrato_devolve_422(cliente_medico: TestClient, campos: dict[str, str]) -> None:
    paciente_id = criar_paciente(cliente_medico)

    assert importar(cliente_medico, paciente_id, **campos).status_code == 422
    assert cliente_medico.get(f"/patients/{paciente_id}/consultations").json() == []

@pytest.mark.parametrize("campo", ["titulo", "clinica_origem", "data_documento", "laudo"])
def test_campo_obrigatorio_ausente_devolve_422(cliente_medico: TestClient, campo: str) -> None:
    dados = corpo()
    del dados[campo]

    resposta = cliente_medico.post(f"/patients/{criar_paciente(cliente_medico)}/consultations/import", json=dados)

    assert resposta.status_code == 422

@pytest.mark.parametrize(
    "laudo",
    [
        "laudo-curto-demais",
        " " * 50,
        "A" * (LAUDO_IMPORTADO_MINIMO - 1),
        " " + "A" * (LAUDO_IMPORTADO_MINIMO - 1) + " ",
        "A" * (LAUDO_MAXIMO + 1),
    ],
    # o id viraria variável de ambiente do pytest, e o Windows recusa uma tão longa
    ids=["curto", "so-espacos", "um-abaixo", "um-abaixo-depois-do-strip", "um-acima"],
)
def test_laudo_fora_do_tamanho_orienta_a_colar_o_texto_sem_repetir_o_valor(
    cliente_medico: TestClient, laudo: str
) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), laudo=laudo)

    assert resposta.status_code == 422
    erro = resposta.json()["detail"][0]
    assert erro["loc"] == ["body", "laudo"]
    assert erro["msg"] == "Cole o texto do laudo, com pelo menos 20 e no máximo 100.000 caracteres."
    assert "input" not in erro
    if laudo.strip():
        assert laudo.strip() not in resposta.text

@pytest.mark.parametrize("tamanho", [LAUDO_IMPORTADO_MINIMO, LAUDO_MAXIMO])
def test_laudo_na_borda_do_tamanho_e_aceito_depois_do_strip(cliente_medico: TestClient, tamanho: int) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), laudo=f"  {'A' * tamanho}  ")

    assert resposta.status_code == 201
    assert len(resposta.json()["laudo"]) == tamanho

def test_data_futura_pelo_dia_local_devolve_422_sem_repetir_o_valor(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "TIMEZONE", "America/Sao_Paulo")
    # 01:00 UTC do dia 5 ainda é o dia 4 em São Paulo: comparar com o dia UTC aceitaria o dia seguinte
    monkeypatch.setattr(
        "app.schemas.consultation.agora", lambda: datetime(2026, 11, 5, 1, 0, tzinfo=timezone.utc)
    )
    paciente_id = criar_paciente(cliente_medico)

    amanha = importar(cliente_medico, paciente_id, data_documento="2026-11-05")
    hoje = importar(cliente_medico, paciente_id, data_documento="2026-11-04")

    assert amanha.status_code == 422
    erro = amanha.json()["detail"][0]
    assert erro["msg"] == "A data do documento não pode ser futura."
    assert "input" not in erro
    assert "2026-11-05" not in amanha.text
    assert hoje.status_code == 201

def test_data_muito_antiga_e_gravada_e_lida_de_volta(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = importar(cliente_medico, paciente_id, data_documento="0001-01-01")

    assert resposta.status_code == 201
    historico = cliente_medico.get(f"/patients/{paciente_id}/consultations")
    assert historico.status_code == 200
    assert [item["data_documento"] for item in historico.json()] == ["0001-01-01"]

def test_importado_nao_vai_ao_portal_do_paciente(cliente_medico: TestClient, cliente_paciente: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(paciente_id)
    importar(cliente_medico, paciente_id)

    resposta = cliente_paciente.get("/me/consultations")

    assert resposta.status_code == 200
    assert resposta.json() == []

def test_o_dto_do_portal_nao_tem_nenhum_campo_do_importado() -> None:
    assert not CAMPOS_DO_IMPORTADO & set(MeConsultationResponse.model_fields)

def test_outro_medico_le_o_laudo_importado_porque_o_prontuario_e_da_clinica(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    importado_id = importar(cliente_medico, paciente_id).json()["id"]

    resposta = cliente_outro_medico.get(f"/consultations/{importado_id}")

    assert resposta.status_code == 200
    assert resposta.json()["laudo"] == LAUDO

def test_as_rotas_de_consulta_devolvem_os_campos_novos(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    gravada = cliente_medico.post("/consultations/", json={"paciente_id": paciente_id}).json()
    importado = importar(cliente_medico, paciente_id).json()

    assert gravada["origem"] == "ia_local"
    assert all(gravada[campo] is None for campo in CAMPOS_DO_IMPORTADO - {"origem"})
    por_id = cliente_medico.get(f"/consultations/{importado['id']}").json()
    assert por_id["clinica_origem"] == "Clínica Externa"
    lista = cliente_medico.get("/consultations/").json()
    historico = cliente_medico.get(f"/patients/{paciente_id}/consultations").json()
    # o laudo de 2019 fica depois da consulta de hoje, nas duas listas
    assert [(item["id"], item["origem"]) for item in lista] == [
        (gravada["id"], "ia_local"),
        (importado["id"], "importado"),
    ]
    assert [item["id"] for item in historico] == [gravada["id"], importado["id"]]

def importado_salvo(cliente: TestClient) -> int:
    return importar(cliente, criar_paciente(cliente)).json()["id"]

def enviar_audio(cliente: TestClient, consulta_id: int) -> Any:
    return cliente.post(
        f"/consultations/{consulta_id}/audio", files={"file": ("gravacao.webm", b"audio-sintetico", "audio/webm")}
    )

def arquivos_em(pasta: Path) -> list[Path]:
    return list(pasta.iterdir()) if pasta.exists() else []

@pytest.fixture
def tarefas_do_pipeline(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    chamadas: list[int] = []
    monkeypatch.setattr("app.routers.consultation.process_consultation_in_background", chamadas.append)
    return chamadas

@pytest.mark.parametrize("laudo", ["Texto reescrito por cima do documento original.", "", None])
def test_put_com_laudo_em_importado_devolve_409_e_mantem_o_texto(cliente_medico: TestClient, laudo: Any) -> None:
    importado_id = importado_salvo(cliente_medico)

    resposta = cliente_medico.put(f"/consultations/{importado_id}", json={"laudo": laudo})

    assert resposta.status_code == 409
    assert resposta.json()["detail"] == "O laudo importado é somente leitura: o texto é o do documento de origem."
    lido = cliente_medico.get(f"/consultations/{importado_id}").json()
    assert lido["laudo"] == LAUDO
    assert lido["liberado_em"] is None

def criar_receita(cliente: TestClient, paciente_id: int) -> int:
    corpo_da_receita = {"paciente_id": paciente_id, "titulo": "Receita", "conteudo": "Uso oral"}
    resposta = cliente.post("/prescriptions/", json=corpo_da_receita)
    assert resposta.status_code == 201
    return resposta.json()["id"]

def test_put_so_com_receitas_em_importado_vincula_e_nao_libera_ao_paciente(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    importado_id = importar(cliente_medico, paciente_id).json()["id"]
    receita_id = criar_receita(cliente_medico, paciente_id)

    resposta = cliente_medico.put(f"/consultations/{importado_id}", json={"prescription_ids": [receita_id]})

    assert resposta.status_code == 200
    assert resposta.json()["liberado_em"] is None
    assert resposta.json()["laudo"] == LAUDO
    receitas = cliente_medico.get(f"/consultations/{importado_id}/prescriptions").json()
    assert [receita["id"] for receita in receitas] == [receita_id]

def test_put_com_laudo_e_receitas_em_importado_nao_aplica_nenhum_dos_dois(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    importado_id = importar(cliente_medico, paciente_id).json()["id"]
    receita_id = criar_receita(cliente_medico, paciente_id)

    resposta = cliente_medico.put(
        f"/consultations/{importado_id}",
        json={"laudo": "Texto reescrito por cima do documento original.", "prescription_ids": [receita_id]},
    )

    assert resposta.status_code == 409
    assert cliente_medico.get(f"/consultations/{importado_id}").json()["laudo"] == LAUDO
    assert cliente_medico.get(f"/consultations/{importado_id}/prescriptions").json() == []

def test_audio_em_importado_devolve_409_antes_de_gravar(
    cliente_medico: TestClient, pasta_de_audios: Path, tarefas_do_pipeline: list[int]
) -> None:
    importado_id = importado_salvo(cliente_medico)

    resposta = enviar_audio(cliente_medico, importado_id)

    assert resposta.status_code == 409
    assert resposta.json()["detail"] == "O laudo importado não recebe áudio."
    assert arquivos_em(pasta_de_audios) == []
    assert tarefas_do_pipeline == []
    lido = cliente_medico.get(f"/consultations/{importado_id}").json()
    assert (lido["audio_path"], lido["status"], lido["laudo"]) == (None, "finalizada", LAUDO)

def test_outro_medico_recebe_404_antes_do_409_do_importado(
    cliente_medico: TestClient,
    cliente_outro_medico: TestClient,
    pasta_de_audios: Path,
    tarefas_do_pipeline: list[int],
) -> None:
    importado_id = importado_salvo(cliente_medico)

    edicao = cliente_outro_medico.put(f"/consultations/{importado_id}", json={"laudo": "Texto de outro médico."})
    audio = enviar_audio(cliente_outro_medico, importado_id)
    exclusao = cliente_outro_medico.delete(f"/consultations/{importado_id}")

    assert (edicao.status_code, audio.status_code, exclusao.status_code) == (404, 404, 404)
    assert arquivos_em(pasta_de_audios) == []

def test_importado_nao_tem_audio_para_ouvir(cliente_medico: TestClient) -> None:
    assert cliente_medico.get(f"/consultations/{importado_salvo(cliente_medico)}/audio").status_code == 404

def test_dono_exclui_o_laudo_importado(cliente_medico: TestClient) -> None:
    importado_id = importado_salvo(cliente_medico)

    assert cliente_medico.delete(f"/consultations/{importado_id}").status_code == 204
    assert cliente_medico.get(f"/consultations/{importado_id}").status_code == 404

def test_o_pipeline_de_ia_nao_altera_um_laudo_importado(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    importado_id = importado_salvo(cliente_medico)
    antes = cliente_medico.get(f"/consultations/{importado_id}").json()
    chamadas: list[str] = []
    # se o pipeline passasse da primeira checagem, importaria a transcrição real: o substituto registra e recusa
    transcricao = types.ModuleType("app.services.transcription")

    def get_transcription_service() -> None:
        chamadas.append("transcricao")
        raise RuntimeError("o pipeline não pode chegar à transcrição")

    transcricao.get_transcription_service = get_transcription_service
    monkeypatch.setitem(sys.modules, "app.services.transcription", transcricao)

    process_consultation_in_background(importado_id)

    assert chamadas == []
    assert cliente_medico.get(f"/consultations/{importado_id}").json() == antes
