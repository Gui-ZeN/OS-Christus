import { ETAPA } from '../../../api/_lib/etapas.js';
import { TICKET_STATUS } from '../../constants/ticketStatus';
import { queryDoRecorte } from '../../navegacao/url';
import { coerceDate } from '../../utils/date';
import type { LinhaDeOs } from '../../utils/linhaDaOs';
import { contarPlacas, passaNaPlaca, type EscolhasDaFila, type PlacaDaFila } from '../gestao/fila';

/**
 * OS NÚMEROS DO INÍCIO (F3.12) — "o que precisa de você", cada um uma porta para a
 * Gestão já filtrada. Desenho: `.impeccable/prototipo/inicio.html`, aprovado pelo dono.
 *
 * ⚠️ O INÍCIO NÃO TEM REGRA DE PLACA PRÓPRIA. Nova OS, Sem responsável, Travadas,
 * Suspensas, Goteira e "Sob sua responsabilidade" saem de `contarPlacas` da Gestão, com
 * as escolhas com que a Gestão abre (sem Minhas, sem sede, sem concluídas): o número
 * aqui é o da placa lá. Uma segunda cópia da regra discordaria dela em silêncio.
 *
 * Os que a Gestão não tem como placa (Sem andamento, Esperando o solicitante validar,
 * Avaliadas como não resolvidas) abrem pelo `?recorte=` de ids, o caminho dos
 * Indicadores: a Gestão mostra exatamente essas OS.
 *
 * Zero não aparece (regra que o Início antigo já seguia): número zerado é uma linha
 * que não leva a nada.
 */

export type ChaveDoNumero =
  | 'soltos'
  | 'nova'
  | 'semResponsavel'
  | 'travadas'
  | 'minhas'
  | 'semAndamento'
  | 'validar'
  | 'naoResolvidas'
  | 'suspensas';

export interface NumeroDoInicio {
  chave: ChaveDoNumero;
  grupo: 'triar' | 'acompanhar';
  valor: number;
  rotulo: string;
  detalhe: string;
  /** Para onde o clique leva, na língua da tela ("Gestão › Nova OS"). */
  destino: string;
  /** A query da tela filtrada (`?view=gestao&…`, ou a Triagem). */
  query: string;
  /** `300+`: o contador da Triagem parou no teto do servidor. */
  mais?: boolean;
}

/** O contador da Triagem que o App já mantém para o menu; `null` = ainda não sabe. */
export interface ContagemDeSoltos {
  pendentes: number;
  truncado: boolean;
}

/** As escolhas com que a Gestão abre: é com elas que a placa lá conta. */
export const escolhasDaGestaoAoAbrir = (meuEmail: string): EscolhasDaFila => ({
  placa: 'todas',
  minhas: false,
  sedes: [],
  concluidas: false,
  busca: '',
  meuEmail,
  recorte: null,
});

export const PLACA_NOVA_OS = `etapa:${ETAPA.NOVA}` as PlacaDaFila;

/** `?view=gestao&placa=<id>` (contrato C2): a Gestão abre com a placa marcada e o resto limpo. */
export const queryDaPlaca = (placa: PlacaDaFila) => `?${new URLSearchParams({ view: 'gestao', placa }).toString()}`;
export const QUERY_DE_MINHAS = '?view=gestao&minhas=1';

/** A janela de "Avaliadas como não resolvidas" (decisão do dono, 16/12). */
export const DIAS_DAS_NAO_RESOLVIDAS = 30;
const DIA = 86_400_000;

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const maisAntiga = (linhas: LinhaDeOs[]) => Math.max(0, ...linhas.map(l => l.dias));

/**
 * Encerrada, com o solicitante dizendo que NÃO resolveu, nos últimos 30 dias. A data é a
 * da avaliação (é quando a notícia chegou); sem ela, a do fechamento.
 */
export function naoResolvidaRecente(linha: LinhaDeOs, agora: Date): boolean {
  const { ticket } = linha;
  if (ticket.status !== TICKET_STATUS.CLOSED || ticket.avaliacao?.resolveu !== false) return false;
  const quando = coerceDate(ticket.avaliacao.em ?? ticket.closedAt, new Date(Number.NaN));
  if (Number.isNaN(quando.getTime())) return false;
  return agora.getTime() - quando.getTime() <= DIAS_DAS_NAO_RESOLVIDAS * DIA;
}

