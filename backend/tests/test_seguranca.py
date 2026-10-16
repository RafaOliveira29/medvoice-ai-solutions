import hashlib
import secrets
from datetime import timedelta
from types import SimpleNamespace
import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel
from app.config import settings
from app.models.enums import EscopoJwt, Especialidade, Papel
from app.schemas.auth import CurrentUser, Senha
from app.utils.datetime import agora
from app.utils.security import (
    criar_access_token,
    decodificar_token,
    gerar_token,
    hash_senha,
    hash_token,
    verificar_senha,
)

HASH_FICTICIO = "$2b$12$" + "x" * 53

class CorpoComSenha(BaseModel):
    senha: Senha

def usuario_do_banco() -> SimpleNamespace:
    return SimpleNamespace(
        id=1,
        name="Dra. Ana Souza",
        email="ana@clinica.com",
        role="medico",
        specialty="cardiologia",
        crm="123456-SP",
        patient_id=None,
        password_hash=HASH_FICTICIO,
        is_active=True,
        token_version=1,
    )

app_de_teste = FastAPI()

@app_de_teste.post("/senha", status_code=204)
def receber_senha(corpo: CorpoComSenha) -> None:
    return None

@app_de_teste.get("/me", response_model=CurrentUser)
def ler_usuario() -> SimpleNamespace:
    return usuario_do_banco()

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
    senha = secrets.token_urlsafe(16)

    assert hash_senha(senha) != hash_senha(senha)

def test_verificar_senha_confere_a_certa_e_recusa_a_errada() -> None:
    senha = secrets.token_urlsafe(16)
    senha_hash = hash_senha(senha)

    assert verificar_senha(senha, senha_hash) is True
    assert verificar_senha(senha + "x", senha_hash) is False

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

def test_token_de_onboarding_leva_o_link_assinado_e_a_sessao_comum_nao() -> None:
    onboarding = criar_access_token(7, 3, escopo=EscopoJwt.ONBOARDING, duracao=timedelta(minutes=30), link=42)

    payload = decodificar_token(onboarding, *EscopoJwt)

    assert (payload["scope"], payload["lnk"]) == (EscopoJwt.ONBOARDING.value, 42)
    assert "lnk" not in decodificar_token(criar_access_token(7, 3))

def test_escopo_fora_do_vocabulario_e_recusado_mesmo_aceitando_todos() -> None:
    token = jwt.encode({**claims_validos(), "scope": "admin"}, settings.JWT_SECRET, algorithm="HS256")

    with pytest.raises(jwt.InvalidTokenError):
        decodificar_token(token, *EscopoJwt)

def test_token_assinado_com_outro_segredo_e_recusado() -> None:
    token = jwt.encode(claims_validos(), secrets.token_urlsafe(48), algorithm="HS256")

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

@pytest.mark.parametrize(
    ("senha", "erro"),
    [("a" * 80, "string_too_long"), ("ç" * 72, "value_error")],
    ids=["80-caracteres", "72-acentuados-144-bytes"],
)
def test_senha_acima_do_limite_e_rejeitada_com_422(senha: str, erro: str) -> None:
    response = TestClient(app_de_teste).post("/senha", json={"senha": senha})

    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == erro

@pytest.mark.parametrize("senha", ["a" * 72, "ç" * 36], ids=["72-ascii", "36-acentuados-72-bytes"])
def test_senha_no_limite_de_72_bytes_e_aceita(senha: str) -> None:
    response = TestClient(app_de_teste).post("/senha", json={"senha": senha})

    assert response.status_code == 204

def test_current_user_nao_serializa_o_hash_da_senha() -> None:
    usuario_do_orm = CurrentUser.model_validate(usuario_do_banco())
    usuario_do_dict = CurrentUser(**vars(usuario_do_banco()))

    for usuario in (usuario_do_orm, usuario_do_dict):
        assert not hasattr(usuario, "password_hash")
        for saida in (str(usuario.model_dump()), usuario.model_dump_json(), repr(usuario)):
            assert "password_hash" not in saida
            assert HASH_FICTICIO not in saida
    assert "password_hash" not in CurrentUser.model_json_schema()["properties"]

def test_resposta_da_api_com_current_user_nao_expoe_o_hash() -> None:
    response = TestClient(app_de_teste).get("/me")

    assert response.status_code == 200
    assert response.json() == {
        "id": 1,
        "name": "Dra. Ana Souza",
        "email": "ana@clinica.com",
        "role": Papel.MEDICO.value,
        "specialty": Especialidade.CARDIOLOGIA.value,
        "patient_id": None,
    }
    assert HASH_FICTICIO not in response.text
