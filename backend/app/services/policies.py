from typing import Optional
from app.exceptions import ForbiddenError, NotFoundError
from app.models.consultation import Consultation
from app.models.enums import Papel
from app.models.exam_request import ExamRequest
from app.models.exam_result import ExamResult
from app.models.prescription import Prescription
from app.schemas.auth import CurrentUser

MENSAGEM_CONSULTA_NAO_ENCONTRADA = "Consulta não encontrada"
MENSAGEM_RECEITA_NAO_ENCONTRADA = "Receita não encontrada"
MENSAGEM_PEDIDO_NAO_ENCONTRADO = "Pedido de exame não encontrado"
MENSAGEM_RESULTADO_NAO_ENCONTRADO = "Resultado de exame não encontrado"
MENSAGEM_PACIENTE_NAO_ENCONTRADO = "Paciente não encontrado"
MENSAGEM_SEM_PRONTUARIO = "Sua conta ainda não está ligada a um prontuário."
MENSAGEM_AGENDA_DE_OUTRO_MEDICO = "Você só pode ver a própria agenda."

def _assert_pode_ver_registro_clinico(usuario: CurrentUser, paciente_id: int, mensagem: str) -> None:
    if usuario.role is Papel.MEDICO:
        return
    if usuario.role is Papel.PACIENTE:
        # 404, e não 403: o paciente não pode descobrir que o registro de outro prontuário existe
        if paciente_id != usuario.patient_id:
            raise NotFoundError(mensagem)
        return
    raise ForbiddenError()

def _assert_pode_editar_registro_clinico(usuario: CurrentUser, medico_id: int, mensagem: str) -> None:
    if usuario.role is not Papel.MEDICO:
        raise ForbiddenError()
    # o médico lê o prontuário inteiro, mas o registro de outro médico some para escrita: 404, como o inexistente
    if medico_id != usuario.id:
        raise NotFoundError(mensagem)

def assert_pode_ver_consulta(usuario: CurrentUser, consulta: Consultation) -> None:
    _assert_pode_ver_registro_clinico(usuario, consulta.paciente_id, MENSAGEM_CONSULTA_NAO_ENCONTRADA)

def assert_pode_ver_receita(usuario: CurrentUser, receita: Prescription) -> None:
    _assert_pode_ver_registro_clinico(usuario, receita.paciente_id, MENSAGEM_RECEITA_NAO_ENCONTRADA)

def assert_pode_ver_pedido(usuario: CurrentUser, pedido: ExamRequest) -> None:
    _assert_pode_ver_registro_clinico(usuario, pedido.paciente_id, MENSAGEM_PEDIDO_NAO_ENCONTRADO)

def assert_pode_ver_resultado(usuario: CurrentUser, resultado: ExamResult) -> None:
    _assert_pode_ver_registro_clinico(usuario, resultado.paciente_id, MENSAGEM_RESULTADO_NAO_ENCONTRADO)

# quem lê o prontuário pode anexar a ele: o médico em qualquer ficha, o paciente só na dele
def assert_pode_anexar_resultado(usuario: CurrentUser, paciente_id: int) -> None:
    _assert_pode_ver_registro_clinico(usuario, paciente_id, MENSAGEM_PACIENTE_NAO_ENCONTRADO)

def assert_pode_editar_consulta(usuario: CurrentUser, consulta: Consultation) -> None:
    _assert_pode_editar_registro_clinico(usuario, consulta.medico_id, MENSAGEM_CONSULTA_NAO_ENCONTRADA)

def assert_pode_editar_receita(usuario: CurrentUser, receita: Prescription) -> None:
    _assert_pode_editar_registro_clinico(usuario, receita.medico_id, MENSAGEM_RECEITA_NAO_ENCONTRADA)

def assert_pode_editar_pedido(usuario: CurrentUser, pedido: ExamRequest) -> None:
    _assert_pode_editar_registro_clinico(usuario, pedido.medico_id, MENSAGEM_PEDIDO_NAO_ENCONTRADO)

# o médico exclui o que anexou e qualquer PDF enviado pelo paciente, que pode chegar errado e só a equipe clínica retira;
# o anexado por outro médico some para escrita, e o paciente exclui o dele só pelo portal
def assert_pode_excluir_resultado(usuario: CurrentUser, resultado: ExamResult) -> None:
    if usuario.role is Papel.MEDICO and resultado.enviado_pelo_paciente:
        return
    _assert_pode_editar_registro_clinico(usuario, resultado.enviado_por_user_id, MENSAGEM_RESULTADO_NAO_ENCONTRADO)

def prontuario_da_sessao(usuario: CurrentUser) -> int:
    # falha fechada: sem prontuário, 403 — um filtro por paciente_id nulo leria como "sem filtro"
    if usuario.role is not Papel.PACIENTE or usuario.patient_id is None:
        raise ForbiddenError(MENSAGEM_SEM_PRONTUARIO)
    return usuario.patient_id

def assert_pode_liberar_acesso(usuario: CurrentUser) -> None:
    if usuario.role not in (Papel.MEDICO, Papel.RECEPCIONISTA):
        raise ForbiddenError()

# a gestão de contas é só do administrador; ele, por sua vez, não passa em nenhuma regra clínica acima
def assert_pode_gerenciar_contas(usuario: CurrentUser) -> None:
    if usuario.role is not Papel.ADMINISTRADOR:
        raise ForbiddenError()

# o cadastro de especialidades é da administração da clínica, como as contas que dependem dele
def assert_pode_gerenciar_especialidades(usuario: CurrentUser) -> None:
    if usuario.role is not Papel.ADMINISTRADOR:
        raise ForbiddenError()

# o próprio perfil é da equipe: o paciente lê e altera os dados dele pelo /me, e o administrador não se altera por rota alguma
def assert_pode_editar_o_proprio_perfil(usuario: CurrentUser) -> None:
    if usuario.role is not Papel.MEDICO and usuario.role is not Papel.RECEPCIONISTA:
        raise ForbiddenError()

def assert_pode_ver_paciente(usuario: CurrentUser, paciente_id: int) -> None:
    # médico e recepcionista atendem a clínica inteira; o paciente só enxerga o próprio prontuário
    if usuario.role in (Papel.MEDICO, Papel.RECEPCIONISTA):
        return
    if usuario.role is Papel.PACIENTE:
        if paciente_id != usuario.patient_id:
            raise NotFoundError(MENSAGEM_PACIENTE_NAO_ENCONTRADO)
        return
    raise ForbiddenError()

# só os dados cadastrais da ficha (nome, contato): o administrador entra aqui, mas nunca na regra do prontuário acima
def assert_pode_ver_cadastro(usuario: CurrentUser) -> None:
    if usuario.role not in (Papel.MEDICO, Papel.RECEPCIONISTA, Papel.ADMINISTRADOR):
        raise ForbiddenError()

def assert_pode_reagendar(usuario: CurrentUser) -> None:
    if usuario.role is not Papel.RECEPCIONISTA:
        raise ForbiddenError()

def medico_da_agenda(usuario: CurrentUser, medico_id: Optional[int]) -> Optional[int]:
    # a recepção filtra a clínica inteira; None é "todos os médicos"
    if usuario.role is Papel.RECEPCIONISTA:
        return medico_id
    if usuario.role is Papel.MEDICO:
        # recusado, e não trocado pelo próprio id: um filtro sobrescrito em silêncio esconderia o erro de quem chamou
        if medico_id is not None and medico_id != usuario.id:
            raise ForbiddenError(MENSAGEM_AGENDA_DE_OUTRO_MEDICO)
        return usuario.id
    raise ForbiddenError()
