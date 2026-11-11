from io import BytesIO
from pypdf import PdfWriter

def pdf_com_texto(*linhas: str) -> bytes:
    comandos = " ".join(f"BT /F1 12 Tf 72 {720 - 18 * indice} Td ({linha}) Tj ET" for indice, linha in enumerate(linhas))
    objetos = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(comandos.encode("latin-1")), comandos.encode("latin-1")),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ]
    corpo = bytearray(b"%PDF-1.4\n")
    posicoes = []
    for numero, objeto in enumerate(objetos, start=1):
        posicoes.append(len(corpo))
        corpo += b"%d 0 obj\n%s\nendobj\n" % (numero, objeto)
    inicio_da_tabela = len(corpo)
    corpo += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objetos) + 1)
    corpo += b"".join(b"%010d 00000 n \n" % posicao for posicao in posicoes)
    corpo += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objetos) + 1, inicio_da_tabela)
    return bytes(corpo)

def pdf_sem_texto() -> bytes:
    escritor = PdfWriter()
    escritor.add_blank_page(width=612, height=792)
    saida = BytesIO()
    escritor.write(saida)
    return saida.getvalue()

def pdf_corrompido() -> bytes:
    return pdf_com_texto("Hemograma")[:60]
