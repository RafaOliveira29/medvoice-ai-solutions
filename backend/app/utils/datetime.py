from datetime import date, datetime, time, timezone
from typing import Optional
from zoneinfo import ZoneInfo

def agora() -> datetime:
    return datetime.now(timezone.utc)

def fuso_local() -> ZoneInfo:
    # import tardio: o motor da agenda usa o combinar com o fuso recebido e roda sem o .env do backend
    from app.config import settings

    return ZoneInfo(settings.TIMEZONE)

def combinar(data: date, hora: time, tz: Optional[ZoneInfo] = None) -> datetime:
    return datetime.combine(data, hora, tzinfo=tz or fuso_local())
