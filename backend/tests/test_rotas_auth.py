import secrets
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import AuthenticationError
from app.models.enums import Especialidade, Papel
from app.models.user import User
from app.repositories.user import UserRepository
from app.services import auth as auth_service
from app.utils.security import decodificar_token, hash_senha

CHAVES_DO_USUARIO = {"id", "name", "email", "role", "specialty", "patient_id"}
CAMPOS_INTERNOS = ("password_hash", "token_version", "failed_attempts", "locked_until")
CORPO_LOGIN_INVALIDO = {"detail": "E-mail ou senha inválidos."}

def nova_senha() -> str:
    return secrets.token_urlsafe(16)

def criar_conta(
    email: str, senha: Optional[str], papel: Papel = Papel.MEDICO, ativa: bool = True
) -> User:
    dados_de_medico = {"crm": f"{secrets.randbelow(10**6):06d}-SP", "specialty": Especialidade.CLINICA_GERAL}
    with SessionLocal() as db:
        return UserRepository(db).create(
            User(
                name="Conta de Teste",
                email=email,
                role=papel,
                password_hash=hash_senha(senha) if senha else None,
                is_active=ativa,
                **(dados_de_medico if papel is Papel.MEDICO else {}),
            )
        )

def entrar(client: TestClient, email: str, senha: str) -> httpx.Response:
    return client.post("/auth/login", data={"username": email, "password": senha})

def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}

def estado_da_conta(user_id: int) -> Any:
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT failed_attempts, locked_until, token_version FROM users WHERE id = :id"), {"id": user_id}
        ).one()

def executar(comando_sql: str, user_id: int) -> None:
    with engine.begin() as connection:
        connection.execute(text(comando_sql), {"id": user_id})

def test_login_devolve_token_e_usuario_sem_campos_internos_e_sem_cache(client: TestClient) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)

    resposta = entrar(client, "MEDICA@teste.com ", senha)

    corpo = resposta.json()
    assert resposta.status_code == 200
    assert set(corpo) == {"access_token", "token_type", "usuario"}
    assert corpo["token_type"] == "bearer"
    assert set(corpo["usuario"]) == CHAVES_DO_USUARIO
    assert corpo["usuario"]["role"] == Papel.MEDICO.value
    assert decodificar_token(corpo["access_token"])["sub"] == str(conta.id)
    assert not any(campo in resposta.text for campo in CAMPOS_INTERNOS)
    assert resposta.headers["Cache-Control"] == "no-store"
    assert resposta.headers["Pragma"] == "no-cache"

def test_me_devolve_o_usuario_da_sessao_sem_campos_internos(client: TestClient) -> None:
    senha = nova_senha()
    criar_conta("medica@teste.com", senha)
    login = entrar(client, "medica@teste.com", senha).json()

    resposta = client.get("/auth/me", headers=bearer(login["access_token"]))

    assert resposta.status_code == 200
    assert resposta.json() == login["usuario"]
    assert not any(campo in resposta.text for campo in CAMPOS_INTERNOS)

def test_os_quatro_401_do_login_sao_identicos(client: TestClient) -> None:
    senha = nova_senha()
    criar_conta("com-senha@teste.com", senha)
    criar_conta("sem-senha@teste.com", None)
    criar_conta("inativa@teste.com", senha, ativa=False)

    respostas = {
        "email-inexistente": entrar(client, "ninguem@teste.com", senha),
        "password-hash-nulo": entrar(client, "sem-senha@teste.com", senha),
        "conta-inativa": entrar(client, "inativa@teste.com", senha),
        "senha-errada": entrar(client, "com-senha@teste.com", nova_senha()),
    }

    assert {caso: r.status_code for caso, r in respostas.items()} == {caso: 401 for caso in respostas}
    assert len({r.content for r in respostas.values()}) == 1
    assert len({tuple(sorted(r.headers.items())) for r in respostas.values()}) == 1
    assert respostas["email-inexistente"].json() == CORPO_LOGIN_INVALIDO
    assert respostas["email-inexistente"].headers["WWW-Authenticate"] == "Bearer"

