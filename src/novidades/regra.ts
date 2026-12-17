import type { MemoriaDeNovidades, TelaDeNovidades } from './memoria';

/**
 * QUANDO O QUADRO ABRE SOZINHO (F3.12). Regra pura, para o teste não precisar de tela.
 *
 * Abre na 1ª visita a cada tela do papel, depois que ela carregou. Não abre:
 *  · em carregando, erro ou acesso negado (a tela diz `pronta: false`);
 *  · quando a tela chegou por LINK DIRETO (`?os=`, `?triar=`, `?recorte=`): a pessoa veio
 *    fazer outra coisa (o e-mail da OS, o número dos Indicadores). Aparece na próxima vez;
 *  · com "Não mostrar de novo" ligado, ou com a tela já vista.
 */

/** As telas de cada papel, na ordem do topo. O Diretor não existe desde `1566b7a`. */
const DA_EQUIPE: TelaDeNovidades[] = [
  'inicio',
  'gestao',
  'financeiro',
  'indicadores',
  'triagem',
  'terceiros',
  'catalogo',
  'configuracoes',
];
const DO_USUARIO: TelaDeNovidades[] = ['minhas', 'indicadores'];

export function telasDoPapel(papel: string | null | undefined): TelaDeNovidades[] {
  if (papel === 'Admin' || papel === 'Gestor') return DA_EQUIPE;
  if (papel === 'Usuario') return DO_USUARIO;
  return [];
}

/** Os parâmetros que dizem "chegou por link direto". */
export const PARAMETROS_DE_LINK_DIRETO = ['os', 'triar', 'recorte'] as const;

export const chegouPorLinkDireto = (query: string) => {
  const params = new URLSearchParams(query);
  return PARAMETROS_DE_LINK_DIRETO.some(nome => params.has(nome));
};

/** O que a tela da frente diz de si (ver `useNovidadesDaTela`). */
export interface TelaNaFrente {
  tela: TelaDeNovidades;
  pronta: boolean;
  linkDireto: boolean;
}

export function telaParaAbrir(
  frente: TelaNaFrente | null,
  papel: string | null | undefined,
  memoria: MemoriaDeNovidades
): TelaDeNovidades | null {
  if (!frente || !frente.pronta || frente.linkDireto) return null;
  if (!telasDoPapel(papel).includes(frente.tela)) return null;
  if (memoria.desligadas || memoria.vistas[frente.tela]) return null;
  return frente.tela;
}
