from typing import Callable
import pytest
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from app.dependencies.auth import get_current_user
from app.exceptions import AuthenticationError
from app.main import app

# abrir uma rota sem sessão é ato explícito: entra aqui, com o método, ou o teste falha
ROTAS_PUBLICAS = {
    ("GET", "/"),
    ("POST", "/auth/login"),
}

ROTAS_DE_DOCUMENTACAO = {
    ("Route", "/openapi.json"),
    ("Route", "/docs"),
    ("Route", "/docs/oauth2-redirect"),
    ("Route", "/redoc"),
}

# temporária: a MED-24 fecha o áudio e remove esta entrada junto com o mount
MONTAGENS_PUBLICAS_TEMPORARIAS = {
    ("Mount", "/audios"),
}

def depende_de(dependant: Dependant, alvo: Callable[..., object]) -> bool:
    return any(sub.call is alvo or depende_de(sub, alvo) for sub in dependant.dependencies)

def test_toda_rota_da_api_exige_sessao_ou_esta_na_allowlist() -> None:
    sem_sessao = {
        (metodo, rota.path)
        for rota in app.routes
        if isinstance(rota, APIRoute) and not depende_de(rota.dependant, get_current_user)
        for metodo in rota.methods
    }

    assert sem_sessao == ROTAS_PUBLICAS

def test_nada_fora_da_api_escapa_da_varredura() -> None:
    fora_da_api = {(type(rota).__name__, rota.path) for rota in app.routes if not isinstance(rota, APIRoute)}

    assert fora_da_api == ROTAS_DE_DOCUMENTACAO | MONTAGENS_PUBLICAS_TEMPORARIAS

@pytest.mark.parametrize("path", ["/patients/", "/consultations/", "/prescriptions/"])
def test_router_de_dominio_sem_token_devolve_401(client: TestClient, path: str) -> None:
    resposta = client.get(path)

    assert resposta.status_code == 401
    assert resposta.json() == {"detail": str(AuthenticationError())}
    assert resposta.headers["WWW-Authenticate"] == "Bearer"
