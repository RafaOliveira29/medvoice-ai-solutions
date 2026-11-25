import logging
import os
import shutil
from pathlib import Path
from typing import BinaryIO, Optional
from uuid import uuid4
from fastapi.responses import FileResponse
from pypdf import PdfReader
from app.config import settings
from app.exceptions import InvalidDataError, NotFoundError, PayloadTooLargeError
from app.models.exam_result import TEXTO_MAXIMO
from app.utils.file_handler import caminho_dentro_da_pasta

ASSINATURA_DO_PDF = b"%PDF-"
PAGINAS_LIDAS = 50
MENSAGEM_NAO_E_PDF = "O arquivo não é um PDF."
MENSAGEM_PDF_INVALIDO = "O arquivo não é um PDF válido."
MENSAGEM_DOCUMENTO_NAO_ENCONTRADO = "Arquivo não encontrado"
NOME_ORIGINAL_MAXIMO = 200

# os avisos do pypdf sobre PDF malformado não dizem nada ao operador e poluiriam o log a cada envio
logging.getLogger("pypdf").setLevel(logging.ERROR)

def pasta_de_documentos() -> Path:
    return Path(settings.UPLOAD_DIR_DOCUMENTOS)

def limite_em_mb() -> int:
    return settings.MAX_UPLOAD_DOCUMENTO_BYTES // (1024 * 1024)

# roda inteira antes de gravar: o 413 e o 400 nunca deixam arquivo na pasta
def validar_pdf(arquivo: BinaryIO, tamanho: Optional[int]) -> Optional[str]:
    if tamanho is None or tamanho > settings.MAX_UPLOAD_DOCUMENTO_BYTES:
        raise PayloadTooLargeError(f"O PDF passa do limite de {limite_em_mb()} MB e não foi gravado.")
    arquivo.seek(0)
    if arquivo.read(len(ASSINATURA_DO_PDF)) != ASSINATURA_DO_PDF:
        raise InvalidDataError(MENSAGEM_NAO_E_PDF)
    arquivo.seek(0)
    try:
        leitor = PdfReader(arquivo)
        if leitor.is_encrypted and not leitor.decrypt(""):
            return None
        paginas = [pagina.extract_text() or "" for pagina in leitor.pages[:PAGINAS_LIDAS]]
    # o pypdf levanta tipos variados para arquivo malformado; o detalhe não interessa a quem enviou
    except Exception:
        raise InvalidDataError(MENSAGEM_PDF_INVALIDO)
    finally:
        arquivo.seek(0)
    # o PostgreSQL recusa o caractere nulo em coluna de texto
    texto = "\n".join(paginas).replace("\x00", "").strip()[:TEXTO_MAXIMO]
    return texto or None

def gravar_pdf(arquivo: BinaryIO) -> str:
    pasta = pasta_de_documentos()
    pasta.mkdir(parents=True, exist_ok=True)
    nome = f"{uuid4().hex}.pdf"
    parcial = pasta / f"{nome}.parcial"
    arquivo.seek(0)
    try:
        with open(parcial, "xb") as destino:
            shutil.copyfileobj(arquivo, destino)
        os.replace(parcial, pasta / nome)
    except BaseException:
        parcial.unlink(missing_ok=True)
        raise
    return nome

def nome_do_envio(nome: Optional[str], padrao: str) -> str:
    return (Path(nome or "").name.strip() or padrao)[:NOME_ORIGINAL_MAXIMO]

def caminho_do_documento(nome: str) -> Path:
    return caminho_dentro_da_pasta(pasta_de_documentos(), nome, MENSAGEM_DOCUMENTO_NAO_ENCONTRADO)

# documento clínico: baixado, nunca aberto como página nem guardado em cache
def resposta_do_pdf(caminho: Path, nome_do_download: str) -> FileResponse:
    return FileResponse(
        caminho,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{nome_do_download}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )

def apagar_documento(nome: Optional[str]) -> None:
    if not nome:
        return
    try:
        caminho = caminho_do_documento(nome)
    except NotFoundError:
        return
    if caminho.is_file():
        caminho.unlink(missing_ok=True)
