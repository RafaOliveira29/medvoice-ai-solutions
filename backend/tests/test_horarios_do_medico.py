from datetime import datetime, time
from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.models.enums import Papel
from app.repositories.user import UserRepository
from app.schemas.horarios import HorariosDoMedico
from app.services.admin import (
    MAXIMO_DE_JANELAS,
    MENSAGEM_CONTA_DE_ADMINISTRADOR,
    MENSAGEM_DIA_DA_SEMANA,
    MENSAGEM_HORA_EM_MINUTOS,
    MENSAGEM_HORARIOS_SOBREPOSTOS,
    MENSAGEM_INICIO_DEPOIS_DO_FIM,
    MENSAGEM_JANELAS_DEMAIS,
    MENSAGEM_SO_MEDICO_TEM_HORARIOS,
    MENSAGEM_TEM_REGISTROS,
    AdminService,
)
from app.services.appointment import MENSAGEM_HORARIO_INDISPONIVEL
from app.services.auth_token import MENSAGEM_USUARIO_NAO_ENCONTRADO
from tests.test_admin_contas import criar_conta, detalhe
from tests.test_agenda import FUSO, agenda, agendar, id_da_conta, local
from tests.test_agenda_horarios import horas, pedir
from tests.test_politicas import usuario

JANELA_DA_MANHA = {"dia_semana": 0, "hora_inicio": "08:00", "hora_fim": "12:00"}
GRADE_NOVA = {
    "duracao_consulta_min": 60,
    "janelas": [
        {"dia_semana": 2, "hora_inicio": "14:00", "hora_fim": "18:00"},
        {"dia_semana": 0, "hora_inicio": "13:00", "hora_fim": "15:00"},
        {"dia_semana": 2, "hora_inicio": "08:00", "hora_fim": "12:00"},
    ],
}
GRADE_NOVA_ORDENADA = [
    {"dia_semana": 0, "hora_inicio": "13:00:00", "hora_fim": "15:00:00"},
    {"dia_semana": 2, "hora_inicio": "08:00:00", "hora_fim": "12:00:00"},
    {"dia_semana": 2, "hora_inicio": "14:00:00", "hora_fim": "18:00:00"},
]

def rota(conta: int) -> str:
    return f"/admin/users/{conta}/horarios"

def abrir(conta: int, *janelas: tuple[int, str, str]) -> None:
    with engine.begin() as conexao:
        for dia, inicio, fim in janelas:
            conexao.execute(
                text(
                    "INSERT INTO doctor_schedules (medico_id, dia_semana, hora_inicio, hora_fim) "
                    "VALUES (:conta, :dia, :inicio, :fim)"
                ),
                {"conta": conta, "dia": dia, "inicio": inicio, "fim": fim},
            )

def grade_gravada(conta: int) -> list[tuple[int, time, time]]:
    with engine.connect() as conexao:
        linhas = conexao.execute(
            text(
                "SELECT dia_semana, hora_inicio, hora_fim FROM doctor_schedules "
                "WHERE medico_id = :conta ORDER BY dia_semana, hora_inicio"
            ),
            {"conta": conta},
        )
        return [tuple(linha) for linha in linhas]

def duracao_gravada(conta: int) -> int:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT duracao_consulta_min FROM users WHERE id = :conta"), {"conta": conta}).scalar_one()

@pytest.fixture
def medico() -> int:
    conta = criar_conta("medico.horarios@teste.com", Papel.MEDICO)
    abrir(conta, (3, "09:00", "11:00"), (0, "14:00", "18:00"), (0, "08:00", "12:00"))
    return conta

def test_o_get_devolve_a_duracao_e_as_janelas_em_ordem_de_dia_e_inicio(cliente_admin: TestClient, medico: int) -> None:
    resposta = cliente_admin.get(rota(medico))

    assert resposta.status_code == 200
    assert resposta.json() == {
        "duracao_consulta_min": 30,
        "janelas": [
            {"dia_semana": 0, "hora_inicio": "08:00:00", "hora_fim": "12:00:00"},
            {"dia_semana": 0, "hora_inicio": "14:00:00", "hora_fim": "18:00:00"},
            {"dia_semana": 3, "hora_inicio": "09:00:00", "hora_fim": "11:00:00"},
        ],
    }

def test_medico_sem_grade_tem_a_lista_vazia(cliente_admin: TestClient) -> None:
    conta = criar_conta("medico.novo@teste.com", Papel.MEDICO)

    assert cliente_admin.get(rota(conta)).json() == {"duracao_consulta_min": 30, "janelas": []}

