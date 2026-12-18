/**
 * As classes das telas de escritório na Sinalização de Obra (12/2026): Terceiros e
 * Gestão, tiradas dos protótipos aprovados (`.impeccable/prototipo/terceiros.html` e
 * `gestao.html`). Nasceram em `views/terceiros/estilos.ts` e subiram para cá quando a
 * Gestão passou a usar as mesmas placas: uma view não importa da outra.
 *
 * São mais densas que as de `components/sv/estilos.ts`, que servem as páginas sem
 * login (alvo de toque, 48px). Aqui é desktop de escritório com a lista ao lado.
 *
 * ⚠️ DOIS DESVIOS DO PROTÓTIPO, os dois por contraste (WCAG):
 *   - a borda dos controles "leves" era `--regua` (1,32:1 sobre o chão, abaixo dos
 *     3:1 de contorno de controle); aqui é `--tinta-3` (4,39:1);
 *   - as linhas que recuam com a ficha aberta usavam `--recuo` (3,71:1, abaixo de
 *     4,5:1 para texto); aqui usam `--tinta-2` (7,13:1). O recuo continua lendo,
 *     porque a linha aberta ganha fundo azul-claro, tinta cheia e o marcador.
 */
const base = 'active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 disabled:active:translate-y-0';

/** Ação de apoio: placa branca de borda preta. `aria-pressed` vira placa preta. */
export const acao = `inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-3 font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao aria-pressed:bg-sv-tinta aria-pressed:text-sv-chao ${base}`;

/** Ação de apoio em contorno azul (Editar, no painel da OS): chama mais que a preta, menos que a cheia. */
export const acaoContornoAzul = `inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-2 border-sv-azul bg-sv-placa px-3 font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-azul hover:bg-sv-azul-claro ${base}`;

/** A ação principal do bloco: azul. */
export const acaoPrincipal = `inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-2 border-sv-azul bg-sv-azul px-3 font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-sobre-azul hover:brightness-110 ${base}`;

/** Ação que tira alguma coisa (Desativar): contorno vermelho; cheia na confirmação. */
export const acaoPerigo = `inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-2 border-sv-vermelho bg-sv-placa px-3 font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-vermelho hover:bg-sv-chao ${base}`;
export const acaoPerigoCheia = `inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-2 border-sv-vermelho bg-sv-vermelho px-3 font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-sobre-vermelho hover:brightness-110 ${base}`;

/** Placa-filtro (Todos, Com OS abertas…): pressionada vira preta. */
export const placaFiltro = `inline-flex h-8 shrink-0 items-center gap-2 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-[11px] font-placa text-[14px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao aria-pressed:bg-sv-tinta aria-pressed:text-sv-chao ${base}`;
/** A placa amarela (Cadastro incompleto): pressionada vira amarela, não preta. */
export const placaFiltroAmarela = `inline-flex h-8 shrink-0 items-center gap-2 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-[11px] font-placa text-[14px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao aria-pressed:bg-sv-amarelo aria-pressed:text-sv-sobre-amarelo ${base}`;
/** A placa vermelha (Travadas, na Gestão): contorno vermelho; pressionada, cheia. */
export const placaFiltroVermelha = `inline-flex h-8 shrink-0 items-center gap-2 rounded-[3px] border-2 border-sv-vermelho bg-sv-placa px-[11px] font-placa text-[14px] font-bold uppercase tracking-[0.05em] text-sv-vermelho hover:bg-sv-chao aria-pressed:bg-sv-vermelho aria-pressed:text-sv-sobre-vermelho ${base}`;
/** A placa azul (Goteira, na Gestão). */
export const placaFiltroAzul = `inline-flex h-8 shrink-0 items-center gap-2 rounded-[3px] border-2 border-sv-azul bg-sv-placa px-[11px] font-placa text-[14px] font-bold uppercase tracking-[0.05em] text-sv-azul hover:bg-sv-chao aria-pressed:bg-sv-azul aria-pressed:text-sv-sobre-azul ${base}`;
/** Placa leve (Especialidade, Mostrar inativos, Editar especialidades). */
export const placaLeve = `inline-flex h-8 shrink-0 items-center gap-2 rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-sv-placa px-[11px] font-placa text-[14px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao aria-pressed:border-sv-regua-forte aria-pressed:bg-sv-tinta aria-pressed:text-sv-chao aria-expanded:border-sv-regua-forte ${base}`;

/** O número dentro da placa: Barlow normal, algarismos tabulares. */
export const numeroDaPlaca = 'font-sv text-[14px] font-semibold normal-case tracking-normal tabular-nums';

/** Botão "Nome / Mais OS abertas" da ordem. */
export const modo = `h-7 rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-transparent px-2 font-placa text-[12px] font-bold uppercase tracking-[0.06em] text-sv-tinta-2 aria-pressed:border-sv-regua-forte aria-pressed:bg-sv-tinta aria-pressed:text-sv-chao ${base}`;

/** Link de texto (adicionar, limpar busca, Abrir X). 24px de alvo. */
export const linkBotao = 'inline-flex min-h-6 items-center border-0 bg-transparent p-0 font-semibold text-sv-azul underline underline-offset-[3px] hover:no-underline';

/** Botão só de ícone (fechar, copiar). Com ícone de 16px dá 28px; `p-1` dá 24px. */
export const botaoIcone = 'inline-flex shrink-0 items-center justify-center rounded-[3px] border-0 bg-transparent p-1.5 text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-tinta';

/** Placa de estado (Ativo, Inativo, Fase seguinte): não é botão. */
export const sinal = 'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-2.5 font-placa text-[14px] font-extrabold uppercase tracking-[0.06em]';
export const sinalTracejado = 'inline-flex shrink-0 items-center gap-1.5 rounded-[3px] border-2 border-dashed border-sv-tinta-3 px-2 font-placa font-extrabold uppercase tracking-[0.06em] text-sv-tinta-2';

/** Campo do formulário da ficha. */
export const campo = 'h-9 w-full min-w-0 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-2 text-[14px] text-sv-tinta placeholder:text-sv-tinta-3 focus-visible:border-sv-azul';
export const rotuloDoCampo = 'text-[12px] font-semibold text-sv-tinta-2';

/**
 * Escolha dentro de um modal (etapa, pessoa, prazo): placa menor; marcada, amarela.
 * Ocupada (gravando) fica `aria-disabled`, e não `disabled`: o botão desligado perde o
 * foco, e o foco ia parar no `body` no meio do modal.
 */
export const escolha = `inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-[9px] py-0.5 text-left font-placa text-[13px] font-bold uppercase leading-tight tracking-[0.05em] text-sv-tinta hover:bg-sv-chao aria-pressed:bg-sv-amarelo aria-pressed:text-sv-sobre-amarelo aria-disabled:cursor-wait aria-disabled:opacity-60 ${base}`;
/** A escolha que tira a OS do fluxo (Cancelar OS): contorno vermelho; marcada, cheia. */
export const escolhaPerigo = `inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-[3px] border-2 border-sv-vermelho bg-sv-placa px-[9px] py-0.5 text-left font-placa text-[13px] font-bold uppercase leading-tight tracking-[0.05em] text-sv-vermelho hover:bg-sv-chao aria-pressed:bg-sv-vermelho aria-pressed:text-sv-sobre-vermelho aria-disabled:cursor-wait aria-disabled:opacity-60 ${base}`;

/** Especialidade como tag na lista (não é controle). */
export const tag = 'inline-flex h-[22px] items-center rounded-[3px] border-[1.5px] border-sv-regua px-[7px] text-[12.5px] text-sv-tinta-2';
