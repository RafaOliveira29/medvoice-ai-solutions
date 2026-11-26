import re
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from app.exceptions import ForbiddenError
from app.main import app
from app.models.enums import Papel
from tests.conftest import vincular_conta_do_paciente

MEDICO = frozenset({Papel.MEDICO})
STAFF = frozenset({Papel.MEDICO, Papel.RECEPCIONISTA})
PACIENTE = frozenset({Papel.PACIENTE})
RECEPCAO = frozenset({Papel.RECEPCIONISTA})
ATENDIMENTO = frozenset({Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE})
ADMIN = frozenset({Papel.ADMINISTRADOR})
CADASTRO = frozenset({Papel.MEDICO, Papel.RECEPCIONISTA, Papel.ADMINISTRADOR})
EXCLUSAO_DE_FICHA = frozenset({Papel.MEDICO, Papel.ADMINISTRADOR})

# quem passa em cada rota de domínio pelo papel (o dono do registro é conferido depois, nos services);
# rota nova sem linha aqui faz o teste falhar, e o administrador fora de uma linha tem de receber 403 nela
MATRIZ = {
    ("POST", "/patients/"): CADASTRO,
    ("GET", "/patients/"): CADASTRO,
    ("GET", "/patients/busca"): CADASTRO,
    ("GET", "/patients/{patient_id}"): CADASTRO,
    ("GET", "/patients/{patient_id}/consultations"): MEDICO,
    ("POST", "/patients/{patient_id}/consultations/import"): MEDICO,
    ("GET", "/patients/{patient_id}/prescriptions"): MEDICO,
    ("GET", "/patients/{patient_id}/exam-requests"): MEDICO,
    ("POST", "/patients/{patient_id}/exam-results"): MEDICO,
    ("GET", "/patients/{patient_id}/exam-results"): MEDICO,
    ("POST", "/patients/{patient_id}/access-link"): STAFF,
    ("PUT", "/patients/{patient_id}"): CADASTRO,
    ("DELETE", "/patients/{patient_id}"): EXCLUSAO_DE_FICHA,
    ("POST", "/consultations/"): MEDICO,
    ("GET", "/consultations/"): MEDICO,
    ("GET", "/consultations/busca"): MEDICO,
    ("GET", "/consultations/{consultation_id}"): MEDICO,
    ("GET", "/consultations/{consultation_id}/prescriptions"): MEDICO,
    ("PUT", "/consultations/{consultation_id}"): MEDICO,
    ("POST", "/consultations/{consultation_id}/audio"): MEDICO,
    ("GET", "/consultations/{consultation_id}/audio"): MEDICO,
    ("GET", "/consultations/{consultation_id}/arquivo"): MEDICO,
    ("DELETE", "/consultations/{consultation_id}"): MEDICO,
    ("POST", "/prescriptions/"): MEDICO,
    ("GET", "/prescriptions/"): MEDICO,
    ("GET", "/prescriptions/{prescription_id}"): MEDICO,
    ("PUT", "/prescriptions/{prescription_id}"): MEDICO,
    ("DELETE", "/prescriptions/{prescription_id}"): MEDICO,
    ("POST", "/exam-requests"): MEDICO,
    ("GET", "/exam-requests/{exam_request_id}"): MEDICO,
    ("PUT", "/exam-requests/{exam_request_id}"): MEDICO,
    ("DELETE", "/exam-requests/{exam_request_id}"): MEDICO,
    ("GET", "/exam-results/busca"): MEDICO,
    ("GET", "/exam-results/{exam_result_id}"): MEDICO,
    ("GET", "/exam-results/{exam_result_id}/arquivo"): MEDICO,
    ("DELETE", "/exam-results/{exam_result_id}"): MEDICO,
    ("GET", "/me/patient"): PACIENTE,
    ("PUT", "/me/patient"): PACIENTE,
    ("GET", "/me/consultations"): PACIENTE,
    ("GET", "/me/exam-requests"): PACIENTE,
    ("GET", "/me/exam-results"): PACIENTE,
    ("POST", "/me/exam-results"): PACIENTE,
    ("GET", "/me/exam-results/{exam_result_id}/arquivo"): PACIENTE,
    ("DELETE", "/me/exam-results/{exam_result_id}"): PACIENTE,
    ("GET", "/me/appointments"): PACIENTE,
    ("POST", "/me/appointments"): PACIENTE,
    ("GET", "/appointments"): STAFF,
    ("GET", "/appointments/resumo"): STAFF,
    ("POST", "/appointments"): RECEPCAO,
    ("PATCH", "/appointments/{appointment_id}/status"): RECEPCAO,
    ("GET", "/appointments/{appointment_id}"): RECEPCAO,
    ("PATCH", "/appointments/{appointment_id}/horario"): RECEPCAO,
    ("PATCH", "/me/appointments/{appointment_id}/status"): PACIENTE,
    ("GET", "/doctors"): ATENDIMENTO,
    ("GET", "/doctors/{medico_id}/free-slots"): ATENDIMENTO,
    ("GET", "/admin/users"): ADMIN,
    ("GET", "/admin/users/{user_id}"): ADMIN,
    ("POST", "/admin/users"): ADMIN,
    ("PUT", "/admin/users/{user_id}"): ADMIN,
    ("POST", "/admin/users/{user_id}/inativar"): ADMIN,
    ("POST", "/admin/users/{user_id}/ativar"): ADMIN,
    ("DELETE", "/admin/users/{user_id}"): ADMIN,
    ("POST", "/admin/users/{user_id}/link-de-senha"): ADMIN,
    ("GET", "/admin/users/{user_id}/horarios"): ADMIN,
    ("PUT", "/admin/users/{user_id}/horarios"): ADMIN,
    ("GET", "/admin/painel"): ADMIN,
    ("GET", "/admin/especialidades"): ADMIN,
    ("POST", "/admin/especialidades"): ADMIN,
    ("PUT", "/admin/especialidades/{code}"): ADMIN,
    ("POST", "/admin/especialidades/{code}/inativar"): ADMIN,
    ("POST", "/admin/especialidades/{code}/ativar"): ADMIN,
    ("DELETE", "/admin/especialidades/{code}"): ADMIN,
    ("GET", "/perfil"): STAFF,
    ("PUT", "/perfil"): STAFF,
}

