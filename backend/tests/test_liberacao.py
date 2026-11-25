import secrets
from datetime import datetime
from typing import Optional, Union
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.models.enums import Papel, StatusConsulta
from app.models.user import User
from app.repositories.user import UserRepository
from app.schemas.auth import CurrentUser
from app.schemas.consultation import ConsultationInternalUpdate, ConsultationUpdate
from app.services.consultation import ConsultationService

def criar_medico() -> CurrentUser:
    with SessionLocal() as db:
        medico = UserRepository(db).create(
            User(
                name="Médica da Liberação",
                email=f"{secrets.token_hex(6)}@teste.com",
                role=Papel.MEDICO,
                crm=f"{secrets.randbelow(10**6):06d}-SP",
                specialty="clinica_geral",
            )
        )
        return CurrentUser.model_validate(medico)

def criar_consulta(medico_id: int, status: StatusConsulta = StatusConsulta.FINALIZADA) -> int:
    with engine.begin() as connection:
        paciente_id = connection.execute(text("INSERT INTO patients (name) VALUES ('Paciente') RETURNING id")).scalar_one()
        return connection.execute(
            text(
                "INSERT INTO consultations (paciente_id, medico_id, status, laudo) "
                "VALUES (:paciente_id, :medico_id, :status, 'Rascunho da IA') RETURNING id"
            ),
            {"paciente_id": paciente_id, "medico_id": medico_id, "status": status.value},
        ).scalar_one()

def salvar(consulta_id: int, medico: CurrentUser, dados: Union[ConsultationUpdate, ConsultationInternalUpdate]) -> None:
    with SessionLocal() as db:
        ConsultationService(db).update_consultation(consulta_id, dados, medico)

def liberado_em(consulta_id: int) -> Optional[datetime]:
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT liberado_em FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).scalar_one()

def test_a_primeira_gravacao_do_medico_libera_e_a_segunda_nao_muda_a_data() -> None:
    medico = criar_medico()
    consulta = criar_consulta(medico.id)

    salvar(consulta, medico, ConsultationUpdate(laudo="Laudo revisado"))
    primeira = liberado_em(consulta)
    salvar(consulta, medico, ConsultationUpdate(laudo="Laudo revisado de novo"))

    assert primeira is not None
    assert liberado_em(consulta) == primeira

def test_o_laudo_escrito_a_mao_depois_da_falha_da_ia_tambem_libera() -> None:
    medico = criar_medico()
    consulta = criar_consulta(medico.id, StatusConsulta.ERRO_PROCESSAMENTO)

    salvar(consulta, medico, ConsultationUpdate(laudo="Laudo escrito pelo médico"))

    assert liberado_em(consulta) is not None

@pytest.mark.parametrize("status", [StatusConsulta.PENDENTE, StatusConsulta.PROCESSANDO])
def test_salvar_antes_do_fim_do_processamento_nao_libera(status: StatusConsulta) -> None:
    medico = criar_medico()
    consulta = criar_consulta(medico.id, status)
    with engine.begin() as connection:
        connection.execute(text("UPDATE consultations SET audio_path = 'na-fila.webm' WHERE id = :id"), {"id": consulta})

    salvar(consulta, medico, ConsultationUpdate(laudo="Laudo antes da IA terminar"))

    assert liberado_em(consulta) is None

@pytest.mark.parametrize("laudo", ["", "   "])
def test_laudo_vazio_nao_libera(laudo: str) -> None:
    medico = criar_medico()
    consulta = criar_consulta(medico.id)

    salvar(consulta, medico, ConsultationUpdate(laudo=laudo))

    assert liberado_em(consulta) is None

def test_vincular_so_receitas_nao_libera() -> None:
    medico = criar_medico()
    consulta = criar_consulta(medico.id)

    salvar(consulta, medico, ConsultationUpdate(prescription_ids=[]))

    assert liberado_em(consulta) is None

def test_o_processamento_da_ia_nunca_libera() -> None:
    medico = criar_medico()
    consulta = criar_consulta(medico.id, StatusConsulta.PROCESSANDO)

    with SessionLocal() as db:
        ConsultationService(db).atualizar_processamento(
            consulta, ConsultationInternalUpdate(laudo="Laudo da IA", status=StatusConsulta.FINALIZADA)
        )

    assert liberado_em(consulta) is None

def test_um_audio_novo_tira_a_consulta_do_paciente_ate_o_medico_salvar_de_novo() -> None:
    medico = criar_medico()
    consulta = criar_consulta(medico.id)
    salvar(consulta, medico, ConsultationUpdate(laudo="Laudo revisado"))

    salvar(consulta, medico, ConsultationInternalUpdate(audio_path="novo.webm", status=StatusConsulta.PROCESSANDO))

    assert liberado_em(consulta) is None

def test_a_resposta_do_put_mostra_ao_medico_quando_o_laudo_foi_liberado(cliente_medico: TestClient) -> None:
    medico_id = cliente_medico.get("/auth/me").json()["id"]
    consulta = criar_consulta(medico_id)

    resposta = cliente_medico.put(f"/consultations/{consulta}", json={"laudo": "Laudo revisado"})

    assert resposta.status_code == 200
    assert resposta.json()["liberado_em"] is not None
