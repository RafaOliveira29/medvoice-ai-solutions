from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_ignore_empty=True)

    PROJECT_NAME: str = "MedVoice AI Solutions"
    DATABASE_URL: str
    JWT_SECRET: str = Field(min_length=32)
    CORS_ORIGINS: list[str]
    GEMINI_API_KEY: str = ""
    FRONTEND_URL: str = "http://localhost:4200"
    UPLOAD_DIR: Path = BACKEND_DIR / "uploads" / "audios"
    UPLOAD_DIR_DOCUMENTOS: Path = BACKEND_DIR / "uploads" / "documentos"
    MAX_UPLOAD_BYTES: int = 25 * 1024 * 1024
    TIMEZONE: str = "America/Sao_Paulo"

settings = Settings()
