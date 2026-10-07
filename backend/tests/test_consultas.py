import importlib
import sys
import types
from pathlib import Path
from typing import Optional
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from app.database import SessionLocal, engine
from app.models.enums import StatusConsulta
from app.schemas.consultation import ConsultationInternalUpdate
from app.services.consultation import ConsultationService
from app.utils import file_handler

BACKEND_DIR = Path(__file__).resolve().parents[1]
PASTA_REAL_DE_AUDIOS = BACKEND_DIR / "uploads" / "audios"
TEXTO_TRANSCRITO = "Paciente relata dor de cabeça há três dias."
BLOB_SINTETICO = b"nao-e-audio"

def create_consultation(cliente_medico: TestClient) -> int:
    patient = cliente_medico.post("/patients/", json={"name": "Paciente Consulta", "email": "consulta@teste.com"})
    return cliente_medico.post("/consultations/", json={"paciente_id": patient.json()["id"]}).json()["id"]

def status_no_banco(consultation_id: int) -> Optional[str]:
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT status FROM consultations WHERE id = :id"), {"id": consultation_id}
        ).scalar_one()

def arquivos_na_pasta_real() -> set[str]:
    return {arquivo.name for arquivo in PASTA_REAL_DE_AUDIOS.iterdir()} if PASTA_REAL_DE_AUDIOS.exists() else set()

def pacote_substituto(monkeypatch: pytest.MonkeyPatch, pacote: str) -> types.ModuleType:
    # o __init__ real importa whisper/genai no topo: o substituto reaproveita a pasta e carrega só o base.py (as ABCs)
    substituto = types.ModuleType(f"app.services.{pacote}")
    substituto.__path__ = [str(BACKEND_DIR / "app" / "services" / pacote)]
    monkeypatch.setitem(sys.modules, f"app.services.{pacote}", substituto)
    return substituto

def preparar_pipeline_sem_ia(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, falhar_na_transcricao: bool = False
) -> None:
    monkeypatch.setattr(file_handler, "UPLOAD_DIR", str(tmp_path))
    transcricao = pacote_substituto(monkeypatch, "transcription")
    laudo = pacote_substituto(monkeypatch, "report")
    base_da_transcricao = importlib.import_module("app.services.transcription.base")
    base_do_laudo = importlib.import_module("app.services.report.base")

    class TranscricaoFalsa(base_da_transcricao.BaseTranscriptionService):
        def transcribe(self, audio_path: str) -> str:
            if falhar_na_transcricao:
                raise RuntimeError("falha simulada na transcrição")
            return TEXTO_TRANSCRITO

    class LaudoFalso(base_do_laudo.BaseReportService):
        def generate_report(self, transcription: str, patient_info: Optional[dict] = None) -> str:
            return f"### Conduta\n{transcription}"

    transcricao.get_transcription_service = TranscricaoFalsa
    laudo.get_report_service = LaudoFalso

def enviar_audio(cliente_medico: TestClient, consultation_id: int) -> object:
    return cliente_medico.post(
        f"/consultations/{consultation_id}/audio", files={"file": ("gravacao.webm", BLOB_SINTETICO, "audio/webm")}
    )

def test_status_fora_do_vocabulario_e_recusado_pelo_update_interno() -> None:
    with pytest.raises(ValidationError):
        ConsultationInternalUpdate(status="banana")

def test_put_publico_ignora_status_transcricao_e_audio(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    response = cliente_medico.put(
        f"/consultations/{consultation_id}",
        json={"status": "finalizada", "transcricao": "inventada", "audio_path": "outro.webm", "laudo": "revisado"},
    )

    assert response.status_code == 200
    assert response.json()["status"] == StatusConsulta.PENDENTE.value
    assert response.json()["transcricao"] is None
    assert response.json()["audio_path"] is None
    assert response.json()["laudo"] == "revisado"
    assert status_no_banco(consultation_id) == StatusConsulta.PENDENTE.value

def test_status_e_gravado_pelo_valor_do_enum(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    with SessionLocal() as db:
        ConsultationService(db).update_consultation(
            consultation_id, ConsultationInternalUpdate(status=StatusConsulta.FINALIZADA)
        )

    assert status_no_banco(consultation_id) == "finalizada"

def test_banco_recusa_status_concluida(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    with pytest.raises(IntegrityError, match="ck_consultations_status"):
        with engine.begin() as connection:
            connection.execute(
                text("UPDATE consultations SET status = 'concluída' WHERE id = :id"), {"id": consultation_id}
            )

def test_criar_consulta_ignora_status_e_laudo_enviados(cliente_medico: TestClient) -> None:
    patient = cliente_medico.post("/patients/", json={"name": "Paciente", "email": "p@teste.com"}).json()

    response = cliente_medico.post(
        "/consultations/", json={"paciente_id": patient["id"], "status": "finalizada", "laudo": "x"}
    )

    assert response.status_code == 201
    assert response.json()["status"] == StatusConsulta.PENDENTE.value
    assert response.json()["laudo"] is None
    assert status_no_banco(response.json()["id"]) == StatusConsulta.PENDENTE.value

def test_upload_e_pipeline_gravam_status_transcricao_e_laudo_sem_ia_real(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    pasta_real_antes = arquivos_na_pasta_real()
    preparar_pipeline_sem_ia(monkeypatch, tmp_path)
    consultation_id = create_consultation(cliente_medico)

    upload = enviar_audio(cliente_medico, consultation_id)
    final = cliente_medico.get(f"/consultations/{consultation_id}").json()

    assert upload.status_code == 200
    assert upload.json()["status"] == StatusConsulta.PROCESSANDO.value
    assert final["status"] == StatusConsulta.FINALIZADA.value
    assert final["transcricao"] == TEXTO_TRANSCRITO
    assert final["laudo"] == f"### Conduta\n{TEXTO_TRANSCRITO}"
    assert status_no_banco(consultation_id) == "finalizada"
    assert [arquivo.read_bytes() for arquivo in tmp_path.iterdir()] == [BLOB_SINTETICO]
    assert arquivos_na_pasta_real() == pasta_real_antes
    assert "whisper" not in sys.modules
    assert "google.generativeai" not in sys.modules

def test_falha_no_pipeline_grava_erro_de_processamento(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    pasta_real_antes = arquivos_na_pasta_real()
    preparar_pipeline_sem_ia(monkeypatch, tmp_path, falhar_na_transcricao=True)
    consultation_id = create_consultation(cliente_medico)

    enviar_audio(cliente_medico, consultation_id)

    assert status_no_banco(consultation_id) == StatusConsulta.ERRO_PROCESSAMENTO.value
    assert arquivos_na_pasta_real() == pasta_real_antes
    assert "whisper" not in sys.modules
    assert "google.generativeai" not in sys.modules
