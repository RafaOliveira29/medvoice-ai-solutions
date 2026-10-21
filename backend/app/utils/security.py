import hashlib
import secrets
from datetime import timedelta
from typing import Any, Optional
import bcrypt
import jwt
from app.config import settings
from app.models.enums import EscopoJwt
from app.utils.datetime import agora

LIMITE_BCRYPT_BYTES = 72
TAMANHO_MINIMO_SENHA = 8
ALGORITMO_JWT = "HS256"
DURACAO_SESSAO = timedelta(hours=8)
CLAIMS_OBRIGATORIOS = ["sub", "ver", "scope", "iat", "exp"]

def senha_cabe_no_bcrypt(senha: str) -> bool:
    return len(senha.encode("utf-8")) <= LIMITE_BCRYPT_BYTES

def hash_senha(senha: str) -> str:
    if not senha_cabe_no_bcrypt(senha):
        raise ValueError(f"A senha deve ter no máximo {LIMITE_BCRYPT_BYTES} bytes.")
    return bcrypt.hashpw(senha.encode("utf-8"), bcrypt.gensalt()).decode("ascii")

def verificar_senha(senha: str, senha_hash: str) -> bool:
    # o checkpw do bcrypt 5 levanta ValueError acima do limite, e nenhum hash gravado corresponde a uma senha assim
    if not senha_cabe_no_bcrypt(senha):
        return False
    return bcrypt.checkpw(senha.encode("utf-8"), senha_hash.encode("ascii"))

def criar_access_token(
    user_id: int,
    token_version: int,
    escopo: EscopoJwt = EscopoJwt.FULL,
    duracao: timedelta = DURACAO_SESSAO,
    link: Optional[int] = None,
) -> str:
    emitido_em = agora()
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "ver": token_version,
        "scope": escopo.value,
        "iat": emitido_em,
        "exp": emitido_em + duracao,
    }
    # o id do link descartável vai assinado: a sessão de onboarding fica presa ao link que a abriu
    if link is not None:
        payload["lnk"] = link
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=ALGORITMO_JWT)

def decodificar_token(token: str, *escopos_aceitos: EscopoJwt) -> dict[str, Any]:
    payload = jwt.decode(
        token,
        settings.JWT_SECRET,
        algorithms=[ALGORITMO_JWT],
        options={"require": CLAIMS_OBRIGATORIOS},
    )
    # sem escopo pedido, só a sessão completa passa: quem esquecer de dizer o escopo não abre a porta
    if payload["scope"] not in {escopo.value for escopo in escopos_aceitos or (EscopoJwt.FULL,)}:
        raise jwt.InvalidTokenError("Escopo do token não permitido para esta operação.")
    return payload

def gerar_token() -> str:
    return secrets.token_urlsafe(32)

# sha256 rápido basta: 256 bits aleatórios não têm dicionário a mitigar (a senha tem), e o hash determinístico
# permite buscar o token por WHERE token_hash = :h num índice único
def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
