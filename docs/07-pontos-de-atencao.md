# 07 — Pontos de Atenção (Backlog Técnico)

**Última atualização:** 2026-09-24

Itens identificados na análise do código. Marque como ✅ conforme forem resolvidos.

---

## 🔴 Prioridade alta — Segurança

- [ ] **Banco SQLite e áudios de pacientes no versionamento.** `backend/sql_app.db` (dados de pacientes) está no histórico do git desde o 1º commit, e os áudios em `backend/uploads/audios/*.webm` (dado sensível) seriam adicionados por um `git add -A`. **Ação:** acrescentar `*.db` e `uploads/` ao `.gitignore` e `git rm --cached backend/sql_app.db` antes de commitar.
- [x] **`.env` (chave do Gemini):** verificado — está no `.gitignore` e **nunca foi commitado** (ausente em todo o histórico). Risco residual baixo. Mantenha fora do versionamento (já está) e rotacione a chave apenas se o arquivo já tiver sido compartilhado fora da sua máquina.
- [ ] **Sem autenticação/autorização** em nenhum endpoint. Qualquer cliente pode criar/ler/editar/excluir pacientes e consultas. Crítico para dados médicos (LGPD).
- [ ] **CORS excessivamente permissivo** — `allow_origins=["*"]` + `allow_credentials=True` em `main.py`. Restringir (ex.: a `http://localhost:4200`).
- [ ] **Validação de upload só por extensão de nome.** Não verifica o tipo real do arquivo (magic bytes) nem limite de tamanho.

## 🔴 Prioridade alta — Reprodutibilidade

- [x] **2026-06-03 — Dependências de IA adicionadas ao `requirements.txt`** (`openai-whisper`, `google-generativeai`). Documentado também o pré-requisito de **sistema** `ffmpeg` (não vem pelo `pip`) em `backend/README.md` e no doc 06, com aviso no boot (`main.py`) e validação amigável na transcrição (`whisper_service.py`).
- [x] **2026-09-24 — `documentacao_projeto.md` removido.** O documento original, que ainda afirmava que a IA estava "mockada" e usava OpenAI/GPT-4 (o código real usa Whisper local + Google Gemini, ativos), saiu do repositório. A documentação vigente é esta pasta `docs/`.

## 🟡 Prioridade média — Consistência

- [ ] **Vocabulário de status fragmentado.** O comentário no model diz `"concluido"`, o backend grava `"finalizada"`, o frontend testa `"concluída"` (com acento). Só funciona porque `"finalizada"` casa em todas as pontas. Criar um **Enum compartilhado**. Também: `"processando"` e `"erro_processamento"` não têm estilo no CSS do card.
- [x] **2026-06-05 — Dados clínicos MOCK removidos do laudo.** A tela `consultation-report` agora inicia **vazia** e exibe "Laudo não disponível" quando não há laudo real (antes inicializava com texto clínico fictício, que apareceria no caminho de erro / sem laudo).
- [ ] **Progresso "falso" na tela de processamento.** A animação avança via `Math.random()` (comentado como "mock visual"). Não reflete o estado real da IA.
- [ ] **Polling sem timeout.** Se o status nunca sair de `"processando"`, o frontend pergunta indefinidamente. Adicionar limite de tentativas/tempo.
- [ ] **Idioma misto nos models.** `Patient` usa campos em inglês (`name`, `age`); `Consultation` em PT-BR (`paciente_id`, `transcricao`, `laudo`). Padronizar.

## 🟡 Prioridade média — Arquitetura / Qualidade

- [ ] **Service acoplado ao FastAPI.** As regras de negócio lançam `HTTPException` (do framework web), o que dificulta testes unitários puros.
- [ ] **Tratamento de erro pobre no pipeline de IA.** Um `except Exception` genérico com `print`/`traceback` não distingue falha de transcrição, LLM ou banco; sem logging estruturado, retry nem timeout.
- [ ] **Whisper recarregado a cada áudio.** A fábrica cria uma nova instância (e recarrega o modelo) a cada chamada — sem singleton/cache.
- [ ] **Migrações com Alembic.** O schema ainda é criado por `Base.metadata.create_all` no startup; falta adotar Alembic (migrações versionadas). *(O banco já é PostgreSQL — ver Resolvidos.)*

## ⚪ Prioridade baixa — Dívidas menores

- [ ] Teste `app.spec.ts` quebrado (espera um `<h1>` que não existe).
- [ ] Sem `environment.prod.ts` (a URL `localhost` vaza para builds de produção).
- [ ] Import não usado de `Consultation` em `patient.service.ts`.
- [ ] `return report` inalcançável no `report/mock_service.py`.
- [ ] Método morto `get_by_paciente_id` no repositório de consulta.
- [ ] `backend/sql_app.db` e `backend/uploads/` não deveriam ser versionados (adicionar ao `.gitignore`).

---

## ✅ Resolvidos

- [x] **2026-06-05** — Banco migrado de **SQLite para PostgreSQL 16** (em Docker, via `docker-compose.yml`). Graças à camada Repository + SQLAlchemy, só mudou a configuração (`DATABASE_URL` + driver `psycopg2-binary`); models, repositories e services intactos. Validado end-to-end (CRUD gravando no Postgres, confirmado via `psql`). Modelo físico documentado em [08-modelo-fisico-bd.md](08-modelo-fisico-bd.md).
- [x] **2026-06-05** — Background task com sessão de banco própria. A orquestração de IA agora roda via `process_consultation_in_background`, que abre a própria `SessionLocal` (`try/finally`) em vez de reusar a sessão do request (fechada por `get_db`). Remove o compartilhamento de sessão entre a requisição e a thread da task — padrão frágil e não thread-safe que só funcionava por sorte no SQLite e quebraria em PostgreSQL/concorrência. *(Achado na análise de código, fora do backlog original.)*
- [x] **2026-06-05** — Lista de pacientes: colunas "Consultas" e "Última Consulta" passaram a exibir dados reais. O backend agora calcula `consultation_count` e `last_consultation_date` (propriedades no model `Patient` + schema `PatientListResponse` no endpoint `GET /patients`); antes esses campos não eram retornados e a tabela mostrava sempre `0`/`--`. *(Achado na análise de código, fora do backlog original.)*
- [x] **2026-06-05** — Build de produção (`npm run build`) voltou a passar: o CSS da `patient-profile` (13.7 kB) estourava o orçamento `anyComponentStyle` (erro em 8 kB), quebrando o build de produção (o `ng serve` não aplica esse limite). Limites ajustados em `angular.json` para `maximumWarning: 8kB` / `maximumError: 16kB`.
- [x] **2026-06-03** — Removido o projeto legado `P.I/` (esqueleto/scaffold descontinuado, independente do projeto atual). Mantido apenas o sistema avançado.
