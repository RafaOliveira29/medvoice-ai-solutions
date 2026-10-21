from functools import lru_cache
from app.services.transcription.base import BaseTranscriptionService
from app.services.transcription.mock_service import MockTranscriptionService

# o modelo do Whisper leva segundos para sair do disco: uma instância por processo, reaproveitada a cada consulta
@lru_cache(maxsize=1)
def get_transcription_service() -> BaseTranscriptionService:
    # import tardio: importar o pacote não carrega o torch
    from app.services.transcription.whisper_service import WhisperTranscriptionService

    return WhisperTranscriptionService()
