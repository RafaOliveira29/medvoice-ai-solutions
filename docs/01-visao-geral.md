# 01 — Visão Geral

**Última atualização:** 2026-06-05

---

## O que é

O **MedVoice AI Solutions** é um **Sistema de Gerenciamento de Pacientes e Consultas com Inteligência Artificial**, desenvolvido como Trabalho de Conclusão de Curso (TCC / Projeto Integrador).

## O problema que resolve

Durante uma consulta, o médico conversa com o paciente, examina, ouve queixas e decide condutas. Depois, precisa **parar tudo e digitar um laudo/prontuário** — um trabalho repetitivo, demorado e que rouba tempo do atendimento. Essa "carga administrativa" é uma das maiores dores do dia a dia clínico.

## A solução / o intuito

> **O médico grava o áudio da consulta e a IA transcreve a fala e redige um laudo clínico estruturado automaticamente.**

O médico só precisa **revisar e editar** o resultado. É como ter um **"escrivão digital"** que ouve a consulta e entrega o relatório pronto.

### Cadeia de valor

1. O médico cadastra ou seleciona o paciente.
2. Inicia uma consulta e **grava o áudio** direto pelo navegador.
3. O sistema **transcreve** a fala (voz → texto) com o **Whisper** (rodando localmente).
4. O sistema envia o texto para um **LLM (Google Gemini)**, que **redige um laudo estruturado** em 4 seções: *Identificação, Queixa Principal, História e Conduta*.
5. O médico **revisa e edita** o laudo gerado e salva.

## Público-alvo

- **Hoje:** um **MVP (Produto Mínimo Viável) acadêmico funcional**, voltado à demonstração de TCC — mas com o fluxo de IA real e ativo de ponta a ponta.
- **Potencial de mercado:** pequenas clínicas e consultórios particulares que queiram reduzir o tempo gasto com documentação clínica.

## Estado atual (resumo)

- ✅ CRUD completo de pacientes e consultas.
- ✅ CRUD de receitas (prescrições) com vínculo N:N a laudos (uma receita em vários laudos e vice-versa, sempre do mesmo paciente).
- ✅ Gravação de áudio no navegador com upload.
- ✅ Transcrição real (Whisper local) e geração de laudo real (Google Gemini) — **ativos no código**.
- ✅ Frontend completo com 9 telas e fluxo guiado.
- ⚠️ Pendências de **prontidão** (segurança, reprodutibilidade, documentação) detalhadas em [07 — Pontos de Atenção](07-pontos-de-atencao.md).
