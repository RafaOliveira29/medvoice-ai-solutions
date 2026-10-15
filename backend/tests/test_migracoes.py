from typing import Optional
from sqlalchemy import Connection, Engine, text
from tests.conftest import BancoDeMigracao

EMAIL_DO_MEDICO_LEGADO = "medico.legado@medvoice.local"

def inserir(conexao: Connection, tabela: str, **colunas: object) -> int:
    nomes = ", ".join(colunas)
    parametros = ", ".join(f":{nome}" for nome in colunas)
    return conexao.execute(
        text(f"INSERT INTO {tabela} ({nomes}) VALUES ({parametros}) RETURNING id"), colunas
    ).scalar_one()

def inserir_medico(conexao: Connection, email: str, crm: str, ativo: bool) -> int:
    return inserir(
        conexao, "users", name="Médico", email=email, role="medico", specialty="clinica_geral", crm=crm, is_active=ativo
    )

def inserir_prontuario(conexao: Connection) -> None:
    paciente_id = inserir(conexao, "patients", name="Paciente")
    inserir(conexao, "consultations", paciente_id=paciente_id)
    inserir(conexao, "consultations", paciente_id=paciente_id)
    inserir(conexao, "prescriptions", paciente_id=paciente_id, titulo="Receita", conteudo="Uso oral")

def donos(engine: Engine) -> dict[str, list[int]]:
    with engine.connect() as conexao:
        return {
            tabela: list(conexao.execute(text(f"SELECT medico_id FROM {tabela} ORDER BY id")).scalars())
            for tabela in ("consultations", "prescriptions")
        }

def medico_legado(engine: Engine) -> Optional[tuple[int, bool, Optional[str], str, str]]:
    with engine.connect() as conexao:
        linha = conexao.execute(
            text("SELECT id, is_active, password_hash, crm, specialty FROM users WHERE email = :email"),
            {"email": EMAIL_DO_MEDICO_LEGADO},
        ).first()
    return tuple(linha) if linha else None

def colunas_medico_id(engine: Engine) -> list[tuple[str, str]]:
    with engine.connect() as conexao:
        return [
            tuple(linha)
            for linha in conexao.execute(
                text(
                    "SELECT table_name, is_nullable FROM information_schema.columns "
                    "WHERE column_name = 'medico_id' ORDER BY table_name"
                )
            )
        ]

def test_backfill_atribui_ao_primeiro_medico_ativo_e_nao_cria_o_legado(banco_de_migracao: BancoDeMigracao) -> None:
    banco_de_migracao.subir("0005")
    with banco_de_migracao.engine.begin() as conexao:
        inserir_medico(conexao, "inativo@teste.com", "000010-SP", ativo=False)
        primeiro_ativo = inserir_medico(conexao, "ativo@teste.com", "000011-SP", ativo=True)
        inserir_medico(conexao, "outro.ativo@teste.com", "000012-SP", ativo=True)
        inserir(conexao, "users", name="Recepção", email="recepcao@teste.com", role="recepcionista")
        inserir_prontuario(conexao)

    banco_de_migracao.subir("0006")

    assert donos(banco_de_migracao.engine) == {
        "consultations": [primeiro_ativo, primeiro_ativo],
        "prescriptions": [primeiro_ativo],
    }
    assert medico_legado(banco_de_migracao.engine) is None

def test_sem_medico_ativo_o_legado_recebe_tudo_e_o_downgrade_o_remove(banco_de_migracao: BancoDeMigracao) -> None:
    banco_de_migracao.subir("0005")
    with banco_de_migracao.engine.begin() as conexao:
        inserir_medico(conexao, "inativo@teste.com", "000010-SP", ativo=False)
        inserir_prontuario(conexao)

    banco_de_migracao.subir("0006")

    legado = medico_legado(banco_de_migracao.engine)
    assert legado is not None
    legado_id, ativo, password_hash, crm, especialidade = legado
    assert (ativo, password_hash, crm, especialidade) == (False, None, "LEGADO", "clinica_geral")
    assert donos(banco_de_migracao.engine) == {"consultations": [legado_id, legado_id], "prescriptions": [legado_id]}

    banco_de_migracao.descer("0005")

    assert medico_legado(banco_de_migracao.engine) is None
    assert colunas_medico_id(banco_de_migracao.engine) == []

    banco_de_migracao.subir("0006")

    novo_legado = medico_legado(banco_de_migracao.engine)
    assert novo_legado is not None
    assert donos(banco_de_migracao.engine) == {
        "consultations": [novo_legado[0], novo_legado[0]],
        "prescriptions": [novo_legado[0]],
    }

def test_banco_vazio_sobe_ate_a_0006_com_fk_restrict_e_indice_e_a_revisao_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0006")

    with banco_de_migracao.engine.connect() as conexao:
        usuarios = conexao.execute(text("SELECT count(*) FROM users")).scalar_one()
        regras_de_exclusao = conexao.execute(
            text("SELECT conname, confdeltype FROM pg_constraint WHERE conname LIKE '%medico_id_fkey' ORDER BY 1")
        ).all()
        indices = conexao.execute(
            text("SELECT indexname, indexdef FROM pg_indexes WHERE indexname LIKE '%medico_id_data' ORDER BY 1")
        ).all()
    assert usuarios == 0
    assert colunas_medico_id(banco_de_migracao.engine) == [("consultations", "NO"), ("prescriptions", "NO")]
    assert [tuple(linha) for linha in regras_de_exclusao] == [
        ("consultations_medico_id_fkey", "r"),
        ("prescriptions_medico_id_fkey", "r"),
    ]
    assert [nome for nome, _ in indices] == ["ix_consultations_medico_id_data", "ix_prescriptions_medico_id_data"]
    assert all("(medico_id, data DESC)" in definicao for _, definicao in indices)

    banco_de_migracao.descer("0005")
    assert colunas_medico_id(banco_de_migracao.engine) == []

    banco_de_migracao.subir("0006")
    assert colunas_medico_id(banco_de_migracao.engine) == [("consultations", "NO"), ("prescriptions", "NO")]
