import { resolveAttachmentPreviewType } from '../context/AttachmentPreviewContext';
import type { HistoryItem } from '../types';

/**
 * O que a linha do tempo da OS (`views/gestao/LinhaDoTempo`) lê de uma mensagem do
 * histórico: quem fala, se é nota interna, se é a avaliação do solicitante e os anexos.
 */
export function lerEntrada(item: HistoryItem, ticketId: string) {
  /**
   * IMAGEM EMBUTIDA VAI POR ÚLTIMO — e discreta.
   *
   * O banner da assinatura chega como anexo, com o mesmo peso da foto do
   * problema: numa OS de portão quebrado, o primeiro arquivo da lista era um
   * '1080x1350px_IDV UNIVERSITARIO.jpg' e a foto do portão vinha depois.
   *
   * Não dá para APAGAR as embutidas: a sede cola foto no corpo o tempo todo e
   * ela chega com exatamente os mesmos cabeçalhos da assinatura. O que dá para
   * fazer sem errar é ordenar e tirar a ênfase — nada se perde, e quem procura
   * a evidência olha primeiro para ela.
   */
  const anexos = (Array.isArray(item.attachments) ? item.attachments : [])
    .filter(attachment => attachment?.path || attachment?.driveFileId || attachment?.url)
    .map(attachment => ({
      title: attachment.name,
      type: resolveAttachmentPreviewType(attachment.contentType, attachment.name),
      url: attachment.url,
      ticketId,
      path: attachment.path,
      driveFileId: attachment.driveFileId,
      embutida: (attachment as { inline?: boolean }).inline === true,
    }))
    .sort((a, b) => Number(a.embutida) - Number(b.embutida));
  return {
    externa: item.type === 'customer',
    notaInterna: item.visibility === 'internal' || item.type === 'internal',
    /** A avaliação do solicitante: texto dele, mostrado como está (sem a limpeza de e-mail). */
    avaliacao: String(item.id || '').startsWith('avaliacao-'),
    anexos,
  };
}
