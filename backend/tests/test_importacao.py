import sys
import types
from datetime import date, datetime, time, timezone
from pathlib import Path
from typing import Any
import pytest
from fastapi.testclient import TestClient
from app.config import settings
from app.database import SessionLocal
from app.models.consultation import LAUDO_MAXIMO, TITULO_PADRAO_DO_LAUDO_A_MAO, Consultation
from app.models.enums import OrigemConsulta, StatusConsulta
from app.repositories.consultation import ConsultationRepository
from app.schemas.me import MeConsultationResponse
from app.services.consultation import process_consultation_in_background
from app.utils.datetime import combinar, fuso_local
from app.utils.documento import MENSAGEM_DOCUMENTO_NAO_ENCONTRADO, MENSAGEM_NAO_E_PDF, MENSAGEM_PDF_INVALIDO
from tests.conftest import vincular_conta_do_paciente
from tests.laudo_importado import TEXTO_DO_LAUDO, campos_do_importado, enviar_laudo_pdf
from tests.pdf_sintetico import pdf_com_texto, pdf_corrompido, pdf_sem_texto

CAMPOS_DO_IMPORTADO = {"origem", "titulo", "clinica_origem", "medico_externo", "data_documento", "nome_original"}
ID_INEXISTENTE = 999_999

def criar_paciente(cliente: TestClient, email: str = "importacao@teste.com") -> int:
    resposta = cliente.post("/patients/", json={"name": "Paciente Importação", "email": email})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def arquivos(pasta: Path) -> list[Path]:
    return sorted(pasta.iterdir()) if pasta.exists() else []

def historico(cliente: TestClient, paciente_id: int) -> list[dict[str, Any]]:
    return cliente.get(f"/patients/{paciente_id}/consultations").json()

@pytest.fixture
def importar(pasta_de_documentos: Path) -> Any:
    def enviar(cliente: TestClient, paciente_id: int, **campos: Any) -> Any:
        return enviar_laudo_pdf(cliente, paciente_id, **campos)
    return enviar

def test_importa_o_pdf_com_o_contrato_inteiro(cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any) -> None:
    paciente_id = criar_paciente(cliente_medico)
    medico_id = cliente_medico.get("/auth/me").json()["id"]

    resposta = importar(cliente_medico, paciente_id, medico_externo="Dra. Externa", nome="eco-2019.pdf")

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert laudo["paciente_id"] == paciente_id
    assert laudo["medico_id"] == medico_id
    assert laudo["origem"] == "importado"
    assert laudo["status"] == "finalizada"
    assert laudo["titulo"] == "Laudo cardiológico"
    assert laudo["clinica_origem"] == "Clínica Externa"
    assert laudo["medico_externo"] == "Dra. Externa"
    assert laudo["data_documento"] == "2019-03-15"
    assert laudo["laudo"] == TEXTO_DO_LAUDO
    assert laudo["tem_arquivo"] is True
    assert laudo["nome_original"] == "eco-2019.pdf"
    assert laudo["audio_path"] is None
    assert laudo["transcricao"] is None
    assert laudo["liberado_em"] is None
    assert laudo["erro_detalhe"] is None
    assert "arquivo" not in laudo
    assert "tamanho_bytes" not in laudo
    assert len(arquivos(pasta_de_documentos)) == 1

def test_o_nome_do_arquivo_no_disco_e_sorteado_e_nunca_sai_na_resposta(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any
) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), nome="laudo.pdf")

    [gravado] = arquivos(pasta_de_documentos)
    assert gravado.name != "laudo.pdf"
    assert gravado.suffix == ".pdf"
    assert gravado.stem not in resposta.text

def test_a_data_e_a_do_documento_ao_meio_dia_local(cliente_medico: TestClient, importar: Any) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico))

    data = datetime.fromisoformat(resposta.json()["data"])
    assert data == combinar(date(2019, 3, 15), time(12))
    assert data.astimezone(fuso_local()).time() == time(12)

