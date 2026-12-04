import { Ticket, TicketAttachment } from '../types';
import { getAuthenticatedActorHeaders } from './actorHeaders';
import { fetchCatalog } from './catalogApi';
import { getTicketRegionLabel, getTicketSiteLabel } from '../utils/ticketTerritory';
import { UserFacingError } from '../utils/errorMessage';
import { avisoChegaAoSolicitante } from '../../api/_lib/avisoAoSolicitante.js';
import { enderecoDoSolicitante } from './ticketEmail/destinatarios';
/**
 * As regras de DESTINATÁRIO moram em `ticketEmail/destinatarios`. Aqui elas só eram
 * alcançáveis disparando um envio de verdade — daí este arquivo, com 870 linhas,
 * ter 3,7% de cobertura justamente na parte que decide quem recebe informação de OS.
 */
const resolveTicketEmail = enderecoDoSolicitante;

function buildTrackingUrl(ticket: Ticket) {
  return `${window.location.origin}/?tracking=${encodeURIComponent(ticket.trackingToken)}`;
}


function guaranteeSummary(ticket: Ticket) {
  if (!ticket.guarantee?.startAt || !ticket.guarantee?.endAt) return 'Não informada';
  return `${ticket.guarantee.months} mês(es) - até ${ticket.guarantee.endAt.toLocaleDateString('pt-BR')}`;
}

async function buildVariables(ticket: Ticket, extra: Record<string, unknown> = {}) {
  let regionLabel = ticket.region;
  let siteLabel = ticket.sede;

  try {
    const catalog = await fetchCatalog();
    regionLabel = getTicketRegionLabel(ticket, catalog.regions, catalog.sites);
    siteLabel = getTicketSiteLabel(ticket, catalog.sites);
  } catch {
    // Mantém fallback com os dados atuais do ticket.
  }

  return {
    requester: {
      name: ticket.requester,
      email: ticket.requesterEmail || '',
    },
    ticket: {
      id: ticket.id,
      subject: ticket.subject,
      status: ticket.status,
      region: regionLabel,
      sede: siteLabel,
      sector: ticket.sector,
      location: ticket.location || '',
      macroService: ticket.macroServiceName || '',
      service: ticket.serviceCatalogName || '',
    },
    tracking: {
      url: buildTrackingUrl(ticket),
    },
    guarantee: {
      summary: guaranteeSummary(ticket),
    },
    ...extra,
  };
}

function buildAttachmentList(attachments: TicketAttachment[]) {
  return attachments
    .filter(item => String(item?.path || item?.url || '').trim())
    .map(item => `- ${item.name || 'Arquivo'}`);
}

function appendAttachmentsToBody(message: string, attachments: TicketAttachment[]) {
  const links = buildAttachmentList(attachments);
  if (links.length === 0) return message.trim();
  const base = message.trim();
  if (!base) return ['Anexos enviados:', ...links].join('\n');
  return [base, '', 'Anexos enviados:', ...links].join('\n');
}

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

function normalizeEmailAttachments(attachments: TicketAttachment[] = []) {
  return attachments
    .filter(item => String(item?.path || item?.url || '').trim())
    .map(item => ({
      id: item.id,
      name: item.name,
      path: item.path,
      url: item.url,
      contentType: item.contentType,
      size: item.size,
    }));
}

/**
 * Esta troca de etapa gera aviso ao solicitante? A tela pergunta ANTES de oferecer o
 * checkbox "avisar quem abriu". A regra é a do servidor (02/12/2026): é ele que monta
 * e manda o aviso, e duas cópias da regra divergiriam em silêncio.
 */
export const shouldNotifyRequesterForStatus: (ticket: Ticket, status: string, previousStatus: string) => boolean =
  avisoChegaAoSolicitante;

