import { useEffect, useId, useRef, useState } from 'react';
import { AbrirForaIcon, LixeiraIcon, MaisOpcoesIcon } from '../../components/icons/src';
import { botaoIcone } from '../../components/sv/denso';

/**
 * O "⋯" DO CABEÇALHO DO PAINEL DA OS (F3.2, 12/2026): o que é raro demais para ter botão
 * à vista. Hoje, "Ver como o solicitante vê" e, só para o Admin, "Excluir OS".
 *
 * O mesmo padrão do menu da conta da Moldura (`MenuDaConta`): botão que mostra/esconde um
 * grupo de botões comuns (disclosure, não `role="menu"`), alcançados pelo Tab. Fecha com
 * Esc (o foco volta ao "⋯"), clique fora e Tab para fora dele.
 *
 * ⚠️ O ESC É DESTE MENU: ouvido na CAPTURA e parado ali. Sem isso o mesmo Esc chegava ao
 * `useAtalhosDaLista` da Gestão, que fecharia o painel inteiro junto com o menu.
 *
 * ⚠️ ITEM QUE ABRE MODAL DEVOLVE O FOCO AO "⋯" ANTES: o `Dialogo` guarda quem tinha o
 * foco para devolver ao fechar, e o item some junto com o menu. Sem isto o foco voltava
 * para o `body` ao cancelar.
 */
export function MenuDaOs({
  trackingToken,
  onExcluir,
}: {
  /** Sem token, não há página de acompanhamento: o item não aparece. */
  trackingToken?: string | null;
  /** Só chega para o Admin com a OS na lista. */
  onExcluir?: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const idDoMenu = useId();

  useEffect(() => {
    if (!aberto) return;
    const fora = (event: MouseEvent) => {
      if (raizRef.current && !raizRef.current.contains(event.target as Node)) setAberto(false);
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setAberto(false);
      botaoRef.current?.focus();
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc, true);
    };
  }, [aberto]);

  if (!trackingToken && !onExcluir) return null;

  const verComoOSolicitante = () => {
    // A página pública, a mesma do link que o solicitante recebe (`handleOpenTracking` da Caixa).
    const url = `${window.location.origin}/?tracking=${encodeURIComponent(trackingToken || '')}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    setAberto(false);
  };

  const item =
    'flex min-h-8 w-full items-center gap-2 rounded-[2px] border-0 bg-transparent px-2 text-left text-[14px] hover:bg-sv-chao';

  return (
    <div
      ref={raizRef}
      className="relative"
      onBlur={event => {
        // Tab para fora fecha; `null` é a janela perdendo o foco, que não é sair do menu.
        const destino = event.relatedTarget as Node | null;
        if (aberto && destino && !raizRef.current?.contains(destino)) setAberto(false);
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        aria-expanded={aberto}
        aria-controls={aberto ? idDoMenu : undefined}
        aria-label="Mais ações da OS"
        title="Mais ações"
        onClick={() => setAberto(atual => !atual)}
        className={`${botaoIcone} aria-expanded:bg-sv-chao aria-expanded:text-sv-tinta`}
      >
        <MaisOpcoesIcon size={16} />
      </button>
      {aberto && (
        <div
          id={idDoMenu}
          role="group"
          aria-label="Mais ações da OS"
          className="absolute right-0 top-[calc(100%+6px)] z-[20] grid w-[248px] gap-0.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-1.5 text-sv-tinta shadow-[0_8px_20px_var(--sv-sombra)]"
        >
          {trackingToken && (
            <button type="button" className={`${item} text-sv-tinta`} onClick={verComoOSolicitante}>
              <AbrirForaIcon size={14} className="shrink-0 text-sv-tinta-2" />
              Ver como o solicitante vê
            </button>
          )}
          {onExcluir && (
            <div className={trackingToken ? 'mt-0.5 border-t border-sv-regua pt-1' : undefined}>
              <button
                type="button"
                aria-haspopup="dialog"
                className={`${item} font-semibold text-sv-vermelho`}
                onClick={() => {
                  botaoRef.current?.focus();
                  setAberto(false);
                  onExcluir();
                }}
              >
                <LixeiraIcon size={14} className="shrink-0" />
                Excluir OS
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
