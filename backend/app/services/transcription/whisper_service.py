import logging
import shutil
from threading import Lock
import whisper
from app.exceptions import FalhaNaIA
from app.models.enums import CausaErroProcessamento
from app.services.transcription.base import BaseTranscriptionService

logger = logging.getLogger(__name__)

class WhisperTranscriptionService(BaseTranscriptionService):
    def __init__(self) -> None:
        if shutil.which("ffmpeg") is None:
            raise RuntimeError(
                "ffmpeg não encontrado no PATH. O Whisper precisa do ffmpeg para processar o áudio. "
                "Instale-o e reinicie o servidor — Windows: 'winget install Gyan.FFmpeg' ou "
                "'choco install ffmpeg'; macOS: 'brew install ffmpeg'; Linux: 'sudo apt install ffmpeg'."
            )

        logger.info("Carregando o modelo do Whisper...")
        self.model = whisper.load_model("base")
        # o decoder liga o cache de atenção por hooks no próprio modelo a cada chamada: duas transcrições ao mesmo tempo misturariam os caches
        self._modelo_em_uso = Lock()
        logger.info("Modelo do Whisper carregado (instância %s).", id(self))

    def transcribe(self, audio_path: str) -> str:
        try:
            audio = whisper.load_audio(audio_path)
        except (FileNotFoundError, RuntimeError) as erro:
            raise FalhaNaIA(CausaErroProcessamento.AUDIO_ILEGIVEL) from erro

        with self._modelo_em_uso:
            result = self.model.transcribe(audio, language="pt")
        return result["text"]
