import os
import secrets
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
import pytest
from dotenv import dotenv_values
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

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
from app.models.enums import Papel
from app.models.user import User
from app.repositories.user import UserRepository
from app.utils.security import hash_senha

def execute_as_admin(*commands: str) -> None:
    admin_engine = create_engine(
        make_url(TEST_DATABASE_URL).set(database="postgres"), isolation_level="AUTOCOMMIT"
    )
    try:
        with admin_engine.connect() as connection:
            for command_sql in commands:
                connection.execute(text(command_sql))
    finally:
        admin_engine.dispose()

def recreate_database(url: str) -> None:
    # a trava vem antes do DROP: só um banco *_test é apagado
    name = ensure_test_database(url)
    execute_as_admin(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)', f'CREATE DATABASE "{name}"')

def recreate_test_database() -> None:
    recreate_database(TEST_DATABASE_URL)

def alembic_config() -> Config:
    config = Config()
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return config

def upgrade_to_head() -> None:
    command.upgrade(alembic_config(), "head")

@pytest.fixture(scope="session", autouse=True)
def test_database() -> Iterator[None]:
    recreate_test_database()
    upgrade_to_head()
    yield
    engine.dispose()

# as especialidades nascem na migração: cada teste recomeça com as mesmas, sem uma segunda cópia da lista aqui
@pytest.fixture(scope="session")
def especialidades_da_migracao(test_database: None) -> list[dict[str, object]]:
    with engine.connect() as connection:
        return [dict(linha._mapping) for linha in connection.execute(text("SELECT * FROM specialties"))]

@pytest.fixture(autouse=True)
def clean_tables(especialidades_da_migracao: list[dict[str, object]]) -> None:
    with engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE appointments, doctor_schedules, auth_tokens, consultation_prescriptions, consultations, "
                "prescriptions, patients, users, specialties "
                "RESTART IDENTITY CASCADE"
            )
        )
        connection.execute(
            text("INSERT INTO specialties (code, name, is_active, created_at) VALUES (:code, :name, :is_active, :created_at)"),
            especialidades_da_migracao,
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

PASTA_REAL_DE_DOCUMENTOS = BACKEND_DIR / "uploads" / "documentos"

def arquivos_na_pasta_real_de_documentos() -> set[str]:
    return {arquivo.name for arquivo in PASTA_REAL_DE_DOCUMENTOS.iterdir()} if PASTA_REAL_DE_DOCUMENTOS.exists() else set()

# a pasta real guarda resultados de exame de pacientes: mesma regra da pasta de áudios
@pytest.fixture
def pasta_de_documentos(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[Path]:
    antes = arquivos_na_pasta_real_de_documentos()
    pasta = tmp_path / "documentos"
    monkeypatch.setattr(settings, "UPLOAD_DIR_DOCUMENTOS", pasta)
    yield pasta
    assert arquivos_na_pasta_real_de_documentos() == antes

MIGRATION_TEST_DATABASE_URL = (
    make_url(TEST_DATABASE_URL).set(database="medvoice_migracao_test").render_as_string(hide_password=False)
)

@dataclass(frozen=True)
class BancoDeMigracao:
    engine: Engine

    def subir(self, revisao: str) -> None:
        command.upgrade(alembic_config(), revisao)

    def descer(self, revisao: str) -> None:
        command.downgrade(alembic_config(), revisao)

# revisão sobe e desce num banco só dela: o medvoice_test da suíte inteira nunca muda de schema no meio da execução
@pytest.fixture
def banco_de_migracao(monkeypatch: pytest.MonkeyPatch) -> Iterator[BancoDeMigracao]:
    recreate_database(MIGRATION_TEST_DATABASE_URL)
    # o alembic/env.py lê o settings.DATABASE_URL a cada comando
    monkeypatch.setattr(settings, "DATABASE_URL", MIGRATION_TEST_DATABASE_URL)
    engine_de_migracao = create_engine(MIGRATION_TEST_DATABASE_URL, poolclass=NullPool)
    yield BancoDeMigracao(engine_de_migracao)
    engine_de_migracao.dispose()
    execute_as_admin(f'DROP DATABASE IF EXISTS "{ensure_test_database(MIGRATION_TEST_DATABASE_URL)}" WITH (FORCE)')

# token de um login de verdade, sem dependency_overrides: sobrescrever get_current_user esconderia a regressão
def cliente_logado(client: TestClient, papel: Papel, conta: str = "da.suite", crm: str = "000001-SP") -> TestClient:
    email, senha = f"{papel.value}.{conta}@teste.com", secrets.token_urlsafe(16)
    dados_de_medico = {"specialty": "clinica_geral", "crm": crm} if papel is Papel.MEDICO else {}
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

# um segundo médico de verdade: o isolamento por dono só aparece entre duas contas do mesmo papel
@pytest.fixture
def cliente_outro_medico(client: TestClient) -> Iterator[TestClient]:
    with cliente_logado(client, Papel.MEDICO, conta="outro", crm="000003-SP") as test_client:
        yield test_client

@pytest.fixture
def cliente_recepcionista(client: TestClient) -> Iterator[TestClient]:
    with cliente_logado(client, Papel.RECEPCIONISTA) as test_client:
        yield test_client

@pytest.fixture
def cliente_paciente(client: TestClient) -> Iterator[TestClient]:
    with cliente_logado(client, Papel.PACIENTE) as test_client:
        yield test_client

@pytest.fixture
def cliente_admin(client: TestClient) -> Iterator[TestClient]:
    with cliente_logado(client, Papel.ADMINISTRADOR) as test_client:
        yield test_client

def vincular_conta_do_paciente(patient_id: int) -> None:
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE patients SET user_id = (SELECT id FROM users WHERE role = 'paciente') WHERE id = :id"),
            {"id": patient_id},
        )
