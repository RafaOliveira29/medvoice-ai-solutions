# 06 — Stack Tecnológica

**Última atualização:** 2026-11-24

---

## Backend

| Tecnologia | Papel |
|------------|-------|
| **Python 3** | Linguagem |
| **FastAPI** (`>=0.100`) | Framework web ASGI (API REST) |
| **Uvicorn** (`>=0.23`) | Servidor ASGI que roda a aplicação |
| **SQLAlchemy 2.0** | ORM (mapeia objetos Python ↔ tabelas) |
| **Alembic** (`>=1.20`) | Migrações versionadas do schema (`backend/alembic/`): o banco evolui só por revisão numerada (`0001_baseline`, …), nunca por `create_all` |
| **PostgreSQL 16** | Banco de dados relacional (roda em container Docker — ver `docker-compose.yml`), publicado **só em `127.0.0.1:5440`**: a porta não disputa a 5432 com outro PostgreSQL da máquina, e nenhuma outra máquina da rede alcança o banco. A senha vem do `POSTGRES_PASSWORD` do `.env` da raiz (ignorado pelo git; modelo em `.env.example`) |
| **psycopg2** | Driver de conexão Python ↔ PostgreSQL |
| **Pydantic 2** + **pydantic-settings** | Validação de dados (schemas) e configuração (`.env`) |
| **python-multipart** | Upload de arquivos (áudio e PDF de resultado de exame via form-data) |
| **pypdf** (`>=7.0.1`) | Abre o PDF de resultado de exame para conferir que é um PDF de verdade e extrai o texto, quando houver, para a busca (`utils/documento.py`). Puro Python, sem dependência de sistema, licença BSD-3. PDF só com imagem não tem texto: não há OCR |
| **OpenAI Whisper** (modelo `base`) | Transcrição de áudio — roda **localmente** |
| **Google Generative AI / Gemini** (`gemini-2.5-flash`) | Geração do laudo clínico, com saída estruturada em JSON presa a um esquema (`response_schema`), instruções de sistema e temperatura 0.2 ([09-avaliacao-do-laudo.md](09-avaliacao-do-laudo.md)). O esquema vai como dicionário, e não como a classe Pydantic: a conversão da biblioteca descarta o `required` |
| **ffmpeg** (binário de sistema) | Pré-requisito do Whisper para ler o áudio — instalado **fora** do `pip` |
| **tzdata** (`>=2026.4`) | Base de fusos horários IANA para o `zoneinfo` — o Windows não a fornece, e sem ela `ZoneInfo("America/Sao_Paulo")` falha |
| **bcrypt** (`>=5.0`) | Hash de senha lento e com salt, usado direto (`utils/security.py`); senha acima de 72 bytes é recusada, nunca cortada — ver [05-padroes-de-projeto.md](05-padroes-de-projeto.md) |
| **PyJWT** (`>=2.15`) | Token de sessão JWT assinado com `HS256` e o `JWT_SECRET` (`utils/security.py`) |
| **pytest** (`>=9.1`) | Testes automatizados do backend (`backend/tests/`) |
| **httpx** (`>=0.28`) | Cliente HTTP usado pelo `TestClient` do FastAPI nos testes |
| **python-dotenv** (`>=1.2`) | Leitura do `backend/.env` pelo `tests/conftest.py` antes de carregar o app (já vinha com o `pydantic-settings`; agora é declarada) |

> ℹ️ A saída estruturada, a verificação do laudo e a avaliação dos prompts **não acrescentaram dependência**: usam o `google-generativeai` e o Pydantic que já estavam. A biblioteca `google-generativeai` foi descontinuada pelo Google em favor da `google-genai`; a migração muda a forma de chamar o modelo e fica fora do escopo do TCC (ver [07-pontos-de-atencao.md](07-pontos-de-atencao.md)).

> ✅ As dependências de IA (`openai-whisper`, `google-generativeai`) **estão no `requirements.txt`**. O **`ffmpeg`** é um pré-requisito de **sistema** (não vem pelo `pip`): instruções de instalação por SO em [`backend/README.md`](../backend/README.md).

### Testes (`backend/tests/`)

Os testes rodam contra um **PostgreSQL de verdade** — um banco `medvoice_test` no mesmo container da aplicação, e não SQLite em memória: CHECK, índice parcial, `timestamptz` e cascata só existem no PostgreSQL, e um teste verde em outro banco não provaria nada sobre eles. Rodar de dentro de `backend/`: `pytest -q`.

