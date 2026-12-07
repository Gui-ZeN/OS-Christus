import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CarregandoIcon } from '../../components/icons/src';
import { acao, acaoPerigoCheia } from '../../components/sv/denso';

/**
 * Confirmação em modal próprio, só para o que não se desfaz num clique (desativar,
 * tirar especialidade de quem tem).
 *
 * `<dialog>` nativo: o navegador prende o foco, fecha no Esc e devolve o foco a quem
 * abriu. O botão de confirmar trava enquanto a gravação corre, então o duplo clique
 * grava uma vez só.
 */
export function Confirmacao({
  aberta,
  titulo,
  children,
  rotulo,
  onConfirmar,
  onCancelar,
}: {
  aberta: boolean;
  titulo: string;
  children: ReactNode;
  rotulo: string;
  /** Pode ser assíncrono: o modal espera e só então fecha. */
  onConfirmar: () => Promise<void> | void;
  onCancelar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const idTitulo = useId();

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    if (aberta && !dialogo.open) dialogo.showModal();
    if (!aberta && dialogo.open) dialogo.close();
  }, [aberta]);

  const confirmar = async () => {
    if (ocupado) return;
    setOcupado(true);
    try {
      await onConfirmar();
    } finally {
      setOcupado(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={idTitulo}
      onCancel={event => {
        event.preventDefault();
        if (!ocupado) onCancelar();
      }}
      className="m-auto w-[min(440px,calc(100vw-32px))] rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-0 font-sv text-sv-tinta backdrop:bg-black/45 [--color-roman-primary:var(--sv-azul)]"
    >
      <div className="grid gap-2 px-[18px] pb-3.5 pt-4">
        <h2 id={idTitulo} className="font-placa text-[24px] font-extrabold leading-tight">
          {titulo}
        </h2>
        <div className="grid gap-2 text-[14px] text-sv-tinta-2 [&_b]:text-sv-tinta">{children}</div>
      </div>
      <div className="flex flex-wrap justify-end gap-1.5 border-t border-sv-regua px-[18px] py-3">
        <button type="button" className={acao} onClick={onCancelar} disabled={ocupado} autoFocus>
          Cancelar
        </button>
        <button type="button" className={acaoPerigoCheia} onClick={() => void confirmar()} disabled={ocupado}>
          {ocupado && <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />}
          {rotulo}
        </button>
      </div>
    </dialog>
  );
}
