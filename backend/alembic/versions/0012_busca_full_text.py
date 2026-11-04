from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0012"
down_revision: Union[str, Sequence[str], None] = "0011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# os cabeçalhos dos laudos da IA saem: estão em todos, e buscar "conduta" devolveria tudo
# o teto vale para qualquer gravador: acima de cerca de 1 MB de léxicos o to_tsvector falha, e a gravação do laudo falharia junto
EXPRESSAO_DA_BUSCA = (
    "setweight(to_tsvector('public.medvoice_pt'::regconfig, coalesce(titulo, '')), 'A') || "
    "setweight(to_tsvector('public.medvoice_pt'::regconfig, "
    "left(regexp_replace(coalesce(laudo, ''), '^### .*$', '', 'gn'), 100000)), 'B') || "
    "setweight(to_tsvector('public.medvoice_pt'::regconfig, coalesce(clinica_origem, '')), 'C')"
)

# o unaccent fica na configuração, e não numa função em volta do texto: assim o ts_headline marca a palavra no laudo original, com acento
def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public")
    op.execute("CREATE TEXT SEARCH CONFIGURATION public.medvoice_pt (COPY = pg_catalog.portuguese)")
    op.execute(
        "ALTER TEXT SEARCH CONFIGURATION public.medvoice_pt "
        "ALTER MAPPING FOR hword, hword_part, word WITH public.unaccent, pg_catalog.portuguese_stem"
    )
    op.add_column(
        "consultations",
        sa.Column("busca_tsv", postgresql.TSVECTOR(), sa.Computed(EXPRESSAO_DA_BUSCA, persisted=True), nullable=True),
    )
    op.create_index("ix_consultations_busca", "consultations", ["busca_tsv"], postgresql_using="gin")

# a extensão fica: o banco da demonstração já a tinha antes das migrações
def downgrade() -> None:
    op.drop_index("ix_consultations_busca", table_name="consultations")
    op.drop_column("consultations", "busca_tsv")
    op.execute("DROP TEXT SEARCH CONFIGURATION public.medvoice_pt")
