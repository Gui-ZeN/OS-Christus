import { ATTENTION_STATE, SUSPENSION_REASON } from '../../constants/agenda';
import type { NextAction, SuspensionReason, TicketAttention } from '../../types';

/**
 * A LÓGICA DA PRÓXIMA AÇÃO E DA SUSPENSÃO, sem tela (F2.1e).
 *
 * Saiu de dentro do `EditorDeAcao` quando a Gestão nova ganhou o modal "Quando anda"
 * próprio: o objeto gravado (quem definiu, o compromisso, a suspensão) tem de ser o
 * mesmo nas quatro telas, e a cópia divergiria em silêncio — o próprio editor diz por
 * quê. O editor antigo usa daqui o que já fazia; as regras NOVAS do modal da Gestão
 * (nada no passado, motivo sem pré-seleção) moram em funções próprias, abaixo.
 */

export function dataCurta(date: Date) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Fortaleza',
  }).format(date);
}

export function paraCampoLocal(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

export function emDias(base: Date, dias: number, hora: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + dias);
  d.setHours(hora, 0, 0, 0);
  return d;
}

/** A ação a gravar. Preserva quem definiu a original: só a primeira definição carimba autor. */
export function montarProximaAcao(
  anterior: NextAction | null | undefined,
  texto: string,
  quando: Date,
  autor: { email?: string; nome?: string }
): NextAction {
  return {
    what: texto,
    dueAt: quando,
    ownerEmail: anterior?.ownerEmail ?? autor.email,
    ownerName: anterior?.ownerName ?? autor.nome,
    commitmentId: anterior?.commitmentId ?? null,
    createdAt: anterior?.createdAt ?? new Date(),
    createdBy: anterior?.createdBy ?? autor.email,
  };
}

/** A suspensão a gravar. */
export function montarSuspensao(
  motivo: SuspensionReason,
  detalhe: string,
  voltaEm: Date,
  autor: { email?: string; nome?: string }
): TicketAttention {
  return {
    state: ATTENTION_STATE.SUSPENDED,
    reason: motivo,
    note: detalhe.trim(),
    reviewAt: voltaEm,
    setBy: autor.email,
    setByName: autor.nome,
    setAt: new Date(),
  };
}

/**
 * Por que a suspensão não pode ser gravada, ou `null`. `motivo` nulo é o modal da
 * Gestão sem escolha feita: lá nada vem marcado (F2.1e), porque o primeiro da lista
 * pré-marcado virava o motivo de quem não leu ("Aguardando material" em tudo).
 */
export function problemaNaSuspensao(
  motivo: SuspensionReason | null,
  detalhe: string,
  voltaEm: Date,
  agora: Date
): string | null {
  if (!motivo) return 'Escolha por que a OS fica parada.';
  if (Number.isNaN(voltaEm.getTime())) return 'Data de revisão inválida.';
  if (voltaEm.getTime() <= agora.getTime()) return 'A revisão precisa ser no futuro.';
  if (motivo === SUSPENSION_REASON.OTHER && !detalhe.trim()) return 'Com o motivo "Outro", escreva o detalhe.';
  return null;
}

/**
 * Os atalhos do "quando" no modal da Gestão: NUNCA no passado (F2.1e).
 *
 * ⚠️ O "Hoje 14h" do editor antigo vira ação JÁ VENCIDA se alguém salva depois das 14h:
 * a OS cai em "atrasada" no mesmo segundo em que alguém combinou o que fazer. Aqui um
 * horário de hoje só aparece com meia hora de folga, e "Hoje 17h" cobre a tarde.
 */
const FOLGA_DE_HOJE_MS = 30 * 60_000;

export function atalhosDeQuando(agora: Date): Array<[string, Date]> {
  const hoje = ([
    ['Hoje 14h', emDias(agora, 0, 14)],
    ['Hoje 17h', emDias(agora, 0, 17)],
  ] as Array<[string, Date]>).find(([, data]) => data.getTime() - agora.getTime() >= FOLGA_DE_HOJE_MS);
  return [
    ...(hoje ? [hoje] : []),
    ['Amanhã 9h', emDias(agora, 1, 9)],
    ['Em 3 dias', emDias(agora, 3, 9)],
    ['Em 7 dias', emDias(agora, 7, 9)],
  ];
}

/** Por que a próxima ação não pode ser gravada, ou `null`. Data no passado não vale. */
export function problemaNaProximaAcao(texto: string, quando: Date, agora: Date): string | null {
  if (!texto.trim()) return 'Escreva o que vai acontecer.';
  if (Number.isNaN(quando.getTime())) return 'Data inválida.';
  if (quando.getTime() <= agora.getTime()) return 'Esse horário já passou: escolha um daqui para a frente.';
  return null;
}
