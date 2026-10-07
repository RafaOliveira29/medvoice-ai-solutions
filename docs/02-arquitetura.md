# 02 — Arquitetura

**Última atualização:** 2026-10-07

---

## Os três blocos

| Bloco | Tecnologia | Responsabilidade |
|-------|-----------|------------------|
| **Frontend** | Angular 21 (SPA) | Interface: telas de pacientes e consultas, gravação de áudio no navegador |
| **Backend** | FastAPI (Python) | API REST: regras de negócio, persistência e orquestração da IA |
| **IA** | Whisper (local) + Google Gemini | Transcrição do áudio e geração do laudo |

O **Frontend** conversa com o **Backend** via **HTTP/REST**. O **Backend** orquestra os **serviços de IA**.

## Diagrama do fluxo principal

```
┌─────────────────── NAVEGADOR (Angular) ───────────────────┐
│ [Lista Pacientes] → [Perfil] → [Iniciar] → [Gravar Áudio]  │
│                                   MediaRecorder → Blob áudio │
└───────────────────────────────────────────┬───────────────┘
                                             │ HTTP/REST + upload
┌─────────────────── BACKEND (FastAPI) ──────▼───────────────┐
│   Router  →  Service  →  Repository  →  Banco (PostgreSQL)  │
│  (recepção) (regras)   (acesso dados)                       │
│                                                             │
│   Recebe áudio → salva + status="processando"               │
│   → DISPARA em 2º plano (BackgroundTask):                   │
│        ┌──────────────┐      ┌──────────────────┐           │
│        │ 1. Whisper   │ ───► │ 2. Gemini (LLM)  │           │
│        │ áudio→texto  │texto │ texto→laudo MD   │           │
│        └──────────────┘      └──────────────────┘           │
│   → salva transcrição + laudo + status="finalizada"         │
└───────────────────────────────────────────┬───────────────┘
                                             │
        Frontend faz POLLING a cada 2s: "já terminou?"
                                             │
              status=="finalizada" → mostra o LAUDO (editável)
```

## Conceito-chave: processamento assíncrono

A IA pode demorar (transcrever áudio + gerar laudo leva de segundos a minutos). Por isso o backend **não faz o usuário esperar**:

1. Ao receber o áudio, responde **imediatamente** com `status="processando"`.
2. Faz o trabalho pesado em **segundo plano** (`BackgroundTask` do FastAPI).
3. O frontend fica **"perguntando" periodicamente** se já terminou — isso se chama **polling** (a cada 2 segundos, em `consultation-processing`, por no máximo cerca de 3 minutos; depois disso a tela avisa que o laudo está demorando e oferece continuar aguardando).
4. Quando o status vira `"finalizada"`, o frontend navega para a tela de laudo.

## Camadas do Backend (visão arquitetural)

```
Requisição HTTP
      │
      ▼
  [Router]      ← porta de entrada, valida o contrato (Pydantic), delega
      │
      ▼
  [Service]     ← regras de negócio, orquestração, decisões (404, etc.)
      │
      ▼
  [Repository]  ← único lugar que fala com o banco (SQLAlchemy)
      │
      ▼
  [Model/ORM]   ← tabelas do banco (PostgreSQL)
```

A regra de ouro: **cada camada só fala com a camada imediatamente abaixo**. Nenhuma query SQL aparece nos routers; nenhuma regra de negócio aparece nos repositórios.

## Comunicação Frontend ↔ Backend

- O frontend nunca usa `HttpClient` diretamente nas telas: passa por uma **camada de serviço** (`PatientService`, `ConsultationService`) que herda de uma `BaseService` comum (centraliza a URL da API).
- A URL base fica em `frontend/src/environments/environment.ts` (`apiUrl`).
- **Sessão:** depois do login, o token fica no `sessionStorage` da aba (fechou a aba, acabou a sessão; cada aba pode ter um perfil diferente). Um **interceptor** HTTP (`interceptors/auth.interceptor.ts`) põe o cabeçalho `Authorization: Bearer <token>` em toda chamada à API, menos no `POST /auth/login`, e nunca o envia para outro endereço. Uma resposta **401** em rota protegida encerra a sessão e leva a pessoa para `/login`, guardando de onde ela veio (`returnUrl`); 403, 409 e falha de conexão voltam para a tela tratar, sem deslogar.
