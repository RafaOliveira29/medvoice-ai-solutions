import re
import secrets
from dataclasses import dataclass, field
from typing import Any, Optional
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.config import settings
from app.database import SessionLocal, engine
from app.exceptions import ForbiddenError
from app.models.enums import Papel, TipoToken
from app.models.user import User
from app.repositories.user import UserRepository
from app.services import admin as admin_service
from app.services.admin import (
    MENSAGEM_CONFIRMACAO,
    MENSAGEM_CONTA_DE_ADMINISTRADOR,
    MENSAGEM_CONTA_INATIVA,
    MENSAGEM_CRM_EM_USO,
    MENSAGEM_CRM_FORA_DO_MEDICO,
    MENSAGEM_EMAIL_EM_USO,
    MENSAGEM_JA_TEM_SENHA,
    MENSAGEM_LIMITE_DE_LINKS,
    MENSAGEM_MEDICO_SEM_CRM,
    MENSAGEM_SO_EQUIPE,
    MENSAGEM_TEM_REGISTROS,
    AdminService,
)
from app.services.auth_token import MENSAGEM_USUARIO_NAO_ENCONTRADO
from app.services.email.base import BaseEmailService
from app.utils.security import gerar_token, hash_senha, hash_token
from tests.test_politicas import usuario

ENDERECO_DO_FRONT = "http://front.teste:4200"
CAMPOS_DA_RESPOSTA = {
    "id", "name", "email", "role", "specialty", "specialty_nome", "crm", "duracao_consulta_min", "is_active", "tem_senha", "sem_horario", "created_at",
}
NOVO_MEDICO = {
    "name": "Dr. Paulo Lima", "email": "Paulo.Lima@Clinica.com ", "role": "medico",
    "specialty": "cardiologia", "crm": "345678-sp",
}

@dataclass
class EmailFalso(BaseEmailService):
    enviados: list[tuple[str, str, str]] = field(default_factory=list, repr=False)

    def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
        self.enviados.append((destinatario, assunto, corpo))
        return True

    def token(self, indice: int) -> str:
        return re.search(r"/redefinir-senha/(\S+)", self.enviados[indice][2]).group(1)

@pytest.fixture
def email_falso(monkeypatch: pytest.MonkeyPatch) -> EmailFalso:
    falso = EmailFalso()
    monkeypatch.setattr(admin_service, "get_email_service", lambda: falso)
    monkeypatch.setattr(settings, "FRONTEND_URL", ENDERECO_DO_FRONT)
    # o backend/.env da demo pode ligar a exposição: o padrão do sistema é desligada
    monkeypatch.setattr(settings, "EXPOR_LINK_ACESSO", False)
    return falso

def criar_conta(
    email: str, papel: Papel, senha: Optional[str] = None, ativa: bool = True, crm: str = "000500-SP"
) -> int:
    dados_de_medico = {"crm": crm, "specialty": "clinica_geral"} if papel is Papel.MEDICO else {}
    with SessionLocal() as db:
        return UserRepository(db).create(
            User(
                name=f"Conta {papel.value}",
                email=email,
                role=papel,
                password_hash=hash_senha(senha) if senha else None,
                is_active=ativa,
                **dados_de_medico,
            )
        ).id

def consultar(comando_sql: str, **parametros: object) -> Any:
    with engine.connect() as conexao:
        return conexao.execute(text(comando_sql), parametros).scalar_one()

def id_da_conta(email: str) -> int:
    return consultar("SELECT id FROM users WHERE email = :email", email=email)

def detalhe(resposta: Any) -> str:
    return resposta.json()["detail"]

def entrar(client: TestClient, email: str, senha: str) -> int:
    return client.post("/auth/login", data={"username": email, "password": senha}).status_code

def test_lista_todas_as_contas_com_filtros_e_sem_dado_de_senha(
    cliente_admin: TestClient, cliente_medico: TestClient, cliente_paciente: TestClient
) -> None:
    criar_conta("recepcao.inativa@teste.com", Papel.RECEPCIONISTA, ativa=False)

    todas = cliente_admin.get("/admin/users").json()
    medicos = cliente_admin.get("/admin/users?role=medico").json()
    inativas = cliente_admin.get("/admin/users?ativo=false").json()

    assert {conta["role"] for conta in todas} == {"administrador", "medico", "paciente", "recepcionista"}
    assert all(set(conta) == CAMPOS_DA_RESPOSTA for conta in todas)
    assert all(conta["tem_senha"] for conta in todas if conta["email"] != "recepcao.inativa@teste.com")
    assert [conta["role"] for conta in medicos] == ["medico"]
    assert [(conta["email"], conta["is_active"], conta["tem_senha"]) for conta in inativas] == [
        ("recepcao.inativa@teste.com", False, False)
    ]

