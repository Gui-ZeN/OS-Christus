/**
 * O PERÍODO DOS INDICADORES (F3.10): atalho, um ou mais meses, ou intervalo de datas.
 *
 * Desenho: `.impeccable/prototipo/indicadores.html`, aprovado pelo dono em 15/12 com dois
 * ajustes que moram aqui:
 *   - CLICAR NUM MÊS TROCA DE MÊS; juntar meses é a opção explícita "+ juntar outro mês"
 *     (o protótipo marcava e desmarcava a cada clique, e o clique comum virava soma);
 *   - TUDO QUE DIZ "NO PERÍODO" CONTA SÓ OS MESES MARCADOS. Com set, out e dez marcados,
 *     novembro não entra em número nenhum — só na linha do tempo do fluxo, que desenha do
 *     primeiro ao último mês para a fila não dar saltos.
 *
 * Funções puras, sem React: a tela e os testes leem a mesma regra.
 */

export type ModoDoPeriodo = 'month' | 'semester' | 'custom' | 'meses' | 'range';

export interface Periodo {
  /**
   * `month` = últimos 30 dias (o atalho que se chamava "Este mês" e sempre foi 30 dias);
   * `semester` = 6 meses; `custom` = 12 meses; `meses` = os meses marcados; `range` = datas.
   * Os nomes `month`/`semester`/`custom` são os da tela antiga, para não trocar o que
   * a memória do navegador guarda.
   */
  modo: ModoDoPeriodo;
  /** Chaves `AAAA-MM`, sem repetição. Só valem no modo `meses`. */
  meses: string[];
  /** `AAAA-MM-DD`, só no modo `range`. */
  ini: string;
  fim: string;
}

export const PERIODO_PADRAO: Periodo = { modo: 'month', meses: [], ini: '', fim: '' };

export const NOMES_DOS_MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
export const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const DIA = 86_400_000;

export const chaveDoMes = (ano: number, mes: number) => `${ano}-${String(mes + 1).padStart(2, '0')}`;
const anoDaChave = (chave: string) => Number(chave.slice(0, 4));
const mesDaChave = (chave: string) => Number(chave.slice(5, 7)) - 1;
export const ehChaveDeMes = (valor: unknown): valor is string =>
  typeof valor === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(valor);
const ehDataIso = (valor: unknown): valor is string => typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor);

/** "set/26": o rótulo curto de um mês marcado. */
export const mesCurto = (chave: string) => `${MESES_CURTOS[mesDaChave(chave)].toLowerCase()}/${chave.slice(2, 4)}`;

const dataBR = (iso: string) => {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
};

/** Os meses do período, em ordem. */
export const mesesEmOrdem = (periodo: Periodo) => [...new Set(periodo.meses)].sort();

/** Clicar num mês: troca o período por aquele mês só. */
export function trocarMes(periodo: Periodo, chave: string): Periodo {
  return { ...periodo, modo: 'meses', meses: [chave] };
}

/**
 * Com "+ juntar outro mês" ligado, o clique marca ou desmarca. Desmarcar o último volta
 * para o padrão (30 dias): período sem mês nenhum não existe.
 */
export function alternarMes(periodo: Periodo, chave: string): Periodo {
  const atuais = periodo.modo === 'meses' ? mesesEmOrdem(periodo) : [];
  const meses = atuais.includes(chave) ? atuais.filter(m => m !== chave) : [...atuais, chave].sort();
  if (!meses.length) return { ...PERIODO_PADRAO };
  return { ...periodo, modo: 'meses', meses };
}

export interface JanelaDoPeriodo {
  inicio: Date;
  fim: Date;
  /** A data cai no período? Com meses salteados, cair entre eles NÃO conta. */
  noPeriodo: (data: Date) => boolean;
  rotulo: string;
  /** Meses marcados com buraco entre eles (set, out e dez: novembro fica de fora). */
  salteados: boolean;
}

/**
 * A janela do período.
 *
 * ⚠️ O DIA COMEÇA À MEIA-NOITE nos atalhos (herdado da tela antiga): sem normalizar,
 * "30 dias" às 15h excluía as OS abertas antes das 15h do 30º dia, e o total mudava
 * sozinho ao longo do dia.
 *
 * `ultimaData` é a data mais recente de abertura ou fechamento das OS: "12 meses" termina
 * no mês dela, como antes.
 */
