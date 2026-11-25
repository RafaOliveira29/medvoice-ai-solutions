from typing import Callable
import pytest
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from app.dependencies.auth import get_current_user, get_onboarding_session, require_admin, require_paciente, require_staff
from app.exceptions import AuthenticationError
from app.main import app

# abrir uma rota sem sessão é ato explícito: entra aqui, com o método, ou o teste falha
ROTAS_PUBLICAS = {
    ("GET", "/"),
    ("POST", "/auth/login"),
    ("GET", "/auth/primeiro-acesso/{token}"),
    ("POST", "/auth/patient-access"),
    ("POST", "/auth/esqueci-senha"),
    ("POST", "/auth/redefinir-senha/{token}"),
}

# a sessão de primeiro acesso só abre estas: rota nova com ela, ou rota que a perdeu, faz o teste falhar
ROTAS_DE_ONBOARDING = {
    ("PUT", "/auth/completar-cadastro"),
    ("POST", "/auth/definir-senha"),
}

ROTAS_DE_DOCUMENTACAO = {
    ("Route", "/openapi.json"),
    ("Route", "/docs"),
    ("Route", "/docs/oauth2-redirect"),
    ("Route", "/redoc"),
}

def depende_de(dependant: Dependant, alvo: Callable[..., object]) -> bool:
    return any(sub.call is alvo or depende_de(sub, alvo) for sub in dependant.dependencies)

def rotas_onde(condicao: Callable[[Dependant], bool]) -> set[tuple[str, str]]:
    return {
        (metodo, rota.path)
        for rota in app.routes
        if isinstance(rota, APIRoute) and condicao(rota.dependant)
        for metodo in rota.methods
    }

def test_toda_rota_da_api_exige_sessao_ou_esta_na_allowlist() -> None:
    sem_sessao = rotas_onde(
        lambda dependant: not depende_de(dependant, get_current_user)
        and not depende_de(dependant, get_onboarding_session)
    )

    assert sem_sessao == ROTAS_PUBLICAS

def test_so_as_rotas_de_onboarding_aceitam_a_sessao_de_primeiro_acesso() -> None:
    com_onboarding = rotas_onde(lambda dependant: depende_de(dependant, get_onboarding_session))
    com_as_duas = rotas_onde(
        lambda dependant: depende_de(dependant, get_onboarding_session) and depende_de(dependant, get_current_user)
    )

    assert com_onboarding == ROTAS_DE_ONBOARDING
    assert com_as_duas == set()

# estas barreiras não mudam nenhuma resposta das rotas de hoje, que também declaram o papel:
# protegem a rota nova que esquecer o parâmetro, e só uma conferência da estrutura percebe se saírem
def rotas_sem_a_barreira(prefixo_valido: Callable[[str], bool], barreira: Callable[..., object]) -> set[str]:
    return {
        rota.path
        for rota in app.routes
        if isinstance(rota, APIRoute)
        and prefixo_valido(rota.path)
        and barreira not in {dependencia.dependency for dependencia in rota.dependencies}
    }

def test_todo_router_de_dominio_entra_com_a_sessao_obrigatoria() -> None:
    assert rotas_sem_a_barreira(lambda path: path != "/" and not path.startswith("/auth/"), get_current_user) == set()

def test_o_router_do_portal_exige_o_paciente_em_toda_rota() -> None:
    assert rotas_sem_a_barreira(lambda path: path.startswith("/me/"), require_paciente) == set()

def test_o_router_do_administrador_exige_o_administrador_em_toda_rota() -> None:
    rotas_do_admin = {rota.path for rota in app.routes if isinstance(rota, APIRoute) and rota.path.startswith("/admin/")}

    assert rotas_do_admin != set()
    assert rotas_sem_a_barreira(lambda path: path.startswith("/admin/"), require_admin) == set()

def test_o_router_do_perfil_exige_a_equipe_em_toda_rota() -> None:
    rotas_do_perfil = {rota.path for rota in app.routes if isinstance(rota, APIRoute) and rota.path.startswith("/perfil")}

    assert rotas_do_perfil != set()
    assert rotas_sem_a_barreira(lambda path: path.startswith("/perfil"), require_staff) == set()

def test_o_swagger_oferece_a_caixa_de_colar_o_token_alem_do_login() -> None:
    esquemas = app.openapi()["components"]["securitySchemes"]

    assert esquemas["HTTPBearer"] == {"type": "http", "scheme": "bearer"}
    assert esquemas["OAuth2PasswordBearer"]["type"] == "oauth2"

def test_nada_fora_da_api_escapa_da_varredura() -> None:
    fora_da_api = {(type(rota).__name__, rota.path) for rota in app.routes if not isinstance(rota, APIRoute)}

    assert fora_da_api == ROTAS_DE_DOCUMENTACAO

@pytest.mark.parametrize("path", ["/patients/", "/consultations/", "/prescriptions/", "/doctors"])
def test_router_de_dominio_sem_token_devolve_401(client: TestClient, path: str) -> None:
    resposta = client.get(path)

    assert resposta.status_code == 401
    assert resposta.json() == {"detail": str(AuthenticationError())}
    assert resposta.headers["WWW-Authenticate"] == "Bearer"
