import re
import secrets
import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Optional
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.config import settings
from app.database import SessionLocal, engine
from app.exceptions import AuthenticationError
from app.models.enums import Papel, TipoToken
from app.models.user import User
from app.repositories.user import UserRepository
from app.services import auth_token as auth_token_service
from app.services import password_reset as password_reset_service
from app.services.auth_token import MENSAGEM_LINK_INVALIDO, AuthTokenService
from app.services.email.base import BaseEmailService
from app.services.password_reset import RESPOSTA_DO_PEDIDO, PasswordResetService
from app.utils.datetime import agora
from app.utils.security import hash_senha

ENDERECO_DO_FRONT = "http://front.teste:4200"
EMAIL_DA_CONTA = "medica.reset@teste.com"
CORPO_LINK_INVALIDO = {"detail": MENSAGEM_LINK_INVALIDO}
CONCORRENTES = 6
ESPERA_MAXIMA = 30

def token_do_corpo(corpo: str) -> str:
    return re.search(r"/(?:redefinir-senha|acesso)/(\S+)", corpo).group(1)

# o token só existe na memória do falso: nenhum repr, assert ou argumento de assert o carrega
@dataclass
class EmailFalso(BaseEmailService):
    enviados: list[tuple[str, str]] = field(default_factory=list, repr=False)

    def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
        self.enviados.append((destinatario, corpo))
        return True

    def destinatarios(self) -> list[str]:
        return [destinatario for destinatario, _ in self.enviados]

    def token(self, indice: int) -> str:
        return token_do_corpo(self.enviados[indice][1])

    def aponta_para(self, indice: int, caminho: str) -> bool:
        return f"{ENDERECO_DO_FRONT}/{caminho}/{self.token(indice)}" in self.enviados[indice][1]

@pytest.fixture
def email_falso(monkeypatch: pytest.MonkeyPatch) -> EmailFalso:
    falso = EmailFalso()
    monkeypatch.setattr(password_reset_service, "get_email_service", lambda: falso)
    monkeypatch.setattr(settings, "FRONTEND_URL", ENDERECO_DO_FRONT)
    return falso

@dataclass
class Relogio:
    momento: datetime

    def __call__(self) -> datetime:
        return self.momento

@pytest.fixture
def relogio(monkeypatch: pytest.MonkeyPatch) -> Relogio:
    relogio = Relogio(agora())
    monkeypatch.setattr(auth_token_service, "agora", relogio)
    return relogio

def criar_conta(senha: Optional[str], papel: Papel = Papel.PACIENTE, ativa: bool = True) -> int:
    with SessionLocal() as db:
        return UserRepository(db).create(
            User(
                name="Conta da Redefinição",
                email=EMAIL_DA_CONTA,
                role=papel,
                password_hash=hash_senha(senha) if senha else None,
                is_active=ativa,
            )
        ).id

def nova_senha() -> str:
    return secrets.token_urlsafe(16)

def consultar(comando_sql: str, **parametros: object) -> Any:
    with engine.connect() as connection:
        return connection.execute(text(comando_sql), parametros).scalar_one()

def links(user_id: int, tipo: TipoToken) -> int:
    return consultar("SELECT count(*) FROM auth_tokens WHERE user_id = :id AND tipo = :tipo", id=user_id, tipo=tipo.value)

def pedir(client: TestClient, email: str = EMAIL_DA_CONTA) -> httpx.Response:
    return client.post("/auth/esqueci-senha", json={"email": email})

def redefinir(client: TestClient, token: str, senha: str) -> httpx.Response:
    return client.post(f"/auth/redefinir-senha/{token}", json={"nova_senha": senha})

def entrar(client: TestClient, senha: str) -> httpx.Response:
    return client.post("/auth/login", data={"username": EMAIL_DA_CONTA, "password": senha})

def link_vale(token: str, tipo: TipoToken) -> bool:
    try:
        with SessionLocal() as db:
            AuthTokenService(db).espiar(token, tipo)
    except AuthenticationError:
        return False
    return True

