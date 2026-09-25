# 08 — Modelo Físico do Banco de Dados

**Última atualização:** 2026-09-25
**SGBD:** PostgreSQL 16 (container Docker `medvoice-postgres`)

Modelo relacional com **3 tabelas de domínio** (+ **1 tabela de junção**) e **3 relacionamentos** (dois 1:N e um N:N). Descrito pelos `models/` (SQLAlchemy) e versionado por migrações Alembic em `backend/alembic/versions/` (revisão `0001_baseline`). Além delas, o banco guarda a tabela técnica `alembic_version`, com uma linha: a revisão aplicada.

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
        timestamp createdAt
    }
    consultations {
        integer id PK
        integer paciente_id FK
        timestamp data
        varchar audio_path
        text transcricao
        text laudo
        varchar status
    }
    prescriptions {
        integer id PK
        integer paciente_id FK
        timestamp data
        varchar titulo
        text conteudo
    }
    consultation_prescriptions {
        integer consultation_id PK_FK
        integer prescription_id PK_FK
    }
```

- **patients** `1 ──< N` **consultations**: um paciente possui várias consultas; cada consulta pertence a um paciente (FK `consultations.paciente_id → patients.id`).
- **patients** `1 ──< N` **prescriptions**: um paciente possui várias receitas; cada receita pertence a um paciente (FK `prescriptions.paciente_id → patients.id`).
- **consultations** `N >──< N` **prescriptions**: uma receita pode constar em vários laudos e um laudo pode ter várias receitas — sempre do **mesmo paciente** (regra garantida na camada de serviço). O vínculo é materializado pela tabela de junção **consultation_prescriptions** (PK composta + duas FKs).

---

## DDL real (extraída do PostgreSQL via `pg_dump`)

```sql
CREATE TABLE patients (
    id           integer PRIMARY KEY,   -- serial (auto-incremento)
    name         varchar,
    age          integer,
    gender       varchar,
    email        varchar,
    phone        varchar,
    observations varchar,
    "createdAt"  timestamp
);
CREATE INDEX ix_patients_name ON patients (name);

CREATE TABLE consultations (
    id          integer PRIMARY KEY,    -- serial (auto-incremento)
    paciente_id integer REFERENCES patients(id),   -- FOREIGN KEY
    data        timestamp,
    audio_path  varchar,
    transcricao text,
    laudo       text,
    status      varchar
);

CREATE TABLE prescriptions (
    id          integer PRIMARY KEY,    -- serial (auto-incremento)
    paciente_id integer REFERENCES patients(id),   -- FOREIGN KEY
    data        timestamp,
    titulo      varchar,
    conteudo    text
);
CREATE INDEX ix_prescriptions_id ON prescriptions (id);

-- Tabela de junção do N:N entre consultas e receitas (PK composta)
CREATE TABLE consultation_prescriptions (
    consultation_id integer NOT NULL REFERENCES consultations(id),
    prescription_id integer NOT NULL REFERENCES prescriptions(id),
    PRIMARY KEY (consultation_id, prescription_id)
);
```

---

## Dicionário de dados

### `patients`
| Coluna | Tipo | Regras |
|--------|------|--------|
| `id` | integer | PK, auto-incremento |
| `name` | varchar | obrigatório (mín. 2 caracteres na validação da API), indexado |
| `age` | integer | 0–150 |
| `gender` | varchar | obrigatório |
| `email` | varchar | opcional, formato de e-mail |
| `phone` | varchar | opcional |
| `observations` | varchar | opcional |
| `createdAt` | timestamp | data de cadastro (default: agora) |

### `consultations`
| Coluna | Tipo | Regras |
|--------|------|--------|
| `id` | integer | PK, auto-incremento |
| `paciente_id` | integer | **FK → `patients.id`** |
| `data` | timestamp | data da consulta (default: agora) |
| `audio_path` | varchar | caminho do áudio gravado |
| `transcricao` | text | texto transcrito (Whisper) |
| `laudo` | text | laudo clínico em Markdown (Gemini) |
| `status` | varchar | `pendente` → `processando` → `finalizada` / `erro_processamento` |

### `prescriptions`
| Coluna | Tipo | Regras |
|--------|------|--------|
| `id` | integer | PK, auto-incremento, indexado |
| `paciente_id` | integer | **FK → `patients.id`** (a receita pertence a um paciente) |
| `data` | timestamp | data de emissão (default: agora) |
| `titulo` | varchar | obrigatório (mín. 2 caracteres na validação da API) |
| `conteudo` | text | corpo da prescrição (obrigatório) |

### `consultation_prescriptions` (junção N:N)
| Coluna | Tipo | Regras |
|--------|------|--------|
| `consultation_id` | integer | **PK composta + FK → `consultations.id`** |
| `prescription_id` | integer | **PK composta + FK → `prescriptions.id`** |

> A junção liga laudos e receitas **do mesmo paciente**. Essa restrição não é estrutural (o banco só garante as FKs); ela é aplicada na **camada de serviço** (`PrescriptionService` / `ConsultationService`), que recusa (HTTP 400) vincular um laudo a uma receita de outro paciente.

---

## Como gerar/visualizar

- Schema vivo: `docker exec medvoice-postgres pg_dump -U medvoice -d medvoice --schema-only`
- Visualmente: conectar o **DBeaver** ou **pgAdmin** em `localhost:5432` (base `medvoice`, usuário/senha `medvoice`) e gerar o diagrama ER.
