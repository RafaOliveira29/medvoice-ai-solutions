from app.services.report.base import BaseReportService
from app.services.report.mock_service import MockReportService
from app.services.report.llm_service import LLMReportService

def get_report_service() -> BaseReportService:
    return LLMReportService()
