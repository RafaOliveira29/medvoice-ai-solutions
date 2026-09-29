import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from app.database import engine

def create_consultation(cliente_medico: TestClient) -> int:
    patient = cliente_medico.post("/patients/", json={"name": "Paciente Consulta", "email": "consulta@teste.com"})
    return cliente_medico.post("/consultations/", json={"paciente_id": patient.json()["id"]}).json()["id"]

def test_status_fora_do_vocabulario_devolve_422(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    response = cliente_medico.put(f"/consultations/{consultation_id}", json={"status": "banana"})

    assert response.status_code == 422

def test_status_e_gravado_pelo_valor_do_enum(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    response = cliente_medico.put(f"/consultations/{consultation_id}", json={"status": "finalizada"})

    assert response.status_code == 200
    with engine.connect() as connection:
        stored = connection.execute(
            text("SELECT status FROM consultations WHERE id = :id"), {"id": consultation_id}
        ).scalar_one()
    assert stored == "finalizada"

def test_banco_recusa_status_concluida(cliente_medico: TestClient) -> None:
    consultation_id = create_consultation(cliente_medico)

    with pytest.raises(IntegrityError, match="ck_consultations_status"):
        with engine.begin() as connection:
            connection.execute(
                text("UPDATE consultations SET status = 'concluída' WHERE id = :id"), {"id": consultation_id}
            )
