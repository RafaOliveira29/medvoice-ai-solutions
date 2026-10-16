import re
import secrets
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Optional
import pytest
from sqlalchemy import text, update
from sqlalchemy.orm import Session
from app.database import SessionLocal, engine
from app.exceptions import AuthenticationError, NotFoundError
from app.models.enums import Papel, TipoToken
from app.models.user import User
from app.repositories.user import UserRepository
from app.services import auth_token as auth_token_service
from app.services.auth_token import MENSAGEM_LINK_INVALIDO, TTL_POR_TIPO, AuthTokenService
from app.utils.datetime import agora
from app.utils.security import gerar_token, hash_senha, hash_token

PRIMEIRO_ACESSO = TipoToken.PRIMEIRO_ACESSO
RESET_SENHA = TipoToken.RESET_SENHA
UM_SEGUNDO = timedelta(seconds=1)
CONCORRENTES = 8
ESPERA_MAXIMA = 30
NOME_ORIGINAL = "Conta de Teste"
NOME_DO_EFEITO = "Nome gravado pelo efeito"

@dataclass
class Relogio:
    momento: datetime

    def __call__(self) -> datetime:
        return self.momento

@pytest.fixture
def relogio(monkeypatch: pytest.MonkeyPatch) -> Relogio:
    relogio = Relogio(agora())
    monkeypatch.setattr(auth_token_service, "agora", relogio)
    return relogio

class FalhaNoEfeito(Exception):
    pass

def criar_usuario(papel: Papel = Papel.PACIENTE) -> int:
    with SessionLocal() as db:
        return UserRepository(db).create(
            User(name=NOME_ORIGINAL, email=f"{secrets.token_hex(6)}@teste.com", role=papel)
        ).id

def gerar(user_id: int, tipo: TipoToken, criado_por: Optional[int] = None) -> str:
    with SessionLocal() as db:
        return AuthTokenService(db).gerar(user_id, tipo, criado_por)

def espiar(token: str, tipo: TipoToken) -> int:
    with SessionLocal() as db:
        return AuthTokenService(db).espiar(token, tipo).id

def sem_efeito(user_id: int) -> None:
    return None

def consumir(token: str, tipo: TipoToken, efeito: Callable[[int], None] = sem_efeito) -> int:
    with SessionLocal() as db:
        return AuthTokenService(db).consumir(token, tipo, efeito)

def linha_do_token(token: str) -> Any:
    with engine.connect() as connection:
        return connection.execute(
            text(
                "SELECT used_at, invalidado_em, expira_em, criado_por_user_id FROM auth_tokens "
                "WHERE token_hash = :token_hash"
            ),
            {"token_hash": hash_token(token)},
        ).one_or_none()

def consultar(comando_sql: str, **parametros: object) -> Any:
    with engine.connect() as connection:
        return connection.execute(text(comando_sql), parametros).scalar_one()

def apagar_usuario(user_id: int) -> None:
    with engine.begin() as connection:
        connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})

def recusado(operacao: Callable[[], object]) -> bool:
    try:
        operacao()
    except AuthenticationError as erro:
        return str(erro) == MENSAGEM_LINK_INVALIDO
    return False

def efeito_que_renomeia(db: Session, falhar: bool) -> Callable[[int], None]:
    def efeito(user_id: int) -> None:
        db.execute(update(User).where(User.id == user_id).values(name=NOME_DO_EFEITO))
        if falhar:
            raise FalhaNoEfeito()

    return efeito

def nome_do_usuario(user_id: int) -> str:
    return consultar("SELECT name FROM users WHERE id = :id", id=user_id)

