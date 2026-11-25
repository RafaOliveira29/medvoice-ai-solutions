import secrets
from datetime import date, datetime, time, timedelta, timezone
from io import BytesIO
from pathlib import Path
from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import ForbiddenError
from app.models.enums import Papel, StatusAgendamento, StatusConsulta
from app.schemas.consultation import ConsultationCreate, ConsultationImport
from app.schemas.exam_request import ExamRequestCreate
from app.schemas.prescription import PrescriptionCreate
from app.services.consultation import ConsultationService, PdfDoLaudo
from app.services.exam_request import ExamRequestService
from app.services.exam_result import ExamResultService
from app.services.patient import PatientService
from app.services.prescription import PrescriptionService
from app.services import admin as admin_service
from app.services.access import MENSAGEM_CONTA_INATIVADA
from app.services.patient import MENSAGEM_PACIENTE_COM_HISTORICO
from app.utils.datetime import combinar
from tests.test_admin_contas import criar_conta, id_da_conta
from tests.pdf_sintetico import pdf_com_texto
from tests.test_politicas import usuario

HOJE = date(2026, 11, 11)
CAMPOS_DA_FICHA = {"id", "name", "age", "gender", "email", "phone", "observations", "created_at", "acesso_ativo"}

def consultar(comando_sql: str, **parametros: object) -> Any:
    with engine.connect() as conexao:
        return conexao.execute(text(comando_sql), parametros).scalar_one()

def executar(comando_sql: str, **parametros: object) -> Any:
    with engine.begin() as conexao:
        resultado = conexao.execute(text(comando_sql), parametros)
        return resultado.scalar() if resultado.returns_rows else None

def ficha(nome: str, user_id: object = None, email: object = None) -> int:
    return executar(
        "INSERT INTO patients (name, user_id, email) VALUES (:nome, :user_id, :email) RETURNING id",
        nome=nome, user_id=user_id, email=email,
    )

def test_administrador_cuida_do_cadastro_de_pacientes_de_ponta_a_ponta(cliente_admin: TestClient) -> None:
    criada = cliente_admin.post("/patients/", json={"name": "Maria Cadastro", "email": "maria@teste.com"})
    paciente = criada.json()["id"]

    lista = cliente_admin.get("/patients/")
    busca = cliente_admin.get("/patients/busca", params={"termo": "maria"})
    lida = cliente_admin.get(f"/patients/{paciente}")
    editada = cliente_admin.put(f"/patients/{paciente}", json={"phone": "19 99999-0000"})
    excluida = cliente_admin.delete(f"/patients/{paciente}")

    assert criada.status_code == 201
    assert [item["name"] for item in lista.json()] == ["Maria Cadastro"]
    assert busca.json()["total"] == 1
    assert busca.json()["resultados"][0]["consultation_count"] == 0
    assert (lida.status_code, set(lida.json())) == (200, CAMPOS_DA_FICHA)
    assert (editada.status_code, editada.json()["phone"]) == (200, "19 99999-0000")
    assert excluida.status_code == 204
    assert consultar("SELECT count(*) FROM patients") == 0

def test_administrador_nao_exclui_ficha_com_historico_e_a_recepcao_segue_sem_excluir(
    cliente_admin: TestClient, cliente_medico: TestClient, cliente_recepcionista: TestClient
) -> None:
    paciente = cliente_medico.post("/patients/", json={"name": "Paciente com Consulta"}).json()["id"]
    cliente_medico.post("/consultations/", json={"paciente_id": paciente})
    sem_historico = cliente_medico.post("/patients/", json={"name": "Paciente sem Consulta"}).json()["id"]

    do_admin = cliente_admin.delete(f"/patients/{paciente}")
    da_recepcao = cliente_recepcionista.delete(f"/patients/{sem_historico}")

    assert (do_admin.status_code, do_admin.json()["detail"]) == (409, MENSAGEM_PACIENTE_COM_HISTORICO)
    assert da_recepcao.status_code == 403
    assert consultar("SELECT count(*) FROM patients") == 2

