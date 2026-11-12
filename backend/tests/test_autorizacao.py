import secrets
from collections.abc import Callable, Iterator
from datetime import timedelta
from typing import Optional
import jwt
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.config import settings
from app.database import SessionLocal, engine
from app.dependencies.auth import (
    atendimento_required,
    qualquer_papel,
    require_admin,
    require_cadastro,
    require_clinico,
    require_exclusao_de_ficha,
    require_medico,
    require_paciente,
    require_recepcionista,
    require_staff,
)
from app.exceptions import AuthenticationError, BusinessRuleError, ForbiddenError, InvalidDataError, NotFoundError
from app.main import app, registrar_handlers_de_dominio
from app.models.enums import EscopoJwt, Especialidade, Papel
from app.models.user import User
from app.repositories.user import UserRepository
from app.schemas.auth import CurrentUser
from app.utils.datetime import agora
from app.utils.security import criar_access_token

CORPO_401 = {"detail": str(AuthenticationError())}
CORPO_403 = {"detail": str(ForbiddenError())}

ALIASES: dict[str, Callable[..., CurrentUser]] = {
    "qualquer": qualquer_papel,
    "atendimento": atendimento_required,
    "admin": require_admin,
    "cadastro": require_cadastro,
    "exclusao-de-ficha": require_exclusao_de_ficha,
    "medico": require_medico,
    "recepcionista": require_recepcionista,
    "paciente": require_paciente,
    "staff": require_staff,
    "clinico": require_clinico,
}

PAPEIS_LIBERADOS = {
    "qualquer": {Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE, Papel.ADMINISTRADOR},
    "atendimento": {Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE},
    "admin": {Papel.ADMINISTRADOR},
    "cadastro": {Papel.MEDICO, Papel.RECEPCIONISTA, Papel.ADMINISTRADOR},
    "exclusao-de-ficha": {Papel.MEDICO, Papel.ADMINISTRADOR},
    "medico": {Papel.MEDICO},
    "recepcionista": {Papel.RECEPCIONISTA},
    "paciente": {Papel.PACIENTE},
    "staff": {Papel.MEDICO, Papel.RECEPCIONISTA},
    "clinico": {Papel.MEDICO, Papel.PACIENTE},
}

EXCECOES = {
    "dado-invalido": InvalidDataError,
    "nao-encontrado": NotFoundError,
    "proibido": ForbiddenError,
    "regra": BusinessRuleError,
    "sessao": AuthenticationError,
}

def rota_protegida(dependency: Callable[..., CurrentUser]) -> Callable[[CurrentUser], dict[str, str]]:
    def endpoint(usuario: CurrentUser = Depends(dependency)) -> dict[str, str]:
        return {"role": usuario.role.value}
    return endpoint

# app só do teste: rota de teste no app principal viraria furo na varredura de app.routes (MED-22)
app_de_teste = FastAPI()
registrar_handlers_de_dominio(app_de_teste)
for nome_do_alias, alias in ALIASES.items():
    app_de_teste.add_api_route(f"/{nome_do_alias}", rota_protegida(alias), methods=["GET"])

@app_de_teste.get("/erro/{tipo}")
def levantar(tipo: str, mensagem: Optional[str] = None) -> None:
    raise EXCECOES[tipo](mensagem) if mensagem else EXCECOES[tipo]()

@pytest.fixture
def cliente() -> Iterator[TestClient]:
    with TestClient(app_de_teste) as test_client:
        yield test_client

def criar_usuario(papel: Papel) -> User:
    dados_de_medico = {"crm": f"{secrets.randbelow(10**6):06d}-SP", "specialty": Especialidade.CLINICA_GERAL}
    with SessionLocal() as db:
        return UserRepository(db).create(
            User(
                name=f"Conta {papel.value}",
                email=f"{papel.value}@teste.com",
                role=papel,
                **(dados_de_medico if papel is Papel.MEDICO else {}),
            )
        )

def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}

def sessao_de(usuario: User) -> dict[str, str]:
    return bearer(criar_access_token(usuario.id, usuario.token_version))

def claims_de(usuario: User) -> dict[str, object]:
    instante = agora()
    return {
        "sub": str(usuario.id),
        "ver": usuario.token_version,
        "scope": EscopoJwt.FULL.value,
        "iat": instante,
        "exp": instante + timedelta(hours=1),
    }

def test_require_medico_libera_o_medico_e_barra_a_recepcionista(cliente: TestClient) -> None:
    medico = criar_usuario(Papel.MEDICO)
    recepcionista = criar_usuario(Papel.RECEPCIONISTA)

    resposta_do_medico = cliente.get("/medico", headers=sessao_de(medico))
    resposta_da_recepcionista = cliente.get("/medico", headers=sessao_de(recepcionista))

    assert resposta_do_medico.status_code == 200
    assert resposta_do_medico.json() == {"role": Papel.MEDICO.value}
    assert resposta_da_recepcionista.status_code == 403
    assert resposta_da_recepcionista.json() == CORPO_403

def test_cada_alias_libera_so_os_papeis_combinados(cliente: TestClient) -> None:
    usuarios = {papel: criar_usuario(papel) for papel in Papel}

    obtido = {
        (alias, papel): cliente.get(f"/{alias}", headers=sessao_de(usuario)).status_code
        for alias in ALIASES
        for papel, usuario in usuarios.items()
    }

    esperado = {
        (alias, papel): 200 if papel in PAPEIS_LIBERADOS[alias] else 403
        for alias in ALIASES
        for papel in usuarios
    }
    assert obtido == esperado

