import { resolveAttachmentPreviewType, type AttachmentPreviewItem } from '../context/AttachmentPreviewContext';
import type { Ticket } from '../types';

/**
 * OS ANEXOS DA OS, como o visualizador global os recebe (`openAttachment`, `items`).
 *
 * Nasceu dentro da Caixa (`ticketAttachmentItems`) e saiu quando o painel da Gestão
 * nova passou a abrir os mesmos anexos (F3.2): as duas telas leem daqui, e uma regra
 * de "anexo válido" corrigida numa não pode ficar velha na outra.
 *
 * Válido é o que tem por onde ser lido: o `path` do Storage, o arquivo no Drive ou a
 * `url` dos anexos antigos. O resto (registro sem arquivo) não entra na conta.
 */
export function anexosDaOs(ticket: Pick<Ticket, 'id' | 'attachments'>): AttachmentPreviewItem[] {
  return (ticket.attachments || [])
    .filter(anexo => anexo?.path || anexo?.driveFileId || anexo?.url)
    .map(anexo => ({
      title: anexo.name,
      type: resolveAttachmentPreviewType(anexo.contentType, anexo.name),
      url: anexo.url,
      ticketId: ticket.id,
      path: anexo.path,
      driveFileId: anexo.driveFileId,
    }));
}
