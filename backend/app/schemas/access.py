from datetime import datetime
from typing import Optional
from pydantic import BaseModel
from app.models.enums import StatusEnvio

class AccessLinkResponse(BaseModel):
    email_mascarado: str
    expira_em: datetime
    link: Optional[str]
    envio: StatusEnvio
