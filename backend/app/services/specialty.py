from collections.abc import Callable
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.exceptions import BusinessRuleError, NotFoundError
from app.models.specialty import Specialty
from app.repositories.specialty import SpecialtyRepository
from app.schemas.auth import CurrentUser
from app.schemas.specialty import SpecialtyResponse, SpecialtyWrite
from app.services.policies import assert_pode_gerenciar_especialidades
from app.utils.codigo import codigo_do_nome

MENSAGEM_NAO_ENCONTRADA = "Especialidade não encontrada."
MENSAGEM_NOME_EM_USO = "Já existe uma especialidade com esse nome."
MENSAGEM_EM_USO = "A especialidade está em uso por alguma conta e não pode ser excluída. Inative a especialidade."

def mensagem_com_medicos_ativos(quantos: int) -> str:
    return (
        f"Há {quantos} médico(s) ativo(s) com esta especialidade. "
        "Troque a especialidade deles ou inative as contas antes."
    )

class SpecialtyService:
    def __init__(self, db: Session):
        self.especialidades = SpecialtyRepository(db)

    def listar(self, usuario: CurrentUser) -> list[SpecialtyResponse]:
        assert_pode_gerenciar_especialidades(usuario)
        itens = [_resposta(*linha) for linha in self.especialidades.listar_com_medicos()]
        return sorted(itens, key=lambda item: (codigo_do_nome(item.name), item.code))

    def criar(self, dados: SpecialtyWrite, usuario: CurrentUser) -> SpecialtyResponse:
        assert_pode_gerenciar_especialidades(usuario)
        code = codigo_do_nome(dados.name)
        # o índice do nome e a chave do código decidem: "Clínica Geral" e "clinica geral" são, para quem cadastra, o mesmo nome
        self._gravar(lambda: self.especialidades.adicionar(Specialty(code=code, name=dados.name)))
        return self._ler(code)

    def renomear(self, code: str, dados: SpecialtyWrite, usuario: CurrentUser) -> SpecialtyResponse:
        assert_pode_gerenciar_especialidades(usuario)
        especialidade = self._travada(code)
        self._gravar(lambda: self.especialidades.renomear(especialidade, dados.name))
        return self._ler(code)

    def inativar(self, code: str, usuario: CurrentUser) -> SpecialtyResponse:
        assert_pode_gerenciar_especialidades(usuario)
        especialidade = self._travada(code)
        # todo médico ativo tem especialidade ativa: é o que deixa o agendamento mostrar só especialidades em uso
        medicos_ativos = self.especialidades.contar_medicos_ativos(code)
        if medicos_ativos:
            raise BusinessRuleError(mensagem_com_medicos_ativos(medicos_ativos))
        especialidade.is_active = False
        self._gravar(lambda: None)
        return self._ler(code)

    def ativar(self, code: str, usuario: CurrentUser) -> SpecialtyResponse:
        assert_pode_gerenciar_especialidades(usuario)
        self._travada(code).is_active = True
        self._gravar(lambda: None)
        return self._ler(code)

    def excluir(self, code: str, usuario: CurrentUser) -> None:
        assert_pode_gerenciar_especialidades(usuario)
        especialidade = self._travada(code)
        # a FK das contas, com RESTRICT, decide: qualquer conta, ativa ou inativa, segura a especialidade
        self._gravar(lambda: self.especialidades.excluir(especialidade), mensagem=MENSAGEM_EM_USO)

    def _travada(self, code: str) -> Specialty:
        especialidade = self.especialidades.travar_para_alterar(code)
        if especialidade is None:
            raise NotFoundError(MENSAGEM_NAO_ENCONTRADA)
        return especialidade

    def _ler(self, code: str) -> SpecialtyResponse:
        return _resposta(*self.especialidades.listar_com_medicos(code)[0])

    def _gravar(self, alteracao: Callable[[], object], mensagem: str = MENSAGEM_NOME_EM_USO) -> None:
        try:
            alteracao()
            self.especialidades.confirmar()
        except IntegrityError:
            self.especialidades.desfazer()
            raise BusinessRuleError(mensagem) from None

def _resposta(especialidade: Specialty, medicos_ativos: int, medicos: int) -> SpecialtyResponse:
    return SpecialtyResponse(
        code=especialidade.code,
        name=especialidade.name,
        is_active=especialidade.is_active,
        medicos_ativos=medicos_ativos,
        medicos=medicos,
    )
