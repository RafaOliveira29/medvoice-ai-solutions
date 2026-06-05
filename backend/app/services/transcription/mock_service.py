import time
from app.services.transcription.base import BaseTranscriptionService

class MockTranscriptionService(BaseTranscriptionService):
    def transcribe(self, audio_path: str) -> str:
        time.sleep(2)
        return "Paciente relata dor de cabeça há 3 dias..."
