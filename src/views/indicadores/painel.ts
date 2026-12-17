import type { CatalogRegion, CatalogSite } from '../../services/catalogApi';
import type { Ticket } from '../../types';
import { ORDEM_DAS_ETAPAS, etapaDe } from '../../../api/_lib/etapas.js';
import { suspensaVigente } from '../../../api/_lib/estadoDaOs.js';
import { placarDasAvaliacoes } from '../../../api/_lib/avaliacao.js';
import { TICKET_STATUS } from '../../constants/ticketStatus';
import { isTicketOpen } from '../../constants/ticketLifecycle';
import { bloqueioParaAvancar } from '../../utils/statusChangeGuard';
import { lerMarcos } from '../../utils/marcos';
import { osConcluida } from '../financeiro/orcamento';
import { recurrentPlaces, type RecurrentPlace } from '../../utils/placeTags';
import { repairMojibake } from '../../utils/text';
import { getTicketGroupLabel, getTicketRegionLabel, getTicketSiteLabel } from '../../utils/ticketTerritory';
import { granularidadeSugerida, serieDeFluxo, type Granularidade, type PontoDeFluxo } from '../../utils/fluxoDemandas';
import {
  FAIXAS_DE_IDADE,
  backlogPorEquipe,
  backlogPorEtapa,
  coberturaDaProximaAcao,
  diasEntre,
  envelhecimentoDaFila,
  equipeDoTicket,
  esperaMaisLonga,
  esperaNaEtapaAtual,
  filaTravada,
  reguaDosMarcos,
  rotuloDeCategoria,
  tempoDeResolucao,
  urgenciaDaFila,
  volumeAgrupado,
  volumeDoPeriodo,
  type EsperaNaEtapa,
  type Fatia,
  type ReguaDosMarcos,
  type TempoDeResolucao,
  type VolumeAgrupado,
  type VolumeDoPeriodo,
} from '../kpi/calculos';
import { janelaDoPeriodo, mesesEmOrdem, type JanelaDoPeriodo, type Periodo } from './periodo';

/**
 * AS CONTAS DOS INDICADORES (F3.10), com AS OS DE CADA NÚMERO.
 *
 * ⚠️ OS NÚMEROS CONTINUAM SAINDO DE `kpi/calculos.ts` (decisão do dono: os mesmos números
 * de hoje, sem campo novo). O que este arquivo acrescenta são as LISTAS de OS de cada
 * número e de cada barra, para o clique abrir essas OS na Gestão. Cada lista é montada
 * pela mesma regra do número ao lado; `tests/unit/indicadoresPainel.test.ts` confere
 * que o tamanho de cada lista é o número que a tela mostra. Número e lista que
 * discordam seriam o clique abrindo outra coisa.
 *
 * As três bases de antes ficam: ABERTAS NO PERÍODO (data de abertura), FILA AGORA (sem
 * corte de data) e SAÍRAM NO PERÍODO (data de fechamento). Suspensas vigentes e OS de
 * teste ficam fora de todas.
 */

export const CHAVES_DOS_FILTROS = ['grupo', 'regiao', 'sede', 'etapa', 'urgencia', 'equipe'] as const;
export type ChaveDoFiltro = (typeof CHAVES_DOS_FILTROS)[number];
/** Todo filtro é de múltipla escolha (regra do dono, 15/12). Lista vazia = todos. */
export type FiltrosDoPainel = Record<ChaveDoFiltro, string[]>;
export const filtrosVazios = (): FiltrosDoPainel => ({ grupo: [], regiao: [], sede: [], etapa: [], urgencia: [], equipe: [] });

/** Severidade, para ordenar o filtro de urgência. `Moderado` fica porque o formulário o oferece. */
const ORDEM_DAS_URGENCIAS = ['Urgente', 'Alta', 'Moderado', 'Trivial'];

