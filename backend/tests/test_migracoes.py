from typing import Optional
import pytest
from sqlalchemy import Connection, Engine, text
from sqlalchemy.exc import DataError, IntegrityError
from app.utils.security import gerar_token, hash_token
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

def tabela_auth_tokens_existe(engine: Engine) -> bool:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT to_regclass('public.auth_tokens') IS NOT NULL")).scalar_one()

def restricoes_de_auth_tokens(conexao: Connection, tipo: str) -> dict[str, str]:
    return dict(
        conexao.execute(
            text(
                "SELECT conname, confdeltype FROM pg_constraint "
                "WHERE conrelid = 'auth_tokens'::regclass AND contype = :tipo"
            ),
            {"tipo": tipo},
        ).all()
    )

def test_0007_cria_auth_tokens_so_com_hash_fks_checks_e_indices_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0007")

    with banco_de_migracao.engine.connect() as conexao:
        colunas = dict(
            conexao.execute(
                text("SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'auth_tokens'")
            ).all()
        )
        estrangeiras = restricoes_de_auth_tokens(conexao, "f")
        checks = set(restricoes_de_auth_tokens(conexao, "c"))
        unicas = set(restricoes_de_auth_tokens(conexao, "u"))
        indices = dict(
            conexao.execute(text("SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'auth_tokens'")).all()
        )
    assert colunas == {
        "id": "NO",
        "user_id": "NO",
        "tipo": "NO",
        "token_hash": "NO",
        "expira_em": "NO",
        "used_at": "YES",
        "invalidado_em": "YES",
        "criado_por_user_id": "YES",
        "created_at": "NO",
    }
    assert estrangeiras == {"auth_tokens_user_id_fkey": "c", "auth_tokens_criado_por_user_id_fkey": "n"}
    assert checks == {"ck_auth_tokens_tipo", "ck_auth_tokens_token_hash_sha256"}
    assert unicas == {"uq_auth_tokens_token_hash"}
    assert "(user_id, tipo, created_at DESC)" in indices["ix_auth_tokens_user_id_tipo_created_at"]
    assert "WHERE ((used_at IS NULL) AND (invalidado_em IS NULL))" in indices["ix_auth_tokens_pendentes_expira_em"]

    with banco_de_migracao.engine.begin() as conexao:
        user_id = inserir(conexao, "users", name="Paciente", email="paciente@teste.com", role="paciente")
        inserir(
            conexao,
            "auth_tokens",
            user_id=user_id,
            tipo="primeiro_acesso",
            token_hash=hash_token(gerar_token()),
            expira_em="2026-10-17T12:00:00Z",
        )
    # o tamanho de um token em claro sem ser um: a falha do match mostraria o valor nos parâmetros do INSERT
    for coluna, valor, restricao in (
        ("token_hash", "x" * 43, "ck_auth_tokens_token_hash_sha256"),
        ("tipo", "convite", "ck_auth_tokens_tipo"),
    ):
        linha = {"user_id": user_id, "tipo": "reset_senha", "token_hash": hash_token(gerar_token()), coluna: valor}
        with pytest.raises(IntegrityError, match=restricao):
            with banco_de_migracao.engine.begin() as conexao:
                inserir(conexao, "auth_tokens", expira_em="2026-10-17T12:00:00Z", **linha)

    banco_de_migracao.descer("0006")
    assert not tabela_auth_tokens_existe(banco_de_migracao.engine)

    banco_de_migracao.subir("0007")
    assert tabela_auth_tokens_existe(banco_de_migracao.engine)

def coluna_liberado_em(engine: Engine) -> Optional[tuple[str, str]]:
    with engine.connect() as conexao:
        linha = conexao.execute(
            text(
                "SELECT data_type, is_nullable FROM information_schema.columns "
                "WHERE table_name = 'consultations' AND column_name = 'liberado_em'"
            )
        ).first()
    return tuple(linha) if linha else None

