# 10 — Telas do Sistema

**Última atualização:** 2026-11-25

---

As telas abaixo foram capturadas do sistema em funcionamento, com o backend real e um banco de demonstração preenchido pelo `seed_demo.py`, no dia 25/11/2026. Pacientes, consultas e contas são fictícios, com e-mails em `.local`. Nenhuma imagem foi editada.

A largura padrão é a de computador (1440 px). As telas marcadas com **celular** também foram capturadas em 375 px. As imagens ficam em [`telas/`](telas/), com nome estável `NN-tela-papel[-visao].png`, para serem citadas pelo número.

| Papel | Telas |
|-------|-------|
| [Acesso público](#1-acesso-público) | 01–02 |
| [Médico](#2-médico) | 03–19 |
| [Recepção](#3-recepção) | 20–23 |
| [Paciente](#4-paciente) | 24–27 |
| [Administrador](#5-administrador) | 28–31 |
| [Qualquer papel](#6-qualquer-papel) | 32 |

---

## 1. Acesso público

### 01 — Login (celular)

![Tela de login](telas/01-login-publico.png)

Entrada por e-mail e senha, ao lado do resumo do que o sistema faz. O erro de login é genérico e não revela se o e-mail existe.

![Tela de login no celular](telas/01-login-publico-375.png)

### 02 — Primeiro acesso: link inválido ou expirado

![Aviso de link inválido ou expirado](telas/02-primeiro-acesso-publico.png)

Quem abre um link de primeiro acesso já usado, vencido ou incompleto vê este aviso, com o caminho para o login. Um link novo é pedido à recepção.

---

## 2. Médico

### 03 — Agenda: Dia (celular)

![Agenda do dia da médica](telas/03-agenda-medico-dia.png)

Os atendimentos do dia, com a situação de cada um (realizado, faltou, cancelado, confirmado, agendado) e os botões **Atender** e **Ver laudo**. Filtra por paciente e por situação.

![Agenda do dia no celular](telas/03-agenda-medico-dia-375.png)

### 04 — Agenda: Semana

![Agenda da semana](telas/04-agenda-medico-semana.png)

A semana em colunas, com o horário e a situação de cada agendamento. Abaixo, a lista do dia escolhido.

### 05 — Agenda: Mês

![Agenda do mês](telas/05-agenda-medico-mes.png)

O calendário do mês com o total de agendamentos por situação em cada dia. Ao escolher um dia, a lista dele aparece embaixo.

### 06 — Pacientes

![Lista de pacientes](telas/06-pacientes-medico.png)

As fichas com idade, sexo, número de consultas e data da última consulta, com busca pelo nome e o botão **Novo Paciente**.

### 07 — Prontuário do paciente (celular)

![Prontuário com histórico clínico](telas/07-prontuario-medico.png)

A ficha com os totais da agenda, o contato e o histórico clínico em linha do tempo: um laudo gerado pela IA, com o resumo da transcrição, e um laudo de outra clínica importado. Receituário e Exames ficam nas abas ao lado. O laudo escrito à mão aparece na tela 13.

![Prontuário no celular](telas/07-prontuario-medico-375.png)

### 08 — Nova consulta

![Início de uma nova consulta](telas/08-nova-consulta-medico.png)

O início do atendimento: gravar a consulta (gravação, IA, laudo) ou escrever o laudo sem gravar.

### 09 — Gravação

![Gravação da consulta em andamento](telas/09-gravacao-medico.png)

A gravação em andamento, com o cronômetro, a onda do áudio, a pausa e **Finalizar Consulta**. Capturada com o microfone de teste do navegador, porque as capturas rodam sem microfone físico.

### 10 — Laudo gerado pela IA (celular)

![Laudo gerado pela IA com título editado](telas/10-laudo-ia-medico.png)

O laudo nas 4 seções (Identificação, Queixa Principal, História da Moléstia Atual e Conduta), com o título editado pela médica ("Ajuste da losartana"), a seção do receituário e os botões **Imprimir** e **Editar Documento**.

![Laudo gerado pela IA no celular](telas/10-laudo-ia-medico-375.png)

### 11 — Laudo em edição

![Laudo aberto para edição](telas/11-laudo-edicao-medico.png)

O laudo aberto para revisão: o título (até 120 caracteres) e as 4 seções editáveis, mais a escolha das receitas a vincular.

### 12 — Falha da IA

![Falha na geração do laudo](telas/12-falha-ia-medico.png)

Quando a geração do laudo falha, a tela mostra o título neutro "Laudo Médico" e oferece **Tentar Novamente** ou **Escrever o laudo à mão**.

### 13 — Laudo escrito à mão

![Laudo escrito pela médica](telas/13-laudo-a-mao-medico.png)

Laudo redigido pela médica sem gravação, marcado como "Escrito pelo médico".

### 14 — Laudo importado

![Laudo externo importado em PDF](telas/14-laudo-importado-medico.png)

Laudo de outra clínica importado em PDF: os dados do documento, o PDF para baixar e o texto extraído, que entra na busca.

### 15 — Importar laudo externo

![Formulário de importação de laudo](telas/15-importar-laudo-medico.png)

O formulário de importação: título, clínica de origem, médico que assinou, data do documento e o arquivo PDF.

### 16 — Receituário

![Novo receituário](telas/16-receituario-medico.png)

O receituário novo: medicamentos com posologia, pedido de exame, observações e os laudos aos quais ele fica ligado. A demonstração não traz receita pronta, por isso o formulário aparece vazio.

### 17 — Pedido de exame

![Pedido de exame emitido](telas/17-pedido-exame-medico.png)

Um pedido de exame já emitido, com os exames, a indicação clínica e o laudo vinculado. Pode ser impresso, editado ou excluído.

### 18 — Buscar laudos

![Busca em laudos com destaque](telas/18-buscar-laudos-medico.png)

A busca por palavra nos laudos da própria médica (gerados pelo sistema e importados), com o trecho encontrado em destaque. A outra aba busca no texto dos resultados de exame em PDF.

### 19 — Meu perfil

![Perfil da médica](telas/19-meu-perfil-medico.png)

Os dados da conta (nome, e-mail, telefone), o registro profissional (CRM e especialidade, que só o administrador altera) e a troca de senha.

---

## 3. Recepção

### 20 — Agenda geral (celular)

![Agenda geral da recepção](telas/20-agenda-recepcao-dia.png)

A agenda de todos os médicos no dia, com filtros por paciente, situação e médico, e as ações de confirmar presença, reagendar e cancelar.

![Agenda geral no celular](telas/20-agenda-recepcao-dia-375.png)

### 21 — Agendar

![Agendamento pela recepção](telas/21-agendar-recepcao.png)

O agendamento em passos: paciente (busca pelo nome), especialidade, médico, dia, horário livre e confirmação.

### 22 — Reagendar

![Reagendamento de uma consulta](telas/22-reagendar-recepcao.png)

O agendamento atual e a escolha do novo dia e horário com o mesmo médico. Trocar o médico ou o paciente exige cancelar e agendar de novo.

### 23 — Ficha do paciente

![Cadastro do paciente](telas/23-ficha-paciente-recepcao.png)

O cadastro do paciente editado pela recepção (dados pessoais, contato e observações iniciais), com os totais da agenda e a situação do acesso ao portal.

---

## 4. Paciente

### 24 — Portal (celular)

![Portal do paciente](telas/24-portal-paciente.png)

A página inicial do paciente: as próximas consultas e os laudos liberados pela médica.

![Portal do paciente no celular](telas/24-portal-paciente-375.png)

### 25 — Meus exames

![Exames do paciente](telas/25-meus-exames-paciente.png)

Os pedidos de exame com a situação de cada exame e os resultados em PDF já anexados. O próprio paciente pode enviar um resultado.

### 26 — Meus dados

![Dados do paciente](telas/26-meus-dados-paciente.png)

O cadastro que a clínica tem do paciente, com o botão **Editar** para atualizar o que mudou.

### 27 — Agendar

![Agendamento pelo paciente](telas/27-agendar-paciente.png)

O agendamento feito pelo próprio paciente: especialidade, médico, dia e horário livre.

---

## 5. Administrador

### 28 — Painel

![Painel do administrador](telas/28-painel-admin.png)

Os números do sistema: contas por papel, fichas, resultados de exame e agendamentos e consultas por situação. Nenhum conteúdo clínico aparece.

### 29 — Usuários

![Contas do sistema](telas/29-usuarios-admin.png)

As contas com papel, registro e situação, filtros por papel e situação, e as ações de editar, inativar e excluir. Contas de administrador não são alteradas por esta tela.

### 30 — Nova conta

![Cadastro de nova conta](telas/30-nova-conta-admin.png)

O cadastro de uma conta de médico ou de recepção. A conta nasce sem senha e a pessoa recebe um link para criar a própria.

### 31 — Especialidades

![Especialidades da clínica](telas/31-especialidades-admin.png)

As especialidades oferecidas, com quantos médicos ativos cada uma tem e as ações de renomear, inativar e excluir.

---

## 6. Qualquer papel

### 32 — Sem acesso

![Aviso de área sem acesso](telas/32-sem-acesso-recepcao.png)

O aviso exibido quando uma conta abre a área de outro perfil (aqui, a recepção), com o botão para voltar ao início.
