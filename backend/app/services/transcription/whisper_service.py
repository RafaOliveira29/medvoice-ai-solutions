import os
import shutil
import whisper
from app.services.transcription.base import BaseTranscriptionService

class WhisperTranscriptionService(BaseTranscriptionService):
    def __init__(self):
        if shutil.which("ffmpeg") is None:
            raise RuntimeError(
                "ffmpeg não encontrado no PATH. O Whisper precisa do ffmpeg para processar o áudio. "
                "Instale-o e reinicie o servidor — Windows: 'winget install Gyan.FFmpeg' ou "
                "'choco install ffmpeg'; macOS: 'brew install ffmpeg'; Linux: 'sudo apt install ffmpeg'."
            )

        print("Carregando modelo Whisper Local...")
        self.model = whisper.load_model("base")
        print("Modelo Whisper Local carregado com sucesso!")

    def transcribe(self, audio_path: str) -> str:
        if not os.path.exists(audio_path):
            raise FileNotFoundError(f"Arquivo de áudio não encontrado: {audio_path}")

        print(f"Iniciando transcrição do áudio: {audio_path}")
        result = self.model.transcribe(audio_path, language="pt")
        print(f"Transcrição finalizada.")

        return result["text"]