def test_espiar_nao_consome_e_o_segundo_consumo_falha() -> None:
    paciente = criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO)
    efeitos: list[int] = []

    primeira_espiada, segunda_espiada = espiar(token, PRIMEIRO_ACESSO), espiar(token, PRIMEIRO_ACESSO)
    antes_do_consumo = linha_do_token(token)
    assert primeira_espiada == segunda_espiada
    assert antes_do_consumo.used_at is None

    dono = consumir(token, PRIMEIRO_ACESSO, efeitos.append)
    assert dono == paciente
    assert recusado(lambda: consumir(token, PRIMEIRO_ACESSO, efeitos.append))
    assert recusado(lambda: espiar(token, PRIMEIRO_ACESSO))
    assert efeitos == [paciente]
    depois_do_consumo = linha_do_token(token)
    assert depois_do_consumo.used_at is not None

@pytest.mark.parametrize(("gerado", "apresentado"), [(RESET_SENHA, PRIMEIRO_ACESSO), (PRIMEIRO_ACESSO, RESET_SENHA)])
def test_token_de_outro_tipo_falha_igual_e_nao_queima(gerado: TipoToken, apresentado: TipoToken) -> None:
    paciente = criar_usuario()
    token = gerar(paciente, gerado)
    efeitos: list[int] = []

    assert recusado(lambda: consumir(token, apresentado, efeitos.append))
    assert recusado(lambda: espiar(token, apresentado))
    assert efeitos == []
    linha = linha_do_token(token)
    assert linha.used_at is None

    dono = consumir(token, gerado, efeitos.append)
    assert dono == paciente
    assert efeitos == [paciente]

def test_gerar_invalida_o_pendente_do_mesmo_tipo_e_preserva_o_do_outro() -> None:
    paciente = criar_usuario()
    anterior = gerar(paciente, PRIMEIRO_ACESSO)
    de_reset = gerar(paciente, RESET_SENHA)
    novo = gerar(paciente, PRIMEIRO_ACESSO)

    linha_anterior, linha_de_reset = linha_do_token(anterior), linha_do_token(de_reset)
    assert linha_anterior.invalidado_em is not None
    assert recusado(lambda: espiar(anterior, PRIMEIRO_ACESSO))
    assert recusado(lambda: consumir(anterior, PRIMEIRO_ACESSO))
    assert linha_de_reset.invalidado_em is None
    espiar(de_reset, RESET_SENHA)
    dono = consumir(novo, PRIMEIRO_ACESSO)
    assert dono == paciente

@pytest.mark.parametrize("tipo", list(TipoToken))
def test_token_vale_ate_um_segundo_antes_do_prazo_do_tipo(tipo: TipoToken, relogio: Relogio) -> None:
    paciente = criar_usuario()
    gerado_em = relogio.momento
    token = gerar(paciente, tipo)
    relogio.momento = gerado_em + TTL_POR_TIPO[tipo] - UM_SEGUNDO

    linha = linha_do_token(token)
    assert linha.expira_em == gerado_em + TTL_POR_TIPO[tipo]
    espiar(token, tipo)
    dono = consumir(token, tipo)
    assert dono == paciente

@pytest.mark.parametrize("tipo", list(TipoToken))
def test_token_vencido_falha_e_segue_sem_uso(tipo: TipoToken, relogio: Relogio) -> None:
    paciente = criar_usuario()
    token = gerar(paciente, tipo)
    relogio.momento += TTL_POR_TIPO[tipo] + UM_SEGUNDO

    assert recusado(lambda: espiar(token, tipo))
    assert recusado(lambda: consumir(token, tipo))
    linha = linha_do_token(token)
    assert linha.used_at is None

def token_inexistente(paciente: int, relogio: Relogio) -> str:
    return gerar_token()

def token_usado(paciente: int, relogio: Relogio) -> str:
    token = gerar(paciente, PRIMEIRO_ACESSO)
    consumir(token, PRIMEIRO_ACESSO)
    return token

def token_invalidado(paciente: int, relogio: Relogio) -> str:
    token = gerar(paciente, PRIMEIRO_ACESSO)
    gerar(paciente, PRIMEIRO_ACESSO)
    return token