- A cada execução o `tests/conftest.py` **apaga e recria** o `medvoice_test` e aplica as migrações (`alembic upgrade head`) — o banco de teste nasce pelo mesmo caminho do banco real. Entre um teste e outro, as tabelas são esvaziadas.
- **Trava de segurança:** a URL vem de `TEST_DATABASE_URL` ou, na falta dela, do `DATABASE_URL` (ambiente ou `backend/.env`) com o banco trocado por `medvoice_test` — nenhuma senha fica escrita no código de teste. O conftest **recusa qualquer banco cujo nome não termine em `_test`** antes mesmo de carregar o app — a suíte nunca consegue apagar o banco `medvoice`.
- O ambiente de teste tem o seu próprio `JWT_SECRET`, **gerado a cada execução** (`secrets.token_urlsafe`), o seu `CORS_ORIGINS` e uma `GEMINI_API_KEY` inválida de propósito: nenhum teste chama o Gemini, e nenhum usa a chave real. Pelo mesmo motivo, força `EMAIL_PROVIDER=console`, `SMTP_HOST=smtp.invalid` e usuário e senha SMTP gerados na hora: mesmo com a conta real no `backend/.env`, nenhum teste a usa nem abre conexão — o envio SMTP é testado com um `smtplib.SMTP` falso.
- A suíte cobre as garantias que a demonstração mostra: cadastro mínimo de paciente, e-mail duplicado (409), status inválido (422), a CHECK do status recusando `concluída` no banco e a exclusão de paciente em cascata. Cobre também a base de segurança: salt da senha, senha acima de 72 bytes recusada (422 na API), token expirado, de outro escopo, de outro segredo ou sem assinatura recusado, e o `CurrentUser` sem o hash da senha em nenhuma serialização.
- **Varredura das rotas (`tests/test_rotas_protegidas.py`):** percorre `app.routes` e falha se alguma rota da API não exigir sessão e não estiver na lista nomeada de rotas públicas — ou se algo fora da API (documentação, arquivos estáticos) não estiver na sua própria lista. É o que impede uma rota nova de nascer aberta por esquecimento.
- **Cliente autenticado de verdade:** os testes das rotas de domínio usam a fixture `cliente_medico`, que cria um médico no banco de teste com senha gerada na hora e faz login pelo `POST /auth/login` real. Nenhum teste troca a conferência de sessão por um dublê (`dependency_overrides`): isso esconderia justamente a regressão que a varredura existe para pegar.

### Configuração (`backend/.env`)

O `config.py` (pydantic-settings) lê o `backend/.env` pelo **caminho absoluto**, então servidor, scripts e migrações acham a configuração a partir de qualquer pasta. Sem uma chave obrigatória o backend **não sobe**: o import falha com o erro do Pydantic apontando a chave ausente — não existe mais banco SQLite "de reserva". O modelo sem segredos é o `backend/.env.example`.

