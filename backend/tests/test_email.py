import logging
import secrets
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage
from typing import Optional
import pytest
from fastapi import BackgroundTasks, FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from app.config import Settings, settings
from app.services.email import get_email_service
from app.services.email.console_service import ConsoleEmailService
from app.services.email.smtp_service import SmtpEmailService
from scripts import enviar_email_teste

DESTINATARIO = "maria.silva@exemplo.com"
DESTINATARIO_MASCARADO = "m***@exemplo.com"
ASSUNTO = "Seu acesso ao MedVoice"

@dataclass
class ConexaoSmtp:
    host: str
    port: int
    timeout: float
    chamadas: list[str] = field(default_factory=list)
    contexto_tls: Optional[ssl.SSLContext] = None
    credenciais: Optional[tuple[str, str]] = None
    mensagens: list[EmailMessage] = field(default_factory=list)
    encerrada: bool = False

@dataclass(frozen=True)
class CredenciaisSmtp:
    usuario: str
    senha: str

def corpo_com_link() -> tuple[str, str]:
    link = f"{settings.FRONTEND_URL}/acesso/{secrets.token_urlsafe(16)}"
    return f"Olá, Maria. Crie a sua senha em {link}", link

# substitui o smtplib.SMTP: nenhum teste abre conexão de rede
def smtp_falso(
    monkeypatch: pytest.MonkeyPatch, erro_na_conexao: Optional[OSError] = None, erro_no_login: Optional[OSError] = None
) -> list[ConexaoSmtp]:
    conexoes: list[ConexaoSmtp] = []

    class SmtpFalso:
        def __init__(self, host: str, port: int, timeout: float) -> None:
            if erro_na_conexao is not None:
                raise erro_na_conexao
            self.conexao = ConexaoSmtp(host, port, timeout)
            conexoes.append(self.conexao)

        def __enter__(self) -> "SmtpFalso":
            return self

        def __exit__(self, *args: object) -> None:
            self.conexao.encerrada = True

        def starttls(self, context: ssl.SSLContext) -> None:
            self.conexao.chamadas.append("starttls")
            self.conexao.contexto_tls = context

        def login(self, user: str, password: str) -> None:
            self.conexao.chamadas.append("login")
            if erro_no_login is not None:
                raise erro_no_login
            self.conexao.credenciais = (user, password)

        def send_message(self, mensagem: EmailMessage) -> None:
            self.conexao.chamadas.append("send_message")
            self.conexao.mensagens.append(mensagem)

    monkeypatch.setattr(smtplib, "SMTP", SmtpFalso)
    return conexoes

@pytest.fixture
def credenciais_smtp(monkeypatch: pytest.MonkeyPatch) -> CredenciaisSmtp:
    credenciais = CredenciaisSmtp(usuario=secrets.token_urlsafe(8), senha=secrets.token_urlsafe(16))
    monkeypatch.setattr(settings, "EMAIL_FROM", "MedVoice <nao-responda@exemplo.com>")
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.exemplo.com")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USER", credenciais.usuario)
    monkeypatch.setattr(settings, "SMTP_PASSWORD", SecretStr(credenciais.senha))
    return credenciais

def test_console_imprime_destinatario_assunto_e_o_corpo_com_o_link(capsys: pytest.CaptureFixture[str]) -> None:
    corpo, link = corpo_com_link()

    assert ConsoleEmailService().enviar(DESTINATARIO, ASSUNTO, corpo) is True

    saida = capsys.readouterr().out
    assert f"Para: {DESTINATARIO}" in saida
    assert f"Assunto: {ASSUNTO}" in saida
    assert link in saida

