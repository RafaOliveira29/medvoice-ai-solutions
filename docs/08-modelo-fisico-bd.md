# 08 — Modelo Físico do Banco de Dados

**Última atualização:** 2026-06-05
**SGBD:** PostgreSQL 16 (container Docker `medvoice-postgres`)

Modelo relacional com **2 tabelas** e **1 relacionamento** (1:N). Gerado pelo SQLAlchemy a partir dos `models/` e materializado no PostgreSQL.

---

## Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    patients ||--o{ consultations : "possui"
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
```

- **patients** (paciente) `1 ──< N` **consultations** (consulta): um paciente possui várias consultas; cada consulta pertence a um paciente.
- A integridade é garantida pela **chave estrangeira** `consultations.paciente_id → patients.id`.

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

---

## Como gerar/visualizar

- Schema vivo: `docker exec medvoice-postgres pg_dump -U medvoice -d medvoice --schema-only`
- Visualmente: conectar o **DBeaver** ou **pgAdmin** em `localhost:5432` (base `medvoice`, usuário/senha `medvoice`) e gerar o diagrama ER.
