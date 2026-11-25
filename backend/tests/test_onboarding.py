import logging
import secrets
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import AuthenticationError
from app.models.enums import EscopoJwt, Papel, TipoToken
from app.models.user import User
from app.repositories.user import UserRepository
from app.schemas.auth import SessaoDeOnboarding
from app.services.auth_token import MENSAGEM_LINK_INVALIDO, AuthTokenService
from app.services.onboarding import OnboardingService
from app.utils.logs import MascararUrl
from app.utils.security import decodificar_token, gerar_token

CORPO_LINK_INVALIDO = {"detail": MENSAGEM_LINK_INVALIDO}
ESCOPO_INSUFICIENTE = 'Bearer error="insufficient_scope"'
NOME_DO_PACIENTE = "Paciente do Onboarding"
EMAIL_DO_PACIENTE = "paciente.onboarding@teste.com"
CONCORRENTES = 4
ESPERA_MAXIMA = 30
FORMATO_DO_ACCESS_LOG = '%s - "%s %s HTTP/%s" %d'

def nova_senha() -> str:
    return secrets.token_urlsafe(16)

def preparar_paciente(telefone: Optional[str] = None) -> tuple[int, int]:
    with SessionLocal() as db:
        conta = UserRepository(db).create(User(name=NOME_DO_PACIENTE, email=EMAIL_DO_PACIENTE, role=Papel.PACIENTE))
        conta_id = conta.id
    with engine.begin() as connection:
        patient_id = connection.execute(
            text(
                "INSERT INTO patients (name, email, phone, user_id) "
                "VALUES (:nome, :email, :telefone, :user_id) RETURNING id"
            ),
            {"nome": NOME_DO_PACIENTE, "email": EMAIL_DO_PACIENTE, "telefone": telefone, "user_id": conta_id},
        ).scalar_one()
    return conta_id, patient_id

def gerar_link(user_id: int, tipo: TipoToken = TipoToken.PRIMEIRO_ACESSO) -> str:
    with SessionLocal() as db:
        return AuthTokenService(db).gerar(user_id, tipo, criado_por=None)

def id_do_link(token: str) -> int:
    with SessionLocal() as db:
        return AuthTokenService(db).espiar(token, TipoToken.PRIMEIRO_ACESSO).id

def link_pendente(token: str) -> bool:
    try:
        id_do_link(token)
    except AuthenticationError:
        return False
    return True

def tem_senha(user_id: int) -> bool:
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT password_hash IS NOT NULL FROM users WHERE id = :id"), {"id": user_id}
        ).scalar_one()

def cadastro_gravado(patient_id: int) -> Any:
    with engine.connect() as connection:
        return tuple(
            connection.execute(
                text("SELECT age, gender, phone, observations FROM patients WHERE id = :id"), {"id": patient_id}
            ).one()
        )

def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}

def espiar(client: TestClient, token: str) -> httpx.Response:
    return client.get(f"/auth/primeiro-acesso/{token}")

def pedir_sessao(client: TestClient, token: str) -> httpx.Response:
    return client.post("/auth/patient-access", json={"token": token})

def abrir_sessao(client: TestClient, token: str) -> str:
    resposta = pedir_sessao(client, token)
    assert resposta.status_code == 200
    return resposta.json()["access_token"]

def completar(client: TestClient, sessao: str, **campos: object) -> httpx.Response:
    return client.put("/auth/completar-cadastro", json=campos, headers=bearer(sessao))

def definir(client: TestClient, sessao: str, senha: str) -> httpx.Response:
    return client.post("/auth/definir-senha", json={"nova_senha": senha}, headers=bearer(sessao))

