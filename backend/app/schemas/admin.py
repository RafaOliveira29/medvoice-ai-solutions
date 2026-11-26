from datetime import datetime
from typing import Annotated, Optional
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from app.schemas.specialty import CodigoEspecialidade
from app.models.enums import Papel, StatusAgendamento, StatusConsulta

Nome = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]
Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=100, pattern=r"^\S+@\S+\.\S+$")]
Crm = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^\d{4,7}-[A-Za-z]{2}$")]
DuracaoDaConsulta = Annotated[int, Field(ge=10, le=240)]

class AdminUserCreate(BaseModel):
    name: Nome
    email: Email
    role: Papel
    specialty: Optional[CodigoEspecialidade] = None
    crm: Optional[Crm] = None
    duracao_consulta_min: DuracaoDaConsulta = 30

# sem o papel: a conta não troca de papel, e um campo desconhecido no corpo é ignorado
class AdminUserUpdate(BaseModel):
    name: Optional[Nome] = None
    email: Optional[Email] = None
    specialty: Optional[CodigoEspecialidade] = None
    crm: Optional[Crm] = None
    duracao_consulta_min: Optional[DuracaoDaConsulta] = None

# lista fechada: hash, versão do token e contadores de login nunca saem por aqui
class AdminUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    role: Papel
    specialty: Optional[str]
    specialty_nome: Optional[str]
    crm: Optional[str]
    duracao_consulta_min: int
    is_active: bool
    tem_senha: bool
    sem_horario: bool
    created_at: datetime

class ContasDoPapel(BaseModel):
    role: Papel
    ativas: int
    inativas: int
    sem_senha: int

class FichasDePaciente(BaseModel):
    total: int
    com_acesso_ativo: int

# o painel é só de números: nenhum campo leva nome, texto clínico ou id de registro
class PainelResponse(BaseModel):
    contas: list[ContasDoPapel]
    fichas_de_paciente: FichasDePaciente
    consultas_por_status: dict[StatusConsulta, int]
    agendamentos_de_hoje_por_status: dict[StatusAgendamento, int]
    resultados_de_exame: int
