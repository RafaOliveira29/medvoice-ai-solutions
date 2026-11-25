from pathlib import Path
from typing import Any, Optional
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.models.consultation import TITULO_PADRAO_DO_LAUDO, TITULO_PADRAO_DO_LAUDO_A_MAO
from app.models.enums import StatusConsulta
from app.schemas.consultation import ConsultationInternalUpdate, ConsultationUpdate
from app.services.consultation import ConsultationService
from tests.laudo_importado import importar_laudo_pdf
from tests.test_busca import buscar, criar_paciente
from tests.test_liberacao import criar_consulta, criar_medico, liberado_em, salvar


@pytest.fixture(autouse=True)
def documentos_em_pasta_temporaria(pasta_de_documentos: Path) -> Path:
    return pasta_de_documentos

def titulo_gravado(consulta_id: int) -> Optional[str]:
    with engine.connect() as connection:
        return connection.execute(text("SELECT titulo FROM consultations WHERE id = :id"), {"id": consulta_id}).scalar_one()

def nova_consulta(cliente: TestClient) -> dict[str, Any]:
    resposta = cliente.post("/consultations/", json={"paciente_id": criar_paciente(cliente)})
    assert resposta.status_code == 201
    return resposta.json()

def gravar_estado(consulta_id: int, status: StatusConsulta, laudo: Optional[str], audio_path: Optional[str]) -> None:
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE consultations SET status = :status, laudo = :laudo, audio_path = :audio WHERE id = :id"),
            {"status": status.value, "laudo": laudo, "audio": audio_path, "id": consulta_id},
        )

def test_a_consulta_da_ia_sem_laudo_nasce_com_o_titulo_neutro_sem_grava_lo(cliente_medico: TestClient) -> None:
    consulta = nova_consulta(cliente_medico)

    assert consulta["titulo"] == TITULO_PADRAO_DO_LAUDO_A_MAO == "Laudo Médico"
    assert cliente_medico.get(f"/consultations/{consulta['id']}").json()["titulo"] == TITULO_PADRAO_DO_LAUDO_A_MAO
    assert titulo_gravado(consulta["id"]) is None

@pytest.mark.parametrize(
    "status, audio_path",
    [
        (StatusConsulta.ERRO_PROCESSAMENTO, "gravacao.webm"),
        (StatusConsulta.PROCESSANDO, "gravacao.webm"),
        (StatusConsulta.PENDENTE, "na-fila.webm"),
        (StatusConsulta.PENDENTE, None),
    ],
)
def test_sem_laudo_da_ia_o_titulo_e_o_neutro_em_todo_estado(
    cliente_medico: TestClient, status: StatusConsulta, audio_path: Optional[str]
) -> None:
    consulta = nova_consulta(cliente_medico)
    gravar_estado(consulta["id"], status, None, audio_path)

    detalhe = cliente_medico.get(f"/consultations/{consulta['id']}").json()
    da_ficha = cliente_medico.get(f"/patients/{consulta['paciente_id']}/consultations").json()

    assert (detalhe["status"], detalhe["titulo"]) == (status.value, TITULO_PADRAO_DO_LAUDO_A_MAO)
    assert [item["titulo"] for item in da_ficha] == [TITULO_PADRAO_DO_LAUDO_A_MAO]

def test_com_o_laudo_da_ia_pronto_o_titulo_volta_a_ser_o_da_ia(cliente_medico: TestClient) -> None:
    consulta = nova_consulta(cliente_medico)
    gravar_estado(consulta["id"], StatusConsulta.FINALIZADA, "### Conduta\nRepouso.", "gravacao.webm")

    detalhe = cliente_medico.get(f"/consultations/{consulta['id']}").json()

    assert (detalhe["laudo_a_mao"], detalhe["titulo"]) == (False, TITULO_PADRAO_DO_LAUDO)

