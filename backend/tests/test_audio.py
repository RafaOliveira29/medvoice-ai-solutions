import re
from collections.abc import Iterator
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from app.routers import consultation as consultation_router

BLOB_SINTETICO = b"nao-e-audio"
CORPO_CONSULTA_NAO_ENCONTRADA = {"detail": "Consulta não encontrada"}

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

def vincular_conta_do_paciente(patient_id: int) -> None:
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE patients SET user_id = (SELECT id FROM users WHERE role = 'paciente') WHERE id = :id"),
            {"id": patient_id},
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

def test_paciente_dono_ouve_o_proprio_audio(
    cliente_medico: TestClient, cliente_paciente: TestClient, audios: Path
) -> None:
    patient_id = criar_paciente(cliente_medico, "dono@teste.com")
    consultation_id, _ = consulta_com_audio(cliente_medico, patient_id)
    vincular_conta_do_paciente(patient_id)

    resposta = cliente_paciente.get(f"/consultations/{consultation_id}/audio")

    assert resposta.status_code == 200
    assert resposta.content == BLOB_SINTETICO

@pytest.mark.parametrize("vinculado_a_outro_prontuario", [False, True], ids=["sem-prontuario", "outro-prontuario"])
def test_paciente_que_nao_e_o_dono_recebe_o_mesmo_404_da_consulta_inexistente(
    cliente_medico: TestClient, cliente_paciente: TestClient, audios: Path, vinculado_a_outro_prontuario: bool
) -> None:
    consultation_id, _ = consulta_com_audio(cliente_medico, criar_paciente(cliente_medico, "dono@teste.com"))
    if vinculado_a_outro_prontuario:
        vincular_conta_do_paciente(criar_paciente(cliente_medico, "outro@teste.com"))

    resposta = cliente_paciente.get(f"/consultations/{consultation_id}/audio")
    inexistente = cliente_paciente.get("/consultations/999999/audio")

    assert resposta.status_code == 404
    assert resposta.json() == CORPO_CONSULTA_NAO_ENCONTRADA
    assert inexistente.json() == CORPO_CONSULTA_NAO_ENCONTRADA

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

def test_excluir_o_paciente_apaga_os_arquivos_de_todas_as_consultas(cliente_medico: TestClient, audios: Path) -> None:
    patient_id = criar_paciente(cliente_medico, "a@teste.com")
    gravacoes = [consulta_com_audio(cliente_medico, patient_id)[1] for _ in range(2)]
    antes = sorted(arquivo.name for arquivo in audios.iterdir())

    resposta = cliente_medico.delete(f"/patients/{patient_id}")

    assert antes == sorted(gravacoes)
    assert resposta.status_code == 204
    assert list(audios.iterdir()) == []

@pytest.mark.parametrize("rota", ["consulta", "paciente"])
def test_arquivo_que_ja_sumiu_nao_impede_a_exclusao(cliente_medico: TestClient, audios: Path, rota: str) -> None:
    patient_id = criar_paciente(cliente_medico, "a@teste.com")
    consultation_id, audio_path = consulta_com_audio(cliente_medico, patient_id)
    (audios / audio_path).unlink()

    caminho = f"/consultations/{consultation_id}" if rota == "consulta" else f"/patients/{patient_id}"
    resposta = cliente_medico.delete(caminho)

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
