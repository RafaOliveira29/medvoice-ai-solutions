from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, time
from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from app.database import SessionLocal, engine
from app.models.consultation import Consultation
from app.utils.datetime import combinar

ROTA = "/patients/busca"

def criar_paciente(cliente: TestClient, nome: str) -> int:
    resposta = cliente.post("/patients/", json={"name": nome})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def buscar(cliente: TestClient, **parametros: Any) -> dict[str, Any]:
    resposta = cliente.get(ROTA, params=parametros)
    assert resposta.status_code == 200, resposta.text
    return resposta.json()

def nomes(corpo: dict[str, Any]) -> list[str]:
    return [linha["name"] for linha in corpo["resultados"]]

def criar_consultas(cliente_medico: TestClient, patient_id: int, dias: list[int]) -> None:
    medico_id = cliente_medico.get("/auth/me").json()["id"]
    with SessionLocal() as db:
        for dia in dias:
            db.add(Consultation(paciente_id=patient_id, medico_id=medico_id, data=combinar(date(2024, 5, dia), time(9))))
        db.commit()

@contextmanager
def comandos_no_banco() -> Iterator[list[str]]:
    comandos: list[str] = []

    def registrar(conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool) -> None:
        comandos.append(statement)

    event.listen(engine, "before_cursor_execute", registrar)
    try:
        yield comandos
    finally:
        event.remove(engine, "before_cursor_execute", registrar)

def test_sem_pacientes_responde_total_zero(cliente_medico: TestClient) -> None:
    assert buscar(cliente_medico) == {"total": 0, "resultados": []}

def test_ordem_alfabetica_e_paginas_sem_repetir_com_o_total_fixo(cliente_medico: TestClient) -> None:
    carla = criar_paciente(cliente_medico, "Carla Dias")
    primeira_ana = criar_paciente(cliente_medico, "Ana Souza")
    bruno = criar_paciente(cliente_medico, "Bruno Lima")
    segunda_ana = criar_paciente(cliente_medico, "Ana Souza")

    paginas = [buscar(cliente_medico, limit=2, offset=offset) for offset in (0, 2)]

    assert [pagina["total"] for pagina in paginas] == [4, 4]
    ids = [linha["id"] for pagina in paginas for linha in pagina["resultados"]]
    assert ids == [primeira_ana, segunda_ana, bruno, carla]

def test_busca_parte_do_nome_sem_diferenciar_maiusculas(cliente_medico: TestClient) -> None:
    for nome in ("Helena Prado", "Bruno Lima", "Marcelo Helender"):
        criar_paciente(cliente_medico, nome)

    corpo = buscar(cliente_medico, termo="HEL")

    assert corpo["total"] == 2
    assert nomes(corpo) == ["Helena Prado", "Marcelo Helender"]

def test_busca_diferencia_acentos_como_o_filtro_anterior_da_tela(cliente_medico: TestClient) -> None:
    criar_paciente(cliente_medico, "João Silva")

    assert buscar(cliente_medico, termo="joao")["total"] == 0
    assert nomes(buscar(cliente_medico, termo="joão")) == ["João Silva"]

@pytest.mark.parametrize(
    "termo, esperado",
    [("a%s", "Ana%Souza"), ("a_s", "Ana_Souza"), ("a\\s", "Ana\\Souza")],
    ids=["porcentagem", "sublinhado", "barra-invertida"],
)
def test_curinga_do_like_no_termo_e_texto_literal(cliente_medico: TestClient, termo: str, esperado: str) -> None:
    for nome in ("Ana Souza", "Ana%Souza", "Ana_Souza", "Ana\\Souza"):
        criar_paciente(cliente_medico, nome)

    corpo = buscar(cliente_medico, termo=termo)

    assert (corpo["total"], nomes(corpo)) == (1, [esperado])

def test_termo_em_branco_traz_todos(cliente_medico: TestClient) -> None:
    criar_paciente(cliente_medico, "Helena Prado")
    criar_paciente(cliente_medico, "Bruno Lima")

    assert buscar(cliente_medico, termo="   ")["total"] == 2