def test_0008_cria_liberado_em_nulo_sem_liberar_os_laudos_existentes_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0007")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000020-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        inserir(conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, status="finalizada", laudo="Laudo")

    banco_de_migracao.subir("0008")
    with banco_de_migracao.engine.connect() as conexao:
        liberadas = conexao.execute(text("SELECT count(*) FROM consultations WHERE liberado_em IS NOT NULL")).scalar_one()

    assert coluna_liberado_em(banco_de_migracao.engine) == ("timestamp with time zone", "YES")
    assert liberadas == 0

    banco_de_migracao.descer("0007")
    assert coluna_liberado_em(banco_de_migracao.engine) is None

    banco_de_migracao.subir("0008")
    assert coluna_liberado_em(banco_de_migracao.engine) == ("timestamp with time zone", "YES")

def coluna_erro_detalhe(engine: Engine) -> Optional[tuple[str, str, int]]:
    with engine.connect() as conexao:
        linha = conexao.execute(
            text(
                "SELECT data_type, is_nullable, character_maximum_length FROM information_schema.columns "
                "WHERE table_name = 'consultations' AND column_name = 'erro_detalhe'"
            )
        ).first()
    return tuple(linha) if linha else None

def test_0009_cria_erro_detalhe_nulo_com_vocabulario_fechado_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0008")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000021-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        consulta_id = inserir(
            conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, status="erro_processamento"
        )

    banco_de_migracao.subir("0009")
    with banco_de_migracao.engine.connect() as conexao:
        detalhe = conexao.execute(
            text("SELECT erro_detalhe FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).scalar_one()

    assert coluna_erro_detalhe(banco_de_migracao.engine) == ("character varying", "YES", 30)
    assert detalhe is None
    with pytest.raises(IntegrityError, match="ck_consultations_erro_detalhe"):
        with banco_de_migracao.engine.begin() as conexao:
            conexao.execute(text("UPDATE consultations SET erro_detalhe = 'desconhecida'"))

    banco_de_migracao.descer("0008")
    assert coluna_erro_detalhe(banco_de_migracao.engine) is None

    banco_de_migracao.subir("0009")
    assert coluna_erro_detalhe(banco_de_migracao.engine) == ("character varying", "YES", 30)

def tabelas_da_agenda(engine: Engine) -> list[str]:
    with engine.connect() as conexao:
        return list(
            conexao.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_name IN ('appointments', 'doctor_schedules') ORDER BY 1"
                )
            ).scalars()
        )

def duracoes(engine: Engine) -> Optional[list[int]]:
    with engine.connect() as conexao:
        existe = conexao.execute(
            text(
                "SELECT 1 FROM information_schema.columns "
                "WHERE table_name = 'users' AND column_name = 'duracao_consulta_min'"
            )
        ).first()
        if existe is None:
            return None
        return list(conexao.execute(text("SELECT duracao_consulta_min FROM users ORDER BY id")).scalars())

def test_0010_cria_a_agenda_da_30_minutos_as_contas_existentes_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0009")
    with banco_de_migracao.engine.begin() as conexao:
        inserir_medico(conexao, "medica@teste.com", "000040-SP", ativo=True)
        inserir_medico(conexao, "medico@teste.com", "000041-SP", ativo=False)

    banco_de_migracao.subir("0010")
    assert tabelas_da_agenda(banco_de_migracao.engine) == ["appointments", "doctor_schedules"]
    assert duracoes(banco_de_migracao.engine) == [30, 30]

    banco_de_migracao.descer("0009")
    assert tabelas_da_agenda(banco_de_migracao.engine) == []
    assert duracoes(banco_de_migracao.engine) is None

    banco_de_migracao.subir("0010")
    assert tabelas_da_agenda(banco_de_migracao.engine) == ["appointments", "doctor_schedules"]
    assert duracoes(banco_de_migracao.engine) == [30, 30]

COLUNAS_DO_LAUDO_IMPORTADO = ["clinica_origem", "data_documento", "medico_externo", "origem", "titulo"]

def colunas_do_laudo_importado(engine: Engine) -> list[str]:
    with engine.connect() as conexao:
        return list(
            conexao.execute(
                text(
                    "SELECT column_name FROM information_schema.columns WHERE table_name = 'consultations' "
                    "AND column_name IN ('origem', 'titulo', 'clinica_origem', 'medico_externo', 'data_documento') "
                    "ORDER BY column_name"
                )
            ).scalars()
        )

def origens(engine: Engine) -> list[str]:
    with engine.connect() as conexao:
        return list(conexao.execute(text("SELECT origem FROM consultations ORDER BY id")).scalars())

