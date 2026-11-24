from typing import Optional
import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from app.exceptions import ForbiddenError
from app.main import app
from app.models.enums import StatusAgendamento
from tests.test_agenda import agenda, local
from tests.test_agenda_filtros import dia

CORPO_403 = {"detail": str(ForbiddenError())}
CHAVES_DO_RESUMO = {situacao.value for situacao in StatusAgendamento}
SITUACOES = [situacao.value for situacao in StatusAgendamento]
TAMANHO_DA_PAGINA = 100
ZEROS = dict.fromkeys(CHAVES_DO_RESUMO, 0)
# quantidades diferentes por situação, para cada médico e para a clínica: duas situações trocadas não passam
PADRAO = ["realizado"] * 5 + ["faltou"] + ["agendado"] * 3 + ["confirmado"] * 2 + ["cancelado"] * 4
TOTAL_DO_PACIENTE = 130

def do_medico_b(indice: int) -> bool:
    return indice % 4 == 0

def inserir_em_lote(linhas: list[tuple[int, int, int, str]], hora: int) -> None:
    with engine.begin() as conexao:
        for medico, paciente, dias_atras, situacao in linhas:
            inicio = local(hora, 0, dia(-dias_atras))
            conexao.execute(
                text(
                    "INSERT INTO appointments "
                    "(medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id, cancelado_em) "
                    "VALUES (:medico, :paciente, :inicio, :inicio + interval '30 minutes', :status, 'recepcao', "
                    ":medico, :cancelado_em)"
                ),
                {
                    "medico": medico,
                    "paciente": paciente,
                    "inicio": inicio,
                    "status": situacao,
                    "cancelado_em": inicio if situacao == "cancelado" else None,
                },
            )

@pytest.fixture
def historico_longo(agenda: dict[str, int]) -> dict[str, int]:
    # mais de uma página de 100, as cinco situações com os dois médicos, e um outro paciente que não pode entrar na conta
    linhas = [
        (agenda["outro_medico"] if do_medico_b(indice) else agenda["medico"], agenda["paciente"], indice + 1, PADRAO[indice % 15])
        for indice in range(TOTAL_DO_PACIENTE)
    ]
    inserir_em_lote(linhas, hora=10)
    inserir_em_lote(
        [(agenda["medico"], agenda["outro_paciente"], indice + 1, SITUACOES[indice % 5]) for indice in range(12)], hora=15
    )
    return agenda

def resumo(cliente: TestClient, paciente: int) -> dict[str, int]:
    resposta = cliente.get("/appointments/resumo", params={"paciente_id": paciente})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()

def lista_inteira(cliente: TestClient, paciente: int, situacao: Optional[str] = None) -> list[dict[str, object]]:
    itens: list[dict[str, object]] = []
    filtro: dict[str, object] = {"paciente_id": paciente, "limit": TAMANHO_DA_PAGINA}
    if situacao is not None:
        filtro["status"] = situacao
    while True:
        resposta = cliente.get("/appointments", params={**filtro, "offset": len(itens)})
        assert resposta.status_code == 200, resposta.text
        pagina = resposta.json()
        itens += pagina
        if len(pagina) < TAMANHO_DA_PAGINA:
            return itens

def conferir_contador_igual_a_lista(cliente: TestClient, paciente: int) -> dict[str, int]:
    contadores = resumo(cliente, paciente)
    for situacao in SITUACOES:
        listados = lista_inteira(cliente, paciente, situacao)
        assert contadores[situacao] == len(listados), situacao
        assert all(item["status"] == situacao for item in listados)
    assert sum(contadores.values()) == len(lista_inteira(cliente, paciente))
    assert len(set(contadores.values())) == len(SITUACOES)
    return contadores