def test_todo_token_recusado_devolve_o_mesmo_401(cliente: TestClient) -> None:
    medico = criar_usuario(Papel.MEDICO)
    tokens_recusados: dict[str, Optional[str]] = {
        "sem-token": None,
        "expirado": criar_access_token(medico.id, medico.token_version, duracao=timedelta(seconds=-1)),
        "onboarding-vencido": criar_access_token(
            medico.id, medico.token_version, escopo=EscopoJwt.ONBOARDING, duracao=timedelta(seconds=-1)
        ),
        "escopo-desconhecido": jwt.encode(
            {**claims_de(medico), "scope": "admin"}, settings.JWT_SECRET, algorithm="HS256"
        ),
        "outro-segredo": jwt.encode(claims_de(medico), secrets.token_urlsafe(48), algorithm="HS256"),
        "sub-nao-numerico": jwt.encode(
            {**claims_de(medico), "sub": "nao-numerico"}, settings.JWT_SECRET, algorithm="HS256"
        ),
        "malformado": secrets.token_urlsafe(24),
    }

    respostas = {
        caso: cliente.get("/qualquer", headers=bearer(token) if token else {})
        for caso, token in tokens_recusados.items()
    }

    assert {caso: r.status_code for caso, r in respostas.items()} == {caso: 401 for caso in tokens_recusados}
    assert {r.content for r in respostas.values()} == {respostas["sem-token"].content}
    assert respostas["sem-token"].json() == CORPO_401
    assert all(r.headers["WWW-Authenticate"] == "Bearer" for r in respostas.values())

@pytest.mark.parametrize(
    "comando_sql",
    [
        "UPDATE users SET is_active = false WHERE id = :id",
        "UPDATE users SET token_version = token_version + 1 WHERE id = :id",
        "DELETE FROM users WHERE id = :id",
    ],
    ids=["usuario-desativado", "token-version-incrementada", "usuario-apagado"],
)
def test_mudanca_no_banco_derruba_o_token_ja_emitido_no_request_seguinte(
    cliente: TestClient, comando_sql: str
) -> None:
    medico = criar_usuario(Papel.MEDICO)
    sessao = sessao_de(medico)
    antes = cliente.get("/qualquer", headers=sessao)

    with engine.begin() as connection:
        connection.execute(text(comando_sql), {"id": medico.id})
    depois = cliente.get("/qualquer", headers=sessao)

    assert antes.status_code == 200
    assert depois.status_code == 401
    assert depois.json() == CORPO_401

@pytest.mark.parametrize(
    ("tipo", "status_esperado"),
    [("dado-invalido", 400), ("nao-encontrado", 404), ("proibido", 403), ("regra", 409), ("sessao", 401)],
)
def test_excecao_de_dominio_vira_o_status_combinado_com_o_corpo_do_httpexception(
    cliente: TestClient, tipo: str, status_esperado: int
) -> None:
    resposta = cliente.get(f"/erro/{tipo}")

    assert resposta.status_code == status_esperado
    assert resposta.json() == {"detail": str(EXCECOES[tipo]())}
    assert (resposta.headers.get("WWW-Authenticate") == "Bearer") is (status_esperado == 401)

def test_excecao_de_dominio_aceita_mensagem_propria(cliente: TestClient) -> None:
    resposta = cliente.get("/erro/nao-encontrado", params={"mensagem": "Consulta não encontrada"})

    assert resposta.status_code == 404
    assert resposta.json() == {"detail": "Consulta não encontrada"}

def test_app_principal_registra_os_quatro_handlers_de_dominio() -> None:
    assert set(EXCECOES.values()) <= set(app.exception_handlers)

def onboarding_de(usuario: User) -> dict[str, str]:
    return bearer(
        criar_access_token(usuario.id, usuario.token_version, escopo=EscopoJwt.ONBOARDING, duracao=timedelta(minutes=30))
    )

def test_token_valido_de_onboarding_em_rota_comum_recebe_403_de_escopo(cliente: TestClient) -> None:
    resposta = cliente.get("/qualquer", headers=onboarding_de(criar_usuario(Papel.PACIENTE)))

    assert resposta.status_code == 403
    assert resposta.json() == CORPO_403
    assert resposta.headers["WWW-Authenticate"] == 'Bearer error="insufficient_scope"'

def test_token_de_onboarding_revogado_continua_401(cliente: TestClient) -> None:
    paciente = criar_usuario(Papel.PACIENTE)
    sessao = onboarding_de(paciente)
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE users SET token_version = token_version + 1 WHERE id = :id"), {"id": paciente.id}
        )

    resposta = cliente.get("/qualquer", headers=sessao)

    assert resposta.status_code == 401
    assert resposta.json() == CORPO_401

def test_o_403_de_papel_nao_traz_o_cabecalho_de_escopo(cliente: TestClient) -> None:
    resposta = cliente.get("/medico", headers=sessao_de(criar_usuario(Papel.RECEPCIONISTA)))

    assert resposta.status_code == 403
    assert "WWW-Authenticate" not in resposta.headers