def test_0011_classifica_as_consultas_existentes_sem_update_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0010")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000050-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        for _ in range(5):
            inserir(conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, audio_path="audio.webm")

    banco_de_migracao.subir("0011")
    assert colunas_do_laudo_importado(banco_de_migracao.engine) == COLUNAS_DO_LAUDO_IMPORTADO
    assert origens(banco_de_migracao.engine) == ["ia_local"] * 5

    banco_de_migracao.descer("0010")
    assert colunas_do_laudo_importado(banco_de_migracao.engine) == []

    banco_de_migracao.subir("0011")
    assert colunas_do_laudo_importado(banco_de_migracao.engine) == COLUNAS_DO_LAUDO_IMPORTADO
    assert origens(banco_de_migracao.engine) == ["ia_local"] * 5

def objetos_da_busca(engine: Engine) -> dict[str, bool]:
    with engine.connect() as conexao:
        return {
            "coluna": conexao.execute(
                text(
                    "SELECT count(*) = 1 FROM information_schema.columns "
                    "WHERE table_name = 'consultations' AND column_name = 'busca_tsv' AND is_generated = 'ALWAYS'"
                )
            ).scalar_one(),
            "indice": conexao.execute(text("SELECT to_regclass('public.ix_consultations_busca') IS NOT NULL")).scalar_one(),
            "configuracao": conexao.execute(
                text("SELECT count(*) = 1 FROM pg_ts_config WHERE cfgname = 'medvoice_pt'")
            ).scalar_one(),
            "extensao": conexao.execute(
                text("SELECT count(*) = 1 FROM pg_extension WHERE extname = 'unaccent'")
            ).scalar_one(),
        }

def consultas_com_o_termo(engine: Engine, termo: str) -> list[int]:
    with engine.connect() as conexao:
        return list(
            conexao.execute(
                text(
                    "SELECT id FROM consultations "
                    "WHERE busca_tsv @@ plainto_tsquery('public.medvoice_pt', :termo) ORDER BY id"
                ),
                {"termo": termo},
            ).scalars()
        )

def test_0012_indexa_as_consultas_existentes_sem_update_e_desce_mantendo_a_extensao(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0011")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000060-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        consulta_id = inserir(
            conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, laudo="### Conduta\nHistória de dor."
        )
        inserir(conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id)

    banco_de_migracao.subir("0012")
    assert objetos_da_busca(banco_de_migracao.engine) == {
        "coluna": True,
        "indice": True,
        "configuracao": True,
        "extensao": True,
    }
    assert consultas_com_o_termo(banco_de_migracao.engine, "historia") == [consulta_id]
    assert consultas_com_o_termo(banco_de_migracao.engine, "conduta") == []

    banco_de_migracao.descer("0011")
    assert objetos_da_busca(banco_de_migracao.engine) == {
        "coluna": False,
        "indice": False,
        "configuracao": False,
        "extensao": True,
    }

    banco_de_migracao.subir("0012")
    assert consultas_com_o_termo(banco_de_migracao.engine, "historia") == [consulta_id]

def test_0012_sobe_com_a_extensao_ja_instalada(banco_de_migracao: BancoDeMigracao) -> None:
    banco_de_migracao.subir("0011")
    with banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("CREATE EXTENSION unaccent"))

    banco_de_migracao.subir("0012")

    assert objetos_da_busca(banco_de_migracao.engine)["configuracao"]

TABELAS_DOS_PEDIDOS = ["exam_request_items", "exam_requests", "prescription_items"]

def tabelas_dos_pedidos(engine: Engine) -> list[str]:
    with engine.connect() as conexao:
        return list(
            conexao.execute(
                text(
                    "SELECT table_name FROM information_schema.tables WHERE table_name IN "
                    "('exam_request_items', 'exam_requests', 'prescription_items') ORDER BY 1"
                )
            ).scalars()
        )

