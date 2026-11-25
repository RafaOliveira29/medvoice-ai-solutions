from collections.abc import Callable
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.config import settings
from app.exceptions import BusinessRuleError, ForbiddenError, InvalidDataError, NotFoundError
from app.models.appointment import Appointment
from app.models.enums import QUEM_PODE, TRANSICOES_VALIDAS, OrigemAgendamento, Papel, StatusAgendamento
from app.models.user import User
from app.repositories.appointment import AppointmentRepository
from app.repositories.doctor_schedule import DoctorScheduleRepository
from app.repositories.patient import PatientRepository
from app.repositories.user import UserRepository
from app.schemas.appointment import (
    AppointmentCreate,
    AppointmentReschedule,
    AppointmentResponse,
    FiltroDaAgenda,
    MeAppointmentCreate,
    ResumoDaAgendaResponse,
)
from app.schemas.auth import CurrentUser
from app.schemas.doctor import DoctorPublicResponse, FreeSlotResponse
from app.services.policies import (
    MENSAGEM_PACIENTE_NAO_ENCONTRADO,
    assert_pode_reagendar,
    medico_da_agenda,
    prontuario_da_sessao,
)
from app.services.scheduling import STATUS_QUE_OCUPAM_O_HORARIO, Janela, Ocupacao, gerar_slots_livres
from app.utils.datetime import agora, combinar, fuso_local

MENSAGEM_TRANSICAO_INVALIDA = "Essa mudança de status não é permitida."
MENSAGEM_FALTA_ANTES_DO_FIM = "A falta só pode ser marcada depois do fim do horário."
MENSAGEM_CANCELAMENTO_DEPOIS_DO_INICIO = "O agendamento já começou e não pode mais ser cancelado."
MENSAGEM_MEDICO_NAO_ENCONTRADO = "Médico não encontrado"
MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO = "Agendamento não encontrado"
MENSAGEM_REALIZADO_PELA_CONSULTA = "O atendimento é registrado pela gravação da consulta."
MENSAGEM_AGENDAMENTO_DE_OUTRO_PACIENTE = "Esse agendamento é de outro paciente."
MENSAGEM_AGENDAMENTO_JA_VINCULADO = "Esse agendamento já tem uma consulta registrada."
MENSAGEM_HORARIO_OCUPADO = "Esse horário acabou de ser ocupado."
MENSAGEM_HORARIO_INDISPONIVEL = "Esse horário não está mais disponível."
MENSAGEM_PACIENTE_JA_AGENDADO = "O paciente já tem um agendamento nesse horário."
MENSAGEM_REAGENDAMENTO_SO_ATIVO = "Só um agendamento agendado ou confirmado pode ser reagendado."
MENSAGEM_REAGENDAMENTO_DEPOIS_DO_FIM = "O agendamento já terminou e não pode mais ser reagendado."
MENSAGEM_MESMO_HORARIO = "Escolha um horário diferente do atual."
MENSAGEM_MEDICO_INATIVO = "Esse médico não está mais atendendo; cancele e agende com outro."
MENSAGEM_PERIODO_INVALIDO = "O período vai de 1 a 31 dias, com o fim igual ou depois do início."
MENSAGEM_PERIODO_OU_PACIENTE = "Informe o período (de 1 a 31 dias) ou o paciente."
MENSAGEM_PERIODO_INCOMPLETO = "Informe o início e o fim do período."
MENSAGEM_PAGINACAO_SEM_PACIENTE = "A paginação só vale na lista de um paciente."
LIMITE_PADRAO_DA_LISTA_DO_PACIENTE = 50
DIAS_MAXIMOS_DO_PERIODO = 31
INDICE_DO_HORARIO_ATIVO = "uq_appointments_medico_id_inicio_ativo"
STATUS_ATIVOS = [StatusAgendamento(status) for status in sorted(STATUS_QUE_OCUPAM_O_HORARIO)]

def validar_transicao(
    atual: StatusAgendamento,
    novo: StatusAgendamento,
    papel: Papel,
    inicio: datetime,
    fim: datetime,
    agora: datetime,
) -> None:
    if novo not in TRANSICOES_VALIDAS[atual]:
        raise BusinessRuleError(MENSAGEM_TRANSICAO_INVALIDA)
    if papel not in QUEM_PODE[(atual, novo)]:
        raise ForbiddenError()
    if novo is StatusAgendamento.FALTOU and fim >= agora:
        raise InvalidDataError(MENSAGEM_FALTA_ANTES_DO_FIM)
    if novo is StatusAgendamento.CANCELADO and papel is Papel.PACIENTE and inicio <= agora:
        raise BusinessRuleError(MENSAGEM_CANCELAMENTO_DEPOIS_DO_INICIO)

