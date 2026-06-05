# Backend — MedVoice AI Solutions

API REST em **FastAPI** que gerencia pacientes/consultas e orquestra a IA: transcrição do áudio com **Whisper** (local) e geração do laudo com **Google Gemini**.

## Pré-requisitos

| Requisito | Observação |
|-----------|------------|
| **Python 3.10+** | Linguagem do backend |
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

## Configuração (`.env`)

Crie um arquivo `.env` dentro de `backend/` com a sua chave do Gemini:

```env
GEMINI_API_KEY=sua_chave_aqui
```

> O `.env` e o banco `sql_app.db` **não** são versionados.

## Executando

```bash
uvicorn app.main:app --reload
```

A API sobe em `http://localhost:8000`. Documentação interativa em `http://localhost:8000/docs`.