| Chave | Obrigatória | Padrão | Para quê |
|-------|-------------|--------|----------|
| `DATABASE_URL` | ✅ | — | Conexão com o PostgreSQL, em `127.0.0.1:5440`, com a mesma senha do `POSTGRES_PASSWORD` do `.env` da raiz |
| `JWT_SECRET` | ✅ (mín. 32 caracteres) | — | Assinatura dos tokens de sessão |
| `CORS_ORIGINS` | ✅ | — | Origens de navegador aceitas, em lista JSON (ex.: `["http://localhost:4200"]`) |
| `GEMINI_API_KEY` | — | vazio | Chave do Google Gemini (sem ela o laudo não é gerado) |
| `FRONTEND_URL` | — | `http://localhost:4200` | Endereço do frontend, para links enviados ao usuário |
| `EXPOR_LINK_ACESSO` | — | `false` | Com `true`, a resposta da geração do link de primeiro acesso traz o próprio link, para a demonstração funcionar sem e-mail. Fora do desenvolvimento fica `false`: o link sai só no e-mail do paciente |
| `UPLOAD_DIR` | — | `backend/uploads/audios` | Pasta dos áudios das consultas |
| `UPLOAD_DIR_DOCUMENTOS` | — | `backend/uploads/documentos` | Pasta dos PDFs de resultado de exame, com nome aleatório; não é servida diretamente, só pela rota de download com sessão |
| `MAX_UPLOAD_DOCUMENTO_BYTES` | — | `10485760` (10 MB) | Tamanho máximo do PDF de resultado de exame; acima dele, 413 sem gravar |
| `MAX_UPLOAD_BYTES` | — | `104857600` (100 MB) | Tamanho máximo do áudio enviado; acima dele, 413 sem gravar. **100 MB é uma estimativa, não uma medida:** a tela de gravação não fixa a taxa de bits, e o valor folga sobre uma consulta longa; uma gravação real ainda não foi medida |
| `TIMEZONE` | — | `America/Sao_Paulo` | Fuso horário de referência |
| `AGENDA_ANTECEDENCIA_MIN` | — | `60` | Antecedência mínima, em minutos, para o **paciente** agendar: um horário que começa antes de agora + antecedência não é oferecido a ele (a recepção encaixa qualquer horário da grade que ainda não começou) |
| `AGENDA_DIAS_FUTUROS_MAX` | — | `30` | Até quantos dias à frente a agenda aceita um agendamento e mostra horários livres |
| `EMAIL_PROVIDER` | — | `console` | Como o e-mail sai: `console` (impresso no terminal do backend, sem rede) ou `smtp` (envio real) |
| `EMAIL_FROM` | com `smtp` | vazio | Remetente, já verificado no provedor (ex.: `MedVoice <endereco@provedor.com>`) |
| `SMTP_HOST` | com `smtp` | vazio | Servidor SMTP do provedor |
| `SMTP_PORT` | — | `587` | Porta do SMTP com STARTTLS: `587`, ou `2525` em rede que bloqueia a 587 |
| `SMTP_USER` | com `smtp` | vazio | Login SMTP do provedor |
| `SMTP_PASSWORD` | com `smtp` | vazio | Senha (chave) SMTP do provedor — segredo |

Chave vazia no `.env` conta como ausente: a obrigatória falha, a opcional usa o padrão. O `JWT_SECRET` assina os tokens de sessão (`utils/security.py`, usado pelo `/auth`), o `TIMEZONE` é usado pelo relógio `utils/datetime.py` e o `UPLOAD_DIR` é a **fonte única** da pasta de áudios — gravação, leitura pela rota protegida, transcrição e exclusão (`utils/file_handler.py`); o `FRONTEND_URL` monta os links enviados por e-mail, e o `MAX_UPLOAD_BYTES` é conferido no envio do áudio, antes de gravar. O `UPLOAD_DIR_DOCUMENTOS` é lido e validado, mas nenhum código o consome: o laudo importado é texto colado, e o anexo de arquivo ficou como trabalho futuro.

