import { dayKey } from '../../utils/agenda';
import { coerceDate } from '../../utils/date';
import type { LinhaDeOs } from '../../utils/linhaDaOs';

/**
 * AS PRÓXIMAS AÇÕES DO INÍCIO (F3.12): Vencidas · Hoje · Esta semana, a coluna
 * secundária do protótipo aprovado (`.impeccable/prototipo/inicio.html`).
 *
 * Lê só o `nextAction` gravado na OS, que é o que ALGUÉM combinou. Não lê os
 * compromissos com fornecedor nem a proposta do sistema: nada aqui cobra ou confirma
 * visita (isso saiu com a Hoje).
 *
 * Regras (contrato C3):
 *   - encerradas e suspensas (suspensão vigente) ficam fora;
 *   - o dia é o de Fortaleza, inteiro: a virada é às 00h de lá, não às 21h de UTC;
 *   - o que venceu HOJE CEDO vai para Vencidas (decisão do dono, 16/12): 9h30 às 10h já
 *     passou, e mostrar em "Hoje" diria que ainda dá tempo;
 *   - "Esta semana" são os 7 dias seguintes a hoje, como no protótipo; depois disso, fora.
 */

export interface AcaoDaAgenda {
  id: string;
  oQue: string;
  quando: Date;
  /** Quem responde pela ação; `null` quando ninguém foi gravado. */
  dono: string | null;
  donoEmail: string | null;
  nome: string;
  sede: string;
  /** Dias de calendário (Fortaleza) entre o vencimento e hoje; 0 = venceu hoje cedo. */
  diasDeAtraso: number;
}

export interface AgendaDoInicio {
  vencidas: AcaoDaAgenda[];
  hoje: AcaoDaAgenda[];
  semana: AcaoDaAgenda[];
}

export const DIAS_DA_SEMANA_NA_AGENDA = 7;

/** Dias de calendário entre duas chaves `AAAA-MM-DD` (b − a). */
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function agendaDoInicio(linhas: LinhaDeOs[], agora: Date): AgendaDoInicio {
  const hojeKey = dayKey(agora);
  const agenda: AgendaDoInicio = { vencidas: [], hoje: [], semana: [] };
  for (const linha of linhas) {
    if (linha.encerrada || linha.suspensa) continue;
    const acao = linha.ticket.nextAction;
    const oQue = String(acao?.what || '').trim();
    if (!acao || !oQue || !acao.dueAt) continue;
    const quando = coerceDate(acao.dueAt, new Date(Number.NaN));
    if (Number.isNaN(quando.getTime())) continue;
    const distancia = diasEntre(hojeKey, dayKey(quando));
    const item: AcaoDaAgenda = {
      id: linha.ticket.id,
      oQue,
      quando,
      dono: String(acao.ownerName || '').trim() || String(acao.ownerEmail || '').trim() || null,
      donoEmail: String(acao.ownerEmail || '').trim().toLowerCase() || null,
      nome: linha.nome,
      sede: linha.sede,
      diasDeAtraso: Math.max(0, -distancia),
    };
    if (quando.getTime() < agora.getTime()) agenda.vencidas.push(item);
    else if (distancia === 0) agenda.hoje.push(item);
    else if (distancia <= DIAS_DA_SEMANA_NA_AGENDA) agenda.semana.push(item);
  }
  const porData = (a: AcaoDaAgenda, b: AcaoDaAgenda) => a.quando.getTime() - b.quando.getTime() || a.id.localeCompare(b.id);
  agenda.vencidas.sort(porData);
  agenda.hoje.sort(porData);
  agenda.semana.sort(porData);
  return agenda;
}