def regras_de_exclusao(engine: Engine) -> dict[str, str]:
    with engine.connect() as conexao:
        return dict(
            conexao.execute(
                text(
                    "SELECT tc.table_name || '.' || kcu.column_name, rc.delete_rule "
                    "FROM information_schema.table_constraints tc "
                    "JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name "
                    "JOIN information_schema.referential_constraints rc ON rc.constraint_name = tc.constraint_name "
                    "WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_name IN "
                    "('exam_request_items', 'exam_requests', 'prescription_items')"
                )
            ).all()
        )

def test_0013_cria_os_pedidos_e_os_itens_sem_tocar_a_receita_existente_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0012")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000070-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        receita_id = inserir(
            conexao, "prescriptions", paciente_id=paciente_id, medico_id=medico_id, titulo="Receita", conteudo="Uso oral"
        )

    banco_de_migracao.subir("0013")
    assert tabelas_dos_pedidos(banco_de_migracao.engine) == TABELAS_DOS_PEDIDOS
    assert regras_de_exclusao(banco_de_migracao.engine) == {
        "exam_request_items.exam_request_id": "CASCADE",
        "exam_requests.consultation_id": "SET NULL",
        "exam_requests.medico_id": "RESTRICT",
        "exam_requests.paciente_id": "CASCADE",
        "prescription_items.prescription_id": "CASCADE",
    }
    with banco_de_migracao.engine.connect() as conexao:
        receita = conexao.execute(
            text("SELECT titulo, conteudo FROM prescriptions WHERE id = :id"), {"id": receita_id}
        ).one()
    assert tuple(receita) == ("Receita", "Uso oral")

    banco_de_migracao.descer("0012")
    assert tabelas_dos_pedidos(banco_de_migracao.engine) == []

    banco_de_migracao.subir("0013")
    assert tabelas_dos_pedidos(banco_de_migracao.engine) == TABELAS_DOS_PEDIDOS

def existe_tabela_de_resultados(engine: Engine) -> bool:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT to_regclass('public.exam_results') IS NOT NULL")).scalar_one()

def inserir_resultado(conexao: Connection, paciente_id: int, medico_id: int, **colunas: object) -> int:
    padrao = {"origem": "medico", "nome_original": "hemograma.pdf", "arquivo": gerar_token()[:32], "tamanho_bytes": 1024}
    return inserir(
        conexao, "exam_results", paciente_id=paciente_id, enviado_por_user_id=medico_id, **(padrao | colunas)
    )

def test_0014_cria_os_resultados_com_busca_no_texto_sem_tocar_os_pedidos_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0013")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000071-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        pedido_id = inserir(conexao, "exam_requests", paciente_id=paciente_id, medico_id=medico_id)
        exame_id = inserir(conexao, "exam_request_items", exam_request_id=pedido_id, ordem=0, descricao="Hemograma")

    banco_de_migracao.subir("0014")
    with banco_de_migracao.engine.begin() as conexao:
        resultado_id = inserir_resultado(
            conexao, paciente_id, medico_id, exam_request_item_id=exame_id, texto="Hemoglobina 13,8 g/dL"
        )
        achado = conexao.execute(
            text("SELECT busca_tsv @@ plainto_tsquery('public.medvoice_pt', 'hemoglobina') FROM exam_results WHERE id = :id"),
            {"id": resultado_id},
        ).scalar_one()
        conexao.execute(text("DELETE FROM exam_request_items WHERE id = :id"), {"id": exame_id})
        vinculo = conexao.execute(
            text("SELECT exam_request_item_id FROM exam_results WHERE id = :id"), {"id": resultado_id}
        ).scalar_one()
    assert (achado, vinculo) == (True, None)
    for colunas in ({"origem": "outro"}, {"tamanho_bytes": 0}):
        with pytest.raises(IntegrityError), banco_de_migracao.engine.begin() as conexao:
            inserir_resultado(conexao, paciente_id, medico_id, **colunas)
    with banco_de_migracao.engine.connect() as conexao:
        pedido = conexao.execute(text("SELECT count(*) FROM exam_requests WHERE id = :id"), {"id": pedido_id}).scalar_one()
    assert pedido == 1

    banco_de_migracao.descer("0013")
    assert not existe_tabela_de_resultados(banco_de_migracao.engine)

    banco_de_migracao.subir("0014")
    assert existe_tabela_de_resultados(banco_de_migracao.engine)

