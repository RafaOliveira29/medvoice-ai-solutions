import re
import unicodedata
from app.schemas.consultation import SecaoDoLaudo, VerificacaoLaudo
from app.services.report.laudo_gerado import NAO_INFORMADO, LaudoGerado, texto_da_secao

# dígito colado em letra é sigla (HbA1c, B12, D3), não número dito; barrar também o dígito anterior impede que o 2 de B12 escape
NUMERO = re.compile(r"(?<![^\W_])\d+(?:[.,]\d+)?")

def normalizar(texto: str) -> str:
    sem_acento = "".join(letra for letra in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(letra))
    return " ".join(re.sub(r"[^\w]+", " ", sem_acento.casefold()).split())

def _numero_canonico(numero: str) -> str:
    inteiro, _, fracao = numero.replace(",", ".").partition(".")
    inteiro = inteiro.lstrip("0") or "0"
    return f"{inteiro}.{fracao}" if fracao else inteiro

def numeros(texto: str) -> list[str]:
    return list(dict.fromkeys(_numero_canonico(numero) for numero in NUMERO.findall(texto)))

def _contem(fonte_normalizada: str, trecho_normalizado: str) -> bool:
    return f" {trecho_normalizado} " in f" {fonte_normalizada} "

def _sem_apoio(campo: SecaoDoLaudo, texto: str, evidencias: list[str], fonte: str, nome: str) -> bool:
    normalizado = normalizar(texto)
    if normalizado == normalizar(NAO_INFORMADO):
        return False
    if campo == "identificacao" and nome:
        # o nome vem do cadastro, não da consulta: uma identificação só com ele não precisa de trecho
        normalizado = f" {normalizado} ".replace(f" {nome} ", " ").strip()
        if not normalizado:
            return False
    trechos = [trecho for trecho in map(normalizar, evidencias) if trecho]
    # um trecho que não está na transcrição é tão grave quanto nenhum: o modelo citou algo que não foi dito
    return not trechos or not all(_contem(fonte, trecho) for trecho in trechos)

def verificar(laudo: LaudoGerado, transcricao: str, nome_do_paciente: str) -> VerificacaoLaudo:
    fonte = normalizar(transcricao)
    nome = normalizar(nome_do_paciente)
    numeros_da_fonte = set(numeros(transcricao))
    secoes_sem_apoio: list[SecaoDoLaudo] = []
    numeros_sem_apoio: list[str] = []
    for campo, secao in laudo.secoes().items():
        texto = texto_da_secao(secao)
        if _sem_apoio(campo, texto, secao.evidencias, fonte, nome):
            secoes_sem_apoio.append(campo)
        for numero in numeros(texto):
            if numero not in numeros_da_fonte and numero not in numeros_sem_apoio:
                numeros_sem_apoio.append(numero)
    return VerificacaoLaudo(
        apoiado=not secoes_sem_apoio and not numeros_sem_apoio,
        secoes_sem_apoio=secoes_sem_apoio,
        numeros_sem_apoio=numeros_sem_apoio,
    )
