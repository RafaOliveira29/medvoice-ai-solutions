import os
import secrets
from collections.abc import Iterator
from pathlib import Path
import pytest
from dotenv import dotenv_values
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BACKEND_DIR = Path(__file__).resolve().parents[1]

def default_test_database_url() -> str:
    # lê o .env sem importar o app: o settings já nasceria apontando para o banco da demo
    database_url = os.environ.get("DATABASE_URL") or dotenv_values(BACKEND_DIR / ".env").get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("Defina DATABASE_URL no backend/.env (ou TEST_DATABASE_URL) para rodar a suíte.")
    return make_url(database_url).set(database="medvoice_test").render_as_string(hide_password=False)

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or default_test_database_url()

def ensure_test_database(url: str) -> str:
    name = make_url(url).database or ""
    if not name.endswith("_test"):
        raise RuntimeError(
            f"Banco de teste recusado: '{name}' não termina em '_test'. "
            "A suíte apaga e recria o banco a cada execução; aponte TEST_DATABASE_URL para um banco *_test."
        )
    return name

# a trava roda antes de importar o app: nenhum engine do app chega a existir apontando para outro banco
TEST_DATABASE_NAME = ensure_test_database(TEST_DATABASE_URL)

os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(48))
os.environ.setdefault("CORS_ORIGINS", '["http://localhost:4200"]')
os.environ["GEMINI_API_KEY"] = "chave-invalida-da-suite-de-testes"
# o backend/.env pode estar com EMAIL_PROVIDER=smtp e a conta real: a suíte nunca a herda
os.environ["EMAIL_PROVIDER"] = "console"
os.environ["SMTP_HOST"] = "smtp.invalid"
os.environ["SMTP_USER"] = secrets.token_urlsafe(8)
os.environ["SMTP_PASSWORD"] = secrets.token_urlsafe(16)

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from app.config import settings
from app.database import SessionLocal, engine
from app.main import app
from app.models.enums import Especialidade, Papel
from app.models.user import User
from app.repositories.user import UserRepository
from app.utils.security import hash_senha

def recreate_test_database() -> None:
    ensure_test_database(TEST_DATABASE_URL)
    admin_engine = create_engine(
        make_url(TEST_DATABASE_URL).set(database="postgres"), isolation_level="AUTOCOMMIT"
    )
    try:
        with admin_engine.connect() as connection:
            connection.execute(text(f'DROP DATABASE IF EXISTS "{TEST_DATABASE_NAME}" WITH (FORCE)'))
            connection.execute(text(f'CREATE DATABASE "{TEST_DATABASE_NAME}"'))
    finally:
        admin_engine.dispose()

def upgrade_to_head() -> None:
    config = Config()
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(config, "head")

@pytest.fixture(scope="session", autouse=True)
def test_database() -> Iterator[None]:
    recreate_test_database()
    upgrade_to_head()
    yield
    engine.dispose()

@pytest.fixture(autouse=True)
def clean_tables(test_database: None) -> None:
    with engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE consultation_prescriptions, consultations, prescriptions, patients, users "
                "RESTART IDENTITY CASCADE"
            )
        )

@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client

PASTA_REAL_DE_AUDIOS = BACKEND_DIR / "uploads" / "audios"

def arquivos_na_pasta_real_de_audios() -> set[str]:
    return {arquivo.name for arquivo in PASTA_REAL_DE_AUDIOS.iterdir()} if PASTA_REAL_DE_AUDIOS.exists() else set()

# a pasta real guarda gravações de consulta: o teste escreve só na temporária, e o teardown prova que a real não mudou
@pytest.fixture
def pasta_de_audios(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[Path]:
    antes = arquivos_na_pasta_real_de_audios()
    pasta = tmp_path / "audios"
    monkeypatch.setattr(settings, "UPLOAD_DIR", pasta)
    yield pasta
    assert arquivos_na_pasta_real_de_audios() == antes

# token de um login de verdade, sem dependency_overrides: sobrescrever get_current_user esconderia a regressão
def cliente_logado(client: TestClient, papel: Papel) -> TestClient:
    email, senha = f"{papel.value}.da.suite@teste.com", secrets.token_urlsafe(16)
    dados_de_medico = {"specialty": Especialidade.CLINICA_GERAL, "crm": "000001-SP"} if papel is Papel.MEDICO else {}
    with SessionLocal() as db:
        UserRepository(db).create(
            User(
                name=f"Conta {papel.value} da suíte",
                email=email,
                role=papel,
                password_hash=hash_senha(senha),
                **dados_de_medico,
            )
        )
    token = client.post("/auth/login", data={"username": email, "password": senha}).json()["access_token"]
    return TestClient(app, headers={"Authorization": f"Bearer {token}"})

@pytest.fixture
def cliente_medico(client: TestClient) -> Iterator[TestClient]:
    with cliente_logado(client, Papel.MEDICO) as test_client:
        yield test_client

@pytest.fixture
def cliente_recepcionista(client: TestClient) -> Iterator[TestClient]:
    with cliente_logado(client, Papel.RECEPCIONISTA) as test_client:
        yield test_client

@pytest.fixture
def cliente_paciente(client: TestClient) -> Iterator[TestClient]:
    with cliente_logado(client, Papel.PACIENTE) as test_client:
        yield test_client
