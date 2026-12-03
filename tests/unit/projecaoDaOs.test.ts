import { describe, expect, it } from 'vitest';
import { projetarOsParaPapel, ehDaEquipe } from '../../api/_lib/projecaoDaOs.js';
import { serializeTicketForApi } from '../../api/_lib/tickets.js';
import { placarDasAvaliacoes } from '../../api/_lib/avaliacao.js';
import { suspensaVigente, diasParadaNoEstado } from '../../api/_lib/estadoDaOs.js';
import { hydrateTicket } from '../../src/services/ticketsApi';
import {
  backlogPorEquipe,
  backlogPorEtapa,
  coberturaDaProximaAcao,
  envelhecimentoDaFila,
  esperaDaFila,
  esperaMaisLonga,
  esperaNaEtapaAtual,
  fechadasNoPeriodo,
  filaTravada,
  reguaDosMarcos,
  rotuloDeCategoria,
  tempoDeResolucao,
  urgenciaDaFila,
  volumeAgrupado,
  volumeDoPeriodo,
} from '../../src/views/kpi/calculos';
import { bloqueioParaAvancar } from '../../src/utils/statusChangeGuard';
import { activeSuspension } from '../../src/utils/agenda';
import { lerMarcos } from '../../src/utils/marcos';
import { resumoDoFluxo, serieDeFluxo } from '../../src/utils/fluxoDemandas';
import { getTicketGroupLabel, getTicketRegionLabel, getTicketSiteLabel } from '../../src/utils/ticketTerritory';
import { isTicketOpen } from '../../src/constants/ticketLifecycle';
import { TICKET_STATUS } from '../../src/constants/ticketStatus';
import type { Ticket } from '../../src/types';

/**
 * A OS QUE QUEM NÃO É DA EQUIPE RECEBE — lista de PERMITIDOS (03/12/2026).
 *
 * ⚠️ O MEDO QUE SEGURAVA A LISTA DE PERMITIDOS era esvaziar os Indicadores do Usuario em
 * silêncio: eles leem dezenas de campos da OS, e uma chave esquecida não dá erro — dá
 * número errado. Este arquivo é a trava: calcula tudo o que o Início do solicitante e os
 * Indicadores mostram, uma vez com a OS INTEIRA e outra com a OS PROJETADA, e exige o
 * mesmo resultado. Quem passar a ler um campo novo numa dessas telas e esquecer de
 * liberar em `projecaoDaOs.js` cai aqui.
 *
 * QUEM LÊ CADA CHAVE LIBERADA (levantado no código em 03/12/2026):
 *  - id ............... HomeView (lista do solicitante), KpiView (`idsDoRecorte`,
 *                       `esperaMaisLonga`), AppContext (assinatura da OS)
 *  - trackingToken .... HomeView (botão "Timeline" → `?tracking=`)
 *  - subject .......... HomeView, `esperaMaisLonga`
 *  - requester ........ HomeView (coluna Solicitante)
 *  - status ........... todas as contas (fila, fluxo, placar, suspensa, travada)
 *  - priority ......... HomeView, `urgenciaDaFila`, filtros do KpiView, AppContext
 *  - type, sector, location ... `hydrateTicket` (repara texto); campos de exibição
 *  - time ............. fila e fluxo (idade, período, `tempoDeResolucao`), HomeView
 *  - updatedAt, createdAt, stalledSince ... AppContext (assinatura), `diasParadaNoEstado`
 *  - stageEnteredAt ... `esperaNaEtapaAtual`
 *  - closedAt ......... `fechadasNoPeriodo`, `tempoDeResolucao`, `serieDeFluxo`
 *  - marcos, marcosSemData ... `reguaDosMarcos` via `lerMarcos`
 *  - excludedFromMetrics ..... KpiView (base dos números), `serieDeFluxo`
 *  - waterIssue ....... campo de exibição da OS (bandeira de água); sem texto livre
 *  - region, regionId, sede, siteId ... `ticketTerritory` (filtros e rótulos)
 *  - macroServiceId/Name, serviceCatalogId/Name ... `rotuloDeCategoria`,
 *                       `bloqueioParaAvancar` (travadas)
 *  - assignedTeam ..... `backlogPorEquipe`, filtro de equipe
 *  - guarantee.{startAt,endAt,months,status} ... KpiView (garantias vigentes)
 *  - nextAction.dueAt . `coberturaDaProximaAcao`
 *  - attention.{state,reviewAt} ... `suspensaVigente`, `activeSuspension` (Início e KpiView)
 *  - avaliacao.{resolveu,nota,aspectos,em} ... `placarDasAvaliacoes`
 *  - history: [] ...... nenhuma tela de fora da equipe lê; `hydrateTicket` exige lista
 *
 * O que NÃO entra e é lido em alguma tela: `responsible` (cartão "Sem responsável" do
 * Início, que o solicitante não vê — `HomeView`, `isRequester ? null`) e `viewingBy`
 * (limpeza do "está vendo" no `App.tsx`, que só dispara para quem é da equipe).
 */