def test_ve_uma_conta_por_id_e_o_inexistente_e_404(cliente_admin: TestClient) -> None:
    conta = criar_conta("medico.x@teste.com", Papel.MEDICO)

    resposta = cliente_admin.get(f"/admin/users/{conta}")
    inexistente = cliente_admin.get("/admin/users/999999")

    assert resposta.status_code == 200
    assert resposta.json()["crm"] == "000500-SP"
    assert inexistente.status_code == 404
    assert detalhe(inexistente) == MENSAGEM_USUARIO_NAO_ENCONTRADO

def test_cria_o_medico_sem_senha_com_email_e_crm_normalizados(cliente_admin: TestClient) -> None:
    resposta = cliente_admin.post("/admin/users", json=NOVO_MEDICO)

    corpo = resposta.json()
    hash_gravado = consultar("SELECT password_hash FROM users WHERE id = :id", id=corpo["id"])
    assert resposta.status_code == 201
    assert set(corpo) == CAMPOS_DA_RESPOSTA
    assert (corpo["email"], corpo["crm"], corpo["role"]) == ("paulo.lima@clinica.com", "345678-SP", "medico")
    assert (corpo["is_active"], corpo["tem_senha"], corpo["duracao_consulta_min"]) == (True, False, 30)
    assert hash_gravado is None

def test_cria_a_recepcao_sem_crm(cliente_admin: TestClient) -> None:
    resposta = cliente_admin.post(
        "/admin/users", json={"name": "Ana Recepção", "email": "ana@clinica.com", "role": "recepcionista"}
    )

    assert resposta.status_code == 201
    assert (resposta.json()["crm"], resposta.json()["specialty"]) == (None, None)

@pytest.mark.parametrize(
    ("corpo", "mensagem"),
    [
        ({**NOVO_MEDICO, "role": "paciente"}, MENSAGEM_SO_EQUIPE),
        ({**NOVO_MEDICO, "role": "administrador", "crm": None, "specialty": None}, MENSAGEM_SO_EQUIPE),
        ({**NOVO_MEDICO, "crm": None}, MENSAGEM_MEDICO_SEM_CRM),
        ({**NOVO_MEDICO, "specialty": None}, MENSAGEM_MEDICO_SEM_CRM),
        ({**NOVO_MEDICO, "role": "recepcionista"}, MENSAGEM_CRM_FORA_DO_MEDICO),
    ],
    ids=["paciente", "administrador", "medico-sem-crm", "medico-sem-especialidade", "recepcao-com-crm"],
)
def test_criacao_fora_da_regra_e_400_e_nada_e_gravado(
    cliente_admin: TestClient, corpo: dict[str, object], mensagem: str
) -> None:
    antes = consultar("SELECT count(*) FROM users")

    resposta = cliente_admin.post("/admin/users", json=corpo)

    assert resposta.status_code == 400
    assert detalhe(resposta) == mensagem
    assert consultar("SELECT count(*) FROM users") == antes

@pytest.mark.parametrize(
    "corpo",
    [{**NOVO_MEDICO, "email": "sem-arroba"}, {**NOVO_MEDICO, "crm": "CRM 12"}, {**NOVO_MEDICO, "duracao_consulta_min": 0}],
    ids=["email", "crm", "duracao"],
)
def test_formato_invalido_e_422(cliente_admin: TestClient, corpo: dict[str, object]) -> None:
    assert cliente_admin.post("/admin/users", json=corpo).status_code == 422

def test_email_ou_crm_de_outra_conta_e_409(cliente_admin: TestClient) -> None:
    criar_conta("paulo.lima@clinica.com", Papel.PACIENTE)
    criar_conta("outro.medico@teste.com", Papel.MEDICO, crm="345678-SP")

    email_repetido = cliente_admin.post("/admin/users", json={**NOVO_MEDICO, "crm": "999999-SP"})
    crm_repetido = cliente_admin.post("/admin/users", json={**NOVO_MEDICO, "email": "novo@clinica.com"})

    assert (email_repetido.status_code, detalhe(email_repetido)) == (409, MENSAGEM_EMAIL_EM_USO)
    assert (crm_repetido.status_code, detalhe(crm_repetido)) == (409, MENSAGEM_CRM_EM_USO)

