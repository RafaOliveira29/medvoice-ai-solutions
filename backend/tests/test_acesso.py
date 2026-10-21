import re
import secrets
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any, ClassVar, Optional
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.config import settings
from app.database import SessionLocal, engine
from app.exceptions import AuthenticationError, BusinessRuleError, ForbiddenError, InvalidDataError, NotFoundError
from app.models.enums import Especialidade, Papel, StatusEnvio, TipoToken
from app.models.user import User
from app.repositories.user import UserRepository
from app.schemas.access import AccessLinkResponse
from app.schemas.auth import CurrentUser
from app.services import access as access_service
from app.services.access import (
    MENSAGEM_EMAIL_DE_OUTRA_CONTA,
    MENSAGEM_PACIENTE_SEM_EMAIL,
    MENSAGEM_SENHA_JA_CRIADA,
    AccessService,
)
from app.services.auth_token import AuthTokenService
from app.services.email.base import BaseEmailService
from app.services.policies import MENSAGEM_PACIENTE_NAO_ENCONTRADO
from app.utils.security import hash_senha

ENDERECO_DO_FRONT = "http://front.teste:4200"
CONCORRENTES = 4
ESPERA_MAXIMA = 30

def token_do_corpo(corpo: str) -> str:
    return re.search(r"/acesso/(\S+)", corpo).group(1)

def dono_do_token(token: str) -> Optional[int]:
    try:
        with SessionLocal() as db:
            return AuthTokenService(db).espiar(token, TipoToken.PRIMEIRO_ACESSO).user_id
    except AuthenticationError:
        return None

# o token só existe na memória do falso: nenhum repr, assert ou argumento de assert o carrega
@dataclass
class EmailFalso(BaseEmailService):
    ENTREGA_DE_VERDADE: ClassVar[bool] = True
    entregar: bool = True
    enviados: list[tuple[str, str]] = field(default_factory=list, repr=False)

    def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
        self.enviados.append((destinatario, corpo))
        return self.entregar

    def destinatarios(self) -> list[str]:
        return [destinatario for destinatario, _ in self.enviados]

    def dono_do_link(self, indice: int) -> Optional[int]:
        return dono_do_token(token_do_corpo(self.enviados[indice][1]))

    def links_validos(self) -> int:
        return sum(self.dono_do_link(indice) is not None for indice in range(len(self.enviados)))

    def token_aparece_em(self, texto: str, indice: int) -> bool:
        return token_do_corpo(self.enviados[indice][1]) in texto

    def link_e_o_do_email(self, link: Optional[str], indice: int) -> bool:
        return link == f"{ENDERECO_DO_FRONT}/acesso/{token_do_corpo(self.enviados[indice][1])}"

@pytest.fixture
def email_falso(monkeypatch: pytest.MonkeyPatch) -> EmailFalso:
    falso = EmailFalso()
    monkeypatch.setattr(access_service, "get_email_service", lambda: falso)
    # o backend/.env da demo pode ligar a exposição do link: a suíte decide por conta própria
    monkeypatch.setattr(settings, "EXPOR_LINK_ACESSO", False)
    monkeypatch.setattr(settings, "FRONTEND_URL", ENDERECO_DO_FRONT)
    return falso

def criar_conta(papel: Papel, email: Optional[str] = None, senha: Optional[str] = None) -> CurrentUser:
    dados_de_medico = {"crm": f"{secrets.randbelow(10**6):06d}-SP", "specialty": Especialidade.CLINICA_GERAL}
    with SessionLocal() as db:
        user = UserRepository(db).create(
            User(
                name=f"Conta {papel.value}",
                email=email or f"{secrets.token_hex(6)}@teste.com",
                role=papel,
                password_hash=hash_senha(senha) if senha else None,
                **(dados_de_medico if papel is Papel.MEDICO else {}),
            )
        )
        return CurrentUser.model_validate(user)

@pytest.fixture
def recepcionista() -> CurrentUser:
    return criar_conta(Papel.RECEPCIONISTA)

