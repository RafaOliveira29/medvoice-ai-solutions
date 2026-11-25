import time
from concurrent.futures import ThreadPoolExecutor
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import BusinessRuleError, ForbiddenError, InvalidDataError
from app.models.enums import Papel
from app.models.specialty import Specialty
from app.repositories.specialty import SpecialtyRepository
from app.schemas.admin import AdminUserCreate
from app.schemas.specialty import SpecialtyWrite
from app.services.admin import MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA, AdminService
from app.services.specialty import (
    MENSAGEM_EM_USO,
    MENSAGEM_NAO_ENCONTRADA,
    MENSAGEM_NOME_EM_USO,
    SpecialtyService,
    mensagem_com_medicos_ativos,
)
from app.utils.codigo import codigo_do_nome
from tests.test_admin_contas import NOVO_MEDICO, consultar, criar_conta, detalhe
from tests.test_politicas import usuario

ESPERA_MAXIMA = 10
CHAVES = {"code", "name", "is_active", "medicos_ativos", "medicos"}

def administrador() -> object:
    return usuario(Papel.ADMINISTRADOR, user_id=consultar("SELECT id FROM users WHERE role = 'administrador'"))

def esperar_alguem_bloqueado() -> None:
    limite = time.monotonic() + ESPERA_MAXIMA
    while consultar("SELECT count(*) FROM pg_locks WHERE NOT granted") == 0:
        assert time.monotonic() < limite, "ninguém esperou a trava da especialidade"
        time.sleep(0.05)

def situacao(code: str) -> bool:
    return consultar("SELECT is_active FROM specialties WHERE code = :code", code=code)

def total() -> int:
    return consultar("SELECT count(*) FROM specialties")

@pytest.mark.parametrize(
    ("nome", "codigo"),
    [
        ("Clínica Geral", "clinica_geral"),
        ("  Medicina do Esporte ", "medicina_do_esporte"),
        ("Otorrino-laringologia (adulto)", "otorrino_laringologia_adulto"),
        ("Endocrinologia e Metabologia Pediátrica", "endocrinologia_e_metabologia_p"),
        ("Medicina Intensiva e de Urgência Adulto", "medicina_intensiva_e_de_urgenc"),
        ("Clínica   _  Médica__", "clinica_medica"),
        ("Cirurgia Plástica Reparadoras Estéticas", "cirurgia_plastica_reparadoras"),
        ("!!!", ""),
    ],
)
def test_o_codigo_nasce_do_nome_sem_acento_em_snake_case_e_ate_30(nome: str, codigo: str) -> None:
    assert codigo_do_nome(nome) == codigo

def test_lista_por_nome_com_os_medicos_ativos_e_o_total(cliente_admin: TestClient) -> None:
    criar_conta("cardio@teste.com", Papel.MEDICO, crm="000501-SP")
    criar_conta("cardio.inativo@teste.com", Papel.MEDICO, ativa=False, crm="000502-SP")
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET specialty = 'cardiologia' WHERE email LIKE 'cardio%'"))

    resposta = cliente_admin.get("/admin/especialidades")

    corpo = resposta.json()
    assert resposta.status_code == 200
    assert all(set(item) == CHAVES for item in corpo)
    assert [item["name"] for item in corpo] == [
        "Cardiologia", "Clínica geral", "Dermatologia", "Ginecologia", "Neurologia", "Ortopedia", "Pediatria", "Psiquiatria",
    ]
    assert corpo[0] == {"code": "cardiologia", "name": "Cardiologia", "is_active": True, "medicos_ativos": 1, "medicos": 2}
    assert (corpo[1]["medicos_ativos"], corpo[1]["medicos"]) == (0, 0)

def test_cria_ativa_com_o_codigo_do_nome(cliente_admin: TestClient) -> None:
    resposta = cliente_admin.post("/admin/especialidades", json={"name": "  Endocrinologia  "})

    assert resposta.status_code == 201
    assert resposta.json() == {
        "code": "endocrinologia", "name": "Endocrinologia", "is_active": True, "medicos_ativos": 0, "medicos": 0,
    }
    assert total() == 9