def token_vencido(paciente: int, relogio: Relogio) -> str:
    token = gerar(paciente, PRIMEIRO_ACESSO)
    relogio.momento += TTL_POR_TIPO[PRIMEIRO_ACESSO] + UM_SEGUNDO
    return token

def token_de_reset(paciente: int, relogio: Relogio) -> str:
    return gerar(paciente, RESET_SENHA)

@pytest.mark.parametrize(
    "preparar",
    [token_inexistente, token_usado, token_invalidado, token_vencido, token_de_reset],
    ids=lambda preparar: preparar.__name__,
)
def test_toda_falha_tem_a_mesma_mensagem(preparar: Callable[[int, Relogio], str], relogio: Relogio) -> None:
    token = preparar(criar_usuario(), relogio)

    assert recusado(lambda: espiar(token, PRIMEIRO_ACESSO))
    assert recusado(lambda: consumir(token, PRIMEIRO_ACESSO))

def test_efeito_grava_no_mesmo_commit_do_consumo() -> None:
    paciente = criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO)

    with SessionLocal() as db:
        dono = AuthTokenService(db).consumir(token, PRIMEIRO_ACESSO, efeito_que_renomeia(db, falhar=False))

    assert dono == paciente
    assert nome_do_usuario(paciente) == NOME_DO_EFEITO
    linha = linha_do_token(token)
    assert linha.used_at is not None

def test_efeito_que_falha_desfaz_tudo_e_o_token_segue_pendente() -> None:
    paciente = criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO)

    with SessionLocal() as db:
        with pytest.raises(FalhaNoEfeito):
            AuthTokenService(db).consumir(token, PRIMEIRO_ACESSO, efeito_que_renomeia(db, falhar=True))

    assert nome_do_usuario(paciente) == NOME_ORIGINAL
    linha = linha_do_token(token)
    assert linha.used_at is None
    espiar(token, PRIMEIRO_ACESSO)
    dono = consumir(token, PRIMEIRO_ACESSO)
    assert dono == paciente

def em_paralelo(tarefa: Callable[[], Any]) -> list[Any]:
    largada = threading.Barrier(CONCORRENTES)

    def na_largada() -> Any:
        largada.wait(timeout=ESPERA_MAXIMA)
        return tarefa()

    # sem o with: o shutdown dele esperaria uma thread presa para sempre, e o timeout do result não valeria nada
    executor = ThreadPoolExecutor(max_workers=CONCORRENTES)
    try:
        tentativas = [executor.submit(na_largada) for _ in range(CONCORRENTES)]
        return [tentativa.result(timeout=ESPERA_MAXIMA) for tentativa in tentativas]
    finally:
        executor.shutdown(wait=False, cancel_futures=True)

def test_consumos_simultaneos_so_um_vence_e_o_efeito_roda_uma_vez() -> None:
    paciente = criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO)
    efeitos: list[int] = []

    def efeito_demorado(user_id: int) -> None:
        efeitos.append(user_id)
        # o vencedor segura as travas: sem elas, os outros leriam o token ainda pendente e venceriam também
        time.sleep(0.2)

    def tentar() -> Optional[int]:
        try:
            return consumir(token, PRIMEIRO_ACESSO, efeito_demorado)
        except AuthenticationError:
            return None

    resultados = em_paralelo(tentar)

    assert resultados.count(paciente) == 1
    assert resultados.count(None) == CONCORRENTES - 1
    assert efeitos == [paciente]

def test_gerar_simultaneos_deixam_um_so_link_pendente() -> None:
    paciente = criar_usuario()

    tokens = em_paralelo(lambda: gerar(paciente, PRIMEIRO_ACESSO))

    assert consultar("SELECT count(*) FROM auth_tokens WHERE user_id = :id", id=paciente) == CONCORRENTES
    assert consultar(
        "SELECT count(*) FROM auth_tokens WHERE user_id = :id AND used_at IS NULL AND invalidado_em IS NULL",
        id=paciente,
    ) == 1
    assert sum(not recusado(lambda: espiar(token, PRIMEIRO_ACESSO)) for token in tokens) == 1

