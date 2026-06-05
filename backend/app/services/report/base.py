from abc import ABC, abstractmethod
from typing import Optional

class BaseReportService(ABC):
    @abstractmethod
    def generate_report(self, transcription: str, patient_info: Optional[dict] = None) -> str:
        pass