@pytest.mark.parametrize(
    "enviado",
    [TITULO_PADRAO_DO_LAUDO, f"  {TITULO_PADRAO_DO_LAUDO}  ", TITULO_PADRAO_DO_LAUDO_A_MAO, f" {TITULO_PADRAO_DO_LAUDO_A_MAO} "],
)
def test_voltar_ao_titulo_padrao_na_consulta_da_ia_grava_nulo(cliente_medico: TestClient, enviado: str) -> None:
    consulta = nova_consulta(cliente_medico)
    cliente_medico.put(f"/consultations/{consulta['id']}", json={"titulo": "Retorno"})

    resposta = cliente_medico.put(f"/consultations/{consulta['id']}", json={"titulo": enviado})

    assert resposta.status_code == 200
    assert resposta.json()["titulo"] == TITULO_PADRAO_DO_LAUDO_A_MAO
    assert titulo_gravado(consulta["id"]) is None

def test_o_titulo_neutro_salvo_antes_do_laudo_vira_o_da_ia_quando_o_laudo_chega(cliente_medico: TestClient) -> None:
    consulta = nova_consulta(cliente_medico)
    gravar_estado(consulta["id"], StatusConsulta.PROCESSANDO, None, "gravacao.webm")
    cliente_medico.put(f"/consultations/{consulta['id']}", json={"titulo": TITULO_PADRAO_DO_LAUDO_A_MAO})

    gravar_estado(consulta["id"], StatusConsulta.FINALIZADA, "### Conduta\nRepouso.", "gravacao.webm")

    assert titulo_gravado(consulta["id"]) is None
    assert cliente_medico.get(f"/consultations/{consulta['id']}").json()["titulo"] == TITULO_PADRAO_DO_LAUDO

@pytest.mark.parametrize("enviado, gravado", [("  Avaliação pré-operatória  ", "Avaliação pré-operatória"), ("Ok", "Ok"), ("x" * 120, "x" * 120)])
def test_o_medico_dono_troca_o_titulo_aparado(cliente_medico: TestClient, enviado: str, gravado: str) -> None:
    consulta = nova_consulta(cliente_medico)

    resposta = cliente_medico.put(f"/consultations/{consulta['id']}", json={"titulo": enviado})

    assert resposta.status_code == 200
    assert resposta.json()["titulo"] == gravado
    assert titulo_gravado(consulta["id"]) == gravado

@pytest.mark.parametrize("titulo", ["", "   ", "A", " B ", "x" * 121])
def test_titulo_fora_do_tamanho_responde_422_sem_repetir_o_valor(cliente_medico: TestClient, titulo: str) -> None:
    consulta = nova_consulta(cliente_medico)

    resposta = cliente_medico.put(f"/consultations/{consulta['id']}", json={"titulo": titulo})

    assert resposta.status_code == 422
    [erro] = resposta.json()["detail"]
    assert erro["loc"] == ["body", "titulo"]
    assert erro["msg"] == "O título do laudo precisa ter de 2 a 120 caracteres."
    assert "input" not in erro
    assert titulo_gravado(consulta["id"]) is None

def test_titulo_nulo_e_ignorado_e_o_resto_do_corpo_vale(cliente_medico: TestClient) -> None:
    consulta = nova_consulta(cliente_medico)

    resposta = cliente_medico.put(f"/consultations/{consulta['id']}", json={"titulo": None, "laudo": "Laudo revisado."})

    assert resposta.status_code == 200
    assert (resposta.json()["titulo"], resposta.json()["laudo"]) == (TITULO_PADRAO_DO_LAUDO_A_MAO, "Laudo revisado.")
    assert titulo_gravado(consulta["id"]) is None

def test_outro_medico_recebe_404_igual_ao_inexistente(cliente_medico: TestClient, cliente_outro_medico: TestClient) -> None:
    consulta = nova_consulta(cliente_medico)

    de_outro = cliente_outro_medico.put(f"/consultations/{consulta['id']}", json={"titulo": "Tomado"})
    inexistente = cliente_outro_medico.put("/consultations/999999", json={"titulo": "Tomado"})

    assert (de_outro.status_code, de_outro.json()) == (inexistente.status_code, inexistente.json())
    assert de_outro.status_code == 404
    assert titulo_gravado(consulta["id"]) is None

