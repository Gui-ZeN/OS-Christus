import { suspensaVigente } from '../../../api/_lib/estadoDaOs.js';
import { TICKET_STATUS } from '../../constants/ticketStatus';
import { isTicketOpen } from '../../constants/ticketLifecycle';
import type { Ticket } from '../../types';
import { dayKey } from '../../utils/agenda';
import { coerceDate } from '../../utils/date';
import { getPublicStatusLabel } from '../../utils/etapaPublica';
import { normalizeText, repairMojibake } from '../../utils/text';

/**
 * AS REGRAS DE "MINHAS SOLICITAÇÕES" (F3.11), fora da tela para terem teste.
 * Protótipo aprovado: `.impeccable/prototipo/minhas-solicitacoes.html` (16/12/2026).
 */

const FUSO = 'America/Fortaleza';

const dataOuNull = (valor: unknown) => {
  if (!valor) return null;
  const data = coerceDate(valor, new Date(NaN));
  return Number.isNaN(data.getTime()) ? null : data;
};

type CamposDoLink = Pick<Ticket, 'id' | 'minha' | 'trackingToken' | 'status' | 'closedAt' | 'stageEnteredAt' | 'updatedAt'>;

/**
 * ⚠️ ESPELHO DE `api/_lib/validadeDoAcompanhamento.js` (`DIAS_DEPOIS_DE_FECHAR` e
 * `acompanhamentoExpirado`). Não dá para importar: aquele módulo puxa `dates.js`, que puxa
 * `firebase-admin` (barrado por `tests/unit/frontSemCodigoDeServidor.test.ts`). Quem mudar
 * a regra lá muda aqui: `tests/unit/minhasSolicitacoes.test.ts` compara os dois.
 *
 * O link `?tracking=` vence 30 dias depois de a OS encerrar: o servidor responde 410
 * (`api/tickets.js`, antes do `podeAvaliar`). Sem isto a faixa pedia uma avaliação
 * impossível e o botão abria um link vencido (auditor, F3.11).
 *
 * A data do servidor é `closedRegisteredAt`, que não vem na projeção do Usuario; aqui é
 * `closedAt` (a data informada, igual ou ANTERIOR ao registro). Na divergência a tela vence
 * antes do servidor: o pior caso é "Ver (só leitura)" onde ainda dava para agir, nunca um
 * link que responde 410.
 */
export const DIAS_DEPOIS_DE_FECHAR = 30;

export function acompanhamentoVencido(ticket: Omit<CamposDoLink, 'id' | 'minha' | 'trackingToken'>, agora: Date) {
  if (isTicketOpen(ticket.status)) return false;
  const fechouEm = dataOuNull(ticket.closedAt) || dataOuNull(ticket.stageEnteredAt) || dataOuNull(ticket.updatedAt);
  if (!fechouEm) return true;
  return agora.getTime() > fechouEm.getTime() + DIAS_DEPOIS_DE_FECHAR * 86_400_000;
}

/**
 * ⚠️ SÓ A OS QUE A PESSOA ABRIU VAI COM A CHAVE (A5, 04/12/2026). O link `?tracking=`
 * deixa validar, mandar mensagem e avaliar; o servidor só manda a chave nas OS em que
 * `minha` é true. Sem chave não há o que abrir, mesmo com `minha`: abre só leitura.
 * Com a chave vencida (encerrada há mais de 30 dias), também: abre pela leitura com login.
 */
export const podeAgirNaOs = (ticket: Omit<CamposDoLink, 'id'>, agora: Date) =>
  Boolean(ticket.minha && ticket.trackingToken) && !acompanhamentoVencido(ticket, agora);

export function urlDoAcompanhamento(ticket: CamposDoLink, agora: Date) {
  return podeAgirNaOs(ticket, agora)
    ? `/?tracking=${encodeURIComponent(ticket.trackingToken)}`
    : `/?acompanhar=${encodeURIComponent(ticket.id)}`;
}

export const estaEncerrada = (ticket: Pick<Ticket, 'status'>) => !isTicketOpen(ticket.status);

export type Pedido = 'validar' | 'avaliar';

/**
 * O QUE SÓ ELE PODE FAZER ("Precisa de você"). A OS do colega nunca entra: quem valida
 * e avalia é quem abriu. Cancelada não pede avaliação. Exige a chave VÁLIDA
 * (`podeAgirNaOs`): sem ela, ou vencida, o botão abriria a leitura, onde não há o que
 * validar nem avaliar.
 */
export function pedidoDe(ticket: Ticket, agora: Date): Pedido | null {
  if (!podeAgirNaOs(ticket, agora)) return null;
  const status = repairMojibake(ticket.status);
  if (status === TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL) return 'validar';
  if (status === TICKET_STATUS.CLOSED && !ticket.avaliacao) return 'avaliar';
  return null;
}

