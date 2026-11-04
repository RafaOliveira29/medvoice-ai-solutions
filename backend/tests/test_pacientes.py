from collections.abc import Callable
from datetime import date, time
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.models.consultation import Consultation
from app.models.enums import OrigemConsulta, StatusConsulta
from app.utils.datetime import combinar
from tests.conftest import vincular_conta_do_paciente

def count_rows(table: str) -> int:
    with engine.connect() as connection:
        return connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()

def create_patient(cliente_medico: TestClient, name: str, email: str) -> int:
    response = cliente_medico.post("/patients/", json={"name": name, "email": email})
    assert response.status_code == 201
    return response.json()["id"]

def test_historico_sai_do_mais_recente_ao_mais_antigo_com_o_documento_antigo_na_posicao_certa(
    cliente_medico: TestClient,
) -> None:
    patient_id = create_patient(cliente_medico, "Paciente Historico", "historico@teste.com")
    medico_id = cliente_medico.get("/auth/me").json()["id"]
    with SessionLocal() as db:
        consultas = [
            Consultation(paciente_id=patient_id, medico_id=medico_id, data=combinar(date(2024, 5, 10), time(9))),
            Consultation(paciente_id=patient_id, medico_id=medico_id, data=combinar(date(2024, 5, 10), time(9))),
            Consultation(
                paciente_id=patient_id,
                medico_id=medico_id,
                data=combinar(date(2019, 3, 15), time(12)),
                status=StatusConsulta.FINALIZADA,
                origem=OrigemConsulta.IMPORTADO,
                laudo="Laudo emitido por outra clínica.",
                titulo="Laudo cardiológico",
                clinica_origem="Clínica Externa",
                data_documento=date(2019, 3, 15),
            ),
            Consultation(paciente_id=patient_id, medico_id=medico_id, data=combinar(date(2026, 2, 20), time(9))),
        ]
        for consulta in consultas:
            db.add(consulta)
            db.flush()
        empate_antigo, empate_novo, importado, recente = [consulta.id for consulta in consultas]
        db.commit()

    historico = cliente_medico.get(f"/patients/{patient_id}/consultations")

    assert historico.status_code == 200
    assert [consulta["id"] for consulta in historico.json()] == [recente, empate_novo, empate_antigo, importado]

def test_perfil_nao_embute_o_historico_clinico_em_nenhum_papel(
    cliente_medico: TestClient, cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    patient_id = create_patient(cliente_medico, "Paciente Perfil", "perfil@teste.com")
    vincular_conta_do_paciente(patient_id)
    consultation_id = cliente_medico.post("/consultations/", json={"paciente_id": patient_id}).json()["id"]
    cliente_medico.put(f"/consultations/{consultation_id}", json={"laudo": "laudo-sigiloso"})

    # o paciente lê o próprio cadastro só pelo /me: a rota por id é da equipe
    perfis = [cliente.get(f"/patients/{patient_id}") for cliente in (cliente_medico, cliente_recepcionista)]
    perfis.append(cliente_paciente.get("/me/patient"))
    historico = cliente_medico.get(f"/patients/{patient_id}/consultations")

    assert [perfil.status_code for perfil in perfis] == [200, 200, 200]
    assert all("consultas" not in perfil.json() for perfil in perfis)
    assert all("laudo-sigiloso" not in perfil.text for perfil in perfis)
    assert historico.status_code == 200
    assert [consulta["laudo"] for consulta in historico.json()] == ["laudo-sigiloso"]

def test_lista_de_pacientes_responde(cliente_medico: TestClient) -> None:
    response = cliente_medico.get("/patients/")

    assert response.status_code == 200
    assert response.json() == []

def test_cadastro_minimo_so_com_nome_e_email(cliente_medico: TestClient) -> None:
    patient_id = create_patient(cliente_medico, "Paciente Minimo", "minimo@teste.com")

    patient = cliente_medico.get(f"/patients/{patient_id}").json()

    assert patient["age"] is None
    assert patient["gender"] is None

def test_email_duplicado_sem_diferenciar_maiusculas_devolve_409(cliente_medico: TestClient) -> None:
    create_patient(cliente_medico, "Joao Um", "Joao@X.com")

    response = cliente_medico.post("/patients/", json={"name": "Joao Dois", "email": "joao@x.com"})

    assert response.status_code == 409
    assert response.json()["detail"] == "Já existe um paciente com este e-mail."

HISTORICO = ("patients", "consultations", "prescriptions", "consultation_prescriptions")
CORPO_PACIENTE_COM_HISTORICO = {"detail": "Paciente com histórico clínico não pode ser excluído"}

def criar_receita(cliente: TestClient, patient_id: int) -> None:
    corpo = {"paciente_id": patient_id, "titulo": "Receita", "conteudo": "Uso oral"}
    resposta = cliente.post("/prescriptions/", json=corpo)
    assert resposta.status_code == 201

def criar_consulta(cliente: TestClient, patient_id: int) -> None:
    assert cliente.post("/consultations/", json={"paciente_id": patient_id}).status_code == 201

@pytest.mark.parametrize("registrar", [criar_consulta, criar_receita], ids=["com-consulta", "so-com-receita"])
def test_paciente_com_historico_de_outro_medico_nao_e_excluido(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, registrar: Callable[[TestClient, int], None]
) -> None:
    patient_id = create_patient(cliente_medico, "Paciente com Historico", "historico@teste.com")
    registrar(cliente_outro_medico, patient_id)
    antes = [count_rows(tabela) for tabela in HISTORICO]

    response = cliente_medico.delete(f"/patients/{patient_id}")

    assert response.status_code == 409
    assert response.json() == CORPO_PACIENTE_COM_HISTORICO
    assert [count_rows(tabela) for tabela in HISTORICO] == antes

def test_paciente_sem_historico_e_excluido_e_a_conta_ligada_continua(cliente_medico: TestClient) -> None:
    patient_id = create_patient(cliente_medico, "Paciente por Engano", "engano@teste.com")
    with engine.begin() as connection:
        conta = connection.execute(
            text("INSERT INTO users (name, email, role) VALUES ('Conta', :email, 'paciente') RETURNING id"),
            {"email": "engano@teste.com"},
        ).scalar_one()
        connection.execute(
            text("UPDATE patients SET user_id = :conta WHERE id = :id"), {"conta": conta, "id": patient_id}
        )

    response = cliente_medico.delete(f"/patients/{patient_id}")

    with engine.connect() as connection:
        conta_continua = connection.execute(
            text("SELECT count(*) FROM users WHERE id = :id"), {"id": conta}
        ).scalar_one()
    assert response.status_code == 204
    assert count_rows("patients") == 0
    assert conta_continua == 1
