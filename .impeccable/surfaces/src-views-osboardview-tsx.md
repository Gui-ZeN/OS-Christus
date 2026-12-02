---
version: 1
slug: "src-views-osboardview-tsx"
primary_target: "src/views/OsBoardView.tsx"
related_targets: ["src/views/InboxView.tsx"]
---

# Gestão de OS (com o detalhe da OS)

Modo: Operate. Público: 2 a 6 gestores de manutenção, uso intenso, desktop, escritório claro de dia.
Tarefa: achar a OS em segundos, ver etapa/parada/responsável/sede sem abrir, e agir (trocar etapa, responder, atribuir) sem sair da lista. A Caixa de Entrada sai; o detalhe da OS abre em painel ao lado da lista.
Linha da lista mostra: etapa + dias parada, responsável + próxima ação, sede + local + classificação.
Não pode: ações escondidas em menu; mudar nomes, ordem das etapas ou atalhos que a equipe já sabe.
Temas: claro (padrão, a cena real) e escuro (a mesma placa refletiva sob luz baixa).
Momento memorável: a placa de cor dizendo o estado da OS antes de qualquer palavra.
Em aberto: densidade exata da linha com a equipe (operacao revisa o protótipo); o que o Usuario vê além dos Indicadores (LGPD).

## Direction contract

THESIS: Cada estado da OS fala a cor que a norma de segurança já ensinou ao gestor — amarelo atenção, vermelho perigo/parada, verde concluída, azul obrigação/ação. Recusa o painel SaaS de cartões e menu lateral azul-marinho; recusa cor como enfeite.

OWN-WORLD: Fundo concreto claro (#F4F4F1), tinta #15171A, placas com borda de 2px e cantos de 3px; amarelo #FFC400, vermelho #C8102E, verde #00843D, azul #0057B8 só como estado ou ação principal. Barlow Condensed caixa-alta espaçada para rótulos de placa; Barlow para texto; números tabulares. Faixa zebrada exclusiva da OS travada. Régua fina, uma OS por linha, sem cartão.

STORY: O gestor bate o olho e sabe onde está o problema (vermelho e zebra), filtra pela placa de etapa, abre a OS ao lado sem perder a lista e resolve ali: troca etapa, responde, atribui.

FIRST VIEWPORT: Topo preto estreito com SERV3, busca grande (Ctrl K) e Gestão/Financeiro/Indicadores. Abaixo, fila de placas-filtro por etapa com contagem e a placa vermelha Travadas. Lista em régua ocupando o resto; à direita, painel de 330 a 420px com número da OS grande, placa da etapa com dias, três ações fixas (Trocar etapa em azul, Responder, Atribuir) e a conversa com o campo de resposta embaixo.

FORM: Sinalização de segurança normatizada de obra, 6º da lista ordenada por ressonância; seed d4c0d475. Raises: régua fina (Portal Denso), etapas em placas de mesma escala alinhadas (Fólio Botânico), dias parada em rampa fixa de três degraus (Atlas Estelar), OS aberta acesa e as demais recuando (Vitrine).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