/** As etapas que a "decisão operacional" conta — os mesmos quatro status da tela antiga. */
const STATUS_DA_DECISAO: string[] = [
  TICKET_STATUS.NEW,
  TICKET_STATUS.WAITING_TECH_OPINION,
  TICKET_STATUS.WAITING_BUDGET,
  TICKET_STATUS.WAITING_BUDGET_APPROVAL,
];

export interface Opcao {
  valor: string;
  /** Quantas OS abertas no período têm esse valor. */
  conta: number;
}

export type ComIds<T> = T & { ids: string[] };

export interface PontoDoFluxo extends PontoDeFluxo {
  /** Abertas e saídas DESTE balde que caem no período (os meses marcados, ou a janela). */
  abertasNoPeriodo: number;
  saidasNoPeriodo: number;
  saldoNoPeriodo: number;
  /** O balde encosta em algum mês marcado? Com meses salteados, o do meio não. */
  dentro: boolean;
}

export interface Painel {
  janela: JanelaDoPeriodo;
  granularidade: Granularidade;
  /** Anos que têm OS, para a navegação do seletor de mês. */
  anos: number[];
  opcoes: Record<ChaveDoFiltro, Opcao[]>;
  /** O que está marcado E ainda é opção. A tela poda o que sobrou. */
  efetivos: FiltrosDoPainel;
  fila: {
    abertas: string[];
    travadas: { total: number; ids: string[]; motivos: ComIds<Fatia>[] };
    proxima: { comData: number; total: number; vencidas: number; idsComData: string[]; idsVencidas: string[] };
    espera: { id: string; subject: string; dias: number } | null;
    urgentes: string[];
    execucao: string[];
    validacao: string[];
    suspensas: string[];
    equipes: { itens: ComIds<Fatia>[]; todas: ComIds<Fatia>[]; total: number; ocultos: number };
    urgencia: ComIds<Fatia>[];
    etapas: ComIds<Fatia>[];
    esperaNaEtapa: ComIds<EsperaNaEtapa>[];
    idade: ComIds<Fatia>[];
  };
  periodo: {
    abertas: string[];
    volume: VolumeDoPeriodo;
    decisao: string[];
    saidas: string[];
    resolucao: TempoDeResolucao;
    avaliacao: ReturnType<typeof placarDasAvaliacoes> & { idsAvaliadas: string[]; idsNaoResolveram: string[] };
    porSede: ComIds<VolumeAgrupado>[];
    porCategoria: ComIds<VolumeAgrupado>[];
    regua: ReguaDosMarcos;
    /**
     * LOCAIS COM REPETIÇÃO (F3.12, a "Reincidência" da Gestão antiga): lugares com mais de
     * uma OS entre as ABERTAS NO PERÍODO, pela mesma regra de lá (`recurrentPlaces`). `agua`
     * é o "só goteira": a conta refeita só com as OS de goteira, e não um filtro da outra.
     */
    reincidencia: { todos: RecurrentPlace[]; agua: RecurrentPlace[] };
    /**
     * CONCLUÍDAS NO PERÍODO (17/12): as saídas que não foram cancelamento, pela data de
     * conclusão. É a base do bloco Financeiro (`financeiro.ts`); vão as OS, e não os ids,
     * porque o bloco lê o orçamento de cada uma.
     */
    concluidas: Ticket[];
  };
  fluxo: {
    pontos: PontoDoFluxo[];
    /** Só os baldes do período: o "Ganhou ou perdeu". */
    doPeriodo: PontoDoFluxo[];
    abertas: number;
    saidas: number;
    saldo: number;
    filaNoInicio: number;
    filaNoFim: number;
  };
  /** O PDF gerencial: mensal, no formato que o servidor espera. */
  tendenciaMensal: Array<{ name: string; abertas: number; encerradas: number }>;
}

export interface EntradaDoPainel {
  todas: Ticket[];
  agora: Date;
  periodo: Periodo;
  filtros: FiltrosDoPainel;
  regions: CatalogRegion[];
  sites: CatalogSite[];
  nomesDeMacroservico: Map<string, string>;
}

