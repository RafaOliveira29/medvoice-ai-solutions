import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Optional, Union
import pytest
from app.exceptions import ForbiddenError, NotFoundError
from app.models.consultation import Consultation
from app.models.enums import OrigemResultado, Papel
from app.models.exam_request import ExamRequest
from app.models.exam_result import ExamResult
from app.models.prescription import Prescription
from app.schemas.auth import CurrentUser
from app.services.policies import (
    assert_pode_editar_consulta,
    assert_pode_editar_o_proprio_perfil,
    assert_pode_editar_pedido,
    assert_pode_editar_receita,
    assert_pode_gerenciar_contas,
    assert_pode_gerenciar_especialidades,
    assert_pode_anexar_resultado,
    assert_pode_excluir_resultado,
    assert_pode_liberar_acesso,
    assert_pode_reagendar,
    assert_pode_ver_cadastro,
    assert_pode_ver_consulta,
    assert_pode_ver_paciente,
    assert_pode_ver_pedido,
    assert_pode_ver_receita,
    assert_pode_ver_resultado,
    prontuario_da_sessao,
)

PRONTUARIO_DO_PACIENTE = 16
OUTRO_PRONTUARIO = 17
MEDICO_DONO = 1
OUTRO_MEDICO = 2
CONTA_DO_PACIENTE = 3

def usuario(papel: Papel, patient_id: Optional[int] = None, user_id: int = MEDICO_DONO) -> CurrentUser:
    return CurrentUser(
        id=user_id,
        name=f"Conta {papel.value}",
        email=f"{papel.value}@teste.com",
        role=papel,
        specialty="clinica_geral" if papel is Papel.MEDICO else None,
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

def receita_do_prontuario(paciente_id: int) -> Prescription:
    return Prescription(paciente_id=paciente_id, medico_id=MEDICO_DONO)

def test_receita_segue_a_regra_de_leitura_da_consulta() -> None:
    receita = receita_do_prontuario(PRONTUARIO_DO_PACIENTE)

    assert assert_pode_ver_receita(usuario(Papel.MEDICO, user_id=OUTRO_MEDICO), receita) is None
    assert assert_pode_ver_receita(usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE), receita) is None
    with pytest.raises(NotFoundError, match="Receita não encontrada"):
        assert_pode_ver_receita(usuario(Papel.PACIENTE, patient_id=OUTRO_PRONTUARIO), receita)
    with pytest.raises(ForbiddenError):
        assert_pode_ver_receita(usuario(Papel.RECEPCIONISTA), receita)

def test_pedido_de_exame_segue_a_regra_de_leitura_da_consulta() -> None:
    pedido = ExamRequest(paciente_id=PRONTUARIO_DO_PACIENTE, medico_id=MEDICO_DONO)

    assert assert_pode_ver_pedido(usuario(Papel.MEDICO, user_id=OUTRO_MEDICO), pedido) is None
    assert assert_pode_ver_pedido(usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE), pedido) is None
    for patient_id in (OUTRO_PRONTUARIO, None):
        with pytest.raises(NotFoundError, match="Pedido de exame não encontrado"):
            assert_pode_ver_pedido(usuario(Papel.PACIENTE, patient_id=patient_id), pedido)
    with pytest.raises(ForbiddenError):
        assert_pode_ver_pedido(usuario(Papel.RECEPCIONISTA), pedido)

def resultado_do_prontuario(
    enviado_por_user_id: int = MEDICO_DONO, origem: OrigemResultado = OrigemResultado.MEDICO
) -> ExamResult:
    return ExamResult(paciente_id=PRONTUARIO_DO_PACIENTE, enviado_por_user_id=enviado_por_user_id, origem=origem)

def resultado_enviado_pelo_paciente() -> ExamResult:
    return resultado_do_prontuario(enviado_por_user_id=CONTA_DO_PACIENTE, origem=OrigemResultado.PACIENTE)

