# 06 — Stack Tecnológica

**Última atualização:** 2026-06-05

---

## Backend

| Tecnologia | Papel |
|------------|-------|
| **Python 3** | Linguagem |
| **FastAPI** (`>=0.100`) | Framework web ASGI (API REST) |
| **Uvicorn** (`>=0.23`) | Servidor ASGI que roda a aplicação |
| **SQLAlchemy 2.0** | ORM (mapeia objetos Python ↔ tabelas) |
| **PostgreSQL 16** | Banco de dados relacional (roda em container Docker — ver `docker-compose.yml`) |
| **psycopg2** | Driver de conexão Python ↔ PostgreSQL |
| **Pydantic 2** + **pydantic-settings** | Validação de dados (schemas) e configuração (`.env`) |
| **python-multipart** | Upload de arquivos (áudio via form-data) |
| **OpenAI Whisper** (modelo `base`) | Transcrição de áudio — roda **localmente** |
| **Google Generative AI / Gemini** (`gemini-2.5-flash`) | Geração do laudo clínico |
| **ffmpeg** (binário de sistema) | Pré-requisito do Whisper para ler o áudio — instalado **fora** do `pip` |

> ✅ As dependências de IA (`openai-whisper`, `google-generativeai`) **estão no `requirements.txt`**. O **`ffmpeg`** é um pré-requisito de **sistema** (não vem pelo `pip`): instruções de instalação por SO em [`backend/README.md`](../backend/README.md).

## Frontend

| Tecnologia | Papel |
|------------|-------|
| **Angular 21** | Framework SPA (Standalone Components, Signals) |
| **TypeScript** (modo estrito) | Linguagem |
| **RxJS** | Programação reativa (Observables, `switchMap`, `forkJoin`) |
| **Angular Router** | Roteamento entre telas |
| **HttpClient** | Comunicação HTTP com o backend |
| **Reactive Forms** | Formulários com validação |
| **ngx-mask** | Máscaras de input (ex.: telefone) |
| **Web APIs nativas** | `MediaRecorder`, `getUserMedia`, `AudioContext`/`AnalyserNode`, `Canvas` |
| **SCSS** | Estilos |
| **Vitest** + **jsdom** | Testes |
| **@angular/build** (esbuild/Vite) | Build e serve |

## Integração

- Comunicação **Frontend ↔ Backend** via **HTTP/REST** (JSON + upload multipart).
- URL base configurada em `frontend/src/environments/environment.ts` (`apiUrl: http://localhost:8000`).
- O backend serve os áudios gravados como estáticos na rota `/audios`.
