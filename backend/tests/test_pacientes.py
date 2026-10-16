from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from tests.conftest import vincular_conta_do_paciente

def count_rows(table: str) -> int:
    with engine.connect() as connection:
        return connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()

def create_patient(cliente_medico: TestClient, name: str, email: str) -> int:
    response = cliente_medico.post("/patients/", json={"name": name, "email": email})
    assert response.status_code == 201
    return response.json()["id"]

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

def test_excluir_paciente_apaga_consultas_receitas_e_vinculos(cliente_medico: TestClient) -> None:
    patient_id = create_patient(cliente_medico, "Paciente Cascata", "cascata@teste.com")
    consultation_id = cliente_medico.post("/consultations/", json={"paciente_id": patient_id}).json()["id"]
    prescription = cliente_medico.post(
        "/prescriptions/",
        json={
            "paciente_id": patient_id,
            "titulo": "Receita",
            "conteudo": "Dipirona 500 mg",
            "consultation_ids": [consultation_id],
        },
    )
    assert prescription.status_code == 201
    assert count_rows("consultation_prescriptions") == 1

    response = cliente_medico.delete(f"/patients/{patient_id}")

    assert response.status_code == 204
    tables = ("patients", "consultations", "prescriptions", "consultation_prescriptions")
    assert [count_rows(table) for table in tables] == [0, 0, 0, 0]