/**
 * DESDE QUANDO A OS ESTÁ ONDE ESTÁ: a entrada na etapa (`stageEnteredAt`); encerrada,
 * o fechamento (`closedAt`).
 *
 * ⚠️ NUNCA `time` (a abertura). A tela antiga chamava a abertura de "Atualizado", e uma
 * OS aberta há três meses que mudou de etapa ontem parecia esquecida. Sem o carimbo, a
 * tela diz que não sabe ("—") em vez de inventar.
 */
export function desdeDe(ticket: Ticket): Date | null {
  return dataOuNull(estaEncerrada(ticket) ? ticket.closedAt : ticket.stageEnteredAt);
}

const ms = (data: Date | null) => (data ? data.getTime() : null);

/**
 * A ORDEM DA LISTA: abertas, paradas há mais tempo primeiro; depois as encerradas, as
 * mais recentes primeiro. Sem data vai para o fim do seu grupo.
 */
export function ordenar(tickets: Ticket[]): Ticket[] {
  const comData = tickets.map(ticket => ({ ticket, quando: ms(desdeDe(ticket)), fim: estaEncerrada(ticket) }));
  return comData
    .sort((a, b) => {
      if (a.fim !== b.fim) return a.fim ? 1 : -1;
      if (a.quando === null || b.quando === null) return a.quando === b.quando ? 0 : a.quando === null ? 1 : -1;
      return a.fim ? b.quando - a.quando : a.quando - b.quando;
    })
    .map(item => item.ticket);
}

/** A faixa "Precisa de você": validar antes de avaliar; dentro de cada um, o mais antigo antes. */
export function faixaDoSolicitante(tickets: Ticket[], agora: Date): Array<{ ticket: Ticket; pedido: Pedido }> {
  return tickets
    .map(ticket => ({ ticket, pedido: pedidoDe(ticket, agora) }))
    .filter((item): item is { ticket: Ticket; pedido: Pedido } => item.pedido !== null)
    .sort((a, b) => {
      if (a.pedido !== b.pedido) return a.pedido === 'validar' ? -1 : 1;
      return (ms(desdeDe(a.ticket)) ?? Infinity) - (ms(desdeDe(b.ticket)) ?? Infinity);
    });
}

/** "hoje", "ontem", "há 12 dias" — dias de calendário em Fortaleza. */
export function haQuantoTempo(desde: Date | null, agora: Date): string {
  if (!desde) return '—';
  const dias = Math.round((Date.parse(dayKey(agora, FUSO)) - Date.parse(dayKey(desde, FUSO))) / 86_400_000);
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

export const dataBR = (data: Date) => data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: FUSO });
const diaMes = (data: Date) => data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO });

/**
 * "em espera até 20/12" (decisão do dono, 16/12, opcional a): só a suspensão VIGENTE e a
 * data de revisão, que já vêm na projeção do Usuario. O motivo continua interno.
 */
export function emEsperaAte(ticket: Ticket, agora: Date): string | null {
  if (!suspensaVigente(ticket, agora)) return null;
  const revisao = dataOuNull(ticket.attention?.reviewAt);
  return revisao ? diaMes(revisao) : null;
}

export const etapaPublicaDe = (ticket: Pick<Ticket, 'status'>) => getPublicStatusLabel(ticket.status);

export const localDe = (ticket: Pick<Ticket, 'sector' | 'location'>) =>
  [ticket.sector, ticket.location].map(parte => repairMojibake(String(parte || '')).trim()).filter(Boolean).join(', ');

export interface FiltrosDoSolicitante {
  /** Quem abriu: as duas marcadas = todas. */
  minhas: boolean;
  colegas: boolean;
  etapa: string[];
  sede: string[];
}

export const SEM_FILTRO: FiltrosDoSolicitante = { minhas: true, colegas: true, etapa: [], sede: [] };

/**
 * O RECORTE. `sedeDe` vem da tela (o rótulo do catálogo). "Quem abriu" só vale quando a
 * lista tem dos dois tipos (o filtro some quando só há um); sede, só com mais de uma.
 */
export function recortar(
  tickets: Ticket[],
  filtros: FiltrosDoSolicitante,
  busca: string,
  sedeDe: (ticket: Ticket) => string
): Ticket[] {
  const temDosDois = tickets.some(t => t.minha) && tickets.some(t => !t.minha);
  const variasSedes = new Set(tickets.map(sedeDe)).size > 1;
  const termo = normalizeText(busca.trim());
  return tickets.filter(ticket => {
    if (temDosDois && !(ticket.minha ? filtros.minhas : filtros.colegas)) return false;
    if (filtros.etapa.length && !filtros.etapa.includes(etapaPublicaDe(ticket))) return false;
    if (variasSedes && filtros.sede.length && !filtros.sede.includes(sedeDe(ticket))) return false;
    if (!termo) return true;
    return normalizeText(`${ticket.id} ${repairMojibake(ticket.subject || '')} ${localDe(ticket)}`).includes(termo);
  });
}
