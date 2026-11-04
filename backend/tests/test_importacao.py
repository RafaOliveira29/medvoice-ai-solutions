from datetime import date, datetime, time, timezone
from typing import Any
import pytest
from fastapi.testclient import TestClient
from app.config import settings
from app.schemas.consultation import LAUDO_IMPORTADO_MAXIMO, LAUDO_IMPORTADO_MINIMO
from app.schemas.me import MeConsultationResponse
from app.utils.datetime import combinar, fuso_local
from tests.conftest import vincular_conta_do_paciente

LAUDO = "Laudo emitido por outra clínica, com o texto colado pelo médico."
CAMPOS_DO_IMPORTADO = {"origem", "titulo", "clinica_origem", "medico_externo", "data_documento"}

def criar_paciente(cliente: TestClient, email: str = "importacao@teste.com") -> int:
    resposta = cliente.post("/patients/", json={"name": "Paciente Importação", "email": email})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def corpo(**campos: Any) -> dict[str, Any]:
    return {
        "titulo": "Laudo cardiológico",
        "clinica_origem": "Clínica Externa",
        "data_documento": "2019-03-15",
        "laudo": LAUDO,
        **campos,
    }

def importar(cliente: TestClient, paciente_id: int, **campos: Any) -> Any:
    return cliente.post(f"/patients/{paciente_id}/consultations/import", json=corpo(**campos))

def test_importa_o_laudo_com_o_contrato_inteiro(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    medico_id = cliente_medico.get("/auth/me").json()["id"]

    resposta = importar(cliente_medico, paciente_id, medico_externo="Dra. Externa")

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
    assert laudo["laudo"] == LAUDO
    assert laudo["audio_path"] is None
    assert laudo["transcricao"] is None
    assert laudo["liberado_em"] is None
    assert laudo["erro_detalhe"] is None

def test_a_data_e_a_do_documento_ao_meio_dia_local(cliente_medico: TestClient) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico))

    data = datetime.fromisoformat(resposta.json()["data"])
    assert data == combinar(date(2019, 3, 15), time(12))
    assert data.astimezone(fuso_local()).time() == time(12)

def test_tira_os_espacos_das_bordas_e_medico_externo_em_branco_vira_nulo(cliente_medico: TestClient) -> None:
    resposta = importar(
        cliente_medico,
        criar_paciente(cliente_medico),
        titulo="  Laudo  ",
        clinica_origem="  Clínica  ",
        medico_externo="   ",
        laudo=f"  {LAUDO}\n",
    )

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert (laudo["titulo"], laudo["clinica_origem"], laudo["laudo"]) == ("Laudo", "Clínica", LAUDO)
    assert laudo["medico_externo"] is None

def test_tira_os_espacos_das_bordas_do_medico_externo(cliente_medico: TestClient) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), medico_externo="  Dra. Externa  ")

    assert resposta.json()["medico_externo"] == "Dra. Externa"

def test_medico_externo_nulo_ou_ausente_e_aceito(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)

    nulo = importar(cliente_medico, paciente_id, medico_externo=None)
    ausente = importar(cliente_medico, paciente_id)

    assert (nulo.status_code, ausente.status_code) == (201, 201)
    assert nulo.json()["medico_externo"] is None
    assert ausente.json()["medico_externo"] is None

def test_campos_de_sistema_enviados_no_corpo_sao_ignorados(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    medico_id = cliente_medico.get("/auth/me").json()["id"]
    outro_id = cliente_outro_medico.get("/auth/me").json()["id"]

    resposta = importar(
        cliente_medico,
        paciente_id,
        audio_path="audio.webm",
        medico_id=outro_id,
        status="pendente",
        origem="ia_local",
        liberado_em="2026-01-01T00:00:00Z",
    )

    assert resposta.status_code == 201
    laudo = resposta.json()
    assert laudo["audio_path"] is None
    assert laudo["medico_id"] == medico_id
    assert laudo["status"] == "finalizada"
    assert laudo["origem"] == "importado"
    assert laudo["liberado_em"] is None

def test_recepcao_e_paciente_nao_importam(
    cliente_medico: TestClient, cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)

    assert importar(cliente_recepcionista, paciente_id).status_code == 403
    assert importar(cliente_paciente, paciente_id).status_code == 403
    assert cliente_medico.get(f"/patients/{paciente_id}/consultations").json() == []

def test_paciente_inexistente_devolve_404(cliente_medico: TestClient) -> None:
    assert importar(cliente_medico, 999).status_code == 404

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
def test_campo_fora_do_contrato_devolve_422(cliente_medico: TestClient, campos: dict[str, str]) -> None:
    paciente_id = criar_paciente(cliente_medico)

    assert importar(cliente_medico, paciente_id, **campos).status_code == 422
    assert cliente_medico.get(f"/patients/{paciente_id}/consultations").json() == []

@pytest.mark.parametrize("campo", ["titulo", "clinica_origem", "data_documento", "laudo"])
def test_campo_obrigatorio_ausente_devolve_422(cliente_medico: TestClient, campo: str) -> None:
    dados = corpo()
    del dados[campo]

    resposta = cliente_medico.post(f"/patients/{criar_paciente(cliente_medico)}/consultations/import", json=dados)

    assert resposta.status_code == 422

@pytest.mark.parametrize(
    "laudo",
    [
        "laudo-curto-demais",
        " " * 50,
        "A" * (LAUDO_IMPORTADO_MINIMO - 1),
        " " + "A" * (LAUDO_IMPORTADO_MINIMO - 1) + " ",
        "A" * (LAUDO_IMPORTADO_MAXIMO + 1),
    ],
    # o id viraria variável de ambiente do pytest, e o Windows recusa uma tão longa
    ids=["curto", "so-espacos", "um-abaixo", "um-abaixo-depois-do-strip", "um-acima"],
)
def test_laudo_fora_do_tamanho_orienta_a_colar_o_texto_sem_repetir_o_valor(
    cliente_medico: TestClient, laudo: str
) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), laudo=laudo)

    assert resposta.status_code == 422
    erro = resposta.json()["detail"][0]
    assert erro["loc"] == ["body", "laudo"]
    assert erro["msg"] == "Cole o texto do laudo, com pelo menos 20 e no máximo 100.000 caracteres."
    assert "input" not in erro
    if laudo.strip():
        assert laudo.strip() not in resposta.text

