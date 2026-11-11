from io import BytesIO
from pathlib import Path
import pytest
from app.config import settings
from app.exceptions import InvalidDataError, NotFoundError, PayloadTooLargeError
from app.utils import documento
from app.utils.documento import (
    MENSAGEM_NAO_E_PDF,
    MENSAGEM_PDF_INVALIDO,
    apagar_documento,
    caminho_do_documento,
    gravar_pdf,
    validar_pdf,
)
from tests.pdf_sintetico import pdf_com_texto, pdf_corrompido, pdf_sem_texto

def validar(conteudo: bytes) -> str | None:
    return validar_pdf(BytesIO(conteudo), len(conteudo))

def test_pdf_com_texto_devolve_o_texto_das_paginas() -> None:
    texto = validar(pdf_com_texto("Hemoglobina 13,8 g/dL", "Plaquetas 250.000"))

    assert texto is not None
    assert "Hemoglobina 13,8 g/dL" in texto
    assert "Plaquetas 250.000" in texto

def test_pdf_sem_texto_e_aceito_sem_texto() -> None:
    assert validar(pdf_sem_texto()) is None

@pytest.mark.parametrize(
    ("conteudo", "mensagem"),
    [
        (b"Este arquivo tem a extensao .pdf, mas e so texto.", MENSAGEM_NAO_E_PDF),
        (b"", MENSAGEM_NAO_E_PDF),
        (b"\x89PNG\r\n\x1a\n", MENSAGEM_NAO_E_PDF),
        (pdf_corrompido(), MENSAGEM_PDF_INVALIDO),
    ],
    ids=["texto", "vazio", "png", "corrompido"],
)
def test_arquivo_que_nao_e_pdf_valido_responde_400(conteudo: bytes, mensagem: str) -> None:
    with pytest.raises(InvalidDataError, match=mensagem):
        validar(conteudo)

@pytest.mark.parametrize("tamanho", [None, 10 * 1024 * 1024 + 1], ids=["sem-tamanho", "acima-do-limite"])
def test_tamanho_desconhecido_ou_acima_do_limite_responde_413(tamanho: int | None) -> None:
    with pytest.raises(PayloadTooLargeError, match="10 MB"):
        validar_pdf(BytesIO(pdf_com_texto("Hemograma")), tamanho)

def test_o_tamanho_e_conferido_antes_da_assinatura() -> None:
    with pytest.raises(PayloadTooLargeError):
        validar_pdf(BytesIO(b"nao e pdf"), settings.MAX_UPLOAD_DOCUMENTO_BYTES + 1)

def test_o_texto_sai_sem_caractere_nulo() -> None:
    assert validar(pdf_com_texto("Hemo\000globina")) == "Hemoglobina"

def test_o_texto_para_no_teto(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(documento, "TEXTO_MAXIMO", 5)

    assert validar(pdf_com_texto("Hemoglobina")) == "Hemog"

def test_a_validacao_devolve_o_arquivo_no_comeco() -> None:
    arquivo = BytesIO(pdf_com_texto("Hemograma"))

    validar_pdf(arquivo, len(arquivo.getvalue()))

    assert arquivo.tell() == 0

def test_gravar_deixa_so_o_pdf_final_com_o_mesmo_conteudo(pasta_de_documentos: Path) -> None:
    conteudo = pdf_com_texto("Hemograma")

    nome = gravar_pdf(BytesIO(conteudo))

    assert nome.endswith(".pdf") and len(nome) == 36
    assert [arquivo.name for arquivo in pasta_de_documentos.iterdir()] == [nome]
    assert caminho_do_documento(nome).read_bytes() == conteudo

class ArquivoQueFalha(BytesIO):
    def read(self, tamanho: int | None = -1) -> bytes:
        if self.tell() > 0:
            raise OSError("disco cheio")
        return super().read(4)

def test_falha_no_meio_da_gravacao_nao_deixa_arquivo(pasta_de_documentos: Path) -> None:
    with pytest.raises(OSError):
        gravar_pdf(ArquivoQueFalha(pdf_com_texto("Hemograma")))

    assert list(pasta_de_documentos.iterdir()) == []

@pytest.mark.parametrize("nome", ["../fora.pdf", "..\\fora.pdf", "/etc/passwd"])
def test_o_caminho_nunca_sai_da_pasta(pasta_de_documentos: Path, nome: str) -> None:
    pasta_de_documentos.mkdir(parents=True, exist_ok=True)

    caminho = caminho_do_documento(nome)

    assert caminho.parent == pasta_de_documentos.resolve()

def test_apagar_remove_o_arquivo_e_ignora_o_ausente(pasta_de_documentos: Path) -> None:
    nome = gravar_pdf(BytesIO(pdf_com_texto("Hemograma")))

    apagar_documento(nome)
    apagar_documento(nome)
    apagar_documento(None)

    assert list(pasta_de_documentos.iterdir()) == []

def test_caminho_de_symlink_para_fora_e_recusado(pasta_de_documentos: Path, tmp_path: Path) -> None:
    pasta_de_documentos.mkdir(parents=True, exist_ok=True)
    fora = tmp_path / "fora.pdf"
    fora.write_bytes(b"%PDF-")
    try:
        (pasta_de_documentos / "atalho.pdf").symlink_to(fora)
    except OSError:
        pytest.skip("o Windows exige privilégio para criar symlink")

    with pytest.raises(NotFoundError):
        caminho_do_documento("atalho.pdf")
