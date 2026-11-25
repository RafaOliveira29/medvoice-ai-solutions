import re
import secrets
from datetime import date, datetime, time, timedelta
from typing import Any, Iterator
from zoneinfo import ZoneInfo
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.main import app
from app.models.enums import Papel, StatusAgendamento
from app.models.user import User
from app.repositories.user import UserRepository
from app.services import appointment as appointment_service
from app.utils.security import hash_senha
from scripts import seed_demo
from scripts.criar_usuario import EMAIL_DA_CARDIOLOGISTA, EMAIL_DA_CLINICA, EMAIL_DA_RECEPCAO, USUARIOS_DA_DEMO
from tests.conftest import vincular_conta_do_paciente

FUSO = ZoneInfo("America/Sao_Paulo")
SEXTA = date(2026, 11, 6)
SEGUNDA_SEGUINTE = date(2026, 11, 9)
SABADO = date(2026, 11, 7)
STATUS_DO_ROTEIRO = {f"seed-demo:{item.marcador:02d}": item.status.value for item in seed_demo.AGENDAMENTOS}
REALIZADOS = [item for item in seed_demo.AGENDAMENTOS if item.status is StatusAgendamento.REALIZADO]
COM_LAUDO = [item for item in REALIZADOS if item.atendimento is not seed_demo.Atendimento.FALHA]
MARCADOR_A_MAO = 16
MARCADOR_DA_FALHA = 17
MARCADOR_DO_TITULO = 3

def escalar(comando_sql: str, **parametros: object) -> Any:
    with engine.connect() as conexao:
        return conexao.execute(text(comando_sql), parametros).scalar_one_or_none()

def linhas(comando_sql: str, **parametros: object) -> list[Any]:
    with engine.connect() as conexao:
        return list(conexao.execute(text(comando_sql), parametros).all())

def executar(comando_sql: str, **parametros: object) -> None:
    with engine.begin() as conexao:
        conexao.execute(text(comando_sql), parametros)

def contagens() -> dict[str, int]:
    return {
        tabela: escalar(f"SELECT count(*) FROM {tabela}")
        for tabela in ("users", "patients", "appointments", "doctor_schedules", "consultations")
    }

def rodar(dia: date = SEXTA) -> seed_demo.Resumo:
    with SessionLocal() as db:
        return seed_demo.semear(db, dia)

def id_do_marcado(marcador: int) -> int:
    return escalar("SELECT id FROM appointments WHERE observacao = :m", m=f"seed-demo:{marcador:02d}")

def consulta_do_marcado(marcador: int) -> int:
    return escalar("SELECT consultation_id FROM appointments WHERE id = :id", id=id_do_marcado(marcador))

def ficha_de(email: str) -> int:
    return escalar("SELECT id FROM patients WHERE email = :email", email=email)

def dias_com_agendamento() -> set[date]:
    return {linha.inicio.astimezone(FUSO).date() for linha in linhas("SELECT inicio FROM appointments")}

def status_dos_marcados() -> dict[str, str]:
    return {linha.observacao: linha.status for linha in linhas("SELECT observacao, status FROM appointments")}

def periodo(dia: date = SEXTA) -> dict[str, str]:
    return {"data_inicio": dia.isoformat(), "data_fim": dia.isoformat()}

@pytest.fixture
def senhas() -> dict[str, str]:
    return {}

@pytest.fixture
def contas(client: TestClient, senhas: dict[str, str]) -> dict[str, int]:
    ids: dict[str, int] = {}
    with SessionLocal() as db:
        for usuario in USUARIOS_DA_DEMO:
            senhas[usuario.email] = secrets.token_urlsafe(16)
            criado = UserRepository(db).create(
                User(
                    name=usuario.name,
                    email=usuario.email,
                    role=usuario.role,
                    specialty=usuario.specialty,
                    crm=usuario.crm,
                    password_hash=hash_senha(senhas[usuario.email]),
                )
            )
            ids[usuario.email] = criado.id
    return ids

@pytest.fixture
def logar(client: TestClient, senhas: dict[str, str]) -> Iterator[Any]:
    abertos: list[TestClient] = []

    def abrir(email: str) -> TestClient:
        token = client.post("/auth/login", data={"username": email, "password": senhas[email]}).json()["access_token"]
        cliente = TestClient(app, headers={"Authorization": f"Bearer {token}"})
        abertos.append(cliente)
        return cliente

    yield abrir
    for cliente in abertos:
        cliente.close()

