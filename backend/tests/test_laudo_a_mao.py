from pathlib import Path
from typing import Any, Optional
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import SessionLocal, engine
from app.models.consultation import (
    CABECALHO_DO_LAUDO,
    EXPRESSAO_DA_BUSCA,
    TITULO_PADRAO_DO_LAUDO,
    TITULO_PADRAO_DO_LAUDO_A_MAO,
)
from app.models.enums import StatusConsulta
from app.schemas.consultation import ConsultationUpdate
from app.services.consultation import ConsultationService
from tests.conftest import vincular_conta_do_paciente
from tests.laudo_importado import importar_laudo_pdf
from tests.test_busca import buscar
from tests.test_consultas import enviar_audio, preparar_pipeline_sem_ia
from tests.test_liberacao import criar_consulta, criar_medico

LAUDO_DO_MEDICO = "### Conduta\nRepouso relativo e retorno em quinze dias com hemograma."
VERIFICACAO = '{"apoiado": false, "secoes_sem_apoio": ["conduta"], "numeros_sem_apoio": ["500"]}'

def nova_consulta(
    cliente: TestClient,
    status: StatusConsulta = StatusConsulta.PENDENTE,
    audio_path: Optional[str] = None,
    erro_detalhe: Optional[str] = None,
) -> int:
    paciente_id = cliente.post("/patients/", json={"name": "Paciente do Laudo à Mão"}).json()["id"]
    consulta_id = cliente.post("/consultations/", json={"paciente_id": paciente_id}).json()["id"]
    with engine.begin() as connection:
        connection.execute(
            text(
                "UPDATE consultations SET status = :status, audio_path = :audio_path, erro_detalhe = :erro_detalhe, "
                "transcricao = 'Fala gravada pelo Whisper', verificacao_laudo = CAST(:verificacao AS jsonb) WHERE id = :id"
            ),
            {
                "status": status.value,
                "audio_path": audio_path,
                "erro_detalhe": erro_detalhe,
                "verificacao": VERIFICACAO,
                "id": consulta_id,
            },
        )
    return consulta_id

def falha_da_ia(cliente: TestClient) -> int:
    return nova_consulta(cliente, StatusConsulta.ERRO_PROCESSAMENTO, "gravacao.webm", "laudo")

def linha(consulta_id: int) -> dict[str, Any]:
    with engine.connect() as connection:
        return dict(
            connection.execute(
                text(
                    "SELECT laudo_a_mao, status, erro_detalhe, verificacao_laudo, liberado_em, laudo, titulo, "
                    "transcricao, audio_path, paciente_id FROM consultations WHERE id = :id"
                ),
                {"id": consulta_id},
            ).mappings().one()
        )

def escrever(cliente: TestClient, consulta_id: int, **corpo: Any) -> Any:
    return cliente.put(f"/consultations/{consulta_id}", json={"laudo": LAUDO_DO_MEDICO, **corpo})

@pytest.mark.parametrize("criar", [falha_da_ia, nova_consulta], ids=["erro_processamento", "pendente_sem_audio"])
def test_o_dono_escreve_o_laudo_quando_a_ia_falha_ou_nao_e_usada(cliente_medico: TestClient, criar: Any) -> None:
    consulta_id = criar(cliente_medico)

    resposta = escrever(cliente_medico, consulta_id)

    assert resposta.status_code == 200
    corpo = resposta.json()
    assert (corpo["laudo_a_mao"], corpo["status"], corpo["erro_detalhe"], corpo["verificacao_laudo"]) == (
        True, "finalizada", None, None
    )
    assert corpo["liberado_em"] is not None
    assert corpo["titulo"] == TITULO_PADRAO_DO_LAUDO_A_MAO == "Laudo Médico"
    gravada = linha(consulta_id)
    assert (gravada["laudo_a_mao"], gravada["status"], gravada["erro_detalhe"], gravada["verificacao_laudo"]) == (
        True, "finalizada", None, None
    )
    assert gravada["liberado_em"] is not None
    assert (gravada["laudo"], gravada["titulo"], gravada["transcricao"]) == (
        LAUDO_DO_MEDICO, None, "Fala gravada pelo Whisper"
    )

