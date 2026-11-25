import logging
import traceback
from dataclasses import dataclass
from datetime import time
from pathlib import Path
from typing import Any, BinaryIO, Optional, Union
from fastapi import HTTPException, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from app.config import settings
from app.exceptions import BusinessRuleError, FalhaNaIA, InvalidDataError, NotFoundError, PayloadTooLargeError
from app.models.consultation import LAUDO_MAXIMO, Consultation, tem_texto_alem_dos_cabecalhos, titulo_a_gravar
from app.models.enums import CausaErroProcessamento, OrigemConsulta, StatusAgendamento, StatusConsulta
from app.repositories.appointment import AppointmentRepository
from app.repositories.consultation import ConsultationRepository
from app.schemas.auth import CurrentUser
from app.schemas.consultation import (
    BuscaLaudosResponse,
    BuscaResultadoResponse,
    ConsultationCreate,
    ConsultationImport,
    ConsultationInternalUpdate,
    ConsultationUpdate,
)
from app.database import SessionLocal
from app.services.appointment import (
    MENSAGEM_AGENDAMENTO_DE_OUTRO_PACIENTE,
    MENSAGEM_AGENDAMENTO_JA_VINCULADO,
    MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO,
    validar_transicao,
)
from app.services.policies import (
    MENSAGEM_CONSULTA_NAO_ENCONTRADA,
    assert_pode_editar_consulta,
    assert_pode_ver_consulta,
)
from app.utils.datetime import agora, combinar
from app.utils.documento import (
    MENSAGEM_DOCUMENTO_NAO_ENCONTRADO,
    apagar_documento,
    caminho_do_documento,
    gravar_pdf,
    nome_do_envio,
    validar_pdf,
)
from app.utils.file_handler import MENSAGEM_AUDIO_NAO_ENCONTRADO, apagar_audio, caminho_do_audio
from app.utils.trecho import limpar_trecho

STATUS_QUE_LIBERAM_O_LAUDO = (StatusConsulta.FINALIZADA, StatusConsulta.ERRO_PROCESSAMENTO)
HORA_DO_LAUDO_IMPORTADO = time(12)
MENSAGEM_LAUDO_IMPORTADO_SOMENTE_LEITURA = "O laudo importado é somente leitura: o texto é o do documento de origem."
MENSAGEM_AUDIO_EM_LAUDO_IMPORTADO = "O laudo importado não recebe áudio."
MENSAGEM_AUDIO_EM_LAUDO_A_MAO = "O laudo escrito à mão não recebe áudio."
MENSAGEM_LAUDO_A_MAO_VAZIO = "Escreva ao menos uma seção do laudo."
NOME_PADRAO_DO_LAUDO = "laudo.pdf"

@dataclass(frozen=True)
class PdfDoLaudo:
    arquivo: BinaryIO
    tamanho: Optional[int]
    nome_original: Optional[str]

logger = logging.getLogger(__name__)

