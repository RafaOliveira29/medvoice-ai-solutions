import hashlib
from typing import Any, Iterator
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, event, text
from app.database import engine
from app.models.consultation import LAUDO_MAXIMO, Consultation

LIMITE_DO_TSVECTOR_EM_BYTES = 1_048_575

def inserir(conexao: Connection, tabela: str, **colunas: object) -> int:
    nomes = ", ".join(colunas)
    parametros = ", ".join(f":{nome}" for nome in colunas)
    return conexao.execute(
        text(f"INSERT INTO {tabela} ({nomes}) VALUES ({parametros}) RETURNING id"), colunas
    ).scalar_one()

@pytest.fixture
def prontuario() -> dict[str, int]:
    with engine.begin() as conexao:
        medico_id = inserir(
            conexao, "users", name="Médica", email="medica@teste.com", role="medico", specialty="clinica_geral", crm="000070-SP"
        )
        paciente_id = inserir(conexao, "patients", name="Paciente")
    return {"medico_id": medico_id, "paciente_id": paciente_id}

def inserir_consulta(prontuario: dict[str, int], **colunas: Any) -> int:
    with engine.begin() as conexao:
        return inserir(conexao, "consultations", **prontuario, **colunas)

def acha(consulta_id: int, termo: str) -> bool:
    with engine.connect() as conexao:
        return conexao.execute(
            text(
                "SELECT busca_tsv @@ plainto_tsquery('public.medvoice_pt', :termo) "
                "FROM consultations WHERE id = :id"
            ),
            {"id": consulta_id, "termo": termo},
        ).scalar_one()

def peso_acha(consulta_id: int, consulta_com_peso: str) -> bool:
    with engine.connect() as conexao:
        return conexao.execute(
            text(
                "SELECT busca_tsv @@ to_tsquery('public.medvoice_pt', :consulta) "
                "FROM consultations WHERE id = :id"
            ),
            {"id": consulta_id, "consulta": consulta_com_peso},
        ).scalar_one()

def palavras_unicas(quantidade: int) -> str:
    return " ".join(hashlib.md5(str(indice).encode()).hexdigest() for indice in range(quantidade))

def criar_paciente(cliente: TestClient) -> int:
    resposta = cliente.post("/patients/", json={"name": "Paciente da Busca", "email": "busca@teste.com"})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def test_criar_consulta_e_importar_laudo_continuam_funcionando_sem_expor_o_indice(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)

    criada = cliente_medico.post("/consultations/", json={"paciente_id": paciente_id})
    importada = cliente_medico.post(
        f"/patients/{paciente_id}/consultations/import",
        json={
            "titulo": "Laudo cardiológico",
            "clinica_origem": "Clínica Externa",
            "data_documento": "2019-03-15",
            "laudo": "Texto colado do documento de outra clínica.",
        },
    )

    assert criada.status_code == 201
    assert importada.status_code == 201
    assert "busca_tsv" not in criada.json()
    assert "busca_tsv" not in importada.json()
    assert acha(importada.json()["id"], "cardiologico")
    assert acha(importada.json()["id"], "colado")

@pytest.mark.parametrize(
    "termo",
    ["historia", "História", "HISTORIA", "coracao", "coração", "resfriado", "resfriados", "pos-operatorio"],
)
def test_acha_com_ou_sem_acento_e_pelo_radical(prontuario: dict[str, int], termo: str) -> None:
    consulta_id = inserir_consulta(
        prontuario, laudo="Paciente em pós-operatório, com história de resfriados e dor no coração."
    )

    assert acha(consulta_id, termo)

