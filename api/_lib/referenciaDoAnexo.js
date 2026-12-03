import { findAttachmentReference } from './attachmentAccess.js';
import { TICKET_HISTORY_SUBCOLLECTION } from './tickets.js';

// Subcoleções de compras com anexo, na ordem em que a busca as consulta.
const COLECOES_DE_COMPRAS = ['quotes', 'contracts', 'payments', 'measurements'];

/**
 * ONDE UM ANEXO ESTÁ GRAVADO NA OS — a mesma resposta para o download e para o e-mail.
 *
 * Saiu de `api/attachments.js` (F2.2a, 03/12/2026) quando o e-mail passou a exigir
 * referência gravada (seguranca, M2): até ali o `resolveOutboundAttachments` aceitava
 * qualquer arquivo na pasta da OS, e um arquivo SUBIDO mas nunca registrado (ou o de uma
 * pasta que o papel não lê) saía anexado. Duas cópias desta busca divergiriam em silêncio.
 *
 * Ordem: o documento da OS (inclui o histórico embutido), as compras, e a subcoleção de
 * histórico só quando ela é a fonte da verdade (o embutido guarda só a janela recente).
 * As leituras são feitas uma vez e reaproveitadas entre os anexos de um mesmo pedido.
 *
 * @returns {(locator: {path: string, driveFileId?: string|null}) => Promise<object|null>}
 */
export function buscadorDeReferencia(ticketRef, ticketData) {
  let compras = null;
  let historico = null;
  return async locator => {
    const noDocumento = findAttachmentReference(ticketData || {}, locator);
    if (noDocumento) return noDocumento;

    compras ??= (await Promise.all(COLECOES_DE_COMPRAS.map(nome => ticketRef.collection(nome).get())))
      .flatMap(snap => snap.docs.map(doc => doc.data() || {}));
    for (const fonte of compras) {
      const achada = findAttachmentReference(fonte, locator);
      if (achada) return achada;
    }

    if (ticketData?.historySubcollectionReady !== true) return null;
    historico ??= (await ticketRef.collection(TICKET_HISTORY_SUBCOLLECTION).get()).docs.map(doc => doc.data() || {});
    for (const entrada of historico) {
      const achada = findAttachmentReference(entrada, locator);
      if (achada) return achada;
    }
    return null;
  };
}
