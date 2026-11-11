# 03 — Estrutura de Pastas

**Última atualização:** 2026-11-11

---

## Raiz do projeto

```
<raiz-do-projeto>/
├── backend/                 ← API FastAPI (Python)
├── frontend/                ← Aplicação Angular
├── docs/                    ← esta documentação (viva)
├── docker-compose.yml       ← sobe o PostgreSQL em container (banco de dados), só em 127.0.0.1
└── .env.example             ← modelo do .env da raiz (POSTGRES_PASSWORD, vazio); o .env real é ignorado pelo git
```

---

## Backend (`backend/app/`) — Arquitetura em Camadas

Analogia: uma **fábrica com setores especializados**. Cada pasta tem uma única responsabilidade e o trabalho passa de um setor para o outro de forma ordenada.

| Pasta / Arquivo | Camada | Papel (analogia) |
|-----------------|--------|------------------|
| `main.py` | Bootstrap | O "interruptor geral": liga o app, configura CORS, registra rotas |
| `config.py` | Configuração | O "painel de controle": lê variáveis de ambiente do `.env` (Pydantic Settings) |
| `database.py` | Infraestrutura | A "tubulação" até o banco: cria engine, sessão e a `Base` do ORM |
| `exceptions.py` | Erros de domínio | As "placas de aviso": exceções sem FastAPI (dado insuficiente, não encontrado, sem acesso, regra de negócio, sessão inválida, conta travada) que o `main.py` traduz em 400, 404, 403, 409, 401 e 429 |
| `dependencies/` | Injeção de dependências | O "porteiro": `auth.py` confere o token de cada requisição (`get_current_user`; a sessão de primeiro acesso, `get_onboarding_session`) e o papel de quem chama (`require_role` e os aliases `require_medico`, `require_staff`…); `paginacao.py` lê e valida o `limit` e o `offset` das listagens; `cache.py` (`sem_cache`) marca com `no-store` as respostas que podem carregar token |
| `routers/` | Apresentação (API) | A "recepção": recebe os pedidos HTTP e os encaminha. O `auth.py` cuida da sessão (`/auth/login`, `/auth/me`) e do primeiro acesso do paciente (espiar o link, a sessão de primeiro acesso, completar o cadastro e criar a senha), além da recuperação de senha; o `patient.py` também abriga as rotas aninhadas no paciente (histórico e o link de acesso, `/patients/{id}/access-link`); o `exam_request.py` é o pedido de exame (`/exam-requests`), com a lista do paciente em `/patients/{id}/exam-requests`; o `me.py` é o portal do paciente (`/me`), sem id na URL e só para o paciente; o `doctor.py` é o que quem agenda vê dos médicos (`/doctors`), para os três perfis |
| `services/` | Regras de Negócio | O "gerente": decide o que fazer, valida, orquestra. O `auth.py` valida a sessão, relendo a conta no banco a cada requisição; o `auth_token.py` gera, confere e consome o link descartável (primeiro acesso e redefinição de senha); o `access.py` libera o acesso do paciente — acha ou cria a conta dele, gera o link de primeiro acesso e envia o e-mail; o `onboarding.py` conduz o paciente que abriu o link até a senha; o `password_reset.py` cuida do "esqueci a senha" e da redefinição; o `exam_request.py` cria e edita o pedido de exame, mantendo o `id` de cada exame entre as edições; o `me.py` monta o portal do paciente a partir da sessão; o `policies.py` guarda as regras de quem pode abrir cada registro (sem FastAPI); o `scheduling.py` é o motor de disponibilidade da agenda, uma função pura que gera os horários livres de um médico num dia (sem FastAPI, sem banco e sem configuração) |
| `repositories/` | Acesso a Dados | O "almoxarife": só busca e guarda coisas no banco (o `user.py` acha a conta pelo e-mail sem diferenciar maiúsculas e trava a linha da conta enquanto um link novo é gerado; o `auth_token.py` acha o link pendente pelo hash e trava a linha dele no consumo; o `exam_request.py` lista os pedidos do paciente com os exames e o médico já carregados) |
| `models/` | Domínio / ORM | A "planta da tabela": define Usuário (a conta de acesso dos três perfis), Paciente, Consulta, Receita (com os itens: medicamento e posologia), Pedido de exame (`exam_request.py`, com os exames do pedido) e o link descartável (`auth_token.py`, só com o hash do token) no banco (SQLAlchemy), incluindo a tabela de junção `consultation_prescriptions` (N:N laudo↔receita). O `enums.py` é o "cardápio" de valores permitidos (papel, especialidade, status, origem, tipo e escopo de token) |
| `schemas/` | DTO / Validação | O "formulário padrão": define o que entra e sai da API (Pydantic). O `auth.py` traz o `CurrentUser` (o usuário da sessão, sem o hash da senha) e o tipo `Senha` (no máximo 72 bytes); o `access.py`, a resposta da geração do link de acesso (e-mail mascarado, validade, link e resultado do envio); o `onboarding.py`, as entradas e saídas do primeiro acesso; o `me.py`, as do portal (sem transcrição nem áudio); o `doctor.py`, a versão pública do médico (só id, nome e especialidade) |
| `services/transcription/` | Serviço de IA | Converte áudio em texto (Whisper) |
| `services/report/` | Serviço de IA | Converte texto em laudo (Google Gemini) |
| `services/email/` | Serviço de e-mail | O "carteiro": envia o e-mail imprimindo-o no terminal (`console`, o padrão, sem rede) ou por SMTP real (`smtp`), conforme `EMAIL_PROVIDER` |
| `utils/` | Utilitários | Ferramentas transversais: salvar arquivo de upload (`file_handler.py`), o "relógio" único do sistema (`datetime.py`: `agora()` em UTC com fuso e `combinar()` de data + hora no fuso local) e a base criptográfica (`security.py`: hash e verificação de senha com bcrypt, criação e leitura do token de sessão JWT, token descartável e seu hash sha256) e a máscara de e-mail (`mascara.py`: `m***@exemplo.com`, para log e resposta) e a do log de acessos (`logs.py`: troca por `***` o token das URLs de link e o termo da busca) e a limpeza do trecho da busca (`trecho.py`: tira HTML e markdown, mantendo os marcadores `[[ ]]`) e a separação da última palavra do termo da busca, que vale como começo de palavra (`busca.py`) |
| `uploads/audios/` | Armazenamento | Onde os áudios das consultas são gravados em disco (a pasta vem de `UPLOAD_DIR`), com nome aleatório. Não é servida diretamente: cada gravação só sai pela rota `GET /consultations/{id}/audio`, com sessão e regra de prontuário |