@pytest.mark.parametrize("porta", [587, 2525])
def test_smtp_conecta_com_timeout_e_tls_verificado_antes_do_login_e_envia_a_mensagem(
    monkeypatch: pytest.MonkeyPatch, credenciais_smtp: CredenciaisSmtp, porta: int
) -> None:
    monkeypatch.setattr(settings, "SMTP_PORT", porta)
    conexoes = smtp_falso(monkeypatch)
    corpo, _ = corpo_com_link()

    assert SmtpEmailService().enviar(DESTINATARIO, ASSUNTO, corpo) is True

    [conexao] = conexoes
    assert (conexao.host, conexao.port, conexao.timeout) == ("smtp.exemplo.com", porta, 10)
    assert conexao.chamadas == ["starttls", "login", "send_message"]
    assert conexao.contexto_tls is not None
    assert conexao.contexto_tls.verify_mode is ssl.CERT_REQUIRED
    assert conexao.contexto_tls.check_hostname is True
    assert conexao.credenciais == (credenciais_smtp.usuario, credenciais_smtp.senha)
    [mensagem] = conexao.mensagens
    assert mensagem["From"] == "MedVoice <nao-responda@exemplo.com>"
    assert mensagem["To"] == DESTINATARIO
    assert mensagem["Subject"] == ASSUNTO
    assert mensagem.get_content().rstrip("\n") == corpo
    assert conexao.encerrada

@pytest.mark.parametrize(
    ("erro_na_conexao", "erro_no_login"),
    [
        (TimeoutError("timed out"), None),
        (ConnectionRefusedError(10061, "conexão recusada"), None),
        (None, smtplib.SMTPAuthenticationError(535, b"5.7.8 Authentication failed")),
    ],
    ids=["servidor-pendurado", "porta-fechada", "credencial-recusada"],
)
def test_smtp_que_falha_registra_o_erro_sem_levantar_e_sem_o_conteudo_do_e_mail(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    credenciais_smtp: CredenciaisSmtp,
    erro_na_conexao: Optional[OSError],
    erro_no_login: Optional[OSError],
) -> None:
    smtp_falso(monkeypatch, erro_na_conexao=erro_na_conexao, erro_no_login=erro_no_login)
    corpo, link = corpo_com_link()
    erro = erro_na_conexao or erro_no_login

    with caplog.at_level(logging.ERROR):
        assert SmtpEmailService().enviar(DESTINATARIO, ASSUNTO, corpo) is False

    [registro] = caplog.records
    assert registro.levelno == logging.ERROR
    assert registro.getMessage() == f"Falha ao enviar e-mail para {DESTINATARIO_MASCARADO}: {type(erro).__name__}"
    for conteudo in (corpo, link, DESTINATARIO, credenciais_smtp.usuario, credenciais_smtp.senha):
        assert conteudo not in caplog.text

@pytest.mark.parametrize(
    ("destinatario", "assunto"),
    [(f"{DESTINATARIO}\r\nBcc: alvo@exemplo.com", ASSUNTO), (DESTINATARIO, f"{ASSUNTO}\r\nBcc: alvo@exemplo.com")],
    ids=["destinatario-com-quebra-de-linha", "assunto-com-quebra-de-linha"],
)
def test_header_com_quebra_de_linha_falha_sem_conectar_sem_levantar_e_sem_forjar_linha_no_log(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    credenciais_smtp: CredenciaisSmtp,
    destinatario: str,
    assunto: str,
) -> None:
    conexoes = smtp_falso(monkeypatch)

    with caplog.at_level(logging.ERROR):
        assert SmtpEmailService().enviar(destinatario, assunto, "corpo do e-mail") is False

    assert conexoes == []
    [registro] = caplog.records
    assert registro.getMessage().endswith(": ValueError")
    assert "\r" not in registro.getMessage()
    assert "\n" not in registro.getMessage()

def test_falha_do_smtp_no_envio_em_background_nao_derruba_a_requisicao(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, credenciais_smtp: CredenciaisSmtp
) -> None:
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "smtp")
    smtp_falso(monkeypatch, erro_na_conexao=TimeoutError("timed out"))
    app_do_teste = FastAPI()

    @app_do_teste.post("/enviar", status_code=202)
    def agendar_envio(background_tasks: BackgroundTasks) -> dict[str, str]:
        background_tasks.add_task(get_email_service().enviar, DESTINATARIO, ASSUNTO, "corpo do e-mail")
        return {"status": "agendado"}

    with caplog.at_level(logging.ERROR), TestClient(app_do_teste) as cliente:
        resposta = cliente.post("/enviar")

    assert resposta.status_code == 202
    assert f"Falha ao enviar e-mail para {DESTINATARIO_MASCARADO}: TimeoutError" in caplog.text

