from datetime import date, datetime, time, timezone
from typing import Optional
from zoneinfo import ZoneInfo
from app.config import settings

def agora() -> datetime:
    return datetime.now(timezone.utc)

def fuso_local() -> ZoneInfo:
    return ZoneInfo(settings.TIMEZONE)

def combinar(data: date, hora: time, tz: Optional[ZoneInfo] = None) -> datetime:
    return datetime.combine(data, hora, tzinfo=tz or fuso_local())
