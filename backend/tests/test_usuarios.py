import secrets
import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.database import SessionLocal, engine
from app.models.enums import Especialidade, Papel
from app.models.patient import Patient
from app.models.user import User
from app.repositories.user import UserRepository
from app.schemas.auth import CurrentUser
from app.utils.security import verificar_senha
from scripts import criar_usuario

def inserir_usuario(**colunas: object) -> int:
    nomes = ", ".join(colunas)
    parametros = ", ".join(f":{nome}" for nome in colunas)
    with engine.begin() as connection:
        return connection.execute(
            text(f"INSERT INTO users ({nomes}) VALUES ({parametros}) RETURNING id"), colunas
        ).scalar_one()

def inserir_paciente(user_id: int) -> int:
    with engine.begin() as connection:
        return connection.execute(
            text("INSERT INTO patients (name, user_id) VALUES ('Paciente', :user_id) RETURNING id"),
            {"user_id": user_id},
        ).scalar_one()

def criar_paciente_com_conta(db: Session) -> tuple[User, Patient]:
    user = User(name="Paciente Conta", email="paciente@x.com", role=Papel.PACIENTE)
    patient = Patient(name="Paciente Conta", email="paciente@x.com", user=user)
    db.add(patient)
    db.commit()
    return user, patient

def test_recepcionista_com_crm_e_recusada_pelo_banco() -> None:
    with pytest.raises(IntegrityError, match="ck_users_doctor_fields"):
        inserir_usuario(name="Recepcao", email="recepcao@x.com", role="recepcionista", crm="123456-SP")

@pytest.mark.parametrize(
    "colunas",
    [{"crm": "123456-SP"}, {"specialty": "cardiologia"}],
    ids=["sem-especialidade", "sem-crm"],
)
def test_medico_sem_crm_ou_sem_especialidade_e_recusado(colunas: dict[str, str]) -> None:
    with pytest.raises(IntegrityError, match="ck_users_doctor_fields"):
        inserir_usuario(name="Medico", email="medico@x.com", role="medico", **colunas)

@pytest.mark.parametrize(
    ("colunas", "restricao"),
    [
        ({"role": "admin"}, "ck_users_role"),
        ({"role": "medico", "crm": "123456-SP", "specialty": "astrologia"}, "ck_users_specialty"),
    ],
    ids=["papel", "especialidade"],
)
def test_valor_fora_do_vocabulario_e_recusado(colunas: dict[str, str], restricao: str) -> None:
    with pytest.raises(IntegrityError, match=restricao):
        inserir_usuario(name="Fulano", email="fulano@x.com", **colunas)

def test_email_repetido_com_outra_caixa_e_recusado_pelo_indice_unico() -> None:
    inserir_usuario(name="Primeiro", email="A@x.com", role="recepcionista")

    with pytest.raises(IntegrityError, match="uq_users_email_lower"):
        inserir_usuario(name="Segundo", email="a@x.com", role="recepcionista")

def test_crm_repetido_e_recusado() -> None:
    inserir_usuario(name="Medico Um", email="um@x.com", role="medico", crm="123456-SP", specialty="cardiologia")

    with pytest.raises(IntegrityError, match="uq_users_crm"):
        inserir_usuario(name="Medico Dois", email="dois@x.com", role="medico", crm="123456-SP", specialty="pediatria")

def test_conta_nova_nasce_ativa_sem_senha_e_na_versao_1() -> None:
    inserir_usuario(name="Recepcao", email="recepcao@x.com", role="recepcionista")

    with engine.connect() as connection:
        conta = connection.execute(
            text("SELECT password_hash, is_active, token_version, failed_attempts, locked_until FROM users")
        ).one()

    assert conta.password_hash is None
    assert conta.is_active is True
    assert conta.token_version == 1
    assert conta.failed_attempts == 0
    assert conta.locked_until is None

