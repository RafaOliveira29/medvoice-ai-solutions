from pathlib import Path
from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.config import settings
from app.database import SessionLocal, engine
from app.exceptions import BusinessRuleError, ForbiddenError, NotFoundError
from app.models.enums import Papel
from app.repositories.exam_result import ExamResultRepository
from app.services.exam_request import MENSAGEM_EXAME_COM_RESULTADO, MENSAGEM_PEDIDO_COM_RESULTADO
from app.services.exam_result import (
    MENSAGEM_ANEXADO_PELA_CLINICA,
    MENSAGEM_EXAME_DE_OUTRO_PACIENTE,
    MENSAGEM_EXAME_INEXISTENTE,
    NOME_PADRAO,
    ExamResultService,
)
from app.services.patient import MENSAGEM_PACIENTE_COM_HISTORICO
from app.services.policies import (
    MENSAGEM_PACIENTE_NAO_ENCONTRADO,
    MENSAGEM_RESULTADO_NAO_ENCONTRADO,
    MENSAGEM_SEM_PRONTUARIO,
)
from app.utils.documento import MENSAGEM_DOCUMENTO_NAO_ENCONTRADO, MENSAGEM_NAO_E_PDF, MENSAGEM_PDF_INVALIDO
from tests.conftest import vincular_conta_do_paciente
from tests.pdf_sintetico import pdf_com_texto, pdf_corrompido, pdf_sem_texto
from tests.test_politicas import usuario

ID_INEXISTENTE = 999999
CHAVES_DA_RESPOSTA = {
    "id", "paciente_id", "exam_request_item_id", "exame_descricao", "titulo", "nome_original", "tamanho_bytes",
    "enviado_pelo_paciente", "enviado_por_nome", "enviado_por_mim", "data", "tem_texto",
}
PDF_DO_HEMOGRAMA = pdf_com_texto("Hemograma completo", "Hemoglobina 14,2 g/dL")

def criar_paciente(cliente: TestClient, nome: str = "Paciente do Resultado") -> int:
    resposta = cliente.post("/patients/", json={"name": nome})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def criar_pedido(cliente: TestClient, paciente_id: int) -> dict[str, Any]:
    resposta = cliente.post(
        "/exam-requests",
        json={"paciente_id": paciente_id, "exames": [{"descricao": "Hemograma completo"}, {"descricao": "TSH"}]},
    )
    assert resposta.status_code == 201
    return resposta.json()

def enviar(
    cliente: TestClient,
    paciente_id: int,
    conteudo: bytes = PDF_DO_HEMOGRAMA,
    nome: str = "hemograma.pdf",
    **campos: Any,
) -> Any:
    return cliente.post(
        f"/patients/{paciente_id}/exam-results",
        files={"file": (nome, conteudo, "application/pdf")},
        data={chave: str(valor) for chave, valor in campos.items()},
    )

def arquivos(pasta: Path) -> list[str]:
    return sorted(arquivo.name for arquivo in pasta.iterdir()) if pasta.exists() else []

def linhas_de_resultado() -> list[tuple[object, ...]]:
    with engine.connect() as conexao:
        return [
            tuple(linha)
            for linha in conexao.execute(
                text("SELECT id, paciente_id, exam_request_item_id, arquivo FROM exam_results ORDER BY id")
            ).all()
        ]

def texto_gravado(resultado_id: int) -> str | None:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT texto FROM exam_results WHERE id = :id"), {"id": resultado_id}).scalar_one()