def test_espiar_o_link_duas_vezes_mostra_o_mesmo_e_nao_gasta(client: TestClient) -> None:
    conta, _ = preparar_paciente()
    token = gerar_link(conta)

    primeira, segunda = espiar(client, token), espiar(client, token)

    assert (primeira.status_code, segunda.status_code) == (200, 200)
    corpo = primeira.json()
    assert corpo == segunda.json()
    assert set(corpo) == {"nome", "email_mascarado", "expira_em"}
    assert (corpo["nome"], corpo["email_mascarado"]) == (NOME_DO_PACIENTE, "p***@teste.com")
    assert primeira.headers["Cache-Control"] == "no-store"
    continua_pendente = link_pendente(token)
    assert continua_pendente

def test_depois_de_definir_a_senha_o_mesmo_link_e_recusado(client: TestClient) -> None:
    conta, _ = preparar_paciente()
    token = gerar_link(conta)
    sessao = abrir_sessao(client, token)

    definida = definir(client, sessao, nova_senha())
    espiada, reaberta = espiar(client, token), pedir_sessao(client, token)

    assert definida.status_code == 200
    assert (espiada.status_code, espiada.json()) == (401, CORPO_LINK_INVALIDO)
    assert (reaberta.status_code, reaberta.json()) == (401, CORPO_LINK_INVALIDO)

def test_sessao_de_onboarding_recebe_403_em_rota_comum_e_completa_o_cadastro(client: TestClient) -> None:
    conta, _ = preparar_paciente()
    sessao = abrir_sessao(client, gerar_link(conta))

    consultas = client.get("/consultations/", headers=bearer(sessao))
    cadastro = completar(client, sessao, age=30)

    assert consultas.status_code == 403
    assert consultas.headers["WWW-Authenticate"] == ESCOPO_INSUFICIENTE
    assert cadastro.status_code == 200

def link_de_redefinicao(conta: int) -> str:
    return gerar_link(conta, TipoToken.RESET_SENHA)

def link_inexistente(conta: int) -> str:
    return gerar_token()

@pytest.mark.parametrize("preparar_link", [link_de_redefinicao, link_inexistente], ids=lambda f: f.__name__)
def test_link_que_nao_e_de_primeiro_acesso_recebe_401(client: TestClient, preparar_link: Any) -> None:
    conta, _ = preparar_paciente()
    token = preparar_link(conta)

    espiada, aberta = espiar(client, token), pedir_sessao(client, token)

    assert (espiada.status_code, espiada.json()) == (401, CORPO_LINK_INVALIDO)
    assert (aberta.status_code, aberta.json()) == (401, CORPO_LINK_INVALIDO)

def test_a_sessao_de_onboarding_dura_30_minutos_e_leva_o_link(client: TestClient) -> None:
    conta, _ = preparar_paciente()
    token = gerar_link(conta)
    resposta = pedir_sessao(client, token)

    corpo = resposta.json()
    chaves, payload, link = set(corpo), decodificar_token(corpo["access_token"], EscopoJwt.ONBOARDING), id_do_link(token)
    assert resposta.headers["Cache-Control"] == "no-store"
    assert chaves == {"access_token", "token_type"}
    assert (payload["exp"] - payload["iat"], payload["lnk"], payload["sub"]) == (1800, link, str(conta))

def test_completar_cadastro_grava_so_o_que_veio(client: TestClient) -> None:
    conta, paciente = preparar_paciente(telefone="(19) 99999-0000")
    sessao = abrir_sessao(client, gerar_link(conta))

    resposta = completar(client, sessao, age=42, gender="Feminino")

    assert resposta.status_code == 200
    assert resposta.json() == {"age": 42, "gender": "Feminino", "phone": "(19) 99999-0000", "observations": None}
    assert cadastro_gravado(paciente) == (42, "Feminino", "(19) 99999-0000", None)

def test_completar_cadastro_fora_das_faixas_e_422_e_nao_grava(client: TestClient) -> None:
    conta, paciente = preparar_paciente()
    sessao = abrir_sessao(client, gerar_link(conta))

    resposta = completar(client, sessao, age=200)

    assert resposta.status_code == 422
    assert all("input" not in erro for erro in resposta.json()["detail"])
    assert cadastro_gravado(paciente) == (None, None, None, None)

