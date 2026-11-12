import secrets
from collections.abc import Iterator
import pytest
from fastapi.testclient import TestClient
from app.database import SessionLocal
from app.models.enums import Papel
from app.repositories.user import UserRepository
from app.utils.security import LIMITE_BCRYPT_BYTES, verificar_senha
from scripts import criar_admin, criar_usuario

EMAIL = "admin@teste.com"

def responder(monkeypatch: pytest.MonkeyPatch, entradas: list[str], senhas: list[str]) -> None:
    respostas: Iterator[str] = iter(entradas)
    digitadas: Iterator[str] = iter(senhas)
    monkeypatch.setattr("builtins.input", lambda _pergunta: next(respostas))
    monkeypatch.setattr(criar_usuario, "getpass", lambda _pergunta: next(digitadas))

def test_cria_o_administrador_com_hash_e_ele_entra_pelo_login(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], client: TestClient
) -> None:
    senha = secrets.token_urlsafe(16)
    responder(monkeypatch, ["", "Administração da Clínica", "nao-e-email", " Admin@Teste.com "], [senha, senha])

    criado = criar_admin.criar_admin()

    with SessionLocal() as db:
        conta = UserRepository(db).get_by_email(EMAIL)
        papel, crm, specialty, ativo = conta.role, conta.crm, conta.specialty, conta.is_active
        senha_confere = verificar_senha(senha, conta.password_hash)
    login = client.post("/auth/login", data={"username": EMAIL, "password": senha})
    sessao = {"Authorization": f"Bearer {login.json()['access_token']}"}
    me = client.get("/auth/me", headers=sessao)
    saida = capsys.readouterr().out
    assert criado is True
    assert (papel, crm, specialty, ativo) == (Papel.ADMINISTRADOR, None, None, True)
    assert senha_confere is True
    assert login.status_code == 200
    assert me.json()["role"] == "administrador"
    assert senha not in saida

def test_senha_fora_da_politica_ou_repetida_errada_e_pedida_de_novo(monkeypatch: pytest.MonkeyPatch) -> None:
    senha = secrets.token_urlsafe(16)
    longa = "é" * (LIMITE_BCRYPT_BYTES // 2 + 1)
    responder(monkeypatch, ["Admin", EMAIL], ["curta", longa, senha, "outra-senha-qualquer", senha, senha])

    criar_admin.criar_admin()

    with SessionLocal() as db:
        senha_confere = verificar_senha(senha, UserRepository(db).get_by_email(EMAIL).password_hash)
    assert senha_confere is True

def test_email_de_conta_existente_e_recusado_sem_pedir_senha(
    monkeypatch: pytest.MonkeyPatch, cliente_recepcionista: TestClient
) -> None:
    responder(monkeypatch, ["Admin", "recepcionista.da.suite@teste.com"], [])

    criado = criar_admin.criar_admin()

    with SessionLocal() as db:
        conta = UserRepository(db).get_by_email("recepcionista.da.suite@teste.com")
        papel = conta.role
    assert criado is False
    assert papel is Papel.RECEPCIONISTA