def test_resultado_de_exame_segue_a_regra_de_leitura_da_consulta() -> None:
    resultado = resultado_do_prontuario()

    assert assert_pode_ver_resultado(usuario(Papel.MEDICO, user_id=OUTRO_MEDICO), resultado) is None
    assert assert_pode_ver_resultado(usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE), resultado) is None
    for patient_id in (OUTRO_PRONTUARIO, None):
        with pytest.raises(NotFoundError, match="Resultado de exame não encontrado"):
            assert_pode_ver_resultado(usuario(Papel.PACIENTE, patient_id=patient_id), resultado)
    with pytest.raises(ForbiddenError):
        assert_pode_ver_resultado(usuario(Papel.RECEPCIONISTA), resultado)

def test_medico_anexa_em_qualquer_ficha_e_o_paciente_so_na_dele() -> None:
    assert assert_pode_anexar_resultado(usuario(Papel.MEDICO), OUTRO_PRONTUARIO) is None
    assert assert_pode_anexar_resultado(usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE), PRONTUARIO_DO_PACIENTE) is None
    for patient_id in (OUTRO_PRONTUARIO, None):
        with pytest.raises(NotFoundError, match="Paciente não encontrado"):
            assert_pode_anexar_resultado(usuario(Papel.PACIENTE, patient_id=patient_id), PRONTUARIO_DO_PACIENTE)
    with pytest.raises(ForbiddenError):
        assert_pode_anexar_resultado(usuario(Papel.RECEPCIONISTA), PRONTUARIO_DO_PACIENTE)

def test_so_o_medico_que_enviou_exclui_o_resultado() -> None:
    assert assert_pode_excluir_resultado(usuario(Papel.MEDICO, user_id=MEDICO_DONO), resultado_do_prontuario()) is None
    with pytest.raises(NotFoundError, match="Resultado de exame não encontrado"):
        assert_pode_excluir_resultado(usuario(Papel.MEDICO, user_id=OUTRO_MEDICO), resultado_do_prontuario())

@pytest.mark.parametrize("papel", [Papel.RECEPCIONISTA, Papel.PACIENTE])
def test_quem_nao_e_medico_nunca_exclui_resultado_nem_o_que_enviou(papel: Papel) -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_excluir_resultado(
            usuario(papel, patient_id=PRONTUARIO_DO_PACIENTE, user_id=MEDICO_DONO), resultado_do_prontuario()
        )

@pytest.mark.parametrize("medico", [MEDICO_DONO, OUTRO_MEDICO])
def test_qualquer_medico_exclui_o_resultado_enviado_pelo_paciente(medico: int) -> None:
    assert assert_pode_excluir_resultado(usuario(Papel.MEDICO, user_id=medico), resultado_enviado_pelo_paciente()) is None

# a isenção é do médico: a própria conta do paciente, pela regra da equipe, continua recusada
@pytest.mark.parametrize("papel", [Papel.RECEPCIONISTA, Papel.PACIENTE, Papel.ADMINISTRADOR])
def test_so_o_medico_tem_a_isencao_do_resultado_enviado_pelo_paciente(papel: Papel) -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_excluir_resultado(
            usuario(papel, patient_id=PRONTUARIO_DO_PACIENTE, user_id=CONTA_DO_PACIENTE),
            resultado_enviado_pelo_paciente(),
        )

REGISTROS_EDITAVEIS = pytest.mark.parametrize(
    ("assert_pode_editar", "registro", "mensagem"),
    [
        (
            assert_pode_editar_consulta,
            Consultation(paciente_id=PRONTUARIO_DO_PACIENTE, medico_id=MEDICO_DONO),
            "Consulta não encontrada",
        ),
        (
            assert_pode_editar_receita,
            Prescription(paciente_id=PRONTUARIO_DO_PACIENTE, medico_id=MEDICO_DONO),
            "Receita não encontrada",
        ),
        (
            assert_pode_editar_pedido,
            ExamRequest(paciente_id=PRONTUARIO_DO_PACIENTE, medico_id=MEDICO_DONO),
            "Pedido de exame não encontrado",
        ),
    ],
    ids=["consulta", "receita", "pedido"],
)

@REGISTROS_EDITAVEIS
def test_so_o_medico_dono_edita(
    assert_pode_editar: Callable[[CurrentUser, Union[Consultation, Prescription, ExamRequest]], None],
    registro: Union[Consultation, Prescription, ExamRequest],
    mensagem: str,
) -> None:
    assert assert_pode_editar(usuario(Papel.MEDICO, user_id=MEDICO_DONO), registro) is None