def test_link_novo_da_recepcao_derruba_a_sessao_aberta_pelo_antigo(client: TestClient) -> None:
    conta, paciente = preparar_paciente()
    sessao = abrir_sessao(client, gerar_link(conta))
    gerar_link(conta)

    cadastro, senha = completar(client, sessao, age=30), definir(client, sessao, nova_senha())

    assert (cadastro.status_code, cadastro.json()) == (401, CORPO_LINK_INVALIDO)
    assert (senha.status_code, senha.json()) == (401, CORPO_LINK_INVALIDO)
    assert cadastro_gravado(paciente) == (None, None, None, None)
    assert tem_senha(conta) is False

def test_sessao_completa_nas_rotas_de_onboarding_recebe_403(cliente_paciente: TestClient) -> None:
    cadastro = cliente_paciente.put("/auth/completar-cadastro", json={"age": 30})
    senha = cliente_paciente.post("/auth/definir-senha", json={"nova_senha": nova_senha()})

    assert (cadastro.status_code, senha.status_code) == (403, 403)
    assert cadastro.headers["WWW-Authenticate"] == ESCOPO_INSUFICIENTE

@pytest.mark.parametrize("cabecalhos", [{}, {"Authorization": "Bearer nao-e-um-jwt"}], ids=["sem-token", "token-ruim"])
def test_rota_de_onboarding_sem_sessao_valida_e_401_com_a_mensagem_do_link(
    client: TestClient, cabecalhos: dict[str, str]
) -> None:
    resposta = client.put("/auth/completar-cadastro", json={"age": 30}, headers=cabecalhos)

    assert (resposta.status_code, resposta.json()) == (401, CORPO_LINK_INVALIDO)

def test_definir_senha_devolve_a_sessao_do_login_e_a_senha_nova_entra(client: TestClient) -> None:
    conta, paciente = preparar_paciente()
    sessao = abrir_sessao(client, gerar_link(conta))
    senha = nova_senha()

    resposta = definir(client, sessao, senha)

    assert resposta.status_code == 200
    assert resposta.headers["Cache-Control"] == "no-store"
    corpo = resposta.json()
    chaves, usuario = set(corpo), corpo["usuario"]
    assert chaves == {"access_token", "token_type", "usuario"}
    assert (usuario["id"], usuario["role"], usuario["patient_id"]) == (conta, "paciente", paciente)
    me = client.get("/auth/me", headers=bearer(corpo["access_token"]))
    login = client.post("/auth/login", data={"username": EMAIL_DO_PACIENTE, "password": senha})
    depois = completar(client, sessao, age=30)
    assert (me.status_code, login.status_code) == (200, 200)
    assert (depois.status_code, depois.json()) == (401, CORPO_LINK_INVALIDO)

def test_senha_fora_da_politica_e_422_sem_eco_e_o_link_continua(client: TestClient) -> None:
    conta, _ = preparar_paciente()
    token = gerar_link(conta)
    sessao = abrir_sessao(client, token)
    senha_curta = "curta"

    resposta = definir(client, sessao, senha_curta)

    ecoou, continua_pendente = senha_curta in resposta.text, link_pendente(token)
    assert resposta.status_code == 422
    assert not ecoou
    assert continua_pendente
    assert tem_senha(conta) is False