def coluna_verificacao_laudo(engine: Engine) -> Optional[tuple[str, str]]:
    with engine.connect() as conexao:
        linha = conexao.execute(
            text(
                "SELECT data_type, is_nullable FROM information_schema.columns "
                "WHERE table_name = 'consultations' AND column_name = 'verificacao_laudo'"
            )
        ).first()
    return tuple(linha) if linha else None

def test_0015_cria_a_verificacao_do_laudo_nula_sem_tocar_os_laudos_existentes_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0014")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000076-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        consulta_id = inserir(
            conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, status="finalizada", laudo="Laudo"
        )

    banco_de_migracao.subir("0015")
    with banco_de_migracao.engine.begin() as conexao:
        antes = conexao.execute(
            text("SELECT laudo, verificacao_laudo FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).one()
        conexao.execute(
            text("UPDATE consultations SET verificacao_laudo = CAST(:valor AS jsonb) WHERE id = :id"),
            {"valor": '{"apoiado": false, "secoes_sem_apoio": ["conduta"], "numeros_sem_apoio": []}', "id": consulta_id},
        )
        apoiado = conexao.execute(
            text("SELECT verificacao_laudo ->> 'apoiado' FROM consultations WHERE id = :id"), {"id": consulta_id}
        ).scalar_one()

    assert coluna_verificacao_laudo(banco_de_migracao.engine) == ("jsonb", "YES")
    assert tuple(antes) == ("Laudo", None)
    assert apoiado == "false"

    banco_de_migracao.descer("0014")
    assert coluna_verificacao_laudo(banco_de_migracao.engine) is None
    with banco_de_migracao.engine.connect() as conexao:
        laudo = conexao.execute(text("SELECT laudo FROM consultations WHERE id = :id"), {"id": consulta_id}).scalar_one()
    assert laudo == "Laudo"

    banco_de_migracao.subir("0015")
    assert coluna_verificacao_laudo(banco_de_migracao.engine) == ("jsonb", "YES")

def inserir_conta(conexao: Connection, email: str, papel: str) -> int:
    return inserir(conexao, "users", name="Conta", email=email, role=papel)

def test_0016_aceita_o_administrador_sem_tocar_as_contas_existentes_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0015")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000077-SP", ativo=True)
        recepcao_id = inserir_conta(conexao, "recepcao@teste.com", "recepcionista")
    with pytest.raises(IntegrityError), banco_de_migracao.engine.begin() as conexao:
        inserir_conta(conexao, "admin.antes@teste.com", "administrador")

    banco_de_migracao.subir("0016")
    with banco_de_migracao.engine.begin() as conexao:
        admin_id = inserir_conta(conexao, "admin@teste.com", "administrador")
        contas = dict(conexao.execute(text("SELECT id, role FROM users ORDER BY id")).all())
    with pytest.raises(IntegrityError), banco_de_migracao.engine.begin() as conexao:
        inserir_conta(conexao, "suporte@teste.com", "suporte")
    with pytest.raises(IntegrityError), banco_de_migracao.engine.begin() as conexao:
        inserir(conexao, "users", name="Admin", email="admin.crm@teste.com", role="administrador", crm="000078-SP")

    assert contas == {medico_id: "medico", recepcao_id: "recepcionista", admin_id: "administrador"}

    with pytest.raises(RuntimeError, match="administrador"):
        banco_de_migracao.descer("0015")
    with banco_de_migracao.engine.connect() as conexao:
        revisao = conexao.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
        ainda_la = conexao.execute(text("SELECT count(*) FROM users WHERE id = :id"), {"id": admin_id}).scalar_one()
    assert revisao == "0016"
    assert ainda_la == 1

    with banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("DELETE FROM users WHERE id = :id"), {"id": admin_id})
    banco_de_migracao.descer("0015")
    with pytest.raises(IntegrityError), banco_de_migracao.engine.begin() as conexao:
        inserir_conta(conexao, "admin.depois@teste.com", "administrador")
    with banco_de_migracao.engine.connect() as conexao:
        restantes = conexao.execute(text("SELECT count(*) FROM users")).scalar_one()
    assert restantes == 2

    banco_de_migracao.subir("0016")
    with banco_de_migracao.engine.begin() as conexao:
        inserir_conta(conexao, "admin.de.novo@teste.com", "administrador")

