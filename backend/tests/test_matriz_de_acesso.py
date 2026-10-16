import re
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from app.exceptions import ForbiddenError
from app.main import app
from app.models.enums import Papel

MEDICO = frozenset({Papel.MEDICO})
STAFF = frozenset({Papel.MEDICO, Papel.RECEPCIONISTA})
CLINICO = frozenset({Papel.MEDICO, Papel.PACIENTE})
LOGADO = frozenset(Papel)

# quem passa em cada rota de domínio pelo papel (o dono do registro é conferido depois, nos services);
# rota nova sem linha aqui faz o teste falhar
MATRIZ = {
    ("POST", "/patients/"): STAFF,
    ("GET", "/patients/"): STAFF,
    ("GET", "/patients/{patient_id}"): LOGADO,
    ("GET", "/patients/{patient_id}/consultations"): CLINICO,
    ("GET", "/patients/{patient_id}/prescriptions"): CLINICO,
    ("POST", "/patients/{patient_id}/access-link"): STAFF,
    ("PUT", "/patients/{patient_id}"): STAFF,
    ("DELETE", "/patients/{patient_id}"): MEDICO,
    ("POST", "/consultations/"): MEDICO,
    ("GET", "/consultations/"): MEDICO,
    ("GET", "/consultations/{consultation_id}"): MEDICO,
    ("GET", "/consultations/{consultation_id}/prescriptions"): MEDICO,
    ("PUT", "/consultations/{consultation_id}"): MEDICO,
    ("POST", "/consultations/{consultation_id}/audio"): MEDICO,
    ("GET", "/consultations/{consultation_id}/audio"): CLINICO,
    ("DELETE", "/consultations/{consultation_id}"): MEDICO,
    ("POST", "/prescriptions/"): MEDICO,
    ("GET", "/prescriptions/"): MEDICO,
    ("GET", "/prescriptions/{prescription_id}"): MEDICO,
    ("PUT", "/prescriptions/{prescription_id}"): MEDICO,
    ("DELETE", "/prescriptions/{prescription_id}"): MEDICO,
}

PREFIXOS_DE_DOMINIO = ("/patients", "/consultations", "/prescriptions")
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
    cliente_medico: TestClient, cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    clientes = {
        Papel.MEDICO: cliente_medico,
        Papel.RECEPCIONISTA: cliente_recepcionista,
        Papel.PACIENTE: cliente_paciente,
    }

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
