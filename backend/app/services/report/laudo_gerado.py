import re
from typing import Any
from pydantic import BaseModel

NAO_INFORMADO = "Não informado."

# os títulos são contrato com o editor do médico, o portal e o índice da busca, que leem o laudo por "### "
TITULOS: dict[str, str] = {
    "identificacao": "Identificação",
    "queixa_principal": "Queixa principal",
    "historia": "História",
    "conduta": "Conduta",
}

DESCRICOES: dict[str, str] = {
    "identificacao": "Nome do cadastro e, se ditos na consulta, sexo, idade e outros dados de identificação.",
    "queixa_principal": "Motivo principal da consulta, em uma ou duas frases.",
    "historia": "Relato do paciente, evolução dos sintomas, antecedentes, comorbidades, alergias e medicamentos em uso.",
    "conduta": "Orientações, medicamentos prescritos, exames pedidos, encaminhamentos e retorno definidos pelo médico.",
}

class SecaoGerada(BaseModel):
    texto: str
    evidencias: list[str]

class LaudoGerado(BaseModel):
    identificacao: SecaoGerada
    queixa_principal: SecaoGerada
    historia: SecaoGerada
    conduta: SecaoGerada

    def secoes(self) -> dict[str, SecaoGerada]:
        return {campo: getattr(self, campo) for campo in TITULOS}

def _esquema_da_secao(descricao: str) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "texto": {"type": "string", "description": descricao},
            "evidencias": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Trechos copiados literalmente da transcrição que sustentam o texto.",
            },
        },
        "required": ["texto", "evidencias"],
    }

# dicionário e não a classe Pydantic: a conversão da biblioteca do Gemini descarta o "required"
ESQUEMA_DO_LAUDO: dict[str, Any] = {
    "type": "object",
    "properties": {campo: _esquema_da_secao(DESCRICOES[campo]) for campo in TITULOS},
    "required": list(TITULOS),
}

def texto_da_secao(secao: SecaoGerada) -> str:
    # um "###" vindo do modelo abriria uma seção falsa nos leitores do laudo
    sem_titulos = re.sub(r"#{3,}\s*", "", secao.texto)
    linhas = [re.sub(r"^\s*#+\s*", "", linha).rstrip() for linha in sem_titulos.strip().splitlines()]
    return "\n".join(linhas).strip() or NAO_INFORMADO

def montar_texto(laudo: LaudoGerado) -> str:
    partes = [f"### {TITULOS[campo]}\n{texto_da_secao(secao)}" for campo, secao in laudo.secoes().items()]
    return "\n\n".join(partes) + "\n"
