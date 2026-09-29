# 08 — Modelo Físico do Banco de Dados

**Última atualização:** 2026-09-29
**SGBD:** PostgreSQL 16 (container Docker `medvoice-postgres`)

Modelo relacional com **3 tabelas de domínio** (+ **1 tabela de junção**) e **3 relacionamentos** (dois 1:N e um N:N). Descrito pelos `models/` (SQLAlchemy) e versionado por migrações Alembic em `backend/alembic/versions/`: `0001_baseline` (o schema da parte 1), `0002_integridade` (dono obrigatório, exclusão em cascata, datas com fuso, `created_at`/`updated_at`) `0003_email_unico` (e-mail de paciente único, sem diferenciar maiúsculas) e `0004_status_consulta` (status da consulta restrito ao vocabulário do `enums.py` por CHECK). Além delas, o banco guarda a tabela técnica `alembic_version`, com uma linha: a revisão aplicada.

---

## Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    patients ||--o{ consultations : "possui"
    patients ||--o{ prescriptions : "possui"
    consultations ||--o{ consultation_prescriptions : "vincula"
    prescriptions ||--o{ consultation_prescriptions : "vincula"
    patients {
        integer id PK
        varchar name
        integer age
        varchar gender
        varchar email
        varchar phone
        varchar observations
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

- **patients** `1 ──< N` **consultations**: um paciente possui várias consultas; **toda** consulta pertence a um paciente (FK `consultations.paciente_id → patients.id`, `NOT NULL`, `ON DELETE CASCADE`).
- **patients** `1 ──< N` **prescriptions**: um paciente possui várias receitas; **toda** receita pertence a um paciente (FK `prescriptions.paciente_id → patients.id`, `NOT NULL`, `ON DELETE CASCADE`).
- **consultations** `N >──< N` **prescriptions**: uma receita pode constar em vários laudos e um laudo pode ter várias receitas — sempre do **mesmo paciente** (regra garantida na camada de serviço). O vínculo é materializado pela tabela de junção **consultation_prescriptions** (PK composta + duas FKs com `ON DELETE CASCADE`).

### Integridade garantida pelo banco
- **Sem prontuário órfão:** `paciente_id` é `NOT NULL` em consultas e receitas — o banco recusa registro clínico sem dono.
- **Exclusão em cascata:** apagar um paciente apaga, no próprio banco, as consultas, as receitas e os vínculos dele; apagar uma consulta ou uma receita apaga os seus vínculos. No ORM, os relacionamentos de `Patient` usam `cascade="all, delete-orphan"` + `passive_deletes=True`, delegando a exclusão ao banco.
- **E-mail único:** o índice único parcial `uq_patients_email_lower` (sobre `lower(email)`, só onde há e-mail) impede dois pacientes com o mesmo e-mail, mesmo com maiúsculas diferentes. A API grava o e-mail já normalizado (minúsculas) e traduz a violação em 409.
- **Status com vocabulário fechado:** a CHECK `ck_consultations_status` só aceita `pendente`, `processando`, `finalizada` e `erro_processamento` (o `StatusConsulta` de `backend/app/models/enums.py`) — um `UPDATE ... SET status='concluída'` é recusado pelo banco.
- **Datas com fuso:** as colunas de data são `timestamp with time zone` e guardam o instante em UTC — o backend as preenche com `agora()` (`backend/app/utils/datetime.py`, sempre com fuso), sem depender do fuso da sessão do banco; a API as devolve com o fuso explícito (ex.: `2026-06-08T21:58:43Z`) e o frontend as exibe no fuso do navegador.

---

## DDL real (extraída do PostgreSQL via `pg_dump --schema-only`, revisão `0004`)

```sql
CREATE TABLE public.patients (
    id integer NOT NULL,                      -- serial: DEFAULT nextval('patients_id_seq')
    name character varying,
    age integer,
    gender character varying,
    email character varying,
    phone character varying,
    observations character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now() NOT NULL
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

ALTER TABLE ONLY public.patients ADD CONSTRAINT patients_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.consultations ADD CONSTRAINT consultations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.prescriptions ADD CONSTRAINT prescriptions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_pkey PRIMARY KEY (consultation_id, prescription_id);

CREATE INDEX ix_patients_name ON public.patients USING btree (name);
CREATE UNIQUE INDEX uq_patients_email_lower ON public.patients USING btree (lower((email)::text)) WHERE (email IS NOT NULL);

ALTER TABLE ONLY public.consultations
    ADD CONSTRAINT consultations_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.prescriptions
    ADD CONSTRAINT prescriptions_paciente_id_fkey FOREIGN KEY (paciente_id) REFERENCES public.patients(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_consultation_id_fkey FOREIGN KEY (consultation_id) REFERENCES public.consultations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.consultation_prescriptions
    ADD CONSTRAINT consultation_prescriptions_prescription_id_fkey FOREIGN KEY (prescription_id) REFERENCES public.prescriptions(id) ON DELETE CASCADE;
```

> Omitidos acima: as três sequências `*_id_seq` (auto-incremento das PKs) e a tabela técnica `alembic_version`. O banco de desenvolvimento também tem as extensões `pg_trgm` e `unaccent`, instaladas fora das migrações e sem nenhum objeto que dependa delas.

---

## Dicionário de dados

### `patients`
| Coluna | Tipo | Regras |
|--------|------|--------|
| `id` | integer | PK, auto-incremento |
| `name` | varchar | obrigatório (mín. 2 caracteres na validação da API), indexado |
| `age` | integer | opcional, 0–150 |
| `gender` | varchar | opcional |
| `email` | varchar | opcional, formato de e-mail; **único sem diferenciar maiúsculas** (índice `uq_patients_email_lower`), gravado em minúsculas |
| `phone` | varchar | opcional |
| `observations` | varchar | opcional |
| `created_at` | timestamptz | data de cadastro (default: agora) |
| `updated_at` | timestamptz | última alteração (default: agora; atualizada pelo ORM a cada alteração) |

### `consultations`
| Coluna | Tipo | Regras |
|--------|------|--------|
| `id` | integer | PK, auto-incremento |
| `paciente_id` | integer | **FK → `patients.id`**, obrigatório, `ON DELETE CASCADE` |
| `data` | timestamptz | data da consulta (default: agora) |
| `audio_path` | varchar | caminho do áudio gravado |
| `transcricao` | text | texto transcrito (Whisper) |
| `laudo` | text | laudo clínico em Markdown (Gemini) |
| `status` | varchar(20) | `pendente` → `processando` → `finalizada` / `erro_processamento`; **CHECK `ck_consultations_status`** recusa qualquer outro valor |
| `updated_at` | timestamptz | última alteração (default: agora; atualizada pelo ORM) |

### `prescriptions`
| Coluna | Tipo | Regras |
|--------|------|--------|
| `id` | integer | PK, auto-incremento |
| `paciente_id` | integer | **FK → `patients.id`**, obrigatório, `ON DELETE CASCADE` (a receita pertence a um paciente) |
| `data` | timestamptz | data de emissão (default: agora) |
| `titulo` | varchar | obrigatório (mín. 2 caracteres na validação da API) |
| `conteudo` | text | corpo da prescrição (obrigatório) |
| `updated_at` | timestamptz | última alteração (default: agora; atualizada pelo ORM) |

### `consultation_prescriptions` (junção N:N)
| Coluna | Tipo | Regras |
|--------|------|--------|
| `consultation_id` | integer | **PK composta + FK → `consultations.id`**, `ON DELETE CASCADE` |
| `prescription_id` | integer | **PK composta + FK → `prescriptions.id`**, `ON DELETE CASCADE` |

> A junção liga laudos e receitas **do mesmo paciente**. Essa restrição não é estrutural (o banco só garante as FKs); ela é aplicada na **camada de serviço** (`PrescriptionService` / `ConsultationService`), que recusa (HTTP 400) vincular um laudo a uma receita de outro paciente.

---

## Como gerar/visualizar

- Schema vivo: `docker exec medvoice-postgres pg_dump -U medvoice -d medvoice --schema-only`
- Revisão aplicada: `cd backend; alembic current`
- Visualmente: conectar o **DBeaver** ou **pgAdmin** em `localhost:5440` (base `medvoice`, usuário/senha `medvoice`) e gerar o diagrama ER.