def test_a_segunda_medica_e_de_outra_especialidade() -> None:
    medicos = [usuario for usuario in USUARIOS_DA_DEMO if usuario.role is Papel.MEDICO]

    assert len(medicos) == 2
    assert len({medico.specialty for medico in medicos}) == 2
    assert len({medico.crm for medico in medicos}) == 2

def test_sem_as_contas_recusa_com_instrucao_e_nao_grava_nada(capsys: pytest.CaptureFixture[str]) -> None:
    antes = contagens()

    codigo = seed_demo.main(["--dia", SEXTA.isoformat()])

    assert codigo == 1
    assert "criar_usuario.py" in capsys.readouterr().out
    assert contagens() == antes

def test_conta_faltando_uma_so_recusa_tambem(contas: dict[str, int]) -> None:
    executar("UPDATE users SET is_active = false WHERE id = :id", id=contas[EMAIL_DA_CARDIOLOGISTA])

    with pytest.raises(seed_demo.SeedRecusado, match=EMAIL_DA_CARDIOLOGISTA):
        rodar()

    assert contagens()["appointments"] == 0

@pytest.mark.parametrize("argumentos", [["--senha", "x"], ["--password", "x"]])
def test_o_script_nao_aceita_senha_por_argumento(argumentos: list[str]) -> None:
    with pytest.raises(SystemExit) as saida:
        seed_demo.main(argumentos)

    assert saida.value.code == 2

def test_fim_de_semana_e_recusado_com_instrucao(contas: dict[str, int], capsys: pytest.CaptureFixture[str]) -> None:
    codigo = seed_demo.main(["--dia", SABADO.isoformat()])

    assert codigo == 1
    assert "--dia" in capsys.readouterr().out
    assert contagens()["appointments"] == 0

def test_cria_a_carga_com_os_cinco_estados_e_nao_cria_conta(contas: dict[str, int]) -> None:
    usuarios_antes = contagens()["users"]

    resumo = rodar()

    assert resumo == seed_demo.Resumo(pacientes_criados=8, agendamentos=27, consultas_de_ensaio=0)
    assert contagens() == {
        "users": usuarios_antes,
        "patients": 8,
        "appointments": 27,
        "doctor_schedules": 20,
        "consultations": 8,
    }
    assert set(status_dos_marcados().values()) == {"agendado", "confirmado", "realizado", "cancelado", "faltou"}
    assert status_dos_marcados() == STATUS_DO_ROTEIRO

def test_rodar_duas_vezes_nao_duplica_nem_troca_os_ids(contas: dict[str, int]) -> None:
    rodar()
    ids_antes = linhas("SELECT id, observacao, consultation_id FROM appointments ORDER BY id")
    janelas_antes = linhas("SELECT id FROM doctor_schedules ORDER BY id")
    contagens_antes = contagens()

    resumo = rodar()

    assert resumo == seed_demo.Resumo(pacientes_criados=0, agendamentos=27, consultas_de_ensaio=0)
    assert contagens() == contagens_antes
    assert linhas("SELECT id, observacao, consultation_id FROM appointments ORDER BY id") == ids_antes
    assert linhas("SELECT id FROM doctor_schedules ORDER BY id") == janelas_antes

def test_a_agenda_de_hoje_tem_quatro_ou_mais_cartoes_em_estados_diferentes(contas: dict[str, int], logar: Any) -> None:
    rodar()

    cartoes = logar(EMAIL_DA_CLINICA).get("/appointments", params=periodo()).json()

    assert len(cartoes) >= 4
    assert len({cartao["status"] for cartao in cartoes}) >= 4

def test_cada_medica_ve_so_a_propria_agenda(contas: dict[str, int], logar: Any) -> None:
    rodar()
    semana = {"data_inicio": (SEXTA - timedelta(days=1)).isoformat(), "data_fim": (SEXTA + timedelta(days=4)).isoformat()}

    da_clinica = logar(EMAIL_DA_CLINICA).get("/appointments", params=semana).json()
    da_cardiologista = logar(EMAIL_DA_CARDIOLOGISTA).get("/appointments", params=semana).json()

    assert {item["medico_id"] for item in da_clinica} == {contas[EMAIL_DA_CLINICA]}
    assert {item["medico_id"] for item in da_cardiologista} == {contas[EMAIL_DA_CARDIOLOGISTA]}
    assert len(da_clinica) + len(da_cardiologista) == len(
        [item for item in seed_demo.AGENDAMENTOS if -1 <= item.dias_uteis <= 2]
    )