def test_email_cadastrado_e_inexistente_recebem_a_mesma_resposta(client: TestClient, email_falso: EmailFalso) -> None:
    conta = criar_conta(nova_senha())

    existente, inexistente = pedir(client), pedir(client, "ninguem@teste.com")

    assert (existente.status_code, inexistente.status_code) == (202, 202)
    assert existente.content == inexistente.content
    assert existente.json() == {"mensagem": RESPOSTA_DO_PEDIDO}
    assert email_falso.destinatarios() == [EMAIL_DA_CONTA]
    assert links(conta, TipoToken.RESET_SENHA) == 1

def test_o_quarto_pedido_na_mesma_hora_responde_igual_e_nao_cria_link(
    client: TestClient, email_falso: EmailFalso
) -> None:
    conta = criar_conta(nova_senha())

    respostas = [pedir(client) for _ in range(4)]

    assert [resposta.status_code for resposta in respostas] == [202] * 4
    assert len({resposta.content for resposta in respostas}) == 1
    assert links(conta, TipoToken.RESET_SENHA) == 3
    assert len(email_falso.enviados) == 3

def test_passada_a_hora_o_limite_libera_de_novo(email_falso: EmailFalso, relogio: Relogio) -> None:
    conta = criar_conta(nova_senha())
    for _ in range(4):
        with SessionLocal() as db:
            PasswordResetService(db).pedir_redefinicao(EMAIL_DA_CONTA)

    relogio.momento += timedelta(hours=1, seconds=1)
    with SessionLocal() as db:
        PasswordResetService(db).pedir_redefinicao(EMAIL_DA_CONTA)

    assert links(conta, TipoToken.RESET_SENHA) == 4

def test_pedidos_simultaneos_nao_passam_juntos_pelo_limite(email_falso: EmailFalso) -> None:
    conta = criar_conta(nova_senha())
    largada = threading.Barrier(CONCORRENTES)

    def pedir_junto() -> None:
        largada.wait(timeout=ESPERA_MAXIMA)
        with SessionLocal() as db:
            PasswordResetService(db).pedir_redefinicao(EMAIL_DA_CONTA)

    # sem o with: o shutdown dele esperaria uma thread presa para sempre, e o timeout do result não valeria nada
    executor = ThreadPoolExecutor(max_workers=CONCORRENTES)
    try:
        for tentativa in [executor.submit(pedir_junto) for _ in range(CONCORRENTES)]:
            tentativa.result(timeout=ESPERA_MAXIMA)
    finally:
        executor.shutdown(wait=False, cancel_futures=True)

    assert links(conta, TipoToken.RESET_SENHA) == 3

def test_o_link_de_redefinicao_vale_30_minutos_e_aponta_para_a_tela_de_redefinir(
    client: TestClient, email_falso: EmailFalso
) -> None:
    conta = criar_conta(nova_senha())

    pedir(client)

    prazo = consultar("SELECT expira_em - created_at FROM auth_tokens WHERE user_id = :id", id=conta)
    assert prazo == timedelta(minutes=30)
    assert email_falso.aponta_para(0, "redefinir-senha")

def test_redefinir_derruba_a_sessao_aberta_e_so_a_senha_nova_entra(client: TestClient, email_falso: EmailFalso) -> None:
    senha_antiga, senha_nova = nova_senha(), nova_senha()
    criar_conta(senha_antiga)
    sessao = entrar(client, senha_antiga).json()["access_token"]
    pedir(client)

    resposta = redefinir(client, email_falso.token(0), senha_nova)

    me = client.get("/auth/me", headers={"Authorization": f"Bearer {sessao}"})
    com_a_antiga, com_a_nova = entrar(client, senha_antiga), entrar(client, senha_nova)
    assert (resposta.status_code, resposta.content) == (204, b"")
    assert me.status_code == 401
    assert (com_a_antiga.status_code, com_a_nova.status_code) == (401, 200)

def test_redefinir_zera_as_falhas_e_destrava_a_conta(client: TestClient, email_falso: EmailFalso) -> None:
    conta = criar_conta(nova_senha())
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE users SET failed_attempts = 10, locked_until = now() + interval '5 minutes' WHERE id = :id"),
            {"id": conta},
        )
    pedir(client)
    senha = nova_senha()

    redefinir(client, email_falso.token(0), senha)

    with engine.connect() as connection:
        falhas = connection.execute(
            text("SELECT failed_attempts, locked_until FROM users WHERE id = :id"), {"id": conta}
        ).one()
    login = entrar(client, senha)
    assert tuple(falhas) == (0, None)
    assert login.status_code == 200

