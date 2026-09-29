# 04 — Fluxo Ponta a Ponta

**Última atualização:** 2026-09-29

Acompanhando uma consulta do começo ao fim, com o arquivo responsável por cada etapa.

---

## Passo 1 — Cadastrar / selecionar o paciente

- **Telas:** `patient-list` (lista) e `patient-form` (cadastro/edição).
- O formulário usa **Reactive Forms**. Só o nome é obrigatório (mín. 3 letras); idade (0 a 150), sexo, telefone, e-mail (formato válido) e observações são opcionais — o **cadastro mínimo** é nome + contato. Campo deixado em branco chega à API como vazio e é gravado como nulo.
- Ao salvar: `PatientService` faz `POST /patients`.
- No backend: `routers/patient.py` → `PatientService.create_patient()` → `PatientRepository.create()` → grava no PostgreSQL.
- **E-mail único:** o `PatientService` normaliza o e-mail (sem espaços, em minúsculas) antes de gravar, e o banco garante a unicidade com o índice `uq_patients_email_lower`. Um segundo paciente com o mesmo e-mail — `Joao@X.com` e `joao@x.com` contam como iguais — recebe **409** ("Já existe um paciente com este e-mail."), no cadastro e na edição, e a tela mostra essa mensagem.

## Passo 2 — Iniciar a consulta

- **Tela:** `consultation-start`.
- Apenas confirma o paciente e mostra o fluxo visual. Ao clicar em "Iniciar", **só navega** para a gravação.
- **Detalhe importante:** nenhuma consulta é criada no banco ainda. A consulta só nasce quando a gravação **termina**.

## Passo 3 — Gravar o áudio

- **Tela:** `consultation-recording` + serviço `AudioRecordingService`.
- Pede permissão do microfone via `navigator.mediaDevices.getUserMedia({ audio: true })` e cria um `MediaRecorder`.
- O áudio é acumulado em pedaços (chunks) a cada 250ms.
- Há um **visualizador de ondas em tempo real** num `<canvas>` (Web Audio API / `AnalyserNode`).
- Erros tratados com clareza: microfone negado (`NotAllowedError`) ou inexistente (`NotFoundError`) → mensagem em PT-BR.

## Passo 4 — Finalizar e fazer upload

Quando o médico clica em "Finalizar", acontece um **encadeamento atômico** (em `consultation-recording.component.ts`):

```typescript
this.consultationService.createConsultation({ paciente_id: this.patientId })
  .pipe(
    switchMap(consultation =>
      this.consultationService.uploadConsultationAudio(consultation.id!, audioBlob)
    ),
    takeUntilDestroyed(this.destroyRef)
  )
  .subscribe({ ... });
```

Em português: **"primeiro crie a consulta; assim que ela existir e eu tiver o ID, envie o áudio para ela."** O `switchMap` (RxJS) é o operador que faz esse "primeiro isso, depois aquilo".

No backend (`routers/consultation.py`), o endpoint `POST /consultations/{id}/audio`:
1. Salva o arquivo de áudio em `backend/uploads/audios/`.
2. Marca a consulta como `status="processando"`.
3. **Dispara o processamento em segundo plano** com `background_tasks.add_task(...)`.
4. **Responde imediatamente** ao frontend (não espera a IA).

## Passo 5 — Transcrição (Whisper)

Em segundo plano, o **orquestrador** `process_consultation_data()` (`services/consultation.py`) entra em ação:

```python
transcriber = get_transcription_service()        # fábrica retorna o Whisper
texto_transcrito = transcriber.transcribe(consultation.audio_path)
```

O `WhisperTranscriptionService` carrega o modelo `base` do Whisper **localmente** (sem custo de API, sem depender de internet nesta etapa) e converte o áudio em texto, com idioma fixado em português (`language="pt"`).

## Passo 6 — Geração do laudo (LLM / Gemini)

```python
report_generator = get_report_service()           # fábrica retorna o Gemini
patient_info = {"name": patient.name}
laudo_gerado = report_generator.generate_report(texto_transcrito, patient_info)
```

O `LLMReportService` (`services/report/llm_service.py`) envia ao **Google Gemini** (`gemini-2.5-flash`) um *prompt* de engenharia que instrui a IA a:
- Agir como "assistente médico especialista".
- Gerar **exatamente 4 seções** em Markdown: `### Identificação`, `### Queixa principal`, `### História`, `### Conduta`.
- **Não inventar dados** (regra anti-alucinação) e manter tom profissional.

> ⚠️ A formatação exata importa: o frontend depende dela para "desmontar" o laudo nas 4 seções editáveis.

## Passo 7 — Salvar resultado

```python
update_data = ConsultationUpdate(
    transcricao=texto_transcrito,
    laudo=laudo_gerado,
    status="finalizada"
)
self.update_consultation(consultation_id, update_data)
```

Se algo falhar em qualquer ponto, um bloco `try/except` grava `status="erro_processamento"`.

## Passo 8 — Visualizar e editar o laudo

- A tela `consultation-processing` faz **polling**: a cada 2 segundos chama `GET /consultations/{id}` e checa o `status`.
- Quando vira `"finalizada"`, navega para `consultation-report`.
- A tela de laudo "desmonta" o Markdown nas 4 seções (`split('### ')`), permite **editar** cada uma, e salva via `PUT /consultations/{id}` (reconstruindo o Markdown).
