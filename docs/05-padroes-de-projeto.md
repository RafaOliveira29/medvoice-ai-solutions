# 05 — Padrões de Projeto e Arquitetura

**Última atualização:** 2026-10-15

Os padrões abaixo foram **verificados no código-fonte** (não apenas na documentação).

---

## Backend

### Arquitetura em Camadas (Router → Service → Repository)
Dividir o backend em níveis com responsabilidades estritas, cada um falando só com o de baixo.
- **Analogia:** restaurante — o **garçom** (Router) anota mas não cozinha; o **chef** (Service) decide a receita; o **estoquista** (Repository) pega ingredientes na despensa (banco).
- **No código:** `routers/patient.py` só delega; `services/patient.py` tem as regras (404 se não existe); `repositories/patient.py` só faz `db.query/add/commit`.

### Repository Pattern
Isolar todo o acesso ao banco em classes dedicadas.
- **Benefício:** trocar de banco mexe só nos repositórios.
- **No código:** `PatientRepository`, `ConsultationRepository`.

### Service Layer
Concentrar as regras de negócio entre o router e o repositório.
- **No código:** `PatientService`, `ConsultationService`. O `ConsultationService.process_consultation_data()` é o **orquestrador** da IA.

### DTO / Schema Pattern (Pydantic)
Separar o "objeto que vive no banco" (Model) do "objeto que trafega na API" (Schema/DTO).
- **Analogia:** o Model é o funcionário **à vontade em casa**; o DTO é o mesmo funcionário **de uniforme, pronto para atender o público**.
- **No código:** `schemas/patient.py` define `PatientCreate` (entrada), `PatientUpdate` (parcial), `PatientResponse` (saída). Validações ficam aqui (ex.: idade `ge=0, le=150`).
- **O DTO decide o que vaza:** um DTO que embute outro carrega junto tudo o que o outro tem. O antigo `PatientProfileResponse` embutia as consultas do paciente — com laudo e transcrição — na resposta do perfil, que a recepcionista também lê; ele saiu, e o histórico vem só da rota própria (`GET /patients/{id}/consultations`), que tem o seu guard de papel. Pelo mesmo princípio, a entrada de consulta tem dois DTOs: o **público** (`ConsultationCreate` só com `paciente_id`; `ConsultationUpdate` só com `laudo` e `prescription_ids`) e o **interno** (`ConsultationInternalUpdate`, com `status`, `audio_path`, `transcricao` e `laudo`), usado apenas pelo upload do áudio e pelo processamento da IA. Assim, ninguém cria uma consulta já "finalizada" com laudo inventado nem altera a transcrição pela API; os campos extras do DTO público são simplesmente ignorados.
- **A autoria vem da sessão, nunca do corpo:** o dono de uma consulta ou receita (`medico_id`) não é campo de nenhum DTO de entrada — o service recebe o `CurrentUser` da rota e grava o `id` dele, e o repository monta o registro campo a campo (`Consultation(paciente_id=..., medico_id=...)`), em vez de espalhar o DTO inteiro no model (`Consultation(**dto.model_dump())`), que deixaria qualquer campo novo do DTO chegar ao banco sem ninguém decidir. Um `medico_id` no JSON é ignorado como qualquer outro campo extra; o `medico_id` só **sai**, no DTO de resposta.
- **DTO de sessão:** `schemas/auth.py` define o `CurrentUser` (`id`, `name`, `email`, `role`, `specialty`, `patient_id`). O usuário logado circula pelo sistema como esse DTO imutável (`frozen`), montado a partir do registro do banco (`from_attributes`), em vez de atributos pendurados no objeto do ORM. O hash da senha **não é campo** do DTO: não aparece em `model_dump`, no JSON, no JSON Schema nem na resposta de uma rota — mesmo que o objeto de origem o carregue.
- **Tipo `Senha`:** toda senha que entra pela API usa `Senha`, que limita a 72 caracteres (`max_length`) **e** a 72 bytes em UTF-8 (validador próprio); as duas violações viram 422, e nada é cortado — ver "Segurança" abaixo.

