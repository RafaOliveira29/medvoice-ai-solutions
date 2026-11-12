from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Optional
from sqlalchemy.orm import Session
from app.exceptions import BusinessRuleError, InvalidDataError, NotFoundError
from app.models.enums import OrigemResultado, Papel
from app.models.exam_result import ExamResult
from app.repositories.exam_result import ExamResultRepository
from app.schemas.auth import CurrentUser
from app.schemas.exam_result import (
    NOME_ORIGINAL_MAXIMO,
    BuscaResultadoDeExameResponse,
    BuscaResultadosDeExameResponse,
    ExamResultResponse,
)
from app.services.patient import PatientService
from app.services.policies import (
    MENSAGEM_RESULTADO_NAO_ENCONTRADO,
    assert_pode_anexar_resultado,
    assert_pode_excluir_resultado,
    assert_pode_ver_resultado,
    prontuario_da_sessao,
)
from app.utils.documento import (
    MENSAGEM_DOCUMENTO_NAO_ENCONTRADO,
    apagar_documento,
    caminho_do_documento,
    gravar_pdf,
    validar_pdf,
)
from app.utils.trecho import limpar_trecho

MENSAGEM_EXAME_INEXISTENTE = "O exame informado não existe."
MENSAGEM_EXAME_DE_OUTRO_PACIENTE = "O exame informado é de outro paciente."
MENSAGEM_ANEXADO_PELA_CLINICA = "Este resultado foi anexado pela clínica e fica no prontuário."
MENSAGEM_LIGADO_A_EXAME = "Este resultado está ligado a um exame do pedido e não pode ser excluído."
NOME_PADRAO = "resultado.pdf"

ORIGEM_POR_PAPEL = {Papel.MEDICO: OrigemResultado.MEDICO, Papel.PACIENTE: OrigemResultado.PACIENTE}

@dataclass(frozen=True)
class EnvioDeResultado:
    arquivo: BinaryIO
    tamanho: Optional[int]
    nome_original: Optional[str]
    titulo: Optional[str] = None
    exam_request_item_id: Optional[int] = None