export async function notifyTicketCreated(ticket: Ticket) {
  const requesterEmail = resolveTicketEmail(ticket);
  if (!requesterEmail) return;

  const variables = await buildVariables(ticket);
  // Fotos anexadas na abertura (formulário) acompanham o e-mail de criação da OS —
  // tanto a confirmação ao solicitante quanto a cópia de triagem ao gestor.
  const ticketAttachments = normalizeEmailAttachments(Array.isArray(ticket.attachments) ? ticket.attachments : []);
  await postEmail({
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken,
    toEmail: requesterEmail,
    trigger: 'EMAIL-NOVA-OS',
    attachments: ticketAttachments,
    variables,
    templateData: {
      title: 'Nova solicitação registrada',
      intro: 'Recebemos sua solicitação e ela já está em análise pela equipe.',
      ticketSubject: ticket.subject,
      status: ticket.status,
      ctaUrl: buildTrackingUrl(ticket),
      ctaLabel: 'Ver atualização',
    },
  });

  await postEmail({
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken,
    trigger: 'EMAIL-NOVA-OS',
    internalCopy: true,
    skipThread: true,
    attachments: ticketAttachments,
    variables,
    templateData: {
      title: 'Nova OS na fila de triagem',
      intro: `${ticket.id} foi registrada e já pode ser triada pela equipe.`,
      ticketSubject: ticket.subject,
      status: ticket.status,
      ctaUrl: buildTrackingUrl(ticket),
      ctaLabel: 'Ver atualização',
    },
  });
}

export async function notifyTicketPublicReply(
  ticket: Ticket,
  sender: string,
  message: string,
  attachments: TicketAttachment[] = [],
  ccEmails: string[] = []
) {
  const toEmail = resolveTicketEmail(ticket);
  const bodyText = appendAttachmentsToBody(message, attachments);
  if (!bodyText.trim()) return 'empty' as const;
  if (!toEmail) return 'no-recipient' as const; // OS sem e-mail do solicitante

  const sent = await postEmail({
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken,
    toEmail,
    ccEmail: ccEmails.join(', '),
    overrideConversationCopies: true,
    trigger: 'EMAIL-NOVA-MENSAGEM',
    // As fotos anexadas na mensagem vão como anexo real do e-mail (além do link
    // no corpo) — antes só seguiam como link.
    attachments: normalizeEmailAttachments(attachments),
    variables: await buildVariables(ticket, {
      message: {
        sender,
        body: bodyText,
      },
    }),
    templateData: {
      /*
       * QUEM ESCREVEU VAI NO TÍTULO, e não em `intro` nem no modelo.
       *
       * `useBodyOnly: true` (logo abaixo) manda o servidor DESCARTAR o modelo
       * gravado e usar só o texto digitado — é o que faz a conversa chegar limpa,
       * sem "Olá Fulano" enxertado no meio de uma thread. O preço era que
       * `{{message.sender}}` do modelo nunca chegava a ser renderizado, e `intro`
       * também não (a moldura só usa `intro` quando NÃO há corpo). Resultado: as 12
       * mensagens já enviadas em produção não dizem em lugar nenhum quem as
       * escreveu — o solicitante recebia um texto solto.
       *
       * O título é o único campo que atravessa `useBodyOnly` e aparece, e é onde a
       * frase pertence de qualquer forma.
       */
      title: `${sender} enviou uma nova mensagem`,
      ticketSubject: ticket.subject,
      status: ticket.status,
      bodyText,
      useBodyOnly: true,
      // SEM link de acompanhamento aqui, de propósito: ele dizia "Ver mensagem" para
      // quem estava lendo a mensagem. Quem quiser responder responde o próprio
      // e-mail — a thread volta para a OS. O link de acompanhamento continua nos
      // e-mails de mudança de etapa, onde há de fato algo a ver do outro lado.
    },
  });
  return sent ? ('sent' as const) : ('failed' as const);
}

export async function dispatchPaymentOutbox(ticketId: string, outboxKey: string) {
  await postEmail({
    ticketId,
    outboxKey,
  }, { throwOnError: true });
}
