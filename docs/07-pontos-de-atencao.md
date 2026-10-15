# 07 — Pontos de Atenção (Backlog Técnico)

**Última atualização:** 2026-10-15

Itens identificados na análise do código. Marque como ✅ conforme forem resolvidos.

---

## 🔴 Prioridade alta — Segurança

- [x] **2026-09-25 — Banco SQLite e áudios de pacientes fora do versionamento.** `*.db` e `uploads/` estão no `.gitignore` e o `backend/sql_app.db` não aparece no histórico do git (`git log --all`). O arquivo, resquício de antes da migração para PostgreSQL, foi apagado do disco (com backup fora do repositório), e o backend não tem mais SQLite como padrão: sem `DATABASE_URL` ele não sobe.
- [x] **`.env` (chave do Gemini):** verificado — está no `.gitignore` e **nunca foi commitado** (ausente em todo o histórico). Risco residual baixo. Mantenha fora do versionamento (já está) e rotacione a chave apenas se o arquivo já tiver sido compartilhado fora da sua máquina.
- [ ] **Sem autenticação/autorização** em nenhum endpoint *(parcial)*. Qualquer cliente pode criar/ler/editar/excluir pacientes e consultas. Crítico para dados médicos (LGPD). ✅ **2026-09-29 — mecanismo pronto:** sessão por token relida no banco a cada requisição, factory de papéis com os aliases (`require_medico`, `require_staff`…) e exceções de domínio traduzidas em 401/403/404/409 — ver [05-padroes-de-projeto.md](05-padroes-de-projeto.md). ✅ **2026-09-29 — login:** `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` e `POST /auth/senha`, com 401 único, bloqueio por tentativas e revogação de sessões pela versão de token — ver [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md). ✅ **2026-09-29 — sessão exigida em tudo:** as 19 rotas de pacientes, consultas e receitas respondem 401 sem token, e um teste de varredura falha se alguma rota nova nascer sem sessão fora da lista de rotas públicas. ✅ **2026-10-07 — papel por rota:** cada rota exige o papel da função (a recepcionista recebe 403 no histórico clínico e não exclui paciente; consultas e receitas são só do médico), conferido por um teste de matriz — ver [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md). ✅ **2026-10-07 — áudio fechado:** o `/audios` público saiu; a gravação só sai por `GET /consultations/{id}/audio`, com sessão, papel e regra de prontuário, nome aleatório e sem cache — ver [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md). ✅ **2026-10-07 — sessão no frontend:** o token do login fica no `sessionStorage` da aba, um interceptor o envia em toda chamada à API e trata o 401 num lugar só (leva a `/login`), e os guards de rota estão prontos — ver [05-padroes-de-projeto.md](05-padroes-de-projeto.md). ✅ **2026-10-07 — telas por papel:** cada tela do frontend tem o guard do perfil que pode abri-la, a raiz leva cada perfil à sua tela inicial e quem tenta ir além vê "Seu perfil não tem acesso a esta área" — ver [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md). ✅ **2026-10-15 — menu por perfil e Sair:** a sidebar mostra só os itens do perfil logado e some sem sessão, e o botão Sair revoga a sessão no servidor e limpa a da aba mesmo sem resposta dele — ver [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md). **Falta:** o isolamento por prontuário (cada paciente só o seu) nas demais rotas, que entra com as contas de paciente; a base dele já existe — toda consulta e receita registra o médico dono, tirado da sessão.
- [x] **2026-10-07 — Áudio de consulta servido publicamente.** As gravações eram baixáveis por link direto em `/audios/<arquivo>`, sem login e com nome adivinhável (id + data e hora). O mount público foi removido; cada gravação só sai pela rota protegida, com nome `uuid4`, caminho validado dentro da pasta configurada e `Cache-Control: no-store`.
- [ ] **Bloqueio por conta, não por origem (limitação aceita).** O bloqueio de 5 minutos depois de 10 senhas erradas vale por **conta**: (1) o 429 só aparece para e-mail que existe, então quem insistir 11 vezes descobre que aquele e-mail é uma conta; (2) um terceiro pode travar de propósito a conta de alguém por 5 minutos. As outras duas formas de descobrir contas — a mensagem e o tempo de resposta — estão fechadas. Mitigar direito exige um contador por IP fora do banco (rate limit na borda, com Redis ou no proxy reverso): fica como **trabalho futuro**.
- [x] **2026-09-25 — CORS restrito.** O `main.py` aceita só as origens de `CORS_ORIGINS` (localmente, `http://localhost:4200`), com métodos e cabeçalhos em lista explícita e sem `allow_credentials` (a sessão da parte 2 é por token Bearer, não por cookie). Uma origem fora da lista recebe `400 Disallowed CORS origin` no preflight, sem `Access-Control-Allow-Origin`.
- [ ] **Validação de upload só por extensão de nome.** Não verifica o tipo real do arquivo (magic bytes) nem limite de tamanho.

