import re
from collections.abc import Iterator
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import text
from app.config import Settings, settings
from app.database import engine
from app.exceptions import ForbiddenError
from app.routers import consultation as consultation_router
from tests.conftest import vincular_conta_do_paciente

BLOB_SINTETICO = b"nao-e-audio"
CORPO_403 = {"detail": str(ForbiddenError())}

@pytest.fixture
def audios(pasta_de_audios: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    monkeypatch.setattr(consultation_router, "process_consultation_in_background", lambda consultation_id: None)
    yield pasta_de_audios

def criar_paciente(cliente_medico: TestClient, email: str) -> int:
    return cliente_medico.post("/patients/", json={"name": "Paciente Audio", "email": email}).json()["id"]

def consulta_com_audio(cliente_medico: TestClient, patient_id: int) -> tuple[int, str]:
    consultation_id = cliente_medico.post("/consultations/", json={"paciente_id": patient_id}).json()["id"]
    upload = cliente_medico.post(
        f"/consultations/{consultation_id}/audio", files={"file": ("gravacao.webm", BLOB_SINTETICO, "audio/webm")}
    )
    return consultation_id, upload.json()["audio_path"]

def gravar_audio_path(consultation_id: int, audio_path: str) -> None:
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE consultations SET audio_path = :audio_path WHERE id = :id"),
            {"audio_path": audio_path, "id": consultation_id},
        )

def test_endereco_publico_de_audio_nao_existe_mais(client: TestClient, audios: Path) -> None:
    assert client.get("/audios/qualquer.webm").status_code == 404

def test_rota_de_audio_sem_token_devolve_401(client: TestClient, audios: Path) -> None:
    assert client.get("/consultations/1/audio").status_code == 401

def test_medico_recebe_o_arquivo_sem_cache(cliente_medico: TestClient, audios: Path) -> None:
    consultation_id, _ = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "a@teste.com"))

    resposta = cliente_medico.get(f"/consultations/{consultation_id}/audio")

    assert resposta.status_code == 200
    assert resposta.content == BLOB_SINTETICO
    assert resposta.headers["content-type"] == "audio/webm"
    assert resposta.headers["cache-control"] == "no-store"

# a gravação é a conversa literal da sala, como a transcrição: o paciente não a ouve, nem a do próprio prontuário
@pytest.mark.parametrize("do_proprio_prontuario", [True, False], ids=["proprio", "alheio"])
def test_paciente_nao_ouve_o_audio_nem_o_do_proprio_prontuario(
    cliente_medico: TestClient, cliente_paciente: TestClient, audios: Path, do_proprio_prontuario: bool
) -> None:
    patient_id = criar_paciente(cliente_medico, "dono@teste.com")
    consultation_id, _ = consulta_com_audio(cliente_medico, patient_id)
    vincular_conta_do_paciente(patient_id if do_proprio_prontuario else criar_paciente(cliente_medico, "outro@teste.com"))

    resposta = cliente_paciente.get(f"/consultations/{consultation_id}/audio")

    assert resposta.status_code == 403
    assert resposta.json() == CORPO_403

def test_audio_path_que_aponta_para_fora_da_pasta_devolve_404(
    cliente_medico: TestClient, audios: Path
) -> None:
    fora = audios.parent / "fora"
    fora.mkdir()
    (fora / "segredo.webm").write_bytes(BLOB_SINTETICO)
    consultation_id, _ = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "a@teste.com"))

    respostas = []
    for audio_path in ("../fora/segredo.webm", str(fora / "segredo.webm")):
        gravar_audio_path(consultation_id, audio_path)
        respostas.append(cliente_medico.get(f"/consultations/{consultation_id}/audio"))

    assert [resposta.status_code for resposta in respostas] == [404, 404]
    assert all(BLOB_SINTETICO not in resposta.content for resposta in respostas)

def test_audio_gravado_no_formato_antigo_continua_servido(cliente_medico: TestClient, audios: Path) -> None:
    consultation_id, _ = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "a@teste.com"))
    (audios / "consultation_19_20260608_185843.webm").write_bytes(b"gravacao-antiga")
    gravar_audio_path(consultation_id, "uploads/audios/consultation_19_20260608_185843.webm")

    resposta = cliente_medico.get(f"/consultations/{consultation_id}/audio")

    assert resposta.status_code == 200
    assert resposta.content == b"gravacao-antiga"