IMPORTADO_DE_TEXTO = {
    "origem": "importado",
    "status": "finalizada",
    "laudo": "Laudo colado de outra clínica, com ecocardiograma normal.",
    "titulo": "Avaliação cardiológica",
    "clinica_origem": "Clínica Externa",
    "data_documento": "2019-03-15",
}

def colunas_do_arquivo(engine: Engine) -> list[str]:
    with engine.connect() as conexao:
        return list(
            conexao.execute(
                text(
                    "SELECT column_name FROM information_schema.columns WHERE table_name = 'consultations' "
                    "AND column_name IN ('arquivo', 'nome_original', 'tamanho_bytes') ORDER BY column_name"
                )
            ).scalars()
        )

def test_0017_aceita_o_laudo_importado_por_pdf_sem_tocar_o_de_texto_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0016")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000085-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        de_texto = inserir(conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, **IMPORTADO_DE_TEXTO)
    sem_texto = {**IMPORTADO_DE_TEXTO, "laudo": None}
    with pytest.raises(IntegrityError, match="ck_consultations_importado"), banco_de_migracao.engine.begin() as conexao:
        inserir(conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, **sem_texto)

    banco_de_migracao.subir("0017")
    arquivo = {"nome_original": "laudo.pdf", "tamanho_bytes": 2048}
    with banco_de_migracao.engine.begin() as conexao:
        antes = conexao.execute(
            text(
                "SELECT laudo, arquivo, busca_tsv @@ plainto_tsquery('public.medvoice_pt', 'ecocardiograma') "
                "FROM consultations WHERE id = :id"
            ),
            {"id": de_texto},
        ).one()
        escaneado = inserir(
            conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id,
            **sem_texto, arquivo=gerar_token()[:32], **arquivo,
        )
        achado_pelo_titulo = conexao.execute(
            text("SELECT busca_tsv @@ plainto_tsquery('public.medvoice_pt', 'cardiologica') FROM consultations WHERE id = :id"),
            {"id": escaneado},
        ).scalar_one()
    assert tuple(antes) == (IMPORTADO_DE_TEXTO["laudo"], None, True)
    assert achado_pelo_titulo is True
    assert colunas_do_arquivo(banco_de_migracao.engine) == ["arquivo", "nome_original", "tamanho_bytes"]

    recusados = (
        ({**sem_texto}, "ck_consultations_importado"),
        ({**IMPORTADO_DE_TEXTO, "arquivo": gerar_token()[:32]}, "ck_consultations_arquivo"),
        ({**IMPORTADO_DE_TEXTO, "arquivo": gerar_token()[:32], "nome_original": "x.pdf", "tamanho_bytes": 0}, "ck_consultations_arquivo"),
        ({"status": "finalizada", "laudo": "Laudo", "arquivo": gerar_token()[:32], **arquivo}, "ck_consultations_arquivo"),
    )
    for colunas, regra in recusados:
        with pytest.raises(IntegrityError, match=regra), banco_de_migracao.engine.begin() as conexao:
            inserir(conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, **colunas)

    with pytest.raises(RuntimeError, match="importado"):
        banco_de_migracao.descer("0016")
    with banco_de_migracao.engine.connect() as conexao:
        revisao = conexao.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
    assert revisao == "0017"

    with banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("DELETE FROM consultations WHERE id = :id"), {"id": escaneado})
    banco_de_migracao.descer("0016")
    assert colunas_do_arquivo(banco_de_migracao.engine) == []
    with banco_de_migracao.engine.connect() as conexao:
        laudo = conexao.execute(text("SELECT laudo FROM consultations WHERE id = :id"), {"id": de_texto}).scalar_one()
    assert laudo == IMPORTADO_DE_TEXTO["laudo"]
    with pytest.raises(IntegrityError, match="ck_consultations_importado"), banco_de_migracao.engine.begin() as conexao:
        inserir(conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, **sem_texto)

    banco_de_migracao.subir("0017")
    assert colunas_do_arquivo(banco_de_migracao.engine) == ["arquivo", "nome_original", "tamanho_bytes"]

def tem_a_coluna_do_telefone(engine: Engine) -> bool:
    with engine.connect() as conexao:
        return conexao.execute(
            text("SELECT count(*) FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'phone'")
        ).scalar_one() == 1