### Strategy + Factory + ABC — o coração da flexibilidade da IA
- **ABC (interface/contrato):** `BaseTranscriptionService` diz "*todo serviço de transcrição DEVE ter `transcribe(audio_path) → str`*". Só diz **o quê**, não **como**.
- **Strategy:** implementações intercambiáveis do contrato — `WhisperTranscriptionService` (real) e `MockTranscriptionService` (simulado).
- **Factory:** `get_transcription_service()` decide qual implementação entregar, escondendo a escolha de quem chama.
- **Analogia:** uma **tomada padrão**. O contrato (ABC) é o formato da tomada; as estratégias são aparelhos diferentes que encaixam; a fábrica decide qual plugar. O orquestrador só "usa a tomada".
- **Por que importa:** o projeto migrou de OpenAI/GPT-4 para **Whisper + Gemini sem reescrever o orquestrador** — é a **Inversão de Dependência** (o "D" do SOLID) funcionando.
- **O mesmo padrão no e-mail (`services/email/`):** o contrato `BaseEmailService` exige `enviar(destinatario, assunto, corpo) → bool`; as estratégias são `ConsoleEmailService`, que imprime o e-mail no terminal do backend (o padrão: a demonstração não depende de rede), e `SmtpEmailService`, que envia de verdade; a fábrica `get_email_service()` escolhe pela chave `EMAIL_PROVIDER` do `.env`. Quem envia não sabe qual estratégia recebeu: trocar o console pelo SMTP, ou a porta 587 pela 2525, é só configuração.

### E-mail: envio que não trava nem vaza
O SMTP é a única dependência **externa** do sistema que não é a IA — e uma rede lenta ou uma senha errada não podem nem travar o backend nem expor a credencial.
- **Nunca trava:** a conexão abre com `smtplib.SMTP(host, porta, timeout=10)`. Sem timeout, um servidor que aceita a conexão e não responde prenderia para sempre a thread que faz o envio (o envio do link de acesso vai rodar em Background Task, no pool de threads do servidor). Medido: contra um servidor local que nunca responde, o envio desiste em 10 segundos.
- **Confere o certificado antes da senha:** a conexão sobe para TLS (STARTTLS) com `ssl.create_default_context()` e só depois faz o `login`. O `starttls()` do `smtplib` chamado **sem** contexto cifra a conexão, mas aceita **qualquer** certificado — quem estivesse no meio da rede receberia a senha SMTP. Com o contexto padrão, o certificado e o nome do servidor são conferidos.
- **A falha não derruba o pedido:** toda falha de rede, de TLS, de autenticação ou de destinatário recusado é um `OSError` (o `smtplib.SMTPException` herda dele): vira um `logging.error`, e `enviar` devolve `False` em vez de levantar. O mesmo vale para um cabeçalho com quebra de linha no destinatário ou no assunto — a porta da injeção de cabeçalho (um `Bcc:` escondido) —, que o `EmailMessage` recusa com `ValueError` antes de qualquer conexão.
- **O log não vaza:** a linha de erro traz só o destinatário mascarado (`m***@exemplo.com`) e o tipo do erro (`TimeoutError`, `SMTPAuthenticationError`) — nunca o corpo, o link, o texto devolvido pelo servidor nem a credencial. A máscara escapa quebras de linha (`\r\n` vira texto), para um destinatário malicioso não forjar uma linha nova no log. O provider console, ao contrário, imprime o e-mail inteiro: ele é o "e-mail" do modo sem rede, lido no terminal do backend.
- **A configuração não vaza:** a `SMTP_PASSWORD` é um `SecretStr` (não aparece em `repr`, log nem traceback), e um erro de configuração diz só **qual** chave falta, sem repetir valores lidos do `.env` (`hide_input_in_errors` no `config.py`).

### Dependency Injection
Em vez de uma classe criar suas dependências, ela as **recebe de fora**.
- **No código:** o FastAPI injeta a sessão do banco via `db: Session = Depends(get_db)` em cada endpoint. O `get_db` abre a sessão, entrega (`yield`) e fecha no `finally`.

### Background Task ("atire e esqueça")
Disparar trabalho pesado sem bloquear a resposta.
- **No código:** `background_tasks.add_task(process_consultation_in_background, consultation_id)`. A task abre a **própria** sessão de banco (`SessionLocal()` com `try/finally`), em vez de reusar a sessão do request — evitando compartilhar uma sessão entre o ciclo da requisição e a thread da task (frágil e não thread-safe).

