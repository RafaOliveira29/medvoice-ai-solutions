import secrets
from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import ForbiddenError
from app.main import app
from app.models.enums import Especialidade, Papel
from app.models.user import User
from app.repositories.user import UserRepository
from app.services.admin import MENSAGEM_EMAIL_EM_USO
from app.services.auth import MENSAGEM_SENHA_ATUAL_INVALIDA
from app.services.perfil import MENSAGEM_SENHA_PARA_TROCAR_EMAIL
from app.utils.security import hash_senha

CHAVES_DO_PERFIL = {"id", "name", "email", "phone", "role", "specialty", "crm"}
CORPO_403 = {"detail": str(ForbiddenError())}
EMAIL_DO_MEDICO = "medica.do.perfil@teste.com"
EMAIL_NOVO = "medica.nova@teste.com"

@pytest.fixture
def medico_com_senha(client: TestClient) -> tuple[TestClient, str]:
    senha = secrets.token_urlsafe(16)
    with SessionLocal() as db:
        UserRepository(db).create(
            User(
                name="Médica do Perfil",
                email=EMAIL_DO_MEDICO,
                role=Papel.MEDICO,
                password_hash=hash_senha(senha),
                specialty=Especialidade.CARDIOLOGIA,
                crm="123456-SP",
            )
        )
    token = client.post("/auth/login", data={"username": EMAIL_DO_MEDICO, "password": senha}).json()["access_token"]
    return TestClient(app, headers={"Authorization": f"Bearer {token}"}), senha

def corpo(**campos: Any) -> dict[str, Any]:
    return {"name": "Médica do Perfil", "email": EMAIL_DO_MEDICO, "phone": None, **campos}

def conta_no_banco(email: str) -> dict[str, Any]:
    with engine.connect() as conexao:
        linha = conexao.execute(
            text("SELECT name, email, phone, failed_attempts FROM users WHERE lower(email) = :email"), {"email": email}
        ).mappings().one()
    return dict(linha)

def detalhe(resposta: Any) -> Any:
    return resposta.json()["detail"]

def test_medico_le_o_proprio_perfil_com_crm_e_especialidade(medico_com_senha: tuple[TestClient, str]) -> None:
    cliente, _ = medico_com_senha

    resposta = cliente.get("/perfil")

    assert resposta.status_code == 200
    perfil = resposta.json()
    assert set(perfil) == CHAVES_DO_PERFIL
    assert (perfil["email"], perfil["role"], perfil["crm"], perfil["specialty"], perfil["phone"]) == (
        EMAIL_DO_MEDICO, "medico", "123456-SP", "cardiologia", None
    )

def test_recepcionista_le_o_proprio_perfil_sem_crm(cliente_recepcionista: TestClient) -> None:
    resposta = cliente_recepcionista.get("/perfil")

    assert resposta.status_code == 200
    assert set(resposta.json()) == CHAVES_DO_PERFIL
    assert (resposta.json()["role"], resposta.json()["crm"], resposta.json()["specialty"]) == ("recepcionista", None, None)

def test_nome_e_telefone_mudam_sem_pedir_a_senha(medico_com_senha: tuple[TestClient, str]) -> None:
    cliente, _ = medico_com_senha

    resposta = cliente.put("/perfil", json=corpo(name="Dra. Helena Prado", phone="(19) 99999-0000"))

    assert resposta.status_code == 200
    assert (resposta.json()["name"], resposta.json()["phone"]) == ("Dra. Helena Prado", "(19) 99999-0000")
    assert conta_no_banco(EMAIL_DO_MEDICO)["phone"] == "(19) 99999-0000"
    assert cliente.get("/auth/me").json()["name"] == "Dra. Helena Prado"

def test_telefone_vazio_apaga_o_telefone(medico_com_senha: tuple[TestClient, str]) -> None:
    cliente, _ = medico_com_senha
    cliente.put("/perfil", json=corpo(phone="(19) 99999-0000"))

    resposta = cliente.put("/perfil", json=corpo(phone="   "))

    assert (resposta.status_code, resposta.json()["phone"]) == (200, None)
    assert conta_no_banco(EMAIL_DO_MEDICO)["phone"] is None

def test_trocar_o_email_sem_a_senha_atual_responde_400_e_nada_muda(medico_com_senha: tuple[TestClient, str]) -> None:
    cliente, _ = medico_com_senha

    resposta = cliente.put("/perfil", json=corpo(name="Nome Que Não Fica", email=EMAIL_NOVO))

    assert (resposta.status_code, detalhe(resposta)) == (400, MENSAGEM_SENHA_PARA_TROCAR_EMAIL)
    assert conta_no_banco(EMAIL_DO_MEDICO)["name"] == "Médica do Perfil"