def test_o_titulo_do_laudo_importado_tambem_e_editavel(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    consulta_id = importar_laudo_pdf(
        cliente_medico, paciente_id, "Texto do documento.",
        titulo="Documento externo", clinica_origem="Clinica Externa", data_documento="2026-01-15",
    )

    resposta = cliente_medico.put(f"/consultations/{consulta_id}", json={"titulo": "Ecocardiograma de 2026"})

    assert resposta.status_code == 200
    assert resposta.json()["titulo"] == "Ecocardiograma de 2026"
    assert cliente_medico.put(f"/consultations/{consulta_id}", json={"laudo": "Outro"}).status_code == 409

    nulo = cliente_medico.put(f"/consultations/{consulta_id}", json={"titulo": None})

    assert (nulo.status_code, nulo.json()["titulo"]) == (200, "Ecocardiograma de 2026")

    com_o_texto_do_padrao = cliente_medico.put(f"/consultations/{consulta_id}", json={"titulo": TITULO_PADRAO_DO_LAUDO})

    assert com_o_texto_do_padrao.status_code == 200
    assert titulo_gravado(consulta_id) == TITULO_PADRAO_DO_LAUDO

def test_trocar_so_o_titulo_nao_libera_o_laudo_nem_apaga_a_verificacao() -> None:
    medico = criar_medico()
    consulta_id = criar_consulta(medico.id, StatusConsulta.FINALIZADA)
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE consultations SET verificacao_laudo = '{\"cobertura\": 1}' WHERE id = :id"), {"id": consulta_id}
        )

    salvar(consulta_id, medico, ConsultationUpdate(titulo="Retorno anual"))

    assert liberado_em(consulta_id) is None
    with engine.connect() as connection:
        verificacao = connection.execute(
            text("SELECT verificacao_laudo FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).scalar_one()
    assert verificacao is not None
    assert titulo_gravado(consulta_id) == "Retorno anual"

def test_o_pipeline_nao_sobrescreve_o_titulo_editado() -> None:
    medico = criar_medico()
    consulta_id = criar_consulta(medico.id, StatusConsulta.PROCESSANDO)
    salvar(consulta_id, medico, ConsultationUpdate(titulo="Consulta de retorno"))

    with SessionLocal() as db:
        ConsultationService(db).atualizar_processamento(
            consulta_id,
            ConsultationInternalUpdate(status=StatusConsulta.FINALIZADA, transcricao="Fala da sala.", laudo="Laudo novo da IA."),
        )

    assert titulo_gravado(consulta_id) == "Consulta de retorno"

# o laudo da IA já processado: em pendente sem áudio, o PUT do laudo viraria laudo escrito à mão
def laudo_da_ia(cliente: TestClient, paciente_id: int, laudo: str) -> int:
    consulta_id = cliente.post("/consultations/", json={"paciente_id": paciente_id}).json()["id"]
    with engine.begin() as connection:
        connection.execute(text("UPDATE consultations SET status = 'finalizada' WHERE id = :id"), {"id": consulta_id})
    assert cliente.put(f"/consultations/{consulta_id}", json={"laudo": laudo}).json()["laudo_a_mao"] is False
    return consulta_id

def test_a_busca_acha_pelo_titulo_editado_e_nunca_pelo_padrao(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    editado = laudo_da_ia(cliente_medico, paciente_id, "Paciente com dor lombar.")
    padrao = laudo_da_ia(cliente_medico, paciente_id, "Paciente com tosse seca.")

    assert buscar(cliente_medico, "gerado")["resultados"] == []

    cliente_medico.put(f"/consultations/{editado}", json={"titulo": "Avaliação pré-operatória"})
    pelo_editado = buscar(cliente_medico, "pré-operatória")
    pelo_laudo = buscar(cliente_medico, "tosse")

    assert [(r["consultation_id"], r["titulo"]) for r in pelo_editado["resultados"]] == [
        (editado, "Avaliação pré-operatória")
    ]
    assert [(r["consultation_id"], r["titulo"]) for r in pelo_laudo["resultados"]] == [(padrao, TITULO_PADRAO_DO_LAUDO)]

    cliente_medico.put(f"/consultations/{editado}", json={"titulo": TITULO_PADRAO_DO_LAUDO})

    assert buscar(cliente_medico, "gerado")["resultados"] == []
    assert buscar(cliente_medico, "pré-operatória")["resultados"] == []
