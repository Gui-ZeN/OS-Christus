import { ETAPA, etapaDe } from '../../../api/_lib/etapas.js';
import type { Ticket } from '../../types';
import { coerceDate } from '../../utils/date';

/**
 * "COMO FECHOU": a linha da OS encerrada no painel da Gestão (F2.1e), no lugar do
 * "Quando anda", que numa encerrada não tem o que dizer.
 *
 *  · Concluída: a data e o que o solicitante respondeu no link de avaliação;
 *  · Cancelada: a data e o motivo, quando ele existe. O motivo mora na entrada INTERNA
 *    do histórico que a ação gravou (`motivo`, desde a F2.0b); cancelamento mais antigo
 *    não tem o campo, e a linha fica só com a data.
 */
export interface ComoFechou {
  etapa: string;
  /** `closedAt`; sem ele (OS antiga), a entrada na etapa. */
  em: Date | null;
  /** Só na concluída: "resolveu · nota 4 de 5", "não resolveu", "ainda não avaliou". */
  avaliacao: string | null;
  /** O solicitante disse que NÃO resolveu: o "Reabrir" vira a ação principal. */
  naoResolveu: boolean;
  /** Só na cancelada, e só se gravado. */
  motivo: string | null;
}

const PARA_CANCELADA = `para "${ETAPA.CANCELADA}"`;

function motivoDoCancelamento(ticket: Ticket): string | null {
  let achado: { quando: number; motivo: string } | null = null;
  for (const entrada of ticket.history || []) {
    /*
     * ⚠️ SÓ O CAMPO `motivo`, NUNCA O TEXTO (seguranca, F2.1e): só a ação do servidor grava
     * esse campo — o PATCH o descarta (`sanitizeClientHistoryEntry`) e o e-mail recebido não
     * o tem. Ler ". Motivo: X" do texto deixava qualquer resposta na conversa forjar o motivo
     * de cancelamento que o painel mostra. Cancelamento antigo, sem o campo: só a data.
     */
    const gravado = (entrada as { motivo?: unknown }).motivo;
    const motivo = typeof gravado === 'string' ? gravado.trim() : '';
    // E só a entrada DO CANCELAMENTO: voltar e reabrir também gravam `motivo`, e o de um
    // "voltar" antigo diria por que uma OS cancelada antes da F2.0b (sem o campo) fechou.
    if (!motivo || !String(entrada.text || '').includes(PARA_CANCELADA)) continue;
    const quando = coerceDate(entrada.time, new Date(0)).getTime();
    // A mais recente: a OS pode ter sido cancelada, reaberta e cancelada de novo.
    if (!achado || quando >= achado.quando) achado = { quando, motivo };
  }
  return achado?.motivo ?? null;
}

function textoDaAvaliacao(avaliacao: Ticket['avaliacao']): string {
  if (!avaliacao) return 'ainda não avaliou';
  const nota = typeof avaliacao.nota === 'number' ? ` · nota ${avaliacao.nota} de 5` : '';
  return `${avaliacao.resolveu ? 'resolveu' : 'não resolveu'}${nota}`;
}

export function comoFechou(ticket: Ticket): ComoFechou | null {
  const etapa = etapaDe(ticket.status);
  if (etapa !== ETAPA.CONCLUIDA && etapa !== ETAPA.CANCELADA) return null;
  const bruto = ticket.closedAt || ticket.stageEnteredAt;
  // `coerceDate` cai em "agora" sem data válida: aqui isso diria "fechou hoje" de uma OS antiga.
  const data = bruto ? coerceDate(bruto, new Date(Number.NaN)) : null;
  const em = data && !Number.isNaN(data.getTime()) ? data : null;
  if (etapa === ETAPA.CONCLUIDA) {
    return {
      etapa,
      em,
      avaliacao: textoDaAvaliacao(ticket.avaliacao),
      naoResolveu: ticket.avaliacao?.resolveu === false,
      motivo: null,
    };
  }
  return { etapa, em, avaliacao: null, naoResolveu: false, motivo: motivoDoCancelamento(ticket) };
}
