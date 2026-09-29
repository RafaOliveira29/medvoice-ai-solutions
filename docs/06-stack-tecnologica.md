# 06 — Stack Tecnológica

**Última atualização:** 2026-09-29

---

## Backend

| Tecnologia | Papel |
|------------|-------|
| **Python 3** | Linguagem |
| **FastAPI** (`>=0.100`) | Framework web ASGI (API REST) |
| **Uvicorn** (`>=0.23`) | Servidor ASGI que roda a aplicação |
| **SQLAlchemy 2.0** | ORM (mapeia objetos Python ↔ tabelas) |
| **Alembic** (`>=1.20`) | Migrações versionadas do schema (`backend/alembic/`): o banco evolui só por revisão numerada (`0001_baseline`, …), nunca por `create_all` |
| **PostgreSQL 16** | Banco de dados relacional (roda em container Docker — ver `docker-compose.yml`), publicado em `localhost:5440` para não disputar a 5432 com outro PostgreSQL da máquina |
| **psycopg2** | Driver de conexão Python ↔ PostgreSQL |
| **Pydantic 2** + **pydantic-settings** | Validação de dados (schemas) e configuração (`.env`) |
| **python-multipart** | Upload de arquivos (áudio via form-data) |
| **OpenAI Whisper** (modelo `base`) | Transcrição de áudio — roda **localmente** |
| **Google Generative AI / Gemini** (`gemini-2.5-flash`) | Geração do laudo clínico |
| **ffmpeg** (binário de sistema) | Pré-requisito do Whisper para ler o áudio — instalado **fora** do `pip` |

> ✅ As dependências de IA (`openai-whisper`, `google-generativeai`) **estão no `requirements.txt`**. O **`ffmpeg`** é um pré-requisito de **sistema** (não vem pelo `pip`): instruções de instalação por SO em [`backend/README.md`](../backend/README.md).

### Configuração (`backend/.env`)

O `config.py` (pydantic-settings) lê o `backend/.env` pelo **caminho absoluto**, então servidor, scripts e migrações acham a configuração a partir de qualquer pasta. Sem uma chave obrigatória o backend **não sobe**: o import falha com o erro do Pydantic apontando a chave ausente — não existe mais banco SQLite "de reserva". O modelo sem segredos é o `backend/.env.example`.

| Chave | Obrigatória | Padrão | Para quê |
|-------|-------------|--------|----------|
| `DATABASE_URL` | ✅ | — | Conexão com o PostgreSQL |
| `JWT_SECRET` | ✅ (mín. 32 caracteres) | — | Assinatura dos tokens de sessão |
| `CORS_ORIGINS` | ✅ | — | Origens de navegador aceitas, em lista JSON (ex.: `["http://localhost:4200"]`) |
| `GEMINI_API_KEY` | — | vazio | Chave do Google Gemini (sem ela o laudo não é gerado) |
| `FRONTEND_URL` | — | `http://localhost:4200` | Endereço do frontend, para links enviados ao usuário |
| `UPLOAD_DIR` | — | `backend/uploads/audios` | Pasta dos áudios das consultas |
| `UPLOAD_DIR_DOCUMENTOS` | — | `backend/uploads/documentos` | Pasta dos documentos importados |
| `MAX_UPLOAD_BYTES` | — | `26214400` (25 MB) | Tamanho máximo de upload |
| `TIMEZONE` | — | `America/Sao_Paulo` | Fuso horário de referência |

Chave vazia no `.env` conta como ausente: a obrigatória falha, a opcional usa o padrão. `JWT_SECRET`, `FRONTEND_URL`, `UPLOAD_DIR`, `UPLOAD_DIR_DOCUMENTOS`, `MAX_UPLOAD_BYTES` e `TIMEZONE` já são lidas e validadas, mas só passam a ser consumidas pelo código nas próximas entregas da parte 2 (autenticação, agenda e endurecimento do upload).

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
- **CORS restrito:** o backend só atende chamadas de navegador vindas das origens em `CORS_ORIGINS` (localmente, `http://localhost:4200`), com métodos (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`) e cabeçalhos (`Authorization`, `Content-Type`) em lista explícita e sem credenciais de cookie (`allow_credentials` desligado). Uma origem fora da lista recebe `400 Disallowed CORS origin` no preflight.
- O backend serve os áudios gravados como estáticos na rota `/audios`.