def test_nao_acha_pedaco_de_palavra(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(prontuario, laudo="A medida da pressão foi rápida.")

    assert not acha(consulta_id, "ida")

@pytest.mark.parametrize(
    "laudo",
    [
        "### Conduta\nRepouso relativo.",
        "### Conduta\r\nRepouso relativo.",
        "Repouso relativo.\n### Conduta",
        "### Identificação\nRepouso relativo.\n\n### Conduta\n",
    ],
    ids=["no_inicio", "com_crlf", "na_ultima_linha", "entre_secoes"],
)
def test_palavra_so_no_cabecalho_nao_acha_e_o_corpo_continua_indexado(prontuario: dict[str, int], laudo: str) -> None:
    consulta_id = inserir_consulta(prontuario, laudo=laudo)

    assert not acha(consulta_id, "conduta")
    assert acha(consulta_id, "repouso")

@pytest.mark.parametrize(
    "laudo",
    [
        "### Conduta\nConduta expectante, com repouso.",
        "Conduta: repouso relativo, sem cabeçalho de seção.",
        "Texto ### Conduta no meio da linha.",
    ],
    ids=["cabecalho_e_corpo", "documento_sem_cabecalho", "marcador_no_meio_da_linha"],
)
def test_palavra_no_corpo_acha(prontuario: dict[str, int], laudo: str) -> None:
    consulta_id = inserir_consulta(prontuario, laudo=laudo)

    assert acha(consulta_id, "conduta")

def test_editar_o_laudo_reindexa_sem_codigo_de_aplicacao(cliente_medico: TestClient) -> None:
    consulta_id = cliente_medico.post("/consultations/", json={"paciente_id": criar_paciente(cliente_medico)}).json()["id"]

    primeira = cliente_medico.put(f"/consultations/{consulta_id}", json={"laudo": "Queixa de enxaqueca."})
    assert primeira.status_code == 200
    assert acha(consulta_id, "enxaqueca")

    segunda = cliente_medico.put(f"/consultations/{consulta_id}", json={"laudo": "Queixa de lombalgia."})
    assert segunda.status_code == 200
    assert acha(consulta_id, "lombalgia")
    assert not acha(consulta_id, "enxaqueca")

def test_transcricao_fica_fora_do_indice(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(prontuario, laudo="Texto revisado pelo médico.", transcricao="futebol de domingo")

    assert not acha(consulta_id, "futebol")

def test_consulta_sem_laudo_nao_acha_nada(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(prontuario)

    assert not acha(consulta_id, "paciente")

def test_titulo_laudo_e_clinica_entram_com_os_seus_pesos(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(
        prontuario,
        origem="importado",
        titulo="Ecocardiograma",
        clinica_origem="Hospital Modelo",
        laudo="Paciente com palpitação.",
        data_documento="2019-03-15",
    )

    assert peso_acha(consulta_id, "ecocardiograma:A")
    assert peso_acha(consulta_id, "palpitação:B")
    assert peso_acha(consulta_id, "hospital:C")
    assert not peso_acha(consulta_id, "palpitação:A")

def test_acima_do_teto_o_laudo_fica_gravado_inteiro_e_o_excedente_nao_entra_na_busca(prontuario: dict[str, int]) -> None:
    laudo = "cefaleia " + "x" * LAUDO_MAXIMO + " lombalgia"

    consulta_id = inserir_consulta(prontuario, laudo=laudo)

    with engine.connect() as conexao:
        gravado = conexao.execute(
            text("SELECT length(laudo) FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).scalar_one()
    assert gravado == len(laudo)
    assert acha(consulta_id, "cefaleia")
    assert not acha(consulta_id, "lombalgia")

def test_texto_que_estouraria_o_tsvector_nao_impede_a_gravacao(prontuario: dict[str, int]) -> None:
    laudo = palavras_unicas(50_000)

    consulta_id = inserir_consulta(prontuario, laudo=laudo)

    with engine.connect() as conexao:
        gravado, tamanho_do_indice = conexao.execute(
            text("SELECT length(laudo), pg_column_size(busca_tsv) FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).one()
    assert gravado == len(laudo)
    assert tamanho_do_indice < LIMITE_DO_TSVECTOR_EM_BYTES

def test_o_indice_serve_a_busca(prontuario: dict[str, int]) -> None:
    inserir_consulta(prontuario, laudo="Queixa de enxaqueca.")

    with engine.begin() as conexao:
        # com poucas linhas o planejador prefere ler a tabela: desligar a leitura sequencial prova que o índice serve à consulta
        conexao.execute(text("SET LOCAL enable_seqscan = off"))
        plano = conexao.execute(
            text(
                "EXPLAIN (COSTS OFF) SELECT id FROM consultations "
                "WHERE busca_tsv @@ plainto_tsquery('public.medvoice_pt', 'enxaqueca')"
            )
        ).scalars().all()

    assert any("Bitmap Index Scan on ix_consultations_busca" in linha for linha in plano)

def test_a_expressao_do_modelo_e_a_mesma_da_revisao(prontuario: dict[str, int]) -> None:
    inserir_consulta(prontuario, laudo="### Conduta\nRepouso relativo.")
    inserir_consulta(
        prontuario,
        origem="importado",
        titulo="Ecocardiograma",
        clinica_origem="Hospital Modelo",
        laudo="cefaleia " + "x" * LAUDO_MAXIMO + " lombalgia",
        data_documento="2019-03-15",
    )
    expressao = Consultation.__table__.c.busca_tsv.computed.sqltext

    with engine.connect() as conexao:
        diferentes = conexao.execute(
            text(f"SELECT count(*) FROM consultations WHERE busca_tsv IS DISTINCT FROM ({expressao})")
        ).scalar_one()

    assert diferentes == 0

def test_o_trecho_marca_a_palavra_no_laudo_original_com_acento(prontuario: dict[str, int]) -> None:
    consulta_id = inserir_consulta(prontuario, laudo="Relato de dor no coração há dois dias.")

    with engine.connect() as conexao:
        trecho = conexao.execute(
            text(
                "SELECT ts_headline('public.medvoice_pt', laudo, plainto_tsquery('public.medvoice_pt', 'coracao'), "
                "'StartSel=[[, StopSel=]]') FROM consultations WHERE id = :id"
            ),
            {"id": consulta_id},
        ).scalar_one()

    assert "[[coração]]" in trecho

@pytest.fixture
def consultas_a_banco() -> Iterator[list[str]]:
    comandos: list[str] = []

    def guardar(conexao: Any, cursor: Any, comando: str, parametros: Any, contexto: Any, varios: bool) -> None:
        comandos.append(comando)

    event.listen(engine, "before_cursor_execute", guardar)
    yield comandos
    event.remove(engine, "before_cursor_execute", guardar)

def test_listar_e_abrir_consulta_nao_trazem_o_indice(cliente_medico: TestClient, consultas_a_banco: list[str]) -> None:
    consulta_id = cliente_medico.post("/consultations/", json={"paciente_id": criar_paciente(cliente_medico)}).json()["id"]
    consultas_a_banco.clear()

    lista = cliente_medico.get("/consultations/")
    detalhe = cliente_medico.get(f"/consultations/{consulta_id}")

    assert lista.status_code == 200
    assert detalhe.status_code == 200
    assert consultas_a_banco
    assert not [comando for comando in consultas_a_banco if "busca_tsv" in comando]
