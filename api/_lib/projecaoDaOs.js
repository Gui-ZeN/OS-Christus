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
 * A equipe é Admin e Gestor. O Diretor, que também via tudo, saiu (papel aposentado em
 * 04/12/2026); papel fora da lista já é recusado em `resolveAuthenticatedUser`.
 *
 * ⚠️ A CHAVE DE ACOMPANHAMENTO SÓ NAS OS QUE ELE ABRIU (A5, 04/12/2026, decisão do dono +
 * parecer do `seguranca`, M3). O `trackingToken` é a capacidade pública da OS: com ele se
 * valida, reprova, manda mensagem como solicitante e avalia. Antes daqui ele saía em toda
 * OS da sede, e o botão "Timeline" do Início abria a OS do colega com poder de agir.
 * Agora a chave NÃO está em `CAMPOS_PERMITIDOS`: quem decide é esta função, sobre a OS
 * INTEIRA (antes de cortar `requesterEmail`), por `ehQuemAbriu` (`quemAbriuAOs.js`). Nas
 * OS dele: `trackingToken` + `minha: true`. Nas outras: `minha: false` e a chave AUSENTE
 * (nem `null`, nem `''`). A leitura das alheias é `GET ?acompanhar=<id>`, só leitura.
 * `minha` é calculado aqui; nada do cliente entra nessa conta.
 *
 * O QUE ESTE FILTRO NÃO COBRE (M7) — o invariante é "o Início não entrega a chave das OS
 * alheias", NÃO "o Usuario só age nas suas":
 *  - chaves já entregues antes desta versão: memória da aba, devtools, HISTÓRICO DO
 *    NAVEGADOR de quem clicou "Timeline" (abria `/?tracking=<chave>`), capturas;
 *  - quem está em CC da conversa recebe o link por e-mail e pode agir — inclusive quem se
 *    põe em CC mandando e-mail à caixa da OS (seguranca F2, fatia própria) — e quem recebe
 *    o e-mail encaminhado;
 *  - quem abriu a OS com o e-mail de outra pessoa fica com a chave (resposta do POST);
 *  - destinatários escolhidos pela equipe: aviso de etapa, encerramento, gestores
 *    configurados, financeiro e Diretoria (cabeçalho e `{{tracking.url}}` no modelo);
 *  - conta compartilhada: todos que usam o login são "quem abriu";
 *  - e-mail trocado no cadastro só reflete na próxima lista completa: o delta não reenvia
 *    OS que não mudaram.
 */
import { ehQuemAbriu } from './quemAbriuAOs.js';

const PAPEIS_DA_EQUIPE = new Set(['Admin', 'Gestor']);

export function ehDaEquipe(role) {
  return PAPEIS_DA_EQUIPE.has(role);
}

// Quem lê cada chave está anotado em `tests/unit/projecaoDaOs.test.ts`.
// `trackingToken` NÃO entra: sai só na OS que ele abriu (ver `projetarOsParaPapel`).
const CAMPOS_PERMITIDOS = [
  'id', 'subject', 'requester', 'status', 'priority', 'type',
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

/**
 * `user` é o do `requireAuthenticatedUser` (papel + `emailDoCadastro`). A equipe recebe a
 * OS inteira, sem `minha`. Sem usuário, ou com papel fora da equipe: projeção restrita.
 */
export function projetarOsParaPapel(ticket, user) {
  if (ehDaEquipe(user?.role)) return ticket;
  // Sobre a OS INTEIRA: `requesterEmail` não sobrevive ao corte abaixo.
  const minha = ehQuemAbriu(user, ticket);
  const projetada = escolher(ticket, CAMPOS_PERMITIDOS);
  if (minha && Object.hasOwn(ticket, 'trackingToken')) projetada.trackingToken = ticket.trackingToken;
  projetada.minha = minha;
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