def test_nomes_sem_cara_de_teste_e_laudos_com_as_quatro_secoes(contas: dict[str, int]) -> None:
    rodar()
    nomes = [linha.name for linha in linhas("SELECT name FROM patients")]
    laudos = [linha.laudo for linha in linhas("SELECT laudo FROM consultations WHERE laudo IS NOT NULL")]

    assert len(laudos) == len(COM_LAUDO) == 7
    assert not [nome for nome in nomes if re.search(r"teste|\d", nome, re.IGNORECASE)]
    for laudo in laudos:
        assert re.findall(r"^### (.+)$", laudo, re.MULTILINE) == ["Identificação", "Queixa principal", "História", "Conduta"]

def test_cada_realizado_tem_consulta_e_os_outros_nao_tem(contas: dict[str, int]) -> None:
    rodar()

    resultado = linhas(
        "SELECT a.observacao, a.status, a.medico_id AS agenda, c.status AS consulta, c.medico_id, c.paciente_id, "
        "a.paciente_id AS ficha, c.data, a.inicio, c.liberado_em "
        "FROM appointments a LEFT JOIN consultations c ON c.id = a.consultation_id"
    )

    for linha in resultado:
        if linha.observacao == f"seed-demo:{MARCADOR_DA_FALHA}":
            assert (linha.status, linha.consulta, linha.liberado_em) == ("realizado", "erro_processamento", None)
        elif linha.status == "realizado":
            assert linha.consulta == "finalizada"
            assert linha.liberado_em is not None
        else:
            assert linha.consulta is None
        if linha.status == "realizado":
            assert (linha.medico_id, linha.paciente_id, linha.data) == (linha.agenda, linha.ficha, linha.inicio)

def test_o_roteiro_e_coerente_com_o_estado_de_cada_atendimento() -> None:
    for item in seed_demo.AGENDAMENTOS:
        if item.status is not StatusAgendamento.REALIZADO:
            assert (item.laudo, item.atendimento, item.transcricao) == (None, seed_demo.Atendimento.IA, None)
        elif item.atendimento is seed_demo.Atendimento.FALHA:
            assert item.laudo is None and item.transcricao
        else:
            assert item.laudo

def test_o_laudo_a_mao_tem_a_marca_e_aparece_no_portal(contas: dict[str, int], cliente_paciente: TestClient) -> None:
    rodar()
    consulta = consulta_do_marcado(MARCADOR_A_MAO)
    vincular_conta_do_paciente(ficha_de(seed_demo.LUCIA))

    linha = linhas(
        "SELECT origem, status, laudo_a_mao, erro_detalhe, verificacao_laudo, liberado_em FROM consultations WHERE id = :id",
        id=consulta,
    )[0]
    portal = cliente_paciente.get("/me/consultations").json()

    assert (linha.origem, linha.status, linha.laudo_a_mao) == ("ia_local", "finalizada", True)
    assert (linha.erro_detalhe, linha.verificacao_laudo) == (None, None)
    assert linha.liberado_em is not None
    assert [(item["laudo"], item["titulo"]) for item in portal] == [(seed_demo.LAUDO_LOMBALGIA, "Laudo Médico")]

def test_a_falha_da_ia_espera_o_laudo_a_mao_e_nao_vai_ao_portal(
    contas: dict[str, int], logar: Any, cliente_paciente: TestClient
) -> None:
    rodar()
    consulta = consulta_do_marcado(MARCADOR_DA_FALHA)
    vincular_conta_do_paciente(ficha_de(seed_demo.BEATRIZ))

    detalhe = logar(EMAIL_DA_CARDIOLOGISTA).get(f"/consultations/{consulta}").json()
    portal = cliente_paciente.get("/me/consultations").json()

    assert (detalhe["origem"], detalhe["status"], detalhe["erro_detalhe"]) == ("ia_local", "erro_processamento", "laudo")
    assert (detalhe["laudo"], detalhe["laudo_a_mao"], detalhe["liberado_em"]) == (None, False, None)
    assert detalhe["transcricao"] == seed_demo.TRANSCRICAO_CANSACO
    assert portal == []

