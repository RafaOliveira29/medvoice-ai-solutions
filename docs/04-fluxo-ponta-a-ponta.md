# 04 — Fluxo Ponta a Ponta

**Última atualização:** 2026-11-24

Acompanhando uma consulta do começo ao fim, com o arquivo responsável por cada etapa.

---

## Passo 0 — Entrar no sistema (sessão)

> Backend, tela de entrada (`/login`) e menu por perfil prontos. **Todas as rotas dos passos seguintes** (`/patients`, `/consultations`, `/prescriptions`) **exigem sessão** (sem token, 401) **e o papel certo** (papel errado, 403 `{"detail": "Seu perfil não tem acesso a este recurso."}`) — ver "Quem acessa cada rota" abaixo. Os áudios gravados não têm endereço público: só saem pela rota `GET /consultations/{id}/audio`, com sessão e regra de prontuário (Passo 4).

### Quem acessa cada rota (menor privilégio)

| Rota | Médico | Recepcionista | Paciente | Administrador |
|------|:------:|:-------------:|:--------:|:-------------:|
| `POST /patients/` · `GET /patients/` · `GET /patients/busca` · `PUT /patients/{id}` (cadastro) | ✅ | ✅ | — | ✅ |
| `GET /patients/{id}` (dados cadastrais, sem histórico clínico) | ✅ | ✅ | — | ✅ |
| `GET /patients/{id}/consultations` · `GET /patients/{id}/prescriptions` · `GET /patients/{id}/exam-requests` · `GET /patients/{id}/exam-results` (histórico clínico) | ✅ | **403** | — | **403** |
| `POST /patients/{id}/exam-results` (anexar o PDF do resultado de exame) | ✅ | **403** | — | **403** |
| `POST /patients/{id}/consultations/import` (importar o laudo de outra clínica) | ✅ | **403** | — | **403** |
| `POST /patients/{id}/access-link` (liberar o acesso do paciente ao portal) | ✅ | ✅ | — | **403** |
| `DELETE /patients/{id}` (só o cadastro sem histórico clínico) | ✅ | **403** | — | ✅ |
| `/consultations/…` — **ler** (`GET` da consulta e das receitas vinculadas) | ✅ de qualquer médico | — | — | **403** |
| `/consultations/…` — **alterar** (`PUT`, `DELETE`, enviar o áudio) | ✅ só as suas | — | — | **403** |
| `GET /consultations/busca` (buscar por palavra-chave nos laudos) | ✅ só nos seus | — | — | **403** |
| `GET /consultations/{id}/audio` (ouvir a gravação) | ✅ de qualquer médico | — | — | **403** |
| `GET /consultations/{id}/arquivo` (baixar o PDF do laudo importado) | ✅ de qualquer médico | — | — | **403** |
| `/prescriptions/…` — ler / alterar (`PUT`, `DELETE`) | ✅ lê de qualquer médico; altera só as suas | — | — | **403** |
| `/exam-requests/…` — criar, ler / alterar (`PUT`, `DELETE`) | ✅ lê de qualquer médico; altera só os seus | — | — | **403** |
| `/exam-results/…` — ler, baixar o PDF / excluir · `GET /exam-results/busca` | ✅ lê de qualquer médico; exclui só os que enviou; busca nos pacientes que atende | — | — | **403** |
| `GET /me/patient` · `PUT /me/patient` · `GET /me/consultations` · `GET /me/exam-requests` · `GET /me/exam-results` · `POST /me/exam-results` · `GET /me/exam-results/{id}/arquivo` · `DELETE /me/exam-results/{id}` (portal do paciente) | — | — | ✅ só o próprio | **403** |
| `GET /appointments` (agenda por período) | ✅ só a própria | ✅ de qualquer médico | — | **403** |
| `GET /appointments/resumo` (contadores do paciente por situação) | ✅ só os agendamentos dele | ✅ de todos os médicos | — | **403** |
| `POST /appointments` · `PATCH /appointments/{id}/status` · `GET /appointments/{id}` · `PATCH /appointments/{id}/horario` (agendar, confirmar, cancelar, marcar falta, ler um agendamento, reagendar) | — | ✅ | — | **403** |
| `GET /me/appointments` · `POST /me/appointments` · `PATCH /me/appointments/{id}/status` (a própria agenda, só cancelar) | — | — | ✅ só o próprio | **403** |
| `GET /doctors` · `GET /doctors/{id}/free-slots` (escolher o médico e o horário) | ✅ | ✅ | ✅ | **403** |
| `GET` · `POST /admin/users` · `GET` · `PUT` · `DELETE /admin/users/{id}` · `POST /admin/users/{id}/inativar` · `/ativar` · `/link-de-senha` · `GET /admin/painel` (gestão de contas e painel) | **403** | **403** | **403** | ✅ |
| `GET /auth/me` · `POST /auth/logout` · `POST /auth/senha` (a própria sessão) | ✅ | ✅ | ✅ | ✅ |
| `GET /perfil` · `PUT /perfil` (Meu perfil: a própria conta) | ✅ | ✅ | — | **403** |

