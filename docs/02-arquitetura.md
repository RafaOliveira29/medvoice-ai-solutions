# 02 — Arquitetura

**Última atualização:** 2026-11-26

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
3. O frontend fica **"perguntando" periodicamente** se já terminou — isso se chama **polling** (a cada 2 segundos, na própria tela do laudo, pelo `andamento-do-laudo`, por no máximo cerca de 3 minutos; depois disso a tela avisa que o laudo está demorando e oferece continuar aguardando).
4. Quando o status vira `"finalizada"`, o laudo aparece ali mesmo, sem recarregar nem navegar.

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

- O frontend nunca usa `HttpClient` diretamente nas telas: passa por uma **camada de serviço** (`PatientService`, `ConsultationService`, `PrescriptionService`, `AuthService`, `OnboardingService`, `AccessLinkService`, `MeService`, `AppointmentService` e `DoctorService`) que herda de uma `BaseService` comum (centraliza a URL da API).
- A URL base fica em `frontend/src/environments/environment.ts` (`apiUrl`) no desenvolvimento; no build de produção, vem da configuração do build (`environment.prod.ts`), sem editar código — ver [06-stack-tecnologica.md](06-stack-tecnologica.md).
- **Sessão:** depois do login, o token fica no `sessionStorage` da aba (fechou a aba, acabou a sessão; cada aba pode ter um perfil diferente). Um **interceptor** HTTP (`interceptors/auth.interceptor.ts`) põe o cabeçalho `Authorization: Bearer <token>` em toda chamada à API, menos nas rotas públicas — o `POST /auth/login` e as duas que abrem o link de primeiro acesso do paciente, `GET /auth/primeiro-acesso/{token}` (confere o link sem gastá-lo) e `POST /auth/patient-access` (troca o link pelo token de onboarding) —, e nunca o envia para outro endereço. As duas chamadas seguintes do primeiro acesso, completar o cadastro e criar a senha, levam o **token de onboarding** no lugar do da sessão, declarado na própria chamada; um 401 nelas é do link, não da sessão, e volta para a tela tratar. Uma resposta **401** em rota protegida encerra a sessão e leva a pessoa para `/login`, guardando de onde ela veio (`returnUrl`); 403, 409 e falha de conexão voltam para a tela tratar, sem deslogar.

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
- **2. Papel:** cada rota declara os papéis que passam (`require_medico`, `require_staff`, `require_cadastro`, `require_admin`…), listados um a um: um papel novo, como o administrador, não ganha acesso a nada sozinho, e os routers de domínio já nascem exigindo sessão: uma rota nova esquecida fica **fechada**, e um teste de varredura falha se alguma escapar.
- **3. Registro:** a política (`services/policies.py`) decide **qual** registro a pessoa abre — e **altera** — dentro da ala dela: o paciente só o próprio prontuário; o médico lê o de qualquer um, mas só altera o que ele mesmo criou. O que não é da pessoa devolve 404 (e não 403), a mesma resposta de um registro que não existe. Ver [Quem vê e quem altera o prontuário](#quem-vê-e-quem-altera-o-prontuário).
- **No navegador**, os mesmos papéis escolhem as telas (guards de rota) e o menu lateral, mas isso é só conforto: quem garante o acesso é o backend.

### Quem acessa cada recurso

| Recurso | Médico | Recepcionista | Paciente | Administrador |
|---------|:------:|:-------------:|:--------:|:-------------:|
| Cadastro de pacientes (criar, listar, buscar, editar) | ✅ | ✅ | — | ✅ |
| Dados cadastrais de um paciente, pelo id | ✅ | ✅ | **403** (o próprio, só pelo portal¹) | ✅ |
| Liberar o acesso do paciente ao portal (link de primeiro acesso por e-mail) | ✅ | ✅ | — | **403** |
| Primeiro acesso: abrir o link, completar o cadastro e criar a senha | — | — | quem tem o link³ | — |
| Recuperar a senha: pedir o link por e-mail e redefinir | ✅ | ✅ | ✅ (rota pública: a resposta é a mesma para todo e-mail) | ✅ |
| Histórico clínico pelo id (consultas, laudos, receitas, pedidos e resultados de exame do paciente) | ✅ | **403** | **403** (os laudos liberados, os pedidos e os resultados de exame, só pelo portal¹) | **403** |
| Portal do paciente (`/me`): o próprio cadastro, os laudos que o médico liberou, os pedidos de exame e os resultados de exame (enviar e baixar) | — | — | ✅ só o próprio¹ | **403** |
| Consulta: ler o laudo e a transcrição | ✅ de qualquer médico | — | — | **403** |
| Consulta: gravar, enviar o áudio, editar o laudo, excluir | ✅ só as suas² | — | — | **403** |
| Laudo de outra clínica: importar por PDF (somente leitura e fora do portal do paciente) | ✅ | **403** | **403** | **403** |
| Laudo de outra clínica: baixar o PDF | ✅ de qualquer médico | **403** | **403** | **403** |
| Receitas: ler | ✅ de qualquer médico | — | — | **403** |
| Receitas: criar, editar, excluir | ✅ só as suas² | — | — | **403** |
| Pedidos de exame: ler | ✅ de qualquer médico | — | ✅ os próprios, pelo portal¹ | **403** |
| Pedidos de exame: criar, editar, excluir | ✅ só os seus² | — | — | **403** |
| Resultado de exame em PDF: anexar, ler, baixar, buscar no texto | ✅ anexa e baixa em qualquer ficha; busca nos pacientes que atende | — | ✅ envia e baixa os próprios, pelo portal¹ | **403** |
| Resultado de exame em PDF: excluir | ✅ os que enviou e qualquer um enviado pelo paciente² | — | ✅ tudo o que ele enviou, avulso ou ligado a um exame, pelo portal¹ (o anexado pela clínica, **409**) | **403** |
| Áudio da consulta | ✅ de qualquer médico | — | — | **403** |
| Busca de laudos por palavra-chave | ✅ nos próprios laudos | **403** | **403** | **403** |
| Excluir paciente (só o cadastro sem histórico clínico: com consulta, receita, pedido ou resultado de exame, **409**) | ✅ | **403** | — | ✅ |
| Agenda: ler os agendamentos | ✅ só a própria | ✅ de qualquer médico | ✅ só a própria, pelo portal¹ | **403** |
| Agenda: agendar | — | ✅ | ✅ para si, pelo portal¹ | **403** |
| Agenda: listar os médicos e os horários livres | ✅ | ✅ | ✅ | **403** |
| Contas da equipe: listar, criar, editar, inativar e ativar, excluir, gerar o link de senha⁴ | — | — | — | ✅ só ele |
| Painel com os números do sistema⁴ | — | — | — | ✅ só ele |

- ¹ A conta do paciente é ligada a uma ficha (`patients.user_id`). Ele lê o que é dele **só pelo portal** (`/me`), que acha a ficha pela sessão — nenhuma lista do portal recebe id, então não há id para trocar e ler o de outra pessoa (só três rotas têm id: cancelar o próprio agendamento e baixar e excluir o próprio resultado de exame, todas conferidas contra a ficha da sessão: de outro paciente, **404**); conta de paciente sem ficha recebe **403**, nunca uma lista vazia. O portal mostra o cadastro (o paciente altera telefone, idade, gênero e observações, nunca o nome nem o e-mail, que é o login) só os laudos que o médico **liberou** — sem a transcrição e sem o áudio, que são a conversa literal da sala — e os pedidos de exame, que aparecem assim que o médico os cria, porque o paciente precisa deles para marcar o exame. Feito o exame, o paciente envia o PDF do resultado pelo portal, e ele aparece na hora para os médicos, com o selo "enviado pelo paciente". A receita continua fora do portal. A conta do paciente nasce quando a equipe gera o link de primeiro acesso, e nunca é ligada a um e-mail que já pertence a outra conta.
- ² Toda consulta, receita e pedido de exame registra o médico que o criou (`medico_id`), tirado da **sessão**, nunca do corpo da requisição — e só ele o altera. O resultado de exame registra quem o enviou (`enviado_por_user_id`): o anexado por um médico só ele exclui, e o enviado pelo paciente, que pode chegar errado, qualquer médico exclui; a resposta da equipe traz `enviado_por_mim` e `enviado_pelo_paciente` para a tela decidir o botão.
- ³ O link abre uma **sessão de primeiro acesso** de 30 minutos, que só completa o cadastro do próprio paciente e cria a senha: qualquer outra rota recusa essa sessão com 403, e um link substituído pela recepção derruba a sessão aberta por ele. Criada a senha, o link queima e o paciente passa a entrar pelo login.
- ⁴ O **administrador** cuida das contas e do cadastro, nunca do prontuário: ele cria as contas de médico e de recepção (sem senha; a pessoa cria a dela pelo link do e-mail), edita, inativa e ativa qualquer conta que não seja de administrador (inclusive a do paciente), exclui só a conta de equipe sem nenhum registro (com o e-mail da conta digitado como confirmação; com registro, **409**, e a saída é inativar) e vê um painel **só com contagens** — nenhum nome, e-mail ou texto clínico. Nenhuma ação alcança uma conta de administrador, nem a própria (**409**). Em toda rota clínica, da agenda, do portal e das buscas, ele recebe **403**. A recepcionista continua sem excluir ficha.
- A tabela rota a rota (com os códigos de resposta) e a de telas e menu do frontend estão no [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md); os padrões por trás, no [05-padroes-de-projeto.md](05-padroes-de-projeto.md).
- **A exceção nomeada:** o processamento da IA roda em segundo plano, fora de qualquer requisição — portanto **sem usuário**. A autorização é conferida uma vez, na rota que o dispara (`POST /consultations/{id}/audio`, só o médico dono da consulta); a tarefa recebe só o id da consulta e grava só o que a IA produz (status, transcrição e laudo), por um caminho próprio, fora das checagens de dono. Detalhe no [05-padroes-de-projeto.md](05-padroes-de-projeto.md).

### Quem muda o status do agendamento

| De → para | Médico | Recepcionista | Paciente | Condição |
|-----------|:------:|:-------------:|:--------:|----------|
| `agendado` → `confirmado` | — | ✅ | — | é o check-in na recepção |
| `agendado` → `cancelado` | — | ✅ | ✅ o próprio | o paciente, só antes do início |
| `confirmado` → `cancelado` | — | ✅ | — | — |
| `agendado` → `faltou` | — | ✅ | — | só depois do fim do horário |
| `agendado` → `realizado` | ✅ só pela consulta | — | — | médico dono do agendamento |
| `confirmado` → `realizado` | ✅ só pela consulta | — | — | médico dono do agendamento |

- **A matriz é o código:** cada linha é uma entrada de `QUEM_PODE` (`backend/app/models/enums.py`), e a `TRANSICOES_VALIDAS` é derivada dela. Par fora da tabela, como `confirmado` → `faltou` (quem fez o check-in está na clínica), responde **409**; par da tabela pedido por outro perfil, **403**. `realizado`, `cancelado` e `faltou` são terminais.
- **`realizado` só pela consulta:** nenhum clique marca o atendimento. Ele nasce no `POST /consultations/` com o `appointment_id`, junto com a consulta e o vínculo, numa transação só. Pela rota de status, que é da recepção e do paciente, `realizado` responde **409** "O atendimento é registrado pela gravação da consulta."
- O ciclo em diagrama está no [08-modelo-fisico-bd.md](08-modelo-fisico-bd.md), e a tabela-verdade e as guardas, no [05-padroes-de-projeto.md](05-padroes-de-projeto.md).

### Quem vê e quem altera o prontuário

Decisão de produto: **o prontuário é da clínica, e a autoria é de quem atendeu.**

| Perfil | Lê | Altera |
|--------|----|--------|
| **Médico** | o cadastro e o histórico clínico (consultas, laudos, receitas, pedidos e resultados de exame, áudio) de **qualquer** paciente, inclusive o que outro médico registrou | só as consultas, as receitas, os pedidos e os resultados de exame que **ele** criou ou enviou (editar o laudo, excluir, enviar o áudio, editar ou excluir a receita e o pedido, excluir o resultado); anexa resultado em qualquer ficha |
| **Recepcionista** | o cadastro de qualquer paciente — **nunca** o conteúdo clínico (403) | o cadastro (cadastrar e editar) |
| **Paciente** | pelo portal, o próprio cadastro, os laudos que o médico liberou (sem transcrição nem áudio), os pedidos e os resultados de exame | telefone, idade, gênero e observações do próprio cadastro; envia o PDF do resultado de exame e exclui o que enviou sem ligar a um exame |
| **Administrador** | o cadastro de qualquer paciente e as contas — **nunca** o conteúdo clínico, a agenda nem o portal (403) | o cadastro (cadastrar, editar e excluir a ficha sem histórico) e as contas da equipe |

- **Por que todo médico lê tudo:** se cada médico visse só o que é seu, o paciente atendido por outro médico da clínica — e o recém-cadastrado pela recepção, que ainda não tem consulta — ficaria invisível para quem o atende hoje, e a importação de laudos externos perderia o sentido. A **autoria** (`medico_id`, gravado da sessão de quem criou o registro) é o que restringe: a escrita, as listagens gerais (`GET /consultations/` e `/prescriptions/` trazem só os registros do médico logado) e o escopo da busca por palavra-chave: `GET /consultations/busca` só procura nos laudos do médico logado, embora outro médico continue podendo abrir o mesmo laudo pelo prontuário; `GET /exam-results/busca` procura no texto dos resultados de exame dos pacientes que ele atende (com consulta ou pedido dele).
- **"Não é seu" é igual a "não existe":** o médico que tenta alterar o registro de outro médico, e o paciente que tenta abrir o prontuário de outro, recebem **404** — a mesma resposta de um id que não existe. Um 403 confirmaria que o registro está lá.
- **Onde a regra mora:** o **papel** é conferido na rota (`require_medico`, `require_staff`, `require_cadastro`…); o **dono**, nos services, por políticas puras (`backend/app/services/policies.py`) chamadas dentro dos guards que carregam cada registro. O processamento da IA, que roda em segundo plano e sem usuário, grava por um caminho próprio, fora dessas checagens — ver [05-padroes-de-projeto.md](05-padroes-de-projeto.md).
