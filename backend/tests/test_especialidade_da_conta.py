import time
from concurrent.futures import ThreadPoolExecutor
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import BusinessRuleError
from app.models.enums import Papel
from app.schemas.admin import AdminUserCreate
from app.services.admin import MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA, AdminService, mensagem_especialidade_inativa
from tests.test_admin_contas import NOVO_MEDICO, consultar, criar_conta, detalhe
from tests.test_politicas import usuario

ESPERA_MAXIMA = 10

def inativar_especialidade(code: str) -> None:
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE specialties SET is_active = false WHERE code = :code"), {"code": code})

def esperar_alguem_bloqueado() -> None:
    limite = time.monotonic() + ESPERA_MAXIMA
    while consultar("SELECT count(*) FROM pg_locks WHERE NOT granted") == 0:
        assert time.monotonic() < limite, "a criação não esperou a trava da especialidade"
        time.sleep(0.05)

def contas_com_o_email(email: str) -> int:
    return consultar("SELECT count(*) FROM users WHERE lower(email) = :email", email=email.strip().lower())

def test_cria_o_medico_com_especialidade_criada_depois_e_devolve_o_nome(cliente_admin: TestClient) -> None:
    with engine.begin() as conexao:
        conexao.execute(text("INSERT INTO specialties (code, name) VALUES ('endocrinologia', 'Endocrinologia')"))

    resposta = cliente_admin.post("/admin/users", json={**NOVO_MEDICO, "specialty": "endocrinologia"})

    assert resposta.status_code == 201
    assert (resposta.json()["specialty"], resposta.json()["specialty_nome"]) == ("endocrinologia", "Endocrinologia")

def test_especialidade_nao_cadastrada_e_400_e_nada_e_gravado(cliente_admin: TestClient) -> None:
    resposta = cliente_admin.post("/admin/users", json={**NOVO_MEDICO, "specialty": "astrologia"})

    assert (resposta.status_code, detalhe(resposta)) == (400, MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA)
    assert contas_com_o_email(NOVO_MEDICO["email"]) == 0

def test_codigo_fora_do_formato_e_422(cliente_admin: TestClient) -> None:
    assert cliente_admin.post("/admin/users", json={**NOVO_MEDICO, "specialty": "Cardiologia"}).status_code == 422

def test_especialidade_inativa_na_criacao_e_409_com_o_nome_e_nada_e_gravado(cliente_admin: TestClient) -> None:
    inativar_especialidade("cardiologia")

    resposta = cliente_admin.post("/admin/users", json=NOVO_MEDICO)

    assert (resposta.status_code, detalhe(resposta)) == (409, mensagem_especialidade_inativa("Cardiologia"))
    assert "Ative a especialidade Cardiologia" in detalhe(resposta)
    assert contas_com_o_email(NOVO_MEDICO["email"]) == 0

def test_trocar_para_especialidade_inativa_e_409_e_a_conta_fica_como_estava(cliente_admin: TestClient) -> None:
    conta = criar_conta("medica@teste.com", Papel.MEDICO)
    inativar_especialidade("pediatria")

    resposta = cliente_admin.put(f"/admin/users/{conta}", json={"specialty": "pediatria"})
    inexistente = cliente_admin.put(f"/admin/users/{conta}", json={"specialty": "astrologia"})

    assert (resposta.status_code, detalhe(resposta)) == (409, mensagem_especialidade_inativa("Pediatria"))
    assert (inexistente.status_code, detalhe(inexistente)) == (400, MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA)
    assert consultar("SELECT specialty FROM users WHERE id = :id", id=conta) == "clinica_geral"

def test_editar_outro_campo_mantendo_a_especialidade_inativa_e_aceito(cliente_admin: TestClient) -> None:
    conta = criar_conta("medica.inativa@teste.com", Papel.MEDICO, ativa=False)
    inativar_especialidade("clinica_geral")

    resposta = cliente_admin.put(f"/admin/users/{conta}", json={"name": "Dra. Nova", "specialty": "clinica_geral"})

    assert resposta.status_code == 200
    assert (resposta.json()["name"], resposta.json()["specialty"]) == ("Dra. Nova", "clinica_geral")

def test_ativar_o_medico_de_especialidade_inativa_e_409_e_a_conta_segue_inativa(cliente_admin: TestClient) -> None:
    conta = criar_conta("medica.inativa@teste.com", Papel.MEDICO, ativa=False)
    inativar_especialidade("clinica_geral")

    resposta = cliente_admin.post(f"/admin/users/{conta}/ativar")

    assert (resposta.status_code, detalhe(resposta)) == (409, mensagem_especialidade_inativa("Clínica geral"))
    assert consultar("SELECT is_active FROM users WHERE id = :id", id=conta) is False

def test_inativar_o_medico_nao_depende_da_especialidade(cliente_admin: TestClient) -> None:
    conta = criar_conta("medica@teste.com", Papel.MEDICO)
    inativar_especialidade("clinica_geral")

    assert cliente_admin.post(f"/admin/users/{conta}/inativar").status_code == 200

def test_a_recepcao_ativa_sem_especialidade(cliente_admin: TestClient) -> None:
    conta = criar_conta("recepcao@teste.com", Papel.RECEPCIONISTA, ativa=False)

    assert cliente_admin.post(f"/admin/users/{conta}/ativar").status_code == 200

# a outra ponta da trava: quem inativa a especialidade segura a linha; a conta espera e enxerga a inativação já gravada
def test_a_criacao_espera_a_inativacao_em_curso_e_recebe_o_409(cliente_admin: TestClient) -> None:
    administrador = usuario(Papel.ADMINISTRADOR, user_id=consultar("SELECT id FROM users WHERE role = 'administrador'"))
    dados = AdminUserCreate(**NOVO_MEDICO)

    def criar() -> str:
        with SessionLocal() as db:
            try:
                AdminService(db).criar(dados, administrador)
                return "criada"
            except BusinessRuleError as erro:
                return str(erro)

    with engine.connect() as conexao, ThreadPoolExecutor(max_workers=1) as executor:
        transacao = conexao.begin()
        conexao.execute(text("SELECT 1 FROM specialties WHERE code = 'cardiologia' FOR UPDATE"))
        conexao.execute(text("UPDATE specialties SET is_active = false WHERE code = 'cardiologia'"))
        tentativa = executor.submit(criar)
        esperar_alguem_bloqueado()
        assert not tentativa.done()
        transacao.commit()
        resultado = tentativa.result(timeout=ESPERA_MAXIMA)

    assert resultado == mensagem_especialidade_inativa("Cardiologia")
    assert contas_com_o_email(NOVO_MEDICO["email"]) == 0
