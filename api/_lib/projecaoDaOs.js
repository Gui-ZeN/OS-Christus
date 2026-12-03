/**
 * O QUE CADA PAPEL RECEBE DA OS NA LISTAGEM.
 *
 * ⚠️ NASCEU DE UMA REGRESSÃO (02/12/2026). O dado financeiro era protegido pela rota
 * `/api/procurement`, com teste negativo para o Usuario. Em 10/09 a rota foi apagada,
 * o orçado/realizado passou a morar na própria OS (`orcamento`), e a listagem entrega
 * a OS com `...ticket` — então o Usuario passou a receber o custo de todas as OS da
 * sede dele, e o teste que provava o contrário foi apagado junto com a rota.
 *
 * ⚠️ VIROU LISTA DE PERMITIDOS (03/12/2026, decisão do dono + parecer do `seguranca`).
 * A primeira versão cortava só `orcamento`, por lista de CORTADOS, com medo de esvaziar
 * os Indicadores do Usuario. O preço apareceu: o resto da OS saía inteiro — o histórico
 * com notas internas e mensagens à Diretoria, os anexos, e-mails de diretores e
 * solicitantes, o comentário da avaliação, o texto da próxima ação e da suspensão.
 * Com lista de cortados, campo novo vaza até alguém lembrar dele; com permitidos, campo
 * novo some até alguém decidir que ele é público.
 *
 * A lista abaixo é o que o Início do Usuario (`HomeView`, ramo `isRequester`), os
 * Indicadores (`KpiView` + `kpi/calculos.ts` + `api/_lib/indicadores.js`,
 * `estadoDaOs.js`, `avaliacao.js`, `utils/marcos.ts`, `utils/fluxoDemandas.ts`,
 * `utils/ticketTerritory.ts`) e o `AppContext` leem. O esvaziamento silencioso que se
 * temia é barrado por `tests/unit/projecaoDaOs.test.ts`, que calcula os indicadores com
 * a OS projetada e com a OS inteira e exige números iguais: quem passar a ler um campo
 * novo nos Indicadores e esquecer de liberar aqui cai lá.
 *
 * `history` sai VAZIO, não filtrado: nenhuma tela do Usuario lê o histórico (o Início
 * abre o acompanhamento público `?tracking=`, que tem o filtro dele), e a cadeia
 * pública tem vazamentos próprios que não precisam ser herdados aqui.
 *
 * O critério é "papel FORA da equipe", nunca `=== 'Usuario'`: o papel vem do documento
 * do usuário, e papel desconhecido, legado ou com a caixa trocada recebe a projeção
 * restrita (fail-closed).
 *
 * O Diretor vê tudo, inclusive `orcamento` (decisão de 02/12/2026): custo é o que a
 * diretoria quer do sistema.
 */
const PAPEIS_DA_EQUIPE = new Set(['Admin', 'Gestor', 'Diretor']);

export function ehDaEquipe(role) {
  return PAPEIS_DA_EQUIPE.has(role);
}

// Quem lê cada chave está anotado em `tests/unit/projecaoDaOs.test.ts`.
const CAMPOS_PERMITIDOS = [
  'id', 'trackingToken', 'subject', 'requester', 'status', 'priority', 'type',
  'time', 'updatedAt', 'createdAt', 'stageEnteredAt', 'stalledSince', 'closedAt',
  'marcos', 'marcosSemData', 'excludedFromMetrics',
  'sector', 'location', 'waterIssue',
  'region', 'regionId', 'sede', 'siteId',
  'macroServiceId', 'macroServiceName', 'serviceCatalogId', 'serviceCatalogName',
  'assignedTeam',
];

/**
 * Objetos aninhados reduzidos ao que é lido. Allow-list DENTRO do objeto também: um
 * `delete` por nome repete o defeito das deny-lists do rastreio (`closureChecklist`,
 * `executionProgress`), onde subcampo novo vaza por padrão.
 *  - `nextAction.what` é texto livre da gestora; `ownerEmail/ownerName/createdBy`, pessoas.
 *  - `attention.note` é texto livre; `reason` traz `sem-verba`; `setBy`, pessoa.
 *  - `avaliacao.comentario` é "só para a equipe" (`types/index.ts`).
 */
const SUBCAMPOS_PERMITIDOS = {
  nextAction: ['dueAt'],
  attention: ['state', 'reviewAt'],
  avaliacao: ['resolveu', 'nota', 'aspectos', 'em'],
  guarantee: ['startAt', 'endAt', 'months', 'status'],
};

function escolher(origem, chaves) {
  const saida = {};
  for (const chave of chaves) {
    if (Object.hasOwn(origem, chave)) saida[chave] = origem[chave];
  }
  return saida;
}

export function projetarOsParaPapel(ticket, role) {
  if (ehDaEquipe(role)) return ticket;
  const projetada = escolher(ticket, CAMPOS_PERMITIDOS);
  for (const [campo, subcampos] of Object.entries(SUBCAMPOS_PERMITIDOS)) {
    if (!Object.hasOwn(ticket, campo)) continue;
    const valor = ticket[campo];
    projetada[campo] = valor && typeof valor === 'object' && !Array.isArray(valor)
      ? escolher(valor, subcampos)
      : null;
  }
  projetada.history = [];
  return projetada;
}
