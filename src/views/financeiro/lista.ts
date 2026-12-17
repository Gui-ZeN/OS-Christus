import { passaNoRecorte } from '../../utils/recorte';
import { matchesSearch } from '../../utils/search';
import { estadoDoOrcamento, previstoEfetivo, realizadoEfetivo } from './orcamento';
import type { Ticket } from '../../types';

/**
 * A LISTA DO FINANCEIRO (F3.9): o recorte, a busca pelo número, a "próxima que falta" e
 * os filtros lembrados. Puro, sem tela: são as regras que o dono decidiu em 15/12 e que
 * precisam ser afirmáveis com objetos soltos.
 */

/** A OS já decorada pela tela: o que o recorte, a busca e a tabela leem. */
export interface LinhaDoFinanceiro {
  ticket: Ticket;
  /** O assunto já consertado (`repairMojibake`): é o que a tela mostra e a busca lê. */
  assunto: string;
  siteLabel: string;
  macro: string;
  service: string;
  team: string;
  etapa: string;
  /** Concluída ou cancelada (`isTicketOpen` falso). */
  encerrada: boolean;
}

export interface FiltrosDoFinanceiro {
  sede: string[];
  servico: string[];
  equipe: string[];
  etapa: string[];
  /** O atalho "Falta preencher": só OS sem valor nenhum. */
  soFalta: boolean;
  encerradas: boolean;
}

export const SEM_FILTRO: FiltrosDoFinanceiro = {
  sede: [],
  servico: [],
  equipe: [],
  etapa: [],
  soFalta: false,
  encerradas: false,
};

export const contarFiltros = (f: FiltrosDoFinanceiro) =>
  [f.sede.length > 0, f.servico.length > 0, f.equipe.length > 0, f.etapa.length > 0, f.soFalta, f.encerradas].filter(Boolean)
    .length;

/**
 * O NÚMERO QUE A BUSCA PEDE, quando ela é só um número de OS: "OS-0287", "os 287",
 * "0287" e "287" dão 287. Qualquer outra coisa (uma palavra, "sala 12") dá `null`.
 */
export function numeroDaBusca(busca: string): number | null {
  const m = /^(?:os\s*-?\s*)?(\d{1,9})$/i.exec(busca.trim());
  return m ? Number(m[1]) : null;
}

const numeroDaOs = (id: string): number | null => {
  const m = /^OS-(\d+)$/i.exec(id);
  return m ? Number(m[1]) : null;
};

/** Passa nos filtros de categoria, sem olhar busca nem encerradas. */
const passaNasCategorias = (l: LinhaDoFinanceiro, f: FiltrosDoFinanceiro) =>
  passaNoRecorte(
    { siteLabel: l.siteLabel, macro: l.macro, service: l.service, team: l.team, etapa: l.etapa, responsibleEmail: l.ticket.responsible?.email },
    { sede: f.sede, macroService: [], service: f.servico, team: f.equipe, status: f.etapa, responsible: [] }
  );

const casaComABusca = (l: LinhaDoFinanceiro, busca: string) =>
  matchesSearch(`${l.ticket.id} ${l.assunto} ${l.siteLabel} ${l.ticket.sede || ''}`, busca);

export interface Recorte {
  linhas: LinhaDoFinanceiro[];
  /**
   * As encerradas que a busca acharia, mas que a regra "encerradas ficam fora" escondeu.
   * É o que a lista vazia oferece ("a OS-0287 está encerrada. Mostrar encerradas").
   */
  encerradasEscondidas: string[];
}

/**
 * O RECORTE DA TABELA.
 *
 *  · Encerradas ficam fora por padrão, como na Gestão, a não ser que a pessoa ligue
 *    "Mostrar encerradas" ou filtre uma etapa (pode ser uma final, de propósito).
 *  · "Falta preencher" deixa só a OS sem valor nenhum (`estadoDoOrcamento` vazio): a
 *    mesma conta da tabela, com linhas do orçado e notas do realizado.
 *
 * ⚠️ A BUSCA PELO NÚMERO ACHA A OS, ENCERRADA OU NÃO (decisão do dono, 15/12). Até a F3.9
 * a lista voltava vazia para a OS concluída, e quem procurava o valor de uma OS paga
 * concluía que ela não tinha registro. A OS do número entra POR CIMA dos filtros (pedir o
 * número é dizer qual OS se quer); o resto da busca segue as regras de sempre. É uma
 * soma, e não uma troca: "12" continua achando "sala 12", e a OS-0012 vem junto.
 */
