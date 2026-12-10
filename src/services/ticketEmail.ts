import { Ticket } from '../types';
import { getAuthenticatedActorHeaders } from './actorHeaders';
import { UserFacingError } from '../utils/errorMessage';
import { avisoChegaAoSolicitante } from '../../api/_lib/avisoAoSolicitante.js';
/**
 * ⚠️ A RESPOSTA AO SOLICITANTE SAIU DAQUI (F2.2b-1, 10/12/2026). `notifyTicketPublicReply`
 * montava no navegador o e-mail inteiro (destinatário, cópias, título, corpo) e o mandava ao
 * `route=send` livre. Agora a ação `escrever` enfileira e o servidor monta
 * (api/_lib/respostaAoSolicitante.js); a tela só pede a entrega pelo `outboxKey`
 * (ticketsApi.ts `entregarEmailAgora`). As regras de destinatário continuam em
 * `ticketEmail/destinatarios`.
 */

async function postEmail(payload: Record<string, unknown>, options?: { throwOnError?: boolean }) {
  try {
    const headers = await getAuthenticatedActorHeaders();
    const response = await fetch('/api/mail?route=send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const json = await response.json().catch(() => null);
      const error = new Error(json?.error || 'Falha ao enviar e-mail.');
      if (options?.throwOnError) {
        throw error;
      }
      throw error;
    }
    return true;
  } catch (error) {
    console.error('[ticketEmail] envio falhou', error);
    if (options?.throwOnError) {
      throw error instanceof Error ? error : new UserFacingError('Falha ao enviar e-mail.');
    }
    return false;
  }
}

/**
 * Esta troca de etapa gera aviso ao solicitante? A tela pergunta ANTES de oferecer o
 * checkbox "avisar quem abriu". A regra é a do servidor (02/12/2026): é ele que monta
 * e manda o aviso, e duas cópias da regra divergiriam em silêncio.
 */
export const shouldNotifyRequesterForStatus: (ticket: Ticket, status: string, previousStatus: string) => boolean =
  avisoChegaAoSolicitante;

export async function dispatchPaymentOutbox(ticketId: string, outboxKey: string) {
  await postEmail({
    ticketId,
    outboxKey,
  }, { throwOnError: true });
}
