import type { Ticket } from '../../types';
import { ladoDaDiferenca, previstoEfetivo, realizadoEfetivo, resumoDoOrcamento, variacaoDe, type ResumoDoOrcamento } from '../financeiro/orcamento';
import { terceirosDaOs, type TerceiroDoVinculo } from '../terceiros/vinculo';

/**
 * O BLOCO FINANCEIRO DOS INDICADORES (17/12): o que as OS concluídas no período custaram.
 *
 * ⚠️ NENHUMA REGRA DE VALOR AQUI. Orçado, realizado e diferença saem de
 * `financeiro/orcamento.ts` — as mesmas funções da tabela do Financeiro. Uma segunda
 * leitura do valor discordaria da primeira no primeiro caso de borda (linhas × total
 * digitado, notas × realizado antigo), e o mesmo mês daria dois custos.
 *
 * Só Admin e Gestor (`podeVerValores`). O Usuario abre os Indicadores e não vê valor: a
 * projeção do servidor já não lhe manda o orçamento, mas a tela não depende disso.
 */

export const podeVerValores = (papel?: string | null) => papel === 'Admin' || papel === 'Gestor';

/** Quantas barras cada gráfico mostra; o resto vira "Outros". */
export const TETO_DE_BARRAS = 8;
export const OUTROS = 'Outros';
export const SEM_FORNECEDOR = 'Sem fornecedor';
export const FORA_DO_CADASTRO = 'Fora do cadastro';

export interface FatiaDeValor {
  name: string;
  /** Realizado, em reais. */
  total: number;
  ids: string[];
}

export interface Estouro {
  id: string;
  subject: string;
  /** Realizado menos orçado, sempre positivo aqui. */
  diferenca: number;
  /** `null` quando o orçado é zero (ver `variacaoDe`). */
  fracao: number | null;
}

export interface BlocoFinanceiro {
  /** Quantas OS concluídas no período (com valor ou não): o "de M" do preenchimento. */
  concluidas: number;
  resumo: ResumoDoOrcamento;
  idsComOrcado: string[];
  idsComRealizado: string[];
  /** Com os dois lados: entram na diferença. É o "N" do preenchimento. */
  idsComparaveis: string[];
  /** Concluídas sem os dois lados: o que falta preencher. */
  idsQueFaltam: string[];
  porSede: FatiaDeValor[];
  porServico: FatiaDeValor[];
  /** `null` = o cadastro de terceiros não está na mão (carregando ou falhou). */
  porFornecedor: FatiaDeValor[] | null;
  estouros: Estouro[];
}

/**
 * O FORNECEDOR DA OS, pela regra do vínculo (`terceiros/vinculo.ts`, e só ela).
 *
 * Dois terceiros na mesma OS viram UMA fatia ("A + B"): dar o realizado inteiro a cada um
 * contaria o mesmo dinheiro duas vezes, e dividir ao meio inventaria um rateio que ninguém fez.
 */
export function fornecedorDaOs(ticket: Pick<Ticket, 'vendorIds' | 'assignedEmail'>, terceiros: Array<TerceiroDoVinculo & { name: string }>): string {
  const nomes = terceirosDaOs(ticket, terceiros)
    .map(t => t.name.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  if (nomes.length) return nomes.join(' + ');
  // Id gravado que o cadastro não tem mais: há terceiro, só não se sabe o nome.
  return Array.isArray(ticket.vendorIds) && ticket.vendorIds.length ? FORA_DO_CADASTRO : SEM_FORNECEDOR;
}

/** As maiores primeiro; passando do teto, o resto soma numa fatia "Outros" (com as OS dele). */
export function maioresComOutros(fatias: FatiaDeValor[], teto = TETO_DE_BARRAS): FatiaDeValor[] {
  const ordem = [...fatias].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'));
  if (ordem.length <= teto) return ordem;
  const resto = ordem.slice(teto);
  return [
    ...ordem.slice(0, teto),
    { name: OUTROS, total: resto.reduce((s, f) => s + f.total, 0), ids: resto.flatMap(f => f.ids) },
  ];
}

function realizadoPor(tickets: Ticket[], chave: (t: Ticket) => string): FatiaDeValor[] {
  const mapa = new Map<string, FatiaDeValor>();
  for (const t of tickets) {
    const realizado = realizadoEfetivo(t.orcamento);
    if (realizado === null) continue;
    const nome = chave(t);
    const fatia = mapa.get(nome) || { name: nome, total: 0, ids: [] };
    fatia.total += realizado;
    fatia.ids.push(t.id);
    mapa.set(nome, fatia);
  }
  return maioresComOutros([...mapa.values()]);
}

export function blocoFinanceiro(
  concluidas: Ticket[],
  rotulos: { sede: (t: Ticket) => string; servico: (t: Ticket) => string; fornecedor: ((t: Ticket) => string) | null }
): BlocoFinanceiro {
  const comOrcado = concluidas.filter(t => previstoEfetivo(t.orcamento) !== null);
  const comRealizado = concluidas.filter(t => realizadoEfetivo(t.orcamento) !== null);
  const comparaveis = concluidas.filter(t => variacaoDe(t.orcamento) !== null);
  const estouros = comparaveis
    .map(t => ({ t, v: variacaoDe(t.orcamento)! }))
    .filter(({ v }) => ladoDaDiferenca(v.diferenca) === 'acima')
    .sort((a, b) => b.v.diferenca - a.v.diferenca || a.t.id.localeCompare(b.t.id))
    .slice(0, 5)
    .map(({ t, v }) => ({ id: t.id, subject: t.subject, diferenca: v.diferenca, fracao: v.fracao }));
  const { fornecedor } = rotulos;
  return {
    concluidas: concluidas.length,
    resumo: resumoDoOrcamento(concluidas),
    idsComOrcado: comOrcado.map(t => t.id),
    idsComRealizado: comRealizado.map(t => t.id),
    idsComparaveis: comparaveis.map(t => t.id),
    idsQueFaltam: concluidas.filter(t => variacaoDe(t.orcamento) === null).map(t => t.id),
    porSede: realizadoPor(concluidas, rotulos.sede),
    porServico: realizadoPor(concluidas, rotulos.servico),
    porFornecedor: fornecedor ? realizadoPor(concluidas, fornecedor) : null,
    estouros,
  };
}