def test_o_banco_guarda_so_o_hash_e_nenhum_valor_serve_de_link() -> None:
    paciente = criar_usuario()
    tokens = [gerar(paciente, tipo) for tipo in TipoToken]
    with engine.connect() as connection:
        hashes = connection.execute(text("SELECT token_hash FROM auth_tokens")).scalars().all()

    assert sorted(hashes) == sorted(hash_token(token) for token in tokens)
    assert all(re.fullmatch("[0-9a-f]{64}", token_hash) for token_hash in hashes)
    assert not any(token in hashes for token in tokens)
    assert all(
        recusado(lambda: espiar(token_hash, tipo)) and recusado(lambda: consumir(token_hash, tipo))
        for token_hash in hashes
        for tipo in TipoToken
    )

def test_apagar_a_conta_apaga_os_links_dela() -> None:
    paciente = criar_usuario()
    tokens = [gerar(paciente, tipo) for tipo in TipoToken]

    apagar_usuario(paciente)

    assert all(linha_do_token(token) is None for token in tokens)

def test_apagar_quem_gerou_esquece_o_autor_e_o_link_segue_valido() -> None:
    recepcionista = criar_usuario(Papel.RECEPCIONISTA)
    paciente = criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO, criado_por=recepcionista)
    antes = linha_do_token(token)
    assert antes.criado_por_user_id == recepcionista

    apagar_usuario(recepcionista)

    depois = linha_do_token(token)
    assert depois.criado_por_user_id is None
    dono = consumir(token, PRIMEIRO_ACESSO)
    assert dono == paciente

def test_gerar_para_usuario_inexistente_falha_sem_gravar() -> None:
    with pytest.raises(NotFoundError):
        gerar(999, PRIMEIRO_ACESSO)

    assert consultar("SELECT count(*) FROM auth_tokens") == 0

def link_de(token: str) -> int:
    return consultar("SELECT id FROM auth_tokens WHERE token_hash = :token_hash", token_hash=hash_token(token))

def espiar_link(link_id: int, user_id: int, tipo: TipoToken) -> int:
    with SessionLocal() as db:
        return AuthTokenService(db).espiar_link(link_id, user_id, tipo).id

def consumir_link(link_id: int, user_id: int, tipo: TipoToken, efeito: Callable[[int], None] = sem_efeito) -> int:
    with SessionLocal() as db:
        return AuthTokenService(db).consumir_link(link_id, user_id, tipo, efeito)

def test_pelo_id_o_link_so_vale_para_a_conta_e_o_tipo_dele() -> None:
    paciente, outro = criar_usuario(), criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO)
    link = link_de(token)

    assert recusado(lambda: espiar_link(link, outro, PRIMEIRO_ACESSO))
    assert recusado(lambda: espiar_link(link, paciente, RESET_SENHA))
    assert recusado(lambda: consumir_link(link, outro, PRIMEIRO_ACESSO))
    assert recusado(lambda: consumir_link(link, paciente, RESET_SENHA))
    assert espiar_link(link, paciente, PRIMEIRO_ACESSO) == link

    dono = consumir_link(link, paciente, PRIMEIRO_ACESSO)
    assert dono == paciente
    assert recusado(lambda: consumir_link(link, paciente, PRIMEIRO_ACESSO))
    assert recusado(lambda: espiar(token, PRIMEIRO_ACESSO))

def test_pelo_id_o_link_substituido_ou_vencido_e_recusado(relogio: Relogio) -> None:
    paciente = criar_usuario()
    substituido = link_de(gerar(paciente, PRIMEIRO_ACESSO))
    vigente = link_de(gerar(paciente, PRIMEIRO_ACESSO))

    assert recusado(lambda: consumir_link(substituido, paciente, PRIMEIRO_ACESSO))
    relogio.momento += TTL_POR_TIPO[PRIMEIRO_ACESSO] + UM_SEGUNDO
    assert recusado(lambda: espiar_link(vigente, paciente, PRIMEIRO_ACESSO))
    assert recusado(lambda: consumir_link(vigente, paciente, PRIMEIRO_ACESSO))

