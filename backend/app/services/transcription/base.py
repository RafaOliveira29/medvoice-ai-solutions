from abc import ABC, abstractmethod

class BaseTranscriptionService(ABC):
    @abstractmethod
    def transcribe(self, audio_path: str) -> str:
        pass