def test_o_titulo_editado_e_achado_pela_busca(contas: dict[str, int], logar: Any) -> None:
    rodar()

    corpo = logar(EMAIL_DA_CARDIOLOGISTA).get("/consultations/busca", params={"termo": "losartana"}).json()

    assert [(item["consultation_id"], item["titulo"]) for item in corpo["resultados"]] == [
        (consulta_do_marcado(MARCADOR_DO_TITULO), "Ajuste da losartana")
    ]

def test_o_ensaio_escreve_a_mao_na_falha_e_rodar_de_novo_volta_a_falha(contas: dict[str, int], logar: Any) -> None:
    rodar()
    consulta = consulta_do_marcado(MARCADOR_DA_FALHA)
    escrita = logar(EMAIL_DA_CARDIOLOGISTA).put(
        f"/consultations/{consulta}", json={"laudo": "### Conduta\nEletrocardiograma e ecocardiograma.", "titulo": "Cansaço"}
    )
    contagens_antes = contagens()

    resumo = rodar()

    assert escrita.status_code == 200
    assert (escrita.json()["status"], escrita.json()["laudo_a_mao"]) == ("finalizada", True)
    assert resumo.consultas_de_ensaio == 0
    assert contagens() == contagens_antes
    assert consulta_do_marcado(MARCADOR_DA_FALHA) == consulta
    assert linhas(
        "SELECT status, erro_detalhe, laudo, laudo_a_mao, liberado_em, titulo FROM consultations WHERE id = :id", id=consulta
    ) == [("erro_processamento", "laudo", None, False, None, None)]

@pytest.mark.parametrize("ancora", [SEXTA, SEGUNDA_SEGUINTE, SEGUNDA_SEGUINTE + timedelta(days=2)])
def test_a_semana_da_ancora_tem_agendamento_em_todo_dia_util(contas: dict[str, int], ancora: date) -> None:
    rodar(ancora)
    segunda = ancora - timedelta(days=ancora.weekday())

    assert {segunda + timedelta(days=dia) for dia in seed_demo.DIAS_UTEIS} <= dias_com_agendamento()

def test_o_mes_da_ancora_tem_agendamentos_em_tres_semanas_ou_mais(contas: dict[str, int]) -> None:
    rodar()

    semanas = {dia.isocalendar().week for dia in dias_com_agendamento() if (dia.year, dia.month) == (SEXTA.year, SEXTA.month)}

    assert len(semanas) >= 3

def test_sem_administrador_avisa_e_segue(contas: dict[str, int], capsys: pytest.CaptureFixture[str]) -> None:
    codigo = seed_demo.main(["--dia", SEXTA.isoformat()])

    assert codigo == 0
    assert seed_demo.AVISO_SEM_ADMINISTRADOR in capsys.readouterr().out
    assert contagens()["appointments"] == 27

def test_com_administrador_ativo_nao_avisa(
    contas: dict[str, int], cliente_admin: TestClient, capsys: pytest.CaptureFixture[str]
) -> None:
    codigo = seed_demo.main(["--dia", SEXTA.isoformat()])

    assert codigo == 0
    assert seed_demo.AVISO_SEM_ADMINISTRADOR not in capsys.readouterr().out

def test_administrador_inativo_conta_como_ausente(
    contas: dict[str, int], cliente_admin: TestClient, capsys: pytest.CaptureFixture[str]
) -> None:
    executar("UPDATE users SET is_active = false WHERE role = 'administrador'")

    seed_demo.main(["--dia", SEXTA.isoformat()])

    assert seed_demo.AVISO_SEM_ADMINISTRADOR in capsys.readouterr().out

def test_todo_agendamento_cai_na_grade_de_trinta_minutos_das_janelas(contas: dict[str, int]) -> None:
    rodar()

    for linha in linhas("SELECT inicio, fim FROM appointments"):
        local = linha.inicio.astimezone(FUSO)
        dentro_de_um_turno = any(
            inicio <= local.time() and (local + timedelta(minutes=30)).time() <= fim for inicio, fim in seed_demo.TURNOS
        )

        assert local.weekday() < 5
        assert local.minute in (0, 30)
        assert dentro_de_um_turno
        assert linha.fim - linha.inicio == timedelta(minutes=30)