def test_edita_a_conta_da_equipe_e_o_papel_no_corpo_e_ignorado(cliente_admin: TestClient) -> None:
    conta = criar_conta("medico.x@teste.com", Papel.MEDICO)

    resposta = cliente_admin.put(
        f"/admin/users/{conta}",
        json={"name": "Dra. Nova", "email": "Nova@Teste.com", "crm": "111222-rj", "role": "administrador", "name_x": 1},
    )

    corpo = resposta.json()
    assert resposta.status_code == 200
    assert (corpo["name"], corpo["email"], corpo["crm"], corpo["role"]) == (
        "Dra. Nova", "nova@teste.com", "111222-RJ", "medico"
    )

def test_nulo_em_nome_ou_email_nao_apaga_e_no_crm_do_medico_e_400(cliente_admin: TestClient) -> None:
    conta = criar_conta("medico.x@teste.com", Papel.MEDICO)

    sem_mudanca = cliente_admin.put(f"/admin/users/{conta}", json={"name": None, "email": None})
    sem_crm = cliente_admin.put(f"/admin/users/{conta}", json={"crm": None})

    assert (sem_mudanca.status_code, sem_mudanca.json()["email"]) == (200, "medico.x@teste.com")
    assert (sem_crm.status_code, detalhe(sem_crm)) == (400, MENSAGEM_MEDICO_SEM_CRM)

def test_edicao_fora_da_regra(cliente_admin: TestClient) -> None:
    recepcao = criar_conta("recepcao.x@teste.com", Papel.RECEPCIONISTA)
    paciente = criar_conta("paciente.x@teste.com", Papel.PACIENTE)
    criar_conta("medico.x@teste.com", Papel.MEDICO)

    com_especialidade = cliente_admin.put(f"/admin/users/{recepcao}", json={"specialty": "cardiologia"})
    email_de_outra = cliente_admin.put(f"/admin/users/{recepcao}", json={"email": "medico.x@teste.com"})
    do_paciente = cliente_admin.put(f"/admin/users/{paciente}", json={"name": "Outro Nome"})

    assert (com_especialidade.status_code, detalhe(com_especialidade)) == (400, MENSAGEM_CRM_FORA_DO_MEDICO)
    assert (email_de_outra.status_code, detalhe(email_de_outra)) == (409, MENSAGEM_EMAIL_EM_USO)
    assert (do_paciente.status_code, detalhe(do_paciente)) == (400, MENSAGEM_SO_EQUIPE)

ACOES_NA_CONTA = [
    ("PUT", "/admin/users/{id}", {"json": {"name": "Outro Nome"}}),
    ("POST", "/admin/users/{id}/inativar", {}),
    ("POST", "/admin/users/{id}/ativar", {}),
    ("DELETE", "/admin/users/{id}?confirmacao={email}", {}),
    ("POST", "/admin/users/{id}/link-de-senha", {}),
]
IDS_DAS_ACOES = ["editar", "inativar", "ativar", "excluir", "link-de-senha"]

@pytest.mark.parametrize(("metodo", "path", "argumentos"), ACOES_NA_CONTA, ids=IDS_DAS_ACOES)
@pytest.mark.parametrize("alvo", ["a-propria", "outro-administrador"])
def test_nenhuma_acao_alcanca_conta_de_administrador(
    cliente_admin: TestClient, metodo: str, path: str, argumentos: dict[str, object], alvo: str
) -> None:
    email = "administrador.da.suite@teste.com" if alvo == "a-propria" else "outro.admin@teste.com"
    conta = id_da_conta(email) if alvo == "a-propria" else criar_conta(email, Papel.ADMINISTRADOR)
    antes = consultar("SELECT (name, is_active, token_version) FROM users WHERE id = :id", id=conta)

    resposta = cliente_admin.request(metodo, path.format(id=conta, email=email), **argumentos)

    assert resposta.status_code == 409
    assert detalhe(resposta) == MENSAGEM_CONTA_DE_ADMINISTRADOR
    assert consultar("SELECT (name, is_active, token_version) FROM users WHERE id = :id", id=conta) == antes
    assert cliente_admin.get("/auth/me").status_code == 200