def test_uma_conta_so_se_vincula_a_um_paciente() -> None:
    user_id = inserir_usuario(name="Paciente", email="paciente@x.com", role="paciente")
    inserir_paciente(user_id)

    with pytest.raises(IntegrityError, match="uq_patients_user_id"):
        inserir_paciente(user_id)

def test_excluir_a_conta_desvincula_o_paciente_sem_apagar_o_prontuario() -> None:
    user_id = inserir_usuario(name="Paciente", email="paciente@x.com", role="paciente")
    patient_id = inserir_paciente(user_id)

    with engine.begin() as connection:
        connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
        user_id_do_paciente = connection.execute(
            text("SELECT user_id FROM patients WHERE id = :id"), {"id": patient_id}
        ).scalar_one()

    assert user_id_do_paciente is None

def test_busca_por_email_ignora_maiusculas_e_espacos() -> None:
    inserir_usuario(name="Recepcao", email="recepcao@x.com", role="recepcionista")

    with SessionLocal() as db:
        encontrado = UserRepository(db).get_by_email(" RECEPCAO@X.com ")

    assert encontrado is not None
    assert encontrado.role is Papel.RECEPCIONISTA

def test_current_user_da_conta_de_paciente_traz_o_prontuario() -> None:
    with SessionLocal() as db:
        user, patient = criar_paciente_com_conta(db)

        sessao = CurrentUser.model_validate(user)

        assert sessao.role is Papel.PACIENTE
        assert sessao.patient_id == patient.id

def test_current_user_do_medico_traz_a_especialidade_e_nenhum_prontuario() -> None:
    with SessionLocal() as db:
        medica = UserRepository(db).create(
            User(
                name="Dra. Teste",
                email="dra@x.com",
                role=Papel.MEDICO,
                crm="654321-SP",
                specialty=Especialidade.CARDIOLOGIA,
            )
        )

        sessao = CurrentUser.model_validate(medica)

        assert sessao.specialty is Especialidade.CARDIOLOGIA
        assert sessao.patient_id is None

def test_script_cria_as_medicas_e_a_recepcionista_e_rodado_de_novo_nao_duplica(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    senha = secrets.token_urlsafe(16)
    pedidos: list[str] = []

    def getpass_simulado(prompt: str) -> str:
        pedidos.append(prompt)
        return senha

    monkeypatch.setattr(criar_usuario, "getpass", getpass_simulado)

    criar_usuario.criar_usuarios_da_demo()
    criar_usuario.criar_usuarios_da_demo()

    with SessionLocal() as db:
        usuarios = db.query(User).order_by(User.id).all()
        assert [(u.email, u.role, u.specialty, u.crm) for u in usuarios] == [
            (u.email, u.role, u.specialty, u.crm) for u in criar_usuario.USUARIOS_DA_DEMO
        ]
        assert [u.role for u in usuarios] == [Papel.MEDICO, Papel.MEDICO, Papel.RECEPCIONISTA]
        assert all(verificar_senha(senha, u.password_hash) for u in usuarios)
        assert all(u.password_changed_at is not None for u in usuarios)
        hashes = [u.password_hash for u in usuarios]
    assert len(pedidos) == 6
    saida = capsys.readouterr().out
    assert saida.count("já existe: nada alterado") == 3
    assert senha not in saida
    assert all(senha_hash not in saida for senha_hash in hashes)

def test_script_pede_de_novo_a_senha_curta_longa_ou_sem_confirmacao(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    senha = secrets.token_urlsafe(16)
    respostas = iter(["curta", "ç" * 72, senha, senha + "x", senha, senha])
    monkeypatch.setattr(criar_usuario, "getpass", lambda prompt: next(respostas))

    assert criar_usuario.ler_senha("alguem@x.com") == senha

    saida = capsys.readouterr().out
    assert "pelo menos 8 caracteres" in saida
    assert "passa de 72 bytes" in saida
    assert "não conferem" in saida
    assert senha not in saida
