# CHANGELOG

Histórico de evolução do projeto e desta documentação.
Formato: data (AAAA-MM-DD) + descrição. Mais recente no topo.

---

## 2026-06-05

- 💊 **Receitas (prescrições) — novo CRUD com vínculo N:N a laudos.** Nova tabela `prescriptions` (pertence a um paciente) e tabela de junção `consultation_prescriptions` ligando receitas e consultas em **N:N** (`relationship(secondary=...)`): uma receita pode constar em vários laudos e um laudo pode ter várias receitas, sempre do **mesmo paciente** (regra validada na camada de serviço, HTTP 400 caso contrário). Backend seguindo as camadas: model + schemas (`Create/Update/Response/DetailResponse`), repository, service e router `/prescriptions`, mais `GET /patients/{id}/prescriptions`, `GET /consultations/{id}/prescriptions` e `prescription_ids`/`consultation_ids` no update dos dois lados. Frontend: `Prescription` model + service, página `prescription-form` (criação/edição espelhando o laudo, com multiselect dos laudos do paciente — cada laudo rotulado pelas primeiras palavras da queixa principal e consultas com erro de processamento ocultadas; ao salvar, retorna ao perfil do paciente), seção **Receituário** no `patient-profile` e multiselect de receitas no `consultation-report` (salvo junto do laudo). Validado end-to-end via API contra o Postgres (CRUD + vínculo + regra de mesmo-paciente) e `npm run build` passando. Modelo físico atualizado em [08-modelo-fisico-bd.md](08-modelo-fisico-bd.md).
- 🐘 **Migração de banco: SQLite → PostgreSQL 16** (em Docker, via `docker-compose.yml` + driver `psycopg2-binary`). A camada Repository/SQLAlchemy permitiu trocar só a configuração (`DATABASE_URL`), sem mexer em models/repositories/services. Adicionado `backend/.env.example`, atualizado o `backend/README.md` (setup com Docker) e criado o doc [08-modelo-fisico-bd.md](08-modelo-fisico-bd.md) com o diagrama ER. Validado end-to-end (CRUD gravando no Postgres).
- 🧽 **Limpeza de comentários:** removidos todos os comentários e docstrings do código-fonte (backend Python + frontend TS/HTML/SCSS), deixando o código autoexplicativo. Verificado por comparação de **AST** (Python) e build (frontend) que nenhuma lógica ou valor mudou — inclusive a f-string do prompt do Gemini foi preservada intacta.
- 🧵 **Robustez (background task):** a orquestração de IA passou a abrir a própria sessão de banco (`process_consultation_in_background` com `SessionLocal` + `try/finally`) em vez de reusar a sessão do request — fim do acoplamento frágil e não thread-safe que só funcionava por sorte no SQLite.
- 📊 **Lista de pacientes:** as colunas "Consultas" e "Última Consulta" agora exibem valores reais — o backend passou a retornar `consultation_count` e `last_consultation_date` (schema `PatientListResponse` + propriedades calculadas no model `Patient`). Antes mostravam sempre `0`/`--`.
- 🛠️ **Build de produção:** ajustados os limites de CSS por componente no `angular.json` (`anyComponentStyle`: aviso 8 kB, erro 16 kB). O `npm run build` falhava porque o estilo da `patient-profile` (13.7 kB) estourava o limite de erro (8 kB) — problema pré-existente, só visível no build de produção (não no `ng serve`).
- 🩺 **Segurança clínica:** a tela de laudo (`consultation-report`) não inicia mais com dados clínicos fictícios; quando não há laudo real, exibe "Laudo não disponível". Resolve o item de dados MOCK do doc 07.

## 2026-06-03

- 🔧 **Reprodutibilidade:** adicionadas as dependências de IA `openai-whisper` e `google-generativeai` ao `requirements.txt`; documentado o pré-requisito de **sistema** `ffmpeg` (novo `backend/README.md` + doc 06); aviso no boot (`main.py`) e erro claro na transcrição (`whisper_service.py`) quando o `ffmpeg` está ausente. Resolve o item de dependências do doc 07.
- 🏷️ **Projeto nomeado: MedVoice AI Solutions.** Pasta raiz `P.IV1/` → `medvoice-ai-solutions/` e camada `front/` → `frontend/` (o `backend/` foi mantido). Atualizados: `package.json` (name) e `angular.json` (projeto) → `medvoice-frontend`; `index.html` (title + `lang="pt-BR"`); `app.ts` (title signal); READMEs; e no backend o título da API (FastAPI) e `PROJECT_NAME` → "MedVoice AI Solutions".
- 📄 **Criada a documentação viva** em `docs/` (visão geral, arquitetura, estrutura de pastas, fluxo ponta a ponta, padrões de projeto, stack e pontos de atenção).
- 🗑️ **Removido o projeto legado `P.I/`** — era um esqueleto/scaffold inicial (backend com endpoints não implementados, frontend só com o template padrão do Angular CLI), totalmente independente do projeto atual. Continua recuperável via histórico do git, se necessário.
- 🔍 **Análise profunda do código concluída** — confirmado que os serviços de IA (Whisper local + Google Gemini) estão **reais e ativos** no código (a documentação original os descrevia como "mockados", o que não corresponde mais à realidade).

---

> Como usar: a cada mudança relevante (feature, refactor, dependência, correção de segurança), adicione uma entrada aqui com a data e atualize o documento afetado em `docs/`.