@pytest.mark.parametrize(("metodo", "path", "argumentos"), ACOES_NA_CONTA, ids=IDS_DAS_ACOES)
def test_conta_inexistente_e_404(cliente_admin: TestClient, metodo: str, path: str, argumentos: dict[str, object]) -> None:
    resposta = cliente_admin.request(metodo, path.format(id=999999, email="x@teste.com"), **argumentos)

    assert (resposta.status_code, detalhe(resposta)) == (404, MENSAGEM_USUARIO_NAO_ENCONTRADO)

def test_inativar_derruba_a_sessao_aberta_na_hora_e_ativar_devolve_o_login(
    client: TestClient, cliente_admin: TestClient, cliente_medico: TestClient
) -> None:
    medico = id_da_conta("medico.da.suite@teste.com")
    senha = secrets.token_urlsafe(16)
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET password_hash = :hash WHERE id = :id"), {"hash": hash_senha(senha), "id": medico})

    inativada = cliente_admin.post(f"/admin/users/{medico}/inativar")
    sessao_depois = cliente_medico.get("/auth/me").status_code
    login_inativo = entrar(client, "medico.da.suite@teste.com", senha)
    ativada = cliente_admin.post(f"/admin/users/{medico}/ativar")
    sessao_antiga = cliente_medico.get("/auth/me").status_code
    login_ativo = entrar(client, "medico.da.suite@teste.com", senha)

    assert (inativada.status_code, inativada.json()["is_active"]) == (200, False)
    assert sessao_depois == 401
    assert login_inativo == 401
    assert (ativada.status_code, ativada.json()["is_active"]) == (200, True)
    assert sessao_antiga == 401
    assert login_ativo == 200

def test_inativa_e_ativa_a_conta_do_paciente(cliente_admin: TestClient, cliente_paciente: TestClient) -> None:
    paciente = id_da_conta("paciente.da.suite@teste.com")

    inativada = cliente_admin.post(f"/admin/users/{paciente}/inativar")
    sessao = cliente_paciente.get("/auth/me").status_code
    ativada = cliente_admin.post(f"/admin/users/{paciente}/ativar")

    assert (inativada.status_code, inativada.json()["is_active"]) == (200, False)
    assert sessao == 401
    assert (ativada.status_code, ativada.json()["is_active"]) == (200, True)

def test_exclui_a_conta_sem_registros_com_o_email_de_confirmacao(cliente_admin: TestClient) -> None:
    conta = criar_conta("recepcao.x@teste.com", Papel.RECEPCIONISTA)
    with engine.begin() as conexao:
        conexao.execute(
            text(
                "INSERT INTO auth_tokens (user_id, tipo, token_hash, expira_em) "
                "VALUES (:id, 'reset_senha', :hash, now() + interval '30 minutes')"
            ),
            {"id": conta, "hash": hash_token(gerar_token())},
        )

    resposta = cliente_admin.delete(f"/admin/users/{conta}", params={"confirmacao": " Recepcao.X@Teste.com "})

    assert resposta.status_code == 204
    assert consultar("SELECT count(*) FROM users WHERE id = :id", id=conta) == 0
    assert consultar("SELECT count(*) FROM auth_tokens WHERE user_id = :id", id=conta) == 0

@pytest.mark.parametrize("confirmacao", [None, "", "outro@teste.com"], ids=["sem", "vazia", "outro-email"])
def test_exclusao_sem_a_confirmacao_certa_e_400_e_a_conta_fica(
    cliente_admin: TestClient, confirmacao: Optional[str]
) -> None:
    conta = criar_conta("recepcao.x@teste.com", Papel.RECEPCIONISTA)

    resposta = cliente_admin.delete(f"/admin/users/{conta}", params={} if confirmacao is None else {"confirmacao": confirmacao})

    assert (resposta.status_code, detalhe(resposta)) == (400, MENSAGEM_CONFIRMACAO)
    assert consultar("SELECT count(*) FROM users WHERE id = :id", id=conta) == 1

def test_paciente_nao_e_excluido_por_aqui(cliente_admin: TestClient) -> None:
    conta = criar_conta("paciente.x@teste.com", Papel.PACIENTE)

    resposta = cliente_admin.delete(f"/admin/users/{conta}", params={"confirmacao": "paciente.x@teste.com"})

    assert (resposta.status_code, detalhe(resposta)) == (400, MENSAGEM_SO_EQUIPE)