def test_o_put_troca_a_grade_inteira_e_a_duracao(cliente_admin: TestClient, medico: int) -> None:
    resposta = cliente_admin.put(rota(medico), json=GRADE_NOVA)

    assert resposta.status_code == 200
    assert resposta.json() == {"duracao_consulta_min": 60, "janelas": GRADE_NOVA_ORDENADA}
    assert cliente_admin.get(rota(medico)).json() == resposta.json()
    assert grade_gravada(medico) == [
        (0, time(13, 0), time(15, 0)), (2, time(8, 0), time(12, 0)), (2, time(14, 0), time(18, 0)),
    ]
    assert duracao_gravada(medico) == 60

def test_a_lista_vazia_deixa_o_medico_sem_horario(cliente_admin: TestClient, medico: int) -> None:
    resposta = cliente_admin.put(rota(medico), json={"duracao_consulta_min": 30, "janelas": []})

    assert resposta.json() == {"duracao_consulta_min": 30, "janelas": []}
    assert grade_gravada(medico) == []
    assert cliente_admin.get(f"/admin/users/{medico}").json()["sem_horario"] is True

def test_horarios_que_se_encostam_valem(cliente_admin: TestClient, medico: int) -> None:
    corpo = {
        "duracao_consulta_min": 30,
        "janelas": [{"dia_semana": 1, "hora_inicio": "12:00", "hora_fim": "18:00"}, {**JANELA_DA_MANHA, "dia_semana": 1}],
    }

    resposta = cliente_admin.put(rota(medico), json=corpo)

    assert resposta.status_code == 200
    assert grade_gravada(medico) == [(1, time(8, 0), time(12, 0)), (1, time(12, 0), time(18, 0))]

def test_janela_mais_curta_que_a_duracao_e_aceita(cliente_admin: TestClient, medico: int) -> None:
    corpo = {"duracao_consulta_min": 60, "janelas": [{"dia_semana": 4, "hora_inicio": "08:00", "hora_fim": "08:30"}]}

    assert cliente_admin.put(rota(medico), json=corpo).status_code == 200

GRADES_INVALIDAS: dict[str, tuple[list[dict[str, Any]], str]] = {
    "dia acima de 6": ([{**JANELA_DA_MANHA, "dia_semana": 7}], MENSAGEM_DIA_DA_SEMANA),
    "dia negativo": ([{**JANELA_DA_MANHA, "dia_semana": -1}], MENSAGEM_DIA_DA_SEMANA),
    "inicio igual ao fim": ([{**JANELA_DA_MANHA, "hora_fim": "08:00"}], MENSAGEM_INICIO_DEPOIS_DO_FIM),
    "inicio depois do fim": ([{**JANELA_DA_MANHA, "hora_inicio": "13:00"}], MENSAGEM_INICIO_DEPOIS_DO_FIM),
    "segundos no inicio": ([{**JANELA_DA_MANHA, "hora_inicio": "08:00:30"}], MENSAGEM_HORA_EM_MINUTOS),
    "segundos no fim": ([{**JANELA_DA_MANHA, "hora_fim": "12:00:01"}], MENSAGEM_HORA_EM_MINUTOS),
    "fuso no horario": ([{**JANELA_DA_MANHA, "hora_inicio": "08:00+03:00"}], MENSAGEM_HORA_EM_MINUTOS),
    "sobreposicao": (
        [JANELA_DA_MANHA, {"dia_semana": 0, "hora_inicio": "11:30", "hora_fim": "14:00"}], MENSAGEM_HORARIOS_SOBREPOSTOS,
    ),
    "janela dentro de outra": (
        [JANELA_DA_MANHA, {"dia_semana": 0, "hora_inicio": "09:00", "hora_fim": "10:00"}], MENSAGEM_HORARIOS_SOBREPOSTOS,
    ),
    "janela repetida": ([JANELA_DA_MANHA, JANELA_DA_MANHA], MENSAGEM_HORARIOS_SOBREPOSTOS),
    "janelas demais": (
        [
            {"dia_semana": indice % 7, "hora_inicio": f"{indice // 7:02d}:00", "hora_fim": f"{indice // 7:02d}:30"}
            for indice in range(MAXIMO_DE_JANELAS + 1)
        ],
        MENSAGEM_JANELAS_DEMAIS,
    ),
}