def test_definicoes_simultaneas_da_senha_so_uma_vence() -> None:
    conta, _ = preparar_paciente()
    sessao = SessaoDeOnboarding(user_id=conta, link_id=id_do_link(gerar_link(conta)))
    largada = threading.Barrier(CONCORRENTES)

    def tentar() -> bool:
        senha = nova_senha()
        largada.wait(timeout=ESPERA_MAXIMA)
        try:
            with SessionLocal() as db:
                OnboardingService(db).definir_senha(sessao, senha)
        except AuthenticationError:
            return False
        return True

    # sem o with: o shutdown dele esperaria uma thread presa para sempre, e o timeout do result não valeria nada
    executor = ThreadPoolExecutor(max_workers=CONCORRENTES)
    try:
        tentativas = [executor.submit(tentar) for _ in range(CONCORRENTES)]
        resultados = [tentativa.result(timeout=ESPERA_MAXIMA) for tentativa in tentativas]
    finally:
        executor.shutdown(wait=False, cancel_futures=True)

    assert resultados.count(True) == 1

def registro_do_access_log(caminho: str) -> logging.LogRecord:
    return logging.LogRecord(
        "uvicorn.access", logging.INFO, __file__, 0, FORMATO_DO_ACCESS_LOG,
        ("127.0.0.1:50000", "GET", caminho, "1.1", 200), None,
    )

@pytest.mark.parametrize("rota", ["/auth/primeiro-acesso/", "/auth/redefinir-senha/"])
def test_o_access_log_mascara_o_token_da_url(rota: str) -> None:
    token = gerar_token()
    registro = registro_do_access_log(f"{rota}{token}?origem=email")

    MascararUrl().filter(registro)

    linha = registro.getMessage()
    vazou = token in linha
    assert not vazou
    assert linha == f'127.0.0.1:50000 - "GET {rota}***?origem=email HTTP/1.1" 200'

def test_o_access_log_nao_mexe_nas_outras_rotas() -> None:
    registro = registro_do_access_log("/patients/12/access-link")

    MascararUrl().filter(registro)

    assert registro.getMessage() == '127.0.0.1:50000 - "GET /patients/12/access-link HTTP/1.1" 200'

@pytest.mark.parametrize(
    "caminho, mascarado",
    [
        ("/consultations/busca?termo=lombar", "/consultations/busca?termo=***"),
        ("/consultations/busca?termo=dor%20lombar&limit=20&offset=0", "/consultations/busca?termo=***&limit=20&offset=0"),
        ("/consultations/busca?paciente_id=7&termo=dor+lombar", "/consultations/busca?paciente_id=7&termo=***"),
        ("/consultations/busca?termo=lombar&termo=joelho", "/consultations/busca?termo=***&termo=***"),
        ("/consultations/busca?limit=20", "/consultations/busca?limit=20"),
        ("/patients/busca?termo=helena&limit=20&offset=0", "/patients/busca?termo=***&limit=20&offset=0"),
    ],
)
def test_o_access_log_mascara_o_termo_da_busca(caminho: str, mascarado: str) -> None:
    registro = registro_do_access_log(caminho)

    MascararUrl().filter(registro)

    assert registro.getMessage() == f'127.0.0.1:50000 - "GET {mascarado} HTTP/1.1" 200'

def test_a_mascara_do_termo_vale_no_logger_do_uvicorn(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.INFO, logger="uvicorn.access"):
        logging.getLogger("uvicorn.access").info(
            FORMATO_DO_ACCESS_LOG, "127.0.0.1:50000", "GET", "/consultations/busca?termo=fibromialgia", "1.1", 200
        )

    assert "fibromialgia" not in caplog.text
    assert "/consultations/busca?termo=*** HTTP/1.1" in caplog.text

def test_a_mascara_esta_instalada_no_logger_do_uvicorn(caplog: pytest.LogCaptureFixture) -> None:
    token = gerar_token()

    with caplog.at_level(logging.INFO, logger="uvicorn.access"):
        logging.getLogger("uvicorn.access").info(
            FORMATO_DO_ACCESS_LOG, "127.0.0.1:50000", "GET", f"/auth/primeiro-acesso/{token}", "1.1", 200
        )

    vazou, mascarado = token in caplog.text, "/auth/primeiro-acesso/*** HTTP/1.1" in caplog.text
    assert (vazou, mascarado) == (False, True)