REGISTROS_DO_MEDICO = {
    "consulta": "INSERT INTO consultations (paciente_id, medico_id) VALUES (:paciente, :conta)",
    "receita": "INSERT INTO prescriptions (paciente_id, medico_id, titulo, conteudo) VALUES (:paciente, :conta, 'R', 'Uso')",
    "pedido": "INSERT INTO exam_requests (paciente_id, medico_id) VALUES (:paciente, :conta)",
    "resultado": (
        "INSERT INTO exam_results (paciente_id, enviado_por_user_id, origem, titulo, arquivo, nome_original, tamanho_bytes) "
        "VALUES (:paciente, :conta, 'medico', 'Exame', 'arquivo.pdf', 'exame.pdf', 10)"
    ),
    "agenda": "INSERT INTO doctor_schedules (medico_id, dia_semana, hora_inicio, hora_fim) VALUES (:conta, 0, '08:00', '12:00')",
    "agendamento": (
        "INSERT INTO appointments (medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id) "
        "VALUES (:conta, :paciente, '2026-11-02T13:00:00+00:00', '2026-11-02T13:30:00+00:00', 'agendado', 'recepcao', :conta)"
    ),
}

@pytest.mark.parametrize("registro", REGISTROS_DO_MEDICO.values(), ids=REGISTROS_DO_MEDICO.keys())
def test_conta_com_qualquer_registro_e_409_e_continua(cliente_admin: TestClient, registro: str) -> None:
    conta = criar_conta("medico.x@teste.com", Papel.MEDICO)
    with engine.begin() as conexao:
        paciente = conexao.execute(text("INSERT INTO patients (name) VALUES ('Paciente') RETURNING id")).scalar_one()
        conexao.execute(text(registro), {"conta": conta, "paciente": paciente})

    resposta = cliente_admin.delete(f"/admin/users/{conta}", params={"confirmacao": "medico.x@teste.com"})

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_TEM_REGISTROS)
    assert consultar("SELECT count(*) FROM users WHERE id = :id", id=conta) == 1

def test_recepcao_que_agendou_ou_cancelou_tambem_tem_registro(cliente_admin: TestClient) -> None:
    medico = criar_conta("medico.x@teste.com", Papel.MEDICO)
    recepcao = criar_conta("recepcao.x@teste.com", Papel.RECEPCIONISTA)
    with engine.begin() as conexao:
        paciente = conexao.execute(text("INSERT INTO patients (name) VALUES ('Paciente') RETURNING id")).scalar_one()
        conexao.execute(
            text(
                "INSERT INTO appointments (medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id) "
                "VALUES (:medico, :paciente, '2026-11-02T13:00:00+00:00', '2026-11-02T13:30:00+00:00', "
                "'agendado', 'recepcao', :recepcao)"
            ),
            {"medico": medico, "paciente": paciente, "recepcao": recepcao},
        )

    resposta = cliente_admin.delete(f"/admin/users/{recepcao}", params={"confirmacao": "recepcao.x@teste.com"})

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_TEM_REGISTROS)

