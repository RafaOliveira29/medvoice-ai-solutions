from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine

def count_rows(table: str) -> int:
    with engine.connect() as connection:
        return connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()

def create_patient(client: TestClient, name: str, email: str) -> int:
    response = client.post("/patients/", json={"name": name, "email": email})
    assert response.status_code == 201
    return response.json()["id"]

def test_lista_de_pacientes_responde(client: TestClient) -> None:
    response = client.get("/patients/")

    assert response.status_code == 200
    assert response.json() == []

def test_cadastro_minimo_so_com_nome_e_email(client: TestClient) -> None:
    patient_id = create_patient(client, "Paciente Minimo", "minimo@teste.com")

    patient = client.get(f"/patients/{patient_id}").json()

    assert patient["age"] is None
    assert patient["gender"] is None

def test_email_duplicado_sem_diferenciar_maiusculas_devolve_409(client: TestClient) -> None:
    create_patient(client, "Joao Um", "Joao@X.com")

    response = client.post("/patients/", json={"name": "Joao Dois", "email": "joao@x.com"})

    assert response.status_code == 409
    assert response.json()["detail"] == "Já existe um paciente com este e-mail."

def test_excluir_paciente_apaga_consultas_receitas_e_vinculos(client: TestClient) -> None:
    patient_id = create_patient(client, "Paciente Cascata", "cascata@teste.com")
    consultation_id = client.post("/consultations/", json={"paciente_id": patient_id}).json()["id"]
    prescription = client.post(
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

    response = client.delete(f"/patients/{patient_id}")

    assert response.status_code == 204
    tables = ("patients", "consultations", "prescriptions", "consultation_prescriptions")
    assert [count_rows(table) for table in tables] == [0, 0, 0, 0]