const AGORA = new Date();
const dia = 86_400_000;
const em = (dias: number) => new Date(AGORA.getTime() + dias * dia);
const iso = (dias: number) => em(dias).toISOString();

const REGIOES = [
  { id: 'universidade', code: 'UNI', name: 'Universidade', group: 'universidade' },
  { id: 'regiao-sul', code: 'RSU', name: 'Região Sul', group: 'operacao' },
];
const SEDES = [
  { id: 'pql3', code: 'PQL3', name: 'Parquelândia', regionId: 'universidade' },
  { id: 'sul3', code: 'SUL3', name: 'SUL3', regionId: 'regiao-sul' },
];
const CATALOGO = new Map([['coberta-fachada', 'Coberta e fachada'], ['eletrica', 'Elétrica']]);

/** Os campos internos, cada um com uma sentinela. Nenhuma pode sobrar na projeção. */
const INTERNO = {
  requesterEmail: 'SENT-requesterEmail@x.local',
  requesterCcEmails: ['SENT-requesterCc@x.local'],
  directorIds: ['SENT-directorId'],
  directorEmails: ['SENT-directorEmail@x.local'],
  directorCcEmails: ['SENT-directorCc@x.local'],
  assignedEmail: 'SENT-assignedEmail@x.local',
  vendorIds: ['SENT-vendor'],
  responsible: { email: 'SENT-responsible@x.local', name: 'SENT-responsible-nome' },
  viewingBy: { name: 'SENT-viewingBy', at: iso(-1) },
  operationalAttention: { reason: 'SENT-opAttention', dueAt: iso(2), computedAt: iso(-1) },
  attentionOverride: { changedBy: 'SENT-override', dueAt: iso(1), changedAt: iso(-1) },
  lastAuthorization: { quote: 'SENT-quote', email: 'SENT-autorizou@x.local' },
  preliminaryActions: { blockerNotes: 'SENT-blockerNotes', plannedStartAt: iso(3) },
  closureChecklist: { closureNotes: 'SENT-closureNotes', documents: [{ name: 'SENT-doc.pdf' }] },
  executionProgress: { measurementSheetUrl: 'https://SENT-planilha', currentPercent: 40 },
  attachments: [{ id: 'a1', name: 'SENT-anexo.pdf', path: 'attachments/SENT-caminho', driveFileId: 'SENT-drive' }],
  orcamento: { previsto: 'SENT-orcamento' },
  avaliacaoToken: 'SENT-avaliacaoToken',
  avaliacoesAnteriores: [{ nota: 1, comentario: 'SENT-avaliacaoAnterior' }],
  revisaoRespondidaPor: 'SENT-revisao@x.local',
  lastInboundMessageId: 'SENT-inbound-id',
  lastInboundAt: iso(-1),
  campoNovoInterno: 'SENT-campoNovo',
  history: [
    { id: 'h1', type: 'internal', sender: 'Gestora', time: iso(-2), text: 'SENT-nota-interna', visibility: 'internal' },
    { id: 'h2', type: 'internal', channel: 'director', sender: 'Gestora', time: iso(-1), text: 'SENT-diretoria', visibility: 'internal' },
  ],
};