def violou_restricao(erro: IntegrityError, nome: str) -> bool:
    return getattr(getattr(erro.orig, "diag", None), "constraint_name", None) == nome

class AppointmentService:
    def __init__(self, db: Session):
        self.repository = AppointmentRepository(db)
        self.users = UserRepository(db)
        self.patients = PatientRepository(db)
        self.schedules = DoctorScheduleRepository(db)

    def medicos_ativos(self, specialty: Optional[str]) -> list[DoctorPublicResponse]:
        return [
            DoctorPublicResponse(
                id=medico.id, name=medico.name, specialty=medico.specialty, specialty_nome=medico.specialty_nome
            )
            for medico in self.users.listar_medicos_ativos(specialty)
        ]

    def horarios_livres(self, medico_id: int, dia: date, usuario: CurrentUser) -> list[FreeSlotResponse]:
        medico = self.users.get_medico_ativo(medico_id)
        if medico is None:
            raise NotFoundError(MENSAGEM_MEDICO_NAO_ENCONTRADO)
        fuso = fuso_local()
        momento = agora()
        # além do prazo é um dia sem horário, não um erro; o dia que já passou a própria grade deixa vazio
        if self._alem_do_prazo(dia, momento, fuso):
            return []
        inicio, fim = self._periodo(dia, dia)
        ocupados = [
            Ocupacao(inicio=ocupado_em, status=status)
            for ocupado_em, status in self.repository.ocupacoes_do_medico(medico.id, inicio, fim)
        ]
        # a mesma regra dos agendamentos: a antecedência é do paciente, e a equipe vê o que ainda não começou
        antecedencia_min = settings.AGENDA_ANTECEDENCIA_MIN if usuario.role is Papel.PACIENTE else 0
        slots = gerar_slots_livres(
            self._janelas(medico.id), medico.duracao_consulta_min, dia, ocupados, momento, antecedencia_min, fuso
        )
        return [
            FreeSlotResponse(inicio=slot.inicio.astimezone(timezone.utc), fim=slot.fim.astimezone(timezone.utc))
            for slot in slots
        ]

    def listar_agenda(self, usuario: CurrentUser, filtro: FiltroDaAgenda) -> list[AppointmentResponse]:
        # o paciente_id também passa pelo filtro do médico: ele vê o histórico do paciente só com ele mesmo
        medico = medico_da_agenda(usuario, filtro.medico_id)
        if (filtro.data_inicio is None) != (filtro.data_fim is None):
            raise InvalidDataError(MENSAGEM_PERIODO_INCOMPLETO)
        if filtro.paciente_id is None:
            # a lista do período vem inteira: a paginação seria ignorada, então é recusada
            if filtro.limit is not None or filtro.offset is not None:
                raise InvalidDataError(MENSAGEM_PAGINACAO_SEM_PACIENTE)
            if filtro.data_inicio is None or filtro.data_fim is None:
                raise InvalidDataError(MENSAGEM_PERIODO_OU_PACIENTE)
            inicio, fim = self._periodo(filtro.data_inicio, filtro.data_fim)
            itens = self.repository.listar(inicio, fim, medico_id=medico, status=filtro.status)
            return [self._resposta(item) for item in itens]
        inicio_opcional: Optional[datetime] = None
        fim_opcional: Optional[datetime] = None
        if filtro.data_inicio is not None and filtro.data_fim is not None:
            inicio_opcional, fim_opcional = self._periodo(filtro.data_inicio, filtro.data_fim, com_teto=False)
        itens = self.repository.listar(
            inicio_opcional,
            fim_opcional,
            medico_id=medico,
            paciente_id=filtro.paciente_id,
            status=filtro.status,
            mais_recentes_primeiro=True,
            limit=filtro.limit if filtro.limit is not None else LIMITE_PADRAO_DA_LISTA_DO_PACIENTE,
            offset=filtro.offset or 0,
        )
        return [self._resposta(item) for item in itens]

    # o mesmo escopo da lista do paciente na agenda: o médico conta só os agendamentos dele
    def resumo_do_paciente(self, usuario: CurrentUser, paciente_id: int) -> ResumoDaAgendaResponse:
        medico = medico_da_agenda(usuario, None)
        totais = self.repository.contar_por_situacao(medico_id=medico, paciente_id=paciente_id)
        return ResumoDaAgendaResponse(**{situacao.value: totais.get(situacao, 0) for situacao in StatusAgendamento})

    def listar_do_paciente(
        self, usuario: CurrentUser, data_inicio: date, data_fim: date, status: tuple[StatusAgendamento, ...] = ()
    ) -> list[AppointmentResponse]:
        paciente = prontuario_da_sessao(usuario)
        inicio, fim = self._periodo(data_inicio, data_fim)
        itens = self.repository.listar(inicio, fim, paciente_id=paciente, status=status)
        return [self._resposta(item) for item in itens]

    # a recepção encaixa quem está no balcão: qualquer horário da grade que ainda não começou
    def agendar_pela_recepcao(self, dados: AppointmentCreate, usuario: CurrentUser) -> AppointmentResponse:
        return self._agendar(dados.medico_id, dados.paciente_id, dados.inicio, OrigemAgendamento.RECEPCAO, 0, usuario)

    def agendar_pelo_paciente(self, dados: MeAppointmentCreate, usuario: CurrentUser) -> AppointmentResponse:
        return self._agendar(
            dados.medico_id,
            prontuario_da_sessao(usuario),
            dados.inicio,
            OrigemAgendamento.PACIENTE,
            settings.AGENDA_ANTECEDENCIA_MIN,
            usuario,
        )

    def mudar_status(
        self, appointment_id: int, novo: StatusAgendamento, usuario: CurrentUser
    ) -> AppointmentResponse:
        agendamento = self.repository.get_para_atualizar(appointment_id)
        if agendamento is None:
            raise NotFoundError(MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO)
        return self._aplicar(agendamento, novo, usuario)

    def mudar_status_do_paciente(
        self, appointment_id: int, novo: StatusAgendamento, usuario: CurrentUser
    ) -> AppointmentResponse:
        paciente = prontuario_da_sessao(usuario)
        agendamento = self.repository.get_para_atualizar(appointment_id)
        # o de outro paciente responde igual ao inexistente: o id na URL não revela que o agendamento existe
        if agendamento is None or agendamento.paciente_id != paciente:
            raise NotFoundError(MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO)
        return self._aplicar(agendamento, novo, usuario)

    def buscar(self, appointment_id: int, usuario: CurrentUser) -> AppointmentResponse:
        assert_pode_reagendar(usuario)
        agendamento = self.repository.get_by_id(appointment_id)
        if agendamento is None:
            raise NotFoundError(MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO)
        return self._resposta(agendamento)

    def reagendar(
        self, appointment_id: int, dados: AppointmentReschedule, usuario: CurrentUser
    ) -> AppointmentResponse:
        assert_pode_reagendar(usuario)
        agendamento = self.repository.get_para_atualizar(appointment_id)
        if agendamento is None:
            raise NotFoundError(MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO)
        if agendamento.status not in (StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO):
            raise BusinessRuleError(MENSAGEM_REAGENDAMENTO_SO_ATIVO)
        # depois do fim o caso é falta e agendamento novo: reagendar apagaria a falta dos registros
        if agendamento.fim <= agora():
            raise BusinessRuleError(MENSAGEM_REAGENDAMENTO_DEPOIS_DO_FIM)
        if dados.inicio == agendamento.inicio:
            raise InvalidDataError(MENSAGEM_MESMO_HORARIO)
        medico = self.users.get_medico_ativo(agendamento.medico_id)
        if medico is None:
            raise BusinessRuleError(MENSAGEM_MEDICO_INATIVO)
        self._conferir_horario(medico, agendamento.paciente_id, dados.inicio, 0)
        # a presença confirmada era do horário antigo: no novo, o paciente chega de novo como agendado
        alteracoes: dict[str, object] = {
            "inicio": dados.inicio,
            "fim": dados.inicio + timedelta(minutes=medico.duracao_consulta_min),
            "status": StatusAgendamento.AGENDADO,
        }
        return self._resposta(self._gravar(lambda: self.repository.atualizar(agendamento, alteracoes)))

    def _aplicar(self, agendamento: Appointment, novo: StatusAgendamento, usuario: CurrentUser) -> AppointmentResponse:
        # realizado só nasce com a consulta gravada pelo médico, nunca por uma mudança de status avulsa
        if novo is StatusAgendamento.REALIZADO:
            raise BusinessRuleError(MENSAGEM_REALIZADO_PELA_CONSULTA)
        momento = agora()
        validar_transicao(agendamento.status, novo, usuario.role, agendamento.inicio, agendamento.fim, momento)
        dados: dict[str, object] = {"status": novo}
        if novo is StatusAgendamento.CANCELADO:
            dados["cancelado_em"] = momento
            dados["cancelado_por_user_id"] = usuario.id
        return self._resposta(self.repository.atualizar(agendamento, dados))

    def _agendar(
        self,
        medico_id: int,
        paciente_id: int,
        inicio: datetime,
        origem: OrigemAgendamento,
        antecedencia_min: int,
        usuario: CurrentUser,
    ) -> AppointmentResponse:
        medico = self.users.get_medico_ativo(medico_id)
        if medico is None:
            raise NotFoundError(MENSAGEM_MEDICO_NAO_ENCONTRADO)
        if self.patients.get_by_id(paciente_id) is None:
            raise NotFoundError(MENSAGEM_PACIENTE_NAO_ENCONTRADO)
        self._conferir_horario(medico, paciente_id, inicio, antecedencia_min)
        agendamento = Appointment(
            medico_id=medico.id,
            paciente_id=paciente_id,
            inicio=inicio,
            fim=inicio + timedelta(minutes=medico.duracao_consulta_min),
            status=StatusAgendamento.AGENDADO,
            origem=origem,
            criado_por_user_id=usuario.id,
        )
        return self._resposta(self._gravar(lambda: self.repository.criar(agendamento)))

    def _conferir_horario(self, medico: User, paciente_id: int, inicio: datetime, antecedencia_min: int) -> None:
        if not self._horario_disponivel(medico, inicio, antecedencia_min):
            raise BusinessRuleError(MENSAGEM_HORARIO_INDISPONIVEL)
        if self.repository.existe_ativo_do_medico(medico.id, inicio, STATUS_ATIVOS):
            raise BusinessRuleError(MENSAGEM_HORARIO_OCUPADO)
        if self.repository.existe_ativo_do_paciente(paciente_id, inicio, STATUS_ATIVOS):
            raise BusinessRuleError(MENSAGEM_PACIENTE_JA_AGENDADO)

    @staticmethod
    def _gravar(operacao: Callable[[], Appointment]) -> Appointment:
        try:
            return operacao()
        except IntegrityError as erro:
            # dois pedidos passaram juntos pela checagem acima: o índice parcial do banco decide quem fica
            if violou_restricao(erro, INDICE_DO_HORARIO_ATIVO):
                raise BusinessRuleError(MENSAGEM_HORARIO_OCUPADO) from None
            raise

    def _horario_disponivel(self, medico: User, inicio: datetime, antecedencia_min: int) -> bool:
        fuso = fuso_local()
        momento = agora()
        dia = inicio.astimezone(fuso).date()
        if self._alem_do_prazo(dia, momento, fuso):
            return False
        # os ocupados ficam de fora aqui: a ocupação tem a própria mensagem, conferida logo depois
        grade = gerar_slots_livres(
            self._janelas(medico.id), medico.duracao_consulta_min, dia, [], momento, antecedencia_min, fuso
        )
        return any(slot.inicio == inicio for slot in grade)

    def _janelas(self, medico_id: int) -> list[Janela]:
        return [
            Janela(dia_semana=janela.dia_semana, hora_inicio=janela.hora_inicio, hora_fim=janela.hora_fim)
            for janela in self.schedules.janelas_do_medico(medico_id)
        ]

    @staticmethod
    def _alem_do_prazo(dia: date, momento: datetime, fuso: ZoneInfo) -> bool:
        return dia > momento.astimezone(fuso).date() + timedelta(days=settings.AGENDA_DIAS_FUTUROS_MAX)

    @staticmethod
    def _periodo(data_inicio: date, data_fim: date, com_teto: bool = True) -> tuple[datetime, datetime]:
        if data_fim < data_inicio or (com_teto and (data_fim - data_inicio).days >= DIAS_MAXIMOS_DO_PERIODO):
            raise InvalidDataError(MENSAGEM_PERIODO_INVALIDO)
        fuso = fuso_local()
        return combinar(data_inicio, time(0, 0), fuso), combinar(data_fim + timedelta(days=1), time(0, 0), fuso)

    @staticmethod
    def _resposta(agendamento: Appointment) -> AppointmentResponse:
        return AppointmentResponse(
            id=agendamento.id,
            inicio=agendamento.inicio,
            fim=agendamento.fim,
            status=agendamento.status,
            origem=agendamento.origem,
            medico_id=agendamento.medico_id,
            medico_nome=agendamento.medico.name,
            medico_especialidade=agendamento.medico.specialty,
            medico_especialidade_nome=agendamento.medico.specialty_nome,
            paciente_id=agendamento.paciente_id,
            paciente_nome=agendamento.paciente.name,
            consultation_id=agendamento.consultation_id,
        )