### Vocabulário fechado: `enums.py` + VARCHAR com CHECK
Cada conjunto de valores permitidos — papel e especialidade do usuário, tipo de token, escopo do token de sessão, status e origem da consulta, status do agendamento — é um `Enum` único em `backend/app/models/enums.py`, herdando de `(str, Enum)`: o mesmo valor serve ao banco, à API e ao frontend.
- **Analogia:** um **cardápio impresso** — nem o garçom (a API) anota nem a cozinha (o banco) prepara um prato que não está nele.
- **No código:** o status da consulta usa `Enum(StatusConsulta, native_enum=False, length=20, create_constraint=True, name="ck_consultations_status", values_callable=...)`, que vira `VARCHAR(20)` + `CHECK (status IN (...))` (revisão `0004`). Um `PUT` com status fora da lista recebe 422 da API; um `UPDATE ... SET status='concluída'` direto no banco é recusado pela CHECK. O papel e a especialidade da conta seguem o mesmo padrão (`ck_users_role`, `ck_users_specialty`, revisão `0005`), e o `CurrentUser` usa os mesmos enums.
- **Por que VARCHAR + CHECK, e não o tipo ENUM nativo do PostgreSQL:** acrescentar um valor a um ENUM nativo (`ALTER TYPE ... ADD VALUE`) não tem volta — não existe `DROP VALUE` —, o que quebra o `downgrade` das migrações, e o autogenerate do Alembic lida mal com tipos nativos. Uma CHECK com nome se remove e se recria numa migração comum.
- **Dois cuidados do SQLAlchemy:** `create_constraint=True` (desde a versão 1.4 a CHECK não é criada sozinha) e `values_callable` (sem ele o banco gravaria o **nome** do membro, `FINALIZADA`, em vez do **valor**, `finalizada`).

### Segurança: senha com hash lento, token com hash rápido
Toda a criptografia do sistema passa por um único módulo, `backend/app/utils/security.py`, antes de existir qualquer rota de login — o que protege a senha e o token é decidido uma vez, num lugar só, e testado.
- **Analogia:** a senha é uma **combinação curta de cadeado**, que alguém com o cadeado na mão pode tentar adivinhar uma a uma — por isso o cadeado (bcrypt) demora de propósito a cada tentativa. O token de acesso é uma **chave de 43 caracteres sorteados**, que ninguém adivinha — basta uma fechadura comum (sha256), rápida o bastante para achar a gaveta certa pelo índice.
- **Senha → bcrypt (lento, com salt):** senha escolhida por gente tem pouca entropia, e quem obtiver o banco testaria um dicionário contra os hashes. O bcrypt (custo 12) torna cada tentativa cara, e o salt aleatório faz a mesma senha gerar um hash diferente a cada vez. É usado **direto**, sem a biblioteca intermediária `passlib`, que está sem versão nova desde 2020 e tem atrito conhecido com o bcrypt 4 em diante.
- **Limite de 72 bytes, sem cortar:** o bcrypt só lê os primeiros 72 **bytes** da senha. Versões antigas cortavam o resto em silêncio — duas senhas com o mesmo começo virariam a mesma senha. Aqui, senha acima de 72 bytes em UTF-8 é **recusada**: `hash_senha` levanta erro e `verificar_senha` responde "não confere". A conta é em bytes, não em letras: "ç" e "ã" ocupam 2 bytes, então 72 letras acentuadas passam do limite.
- **Token descartável (link de primeiro acesso e de redefinição de senha) → sha256 (rápido):** `gerar_token()` sorteia 256 bits com `secrets.token_urlsafe(32)`, e o banco guarda só o `hash_token()` dele. Não há dicionário a mitigar, e o hash sempre igual para o mesmo token permite localizá-lo por `WHERE token_hash = :h` num índice único. Com bcrypt, o salt mudaria o hash a cada vez e a busca por índice seria impossível — custo sem ganho.
- **Token de sessão → JWT HS256:** assinado com o `JWT_SECRET`, válido por 8 horas (um turno). Carrega `sub` (o id do usuário), `ver` (a versão de token do usuário, que permite revogar sessões sem tabela de sessão) e `scope`. A leitura aceita **só** o algoritmo `HS256` (um token "sem assinatura", `alg=none`, é recusado), exige os cinco campos e recusa escopo diferente do esperado: um token de primeiro acesso (`onboarding`) não serve como sessão completa (`full`).

