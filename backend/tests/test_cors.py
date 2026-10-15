from fastapi.testclient import TestClient
from app.config import settings

def test_resposta_para_origem_permitida_expoe_o_retry_after(client: TestClient) -> None:
    origem = settings.CORS_ORIGINS[0]

    resposta = client.get("/", headers={"Origin": origem})

    assert resposta.headers["Access-Control-Allow-Origin"] == origem
    assert "Retry-After" in [
        cabecalho.strip() for cabecalho in resposta.headers["Access-Control-Expose-Headers"].split(",")
    ]

def test_origem_fora_da_lista_nao_e_liberada(client: TestClient) -> None:
    # o Starlette manda o Expose-Headers a qualquer Origin; o que barra a outra origem é a falta do Allow-Origin
    resposta = client.get("/", headers={"Origin": "http://origem-desconhecida.test"})

    assert "Access-Control-Allow-Origin" not in resposta.headers