def test_conta_inativada_aparece_sem_acesso_e_nao_recebe_link(
    cliente_admin: TestClient, cliente_recepcionista: TestClient
) -> None:
    conta = criar_conta("paciente.x@teste.com", Papel.PACIENTE, senha=secrets.token_urlsafe(16))
    paciente = ficha("Paciente Inativado", user_id=conta, email="paciente.x@teste.com")

    antes = cliente_recepcionista.get(f"/patients/{paciente}").json()["acesso_ativo"]
    cliente_admin.post(f"/admin/users/{conta}/inativar")
    depois = cliente_recepcionista.get(f"/patients/{paciente}").json()["acesso_ativo"]
    na_busca = cliente_recepcionista.get("/patients/busca", params={"termo": "inativado"}).json()["resultados"][0]
    link = cliente_recepcionista.post(f"/patients/{paciente}/access-link")
    cliente_admin.post(f"/admin/users/{conta}/ativar")
    reativada = cliente_recepcionista.get(f"/patients/{paciente}").json()["acesso_ativo"]

    assert (antes, depois, na_busca["acesso_ativo"], reativada) == (True, False, False, True)
    assert (link.status_code, link.json()["detail"]) == (409, MENSAGEM_CONTA_INATIVADA)
    assert consultar("SELECT count(*) FROM auth_tokens WHERE user_id = :id", id=conta) == 0

def test_conta_inativada_sem_senha_tambem_nao_recebe_link(cliente_recepcionista: TestClient) -> None:
    conta = criar_conta("paciente.x@teste.com", Papel.PACIENTE, ativa=False)
    paciente = ficha("Paciente Sem Senha", user_id=conta, email="paciente.x@teste.com")

    link = cliente_recepcionista.post(f"/patients/{paciente}/access-link")

    assert (link.status_code, link.json()["detail"]) == (409, MENSAGEM_CONTA_INATIVADA)
    assert consultar("SELECT count(*) FROM auth_tokens WHERE user_id = :id", id=conta) == 0