@pytest.mark.parametrize("tamanho", [LAUDO_IMPORTADO_MINIMO, LAUDO_IMPORTADO_MAXIMO])
def test_laudo_na_borda_do_tamanho_e_aceito_depois_do_strip(cliente_medico: TestClient, tamanho: int) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), laudo=f"  {'A' * tamanho}  ")

    assert resposta.status_code == 201
    assert len(resposta.json()["laudo"]) == tamanho

def test_data_futura_pelo_dia_local_devolve_422_sem_repetir_o_valor(
    cliente_medico: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "TIMEZONE", "America/Sao_Paulo")
    # 01:00 UTC do dia 5 ainda é o dia 4 em São Paulo: comparar com o dia UTC aceitaria o dia seguinte
    monkeypatch.setattr(
        "app.schemas.consultation.agora", lambda: datetime(2026, 11, 5, 1, 0, tzinfo=timezone.utc)
    )
    paciente_id = criar_paciente(cliente_medico)

    amanha = importar(cliente_medico, paciente_id, data_documento="2026-11-05")
    hoje = importar(cliente_medico, paciente_id, data_documento="2026-11-04")

    assert amanha.status_code == 422
    erro = amanha.json()["detail"][0]
    assert erro["msg"] == "A data do documento não pode ser futura."
    assert "input" not in erro
    assert "2026-11-05" not in amanha.text
    assert hoje.status_code == 201

def test_data_muito_antiga_nao_vira_500(cliente_medico: TestClient) -> None:
    resposta = importar(cliente_medico, criar_paciente(cliente_medico), data_documento="0001-01-01")

    assert resposta.status_code in (201, 422)

def test_importado_nao_vai_ao_portal_do_paciente(cliente_medico: TestClient, cliente_paciente: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(paciente_id)
    importar(cliente_medico, paciente_id)

    resposta = cliente_paciente.get("/me/consultations")

    assert resposta.status_code == 200
    assert resposta.json() == []

def test_o_dto_do_portal_nao_tem_nenhum_campo_do_importado() -> None:
    assert not CAMPOS_DO_IMPORTADO & set(MeConsultationResponse.model_fields)

def test_outro_medico_le_o_laudo_importado_porque_o_prontuario_e_da_clinica(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    importado_id = importar(cliente_medico, paciente_id).json()["id"]

    resposta = cliente_outro_medico.get(f"/consultations/{importado_id}")

    assert resposta.status_code == 200
    assert resposta.json()["laudo"] == LAUDO

def test_as_rotas_de_consulta_devolvem_os_campos_novos(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    gravada = cliente_medico.post("/consultations/", json={"paciente_id": paciente_id}).json()
    importado = importar(cliente_medico, paciente_id).json()

    assert gravada["origem"] == "ia_local"
    assert all(gravada[campo] is None for campo in CAMPOS_DO_IMPORTADO - {"origem"})
    por_id = cliente_medico.get(f"/consultations/{importado['id']}").json()
    assert por_id["clinica_origem"] == "Clínica Externa"
    lista = cliente_medico.get("/consultations/").json()
    historico = cliente_medico.get(f"/patients/{paciente_id}/consultations").json()
    # o laudo de 2019 fica depois da consulta de hoje, nas duas listas
    assert [(item["id"], item["origem"]) for item in lista] == [
        (gravada["id"], "ia_local"),
        (importado["id"], "importado"),
    ]
    assert [item["id"] for item in historico] == [gravada["id"], importado["id"]]
