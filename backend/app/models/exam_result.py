from sqlalchemy import CheckConstraint, Column, Computed, DateTime, Enum, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import TSVECTOR
from sqlalchemy.orm import column_property, deferred, relationship
from app.database import Base
from app.models.consultation import CONFIGURACAO_DA_BUSCA
from app.models.enums import OrigemResultado
from app.utils.datetime import agora

TEXTO_MAXIMO = 100_000

EXPRESSAO_DA_BUSCA = (
    f"setweight(to_tsvector({CONFIGURACAO_DA_BUSCA}, coalesce(titulo, '')), 'A') || "
    f"setweight(to_tsvector({CONFIGURACAO_DA_BUSCA}, left(coalesce(texto, ''), {TEXTO_MAXIMO})), 'B')"
)

class ExamResult(Base):
    __tablename__ = "exam_results"

    id = Column(Integer, primary_key=True)
    paciente_id = Column(Integer, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False)
    exam_request_item_id = Column(Integer, ForeignKey("exam_request_items.id", ondelete="SET NULL"), nullable=True)
    origem = Column(
        Enum(
            OrigemResultado,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_exam_results_origem",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False,
    )
    enviado_por_user_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    titulo = Column(String(200), nullable=True)
    nome_original = Column(String(200), nullable=False)
    arquivo = Column(String(64), nullable=False, unique=True)
    tamanho_bytes = Column(Integer, nullable=False)
    texto = deferred(Column(Text, nullable=True))
    busca_tsv = deferred(Column(TSVECTOR, Computed(EXPRESSAO_DA_BUSCA, persisted=True)))
    created_at = Column(DateTime(timezone=True), nullable=False, default=agora, server_default=func.now())

    # o texto extraído fica adiado: a lista do prontuário só precisa saber se ele existe
    tem_texto = column_property(texto.expression.isnot(None))

    __table_args__ = (
        CheckConstraint("tamanho_bytes > 0", name="ck_exam_results_tamanho_bytes"),
        Index("ix_exam_results_paciente_id_created_at", paciente_id, created_at.desc()),
        Index("ix_exam_results_exam_request_item_id", exam_request_item_id),
        Index("ix_exam_results_busca", "busca_tsv", postgresql_using="gin"),
    )

    enviado_por = relationship("User")
    exame = relationship("ExamRequestItem")

    @property
    def enviado_pelo_paciente(self) -> bool:
        return self.origem is OrigemResultado.PACIENTE

    @property
    def enviado_por_nome(self) -> str:
        return self.enviado_por.name

    @property
    def exame_descricao(self) -> str | None:
        return self.exame.descricao if self.exame else None