PREFIXOS_DE_DOMINIO = (
    "/patients", "/consultations", "/prescriptions", "/exam-requests", "/exam-results", "/me", "/appointments",
    "/doctors", "/admin", "/perfil",
)
ID_INEXISTENTE = "999999"
CORPO_403 = {"detail": str(ForbiddenError())}

def caminho_concreto(path: str) -> str:
    return re.sub(r"\{[^}]+\}", ID_INEXISTENTE, path)

def test_toda_rota_de_dominio_tem_linha_na_matriz() -> None:
    rotas = {
        (metodo, rota.path)
        for rota in app.routes
        if isinstance(rota, APIRoute) and rota.path.startswith(PREFIXOS_DE_DOMINIO)
        for metodo in rota.methods
    }

    assert rotas == set(MATRIZ)

def test_cada_papel_so_passa_nas_rotas_da_sua_linha(
    cliente_medico: TestClient,
    cliente_recepcionista: TestClient,
    cliente_paciente: TestClient,
    cliente_admin: TestClient,
) -> None:
    # o paciente sem prontuário recebe 403 até no /me: a conta da matriz precisa de uma ficha para passar
    ficha = cliente_recepcionista.post("/patients/", json={"name": "Paciente da Matriz"}).json()["id"]
    vincular_conta_do_paciente(ficha)
    clientes = {
        Papel.MEDICO: cliente_medico,
        Papel.RECEPCIONISTA: cliente_recepcionista,
        Papel.PACIENTE: cliente_paciente,
        Papel.ADMINISTRADOR: cliente_admin,
    }
    assert set(clientes) == set(Papel)

    barrado_onde_devia_passar = []
    passou_onde_devia_ser_barrado = []
    for (metodo, path), liberados in MATRIZ.items():
        for papel, cliente in clientes.items():
            resposta = cliente.request(metodo, caminho_concreto(path))
            if papel in liberados and resposta.status_code in (401, 403):
                barrado_onde_devia_passar.append((metodo, path, papel.value, resposta.status_code))
            if papel not in liberados and (resposta.status_code != 403 or resposta.json() != CORPO_403):
                passou_onde_devia_ser_barrado.append((metodo, path, papel.value, resposta.status_code))

    assert barrado_onde_devia_passar == []
    assert passou_onde_devia_ser_barrado == []

def test_recepcionista_recebe_403_no_historico_clinico_e_o_medico_le(
    cliente_medico: TestClient, cliente_recepcionista: TestClient
) -> None:
    paciente = cliente_recepcionista.post("/patients/", json={"name": "Paciente Demo", "email": "demo@teste.com"})
    caminho = f"/patients/{paciente.json()['id']}/consultations"

    resposta_da_recepcionista = cliente_recepcionista.get(caminho)
    resposta_do_medico = cliente_medico.get(caminho)

    assert paciente.status_code == 201
    assert resposta_da_recepcionista.status_code == 403
    assert resposta_da_recepcionista.json() == CORPO_403
    assert resposta_do_medico.status_code == 200
    assert resposta_do_medico.json() == []