class ConsultationService:
    def __init__(self, db: Session):
        self.repository = ConsultationRepository(db)
        self.appointments = AppointmentRepository(db)

    def get_consultations_by_medico(self, usuario: CurrentUser, limit: int, offset: int) -> list[Consultation]:
        return self.repository.get_by_medico(usuario.id, limit, offset)

    # a leitura do prontuário é da clínica, mas a busca é só do próprio médico: o escopo vem da sessão, nunca da URL
    def buscar_laudos(
        self, termo: str, paciente_id: Optional[int], limit: int, offset: int, usuario: CurrentUser
    ) -> BuscaLaudosResponse:
        linhas = self.repository.search(termo, usuario.id, paciente_id, limit, offset)
        return BuscaLaudosResponse(
            total=self.repository.count_search(termo, usuario.id, paciente_id),
            resultados=[
                BuscaResultadoResponse(**{**linha._asdict(), "trecho": limpar_trecho(linha.trecho)})
                for linha in linhas
            ],
        )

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

    # vem antes de gravar: um envio recusado não deixa arquivo órfão no disco
    def conferir_envio_de_audio(self, consultation_id: int, tamanho: Optional[int], usuario: CurrentUser) -> None:
        consultation = self.get_consultation_to_edit(consultation_id, usuario)
        if consultation.origem is OrigemConsulta.IMPORTADO:
            raise BusinessRuleError(MENSAGEM_AUDIO_EM_LAUDO_IMPORTADO)
        # o laudo da IA sobrescreveria o texto do médico
        if consultation.laudo_a_mao:
            raise BusinessRuleError(MENSAGEM_AUDIO_EM_LAUDO_A_MAO)
        if tamanho is None or tamanho > settings.MAX_UPLOAD_BYTES:
            limite_em_mb = settings.MAX_UPLOAD_BYTES // (1024 * 1024)
            raise PayloadTooLargeError(f"O áudio passa do limite de {limite_em_mb} MB e não foi gravado.")

    def create_consultation(self, consultation: ConsultationCreate, usuario: CurrentUser) -> Consultation:
        from app.services.patient import PatientService

        patient_service = PatientService(self.repository.db)
        patient_service.get_patient_by_id(consultation.paciente_id, usuario)

        if consultation.appointment_id is not None:
            return self._atender_agendamento(consultation, usuario)
        return self.repository.create(consultation, medico_id=usuario.id)

    def importar_laudo(
        self, paciente_id: int, dados: ConsultationImport, pdf: PdfDoLaudo, usuario: CurrentUser
    ) -> Consultation:
        from app.services.patient import PatientService

        PatientService(self.repository.db).get_patient_by_id(paciente_id, usuario)
        texto = validar_pdf(pdf.arquivo, pdf.tamanho)
        nome_do_arquivo = gravar_pdf(pdf.arquivo)
        consulta = Consultation(
            paciente_id=paciente_id,
            medico_id=usuario.id,
            # a data é a do documento: o histórico ordena pelo evento clínico, não pelo momento da importação
            data=combinar(dados.data_documento, HORA_DO_LAUDO_IMPORTADO),
            status=StatusConsulta.FINALIZADA,
            origem=OrigemConsulta.IMPORTADO,
            laudo=texto[:LAUDO_MAXIMO] if texto else None,
            titulo=dados.titulo,
            clinica_origem=dados.clinica_origem,
            medico_externo=dados.medico_externo,
            data_documento=dados.data_documento,
            arquivo=nome_do_arquivo,
            nome_original=nome_do_envio(pdf.nome_original, NOME_PADRAO_DO_LAUDO),
            tamanho_bytes=pdf.tamanho,
        )
        # o arquivo só fica se a linha ficar: sem ela, ninguém mais o alcançaria
        try:
            return self.repository.importar(consulta)
        except BaseException:
            apagar_documento(nome_do_arquivo)
            raise

    def _atender_agendamento(self, consultation: ConsultationCreate, usuario: CurrentUser) -> Consultation:
        # a linha travada faz o segundo pedido pelo mesmo agendamento esperar e já ler o vínculo gravado pelo primeiro
        agendamento = self.appointments.get_para_atualizar(consultation.appointment_id)
        # o de outro médico responde igual ao inexistente: o id enviado não revela que o agendamento existe
        if agendamento is None or agendamento.medico_id != usuario.id:
            raise NotFoundError(MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO)
        if agendamento.paciente_id != consultation.paciente_id:
            raise BusinessRuleError(MENSAGEM_AGENDAMENTO_DE_OUTRO_PACIENTE)
        if agendamento.consultation_id is not None:
            raise BusinessRuleError(MENSAGEM_AGENDAMENTO_JA_VINCULADO)
        validar_transicao(
            agendamento.status, StatusAgendamento.REALIZADO, usuario.role, agendamento.inicio, agendamento.fim, agora()
        )
        # a consulta só entra no commit do agendamento: ou os dois ficam gravados, ou nenhum
        consulta = self.repository.adicionar(consultation, usuario.id)
        self.appointments.atualizar(
            agendamento, {"status": StatusAgendamento.REALIZADO, "consultation_id": consulta.id}
        )
        return consulta

    def update_consultation(
        self,
        consultation_id: int,
        consultation_update: Union[ConsultationUpdate, ConsultationInternalUpdate],
        usuario: CurrentUser,
    ) -> Consultation:
        db_consultation = self.get_consultation_to_edit(consultation_id, usuario)
        update_data = consultation_update.model_dump(exclude_unset=True)
        if update_data.get("laudo") is not None and self._sem_laudo_da_ia_a_caminho(db_consultation):
            # liberar ao paciente um laudo só de cabeçalhos seria entregar um documento vazio
            if not tem_texto_alem_dos_cabecalhos(update_data["laudo"]):
                raise InvalidDataError(MENSAGEM_LAUDO_A_MAO_VAZIO)
            update_data.update(laudo_a_mao=True, status=StatusConsulta.FINALIZADA, erro_detalhe=None)
        if update_data.get("titulo", "") is None:
            del update_data["titulo"]
        elif "titulo" in update_data:
            update_data["titulo"] = titulo_a_gravar(
                update_data["titulo"],
                db_consultation.origem,
                update_data.get("laudo_a_mao", db_consultation.laudo_a_mao),
            )
        # a chave basta: até um laudo nulo adulteraria o documento, e o CHECK do banco o transformaria em 500
        if db_consultation.origem is OrigemConsulta.IMPORTADO and "laudo" in update_data:
            raise BusinessRuleError(MENSAGEM_LAUDO_IMPORTADO_SOMENTE_LEITURA)
        prescription_ids = update_data.pop("prescription_ids", None)
        if "laudo" in update_data or "audio_path" in update_data:
            # a verificação descreve o texto da IA: depois que o médico salva, ou com áudio novo, ela não vale mais
            update_data["verificacao_laudo"] = None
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

    # sem áudio na fila nem processamento em curso, nenhum laudo da IA viria sobrescrever o texto do médico
    @staticmethod
    def _sem_laudo_da_ia_a_caminho(consultation: Consultation) -> bool:
        return (
            consultation.origem is OrigemConsulta.IA_LOCAL
            and not consultation.laudo_a_mao
            and (
                consultation.status is StatusConsulta.ERRO_PROCESSAMENTO
                or (consultation.status is StatusConsulta.PENDENTE and consultation.audio_path is None)
            )
        )

    @staticmethod
    def _libera_o_laudo(consultation: Consultation, update_data: dict[str, Any]) -> bool:
        # antes do fim do processamento a IA ainda reescreveria o laudo: liberar ali mostraria o rascunho ao paciente
        laudo = update_data.get("laudo")
        return (
            consultation.liberado_em is None
            and update_data.get("status", consultation.status) in STATUS_QUE_LIBERAM_O_LAUDO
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

    # a política vem antes do arquivo, como no áudio: o 404 não revela se o laudo de outro prontuário tem PDF
    def arquivo_do_laudo(self, consultation_id: int, usuario: CurrentUser) -> Path:
        consulta = self.get_consultation_by_id(consultation_id, usuario)
        if not consulta.arquivo:
            raise NotFoundError(MENSAGEM_DOCUMENTO_NAO_ENCONTRADO)
        caminho = caminho_do_documento(consulta.arquivo)
        if not caminho.is_file():
            raise NotFoundError(MENSAGEM_DOCUMENTO_NAO_ENCONTRADO)
        return caminho

    def delete_consultation(self, consultation_id: int, usuario: CurrentUser) -> dict[str, str]:
        db_consultation = self.get_consultation_to_edit(consultation_id, usuario)
        audio_path = db_consultation.audio_path
        arquivo = db_consultation.arquivo
        self.repository.delete(db_consultation)
        # os arquivos só saem depois do commit: se o banco falhar, eles continuam com a consulta que os referencia
        apagar_audio(audio_path)
        apagar_documento(arquivo)
        return {"detail": "Consulta excluída com sucesso"}

    def process_consultation_data(self, consultation_id: int) -> None:
        etapa = CausaErroProcessamento.BANCO
        texto_transcrito: Optional[str] = None
        try:
            # sem usuário no background: o guard de leitura recusaria, e a consulta ficaria em "processando"
            consultation = self.repository.get_by_id(consultation_id)
            if consultation is None or not consultation.audio_path:
                return

            # dentro do try: se a IA nem carregar, a consulta ainda termina em erro_processamento
            etapa = CausaErroProcessamento.TRANSCRICAO
            from app.services.transcription import get_transcription_service

            transcriber = get_transcription_service()
            texto_transcrito = transcriber.transcribe(str(caminho_do_audio(consultation.audio_path)))

            # gravada antes do Gemini: a tela do laudo só mostra a etapa "Gerando o laudo" quando a transcrição já existe
            etapa = CausaErroProcessamento.BANCO
            self.atualizar_processamento(consultation_id, ConsultationInternalUpdate(transcricao=texto_transcrito))

            etapa = CausaErroProcessamento.LAUDO
            from app.services.report import get_report_service

            report_generator = get_report_service()
            patient_info = {"name": consultation.paciente.name}
            laudo_gerado = report_generator.generate_report(texto_transcrito, patient_info)

            etapa = CausaErroProcessamento.BANCO
            update_data = ConsultationInternalUpdate(
                transcricao=texto_transcrito,
                laudo=laudo_gerado.texto,
                verificacao_laudo=laudo_gerado.verificacao,
                status=StatusConsulta.FINALIZADA,
                erro_detalhe=None,
            )
            self.atualizar_processamento(consultation_id, update_data)
            logger.info("Consulta %s processada.", consultation_id)

        except Exception as erro:
            # um erro do banco deixa a transação abortada: sem desfazer, a gravação da falha também estouraria
            self.repository.db.rollback()
            causa = self._causa_da_falha(erro, etapa)
            self._registrar_no_log(consultation_id, causa, erro)
            self._gravar_falha(consultation_id, causa, texto_transcrito)

    @staticmethod
    def _causa_da_falha(erro: Exception, etapa: CausaErroProcessamento) -> CausaErroProcessamento:
        if isinstance(erro, FalhaNaIA):
            return erro.causa
        if isinstance(erro, SQLAlchemyError):
            return CausaErroProcessamento.BANCO
        return etapa

    @staticmethod
    def _registrar_no_log(consultation_id: int, causa: CausaErroProcessamento, erro: Exception) -> None:
        # nunca a mensagem nem o traceback: o erro do SQLAlchemy repete os parâmetros (transcrição e laudo), e o do Gemini, trecho do prompt
        origem = traceback.extract_tb(erro.__traceback__)[-1]
        logger.error(
            "Falha no processamento da consulta %s: causa=%s, tipo=%s, em %s:%s.",
            consultation_id,
            causa.value,
            type(erro.__cause__ or erro).__name__,
            Path(origem.filename).name,
            origem.lineno,
        )

    def _gravar_falha(
        self, consultation_id: int, causa: CausaErroProcessamento, texto_transcrito: Optional[str]
    ) -> None:
        dados: dict[str, Any] = {"status": StatusConsulta.ERRO_PROCESSAMENTO, "erro_detalhe": causa}
        if texto_transcrito is not None:
            # o laudo falhou depois da transcrição: o médico não perde o que o Whisper já fez
            dados["transcricao"] = texto_transcrito
        try:
            self.atualizar_processamento(consultation_id, ConsultationInternalUpdate(**dados))
        except Exception as erro:
            self.repository.db.rollback()
            logger.error(
                "A consulta %s ficou sem o registro da falha (tipo=%s): a varredura do próximo início do servidor a encerra.",
                consultation_id,
                type(erro).__name__,
            )

    def encerrar_processamentos_interrompidos(self) -> int:
        return self.repository.encerrar_processamentos_interrompidos()


def process_consultation_in_background(consultation_id: int) -> None:
    db = SessionLocal()
    try:
        ConsultationService(db).process_consultation_data(consultation_id)
    finally:
        db.close()


# a tarefa em segundo plano morre com o processo (restart, --reload): o que ficou em "processando" não termina mais
def encerrar_processamentos_interrompidos() -> None:
    db = SessionLocal()
    try:
        encerradas = ConsultationService(db).encerrar_processamentos_interrompidos()
    except SQLAlchemyError as erro:
        # o servidor sobe mesmo sem banco, como antes da varredura: cada rota responde pela própria falha
        logger.error("A varredura das consultas interrompidas não rodou (tipo=%s).", type(erro).__name__)
        return
    finally:
        db.close()
    if encerradas:
        logger.warning("%s consulta(s) em processamento interrompidas pelo reinício do servidor.", encerradas)