def test_rota_do_resumo_vem_antes_de_qualquer_get_por_id_da_agenda() -> None:
    gets_da_agenda = [
        rota.path
        for rota in app.routes
        if isinstance(rota, APIRoute) and "GET" in rota.methods and rota.path.startswith("/appointments/")
    ]

    assert "/appointments/resumo" in gets_da_agenda
    posicao = gets_da_agenda.index("/appointments/resumo")
    assert [path for path in gets_da_agenda[:posicao] if "{" in path] == []

def test_resumo_responde_pela_rota_com_uma_chave_por_situacao(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    contadores = resumo(cliente_recepcionista, agenda["paciente"])

    assert set(contadores) == CHAVES_DO_RESUMO
    assert contadores == ZEROS

def test_contador_da_recepcao_e_igual_a_lista_filtrada_de_cada_situacao(
    historico_longo: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    contadores = conferir_contador_igual_a_lista(cliente_recepcionista, historico_longo["paciente"])

    assert sum(contadores.values()) == TOTAL_DO_PACIENTE

def test_contador_do_medico_a_e_igual_a_lista_filtrada_so_com_os_agendamentos_dele(
    historico_longo: dict[str, int], cliente_medico: TestClient
) -> None:
    contadores = conferir_contador_igual_a_lista(cliente_medico, historico_longo["paciente"])

    assert sum(contadores.values()) == len([indice for indice in range(TOTAL_DO_PACIENTE) if not do_medico_b(indice)])

def test_contador_do_medico_b_com_o_mesmo_paciente_e_igual_a_lista_filtrada_so_com_os_agendamentos_dele(
    historico_longo: dict[str, int],
    cliente_outro_medico: TestClient,
    cliente_medico: TestClient,
    cliente_recepcionista: TestClient,
) -> None:
    paciente = historico_longo["paciente"]

    contadores_do_b = conferir_contador_igual_a_lista(cliente_outro_medico, paciente)
    contadores_do_a = resumo(cliente_medico, paciente)
    da_recepcao = resumo(cliente_recepcionista, paciente)

    assert sum(contadores_do_b.values()) == len([indice for indice in range(TOTAL_DO_PACIENTE) if do_medico_b(indice)])
    assert all(item["medico_id"] == historico_longo["outro_medico"] for item in lista_inteira(cliente_outro_medico, paciente))
    assert {situacao: contadores_do_a[situacao] + contadores_do_b[situacao] for situacao in SITUACOES} == da_recepcao

def test_medico_sem_agendamento_com_o_paciente_ve_zeros(
    historico_longo: dict[str, int], cliente_outro_medico: TestClient, cliente_recepcionista: TestClient
) -> None:
    assert resumo(cliente_outro_medico, historico_longo["outro_paciente"]) == ZEROS
    assert sum(resumo(cliente_recepcionista, historico_longo["outro_paciente"]).values()) == 12

def test_paciente_inexistente_tem_zeros_sem_revelar(
    historico_longo: dict[str, int], cliente_recepcionista: TestClient, cliente_medico: TestClient
) -> None:
    assert resumo(cliente_recepcionista, 999_999) == ZEROS
    assert resumo(cliente_medico, 999_999) == ZEROS

def test_sem_paciente_responde_422(cliente_recepcionista: TestClient) -> None:
    assert cliente_recepcionista.get("/appointments/resumo").status_code == 422

@pytest.mark.parametrize("papel", ["cliente_paciente", "cliente_admin"])
def test_paciente_e_administrador_recebem_403(
    historico_longo: dict[str, int], request: pytest.FixtureRequest, papel: str
) -> None:
    cliente: TestClient = request.getfixturevalue(papel)

    resposta = cliente.get("/appointments/resumo", params={"paciente_id": historico_longo["paciente"]})

    assert (resposta.status_code, resposta.json()) == (403, CORPO_403)

def test_sem_sessao_responde_401(agenda: dict[str, int], client: TestClient) -> None:
    resposta = client.get("/appointments/resumo", params={"paciente_id": agenda["paciente"]})

    assert resposta.status_code == 401