@pytest.mark.parametrize("janelas, mensagem", GRADES_INVALIDAS.values(), ids=GRADES_INVALIDAS.keys())
def test_grade_invalida_e_400_e_a_antiga_fica(
    cliente_admin: TestClient, medico: int, janelas: list[dict[str, Any]], mensagem: str
) -> None:
    antes = grade_gravada(medico)

    resposta = cliente_admin.put(rota(medico), json={"duracao_consulta_min": 45, "janelas": janelas})

    assert (resposta.status_code, detalhe(resposta)) == (400, mensagem)
    assert grade_gravada(medico) == antes
    assert duracao_gravada(medico) == 30

def test_o_teto_de_janelas_aceita_exatamente_o_maximo(cliente_admin: TestClient, medico: int) -> None:
    janelas = [
        {"dia_semana": indice % 7, "hora_inicio": f"{indice // 7:02d}:00", "hora_fim": f"{indice // 7:02d}:30"}
        for indice in range(MAXIMO_DE_JANELAS)
    ]

    assert cliente_admin.put(rota(medico), json={"duracao_consulta_min": 30, "janelas": janelas}).status_code == 200
    assert len(grade_gravada(medico)) == MAXIMO_DE_JANELAS

@pytest.mark.parametrize("duracao", [9, 241, 0])
def test_duracao_fora_da_faixa_e_a_mesma_422_do_editar_conta(cliente_admin: TestClient, medico: int, duracao: int) -> None:
    antes = grade_gravada(medico)

    resposta = cliente_admin.put(rota(medico), json={"duracao_consulta_min": duracao, "janelas": []})

    assert resposta.status_code == 422
    assert grade_gravada(medico) == antes

def test_conta_inexistente_e_404(cliente_admin: TestClient) -> None:
    for resposta in (cliente_admin.get(rota(999999)), cliente_admin.put(rota(999999), json=GRADE_NOVA)):
        assert (resposta.status_code, detalhe(resposta)) == (404, MENSAGEM_USUARIO_NAO_ENCONTRADO)

@pytest.mark.parametrize("papel", [Papel.RECEPCIONISTA, Papel.PACIENTE, Papel.ADMINISTRADOR])
def test_conta_que_nao_e_de_medico_e_409(cliente_admin: TestClient, papel: Papel) -> None:
    conta = criar_conta(f"{papel.value}.horarios@teste.com", papel)
    mensagem = MENSAGEM_CONTA_DE_ADMINISTRADOR if papel is Papel.ADMINISTRADOR else MENSAGEM_SO_MEDICO_TEM_HORARIOS

    for resposta in (cliente_admin.get(rota(conta)), cliente_admin.put(rota(conta), json=GRADE_NOVA)):
        assert (resposta.status_code, detalhe(resposta)) == (409, mensagem)
    assert grade_gravada(conta) == []

def test_a_propria_conta_do_administrador_e_409(cliente_admin: TestClient) -> None:
    propria = id_da_conta("administrador.da.suite")

    resposta = cliente_admin.put(rota(propria), json=GRADE_NOVA)

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_CONTA_DE_ADMINISTRADOR)

def test_medico_inativo_tem_a_grade_editada(cliente_admin: TestClient) -> None:
    conta = criar_conta("medico.inativo@teste.com", Papel.MEDICO, ativa=False)

    resposta = cliente_admin.put(rota(conta), json=GRADE_NOVA)

    assert resposta.status_code == 200
    assert len(grade_gravada(conta)) == 3

@pytest.mark.parametrize("cliente", ["cliente_medico", "cliente_recepcionista", "cliente_paciente"])
def test_outros_papeis_recebem_403(medico: int, cliente: str, request: pytest.FixtureRequest) -> None:
    sessao: TestClient = request.getfixturevalue(cliente)
    antes = grade_gravada(medico)

    assert sessao.get(rota(medico)).status_code == 403
    assert sessao.put(rota(medico), json=GRADE_NOVA).status_code == 403
    assert grade_gravada(medico) == antes

def test_um_erro_no_meio_da_troca_deixa_a_grade_antiga_inteira(monkeypatch: pytest.MonkeyPatch, medico: int) -> None:
    antes = grade_gravada(medico)

    def falhar(*_: object) -> None:
        raise RuntimeError("falha simulada depois de apagar e gravar a grade")

    monkeypatch.setattr(UserRepository, "alterar", falhar)
    with SessionLocal() as db, pytest.raises(RuntimeError):
        AdminService(db).definir_horarios(medico, HorariosDoMedico.model_validate(GRADE_NOVA), usuario(Papel.ADMINISTRADOR))

    assert grade_gravada(medico) == antes
    assert duracao_gravada(medico) == 30