def test_medico_anexa_pdf_com_texto_e_a_resposta_nao_traz_o_texto(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = enviar(cliente_medico, paciente_id, titulo="  Hemograma de outubro  ")

    corpo = resposta.json()
    assert resposta.status_code == 201
    assert set(corpo) == CHAVES_DA_RESPOSTA
    assert corpo["paciente_id"] == paciente_id
    assert corpo["titulo"] == "Hemograma de outubro"
    assert corpo["nome_original"] == "hemograma.pdf"
    assert corpo["tamanho_bytes"] == len(PDF_DO_HEMOGRAMA)
    assert (corpo["enviado_pelo_paciente"], corpo["tem_texto"]) == (False, True)
    assert corpo["enviado_por_nome"]
    assert (corpo["exam_request_item_id"], corpo["exame_descricao"]) == (None, None)
    assert "Hemoglobina" in texto_gravado(corpo["id"])
    gravados = arquivos(pasta_de_documentos)
    assert len(gravados) == 1 and gravados[0].endswith(".pdf")
    assert (pasta_de_documentos / gravados[0]).read_bytes() == PDF_DO_HEMOGRAMA

def test_pdf_sem_texto_e_aceito_sem_texto(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    resposta = enviar(cliente_medico, criar_paciente(cliente_medico), conteudo=pdf_sem_texto())

    assert resposta.status_code == 201
    assert resposta.json()["tem_texto"] is False
    assert texto_gravado(resposta.json()["id"]) is None

@pytest.mark.parametrize(
    ("conteudo", "mensagem"),
    [(b"nao-e-pdf, so finge pelo nome", MENSAGEM_NAO_E_PDF), (pdf_corrompido(), MENSAGEM_PDF_INVALIDO)],
    ids=["assinatura-errada", "pdf-corrompido"],
)
def test_arquivo_que_nao_e_pdf_valido_responde_400_sem_deixar_nada(
    cliente_medico: TestClient, pasta_de_documentos: Path, conteudo: bytes, mensagem: str
) -> None:
    resposta = enviar(cliente_medico, criar_paciente(cliente_medico), conteudo=conteudo)

    assert (resposta.status_code, resposta.json()) == (400, {"detail": mensagem})
    assert arquivos(pasta_de_documentos) == []
    assert linhas_de_resultado() == []

def test_pdf_acima_do_limite_responde_413_sem_deixar_nada(
    cliente_medico: TestClient, pasta_de_documentos: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "MAX_UPLOAD_DOCUMENTO_BYTES", len(PDF_DO_HEMOGRAMA) - 1)

    resposta = enviar(cliente_medico, criar_paciente(cliente_medico))

    assert resposta.status_code == 413
    assert arquivos(pasta_de_documentos) == []
    assert linhas_de_resultado() == []

def test_paciente_inexistente_responde_404_sem_deixar_nada(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    resposta = enviar(cliente_medico, ID_INEXISTENTE)

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_PACIENTE_NAO_ENCONTRADO})
    assert arquivos(pasta_de_documentos) == []

def test_falha_do_banco_apaga_o_arquivo_ja_gravado(
    cliente_medico: TestClient, pasta_de_documentos: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    def falhar(self: ExamResultRepository, resultado: object) -> None:
        raise RuntimeError("banco fora do ar")

    monkeypatch.setattr(ExamResultRepository, "create", falhar)

    with pytest.raises(RuntimeError, match="banco fora do ar"):
        enviar(cliente_medico, paciente_id)

    assert pasta_de_documentos.exists()
    assert arquivos(pasta_de_documentos) == []

@pytest.mark.parametrize(
    ("nome", "esperado"),
    [("   ", NOME_PADRAO), (f"{'a' * 300}.pdf", "a" * 200)],
    ids=["nome-vazio", "nome-longo"],
)
def test_nome_original_vazio_ou_longo(
    cliente_medico: TestClient, pasta_de_documentos: Path, nome: str, esperado: str
) -> None:
    resposta = enviar(cliente_medico, criar_paciente(cliente_medico), nome=nome)

    assert resposta.status_code == 201
    assert resposta.json()["nome_original"] == esperado

def test_titulo_em_branco_vira_nulo_e_longo_demais_responde_422(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    em_branco = enviar(cliente_medico, paciente_id, titulo="   ")
    longo = enviar(cliente_medico, paciente_id, titulo="x" * 201)

    assert (em_branco.status_code, em_branco.json()["titulo"]) == (201, None)
    assert longo.status_code == 422
    assert len(arquivos(pasta_de_documentos)) == 1

def test_resultado_ligado_a_exame_do_pedido_do_paciente(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = criar_paciente(cliente_medico)
    exame = criar_pedido(cliente_medico, paciente_id)["exames"][1]

    resposta = enviar(cliente_medico, paciente_id, exam_request_item_id=exame["id"])

    assert resposta.status_code == 201
    assert (resposta.json()["exam_request_item_id"], resposta.json()["exame_descricao"]) == (exame["id"], "TSH")

@pytest.mark.parametrize("caso", ["inexistente", "de-outro-paciente"])
def test_exame_que_nao_e_do_paciente_responde_400_sem_deixar_nada(
    cliente_medico: TestClient, pasta_de_documentos: Path, caso: str
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    if caso == "inexistente":
        exame_id, mensagem = ID_INEXISTENTE, MENSAGEM_EXAME_INEXISTENTE
    else:
        outro = criar_paciente(cliente_medico, "Outro Paciente")
        exame_id, mensagem = criar_pedido(cliente_medico, outro)["exames"][0]["id"], MENSAGEM_EXAME_DE_OUTRO_PACIENTE

    resposta = enviar(cliente_medico, paciente_id, exam_request_item_id=exame_id)

    assert (resposta.status_code, resposta.json()) == (400, {"detail": mensagem})
    assert arquivos(pasta_de_documentos) == []
    assert linhas_de_resultado() == []

def test_varios_resultados_para_o_mesmo_exame(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = criar_paciente(cliente_medico)
    exame_id = criar_pedido(cliente_medico, paciente_id)["exames"][0]["id"]

    primeiro = enviar(cliente_medico, paciente_id, exam_request_item_id=exame_id)
    segundo = enviar(cliente_medico, paciente_id, exam_request_item_id=exame_id)

    assert (primeiro.status_code, segundo.status_code) == (201, 201)
    assert len(arquivos(pasta_de_documentos)) == 2

def test_lista_do_paciente_vem_do_mais_recente_e_so_dele(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    outro = criar_paciente(cliente_medico, "Outro Paciente")
    antigo = enviar(cliente_medico, paciente_id, titulo="Antigo").json()["id"]
    recente = enviar(cliente_outro_medico, paciente_id, titulo="Recente").json()["id"]
    enviar(cliente_medico, outro, titulo="De outro")

    lista = cliente_medico.get(f"/patients/{paciente_id}/exam-results")

    assert lista.status_code == 200
    assert [item["id"] for item in lista.json()] == [recente, antigo]
    assert all(set(item) == CHAVES_DA_RESPOSTA for item in lista.json())

def test_lista_de_paciente_inexistente_responde_404(cliente_medico: TestClient) -> None:
    assert cliente_medico.get(f"/patients/{ID_INEXISTENTE}/exam-results").status_code == 404

def test_qualquer_medico_le_e_baixa_o_pdf_com_cabecalhos_de_download(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, pasta_de_documentos: Path
) -> None:
    resultado_id = enviar(cliente_medico, criar_paciente(cliente_medico)).json()["id"]

    lido = cliente_outro_medico.get(f"/exam-results/{resultado_id}")
    baixado = cliente_outro_medico.get(f"/exam-results/{resultado_id}/arquivo")

    assert (lido.status_code, lido.json()["id"]) == (200, resultado_id)
    assert baixado.status_code == 200
    assert baixado.content == PDF_DO_HEMOGRAMA
    assert baixado.headers["content-type"] == "application/pdf"
    assert baixado.headers["content-disposition"] == f'attachment; filename="resultado-exame-{resultado_id}.pdf"'
    assert baixado.headers["cache-control"] == "no-store"
    assert baixado.headers["x-content-type-options"] == "nosniff"

def test_resultado_inexistente_responde_404(cliente_medico: TestClient) -> None:
    for caminho in (f"/exam-results/{ID_INEXISTENTE}", f"/exam-results/{ID_INEXISTENTE}/arquivo"):
        resposta = cliente_medico.get(caminho)
        assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_RESULTADO_NAO_ENCONTRADO})

def test_pdf_que_sumiu_do_disco_responde_404(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    resultado_id = enviar(cliente_medico, criar_paciente(cliente_medico)).json()["id"]
    for arquivo in pasta_de_documentos.iterdir():
        arquivo.unlink()

    resposta = cliente_medico.get(f"/exam-results/{resultado_id}/arquivo")

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_DOCUMENTO_NAO_ENCONTRADO})

def test_medico_que_enviou_exclui_a_linha_e_o_arquivo(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    resultado_id = enviar(cliente_medico, criar_paciente(cliente_medico)).json()["id"]

    resposta = cliente_medico.delete(f"/exam-results/{resultado_id}")

    assert resposta.status_code == 204
    assert linhas_de_resultado() == []
    assert arquivos(pasta_de_documentos) == []
    assert cliente_medico.get(f"/exam-results/{resultado_id}").status_code == 404

def test_outro_medico_nao_exclui_e_recebe_o_404_do_inexistente(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, pasta_de_documentos: Path
) -> None:
    resultado_id = enviar(cliente_medico, criar_paciente(cliente_medico)).json()["id"]
    antes = (linhas_de_resultado(), arquivos(pasta_de_documentos))

    resposta = cliente_outro_medico.delete(f"/exam-results/{resultado_id}")
    inexistente = cliente_outro_medico.delete(f"/exam-results/{ID_INEXISTENTE}")

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_RESULTADO_NAO_ENCONTRADO})
    assert resposta.json() == inexistente.json()
    assert (linhas_de_resultado(), arquivos(pasta_de_documentos)) == antes

def test_put_do_pedido_que_tira_exame_com_resultado_responde_409_sem_mexer(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedido = criar_pedido(cliente_medico, paciente_id)
    hemograma, tsh = pedido["exames"]
    enviar(cliente_medico, paciente_id, exam_request_item_id=hemograma["id"])

    tirando = cliente_medico.put(f"/exam-requests/{pedido['id']}", json={"exames": [{"id": tsh["id"], "descricao": "TSH"}]})
    lido = cliente_medico.get(f"/exam-requests/{pedido['id']}").json()
    tirando_o_outro = cliente_medico.put(
        f"/exam-requests/{pedido['id']}", json={"exames": [{"id": hemograma["id"], "descricao": "Hemograma"}]}
    )

    assert (tirando.status_code, tirando.json()) == (409, {"detail": MENSAGEM_EXAME_COM_RESULTADO})
    assert lido["exames"] == pedido["exames"]
    assert tirando_o_outro.status_code == 200
    assert [exame["id"] for exame in tirando_o_outro.json()["exames"]] == [hemograma["id"]]
    assert linhas_de_resultado()[0][2] == hemograma["id"]

def test_pedido_com_resultado_nao_pode_ser_excluido(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedido = criar_pedido(cliente_medico, paciente_id)
    enviar(cliente_medico, paciente_id, exam_request_item_id=pedido["exames"][1]["id"])

    resposta = cliente_medico.delete(f"/exam-requests/{pedido['id']}")

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_PEDIDO_COM_RESULTADO})
    assert cliente_medico.get(f"/exam-requests/{pedido['id']}").status_code == 200

def test_resultado_solto_no_pedido_nao_impede_excluir_o_pedido(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedido = criar_pedido(cliente_medico, paciente_id)
    enviar(cliente_medico, paciente_id)

    assert cliente_medico.delete(f"/exam-requests/{pedido['id']}").status_code == 204
    assert len(linhas_de_resultado()) == 1

def test_ficha_com_resultado_de_exame_nao_pode_ser_excluida(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    enviar(cliente_medico, paciente_id)

    resposta = cliente_medico.delete(f"/patients/{paciente_id}")

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_PACIENTE_COM_HISTORICO})
    assert len(arquivos(pasta_de_documentos)) == 1

def test_recepcionista_nao_anexa_e_nada_fica_na_pasta(
    cliente_medico: TestClient, cliente_recepcionista: TestClient, pasta_de_documentos: Path
) -> None:
    resposta = enviar(cliente_recepcionista, criar_paciente(cliente_medico))

    assert (resposta.status_code, resposta.json()) == (403, {"detail": str(ForbiddenError())})
    assert arquivos(pasta_de_documentos) == []

# pela rota, só o médico chega aos guards: chamando o service, eles provam que continuam no caminho
def test_service_barra_quem_a_rota_nao_deixaria_chegar(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = criar_paciente(cliente_medico)
    resultado_id = enviar(cliente_medico, paciente_id).json()["id"]
    dono_da_ficha = usuario(Papel.PACIENTE, patient_id=paciente_id)

    with SessionLocal() as db:
        service = ExamResultService(db)
        lido_pelo_dono_da_ficha = service.get_exam_result_by_id(resultado_id, dono_da_ficha)
        with pytest.raises(NotFoundError, match=MENSAGEM_RESULTADO_NAO_ENCONTRADO):
            service.get_exam_result_by_id(resultado_id, usuario(Papel.PACIENTE, patient_id=paciente_id + 1))
        with pytest.raises(ForbiddenError):
            service.get_exam_result_by_id(resultado_id, usuario(Papel.RECEPCIONISTA))
        with pytest.raises(ForbiddenError):
            service.excluir(resultado_id, dono_da_ficha)

    assert lido_pelo_dono_da_ficha.id == resultado_id
    assert len(linhas_de_resultado()) == 1

CHAVES_DO_PORTAL = CHAVES_DA_RESPOSTA - {"paciente_id", "enviado_por_nome", "enviado_por_mim"}
CORPO_SEM_PRONTUARIO = {"detail": MENSAGEM_SEM_PRONTUARIO}

def enviar_pelo_portal(cliente: TestClient, conteudo: bytes = PDF_DO_HEMOGRAMA, **campos: Any) -> Any:
    return cliente.post(
        "/me/exam-results",
        files={"file": ("meu-exame.pdf", conteudo, "application/pdf")},
        data={chave: str(valor) for chave, valor in campos.items()},
    )

def test_paciente_envia_e_o_medico_ve_na_hora_com_o_selo(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    exame = criar_pedido(cliente_medico, proprio)["exames"][0]

    resposta = enviar_pelo_portal(cliente_paciente, titulo="Hemograma do laboratório", exam_request_item_id=exame["id"])
    na_ficha = cliente_medico.get(f"/patients/{proprio}/exam-results").json()

    assert resposta.status_code == 201
    assert set(resposta.json()) == CHAVES_DO_PORTAL
    assert resposta.json()["enviado_pelo_paciente"] is True
    assert resposta.json()["exame_descricao"] == "Hemograma completo"
    assert [item["id"] for item in na_ficha] == [resposta.json()["id"]]
    assert na_ficha[0]["enviado_pelo_paciente"] is True
    assert na_ficha[0]["paciente_id"] == proprio
    assert len(arquivos(pasta_de_documentos)) == 1

def test_paciente_lista_so_os_proprios_resultados_inclusive_os_do_medico(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    alheio = criar_paciente(cliente_medico, "Outro Paciente")
    vincular_conta_do_paciente(proprio)
    do_medico = enviar(cliente_medico, proprio).json()["id"]
    do_paciente = enviar_pelo_portal(cliente_paciente).json()["id"]
    enviar(cliente_medico, alheio)

    resposta = cliente_paciente.get("/me/exam-results")

    assert resposta.status_code == 200
    assert [item["id"] for item in resposta.json()] == [do_paciente, do_medico]
    assert all(set(item) == CHAVES_DO_PORTAL for item in resposta.json())
    assert [item["enviado_pelo_paciente"] for item in resposta.json()] == [True, False]

def test_paciente_baixa_o_proprio_pdf_e_o_de_outro_e_404_como_o_inexistente(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    meu = enviar(cliente_medico, proprio).json()["id"]
    alheio = enviar(cliente_medico, criar_paciente(cliente_medico, "Outro Paciente"), conteudo=pdf_sem_texto()).json()["id"]

    baixado = cliente_paciente.get(f"/me/exam-results/{meu}/arquivo")
    de_outro = cliente_paciente.get(f"/me/exam-results/{alheio}/arquivo")
    inexistente = cliente_paciente.get(f"/me/exam-results/{ID_INEXISTENTE}/arquivo")

    assert baixado.status_code == 200
    assert baixado.content == PDF_DO_HEMOGRAMA
    assert baixado.headers["content-disposition"] == f'attachment; filename="resultado-exame-{meu}.pdf"'
    assert baixado.headers["cache-control"] == "no-store"
    assert baixado.headers["x-content-type-options"] == "nosniff"
    assert (de_outro.status_code, de_outro.json()) == (404, {"detail": MENSAGEM_RESULTADO_NAO_ENCONTRADO})
    assert de_outro.json() == inexistente.json()

@pytest.mark.parametrize("caso", ["inexistente", "de-outro-paciente"])
def test_paciente_que_liga_exame_alheio_recebe_o_400_do_inexistente_sem_deixar_nada(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path, caso: str
) -> None:
    vincular_conta_do_paciente(criar_paciente(cliente_medico))
    if caso == "inexistente":
        exame_id = ID_INEXISTENTE
    else:
        exame_id = criar_pedido(cliente_medico, criar_paciente(cliente_medico, "Outro Paciente"))["exames"][0]["id"]

    resposta = enviar_pelo_portal(cliente_paciente, exam_request_item_id=exame_id)

    assert (resposta.status_code, resposta.json()) == (400, {"detail": MENSAGEM_EXAME_INEXISTENTE})
    assert arquivos(pasta_de_documentos) == []
    assert linhas_de_resultado() == []

def test_paciente_que_envia_o_que_nao_e_pdf_ou_grande_demais_nao_deixa_nada(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    vincular_conta_do_paciente(criar_paciente(cliente_medico))

    nao_e_pdf = enviar_pelo_portal(cliente_paciente, conteudo=b"<html>nao e pdf</html>")
    monkeypatch.setattr(settings, "MAX_UPLOAD_DOCUMENTO_BYTES", len(PDF_DO_HEMOGRAMA) - 1)
    grande = enviar_pelo_portal(cliente_paciente)

    assert (nao_e_pdf.status_code, nao_e_pdf.json()) == (400, {"detail": MENSAGEM_NAO_E_PDF})
    assert grande.status_code == 413
    assert arquivos(pasta_de_documentos) == []
    assert linhas_de_resultado() == []

def test_conta_de_paciente_sem_ficha_recebe_403_nas_tres_rotas_sem_deixar_nada(
    cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    respostas = [
        cliente_paciente.get("/me/exam-results"),
        enviar_pelo_portal(cliente_paciente),
        cliente_paciente.get(f"/me/exam-results/{ID_INEXISTENTE}/arquivo"),
    ]

    assert [(resposta.status_code, resposta.json()) for resposta in respostas] == [(403, CORPO_SEM_PRONTUARIO)] * 3
    assert arquivos(pasta_de_documentos) == []

def test_qualquer_medico_exclui_o_que_o_paciente_enviou_e_some_do_portal(
    cliente_medico: TestClient,
    cliente_outro_medico: TestClient,
    cliente_paciente: TestClient,
    pasta_de_documentos: Path,
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]

    resposta = cliente_outro_medico.delete(f"/exam-results/{resultado_id}")

    assert (resposta.status_code, resposta.content) == (204, b"")
    assert cliente_paciente.get("/me/exam-results").json() == []
    assert cliente_medico.get(f"/patients/{proprio}/exam-results").json() == []
    assert linhas_de_resultado() == []
    assert arquivos(pasta_de_documentos) == []

def test_paciente_nao_exclui_pela_rota_da_equipe_nem_o_que_enviou(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    vincular_conta_do_paciente(criar_paciente(cliente_medico))
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]

    resposta = cliente_paciente.delete(f"/exam-results/{resultado_id}")

    assert (resposta.status_code, resposta.json()) == (403, {"detail": str(ForbiddenError())})
    assert len(linhas_de_resultado()) == 1
    assert len(arquivos(pasta_de_documentos)) == 1

# o service chamado direto, sem o require_medico da rota: a isenção do PDF do paciente é só do médico
@pytest.mark.parametrize("papel", [Papel.PACIENTE, Papel.RECEPCIONISTA, Papel.ADMINISTRADOR])
def test_service_da_equipe_recusa_quem_nao_e_medico_no_resultado_do_paciente(
    papel: Papel, cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]
    with engine.connect() as conexao:
        conta = conexao.execute(text("SELECT id FROM users WHERE role = 'paciente'")).scalar_one()

    with SessionLocal() as db, pytest.raises(ForbiddenError):
        ExamResultService(db).excluir(resultado_id, usuario(papel, patient_id=proprio, user_id=conta))

    assert len(linhas_de_resultado()) == 1
    assert len(arquivos(pasta_de_documentos)) == 1

def assert_exame_volta_a_sem_resultado(
    cliente_medico: TestClient, paciente_id: int, pedido: dict[str, Any], exame_id: int
) -> None:
    lido = cliente_medico.get(f"/exam-requests/{pedido['id']}")
    resultados = cliente_medico.get(f"/patients/{paciente_id}/exam-results").json()
    assert (lido.status_code, lido.json()["exames"]) == (200, pedido["exames"])
    assert [resultado for resultado in resultados if resultado["exam_request_item_id"] == exame_id] == []
    outro = next(exame for exame in pedido["exames"] if exame["id"] != exame_id)
    tirando = cliente_medico.put(
        f"/exam-requests/{pedido['id']}", json={"exames": [{"id": outro["id"], "descricao": outro["descricao"]}]}
    )
    assert tirando.status_code == 200
    assert cliente_medico.delete(f"/exam-requests/{pedido['id']}").status_code == 204

def test_paciente_exclui_o_proprio_resultado_ligado_a_exame_e_o_exame_volta_a_sem_resultado(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    pedido = criar_pedido(cliente_medico, proprio)
    exame_id = pedido["exames"][0]["id"]
    ligado = enviar_pelo_portal(cliente_paciente, exam_request_item_id=exame_id).json()["id"]

    resposta = cliente_paciente.delete(f"/me/exam-results/{ligado}")

    assert (resposta.status_code, resposta.content) == (204, b"")
    assert cliente_paciente.get("/me/exam-results").json() == []
    assert linhas_de_resultado() == []
    assert arquivos(pasta_de_documentos) == []
    assert_exame_volta_a_sem_resultado(cliente_medico, proprio, pedido, exame_id)

def test_medico_exclui_o_ligado_a_exame_enviado_pelo_paciente_e_o_exame_volta_a_sem_resultado(
    cliente_medico: TestClient,
    cliente_outro_medico: TestClient,
    cliente_paciente: TestClient,
    pasta_de_documentos: Path,
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    pedido = criar_pedido(cliente_medico, proprio)
    exame_id = pedido["exames"][1]["id"]
    ligado = enviar_pelo_portal(cliente_paciente, exam_request_item_id=exame_id).json()["id"]

    resposta = cliente_outro_medico.delete(f"/exam-results/{ligado}")

    assert resposta.status_code == 204
    assert linhas_de_resultado() == []
    assert arquivos(pasta_de_documentos) == []
    assert_exame_volta_a_sem_resultado(cliente_medico, proprio, pedido, exame_id)

# o id do outro prontuário cai no 404 do guard de leitura antes da regra de quem enviou, mesmo com a conta da sessão
def test_resultado_de_outro_prontuario_pelo_portal_e_o_404_do_inexistente(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    alheio = criar_paciente(cliente_medico, "Outro Paciente")
    vincular_conta_do_paciente(proprio)
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE exam_results SET paciente_id = :p WHERE id = :id"), {"p": alheio, "id": resultado_id})

    resposta = cliente_paciente.delete(f"/me/exam-results/{resultado_id}")
    inexistente = cliente_paciente.delete(f"/me/exam-results/{ID_INEXISTENTE}")

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_RESULTADO_NAO_ENCONTRADO})
    assert resposta.json() == inexistente.json()
    assert len(linhas_de_resultado()) == 1
    assert len(arquivos(pasta_de_documentos)) == 1

# o arquivo sai só depois do commit: se a exclusão no banco falha, a linha e o PDF continuam juntos
@pytest.mark.parametrize("pelo_portal", [False, True])
def test_falha_do_banco_na_exclusao_mantem_a_linha_e_o_arquivo(
    pelo_portal: bool,
    cliente_medico: TestClient,
    cliente_paciente: TestClient,
    pasta_de_documentos: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    vincular_conta_do_paciente(criar_paciente(cliente_medico))
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]
    antes = (linhas_de_resultado(), arquivos(pasta_de_documentos))

    def falhar(self: ExamResultRepository, exam_result: object) -> None:
        raise RuntimeError("banco fora do ar")

    monkeypatch.setattr(ExamResultRepository, "delete", falhar)
    cliente = cliente_paciente if pelo_portal else cliente_medico
    with pytest.raises(RuntimeError):
        cliente.delete(f"/me/exam-results/{resultado_id}" if pelo_portal else f"/exam-results/{resultado_id}")

    assert (linhas_de_resultado(), arquivos(pasta_de_documentos)) == antes
    assert len(antes[1]) == 1

def contar_resultados() -> int:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT count(*) FROM exam_results")).scalar_one()

def test_paciente_exclui_o_proprio_resultado_avulso_e_some_do_disco_e_da_ficha(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]

    resposta = cliente_paciente.delete(f"/me/exam-results/{resultado_id}")

    na_ficha = cliente_medico.get(f"/patients/{proprio}/exam-results").json()
    no_portal = cliente_paciente.get("/me/exam-results").json()
    assert (resposta.status_code, resposta.content) == (204, b"")
    assert (na_ficha, no_portal) == ([], [])
    assert linhas_de_resultado() == []
    assert arquivos(pasta_de_documentos) == []

def test_paciente_nao_exclui_o_anexado_pela_clinica_nem_o_ligado_a_exame_pela_clinica(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    da_clinica = enviar(cliente_medico, proprio).json()["id"]
    exame = criar_pedido(cliente_medico, proprio)["exames"][0]
    ligado_pela_clinica = enviar(cliente_medico, proprio, exam_request_item_id=exame["id"]).json()["id"]

    avulso = cliente_paciente.delete(f"/me/exam-results/{da_clinica}")
    ligado = cliente_paciente.delete(f"/me/exam-results/{ligado_pela_clinica}")

    assert (avulso.status_code, avulso.json()) == (409, {"detail": MENSAGEM_ANEXADO_PELA_CLINICA})
    assert (ligado.status_code, ligado.json()) == (409, {"detail": MENSAGEM_ANEXADO_PELA_CLINICA})
    assert contar_resultados() == 2
    assert len(arquivos(pasta_de_documentos)) == 2

def test_conta_de_paciente_sem_ficha_recebe_403_ao_excluir(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    resultado_id = enviar(cliente_medico, criar_paciente(cliente_medico)).json()["id"]

    resposta = cliente_paciente.delete(f"/me/exam-results/{resultado_id}")

    assert (resposta.status_code, resposta.json()) == (403, CORPO_SEM_PRONTUARIO)
    assert contar_resultados() == 1

# o service chamado direto, sem a rota: o paciente nunca exclui o que outra conta enviou, mesmo com a origem de paciente
def test_service_recusa_o_resultado_de_paciente_enviado_por_outra_conta(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    proprio = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(proprio)
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]
    with engine.begin() as conexao:
        medico = conexao.execute(text("SELECT id FROM users WHERE role = 'medico' LIMIT 1")).scalar_one()
        conexao.execute(text("UPDATE exam_results SET enviado_por_user_id = :m WHERE id = :id"), {"m": medico, "id": resultado_id})
        conta = conexao.execute(text("SELECT id FROM users WHERE role = 'paciente'")).scalar_one()

    with SessionLocal() as db, pytest.raises(BusinessRuleError) as erro:
        ExamResultService(db).excluir_pela_sessao(resultado_id, usuario(Papel.PACIENTE, patient_id=proprio, user_id=conta))

    mensagem = str(erro.value)
    assert mensagem == MENSAGEM_ANEXADO_PELA_CLINICA
    assert contar_resultados() == 1

# a outra metade da regra do portal: a origem da clínica fica no prontuário mesmo com a conta da sessão como remetente
def test_portal_recusa_a_origem_da_clinica_mesmo_enviada_pela_conta_da_sessao(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    vincular_conta_do_paciente(criar_paciente(cliente_medico))
    resultado_id = enviar_pelo_portal(cliente_paciente).json()["id"]
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE exam_results SET origem = 'medico' WHERE id = :id"), {"id": resultado_id})

    resposta = cliente_paciente.delete(f"/me/exam-results/{resultado_id}")

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_ANEXADO_PELA_CLINICA})
    assert contar_resultados() == 1
    assert len(arquivos(pasta_de_documentos)) == 1

def test_enviado_por_mim_so_para_o_medico_que_enviou(
    cliente_medico: TestClient,
    cliente_outro_medico: TestClient,
    cliente_paciente: TestClient,
    pasta_de_documentos: Path,
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(paciente_id)
    enviado = enviar(cliente_medico, paciente_id)
    do_medico = enviado.json()["id"]
    do_paciente = enviar_pelo_portal(cliente_paciente).json()["id"]

    def marcas(cliente: TestClient) -> dict[int, bool]:
        lista = cliente.get(f"/patients/{paciente_id}/exam-results").json()
        lidos = {item["id"]: cliente.get(f"/exam-results/{item['id']}").json()["enviado_por_mim"] for item in lista}
        assert lidos == {item["id"]: item["enviado_por_mim"] for item in lista}
        return lidos

    assert enviado.json()["enviado_por_mim"] is True
    assert marcas(cliente_medico) == {do_medico: True, do_paciente: False}
    assert marcas(cliente_outro_medico) == {do_medico: False, do_paciente: False}
