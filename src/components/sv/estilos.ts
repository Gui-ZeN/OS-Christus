/**
 * As classes da Sinalização de Obra que as páginas públicas repetem (12/2026).
 *
 * Strings, e não componentes: o campo e o botão já são elementos nativos com dezenas
 * de props cada, e embrulhá-los só para trocar a classe não compraria nada.
 *
 * O foco é `outline` azul. ⚠️ Em `button`, `input`, `select`, `textarea` e `a[href]`
 * quem desenha o anel é a regra global de `index.css` (fora de `@layer`, vence o
 * Tailwind); `PaginaPublica` a deixa azul trocando a variável que ela lê. As classes
 * abaixo valem onde a regra global não alcança (o `summary` do `details`).
 */
export const foco =
  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sv-azul';

/** 16px de corpo no campo: abaixo disso o Safari do iPhone dá zoom ao focar. */
export const campo =
  'w-full rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-3 text-[16px] text-sv-tinta placeholder:text-sv-tinta-3 focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-sv-azul disabled:cursor-not-allowed disabled:border-sv-regua disabled:bg-sv-chao';

export const campoComErro = 'border-sv-vermelho';

export const rotulo = 'mb-1.5 block text-[14px] font-semibold text-sv-tinta-2';

/** A ação principal da tela: azul, uma por bloco. */
export const botaoAcao = `inline-flex h-12 items-center justify-center gap-2 rounded-[3px] border-2 border-sv-azul bg-sv-azul px-5 font-placa text-[15px] font-bold uppercase tracking-[0.05em] text-sv-sobre-azul hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:brightness-100 ${foco}`;

/** Ação de apoio: placa branca de borda preta, como as placas-filtro da Gestão. */
export const botaoApoio = `inline-flex h-12 items-center justify-center gap-2 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-5 font-placa text-[15px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-sv-placa ${foco}`;

/** Link de texto (Voltar, ações leves). */
export const botaoTexto = `inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-sv-tinta-2 hover:text-sv-tinta ${foco}`;
