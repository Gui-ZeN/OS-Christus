/**
 * O "JÁ VI" DAS NOVIDADES (F3.12, a virada): só no navegador, nenhum campo no servidor.
 * Desenho: `.impeccable/prototipo/novidades.html`, aprovado pelo dono.
 *
 * ⚠️ POR PESSOA, como os filtros lembrados (`views/indicadores/memoria.ts`): a chave leva
 * o e-mail em minúsculas. No computador da sala, quem entra depois não herda o "já vi" de
 * quem saiu. Custo aceito: em outro navegador a pessoa vê os quadros de novo, uma vez.
 *
 * `leva` marca esta leva de novidades. Uma leva futura troca o valor, e o guardado da
 * anterior vira o padrão (só os quadros novos aparecem, e o "não mostrar" recomeça).
 *
 * O que sai do `localStorage` é desconfiado como qualquer entrada: forma errada vira o
 * padrão; tela que não existe ou data fora do formato é podada.
 */
export const LEVA = '2026-12-virada';
export const PREFIXO_DAS_NOVIDADES = 'serv3-novidades:';

export const TELAS_DE_NOVIDADES = [
  'inicio',
  'gestao',
  'financeiro',
  'indicadores',
  'triagem',
  'terceiros',
  'catalogo',
  'configuracoes',
  'minhas',
] as const;
export type TelaDeNovidades = (typeof TELAS_DE_NOVIDADES)[number];

export interface MemoriaDeNovidades {
  leva: string;
  /** Tela → quando foi vista pela 1ª vez, hora de Fortaleza (`AAAA-MM-DDTHH:MM`). */
  vistas: Partial<Record<TelaDeNovidades, string>>;
  /** "Não mostrar de novo": nenhum quadro abre sozinho. O índice continua no menu do nome. */
  desligadas: boolean;
}

const FORMATO_DA_DATA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const chaveDasNovidades = (email: string) => `${PREFIXO_DAS_NOVIDADES}${email.trim().toLowerCase()}`;
export const memoriaPadrao = (): MemoriaDeNovidades => ({ leva: LEVA, vistas: {}, desligadas: false });

/**
 * ⚠️ O NAVEGADOR PODE RECUSAR O `localStorage` (modo privado, cota, política da empresa).
 * Aí o "já vi" vale só nesta aba: guardado aqui, some ao recarregar. Sem erro na tela.
 * Toda gravação passa por aqui também, então dentro da aba isto é sempre o mais novo.
 */
const naAba = new Map<string, MemoriaDeNovidades>();

/** Valida o que veio do armazenamento; `null` quando não serve. */
export function memoriaValida(bruto: unknown): MemoriaDeNovidades | null {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const { leva, vistas, desligadas } = bruto as Record<string, unknown>;
  if (leva !== LEVA || !vistas || typeof vistas !== 'object' || Array.isArray(vistas)) return null;
  const limpas: MemoriaDeNovidades['vistas'] = {};
  for (const tela of TELAS_DE_NOVIDADES) {
    const quando = (vistas as Record<string, unknown>)[tela];
    if (typeof quando === 'string' && FORMATO_DA_DATA.test(quando)) limpas[tela] = quando;
  }
  return { leva: LEVA, vistas: limpas, desligadas: desligadas === true };
}

const copia = (m: MemoriaDeNovidades): MemoriaDeNovidades => ({ ...m, vistas: { ...m.vistas } });

export function lerNovidades(email: string): MemoriaDeNovidades {
  if (!email.trim()) return memoriaPadrao();
  const chave = chaveDasNovidades(email);
  const daAba = naAba.get(chave);
  if (daAba) return copia(daAba);
  try {
    return memoriaValida(JSON.parse(window.localStorage.getItem(chave) || 'null')) || memoriaPadrao();
  } catch {
    return memoriaPadrao();
  }
}

export function gravarNovidades(email: string, memoria: MemoriaDeNovidades) {
  if (!email.trim()) return;
  const chave = chaveDasNovidades(email);
  naAba.set(chave, copia(memoria));
  try {
    window.localStorage.setItem(chave, JSON.stringify(memoria));
  } catch {
    // Recusado: fica só na aba (acima).
  }
}

/** A tela vista agora. A 1ª data fica: é quando a pessoa viu. */
export function marcarVista(memoria: MemoriaDeNovidades, tela: TelaDeNovidades, agora: string): MemoriaDeNovidades {
  return { ...memoria, vistas: { ...memoria.vistas, [tela]: memoria.vistas[tela] || agora } };
}

/**
 * Data e hora de Fortaleza, `AAAA-MM-DDTHH:MM`. ⚠️ Nunca o `toISOString`, que é o instante
 * em UTC: às 22h de Fortaleza ele já diz o dia seguinte.
 */
export function agoraEmFortaleza(instante: Date = new Date()): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Fortaleza',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instante)
      .map(p => [p.type, p.value])
  );
  return `${partes.year}-${partes.month}-${partes.day}T${partes.hour}:${partes.minute}`;
}

/** `2026-12-16T08:05` → `16/12/2026, 08:05`. */
export const dataHoraLegivel = (quando: string) =>
  `${quando.slice(8, 10)}/${quando.slice(5, 7)}/${quando.slice(0, 4)}, ${quando.slice(11, 16)}`;

/** Só para os testes: esquece o que ficou guardado na aba. */
export function esquecerAba() {
  naAba.clear();
}
