# Backend — MedVoice AI Solutions

API REST em **FastAPI** que gerencia pacientes/consultas e orquestra a IA: transcrição do áudio com **Whisper** (local) e geração do laudo com **Google Gemini**.

## Pré-requisitos

| Requisito | Observação |
|-----------|------------|
| **Python 3.10+** | Linguagem do backend |
| **Docker** + Docker Compose | Sobe o banco **PostgreSQL** (ver `docker-compose.yml` na raiz) |
| **ffmpeg** (binário de sistema) | **Obrigatório** — o Whisper usa o `ffmpeg` para ler o áudio. Sem ele, toda consulta falha. |
| **Chave do Google Gemini** | Configurada via `.env` (`GEMINI_API_KEY`) |

### Instalando o ffmpeg

O `ffmpeg` **não** é instalado pelo `pip` — é um programa de sistema e precisa estar no `PATH`:

- **Windows:** `winget install Gyan.FFmpeg` &nbsp;ou&nbsp; `choco install ffmpeg`
- **macOS:** `brew install ffmpeg`
- **Linux (Debian/Ubuntu):** `sudo apt update && sudo apt install ffmpeg`

Verifique a instalação com:

```bash
ffmpeg -version
```

> Ao iniciar o servidor, se o `ffmpeg` não for encontrado, um aviso é exibido no console.

## Instalação

```bash
cd backend

# (recomendado) criar e ativar um ambiente virtual
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

# instalar as dependências
pip install -r requirements.txt
```

> A primeira instalação baixa o `torch` (dependência do Whisper) e pode ser grande.
> Na primeira transcrição, o modelo `base` do Whisper (~74 MB) é baixado automaticamente.

## Banco de dados (PostgreSQL via Docker)

O banco roda em um container. A senha dele **não** fica no repositório: na **raiz do projeto**, copie o `.env.example` para `.env` e preencha `POSTGRES_PASSWORD` com uma senha gerada na hora, por exemplo com `python -c "import secrets; print(secrets.token_urlsafe(32))"` (o `.env` da raiz é ignorado pelo git). Depois suba o PostgreSQL:

```bash
docker compose up -d
```