def test_o_horario_do_roteiro_fica_livre_para_o_paciente(
    monkeypatch: pytest.MonkeyPatch, contas: dict[str, int], cliente_paciente: TestClient
) -> None:
    rodar()
    monkeypatch.setattr(appointment_service, "agora", lambda: datetime.combine(SEXTA, time(7, 0), tzinfo=FUSO))

    resposta = cliente_paciente.get(f"/doctors/{contas[EMAIL_DA_CLINICA]}/free-slots", params={"data": SEXTA.isoformat()})
    horas = [datetime.fromisoformat(slot["inicio"]).astimezone(FUSO).strftime("%H:%M") for slot in resposta.json()]

    assert "14:30" in horas
    assert "15:00" not in horas
    assert "09:00" in horas

def test_o_portal_mostra_o_laudo_da_ficha_que_ganhou_conta(contas: dict[str, int], cliente_paciente: TestClient) -> None:
    rodar()
    ficha = escalar("SELECT id FROM patients WHERE email = :email", email=seed_demo.MARIANA)
    vincular_conta_do_paciente(ficha)

    consultas = cliente_paciente.get("/me/consultations").json()

    assert len(consultas) == 1
    assert consultas[0]["laudo"] == seed_demo.LAUDO_RINITE

def test_mudar_o_dia_move_os_mesmos_registros_sem_falso_conflito(contas: dict[str, int]) -> None:
    rodar(SEXTA)
    ids_antes = linhas("SELECT id, observacao FROM appointments ORDER BY id")
    contagens_antes = contagens()

    rodar(SEGUNDA_SEGUINTE)

    assert linhas("SELECT id, observacao FROM appointments ORDER BY id") == ids_antes
    assert contagens() == contagens_antes
    assert status_dos_marcados() == STATUS_DO_ROTEIRO
    assert escalar("SELECT inicio FROM appointments WHERE id = :id", id=id_do_marcado(5)) == datetime.combine(
        SEGUNDA_SEGUINTE, time(8, 0), tzinfo=FUSO
    )
    assert escalar("SELECT inicio FROM appointments WHERE id = :id", id=id_do_marcado(1)) == datetime.combine(
        SEXTA, time(9, 0), tzinfo=FUSO
    )
    assert escalar("SELECT data FROM consultations WHERE id = (SELECT consultation_id FROM appointments WHERE id = :id)", id=id_do_marcado(5)) == datetime.combine(
        SEGUNDA_SEGUINTE, time(8, 0), tzinfo=FUSO
    )

def test_o_dia_anterior_de_uma_segunda_e_a_sexta() -> None:
    assert seed_demo.dia_util(SEGUNDA_SEGUINTE, -1) == SEXTA
    assert seed_demo.dia_util(SEXTA, 1) == SEGUNDA_SEGUINTE
    assert seed_demo.dia_util(SEXTA, 2) == SEGUNDA_SEGUINTE + timedelta(days=1)
    assert seed_demo.dia_util(SEXTA, 0) == SEXTA

def test_rodar_de_novo_reseta_o_ensaio_e_mantem_a_consulta_criada_nele(contas: dict[str, int], logar: Any) -> None:
    rodar()
    recepcao, medica = logar(EMAIL_DA_RECEPCAO), logar(EMAIL_DA_CLINICA)
    recepcao.patch(f"/appointments/{id_do_marcado(9)}/status", json={"status": "cancelado"})
    paciente_do_atendido = escalar("SELECT paciente_id FROM appointments WHERE id = :id", id=id_do_marcado(8))
    atendida = medica.post(
        "/consultations/", json={"paciente_id": paciente_do_atendido, "appointment_id": id_do_marcado(8)}
    ).json()["id"]
    consulta_do_roteiro = escalar("SELECT consultation_id FROM appointments WHERE id = :id", id=id_do_marcado(5))
    medica.put(f"/consultations/{consulta_do_roteiro}", json={"laudo": "### Identificação\nEditado no ensaio."})
    executar("UPDATE consultations SET verificacao_laudo = '{\"ok\": true}' WHERE id = :id", id=consulta_do_roteiro)

    resumo = rodar()

    assert resumo.consultas_de_ensaio == 1
    assert status_dos_marcados() == STATUS_DO_ROTEIRO
    assert escalar("SELECT consultation_id FROM appointments WHERE id = :id", id=id_do_marcado(8)) is None
    assert escalar("SELECT cancelado_em FROM appointments WHERE id = :id", id=id_do_marcado(9)) is None
    assert escalar("SELECT count(*) FROM consultations WHERE id = :id", id=atendida) == 1
    assert escalar("SELECT laudo FROM consultations WHERE id = :id", id=consulta_do_roteiro) == seed_demo.LAUDO_RINITE
    assert escalar("SELECT verificacao_laudo FROM consultations WHERE id = :id", id=consulta_do_roteiro) is None