@pytest.mark.parametrize("nome", ["CARDIOLOGIA", "Clinica geral", "Clínica  Geral!"], ids=["caixa", "acento", "simbolos"])
def test_nome_repetido_ou_com_o_mesmo_codigo_e_409_e_nada_e_gravado(cliente_admin: TestClient, nome: str) -> None:
    resposta = cliente_admin.post("/admin/especialidades", json={"name": nome})

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_NOME_EM_USO)
    assert total() == 8

@pytest.mark.parametrize(
    "corpo",
    [{"name": "!!!"}, {"name": "A"}, {"name": "x" * 61}, {}, {"name": "Nefrologia", "code": "nefro"}],
    ids=["vira-codigo-vazio", "curto", "longo", "sem-nome", "codigo-no-corpo"],
)
def test_nome_fora_da_regra_e_422(cliente_admin: TestClient, corpo: dict[str, object]) -> None:
    assert cliente_admin.post("/admin/especialidades", json=corpo).status_code == 422
    assert total() == 8

def test_renomeia_sem_trocar_o_codigo_e_o_medico_ve_o_nome_novo(
    cliente_admin: TestClient, cliente_paciente: TestClient
) -> None:
    criar_conta("medica@teste.com", Papel.MEDICO)

    resposta = cliente_admin.put("/admin/especialidades/clinica_geral", json={"name": "Clínica médica"})
    caixa = cliente_admin.put("/admin/especialidades/clinica_geral", json={"name": "CLÍNICA MÉDICA"})

    assert (resposta.status_code, resposta.json()["code"], resposta.json()["name"]) == (200, "clinica_geral", "Clínica médica")
    assert caixa.status_code == 200
    assert [medico["specialty_nome"] for medico in cliente_paciente.get("/doctors").json()] == ["CLÍNICA MÉDICA"]

def test_renomear_para_o_nome_de_outra_e_409_e_a_inexistente_e_404(cliente_admin: TestClient) -> None:
    repetido = cliente_admin.put("/admin/especialidades/pediatria", json={"name": "cardiologia"})
    inexistente = cliente_admin.put("/admin/especialidades/astrologia", json={"name": "Astrologia"})

    assert (repetido.status_code, detalhe(repetido)) == (409, MENSAGEM_NOME_EM_USO)
    assert (inexistente.status_code, detalhe(inexistente)) == (404, MENSAGEM_NAO_ENCONTRADA)
    assert consultar("SELECT name FROM specialties WHERE code = 'pediatria'") == "Pediatria"

def test_inativar_com_medico_ativo_e_409_com_a_contagem(cliente_admin: TestClient) -> None:
    criar_conta("medica@teste.com", Papel.MEDICO)

    resposta = cliente_admin.post("/admin/especialidades/clinica_geral/inativar")

    assert (resposta.status_code, detalhe(resposta)) == (409, mensagem_com_medicos_ativos(1))
    assert situacao("clinica_geral") is True

def test_inativa_com_so_medico_inativo_some_da_lista_de_medicos_e_ativa_de_novo(
    cliente_admin: TestClient, cliente_paciente: TestClient
) -> None:
    criar_conta("medica.inativa@teste.com", Papel.MEDICO, ativa=False)

    inativada = cliente_admin.post("/admin/especialidades/clinica_geral/inativar")
    de_novo = cliente_admin.post("/admin/especialidades/clinica_geral/inativar")
    ativada = cliente_admin.post("/admin/especialidades/clinica_geral/ativar")

    assert (inativada.status_code, inativada.json()["is_active"], inativada.json()["medicos"]) == (200, False, 1)
    assert de_novo.status_code == 200
    assert (ativada.status_code, ativada.json()["is_active"]) == (200, True)
    assert cliente_paciente.get("/doctors").json() == []