Fora de `app/`, na própria pasta `backend/`:

| Pasta / Arquivo | Camada | Papel (analogia) |
|-----------------|--------|------------------|
| `alembic/` + `alembic.ini` | Migrações | O "livro de obras" do banco: cada arquivo em `alembic/versions/` é uma revisão numerada do schema (a `0001_baseline` reproduz o banco da parte 1), aplicada com `alembic upgrade head` |
| `scripts/` | Linha de comando | As "chaves de abertura": `criar_usuario.py` cria as duas médicas e a recepcionista da demonstração, pedindo a senha sem mostrá-la (`getpass`) e sem duplicar quem já existe; `seed_demo.py` carrega os dados da demonstração (janelas, fichas fictícias, agendamentos nos cinco estados e laudos), sem criar conta, e rodá-lo de novo não duplica: reseta o ensaio; `enviar_email_teste.py` manda um e-mail de teste com a configuração do `.env`, sem mostrar login nem chave SMTP |
| `tests/` + `pytest.ini` | Testes | O "ensaio geral": `pytest -q` roda a suíte contra um banco `medvoice_test` próprio, recriado a cada execução (`tests/conftest.py`) |

**Por que separar em camadas?** Para que cada pedaço seja **simples, testável e substituível**. Foi exatamente assim que a troca de **SQLite por PostgreSQL** foi feita: mexendo só na configuração da camada de dados (`DATABASE_URL` + driver), sem tocar em models, repositories ou services.

---

## Frontend (`frontend/src/app/`) — Angular Standalone

