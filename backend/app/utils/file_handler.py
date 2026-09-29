import os
import shutil
from datetime import datetime, timezone
from typing import Optional
from fastapi import UploadFile, HTTPException, status
from app.utils.datetime import agora

UPLOAD_DIR = "uploads/audios"
ALLOWED_EXTENSIONS = {"wav", "mp3", "m4a", "ogg", "webm"}

os.makedirs(UPLOAD_DIR, exist_ok=True)

def save_upload_file(file: UploadFile, prefix: str = "file", moment: Optional[datetime] = None) -> str:
    file_extension = file.filename.split(".")[-1].lower() if "." in file.filename else ""

    if file_extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Formato de arquivo não suportado. Formatos permitidos: {', '.join(ALLOWED_EXTENSIONS)}"
        )

    timestamp = (moment or agora()).astimezone(timezone.utc).strftime("%Y%m%d_%H%M%S")
    filename = f"{prefix}_{timestamp}.{file_extension}"
    file_path = os.path.join(UPLOAD_DIR, filename).replace("\\", "/")

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    return file_path