@REGISTROS_EDITAVEIS
def test_outro_medico_recebe_404_para_editar_o_que_nao_e_dele(
    assert_pode_editar: Callable[[CurrentUser, Union[Consultation, Prescription, ExamRequest]], None],
    registro: Union[Consultation, Prescription, ExamRequest],
    mensagem: str,
) -> None:
    with pytest.raises(NotFoundError, match=mensagem):
        assert_pode_editar(usuario(Papel.MEDICO, user_id=OUTRO_MEDICO), registro)

@REGISTROS_EDITAVEIS
@pytest.mark.parametrize("papel", [Papel.RECEPCIONISTA, Papel.PACIENTE])
def test_quem_nao_e_medico_nunca_edita_registro_clinico(
    assert_pode_editar: Callable[[CurrentUser, Union[Consultation, Prescription, ExamRequest]], None],
    registro: Union[Consultation, Prescription, ExamRequest],
    mensagem: str,
    papel: Papel,
) -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_editar(usuario(papel, patient_id=PRONTUARIO_DO_PACIENTE, user_id=MEDICO_DONO), registro)

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.RECEPCIONISTA])
def test_medico_e_recepcionista_veem_o_cadastro_de_qualquer_paciente(papel: Papel) -> None:
    assert assert_pode_ver_paciente(usuario(papel), OUTRO_PRONTUARIO) is None

def test_paciente_ve_so_o_proprio_cadastro() -> None:
    paciente = usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE)

    assert assert_pode_ver_paciente(paciente, PRONTUARIO_DO_PACIENTE) is None
    for patient_id in (OUTRO_PRONTUARIO, None):
        with pytest.raises(NotFoundError, match="Paciente não encontrado"):
            assert_pode_ver_paciente(usuario(Papel.PACIENTE, patient_id=patient_id), PRONTUARIO_DO_PACIENTE)

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.RECEPCIONISTA])
def test_medico_e_recepcionista_liberam_o_acesso_do_paciente(papel: Papel) -> None:
    assert assert_pode_liberar_acesso(usuario(papel)) is None

def test_paciente_nao_libera_acesso_nem_o_proprio() -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_liberar_acesso(usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE))

def test_so_a_recepcao_reagenda() -> None:
    assert assert_pode_reagendar(usuario(Papel.RECEPCIONISTA)) is None

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.PACIENTE, Papel.ADMINISTRADOR])
def test_quem_nao_e_recepcao_nunca_reagenda(papel: Papel) -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_reagendar(usuario(papel, patient_id=PRONTUARIO_DO_PACIENTE if papel is Papel.PACIENTE else None))

def test_o_prontuario_do_portal_vem_da_sessao_do_paciente() -> None:
    assert prontuario_da_sessao(usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE)) == PRONTUARIO_DO_PACIENTE

@pytest.mark.parametrize(
    ("papel", "patient_id"),
    [(Papel.PACIENTE, None), (Papel.MEDICO, None), (Papel.RECEPCIONISTA, None)],
    ids=["paciente-sem-prontuario", "medico", "recepcionista"],
)
def test_sem_prontuario_na_sessao_o_portal_falha_fechado(papel: Papel, patient_id: Optional[int]) -> None:
    with pytest.raises(ForbiddenError):
        prontuario_da_sessao(usuario(papel, patient_id=patient_id))

ADMINISTRADOR = usuario(Papel.ADMINISTRADOR, user_id=MEDICO_DONO)