type Bruta = Record<string, unknown>;
function os(id: string, extra: Bruta): Bruta {
  return {
    id,
    trackingToken: `trk_${id}`,
    subject: `Assunto ${id}`,
    requester: 'Solicitante',
    status: TICKET_STATUS.IN_PROGRESS,
    priority: 'Alta',
    type: 'Corretiva',
    sector: 'Manutenção',
    location: 'Bloco B',
    waterIssue: false,
    time: iso(-40),
    updatedAt: iso(-1),
    createdAt: iso(-40),
    stageEnteredAt: iso(-5),
    stalledSince: iso(-4),
    region: 'Universidade',
    regionId: 'universidade',
    sede: 'PQL3',
    siteId: 'pql3',
    macroServiceId: 'coberta-fachada',
    macroServiceName: 'Nome antigo',
    serviceCatalogId: 'pintura',
    serviceCatalogName: 'Pintura',
    assignedTeam: 'Construtora',
    excludedFromMetrics: false,
    marcos: { [TICKET_STATUS.WAITING_TECH_OPINION]: iso(-30), [TICKET_STATUS.IN_PROGRESS]: iso(-5) },
    marcosSemData: [TICKET_STATUS.WAITING_BUDGET],
    nextAction: { what: 'SENT-nextAction-what', dueAt: iso(2), ownerEmail: 'SENT-owner@x.local', createdAt: iso(-1) },
    attention: null,
    ...INTERNO,
    ...extra,
  };
}

/** Uma amostra que exercita cada ramo das contas. */
const BRUTAS: Bruta[] = [
  os('OS-1', {}),
  os('OS-2', { status: TICKET_STATUS.WAITING_TECH_OPINION, serviceCatalogId: '', priority: 'Urgente', assignedTeam: 'Infra' }),
  os('OS-3', { nextAction: { what: 'SENT-x', dueAt: iso(-3) }, time: iso(-70) }),
  os('OS-4', { nextAction: null, time: iso(-10) }),
  os('OS-5', { attention: { state: 'suspensa', reason: 'sem-verba', note: 'SENT-attention-note', reviewAt: iso(9), setBy: 'SENT-setBy' } }),
  os('OS-6', { attention: { state: 'suspensa', reason: 'material', note: 'SENT-attention-note2', reviewAt: iso(-2) } }),
  os('OS-7', {
    status: TICKET_STATUS.CLOSED,
    closedAt: iso(-3),
    guarantee: { startAt: iso(-3), endAt: iso(80), months: 3, status: 'active' },
    marcos: {
      [TICKET_STATUS.WAITING_TECH_OPINION]: iso(-30),
      [TICKET_STATUS.WAITING_BUDGET]: iso(-20),
      [TICKET_STATUS.IN_PROGRESS]: iso(-10),
      [TICKET_STATUS.CLOSED]: iso(-3),
    },
    avaliacao: { resolveu: true, nota: 5, aspectos: { qualidade: 4, prazo: 5, atendimento: 3, organizacao: 4 }, comentario: 'SENT-comentario', em: iso(-2) },
  }),
  os('OS-8', {
    status: TICKET_STATUS.CLOSED,
    closedAt: iso(-6),
    avaliacao: { resolveu: false, nota: 3, aspectos: { prazo: 2 }, comentario: 'SENT-comentario2', em: iso(-5) },
    sede: 'SUL3', siteId: 'sul3', region: 'Região Sul', regionId: 'regiao-sul', macroServiceId: 'eletrica',
  }),
  os('OS-9', { status: TICKET_STATUS.CANCELED, closedAt: iso(-8), guarantee: { startAt: iso(-200), endAt: iso(-10), months: 6, status: 'expired' } }),
  os('OS-10', { excludedFromMetrics: true, status: TICKET_STATUS.NEW, time: iso(-2) }),
  os('OS-11', { status: TICKET_STATUS.NEW, priority: 'Trivial', assignedTeam: 'ManutenÃ§Ã£o', time: iso(-1), stageEnteredAt: null, marcos: undefined }),
  // Classificada: NÃO é travada — sem `serviceCatalogId` viraria.
  os('OS-12', { status: TICKET_STATUS.WAITING_TECH_OPINION }),
  // Cada chave de território sozinha, para nenhuma ser coberta pela vizinha.
  os('OS-13', { siteId: 'pql3', sede: '', regionId: 'universidade', region: '' }),
  os('OS-14', { siteId: null, sede: 'Sede fora do catálogo', regionId: 'regiao-sul', region: '' }),
  os('OS-15', { siteId: null, sede: 'SUL3', regionId: null, region: '' }),
  os('OS-16', { siteId: null, sede: 'Outra fora', regionId: null, region: 'Universidade' }),
];

