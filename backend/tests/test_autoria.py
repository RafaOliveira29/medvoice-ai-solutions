import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from app.database import SessionLocal, engine
from app.main import app
from app.models.enums import Especialidade, Papel
from app.models.user import User
from app.repositories.user import UserRepository

REGISTROS = pytest.mark.parametrize(
    ("rota", "tabela", "campos"),
    [
        ("/consultations/", "consultations", {}),
        ("/prescriptions/", "prescriptions", {"titulo": "Receita", "conteudo": "Uso oral"}),
    ],
    ids=["consulta", "receita"],
)

def id_da_sessao(cliente: TestClient) -> int:
    return cliente.get("/auth/me").json()["id"]

def criar_outro_medico() -> int:
    with SessionLocal() as db:
        return UserRepository(db).create(
            User(
                name="Outro médico",
                email="outro.medico@teste.com",
                role=Papel.MEDICO,
                specialty=Especialidade.CARDIOLOGIA,
                crm="000002-SP",
            )
        ).id

def criar_paciente(cliente: TestClient) -> int:
    return cliente.post("/patients/", json={"name": "Paciente Autoria"}).json()["id"]

def medico_no_banco(tabela: str, registro_id: int) -> int:
    with engine.connect() as conexao:
        return conexao.execute(
            text(f"SELECT medico_id FROM {tabela} WHERE id = :id"), {"id": registro_id}
        ).scalar_one()

@REGISTROS
def test_post_grava_o_medico_da_sessao_e_ignora_o_medico_id_do_corpo(
    cliente_medico: TestClient, rota: str, tabela: str, campos: dict[str, str]
) -> None:
    medico_da_sessao = id_da_sessao(cliente_medico)
    outro_medico = criar_outro_medico()
    paciente_id = criar_paciente(cliente_medico)

    resposta = cliente_medico.post(rota, json={"paciente_id": paciente_id, "medico_id": outro_medico, **campos})

    assert resposta.status_code == 201
    assert resposta.json()["medico_id"] == medico_da_sessao
    assert medico_no_banco(tabela, resposta.json()["id"]) == medico_da_sessao

@REGISTROS
def test_banco_recusa_apagar_o_medico_dono_de_um_registro(
    cliente_medico: TestClient, rota: str, tabela: str, campos: dict[str, str]
) -> None:
    medico_id = id_da_sessao(cliente_medico)
    paciente_id = criar_paciente(cliente_medico)
    assert cliente_medico.post(rota, json={"paciente_id": paciente_id, **campos}).status_code == 201

    with pytest.raises(IntegrityError, match=f"{tabela}_medico_id_fkey"):
        with engine.begin() as conexao:
            conexao.execute(text("DELETE FROM users WHERE id = :id"), {"id": medico_id})

    with engine.connect() as conexao:
        assert conexao.execute(text("SELECT count(*) FROM users WHERE id = :id"), {"id": medico_id}).scalar_one() == 1

def test_api_nao_expoe_exclusao_de_usuario() -> None:
    exclusoes_de_usuario = [
        rota.path
        for rota in app.routes
        if isinstance(rota, APIRoute) and "DELETE" in rota.methods and rota.path.startswith("/users")
    ]

    assert exclusoes_de_usuario == []
