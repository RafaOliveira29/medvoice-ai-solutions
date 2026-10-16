from pathlib import Path
from typing import Any, Union
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.exceptions import NotFoundError
from app.models.consultation import Consultation
from app.models.enums import StatusConsulta
from app.repositories.consultation import ConsultationRepository
from app.schemas.auth import CurrentUser
from app.schemas.consultation import ConsultationCreate, ConsultationInternalUpdate, ConsultationUpdate
from app.database import SessionLocal
from app.services.policies import (
    MENSAGEM_CONSULTA_NAO_ENCONTRADA,
    assert_pode_editar_consulta,
    assert_pode_ver_consulta,
)
from app.utils.datetime import agora
from app.utils.file_handler import MENSAGEM_AUDIO_NAO_ENCONTRADO, apagar_audio, caminho_do_audio

STATUS_QUE_LIBERAM_O_LAUDO = (StatusConsulta.FINALIZADA, StatusConsulta.ERRO_PROCESSAMENTO)

class ConsultationService:
    def __init__(self, db: Session):
        self.repository = ConsultationRepository(db)

    def get_consultations_by_medico(self, usuario: CurrentUser, limit: int, offset: int) -> list[Consultation]:
        return self.repository.get_by_medico(usuario.id, limit, offset)

    # o ator é obrigatório nos dois guards: esquecê-lo quebra a chamada em vez de pular a checagem
    def get_consultation_by_id(self, consultation_id: int, usuario: CurrentUser) -> Consultation:
        consultation = self.repository.get_by_id(consultation_id)
        if not consultation:
            raise NotFoundError(MENSAGEM_CONSULTA_NAO_ENCONTRADA)
        assert_pode_ver_consulta(usuario, consultation)
        return consultation

    def get_consultation_to_edit(self, consultation_id: int, usuario: CurrentUser) -> Consultation:
        consultation = self.get_consultation_by_id(consultation_id, usuario)
        assert_pode_editar_consulta(usuario, consultation)
        return consultation

    def create_consultation(self, consultation: ConsultationCreate, usuario: CurrentUser) -> Consultation:
        from app.services.patient import PatientService

        patient_service = PatientService(self.repository.db)
        patient_service.get_patient_by_id(consultation.paciente_id, usuario)

        return self.repository.create(consultation, medico_id=usuario.id)

    def update_consultation(
        self,
        consultation_id: int,
        consultation_update: Union[ConsultationUpdate, ConsultationInternalUpdate],
        usuario: CurrentUser,
    ) -> Consultation:
        db_consultation = self.get_consultation_to_edit(consultation_id, usuario)
        update_data = consultation_update.model_dump(exclude_unset=True)
        prescription_ids = update_data.pop("prescription_ids", None)
        if "audio_path" in update_data:
            # áudio novo, laudo novo da IA: o paciente deixa de ver a consulta até o médico salvar de novo
            update_data["liberado_em"] = None
        elif self._libera_o_laudo(db_consultation, update_data):
            update_data["liberado_em"] = agora()

        if update_data:
            self.repository.update(db_consultation, update_data)

        if prescription_ids is not None:
            prescriptions = self._resolve_prescriptions(db_consultation.paciente_id, prescription_ids)
            self.repository.set_prescriptions(db_consultation, prescriptions)

        return db_consultation

    @staticmethod
    def _libera_o_laudo(consultation: Consultation, update_data: dict[str, Any]) -> bool:
        # antes do fim do processamento a IA ainda reescreveria o laudo: liberar ali mostraria o rascunho ao paciente
        laudo = update_data.get("laudo")
        return (
            consultation.liberado_em is None
            and consultation.status in STATUS_QUE_LIBERAM_O_LAUDO
            and bool(laudo and laudo.strip())
        )

    # o pipeline roda em background, sem usuário: grava fora dos guards, e só os campos internos
    def atualizar_processamento(self, consultation_id: int, dados: ConsultationInternalUpdate) -> None:
        consultation = self.repository.get_by_id(consultation_id)
        if consultation is not None:
            self.repository.update(consultation, dados.model_dump(exclude_unset=True))

    def _resolve_prescriptions(self, paciente_id: int, prescription_ids: list):
        from app.repositories.prescription import PrescriptionRepository

        prescription_repository = PrescriptionRepository(self.repository.db)
        prescriptions = []
        for prescription_id in prescription_ids:
            prescription = prescription_repository.get_by_id(prescription_id)
            if not prescription:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Receita {prescription_id} não encontrada"
                )
            if prescription.paciente_id != paciente_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"A receita {prescription_id} pertence a outro paciente"
                )
            prescriptions.append(prescription)
        return prescriptions

    def arquivo_de_audio(self, consultation_id: int, usuario: CurrentUser) -> Path:
        # a política vem antes do arquivo: a resposta não revela se a consulta de outro prontuário tem áudio
        consulta = self.get_consultation_by_id(consultation_id, usuario)
        if not consulta.audio_path:
            raise NotFoundError(MENSAGEM_AUDIO_NAO_ENCONTRADO)
        caminho = caminho_do_audio(consulta.audio_path)
        if not caminho.is_file():
            raise NotFoundError(MENSAGEM_AUDIO_NAO_ENCONTRADO)
        return caminho

    def delete_consultation(self, consultation_id: int, usuario: CurrentUser) -> dict[str, str]:
        db_consultation = self.get_consultation_to_edit(consultation_id, usuario)
        audio_path = db_consultation.audio_path
        self.repository.delete(db_consultation)
        # o arquivo só sai depois do commit: se o banco falhar, a gravação continua com a consulta que a referencia
        apagar_audio(audio_path)
        return {"detail": "Consulta excluída com sucesso"}

    def process_consultation_data(self, consultation_id: int) -> None:
        try:
            # sem usuário no background: o guard de leitura recusaria, e a consulta ficaria em "processando"
            consultation = self.repository.get_by_id(consultation_id)
            if consultation is None or not consultation.audio_path:
                return

            # dentro do try: se a IA nem carregar, a consulta ainda termina em erro_processamento
            from app.services.transcription import get_transcription_service
            from app.services.report import get_report_service

            transcriber = get_transcription_service()
            texto_transcrito = transcriber.transcribe(str(caminho_do_audio(consultation.audio_path)))

            report_generator = get_report_service()
            patient_info = {"name": consultation.paciente.name}
            laudo_gerado = report_generator.generate_report(texto_transcrito, patient_info)

            update_data = ConsultationInternalUpdate(
                transcricao=texto_transcrito,
                laudo=laudo_gerado,
                status=StatusConsulta.FINALIZADA
            )
            self.atualizar_processamento(consultation_id, update_data)

        except Exception as e:
            import traceback
            print(f"ERRO NO PROCESSAMENTO DA CONSULTA {consultation_id}:")
            traceback.print_exc()
            self.atualizar_processamento(
                consultation_id, ConsultationInternalUpdate(status=StatusConsulta.ERRO_PROCESSAMENTO)
            )


def process_consultation_in_background(consultation_id: int):
    db = SessionLocal()
    try:
        ConsultationService(db).process_consultation_data(consultation_id)
    finally:
        db.close()
