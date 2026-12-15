/**
 * As classes de Configurações que não existem em `components/sv/denso.ts` (F3.8). Do
 * protótipo `territorio.html`: `.acao.peq`, `.linha-btn`, `.so-admin`, `.cod`, `.tag`,
 * `.vazio`, a faixa e o quadro "Quem passa a ver" (`.efeito`).
 */
const base = 'active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-wait aria-disabled:opacity-60';

export const acaoPequena = `inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-[1.5px] border-sv-regua-forte bg-sv-placa px-[9px] font-placa text-[12.5px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao ${base}`;

/** "Editar" na linha: link azul sublinhado com 28px de alvo. */
export const linhaBtn = `inline-flex min-h-7 items-center gap-1 rounded-[3px] border-0 bg-transparent px-2 font-semibold text-sv-azul underline underline-offset-[3px] hover:bg-sv-chao ${base}`;
export const linhaBtnPerigo = `inline-flex min-h-7 items-center gap-1 rounded-[3px] border-0 bg-transparent px-2 font-semibold text-sv-vermelho underline underline-offset-[3px] hover:bg-sv-chao ${base}`;

/** Etiqueta tracejada (desativado, inativo, só o Admin vê): tom neutro, não alerta. */
export const etiqueta =
  'inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 px-[7px] text-[12.5px] font-semibold text-sv-tinta-2';

/** Código em placa (região, sede no cabeçalho). */
export const codigo =
  'inline-flex h-[22px] items-center rounded-[3px] border-2 border-sv-regua-forte px-1.5 font-placa text-[13px] font-bold leading-none tracking-[0.06em]';

/** Apelido: [CESIU]. */
export const apelido =
  "inline-flex h-[22px] items-center rounded-[3px] border-[1.5px] border-sv-regua px-[7px] text-[12.5px] font-semibold tracking-[0.02em] text-sv-tinta-2 before:mr-px before:text-sv-tinta-3 before:content-['['] after:ml-px after:text-sv-tinta-3 after:content-[']']";

export const vazio = 'grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2 max-md:px-3';

/** A faixa de uma linha abaixo das placas (busca, aviso do Gestor). */
export const faixa = 'flex items-start gap-2 border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta-2 max-md:px-3';

/** As placas da aba (filtros à esquerda, criar à direita). */
export const barraDaAba = 'flex flex-wrap items-center gap-1.5 border-b border-sv-regua px-[18px] py-3 max-md:px-3 max-md:py-2.5';

/** O título de um bloco dentro da aba (Modelos de e-mail, Quem autoriza…). */
export const tituloDeBloco = 'font-placa text-[21px] font-extrabold uppercase leading-none tracking-[0.03em]';

/** Um bloco de conteúdo: régua em cima, sem cartão. */
export const bloco = 'grid gap-3 border-b border-sv-regua px-[18px] py-4 max-md:px-3';

/** O quadro que diz o efeito de uma escolha (Quem passa a ver). */
export const quadro = 'grid gap-[7px] rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 pb-[11px] pt-2.5';

export const cabecaDaTabela =
  'sticky top-0 z-[2] whitespace-nowrap border-b-2 border-sv-regua-forte bg-sv-chao px-2 pb-1.5 pt-2 text-left text-[12px] font-semibold text-sv-tinta-2';

export const recemCor = 'bg-[color-mix(in_srgb,var(--sv-amarelo)_22%,var(--sv-placa))]';
