# 02 — Arquitetura

**Última atualização:** 2026-10-15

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

- O frontend nunca usa `HttpClient` diretamente nas telas: passa por uma **camada de serviço** (`PatientService`, `ConsultationService`, `PrescriptionService` e `AuthService`) que herda de uma `BaseService` comum (centraliza a URL da API).
- A URL base fica em `frontend/src/environments/environment.ts` (`apiUrl`).
- **Sessão:** depois do login, o token fica no `sessionStorage` da aba (fechou a aba, acabou a sessão; cada aba pode ter um perfil diferente). Um **interceptor** HTTP (`interceptors/auth.interceptor.ts`) põe o cabeçalho `Authorization: Bearer <token>` em toda chamada à API, menos no `POST /auth/login`, e nunca o envia para outro endereço. Uma resposta **401** em rota protegida encerra a sessão e leva a pessoa para `/login`, guardando de onde ela veio (`returnUrl`); 403, 409 e falha de conexão voltam para a tela tratar, sem deslogar.

## Autenticação e autorização

O sistema guarda dado de saúde, então ninguém entra sem se identificar, e cada pessoa só alcança o que a sua função exige. Cada requisição passa por **três fechaduras**, nesta ordem — quem é (sessão), em que ala entra (papel) e qual prontuário abre (registro):

```
NAVEGADOR (Angular)                         BACKEND (FastAPI)

login-form ──── POST /auth/login ─────────► AuthService.login
                (e-mail + senha)             • bcrypt confere a senha
                                             • 10 erros seguidos → 429 por 5 min
           ◄─── token JWT (8 h) + usuario ── • JWT HS256 com sub, ver e scope

AuthService guarda o token e o usuario num
signal (e no sessionStorage da aba); guards
de rota e menu leem o papel dali.

interceptor ─── Authorization: Bearer ────► 1. Sessão    get_current_user ............ 401
                                               relê a conta no banco: ativa? versão?
                                            2. Papel     require_role(...) na rota ... 403
                                            3. Registro  política do prontuário .. 404/403
                                            4. Service → Repository → banco
           ◄─── 401 ───────────────────────
limpa a sessão e leva a /login?returnUrl
```

- **1. Sessão:** o token é conferido **a cada requisição**, e a conta é relida no banco: conta desativada, ou com a versão de token trocada por um logout ou troca de senha, cai na hora — sem tabela de sessões. Toda falha devolve o mesmo 401, sem dizer qual checagem falhou.
- **2. Papel:** cada rota declara os papéis que passam (`require_medico`, `require_staff`…), e os routers de domínio já nascem exigindo sessão: uma rota nova esquecida fica **fechada**, e um teste de varredura falha se alguma escapar.
- **3. Registro:** a política (`services/policies.py`) decide **qual** registro a pessoa abre dentro da ala dela — hoje ligada na rota do áudio, onde o paciente só ouve a gravação do próprio prontuário e recebe 404 (e não 403) para a de outro, sem descobrir que ela existe.
- **No navegador**, os mesmos papéis escolhem as telas (guards de rota) e o menu lateral, mas isso é só conforto: quem garante o acesso é o backend.

### Quem acessa cada recurso

| Recurso | Médico | Recepcionista | Paciente |
|---------|:------:|:-------------:|:--------:|
| Cadastro de pacientes (criar, listar, editar) | ✅ | ✅ | — |
| Dados cadastrais de um paciente | ✅ | ✅ | ✅¹ |
| Histórico clínico (consultas, laudos e receitas do paciente) | ✅ | **403** | ✅¹ |
| Consulta: gravar, processar, ler e editar o laudo | ✅² | — | — |
| Receitas: criar, editar, excluir | ✅² | — | — |
| Áudio da consulta | ✅ | — | só o do próprio prontuário |
| Excluir paciente (apaga o prontuário em cascata) | ✅ | — | — |

- ¹ O paciente passa no papel porque vai ler o próprio prontuário pelo portal; o isolamento — cada paciente só o seu — entra junto com as contas de paciente, que ainda não existem.
- ² Toda consulta e toda receita registram o médico que as criou (`medico_id`), tirado da **sessão**, nunca do corpo da requisição. Hoje qualquer médico lê e edita qualquer consulta: o prontuário é da clínica.
- A tabela rota a rota (com os códigos de resposta) e a de telas e menu do frontend estão no [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md); os padrões por trás, no [05-padroes-de-projeto.md](05-padroes-de-projeto.md).
- **A exceção nomeada:** o processamento da IA roda em segundo plano, fora de qualquer requisição — portanto **sem usuário**. A autorização é conferida uma vez, na rota que o dispara (`POST /consultations/{id}/audio`, só médico); a tarefa recebe só o id da consulta e grava só o que a IA produz (status, transcrição e laudo). Detalhe no [05-padroes-de-projeto.md](05-padroes-de-projeto.md).