# a FK com RESTRICT daria o mesmo 409: só a ausência do DELETE prova que a conferência vem antes dele
def test_a_conferencia_dos_registros_vem_antes_do_delete(
    cliente_admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    conta = criar_conta("medico.x@teste.com", Papel.MEDICO)
    with engine.begin() as conexao:
        paciente = conexao.execute(text("INSERT INTO patients (name) VALUES ('Paciente') RETURNING id")).scalar_one()
        conexao.execute(text(REGISTROS_DO_MEDICO["consulta"]), {"conta": conta, "paciente": paciente})
    excluidas: list[int] = []
    monkeypatch.setattr(UserRepository, "excluir", lambda _repositorio, user: excluidas.append(user.id))

    resposta = cliente_admin.delete(f"/admin/users/{conta}", params={"confirmacao": "medico.x@teste.com"})

    assert (resposta.status_code, detalhe(resposta)) == (409, MENSAGEM_TEM_REGISTROS)
    assert excluidas == []

def test_o_link_de_senha_vai_por_email_e_cria_a_primeira_senha(
    client: TestClient, cliente_admin: TestClient, email_falso: EmailFalso
) -> None:
    conta = cliente_admin.post("/admin/users", json=NOVO_MEDICO).json()["id"]
    senha = secrets.token_urlsafe(16)

    resposta = cliente_admin.post(f"/admin/users/{conta}/link-de-senha")
    token = email_falso.token(0)
    redefinida = client.post(f"/auth/redefinir-senha/{token}", json={"nova_senha": senha}).status_code
    destinatario, assunto, corpo = email_falso.enviados[0]
    aponta_para_a_tela = f"{ENDERECO_DO_FRONT}/redefinir-senha/" in corpo
    token_na_resposta = token in resposta.text
    link_vazio = resposta.json()["link"] is None
    del token

    assert resposta.status_code == 201
    assert resposta.headers["Cache-Control"] == "no-store"
    assert link_vazio
    assert resposta.json()["email_mascarado"] == "p***@clinica.com"
    assert resposta.json()["envio"] == "console"
    assert not token_na_resposta
    assert (destinatario, assunto) == ("paulo.lima@clinica.com", "MedVoice: crie a sua senha")
    assert aponta_para_a_tela
    assert consultar(
        "SELECT (tipo, criado_por_user_id) FROM auth_tokens WHERE user_id = :id", id=conta
    ) == f"(reset_senha,{id_da_conta('administrador.da.suite@teste.com')})"
    assert redefinida == 204
    assert entrar(client, "paulo.lima@clinica.com", senha) == 200

def test_o_link_so_volta_na_resposta_com_a_exposicao_ligada(
    monkeypatch: pytest.MonkeyPatch, cliente_admin: TestClient, email_falso: EmailFalso
) -> None:
    monkeypatch.setattr(settings, "EXPOR_LINK_ACESSO", True)
    conta = criar_conta("recepcao.x@teste.com", Papel.RECEPCIONISTA)

    link = cliente_admin.post(f"/admin/users/{conta}/link-de-senha").json()["link"]
    igual_ao_do_email = link == f"{ENDERECO_DO_FRONT}/redefinir-senha/{email_falso.token(0)}"
    del link

    assert igual_ao_do_email

@pytest.mark.parametrize(
    ("papel", "senha", "ativa", "codigo", "mensagem"),
    [
        (Papel.RECEPCIONISTA, "senha-ja-criada-1", True, 409, MENSAGEM_JA_TEM_SENHA),
        (Papel.RECEPCIONISTA, None, False, 409, MENSAGEM_CONTA_INATIVA),
        (Papel.PACIENTE, None, True, 400, MENSAGEM_SO_EQUIPE),
    ],
    ids=["com-senha", "inativa", "paciente"],
)
def test_link_de_senha_fora_da_regra_nao_cria_link_nem_envia(
    cliente_admin: TestClient,
    email_falso: EmailFalso,
    papel: Papel,
    senha: Optional[str],
    ativa: bool,
    codigo: int,
    mensagem: str,
) -> None:
    conta = criar_conta("conta.x@teste.com", papel, senha=senha, ativa=ativa)

    resposta = cliente_admin.post(f"/admin/users/{conta}/link-de-senha")

    assert (resposta.status_code, detalhe(resposta)) == (codigo, mensagem)
    assert consultar("SELECT count(*) FROM auth_tokens WHERE user_id = :id", id=conta) == 0
    assert email_falso.enviados == []

def test_o_quarto_link_na_mesma_hora_e_409(cliente_admin: TestClient, email_falso: EmailFalso) -> None:
    conta = criar_conta("recepcao.x@teste.com", Papel.RECEPCIONISTA)

    codigos = [cliente_admin.post(f"/admin/users/{conta}/link-de-senha").status_code for _ in range(3)]
    quarto = cliente_admin.post(f"/admin/users/{conta}/link-de-senha")

    assert codigos == [201, 201, 201]
    assert (quarto.status_code, detalhe(quarto)) == (409, MENSAGEM_LIMITE_DE_LINKS)
    assert len(email_falso.enviados) == 3

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE])
def test_o_service_recusa_quem_nao_e_administrador_mesmo_sem_a_rota(papel: Papel) -> None:
    conta = criar_conta("recepcao.x@teste.com", Papel.RECEPCIONISTA)
    with SessionLocal() as db:
        service = AdminService(db)
        chamadas = [
            lambda: service.listar(usuario(papel), None, None),
            lambda: service.ver(conta, usuario(papel)),
            lambda: service.inativar(conta, usuario(papel)),
            lambda: service.excluir(conta, "recepcao.x@teste.com", usuario(papel)),
            lambda: service.gerar_link_de_senha(conta, usuario(papel)),
            lambda: service.painel(usuario(papel)),
        ]
        for chamada in chamadas:
            with pytest.raises(ForbiddenError):
                chamada()
    assert consultar("SELECT is_active FROM users WHERE id = :id", id=conta) is True
