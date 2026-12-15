import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertaCirculoIcon, CarregandoIcon } from '../icons/src';
import { Dialogo } from './Dialogo';
import { acao, acaoPerigoCheia } from './denso';

/**
 * CONFIRMAÇÃO DO CATÁLOGO (F3.7): desativar macroserviço e excluir. Subiu de
 * `views/catalogo` na F3.8, quando Configurações passou a excluir sede, região e
 * usuário pelo mesmo modal (uma view não importa da outra). O foco começa no
 * Cancelar — Enter num modal que tira coisa não pode tirar nada.
 *
 * Recusa do servidor (o 409 de "já tem OS classificadas") fica no próprio modal, com a
 * saída que resolve: "Desativar em vez disso", quando o item ainda está ativo.
 */
export function ModalConfirmar({
  titulo,
  children,
  rotulo,
  verboDoErro,
  onConfirmar,
  emVezDisso,
  onFechar,
}: {
  titulo: string;
  children: ReactNode;
  rotulo: ReactNode;
  /** "Não excluiu.", "Não desativou." */
  verboDoErro: string;
  /** Devolve a mensagem de erro, ou nada se deu certo (quem chamou fecha o modal). */
  onConfirmar: () => Promise<string | void>;
  emVezDisso?: { rotulo: string; fazer: () => void };
  onFechar: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const emCurso = useRef(false);
  const saidaRef = useRef<HTMLButtonElement>(null);
  const fecharRef = useRef<HTMLButtonElement>(null);

  // O botão que tinha o foco some com a recusa: o foco vai para a saída que sobrou.
  useEffect(() => {
    if (erro) (saidaRef.current || fecharRef.current)?.focus();
  }, [erro]);

  const confirmar = async () => {
    if (emCurso.current || erro) return;
    emCurso.current = true;
    setOcupado(true);
    try {
      const falha = await onConfirmar();
      if (falha) setErro(falha);
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  };

  return (
    <Dialogo titulo={titulo} onFechar={onFechar} ocupado={ocupado} largura="w-[min(460px,calc(100vw-32px))]">
      <div className="grid gap-2 text-[14px] text-sv-tinta-2 [&_b]:text-sv-tinta">{children}</div>
      <div role="alert">
        {erro && (
          <div className="mt-3 flex items-start gap-2.5 rounded-[3px] border-2 border-sv-vermelho px-3 py-2.5 text-[13.5px]">
            <AlertaCirculoIcon size={20} className="shrink-0 text-sv-vermelho" />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <b className="block text-sv-vermelho">{verboDoErro}</b>
              {erro}
            </div>
          </div>
        )}
      </div>
      <div className="-mx-[18px] -mb-4 mt-4 flex flex-wrap justify-end gap-1.5 border-t border-sv-regua px-[18px] py-3">
        <button
          type="button"
          ref={fecharRef}
          data-foco-inicial
          className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60`}
          aria-disabled={ocupado || undefined}
          onClick={() => {
            if (!ocupado) onFechar();
          }}
        >
          {erro ? 'Fechar' : 'Cancelar'}
        </button>
        {erro && emVezDisso && (
          <button type="button" ref={saidaRef} className={acao} onClick={emVezDisso.fazer}>
            {emVezDisso.rotulo}
          </button>
        )}
        {!erro && (
          <button
            type="button"
            className={`${acaoPerigoCheia} aria-disabled:cursor-wait`}
            aria-disabled={ocupado || undefined}
            onClick={() => void confirmar()}
          >
            {ocupado && <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />}
            {ocupado ? 'Um momento…' : rotulo}
          </button>
        )}
      </div>
    </Dialogo>
  );
}
