from typing import Any
from sqlalchemy import ColumnElement, func, literal_column
from app.models.consultation import CONFIGURACAO_DA_BUSCA
from app.models.patient import Patient
from app.utils.busca import separar_prefixo

CONFIGURACAO = literal_column(CONFIGURACAO_DA_BUSCA)
OPCOES_DO_TRECHO = "StartSel=[[, StopSel=]]"

def consulta_da_busca(termo: str) -> ColumnElement[Any]:
    inicio, prefixo = separar_prefixo(termo)
    if prefixo is None:
        return func.plainto_tsquery(CONFIGURACAO, inicio)
    consulta_do_prefixo = func.to_tsquery(CONFIGURACAO, f"{prefixo}:*")
    if not inicio:
        return consulta_do_prefixo
    return func.plainto_tsquery(CONFIGURACAO, inicio).op("&&")(consulta_do_prefixo)

# o nome entra na consulta, não no índice: assim "helena lombar" casa nome e texto juntos, ao custo de o GIN não servir
def com_nome_do_paciente(documento: ColumnElement[Any]) -> ColumnElement[Any]:
    nome = func.setweight(func.to_tsvector(CONFIGURACAO, func.coalesce(Patient.name, "")), literal_column("'A'"))
    return documento.op("||")(nome)

# sem colchetes no texto de origem, os únicos [[ ]] do trecho são os marcadores
def texto_do_trecho(*partes: Any) -> ColumnElement[Any]:
    return func.translate(func.concat_ws("\n", *partes), "[]", "")
