import os
import shutil
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.config import settings
from app.routers import patient, consultation, prescription
from app.database import engine, Base

if shutil.which("ffmpeg") is None:
    print(
        "[AVISO] ffmpeg não encontrado no PATH. A transcrição de áudio (Whisper) irá falhar "
        "até que o ffmpeg seja instalado. Veja as instruções em backend/README.md."
    )

Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="MedVoice AI Solutions",
    description="API para gerenciamento de pacientes com consultas por áudio e IA",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

os.makedirs("uploads/audios", exist_ok=True)
app.mount("/audios", StaticFiles(directory="uploads/audios"), name="audios")

app.include_router(patient.router)
app.include_router(consultation.router)
app.include_router(prescription.router)

@app.get("/")
def root():
    return {"message": "Bem-vindo à API do Sistema de Gerenciamento de Pacientes"}