def test_outro_medico_recebe_404_igual_ao_inexistente_sem_gravar(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    consulta_id = falha_da_ia(cliente_medico)
    antes = linha(consulta_id)

    de_outro = escrever(cliente_outro_medico, consulta_id)
    inexistente = escrever(cliente_outro_medico, 999999)

    assert de_outro.status_code == 404
    assert (de_outro.status_code, de_outro.json()) == (inexistente.status_code, inexistente.json())
    assert linha(consulta_id) == antes

def test_recepcao_paciente_e_administrador_recebem_403_sem_gravar(
    cliente_medico: TestClient,
    cliente_recepcionista: TestClient,
    cliente_paciente: TestClient,
    cliente_admin: TestClient,
) -> None:
    consulta_id = falha_da_ia(cliente_medico)
    antes = linha(consulta_id)

    for cliente in (cliente_recepcionista, cliente_paciente, cliente_admin):
        assert escrever(cliente, consulta_id).status_code == 403

    assert linha(consulta_id) == antes

@pytest.mark.parametrize(
    "status, audio_path",
    [
        (StatusConsulta.PROCESSANDO, "gravacao.webm"),
        (StatusConsulta.FINALIZADA, "gravacao.webm"),
        (StatusConsulta.PENDENTE, "na-fila.webm"),
    ],
)
def test_com_laudo_da_ia_a_caminho_ou_pronto_o_put_e_so_revisao(
    cliente_medico: TestClient, status: StatusConsulta, audio_path: str
) -> None:
    consulta_id = nova_consulta(cliente_medico, status, audio_path)

    resposta = escrever(cliente_medico, consulta_id)

    assert resposta.status_code == 200
    assert (resposta.json()["laudo_a_mao"], resposta.json()["titulo"]) == (False, TITULO_PADRAO_DO_LAUDO)
    gravada = linha(consulta_id)
    assert (gravada["laudo_a_mao"], gravada["status"], gravada["laudo"]) == (False, status.value, LAUDO_DO_MEDICO)

SECOES_VAZIAS = "### Identificação\n\n### Queixa Principal\n\n### História\n\n### Conduta\n"

@pytest.mark.parametrize(
    "laudo", [SECOES_VAZIAS, SECOES_VAZIAS.replace("\n", "\r\n"), "### Conduta", "", "   \n "]
)
@pytest.mark.parametrize("criar", [falha_da_ia, nova_consulta], ids=["erro_processamento", "pendente_sem_audio"])
def test_laudo_so_de_cabecalhos_responde_400_sem_gravar(cliente_medico: TestClient, criar: Any, laudo: str) -> None:
    consulta_id = criar(cliente_medico)
    antes = linha(consulta_id)

    resposta = cliente_medico.put(f"/consultations/{consulta_id}", json={"laudo": laudo, "titulo": "Retorno"})

    assert (resposta.status_code, resposta.json()) == (400, {"detail": "Escreva ao menos uma seção do laudo."})
    assert linha(consulta_id) == antes

def test_uma_secao_preenchida_basta(cliente_medico: TestClient) -> None:
    consulta_id = falha_da_ia(cliente_medico)

    laudo = SECOES_VAZIAS.replace("### História\n", "### História\nFebre há dois dias.\n")

    resposta = escrever(cliente_medico, consulta_id, laudo=laudo)

    assert (resposta.status_code, resposta.json()["laudo_a_mao"]) == (200, True)

def test_o_criterio_de_cabecalho_e_o_mesmo_da_busca() -> None:
    assert f"'{CABECALHO_DO_LAUDO}', '', 'gn'" in EXPRESSAO_DA_BUSCA

@pytest.mark.parametrize("corpo", [{"titulo": "Retorno"}, {"prescription_ids": []}, {"laudo": None}])
def test_sem_laudo_no_corpo_a_falha_continua_falha(cliente_medico: TestClient, corpo: dict[str, Any]) -> None:
    consulta_id = falha_da_ia(cliente_medico)

    resposta = cliente_medico.put(f"/consultations/{consulta_id}", json=corpo)

    assert resposta.status_code == 200
    gravada = linha(consulta_id)
    assert (gravada["laudo_a_mao"], gravada["status"], gravada["erro_detalhe"], gravada["liberado_em"]) == (
        False, "erro_processamento", "laudo", None
    )

def test_o_laudo_importado_continua_somente_leitura(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = cliente_medico.post("/patients/", json={"name": "Paciente Importado"}).json()["id"]
    consulta_id = importar_laudo_pdf(
        cliente_medico, paciente_id, "Texto do documento.",
        titulo="Documento externo", clinica_origem="Clinica Externa", data_documento="2026-01-15",
    )

    resposta = escrever(cliente_medico, consulta_id)

    assert resposta.status_code == 409
    assert (linha(consulta_id)["laudo_a_mao"], linha(consulta_id)["laudo"]) == (False, "Texto do documento.")

def test_depois_de_escrito_a_mao_o_put_e_revisao_e_a_marca_fica(cliente_medico: TestClient) -> None:
    consulta_id = falha_da_ia(cliente_medico)
    escrever(cliente_medico, consulta_id)
    liberado = linha(consulta_id)["liberado_em"]

    resposta = cliente_medico.put(f"/consultations/{consulta_id}", json={"laudo": "Texto revisado pelo médico."})

    assert resposta.status_code == 200
    gravada = linha(consulta_id)
    assert (gravada["laudo_a_mao"], gravada["status"], gravada["liberado_em"]) == (True, "finalizada", liberado)
    assert gravada["laudo"] == "Texto revisado pelo médico."

def test_o_paciente_ve_o_laudo_escrito_a_mao_com_o_titulo_neutro(
    cliente_medico: TestClient, cliente_paciente: TestClient
) -> None:
    consulta_id = falha_da_ia(cliente_medico)
    vincular_conta_do_paciente(linha(consulta_id)["paciente_id"])
    assert cliente_paciente.get("/me/consultations").json() == []

    escrever(cliente_medico, consulta_id)
    [consulta] = cliente_paciente.get("/me/consultations").json()

    assert (consulta["id"], consulta["titulo"], consulta["laudo"]) == (consulta_id, "Laudo Médico", LAUDO_DO_MEDICO)
    assert "laudo_a_mao" not in consulta

@pytest.mark.parametrize("enviado", [TITULO_PADRAO_DO_LAUDO_A_MAO, f"  {TITULO_PADRAO_DO_LAUDO_A_MAO}  "])
def test_o_titulo_neutro_enviado_grava_nulo_ja_no_put_que_converte(cliente_medico: TestClient, enviado: str) -> None:
    consulta_id = falha_da_ia(cliente_medico)

    resposta = escrever(cliente_medico, consulta_id, titulo=enviado)

    assert (resposta.status_code, resposta.json()["titulo"]) == (200, TITULO_PADRAO_DO_LAUDO_A_MAO)
    assert linha(consulta_id)["titulo"] is None

def test_no_laudo_a_mao_o_titulo_da_ia_e_um_titulo_como_outro(cliente_medico: TestClient) -> None:
    consulta_id = falha_da_ia(cliente_medico)

    resposta = escrever(cliente_medico, consulta_id, titulo=TITULO_PADRAO_DO_LAUDO)

    assert (resposta.status_code, resposta.json()["titulo"]) == (200, TITULO_PADRAO_DO_LAUDO)
    assert linha(consulta_id)["titulo"] == TITULO_PADRAO_DO_LAUDO

    cliente_medico.put(f"/consultations/{consulta_id}", json={"titulo": TITULO_PADRAO_DO_LAUDO_A_MAO})

    assert linha(consulta_id)["titulo"] is None

def test_a_busca_acha_o_texto_escrito_a_mao_com_a_marca_e_o_titulo_neutro(cliente_medico: TestClient) -> None:
    consulta_id = falha_da_ia(cliente_medico)
    escrever(cliente_medico, consulta_id)

    [resultado] = buscar(cliente_medico, "hemograma")["resultados"]

    assert (resultado["consultation_id"], resultado["laudo_a_mao"], resultado["titulo"]) == (
        consulta_id, True, TITULO_PADRAO_DO_LAUDO_A_MAO
    )
    assert buscar(cliente_medico, "médico")["resultados"] == []

def test_audio_novo_em_laudo_a_mao_devolve_409_sem_gravar_arquivo(
    cliente_medico: TestClient, pasta_de_audios: Path
) -> None:
    consulta_id = nova_consulta(cliente_medico)
    escrever(cliente_medico, consulta_id)
    antes = linha(consulta_id)

    resposta = enviar_audio(cliente_medico, consulta_id)

    assert (resposta.status_code, resposta.json()) == (409, {"detail": "O laudo escrito à mão não recebe áudio."})
    assert list(pasta_de_audios.glob("*")) == []
    assert linha(consulta_id) == antes

def test_o_envio_de_audio_segue_pela_ia_sem_a_marca(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, pasta_de_audios: Path
) -> None:
    preparar_pipeline_sem_ia(monkeypatch, pasta_de_audios)
    consulta_id = nova_consulta(cliente_medico)

    resposta = enviar_audio(cliente_medico, consulta_id)

    assert (resposta.status_code, resposta.json()["laudo_a_mao"]) == (200, False)
    gravada = linha(consulta_id)
    assert (gravada["laudo_a_mao"], gravada["status"]) == (False, "finalizada")
    assert cliente_medico.get(f"/consultations/{consulta_id}").json()["titulo"] == TITULO_PADRAO_DO_LAUDO

def test_a_conversao_grava_num_commit_so(monkeypatch: pytest.MonkeyPatch) -> None:
    medico = criar_medico()
    consulta_id = criar_consulta(medico.id, StatusConsulta.ERRO_PROCESSAMENTO)
    commit_original = Session.commit
    estados: list[tuple[bool, str]] = []

    def commit_espiado(self: Session) -> None:
        commit_original(self)
        gravada = linha(consulta_id)
        estados.append((gravada["laudo_a_mao"], gravada["status"]))

    monkeypatch.setattr(Session, "commit", commit_espiado)
    with SessionLocal() as db:
        ConsultationService(db).update_consultation(consulta_id, ConsultationUpdate(laudo=LAUDO_DO_MEDICO), medico)

    assert estados == [(True, "finalizada")]

def test_falha_no_commit_nao_deixa_a_marca_com_o_status_antigo(monkeypatch: pytest.MonkeyPatch) -> None:
    medico = criar_medico()
    consulta_id = criar_consulta(medico.id, StatusConsulta.ERRO_PROCESSAMENTO)
    antes = linha(consulta_id)

    def commit_que_falha(self: Session) -> None:
        raise RuntimeError("falha simulada no commit")

    monkeypatch.setattr(Session, "commit", commit_que_falha)
    with SessionLocal() as db, pytest.raises(RuntimeError):
        ConsultationService(db).update_consultation(consulta_id, ConsultationUpdate(laudo=LAUDO_DO_MEDICO), medico)
    monkeypatch.undo()

    assert linha(consulta_id) == antes
