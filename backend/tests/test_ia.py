import importlib.util
import shutil
import sys
import types
from pathlib import Path
from typing import Any, Optional
import pytest
from google.api_core import exceptions as erros_do_google
from app.exceptions import FalhaNaIA
from app.models.enums import CausaErroProcessamento
from app.services.transcription import get_transcription_service
from app.services.transcription.base import BaseTranscriptionService

BACKEND_DIR = Path(__file__).resolve().parents[1]
AUDIO_DECODIFICADO = object()

def carregar_isolado(caminho_relativo: str) -> types.ModuleType:
    # carregado fora do sys.modules: o módulo preso ao whisper/genai falso não sobrevive ao teste
    spec = importlib.util.spec_from_file_location("modulo_em_teste", BACKEND_DIR / caminho_relativo)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo

def whisper_falso(monkeypatch: pytest.MonkeyPatch, falhar_na_leitura: bool = False) -> list[Any]:
    recebidos: list[Any] = []

    class ModeloFalso:
        def transcribe(self, audio: Any, language: str) -> dict[str, str]:
            recebidos.append(audio)
            return {"text": "texto transcrito"}

    def load_audio(caminho: str) -> object:
        if falhar_na_leitura:
            raise RuntimeError("Failed to load audio: ffmpeg recusou o arquivo")
        return AUDIO_DECODIFICADO

    falso = types.ModuleType("whisper")
    falso.load_model = lambda nome: ModeloFalso()
    falso.load_audio = load_audio
    monkeypatch.setitem(sys.modules, "whisper", falso)
    monkeypatch.setattr(shutil, "which", lambda programa: "ffmpeg")
    return recebidos

def gemini_falso(monkeypatch: pytest.MonkeyPatch, erro: Optional[Exception] = None) -> list[dict[str, Any]]:
    opcoes_recebidas: list[dict[str, Any]] = []

    class ModeloFalso:
        def __init__(self, nome: str) -> None:
            pass

        def generate_content(self, prompt: str, request_options: dict[str, Any]) -> types.SimpleNamespace:
            opcoes_recebidas.append(request_options)
            if erro is not None:
                raise erro
            return types.SimpleNamespace(text="### Conduta\nRepouso")

    falso = types.ModuleType("google.generativeai")
    falso.configure = lambda api_key: None
    falso.GenerativeModel = ModeloFalso
    monkeypatch.setitem(sys.modules, "google.generativeai", falso)
    return opcoes_recebidas

def test_importar_os_pacotes_da_ia_nao_carrega_whisper_nem_gemini() -> None:
    importlib.import_module("app.services.report")

    assert "whisper" not in sys.modules
    assert "google.generativeai" not in sys.modules

def test_fabrica_da_transcricao_constroi_o_servico_uma_vez_por_processo(monkeypatch: pytest.MonkeyPatch) -> None:
    construidos: list[BaseTranscriptionService] = []

    class WhisperContado(BaseTranscriptionService):
        def __init__(self) -> None:
            construidos.append(self)

        def transcribe(self, audio_path: str) -> str:
            return ""

    estrategia = types.ModuleType("app.services.transcription.whisper_service")
    estrategia.WhisperTranscriptionService = WhisperContado
    monkeypatch.setitem(sys.modules, "app.services.transcription.whisper_service", estrategia)
    get_transcription_service.cache_clear()
    try:
        primeira = get_transcription_service()
        segunda = get_transcription_service()
    finally:
        get_transcription_service.cache_clear()

    assert primeira is segunda
    assert len(construidos) == 1
    assert "whisper" not in sys.modules

def test_whisper_carrega_o_modelo_uma_vez_e_transcreve_o_audio_decodificado(monkeypatch: pytest.MonkeyPatch) -> None:
    recebidos = whisper_falso(monkeypatch)
    servico = carregar_isolado("app/services/transcription/whisper_service.py").WhisperTranscriptionService()

    texto = servico.transcribe("gravacao.webm")

    assert texto == "texto transcrito"
    assert recebidos == [AUDIO_DECODIFICADO]

def test_audio_que_o_ffmpeg_nao_le_vira_audio_ilegivel(monkeypatch: pytest.MonkeyPatch) -> None:
    recebidos = whisper_falso(monkeypatch, falhar_na_leitura=True)
    servico = carregar_isolado("app/services/transcription/whisper_service.py").WhisperTranscriptionService()

    with pytest.raises(FalhaNaIA) as falha:
        servico.transcribe("gravacao.webm")

    assert falha.value.causa is CausaErroProcessamento.AUDIO_ILEGIVEL
    assert recebidos == []

def test_gemini_recebe_tempo_limite_por_tentativa_e_no_total(monkeypatch: pytest.MonkeyPatch) -> None:
    opcoes_recebidas = gemini_falso(monkeypatch)
    modulo = carregar_isolado("app/services/report/llm_service.py")

    laudo = modulo.LLMReportService().generate_report("transcrição", {"name": "Paciente"})

    assert laudo == "### Conduta\nRepouso"
    assert [opcoes["timeout"] for opcoes in opcoes_recebidas] == [modulo.TEMPO_POR_TENTATIVA_SEGUNDOS]
    assert opcoes_recebidas[0]["retry"].timeout == modulo.TEMPO_TOTAL_SEGUNDOS
    assert modulo.TEMPO_POR_TENTATIVA_SEGUNDOS == 60
    assert modulo.TEMPO_TOTAL_SEGUNDOS == 120

@pytest.mark.parametrize(
    ("erro", "causa"),
    [
        (erros_do_google.DeadlineExceeded("prazo"), CausaErroProcessamento.LAUDO_TEMPO_ESGOTADO),
        (erros_do_google.RetryError("tentativas esgotadas", None), CausaErroProcessamento.LAUDO_TEMPO_ESGOTADO),
        (erros_do_google.ResourceExhausted("cota"), CausaErroProcessamento.LAUDO_COTA),
    ],
)
def test_falha_conhecida_do_gemini_vira_causa_fechada(
    monkeypatch: pytest.MonkeyPatch, erro: Exception, causa: CausaErroProcessamento
) -> None:
    gemini_falso(monkeypatch, erro)
    modulo = carregar_isolado("app/services/report/llm_service.py")

    with pytest.raises(FalhaNaIA) as falha:
        modulo.LLMReportService().generate_report("transcrição")

    assert falha.value.causa is causa

def test_outra_falha_do_gemini_segue_sem_causa_propria(monkeypatch: pytest.MonkeyPatch) -> None:
    gemini_falso(monkeypatch, erros_do_google.PermissionDenied("chave recusada"))
    modulo = carregar_isolado("app/services/report/llm_service.py")

    with pytest.raises(erros_do_google.PermissionDenied):
        modulo.LLMReportService().generate_report("transcrição")
