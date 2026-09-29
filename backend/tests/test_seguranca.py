import hashlib
from datetime import timedelta
import jwt
import pytest
from app.config import settings
from app.models.enums import EscopoJwt
from app.utils.datetime import agora
from app.utils.security import (
    criar_access_token,
    decodificar_token,
    gerar_token,
    hash_senha,
    hash_token,
    verificar_senha,
)

def claims_validos() -> dict[str, object]:
    instante = agora()
    return {
        "sub": "7",
        "ver": 3,
        "scope": EscopoJwt.FULL.value,
        "iat": instante,
        "exp": instante + timedelta(hours=1),
    }

def test_hash_da_senha_muda_a_cada_chamada_pelo_salt() -> None:
    assert hash_senha("mesma-senha") != hash_senha("mesma-senha")

def test_verificar_senha_confere_a_certa_e_recusa_a_errada() -> None:
    senha_hash = hash_senha("senha-certa")

    assert verificar_senha("senha-certa", senha_hash) is True
    assert verificar_senha("senha-errada", senha_hash) is False

def test_hash_recusa_senha_acima_de_72_bytes_em_vez_de_truncar() -> None:
    senha = "ç" * 72

    assert len(senha) == 72
    assert len(senha.encode("utf-8")) == 144
    with pytest.raises(ValueError):
        hash_senha(senha)

def test_senha_que_so_difere_depois_do_byte_72_nao_confere() -> None:
    senha_hash = hash_senha("a" * 72)

    assert verificar_senha("a" * 72 + "b", senha_hash) is False

def test_token_de_sessao_leva_usuario_versao_e_escopo_por_8_horas() -> None:
    payload = decodificar_token(criar_access_token(7, 3))

    assert payload["sub"] == "7"
    assert payload["ver"] == 3
    assert payload["scope"] == EscopoJwt.FULL.value
    assert payload["exp"] - payload["iat"] == 8 * 3600

def test_token_expirado_e_recusado() -> None:
    token = criar_access_token(7, 3, duracao=timedelta(seconds=-1))

    with pytest.raises(jwt.ExpiredSignatureError):
        decodificar_token(token)

def test_token_de_onboarding_nao_vale_como_sessao() -> None:
    token = criar_access_token(7, 3, escopo=EscopoJwt.ONBOARDING, duracao=timedelta(minutes=30))

    with pytest.raises(jwt.InvalidTokenError):
        decodificar_token(token)
    assert decodificar_token(token, EscopoJwt.ONBOARDING)["scope"] == EscopoJwt.ONBOARDING.value

def test_token_assinado_com_outro_segredo_e_recusado() -> None:
    token = jwt.encode(claims_validos(), "outro-segredo-com-mais-de-32-caracteres", algorithm="HS256")

    with pytest.raises(jwt.InvalidSignatureError):
        decodificar_token(token)

def test_token_sem_assinatura_e_recusado() -> None:
    token = jwt.encode(claims_validos(), None, algorithm="none")

    with pytest.raises(jwt.InvalidAlgorithmError):
        decodificar_token(token)

def test_token_sem_a_versao_e_recusado() -> None:
    claims = claims_validos()
    del claims["ver"]
    token = jwt.encode(claims, settings.JWT_SECRET, algorithm="HS256")

    with pytest.raises(jwt.MissingRequiredClaimError):
        decodificar_token(token)

def test_token_descartavel_tem_256_bits_e_nao_se_repete() -> None:
    tokens = {gerar_token() for _ in range(100)}

    assert len(tokens) == 100
    assert all(len(token) == 43 for token in tokens)

def test_hash_do_token_e_sha256_hex_deterministico() -> None:
    token = gerar_token()

    assert hash_token(token) == hash_token(token)
    assert hash_token(token) == hashlib.sha256(token.encode("utf-8")).hexdigest()
    assert len(hash_token(token)) == 64
