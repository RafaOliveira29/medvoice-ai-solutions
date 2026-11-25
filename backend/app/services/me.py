from sqlalchemy.orm import Session
from app.exceptions import ForbiddenError
from app.models.consultation import titulo_do_laudo
from app.models.patient import Patient
from app.repositories.consultation import ConsultationRepository
from app.repositories.exam_request import ExamRequestRepository
from app.repositories.patient import PatientRepository
from app.schemas.auth import CurrentUser
from app.schemas.me import MeConsultationResponse, MeExamRequestResponse, MePatientResponse, MePatientUpdate
from app.services.policies import MENSAGEM_SEM_PRONTUARIO, prontuario_da_sessao

# o prontuário vem sempre da sessão, nunca de um id da requisição: não há o que trocar para ler o de outra pessoa
class MeService:
    def __init__(self, db: Session):
        self.patients = PatientRepository(db)
        self.consultations = ConsultationRepository(db)
        self.exam_requests = ExamRequestRepository(db)

    def ver_cadastro(self, usuario: CurrentUser) -> MePatientResponse:
        return MePatientResponse.model_validate(self._ficha(usuario))

    def atualizar_cadastro(self, usuario: CurrentUser, dados: MePatientUpdate) -> MePatientResponse:
        atualizada = self.patients.update(self._ficha(usuario), dados.model_dump(exclude_unset=True))
        return MePatientResponse.model_validate(atualizada)

    def consultas_liberadas(self, usuario: CurrentUser) -> list[MeConsultationResponse]:
        return [
            MeConsultationResponse(
                id=consulta.id,
                data=consulta.data,
                liberado_em=consulta.liberado_em,
                titulo=titulo_do_laudo(consulta.titulo, consulta.origem, consulta.laudo_a_mao, consulta.laudo is not None),
                laudo=consulta.laudo,
                medico_nome=consulta.medico.name,
            )
            for consulta in self.consultations.get_liberadas_do_paciente(prontuario_da_sessao(usuario))
        ]

    def pedidos_de_exame(self, usuario: CurrentUser) -> list[MeExamRequestResponse]:
        return [
            MeExamRequestResponse.model_validate(pedido)
            for pedido in self.exam_requests.get_by_paciente_id(prontuario_da_sessao(usuario))
        ]

    def _ficha(self, usuario: CurrentUser) -> Patient:
        ficha = self.patients.get_by_id(prontuario_da_sessao(usuario))
        if ficha is None:
            raise ForbiddenError(MENSAGEM_SEM_PRONTUARIO)
        return ficha