def test_consumos_simultaneos_pelo_link_so_um_vence() -> None:
    paciente = criar_usuario()
    link = link_de(gerar(paciente, PRIMEIRO_ACESSO))

    def tentar() -> Optional[int]:
        try:
            return consumir_link(link, paciente, PRIMEIRO_ACESSO)
        except AuthenticationError:
            return None

    resultados = em_paralelo(tentar)

    assert resultados.count(paciente) == 1
    assert resultados.count(None) == CONCORRENTES - 1

def senha_e_versao(user_id: int) -> Any:
    with engine.connect() as connection:
        return connection.execute(
            text("SELECT password_hash IS NOT NULL AS tem_senha, token_version FROM users WHERE id = :id"),
            {"id": user_id},
        ).one()

def efeito_que_grava_a_senha(db: Session, password_hash: str, falhar: bool) -> Callable[[int], None]:
    def efeito(user_id: int) -> None:
        UserRepository(db).gravar_senha(user_id, password_hash, agora())
        if falhar:
            raise FalhaNoEfeito()

    return efeito

def test_gravar_senha_como_efeito_so_vale_no_commit_do_consumo() -> None:
    paciente = criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO)
    antes = senha_e_versao(paciente)
    novo_hash = hash_senha(secrets.token_urlsafe(16))

    with SessionLocal() as db:
        with pytest.raises(FalhaNoEfeito):
            AuthTokenService(db).consumir(token, PRIMEIRO_ACESSO, efeito_que_grava_a_senha(db, novo_hash, falhar=True))
    depois_da_falha = senha_e_versao(paciente)
    with SessionLocal() as db:
        AuthTokenService(db).consumir(token, PRIMEIRO_ACESSO, efeito_que_grava_a_senha(db, novo_hash, falhar=False))
    depois_do_consumo = senha_e_versao(paciente)

    assert tuple(depois_da_falha) == (False, antes.token_version)
    assert tuple(depois_do_consumo) == (True, antes.token_version + 1)

def test_reenvio_simultaneo_ao_consumo_nao_trava_em_deadlock() -> None:
    paciente = criar_usuario()
    token = gerar(paciente, PRIMEIRO_ACESSO)
    novo_hash = hash_senha(secrets.token_urlsafe(16))
    efeito_comecou = threading.Event()

    def consumir_gravando_a_senha() -> int:
        with SessionLocal() as db:
            def efeito(user_id: int) -> None:
                efeito_comecou.set()
                # o reenvio sai agora: com o link travado antes da conta, ele pegaria a conta e esperaria o link,
                # enquanto este UPDATE da conta esperaria por ele
                time.sleep(0.3)
                UserRepository(db).gravar_senha(user_id, novo_hash, agora())

            return AuthTokenService(db).consumir(token, PRIMEIRO_ACESSO, efeito)

    def reenviar() -> str:
        efeito_comecou.wait(timeout=ESPERA_MAXIMA)
        return gerar(paciente, PRIMEIRO_ACESSO)

    executor = ThreadPoolExecutor(max_workers=2)
    try:
        consumo, reenvio = executor.submit(consumir_gravando_a_senha), executor.submit(reenviar)
        dono, novo = consumo.result(timeout=ESPERA_MAXIMA), reenvio.result(timeout=ESPERA_MAXIMA)
    finally:
        executor.shutdown(wait=False, cancel_futures=True)

    consumido = linha_do_token(token)
    novo_vale = not recusado(lambda: espiar(novo, PRIMEIRO_ACESSO))
    assert dono == paciente
    assert consumido.used_at is not None
    assert novo_vale
    assert senha_e_versao(paciente).tem_senha
