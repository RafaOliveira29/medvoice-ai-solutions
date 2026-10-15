from app.exceptions import ForbiddenError, NotFoundError
from app.models.consultation import Consultation
from app.models.enums import Papel
from app.schemas.auth import CurrentUser

MENSAGEM_CONSULTA_NAO_ENCONTRADA = "Consulta não encontrada"

def assert_pode_ver_consulta(usuario: CurrentUser, consulta: Consultation) -> None:
    if usuario.role is Papel.MEDICO:
        return
    if usuario.role is Papel.PACIENTE:
        # 404, e não 403: o paciente não pode descobrir que a consulta de outro prontuário existe
        if consulta.paciente_id != usuario.patient_id:
            raise NotFoundError(MENSAGEM_CONSULTA_NAO_ENCONTRADA)
        return
    raise ForbiddenError()