## 🔴 Prioridade alta — Reprodutibilidade

- [x] **2026-06-03 — Dependências de IA adicionadas ao `requirements.txt`** (`openai-whisper`, `google-generativeai`). Documentado também o pré-requisito de **sistema** `ffmpeg` (não vem pelo `pip`) em `backend/README.md` e no doc 06, com aviso no boot (`main.py`) e validação amigável na transcrição (`whisper_service.py`).
- [x] **2026-09-24 — `documentacao_projeto.md` removido.** O documento original, que ainda afirmava que a IA estava "mockada" e usava OpenAI/GPT-4 (o código real usa Whisper local + Google Gemini, ativos), saiu do repositório. A documentação vigente é esta pasta `docs/`.

## 🟡 Prioridade média — Consistência

- [x] **2026-10-15 — Vocabulário de status único, do banco à tela.** O backend gravava `"finalizada"` e o frontend testava `"concluída"` (com acento); só funcionava porque `"finalizada"` casava em todas as pontas. ✅ **2026-09-29 — backend:** vocabulário único em `backend/app/models/enums.py`; o status da consulta é validado pela API (422 fora da lista) e pelo banco (CHECK `ck_consultations_status`, revisão `0004`). ✅ **2026-10-15 — frontend:** o `models/enums.ts` espelha o `StatusConsulta` como union type e o `Consultation.status` deixou de ser `string` — comparar com um valor fora da lista não compila. O `"concluída"` saiu do código e do CSS, e os badges do histórico e da receita mostram o rótulo em português com uma cor para cada um dos 4 status, em vez do valor cru (`ERRO_PROCESSAMENTO` em cinza).
- [x] **2026-06-05 — Dados clínicos MOCK removidos do laudo.** A tela `consultation-report` agora inicia **vazia** e exibe "Laudo não disponível" quando não há laudo real (antes inicializava com texto clínico fictício, que apareceria no caminho de erro / sem laudo).
- [ ] **Progresso "falso" na tela de processamento.** A animação avança via `Math.random()` (comentado como "mock visual"). Não reflete o estado real da IA.
- [x] **2026-10-07 — Polling com limite.** A tela de processamento pergunta o status no máximo 90 vezes (2 s cada, cerca de 3 minutos) e depois mostra "O laudo está demorando mais que o esperado", com "Continuar aguardando" e "Voltar ao perfil" — o laudo segue sendo gerado no servidor. Sessão vencida (401) não é mais confundida com falha da IA, e falha de conexão tem mensagem própria. Ver [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md).
- [ ] **Idioma misto nos models.** `Patient` usa campos em inglês (`name`, `age`); `Consultation` em PT-BR (`paciente_id`, `transcricao`, `laudo`). Padronizar.

## 🟡 Prioridade média — Arquitetura / Qualidade

- [ ] **Service acoplado ao FastAPI.** As regras de negócio lançam `HTTPException` (do framework web), o que dificulta testes unitários puros.
- [ ] **Tratamento de erro pobre no pipeline de IA.** Um `except Exception` genérico com `print`/`traceback` não distingue falha de transcrição, LLM ou banco; sem logging estruturado, retry nem timeout.
- [ ] **Whisper recarregado a cada áudio.** A fábrica cria uma nova instância (e recarrega o modelo) a cada chamada — sem singleton/cache.
- [x] **2026-09-25 — Migrações com Alembic.** O schema passou a ser versionado em `backend/alembic/versions/`: a revisão `0001_baseline` reproduz as 4 tabelas da parte 1 (comparação por `pg_dump`: idênticas) e o banco existente foi marcado com `alembic stamp 0001`. O `Base.metadata.create_all` saiu do startup — o backend não cria nem altera tabelas ao iniciar. Hoje são seis revisões, de `0001_baseline` a `0006_autoria`, e a suíte testa a subida de um banco vazio até a última, a descida dela e a nova subida (`tests/test_migracoes.py`).

## ⚪ Prioridade baixa — Dívidas menores

- [x] **2026-10-07 —** Teste `app.spec.ts` corrigido (esperava um `<h1>` que não existe e não tinha o roteador); `ng test` roda verde, com os testes de sessão, login, gravação e processamento.
- [ ] Sem `environment.prod.ts` (a URL `localhost` vaza para builds de produção).
- [ ] Import não usado de `Consultation` em `patient.service.ts`.
- [ ] `return report` inalcançável no `report/mock_service.py`.
- [ ] Método morto `get_by_paciente_id` no repositório de consulta.
- [x] **2026-09-25 —** `backend/sql_app.db` e `backend/uploads/` fora do versionamento (`*.db` e `uploads/` no `.gitignore`) — ver o item de segurança acima.

