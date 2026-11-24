import re
from collections.abc import Iterator
from pathlib import Path
import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import AuthenticationError, ForbiddenError, NotFoundError
from app.main import app
from app.models.enums import Papel
from app.routers import consultation as consultation_router
from app.services.appointment import MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO
from app.services.auth_token import MENSAGEM_LINK_INVALIDO
from app.services.consultation import ConsultationService
from app.services.policies import MENSAGEM_AGENDA_DE_OUTRO_MEDICO, MENSAGEM_RESULTADO_NAO_ENCONTRADO
from tests.conftest import vincular_conta_do_paciente
from tests.laudo_importado import importar_laudo_pdf
from tests.pdf_sintetico import pdf_com_texto
from tests.test_politicas import usuario
from tests.test_rotas_protegidas import ROTAS_DE_ONBOARDING, ROTAS_PUBLICAS

# um caso por linha na saída: `pytest tests/test_eixos_de_acesso.py -v` lê como a tabela de quem acessa o quê
ID_INEXISTENTE = 999999
CORPO_403 = {"detail": str(ForbiddenError())}
CORPO_401 = {"detail": str(AuthenticationError())}
CORPO_401_DE_ONBOARDING = {"detail": MENSAGEM_LINK_INVALIDO}
BLOB_SINTETICO = b"nao-e-audio"
SEGUNDA = "2026-11-02"

ROTAS_COM_SESSAO = sorted(
    (metodo, rota.path)
    for rota in app.routes
    if isinstance(rota, APIRoute)
    for metodo in rota.methods
    if (metodo, rota.path) not in ROTAS_PUBLICAS
)

@pytest.fixture
def prontuario(cliente_medico: TestClient, pasta_de_documentos: Path) -> dict[str, int]:
    paciente = cliente_medico.post("/patients/", json={"name": "Paciente do Medico"}).json()["id"]
    consulta = cliente_medico.post("/consultations/", json={"paciente_id": paciente}).json()["id"]
    receita = cliente_medico.post(
        "/prescriptions/", json={"paciente_id": paciente, "titulo": "Receita", "conteudo": "Uso oral"}
    ).json()["id"]
    pedido = cliente_medico.post(
        "/exam-requests", json={"paciente_id": paciente, "exames": [{"descricao": "Hemograma"}]}
    ).json()["id"]
    resultado = cliente_medico.post(
        f"/patients/{paciente}/exam-results", files={"file": ("hemograma.pdf", pdf_com_texto("Hemograma"), "application/pdf")}
    ).json()["id"]
    importado = importar_laudo_pdf(cliente_medico, paciente)
    return {
        "paciente": paciente,
        "consulta": consulta,
        "receita": receita,
        "pedido": pedido,
        "resultado": resultado,
        "importado": importado,
    }

