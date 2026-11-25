from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0017"
down_revision: Union[str, Sequence[str], None] = "0016"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

IMPORTADO_ANTES = (
    "origem <> 'importado' OR (audio_path IS NULL AND laudo IS NOT NULL AND titulo IS NOT NULL "
    "AND clinica_origem IS NOT NULL AND data_documento IS NOT NULL)"
)
# o PDF escaneado não tem texto: o arquivo passa a valer pelo laudo
IMPORTADO_DEPOIS = (
    "origem <> 'importado' OR (audio_path IS NULL AND (laudo IS NOT NULL OR arquivo IS NOT NULL) "
    "AND titulo IS NOT NULL AND clinica_origem IS NOT NULL AND data_documento IS NOT NULL)"
)
ARQUIVO_COERENTE = (
    "(arquivo IS NULL AND nome_original IS NULL AND tamanho_bytes IS NULL) OR "
    "(origem = 'importado' AND arquivo IS NOT NULL AND nome_original IS NOT NULL "
    "AND tamanho_bytes IS NOT NULL AND tamanho_bytes > 0)"
)

def trocar_check_do_importado(expressao: str) -> None:
    op.drop_constraint("ck_consultations_importado", "consultations", type_="check")
    op.create_check_constraint("ck_consultations_importado", "consultations", expressao)

def upgrade() -> None:
    op.add_column("consultations", sa.Column("arquivo", sa.String(64), nullable=True))
    op.add_column("consultations", sa.Column("nome_original", sa.String(200), nullable=True))
    op.add_column("consultations", sa.Column("tamanho_bytes", sa.Integer(), nullable=True))
    op.create_unique_constraint("consultations_arquivo_key", "consultations", ["arquivo"])
    op.create_check_constraint("ck_consultations_arquivo", "consultations", ARQUIVO_COERENTE)
    trocar_check_do_importado(IMPORTADO_DEPOIS)

def downgrade() -> None:
    # descer apagaria a única referência ao PDF guardado: com laudo importado por arquivo, quem decide é uma pessoa
    com_arquivo = op.get_bind().execute(sa.text("SELECT count(*) FROM consultations WHERE arquivo IS NOT NULL")).scalar_one()
    if com_arquivo:
        raise RuntimeError(
            f"Há {com_arquivo} laudo(s) importado(s) por PDF: a 0017 só desce depois que eles forem apagados à mão."
        )
    trocar_check_do_importado(IMPORTADO_ANTES)
    op.drop_constraint("ck_consultations_arquivo", "consultations", type_="check")
    op.drop_constraint("consultations_arquivo_key", "consultations", type_="unique")
    op.drop_column("consultations", "tamanho_bytes")
    op.drop_column("consultations", "nome_original")
    op.drop_column("consultations", "arquivo")
