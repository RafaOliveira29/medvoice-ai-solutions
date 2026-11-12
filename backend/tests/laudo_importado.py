from pathlib import Path
from typing import Any, Optional
from fastapi.testclient import TestClient
from httpx import Response
from app.config import settings
from tests.conftest import PASTA_REAL_DE_DOCUMENTOS
from tests.pdf_sintetico import pdf_com_texto

TEXTO_DO_LAUDO = "Laudo emitido por outra clínica, lido do PDF enviado pelo médico."

def campos_do_importado(**campos: Any) -> dict[str, Any]:
    return {
        "titulo": "Laudo cardiológico",
        "clinica_origem": "Clínica Externa",
        "data_documento": "2019-03-15",
        **campos,
    }

# quem importa sem a fixture pasta_de_documentos gravaria o PDF na pasta real dos pacientes
def enviar_laudo_pdf(
    cliente: TestClient,
    paciente_id: int,
    pdf: Optional[bytes] = None,
    nome: str = "laudo.pdf",
    **campos: Any,
) -> Response:
    assert Path(settings.UPLOAD_DIR_DOCUMENTOS).resolve() != PASTA_REAL_DE_DOCUMENTOS.resolve()
    conteudo = pdf_com_texto(TEXTO_DO_LAUDO) if pdf is None else pdf
    return cliente.post(
        f"/patients/{paciente_id}/consultations/import",
        data=campos_do_importado(**campos),
        files={"file": (nome, conteudo, "application/pdf")},
    )

def importar_laudo_pdf(cliente: TestClient, paciente_id: int, *linhas: str, **campos: Any) -> int:
    pdf = pdf_com_texto(*linhas) if linhas else None
    resposta = enviar_laudo_pdf(cliente, paciente_id, pdf, **campos)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()["id"]