export function janelaDoPeriodo(periodo: Periodo, agora: Date, ultimaData: Date): JanelaDoPeriodo {
  const entre = (inicio: Date, fim: Date) => (data: Date) => data.getTime() >= inicio.getTime() && data.getTime() <= fim.getTime();
  const inicioDeDia = (dias: number) => {
    const inicio = new Date(agora);
    inicio.setDate(inicio.getDate() - dias);
    inicio.setHours(0, 0, 0, 0);
    return inicio;
  };

  if (periodo.modo === 'range' && ehDataIso(periodo.ini) && ehDataIso(periodo.fim)) {
    const inicio = new Date(`${periodo.ini}T00:00:00`);
    const fim = new Date(`${periodo.fim}T23:59:59.999`);
    if (!Number.isNaN(inicio.getTime()) && !Number.isNaN(fim.getTime()) && fim >= inicio) {
      return { inicio, fim, noPeriodo: entre(inicio, fim), rotulo: `${dataBR(periodo.ini)} – ${dataBR(periodo.fim)}`, salteados: false };
    }
  }

  const meses = periodo.modo === 'meses' ? mesesEmOrdem(periodo).filter(ehChaveDeMes) : [];
  if (meses.length) {
    const primeiro = meses[0];
    const ultimo = meses[meses.length - 1];
    const inicio = new Date(anoDaChave(primeiro), mesDaChave(primeiro), 1, 0, 0, 0, 0);
    const fim = new Date(anoDaChave(ultimo), mesDaChave(ultimo) + 1, 0, 23, 59, 59, 999);
    const marcados = new Set(meses);
    const extensao = (anoDaChave(ultimo) - anoDaChave(primeiro)) * 12 + mesDaChave(ultimo) - mesDaChave(primeiro) + 1;
    return {
      inicio,
      fim,
      noPeriodo: data => marcados.has(chaveDoMes(data.getFullYear(), data.getMonth())),
      rotulo: rotuloDosMeses(meses),
      salteados: extensao > meses.length,
    };
  }

  if (periodo.modo === 'semester') {
    const inicio = inicioDeDia(179);
    return { inicio, fim: agora, noPeriodo: entre(inicio, agora), rotulo: 'Últimos 6 meses', salteados: false };
  }
  if (periodo.modo === 'custom') {
    const inicio = new Date(ultimaData.getFullYear(), ultimaData.getMonth() - 11, 1, 0, 0, 0, 0);
    const fim = new Date(ultimaData.getFullYear(), ultimaData.getMonth() + 1, 0, 23, 59, 59, 999);
    return { inicio, fim, noPeriodo: entre(inicio, fim), rotulo: 'Últimos 12 meses', salteados: false };
  }
  const inicio = inicioDeDia(29);
  return { inicio, fim: agora, noPeriodo: entre(inicio, agora), rotulo: 'Últimos 30 dias', salteados: false };
}

/** "Novembro de 2026" · "set/26, out/26, dez/26" · "7 meses, de jan/26 a dez/26". */
export function rotuloDosMeses(meses: string[]): string {
  if (meses.length === 1) return `${NOMES_DOS_MESES[mesDaChave(meses[0])]} de ${anoDaChave(meses[0])}`;
  if (meses.length <= 4) return meses.map(mesCurto).join(', ');
  return `${meses.length} meses, de ${mesCurto(meses[0])} a ${mesCurto(meses[meses.length - 1])}`;
}

/** Quantos dias tem a janela: decide semana ou mês no fluxo. */
export const diasDaJanela = (janela: Pick<JanelaDoPeriodo, 'inicio' | 'fim'>) =>
  (janela.fim.getTime() - janela.inicio.getTime()) / DIA;

/**
 * O período lido da memória do navegador. Tudo que vem de lá é desconfiado: forma
 * errada vira o padrão, e não uma tela quebrada.
 */
export function periodoValido(bruto: unknown): Periodo {
  if (!bruto || typeof bruto !== 'object') return { ...PERIODO_PADRAO };
  const p = bruto as Record<string, unknown>;
  const modo = p.modo;
  if (modo === 'month' || modo === 'semester' || modo === 'custom') return { ...PERIODO_PADRAO, modo };
  if (modo === 'meses' && Array.isArray(p.meses)) {
    const meses = [...new Set(p.meses.filter(ehChaveDeMes))].sort().slice(0, 60);
    if (meses.length) return { ...PERIODO_PADRAO, modo, meses };
  }
  if (modo === 'range' && ehDataIso(p.ini) && ehDataIso(p.fim) && p.fim >= p.ini) {
    return { ...PERIODO_PADRAO, modo, ini: p.ini, fim: p.fim };
  }
  return { ...PERIODO_PADRAO };
}
