import { useRef, useState } from 'react';
import { AlertaCirculoIcon, CarregandoIcon, LixeiraIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPerigoCheia } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { deleteTicketInApi } from '../../services/ticketsApi';
import type { Ticket } from '../../types';
import { mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';

/**
 * EXCLUIR OS NA GESTÃO NOVA (F3.2, 12/2026), só para o Admin. Herdado da Caixa
 * (`handleDeleteTicket` e o modal "Serão excluídos"), que sai na virada.
 *
 * ⚠️ QUEM NEGA É O SERVIDOR (`api/tickets.js`, DELETE, `requireAdminUser`): esconder o
 * item do Gestor é conforto. Um 403 aqui cai no erro do modal como qualquer outro.
 *
 * ⚠️ NÃO SE DESFAZ. O foco começa no "Cancelar" (Enter num modal destrutivo não pode
 * apagar nada), o botão de confirmar diz o que faz e de qual OS, e um clique a mais com
 * o pedido no ar não manda um segundo DELETE (o ref segura antes de o estado mudar).
 * Com o erro, o modal fica aberto e diz o que o servidor disse.
 */
export function ModalExcluirOs({
  ticketId,
  onFechar,
  onExcluida,
  focoDeVolta,
}: {
  ticketId: string;
  onFechar: () => void;
  /** A OS foi apagada no servidor: a tela fecha o painel, limpa a URL e avisa. */
  onExcluida: (id: string) => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const { tickets } = useApp();
  const ticket = tickets.find(item => item.id === ticketId);
  if (!ticket) return null;
  return <Excluir ticket={ticket} onFechar={onFechar} onExcluida={onExcluida} focoDeVolta={focoDeVolta} />;
}

function Excluir({
  ticket,
  onFechar,
  onExcluida,
  focoDeVolta,
}: {
  ticket: Ticket;
  onFechar: () => void;
  onExcluida: (id: string) => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const [excluindo, setExcluindo] = useState(false);
  const emCurso = useRef(false);
  const [erro, setErro] = useState('');

  const excluir = async () => {
    if (emCurso.current) return;
    emCurso.current = true;
    setExcluindo(true);
    setErro('');
    try {
      await deleteTicketInApi(ticket.id);
      onExcluida(ticket.id);
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir a OS.'));
    } finally {
      emCurso.current = false;
      setExcluindo(false);
    }
  };

  return (
    <Dialogo
      titulo={`Excluir ${ticket.id}`}
      subtitulo={repairMojibake(ticket.subject)}
      onFechar={onFechar}
      ocupado={excluindo}
      focoDeVolta={focoDeVolta}
      largura="w-[min(480px,calc(100vw-32px))]"
    >
      <div className="grid gap-2 text-[14px]">
        <p>Esta ação remove a OS e todos os registros relacionados no Firebase. Não tem como desfazer.</p>
        <div className="border-l-[3px] border-sv-vermelho bg-sv-chao px-3 py-2">
          <p className="font-semibold">Serão excluídos:</p>
          <p className="text-sv-tinta-2">
            ticket, cotações, contrato, lançamentos, medições, conversa por e-mail e anexos vinculados.
          </p>
        </div>
      </div>

      {/* Sempre montada: região viva que nasce junto com o texto não é lida. */}
      <div role="alert">
        {erro ? (
          <p className="mt-3 flex items-start gap-1.5 text-[14px] text-sv-tinta [overflow-wrap:anywhere]">
            <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
            {erro}
          </p>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap justify-end gap-1.5">
        {/* `aria-disabled`, e não `disabled`: o botão desligado perde o foco no meio do pedido. */}
        <button
          type="button"
          data-foco-inicial
          className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60`}
          aria-disabled={excluindo || undefined}
          onClick={() => {
            if (!excluindo) onFechar();
          }}
        >
          Cancelar
        </button>
        <button
          type="button"
          className={`${acaoPerigoCheia} aria-disabled:cursor-wait`}
          aria-disabled={excluindo || undefined}
          onClick={() => void excluir()}
        >
          {excluindo ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <LixeiraIcon size={16} />}
          {excluindo ? 'Excluindo…' : `Excluir ${ticket.id}`}
        </button>
      </div>
    </Dialogo>
  );
}