def test_exclui_a_sem_uso_e_recusa_a_usada_ate_por_conta_inativa(cliente_admin: TestClient) -> None:
    criar_conta("medica.inativa@teste.com", Papel.MEDICO, ativa=False)

    livre = cliente_admin.delete("/admin/especialidades/psiquiatria")
    usada = cliente_admin.delete("/admin/especialidades/clinica_geral")
    inexistente = cliente_admin.delete("/admin/especialidades/psiquiatria")

    assert livre.status_code == 204
    assert (usada.status_code, detalhe(usada)) == (409, MENSAGEM_EM_USO)
    assert (inexistente.status_code, detalhe(inexistente)) == (404, MENSAGEM_NAO_ENCONTRADA)
    assert total() == 7

def test_codigo_fora_do_formato_na_url_e_422(cliente_admin: TestClient) -> None:
    assert cliente_admin.post("/admin/especialidades/Clinica-Geral/inativar").status_code == 422

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE])
def test_o_service_recusa_quem_nao_e_administrador_mesmo_sem_a_rota(papel: Papel) -> None:
    quem = usuario(papel, patient_id=1)
    with SessionLocal() as db:
        servico = SpecialtyService(db)
        chamadas = (
            lambda: servico.listar(quem),
            lambda: servico.criar(SpecialtyWrite(name="Nefrologia"), quem),
            lambda: servico.renomear("cardiologia", SpecialtyWrite(name="Nefrologia"), quem),
            lambda: servico.inativar("psiquiatria", quem),
            lambda: servico.ativar("psiquiatria", quem),
            lambda: servico.excluir("psiquiatria", quem),
        )
        for chamada in chamadas:
            with pytest.raises(ForbiddenError):
                chamada()
    assert (total(), situacao("psiquiatria")) == (8, True)

def test_sem_sessao_e_401(client: TestClient) -> None:
    assert client.get("/admin/especialidades").status_code == 401

def test_a_inativacao_espera_a_conta_em_gravacao_e_conta_o_medico_novo(cliente_admin: TestClient) -> None:
    quem = administrador()

    def inativar() -> str:
        with SessionLocal() as db:
            try:
                SpecialtyService(db).inativar("cardiologia", quem)
                return "inativada"
            except BusinessRuleError as erro:
                return str(erro)

    with SessionLocal() as db, ThreadPoolExecutor(max_workers=1) as executor:
        servico = AdminService(db)
        servico._exigir_especialidade_ativa("cardiologia")
        tentativa = executor.submit(inativar)
        esperar_alguem_bloqueado()
        assert not tentativa.done()
        servico.criar(AdminUserCreate(**NOVO_MEDICO), quem)
        resultado = tentativa.result(timeout=ESPERA_MAXIMA)

    assert resultado == mensagem_com_medicos_ativos(1)
    assert situacao("cardiologia") is True

def test_a_exclusao_espera_a_conta_em_gravacao_e_recusa(cliente_admin: TestClient) -> None:
    quem = administrador()

    def excluir() -> str:
        with SessionLocal() as db:
            try:
                SpecialtyService(db).excluir("cardiologia", quem)
                return "excluida"
            except BusinessRuleError as erro:
                return str(erro)

    with SessionLocal() as db, ThreadPoolExecutor(max_workers=1) as executor:
        servico = AdminService(db)
        servico._exigir_especialidade_ativa("cardiologia")
        tentativa = executor.submit(excluir)
        esperar_alguem_bloqueado()
        servico.criar(AdminUserCreate(**NOVO_MEDICO), quem)
        resultado = tentativa.result(timeout=ESPERA_MAXIMA)

    assert resultado == MENSAGEM_EM_USO
    assert total() == 8

def test_a_fk_na_corrida_da_conta_responde_400_como_o_caminho_normal(
    monkeypatch: pytest.MonkeyPatch, cliente_admin: TestClient
) -> None:
    # simula a especialidade apagada entre a conferência e o INSERT: a conferência passa, e a FK decide
    monkeypatch.setattr(
        SpecialtyRepository, "travar_para_uso", lambda self, code: Specialty(code=code, name="Sumida", is_active=True)
    )

    with SessionLocal() as db, pytest.raises(InvalidDataError) as erro:
        AdminService(db).criar(AdminUserCreate(**{**NOVO_MEDICO, "specialty": "sumida"}), administrador())

    assert str(erro.value) == MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA
    assert consultar("SELECT count(*) FROM users WHERE role = 'medico'") == 0
