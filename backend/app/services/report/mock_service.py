import time
from app.services.report.base import BaseReportService, LaudoComVerificacao
from typing import Optional

class MockReportService(BaseReportService):
    def generate_report(self, transcription: str, patient_info: Optional[dict] = None) -> LaudoComVerificacao:
        name = patient_info.get("name", "Paciente") if patient_info else "Paciente"
        time.sleep(1)

        return LaudoComVerificacao(
            texto=f"""### Identificação
Nome: {name}

### Queixa principal
Cefaleia

### História
{transcription}

### Conduta
- Prescrição de analgésico
- Repouso
- Retorno SN
"""
        )
