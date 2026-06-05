# Backend — MedVoice AI Solutions

API REST em **FastAPI** que gerencia pacientes/consultas e orquestra a IA: transcrição do áudio com **Whisper** (local) e geração do laudo com **Google Gemini**.

## Pré-requisitos

| Requisito | Observação |
|-----------|------------|
| **Python 3.10+** | Linguagem do backend |
| **Docker** + Docker Compose | Sobe o banco **PostgreSQL** (ver `docker-compose.yml` na raiz) |
| **ffmpeg** (binário de sistema) | **Obrigatório** — o Whisper usa o `ffmpeg` para ler o áudio. Sem ele, toda consulta falha. |
| **Chave do Google Gemini** | Configurada via `.env` (`GEMINI_API_KEY`) |

### Instalando o ffmpeg

O `ffmpeg` **não** é instalado pelo `pip` — é um programa de sistema e precisa estar no `PATH`:

- **Windows:** `winget install Gyan.FFmpeg` &nbsp;ou&nbsp; `choco install ffmpeg`
- **macOS:** `brew install ffmpeg`
- **Linux (Debian/Ubuntu):** `sudo apt update && sudo apt install ffmpeg`

Verifique a instalação com:

```bash
ffmpeg -version
```

> Ao iniciar o servidor, se o `ffmpeg` não for encontrado, um aviso é exibido no console.

## Instalação

```bash
cd backend

# (recomendado) criar e ativar um ambiente virtual
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

# instalar as dependências
pip install -r requirements.txt
```

> A primeira instalação baixa o `torch` (dependência do Whisper) e pode ser grande.
> Na primeira transcrição, o modelo `base` do Whisper (~74 MB) é baixado automaticamente.

## Banco de dados (PostgreSQL via Docker)

O banco roda em um container. Na **raiz do projeto**, suba o PostgreSQL:

```bash
docker compose up -d
```

Cria o container `medvoice-postgres` (porta 5432; base/usuário/senha `medvoice`) com volume persistente. As tabelas são criadas automaticamente quando o backend inicia.

## Configuração (`.env`)

Copie o `.env.example` para `.env` dentro de `backend/` e preencha os valores:

```env
GEMINI_API_KEY=sua_chave_aqui
DATABASE_URL=postgresql://medvoice:medvoice@localhost:5432/medvoice
```

> O `.env` **não** é versionado (contém a chave). O `.env.example` (sem segredos) é versionado como modelo.

## Executando

```bash
uvicorn app.main:app --reload
```

A API sobe em `http://localhost:8000`. Documentação interativa em `http://localhost:8000/docs`.
