# Changelog — Serv3 / OS Christus

Registro consolidado das mudanças. O histórico granular (com o "porquê") está
nas mensagens de commit; este arquivo agrupa por tema para leitura rápida.

## 2026-12-18 (Gestão: "Trocar etapa" pede o local e botão Terceiro)

- A OS que saiu de Nova OS antes do Triar não tem Ambiente e Andar. Ao avançar ou concluir, o
  "Trocar etapa" pede os dois, com o palpite do assunto, e grava junto com a troca. O servidor
  recusa sem eles (409 `sem-local`). Voltar, cancelar e reabrir não pedem, e quem já tem local não
  é sobrescrito. A regra é uma só para a tela e o servidor (`pedeLocal`). OS sem local não vira
  "Travada".
- ⚠️ A revisão semanal ("encerrar" pelo link) ainda conclui sem pedir o local.
- Painel da OS em duas linhas: Trocar etapa e Escrever; Atribuir, Terceiro e Editar (em azul).
- Botão **Terceiro**: escolher a empresa sem passar pelo Editar OS. Com equipe interna, avisa que
  a equipe passa a ser "Terceiro". Com terceiro, o botão mostra o nome. O cadastro é lido uma vez
  por sessão, não a cada OS aberta.
- "Falta escolher…" no Trocar etapa e no Triar some quando a pessoa preenche.
- O pé fixo do Triar e do Editar OS não deixa mais conteúdo aparecer por baixo.
- Manual passo a passo para Gestor e Admin: `docs/Manual_Serv3.pdf`.

## 2026-12-18 (revisão semanal: a auditoria passa a dizer quem e qual OS)

- Encerrar, "Ainda pendente" e "Ver depois" pelo link da revisão semanal gravavam em `auditLogs` ator "sistema", entidade "unknown"
  e nenhuma OS: a chamada usava `actorEmail`/`targetId`/`details`, que o `writeAuditLog` não lê.
  Agora gravam quem respondeu, a OS, o status anterior, a resposta e o status novo, com a origem
  `link-da-revisao` em `metadata`. As outras chamadas de `writeAuditLog` foram conferidas: nenhuma
  tinha o mesmo defeito. Os registros antigos não são corrigidos; o autor de cada resposta
  está na própria OS (`revisaoRespondidaPor`, só a última).
- `revisao-semanal.mjs` confere o registro ao encerrar e ao adiar (vermelho antes: 12 de 34).

## 2026-12-18 (Financeiro: abrir o anexo dentro do modal)

- O nome do anexo nos modais de Orçado e Realizado vira link e abre o arquivo no visualizador
  (antes não havia como ver o PDF da nota). O arquivo que acabou de subir abre da cópia local até
  o Salvar, porque o servidor só entrega o que já está citado na OS.
- O visualizador de anexo passou a ser um `<dialog>` modal: abre POR CIMA do modal do Financeiro
  (antes ficava atrás, sem clique) e o Esc fecha só ele. Nome de arquivo longo não alarga o modal.
- E2E do Financeiro cobre abrir o anexo por cima do modal e o Esc fechando só o visualizador
  (vermelho com o visualizador antigo).

## 2026-12-17 (endereço por caminho e ajustes de texto)

- **As telas da equipe ganham caminho próprio**: `/inicio`, `/gestao`, `/financeiro`, `/indicadores`,
  `/triagem`, `/terceiros`, `/catalogo`, `/configuracoes` (o resto segue na query: `/gestao?os=OS-0287`).
  Recarregar mantém a tela, o link copiado leva à mesma tela e o Voltar/Avançar do navegador troca
  de tela. `?view=…` antigo (favoritos, e-mails de resumo com `?view=home`) é traduzido no boot;
  as páginas públicas (`?tracking=`, `?acompanhar=`, `?avaliar=`, `?confirmar=`, "Abrir chamado")
  não mudam. A tela deixa de vir do localStorage (a raiz logada vai ao Início). `vercel.json` ganha
  rewrites só desses 8 caminhos para o app (sem catch-all).
- Selo da linha do tempo diz só **"E-mail"**; o compositor perde o "só a equipe vê" (a regra continua
  no servidor). `recebido-de-terceiro-so-equipe.mjs` (cura pelo e-mail real; em produção, ensaio deu 0)
  entra na cadeia de integração.

## 2026-12-17 (correções do dia do deploy)

O push de 17/12 publicou direto em produção (a Vercel publica a `main`, sem prévia). Achados
pelo dono no uso e corrigidos:
- **Convite caindo em "OS não encontrada"**: a tela de acompanhamento era restaurada do
  navegador sem a chave; quem tinha aberto um acompanhamento antes e depois abria o Serv3 (ex.:
  o link do convite) caía nela. `tracking` saiu das telas aceitas da URL e do localStorage.
- **Sair** limpa a OS e o `redirectView` da URL (sessão vencida sem sair continua voltando à OS).
- **Logo** leva ao Início (Minhas solicitações para o Usuario).
- **Busca no topo também no Início e nos Indicadores** ("Abrir OS ou buscar na Gestão": número
  abre a OS; texto abre a Gestão com a busca, `?busca=`); o menu não pula mais entre telas.
- **"Travada" clicável**: abre o Editar OS no campo de classificação; "Marcar goteira" alinhado.
- **Linha do tempo**: e-mail que só a equipe vê agora diz **"E-mail · só a equipe"** (antes
  "Nota interna"); a avaliação do solicitante também deixou de aparecer como nota. Quem vê o quê
  não mudou.
- **Login com Google**: mensagens que dizem o que fazer ("Você entrou como X, que não tem acesso
  liberado no Serv3…", "Já existe um acesso com o e-mail dessa conta Google…"); a recusa 403 não
  grava mais o e-mail em log nem em `emailEvents` (10 rotas; fica só rota + status).
- **Catálogo em duas colunas** a partir de ~1600 px; textos do Financeiro (novidades, "Não
  anexou.", arquivo grande) e `docs/Guia_Financeiro_Serv3.pdf` (passo a passo novo).
- Script read-only `scripts/infra/medir-email-como-nota.mjs`: mede e-mail interno e possível
  e-mail de terceiro na página pública (recuperação antes de 04/12).
- `seguranca`: LIBERA COM RESSALVAS (mensagens de login; ressalvas fechadas). Verificado: tsc, build, vitest 2517, integração de acesso (recusa 22/22, código 136/136, matriz, authz-negativa, segredo-na-url) e E2E completo 279 + 1 lentidão na `gestao-nova` que passou rodando sozinha (40/40).
- **Dados em produção (dono, 17/12):** as curas `corrente-so-equipe` (1.349 entradas em 153 OS) e `encaminhado-so-equipe` (93 entradas em 85 OS) foram aplicadas: e-mails de terceiros na página pública de acompanhamento caíram de 1.028 para 48 (a cura dessas 48 vem num script à parte).

## 2026-12-17 (F3.12: a virada — Início, Novidades, barra lateral e telas antigas fora, cortes de leitura)

- **Entrada nova**: Admin e Gestor entram no **Início** (`src/views/inicio/`): "o que precisa de você" em
  números que abrem a Gestão filtrada (contados pela mesma regra das placas), "Avaliadas como não
  resolvidas", **agenda secundária** Vencidas/Hoje/Esta semana (fuso de Fortaleza; o que venceu hoje
  cedo é Vencida) e o **tempo** (Open-Meteo; <40% linha, 40–89% "Pode chover", ≥90% "Chuva quase
  certa" com gotas paradas sob movimento reduzido; nunca "chovendo"; botão de goteira). O Usuario
  continua em Minhas solicitações. "Início" é o primeiro item do topo.
- **A barra lateral, o menu "Telas antigas", o sino e o modal "O Serv3 está mudando" saíram**; toda
  tela usa a moldura do topo (ADR-037). **Apagados 43 arquivos**: Caixa, Gestão antiga, Hoje, painel
  operacional, sino, `WhatsNewModal`/`releaseNotes`, componentes só deles e 8 specs só das telas
  velhas (inclusive o `lifecycle` legado). A lógica que as telas novas usavam foi antes para
  `src/utils`/`src/hooks` (`recipients`, `classificacao`, `recorte`, `linhaDoPdf`,
  `logicaDaAcao`, `useProximaAcao`, `lerEntrada`).
- **Links e favoritos antigos** passam por um tradutor (`traduzirQueryAntiga`): `?view=inbox&ticketId=`
  → Gestão com a OS aberta; `os-board` → Gestão; `today` → Início; última tela guardada na Caixa →
  Início, sem tela em branco.
- **Novidades** (`src/novidades/`): um quadro por tela na 1ª visita (Admin/Gestor 8, Usuario 2),
  Pular/Esc = visto, "Não mostrar de novo", rever pelo menu do nome; não abre em link direto. "Já vi"
  no navegador, por pessoa. `docs/onde-esta-cada-coisa.md` mapeia antes → agora.
- **Gestão cobre o que só a Caixa fazia** (paridade de 125 ações): **Nova OS** para Admin/Gestor
  (formulário logado; o Gestor só vê as sedes do território), ordenar "Mais paradas/Mais recentes",
  filtros múltiplos **Equipe** e **Responsável** (o responsável vai na URL como código opaco, nunca o
  e-mail), botão **Lista** no compositor, "visita de fornecedor" escondida (confirmar/desmarcar saíram
  com a Hoje); a Gestão lê `placa`, `minhas`, `ordem`, `equipe`, `responsavel` da URL.
  **Locais com repetição** nos Indicadores (Admin/Gestor).
- **Leituras do Firestore** (a virada aumentaria o gasto — estimado 60–130 mil/dia contra 50 mil do
  Spark): catálogo morto do `AppContext` apagado; reconciliação completa 30 min → 2 h; poll pausa
  após 12 min sem interação; contador da Triagem 60 s → 5 min e pausa ocioso; tela da Triagem pausa
  ociosa; catálogo em cache de 5 min na sessão (as telas de edição sempre buscam).
- Decisões do dono registradas no devlog (Etapa continua como placas; parciais cortados; avisos de
  dead-letter sem tela para o Gestor e `gmail-sync` só Admin ficam para depois do deploy).
- `seguranca`: LIBERA (na 1ª passada, COM RESSALVAS — e-mail na URL, corrigido). `auditor`: APROVADO
  COM RESSALVAS (lacunas de teste e o `view=gestao` sumindo da URL, corrigidos). Servidor sem
  mudança (só um comentário). Verificado: tsc, build, vitest 2489, E2E completo 266 + 1 login lento (`financeiro`, que passou rodando sozinho: 19/19 com `gestao-lacunas`).

## 2026-12-16 (F3.11: Minhas solicitações, a tela do solicitante)

- **Minhas solicitações na barra do topo** (`src/views/solicitante/` no lugar do ramo
  `isRequester` do `HomeView`), pelo protótipo aprovado e com o `operacao` antes. Menu do
  Usuario: Minhas solicitações · Indicadores; Sair no menu do nome.
- Três defeitos de hoje, sem campo novo: a etapa aparece com o **nome público** (o mesmo do
  acompanhamento; `getPublicStatusLabel` foi para `src/utils/etapaPublica.ts`), não o status
  interno; **"há N dias" pela entrada na etapa** (a coluna "Atualizado" mostrava a data de
  abertura); o **formulário logado** vem com nome e e-mail do cadastro (e-mail fixo, para a OS
  não virar "só leitura" para quem a abriu) e "Voltar" volta à lista, com confirmação de
  descarte e sem duplo envio. O formulário anônimo não mudou.
- **"Precisa de você"** no topo, só com as OS dele: Validar a entrega e Avaliar (só até 30 dias
  do encerramento — depois o link vence no servidor, e a OS passa a abrir pela leitura).
  Paradas há mais tempo primeiro; filtros múltiplos (Quem abriu, Etapa, Sede se houver mais de
  uma); busca por nº/assunto/local; "em espera até dd/mm" nas suspensas (sem o motivo).
- Regra A5 intacta (chave `?tracking=` só na OS dele; colega em `?acompanhar=`, só leitura),
  provada pelo JSON recebido. Helper de login dos E2E aceita o menu da conta da moldura.
- `docs/onde-esta-cada-coisa.md`: mapa Antes → Agora por papel, para a virada.
- `auditor`: REPROVADO (Avaliar com link vencido) → corrigido pela opção (a) do dono →
  APROVADO COM RESSALVAS (ressalvas fechadas: paridade da regra de 30 dias com o servidor e o
  texto da faixa "só leitura"). Sem `seguranca` (nada em `api/**`). Verificado: tsc, vitest
  2368, E2E completo 236 + 1 falha de login lento que passou rodando sozinha (10/10).

## 2026-12-16 (F3.9 e F3.10: Financeiro e Indicadores remodelados)

- **Financeiro na barra do topo** (`src/views/financeiro/FinanceiroView.tsx` no lugar do
  `FinanceView`), pelo protótipo aprovado; regras de cálculo e gravação as mesmas. Modais no
  `Dialogo`; filtros múltiplos (`MenuDeFiltro`); diferença abaixo do orçado neutra; "em N OS".
  Facilitadores: **Salvar e próxima** (a próxima OS sem aquele lado, na ordem da tela), **J/K**,
  **soltar o PDF na linha** (abre o Realizado numa nota nova, só PDF/foto, um por vez), **busca
  pelo número** (OS-0287/0287/287, por cima dos filtros), número da OS abre a Gestão, **filtros
  lembrados** por pessoa (podados só depois do catálogo; catálogo que falha não poda). O
  `?ticketId=` deixou de valer no Financeiro (medido: 0 links `finance.payment` em produção).
- **Indicadores na barra do topo** (`src/views/indicadores/` no lugar do `KpiView`): "Fila
  agora" e "No período"; seis filtros múltiplos com contagem; seletor de período (clicar troca
  de mês; "+ juntar outro mês"). Saíram o painel de cobrança, "Aguardando pagamento" e "Em
  garantia" (medido: 0 em produção). Os 6 defeitos: fila por equipe, Limpar limpa a Unidade,
  "saíram da fila", "Abertas fora de suspensão", "Carregando" em vez de zeros, "30 dias".
  **7ª correção (dono, 16/12):** a frase do fluxo e o "Ganhou ou perdeu" contam só as OS dentro
  do período (antes, semanas/meses inteiros; discordavam do card na mesma tela) — e o **PDF
  agora soma igual à tela**. Clique num número/barra/nome abre a **Gestão com o recorte**
  (`?recorte=&de=`, até 5000 ids, só o que o servidor já entrega; Usuario sem clique; PDF da
  lista desligado durante o recorte). Filtros lembrados por pessoa. PDF lista os valores de cada
  filtro, quebrando dentro da margem (`api/_lib/reportPdf.js`).
- `auditor`: APROVADO COM RESSALVAS (números iguais aos da tela antiga em 400 OS × 5 períodos,
  fora a frase do fluxo); ressalvas resolvidas (PDF = tela, testes dos 22 mutantes que
  sobreviviam, poda só com catálogo). Sem `seguranca` (servidor só formatação do PDF; o
  recorte só filtra o que já chegou). Verificado: tsc, build, vitest 2349, E2E completo 226 + 1 flaky de login (`access-scope`) + 1 pulado.

## 2026-12-15 (F3.8: Configurações remodeladas e a regra de território "por região")

- **Configurações na barra do topo** (`src/views/configuracoes/`, um arquivo por aba no lugar do
  `SettingsView` de 2.055 linhas): Acessos · Território · Comunicação · Prioridades ·
  Integrações · Auditoria. O Gestor vê só Território. Auditoria virou aba só do Admin
  (`?view=audit-logs` e `email-health` abrem a aba certa); o Catálogo saiu (tela própria);
  "Quem autoriza" foi para Comunicação, só Admin — também no servidor. Território pelo
  protótipo aprovado (modal único de sede/região, código da sede obrigatório, "Quem passa a
  ver"). Saíram `SettingsView`, `UsersView`, `AuditLogsView`, `EmailHealthView` e
  `FeedbackBanner`.
- **Regra "por região" (decisão do dono de 04/12) com a intenção EXPLÍCITA no cadastro**
  (`regioesInteiras`): cada região é "inteira (inclui sedes futuras)" ou "só estas sedes".
  Campo ausente = regra de antes (sem migração). Uma regra só (`buildAllowedScope` →
  `canUserAccessTicket`), usada também pelos avisos de OS nova, resumo de visitas e alerta de
  falta (antes comparavam texto cru). Sede marcada que não existe não abre região
  (fail-closed); a sede vale sobre a região escrita na OS; desativar não muda acesso; tipo
  errado fecha; Gestor só cria sede em região que tem inteira.
- **BN = território compartilhado (dono, 15/12):** quem tem uma das duas BN vê e é avisado das
  OS das duas (`fecharPorCodigo`). Código de sede repetido passa a ser RECUSADO (409) para Admin
  e Gestor, com a BN como única exceção, numa transação com reserva `siteCodes/c_<código>`.
- `/api/users` resolve e recusa marcas que não casam (400 com `naoResolvidas`); a aba Acessos
  mostra essas marcas e o "Tirar". Backfill antigo não converte cadastro de tipo errado.
- **Antes do deploy (dono):** rodar `node scripts/infra/medir-papeis-e-claims.mjs` em produção —
  quem ganha/perde acesso (a BN pode dar ganho, esperado), OS sede×região inconsistentes,
  marcas que não casam, tipo errado e códigos de sede repetidos fora a BN (corrigir antes).
- `seguranca`: casos antes; BLOQUEOU pela BN; LIBERA COM RESSALVAS depois da decisão (pendência
  baixa: a exceção da BN é pelo código, então o Admin criar uma 3ª sede "BN" a juntaria).
  `auditor`: APROVADO COM RESSALVAS (duas rodadas; propriedade tela × servidor em 20.000
  cadastros sem divergência). Verificado: tsc, build, vitest 2295, integração
  `territorio-por-regiao` 119 + vizinhas, E2E completo 192 (antes da última rodada) e, no fim,
  `configuracoes` + `catalogo` + `triagem` 25 + 1 flaky de carga.

## 2026-12-15 (F3.7: Catálogo técnico como tela própria; protótipos do Financeiro e dos Indicadores)

- **Tela Catálogo** (`src/views/catalogo/`) na barra do topo, entre Terceiros e Configurações,
  para Admin e Gestor (mesmas flags da aba antiga; o servidor `api/catalog.js` não mudou).
  Serviços agrupados por macroserviço, filtro múltiplo por macroserviço, busca no topo com
  "parecidos" antes de criar; criar/editar em modal (com Excluir; 409 oferece "Desativar em vez
  disso"); desativar serviço na hora com Desfazer (8 s), macroserviço com confirmação;
  reativar serviço de macro desativado reativa o macro (o aviso diz se só o macro voltou).
  Materiais escondidos, mas preservados ao editar/desativar (`code`, `suggestedMaterialIds`,
  `active` voltam inteiros). Ação durante outra gravação não some calada ("Espere…").
- Aviso do protótipo corrigido: renomear um macroserviço NÃO muda as OS já classificadas
  (elas guardam o nome de quando foram classificadas).
- A aba "Catálogo técnico" de Configurações continua até a F3.8. Achado para lá: editar nela um
  item desativado o reativa sem aviso (não manda `active`).
- `auditor`: APROVADO COM RESSALVAS (duas rodadas; restam duas lacunas pequenas de teste).
  Verificado: tsc, build, vitest 2183, E2E completo 185 + 1 flaky de carga; depois das
  correções, `catalogo` 5/5.
- **Protótipos aprovados pelo dono:** `.impeccable/prototipo/financeiro.html` e
  `indicadores.html` (F3.9/F3.10), com as decisões e os facilitadores do devlog de 15/12.
  **Regra do dono: todo filtro é de múltipla escolha.**
- **Medição** `scripts/infra/medir-legado-fin-ind.mjs` (só leitura), rodada em produção:
  `finance.payment` na fila 0, "Aguardando pagamento" 0, garantia 0, "Aguardando aprovação da
  manutenção" 1 — sai o `ticketId` do Financeiro e saem pagamento e garantia dos Indicadores.

## 2026-12-14 (F3.6: a Triagem — fila de e-mails soltos como tela própria)

- **Tela Triagem** (`src/views/triagem/`) na barra do topo, para Admin e Gestor, com o número
  de pendentes numa plaquinha ("300+" se a fila passa do teto). Fila + leitura como no
  protótipo; Vincular (OS sugeridas + busca), Criar OS (só a sede) e Descartar em modal; 409 de
  outra pessoa com "Fechar e ir para a próxima"; corpo do e-mail só como texto; celular alterna
  fila e mensagem. A faixa da Caixa continua até a F3.12.
- **Servidor (`api/mail.js`, `?route=dropped-inbound`):** UMA regra de visibilidade
  (`pendentesVisiveis`) para lista, contador (`contar=1`), OS candidatas (`candidatas=`, ≤ 5,
  escopo antes do corte, só `{id, subject, sede, etapa}`) e a rota NOVA de anexo
  (`item=&anexo=`, achado pelo id, prefixo conferido, tipo permitido, 404 uniforme). GET com
  `threadId`, `deletedTicketId` e anexos só como metadados; `Cache-Control: private, no-store`.
- **D2 corrigido:** a fila buscava as 60 mais novas e só depois tirava as resolvidas — pendente
  antigo sumia. Agora busca os pendentes (teto 300, `truncado`).
- **Território onde faltava:** a lápide de OS apagada grava região/sede e o e-mail que responde
  a ela obedece ao território (os antigos, sem território, só o Admin vê); vincular não arrasta
  irmãs da conversa de outro território; mensagem que cita OS inexistente é recusada ao Gestor
  também no POST (fail-closed); ids validados.
- Anexo com ".." no nome volta a aparecer; e-mail sem assunto vira OS "(sem assunto)" (antes
  dava "sede não existe").
- `seguranca`: casos de ataque ANTES (29) e LIBERA na versão final. `auditor`: APROVADO COM
  RESSALVAS. Pendências: o `criar` não é atômico (duas pessoas ao mesmo tempo podem criar duas
  OS — anterior; decidir antes de publicar); anexos de `attachments/dropped/` ficam órfãos no
  bucket; o número do menu pode ficar velho por até 60 s numa corrida rara. Verificado: tsc,
  build, vitest 2174, integração `triagem-fila` 62 (+ vizinhas), E2E completo da versão
  integrada 179 + 3 flaky de carga; depois das correções, `triagem` + `moldura` 18/18.

## 2026-12-14 (F3.5: o Triar — aceitar a OS com ambiente e andar estruturados)

- **Ação `aceitar`** (`POST /api/tickets?route=acao`, Admin/Gestor): equipe (lida de `teams`),
  urgência, ambientes e andar OBRIGATÓRIOS; detalhe opcional (obrigatório com "Outro");
  terceiros só com equipe externa (ids de `vendors`, e-mail só do cadastro); classificação,
  data e motivo opcionais; aviso ao solicitante só com `avisar: true`. Uma transação: status
  Em análise, responsável = quem aceita (do cadastro), campos novos `ambientes`, `andar` e
  `ambienteDoPalpite` (calculado no servidor). A linha pública "Triagem concluída…" sai como
  "Sistema" e só com vocabulário do servidor — sem o detalhe nem o motivo.
- **Ação `corrigir-local`** para corrigir ambiente/andar depois do aceite (entrada interna
  "Local corrigido"); o "Editar OS" usa.
- **Guarda G:** sair de Nova OS só pelo aceite ou pelo cancelamento — a `trocar-etapa` responde
  409 `use-aceitar` e o PATCH perdeu a exceção que o aceite da Caixa usava (`use-a-acao`).
  Exceção aceita: a revisão semanal ainda encerra uma Nova OS (é encerramento, não aceite).
- **Vocabulário compartilhado** `api/_lib/localDaOs.js` (tela e servidor): 31 ambientes na
  ordem da frequência medida (com Coordenação, Área técnica, Calçada, Sede inteira e Outro),
  andares Térreo…20º + Vários + Não informado ("Não se aplica" automático), o palpite do
  assunto (forte pré-marca, fraco só sugere; "sala" é fraco) e `nomeDaOs`.
- **Tela:** modal Triar (tecla T; o assunto com o trecho do palpite destacado como texto),
  Andar sem padrão pré-marcado de propósito; lista da Gestão com a coluna "Nome da OS"
  (Sede - Ambiente - Andar - Assunto, só exibição — o `subject` e os e-mails não mudam);
  "N abertas neste local" no painel; Ambiente/Andar no Editar OS; o "Aceitar OS" da Caixa
  leva ao Triar na Gestão. PDF da lista com a coluna "Nome da OS".
- **Detalhe do local** de uma linha, até 200 (o mesmo leitor na ação e no PATCH); o formulário
  público corta em 200. O rótulo avisa que o detalhe é público.
- **Removidos por ficarem órfãos:** `src/views/inbox/responsavelAoAceitar.ts` e seu teste.
- `seguranca`: casos de ataque ANTES (65, viraram `tests/integration/acao-aceitar.mjs`) e
  LIBERA COM RESSALVAS depois (duas rodadas). `auditor`: APROVADO COM RESSALVAS (duas
  rodadas). Abertas, baixas: o formulário público ainda aceita quebra de linha no local (só
  corta o tamanho); esvaziar o detalhe no Triar não apaga o gravado; `ambienteDoPalpite` usa o
  assunto cru (mojibake distorce a métrica). Verificado: tsc, build, vitest 2165, integração
  `acao-aceitar` 233 + `acao-trocar-etapa` 164 + `escrever` 176 + aviso 41 + data 16 + matriz
  20; E2E completo da versão integrada 165 + 4 flaky de carga; depois das correções, os specs
  tocados (Triar, Editar OS, formulário público, Caixa, Gestão) 88/88.

## 2026-12-14 (F3.4: "Editar OS" na Gestão, com a mesma lógica da Caixa)

- **Lógica comum:** o painel de propriedades saiu da Caixa para `src/hooks/propriedadesDaOs.ts`
  (puro) + `usePropriedadesDaOs`, e as duas telas usam o mesmo. Valem a guarda F1 (sem o
  diretório, o terceiro não é gravado) e a entrada "Painel da OS atualizado: …".
- **"Só grava o que a pessoa mexeu" vale agora para TODOS os campos** (antes, só equipe e
  terceiros): a base é o formulário inteiro como foi montado, e um campo só vai ao PATCH se a
  pessoa o mexeu e se ele muda a OS de agora. Dois defeitos achados pelo `auditor` saem juntos:
  numa Nova OS, Salvar sem mexer gravava `priority: ''` por cima do "Trivial" e registrava uma
  mudança de urgência que ninguém fez; e o Salvar desfazia em silêncio o que outra pessoa
  gravou em data, urgência, local, detalhe, classificação ou goteira. Na Caixa os dois já
  existiam.
- **Modal "Editar OS"** (`gestao/ModalEditarOs.tsx`, botão Editar ou tecla P): data de abertura,
  equipe, urgência, local, detalhe, terceiros + e-mail, classificação e goteira. Nenhum campo
  novo; o bloco "Onde" está pronto para receber Ambiente e Andar na F3.5.
- **Criar macroserviço/serviço e cadastrar terceiro (com especialidade nova) sem sair da OS.** O
  409 de terceiro repetido escolhe o existente pelo nome.
- **Removidos por ficarem órfãos:** `src/views/inbox/ticketForms.ts` e `tests/unit/inboxForms.test.ts`.
- `auditor`: REPROVADO na 1ª rodada (os dois defeitos acima), APROVADO COM RESSALVAS depois. Aberto,
  baixo e anterior: na Caixa, depois do ACEITE, um Salvar ainda pode desfazer local/classificação
  gravados por outra pessoa (o aceite pela Caixa é substituído pelo Triar na F3.5); seis mutantes
  vivos são lacunas de teste, com o código certo. `seguranca` não chamado (sem servidor, auth ou
  permissão; o `auditor` concordou). Verificado: tsc, build, vitest 2070, E2E completo 162 passed +
  1 skipped (prints), sem flaky.

## 2026-12-14 (F3.3: o compositor da Gestão edita as cópias)

- **Cópias (CC) editáveis** no modo Solicitante do compositor da Gestão nova: colar vários
  endereços (os inválidos ficam no campo dizendo qual), tirar pelo ×, teto de 10 avisado antes
  de qualquer gravação. As cópias são da OS: o PATCH só sai se mudou e antes da resposta; se
  falha, nada é escrito e nenhum e-mail sai.
- **Grava-se a diferença, não a lista** (`aplicarMexida` em `hooks/compositorDaOs.ts`): o que a
  pessoa pôs e tirou é aplicado sobre as cópias ATUAIS da OS. Antes, uma cópia que outra pessoa
  tirou voltava com o rascunho velho (ressalva R1 do `seguranca`). A Caixa usa a mesma regra e,
  depois de gravar, só alinha a tela se ainda está na mesma OS, sem pisar no que a pessoa mexeu
  com o envio no ar (achado P1 do `auditor`).
- **Sugestões da sede** ("costumam entrar nesta sede", um clique) e **@menção** do diretório.
  Na Gestão nova a @menção só põe em cópia no modo Solicitante; na nota interna fica só o
  `@Nome` no texto (R2 do `seguranca`).
- **Pendências da F2.1c:** o modo volta para Nota interna depois de enviar (só na Gestão nova);
  o erro do envio da OS A aparece na OS B com "Voltar à OS-A"; mensagem só com anexo envia.
- `seguranca`: LIBERA COM RESSALVAS (R1 e R2 corrigidas). `auditor`: APROVADO COM RESSALVAS
  (13 de 16 mutantes mortos; os 3 vivos são equivalentes ou lacuna pequena; P1 corrigido e
  conferido por sonda E2E dos dois cenários). Ressalvas baixas abertas: cópia tirada com o envio
  no ar é ignorada (a tela mostra a verdade); mudança alheia nos segundos da subida de anexos
  ainda pode ser desfeita (limite do PATCH de lista inteira); duas falhas seguidas em OS
  diferentes mostram só o último aviso; o 400 `copias-invalidas` ainda diz "verifique a conexão"
  (o `updateTicket` só devolve true/false). Verificado: tsc, build, vitest 2037 (4 de tempo em
  `inboundBody`, sozinho 121/121), E2E completo 147 passed + 2 flaky de ambiente, e os specs da
  Caixa e das cópias 35/35 depois da correção do P1.

## 2026-12-11 (F3.2: o painel da OS herda o que só a Caixa fazia)

- **Anexos (N)** no painel da Gestão abre o visualizador com todos os anexos da OS. O
  mapeamento virou função pura única (`src/utils/anexosDaOs.ts`), usada também pela Caixa.
  OS sem anexo não mostra o controle.
- **Menu "⋯"** no cabeçalho do painel (`gestao/MenuDaOs.tsx`): "Ver como o solicitante vê"
  (abre `/?tracking=` em nova aba, `noopener,noreferrer`) e, **só para o Admin**, "Excluir OS"
  (`gestao/ModalExcluirOs.tsx`: foco inicial no Cancelar, um DELETE só, erro mantém o
  diálogo aberto). Ao excluir: painel fecha, `?os=` sai, o rascunho daquela OS é descartado,
  a lista recarrega por completo e o aviso some ao abrir outra OS.
- **Duplicar OS não foi portado** (cortado pelo dono por medição). O local recorrente (C4)
  ficou para a F3.5, junto com ambiente e andar estruturados.
- **Saem da Gestão os últimos componentes visuais antigos:** o corpo da mensagem
  (`gestao/CorpoDaMensagem.tsx`, mesmo comportamento da conversa citada) e o aviso de teto
  (o limiar agora vem de `AVISAR_DO_TETO_A_PARTIR_DE`, em `useEscrever.ts`).
- **Corrida na lista (`AppContext.tsx`):** um refresh silencioso (poll de 30 s ou `focus`) que
  começava durante uma carga completa a descartava; o delta não traz exclusões e a OS apagada
  voltava à lista, com `ticketsLoading` preso. Agora o silencioso desiste enquanto houver
  completa no ar, por até 60 s (o `fetch` da lista não tem prazo). Efeito lateral: o login faz
  uma carga só, e não duas.
- **Teste novo de autorização:** Gestor e Usuario recebem 403 no `DELETE /api/tickets` e a OS
  continua existindo; o Admin exclui (controle). Mutante com a guarda alargada para Gestor pego.
- `seguranca`: LIBERA COM RESSALVAS (faltava o 403 por papel, agora coberto; o `url` legado
  do anexo não tem checagem de esquema — anterior, não explorável hoje). `auditor`: APROVADO
  COM RESSALVAS, duas rodadas (corrida achada e corrigida; testes do rascunho e da borda
  incorporados). Ressalvas abertas, baixas: se a carga completa depois de excluir FALHAR, a
  OS apagada fica na lista até a reconciliação (já era assim); completa pendurada além de 60 s
  pode deixar "Carregando…" num recorte vazio. Verificado: lint, build, vitest 2020/2020,
  E2E completo 135 passed + 1 skipped + 4 flaky (rodada lenta; os quatro passaram de primeira
  na re-rodada), `authz-negativa` 35/35.

## 2026-12-11 (F3.1: a navegação vai para uma barra no topo)

- **Moldura nova** (`src/components/sv/Moldura.tsx`, ADR-037): marca, busca da tela, menu de
  telas, botão de tema (Claro/Escuro num clique) e, à direita, o nome de quem está logado,
  que abre papel, "Telas antigas" e Sair. **Sem sino** (cortado por medição: 1 clique em 60
  dias).
- **Escolhida por tela:** Gestão e Terceiros usam a barra do topo; as outras telas continuam
  com a lateral até serem remodeladas. Nada é publicado antes da virada (F3.12), então a
  mistura só existe em desenvolvimento. Na lateral, "Gestão (nova)" virou "Gestão".
- **Menu por papel com as mesmas permissões da lateral**: Admin/Gestor veem Gestão ·
  Financeiro · Indicadores · Terceiros · Configurações; Usuario, Minhas solicitações ·
  Indicadores. As regras de acesso não mudaram.
- **"Telas antigas"** (Caixa, Gestão de OS, Hoje, Auditoria, cada uma só para quem tem
  acesso) no menu do nome: o caminho para elas até a virada. Sai na F3.12.
- **A busca da Gestão e a do Terceiros sobem para o topo** com o mesmo comportamento (Ctrl K,
  Enter abre a 1ª linha, Esc). Visualizador de anexos, carregando e tela de erro no visual novo.
- **Testes:** `tests/moldura.e2e.spec.ts` (novo) e `tests/e2e/navegar.ts`, que acha cada tela
  pela lateral, pelo topo ou pelas "Telas antigas"; `smoke`, `acessibilidade`,
  `largura-da-tela` e `gestao-nova` ajustados sem perder o que provam.
- `auditor`: APROVADO COM RESSALVAS. A1 (o `irPara` não esperava a barra e travava 3 min num
  recarregamento) corrigido. Aceitas: o foco do teclado vai ao início da página ao trocar de
  barra (some na F3.12); a busca do Terceiros a 390 px fica visível com a ficha aberta, como no
  protótipo. `seguranca` não chamado: acesso e Sair não mudaram (o `auditor` concordou).
  Verificado: lint, build, vitest 2015/2015, E2E completo (19 specs) 124 passed + 1 flaky
  (`inbox-stage-change`, conhecido); depois da correção do A1, rodada a frio sem retry dos
  specs afetados 59/60 (a falha, no compositor da Gestão, passou 6/6 repetida).
  ⚠️ `loginWithPassword` espera o "Sair" da lateral: quando a Gestão virar a entrada (F3.12),
  ele precisa achar o da moldura.

## 2026-12-10 (E-mail F2.2b-1: a resposta ao solicitante sai pelo servidor)

- **O e-mail da resposta nasce no servidor.** A ação `escrever` (modo `solicitante`) grava a
  resposta e, NA MESMA TRANSAÇÃO, o item `emailOutbox/<OS>__<chave>` (tipo
  `ticket.reply.requester`), só com referências (chave, autor do token). O despacho
  (`api/_lib/respostaAoSolicitante.js`) relê a OS e a entrada e monta To, Cc, título, corpo e
  anexos. A Caixa e a Conversa da Gestão só pedem a entrega pela chave; se a aba fechar, o
  worker entrega. `notifyTicketPublicReply` (o e-mail montado no navegador) saiu.
- **O e-mail não mudou.** `tests/integration/ouro-resposta-ao-solicitante.mjs` gravou o que o
  fluxo antigo mandava e o novo produz o mesmo. Única diferença deliberada: resposta só com
  anexo leva o texto gravado ("Mensagem enviada com anexo." + a lista).
- **Limite de 20 respostas ao solicitante por pessoa em 10 min** (decisão do dono): 429
  `limite-de-respostas`, nada gravado, a tela mantém o texto.
- **Anexo vai pelo papel de quem ESCREVEU**, não de quem entrega (cron incluído).
- **Reabrir e-mail financeiro que esgotou as tentativas: só o Admin.**
- **Cópias da OS inválidas são recusadas** no PATCH (400 `copias-invalidas`: até 10, um
  endereço limpo por item), não mais "consertadas". A Caixa diz o motivo antes de tentar.
- **Aba velha:** o pedido livre da resposta que já está na fila não manda nada (`pelo-servidor`).
  Todo envio livre de quem está logado deixa `email.send.legado` na auditoria (sem o texto):
  é o que mede quando a F2.2b-3 pode fechar o modo livre. ⚠️ O `trigger` da trilha é o que
  o pedido DECLARA: para separar aba velha de abuso, cruzar `uid`, data e `emailLogs`.
- **Defeito antigo curado:** mensagem do solicitante pela página de acompanhamento não abria
  "revisar mensagem" (não carimbava `lastInboundAt`).
- **Carimbo de saída** da resposta entregue atrasada é a hora em que foi escrita, e nunca
  anda para trás.
- **Decisão do dono:** arquivo da pasta interna numa resposta ao solicitante continua aceito.
- **Ainda aberto:** o `route=send` livre continua aceitando Gestor/Admin (o C13 só fecha na
  F2.2b-3). Pendente antes de chamar de publicado: conferir no preview a entrega imediata.
- `seguranca`: LIBERA COM RESSALVAS (relay aberto até a F2.2b-3; 403 em vez de 404 na entrega
  fora do escopo, antigo; risco da pasta interna anotado). `auditor`: REPROVADO na 1ª rodada
  (fila suja entre testes, carimbo sem teste, 11+ cópias culpando a conexão) e APROVADO COM
  RESSALVAS depois das correções (22 de 23 mutantes pegos; o vivo é equivalente). Verificado:
  integração script a script 47/48 (o 48º é a queda do libuv na saída de
  `envio-publico-de-criacao`, anterior a esta etapa), vitest 2015, build, E2E 60/60 com o spec
  novo `resposta-ao-solicitante.e2e.spec.ts` (fluxo sem stub do envio).

## 2026-12-09 (E-mail F2.2b-2: a nova OS manda os seus e-mails pela fila)

- **Decisão do dono: tudo num deploy só.** A contenção do relay (`ad66a18`, branch
  `fix/contencao-envio-publico`) foi juntada na main (`ad4f46a`) em vez de publicada sozinha;
  na junção ficou a trava de papel da main (Admin e Gestor; o Diretor já está aposentado).
- **A OS do formulário nasce com os seus dois e-mails na fila.** O `POST /api/tickets` grava,
  num lote só, a OS e os itens `nova-os-solicitante` e `nova-os-triagem` (tipos
  `ticket.created.requester`/`.triage`) e responde; a entrega roda depois, no mesmo processo
  (`waitUntil` do `@vercel/functions`, instalado com autorização do dono), com orçamento de
  40 s — o que sobrar fica para o worker. O formulário não chama mais `route=send`
  (`notifyTicketCreated` saiu). A duplicação do painel continua sem avisar ninguém.
- **O e-mail não mudou.** `tests/integration/ouro-confirmacao-de-nova-os.mjs` gravou, com o
  fluxo antigo, tudo o que sai (To, Cc, assunto, corpo, anexo, conversa, eventos, histórico)
  e o fluxo novo produz o mesmo.
- **Aba antiga** que ainda pede a confirmação pelo caminho público: `200 na-fila`, nada sai.
- **Até 10 interessados** na abertura (decisão do dono): o servidor recusa com 400 e o
  formulário avisa antes.
- **Entrega atrasada** (Gmail fora na criação): sai igual, sem a janela de 10 min, e não
  fecha a "revisar mensagem" de quem respondeu por e-mail enquanto esperava.
- `seguranca`: LIBERA COM RESSALVAS (16/17 ataques; o que faltou era defeito do script).
  `auditor`: APROVADO COM RESSALVAS (mutantes pegos). **Pendente antes de chamar de publicado:
  conferir no preview que os dois itens viram `sent` em segundos, sem o worker** — o
  `waitUntil` só existe na Vercel. Verificado: integração 1526/0, vitest 2014, build, E2E do
  formulário 10/10.

## 2026-12-09 (Gestão nova: atalhos 1–6 no modal de etapa)

- **Decisões do dono sobre as dúvidas da F2.1e:** "Concluir" continua pedindo a confirmação
  do aviso (não grava num clique); editar uma ação já vencida continua exigindo data futura
  (como o modal novo já faz); e os atalhos numéricos entram.
- **Atalhos 1–6 no Trocar etapa** (`destinosDaEtapa.ts` `etapaDoAtalho`): o número é a
  posição FIXA da etapa no fluxo — 1 Nova OS … 6 Em execução, em qualquer OS —, não a do
  botão, que muda com a etapa atual. Concluir e Cancelar não têm número. O dígito escolhe
  como o clique (grava ou abre a confirmação); dentro de um campo, é texto. O número aparece
  no botão e vai no `aria-keyshortcuts`.
- `auditor`: APROVADO (dígito com o modal fechado, durante a gravação, reabrindo, com o foco
  no X e com Ctrl; mutantes "sem guarda de campo" e "listener desligado" vermelhos no E2E).
  Verificado: vitest 2016, build, 59/59 nos specs da Gestão e da Caixa.

## 2026-12-09 (Gestão nova, F2.1e: modais novos, pulo sem motivo e Goteira)

- **Decisão do dono: na Gestão nova, nada antigo.** As três ações do painel ganharam modais
  próprios no visual Sinalização de Obra (`src/components/sv/Dialogo.tsx`, `<dialog>`
  nativo) e deixaram de abrir os da Gestão antiga. Desenho a partir da leitura de custo do
  `operacao` (trocar etapa é 85% das ações de Gestor):
  - **Trocar etapa** (`gestao/ModalTrocarEtapa.tsx`, `destinosDaEtapa.ts`): destinos como
    botões; "Avançar → seguinte" com o foco e "Concluir" em destaque; destino que não pede
    nada grava no clique — E, Enter avança uma casa. Destino que avisa o solicitante sempre
    abre a confirmação. Motivo só quando o servidor exige; data recolhida em "hoje · mudar".
  - **Atribuir** (`ModalAtribuir.tsx`, `hooks/useResponsavelDaOs.ts`): nomes como botões, "Eu"
    primeiro, o clique grava; tecla A; "Assumir" de 1 clique na placa "Sem responsável".
  - **Quando anda** (`ModalQuandoAnda.tsx`, `agenda/logicaDaAcao.ts`): nunca sugere nem aceita
    data no passado (o "Hoje 14h" criava ação já vencida depois das 14h) e a suspensão vem sem
    motivo pré-marcado (inflava "Aguardando material"). O editor antigo das outras telas ainda
    tem os dois defeitos.
  - **Defeito do modal antigo**: o foco inicial caía no X, e E+Enter fechava em vez de agir.
- **OS encerrada no painel**: no lugar do "Quando anda", a linha "Como fechou" (data e
  avaliação, ou data e motivo do cancelamento); ações Escrever e Reabrir (Reabrir vira a
  principal quando o solicitante disse que não resolveu); sem Atribuir e sem goteira.
- **Pular etapa adiante não exige mais motivo** (decisão do dono; `motivoExigido`, no
  servidor): o pulo é o caminho comum — 75% das saídas de Em análise foram direto a
  Encerrada (ago/2026) — e o motivo ali virava "serviço feito". Voltar, cancelar e reabrir
  continuam exigindo. A Caixa passou a seguir a mesma regra (antes exigia sempre).
- **"Água" virou "Goteira"** em toda a interface do campo `waterIssue` (Gestão nova e antiga,
  Hoje, recorrência, cabeçalho do PDF). O campo e a chave do filtro não mudaram. Marcada, a
  goteira é uma placa azul que desmarca; solta, uma ação discreta "Marcar goteira".
- Ressalva do `seguranca` consertada antes do commit: o "Como fechou" lia o motivo do
  cancelamento do TEXTO do histórico, e uma resposta por e-mail com o texto certo o forjava;
  agora lê só o campo `motivo`, que só a ação do servidor grava.
- Ressalva do `auditor` consertada antes do commit: Esc, Esc com a gravação no ar fechava o
  modal à força (o Chrome fecha no 2º Esc mesmo com o `cancel` barrado) e a recusa do servidor
  sumia sem frase na tela; agora o `Dialogo` reabre enquanto grava. Teste E2E novo, vermelho
  sem a correção. ⚠️ Teste desse caso não pode ler a página entre os dois Esc: qualquer
  `evaluate`/`count` do Playwright dá ativação de usuário e o 2º Esc deixa de fechar.
- Revisões: `seguranca` LIBERA COM RESSALVAS (ressalva corrigida); `auditor` APROVADO COM
  RESSALVAS e, depois da correção, APROVADO no recorte Dialogo e modais. Verificado: vitest
  2014, build, suíte completa no emulador (1478 checks de integração e 105 E2E, antes das duas
  correções) e 56/56 nos specs da Gestão e da Caixa depois delas.

## 2026-12-08 (Gestão nova, F2.1d: ações do painel, água e PDF da lista)

- **O painel da OS age** (`src/views/gestao/PainelDaOs.tsx`): "Trocar etapa" (primária),
  "Escrever" (foca o compositor) e "Atribuir", mais "combinar"/"mudar" no Quando anda. Abrem
  os MESMOS modais da Gestão antiga (`views/osboard/`), como o dono decidiu (modal, não a
  gaveta do protótipo). OS que sumiu da lista não tem ação. Tecla E abre a troca de etapa;
  com modal aberto, J/K/E/R/Esc da lista ficam mudos e o foco volta ao botão ao fechar.
- **Água como botão** (`aria-pressed`) na linha e no painel, num gancho só para as duas
  Gestões (`src/hooks/useAlternarAgua.ts`, saiu da `OsBoardView`): mesmo PATCH `waterIssue`,
  mesma entrada no histórico, um clique por vez por OS. A gota da linha não seleciona a OS.
  Em OS encerrada o título avisa que ela fica fora do aviso de chuva.
- **"PDF da lista" na Gestão nova**: as OS da tela, na ordem da tela; a linha do papel é uma
  função comum às duas Gestões (`src/views/osboard/linhaDoPdf.ts`). O cabeçalho
  (`descreverRecorte`) passou a dizer Suspensas, Sem responsável, Minhas e a ordem da fila.
  Com busca, só a busca vai ao papel. Botão desligado com a lista vazia.
- **Defeitos de antes consertados de passagem**: a Gestão antiga não mandava `suspensas` e o
  papel das suspensas dizia "Sem filtros — fila completa"; dois testes de
  `exportar-lista-da-gestao` estavam quebrados desde set/2026 (`<select>` virou
  `FiltroMultiplo`) sem ninguém ver, porque o spec não estava no `test:e2e:ci` — corrigidos e
  incluídos na suíte.
- **Motivo da troca de etapa só quando o servidor exige** (voltar, pular, cancelar, reabrir):
  o `EtapaModal` usa a mesma `motivoExigido` da ação. Vale nas duas Gestões; a Caixa ainda
  pede sempre.
- Ressalvas do auditor consertadas antes do commit: PDF de zero OS; "Inclui encerradas" no
  papel de placas que nunca as mostram; responsável só com e-mail saía "—" no papel (agora
  sai o e-mail, também na antiga); título da água prometia o aviso de chuva em OS encerrada;
  modal de OS que sumiu reabria sozinho se ela voltasse.
- Revisões: seguranca LIBERA COM RESSALVAS (anteriores à fatia: PDF da lista sem registro na
  auditoria, cabeçalho sem teto de texto, `filtros: null` → 500); auditor APROVADO COM
  RESSALVAS na 1ª rodada e APROVADO na 2ª, com as cinco acima e o `test:e2e:ui` (que ficara
  sem o spec do PDF) corrigidos.

## 2026-12-08 (Gestão nova, F2.1c: o compositor e a linha do tempo nova)

- **O painel da OS escreve** (`src/views/gestao/CompositorDaOs.tsx`): compositor no rodapé
  com Nota interna (padrão, amarela) e Solicitante (azul, só Admin/Gestor), sem a aba
  Diretoria. O "para onde vai" fica sempre à vista, colado no botão, e é só leitura ("Não sai
  do Serv3 · só a equipe vê" / "Vai por e-mail para X, com cópia para …"). Anexos em chips,
  teto de texto, Ctrl+Enter envia, R foca o compositor, Esc no campo só tira o foco.
- **Um caminho só de envio** (`src/hooks/useCompositorDaOs.ts` + `compositorDaOs.ts`): o envio
  saiu de dentro do `ConversaModal` (Gestão antiga) para um hook que o modal e o painel
  dividem — upload → ação `escrever` → `notifyTicketPublicReply`; nota interna sai antes do
  e-mail. O "Aguardo retorno" ficou no modal, com estado próprio (é PATCH, não mensagem).
- **Rascunho por OS, só em memória**, numa guarda que mora na Gestão: sobrevive a J/K e a
  fechar o painel. O envio guarda a OS de onde saiu: resultado, limpeza, aviso e e-mail vão
  para ela, nunca para a OS que está na tela quando a resposta chega. Um envio de cada vez.
- **Linha do tempo nova** (`src/views/gestao/LinhaDoTempo.tsx`): autor · data, etiqueta
  "Nota interna", "→ solicitante" nas respostas da equipe, anexos em chips. A regra de nota
  interna, avaliação e anexos é a mesma da Caixa (`lerEntrada`, extraído do `TicketHistory`);
  a Caixa não muda.
- Defeitos achados pelo auditor e consertados antes do commit: (1) resposta perdida + fechar
  o painel ou ir a outra OS e voltar + reenvio gravava a entrada DUAS vezes — a chave de
  idempotência do `useEscrever` agora é por OS e mora junto do rascunho (a Caixa também
  ganhou: antes descartava a chave ao trocar de OS); (2) 11 anexos subiam todos e ficavam
  órfãos no Storage antes de o servidor recusar — o teto de 10 é conferido antes do upload.
- Revisões: seguranca LIBERA COM RESSALVAS (2 rodadas; aberta só a antiga da F2.2b: o e-mail
  ainda sai do navegador, e "nota interna não manda e-mail" é garantia da tela); auditor
  APROVADO COM RESSALVAS (2 rodadas). Ressalvas abertas: o erro do envio da OS A só aparece
  quando a pessoa volta à A; Caixa e Gestão têm chaves separadas para a mesma OS (reenvio na
  OUTRA tela depois de resposta perdida ainda pode duplicar).
- Verificação: vitest 1988; integração 1478/0; E2E 91/91; mutantes vermelho→verde (do front,
  M1–M8; do Chefe: e-mail seguindo a OS da tela, chave sem a guarda, chave única, teto
  desligado). Visual conferido no app real (emulador), temas official e dark, 1366 e 1024.

## 2026-12-08 (Gestão nova, F2.1b: o painel da OS, só leitura)

- **Selecionar uma OS na Gestão nova abre o painel à direita** (`src/views/gestao/PainelDaOs.tsx`):
  cabeçalho (número, assunto, sede · local · classificação · solicitante), placas (etapa ·
  dias, responsável, Água, Suspensa até, Travada com o motivo), "Quando anda" só para ler
  (mesma precedência da Caixa), "Detalhe da OS" recolhido (abertura, e-mail, **em cópia (CC)**,
  local, classificação, equipe, urgência, terceiros, marcos reais, copiar link) e a linha do
  tempo completa. Nenhum botão de ação: compositor e ações vêm nas F2.1c/d.
- Decisões do dono (08/12): "Abrir na Caixa" fica no cabeçalho, sempre à vista (some quando
  a OS saiu da lista, para não abrir outra no lugar); CCs no detalhe; a linha do tempo
  ganha o visual novo junto com o compositor (F2.1c) — por ora é o `TicketHistory` da Caixa.
- Histórico inteiro na Gestão por um gatilho próprio (`gatilhoDoHistorico.ts`,
  `useHistoricoDaOs.ts`): espera 300 ms, então andar com J/K não pede uma página por OS, e
  NÃO usa o `activeTicketId` do contexto (que cai sozinho em `tickets[0]`). O "carregar
  anteriores" passou a ser o mesmo nas duas telas; a Caixa não muda de comportamento.
- Defeitos achados pelo auditor e consertados antes do commit: a falha de "carregar
  anteriores" aparecia na OS errada; "Abrir na Caixa" de uma OS que saiu da lista abria
  outra; J a partir de uma OS que saiu pulava a 1ª linha.
- O `largura-da-tela` passou a medir também TEXTO cortado (por `Range`), com uma OS de
  textos enormes semeada no teste: antes, texto escondido dentro de uma coluna fixa passava
  verde.
- Revisões: seguranca LIBERA COM RESSALVAS (anteriores, no servidor: falta teste do 403 do
  Gestor em `?historyTicketId=` fora do território, e a rota responde 404 × 403 e revela
  quais números de OS existem); auditor APROVADO COM RESSALVAS (2 rodadas; os 5 mutantes
  plantados ficaram vermelhos). Ressalva aberta: o teste de J rápido depende de tempo e pode
  falhar com a máquina carregada. O flaky da Caixa (`inbox-stage-change:129`) foi medido:
  40/40 na versão anterior e 20/20 nesta com a máquina livre — não é desta mudança.
- Verificação: vitest 1975; integração 1478/0; E2E 79 + 1 flaky (o da Caixa, acima);
  `gestao-nova` + `largura-da-tela` 24/24.

## 2026-12-07 (Gestão nova, F2.1a: a lista)

- **"Gestão (nova)" no menu**, ao lado da antiga (estrangulamento), só para Admin e Gestor.
  É a primeira parte da tela que vai substituir a Gestão e a Caixa: por enquanto só a
  LISTA, no visual novo, seguindo o protótipo aprovado em 02/12. Painel da OS, compositor
  e ações vêm nas F2.1b/c/d. Nada grava no servidor; nenhuma mudança em `api/`.
- Placas com contagem: as seis etapas, Travadas, Suspensas, Água e Sem responsável (que a
  tela Hoje usa); filtros Minhas, Sedes e Concluídas; busca que atravessa as placas e
  inclui encerradas. Lógica pura em `src/views/gestao/fila.ts`, testada sem React.
- **"Sem andamento" é a regra do servidor** (decisão do dono, 07/12): a placa de dias fica
  amarela quando `operationalAttention` diz `sem-progresso` (7 dias sem movimentação), não
  por dias na etapa. O número continua sendo os dias na etapa. O Terceiros tinha copiado a
  regra do protótipo e foi corrigido junto (`src/utils/linhaDaOs.ts`, agora comum).
- OS escolhida na URL (`?os=OS-0123&view=gestao`, `src/navegacao/url.ts`, sem roteador):
  sobrevive ao recarregar e o link copiado abre a mesma OS para quem pode vê-la. O id só
  passa no formato de OS e nunca vai ao servidor.
- Teclado J/K/Enter/Ctrl+K/Esc num hook comum (`useAtalhosDaLista`), que não mexe na lista
  com modal aberto. O auditor provou que o Enter abria a OS que tinha o foco, não a que o
  J/K marcou; consertado aqui e no Terceiros, que tinha o mesmo desenho.
- A Gestão ANTIGA também passou a mandar embora pela URL quem não é Admin/Gestor (antes
  só o desenho da tela a escondia).
- Revisões: seguranca LIBERA COM RESSALVAS (2 rodadas), auditor APROVADO COM RESSALVAS
  (1ª rodada REPROVADA pelo Enter). Ressalva aberta: o conserto do foco no Terceiros não
  foi exercitado no navegador (o seed não tem terceiros).
- Testes: `filaDaGestao.test.ts`, `urlDaOs.test.ts`, `gestao-nova.e2e.spec.ts` (8, com a
  recusa a Usuario e ao Diretor aposentado). O `largura-da-tela` existente pegou a 1ª
  versão vazando pela borda em todas as larguras.
- Testes de integração `corrente-so-equipe` e `encaminhado-so-equipe`: rodavam o script de
  ensaio com `execFileSync`, o socket keep-alive morria no meio e o `fetch` seguinte dava
  ECONNRESET quando o script demorava. Agora assíncrono.

## 2026-12-04 a 07 (sede solta no assunto abre OS; corrente e encaminhamento só para a equipe)

- **Sede citada solta no assunto abre a OS sozinha** ("Vazamento no banheiro Dom Luís",
  sem `[SEDE]`), decisão do dono. `sedesCitadasNoAssunto` (`siteMatch.js`) acha a sede pelo
  código em maiúsculas ou pelo nome. Só entra sede e região ativas, e só quando é
  exatamente uma. Vale só no recebimento: Triagem e reprocessamento continuam como antes.
  A OS ganha uma nota interna dizendo de onde veio a sede.
  ⚠️ Não abre OS quando o e-mail:
  - responde ao próprio Serv3 ou à equipe: a conversa do Gmail tem mensagem ENVIADA
    pela caixa (`conversaTemMensagemEnviada`; se o Gmail falhar, vai para a fila e fica
    um aviso no log). O rodapé do aviso de chuva também conta, e o mesmo vale para o
    corpo que cita um e-mail escrito pela caixa do sistema ("De: SERV3 <…>", "<…>
    escreveu:"; `citaACaixaDoSistema`). Esse caso é a checagem de visita, que não tem
    rodapé, encaminhada numa conversa nova. Conta também o nome de exibição sozinho
    ("De: SERV3", que é como o Outlook mostra remetente conhecido) e os rótulos
    "Remetente:"/"Enviado por:".
    ⚠️ O Message-Id `<os-…>` NÃO serve de sinal. O Gmail API troca o nosso pelo dele
    (`<…@mail.gmail.com>`), conferido pelo dono no "Mostrar original" em 04/12. A 1ª
    versão confiava nele e a trava nunca dispararia em produção. Pelo mesmo motivo, o
    `messageId` que `gmailSend` devolve não é o id real do e-mail;
  - é mensagem de máquina (List-Id, Auto-Submitted, no-reply…);
  - traz colchete que não é sede;
  - é de conversa com irmã pendente ou DESCARTADA na fila.
  Medido em produção: até 45 de 114 e-mails "sem sede" (39%) viram OS, 0 erros. A 1ª
  versão barrava toda resposta e só pegava 2.
- **Corrente citada importada só para a equipe**. `importar-corrente-citada.mjs` gravava
  a conversa anterior ao Serv3 como `customer` público. Quem tinha o link de
  acompanhamento lia nomes, telefones e valores. Agora grava `internal`.
  `scripts/infra/corrente-so-equipe.mjs` cura o passado: ensaio por padrão, `--aplicar`,
  cura o array e a subcoleção e deixa a marca `visibilityChangedBy`.
- **Corpo de e-mail encaminhado só para a equipe** (dono: "Só a equipe").
  `ehEncaminhamento` (`inboundBody.js`) reconhece de quatro formas:
  - assunto cujo 1º prefixo é ENC/Fw/Fwd/RV/TR/WG, inclusive depois de `[SEDE]`;
  - corpo com o marcador que o extrator usa para colar a conversa;
  - corpo que começa com o cabeçalho De:/Enviado: (Outlook sem prefácio);
  - na SAÍDA: o texto que vai para a OS ainda carrega "De:… Assunto:" ou um marcador
    de outra língua. Isso pega o Apple Mail em inglês, o Gmail em alemão e o Outlook
    só-HTML. Efeito colateral: a resposta do Outlook só-HTML também fica interna.
  Com isso, a `c1` da OS nascida de encaminhamento e a resposta encaminhada pelo próprio
  solicitante passam a ser gravadas como `internal`.
  ⚠️ **Triagem**: a fila guarda o corpo já extraído, e o extrator apaga a linha
  "Forwarded message". Por isso a fila passou a gravar `encaminhamento`, decidido no
  e-mail cru, e o "Criar OS" repassa esse campo. Item antigo, sem o campo, fica só com
  a equipe; a fila de produção estava sem pendentes.
- **A recuperação de histórico (`reprocess-inbound`) segue a regra do recebimento**: só
  o solicitante, e sem encaminhamento, sai na página. Antes, tudo o que ela acrescentava
  saía público, inclusive mensagem de fornecedor.
  `scripts/infra/encaminhado-so-equipe.mjs` cura o passado a partir de `ticketInbound` e
  da Triagem. ⚠️ A `c1` só é tocada se veio comprovadamente daquele e-mail (texto igual,
  ou nasceu até 5 min dele): a OS do formulário mantém o texto do solicitante.
  ⚠️ OS da Triagem anterior ao campo: só o assunto e o cabeçalho no topo denunciam o
  encaminhamento. O que só o marcador denunciava não se recupera com o que foi gravado.
  O script imprime quantas OS estão nessa situação.
  ⚠️ Pela Triagem, a cura só enxerga o item que ainda existe em `inboundDropped`, que tem
  `ttlAt` de 120 dias. Se a política de TTL estiver ativa nessa coleção em produção (não
  conferido), OS mais antigas da Triagem ficam fora da cura e da contagem.
- **Recebimento não trava com e-mail hostil** (seguranca, 07/12). Várias regex do
  extrator custavam o quadrado do tamanho do texto, e qualquer remetente pode mandar um
  corpo de 100 KB. A função estourava os 60 s com 100 KB de "Em <" ou de linhas em
  branco. Com 100 K letras levava 10 s, e com um html de "<" sem fecho, 7 s. O detector
  de encaminhamento roda o extrator de novo e dobrava a conta. O marcador de
  encaminhamento no html, criado nesta mesma entrega, passava de 30 s com um html só de
  "-". Assunto e remetente chegavam sem corte e levavam 15–30 s. O detector de devolução
  (`bounce.js`, que roda antes de tudo em toda mensagem com "Undeliverable" no assunto)
  levava 12,8 s com 100 KB de letras no texto e no html (auditor). Mudou:
  - o trecho entre "Em"/"On" e "escreveu"/"wrote" vai até 300 caracteres;
  - o endereço vai até 64 caracteres antes do @ e 255 depois, também nas quatro capturas do
    `bounce.js`, que não aceitam "@" no meio (com "@" seguidos ou pontos depois do endereço,
    ainda levavam 8–11 s);
  - as tags são `<[^<>]*>`;
  - `<style>`/`<script>` são achados por posição;
  - o marcador no html começa em `--`;
  - o assunto é cortado em 2.000 caracteres na entrada (o RFC dá 998 por linha). O
    remetente com mais de 2.000 é DESCARTADO, e a mensagem segue sem remetente. Se cita
    uma OS, vai para a fila como remetente desconhecido. Com `[SEDE]` ou sede solta, nasce
    OS sem solicitante ("Solicitante por e-mail"). Pela conversa, entra como interna.
    Em nenhum caso vira a identidade de outra pessoa.
    ⚠️ Não corte o remetente. A 1ª versão cortava, e o atacante escrevia o e-mail da
    solicitante no nome (`"fulana@… xxxx…" <atacante@…>`). O corte deixava a aspa sem
    fecho e tirava o endereço de verdade, e o Serv3 lia o da solicitante. O DMARC não
    protege, porque autentica só o domínio do endereço. A mensagem entrava na OS em nome
    dela e trocava a cópia da conversa para o atacante (seguranca, I1; o teste prova os
    dois);
  - os marcadores de linha usam `^[^\S\r\n\u2028\u2029]*` no lugar de `^\s*`, e a
    junção do cabeçalho partido usa `[^\n\u2028\u2029]` no lugar de `[^\n]`. O `^` com /m
    também casa depois desses separadores, e 100 KB de "On" + separador levavam 2,5 s
    (auditor).
  ⚠️ Não use `[ \t]` nos marcadores de linha: perde o NBSP, e a citação ou a assinatura
  voltam para a OS. Também não use `[^\S\n]`: o `^` com /m casa depois de `\r`, e
  100 K de `\r` levavam 33 s.
  Medido com as entradas de 100 KB do seguranca e do auditor: todas ficam abaixo de
  0,25 s por função. Os testes travam cada função em 1 s. Comparado com a versão
  anterior, estas saídas mudaram:
  - o html com "<": "a < b" não some mais (melhor);
  - `[image: IMG [1].jpg]` sai inteiro. Antes sobrava ".jpg]" (melhor);
  - só-HTML, por causa do teto de 300 do cabeçalho "Em … escreveu": um "Em" do texto
    da pessoa a mais de 300 caracteres do cabeçalho não corta mais o texto dela
    (melhor). Um cabeçalho de citação com mais de 300 caracteres deixa a citação na OS
    (pior, raro; aceito pelo dono em 07/12).
  Os padrões pré-existentes vinham de mar. e jul./2026.
- Limites aceitos pelo dono:
  - um corpo de formulário com "X de: … Assunto:" fica só com a equipe (erra para o lado
    seguro);
  - um aviso do Serv3 citado depois de passar por um Google Group, que troca o remetente
    por causa do DMARC, não é reconhecido como do sistema;
  - também não é reconhecida a linha "De:" com mais de 160 caracteres antes do endereço.
  Nos dois últimos casos a sede solta ainda pode abrir a OS, mas a checagem da conversa
  no Gmail continua valendo. Pelo mesmo motivo, também não é reconhecida a citação num
  corpo só-HTML com `&nbsp;`, em italiano ("Da:"), com "escribió"/"a écrit" ou com o
  encaminhamento como anexo.
- Também aceitos pelo dono (07/12):
  - endereço com mais de 64 caracteres antes do @, que já é inválido pelo RFC, deixa o
    começo dele no texto da OS. O @ e o domínio sempre saem;
  - na recuperação de histórico (`reprocess-inbound`, só Admin), a mensagem cujo
    remetente foi descartado aparece rotulada com o nome do solicitante. Ela continua
    só com a equipe. O rótulo herdado já existia, mas agora o atacante pode provocá-lo.
- Ressalva do auditor: no aviso de devolução (bounce), endereço fora do RFC (mais de 64
  caracteres antes do @, mais de 255 depois, ou "@" duplo) pode não ser extraído ou sair
  só com o final. O efeito fica só na nota interna da devolução.
- Backlog: `firstEmail`/`EMAIL_RE` (`email.js`) também é quadrático. O corte do
  remetente cobre o caso, mas é a mesma família.
- Medições só de leitura: `medir-fila-sem-sede.mjs` (blocos 6 e 7) e
  `medir-valor-no-email.mjs`. O valor do e-mail no orçamento ficou para depois: em 32
  de 68 OS há 3+ valores no texto.
- Testes: unitários em `siteMatch`, `mailParse`, `inboundBody` e `bounce` (vitest 1949). Na
  integração, três arquivos medem na rota pública:
  - `sede-solta-no-assunto.mjs`;
  - `corrente-so-equipe.mjs`;
  - `encaminhado-so-equipe.mjs`: recebimento, "Criar OS" pela rota da Triagem, cura e
    recuperação, tudo medido na página pública.
- ⚠️ **Depois do deploy, quem tem a credencial roda as duas curas**: ensaio → `--aplicar`
  → ensaio de novo, que deve mostrar 0 OS.

## 2026-12-04 (o que cai na fila "sem sede", medido; dois apelidos novos)

- Script novo `scripts/infra/medir-fila-sem-sede.mjs` (só leitura; sem e-mail, nome,
  assunto nem corpo na saída). Rodado em produção, 120 dias: 175 e-mails sem OS, nenhum
  pendente; 132 "sem sede", dos quais 108 (82%) sem colchete nenhum e só 5 começando com
  código de sede; 97 de remetentes que abrem OS em várias sedes. Conclusão: capturar o
  código sem colchete ou sugerir a sede pelo histórico de quem escreveu NÃO vale o código.
  A correção do romano pegaria 11.
- Apelidos `[UNICHRISTUS]` → ALD (confirmado pelo dono: sempre ALD) e `[PRE JF]` → PJF
  em `SITE_ALIASES`: a triagem tinha posto as 3 de cada exatamente nessas sedes.
- Testes: 4 casos novos em `siteMatch.test.ts` (5 falham sem a mudança). vitest 1794.

## 2026-12-04 (sede em número romano no assunto do e-mail)

- O pessoal passou a escrever `[SUL I]`, `[SUL II]`, `[SUL III]` no assunto. O casamento
  da sede (`api/_lib/siteMatch.js`) entendia "SUL 2" mas não "SUL II": esses e-mails não
  viravam OS e caíam na fila "sem sede". Agora `tightKey` converte um romano de I a X que
  seja a ÚLTIMA palavra, separada das letras ("SUL II", "Sul-II", "PQL III" → sul2, pql3).
  ⚠️ Colado ("SULII") não converte, e códigos feitos de letras romanas (DL, CVU) não viram
  número. Assunto sem colchete/parêntese continua sem sede, como antes.
- Testes: 12 casos novos em `tests/unit/siteMatch.test.ts`; sem a correção, 8 deles falham.
- Verificado: vitest 1790. Até o deploy, o Admin pode pôr "SUL I", "SUL II", "SUL III" como
  apelidos das sedes em Configurações › Território (já funciona sem código novo). Os e-mails
  que já caíram na fila precisam ser resolvidos por lá.

## 2026-12-04 (o papel Diretor e a mensagem à Diretoria saem)

- Medido em produção (04/12, `medir-uso-do-diretor`, rodado pelo dono): 33 cadastros,
  Admin 5, Gestor 9, Usuario 19 e **nenhum Diretor**. O dono mandou tirar o papel e,
  junto, a mensagem à Diretoria. Sobram Admin, Gestor e Usuario.
- **Papel fora da lista não entra** (`api/_lib/authz.js`): dentro de
  `resolveAuthenticatedUser`, papel que não seja exatamente `Admin`, `Gestor` ou `Usuario`
  → 403 "Papel sem acesso." em toda rota autenticada. Sem trim nem normalização: `'diretor'`,
  `'Admin '`, `['Admin']`, `'__proto__'` e campo ausente param ali. ⚠️ Antes, papel
  desconhecido caía no bloco territorial do `ticketAccess` como se fosse Usuario (backlog R2
  da lista × delta, fechado). `canUserAccessTicket` ganhou a 2ª camada.
- Sai todo ramo do Diretor: escopo por designação (`directorIds`/`directorEmails`), ações,
  anexos (leitura de anexo só Admin/Gestor), `route=send`, Saúde do e-mail (só Admin),
  resumo "fim do dia" (só Admin), Indicadores/Financeiro, Hoje, Início, Usuários. O
  `bootstrap-firestore` dava o claim `gestor` ao Diretor e ao "Supervisor" e `user` ao
  Gestor; agora segue `users.js`.
- **Mensagem à Diretoria sai**: modo `diretoria` da ação `escrever` → 400; gatilhos
  `EMAIL-DIRETORIA-*` recusados por prefixo (trim + maiúsculas) ANTES de ler o modelo — há
  modelos gravados em produção com destinatários. Usuario recebe 403 sem registro; Admin/
  Gestor, 400 com registro e autor do cadastro. Saem o seletor de diretores e o modo da
  Caixa e os modelos em Configurações.
- **Campos `directorIds`, `directorEmails`, `directorCcEmails`**: o PATCH recusa qualquer
  presença da chave (inclusive `[]`) com 409 `campo-aposentado` e auditoria; o front deixou
  de mandá-las (o "Aceitar OS" mandava sempre) e as apaga ao ler a OS. Os dados antigos
  ficam no banco. ⚠️ **Servidor e telas no mesmo deploy**: tela antiga aberta leva 409 no
  Aceitar até recarregar.
- Endurecimentos que vieram junto (seguranca): o e-mail que chega de quem só está em
  `directorEmails` não é mais "dono" da OS (vai para a triagem); o diretório de usuários do
  não-equipe filtra pelo id do cadastro, não pelo e-mail do token (mesma classe da F1);
  `route=send` devolve 401/403 de verdade em vez de 400 com um "falha de envio" falso.
- Login recusado (papel aposentado, sem cadastro, inativo) agora aparece legível e desloga,
  em vez de parecer falha de rede. ⚠️ A 1ª versão perdia a mensagem numa corrida: o
  `login()` e o efeito do e-mail consultam `/api/users` juntos, e quem voltasse primeiro
  deslogava e cancelava o outro (auditor: 0 de 12). A recusa agora é gravada no contexto
  pelo próprio `login()` antes do logout; o E2E tenta o Diretor 4 vezes, sem cadastro e
  inativo, e recarrega a página para provar que a sessão morreu.
- Script novo `scripts/infra/medir-papeis-e-claims.mjs` (só leitura, só contagens): censo de
  papéis, claims do Auth que não conferem com o cadastro e escopo territorial (quem muda de
  visão com a regra "por região" aprovada para a fatia do Território).
- Testes: `tests/integration/papel-diretor-aposentado.mjs` (casos A1–A12 do seguranca) e o
  unitário `papelDiretorAposentado.test.ts`, que impede um leitor novo dos campos.
- Verificado: tsc, vitest 1778, build; integração do CI 1350 PASS / 0 falha; E2E do CI 58/58
  sem instável. seguranca LIBERA COM RESSALVAS (servidor e login).
- Antes de publicar: rodar `medir-papeis-e-claims.mjs` em produção e salvar de novo os
  cadastros com claim divergente.

## 2026-12-04 (a lista completa e o delta passam a trazer as mesmas OS)

- `GET /api/tickets` sem `since` (lista completa) agora lê a coleção e filtra com
  `canUserAccessTicket` — a mesma regra do delta, do Admin e de abrir uma OS. ⚠️ A lista
  BUSCAVA no Firestore com `sede in`/`region in`/`directorEmails array-contains` usando os
  valores NORMALIZADOS do catálogo ('pql3'), e o `in` compara exato: a OS com `sede: 'PQL3'`
  (o código que o e-mail grava), `siteId: 'PQL3'`, nome sem acento ou e-mail de diretor em
  maiúsculas ficava fora da lista, mas vinha no delta — aparecia depois de mexida e sumia na
  reconciliação de 30 min. Escondia, não vazava. Atingia Gestor, Diretor territorial e
  Diretor designado (achado do auditor em 03/12: OS-LAP01, OS-COR01, OS-COR02).
- `queryTicketsByScope` e `queryDirectorAssignedTickets` saem. `buildAllowedScope` fica só
  com o que a fila de triagem usa (`allowedSiteIds`); os testes unitários dos campos da
  busca removida saíram junto.
- Custo: a carga completa de quem não é Admin lê o mesmo que a do Admin (~330 OS). Roda ao
  abrir/recarregar a página, no botão Atualizar e a cada 30 min; o polling segue no delta.
- Teste novo `tests/integration/lista-e-delta.mjs` (na cadeia `test:integration`): lista ×
  delta × conjunto esperado para Admin, Gestor por região e por sede, Diretor territorial e
  designado, Usuario, e os negativos do seguranca (sede fantasma, sem escopo, papel
  desconhecido só com teto, OS sem `updatedAt`, inativo → 403, grafias legítimas).
  Vermelho no código de b7391b6 (18/34), verde depois (34/34).
- Verificado: integração do CI 1131/0, E2E do CI 49/49, vitest 1739, tsc. seguranca LIBERA
  COM RESSALVAS. Backlog do seguranca (regra de referência, não desta mudança): campos
  territoriais contraditórios liberam nos dois territórios (R1); papel desconhecido cai no
  bloco territorial (R2); `directorIds`/`directorEmails` sem validação de formato (R3).

## 2026-12-04 (o Usuario age só nas OS que abriu; linha do tempo só leitura nas outras)

- Quem não é da equipe recebe a chave de acompanhamento (`trackingToken`) e `minha: true`
  só nas OS que abriu: `requesterEmail` igual ao e-mail do CADASTRO (`users.email`). ⚠️ Nunca
  o e-mail do token: numa conta de senha a própria pessoa troca o e-mail do Auth e o servidor
  passava a acreditar nele (seguranca demonstrou no emulador). Antes, a chave de TODA OS da
  sede chegava ao Usuario — e com ela dava para validar a entrega (a OS ia para pagamento),
  reprovar, mandar mensagem como solicitante e avaliar a OS de um colega.
- Nas OS da sede que ele não abriu, o Início abre `?acompanhar=<ID>`: leitura autenticada,
  escopo por `canUserAccessTicket`, o mesmo payload público do acompanhamento sem chave nem
  `avaliacaoToken`, e a página sem validar/responder/avaliar. Fora do escopo = 404 igual ao de
  OS inexistente; ID fora do formato → 400 antes de ler o banco.
- As ações pelo link são auditadas como `link-de-acompanhamento`, não mais em nome do
  solicitante. O PATCH pelo link confere a chave DENTRO da transação (a troca de links podia
  acontecer entre a busca e a gravação).
- `scripts/infra/girar-links-da-validacao.mjs` (o dono roda; simula por padrão, `--aplicar`
  grava): troca a chave das OS em "Aguardando validação" e avisa só quem abriu com o link novo;
  OS sem e-mail troca sem aviso e sai listada para reenviar pela Caixa. Idempotente por rodada.
- Verificado: integração do CI completa 1215/0 (`acompanhar-so-leitura` 44, vermelho 17/44 no
  código anterior; `girar-links-da-validacao` 20; `chave-velha-na-corrida` 9, vermelho 6/9 sem
  a checagem na transação), vitest 1766, tsc, E2E do CI com o spec novo (1366 e 390 px). JSON
  da equipe byte a byte igual. seguranca LIBERA COM RESSALVAS; auditor APROVADO COM RESSALVAS.
- Antes de rodar o script: o deploy desta versão TEM que estar em produção (senão o e-mail sai
  com o modelo errado e o Início entrega as chaves novas aos colegas); rodar primeiro sem
  `--aplicar` e conferir o projeto impresso.
- Fica para depois: trocar o link sozinho ao entrar em validação (próxima etapa); quem põe
  cópia na conversa da OS por e-mail (F2); escopo do Diretor pelo e-mail do token (F1); lista de
  permitidos no `closureChecklist`/`executionProgress` do acompanhamento.

## 2026-12-03 (o Usuario vê só o público; vazamentos do acompanhamento fechados)

- Quem não é da equipe (papel fora de Admin, Gestor e Diretor, inclusive papel desconhecido
  ou legado) recebe a OS por LISTA DE PERMITIDOS e com `history: []`. ⚠️ Antes recebia o
  histórico inteiro das OS da sede (notas internas, Diretoria), anexos, e-mails, terceiros,
  bloqueios e o comentário das avaliações — a tela não mostrava, o devtools sim. A tela do
  Usuario lê a parte pública pelo link de acompanhamento, como antes.
- `?historyTicketId=` → 403 para quem não é da equipe, antes de ler a OS.
- Acompanhamento público: ⚠️ o e-mail vinculado da fila (`customer` + `internal`) aparecia
  para quem tivesse o link — inclusive orçamento de fornecedor; agora `internal` barra
  qualquer tipo. `tech` só sai com `public` explícito (a tela já fazia isso; o JSON não).
  As observações de encerramento (`closureNotes`) viram internas (decisão do dono).
- `Cache-Control: private, no-store` na lista, no delta, nas páginas do histórico e no
  acompanhamento.
- Verificado: integração do CI completa 1097/0 (`usuario-historico` 64, `rastreio-publico`
  27), vitest 1741, E2E do CI 49/49, tsc. Início e Indicadores do Usuario com o mesmo texto
  antes e depois; JSON da equipe byte a byte igual. seguranca LIBERA COM RESSALVAS; auditor
  APROVADO COM RESSALVAS.
- Antes de publicar: contar `users.role` em produção e migrar papel legado que seja da
  equipe (senão perde histórico e anexos). Fica para depois: o Usuario agir (validar,
  mensagem, avaliar) só nas OS que ele abriu; notificação sem `audienceRoles` chega a todos.

## 2026-12-03 (F2.2a: escrever na OS vira ação do servidor)

- Nota interna, resposta ao solicitante e mensagem à Diretoria (Caixa e `ConversaModal`)
  passam por `POST /api/tickets?route=acao` com `acao: 'escrever'`. O servidor monta a
  entrada (tipo, visibilidade, canal, remetente do token, hora) e ACRESCENTA os anexos a
  `ticket.attachments` lido na transação. ⚠️ Fecha a escrita perdida: a nota mandava pelo
  PATCH urgência, equipe, diretores, CC e a lista inteira de anexos montados na abertura da
  OS, e apagava o que outra pessoa tinha gravado no meio.
- A nota só leva ao PATCH os campos do painel que a pessoa mexeu; se uma das duas gravações
  falhar, a tela diz exatamente o que ficou gravado. Teto de 5.000 caracteres (aviso na tela,
  400 no servidor sem cortar). Chave estável por tentativa: reenviar não duplica.
- O Diretor não responde ao solicitante (decisão do dono): a aba some, a ação dá 403, o
  `tech` público dele vira interno no PATCH, e o e-mail dele só aceita os dois gatilhos da
  Diretoria, com destinatários do servidor (ignora `toEmail`/`ccEmail` do corpo).
- Anexo no e-mail exige a pasta do papel e referência gravada; o que falha sai do e-mail e é
  auditado (`email.anexo.descartado`). O Diretor recebia comprovante de pagamento.
- PATCH: `attachments` (no topo, na entrada de histórico ou caminho de anexo em qualquer
  profundidade) → 409 `campo-aposentado`. A entrada nova do PATCH é remontada por lista de
  campos (`id`, `type`, `sender` do token, `time`, `text`, `visibility`).
- O parecer do "Liberar para orçamento" grava como nota interna (já não aparecia no
  acompanhamento; efeito visível nenhum).
- Conserto à parte (achado do auditor, defeito de agosto): na conversa da Gestão o anexo
  sumia se a pessoa digitasse antes de anexar. E2E novo, vermelho antes e verde depois.
- Verificado: E2E do CI 48/48, integração do CI completa (`escrever` 177), vitest 1721, tsc.
  seguranca LIBERA; auditor APROVADO COM RESSALVAS. Limites: até a F2.2b o texto do e-mail
  pode diferir do gravado e Admin/Gestor ainda mandam e-mail a qualquer um; arquivo órfão no
  bucket quando a ação recusa; `id` não-string e `time` cru na entrada nova do PATCH
  (endurecer na próxima fatia que mexer nele).

## 2026-12-03 (F2.0b: as telas trocam a etapa pela ação do servidor)

- A Gestão (Trocar etapa) e a Caixa (seletor do chat, Liberar para orçamento, Cancelar,
  Recusar, Reabrir) passam a usar `POST /api/tickets?route=acao`. A regra aprovada na F2.0
  (motivo ao voltar/pular/cancelar/reabrir, `de` contra "outra pessoa mudou") só valia para
  quem chamasse a ação — e nenhuma tela chamava. O Aceitar segue pelo PATCH até a F2.3b.
- O PATCH deixa de trocar etapa: só Nova OS → Aguardando Parecer Técnico (o Aceitar); o
  resto é 409 `use-a-acao`, auditado. Fecha o atalho pelo devtools.
- O motivo do cancelamento é interno (decisão do dono): não vai ao e-mail do solicitante
  (texto genérico) nem ao acompanhamento, que mostra "OS cancelada." sem quem cancelou.
  ⚠️ Pela Gestão, com "Avisar quem abriu", o motivo digitado ia inteiro no e-mail (achado do
  auditor). Linhas ANTIGAS "OS cancelada por X. Motivo: …" saem cortadas no acompanhamento.
- Com motivo, a linha pública da etapa ("OS encerrada.", "Execução iniciada.") continua
  aparecendo; reabrir para execução repõe a data de início.
- Toda recusa da ação traz `codigo`; a tela mostra a frase do servidor, não "verifique a
  conexão", e nunca diz "a etapa não mudou" quando ela pode ter mudado.
- A Gestão oferece classificar sempre que o destino exige; reabrir pelo menu ganhou modal de
  motivo; o texto digitado junto com a troca pelo chat vira nota em vez de sumir; a nota
  deixou de levar `status`.
- Verificado: E2E do CI 43/43, vitest 1718, `acao-trocar-etapa` 167, `rastreio-publico` 18.
  seguranca LIBERA COM RESSALVAS; auditor APROVADO COM RESSALVAS (limite: linha antiga
  digitada à mão fora do padrão "Motivo:"/" por " ainda passa no filtro público).

## 2026-12-03 (remodelamento: páginas públicas, troca de etapa no servidor, primeiro acesso por código e Terceiros)

- **Visual (`70aa3e0`):** logo novo ("SERV" + o 3 numa placa amarela, `Marca`; símbolo
  `public/serv3-placa.svg`, também o favicon). As seis páginas públicas (formulário,
  acompanhamento, avaliação, confirmação de visita, revisão semanal) no visual Sinalização.
  Os e-mails ficam no visual atual (decisão do dono).
- **Troca de etapa como ação (`6778e6d`, F2.0):** `POST /api/tickets?route=acao`. Motivo
  opcional ao avançar e obrigatório ao voltar, pular, cancelar e reabrir (decisão do dono na
  aprovação do protótipo, 02/12); classificação válida exigida de Orçamento em diante; o
  Diretor não troca etapa (o status dele é descartado e a entrada `system` vira interna);
  motivo do cancelamento desarmado no e-mail. ⚠️ Antes de publicar, medir as OS de Orçamento
  em diante sem classificação válida: ficam presas até reclassificar.
- **Primeiro acesso por código (`40feff0`):** o link do Firebase sai. Convite (48 h) e
  "esqueci" (1 h) mandam um código; a pessoa digita no campo de senha e cria a própria. O
  Admin não define mais senha de ninguém.
- **Regra única da conta de login (`40feff0`):** uma conta só é mantida quando o dono é o do
  cadastro. Trocar o e-mail neutraliza e APAGA a conta antiga e manda convite ao e-mail novo;
  e-mail de outro cadastro → 409 sem tocar em nada; o Admin não troca o próprio e-mail; o
  POST só cria (id gerado no servidor). ⚠️ Nasceu depois de cinco voltas de remendo (Google
  do e-mail antigo, conta solta, pré-cadastro herdando o papel, reativação por edição, e-mail
  de colega): cada remendo mantinha o mesmo uid e abria um estado novo.
- **Terceiros (`40feff0`):** item próprio na barra lateral com lista e ficha (OS abertas,
  copiar lista para o WhatsApp, próximas visitas, desativar). A triagem grava `vendorIds` na
  OS. O terceiro NÃO recebe e-mail. Contato do terceiro só para Admin, Gestor e Diretor.
- **Medição da tela Hoje (`840cd05`):** `scripts/infra/medir-uso-da-hoje.mjs`, só leitura,
  para decidir manter, absorver ou aposentar.
- Verificado: E2E do CI 39/39 (duas vezes), integração do CI completa (15 suítes), vitest
  1686, tsc. seguranca e auditor liberaram as três frentes (com ressalvas registradas).
- Antes de publicar: `firebase deploy --only firestore:rules`, `APP_BASE_URL` na Vercel,
  console do Firebase (enumeração, TTL de `codigosDeAcesso`, template de reset, cadastro
  público por senha desligado), conferir o login Google de domínio corporativo, decidir a
  pasta Enviados.

## 2026-12-02 (remodelamento, Fase 1: a base visual da Sinalização de Obra)

- **Direção visual escolhida pelo dono:** Sinalização de Obra. A cor é o estado (amarelo
  atenção, vermelho travada, verde concluída, azul ação), placas de borda 2 px, Barlow e
  Barlow Condensed. Contrato em `.impeccable/surfaces/`, produto em `PRODUCT.md`.
- **Tokens `sv-*`** em `src/index.css`, ao lado dos `roman-*`: as telas refeitas usam só
  os novos; as antigas seguem até chegar a vez delas. Contraste dos 11 pares medido nos
  dois temas em `contrasteDaSinalizacao.test.ts` (no escuro, o vermelho clareou e o rótulo
  em cima dele escureceu: mesma lição do dourado).
- **Dois temas:** Claro e Escuro. Horizonte Solar e Rubronegro saíram; quem estava neles
  cai no Claro.
- **70 ícones próprios** em `src/components/icons`, desenhados com a skill generate-icons
  no estilo da Sinalização (traço 2,25, pontas retas, cantos de placa), substituindo os 64
  conceitos do Lucide. Ainda não ligados às telas: o Lucide sai quando cada tela for refeita.
- **Protótipo aprovado** da Gestão com o detalhe da OS em `.impeccable/prototipo/`,
  revisado pelo `operacao` (busca em tudo, escrever começa em nota interna, motivo opcional
  ao avançar e obrigatório ao voltar, pular ou cancelar) e pelo lint do Hallmark.
- Verificado: unitários 1562, E2E 31/31, typecheck e build.

## 2026-12-02 (remodelamento, Fase 0 fechada: o worker da outbox sem HTTP)

- O worker entregava cada item chamando a PRÓPRIA rota por HTTP (`APP_BASE_URL/api/
  mail?route=send` com o `CRON_SECRET`). Agora roda o `handleSend` no próprio processo,
  com o mesmo cabeçalho e o mesmo teto de 45 s. Saem a dependência de URL, da proteção
  de deployment da Vercel (uma das hipóteses dos 213 dead-letter) e o segredo viajando
  pela rede. O `email-diagnose` perde `urlInterna`/`urlErro`/`origemDaUrl`.
- ⚠️ **A falha de envio era gravada duas vezes** (antigo, achado no teste novo): o envio
  reivindicava o item e gravava a falha com o motivo preciso; o worker gravava de novo.
  Uma recusa do Gmail valia DUAS tentativas — dead-letter com 3 falhas, não 6 — e o
  motivo virava "Falha ao enviar e-mail.". Agora conta uma e guarda `invalid_grant`.
- Os três carimbos do aviso de etapa (`etapaRegistradaEm`, `avisoDeEtapaAgendadoAte`,
  `fechamentoAvisadoEm`) saíam do GET como Timestamp cru (auditor); agora ISO.
- Testes: `worker-sem-http.mjs` (9: URL pública numa porta morta, OS apagada, Gmail
  recusando, sem segredo). Integração 28/28, E2E 31/31. seguranca: LIBERA; auditor:
  APROVADO.
- **Fase 0 fechada.** Os comandos explícitos da API vão para a Fase 2, nascendo junto
  com a tela de detalhe da OS que os usa (decisão do dono), como a URL da OS.

## 2026-12-02 (remodelamento, Fase 0: o aviso de etapa sai do servidor)

Até hoje o PATCH gravava a etapa e o NAVEGADOR mandava o aviso ao solicitante depois:
aba fechada, aviso perdido; envio recusado, um `console.error`; conteúdo e destinatário
vindos do cliente.

- A transação do PATCH enfileira o item `ticket.status.requester` na `emailOutbox`;
  o `handleSend` monta o e-mail da OS relida (`api/_lib/avisoDeEtapa.js`), com o mesmo
  texto de antes. A tela só pede a entrega imediata; se perder, o worker entrega.
- No máximo 1 aviso por OS a cada 30 min (decisão do dono); encerramento e cancelamento
  furam a fila uma vez por janela. Item de etapa ultrapassada fecha como obsoleto — ir e
  voltar de etapa manda só o estado final — e não conta como "Intervenção necessária".
- `avisarSolicitante` só cala com `false`. A lista do encerramento: até 10, recusada se
  malformada (CR/LF, vírgula, `<>`), só para Encerrada por Admin/Gestor, auditada; a tela
  não deixa passar do teto e não a manda com o aviso desligado.
- Saem os ramos de Diretoria e Financeiro do aviso: nunca disparavam (só rodavam com o
  aviso ao solicitante ligado, que nessas etapas é bloqueado). `ticketEmail.ts` 757→387.
- ⚠️ Defeito pego pelo E2E antes de subir: a regra usada pela tela estava num módulo
  que puxava `firebase-admin`, e a Caixa de Entrada caía. A regra foi para
  `avisoAoSolicitante.js`, e `frontSemCodigoDeServidor.test.ts` barra a próxima.
- Sai `lifecycle-critical.e2e.spec.ts`: testava o "Disparar Email" de pagamento,
  removido em 10/09; com o E2E parado desde então, ninguém viu.
- Testes: `aviso-de-etapa-no-servidor.mjs` (37), `avisoDeEtapa.test.ts`, dois E2E novos
  da tela; integração 27/27, E2E 31/31. seguranca: LIBERA COM RESSALVAS; auditor: APROVADO.

## 2026-12-02 (remodelamento, Fase 0: suíte de volta e duas brechas fechadas)

Primeiro passo do remodelamento decidido hoje (estrangulamento tela a tela; a Fase 0
mexe só no servidor e nos testes).

- **A suíte de integração parava no 6º teste.** Quatro testes chamavam
  `/api/procurement` e `/api/finance`, apagadas em set/2026; numa cadeia `&&`, os 22
  seguintes e o E2E inteiro não rodavam no CI. Saíram `finance-progress-command` e
  `contrato-compras`; `authz-negativa` e `matriz-de-autorizacao` perderam os casos das
  rotas mortas; o adaptador local, os mapeamentos delas. Resultado: 26/26.
- **O Usuario recebia o orçado/realizado** de todas as OS da sede desde 10/09: a rota
  que protegia o dado sumiu, o `orcamento` foi morar na OS e a listagem faz `...ticket`.
  `api/_lib/projecaoDaOs.js` corta os campos financeiros para quem não é Admin, Gestor
  ou Diretor (o Diretor vê, por decisão do dono). Lista e delta.
- **O Usuario mandava e-mail livre pela caixa corporativa**: `route=send` aceitava
  destinatário e html de qualquer logado no território. Agora 403 para o Usuario; o
  e-mail de criação pelo formulário segue pelo caminho público.
- Código morto da Inbox apagado (7 arquivos de cotação/contrato/execução que ninguém
  importava) e o que ficou órfão em `ticketForms.ts`.
- Testes: `authz-negativa.mjs` ganhou os dois casos (vermelhos antes, verdes depois).
- ⚠️ Pendente (LGPD, sem regressão): o Usuario ainda recebe notas internas do histórico
  e os e-mails da OS — depende de decidir o que ele precisa ver.

## 2026-12-04 (Gestor vê a aba de território e as sedes do escopo no filtro)

- A aba "Sedes e Regiões" de Configurações passa a aparecer para o Gestor — o commit
  anterior liberou o servidor, mas a tela só mostrava "Catálogo Técnico" para ele.
- Caixa de Entrada e Gestão: o filtro "Sede" do Gestor (e demais perfis fora do Admin) lista as
  sedes do território dele mesmo sem OS — antes só as que já tinham OS, e sede recém-criada
  não aparecia. O servidor manda `sedesDoEscopo` no GET do catálogo, calculado pela mesma
  `buildAllowedScope` que decide quais OS a pessoa lê. Admin não recebe (vê todas).
  Na Gestão, o Admin passa a ver todas as sedes do cadastro (antes, só as que tinham OS).
- Atenção: Gestor com sede fixa no cadastro (`siteIds`) só tem aquelas sedes no escopo;
  sede nova da região dele só entra se o escopo dele for por região.

## 2026-12-04 (Gestor cadastra sedes e regiões)

- Decisão do dono: o Gestor CRIA sede e região novas em Configurações, além do catálogo
  técnico (macroserviços, serviços e materiais) que já mexia.
- ⚠️ Editar sede ou região existente — inclusive renomear —, desativar e excluir seguem só
  do Admin. O território de uma OS é calculado na hora a partir de TEXTO (nome da região e
  código da sede guardados na OS; `regionIds`/`siteIds` no usuário), e o `seguranca` provou
  duas escaladas: mover ou recodificar uma sede, e renomear a região dos outros para liberar
  o nome e dá-lo à própria (dois passos). Por isso o que é novo também não pode bater com
  nome/código/apelido do catálogo, de OS antigas ou do escopo de algum usuário
  (`travarTerritorioParaGestor`, em `api/catalog.js`).
- Na tela, Editar e Excluir de sede e região somem para o Gestor.
- Teste: `tests/integration/catalogo-do-gestor.mjs` (28).

## 2026-12-01 (a avaliação ganha link próprio)

O e-mail de encerramento vai para a lista que quem encerra escolhe — às vezes não é o
solicitante. Com o link de acompanhamento, essa pessoa via a OS inteira.

- Link próprio `/?avaliar=<token>` (`api/_lib/linkDeAvaliacao.js`): abre SÓ o formulário,
  com número, sede e assunto da OS. Os dois tokens não se trocam.
- O servidor monta o e-mail de encerramento: descarta html/texto do cliente, tira o token
  de acompanhamento (inclusive do cabeçalho `X-OS-Tracking-Token` e de `{{tracking.url}}`) e
  põe o link de avaliação. O link só nasce para Admin ou Gestor, com a OS Encerrada;
  fora disso o e-mail sai sem botão.
- Avaliar pela página de acompanhamento deixou de existir; ela mostra o botão "Avaliar o
  serviço" (caminho de quem recebeu o e-mail antigo) e, depois, só "Avaliação recebida" —
  sem a nota.
- Reabrir a OS troca o link. O token não aparece no painel nem na auditoria. A avaliação
  fica no histórico como "Avaliação pelo link" (quem avaliou tinha o link; pode não ser o
  solicitante).
- Testes: `avaliacao-publica.mjs` (82) e `avaliacao-link-email.mjs` (15, com Gmail falso).

## 2026-12-01 (a avaliação ganha notas)

- Formulário: "Como foi o serviço?" de 1 a 5 estrelas (obrigatório), "O problema foi
  resolvido?" (obrigatório, é o que avisa a equipe), quatro aspectos opcionais de 1 a 5
  (qualidade, prazo, atendimento, organização e limpeza do local) e comentário.
- Servidor valida tipo e faixa de cada nota; aspecto desconhecido é descartado. A página
  pública devolve só nota, veredito e data — aspectos e comentário ficam com a equipe.
- Indicadores: média geral ("4,3 de 5"), % que resolveu e média de cada aspecto. Avaliação
  de antes das notas conta no %, fica fora das médias.
- Estrelas (`src/components/ui/Estrelas.tsx`): grupo de opções, setas do teclado, 40px de
  toque; aspecto opcional desmarca com novo toque.
- Página de acompanhamento: o cabeçalho rolava 14px para o lado a 375px; agora quebra.

## 2026-11-30 (ao encerrar, quem encerra escolhe para quem vai o e-mail)

Quem abre a OS nem sempre é quem pediu: a infra registra pela sede, e o e-mail de
encerramento, com o link de avaliação, ia para a própria infra.

- Gestão (modal de etapa) e Caixa de Entrada: ao escolher "Encerrada", o aviso já vem
  marcado e mostra a lista (solicitante + cópias da OS), com tirar e adicionar
  (`src/components/ui/ListaDeDestinatarios.tsx`). Nas outras etapas, nada muda.
- A lista é EXATA (`overrideConversationCopies`): tirar um endereço tira de fato. Vale só
  para este envio — o solicitante da OS não muda. Lista vazia não deixa avisar.

## 2026-11-30 (o solicitante avalia a OS depois de encerrar)

A confirmação de entrega antiga ("Aguardando aprovação da manutenção") saiu do caminho com as seis
etapas: "Concluída" grava "Encerrada" direto. Decisão do dono: avaliar DEPOIS, sem segurar a OS.

- **E-mail de encerramento:** o botão vira "Avaliar o serviço" e leva ao link de acompanhamento.
- **Página pública:** "O serviço resolveu?" com 👍/👎 e comentário opcional (até 500). Uma vez só,
  só com a OS Encerrada e dentro da validade do link (`api/_lib/avaliacao.js`).
- **Servidor:** ramo novo no PATCH público, sozinho (com `updates` ou mensagem junto dá 400) e com
  status e "uma vez só" relidos na transação. O comentário vai para uma entrada INTERNA do histórico;
  a página pública devolve só o veredito e a data. "Não resolveu" avisa Admin/Gestor sem o texto.
  Reabrir a OS limpa a avaliação; duplicar não a copia; o PATCH do painel não a grava.
- **Indicadores:** "Aceite final pendente" (contava um status que ninguém mais usa) virou
  "Avaliação do solicitante": % que resolveu sobre as encerradas no período.
- Casos de ataque do `seguranca` em `tests/integration/avaliacao-publica.mjs` (40 verificações).
- ⚠️ `avaliacao.comentario` é texto livre do solicitante: pode trazer dado pessoal, e fica também
  na entrada interna e no `after` do log de auditoria. Não sai do escopo da OS.
- Residual aceito: em OS antiga sem data de encerramento, avaliar renova o `updatedAt` e, com ele,
  os 30 dias do link (uma vez só, como qualquer edição da equipe).

## 2026-11-25 (dado pessoal sai do código e dos logs)

- **Rotas agendadas** devolvem o destinatário mascarado (`mascararEmail`, em
  `api/_lib/email.js`): agenda das sedes, checagem das visitas, revisão semanal, resumos e
  aviso de chuva. A resposta vai inteira para o log do Actions e do pinger. O nome do
  fornecedor saiu do alerta de falta (o id da visita leva a ele).
- **Testes, comentários e este diário:** e-mails, nomes completos, telefone, o link de
  acompanhamento e um valor de orçamento reais viraram fictícios. Fixture nova usa
  domínio reservado (`.example`), nunca o de alguém.
- `gmail-sync.yml` não imprime mais o tamanho do `CRON_SECRET`, e o `para` do aviso de
  chuva é mascarado no log (antes saía no bloco `env` do passo).

## 2026-10-26 (OS suspensa fica fora dos painéis)

Pedido do dono: "suspensa não entra em dash; e no dash mostrar quantas suspensas tem".
A suspensão continua NÃO sendo etapa (a OS segue na etapa em que parou); o que muda é
onde ela conta.

- Regra única `suspensaVigente` (`api/_lib/estadoDaOs.js`): OS **aberta**, suspensa e com
  revisão **no futuro**. Vencida volta a contar (é "Impedida") — senão suspender viraria
  jeito de sumir com OS dos números. OS fechada nunca conta como suspensa.
- **Indicadores:** suspensa vigente fora de **todos** os números (fila e histórico,
  decisão do dono); o card "Suspensas" mostra quantas são, no mesmo recorte de filtros.
- **Início:** fora dos números (gargalos, próximas decisões, entregas); cartão
  "Suspensas" que abre a Gestão filtrada. As listas do solicitante continuam com todas.
- **Gestão:** a coluna da etapa mostra "Suspensa" e, embaixo, "estava em X · até dd/mm"
  (motivo e detalhe no `title`); atalho "Suspensas (N)". A lista em PDF diz o mesmo.
- **Suspender pede detalhe:** campo de texto opcional, **obrigatório** com o motivo "Outro"
  (vai em `attention.note`).
- **Relógio que anda (`src/hooks/useAgora.ts`):** Início, Indicadores e o contador da
  Gestão usavam `new Date()` dentro do `useMemo`, que só recalcula quando a lista muda — e
  o polling preserva a lista quando nada mudou. A suspensão que vencia com a tela aberta
  continuava fora dos números (achado do auditor). Conferido no navegador: com a página
  aberta, a OS voltou a contar um minuto depois de `reviewAt`.
- **PDF dos Indicadores:** "Em aberto" ganhou a dica "+N suspensas à parte" — os números
  já vêm sem elas e o papel não dizia.
- **Resumo Executivo (Chromos):** suspensas fora dos contadores e campo novo `suspensas`
  por sede, grupo, geral e semSede (campo novo não quebra a versão 1). O `select` pede só
  `attention.state` e `attention.reviewAt` — o mapa inteiro traz nome e e-mail de quem
  suspendeu.

## 2026-10-16 (segurança: `driveFileId` de anexo deixa de vir do cliente)

- **Achado (anterior às mudanças do dia):** o PATCH de OS gravava os objetos de anexo
  como vinham do cliente (`attachments`, `orcamento.anexos[]`, `orcamento.notas[].anexo`,
  entradas novas de `history`), inclusive `driveFileId`. O download só confere se o id
  pedido é o que está na OS e entrega qualquer arquivo que a service account lê. Um
  Gestor da região X plantava numa OS dele o `driveFileId` de um arquivo arquivado de
  uma OS da região Y e baixava. Limite: precisava conhecer o id. O job de arquivamento
  nunca foi ligado, então não havia arquivo no Drive para roubar — mas a porta existia.
- **Correção:** `pinServerOnlyAttachmentFields` (`api/_lib/attachmentAccess.js`), chamada
  dentro da transação do PATCH: descarta `driveFileId`/`archived`/`archivedAt` do cliente
  em qualquer profundidade e repõe, por `path`, o que já estava gravado na OS. Anexo
  arquivado reenviado pela tela continua arquivado; anexo novo nunca nasce no Drive.
  Não depende de configuração do Drive.
  - A identidade do anexo é o conjunto de TODAS as chaves de path (`path`,
    `attachmentPath`, `signedFilePath`). Achado da revisão: casando por qualquer uma, um
    Diretor montaria `{ path: <messages>, attachmentPath: <payments> }`, ganharia o
    `driveFileId` do comprovante e furaria a matriz de pastas por papel.
- **Pendente (dono):** o pin preserva o que já está gravado. Como nenhum código grava
  `driveFileId` hoje, qualquer ocorrência em produção seria forjada antes do fix — vale
  uma varredura só-leitura em `tickets`, `historyEntries` e subcoleções de compras.
- **Provas:** 5 testes unitários e `tests/integration/drive-file-id-forjado.mjs` (no
  `test:integration`). Sem a correção a integração fica 1/5 (o id alheio é gravado em 5
  lugares e o download chega ao Drive); com ela, 5/5 e o download dá 404.
- ⚠️ Pré-existente, sem relação: `finance-progress-command`, `authz-negativa`,
  `matriz-de-autorizacao` e `contrato-compras` falham no emulador porque chamam
  `/api/procurement`, apagado em `bb21389`.

## 2026-10-16 (realizado com notas fiscais; data em toda mudança de etapa)

Três pedidos do dono: "o Realizado não pede nada", "ao encerrar não pede a data de
conclusão — estão colocando na observação" e "coloca data para todas as etapas".

- **Realizado com notas fiscais.** A célula do realizado abre um modal de notas: cada
  uma com valor, **data do pagamento** (fecha o custo por mês contra o teto) e o PDF ou
  foto. O realizado passa a ser a **soma das notas** (`realizadoEfetivo`); as 19 OS com
  valor digitado antes continuam mostrando esse valor ("sem NF") até ganharem notas, e
  salvar notas o substitui. Nota preenchida exige valor e data; sem arquivo, salva, mas
  a célula mostra "N sem arquivo".
- **Data em que a OS entrou na etapa**, com hoje preenchido, em toda mudança: aceitar,
  trocar etapa e reabrir na Caixa, cancelar, e o "Trocar etapa" da Gestão. É a **data
  oficial**: o servidor confere (não futuro, não antes da abertura — `time`) e grava em
  `stageEnteredAt`, `closedAt` e no marco da etapa (`api/_lib/dataDaEtapa.js`). Sem
  data, vale o clique, como antes.
  - O prazo de 30 dias do link público passa a contar do **registro** do encerramento
    (`closedRegisteredAt`), não da conclusão informada — senão encerrar hoje com
    "concluída em 01/09" venceria o link na hora.
  - Data informada **sobrescreve** o marco da etapa (encerrar por engano, reabrir e
    encerrar com a data real deixa marco e `closedAt` iguais).
  - **Trava (decisão do dono):** a data também não pode ser anterior à entrada na etapa
    atual — senão o tempo por etapa saía negativo nos relatórios. **Reabrir é a
    exceção**, porque é por ali que se corrige um encerramento com data errada: reabre
    informando a data real anterior e encerra de novo.
- **Revisão:** `auditor` REPROVADO (data velha vindo preenchida na etapa seguinte,
  limite de abertura diferente entre tela e servidor, modal fechando ao falhar, nota
  sem valor contando como NF, marco divergente, link vencendo na hora) → corrigido →
  APROVADO COM RESSALVAS. `seguranca`: LIBERA COM RESSALVAS; o achado sério
  (`driveFileId` do cliente no download do Drive) é anterior a esta entrega e virou
  tarefa à parte.
- Testes: `dataDaEtapa`, `orcamentoDaOs` (notas), `validadeDoAcompanhamento` e
  `tests/integration/data-da-etapa.mjs` (12 verificações no emulador; cada correção do
  servidor desligada derruba a sua). Conferido no navegador contra o emulador.

## 2026-10-15 (fotos do orçamento reduzidas antes de subir)

- **Storage medido em produção:** bucket `os-christus.firebasestorage.app`, 57 arquivos,
  **8,3 MB (~0,2% dos 5 GB grátis)**, nenhum acima de 3 MB. O arquivamento no Drive
  nunca foi ligado (só a leitura existe), então tudo acumula no Firebase — mas não há
  pressa.
- Mesmo assim, com vários anexos por OS, a foto passa a ser **reduzida no navegador**
  antes de subir (`src/utils/reduzirFoto.ts`): lado maior em 1600 px, JPEG 0,82. Só no
  upload do orçamento. PDF sobe como está. Na dúvida sobe o original: HEIC, GIF, SVG,
  foto que o navegador não lê, ou resultado maior que o original.
- Conferido num navegador de verdade: 11,6 MB 4000×3000 → 679 KB 1600×1200; PNG
  transparente vira JPEG com fundo branco (não preto); foto pequena não é tocada.
- Estendido às **fotos anexadas nas mensagens** (Caixa e modal de conversa da Gestão),
  que é por onde entram hoje as fotos de serviço e de fechamento. Arquivo que não é
  foto (PDF, planilha) vai como está.
  - `uploadClosureDocument` foi **apagado**: era código morto desde `573034a` (o painel
    financeiro refeito tirou o único chamador). Não há mais envio separado de "foto de
    fechamento" no cliente; o servidor continua aceitando o escopo `closure`.

## 2026-10-15 (orçamento aceita vários PDFs e fotos)

O modal de orçamento do painel financeiro aceitava **um** anexo (`orcamento.anexo`) — a
proposta do fornecedor —, e quem precisava juntar uma segunda proposta ou fotos do
serviço não tinha onde. Agora é a lista `orcamento.anexos`.

- Escolher vários arquivos de uma vez; cada um sobe separado e **o que subiu fica** — se
  um falhar, a mensagem diz qual, e os outros não precisam ser escolhidos de novo.
  Remover é um por um.
- **Nada some:** o anexo único antigo é lido como lista de um (`anexosDoOrcamento`) e
  passa para a lista na primeira gravação. Em produção eram 0 anexos, mas a leitura
  cobre o que entrar até o deploy.
- O servidor não mudou: a autorização de download (`findAttachmentReference`) procura o
  arquivo em qualquer lugar da OS, listas incluídas.
- Testes: `orcamentoDaOs` (lista, salvar valor sem apagar anexos, legado). Conferido no
  navegador contra o emulador com Storage: 3 arquivos (2 PDFs + 1 foto) subiram,
  remover 1 + salvar + recarregar deixou os 2 certos, e o download dos dois é liberado.

## 2026-10-14 (quem aceita a OS vira responsável)

A coluna "Responsável" da Gestão ficava em "definir": aceitar a OS gravava etapa,
equipe e urgência, mas ninguém como responsável — só o modal da Gestão gravava.

- O botão **"Aceitar OS"** passa a gravar quem aceitou como responsável, se a OS ainda
  não tiver um (`src/views/inbox/responsavelAoAceitar.ts`), com entrada interna no
  histórico. Só o botão, por decisão do dono: seletor de etapa e lote não gravam.
- **Backfill em produção** (`scripts/infra/backfill-responsavel-pela-triagem.mjs`): as
  14 OS vivas sem responsável receberam quem fez a triagem (casado pelo nome do
  "Triagem concluída…" com Admin/Gestor ativo; nenhuma ambígua). `setAt` = data do
  backfill, não da triagem, para ninguém ser cobrado no dia seguinte por OS parada há
  semanas. Releitura depois: 0 vivas sem responsável.

## 2026-10-14 (auditoria de segurança — segunda leva)

- **Link de acompanhamento vence.** Antes valia para sempre: um e-mail encaminhado
  abria a OS indefinidamente, inclusive as ações do solicitante. Agora vale com a OS
  aberta e por mais 30 dias depois de Encerrada ou Cancelada; depois disso, leitura e
  ações respondem 410 com "link expirado" (`api/_lib/validadeDoAcompanhamento.js`).
  Vale para os links já enviados — a regra olha a OS, não o link.
  - **Sem hash, por decisão do dono:** os e-mails de cada etapa, a tela e o cabeçalho
    `X-OS-Tracking-Token` remontam o link a partir do token em texto. Guardar só o
    hash pediria um segredo novo para proteger contra quem lê o banco — que já vê a
    OS inteira.
- **Segredo na URL só no push do Gmail.** `?secret=` era aceito em todas as rotas de
  automação do Gmail e para os três segredos, `CRON_SECRET` incluído — e URL vai para
  o log da Vercel. Agora `CRON_SECRET` e `GMAIL_SYNC_SECRET` só por cabeçalho. O push
  continua aceitando a URL porque o Pub/Sub não manda cabeçalho, mas só com o
  `GMAIL_PUSH_SECRET`. Os crons do GitHub já usavam `Authorization`.
  - Revisão do `seguranca`: o `GMAIL_PUSH_SECRET` (que fica no log, por ir na URL)
    ainda abria `gmail-sync` e `gmail-watch` pelo cabeçalho — e o watch reescreve o
    ponteiro da caixa. Agora ele vale só no push.
- Testes: `validadeDoAcompanhamento` (unitário), quatro checagens novas em
  `rastreio-publico` e `tests/integration/segredo-na-url.mjs`.

## 2026-10-14 (auditoria de segurança — primeira leva)

Uma auditoria apontou sete achados; todos se confirmaram no código (o repositório é
público, o que agrava dois deles). Esta leva fecha o ALTO e os rápidos; o link de
acompanhamento sem validade e o segredo do cron em `?secret=` ficam para a próxima.

- **ALTO — e-mail de fora entrava na OS.** "OS-0331" no assunto bastava para injetar
  mensagem e anexo e TROCAR o CC da conversa, que os envios seguintes usam: quem
  atacasse passava a receber as atualizações. Agora quem cita uma OS precisa fazer
  parte dela (`api/_lib/remetenteDaOs.js`: solicitante, cópias, diretores,
  participantes das conversas, equipe ativa, domínio christus.com.br); quem não faz
  vai para a fila de soltas com motivo `remetente-desconhecido` e a OS citada.
  Vincular pela fila aprova o remetente para as próximas.
- **Revisão do agente `seguranca` (BLOQUEIA → corrigido):**
  - o endereço era o primeiro texto com arroba, então o NOME de exibição decidia quem
    mandou (`"x@christus.com.br" <atacante@evil>`). `firstEmail` passou a respeitar
    `<...>` e ignorar nome entre aspas e comentário — vale para o backend inteiro, e
    conserta também lista de cópia que mandava para o endereço do nome;
  - a cópia da conversa só muda (e só vira participante) quem é da OS, por qualquer
    caminho — References e thread do Gmail incluídos;
  - a fila de soltas filtra pelo território da OS citada e diz o motivo na tela.
- **Segunda revisão (LIBERA COM RESSALVAS → ressalvas feitas):**
  - só o DONO da OS (solicitante, cópias da OS, diretores) TROCA a cópia da conversa;
    domínio da casa, equipe e participante aprovado só ACRESCENTAM — senão um
    funcionário de outra unidade redirecionaria a OS por cima do escopo territorial;
  - descartar e "criar OS" pela fila também conferem o território da OS citada.
- **Login:** o caminho pelo e-mail (cadastro sem `authUid`) exige e-mail verificado e
  recusa cadastro que já pertence a outra conta.
- Anti-clickjacking (`X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'`).
- `api.py` (script solto com a chave da OpenWeather) saiu do repositório — a chave
  continua no histórico e precisa ser revogada pelo dono.
- `npm audit fix` sem `--force`: 25 → 14 vulnerabilidades, 0 críticas.
- Testes: `remetenteDaOs`, `firstEmail`, `authzEmailVerificado` (unitários) e
  `tests/integration/remetente-de-fora.mjs` (16 verificações; com cada correção
  desligada, a verificação dela falha — sem a primeira, o CC vira o do atacante).

⚠️ `npm run test:integration` está quebrado desde 10/09 (`bb21389` apagou
`api/procurement.js` e quatro testes e o adaptador de dev ainda apontam para ele).
Não é desta leva; ficou como tarefa separada.

## 2026-10-01 (Resumo Executivo aceita período)

`/api/resumo-executivo` aceita `de=AAAA-MM&ate=AAAA-MM`, os dois meses inclusive, no
fuso de Fortaleza. `abertasNoMes`, `encerradasNoMes` e a mediana passam a valer para o
período inteiro — a mediana sobre TODAS as OS fechadas nele, nunca a média das
mensais. `abertas`, `urgentesAbertas` e `travadas` seguem o retrato de agora.

- A resposta ganha `de` e `ate`; `mes` vira sinônimo de `ate`. Os dois vêm sempre,
  inclusive no pedido de um mês só (de = ate = mes): o Chromos só dá o período por
  contado quando eles aparecem, e é verdade que foi esse o período.
- Só um dos dois, mês malformado ou `de` depois de `ate`: 400. Sem nenhum dos dois,
  igual a antes.
- Cache por período (`de..ate`), com limpeza dos vencidos ao guardar.

## 2026-09-29 (Resumo Executivo para o Chromos)

`GET /api/resumo-executivo?mes=AAAA-MM` (rewrite para `/api/tickets?route=resumo-executivo`
— nenhuma função nova na Vercel). Números agregados por sede, por grupo e geral,
para o hub da Infraestrutura. Token próprio (`RESUMO_EXECUTIVO_TOKEN`, comparação em
tempo constante): sem a variável é 503, token ausente/errado 401, não-GET 405.

- **Nenhuma conta nova**: `diasEntre`, `mediana`, `tempoDeResolucao`,
  `volumeDoPeriodo`, `filaTravada`, `bloqueioParaAvancar` e a resolução de
  sede/região saíram do front para `api/_lib/indicadores.js` e
  `api/_lib/territorioDaOs.js`; `calculos.ts`, `statusChangeGuard.ts` e
  `ticketTerritory.ts` reexportam com tipo. O recorte "fechadas no período", que era
  inline na KpiView, virou `fechadasNoPeriodo` e é usado pelos dois.
- **encerradasNoMes = fechadas no mês com status Encerrada** (decisão do dono), não a
  regra do `volumeDoPeriodo` (abertas no mês que já encerraram). Cancelada não conta.
- **A mediana segue o painel e inclui Cancelada** (cancelar grava `closedAt`), e vem
  arredondada para dia inteiro.
- Mediana de grupo e geral sobre o conjunto, nunca média das sedes.
- Cache de 5 min por mês; `select` só dos campos usados, então dado pessoal nem entra
  na memória da rota.

## 2026-09-25 (leituras do Firestore: o sino parou de reler tudo a cada minuto)

O console marcou 200 mil leituras em 24h. Contando pelo código, o grosso vinha de dois
polls:

- **Sino de notificações — ~300 leituras por minuto por aba.** Cada poll de 60s relia a
  página inteira: 150 notificações (50 × sobra de 3) + 150 estados por usuário (o
  `getAll` cobra até o doc que não existe) + até 150 OS para quem não é Admin. Agora o
  poll chama `GET /api/notifications?probe=1`, que lê **1 doc** (o carimbo da mais
  recente), e só relê a página quando o carimbo muda ou quando a pessoa abre o sino.
  A sonda devolve só a data, nada da notificação.
- **Carga completa das OS — de 5 em 5 min para de 30 em 30.** Ela existe só para
  notar OS apagada (o delta por `updatedAt` não vê exclusão) e relia as ~330 OS.
  Custo aceito: OS apagada some da tela aberta em até 30 min.

Efeito colateral aceito: "lida" marcada em outro aparelho só aparece aqui quando o
sino é aberto ou chega notificação nova.

## 2026-09-24 (nova etapa: Aguardando Execução)

Pedido do dono. **Status novo no banco** (`'Aguardando Execução'`, o 14º), não
reagrupamento: a primeira tentativa foi só traduzir "Aguardando Ações Preliminares"
para a etapa nova, e o dono preferiu a etapa de verdade.

- Fluxo: … Contratação (Ações Preliminares continua lá) → **Aguardando Execução** →
  Em execução. Entra a partir de orçamento aprovado, contrato ou ações preliminares;
  sai para Em andamento ou Cancelada.
- **Não avisa o solicitante** (decisão do dono): é espera interna, e ele recebe o
  e-mail quando a execução começa de fato. Entrou no `blockedStatuses`.
- **Não é marco** da régua; conta como tendo passado das ações preliminares.
- ⚠️ O badge conferia "execucao" antes de "aguardando" e pintaria a etapa como obra
  andando. A ordem inverteu (componente e espelho do teste).
- Página pública de acompanhamento ganhou o degrau entre ações preliminares e
  execução; painel de execução da Caixa abre nela.

## 2026-09-22 (buscar pelo título do e-mail voltou a achar a OS)

Pergunta do dono, vinda de uma thread ao vivo: *"[JV] - Instalação de shafts de
alumínio: por que não apareceu nem sequer para aceitar a OS? Ou alguém recusou a
criação?"*

**Nenhum dos dois.** É a OS-0320, registrada por e-mail em 10/08 15:40 e **aceita** pelo
Cezar no mesmo dia às 20:12. Ela sumiu da tela por dois motivos independentes:

1. **Foi encerrada em 17/08** com o motivo "Demanda concluida", e não estava concluída —
   a conversa seguiu com novo orçamento em 25/08 e autorização do Murilo em 03/09.
   Encerradas ficam ocultas por padrão nas duas telas.
2. **E a busca por título colado devolvia zero**, mesmo com "Mostrar encerradas" ligado.

O defeito é o (2). `matchesSearch` exige TODAS as palavras do termo, e o assunto no
Gmail é `Re: [JV] - Instalação de shafts de aluminio.` — o `jv` virava palavra
obrigatória. A sede gravada na OS é **PJF**, então `jv` não aparece em campo nenhum do
registro.

⚠️ **Os testes existentes não pegavam porque todos partiam da mesma coincidência**: nos
três pares de produção usados (`[SUL 3]`→SUL 3, `[PQL 2]`→PQL 2, `[DT]`→DT), a sigla
entre colchetes era idêntica à sede gravada, e aí cobrá-la saía de graça. Produção não
respeita isso — medido em 22/09: **84 das 275 threads** com `[tag]` no assunto trazem
tag que não bate com a sede (`[PRÉ SUL]`→PSUL, `[DT1]`→DT, `[PQL 01]`→PQL1).

O marcador entre colchetes **não é gravado em campo nenhum**, então nunca teve como
distinguir uma OS de outra: exigi-lo só tinha o efeito de esconder. Agora ele sai do
termo junto com o `Re:`, no mesmo laço e pelo mesmo motivo. Só o do começo — colchete no
meio do termo continua sendo texto do assunto.

Provado em vermelho antes. A correção derrubou um teste antigo (`searchTokens` esperava
`['sul','3','solicitacao']` para `[SUL 3]-Solicitação`); ele guardava a regra anterior e
foi atualizado com o porquê, em vez de o conserto recuar.

Fica em aberto, para a operação decidir: **`JV` é uma sede de verdade no catálogo —
"José Vilar", com zero OS** — e esta OS está em PJF. Ou o marcador do e-mail está
errado, ou ela foi arquivada na sede errada.

## 2026-09-15 (guia rápido do Painel Financeiro, em markdown e PDF)

`docs/guia-rapido-painel-financeiro.md` e o PDF gerado por
`scripts/generate_finance_guide_pdf.py`. Duas páginas, na paleta dos outros dois manuais
da pasta.

⚠️ **Não deu para reusar o `generate_training_guide_pdf.py`**: o conversor dele trata só
escape e `código`. Sem **negrito**, sem tabela markdown e sem citação (`>`) — que é do
que este guia é feito. Os asteriscos sairiam impressos e a tabela viraria um parágrafo
de pipes.

Três coisas que só apareceram ao olhar o PDF gerado, e não ao ler o código:

- a capa desenhava **para fora da margem direita** — três parágrafos passados como três
  colunas de uma linha, com um `colWidths` de um elemento só; o reportlab não reclama;
- **cada linha do markdown virava um parágrafo**, porque o fonte quebra em ~88 colunas:
  texto picado, e `*itálico*` que atravessa duas linhas saindo com os asteriscos, já que
  o regex é por linha;
- as fontes padrão do reportlab desenham **WinAnsi, não Unicode**: `→`, `−`, `⚠️` e `📎`
  sairiam como retângulo vazio. Cada um tem substituto explícito, e o `⚠️` virou o
  desenho da própria caixa de aviso.

O guia abre explicando **o que cada número é** — orçado é a previsão, realizado é o custo
final — e que os dois não baterem é o esperado. Sem isso, lançar dois valores parece
burocracia.

## 2026-09-14 (a tela para de ser cúmplice: criar e editar viram modal)

Do dono: *"tem que melhorar a tela, eu vou culpar a tela em vez do usuário nessa"*.
Ele tem razão, e dá para apontar as três coisas que, juntas, produziram as 83
sobrescritas.

**1. O formulário era um só, fixo embaixo da lista, servindo criar E editar.** O único
sinal de que você estava editando era o texto do botão mudar de "Criar serviço" para
"Salvar serviço" — embaixo de uma caixa de rolagem de 256px, fora do campo de visão de
quem acabou de clicar "Editar" lá em cima. Com 122 itens na lista, esse botão fica a
uma rolagem inteira de distância do que você clicou.

**2. Nada dizia QUAL item estava carregado.** Sem destaque na linha, sem o nome no
formulário. A pergunta "estou mexendo em qual?" não tinha resposta na tela.

**3. E o campo "Código opcional" era, calado, a chave primária.** O id saía de
`slugify(code || name)`. A operação usou o código como código de CATEGORIA — "CIV" em
todo serviço civil — e cada item novo caía no mesmo documento.

O servidor já parou de sobrescrever (`idLivre`, `aabf142`). Isto fecha a outra metade:

- **"+ Novo" no cabeçalho de cada lista** abre um modal limpo. ⚠️ Ele LIMPA o rascunho
  antes de abrir — senão "Novo" herdaria o `id` de uma edição anterior, e o que parece
  criação viraria sobrescrita, que é o defeito de novo com outra roupa.
- **"Editar" abre o mesmo modal**, titulado "Editar serviço" e com o nome do item na
  descrição: *Alterando "Alvenaria". O item continua o mesmo; muda o que está escrito
  nele.* A criação, em contrapartida, promete: *Nenhum item existente é alterado.*
- **O campo código ganhou rótulo e a verdade por escrito**: "Só uma sigla para a lista.
  Pode repetir entre itens — não é o que identifica o registro." Que passou a ser
  verdade com o `idLivre`, e antes não era.
- Os campos ganharam `<label>`; antes havia só `placeholder`, que some quando você
  digita — parte de por que ninguém sabia o que o segundo campo fazia.
- O erro do servidor aparece DENTRO do modal, onde a pessoa está olhando.

Reaproveita o `ModalShell` que já existia (trava de foco, Esc, scroll lock) em vez de
montar outro.

`src/views/configuracoes/modalDeCatalogo.ts` + 7 testes prendem os rótulos: título por
modo, o nome do item na descrição da edição, e nome só de espaços contando como vazio —
para a tela não anunciar "Editar" um item sem nome.

## 2026-09-14 (restauração: 83 serviços que a sobrescrita tinha engolido)

Com o defeito de id consertado, sobrou o estrago. A auditoria guarda `before` e `after`
inteiros de cada gravação, então o que foi engolido não estava perdido — estava só fora
do catálogo.

**Medido: 12 documentos absorveram a taxonomia inteira.** A operação usava o código como
código de CATEGORIA — "CIV" em todo serviço civil, "HID" em todo hidráulico — e o id
saía de `slugify(code || name)`. Então cada serviço novo caía no mesmo documento e
renomeava o anterior:

```
serviceCatalog/civ  35 trocas  → sobrou "Pergolado"
serviceCatalog/hid  27 trocas  → sobrou "Caixa de passagem"
serviceCatalog/cob  23 trocas  → sobrou "Cobertura de quadra"
serviceCatalog/ele  19 trocas  → sobrou "Iluminação do letreiro"
serviceCatalog/are   9 trocas  · ser 9 · mob 8 · pis 6 · pin 5 · esq 5 · cli 5 · sis 3
```

`scripts/infra/restaurar-catalogo-sobrescrito.mjs` (`npm run infra:catalogo:restaurar`,
ensaio por padrão) recria cada nome como documento próprio, com o macroserviço e o
código que ele tinha na hora em que foi digitado. **83 serviços restaurados**: o catálogo
foi de 39 documentos (23 ativos) para 122 (106 ativos) — soma exatamente aditiva, nada
sobrescrito.

Três decisões que o script prende, com o porquê no arquivo:

- ⚠️ **Renomear de propósito e criar-por-cima gravam a mesma coisa.** O critério é a
  CADEIA: documento que troca de nome várias vezes em minutos, com nomes irmãos numa
  taxonomia (Laje, Viga, Pilar, Parede), estava recebendo itens novos. Cadeia de **um
  passo só fica de fora** e sai listada para decisão humana — foram 13, e todas eram
  renomeação deliberada mesmo ("Estrutura Civil" → "Civil e Estrutural", "Móveis" →
  "Mobiliário"…).
- **O molde é por nome, não o último da cadeia.** Se alguém trocou o macroserviço no
  meio, usar o molde final poria os itens anteriores na categoria errada — e
  classificação errada é pior que ausente, porque parece certa.
- **Dedupe pelo slug**, a mesma comparação que o catálogo usa para o id: "Forro
  relacionado à cobertura" e "Forro relacionado a cobertura" são o mesmo item digitado
  duas vezes.

⚠️ **E lê a coleção de auditoria INTEIRA, sem `limit`.** São 2.997 entradas e 252
`catalog.upsert`, das quais 17 ficam fora das 1.000 mais recentes — um `limit`
confortável perderia as cadeias mais antigas em silêncio. O primeiro ensaio, com
`limit(1000)`, achou 84 itens e estava errado nos dois sentidos.

Idempotente: a segunda passada não recria nada, porque compara por nome já existente.
E recusa escrever em id ocupado — o `set` é sem merge, e escrever por cima seria repetir
o próprio defeito com outra roupa.

## 2026-09-14 (criar item do catálogo nunca criava quando o nome já existia)

Relato do dono: *"pessoal tá criando serviços, mas não está salvando — e até aparece
na auditoria"*. As duas metades da frase são verdade ao mesmo tempo, e é isso que
explica o defeito.

**O id do documento vinha de `slugify(code || name)` e a gravação era um
`set(merge: true)` direto nele, sem olhar se já havia alguém lá.** O slug ignora
acento, caixa e pontuação — medido: `"Troca de Lâmpada"`, `"Troca de lampada"`,
`"TROCA DE LAMPADA"` e `"Troca  de  Lâmpada!"` produzem **o mesmo id**. Então criar
um serviço cujo nome colidisse com um existente não criava nada: **renomeava o item
antigo, calado**. A lista não crescia — "não salvou" —, e a auditoria registrava a
escrita normalmente, porque do ponto de vista do servidor ela aconteceu.

Reforçando: todos os 409 de conflito do catálogo estão no **DELETE**; a criação não
tinha nenhum. O front até trata "código repetido" (`catalogApi.erroDoCatalogo`), mas
o servidor nunca emitiu essa recusa — ele preferia sobrescrever.

**Decisão do dono: criar assim mesmo, com id novo** (`alvenaria`, `alvenaria-2`, …)
em vez de recusar por conflito. Quem está classificando uma OS não pode ser barrado
no meio do caminho; o catálogo é dele para arrumar depois. O nome sai exatamente como
foi digitado — o sufixo é só do id, que ninguém lê na tela.

⚠️ **O id explícito continua sobrescrevendo, e é isso que segura o "Editar".** A tela
de Configurações carrega o item no formulário com o `id`, e o botão de desativar manda
`{ ...item, active }`. Sem essa distinção, a correção transformaria editar em duplicar
e desativar em clonar — que seria pior que o defeito original. Há teste para os três
casos.

**A criação rápida da triagem engolia a recusa.** `handleQuickCreateService` e
`handleQuickCreateMacroService` (`InboxView`) eram `try/finally` **sem `catch`**: o
servidor recusava, o `finally` devolvia o botão ao normal e a tela não dizia nada — e
"nada aconteceu" se lê como "salvou". Agora a recusa vira aviso, no mesmo formato das
outras ações da tela. É a mesma família do `ui-truthfulness`: ali a interface cantava
sucesso sem confirmação; aqui ela não cantava nada, o que dá no mesmo para quem olha.

**E o painel deixou de adivinhar qual item acabou de nascer.** A triagem procurava o
item recém-criado pelo NOME na lista devolvida (`.reverse().find(...)`). Com dois itens
de mesmo nome — que agora podem existir — essa busca escolheria um dos dois por sorte,
e classificaria a OS no errado sem avisar. O POST já devolvia `record` com o id que o
servidor decidiu; passou a ser ele quem seleciona.

**Teste**: `tests/unit/catalogoIdLivre.test.ts` (8 casos). Cobre o sufixo, o teto de 50
tentativas, as quatro grafias que colidiam, e os três casos de id explícito. Confirmado
que reprova o comportamento antigo: revertendo a linha do id, "criar sobre um slug
ocupado nasce num documento novo" falha.

## 2026-09-11 (o gráfico de categorias parava de partir a mesma categoria em duas)

Pedido: classificar as 8 OS que tinham ficado sem macroserviço enquanto o painel
esteve fechado. Ao conferir o resultado, apareceu outra coisa.

**O `KpiView` agrupava por `macroServiceName`.** O nome é um retrato tirado no dia em
que a OS foi classificada, e renomear o item do catálogo não reescreve os retratos
antigos. Medido em produção em 11/09/2026: **seis macroserviços renomeados, 176 das 287
OS com o nome velho gravado**.

```
[estrutura-civil]  catálogo: "Civil e Estrutural"     nas OS: "Estrutura Civil"×121
[moveis]           catálogo: "Mobiliário"             nas OS: "Móveis"×16
[portoes]          catálogo: "Serralheria"            nas OS: "Portões"×15
[coberta-fachada]  catálogo: "Cobertura e Imperm..."  nas OS: "Coberta e Fachada"×14
[esquadrias]       catálogo: "Esquadrias e Vidraças"  nas OS: "Esquadrias"×7
[paisagismo-poda]  catálogo: "Aréas Externas"         nas OS: "Paisagismo e Poda"×3
```

⚠️ **Isso é o próprio número que a operação levantou.** A Larissa escreveu em 04/09
"identificamos a necessidade de aprimorar essa categorização", com Estrutura Civil
concentrando 59 de 90 — e esse 59 saiu de uma soma que não sabia que "Estrutura Civil" e
"Civil e Estrutural" são o mesmo id. O painel desenhava 21 barras para 18 categorias.

A regra virou `rotuloDeCategoria` em `src/views/kpi/calculos.ts`, com 5 testes: **o id
manda, o catálogo dá o nome de hoje**, e o nome gravado só entra quando o id não está
mais no catálogo — a mesma regra que `resolverClassificacao` usa na Inbox. "Não
classificada" continua à vista.

Provado em vermelho antes: com o agrupamento por nome, dois dos cinco testes falham
(duas OS do mesmo id caíam em barras separadas, e o nome velho vencia o do catálogo).

**Backfill das 8 OS**, com nota no histórico de cada uma dizendo que foi backfill e por
quê, para a decisão poder ser conferida sem reler o e-mail:

| OS | ficou | base |
|---|---|---|
| OS-0380 | Segurança e Proteção | câmeras da sede, equipe Redes |
| OS-0383 | Civil e Estrutural / Reforma | remanejar porta dupla dos laboratórios, vão de 1,88 m |
| OS-0387 | Hidráulica | "Manutenção Banheiros"; serviço em aberto — a conversa não diz qual material |
| OS-0409 | Mobiliário / Reposição de móveis | compra das lousas da coordenação |
| OS-0419 | Civil e Estrutural / Reforma | demolir balcão, iluminação, pontos de rede |
| OS-0425 | Hidráulica | laudo de potabilidade do reservatório |
| OS-0163 | Civil e Estrutural / Estrutura de concreto | tampa 58x58, forma de ferro + concreto |
| OS-0231 | **Cobertura e Impermeabilização** / Recuperação de coberta | goteiras em pátio são coberta, não estrutura |

⚠️ **E não eram 8 OS sem classificação, eram 30.** As 8 eram as que estavam *presas* pelo
painel fechado; as outras 22 sempre puderam ser classificadas e ninguém classificou.
Seguem em aberto.

## 2026-09-11 (desativar item do catálogo — e a classificação parar de sumir junto)

Relato: a Larissa tentou excluir um item do catálogo e recebeu "Falha ao excluir item do
catálogo." — sem motivo nenhum. Ela é gestora e **pode** excluir; a recusa não era de
permissão.

Medido em produção antes de mexer: **16 dos 20 macroserviços e 23 dos 27 serviços não
podem ser excluídos**, e **12 dos 12 materiais** também não. Estão vinculados a OS ou têm
filhos, e esse vínculo é permanente por desenho — apagar o item deixaria a OS antiga
apontando para o nada. Ou seja: para quase todo o catálogo, "Excluir" nunca foi o caminho
de limpeza. Era só o botão que existia.

O caminho é **desativar**: o item sai dos seletores e as OS antigas continuam legíveis.
O campo `active` já existia e o `readCatalog` já filtrava por ele — faltava o botão.

⚠️ **MAS LIGAR O BOTÃO ASSIM APAGARIA CLASSIFICAÇÃO EM SILÊNCIO.** A InboxView resolvia a
classificação com `catalogo.find(...)?.id || ''`. Item que o catálogo não conhece mais
vira **vazio** no próximo "Salvar painel" — a OS perde macroserviço e serviço, e o
histórico registra como se alguém tivesse editado. A armadilha estava adormecida só
porque nenhum item de produção está inativo hoje; desativar o primeiro é exatamente o que
dispara.

A regra saiu de dentro da tela para `src/views/inbox/classificacao.ts`, com 9 testes: **o
catálogo manda enquanto conhece o item; quando não conhece mais, o que a OS já registrou
fica.** Três limites que os testes prendem:
- vazio continua vazio — "Definir na triagem" é uma escolha, e apagar de propósito vale;
- **o nome só sobrevive junto com o id** — nome antigo sob id novo daria uma OS dizendo
  "Elétrica" e apontando para outro macroserviço, pior que perder a classificação, porque
  parece certo;
- serviço não sobrevive sozinho se o macroserviço caiu — classificação pela metade é pior
  para somar por categoria do que nenhuma.

Nos dois seletores, `opcoesComOAtual` acrescenta o item que a OS já tem marcado como
"(fora do catálogo)". Sem isso o campo aparece em branco numa OS classificada, e quem
olha conclui que ela nunca foi classificada.

Na tela de Configurações: botões Desativar/Reativar nas três listas, nome riscado quando
inativo, e o catálogo daquela tela passa a ler `?incluirInativos=1` (só Admin/Gestor) —
senão o item desativado sumiria da própria tela que o desativou.

De quebra, as 12 recusas de vínculo do `api/catalog.js` viraram `409` com o motivo escrito
("Não é possível excluir: existem serviços vinculados a este macroserviço."), e o
`catalogApi` deixa 409/404 chegarem à tela como `UserFacingError`. A Larissa passa a ler
por que não deu, em vez de "falha inesperada".

Verificado no emulador, OS-0006 classificada em Elétrica com o macroserviço desativado: o
seletor oferece 6 macroserviços **sem Elétrica**, a OS mostra "Elétrica (fora do
catálogo)" com "Troca de luminárias", e depois de "Salvar painel" o Firestore continua com
`macroServiceId: "eletrica"` / `serviceCatalogId: "troca-luminarias"` — que é o salvamento
que antes zerava os quatro campos.

## 2026-09-10 (classificar deixou de fechar quando a obra começa)

Relato: "não tem como editar o Macro Serviço e o Serviço depois de aceitar a OS,
correto?". Correto no efeito, **mas o corte não era a aceitação** — aceitar leva a
"Aguardando Parecer Técnico", e ali o painel continuava aberto. Ele fechava na entrada
da **execução**.

A regra era uma lista de sete status escrita à mão (`TRIAGE_VISIBLE_STATUSES`).

⚠️ **E ela nem batia com as próprias etapas.** "Aguardando Ações Preliminares" é da
etapa **Contratação**, igual aos dois status logo acima dela — que tinham painel.
Dentro de uma etapa só, dois editavam e um não. Isso é lista que ficou para trás
quando as seis etapas nasceram, não decisão.

Medido em produção antes de mexer: **de 131 OS vivas, 29 ficavam fora do painel** — 25
"Em andamento", 2 "Ações Preliminares", 2 "aprovação da manutenção". Dessas, **8 sem
classificação e sem caminho para ganhar uma**: OS-0380, 0383, 0387, 0409, 0419 e 0425
com macroserviço E serviço vazios; OS-0163 e 0231 com macro e sem serviço. As outras 21
estavam classificadas, mas **a correção também estava bloqueada**.

Isso conversa com o que a Larissa levantou em 04/09 — "identificamos a necessidade de
aprimorar essa categorização", com Estrutura Civil concentrando 59 de 90. Parte da
distorção pode ser classificação que ninguém pôde ajustar depois que a obra começou.

A lista virou `isTicketOpen(panelStatus)`: enquanto a OS está viva, os atributos dela
podem ser corrigidos. Fecha em Encerrada e Cancelada.

⚠️ **O SERVIDOR NUNCA BLOQUEOU ISTO.** `macroServiceId`, `serviceCatalogId` e os nomes
estão na allow-list do PATCH desde sempre — a trava era só de tela. Abrir aqui não
afrouxa autorização: o território e o papel seguem conferidos pelo `canUserAccessTicket`
do handler.

A triagem INICIAL (aceitar ou cancelar) continua presa a `Nova OS`, no bloco próprio:
corrigir a classificação de uma obra em andamento é outra coisa que decidir se a OS
entra.

Verificado no emulador com OS "Em andamento": o painel aparece, Macroserviço e Serviço
ficam editáveis, a cascata Macro→Serviço funciona, e gravou —
`macroServiceName: "Elétrica"`, `serviceCatalogName: "Troca de luminárias"`, com o
histórico registrando "Painel da OS atualizado: macroserviço · serviço."

## 2026-09-10 (os dois últimos fios do financeiro velho)

Sobravam duas amarras depois que o editor de cotações saiu.

**Indicadores.** A aba Financeira e o filtro de Fornecedor liam contratos e
pagamentos. ⚠️ **O `tsc` guiou a remoção**: fixar `perspective` como constante
`'managerial'` fez o compilador listar cada comparação impossível — cinco pontos, em
vez de caçar 23 ocorrências à mão. Saíram a aba, os gráficos financeiros, o filtro de
Fornecedor (que sem contrato só oferecia "Todos os fornecedores") e, em cascata pelo
eslint, os quinze cálculos que só eles usavam. **KpiView: 2.159 → 1.561 linhas.**

**E-mail à Diretoria.** O corpo montava cotações e contrato via `fetchProcurementData`.
Não é perda de conteúdo: com as subcoleções vazias em todas as 281 OS, os `metricRows`,
os `detailCards` e o bloco do contrato **nunca chegaram a sair num e-mail**. O aviso
continua igual no que de fato entregava — corpo, parecer técnico e as fotos da OS.

Com os dois cortados, caiu o resto: `api/procurement.js`, `financeCommands.js`,
`procurementAccess.js`, `procurementApi.ts`, `executionFlow.ts`,
`procurementClassification.ts`, `inbox/types.ts`, sete tipos financeiros, a hidratação
de contrato/medição/pagamento no `ticketsApi` (⚠️ conferido: o payload de
`TrackingProcurementSummary` **não era consumido por tela nenhuma** — a página pública
só lê `.ticket`), as rotas `/api/approvals` e `/api/finance` do `vercel.json`, e quatro
arquivos de teste.

⚠️ **O QUE FICOU DE PROPÓSITO.** A tela de Auditoria mantém os rótulos das 235 ações
(`procurement.quotes.save` e as outras três) — são texto, não dependem do código
removido, e sem eles o histórico viraria linha sem nome. `auditLogs` é coleção própria
e não foi tocada.

Verificado no navegador contra o emulador: Indicadores abre como "Painel Executivo",
14 gráficos, 18 SVGs, **zero erro de console**, sem aba Financeira e sem menção a
fornecedor. 1358 unitários, tsc limpo, build verde, e o eslint do projeto saiu de 32
para 30 erros (todos pré-existentes, nenhum meu).

## 2026-09-10 (o Painel Financeiro passa a responder a pergunta que fazem)

Fui medir antes de desenhar. Das **281 OS de produção**: **zero** cotações, **zero**
contratos, **zero** medições, **zero** pagamentos, **zero** diretores designados,
**zero** e-mails de pagamento disparados. O painel anterior tinha 2.293 linhas para
acompanhar medição e liberação de contratos que nunca existiram.

⚠️ **E deixava gente presa.** Oito OS esperando aprovação de uma diretoria que nunca
foi cadastrada: 5 em "Aguardando Aprovação do Orçamento", 3 em "Aguardando Aprovação
da Solução". Mais 12 em "Aguardando Orçamento", esperando um orçamento sem lugar para
ser registrado.

A pergunta que a operação faz está escrita na thread de 04/09 — Larissa: *"registrar
todos os custos envolvidos... parâmetros para comparar serviços da mesma categoria"*.
O painel respondia "quanto já liberei desta medição". São perguntas diferentes.

A tela nova é **tabela, no formato da Gestão**, por causa dessa frase: comparar exige
ver muitas OS ao mesmo tempo, e o acordeão mostrava uma por vez. Dois campos por
linha, editáveis na própria linha — orçado e realizado. Sem aprovação, sem diretoria.

⚠️ **VAZIO NÃO É ZERO, e é o assunto do arquivo inteiro.** Uma OS orçada em R$ 2.000 e
ainda não paga, com o vazio virando zero, apareceria como "-100%, economizou tudo" — e
toda OS em andamento faria isso ao mesmo tempo, somando na economia do período. A
variação só existe com os DOIS lados preenchidos.

⚠️ **A "DIFERENÇA COMPARÁVEL" SÓ CONTA AS OS COM OS DOIS LADOS, e o denominador vai à
vista.** Subtrair o cartão "realizado" do "orçado" dá a diferença entre duas amostras
diferentes, não a economia. E sem o "em N OS", um "R$ 0,00" não distingue "bateu
certinho" de "não havia o que comparar".

⚠️ **CAMPO APAGADO GRAVA `null`, não some do objeto.** O merge do Firestore com a
chave ausente mantém o valor velho: quem limpasse o realizado veria o número voltar no
reload, sem erro nenhum. Conferido no emulador — limpar grava `realizado: null`.

⚠️ **SALVA AO SAIR DO CAMPO E SÓ SE MUDOU.** Por tecla mandaria "2", "24", "240" ao
servidor; sem a segunda guarda, passar com Tab carimbaria `atualizadoPor` em toda OS
que o cursor tocasse.

O campo entrou na allow-list do PATCH como **operacional**, não territorial: registrar
custo não move a OS de sede, então o Gestor grava — dentro do território dele, que o
`canUserAccessTicket` do handler já confere. O **Diretor não entra**: dar escrita a
quem só aprovava seria reconstruir o fluxo que acabou de ser tirado.

As quatro regras de conta foram provadas contra mutação (vazio→zero, divisão por zero,
soma de meia-preenchida, apagar que não apaga): as quatro reprovam.

Verificado no emulador ponta a ponta: 3 OS preenchidas dão -220, +140 e 0, o resumo
mostra **-R$ 80,00 em 3 OS**, e os valores estão no Firestore com quem gravou e quando.

⚠️ **O CÓDIGO ANTIGO NÃO FOI APAGADO** — só a tela foi trocada. Ver a nota no fim
desta entrada: o aparelho financeiro tem ~5.700 linhas e alcança o editor de Cotações
da Inbox e os gráficos de fornecedor dos Indicadores, não as 3.200 de uma tela só.

## 2026-09-10 (o aviso de chuva mandava a goteira dos outros)

Todo mundo recebia a lista inteira. Medido em produção antes de mexer: **10 pessoas
marcadas, 7 pontos de goteira abertos em 6 sedes, e 7 dos 10 são Gestores que
respondem por 3 ou 4 deles.** Quem cuida do Eusébio recebia a goteira do SUL1 de
madrugada — ruído que ensina a ignorar o alerta, e informação de sede que não é dela.

O corpo passou a ser montado **por pessoa**, com a lista recortada pelo mesmo
`canUserAccessTicket` que decide o que ela abre na tela. Um aviso que mostra OS que a
pessoa não consegue abrir é um convite a procurar uma OS que, para ela, não existe.

Conferido pelo caminho de produção, com o `montarEmail` de verdade: Thais recebe 4
(ALD, DL, EUS), Rafael 3 (DT, DT2, SUL1), os dois Admin continuam com 7.

⚠️ **QUEM NÃO TEM CADASTRO CONTINUA VENDO TUDO**, de propósito, e são dois casos: o
endereço de `RAIN_ALERT_TO` — a rede que existe para o aviso não parar de sair no dia
em que ninguém marcou a caixinha — e o `?para=` de simulação. Recortar por um
território que não existe daria lista vazia, e a rede deixaria de ser rede exatamente
quando é acionada.

⚠️ **LISTA VAZIA NÃO CANCELA O AVISO.** Quem responde por sedes sem goteira marcada
continua sendo avisado de que choveu, com "nenhuma OS marcada" escrito. É a regra que
`linhasDeGoteira` já aplicava: ausência é dita, não omitida. Sumir com o e-mail faria a
pessoa concluir que o alerta parou de funcionar.

⚠️ **O ERRO CARO ERA "vazio = manda tudo"** — a mesma armadilha do filtro da Gestão com
o sinal trocado. Lá lista vazia quer dizer "todas"; aqui querer dizer isso devolveria a
goteira de todo mundo justamente para quem não tem nenhuma. Há teste para isso, e ele
foi provado contra três mutações.

⚠️ **`siteId` e `regionId` PASSARAM A VIAJAR no ponto de goteira**, sem aparecer no
papel: `canUserAccessTicket` casa primeiro por id, e `sede` é o código, que ele aceita
mas por texto. Sem os ids, uma sede com código escrito diferente do catálogo sairia da
lista de quem responde por ela — em silêncio.

⚠️ **DISCORD E TELEGRAM NÃO SÃO RECORTADOS**, e não é esquecimento: um webhook não tem
destinatário para consultar. Quem entra no canal vê a lista inteira. Nenhum dos dois
está configurado em produção hoje; se forem, é isto que vale.

## 2026-09-10 (a remoção de 31/08 deixou quatro pontas soltas)

`authz-negativa.mjs` reprovava, e como a cadeia do `test:integration` usa `&&`, ela
**parava ali** — os 13 arquivos seguintes nunca rodavam. Estava assim desde 31/08.

A causa: o commit `6fa8f00` removeu o retrato de UMA OS em PDF ("superado pela
Lista") e limpou o produto por completo — botão, cliente, rota, handler, `ticketPdf.js`
inteiro. Ficaram quatro referências ao que não existe mais:

1. `authz-negativa.mjs` afirmava território em `?route=ticket-pdf`. ⚠️ **Rota
   desconhecida cai no handler genérico de tickets**, então ele recebia 200 com a
   LISTA DE OS em JSON e reprovava por "não é um PDF" — barulho que escondia o que o
   bloco existe para vigiar.
2. `matriz-de-autorizacao.mjs` tinha a regra `tickets:ticket-pdf`. A guarda de regra
   órfã dela **pegou certo** — foi ela que apontou.
3. `package.json` citava `tests/exportar-pdf-da-os.e2e.spec.ts`, apagado no mesmo
   commit, nos **três** scripts de e2e. `npm run test:e2e` não conseguia nem começar.
4. `lifecycle-fixtures.mjs` descrevia o corte "do PDF" num comentário.

**O bloco foi repontado para `lista-pdf`**, que é o documento que circula hoje — e
cuja proteção territorial **não tinha teste nenhum**. Verificado: o Gestor recebe um
PDF com "1 de 2 OS", sem a OS da região alheia que ele pediu no corpo, e com "1 OS
fora do seu território" escrito no cabeçalho.

⚠️ **A LISTA NÃO RECUSA COM 403 — ela CORTA.** O corpo vem do cliente, então o
servidor confere OS a OS. Afirmar 403 ali seria afirmar um comportamento que a rota
nunca teve.

⚠️ **E TEM CONTROLE.** Para o Admin as duas OS aparecem: sem isso, "OS-0003 não está
no papel" passaria também se o PDF viesse vazio ou o extrator lesse errado.

O portão de papel (Admin+Gestor) ficou em `authz-negativa` e **não** na matriz: a
matriz sonda com GET, e `lista-pdf` é POST — o GET responde 405 antes do portão, então
a linha diria "todos passaram" sem ter medido papel nenhum.

⚠️ **E OS TESTES NOVOS DE ONTEM POLUÍAM.** Criar OS pelo caminho de verdade enfileira
o aviso ao gestor; deixado para trás, ele ocupava vaga no lote de `outbox-starvation`,
que reprovava com "encontrados=4 de 5" — vermelho num arquivo sem relação nenhuma. Só
apareceu ao rodar a suíte DUAS vezes seguidas, que é como está verificado agora.

Suíte de integração inteira: **21 arquivos, verde, duas execuções seguidas.**

## 2026-09-10 (a conversa que nunca deixava de ser órfã)

Relato: "ela enviou mensagem aos interessados mas não foi? tive que vincular uma
resposta sendo que já existia". Fui à produção, na OS-0417. **São dois fatos, e só um
é bug.**

**A mensagem FOI enviada.** Log: `19:53:45 outbound success` para o solicitante com os
8 interessados em cópia. O que confundiu foi o RELÓGIO: o histórico marca a hora do
NAVEGADOR de quem escreveu, e a máquina dela está 9min19s adiantada — defasagem
idêntica nas duas entradas dela (comparando `time` com o `updatedAt` do servidor) e
zero na do Guilherme. O histórico dizia 20:03; o servidor gravou 19:53:42 e o e-mail
saiu 3 segundos depois. ⚠️ **A linha do tempo da OS não é uma linha do tempo** quando
duas pessoas com relógios diferentes escrevem nela — aqui chegou a inverter a ordem
dos fatos. Não consertado ainda; fica anotado.

**O bug é o vínculo.** Existem DUAS threads: `19f901f8…`, a conversa humana, que
pertencia à OS-0263 **apagada em 12/08**, e `1a087bbc…`, a que o Serv3 abriu ao
responder. A OS-0417 nasceu da conversa antiga e **nunca tomou posse dela** — medido,
`emailThreads` não tinha documento nenhum apontando aquela thread para OS viva alguma.
Aí os quatro caminhos de vínculo falharam todos e sobrou o quinto: a lápide.

Anexar uma mensagem solta NUNCA transferia a posse da conversa. Três mensagens da
mesma thread caíram na fila — 12/08, 07/09 e 09/09 —, a segunda virou a OS-0417 e a
terceira ainda assim foi descartada. **Das 65 mensagens soltas da base, 30 têm esse
motivo.** A thread estava condenada a cair na fila para sempre.

Agora anexar (ou criar OS a partir de) uma mensagem solta registra a thread na OS de
destino: a decisão de quem triou passa a valer para as próximas.

⚠️ **DOCUMENTO PRÓPRIO, não `emailThreads/{ticketId}`.** Uma OS participa de duas
conversas; escrever no documento da OS sobrescreveria o `gmailThreadId` da outra e as
respostas dela passariam a se perder — seria trocar de bug.

⚠️ **A LÁPIDE NÃO AFROUXOU**, e duas das cinco verificações do teste existem só para
provar isso: thread de OS apagada SEM OS viva continua caindo na fila e não ressuscita
como OS nova. É a regra que nasceu das 105 OS da universidade.

O teste ficou vermelho antes, com a mensagem exata de produção (`motivo: os-apagada`).

## 2026-09-10 (os filtros mostravam sede que a pessoa não acessa)

Suspeita: "a Thais vê nos filtros um monte de sede que ela nem tem acesso". Medi com a
função real de acesso contra a base: **Gestão e Inbox já estavam certos** — os dois
derivam da lista de OS, que o servidor escopa na carga inicial E no delta. Thais vê 60
de 281 OS, 6 sedes; o catálogo tem 23.

Mas a suspeita estava certa em dois outros lugares:

**A fila de mensagens soltas** oferecia `catalogSites` inteiro — as 23 sedes — a
qualquer Gestor. E o buraco não era o seletor: **o POST não conferia nada.** Medido no
teste vermelho, o Gestor de PQL3 criou uma OS em SUL3 e recebeu **HTTP 201**. A OS
nasce e sai da vista de quem a criou no mesmo instante, porque toda leitura passa por
`canUserAccessTicket`.

⚠️ **A recusa mora no servidor, não no seletor.** Esconder a sede da lista é conforto
de tela e não vale como controle — bastava forjar o corpo do POST. As sedes permitidas
passam a vir do servidor junto com a fila, calculadas por `buildAllowedScope`: refazer
essa regra no navegador seria uma segunda implementação, e as duas divergem no dia em
que só uma mudar.

⚠️ **A FILA CONTINUA SEM ESCOPO** — isso é de propósito. Mensagem que ainda não virou
OS não tem território, e quem tria precisa ver o que chegou. O que ganhou escopo é para
ONDE ela pode ir.

**Nos Indicadores**, o recuo dos seletores de grupo e região lia o catálogo inteiro
quando o período escolhido não tinha OS: quem tem duas regiões via as onze só por
escolher um mês vazio. Agora recua para as OS da própria pessoa, que já vêm escopadas.

## 2026-09-04 (a lista da Gestão desenhava OS por cima de OS)

Relato: "as OS tão sendo comidas, uma em cima da outra, provavelmente quando o título
é mais que 2 linhas". Era isso, e a causa estava escrita no código como uma garantia
que nunca valeu.

`drawTable` tinha `rowH = 15` fixo e passava `lineBreak: false` em cada célula,
confiando que nada quebraria. **O pdfkit 0.19.1 ignora esse `lineBreak` quando há
`width`** — medido: `heightOfString` devolve o mesmo valor com ele ligado ou desligado
(20,8pt onde uma linha mede 8,3). Assunto de 115 caracteres — há vários em produção —
quebrava em duas linhas dentro de uma faixa de 15pt, e a segunda linha era desenhada
por cima da OS seguinte. Reproduzido com os 30 assuntos mais longos da base: o defeito
aparece na primeira linha, e até o cabeçalho vinha partido ("MARC / OS").

A altura agora é **medida em linhas**, não presumida.

⚠️ **Contando LINHAS, e não a altura crua.** A primeira versão somava `heightOfString`
ao respiro e engordava TODA linha em ~3pt (a medida já traz entrelinha) — o relatório
gerencial, que só tem células de uma linha, mudaria de desenho sem ninguém ter pedido.
Gerei o documento antes e depois e vi as tabelas escorregando. Contando linhas, o caso
de uma linha cai exatamente em 15pt e só o que quebra cresce; conferido página a
página, **o relatório gerencial ficou idêntico**.

Coluna Marcos de 42 para 50pt: medido, "MARCOS" pede 38pt de largura útil e a coluna
dava 30. Os 8pt saem do Assunto, que é a coluna elástica.

Os testes novos afirmam **posição**, não conteúdo — o texto sempre esteve lá, só
sobreposto; nem `tsc` nem teste de conteúdo pegariam isto. Provados vermelhos contra o
código antigo. A lista agora ocupa 3 páginas onde dizia 2.

## 2026-09-04 (sugestão de interessados, medida por sede)

O campo de interessados era uma caixa de texto vazia: para pôr alguém em cópia é
preciso SABER e DIGITAR o endereço. Medido em produção: 239 das 244 OS têm
interessados, com 112 endereços distintos — o hábito existe, só não estava em lugar
nenhum que a tela conseguisse ler.

⚠️ **Por sede, e não global — foi a medição que decidiu, não gosto.** No ranking
global só QUATRO endereços passam de 70% das OS, e são justamente os que já entram em
tudo: sugerir eles não acrescenta nada. O que varia é a sede, e varia forte —
`diretoria@christus.example` está em 76% das OS de PQL1 e em 7% do geral. Num
top-10 global ficaria em trigésimo; para quem abre uma OS de PQL1, é a terceira pessoa
mais provável.

Sem consulta nova (deriva de `tickets`, que já vive no contexto) e com piso de
amostra: abaixo de 3 OS na sede a resposta é lista vazia — com uma OS, o primeiro
endereço que alguém copiou apareceria como "100%", número que parece medida e é acaso.
Quem já está em cópia sai da lista, o que apaga os quatro onipresentes sem precisar de
regra para eles.

⚠️ **Ainda não foi visto renderizado** — o emulador caiu repetidamente na hora de
conferir. A função foi verificada contra os dados de produção; os chips na tela, não.

## 2026-09-04 (o reparo do histórico curava a fonte errada)

Pedido para rodar `separar-motivo-do-aviso.mjs --apply` em produção. Fui conferir o
alvo antes e o script não teria feito nada de útil.

**O histórico mora em dois lugares**: o array `history` no documento e a subcoleção
`historyEntries`, que passa a valer assim que `historySubcollectionReady` fica true. O
script lia só o array. E a rota pública de acompanhamento hidrata ANTES de filtrar —
`readTicketHistoryFromSubcollection` **ignora o array embutido** quando a subcoleção
existe.

As duas OS afetadas (OS-0202 e OS-0355) têm a flag ligada. Rodar como estava teria
reparado o campo que ninguém lê e deixado o vazamento de pé **exatamente na página que
o reparo existe para proteger** — e teria reportado sucesso.

O script passou a curar as duas fontes. Na subcoleção o aviso é a mesma entrada
encurtada (mantém id, time e autor) e o motivo nasce como documento novo, `internal`.

⚠️ **O motivo ganha 1ms.** No array, a posição ordena; na subcoleção a leitura é
`orderBy('time','asc')`, e com o mesmo instante nos dois quem desempata é o nome do
documento, que é um hash — o motivo podia aparecer ANTES do aviso que ele explica. 1ms
é a menor distorção que torna a ordem determinística, e ela cai numa entrada interna.

Testado no emulador primeiro, com o defeito semeado nas duas fontes e a flag ligada:
depois do reparo, o filtro público devolve o aviso e não devolve o motivo. Rodado em
produção em seguida — **2 OS, 2 entradas na subcoleção** —, conferido OS a OS pelo
mesmo filtro que a rota usa, e a segunda passada acusa 0 nas duas fontes.

Os motivos eram "duplicada" e "Solicitação incorreta" — inofensivos, como eu já tinha
dito. O que não era inofensivo era o caminho.

## 2026-09-04 (volume por categoria — a pergunta que o dado respondia e a tela não)

Veio de uma thread de e-mail entre Murilo, Larissa, Rafael e Cezar sobre o que falta
no Serv3. Do checklist do Murilo, esta era a única pergunta em que o dado estava
pronto e a tela não respondia.

Medido em produção: **92% das 226 OS têm macroserviço preenchido** (76% têm o serviço
específico). Mesmo assim, "quantas OS de cada categoria" só existia agrupado por
CUSTO, na aba Financeira — e custo é **zero em todas as 226 OS da base**. A pergunta
tinha resposta e não tinha onde aparecer.

Gráfico novo na aba Gerencial, largura cheia, deitado (os nomes são longos: "Acabamentos
e Divisórias" em pé se atropela). Com o filtro de sede ligado, o mesmo gráfico responde
"quais categorias concentram na sede X" — a pergunta seguinte da lista.

**Por macroserviço, e não pelo serviço específico**: 14 contra 24 categorias, com 92%
de preenchimento contra 76%. Mais barra e menos dado é o pior dos dois lados.

**"Não classificada" fica à vista** — são 18 OS. Categoria que a operação não preencheu
é justamente o que o painel precisa mostrar, e escondê-la faria o total do gráfico não
bater com o card de Volume logo acima.

`volumePorSede` virou **`volumeAgrupado`**: a função sempre foi genérica (o agrupador
vinha por parâmetro) e o nome passou a mentir quando a mesma conta virou o gráfico de
categorias. Nome que mente é o defeito que este painel mais produziu.

**Um defeito que só a tela mostrou**, com os testes verdes: com poucas categorias, os
rótulos do eixo não alinhavam com as barras. Era o `barSize` fixo — removido, o
Recharts dimensiona pela faixa e alinha. Conferido com 3, 6 e 13 categorias.

A conta fecha nos três lugares: categoria 13, sede 13, card de Volume 13. Com a sede
filtrada, 6 nos três.

## 2026-09-04 (Colégio ou Universidade, nos Indicadores)

Pedido do dono: *"se eu quiser ver todas as OS do Colégio eu não consigo, sempre
filtra por região"*. Os Indicadores ofereciam uma região por vez, e as cinco regiões
do colégio não tinham como ser somadas.

**O campo já existia e nunca tinha sido usado.** `region.group` está no catálogo desde
o começo, com um valor por região, e não era lido em lugar nenhum — nem aparece nas
Configurações. Conferido em produção antes de qualquer código: as cinco regiões do
colégio têm `operacao`, a Universidade tem `universidade`, **209 OS de um lado e 15 do
outro**, e todas as 224 têm `regionId` casando com o catálogo. Não era preciso campo
novo nem migração — era preciso ler o que já estava lá.

**"Unidade"**, o seletor novo, vem ANTES da região porque é o degrau de cima: escolhido
o Colégio, a lista de regiões e a de sedes já vêm recortadas. Ele só aparece quando há
mais de um grupo — com um só não recorta nada e seria mais um controle para ler.

Duas decisões de honestidade no resolvedor: grupo desconhecido devolve o **próprio
valor** em vez de um rótulo genérico (quem cadastrar um grupo novo precisa VER que ele
apareceu estranho, em vez de encontrá-lo somado a "Colégio"), e OS que não resolve
região nenhuma fica **sem grupo** — chutar "Colégio" porque é a maioria seria o erro
que este arquivo evita em todo lugar. O `bn`/`bn-uni`, que é o mesmo prédio em duas
regiões, cai do lado certo pela sede; tem teste.

Verificado no emulador com a conta que importa: **Colégio 3 + Universidade 10 = 13**,
o total sem filtro. A partição é exata — nenhuma OS perdida, nenhuma contada duas
vezes, e os sub-totais (em curso, concluídas, canceladas) também fecham.

De lambuja: o `seed-emulator.mjs` não gravava `group` nas regiões, então o emulador
não reproduzia o catálogo de produção. Corrigido — é para isso que o seed existe.

## 2026-09-04 (o dia deixou de ser só visita)

Observação do dono, com print: a Hoje abria com *"Nada marcado para hoje — ninguém
prometeu vir"* enquanto havia trabalho com data logo abaixo, em "Trabalho interno".

**A causa.** "Marcado para hoje" lia só `compromissos` — quem prometeu vir. O trabalho
interno vem de outra fonte (`nextAction` / sugestão do sistema) e nunca chegava lá:
`agendaGroupOf` mandava para "Trabalho interno" TUDO que fosse interno e não estivesse
no futuro, inclusive o marcado para hoje às 9h. Eram duas metades do mesmo dia em dois
lugares, e a de cima dizia que o dia estava vazio.

**O que mudou.** Interno com data de HOJE sobe para a pauta do dia. O bloco passou a
ter duas partes: as visitas por horário, e o trabalho interno nos MESMOS cartões do
resto da tela — porque é neles que estão "Feito", "Amanhã" e "+3 dias". Rebaixá-los a
uma linha de texto para caber na lista tiraria justamente o que resolve o dia.

**O atrasado fica onde estava**, por escolha do dono entre as duas leituras possíveis.
"Marcado para hoje" tem que continuar dizendo a verdade sobre o dia: item de 18/08 não
é de hoje, e empurrá-lo para lá transformaria a pauta em backlog — que é o que esta
tela existe para não ser.

**Um efeito de segunda ordem que quase passou:** `exigemAcaoAgora` somava
`COBRAR + INTERNAL`, então mover o interno de hoje faria a nota do card "Hoje"
encolher sem nada ter melhorado. O contador agora soma também o interno que está na
pauta do dia — ele mudou de lugar na tela, não de natureza.

Verificado no emulador nas três combinações, incluindo a que eu quase não testei: só
interno, e **visita + interno no mesmo dia** — onde a visita podia aparecer duas vezes
(linha e cartão) e não aparece. Quatro testes existentes mudaram de expectativa porque
a regra mudou; três novos travam a regra nova.

## 2026-09-03 (a Gestão no telefone e no notebook pequeno)

A tela era uma tabela de onze colunas e mais nada. No telefone isso não é "apertado":
é arrastar de lado para ler cada OS, com a coluna de ações grudada por cima do que se
está lendo.

**Dois desenhos, um conteúdo.** Abaixo de 1024px cada OS vira um cartão — leitura de
cima para baixo, que é a que o polegar faz. Nenhuma coluna foi cortada no caminho: o
que a linha mostra, o cartão mostra, inclusive o selo de "travada". Quem está na sede,
no celular, é justamente quem precisa saber por que a OS não anda. `FaixaDeMarcos`,
`AcoesDaOs` e `SeloDeBloqueio` saíram para o módulo e servem os dois desenhos — duas
cópias do mesmo conteúdo seriam a divergência de sempre.

**O corte é em 1024, e não em 768, porque foi medido.** É a partir de 1024 que a
tabela cabe sem rolagem horizontal. Cortar em 768 daria a um tablet uma tabela que ele
não comporta — o pior dos dois desenhos.

**O notebook pequeno.** A 1024 a tabela pedia **193px a mais** que a tela. Três
medidas, cada uma medida no navegador:

  · os rótulos dos botões só voltam em 1280 (a coluna de ações caiu de 305 para 132px);
  · Equipe só volta em 1536 — a 1280, com ela E os rótulos, ainda sobravam 44px, e os
    botões são o que se usa o tempo todo enquanto Equipe o filtro já responde;
  · a coluna OS perdeu o `whitespace-nowrap`, que fazia um id fora do formato esticar
    a coluna inteira para 142px.

Resultado conferido em seis larguras: **375, 900, 1024, 1152, 1280 e 1536 — rolagem
horizontal zero em todas.**

**Duas correções que só a tela mostrou**, com os testes já verdes: o `flex-wrap` que
consertou os botões no cartão empilhou os três na célula da tabela e triplicou a
altura da linha (111px), e a busca com `flex-1` encolheu até virar só a lupa (40px) no
telefone. As duas eram invisíveis para o `tsc`.

**Os filtros recolhem no telefone** atrás de um botão que declara quantos estão
ligados — recolher um recorte ativo sem dizer é como alguém conclui que o sistema
perdeu OS. O número exclui a busca de propósito: ela tem campo próprio, sempre à
vista, e o número existe para avisar do que NÃO se está vendo.

## 2026-09-03 (o marco que aconteceu sem data)

Observação do dono: quem move a OS de "Em análise" direto para "Em execução" fica com
dois marcos, e a OS parece parada no começo. *"Nem toda OS vai passar pelos outros
marcos, ou a pessoa não vai saber a data certa."*

**Medi em produção antes de discordar, e o dado me fez concordar.** Em 220 OS vivas:
aprovação da solução tem **4 datas**, orçamento **4**, ações preliminares **5**. Mas a
planilha que a coordenação mantém em paralelo registra **226 aprovações de solução,
177 orçamentos e 141 ações preliminares**. Os marcos do meio não estão vazios porque o
trabalho não houve — estão vazios porque o trabalho acontece por e-mail e telefone,
antes de alguém mexer numa etapa aqui. Nenhuma OS passava de 3/6, e o padrão dominante
— **100 das 220** — era uma OS *encerrada* exibindo "2 de 6".

Eu tinha proposto derivar o estado na leitura sem afirmar nada ("a OS passou daqui,
não sei se aconteceu"). O dono recusou: *"a pessoa já fez isso tudo, só não tem a
data"*. Está certo, e é uma afirmação que o dado dele sustenta melhor que a minha
cautela.

**`marcosSemData`**, novo campo, preenchido pelo servidor na MESMA transação do
carimbo: os marcos que a etapa nova deixou para trás sem data. Fora de `marcos` de
propósito — `contarMarcos` e a régua dos Indicadores continuam contando só data de
verdade, e as medianas de intervalo não veem nada disto. **A data manda**: marco que
ganha carimbo sai da lista, e a ressalva some sozinha.

Na tela, **três estados** no lugar de dois: cheio (com data), pálido (aconteceu, sem
data) e vazio (ainda não chegou). A fração passa a contar o que aconteceu, com um
asterisco quando há marco sem data — que é o aviso pedido. O PDF da lista leva o mesmo
número e ganhou legenda para o asterisco: papel e tela discordando sobre a mesma OS é
como nasce "o sistema está errado".

Verificado no emulador de ponta a ponta, não só em unitário: **19/19** no integrado,
incluindo que o campo atravessa a transação e que o cliente não o forja.

**Rodado em produção em 04/09/2026**: `backfill-marcos-sem-data.mjs --apply` gravou em
**137 das 224 OS** (as 87 restantes já estavam certas — são as que estão em triagem e
não pularam nada). Sem ele as 116 encerradas ficariam de fora para sempre: elas não
transicionam mais.

Conferido depois de gravar, e as invariantes que importam deram zero: **nenhum marco
aparece como "sem data" tendo carimbo** (é o que sustenta a regra "a data manda") e
nenhuma chave fora do vocabulário dos seis. A distribuição de DATAS ficou idêntica —
1/100/115/8 —, que é a prova de que nada foi sobrescrito: `contarMarcos` e a régua dos
Indicadores continuam lendo exatamente os mesmos números de antes. O que mudou é só a
leitura de andamento: 116 OS passam a mostrar 6/6 onde mostravam 2/6.

Rodar de novo não faz nada (o ensaio agora acusa 0 alvos), e desfazer é apagar o
campo — nenhuma data se perde no caminho.

## 2026-09-03 (o e-mail encolheu, e quem escreve perdeu o crachá)

Pedido do dono: *"tirar os layouts de todos, deixar apenas texto normal"* — e, na
escolha, *"pode pôr um pouco de estilo, mas diminui ele, algo minimalista"*.

**O que saiu.** A moldura de todo e-mail era uma tarja escura `#1f1a15` com "SERV3"
em maiúscula espaçada, um cartão de 600px com borda sobre fundo bege `#efe8de`,
título serifado de 23px e um botão preto de 24px de respiro. Numa mensagem de três
linhas — o caso mais comum, de longe — o enfeite pesava mais que o recado. Foram-se
o cartão, o fundo, a tarja, o serifado (uma família de fonte agora, não duas) e o
botão, que virou link. A assinatura de rodapé, "Comunicado automático do Serv3.",
virou **"Serv3"**.

**O que ficou, de propósito.** As tabelas de valores e de detalhes são o dado, não o
enfeite — quem recebe um lançamento precisa ver bruto, imposto e valor a pagar em
coluna. O *eyebrow* (Clima, Financeiro, Agenda do dia) virou uma linha cinza de 11px
em vez de sumir: tirar o quadro é frufru a menos, tirar a palavra seria informação a
menos em seis e-mails. E a tarja amarela do disparo de teste fica — ela existe
justamente para ser notada, e num desenho quieto é o único lugar onde o peso é o
recado. Perdeu só a barra lateral de 4px: numa folha branca, a faixa amarela inteira
já é o que salta, e a barra era peso repetido.

**Dois defeitos que só a tela mostrou**, depois de os testes passarem: o bloco de
itens do aviso de chuva encostava na tabela seguinte (o respiro estava em cada item,
não no bloco), e o e-mail de senha continuava dizendo "clique no **botão** abaixo"
para um botão que eu tinha acabado de remover.

**O crachá saiu do e-mail.** A Inbox mandava `Nome (Papel)` como remetente da
mensagem, então o solicitante receberia "Caio Modelo (Gestor)" — um papel do
organograma interno que não diz nada a quem está do outro lado. Agora vai só o nome,
igual ao que o modal da Gestão já fazia. **No histórico o papel continua**: lá dentro
ele importa.

**E o autor não estava saindo, ponto.** Perguntado onde ficava o layout da mensagem
aos interessados, fui olhar: `notifyTicketPublicReply` manda `useBodyOnly: true`, e
isso faz o servidor DESCARTAR o modelo gravado (`Olá {{requester.name}}` +
`{{message.sender}} enviou uma nova mensagem`) e enviar só o texto digitado. É o que
mantém a thread limpa — mas custava o autor: **as 12 mensagens já enviadas em
produção não dizem em lugar nenhum quem as escreveu.** O `intro` também não salvava,
porque a moldura só usa `intro` quando NÃO há corpo — então o
`"${sender} enviou uma atualização interna"` da mensagem à Diretoria era código morto
desde que foi escrito.

O autor foi para o **título**, o único campo que atravessa o `useBodyOnly`: "Guilherme
enviou uma nova mensagem". Três testes novos travam a armadilha — com corpo o `intro`
não aparece, sem corpo ele assume, e o título sempre atravessa.

**O Encerramento financeiro foi junto.** Perguntado se *todos* os layouts estavam
feitos, varri os 11 pontos de envio: e-mail, sim — todos recebem `html` de um dos três
geradores, e nenhum outro arquivo em `api/` monta HTML de e-mail. Mas sobrava um
layout HTML que não é e-mail: `buildClosureExportHtml`, o documento que a tela de
Financeiro exporta e imprime. Estava na família visual antiga — Georgia serifado,
cartões com borda e fundo bege, tabela com borda em cada célula. Ganhou a mesma régua.

A régua pára num ponto, e o ponto está escrito no arquivo: **este documento é
impresso**, então as tabelas guardam um filete embaixo de cada linha. No papel, sem a
cor de fundo do cabeçalho para ancorar a vista, tabela sem régua nenhuma vira lista
solta.

Continuam com desenho próprio, por serem outro meio (pdfkit, com gráficos):
`reportPdf.js` e `listaPdf.js`.

**O botão "Ver mensagem" saiu** desse e-mail: ele mandava ver a mensagem quem estava
lendo a mensagem. Quem quiser responder responde o próprio e-mail, e a thread volta
para a OS. ⚠️ Com ele foi junto o link de acompanhamento — este e-mail deixou de ter
caminho para a página pública. Os e-mails de mudança de etapa continuam com o link,
que é onde há algo a ver do outro lado.

Os quatro testes novos foram provados no vermelho contra o desenho antigo (9 de 20
falhavam) antes de ficarem verdes.

## 2026-09-02 (o gráfico de fluxo chamava cancelada de "resolvida")

Pergunta do dono, olhando o tooltip: *"os gráficos estão todos corretos? consegue
bater?"*. Os **números** batiam — a conferência contra produção fechou exatamente:
110 encerradas + 3 canceladas = 113 "saídas", e 215 OS na base − 113 = 102 na fila,
que é o que o tooltip mostrava. A identidade do módulo está de pé.

**Os rótulos é que não batiam.** Dois lugares chamavam de outra coisa o número que
inclui OS cancelada:

  · o tooltip dizia "14 **fechadas**" para `ponto.saidas`;
  · a legenda da área dizia "Já **resolvidas** (acumulado)" para `saidasAcumuladas`.

São 3 canceladas dentro de 113 — pouco em volume, e errado em espécie: o card de
Volume logo acima separa "concluídas" de "canceladas", então o painel chamava de
fechada, na metade de baixo, o que ele mesmo chama de cancelada na metade de cima. E
o gráfico novo de saldo, escrito ontem, já dizia "saíram" — o mesmo número com duas
palavras na mesma tela.

Agora os dois dizem **"saíram da fila"**, que é o que a conta faz.

**O PDF não tinha o defeito** e continua como está: ele usa `encerradas` de verdade e
o título diz "Tendência Mensal (abertas × encerradas)". Ele responde uma pergunta
diferente da tela, e por isso vai mostrar 110 onde a tela mostra 113 no mesmo
período. Os dois estão certos; agora os rótulos deixam ver qual é qual.

## 2026-09-02 (o fluxo de demandas dissecado em dois — o acumulado ficou)

O gráfico acumulado é bom e continua onde está: é ele que conta a história longa e
mostra a fila caindo de 154 para 103. Mas ele guarda duas leituras dentro do próprio
desenho, e as duas são difíceis de ler: **a fila é a espessura** de uma faixa entre
duas curvas que sobem, e **o ritmo da semana é a inclinação** dela. Espessura e
inclinação se julgam mal a olho — tanto que o parágrafo precisava explicar as duas em
prosa. Agora elas viram altura, que se lê sozinha.

**A fila, sozinha.** A mesma `pendencias`, medida a partir do zero. Na verificação
ficou claro o ganho: a linha cai de 8 para 3 no meio da janela e volta a subir — uma
queda que, como espessura de faixa, praticamente não se enxerga.

**Ganhou ou perdeu a semana.** `abertas − saidas` por período, com a linha do zero e
duas cores. Barra para baixo é semana em que a fila encolheu.

⚠️ **O saldo usa `saidas`, não `encerradas`**, e mora no mesmo módulo do resumo com o
**mesmo sinal** (positivo = fila cresceu). Um sinal invertido entre os dois seria a
divergência mais fácil de não perceber: o texto diria "51 a menos" e a barra ao lado
apontaria para cima. Cancelada também sai da fila, e é isso que faz a soma das barras
bater exatamente com a variação da linha — travado por teste novo, com o vermelho
provado trocando `saidas` por `encerradas`.

**Nenhuma conta nova:** os três gráficos saem da mesma série e da mesma identidade
`abertasAcumuladas − saidasAcumuladas = pendencias`. Se discordarem, é bug, não
interpretação. E os três herdam a mesma decisão de ignorar o filtro de etapa — etapa
é estado de hoje, o gráfico é histórico —, o que passou a estar escrito nos três.

**Verificação.** Vistos na tela com dado semeado de propósito para exercitar as duas
metades: semanas de saldo positivo e negativo, com as barras nas duas direções e a
linha da fila subindo e descendo junto. Uma observação do caminho: nas primeiras
capturas os gráficos pareciam vazios, e o DOM mostrou o contrário — o `d` do caminho
completo, clip aberto e `visibility: visible`. Era a animação de entrada do Recharts,
não ausência de dado. Screenshot cedo demais mente nos dois sentidos.

## 2026-09-02 (a régua da coordenação entrou no painel — sem virar cobrança)

Eu tinha deixado a régua de fora dizendo que exigia uma decisão da coordenação
sobre o que significa "marco vazio". Estava errado: **a decisão já estava tomada e
escrita**, em `utils/marcos.ts` — *"Marco vazio é informação — 'não aconteceu' ou 'o
sistema não sabe' —, nunca pendência. Qualquer tela que trate buraco como erro vai
estar cobrando um processo que a operação não executa."*

Isso não diz se dá para fazer; diz **o que a régua não pode ser**. E o que sobra é
exatamente o que a planilha da coordenação existe para mostrar.

**Não mede completude.** Nada de "% da régua preenchida": medido na planilha, 45% das
OS pulam etapa, 45% das concluídas nunca registraram início de execução e 31% não
passaram por aprovação da solução. Um indicador de completude leria isso como atraso.

**Mede duas coisas que os buracos não contaminam.** Quantas OS têm **cada data
registrada** — cobertura do REGISTRO, não do processo, que é o número que responde
por que a planilha continua aberta; e **quanto tempo entre marcos vizinhos**, só das
OS que têm os dois. Etapa pulada não entra naquele par, e cada intervalo carrega a
própria amostra, porque cada um tem uma diferente.

**A coorte é "concluídas no período", e não é detalhe.** Numa OS ainda aberta,
"Conclusão" vazia não é falta de registro — é a verdade. Contar OS viva aqui
misturaria "ainda não aconteceu" com "aconteceu e ninguém anotou", que são as duas
coisas que o comentário da régua manda não confundir.

**Data invertida é contada, não aparada em zero.** `Math.max(0, …)` faria uma data
fora de ordem virar "levou zero dia" — dado torto disfarçado de eficiência. Ela fica
fora da mediana e aparece em vermelho no card.

**Verificação.** Cinco testes novos, vermelho provado sabotando as duas regras que
mais importam (buraco virando zero na média, data invertida sendo aparada). Visto na
tela com quatro OS semeadas de propósito diferentes entre si — caminho completo,
etapa pulada, só dois marcos, e uma com data invertida: `AS 25% (1 de 4)`,
`OR → AP 9 dias, mediana de 1 OS` e o aviso `1 com data invertida, fora da conta`.

## 2026-09-02 (quatro indicadores novos — o painel passou a medir o que o Serv3 ganhou)

Pergunta do dono, depois da auditoria: *"seria bom adicionar indicadores? principalmente
Gerencial"*. Era — e por um motivo específico: **o painel não media nada do que o
Serv3 ganhou nos últimos meses**. Ele media fila, custo e idade; tudo construído
desde então era invisível ali. Só o Gerencial, por decisão do dono; o Financeiro
ficou como está.

**Tempo de resolução.** O buraco maior: nada olhava para trás para responder "estamos
ficando mais rápidos?". Mediana, não média — uma obra de seis meses no meio de
reparos de dois dias puxa a média para um número que não descreve OS nenhuma. A base
é "fechadas NO período", e não "abertas no período": OS aberta este mês e ainda viva
não tem tempo de resolução, e a aberta em janeiro concluída ontem é justamente a
notícia. O dado só é confiável desde que `ticket.closedAt` nasceu.

**Cobertura da próxima ação.** Dizer quando a OS anda passou a existir em três telas
neste mês, e ninguém sabia se alguém preenche — quando só a agenda tinha o campo, ele
estava em 1 de 181 OS. O card mostra a fração com o denominador à vista e destaca as
**vencidas**, que é o que vira pauta: data marcada que passou é promessa não cumprida,
diferente de nunca ter marcado nada. Medido no emulador: **8%**.

**Travadas por bloqueio.** A Gestão tem o atalho desde que se mediu que 88 OS estavam
paradas por um motivo que ninguém sabia que existia — ele só aparecia para quem
TENTAVA avançar. O painel gerencial não sabia que isso existia.

**Esperando com data ≠ parada.** No envelhecimento as duas contavam igual, e são
opostas: "parada há 60 dias" é falha; "esperando verba, com motivo escrito e revisão
em 12/09" é gestão. Somar as duas transforma trabalho bem conduzido em número ruim e
ensina a operação a ignorar o gráfico. A separação já existia no dado; só o painel
não olhava.

**O que ficou de fora, e por quê.** A régua dos seis marcos é o dado mais rico do
projeto — é a planilha que a coordenação mantém em paralelo há dois anos —, mas 45%
das OS pulam etapa. Transformar isso em indicador exige decidir antes o que significa
"marco vazio", e essa é conversa com a coordenação, não código.

**Verificação.** Dez testes novos, vermelho provado sabotando as quatro contas de
volta ao comportamento ingênuo (média no lugar de mediana, vencidas sem contar,
bloqueio ignorado, suspensa somindo). Um deles pegou erro de aritmética meu no
próprio fixture. Painel aberto na tela: os quatro coerentes entre si e com o resto —
1 suspensa + 11 paradas = 12, que é a fila aberta.

## 2026-09-02 (os Indicadores estavam mentindo — auditoria e conserto)

Pergunta do dono: *"Tão certos? pode melhorar?"* Não estavam. Uma auditoria linha a
linha do `KpiView.tsx` (1719 linhas, **zero teste nos cálculos**) achou 38 defeitos,
e a correlação com a cobertura foi perfeita: os três módulos do painel que já tinham
teste — `fluxoDemandas`, `metricasDeCobranca`, `currency` — passaram limpos, e todo
achado grave estava nos ~25 `useMemo` sem teste. Não era falta de cuidado; era falta
de lugar onde o cuidado pudesse ser verificado.

**O conserto começou pela base:** os cálculos saíram do meio do JSX para
`src/views/kpi/calculos.ts`, puros, com 32 testes. É o que torna o resto afirmável.

**Os cinco que mudavam número na tela:**

*O filtro de etapa não funcionava.* O dropdown era montado com as SEIS etapas
(`etapaDe`) e o filtro comparava contra os TREZE status do banco. Só "Nova OS" e
"Cancelada" coincidem por acaso — nas outras cinco opções, escolher uma etapa
deixava o painel inteiro vazio, sem erro. Verificado na tela: "Em orçamento" agora
devolve 3 OS, antes devolvia zero.

*"Envelhecimento do backlog" era uma tautologia do próprio filtro.* A lista chegava
já cortada pelo período; no padrão "Últimos 30 dias" nenhuma OS podia ter mais de 29
dias, então as faixas "31-60" e "60+" eram **estruturalmente zero**. O gráfico
provava que nada envelhece porque já tinha jogado fora tudo que envelheceu.

*"Maior obra do recorte" anunciava R$ 0 com selo vermelho.* A trava só olhava lista
vazia: sem nenhuma OS com valor, todas empatavam em zero e a primeira do sort
vencia — "R$ 0 · Lâmpada queimada na recepção".

*O tooltip de "Previsto x pago" rotulava as duas séries como "Pago".* O Recharts
passa o `name` do `<Bar>` ("Previsto"), não o `dataKey` ("previsto"), e a comparação
era com a minúscula. O mesmo defeito no Calendário financeiro.

*"Lançamentos pendentes" ignorava todos os filtros* e dizia "no recorte filtrado" —
era o único card que não passava pela lista filtrada.

**A separação que consertou metade do resto: FILA e FLUXO são bases diferentes.**
"Quantas abriram em março" recorta por data; "quantas estão paradas agora" não pode,
porque a OS de janeiro ainda parada é justamente a que importa. O gráfico de fluxo já
tinha percebido isso e documentado; a regra só não valia para o resto da tela.
Backlog, envelhecimento, maior espera, garantia e urgência passaram para a base sem
data.

**Uma fórmula por pergunta.** "Quanto vale esta OS" tinha três respostas em cards
vizinhos — com um aditivo lançado, a mesma sede aparecia com dois números no mesmo
scroll. Agora é uma (`valorDaOs`), que prefere os lançamentos ao contrato porque é o
lançamento que acompanha aditivo. E **obra cancelada saiu do dinheiro**: contrato
assinado de OS cancelada somava valor cheio em "Compromisso previsto" e "Base
contratada" — trabalho que não houve, contado como compromisso.

**"Não sei" deixou de ser zero.** "0 dia" quando não há OS aberta virou "—"; média
de etapa vazia virou `null` com a amostra declarada ao lado; contagem de lista
cortada em 8 passou a dizer o total. E `formatCurrency` — a mesma do Financeiro e
dos e-mails — substituiu as **quatro** formas de escrever dinheiro que conviviam
neste arquivo.

**"Tempo médio por etapa" virou "Espera média na etapa atual"**, que é o que a conta
sempre mediu. Não dava para corrigir com `marcos`: o próprio projeto mediu que 45%
das OS pulam etapa, e reconstruir duração real dali seria inventar precisão que o
dado não tem. O nome passou a bater com a fórmula.

**O PDF foi alinhado junto** — ele e a tela discordavam sobre os mesmos números.
"Encerradas" incluía canceladas no relatório que sai da empresa, e a coluna "Dias
méd." imprimia 0 onde não havia OS.

**Os seis que faltavam, na segunda passada:** "Últimos 30 dias" mudava de resultado
ao longo do dia (a janela não começava à meia-noite); o seletor de ano lia
`closureChecklist.closedAt`, campo preenchido em ZERO das 92 OS fechadas, ignorando
o `closedAt` que nasceu justamente por isso; material sem preço lançado sumia do
ranking como se fosse de graça, e a contagem dizia "ocorrências" contando LINHAS —
uma linha de quantidade 50 valia o mesmo que uma de 1; o Calendário financeiro
descartava em silêncio todo lançamento que vence fora da janela, e agora declara
quantos são.

⚠️ **UM ACHADO NÃO FOI CONSERTADO, DE PROPÓSITO.** A auditoria apontou que contrato
não assinado entra em "Base contratada". Mas `api/procurement.js` normaliza o status
de contrato para três valores — `pending_signature`, `pending_upload`,
`pending_approval` — e nenhum deles é "assinado": filtrar por status esconderia
TODOS os contratos. Qual sinal significa "contrato fechado" neste sistema é pergunta
de domínio, não defeito de código, e chutar aqui zeraria o painel financeiro.

⚠️ **Dois defeitos foram introduzidos por mim durante o próprio conserto e pegos na
tela, não pelo tsc:** um `dataKey="fechadas"` que deixou de existir (barra vazia) e
um replace global que fez quatro gráficos de CONTAGEM escreverem "R$ 4,00" onde era
"4 OS". `dataKey` do Recharts é string solta — o compilador não olha. Foi abrir a
tela que mostrou.

## 2026-09-01 (o aviso de chuva também sai por Discord e Telegram, em paralelo ao e-mail)

Decisão do dono: canal único (não por pessoa) nos dois, rodando ao lado do e-mail,
não no lugar dele.

MESMA MENSAGEM, SEM SEGUNDA DECISÃO. `montarMensagemDeChat` (`_lib/rainAlert.js`)
reaproveita `email.subject` + `email.text` — não existe um terceiro texto para os
dois divergirem do e-mail no dia em que só um mudar. Discord (webhook, sem bot) e
Telegram (Bot API, sem `parse_mode` — o texto usa `.`/`-`/`!` à vontade, e o
MarkdownV2 do Telegram rejeitaria a mensagem inteira por isso) são dois arquivos
novos, cada um só a chamada HTTP.

CADA CANAL SÓ TENTA SE ESTIVER CONFIGURADO — três variáveis novas no
`.env.example`, nenhuma obrigatória. Um ambiente pode ter só e-mail, só um dos
dois novos, ou os três juntos.

⚠️ ZERO DESTINATÁRIO DE E-MAIL DEIXOU DE ENCERRAR A ROTA. Antes, `RAIN_ALERT_TO`
vazio devolvia 200 antecipado e nem chegava a montar o aviso — correto quando só
existia e-mail, errado agora: Discord e Telegram são canais únicos, independentes
de alguém ter marcado a caixinha `avisoDeChuva`. A generalização manteve a mesma
garantia de antes por um caminho diferente: se os TRÊS canais estão vazios/
desconfigurados, o estado da chuva ainda não é gravado, e a próxima execução do
cron tenta de novo — só que agora a checagem cobre os três, não só o e-mail.

VERIFICAÇÃO. Onze testes novos (mensagem de chat + as duas chamadas HTTP
mockadas), vermelho provado duas vezes antes do verde: sem o corte com aviso do
limite de tamanho, e sem o tratamento de erro do Discord. Rodado de ponta a ponta
contra o emulador com um servidor HTTP local fazendo de webhook: o Discord
recebeu a mensagem real, assunto e corpo, com a OS marcada de goteira dentro.
Telegram falhou contra a API de verdade (token falso, esperado) e a falha SUBIU
como erro da rota — não foi engolida —, provando que um canal falhando não finge
sucesso.

## 2026-08-31 (a coluna de chuva na Gestão, e o placeholder do e-mail finalmente virou lista)

O e-mail de aviso de chuva tinha uma seção órfã desde que nasceu: "Pontos de goteira
a verificar — (a lista da Thaís ainda não existe no sistema; quando existir, entra
aqui)". A Gestão ganhou uma coluna com ícone de gota — clicar liga/desliga o mesmo
`waterIssue` que a Caixa de Entrada já marcava só pelo painel rápido — e o e-mail
passou a listar de verdade quem está marcado.

**Duas peças que já existiam e nunca se falaram.** O aviso de chuva decide por
clima real (CEMADEN + METAR); `waterIssue` é um campo de OS, hoje só editável na
Caixa de Entrada. Nada ligava um ao outro — o e-mail nunca leu o campo, e o campo
nunca alimentou nada fora dos filtros de tela. A feature é o fio entre os dois.

**A decisão de quem entra é pura, sem Firestore.** `selecionarPontosDeGoteira`
(`_lib/rainAlert.js`) recebe os tickets já lidos e decide: só os abertos, só da
sede do aviso quando o aviso é de uma sede (a rota de produção não passa sede —
é sempre a cidade inteira). A leitura (`where('waterIssue', '==', true)`, igualdade
simples, sem índice composto) fica na rota, no molde que `destinatariosDoAviso` já
tinha estabelecido para os destinatários: buscar é I/O, decidir é testável sem
emulador.

**Ausência é dita, não omitida.** Sem nenhuma OS marcada, o e-mail diz "Nenhuma OS
marcada com risco de goteira no momento." — não fica em branco. O script de ensaio
local (`scripts/infra/rain-alert.mjs`) não tem acesso ao Firestore de propósito, e
avisar "nenhuma" ali seria mentira de um tipo pior que a omissão: ele nunca
perguntou. Ganhou uma nota explícita dizendo isso.

**Verificação.** Onze testes novos no `selecionarPontosDeGoteira`/`montarEmail`,
com o vermelho provado duas vezes — sem a montagem da lista e sem o filtro de sede
— antes de aceitar o verde. E2E na tela: liga, sobrevive ao reload (a prova real,
não só o optimistic update), desliga de volta; a OS que já nascia marcada no seed
reflete o banco; Gestor consegue tanto quanto Admin. A montagem real foi vista
rodando contra o emulador — duas OS marcadas em sedes diferentes saíram ordenadas
e com os dados certos — até a única coisa que faltava, a credencial do Gmail, que
não existe no ambiente local.

**Os dois achados, corrigidos.** O ramo "só mostra o estado, sem controle" — que a
coluna nova herdou do padrão da coluna Responsável — era código morto: quem chega à
Gestão já passou por `canAccessOsBoard` (App.tsx), a MESMA condição de
`podeTrocarEtapa`. Não existe papel que veja a tabela sem poder usar os dois
botões. Removido dos dois lugares, com um comentário dizendo por quê — se um papel
novo um dia ganhar a tela sem ganhar edição, o guard volta nos dois juntos, não só
num. E o script de ensaio local ganhou a nota que faltava (item anterior).

## 2026-08-31 (o retrato de uma OS em PDF saiu — a Lista já cobre o caso)

Com a fila filtrada exportando em PDF, o botão "Estado em PDF" na linha — o
retrato de uma OS sozinha — deixou de ter razão de existir como ação separada, e
foi removido: botão na linha, `baixarPdfDaOs` no cliente, a rota
`?route=ticket-pdf`, `handleTicketPdf` e `_lib/ticketPdf.js` inteiro, e os
testes (unit + E2E) que abriam esse arquivo.

**O que ficou, e por quê.** `_lib/historicoPublico.js` mantém o outro leitor —
a página `?tracking=TOKEN` — então o corte de visibilidade continua num lugar
só. `_lib/pdfPapel.js` segue servindo o Relatório Gerencial e a Lista. Nenhum
dos dois virou órfão; só o documento que só um botão acionava saiu, junto com
tudo que só existia para ele.

## 2026-08-31 (a fila filtrada no papel — e a decisão de ontem estava errada)

Hoje de manhã ficou registrado que exportar seria "uma OS por vez, e não a lista
filtrada", porque exportar o painel já existia no Relatório Gerencial. **Errado.**
São perguntas diferentes: o Gerencial responde *"como estamos"* a partir dos
Indicadores; a Gestão precisa responder *"o que existe neste recorte"* — as 15 do
SUL 1 para levar à reunião de sede, a lista de travadas para cobrar o fornecedor.

A tela ganhou **Lista em PDF**, na barra de filtros e não na linha: o recorte é o
assunto do documento, e é olhando para o contador que a decisão de exportar nasce.

**Paisagem, e não retrato.** Nove colunas não cabem em 499pt sem picar o assunto, e
é o assunto que identifica a OS numa fila — cortado, obriga quem lê a voltar ao
sistema, que é o que o papel existe para evitar. O papel ganhou geometria
configurável com A4 retrato **como padrão**: os dois documentos que já estavam em
produção desenham igual, e os testes deles são a prova disso.

**O recorte vai escrito no cabeçalho, sempre.** É o risco real deste documento — não
sair errado, mas sair certo e ser lido errado. "3 OS" num e-mail se lê como "existem
3 OS", e não "existem 3 no SUL 1, fora as encerradas". A tela tem os seletores à
vista; o papel não tem nada.

**As linhas saem do cliente; o território fica no servidor.** É o oposto do retrato
de uma OS, e de propósito: sede, etapa, marcos e "parada há" são quatro derivações
que o front já faz, e refazê-las no servidor criaria quatro implementações paralelas
que divergem no dia em que alguém ajusta uma só — foi assim que a moeda acabou com
quatro implementações e três comportamentos. O que o servidor **não** delega é quais
OS podem sair: cada id é conferido contra `canUserAccessTicket`, e o que for cortado
é declarado no cabeçalho em vez de sumir.

Verificado na tela contra o emulador, e o E2E **abre o arquivo** — 200 com
`application/pdf` afirma sobre o transporte, e PDF em branco baixa igual a PDF
certo. Antes de aceitar o verde, o recorte foi apagado do cabeçalho e o teste falhou
na asserção certa. A blindagem contra teste vácuo pegou um defeito no próprio teste:
`locator('td').first()` pega a primeira célula da TABELA, e o laço conferia uma OS
achando que conferia três.

## 2026-08-31 (o motivo digitado saía junto com o aviso de etapa)

O PDF do estado da OS reusa o corte de visibilidade da página pública — decisão
certa, uma regra só. Mas ao revisar esse corte apareceu um furo **anterior ao PDF**,
que o PDF apenas fez custar mais caro: página se fecha, arquivo é encaminhado e
impresso.

**O defeito.** Achar um marcador público — `status atualizado de`, `triagem
concluída`, `OS cancelada` — devolvia "pode sair" na hora, **antes** de olhar os
marcadores sensíveis. Bastava a frase conter um deles para o resto sair junto.

**E era alcançável sem malícia.** A Caixa de Entrada gravava o aceite como uma
frase só: `Triagem concluída. … Motivo da transição: <texto digitado>` — e sem
campo `visibility`. Quem escrevesse um valor no motivo mandava esse valor para a
página do solicitante. O cancelamento tinha a mesma forma.

**Não bastava procurar "orçamento" na frase inteira.** Palavra sensível aparece
legitimamente em dois lugares que não são vazamento: no próprio marcador
(`Orçamento aprovado`, `Contrato anexado pelo gestor` — que são justamente o aviso
que o solicitante precisa receber) e no **nome da etapa**, que o servidor escreve
entre aspas (`Status atualizado de "Aguardando Orçamento"`). O que vaza é o texto
**livre** colado ao lado. Então a busca por sensível passou a acontecer no que
sobra depois de remover marcador e nome de etapa.

**O conserto de verdade é na origem.** O filtro é a rede; o chão é a Caixa de
Entrada parar de misturar. Aviso e motivo viraram **duas entradas** — o solicitante
continua sabendo que a OS foi aceita ou cancelada, e o texto digitado nasce marcado
`internal`, sem depender de o filtro adivinhar o que veio de um teclado. Outras
cinco entradas escritas pelo cliente (painel, duplicação, reabertura, documentos do
Financeiro) ganharam o rótulo explícito que já era o comportamento efetivo.

**O histórico já gravado tem cura.** `scripts/infra/separar-motivo-do-aviso.mjs`,
ensaio por padrão, separa as duas formas antigas. Marcar a frase inteira como
interna seria uma linha — e tiraria do solicitante, retroativamente, o aviso de que
a OS foi aceita ou cancelada. Separar preserva o aviso e recolhe só o que veio de um
teclado. O aviso herda id, autor e instante: reparo não reescreve autoria. E é
idempotente — entrada que já tem `visibility` não é tocada.

Onde cortar não é regex improvisada dentro do script: mora em módulo puro, com
treze testes, metade deles sobre o que **não** pode casar (`OS reaberta…`,
`Transição manual…`, `Motivo da transição:` solto). Um reparo que roda uma vez sobre
meses de histórico não tem segunda chance — separador guloso é pior que o vazamento
que ele conserta, porque vazamento se fecha e texto mutilado não volta.

**A regra que decide o que sai da organização não tinha um teste só.** Agora tem
onze, escritos com os dois lados lado a lado de propósito: apertar o filtro é
fácil, apertar demais cala a página do solicitante. Antes de aceitar o verde, a
lógica antiga foi restaurada e rodada — falharam exatamente os casos de vazamento,
e nenhum dos casos que precisam continuar saindo.

## 2026-08-31 (o estado da OS em PDF, direto da tela de Gestão)

A tela de Gestão já resolve conversa, etapa e responsável sem abrir a OS. Faltava
a quarta pergunta da fila: *"preciso desta OS no papel"* — para levar a campo, à
reunião de sede ou à conversa com o fornecedor. Agora cada linha tem **Estado em
PDF**: um retrato do que está registrado no instante do clique, não um relatório
histórico.

**Três decisões, todas tomadas por escrito antes de codar.**

**Uma OS por vez, não a lista filtrada.** "Estado atual" é singular, e exportar o
painel já existe: o Relatório Gerencial sai da tela de Indicadores. Duas ações com
o mesmo nome em telas diferentes viram a pergunta "qual das duas eu uso".

**Montado no servidor** (`/api/tickets?route=ticket-pdf&id=OS-XXXX`), não a partir
do que a tabela tem em mãos. Dois motivos, e nenhum é preferência: a listagem
**não carrega o histórico** das OS migradas para subcoleção (sairia com a conversa
vazia, sem erro nenhum — o defeito que este projeto já pegou como "job verde que
não entrega"); e um documento montado pelo cliente aceitaria imprimir qualquer OS,
inclusive de território que a pessoa não consegue abrir. A rota confere papel
(Admin/Gestor, os mesmos da tela) e depois `canUserAccessTicket`, como toda rota de
OS — a de compromissos nasceu sem esse segundo portão, e o registro está aqui.

**O que "estado atual" inclui**, campo a campo: identificação e classificação
(solicitante, abertura, tipo, região, sede, setor, local, macroserviço, serviço,
equipe, prioridade, água), etapa atual com desde quando, responsável, os **seis
marcos** da régua da coordenação, próxima ação, parada declarada, execução, ações
preliminares, encerramento, garantia, a conversa e a lista de anexos.

**O corte de visibilidade é a parte que não é layout.** O PDF é um arquivo: ele
circula por e-mail e é impresso, e depois disso ninguém controla quem lê. Então a
conversa passa pelo **mesmo filtro da página pública de acompanhamento** — a regra
saiu de dentro de `api/tickets.js` para `_lib/historicoPublico.js` e agora tem dois
leitores em vez de duas cópias. Nota interna não sai; menção a orçamento, contrato,
parcela ou valor não sai; `releasedPercent` e cotações não entram (o percentual
**físico** da execução entra). Anexo entra como **nome e data, nunca como link**:
as URLs do Cloud Storage são assinadas e expiram, e link morto num documento
impresso parece arquivo perdido. E o corte é **declarado no papel**, com contagem —
omissão calada se lê como ausência.

**Verificação: abrindo o arquivo.** Um PDF vazio baixa igual a um PDF certo, e
nenhum dos dois gera erro. `tests/pdfTexto.ts` infla os streams e devolve o texto
de dentro do documento; o E2E novo (`exportar-pdf-da-os.e2e.spec.ts`) clica na
linha da Gestão, pega o download e **lê o arquivo** — afirma que a OS, a etapa, a
sede e a mensagem pública estão lá, e que a nota interna não está. No unitário
(`ticketPdf.test.ts`, 10 casos) a mesma prova sem browser, mais a sincronia dos
seis marcos e dos motivos de parada com a tela. Na integração, `authz-negativa`
afirma o território: o Gestor de PQL3 recebe o PDF de OS-0001 e **403** em OS-0003,
que é de outra região.

**Também**: `_lib/pdfPapel.js` passa a guardar margem, paleta e as primitivas de
desenho que os dois PDFs compartilham — palette duplicada divergiria no dia em que
alguém acertasse o dourado de um lado só.

## 2026-08-31 (a corrente de e-mail apontava para uma mensagem que não existia)

O relato foi cru — *"os e-mails não estão ficando na mesma corrente"*. Antes de
mexer em qualquer coisa, reconstruí a cadeia de uma OS rodando o caminho de
produção contra o emulador, com o transporte do Gmail instrumentado para
registrar o MIME que sai no fio. O que apareceu foram **três defeitos**, nenhum
deles capaz de gerar erro: as três rotas respondiam `ok: true`.

**A raiz da conversa era um id inventado.** Quando a thread ainda não tinha raiz,
`handleSend` fabricava `<os-thread-os-0100@serv3>` e gravava isso como
`rootMessageId`. Esse id **nunca saiu como `Message-Id` de mensagem nenhuma** —
quem gera o Message-Id real é o `gmailSend`, com outro formato — e depois virava
o `In-Reply-To` de **toda** resposta seguinte. Referência para mensagem
inexistente não encadeia nada. Só acontecia na OS aberta **pela web**: a aberta
por e-mail já nasce com a raiz real do solicitante, gravada pelo inbound. A raiz
agora é o Message-Id que de fato saiu, e o `buildThreadRootMessageId` foi
removido — junto com o teste que só afirmava o formato do id fantasma.

**O envio recusado apagava a corrente já gravada.** Nos dois caminhos de
recuperação (o 404 "entidade não encontrada" do `threadId` e o retry do bloqueio
genérico), o reenvio sai de propósito sem contexto de thread — isso está certo, a
alternativa é não entregar nada. O erro era gravar só o que foi nesse cabeçalho:
o doc esquecia os Message-Id de todas as mensagens anteriores, e a **próxima**
resposta nascia órfã também. A conversa partia em duas, para sempre. Agora o que
a thread já tinha é preservado, e a mensagem seguinte recostura o que a
recuperação separou.

**A thread recusada pelo Gmail continuava sendo reaproveitada.** Depois de um
404 no `gmailThreadId` guardado, ele era mantido — então o mesmo 404 se repetia
em todo envio seguinte e cada um saía solto. Passa a adotar o id do reenvio que
deu certo.

**Teste**: `tests/integration/corrente-de-email.mjs` (novo, na suíte). Reconstrói
a cadeia lado a lado — `emailThreads`, `emailEvents`, `history[]` e os cabeçalhos
de cada mensagem — e afirma a regra do RFC 5322 §3.6.4: todo Message-Id citado
em `In-Reply-To`/`References` tem que ser de uma mensagem que existe. Sem a
correção: 7 de 9 falham. Cobre também o envio recusado. Era a lacuna que deixou
isto passar: `emailThreading.test.ts` cobre os helpers puros, e ninguém
verificava o que decide o agrupamento na caixa de quem recebe.

**Fica em aberto** (relatado, não corrigido): as OS já abertas mantêm a raiz
fantasma gravada — a correção vale para conversa nova; e o `In-Reply-To` aponta
sempre para a raiz, nunca para a mensagem anterior, o que é fora do RFC mas não
desagrupa nada.

## 2026-08-26 (a apresentação virou o argumento, e não a lista de ajustes)

Peça para mostrar aos usuários. Nada disto é código do sistema — mora fora do
repositório, no material da apresentação — mas as decisões valem registro porque
a próxima versão vai partir daqui.

**A tese mudou.** A capa dizia "duas semanas de ajustes, quase todos vindos de
quem usa", que descreve o esforço. Passou a dizer o que a mudança é: *o sistema
deixou de abrir numa caixa de mensagens e passou a abrir no dia*.

**Saiu o gráfico de fluxo.** É relatório gerencial, outro assunto — e com ele saiu
a linha do passo a passo que apontava para os Indicadores, porque apontar para o
que a peça não cobre é ponta solta.

**Entrou um passo a passo** ("Onde fica cada coisa"): onze linhas de *quero… →
caminho → detalhe*, com a régua de ícones da barra lateral ao lado. Usei recortes
dos controles em vez de telas cheias: botão e chip não mudam quando a base muda,
então a página não envelhece.

**Entrou o "Quando anda" com seis páginas de fundo** — por que existe, as seis
regras em ordem de precedência, suspender, o ciclo da visita, onde cada OS cai no
Hoje, e o que o sistema **não** faz. O pedido foi explícito: *"o pessoal
dificilmente entenderia sem explicar detalhadamente"*.

**As telas ficaram 40% maiores.** Três causas somadas: o texto virou faixa de
colunas no topo em vez de coluna lateral, a margem da página caiu de 16 para
13 mm, e os prints foram recapturados em viewport de 1280 em vez de 1440 — são
160px a menos atravessando a mesma largura de papel. As duas telas de tabela
ficaram em 1440 porque abaixo disso a coluna "Parada há" é cortada.

**Os modais viraram recortes.** Conversa e Trocar etapa estavam como print da tela
inteira: no papel a janela virava um selo ilegível.

**O PDF passou a ser legível por máquina.** Perguntado se uma IA entenderia o
arquivo, medi: camada de texto real com 14.470 caracteres, acentos corretos, e
ordem de leitura certa mesmo na grade de três colunas e nas tabelas. O buraco
eram as páginas que **são** o print — "Travadas" dava 182 caracteres, só título e
legenda. Escrevi descrição para os 11 prints e liguei `tagged: true`; conferido
depois, 11 objetos `/Alt` dentro do arquivo. Vale para leitor de tela e para quem
lê as tags; extração crua de texto continua sem ver imagem.

## 2026-08-26 (quem mais trabalha a fila era quem não via o painel dela)

O Gestor não conseguia abrir os Indicadores. A regra dizia:

```
canAccessKpi = Admin || Diretor || Usuario
```

Ele administra catálogo, acessos e Financeiro — e ficou de fora do painel. Pior:
os três que encerram quase todas as OS são Gestores. Em produção são **7 Gestores
ativos** contra 18 Usuários e 3 Admins.

Não havia comentário justificando, num arquivo que comenta cada decisão. O dono
confirmou: descuido.

**A regra estava escrita à mão em dois lugares** — `App.tsx`, que acende o ícone da
barra, e `KpiView.tsx`, que desenha a tela. Duas listas iguais, mantidas em
paralelo. Permissão é o pior lugar para isso: quando divergem, o sintoma é ver o
ícone e levar "acesso restrito" ao clicar. Agora as duas leem
`podeVerIndicadores()`, e a tela de acesso negado lista os papéis da mesma fonte
em vez de repeti-los em texto fixo.

A função recebe `string`, e não o tipo fechado de papel, porque é isso que chega
do Firestore. Papel desconhecido não vê — o lado seguro de errar.

**E o mesmo defeito estava na regra do dinheiro.** `canViewFinancials` era
`Admin || Diretor`, com um comentário dizendo que espelhava
`canUserReadFinancials` do backend. Não espelhava: lá,
`FINANCIAL_READER_ROLES` é `{Admin, Gestor, Diretor}` — **o servidor já entregava
os dados ao Gestor e a tela os escondia dele**. Tela mais restrita que a API não
protege nada; só esconde da pessoa o que a API entrega a ela. Liberado, com a
lista agora copiada do backend e o parentesco escrito.

O `Usuario` continua fora do financeiro: acompanha a estrutura, não a compra.

⚠️ Fica registrada uma divergência que NÃO consertei: o backend consulta antes do
papel uma permissão individual (`canViewFinancials` no documento do usuário), e o
front não a recebe — o campo não existe em `DirectoryUser` nem vem de
`/api/users`. Hoje não quebra nada, porque nenhum dos 28 usuários a tem marcada.
No dia em que alguém marcar, o servidor entrega e a aba continuará escondida.

Verificado na aplicação, logado como Gestor: o ícone aparece, o Painel Executivo
carrega, e o **Exportar PDF** devolve `200 application/pdf` — um relatório de duas
páginas. Cinco testes travam quem vê o quê, que antes não existiam.

## 2026-08-25 (a citação entrava no corpo porque a linha quebrava no meio do cabeçalho)

Reclamação ao ler a OS-0344: "meio que os textos ficam repetindo". Estavam. O
Murilo aparecia duas vezes com a mesma pergunta — uma entrada de 125 caracteres e
outra de 1.355, a segunda arrastando a conversa inteira atrás.

A causa não era a importação. **204 das 824 mensagens que o sistema recebeu**
tinham a corrente citada colada no corpo, porque o `text/plain` quebra em ~72
colunas e parte o cabeçalho da citação em qualquer ponto:

```
Em ter., 28 de jul. de 2026 às 12:31, Sonia Maria Modelo <
equipe01.pq@px.example> escreveu:
```

Nenhum marcador casa numa linha partida — e sem marcador o corte não acontece.
`unwrapQuoteHeaders` junta o cabeçalho antes de procurar a marca, e agora vale
para os dois lados: a ingestão (que corta) e a importação (que reconstrói).

**204 → 53.** Os 53 que sobram são mensagens que são SÓ citação: cortar deixaria
a OS sem texto, e o guard preserva de propósito. **3,35 milhões de caracteres** de
citação deixam de entrar nos corpos das OS daqui em diante.

Para o que já está gravado, `infra:inbound:repair --encolher`. O reparo nasceu
para o caso em que o parser passou a EXTRAIR mais texto, e tinha trava de tamanho
que só deixava passar reparo que cresce. O modo novo inverte a direção e a trava
junto: em vez de exigir que o núcleo velho sobreviva no novo, exige que o texto
novo seja o COMEÇO do atual — prova de que só se cortou o rabo, sem trocar nem
inventar palavra no meio. A comparação ignora acento e pontuação, porque os dois
textos passaram por acabamentos diferentes ("- *Subsolo;*" contra "- Subsolo;").

Dry-run na base: **492 entradas em 126 OS, 16.209 caracteres**. É pouco, e o
relatório explica por quê: **55 ficam bloqueadas**, e são justamente as maiores
(uma de 7.667 caracteres). Nelas o texto novo não é um corte do atual — a ingestão
da época removia linhas que o parser de hoje mantém, então os dois não estão em
relação de subtração e a trava recusa em vez de chutar.

**32 dessas 55 continuariam com citação mesmo depois de reescritas.** Afrouxar a
trava não resolveria: o que falta é o parser aprender aquele formato. O relatório
marca cada uma.

**Aplicado**: 529 entradas em 138 OS, **59.434 caracteres removidos**. Nenhuma
entrada ficou vazia, e rodar de novo acha zero para reparar — o id é derivado do
conteúdo e a trava recusa o que já está no ponto.

Na base, as entradas com citação no corpo caíram de **222 para 44**. As 42 que a
trava recusa continuam intocadas e listadas no relatório, com marca em cada uma
que continuaria citada mesmo se reescrita.

Na OS-0344, que originou a reclamação: a mensagem principal foi de 940 para 334
caracteres, outras duas de 657 para 34 e de 743 para 120.

Depois disso olhei as 44 que sobraram e a trava estava estrita demais. Ela exigia
que o texto novo fosse o COMEÇO do atual, mas o parser de hoje não só corta o rabo
da citação — ele também redige endereço no MEIO. "E-mail do SERV3 em cópia /
@fulano@x.com <fulano@x.com> em cópia / Em qui., 14 de mai…" vira "E-mail do SERV3
em cópia / cópia", que não é prefixo de nada, embora só tenha removido.

A trava passou a ser **subsequência**: toda palavra do texto novo aparece no
atual, na mesma ordem. Prova o mesmo que interessa — nenhuma palavra nova aparece
— sem exigir que as remoções sejam todas no fim. Abaixo de três palavras continua
exigindo o começo, porque "ok" e "ciente" casam como subsequência em quase
qualquer lugar por acaso.

Mais 40 entradas reparadas. **Total na base: 222 → 37 entradas com citação no
corpo, zero vazias.** Das 37, **28 são entradas que são SÓ a citação** — o corpo
da mensagem estava vazio, e cortar deixaria a entrada sem nada. Restam 9 acima de
500 caracteres, das quais 2 a trava recusa (uma iria de 3.946 para 74 caracteres,
o que esvaziaria o chamado).

### As 28 que sobraram viraram um recado, não uma linha solta

Essas 28 são mensagens em que a pessoa respondeu **sem escrever nada novo** — ou
mandou só anexo. Na tela viravam uma linha dizendo
`Em qui., 2 de jul. de 2026 às 11:37, Paulo Modelo escreveu:` e mais nada, que não
informa quem lê.

O `MessageBody` já separava o texto novo da citação e escondia a citação atrás do
botão "Mostrar conversa anterior". Faltava o caso de **não sobrar texto novo**: o
fallback jogava o cru na tela. Agora aparece *"Sem texto novo — só a conversa
citada"* em itálico apagado, com a conversa acessível pelo botão e os anexos
listados logo abaixo.

Isto é exibição, não reparo: o texto continua guardado como chegou. Quatro testes
travam o contrato que a tela usa (`latest` vazio + `quoted` cheio = "não escreveu
nada"), e conferi no navegador com uma mensagem semeada.

### E o resto era um desvio, não um formato

Levantei os 62 casos que ainda traziam citação no corpo esperando achar formatos
de cliente que o parser não conhece. Não havia nenhum: **39 deles entravam por um
desvio.**

`extractForwardedMessageBody` devolve tudo que vem depois do marcador SEM cortar
citação — correto quando a conversa encaminhada É o chamado, como na OS-0289, que
existe por causa do que veio dentro. Só que ele disparava com o marcador em
QUALQUER lugar do texto, e reivindicava também resposta comum que carrega um
encaminhamento velho no fundo da corrente.

O que separa os dois casos é a PROFUNDIDADE do marcador na citação:

| onde está o marcador | o que é |
| --- | --- |
| sem `>` | o remetente encaminhou direto |
| `>` | quem respondeu a ele encaminhou, e ele repassou — ainda é entregar uma conversa (OS-0289) |
| `>>>>` ou mais | história velha enterrada na corrente (OS-0344: seis meses e cinco respostas atrás) |

A medida é feita no valor ORIGINAL, antes de `stripQuoteMarkers` apagar os `>`
que são justamente a prova.

**62 → 34.** Os 34 que ficam são os que o parser reconhece e decide preservar: 23
onde o cabeçalho abre a mensagem (cortar deixaria a OS sem texto) e 11 que são
encaminhamento de verdade. E o encolher, que antes achava 16.209 caracteres para
tirar, agora acha **59.434** em 529 entradas.

Uma correção de diagnóstico: na primeira classificação eu tinha contado 25 casos
de "atribuição nua" e 26 "sem endereço". Fui ao e-mail original e nenhum dos dois
existe — era artefato de olhar a saída depois da higienização, que remove o
endereço e a linha do `escreveu:`.

De quebra, a importação foi refeita: a versão limpa que ela reconstrói é um
PREFIXO da versão inchada já gravada, e a dedupe por igualdade não casava. Agora
compara por contenção nos dois sentidos, com piso de 25 caracteres — "sim", "ok" e
"concordo" são prefixo de qualquer coisa. **1.205 mensagens em 144 OS** (eram
1.280 em 152; as 75 a menos eram redundantes).

## 2026-08-25 (a conversa começava meses antes da OS — e estava toda ali, citada)

A OS-0345 ("Gatos Loan e forro almoxarifado") nasceu em 12/08 com um corpo de
**24 caracteres**: "Bom dia, Serv 3 em cópia.". A conversa real rodava desde
**09 de abril** entre seis pessoas e já tinha passado pelo orçamento de
(valor omitido) e pela autorização. Nada disso estava na OS.

Pedir a thread ao Gmail **não resolve**: aquelas mensagens nunca chegaram à caixa
do sistema, então a API não as tem. Mas elas vêm dentro da mensagem que chegou,
citadas — e a ingestão joga a citação fora de propósito (`stripQuotedReply`),
senão cada resposta repetiria o histórico inteiro dentro da OS.

Novo `api/_lib/quotedChain.js` faz o caminho inverso, e o script
`infra:corrente:importar` importa por decisão explícita — nunca no fluxo de
entrada. Dry-run por padrão; id derivado do conteúdo, então rodar duas vezes não
duplica.

**Na OS-0345**: 18 mensagens importadas, de abril a agosto. O histórico foi de
6 para 27 entradas.

**No resto da base**: aplicado. **1.280 mensagens** recuperadas em **152 OS**,
média de 8,4 por OS e até 36 numa só. A mais antiga é de **12/12/2024** — uma
conversa sobre elevador que começou antes de o sistema existir.

Seis defeitos que só apareceram rodando contra a base real:

| o que quebrava | por quê |
| --- | --- |
| as três mensagens de uma pessoa sumiam | a exportação quebra o endereço no meio (`christus.com. br`) e o marcador não casava |
| `sáb.` engolia a mensagem seguinte | `\w` não casa letra acentuada em JS |
| a mesma mensagem entrava duas vezes | o e-mail traz a corrente em texto **e** em HTML; numa das versões o corpo engolia a citação seguinte |
| um aviso do próprio Serv3 entraria como pessoa | as notificações que ele manda voltam citadas quando alguém responde por cima |
| 20 entradas ficaram com o cabeçalho colado no corpo | a quebra de linha cai **dentro** dos sinais de menor/maior, e o endereço começa na linha seguinte |
| 9 mensagens da Lívia Invenção sumiam | o cliente dela escreve relógio de 12 horas ("às 3:36 PM") e a vírgula esperada não vinha logo após os minutos |

Os dois últimos só apareceram **depois** de aplicar: por isso o `--refazer`, que
apaga o que o script escreveu antes de reescrever. É seguro porque cada entrada
leva `importedFromQuote` — nada mais é tocado. Ao fim, **zero** entradas com
resto de citação no corpo.

O que **não** vem junto: anexos. A citação carrega texto — as fotos e as planilhas
daquela época continuam só nas caixas de quem participou. A tabela do orçamento
chega como texto corrido.

## 2026-08-17 (o e-mail era caixa dentro de caixa — e a prévia mostrava outro e-mail)

Pedido do dono: "os e-mails estão muito carregados". Estavam. Medindo o que sai:

- **Quatro níveis de caixa** — moldura → bloco "Mensagem" → cartão por valor →
  linha com borda. Quatro valores viravam quatro quadros; ninguém enxergava que
  bruto menos imposto dava o valor a pagar.
- **Três textos abaixo de 4,5:1** — os rotulinhos de 10px em maiúscula espaçada
  davam **3,85:1**.
- **A OS aparecia duas vezes** no cabeçalho, e o quadro do lado espremia o título
  a ponto de quebrá-lo em duas linhas.
- **O endereço do botão vinha repetido** logo abaixo, como "Link completo".

E o achado que ninguém tinha visto: existiam **dois desenhos**. `api/_lib/emailTemplates.js`
mandava um e-mail; `src/utils/emailTemplatePreview.ts` desenhava outro, com blocos
que o envio não tem. Quem ajustava um modelo nas Configurações aprovava uma coisa e
o destinatário recebia outra. Agora a prévia só traduz o modelo em parâmetros —
quem desenha é o módulo do envio.

A divergência escondia um defeito real: o envio juntava quebras de linha com
espaço (a prévia usava `<br/>`). O aviso de nova OS chegava como parágrafo corrido —
"Assunto: … Solicitante: … Sede: ALD Região: Fortaleza". Agora esses campos vão na
tabela de detalhes, que é o que eles são.

| | antes | depois |
|---|---|---|
| caixas aninhadas | 4 níveis | **1 moldura** |
| textos abaixo de 4,5:1 | 3 | **0** (pior caso 5,90) |
| HTML do aviso financeiro | 7.658 B | **6.125 B** |
| desenhos do mesmo e-mail | 2 | **1** |
| testes de template | 0 | **22** |

Feito o primeiro, veio a pergunta certa: "arruma só 1 e-mail?". Levantando **todos**
os que o sistema manda, dois nunca tinham passado por moldura nenhuma:

- **O aviso de chuva saía em texto puro** — chegava na fonte de máquina de escrever
  do cliente, com as duas fontes de medição em linhas indentadas por espaço. Agora
  usa a mesma moldura, e o disparo de teste se identifica numa tarja âmbar (a única
  caixa colorida que sobrou no sistema: e-mail de teste que chega numa caixa real
  sem se identificar faz alguém sair atrás de goteira que não existe).
- **A resposta da conversa** — o e-mail mais enviado — saía em `<p>` cru, sem fonte,
  tamanho ou cor, no padrão de cada cliente. Continua **sem cartão** de propósito
  (cai na thread do solicitante e tem que ler como mensagem de gente), mas ganhou a
  tipografia dos outros e o mesmo tratamento de link e @menção — antes, a foto
  colada no corpo virava texto morto justamente no e-mail mais enviado.

O encerramento financeiro em `financeClosure.ts` também monta HTML, mas é documento
de impressão, não e-mail — ficou de fora de propósito.

## 2026-08-17 (nenhum e-mail automático jamais saiu — e o sistema não sabia dizer)

A pergunta era simples: "choveu de madrugada, nossos alertas pegaram?". Não
pegaram. Puxando o fio, a `emailOutbox` tinha **213 documentos e todos em
dead-letter — zero enviados**. Nunca, nem uma vez, um e-mail automático chegou.

Pior: o motivo de cada uma das 213 falhas estava gravado como `[object Object]`.
Meses de evidência apagada na hora de escrever. A causa foi reproduzida no
emulador com controle negativo e positivo: quando o erro não é um `Error`, o
`String(error.message)` vira `[object Object]` e leva o diagnóstico junto.

Três consertos, todos no mesmo defeito de forma diferente:

| Onde | O que acontecia | Agora |
|---|---|---|
| `emailOutbox` | motivo virava `[object Object]` | `describeOutboxError` tenta 6 formatos antes de desistir |
| despacho em `api/mail.js` | HTTP 500 sem corpo lido | o corpo entra na mensagem do erro |
| `?route=rain-alert` | respondia só "Falha ao avaliar a chuva." | vem o `motivo` (ex.: `invalid_client`) |

Novidades para operar: `?route=email-diagnose` responde **por que** o e-mail não
sai sem expor segredo nenhum (só nomes de variável e booleanos), e o aviso de
chuva aceita `?para=` para testar num endereço só — travado em simulação, senão
quem tivesse o `CRON_SECRET` teria um relé aberto na identidade do Serv3.

Também de hoje: a báscula do CEMADEN (0,2 mm) passou a ser o limiar do alerta —
decisão do dono, "qualquer chuva tem que avisar"; visita desmarcada deixou de
virar falta; e no Rubronegro o vermelho de perigo virou âmbar, porque acento e
perigo eram a mesma cor e "salvar" parecia "excluir".

**Fica pendente:** nada disso está em produção — os commits não foram enviados.

## 2026-08-14 (o dourado da marca não passava em contraste — nos dois sentidos)

Consultei o gpt-5.6-sol sobre o que ainda faltava no visual e pedi contestação.
Ele acertou os três pontos que eu pude medir, incluindo um em que **eu ia mexer no
token errado**:

| Ele disse | Veredito | Medição |
|---|---|---|
| "Não conserte os textos fracos escurecendo `text-sub`" | ✅ | `#465563` no branco já dá **7,66:1** |
| "A borda `#cfcfcf` é fraca pra significar 'interativo'" | ✅ | **1,56:1**; WCAG 1.4.11 exige 3,0 |
| "A tabela da Gestão está superajustada em 1209px" | ✅ | sobra **0px** a 100%; a 110% transborda 63px |

Medindo a tela com as transições desligadas, apareceu o que nenhum de nós tinha
visto: não eram 13 textos fracos, eram **21** — e todos no mesmo número, **3,09:1**.
Onze em branco sobre o botão dourado, dez em dourado sobre o fundo branco. Todos a
12px, tamanho que exige 4,5:1. O acento da marca reprovava **nos dois sentidos**.

Um token conserta os dois lados: `--theme-roman-primary` de `#b08d57` para
`#8c7045` (hover `#7a5f33`). Zero componentes tocados, e continua lendo como dourado.

| | antes | depois |
|---|---|---|
| pior contraste | 3,09 | **4,65** |
| textos abaixo de 4,5 | 21 | **0** |
| mediana | 7,66 | 7,66 |

### A cor da etapa não dizia nada — 6 status, 1 aparência

O ponto do Sol sobre semântica de cor, medido no navegador. O `StatusBadge` dava um
matiz diferente para cada etapa (sky, violet, amber, orange, emerald, cyan, indigo).
Na tela da Gestão:

| | antes | depois |
|---|---|---|
| status distintos | 6 | 6 |
| **aparências distintas** | **1** | **3** |

O `.theme-bridge` captura todos esses matizes e os achata no dourado do tema — todos
menos o vermelho. A cor prometia dizer a etapa e não dizia nada, em nenhum dos 4 temas.

Restaurar os 7 matizes seria pior: teriam de passar em contraste nos 4 temas, e o
olho não separa 7 tons parecidos numa tabela densa. O agrupamento não foi inventado
— está no vocabulário do próprio sistema, onde **9 dos 13 status começam com
"Aguardando"**:

| grupo | status | tratamento |
|---|---|---|
| precisa de triagem | Nova OS | acento, pílula contornada |
| parado esperando | **9 "Aguardando…"** | neutro |
| está andando | Em andamento | `success` (verde) |
| terminou | Encerrada | neutro claro |
| morreu | Cancelada / Reprovada | `danger` (vermelho) |

Numa tabela onde 70% das linhas dizem "Aguardando alguma coisa", a pergunta do gestor
é **quais estão de fato andando** — e essa varredura passou a funcionar. Uma cor nova
só: verde. Dourado, vermelho e neutro já existiam.

Dois tokens de função entraram (`success`, `danger`), escolhidos já **contra a própria
tinta de 12%** em cada tema. O acento não pôde ganhar fundo pelo mesmo motivo: ele tem
só 4,8:1 de folga sobre a superfície, e uma tinta dele mesmo come essa folga — a 12% o
texto cai para 3,96 e nem a 6% chega aos 4,5. Por isso a pílula da triagem é
contornada. Medido depois: **zero textos de badge abaixo de 4,5:1 nos 4 temas**.

### O resto do bridge: 353 classes migradas para função

Fechando o item. Fora do badge sobravam 207 classes de matiz cru em 24 arquivos, mais
153 de vermelho. O mapa saiu do contexto de cada uso, conferido antes:

| matiz | significado real | vira |
|---|---|---|
| amber, orange | atenção / pendência | **acento** — o bridge já pintava de dourado, então a aparência não muda; muda a honestidade |
| emerald, green | sucesso | **`success`** — aqui a aparência muda, e é o ganho |
| sky, blue, indigo, cyan, violet | informação | **neutro** — deixa de gritar como acento |
| red | erro / destrutivo | **`danger`** |

**O vermelho entrou por medição, não por simetria.** O bridge nunca o achatou, então
ele renderizava vermelho de verdade — inclusive no tema escuro, onde `text-red-700`
sobre `#0b0f14` media **2,73:1**. Migrar para o token o torna claro nos temas escuros.

Dois casos exigiram julgamento, não regra:

- **`AuditLogsView`** pinta **categorias**, não severidades. O mapa automático
  transformou "financeiro" em sucesso e "aprovação" em atenção — pior que o defeito
  original, porque passa a *afirmar* algo falso. Todas ficaram neutras; só `exclusao`
  é vermelha, porque apagar é destrutivo de verdade.
- **Os gradientes de Configurações** são decoração de cabeçalho de seção, escapam do
  bridge e não prometem significado. Ficaram.

E a armadilha do acento reapareceu, espalhada pela própria migração: `bg-primary/12`
com `text-primary` reproduziu 21 vezes o que eu tinha documentado para o badge. Onde o
bloco é tingido de acento, o texto passou a ser o principal — o bloco já é o sinal.
Junto, saiu a opacidade de `text-sub` em texto (`/70` mede 3,53 e `/80`, 4,45).

Dois tokens de rótulo entraram pelo mesmo motivo do `on-primary`: `on-success` e
`on-danger`. Nos temas escuros o verde e o vermelho são claros, e branco em cima deles
mede 1,92 e 2,77.

**Medido depois, nos quatro temas, ~470 elementos cada: zero abaixo de 4,5:1.**
Antes: 24 no tema claro, 3 grupos no escuro. Restam 16 cores cruas, todas
deliberadas — 12 gradientes decorativos e os tons de grupo da agenda.

### No Rubronegro, acento e perigo eram a mesma cor

Achado que **só o print revelou** — a medição dizia que estava tudo certo.

Naquele tema o acento da marca é vermelho (`#e83d38`) e `danger` também era
(`#f87171`). Resultado: o botão "Definir próxima ação" e a borda de "Vencidas"
gritavam igual, e a distinção entre *"isto se clica"* e *"isto está atrasado"*
sumia. Contraste passava nos dois; **significado, não**. É a advertência do Sol na
prática: *mesma luminância preserva contraste, não preserva percepção*.

Duas mudanças, porque uma sozinha não apareceria na tela:

1. **`danger` do Rubronegro virou âmbar** (`#fbbf24`) — 41 graus de matiz do acento,
   9,83:1 sobre a própria tinta, 11,95:1 com o rótulo escuro. É o único tema em que
   `danger` não é vermelho, e a razão está escrita ao lado do token.
2. **Os tons de grupo da agenda saíram de cor crua para token.** Eram `red-600`,
   `amber-500` e `slate-400` literais — escolhidos em 13/08 para resolver o sumiço
   das tintas pastel no tema escuro, e que resolviam aquilo criando outro problema:
   cor crua não segue tema nenhum, então trocar o token não mudaria nada na tela.

E `aguardando-sede` saiu do âmbar para neutro por causa do texto que ele mesmo
exibe: *"o horário passou — a pergunta já foi enviada, ninguém precisa ligar"*. Grupo
que declara não precisar de ação não devia vestir cor de alerta — e, com o `danger`
em âmbar, os dois ficariam a 5 graus de matiz um do outro.

### A visita desmarcada deixa de ser registrada como falta

O estado `cancelado` existia no domínio (`COMMITMENT_STATE`, com o comentário *"não é
mais necessário — a sede resolveu, a OS caiu"*), o cliente existia
(`cancelCommitment`) e o servidor tratava (`api/tickets.js`, grava o estado e recusa
com 409 se o compromisso já foi encerrado). **Faltava o botão.**

Sem ele, quem opera só tinha duas respostas para uma visita marcada:

| situação | o que dava para registrar |
|---|---|
| a visita aconteceu | "veio" + desfecho |
| o fornecedor não apareceu | "não veio" |
| **a visita foi desmarcada** | **nada — ou mentir "não veio"** |

E "não veio" não é rótulo inocente: é o sinal que a agenda usa para apontar
fornecedor que falha. Cada cancelamento registrado como falta **sujava a métrica de
quem realmente falhou**.

Agora existe nos dois momentos em que faz sentido, porque o servidor aceita enquanto
o estado guardado for `agendado`:

- **antes da hora** — linha discreta no cartão ("Elétrica Norte às 09:00 · Foi
  desmarcada"), em dois toques, porque cancelar é decisão e clique solto em cartão
  denso erra fácil;
- **depois da hora** — terceira opção ao lado de "Veio" e "Não veio", que é
  exatamente onde hoje se era forçado a mentir.

Verificado de ponta a ponta no emulador: criei a visita pela interface, cancelei, e
li o banco pelo SDK admin — `state = cancelado`. O 409 do servidor (compromisso já
encerrado por outra pessoa) aparece como mensagem no próprio cartão.

### Caça de bugs

Varredura medida — transbordo, rótulo acessível, estado vazio, console, e leitura do
código nos pontos de risco. Quatro defeitos reais.

**1. A data adiantava um dia a partir das 21h.** `formatInputDate` usava
`toISOString()` direto; em Fortaleza (UTC-3) isso joga o fim do dia para o dia
seguinte. Estava documentado como P3 do backlog, mas chega ao usuário no **checklist
de encerramento financeiro**, que pré-preenche "serviço iniciado em" e "concluído em":
um registro salvo às 21h30 voltava com a data de amanhã. Provado no fuso -3:

```
hora local   antes        depois
20h30        2026-03-10   2026-03-10
21h30        2026-03-11   2026-03-10   <-- adiantava
```

O conserto é o mesmo que a função irmã já fazia — as duas viraram uma conta só. O
teste que *documentava* o desvio agora cobra o acerto.

**2. Buscar algo inexistente na tela Hoje deixava a tela em branco.** Cada grupo da
agenda devolve `null` quando fica vazio, e o único estado vazio existente cobria
"nenhuma OS carregada" — não "a busca não achou". Medido: o texto da tela caía de
**3.165 para 48 caracteres**, sem uma palavra explicando. Tela em branco é
indistinguível de defeito, e esta é a porta de entrada de quem opera. A Gestão já
dizia "Nenhuma OS corresponde aos filtros"; aqui não dizia nada. Agora diz, e oferece
"Limpar a busca".

**3. O modal de confirmação não prendia o Tab.** O comentário dizia "simple focus
trap" e só dava foco inicial — Tab saía para a página atrás. É justamente o modal que
confirma **ações destrutivas**: sair dele por Tab e apertar Enter num controle de
fundo é o acidente que a confirmação existe para evitar. A lógica correta já existia
no `ModalShell`.

**4. Quatro filtros sem nome acessível** (2 na Caixa de Entrada, 2 na Auditoria) —
um leitor de tela anunciava "caixa de seleção" sem dizer do quê.

**O que investiguei e NÃO era defeito**, para não virar retrabalho depois:

- Os gráficos avisam `width(-1)` no console em 390px, mas **renderizam** (252×288). É
  ruído do primeiro quadro, não gráfico invisível.
- `parseCurrency("1,234.56")` devolve 0. É **por projeto**: adivinhar formato foi o
  que causou o defeito de inflar valores 100× que já foi corrigido. Recusar entrada
  ambígua é mais seguro que chutar.
- Nenhuma tela tem rolagem horizontal indevida a 390px (a tabela da Gestão rola
  dentro do próprio contêiner, que é o esperado).

### Código morto: o que saiu, e o que NÃO saiu

Levantamento por grafo de imports a partir do `src/main.tsx`, não por casamento de
nome — a primeira tentativa acusou `App.tsx` como órfão.

**Saiu:**

| | |
|---|---|
| `.theme-bridge` inteiro | **154 linhas** de CSS |
| Cormorant Garamond + Inter no `index.html` | duas famílias baixadas em toda visita |
| exports sem consumidor | 9 |

O bridge existia para remapear classes legadas do Tailwind (`bg-white`, `bg-stone-*`,
e os matizes semânticos) para os tokens do tema. Depois das migrações de hoje,
**nenhuma classe viva casava com nenhuma das 104 regras** — era casca. Medido depois
de remover: 605 elementos no tema claro e 661 no escuro, **zero abaixo de 4,5:1**.
Nada mudou de aparência, que era a aposta.

As fontes do `index.html` não eram usadas desde que o app adotou Manrope e Source
Serif 4 — o CSS as importa por conta própria. Eram duas requisições bloqueantes para
não pintar um caractere.

**NÃO saiu — e a distinção importa:**

Os **22 arquivos** de `src/views/inbox/` que o grafo aponta como inalcançáveis são o
editor de Cotações. Não é código esquecido: o commit `f7493ce` os deixou de fora de
propósito e escreveu por quê —

> *"ficam no repositório sem ninguém importando — não entram no bundle, e são a
> ÚNICA CÓPIA desse editor caso a decisão seja manter o financeiro."*

O fluxo teve **235 ações auditadas entre março e maio**, parou em 19/05 e ninguém
decidiu se volta. Apagar seria destruir a única cópia de uma funcionalidade que foi
usada, para resolver um problema que não existe: eles não entram no bundle.

Junto ficam os oito exports que os servem (`saveQuotes`, `saveContract`, os uploads,
`executionFlow`), pela mesma razão. E fica `cancelCommitment`: o servidor **trata** o
cancelamento (`api/tickets.js:980`), então é um cliente funcional sem botão — apagar
metade deixaria a outra órfã.

### Ícones: a régua, e o teste que importava mais que ela

Último item da fila, e o próprio Sol o colocou por último: *"convergir significados
importa mais que convergir números"*. Então a auditoria começou pelo significado.

**A mesma ação usa sempre o mesmo ícone?** Quase. O cruzamento rótulo × ícone
acusou 13 pares, mas **12 eram falso positivo meu**: o `Loader2` é o giro de
"carregando" do *mesmo* botão, não um segundo desenho para a mesma ação. Sobrou um
par real — `Plus` e `PlusCircle`, ambos querendo dizer "adicionar". Unificados.

**O mesmo ícone significa sempre a mesma coisa?** O caso que mais assustava era
`ArrowRight` rotulado "Voltar" no acompanhamento público. Fui ver: é
`<ArrowRight className="rotate-180" />` — girado, **desenha uma seta para a
esquerda**. Não era defeito visual, era vocabulário redundante no código, com
`ArrowLeft` já em uso para "Voltar" no resto do app. Trocado pelo ícone certo.

**Os tamanhos, aí sim.** De 15 distintos para 6:

| | antes | depois |
|---|---|---|
| interface | 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24 | **14 · 16 · 20** |
| ilustração | 28, 32, 64 | 28 · 32 · 64 *(mantidos)* |

Os grandes ficam por recomendação explícita do Sol — "não force os ícones de 64px a
virar 20px só para satisfazer a contagem". São estado vazio e cabeçalho de modal,
categoria separada.

O risco real era a **tabela da Gestão**, que cabe com folga zero em 1280px e tinha
ícones de 12 e 13px crescendo para 14. Medido depois: **1209px, sobra 0, sem
rolagem horizontal** — igual a antes.

De quebra, a guarda de alvo de clique acusou instabilidade na Caixa de Entrada e
passou no retry. Isolada, 4 de 4 verdes: a espera fixa media a tela no meio da
montagem, e um controle ainda sem conteúdo mede menos do que vai medir. Agora ela
lê até estabilizar. Guarda que falha à toa é guarda que o time aprende a ignorar.

### Piloto de peso tipográfico — e uma correção ao que eu disse ao Sol

O briefing afirmava que "a interface inteira tem um peso só", a partir da contagem
de classes: 499 `font-medium` contra 1 `font-normal`. **Isso estava errado.** Contei
classe, não renderização — o corpo sem classe herda 400 do `body`. Medido na tela:

| | Hoje | Caixa de Entrada |
|---|---|---|
| sans 400 (corpo) | 49 | 30 |
| sans 500 (rótulo, controle) | 61 | 31 |
| sans 600 (ênfase) | 21 | 22 |
| serifa 600 (título) | 6 | 36 |

Os quatro papéis que o Sol propôs já existiam. O defeito não era a falta de sistema,
era **onde o peso estava**:

- **Na tela Hoje, o item mais pesado do cartão era o menos importante.** O comentário
  do código diz "a AÇÃO é o título, o assunto vira contexto embaixo" — e o título
  vinha em 500 enquanto o número da OS, na linha de contexto, vinha em 600. O código
  contradizia o próprio comentário. Título → 600; número → 500 (ele já se distingue
  por fonte monoespaçada *e* cor, o 600 era um terceiro sinal para o mesmo fim).
- **Na Caixa de Entrada, o 600 da seleção competia com um 600 permanente.** O nome do
  solicitante estava sempre em 600, e o assunto só chegava a 600 quando o item estava
  aberto — então a marca de "é este" nascia disputando atenção. Solicitante → 500.

Resultado medido: na Hoje, o que está em 600 deixou de ser número de OS e passou a
ser **título de ação**. Na Caixa de Entrada, sans 600 caiu de **22 para 1** — e esse
um é o nome do autor de uma mensagem na conversa, que é ênfase legítima.

Nenhuma das 499 ocorrências foi substituída em massa: o Sol pediu piloto nas duas
telas mais usadas antes de mexer no resto, e o piloto mostrou que a régua já existe.

### Algarismos tabulares e alvo de clique

Dois itens da fila do Sol, os dois decididos por medição.

**Algarismos.** A pergunta que decide era se a fonte sequer tem a variante:

| fonte | larguras distintas dos 10 dígitos | com `tabular-nums` |
|---|---|---|
| **Manrope** (sans) | **9** — de 40,6 a 62,6px em corpo 100 | uniformes (62) |
| Source Serif 4 | **1** — já uniformes | sem efeito |

O "1" da Manrope é **35% mais estreito** que o "0" — numa coluna de datas,
"11/11" e "08/08" não se alinham. A serifa já é tabular por padrão, então títulos
e totais nunca tiveram o problema.

Uma regra em `table` resolve a Gestão inteira: **32 números proporcionais viraram 1**.
Fora da tabela, só onde valores se empilham para comparação (bruto/imposto/líquido
no Financeiro). Número dentro de frase — "20 obras", "Últimos 30 dias" — fica
proporcional de propósito: alargar o "1" no meio de um texto abre um buraco.

**Alvo de clique.** A WCAG 2.5.8 pede 24×24px. Medido em 7 telas, 220 controles:
**15 reprovavam** — ícones de 16×16 sem área ao redor na Caixa de Entrada,
"Editar"/"Excluir" de 20px de altura em Acessos, o rótulo de um checkbox na Gestão.
Todos corrigidos; agora **zero**.

Os 111 controles entre 24 e 36px ficaram como estão. O Sol recomenda 36–40, mas
isso é conselho de usabilidade, não norma — e engordá-los quebraria a tabela da
Gestão, que cabe com folga zero em 1280px.

Duas escolhas de medição que mudam o resultado, registradas no teste: o alvo de um
checkbox é o **`<label>`** que o envolve, não o `<input>` de 14px; e só conta o que
está visível, senão menu fechado e modal não aberto entram na conta.

Trava em `tests/alvo-de-clique.e2e.spec.ts`, no `test:e2e`.

### Os gráficos dos Indicadores passam a ter tema

O `KpiView` tinha **79 cores cravadas** em props do Recharts — `fill`, `stroke`,
`contentStyle` recebem cor por *valor*, não por classe, então esta tela nunca
participou de tema nenhum. No tema escuro a barra de "Concluídas" (`#1a1a1a`) sobre
o fundo `#0b0f14` media **1,01:1**: invisível. E a linha de destaque ainda usava
`#b08d57`, o dourado *anterior* ao ajuste de contraste — os gráficos ficaram para
trás quando o acento escureceu.

Um `usePaletaDeGraficos()` lê as variáveis do tema ativo. As séries saem de tokens
que já têm contraste garantido, em degraus distintos de luminância para se separarem
entre si:

| papel | token | contraste sobre a superfície (4 temas) |
|---|---|---|
| série A | `text-main` | 16,4 – 18,1 |
| série B | `text-sub` | 7,66 – 12,4 |
| série C | `border-control` | 3,05 – 3,29 |
| destaque | `primary` | 4,64 – 6,67 |

A barra empilhada usa A e C, não A e B: no tema escuro esses dois ficam a **1,45**
um do outro e virariam um bloco só.

**Duas coisas quebraram e só a medição pegou:**

1. **Um `useEffect` dependente do `theme` do contexto não funciona.** O `data-theme`
   é escrito no `<html>` por um efeito do AppContext, e no React os efeitos dos
   filhos rodam **antes** dos do pai — a leitura pegava o tema anterior e, como
   `theme` não mudava de novo, ficava velha para sempre. Trocar para o tema escuro
   deixava os gráficos com as cores do claro. A fonte da verdade virou o **atributo**,
   observado com `MutationObserver`.
2. **A legenda do Recharts pinta o rótulo com a cor da série**, ignorando o
   `wrapperStyle`. A série C media 3,13:1 como texto. Quem identifica a série é o
   quadradinho ao lado, então o rótulo passou a usar a cor de texto do tema.

Medido na tela, tema claro e escuro, 119 elementos cada (HTML + texto dentro do SVG):
**zero abaixo de 4,5:1**. E a troca de tema atualiza os gráficos sem recarregar.

### Contorno de controle e foco de teclado

Seguindo a fila do Sol. A borda a 1,56:1 contra os 3,0 da WCAG 1.4.11 era o ponto
dele, e a medição confirmou — mas mostrou que escurecer o token seria errado:

| | controle | moldura |
|---|---|---|
| `border-roman-border` renderizado | **106** | 113 |
| ocorrências no código | 253 | 356 |

Moldura (painel, tabela, agrupamento) **não** é coberta pela 1.4.11, e engrossar 113
delas desfaria a poda visual. Token separado, `border-control`, e **uma regra** em
vez de 253 edições — porque o critério não é "esta borda aqui", é "isto é um
controle":

```css
button.border-roman-border, input…, select…, textarea… { border-color: … }
```

A especificidade é o mecanismo: `button.border-roman-border` (0,1,1) ganha do
utilitário (0,1,0) e **perde** para `hover:`/`focus:` (0,2,0). Por isso a regra mora
na camada de utilitários — fora de camada, venceria até o hover.

Medido nas seis telas: de 41/41 reprovando na Gestão e 21/21 na Inbox para **zero**,
pior caso 3,10.

**Foco de teclado.** As linhas da tabela da Gestão traziam `focus:outline-none` e
deixavam como único sinal uma tinta do acento a 10% — **1,13:1**. Quem navegava por
teclado não via onde estava. E na barra lateral o anel dourado dava 2,95:1 (o laranja
do blue-orange, 2,30). Procurei um tom que passasse em todo fundo e **não existe** —
mesma álgebra do rótulo do athletico: nada contrasta ao mesmo tempo com branco e com
cinza-médio. Mas a barra é escura nos quatro temas, então lá o anel é branco, com
folga (pior caso 8,15:1).

Duas armadilhas no caminho, ambas registradas em comentário para não custarem duas
vezes: `transition-colors` **anima `outline-color`**, então medir logo depois do Tab
pega a transição no ponto de partida (`currentColor`) — um botão dourado de texto
branco reportava contorno branco a 1,04:1, defeito que não existia. E `element.focus()`
por script não ativa `:focus-visible`, nem `:focus` numa aba sem foco de janela:
medição de foco **só vale com Tab de verdade**, por isso a guarda nova é E2E.

Trava em `tests/foco-visivel.e2e.spec.ts`, agora no `test:e2e`.

### O conserto de verdade: o acento tem dois empregos, não um

Ao estender para os outros temas, ficou claro que o problema era mais fundo — e que
o tema escuro **prova** que um token só não resolve. Lá o azul *precisa* ser claro
para servir de texto sobre o fundo escuro (6,67:1), e é justamente por ser claro que
o rótulo branco em cima dele reprovava (2,63:1). São pares opostos: não existe valor
de azul que satisfaça os dois.

O acento responde a duas perguntas diferentes, e agora tem dois tokens:

- **`primary`** — o acento como **texto** sobre a página. Passa contra `surface` e `bg`.
- **`on-primary`** (novo) — o **rótulo sobre o preenchimento**. Passa contra `primary` e `primary-hover`.

| tema | primary | on-primary | texto/sup | texto/fundo | rótulo | rótulo no hover |
|---|---|---|---|---|---|---|
| official | `#b08d57` → `#896e44` | branco | 4,80 | 4,60 | 4,80 | 6,17 |
| blue-orange | `#ff7a00` → `#b35500` | branco | 4,98 | 4,63 | 4,98 | 6,44 |
| dark | `#4da3ff` *(intacto)* | `#0b0f14` | 6,67 | 7,32 | 7,32 | 5,18 |
| athletico | `#e10600` → `#e83d38` | `#0b0808` | 4,64 | 4,90 | 4,90 | 6,17 |

Dois achados no caminho: o **athletico é matematicamente impossível com rótulo
branco** (para o vermelho servir de texto no fundo escuro ele precisa ser claro, e
aí o branco em cima não fecha em nenhuma tonalidade) — lá o rótulo virou preto. E o
**hover dele agora clareia em vez de escurecer**: escurecendo, o rótulo preto cairia
para 3,5:1.

No tema escuro **nenhuma cor mudou** — bastou o token novo.

Nos componentes, 24 preenchimentos sólidos trocaram `text-white` por
`text-roman-on-primary`, e 31 botões escuros que viram acento no hover ganharam
`hover:text-roman-on-primary` (só no hover: em repouso eles estão sobre a barra
lateral, onde no tema escuro o `on-primary` quase preto sumiria).

Medido na tela, nos quatro temas: **zero textos abaixo de 4,5:1**, pior caso 4,64.
Trava nova em `tests/unit/contrasteDoAcento.test.ts` — relê o CSS, refaz a conta nos
quatro temas e verifica que o hover continua um passo visível do repouso. Confirmei
que ela falha: com o `#b08d57` de volta, acusa os 3,09 nos dois sentidos.

Consulta guardada em `Segundo Cerebro/.../Serv3 — Consulta 11 melhorias visuais.md`,
com a fila que saiu dela: contraste de componentes e foco, tokens semânticos,
`tabular-nums` em datas e IDs, piloto de peso tipográfico em Hoje e Caixa de Entrada.

## 2026-08-14 (o tempo fala baixo no dia seco e alto quando importa)

Pedido do dono: *"podia ser um pouco mais chamativo a questão do tempo"*. O destaque
não podia ser permanente — bloco de clima gritando num dia de sol é o enfeite que
saiu do Início. Então o que cresceu foi o **contraste entre os dois estados**, que
antes era quase nada (só a cor do texto mudava).

| | Dia seco | Chuva a caminho |
|---|---|---|
| Tamanho | 140×29px | **310×73px** |
| Fundo e borda | nenhum | dourados |
| Conteúdo | `31° · 0% de chuva` | `88% de chuva · 24° · pico em 2h` + botão **1 DE ÁGUA →** |

São **5,6× mais área** no estado que decide se a visita ao telhado é hoje ou não. O
botão de água deixou de ser um chip e virou alvo de verdade: número, rótulo e seta.

**O custo, medido:** o primeiro cartão da agenda desce de 137px para **161px** (18% →
22% da tela) — mas só nos dias de chuva. No dia seco a tela volta ao que era.
Verificado a 1366, 1280 e 390: cabe nos três, sem rolagem horizontal.

## 2026-08-13 (a landing era o login com um clique a mais)

Pedido do dono: rework da tela de entrada pública. Medindo antes de desenhar, o
problema não era estilo — era **duplicação**.

A landing mostrava logo + "Gestão de **Manutenção**" em serifa com o dourado no
itálico. O painel esquerdo do login mostra **exatamente isso**: mesmo logo, mesmo
título, mesmo tratamento. O único conteúdo próprio dela eram dois cartões — entrar e
abrir chamado. Resultado: as **28 pessoas com acesso** atravessavam todo dia uma tela
que repetia a seguinte.

Agora `/` **já é o formulário de login** — zero cliques. O "Voltar" sumiu de lá, porque
voltar sem destino é laço. `LandingView.tsx` foi deletada.

**O caminho do chamado não foi enterrado, e isso é decisão de produto.** Medido: 98%
das OS nascem por e-mail (177 de 181) e só 2% pelo formulário (4 na história inteira).
O reflexo seria encolher o formulário — mas a Consulta 6 do vault registra que o
Diretor quer **obrigar** a abertura por ele, e o Sol ficou do lado dele no princípio.
O caminho é estratégico e subutilizado; reduzi-lo brigaria com a direção. Ele ganhou
bloco próprio abaixo do login, com sobrancelha "Não é da equipe?" e a informação que
faltava: *"Sem login. O acompanhamento vai por e-mail."*

**O bloco escuro atrás do logo saiu.** Retorno do dono: *"esse Serv3 com fundo escuro
no meio do claro fica muito ruim"*. A caixa `bg-roman-sidebar` não protegia nada — o
SVG é predominantemente **dourado** (`#c9903b`, `#dba346`, `#e1b15f`) com contornos
escuros, então tem contraste próprio no claro. No escuro é que os detalhes se perdiam.

### O defeito que a investigação revelou, e ele iria para produção

Fundir landing e login quebrou **6 E2E**, e a causa era grave: o redirecionamento
pós-login só olhava para `VIEWS.LOGIN`. Quem entrava por `/` — o caso normal, e o
valor guardado no localStorage — **logava com sucesso e ficava preso no próprio
formulário**, com o botão girando.

Teria chegado à operação como "não consigo entrar no sistema". Agora `LANDING` e
`LOGIN` são tratadas juntas em todo lugar, com o motivo escrito no código.

## 2026-08-13 (o Início deixa de ser a porta; quem opera entra na agenda)

Pedido do dono: *"a tela de Início parece meio deslocada"* — e depois da poda de hoje
dava para provar por quê. Para quem opera, **100% do que restava nela era link para
outra tela**: quatro cartões de gargalo e três atalhos, todos abrindo a Gestão. Um
saguão que só aponta para as duas telas onde o trabalho acontece não é tela, é uma
parada a mais no caminho.

**Quem opera entra direto no Hoje.** A tela de entrada passou a ser derivada do papel,
não uma constante — mandar todo mundo para a mesma porta foi o que criou o saguão.

**E o Hoje deixou de ser prévia de Admin.** Ficou fechado enquanto era experimento, e
a medição de hoje mostrou o preço: a agenda existe COMPLETA (campo, gravação,
precedência, tela) e tinha **1 OS com data futura em 181**. Não era desenho ruim nem
falta de adesão — os **7 gestores**, incluindo quem responde por 406 das 1.207 ações
dos últimos 90 dias, não enxergavam a tela onde a próxima ação se define.

**O solicitante não perdeu a tela dele.** `Usuario` são **18 dos 28** cadastrados, e o
Início era o portal de acompanhamento deles. Ele continua, agora chamado *"Minhas
solicitações"* — e sem os cartões de gargalo, que chegavam lá **sem clique** porque
`abrirGestao` só existe para quem opera. Eram números mortos na única tela deles,
exatamente o que passamos o dia tirando.

### O tempo, e por que ele não é enfeite

O cabeçalho do Hoje passou a mostrar **temperatura e chance de chuva** em Fortaleza.

Termômetro sozinho seria decoração — e decoração é o que acabou de sair do Início.
O que justifica é a ponte medida: **26 das 178 OS (15%) são problema de água**, e o
aviso de chuva por e-mail já existe no Serv3 justamente porque chuva vira goteira.
Então, quando a chuva pesa (≥40% ou chovendo), o bloco deixa de ser leitura e vira
porta: mostra quantas OS de água estão abertas e abre a lista.

- **Fonte: Open-Meteo, no NAVEGADOR.** Gratuita, sem chave e com CORS — não gasta
  nenhuma das **12 funções serverless** do plano Hobby, que já estão todas em uso.
- **Previsão, não observação.** O METAR que já existe entrega chuva OBSERVADA, que é
  o gatilho certo para o e-mail ("acabou de chover, confira as goteiras"). Aqui a
  pergunta é outra: *vai* chover, para decidir se agenda a visita no telhado hoje.
- **Falhar não é evento: o bloco some.** Clima é contexto, não fila de trabalho — uma
  tarja de erro sobre a agenda custaria mais do que a informação vale.
- **Filtro "Água" de primeira classe na Gestão**, visível e desligável. Chegar numa
  lista recortada sem enxergar o recorte é como a pessoa conclui que o sistema perdeu
  OS — foi o defeito do botão "Abrir em Financeiro", removido em 12/08.

Verificado no navegador ponta a ponta: Admin cai no Hoje (barra sem Início, sem
rótulo de prévia); `Usuario` cai em "Minhas solicitações" com **zero números mortos**;
e, simulando 88% de chuva, o botão "1 de água" aparece e leva à Gestão com **1 linha —
"Goteira no refeitório"** — e o chip "Água (1)" aceso.

⚠️ O seed ganhou `waterIssue` na OS de goteira pela mesma lição dos grupos vazios:
recurso sem dado no seed é recurso que nenhuma verificação exercita.

### Cinco E2E quebrados pela mudança de porta — e a lição do helper

Trocar a tela de entrada derrubou **5 specs de uma vez**, todos pela MESMA linha: o
helper de login esperava o cabeçalho `/olá,/i`, que é do Início. Quem opera passou a
cair no Hoje e o heading deixou de existir.

Agora o sinal de "entrou" é a **barra lateral** (o botão Sair), que existe para
qualquer papel. Amarrar o login à tela de destino fazia o helper reprovar sempre que
a porta de entrada mudasse — decisão de produto, não regressão.

### A fileira de contadores do Hoje sai: 33% → 18% da tela antes do primeiro dado

Retorno do dono: *"a tela Hoje é ruim visualmente, a questão de descer a tela para
ver os dados"*. Medido a 1366×768: a fileira ocupava **117px (15% da altura)** e
empurrava o primeiro cartão para **254px** — um terço da tela gasto antes de aparecer
qualquer OS.

E o que ela mostrava já estava 30px abaixo: cada seção traz o próprio total ao lado
do título. Eram **quatro números repetidos, nenhum clicável e dois deles zero** — as
duas regras aplicadas ao Início hoje (zero não aparece; número é porta) nunca tinham
passado pelo Hoje.

Removida: primeiro dado em **137px (18%)**.

### E aí o dono perguntou "e se forem colunas em vez de linhas?" — e o desperdício real era esse

Eu estava brigando pela vertical. Medido: cada cartão ocupava **1247px de largura**
para caber no máximo **272px de texto** (mediana 161px). **80% da largura vazia**,
numa coluna só, enquanto a pessoa rolava para ver o resto.

Os cartões passam a fluir em **3 colunas** (2 em telas médias, 1 no celular):

| A 1366×768 | Antes | Depois |
|---|---|---|
| Colunas | 1 | **3** (410px) |
| Cartões inteiros na tela | 6 | **14 de 14** |
| Precisa rolar | sim | **não** |

Verificado também a 1280 (3 colunas de 382px, e o maior texto de 272px cabe), a 375
(1 coluna, sem rolagem horizontal) e com o **editor aberto** dentro de uma coluna
estreita: 12 campos, zero vazamentos.

**Colunas por cartão, não kanban por grupo.** Kanban seria uma coluna por etapa, e os
dados são desbalanceados demais: em produção são 5 vencidas, 2 hoje, **110 sem
próxima ação** e três grupos vazios. Uma coluna quilométrica ao lado de três vazias
fica pior que a pilha. Os grupos seguem empilhados — a divisão significa algo — e só
os cartões fluem.

## 2026-08-13 (a paleta legada sai, e ela escondia um defeito no tema escuro)

Quarta fatia do rework visual: converter as **402 classes de cor cruas**
(`bg-white`, `bg-stone-50`, `border-stone-200`…) para os tokens do tema. Elas
funcionavam por causa do `.theme-bridge`, que as remapeia em runtime — mas o bridge
só cobre o que alguém enumerou à mão, e é por ali que a inconsistência volta.

O mapeamento saiu **do próprio bridge**, para o resultado ser idêntico. E foi
verificado como tal: comparei a assinatura de cor computada de **132 elementos** do
Configurações antes e depois — **131 idênticos**, e a única diferença é notação
(`color(srgb 1 1 1 / 0.9)` virou `oklab(0.999994… / 0.9)`, o mesmo branco a 90%
escrito noutro espaço de cor).

**402 → 118**, e as 118 que ficaram são legítimas: 108 `text-white` (texto branco
sobre botão colorido, que o bridge também não toca), 5 `border-white` e 4 `bg-black`
de overlay.

### O defeito que a limpeza revelou

O `TodayView` tem um mapa de cor por grupo, com o comentário "semântica, separada do
dourado da marca" — é sistema, não dívida, e por isso **não** foi convertido. Mas ao
verificar descobri que `bg-red-50/60` (Vencidas) e `bg-slate-50/60` (Suspensas)
**não estão na lista do bridge** — que cobre amber, sky, blue, emerald, green e
companhia, mas não vermelho nem slate.

Testado injetando os elementos e trocando o tema: as duas classes rendem **exatamente
a mesma cor** nos temas claro e escuro. Compondo o alfa sobre o fundo do tema escuro
(luminância 15):

| No tema escuro | Antes | Depois |
|---|---|---|
| Vencidas | rgb(157,151,153) — luminância **152** | rgb(34,20,25) — **23** |
| Suspensas | rgb(153,156,159) — luminância **156** | rgb(20,25,32) — **24** |

Eram dois blocos cinza-claros num fundo quase preto. O conserto troca pastel fixo por
**tinta sobre a superfície do tema** (`bg-red-500/10`, `bg-slate-500/10`): sutil nos
dois temas, e a semântica preservada.

⚠️ Não tinha aparecido em nenhuma verificação porque no emulador **os grupos
"Vencidas" e "Suspensas" estavam vazios** — e "Vencidas" é o motivo de a tela existir.

## 2026-08-13 (17 tamanhos de texto viram 9, e a mesma escala em todas as telas)

Terceira fatia do rework visual. O ruído que restava era a zona entre 9 e 15px, onde
**sete** tamanhos faziam o mesmo trabalho — `text-[9px]`, `[10px]` (170 usos), `[11px]`
(108), `[12px]`, `[13px]` (78), `[14px]`, `[15px]`. Nada era exatamente igual a nada,
então nada lia como grupo.

A convergência foi em três passos, do mais barato ao mais arriscado:

1. **Tamanhos idênticos escritos de dois jeitos**: `text-[12px]` → `text-xs`,
   `text-[14px]` → `text-sm`. Mesmo pixel — mas com uma diferença que importava: o
   bloco de ampliação para monitores ≥1536px cobre `.text-xs`/`.text-sm` e **não**
   cobria as versões entre colchetes. O mesmo tamanho crescia numa tela e não na
   outra.
2. **A sobrancelha**, que existia em 10px (170) e 11px (108) para o mesmo papel:
   tudo para **11px**. As regras de 10px saíram do CSS junto — CSS morto de escala é
   convite para alguém reintroduzir a classe achando que há quatro degraus.
3. **Os últimos avulsos**: `[13px]` → `text-sm` (são campos de formulário, e 13px
   também ficava de fora da ampliação), `[15px]` → `text-sm`, `[17px]`/`[18px]` →
   `text-lg`.

**17 tamanhos → 9.** Ficaram `text-[11px]` (sobrancelha) · `xs` · `sm` · `base` · `lg`
· `xl` · `2xl` · `3xl`, mais dois usos de `text-[9px]` **mantidos de propósito**: o
selo de notificação e o rótulo do ícone da barra lateral, onde 11px não cabe.

Verificado nas oito telas, com a janela em 1280px: nenhuma quebrada, **nenhuma com
rolagem horizontal**, e a zona micro em **11 / 12 / 14** em todas. A tabela da Gestão
— que cabia em 1209px exatos e é o teste mais sensível a texto maior — continua em
**1209 = 1209**. A Caixa de Entrada saiu de 9 tamanhos na tela para 7.

## 2026-08-13 (13 raios viram 3, e duas suspeitas minhas caem)

Segunda fatia do rework visual — e a medição derrubou duas coisas que eu tinha
afirmado como prováveis.

**As telas públicas seguem o tema.** Eu tinha escrito que login, formulário público e
tracking "provavelmente não seguem tema nenhum" por ficarem fora do `.theme-bridge`.
Medido: 1–2 supostas superfícies claras no tema escuro, e ao investigar eram **falso
positivo do método** — os elementos têm `transition-all duration-200`, então
`getComputedStyle` logo após trocar o tema devolve a cor no MEIO da transição. Medindo
com transição desligada, estão corretos. Elas usam token, e token funciona fora do
bridge.

**O bridge cobre o `SettingsView`.** Com transições desligadas, **zero** superfícies
claras no tema escuro em 282 elementos: as 186 classes cruas estão todas sendo
remapeadas. As "duas linguagens" não são risco de tema — são dívida de manutenção (o
bridge só cobre o que alguém enumerou, então classe crua nova escapa em silêncio) e,
sobretudo, **geometria**.

Geometria era o que se via de fato. Raios renderizados, antes:

| Tela | Raios |
|---|---|
| Gestão de OS | 4px · 12px · pill |
| **Configurações** | 12px · **16px** · **24px** · **28px** · pill |

Cantos de 24 e 28px não existiam em nenhuma outra tela — o dobro dos 12px do resto. É
o que fazia Configurações parecer outro produto.

- **13 raios → 3** no app inteiro: `rounded-sm` (controles, 434), `rounded-xl`
  (painéis, 193), `rounded-full` (selos, 66). Zero valores avulsos.
- **7 sombras improvisadas → 0** (`shadow-[0_16px_36px_rgba(15,23,42,0.05)]` e
  parentes viraram `shadow-sm`).
- Configurações saiu de 5 raios para 2; Financeiro, Indicadores e Inbox passaram a
  usar o mesmo vocabulário.

Não inventei linguagem nova: **a Gestão de OS já era o padrão** (0 cor crua, 1 raio) e
o resto convergiu para ela.

⚠️ Continua aberto: os 402 usos de paleta legada (186 no Configurações, 47 no Users)
— hoje funcionam pelo bridge, mas são a porta por onde a inconsistência volta. E a
escala de TEXTO (17 tamanhos, sete entre 9 e 15px) só convergiu no Início.

## 2026-08-13 (borda passa a significar "isto se clica")

Primeira fatia do rework visual. Antes de escolher cor ou fonte, contei o que estava
na tela — e o problema não era estilo:

- **13 raios de borda diferentes** (411 `rounded-sm`, 112 `xl`, 60 `2xl`, 21 `lg`, mais
  oito avulsos como `rounded-[1.25rem]` e `rounded-[22px]`).
- **17 tamanhos de texto**, sendo **sete** entre 9px e 15px fazendo o mesmo trabalho.
- **402 classes de cor cruas** (`bg-white`, `border-stone-200`, `bg-stone-50`…) contra
  2.772 de token — remendadas em runtime por um `.theme-bridge` aplicado na raiz do
  app. `SettingsView` é praticamente outra linguagem visual, com sombras e caixas
  pastel próprias.
- No Início: **18 elementos com borda ou sombra, 9 deles dentro de outros**. Painel com
  borda → botão com borda → pílula com borda.

A paleta e as fontes estão bem (Source Serif 4 + Manrope, quatro temas coerentes). O
que faltava era **escala e significado** — quando tudo tem moldura, nada se destaca.

**A regra adotada: borda significa "isto se clica".** Cabeçalho, barra de recorte e
títulos de seção perderam a caixa; o que agrupa agora é espaço e tipografia. A pílula
com borda dentro do botão virou número em serifa dourada.

Resultado no Início, medido no navegador: **18 → 12 caixas, 9 → 0 aninhadas, e
nenhuma caixa com borda que não seja clicável.** A escala de texto da tela ficou em
11 / 12 / 14 / 18–20 / 28–32, sem a lama do 9–15px — a sobrancelha do `StatCard` era
10px enquanto as outras da mesma tela eram 11px.

Conferido nos quatro temas: o texto inverte junto com o fundo, porque a poda usou
token e não cor crua.

⚠️ Isto cobre **uma** tela e um componente. Os outros 12 raios, os 402 usos de paleta
legada e o `SettingsView` continuam como estão.

## 2026-08-13 (o Início tinha 19 números e 4 portas)

Pedido do dono: *"acho tudo muito poluído"*. Antes de mexer em cor ou espaçamento,
contei — em cada tela, quantos números aparecem e quantos abrem alguma coisa:

| Tela | Números | Abrem algo | Zeros |
|---|---|---|---|
| Início | **19** | **4** | 8 |
| Indicadores | 11 | 0 | 4 |
| Hoje (prévia) | 5 | 0 | 3 |
| Financeiro | 2 | 0 | 1 |
| Caixa de Entrada | 1 | 0 | 0 |
| Gestão de OS | 0 | — | 0 |

**De 38 números no sistema, 4 abrem alguma coisa.** Não é estilo: é densidade sem
consequência. Uma tela onde o número não responde ao clique ensina a pessoa a não
clicar, e a partir daí ela lê tudo como parede. O princípio já estava escrito na
Consulta 7 do gpt-5.6-sol — *"todo número da página inicial deveria abrir uma lista
sobre a qual alguém consegue agir"* — e tinha sido aplicado só na primeira fileira.

- **O "Painel por Região" saiu.** Sozinho, respondia por 12 dos 34 números mortos (3
  regiões × 4 contadores, nenhum clicável). O recorte territorial continua onde dá
  para agir sobre ele: os filtros do topo e a Gestão.
- **Cartão zerado não aparece.** Mesma regra que a faixa de próxima ação já usava:
  aviso que aparece sempre vira moldura; sumindo, o silêncio passa a significar "nada
  pendente" — e isso é informação. Quando todos os gargalos estão zerados, a fileira
  inteira dá lugar a uma linha ("Nenhum gargalo agora").
- Resultado no Início: **19 → 6 números, 8 → 0 zeros, e os 4 que abrem lista
  intactos.** Verificado no navegador, inclusive o estado vazio (forçado no emulador,
  já que nenhuma sede real zera tudo).

**Os últimos números mortos viraram porta.** O trio de entrega (aguardando aceite ·
obras em campo · entregas finalizadas) passou a abrir a Gestão filtrada, e com isso o
Início ficou em **7 números, 7 deles abrindo uma lista — zero mortos, zero zeros**.

Duas armadilhas evitadas, ambas com precedente no projeto:

- A guarda é `canOperate` (Admin/Gestor) e **não** `isExecutive`: o bloco aparece para
  o **Diretor**, que não acessa a Gestão (`canAccessOsBoard`). Sem isso o clique dele
  navegaria para uma tela que não renderiza — o mesmo defeito do botão "Abrir em
  Financeiro", removido em 12/08 por levar sempre ao vazio. Para o Diretor os cartões
  seguem como leitura.
- "Entregas finalizadas" leva `showClosed: true` junto. O filtro só esconde encerradas
  quando o status é "todos" (`OsBoardView:136`), então o clique já funcionaria — mas
  sem a flag, limpar o status na tabela faria a lista sumir na cara de quem acabou de
  chegar por ali.

Verificado clicando os três no navegador: **7 → 7 linhas** (Encerrada), **1 → 1**
(Em andamento), **1 → 1** (Aguardando aprovação da manutenção). Nenhuma tela vazia.

## 2026-08-13 (a Gestão mostra o que já aconteceu na OS)

A coluna **Marcos** entra na tabela de Gestão: uma barra de seis segmentos com a régua
que a coordenação usa na planilha — visita técnica, aprovação da solução, orçamento,
ações preliminares, início da execução, conclusão — mais o contador `n/6`. As datas
saem no title e no `aria-label` da linha, com `—` no que falta.

**Uma coluna, não seis.** A régua da planilha tem seis datas, mas a tabela já perdeu
essa briga uma vez (11 colunas → 9, medido em 1366/1280px). Medido de novo agora, no
navegador: a primeira versão custava **49px** e devolvia a rolagem horizontal — a
tabela cabia exata em 1209px. Apertar a faixa levou o custo a 16px, e a descoberta
seguinte foi que o gargalo **não era a faixa**: era o TEXTO do cabeçalho ("Linha do
tempo", 95px de largura). Com "Marcos", a coluna passou a custar **0px** — a tabela
absorveu na folga das outras.

- **Marco vazio é `null`, nunca "hoje".** `coerceDate` cai num fallback quando o valor
  falta, o que desenharia a linha do tempo cheia e mentiria. É o mesmo defeito do
  gráfico que lia `closureChecklist.closedAt` (vazio em 92 de 92) e mostrou zero por
  meses — zero parece um mês fraco, não um campo vazio.
- **Percurso esparso é normal, não erro.** 45% das linhas da planilha pulam etapa; das
  235 concluídas, 45% nunca registraram início de execução. A barra mostra buraco no
  meio sem tratar como pendência.
- **Os rótulos são os DELES**: "visita técnica", não "parecer técnico". Quem lê a tela
  precisa reconhecer a própria planilha nela.
- O serializer da API passou a converter as datas do mapa — sem isso chegariam como
  Timestamp do Firestore e a tela compararia objeto com data, a mesma armadilha já
  documentada ali para `nextAction.dueAt`.

## 2026-08-13 (a linha do tempo que o sistema jogava fora)

Primeiro passo do rework da agenda operacional, e ele começou por uma medição que
mudou o alvo: **quanto da agenda o Serv3 consegue preencher sozinho, sem pedir
digitação a ninguém?**

**Quase nada — e a razão é estrutural.** `stageEnteredAt` é **um** carimbo,
sobrescrito a cada transição: o sistema sabe há quanto tempo a OS está na etapa
ATUAL e **descarta a data de todas as anteriores**. O valor inteiro da planilha que a
coordenação mantém é ver as seis datas lado a lado. Não era falta de digitação; era
descarte.

O retrato antes da mudança, na produção: a linha do tempo derivável do histórico
cobria visita técnica em 97% das OS e conclusão em 36%, mas **as quatro etapas do
meio em 1-3%** — contra 226 aprovações de solução, 177 orçamentos e 141 ações
preliminares datadas na planilha. **60% das OS tinham exatamente 1 marco.** E o
planejado era pior: de 181 OS, **1 tinha data futura**; das 58 com atenção
operacional, **57 estavam vencidas** (atraso mediano de 24 dias, máximo 78), todas do
mesmo tipo — `revisar-mensagem`. Metade das OS abertas não tinha nenhuma próxima ação.

- **Cada transição passa a gravar um marco permanente**, na MESMA transação que valida
  a mudança de etapa — numa segunda escrita ele poderia falhar sozinho e deixar buraco
  justamente na OS que se moveu.
- **Mapa no documento, não subcoleção.** No máximo uma chave por etapa (12), longe do
  risco do `history[]` que quase estourou 1 MiB, e sai na mesma leitura da listagem —
  que é o que uma tela de carteira precisa, uma linha por OS.
- **A primeira entrada vence.** Encerrar e reabrir é comum aqui; sobrescrever faria a
  OS reaberta perder a própria história e o "início da execução" viraria o do
  retrabalho. O `closedAt` continua sendo limpo na reabertura, porque ele responde
  outra pergunta: "está fechada agora".
- **`marcos` é campo só-servidor por construção** — fica fora da allow-list do PATCH,
  e há teste provando que o cliente não forja a data.
- **Backfill (`npm run infra:marcos:backfill`, ensaio por padrão) não inventa data.**
  Recupera só o que o próprio Serv3 já sabe: triagem, transições registradas,
  `createdAt` e `closedAt`. Etapa sem rastro fica sem marco — coluna vazia é honesta, e
  preencher por aproximação produziria a carteira que parece completa e mente, que foi
  exatamente o defeito do gráfico que lia `closureChecklist.closedAt`.

**BACKFILL APLICADO EM PRODUÇÃO** (13/08): **438 marcos em 181 OS**, 100% da base com o
mapa, zero datas inválidas ou no futuro. Conferido por leitura independente do banco:
`97/97` das OS em Parecer Técnico têm o marco da própria etapa, `62/62` das encerradas,
`2/2` das preliminares — mas só **`3/10`** das que estão em Orçamento e `4/5` das em
andamento. Essas sete chegaram à etapa por um caminho que não deixou transição
registrada, e o script **deixou vazio em vez de inventar**.

O retrato que a coluna mostra hoje: **1 OS com 0/6, 109 com 1/6, 69 com 2/6, 2 com
3/6**. Nenhuma com 4, 5 ou 6 — contra 226 aprovações de solução datadas na planilha.
É pobre e é honesto; é essa distância que deve encolher a cada OS que se mover agora
que o fluxo aceita as etapas.

⚠️ Sem importar a planilha (decisão do dono), a linha do tempo só engorda com o que se
mover **daqui para frente**. Nas primeiras semanas a carteira do Serv3 será mais pobre
que a planilha, e as duas vão conviver.

## 2026-08-13 (o sistema recusava a etapa que a operação usa — e uma planilha provou)

**Em 07/08 eu aposentei três etapas de aprovação de uma vez.** A medição que usei
estava certa: zero diretores cadastrados, `directorEmails` preenchido em 1 de 270 OS,
com endereço de teste. A conclusão é que estava larga demais — aquilo provava que o
**mecanismo** (diretor cadastrado clicando "aprovar") não era usado. Não provava que
o **passo** não existisse.

**A planilha que a coordenação mantém em paralelo prova que existe.** 708 linhas, de
mai/2024 até hoje, com data por marco: 308 visitas técnicas, **226 aprovações de
solução**, 177 orçamentos, 141 ações preliminares, 144 inícios de execução, 235
conclusões. Hoje há **49 solicitações paradas em "aguardando aprovação de solução"**
e 20 em "aguardando aprovação do orçamento" — as duas etapas que o servidor recusava
com 409.

**O preço disso era mensurável.** De 248 OS que já entraram em "Aguardando Parecer
Técnico", só 34% saíram; das 85 saídas, **64 foram direto para Encerrada e apenas 4
para Orçamento**. 52% não tiveram nenhuma atividade humana durante a espera, com
mediana de 31 dias parada. A OS não ficava parada por desleixo: a casa seguinte tinha
sido removida do tabuleiro.

- **As duas etapas voltam a aceitar entrada.** Aprovação de **contrato** continua
  aposentada — é o único dos três marcos que a planilha não acompanha, então não há
  evidência de que o passo exista fora do sistema.
- **Entrar na etapa não afirma que alguém aprovou no sistema.** Afirma que a OS
  espera uma aprovação que acontece por e-mail. Quem aprova continua fora daqui, e o
  histórico registra apenas quem moveu e quando.
- **A esteira segue permissiva de propósito.** 45% das linhas da planilha pulam
  etapa e 45% das concluídas nunca registraram início de execução — exigir sequência
  completa modelaria um processo que a operação não executa.
- O botão "Liberar para orçamento" **continua indo para orçamento**: é o que o rótulo
  promete. Quem precisa registrar a espera por aprovação escolhe no seletor.

**Dois testes de regressão, e os dois reprovam o comportamento antigo** — verificado
reintroduzindo a aposentadoria: o unitário quebra em 2 asserções (incluindo a guarda
de drift front/back) e o E2E novo falha, porque a recusa era do **servidor** e o mapa
do front podia estar coerente consigo mesmo enquanto a gravação falhava.

## 2026-08-13 (o ferramental da exclusão entra no repo, e a bateria roda inteira)

Os quatro scripts que executaram a exclusão de 12/08 e o teste que protege a
cascata estavam **só no disco**, fora do versionamento. Um teste não commitado não
protege ninguém: o `ticketStorageCascade` cobre exatamente o defeito que vazou 761 MB
em anexos de `inbound/`, e até agora qualquer regressão passaria sem ninguém ouvir.
O critério de quem entrou na exclusão (`escopo-os-a-apagar.mjs`, com a lista
`PRESERVAR`) também vira registro auditável em vez de lembrança.

**Bateria de ponta a ponta, no emulador**: `tsc` limpo, **708 testes unitários**,
**124 verificações de integração** (11 arquivos) e **10 E2E**. Tudo verde.

**Um flaky que o CI não contaria.** O E2E "OS encerrada por engano pode ser
reaberta" falhou na primeira tentativa e passou no retry — e o `npm run test:e2e:ci`
saiu com **código 0**, então no Actions isso aparece como verde puro. Não é a corrida
do `updateTicket` sem `await`: esse caminho é aguardado (`InboxView.tsx:1061`). É
tempo — o teste estourou os 30s antes do `poll` ter chance, comidos pela primeira
compilação do InboxView pelo Vite. Repetido 3× com o servidor quente: **12/12**, com
o primeiro teste de cada rodada em ~17s e os seguintes em ~4s. A margem para o
timeout é estreita, e o CI é mais lento que a máquina local.

**O backup cobria menos do que a exclusão apaga — e agora os dois leem o mesmo
critério.** Quando a cascata foi corrigida para varrer o bucket pelo prefixo da OS, o
`backup-os.mjs` ficou para trás: continuava baixando só os paths de `attachments[]` e
`closureChecklist.documents[]`, a lista antiga. Ou seja, anexo chegado por e-mail era
apagado e **não** era salvo — o oposto do motivo de o backup existir. A trava que
exige backup antes do `--apply` seguia de pé, garantindo menos do que prometia.

A varredura virou `listTicketStorageFiles` (exportada de `api/tickets.js`), e a
exclusão passou a ser o laço de `delete` em cima dela. O backup **chama a mesma
função** em vez de reimplementar o prefixo — que é exatamente o motivo de
`escopo-os-a-apagar.mjs` existir: dois lados com cópias do critério divergem em
silêncio, e o erro só aparece na hora de restaurar. O destino do arquivo salvo agora
inclui a pasta de tipo (`anexos/<OS>/inbound/foto.jpeg`), senão nomes repetidos entre
pastas se sobrescreveriam e o backup teria menos arquivos do que diz ter.

## 2026-08-12 (as universidades saem da base — e um vazamento de 761 MB aparece)

Pedido: apagar as OS das universidades e do Benfica. **107 OS excluídas** (38% da
base), a base foi de 284 para 178 e nenhuma sede de universidade ou Benfica restou.

**O critério pedido incluía "tudo que tiver Thais escrito", e medir isso antes
mudou o escopo.** Das 80 OS com o nome dela, **78 já estavam em universidade ou
Benfica** — ela coordena a Faculdade, então o nome é sintoma do território, não
critério. As 2 restantes eram de OUTRAS sedes, onde ela aparece só por estar em
cópia na thread: uma delas, a OS-0192, é o laudo de uma **trinca em viga estrutural
do BS**. No sentido inverso, "Thais" cobria só 21 dos 25 do Benfica — usá-la como
atalho deixaria 4 OS legítimas de pé. O corte final foi por **território**, com
OS-0192 e OS-0301 preservadas por decisão explícita e gravadas numa lista
`PRESERVAR`, para que um ajuste futuro no filtro não as ressuscite no alvo.

**A auditoria não serve de backup, e isso precisa estar escrito.** `writeAuditLog`
trunca `history` nas últimas 8 entradas e, acima de 400 KB, descarta o snapshot
inteiro gravando `{__audit:'omitido'}` — some justamente nas OS movimentadas. E
nunca guarda binário. Antes de apagar, backup completo em `_os_backups/`: 107
pacotes JSON com doc, cinco subcoleções, thread, inbound e eventos, mais 268
anexos (346 MB). O apagador **se recusa a rodar** sem um backup do mesmo escopo que
cubra todas as OS-alvo.

**O achado que não estava no pedido.** Durante a exclusão, a trava de escopo
recusou um path da OS-0126 que apontava para a pasta da OS-0125 — e puxar esse fio
revelou que a cascata **só apagava do Storage os paths de `attachments[]` e
`closureChecklist.documents[]`**. Anexo que chega por e-mail vai para
`attachments/tickets/inbound/<id>/` e é referenciado pelo **histórico**, nunca por
esses arrays: nenhuma exclusão jamais o apagou. Passivo medido: **459 arquivos,
761 MB, de 66 OS que já não existiam**, com PII de e-mail de gente real dentro.
Não era deste lote — toda exclusão pelo botão de Admin vinha deixando esse rastro.

- **A cascata agora varre o bucket pelo prefixo da OS** em vez de confiar na lista
  do documento, e **descobre** as pastas por tipo em vez de fixá-las numa lista —
  uma pasta criada amanhã voltaria a vazar. A trava `isPathInTicketScope` continua
  como rede por arquivo. Coberto por teste, inclusive o caso do `inbound`.
- **Passivo limpo**: bucket de 1256 para 797 arquivos, zero órfãos.

## 2026-08-12 (a caçada: dez defeitos, e seis deles eram "verde que não faz nada")

Pedido do dono: *"vc consegue se unir ao Sol para caçar bugs, falhas possíveis,
botões que não fazem nada mas que deveriam fazer?"*. Duas frentes: o gpt-5.6-sol
lendo o código e eu medindo uso real na produção — botão morto se prova com dado,
não com leitura. Verifiquei no código tudo o que ele trouxe antes de repassar; um
dos achados dele não era defeito, e está registrado abaixo.

**O padrão que uniu quase tudo: nenhum desses defeitos gerava erro.** Job
bem-sucedido sem entregar nada, botão que descarta o resultado, gráfico lendo campo
vazio, número plausível medindo outra coisa. Foi o que permitiu que durassem semanas.

### A fila de e-mail: eu errei o diagnóstico primeiro

Culpei o `OUTBOX_URL` ausente e commitei com essa hipótese. **Estava errado**: a API
pública do GitHub mostra o workflow *Email Outbox* com **277 execuções, todas com
sucesso**. O agendamento e o segredo sempre estiveram certos.

O defeito real é pior. Quando o despacho falhava, `processEmailOutboxBatch` devolvia
`failed: N` **no corpo da resposta HTTP e não tocava no documento**: `attempts` ficava
em 0, `status` em `pending`, o item voltava idêntico à fila, e a rota respondia 200 —
então o Actions ficava verde. Retry, backoff e dead-letter existiam e eram testados,
mas **nunca engatavam**: tudo neles depende de campos que só a outra ponta escrevia.
`markEmailOutboxFailed` exige `leaseToken`, que só nasce depois da reivindicação;
falha antes disso não tinha quem registrasse.

Resultado: **85 avisos de OS nova parados desde 28/07** — 47 OS, 8 gestores —
crescendo na frente (66 na semana passada, 81 pela manhã, 85 à tarde). Nenhum gestor
soube de OS nova por e-mail em 15 dias.

Agora a tentativa fica gravada, com backoff e dead-letter alertado. **Isto não conserta
a causa; torna a causa visível** — que era exatamente o que faltava para 15 dias
passarem sem ninguém saber. O teste de integração reprova o comportamento antigo: com
a gravação desligada, 5 das 8 verificações falham.

### Volume de e-mail: um aviso por pessoa virava sete

*"Se tiver 30 em cópia serão 30 e-mails e não 1?"*. Para a conversa com o solicitante,
não: 30 em cópia = 1 e-mail. Para o **aviso ao gestor**, era um documento por (OS,
gestor) e a entrega lia `recipients[0]` — 4 e-mails idênticos sobre a mesma OS no pior
caso medido, e a região Benfica tem **7 gestores** no escopo. A chave por destinatário
existia para idempotência, não porque envios separados fossem desejáveis. Agora é um
item por OS com todos juntos; a chave continua determinística, por OS.

### As correções da tela

- **Quatro botões da Hoje descartavam o resultado** (`void onCorrigir(...)`). Como o
  `updateTicket` é otimista e reverte ao falhar, a sugestão sumia e **reaparecia** sem
  nenhuma mensagem — só o console sabia.
- **O checkbox "avisar quem abriu" era aceito e ignorado** em seis etapas internas. A
  regra de não notificar é deliberada; o defeito era oferecer a escolha e sobrepô-la em
  silêncio. Agora o checkbox só aparece quando o e-mail sai de fato.
- **A regra de quem avisa existia em dois lugares** (`CUSTOMER_FACING_STATUSES` na Inbox
  e `shouldNotifyRequesterForStatus` no serviço). Não se contradiziam ainda, mas listas
  irmãs não envelhecem juntas. Uma função só. A triagem não mudou — ela tem caminho
  próprio, e acrescentar um clique na ação mais frequente seria preço alto por
  consistência.
- **O remetente ganhou nome**: `Serv3 <remetente@christus.example>` em vez do endereço cru.
  O endereço não muda — é ele que precisa bater com o alias "Enviar como".

### A tela Hoje enxergava 4 de 116

As regras de atenção são de **tempo** ("parada há 7 dias"); o recálculo nascia de
**evento**. OS que fica parada não gera evento — a população que as regras existem para
pegar era a única que nunca era recalculada. Medido: as regras apontavam **116 OS** e
havia **4 gravadas**, todas de e-mail recebido nas 48 h anteriores.

Entrou varredura diária às 06h de Fortaleza, que **pagina até o fim** — sem o laço,
cobriria só as 50 primeiras por id. Duas guardas contra o modo de falha da casa: a
resposta é lida com `node` e não `jq` (com `jq` ausente o cursor sairia vazio, o laço
encerraria na página 1 e o job ficaria **verde** dizendo "0 OS"), e ler zero OS **falha**
o job.

### Dois números do painel mediam outra coisa

- **"Tempo médio por etapa" media a idade da OS.** Usava `daysBetween(ticket.time,
  hoje)` — desde a abertura. Uma OS aberta há 40 dias e movida para execução hoje
  aparecia com 40 dias de execução, e o campo certo (`stageEnteredAt`) já era carimbado
  pelo servidor desde 11/08. A diferença não é pequena: Orçamento **19 → 10 dias**,
  Execução **26 → 13**. O meio do fluxo era mostrado com quase o dobro.

  Trocar o campo não bastava: só 6 das 117 OS vivas tinham o carimbo, porque ele nasce
  quando a OS **se move** e a fila é feita de OS que não se movem. O backfill recuperou
  101 de 110, de três fontes: transição registrada, **triagem** (para as 89 paradas em
  Parecer Técnico que nunca saíram) e criação — esta só quando não houve transição
  nenhuma e a etapa é uma em que a OS pode nascer. Antes de aplicar, conferi que as
  datas de triagem são reais e não artefato: 107 são do mesmo gestor, espalhadas por 15
  dias, com intervalos de 1–2 min. Migração teria ator de sistema e carimbo único.
- **Cancelada contava como "em aberto"** no gráfico por sede: era `status === Encerrada
  ? fechadas : abertas`. O total somava certo e só a cor mentia.
- **Encerrada com parcela pendente ia para "Histórico"** (aba chamada "Quitadas"), sem
  olhar saldo. Zero OS afetadas hoje — o defeito esperava o primeiro caso real.

### O botão que levava sempre a uma tela vazia

A Inbox dizia que cotação, contrato, medição e pagamento "seguem no Financeiro" e
oferecia **"Abrir em Financeiro"**. Medido: 12 OS em "Aguardando Orçamento", 3 com
contexto financeiro, **zero visíveis** no Financeiro — a tela exige contexto financeiro
prévio *e* uma etapa que não inclui orçamento. E não há onde lançar cotação desde 07/08.

Caminho que existe e não chega a lugar nenhum é pior que caminho nenhum: os dois
cliques "funcionam", então a pessoa conclui que a OS sumiu, não que o botão está
errado. Decisão do dono: **o botão sai da tela**.

### O que descartei do que o Sol trouxe

- **O editor de cotações órfão** (11 componentes, `saveQuotes` sem chamador) ele
  classificou como defeito. Não é: o commit `f7493ce` removeu o fluxo financeiro da
  Inbox **de propósito**, com o motivo medido, e diz textualmente que os componentes
  ficam como única cópia caso o financeiro volte. Dívida assumida.
- **Etapas aposentadas na tela pública** — parecia repetição do bug de ontem, mas é
  reconstrução do histórico: OS antigas passaram por elas.
- **Visita de fornecedor não dispara pergunta à sede** — não verifiquei o mecanismo, mas
  medi o alcance: **0 compromissos** existem. A funcionalidade nunca foi usada.

### E uma limpeza que quase virou 22 incidentes

A coordenadora pediu a exclusão das OS da universidade (solicitantes abrindo
duplicadas) e **105 OS saíram do banco** — de 282 para 177. Depois disso, 22 dos 85
avisos enfileirados apontavam para OS que não existem mais. Com a correção acima, cada
um seria retentado seis vezes e viraria um alerta de "falha definitiva" para Admin e
Gestor. Agora OS ausente (404) encerra o item com `obsolete: true` e o motivo escrito:
some da fila, continua auditável, não acorda ninguém.

**708 unitários, 12 verificações de integração (novas), 11 E2E, build.**

## 2026-08-12 (a fila ganha linha do tempo — e um gráfico para de mentir)

Pedido do diretor, na formulação dele: *"na semana passada foram abertas 20 e
fechadas 21; tínhamos 200 e agora 199"*.

**O gráfico que já existia respondia metade disso, e respondia errado.** Ele lia a
data de fechamento de `closureChecklist.closedAt` — campo vazio em **92 de 92** OS
fechadas na produção, porque o checklist de encerramento tem **0 usos em 61
encerramentos**. A barra "Encerradas" mostrava **zero desde sempre** e ninguém
notou: zero parece um mês fraco, não um campo vazio.

Medi antes de desenhar. O histórico tem a data em **92 de 92** (`"Transição manual
via chat: … -> Encerrada"`), nenhuma sem, nenhuma impossível, mediana de **21 dias**
entre abrir e fechar.

- **`closedAt` carimbado pelo servidor** na transição, junto do `stageEnteredAt` e
  pela mesma razão: sair da fila é um evento, e evento que depende de a tela lembrar
  de mandar não acontece. **Reabrir limpa o campo** — desde ontem dá para tirar uma
  OS de "Encerrada", e sem isso ela ficaria viva na tela e morta no gráfico.
- **Backfill** das 92 a partir do histórico. Lê texto, o que as regras não fazem de
  propósito; aqui é aceitável porque é script de uma vez só sobre frases que o
  próprio sistema escreveu. Se não achar, **não inventa**: deixa sem data e reporta.
  Uma OS fechada sem data aparece como pendência, o que é honesto; data inventada
  vira linha bonita e mentirosa.

**O formato é acumulado**, por decisão do diretor depois de ver a primeira versão em
barras: duas faixas empilhadas — embaixo tudo que já foi resolvido, em cima o que
continua na fila. A altura total é tudo que já entrou, e a **faixa dourada é a
fila**: quando ela afina, a equipe está fechando mais do que entra. É a leitura de
tendência, que barra semanal não dá.

A identidade `abertas − saídas = pendências` vale em todo balde e está travada por
teste, porque é ela que dá sentido ao desenho — sem ela a distância entre as curvas
vira um número sem nome, e o gráfico continuaria bonito, que é o perigo. O movimento
da semana (*"20 e 21"*) não se perdeu: está na frase acima do gráfico e no tooltip.

Duas decisões que parecem detalhe e não são:

- **O estoque é calculado sobre a base inteira** e só depois recortado para a janela.
  Calcular sobre as OS da janela faria a linha começar em zero toda vez que alguém
  filtrasse "último mês" — e uma linha de pendências que começa em zero não mostra
  pendência, mostra o filtro. Tem teste.
- **O gráfico ignora o filtro de etapa.** Etapa é o estado de hoje; a OS que hoje
  está "Encerrada" estava "Em andamento" na semana passada. Filtrar série temporal
  por estado atual responde pergunta que ninguém fez.

Acima do gráfico ficou a frase que se lê em cinco segundos: *"No período: 29 abertas
e 33 encerradas — a fila foi de 20 para 16 (4 a menos)."*

**13 OS de teste saíram da conta.** Eram canceladas pelo Admin em 21/07 com "Motivo:
Teste!" e respondiam por **13 das 14 saídas** daquela semana — quem lesse o gráfico
veria uma semana produtiva que não houve. A marca (`excludedFromMetrics`) vive no
dado, aplicada por script sob revisão, porque reconhecê-las exige ler o texto do
cancelamento e regra de produto que lê texto escrito por gente é defeito esperando
data. Elas somem do **painel inteiro**, não só do gráfico: dois critérios na mesma
tela é como a tendência ficou meses mostrando zero — cada número parece plausível
sozinho. Continuam visíveis na Inbox e na Gestão, onde são registro do que houve.
Nada foi apagado; o script tem `--desfazer`.

**Verificado no emulador** com 8 semanas de histórico semeado: a conta da tela e uma
contagem independente feita direto no banco deram o mesmo número (29 abertas, 33
saídas, fila 20 → 16). O PDF gerencial passou a sair da **mesma** conta — duas contas
para a mesma pergunta acabariam discordando, e o PDF é o que sai da empresa.

**693 unitários (8 novos), 9 de integração, 11 E2E, build.**

## 2026-08-11/12 (o primeiro deploy voltou como captura de tela)

A reforma foi para produção e a produção respondeu. Quase tudo desta rodada é
conserto do que eu mesmo tinha acabado de subir — e o que não é conserto existe
para que o próximo relato não vire caça ao fantasma.

### Aviso de chuva — pedido da Thaís, para conferir os pontos de goteira

Chuva **observada**, não previsão. Duas fontes porque nenhuma sozinha resolve:
**METAR/SPECI do SBFZ** (NOAA, sem chave) responde *quando* — o SPECI sai no
instante em que a condição muda; **CEMADEN** (12 pluviômetros por bairro)
responde *onde e quanto*, mas leva 15–60 min. Vale a que chegar primeiro: chuva
aqui é de bairro, e exigir concordância perderia a pancada isolada — que é
justamente quando a goteira pinga.

Descartados com motivo medido: **INMET** não tem estação em Fortaleza (a operante
mais próxima é Guaramiranga, ~100 km — era isso que o HTTP 204 significava);
**FUNCEME** exige token e a documentação está fora do ar; **Open-Meteo** tem free
tier **não comercial**.

Três armadilhas dos dados, todas com teste: o painel do CEMADEN **congela** o
último valor quando a estação cai (um posto marcava 0,39 mm com carimbo de dois
dias antes — sem corte por idade, reportaria chuva para sempre); os carimbos são
UTC; e `-` no acumulado é **zero**, não "sem dado". O limiar é 0,4 mm (duas
básculas) aplicado como *leitura ≥ 0,4 **ou** acumulado da hora ≥ 0,4* — garoa de
0,2 mm acumula e dispara; báscula solta em hora seca, não.

Dois consertos depois do primeiro corte:

- **Queda de fonte apagava o que se sabia.** `desconhecido` era gravado por cima
  do último estado bom, e como as fontes caem (o METAR devolveu 502 naquele dia),
  a sequência virava `não-chovendo → desconhecido → chovendo` — e sair de
  `desconhecido` **não** conta como "começou". Ou seja: **a primeira chuva depois
  de qualquer queda passava em silêncio.** Agora leitura boa manda e
  `desconhecido` preserva; de quebra, queda no MEIO da chuva não produz um
  segundo "começou" quando a fonte volta.
- **Quem envia é o servidor**, em `?route=rain-alert`, como os outros três
  agendados. A primeira versão enviava do script do workflow — seriam dois
  lugares com credencial do Gmail e duas cópias da mesma regra discordando com o
  tempo. O script local virou **ensaio**: lê as fontes e mostra o e-mail que
  sairia, sem enviar nada.

### A recusa também vira registro

Chegou "às vezes ocorrem alguns erros quando atualizamos" e não havia como
responder: `writeAuditLog` só rodava no caminho de **sucesso**. Toda recusa do
PATCH morria na tela de quem tentou. Dá para medir 280 OS e provar que só 2 têm
status divergente do histórico — e não dá para dizer o que falhou para uma pessoa
numa terça-feira. Agora grava `tickets.update.rejected` com motivo, de → para e
os campos do patch (404 e 403 ficam fora de propósito). Não conserta o erro do
relato; torna o próximo diagnosticável.

### O último 500 fixo

`/api/email/health` sem credencial devolvia o texto **certo** ("Token de
autenticação ausente") com status **500** — quem olhava o código via falha do
servidor onde havia sessão vencida. Terceira encarnação do mesmo defeito; era o
último `sendJson(res, 500` do arquivo, agora são zero. Achado por sonda na
produção depois do deploy, não por teste.

### A tabela da Gestão voltou a caber na tela

Estrago meu: acrescentei duas colunas (Responsável e Ações) numa tabela que já
tinha nove e não conferi a largura — 11 colunas, rolagem horizontal, e "Ações"
cortada na borda, justamente a coluna que existe para poupar clique.
Macrosserviço + Serviço viraram **uma** coluna (são hierárquicos: "Móveis" →
"Reposição"); Prioridade foi para a linha do solicitante (118 "Trivial" em 278 OS
não pagam coluna inteira); e o `whitespace-nowrap` do status — também meu, da
véspera — punha o selo de bloqueio LADO A LADO com o badge da etapa, inflando a
coluna sozinho. 11 colunas viraram 9 sem perder informação. Medido: 1366px →
tabela 1310px; 1280px → 1209px. Ações ficou fixa à direita.

### "Não está atualizando o status" — eram três defeitos, todos meus

Dois relatos no mesmo dia (Thiers e o dono), uma captura de tela, e por trás
**três** causas diferentes — todas herdadas da retirada da aprovação da diretoria,
por não ter procurado quem mais apontava para as etapas aposentadas.

1. **O parecer técnico apontava para etapa aposentada.** Com diretor selecionado,
   o envio ia para `WAITING_SOLUTION_APPROVAL`, que saiu do fluxo e o servidor
   **recusa com 409**. Para essas OS, "Enviar para Aprovação" não movia nada — e
   os rótulos ainda anunciavam o destino morto. Texto que promete o que o servidor
   recusa é como se descobre um bug tarde demais.
2. **OS encerrada ficava congelada.** O seletor vinha `disabled={isClosed}` e o
   código LOGO ABAIXO montava as opções de reabertura. Duas partes do mesmo
   arquivo discordando, e a que travava ganhava. Encerrar por engano é comum;
   ficar preso no engano não pode ser o preço.
3. **"Cancelar" cancelava a troca inteira, em silêncio.** O diálogo se chama
   "Avisar o solicitante?" — ali, "Cancelar" se lê como *cancelar o e-mail*, e ele
   cancelava a **etapa**, sem toast nenhum. A pessoa clica, nada acontece, e
   conclui que o sistema não deixa alterar. Duas pessoas caíram nisso no mesmo
   dia. O botão passou a dizer o que faz — **"Não alterar a etapa"** — e desistir
   deixou de ser mudo: *A etapa continua em "X" — nada foi alterado.*

### O E2E que faltava — e o quarto defeito, achado ao escrevê-lo

Os três tinham em comum não ter teste: o spec de ciclo crítico encerra a OS pelo
**Financeiro**, e o seletor da Inbox — por onde a operação realmente mexe — nunca
foi exercitado. Entraram quatro testes, um por defeito mais o caminho normal.

Escrever o teste achou o quarto: o **campo de motivo** continuava preso em
`isClosed`. Na OS encerrada dava para escolher a nova etapa e não para digitar a
justificativa obrigatória — o cadeado tinha mudado de lugar, não saído. Sem o
E2E, isso iria para produção como "consertado". O seletor também ganhou nome
(`Nova etapa da OS`): sem ele era indistinguível dos filtros da lista, para
leitor de tela e para teste — o Playwright pegou o filtro em vez dele.

**Suíte: 685 unitários, 9 de integração, 11 E2E (58s), build.**

## 2026-08-10/11 (o que o uso ensinou: a Inbox assustava, e o rótulo virava álibi)

Duas rodadas guiadas por gente usando o sistema — a primeira por reclamação, a
segunda por uma revisão adversarial que pegou um buraco no que eu tinha acabado
de entregar.

### Os quatro achados de quem usa

Reportados pelo dono depois de usar. Os três primeiros eram bugs; medi todos.

- **Busca não achava pelo título do e-mail.** Ao criar a OS, o parser remove o
  `Re:` e o `[SEDE]`: no Gmail está `Re: [SUL 3]-Solicitação de bancos`, na OS
  ficou `Solicitação de bancos`. A busca comparava a frase inteira com
  `includes()`, então o texto colado nunca casava. Agora o termo vira palavras,
  todas precisam aparecer, sem acento — e a sede entra no que é vasculhado.
- **Respostas em inglês.** Duas fontes: o padrão `error instanceof Error ?
  error.message : '...'` repetido em **51 lugares** mostrava qualquer erro cru
  (`Failed to fetch`, `Firebase: Error (auth/…)`) no meio de uma tela em
  português; e a tela de Saúde de E-mail imprimia o log do backend literalmente —
  **44 ocorrências** desde 01/08 de `Firebase ID token has expired…`. Agora só
  chega à tela o que alguém escreveu para uma pessoa ler (`UserFacingError`), e o
  log técnico ganha explicação em português com o original embaixo.
- **E-mail com a sede fora do início era descartado.** `Re: SOLICITAÇÃO DE COMPRA
  [BS]` morreu com "assunto sem [SEDE] reconhecida". O parser passou a devolver
  candidatos (início, meio, fim) e quem tem o catálogo escolhe.
- **Relatório com filtro de status** (era pedido, não bug): entraram etapa,
  urgência e equipe, e o PDF passou a **imprimir o recorte inteiro** — relatório
  filtrado que não diz que está filtrado passa por retrato da empresa toda.

### A Inbox intimidava — e o log confirmou

Medida que decidiu: **trocar etapa é 85% de tudo que um Gestor faz** (340 de 402
ações desde 01/05). Para isso ele atravessava uma tela de 3.000 linhas.

Ver conversa, responder, trocar etapa e definir responsável passaram para a
própria tela de **Gestão**. Nada foi reimplementado: a conversa usa o mesmo
serviço de envio da Inbox, a etapa usa as mesmas permissões e a mesma escrita.
Segundo botão não pode virar segunda regra — e por isso a trava de classificação
saiu de dentro do `handleSend` para `motivoQueImpedeEtapa`, consultada pelos dois.

### Responsável — e a regra que impede o rótulo de virar teatro

180 das 195 OS vivas já tinham **equipe**, e isso não moveu nenhuma das 155
paradas há 39 dias: 154 delas TÊM equipe. Equipe responde pelo trabalho; pessoa
responde pelo prazo. Entrou `responsible`, com filtro (inclusive "sem
responsável") e coluna clicável.

O gpt-5.6-sol revisou e achou o buraco: **preencher os 154 em lote apagaria o
alerta sem mover nenhuma OS**. Entrou a regra espelho — *tem responsável e mesmo
assim não andou*. Assumir **reinicia o relógio** (`responsible.setAt`), senão a
cobrança cairia sobre quem acabou de fazer a coisa certa. Simulado contra
produção: 138 hoje → 0 ao atribuir → **138 de volta 8 dias depois, com nome**.

### Cada regra com o seu relógio

Também da revisão: *"backfill de um `lastInboundAt` genérico usado para tudo cria
precisão aparente com semântica errada"*.

- **Escrituração deixou de contar como movimento.** Entradas `system` e
  `field_change` são o que o sistema anota *sobre* a OS — e definir responsável
  escreve uma delas, que sozinha zeraria o relógio de "sem andamento". O rótulo
  não pode ser o próprio álibi. Medido: **124 das 195 (64%)** tiveram o relógio
  corrigido; a escrituração escondia **10 dias na mediana**, 74 no máximo.
- **`stageEnteredAt`**, carimbado pelo servidor na transição que ele validou.
  "Parada" e "parada nesta etapa" são perguntas diferentes: as 158 em Parecer
  Técnico têm 280 mensagens internas entre elas.

### O bloqueio invisível

**88 das 158** OS em Parecer Técnico não avançam por falta de classificação — e o
aviso só aparecia para quem tentasse avançar. Agora o bloqueio aparece na lista, e
o modal **classifica e avança na mesma escrita** (duas escritas deixariam a OS
classificada e parada se a segunda falhasse).

### O que o sistema é

Decisão do dono, e ela corrigiu o que eu tinha acabado de subir: *"o Serv3 não vai
ser responsável por cobrar, e sim por registrar"*.

Os rótulos viraram constatação — "Cobrar andamento" → **"Sem andamento"**, "Cobrar
retorno" → **"Retorno pendente"**. Rótulo que dá ordem promete uma autoridade que o
sistema não tem. E a regra morta `cobrar-retorno` (0 de 278 OS, sem nenhum gatilho
no código) voltou como **registro**: a pessoa marca que espera resposta, o sistema
guarda a data e devolve a OS em 3 dias úteis. Não manda e-mail, não verifica se o
pedido existiu.

### Backfill aplicado

`responsible.setAt` em **38 OS**. Descoberto no meio do caminho: o campo subiu e a
operação começou a usar no mesmo dia — 37 OS já tinham responsável, todas
atribuídas naquele dia, nenhuma com data. Sem o backfill, 23 seriam cobradas por
"sem andamento" no dia em que alguém as assumiu.

### Avisos

Aviso por tela foi **descartado** — as ações subiram sem aviso nenhum e 37 OS
ganharam responsável no mesmo dia; descoberta não era o problema, e banner vira
móvel que ninguém remove. No lugar: o subtítulo da Gestão, que dizia *"clique para
abrir"* quando o ponto passou a ser não precisar abrir, e o aviso `2026.08.2`
atualizado com o que existe de verdade.

**Suíte ao fim:** 680 unitários, 9 de integração, 7 E2E (verdes em 46s).

## 2026-08-01..07 (a reforma: de sistema de ETAPAS para sistema de ACOMPANHAMENTO)

A pergunta que o Serv3 responde deixou de ser *"em que fase está esta OS"* e
passou a ser *"o que precisa acontecer, e o que ficou sem resposta"*. A medida
que motivou tudo: **163 das 270 OS paradas na etapa 2**, e **234 das 270**
nascidas de e-mail — a esteira de etapas descrevia um processo que ninguém
seguia.

### A tela `Hoje` (`src/views/TodayView.tsx`)

Agrupa por AÇÃO, não por fase: Vencidas / Hoje / Aguardando a sede / Próximos 7
dias / Suspensas / **Sem próxima ação** — este último é o grupo que o sistema
antigo não conseguia mostrar, e é onde mora o esquecimento. Entrou atrás de
porta Admin; abre para o Gestor no passo seguinte.

Junto vieram **suspensão com prazo** (7 motivos, volta sozinha ao vencer) e
**compromisso de fornecedor** (data prometida, confirmação de comparecimento).
`sem-confirmacao` é derivado do relógio, nunca gravado.

- Bug de nascença, achado na revisão: o relógio da tela estava **congelado**
  (`useMemo(() => new Date(), [])`). Visita nenhuma virava "Aguardando a sede",
  suspensão nenhuma vencia, e depois da meia-noite o cabeçalho dizia ontem.

### A atenção operacional (`api/_lib/operationalAttention.js`)

O sistema **propõe** a próxima ação a partir do que já aconteceu — chegou
mensagem, alguém prometeu vir, a suspensão venceu — e diz **por que** propôs. A
pessoa corrige com um clique (`feito` / `adiado` / `não se aplica`), e a correção
vence a regra. Projeção, não estado: recalculada em transação, com
`ruleVersion` e `attentionStaleAt` para não mentir em silêncio quando falha.

- `LEGACY_ATTENTION_DAYS = 7` saiu de um dry-run contra produção: sem o corte,
  **78% das OS nasceriam atrasadas** e o primeiro dia seria uma pauta de 200
  itens — que ninguém lê. Com ele, ~20.

### A aprovação da diretoria saiu da esteira

Não havia **nenhum** Diretor cadastrado; `directorEmails` estava preenchido em 1
das 270 OS, com endereço de teste. A autorização real sempre aconteceu por
e-mail — agora é lida de lá (`api/_lib/authorization.js`): quando alguém de uma
lista que o gestor cadastra responde "autorizado" / "pode seguir", o sistema
registra na OS **com a frase exata**. Ele registra; quem decide continua sendo
a pessoa.

As três etapas viraram estados aposentados (servidor recusa entrada), as 2 OS
presas foram movidas por script com explicação no histórico, e os 4 testes E2E
saíram junto com a tela — teste verde para tela que não existe é pior que
teste nenhum.

### Nenhum e-mail se perde mais

23 mensagens sobre goteira e portão chegaram, não casaram com nenhuma OS e
sumiram **em silêncio**, com quem escreveu achando que tinha avisado. Agora vão
para uma fila na Inbox: vincular a uma OS, abrir uma nova, ou dispensar.

Outros dois buracos da mesma família: **261 devoluções (bounce) cegas** — o
Gmail manda a NDR em HTML e as regexes liam só texto puro — e os carimbos
`lastInboundAt` / `lastOutboundAt`, que agora alimentam a atenção.

### Água e lugar saem do texto

`waterIssue` e 26 tags de local (telhado, pátio, biblioteca…) reconhecidos no
próprio pedido, sem caixinha para marcar. É o que permite dizer "a terceira
goteira no mesmo telhado". Backfill aplicado em 13 OS.

### Código

- Inbox: **4.522 → 3.091 linhas**; cotação, contrato, medição e pagamento
  voltaram para as telas de Financeiro. A Inbox ficou com o que ela é no dia a
  dia: conversa e triagem.
- Uma fonte por conceito: `api/_lib/dates.js` (6 cópias de `toDateOrNull`),
  `src/constants/ticketLifecycle.ts`, destinatários.
- SendGrid removido — Gmail é o único provedor; havia dois caminhos e um deles
  não era exercitado.
- Aviso automático de chuva em Fortaleza (`RAIN_ALERT_TO`).
- Furo de território que eu mesmo abri em `?route=commitments` (GET/POST/PATCH
  sem `canUserAccessTicket`), fechado nos três verbos antes de qualquer deploy.

### Pendências desta reforma

Backfill da atenção (`?route=rebuild-attention`, dry-run primeiro) **depois** do
deploy; os e-mails dos autorizadores, que só o gestor tem; e avisar a sede antes
de subir — **60 e-mails represados desde 28/07 saem de uma vez**.

## 2026-07-31 (conversa encaminhada era descartada — conserto + reparo do passado)

Reportado a partir da **OS-0289** ("Tapumes salas de aula"): a OS nasceu com
quatro linhas de protocolo — *"Bom dia, Serv3 em cópia"* — e perdeu o pedido
original, as fotos e seis meses de decisões. Os anexos vieram; a conversa não.

### A causa: dois defeitos empilhados

1. O Gmail escreve **`Forwarded Conversation`** ao encaminhar uma *thread*
   inteira. O parser só reconhecia `forwarded message` / `mensagem encaminhada`.
2. O bloco vem **dentro da citação** (prefixo `>`), então nem o marcador era
   visível para a regex.

Falhando o reconhecimento, o texto caía no filtro de citação — que descarta toda
linha iniciada por `>`, ou seja, a conversa inteira.

**Não era caso isolado**: 119 de 801 e-mails de entrada (15%), afetando 44 OS.

### O conserto (`api/_lib/inboundBody.js`)

- `stripQuoteMarkers` desmarca a citação **antes** de procurar o encaminhamento;
  marcador passou a aceitar `Forwarded Conversation` e `Conversa encaminhada`.
- O **prefácio é limpo dentro do extrator**, não depois: o `Atenciosamente,` de
  quem encaminha derrubava junto toda a conversa encaminhada.
- `dropContactNoiseLines` saiu de dentro de `stripSignature`. O corpo encaminhado
  precisa do filtro de contato, mas **não** pode sofrer o corte na despedida —
  ali "Atenciosamente" é de um participante do meio da conversa.
- `sanitizeInboundLines` redige endereço em **todos** os caminhos. A lista de
  destinatários que o Gmail quebra em várias linhas não tem rótulo `Para:` e
  escapava; os cabeçalhos `De:`/`Date:` ficam, sem os endereços, porque a
  atribuição é o que dá sentido a uma conversa de decisão.
- `tidyInboundText` roda **por último** (o corte de assinatura depende de o
  marcador `[image: ...]` ainda existir): tira o asterisco do negrito achatado,
  o marcador de imagem inline e junta o cabeçalho de citação quebrado.

Suíte: **335 → 357 unitários**.

### O reparo do passado

O e-mail cru está guardado em `ticketInbound`, então deu para reprocessar sem
voltar ao Gmail. O endpoint `reprocess-inbound` **não** servia: `appendTicketHistory`
deduplica por id, então as entradas truncadas seriam puladas.

- `npm run infra:inbound:measure` — medição somente leitura.
- `npm run infra:inbound:repair` — **dry-run por padrão**, `--apply` para escrever,
  `--os=OS-XXXX` para limitar.

Reescrever histórico contraria a regra do sistema, e a justificativa é que o texto
gravado é **artefato de parsing**, não o que a pessoa escreveu — o original segue
intacto. Trava: só reescreve quando o **núcleo** do texto atual está contido no
novo, comparando os dois lados com a mesma normalização. O que não passa é listado
e não é tocado. Cada entrada leva `repairedAt`/`repairedBy`/`repairedFromLength`.

**Resultado em produção: 137 entradas reparadas em 52 OS, zero endereço vazado,
4 bloqueadas** (OS-0056, OS-0057, OS-0059, OS-0063) para revisão manual.

⚠️ Dois erros pegos pela verificação, não pelo planejamento: o primeiro `--apply`
gravou endereços em 60 entradas (o prefácio não era redigido), e o pareamento caía
no `-c1` para respostas cujo `mail-<messageId>` não existia — a trava rejeitou
todas, então nada foi corrompido. Rodar **uma OS antes do lote** foi o que expôs
os dois.

## 2026-07-29/30 (rework: desenho, nenhuma linha de código)

Nada aqui foi implementado. Este bloco existe para que a próxima pessoa que abrir
o repositório saiba **por que** a próxima leva de mudanças não é uma correção, e
para que as decisões não vivam só na cabeça de quem participou das conversas.
Desenho completo em `Serv3 — Rework Agenda Operacional` (vault).

### O diagnóstico

O sistema organiza as OS **por etapa** e responde bem *"em que etapa está a OS
X"*. Com ~210 OS abertas (~130 Colégio, ~80 Faculdade), a pergunta que a operação
faz de manhã é outra: *"o que precisa acontecer hoje, onde e por quem"*. Para
respondê-la hoje é preciso abrir ticket por ticket — ninguém faz isso, e a agenda
real vive em telefonema e memória.

É descompasso de **escopo, não de qualidade**. Abertura por e-mail sem treinar
ninguém, a conversa como histórico, token público, comandos transacionais, escopo
territorial no servidor, fila de e-mail e a suíte de testes — tudo isso
permanece. Muda a tela central, não o motor.

### A regra única

> Toda OS ativa tem uma **próxima ação com data**. Não ter é a exceção que
> aparece na tela.

É a única regra nova que a equipe precisa entender; o resto do desenho é
consequência dela. "Sem próxima ação" vira a métrica principal — e é também a
**mais fácil de maquiar** (basta marcar qualquer data), por isso anda sempre
junto do tempo parado de cada OS.

### Decisões de produto (tomadas pelo dono)

- **Larissa → Colégio · Thaís → Faculdade** definem a próxima ação das OS paradas.
- Escala por e-mail para Larissa, Thaís e Murilo quando a sede não responde.
- **Faltas de fornecedor são informativas, não punitivas** — servem para escolher
  fornecedor, não para cobrar gestor.
- **Não** troca fornecedor depois do contrato aprovado.
- **Sem IA no sistema**, por custo.
- Motivo obrigatório por transição segue **descartado** (geraria preenchimento de
  fachada) — decidido na 4ª auditoria e reconfirmado aqui.

### Achados das consultas adversariais que mudam requisito

- **"Apareceu" não é sucesso.** O fornecedor chega, olha o serviço, diz que
  faltou material e vai embora; alguém marca "apareceu" e o sistema fica verde
  sem nada instalado. Exige um segundo desfecho depois da chegada (concluiu ·
  parcial · não executou · faltou material/acesso · resolvido pela sede).
- **Não alterar estado por GET.** Filtros de segurança de e-mail corporativo
  abrem links automaticamente; um botão "não apareceu" que grava direto do e-mail
  registraria faltas que ninguém informou. O link abre página e confirma por POST.
- **Volume de e-mail é o risco nº 1**: 80 a 114/dia no desenho ingênuo. Cortes:
  alerta no horário só ao coordenador · e-mail individual só com falta
  **confirmada** · atrasos internos em digest (11h30/16h30) · **nenhum e-mail
  quando corre bem** · uma visita que atende 3 OS é **um** compromisso, não três.
- **Sem confirmação ≠ falta.** Misturar os dois corrompe o histórico do
  fornecedor, que é justamente o dado usado depois para decidir quem continua
  atendendo.

### Impactos previstos no código

- **Split Colégio/Faculdade já existe**: campo `group` do catálogo (`operacao` vs
  `universidade`) — verificado em `api/_lib/catalogDefaults.js`. Sem campo novo,
  sem migração.
- **Cobrança por WhatsApp**: `wa.me/<numero>?text=` com a mensagem redigida pelo
  sistema (OS, sede, o que era, quando era, que não veio). O campo *Contato* do
  cadastro de terceiros (`src/views/inbox/ThirdPartyModal.tsx`) **continua livre**
  — extrai-se os dígitos; quando não parseia (sem DDD, ramal grudado), o botão
  fica apagado com tooltip, nunca link quebrado. `[Registrar cobrança]` é o botão
  primário: o WhatsApp acontece fora do sistema, e o que alimenta o Serv3 é o
  registro.
- **Aviso de chuva para pontos de goteira** (pedido da Thaís): lista mantida por
  ela, **não presa à OS** — goteira é propriedade do telhado; presa à OS, o ponto
  some quando a OS fecha e o conserto volta. Fonte **INMET**
  (`apiprevmet3.inmet.gov.br/previsao/2304400`, dado aberto, sem chave, testado).
  **Open-Meteo descartado**: free tier é não-comercial, e o sistema roda na
  operação de uma empresa. Cabe no worker do GitHub Actions — não gasta função
  nova na Vercel (12/12 no Hobby).

### Revisões após a auditoria final do desenho

O desenho consolidado passou por uma auditoria adversarial antes de virar código.
Três achados mudam **schema** e por isso foram incorporados agora — os demais
viraram backlog registrado no vault.

**1. `attentionState` (`ativa` · `esperando` · `impedida`).** A regra única tirou
a priorização mas não tirou a fila: se toda OS precisa de próxima ação, as menos
importantes ganham data fabricada (*"revisar em 30 dias"*) e a decisão de
prioridade deixa de ser declarada **e auditável**. Três valores resolvem sem
eleição manual, sem carteira e sem limite de WIP. De quebra, `esperando` faz a
espera legítima (material, aprovação, prazo externo) parar de exigir data
inventada — que era a origem da maquiagem.

**2. Compromisso ↔ OS é muitos-para-muitos.** Contradição interna do desenho:
*"toda OS tem uma única próxima ação"* não convive com *"uma visita que atende 3
OS é um compromisso"* — e essa segunda é o corte que segura o volume de e-mail.
No schema, `commitment` liga a N OS; na interface, cada OS exibe **uma ação
primária** apenas para ordenar a agenda. **Precisa nascer assim**: 1:1 virando
N:N depois é migração de dados, não refactor.

**3. Cobrança em dois tempos.** Com `[Registrar cobrança]` como ação primária era
possível gravar a cobrança **antes** de cobrar — registra, abre o WhatsApp, é
interrompido, e o sistema contabiliza atuação que não houve, contaminando
justamente a métrica que existe para proteger quem cobrou. Agora **Cobrar** grava
`tentativa iniciada` (autor, hora, canal) e abre o WhatsApp; o desfecho fica
pendente no card (respondeu · não respondeu · nova data prometida). Um clique em
`wa.me` **não** conta como cobrança concluída — sem API não há prova de envio.

**Pressuposto ainda não validado, e que derruba o projeto se for falso**: que os
coordenadores das sedes respondem com regularidade. Sem isso, "sem confirmação"
não distingue fornecedor faltoso de coordenador ausente, e a cobrança volta a
depender de ligação de verificação — que é a economia inteira do rework. É o que
o piloto precisa medir.

### Pré-requisitos que não são código

1. **Uma semana de baseline no papel** antes de qualquer implementação: quantas
   ligações de cobrança por dia e em quantas o fornecedor não atende. Sem número
   de partida, em 30 dias teremos sensação de melhora, não prova.
   Junto dela, um **piloto pequeno** — uma gestora, duas ou três sedes — para
   medir a taxa de resposta das sedes antes de o desenho depender dela.
2. **Política de responsabilidade explícita**: falta de fornecedor não pode pesar
   contra quem cobrou no prazo. Sem isso dito em voz alta, a equipe evita criar
   compromissos para não gerar cobrança — e o sistema fica limpo e vazio.

## 2026-07-28 (4ª auditoria — 8 correções, todas com teste de regressão)

Review externo trouxe 9 achados + 1 decisão de produto. **Verifiquei os nove no
código antes de mexer: zero falso positivo.** Regra combinada para a rodada:
*cada correção entra com o teste que reproduz o problema original* — e, quando
possível, verifiquei que o teste **reprova** o comportamento antigo.

### 🔐 P1 — Partição do PATCH de tickets por papel (`178be93`)
Havia UMA allow-list de campos para todos os papéis; o único recorte era
territorial. Na prática o **Diretor** — que só deveria aprovar, pelos comandos
transacionais — gravava prioridade, equipe, anexos, checklist de encerramento e
progresso de execução de qualquer OS do seu território. Quem aprova reescrevia o
que aprova.

Matriz agora explícita em `_lib/ticketPatchScope.js`: Admin tudo · Gestor
operacionais · **Diretor só `viewingBy` e entradas novas de `history`** · Usuario
nada. Antes de cortar, verifiquei que `canTransitionStatus` já bloqueava o
Diretor no status e que a tela de Aprovações só envia `viewingBy` — o corte não
tira nada que ele use. Revertendo a matriz, **20 dos 65 casos falham**.

### 💰 P1 — Andamento na Inbox vira comando transacional (`309b348`)
Eram três chamadas soltas (`savePayment` → `saveMeasurement` → `updateTicket`,
esta sem `await` e o bloco sem `catch`): falhar no meio deixava pagamento sem
medição, ou tudo gravado com a OS parada — e sem erro visível.

**O comando já existia e estava completo** (`recordMeasurement`); a FinanceView
já o usava e o InboxView tinha um **fork artesanal** do mesmo fluxo. Este commit
deleta o fork. +17 casos de integração: tudo junto, nada pela metade, replay que
não duplica e concorrência sem lost update.

### 🖥️ P2 — A interface parou de mentir (`3a06383`)
Onze ações fechavam modal e cantavam sucesso sem esperar a gravação. **O `await`
sozinho não resolvia** — e foi o E2E que pegou: `updateTicket` não lança, ele
captura o erro, reverte o update otimista e devolve `false`. Os `try/catch` que
escrevi primeiro eram código morto. A correção real é checar o retorno.
Best-effort declarado (heartbeat de `viewingBy`) ficou intacto, conforme
critério acordado.

### 📎 P1 — Exclusão de anexo atômica e com evidência protegida (`2c85048`)
O objeto era apagado primeiro e a referência saía pela TELA, numa segunda
chamada — falhar no meio deixava referência apontando para arquivo inexistente.
Invertido: **referência primeiro, transacional; objeto depois**. Se o Storage
falhar agora, não se desfaz nada — sobra binário órfão (lixo coletável) em vez de
reviver o que o usuário mandou remover; a auditoria grava `storageDeleted`.
Evidência aprovada passa a ser recusada com 409 e motivo (lançamento pago,
medição aprovada, cotação decidida, contrato aprovado).
⚠️ Erro que os testes pegaram: eu varria a subcoleção `history`, que na verdade
se chama `historyEntries` — as entradas ficariam órfãs.

### 🔔 P2 — Notificações: página cheia e estado que expira (`35f49dc`)
O `limit` era aplicado na query e o filtro de audiência/território só depois:
escopo estreito recebia **página vazia** e parava de paginar. Agora o scan
continua até juntar `limit` itens visíveis (teto de 5 rodadas). Os docs de
`notificationStates` ganharam `ttlAt` nos três pontos de escrita — eram lixo
perpétuo por usuário (débito da rodada anterior, que pôs TTL só na notificação).

### ✉️ P2 — Reprocessamento inbound é administrativo (`f45eccb`)
Aceitava Admin, Gestor e Diretor para uma operação que reescreve sede, thread e
histórico de várias OS numa janela de até 60 dias. Agora só Admin, com auditoria
permanente (quem, janela, resultado) — o `logEmailEvent` que já existia tem TTL
de 90 dias. **De brinde**: o `catch` do handler devolvia 400 para qualquer erro,
então 403 e 401 chegavam como "requisição inválida".

### 🧾 Decisão — `Usuario` não vê financeiro (`7b1bd16`)
`Usuario` é solicitante/representante de unidade: OS, timeline e indicadores
operacionais, sem contrato, pagamento, fornecedor ou valor. **O gate era só de
cliente** — o `GET /api/procurement` entregava tudo para qualquer autenticado no
território. `canUserReadFinancials` vira o ponto único e consulta uma permissão
explícita `canViewFinancials` ANTES do papel: liberar alguém no futuro é ligar a
flag, não ampliar a lista de papéis em silêncio.

### 📮 P2 — Starvation da outbox (`ae52879`)
Pior que o relatado: `.limit(100)` **sem `orderBy`** faz o Firestore devolver por
documentId — sempre os MESMOS cem. Com eles em backoff, os elegíveis atrás nunca
rodavam. Scan paginado por documentId resolve sem campo novo nem índice, e
portanto sem a armadilha do `availableAt` (documento sem o campo some de query
por desigualdade **e de `orderBy`** — introduzi-lo antes do backfill sumiria com
e-mail em silêncio).

### 🗺️ Medição do territorial legado (`cce3ce0`)
`sede` é gravado do `site.code` (`"ALD"`) mas o matcher normaliza para `"ald"`, e
o Firestore compara por igualdade exata. Só afeta OS **sem** `siteId`/`regionId`.
Script de **leitura pura** (`npm run infra:territory:measure`) classifica em cinco
baldes e sugere os ids que o backfill gravaria — medir antes de decidir se o
backfill se justifica.

### ❌ Descartado por decisão de produto
**Motivo obrigatório por transição**: exigir motivo geraria preenchimento de
fachada ("teste", ".") em quem já tem dificuldade com o básico — fricção sem
trilha real. O que existe continua: cancelamento pede motivo na tela e o
histórico automático registra autor e transição. **Não reabrir em auditorias.**

### 🧪 Cobertura
A suíte saiu de **230/53/9** para **323 unitários / 106 integração / 11 E2E**. As
quatro categorias que a auditoria apontou como ausentes passam a existir: falha
intermediária, autorização negativa por campo, fila saturada e consistência
Storage×Firestore.

## 2026-07-28 (fatiamento dos god-files + QA)

Quebra dos arquivos-elefante em módulos testáveis, uma mordida por vez, com a
suíte inteira entre elas. O critério de corte é sempre o mesmo: **sair primeiro o
que é puro** — vira teste sem emulador e sem React, e é justamente onde os bugs
de cálculo/parsing se escondiam sem cobertura.

### ✂️ `api/mail.js` — 3.032 → 2.786 linhas
- `_lib/emailThreading.js` (commit `9f48935`): assunto, threading e identidade de
  mensagem. Sustenta duas garantias — a resposta cair na mesma conversa
  (Message-Id/In-Reply-To/References) e o prefixo `OS-XXXX - SEDE` não duplicar a
  cada resposta. **+14 testes**.
- `_lib/inboundBody.js` (commit `93f504f`): limpeza do e-mail recebido — assinatura,
  histórico citado e cabeçalhos de encaminhamento. **+22 testes** nos casos que
  quebram de verdade: resposta curta que some junto com a citação, citação vazando
  para dentro da OS, chamado encaminhado perdendo o corpo. Dois testes fixam o guard
  `match.index > 0`: se o marcador abre a mensagem, **não** se corta — melhor
  devolver sujo que devolver vazio.

### ✂️ `src/views/FinanceView.tsx` — 2.641 → 2.258 linhas
- `src/utils/finance.ts` (commit `d45ba09`): o núcleo onde mora o dinheiro da obra —
  baseline, progresso, bruto acumulado, somas de lançamento, montagem dos lançamentos
  a partir das medições e apuração de garantia. Era código puro preso numa view de
  2 mil linhas, **sem um único teste**, apesar de já ter causado bug em produção.
  **+25 testes**, começando pela regressão do **drift de 99,99%** (a obra 100% paga
  travava em 99,99% porque reconstruir de `baseline × percent` com o percent a 2
  casas compunha o erro). O teste fixa as duas pontas: a soma real vence, e o
  `Math.max` continua sendo a rede para medição legada sem `grossValue`.
- `src/utils/financeClosure.ts` (commit `6a2ed66`): encerramento da OS — estado do
  checklist, as regras que **bloqueiam o lançamento final** e o relatório HTML.
  Extraído por script (não à mão) para eliminar erro de transcrição nas ~160 linhas
  do gerador de HTML. **+13 testes**: os bloqueios acumulam todos os pendentes de
  uma vez, OS encerrada continua avaliando o checklist, e o relatório **escapa** dado
  vindo do usuário (assunto com `<script>` sai como texto).
  ⚠️ Um teste documenta, sem endossar, que em `IN_PROGRESS` **nada bloqueia** o
  lançamento final mesmo com o checklist vazio — é o **P2 do backlog**, agora travado
  por teste para que mudá-lo seja decisão consciente e não regressão silenciosa.

### 🧪 QA — dois falsos-vermelhos eliminados (commit `d4f8137`)
- **Flaky do login**: o assert do primeiro render pós-login usava o timeout global de
  5s e pagava o cold start (bundle + Auth do emulador). O spec de escopo de acesso,
  por rodar primeiro, era o que quebrava. Agora 20s só nesse assert — E2E 9/9 sem flaky.
- **Lint quebrado por artefato do E2E**: `playwright-report/` e `test-results/` não
  estavam no `ignores` do ESLint, então rodar o E2E antes do lint jogava bundles
  minificados no lint (5.277 problemas). Já estavam no `.gitignore`; faltava alinhar
  o ESLint. **Isso quebraria o CI**, onde a ordem é sempre essa.

Suíte ao fim: **208 unitários, 53 integração, 9 E2E**, tsc, ESLint e build.

**Em aberto**: o E2E de concorrência (duas decisões simultâneas na mesma rodada)
oscilou uma vez — a garantia central nunca falhou (exatamente uma decisão vence, e o
contrato reflete a cotação vencedora), mas a **perdedora** nem sempre devolveu 409.
Não reproduziu isolado (6× o teste, 3× o arquivo inteiro); só apareceu com a suíte
completa, sob mais carga do emulador. O assert agora reporta os statuses recebidos,
para que a próxima ocorrência diga qual foi. Nada foi afrouxado.

## 2026-07-23 (2ª auditoria — segurança + integridade)

Segunda passada adversarial: **5 auditores em paralelo** (segurança/authz, pipeline
de e-mail, núcleo de tickets, estado do frontend, telas de negócio) + **Fable como
auditor de regressões** de cada lote antes do commit (pegou 6 regressões reais e
corrigiu). Foco em fragilidades exploráveis e bugs de dados.

### 🔒 Backend — segurança externa e integridade (commit `4885942`)
- **Relay de phishing público fechado**: o e-mail de "Nova OS" (fluxo público, sem
  auth) não confia mais em html/assunto/CC/destinatário do cliente — a caixa
  corporativa assina DKIM, então isso era relay de phishing. Renderiza do doc do
  servidor e envia só ao solicitante (corpo/anexos/variáveis reconstruídos do lado
  do servidor, mantendo o e-mail correto).
- **SSRF/exfiltração de anexos**: `resolveOutboundAttachments` movido para DEPOIS do
  authz e restrito ao Storage da própria OS; removido o fallback `fetch(url)`
  arbitrária (era SSRF disparável até sem autenticação).
- **Injeção de header (Bcc oculto)**: Subject e Content-Type de anexo passam por
  `sanitizeHeaderValue` antes do raw MIME.
- **Mensagem-veneno (P0)**: corpo >1 MiB (thread reencaminhada N vezes) travava TODO
  o inbound em loop de reentrega. `truncateInboundBody` (Gmail + SendGrid) + try/catch
  por-mensagem (uma msg ruim não aborta o lote); sync não marca 'seen' em falha
  transitória (retenta no próximo ciclo).
- **Forja na duplicação**: a duplicação de OS copiava campos do payload do cliente —
  um gestor forjava sede/região/solicitante. Agora copia da OS de ORIGEM (servidor).
- **create() anti-sobrescrita**: criação de OS usa `create()` (não `set()`) — id de
  sequência regredida não sobrescreve mais uma OS real em silêncio.
- **Delete-cascade seguro**: só apaga paths de Storage da própria OS (path plantado
  em attachments/closureChecklist não destrói arquivo alheio).
- **Tracking público**: aprovar/reprovar só transita de "Aguardando aprovação da
  manutenção" (reprovar de "Aguardando pagamento" não devolve mais pra execução);
  aprovar tardio em "Aguardando pagamento" preservado.
- **XSS via anexo**: `sanitizeClientHistoryEntry` escova `attachments[].url`
  (bloqueia `javascript:`/`data:`).

### 🖥️ Frontend — moeda, vazamento público e perda de dados (commits `5fd7ed8`, `6aa7138`)
- **parseCurrency 100×**: `"1234.56"` (colado de planilha) virava R$ 123.456,00. O
  ponto agora só some quando é separador de milhar. +7 testes. (bug confirmado por 2
  auditores independentes.)
- **Vazamento na página PÚBLICA de tracking**: (a) só entradas system/field_change
  viram marco de status — mensagem do solicitante não cria mais marco falso nem some
  da timeline; (b) system/tech só aparecem com `visibility==='public'` explícito
  (opt-in) — histórico legado não vaza mais fornecedor/valor.
- **Composer não perde mais mensagem**: `updateTicket` retorna Promise<boolean>; o
  composer aguarda o PATCH antes de disparar e-mail e limpar o texto (falha de rede
  não perde a mensagem nem notifica solicitante/diretoria de algo não gravado).
- **Aditivo 2×**: aprovação de aditivo somava o valor duas vezes no contrato (corrida
  com o poll). `realizedValue` agora é derivado do conjunto de cotações aprovadas
  (idempotente). Follow-up: aprovação transacional server-side (Achado A do Fable).

### 🧭 Backlog remanescente (das 5 auditorias, ainda não corrigido)
P1: colisão de ids de cotação (nova rodada/aditivo sobrescreve docs da anterior no
Firestore). P2: obra 100% paga trava em 99,99% (drift de arredondamento); último
lançamento quitável em IN_PROGRESS sem validação; escopo territorial nas
storage.rules; audit log + history[] rumo ao teto de 1 MiB; aprovações sem guarda de
status (diretor age em OS já resolvida por corrida). P3: dismiss global de
notificação por qualquer usuário; GET de tracking sem rate-limit; iframe de preview
de template sem sandbox; deslocamentos de data UTC×Fortaleza em inputs.

## 2026-07-23 (P1 — testes)

### 🧹 ESLint (foco em bugs) + statusFlow travado + mais fatia do `mail.js`
Três melhorias estruturais:
- **ESLint** (o projeto não tinha): flat config enxuto, **foco em bug real** (variável/undefined, chaves duplicadas, código inalcançável, optional-chaining inseguro) com estilo relaxado — o `tsc` segue como gate de tipos, este é o de lógica. Rodou → 1 bug real corrigido (`no-unsafe-optional-chaining` no `ApprovalsView`, um `(Array.isArray(x?.a)?x?.a:[]).filter` que virou `(x?.a ?? []).filter`), 0 erros. `npm run lint:eslint` + passo no CI (falha só em erro).
- **Backlog de warnings zerado**: os ~69 warnings iniciais (quase tudo import/variável não-usada) foram limpos → **0 warnings**. Plugin `eslint-plugin-unused-imports` remove imports mortos no `--fix`; o restante saiu à mão (imports órfãos, destructures do editor de cotações que migraram pro `QuoteItemsSection`/contexto, funções internas mortas no `useQuoteEditor`, regex com escape inútil, `catch{}` já tratados). tsc + 61 testes + build seguem verdes.
- **statusFlow — fonte única na prática**: o enum de status vive em 2 lugares (front `as const` para o tipo-união, back JS puro; deploys separados impedem um arquivo único sem acoplar builds). Novo teste **trava os dois em sincronia** — mudar um status de um lado só = CI vermelho antes do merge.
- **`mail.js` −103 linhas**: parsing de assunto (`parseNewTicketSubject`/`parseTicketId`/`stripReplyForwardPrefixes`/`isLikelyThreadReply`) extraído para `api/_lib/inboundSubject.js` (puro + testado), mesmo padrão do matcher. God-file de 2.660 → 2.557 linhas.

### 🧩 Matcher de sede extraído para módulo puro e testado (`_lib/siteMatch.js`)
A lógica que casa o `[SEDE]` do assunto com o catálogo — origem de vários bugs de inbound (CESIU, PRÉ SUL, DT1, PQL 2/3…) — saiu do god-file `mail.js` (2.6k linhas) para `api/_lib/siteMatch.js`, pura e isolada: `matchSiteCode(siteCode, sites)`, `tightKey`, `SITE_ALIASES`. `resolveSiteContext` no `mail.js` agora só carrega o catálogo (cache) e delega. +19 testes cobrindo exato/apertado/apelido/substring/ruído. Comportamento idêntico (suíte confirma) — passo mecânico, mesmo padrão que dá pra repetir para fatiar o resto do `mail.js`.
- **Apelido por-sede no catálogo** (`site.aliases[]`): o matcher passa a casar por apelidos gravados no próprio doc da sede, com precedência sobre o mapa hardcoded — ou seja, **apelido novo sem precisar de deploy** (a dor recorrente: CESIU, PRÉ SUL, JV, PQL 2/3 exigiram deploy). Aditivo e seguro (nenhuma sede tem o campo hoje).
- **UI em Configurações → Regiões e Sedes**: cada sede ganhou um campo **"Apelidos no assunto do e-mail"** (texto separado por vírgula), os apelidos aparecem como chips na lista, e o "Editar" carrega os existentes. O admin adiciona um apelido pela tela; o inbound casa em até ~60s (TTL do cache do catálogo). Fecha o ciclo: **nunca mais precisar de código/deploy para um apelido novo.** (`api/catalog.js` persiste `aliases[]`; `SettingsView.tsx` + `CatalogSite`.)

### 🚫 Fim do erro engolido em silêncio — 8 `catch {}` agora deixam rastro
O padrão-raiz de quase todos os bugs da maratona: falha de operação engolida sem log. Varredura dos 17 `catch {}` do backend — **8 que engoliam falha real** (gravação de auditoria, log de evento de e-mail, notificação ao gestor, download/upload de anexo, exclusão no Storage, limpeza de lock) agora fazem `console.error` com contexto (vai pros logs da Vercel), mantendo o comportamento não-bloqueante. Os outros 9 são fallbacks legítimos (re-throw de `HttpError`, parse seguro de JSON/URL/MIME que retorna valor padrão) — deixados de propósito. Destaque: `auditLogs.js` (a própria auditoria falhava muda — apontado pelo Fable).

### 🤖 CI: `npm test` + typecheck + build a cada push (GitHub Actions)
Novo workflow `.github/workflows/tests.yml`: em push/PR na `main`, roda `npm ci` → `tsc --noEmit` → `vitest run` → `vite build` no Node 20. A regressão trava **antes do merge**, não em produção.

### 🧪 Suíte de testes unitários (vitest) dos módulos puros
Primeiro conjunto de testes unitários do repo — trava como regressão permanente (no CI, não em produção) a lógica que gerou os bugs desta maratona. **40 testes, 4 arquivos**, ambiente node, sem emulador. `npm test` (`vitest run`) + `npm run test:watch`.
- **Parsing do inbound** (`api/mail.js`): `parseNewTicketSubject` (incl. prefixos `Re:/Fwd:` e `Título:/Assunto:`), `parseTicketId`, `isLikelyThreadReply`, e o mapa `SITE_ALIASES` (CESIU→ALD, PRÉ SUL→PSUL, JV→PJF, PQL 2/3→PQL3…).
- **Fluxo de status** (`api/_lib/statusFlow.js`): `isValidStatus`, `canTransitionStatus` (Admin/Gestor livres, Diretor restrito ao fluxo dele).
- **Histórico/allow-list** (`api/tickets.js`): `sanitizeClientHistoryEntry` (força sender, coage type, preserva visibility ausente), `actorHistoryLabel`, `ALLOWED_TICKET_PATCH_FIELDS` (barra requesterEmail/subject/id…), `mergeTicketHistory` (dedup por id).
- **Utils** (`api/_lib/text.js`, `email.js`): `normalizeKey`, `slugFilename`, `firstEmail`, `parseEmailList`, `isValidEmail`.
- As funções puras testadas ganharam `export` (mudança sem efeito de runtime; o Vercel usa só o `export default`).

## 2026-07-10 (P0 — robustez)

### ⏱️ Editar horário de mensagem volta a persistir (#3)
Editar o horário de uma mensagem do histórico não gravava: o front reenviava o array inteiro e o merge dedup-por-id do servidor ignorava a alteração. Agora o front manda um campo dedicado `historyTimeEdit: {id, time}` (o array segue só para o update otimista local) e o servidor aplica **só o `time` daquela entrada** na transação — texto/sender/type/visibility imutáveis, e as demais entradas **não** são reescritas (sem o clobber de last-writer-wins que ocorreria ao reconciliar todos os horários da visão do cliente). `patchTicketInApi`/`updateTicket` ganham o extra; `handleUpdateHistoryItemTime` usa o novo caminho.

### 🧬 Duplicação server-side (fecha a forja de histórico no POST)
Fecha o último buraco que o Fable apontou: o POST autenticado aceitava `history` do cliente, então dava pra criar uma OS nova com histórico "oficial" inteiramente forjado. Agora:
- **Duplicação** manda só `duplicateFromTicketId`; o servidor lê a OS de origem (com **checagem de acesso territorial**, igual ao GET), copia a conversa **real** e adiciona a entrada de sistema. A duplicata começa **limpa**: reseta `status`, `closureChecklist`, `executionProgress`, `guarantee`, `preliminaryActions`, `viewingBy`.
- **Criação avulsa autenticada** (o "Nova OS" do painel, que usa o mesmo `PublicFormView`) agora passa pelo **rebuild completo** de `preparePublicTicketCreate` — antes ia por `normalizeTicketForStorage` cru (sem allow-list). Isso corrigiu de quebra uma **regressão de perda de dados** que o Fable pegou (o ramo inicial descartava a descrição do solicitante → página de acompanhamento vazia).
- `trackingToken` do cliente nunca é persistido; `duplicateFromTicketId` não vira campo do doc.
- Residual registrado (baixa, pré-existente): na duplicação os metadados (assunto/sede/solicitante) ainda vêm do payload do cliente — fechar isso exige copiar tudo da origem server-side.

### 🛡️ Blindagem do POST /api/tickets + sanitização de histórico (achados do Fable)
Auditoria adversarial (Fable, 3 rodadas) do fluxo de criação/edição de OS:
- **POST autenticado sem gate de papel** → qualquer 'Usuario' logado criava OS pelo caminho autenticado (sem rebuild, sem validação). Agora só **Admin/Gestor/Diretor** usam o caminho autenticado; papel não-gestor (ou sessão persistida no navegador que cai no formulário público) segue pelo caminho **público** (rebuild server-side + rate limit), não 403.
- **`trackingToken` aceito do cliente** no POST → dava pra criar uma OS com o token de **outra** (GET/PATCH público usam `limit(1)` → link do solicitante ficava não determinístico = sequestro). Agora é **sempre gerado no servidor**.
- **Histórico forjável no PATCH** → um Gestor/Diretor podia forjar entrada `type:'system'`, `sender:'Diretoria'`, `visibility:'public'` aparecendo na página pública como comunicação oficial. `sanitizeClientHistoryEntry`: nas entradas **novas**, coage `type` inválido e **força o `sender`** ao ator autenticado, no mesmo formato do front (`Nome (Papel)`) — mensagens legítimas não mudam, forja é bloqueada. **Não** toca em `visibility` ausente (senão esconderia marcos públicos que a página exibe por marcador de texto). `directorActorName` no ApprovalsView alinhado ao mesmo formato (sem flicker).
- **Residuais registrados** (baixa severidade, staff confiável): `time` de entrada nova é backdatável; `type:'customer'` renderiza como balão do solicitante (mitigado pelo sender real); e o POST autenticado ainda aceita histórico do cliente (necessário para a duplicação copiar a conversa real) — fechar de vez exige duplicação server-side. **#3 (editar horário de mensagem) fica pendente**: o front reenvia o array inteiro, então o certo é mandar só `{id, time}`.

### 🔒 Allow-list de campos no PATCH de tickets (+ para de reescrever a data de abertura)
- O `PATCH /api/tickets` usava **deny-list** (bloqueava só id/trackingToken/createdAt e territoriais). Campos sensíveis — `requesterEmail`, `requester`, `subject` — passavam: qualquer Gestor/Diretor com acesso à OS podia sobrescrevê-los. Trocado por **allow-list** (`ALLOWED_TICKET_PATCH_FIELDS`) montada a partir da enumeração exaustiva das 29 chamadas `updateTicket()` do front (23 campos legítimos + 4 territoriais restritos a Admin). Tudo fora da lista é descartado.
- **Bug de dados HIGH corrigido junto** (achado na auditoria com o Fable): o `normalizeTicketForStorage` injeta `time: agora` quando o campo não vem, e como `time` é editável, **todo PATCH parcial reescrevia a data de abertura da OS** — inclusive o heartbeat de `viewingBy` (45s). Medido em produção: **153 de 218 OS (70%) com a data de abertura corrompida** (desvios de +50 dias). O filtro agora só passa campo que o cliente **realmente enviou** (`hasOwnProperty(rawUpdates, field)`), estancando a corrupção. `createdAt` ficou intacto (fonte para eventual backfill).
- **Byte NUL cru** em `InboxView.tsx` (sentinela `att.url || '<NUL>'`) trocado por `''` — runtime idêntico, mas o arquivo volta a ser tratado como texto pelo tooling (grep/rg paravam em modo binário).
- Auditoria adversarial (Fable) confirmou: nenhum dos 23 campos legítimos foi esquecido, sensíveis barrados, filtro e gate de Admin corretos.

## 2026-07-10

### 📥 Mais apelidos de sede (revisão dos inbounds sem OS)
Revisão dos 620 inbounds registrados (125 sem OS): o ruído (NotaQuest/GitHub/alertas) segue descartado certo, mas 3 sedes reais ainda escapavam. Adicionados ao `SITE_ALIASES`: **`JV` → PJF**, **`PRÉ-JOVITA` → PJF**, **`PQL 2/3` → PQL3** (área compartilhada, decisão do time). Ainda pendente: pedidos reais que chegam **sem `[SEDE]`** no assunto (ex.: "Reforma do parquinho") — não há como rotear sem a marcação.

### 🔤 Parser aceita "Título:/Assunto:" antes do [SEDE]
Assuntos como "Título: [BS] …" (o `[SEDE]` não no início) não casavam, porque o parser exigia o colchete no começo. Agora o `parseNewTicketSubject` remove um rótulo `Título:/Titulo:/Assunto:/Subject:` além do `Re:/Fwd:`, em qualquer ordem, até estabilizar. Casos normais e sem colchete não são afetados (testado 9/9).

## 2026-07-09

### 📨 Chat sempre notifica; e-mail de status vira modal de confirmação
- **Sintoma**: escrever uma mensagem no modo público (aos interessados) não disparava e-mail — só salvava no histórico.
- **Causa**: o checkbox "Enviar e-mail de atualização" (rodapé do composer) gateava **o chat**, quando na verdade era pra controlar o e-mail de **mudança de status** (para não spammar). Começava desmarcado → a pessoa achava que tinha notificado, mas nada saía.
- **Correção** (desenho final, substitui a tentativa do checkbox-default):
  - **Chat sempre envia**: Responder (público, aos interessados) e Diretoria disparam o e-mail sempre — o propósito do modo é notificar. Removido o gate e o checkbox.
  - **Mudança manual de status** voltada pra fora (`Em andamento`/`Encerrada`/`Cancelada`, via `CUSTOMER_FACING_STATUSES`) abre um **modal de confirmação** com dois botões — **"Alterar e avisar solicitante"** / **"Alterar sem avisar"** — e **preview dos destinatários**. Transições internas de back-office não perguntam nem enviam. Implementado via promise-based modal (`requestStatusEmailDecision` + `ModalShell`) no `handleSend`. (`InboxView.tsx`)

### ✉️ Remetente com domínio próprio sem perder as respostas (Reply-To + CC fixo)
Permite trocar o "De:" dos e-mails (ex.: para um endereço `@dominio` profissional) **mantendo o recebimento na caixa atual** — sem retreinar ninguém a mandar OS para um endereço novo.
- **`GMAIL_REPLY_TO_EMAIL`** (novo, `gmailSend`): injeta `Reply-To` em todo envio. Quando o `GMAIL_FROM_EMAIL` é diferente da caixa que o sistema vigia, isto faz a resposta do cliente voltar para a caixa vigiada — cobre "Responder" **e** "Responder a todos". Sem ele, mudar o "De:" faria as respostas irem para o endereço novo e a OS não as receberia.
- **`TICKET_ALWAYS_CC_EMAIL`** (novo, `handleSend`): CC fixo da caixa de recebimento em toda conversa com o solicitante — redundância do Reply-To para o caso de "responder a todos". Adicionado **depois** do filtro de mailbox do sistema (senão seria removido) e sem duplicar quem já está no To/CC.
- Ambos **inertes com a variável vazia** (comportamento atual preservado). Loop de auto-envio segue coberto pelo filtro de rótulo `SENT`. Documentados no `.env.example`.

### 💸 Leituras do Firestore: ~200 mil/dia → poucos milhares (leitura incremental)
- **Sintoma**: ~200.000 leituras num único dia, com só 164 OS e 28 usuários.
- **Causa**: o painel faz polling a cada **10s** e, a cada ciclo, o servidor **relia a coleção inteira** de tickets (`readAccessibleTickets` → `collection('tickets').get()`, 164–165 docs no caminho Admin). Firestore cobra por documento: 165 × 6/min ≈ 59 mil leituras/hora por Admin com a aba aberta → ~3,5 h reproduzem os 200 mil.
- **Correções**: (1) intervalo do poll **10s → 30s** (`OPERATIONAL_POLL_INTERVAL_MS`). (2) **Leitura incremental**: o poll manda `?since=<último serverTime>` e o backend (`readTicketsChangedSince`) devolve só as OS com `updatedAt > since`; o front funde o delta na lista (`applyTicketDelta`). Carga completa só na 1ª vez, ao abrir uma tela, e a cada 5 min para reconciliar exclusões. Para não-Admin, filtra o escopo em memória (delta é minúsculo — dispensa índices compostos). Validado em produção: 165/165 OS têm `updatedAt`; delta de janela de 30s = **0 leituras**, 5 min = 1, 1 h = 4. Estimativa: **~200 mil → uns poucos milhares/dia** (bem abaixo do limite grátis de 50 mil).

### 🔐 "Segredo inválido" no log: front e back discordavam sobre quem sincroniza
- **Sintoma**: a Saúde de E-mail acumulava `Segredo inválido (via: bearer; ua: Mozilla/…)` **sem ninguém clicar em nada**.
- **Causa**: o `InboxView` dispara `gmail-sync` **sozinho** (a cada ~60s, para quem tem a inbox aberta) e libera isso para **Admin E Gestor** — mas o `authorizeGmailAutomation` aceitava **só Admin**. Cada um dos 6 Gestores batia no endpoint de minuto em minuto e levava recusa; o erro era engolido no `catch {}` do front (invisível na tela) mas logado no back. Não houve queda: o `gmail-sync.yml` (cron do GitHub Actions) continua sincronizando com o segredo.
- **Correções**: (1) `authorizeGmailAutomation(req, allowedRoles)` — o `gmail-sync` passa a aceitar `['Admin','Gestor']`, alinhado ao que o front já assumia (o `reprocess-inbound`, mais pesado, já aceitava Gestor); `gmail-watch`/`gmail-push` seguem restritos a Admin. (2) A mensagem **mentia**: o `catch {}` engolia o erro real do `requireUserWithRoles` e reportava "Segredo inválido", mandando o usuário caçar um segredo de cron sem relação. Agora, quando a chamada é de gente pelo painel (bearer + User-Agent de navegador), propaga o motivo verdadeiro ("Permissão insuficiente" / "Usuário inativo" / "sem cadastro no diretório").

### 📥 E-mails que não viravam OS (117 de 494 perdidos em silêncio)
Auditoria dos **494 inbounds** já registrados (`inboundMessageLocks`) revelou **117 sem OS**. Três causas, e a pior era invisível:
- **Sedes reais fora do catálogo** → o assunto não casava nenhuma sede e o `createTicketFromInbound` devolvia `null`: a OS **não era criada**. Atingia `[CESIU]` (6 e-mails, 0 OS), `[PRÉ SUL]` (12), `[Pré-Nunes]`. **Correção**: mapa `SITE_ALIASES` em `resolveSiteContext` — `CESIU`/`CVU` → `ALD`, `PRÉ SUL` → `PSUL`, `PRÉ NUNES` → `PNV`, `DT1` → `DT`. O pessoal continua escrevendo como escreve; o sistema entende. Casa antes do fallback aproximado por substring (que só acertava `DT1`→`DT` por acaso, já que "dt1" contém "dt").
- **Descarte MUDO**: e-mail sem sede reconhecida sumia **sem log nenhum** — por isso ninguém percebeu os 117. Agora gera `logEmailEvent status:'skipped'` com o motivo, visível na tela de Saúde de E-mail.
- Ruído (`[NotaQuest]`, `[GitHub]`, `[Action Required]`, `[TESTE]`…) segue corretamente descartado.

### 🐛 Resposta de e-mail não abre mais OS duplicada
- **Relato dos usuários**: "mudamos o status da OS e, quando chega e-mail novo, ela volta para Nova OS". **A auditoria do banco refutou a reversão**: em 241 mudanças de status, só 2 foram para "Nova OS" — ambas **manuais**, feitas pelo Admin pelo painel. Nenhuma OS regrediu de status automaticamente (o inbound nunca escreve `status`), e não há reuso de ID/sobrescrita (contador `ticketSequence` à frente do máximo).
- **O que de fato ocorre**: uma resposta `Re: [SEDE] ...` tem o prefixo `Re:` removido no parse e casa como **OS nova**; quando o vínculo de thread falha, abre-se uma **OS duplicada** em "Nova OS" (ex.: OS-0143/OS-0160, mesmo remetente e assunto, 1 dia de diferença). Como quase toda OS de e-mail fica parada em "Nova OS" (87 das 94 do backlog), a duplicata parecia a original "voltando".
- **Correção**: antes de abrir OS nova, se a mensagem é claramente **resposta** (`isLikelyThreadReply`: prefixo Re:/Fw:/Enc: ou headers de thread) e o match por thread falhou, casa por **remetente + assunto normalizado numa OS ainda aberta** (`resolveTicketIdByRequesterSubject`) — a resposta entra na OS original. Nos dois caminhos inbound (Gmail sync + webhook SendGrid). Conservador: só OS não Encerrada/Cancelada, só respostas; sem match, nunca descarta a mensagem.

## 2026-07-02

### 📄 Exportar relatório gerencial em PDF (`5d7f73f`)
- Botão **Exportar PDF** no painel de Indicadores (perspectiva gerencial) → gera um relatório gerencial pronto pra "Salvar como PDF", pra enviar a quem **não tem acesso ao sistema**, com os **números à mostra** (o print da tela não mostrava bem). Traz cards de resumo, tabelas e gráficos, cabeçalho Grupo Christus + período/sede/região. Reaproveita os filtros atuais (mês, sede, região). Só números **gerenciais** (OS por status/sede/etapa, aging, tempo por etapa, tendência, prioridade, equipe) — sem financeiro, mais seguro pra envio externo. `print-color-adjust: exact` garante as cores na impressão.
- **Evoluído para PDF gerado no servidor** (`8ff7b9f`): o "salvar como PDF" do navegador saía fraco (cortava em 1 página, barra do navegador, design pobre). Trocado por um PDF **gerado no servidor com pdfkit** (sem Chromium) — impecável pra diretoria, **1 clique, download direto, sem barra do navegador**. Layout premium: masthead serifado (Times) + "Confidencial", leitura rápida (resumo), banda de KPIs, gráficos de barra com rótulos de valor, tabelas zebradas, rodapé paginado. Endpoint `POST /api/report-pdf` (autenticado); o fluxo de impressão do cliente foi removido.

### 🎛️ Cabeçalho + filtros do painel redesenhados (`44e3437`)
- O cabeçalho do Indicadores era desajeitado (título à esquerda + controles amontoados à direita num card com vazio no meio). Virou um **cabeçalho executivo** (kicker "Grupo Christus · Indicadores" + título + Exportar PDF como ação primária dourada) com uma **barra de filtros unificada** (perspectiva, período, região, sede). Novo **seletor de período** num popover: atalhos (este mês / 6 / 12 meses) + **calendário de meses** (grade Jan–Dez) + **intervalo de datas personalizado** (de–até) — substitui o toggle de rótulos confusos e os selects soltos.

## 2026-06-29

### 🗂️ Nova tela "Gestão de OS" (`96d109a`)
- Tela pros gestores (Admin + Gestor): tabela resumo de **todas** as OS com filtros por sede, macroserviço, serviço, equipe e status + busca. Clicar numa linha abre a OS na Caixa de Entrada. Nova entrada na sidebar (ícone de tabela). Categoria de serviço fica como filtro futuro.

### 🎨 Ajustes de UI da Caixa de Entrada
- **Bolinha de status na lista** (`5e63f05`): vermelha para Nova OS (precisa triagem), verde para as em andamento (antes só aparecia em Nova OS, cor âmbar).
- **Composer responsivo** (`f633ea6`): em telas/janelas baixas o chat (`max-h-[55vh]` + scroll) deixa de cobrir a conversa.
- **Composer compacto + auto-grow** (`9ee091f`): textarea começa em 1 linha (44px, era 80 fixo) e cresce conforme digita (volta ao limpar/enviar/trocar de OS); chrome (abas/etapa/toolbar/rodapé) apertado. Composer vazio ~262→216px, conversa ganha espaço.
- **Minimizar/Maximizar o chat** (`e37202b`): botões no topo do composer — minimizar colapsa pra só a barra de abas (~54px, conversa ocupa quase tudo); maximizar dá um textarea grande (40vh) pra escrever à vontade.

### 📐 Densidade pra laptops 14-15" (UI grande demais em telas menores)
- **Causa-raiz** (`1fe310b`): um bloco em `index.css` inflava **todas** as fontes pequenas com `!important` (`text-sm` 14→15.2px, `text-xs` 12→13.9px, `text-[11px]` 11→13.1px, `text-[10px]` 10→12.2px) em **todas** as telas — daí o "tudo grande". A inflação foi escopada só pra **monitores ≥1536px**; laptops e telas menores voltam aos tamanhos naturais em todas as views. Boundary alinhado ao `2xl`.
- **Inbox densificado** (`d0acd0d`): título da OS 26→21px, item da lista com fonte/padding menores, thread mais apertada. Regra "compacto no laptop, `2xl:` restaura no monitor".
- **Item da lista reestruturado** (`1fe310b`): OS-id movido pro início do assunto; linha de status só badge + prioridade → item 196→**129px**, ~5 OS visíveis (era 3).
- **Tabela "Gestão de OS"** (`e72fada`): apertada (padding/assunto/headers) pra caber sem scroll horizontal em 1280-1366.

## 2026-06-25

### ✉️ Sede da OS no assunto do e-mail
- `buildConversationSubject` passa a injetar o nome da sede entre o código e o
  assunto: `OS-XXXX - <Sede> - <Assunto>` (ex.: `OS-0126 - Aldeota - Troca de piso`).
  O nome vem de `variables.ticket.sede` (já resolvido por `getTicketSiteLabel` no
  front), sem lookup novo no backend. Sede vazia mantém o formato antigo e
  assuntos já-prefixados são idempotentes (sem duplo prefixo). Vale para OS novas —
  threads existentes mantêm o assunto salvo (sem split no Gmail) e a resposta ao
  solicitante que abriu por e-mail continua usando o assunto original dele.

### 📎 Anexos da abertura no e-mail de criação da OS
- As fotos enviadas no formulário de abertura (`ticket.attachments`) passam a
  acompanhar os **dois** e-mails de `EMAIL-NOVA-OS` (`notifyTicketCreated`): a
  confirmação ao solicitante e a cópia interna de triagem ao gestor. Antes nenhum
  dos dois levava anexo. Mesmo caminho já usado no e-mail à diretoria
  (`normalizeEmailAttachments` → `resolveOutboundAttachments` no backend).

### 🔧 Refactor: editor de Cotações (thermo-nuclear / "elefante")
- Estado, handlers e derivados do modal de Cotações saíram do god-component
  `InboxView` para o hook `useQuoteEditor` + `QuoteEditorContext` (5 mordidas:
  estado → handlers → derivados → Context). **Prop-drilling morto:** QuoteItemRow
  15→7 props, QuoteItemsSection 14→4, QuoteComparisonPanel/QuoteConsolidatedView →0,
  QuoteVendorFields 6→4. InboxView 6036→4401 linhas. Behavior-identical, cada mordida
  verificada no emulador (editar item, totais, unidade custom, consolidado).

## 2026-06-22

### 🐛 Bugs de produção reportados (correções)
6 inconsistências relatadas no uso real, todas com causa-raiz confirmada e corrigida:
- **E-mails não encadeavam a conversa** (`9a55dc3`~): `gmailSend` retornava o id
  interno do Gmail em vez do header `Message-Id` próprio → cada resposta virava
  thread nova. Agora gera/seta/retorna um `Message-Id` RFC.
- **Só 1 foto por atendimento/parecer e no formulário público**: os handlers de
  arquivo substituíam a lista; agora acumulam e limpam o input (`prev => [...prev, ...next]`).
- **Anexo (foto) não ia no e-mail à Diretoria**: só iam anexos de parecer/contrato;
  agora as fotos da OS (`ticket.attachments`) sempre acompanham.
- **Trava a cada resposta**: `budgetHistory` (O(n×m) sobre todos os tickets) só é
  usado no modal de cotações; passou a só calcular com o modal aberto + `activeTicket`
  memoizado → responder deixou de disparar o recálculo.
- **Resposta salva mas e-mail não enviado, sem aviso**: envio era fire-and-forget;
  agora as funções retornam status e o composer dá toast quando o e-mail não sai
  (sem destinatário / falha).
- **Inserir foto no corpo da mensagem** (`5adc232`): novo botão no composer que
  faz upload da imagem ao Storage, anexa à mensagem e insere um link clicável no
  texto (renderBodyText passou a auto-linkar URLs). Imagem **inline** (`<img>` no
  corpo) segue como feature à parte (exigiria editor rich-text e é frágil entre
  clientes de e-mail).
- **@menção no composer** (`87a59d0`): digitar `@` abre autocomplete do diretório;
  escolher insere `@Nome` no texto e adiciona o e-mail da pessoa ao CC (ela recebe
  a resposta). No e-mail o `@Nome` sai destacado. Réplica do `@` do Gmail (sem o
  pill interativo nativo, que é UI do Workspace).
- **Aviso de e-mail bloqueado/rejeitado (bounce)** (`eaa6e1f`, `d95ef79`, `c540535`):
  quando o provedor de destino rejeita um e-mail enviado, o Gmail devolve um NDR
  ("Message blocked") que antes era descartado. Agora o sistema detecta o bounce,
  resolve a OS (pelo `X-OS-Ticket-ID` embutido) e registra **um único aviso por OS**
  ("E-mail bloqueado") no histórico + notificação Admin/Gestor. Vários bounces do
  mesmo envio (ou um NDR por destinatário) colapsam num só aviso — chaveado por
  OS+dia, então um envio futuro que falhar volta a avisar.

### 🔐 Segurança & Autorização
- **Gestor escopado por região** (`717e358`): deixa de ter visão global; vê apenas
  OS do seu `regionIds`/`siteIds` (Inbox, números/KPI, filtros, procurement) —
  fail-closed sem escopo.
- **PATCH de ticket blindado** (`777e8d4`): bloqueia campos imutáveis (`id`,
  `trackingToken`, `createdAt`) e impede perfis não-Admin de reclassificar
  região/sede (evitava mover OS para fora do território).
- **Escopo no `/email/send`** (`cc6e966`): perfis não-Admin só disparam e-mail de
  OS dentro do seu escopo (anti-relay).
- **Escopo de notificações** (`777e8d4`): notificação ligada a OS só é visível/
  acionável se a OS estiver no escopo (resolve `ticketId` e `action.ticketId`).
- **Dropdown de Sede na Inbox escopado** (`32ecd5d`): o filtro listava **todas** as
  sedes do catálogo; agora só Admin vê todas — Gestor/Diretor/Usuario veem apenas as
  sedes que aparecem nos seus tickets (já escopados pelo backend). Não vaza sedes de
  outras regiões.
- **Diretor anexa em mensagens** (`741fba2`): `storage.rules` `canAttachMessage`
  inclui `diretor` (a UI permitia, as rules negavam). **Requer deploy das rules.**
- Provider de e-mail no reset de senha com autodetect de Gmail (`741fba2`).

### 🐞 Fluxo de tickets
- **Redesenho do aceite — Aceitar/Recusar OS** (`35ac318`, `db16aa7`): a OS nova começa
  pela **decisão** ("Aceitar OS / Recusar OS" + "Definir equipe, urgência e
  classificação"), sem a parede de campos de triagem — reaproveita o colapsar do painel.
  Aceitar com equipe/urgência vazias **expande** o painel pra preencher. **Trava:** não
  avança de "Parecer Técnico" para orçamento sem macroserviço+serviço (a classificação
  adiada na triagem não é esquecida). "Recusar OS" usa o fluxo de **motivo + notificação
  ao solicitante** já existente. Construído e **verificado no emulador local** (login →
  Nova OS → decisão → aceite → mudança de status; trava bloqueando o avanço).
- **Data da OS = data da conversa** (`8304c05`): em OS retroativas o card/inbox mostrava
  a data de registro e a conversa a data real do pedido. Agora editar a data da 1ª
  mensagem (do solicitante) sincroniza a data de abertura da OS (card, cabeçalho, KPIs).
  Backfill alinhou **19 OS** retroativas existentes (`ticket.time` = 1ª mensagem) —
  16 voltaram de jun→mai; backup reversível em `_date_backups/`.
- **Encerradas/Canceladas saem da Inbox** (`ad95d36`): a lista mostra só OS ativas;
  botão fixo no rodapé "Mostrar encerradas (N)" traz as finalizadas (que vão pro fim
  da lista). Filtro explícito por status finalizado é respeitado (botão some).
- **Aceitar OS sem exigir motivo na triagem** (`deacad0`).
- **Cancelar** reverte a etapa e o motivo do composer (`1274cbe`).
- **Seleção de diretores persistida** nas transições de aprovação (`4f5593e`).
- Menores no composer: `replyMode`/`statusDraft` resetam ao trocar de OS;
  total de cotação (breakdown = value) (`455e56b`).

### 📧 E-mail / inbound (Gmail)
- **E-mail encaminhado formatado** (`5e9da3d`): respostas/encaminhamentos deixam de
  virar um parágrafo único ilegível — remove marcadores `>`, `[image: ...]` inline e
  divisórias de encaminhamento, e o histórico passa a preservar as quebras de linha
  (`whitespace-pre-line`).
- **Histórico citado colapsável** (`144fb7d`): threads encaminhadas N vezes mostram só
  a mensagem mais recente; o resto fica atrás de "Mostrar conversa anterior" (igual ao
  Gmail). `splitMessageQuote` separa recente/citado; remove ainda linhas de lista de
  destinatários (3+ e-mails) e separadores `--`. Componente `inbox/MessageBody`.
- *(opcional, não recomendado)* `scripts/infra/fix-forwarded-texts.mjs` (`f7cca5c`):
  backfill que limpa o texto guardado no banco. Como o colapso depende dos `>` para
  separar bem, é melhor **não** rodar — o render já resolve sem destruir os dados.
- **Tolerar variação de código de sede** no inbound (`PQL 3`/`D.L` → `PQL3`/`DL`) (`b4246b8`).
- **Sede sem separador no assunto** (`89253b0`, `2b1dc3f`): o parser exigia `-`/`:` logo
  após o `[SEDE]`. Agora `[PE] 7° andar... - Haste...` (colchete colado no texto, traço
  só no meio) cria a OS na sede PE. Separador opcional; traço interno preservado. Como
  isso faz `[X] texto` casar, foi adicionada uma **trava**: só vira OS se o `[CÓDIGO]`
  resolver para uma sede real do catálogo — senão notificações (`[GitHub]`,
  `[Action Required]`, `[NotaQuest]`…) virariam OS-lixo. Auditoria do banco
  (`inboundMessageLocks`): 12 assuntos foram afetados pelo bug; só 1 era OS real
  (`[PE]`, de uma caixa da sede) — as outras 11 eram notificações, agora filtradas.
- **Impedir OS duplicada** em reentrega push→sync (lock persistente como `done`) (`1ec16a7`).

### 💰 Procurement / dados
- **Persistir campos de cotação** (`initialRoundIndex`, `attachmentUrl/Path`) +
  guardas de NaN/ID (`finiteOrNull`, `randomUUID`) (`35d6cd7`).
- **`writeQuotes` atômico** — todas as cotações num único batch (`736981e`).
- Backfill de 13 chamados "indefinidos" (região/sede) em produção (operação manual).

### ⚡ Performance
- Notificações: leitura de tickets em **lote** (`getAll`), N→1 (`cc6e966`).
- **Auditoria de performance** (jun/2026) e 1ª leva de otimizações (Tier 1 seguro):
  - `emailEvents` ganha `ttlAt` (now+90d) p/ habilitar TTL policy do Firestore e
    parar o crescimento ilimitado; removida dep morta `motion` (`a6df4d4`).
  - `TicketListItem` memoizado (`React.memo` + `onSelect` estável) — a lista para
    de re-renderizar a cada tecla/poll; removido o poll de tickets **duplicado**
    do InboxView (o AppContext já cobre) (`70d84bc`).
  - `MessageBody` memoizado + limpeza-regex deixa de rodar por mensagem a cada
    tecla (só itens de sistema usam `displayText`) (`b5c0248`).
  - **2ª leva — backend (cache + escopo):** cache TTL (~60s) de sites/regions/users
    (`api/_lib/refCache.js`), aplicado em `readTerritoryCatalog` (todo poll de
    notificações/PATCH/procurement), `resolveSiteContext` (por e-mail) e nas listas de
    users — 2ª leitura das 3 coleções cai de ~765ms→0ms no hit quente (`ce909ca`).
    Notificações deixam de refazer a leitura quando a lista filtrada vem vazia
    (`e5cd034`).
  - **3ª leva — poll O(N) (`fdb392c`):** `areTicketListsEqual` deixa de fazer
    `JSON.stringify` da lista inteira a cada 10s; compara uma assinatura por ticket
    (`id|updatedAt|history.length|status|priority|viewingBy`), com `updatedAt`
    serializado no payload e carimbado em toda escrita. Remove a micro-trava periódica.
  - **Pendente (maior, precisa de teste ao vivo):** extrair o composer de resposta — a
    correção direta da travada de digitar, mas `replyText` está entrelaçado com
    send/@menção/formatação/foto no InboxView (refactor de risco). Memoizar o value do
    `AppContext` tem ganho baixo. Virtualizar listas (precisa de lib). Backend restante:
    `tickets` Admin sem `history` na lista + os 4 `collectionGroup` do procurement Admin.

### 📊 Indicadores (KPI)
- **Filtro "Por Mês"** (`4c1da3d`): escolher um mês de calendário específico
  (mês + ano) no dashboard, além de Este Mês / Semestre / Últimos 12 Meses. O
  período passa a recortar exatamente aquele mês (com fim de mês/bissexto certos).

### 🖥️ UI / acessibilidade / mobile
- Trava de **double-submit** em medição e duplicar OS (`882c056`).
- Cotação imutável + `aria-label` nos botões de formatação (`3c38fae`).
- Overflow de tabela de comparativo em mobile + erros tratados (`81555a9`).
- `SettingsView`: hooks antes de early-return + erro real ao salvar template (`df2a65d`).

### 🛠️ Infra
- `vercel.json`: `maxDuration` 60s + região `gru1`; `.env.example` atualizado;
  `npm audit fix` (2 vulnerabilidades HIGH) (`e54ec5d`).
- `firestore.indexes.json` versionado (estado real exportado) (`4cfd579`).

### 🧪 Ambiente de desenvolvimento (novo)
- **Emulador Firebase local** (Auth+Firestore) + adaptador de API + seed (`6e20748`).
  Roda o app inteiro local sem credenciais reais: `npm run dev:emulator` /
  `dev:seed` / `dev:api` / `dev`. Login de teste: `admin@test.local` / `Test@123456`.
  Detalhes em `scripts/dev/README.md`.

### ♻️ Refactor — decomposição do InboxView
God component reduzido de **6036 → 5457 linhas** extraindo modais para
`src/views/inbox/` (estado permanece no InboxView; comportamento idêntico):
- `ThirdPartyModal` (`213b806`), `ContractDispatchModal` (`5e098dd`),
  `PreliminaryActionsModal` + `ExecutionSetupModal` (`8103740`),
  `ProgressUpdateModal` (`53efa15`).
- Modal de Cotações ("elefante", ~1000 linhas): extração incremental iniciada —
  `DirectorInterestsPanel` (`0f4c451`). **Em andamento** (ver
  `memory`/roadmap interno).
- **Lista do histórico → `TicketHistory` memoizado** (`85f66d2`): ~143 linhas de JSX
  saem do InboxView para um componente `React.memo`. Motivado por perf: com `history`
  + callbacks estáveis (`handleUpdateHistoryItemTime` virou `useCallback`), a lista
  **não re-renderiza a cada tecla** no composer — era a maior parcela da travada ao
  digitar. Construído e **verificado no emulador**.
- **Composer textarea não-controlado** (`d5a45f1`): 2ª mordida — o `replyText` deixa de
  ser state do InboxView; o valor vive no DOM (via `replyTextRef`) com 2 helpers
  (`getReplyText`/`setReplyTextValue`). **Digitar não dispara mais re-render** do
  componente de ~5.700 linhas (causa-raiz da travada). 10 pontos convertidos (onChange,
  3 resets, foto, @menção, formatação, envio). **Verificado no emulador** (verify-or-revert):
  digitar/@menção/envio/negrito/resets — tudo OK, zero erro de console.
- **Modal de Cotações — decomposição incremental** (`2982cff`, `6d88e8b`, `2eaf1d6`, `0050d53`, `8f3fc83`):
  quebra do "elefante" das cotações (~1.064 linhas) em sub-seções. **5 de 6 feitas:**
  `AdditiveReferenceCard` (card "Orçamento base escolhido", ~42 linhas, 3 props),
  `QuoteHistoryMetrics` (grid Média/Faixa/Último/Referências, ~22 linhas, 1 prop),
  `QuoteHistoryPanel` (painel "Base histórica" inteiro — termos, métricas, fornecedor
  preferencial, casos similares e referência por item, ~116 linhas, 3 props; absorveu o
  QuoteHistoryMetrics), `QuoteComparisonPanel` (tabela "Comparativo consolidado" lado a
  lado por fornecedor, ~110 linhas, 3 props) e `ProposalHeaderForm` (form "Cabeçalho da
  proposta", 6 campos, ~73 linhas, controlado por value+onChange/onCurrencyBlur). Novo
  `inbox/types.ts` (tipos compartilhados): `QuoteDraft` (17 usos viram import),
  `QuoteComparisonSection`, `ProposalHeaderDraft` — todos saíram da InboxView.
  Todos behavior-identical, verificados por tsc+build (+diff).
- **Editor de cotações — núcleo stateful COMPLETO** (`c48e3fc`, `33b7c92`, `98755c0`, `f38afd0`, `f8b3a95`):
  a parte mais complexa do elefante, decomposta em 6 componentes — `QuoteEditorTabs`
  (abas A/B/C/Consolidado), `QuoteItemRow` (linha de item — a mais complexa, 15 props),
  `QuoteEditorCardHeader` (Fornecedor + Remover slot + Anexar PDF), `QuoteVendorFields`
  (Fornecedor/Valor + resumos + dica de preferencial), `QuoteConsolidatedView` (modo
  consolidado read-only) e `QuoteItemsSection` (botões +1/+5, sugeridos, lista de itens).
  O card de fornecedor virou um assembler limpo (header + vendor-fields + items-section).
  Novo `inbox/quotes.ts` (fonte única, sem drift): `CUSTOM_QUOTE_UNIT_VALUE`,
  `QUOTE_SECTION_OPTIONS`, `normalizeQuoteSection`, `normalizeUnitAbbreviation`,
  `buildQuoteItemUnitKey`. **Verificado E2E no emulador** (reload completo, código fresco):
  adicionar cotação/+5 itens, editar (total recalcula, ex.: 7×30 = R$ 210,00), remover o
  item certo, modo consolidado + Editar round-trip — zero erros de runtime.
- 🐘 **ELEFANTE DOMADO.** O modal de Cotações (~1.064 linhas, ~70 deps) agora são **11
  componentes** em `src/views/inbox/` + 2 módulos compartilhados (`types.ts`, `quotes.ts`).
  **InboxView: 6036 (god-component original) → 4835 linhas** (−1201, ~20% menor). Toda
  extração behavior-identical (cópia verbatim do JSX + props zero-rename, script de
  balanceamento de `<div>`), verificada por tsc + build, e o editor stateful no emulador.
- **OS selecionada destacada na lista** (`de32df8`): a OS ativa usava `bg-roman-bg`
  (≈ branco da lista) — destaque mais fraco que uma "Nova OS", então "todas ficavam
  iguais". Hierarquia invertida: selecionada agora tem fundo `roman-primary/20` + anel
  interno + assunto em negrito + barra dourada cheia; new/waiting com barra/fundo leves.
  Sem shift de layout (4px de borda esquerda reservados em todos). Verificado no emulador.
- **Fotos do "Mensagem aos Interessados" viram anexo real**: antes a foto anexada à
  mensagem ia só como link no corpo; agora segue também como anexo de arquivo do e-mail
  (`attachments: normalizeEmailAttachments(...)` no `notifyTicketPublicReply`), espelhando
  o fluxo da Diretoria. O link no corpo continua como fallback.
- **E-mail à Diretoria entra na conversa da OS** (`42ab00b`): antes a Diretoria tinha
  thread exclusiva (`${ticketId}__director`) e o diretor caçava contexto. Agora o e-mail
  ao diretor **herda o threading da thread da OS** (assunto/rootMessageId/References/
  gmailThreadId do doc `${ticketId}`) quando a thread do diretor ainda não tem contexto —
  caindo na mesma conversa. **CC/participantes seguem isolados** no doc `__director` (não
  herda `ccEmail`/`participants` da OS; o envio ao solicitante lê só o doc da OS) → cópias
  das duas audiências nunca se misturam. ⚠️ Envio é externo (Gmail) — **exige 1 teste
  real** pós-deploy; revert isolado se preciso.
- **OS duplicada por ordem de processamento — corrigido** (`c0ba339`): se as mensagens
  de uma thread chegavam fora de ordem (resposta antes do original — ex.: original com
  fotos atrasou), duplicava a OS (a resposta criava uma, e o original — raiz, sem
  In-Reply-To — não casava e criava outra). Caso real: OS-0125 (resposta) + OS-0126
  (original) na mesma conversa. Novo `resolveTicketIdByGmailThread` casa pelo `threadId`
  do Gmail (toda a conversa compartilha) como fallback após References — **independente de
  ordem**. ⚠️ Inbound externo — validar com thread real; mesclar a duplicata já criada;
  concorrência real (2 msgs em paralelo) fica como hardening futuro.
- **E-mail do solicitante + interessados visíveis no Painel da OS** (`de1a0c1`): o painel
  mostrava só o nome do solicitante (e os e-mails da Diretoria), nunca o e-mail de quem
  abriu a OS. Adicionados os campos "E-mail" (`requesterEmail`) e "Interessados (CC)"
  (`requesterCcEmails`) no resumo — quem administra agora vê pra quem o sistema responde.
  Verificado no emulador.

### 🎨 Marca
- Logo/selo Serv3 em login, landing, sidebar, rastreio + favicon (`18d33d0`,
  `99a3d3c`, `e6dde8d`).

---

### ⚠️ Ações pendentes (dependem do usuário)
- **Rotacionar a service account do Firebase** (chave usada em backfill foi
  exposta no chat — comprometida).
- **Deploy das `storage.rules`**: `npx firebase-tools login && npx firebase-tools
  deploy --only storage --project os-christus` (para o fix do Diretor-anexo valer).