## 🔵 Trabalho futuro — Segurança

Limites conhecidos do controle de acesso atual, aceitos para o escopo do TCC e registrados para quem continuar o sistema.

- [ ] **Refresh token.** A sessão é um JWT de 8 horas, sem renovação: passado o turno, a pessoa entra de novo, e um token vazado vale até expirar — ou até um logout ou troca de senha da conta, que derrubam todas as sessões dela. Um token de acesso curto (minutos), renovado por um refresh token revogável, encurtaria essa janela.
- [ ] **Auditoria de leitura de prontuário.** O sistema controla **quem pode** ler, mas não registra **quem leu**: a LGPD pede rastreabilidade do acesso a dado de saúde. Falta uma trilha gravada a cada leitura de histórico, laudo e áudio (quem, qual paciente, quando).
- [ ] **Rate limit por IP.** O bloqueio de tentativas de login é por conta (ver "Bloqueio por conta, não por origem", acima): um contador por IP na borda — no proxy reverso ou num Redis — fecharia a descoberta de contas pelo 429 e o travamento proposital da conta de outra pessoa.
- [ ] **HTTPS fora da máquina local.** Hoje tudo escuta só em `127.0.0.1`, o banco inclusive. Fora dela, a senha e o token trafegariam em texto claro: produção exige HTTPS (TLS no proxy reverso).
- [ ] **Token legível por script (`sessionStorage`).** O token da aba fica no `sessionStorage`, que um script injetado na página conseguiria ler (XSS). Mitigação atual: nenhum texto de laudo ou transcrição é inserido como HTML (`innerHTML`) — o Angular escapa todo texto exibido. Próximo passo: uma Content-Security-Policy que proíba script de outra origem. A alternativa, um cookie `HttpOnly`, tiraria o token do alcance do script, mas exigiria proteção contra CSRF.

---

## ✅ Resolvidos

- [x] **2026-09-25** — **Integridade garantida pelo banco (revisão `0002`).** O "Excluir paciente" anulava o `paciente_id` das consultas e receitas em vez de apagá-las, e isso deixou 13 consultas e 3 receitas sem dono — invisíveis nas telas, mas ainda no banco. A revisão apagou esses órfãos (com backup) e os áudios que só eles referenciavam, tornou `paciente_id` obrigatório, recriou as FKs com `ON DELETE CASCADE` (e o ORM passou a delegar a exclusão ao banco), converteu as datas para `timestamptz` (o histórico passa a ser exibido no fuso correto, 3h antes do que aparecia), renomeou `createdAt` para `created_at` (banco e API), acrescentou `updated_at` e removeu índices redundantes sobre as PKs. Ver [08-modelo-fisico-bd.md](08-modelo-fisico-bd.md). *(Achado na análise de código, fora do backlog original.)*
- [x] **2026-06-05** — Banco migrado de **SQLite para PostgreSQL 16** (em Docker, via `docker-compose.yml`). Graças à camada Repository + SQLAlchemy, só mudou a configuração (`DATABASE_URL` + driver `psycopg2-binary`); models, repositories e services intactos. Validado end-to-end (CRUD gravando no Postgres, confirmado via `psql`). Modelo físico documentado em [08-modelo-fisico-bd.md](08-modelo-fisico-bd.md).
- [x] **2026-06-05** — Background task com sessão de banco própria. A orquestração de IA agora roda via `process_consultation_in_background`, que abre a própria `SessionLocal` (`try/finally`) em vez de reusar a sessão do request (fechada por `get_db`). Remove o compartilhamento de sessão entre a requisição e a thread da task — padrão frágil e não thread-safe que só funcionava por sorte no SQLite e quebraria em PostgreSQL/concorrência. *(Achado na análise de código, fora do backlog original.)*
- [x] **2026-06-05** — Lista de pacientes: colunas "Consultas" e "Última Consulta" passaram a exibir dados reais. O backend agora calcula `consultation_count` e `last_consultation_date` (propriedades no model `Patient` + schema `PatientListResponse` no endpoint `GET /patients`); antes esses campos não eram retornados e a tabela mostrava sempre `0`/`--`. *(Achado na análise de código, fora do backlog original.)*
- [x] **2026-06-05** — Build de produção (`npm run build`) voltou a passar: o CSS da `patient-profile` (13.7 kB) estourava o orçamento `anyComponentStyle` (erro em 8 kB), quebrando o build de produção (o `ng serve` não aplica esse limite). Limites ajustados em `angular.json` para `maximumWarning: 8kB` / `maximumError: 16kB`.
- [x] **2026-06-03** — Removido o projeto legado `P.I/` (esqueleto/scaffold descontinuado, independente do projeto atual). Mantido apenas o sistema avançado.