def test_consulta_do_roteiro_apagada_no_ensaio_volta(contas: dict[str, int], logar: Any) -> None:
    rodar()
    consulta = escalar("SELECT consultation_id FROM appointments WHERE id = :id", id=id_do_marcado(5))
    logar(EMAIL_DA_CLINICA).delete(f"/consultations/{consulta}")

    rodar()

    assert contagens()["consultations"] == len(REALIZADOS)
    assert escalar("SELECT consultation_id FROM appointments WHERE id = :id", id=id_do_marcado(5)) is not None

def test_agendamento_manual_no_horario_recusa_e_desfaz_tudo(
    contas: dict[str, int], capsys: pytest.CaptureFixture[str]
) -> None:
    executar(
        "INSERT INTO patients (name, email) VALUES ('Ficha Real', 'ficha.real@exemplo.com')"
    )
    ficha = escalar("SELECT id FROM patients WHERE email = 'ficha.real@exemplo.com'")
    inicio = datetime.combine(SEXTA, time(15, 0), tzinfo=FUSO)
    executar(
        "INSERT INTO appointments (medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id) "
        "VALUES (:medico, :ficha, :inicio, :fim, 'agendado', 'recepcao', :criador)",
        medico=contas[EMAIL_DA_CLINICA],
        ficha=ficha,
        inicio=inicio,
        fim=inicio + timedelta(minutes=30),
        criador=contas[EMAIL_DA_RECEPCAO],
    )
    antes = contagens()

    codigo = seed_demo.main(["--dia", SEXTA.isoformat()])
    saida = capsys.readouterr().out

    assert codigo == 1
    assert "06/11/2026 15:00" in saida
    assert "Ficha Real" not in saida
    assert contagens() == antes

def test_janelas_diferentes_sao_recriadas_so_nas_medicas_da_demo(
    contas: dict[str, int], cliente_medico: TestClient
) -> None:
    outro_medico = escalar("SELECT id FROM users WHERE email LIKE 'medico.da.suite%'")
    for medico in (contas[EMAIL_DA_CLINICA], outro_medico):
        executar(
            "INSERT INTO doctor_schedules (medico_id, dia_semana, hora_inicio, hora_fim) VALUES (:m, 5, '07:00', '09:00')",
            m=medico,
        )
    executar("UPDATE users SET duracao_consulta_min = 45 WHERE id = :id", id=contas[EMAIL_DA_CLINICA])

    rodar()
    janelas = {
        (linha.dia_semana, linha.hora_inicio, linha.hora_fim)
        for linha in linhas(
            "SELECT dia_semana, hora_inicio, hora_fim FROM doctor_schedules WHERE medico_id = :m", m=contas[EMAIL_DA_CLINICA]
        )
    }

    assert janelas == seed_demo.JANELAS
    assert escalar("SELECT count(*) FROM doctor_schedules WHERE medico_id = :m", m=outro_medico) == 1
    assert escalar("SELECT duracao_consulta_min FROM users WHERE id = :id", id=contas[EMAIL_DA_CLINICA]) == 30

def test_ficha_que_ja_existe_nao_e_alterada(contas: dict[str, int]) -> None:
    executar(
        "INSERT INTO patients (name, email, age) VALUES ('Nome Alterado Pela Equipe', :email, 99)",
        email=seed_demo.MARIANA,
    )
    executar("INSERT INTO patients (name) VALUES ('Ficha Sem Relacao')")

    resumo = rodar()

    assert resumo.pacientes_criados == 7
    assert escalar("SELECT name FROM patients WHERE email = :email", email=seed_demo.MARIANA) == "Nome Alterado Pela Equipe"
    assert escalar("SELECT age FROM patients WHERE email = :email", email=seed_demo.MARIANA) == 99
    assert escalar("SELECT count(*) FROM patients WHERE name = 'Ficha Sem Relacao'") == 1
