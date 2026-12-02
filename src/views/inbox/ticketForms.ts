import type { Ticket } from '../../types';
import { formatInputDateTime } from '../../utils/date';

/**
 * Estado inicial do formulario de dados da OS — extraido do god-file
 * `src/views/InboxView.tsx`. E a ponte entre o documento salvo e os <input> da
 * tela: define os defaults e o formato que cada campo espera.
 */

export interface TicketDetailsFormState {
  subject: string;
  requester: string;
  requesterEmail: string;
  time: string;
  sector: string;
  location: string;
  macroServiceId: string;
  serviceCatalogId: string;
}

export function createTicketDetailsFormState(ticket?: Ticket): TicketDetailsFormState {
  return {
    subject: ticket?.subject || '',
    requester: ticket?.requester || '',
    requesterEmail: ticket?.requesterEmail || '',
    time: formatInputDateTime(ticket?.time),
    sector: ticket?.sector || '',
    location: ticket?.location || '',
    macroServiceId: ticket?.macroServiceId || '',
    serviceCatalogId: ticket?.serviceCatalogId || '',
  };
}