def test_os_horarios_livres_seguem_a_grade_nova_na_hora(
    agenda: dict[str, int], cliente_admin: TestClient, cliente_recepcionista: TestClient
) -> None:
    assert horas(pedir(cliente_recepcionista, agenda["medico"]))[0] == "09:30"

    cliente_admin.put(rota(agenda["medico"]), json=GRADE_NOVA)

    assert horas(pedir(cliente_recepcionista, agenda["medico"])) == ["13:00", "14:00"]
    assert [
        datetime.fromisoformat(slot["fim"]).astimezone(FUSO).strftime("%H:%M")
        for slot in pedir(cliente_recepcionista, agenda["medico"]).json()
    ] == ["14:00", "15:00"]

def test_o_agendamento_segue_a_grade_nova_e_o_ja_marcado_fica(
    agenda: dict[str, int], cliente_admin: TestClient, cliente_recepcionista: TestClient
) -> None:
    marcado = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()

    cliente_admin.put(rota(agenda["medico"]), json=GRADE_NOVA)
    fora = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 30))
    dentro = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(13, 0))
    depois = cliente_recepcionista.get(f"/appointments/{marcado['id']}").json()

    assert (fora.status_code, detalhe(fora)) == (409, MENSAGEM_HORARIO_INDISPONIVEL)
    assert dentro.status_code == 201
    assert datetime.fromisoformat(dentro.json()["fim"]) == local(14, 0)
    assert (depois["status"], depois["inicio"], depois["fim"]) == (marcado["status"], marcado["inicio"], marcado["fim"])

def test_sem_horario_na_lista_e_no_detalhe_por_papel(cliente_admin: TestClient, medico: int) -> None:
    sem_grade = criar_conta("medico.sem.grade@teste.com", Papel.MEDICO, crm="000501-SP")
    inativo = criar_conta("medico.inativo@teste.com", Papel.MEDICO, ativa=False, crm="000502-SP")
    recepcao = criar_conta("recepcao.horarios@teste.com", Papel.RECEPCIONISTA)
    paciente = criar_conta("paciente.horarios@teste.com", Papel.PACIENTE)
    esperado = {medico: False, sem_grade: True, inativo: True, recepcao: False, paciente: False}

    lista = {conta["id"]: conta["sem_horario"] for conta in cliente_admin.get("/admin/users").json()}

    assert {conta: lista[conta] for conta in esperado} == esperado
    assert lista[id_da_conta("administrador.da.suite")] is False
    assert {conta: cliente_admin.get(f"/admin/users/{conta}").json()["sem_horario"] for conta in esperado} == esperado

def test_as_respostas_de_criar_editar_inativar_e_ativar_trazem_o_valor_depois_do_commit(cliente_admin: TestClient) -> None:
    criada = cliente_admin.post(
        "/admin/users",
        json={"name": "Dra. Nova", "email": "dra.nova@teste.com", "role": "medico", "specialty": "cardiologia", "crm": "123456-SP"},
    ).json()
    conta = criada["id"]
    cliente_admin.put(rota(conta), json=GRADE_NOVA)

    editada = cliente_admin.put(f"/admin/users/{conta}", json={"name": "Dra. Nova Silva"}).json()
    inativada = cliente_admin.post(f"/admin/users/{conta}/inativar").json()
    ativada = cliente_admin.post(f"/admin/users/{conta}/ativar").json()
    cliente_admin.put(rota(conta), json={"duracao_consulta_min": 30, "janelas": []})
    sem_grade = cliente_admin.put(f"/admin/users/{conta}", json={"name": "Dra. Nova"}).json()

    assert criada["sem_horario"] is True
    assert (editada["sem_horario"], inativada["sem_horario"], ativada["sem_horario"]) == (False, False, False)
    assert sem_grade["sem_horario"] is True

def test_grade_vazia_libera_a_exclusao_do_medico_recem_criado(cliente_admin: TestClient, medico: int) -> None:
    confirmacao = {"confirmacao": "medico.horarios@teste.com"}
    com_grade = cliente_admin.delete(f"/admin/users/{medico}", params=confirmacao)

    cliente_admin.put(rota(medico), json={"duracao_consulta_min": 30, "janelas": []})
    sem_grade = cliente_admin.delete(f"/admin/users/{medico}", params=confirmacao)

    assert (com_grade.status_code, detalhe(com_grade)) == (409, MENSAGEM_TEM_REGISTROS)
    assert sem_grade.status_code == 204
