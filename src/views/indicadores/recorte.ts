import type { ChaveDoFiltro, FiltrosDoPainel, Opcao } from './painel';

/**
 * COMO O RECORTE SE ESCREVE: no PDF, no cabeçalho da tela e na faixa da Gestão.
 *
 * Regra do dono (15/12) para o PDF: listar os valores de cada filtro e, quando são
 * muitos, resumir em "Sede: 7 de 13". A lista longa empurraria o recorte para três
 * linhas; o "7 de 13" diz que há corte e de que tamanho.
 */
export const ROTULOS_DOS_FILTROS: Record<ChaveDoFiltro, string> = {
  grupo: 'Unidade',
  regiao: 'Região',
  sede: 'Sede',
  etapa: 'Etapa',
  urgencia: 'Urgência',
  equipe: 'Equipe',
};

/** A partir de quantos valores a lista vira "k de n". */
export const TETO_DA_LISTA = 4;

export function valoresDoFiltro(marcados: string[], opcoes: Opcao[]): string {
  if (marcados.length > TETO_DA_LISTA) return `${marcados.length} de ${Math.max(opcoes.length, marcados.length)}`;
  return marcados.join(', ');
}

/**
 * O recorte para o PDF (`KpiReportData.filtros`, sem campo novo).
 *
 * Período, Sede e Região saem SEMPRE — a ausência delas seria lida como esquecimento. Os
 * outros só quando estreitam: linha com sete "Todos" não informa, atrapalha. A Unidade
 * também só quando estreita, mas quando estreita ela PRECISA sair: relatório do Colégio
 * que não diz que é do Colégio vira relatório do grupo inteiro na mão de quem receber.
 */
export function filtrosDoRelatorio(
  rotuloDoPeriodo: string,
  marcados: FiltrosDoPainel,
  opcoes: Record<ChaveDoFiltro, Opcao[]>
): Array<{ label: string; value: string }> {
  const valor = (k: ChaveDoFiltro) => (marcados[k].length ? valoresDoFiltro(marcados[k], opcoes[k]) : '');
  const opcionais: ChaveDoFiltro[] = ['grupo', 'etapa', 'urgencia', 'equipe'];
  return [
    { label: 'Período', value: rotuloDoPeriodo },
    { label: ROTULOS_DOS_FILTROS.sede, value: valor('sede') || 'Todas' },
    { label: ROTULOS_DOS_FILTROS.regiao, value: valor('regiao') || 'Todas' },
    ...opcionais.filter(k => marcados[k].length).map(k => ({ label: ROTULOS_DOS_FILTROS[k], value: valor(k) })),
  ];
}

/**
 * O rótulo da faixa na Gestão: o que foi clicado e o recorte em que estava. Curto (a URL
 * corta em 160) e sem os filtros vazios.
 */
export function rotuloDoClique(oQue: string, rotuloDoPeriodo: string | null, marcados: FiltrosDoPainel): string {
  const partes = (Object.keys(ROTULOS_DOS_FILTROS) as ChaveDoFiltro[])
    .filter(k => marcados[k].length)
    .map(k => `${ROTULOS_DOS_FILTROS[k]}: ${marcados[k].length > 2 ? `${marcados[k].length} marcadas` : marcados[k].join(', ')}`);
  return [oQue, rotuloDoPeriodo, ...partes].filter(Boolean).join(' · ');
}
