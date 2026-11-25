from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional
from app.schemas.consultation import VerificacaoLaudo

@dataclass(frozen=True)
class LaudoComVerificacao:
    texto: str
    verificacao: Optional[VerificacaoLaudo] = None

class BaseReportService(ABC):
    @abstractmethod
    def generate_report(self, transcription: str, patient_info: Optional[dict] = None) -> LaudoComVerificacao:
        pass