def test_o_mesmo_link_nao_redefine_duas_vezes(client: TestClient, email_falso: EmailFalso) -> None:
    criar_conta(nova_senha())
    pedir(client)
    token = email_falso.token(0)

    primeira, segunda = redefinir(client, token, nova_senha()), redefinir(client, token, nova_senha())

    assert primeira.status_code == 204
    assert (segunda.status_code, segunda.json()) == (401, CORPO_LINK_INVALIDO)

def test_link_de_primeiro_acesso_nao_redefine_senha(client: TestClient, email_falso: EmailFalso) -> None:
    conta = criar_conta(nova_senha())
    with SessionLocal() as db:
        primeiro_acesso = AuthTokenService(db).gerar(conta, TipoToken.PRIMEIRO_ACESSO, criado_por=None)

    resposta = redefinir(client, primeiro_acesso, nova_senha())

    continua_valendo = link_vale(primeiro_acesso, TipoToken.PRIMEIRO_ACESSO)
    assert (resposta.status_code, resposta.json()) == (401, CORPO_LINK_INVALIDO)
    assert continua_valendo

def test_senha_fora_da_politica_e_422_sem_eco_e_o_link_continua(client: TestClient, email_falso: EmailFalso) -> None:
    criar_conta(nova_senha())
    pedir(client)
    token, senha_curta = email_falso.token(0), "curta"

    resposta = redefinir(client, token, senha_curta)

    ecoou, continua_valendo = senha_curta in resposta.text, link_vale(token, TipoToken.RESET_SENHA)
    assert resposta.status_code == 422
    assert not ecoou
    assert continua_valendo

def test_conta_sem_senha_recebe_de_novo_o_link_de_primeiro_acesso(client: TestClient, email_falso: EmailFalso) -> None:
    conta = criar_conta(None)
    with SessionLocal() as db:
        da_recepcao = AuthTokenService(db).gerar(conta, TipoToken.PRIMEIRO_ACESSO, criado_por=None)

    resposta = pedir(client)

    novo_vale = link_vale(email_falso.token(0), TipoToken.PRIMEIRO_ACESSO)
    antigo_vale = link_vale(da_recepcao, TipoToken.PRIMEIRO_ACESSO)
    assert resposta.status_code == 202
    assert email_falso.aponta_para(0, "acesso")
    assert (novo_vale, antigo_vale) == (True, False)
    assert links(conta, TipoToken.RESET_SENHA) == 0

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.RECEPCIONISTA])
def test_conta_de_equipe_sem_senha_recebe_o_link_de_redefinicao_e_cria_a_primeira_senha(
    client: TestClient, email_falso: EmailFalso, papel: Papel
) -> None:
    dados_de_medico = {"crm": "000099-SP", "specialty": "clinica_geral"} if papel is Papel.MEDICO else {}
    with SessionLocal() as db:
        conta = UserRepository(db).create(
            User(name="Conta da Equipe", email=EMAIL_DA_CONTA, role=papel, **dados_de_medico)
        ).id
    senha = nova_senha()

    resposta = pedir(client)
    redefinida = redefinir(client, email_falso.token(0), senha)

    assert resposta.status_code == 202
    assert email_falso.aponta_para(0, "redefinir-senha")
    assert links(conta, TipoToken.PRIMEIRO_ACESSO) == 0
    assert redefinida.status_code == 204
    assert entrar(client, senha).status_code == 200

def test_conta_desativada_nao_recebe_nada(client: TestClient, email_falso: EmailFalso) -> None:
    conta = criar_conta(nova_senha(), ativa=False)

    resposta = pedir(client)

    assert (resposta.status_code, resposta.json()) == (202, {"mensagem": RESPOSTA_DO_PEDIDO})
    assert email_falso.enviados == []
    assert links(conta, TipoToken.RESET_SENHA) == 0

