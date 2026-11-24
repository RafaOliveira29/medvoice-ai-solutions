from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from app.main import app
from app.services.policies import MENSAGEM_SEM_PRONTUARIO
from tests.conftest import vincular_conta_do_paciente

TRANSCRICAO_DA_SALA = "conversa literal da sala de consulta"
CHAVES_DA_CONSULTA = {"id", "data", "liberado_em", "titulo", "laudo", "medico_nome"}
CHAVES_DO_PEDIDO = {"id", "medico_nome", "medico_crm", "data", "indicacao_clinica", "exames"}
CORPO_SEM_PRONTUARIO = {"detail": MENSAGEM_SEM_PRONTUARIO}

def criar_paciente(cliente_medico: TestClient, email: str, telefone: str = "(19) 3333-0000") -> int:
    resposta = cliente_medico.post("/patients/", json={"name": "Paciente do Portal", "email": email, "phone": telefone})
    return resposta.json()["id"]

def consulta_processada(cliente_medico: TestClient, patient_id: int, data: str = "2026-10-01T10:00:00Z") -> int:
    consulta_id = cliente_medico.post("/consultations/", json={"paciente_id": patient_id}).json()["id"]
    with engine.begin() as connection:
        connection.execute(
            text(
                "UPDATE consultations SET status = 'finalizada', transcricao = :transcricao, "
                "laudo = 'Rascunho da IA', data = :data WHERE id = :id"
            ),
            {"transcricao": TRANSCRICAO_DA_SALA, "data": data, "id": consulta_id},
        )
    return consulta_id

def liberar(cliente_medico: TestClient, consulta_id: int, laudo: str = "Laudo revisado pelo médico") -> None:
    assert cliente_medico.put(f"/consultations/{consulta_id}", json={"laudo": laudo}).status_code == 200

def test_o_paciente_ve_so_as_proprias_consultas_liberadas_e_sem_transcricao(
    cliente_medico: TestClient, cliente_paciente: TestClient
) -> None:
    proprio = criar_paciente(cliente_medico, "proprio@teste.com")
    alheio = criar_paciente(cliente_medico, "alheio@teste.com")
    vincular_conta_do_paciente(proprio)
    liberada = consulta_processada(cliente_medico, proprio)
    liberar(cliente_medico, liberada)
    consulta_processada(cliente_medico, proprio)
    liberar(cliente_medico, consulta_processada(cliente_medico, alheio))

    resposta = cliente_paciente.get("/me/consultations")

    assert resposta.status_code == 200
    [consulta] = resposta.json()
    assert set(consulta) == CHAVES_DA_CONSULTA
    assert (consulta["id"], consulta["titulo"], consulta["laudo"], consulta["medico_nome"]) == (
        liberada, "Laudo Médico Gerado por IA", "Laudo revisado pelo médico", "Conta medico da suíte"
    )
    assert TRANSCRICAO_DA_SALA not in resposta.text

def test_a_consulta_so_aparece_depois_que_o_medico_salva_o_laudo(
    cliente_medico: TestClient, cliente_paciente: TestClient
) -> None:
    proprio = criar_paciente(cliente_medico, "proprio@teste.com")
    vincular_conta_do_paciente(proprio)
    consulta = consulta_processada(cliente_medico, proprio)

    antes = cliente_paciente.get("/me/consultations").json()
    liberar(cliente_medico, consulta)
    depois = cliente_paciente.get("/me/consultations").json()

    assert antes == []
    assert [item["id"] for item in depois] == [consulta]

def test_as_consultas_vem_da_mais_recente_para_a_mais_antiga(
    cliente_medico: TestClient, cliente_paciente: TestClient
) -> None:
    proprio = criar_paciente(cliente_medico, "proprio@teste.com")
    vincular_conta_do_paciente(proprio)
    antiga = consulta_processada(cliente_medico, proprio, data="2026-09-01T10:00:00Z")
    recente = consulta_processada(cliente_medico, proprio, data="2026-10-10T10:00:00Z")
    liberar(cliente_medico, antiga)
    liberar(cliente_medico, recente)

    resposta = cliente_paciente.get("/me/consultations")

    assert [item["id"] for item in resposta.json()] == [recente, antiga]

# as rotas do portal com id são a de cancelar o próprio agendamento e as de baixar e excluir o próprio resultado de exame:
# o service confere a posse antes de tudo
ROTAS_DO_PORTAL_COM_ID = {
    ("PATCH", "/me/appointments/{appointment_id}/status"),
    ("GET", "/me/exam-results/{exam_result_id}/arquivo"),
    ("DELETE", "/me/exam-results/{exam_result_id}"),
}