# o administrador gerencia contas, nunca o prontuário: toda regra clínica termina em 403 para ele, sem exceção por id
POLITICAS_CLINICAS: dict[str, Callable[[], object]] = {
    "ver-consulta": lambda: assert_pode_ver_consulta(ADMINISTRADOR, consulta_do_prontuario(PRONTUARIO_DO_PACIENTE)),
    "ver-receita": lambda: assert_pode_ver_receita(ADMINISTRADOR, receita_do_prontuario(PRONTUARIO_DO_PACIENTE)),
    "ver-pedido": lambda: assert_pode_ver_pedido(
        ADMINISTRADOR, ExamRequest(paciente_id=PRONTUARIO_DO_PACIENTE, medico_id=MEDICO_DONO)
    ),
    "ver-resultado": lambda: assert_pode_ver_resultado(ADMINISTRADOR, resultado_do_prontuario()),
    "anexar-resultado": lambda: assert_pode_anexar_resultado(ADMINISTRADOR, PRONTUARIO_DO_PACIENTE),
    "excluir-resultado": lambda: assert_pode_excluir_resultado(ADMINISTRADOR, resultado_do_prontuario()),
    "editar-consulta": lambda: assert_pode_editar_consulta(
        ADMINISTRADOR, Consultation(paciente_id=PRONTUARIO_DO_PACIENTE, medico_id=MEDICO_DONO)
    ),
    "editar-receita": lambda: assert_pode_editar_receita(ADMINISTRADOR, receita_do_prontuario(PRONTUARIO_DO_PACIENTE)),
    "editar-pedido": lambda: assert_pode_editar_pedido(
        ADMINISTRADOR, ExamRequest(paciente_id=PRONTUARIO_DO_PACIENTE, medico_id=MEDICO_DONO)
    ),
    "prontuario-do-portal": lambda: prontuario_da_sessao(ADMINISTRADOR),
    "liberar-acesso": lambda: assert_pode_liberar_acesso(ADMINISTRADOR),
    "reagendar": lambda: assert_pode_reagendar(ADMINISTRADOR),
    "ver-paciente-pelo-prontuario": lambda: assert_pode_ver_paciente(ADMINISTRADOR, PRONTUARIO_DO_PACIENTE),
}

@pytest.mark.parametrize("politica", POLITICAS_CLINICAS.values(), ids=POLITICAS_CLINICAS.keys())
def test_administrador_recebe_403_em_toda_regra_clinica(politica: Callable[[], object]) -> None:
    with pytest.raises(ForbiddenError):
        politica()

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.RECEPCIONISTA, Papel.ADMINISTRADOR])
def test_equipe_e_administrador_abrem_os_dados_cadastrais(papel: Papel) -> None:
    assert assert_pode_ver_cadastro(usuario(papel)) is None

def test_paciente_nao_abre_dados_cadastrais_fora_do_portal() -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_ver_cadastro(usuario(Papel.PACIENTE, patient_id=PRONTUARIO_DO_PACIENTE))

def test_so_o_administrador_gerencia_contas() -> None:
    assert assert_pode_gerenciar_contas(ADMINISTRADOR) is None
    for papel in (Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE):
        with pytest.raises(ForbiddenError):
            assert_pode_gerenciar_contas(usuario(papel, patient_id=PRONTUARIO_DO_PACIENTE))

def test_so_o_administrador_gerencia_especialidades() -> None:
    assert assert_pode_gerenciar_especialidades(ADMINISTRADOR) is None
    for papel in (Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE):
        with pytest.raises(ForbiddenError):
            assert_pode_gerenciar_especialidades(usuario(papel, patient_id=PRONTUARIO_DO_PACIENTE))

def test_politica_nao_carrega_o_fastapi() -> None:
    codigo = "import sys, app.services.policies; print('fastapi' in sys.modules)"

    saida = subprocess.run(
        [sys.executable, "-c", codigo], capture_output=True, text=True, check=True, cwd=Path(__file__).resolve().parents[1]
    ).stdout

    assert saida.strip() == "False"

@pytest.mark.parametrize("papel", [Papel.MEDICO, Papel.RECEPCIONISTA])
def test_medico_e_recepcionista_editam_o_proprio_perfil(papel: Papel) -> None:
    assert_pode_editar_o_proprio_perfil(usuario(papel))

@pytest.mark.parametrize("papel", [Papel.PACIENTE, Papel.ADMINISTRADOR])
def test_paciente_e_administrador_nao_editam_perfil_por_aqui(papel: Papel) -> None:
    with pytest.raises(ForbiddenError):
        assert_pode_editar_o_proprio_perfil(usuario(papel, patient_id=PRONTUARIO_DO_PACIENTE if papel is Papel.PACIENTE else None))
