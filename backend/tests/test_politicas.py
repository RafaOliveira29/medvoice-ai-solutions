import subprocess
import sys
from pathlib import Path
from typing import Optional
import pytest
from app.exceptions import ForbiddenError, NotFoundError
from app.models.consultation import Consultation
from app.models.enums import Especialidade, Papel
from app.schemas.auth import CurrentUser
from app.services.policies import assert_pode_ver_consulta

PRONTUARIO_DO_PACIENTE = 16
OUTRO_PRONTUARIO = 17

def usuario(papel: Papel, patient_id: Optional[int] = None) -> CurrentUser:
    return CurrentUser(
        id=1,
        name=f"Conta {papel.value}",
        email=f"{papel.value}@teste.com",
        role=papel,
        specialty=Especialidade.CLINICA_GERAL if papel is Papel.MEDICO else None,
        patient_id=patient_id,
    )

def consulta_do_prontuario(paciente_id: int) -> Consultation:
    return Consultation(paciente_id=paciente_id)

def test_medico_ve_consulta_de_qualquer_prontuario() -> None:
    assert assert_pode_ver_consulta(usuario(Papel.MEDICO), consulta_do_prontuario(OUTRO_PRONTUARIO)) is None

def test_paciente_ve_consulta_do_proprio_prontuario() -> None:
    paciente = usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE)

    assert assert_pode_ver_consulta(paciente, consulta_do_prontuario(PRONTUARIO_DO_PACIENTE)) is None

@pytest.mark.parametrize(
    "patient_id", [OUTRO_PRONTUARIO, None], ids=["paciente-de-outro-prontuario", "paciente-sem-prontuario"]
)
def test_paciente_recebe_404_para_consulta_que_nao_e_dele(patient_id: Optional[int]) -> None:
    paciente = usuario(Papel.PACIENTE, patient_id=patient_id)

    with pytest.raises(NotFoundError, match="Consulta não encontrada"):
        assert_pode_ver_consulta(paciente, consulta_do_prontuario(PRONTUARIO_DO_PACIENTE))

def test_recepcionista_recebe_403_para_conteudo_clinico() -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_ver_consulta(usuario(Papel.RECEPCIONISTA), consulta_do_prontuario(PRONTUARIO_DO_PACIENTE))

def test_politica_nao_carrega_o_fastapi() -> None:
    codigo = "import sys, app.services.policies; print('fastapi' in sys.modules)"

    saida = subprocess.run(
        [sys.executable, "-c", codigo], capture_output=True, text=True, check=True, cwd=Path(__file__).resolve().parents[1]
    ).stdout

    assert saida.strip() == "False"
