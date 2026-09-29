from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
import pytest
from fastapi.testclient import TestClient
from app.routers import consultation as consultation_router
from app.utils import file_handler
from app.utils.datetime import agora, combinar

def test_zoneinfo_de_sao_paulo_esta_disponivel() -> None:
    fuso = ZoneInfo("America/Sao_Paulo")

    assert combinar(date(2026, 9, 29), time(9, 0), fuso).utcoffset() == timedelta(hours=-3)

def test_combinar_usa_o_fuso_configurado_por_padrao() -> None:
    assert combinar(date(2026, 9, 29), time(9, 0)).tzinfo == ZoneInfo("America/Sao_Paulo")

def test_agora_devolve_instante_em_utc() -> None:
    assert agora().tzinfo is timezone.utc

def test_nome_do_audio_usa_o_instante_utc_da_consulta(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(file_handler, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(consultation_router, "process_consultation_in_background", lambda consultation_id: None)
    patient = cliente_medico.post("/patients/", json={"name": "Paciente Audio", "email": "audio@teste.com"}).json()
    consultation = cliente_medico.post("/consultations/", json={"paciente_id": patient["id"]}).json()

    response = cliente_medico.post(
        f"/consultations/{consultation['id']}/audio",
        files={"file": ("gravacao.webm", b"audio falso", "audio/webm")},
    )

    assert response.status_code == 200
    data_utc = datetime.fromisoformat(consultation["data"]).astimezone(timezone.utc)
    expected = f"consultation_{consultation['id']}_{data_utc:%Y%m%d_%H%M%S}.webm"
    assert Path(response.json()["audio_path"]).name == expected
    assert (tmp_path / expected).exists()
