import { resolveAttachmentPreviewType } from '../context/AttachmentPreviewContext';
import type { HistoryItem } from '../types';

/**
 * O que a linha do tempo da OS (`views/gestao/LinhaDoTempo`) lê de uma mensagem do
 * histórico: quem fala, se é nota interna ou e-mail só da equipe, se é a avaliação do
 * solicitante e os anexos.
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

  /**
   * ⚠️ "INTERNA" NÃO É "NOTA" (17/12/2026). O e-mail de quem não é o solicitante entra
   * `internal` (só a equipe vê — certo), e a tela o chamava de "Nota interna": o dono
   * perguntou por que o que vinha do e-mail virava nota. O que separa os dois é o id da
   * entrada, que vale para as antigas e as novas:
   *  · `mail-<messageId>` — recebimento e recuperação (`buildInboundHistoryId`);
   *  · `dropped-<id>` — a fila sem vínculo (`dropped-sys-` é o aviso do Sistema, não e-mail);
   *  · `<OS>-c1` — o e-mail que abriu a OS (numa OS duplicada, com o número da de origem);
   *  · `importedFromQuote` — a corrente citada importada.
   * Anexo embutido (assinatura) só chega por e-mail: o painel não sobe imagem `inline`.
   * A nota digitada é `nota-<uuid>` (ou id livre, antes de 03/12) e nunca cai aqui.
   */
  const id = String(item.id || '');
  const porEmail =
    id.startsWith('mail-') ||
    (id.startsWith('dropped-') && !id.startsWith('dropped-sys-')) ||
    id === `${ticketId}-c1` ||
    /^OS-\d+-c1$/.test(id) ||
    item.importedFromQuote === true ||
    anexos.some(anexo => anexo.embutida);
  const interna = item.visibility === 'internal' || item.type === 'internal';
  return {
    externa: item.type === 'customer',
    // A avaliação pelo link também é `internal` e tem o próprio desenho: não é nota digitada.
    notaInterna: interna && !porEmail && !id.startsWith('avaliacao-'),
    /** E-mail que só a equipe vê (de terceiro, encaminhado, da fila ou da corrente). */
    emailSoEquipe: interna && porEmail,
    /** A avaliação do solicitante: texto dele, mostrado como está (sem a limpeza de e-mail). */
    avaliacao: String(item.id || '').startsWith('avaliacao-'),
    anexos,
  };
}