- **Duas checagens, nesta ordem:** o **papel** é conferido na rota (quem está fora da coluna recebe 403); o **dono** do registro, depois, no service. O que um médico não pode alterar — a consulta ou a receita de outro médico — devolve **404**, com a **mesma** resposta de um id que não existe (`{"detail": "Consulta não encontrada"}`, `"Receita não encontrada"`, `"Pedido de exame não encontrado"`, `"Paciente não encontrado"`): a resposta não revela que o registro existe. A regra de produto por trás está no [02-arquitetura.md](02-arquitetura.md#quem-vê-e-quem-altera-o-prontuário).
- **A recepcionista** cadastra, lista e edita pacientes, mas não lê conteúdo clínico: o histórico de um paciente devolve 403 para ela — a função dela não exige laudo nem receita. Excluir um paciente também não é dela (**403**).
- **O administrador** cadastra, lista, busca, edita e exclui pacientes (a exclusão com o mesmo **409** do histórico), mas nunca lê o que é clínico: histórico, consulta, laudo, transcrição, áudio, receita, pedido, resultado de exame, a importação de laudo, o link de acesso ao portal, a agenda, a lista de médicos, as buscas de laudo e de resultado e o portal `/me` devolvem **403** para ele. O que é só dele — as contas e o painel — está em "A gestão de contas e o painel", abaixo.
- **Excluir paciente desfaz um cadastro feito por engano, e não apaga histórico:** se o paciente tem qualquer consulta, receita, pedido ou resultado de exame — de qualquer médico —, o `DELETE /patients/{id}` devolve **409** `{"detail": "Paciente com histórico clínico não pode ser excluído"}` e nada é apagado, nem as gravações no disco. Sem consulta e sem receita, a exclusão segue (**204**); a conta de acesso ligada à ficha, se houver, continua existindo — só o vínculo some. **Na tela** (o botão Excluir do perfil do paciente), o 409 aparece no próprio modal — "Não é possível excluir", com a explicação do servidor e o aviso de que o histórico continua guardado —, sem o botão de excluir, que não adiantaria; outra falha (sem conexão, erro do servidor) também aparece no modal, que deixa tentar de novo; o 204 leva de volta à lista.
- **O paciente** não usa nenhuma rota por id — nem a do próprio prontuário (403): lê o que é dele só pelo portal (`/me`, abaixo). A conta dele é ligada a uma ficha (`patients.user_id`); ela nasce quando a equipe gera o link de primeiro acesso, e a senha, quando ele abre o link (Passo 1).
- **Médico com médico:** qualquer médico **lê** consultas, laudos, receitas e áudio de qualquer paciente — o prontuário é da clínica —, mas só **altera** o que ele mesmo criou: editar o laudo, excluir, enviar o áudio, editar ou excluir a receita de outro médico devolve 404. Um upload recusado não chega a gravar o arquivo no disco.
- **Listagens gerais:** `GET /consultations/` e `GET /prescriptions/` devolvem **só os registros do médico logado**, do mais recente ao mais antigo, em páginas: `?limit=` (padrão 50, de 1 a 100) e `?offset=` (a partir de 0); fora dessas faixas, **422**. O histórico de um paciente, com os registros de todos os médicos, continua em `GET /patients/{id}/consultations` e `/prescriptions`.
- **Lista de pacientes paginada:** `GET /patients/busca?termo=&limit=&offset=` (médico, recepcionista e administrador; o paciente recebe **403**) devolve **200** `{"total", "resultados"}`, com as mesmas linhas de `GET /patients/` (cadastro, `acesso_ativo`, `consultation_count` e `last_consultation_date`), em ordem alfabética do nome e, no empate, pela ordem de cadastro, para as páginas não repetirem nem pularem ninguém. `termo` é opcional, até 100 caracteres, sem contar os espaços das bordas; em branco, traz todos. Ele acha parte do nome sem diferenciar maiúsculas (`hel` acha "Helena" e "Marcelo Helender"), mas diferencia acentos (`joao` não acha "João"), como o filtro que a tela fazia antes; `%`, `_` e `\` são texto, não curinga. `limit` tem padrão 20, de 1 a 100; `offset` vai de 0 a 1.000.000; fora dessas faixas, **422**, e um `offset` além do fim devolve a lista vazia com o `total`. A página toda custa um número fixo de consultas ao banco: as consultas de todos os pacientes da página vêm numa só, sem o laudo. O nome digitado não fica no log de acesso do servidor (`termo=***`). `GET /patients/` continua devolvendo a lista inteira, sem página, mas o front não a usa mais: o agendamento da recepção também escolhe o paciente pela busca ([07](07-pontos-de-atencao.md)).
- **Busca nos laudos:** `GET /consultations/busca?termo=&paciente_id=&limit=&offset=` procura só nos laudos **do médico logado**. Outro médico, com o mesmo termo, não recebe nada, embora possa abrir o laudo pelo prontuário. `termo` tem de 3 a 200 caracteres, sem contar os espaços das bordas; `paciente_id` é opcional; `limit` tem padrão 20, de 1 a 100; `offset` vai de 0 a 1.000.000; fora dessas faixas, **422**. A resposta é **200** `{"total", "resultados": [{"consultation_id", "paciente_id", "paciente_nome", "data", "origem", "clinica_origem", "trecho"}]}`, por relevância e, no empate, da mais recente à mais antiga. A busca ignora acento e acha pelo radical (`reducao` acha "redução"; `dor` acha "dores"). **O nome do paciente também casa**, sempre dentro do escopo do médico: `helena` traz os laudos da Helena registrados por ele, e nome e conteúdo se combinam (`helena lombar`). **A última palavra vale como começo de palavra** quando tem 3 ou mais letras ou dígitos e o termo termina nela: `prescri` acha "prescrição", e `nau dipirona` não acha "náuseas", porque só a última vira começo. Palavra comum sozinha (`para`) ou só símbolos (`%%%`) devolvem 200 com a lista vazia, e `%` e `_` não são curingas. O `trecho` é texto puro, com a palavra encontrada entre `[[ ]]`, e nunca traz o laudo inteiro nem HTML ([05-padroes-de-projeto.md](05-padroes-de-projeto.md#a-busca-de-laudos-escopo-na-consulta-e-trecho-sem-html)).
- Uma rota nova nesses routers só passa no teste `tests/test_matriz_de_acesso.py` se ganhar a sua linha nesta tabela.

### A gestão de contas e o painel (`/admin`)

> Só o administrador passa; qualquer outro perfil recebe **403**. O guard está no próprio router (`require_admin`), então uma rota nova ali já nasce só para ele. As telas estão mais abaixo, em **O painel do administrador**, **A gestão de usuários**, **Criar e editar conta** e **As especialidades** (frontend).

| Rota | Entrada | Resposta |
|------|---------|----------|
| `GET /admin/users?role=&ativo=` | papel e situação opcionais | **200** a lista de **todas** as contas (inclusive pacientes e administradores), por nome: `{"id", "name", "email", "role", "specialty", "specialty_nome", "crm", "duracao_consulta_min", "is_active", "tem_senha", "created_at"}` (`specialty` é o código da especialidade, e `specialty_nome`, o nome cadastrado) — nunca o hash, a versão de token nem token |
| `GET /admin/users/{id}` | — | **200** a conta · **404** "Usuário não encontrado." |
| `POST /admin/users` | `{"name", "email", "role", "specialty"?, "crm"?, "duracao_consulta_min"?}` | **201** a conta, **sem senha** · **400** papel fora de `medico` e `recepcionista`, médico sem CRM ou especialidade, recepção com CRM ou especialidade, "Especialidade não cadastrada." · **409** e-mail ou CRM de outra conta; especialidade inativa: "A especialidade X está inativa. Ative a especialidade X antes." · **422** formato (o código da especialidade é `^[a-z0-9_]+$`, até 30) |
| `PUT /admin/users/{id}` | nome, e-mail, especialidade, CRM, duração (parcial) | **200** · o papel no corpo é ignorado; nulo em nome, e-mail ou duração não muda nada; CRM nulo de médico → **400**; especialidade não cadastrada → **400**; conta de paciente → **400** · **409** e-mail ou CRM de outra conta; trocar para especialidade inativa (manter a atual, mesmo inativa, é aceito) |
| `POST /admin/users/{id}/inativar` · `POST /admin/users/{id}/ativar` | — | **200** a conta · vale para médico, recepção **e paciente** · **409** ao ativar médico de especialidade inativa (todo médico ativo tem especialidade ativa) |
| `DELETE /admin/users/{id}?confirmacao=` | o e-mail da conta, digitado de novo | **204** · **400** sem a confirmação, ou com outro e-mail (sem diferenciar maiúsculas): "Para excluir, confirme digitando o e-mail da conta." · **409** a conta tem registros: "…Inative a conta." · conta de paciente → **400** |
| `POST /admin/users/{id}/link-de-senha` | — | **201** `{"email_mascarado", "expira_em", "link", "envio"}`, com `Cache-Control: no-store` · **409** a conta já tem senha, está inativa ou recebeu 3 links na última hora · conta de paciente → **400** |
| `GET /admin/painel` | — | **200** só números (abaixo) |

- **No backend:** `routers/admin.py` → `AdminService` (`services/admin.py`) → `UserRepository` e `PainelRepository`, com a política `assert_pode_gerenciar_contas` em cada método do service e um commit único por ação.
- **A conta nasce sem senha:** o administrador cria a conta do médico ou da recepção e depois gera o **link de senha**, que é o link de redefinição de **30 minutos** (`FRONTEND_URL/redefinir-senha/<token>`), enviado por e-mail; a pessoa cria a senha em `POST /auth/redefinir-senha/{token}`. O `link` só volta na resposta com `EXPOR_LINK_ACESSO=true`. O mesmo link sai do "esqueci a senha" de uma conta da equipe que ainda não criou a senha.
- **Formatos:** o e-mail é gravado em minúsculas e sem espaços nas bordas; o CRM segue `^\d{4,7}-[A-Za-z]{2}$` (`123456-SP`) e é gravado em maiúsculas; `duracao_consulta_min` vai de 10 a 240 minutos, com padrão 30. Fora disso, **422**.
- **Inativar derruba a sessão na hora:** a versão de token da conta sobe junto, então a sessão aberta cai já na requisição seguinte, e o token antigo continua inválido depois de reativar — a pessoa entra de novo pelo login. A conta inativa não entra. Inativar também invalida os links pendentes da conta (primeiro acesso e redefinição): reativar **não** ressuscita um link antigo nem emite outro, e quem ainda não tinha criado a senha precisa de um link novo (`link-de-senha`, o "esqueci a senha" ou, para o paciente, "Liberar acesso").
- **Excluir só o que não deixou rastro:** a conta de médico ou de recepção com **qualquer** registro — consulta, receita, pedido, resultado de exame enviado, horário de agenda, agendamento como médico ou agendamento criado ou cancelado por ela — recebe **409**, e a saída é inativar. A conferência vem antes do `DELETE`, e as chaves estrangeiras com `RESTRICT` seguram o registro criado no mesmo instante, com a mesma resposta.
- **Conta de administrador fica de fora:** editar, inativar, ativar, excluir ou gerar link para uma conta de administrador — inclusive a própria — devolve **409** "Contas de administrador, inclusive a sua, não são alteradas por aqui.". Administrador só nasce pelo script `scripts/criar_admin.py`.
- **O painel não mostra ninguém:** `{"contas": [{"role", "ativas", "inativas", "sem_senha"}] (os quatro papéis), "fichas_de_paciente": {"total", "com_acesso_ativo"}, "consultas_por_status": {pendente, processando, finalizada, erro_processamento}, "agendamentos_de_hoje_por_status": {agendado, confirmado, realizado, cancelado, faltou}, "resultados_de_exame"}` — todo papel e todo status aparecem, com zero quando não há nenhum. Nenhum nome, e-mail ou texto clínico sai dali.
- **Especialidades (`/admin/especialidades`):** a lista que o médico escolhe é mantida aqui, pelo `SpecialtyService` (`services/specialty.py`, política `assert_pode_gerenciar_especialidades`, commit único).

| Rota | Entrada | Resposta |
|------|---------|----------|
| `GET /admin/especialidades` | — | **200** `[{"code", "name", "is_active", "medicos_ativos", "medicos"}]`, por nome (sem diferenciar acento e maiúsculas) |
| `POST /admin/especialidades` | `{"name"}` (2 a 60 caracteres) | **201** a especialidade, ativa, com o `code` gerado pelo nome (sem acento, minúsculas, `_` no lugar de espaço e símbolo, até 30) · **409** "Já existe uma especialidade com esse nome." (o mesmo nome sem diferenciar maiúsculas, ou o mesmo código: "Clinica geral" esbarra em "Clínica geral") · **422** fora do tamanho, nome que sem acento e sem símbolos fica vazio (`!!!`), ou `code` no corpo |
| `PUT /admin/especialidades/{code}` | `{"name"}` | **200** com o nome novo e o **mesmo** código (as contas não mudam) · **404** · **409** nome de outra |
| `POST /admin/especialidades/{code}/inativar` | — | **200** · **409** "Há N médico(s) ativo(s) com esta especialidade. Troque a especialidade deles ou inative as contas antes." |
| `POST /admin/especialidades/{code}/ativar` | — | **200** · **404** |
| `DELETE /admin/especialidades/{code}` | — | **204** · **409** "A especialidade está em uso por alguma conta e não pode ser excluída. Inative a especialidade." (qualquer conta, ativa ou inativa) · **404** |

- **Todo médico ativo tem especialidade ativa:** a inativação trava a linha da especialidade (`FOR UPDATE`) e conta os médicos ativos; criar médico, trocar a especialidade e ativar a conta travam a mesma linha (`FOR SHARE`). Quem chega depois espera e enxerga o que o outro gravou: a especialidade inativada no meio não recebe médico, e o médico criado no meio impede a inativação. A exclusão é decidida pela FK das contas, com `RESTRICT`.
- **Médico novo sem agenda:** nenhuma rota cria o horário de atendimento (`doctor_schedules`); o médico criado pelo administrador não tem horário livre até a agenda ser configurada ([07](07-pontos-de-atencao.md)).

### O portal do paciente (`/me`)

> As telas do portal (frontend) usam estas rotas pelo `MeService` — ver "As telas do portal" logo abaixo.

| Rota | Entrada | Resposta |
|------|---------|----------|
| `GET /me/patient` | — | **200** `{"name", "email", "age", "gender", "phone", "observations"}` |
| `PUT /me/patient` | JSON com qualquer um de `age`, `gender`, `phone`, `observations` | **200** no mesmo formato · **422** |
| `GET /me/consultations` | — | **200** `[{"id", "data", "liberado_em", "laudo", "medico_nome"}]`, da mais recente à mais antiga |
| `GET /me/exam-requests` | — | **200** `[{"id", "medico_nome", "medico_crm", "data", "indicacao_clinica", "exames": [{"id", "descricao"}]}]`, do mais recente ao mais antigo |
| `GET /me/exam-results` · `POST /me/exam-results` · `GET /me/exam-results/{id}/arquivo` · `DELETE /me/exam-results/{id}` | ver "O resultado de exame em PDF" | listar, enviar e baixar os próprios resultados de exame |

- **Sem id na URL:** o portal acha a ficha pela sessão (`patient_id` do usuário logado). Não há id para trocar nas listas: a classe inteira de "mudar o número na URL e ler o de outra pessoa" não existe aqui. As duas rotas com id — cancelar o próprio agendamento e baixar o próprio resultado de exame — conferem o id contra a ficha da sessão, e o de outro paciente dá **404**, igual ao inexistente.
- **Só o paciente, e só com ficha:** médico e recepcionista recebem 403; conta de paciente sem ficha ligada recebe **403** `{"detail": "Sua conta ainda não está ligada a um prontuário."}` — nunca uma lista vazia, que esconderia o problema.
- **O cadastro:** o paciente altera só telefone, idade, gênero e observações (parcial: o que não vier fica como estava); `name` e `email` enviados são ignorados — o e-mail é o login, e o nome é o do prontuário.
- **As consultas:** só as do próprio prontuário cujo laudo o médico **liberou** (`liberado_em`, ver Passo 8), com o laudo e o nome do médico — sem a transcrição, sem o áudio e sem o status. Um laudo que só a IA escreveu não aparece.
- **Os pedidos de exame:** todos os do próprio prontuário, de qualquer médico, **assim que criados** — sem liberação, ao contrário do laudo: o pedido é o papel que o paciente leva ao laboratório. A resposta não traz `paciente_id` nem `consultation_id`, porque a consulta pode ter um laudo ainda não liberado. A receita continua fora do portal.

**As telas do portal** — três telas próprias, só do paciente, carregadas só quando abertas e já no visual do design system:
- **Início** (`pages/portal`, rota `/portal`, o item "Início" do menu): "Olá, {nome}", o botão **Sair**, **Próximas consultas** e **Minhas consultas**. Pede `GET /me/consultations` e `GET /me/appointments`.
- **Próximas consultas:** acima dos laudos, as consultas marcadas de hoje a 30 dias à frente (`GET /me/appointments?data_inicio=&data_fim=`, a mesma rota de **Meus agendamentos**), só as **agendadas** e **confirmadas** que ainda não terminaram, da mais próxima à mais distante. Cada uma mostra o dia ("sáb, 14/11"), o horário, o médico com a especialidade e o status em texto e ícone. Sem nenhuma: "Nenhuma consulta marcada.", com o atalho **Agendar consulta** (`/agendar`). O quadro carrega à parte: se ele falhar, os laudos aparecem do mesmo jeito, e o **Tentar novamente** do quadro busca só as consultas. Conta sem prontuário vê só a orientação, sem o quadro.
- **Minhas consultas:** cada laudo liberado, do mais recente ao mais antigo, com a data, o nome do médico e o laudo separado nas seções dele ("Queixa principal", "Conduta"…), só como texto — o que vem do servidor nunca vira HTML. Sem laudo liberado: "Seus laudos aparecem aqui depois que o médico os revisar."
- **Meus dados** (`pages/meus-dados`, rota `/portal/meus-dados`, o item "Meus dados" do menu): pede só `GET /me/patient` e mostra nome e e-mail só para leitura — o e-mail é o login —, e idade, sexo, telefone e observações editáveis em **Editar**, com a régua do servidor (idade inteira de 0 a 150, observações até 1000 caracteres). Como o paciente vê os valores atuais antes de editar, o campo que ele apaga é enviado vazio e limpa o dado.
- **Meus exames** (`pages/meus-exames`, rota `/portal/exames`, o item "Meus exames" do menu): pede `GET /me/exam-requests` e `GET /me/exam-results` e mostra os **Pedidos de exame**, do mais recente — data, médico e CRM, indicação clínica e os exames numerados, cada um com o estado em texto e ícone (**Com resultado** ou **Aguardando resultado**), o botão **Enviar resultado** e os PDFs já ligados a ele — e os **Outros resultados**, os que não estão ligados a um exame dos pedidos. Cada resultado traz o título (ou o nome do arquivo), a data, a origem ("Enviado por você" ou "Anexado pela clínica") e o tamanho, com **Abrir PDF**, que baixa o arquivo pela sessão (`GET /me/exam-results/{id}/arquivo`) e o abre numa aba nova, como na aba Exames da equipe. **Enviar resultado** num exame já vem com ele escolhido e manda o vínculo (`exam_request_item_id`); o do topo é avulso, sem exame. O formulário tem o exame (ou nenhum), o arquivo e o título opcional, recusa antes do envio o que não é PDF ou passa de 10 MB e mostra o `detail` do 400 e do 413 do servidor (`POST /me/exam-results`); enviado, o exame passa a **Com resultado** na hora. **Excluir** aparece só no resultado que o próprio paciente enviou fora de um exame do pedido (`enviado_pelo_paciente` e sem `exam_request_item_id`, a mesma regra do servidor); o que a clínica anexou e o que está ligado a um exame do pedido ficam no prontuário. O botão abre a confirmação ("O PDF … será apagado e não poderá ser recuperado. A clínica também deixa de vê-lo."); confirmado, `DELETE /me/exam-results/{id}` e o resultado sai da lista na hora, com "Resultado excluído.". O **409** do servidor aparece dentro da própria confirmação, que passa a oferecer só **Entendi**; o **404** fecha a confirmação, avisa e recarrega a lista; outra falha deixa tentar de novo.
- **Conta sem prontuário:** "Sua conta ainda não está ligada a um prontuário. Fale com a recepção." no lugar do conteúdo, nas três telas, sem derrubar a sessão. Falha de conexão mostra **Tentar novamente**, que busca de novo só o que aquela tela usa.

### A agenda (`/appointments`, `/me/appointments` e `/doctors`)

| Rota | Quem | Entrada | Resposta |
|------|------|---------|----------|
| `GET /appointments?data_inicio=&data_fim=[&medico_id=][&status=...]` | médico, recepção | dias `AAAA-MM-DD` no fuso da clínica, de 1 a 31 dias inclusivos (o bastante para um mês inteiro); `status` opcional e repetível | **200** lista de agendamentos (abaixo), por início · **400** período ausente, pela metade ou inválido, ou paginação sem paciente · **403** médico pedindo a agenda de outro · **422** status fora da lista |
| `GET /appointments?paciente_id=[&medico_id=][&status=...][&data_inicio=&data_fim=][&limit=&offset=]` | médico, recepção | o paciente; período opcional (os dois juntos, sem o teto de 31 dias); `limit` de 1 a 100 (padrão 50) e `offset` até 1.000.000 | **200** o histórico do paciente, do mais recente ao mais antigo, em páginas · **400** período pela metade ou fim antes do início · **403** · **422** |
| `GET /appointments/resumo?paciente_id=` | médico, recepção | o paciente (obrigatório) | **200** `{"agendado", "confirmado", "realizado", "faltou", "cancelado"}`, sempre as cinco situações, com zero onde não há · **403** · **422** sem `paciente_id` |
| `POST /appointments` | recepção | `{"medico_id", "paciente_id", "inicio"}` (`inicio` com fuso) | **201** o agendamento, com origem `recepcao` · **404** · **409** · **422** |
| `PATCH /appointments/{id}/status` | recepção | `{"status"}` | **200** o agendamento · **400** · **403** · **404** · **409** |
| `GET /appointments/{id}` | recepção | — | **200** o agendamento · **403** · **404** |
| `PATCH /appointments/{id}/horario` | recepção | `{"inicio"}` (com fuso; nenhum outro campo) | **200** o mesmo agendamento, no horário novo · **400** mesmo horário · **403** · **404** · **409** · **422** |
| `GET /me/appointments?data_inicio=&data_fim=[&status=...]` | paciente | igual ao da equipe, com `status` opcional e repetível (sem lista por paciente nem paginação) | **200** só os do próprio prontuário |
| `POST /me/appointments` | paciente | `{"medico_id", "inicio"}` | **201** com origem `paciente` |
| `PATCH /me/appointments/{id}/status` | paciente | `{"status": "cancelado"}` | **200** · **404** se não for dele |
| `GET /doctors[?specialty=]` | os três perfis | especialidade opcional | **200** `[{"id", "name", "specialty", "specialty_nome"}]`, por nome; código não cadastrado → lista vazia · **422** código fora do formato |
| `GET /doctors/{id}/free-slots?data=` | os três perfis | dia `AAAA-MM-DD` no fuso da clínica | **200** `[{"inicio", "fim"}]`, em ordem, em UTC e em ISO-8601 com fuso · **404** médico inexistente ou inativo · **422** dia ausente ou inválido |

- **Os médicos que aparecem:** só as contas de médico ativas, com id, nome e especialidade e mais nada: um paciente entra por um link de e-mail, e nada dos dados de funcionário (e-mail, CRM, situação da conta) chega a ele. Não há rota de especialidades no agendamento: a tela tira as opções da própria lista, e só aparece especialidade que tem médico ativo. Como todo médico ativo tem especialidade ativa (a gestão de contas recusa o contrário), uma especialidade inativa nunca aparece; o nome vem em `specialty_nome`, do cadastro de especialidades.
- **Os horários livres:** só início e fim, nunca quem ocupa os outros horários (a consulta ao banco lê só o início e o status dos agendamentos do dia, sem o paciente). Um horário agendado ou confirmado some da lista; cancelado, volta. Para o **paciente** o corte é agora + `AGENDA_ANTECEDENCIA_MIN`; para a equipe, o horário que ainda não começou — a mesma regra do agendamento, e todo horário oferecido é aceito por ele. Dia que já passou, além de `AGENDA_DIAS_FUTUROS_MAX` ou sem janela de atendimento devolve **200** com a lista vazia: para a tela é um dia sem horário, não um erro.
- **O agendamento devolvido:** `{"id", "inicio", "fim", "status", "origem", "medico_id", "medico_nome", "medico_especialidade", "medico_especialidade_nome", "paciente_id", "paciente_nome", "consultation_id"}`, com as datas em ISO-8601 com fuso.
- **Filtros:** `status` repete-se para pedir mais de um (`?status=faltou&status=cancelado`); sem ele vêm todos, e um valor fora da lista dá **422**. Sem `paciente_id`, a agenda é a do período, como sempre: período ausente → **400** `"Informe o período (de 1 a 31 dias) ou o paciente."`; só uma das datas → **400** `"Informe o início e o fim do período."`; `limit` ou `offset` → **400** `"A paginação só vale na lista de um paciente."` (a lista do período vem inteira, então a paginação seria ignorada, e é recusada). Com `paciente_id`, vem todo o histórico do paciente (ou o do período, se vierem as duas datas, sem o teto de 31 dias), do mais recente ao mais antigo, em páginas de `limit` (padrão 50, até 100) a partir de `offset`. Paciente inexistente → **200** com a lista vazia, sem revelar se o id existe.
- **Resumo do paciente (contadores):** `GET /appointments/resumo?paciente_id=` conta os agendamentos do paciente por situação, sem paginar o histórico, e **segue o mesmo escopo da agenda**: o médico conta só os agendamentos dele com aquele paciente; a recepção, os de todos os médicos. Cada número é exatamente o tamanho da lista de `GET /appointments?paciente_id=&status=<situação>` para a mesma pessoa, porque a contagem e a lista usam os mesmos critérios no repositório e o mesmo escopo de médico no service. Paciente inexistente, ou sem agendamento com o médico logado → **200** com tudo zero, sem revelar se a ficha existe. Paciente e administrador → **403**. A rota é declarada antes de qualquer `/appointments/{id}`, e um teste quebra se a ordem mudar (`resumo` seria lido como id).
- **Na tela ("Consultas na agenda"):** o perfil do paciente, que é só do médico, mostra logo abaixo do cabeçalho de ações os cinco contadores, nesta ordem: **Realizadas**, **Faltantes**, **Agendadas**, **Confirmadas** (check-in feito) e **Canceladas**. A recepção, que não tem o perfil, vê os mesmos contadores na edição do cadastro (`/patients/edit/:id`), abaixo do cabeçalho, depois que a ficha chega (ficha inexistente e cadastro novo não pedem nada). O administrador nunca os vê e nunca pede o resumo, nem na edição do cadastro. Cada número, inclusive o zero, é um link para `/agenda?paciente=<id>&status=<situação>`: a agenda abre na lista do paciente já filtrada por aquela situação, com o mesmo total do contador. Enquanto carrega, a faixa diz "Carregando os números..."; na falha, avisa e oferece **Tentar novamente**. No computador, os cinco ficam lado a lado; em área estreita (celular, ou 768 px com o menu aberto), em duas colunas, cada um com o ícone e a cor da situação.
- **Escopo:** a recepção vê a agenda da clínica inteira e filtra por médico e por paciente, combinados; o médico vê só a própria — sem `medico_id`, a dele; com o id de outro, **403** `{"detail": "Você só pode ver a própria agenda."}` (nunca trocado em silêncio pelo dele); o filtro por paciente também passa por essa regra, então o médico vê o histórico do paciente só com ele mesmo; o paciente, só pelo `/me`, só os do próprio prontuário.
- **Agendar:** o `fim` sai da duração da consulta do médico, a origem sai da rota e quem criou sai da sessão. O início tem de ser um horário da grade do médico (as janelas de atendimento), ainda não começado e até `AGENDA_DIAS_FUTUROS_MAX` dias à frente; para o **paciente**, também com a antecedência de `AGENDA_ANTECEDENCIA_MIN` minutos (a recepção encaixa quem está no balcão em qualquer horário que ainda não começou). Médico inexistente ou inativo e paciente inexistente → **404**. As três recusas de horário são **409**, cada uma com a sua mensagem — a tela mostra o `detail` e recarrega os horários:
  - `"Esse horário acabou de ser ocupado."` — outro agendamento ativo do mesmo médico no mesmo início, inclusive quando dois pedidos chegam ao mesmo tempo (o banco decide pelo índice único parcial);
  - `"Esse horário não está mais disponível."` — fora da grade, já começado, sem a antecedência ou além do prazo;
  - `"O paciente já tem um agendamento nesse horário."` — o mesmo paciente já tem um agendamento ativo nesse início, com outro médico.
- **Mudar o status:** pela tabela de transições (ver `docs/05`). Transição que não existe → **409** `"Essa mudança de status não é permitida."`; existe, mas não é do perfil → **403**; falta antes do fim do horário → **400**; o paciente cancelando o que já começou → **409**. `realizado` pela rota → **409** `"O atendimento é registrado pela gravação da consulta."`: ele só nasce quando o médico grava a consulta do agendamento. Cancelar grava quando e quem cancelou.
- **Reagendar (`PATCH /appointments/{id}/horario`):** troca só a data e a hora do **mesmo** agendamento, sem criar outro nem gerar um cancelado; paciente, médico, origem e quem criou ficam iguais. Trocar o médico ou o paciente continua sendo cancelar e agendar de novo: o corpo aceita só `inicio`, e `medico_id` ou `paciente_id` dão **422** (recusados, nunca ignorados em silêncio). Só a recepção reagenda, como só ela agenda; médico, paciente e administrador recebem **403**, e o agendamento inexistente **404**.
  - Só agendado ou confirmado: os outros status → **409** `"Só um agendamento agendado ou confirmado pode ser reagendado."`. Depois do fim do horário → **409** `"O agendamento já terminou e não pode mais ser reagendado."` (o caso é falta e agendamento novo, para a falta ficar registrada); antes do fim, mesmo já começado, pode.
  - O mesmo horário de agora → **400** `"Escolha um horário diferente do atual."`, sem gravar nada. Médico inativado depois do agendamento → **409** `"Esse médico não está mais atendendo; cancele e agende com outro."`.
  - O horário novo passa pelas mesmas regras e pelos mesmos três **409** do agendar (grade, prazo, horário ocupado, paciente já agendado), pelo mesmo código, com a recepção encaixando sem antecedência; dois reagendamentos ou um reagendamento e um agendamento disputando o mesmo horário são decididos pelo índice único parcial (**409** `"Esse horário acabou de ser ocupado."`).
  - O `fim` sai de novo da duração **atual** da consulta do médico, e o confirmado volta a **agendado**, porque a presença confirmada era do horário antigo. O horário antigo fica livre na hora.
- **Ler um agendamento (`GET /appointments/{id}`):** só a recepção, para a tela de reagendar abrir pelo endereço (inclusive ao recarregar a página). O médico continua lendo os dele pela agenda (`GET /appointments`), e o paciente pelo `/me`.
- **Atender:** o `POST /consultations/` aceita o `appointment_id` opcional (ver Passo 4). A consulta, o vínculo e o `realizado` entram juntos, numa transação só. O status `realizado` não precisa de nenhum clique a mais.
- **O id na URL do portal:** é a única rota de ação do `/me` com id. O id é conferido contra o prontuário da sessão antes de qualquer outra coisa: o agendamento de outro paciente responde **404**, igual ao inexistente. As rotas de leitura do portal continuam sem id.
- **Nada é apagado:** não existe `DELETE` de agendamento; cancelar e marcar falta são mudanças de status.

### O receituário: itens da receita e pedidos de exame (`/prescriptions` e `/exam-requests`)

O médico registra a receita com os medicamentos em lista e pede vários exames de uma vez, com a indicação clínica. Só o médico usa estas rotas; o paciente lê os pedidos dele pelo portal.

**Itens da receita** (aditivo: a receita antiga, só com texto, continua valendo):

| Rota | Entrada | Resposta |
|------|---------|----------|
| `POST /prescriptions/` | `{"paciente_id", "titulo", "conteudo"?, "itens"?: [{"medicamento", "posologia"}], "consultation_ids"?}` | **201** com `itens: [{"id", "medicamento", "posologia"}]`, `conteudo` (as observações, ou `null`) e o `medico_nome` e o `medico_crm` de quem a criou, para a impressão · **422** |
| `PUT /prescriptions/{id}` | qualquer um de `titulo`, `conteudo`, `itens`, `consultation_ids` | **200** · **400** · **404** · **422** |

- **Toda resposta de receita traz `medico_nome` e `medico_crm`** (de quem a criou, também quando outro médico a lê), como o pedido de exame: é o que a folha impressa precisa.
- **Ao menos um item ou observações:** medicamento de 1 a 200 caracteres e posologia de 1 a 500, aparados; até 30 itens. Sem item e sem observação, **422** na criação; uma edição que deixaria a receita vazia, **400** `{"detail": "A receita precisa de ao menos um medicamento ou de observações."}`.
- **`itens` no `PUT` substitui a lista inteira**, na ordem enviada; ausente, não mexe.

**Pedidos de exame:**

| Rota | Entrada | Resposta |
|------|---------|----------|
| `POST /exam-requests` | `{"paciente_id", "consultation_id"?, "indicacao_clinica"?, "exames": [{"descricao"}]}` | **201** `{"id", "paciente_id", "medico_id", "medico_nome", "medico_crm", "consultation_id", "data", "indicacao_clinica", "exames": [{"id", "descricao"}]}` · **400** · **404** · **422** |
| `GET /exam-requests/{id}` | — | **200** no mesmo formato · **404** |
| `PUT /exam-requests/{id}` | qualquer um de `consultation_id`, `indicacao_clinica`, `exames: [{"id"?, "descricao"}]` | **200** · **400** · **404** · **422** |
| `DELETE /exam-requests/{id}` | — | **204** · **404** · **409** com resultado de exame ligado |
| `GET /patients/{id}/exam-requests` | — | **200** a lista, do mais recente ao mais antigo, de todos os médicos · **404** |

- **Um a vinte exames:** a descrição tem de 1 a 200 caracteres, aparada; a indicação clínica é opcional, até 1000 caracteres, e vazia vira `null`. Fora disso, **422**.
- **Médico e CRM na resposta:** o pedido traz o nome e o CRM de quem pediu e a data, o que a impressão precisa.
- **A consulta é opcional, mas do mesmo paciente:** consulta inexistente ou de outro paciente, **400** (`"A consulta informada não existe."`, `"A consulta informada é de outro paciente."`). `consultation_id: null` no `PUT` desliga. Excluir a consulta mantém o pedido, sem a ligação.
- **O `id` do exame é estável no `PUT`:** exame enviado com o `id` é o mesmo registro, com a descrição e a posição atualizadas; sem `id`, é exame novo; o que não vem, sai. `id` de outro pedido, inexistente ou repetido, **400**, e nada muda. `exames` ausente não mexe; lista vazia, **422**. A diferença para a receita é de propósito: o resultado do exame se pendura nesse `id`, e o exame com resultado não sai do pedido (**409** `"Um exame com resultado anexado não pode sair do pedido."`).
- **Só o dono altera:** outro médico lê o pedido, mas o `PUT` e o `DELETE` dele recebem **404** `{"detail": "Pedido de exame não encontrado"}`, a mesma resposta de um id que não existe. A recepção recebe **403** em todas as rotas, e o paciente também, fora do portal.

### O resultado de exame em PDF (`/patients/{id}/exam-results`, `/exam-results` e `/me/exam-results`)

Feito o exame, o resultado volta ao prontuário em PDF: o médico anexa, ou o paciente envia pelo portal. Qualquer médico o lê, na hora; o texto do PDF, quando há, entra na busca do médico.

| Rota | Quem | Entrada | Resposta |
|------|------|---------|----------|
| `POST /patients/{id}/exam-results` | médico | multipart: `file` (PDF), `titulo`?, `exam_request_item_id`? | **201** `{"id", "paciente_id", "exam_request_item_id", "exame_descricao", "titulo", "nome_original", "tamanho_bytes", "enviado_pelo_paciente", "enviado_por_nome", "enviado_por_mim", "data", "tem_texto"}` · **400** · **404** · **413** · **422** |
| `GET /patients/{id}/exam-results` | médico | — | **200** a lista, do mais recente ao mais antigo, de quem quer que tenha enviado · **404** |
| `GET /exam-results/{id}` | médico | — | **200** no mesmo formato · **404** |
| `GET /exam-results/{id}/arquivo` | médico | — | **200** o PDF · **404** |
| `DELETE /exam-results/{id}` | médico que enviou | — | **204** · **404** |
| `GET /exam-results/busca` | médico | `termo`, `paciente_id`?, `limit`?, `offset`? | **200** `{"total", "resultados": [{"exam_result_id", "paciente_id", "paciente_nome", "data", "titulo", "exame_descricao", "enviado_pelo_paciente", "trecho"}]}` · **422** |
| `GET /me/exam-results` | paciente | — | **200** os do próprio prontuário, sem `paciente_id`, `enviado_por_nome` e `enviado_por_mim` |
| `POST /me/exam-results` | paciente | multipart, como o do médico | **201** no formato do portal · **400** · **413** · **422** |
| `GET /me/exam-results/{id}/arquivo` | paciente | — | **200** o PDF · **404** |
| `DELETE /me/exam-results/{id}` | paciente | — | **204** · **404** (de outro paciente ou inexistente) · **409** (anexado pela clínica ou ligado a exame) |

- **PDF conferido pelos bytes, antes de tocar o disco:** primeiro o tamanho (acima de `MAX_UPLOAD_DOCUMENTO_BYTES`, 10 MB por padrão, **413**), depois a assinatura `%PDF-` (senão **400** `"O arquivo não é um PDF."`) e por fim a leitura do arquivo (ilegível, **400** `"O arquivo não é um PDF válido."`). O nome e o tipo declarados não contam. Só então o arquivo é gravado, com nome sorteado, em `UPLOAD_DIR_DOCUMENTOS`; se a gravação no banco falhar, o arquivo é apagado. Recusa nenhuma deixa arquivo no disco.
- **O texto do PDF:** extraído na hora do envio (até 50 páginas e 100.000 caracteres) e guardado para a busca; ele nunca sai em resposta nenhuma. `tem_texto: false` é o PDF só com imagem (exame escaneado): ele fica no prontuário e baixa normalmente, mas não aparece na busca.
- **Ligado a um exame do pedido, se quiser:** `exam_request_item_id` aponta um exame de um pedido do **mesmo** paciente; inexistente ou de outro paciente, **400** (`"O exame informado não existe."`, `"O exame informado é de outro paciente."` — para o paciente, as duas situações dão a primeira mensagem, para ele não descobrir exame de outro prontuário). Um exame pode ter vários resultados. Com resultado ligado, o exame não sai do pedido no `PUT` e o pedido não é excluído (**409**).
- **Enviado pelo paciente:** aparece na hora para todos os médicos, com `enviado_pelo_paciente: true` (o selo da tela). Nenhum médico o exclui. O paciente exclui pelo portal (`DELETE /me/exam-results/{id}`, **204**) só o que **ele** enviou **sem** ligar a um exame — o PDF avulso mandado por engano: o registro e o arquivo somem, também da ficha que o médico vê. O anexado pela clínica responde **409** "Este resultado foi anexado pela clínica e fica no prontuário."; o ligado a um exame do pedido, **409** "Este resultado está ligado a um exame do pedido e não pode ser excluído."; o de outro paciente, o mesmo **404** do inexistente.
- **Quem exclui:** só o médico que enviou; outro médico recebe **404** `{"detail": "Resultado de exame não encontrado"}`, a mesma resposta de um id que não existe. `enviado_por_mim` (só na resposta da equipe) diz à tela quando mostrar o botão. A exclusão apaga a linha e o arquivo.
- **Download só com sessão:** o PDF não tem endereço público; sai só por estas rotas, com `Content-Disposition: attachment; filename="resultado-exame-{id}.pdf"`, `Cache-Control: no-store` e `X-Content-Type-Options: nosniff`. O paciente baixa só os do próprio prontuário: o id de outro dá **404**, igual ao inexistente; a conta sem ficha recebe **403** nas três rotas do portal.
- **A busca:** os mesmos limites e a mesma consulta de `GET /consultations/busca` (a última palavra vale como começo, o nome do paciente casa junto, o trecho vem com `[[ ]]`), no título e no texto dos resultados dos pacientes que o médico **atende** — com consulta ou pedido dele —, por relevância. A recepção e o paciente recebem **403**.

### O laudo de outra clínica (`POST /patients/{id}/consultations/import`)

O médico envia o **PDF** de um laudo emitido fora da clínica, e ele entra no mesmo histórico do paciente, no lugar cronológico do documento. O envio é `multipart/form-data`, no mesmo padrão do resultado de exame; o texto do laudo sai do próprio PDF.

| Campo | Regra (depois de tirar os espaços das bordas) |
|-------|-----------------------------------------------|
| `file` | obrigatório; o PDF, conferido pelos bytes antes de tocar o disco: acima de 10 MB (`MAX_UPLOAD_DOCUMENTO_BYTES`) → **413** "O PDF passa do limite de 10 MB e não foi gravado."; sem a assinatura `%PDF-` → **400** "O arquivo não é um PDF."; ilegível → **400** "O arquivo não é um PDF válido." |
| `titulo` · `clinica_origem` | obrigatórios, de 2 a 120 caracteres |
| `medico_externo` | opcional, até 120 caracteres; em branco vira nulo |
| `data_documento` | obrigatória, `AAAA-MM-DD`, nunca depois de hoje no dia local |

- **O texto do PDF é o laudo:** a camada de texto do PDF (pypdf, até 50 páginas) vira o `laudo`, cortado em 100.000 caracteres — o mesmo teto da edição e do índice da busca, então um PDF grande de texto nunca dá erro. Ele entra na busca por palavra-chave como qualquer laudo. PDF sem texto (escaneado) entra com `laudo` nulo: aparece no histórico e é achado pela busca pelo título, pela clínica e pelo nome do paciente, mas não pelo conteúdo.
- **O arquivo:** gravado com nome sorteado em `UPLOAD_DIR_DOCUMENTOS` e apagado se o banco falhar; o nome no disco nunca sai na resposta. O formulário com campo fora da regra, o 400 e o 413 não deixam arquivo na pasta.
- **Resposta:** **201** com o `ConsultationResponse`, que traz `origem`, `titulo`, `clinica_origem`, `medico_externo`, `data_documento`, `tem_arquivo` e `nome_original` (o nome do arquivo enviado, sem pasta, até 200 caracteres; vazio vira `laudo.pdf`) em todas as rotas de consulta. Campo fora da regra ou sem o PDF: **422**, sem repetir o valor enviado. Paciente inexistente: **404**. O corpo em JSON da versão anterior, com o texto colado, não é mais aceito (**422**).
- **Baixar o PDF (`GET /consultations/{id}/arquivo`):** só com sessão de médico, pela mesma regra de leitura do laudo (qualquer médico da clínica); recepção, paciente e administrador recebem **403**, e o laudo importado continua fora do portal. Sai como download, com `Content-Disposition: attachment; filename="laudo-importado-{id}.pdf"`, `Cache-Control: no-store` e `X-Content-Type-Options: nosniff`. O laudo sem arquivo (importado como texto, ou consulta da clínica) e o arquivo que sumiu do disco dão **404** "Arquivo não encontrado", conferido depois da política. Excluir o laudo importado apaga também o PDF, depois do commit.
- **Os importados como texto continuam valendo:** os laudos importados antes do PDF ficam com o texto colado, `tem_arquivo: false`, legíveis e na busca, sem nenhuma migração de dados.
- **Como nasce:** `origem = importado`, `status = finalizada`, sem áudio e sem transcrição, com o médico da sessão como dono. Qualquer outro campo enviado no formulário é ignorado. A coluna `data` recebe a data do documento ao meio-dia local, e é ela que ordena o histórico.
- **Somente leitura:** o texto é o do documento de origem. `PUT /consultations/{id}` com `laudo`, mesmo nulo, devolve **409** e não aplica nada; só `prescription_ids` continua aceito, e vincular receita não libera o laudo. `POST /consultations/{id}/audio` devolve **409** antes de gravar, e o processamento da IA não o altera. O dono pode excluí-lo (**204**), e outro médico lê, mas recebe **404** ao tentar alterar, como em qualquer consulta.
- **Fora do portal:** `liberado_em` fica nulo para sempre, então o paciente não vê o laudo importado, que nunca passou pela revisão de um médico daqui.
- **Na lista de pacientes:** `consultation_count` e `last_consultation_date` falam de consultas na clínica e não contam o importado. Mesmo assim, ele é histórico clínico: a ficha que só tem laudo importado continua sem poder ser excluída (**409**).

### Meu perfil da equipe (`/perfil`)

O médico e a recepção leem e alteram os dados da **própria conta**, sem id na URL (`routers/perfil.py` → `PerfilService` → `UserRepository`). O router tem a barreira da equipe no próprio `APIRouter`, e o service confere de novo pela política `assert_pode_editar_o_proprio_perfil`: o paciente (que tem o `/me`) e o administrador recebem **403**.

| Rota | Corpo | Respostas |
| --- | --- | --- |
| `GET /perfil` | — | **200** `{"id", "name", "email", "phone", "role", "specialty", "specialty_nome", "crm"}` (nunca o hash, a versão do token nem os contadores de login) · **401** · **403** |
| `PUT /perfil` | `{"name", "email", "phone"?, "senha_atual"?}` | **200** o perfil gravado · **400** e-mail trocado sem a senha atual · **409** senha atual errada, ou e-mail de outra conta · **422** · **429** conta travada · **401** · **403** |

- **O que muda:** nome (2 a 100 caracteres), e-mail e telefone (até 20; vazio apaga). **CRM, especialidade e papel são do administrador:** mandados aqui, dão **422** e nada muda (o corpo não aceita campo fora da lista).
- **Trocar o e-mail pede a senha atual** no mesmo `PUT`, só quando o e-mail muda (o mesmo e-mail em outra caixa não é troca). O e-mail é o login e o destino do link de redefinição: com uma sessão roubada, trocá-lo entregaria a conta. Sem a senha → **400** "Para trocar o e-mail, informe a senha atual."; senha errada → **409** "A senha atual não confere.", a mesma conferência da troca de senha, que conta no bloqueio do login, e nada é gravado. A senha é conferida **antes** do e-mail em uso, para a sessão não descobrir quais e-mails têm conta; e-mail de outra conta (sem diferenciar maiúsculas) → **409** "Este e-mail já pertence a outra conta.".
- **Trocar o e-mail não derruba a sessão:** o token identifica a conta pelo id, e o próximo login já é pelo e-mail novo. O nome novo aparece no `GET /auth/me` seguinte.
- **A troca de senha continua pela rota existente** (`POST /auth/senha`, no Passo 0), agora com tela: o cartão **Trocar senha** do Meu perfil (abaixo).
- **Na tela** (`pages/meu-perfil`, item **Meu perfil** no fim do menu do médico e da recepção): o formulário já abre preenchido. O campo **Senha atual** só aparece quando o e-mail digitado é outro (espaços e maiúsculas não contam), e só então `senha_atual` vai no corpo; voltar ao e-mail atual esconde o campo e apaga o que foi digitado. Os erros ficam junto do campo: a senha errada e o **400** no campo Senha atual, o e-mail de outra conta no campo E-mail; o **422**, o **429** (conta travada, com o tempo de espera) e a falta de conexão num aviso geral. O botão fica em **Salvando...** enquanto o pedido não volta, sem segundo envio. Depois de salvar, o aviso "Seus dados foram atualizados." e uma releitura de `/auth/me`, que põe o nome novo no menu. O médico vê CRM e especialidade só leitura, com a nota de que são alterados pelo administrador; a recepção não vê esses campos.
- **Trocar senha (tela):** um segundo cartão na mesma página, com formulário próprio: Senha atual, Nova senha (de 8 caracteres a 72 bytes, a regra do servidor) e Confirmar nova senha. Nada sai com a nova curta, longa demais em bytes ou com a confirmação diferente, e o erro aparece junto do campo. O `AuthService.trocarSenha` manda `{"senha_atual", "nova_senha"}` e guarda o token novo da resposta como a sessão desta aba; as outras sessões da conta caem, porque a troca sobe a versão do token. Senha atual errada (**409**) aparece no campo Senha atual e a sessão não muda; **422**, **429** e a falta de conexão vão num aviso dentro do cartão. O botão fica em **Trocando...** sem segundo envio, e o sucesso limpa os três campos e avisa "Senha alterada. As outras sessões desta conta foram encerradas.". Os campos novos usam `autocomplete="new-password"`, para o navegador não preencher a senha salva. Os dois cartões são independentes: salvar os dados não confere nem limpa a senha, e o contrário também vale.

### Quais telas cada perfil abre (frontend)

As telas seguem a mesma regra da API, com um guard em cada rota (`app.routes.ts`). Quem não está logado vai para `/login`, guardando a tela pedida.

| Tela | Médico | Recepcionista | Paciente | Administrador |
|------|:------:|:-------------:|:--------:|:-------------:|
| `/` (início) | vai para `/agenda` | vai para `/agenda` | vai para `/portal` | vai para `/admin` |
| Painel do administrador (`/admin`) | sem acesso | sem acesso | sem acesso | ✅ |
| Usuários (`/admin/usuarios`) | sem acesso | sem acesso | sem acesso | ✅ |
| Nova conta e edição de conta (`/admin/usuarios/novo`, `/admin/usuarios/:id/editar`) | sem acesso | sem acesso | sem acesso | ✅ |
| Especialidades (`/admin/especialidades`) | sem acesso | sem acesso | sem acesso | ✅ |
| Agenda (`/agenda`) — a mesma tela, três leituras | ✅ a própria | ✅ de todos os médicos | ✅ a própria | sem acesso |
| Agendar (`/agendar`) | sem acesso | ✅ para um paciente | ✅ para si | sem acesso |
| Reagendar (`/agenda/:id/reagendar`) | sem acesso | ✅ | sem acesso | sem acesso |
| Buscar laudos e exames (`/buscar-laudos`) | ✅ os próprios | sem acesso | sem acesso | sem acesso |
| Meu perfil (`/perfil`) | ✅ a própria conta | ✅ a própria conta | sem acesso (tem Meus dados) | sem acesso |
| Lista, cadastro e edição de paciente (`/patients`, `/patients/new`, `/patients/edit/:id`) | ✅ | ✅ | sem acesso | ✅ só o cadastro (sem colunas de consultas, sem "Gerar acesso", com **Excluir ficha**) |
| Perfil do paciente (`/patients/:id`, com histórico clínico, receituário e exames) | ✅ | vai para a **edição do cadastro** (`/patients/edit/:id`) | sem acesso | vai para a **edição do cadastro** (`/patients/edit/:id`) |
| Consulta (iniciar, gravar, processar, importar laudo, laudo) e receita | ✅ | sem acesso | sem acesso | sem acesso |
| Portal do paciente (`/portal`)¹ | sem acesso | sem acesso | ✅ | sem acesso |
| Meus exames do paciente (`/portal/exames`)¹ | sem acesso | sem acesso | ✅ | sem acesso |
| Meus dados do paciente (`/portal/meus-dados`)¹ | sem acesso | sem acesso | ✅ | sem acesso |
| Primeiro acesso do paciente (`/acesso/:token`), aberto **sem sessão** | vai para `/agenda` | vai para `/agenda` | vai para `/portal` | vai para `/admin` |
| Redefinir a senha (`/redefinir-senha/:token`), aberto **sem sessão** | vai para `/agenda` | vai para `/agenda` | vai para `/portal` | vai para `/admin` |

- **"Sem acesso"** é a tela `/sem-acesso`: "Seu perfil não tem acesso a esta área", com "Voltar ao início" — em vez de uma tela em branco ou de dados de outro perfil.
- **A recepcionista** clica num paciente da lista e cai direto no formulário de cadastro: ela edita os dados do paciente, mas não vê laudos nem receitas.
- **O administrador** também cai no formulário de cadastro ao abrir um paciente. Na lista, o subtítulo fala só do cadastro e as colunas **Consultas** e **Última Consulta** somem. No formulário, a situação do acesso ao portal aparece em texto (**Acesso ativo** ou **Sem acesso ao portal**), sem o "Gerar acesso" — o link do paciente continua com a recepção e o médico —, e **Excluir ficha** pede confirmação e chama `DELETE /patients/{id}`: **204** volta para a lista; **409** (ficha com histórico) mostra o motivo no próprio modal e tira o botão de excluir. A recepção continua sem excluir ficha.
- **Endereço que não existe** cai na página 404, com "Voltar ao início".
- **O administrador** entra no **Painel** (`/admin`), gerencia as contas em **Usuários** (`/admin/usuarios`), mantém a lista de **Especialidades** (`/admin/especialidades`) e, em qualquer tela clínica (agenda, agendar, busca, perfil, consulta, laudo, receita, pedido e portal), cai em "sem acesso"; "Voltar ao início" o leva de volta ao painel. A API recusa o mesmo com 403, como rede de segurança. A sessão dele sobrevive ao recarregar a página, como a dos outros perfis.
- **Falha fechada:** toda rota de tela lista os perfis que entram, um a um (`papelGuard`); a agenda também (médico, recepção e paciente), então um perfil novo começa sem acesso a ela. Um teste percorre a tabela de rotas inteira como administrador e exige que ele só fique nas telas permitidas a ele: uma rota nova sem a lista de perfis derruba o teste.
- ¹ O Início do portal mostra os laudos liberados; Meus exames, os pedidos de exame e o envio do PDF do resultado; e Meus dados, o cadastro do paciente (ver "As telas do portal", acima). Os agendamentos dele ficam na agenda (`/agenda`, "Meus agendamentos" no menu).

**O menu lateral também muda com o perfil** (`components/sidebar`), e só aparece com sessão — a tela de login não tem menu:

| Médico | Recepcionista | Paciente | Administrador |
|--------|---------------|----------|---------------|
| **Agenda** · **Pacientes** · **Buscar laudos e exames** | **Agenda geral** · **Pacientes** · **Novo paciente** | **Início** · **Meus agendamentos** · **Meus exames** · **Meus dados** | **Painel** · **Usuários** · **Especialidades** · **Pacientes** (só o cadastro; nenhuma entrada clínica) |

- Fica aceso o item da tela aberta; dentro do perfil e das consultas de um paciente, "Pacientes" continua aceso.
- O rodapé mostra o nome e o perfil de quem entrou e o botão **Sair**, que chama o `POST /auth/logout` e, mesmo se ele falhar (sessão já vencida ou servidor fora do ar) ou não responder em 5 segundos, limpa a sessão da aba e vai para `/login` — o botão nunca fica preso em "saindo".
- Trocar de conta troca o menu na hora, sem recarregar a página: o menu é calculado a partir da sessão.
- **No celular** (tela com menos de 768 px), o menu sai da lateral e vira uma **gaveta**: o topo da tela ganha uma barra com o botão de menu (☰) e a marca, e o conteúdo usa a largura inteira. O botão abre a gaveta por cima da tela, com o menu completo e o fundo escurecido; ela fecha ao escolher um item (inclusive o da tela aberta), ao tocar no fundo escurecido, ao trocar de tela e com Esc. No computador o menu segue lateral e recolhível pela seta, e a escolha de recolher fica guardada só ali — no celular a gaveta abre sempre inteira.
- Ao imprimir o laudo ou a receita, a barra do topo, a gaveta e o fundo escurecido não saem na folha — só o documento.

### O receituário (frontend)

A tela `pages/prescription-form` serve a três endereços, todos só do médico:

| Endereço | O que mostra |
|---|---|
| `/patients/:id/prescriptions/new` (**Nova Receita** no cabeçalho do perfil, **Novo pedido** na aba Exames) | **Medicamentos** e **Pedido de exame** lado a lado (empilhados em tela estreita) |
| `/patients/:id/prescriptions/:prescriptionId/edit` (a receita no **Receituário** do perfil ou no laudo) | só **Medicamentos**, em leitura |
| `/patients/:id/exam-requests/:requestId/edit` (**Ver e imprimir** na aba Exames) | só **Pedido de exame**, em leitura |

- **Medicamentos:** cada linha tem medicamento e posologia (até 30 linhas, **+ Adicionar medicamento** e **Remover**), mais as **observações** opcionais. A receita antiga, só com texto, abre com o texto nas observações. O título é opcional: vazio, vira o primeiro medicamento; só com observações, "Receita" e a data. Linha com só um dos dois campos não é salva calada: a tela avisa qual linha completar.
- **Pedido de exame:** de 1 a 20 exames, um por linha, mais a **indicação clínica** opcional. Na edição, o exame que já existia mantém o `id` (o resultado anexado continua ligado a ele).
- **Laudos vinculados:** a receita fica ligada a todos os marcados; o pedido, só quando houver **exatamente um** marcado.
- **Salvar no novo** cria o que tiver conteúdo: a receita, o pedido ou os dois, nessa ordem; nada preenchido, a tela avisa. Se a receita salva e o pedido falha, o aviso diz isso e oferece **Tentar de novo**, que manda só o pedido (salvar de novo edita a receita já criada, em vez de criar outra). Salvo, a tela passa à leitura do que foi salvo e aparece **Imprimir**.
- **Receita e pedido salvos abrem em leitura**, como o laudo: o texto no lugar dos campos — o título e os medicamentos numerados com a posologia, as observações; os exames numerados e a indicação clínica — e só os laudos vinculados (ou "Nenhum laudo vinculado."). No topo, **Imprimir** e, só para o médico que fez o documento, **Editar** (a tela compara o `medico_id` da resposta com a sessão, a mesma regra do servidor, que recusa o `PUT` de outro médico com 404); o pedido mostra também **Excluir pedido**. O documento de outro médico abre só com **Imprimir** e o aviso "Só o médico que fez este documento pode alterá-lo".
- **Editar** abre os campos e troca o topo por **Cancelar** e **Salvar**; **Imprimir** some durante a edição, para o papel nunca sair com texto não salvo. **Cancelar** descarta o que foi digitado e volta ao documento salvo, sem chamar o servidor. **Salvar** fica na tela: volta à leitura com o que o servidor devolveu e o aviso "Receita atualizada." ou "Pedido de exame atualizado.", que some sozinho em 4 segundos ou ao clicar **Editar** ou **Excluir pedido**. O 409 do servidor (exame com resultado retirado do pedido) aparece no aviso e a edição continua aberta. **Excluir pedido** pede confirmação; pedido com resultado responde 409, e o motivo aparece no modal.
- **Impressão:** só a folha sai no papel — o cabeçalho com o médico e o CRM (da resposta do servidor), o paciente e a data; os itens numerados; as observações ou a indicação; e a linha de assinatura. Com receita e pedido, cada um sai numa folha (`break-before: page`).
- **Sessão vencida ao salvar:** o mesmo login na própria tela da receita antiga, sem perder o que foi digitado.

### O painel do administrador (frontend)

A tela `pages/admin-painel` (`/admin`, só do administrador) pede `GET /admin/painel` e mostra só números, nunca conteúdo clínico:

- **Contas:** um cartão por perfil (Médicos, Recepção, Pacientes, Administradores) com as contas ativas em destaque e, abaixo, as inativas e as sem senha.
- **Pacientes e exames:** as fichas de paciente (com quantas têm acesso ao portal) e os resultados de exame guardados.
- **Agendamentos de hoje** e **Consultas por situação:** a contagem por status, com o total.

Enquanto carrega, mostra o carregador; se o pedido falha, "Não foi possível carregar o painel." com **Tentar novamente**. Os cartões se reorganizam pela largura da área (container query): dois por linha no celular e na tela de 768 px com o menu aberto.

### A gestão de usuários (`/admin/usuarios`, frontend)

A tela `pages/admin-usuarios` (só do administrador) lista as contas por `GET /admin/users`:

- **Filtros na URL:** abas **Médicos**, **Recepção**, **Pacientes**, **Administradores** e **Todos** (`?role=`) e o seletor **Situação** — Ativos, Inativos ou Todos (`?ativo=true|false`). Sem parâmetro, nada é filtrado; um valor desconhecido vale como "todos". Trocar a aba ou a situação muda a URL e lista de novo, e as setas, Home e End andam entre as abas.
- **Cada linha:** nome, e-mail, papel, o registro do médico (especialidade, CRM e minutos por consulta) e a situação em texto e ícone — **Ativo** ou **Inativo**, e **Sem senha** quando a conta ainda não criou a senha. No computador é uma tabela; abaixo de 1000 px de área (container query: celular, 768 px com o menu aberto) cada conta vira um cartão.
- **Ações conforme o papel da conta** (o mesmo contrato do servidor):

| Conta | Ações |
|-------|-------|
| Médico ou recepção | **Editar** · **Inativar** ou **Ativar** · **Gerar link de senha** (só ativa e sem senha) · **Excluir** |
| Paciente | **Inativar** ou **Ativar** (o acesso dele nasce na ficha, pelo "Gerar acesso") |
| Administrador | nenhuma: "Conta de administrador" |

- **Inativar e ativar** trocam a linha pela resposta do servidor, sem recarregar a lista, e o foco fica no botão. Reativar uma conta sem senha volta a oferecer o **Gerar link de senha** e avisa que falta a senha: inativar invalida os links pendentes, então é preciso um link novo. Recusa do servidor (409, 400) aparece num alerta acima da lista.
- **Gerar link de senha** abre um modal que pede `POST /admin/users/{id}/link-de-senha`: o e-mail mascarado, a validade (30 minutos) e o resultado do envio; o link com **Copiar** só aparece se o servidor o devolver (modo de demonstração). O 409 (conta com senha, inativa ou acima de 3 links na hora) e o 400 aparecem no próprio modal.
- **Nova conta** fica na linha de ação abaixo do título (`.mv-acao-pagina`), acima dos filtros, e leva à criação (abaixo).
- **Excluir, com dupla confirmação:** o primeiro passo explica que só se exclui conta sem nenhum registro e oferece **Inativar em vez disso**; o segundo pede o e-mail da conta, e o **Excluir** fica desabilitado até o digitado conferir (sem diferenciar maiúsculas e sem os espaços das pontas, a mesma conferência do servidor). O texto digitado vai como `confirmacao` no `DELETE /admin/users/{id}`. **204** tira a linha e leva o foco ao aviso "Conta de … excluída."; **400** aparece no modal; **409** (conta com registros) mostra o motivo e troca o **Excluir** por **Inativar a conta**. Fechar um modal devolve o foco ao botão que o abriu.

### Criar e editar conta (`/admin/usuarios/novo` e `/admin/usuarios/:id/editar`, frontend)

A tela `pages/admin-conta` serve aos dois endereços, só do administrador:

- **Campos:** nome (2 a 100 caracteres) e e-mail; o **papel** só se escolhe ao criar — **Médico(a)** ou **Recepção** — e depois aparece em texto, porque não muda. Para o médico entram **especialidade**, **CRM** no formato `123456-SP` (de 4 a 7 números, hífen e a UF, conferido antes de enviar) e **duração da consulta**, de 10 a 240 minutos (padrão 30). A conta de recepção não leva nenhum desses três: os campos saem da tela e do pedido.
- **Criar** (`POST /admin/users`): a conta nasce **sem senha**, e a tela abre a edição dela com o aviso "Conta criada sem senha" e o **Gerar link de senha** (o mesmo modal da lista).
- **Editar** (`GET` e `PUT /admin/users/{id}`): manda nome e e-mail e, para o médico, especialidade, CRM e duração; o papel nunca vai no corpo. Salvo, mostra "Alterações salvas." na própria tela. O quadro **Acesso** mostra a situação (Ativo ou Inativo, Senha criada ou Sem senha) e oferece o link só para a conta ativa e sem senha; a inativa pede para ser ativada antes. Conta de paciente ou de administrador não abre formulário: a do paciente se edita pela ficha, e a de administrador não é alterada por aqui.
- **Erros:** o **400** e o **409** mostram o texto do servidor (e-mail ou CRM de outra conta, médico sem CRM); o **422** diz qual campo o servidor recusou (o nome, o e-mail, o CRM ou a duração), sem repetir o valor.

### As especialidades (`/admin/especialidades`, frontend)

A tela `pages/admin-especialidades` (só do administrador, item **Especialidades** do menu, entre Usuários e Pacientes) usa as rotas `/admin/especialidades` pelo `admin.service.ts`:

- **Lista**, na ordem do nome: a especialidade, a situação em texto e ícone (**Ativa** ou **Inativa**) e os médicos — "2 ativos de 3", ou "Nenhum médico". No rodapé, "8 especialidades · 6 ativas". No computador é uma tabela; abaixo de 760 px de área (container query: celular, 768 px com o menu aberto) cada especialidade vira um cartão.
- **Nova especialidade:** o campo acima da lista com **Adicionar**. O nome vai sem os espaços das pontas e é conferido antes de enviar, como no servidor: de 2 a 60 caracteres, com ao menos uma letra ou um número. **201** põe a especialidade na lista, em ordem, e limpa o campo; o **409** ("Já existe uma especialidade com esse nome.") e o **422** aparecem no próprio campo.
- **Renomear** troca o nome por um campo na própria linha, com **Salvar** e **Cancelar** (o Esc também cancela); enquanto ele está aberto, as ações das outras linhas ficam travadas. O mesmo nome fecha o campo sem chamar o servidor. O `PUT` vai pelo código, que não muda; o 409 e o 404 ficam no campo da linha.
- **Inativar** e **Ativar** trocam a linha pela resposta do servidor. Com médico ativo, o servidor recusa e o alerta acima da lista mostra o texto dele: "Há N médico(s) ativo(s) com esta especialidade. Troque a especialidade deles ou inative as contas antes."
- **Excluir**, em dois passos, só aparece na especialidade sem nenhum médico, nem inativo (a mesma regra do servidor): o primeiro clique troca as ações da linha por "Excluir …? Não dá para desfazer.", com **Confirmar exclusão** e **Cancelar** (o foco vai para o Cancelar). **204** tira a linha e leva o foco ao aviso; o **409** de especialidade em uso aparece no alerta e a linha fica; o **404** tira a linha ("Esta especialidade já tinha sido excluída.").

### Redefinir a senha (`/redefinir-senha/:token`, frontend)

O link do e-mail — gerado pelo **Gerar link de senha** do administrador ou pelo "esqueci a senha" de uma conta de equipe sem senha — abre a tela pública `pages/redefinir-senha` (só sem sessão; quem já está logado vai para a própria tela inicial, como no primeiro acesso):

- **Nova senha** e **confirmação**, conferidas antes de enviar: no mínimo 8 caracteres, no máximo 72 bytes UTF-8 (letras acentuadas ocupam 2) e as duas iguais.
- `POST /auth/redefinir-senha/{token}` com `{"nova_senha"}`, sem token de sessão. **204** → "Senha definida, entre pelo login.", com o botão para o login, e o formulário é limpo na hora; **401** → "Link inválido ou expirado." (usado, vencido ou de conta inativa), sem levar ao login nem mexer em sessão; **422** → a regra da senha.
- O token fica só na URL e no pedido: não aparece no título, no texto da tela, em mensagem de erro nem no console.

### O perfil do paciente em abas e a aba Exames (frontend)

Logo abaixo do cabeçalho de ações vêm os contadores **Consultas na agenda** (ver o resumo do paciente, na agenda). O perfil (`pages/patient-profile`) abre com um **cabeçalho de ações**: o nome, a idade e o sexo do paciente e, ao lado, **Nova Consulta**, **Importar Laudo**, **Nova Receita** e **Editar**; **Excluir** fica separado das outras ações por um divisor e continua pedindo confirmação. No celular, e quando a área do perfil fica estreita (em 768 px com o menu aberto), as ações viram uma grade de botões inteiros, com Excluir por último.

O prontuário se separa em três abas: **Histórico clínico**, **Receituário** e **Exames**. O histórico é uma **linha do tempo**: um trilho vertical com um marcador por registro, colorido pelo status (Finalizada, Em processamento, Pendente, Falha no processamento), que também aparece escrito no selo do cartão; laudos da IA e laudos importados ficam na mesma ordem de sempre, do mais recente ao mais antigo. A aba aberta fica na URL (`?aba=historico|receituario|exames`, trocada sem empilhar o voltar do navegador), e valor desconhecido abre no histórico. As abas seguem o padrão de abas acessível: setas, Home e End trocam de aba e levam o foco.

A aba **Exames** (`components/exames-do-paciente`) só pede ao servidor quando é aberta (`GET /patients/{id}/exam-requests` e `GET /patients/{id}/exam-results`) e mostra:

- **Pedidos de exame**, do mais recente: data, médico e CRM, indicação clínica e os exames numerados, cada um com o estado em texto e ícone (**Resultado anexado** ou **Aguardando resultado**) e os PDFs ligados a ele.
- **Resultados sem pedido**: os anexados sem exame (ou de um exame que saiu do pedido).
- Em cada resultado: título (ou o nome do arquivo), data, quem enviou ("Enviado pelo paciente" ou "Anexado por …"), tamanho e, se o PDF não tem texto, o aviso de que ele não aparece na busca.

**Anexar resultado** (no topo, ou **Anexar** num exame, que já vem escolhido) abre um formulário com o exame do pedido (ou nenhum), o arquivo e o título opcional. A tela recusa antes do envio o que não é PDF ou passa de 10 MB, e mostra o `detail` do 400 e do 413 do servidor. **Abrir PDF** baixa o arquivo pela sessão e o abre numa aba nova (ver [05-padroes-de-projeto.md](05-padroes-de-projeto.md), "PDF autenticado"). **Excluir** só aparece no resultado que a própria conta enviou (`enviado_por_mim`), pede confirmação e, se o servidor responder 404, avisa e recarrega a lista.

### A agenda (`/agenda`, frontend)

Uma tela só (`pages/agenda`) para os três perfis — é o início do médico e da recepcionista. A tela segue a organização padrão: o título (com o dia ou o período mostrado); embaixo, a ação principal (**Agendar consulta**, para a recepção e o paciente); embaixo, a linha de filtros (o **Médico**, para a recepção); depois, o seletor de visão e a navegação **‹ Hoje ›** com um campo de data. Na Dia vem a **faixa da semana** (de segunda a domingo), com quantos agendamentos cada dia tem — agendados, confirmados e realizados; cancelados e faltas não contam. Embaixo, os agendamentos do dia em ordem de horário, cada um num cartão com o horário, o status (cor na lateral e no selo), quem agendou e quem é o outro lado.

| | Médico | Recepcionista | Paciente |
|---|---|---|---|
| O que vê | a própria agenda; o nome do paciente, que leva ao perfil dele | a agenda de todos, com o seletor **Médico** ("Todos os médicos" ou um); paciente e médico | a própria agenda; o médico e a especialidade |
| Ações | **Atender** (agendado ou confirmado, **só no dia do agendamento**: leva à gravação da consulta) · **Ver laudo** (realizado, quando a consulta existe) | **Confirmar presença** (agendado) · **Marcar falta** (agendado, só depois do fim do horário) · **Reagendar** (agendado ou confirmado, até o fim do horário: leva à tela de reagendar) · **Cancelar** (agendado ou confirmado) | **Cancelar** (agendado, antes do horário) |

- **Dia, Semana ou Mês (os três perfis):** acima das setas, o seletor **Dia | Semana | Mês** troca a leitura. Em todas as visões a contagem segue a mesma regra da faixa: agendados, confirmados e realizados; cancelados e faltas não contam. A **Semana** (`components/agenda-semana`) mostra os sete dias, de segunda a domingo, cada um com a contagem e a lista curta dos agendamentos (horário, quem é o outro lado — o paciente, para a equipe; o médico, para o próprio paciente; nome vazio vira "—" — e status em texto e ícone; cancelados e faltas aparecem na lista com o selo, mas fora da contagem); em telas largas (área de 896 px ou mais, como um computador de 1280 px com o menu aberto) os dias ficam em sete colunas, e abaixo disso, um embaixo do outro. O **Mês** (`components/agenda-mes`) pede do dia 1 ao último dia do mês numa chamada só e, em área de 640 px ou mais, mostra a grade de segunda a domingo, com os dias de fora do mês apagados e sem toque; cada dia traz a contagem por status com ícone (por extenso a partir de 896 px de área; abaixo disso, a legenda acima da grade dá o nome de cada ícone, e o leitor de tela ouve tudo por extenso). Abaixo de 640 px (o celular), vira a lista só dos dias com agendamento, com a contagem por extenso, ou "Nenhum agendamento em novembro.". As setas andam um dia na Dia, sete na Semana e um mês no Mês (do dia 31 para um mês mais curto, para no último dia dele), com os rótulos de cada visão ("Dia anterior", "Próxima semana", "Mês anterior"…), e o topo mostra o período ("09/11 a 15/11", "novembro de 2026"). O paciente tem as mesmas três visões, só com os agendamentos dele (`GET /me/appointments`, do dia 1 ao último dia no Mês, nunca acima dos 31 dias da API), sem a busca de paciente nem o filtro de médico.
- **Tocar num dia mantém a visão:** na Semana e no Mês, o dia tocado fica marcado (sem se confundir com o de hoje) e os cartões dele, com as mesmas ações da Dia, aparecem embaixo da grade, sob o título "Agendamentos de qua, 04/11"; o foco desce até esse título. Ao abrir, o dia marcado é o de hoje (ou o da URL).
- **Hoje é uma ação, não um filtro:** o botão fica sempre ativo, com o mesmo visual, e leva a visão escolhida (Dia, Semana ou Mês) para a data de hoje, sem trocar a visão.
- **Filtros:** a **Situação** (Todas, Agendado, Confirmado, Realizado, Cancelado ou Faltou) vale para os três perfis — para o paciente, é o único filtro — e vai ao servidor como `status`, em qualquer visão. O médico e a recepção têm também o **Paciente**: um campo de busca pelo nome (`components/busca-de-paciente`, sobre `GET /patients/busca`, a partir de 2 letras, até 8 sugestões, pelas setas e Enter ou pelo clique). O escolhido vira um selo com o nome e o botão de limpar, que recebe o foco. Os filtros respeitam o que cada papel já vê: o médico continua só com a própria agenda, a recepção com a da clínica (o **Médico** escolhido continua valendo) e o paciente com as próprias, sem nunca mandar id de paciente.
- **Lista do paciente:** com um paciente escolhido, a agenda deixa as visões e a navegação de datas e mostra todo o histórico dele, do mais recente ao mais antigo, agrupado por dia ("Sex, 20/11/2026"), com os mesmos cartões e ações (`GET /appointments?paciente_id=&limit=50&offset=`, sem período). O **Carregar mais** traz os 50 seguintes pelo `offset`, sem repetir cartão; se falhar, a lista fica e o aviso pede para tentar de novo. Trocar um filtro descarta a página que ainda estava chegando. Limpar o paciente volta à visão de antes, com a situação mantida, e o foco volta ao campo de busca.
- **O dia e a visão ficam na URL:** trocar grava `?dia=AAAA-MM-DD` e `?visao=semana` ou `?visao=mes` sem criar entrada nova no histórico, então o F5 e o voltar de outra tela reabrem a mesma tela; o paciente escolhido (só o id, nunca o nome) e a situação também vão, como `?paciente=` e `?status=` — é por esse endereço que um atalho abre a agenda já filtrada; o nome do selo vem do cadastro (`GET /patients/{id}`), e paciente que não existe tira o filtro com o aviso "Paciente não encontrado.". Hoje, a Dia e "sem filtro" são o padrão e ficam fora da URL, e valor que não existe (dia inválido, visão desconhecida, paciente ou situação inválidos) cai no padrão, sem erro. O paciente leva o dia, a visão e a situação para a URL; o `?paciente=` é ignorado para ele.
- **Recepção na Semana e no Mês, um médico por vez:** essas visões não oferecem "Todos os médicos", para não somar agendas de pessoas diferentes; quem estava em "Todos" entra no primeiro médico da lista, e a escolha continua ao voltar para a Dia. Sem médico cadastrado, a tela diz "Nenhum médico cadastrado para mostrar a semana." (ou "o mês."); se a lista de médicos falhar, o **Tentar novamente** pede os médicos e a agenda.
- **Uma chamada por período:** na Dia e na Semana, a tela pede a semana inteira (`GET /appointments` para a equipe, `GET /me/appointments` para o paciente) e filtra o dia na própria tela; trocar de dia dentro da semana não chama o servidor, sair dela chama de novo. No Mês, pede o mês inteiro (até 31 dias, o limite da API). As datas vão pelo dia do relógio local, nunca pelo UTC.
- **Confirmar, cancelar e marcar falta mudam o selo na hora** (`PATCH .../status`); se o servidor recusar, o cartão volta ao que era e o motivo aparece num aviso acima da lista. **Cancelar** pergunta antes, no próprio cartão ("Cancelar este agendamento?").
- Cancelados e faltas aparecem esmaecidos e sem ações. Um realizado cuja consulta foi apagada fica só com o selo, sem link.
- A tela tem um relógio de um minuto: **Marcar falta** se libera sozinho quando o horário termina, sem recarregar.
- Estados: "Carregando a agenda...", erro com **Tentar novamente**, "Nenhum agendamento em sex, 06/11." no dia vazio. O paciente cuja conta ainda não tem ficha vê a mesma orientação do portal.
- O paciente e a recepcionista têm, logo abaixo do título, o botão **Agendar consulta** (abaixo), que leva junto o endereço da agenda de agora (dia, visão e filtros) para o **Voltar** de depois. A agenda aberta com `?dia=AAAA-MM-DD` começa nesse dia.
- **Volta do agendamento:** depois de criar, a agenda abre na **Dia**, no dia marcado, com o aviso "Agendado: qui, 12/11 às 14:00 com Dra. Helena Martins para Maria Aparecida Souza." (o paciente lê sem o próprio nome), o cartão novo em destaque e o botão **Voltar**, que devolve a agenda de onde a pessoa saiu, na visão, no dia e com os filtros em que ela estava (sem origem, a agenda de hoje); o foco vai ao aviso e, depois do Voltar, ao título. O destino do Voltar só é aceito se for um endereço da própria agenda.
- **Atender liga a gravação ao agendamento:** o botão abre o início da consulta com `?appointment_id=N`, a tela repassa esse número à gravação e a gravação o envia ao criar a consulta (Passos 2 a 4). O cartão vira **Realizado** sem nenhum clique a mais, e o laudo oferece **Voltar à Agenda** (Passo 8).

### Agendar uma consulta (`/agendar`, frontend)

Uma tela só (`pages/agendar`) para o paciente e para a recepcionista (o médico não agenda: `/sem-acesso`). Os passos aparecem um depois do outro, e mudar um passo desfaz os seguintes:

1. **Paciente** — só a recepcionista: o campo de busca pelo nome, o mesmo da agenda (`components/busca-de-paciente`, sobre `GET /patients/busca`, a partir de 2 letras, até 8 sugestões); a tela não carrega a lista inteira. O título do passo já diz "Paciente", então o rótulo do campo fica só para o leitor de tela (`rotuloVisivel` falso; na agenda ele continua visível). O escolhido vira um selo com o nome e o botão de trocar, que recebe o foco; trocar volta à busca, com o foco nela, e o **Confirmar agendamento** volta a pedir o paciente.
2. **Especialidade** — só as que têm médico, tiradas da lista de médicos (`GET /doctors`).
3. **Médico** — os da especialidade escolhida.
4. **Dia** — três visões, como na agenda: **Dia**, **Semana** (a padrão) e **Mês**. Na **Dia**, "ter, 24/11" com **‹ ›** de um dia para o outro, sem voltar antes de hoje. Na **Semana**, a faixa de segunda a domingo, aberta na semana de hoje, com **‹ ›** por semana, sem voltar antes da atual. No **Mês**, o calendário de segunda a domingo (`components/calendario-do-mes`, sete colunas em qualquer largura), com **‹ ›** por mês, sem voltar antes do mês atual. Os dias anteriores a hoje aparecem desabilitados (o leitor de tela ouve "já passou") e não podem ser escolhidos, nem por outro caminho: a tela ignora um dia passado. Hoje é sempre o dia do relógio local, inclusive depois das 21 h. Trocar de visão mantém o dia escolhido e mostra o período dele, sem pedir os horários de novo.
5. **Horário** — os horários livres do médico naquele dia (`GET /doctors/{id}/free-slots?data=`): os ocupados e os que já passaram não aparecem. Dia sem horário: "Nenhum horário livre neste dia."
6. **Confirmar** — o resumo ("sex, 06/11 às 14:30 com Dra. Helena Martins") e **Confirmar agendamento**, que **não grava**: abre um modal (`components/confirmacao-modal`) com os dados preenchidos — paciente (na recepção), especialidade, médico, dia e horário — e os botões **Voltar e alterar** (com o foco) e **Agendar**. Só o **Agendar** grava: `POST /me/appointments` para o paciente, `POST /appointments` (com o paciente) para a recepcionista. O horário vai ao servidor exatamente como veio da lista de livres. Esc ou **Voltar e alterar** fecham o modal sem gravar e devolvem o foco ao **Confirmar agendamento**; enquanto grava, os botões travam e o Esc não fecha.

- **Deu certo:** a tela vai para a agenda, na Dia do dia marcado, com o aviso e o **Voltar** (acima, em "Volta do agendamento").
- **Alguém pegou o horário antes (409):** o modal fecha e a tela mostra o motivo que o servidor deu ("Esse horário acabou de ser ocupado.", "Esse horário não está mais disponível." ou "O paciente já tem um agendamento nesse horário."), desfaz a escolha e recarrega os horários sozinha — é a corrida de duas abas no mesmo horário terminando num comportamento visível, não num erro seco.
- O paciente cuja conta ainda não tem ficha vê a mesma orientação do portal, sem o formulário.

| Rota | Quem chama | Entrada | Resposta |
|------|-----------|---------|----------|
| `POST /auth/login` | qualquer um (pública) | formulário `application/x-www-form-urlencoded`: `username` (o **e-mail**) e `password` | **200** `{"access_token", "token_type": "bearer", "usuario"}` · **401** · **429** |
| `GET /auth/me` | quem tem sessão | cabeçalho `Authorization: Bearer <token>` | **200** com o `usuario` (o mesmo do login) · **401** |
| `POST /auth/logout` | quem tem sessão | cabeçalho `Authorization: Bearer <token>` | **204** (sem corpo) · **401** |
| `POST /auth/senha` | quem tem sessão | JSON `{"senha_atual", "nova_senha"}` + cabeçalho `Authorization` | **200** com o mesmo formato do login (token novo) · **409** · **422** · **429** · **401** |
| `GET /auth/primeiro-acesso/{token}` | qualquer um com o link (pública) | o token do link, na URL | **200** `{"nome", "email_mascarado", "expira_em"}` · **401** |
| `POST /auth/patient-access` | qualquer um com o link (pública) | JSON `{"token"}` | **200** `{"access_token", "token_type": "bearer"}` (sessão de primeiro acesso, 30 min) · **401** · **422** |
| `PUT /auth/completar-cadastro` | sessão de primeiro acesso | JSON com qualquer um de `age`, `gender`, `phone`, `observations` | **200** com os quatro campos gravados · **401** · **403** · **422** |
| `POST /auth/definir-senha` | sessão de primeiro acesso | JSON `{"nova_senha"}` | **200** com o mesmo formato do login · **401** · **403** · **422** |
| `POST /auth/esqueci-senha` | qualquer um (pública) | JSON `{"email"}` | **202** `{"mensagem"}`, sempre o mesmo · **422** (e-mail fora do formato) |
| `POST /auth/redefinir-senha/{token}` | qualquer um com o link (pública) | o token na URL + JSON `{"nova_senha"}` | **204** (sem corpo) · **401** · **422** |

- **O token:** o `access_token` é um JWT de 8 horas. Toda chamada protegida o envia no cabeçalho `Authorization: Bearer <token>`. O `usuario` traz `id`, `name`, `email`, `role` (`medico`, `recepcionista`, `paciente`), `specialty` e `patient_id` — nunca o hash da senha nem os controles internos da conta.
- **No backend:** `routers/auth.py` → `AuthService.login()` → `UserRepository`. O `GET /auth/me` usa a mesma conferência de sessão de toda rota protegida (`get_current_user`), que relê a conta no banco a cada requisição — é a rota que o frontend chama para reidratar a sessão depois de um F5.
- **No frontend:** a tela `pages/login` (rota `/login`, só para quem não está logado) ocupa a tela inteira, dividida em duas: à esquerda, um painel azul-marinho com a marca, uma frase sobre o sistema e os três passos do fluxo (grava a consulta, transcreve no próprio computador, laudo em 4 seções para a revisão do médico); à direita, o formulário. Abaixo de 1024 px o painel vira uma faixa curta, só com a marca e a frase, acima do formulário. Não há "Esqueci a senha" nem "Primeiro acesso" na tela: a recuperação de senha não tem tela, e o primeiro acesso só funciona pelo link enviado ao paciente. A tela usa o formulário reutilizável `components/login-form` (Reactive Forms), que envia o formulário `x-www-form-urlencoded` pelo `AuthService.login()`. Os erros têm mensagem própria, escolhida pelo status: **401** → "E-mail ou senha inválidos."; **429** → "Conta temporariamente bloqueada. Tente novamente em X min.", com X calculado do cabeçalho `Retry-After` (em segundos, arredondado para cima; sem o cabeçalho, "em alguns minutos"); servidor fora do ar → mensagem de conexão. O token e o `usuario` ficam no `sessionStorage` da aba e num `signal`; daí em diante o interceptor (`interceptors/auth.interceptor.ts`) põe o `Authorization: Bearer` em toda chamada. Quando qualquer tela recebe **401**, a sessão é limpa e a pessoa vai para `/login?returnUrl=<tela onde estava>`; depois de entrar, volta para essa tela (só endereços internos do app, que começam com `/`); sem tela de origem, vai para a **tela inicial do perfil** (`AuthService.rotaInicial()`).
- **Um só "não":** e-mail que não existe, conta sem senha definida, conta desativada e senha errada devolvem a **mesma** resposta — `401 {"detail": "E-mail ou senha inválidos."}`, byte a byte —, e os três primeiros casos também rodam o bcrypt (contra um hash fictício), para o tempo de resposta não revelar quais e-mails são contas da clínica.
- **Bloqueio por tentativas:** a 10ª senha errada seguida trava a conta por 5 minutos (e ainda devolve 401); enquanto ela estiver travada, o login devolve **429** com o cabeçalho `Retry-After` (segundos até liberar), mesmo com a senha certa. Login certo zera o contador; trava vencida libera a conta com 10 tentativas novas.
- **Sair:** o logout invalida **todas** as sessões da conta (incrementa a versão de token dela): o token usado, e qualquer outro emitido antes, passam a receber 401.
- **Trocar a senha:** a senha atual errada devolve **409** "A senha atual não confere." — e não 401, que o frontend entenderia como sessão vencida e deslogaria o usuário. Esse erro conta no mesmo bloqueio de tentativas do login, para uma sessão roubada não conseguir adivinhar a senha atual. A nova senha precisa ter de 8 caracteres a 72 bytes (senão, **422**). Trocada a senha, a resposta traz um **token novo** — quem trocou continua logado — e todas as outras sessões da conta caem.
- **Sem cache e sem eco:** as respostas que podem carregar token ou partir de um link (login, troca de senha, geração do link de acesso, espiada do link, sessão de primeiro acesso e criação da senha) saem com `Cache-Control: no-store` e `Pragma: no-cache` — a mesma dependency `sem_cache` em todas —, para nenhum navegador ou proxy guardar o token. E nenhum erro 422 da API devolve o valor enviado: a lista de erros traz o campo, o tipo e a mensagem, nunca a senha digitada.
- **No Swagger (`/docs`):** o botão **Authorize** pede e-mail e senha, chama o `POST /auth/login` e passa a enviar o token em todas as rotas protegidas.
- **Esqueci a senha:** `POST /auth/esqueci-senha` responde **sempre** `202 {"mensagem": "Se o e-mail estiver cadastrado, enviaremos um link para criar uma nova senha."}` — para e-mail cadastrado ou não, byte a byte, para a rota não servir de "fulano é paciente desta clínica?". Para a conta ativa com senha, gera um link de redefinição de **30 minutos** e o envia por e-mail para `FRONTEND_URL/redefinir-senha/<token>`; para o **paciente** que ainda não criou a senha, reenvia o link de **primeiro acesso**; para a conta da **equipe** que ainda não criou a senha (criada pelo administrador), envia o link de redefinição, porque o primeiro acesso é só do paciente. No máximo **3 links por hora** para cada conta: do 4º em diante, a resposta é a mesma e nada é criado nem enviado. O e-mail sai **depois** da resposta, em segundo plano, para o tempo de resposta também não denunciar se o e-mail existe.
- **Redefinir a senha:** `POST /auth/redefinir-senha/{token}` com `{"nova_senha"}` (a mesma regra de 8 caracteres a 72 bytes) grava a senha, **derruba todas as sessões abertas da conta** — se o motivo foi invasão, o invasor cai na hora —, zera o contador de tentativas e a trava da conta e queima o link: **204**, sem token (a pessoa entra de novo pelo login). Link inválido, já usado, vencido, de primeiro acesso ou de uma conta inativada depois do pedido: **401** "Link inválido ou expirado." — a senha não muda, e a resposta não diz que a conta foi inativada. As telas dessas duas rotas ficaram para depois ([07-pontos-de-atencao.md](07-pontos-de-atencao.md)); hoje elas se usam pelo Swagger.

### Reagendar uma consulta (`/agenda/:id/reagendar`, frontend)

Só a recepcionista (`pages/reagendar`; médico e paciente: `/sem-acesso`). O **Reagendar** do cartão da agenda aparece em agendado ou confirmado até o fim do horário — a mesma regra do servidor, numa função só (`podeReagendar`, em `models/appointment.model.ts`), usada pelo cartão e pela tela. Some enquanto o cartão pergunta "Cancelar este agendamento?".

1. **Agendamento atual**, só leitura (`GET /appointments/{id}`, o que deixa a tela abrir pelo endereço e no F5): dia, horário, médico com a especialidade e paciente, com a frase "Para trocar o médico ou o paciente, cancele e agende de novo."
2. **Novo dia** — a mesma faixa da semana do agendar, aberta no dia do agendamento (ou hoje, se ele começou ontem e ainda não terminou); **‹ ›** troca de semana, sem voltar antes da semana atual, e os dias anteriores a hoje aparecem desabilitados, como no agendar.
3. **Novo horário** — os horários livres do **mesmo médico** naquele dia (`GET /doctors/{id}/free-slots?data=`); o horário atual não aparece, porque ele mesmo o ocupa. Carregando, falha com **Tentar novamente** e "Nenhum horário livre neste dia."
4. **Confirmar** — "De sáb, 14/11 às 10:00 → Para sáb, 14/11 às 16:30" e **Confirmar reagendamento**, que **não grava**: abre o mesmo modal do agendar (`components/confirmacao-modal`) com paciente, médico, De e Para; **Voltar e alterar** e o Esc fecham sem gravar, e só o **Reagendar** do modal manda o `PATCH /appointments/{id}/horario`, com o corpo só com o `inicio`, exatamente como veio da lista. Durante o envio o botão vira **Reagendando...** e os horários travam.

- **Deu certo:** a tela vai para a agenda na **Dia**, no dia novo (`/agenda?dia=AAAA-MM-DD&visao=dia`), onde o cartão já aparece no horário novo (um confirmado volta a agendado). A agenda não ganha aviso próprio do reagendamento: a faixa "Agendado:" é da criação.
- **Alguém pegou o horário antes (409):** o modal fecha, a tela mostra o motivo que o servidor deu ("Esse horário acabou de ser ocupado." e os outros 409 do agendar e do reagendar), desfaz a escolha do horário e recarrega os livres do dia. Outros erros (o 400 do mesmo horário, o 404) mostram o motivo e mantêm a escolha.
- **Estados:** "Carregando o agendamento...", erro com **Tentar novamente**, "Agendamento não encontrado." com **Ver a agenda** (o 404 e o endereço sem número). Agendamento que não pode mais ser reagendado mostra o atual e o motivo — "Só um agendamento agendado ou confirmado pode ser reagendado; este está como cancelado." ou "Este agendamento já terminou e não pode mais ser reagendado." —, com **Ver a agenda**, sem a escolha.
- **Voltar para a agenda**, no topo, leva ao dia do agendamento atual (`/agenda?dia=`).

### Primeiro acesso do paciente, de ponta a ponta

O caminho completo, do cadastro feito pela recepção até o paciente no portal. Cada passo tem o detalhe na seção indicada.

1. **A recepção gera o link** — na edição do cadastro (que mostra **Acesso ativo** no lugar do botão quando o paciente já criou a senha), o botão **Gerar acesso** chama `POST /patients/{id}/access-link`: a conta do paciente nasce sem senha, ligada à ficha, e o link de 48 horas é gravado (só o hash) — ver "Liberar o acesso do paciente ao portal".
2. **O link chega ao paciente** — por e-mail, quando o SMTP está configurado; no modo console da demonstração (`EMAIL_PROVIDER=console`), o e-mail só é impresso no terminal do backend, a resposta traz `envio: "console"` e o modal diz "Modo de demonstração: o e-mail não saiu desta máquina. Use o link abaixo." — com o link para copiar quando `EXPOR_LINK_ACESSO=true`, ou, sem ele, avisando que o link está no terminal do servidor — ver "Cadastrar / selecionar o paciente".
3. **O paciente abre o link** — a tela `/acesso/<token>` confere o link **sem gastá-lo** (recarregar a página não o perde) e mostra o nome e o e-mail com que ele vai entrar.
4. **Começa e completa os dados** — o clique em **Começar** troca o link por uma sessão de primeiro acesso de 30 minutos, que só abre as duas rotas do cadastro inicial; idade, sexo, telefone e observações são opcionais.
5. **Cria a senha** — é **aqui**, e só aqui, que o link é gasto; a resposta já é a sessão completa do paciente, e a tela oferece agendar a primeira consulta (`/agendar`) ou ir ao `/portal`. Dali em diante ele entra pelo `/login` com o e-mail e a senha.

O passo a passo das telas está em "Primeiro acesso do paciente (frontend)", logo abaixo; o das rotas, em "O paciente abre o link e cria a senha".

### Primeiro acesso do paciente (frontend)

A conta do paciente nasce de um link de primeiro acesso enviado pela clínica. O link abre a tela `/acesso/<token>` (`pages/primeiro-acesso`): pública, sem menu lateral e pensada primeiro para a tela do celular. O que cada rota faz no servidor está em [O paciente abre o link e cria a senha](#o-paciente-abre-o-link-e-cria-a-senha-primeiro-acesso), no Passo 1.

1. **Conferir o link:** ao abrir, a tela chama `GET /auth/primeiro-acesso/{token}`, que confere o link **sem gastá-lo**, e mostra "Olá, {nome}", o e-mail (mascarado) com que o paciente vai entrar e a validade do link. Recarregar a página (F5) neste passo só confere de novo.
2. **Começar:** só o clique em **Começar** troca o link por um token de onboarding (`POST /auth/patient-access`), que serve apenas para os dois passos seguintes. Feita a troca, o token do link sai da barra de endereço e do histórico (a tela passa a ser `/acesso`), e o andamento — o token de onboarding, o nome, o e-mail mascarado e o passo — fica no `sessionStorage` da aba: um F5 no meio retoma o mesmo passo.
3. **Seus dados:** idade, sexo, telefone (com máscara) e observações, todos opcionais (`PUT /auth/completar-cadastro`), com a mesma régua do servidor: idade inteira de 0 a 150 e observações de até 1000 caracteres — fora dela a tela avisa no campo e nem envia. Só os campos preenchidos são enviados: o que ficar em branco continua como a recepção cadastrou.
4. **Sua senha:** senha e confirmação, com a regra do backend — pelo menos 8 caracteres e no máximo 72 bytes (letras acentuadas ocupam 2). O `POST /auth/definir-senha` responde no formato do login: a sessão do paciente começa ali mesmo, sem passar pelo login, e o andamento é apagado.
5. **Sua consulta:** "Sua conta está pronta. Quer agendar a sua primeira consulta?" — **Agendar agora** abre o agendamento (`/agendar`) e **Agora não** leva ao portal do paciente (`/portal`). Este passo não fica guardado: com a sessão já aberta, um F5 aqui leva ao portal, o mesmo destino do "Agora não".

- **Link inválido, já usado ou vencido:** "Link inválido ou expirado", com **Ir para o login** e a orientação de pedir um novo link à recepção. **Sem conexão:** "Não foi possível conectar", com **Tentar novamente**. **Tempo do onboarding esgotado** (401 num dos passos): "O tempo para concluir acabou", e o andamento é apagado — o link continua valendo até a senha ser criada.
- **Com uma sessão aberta na aba** (a da recepcionista, por exemplo), `/acesso` leva à tela inicial dessa sessão, como o `/login`: a sessão de quem está trabalhando nunca é trocada pela do paciente.
- **O endereço com o token não sai da página:** o `index.html` declara `<meta name="referrer" content="no-referrer">`, então nenhum pedido feito a partir da página (fontes, links) leva o endereço no cabeçalho `Referer`.
- Os passos são uma lista de dados (`pages/primeiro-acesso/passos.ts`): um passo novo entra acrescentando um item.

## Passo 1 — Cadastrar / selecionar o paciente

- **Telas:** `patient-list` (lista) e `patient-form` (cadastro/edição). A `patient-form` é carregada sob demanda (`loadComponent`), só ao abrir `/patients/new` ou `/patients/edit/:id`.
- **Organização padrão, como a agenda:** o título e o subtítulo ficam sozinhos no cabeçalho; abaixo, a linha de ação com **Novo Paciente** (a classe global `.mv-acao-pagina`, em `styles.scss`); abaixo dela, o campo de busca, largo (toda a largura até 40rem; no celular, a tela inteira). A mesma ordem — título, ação principal, filtros — vale em **Usuários** e na **Busca**.
- **A lista pede uma página por vez ao servidor** (`PatientService.buscarPacientes` → `GET /patients/busca`), 20 pacientes em ordem alfabética, e embaixo mostra "1–20 de 57 pacientes" com **Anterior** e **Próxima**, desabilitados nas pontas (com uma página só, fica o total, sem os botões). Com mais de 10 pacientes, o seletor **Por página** (10, 20, 50 ou 100; a API aceita de 1 a 100) troca o tamanho da página: a lista volta para a primeira página, com o mesmo termo, e o resumo, os botões e a volta para a última página existente passam a contar no tamanho escolhido. Trocar de página mantém a anterior na tela até a nova chegar, para o foco não sair do botão, e leva a lista de volta ao topo. **A busca por nome também é do servidor:** o pedido sai 400 ms depois da última tecla, sem os espaços das pontas; termo novo volta para a primeira página, e as páginas de uma busca levam o termo junto. A resposta de uma busca antiga é descartada quando outra começa, e digitar e voltar ao termo em vigor não pede de novo. O campo aceita até 100 caracteres, o limite do servidor. Sem resultado, a tela diz o termo procurado; sem nenhum cadastro, convida a cadastrar o primeiro. Na falha, **Tentar novamente** repete o mesmo termo e a mesma página. Se a página pedida deixou de existir (um cadastro foi excluído no meio), a tela volta para a última que ainda existe. O termo nunca vai para a URL da tela, como na busca de laudos, e a página, o tamanho e o termo não são lembrados ao voltar do perfil.
- **Tabela no computador, cartões no celular:** a lista reage à largura da própria área (container query), não à da janela, então vale com o menu aberto ou recolhido. Com 720 px de área ou mais, é a tabela de sempre; abaixo disso, cada linha vira um cartão com o nome, o contato e, embaixo, "45 anos · Feminino · 3 consultas · última 04/11/2026" (com "1 consulta" no singular), sem esconder nenhum dado nem rolar para o lado; em área estreita (até 420 px, o celular), a última consulta desce para a linha de baixo. Em 768 px com o menu aberto (cerca de 490 px de área) já aparecem os cartões. A linha, na tabela ou no cartão, abre o perfil pelo clique ou pelo teclado: o Tab chega a ela com o contorno de foco visível e o **Enter** abre o perfil. O cadastro e a edição usam os tokens e as classes do design system (`mv-voltar`, `mv-cabecalho-pagina`, `mv-cartao`, `mv-botao`, `mv-aviso`), com o formulário em duas colunas e uma só quando a área do cartão fica abaixo de 480 px.
- O formulário usa **Reactive Forms**. Só o nome é obrigatório (mín. 3 letras); idade (0 a 150), sexo, telefone, e-mail (formato válido) e observações são opcionais — o **cadastro mínimo** é nome + contato. Campo deixado em branco chega à API como vazio e é gravado como nulo.
- Ao salvar: `PatientService` faz `POST /patients`.
- No backend: `routers/patient.py` → `PatientService.create_patient()` → `PatientRepository.create()` → grava no PostgreSQL.
- **E-mail único:** o `PatientService` normaliza o e-mail (sem espaços, em minúsculas) antes de gravar, e o banco garante a unicidade com o índice `uq_patients_email_lower`. Um segundo paciente com o mesmo e-mail — `Joao@X.com` e `joao@x.com` contam como iguais — recebe **409** ("Já existe um paciente com este e-mail."), no cadastro e na edição, e a tela mostra essa mensagem.
- **Depois de cadastrar**, a tela abre a **edição do paciente novo**, e não a lista: é ali que fica o botão **Gerar acesso**, que médico e recepcionista veem (a recepcionista não abre o perfil). Salvar uma edição continua voltando para a lista.
- **Gerar acesso** (`components/access-link-modal`, pelo `AccessLinkService`): chama `POST /patients/{id}/access-link` e abre um modal com o resultado real do envio — "Enviado por e-mail para m***@…", "Não foi possível enviar o e-mail — use o link abaixo" ou, com o e-mail em modo de demonstração (`EMAIL_PROVIDER=console`, que só imprime no terminal), "Modo de demonstração: o e-mail não saiu desta máquina. Use o link abaixo." (sem o link na resposta, o modal diz que ele está no terminal do servidor); nesse modo, nunca "Enviado por e-mail" —, o link num campo só de leitura com o botão **Copiar link**, e a validade. O Copiar usa a área de transferência do navegador; quando ela não está disponível, o link fica selecionado e o modal pede o Ctrl+C. O link só aparece quando o servidor o devolve (no desenvolvimento); sem ele, o modal mostra só o envio e a validade e, se o e-mail não saiu, orienta gerar de novo em alguns minutos. Gerar outro acesso cancela o anterior.
- **Sem e-mail salvo**, o botão fica desabilitado, com "Cadastre e salve o e-mail para gerar o acesso". Se ainda assim o servidor recusar — sem e-mail (**400**), e-mail de outra conta ou paciente que já criou a senha (**409**) —, o modal mostra a explicação que veio dele.

### Liberar o acesso do paciente ao portal (link de primeiro acesso)

> O botão **Gerar acesso** e o modal da recepção estão em "Cadastrar / selecionar o paciente", acima; as telas do paciente, em "Primeiro acesso do paciente (frontend)".

| Rota | Quem chama | Entrada | Resposta |
|------|-----------|---------|----------|
| `POST /patients/{id}/access-link` | médico ou recepcionista (paciente e administrador: **403**) | nenhuma — o e-mail é o da ficha | **201** `{"email_mascarado", "expira_em", "link", "envio"}` · **400** · **404** · **409** |

- **No backend:** `routers/patient.py` → `AccessService.liberar_acesso()` → `PatientRepository` + `UserRepository` + `AuthTokenService.gerar()` → o e-mail por `get_email_service()`.
- **A conta:** na primeira vez, nasce a conta do paciente — sem senha, com o nome e o e-mail da ficha — e fica ligada à ficha (`patients.user_id`). Pedir de novo reaproveita a conta e **invalida o link anterior**: só o mais novo funciona. Se a equipe corrigiu o e-mail da ficha, o e-mail da conta acompanha.
- **A ficha diz se o acesso já está ativo:** as respostas de paciente da equipe (`GET /patients/`, `GET /patients/busca`, `GET /patients/{id}`, `POST /patients/` e `PUT /patients/{id}`) trazem `acesso_ativo`: `true` quando a ficha tem conta ligada e o paciente já criou a senha, que é o mesmo caso do **409** abaixo; `false` sem conta, com o link ainda pendente, quando gerar de novo continua valendo, ou com a conta **inativada pelo administrador**, que não entra. Nenhum dado da conta sai na resposta (nem o id, nem o e-mail de login, nem o estado). Na edição do cadastro, com `true`, o lugar do botão **Gerar acesso** mostra o selo **Acesso ativo** (ícone e texto, nas cores de sucesso do design system) e "O paciente já criou a senha e entra pelo login."; com `false`, o botão segue como antes. Depois de gerar o link, o selo só aparece quando o paciente cria a senha e a ficha é aberta de novo.
- **Os "nãos":** ficha sem e-mail → **400** "O paciente precisa de e-mail cadastrado para receber o link"; e-mail que já é de **outra** conta do sistema → **409** "Este e-mail já pertence a outra conta do sistema. Confira o e-mail cadastrado do paciente.", e a ficha continua sem conta; paciente que já criou a senha → **409** "Este paciente já criou a senha e entra pela tela de login com o e-mail e a senha dele."; conta do paciente inativada pelo administrador → **409** "A conta deste paciente foi inativada pelo administrador e não recebe link de acesso."; ficha inexistente → **404**.
- **O e-mail:** sai dentro do próprio pedido, depois de gravado o link, com o endereço `FRONTEND_URL/acesso/<token>` e a validade (48 horas). A resposta diz o resultado: `envio` = `"enviado"` ou `"falhou"` quando o provider é o SMTP — a falha não desfaz o link, e a equipe pode pedir de novo —, e `"console"` no modo console (`EMAIL_PROVIDER=console`, o padrão sem SMTP configurado): ali o e-mail **não sai da máquina**, só é impresso no terminal do backend, e a resposta não afirma um envio que não aconteceu. O link continua valendo do mesmo jeito. Com o SMTP lento, o pedido espera até 10 segundos.
- **A resposta:** traz o e-mail mascarado (`p***@exemplo.com`) e a validade (`expira_em`). O `link` só vem preenchido com `EXPOR_LINK_ACESSO=true` no `.env` (para a demonstração funcionar sem e-mail); com `false`, o padrão, ele vem `null`, e o token não aparece em nenhum campo nem cabeçalho. A resposta sai sempre com `Cache-Control: no-store`.

### O paciente abre o link e cria a senha (primeiro acesso)

> As rotas estão na tabela do Passo 0; a tela `/acesso/<token>` que as chama está em "Primeiro acesso do paciente (frontend)".

1. **Ver o link** — `GET /auth/primeiro-acesso/{token}`: confere o link **sem gastá-lo** e devolve o nome, o e-mail mascarado e a validade. Pode ser chamado quantas vezes for preciso: o cliente de e-mail, a pré-visualização do WhatsApp e o antivírus abrem o link antes do paciente, e ele pode recarregar a página no meio do cadastro.
2. **Abrir a sessão de primeiro acesso** — `POST /auth/patient-access` com o token: também não gasta o link. Devolve um token de **30 minutos** e escopo `onboarding`, que só abre as duas rotas seguintes — em qualquer outra (`GET /consultations/`, o prontuário, a agenda) ele recebe **403**. Um link interceptado não lê dado clínico: só cria uma senha.
3. **Completar o cadastro** (opcional) — `PUT /auth/completar-cadastro`: grava só os campos enviados (idade, gênero, telefone, observações) na ficha do próprio paciente; o que a recepção já tinha gravado e não veio continua como estava.
4. **Criar a senha** — `POST /auth/definir-senha`: é **aqui** que o link queima. A senha segue a mesma regra da troca de senha (de 8 caracteres a 72 bytes; fora disso, **422**, sem o link gastar). A resposta é a mesma do login — o paciente já entra logado —, e depois dela o link, o `GET` do passo 1 e a sessão de primeiro acesso devolvem **401** "Link inválido ou expirado.".

- **Um "não" só:** link inexistente, já usado, substituído, vencido ou de redefinição de senha devolve o mesmo **401** `{"detail": "Link inválido ou expirado."}`, e o mesmo vale para qualquer falha da sessão de primeiro acesso.
- **Link novo derruba o antigo, até no meio do caminho:** se a recepção gerar outro link enquanto o paciente está no cadastro, a sessão aberta pelo link antigo cai na hora (401) — a recepção pode ter descoberto que mandou para o e-mail errado.
- **No backend:** `routers/auth.py` → `OnboardingService` (`services/onboarding.py`) → `AuthTokenService`; a sessão de primeiro acesso é conferida pela dependency `get_onboarding_session`.
- **No Swagger (`/docs`):** além do login, o **Authorize** tem uma caixa **HTTPBearer** onde se cola um token pronto — é por ela que se testa a sessão de primeiro acesso.

## Passo 2 — Iniciar a consulta

- **Tela:** `consultation-start`.
- Apenas confirma o paciente e mostra o fluxo visual. Ao clicar em "Iniciar", **só navega** para a gravação.
- **Detalhe importante:** nenhuma consulta é criada no banco ainda. A consulta só nasce quando a gravação **termina**.
- **Vindo do Atender da agenda:** a URL traz `?appointment_id=N`. A tela lê o número e o repassa à gravação pela URL, de modo que recarregar a página não o perde, e "Cancelar" volta à agenda. Só vale inteiro positivo dentro do limite seguro do JavaScript; qualquer outro valor é ignorado e a gravação segue sem vínculo. Sem o parâmetro, tudo funciona como antes.

## Passo 3 — Gravar o áudio

- **Tela:** `consultation-recording` + serviço `AudioRecordingService`.
- Pede permissão do microfone via `navigator.mediaDevices.getUserMedia({ audio: true })` e cria um `MediaRecorder`.
- O áudio é acumulado em pedaços (chunks) a cada 250ms.
- Há um **visualizador de ondas em tempo real** num `<canvas>` (Web Audio API / `AnalyserNode`).
- Erros tratados com clareza: microfone negado (`NotAllowedError`) ou inexistente (`NotFoundError`) → mensagem em PT-BR.

## Passo 4 — Finalizar e fazer upload

O servidor confere o envio antes de gravar qualquer arquivo na pasta de áudios: consulta de outro médico, **404**; laudo importado, **409**; acima de `MAX_UPLOAD_BYTES` (padrão de 100 MB, ver [06-stack-tecnologica.md](06-stack-tecnologica.md)), **413**, com a mensagem em português.

Quando o médico clica em "Finalizar", acontece um **encadeamento** (em `consultation-recording.component.ts`, método `sendAudio()`):

```typescript
this.resolveConsultationId()   // cria a consulta só na primeira tentativa; depois, reaproveita o ID
  .pipe(
    switchMap(consultationId =>
      this.consultationService.uploadConsultationAudio(consultationId, audioBlob)
    ),
    takeUntilDestroyed(this.destroyRef)
  )
  .subscribe({ ... });
```

Em português: **"primeiro garanta a consulta (crie-a, se ainda não existir); com o ID em mãos, envie o áudio para ela."** O `switchMap` (RxJS) é o operador que faz esse "primeiro isso, depois aquilo".

- **A consulta nasce com dono:** o `POST /consultations/` grava em `medico_id` o médico **da sessão** (`ConsultationService.create_consultation(consulta, usuario)`), e a resposta traz esse `medico_id`. Um `medico_id` enviado no corpo é ignorado — não dá para criar uma consulta em nome de outro médico. A receita segue a mesma regra no `POST /prescriptions/`.
- **A consulta pode nascer de um agendamento:** com `appointment_id` no corpo, o agendamento é conferido e fica travado até o fim da gravação no banco. De outro médico ou inexistente → **404** `"Agendamento não encontrado"`; de outro paciente → **409** `"Esse agendamento é de outro paciente."`; já com consulta → **409** `"Esse agendamento já tem uma consulta registrada."`, inclusive para dois pedidos ao mesmo tempo; cancelado, com falta ou realizado cuja consulta foi apagada → **409** `"Essa mudança de status não é permitida."`. Em qualquer recusa, nada é gravado. Sem o campo, a consulta nasce como sempre, sem tocar na agenda (o encaixe), e a resposta é a mesma nos dois casos, sem campo novo.
- **Na tela:** a gravação só manda o campo quando veio do Atender; fora da agenda, o corpo é exatamente `{ "paciente_id": N }`. Se o upload falhar, "Enviar novamente" usa a consulta já criada, sem um segundo `POST`. Se a sessão expirar na criação, o `POST` é repetido depois do login com o mesmo `appointment_id`.
- **Agendamento recusado (404 ou 409 ao criar a consulta com o `appointment_id`):** a recusa é definitiva, então a tela troca o "Enviar novamente" por "A gravação não foi ligada ao agendamento", com o motivo do servidor e o aviso de que a gravação continua guardada. **Salvar sem ligar à agenda** envia o mesmo áudio sem o campo: a consulta fica só no prontuário e o agendamento não muda, como a tela avisa antes do clique; se o agendamento já tinha consulta, avisa também que esta será separada da outra. **Descartar e voltar à agenda** abre mão da gravação. Uma falha depois de "Salvar sem ligar", ou em qualquer criação sem vínculo, cai na tela de erro comum.

- **O áudio fica guardado na tela** (`audioBlob`, um `signal`) até o envio dar certo, e o microfone é liberado assim que a gravação termina.
- **Sessão expirada no envio (401):** a tela não sai do lugar — a gravação só existe na memória do navegador, e navegar a destruiria. As duas chamadas do envio (`POST /consultations/` e `POST /consultations/{id}/audio`) desligam o redirecionamento do interceptor (`REDIRECIONAR_EM_401`), e a tela passa ao estado `SESSION_EXPIRED`: mostra "Sua sessão expirou, entre novamente para enviar." com o formulário de login ali mesmo. Ao entrar de novo, o **mesmo áudio** é reenviado **para a mesma consulta** (o ID guardado na primeira tentativa), sem criar consulta duplicada.
- **Áudio acima do limite (413):** a recusa é definitiva, porque o mesmo áudio devolveria o mesmo 413, então a tela não oferece "Enviar novamente". Ela diz "A gravação não foi enviada", com o motivo do servidor, e conta o que ficou no sistema: a consulta está no prontuário como pendente, sem áudio; se a gravação veio do **Atender**, o agendamento ficou como realizado. Avisa também que a gravação só existe naquela tela e que sair a descarta. O único botão volta à agenda ou ao perfil.
- **Outra falha no envio** (servidor fora do ar, erro 500): a tela de erro oferece **"Enviar novamente"**, com o mesmo áudio e a mesma consulta.

No backend (`routers/consultation.py`), o endpoint `POST /consultations/{id}/audio`:
1. Salva o arquivo de áudio na pasta configurada em `UPLOAD_DIR` (padrão: `backend/uploads/audios/`), com um **nome aleatório** (`uuid4`, ex.: `3f2a…9c.webm`) — o nome não revela de quem é nem quando foi gravado, e não dá para adivinhar o de outra consulta. A consulta guarda só esse nome (`audio_path`), não o caminho do servidor.
2. Marca a consulta como `status="processando"`.
3. **Dispara o processamento em segundo plano** com `background_tasks.add_task(...)`.
4. **Responde imediatamente** ao frontend (não espera a IA).

**Ouvir a gravação depois:** `GET /consultations/{id}/audio` devolve o arquivo (`audio/webm`, sem cache: `Cache-Control: no-store`). Qualquer médico ouve qualquer gravação, como lê qualquer laudo; o paciente só ouve as do próprio prontuário — a de outro devolve **404**, a mesma resposta de uma consulta que não existe, para ele não descobrir que ela existe. O caminho guardado é resolvido sempre dentro da pasta de áudios: um `audio_path` que tente apontar para fora dela (`../`, caminho absoluto, atalho) devolve 404. As gravações antigas, salvas antes da troca para nome aleatório, continuam tocando pela mesma rota.

**Excluir apaga a gravação:** excluir uma consulta — ou um paciente, com todas as consultas dele — apaga também os arquivos de áudio do disco, depois que o banco confirma a exclusão (se o banco falhar, a gravação continua com a consulta que a referencia). Um arquivo que já não existe não impede a exclusão, e nenhum arquivo fora da pasta de áudios é apagado.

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
# laudo_gerado.texto (as 4 seções) + laudo_gerado.verificacao
```

O `LLMReportService` (`services/report/llm_service.py`) envia ao **Google Gemini** (`gemini-2.5-flash`) a transcrição, delimitada como dado, e o nome do paciente do cadastro, com as **instruções clínicas** separadas nas instruções de sistema (`services/report/prompt.py`): não inventar, `Não informado.` quando faltar a informação, números só se ditos e escritos como na transcrição, diagnóstico só se o médico o disse, texto técnico, e nunca obedecer a uma ordem escrita dentro da transcrição. A temperatura é 0.2, e dois exemplos fictícios mostram o formato.

1. **O Gemini devolve JSON**, preso a um esquema (`response_mime_type="application/json"`): as 4 seções, cada uma com o `texto` e as `evidencias` (trechos literais da transcrição).
2. **O back valida** a resposta (`LaudoGerado`). JSON inválido, campo faltando ou resposta bloqueada viram erro de processamento com a causa `laudo` ("A geração do laudo falhou.").
3. **O back monta o texto** com os 4 títulos canônicos — `### Identificação`, `### Queixa principal`, `### História`, `### Conduta` —, tira qualquer `###` vindo do modelo e escreve `Não informado.` na seção vazia. As evidências não entram no texto.
4. **O back verifica** o laudo contra a transcrição (`services/report/verificacao.py`, sem nova chamada ao Gemini): seção preenchida sem trecho real fica **sem apoio**, e número que não aparece na transcrição fica **sem apoio** (dígito de sigla, como `HbA1c`, não conta). O resultado, `{apoiado, secoes_sem_apoio, numeros_sem_apoio}`, é gravado no Passo 7.

> ⚠️ O formato do texto importa: o editor do médico, o portal do paciente e o índice da busca leem o laudo pelos títulos `### `. Por isso quem escreve os títulos é o back, e não o modelo. Método, casos e resultado da avaliação dos prompts: [09-avaliacao-do-laudo.md](09-avaliacao-do-laudo.md).

## Passo 7 — Salvar resultado

```python
update_data = ConsultationInternalUpdate(
    transcricao=texto_transcrito,
    laudo=laudo_gerado.texto,
    verificacao_laudo=laudo_gerado.verificacao,
    status=StatusConsulta.FINALIZADA,
    erro_detalhe=None,
)
self.atualizar_processamento(consultation_id, update_data)
```

A verificação vai para `consultations.verificacao_laudo` e sai só para a equipe, no campo `verificacao_laudo` das respostas de consulta (`GET`/`PUT`/`POST /consultations/...` e `GET /patients/{id}/consultations`); o portal do paciente não a recebe. Ela é **zerada** quando o médico salva o laudo pelo `PUT` (o texto deixa de ser o da IA) ou envia um áudio novo, e fica nula no laudo importado.

Se algo falhar em qualquer ponto, o `except` primeiro **desfaz a transação** (`rollback`) — um erro do banco deixa a sessão numa transação abortada, e sem isso a própria gravação da falha estouraria e a consulta ficaria em "processando" para sempre — e depois grava `status="erro_processamento"` com a **causa** em `erro_detalhe`, de um vocabulário fechado: `audio_ilegivel` (o ffmpeg não leu o arquivo), `transcricao` (outra falha do Whisper), `laudo_tempo_esgotado` (o Gemini passou de 60 s por tentativa ou 120 s no total), `laudo_cota` (cota do Gemini esgotada), `laudo` (outra falha do Gemini) ou `banco`. Se só o laudo falhou, a **transcrição já feita é gravada** junto com o erro. O log do backend registra o id da consulta, a causa, o tipo da exceção e o arquivo e a linha de origem — nunca a mensagem da exceção nem o traceback, que podem repetir a transcrição ou o laudo. Se até a gravação da falha falhar (banco fora do ar), a tarefa não derruba nada: registra no log, e a **varredura do início do servidor** encerra a consulta. Essa varredura roda no `lifespan` do app: toda consulta ainda em `processando` quando o backend sobe vira `erro_processamento` com a causa `interrompido`, porque a tarefa em segundo plano morre com o processo (um restart ou o `--reload` do uvicorn no meio do processamento) e nunca terminaria. O `ConsultationInternalUpdate` é o DTO **interno** — só o upload do áudio e este processamento o usam para gravar status, áudio e transcrição; a API pública não tem esses campos.

## Passo 8 — Visualizar e editar o laudo

- A tela `consultation-processing` faz **polling**: a cada 2 segundos chama `GET /consultations/{id}` e checa o `status`.
- Quando vira `"finalizada"`, navega para `consultation-report`.
- **Volta para onde o médico estava:** a consulta gravada pelo **Atender** segue com `?origem=agenda` no processamento e no laudo, e o botão de voltar vira **Voltar à Agenda**, onde o cartão já aparece **Realizado** com **Ver laudo**. O **Ver laudo** do cartão usa o mesmo parâmetro. Só o valor exato `agenda` tem efeito; ele escolhe entre dois destinos fixos e nunca vira endereço de navegação. Fora da agenda, ou depois de "Salvar sem ligar à agenda", a volta segue ao prontuário.
- **Limite:** no máximo 90 consultas (cerca de 3 minutos). Passado isso, a tela mostra "O laudo está demorando mais que o esperado" — o laudo continua sendo gerado no servidor e aparece no histórico do paciente —, com "Continuar aguardando" (recomeça a contagem) e "Voltar ao perfil" ("Voltar à agenda", se a consulta veio dela).
- **Cada falha com sua mensagem:** `"erro_processamento"` mostra a falha do laudo **com a causa** que o backend gravou em `erro_detalhe`, em português — "O áudio não pôde ser lido. Grave novamente.", "A transcrição falhou.", "O Gemini não respondeu a tempo.", "Cota do Gemini esgotada. Tente mais tarde.", "A geração do laudo falhou.", "Falha ao gravar o resultado." ou "O processamento foi interrompido." —, e "Causa não registrada" para as falhas anteriores ao registro da causa (e para uma causa nova que a tela ainda não conheça). O código cru nunca aparece; a mesma linha aparece no card da consulta, no histórico do paciente. As frases ficam num `Record<CausaDoErro, string>` em `models/consultation.model.ts`: uma causa nova no vocabulário não compila sem a sua frase; falha de conexão mostra "Sem conexão com o servidor"; e um **401** (sessão vencida) não é tratado como falha da IA — o interceptor leva a pessoa para `/login` e, depois de entrar, de volta para esta tela, que retoma o polling.
- A tela de laudo "desmonta" o Markdown nas 4 seções (`split('### ')`), permite **editar** cada uma, e salva via `PUT /consultations/{id}` (reconstruindo o Markdown).
- **Aviso de verificação:** quando a `verificacao_laudo` do laudo da IA vem com `apoiado: false`, a folha mostra, acima da Identificação, um aviso discreto nas cores de alerta (nunca nas de erro), com ícone e texto: "**Confira na transcrição:** Conduta; número 500", com as seções pelo nome (Identificação, Queixa principal, História, Conduta) e "números" no plural quando há mais de um, e embaixo "Esses trechos não foram encontrados na transcrição do áudio. O aviso some ao salvar o laudo.". Ele aparece na leitura e na edição, é lido pelo leitor de tela (`role="status"`), fica fora da impressão e nunca aparece no laudo importado. Ao salvar, a tela usa a `verificacao_laudo` da resposta do `PUT`, que volta nula, e o aviso some; se o `PUT` falhar, ele continua. Com `apoiado: true` ou sem verificação, nada aparece.
- **Sessão vencida ao salvar (401):** o texto editado só existe na tela, então ela não sai do lugar. O `PUT` desliga o redirecionamento do interceptor, e a tela mostra "Sua sessão expirou, entre novamente para salvar." com o formulário de login ali mesmo (`components/session-expired`); o texto continua nos campos e o "Salvar Alterações" fica bloqueado até entrar. Entrando **com a mesma conta**, o laudo é salvo sozinho, num único `PUT` com o mesmo texto. Entrando com **outra conta**, nada é salvo sozinho — o texto fica na tela, um aviso pede para conferir e o "Salvar Alterações" volta a valer no clique: quem entrou é que decide salvar o que outra pessoa digitou. Outros erros ao salvar — inclusive o 404 de quem não é o médico dono da consulta — mostram "Não foi possível salvar o laudo. Tente novamente.", com o texto preservado.
- **A receita segue o mesmo desenho** (`prescription-form`): criar (`POST /prescriptions/`) ou editar (`PUT /prescriptions/{id}`) com a sessão vencida mantém título e conteúdo na tela, mostra o login, e a mesma conta salva sozinha num único pedido. Com outra conta, a receita não é criada sozinha — ela seria registrada em nome do médico da nova sessão.
- O `PUT /consultations/{id}` aceita **só** o `laudo` e as receitas vinculadas (`prescription_ids`); qualquer outro campo enviado é ignorado. Status, transcrição e caminho do áudio só mudam pelo upload e pelo processamento (Passos 4 a 7). Do mesmo jeito, `POST /consultations/` aceita só o `paciente_id` e o `appointment_id` opcional: toda consulta nasce `pendente`, sem laudo e com o médico da sessão como dono, que nenhuma edição troca.
- O `laudo` enviado no `PUT` vai até **100.000 caracteres**. Acima disso, a resposta é **422** com "O laudo passa do limite de 100.000 caracteres e não foi salvo.", e nada é gravado. O processamento da IA não tem esse teto: um laudo gerado maior fica gravado inteiro, com a consulta `finalizada`, e só volta a ser salvo no `PUT` depois de encurtado. Um `PUT` só com `prescription_ids` continua aceito.
- Salvar o laudo atualiza sozinho o índice da busca por palavra-chave: é uma coluna gerada pelo banco ([08-modelo-fisico-bd.md](08-modelo-fisico-bd.md)).
- **Salvar é liberar ao paciente:** a primeira vez que o médico salva um laudo não vazio, com o processamento já terminado (`finalizada` ou `erro_processamento`), grava `liberado_em` — a resposta passa a trazer a data, e o laudo aparece no portal do paciente. Edições seguintes não mudam a data (o paciente vê sempre a versão atual). Salvar com a consulta ainda `pendente` ou `processando` não libera, e enviar um áudio novo tira a liberação até o médico salvar de novo — a IA vai reescrever o laudo.
- O histórico de consultas do perfil vem de `GET /patients/{id}/consultations` (só o médico), do mais recente ao mais antigo; `GET /patients/{id}` traz apenas os dados cadastrais, sem laudos nem transcrições, porque também é lido pela recepcionista. O paciente usa o portal (`/me`), nunca essas rotas.

## Importar um laudo de outra clínica

- O botão **Importar Laudo**, no cabeçalho de ações do perfil, abre `/patients/:id/consultations/import`, só para o médico.
- O médico escolhe o **PDF do laudo** e informa título (2 a 120 caracteres), clínica de origem (2 a 120), médico que assinou (opcional, até 120) e data do documento (nunca futura, pelo dia do relógio local). Abaixo do campo do arquivo, a tela explica o limite de 10 MB e que um PDF só com imagem (escaneado) fica guardado para baixar, mas não é achado pelo conteúdo; escolhido o arquivo, mostra o nome e o tamanho. A tela avisa antes de salvar que o laudo fica somente leitura e não vai para o portal.
- **Conferido antes de enviar:** sem arquivo, "Escolha o PDF do laudo."; arquivo que não é PDF, "Escolha um arquivo PDF."; acima de 10 MB, "O PDF passa de 10 MB. Escolha um arquivo menor.". A mensagem fica junto do campo, e escolher um PDF válido a apaga.
- O envio é um `POST /patients/{id}/consultations/import` em `multipart/form-data` (o PDF no campo `file` e os outros campos ao lado); depois do 201, a tela volta ao perfil. O campo do médico vazio não vai no formulário. A recusa do servidor ao arquivo (**400**, PDF inválido ou ilegível; **413**, acima do limite) aparece junto do campo, com o motivo que o servidor devolveu.
- **Sessão vencida ao importar (401):** como na edição do laudo e na receita, o PDF escolhido e os dados ficam na tela e o login aparece ali mesmo. A mesma conta reenvia sozinha, num único `POST`, com o mesmo arquivo; com outra conta, nada sai sem o clique. Outros erros (422, 403, 404, servidor ou rede fora) mostram o motivo, com os dados preservados.
- **No histórico:** o laudo importado entra na ordem da data do documento, do mais recente ao mais antigo, com o badge âmbar **IMPORTADO**, a clínica de origem e o título. A data sai em `dd/MM/yyyy`, sem hora, porque o documento só tem o dia. O selo teal (a cor primária) "Laudo Estruturado por IA" fica só nos laudos gerados pelo sistema.
- **Na receita:** a lista de laudos para vincular mostra o importado pelo título, com "Importado de {clínica}" e a data do documento. É por essa lista que se vincula uma receita a um laudo importado.
- **Na leitura:** o laudo importado abre em texto corrido, com as quebras de linha do original, porque não segue as 4 seções do laudo da IA. O cabeçalho diz "Laudo Externo — {clínica}" e traz título, clínica, médico que assinou e data do documento. Quando o laudo veio em PDF, uma caixa logo abaixo mostra o nome do arquivo original e o botão **Baixar PDF**, que baixa o arquivo pela rota protegida (`GET /consultations/{id}/arquivo`, como `laudo-importado-{id}.pdf`), sem abrir aba; se o download falha, a tela avisa ali mesmo (arquivo não encontrado, sem conexão ou erro do servidor). O PDF escaneado, sem texto, mostra no lugar do texto "Este PDF não tem texto pesquisável; baixe o arquivo para ler.", e não aparece o "Laudo não disponível" dos laudos de IA. O laudo importado como texto, antes do PDF, abre como sempre, sem a caixa do arquivo. As receitas vinculadas aparecem só para leitura; sem nenhuma, a tela orienta a vincular pela receita.
- **Somente leitura:** a tela não tem **Editar Documento** nem salva nada, porque salvar remonta o texto a partir das 4 seções e apagaria o original. Enquanto a consulta não carrega, o botão também não aparece, nem nos laudos de IA.
- **Na impressão:** vale o mesmo `@media print` do laudo de IA, em quantas páginas o texto precisar. O nome do arquivo original sai, mas o botão **Baixar PDF** e o aviso de erro do download não. Não sai a linha "Assinatura do Médico", porque o médico do sistema não assina o documento de outra clínica, nem a orientação sobre vincular receitas.

## Buscar uma palavra nos laudos

- A tela `/buscar-laudos` é só do médico e procura nos laudos **registrados por ele**, gerados pelo sistema ou importados. O prontuário é da clínica, mas a busca não é: outro médico, com o mesmo termo, não vê esses resultados.
- A busca é feita no servidor (`GET /consultations/busca?termo=&limit=20&offset=0`), nunca filtrando no navegador. Começa sozinha, 400 ms depois da última tecla, a partir de 3 caracteres sem contar os espaços das bordas. O campo aceita até 200 caracteres, o limite do servidor: acima disso, o texto para ali, à vista do médico. Um termo novo cancela o pedido anterior, então uma resposta atrasada nunca aparece.
- O médico pode buscar pelo **nome do paciente** e digitar só o **começo da última palavra** (`prescri` acha "prescrição"). Num acerto só pelo nome, o trecho mostra o começo do laudo, sem destaque.
- A tela tem cinco estados: inicial ("Digite ao menos 3 letras"), buscando, erro (com "Tentar novamente"), nenhum resultado (citando o termo) e resultados.
- **Cada resultado** é um link para o laudo, com o paciente, a data em `dd/MM/yyyy`, o selo de origem (teal **IA**; âmbar **IMPORTADO**, com a clínica) e o trecho. O importado abre na leitura em texto corrido, somente leitura; o de IA, nas 4 seções.
- **Destaque do termo:** o servidor manda o trecho em texto puro, com o termo entre `[[ ]]`. A tela parte o texto nesses marcadores e mostra o termo em `<mark>`, sem `innerHTML`: uma marcação escrita dentro de um laudo aparece como texto e nunca executa.
- **O termo não vai para o endereço da tela**, para não ficar no histórico de um computador compartilhado. Ele fica só na memória da aba, junto com a conta, e **só enquanto a pessoa estiver num resultado**: abrir um laudo ou um resultado de exame e voltar (pelo **Voltar à Busca** do laudo, pelo voltar do navegador ou pelo menu a partir do resultado) reencontra a busca; sair da tela por qualquer outro caminho, como o menu, esquece o termo, e a próxima busca começa do zero. Outra conta começa vazia. O título diz o alcance — **Buscar em laudos e exames**, com "Procure uma palavra nos seus laudos ou no texto dos resultados de exame em PDF." —, e o item do menu do médico é **Buscar laudos e exames**. O laudo aberto pela busca leva `?origem=busca` (o mesmo molde do `?origem=agenda`), e o botão de voltar dele vira **Voltar à Busca**. Recarregar a página apaga o termo.
- **Mais de 20 resultados:** a tela diz "Mostrando 20 de N. Refine a busca para ver os outros." Ver `docs/07`.
- **Organização:** o cabeçalho padrão (`mv-cabecalho-pagina`) traz só o título e a frase do alcance, sem ação principal; abaixo vêm os filtros: as abas e, logo embaixo delas, a nota da aba escolhida ("Em **Laudos**: …" ou "Em **Resultados de exame**: …", com o alcance de cada uma), e o campo.
- **Laudos | Resultados de exame:** abas no topo da tela (as mesmas `.mv-abas` do perfil, com setas, Home e End) trocam onde a busca procura. Em **Resultados de exame**, o mesmo campo procura no texto dos PDFs de resultado (`GET /exam-results/busca?termo=&limit=20&offset=0`, sem filtrar paciente), com as mesmas regras de espera, mínimo, cancelamento, destaque e paginação. Só aparecem os pacientes com consulta ou pedido de exame do médico, e o PDF sem texto (digitalizado como imagem) nunca aparece; a nota da aba diz isso. Trocar de aba busca na hora o que está digitado (com menos de 3 letras, não busca).
- **Cada resultado de exame** mostra o paciente, a data, o selo **PDF** com o exame (o título; sem título, a descrição do exame; sem as duas, "Resultado de exame"), "Enviado pelo paciente" quando for o caso e o trecho com o termo destacado; o clique abre o perfil do paciente já na aba **Exames** (`/patients/{id}?aba=exames`). A aba escolhida fica na memória junto com o termo: ao voltar do perfil, a busca reabre na mesma aba.
