import re
from typing import Optional
from sqlalchemy import Boolean, CheckConstraint, Column, Computed, Date, Integer, String, DateTime, Enum, ForeignKey, Index, Text, func
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import deferred, relationship
from app.database import Base
from app.models.enums import CausaErroProcessamento, OrigemConsulta, StatusConsulta
from app.models.prescription import consultation_prescriptions
from app.utils.datetime import agora

LAUDO_MAXIMO = 100_000
TITULO_PADRAO_DO_LAUDO = "Laudo Médico Gerado por IA"
TITULO_PADRAO_DO_LAUDO_A_MAO = "Laudo Médico"
TITULO_MINIMO = 2
TITULO_MAXIMO = 120
CONFIGURACAO_DA_BUSCA = "'public.medvoice_pt'::regconfig"
CABECALHO_DO_LAUDO = "^### .*$"

# os cabeçalhos dos laudos da IA saem: estão em todos, e buscar "conduta" devolveria tudo
# o teto vale para qualquer gravador: acima de cerca de 1 MB de léxicos o to_tsvector falha, e a gravação do laudo falharia junto
LAUDO_INDEXADO = f"left(regexp_replace(coalesce(laudo, ''), '{CABECALHO_DO_LAUDO}', '', 'gn'), {LAUDO_MAXIMO})"

# as 4 seções vazias da tela chegam como uma string só de cabeçalhos
def tem_texto_alem_dos_cabecalhos(laudo: Optional[str]) -> bool:
    return bool(laudo and re.sub(CABECALHO_DO_LAUDO, "", laudo, flags=re.MULTILINE).strip())

EXPRESSAO_DA_BUSCA = (
    f"setweight(to_tsvector({CONFIGURACAO_DA_BUSCA}, coalesce(titulo, '')), 'A') || "
    f"setweight(to_tsvector({CONFIGURACAO_DA_BUSCA}, {LAUDO_INDEXADO}), 'B') || "
    f"setweight(to_tsvector({CONFIGURACAO_DA_BUSCA}, coalesce(clinica_origem, '')), 'C')"
)

# sem laudo, a IA ainda não gerou nada (falha, fila, processamento): o título não pode atribuir a ela o documento
def titulo_padrao(origem: OrigemConsulta, laudo_a_mao: bool, tem_laudo: bool) -> Optional[str]:
    if origem is not OrigemConsulta.IA_LOCAL:
        return None
    return TITULO_PADRAO_DO_LAUDO if tem_laudo and not laudo_a_mao else TITULO_PADRAO_DO_LAUDO_A_MAO

# o padrão não é gravado: no índice, as palavras dele estariam em todo laudo da IA e empatariam o ranking da busca
def titulo_do_laudo(titulo: Optional[str], origem: OrigemConsulta, laudo_a_mao: bool, tem_laudo: bool) -> Optional[str]:
    if titulo is None:
        return titulo_padrao(origem, laudo_a_mao, tem_laudo)
    return titulo

# na consulta da IA os dois textos são padrão, porque o exibido muda quando o laudo chega; no laudo à mão, só o neutro
def titulo_a_gravar(titulo: str, origem: OrigemConsulta, laudo_a_mao: bool) -> Optional[str]:
    if origem is not OrigemConsulta.IA_LOCAL:
        return titulo
    padroes = {TITULO_PADRAO_DO_LAUDO_A_MAO} if laudo_a_mao else {TITULO_PADRAO_DO_LAUDO, TITULO_PADRAO_DO_LAUDO_A_MAO}
    return None if titulo in padroes else titulo

class Consultation(Base):
    __tablename__ = "consultations"

    id = Column(Integer, primary_key=True)
    paciente_id = Column(Integer, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False)
    medico_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    data = Column(DateTime(timezone=True), default=agora, server_default=func.now())
    audio_path = Column(String, nullable=True)
    transcricao = Column(Text, nullable=True)
    laudo = Column(Text, nullable=True)
    # resultado da verificação do laudo da IA contra a transcrição; nulo depois que o médico salva ou no importado
    verificacao_laudo = Column(JSONB, nullable=True)
    status = Column(
        Enum(
            StatusConsulta,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_consultations_status",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        default=StatusConsulta.PENDENTE,
    )
    liberado_em = Column(DateTime(timezone=True), nullable=True)
    erro_detalhe = Column(
        Enum(
            CausaErroProcessamento,
            native_enum=False,
            length=30,
            create_constraint=True,
            name="ck_consultations_erro_detalhe",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=True,
    )
    origem = Column(
        Enum(
            OrigemConsulta,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_consultations_origem",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False,
        default=OrigemConsulta.IA_LOCAL,
        server_default=OrigemConsulta.IA_LOCAL.value,
    )
    # escrito pelo médico quando a IA falhou ou nem recebeu áudio: sem o selo de IA e sem a verificação dela
    laudo_a_mao = Column(Boolean, nullable=False, default=False, server_default="false")
    titulo = Column(String(TITULO_MAXIMO), nullable=True)
    clinica_origem = Column(String(120), nullable=True)
    medico_externo = Column(String(120), nullable=True)
    data_documento = Column(Date, nullable=True)
    arquivo = Column(String(64), nullable=True, unique=True)
    nome_original = Column(String(200), nullable=True)
    tamanho_bytes = Column(Integer, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    # adiado: só a busca lê o índice, e toda listagem de consultas traria o tsvector de cada linha
    busca_tsv = deferred(Column(TSVECTOR, Computed(EXPRESSAO_DA_BUSCA, persisted=True)))

    __table_args__ = (
        Index("ix_consultations_medico_id_data", medico_id, data.desc()),
        Index("ix_consultations_busca", "busca_tsv", postgresql_using="gin"),
        # o PDF escaneado não tem texto: o arquivo passa a valer pelo laudo
        CheckConstraint(
            "origem <> 'importado' OR (audio_path IS NULL AND (laudo IS NOT NULL OR arquivo IS NOT NULL) "
            "AND titulo IS NOT NULL AND clinica_origem IS NOT NULL AND data_documento IS NOT NULL)",
            name="ck_consultations_importado",
        ),
        CheckConstraint(
            "(arquivo IS NULL AND nome_original IS NULL AND tamanho_bytes IS NULL) OR "
            "(origem = 'importado' AND arquivo IS NOT NULL AND nome_original IS NOT NULL "
            "AND tamanho_bytes IS NOT NULL AND tamanho_bytes > 0)",
            name="ck_consultations_arquivo",
        ),
        CheckConstraint("NOT laudo_a_mao OR origem = 'ia_local'", name="ck_consultations_laudo_a_mao"),
    )

    @property
    def tem_arquivo(self) -> bool:
        return self.arquivo is not None

    paciente = relationship("Patient", back_populates="consultas")
    medico = relationship("User")
    receitas = relationship(
        "Prescription",
        secondary=consultation_prescriptions,
        back_populates="consultas",
    )