def test_tira_os_espacos_das_bordas_e_medico_externo_em_branco_vira_nulo(cliente_medico: TestClient, importar: Any) -> None:
    resposta = importar(
        cliente_medico, criar_paciente(cliente_medico), titulo="  Laudo  ", clinica_origem="  Clínica  ", medico_externo="   "
    )

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert (laudo["titulo"], laudo["clinica_origem"]) == ("Laudo", "Clínica")
    assert laudo["medico_externo"] is None

def test_tira_os_espacos_das_bordas_do_medico_externo(cliente_medico: TestClient, importar: Any) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), medico_externo="  Dra. Externa  ")

    assert resposta.json()["medico_externo"] == "Dra. Externa"

def test_medico_externo_ausente_e_aceito(cliente_medico: TestClient, importar: Any) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico))

    assert resposta.status_code == 201
    assert resposta.json()["medico_externo"] is None

def test_campos_de_sistema_enviados_no_formulario_sao_ignorados(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, importar: Any
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    medico_id = cliente_medico.get("/auth/me").json()["id"]
    outro_id = cliente_outro_medico.get("/auth/me").json()["id"]

    resposta = importar(
        cliente_medico,
        paciente_id,
        audio_path="audio.webm",
        medico_id=str(outro_id),
        status="pendente",
        origem="ia_local",
        liberado_em="2026-01-01T00:00:00Z",
        laudo="Texto que não veio do PDF.",
        arquivo="../../segredo.pdf",
    )

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert laudo["audio_path"] is None
    assert laudo["medico_id"] == medico_id
    assert laudo["status"] == "finalizada"
    assert laudo["origem"] == "importado"
    assert laudo["liberado_em"] is None
    assert laudo["laudo"] == TEXTO_DO_LAUDO

def test_recepcao_e_paciente_nao_importam_e_nada_e_gravado(
    cliente_medico: TestClient,
    cliente_recepcionista: TestClient,
    cliente_paciente: TestClient,
    pasta_de_documentos: Path,
    importar: Any,
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    assert importar(cliente_recepcionista, paciente_id).status_code == 403
    assert importar(cliente_paciente, paciente_id).status_code == 403
    assert historico(cliente_medico, paciente_id) == []
    assert arquivos(pasta_de_documentos) == []

def test_paciente_inexistente_devolve_404_sem_gravar_o_arquivo(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any
) -> None:
    assert importar(cliente_medico, ID_INEXISTENTE).status_code == 404
    assert arquivos(pasta_de_documentos) == []

@pytest.mark.parametrize(
    "campos",
    [
        {"titulo": "A"},
        {"titulo": "  A  "},
        {"titulo": "A" * 121},
        {"clinica_origem": "A"},
        {"clinica_origem": "  A  "},
        {"clinica_origem": "A" * 121},
        {"medico_externo": "A" * 121},
        {"data_documento": "15/03/2019"},
        {"data_documento": "2019-02-30"},
    ],
)
def test_campo_fora_do_contrato_devolve_422_sem_gravar_nada(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any, campos: dict[str, str]
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    assert importar(cliente_medico, paciente_id, **campos).status_code == 422
    assert historico(cliente_medico, paciente_id) == []
    assert arquivos(pasta_de_documentos) == []

@pytest.mark.parametrize("campo", ["titulo", "clinica_origem", "data_documento"])
def test_campo_obrigatorio_ausente_devolve_422(cliente_medico: TestClient, pasta_de_documentos: Path, campo: str) -> None:
    dados = campos_do_importado()
    del dados[campo]

    resposta = cliente_medico.post(
        f"/patients/{criar_paciente(cliente_medico)}/consultations/import",
        data=dados,
        files={"file": ("laudo.pdf", pdf_com_texto(TEXTO_DO_LAUDO), "application/pdf")},
    )

    assert resposta.status_code == 422
    assert [erro["loc"] for erro in resposta.json()["detail"]] == [["body", campo]]
    assert arquivos(pasta_de_documentos) == []

def test_sem_o_pdf_devolve_422(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    resposta = cliente_medico.post(
        f"/patients/{criar_paciente(cliente_medico)}/consultations/import", data=campos_do_importado()
    )

    assert resposta.status_code == 422
    assert [erro["loc"] for erro in resposta.json()["detail"]] == [["body", "file"]]

def test_o_json_do_texto_colado_nao_e_mais_aceito(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = cliente_medico.post(
        f"/patients/{paciente_id}/consultations/import", json={**campos_do_importado(), "laudo": TEXTO_DO_LAUDO}
    )

    assert resposta.status_code == 422
    assert historico(cliente_medico, paciente_id) == []
    assert arquivos(pasta_de_documentos) == []

def test_pdf_sem_texto_e_importado_com_o_laudo_nulo(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any
) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), pdf=pdf_sem_texto())

    assert resposta.status_code == 201
    assert (resposta.json()["laudo"], resposta.json()["tem_arquivo"]) == (None, True)
    assert len(arquivos(pasta_de_documentos)) == 1

@pytest.mark.parametrize(
    ("conteudo", "mensagem"),
    [(b"MZ executavel renomeado para pdf", MENSAGEM_NAO_E_PDF), (pdf_corrompido(), MENSAGEM_PDF_INVALIDO)],
    ids=["nao-e-pdf", "pdf-corrompido"],
)
def test_arquivo_que_nao_e_pdf_valido_devolve_400_sem_gravar_nada(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any, conteudo: bytes, mensagem: str
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = importar(cliente_medico, paciente_id, pdf=conteudo)

    assert (resposta.status_code, resposta.json()) == (400, {"detail": mensagem})
    assert historico(cliente_medico, paciente_id) == []
    assert arquivos(pasta_de_documentos) == []

def test_pdf_acima_do_limite_devolve_413_sem_gravar_nada(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    pdf = pdf_com_texto(TEXTO_DO_LAUDO)
    monkeypatch.setattr(settings, "MAX_UPLOAD_DOCUMENTO_BYTES", len(pdf) - 1)
    paciente_id = criar_paciente(cliente_medico)

    resposta = importar(cliente_medico, paciente_id, pdf=pdf)

    assert resposta.status_code == 413
    assert "não foi gravado" in resposta.json()["detail"]
    assert historico(cliente_medico, paciente_id) == []
    assert arquivos(pasta_de_documentos) == []

def test_texto_acima_do_teto_e_cortado_sem_erro_e_a_busca_acha_o_comeco(
    cliente_medico: TestClient, importar: Any
) -> None:
    linhas = [f"Linha {indice:04d} " + "cefaleia " * 10 for indice in range(1300)] + ["lombalgia"]

    resposta = importar(cliente_medico, criar_paciente(cliente_medico), pdf=pdf_com_texto(*linhas))

    assert resposta.status_code == 201
    assert len(resposta.json()["laudo"]) == LAUDO_MAXIMO
    no_comeco = cliente_medico.get("/consultations/busca", params={"termo": "cefaleia"}).json()
    depois_do_teto = cliente_medico.get("/consultations/busca", params={"termo": "lombalgia"}).json()
    assert [item["consultation_id"] for item in no_comeco["resultados"]] == [resposta.json()["id"]]
    assert depois_do_teto["total"] == 0

def test_o_texto_do_pdf_entra_na_busca(cliente_medico: TestClient, importar: Any) -> None:
    pdf = pdf_com_texto("Ecocardiograma com função sistólica preservada.")
    importado_id = importar(cliente_medico, criar_paciente(cliente_medico), pdf=pdf).json()["id"]

    busca = cliente_medico.get("/consultations/busca", params={"termo": "sistolica"}).json()

    assert [item["consultation_id"] for item in busca["resultados"]] == [importado_id]
    assert "[[sistólica]]" in busca["resultados"][0]["trecho"]

def test_pdf_sem_texto_e_achado_pelo_titulo_mas_nao_pelo_conteudo(cliente_medico: TestClient, importar: Any) -> None:
    importado_id = importar(
        cliente_medico, criar_paciente(cliente_medico), pdf=pdf_sem_texto(), titulo="Ressonância do joelho"
    ).json()["id"]

    pelo_titulo = cliente_medico.get("/consultations/busca", params={"termo": "ressonancia"}).json()

    assert [item["consultation_id"] for item in pelo_titulo["resultados"]] == [importado_id]

def test_falha_do_banco_apaga_o_arquivo_ja_gravado(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    def falhar(self: ConsultationRepository, consulta: Consultation) -> None:
        raise RuntimeError("banco fora do ar")

    monkeypatch.setattr(ConsultationRepository, "importar", falhar)

    with pytest.raises(RuntimeError, match="banco fora do ar"):
        importar(cliente_medico, paciente_id)

    assert pasta_de_documentos.exists()
    assert arquivos(pasta_de_documentos) == []

@pytest.mark.parametrize(
    ("nome", "esperado"),
    [("   ", "laudo.pdf"), (f"{'a' * 300}.pdf", "a" * 200), ("../../pasta/eco.pdf", "eco.pdf")],
    ids=["nome-vazio", "nome-longo", "com-caminho"],
)
def test_nome_original_vazio_longo_ou_com_caminho(
    cliente_medico: TestClient, importar: Any, nome: str, esperado: str
) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), nome=nome)

    assert resposta.status_code == 201
    assert resposta.json()["nome_original"] == esperado

def test_data_futura_pelo_dia_local_devolve_422_sem_repetir_o_valor(
    cliente_medico: TestClient, pasta_de_documentos: Path, importar: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "TIMEZONE", "America/Sao_Paulo")
    # 01:00 UTC do dia 5 ainda é o dia 4 em São Paulo: comparar com o dia UTC aceitaria o dia seguinte
    monkeypatch.setattr(
        "app.schemas.consultation.agora", lambda: datetime(2026, 11, 5, 1, 0, tzinfo=timezone.utc)
    )
    paciente_id = criar_paciente(cliente_medico)

    amanha = importar(cliente_medico, paciente_id, data_documento="2026-11-05")
    assert arquivos(pasta_de_documentos) == []
    hoje = importar(cliente_medico, paciente_id, data_documento="2026-11-04")

    assert amanha.status_code == 422
    erro = amanha.json()["detail"][0]
    assert erro["loc"] == ["body", "data_documento"]
    assert erro["msg"] == "A data do documento não pode ser futura."
    assert "input" not in erro
    assert "2026-11-05" not in amanha.text
    assert hoje.status_code == 201

def test_data_muito_antiga_e_gravada_e_lida_de_volta(cliente_medico: TestClient, importar: Any) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = importar(cliente_medico, paciente_id, data_documento="0001-01-01")

    assert resposta.status_code == 201
    assert [item["data_documento"] for item in historico(cliente_medico, paciente_id)] == ["0001-01-01"]

def test_importado_nao_vai_ao_portal_do_paciente(
    cliente_medico: TestClient, cliente_paciente: TestClient, importar: Any
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(paciente_id)
    importar(cliente_medico, paciente_id)

    resposta = cliente_paciente.get("/me/consultations")

    assert resposta.status_code == 200
    assert resposta.json() == []

def test_o_dto_do_portal_nao_tem_nenhum_campo_do_importado() -> None:
    assert not (CAMPOS_DO_IMPORTADO - {"titulo"} | {"tem_arquivo"}) & set(MeConsultationResponse.model_fields)

def test_outro_medico_le_o_laudo_importado_porque_o_prontuario_e_da_clinica(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, importar: Any
) -> None:
    importado_id = importar(cliente_medico, criar_paciente(cliente_medico)).json()["id"]

    resposta = cliente_outro_medico.get(f"/consultations/{importado_id}")

    assert resposta.status_code == 200
    assert resposta.json()["laudo"] == TEXTO_DO_LAUDO

def test_as_rotas_de_consulta_devolvem_os_campos_novos(cliente_medico: TestClient, importar: Any) -> None:
    paciente_id = criar_paciente(cliente_medico)
    gravada = cliente_medico.post("/consultations/", json={"paciente_id": paciente_id}).json()
    importado = importar(cliente_medico, paciente_id).json()

    assert gravada["origem"] == "ia_local"
    assert gravada["tem_arquivo"] is False
    assert all(gravada[campo] is None for campo in CAMPOS_DO_IMPORTADO - {"origem", "titulo"})
    assert gravada["titulo"] == TITULO_PADRAO_DO_LAUDO_A_MAO
    por_id = cliente_medico.get(f"/consultations/{importado['id']}").json()
    assert (por_id["clinica_origem"], por_id["tem_arquivo"]) == ("Clínica Externa", True)
    lista = cliente_medico.get("/consultations/").json()
    # o laudo de 2019 fica depois da consulta de hoje, nas duas listas
    assert [(item["id"], item["origem"], item["tem_arquivo"]) for item in lista] == [
        (gravada["id"], "ia_local", False),
        (importado["id"], "importado", True),
    ]
    assert [item["id"] for item in historico(cliente_medico, paciente_id)] == [gravada["id"], importado["id"]]

LAUDO_COLADO = "Laudo colado de outra clínica antes do PDF: lombalgia mecânica sem irradiação."

def importado_de_texto(medico_id: int, paciente_id: int) -> int:
    with SessionLocal() as db:
        consulta = Consultation(
            paciente_id=paciente_id,
            medico_id=medico_id,
            data=combinar(date(2020, 5, 4), time(12)),
            status=StatusConsulta.FINALIZADA,
            origem=OrigemConsulta.IMPORTADO,
            laudo=LAUDO_COLADO,
            titulo="Avaliação ortopédica",
            clinica_origem="Clínica Antiga",
            data_documento=date(2020, 5, 4),
        )
        db.add(consulta)
        db.commit()
        return consulta.id

def test_o_importado_como_texto_continua_legivel_e_na_busca(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    legado_id = importado_de_texto(cliente_medico.get("/auth/me").json()["id"], paciente_id)

    lido = cliente_medico.get(f"/consultations/{legado_id}").json()
    busca = cliente_medico.get("/consultations/busca", params={"termo": "lombalgia"}).json()

    assert (lido["laudo"], lido["tem_arquivo"], lido["nome_original"]) == (LAUDO_COLADO, False, None)
    assert [item["consultation_id"] for item in busca["resultados"]] == [legado_id]
    assert [item["id"] for item in historico(cliente_medico, paciente_id)] == [legado_id]

@pytest.fixture
def importado_salvo(cliente_medico: TestClient, importar: Any) -> int:
    return importar(cliente_medico, criar_paciente(cliente_medico)).json()["id"]

def enviar_audio(cliente: TestClient, consulta_id: int) -> Any:
    return cliente.post(
        f"/consultations/{consulta_id}/audio", files={"file": ("gravacao.webm", b"audio-sintetico", "audio/webm")}
    )

@pytest.fixture
def tarefas_do_pipeline(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    chamadas: list[int] = []
    monkeypatch.setattr("app.routers.consultation.process_consultation_in_background", chamadas.append)
    return chamadas

@pytest.mark.parametrize("laudo", ["Texto reescrito por cima do documento original.", "", None])
def test_put_com_laudo_em_importado_devolve_409_e_mantem_o_texto(
    cliente_medico: TestClient, importado_salvo: int, laudo: Any
) -> None:
    resposta = cliente_medico.put(f"/consultations/{importado_salvo}", json={"laudo": laudo})

    assert resposta.status_code == 409
    assert resposta.json()["detail"] == "O laudo importado é somente leitura: o texto é o do documento de origem."
    lido = cliente_medico.get(f"/consultations/{importado_salvo}").json()
    assert lido["laudo"] == TEXTO_DO_LAUDO
    assert lido["liberado_em"] is None

def criar_receita(cliente: TestClient, paciente_id: int) -> int:
    corpo_da_receita = {"paciente_id": paciente_id, "titulo": "Receita", "conteudo": "Uso oral"}
    resposta = cliente.post("/prescriptions/", json=corpo_da_receita)
    assert resposta.status_code == 201
    return resposta.json()["id"]

def test_put_so_com_receitas_em_importado_vincula_e_nao_libera_ao_paciente(
    cliente_medico: TestClient, importar: Any
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    importado_id = importar(cliente_medico, paciente_id).json()["id"]
    receita_id = criar_receita(cliente_medico, paciente_id)

    resposta = cliente_medico.put(f"/consultations/{importado_id}", json={"prescription_ids": [receita_id]})

    assert resposta.status_code == 200
    assert resposta.json()["liberado_em"] is None
    assert resposta.json()["laudo"] == TEXTO_DO_LAUDO
    receitas = cliente_medico.get(f"/consultations/{importado_id}/prescriptions").json()
    assert [receita["id"] for receita in receitas] == [receita_id]

def test_put_com_laudo_e_receitas_em_importado_nao_aplica_nenhum_dos_dois(
    cliente_medico: TestClient, importar: Any
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    importado_id = importar(cliente_medico, paciente_id).json()["id"]
    receita_id = criar_receita(cliente_medico, paciente_id)

    resposta = cliente_medico.put(
        f"/consultations/{importado_id}",
        json={"laudo": "Texto reescrito por cima do documento original.", "prescription_ids": [receita_id]},
    )

    assert resposta.status_code == 409
    assert cliente_medico.get(f"/consultations/{importado_id}").json()["laudo"] == TEXTO_DO_LAUDO
    assert cliente_medico.get(f"/consultations/{importado_id}/prescriptions").json() == []

def test_audio_em_importado_devolve_409_antes_de_gravar(
    cliente_medico: TestClient, importado_salvo: int, pasta_de_audios: Path, tarefas_do_pipeline: list[int]
) -> None:
    resposta = enviar_audio(cliente_medico, importado_salvo)

    assert resposta.status_code == 409
    assert resposta.json()["detail"] == "O laudo importado não recebe áudio."
    assert arquivos(pasta_de_audios) == []
    assert tarefas_do_pipeline == []
    lido = cliente_medico.get(f"/consultations/{importado_salvo}").json()
    assert (lido["audio_path"], lido["status"], lido["laudo"]) == (None, "finalizada", TEXTO_DO_LAUDO)

def test_outro_medico_recebe_404_antes_do_409_do_importado(
    cliente_outro_medico: TestClient,
    importado_salvo: int,
    pasta_de_audios: Path,
    tarefas_do_pipeline: list[int],
) -> None:
    edicao = cliente_outro_medico.put(f"/consultations/{importado_salvo}", json={"laudo": "Texto de outro médico."})
    audio = enviar_audio(cliente_outro_medico, importado_salvo)
    exclusao = cliente_outro_medico.delete(f"/consultations/{importado_salvo}")

    assert (edicao.status_code, audio.status_code, exclusao.status_code) == (404, 404, 404)
    assert arquivos(pasta_de_audios) == []

def test_importado_nao_tem_audio_para_ouvir(cliente_medico: TestClient, importado_salvo: int) -> None:
    assert cliente_medico.get(f"/consultations/{importado_salvo}/audio").status_code == 404

def test_dono_exclui_o_laudo_importado_e_o_pdf_sai_do_disco(
    cliente_medico: TestClient, importado_salvo: int, pasta_de_documentos: Path
) -> None:
    assert len(arquivos(pasta_de_documentos)) == 1

    assert cliente_medico.delete(f"/consultations/{importado_salvo}").status_code == 204
    assert cliente_medico.get(f"/consultations/{importado_salvo}").status_code == 404
    assert arquivos(pasta_de_documentos) == []

def test_falha_do_banco_na_exclusao_mantem_o_pdf(
    cliente_medico: TestClient, importado_salvo: int, pasta_de_documentos: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def falhar(self: ConsultationRepository, consulta: Consultation) -> None:
        raise RuntimeError("banco fora do ar")

    monkeypatch.setattr(ConsultationRepository, "delete", falhar)

    with pytest.raises(RuntimeError, match="banco fora do ar"):
        cliente_medico.delete(f"/consultations/{importado_salvo}")

    assert len(arquivos(pasta_de_documentos)) == 1

def baixar(cliente: TestClient, consulta_id: int) -> Any:
    return cliente.get(f"/consultations/{consulta_id}/arquivo")

def test_o_medico_baixa_o_pdf_como_download_sem_cache(cliente_medico: TestClient, importar: Any) -> None:
    pdf = pdf_com_texto("Ecocardiograma com função sistólica preservada.")
    importado_id = importar(cliente_medico, criar_paciente(cliente_medico), pdf=pdf).json()["id"]

    resposta = baixar(cliente_medico, importado_id)

    assert resposta.status_code == 200
    assert resposta.content == pdf
    assert resposta.headers["content-type"] == "application/pdf"
    assert resposta.headers["content-disposition"] == f'attachment; filename="laudo-importado-{importado_id}.pdf"'
    assert resposta.headers["cache-control"] == "no-store"
    assert resposta.headers["x-content-type-options"] == "nosniff"

def test_outro_medico_baixa_o_pdf_porque_o_prontuario_e_da_clinica(
    cliente_outro_medico: TestClient, importado_salvo: int
) -> None:
    assert baixar(cliente_outro_medico, importado_salvo).status_code == 200

def test_laudo_sem_arquivo_ou_inexistente_devolve_o_mesmo_404(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    legado_id = importado_de_texto(cliente_medico.get("/auth/me").json()["id"], paciente_id)
    gravada_id = cliente_medico.post("/consultations/", json={"paciente_id": paciente_id}).json()["id"]

    respostas = [baixar(cliente_medico, legado_id), baixar(cliente_medico, gravada_id)]
    inexistente = baixar(cliente_medico, ID_INEXISTENTE)

    assert [(resposta.status_code, resposta.json()) for resposta in respostas] == [
        (404, {"detail": MENSAGEM_DOCUMENTO_NAO_ENCONTRADO})
    ] * 2
    assert inexistente.status_code == 404

def test_pdf_que_sumiu_do_disco_devolve_404(
    cliente_medico: TestClient, importado_salvo: int, pasta_de_documentos: Path
) -> None:
    for arquivo in arquivos(pasta_de_documentos):
        arquivo.unlink()

    resposta = baixar(cliente_medico, importado_salvo)

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_DOCUMENTO_NAO_ENCONTRADO})

def test_nome_no_banco_fora_da_pasta_devolve_404(cliente_medico: TestClient, importado_salvo: int) -> None:
    with SessionLocal() as db:
        consulta = db.get(Consultation, importado_salvo)
        consulta.arquivo = "../../app/main.py"
        db.commit()

    assert baixar(cliente_medico, importado_salvo).status_code == 404

def test_o_pipeline_de_ia_nao_altera_um_laudo_importado(
    cliente_medico: TestClient, importado_salvo: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    antes = cliente_medico.get(f"/consultations/{importado_salvo}").json()
    chamadas: list[str] = []
    # se o pipeline passasse da primeira checagem, importaria a transcrição real: o substituto registra e recusa
    transcricao = types.ModuleType("app.services.transcription")

    def get_transcription_service() -> None:
        chamadas.append("transcricao")
        raise RuntimeError("o pipeline não pode chegar à transcrição")

    transcricao.get_transcription_service = get_transcription_service
    monkeypatch.setitem(sys.modules, "app.services.transcription", transcricao)

    process_consultation_in_background(importado_salvo)

    assert chamadas == []
    assert cliente_medico.get(f"/consultations/{importado_salvo}").json() == antes
