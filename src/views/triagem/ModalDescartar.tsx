import { useEffect, useRef, useState } from 'react';
import { CarregandoIcon, LixeiraIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPerigoCheia } from '../../components/sv/denso';
import { ApiError } from '../../services/apiClient';
import { dismissDroppedInbound, type DroppedInboundItem } from '../../services/droppedInboundApi';
import { mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';
import { AvisoDoModal, type Desfecho } from './AvisoDoModal';

/**
 * DESCARTAR (F3.6): confirmação própria, com o foco no Cancelar — Enter num modal que
 * tira coisa não pode tirar nada. Descartar NÃO leva as irmãs da conversa (o servidor
 * só marca esta), e o modal diz isso quando há irmãs na fila.
 *
 * Duplo clique: o ref trava antes de o estado mudar; o botão fica `aria-disabled` (não
 * `disabled`, que tiraria o foco do modal no meio do pedido).
 */
export function ModalDescartar({
  item,
  irmas,
  onFechar,
  onFeito,
  onConflito,
}: {
  item: DroppedInboundItem;
  irmas: number;
  onFechar: () => void;
  onFeito: () => void;
  /** 409: outra pessoa decidiu. Fechar recarrega a fila. */
  onConflito: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const emCurso = useRef(false);
  const [desfecho, setDesfecho] = useState<Desfecho | null>(null);

  const descartar = async () => {
    if (emCurso.current || desfecho?.tipo === 'conflito') return;
    emCurso.current = true;
    setOcupado(true);
    setDesfecho(null);
    try {
      await dismissDroppedInbound(item.id);
      onFeito();
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 409) setDesfecho({ tipo: 'conflito' });
      else setDesfecho({ tipo: 'erro', texto: mensagemDeErro(erro, 'O servidor não respondeu.') });
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  };

  const conflito = desfecho?.tipo === 'conflito';
  // O botão que tinha o foco some com o 409: o foco vai para a única saída que sobrou.
  const fecharRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (conflito) fecharRef.current?.focus();
  }, [conflito]);
  const assunto = repairMojibake(item.subject) || '(sem assunto)';

  return (
    <Dialogo
      titulo="Descartar a mensagem?"
      onFechar={conflito ? onConflito : onFechar}
      ocupado={ocupado}
      largura="w-[min(470px,calc(100vw-32px))]"
    >
      <div className="grid gap-2 text-[14px] text-sv-tinta-2">
        <p>
          <b className="text-sv-tinta">{assunto}</b>, de {item.fromEmail || 'remetente desconhecido'}.
        </p>
        <p>Sai da triagem sem ir para nenhuma OS e não volta para a fila. O e-mail original continua no Gmail.</p>
        {irmas > 0 && (
          <p>
            {irmas === 1
              ? 'A outra mensagem da mesma conversa continua'
              : `As outras ${irmas} mensagens da mesma conversa continuam`}{' '}
            na fila: descartar não leva junto.
          </p>
        )}
      </div>

      <AvisoDoModal desfecho={desfecho} />

      <div className="mt-4 flex flex-wrap justify-end gap-1.5">
        <button
          type="button"
          ref={fecharRef}
          data-foco-inicial
          className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60`}
          aria-disabled={ocupado || undefined}
          onClick={() => {
            if (!ocupado) (conflito ? onConflito : onFechar)();
          }}
        >
          {conflito ? 'Fechar e ir para a próxima' : 'Cancelar'}
        </button>
        {!conflito && (
          <button
            type="button"
            className={`${acaoPerigoCheia} aria-disabled:cursor-wait`}
            aria-disabled={ocupado || undefined}
            onClick={() => void descartar()}
          >
            {ocupado ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <LixeiraIcon size={16} />}
            {ocupado ? 'Descartando…' : 'Descartar'}
          </button>
        )}
      </div>
    </Dialogo>
  );
}
