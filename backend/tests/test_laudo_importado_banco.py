from datetime import date
from typing import Any
import pytest
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError
from app.database import SessionLocal, engine
from app.models.consultation import Consultation
from app.models.enums import OrigemConsulta

IMPORTADO_VALIDO = {
    "origem": "importado",
    "laudo": "Laudo emitido por outra clínica.",
    "titulo": "Laudo cardiológico",
    "clinica_origem": "Clínica Externa",
    "data_documento": date(2019, 3, 15),
}

def inserir(conexao: Connection, tabela: str, **colunas: object) -> int:
    nomes = ", ".join(colunas)
    parametros = ", ".join(f":{nome}" for nome in colunas)
    return conexao.execute(
        text(f"INSERT INTO {tabela} ({nomes}) VALUES ({parametros}) RETURNING id"), colunas
    ).scalar_one()

@pytest.fixture
def prontuario() -> dict[str, int]:
    with engine.begin() as conexao:
        medico_id = inserir(
            conexao, "users", name="Médica", email="medica@teste.com", role="medico", specialty="clinica_geral", crm="000060-SP"
        )
        paciente_id = inserir(conexao, "patients", name="Paciente")
    return {"medico_id": medico_id, "paciente_id": paciente_id}

def inserir_consulta(prontuario: dict[str, int], **colunas: Any) -> int:
    with engine.begin() as conexao:
        return inserir(conexao, "consultations", **prontuario, **colunas)

def origem_da_consulta(consulta_id: int) -> str:
    with engine.connect() as conexao:
        return conexao.execute(
            text("SELECT origem FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).scalar_one()

# é assim que o código anterior à coluna grava: sem conhecer a origem, e com áudio
def test_consulta_gravada_sem_informar_a_origem_nasce_ia_local_e_aceita_audio(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(prontuario, audio_path="audio.webm")
    assert origem_da_consulta(consulta_id) == "ia_local"

def test_laudo_importado_completo_e_aceito(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(prontuario, **IMPORTADO_VALIDO)
    assert origem_da_consulta(consulta_id) == "importado"

def test_medico_externo_e_opcional_no_importado(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(prontuario, **IMPORTADO_VALIDO, medico_externo="Dra. Externa")
    assert origem_da_consulta(consulta_id) == "importado"

def test_laudo_importado_com_audio_e_recusado(prontuario: dict[str, int]) -> None:
    with pytest.raises(IntegrityError, match="ck_consultations_importado"):
        inserir_consulta(prontuario, **IMPORTADO_VALIDO, audio_path="audio.webm")

@pytest.mark.parametrize("campo", ["laudo", "titulo", "clinica_origem", "data_documento"])
def test_laudo_importado_sem_campo_obrigatorio_e_recusado(prontuario: dict[str, int], campo: str) -> None:
    colunas = {chave: valor for chave, valor in IMPORTADO_VALIDO.items() if chave != campo}
    with pytest.raises(IntegrityError, match="ck_consultations_importado"):
        inserir_consulta(prontuario, **colunas)

def test_origem_fora_do_vocabulario_e_recusada(prontuario: dict[str, int]) -> None:
    with pytest.raises(IntegrityError, match="ck_consultations_origem"):
        inserir_consulta(prontuario, origem="externo")

def test_o_modelo_le_e_grava_as_colunas_do_laudo_importado(prontuario: dict[str, int]) -> None:
    with SessionLocal() as db:
        comum = Consultation(**prontuario)
        importado = Consultation(**prontuario, **{**IMPORTADO_VALIDO, "origem": OrigemConsulta.IMPORTADO})
        db.add_all([comum, importado])
        db.commit()
        db.refresh(comum)
        db.refresh(importado)
        assert comum.origem is OrigemConsulta.IA_LOCAL
        assert importado.origem is OrigemConsulta.IMPORTADO
        assert importado.data_documento == date(2019, 3, 15)
        assert importado.titulo == "Laudo cardiológico"