def test_caminhos_sem_conta_valida_tambem_pagam_o_bcrypt(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    senha = nova_senha()
    criar_conta("com-senha@teste.com", senha)
    criar_conta("sem-senha@teste.com", None)
    criar_conta("inativa@teste.com", senha, ativa=False)
    verificacoes: list[bool] = []
    verificar_de_verdade = auth_service.verificar_senha

    def espiao(senha_digitada: str, senha_hash: str) -> bool:
        verificacoes.append(senha_hash == auth_service.HASH_FICTICIO)
        return verificar_de_verdade(senha_digitada, senha_hash)

    monkeypatch.setattr(auth_service, "verificar_senha", espiao)

    por_caso = {}
    for caso, email in {
        "email-inexistente": "ninguem@teste.com",
        "password-hash-nulo": "sem-senha@teste.com",
        "conta-inativa": "inativa@teste.com",
        "senha-errada": "com-senha@teste.com",
    }.items():
        verificacoes.clear()
        entrar(client, email, nova_senha())
        por_caso[caso] = list(verificacoes)

    assert por_caso == {
        "email-inexistente": [True],
        "password-hash-nulo": [True],
        "conta-inativa": [True],
        "senha-errada": [False],
    }

def test_onze_tentativas_erradas_travam_a_conta_com_429_mesmo_com_a_senha_certa(client: TestClient) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)

    dez_primeiras = [entrar(client, "medica@teste.com", nova_senha()).status_code for _ in range(10)]
    decima_primeira = entrar(client, "medica@teste.com", nova_senha())
    com_a_senha_certa = entrar(client, "medica@teste.com", senha)

    assert dez_primeiras == [401] * 10
    assert estado_da_conta(conta.id).failed_attempts == 10
    for resposta in (decima_primeira, com_a_senha_certa):
        assert resposta.status_code == 429
        assert 1 <= int(resposta.headers["Retry-After"]) <= 300
        assert resposta.json() == {"detail": "Muitas tentativas. Tente novamente em alguns minutos."}
        assert "access_token" not in resposta.text

def test_login_certo_zera_o_contador_de_falhas(client: TestClient) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)
    for _ in range(3):
        entrar(client, "medica@teste.com", nova_senha())

    resposta = entrar(client, "medica@teste.com", senha)

    assert resposta.status_code == 200
    assert estado_da_conta(conta.id).failed_attempts == 0

@pytest.mark.parametrize(
    ("senha_certa", "status_esperado", "falhas_depois"),
    [(True, 200, 0), (False, 401, 1)],
    ids=["senha-certa-libera", "senha-errada-recomeca-a-contagem"],
)
def test_trava_vencida_libera_a_conta(
    client: TestClient, senha_certa: bool, status_esperado: int, falhas_depois: int
) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)
    executar(
        "UPDATE users SET failed_attempts = 10, locked_until = now() - interval '1 second' WHERE id = :id", conta.id
    )

    resposta = entrar(client, "medica@teste.com", senha if senha_certa else nova_senha())

    assert resposta.status_code == status_esperado
    assert estado_da_conta(conta.id).failed_attempts == falhas_depois

def test_falhas_simultaneas_nao_se_perdem() -> None:
    conta = criar_conta("medica@teste.com", nova_senha())

    def tentar() -> None:
        with SessionLocal() as db:
            with pytest.raises(AuthenticationError):
                auth_service.AuthService(db).login("medica@teste.com", nova_senha())

    with ThreadPoolExecutor(max_workers=8) as executor:
        for tentativa in [executor.submit(tentar) for _ in range(8)]:
            tentativa.result()

    assert estado_da_conta(conta.id).failed_attempts == 8

def token_de(client: TestClient, email: str, senha: str) -> str:
    return entrar(client, email, senha).json()["access_token"]

def trocar_senha(client: TestClient, token: str, senha_atual: str, nova_senha: str) -> httpx.Response:
    return client.post(
        "/auth/senha", json={"senha_atual": senha_atual, "nova_senha": nova_senha}, headers=bearer(token)
    )

def test_logout_derruba_o_token_da_sessao(client: TestClient) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)
    token = token_de(client, "medica@teste.com", senha)
    antes = client.get("/auth/me", headers=bearer(token))

    logout = client.post("/auth/logout", headers=bearer(token))
    depois = client.get("/auth/me", headers=bearer(token))

    assert antes.status_code == 200
    assert logout.status_code == 204
    assert logout.content == b""
    assert depois.status_code == 401
    assert estado_da_conta(conta.id).token_version == 2

def test_logout_sem_sessao_devolve_401(client: TestClient) -> None:
    assert client.post("/auth/logout").status_code == 401

