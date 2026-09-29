# 08 — Modelo Físico do Banco de Dados

**Última atualização:** 2026-09-29
**SGBD:** PostgreSQL 16 (container Docker `medvoice-postgres`)

Modelo relacional com **4 tabelas de domínio** (+ **1 tabela de junção**) e **4 relacionamentos** (dois 1:N, um 1:1 opcional e um N:N). Descrito pelos `models/` (SQLAlchemy) e versionado por migrações Alembic em `backend/alembic/versions/`: `0001_baseline` (o schema da parte 1), `0002_integridade` (dono obrigatório, exclusão em cascata, datas com fuso, `created_at`/`updated_at`), `0003_email_unico` (e-mail de paciente único, sem diferenciar maiúsculas), `0004_status_consulta` (status da consulta restrito ao vocabulário do `enums.py` por CHECK) e `0005_users` (as contas de acesso dos três perfis — médico, recepcionista e paciente — e o vínculo opcional entre paciente e conta). Além delas, o banco guarda a tabela técnica `alembic_version`, com uma linha: a revisão aplicada. A DDL abaixo é a do `pg_dump --schema-only` do banco real, e o dicionário de dados separa **o que o banco garante** do **que só a aplicação valida**.

---

## Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    users |o--o| patients : "acessa"
    patients ||--o{ consultations : "possui"
    patients ||--o{ prescriptions : "possui"
    consultations ||--o{ consultation_prescriptions : "vincula"
    prescriptions ||--o{ consultation_prescriptions : "vincula"
    users {
        integer id PK
        varchar name
        varchar email
        varchar password_hash
        varchar role
        varchar specialty
        varchar crm
        boolean is_active
        integer token_version
        timestamptz password_changed_at
        integer failed_attempts
        timestamptz locked_until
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
        timestamptz data
        varchar audio_path
        text transcricao
        text laudo
        varchar status
        timestamptz updated_at
    }
    prescriptions {
        integer id PK
        integer paciente_id FK
        timestamptz data
        varchar titulo
        text conteudo
        timestamptz updated_at
    }
    consultation_prescriptions {
        integer consultation_id PK_FK
        integer prescription_id PK_FK
    }
```

- **users** `0..1 ── 0..1` **patients**: a ficha do paciente pode ter uma conta de acesso (FK `patients.user_id → users.id`, **opcional**, `ON DELETE SET NULL`), e uma conta se liga a no máximo uma ficha (índice único parcial `uq_patients_user_id`). O prontuário existe sem conta — o paciente cadastrado pela recepção ainda não fez o primeiro acesso —, e excluir a conta desvincula a ficha sem apagar o prontuário. Contas de médico e de recepcionista não se ligam a ficha nenhuma.
- **patients** `1 ──< N` **consultations**: um paciente possui várias consultas; **toda** consulta pertence a um paciente (FK `consultations.paciente_id → patients.id`, `NOT NULL`, `ON DELETE CASCADE`).
- **patients** `1 ──< N` **prescriptions**: um paciente possui várias receitas; **toda** receita pertence a um paciente (FK `prescriptions.paciente_id → patients.id`, `NOT NULL`, `ON DELETE CASCADE`).
- **consultations** `N >──< N` **prescriptions**: uma receita pode constar em vários laudos e um laudo pode ter várias receitas — sempre do **mesmo paciente** (regra garantida na camada de serviço). O vínculo é materializado pela tabela de junção **consultation_prescriptions** (PK composta + duas FKs com `ON DELETE CASCADE`).

> **Cardinalidade conferida com a DDL:** no diagrama, a barra dupla (`||`) só aparece do lado cuja FK é `NOT NULL` — toda consulta e toda receita têm um paciente, e todo vínculo tem uma consulta e uma receita. O círculo (`o`) marca o lado opcional: a ficha de paciente sem conta, a conta (de médico ou recepcionista) sem ficha, o paciente ainda sem consultas.

### Integridade garantida pelo banco
- **Sem prontuário órfão:** `paciente_id` é `NOT NULL` em consultas e receitas — o banco recusa registro clínico sem dono.
- **Exclusão em cascata:** apagar um paciente apaga, no próprio banco, as consultas, as receitas e os vínculos dele; apagar uma consulta ou uma receita apaga os seus vínculos. No ORM, os relacionamentos de `Patient` usam `cascade="all, delete-orphan"` + `passive_deletes=True`, delegando a exclusão ao banco.
- **E-mail único:** o índice único parcial `uq_patients_email_lower` (sobre `lower(email)`, só onde há e-mail) impede dois pacientes com o mesmo e-mail, mesmo com maiúsculas diferentes. A API grava o e-mail já normalizado (minúsculas) e traduz a violação em 409.
- **Papel coerente com a conta:** a CHECK `ck_users_doctor_fields` exige que o **médico** tenha CRM **e** especialidade, e que recepcionista e paciente não tenham nenhum dos dois — um `INSERT` de recepcionista com CRM é recusado pelo banco. As CHECKs `ck_users_role` e `ck_users_specialty` restringem papel e especialidade ao vocabulário do `enums.py` (`Papel` e `Especialidade`).
- **Uma conta por e-mail e por CRM:** o índice único `uq_users_email_lower` (sobre `lower(email)`) recusa `a@x.com` quando já existe `A@x.com`; o `uq_users_crm` (parcial, só onde há CRM) impede dois médicos com o mesmo CRM.
- **Conta sem senha é um estado, não um erro:** `password_hash` nulo significa conta criada que ainda aguarda o primeiro acesso. A senha nunca é gravada em texto: só o hash bcrypt (`backend/app/utils/security.py`). `is_active`, `token_version`, `failed_attempts` e `locked_until` sustentam a desativação, a revogação de sessões e o bloqueio por tentativas das próximas entregas.
- **Status com vocabulário fechado:** a CHECK `ck_consultations_status` só aceita `pendente`, `processando`, `finalizada` e `erro_processamento` (o `StatusConsulta` de `backend/app/models/enums.py`) — um `UPDATE ... SET status='concluída'` é recusado pelo banco.
- **Datas com fuso:** as colunas de data são `timestamp with time zone` e guardam o instante em UTC — o backend as preenche com `agora()` (`backend/app/utils/datetime.py`, sempre com fuso), sem depender do fuso da sessão do banco; a API as devolve com o fuso explícito (ex.: `2026-06-08T21:58:43Z`) e o frontend as exibe no fuso do navegador.

---

## DDL real (extraída do PostgreSQL via `pg_dump --schema-only`, revisão `0005`)

```sql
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
    CONSTRAINT ck_users_doctor_fields CHECK (((((role)::text = 'medico'::text) AND (crm IS NOT NULL) AND (specialty IS NOT NULL)) OR (((role)::text <> 'medico'::text) AND (crm IS NULL) AND (specialty IS NULL)))),
    CONSTRAINT ck_users_role CHECK (((role)::text = ANY ((ARRAY['medico'::character varying, 'recepcionista'::character varying, 'paciente'::character varying])::text[]))),
    CONSTRAINT ck_users_specialty CHECK (((specialty)::text = ANY ((ARRAY['clinica_geral'::character varying, 'cardiologia'::character varying, 'dermatologia'::character varying, 'ginecologia'::character varying, 'neurologia'::character varying, 'ortopedia'::character varying, 'pediatria'::character varying, 'psiquiatria'::character varying])::text[])))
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
    CONSTRAINT ck_consultations_status CHECK (((status)::text = ANY ((ARRAY['pendente'::character varying, 'processando'::character varying, 'finalizada'::character varying, 'erro_processamento'::character varying])::text[])))
);

CREATE TABLE public.prescriptions (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('prescriptions_id_seq')
    paciente_id integer NOT NULL,
    data timestamp with time zone DEFAULT now(),
    titulo character varying,
    conteudo text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.consultation_prescriptions (
    consultation_id integer NOT NULL,
    prescription_id integer NOT NULL
);

ALTER TABLE ONLY public.users ADD CONSTRAINT users_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.patients ADD CONSTRAINT patients_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.consultations ADD CONSTRAINT consultations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.prescriptions ADD CONSTRAINT prescriptions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_pkey PRIMARY KEY (consultation_id, prescription_id);

CREATE INDEX ix_patients_name ON public.patients USING btree (name);
CREATE UNIQUE INDEX uq_patients_email_lower ON public.patients USING btree (lower((email)::text)) WHERE (email IS NOT NULL);
CREATE UNIQUE INDEX uq_patients_user_id ON public.patients USING btree (user_id) WHERE (user_id IS NOT NULL);
CREATE UNIQUE INDEX uq_users_crm ON public.users USING btree (crm) WHERE (crm IS NOT NULL);
CREATE UNIQUE INDEX uq_users_email_lower ON public.users USING btree (lower((email)::text));

ALTER TABLE ONLY public.patients
    ADD CONSTRAINT patients_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.consultations
    ADD CONSTRAINT consultations_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.prescriptions
    ADD CONSTRAINT prescriptions_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_consultation_id_fkey FOREIGN KEY (consultation_id) REFERENCES public.consultations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_prescription_id_fkey FOREIGN KEY (prescription_id) REFERENCES public.prescriptions(id) ON DELETE CASCADE;
```

> Omitidos acima: as quatro sequências `*_id_seq` (auto-incremento das PKs) e a tabela técnica `alembic_version`. O banco de desenvolvimento também tem as extensões `pg_trgm` e `unaccent`, instaladas fora das migrações e sem nenhum objeto que dependa delas.

---

## Dicionário de dados

Cada tabela separa **duas camadas de regra**:
- **Banco (PostgreSQL):** o que a DDL acima garante — `NOT NULL`, `CHECK`, índice único, FK, `DEFAULT`. Vale para **qualquer** escrita: API, `psql`, migração, script.
- **Aplicação (API, serviço, script):** o que só o backend valida — os schemas Pydantic (`backend/app/schemas/`), as regras dos services e o script de bootstrap. Vale só para o que entra por ele: um `INSERT` direto no banco não passa por essa camada.

### `users`
> Ainda sem rota de API (o login e o cadastro de contas chegam no Sprint 2): a coluna **Aplicação** descreve o que o `backend/scripts/criar_usuario.py`, o `UserRepository` e o DTO de sessão `CurrentUser` já garantem.

| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`users_id_seq`) | — |
| `name` | varchar | `NOT NULL` | — |
| `email` | varchar | `NOT NULL`; **único sem diferenciar maiúsculas** (`uq_users_email_lower`) | é o login; a busca ignora maiúsculas e espaços (`UserRepository.get_by_email`); o script grava em minúsculas |
| `password_hash` | varchar | pode ser nulo: **nulo = conta aguardando o primeiro acesso** | só recebe hash bcrypt (`hash_senha`); senha acima de 72 bytes é recusada, nunca cortada; o script exige no mínimo 8 caracteres; nenhuma resposta o expõe (o `CurrentUser` não tem o campo) |
| `role` | varchar(20) | `NOT NULL`; **CHECK `ck_users_role`**: `medico`, `recepcionista`, `paciente` | enum `Papel` (`enums.py`) |
| `specialty` | varchar(30) | **CHECK `ck_users_specialty`**: `clinica_geral`, `cardiologia`, `dermatologia`, `ginecologia`, `neurologia`, `ortopedia`, `pediatria`, `psiquiatria`; obrigatória para médico e proibida nos outros papéis (**CHECK `ck_users_doctor_fields`**) | enum `Especialidade` (`enums.py`) |
| `crm` | varchar(20) | obrigatório para médico e proibido nos outros papéis (`ck_users_doctor_fields`); único onde houver (`uq_users_crm`, parcial) | — |
| `is_active` | boolean | `NOT NULL`, `DEFAULT true` | desativar bloqueia o acesso sem apagar a conta (Sprint 2) |
| `token_version` | integer | `NOT NULL`, `DEFAULT 1` | vai no token de sessão (claim `ver`); incrementá-la invalida os tokens já emitidos (Sprint 2) |
| `password_changed_at` | timestamptz | pode ser nulo | o script grava `agora()` junto com a senha |
| `failed_attempts` | integer | `NOT NULL`, `DEFAULT 0` | tentativas de login erradas seguidas (Sprint 2) |
| `locked_until` | timestamptz | pode ser nulo | bloqueio temporário por excesso de tentativas (Sprint 2) |
| `created_at` | timestamptz | `NOT NULL`, `DEFAULT now()` | o ORM grava `agora()` |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** — o banco não a atualiza sozinho | o ORM a atualiza a cada alteração (um `UPDATE` direto no banco não mexe nela) |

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
| `data` | timestamptz | `DEFAULT now()`; pode ser nulo | o ORM grava `agora()`; só aparece na resposta, não é editável |
| `audio_path` | varchar | pode ser nulo | preenchido pelo upload do áudio |
| `transcricao` | text | pode ser nulo | preenchida pelo Whisper; editável |
| `laudo` | text | pode ser nulo | laudo em Markdown gerado pelo Gemini; editável pelo médico |
| `status` | varchar(20) | **CHECK `ck_consultations_status`**: `pendente`, `processando`, `finalizada`, `erro_processamento`; **sem `DEFAULT` e pode ser nulo** (a CHECK aceita nulo) | enum `StatusConsulta`; valor fora da lista → **422**; o default `pendente` existe **só na aplicação** (schema e ORM) |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** | o ORM a atualiza a cada alteração |

### `prescriptions`
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `id` | integer | PK, auto-incremento (`prescriptions_id_seq`) | — |
| `paciente_id` | integer | `NOT NULL`; **FK → `patients.id`**, `ON DELETE CASCADE` | obrigatório; paciente inexistente → **404**; não muda depois de criada |
| `data` | timestamptz | `DEFAULT now()`; pode ser nulo | o ORM grava `agora()`; só aparece na resposta |
| `titulo` | varchar | **pode ser nulo** | **obrigatório**, 2 a 120 caracteres |
| `conteudo` | text | **pode ser nulo** | **obrigatório**, ao menos 1 caractere |
| `updated_at` | timestamptz | `NOT NULL`, `DEFAULT now()` **só na inserção** | o ORM a atualiza a cada alteração |

### `consultation_prescriptions` (junção N:N)
| Coluna | Tipo | Banco (PostgreSQL) | Aplicação (API, serviço, script) |
|--------|------|--------------------|----------------------------------|
| `consultation_id` | integer | PK composta + **FK → `consultations.id`**, `ON DELETE CASCADE` | consulta inexistente → **404**; consulta de outro paciente → **400** |
| `prescription_id` | integer | PK composta + **FK → `prescriptions.id`**, `ON DELETE CASCADE` | receita inexistente → **404**; receita de outro paciente → **400** |

> A junção liga laudos e receitas **do mesmo paciente**. Essa restrição não é estrutural (o banco só garante as FKs); ela é aplicada na **camada de serviço** (`PrescriptionService` / `ConsultationService`).

### O que só a aplicação garante
Um `INSERT` ou `UPDATE` feito direto no banco — fora da API — **não** respeitaria estas regras, porque elas não estão na DDL:
- **Obrigatoriedade:** `patients.name`, `prescriptions.titulo` e `prescriptions.conteudo` são obrigatórios na API, mas aceitam nulo no banco.
- **Faixas, tamanhos e formatos:** a idade de 0 a 150, os tamanhos máximos dos textos do paciente e da receita, o formato do e-mail e o e-mail em minúsculas.
- **Defaults:** o status `pendente` da consulta nova (no banco a coluna não tem `DEFAULT` e aceita nulo) e a atualização de `updated_at` a cada alteração (o `DEFAULT now()` do banco só vale na inserção).
- **Mesmo paciente:** o vínculo laudo↔receita só entre registros do mesmo paciente.
- **Senha:** gravada só como hash bcrypt, com o limite de 72 bytes (o banco guarda qualquer texto em `password_hash`).

Qualquer uma delas pode virar constraint numa revisão futura, depois de conferir que os dados existentes já a respeitam.

---

## Como gerar/visualizar

- Schema vivo: `docker exec medvoice-postgres pg_dump -U medvoice -d medvoice --schema-only`
- Revisão aplicada: `cd backend; alembic current`
- Visualmente: conectar o **DBeaver** ou **pgAdmin** em `127.0.0.1:5440` (base e usuário `medvoice`; a senha é o `POSTGRES_PASSWORD` do `.env` da raiz) e gerar o diagrama ER.
