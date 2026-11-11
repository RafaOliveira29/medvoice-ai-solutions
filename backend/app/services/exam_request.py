from typing import Optional
from sqlalchemy.orm import Session
from app.exceptions import InvalidDataError, NotFoundError
from app.models.exam_request import ExamRequest, ExamRequestItem
from app.repositories.consultation import ConsultationRepository
from app.repositories.exam_request import ExamRequestRepository
from app.schemas.auth import CurrentUser
from app.schemas.exam_request import ExamRequestCreate, ExamRequestItemUpdate, ExamRequestUpdate
from app.services.patient import PatientService
from app.services.policies import MENSAGEM_PEDIDO_NAO_ENCONTRADO, assert_pode_editar_pedido, assert_pode_ver_pedido

MENSAGEM_CONSULTA_INEXISTENTE = "A consulta informada não existe."
MENSAGEM_CONSULTA_DE_OUTRO_PACIENTE = "A consulta informada é de outro paciente."

class ExamRequestService:
    def __init__(self, db: Session):
        self.repository = ExamRequestRepository(db)
        self.consultation_repository = ConsultationRepository(db)
        self.patient_service = PatientService(db)

    def get_exam_request_by_id(self, exam_request_id: int, usuario: CurrentUser) -> ExamRequest:
        pedido = self.repository.get_by_id(exam_request_id)
        if not pedido:
            raise NotFoundError(MENSAGEM_PEDIDO_NAO_ENCONTRADO)
        assert_pode_ver_pedido(usuario, pedido)
        return pedido

    def get_exam_request_to_edit(self, exam_request_id: int, usuario: CurrentUser) -> ExamRequest:
        pedido = self.get_exam_request_by_id(exam_request_id, usuario)
        assert_pode_editar_pedido(usuario, pedido)
        return pedido

    def get_exam_requests_by_patient(self, patient_id: int, usuario: CurrentUser) -> list[ExamRequest]:
        self.patient_service.get_patient_by_id(patient_id, usuario)
        return self.repository.get_by_paciente_id(patient_id)

    def create_exam_request(self, dados: ExamRequestCreate, usuario: CurrentUser) -> ExamRequest:
        self.patient_service.get_patient_by_id(dados.paciente_id, usuario)
        self._conferir_consulta(dados.paciente_id, dados.consultation_id)
        pedido = ExamRequest(
            paciente_id=dados.paciente_id,
            medico_id=usuario.id,
            consultation_id=dados.consultation_id,
            indicacao_clinica=dados.indicacao_clinica,
            exames=[ExamRequestItem(ordem=ordem, descricao=exame.descricao) for ordem, exame in enumerate(dados.exames)],
        )
        return self.repository.create(pedido)

    def update_exam_request(self, exam_request_id: int, dados: ExamRequestUpdate, usuario: CurrentUser) -> ExamRequest:
        pedido = self.get_exam_request_to_edit(exam_request_id, usuario)
        enviados = dados.model_fields_set

        if "consultation_id" in enviados:
            self._conferir_consulta(pedido.paciente_id, dados.consultation_id)
            pedido.consultation_id = dados.consultation_id
        if "indicacao_clinica" in enviados:
            pedido.indicacao_clinica = dados.indicacao_clinica
        if dados.exames is not None:
            pedido.exames = self._exames_com_ids_estaveis(pedido, dados.exames)

        return self.repository.save(pedido)

    def delete_exam_request(self, exam_request_id: int, usuario: CurrentUser) -> None:
        pedido = self.get_exam_request_to_edit(exam_request_id, usuario)
        self.repository.delete(pedido)

    def _conferir_consulta(self, paciente_id: int, consultation_id: Optional[int]) -> None:
        if consultation_id is None:
            return
        consulta = self.consultation_repository.get_by_id(consultation_id)
        if consulta is None:
            raise InvalidDataError(MENSAGEM_CONSULTA_INEXISTENTE)
        if consulta.paciente_id != paciente_id:
            raise InvalidDataError(MENSAGEM_CONSULTA_DE_OUTRO_PACIENTE)

    # o id mantém o exame, onde o resultado vai se pendurar; sem id é exame novo; o que não veio sai do pedido
    @staticmethod
    def _exames_com_ids_estaveis(pedido: ExamRequest, exames: list[ExamRequestItemUpdate]) -> list[ExamRequestItem]:
        atuais = {exame.id: exame for exame in pedido.exames}
        vistos: set[int] = set()
        resultado = []
        for ordem, exame in enumerate(exames):
            if exame.id is None:
                resultado.append(ExamRequestItem(ordem=ordem, descricao=exame.descricao))
                continue
            if exame.id not in atuais:
                raise InvalidDataError(f"O exame {exame.id} não pertence a este pedido.")
            if exame.id in vistos:
                raise InvalidDataError(f"O exame {exame.id} aparece mais de uma vez.")
            vistos.add(exame.id)
            atual = atuais[exame.id]
            atual.ordem = ordem
            atual.descricao = exame.descricao
            resultado.append(atual)
        return resultado