@pytest.fixture
def sem_pipeline(pasta_de_audios: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    monkeypatch.setattr(consultation_router, "process_consultation_in_background", lambda consultation_id: None)
    yield pasta_de_audios

def caminho_concreto(path: str) -> str:
    return re.sub(r"\{[^}]+\}", str(ID_INEXISTENTE), path)

def estado_do_prontuario() -> list[tuple[object, ...]]:
    with engine.connect() as conexao:
        consultas = conexao.execute(
            text("SELECT id, laudo, status, audio_path, arquivo FROM consultations ORDER BY id")
        ).all()
        receitas = conexao.execute(text("SELECT id, titulo, conteudo FROM prescriptions ORDER BY id")).all()
        pedidos = conexao.execute(text("SELECT id, indicacao_clinica FROM exam_requests ORDER BY id")).all()
        exames = conexao.execute(text("SELECT id, descricao FROM exam_request_items ORDER BY id")).all()
        resultados = conexao.execute(text("SELECT id, titulo, arquivo FROM exam_results ORDER BY id")).all()
        agendamentos = conexao.execute(text("SELECT id, status FROM appointments ORDER BY id")).all()
    return [tuple(linha) for linha in (*consultas, *receitas, *pedidos, *exames, *resultados, *agendamentos)]

def criar_agendamento(medico_id: int, paciente_id: int) -> int:
    with engine.begin() as conexao:
        return conexao.execute(
            text(
                "INSERT INTO appointments (medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id) "
                f"VALUES (:medico, :paciente, '{SEGUNDA}T13:00:00+00:00', '{SEGUNDA}T13:30:00+00:00', "
                "'agendado', 'recepcao', :medico) RETURNING id"
            ),
            {"medico": medico_id, "paciente": paciente_id},
        ).scalar_one()

def id_da_conta(email_inicio: str) -> int:
    with engine.connect() as conexao:
        return conexao.execute(
            text("SELECT id FROM users WHERE email LIKE :email"), {"email": f"{email_inicio}%"}
        ).scalar_one()

@pytest.mark.parametrize(
    ("metodo", "path"), ROTAS_COM_SESSAO, ids=[f"{metodo} {path}" for metodo, path in ROTAS_COM_SESSAO]
)
def test_anonimo_recebe_401(client: TestClient, metodo: str, path: str) -> None:
    resposta = client.request(metodo, caminho_concreto(path))

    assert resposta.status_code == 401
    assert resposta.json() == (CORPO_401_DE_ONBOARDING if (metodo, path) in ROTAS_DE_ONBOARDING else CORPO_401)
    assert resposta.headers["WWW-Authenticate"] == "Bearer"

@pytest.mark.parametrize(
    ("papel", "metodo", "path"),
    [
        ("recepcionista", "GET", "/patients/{paciente}/consultations"),
        ("recepcionista", "GET", "/patients/{paciente}/prescriptions"),
        ("recepcionista", "GET", "/patients/{paciente}/exam-requests"),
        ("recepcionista", "GET", "/exam-requests/{pedido}"),
        ("paciente", "GET", "/exam-requests/{pedido}"),
        ("paciente", "GET", "/patients/{paciente}/exam-requests"),
        ("recepcionista", "GET", "/patients/{paciente}/exam-results"),
        ("recepcionista", "POST", "/patients/{paciente}/exam-results"),
        ("recepcionista", "GET", "/exam-results/{resultado}"),
        ("recepcionista", "GET", "/exam-results/{resultado}/arquivo"),
        ("recepcionista", "DELETE", "/exam-results/{resultado}"),
        ("paciente", "GET", "/patients/{paciente}/exam-results"),
        ("paciente", "POST", "/patients/{paciente}/exam-results"),
        ("paciente", "GET", "/exam-results/{resultado}"),
        ("paciente", "GET", "/exam-results/{resultado}/arquivo"),
        ("paciente", "DELETE", "/exam-results/{resultado}"),
        ("recepcionista", "GET", "/exam-results/busca?termo=hemograma"),
        ("paciente", "GET", "/exam-results/busca?termo=hemograma"),
        ("recepcionista", "POST", "/patients/{paciente}/consultations/import"),
        ("recepcionista", "GET", "/consultations/{consulta}"),
        ("recepcionista", "GET", "/consultations/{consulta}/audio"),
        ("recepcionista", "GET", "/consultations/{importado}/arquivo"),
        ("paciente", "GET", "/consultations/{importado}/arquivo"),
        ("recepcionista", "GET", "/consultations/busca?termo=lombar"),
        ("paciente", "GET", "/patients/"),
        ("paciente", "GET", "/patients/{paciente}/consultations"),
        ("paciente", "GET", "/consultations/"),
        ("paciente", "GET", "/consultations/{consulta}"),
        ("paciente", "GET", "/consultations/busca?termo=lombar"),
        ("paciente", "POST", "/appointments"),
        ("medico", "POST", "/appointments"),
        ("medico", "GET", "/me/consultations"),
        ("medico", "GET", "/me/exam-requests"),
        ("recepcionista", "GET", "/me/exam-requests"),
        ("medico", "GET", "/me/exam-results"),
        ("medico", "POST", "/me/exam-results"),
        ("medico", "GET", "/me/exam-results/{resultado}/arquivo"),
        ("recepcionista", "GET", "/me/exam-results"),
        ("recepcionista", "GET", "/me/exam-results/{resultado}/arquivo"),
        ("medico", "DELETE", "/me/exam-results/{resultado}"),
        ("recepcionista", "DELETE", "/me/exam-results/{resultado}"),
    ],
    ids=lambda valor: valor,
)
def test_papel_errado_recebe_403(
    request: pytest.FixtureRequest, prontuario: dict[str, int], papel: str, metodo: str, path: str
) -> None:
    cliente: TestClient = request.getfixturevalue(f"cliente_{papel}")
    if papel == "paciente":
        vincular_conta_do_paciente(prontuario["paciente"])

    resposta = cliente.request(metodo, path.format(**prontuario))

    assert resposta.status_code == 403
    assert resposta.json() == CORPO_403

# conteúdo clínico de verdade no banco, com ids reais: o administrador recebe 403 e nada muda
ROTAS_CLINICAS_DO_ADMINISTRADOR = [
    ("GET", "/patients/{paciente}/consultations", {}),
    (
        "POST",
        "/patients/{paciente}/consultations/import",
        {
            "data": {"titulo": "Laudo", "clinica_origem": "Outra", "data_documento": "2026-01-05"},
            "files": {"file": ("laudo.pdf", pdf_com_texto("Laudo importado"), "application/pdf")},
        },
    ),
    ("GET", "/patients/{paciente}/prescriptions", {}),
    ("GET", "/patients/{paciente}/exam-requests", {}),
    ("GET", "/patients/{paciente}/exam-results", {}),
    ("POST", "/patients/{paciente}/exam-results", {"files": {"file": ("exame.pdf", pdf_com_texto("Exame"), "application/pdf")}}),
    ("POST", "/patients/{paciente}/access-link", {}),
    ("GET", "/consultations/", {}),
    ("GET", "/consultations/{consulta}", {}),
    ("PUT", "/consultations/{consulta}", {"json": {"laudo": "alterado pelo administrador"}}),
    ("DELETE", "/consultations/{consulta}", {}),
    ("GET", "/consultations/{consulta}/audio", {}),
    ("POST", "/consultations/{consulta}/audio", {"files": {"file": ("gravacao.webm", BLOB_SINTETICO, "audio/webm")}}),
    ("GET", "/consultations/{importado}", {}),
    ("GET", "/consultations/{importado}/arquivo", {}),
    ("DELETE", "/consultations/{importado}", {}),
    ("GET", "/consultations/{consulta}/prescriptions", {}),
    ("GET", "/consultations/busca?termo=lombar", {}),
    ("GET", "/prescriptions/", {}),
    ("GET", "/prescriptions/{receita}", {}),
    ("PUT", "/prescriptions/{receita}", {"json": {"titulo": "Alterada pelo administrador"}}),
    ("DELETE", "/prescriptions/{receita}", {}),
    ("GET", "/exam-requests/{pedido}", {}),
    ("PUT", "/exam-requests/{pedido}", {"json": {"indicacao_clinica": "Alterada pelo administrador"}}),
    ("DELETE", "/exam-requests/{pedido}", {}),
    ("GET", "/exam-results/{resultado}", {}),
    ("GET", "/exam-results/{resultado}/arquivo", {}),
    ("DELETE", "/exam-results/{resultado}", {}),
    ("GET", "/exam-results/busca?termo=hemograma", {}),
    ("GET", "/me/patient", {}),
    ("GET", "/me/consultations", {}),
    ("GET", "/me/exam-requests", {}),
    ("GET", "/me/exam-results", {}),
    ("GET", "/me/exam-results/{resultado}/arquivo", {}),
    ("DELETE", "/me/exam-results/{resultado}", {}),
    ("GET", "/me/appointments", {}),
    ("GET", f"/appointments?data={SEGUNDA}", {}),
    ("GET", "/appointments/resumo?paciente_id={paciente}", {}),
    ("PATCH", "/appointments/{agendamento}/status", {"json": {"status": "cancelado"}}),
    ("GET", "/appointments/{agendamento}", {}),
    ("PATCH", "/appointments/{agendamento}/horario", {"json": {"inicio": f"{SEGUNDA}T14:00:00+00:00"}}),
    ("GET", "/doctors", {}),
]

@pytest.mark.parametrize(
    ("metodo", "path", "argumentos"),
    ROTAS_CLINICAS_DO_ADMINISTRADOR,
    ids=[f"{metodo} {path}" for metodo, path, _ in ROTAS_CLINICAS_DO_ADMINISTRADOR],
)
def test_administrador_recebe_403_no_conteudo_clinico_real_e_nada_muda(
    cliente_admin: TestClient,
    prontuario: dict[str, int],
    sem_pipeline: Path,
    pasta_de_documentos: Path,
    metodo: str,
    path: str,
    argumentos: dict[str, object],
) -> None:
    agendamento = criar_agendamento(id_da_conta("medico."), prontuario["paciente"])
    antes = estado_do_prontuario()
    documentos_antes = sorted(pasta_de_documentos.iterdir())

    resposta = cliente_admin.request(metodo, path.format(agendamento=agendamento, **prontuario), **argumentos)

    assert resposta.status_code == 403
    assert resposta.json() == CORPO_403
    assert estado_do_prontuario() == antes
    assert not sem_pipeline.exists() or list(sem_pipeline.iterdir()) == []
    assert sorted(pasta_de_documentos.iterdir()) == documentos_antes

@pytest.mark.parametrize(
    ("metodo", "path", "argumentos"),
    [
        ("PUT", "/consultations/{consulta}", {"json": {"laudo": "alterado por outro medico"}}),
        ("DELETE", "/consultations/{consulta}", {}),
        ("DELETE", "/consultations/{importado}", {}),
        ("POST", "/consultations/{consulta}/audio", {"files": {"file": ("gravacao.webm", BLOB_SINTETICO, "audio/webm")}}),
        ("PUT", "/prescriptions/{receita}", {"json": {"titulo": "Alterada por outro medico"}}),
        ("DELETE", "/prescriptions/{receita}", {}),
        ("PUT", "/exam-requests/{pedido}", {"json": {"indicacao_clinica": "Alterada por outro medico"}}),
        ("DELETE", "/exam-requests/{pedido}", {}),
        ("DELETE", "/exam-results/{resultado}", {}),
    ],
    ids=[
        "editar-consulta", "excluir-consulta", "excluir-importado", "enviar-audio", "editar-receita", "excluir-receita",
        "editar-pedido", "excluir-pedido", "excluir-resultado",
    ],
)
def test_medico_nao_dono_recebe_o_404_do_inexistente(
    cliente_outro_medico: TestClient,
    prontuario: dict[str, int],
    sem_pipeline: Path,
    pasta_de_documentos: Path,
    metodo: str,
    path: str,
    argumentos: dict[str, object],
) -> None:
    antes = estado_do_prontuario()
    documentos_antes = sorted(pasta_de_documentos.iterdir())

    resposta = cliente_outro_medico.request(metodo, path.format(**prontuario), **argumentos)
    inexistente = cliente_outro_medico.request(
        metodo,
        path.format(
            consulta=ID_INEXISTENTE,
            importado=ID_INEXISTENTE,
            receita=ID_INEXISTENTE,
            pedido=ID_INEXISTENTE,
            resultado=ID_INEXISTENTE,
        ),
        **argumentos,
    )

    assert resposta.status_code == 404
    assert resposta.json() == inexistente.json()
    assert estado_do_prontuario() == antes
    assert not sem_pipeline.exists() or list(sem_pipeline.iterdir()) == []
    assert sorted(pasta_de_documentos.iterdir()) == documentos_antes

@pytest.mark.parametrize(
    "path",
    [
        "/consultations/{consulta}",
        "/prescriptions/{receita}",
        "/exam-requests/{pedido}",
        "/patients/{paciente}/consultations",
        "/patients/{paciente}/exam-requests",
        "/exam-results/{resultado}",
        "/exam-results/{resultado}/arquivo",
        "/patients/{paciente}/exam-results",
        "/consultations/{importado}",
        "/consultations/{importado}/arquivo",
    ],
    ids=[
        "consulta", "receita", "pedido", "historico", "pedidos-do-paciente", "resultado", "arquivo-do-resultado",
        "resultados-do-paciente", "laudo-importado", "pdf-do-laudo-importado",
    ],
)
def test_medico_nao_dono_le_o_prontuario_da_clinica(
    cliente_outro_medico: TestClient, prontuario: dict[str, int], path: str
) -> None:
    assert cliente_outro_medico.get(path.format(**prontuario)).status_code == 200

def test_medico_dono_edita_o_proprio_laudo(cliente_medico: TestClient, prontuario: dict[str, int]) -> None:
    resposta = cliente_medico.put(f"/consultations/{prontuario['consulta']}", json={"laudo": "Dor lombar persistente."})

    assert (resposta.status_code, resposta.json()["laudo"]) == (200, "Dor lombar persistente.")

def test_busca_nao_devolve_laudo_de_outro_medico(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, prontuario: dict[str, int]
) -> None:
    cliente_medico.put(f"/consultations/{prontuario['consulta']}", json={"laudo": "Dor lombar persistente."})

    do_dono = cliente_medico.get("/consultations/busca", params={"termo": "lombar"}).json()
    do_outro = cliente_outro_medico.get("/consultations/busca", params={"termo": "lombar"}).json()

    assert do_dono["total"] == 1
    assert do_outro == {"total": 0, "resultados": []}

def test_medico_nao_ve_a_agenda_de_outro_medico(cliente_medico: TestClient, cliente_outro_medico: TestClient) -> None:
    resposta = cliente_medico.get(
        "/appointments",
        params={"data_inicio": SEGUNDA, "data_fim": SEGUNDA, "medico_id": id_da_conta("medico.outro")},
    )

    assert (resposta.status_code, resposta.json()) == (403, {"detail": MENSAGEM_AGENDA_DE_OUTRO_MEDICO})

def test_paciente_nao_muda_agendamento_alheio(
    cliente_medico: TestClient, cliente_paciente: TestClient, prontuario: dict[str, int]
) -> None:
    proprio = cliente_medico.post("/patients/", json={"name": "Paciente da Conta"}).json()["id"]
    vincular_conta_do_paciente(proprio)
    alheio = criar_agendamento(id_da_conta("medico.da.suite"), prontuario["paciente"])

    resposta = cliente_paciente.patch(f"/me/appointments/{alheio}/status", json={"status": "cancelado"})
    inexistente = cliente_paciente.patch(f"/me/appointments/{ID_INEXISTENTE}/status", json={"status": "cancelado"})

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO})
    assert resposta.json() == inexistente.json()
    with engine.connect() as conexao:
        assert conexao.execute(
            text("SELECT status FROM appointments WHERE id = :id"), {"id": alheio}
        ).scalar_one() == "agendado"