const unicos = (valores: string[]) =>
  [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

function agruparIds(tickets: Ticket[], chave: (ticket: Ticket) => string | null): Map<string, string[]> {
  const mapa = new Map<string, string[]>();
  for (const ticket of tickets) {
    const k = chave(ticket);
    if (k === null) continue;
    const lista = mapa.get(k);
    if (lista) lista.push(ticket.id);
    else mapa.set(k, [ticket.id]);
  }
  return mapa;
}

const comIds = <T extends { name: string }>(itens: T[], ids: Map<string, string[]>): ComIds<T>[] =>
  itens.map(item => ({ ...item, ids: ids.get(item.name) || [] }));

const data = (valor: unknown): Date | null => {
  if (!valor) return null;
  const d = valor instanceof Date ? valor : new Date(valor as string);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function calcularPainel(entrada: EntradaDoPainel): Painel {
  const { todas, agora, periodo, filtros, regions, sites, nomesDeMacroservico } = entrada;

  // A base de TODO número: sem OS de teste e sem suspensa vigente (decisão de 26/10/2026).
  const tickets = todas.filter(ticket => !ticket.excludedFromMetrics && !suspensaVigente(ticket, agora));

  // A data mais recente (abertura ou fechamento) ancora "12 meses"; os anos guiam o seletor.
  const datas: Date[] = [];
  for (const ticket of tickets) {
    const aberta = data(ticket.time);
    if (aberta) datas.push(aberta);
    const fechada = data(ticket.closedAt);
    if (fechada) datas.push(fechada);
  }
  const ultimaData = datas.length ? new Date(Math.max(...datas.map(d => d.getTime()))) : agora;
  const anos = [...new Set(datas.map(d => d.getFullYear()))].sort((a, b) => b - a);
  if (!anos.length) anos.push(agora.getFullYear());

  const janela = janelaDoPeriodo(periodo, agora, ultimaData);
  const { noPeriodo } = janela;
  const doPeriodo = tickets.filter(ticket => noPeriodo(ticket.time));

  // ── Filtros em cascata ────────────────────────────────────────────────────────
  const grupoDe = (t: Ticket) => getTicketGroupLabel(t, regions, sites);
  const regiaoDe = (t: Ticket) => getTicketRegionLabel(t, regions, sites);
  const sedeDe = (t: Ticket) => getTicketSiteLabel(t, sites);
  const etapaDaOs = (t: Ticket) => etapaDe(String(t.status));
  const equipeDe = (t: Ticket) => repairMojibake(t.assignedTeam || '');
  const tem = (marcados: string[], valor: string) => marcados.length === 0 || marcados.includes(valor);
  const podar = (marcados: string[], ops: string[]) => marcados.filter(v => ops.includes(v));

  /*
   * ⚠️ O RECUO SAI DAS OS, NÃO DO CATÁLOGO (herdado da tela antiga, agora também na sede).
   * Existe para o filtro não ficar vazio num período sem OS. Lendo o catálogo, oferecia
   * sedes que a pessoa não acessa. `todas` já vem recortada pelo servidor.
   */
  const recuo = (filtro: (t: Ticket) => boolean) => {
    const doRecorte = doPeriodo.filter(filtro);
    return doRecorte.length ? doRecorte : tickets.filter(filtro);
  };
  const opGrupo = unicos(recuo(() => true).map(grupoDe));
  const grupo = podar(filtros.grupo, opGrupo);
  const doGrupo = (t: Ticket) => tem(grupo, grupoDe(t));
  const opRegiao = unicos(recuo(doGrupo).map(regiaoDe));
  const regiao = podar(filtros.regiao, opRegiao);
  const daRegiao = (t: Ticket) => doGrupo(t) && tem(regiao, regiaoDe(t));
  const opSede = unicos(recuo(daRegiao).map(sedeDe));
  const sede = podar(filtros.sede, opSede);

  // Etapa, urgência e equipe: as que aparecem nas OS abertas no período, como antes.
  const etapasPresentes = new Set(doPeriodo.map(etapaDaOs).filter(Boolean));
  const opEtapa = [
    ...(ORDEM_DAS_ETAPAS as string[]).filter(e => etapasPresentes.has(e)),
    ...[...etapasPresentes].filter(e => !(ORDEM_DAS_ETAPAS as string[]).includes(e)).sort((a, b) => a.localeCompare(b, 'pt-BR')),
  ];
  const urgenciasPresentes = unicos(doPeriodo.map(t => t.priority || ''));
  const opUrgencia = [
    ...ORDEM_DAS_URGENCIAS.filter(u => urgenciasPresentes.includes(u)),
    ...urgenciasPresentes.filter(u => !ORDEM_DAS_URGENCIAS.includes(u)),
  ];
  const opEquipe = unicos(doPeriodo.map(equipeDe));
  const etapa = podar(filtros.etapa, opEtapa);
  const urgencia = podar(filtros.urgencia, opUrgencia);
  const equipe = podar(filtros.equipe, opEquipe);
  const efetivos: FiltrosDoPainel = { grupo, regiao, sede, etapa, urgencia, equipe };

  const contar = (de: (t: Ticket) => string, ops: string[]): Opcao[] => {
    const conta = new Map<string, number>();
    for (const t of doPeriodo) conta.set(de(t), (conta.get(de(t)) || 0) + 1);
    return ops.map(valor => ({ valor, conta: conta.get(valor) || 0 }));
  };
  const opcoes: Record<ChaveDoFiltro, Opcao[]> = {
    grupo: contar(grupoDe, opGrupo),
    regiao: contar(regiaoDe, opRegiao),
    sede: contar(sedeDe, opSede),
    etapa: contar(etapaDaOs, opEtapa),
    urgencia: contar(t => t.priority || '', opUrgencia),
    equipe: contar(equipeDe, opEquipe),
  };

  /** Os filtros de recorte, sem o período (cada quadro aplica o seu). */
  const passa = (t: Ticket, semEtapa = false) =>
    daRegiao(t) &&
    tem(sede, sedeDe(t)) &&
    (semEtapa || tem(etapa, etapaDaOs(t))) &&
    tem(urgencia, t.priority || '') &&
    tem(equipe, equipeDe(t));

  const periodoF = doPeriodo.filter(t => passa(t));
  const daFila = tickets.filter(t => passa(t));
  const abertasDaFila = daFila.filter(t => isTicketOpen(t.status));
  // ⚠️ SAÍRAM NO PERÍODO pela MESMA regra de "no período": com meses salteados, a OS
  // fechada em novembro não entra (decisão do dono, 15/12). Cancelada entra: também sai.
  const saidas = daFila.filter(t => {
    const fechada = data(t.closedAt);
    return Boolean(fechada) && noPeriodo(fechada as Date);
  });

  // ── Fila agora ───────────────────────────────────────────────────────────────
  const travadas = filaTravada(daFila, bloqueioParaAvancar);
  const idsTravadas = agruparIds(abertasDaFila, t => bloqueioParaAvancar(t)?.motivo ?? null);
  const proxima = coberturaDaProximaAcao(daFila, agora);
  const dueDe = (t: Ticket) => {
    const quando = t.nextAction?.dueAt;
    return quando instanceof Date && !Number.isNaN(quando.getTime()) ? quando : null;
  };
  const comData = abertasDaFila.filter(t => dueDe(t));
  const espera = esperaMaisLonga(daFila, agora);

  const equipesCortadas = backlogPorEquipe(daFila);
  const idsPorEquipe = agruparIds(abertasDaFila, equipeDoTicket);
  // A lista inteira para a tabela, na MESMA ordem do gráfico (que corta em 8).
  const todasAsEquipes = [...idsPorEquipe.entries()]
    .map(([name, ids]) => ({ name, total: ids.length, ids }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'));

  const idsPorEtapa = agruparIds(abertasDaFila, t => etapaDaOs(t) || 'Sem etapa');
  const etapas = comIds(backlogPorEtapa(daFila), idsPorEtapa);
  const idsPorFaixa = new Map(
    FAIXAS_DE_IDADE.map(faixa => [
      faixa.name,
      abertasDaFila
        .filter(t => {
          const idade = Math.floor(diasEntre(t.time, agora));
          return idade >= faixa.min && idade <= faixa.max;
        })
        .map(t => t.id),
    ])
  );
  const esperaNaEtapa = esperaNaEtapaAtual(daFila, agora).map(item => ({ ...item, ids: idsPorEtapa.get(item.name) || [] }));

  const fila: Painel['fila'] = {
    abertas: abertasDaFila.map(t => t.id),
    travadas: {
      total: travadas.travadas,
      ids: abertasDaFila.filter(t => bloqueioParaAvancar(t)).map(t => t.id),
      motivos: comIds(travadas.motivos, idsTravadas),
    },
    proxima: {
      comData: proxima.comData,
      total: proxima.total,
      vencidas: proxima.vencidas,
      idsComData: comData.map(t => t.id),
      idsVencidas: comData.filter(t => (dueDe(t) as Date).getTime() < agora.getTime()).map(t => t.id),
    },
    espera,
    urgentes: abertasDaFila.filter(t => t.priority === 'Urgente' || t.priority === 'Alta').map(t => t.id),
    execucao: idsPorEtapa.get('Em execução') || [],
    validacao: daFila.filter(t => t.status === TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL).map(t => t.id),
    suspensas: todas
      .filter(t => !t.excludedFromMetrics && suspensaVigente(t, agora) && passa(t))
      .map(t => t.id),
    equipes: {
      itens: comIds(equipesCortadas.itens, idsPorEquipe),
      todas: todasAsEquipes,
      total: equipesCortadas.total,
      ocultos: equipesCortadas.ocultos,
    },
    urgencia: comIds(urgenciaDaFila(daFila), agruparIds(abertasDaFila, t => t.priority || 'Não definida')),
    etapas,
    esperaNaEtapa,
    idade: comIds(envelhecimentoDaFila(daFila, agora), idsPorFaixa),
  };

  // ── No período ───────────────────────────────────────────────────────────────
  const avaliacao = placarDasAvaliacoes(saidas);
  const avaliadas = saidas.filter(t => t.status === TICKET_STATUS.CLOSED && typeof t.avaliacao?.resolveu === 'boolean');
  const categoriaDe = (t: Ticket) => rotuloDeCategoria(t, nomesDeMacroservico);
  const periodoCalc: Painel['periodo'] = {
    abertas: periodoF.map(t => t.id),
    volume: volumeDoPeriodo(periodoF),
    decisao: periodoF.filter(t => STATUS_DA_DECISAO.includes(String(t.status))).map(t => t.id),
    saidas: saidas.map(t => t.id),
    resolucao: tempoDeResolucao(saidas),
    avaliacao: {
      ...avaliacao,
      idsAvaliadas: avaliadas.map(t => t.id),
      idsNaoResolveram: avaliadas.filter(t => !t.avaliacao?.resolveu).map(t => t.id),
    },
    porSede: comIds(volumeAgrupado(periodoF, sedeDe), agruparIds(periodoF, sedeDe)),
    porCategoria: comIds(volumeAgrupado(periodoF, categoriaDe), agruparIds(periodoF, categoriaDe)),
    regua: reguaDosMarcos(saidas, lerMarcos),
    reincidencia: { todos: recurrentPlaces(periodoF), agua: recurrentPlaces(periodoF.filter(t => t.waterIssue)) },
    concluidas: saidas.filter(t => osConcluida(t.status)),
  };

  // ── Fluxo ────────────────────────────────────────────────────────────────────
  // A base: os filtros MENOS etapa (etapa é estado de hoje; o gráfico é histórico) e
  // sem corte de data (o estoque carrega o que veio antes da janela).
  const doEscopo = tickets.filter(t => passa(t, true));
  const granularidade = granularidadeSugerida(janela.inicio, janela.fim);
  const serie = serieDeFluxo(doEscopo, { inicio: janela.inicio, fim: janela.fim, granularidade });
  const marcados = periodo.modo === 'meses' ? new Set(mesesEmOrdem(periodo)) : null;
  const encosta = (p: PontoDeFluxo) => {
    if (!marcados) return true;
    for (let d = new Date(p.inicio.getFullYear(), p.inicio.getMonth(), 1); d <= p.fim; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      if (marcados.has(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)) return true;
    }
    return false;
  };
  /*
   * ⚠️ O "NO PERÍODO" DO FLUXO É CONTADO NA OS, NÃO NO BALDE. A semana que começa no dia
   * 31 de agosto traz dias de agosto para dentro de "setembro", e os 30 dias começam numa
   * quarta. A frase e o "Ganhou ou perdeu" contavam o balde inteiro e discordavam do
   * "Abertas no período" logo acima, que conta a OS. Agora os três contam a OS.
   */
  const pontos: PontoDoFluxo[] = serie.map(p => {
    const dentroDoBalde = (d: Date | null) => Boolean(d) && (d as Date) >= p.inicio && (d as Date) <= p.fim && noPeriodo(d as Date);
    const abertasNoPeriodo = doEscopo.filter(t => dentroDoBalde(data(t.time))).length;
    const saidasNoPeriodo = doEscopo.filter(t => dentroDoBalde(data(t.closedAt))).length;
    return { ...p, abertasNoPeriodo, saidasNoPeriodo, saldoNoPeriodo: abertasNoPeriodo - saidasNoPeriodo, dentro: encosta(p) };
  });
  const abertasNoPeriodo = doEscopo.filter(t => noPeriodo(t.time)).length;
  const saidasNoPeriodo = doEscopo.filter(t => {
    const fechada = data(t.closedAt);
    return Boolean(fechada) && noPeriodo(fechada as Date);
  }).length;
  const naFilaEm = (corte: number) =>
    doEscopo.filter(t => {
      const aberta = data(t.time);
      if (!aberta || aberta.getTime() > corte) return false;
      const fechada = data(t.closedAt);
      return !fechada || fechada.getTime() > corte;
    }).length;
  const fluxo: Painel['fluxo'] = {
    pontos,
    doPeriodo: pontos.filter(p => p.dentro),
    abertas: abertasNoPeriodo,
    saidas: saidasNoPeriodo,
    saldo: abertasNoPeriodo - saidasNoPeriodo,
    filaNoInicio: naFilaEm(janela.inicio.getTime() - 1),
    filaNoFim: naFilaEm(Math.min(janela.fim.getTime(), agora.getTime())),
  };

  /*
   * O PDF continua mensal e no formato de antes, mas conta pela MESMA regra da tela (decisão
   * do dono, 16/12): o mês da ponta só leva o que cai no período. O balde inteiro punha no
   * papel o começo do mês que os 30 dias não cobrem — medido pelo auditor: 47 no PDF contra
   * 27 na tela em 30 dias; 189 contra 174 em 6 meses. Com meses marcados, só eles.
   * `encerradas` são as saídas que não foram cancelamento, como no balde de `serieDeFluxo`.
   */
  const noMes = (p: PontoDeFluxo, d: Date | null) => Boolean(d) && (d as Date) >= p.inicio && (d as Date) <= p.fim && noPeriodo(d as Date);
  const tendenciaMensal = serieDeFluxo(doEscopo, { inicio: janela.inicio, fim: janela.fim, granularidade: 'mes' })
    .filter(p => !marcados || marcados.has(p.chave))
    .map(p => ({
      name: p.rotulo,
      abertas: doEscopo.filter(t => noMes(p, data(t.time))).length,
      encerradas: doEscopo.filter(t => t.status !== 'Cancelada' && noMes(p, data(t.closedAt))).length,
    }));

  return { janela, granularidade, anos, opcoes, efetivos, fila, periodo: periodoCalc, fluxo, tendenciaMensal };
}