const serializadas = () => BRUTAS.map(bruta => serializeTicketForApi(bruta));
const inteiras = (): Ticket[] => serializadas().map(t => hydrateTicket(t as never));
const projetadas = (role: unknown): Ticket[] =>
  serializadas().map(t => hydrateTicket(projetarOsParaPapel(t, role) as never));

/** Tudo o que o Início do solicitante e os Indicadores mostram, num objeto só. */
function oQueAsTelasMostram(tickets: Ticket[]) {
  const inicio = em(-60);
  const fim = AGORA;
  const base = tickets.filter(t => !t.excludedFromMetrics && !suspensaVigente(t, AGORA));
  const fechadas = fechadasNoPeriodo(base, inicio, fim);
  const concluidas = fechadas.filter(t => t.status === TICKET_STATUS.CLOSED);
  const serie = serieDeFluxo(tickets, { inicio, fim });
  return {
    // Início (ramo do solicitante)
    abertas: tickets.filter(t => isTicketOpen(t.status)).map(t => [t.id, t.subject, t.requester, t.priority, t.status, t.time.getTime(), t.trackingToken]),
    encerradas: tickets.filter(t => !isTicketOpen(t.status)).map(t => [t.id, t.subject, t.requester, t.status, t.time.getTime(), t.trackingToken]),
    rotulos: tickets.map(t => [getTicketSiteLabel(t, SEDES), getTicketRegionLabel(t, REGIOES, SEDES), getTicketGroupLabel(t, REGIOES, SEDES)]),
    suspensasDoInicio: tickets.filter(t => suspensaVigente(t, AGORA)).length,
    travadasDoInicio: base.filter(t => isTicketOpen(t.status) && bloqueioParaAvancar(t)).length,
    // Indicadores
    backlogPorEtapa: backlogPorEtapa(base),
    esperaNaEtapaAtual: esperaNaEtapaAtual(base, AGORA),
    envelhecimento: envelhecimentoDaFila(base, AGORA),
    backlogPorEquipe: backlogPorEquipe(base),
    urgencia: urgenciaDaFila(base),
    esperaMaisLonga: esperaMaisLonga(base, AGORA),
    volume: volumeDoPeriodo(base),
    porSede: volumeAgrupado(base, t => getTicketSiteLabel(t, SEDES)),
    porCategoria: volumeAgrupado(base, t => rotuloDeCategoria(t, CATALOGO)),
    fechadas: fechadas.map(t => t.id),
    tempoDeResolucao: tempoDeResolucao(fechadas),
    cobertura: coberturaDaProximaAcao(base, AGORA),
    travadas: filaTravada(base, bloqueioParaAvancar),
    espera: esperaDaFila(base, activeSuspension, AGORA),
    suspensasNoRecorte: tickets.filter(t => !t.excludedFromMetrics && suspensaVigente(t, AGORA)).length,
    regua: reguaDosMarcos(concluidas, lerMarcos),
    marcosDeCadaOs: tickets.map(lerMarcos),
    placar: placarDasAvaliacoes(fechadas),
    garantias: base.filter(t => t.status === TICKET_STATUS.CLOSED && t.guarantee?.endAt instanceof Date && t.guarantee.endAt.getTime() >= AGORA.getTime()).length,
    fluxo: serie.map(p => [p.chave, p.abertas, p.encerradas, p.canceladas, p.saidas, p.pendencias]),
    resumoDoFluxo: resumoDoFluxo(serie),
    diasParada: tickets.map(t => diasParadaNoEstado(t, AGORA)),
  };
}