export function numerosDoInicio(
  linhas: LinhaDeOs[],
  meuEmail: string,
  agora: Date,
  soltos: ContagemDeSoltos | null = null
): NumeroDoInicio[] {
  const escolhas = escolhasDaGestaoAoAbrir(meuEmail);
  const placa = contarPlacas(linhas, escolhas);
  const minhas = contarPlacas(linhas, { ...escolhas, minhas: true }).todas;
  const abertas = linhas.filter(l => !l.encerrada);
  const novas = abertas.filter(l => passaNaPlaca(l, PLACA_NOVA_OS));
  const semAndamento = abertas.filter(l => l.semAndamento);
  const validar = abertas.filter(l => l.ticket.status === TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL);
  const naoResolvidas = linhas.filter(l => naoResolvidaRecente(l, agora));
  const recorte = (doQue: LinhaDeOs[], rotulo: string) => queryDoRecorte('', doQue.map(l => l.ticket.id), `Início · ${rotulo}`);

  const diasDaNova = maisAntiga(novas);
  const diasParada = maisAntiga(semAndamento);
  const todos: NumeroDoInicio[] = [
    {
      chave: 'soltos',
      grupo: 'triar',
      valor: soltos?.pendentes ?? 0,
      mais: soltos?.truncado,
      rotulo: 'E-mails soltos na Triagem',
      detalhe: 'chegaram sem virar OS; esperam decisão',
      destino: 'Triagem',
      query: '?view=triagem',
    },
    {
      chave: 'nova',
      grupo: 'triar',
      valor: placa[PLACA_NOVA_OS],
      rotulo: 'Nova OS para triar',
      detalhe: diasDaNova === 0 ? 'a mais antiga chegou hoje' : `a mais antiga chegou há ${plural(diasDaNova, 'dia', 'dias')}`,
      destino: 'Gestão › Nova OS',
      query: queryDaPlaca(PLACA_NOVA_OS),
    },
    {
      chave: 'semResponsavel',
      grupo: 'triar',
      valor: placa['sem-responsavel'],
      rotulo: 'Sem responsável',
      detalhe: 'ninguém responde por elas',
      destino: 'Gestão › Sem responsável',
      query: queryDaPlaca('sem-responsavel'),
    },
    {
      chave: 'travadas',
      grupo: 'triar',
      valor: placa.travadas,
      rotulo: 'Travadas',
      detalhe: 'falta classificar para a etapa avançar',
      destino: 'Gestão › Travadas',
      query: queryDaPlaca('travadas'),
    },
    {
      chave: 'minhas',
      grupo: 'acompanhar',
      valor: minhas,
      rotulo: 'Sob sua responsabilidade',
      detalhe: 'abertas com você como responsável',
      destino: 'Gestão › Minhas',
      query: QUERY_DE_MINHAS,
    },
    {
      chave: 'semAndamento',
      grupo: 'acompanhar',
      valor: semAndamento.length,
      rotulo: 'Sem andamento',
      detalhe: `a mais antiga parada há ${plural(diasParada, 'dia', 'dias')} na etapa`,
      destino: 'Gestão · estas OS',
      query: recorte(semAndamento, 'Sem andamento'),
    },
    {
      chave: 'validar',
      grupo: 'acompanhar',
      valor: validar.length,
      rotulo: 'Esperando o solicitante validar',
      detalhe: 'execução concluída; falta a sede confirmar',
      destino: 'Gestão · estas OS',
      query: recorte(validar, 'Esperando o solicitante validar'),
    },
    {
      chave: 'naoResolvidas',
      grupo: 'acompanhar',
      valor: naoResolvidas.length,
      rotulo: 'Avaliadas como não resolvidas',
      detalhe: `encerradas; o solicitante disse que não resolveu (últimos ${DIAS_DAS_NAO_RESOLVIDAS} dias)`,
      destino: 'Gestão · estas OS',
      query: recorte(naoResolvidas, 'Avaliadas como não resolvidas'),
    },
    {
      chave: 'suspensas',
      grupo: 'acompanhar',
      valor: placa.suspensas,
      rotulo: 'Suspensas',
      detalhe: 'com motivo e data para rever',
      destino: 'Gestão › Suspensas',
      query: queryDaPlaca('suspensas'),
    },
  ];
  return todos.filter(n => n.valor > 0);
}
