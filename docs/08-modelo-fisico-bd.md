# 08 — Modelo Físico do Banco de Dados

**Última atualização:** 2026-11-25
**SGBD:** PostgreSQL 16 (container Docker `medvoice-postgres`)

Modelo relacional com **11 tabelas de domínio**, **1 tabela de junção** e **1 tabela de credenciais** (`auth_tokens`), e **23 relacionamentos** (vinte 1:N, dois 1:1 opcionais e um N:N). Descrito pelos `models/` (SQLAlchemy) e versionado por migrações Alembic em `backend/alembic/versions/`: `0001_baseline` (o schema da parte 1), `0002_integridade` (paciente obrigatório, exclusão em cascata, datas com fuso, `created_at`/`updated_at`), `0003_email_unico` (e-mail de paciente único, sem diferenciar maiúsculas), `0004_status_consulta` (status da consulta restrito ao vocabulário do `enums.py` por CHECK), `0005_users` (as contas de acesso dos três perfis — médico, recepcionista e paciente — e o vínculo opcional entre paciente e conta), `0006_autoria` (o médico dono de cada consulta e de cada receita), `0007_auth_tokens` (os links descartáveis de primeiro acesso e de redefinição de senha, guardados só como hash), `0008_liberado_em` (quando o laudo revisado pelo médico foi liberado ao paciente), `0009_erro_detalhe` (a causa de uma falha do processamento da IA, num vocabulário fechado), `0010_agenda` (os agendamentos, as janelas de atendimento de cada médico e a duração da consulta, com o índice que impede dois agendamentos ativos no mesmo horário), `0011_laudo_importado` (a origem da consulta e os dados do laudo trazido de outra clínica, com a restrição que o mantém fora do processamento da IA) `0012_busca_full_text` (o índice da busca por palavra-chave nos laudos, em português e sem diferenciar acento) `0013_pedidos_de_exame` (os itens da receita, com medicamento e posologia em campos próprios, e os pedidos de exame, com vários exames por pedido) `0014_resultados_de_exame` (os resultados de exame em PDF, com quem enviou, o vínculo opcional a um exame do pedido e o texto extraído para a busca) `0015_verificacao_laudo` (o resultado da conferência do laudo da IA contra a transcrição), `0016_papel_administrador` (o papel de administrador), `0017_laudo_importado_pdf` (o PDF do laudo importado, que vale pelo texto quando o PDF não tem texto) `0018_telefone_usuario` (o telefone da conta, que médico e recepção editam no Meu perfil) `0019_especialidades` (as especialidades numa tabela própria, que o administrador mantém, no lugar da lista fixa) e `0020_laudo_a_mao` (a marca do laudo escrito à mão pelo médico, só na consulta da IA). Além delas, o banco guarda a tabela técnica `alembic_version`, com uma linha: a revisão aplicada. A DDL abaixo é a do `pg_dump --schema-only` do banco real, e o dicionário de dados separa **o que o banco garante** do **que só a aplicação valida**.

---

## Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    users |o--o| patients : "acessa"
    users ||--o{ consultations : "atende"
    users ||--o{ prescriptions : "prescreve"
    users ||--o{ auth_tokens : "recebe o link"
    users |o--o{ auth_tokens : "gera o link"
    patients ||--o{ consultations : "possui"
    patients ||--o{ prescriptions : "possui"
    consultations ||--o{ consultation_prescriptions : "vincula"
    prescriptions ||--o{ consultation_prescriptions : "vincula"
    users ||--o{ doctor_schedules : "atende nas janelas"
    users ||--o{ appointments : "é agendado"
    patients ||--o{ appointments : "agenda"
    consultations |o--o| appointments : "realiza"
    users ||--o{ appointments : "cria o agendamento"
    users |o--o{ appointments : "cancela"
    prescriptions ||--o{ prescription_items : "lista"
    users ||--o{ exam_requests : "pede"
    patients ||--o{ exam_requests : "possui"
    consultations |o--o{ exam_requests : "origina"
    exam_requests ||--|{ exam_request_items : "lista"
    patients ||--o{ exam_results : "possui"
    users ||--o{ exam_results : "envia"
    exam_request_items |o--o{ exam_results : "responde"
    specialties |o--o{ users : "classifica o médico"
    specialties {
        varchar code PK
        varchar name
        boolean is_active
        timestamptz created_at
    }
    users {
        integer id PK
        varchar name
        varchar email
        varchar password_hash
        varchar role
        varchar specialty FK
        varchar crm
        varchar phone
        boolean is_active
        integer token_version
        timestamptz password_changed_at
        integer failed_attempts
        timestamptz locked_until
        smallint duracao_consulta_min
        timestamptz created_at
        timestamptz updated_at
    }
    patients {
        integer id PK
        varchar name
        integer age
        varchar gender
        varchar email
        varchar phone
        varchar observations
        integer user_id FK
        timestamptz created_at
        timestamptz updated_at
    }
    consultations {
        integer id PK
        integer paciente_id FK
        integer medico_id FK
        timestamptz data
        varchar audio_path
        text transcricao
        text laudo
        varchar status
        timestamptz liberado_em
        varchar erro_detalhe
        varchar origem
        varchar titulo
        varchar clinica_origem
        varchar medico_externo
        date data_documento
        timestamptz updated_at
        tsvector busca_tsv
        jsonb verificacao_laudo
        varchar arquivo
        varchar nome_original
        integer tamanho_bytes
    }
    prescriptions {
        integer id PK
        integer paciente_id FK
        integer medico_id FK
        timestamptz data
        varchar titulo
        text conteudo
        timestamptz updated_at
    }
    consultation_prescriptions {
        integer consultation_id PK_FK
        integer prescription_id PK_FK
    }
    prescription_items {
        integer id PK
        integer prescription_id FK
        smallint ordem
        varchar medicamento
        varchar posologia
    }
    exam_requests {
        integer id PK
        integer paciente_id FK
        integer medico_id FK
        integer consultation_id FK
        timestamptz data
        varchar indicacao_clinica
        timestamptz updated_at
    }
    exam_request_items {
        integer id PK
        integer exam_request_id FK
        smallint ordem
        varchar descricao
    }
    exam_results {
        integer id PK
        integer paciente_id FK
        integer exam_request_item_id FK
        varchar origem
        integer enviado_por_user_id FK
        varchar titulo
        varchar nome_original
        varchar arquivo
        integer tamanho_bytes
        text texto
        tsvector busca_tsv
        timestamptz created_at
    }
    auth_tokens {
        integer id PK
        integer user_id FK
        varchar tipo
        char token_hash
        timestamptz expira_em
        timestamptz used_at
        timestamptz invalidado_em
        integer criado_por_user_id FK
        timestamptz created_at
    }
    doctor_schedules {
        integer id PK
        integer medico_id FK
        smallint dia_semana
        time hora_inicio
        time hora_fim
    }
    appointments {
        integer id PK
        integer medico_id FK
        integer paciente_id FK
        timestamptz inicio
        timestamptz fim
        varchar status
        varchar origem
        text observacao
        integer consultation_id FK
        integer criado_por_user_id FK
        integer cancelado_por_user_id FK
        timestamptz cancelado_em
        timestamptz created_at
        timestamptz updated_at
    }
```

- **users** `0..1 ── 0..1` **patients**: a ficha do paciente pode ter uma conta de acesso (FK `patients.user_id → users.id`, **opcional**, `ON DELETE SET NULL`), e uma conta se liga a no máximo uma ficha (índice único parcial `uq_patients_user_id`). O prontuário existe sem conta — o paciente cadastrado pela recepção ainda não fez o primeiro acesso —, e excluir a conta desvincula a ficha sem apagar o prontuário. Contas de médico e de recepcionista não se ligam a ficha nenhuma.
- **users** `1 ──< N` **consultations** e **users** `1 ──< N` **prescriptions**: **toda** consulta e **toda** receita têm um médico dono — quem atendeu e quem prescreveu (FKs `consultations.medico_id` e `prescriptions.medico_id → users.id`, `NOT NULL`, `ON DELETE RESTRICT`). O dono é gravado da sessão de quem cria o registro, nunca do corpo da requisição. É a coluna sobre a qual as próximas entregas apoiam o isolamento por dono, a agenda e a busca — o prontuário continua sendo da clínica (qualquer médico lê); a autoria é que vai restringir a escrita e o escopo da busca.
- **users** `1 ──< N` **auth_tokens** (dono) e **users** `0..1 ──< N` **auth_tokens** (quem gerou): cada link descartável — de primeiro acesso ou de redefinição de senha — pertence a **uma** conta (FK `auth_tokens.user_id`, `NOT NULL`, `ON DELETE CASCADE`: apagar a conta apaga os links dela) e pode registrar quem o gerou, como a recepcionista que criou o acesso do paciente (FK `criado_por_user_id`, opcional, `ON DELETE SET NULL`: apagar quem gerou não derruba o acesso de quem recebeu).
- **patients** `1 ──< N` **consultations**: um paciente possui várias consultas; **toda** consulta pertence a um paciente (FK `consultations.paciente_id → patients.id`, `NOT NULL`, `ON DELETE CASCADE`).
- **patients** `1 ──< N` **prescriptions**: um paciente possui várias receitas; **toda** receita pertence a um paciente (FK `prescriptions.paciente_id → patients.id`, `NOT NULL`, `ON DELETE CASCADE`).
- **consultations** `N >──< N` **prescriptions**: uma receita pode constar em vários laudos e um laudo pode ter várias receitas — sempre do **mesmo paciente** (regra garantida na camada de serviço). O vínculo é materializado pela tabela de junção **consultation_prescriptions** (PK composta + duas FKs com `ON DELETE CASCADE`).

- **prescriptions** `1 ──< N` **prescription_items**: cada item da receita é um medicamento com a sua posologia (FK `prescription_items.prescription_id → prescriptions.id`, `NOT NULL`, `ON DELETE CASCADE`: apagar a receita apaga os itens). A receita antiga, só com o texto livre, continua válida sem nenhum item.
- **users** `1 ──< N` **exam_requests** e **patients** `1 ──< N` **exam_requests**: todo pedido de exame tem um médico dono e um paciente, como a receita (FKs `exam_requests.medico_id → users.id`, `ON DELETE RESTRICT`, e `exam_requests.paciente_id → patients.id`, `ON DELETE CASCADE`).
- **consultations** `0..1 ──< N` **exam_requests**: o pedido pode apontar a consulta em que foi feito (FK `exam_requests.consultation_id → consultations.id`, **opcional**, `ON DELETE SET NULL`: a consulta apagada pelo médico solta o pedido, que continua no prontuário). A consulta precisa ser do mesmo paciente do pedido (regra da camada de serviço, **400**).
- **exam_requests** `1 ──< 1..N` **exam_request_items**: um pedido lista **um ou mais** exames (FK `exam_request_items.exam_request_id → exam_requests.id`, `NOT NULL`, `ON DELETE CASCADE`). O "ao menos um" é da API; o banco aceitaria um pedido sem exame.
- **patients** `1 ──< N` **exam_results** e **users** `1 ──< N` **exam_results**: todo resultado de exame é de um paciente e tem quem o enviou — médico ou o próprio paciente (FKs `exam_results.paciente_id → patients.id`, `ON DELETE CASCADE`, e `exam_results.enviado_por_user_id → users.id`, `ON DELETE RESTRICT`).
- **exam_request_items** `0..1 ──< N` **exam_results**: o resultado pode responder a um exame do pedido (FK `exam_results.exam_request_item_id → exam_request_items.id`, **opcional**, `ON DELETE SET NULL`), e um exame pode ter vários resultados. O exame precisa ser de um pedido do mesmo paciente — regra da API.

- **users** `1 ──< N` **doctor_schedules**: cada linha é uma **janela de atendimento** do médico num dia da semana (FK `doctor_schedules.medico_id → users.id`, `NOT NULL`, `ON DELETE RESTRICT`). Um dia com dois turnos tem duas linhas; o almoço é a **ausência** de janela entre elas — não existe tabela de bloqueios.
- **users** `1 ──< N` **appointments** (o médico) e **patients** `1 ──< N` **appointments**: todo agendamento é de um médico e de um paciente (FKs `appointments.medico_id → users.id`, `ON DELETE RESTRICT`, e `appointments.paciente_id → patients.id`, `ON DELETE CASCADE`). O agendamento não é histórico clínico: excluir o cadastro de um paciente sem consulta nem receita leva junto os agendamentos dele; o paciente que já foi atendido tem consulta, e a consulta já impede a exclusão.
- **consultations** `0..1 ── 0..1` **appointments**: o agendamento realizado aponta a consulta que nasceu dele (FK `appointments.consultation_id → consultations.id`, opcional, **única** — uma consulta pertence a no máximo um agendamento —, `ON DELETE SET NULL`: a consulta apagada pelo médico solta o agendamento, que continua no registro da agenda).
- **users** `1 ──< N` **appointments** (quem criou) e **users** `0..1 ──< N` **appointments** (quem cancelou): o agendamento guarda a conta que o criou (`criado_por_user_id`, `NOT NULL`) e, se cancelado, a que cancelou (`cancelado_por_user_id`, opcional), ambas `ON DELETE RESTRICT` — as contas são desativadas, nunca apagadas.

> **Cardinalidade conferida com a DDL:** no diagrama, a barra dupla (`||`) só aparece do lado cuja FK é `NOT NULL` — toda consulta e toda receita têm um paciente e um médico, e todo vínculo tem uma consulta e uma receita. O círculo (`o`) marca o lado opcional: a ficha de paciente sem conta, a conta (de médico ou recepcionista) sem ficha, o paciente ainda sem consultas, a conta que não é dona de nenhum registro.

### Integridade garantida pelo banco
- **Sem prontuário órfão:** `paciente_id` é `NOT NULL` em consultas, receitas, pedidos e resultados de exame — o banco recusa registro clínico sem paciente.
- **Todo registro clínico tem autor, e o autor não some:** `medico_id` é `NOT NULL` em consultas, receitas e pedidos de exame, e a FK é `ON DELETE RESTRICT` — o banco **recusa apagar** a conta de um médico que atendeu ou prescreveu, porque isso apagaria ou deixaria sem autor o prontuário. Médico que sai da clínica é **desativado** (`is_active = false`), nunca apagado; a exclusão de conta do administrador só vale para a conta de equipe sem nenhum registro.
- **Exclusão em cascata:** apagar um paciente apaga, no próprio banco, as consultas, as receitas, os pedidos e os resultados de exame e os vínculos dele; apagar uma consulta ou uma receita apaga os seus vínculos; apagar uma receita ou um pedido apaga os seus itens. A API, porém, só exclui ficha **sem** histórico clínico (consulta, receita ou pedido → **409**): a cascata do paciente serve ao cadastro feito por engano. No ORM, os relacionamentos de `Patient` usam `cascade="all, delete-orphan"` + `passive_deletes=True`, delegando a exclusão ao banco.
- **E-mail único:** o índice único parcial `uq_patients_email_lower` (sobre `lower(email)`, só onde há e-mail) impede dois pacientes com o mesmo e-mail, mesmo com maiúsculas diferentes. A API grava o e-mail já normalizado (minúsculas) e traduz a violação em 409.
- **Papel coerente com a conta:** a CHECK `ck_users_doctor_fields` exige que o **médico** tenha CRM **e** especialidade, e que recepcionista e paciente não tenham nenhum dos dois — um `INSERT` de recepcionista com CRM é recusado pelo banco. A CHECK `ck_users_role` restringe o papel ao vocabulário do `enums.py` (`Papel`), e a FK `fk_users_specialty` (revisão `0019`) só aceita especialidade cadastrada em `specialties`, com `ON DELETE RESTRICT`: o banco recusa apagar especialidade que alguma conta usa.
- **Uma conta por e-mail e por CRM:** o índice único `uq_users_email_lower` (sobre `lower(email)`) recusa `a@x.com` quando já existe `A@x.com`; o `uq_users_crm` (parcial, só onde há CRM) impede dois médicos com o mesmo CRM.
- **Conta sem senha é um estado, não um erro:** `password_hash` nulo significa conta criada que ainda aguarda o primeiro acesso. A senha nunca é gravada em texto: só o hash bcrypt (`backend/app/utils/security.py`). `is_active`, `token_version`, `failed_attempts` e `locked_until` sustentam a desativação, a revogação de sessões e o bloqueio por tentativas das próximas entregas.
- **Status com vocabulário fechado:** a CHECK `ck_consultations_status` só aceita `pendente`, `processando`, `finalizada` e `erro_processamento` (o `StatusConsulta` de `backend/app/models/enums.py`) — um `UPDATE ... SET status='concluída'` é recusado pelo banco.
- **Causa da falha com vocabulário fechado:** a CHECK `ck_consultations_erro_detalhe` só aceita `audio_ilegivel`, `transcricao`, `laudo_tempo_esgotado`, `laudo_cota`, `laudo`, `banco` e `interrompido` (o `CausaErroProcessamento` de `backend/app/models/enums.py`). A coluna guarda um **código**, nunca a mensagem da exceção: o texto de um erro do Gemini ou do driver do banco pode trazer trecho da consulta, URL ou chave, e chegaria à tela do médico.
- **Origem com vocabulário fechado:** a CHECK `ck_consultations_origem` só aceita `ia_local` e `importado` (o `OrigemConsulta` de `backend/app/models/enums.py`), e a coluna é `NOT NULL DEFAULT 'ia_local'`: uma gravação que não informa a origem é uma consulta gravada na clínica.
- **Laudo importado fora do processamento da IA:** a CHECK `ck_consultations_importado` exige que uma linha com `origem = 'importado'` tenha `audio_path` nulo, `titulo`, `clinica_origem` e `data_documento` preenchidos e o `laudo` **ou** o `arquivo` (revisão `0017`: o PDF escaneado não tem texto, e o arquivo vale por ele). Sem áudio, não há o que transcrever: um `INSERT` de importado com `audio_path` é recusado pelo banco. A CHECK não alcança as consultas `ia_local`.
- **PDF do laudo importado coerente:** a CHECK `ck_consultations_arquivo` aceita `arquivo`, `nome_original` e `tamanho_bytes` só os três juntos, só no laudo importado e com tamanho positivo; o `UNIQUE` `consultations_arquivo_key` impede duas linhas apontando o mesmo PDF.
- **Link descartável guardado só como hash:** `auth_tokens.token_hash` é `CHAR(64)` com a CHECK `ck_auth_tokens_token_hash_sha256` (`token_hash ~ '^[0-9a-f]{64}$'`): o banco só aceita o **sha256 em hexadecimal** do token, e recusa o token em claro (43 caracteres em base64url) — quem lê a tabela não encontra nenhum valor que funcione como link. O índice único `uq_auth_tokens_token_hash` localiza o link pelo hash, e a CHECK `ck_auth_tokens_tipo` restringe o tipo a `primeiro_acesso` e `reset_senha` (o `TipoToken` do `enums.py`).
- **Links pendentes e histórico por conta:** o índice parcial `ix_auth_tokens_pendentes_expira_em` cobre só os links ainda não usados nem invalidados, e o `ix_auth_tokens_user_id_tipo_created_at` (`user_id, tipo, created_at DESC`) acha os links de uma conta, do mais novo ao mais antigo — o que serve para invalidar os anteriores e para limitar pedidos repetidos de redefinição.
- **Consulta por médico em ordem de data:** os índices `ix_consultations_medico_id_data` e `ix_prescriptions_medico_id_data` (`medico_id, data DESC`) servem às listagens "os registros deste médico, do mais recente ao mais antigo" da agenda e da busca.
- **Índice da busca sempre em dia:** `busca_tsv` é uma coluna **gerada** pelo próprio banco a partir de `titulo`, `laudo` e `clinica_origem`, e o índice GIN `ix_consultations_busca` a cobre. Editar o laudo reindexa sem nenhum código de aplicação, e nenhum `INSERT` ou `UPDATE` consegue gravar um valor nela.
- **Nenhum horário ocupado duas vezes:** o índice único **parcial** `uq_appointments_medico_id_inicio_ativo` (`medico_id, inicio`) vale só para os agendamentos **ativos** (`WHERE status IN ('agendado', 'confirmado')`). Dois agendamentos ativos do mesmo médico no mesmo início são recusados pelo próprio banco — inclusive quando dois pedidos chegam ao mesmo tempo, o que nenhuma checagem da aplicação garantiria sozinha. O `WHERE` é o que permite **reagendar** um horário cancelado: um índice total recusaria o novo agendamento por causa do antigo, já cancelado. Como a grade é fixa (todo agendamento começa numa fronteira da grade do médico), igualdade de início cobre o conflito real; a sobreposição de intervalos com `EXCLUDE USING gist` fica como trabalho futuro, com a DDL pronta no [07-pontos-de-atencao.md](07-pontos-de-atencao.md).
- **Agendamento coerente:** a CHECK `ck_appointments_fim_depois_do_inicio` (`fim > inicio`) recusa agendamento sem duração ou ao contrário; `ck_appointments_status` e `ck_appointments_origem` fecham o status (`agendado`, `confirmado`, `realizado`, `cancelado`, `faltou` — o `StatusAgendamento`) e a origem (`paciente`, `recepcao` — o `OrigemAgendamento`; o médico não agenda); e `ck_appointments_cancelamento` (`(status = 'cancelado') = (cancelado_em IS NOT NULL)`) amarra o status à data: não existe cancelado sem data nem ativo com data de cancelamento.
- **Janela válida e duração positiva:** `ck_doctor_schedules_dia_semana` aceita de 0 a 6 (0 = segunda, a mesma numeração do `date.weekday()` do Python), `ck_doctor_schedules_horario` exige `hora_inicio < hora_fim`, e `ck_users_duracao_consulta_min` exige duração maior que zero (o padrão é 30 minutos).
- **Datas com fuso:** as colunas de data são `timestamp with time zone` e guardam o instante em UTC — o backend as preenche com `agora()` (`backend/app/utils/datetime.py`, sempre com fuso), sem depender do fuso da sessão do banco; a API as devolve com o fuso explícito (ex.: `2026-06-08T21:58:43Z`) e o frontend as exibe no fuso do navegador.

### Como a autoria entrou num banco que já tinha dados (revisão `0006`)
Criar uma coluna `NOT NULL` direto numa tabela com linhas falha: as linhas existentes ficariam sem valor. A revisão faz em **três tempos, na mesma transação**: (1) cria `medico_id` aceitando nulo; (2) preenche as linhas existentes com o **primeiro médico ativo** (o de menor `id`); (3) só então torna a coluna `NOT NULL` e cria a FK e o índice. Se houver consulta ou receita e **nenhum médico ativo**, a própria revisão cria antes um **"Médico Legado"** (`medico.legado@medvoice.local`, CRM `LEGADO`, clínica geral, **inativo e sem senha** — não entra no sistema) para receber os registros, com `INSERT ... WHERE NOT EXISTS`: a migração nunca depende de um script rodado à mão, e `alembic upgrade head` funciona tanto num banco novo (vazio: o Legado não nasce) quanto no da demonstração (a consulta e a receita existentes foram para a médica da demo). O `downgrade` remove as colunas e o Legado — a autoria se perde, e um novo `upgrade` atribui tudo ao primeiro médico ativo.

### Como o laudo importado entrou sem tocar nas consultas existentes (revisão `0011`)
A revisão é **só aditiva**: quatro colunas que aceitam nulo, `origem` com `DEFAULT 'ia_local'` e duas CHECKs. O default classifica as consultas existentes sem nenhum `UPDATE`, e a CHECK de importado não alcança nenhuma delas. Por isso o código da versão anterior continua lendo e gravando consultas num banco já na `0011`: ele não conhece as colunas novas, e o banco preenche a origem. O laudo importado é uma linha de `consultations`, e não uma tabela à parte, para que o histórico do paciente continue sendo uma lista só e o laudo entre na busca sem código a mais.

- **A coluna `data` é a do evento clínico:** o laudo importado grava nela a data do documento, ao meio-dia no fuso local, e não o momento da importação. É ela que ordena o histórico.
- **Histórico em ordem cronológica:** o relacionamento `Patient.consultas` ordena por `data DESC, id DESC`, e é ele que a rota `GET /patients/{id}/consultations` devolve. Sem isso, a lista sairia na ordem de inserção, e um documento de 2019 importado hoje apareceria depois das consultas recentes.
- **`downgrade`:** remove as colunas e as CHECKs. Um laudo importado que já exista continuaria como consulta comum, sem a marca de origem e sem a clínica. Por isso o `downgrade` serve só a banco descartável.

### Como a busca por palavra-chave foi indexada (revisão `0012`)
A revisão cria a extensão `unaccent` (`IF NOT EXISTS`: o banco da demonstração já a tinha), a configuração de busca `public.medvoice_pt`, a coluna gerada `busca_tsv` e o índice GIN. Também é **só aditiva**: as consultas existentes são indexadas pelo próprio `ADD COLUMN`, sem `UPDATE`, e o código da versão anterior continua lendo e gravando, porque não conhece a coluna.

- **Configuração, e não função em volta do texto:** `medvoice_pt` é uma cópia de `portuguese` com `unaccent` antes do radical nas palavras acentuadas. Busca e índice geram os mesmos léxicos que `unaccent` + `portuguese` geraria, conferido nos 5 laudos da demonstração. A diferença aparece no trecho: com a configuração, o `ts_headline` marca a palavra no laudo original (`[[História]] clínica`). Com o texto passado por uma função, ou a palavra acentuada não é marcada, ou o trecho volta sem acento.
- **Pesos:** `titulo` A, `laudo` B, `clinica_origem` C. A **transcrição fica fora**: o laudo é o texto revisado pelo médico, e a transcrição é a saída bruta do Whisper, com a conversa de circunstância.
- **Cabeçalhos fora:** as linhas que começam com `### ` são retiradas antes de indexar. Todo laudo gerado pela IA tem os mesmos quatro títulos, e buscar `conduta` ou `queixa` devolveria todos. A palavra no corpo do texto continua valendo, e um documento importado sem esse marcador é indexado inteiro.
- **Teto de 100.000 caracteres na expressão:** acima de cerca de 1 MB de léxicos o `to_tsvector` falha (`string is too long for tsvector`, medido entre 924 mil e 1,06 milhão de caracteres de palavras únicas), e a falha derrubaria a gravação do laudo. Com o `left(..., 100000)`, nenhum gravador estoura: em 100.000 caracteres, o maior `tsvector` medido teve cerca de 350 KB. O excedente fica gravado, mas não é buscável (ver [07-pontos-de-atencao.md](07-pontos-de-atencao.md)).
- **No modelo:** `deferred(Column(TSVECTOR, Computed(..., persisted=True)))`. O `Computed` tira a coluna do `INSERT`, que o banco recusaria, e o `deferred` tira das listagens o `tsvector` de cada linha. Um teste compara a expressão do modelo com a da revisão.
- **`pg_dump` e restauração:** a configuração e a expressão usam nomes qualificados por schema, e a restauração, que roda com `search_path` vazio, recalculou a coluna: restauração com saída 0, busca e `INSERT` novo funcionando na cópia.
- **`downgrade`:** remove o índice, a coluna e a configuração, e **mantém a extensão**, que pode ter sido instalada antes da revisão.

**ILIKE × full-text, medido em 2026-11-04 nos 5 laudos do banco da demonstração:**

| Termo buscado | Full-text | `ILIKE '%termo%'` | O que mostra |
|---|---:|---:|---|
| `reducao` | 2 | 0 | sem acento: o texto traz "redução" |
| `cabeca` | 1 | 0 | sem acento: o texto traz "cabeça" |
| `nauseas` | 1 | 0 | sem acento: o texto traz "náuseas" |
| `nausea` | 1 | 0 | radical: o singular acha o plural |
| `cardiaca` | 1 | 0 | sem acento: o texto traz "cardíaca" |
| `doenca` | 1 | 0 | sem acento: o texto traz "doença" |
| `ida` | 0 | 4 | falso positivo do `ILIKE`: casa dentro de outras palavras |
| `conduta` | 1 | 5 | o `ILIKE` conta o título da seção, presente em todo laudo |
| `queixa` | 0 | 5 | a palavra só aparece no título da seção |

Com o acento digitado, o `ILIKE` acha a mesma forma exata (`redução`: 2). São poucos laudos: os números ilustram o comportamento e não medem desempenho.

**`EXPLAIN`, medido em 2026-11-04 num banco descartável, com laudos sintéticos:**

| Linhas em `consultations` | Termo presente em | Plano |
|---:|---:|---|
| 5.000 | 1% das linhas | `Seq Scan`: com tabela pequena, ler tudo custa menos |
| 5.000, com `enable_seqscan = off` | 1% das linhas | `Bitmap Index Scan on ix_consultations_busca` |
| 50.000 | 0,02% das linhas | `Bitmap Index Scan on ix_consultations_busca`, com `medico_id` como filtro |

O planejador escolhe sozinho: com os poucos laudos da demonstração, espera-se `Seq Scan`, e isso não indica falta do índice. A suíte prova com `enable_seqscan = off` que o índice serve à consulta.

### Como os itens da receita e os pedidos de exame entraram (revisão `0013`)
A revisão é **só aditiva**: cria `prescription_items`, `exam_requests` e `exam_request_items`, com as FKs e os índices, e não altera nenhuma coluna de `prescriptions`. As receitas existentes continuam como estavam, com o texto em `conteudo` e nenhum item, e o código da versão anterior continua lendo e gravando receitas num banco já na `0013`.

- **Itens em tabela, e não texto:** medicamento e posologia em colunas próprias deixam a receita imprimível em lista e editável item a item. A ordem de exibição é a coluna `ordem` (a posição na lista enviada), com o `id` como desempate.
- **Ids estáveis no pedido:** ao editar um pedido, o exame enviado com o `id` é o **mesmo registro**, atualizado; sem `id`, é exame novo; o que não vem, sai. O resultado do exame vai se pendurar nesse `id`, e por isso ele não pode ser trocado a cada edição. Já os itens da receita são substituídos inteiros a cada edição, porque nada aponta para eles.
- **Ordenação do prontuário:** os índices `ix_exam_requests_paciente_id_data` (`paciente_id, data DESC`) e `ix_exam_requests_medico_id_data` (`medico_id, data DESC`) servem, do mais recente ao mais antigo, à lista de pedidos do paciente e, como nas outras tabelas clínicas, a uma listagem por médico (ainda sem rota).
- **`downgrade`:** apaga as três tabelas, e com elas os itens e os pedidos já gravados. Por isso só serve a banco descartável; o banco da demonstração recebeu a revisão depois de um `pg_dump`.

### Como os resultados de exame entraram (revisão `0014`)
A revisão é **só aditiva**: cria `exam_results`, com as FKs, os índices e a coluna de busca, e não altera nenhuma tabela existente. O PDF fica no disco (`UPLOAD_DIR_DOCUMENTOS`), e o banco guarda o nome sorteado do arquivo, o nome original, o tamanho e o texto extraído.

- **Quem enviou e de onde:** `enviado_por_user_id` é a conta da sessão (médico ou paciente) e `origem` (`medico` ou `paciente`, por CHECK) é o selo "enviado pelo paciente". A FK é `ON DELETE RESTRICT`, como a autoria dos outros registros clínicos.
- **Ligado a um exame, sem prender o pedido:** `exam_request_item_id` é opcional e `ON DELETE SET NULL`; vários resultados podem apontar o mesmo exame. A API recusa (**409**) tirar do pedido um exame com resultado e excluir o pedido com resultado, para o vínculo não se perder em silêncio.
- **A busca no texto do PDF:** `busca_tsv` é coluna **gerada** (`GENERATED ALWAYS ... STORED`), com o título (peso A) e os primeiros 100.000 caracteres do texto (peso B), na mesma configuração `public.medvoice_pt` dos laudos, e índice GIN `ix_exam_results_busca`. Como nos laudos, a coluna e o `texto` são **adiados** no ORM: a lista do prontuário só pergunta se há texto (`tem_texto`).
- **O arquivo é único:** `arquivo` tem `UNIQUE` (`exam_results_arquivo_key`): duas linhas nunca apontam o mesmo PDF.
- **Ordenação do prontuário:** `ix_exam_results_paciente_id_created_at` (`paciente_id, created_at DESC`) serve à lista do paciente, do mais recente ao mais antigo.
- **`downgrade`:** apaga a tabela e, com ela, os resultados gravados (os PDFs ficariam órfãos no disco). Por isso só serve a banco descartável; o banco da demonstração recebeu a revisão depois de um `pg_dump`.

### Como a verificação do laudo entrou (revisão `0015`)
A revisão é **só aditiva**: uma coluna `consultations.verificacao_laudo`, `jsonb`, que aceita nulo, sem preenchimento das consultas existentes (para elas, a verificação nunca existiu). O código da versão anterior continua lendo e gravando consultas, porque não conhece a coluna.

- **JSON, e não colunas:** o valor é o resultado inteiro da conferência, `{"apoiado": bool, "secoes_sem_apoio": [...], "numeros_sem_apoio": [...]}`, lido e gravado de uma vez pelo DTO `VerificacaoLaudo`. Nenhuma consulta filtra por ele, e por isso não há índice.
- **Vale para o texto da IA:** só o processamento grava a coluna; o `PUT` que traz o `laudo` e o upload de um áudio novo a voltam a nulo, e no laudo importado ela fica nula. Método e limites da conferência: [09-avaliacao-do-laudo.md](09-avaliacao-do-laudo.md).
- **`downgrade`:** remove a coluna e, com ela, as verificações gravadas, sem tocar no laudo. O banco da demonstração recebeu a revisão depois de um `pg_dump`.

### Como o administrador entrou (revisão `0016`)
A revisão só troca a CHECK `ck_users_role`: `DROP` da antiga e `CREATE` da nova, que aceita também `administrador`. Nenhuma coluna nova, nenhuma conta tocada: as contas existentes continuam com os três papéis de antes, e o código da versão anterior continua funcionando.

- **Sem coluna para "tem senha":** a resposta do administrador diz se a conta já criou a senha por `User.tem_senha`, um `column_property` (`password_hash IS NOT NULL`) calculado na mesma consulta da conta — o hash nunca sai do banco para chegar a esse booleano.
- **`acesso_ativo` passou a exigir conta ativa:** o `EXISTS` do `Patient.acesso_ativo` confere agora conta ligada, senha criada **e** `is_active`; a conta de paciente inativada pelo administrador aparece sem acesso. É regra de aplicação, sem migração.
- **Conta de administrador:** nasce só pelo `backend/scripts/criar_admin.py` (a senha por `getpass`), nunca pela API.
- **`downgrade` não apaga conta:** com alguma conta de administrador no banco, a descida **falha** com um erro que diz quantas há, e a CHECK continua a de quatro papéis — quem decide o destino dessas contas é uma pessoa, à mão. Sem administrador, volta a CHECK de três papéis. O banco da demonstração recebeu a revisão depois de um `pg_dump`.

### Como o PDF do laudo importado entrou (revisão `0017`)
A revisão é **aditiva**: três colunas em `consultations` que aceitam nulo (`arquivo`, `nome_original`, `tamanho_bytes`), o `UNIQUE` do arquivo e a CHECK `ck_consultations_arquivo`, sem preenchimento: os laudos importados como texto ficam sem arquivo e continuam legíveis e na busca. A única troca é a da CHECK `ck_consultations_importado`, que **afrouxa**: o `laudo` obrigatório passa a ser `laudo` **ou** `arquivo`.

- **O PDF fica no disco, como o resultado de exame:** a mesma pasta (`UPLOAD_DIR_DOCUMENTOS`), o mesmo nome sorteado (`uuid4` + `.pdf`) e o mesmo limite de tamanho; o banco guarda o nome sorteado, o nome original e o tamanho.
- **O texto do PDF é o laudo:** o texto extraído vai para a coluna `laudo`, e por isso entra na `busca_tsv` sem nenhuma mudança no índice. PDF sem texto (escaneado) grava `laudo` nulo: o laudo continua achado pelo título, pela clínica e pelo nome do paciente, mas não pelo conteúdo.
- **`downgrade` não apaga a referência ao PDF:** com algum laudo importado por arquivo no banco, a descida **falha** com um erro que diz quantos há — descer apagaria a única ligação entre o laudo e o arquivo guardado. Sem nenhum, volta a CHECK antiga e saem as colunas. O banco da demonstração recebeu a revisão depois de um `pg_dump`.

### Ciclo de vida do agendamento (revisão `0010`)
O banco guarda o status e garante o vocabulário e a coerência com o cancelamento; as transições — quem pode mudar o quê, e quando — são aplicadas pelo service da agenda.

```mermaid
stateDiagram-v2
    [*] --> agendado : paciente ou recepção agenda
    agendado --> confirmado : check-in na recepção
    agendado --> cancelado : paciente ou recepção cancela
    confirmado --> cancelado : recepção cancela
    agendado --> faltou : recepção, depois do fim do horário
    agendado --> realizado : médico atende (a consulta gravada)
    confirmado --> realizado : médico atende (a consulta gravada)
    cancelado --> [*]
    faltou --> [*]
    realizado --> [*]
```

- **Ocupam o horário:** `agendado` e `confirmado` — os mesmos dois do `WHERE` do índice parcial. Os outros três são **terminais** e liberam o horário.
- **`confirmado` é o check-in na recepção**, não uma confirmação por e-mail.
- **Nada é apagado:** cancelar e marcar falta são transições, e o registro fica (é informação administrativa).
- **`realizado` só nasce da consulta:** o médico atende um agendamento `agendado` ou `confirmado` — o paciente pode ser atendido sem ter passado pelo check-in —, e a mudança acontece junto com a criação da consulta, nunca por uma mudança de status avulsa.
- **`confirmado → faltou` não existe:** quem fez o check-in está na clínica.
- A matriz de quem pode cada transição está no [02-arquitetura.md](02-arquitetura.md); a tabela no código e as guardas de tempo, no [05-padroes-de-projeto.md](05-padroes-de-projeto.md).

---

### Como o telefone da conta entrou (revisão `0018`)
A revisão é **aditiva**: uma coluna `users.phone varchar(20)` que aceita nulo. Nenhuma conta é tocada: todas sobem com o telefone nulo.

- **Quem grava:** só o médico e a recepção, cada um na própria conta, pelo Meu perfil (`PUT /perfil`). O paciente segue com o telefone da ficha (`patients.phone`), e o administrador não vê nem edita o telefone da equipe.
- **O tamanho:** o banco recusa mais de 20 caracteres; a API recusa antes, com **422**, e grava nulo quando o campo vem vazio.
- **`downgrade` não apaga telefone:** com alguma conta com telefone, a descida **falha** com um erro que diz quantas há, e a coluna fica; sem nenhum, a coluna sai.

### Como as especialidades viraram tabela (revisão `0019`)
Até a `0018`, a especialidade era uma lista fixa: o enum `Especialidade` no código e a CHECK `ck_users_specialty` no banco. A revisão cria a tabela `specialties`, insere as 8 de antes com o mesmo **código** e o nome que a tela já mostrava (`clinica_geral` → "Clínica geral"…), troca a CHECK pela FK `fk_users_specialty` e não toca nenhuma conta: `users.specialty` continua `varchar(30)` com os mesmos valores.

- **O código é a chave e nunca muda:** é ele que a conta guarda e que a API devolve em `specialty`. Renomear troca só o `name`; uma especialidade nova ganha o código pelo nome (sem acento, em minúsculas, com `_`), e a CHECK `ck_specialties_code` (`^[a-z0-9_]+$`) recusa outro formato. O índice único `uq_specialties_name_lower` impede dois nomes iguais sem diferenciar maiúsculas.
- **O nome vai junto nas respostas:** `specialty_nome` na lista de médicos, na conta do administrador e no Meu perfil, e `medico_especialidade_nome` no agendamento, lidos pelo relacionamento `User.especialidade`.
- **Código anterior compatível:** a versão anterior da aplicação grava os mesmos 8 códigos, que a FK aceita.
- **`downgrade` não apaga especialidade criada:** se houver alguma além das 8 de antes, a descida **falha** com um erro que diz quantas há; sem nenhuma, a FK sai, a CHECK das 8 volta e a tabela é apagada (nome trocado e inativação das 8 se perdem, porque a lista fixa não os guarda). O banco da demonstração recebeu a revisão depois de um `pg_dump`.

## DDL real (extraída do PostgreSQL via `pg_dump --schema-only`, revisão `0020`)

```sql
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;

CREATE TEXT SEARCH CONFIGURATION public.medvoice_pt (PARSER = pg_catalog."default");
-- mesmos mapeamentos de pg_catalog.portuguese, exceto:
ALTER TEXT SEARCH CONFIGURATION public.medvoice_pt
    ALTER MAPPING FOR hword, hword_part, word WITH public.unaccent, portuguese_stem;

CREATE TABLE public.users (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('users_id_seq')
    name character varying NOT NULL,
    email character varying NOT NULL,
    password_hash character varying,
    role character varying(20) NOT NULL,
    specialty character varying(30),
    crm character varying(20),
    is_active boolean DEFAULT true NOT NULL,
    token_version integer DEFAULT 1 NOT NULL,
    password_changed_at timestamp with time zone,
    failed_attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    duracao_consulta_min smallint DEFAULT '30'::smallint NOT NULL,
    phone character varying(20),
    CONSTRAINT ck_users_doctor_fields CHECK (((((role)::text = 'medico'::text) AND (crm IS NOT NULL) AND (specialty IS NOT NULL)) OR (((role)::text <> 'medico'::text) AND (crm IS NULL) AND (specialty IS NULL)))),
    CONSTRAINT ck_users_duracao_consulta_min CHECK ((duracao_consulta_min > 0)),
    CONSTRAINT ck_users_role CHECK (((role)::text = ANY ((ARRAY['medico'::character varying, 'recepcionista'::character varying, 'paciente'::character varying, 'administrador'::character varying])::text[])))
);

CREATE TABLE public.specialties (
    code character varying(30) NOT NULL,
    name character varying(60) NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_specialties_code CHECK (((code)::text ~ '^[a-z0-9_]+$'::text))
);

CREATE TABLE public.patients (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('patients_id_seq')
    name character varying,
    age integer,
    gender character varying,
    email character varying,
    phone character varying,
    observations character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id integer
);

CREATE TABLE public.consultations (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('consultations_id_seq')
    paciente_id integer NOT NULL,
    data timestamp with time zone DEFAULT now(),
    audio_path character varying,
    transcricao text,
    laudo text,
    status character varying(20),
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    medico_id integer NOT NULL,
    liberado_em timestamp with time zone,
    erro_detalhe character varying(30),
    origem character varying(20) DEFAULT 'ia_local'::character varying NOT NULL,
    titulo character varying(120),
    clinica_origem character varying(120),
    medico_externo character varying(120),
    data_documento date,
    busca_tsv tsvector GENERATED ALWAYS AS (((setweight(to_tsvector('public.medvoice_pt'::regconfig, (COALESCE(titulo, ''::character varying))::text), 'A'::"char") || setweight(to_tsvector('public.medvoice_pt'::regconfig, "left"(regexp_replace(COALESCE(laudo, ''::text), '^### .*$'::text, ''::text, 'gn'::text), 100000)), 'B'::"char")) || setweight(to_tsvector('public.medvoice_pt'::regconfig, (COALESCE(clinica_origem, ''::character varying))::text), 'C'::"char"))) STORED,
    verificacao_laudo jsonb,
    arquivo character varying(64),
    nome_original character varying(200),
    tamanho_bytes integer,
    laudo_a_mao boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_consultations_arquivo CHECK ((((arquivo IS NULL) AND (nome_original IS NULL) AND (tamanho_bytes IS NULL)) OR (((origem)::text = 'importado'::text) AND (arquivo IS NOT NULL) AND (nome_original IS NOT NULL) AND (tamanho_bytes IS NOT NULL) AND (tamanho_bytes > 0)))),
    CONSTRAINT ck_consultations_erro_detalhe CHECK (((erro_detalhe)::text = ANY ((ARRAY['audio_ilegivel'::character varying, 'transcricao'::character varying, 'laudo_tempo_esgotado'::character varying, 'laudo_cota'::character varying, 'laudo'::character varying, 'banco'::character varying, 'interrompido'::character varying])::text[]))),
    CONSTRAINT ck_consultations_importado CHECK ((((origem)::text <> 'importado'::text) OR ((audio_path IS NULL) AND ((laudo IS NOT NULL) OR (arquivo IS NOT NULL)) AND (titulo IS NOT NULL) AND (clinica_origem IS NOT NULL) AND (data_documento IS NOT NULL)))),
    CONSTRAINT ck_consultations_laudo_a_mao CHECK (((NOT laudo_a_mao) OR ((origem)::text = 'ia_local'::text))),
    CONSTRAINT ck_consultations_origem CHECK (((origem)::text = ANY ((ARRAY['ia_local'::character varying, 'importado'::character varying])::text[]))),
    CONSTRAINT ck_consultations_status CHECK (((status)::text = ANY ((ARRAY['pendente'::character varying, 'processando'::character varying, 'finalizada'::character varying, 'erro_processamento'::character varying])::text[])))
);

CREATE TABLE public.prescriptions (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('prescriptions_id_seq')
    paciente_id integer NOT NULL,
    data timestamp with time zone DEFAULT now(),
    titulo character varying,
    conteudo text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    medico_id integer NOT NULL
);

CREATE TABLE public.consultation_prescriptions (
    consultation_id integer NOT NULL,
    prescription_id integer NOT NULL
);

CREATE TABLE public.prescription_items (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('prescription_items_id_seq')
    prescription_id integer NOT NULL,
    ordem smallint NOT NULL,
    medicamento character varying(200) NOT NULL,
    posologia character varying(500) NOT NULL
);

CREATE TABLE public.exam_requests (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('exam_requests_id_seq')
    paciente_id integer NOT NULL,
    medico_id integer NOT NULL,
    consultation_id integer,
    data timestamp with time zone DEFAULT now() NOT NULL,
    indicacao_clinica character varying(1000),
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.exam_request_items (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('exam_request_items_id_seq')
    exam_request_id integer NOT NULL,
    ordem smallint NOT NULL,
    descricao character varying(200) NOT NULL
);

CREATE TABLE public.exam_results (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('exam_results_id_seq')
    paciente_id integer NOT NULL,
    exam_request_item_id integer,
    origem character varying(20) NOT NULL,
    enviado_por_user_id integer NOT NULL,
    titulo character varying(200),
    nome_original character varying(200) NOT NULL,
    arquivo character varying(64) NOT NULL,
    tamanho_bytes integer NOT NULL,
    texto text,
    busca_tsv tsvector GENERATED ALWAYS AS ((setweight(to_tsvector('public.medvoice_pt'::regconfig, (COALESCE(titulo, ''::character varying))::text), 'A'::"char") || setweight(to_tsvector('public.medvoice_pt'::regconfig, "left"(COALESCE(texto, ''::text), 100000)), 'B'::"char"))) STORED,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_exam_results_origem CHECK (((origem)::text = ANY ((ARRAY['medico'::character varying, 'paciente'::character varying])::text[]))),
    CONSTRAINT ck_exam_results_tamanho_bytes CHECK ((tamanho_bytes > 0))
);

CREATE TABLE public.auth_tokens (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('auth_tokens_id_seq')
    user_id integer NOT NULL,
    tipo character varying(20) NOT NULL,
    token_hash character(64) NOT NULL,
    expira_em timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    invalidado_em timestamp with time zone,
    criado_por_user_id integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_auth_tokens_tipo CHECK (((tipo)::text = ANY ((ARRAY['primeiro_acesso'::character varying, 'reset_senha'::character varying])::text[]))),
    CONSTRAINT ck_auth_tokens_token_hash_sha256 CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);

CREATE TABLE public.doctor_schedules (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('doctor_schedules_id_seq')
    medico_id integer NOT NULL,
    dia_semana smallint NOT NULL,
    hora_inicio time without time zone NOT NULL,
    hora_fim time without time zone NOT NULL,
    CONSTRAINT ck_doctor_schedules_dia_semana CHECK (((dia_semana >= 0) AND (dia_semana <= 6))),
    CONSTRAINT ck_doctor_schedules_horario CHECK ((hora_inicio < hora_fim))
);

CREATE TABLE public.appointments (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('appointments_id_seq')
    medico_id integer NOT NULL,
    paciente_id integer NOT NULL,
    inicio timestamp with time zone NOT NULL,
    fim timestamp with time zone NOT NULL,
    status character varying(20) DEFAULT 'agendado'::character varying NOT NULL,
    origem character varying(20) NOT NULL,
    observacao text,
    consultation_id integer,
    criado_por_user_id integer NOT NULL,
    cancelado_por_user_id integer,
    cancelado_em timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_appointments_cancelamento CHECK ((((status)::text = 'cancelado'::text) = (cancelado_em IS NOT NULL))),
    CONSTRAINT ck_appointments_fim_depois_do_inicio CHECK ((fim > inicio)),
    CONSTRAINT ck_appointments_origem CHECK (((origem)::text = ANY ((ARRAY['paciente'::character varying, 'recepcao'::character varying])::text[]))),
    CONSTRAINT ck_appointments_status CHECK (((status)::text = ANY ((ARRAY['agendado'::character varying, 'confirmado'::character varying, 'realizado'::character varying, 'cancelado'::character varying, 'faltou'::character varying])::text[])))
);

ALTER TABLE ONLY public.users ADD CONSTRAINT users_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.specialties ADD CONSTRAINT specialties_pkey PRIMARY KEY (code);
ALTER TABLE ONLY public.patients ADD CONSTRAINT patients_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.consultations ADD CONSTRAINT consultations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.prescriptions ADD CONSTRAINT prescriptions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_pkey PRIMARY KEY (consultation_id, prescription_id);
ALTER TABLE ONLY public.prescription_items ADD CONSTRAINT prescription_items_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.exam_requests ADD CONSTRAINT exam_requests_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.exam_request_items ADD CONSTRAINT exam_request_items_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.exam_results ADD CONSTRAINT exam_results_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.consultations ADD CONSTRAINT consultations_arquivo_key UNIQUE (arquivo);
ALTER TABLE ONLY public.exam_results ADD CONSTRAINT exam_results_arquivo_key UNIQUE (arquivo);
ALTER TABLE ONLY public.auth_tokens ADD CONSTRAINT auth_tokens_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.auth_tokens ADD CONSTRAINT uq_auth_tokens_token_hash UNIQUE (token_hash);
ALTER TABLE ONLY public.doctor_schedules ADD CONSTRAINT doctor_schedules_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.appointments ADD CONSTRAINT appointments_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.appointments ADD CONSTRAINT uq_appointments_consultation_id UNIQUE (consultation_id);

CREATE INDEX ix_appointments_paciente_id ON public.appointments USING btree (paciente_id);
CREATE INDEX ix_auth_tokens_pendentes_expira_em ON public.auth_tokens USING btree (expira_em) WHERE ((used_at IS NULL) AND (invalidado_em IS NULL));
CREATE INDEX ix_auth_tokens_user_id_tipo_created_at ON public.auth_tokens USING btree (user_id, tipo, created_at DESC);
CREATE INDEX ix_doctor_schedules_medico_id_dia_semana ON public.doctor_schedules USING btree (medico_id, dia_semana);
CREATE INDEX ix_consultations_medico_id_data ON public.consultations USING btree (medico_id, data DESC);
CREATE INDEX ix_consultations_busca ON public.consultations USING gin (busca_tsv);
CREATE INDEX ix_patients_name ON public.patients USING btree (name);
CREATE INDEX ix_prescriptions_medico_id_data ON public.prescriptions USING btree (medico_id, data DESC);
CREATE INDEX ix_prescription_items_prescription_id_ordem ON public.prescription_items USING btree (prescription_id, ordem);
CREATE INDEX ix_exam_requests_medico_id_data ON public.exam_requests USING btree (medico_id, data DESC);
CREATE INDEX ix_exam_requests_paciente_id_data ON public.exam_requests USING btree (paciente_id, data DESC);
CREATE INDEX ix_exam_request_items_exam_request_id_ordem ON public.exam_request_items USING btree (exam_request_id, ordem);
CREATE INDEX ix_exam_results_busca ON public.exam_results USING gin (busca_tsv);
CREATE INDEX ix_exam_results_exam_request_item_id ON public.exam_results USING btree (exam_request_item_id);
CREATE INDEX ix_exam_results_paciente_id_created_at ON public.exam_results USING btree (paciente_id, created_at DESC);
CREATE UNIQUE INDEX uq_appointments_medico_id_inicio_ativo ON public.appointments USING btree (medico_id, inicio) WHERE ((status)::text = ANY ((ARRAY['agendado'::character varying, 'confirmado'::character varying])::text[]));
CREATE UNIQUE INDEX uq_patients_email_lower ON public.patients USING btree (lower((email)::text)) WHERE (email IS NOT NULL);
CREATE UNIQUE INDEX uq_patients_user_id ON public.patients USING btree (user_id) WHERE (user_id IS NOT NULL);
CREATE UNIQUE INDEX uq_users_crm ON public.users USING btree (crm) WHERE (crm IS NOT NULL);
CREATE UNIQUE INDEX uq_users_email_lower ON public.users USING btree (lower((email)::text));
CREATE UNIQUE INDEX uq_specialties_name_lower ON public.specialties USING btree (lower((name)::text));

ALTER TABLE ONLY public.users
    ADD CONSTRAINT fk_users_specialty FOREIGN KEY (specialty) REFERENCES public.specialties(code) ON DELETE RESTRICT;
ALTER TABLE ONLY public.auth_tokens
    ADD CONSTRAINT auth_tokens_criado_por_user_id_fkey FOREIGN KEY (criado_por_user_id) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.auth_tokens
    ADD CONSTRAINT auth_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.patients
    ADD CONSTRAINT patients_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.consultations
    ADD CONSTRAINT consultations_medico_id_fkey FOREIGN KEY (medico_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.consultations
    ADD CONSTRAINT consultations_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.prescriptions
    ADD CONSTRAINT prescriptions_medico_id_fkey FOREIGN KEY (medico_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.prescriptions
    ADD CONSTRAINT prescriptions_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_consultation_id_fkey FOREIGN KEY (consultation_id) REFERENCES public.consultations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_prescription_id_fkey FOREIGN KEY (prescription_id) REFERENCES public.prescriptions(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.prescription_items
    ADD CONSTRAINT prescription_items_prescription_id_fkey FOREIGN KEY (prescription_id) REFERENCES public.prescriptions(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.exam_requests
    ADD CONSTRAINT exam_requests_consultation_id_fkey FOREIGN KEY (consultation_id) REFERENCES public.consultations(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.exam_requests
    ADD CONSTRAINT exam_requests_medico_id_fkey FOREIGN KEY (medico_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.exam_requests
    ADD CONSTRAINT exam_requests_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.exam_request_items
    ADD CONSTRAINT exam_request_items_exam_request_id_fkey FOREIGN KEY (exam_request_id) REFERENCES public.exam_requests(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.exam_results
    ADD CONSTRAINT exam_results_enviado_por_user_id_fkey FOREIGN KEY (enviado_por_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.exam_results
    ADD CONSTRAINT exam_results_exam_request_item_id_fkey FOREIGN KEY (exam_request_item_id) REFERENCES public.exam_request_items(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.exam_results
    ADD CONSTRAINT exam_results_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.doctor_schedules
    ADD CONSTRAINT doctor_schedules_medico_id_fkey FOREIGN KEY (medico_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_medico_id_fkey FOREIGN KEY (medico_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_consultation_id_fkey FOREIGN KEY (consultation_id) REFERENCES public.consultations(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_criado_por_user_id_fkey FOREIGN KEY (criado_por_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_cancelado_por_user_id_fkey FOREIGN KEY (cancelado_por_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
```

> Omitidos acima: as onze sequências `*_id_seq` (auto-incremento das PKs) e a tabela técnica `alembic_version`. A extensão `unaccent` entra pela revisão `0012`, e `medvoice_pt` depende dela. O banco de desenvolvimento também tem a extensão `pg_trgm`, instalada fora das migrações e sem nenhum objeto que dependa dela.

---

## Dicionário de dados

Cada tabela separa **duas camadas de regra**:
- **Banco (PostgreSQL):** o que a DDL acima garante — `NOT NULL`, `CHECK`, índice único, FK, `DEFAULT`. Vale para **qualquer** escrita: API, `psql`, migração, script.
- **Aplicação (API, serviço, script):** o que só o backend valida — os schemas Pydantic (`backend/app/schemas/`), as regras dos services e o script de bootstrap. Vale só para o que entra por ele: um `INSERT` direto no banco não passa por essa camada.

### `users`
> As contas da demonstração nascem pelo `backend/scripts/criar_usuario.py` e a de administrador pelo `backend/scripts/criar_admin.py`; pela API, o `/auth` faz login, sessão e troca de senha, e a gestão de contas (`/admin`, só o administrador) cria, edita, inativa, ativa e exclui contas de médico e de recepção. A coluna **Aplicação** descreve o que os scripts, o `UserRepository`, o `/auth`, o `/admin` e o DTO de sessão `CurrentUser` garantem. Uma conta de médico com consultas ou receitas **não pode ser apagada** (FKs `medico_id` com `ON DELETE RESTRICT`).

| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`users_id_seq`) | — |
| `name` | varchar | `NOT NULL` | — |
| `email` | varchar | `NOT NULL`; **único sem diferenciar maiúsculas** (`uq_users_email_lower`) | é o login; a busca ignora maiúsculas e espaços (`UserRepository.get_by_email`); o script grava em minúsculas |
| `password_hash` | varchar | pode ser nulo: **nulo = conta aguardando o primeiro acesso** | só recebe hash bcrypt (`hash_senha`); senha acima de 72 bytes é recusada, nunca cortada; o script exige no mínimo 8 caracteres; nenhuma resposta o expõe (o `CurrentUser` não tem o campo) |
| `role` | varchar(20) | `NOT NULL`; **CHECK `ck_users_role`**: `medico`, `recepcionista`, `paciente`, `administrador` (revisão `0016`) | enum `Papel` (`enums.py`); o administrador cria só `medico` e `recepcionista`, e nenhuma rota muda o papel de uma conta |
| `specialty` | varchar(30) | **FK `fk_users_specialty`** → `specialties.code`, `ON DELETE RESTRICT` (revisão `0019`); obrigatória para médico e proibida nos outros papéis (**CHECK `ck_users_doctor_fields`**) | na gestão de contas, código inexistente → **400**; especialidade **inativa** → **409** ao criar, ao trocar e ao ativar a conta do médico (todo médico ativo tem especialidade ativa) |
| `crm` | varchar(20) | obrigatório para médico e proibido nos outros papéis (`ck_users_doctor_fields`); único onde houver (`uq_users_crm`, parcial) | na gestão de contas, formato `^\d{4,7}-[A-Za-z]{2}$` (`123456-SP`), gravado em maiúsculas; CRM de outra conta → **409** |
| `phone` | varchar(20) | nulo permitido (revisão `0018`) | só médico e recepção, na própria conta pelo `PUT /perfil`; até 20 caracteres, vazio grava nulo |
| `is_active` | boolean | `NOT NULL`, `DEFAULT true` | desativar bloqueia o acesso sem apagar a conta; o administrador inativa e ativa (inativar também incrementa `token_version`) |
| `token_version` | integer | `NOT NULL`, `DEFAULT 1` | vai no token de sessão (claim `ver`); incrementá-la invalida os tokens já emitidos (Sprint 2) |
| `password_changed_at` | timestamptz | pode ser nulo | o script grava `agora()` junto com a senha |
| `failed_attempts` | integer | `NOT NULL`, `DEFAULT 0` | tentativas de login erradas seguidas (Sprint 2) |
| `locked_until` | timestamptz | pode ser nulo | bloqueio temporário por excesso de tentativas (Sprint 2) |
| `duracao_consulta_min` | smallint | `NOT NULL`, `DEFAULT 30`; **CHECK `ck_users_duracao_consulta_min`** (> 0) (revisão `0010`: as contas existentes receberam 30) | a duração do slot da agenda do médico; nas outras contas não é usada; na gestão de contas, de 10 a 240 |
| `created_at` | timestamptz | `NOT NULL`, `DEFAULT now()` | o ORM grava `agora()` |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** — o banco não a atualiza sozinho | o ORM a atualiza a cada alteração (um `UPDATE` direto no banco não mexe nela) |

### `specialties` (especialidades)
> Nasceu na revisão `0019` com as 8 especialidades de antes. O administrador mantém a lista; a conta de médico aponta para ela por `users.specialty`.

| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `code` | varchar(30) | PK; **CHECK `ck_specialties_code`** (`^[a-z0-9_]+$`) | gerado do nome na criação e nunca alterado; é o valor de `specialty` na API |
| `name` | varchar(60) | `NOT NULL`; **único sem diferenciar maiúsculas** (`uq_specialties_name_lower`) | o nome mostrado nas telas |
| `is_active` | boolean | `NOT NULL`, `DEFAULT true` | inativa não pode ser escolhida para médico nem ter médico ativo |
| `created_at` | timestamptz | `NOT NULL`, `DEFAULT now()` | o ORM grava `agora()` |

### `patients`
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`patients_id_seq`) | — |
| `name` | varchar | **pode ser nulo**; indexado (`ix_patients_name`) | **obrigatório**, 2 a 100 caracteres |
| `age` | integer | pode ser nulo; **sem faixa** | opcional, 0 a 150 |
| `gender` | varchar | pode ser nulo | opcional, 1 a 30 caracteres; texto em branco vira nulo |
| `email` | varchar | pode ser nulo; **único sem diferenciar maiúsculas**, só onde há e-mail (`uq_patients_email_lower`, parcial) | opcional; formato `algo@algo.algo`, até 100 caracteres; em branco vira nulo; gravado em minúsculas (`PatientService`); e-mail repetido → **409** |
| `phone` | varchar | pode ser nulo | opcional, até 20 caracteres; em branco vira nulo |
| `observations` | varchar | pode ser nulo | opcional, até 1000 caracteres; em branco vira nulo |
| `user_id` | integer | pode ser nulo (ficha sem conta); **FK → `users.id`**, `ON DELETE SET NULL`; único onde houver (`uq_patients_user_id`, parcial) — uma conta, no máximo uma ficha | não exposto pela API (o vínculo é criado no fluxo de acesso do paciente, Sprint 3) |
| `created_at` | timestamptz | `DEFAULT now()`; **pode ser nulo** | o ORM grava `agora()`; não é editável pela API |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** | o ORM a atualiza a cada alteração |

### `consultations`
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`consultations_id_seq`) | — |
| `paciente_id` | integer | `NOT NULL`; **FK → `patients.id`**, `ON DELETE CASCADE` | obrigatório; paciente inexistente → **404** (conferido antes de gravar) |
| `medico_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE RESTRICT`; índice `ix_consultations_medico_id_data` (`medico_id, data DESC`) | o médico da **sessão** que cria a consulta (`POST /consultations/` exige médico); um `medico_id` enviado no corpo é ignorado; só aparece na resposta e não muda depois |
| `data` | timestamptz | `DEFAULT now()`; pode ser nulo | o ORM grava `agora()`; no laudo importado, a data do documento ao meio-dia local; só aparece na resposta, não é editável; ordena o histórico do paciente (`data DESC, id DESC`) |
| `audio_path` | varchar | pode ser nulo; **nulo obrigatório no laudo importado** (`ck_consultations_importado`) | preenchido pelo upload do áudio |
| `transcricao` | text | pode ser nulo | preenchida pelo Whisper; editável |
| `laudo` | text | pode ser nulo; **no laudo importado, obrigatório quando não há `arquivo`** (`ck_consultations_importado`); sem limite de tamanho | laudo com os 4 títulos `### `, montado pelo back a partir da resposta estruturada do Gemini; editável pelo médico, até 100.000 caracteres (`PUT` acima disso → **422**); o processamento da IA grava inteiro; no importado, o texto extraído do PDF (até 100.000 caracteres; nulo no PDF sem texto) ou, nos importados antes da revisão `0017`, o texto colado; somente leitura (`PUT` com `laudo` → **409**) |
| `status` | varchar(20) | **CHECK `ck_consultations_status`**: `pendente`, `processando`, `finalizada`, `erro_processamento`; **sem `DEFAULT` e pode ser nulo** (a CHECK aceita nulo) | enum `StatusConsulta`; valor fora da lista → **422**; o default `pendente` existe **só na aplicação** (schema e ORM) |
| `liberado_em` | timestamptz | pode ser nulo: **nulo = laudo ainda não liberado ao paciente** (revisão `0008`, sem preenchimento das consultas antigas) | gravado na **primeira** vez que o médico salva um laudo não vazio pelo `PUT /consultations/{id}`, com o processamento já terminado (`finalizada` ou `erro_processamento`); edições seguintes não mudam a data; um áudio novo o volta a nulo; o processamento da IA nunca o grava; no laudo importado fica sempre nulo, e por isso ele não vai ao portal do paciente |
| `erro_detalhe` | varchar(30) | pode ser nulo; **CHECK `ck_consultations_erro_detalhe`** com as 7 causas (revisão `0009`, sem preenchimento: a causa dos erros anteriores nunca foi registrada) | enum `CausaErroProcessamento`; gravado só pelo processamento da IA quando ele falha (`erro_processamento`) e pela varredura do início do servidor (`interrompido`); o sucesso e um áudio novo o voltam a nulo; sai no `ConsultationResponse`, nunca no `/me` do paciente |
| `origem` | varchar(20) | `NOT NULL`, `DEFAULT 'ia_local'`; **CHECK `ck_consultations_origem`**: `ia_local`, `importado` (revisão `0011`, sem preenchimento: o default classifica as consultas existentes) | enum `OrigemConsulta`; `ia_local` é a consulta gravada na clínica, `importado` é o laudo de outra clínica |
| `titulo` | varchar(120) | pode ser nulo; **obrigatório no laudo importado** (`ck_consultations_importado`) | no laudo da IA, **nulo = título padrão** "Laudo Médico Gerado por IA" (`TITULO_PADRAO_DO_LAUDO`), que a API devolve sem gravar, para o padrão não entrar no índice da busca; o médico dono edita pelo `PUT /consultations/{id}` (aparado, de 2 a 120 caracteres; fora disso → **422**; `null` é ignorado); numa consulta da IA, o próprio padrão enviado grava nulo; no importado, obrigatório na importação, editável e nunca volta a nulo; o processamento da IA nunca o grava |
| `clinica_origem` | varchar(120) | pode ser nulo; **obrigatório no laudo importado** (`ck_consultations_importado`) | a clínica que emitiu o documento; só no laudo importado |
| `medico_externo` | varchar(120) | pode ser nulo | o médico que assinou o documento, se informado; só no laudo importado |
| `data_documento` | date | pode ser nulo; **obrigatório no laudo importado** (`ck_consultations_importado`) | a data escrita no documento; é dela que sai a coluna `data` do laudo importado |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** | o ORM a atualiza a cada alteração |
| `busca_tsv` | tsvector | **gerada** (`GENERATED ALWAYS ... STORED`), nunca gravada por `INSERT` ou `UPDATE`; índice GIN `ix_consultations_busca` | índice da busca: `titulo` (A), `laudo` sem as linhas `### ` e até 100.000 caracteres (B), `clinica_origem` (C); não aparece em nenhuma resposta da API |
| `verificacao_laudo` | jsonb | pode ser nulo (revisão `0015`, sem preenchimento das consultas antigas) | `{apoiado, secoes_sem_apoio, numeros_sem_apoio}`: a conferência do laudo da IA contra a transcrição; gravada só pelo processamento; volta a nulo quando o `PUT` traz o `laudo` ou chega um áudio novo; nula no laudo importado; sai só para a equipe (`ConsultationResponse`), nunca no portal do paciente |
| `arquivo` | varchar(64) | pode ser nulo; `UNIQUE` (`consultations_arquivo_key`); **CHECK `ck_consultations_arquivo`**: junto com `nome_original` e `tamanho_bytes`, só no laudo importado (revisão `0017`) | `uuid4` + `.pdf`, sorteado na importação; resolvido sempre dentro de `UPLOAD_DIR_DOCUMENTOS`; nunca sai na resposta (a resposta diz só `tem_arquivo`) |
| `nome_original` | varchar(200) | pode ser nulo; **CHECK `ck_consultations_arquivo`** | o nome do arquivo enviado, aparado e cortado em 200 |
| `tamanho_bytes` | integer | pode ser nulo; **CHECK `ck_consultations_arquivo`**: maior que zero | o tamanho do PDF gravado |
| `laudo_a_mao` | boolean | `NOT NULL`, `DEFAULT false` (revisão `0020`; as consultas antigas nascem `false`); **CHECK `ck_consultations_laudo_a_mao`**: só pode ser `true` na `origem = 'ia_local'` | `true` quando o médico dono escreveu o laudo pelo `PUT /consultations/{id}` com a IA falha (`erro_processamento`) ou sem áudio (`pendente`); a conversão grava junto `finalizada`, `erro_detalhe` e `verificacao_laudo` nulos e `liberado_em`; nunca volta a `false`; o processamento da IA nunca a grava; áudio novo nela → **409**; sai no `ConsultationResponse` e na busca, nunca no `/me`; o título padrão dela é "Laudo Médico" |

### `prescriptions`
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`prescriptions_id_seq`) | — |
| `paciente_id` | integer | `NOT NULL`; **FK → `patients.id`**, `ON DELETE CASCADE` | obrigatório; paciente inexistente → **404**; não muda depois de criada |
| `medico_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE RESTRICT`; índice `ix_prescriptions_medico_id_data` (`medico_id, data DESC`) | o médico da **sessão** que cria a receita (`POST /prescriptions/` exige médico); um `medico_id` enviado no corpo é ignorado; só aparece na resposta e não muda depois |
| `data` | timestamptz | `DEFAULT now()`; pode ser nulo | o ORM grava `agora()`; só aparece na resposta |
| `titulo` | varchar | **pode ser nulo** | **obrigatório**, 2 a 120 caracteres |
| `conteudo` | text | **pode ser nulo** | as **observações** da receita: opcional, mas a receita precisa de ao menos um item **ou** de observações não vazias (**422** na criação; **400** na edição que a deixaria vazia) |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** | o ORM a atualiza a cada alteração |

### `consultation_prescriptions` (junção N:N)
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `consultation_id` | integer | PK composta + **FK → `consultations.id`**, `ON DELETE CASCADE` | consulta inexistente → **404**; consulta de outro paciente → **400** |
| `prescription_id` | integer | PK composta + **FK → `prescriptions.id`**, `ON DELETE CASCADE` | receita inexistente → **404**; receita de outro paciente → **400** |

> A junção liga laudos e receitas **do mesmo paciente**. Essa restrição não é estrutural (o banco só garante as FKs); ela é aplicada na **camada de serviço** (`PrescriptionService` / `ConsultationService`).

### `prescription_items` (itens da receita)
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`prescription_items_id_seq`) | só aparece na resposta |
| `prescription_id` | integer | `NOT NULL`; **FK → `prescriptions.id`**, `ON DELETE CASCADE`; índice `ix_prescription_items_prescription_id_ordem` | a receita sendo criada ou editada; até 30 itens por receita |
| `ordem` | smallint | `NOT NULL` | a posição na lista enviada; não aparece na resposta, que já vem ordenada |
| `medicamento` | varchar(200) | `NOT NULL` | aparado; 1 a 200 caracteres |
| `posologia` | varchar(500) | `NOT NULL` | aparada; 1 a 500 caracteres |

> No `PUT /prescriptions/{id}`, `itens` substitui a lista inteira; ausente, não mexe.

### `exam_requests` (pedidos de exame)
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`exam_requests_id_seq`) | — |
| `paciente_id` | integer | `NOT NULL`; **FK → `patients.id`**, `ON DELETE CASCADE`; índice `ix_exam_requests_paciente_id_data` | obrigatório; paciente inexistente → **404**; não muda depois de criado |
| `medico_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE RESTRICT`; índice `ix_exam_requests_medico_id_data` | o médico da **sessão**; só ele edita e exclui (outro médico → **404**) |
| `consultation_id` | integer | **pode ser nulo**; **FK → `consultations.id`**, `ON DELETE SET NULL` | opcional; consulta inexistente ou de outro paciente → **400**; `null` no `PUT` desliga |
| `data` | timestamptz | `NOT NULL`, `DEFAULT now()` | o ORM grava `agora()`; ordena a lista do paciente |
| `indicacao_clinica` | varchar(1000) | pode ser nulo | opcional, aparada; vazia vira `null` |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** | o ORM a atualiza a cada alteração do pedido |

### `exam_request_items` (exames do pedido)
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`exam_request_items_id_seq`) | **estável**: no `PUT`, o exame enviado com o `id` é o mesmo registro; `id` de outro pedido, inexistente ou repetido → **400** |
| `exam_request_id` | integer | `NOT NULL`; **FK → `exam_requests.id`**, `ON DELETE CASCADE`; índice `ix_exam_request_items_exam_request_id_ordem` | 1 a 20 exames por pedido |
| `ordem` | smallint | `NOT NULL` | a posição na lista enviada |
| `descricao` | varchar(200) | `NOT NULL` | aparada; 1 a 200 caracteres |

### `exam_results` (resultados de exame em PDF)
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`exam_results_id_seq`) | — |
| `paciente_id` | integer | `NOT NULL`; **FK → `patients.id`**, `ON DELETE CASCADE`; índice `ix_exam_results_paciente_id_created_at` | o paciente da URL (equipe) ou o da **sessão** (portal); inexistente → **404** |
| `exam_request_item_id` | integer | **pode ser nulo**; **FK → `exam_request_items.id`**, `ON DELETE SET NULL`; índice `ix_exam_results_exam_request_item_id` | opcional; exame inexistente ou de pedido de outro paciente → **400** |
| `origem` | varchar(20) | `NOT NULL`; CHECK `ck_exam_results_origem` (`medico`, `paciente`) | tirada do papel de quem envia; vira `enviado_pelo_paciente` |
| `enviado_por_user_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE RESTRICT` | a conta da **sessão**; só o médico que enviou exclui (outro → **404**); vira `enviado_por_mim` na resposta da equipe |
| `titulo` | varchar(200) | pode ser nulo | opcional, aparado; vazio vira `null`; acima de 200 → **422** |
| `nome_original` | varchar(200) | `NOT NULL` | o nome enviado, aparado e cortado em 200; vazio vira `resultado.pdf`; só exibição |
| `arquivo` | varchar(64) | `NOT NULL`, `UNIQUE` | `uuid4` + `.pdf`, sorteado; resolvido sempre dentro da pasta configurada; nunca sai na resposta |
| `tamanho_bytes` | integer | `NOT NULL`; CHECK `ck_exam_results_tamanho_bytes` (> 0) | até `MAX_UPLOAD_DOCUMENTO_BYTES` (10 MB por padrão) → senão **413** |
| `texto` | text | pode ser nulo | extraído do PDF (até 50 páginas, 100.000 caracteres, sem caractere nulo); nulo no PDF só com imagem; nunca sai na resposta |
| `busca_tsv` | tsvector | **gerada** (`STORED`) do título e do texto; índice GIN `ix_exam_results_busca` | ninguém a grava; a busca só considera resultados com `texto` |
| `created_at` | timestamptz | `NOT NULL`, `DEFAULT now()` | o ORM grava `agora()`; vira `data` na resposta |

### `auth_tokens` (links descartáveis)
> Credencial de uso único para o primeiro acesso do paciente e para a redefinição de senha. O token em claro só existe no link entregue à pessoa; a tabela guarda apenas o hash. Quem grava e lê a tabela é o `AuthTokenService` (`services/auth_token.py`: gerar, espiar e consumir — ver o [05-padroes-de-projeto.md](05-padroes-de-projeto.md)); as rotas de primeiro acesso e de redefinição chegam nas próximas entregas.

| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`auth_tokens_id_seq`) | — |
| `user_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE CASCADE` | a conta que o link libera |
| `tipo` | varchar(20) | `NOT NULL`; **CHECK `ck_auth_tokens_tipo`**: `primeiro_acesso`, `reset_senha` | enum `TipoToken` (`enums.py`); entra no critério de busca, para um link de um tipo nunca valer como o outro |
| `token_hash` | char(64) | `NOT NULL`; **único** (`uq_auth_tokens_token_hash`); **CHECK `ck_auth_tokens_token_hash_sha256`**: só 64 caracteres hexadecimais | sha256 do token (`hash_token`); o token em claro (`gerar_token`, 256 bits) nunca é gravado |
| `expira_em` | timestamptz | `NOT NULL`; índice parcial dos pendentes (`ix_auth_tokens_pendentes_expira_em`) | `agora()` + o prazo do tipo (`TTL_POR_TIPO`: 48 horas no primeiro acesso, 30 minutos na redefinição) |
| `used_at` | timestamptz | pode ser nulo: **nulo = ainda não usado** | gravado pelo `consumir`, no mesmo commit do efeito (a senha nova) |
| `invalidado_em` | timestamptz | pode ser nulo: **nulo = não substituído** por um link mais novo | gravado pelo `gerar` nos pendentes do mesmo tipo e da mesma conta |
| `criado_por_user_id` | integer | pode ser nulo; **FK → `users.id`**, `ON DELETE SET NULL` | quem gerou o link (ex.: a recepcionista) |
| `created_at` | timestamptz | `NOT NULL`, `DEFAULT now()`; índice `(user_id, tipo, created_at DESC)` | o ORM grava `agora()` |

### `doctor_schedules` (janelas de atendimento)
> Quando cada médico atende. Um dia com manhã e tarde tem duas linhas; o intervalo entre elas (o almoço) é a ausência de janela. As janelas nascem pela carga da demonstração (`backend/scripts/seed_demo.py`); a grade de horários livres é montada a partir delas e da `duracao_consulta_min` do médico.

| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`doctor_schedules_id_seq`) | — |
| `medico_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE RESTRICT`; índice `ix_doctor_schedules_medico_id_dia_semana` (`medico_id, dia_semana`) | a conta tem de ser de médico (o banco não confere o papel) |
| `dia_semana` | smallint | `NOT NULL`; **CHECK `ck_doctor_schedules_dia_semana`**: de 0 a 6 | 0 = segunda … 6 = domingo, a numeração do `date.weekday()` do Python |
| `hora_inicio` | time | `NOT NULL`; **CHECK `ck_doctor_schedules_horario`**: `hora_inicio < hora_fim` | horário local da clínica (`TIMEZONE`) |
| `hora_fim` | time | `NOT NULL` | idem |

### `appointments` (agendamentos)
> Um horário reservado de um paciente com um médico. Nunca é apagado pela aplicação: cancelar e marcar falta são mudanças de status (ver "Ciclo de vida do agendamento").

| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`appointments_id_seq`) | — |
| `medico_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE RESTRICT`; **único com `inicio` entre os ativos** (`uq_appointments_medico_id_inicio_ativo`, parcial) | a conta tem de ser de médico ativo |
| `paciente_id` | integer | `NOT NULL`; **FK → `patients.id`**, `ON DELETE CASCADE`; índice `ix_appointments_paciente_id` | — |
| `inicio` | timestamptz | `NOT NULL` | uma fronteira da grade do médico, no futuro |
| `fim` | timestamptz | `NOT NULL`; **CHECK `ck_appointments_fim_depois_do_inicio`** (`fim > inicio`) | `inicio` + a duração da consulta do médico |
| `status` | varchar(20) | `NOT NULL`, `DEFAULT 'agendado'`; **CHECK `ck_appointments_status`**: `agendado`, `confirmado`, `realizado`, `cancelado`, `faltou` | enum `StatusAgendamento`; as transições são do service da agenda |
| `origem` | varchar(20) | `NOT NULL`; **CHECK `ck_appointments_origem`**: `paciente`, `recepcao` | enum `OrigemAgendamento`; quem agendou: o próprio paciente ou a recepção |
| `observacao` | text | pode ser nulo | — |
| `consultation_id` | integer | pode ser nulo; **FK → `consultations.id`**, `ON DELETE SET NULL`; **único** (`uq_appointments_consultation_id`) | a consulta criada quando o médico atende |
| `criado_por_user_id` | integer | `NOT NULL`; **FK → `users.id`**, `ON DELETE RESTRICT` | a conta da sessão que agendou |
| `cancelado_por_user_id` | integer | pode ser nulo; **FK → `users.id`**, `ON DELETE RESTRICT` | a conta da sessão que cancelou |
| `cancelado_em` | timestamptz | pode ser nulo; **CHECK `ck_appointments_cancelamento`**: preenchido **se e somente se** o status é `cancelado` | gravado com `agora()` no cancelamento |
| `created_at` | timestamptz | `NOT NULL`, `DEFAULT now()` | o ORM grava `agora()` |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** | o ORM a atualiza a cada alteração |

### O que só a aplicação garante
Um `INSERT` ou `UPDATE` feito direto no banco — fora da API — **não** respeitaria estas regras, porque elas não estão na DDL:
- **Obrigatoriedade:** `patients.name` e `prescriptions.titulo` são obrigatórios na API, mas aceitam nulo no banco.
- **Faixas, tamanhos e formatos:** a idade de 0 a 150, os tamanhos máximos dos textos do paciente e da receita, o formato do e-mail e o e-mail em minúsculas.
- **Defaults:** o status `pendente` da consulta nova (no banco a coluna não tem `DEFAULT` e aceita nulo) e a atualização de `updated_at` a cada alteração (o `DEFAULT now()` do banco só vale na inserção).
- **Mesmo paciente:** o vínculo laudo↔receita só entre registros do mesmo paciente, o pedido de exame só aponta consulta do próprio paciente, e o resultado de exame só aponta exame de pedido do próprio paciente.
- **Resultado de exame:** a `origem` coerente com o papel de quem enviou, o PDF conferido pelos bytes antes de gravar, o arquivo existente no disco e o exame com resultado que não sai do pedido são da API — o banco aceitaria `origem = 'paciente'` gravada por um médico, um `arquivo` que não existe e a remoção do exame (soltando o resultado).
- **Receita e pedido nunca vazios:** a receita com ao menos um item ou observações, e o pedido com ao menos um exame; o banco aceitaria os dois vazios.
- **O dono é um médico, e é quem está logado:** a FK de `medico_id` só garante que a conta existe — o banco não confere o **papel** dela. É a API que grava sempre o médico da sessão (as rotas de criação exigem o papel médico) e ignora qualquer `medico_id` enviado.
- **Senha:** gravada só como hash bcrypt, com o limite de 72 bytes (o banco guarda qualquer texto em `password_hash`).
- **Contas:** o formato do CRM (`^\d{4,7}-[A-Za-z]{2}$`, em maiúsculas) e a duração do atendimento de 10 a 240 minutos são da gestão de contas — o banco só confere CRM único e duração positiva —, e a exclusão de conta de equipe sem nenhum registro é conferida antes do `DELETE` (as FKs com `RESTRICT` seguram o registro criado no mesmo instante).
- **Especialidade de médico ativo:** o banco só confere que a especialidade existe; que todo médico ativo tenha especialidade **ativa** é do `AdminService`, que trava a linha da especialidade (`FOR SHARE`) ao criar, trocar a especialidade e ativar a conta do médico.
- **Link descartável:** um só link pendente por conta e tipo, uso único e prazo por tipo são do `AuthTokenService` — o banco aceitaria dois pendentes da mesma conta, um `used_at` gravado duas vezes e qualquer `expira_em`.
- **Agenda:** o banco garante que o mesmo médico não tem dois agendamentos ativos no **mesmo início**, mas não confere que o início cai na grade do médico, que está no futuro, que as janelas de um médico não se sobrepõem, que o paciente não tem outro agendamento ativo no mesmo horário com outro médico, nem quem pode fazer cada transição de status — isso é do service da agenda.
- **Laudo importado:** o banco exige os campos preenchidos e barra o áudio, mas um texto vazio passaria pela CHECK. O mínimo de 2 caracteres em `titulo` e `clinica_origem`, o PDF conferido pelos bytes antes de gravar e o arquivo existente no disco, o texto extraído cortado em 100.000 caracteres, a data de documento que não seja futura, a coluna `data` igual à do documento, o nascimento como `finalizada` e sem liberação ao paciente e a recusa de edição do texto são regras da API (ver [04-fluxo-ponta-a-ponta.md](04-fluxo-ponta-a-ponta.md)).
- **Tamanho do laudo:** o banco aceita um `laudo` de qualquer tamanho e indexa só os primeiros 100.000 caracteres. O teto na edição (`PUT` → **422**) é da API, e o processamento da IA grava sem esse teto, para não perder um laudo já gerado.

Qualquer uma delas pode virar constraint numa revisão futura, depois de conferir que os dados existentes já a respeitam.

---

## Como gerar/visualizar

- Schema vivo: `docker exec medvoice-postgres pg_dump -U medvoice -d medvoice --schema-only`
- Revisão aplicada: `cd backend; alembic current`
- Visualmente: conectar o **DBeaver** ou **pgAdmin** em `127.0.0.1:5440` (base e usuário `medvoice`; a senha é o `POSTGRES_PASSWORD` do `.env` da raiz) e gerar o diagrama ER.