export function recortar(todas: LinhaDoFinanceiro[], f: FiltrosDoFinanceiro, busca: string): Recorte {
  const termo = busca.trim();
  const numero = termo ? numeroDaBusca(termo) : null;
  const regraDasEncerradas = !f.encerradas && f.etapa.length === 0;
  const linhas: LinhaDoFinanceiro[] = [];
  const encerradasEscondidas: string[] = [];
  for (const l of todas) {
    if (numero !== null && numeroDaOs(l.ticket.id) === numero) {
      linhas.push(l);
      continue;
    }
    if (!passaNasCategorias(l, f)) continue;
    if (f.soFalta && estadoDoOrcamento(l.ticket.orcamento) !== 'vazio') continue;
    if (termo && !casaComABusca(l, termo)) continue;
    if (regraDasEncerradas && l.encerrada) {
      if (termo) encerradasEscondidas.push(l.ticket.id);
      continue;
    }
    linhas.push(l);
  }
  const porId = (a: LinhaDoFinanceiro, b: LinhaDoFinanceiro) => a.ticket.id.localeCompare(b.ticket.id);
  return { linhas: linhas.sort(porId), encerradasEscondidas: encerradasEscondidas.sort() };
}

export type Lado = 'orcado' | 'realizado';

const faltaO = (lado: Lado, t: Ticket) =>
  (lado === 'orcado' ? previstoEfetivo(t.orcamento) : realizadoEfetivo(t.orcamento)) === null;

/**
 * "SALVAR E PRÓXIMA": a OS seguinte da lista, na ordem da tela, que ainda não tem AQUELE
 * lado (orçado ou realizado) — o mesmo "falta o orçado" da coluna Diferença. Dá a volta
 * no fim da lista; a própria OS nunca é a próxima. `null` = não sobrou nenhuma.
 */
export function proximaQueFalta(lista: LinhaDoFinanceiro[], idAtual: string, lado: Lado): string | null {
  const i = lista.findIndex(l => l.ticket.id === idAtual);
  const n = lista.length;
  // Fora da lista (i = -1), começa do topo.
  for (let passo = 1; passo <= n; passo++) {
    const l = lista[(i + passo) % n];
    if (l.ticket.id !== idAtual && faltaO(lado, l.ticket)) return l.ticket.id;
  }
  return null;
}

// ── Os filtros lembrados entre visitas (por pessoa, no navegador) ──────────────────

/** Por pessoa: duas contas no mesmo navegador não herdam o recorte uma da outra. */
export const chaveDosFiltros = (email: string) => `serv3:financeiro:filtros:${email.trim().toLowerCase()}`;

const listaDeTexto = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 200))] : [];

/**
 * O que estava guardado, conferido campo a campo. ⚠️ O VALOR É DO NAVEGADOR, não nosso:
 * JSON quebrado, tipo errado ou chave de outra versão viram "sem filtro", nunca erro na tela.
 * A busca não é guardada: ela é a pergunta do momento, não o recorte de trabalho.
 */
export function lerFiltros(storage: Pick<Storage, 'getItem'> | null | undefined, email?: string | null): FiltrosDoFinanceiro {
  if (!storage || !email) return SEM_FILTRO;
  try {
    const bruto = JSON.parse(storage.getItem(chaveDosFiltros(email)) || 'null');
    if (!bruto || typeof bruto !== 'object') return SEM_FILTRO;
    return {
      sede: listaDeTexto(bruto.sede),
      servico: listaDeTexto(bruto.servico),
      equipe: listaDeTexto(bruto.equipe),
      etapa: listaDeTexto(bruto.etapa),
      soFalta: bruto.soFalta === true,
      encerradas: bruto.encerradas === true,
    };
  } catch {
    return SEM_FILTRO;
  }
}

/** Guarda; sem espaço ou em janela privada, a tela segue sem lembrar (não é erro de uso). */
export function gravarFiltros(storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined, email: string | null | undefined, f: FiltrosDoFinanceiro) {
  if (!storage || !email) return;
  try {
    if (contarFiltros(f) === 0) storage.removeItem(chaveDosFiltros(email));
    else storage.setItem(chaveDosFiltros(email), JSON.stringify(f));
  } catch {
    // ponytail: sem aviso. Perder o recorte lembrado não perde dado nenhum.
  }
}

/** Tira do recorte lembrado o que não existe mais (sede renomeada, serviço apagado). */
export function soOQueExiste(f: FiltrosDoFinanceiro, opcoes: { sede: string[]; servico: string[]; equipe: string[]; etapa: string[] }): FiltrosDoFinanceiro {
  const manter = (atual: string[], validas: string[]) => atual.filter(v => validas.includes(v));
  return {
    ...f,
    sede: manter(f.sede, opcoes.sede),
    servico: manter(f.servico, opcoes.servico),
    equipe: manter(f.equipe, opcoes.equipe),
    etapa: manter(f.etapa, opcoes.etapa),
  };
}
