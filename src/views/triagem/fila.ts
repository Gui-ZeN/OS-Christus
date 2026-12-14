import { matchesSearch } from '../../utils/search';
import type { DroppedInboundItem } from '../../services/droppedInboundApi';

/**
 * AS REGRAS DA TELA TRIAGEM (F3.6) que não são desenho: o que a lista mostra, a
 * ordem, quem é irmã de quem, a data dita em Fortaleza e para onde a seleção vai
 * depois de uma decisão. Puras, para o teste unitário provar sem navegador.
 */

const FUSO = 'America/Fortaleza';
/** O dia civil em Fortaleza (AAAA-MM-DD). Igual ao `dayKey` da agenda, sem trazer a agenda junto. */
const diaEmFortaleza = (data: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(data);

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Quando chegou: `receivedAt` e, sem ele (ou inválido), `createdAt`. `null` se nenhum for data. */
export function chegadaDe(item: Pick<DroppedInboundItem, 'receivedAt' | 'createdAt'>): Date | null {
  for (const bruto of [item.receivedAt, item.createdAt]) {
    const data = bruto ? new Date(bruto) : null;
    if (data && !Number.isNaN(data.getTime())) return data;
  }
  return null;
}

/** A mais nova primeiro, como no protótipo. Sem data vai para o fim. */
export function ordenarFila(itens: DroppedInboundItem[]): DroppedInboundItem[] {
  return [...itens].sort((a, b) => (chegadaDe(b)?.getTime() ?? -Infinity) - (chegadaDe(a)?.getTime() ?? -Infinity));
}

/** A busca do topo: remetente ou assunto, por palavras, sem acento (`matchesSearch`). */
export function filtrarFila(itens: DroppedInboundItem[], termo: string): DroppedInboundItem[] {
  const t = termo.trim();
  return t ? itens.filter(item => matchesSearch(`${item.fromEmail || ''} ${item.subject || ''}`, t)) : itens;
}

/**
 * As outras mensagens da MESMA conversa que estão na fila. Criar e vincular as levam
 * junto (o servidor varre a thread); descartar, não. Sem `threadId`, nenhuma.
 */
export function irmasDe(item: DroppedInboundItem, fila: DroppedInboundItem[]): DroppedInboundItem[] {
  const thread = String(item.threadId || '').trim();
  if (!thread) return [];
  return fila.filter(outra => outra.id !== item.id && String(outra.threadId || '').trim() === thread);
}

const hora = (data: Date) => data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: FUSO });
export const dataBR = (data: Date) =>
  data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: FUSO });

/** Dias civis (em Fortaleza) de `de` até `ate`; negativo se `de` estiver no futuro. */
const diasEntre = (de: Date, ate: Date) => {
  const dia = (d: Date) => Date.parse(`${diaEmFortaleza(d)}T00:00:00Z`);
  return Math.round((dia(ate) - dia(de)) / 86_400_000);
};

/** Dias civis inteiros (em Fortaleza) entre a chegada e agora; nunca negativo (relógio adiantado de quem mandou). */
export const diasEsperando = (chegada: Date, agora: Date) => Math.max(0, diasEntre(chegada, agora));

/** "hoje 08:17", "ontem 16:40" ou "02/12 14:05", no fuso de Fortaleza. */
export function quandoCurto(chegada: Date | null, agora: Date): string {
  if (!chegada) return 'sem data';
  // Sem o piso de zero: chegada amanhã mostra a data, não um falso hoje.
  const dias = diasEntre(chegada, agora);
  if (dias === 0) return `hoje ${hora(chegada)}`;
  if (dias === 1) return `ontem ${hora(chegada)}`;
  return `${dataBR(chegada).slice(0, 5)} ${hora(chegada)}`;
}

/** "Recebida em 04/12/2026 às 08:17". */
export const quandoLongo = (chegada: Date) => `Recebida em ${dataBR(chegada)} às ${hora(chegada)}`;

/** O assunto com que a OS nasce: `[SEDE] assunto sem o Re:` — o mesmo que o servidor monta. */
export const assuntoDaNovaOs = (sede: string, assunto: string) =>
  `[${sede}] ${String(assunto || '').replace(/^\s*re:\s*/i, '').trim()}`;

/**
 * Depois de uma decisão, a seleção fica NA MESMA POSIÇÃO da lista nova: decidir em
 * sequência sem caçar a próxima. Na última posição, volta uma. Lista vazia, nenhuma.
 */
export function proximaDepois(posicao: number, lista: DroppedInboundItem[]): string | null {
  if (!lista.length) return null;
  return lista[Math.min(Math.max(posicao, 0), lista.length - 1)].id;
}

/** As sedes do servidor sem repetição (o catálogo tem `BN` duas vezes, de propósito). */
export const sedesUnicas = (sedes: string[]) => [...new Set(sedes.map(s => String(s || '').trim()).filter(Boolean))];