@pytest.mark.parametrize(("provider", "classe"), [("console", ConsoleEmailService), ("smtp", SmtpEmailService)])
def test_factory_escolhe_o_provider_pelo_email_provider(
    monkeypatch: pytest.MonkeyPatch, provider: str, classe: type
) -> None:
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", provider)

    assert type(get_email_service()) is classe

def test_suite_nunca_herda_a_conta_smtp_do_env() -> None:
    assert settings.EMAIL_PROVIDER == "console"
    assert settings.SMTP_HOST == "smtp.invalid"

def test_config_recusa_provider_desconhecido() -> None:
    with pytest.raises(ValidationError, match="EMAIL_PROVIDER"):
        Settings(_env_file=None, EMAIL_PROVIDER="pombo-correio")

def test_config_com_smtp_exige_as_credenciais_sem_repetir_os_valores_no_erro() -> None:
    usuario, senha = secrets.token_urlsafe(8), secrets.token_urlsafe(16)

    with pytest.raises(ValidationError) as erro:
        Settings(
            _env_file=None,
            EMAIL_PROVIDER="smtp",
            SMTP_HOST="smtp.exemplo.com",
            SMTP_USER=usuario,
            SMTP_PASSWORD=senha,
            EMAIL_FROM="",
        )

    mensagem = str(erro.value)
    assert "EMAIL_PROVIDER=smtp exige EMAIL_FROM no backend/.env" in mensagem
    for segredo in (usuario, senha, settings.JWT_SECRET, settings.DATABASE_URL):
        assert segredo not in mensagem

def test_script_de_teste_com_console_imprime_o_e_mail_e_termina_com_zero(capsys: pytest.CaptureFixture[str]) -> None:
    assert enviar_email_teste.main([DESTINATARIO]) == 0

    saida = capsys.readouterr().out
    assert f"Para: {DESTINATARIO}" in saida
    assert f"Assunto: {enviar_email_teste.ASSUNTO}" in saida
    assert "Provider console" in saida

def test_script_de_teste_sem_destinatario_mostra_o_uso(capsys: pytest.CaptureFixture[str]) -> None:
    assert enviar_email_teste.main([]) == 2

    assert enviar_email_teste.USO in capsys.readouterr().out

@pytest.mark.parametrize(
    ("erro_no_login", "codigo_de_saida", "resultado"),
    [
        (None, 0, "Entregue ao servidor SMTP"),
        (smtplib.SMTPAuthenticationError(535, b"5.7.8 Authentication failed"), 1, "Falhou"),
    ],
    ids=["entregue", "credencial-recusada"],
)
def test_script_de_teste_com_smtp_mostra_o_resultado_sem_expor_credencial_nem_destinatario(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
    credenciais_smtp: CredenciaisSmtp,
    erro_no_login: Optional[OSError],
    codigo_de_saida: int,
    resultado: str,
) -> None:
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "smtp")
    smtp_falso(monkeypatch, erro_no_login=erro_no_login)

    with caplog.at_level(logging.ERROR):
        assert enviar_email_teste.main([DESTINATARIO]) == codigo_de_saida

    saida = capsys.readouterr()
    assert f"smtp.exemplo.com:587) para {DESTINATARIO_MASCARADO}" in saida.out
    assert resultado in saida.out
    for segredo in (credenciais_smtp.usuario, credenciais_smtp.senha, DESTINATARIO):
        assert segredo not in saida.out + saida.err + caplog.text

def test_so_o_smtp_declara_que_o_e_mail_sai_da_maquina() -> None:
    assert ConsoleEmailService.ENTREGA_DE_VERDADE is False
    assert SmtpEmailService.ENTREGA_DE_VERDADE is True