### Autorização: sessão, factory de papéis e exceções de domínio
Quem pode chamar cada rota é declarado na própria rota, com uma dependency do FastAPI — e o mecanismo inteiro é testável sem subir o sistema.
- **Analogia:** a **portaria de um hospital**. O crachá (o token) é conferido na catraca a **cada** entrada, não só na primeira: crachá cancelado (conta desativada) ou substituído (versão nova) é barrado na hora. Depois da catraca, cada ala tem na porta a lista dos crachás que entram — médico, recepção, paciente.
- **Sessão (`dependencies/auth.py` → `services/auth.py`):** `get_current_user` lê o token Bearer (`OAuth2PasswordBearer` apontando para `/auth/login`, o que liga o botão **Authorize** do `/docs`) e delega ao `AuthService.autenticar_por_token`. O serviço valida o JWT (algoritmo, assinatura, validade e escopo `full`) e **relê a conta no banco a cada requisição**: conta inexistente, desativada (`is_active`) ou com `token_version` diferente do `ver` do token é recusada. É o que dá revogação imediata sem tabela de sessão — desativar a conta ou incrementar a versão derruba, já na requisição seguinte, o token emitido antes. O resultado é o DTO `CurrentUser`.
- **Um só 401:** toda falha de sessão — sem token, token inválido, expirado, de outro escopo, conta desativada ou apagada — devolve exatamente a mesma resposta (`401`, `{"detail": "Sessão inválida ou expirada. Entre novamente."}`, cabeçalho `WWW-Authenticate: Bearer`). Dizer qual checagem falhou orientaria um atacante.
- **Factory de Dependencies (`require_role`):** o mesmo padrão Factory da IA (`get_transcription_service`). `require_role(*papeis)` fabrica uma dependency que exige a sessão e confere o papel, com **403** se ele não estiver na lista. Os aliases prontos são `logado_required` (os três papéis), `require_medico`, `require_recepcionista`, `require_paciente`, `require_staff` (médico e recepcionista) e `require_clinico` (médico e paciente — a recepcionista fica fora do conteúdo clínico). Os papéis são listados um a um: um papel novo não ganha acesso sozinho. Numa rota: `usuario: CurrentUser = Depends(require_medico)`.
- **Exceções de domínio (`exceptions.py`):** `NotFoundError`, `ForbiddenError`, `BusinessRuleError`, `AuthenticationError` e `AccountLockedError` — classes puras, sem FastAPI, com uma mensagem padrão que pode ser trocada. O `main.py` as traduz em HTTP (404, 403, 409, 401 e 429 com `Retry-After`), sempre no formato `{"detail": ...}` do `HTTPException`, para o frontend ler qualquer erro do mesmo jeito. O código novo de autenticação e autorização levanta essas exceções; os `HTTPException` antigos dos services continuam como estão.
- **Fail-closed no registro dos routers:** os routers de domínio (`/patients`, `/consultations`, `/prescriptions`) são registrados no `main.py` com `dependencies=[Depends(get_current_user)]`: **toda rota nova neles já nasce exigindo sessão**, e abrir uma rota sem sessão exige um ato explícito — entrar na lista nomeada de rotas públicas do `tests/test_rotas_protegidas.py`, que hoje tem só `GET /` e `POST /auth/login`. O teste percorre `app.routes`, desce recursivamente nas dependencies de cada rota procurando o `get_current_user` e compara o conjunto encontrado com a lista por **igualdade**: falha tanto com rota nova esquecida sem sessão quanto com entrada da lista que deixou de existir. Efeito colateral bom: como a sessão é conferida antes do corpo da requisição, um anônimo recebe 401 sem nem ver a forma do 422 das rotas de domínio. Quando as rotas ganharem papel (`require_medico`…), o FastAPI reaproveita o `get_current_user` já resolvido na mesma requisição — a sessão não é conferida duas vezes.
- **Menor privilégio por rota:** cada uma das 19 rotas de domínio declara o papel exigido no próprio parâmetro (`usuario: CurrentUser = Depends(require_staff)`, `require_clinico`, `require_medico`, `logado_required`). Como a sessão já é conferida no nível do router, o papel só soma a checagem de função. A tabela "quem passa em cada rota" vive no `tests/test_matriz_de_acesso.py` e é conferida de dois jeitos: o conjunto de rotas tem de ser **igual** ao da tabela (rota nova sem linha falha), e, para cada rota e cada papel, uma requisição de verdade tem de dar 403 para quem está fora e passar para quem está dentro — o teste prova o comportamento, não o nome da dependency.
- **Login sem oráculos (`routers/auth.py` → `AuthService.login`):** `POST /auth/login` recebe e-mail e senha em formulário e devolve o token e o `usuario`. Um atacante não consegue usar a resposta para descobrir quais e-mails são contas da clínica: e-mail inexistente, conta sem senha, conta desativada e senha errada devolvem o mesmo 401, byte a byte (**oráculo de mensagem** fechado), e os três primeiros casos também rodam o bcrypt, contra um hash fictício sorteado quando o backend sobe (**oráculo de tempo** fechado — sem isso, a resposta instantânea denunciaria o e-mail inexistente). A resposta com token sai com `Cache-Control: no-store`.
- **Bloqueio por tentativas:** a 10ª senha errada seguida grava `locked_until` = agora + 5 minutos; com a conta travada, o login devolve **429** com `Retry-After` antes mesmo de conferir a senha. O contador sobe no próprio `UPDATE` (`failed_attempts = failed_attempts + 1`), e não em "ler, somar e gravar": duas tentativas simultâneas não se perdem. Login certo zera o contador, e a trava vencida libera a conta. O 429 sai de uma exceção de domínio própria (`AccountLockedError`), com o tempo restante, que o `main.py` traduz — o service não conhece HTTP.
- **Logout e troca de senha pela versão de token:** sair e trocar a senha incrementam `token_version` no próprio `UPDATE`, e isso derruba de uma vez todos os tokens já emitidos — é a revogação sem tabela de sessão. A troca devolve um token novo com a versão que o `UPDATE` gravou (`RETURNING token_version`), e não com a que estava na memória: um logout simultâneo faria o token novo já nascer inválido. A senha atual errada vira `BusinessRuleError` (409), nunca 401, e conta no mesmo bloqueio do login.
- **Erro de validação sem eco:** o `main.py` substitui o 422 padrão do FastAPI, que devolve o valor enviado no campo `input`, por um que traz só o campo, o tipo e a mensagem de cada erro — uma senha fora da política nunca volta no corpo da resposta.
- **Arquivo sensível atrás de rota, nunca em pasta pública:** o `StaticFiles` que servia `/audios` foi removido — um mount é resolvido antes de qualquer router, então nenhum guard o alcançava, e o nome do arquivo (id + data e hora) era adivinhável. Agora a gravação só sai por `GET /consultations/{id}/audio`, que passa pela sessão, pelo papel e pela política de prontuário; o arquivo ganha nome aleatório (`uuid4`) e o caminho guardado é resolvido sempre como "nome do arquivo dentro da pasta configurada", conferido com `os.path.commonpath` sobre o caminho real — `../`, caminho absoluto ou atalho para fora da pasta viram 404.
- **Políticas de acesso a registro (`services/policies.py`):** o papel diz em que **ala** a pessoa entra; a política diz **qual prontuário** ela pode abrir lá dentro. São funções puras — sem FastAPI, testadas chamando a função direto. A primeira é `assert_pode_ver_consulta(usuario, consulta)`: o médico lê qualquer consulta (o prontuário é da clínica); o paciente só a do próprio prontuário, e a de outro recebe **404**, não 403, para ele não descobrir que ela existe; qualquer outro papel recebe 403. Ela foi ligada pela primeira vez na rota do áudio (`GET /consultations/{id}/audio`, onde o service a chama antes de procurar o arquivo, para a resposta não revelar se a gravação existe); nas demais rotas, entra junto com o isolamento por prontuário, antes de qualquer paciente conseguir entrar no sistema.

