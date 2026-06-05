# 05 — Padrões de Projeto e Arquitetura

**Última atualização:** 2026-06-05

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
- **No código:** `schemas/patient.py` define `PatientCreate` (entrada), `PatientUpdate` (parcial), `PatientResponse` (saída). Validações ficam aqui (ex.: idade `ge=0, le=150`). Há um DTO composto, `PatientProfileResponse` (paciente + suas consultas num pacote só).

### Strategy + Factory + ABC — o coração da flexibilidade da IA
- **ABC (interface/contrato):** `BaseTranscriptionService` diz "*todo serviço de transcrição DEVE ter `transcribe(audio_path) → str`*". Só diz **o quê**, não **como**.
- **Strategy:** implementações intercambiáveis do contrato — `WhisperTranscriptionService` (real) e `MockTranscriptionService` (simulado).
- **Factory:** `get_transcription_service()` decide qual implementação entregar, escondendo a escolha de quem chama.
- **Analogia:** uma **tomada padrão**. O contrato (ABC) é o formato da tomada; as estratégias são aparelhos diferentes que encaixam; a fábrica decide qual plugar. O orquestrador só "usa a tomada".
- **Por que importa:** o projeto migrou de OpenAI/GPT-4 para **Whisper + Gemini sem reescrever o orquestrador** — é a **Inversão de Dependência** (o "D" do SOLID) funcionando.

### Dependency Injection
Em vez de uma classe criar suas dependências, ela as **recebe de fora**.
- **No código:** o FastAPI injeta a sessão do banco via `db: Session = Depends(get_db)` em cada endpoint. O `get_db` abre a sessão, entrega (`yield`) e fecha no `finally`.

### Background Task ("atire e esqueça")
Disparar trabalho pesado sem bloquear a resposta.
- **No código:** `background_tasks.add_task(process_consultation_in_background, consultation_id)`. A task abre a **própria** sessão de banco (`SessionLocal()` com `try/finally`), em vez de reusar a sessão do request — evitando compartilhar uma sessão entre o ciclo da requisição e a thread da task (frágil e não thread-safe).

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
Classe-base que centraliza a URL da API e o `HttpClient`; `PatientService` e `ConsultationService` herdam dela (`extends BaseService`).

### Outros padrões observados
- **Container/Presentational** (Smart vs Dumb Components).
- **Reactive Forms** (validação declarativa no `patient-form`).
- **Polling** (acompanhar processamento assíncrono).
- **State machine** de gravação (`IDLE/RECORDING/PAUSED/FINISHED/ERROR`).
- **`forkJoin` + `catchError`** com **degradação graciosa** no perfil (se as consultas falharem, a tela ainda carrega o paciente).
- **Facade** sobre APIs do navegador (`AudioRecordingService` encapsula `MediaRecorder`/Web Audio).
