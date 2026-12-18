import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { FecharIcon } from '../icons/src';
import { botaoIcone } from './denso';

/**
 * O MODAL DAS AÇÕES DA GESTÃO NOVA (F2.1e, 12/2026), na Sinalização de Obra.
 *
 * `<dialog>` nativo com `showModal()`: o navegador deixa o resto da página INERTE (nem
 * clique nem Tab chegam lá) e o `useAtalhosDaLista` o reconhece por `dialog[open]`, então
 * J/K/E/R/A/Esc da lista ficam mudos com ele aberto. Por cima do nativo, o que ele não
 * garante sozinho:
 *
 *  · FOCO INICIAL NA AÇÃO PRINCIPAL (`data-foco-inicial`), nunca no X. ⚠️ O `ModalShell`
 *    antigo focava o primeiro botão, que é o fechar: o "E, Enter" da lista FECHAVA o modal
 *    em vez de trocar a etapa (medido pelo `operacao`, F2.1e);
 *  · o Tab dá a volta dentro do modal (no Chrome com interface, sairia para a barra);
 *  · o foco volta a quem abriu; se quem abriu sumiu (o "Reabrir" de uma OS que acabou de
 *    reabrir), vai para `focoDeVolta`;
 *  · Enter confirma (`onEnter`) fora de botão, link, `textarea` e `select` — nesses o
 *    Enter é do próprio controle;
 *  · com `ocupado` (gravando), Esc e o X não fecham: a resposta do servidor não teria
 *    onde aparecer.
 */
const FOCAVEIS =
  'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

const visiveis = (raiz: HTMLElement) =>
  [...raiz.querySelectorAll<HTMLElement>(FOCAVEIS)].filter(el => el.getClientRects().length > 0);

export interface DialogoProps {
  titulo: string;
  /** A linha de baixo do título (a OS e o assunto). */
  subtitulo?: ReactNode;
  onFechar: () => void;
  ocupado?: boolean;
  onEnter?: () => void;
  /** Para onde o foco vai se o botão que abriu não estiver mais na página. */
  focoDeVolta?: () => HTMLElement | null;
  /** Largura; o padrão cabe no 1024 com folga. */
  largura?: string;
  children: ReactNode;
}

export function Dialogo({
  titulo,
  subtitulo,
  onFechar,
  ocupado = false,
  onEnter,
  focoDeVolta,
  largura = 'w-[min(560px,calc(100vw-32px))]',
  children,
}: DialogoProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  const idSubtitulo = useId();
  // Lidos na hora do evento: o efeito de abrir roda uma vez só.
  const atual = useRef({ onFechar, ocupado, focoDeVolta });
  useEffect(() => {
    atual.current = { onFechar, ocupado, focoDeVolta };
  });

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    const quemAbriu = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialogo.open) dialogo.showModal();
    const alvo =
      dialogo.querySelector<HTMLElement>('[data-foco-inicial]') ||
      visiveis(dialogo).find(el => !el.hasAttribute('data-fechar')) ||
      dialogo;
    alvo.focus();
    return () => {
      // ⚠️ Fechar ANTES de devolver o foco: com o modal aberto o resto da página é inerte,
      // e o `focus()` em quem abriu não pegaria.
      if (dialogo.open) dialogo.close();
      const volta = quemAbriu?.isConnected ? quemAbriu : atual.current.focoDeVolta?.();
      volta?.focus();
    };
  }, []);

  const teclado = (event: KeyboardEvent<HTMLDialogElement>) => {
    const dialogo = ref.current;
    if (!dialogo) return;
    if (event.key === 'Tab') {
      const lista = visiveis(dialogo);
      if (lista.length === 0) {
        event.preventDefault();
        return;
      }
      const primeiro = lista[0];
      const ultimo = lista[lista.length - 1];
      if (event.shiftKey && (document.activeElement === primeiro || document.activeElement === dialogo)) {
        event.preventDefault();
        ultimo.focus();
      } else if (!event.shiftKey && document.activeElement === ultimo) {
        event.preventDefault();
        primeiro.focus();
      }
      return;
    }
    if (event.key !== 'Enter' || !onEnter || event.isDefaultPrevented() || event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if ((event.target as HTMLElement).closest('button, a[href], summary, textarea, select')) return;
    event.preventDefault();
    if (!ocupado) onEnter();
  };

  return (
    <dialog
      ref={ref}
      aria-modal="true"
      aria-labelledby={idTitulo}
      aria-describedby={subtitulo ? idSubtitulo : undefined}
      aria-busy={ocupado || undefined}
      tabIndex={-1}
      onKeyDown={teclado}
      onCancel={event => {
        // O Esc: quem fecha é o React (`onFechar`), para o estado da tela acompanhar.
        event.preventDefault();
        if (!atual.current.ocupado) atual.current.onFechar();
      }}
      onClose={() => {
        // O Chrome fecha sozinho no 2º Esc seguido sem clique no meio, mesmo com o
        // `cancel` barrado: a tela precisa saber que fechou. ⚠️ O evento chega DEPOIS (é
        // uma tarefa na fila): o `close()` do próprio efeito, no remonte do StrictMode,
        // chegaria com o modal já reaberto — por isso só vale se ele continuar fechado.
        const dialogo = ref.current;
        if (!dialogo?.isConnected || dialogo.open) return;
        // ⚠️ Gravando, reabre em vez de fechar (auditor, F2.1e): Esc, Esc com o pedido no ar
        // fechava o modal e um 409 do servidor sumia sem frase nenhuma na tela.
        if (atual.current.ocupado) {
          dialogo.showModal();
          dialogo.focus();
          return;
        }
        atual.current.onFechar();
      }}
      className={`m-auto max-h-[calc(100dvh-32px)] ${largura} overflow-hidden rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-0 font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul shadow-[0_12px_32px_var(--sv-sombra)] backdrop:bg-black/45 [--color-roman-primary:var(--sv-azul)]`}
    >
      <div className="flex max-h-[calc(100dvh-36px)] flex-col">
        <div className="flex items-start gap-3 border-b border-sv-regua px-[18px] pb-3 pt-3.5">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <h2 id={idTitulo} className="font-placa text-[24px] font-extrabold leading-tight">
              {titulo}
            </h2>
            {subtitulo && (
              <p id={idSubtitulo} className="text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">
                {subtitulo}
              </p>
            )}
          </div>
          <button
            type="button"
            data-fechar
            className={`${botaoIcone} -mr-1.5 aria-disabled:cursor-wait`}
            aria-label="Fechar (Esc)"
            title="Fechar (Esc)"
            aria-disabled={ocupado || undefined}
            onClick={() => {
              if (!ocupado) onFechar();
            }}
          >
            <FecharIcon size={16} />
          </button>
        </div>
        {/* ⚠️ `relative`: os rádios `sr-only` são `absolute`. Sem ele, ficavam presos ao <dialog>,
            fora da rolagem do corpo: focar um deles rolava o diálogo inteiro e escondia o
            cabeçalho (medido em 390×768, 18/12/2026). `scroll-pb`: com o pé que gruda embaixo (Triar, Trocar
            etapa), o Tab não para num campo escondido atrás dele. */}
        <div className="relative min-h-0 overflow-y-auto has-[.sticky]:scroll-pb-44 px-[18px] pb-4 pt-3">{children}</div>
      </div>
    </dialog>
  );
}