---

## Frontend (Angular)

### Standalone Components
Componentes independentes, sem o antigo sistema de `NgModule`.

### Signals + OnPush
Estado reativo moderno (`signal()`, `computed()`) com detecção de mudança otimizada (`ChangeDetectionStrategy.OnPush`).
- **Analogia:** em vez de o Angular "checar tudo o tempo todo", ele só reage quando um signal específico muda.

### `takeUntilDestroyed` (prevenção de memory leak)
Cancela automaticamente as subscriptions quando o componente morre.
- **Qualidade real:** presente em **100% dos `subscribe`** do projeto.

### BaseService (herança)
Classe-base que centraliza a URL da API e o `HttpClient`; `PatientService`, `ConsultationService` e `AuthService` herdam dela (`extends BaseService`).

### Sessão: signal hidratado, interceptor e guards
- **Estado da sessão em signal (`AuthService`):** o token e o usuário vivem num `signal`, lido do `sessionStorage` **no momento em que o serviço nasce**, de forma síncrona. É isso que faz o F5 não derrubar ninguém: o guard de rota roda antes de qualquer resposta HTTP chegar, e a sessão já está lá. `usuario`, `papel` e `logado` são `computed` sobre esse signal — como o app não usa zone.js, só estado em signal repinta a tela. Ao abrir o app, um inicializador que não bloqueia (`provideAppInitializer`) confere a sessão em `GET /auth/me`, só se houver token guardado. O nome do usuário vem do JSON do login, nunca de decodificar o JWT (que é base64url: `atob` estragaria os acentos).
- **Interceptor funcional (Chain of Responsibility):** toda chamada HTTP passa por `authInterceptor` antes de sair. Ele carimba o `Authorization: Bearer` só nas chamadas à API e deixa de fora uma **lista explícita** de rotas públicas (método + caminho; hoje, só `POST /auth/login`). O 401 é tratado num lugar só: limpa a sessão e leva a `/login?returnUrl=`.
- **Exceção declarada no ponto de chamada (`HttpContextToken`):** uma chamada pode desligar o redirecionamento do 401 com `REDIRECIONAR_EM_401 = false`. O interceptor ainda limpa a sessão, mas não navega — a tela decide o que fazer, sem perder o que tem em memória.
- **Guards funcionais (`CanActivateFn`):** `authGuard`, a factory `papelGuard(...papeis)` — o mesmo desenho da `require_role` do backend — e `publicOnlyGuard`. Devolvem `true` ou a rota de destino (`UrlTree`), sem navegar por conta própria. Cada rota do `app.routes.ts` declara o seu (`papelGuard('medico', 'recepcionista')` no cadastro, `papelGuard('medico')` nas telas clínicas); papel fora da lista vai para `/sem-acesso`.
- **Variação explícita de um guard (`perfilPacienteGuard`):** o perfil do paciente é do médico, mas a recepcionista chega nele pela linha da lista. Em vez de mudar o link da lista, um guard próprio a manda para a edição do cadastro do mesmo paciente e, para os outros papéis, reaproveita o `papelGuard('medico')`.
- **Tela inicial por papel:** um `Record<Papel, string>` no `AuthService` guarda a tela inicial de cada perfil — um papel novo no union type não compila sem a sua. A raiz usa `redirectTo` como **função** (`() => inject(AuthService).rotaInicial()`), e o login vai para ela quando não há tela de origem.

### Outros padrões observados
- **Container/Presentational** (Smart vs Dumb Components).
- **Reactive Forms** (validação declarativa no `patient-form` e no `login-form`).
- **Polling** (acompanhar processamento assíncrono), com teto de tentativas e o erro da tela num union type (`REPORT_FAILED`, `TIMED_OUT`, `CONNECTION`) em vez de um booleano — cada falha tem a sua mensagem.
- **State machine** de gravação (`IDLE/RECORDING/PAUSED/FINISHED/SESSION_EXPIRED/ERROR`). O `SESSION_EXPIRED` é o 401 no envio: a gravação fica guardada e o login acontece na própria tela.
- **Componente reutilizável com saída por evento:** o `login-form` não sabe para onde ir depois do login — ele emite `autenticado` (`@Output`) e quem o usa decide: a página `/login` volta para a tela de origem; a gravação reenvia o áudio.
- **`forkJoin` + `catchError`** com **degradação graciosa** no perfil (se as consultas falharem, a tela ainda carrega o paciente).
- **Facade** sobre APIs do navegador (`AudioRecordingService` encapsula `MediaRecorder`/Web Audio).
