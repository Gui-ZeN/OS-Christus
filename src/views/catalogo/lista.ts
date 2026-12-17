import type { CatalogMacroService, CatalogServiceItem } from '../../services/catalogApi';
import { normalizeSearchText } from '../../utils/search';

/**
 * O QUE A LISTA DO CATÁLOGO MOSTRA (F3.7), separado da tela para ter teste.
 * Desenho: `.impeccable/prototipo/catalogo.html`, aprovado pelo dono em 04/12.
 *
 * Sem busca, a lista obedece aos filtros (macroserviços marcados, "Mostrar desativados").
 * Com busca, os filtros saem de cena e a busca vai também nos desativados: quem procura
 * "pintura" quer saber se ela existe, ativa ou não, antes de criar outra.
 */
export const ativo = (item: { active?: boolean }) => item.active !== false;

const porNome = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR');

export interface FiltroDoCatalogo {
  busca: string;
  /** Ids dos macroserviços marcados no filtro; vazio = todos. */
  macros: string[];
  desativados: boolean;
}

export interface Grupo {
  macro: CatalogMacroService;
  servicos: CatalogServiceItem[];
}

export function gruposVisiveis(
  macros: CatalogMacroService[],
  servicos: CatalogServiceItem[],
  { busca, macros: marcados, desativados }: FiltroDoCatalogo
): Grupo[] {
  const termo = normalizeSearchText(busca.trim());
  const bate = (nome: string) => normalizeSearchText(nome).includes(termo);
  const grupos: Grupo[] = [];
  for (const macro of [...macros].sort(porNome)) {
    const visiveis = servicos
      .filter(s => s.macroServiceId === macro.id)
      .filter(s => (termo ? bate(s.name) || bate(macro.name) : desativados || (ativo(s) && ativo(macro))))
      .sort(porNome);
    const entra = termo
      ? bate(macro.name) || visiveis.length > 0
      : (desativados || ativo(macro)) && (marcados.length === 0 || marcados.includes(macro.id));
    if (entra) grupos.push({ macro, servicos: visiveis });
  }
  return grupos;
}

/**
 * AS DUAS COLUNAS DO MONITOR LARGO (17/12: no print do dono a 1850 px, a lista parava em
 * 960 px e deixava metade da tela vazia). Corta a lista alfabética num ponto só: a 1ª
 * coluna se lê de cima para baixo e a 2ª continua dali, e a ordem do Tab e do leitor de
 * tela é a mesma da leitura. Fica o corte que deixa as duas alturas mais perto; o
 * cabeçalho do macro pesa uma linha e meia, e o macro sem serviço visível ainda tem a
 * linha do aviso.
 */
export function emDuasColunas(grupos: Grupo[]): [Grupo[], Grupo[]] {
  const altura = grupos.map(g => 1.5 + Math.max(1, g.servicos.length));
  const total = altura.reduce((t, a) => t + a, 0);
  let corte = 1;
  let melhor = Infinity;
  let acima = 0;
  for (let i = 1; i < grupos.length; i++) {
    acima += altura[i - 1];
    const maior = Math.max(acima, total - acima);
    if (maior < melhor) {
      melhor = maior;
      corte = i;
    }
  }
  return [grupos.slice(0, corte), grupos.slice(corte)];
}

/**
 * OS PARECIDOS, ANTES DE OFERECER "CRIAR". O caso mais comum de busca sem resultado é o
 * serviço já existir com outro nome ("Troca de sifão" contra "Troca de torneira ou
 * registro"), ou desativado. Compara palavras de 4+ letras pela raiz (tira as duas
 * últimas: "trocar" e "troca" casam). Os ativos vêm primeiro.
 */
export function parecidos(busca: string, servicos: CatalogServiceItem[], limite = 6): CatalogServiceItem[] {
  const palavras = (texto: string) => normalizeSearchText(texto).split(/[^a-z0-9]+/).filter(p => p.length >= 4);
  const doTermo = palavras(busca);
  if (!doTermo.length) return [];
  const raiz = (p: string) => p.slice(0, Math.max(4, p.length - 2));
  return servicos
    .filter(s => {
      const doNome = palavras(s.name);
      return doTermo.some(p => doNome.some(n => n.startsWith(raiz(p)) || p.startsWith(raiz(n))));
    })
    .sort((a, b) => Number(ativo(b)) - Number(ativo(a)) || porNome(a, b))
    .slice(0, limite);
}
