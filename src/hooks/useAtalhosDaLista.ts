import { useEffect, useRef, type RefObject } from 'react';

/**
 * OS ATALHOS DAS TELAS DE LISTA COM FICHA AO LADO (Terceiros, Gestão): Ctrl K busca,
 * J/K (ou ↑/↓) anda, Enter abre, Esc fecha. Nasceu dentro da TerceirosView e saiu quando a
 * Gestão precisou do mesmo teclado: duas cópias divergiriam na primeira correção.
 */
export interface AtalhosDaLista {
  /** Sem acesso à tela, o teclado não é ouvido. */
  ativo: boolean;
  /** A tela inteira: o que estiver aberto FORA dela não é dela para fechar. */
  raizRef: RefObject<HTMLElement | null>;
  buscaRef: RefObject<HTMLInputElement | null>;
  /** Quantas linhas a lista tem agora. Sem linha, J/K/Enter não fazem nada. */
  total: number;
  /** Lista carregando ou que não carregou: J/K/Enter e as teclas da tela ficam mudos. */
  travado?: boolean;
  onMover: (passo: 1 | -1) => void;
  onAbrir: () => void;
  /** Esc com algo da própria tela aberto por cima (um menu). Devolve `true` se fechou. */
  onEscapePrimeiro?: () => boolean;
  /** Esc fora de campo de texto: fecha a ficha ou o painel. */
  onFechar?: () => void;
  /** Teclas próprias da tela (N = novo terceiro). Devolve `true` se tratou. */
  onTecla?: (tecla: string) => boolean;
}

/**
 * ⚠️ MODAL ABERTO, A LISTA POR TRÁS NÃO SE MEXE. A guarda antiga só olhava
 * `dialog[open]`, mas o `ModalShell` e o visualizador de anexo do App são
 * `div role="dialog" aria-modal="true"`: com um deles aberto, J/K andava a lista
 * escondida e Enter abria outra OS por baixo do modal.
 */
const modalAberto = () => Boolean(document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'));

/**
 * ↑/↓ ANDAM COMO J/K (pedido do dono, 17/12), menos onde as setas já são de alguém: campo
 * de texto (o `digitando` já tira), texto editável, componente que anda por setas (rádio,
 * lista de opções, menu, abas, a busca com sugestões) e menu aberto, com o foco no botão
 * que o abriu ou dentro dele. A Triagem anda a própria fila pelas setas e marca o evento
 * (`defaultPrevented`): aí também não, ou a fila andaria duas casas.
 */
const COMPONENTES_COM_SETAS =
  '[role="radiogroup"], [role="radio"], [role="listbox"], [role="option"], [role="menu"], [role="menubar"], [role="menuitem"], [role="tablist"], [role="tab"], [role="tree"], [role="treegrid"], [role="grid"], [role="slider"], [role="spinbutton"], [role="combobox"]';
function setasSaoDeOutro(ativoEl: HTMLElement | null): boolean {
  if (!ativoEl || ativoEl === document.body) return false;
  if (ativoEl.isContentEditable || ativoEl.closest(COMPONENTES_COM_SETAS)) return true;
  return [...document.querySelectorAll('[aria-expanded="true"]')].some(botao => botao.parentElement?.contains(ativoEl));
}

export function useAtalhosDaLista(opcoes: AtalhosDaLista) {
  const atual = useRef(opcoes);
  // Lido na hora da tecla: o ouvinte fica um só, e as funções da tela são sempre as do último render.
  useEffect(() => {
    atual.current = opcoes;
  });

  useEffect(() => {
    if (!opcoes.ativo) return;
    const ouvir = (event: KeyboardEvent) => {
      const o = atual.current;
      if (modalAberto()) return;
      const ativoEl = document.activeElement as HTMLElement | null;
      const digitando = Boolean(ativoEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ativoEl.tagName));
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        o.buscaRef.current?.focus();
        o.buscaRef.current?.select();
        return;
      }
      if (event.key === 'Escape') {
        if (o.onEscapePrimeiro?.()) return;
        // ⚠️ Esc com um menu de FORA da tela aberto (o de Temas, na barra do App) é
        // daquele menu: o App o fecha no mesmo Esc, e fechar a ficha junto seria
        // gastar duas ações com uma tecla.
        const raiz = o.raizRef.current;
        const foraAberto = [...document.querySelectorAll('[aria-expanded="true"]')].some(el => !raiz?.contains(el));
        if (foraAberto) return;
        if (digitando) ativoEl?.blur();
        else o.onFechar?.();
        return;
      }
      if (digitando || event.ctrlKey || event.metaKey || event.altKey) return;
      if (o.travado) return;
      if (o.onTecla?.(event.key)) {
        event.preventDefault();
        return;
      }
      if (!o.total) return;
      if (event.key === 'j' || event.key === 'k') {
        event.preventDefault();
        o.onMover(event.key === 'j' ? 1 : -1);
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (event.shiftKey || event.defaultPrevented || setasSaoDeOutro(ativoEl)) return;
        // Sem isto a página (ou a lista) rolaria junto com a linha marcada.
        event.preventDefault();
        o.onMover(event.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      // Enter num botão é do botão; o da lista só vale fora de controles.
      if (event.key === 'Enter' && !ativoEl?.closest('button, a, summary, dialog')) o.onAbrir();
    };
    document.addEventListener('keydown', ouvir);
    return () => document.removeEventListener('keydown', ouvir);
  }, [opcoes.ativo]);
}
