from pathlib import Path
from typing import Literal
from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]

class Settings(BaseSettings):
    # o erro de validação repetiria os valores lidos do .env, segredos inclusos
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_ignore_empty=True, hide_input_in_errors=True)

    PROJECT_NAME: str = "MedVoice AI Solutions"
    DATABASE_URL: str
    JWT_SECRET: str = Field(min_length=32)
    CORS_ORIGINS: list[str]
    GEMINI_API_KEY: str = ""
    FRONTEND_URL: str = "http://localhost:4200"
    EXPOR_LINK_ACESSO: bool = False
    UPLOAD_DIR: Path = BACKEND_DIR / "uploads" / "audios"
    UPLOAD_DIR_DOCUMENTOS: Path = BACKEND_DIR / "uploads" / "documentos"
    MAX_UPLOAD_BYTES: int = 100 * 1024 * 1024
    MAX_UPLOAD_DOCUMENTO_BYTES: int = 10 * 1024 * 1024
    TIMEZONE: str = "America/Sao_Paulo"
    AGENDA_ANTECEDENCIA_MIN: int = Field(default=60, ge=0)
    AGENDA_DIAS_FUTUROS_MAX: int = Field(default=30, ge=0)
    EMAIL_PROVIDER: Literal["console", "smtp"] = "console"
    EMAIL_FROM: str = ""
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: SecretStr = SecretStr("")

    @model_validator(mode="after")
    def exigir_credenciais_do_smtp(self) -> "Settings":
        if self.EMAIL_PROVIDER == "smtp":
            obrigatorias = {
                "SMTP_HOST": self.SMTP_HOST,
                "SMTP_USER": self.SMTP_USER,
                "SMTP_PASSWORD": self.SMTP_PASSWORD.get_secret_value(),
                "EMAIL_FROM": self.EMAIL_FROM,
            }
            ausentes = [chave for chave, valor in obrigatorias.items() if not valor]
            if ausentes:
                raise ValueError(f"EMAIL_PROVIDER=smtp exige {', '.join(ausentes)} no backend/.env")
        return self

settings = Settings()