| Pasta / Arquivo | Papel |
|-----------------|-------|
| `main.ts` | Ponto de entrada: "liga" a aplicação Angular |
| `../public/fonts/atkinson-hyperlegible-next/` | A fonte da interface, guardada no projeto (normal e itálico, latin e latin-ext, em `woff2`), com a licença `OFL.txt` ao lado: a demonstração roda sem internet |
| `styles.scss` | Estilos globais, de mais de uma tela: os **tokens do design system** (variáveis CSS `--mv-*` de cor, tipografia, espaçamento, raio, sombra e foco, em `:root`), a fonte local, o spinner dos botões, a página de status (`.status-page`/`.status-card`, do 404, do sem-acesso e do portal do paciente), o modal (`.modal-*`) e as abas (`.mv-abas`/`.mv-aba`, do perfil do paciente e da busca) |
| `app.config.ts` | Configuração global (rotas, HttpClient com o interceptor de sessão, máscaras de input) e a revalidação da sessão ao abrir o app |
| `app.routes.ts` | Tabela de rotas: mapeia URLs para telas e diz quem entra em cada uma (o guard de cada rota). A raiz leva cada perfil à sua tela inicial, e uma URL que não existe cai na página 404. As telas novas (login, sem-acesso, 404, primeiro acesso do paciente, portal do paciente, meus exames e meus dados), o perfil do paciente e o receituário são carregados sob demanda (`loadComponent`) |
| `app.ts` / `app.html` | Componente raiz (shell do app): hospeda a **sidebar** — só com sessão (`@if (auth.logado())`) —, a barra do topo e o fundo escurecido da gaveta do celular (abaixo de 768 px), e o `<router-outlet>` (onde as telas aparecem) |
| `models/` | Interfaces TypeScript (`Patient`, `Consultation`, `Prescription`, `UsuarioSessao`) — os contratos de dados. O `enums.ts` espelha o vocabulário do `backend/app/models/enums.py` (papel, especialidade, status da consulta e status e origem do agendamento), e o `consultation.model.ts` guarda o rótulo em português de cada status (`ROTULO_STATUS_CONSULTA`). O `onboarding.model.ts` traz os contratos do primeiro acesso do paciente (`PrimeiroAcesso`, `OnboardingResponse` e `CadastroDoPaciente`, recortado do `Patient` para usar os mesmos nomes de campo). O `access-link.model.ts` traz o `LinkDeAcesso` (e-mail mascarado, validade, link e resultado do envio), e o `me.model.ts`, o `MeuCadastro`, a `MinhaConsulta`, o `MeuPedidoDeExame` e o `MeuResultadoDeExame` do portal do paciente (sem `paciente_id` nem nome de quem enviou). O `appointment.model.ts` traz o agendamento (`Appointment`, com os nomes de campo do banco) e os rótulos do status e da origem; o `doctor.model.ts`, o `Medico`, o `HorarioLivre` e o rótulo de cada especialidade (`ROTULO_ESPECIALIDADE`). O `exam.model.ts` traz o pedido de exame (`ExamRequest`, com os exames e o nome e o CRM do médico), o resultado em PDF da equipe (`ExamResult`, com o `enviado_por_mim` que decide o **Excluir**) e o envio de um resultado (`EnvioDeResultado`) |
| `services/` | Camada de serviço: toda a comunicação HTTP com o backend + gravação de áudio. O `auth.service.ts` guarda a sessão (token e usuário) e faz o login; o `onboarding.service.ts` faz as quatro chamadas do link de primeiro acesso (conferir o link, trocá-lo pelo token de onboarding, completar o cadastro e criar a senha, que já abre a sessão); o `access-link.service.ts` gera o link de primeiro acesso de um paciente; o `me.service.ts` lê e atualiza o cadastro do próprio paciente, lista as consultas liberadas, os pedidos de exame e os resultados dele, envia o PDF de um resultado (multipart) e o baixa como `Blob`, sempre pelas rotas `/me`; o `appointment.service.ts` lê a agenda de uma semana, agenda e muda o status de um agendamento — pelas rotas `/me/appointments` quando quem pede é o paciente, e `/appointments` para a equipe —, e o `doctor.service.ts` lista os médicos e os horários livres de um médico num dia. O `exam-request.service.ts` lista, lê, cria, edita e exclui os pedidos de exame; o `exam-result.service.ts` lista, anexa (multipart), baixa (como `Blob`) e exclui os resultados em PDF; e o `abrir-pdf.service.ts` abre o PDF baixado numa aba nova, servindo à equipe e ao portal |
| `utils/` | Funções puras sem Angular: `data-local.ts` monta e compara os dias da agenda (`AAAA-MM-DD`) pelo relógio local, nunca pelo UTC; `atendimento.ts` valida o `appointment_id` e o `origem` que chegam pela URL; `arquivo-pdf.ts` confere o PDF escolhido antes do envio (tipo ou extensão e até 10 MB), monta o multipart do resultado e traduz o 400 e o 413 do servidor e a falha ao abrir o PDF; `abas.ts` dá a aba de destino das setas, Home e End, a mesma navegação por teclado no perfil e na busca |
| `interceptors/` | O "carimbo" de cada chamada: `auth.interceptor.ts` põe o token Bearer nas chamadas à API e trata o 401 (sessão vencida) num lugar só; `contexto-http.ts` guarda as exceções que uma chamada declara: `REDIRECIONAR_EM_401`, com a função `semRedirecionarEm401()`, que desliga esse redirecionamento, e `TOKEN_DE_ONBOARDING`, com a função `comTokenDeOnboarding()`, que troca o token da sessão pelo do primeiro acesso |
| `guards/` | Os "porteiros" das rotas: `auth.guard.ts` (`authGuard` exige sessão, `papelGuard` exige um papel, `publicOnlyGuard` deixa entrar só quem não está logado) e `perfil-paciente.guard.ts` (o perfil do paciente é do médico; a recepcionista que chega nele vai para a edição do cadastro) |
| `pages/` | Telas "inteligentes" (Smart Components) que buscam dados. A `primeiro-acesso` é a tela do link do paciente: os passos são dados (`passos.ts`) e o andamento entre um F5 e outro fica no `sessionStorage` (`andamento.ts`). A `portal` é a tela inicial do paciente (Início): os laudos liberados, separados em seções por `laudo.ts` (só texto). A `meus-exames` é a tela dos pedidos de exame do paciente, com o envio do PDF do resultado e o **Abrir PDF**. A `meus-dados` é a tela dos dados de cadastro do paciente, com o **Editar**; as três dividem o estilo de `portal/_portal-comum.scss`, já nos tokens do design system. A `agenda` é a lista do dia para os três perfis, e o início do médico e da recepcionista; a `agendar` é o agendamento passo a passo, do paciente e da recepcionista |
| `components/` | Componentes reutilizáveis: `consultation-card` (card de consulta, apresentacional), `laudo-externo` (a leitura do laudo importado: procedência e texto corrido, apresentacional), `appointment-card` (cartão de um agendamento, apresentacional: horário, status, origem, quem é o outro lado e as ações que o papel pode fazer naquele status — só avisa, por `output`, quem decide é a tela), `faixa-de-dias` (os sete dias da semana, de segunda a domingo, com a contagem de agendamentos de cada um), `agenda-semana` (a visão Semana da agenda, apresentacional: os sete dias com a contagem e a lista curta de cada um, com o status em texto e ícone; sete colunas na área larga e empilhado abaixo dela; tocar no dia avisa a tela por `output`), `agenda-mes` (a visão Mês da agenda, apresentacional: a grade de segunda a domingo com a contagem por status de cada dia, e no celular a lista só dos dias com agendamento; tocar no dia avisa a tela por `output`), o partial `_status-agendamento.scss` (as cores de cada status, nos tokens do design system, usadas pela Semana e pelo Mês), `slot-picker` (os horários livres de um dia em botões, para escolher um), `marca` (o símbolo das barras de som e o nome "MedVoice" em texto, na fonte da interface; variante clara para fundo escuro; usada no menu, no topo do celular, no login e no primeiro acesso, no lugar da antiga imagem `logo.svg`), `sidebar` (navegação lateral global, recolhível no computador e gaveta abaixo de 768 px: a marca, o menu do perfil logado — definido em `menu-por-papel.ts` —, nome e perfil de quem entrou e o botão "Sair"), `login-form` (o formulário de entrada, usado na tela `/login` e dentro da gravação quando a sessão expira) e `session-expired` (o aviso "Sua sessão expirou" com o `login-form` dentro, usado no laudo, na receita e na importação de laudo para entrar de novo sem perder o texto) e `access-link-modal` (o modal do "Gerar acesso": o link com Copiar, a validade e o resultado do envio por e-mail, usado na edição do cadastro) e `exames-do-paciente` (a aba Exames do perfil: os pedidos com o estado de cada exame e os resultados ligados a ele, os resultados sem pedido, o anexo do PDF, o **Abrir PDF** e o **Excluir** de quem enviou) |
| `environments/` | Configuração de ambiente (URL da API): `environment.ts` no desenvolvimento e `environment.prod.ts` no build de produção, com o endereço definido pelo build (ver [06-stack-tecnologica.md](06-stack-tecnologica.md)) |