def test_conta_inativada_depois_do_pedido_nao_redefine_e_o_link_nao_e_gasto(
    cliente_admin: TestClient, email_falso: EmailFalso
) -> None:
    conta = criar_conta(nova_senha(), papel=Papel.RECEPCIONISTA)
    pedir(cliente_admin)
    token = email_falso.token(0)
    hash_antes = consultar("SELECT password_hash FROM users WHERE id = :id", id=conta)
    inativacao = cliente_admin.post(f"/admin/users/{conta}/inativar")

    resposta = redefinir(cliente_admin, token, nova_senha())

    senha_mudou = consultar("SELECT password_hash FROM users WHERE id = :id", id=conta) != hash_antes
    pendentes = consultar("SELECT count(*) FROM auth_tokens WHERE user_id = :id AND used_at IS NULL", id=conta)
    assert inativacao.status_code == 200
    assert (resposta.status_code, resposta.json()) == (401, CORPO_LINK_INVALIDO)
    assert not senha_mudou
    assert pendentes == 1

def test_reativar_nao_ressuscita_o_link_antigo_e_um_link_novo_funciona(
    cliente_admin: TestClient, email_falso: EmailFalso
) -> None:
    conta = criar_conta(nova_senha(), papel=Papel.RECEPCIONISTA)
    pedir(cliente_admin)
    inativacao = cliente_admin.post(f"/admin/users/{conta}/inativar")
    ativacao = cliente_admin.post(f"/admin/users/{conta}/ativar")

    com_o_antigo = redefinir(cliente_admin, email_falso.token(0), nova_senha())
    pedir(cliente_admin)
    senha_nova = nova_senha()
    com_o_novo = redefinir(cliente_admin, email_falso.token(1), senha_nova)

    login = entrar(cliente_admin, senha_nova)
    assert (inativacao.status_code, ativacao.status_code) == (200, 200)
    assert (com_o_antigo.status_code, com_o_antigo.json()) == (401, CORPO_LINK_INVALIDO)
    assert com_o_novo.status_code == 204
    assert login.status_code == 200

def test_inativar_invalida_os_links_pendentes_dos_dois_tipos(cliente_admin: TestClient) -> None:
    conta = criar_conta(None)
    with SessionLocal() as db:
        servico = AuthTokenService(db)
        for tipo in TipoToken:
            servico.gerar(conta, tipo, criado_por=None)

    resposta = cliente_admin.post(f"/admin/users/{conta}/inativar")

    pendentes = consultar(
        "SELECT count(*) FROM auth_tokens WHERE user_id = :id AND used_at IS NULL AND invalidado_em IS NULL", id=conta
    )
    assert resposta.status_code == 200
    assert pendentes == 0

@pytest.mark.parametrize("tipo", list(TipoToken), ids=[tipo.value for tipo in TipoToken])
def test_o_consumo_recusa_conta_inativa_sem_rodar_o_efeito(tipo: TipoToken) -> None:
    conta = criar_conta(None)
    with SessionLocal() as db:
        token = AuthTokenService(db).gerar(conta, tipo, criado_por=None)
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET is_active = false WHERE id = :id"), {"id": conta})
    efeitos: list[int] = []

    with SessionLocal() as db, pytest.raises(AuthenticationError) as erro:
        AuthTokenService(db).consumir(token, tipo, efeitos.append)

    mensagem, continua_pendente = str(erro.value), link_vale(token, tipo)
    assert mensagem == MENSAGEM_LINK_INVALIDO
    assert efeitos == []
    assert continua_pendente

def test_o_email_agendado_nao_mostra_o_corpo_com_o_link(email_falso: EmailFalso) -> None:
    criar_conta(nova_senha())

    with SessionLocal() as db:
        pendente = PasswordResetService(db).pedir_redefinicao(EMAIL_DA_CONTA)

    texto = repr(pendente)
    mostra_o_corpo, mostra_o_link = pendente.corpo in texto, "/redefinir-senha/" in texto
    assert (mostra_o_corpo, mostra_o_link) == (False, False)
    assert EMAIL_DA_CONTA in texto

def test_email_com_outra_grafia_acha_a_mesma_conta(client: TestClient, email_falso: EmailFalso) -> None:
    conta = criar_conta(nova_senha())

    pedir(client, "Medica.Reset@Teste.COM")

    assert email_falso.destinatarios() == [EMAIL_DA_CONTA]
    assert links(conta, TipoToken.RESET_SENHA) == 1