def test_audio_novo_tem_nome_uuid_e_sem_caminho_do_servidor(cliente_medico: TestClient, audios: Path) -> None:
    _, audio_path = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "a@teste.com"))

    assert re.fullmatch(r"[0-9a-f]{32}\.webm", audio_path)
    assert (audios / audio_path).read_bytes() == BLOB_SINTETICO

def test_excluir_a_consulta_apaga_o_arquivo(cliente_medico: TestClient, audios: Path) -> None:
    consultation_id, audio_path = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "a@teste.com"))
    antes = (audios / audio_path).exists()

    resposta = cliente_medico.delete(f"/consultations/{consultation_id}")

    assert antes
    assert resposta.status_code == 204
    assert not (audios / audio_path).exists()

def test_paciente_com_consultas_gravadas_nao_e_excluido_e_os_arquivos_ficam(
    cliente_medico: TestClient, audios: Path
) -> None:
    patient_id = criar_paciente(cliente_medico, "a@teste.com")
    gravacoes = sorted(consulta_com_audio(cliente_medico, patient_id)[1] for _ in range(2))

    resposta = cliente_medico.delete(f"/patients/{patient_id}")

    assert resposta.status_code == 409
    assert sorted(arquivo.name for arquivo in audios.iterdir()) == gravacoes

def test_arquivo_que_ja_sumiu_nao_impede_a_exclusao_da_consulta(cliente_medico: TestClient, audios: Path) -> None:
    consultation_id, audio_path = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "a@teste.com"))
    (audios / audio_path).unlink()

    resposta = cliente_medico.delete(f"/consultations/{consultation_id}")

    assert resposta.status_code == 204

def test_exclusao_nunca_apaga_arquivo_fora_da_pasta(cliente_medico: TestClient, audios: Path) -> None:
    fora = audios.parent / "fora"
    fora.mkdir()
    segredo = fora / "segredo.webm"
    segredo.write_bytes(BLOB_SINTETICO)
    consultation_id, _ = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "a@teste.com"))
    gravar_audio_path(consultation_id, str(segredo))

    resposta = cliente_medico.delete(f"/consultations/{consultation_id}")

    assert resposta.status_code == 204
    assert segredo.read_bytes() == BLOB_SINTETICO

LIMITE_DO_TESTE = 1024 * 1024

@pytest.fixture
def limite_reduzido(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "MAX_UPLOAD_BYTES", LIMITE_DO_TESTE)

def enviar(cliente: TestClient, consultation_id: int, tamanho: int) -> Response:
    return cliente.post(
        f"/consultations/{consultation_id}/audio",
        files={"file": ("gravacao.webm", b"a" * tamanho, "audio/webm")},
    )

def consulta_sem_audio(cliente_medico: TestClient) -> int:
    paciente_id = criar_paciente(cliente_medico, "limite@teste.com")
    return cliente_medico.post("/consultations/", json={"paciente_id": paciente_id}).json()["id"]

def test_o_limite_padrao_do_audio_e_de_100_mb() -> None:
    assert Settings.model_fields["MAX_UPLOAD_BYTES"].default == 100 * 1024 * 1024

def test_audio_exatamente_no_limite_e_gravado(
    cliente_medico: TestClient, audios: Path, limite_reduzido: None
) -> None:
    consultation_id = consulta_sem_audio(cliente_medico)

    resposta = enviar(cliente_medico, consultation_id, LIMITE_DO_TESTE)

    assert resposta.status_code == 200
    assert (audios / resposta.json()["audio_path"]).stat().st_size == LIMITE_DO_TESTE

def test_audio_um_byte_acima_do_limite_devolve_413_antes_de_gravar(
    cliente_medico: TestClient, audios: Path, limite_reduzido: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    tarefas: list[int] = []
    monkeypatch.setattr(consultation_router, "process_consultation_in_background", tarefas.append)
    consultation_id = consulta_sem_audio(cliente_medico)

    resposta = enviar(cliente_medico, consultation_id, LIMITE_DO_TESTE + 1)

    assert resposta.status_code == 413
    assert resposta.json()["detail"] == "O áudio passa do limite de 1 MB e não foi gravado."
    assert not audios.exists() or list(audios.iterdir()) == []
    assert tarefas == []
    lida = cliente_medico.get(f"/consultations/{consultation_id}").json()
    assert (lida["audio_path"], lida["status"]) == (None, "pendente")

def test_outro_medico_recebe_404_antes_do_413(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, audios: Path, limite_reduzido: None
) -> None:
    consultation_id = consulta_sem_audio(cliente_medico)

    resposta = enviar(cliente_outro_medico, consultation_id, LIMITE_DO_TESTE + 1)

    assert resposta.status_code == 404