describe('os indicadores do Usuario não mudam com a projeção', () => {
  it('a amostra exercita cada ramo (senão o "igual" seria igual por estar vazio)', () => {
    const r = oQueAsTelasMostram(inteiras());
    expect(r.placar.avaliadas).toBe(2);
    expect(r.placar.aspectos.every(a => a.respostas > 0)).toBe(true);
    expect(r.cobertura.comData).toBeGreaterThan(0);
    expect(r.cobertura.vencidas).toBeGreaterThan(0);
    expect(r.cobertura.semData).toBeGreaterThan(0);
    expect(r.travadas.travadas).toBe(1);
    expect(r.suspensasDoInicio).toBe(1);
    expect(r.garantias).toBe(1);
    expect(r.regua.marcos.some(m => m.registradas > 0)).toBe(true);
    expect(r.regua.intervalos.some(i => i.amostra > 0)).toBe(true);
    expect(r.tempoDeResolucao.amostra).toBeGreaterThan(0);
    expect(r.porCategoria.map(g => g.name)).toContain('Coberta e fachada');
    expect(r.porSede.map(g => g.name)).toEqual(expect.arrayContaining(['PQL3', 'SUL3']));
    expect(r.fluxo.some(p => p.slice(1).some(n => Number(n) > 0))).toBe(true);
  });

  it('OS inteira e OS projetada dão os MESMOS números em todas as contas', () => {
    expect(oQueAsTelasMostram(projetadas('Usuario'))).toEqual(oQueAsTelasMostram(inteiras()));
  });
});

describe('o que sai para quem não é da equipe', () => {
  const sentinelas = (valor: unknown) => (JSON.stringify(valor).match(/SENT-[A-Za-z0-9-]+/g) || []);

  it.each(['Usuario', 'usuario', 'USUARIO', 'Gestor de OS', 'Financeiro', 'admin', '', null, undefined])(
    'papel %s: nenhuma sentinela de campo interno, `history: []`',
    role => {
      for (const t of serializadas()) {
        const p = projetarOsParaPapel(t, role);
        expect(sentinelas(p)).toEqual([]);
        expect(p.history).toEqual([]);
      }
    }
  );

  it('as chaves de cima e de dentro são exatamente as liberadas', () => {
    const p = projetarOsParaPapel(serializeTicketForApi(BRUTAS[6]), 'Usuario');
    expect(Object.keys(p).sort()).toEqual([
      'assignedTeam', 'attention', 'avaliacao', 'closedAt', 'createdAt', 'excludedFromMetrics',
      'guarantee', 'history', 'id', 'location', 'macroServiceId', 'macroServiceName', 'marcos',
      'marcosSemData', 'nextAction', 'priority', 'region', 'regionId', 'requester',
      'sector', 'sede', 'serviceCatalogId', 'serviceCatalogName', 'siteId', 'stageEnteredAt',
      'stalledSince', 'status', 'subject', 'time', 'trackingToken', 'type', 'updatedAt', 'waterIssue',
    ].sort());
    expect(Object.keys(p.nextAction)).toEqual(['dueAt']);
    expect(p.attention).toBeNull();
    expect(Object.keys(p.avaliacao).sort()).toEqual(['aspectos', 'em', 'nota', 'resolveu']);
    expect(p.avaliacao).toEqual({ resolveu: true, nota: 5, aspectos: { qualidade: 4, prazo: 5, atendimento: 3, organizacao: 4 }, em: expect.any(String) });
    const suspensa = projetarOsParaPapel(serializeTicketForApi(BRUTAS[4]), 'Usuario');
    expect(suspensa.attention).toEqual({ state: 'suspensa', reviewAt: expect.any(String) });
  });

  it('objeto aninhado que não é objeto vira null (não passa cru)', () => {
    const p = projetarOsParaPapel({ id: 'X', nextAction: 'SENT-texto-solto', attention: ['SENT-lista'] }, 'Usuario');
    expect(p.nextAction).toBeNull();
    expect(p.attention).toBeNull();
    expect(sentinelas(p)).toEqual([]);
  });

  it('campo ausente continua ausente (o front distingue ausente de null)', () => {
    const p = projetarOsParaPapel({ id: 'X' }, 'Usuario');
    expect(p).toEqual({ id: 'X', history: [] });
  });
});

describe('a equipe recebe a OS inteira', () => {
  it.each(['Admin', 'Gestor', 'Diretor'])('%s recebe o mesmo objeto, sentinelas e tudo', role => {
    for (const t of serializadas()) {
      expect(projetarOsParaPapel(t, role)).toBe(t);
    }
  });

  it('ehDaEquipe é exato: sem caixa trocada, sem espaço', () => {
    expect(['Admin', 'Gestor', 'Diretor'].every(ehDaEquipe)).toBe(true);
    expect(['admin', 'GESTOR', 'Diretor ', 'Usuario', 'Gestor de OS', '', null, undefined].some(ehDaEquipe)).toBe(false);
  });
});
