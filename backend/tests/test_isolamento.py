import sys
from collections.abc import Callable, Iterator
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from app.routers import consultation as consultation_router
from app.services.consultation import process_consultation_in_background
from tests.conftest import vincular_conta_do_paciente

BLOB_SINTETICO = b"nao-e-audio"
ID_INEXISTENTE = 999999
CORPO_PACIENTE_NAO_ENCONTRADO = {"detail": "Paciente não encontrado"}

@pytest.fixture
def sem_pipeline(pasta_de_audios: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    monkeypatch.setattr(consultation_router, "process_consultation_in_background", lambda consultation_id: None)
    yield pasta_de_audios

def criar_paciente(cliente: TestClient, email: str) -> int:
    return cliente.post("/patients/", json={"name": "Paciente Isolamento", "email": email}).json()["id"]

def criar_consulta(cliente: TestClient, paciente_id: int) -> int:
    return cliente.post("/consultations/", json={"paciente_id": paciente_id}).json()["id"]

def criar_receita(cliente: TestClient, paciente_id: int) -> int:
    return cliente.post(
        "/prescriptions/", json={"paciente_id": paciente_id, "titulo": "Receita", "conteudo": "Uso oral"}
    ).json()["id"]

def registros_no_banco() -> tuple[list[tuple[object, ...]], list[tuple[object, ...]]]:
    with engine.connect() as conexao:
        consultas = conexao.execute(text("SELECT id, laudo, status, audio_path FROM consultations ORDER BY id")).all()
        receitas = conexao.execute(text("SELECT id, titulo FROM prescriptions ORDER BY id")).all()
    return [tuple(linha) for linha in consultas], [tuple(linha) for linha in receitas]

def test_medico_le_consulta_receita_e_historico_de_outro_medico(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico, "a@teste.com")
    consulta_id = criar_consulta(cliente_medico, paciente_id)
    receita_id = criar_receita(cliente_medico, paciente_id)

    respostas = [
        cliente_outro_medico.get(caminho)
        for caminho in (
            f"/consultations/{consulta_id}",
            f"/consultations/{consulta_id}/prescriptions",
            f"/prescriptions/{receita_id}",
            f"/patients/{paciente_id}/consultations",
            f"/patients/{paciente_id}/prescriptions",
        )
    ]

    assert [resposta.status_code for resposta in respostas] == [200] * 5
    assert respostas[0].json()["id"] == consulta_id
    assert respostas[2].json()["id"] == receita_id

@pytest.mark.parametrize(
    ("metodo", "rota", "argumentos"),
    [
        ("PUT", "/consultations/{consulta}", {"json": {"laudo": "alterado por outro médico"}}),
        ("DELETE", "/consultations/{consulta}", {}),
        ("POST", "/consultations/{consulta}/audio", {"files": {"file": ("gravacao.webm", BLOB_SINTETICO, "audio/webm")}}),
        ("PUT", "/prescriptions/{receita}", {"json": {"titulo": "Alterada por outro médico"}}),
        ("DELETE", "/prescriptions/{receita}", {}),
    ],
    ids=["editar-consulta", "excluir-consulta", "enviar-audio", "editar-receita", "excluir-receita"],
)
def test_medico_que_nao_e_o_dono_recebe_o_404_do_inexistente_e_nada_muda(
    cliente_medico: TestClient,
    cliente_outro_medico: TestClient,
    sem_pipeline: Path,
    metodo: str,
    rota: str,
    argumentos: dict[str, object],
) -> None:
    paciente_id = criar_paciente(cliente_medico, "a@teste.com")
    ids = {"consulta": criar_consulta(cliente_medico, paciente_id), "receita": criar_receita(cliente_medico, paciente_id)}
    antes = registros_no_banco()

    resposta = cliente_outro_medico.request(metodo, rota.format(**ids), **argumentos)
    inexistente = cliente_outro_medico.request(
        metodo, rota.format(consulta=ID_INEXISTENTE, receita=ID_INEXISTENTE), **argumentos
    )

    assert resposta.status_code == 404
    assert resposta.json() == inexistente.json()
    assert registros_no_banco() == antes
    assert not sem_pipeline.exists() or list(sem_pipeline.iterdir()) == []

def test_o_dono_continua_editando_e_excluindo(cliente_medico: TestClient, cliente_outro_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico, "a@teste.com")
    consulta_id = criar_consulta(cliente_medico, paciente_id)
    receita_id = criar_receita(cliente_medico, paciente_id)

    laudo = cliente_medico.put(f"/consultations/{consulta_id}", json={"laudo": "revisado pelo dono"})
    titulo = cliente_medico.put(f"/prescriptions/{receita_id}", json={"titulo": "Revisada pelo dono"})
    exclusoes = [cliente_medico.delete(f"/prescriptions/{receita_id}"), cliente_medico.delete(f"/consultations/{consulta_id}")]

    assert (laudo.status_code, laudo.json()["laudo"]) == (200, "revisado pelo dono")
    assert (titulo.status_code, titulo.json()["titulo"]) == (200, "Revisada pelo dono")
    assert [exclusao.status_code for exclusao in exclusoes] == [204, 204]

@pytest.mark.parametrize(
    "rota", ["/patients/{id}", "/patients/{id}/consultations", "/patients/{id}/prescriptions"],
    ids=["cadastro", "consultas", "receitas"],
)
@pytest.mark.parametrize("vinculado_a_outro_prontuario", [False, True], ids=["sem-prontuario", "outro-prontuario"])
def test_paciente_recebe_o_404_do_inexistente_no_prontuario_de_outro(
    cliente_medico: TestClient, cliente_paciente: TestClient, rota: str, vinculado_a_outro_prontuario: bool
) -> None:
    alheio = criar_paciente(cliente_medico, "alheio@teste.com")
    criar_consulta(cliente_medico, alheio)
    criar_receita(cliente_medico, alheio)
    if vinculado_a_outro_prontuario:
        vincular_conta_do_paciente(criar_paciente(cliente_medico, "proprio@teste.com"))

    resposta = cliente_paciente.get(rota.format(id=alheio))
    inexistente = cliente_paciente.get(rota.format(id=ID_INEXISTENTE))

    assert resposta.status_code == 404
    assert resposta.json() == inexistente.json() == CORPO_PACIENTE_NAO_ENCONTRADO

def test_paciente_le_o_proprio_cadastro_e_historico(cliente_medico: TestClient, cliente_paciente: TestClient) -> None:
    proprio = criar_paciente(cliente_medico, "proprio@teste.com")
    vincular_conta_do_paciente(proprio)
    consulta_id = criar_consulta(cliente_medico, proprio)
    receita_id = criar_receita(cliente_medico, proprio)

    cadastro = cliente_paciente.get(f"/patients/{proprio}")
    consultas = cliente_paciente.get(f"/patients/{proprio}/consultations")
    receitas = cliente_paciente.get(f"/patients/{proprio}/prescriptions")

    assert [cadastro.status_code, consultas.status_code, receitas.status_code] == [200, 200, 200]
    assert cadastro.json()["id"] == proprio
    assert [consulta["id"] for consulta in consultas.json()] == [consulta_id]
    assert [receita["id"] for receita in receitas.json()] == [receita_id]

LISTAGENS = pytest.mark.parametrize(
    ("rota", "criar"),
    [("/consultations/", criar_consulta), ("/prescriptions/", criar_receita)],
    ids=["consultas", "receitas"],
)

def ids_da_listagem(cliente: TestClient, rota: str, **params: int) -> list[int]:
    resposta = cliente.get(rota, params=params)
    assert resposta.status_code == 200
    return [registro["id"] for registro in resposta.json()]

@LISTAGENS
def test_listagem_traz_so_os_registros_do_medico_logado_do_mais_novo_ao_mais_antigo(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, rota: str, criar: Callable[[TestClient, int], int]
) -> None:
    paciente_id = criar_paciente(cliente_medico, "a@teste.com")
    meus = [criar(cliente_medico, paciente_id) for _ in range(3)]
    do_outro = criar(cliente_outro_medico, paciente_id)
    mais_novo_primeiro = list(reversed(meus))

    assert ids_da_listagem(cliente_medico, rota) == mais_novo_primeiro
    assert ids_da_listagem(cliente_medico, rota, limit=2) == mais_novo_primeiro[:2]
    assert ids_da_listagem(cliente_medico, rota, limit=2, offset=2) == mais_novo_primeiro[2:]
    assert ids_da_listagem(cliente_outro_medico, rota) == [do_outro]

@LISTAGENS
@pytest.mark.parametrize(
    "params", [{"limit": 0}, {"limit": 101}, {"offset": -1}], ids=["limit-0", "limit-101", "offset-negativo"]
)
def test_paginacao_fora_da_faixa_devolve_422(
    cliente_medico: TestClient, rota: str, criar: Callable[[TestClient, int], int], params: dict[str, int]
) -> None:
    assert cliente_medico.get(rota, params=params).status_code == 422

def test_pipeline_de_consulta_que_sumiu_termina_sem_erro_e_sem_carregar_a_ia() -> None:
    assert process_consultation_in_background(ID_INEXISTENTE) is None
    assert "whisper" not in sys.modules
    assert "google.generativeai" not in sys.modules