def executar(comando_sql: str, **parametros: object) -> None:
    with engine.begin() as connection:
        connection.execute(text(comando_sql), parametros)

def consultar(comando_sql: str, **parametros: object) -> Any:
    with engine.begin() as connection:
        return connection.execute(text(comando_sql), parametros).scalar_one_or_none()

def criar_paciente(email: Optional[str] = "paciente@teste.com", user_id: Optional[int] = None) -> int:
    return consultar(
        "INSERT INTO patients (name, email, user_id) VALUES ('Paciente da Suíte', :email, :user_id) RETURNING id",
        email=email,
        user_id=user_id,
    )

def liberar(patient_id: int, usuario: CurrentUser) -> AccessLinkResponse:
    with SessionLocal() as db:
        return AccessService(db).liberar_acesso(patient_id, usuario)

def conta_do_paciente(patient_id: int) -> Optional[int]:
    return consultar("SELECT user_id FROM patients WHERE id = :id", id=patient_id)

def email_da_conta(user_id: int) -> str:
    return consultar("SELECT email FROM users WHERE id = :id", id=user_id)

def contar(tabela: str) -> int:
    return consultar(f"SELECT count(*) FROM {tabela}")

def test_paciente_sem_email_recebe_400_com_a_mensagem_exata(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    paciente = criar_paciente(email=None)
    contas_antes = contar("users")

    with pytest.raises(InvalidDataError) as erro:
        liberar(paciente, recepcionista)

    assert str(erro.value) == MENSAGEM_PACIENTE_SEM_EMAIL
    assert contar("users") == contas_antes
    assert contar("auth_tokens") == 0
    assert email_falso.enviados == []

@pytest.mark.parametrize("email_da_outra_conta", ["paciente@teste.com", "Paciente@Teste.COM"])
def test_email_de_outra_conta_recebe_409_e_nao_vincula(
    email_falso: EmailFalso, recepcionista: CurrentUser, email_da_outra_conta: str
) -> None:
    criar_conta(Papel.MEDICO, email=email_da_outra_conta, senha=secrets.token_urlsafe(16))
    paciente = criar_paciente()
    contas_antes = contar("users")

    with pytest.raises(BusinessRuleError) as erro:
        liberar(paciente, recepcionista)

    assert str(erro.value) == MENSAGEM_EMAIL_DE_OUTRA_CONTA
    assert conta_do_paciente(paciente) is None
    assert contar("users") == contas_antes
    assert contar("auth_tokens") == 0
    assert email_falso.enviados == []

def test_paciente_que_ja_criou_a_senha_recebe_409_com_o_caminho_do_login(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    conta = criar_conta(Papel.PACIENTE, email="paciente@teste.com", senha=secrets.token_urlsafe(16))
    paciente = criar_paciente(user_id=conta.id)

    with pytest.raises(BusinessRuleError) as erro:
        liberar(paciente, recepcionista)

    assert str(erro.value) == MENSAGEM_SENHA_JA_CRIADA
    assert contar("auth_tokens") == 0
    assert email_falso.enviados == []

def test_paciente_inexistente_recebe_404(email_falso: EmailFalso, recepcionista: CurrentUser) -> None:
    with pytest.raises(NotFoundError):
        liberar(999999, recepcionista)

    assert email_falso.enviados == []

def test_so_a_equipe_libera_acesso(email_falso: EmailFalso) -> None:
    paciente = criar_paciente()

    with pytest.raises(ForbiddenError):
        liberar(paciente, criar_conta(Papel.PACIENTE))

    assert conta_do_paciente(paciente) is None
    assert email_falso.enviados == []

def test_primeiro_link_cria_a_conta_do_paciente_vinculada_e_sem_senha(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    paciente = criar_paciente()

    resposta = liberar(paciente, recepcionista)

    conta = conta_do_paciente(paciente)
    with engine.connect() as connection:
        dados_da_conta = connection.execute(
            text("SELECT name, email, role, password_hash FROM users WHERE id = :id"), {"id": conta}
        ).one()
    assert tuple(dados_da_conta) == ("Paciente da Suíte", "paciente@teste.com", "paciente", None)
    assert email_falso.destinatarios() == ["paciente@teste.com"]
    assert email_falso.dono_do_link(0) == conta
    assert consultar("SELECT criado_por_user_id FROM auth_tokens") == recepcionista.id
    assert resposta.email_mascarado == "p***@teste.com"
    assert resposta.expira_em == consultar("SELECT expira_em FROM auth_tokens")
    assert resposta.envio is StatusEnvio.ENVIADO

def test_o_medico_tambem_libera(email_falso: EmailFalso) -> None:
    paciente = criar_paciente()

    resposta = liberar(paciente, criar_conta(Papel.MEDICO, senha=secrets.token_urlsafe(16)))

    assert resposta.envio is StatusEnvio.ENVIADO
    assert email_falso.dono_do_link(0) == conta_do_paciente(paciente)

def test_gerar_de_novo_reusa_a_conta_e_o_link_anterior_deixa_de_valer(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    paciente = criar_paciente()

    liberar(paciente, recepcionista)
    conta = conta_do_paciente(paciente)
    contas = contar("users")
    liberar(paciente, recepcionista)

    assert conta_do_paciente(paciente) == conta
    assert contar("users") == contas
    assert email_falso.dono_do_link(0) is None
    assert email_falso.dono_do_link(1) == conta

def test_email_corrigido_na_ficha_atualiza_a_conta_e_o_link_novo_e_da_mesma_conta(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    paciente = criar_paciente(email="paciente@tesre.com")
    liberar(paciente, recepcionista)
    conta = conta_do_paciente(paciente)
    executar("UPDATE patients SET email = 'paciente@teste.com' WHERE id = :id", id=paciente)

    liberar(paciente, recepcionista)

    assert email_da_conta(conta) == "paciente@teste.com"
    assert conta_do_paciente(paciente) == conta
    assert email_falso.destinatarios() == ["paciente@tesre.com", "paciente@teste.com"]
    assert email_falso.dono_do_link(0) is None
    assert email_falso.dono_do_link(1) == conta

def test_email_corrigido_para_o_de_outra_conta_recebe_409_e_a_conta_fica_como_estava(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    paciente = criar_paciente(email="paciente@tesre.com")
    liberar(paciente, recepcionista)
    conta = conta_do_paciente(paciente)
    criar_conta(Papel.RECEPCIONISTA, email="outra.pessoa@teste.com")
    executar("UPDATE patients SET email = 'outra.pessoa@teste.com' WHERE id = :id", id=paciente)

    with pytest.raises(BusinessRuleError) as erro:
        liberar(paciente, recepcionista)

    assert str(erro.value) == MENSAGEM_EMAIL_DE_OUTRA_CONTA
    assert email_da_conta(conta) == "paciente@tesre.com"
    assert email_falso.destinatarios() == ["paciente@tesre.com"]
    assert email_falso.dono_do_link(0) == conta

def test_envio_que_falha_responde_falhou_e_o_link_continua_valendo(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    email_falso.entregar = False
    paciente = criar_paciente()

    resposta = liberar(paciente, recepcionista)

    assert resposta.envio is StatusEnvio.FALHOU
    assert email_falso.dono_do_link(0) == conta_do_paciente(paciente)

def test_estrategia_que_so_imprime_responde_console_e_o_link_continua_valendo(
    monkeypatch: pytest.MonkeyPatch, email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    monkeypatch.setattr(EmailFalso, "ENTREGA_DE_VERDADE", False)
    paciente = criar_paciente()

    resposta = liberar(paciente, recepcionista)

    assert resposta.envio is StatusEnvio.CONSOLE
    assert email_falso.dono_do_link(0) == conta_do_paciente(paciente)

def test_o_email_sai_depois_do_commit(
    monkeypatch: pytest.MonkeyPatch, email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    visto_no_envio: list[bool] = []

    class EmailQueConfereOBanco(EmailFalso):
        def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
            # sessão própria: só enxerga o token se a transação do pedido já foi commitada
            visto_no_envio.append(dono_do_token(token_do_corpo(corpo)) is not None)
            return super().enviar(destinatario, assunto, corpo)

    monkeypatch.setattr(access_service, "get_email_service", EmailQueConfereOBanco)

    liberar(criar_paciente(), recepcionista)

    assert visto_no_envio == [True]

@pytest.mark.parametrize("expor", [False, True])
def test_o_token_so_sai_na_resposta_com_a_exposicao_ligada(
    monkeypatch: pytest.MonkeyPatch, email_falso: EmailFalso, recepcionista: CurrentUser, expor: bool
) -> None:
    monkeypatch.setattr(settings, "EXPOR_LINK_ACESSO", expor)

    resposta = liberar(criar_paciente(), recepcionista)

    # só booleanos no assert: a falha mostraria a resposta, e com a exposição ligada ela traz o link
    traz_o_token = email_falso.token_aparece_em(resposta.model_dump_json(), 0)
    link_e_o_do_email = email_falso.link_e_o_do_email(resposta.link, 0)
    sem_link = resposta.link is None
    assert traz_o_token is expor
    assert link_e_o_do_email is expor
    assert sem_link is not expor

def test_pedidos_simultaneos_para_o_mesmo_paciente_criam_uma_conta_so(
    email_falso: EmailFalso, recepcionista: CurrentUser
) -> None:
    paciente = criar_paciente()
    contas_antes = contar("users")
    largada = threading.Barrier(CONCORRENTES)

    def liberar_junto() -> StatusEnvio:
        largada.wait(timeout=ESPERA_MAXIMA)
        return liberar(paciente, recepcionista).envio

    # sem o with: o shutdown dele esperaria uma thread presa para sempre, e o timeout do result não valeria nada
    executor = ThreadPoolExecutor(max_workers=CONCORRENTES)
    try:
        tentativas = [executor.submit(liberar_junto) for _ in range(CONCORRENTES)]
        envios = [tentativa.result(timeout=ESPERA_MAXIMA) for tentativa in tentativas]
    finally:
        executor.shutdown(wait=False, cancel_futures=True)

    assert envios == [StatusEnvio.ENVIADO] * CONCORRENTES
    assert contar("users") == contas_antes + 1
    assert email_falso.links_validos() == 1

def pedir_link(cliente: TestClient, patient_id: int) -> httpx.Response:
    return cliente.post(f"/patients/{patient_id}/access-link")

def sem_cache(resposta: httpx.Response) -> bool:
    return resposta.headers.get("Cache-Control") == "no-store" and resposta.headers.get("Pragma") == "no-cache"

@pytest.mark.parametrize("perfil", ["cliente_recepcionista", "cliente_medico"])
def test_rota_libera_o_acesso_para_a_equipe_sem_cache_e_sem_o_token(
    request: pytest.FixtureRequest, email_falso: EmailFalso, perfil: str
) -> None:
    cliente: TestClient = request.getfixturevalue(perfil)
    paciente = criar_paciente()

    resposta = pedir_link(cliente, paciente)

    assert resposta.status_code == 201
    corpo = resposta.json()
    assert set(corpo) == {"email_mascarado", "expira_em", "link", "envio"}
    assert (corpo["email_mascarado"], corpo["link"], corpo["envio"]) == ("p***@teste.com", None, "enviado")
    assert sem_cache(resposta)
    no_corpo = email_falso.token_aparece_em(resposta.text, 0)
    nos_cabecalhos = email_falso.token_aparece_em(str(resposta.headers), 0)
    assert (no_corpo, nos_cabecalhos) == (False, False)
    assert email_falso.dono_do_link(0) == conta_do_paciente(paciente)

def test_rota_com_a_exposicao_ligada_devolve_o_link_do_email(
    monkeypatch: pytest.MonkeyPatch, email_falso: EmailFalso, cliente_recepcionista: TestClient
) -> None:
    monkeypatch.setattr(settings, "EXPOR_LINK_ACESSO", True)
    paciente = criar_paciente()

    resposta = pedir_link(cliente_recepcionista, paciente)

    # só booleanos no assert: com a exposição ligada, o corpo da resposta traz o link
    status_e_cache = (resposta.status_code, sem_cache(resposta))
    link_e_o_do_email = email_falso.link_e_o_do_email(resposta.json()["link"], 0)
    assert status_e_cache == (201, True)
    assert link_e_o_do_email
    assert email_falso.dono_do_link(0) == conta_do_paciente(paciente)

def test_paciente_recebe_403_na_rota_e_nada_e_criado(email_falso: EmailFalso, cliente_paciente: TestClient) -> None:
    paciente = criar_paciente()

    resposta = pedir_link(cliente_paciente, paciente)

    assert resposta.status_code == 403
    assert conta_do_paciente(paciente) is None
    assert email_falso.enviados == []

def paciente_sem_email() -> int:
    return criar_paciente(email=None)

def paciente_que_ja_criou_a_senha() -> int:
    return criar_paciente(user_id=criar_conta(Papel.PACIENTE, senha=secrets.token_urlsafe(16)).id)

def paciente_inexistente() -> int:
    return 999999

@pytest.mark.parametrize(
    ("preparar", "status_esperado", "mensagem"),
    [
        (paciente_sem_email, 400, MENSAGEM_PACIENTE_SEM_EMAIL),
        (paciente_que_ja_criou_a_senha, 409, MENSAGEM_SENHA_JA_CRIADA),
        (paciente_inexistente, 404, MENSAGEM_PACIENTE_NAO_ENCONTRADO),
    ],
    ids=lambda valor: valor.__name__ if callable(valor) else None,
)
def test_rota_devolve_o_erro_de_cada_caso_com_o_corpo_exato(
    email_falso: EmailFalso,
    cliente_recepcionista: TestClient,
    preparar: Callable[[], int],
    status_esperado: int,
    mensagem: str,
) -> None:
    resposta = pedir_link(cliente_recepcionista, preparar())

    assert resposta.status_code == status_esperado
    assert resposta.json() == {"detail": mensagem}
    assert email_falso.enviados == []

def test_rota_recusa_o_email_de_outra_conta_e_a_ficha_fica_sem_conta(
    email_falso: EmailFalso, cliente_recepcionista: TestClient
) -> None:
    criar_conta(Papel.RECEPCIONISTA, email="paciente@teste.com")
    paciente = criar_paciente()

    resposta = pedir_link(cliente_recepcionista, paciente)

    assert resposta.status_code == 409
    assert resposta.json() == {"detail": MENSAGEM_EMAIL_DE_OUTRA_CONTA}
    assert conta_do_paciente(paciente) is None
    assert contar("auth_tokens") == 0

def test_rota_gerar_de_novo_invalida_o_link_anterior(email_falso: EmailFalso, cliente_recepcionista: TestClient) -> None:
    paciente = criar_paciente()

    primeira, segunda = pedir_link(cliente_recepcionista, paciente), pedir_link(cliente_recepcionista, paciente)

    assert (primeira.status_code, segunda.status_code) == (201, 201)
    assert email_falso.dono_do_link(0) is None
    assert email_falso.dono_do_link(1) == conta_do_paciente(paciente)

def test_rota_com_o_provider_console_real_nao_afirma_envio(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], cliente_recepcionista: TestClient
) -> None:
    monkeypatch.setattr(settings, "EXPOR_LINK_ACESSO", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "console")
    paciente = criar_paciente()

    resposta = pedir_link(cliente_recepcionista, paciente)
    # o console imprime o link no terminal: lido aqui, ele não reaparece na saída de um teste que falhe
    impresso_no_terminal = "/acesso/" in capsys.readouterr().out

    assert (resposta.status_code, resposta.json()["envio"], resposta.json()["link"]) == (201, "console", None)
    assert impresso_no_terminal