### Smart vs Dumb Components

- As **pages** (ex.: `patient-profile`) são "inteligentes": sabem buscar dados nos serviços.
- O **`consultation-card`** é "burro" (apresentacional): só recebe dados prontos via `@Input` e os exibe.
- Analogia: a *page* é o **cozinheiro** (prepara o prato); o *card* é o **prato no balcão** (só apresenta).

### As telas (pages)

| Página | Rota | Função |
|--------|------|--------|
| `login` | `/login` | Entrada no sistema (só para quem não está logado); depois do login, volta para a tela de onde a pessoa veio ou vai para a tela inicial do perfil |
| `access-denied` | `/sem-acesso` | "Seu perfil não tem acesso a esta área", com "Voltar ao início": onde cai quem tenta abrir uma tela de outro perfil |
| `not-found` | qualquer URL que não existe | Página 404 com "Voltar ao início" |
| `patient-list` | `/patients` | Lista e busca de pacientes |
| `patient-form` | `/patients/new` e `/patients/edit/:id` | Cadastro e edição (Reactive Forms) |
| `patient-profile` | `/patients/:id` | Perfil do paciente, em abas: Histórico clínico, Receituário e Exames (`?aba=`) |
| `consultation-start` | `.../consultations/new` | Tela de início da consulta; vinda do **Atender** da agenda, repassa o `appointment_id` à gravação |
| `consultation-recording` | `.../consultations/record` | Gravação de áudio + ondas em tempo real; cria a consulta com o `appointment_id` da URL, quando houver, e, se o agendamento for recusado, guarda o áudio e oferece salvar sem vínculo; se a sessão expirar no envio, pede o login ali mesmo e reenvia o áudio guardado |
| `consultation-import` | `.../consultations/import` | Importação de laudo de outra clínica, em texto colado (Reactive Forms); se a sessão expirar no envio, pede o login ali mesmo e mantém o texto |
| `consultation-processing` | `.../:consultationId/process` | Tela de "processando" com polling; repassa o `?origem=agenda` ao laudo |
| `consultation-report` | `.../:consultationId/report` | Visualização e edição do laudo + vínculo de receitas (multiselect); com `?origem=agenda`, volta à agenda em vez do prontuário; o laudo importado abre em texto corrido e somente leitura |
| `prescription-form` | `.../prescriptions/new`, `.../prescriptions/:prescriptionId/edit` e `.../exam-requests/:requestId/edit` | O receituário: no novo, medicamentos e pedido de exame lado a lado; na edição, só a receita ou só o pedido; vínculo de laudos (multiselect) e a folha de impressão. As regras puras (linhas preenchidas, título padrão, consulta do pedido) ficam em `receituario.ts` |
| `consultation-search` | `/buscar-laudos` | Busca por palavra nos laudos do próprio médico ou, na aba **Resultados de exame**, no texto dos PDFs de resultado, no servidor, com o termo destacado no trecho (`utils/trecho.ts`) |