@pytest.fixture
def hoje_as_15h(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(admin_service, "agora", lambda: combinar(HOJE, time(15, 0)).astimezone(timezone.utc))

def agendar(medico: int, paciente: int, inicio: datetime, status: str) -> None:
    executar(
        "INSERT INTO appointments (medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id) "
        "VALUES (:medico, :paciente, :inicio, :fim, :status, 'recepcao', :medico)",
        medico=medico, paciente=paciente, inicio=inicio, fim=inicio + timedelta(minutes=30), status=status,
    )

def test_painel_traz_so_contagens_de_cada_papel_e_status(
    cliente_admin: TestClient, cliente_medico: TestClient, hoje_as_15h: None
) -> None:
    medico = id_da_conta("medico.da.suite@teste.com")
    criar_conta("medico.inativo@teste.com", Papel.MEDICO, ativa=False)
    criar_conta("recepcao.nova@teste.com", Papel.RECEPCIONISTA)
    com_acesso = criar_conta("paciente.ativo@teste.com", Papel.PACIENTE, senha=secrets.token_urlsafe(16))
    inativado = criar_conta("paciente.inativo@teste.com", Papel.PACIENTE, senha=secrets.token_urlsafe(16), ativa=False)
    ficha_a = ficha("Ficha Sigilosa A", user_id=com_acesso)
    ficha("Ficha Sigilosa B", user_id=inativado)
    ficha("Ficha Sigilosa C")
    for status in ("finalizada", "finalizada", "pendente", "erro_processamento"):
        executar(
            "INSERT INTO consultations (paciente_id, medico_id, status, laudo) VALUES (:p, :m, :s, 'Laudo Sigiloso')",
            p=ficha_a, m=medico, s=status,
        )
    agendar(medico, ficha_a, combinar(HOJE, time(0, 0)), "confirmado")
    agendar(medico, ficha_a, combinar(HOJE, time(10, 0)), "agendado")
    agendar(medico, ficha_a, combinar(HOJE, time(0, 0)) - timedelta(minutes=30), "faltou")
    agendar(medico, ficha_a, combinar(HOJE + timedelta(days=1), time(0, 0)), "agendado")
    for arquivo in ("a" * 32, "b" * 32):
        executar(
            "INSERT INTO exam_results (paciente_id, enviado_por_user_id, origem, titulo, arquivo, nome_original, "
            "tamanho_bytes) VALUES (:p, :m, 'medico', 'Exame Sigiloso', :arquivo, 'exame.pdf', 10)",
            p=ficha_a, m=medico, arquivo=arquivo,
        )

    resposta = cliente_admin.get("/admin/painel")

    corpo = resposta.json()
    assert resposta.status_code == 200
    assert corpo == {
        "contas": [
            {"role": "medico", "ativas": 1, "inativas": 1, "sem_senha": 1},
            {"role": "recepcionista", "ativas": 1, "inativas": 0, "sem_senha": 1},
            {"role": "paciente", "ativas": 1, "inativas": 1, "sem_senha": 0},
            {"role": "administrador", "ativas": 1, "inativas": 0, "sem_senha": 0},
        ],
        "fichas_de_paciente": {"total": 3, "com_acesso_ativo": 1},
        "consultas_por_status": {
            StatusConsulta.PENDENTE.value: 1,
            StatusConsulta.PROCESSANDO.value: 0,
            StatusConsulta.FINALIZADA.value: 2,
            StatusConsulta.ERRO_PROCESSAMENTO.value: 1,
        },
        "agendamentos_de_hoje_por_status": {
            StatusAgendamento.AGENDADO.value: 1,
            StatusAgendamento.CONFIRMADO.value: 1,
            StatusAgendamento.REALIZADO.value: 0,
            StatusAgendamento.CANCELADO.value: 0,
            StatusAgendamento.FALTOU.value: 0,
        },
        "resultados_de_exame": 2,
    }
    assert "Sigilos" not in resposta.text
    assert "@" not in resposta.text

def test_painel_vazio_traz_todo_papel_e_status_com_zero(cliente_admin: TestClient, hoje_as_15h: None) -> None:
    corpo = cliente_admin.get("/admin/painel").json()

    assert [conta["role"] for conta in corpo["contas"]] == [papel.value for papel in Papel]
    assert set(corpo["consultas_por_status"].values()) == {0}
    assert set(corpo["agendamentos_de_hoje_por_status"].values()) == {0}
    assert (corpo["fichas_de_paciente"], corpo["resultados_de_exame"]) == ({"total": 0, "com_acesso_ativo": 0}, 0)

ESTADO_CLINICO = (
    "SELECT (SELECT count(*) FROM consultations), (SELECT count(*) FROM prescriptions), "
    "(SELECT count(*) FROM exam_requests), (SELECT count(*) FROM exam_results)"
)

def estado_clinico() -> tuple[int, ...]:
    with engine.connect() as conexao:
        return tuple(conexao.execute(text(ESTADO_CLINICO)).one())

# a segunda camada: chamado direto, sem a rota, o service clínico recusa o administrador que abre o cadastro
def test_service_clinico_recusa_o_administrador_mesmo_sem_a_rota(pasta_de_documentos: Path) -> None:
    paciente = ficha("Paciente do Prontuario")
    admin = usuario(Papel.ADMINISTRADOR, user_id=criar_conta("admin.x@teste.com", Papel.ADMINISTRADOR))
    antes = estado_clinico()
    with SessionLocal() as db:
        chamadas = {
            "consulta": lambda: ConsultationService(db).create_consultation(ConsultationCreate(paciente_id=paciente), admin),
            "importar-laudo": lambda: ConsultationService(db).importar_laudo(
                paciente,
                ConsultationImport(titulo="Laudo", clinica_origem="Outra", data_documento=date(2026, 1, 5)),
                PdfDoLaudo(BytesIO(pdf_com_texto("Texto do laudo externo")), 1024, "laudo.pdf"),
                admin,
            ),
            "receitas": lambda: PrescriptionService(db).get_prescriptions_by_patient(paciente, admin),
            "criar-receita": lambda: PrescriptionService(db).create_prescription(
                PrescriptionCreate(paciente_id=paciente, titulo="Receita", conteudo="Uso oral"), admin
            ),
            "pedidos": lambda: ExamRequestService(db).get_exam_requests_by_patient(paciente, admin),
            "criar-pedido": lambda: ExamRequestService(db).create_exam_request(
                ExamRequestCreate(paciente_id=paciente, exames=[{"descricao": "Hemograma"}]), admin
            ),
            "resultados": lambda: ExamResultService(db).get_exam_results_by_patient(paciente, admin),
            "ficha-pelo-prontuario": lambda: PatientService(db).get_patient_by_id(paciente, admin),
        }
        recusadas = []
        for nome, chamada in chamadas.items():
            try:
                chamada()
            except ForbiddenError:
                recusadas.append(nome)
        cadastro = PatientService(db).get_cadastro_by_id(paciente, admin).name

    assert recusadas == list(chamadas)
    assert estado_clinico() == antes
    assert not pasta_de_documentos.exists()
    assert cadastro == "Paciente do Prontuario"
