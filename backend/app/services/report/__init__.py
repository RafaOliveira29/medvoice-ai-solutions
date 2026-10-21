from app.services.report.base import BaseReportService
from app.services.report.mock_service import MockReportService

def get_report_service() -> BaseReportService:
    # import tardio: importar o pacote não carrega a biblioteca do Gemini
    from app.services.report.llm_service import LLMReportService

    return LLMReportService()
