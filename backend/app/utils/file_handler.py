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

def caminho_do_audio(audio_path: str) -> Path:
    # só o nome do arquivo: descarta "../" e caminho absoluto; o commonpath sobre o realpath segura symlink para fora
    pasta = os.path.realpath(pasta_de_audios())
    caminho = os.path.realpath(os.path.join(pasta, Path(audio_path).name))
    if os.path.commonpath([pasta, caminho]) != pasta:
        raise NotFoundError(MENSAGEM_AUDIO_NAO_ENCONTRADO)
    return Path(caminho)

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