class ExamResultService:
    def __init__(self, db: Session):
        self.repository = ExamResultRepository(db)
        self.patient_service = PatientService(db)

    def get_exam_result_by_id(self, exam_result_id: int, usuario: CurrentUser) -> ExamResult:
        resultado = self.repository.get_by_id(exam_result_id)
        if not resultado:
            raise NotFoundError(MENSAGEM_RESULTADO_NAO_ENCONTRADO)
        assert_pode_ver_resultado(usuario, resultado)
        return resultado

    def get_exam_result_to_delete(self, exam_result_id: int, usuario: CurrentUser) -> ExamResult:
        resultado = self.get_exam_result_by_id(exam_result_id, usuario)
        assert_pode_excluir_resultado(usuario, resultado)
        return resultado

    def buscar(
        self, termo: str, paciente_id: Optional[int], limit: int, offset: int, usuario: CurrentUser
    ) -> BuscaResultadosDeExameResponse:
        linhas = self.repository.search(termo, usuario.id, paciente_id, limit, offset)
        return BuscaResultadosDeExameResponse(
            total=self.repository.count_search(termo, usuario.id, paciente_id),
            resultados=[
                BuscaResultadoDeExameResponse(**{**linha._asdict(), "trecho": limpar_trecho(linha.trecho)})
                for linha in linhas
            ],
        )

    def ver_pela_equipe(self, exam_result_id: int, usuario: CurrentUser) -> ExamResultResponse:
        return ExamResultResponse.da_sessao(self.get_exam_result_by_id(exam_result_id, usuario), usuario.id)

    def get_exam_results_by_patient(self, patient_id: int, usuario: CurrentUser) -> list[ExamResultResponse]:
        self.patient_service.get_patient_by_id(patient_id, usuario)
        return [
            ExamResultResponse.da_sessao(resultado, usuario.id)
            for resultado in self.repository.get_by_paciente_id(patient_id)
        ]

    def anexar_pela_equipe(self, patient_id: int, envio: EnvioDeResultado, usuario: CurrentUser) -> ExamResultResponse:
        return ExamResultResponse.da_sessao(self.anexar(patient_id, envio, usuario), usuario.id)

    def anexar(self, patient_id: int, envio: EnvioDeResultado, usuario: CurrentUser) -> ExamResult:
        assert_pode_anexar_resultado(usuario, patient_id)
        self.patient_service.get_patient_by_id(patient_id, usuario)
        self._conferir_exame(patient_id, envio.exam_request_item_id, usuario)

        texto = validar_pdf(envio.arquivo, envio.tamanho)
        nome_do_arquivo = gravar_pdf(envio.arquivo)
        resultado = ExamResult(
            paciente_id=patient_id,
            exam_request_item_id=envio.exam_request_item_id,
            origem=ORIGEM_POR_PAPEL[usuario.role],
            enviado_por_user_id=usuario.id,
            titulo=envio.titulo or None,
            nome_original=self._nome_original(envio.nome_original),
            arquivo=nome_do_arquivo,
            tamanho_bytes=envio.tamanho,
            texto=texto,
        )
        # o arquivo só fica se a linha ficar: sem ela, ninguém mais o alcançaria
        try:
            return self.repository.create(resultado)
        except BaseException:
            apagar_documento(nome_do_arquivo)
            raise

    def resultados_da_sessao(self, usuario: CurrentUser) -> list[ExamResult]:
        return self.repository.get_by_paciente_id(prontuario_da_sessao(usuario))

    def anexar_pela_sessao(self, envio: EnvioDeResultado, usuario: CurrentUser) -> ExamResult:
        return self.anexar(prontuario_da_sessao(usuario), envio, usuario)

    # a conta sem ficha leva o 403 do portal antes de tudo; o id de outro prontuário cai no 404 do guard de leitura
    def arquivo_da_sessao(self, exam_result_id: int, usuario: CurrentUser) -> Path:
        prontuario_da_sessao(usuario)
        return self.arquivo_do_resultado(exam_result_id, usuario)

    def arquivo_do_resultado(self, exam_result_id: int, usuario: CurrentUser) -> Path:
        resultado = self.get_exam_result_by_id(exam_result_id, usuario)
        caminho = caminho_do_documento(resultado.arquivo)
        if not caminho.is_file():
            raise NotFoundError(MENSAGEM_DOCUMENTO_NAO_ENCONTRADO)
        return caminho

    def excluir(self, exam_result_id: int, usuario: CurrentUser) -> None:
        self._apagar(self.get_exam_result_to_delete(exam_result_id, usuario))

    # o paciente exclui só o que ele mesmo enviou e não ligou a um exame: o resto é prontuário da clínica
    def excluir_pela_sessao(self, exam_result_id: int, usuario: CurrentUser) -> None:
        prontuario_da_sessao(usuario)
        resultado = self.get_exam_result_by_id(exam_result_id, usuario)
        if not resultado.enviado_pelo_paciente or resultado.enviado_por_user_id != usuario.id:
            raise BusinessRuleError(MENSAGEM_ANEXADO_PELA_CLINICA)
        if resultado.exam_request_item_id is not None:
            raise BusinessRuleError(MENSAGEM_LIGADO_A_EXAME)
        self._apagar(resultado)

    # o arquivo sai depois do commit: se o banco falha, o registro e o PDF continuam juntos
    def _apagar(self, resultado: ExamResult) -> None:
        nome_do_arquivo = resultado.arquivo
        self.repository.delete(resultado)
        apagar_documento(nome_do_arquivo)

    def _conferir_exame(self, patient_id: int, exam_request_item_id: Optional[int], usuario: CurrentUser) -> None:
        if exam_request_item_id is None:
            return
        exame = self.repository.get_exame(exam_request_item_id)
        if exame is None:
            raise InvalidDataError(MENSAGEM_EXAME_INEXISTENTE)
        if exame.pedido.paciente_id != patient_id:
            # o paciente não pode descobrir que o exame de outro prontuário existe: a mesma resposta do inexistente
            if usuario.role is Papel.PACIENTE:
                raise InvalidDataError(MENSAGEM_EXAME_INEXISTENTE)
            raise InvalidDataError(MENSAGEM_EXAME_DE_OUTRO_PACIENTE)

    @staticmethod
    def _nome_original(nome: Optional[str]) -> str:
        return (Path(nome or "").name.strip() or NOME_PADRAO)[:NOME_ORIGINAL_MAXIMO]
