import os
import shutil
from pathlib import Path
from typing import Optional
from uuid import uuid4
from fastapi import UploadFile, HTTPException, status
from app.config import settings
from app.exceptions import NotFoundError

TIPOS_DE_AUDIO = {
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "ogg": "audio/ogg",
    "webm": "audio/webm",
}
MENSAGEM_AUDIO_NAO_ENCONTRADO = "Áudio não encontrado"

def pasta_de_audios() -> Path:
    return Path(settings.UPLOAD_DIR)

def save_upload_file(file: UploadFile) -> str:
    file_extension = file.filename.split(".")[-1].lower() if "." in file.filename else ""

    if file_extension not in TIPOS_DE_AUDIO:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Formato de arquivo não suportado. Formatos permitidos: {', '.join(TIPOS_DE_AUDIO)}"
        )

    filename = f"{uuid4().hex}.{file_extension}"
    pasta = pasta_de_audios()
    pasta.mkdir(parents=True, exist_ok=True)

    with open(pasta / filename, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    return filename

def caminho_dentro_da_pasta(pasta: Path, nome: str, mensagem: str) -> Path:
    # só o nome do arquivo: descarta "../" e caminho absoluto; o commonpath sobre o realpath segura symlink para fora
    raiz = os.path.realpath(pasta)
    caminho = os.path.realpath(os.path.join(raiz, Path(nome).name))
    if os.path.commonpath([raiz, caminho]) != raiz:
        raise NotFoundError(mensagem)
    return Path(caminho)

def caminho_do_audio(audio_path: str) -> Path:
    return caminho_dentro_da_pasta(pasta_de_audios(), audio_path, MENSAGEM_AUDIO_NAO_ENCONTRADO)

def tipo_do_audio(caminho: Path) -> str:
    return TIPOS_DE_AUDIO.get(caminho.suffix.lstrip(".").lower(), "application/octet-stream")

def apagar_audio(audio_path: Optional[str]) -> None:
    if not audio_path:
        return
    try:
        caminho = caminho_do_audio(audio_path)
    except NotFoundError:
        return
    if caminho.is_file():
        caminho.unlink(missing_ok=True)