Sem o `POSTGRES_PASSWORD`, o `docker compose` recusa subir e diz o que falta. Cria o container `medvoice-postgres` (base e usuário `medvoice`) com volume persistente, publicado **só em `127.0.0.1:5440`**: a porta 5440 evita disputar a 5432 com outro PostgreSQL da máquina, e o `127.0.0.1` impede que outra máquina da rede alcance o banco. As tabelas **não** são criadas pelo backend ao iniciar: quem cria e altera o schema são as migrações do Alembic (ver [Migrações](#migrações-alembic)).

> O `POSTGRES_PASSWORD` só vale quando o volume é criado pela primeira vez. Para trocar a senha de um banco que já existe, rode `ALTER USER medvoice WITH PASSWORD '...'` dentro do container (sem recriar o volume) e atualize o `.env` da raiz e o `DATABASE_URL` do `backend/.env`.

## Configuração (`.env`)

Copie o `.env.example` para `.env` dentro de `backend/` e preencha os valores:

```env
DATABASE_URL=postgresql://medvoice:@127.0.0.1:5440/medvoice
JWT_SECRET=
CORS_ORIGINS=["http://localhost:4200"]
GEMINI_API_KEY=
FRONTEND_URL=http://localhost:4200
UPLOAD_DIR=
UPLOAD_DIR_DOCUMENTOS=
MAX_UPLOAD_BYTES=104857600
TIMEZONE=America/Sao_Paulo
EMAIL_PROVIDER=console
EMAIL_FROM=
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
```

- `DATABASE_URL`, `JWT_SECRET` e `CORS_ORIGINS` são **obrigatórias**: sem elas o backend não sobe, e o erro do Pydantic aponta a chave ausente.
- Com `EMAIL_PROVIDER=console` (o padrão), o e-mail é impresso no terminal do backend e as chaves `SMTP_*` são ignoradas. Para o envio real, veja [E-mail](#e-mail-envio-real).
- No `DATABASE_URL`, a senha vai entre `medvoice:` e `@` — a mesma do `POSTGRES_PASSWORD` do `.env` da raiz. Use `127.0.0.1`, e não `localhost`: no Windows, `localhost` tenta primeiro o endereço IPv6 (`::1`), onde o banco não escuta, e cada conexão nova leva cerca de 2 segundos a mais.
- Gere o `JWT_SECRET` (mínimo de 32 caracteres) com `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
- As demais podem ficar vazias: usam o padrão. O que cada chave faz está em [`docs/06-stack-tecnologica.md`](../docs/06-stack-tecnologica.md).

> O `.env` **não** é versionado (contém a chave). O `.env.example` (sem segredos) é versionado como modelo.

## Migrações (Alembic)

O schema do banco é versionado em `backend/alembic/versions/` e evolui **só por migração**. Com o `.env` configurado, dentro de `backend/`:

```bash
alembic upgrade head    # banco novo ou atrasado: aplica as migrações pendentes
alembic current         # mostra a revisão aplicada
```

Para mudar o schema: altere o model em `app/models/`, gere a próxima revisão numerada, **confira o arquivo gerado** e aplique:

```bash
alembic revision --autogenerate -m "descricao" --rev-id 0013   # o próximo número livre
alembic upgrade head
```

- A revisão `0001` (baseline) reproduz o schema anterior à adoção do Alembic. Um banco que já tinha essas tabelas recebe só `alembic stamp 0001` (registra a revisão sem recriar nada) e depois `alembic upgrade head`.
- A revisão `0002` (integridade) **apaga** consultas e receitas sem paciente antes de tornar `paciente_id` obrigatório. Os áudios que ficarem sem `audio_path` no banco não são apagados pela migração.
- ⚠️ `alembic downgrade` desfaz migrações e pode apagar dados: o da `0001` remove todas as tabelas; o da `0002` reverte o schema, mas as linhas apagadas no upgrade não voltam; o da `0005` remove a tabela `users` (todas as contas de acesso) e o vínculo `patients.user_id`; o da `0006` remove a autoria (`medico_id`) de consultas e receitas e o "Médico Legado", se a revisão o criou — um novo `upgrade` atribui tudo ao primeiro médico ativo, e a autoria original só volta pelo backup; o da `0007` remove a tabela `auth_tokens`, e com ela os links de primeiro acesso e de redefinição de senha ainda pendentes; o da `0008` remove `consultations.liberado_em`, e um novo `upgrade` volta com todos os laudos sem liberação (o paciente deixa de vê-los até o médico salvar de novo); o da `0009` remove `consultations.erro_detalhe`, e a causa das falhas já registradas se perde; o da `0010` apaga as tabelas `appointments` e `doctor_schedules` — todos os agendamentos e as janelas de atendimento — e a duração da consulta de cada médico. Faça um `pg_dump` antes.
- A revisão `0006` (autoria) preenche sozinha o médico das consultas e receitas que já existem: o primeiro médico ativo (menor `id`) ou, sem nenhum, um "Médico Legado" inativo e sem senha que ela mesma cria. Não há script para rodar à mão.

## Usuários da demonstração

Com o banco em dia (`alembic upgrade head`), crie as contas fictícias da demonstração — as médicas **Dra. Helena Martins** (`medica@medvoice.local`, clínica geral, CRM `123456-SP`) e **Dra. Renata Vasconcelos** (`renata.vasconcelos@medvoice.local`, cardiologia, CRM `234567-SP`) e a recepcionista **Carla Souza** (`recepcao@medvoice.local`):

```bash
python scripts/criar_usuario.py
```

O script pede a senha de cada conta sem mostrá-la na tela (mínimo de 8 caracteres, no máximo 72 bytes, com confirmação) e grava só o hash bcrypt. A senha nunca vai por argumento nem fica em arquivo. Rodado de novo, ele não duplica nem altera quem já existe — nem pede a senha outra vez.

A conta de **administrador** (gestão de contas e painel, sem acesso ao prontuário) também nasce só por script — nenhuma rota da API cria administrador:

```bash
python scripts/criar_admin.py
```

Ele pergunta o nome e o e-mail e pede a senha duas vezes, sem mostrá-la, com a mesma regra do `criar_usuario.py`. E-mail que já pertence a uma conta não é alterado. A senha nunca vai por argumento: quem roda o script é a pessoa que vai usar a conta. A carga de dados da demonstração vai passar a exigir também essa conta, como hoje exige as três acima.

## Dados da demonstração

Com as três contas criadas, carregue a agenda da demonstração. Faça um `pg_dump` antes de rodar num banco com dados:

```bash
python scripts/seed_demo.py [--dia AAAA-MM-DD]
```

O script não cria conta nem recebe senha; sem as contas, ele para e manda rodar o `criar_usuario.py`. Tudo entra numa transação só:

- **Janelas:** segunda a sexta, 08:00–12:00 e 13:00–18:00, com consulta de 30 minutos, só nas duas médicas. Janelas diferentes dessas são apagadas e recriadas.
- **Fichas:** 8 pacientes fictícios, com e-mail em `pacientes.medvoice.local`. Ficha que já existe não é alterada.
- **Agendamentos:** 15, no dia útil anterior, no `--dia` (padrão: hoje) e nos dois dias úteis seguintes, nos cinco estados, com 4 consultas finalizadas e laudos já liberados, sem áudio. O horário das 14:30 da Dra. Helena fica livre no `--dia`.

Rodar de novo não duplica: os mesmos registros, identificados por um marcador em `observacao`, vão para o dia pedido e voltam ao status do roteiro, o que reseta o ensaio. Uma consulta criada durante o ensaio não é apagada e continua no histórico da ficha; o script informa quantas ficaram. Um agendamento manual no horário de um registro do roteiro faz o script parar sem gravar nada. Fim de semana é recusado.

## E-mail (envio real)

Sem configurar nada, o backend usa o provider `console`: o e-mail é impresso no terminal, e a demonstração não depende de rede. Para enviar de verdade, use um provedor SMTP — o recomendado é o relay SMTP da **Brevo**, que no plano gratuito entrega a qualquer destinatário sem exigir domínio próprio e atende nas portas 587 e 2525.

1. Crie uma conta gratuita na Brevo. Uma conta nova pode passar por uma ativação antes de liberar o envio.
2. Cadastre o **remetente** (o endereço que aparece no "De:") na área de remetentes (*Senders*) e confirme-o pelo e-mail que a Brevo manda para ele.
3. Na página **SMTP & API**, aba **SMTP**, gere uma **chave SMTP**. A mesma página mostra o servidor, a porta e o login SMTP.
4. No `backend/.env` (nunca no `.env.example`):

   ```env
   EMAIL_PROVIDER=smtp
   EMAIL_FROM=MedVoice <remetente-confirmado@exemplo.com>
   SMTP_HOST=smtp-relay.brevo.com
   SMTP_PORT=587
   SMTP_USER=<login SMTP mostrado na página>
   SMTP_PASSWORD=<chave SMTP gerada>
   ```

   Com `EMAIL_PROVIDER=smtp`, `EMAIL_FROM`, `SMTP_HOST`, `SMTP_USER` e `SMTP_PASSWORD` são obrigatórias: faltando alguma, o backend não sobe, e o erro diz só **quais** faltam, sem repetir nenhum valor do `.env`.
5. Dentro de `backend/`, mande um e-mail de teste para uma caixa sua:

   ```bash
   python scripts/enviar_email_teste.py seu-endereco@exemplo.com
   ```

   O script usa a mesma configuração do backend e mostra o servidor, a porta, o destinatário mascarado e o resultado — nunca o login nem a chave. "Entregue ao servidor SMTP" (saída 0) quer dizer que o provedor aceitou a mensagem: confira a caixa de entrada e o spam.
6. Troque `SMTP_PORT` para `2525` e rode o script de novo: o envio continua funcionando, sem mudar código. Use a 2525 numa rede que bloqueie a 587, como costumam fazer redes de universidade.
7. Para voltar ao modo sem rede, `EMAIL_PROVIDER=console`.

Se o envio falhar, o script termina com saída 1 e o tipo do erro aparece numa linha antes do resultado:

| Erro | Causa provável |
|------|----------------|
| `SMTPAuthenticationError` | `SMTP_USER` ou `SMTP_PASSWORD` errados. A senha é a **chave SMTP** gerada, não a senha da conta |
| `SMTPSenderRefused`, `SMTPDataError` | Remetente (`EMAIL_FROM`) não confirmado no provedor, ou conta ainda em ativação |
| `TimeoutError`, `SMTPServerDisconnected`, `ConnectionRefusedError` | A rede bloqueia a porta (troque para `2525`) ou o servidor não respondeu em 10 segundos |
| `gaierror` | `SMTP_HOST` digitado errado, ou máquina sem internet |
| `SSLCertVerificationError` | O certificado do servidor não confere: `SMTP_HOST` errado ou rede interceptando a conexão. Não desligue a verificação: é ela que protege a chave SMTP |

## Testes

Com o banco no ar (`docker compose up -d`), dentro de `backend/`:

```bash
pytest -q
```

A suíte cria sozinha o banco `medvoice_test` no mesmo container, aplica as migrações e o recria a cada execução. Para usar outro banco, defina `TEST_DATABASE_URL` — o nome **tem** de terminar em `_test`: qualquer outro (inclusive o `medvoice`) é recusado antes de qualquer teste rodar. Detalhes em [`docs/06-stack-tecnologica.md`](../docs/06-stack-tecnologica.md#testes-backendtests).

## Executando

Com o banco em dia (`alembic upgrade head`):

```bash
uvicorn app.main:app --reload
```

A API sobe em `http://localhost:8000`. Documentação interativa em `http://localhost:8000/docs`.