def test_termo_com_espacos_nas_pontas_busca_o_nome(cliente_medico: TestClient) -> None:
    criar_paciente(cliente_medico, "Helena Prado")
    criar_paciente(cliente_medico, "Bruno Lima")

    assert nomes(buscar(cliente_medico, termo="  helena ")) == ["Helena Prado"]

def test_limite_padrao_e_20(cliente_medico: TestClient) -> None:
    for numero in range(21):
        criar_paciente(cliente_medico, f"Paciente {numero:02d}")

    corpo = buscar(cliente_medico)

    assert (corpo["total"], len(corpo["resultados"])) == (21, 20)

@pytest.mark.parametrize(
    "parametros",
    [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"offset": 1_000_001}, {"termo": "a" * 101}],
    ids=["limite-zero", "limite-acima-de-100", "offset-negativo", "offset-acima-do-teto", "termo-acima-de-100"],
)
def test_parametro_fora_da_faixa_responde_422(cliente_medico: TestClient, parametros: dict[str, Any]) -> None:
    assert cliente_medico.get(ROTA, params=parametros).status_code == 422

def test_offset_alem_do_fim_e_no_teto_mantem_o_total(cliente_medico: TestClient) -> None:
    criar_paciente(cliente_medico, "Helena Prado")

    assert buscar(cliente_medico, offset=1) == {"total": 1, "resultados": []}
    assert buscar(cliente_medico, offset=1_000_000) == {"total": 1, "resultados": []}

def test_limite_no_teto_responde_200(cliente_medico: TestClient) -> None:
    criar_paciente(cliente_medico, "Helena Prado")

    assert buscar(cliente_medico, limit=100)["total"] == 1

def test_recepcao_ve_a_mesma_lista_do_medico(cliente_medico: TestClient, cliente_recepcionista: TestClient) -> None:
    criar_paciente(cliente_recepcionista, "Helena Prado")
    criar_paciente(cliente_medico, "Bruno Lima")

    assert buscar(cliente_recepcionista, termo="a") == buscar(cliente_medico, termo="a")
    assert buscar(cliente_recepcionista)["total"] == 2

def test_paciente_recebe_403(cliente_medico: TestClient, cliente_paciente: TestClient) -> None:
    criar_paciente(cliente_medico, "Helena Prado")

    assert cliente_paciente.get(ROTA).status_code == 403

def test_linha_traz_a_contagem_sem_o_laudo_importado(cliente_medico: TestClient) -> None:
    patient_id = criar_paciente(cliente_medico, "Paciente Contagem")
    criar_consultas(cliente_medico, patient_id, [10, 12])
    importado = {
        "titulo": "Laudo externo",
        "clinica_origem": "Clínica Externa",
        "data_documento": "2026-01-15",
        "laudo": "Laudo emitido por outra clínica.",
    }
    assert cliente_medico.post(f"/patients/{patient_id}/consultations/import", json=importado).status_code == 201

    linha = buscar(cliente_medico)["resultados"][0]

    assert linha["consultation_count"] == 2
    assert linha["last_consultation_date"].startswith("2024-05-12")
    assert "consultas" not in linha

def test_numero_de_comandos_no_banco_nao_cresce_com_a_pagina(cliente_medico: TestClient) -> None:
    criar_consultas(cliente_medico, criar_paciente(cliente_medico, "Paciente 0"), [10, 11])
    with comandos_no_banco() as com_um:
        buscar(cliente_medico)
    for numero in range(1, 5):
        criar_consultas(cliente_medico, criar_paciente(cliente_medico, f"Paciente {numero}"), [10, 11])

    with comandos_no_banco() as com_cinco:
        corpo = buscar(cliente_medico)

    assert [linha["consultation_count"] for linha in corpo["resultados"]] == [2, 2, 2, 2, 2]
    assert sum("FROM consultations" in comando for comando in com_cinco) == 1
    assert len(com_cinco) == len(com_um)
    assert not any("laudo" in comando for comando in com_cinco)