def test_paciente_nao_exclui_resultado_de_exame_alheio(
    cliente_medico: TestClient, cliente_paciente: TestClient, prontuario: dict[str, int], pasta_de_documentos: Path
) -> None:
    proprio = cliente_medico.post("/patients/", json={"name": "Paciente da Conta"}).json()["id"]
    vincular_conta_do_paciente(proprio)
    antes = estado_do_prontuario()
    documentos_antes = sorted(pasta_de_documentos.iterdir())

    resposta = cliente_paciente.delete(f"/me/exam-results/{prontuario['resultado']}")
    inexistente = cliente_paciente.delete(f"/me/exam-results/{ID_INEXISTENTE}")

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_RESULTADO_NAO_ENCONTRADO})
    assert resposta.json() == inexistente.json()
    assert estado_do_prontuario() == antes
    assert sorted(pasta_de_documentos.iterdir()) == documentos_antes

def test_paciente_le_no_portal_so_o_proprio_prontuario(
    cliente_medico: TestClient, cliente_paciente: TestClient, prontuario: dict[str, int]
) -> None:
    proprio = cliente_medico.post("/patients/", json={"name": "Paciente da Conta"}).json()["id"]
    vincular_conta_do_paciente(proprio)
    with engine.begin() as conexao:
        conexao.execute(
            text("UPDATE consultations SET laudo = 'Laudo de outra ficha', liberado_em = now() WHERE id = :id"),
            {"id": prontuario["consulta"]},
        )

    ficha = cliente_paciente.get("/me/patient")
    laudos = cliente_paciente.get("/me/consultations")

    assert (ficha.status_code, ficha.json()["name"]) == (200, "Paciente da Conta")
    assert (laudos.status_code, laudos.json()) == (200, [])

def test_paciente_sem_ficha_nao_abre_o_portal(cliente_paciente: TestClient) -> None:
    assert cliente_paciente.get("/me/consultations").status_code == 403

# pela rota, só o médico chega ao guard de leitura: chamando o service, ele prova que continua no caminho
def test_service_barra_a_leitura_de_quem_a_rota_nao_deixaria_chegar(prontuario: dict[str, int]) -> None:
    paciente_id, consulta_id = prontuario["paciente"], prontuario["consulta"]

    with SessionLocal() as db:
        service = ConsultationService(db)
        lida_pelo_dono_da_ficha = service.get_consultation_by_id(consulta_id, usuario(Papel.PACIENTE, patient_id=paciente_id))
        with pytest.raises(NotFoundError):
            service.get_consultation_by_id(consulta_id, usuario(Papel.PACIENTE, patient_id=paciente_id + 1))
        with pytest.raises(ForbiddenError):
            service.get_consultation_by_id(consulta_id, usuario(Papel.RECEPCIONISTA))

    assert lida_pelo_dono_da_ficha.id == consulta_id
