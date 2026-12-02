import { TICKET_STATUS } from '../constants/ticketStatus';
import { Ticket, TicketAttachment } from '../types';
import { getAuthenticatedActorHeaders } from './actorHeaders';
import { fetchCatalog } from './catalogApi';
import { fetchDirectory } from './directoryApi';
import { getTicketRegionLabel, getTicketSiteLabel } from '../utils/ticketTerritory';
import { UserFacingError } from '../utils/errorMessage';
import { avisoChegaAoSolicitante } from '../../api/_lib/avisoAoSolicitante.js';
import {
  copiaParaDiretoria,
  destinoDaDiretoria,
  diretoresAtivos,
  emailsDosDiretoresPorId,
  enderecoDoSolicitante,
  temDiretorEnvolvido,
} from './ticketEmail/destinatarios';
/**
 * As regras de DESTINATÁRIO moram em `ticketEmail/destinatarios`. Aqui elas só eram
 * alcançáveis disparando um envio de verdade — daí este arquivo, com 870 linhas,
 * ter 3,7% de cobertura justamente na parte que decide quem recebe informação de OS.
 */
const resolveTicketEmail = enderecoDoSolicitante;
const resolveDirectorCcEmail = copiaParaDiretoria;
const resolveDirectorToEmail = destinoDaDiretoria;
const hasInvolvedDirectors = temDiretorEnvolvido;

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

function resolveDirectorApprovalTab(status: string): 'solutions' | 'budgets' | 'contracts' {
  if (status === TICKET_STATUS.WAITING_CONTRACT_APPROVAL) return 'contracts';
  if (status === TICKET_STATUS.WAITING_BUDGET_APPROVAL) return 'budgets';
  const normalized = String(status || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (normalized.includes('contrato')) return 'contracts';
  if (normalized.includes('orcamento') || normalized.includes('aditivo')) return 'budgets';
  return 'solutions';
}

async function sendToConfiguredFlowRecipients(payload: Record<string, unknown>) {
  const trigger = String(payload?.trigger || '').trim().toUpperCase();
  let enrichedPayload = { ...payload };
  const skipDirectorFallback = payload?.skipDirectorFallback === true;

  if (!payload?.toEmail && trigger.startsWith('EMAIL-DIRETORIA-') && !skipDirectorFallback) {
    try {
      const directory = await fetchDirectory();
      // A regra saiu para `destinatarios.ts` e ganhou teste: é a decisão de maior
      // alcance do módulo — sem destinatário explícito, o aviso vai para TODOS os
      // diretores ativos do cadastro.
      const directorRecipients = diretoresAtivos(directory.users || []);

      if (directorRecipients.length > 0) {
        enrichedPayload = {
          ...payload,
          toEmail: [...new Set(directorRecipients)].join(', '),
        };
      }
    } catch (error) {
      console.error('[ticketEmail] failed to resolve director recipients from directory', error);
    }
  }

  if (trigger.startsWith('EMAIL-DIRETORIA-') && skipDirectorFallback && !String(enrichedPayload?.toEmail || '').trim()) {
    /**
     * ⚠️ AQUI O PEDIDO DE APROVAÇÃO SUMIA.
     *
     * `skipDirectorFallback` existe para que um pedido de aprovação de UMA OS não
     * caia na caixa da diretoria inteira — isso está certo. O errado era o que vinha
     * depois: sem `toEmail`, o e-mail montado inteiro era descartado com um `return
     * false` que ninguém lê. Nenhum envio, nenhum log. A OS ficava em "aguardando
     * aprovação" e o diretor nunca soube que havia algo esperando por ele.
     *
     * E a OS chega aqui sem `toEmail` num caso nada raro: diretor designado por id,
     * sem e-mail no cadastro da própria OS — o formato que a OS antiga usa.
     *
     * Agora o id é traduzido pelo diretório antes de desistir.
     */
    const directorIds = Array.isArray(payload?.directorIds) ? payload.directorIds : [];
    if (directorIds.length > 0) {
      try {
        const directory = await fetchDirectory();
        const porId = emailsDosDiretoresPorId(directorIds, directory.users || []);
        if (porId.length > 0) {
          enrichedPayload = { ...enrichedPayload, toEmail: porId.join(', ') };
        }
      } catch (error) {
        console.error('[ticketEmail] falha ao resolver diretor pelo id', error);
      }
    }

    if (!String(enrichedPayload?.toEmail || '').trim()) {
      // Desistir é aceitável; desistir CALADO não. Sem esta linha o sintoma é uma
      // OS parada, e a causa é invisível.
      console.error(
        '[ticketEmail] aviso à diretoria DESCARTADO por falta de destinatário',
        { ticketId: payload?.ticketId, trigger, directorIds }
      );
      return false;
    }
  }

  const sentToConfiguredRecipients = await postEmail({
    ...enrichedPayload,
    allowThreadRecipientFallback: false,
  });
  if (sentToConfiguredRecipients) return true;

  if (trigger === 'EMAIL-DIRETORIA-SOLUCAO') {
    const sentUsingApprovalTrigger = await postEmail({
      ...enrichedPayload,
      trigger: 'EMAIL-DIRETORIA-APROVACAO',
      allowThreadRecipientFallback: false,
    });
    if (sentUsingApprovalTrigger) return true;
  }

  await postEmail({
    ...enrichedPayload,
    allowThreadRecipientFallback: false,
    internalCopy: true,
    skipThread: true,
  });
  return false;
}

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
    // no corpo) — antes só seguiam como link. Espelha o fluxo da Diretoria.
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

export async function notifyTicketDirectorReply(
  ticket: Ticket,
  sender: string,
  message: string,
  attachments: TicketAttachment[] = []
) {
  if (!hasInvolvedDirectors(ticket)) return 'no-directors' as const;
  const bodyText = appendAttachmentsToBody(message, attachments);
  if (!bodyText.trim()) return 'empty' as const;

  const directorTab = resolveDirectorApprovalTab(ticket.status);
  const trigger = directorTab === 'solutions' ? 'EMAIL-DIRETORIA-SOLUCAO' : 'EMAIL-DIRETORIA-APROVACAO';
  const variables = await buildVariables(ticket, {
    message: {
      sender,
      body: bodyText,
    },
  });

  const sent = await sendToConfiguredFlowRecipients({
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken,
    trigger,
    toEmail: resolveDirectorToEmail(ticket) || undefined,
    ccEmail: resolveDirectorCcEmail(ticket),
    skipDirectorFallback: true,
    attachments: normalizeEmailAttachments(attachments),
    variables,
    templateData: {
      // Mesma armadilha da mensagem pública: este `intro` era código morto — com
      // corpo presente, a moldura nunca o renderiza, e a Diretoria também recebia
      // texto sem autor. A frase vai no título, que aparece.
      title: `${sender} enviou uma atualização para a Diretoria`,
      ticketSubject: ticket.subject,
      status: ticket.status,
      bodyText,
      skipGreeting: true,
      ctaUrl: buildTrackingUrl(ticket),
      ctaLabel: 'Acompanhar a OS',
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
