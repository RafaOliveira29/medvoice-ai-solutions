# 📚 Documentação do Projeto

> **MedVoice AI Solutions** — Sistema de Gerenciamento de Pacientes e Consultas com IA
> Documentação viva — **deve ser atualizada conforme o projeto evolui**.

**Última atualização:** 2026-11-26
**Versão do documento:** 2.04

---

## Índice

| # | Documento | O que contém |
|---|-----------|--------------|
| 01 | [Visão Geral](01-visao-geral.md) | O que é o projeto, o problema que resolve, o intuito e o público-alvo |
| 02 | [Arquitetura](02-arquitetura.md) | Os 3 blocos (Frontend / Backend / IA), diagrama do fluxo, processamento assíncrono e autenticação e autorização (quem acessa cada recurso) |
| 03 | [Estrutura de Pastas](03-estrutura-de-pastas.md) | O papel de cada pasta e camada, no backend e no frontend |
| 04 | [Fluxo Ponta a Ponta](04-fluxo-ponta-a-ponta.md) | Passo a passo: do cadastro do paciente até o laudo gerado pela IA |
| 05 | [Padrões de Projeto](05-padroes-de-projeto.md) | Todos os design patterns aplicados, com analogias e onde aparecem no código |
| 06 | [Stack Tecnológica](06-stack-tecnologica.md) | Bibliotecas e frameworks usados no backend e no frontend |
| 07 | [Pontos de Atenção](07-pontos-de-atencao.md) | Backlog técnico: segurança, reprodutibilidade, consistência, dívidas e o trabalho futuro de segurança |
| 08 | [Modelo Físico do BD](08-modelo-fisico-bd.md) | Diagrama ER e DDL do banco PostgreSQL (tabelas, chaves, relacionamento) |
| 09 | [Avaliação do Laudo](09-avaliacao-do-laudo.md) | Como o laudo do Gemini é pedido e conferido (saída estruturada, regras clínicas, verificação) e a comparação do prompt antigo com o novo em transcrições fictícias, com os limites |
| 10 | [Telas do Sistema](10-telas-do-sistema.md) | As 32 telas do sistema por papel (público, médico, recepção, paciente e administrador), capturadas da demonstração, cada uma com uma legenda curta |
| — | [CHANGELOG](CHANGELOG.md) | Histórico de evolução do projeto e da documentação |

---

## Como manter esta documentação

Esta pasta `docs/` é uma **documentação viva**. Sempre que o projeto mudar, atualize aqui:

1. **Mudou uma funcionalidade ou fluxo?** → atualize o documento correspondente (`02` a `05`).
2. **Adicionou/removeu uma dependência?** → atualize a [Stack Tecnológica](06-stack-tecnologica.md).
3. **Resolveu um item do backlog?** → marque como resolvido em [Pontos de Atenção](07-pontos-de-atencao.md).
4. **Qualquer mudança relevante** → registre uma linha no [CHANGELOG](CHANGELOG.md) com a data.
5. **Atualize a data e a versão** no topo deste README e do documento alterado.

> 💡 Dica: trate cada PR/commit importante como uma oportunidade de atualizar o doc afetado. Documentação desatualizada engana mais do que ajuda.

---

## Convenção de caminhos

Os caminhos citados nos documentos são **relativos à raiz do projeto** (a pasta que contém `backend/` e `frontend/`), para que continuem válidos mesmo se a pasta do projeto for renomeada.
