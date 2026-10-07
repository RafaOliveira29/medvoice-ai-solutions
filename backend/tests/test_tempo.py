from datetime import date, time, timedelta, timezone
from zoneinfo import ZoneInfo
from app.utils.datetime import agora, combinar

def test_zoneinfo_de_sao_paulo_esta_disponivel() -> None:
    fuso = ZoneInfo("America/Sao_Paulo")

    assert combinar(date(2026, 9, 29), time(9, 0), fuso).utcoffset() == timedelta(hours=-3)

def test_combinar_usa_o_fuso_configurado_por_padrao() -> None:
    assert combinar(date(2026, 9, 29), time(9, 0)).tzinfo == ZoneInfo("America/Sao_Paulo")

def test_agora_devolve_instante_em_utc() -> None:
    assert agora().tzinfo is timezone.utc