def test_as_listas_do_portal_nao_recebem_id_e_so_as_acoes_e_o_download_recebem() -> None:
    rotas_do_portal = {
        (metodo, rota.path)
        for rota in app.routes
        if isinstance(rota, APIRoute) and rota.path.startswith("/me")
        for metodo in rota.methods
    }
    leituras = {caminho for metodo, caminho in rotas_do_portal if metodo == "GET" and "{" not in caminho}

    assert leituras == {"/me/patient", "/me/consultations", "/me/exam-requests", "/me/exam-results", "/me/appointments"}
    assert {(metodo, caminho) for metodo, caminho in rotas_do_portal if "{" in caminho} == ROTAS_DO_PORTAL_COM_ID

def test_conta_de_paciente_sem_prontuario_recebe_403_e_nunca_lista_vazia(cliente_paciente: TestClient) -> None:
    respostas = [
        cliente_paciente.get("/me/patient"),
        cliente_paciente.put("/me/patient", json={"phone": "(19) 99999-0000"}),
        cliente_paciente.get("/me/consultations"),
        cliente_paciente.get("/me/exam-requests"),
    ]

    assert [resposta.status_code for resposta in respostas] == [403, 403, 403, 403]
    assert all(resposta.json() == CORPO_SEM_PRONTUARIO for resposta in respostas)

def test_o_paciente_le_o_proprio_cadastro(cliente_medico: TestClient, cliente_paciente: TestClient) -> None:
    proprio = criar_paciente(cliente_medico, "proprio@teste.com")
    vincular_conta_do_paciente(proprio)

    resposta = cliente_paciente.get("/me/patient")

    assert resposta.status_code == 200
    assert resposta.json() == {
        "name": "Paciente do Portal",
        "email": "proprio@teste.com",
        "age": None,
        "gender": None,
        "phone": "(19) 3333-0000",
        "observations": None,
    }

def test_o_paciente_altera_so_o_que_lhe_cabe_e_nunca_o_nome_nem_o_email(
    cliente_medico: TestClient, cliente_paciente: TestClient
) -> None:
    proprio = criar_paciente(cliente_medico, "proprio@teste.com")
    vincular_conta_do_paciente(proprio)

    resposta = cliente_paciente.put(
        "/me/patient", json={"age": 41, "name": "Outro Nome", "email": "outro@teste.com"}
    )

    assert resposta.status_code == 200
    assert (resposta.json()["name"], resposta.json()["email"]) == ("Paciente do Portal", "proprio@teste.com")
    assert (resposta.json()["age"], resposta.json()["phone"]) == (41, "(19) 3333-0000")
    gravado = cliente_medico.get(f"/patients/{proprio}").json()
    assert (gravado["name"], gravado["email"], gravado["age"]) == ("Paciente do Portal", "proprio@teste.com", 41)

def criar_pedido(cliente: TestClient, patient_id: int, **campos: object) -> dict[str, object]:
    corpo = {"paciente_id": patient_id, "exames": [{"descricao": "Hemograma completo"}]} | campos
    resposta = cliente.post("/exam-requests", json=corpo)
    assert resposta.status_code == 201
    return resposta.json()

def test_o_paciente_ve_os_proprios_pedidos_de_exame_sem_liberacao_e_do_mais_recente(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, cliente_paciente: TestClient
) -> None:
    proprio = criar_paciente(cliente_medico, "proprio@teste.com")
    alheio = criar_paciente(cliente_medico, "alheio@teste.com")
    vincular_conta_do_paciente(proprio)
    consulta_sem_laudo_liberado = consulta_processada(cliente_medico, proprio)
    primeiro = criar_pedido(
        cliente_medico, proprio, consultation_id=consulta_sem_laudo_liberado, indicacao_clinica="Cansaço há 3 meses"
    )
    segundo = criar_pedido(cliente_outro_medico, proprio, exames=[{"descricao": "TSH"}, {"descricao": "T4 livre"}])
    criar_pedido(cliente_medico, alheio)

    resposta = cliente_paciente.get("/me/exam-requests")

    assert resposta.status_code == 200
    pedidos = resposta.json()
    assert [pedido["id"] for pedido in pedidos] == [segundo["id"], primeiro["id"]]
    assert all(set(pedido) == CHAVES_DO_PEDIDO for pedido in pedidos)
    assert [exame["descricao"] for exame in pedidos[0]["exames"]] == ["TSH", "T4 livre"]
    assert (pedidos[0]["medico_crm"], pedidos[1]["medico_crm"]) == ("000003-SP", "000001-SP")
    assert pedidos[1]["indicacao_clinica"] == "Cansaço há 3 meses"
    assert cliente_paciente.get("/me/consultations").json() == []

def test_o_paciente_sem_pedido_recebe_lista_vazia(cliente_medico: TestClient, cliente_paciente: TestClient) -> None:
    vincular_conta_do_paciente(criar_paciente(cliente_medico, "proprio@teste.com"))

    assert cliente_paciente.get("/me/exam-requests").json() == []
