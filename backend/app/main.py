import os
import shutil
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.routers import patient, consultation
from app.database import engine, Base

# Aviso cedo (no boot) se o ffmpeg não estiver disponível: o Whisper precisa dele
# para transcrever o áudio. Sem isso, toda consulta cairia em "erro_processamento".
if shutil.which("ffmpeg") is None:
    print(
        "[AVISO] ffmpeg não encontrado no PATH. A transcrição de áudio (Whisper) irá falhar "
        "até que o ffmpeg seja instalado. Veja as instruções em backend/README.md."
    )

# Cria as tabelas do banco de dados (Apenas para ambiente de desenvolvimento)
# Em produção, o ideal é usar o Alembic para migrações
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="MedVoice AI Solutions",
    description="API para gerenciamento de pacientes com consultas por áudio e IA",
    version="1.0.0" # Atualizando para 1.0.0 (Pronto para TCC)
)

# Configuração de CORS para permitir requisições do Angular (geralmente localhost:4200)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Em produção, pode restringir para ["http://localhost:4200"]
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Criar pasta de uploads se não existir e expor como rota estática para o frontend tocar o áudio
os.makedirs("uploads/audios", exist_ok=True)
app.mount("/audios", StaticFiles(directory="uploads/audios"), name="audios")

# Incluindo os roteadores
app.include_router(patient.router)
app.include_router(consultation.router)

@app.get("/")
def root():
    return {"message": "Bem-vindo à API do Sistema de Gerenciamento de Pacientes"}