As chaves de e-mail escolhem a estratégia de envio (`services/email/`, ver [05-padroes-de-projeto.md](05-padroes-de-projeto.md)). Com `EMAIL_PROVIDER=smtp`, as quatro marcadas "com `smtp`" passam a ser obrigatórias: sem elas o backend não sobe, e o erro diz só **quais** faltam — nenhum erro de configuração repete os valores lidos do `.env` (`hide_input_in_errors`). A `SMTP_PASSWORD` é um `SecretStr`, que não aparece em `repr`, log nem traceback. O envio usa só a biblioteca padrão do Python (`smtplib`, `email` e `ssl`): nenhuma dependência nova. Para conferir a configuração, `python scripts/enviar_email_teste.py <destinatario>` manda um e-mail de teste (passo a passo do provedor no [`backend/README.md`](../backend/README.md#e-mail-envio-real)).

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
| **SCSS** + variáveis CSS | Estilos; os tokens do design system ficam em `:root` no `styles.scss` |
| **Atkinson Hyperlegible Next** (SIL OFL 1.1) | Fonte da interface, criada para leitura fácil. Os arquivos `woff2` ficam em `public/fonts/`, com a licença ao lado: não há dependência npm nem pedido a serviço de fontes, e a tela abre igual sem internet |
| **Vitest** (`^4.0`) + **jsdom** (`^28`) | Testes unitários, rodados pelo `ng test` |
| **@angular/build** (esbuild/Vite) | Build, serve e o runner de testes (`@angular/build:unit-test`) |

### Design system (`frontend/src/styles.scss`)

A identidade é de clínica: teal como cor primária, azul-marinho nos títulos e no painel do login, fundo off-white e estados clínicos sempre com texto (a cor nunca é a única pista). Toda cor de texto foi medida contra o fundo em que aparece e passa do mínimo **WCAG AA de 4,5:1**; a borda de campo passa do 3:1 que a norma pede para componentes.

| Token | Cor | Uso | Contraste medido |
|-------|-----|-----|------------------|
| `--mv-cor-texto` | `#1a2b36` | Texto principal | 13,53:1 sobre o fundo |
| `--mv-cor-texto-suave` | `#4f5d68` | Texto de apoio | 6,30:1 no fundo · 6,78:1 no branco |
| `--mv-cor-primaria` | `#0b5757` | Botão principal, link, foco | 8,35:1 (texto branco sobre ela, e ela sobre o branco) · 7,76:1 sobre o fundo |
| `--mv-cor-primaria-escura` | `#084545` | Botão principal ao passar o mouse | 10,78:1 com texto branco |
| `--mv-cor-primaria-suave` | `#e3efec` | Fundo do item ativo | 7,09:1 com texto na primária |
| `--mv-cor-marinho` | `#17415f` | Títulos e painel do login | 9,97:1 sobre o fundo · 10,73:1 com texto branco |
| `--mv-cor-marinho-suave` | `#c9d8e3` | Texto de apoio sobre o marinho | 7,36:1 |
| `--mv-cor-fundo` / `--mv-cor-superficie` | `#f5f7f6` / `#ffffff` | Fundo da página e dos cartões | — |
| `--mv-cor-borda` / `--mv-cor-borda-campo` | `#d5dee2` / `#7d8c97` | Divisória · borda de campo | campo: 3,46:1 no branco |
| `--mv-cor-sucesso` (+ `-suave`) | `#1d6b43` / `#e6f3ec` | Realizado, confirmado | 5,68:1 |
| `--mv-cor-alerta` (+ `-suave`) | `#8a5300` / `#fcf1dc` | Falta, aviso, importado | 5,65:1 |
| `--mv-cor-perigo` (+ `-suave`, `-escura`) | `#a8281e` / `#fbeae8` / `#8a2018` | Erro, cancelado, excluir | 6,04:1 no suave · 7,03:1 com texto branco |
| `--mv-cor-info` (+ `-suave`) | `#1e5a85` / `#e7f0f7` | Agendado, informação | 6,37:1 |
| `--mv-cor-neutro` (+ `-suave`) | `#4f5d68` / `#eef1f3` | Estado neutro | 5,98:1 |

A primária escureceu de `#0f6e6e` para `#0b5757` em 2026-11-12; o tom do hover, do fundo suave e do anel de foco acompanhou na mesma proporção.

Os demais tokens: `--mv-fonte`, a escala de texto (`--mv-texto-xs` a `--mv-texto-2xl`) e de peso (`--mv-peso-*`), o espaçamento (`--mv-esp-1` a `--mv-esp-7`, de 0,25 a 3 rem), os raios (`--mv-raio-*`), as sombras (`--mv-sombra-1` e `-2`), o anel de foco (`--mv-foco`) e o fundo escurecido dos modais (`--mv-cor-sobreposicao`). Sem roxo, degradê, brilho nem emoji. Fontes que não entram: Inter, Geist, Roboto, Poppins, Space Grotesk, DM Sans, Manrope e Plus Jakarta Sans.

### Testes (`frontend/src`)

Rodam no Node, com o jsdom fazendo o papel do navegador: de dentro de `frontend/`, `npx ng test --watch=false`. Cada `*.spec.ts` fica ao lado do arquivo que testa.

- **Nenhum teste chama a API:** o HTTP passa pelo `HttpTestingController` (`provideHttpClientTesting`), que confere cada pedido — método, cabeçalho `Authorization`, contexto do 401 — e devolve a resposta que o teste escolher, inclusive 401, 429 com `Retry-After` e falta de conexão.
- **As peças de segurança rodam de verdade:** os testes de sessão usam o `AuthService` e o interceptor reais, e os de rota usam a tabela real do `app.routes.ts` (`RouterTestingHarness`), com os guards. O polling e a gravação usam relógio falso (`vi.useFakeTimers()`): o polling percorre as 90 tentativas sem esperar 3 minutos, e o cronômetro da gravação anda só quando o teste manda. Senhas e tokens dos testes saem de `crypto.randomUUID()`, nunca de um valor fixo.
- **Folga de tempo:** cada teste pode levar até 15 s — o padrão do Vitest é 5 s. O valor está em `frontend/vitest-base.config.ts`, o nome de arquivo que o `ng test` procura quando o `angular.json` liga `runnerConfig`; o arquivo só define o `testTimeout`, e o build e o `ng serve` não o leem. Nenhum teste espera tempo real: a folga só protege a suíte numa máquina ocupada (o backend rodando a própria suíte e as migrações ao mesmo tempo).
- **O que cobrem:** a sessão (F5, acentos, revalidação, logout), o interceptor (token só para a API, rotas públicas, o token de onboarding no lugar do da sessão, 401 num lugar só), as chamadas e a tela do primeiro acesso do paciente (conferir o link sem gastá-lo, F5 em cada passo, link usado, tempo esgotado, a régua da senha e a sessão aberta no fim), os guards e a matriz de telas por papel, as mensagens do login (401 e 429), a gravação com a sessão vencida, o polling com teto, o menu por papel com o Sair, o cadastro que leva à edição, o selo do Acesso ativo no lugar do botão e o modal do Gerar acesso (copiar, falha de envio, link ausente, 400 e 409), e o rótulo e a cor de cada status da consulta.

## Integração

- Comunicação **Frontend ↔ Backend** via **HTTP/REST** (JSON + upload multipart).
- URL base da API: no desenvolvimento (`ng serve`, `ng test`), `frontend/src/environments/environment.ts` (`apiUrl: http://localhost:8000`); no build de produção, ver abaixo.
- **Build de produção (`npm run build`):** a configuration `production` do `angular.json` troca o `environment.ts` pelo `environment.prod.ts` (`fileReplacements`, com `production: true`) e define o endereço da API em tempo de build: o `environment.prod.ts` lê a constante `MEDVOICE_API_URL`, que a opção `define` do `angular.json` preenche com `'http://localhost:8000'` por padrão. Para gerar o build apontando para outro servidor, sem editar nenhum arquivo: `npx ng build --define "MEDVOICE_API_URL='https://api.exemplo'"` — o valor da linha de comando substitui o padrão, e o bundle sai com `{production: true, apiUrl: "https://api.exemplo"}` (conferido num build de teste).
- **Telas sob demanda:** toda rota que não abre no primeiro acesso usa `loadComponent`, e o bundle inicial leva só o que o login e a navegação precisam. A ficha do paciente (`patient-form`, nas rotas `patients/new` e `patients/edit/:id`) passou a sob demanda em 2026-11-24: o inicial do `npm run build` ("Initial total") caiu de **543,33 kB** (139,46 kB transferidos) para **516,57 kB** (134,43 kB), e a ficha virou um pedaço próprio de 27,66 kB. O aviso do orçamento de 500 kB do `angular.json` continua, agora 16,57 kB acima.
- **O endereço também é uma regra de segurança:** o interceptor só põe o `Authorization: Bearer` nas chamadas cujo endereço começa pelo `apiUrl` do build. Trocar o endereço no build troca, junto, o único servidor que recebe o token — nenhuma outra origem o recebe.
- **CORS restrito:** o backend só atende chamadas de navegador vindas das origens em `CORS_ORIGINS` (localmente, `http://localhost:4200`), com métodos (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`) e cabeçalhos (`Authorization`, `Content-Type`) em lista explícita e sem credenciais de cookie (`allow_credentials` desligado). Uma origem fora da lista recebe `400 Disallowed CORS origin` no preflight. Dos cabeçalhos da resposta, o navegador só entrega ao JavaScript de outra origem os da lista segura do CORS e os expostos explicitamente: o backend expõe **apenas o `Retry-After`** (`expose_headers`), para a tela de login ler quanto falta para a conta bloqueada liberar (429).
- Os áudios gravados **não** são servidos como arquivos estáticos: cada um sai só pela rota `GET /consultations/{id}/audio`, com sessão e regra de prontuário, e sem cache.
- **E-mail:** com `EMAIL_PROVIDER=smtp`, o backend envia por SMTP com STARTTLS (porta `587` ou `2525`) a um provedor externo — o recomendado é o relay SMTP da **Brevo**, que entrega a qualquer destinatário no plano gratuito sem exigir domínio próprio. A conexão confere o certificado do servidor antes de mandar a senha e desiste em 10 segundos se o servidor não responder ([05-padroes-de-projeto.md](05-padroes-de-projeto.md)).