def test_senha_atual_errada_responde_409_conta_a_falha_e_nada_muda(medico_com_senha: tuple[TestClient, str]) -> None:
    cliente, _ = medico_com_senha

    resposta = cliente.put("/perfil", json=corpo(email=EMAIL_NOVO, senha_atual=secrets.token_urlsafe(16)))

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_SENHA_ATUAL_INVALIDA)
    conta = conta_no_banco(EMAIL_DO_MEDICO)
    assert (conta["email"], conta["failed_attempts"]) == (EMAIL_DO_MEDICO, 1)

def test_com_a_senha_o_email_muda_a_sessao_continua_e_o_login_passa_a_ser_pelo_novo(
    medico_com_senha: tuple[TestClient, str], client: TestClient
) -> None:
    cliente, senha = medico_com_senha

    resposta = cliente.put("/perfil", json=corpo(email="  Medica.Nova@Teste.com ", senha_atual=senha))
    login_antigo = client.post("/auth/login", data={"username": EMAIL_DO_MEDICO, "password": senha}).status_code
    login_novo = client.post("/auth/login", data={"username": EMAIL_NOVO, "password": senha}).status_code

    assert (resposta.status_code, resposta.json()["email"]) == (200, EMAIL_NOVO)
    assert "senha_atual" not in resposta.json()
    assert cliente.get("/perfil").status_code == 200
    assert (login_antigo, login_novo) == (401, 200)

def test_email_de_outra_conta_responde_409_mesmo_em_outra_caixa_e_nada_muda(
    medico_com_senha: tuple[TestClient, str], cliente_recepcionista: TestClient
) -> None:
    cliente, senha = medico_com_senha
    da_recepcao = cliente_recepcionista.get("/perfil").json()["email"]

    resposta = cliente.put("/perfil", json=corpo(name="Nome Que Não Fica", email=da_recepcao.upper(), senha_atual=senha))

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_EMAIL_EM_USO)
    assert conta_no_banco(EMAIL_DO_MEDICO)["name"] == "Médica do Perfil"

def test_senha_errada_com_email_de_outra_conta_nao_revela_que_a_conta_existe(
    medico_com_senha: tuple[TestClient, str], cliente_recepcionista: TestClient
) -> None:
    cliente, _ = medico_com_senha
    da_recepcao = cliente_recepcionista.get("/perfil").json()["email"]

    resposta = cliente.put("/perfil", json=corpo(email=da_recepcao, senha_atual=secrets.token_urlsafe(16)))

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_SENHA_ATUAL_INVALIDA)

def test_o_proprio_email_em_outra_caixa_nao_conta_como_troca(medico_com_senha: tuple[TestClient, str]) -> None:
    cliente, _ = medico_com_senha

    resposta = cliente.put("/perfil", json=corpo(email=EMAIL_DO_MEDICO.upper()))

    assert (resposta.status_code, resposta.json()["email"]) == (200, EMAIL_DO_MEDICO)

@pytest.mark.parametrize(
    "campo",
    [{"crm": "654321-SP"}, {"specialty": "pediatria"}, {"role": "administrador"}, {"is_active": False}],
    ids=["crm", "especialidade", "papel", "ativo"],
)
def test_campo_do_administrador_no_corpo_responde_422_e_nada_muda(
    medico_com_senha: tuple[TestClient, str], campo: dict[str, Any]
) -> None:
    cliente, _ = medico_com_senha

    resposta = cliente.put("/perfil", json=corpo(name="Nome Que Não Fica", **campo))

    assert resposta.status_code == 422
    perfil = cliente.get("/perfil").json()
    assert (perfil["name"], perfil["crm"], perfil["specialty"], perfil["role"]) == (
        "Médica do Perfil", "123456-SP", "cardiologia", "medico"
    )

@pytest.mark.parametrize(
    "campos",
    [{"name": "A"}, {"name": None}, {"email": "sem-arroba"}, {"phone": "9" * 21}, {"email": EMAIL_NOVO, "senha_atual": "curta"}],
    ids=["nome-curto", "nome-nulo", "email-invalido", "telefone-longo", "senha-curta"],
)
def test_formato_invalido_responde_422(medico_com_senha: tuple[TestClient, str], campos: dict[str, Any]) -> None:
    cliente, _ = medico_com_senha

    assert cliente.put("/perfil", json=corpo(**campos)).status_code == 422

@pytest.mark.parametrize("papel", ["cliente_paciente", "cliente_admin"])
@pytest.mark.parametrize("metodo", ["GET", "PUT"])
def test_paciente_e_administrador_recebem_403(request: pytest.FixtureRequest, papel: str, metodo: str) -> None:
    cliente: TestClient = request.getfixturevalue(papel)

    resposta = cliente.request(metodo, "/perfil", json=corpo() if metodo == "PUT" else None)

    assert (resposta.status_code, resposta.json()) == (403, CORPO_403)

@pytest.mark.parametrize("metodo", ["GET", "PUT"])
def test_sem_sessao_responde_401(client: TestClient, metodo: str) -> None:
    assert client.request(metodo, "/perfil", json=corpo() if metodo == "PUT" else None).status_code == 401
