from collections.abc import Callable
from datetime import datetime, time, timedelta
from typing import Optional
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.config import settings
from app.exceptions import BusinessRuleError, InvalidDataError, NotFoundError
from app.models.enums import Papel, StatusAgendamento, StatusConsulta, TipoToken
from app.models.user import User
from app.repositories.auth_token import AuthTokenRepository
from app.repositories.painel import PainelRepository
from app.repositories.specialty import SpecialtyRepository
from app.repositories.user import UserRepository
from app.schemas.access import AccessLinkResponse
from app.schemas.admin import AdminUserCreate, AdminUserUpdate, ContasDoPapel, FichasDePaciente, PainelResponse
from app.schemas.auth import CurrentUser
from app.services.access import resultado_do_envio
from app.services.auth_token import MENSAGEM_USUARIO_NAO_ENCONTRADO, AuthTokenService, LimiteDeLinksAtingido
from app.services.email import get_email_service
from app.services.password_reset import LIMITE_DE_LINKS_POR_HORA, link_de_redefinicao
from app.services.policies import assert_pode_gerenciar_contas
from app.utils.datetime import agora, combinar, fuso_local
from app.utils.mascara import mascarar_email

PAPEIS_DA_EQUIPE = (Papel.MEDICO, Papel.RECEPCIONISTA)
INDICE_DO_EMAIL = "uq_users_email_lower"
INDICE_DO_CRM = "uq_users_crm"
FK_DA_ESPECIALIDADE = "fk_users_specialty"
CAMPOS_QUE_ACEITAM_NULO = frozenset({"specialty", "crm"})

MENSAGEM_SO_EQUIPE = "O administrador cria, edita e exclui só contas de médico e de recepção."
MENSAGEM_CONTA_DE_ADMINISTRADOR = "Contas de administrador, inclusive a sua, não são alteradas por aqui."
MENSAGEM_MEDICO_SEM_CRM = "A conta de médico precisa de CRM e especialidade."
MENSAGEM_CRM_FORA_DO_MEDICO = "Só a conta de médico tem CRM e especialidade."
MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA = "Especialidade não cadastrada."
MENSAGEM_EMAIL_EM_USO = "Este e-mail já pertence a outra conta."
MENSAGEM_CRM_EM_USO = "Este CRM já pertence a outra conta."
MENSAGEM_CONFIRMACAO = "Para excluir, confirme digitando o e-mail da conta."
MENSAGEM_TEM_REGISTROS = "A conta tem registros no sistema e não pode ser excluída. Inative a conta."
MENSAGEM_JA_TEM_SENHA = "Esta conta já criou a senha. Se ela foi esquecida, use o \"Esqueci a senha\" no login."
MENSAGEM_CONTA_INATIVA = "A conta está inativa. Ative a conta antes de enviar o link."
MENSAGEM_LIMITE_DE_LINKS = "Muitos links enviados para esta conta na última hora. Tente mais tarde."
ASSUNTO_DA_CONTA_NOVA = "MedVoice: crie a sua senha"

def mensagem_especialidade_inativa(nome: str) -> str:
    return f"A especialidade {nome} está inativa. Ative a especialidade {nome} antes."

def corpo_da_conta_nova(nome: str, link: str, expira_em: datetime) -> str:
    validade = expira_em.astimezone(fuso_local())
    return (
        f"Olá, {nome}.\n\n"
        "O administrador da clínica criou a sua conta no MedVoice. "
        "Para criar a sua senha, abra o link abaixo:\n\n"
        f"{link}\n\n"
        f"O link vale até {validade:%d/%m/%Y às %H:%M} e funciona uma vez só. "
        "Se ele vencer, peça um novo ao administrador.\n"
    )

