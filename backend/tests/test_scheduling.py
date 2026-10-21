import subprocess
import sys
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
import pytest
from app.services.scheduling import Janela, Ocupacao, Slot, gerar_slots_livres

BACKEND_DIR = Path(__file__).resolve().parents[1]
FUSO = ZoneInfo("America/Sao_Paulo")
SEGUNDA = date(2026, 11, 2)
SABADO = date(2026, 11, 7)
MANHA_DE_SEGUNDA = [Janela(dia_semana=0, hora_inicio=time(8, 0), hora_fim=time(12, 0))]
MUITO_ANTES = datetime(2026, 11, 1, 0, 0, tzinfo=timezone.utc)

def local(hora: int, minuto: int = 0, dia: date = SEGUNDA) -> datetime:
    return datetime.combine(dia, time(hora, minuto), tzinfo=FUSO)

def inicios(slots: list[Slot]) -> list[str]:
    return [slot.inicio.astimezone(FUSO).strftime("%H:%M") for slot in slots]

def gerar(
    janelas: list[Janela] = MANHA_DE_SEGUNDA,
    duracao_min: int = 30,
    data: date = SEGUNDA,
    ocupados: tuple[Ocupacao, ...] = (),
    agora: datetime = MUITO_ANTES,
    antecedencia_min: int = 0,
) -> list[Slot]:
    return gerar_slots_livres(janelas, duracao_min, data, ocupados, agora, antecedencia_min, FUSO)

def test_o_motor_importa_sem_framework_sem_orm_e_sem_configuracao() -> None:
    codigo = (
        f"import sys; sys.path.insert(0, {str(BACKEND_DIR)!r}); "
        "import app.services.scheduling; "
        "print(sorted(m for m in ('fastapi', 'sqlalchemy', 'app.config') if m in sys.modules))"
    )
    resultado = subprocess.run(
        [sys.executable, "-I", "-c", codigo], capture_output=True, text=True, cwd=BACKEND_DIR.parent, timeout=60
    )

    assert resultado.returncode == 0, resultado.stderr
    assert resultado.stdout.strip() == "[]"

def test_ultimo_slot_e_o_que_cabe_inteiro_na_janela() -> None:
    janela = [Janela(dia_semana=0, hora_inicio=time(8, 0), hora_fim=time(11, 45))]

    slots = gerar(janelas=janela)

    assert inicios(slots)[-1] == "11:00"
    assert slots[-1].fim == local(11, 30)
    assert "11:30" not in inicios(slots) and "11:45" not in inicios(slots)

def test_dia_sem_janela_devolve_lista_vazia() -> None:
    assert gerar(data=SABADO) == []

def test_janela_de_outro_dia_da_semana_nao_vale() -> None:
    janela_de_terca = [Janela(dia_semana=1, hora_inicio=time(8, 0), hora_fim=time(12, 0))]

    assert gerar(janelas=janela_de_terca) == []

def test_slot_que_comeca_antes_de_agora_mais_antecedencia_some_e_o_exato_aparece() -> None:
    agora = local(9, 10).astimezone(timezone.utc)

    slots = gerar(agora=agora, antecedencia_min=50)

    assert inicios(slots)[0] == "10:00"
    assert "09:30" not in inicios(slots)

def test_sem_antecedencia_o_slot_que_comeca_agora_aparece_e_o_que_ja_comecou_nao() -> None:
    slots = gerar(agora=local(9, 0))

    assert inicios(slots) == ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"]

@pytest.mark.parametrize("status", ["cancelado", "faltou", "realizado"])
def test_agendamento_que_nao_ocupa_devolve_o_horario(status: str) -> None:
    slots = gerar(ocupados=(Ocupacao(inicio=local(9, 0), status=status),))

    assert "09:00" in inicios(slots)

@pytest.mark.parametrize("status", ["agendado", "confirmado"])
def test_agendamento_ativo_tira_o_horario(status: str) -> None:
    slots = gerar(ocupados=(Ocupacao(inicio=local(9, 0), status=status),))

    assert "09:00" not in inicios(slots)
    assert len(slots) == 7

def test_dois_turnos_no_mesmo_dia_deixam_o_almoco_sem_horario() -> None:
    turnos = [
        Janela(dia_semana=0, hora_inicio=time(14, 0), hora_fim=time(18, 0)),
        Janela(dia_semana=0, hora_inicio=time(8, 0), hora_fim=time(12, 0)),
    ]

    slots = gerar(janelas=turnos, duracao_min=60)

    assert inicios(slots) == ["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "17:00"]

def test_duracao_que_nao_cabe_na_sobra_nao_gera_slot() -> None:
    janela = [Janela(dia_semana=0, hora_inicio=time(8, 0), hora_fim=time(8, 45))]

    assert inicios(gerar(janelas=janela)) == ["08:00"]
    assert gerar(janelas=janela, duracao_min=60) == []

def test_slot_e_montado_no_fuso_da_clinica_e_comparado_em_utc() -> None:
    ocupado_em_utc = Ocupacao(inicio=datetime(2026, 11, 2, 11, 0, tzinfo=timezone.utc), status="agendado")

    slots = gerar(ocupados=(ocupado_em_utc,))

    assert gerar()[0].inicio.astimezone(timezone.utc) == datetime(2026, 11, 2, 11, 0, tzinfo=timezone.utc)
    assert "08:00" not in inicios(slots)

def test_slots_saem_em_ordem_e_com_a_duracao_do_medico() -> None:
    slots = gerar(duracao_min=45)

    assert [slot.inicio for slot in slots] == sorted(slot.inicio for slot in slots)
    assert all(slot.fim - slot.inicio == timedelta(minutes=45) for slot in slots)

@pytest.mark.parametrize("duracao_min", [0, -30])
def test_duracao_que_nao_e_positiva_e_recusada(duracao_min: int) -> None:
    with pytest.raises(ValueError):
        gerar(duracao_min=duracao_min)