def test_troca_de_senha_emite_token_novo_derruba_o_antigo_e_nao_usa_cache(client: TestClient) -> None:
    senha, senha_nova = nova_senha(), nova_senha()
    conta = criar_conta("medica@teste.com", senha)
    token_antigo = token_de(client, "medica@teste.com", senha)

    resposta = trocar_senha(client, token_antigo, senha, senha_nova)

    token_novo = resposta.json()["access_token"]
    assert resposta.status_code == 200
    assert set(resposta.json()) == {"access_token", "token_type", "usuario"}
    assert not any(campo in resposta.text for campo in CAMPOS_INTERNOS)
    assert resposta.headers["Cache-Control"] == "no-store"
    assert resposta.headers["Pragma"] == "no-cache"
    assert decodificar_token(token_novo)["ver"] == estado_da_conta(conta.id).token_version
    assert client.get("/auth/me", headers=bearer(token_novo)).status_code == 200
    assert client.get("/auth/me", headers=bearer(token_antigo)).status_code == 401
    assert entrar(client, "medica@teste.com", senha_nova).status_code == 200
    assert entrar(client, "medica@teste.com", senha).status_code == 401
    with engine.connect() as connection:
        assert connection.execute(
            text("SELECT password_changed_at IS NOT NULL FROM users WHERE id = :id"), {"id": conta.id}
        ).scalar_one()

def test_senha_atual_errada_devolve_409_conta_no_bloqueio_e_mantem_a_sessao(client: TestClient) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)
    token = token_de(client, "medica@teste.com", senha)

    resposta = trocar_senha(client, token, nova_senha(), nova_senha())

    assert resposta.status_code == 409
    assert resposta.json() == {"detail": "A senha atual não confere."}
    assert "WWW-Authenticate" not in resposta.headers
    assert estado_da_conta(conta.id).failed_attempts == 1
    assert client.get("/auth/me", headers=bearer(token)).status_code == 200

def test_troca_de_senha_respeita_o_bloqueio_do_login(client: TestClient) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)
    token = token_de(client, "medica@teste.com", senha)
    executar("UPDATE users SET failed_attempts = 9 WHERE id = :id", conta.id)

    decima = trocar_senha(client, token, nova_senha(), nova_senha())
    com_a_senha_certa = trocar_senha(client, token, senha, nova_senha())

    assert decima.status_code == 409
    assert estado_da_conta(conta.id).locked_until is not None
    assert com_a_senha_certa.status_code == 429
    assert 1 <= int(com_a_senha_certa.headers["Retry-After"]) <= 300
    assert entrar(client, "medica@teste.com", senha).status_code == 429

@pytest.mark.parametrize(
    ("senha_fora_da_politica", "erro"),
    [(secrets.token_urlsafe(16)[:7], "string_too_short"), ("ç" * 40, "value_error")],
    ids=["7-caracteres", "40-acentuados-80-bytes"],
)
def test_nova_senha_fora_da_politica_devolve_422_sem_ecoar_a_senha(
    client: TestClient, senha_fora_da_politica: str, erro: str
) -> None:
    senha = nova_senha()
    conta = criar_conta("medica@teste.com", senha)
    token = token_de(client, "medica@teste.com", senha)

    resposta = trocar_senha(client, token, senha, senha_fora_da_politica)

    assert resposta.status_code == 422
    assert resposta.json()["detail"][0]["type"] == erro
    assert "input" not in resposta.json()["detail"][0]
    assert senha_fora_da_politica not in resposta.text
    assert senha not in resposta.text
    assert estado_da_conta(conta.id).token_version == 1

def test_nenhum_422_da_api_ecoa_o_valor_enviado(cliente_medico: TestClient) -> None:
    valor = secrets.token_urlsafe(12)

    resposta = cliente_medico.post("/patients/", json={"name": "Paciente", "email": valor})

    assert resposta.status_code == 422
    assert "input" not in resposta.json()["detail"][0]
    assert valor not in resposta.text

def test_openapi_liga_o_botao_authorize_ao_login(client: TestClient) -> None:
    openapi = client.get("/openapi.json").json()

    esquema = openapi["components"]["securitySchemes"]["OAuth2PasswordBearer"]
    assert esquema["flows"]["password"]["tokenUrl"] == "/auth/login"
    assert "application/x-www-form-urlencoded" in openapi["paths"]["/auth/login"]["post"]["requestBody"]["content"]
    # a segunda entrada é a caixa de colar um token pronto (o mesmo cabeçalho Authorization: Bearer)
    assert openapi["paths"]["/auth/me"]["get"]["security"] == [{"OAuth2PasswordBearer": []}, {"HTTPBearer": []}]