def test_0018_acrescenta_o_telefone_nulo_sem_tocar_as_contas_e_desce_e_sobe(banco_de_migracao: BancoDeMigracao) -> None:
    banco_de_migracao.subir("0017")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000079-SP", ativo=True)
        recepcao_id = inserir_conta(conexao, "recepcao@teste.com", "recepcionista")

    banco_de_migracao.subir("0018")
    with banco_de_migracao.engine.connect() as conexao:
        telefones = dict(conexao.execute(text("SELECT id, phone FROM users ORDER BY id")).all())
    assert telefones == {medico_id: None, recepcao_id: None}
    with pytest.raises(DataError), banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET phone = :telefone WHERE id = :id"), {"telefone": "9" * 21, "id": recepcao_id})
    with banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET phone = '(19) 99999-0000' WHERE id = :id"), {"id": recepcao_id})

    with pytest.raises(RuntimeError, match="telefone"):
        banco_de_migracao.descer("0017")
    with banco_de_migracao.engine.connect() as conexao:
        revisao = conexao.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
    assert revisao == "0018"
    assert tem_a_coluna_do_telefone(banco_de_migracao.engine)

    with banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET phone = NULL"))
    banco_de_migracao.descer("0017")
    assert not tem_a_coluna_do_telefone(banco_de_migracao.engine)
    with banco_de_migracao.engine.connect() as conexao:
        restantes = conexao.execute(text("SELECT count(*) FROM users")).scalar_one()
    assert restantes == 2

    banco_de_migracao.subir("0018")
    assert tem_a_coluna_do_telefone(banco_de_migracao.engine)

ESPECIALIDADES_DE_ANTES = {
    "clinica_geral": "Clínica geral",
    "cardiologia": "Cardiologia",
    "dermatologia": "Dermatologia",
    "ginecologia": "Ginecologia",
    "neurologia": "Neurologia",
    "ortopedia": "Ortopedia",
    "pediatria": "Pediatria",
    "psiquiatria": "Psiquiatria",
}

def tem_a_tabela_de_especialidades(engine: Engine) -> bool:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT to_regclass('public.specialties') IS NOT NULL")).scalar_one()

def especialidades_das_contas(engine: Engine) -> dict[int, Optional[str]]:
    with engine.connect() as conexao:
        return dict(conexao.execute(text("SELECT id, specialty FROM users ORDER BY id")).all())

def test_0019_leva_as_8_especialidades_para_a_tabela_sem_tocar_as_contas_e_desce_e_sobe(
    banco_de_migracao: BancoDeMigracao,
) -> None:
    banco_de_migracao.subir("0018")
    with banco_de_migracao.engine.begin() as conexao:
        clinico = inserir_medico(conexao, "clinico@teste.com", "000091-SP", ativo=True)
        cardiologista = inserir(
            conexao, "users", name="Cardio", email="cardio@teste.com", role="medico", specialty="cardiologia",
            crm="000092-SP", is_active=False,
        )
        recepcao = inserir_conta(conexao, "recepcao@teste.com", "recepcionista")
    antes = especialidades_das_contas(banco_de_migracao.engine)

    banco_de_migracao.subir("0019")
    with banco_de_migracao.engine.connect() as conexao:
        especialidades = {
            code: (name, ativa)
            for code, name, ativa in conexao.execute(text("SELECT code, name, is_active FROM specialties")).all()
        }
    assert especialidades == {code: (name, True) for code, name in ESPECIALIDADES_DE_ANTES.items()}
    assert especialidades_das_contas(banco_de_migracao.engine) == antes == {
        clinico: "clinica_geral", cardiologista: "cardiologia", recepcao: None
    }

    recusados = (
        (
            "INSERT INTO users (name, email, role, specialty, crm) "
            "VALUES ('X', 'x@teste.com', 'medico', 'astrologia', '000093-SP')",
            "fk_users_specialty",
        ),
        ("DELETE FROM specialties WHERE code = 'cardiologia'", "fk_users_specialty"),
        ("INSERT INTO specialties (code, name) VALUES ('cardio_2', 'CARDIOLOGIA')", "uq_specialties_name_lower"),
        ("INSERT INTO specialties (code, name) VALUES ('Cardio-2', 'Cardio 2')", "ck_specialties_code"),
    )
    for comando, regra in recusados:
        with pytest.raises(IntegrityError, match=regra), banco_de_migracao.engine.begin() as conexao:
            conexao.execute(text(comando))

    with banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("INSERT INTO specialties (code, name) VALUES ('endocrinologia', 'Endocrinologia')"))
        conexao.execute(text("UPDATE specialties SET name = 'Clínica médica', is_active = false WHERE code = 'clinica_geral'"))

    with pytest.raises(RuntimeError, match="especialidade"):
        banco_de_migracao.descer("0018")
    with banco_de_migracao.engine.connect() as conexao:
        revisao = conexao.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
    assert revisao == "0019"
    assert tem_a_tabela_de_especialidades(banco_de_migracao.engine)

    with banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("DELETE FROM specialties WHERE code = 'endocrinologia'"))
    banco_de_migracao.descer("0018")
    assert not tem_a_tabela_de_especialidades(banco_de_migracao.engine)
    assert especialidades_das_contas(banco_de_migracao.engine) == antes
    with pytest.raises(IntegrityError, match="ck_users_specialty"), banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text(recusados[0][0]))

    banco_de_migracao.subir("0019")
    with banco_de_migracao.engine.connect() as conexao:
        nome = conexao.execute(text("SELECT name FROM specialties WHERE code = 'clinica_geral'")).scalar_one()
    assert nome == "Clínica geral"
    assert especialidades_das_contas(banco_de_migracao.engine) == antes