class AdminService:
    def __init__(self, db: Session):
        self.users = UserRepository(db)
        self.tokens = AuthTokenService(db)
        self.links = AuthTokenRepository(db)
        self.especialidades = SpecialtyRepository(db)

    def listar(self, usuario: CurrentUser, role: Optional[Papel], ativo: Optional[bool]) -> list[User]:
        assert_pode_gerenciar_contas(usuario)
        return self.users.listar(role, ativo)

    def ver(self, user_id: int, usuario: CurrentUser) -> User:
        assert_pode_gerenciar_contas(usuario)
        return self._existente(self.users.get_by_id(user_id))

    def criar(self, dados: AdminUserCreate, usuario: CurrentUser) -> User:
        assert_pode_gerenciar_contas(usuario)
        if dados.role not in PAPEIS_DA_EQUIPE:
            raise InvalidDataError(MENSAGEM_SO_EQUIPE)
        _exigir_campos_do_papel(dados.role, dados.specialty, dados.crm)
        if dados.specialty is not None:
            self._exigir_especialidade_ativa(dados.specialty)
        self._exigir_email_e_crm_livres(dados.email, dados.crm, conta_id=None)
        conta = User(
            name=dados.name,
            email=dados.email,
            role=dados.role,
            specialty=dados.specialty,
            crm=dados.crm,
            duracao_consulta_min=dados.duracao_consulta_min,
        )
        self._gravar(lambda: self.users.adicionar(conta))
        return conta

    def editar(self, user_id: int, dados: AdminUserUpdate, usuario: CurrentUser) -> User:
        assert_pode_gerenciar_contas(usuario)
        conta = self._conta_da_equipe(user_id)
        # nulo só apaga o que pode ficar vazio; nome, e-mail e duração nulos valem como "não mudou"
        campos = {
            campo: valor
            for campo, valor in dados.model_dump(exclude_unset=True).items()
            if valor is not None or campo in CAMPOS_QUE_ACEITAM_NULO
        }
        specialty = campos.get("specialty", conta.specialty)
        crm = campos.get("crm", conta.crm)
        _exigir_campos_do_papel(conta.role, specialty, crm)
        if specialty is not None and specialty != conta.specialty:
            self._exigir_especialidade_ativa(specialty)
        self._exigir_email_e_crm_livres(campos.get("email", conta.email), crm, conta_id=conta.id)
        self._gravar(lambda: self.users.alterar(conta, campos))
        return conta

    def inativar(self, user_id: int, usuario: CurrentUser) -> User:
        return self._definir_ativo(user_id, usuario, ativo=False)

    def ativar(self, user_id: int, usuario: CurrentUser) -> User:
        return self._definir_ativo(user_id, usuario, ativo=True)

    def excluir(self, user_id: int, confirmacao: Optional[str], usuario: CurrentUser) -> None:
        assert_pode_gerenciar_contas(usuario)
        conta = self._conta_da_equipe(user_id)
        # a segunda confirmação da tela, conferida aqui: um DELETE solto, sem o e-mail certo, não apaga nada
        if confirmacao is None or confirmacao.strip().lower() != conta.email.lower():
            raise InvalidDataError(MENSAGEM_CONFIRMACAO)
        if self.users.tem_registros(conta.id):
            raise BusinessRuleError(MENSAGEM_TEM_REGISTROS)
        try:
            self.users.excluir(conta)
            self.users.confirmar()
        except IntegrityError:
            # um registro criado depois da conferência: a FK com RESTRICT segura, e a resposta é a mesma
            raise BusinessRuleError(MENSAGEM_TEM_REGISTROS) from None

    def gerar_link_de_senha(self, user_id: int, usuario: CurrentUser) -> AccessLinkResponse:
        assert_pode_gerenciar_contas(usuario)
        conta = self._conta_da_equipe(user_id)
        if not conta.is_active:
            raise BusinessRuleError(MENSAGEM_CONTA_INATIVA)
        if conta.tem_senha:
            raise BusinessRuleError(MENSAGEM_JA_TEM_SENHA)
        email, nome = conta.email, conta.name
        try:
            # na mesma transação da trava: o link nasce para a conta exatamente como ela foi conferida acima
            token = self.tokens.gerar(
                user_id, TipoToken.RESET_SENHA, criado_por=usuario.id, limite_por_hora=LIMITE_DE_LINKS_POR_HORA
            )
        except LimiteDeLinksAtingido:
            raise BusinessRuleError(MENSAGEM_LIMITE_DE_LINKS) from None
        expira_em = self.tokens.espiar(token, TipoToken.RESET_SENHA).expira_em
        link = link_de_redefinicao(token)
        # depois do commit do link, como na liberação do acesso: o e-mail nunca leva um token desfeito
        servico_de_email = get_email_service()
        entregue = servico_de_email.enviar(email, ASSUNTO_DA_CONTA_NOVA, corpo_da_conta_nova(nome, link, expira_em))
        return AccessLinkResponse(
            email_mascarado=mascarar_email(email),
            expira_em=expira_em,
            link=link if settings.EXPOR_LINK_ACESSO else None,
            envio=resultado_do_envio(servico_de_email, entregue),
        )

    def painel(self, usuario: CurrentUser) -> PainelResponse:
        assert_pode_gerenciar_contas(usuario)
        painel = PainelRepository(self.users.db)
        # todo papel e todo status aparecem, com zero quando não há nenhum: a tela não precisa adivinhar a lista
        por_papel = {role: contagens for role, *contagens in painel.contas_por_papel()}
        total, com_acesso = painel.fichas_de_paciente()
        consultas = painel.consultas_por_status()
        fuso = fuso_local()
        inicio_de_hoje = combinar(agora().astimezone(fuso).date(), time(0, 0), fuso)
        agendamentos = painel.agendamentos_por_status(inicio_de_hoje, inicio_de_hoje + timedelta(days=1))
        return PainelResponse(
            contas=[_contas_do_papel(role, *por_papel.get(role, (0, 0, 0))) for role in Papel],
            fichas_de_paciente=FichasDePaciente(total=total, com_acesso_ativo=com_acesso),
            consultas_por_status={status: consultas.get(status, 0) for status in StatusConsulta},
            agendamentos_de_hoje_por_status={status: agendamentos.get(status, 0) for status in StatusAgendamento},
            resultados_de_exame=painel.resultados_de_exame(),
        )

    def _definir_ativo(self, user_id: int, usuario: CurrentUser, ativo: bool) -> User:
        assert_pode_gerenciar_contas(usuario)
        conta = self._conta_gerenciavel(user_id)
        # todo médico ativo tem especialidade ativa: é o que deixa o agendamento mostrar só especialidades em uso
        if ativo and conta.specialty is not None:
            self._exigir_especialidade_ativa(conta.specialty)
        self._gravar(lambda: self._aplicar_ativo(conta.id, ativo))
        return self._existente(self.users.get_by_id(user_id))

    def _aplicar_ativo(self, user_id: int, ativo: bool) -> None:
        self.users.definir_ativo(user_id, ativo)
        if not ativo:
            # um link emitido antes da inativação não volta a valer com a reativação: reativar exige um link novo
            momento = agora()
            for tipo in TipoToken:
                self.links.invalidar_pendentes(user_id, tipo, momento)

    # trava a conta até o fim da requisição: duas ações simultâneas na mesma conta (excluir e gerar o link) não se cruzam
    def _conta_gerenciavel(self, user_id: int) -> User:
        conta = self.users.get_by_id_para_atualizar(user_id)
        if conta is None:
            raise NotFoundError(MENSAGEM_USUARIO_NAO_ENCONTRADO)
        # o administrador logado também é administrador: a regra cobre a própria conta
        if conta.role is Papel.ADMINISTRADOR:
            raise BusinessRuleError(MENSAGEM_CONTA_DE_ADMINISTRADOR)
        return conta

    def _conta_da_equipe(self, user_id: int) -> User:
        conta = self._conta_gerenciavel(user_id)
        # a conta do paciente nasce e muda pelo cadastro de pacientes e pelo primeiro acesso; aqui ela só ativa e inativa
        if conta.role not in PAPEIS_DA_EQUIPE:
            raise InvalidDataError(MENSAGEM_SO_EQUIPE)
        return conta

    def _exigir_email_e_crm_livres(self, email: str, crm: Optional[str], conta_id: Optional[int]) -> None:
        dono_do_email = self.users.get_by_email(email)
        if dono_do_email is not None and dono_do_email.id != conta_id:
            raise BusinessRuleError(MENSAGEM_EMAIL_EM_USO)
        dono_do_crm = self.users.get_by_crm(crm) if crm else None
        if dono_do_crm is not None and dono_do_crm.id != conta_id:
            raise BusinessRuleError(MENSAGEM_CRM_EM_USO)

    def _gravar(self, alteracao: Callable[[], object]) -> None:
        try:
            alteracao()
            self.users.confirmar()
        except IntegrityError as erro:
            # a conferência acima não segura dois pedidos simultâneos: o índice único decide, com a mesma resposta
            raise BusinessRuleError(_mensagem_do_indice(erro)) from None

    def _exigir_especialidade_ativa(self, code: str) -> None:
        especialidade = self.especialidades.travar_para_uso(code)
        if especialidade is None:
            raise InvalidDataError(MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA)
        if not especialidade.is_active:
            raise BusinessRuleError(mensagem_especialidade_inativa(especialidade.name))

    @staticmethod
    def _existente(conta: Optional[User]) -> User:
        if conta is None:
            raise NotFoundError(MENSAGEM_USUARIO_NAO_ENCONTRADO)
        return conta

def _exigir_campos_do_papel(role: Papel, specialty: Optional[str], crm: Optional[str]) -> None:
    if role is Papel.MEDICO and (specialty is None or crm is None):
        raise InvalidDataError(MENSAGEM_MEDICO_SEM_CRM)
    if role is not Papel.MEDICO and (specialty is not None or crm is not None):
        raise InvalidDataError(MENSAGEM_CRM_FORA_DO_MEDICO)

def _contas_do_papel(role: Papel, ativas: int, inativas: int, sem_senha: int) -> ContasDoPapel:
    return ContasDoPapel(role=role, ativas=ativas, inativas=inativas, sem_senha=sem_senha)

def _mensagem_do_indice(erro: IntegrityError) -> str:
    restricao = getattr(getattr(erro.orig, "diag", None), "constraint_name", None)
    if restricao == FK_DA_ESPECIALIDADE:
        return MENSAGEM_ESPECIALIDADE_NAO_CADASTRADA
    return MENSAGEM_CRM_EM_USO if restricao == INDICE_DO_CRM else MENSAGEM_EMAIL_EM_USO