def coluna_laudo_a_mao(engine: Engine) -> Optional[tuple[str, str, str]]:
    with engine.connect() as conexao:
        linha = conexao.execute(
            text(
                "SELECT data_type, is_nullable, column_default FROM information_schema.columns "
                "WHERE table_name = 'consultations' AND column_name = 'laudo_a_mao'"
            )
        ).first()
    return tuple(linha) if linha else None

def test_0020_marca_as_consultas_existentes_como_da_ia_e_desce_e_sobe(banco_de_migracao: BancoDeMigracao) -> None:
    banco_de_migracao.subir("0019")
    with banco_de_migracao.engine.begin() as conexao:
        medico_id = inserir_medico(conexao, "medica@teste.com", "000077-SP", ativo=True)
        paciente_id = inserir(conexao, "patients", name="Paciente")
        consulta_id = inserir(
            conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, status="finalizada", laudo="Laudo"
        )
        importado_id = inserir(
            conexao, "consultations", paciente_id=paciente_id, medico_id=medico_id, status="finalizada",
            laudo="Documento", origem="importado", titulo="Externo", clinica_origem="Clinica", data_documento="2026-01-15",
        )

    banco_de_migracao.subir("0020")
    assert coluna_laudo_a_mao(banco_de_migracao.engine) == ("boolean", "NO", "false")
    with banco_de_migracao.engine.begin() as conexao:
        marcas = list(conexao.execute(text("SELECT laudo_a_mao FROM consultations ORDER BY id")).scalars())
        conexao.execute(text("UPDATE consultations SET laudo_a_mao = true WHERE id = :id"), {"id": consulta_id})
    assert marcas == [False, False]
    with pytest.raises(IntegrityError, match="ck_consultations_laudo_a_mao"), banco_de_migracao.engine.begin() as conexao:
        conexao.execute(text("UPDATE consultations SET laudo_a_mao = true WHERE id = :id"), {"id": importado_id})

    banco_de_migracao.descer("0019")
    assert coluna_laudo_a_mao(banco_de_migracao.engine) is None
    with banco_de_migracao.engine.connect() as conexao:
        laudos = list(conexao.execute(text("SELECT laudo FROM consultations ORDER BY id")).scalars())
    assert laudos == ["Laudo", "Documento"]

    banco_de_migracao.subir("0020")
    assert coluna_laudo_a_mao(banco_de_migracao.engine) == ("boolean", "NO", "false")
    with banco_de_migracao.engine.connect() as conexao:
        marcas = list(conexao.execute(text("SELECT laudo_a_mao FROM consultations ORDER BY id")).scalars())
    assert marcas == [False, False]
