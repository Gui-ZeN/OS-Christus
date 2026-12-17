import { createHash, randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { requireAuthenticatedUser, requireUserWithRoles, secretsMatch } from './_lib/authz.js';
import { buildAllowedScope, canUserAccessTicket, readAccessibleTickets, readTerritoryCatalog } from './_lib/ticketAccess.js';
import { logEmailEvent } from './_lib/emailLogs.js';
import { writeAuditLog } from './_lib/auditLogs.js';
import { getCachedSites, getCachedRegions, getCachedUsers } from './_lib/refCache.js';
import { remetenteDonoDaOs, remetenteReconhecido } from './_lib/remetenteDaOs.js';
import { buildNoticeEmailTemplate, buildTicketEmailTemplate, renderTemplateString } from './_lib/emailTemplates.js';
import { diaEmFortaleza, ehCoordenadorDaSede, horaEmFortaleza, montarAgendaDoDia } from './_lib/agendaDoDia.js';
import { cobreASede, donoDoAlertaDeFalta, precisaDeAlertaDeFalta, precisaDeChecagem } from './_lib/checagemDaVisita.js';
import { montarRevisaoSemanal } from './_lib/fechamentoAssistido.js';
import { chaveDeEnvio, enviarUmaVez, reivindicarEnvio } from './_lib/envioUnico.js';
import { conviteDaVisita } from './_lib/convite.js';
import { lerConfiguracao } from './_lib/modoDeEnvio.js';
import { resumoDaAgenda, resumoDoFimDoDia, resumoSemConfirmacao } from './_lib/resumosDaOperacao.js';
import { novoTokenDeConfirmacao } from './_lib/visitConfirm.js';
import { DEFAULT_SETTINGS } from './_lib/settingsDefaults.js';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import {
  appendTicketHistory,
  copyTicketHistoryToSubcollection,
  reserveNextTicketId,
  ticketHistoryEntryRef,
} from './_lib/tickets.js';
import { entradaDeRespostaPublica, montarRespostaAoSolicitante, respostaRecenteDaTela } from './_lib/respostaAoSolicitante.js';
import {
  gmailGetMessage,
  gmailListHistory,
  gmailListRecentInbox,
  gmailSend,
  gmailStartWatch,
  gmailCheckCredential,
  conversaTemMensagemEnviada,
} from './_lib/gmail.js';
import { HttpError, readJsonBody, sendError, sendJson } from './_lib/http.js';
import { isAttachmentContentCompatible, isAllowedAttachmentMime, normalizeMimeType } from './_lib/attachments.js';
import { normalizeKey, repairMojibake, slugFilename } from './_lib/text.js';
// Helpers puros de assunto/threading/Message-Id (extraidos deste arquivo).
import {
  buildConversationSubject,
  buildInboundHistoryId,
  buildReplySubject,
  isTicketConversationSubject,
  limitarReferencias,
  normalizeMessageIdToken,
  parseMessageIdCandidates,
} from './_lib/emailThreading.js';
// Limpeza pura do conteudo recebido (assinatura/citacao/encaminhamento).
import {
  displayNameFromEmail,
  cortarTrechoJaConhecido,
  ehEncaminhamento,
  extractInboundMessageBody,
  hasWaterIssueSignal,
} from './_lib/inboundBody.js';
import { canRoleReadAttachmentPath, isAttachmentPathInTicketScope } from './_lib/attachmentAccess.js';
import { buscadorDeReferencia } from './_lib/referenciaDoAnexo.js';
import { isTicketOpen } from './_lib/statusFlow.js';
import { matchSiteCode, sedeCitadaNoAssunto } from './_lib/siteMatch.js';
import { detectAuthorization } from './_lib/authorization.js';
import { recomputeOperationalAttention } from './_lib/operationalAttention.js';
import { detectBounce } from './_lib/bounce.js';
import { parseTicketId, stripReplyForwardPrefixes, stripSubjectPrefixes, parseNewTicketSubjectCandidates, isLikelyThreadReply, motivoParaNaoUsarSedeSolta } from './_lib/inboundSubject.js';
import { findDeletedTicketForInbound } from './_lib/deletedTickets.js';
import { etapaDe } from './_lib/etapas.js';
// O anexo da Triagem sai pelo MESMO streaming do proxy de anexos (cabeçalhos, nosniff,
// inline só para imagem/PDF). Uma segunda cópia dessa função divergiria no dia em que
// só uma fosse corrigida.
import { streamStorageFile } from './attachments.js';
import {
  filterCopyRecipients as filterCopyRecipientsPure,
  firstEmail,
  mascararEmail,
  mergeEmailLists,
  parseEmailList,
} from './_lib/email.js';
import { garantirTokenDeAvaliacao, linkDeAvaliacao } from './_lib/linkDeAvaliacao.js';
import { toDateOrNull } from './_lib/dates.js';
import { avisoAindaVale, montarAvisoAoSolicitante } from './_lib/avisoDeEtapa.js';
import {
  claimEmailOutbox,
  closeEmailOutboxObsolete,
  EMAIL_OUTBOX_TYPES,
  markEmailOutboxFailed,
  markEmailOutboxSent,
  NOVA_OS_OUTBOX_KEYS,
  resolveOutboxRecipients,
  describeOutboxError,
} from './_lib/emailOutbox.js';
import { processEmailOutboxBatch } from './_lib/emailOutboxWorker.js';
import { fetchCemaden } from './_lib/cemaden.js';
import { fetchMetar } from './_lib/metar.js';
import { detectRainTransition, stateToPersist } from './_lib/rainWatch.js';
import { avaliarChuva, montarEmail, montarMensagemDeChat, selecionarPontosDeGoteira, sinalSimulado } from './_lib/rainAlert.js';
import { enviarParaDiscord } from './_lib/discord.js';
import { enviarParaTelegram } from './_lib/telegram.js';
import { destinatariosDoAviso, goteirasPorDestinatario } from './_lib/avisoDeChuva.js';
import { notificationTtlAt } from './_lib/notificationState.js';

const GMAIL_SYNC_STATE_DOC = 'gmailSync';
// Estado do aviso de chuva. Mora no Firestore, ao lado do estado do Gmail — antes
// vivia num arquivo no cache do GitHub Actions, que pode ser despejado e levaria
// junto a memória de "estava chovendo ou não".
const RAIN_STATE_DOC = 'rainWatch';

/** Tetos de tamanho de mensagem dos dois canais — documentados pelas próprias APIs. */
const LIMITE_MENSAGEM_DISCORD = 2000;
const LIMITE_MENSAGEM_TELEGRAM = 4096;

/**
 * 401/403 do `authz` (sessão, cadastro, papel). ⚠️ DESDE 17/12/2026 A RECUSA SEM CADASTRO
 * LEVA O E-MAIL DE QUEM CHAMOU na mensagem ("Você entrou como <e-mail>…"). Os `catch` que
 * gravam `error.message` em `emailEvents` (TTL 90 d) ou imprimem o erro no console devolvem
 * a recusa ANTES, com o status dela — como o do `route=send` já fazia (seguranca, R1).
 * Teste: tests/integration/recusa-sem-cadastro.mjs.
 */
/**
 * ⚠️ A RECUSA DEIXA RASTRO, MAS SEM O MOTIVO (17/12, R5 do `seguranca`). A mensagem do 403
 * leva o e-mail de quem tentou e não pode ir para o log (regra 10); a rota e o status bastam
 * para ver tentativa de escalada. Nada de `req.url`: pode trazer `?secret=`.
 */
function recusarSemRegistrarMotivo(req, res, error) {
  console.warn('[mail] recusa de acesso', String(req?.query?.route || '').slice(0, 60), error?.statusCode);
  return sendError(res, error);
}

function ehRecusaDeAcesso(error) {
  return error instanceof HttpError && (error.statusCode === 401 || error.statusCode === 403);
}

function required(input, name) {
  if (!input || String(input).trim() === '') throw new Error(`Campo obrigatório: ${name}`);
  return String(input).trim();
}

function formatFinanceMoney(value) {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function buildFinanceOutboxPayload(ticket, outbox) {
  const payment = outbox?.payment || {};
  const financial = outbox?.financial || {};
  const label = String(payment.label || 'Lançamento');
  const baseUrl = process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || 'https://serv3.vercel.app';
  const params = new URLSearchParams({ view: 'finance', ticketId: ticket.id });
  const subject = `${ticket.id} - Pagamento - ${label}`;
  const bodyText = [
    `Segue o lançamento de pagamento referente à OS ${ticket.id}.`,
    '',
    `Assunto: ${ticket.subject || 'Não informado'}`,
    `Solicitante: ${ticket.requester || 'Não informado'}`,
    `Sede: ${ticket.sede || 'Não definida'}`,
    `Local: ${ticket.sector || 'Não informado'}`,
    `Fornecedor: ${payment.vendor || 'Não definido'}`,
  ].join('\n');

  return {
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken || null,
    toEmail: Array.isArray(outbox?.recipients) ? outbox.recipients.join(', ') : '',
    trigger: 'EMAIL-FINANCEIRO-PAGAMENTO',
    subject,
    attachments: Array.isArray(payment.attachments) ? payment.attachments : [],
    variables: {
      requester: {
        name: String(ticket.requester || 'Solicitante'),
        email: String(ticket.requesterEmail || ''),
      },
      ticket: {
        id: ticket.id,
        subject: String(ticket.subject || ''),
        status: String(ticket.status || ''),
        region: String(ticket.region || ''),
        sede: String(ticket.sede || ''),
        sector: String(ticket.sector || ''),
        location: String(ticket.location || ''),
        macroService: String(ticket.macroServiceName || ''),
        service: String(ticket.serviceCatalogName || ''),
      },
      message: { sender: 'Financeiro', body: bodyText },
    },
    templateData: {
      title: subject,
      intro: `Lançamento de pagamento para a OS ${ticket.id}.`,
      ticketSubject: ticket.subject || '',
      status: ticket.status || '',
      bodyText,
      metricRows: [
        { label: 'Lançamento', value: label },
        { label: 'Valor bruto', value: formatFinanceMoney(financial.grossAmount) },
        { label: 'Imposto', value: formatFinanceMoney(financial.taxAmount) },
        { label: 'Valor a pagar', value: formatFinanceMoney(financial.netAmount) },
      ],
      ctaUrl: `${baseUrl}/?${params.toString()}`,
      ctaLabel: 'Abrir financeiro',
    },
  };
}

// Renderiza o aviso de NOVA OS ao gestor a partir do doc da outbox — mesmo conteúdo
// que antes saía direto no loop do inbound (agora entregue pela fila, com retry).
function buildManagerNotificationEmail(ticket) {
  const baseUrl = process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || 'https://serv3.vercel.app';
  const ctaUrl = ticket?.trackingToken
    ? `${baseUrl}/?tracking=${encodeURIComponent(ticket.trackingToken)}`
    : '';
  const template = buildTicketEmailTemplate({
    trigger: 'EMAIL-NOVA-OS-GESTOR',
    // O título não repete mais a OS: ela já vem embaixo, junto do estado.
    title: 'Nova solicitação recebida',
    intro: 'Uma nova solicitação de OS foi registrada por e-mail para sua estrutura.',
    ticketId: ticket.id || '-',
    status: ticket.status || 'Nova OS',
    ctaUrl: ctaUrl || null,
    ctaLabel: 'Acompanhar solicitação',
    // Assunto, solicitante, sede e região são campos, não prosa — vão na tabela de
    // detalhes, com rótulo à esquerda e valor à direita.
    detailCards: [
      {
        title: 'Solicitação',
        rows: [
          { label: 'Assunto', value: ticket.subject || '-' },
          { label: 'Solicitante', value: `${ticket.requester || '-'} (${ticket.requesterEmail || '-'})` },
          { label: 'Sede', value: ticket.sede || '-' },
          { label: 'Região', value: ticket.region || '-' },
        ],
      },
    ],
  });
  return { subject: `Nova OS recebida - ${ticket.id || 'Sem ID'}`, text: template.text, html: template.html };
}

/**
 * Entrega AVULSA (sem thread, sem CC de conversa) para tipos da outbox que são
 * comunicação INTERNA. Não pode passar pela máquina de thread do handleSend: lá o
 * e-mail herdaria a thread do solicitante e o CC da conversa — vazando a triagem
 * interna para o cliente.
 */
async function deliverStandaloneEmail({ toEmail, subject, text, html, ticketId, trackingToken }) {
  const result = await gmailSend({
    toEmail,
    subject,
    text,
    html,
    ticketId: ticketId || 'new-ticket',
    trackingToken: trackingToken || undefined,
    inReplyTo: undefined,
    references: [],
    threadId: undefined,
  });
  return { provider: 'gmail', messageId: result?.messageId || result?.id || null };
}

// parseTicketId, stripReplyForwardPrefixes, parseNewTicketSubjectCandidates e
// isLikelyThreadReply vivem em ./_lib/inboundSubject.js (parsing puro + testado).

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}


function normalizeResolvedTemplate(template) {
  if (!template || typeof template !== 'object') return null;
  return {
    ...template,
    subject: repairMojibake(template.subject),
    body: repairMojibake(template.body),
    recipients: repairMojibake(template.recipients || ''),
  };
}

// As caixas do próprio sistema nunca entram em cópia — sem isto, todo e-mail volta
// para a fila de entrada e vira OS nova.
function filterCopyRecipients(input, excluded = []) {
  return filterCopyRecipientsPure(input, [...getSystemMailboxEmails(), ...excluded]);
}

async function resolveEmailTemplate(db, trigger) {
  const normalized = String(trigger || '').trim();
  if (!normalized) return null;

  const snap = await db.collection('settings').doc('emailTemplates').collection('items').doc(normalized).get();
  if (snap.exists) return normalizeResolvedTemplate(snap.data());
  return normalizeResolvedTemplate(DEFAULT_SETTINGS.emailTemplates.items[normalized] || null);
}

function getInternalNotificationEmail() {
  const candidate =
    process.env.TICKET_NOTIFICATION_EMAIL ||
    process.env.GMAIL_FROM_EMAIL ||
    '';
  return String(candidate || '').trim().toLowerCase() || null;
}

function getSystemMailboxEmails() {
  return [
    process.env.GMAIL_FROM_EMAIL,
    process.env.TICKET_NOTIFICATION_EMAIL,
  ]
    .map(value => String(value || '').trim().toLowerCase())
    .filter(Boolean);
}

// Gmail e o UNICO provedor de envio deste sistema.
function resolveConfiguredEmailProvider() {
  return 'gmail';
}

/**
 * ⚠️ A MENSAGEM À DIRETORIA SAIU (04/12/2026, decisão do dono; seguranca R1). Os gatilhos
 * `EMAIL-DIRETORIA-*` são recusados em `handleSend` antes de ler o modelo (há modelos
 * gravados em produção, com destinatários). Saíram junto a rede "todos os diretores
 * ativos", os diretores da OS, o resumo do diretor, a saudação própria e a thread
 * `__director`. Teste: o prefixo depois de trim e maiúsculas.
 */
function gatilhoAposentado(trigger) {
  return String(trigger || '').trim().toUpperCase().startsWith('EMAIL-DIRETORIA');
}




async function resolveRequesterThreadSubject(threadRef, thread, ticketId) {
  const originalSubject = repairMojibake(String(thread?.originalSubject || '').trim());
  if (originalSubject) return originalSubject;

  const storedSubject = repairMojibake(String(thread?.subject || '').trim());
  if (storedSubject && !isTicketConversationSubject(ticketId, storedSubject)) return storedSubject;

  try {
    const messagesSnap = await threadRef.collection('messages').where('direction', '==', 'inbound').limit(20).get();
    const inboundMessages = messagesSnap.docs
      .map(doc => doc.data() || {})
      .filter(message => String(message.subject || '').trim())
      .sort((a, b) => {
        const aTime = typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : new Date(a.createdAt || 0).getTime();
        const bTime = typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : new Date(b.createdAt || 0).getTime();
        return aTime - bTime;
      });
    const inboundSubject = inboundMessages.find(message => !isTicketConversationSubject(ticketId, message.subject))?.subject;
    if (inboundSubject) return repairMojibake(String(inboundSubject));
  } catch (error) {
    // Mantém o fallback abaixo, mas registra a falha de leitura do histórico.
    console.error('[mail] falha ao ler histórico para resolver o assunto da thread', error);
  }

  return storedSubject;
}



function readProviderErrorStatus(error) {
  const rawStatus = error?.response?.status ?? error?.status ?? error?.code ?? null;
  const parsed = Number(rawStatus);
  return Number.isFinite(parsed) ? parsed : null;
}

function isThreadReferenceMissingError(error) {
  const status = readProviderErrorStatus(error);
  const providerMessage = String(
    error?.response?.data?.error?.message || error?.message || ''
  ).toLowerCase();
  return status === 404 || providerMessage.includes('requested entity was not found');
}

function isGenericPolicyBlock(error) {
  const raw = String(
    error?.response?.data?.error?.message ||
      error?.response?.body ||
      error?.message ||
      ''
  ).toLowerCase();
  return raw.includes('message rejected') || raw.includes('answer/69585') || raw.includes('message blocked');
}

async function sendWithGmailThreadFallback({
  toEmail,
  ccEmail,
  subject,
  text,
  html,
  inReplyTo,
  references,
  ticketId,
  trackingToken,
  threadId,
  attachments,
}) {
  const normalizedReferences = Array.isArray(references) ? references : [];
  const hasThreadContext = Boolean(threadId || inReplyTo || normalizedReferences.length > 0);

  try {
    const result = await gmailSend({
      toEmail,
      ccEmail,
      subject,
      text,
      html,
      inReplyTo,
      references: normalizedReferences,
      ticketId,
      trackingToken,
      threadId,
      attachments,
    });

    return {
      result,
      inReplyTo: inReplyTo || null,
      references: normalizedReferences,
      recoveredThread: false,
    };
  } catch (error) {
    if (!hasThreadContext || !isThreadReferenceMissingError(error)) {
      throw error;
    }

    const retryResult = await gmailSend({
      toEmail,
      ccEmail,
      subject,
      text,
      html,
      ticketId,
      trackingToken,
      attachments,
    });

    return {
      result: retryResult,
      inReplyTo: null,
      references: [],
      recoveredThread: true,
    };
  }
}



async function resolveTicketIdByThreadReferences(db, inReplyTo, referencesRaw) {
  const candidates = parseMessageIdCandidates(inReplyTo, referencesRaw);
  if (candidates.length === 0) return null;

  for (const messageId of candidates) {
    const byLastMessage = await db.collection('emailThreads').where('lastMessageId', '==', messageId).limit(1).get();
    if (!byLastMessage.empty) {
      const ticketId = String(byLastMessage.docs[0].data()?.ticketId || byLastMessage.docs[0].id || '').trim();
      if (ticketId) return ticketId;
    }

    const byReferences = await db.collection('emailThreads').where('references', 'array-contains', messageId).limit(1).get();
    if (!byReferences.empty) {
      const ticketId = String(byReferences.docs[0].data()?.ticketId || byReferences.docs[0].id || '').trim();
      if (ticketId) return ticketId;
    }
  }

  return null;
}

// Casa a mensagem com uma OS existente pelo threadId do Gmail. Toda a conversa
// compartilha o mesmo threadId, então isto é INDEPENDENTE DE ORDEM: se a resposta
// for processada antes do original (ou vice-versa), a 2ª mensagem acha o thread da
// 1ª e cai na mesma OS, em vez de criar duplicata. Cobre o buraco do match por
// References, que falha quando o original (a raiz da thread) chega sem In-Reply-To.
async function resolveTicketIdByGmailThread(db, threadId) {
  if (!threadId) return null;
  const snap = await db
    .collection('emailThreads')
    .where('gmailThreadId', '==', String(threadId))
    .limit(1)
    .get();
  if (snap.empty) return null;
  return String(snap.docs[0].data()?.ticketId || '').trim() || null;
}

// Fallback para respostas que perderam o vínculo de thread (sem OS-id no assunto,
// sem In-Reply-To/References que casem, sem gmailThreadId): casa pela dupla
// remetente + assunto normalizado numa OS AINDA ABERTA. Sem isto, o assunto
// "Re: [SEDE] ..." (o prefixo Re: é removido no parse) casa como OS nova e o
// createTicketFromInbound abre uma "Nova OS" DUPLICADA quando o cliente responde
// uma OS em andamento — o bug relatado. Com o match, a resposta entra na OS
// original e o status é preservado.
async function resolveTicketIdByRequesterSubject(db, fromEmail, subject) {
  const email = firstEmail(fromEmail);
  if (!email) return null;
  const normalizedSubject = normalizeKey(stripReplyForwardPrefixes(subject || ''));
  if (!normalizedSubject) return null;

  const snap = await db
    .collection('tickets')
    .where('requesterEmail', '==', email)
    .limit(25)
    .get();
  if (snap.empty) return null;

  let best = null;
  for (const doc of snap.docs) {
    const data = doc.data() || {};
    if (!isTicketOpen(data.status)) continue;
    const docSubject = normalizeKey(stripReplyForwardPrefixes(String(data.subject || '')));
    if (!docSubject || docSubject !== normalizedSubject) continue;
    const when = toDateOrNull(data.time) || toDateOrNull(data.createdAt) || new Date(0);
    if (!best || when > best.when) best = { id: doc.id, when };
  }
  return best?.id || null;
}

function buildInboundHistoryEntry(message, options = {}) {
  const sender = displayNameFromEmail(message.from) || options.sender || 'Solicitante';
  // A citação sem marcador só é reconhecível contra o que a OS já tem — por isso o
  // corte acontece AQUI, e não dentro de `extractInboundMessageBody`, que é puro e
  // não conhece a OS.
  const bruto = extractInboundMessageBody(message.text, message.html);
  const text = cortarTrechoJaConhecido(bruto, options.textosAnteriores || []) || 'Resposta recebida por e-mail.';
  const attachments = Array.isArray(message.attachments)
    ? message.attachments.filter(item => item?.path || item?.driveFileId || item?.url)
    : [];
  return {
    id: buildInboundHistoryId(message.messageId || message.id, sender),
    type: options.type || 'customer',
    sender,
    time: message.internalDate || new Date(),
    text,
    visibility: options.visibility || 'public',
    ...(attachments.length > 0 ? { attachments } : {}),
  };
}

function shouldIgnoreInboundMessage(message) {
  const fromEmail = firstEmail(message.from);
  const labelIds = Array.isArray(message.labelIds) ? message.labelIds.map(value => String(value || '').toUpperCase()) : [];
  const autoSubmitted = String(message.autoSubmitted || '').trim().toLowerCase();
  const precedence = String(message.precedence || '').trim().toLowerCase();
  const systemEmails = getSystemMailboxEmails();

  if (labelIds.includes('SENT') || labelIds.includes('DRAFT')) return true;
  if (fromEmail && systemEmails.includes(fromEmail)) return true;
  if (autoSubmitted && autoSubmitted !== 'no') return true;
  if (['bulk', 'list', 'junk', 'auto_reply'].includes(precedence)) return true;

  return false;
}

async function appendInboundMessageToTicketHistory(db, ticketId, message) {
  const ticketRef = db.collection('tickets').doc(ticketId);
  const ticketSnap = await ticketRef.get();
  if (!ticketSnap.exists) return;

  const ticket = ticketSnap.data() || {};
  const fromEmail = firstEmail(message.from);
  const requesterEmail = firstEmail(ticket.requesterEmail);

  let type = 'customer';
  let visibility = 'public';
  let sender = ticket.requester || 'Solicitante';

  if (!fromEmail || !requesterEmail || normalizeKey(fromEmail) !== normalizeKey(requesterEmail)) {
    type = 'internal';
    visibility = 'internal';
    sender = displayNameFromEmail(message.from) || 'Colaborador';

    if (fromEmail) {
      const userSnap = await db.collection('users').where('email', '==', fromEmail).limit(1).get();
      if (!userSnap.empty) {
        const user = userSnap.docs[0].data() || {};
        sender = String(user.name || sender);
        const role = String(user.role || '').trim();
        if (role !== 'Admin') {
          sender = String(user.name || displayNameFromEmail(message.from) || 'Colaborador');
        }
      }
    }
  }

  // ⚠️ Nem do solicitante: um encaminhamento é a conversa de OUTRAS pessoas, e a página
  // de acompanhamento é um link que se repassa (dono, 04/12/2026; ver `ehEncaminhamento`).
  if (visibility === 'public' && ehEncaminhamento(message)) visibility = 'internal';

  /**
    * As mensagens que esta OS já tem, para reconhecer a citação sem marcador.
    *
    * Sai do `history` embutido, que é uma JANELA das últimas — e é de graça, porque
    * o documento já foi lido acima. Citação repete a mensagem imediatamente anterior;
    * varrer a subcoleção inteira gastaria leitura para cobrir um caso que não existe.
    */
  const textosAnteriores = (Array.isArray(ticket.history) ? ticket.history : [])
    .slice(-12)
    .map(entrada => String(entrada?.text || ''))
    .filter(Boolean);

  const nextEntry = buildInboundHistoryEntry(message, {
    sender,
    type,
    visibility,
    textosAnteriores,
  });

  // Atômico (dedup por id, preserva entradas concorrentes — ex.: edição no painel).
  await appendTicketHistory(db, ticketRef, [nextEntry]);

  // EVENTO ESTRUTURADO. A atenção derivada não lê o histórico inteiro para descobrir
  // "chegou mensagem e ninguém respondeu" — ela lê estes dois carimbos. Sem eles, cada
  // cálculo teria de varrer a subcoleção de uma OS que pode ter centenas de entradas.
  const carimbo = {};
  if (type === 'customer') {
    carimbo.lastInboundAt = nextEntry.time;
    carimbo.lastInboundMessageId = nextEntry.id;
  } else {
    carimbo.lastOutboundAt = nextEntry.time;
  }
  await ticketRef.set(carimbo, { merge: true });

  await registrarAutorizacao(db, ticketRef, ticketId, message, nextEntry);
  await recomputeOperationalAttention(db, ticketId);
}

/**
 * Lista de quem pode autorizar por e-mail. Vazia por padrão: o recurso nasce
 * DESLIGADO e só liga quando alguém disser quem manda.
 */
async function lerAutorizadores(db) {
  const snap = await db.collection('settings').doc('authorizers').collection('items').doc('default').get();
  const lista = snap.exists ? snap.data()?.emails : null;
  return Array.isArray(lista) ? lista : [];
}

/**
 * Marca na OS que um superior autorizou por e-mail.
 *
 * REGISTRA, NÃO DECIDE — de propósito. A etapa da OS não anda sozinha:
 *  - "ainda não está autorizado" contém a palavra, e autorização errada move dinheiro;
 *  - "autorizado" numa thread com três orçamentos não diz QUAL;
 *  - `From` é falsificável (o Gmail valida SPF/DKIM na entrega, mas quem manda um
 *    e-mail não é necessariamente quem pode aprovar um gasto).
 *
 * Quem transforma isto em ação é a gestora, olhando a frase que a pessoa escreveu.
 */
async function registrarAutorizacao(db, ticketRef, ticketId, message, entradaOrigem) {
  try {
    const autorizadores = await lerAutorizadores(db);
    if (autorizadores.length === 0) return;

    // Lê o texto JÁ limpo de citação. Sem isso, toda resposta da thread
    // redetectaria a mesma autorização, para sempre.
    const detectada = detectAuthorization(
      { from: message.from, text: entradaOrigem?.text || '' },
      autorizadores
    );
    if (!detectada) return;

    const quem = displayNameFromEmail(message.from) || detectada.email;
    await appendTicketHistory(db, ticketRef, [{
      id: `auth-${entradaOrigem.id}`,
      type: 'system',
      sender: 'Sistema',
      time: message.internalDate || new Date(),
      text: `✅ Autorização por e-mail de ${quem} (${detectada.email}): “${detectada.quote}” — confira o que foi autorizado antes de seguir.`,
      visibility: 'internal',
    }]);

    await ticketRef.set({
      lastAuthorization: {
        email: detectada.email,
        name: quem,
        quote: detectada.quote,
        messageId: message.messageId || null,
        at: message.internalDate || new Date(),
      },
      updatedAt: new Date(),
    }, { merge: true });
  } catch (error) {
    // Detecção é um EXTRA: se falhar, a mensagem já entrou na OS e o e-mail está lá
    // para ser lido. Derrubar o inbound por causa disto seria trocar o certo pelo
    // duvidoso.
    console.error('[mail] Falha ao registrar autorizacao', ticketId, error);
  }
}

function getGmailStateRef(db) {
  return db.collection('config').doc(GMAIL_SYNC_STATE_DOC);
}

function decodeBase64Any(input) {
  if (!input) return '';
  const normalized = String(input).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64').toString('utf8');
}

function decodePubSubPayload(input) {
  const decoded = decodeBase64Any(input);
  return safeJsonParse(decoded);
}

// Comparação em tempo constante para evitar timing oracle na verificação de segredos.
function matchesAnySecret(provided, secrets) {
  return secrets.some(secret => secretsMatch(provided, secret));
}

async function authorizeEmailOutboxDelivery(req) {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && secretsMatch(bearer, cronSecret)) {
    return { automated: true, user: null };
  }
  return {
    automated: false,
    user: await requireUserWithRoles(req, ['Admin', 'Gestor']),
  };
}

async function authorizeEmailOutboxWorker(req) {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && secretsMatch(bearer, cronSecret)) return;
  await requireUserWithRoles(req, ['Admin']);
}

// `allowedRoles` só vale para a via "usuário logado pelo painel"; a via do
// cron/Pub-Sub continua sendo o segredo compartilhado. Default Admin: só o
// gmail-sync (que o InboxView dispara sozinho) abre para Gestor — o gmail-watch
// reconfigura o watch do Gmail e fica restrito.
/**
 * ⚠️ SEGREDO NA URL, SÓ NO PUSH E SÓ O DO PUSH (auditoria de segurança, 14/10/2026).
 *
 * `?secret=` era aceito em todas estas rotas e para os três segredos — inclusive o
 * `CRON_SECRET`, que abre o resto dos agendados. URL vai parar no log da Vercel e no
 * histórico de quem testa à mão. Os crons do GitHub já mandavam `Authorization`.
 *
 * O push do Gmail é a exceção porque não tem escolha: a assinatura de push do
 * Pub/Sub só manda o segredo na URL. Por isso lá (`aceitaSegredoNaUrl`) a URL
 * aceita o `GMAIL_PUSH_SECRET` e mais nenhum. E ele vale SÓ no push, por URL ou por
 * cabeçalho: como fica gravado no log, não pode abrir o `gmail-watch`, que reinicia o
 * watch e reescreve o `lastHistoryId` (revisão de segurança, 14/10/2026).
 */
async function authorizeGmailAutomation(req, allowedRoles = ['Admin'], { aceitaSegredoNaUrl = false } = {}) {
  const watchSecret = process.env.GMAIL_PUSH_SECRET;
  const syncSecret = process.env.GMAIL_SYNC_SECRET;
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const provided = req.headers['x-sync-secret'] || req.headers['x-gmail-push-secret'] || bearer;
  const validSecrets = [aceitaSegredoNaUrl ? watchSecret : null, syncSecret, cronSecret].filter(Boolean);

  if (provided && matchesAnySecret(provided, validSecrets)) {
    return;
  }
  if (aceitaSegredoNaUrl && watchSecret && req.query?.secret && secretsMatch(String(req.query.secret), watchSecret)) {
    return;
  }

  let adminError = null;
  try {
    await requireUserWithRoles(req, allowedRoles);
    return;
  } catch (error) {
    adminError = error;
    // Segue para validação por segredo abaixo.
  }

  if (validSecrets.length === 0) {
    await requireUserWithRoles(req, allowedRoles);
    return;
  }

  // Chamada de GENTE pelo painel (bearer que não é segredo, com User-Agent de
  // navegador): o motivo real é o do requireUserWithRoles — "Permissão
  // insuficiente" (não é Admin), "Usuário inativo", "sem cadastro no diretório".
  // Mascarar isso como "Segredo inválido" mandava o usuário caçar um segredo de
  // cron que não tem nada a ver com o problema dele.
  const looksLikeBrowser = /mozilla|chrome|safari|edge/i.test(String(req.headers['user-agent'] || ''));
  if (adminError && bearer && looksLikeBrowser) {
    throw adminError;
  }

  if (!provided || !matchesAnySecret(provided, validSecrets)) {
    // Detalha o chamador (sem expor o segredo) para diagnosticar de onde vem o
    // segredo errado: bearer = cron do GitHub; x-gmail-push-secret = push do
    // Gmail/Pub-Sub; query.secret = chamada manual; user-agent ajuda a confirmar.
    const via = [
      req.query?.secret ? 'query.secret' : null,
      req.headers['x-sync-secret'] ? 'x-sync-secret' : null,
      req.headers['x-gmail-push-secret'] ? 'x-gmail-push-secret' : null,
      bearer ? 'bearer' : null,
    ].filter(Boolean).join(',') || 'nenhum';
    const ua = String(req.headers['user-agent'] || '?').slice(0, 80);
    throw new Error(`Segredo inválido (via: ${via}; ua: ${ua}).`);
  }
}

// Avisa na OS (histórico + notificação) quando um e-mail enviado foi
// rejeitado/bloqueado. Resolve a OS pelo X-OS-Ticket-ID embutido no bounce
// (header que setamos nos envios), pelo OS-xxxx do corpo, ou pela thread.
async function handleBounceNotice(db, message) {
  const bounce = detectBounce(message);
  if (!bounce) return false;

  const body = `${message.text || ''}\n${message.html || ''}`;
  const ticketId =
    (body.match(/X-OS-Ticket-ID:\s*(OS-\d+)/i) || [])[1]?.toUpperCase() ||
    parseTicketId(message.subject) ||
    parseTicketId(body) ||
    (await resolveTicketIdByThreadReferences(db, message.inReplyTo, message.references));

  // O aviso PRECISA dizer para quem não chegou: sem o endereço, ninguém consegue
  // agir (foi o que aconteceu com 261 bounces gravados sem destinatario). Quando o
  // NDR não entrega o endereço, cai no texto genérico em vez de mentir.
  const paraQuem = bounce.recipients.length ? ` para ${bounce.recipients.join(', ')}` : '';
  const noteText = `⚠️ E-mail bloqueado: a resposta enviada por e-mail${paraQuem} foi rejeitada/bloqueada pelo provedor de destino e pode não ter chegado ao destinatário.`;
  const dedupeKey = buildInboundMessageLockId(message.messageId, body) || randomUUID().replace(/-/g, '');
  // Um único aviso por OS (por dia): vários bounces do mesmo envio — ou um NDR
  // por destinatário — colapsam num só "e-mail bloqueado", sem encher a OS/sino.
  const dayBucket = new Date().toISOString().slice(0, 10);
  const consolidationKey = ticketId ? `${ticketId}-${dayBucket}` : dedupeKey;

  if (ticketId) {
    const ticketRef = db.collection('tickets').doc(ticketId);
    const entryId = `bounce-${consolidationKey}`;
    await appendTicketHistory(db, ticketRef, [{
      id: entryId,
      type: 'system',
      sender: 'Sistema',
      time: message.internalDate || new Date(),
      text: noteText,
      visibility: 'internal',
    }]);
  }

  // Notificação consolidada por OS (idempotente): um só aviso no sino por OS.
  await db.collection('notifications').doc(`bounce-${consolidationKey}`).set({
    type: 'email-bounce',
    ticketId: ticketId || null,
    title: ticketId ? `E-mail bloqueado — ${ticketId}${paraQuem}` : `E-mail bloqueado${paraQuem}`,
    body: noteText,
    audienceRoles: ['Admin', 'Gestor'],
    read: false,
    ttlAt: notificationTtlAt(),
    createdAt: new Date(),
    updatedAt: new Date(),
  }, { merge: true });

  await logEmailEvent({
    type: 'bounce',
    status: 'failed',
    provider: 'gmail',
    ticketId: ticketId || null,
    fromEmail: bounce.recipients[0] || null,
    subject: message.subject || '',
    messageId: message.messageId || message.id || null,
    error: `${bounce.recipients.join(', ')} — ${bounce.reason}`.slice(0, 250),
  });
  return true;
}

/**
 * O remetente já faz parte da OS? Ver `api/_lib/remetenteDaOs.js` — o número no
 * assunto deixou de ser credencial em 14/10/2026. `dono` (solicitante e cópias) pode
 * trocar a cópia da conversa; `reconhecido` só acrescenta.
 */
async function remetenteConheceAOs(db, ticketId, fromEmail) {
  const [ticketSnap, threadsSnap, usuarios] = await Promise.all([
    db.collection('tickets').doc(ticketId).get(),
    db.collection('emailThreads').where('ticketId', '==', ticketId).limit(20).get(),
    getCachedUsers(db),
  ]);
  const ticket = ticketSnap.exists ? ticketSnap.data() : null;
  return {
    reconhecido: remetenteReconhecido({
      fromEmail,
      ticket,
      threads: threadsSnap.docs.map(doc => doc.data()),
      emailsDaEquipe: usuarios
        .filter(usuario => usuario.status === 'Ativo' && usuario.active !== false)
        .map(usuario => usuario.email),
    }),
    dono: remetenteDonoDaOs({ fromEmail, ticket }),
  };
}

async function processGmailInboundMessage(db, msg, source) {
  // Trava o tamanho do corpo ANTES de qualquer persistência: e-mail com corpo
  // gigante (thread reencaminhada N vezes) estouraria o teto de 1 MiB/doc do
  // Firestore e derrubaria o processamento de TODAS as mensagens do lote.
  // ⚠️ Assunto e remetente também (seguranca, N1-c, 07/12/2026): chegam sem corte do Gmail, e
  // as regex de assunto/remetente com 100 K de "[" ou de espaços levavam 15–30 s. O RFC 5322
  // dá 998 caracteres por linha; 2.000 sobra para cabeçalho dobrado de verdade.
  // ⚠️ O remetente gigante é DESCARTADO, nunca cortado (seguranca, I1): cortar no meio deixa a
  // aspa do nome sem fecho e o `<atacante@…>` de fora, e `firstEmail` passa a ler o endereço
  // que o atacante escreveu no NOME ("gestor@… xxxx…" <atacante@…>). O DMARC só autentica o
  // domínio de verdade, então a mensagem entrava como do gestor: autorização forjada, dono
  // da OS trocando a cópia. Sem remetente, ela não vira identidade de ninguém.
  const TETO_DO_CABECALHO = 2_000;
  const cortarAssunto = valor => (valor == null ? valor : String(valor).slice(0, TETO_DO_CABECALHO));
  const descartarRemetenteGigante = valor => (valor == null || String(valor).length <= TETO_DO_CABECALHO ? valor : '');
  msg = {
    ...msg,
    text: truncateInboundBody(msg?.text),
    html: truncateInboundBody(msg?.html),
    subject: cortarAssunto(msg?.subject),
    from: descartarRemetenteGigante(msg?.from),
  };

  // Bounce/NDR do provedor (ex.: "Message blocked"): avisa na OS em vez de
  // descartar como mensagem automática (o ignore abaixo o jogaria fora).
  if (await handleBounceNotice(db, msg)) return false;

  if (shouldIgnoreInboundMessage(msg)) {
    await logEmailEvent({
      type: 'inbound',
      status: 'skipped',
      provider: 'gmail',
      ticketId: msg.ticketId || parseTicketId(msg.subject) || parseTicketId(msg.text) || null,
      fromEmail: firstEmail(msg.from),
      subject: msg.subject || '',
      messageId: msg.messageId || msg.id || null,
      error: 'Mensagem automática ou enviada pelo próprio sistema ignorada.',
    });
    return false;
  }

  const messageId = msg.messageId || msg.id || null;
  const fromEmail = firstEmail(msg.from);
  const lock = await acquireInboundMessageLock(db, {
    messageId,
    fallbackKey: `${msg.threadId || 'gmail'}:${msg.subject || ''}:${fromEmail || ''}`,
    provider: 'gmail',
    source,
    fromEmail,
    subject: msg.subject || '',
  });

  if (!lock.acquired) {
    return false;
  }

  try {
    const explicitTicketId = msg.ticketId || parseTicketId(msg.subject) || parseTicketId(msg.text);
    // ⚠️ Quem cita uma OS sem fazer parte dela vai para a fila, não para a OS. Antes,
    // "OS-0331" no assunto bastava para injetar mensagem e anexo e trocar o CC da
    // conversa — e o CC trocado passava a receber as atualizações da OS.
    const conheceACitada = explicitTicketId ? await remetenteConheceAOs(db, explicitTicketId, fromEmail) : null;
    const remetenteDeFora = conheceACitada ? !conheceACitada.reconhecido : false;
    let referencedTicketId = explicitTicketId
      ? null
      : (await resolveTicketIdByThreadReferences(db, msg.inReplyTo, msg.references))
        || (await resolveTicketIdByGmailThread(db, msg.threadId));
    // Resposta cujo vínculo de thread falhou: casa por remetente+assunto numa OS
    // aberta antes de cogitar abrir OS nova — senão viraria "Nova OS" duplicada.
    if (!explicitTicketId && !referencedTicketId && isLikelyThreadReply(msg)) {
      referencedTicketId = await resolveTicketIdByRequesterSubject(db, fromEmail, msg.subject);
    }

    // A OS desta conversa foi APAGADA. Sem esta consulta, a resposta vira OS nova —
    // sem histórico, ressuscitando o que alguém decidiu excluir. Aconteceu em 12/08:
    // 105 OS da universidade saíram a pedido da coordenadora e horas depois um
    // "Ciente. @Fulano, você tem alguém que faça esse serviço?" nasceu como OS-0331.
    //
    // Vai para a fila de e-mail solto, não para o lixo: quem apagou pode ter apagado
    // errado, e abrir OS a partir dali é decisão de gente. O sistema registra.
    const lapide = explicitTicketId || referencedTicketId
      ? null
      : await findDeletedTicketForInbound(db, {
          threadId: msg.threadId,
          inReplyTo: msg.inReplyTo,
          references: msg.references,
        }).catch(() => null);

    const createdTicket =
      explicitTicketId || referencedTicketId || lapide ? null : await createTicketFromInbound(db, msg, { sedeLivreNoAssunto: true });
    const ticketId = remetenteDeFora ? null : explicitTicketId || referencedTicketId || createdTicket?.id;
    if (!ticketId) {
      // Antes isto era um descarte MUDO: e-mail com [SEDE] desconhecida (ou sem
      // colchete) sumia sem log nenhum e ninguém percebia a OS perdida. Agora
      // aparece na tela de Saúde de E-mail com o motivo.
      await logEmailEvent({
        type: 'inbound',
        status: 'skipped',
        provider: 'gmail',
        fromEmail: fromEmail || null,
        subject: msg.subject || '',
        messageId,
        error: remetenteDeFora
          ? `Cita a ${explicitTicketId}, mas o remetente não faz parte dela — foi para a fila de mensagens soltas.`
          : lapide
            ? `A OS desta conversa (${lapide.ticketId}) foi apagada — a resposta não virou OS nova.`
            : 'Nenhuma OS: assunto sem [SEDE] reconhecida e sem vínculo com OS existente.',
      });
      // ...e também numa coleção PRÓPRIA. Pescar isto de dentro de emailEvents não
      // funciona: são 8,7 mil eventos, dominados por `sync`, e qualquer consulta com
      // teto perde justamente as mensagens mais antigas — as que estão esquecidas há
      // mais tempo. Aqui são poucos documentos, com TTL, e a tela lê todos.
      const dropId = buildInboundMessageLockId(messageId, msg.subject || '') || randomUUID().replace(/-/g, '');
      // Guarda os anexos ANTES de a OS existir. Sem isto a mensagem entra na fila
      // mutilada, e "criar OS" a partir dela nasceria sem as fotos do problema.
      const anexosGuardados = await uploadInboundAttachments(dropId, msg.attachments || [], 'dropped');
      await db
        .collection('inboundDropped')
        .doc(dropId)
        .set(
          {
            fromEmail: fromEmail || null,
            ccEmail: msg.cc || null,
            subject: msg.subject || '',
            // O CORPO fica guardado. Sem ele, a fila mostraria que uma mensagem se
            // perdeu e não daria como recuperá-la: a OS criada depois nasceria vazia,
            // e a pessoa teria que ir caçar o e-mail no Gmail.
            text: truncateInboundBody(extractInboundMessageBody(msg.text, msg.html) || ''),
            // ⚠️ Decidido AQUI, no e-mail cru: o `text` acima já passou pelo extrator, que
            // apaga a linha "Forwarded message". Olhar só ele no "criar" publicava a
            // conversa encaminhada (seguranca, 04/12/2026; ver `ehEncaminhamento`).
            encaminhamento: ehEncaminhamento(msg),
            messageId: messageId || null,
            threadId: msg.threadId || null,
            // Anexos NÃO são preservados: eles só sobem quando há uma OS de destino.
            // Quem resolver a fila precisa saber disso.
            attachmentCount: Array.isArray(msg.attachments) ? msg.attachments.length : 0,
            attachments: anexosGuardados,
            // O motivo importa para quem resolve a fila: "sem sede" pede triagem,
            // "OS apagada" pede decisão sobre reabrir um assunto encerrado de propósito.
            reason: remetenteDeFora ? 'remetente-desconhecido' : lapide ? 'os-apagada' : 'sem-sede-e-sem-vinculo',
            deletedTicketId: lapide ? lapide.ticketId : null,
            // ⚠️ O TERRITÓRIO DA OS APAGADA VEM JUNTO (F3.6, 14/12/2026). A mensagem fala
            // de uma sede: na Triagem, só quem enxergava aquela OS a vê (`visivelNaFila`).
            // Lápide gravada antes desta data não tem território, e o item fica só para o
            // Admin — fail-closed, decisão do Chefe que o dono pode rever.
            regionId: lapide?.regionId || null,
            siteId: lapide?.siteId || null,
            sede: lapide?.sede || null,
            citedTicketId: remetenteDeFora ? explicitTicketId : null,
            status: 'pendente',
            receivedAt: msg.internalDate || new Date(),
            createdAt: new Date(),
            ttlAt: notificationTtlAt(),
          },
          { merge: true }
        );
      await finalizeInboundMessageLock(lock.ref);
      return false;
    }
    const inboundAttachments = createdTicket
      ? (Array.isArray(createdTicket.attachments) ? createdTicket.attachments : [])
      : await uploadInboundAttachments(ticketId, msg.attachments || []);

    let threadRef = db.collection('emailThreads').doc(ticketId);
    if (msg.threadId) {
      const byThreadSnap = await db
        .collection('emailThreads')
        .where('ticketId', '==', ticketId)
        .limit(20)
        .get();
      const matchedDoc = byThreadSnap.docs.find(doc => String(doc.data()?.gmailThreadId || '') === String(msg.threadId));
      if (matchedDoc) {
        threadRef = matchedDoc.ref;
      }
    }
    const now = msg.internalDate || new Date();
    const toEmail = firstEmail(msg.to);
    const ccRecipients = filterCopyRecipients(mergeEmailLists(msg.to, msg.cc), [fromEmail]);
    const references = String(msg.references || '')
      .split(/\s+/)
      .map(value => value.trim())
      .filter(Boolean);
    const mergedReferences = limitarReferencias([...references, msg.inReplyTo, messageId]);
    const participants = [fromEmail, toEmail, ...ccRecipients].filter(Boolean);
    // ⚠️ A CÓPIA DA CONVERSA SÓ MUDA PELA MÃO DE QUEM É DA OS (14/10/2026). O `ccEmail`
    // daqui é juntado aos envios seguintes: quem o troca passa a receber a OS. A trava
    // do número no assunto fechava uma porta só; quem chegasse por References ou
    // thread do Gmail ainda trocava a cópia. Mensagem de quem não é da OS entra, mas
    // não mexe em quem recebe — nem vira participante, que é o que reconhece depois.
    // Dono da OS TROCA a cópia (pode tirar alguém); reconhecido só ACRESCENTA — ver
    // `remetenteDonoDaOs`. A OS que nasce deste e-mail é do remetente.
    const conhece = createdTicket ? null : conheceACitada || (await remetenteConheceAOs(db, ticketId, fromEmail));
    const trocaACopia = Boolean(createdTicket) || Boolean(conhece?.dono);
    const podeMexerNaCopia = trocaACopia || Boolean(conhece?.reconhecido);
    const copiaDaConversa = !podeMexerNaCopia || trocaACopia
      ? ccRecipients
      : mergeEmailLists((await threadRef.get()).data()?.ccEmail || '', ccRecipients);

    await threadRef.set(
      {
        ticketId,
        ...(createdTicket && messageId ? { rootMessageId: messageId } : {}),
        ...(createdTicket && msg.subject ? { originalSubject: repairMojibake(msg.subject), subject: repairMojibake(msg.subject) } : {}),
        lastMessageId: messageId,
        lastDirection: 'inbound',
        lastInboundAt: now,
        updatedAt: now,
        references: mergedReferences,
        gmailThreadId: msg.threadId || null,
        ...(podeMexerNaCopia && ccRecipients.length > 0 ? { ccEmail: copiaDaConversa.join(', ') } : {}),
        ...(podeMexerNaCopia && participants.length > 0 ? { participants: FieldValue.arrayUnion(...participants) } : {}),
      },
      { merge: true }
    );

    if (messageId) {
      const duplicateSnap = await threadRef
        .collection('messages')
        .where('messageId', '==', messageId)
        .limit(1)
        .get();
      if (!duplicateSnap.empty) {
        await finalizeInboundMessageLock(lock.ref);
        return false;
      }
    }

    await threadRef.collection('messages').add({
      direction: 'inbound',
      fromEmail: fromEmail || null,
      toEmail: toEmail || null,
      ccEmail: ccRecipients.join(', ') || null,
      subject: msg.subject || '',
      text: msg.text || null,
      html: msg.html || null,
      messageId,
      inReplyTo: msg.inReplyTo || null,
      references: mergedReferences,
      provider: 'gmail',
      attachments: inboundAttachments,
      createdAt: now,
    });

    await db.collection('ticketInbound').add({
      ticketId,
      fromEmail: fromEmail || null,
      ccEmail: ccRecipients.join(', ') || null,
      subject: msg.subject || '',
      text: msg.text || null,
      html: msg.html || null,
      messageId,
      attachments: inboundAttachments,
      createdAt: now,
      source,
    });

    await finalizeInboundMessageLock(lock.ref, ticketId);

    if (!createdTicket) {
      await appendInboundMessageToTicketHistory(db, ticketId, {
        ...msg,
        attachments: inboundAttachments,
        internalDate: now,
      });
    }

    await logEmailEvent({
      type: 'inbound',
      status: 'success',
      provider: 'gmail',
      ticketId,
      fromEmail: fromEmail || null,
      subject: msg.subject || '',
      messageId,
    });

    return true;
  } catch (error) {
    await releaseInboundMessageLock(lock.ref);
    throw error;
  }
}

async function processGmailInboundMessageIds(db, messageIds, source) {
  let processed = 0;
  const failedIds = [];

  for (const messageId of messageIds) {
    if (!messageId) continue;
    try {
      const msg = await gmailGetMessage(messageId);
      const ok = await processGmailInboundMessage(db, msg, source);
      if (ok) processed += 1;
    } catch (error) {
      // Uma única mensagem-veneno (corpo gigante que estoura o teto de 1 MiB/doc,
      // parse quebrado) NÃO pode abortar o lote e travar todo o inbound em loop de
      // reentrega. Loga (visível na saúde de e-mail), marca como falha e segue.
      // O sync usa `failedIds` para NÃO marcar a mensagem como vista → falha
      // transitória (429/hiccup do Firestore) é retentada no próximo ciclo.
      failedIds.push(messageId);
      console.error('[mail] falha ao processar mensagem inbound', messageId, error);
      try {
        await logEmailEvent({
          type: 'inbound',
          status: 'error',
          provider: 'gmail',
          messageId,
          error: error?.message || 'Falha ao processar mensagem inbound.',
        });
      } catch {
        // logEmailEvent é best-effort; nunca deve mascarar o loop.
      }
    }
  }

  return { processed, failedIds };
}

async function canSendPublicCreationEmail(db, ticketId, toEmail, internalCopy) {
  if (!ticketId) return false;

  const ticketSnap = await db.collection('tickets').doc(ticketId).get();
  if (!ticketSnap.exists) return false;

  const ticket = ticketSnap.data() || {};

  // Only allow within 10 minutes of ticket creation to prevent replay abuse.
  const createdAt =
    ticket.createdAt instanceof Date
      ? ticket.createdAt
      : typeof ticket.createdAt?.toDate === 'function'
        ? ticket.createdAt.toDate()
        : null;
  if (!createdAt || Date.now() - createdAt.getTime() > 10 * 60 * 1000) return false;

  const requesterEmail = String(ticket.requesterEmail || '').trim().toLowerCase();
  const internalEmail = getInternalNotificationEmail();
  const normalizedRecipient = String(toEmail || '').trim().toLowerCase();

  if (internalCopy && internalEmail) return true;
  return Boolean(requesterEmail && normalizedRecipient && requesterEmail === normalizedRecipient);
}

async function buildNextTicketId(db) {
  return reserveNextTicketId(db);
}
function buildInboundMessageLockId(messageId, fallbackKey = '') {
  const base = String(messageId || fallbackKey || '')
    .trim()
    .toLowerCase();
  if (!base) return null;
  return createHash('sha256').update(base).digest('hex');
}
function isAlreadyExistsError(error) {
  return (
    error?.code === 6 ||
    error?.code === 'already-exists' ||
    /already exists/i.test(String(error?.message || ''))
  );
}
async function acquireInboundMessageLock(db, options) {
  const lockId = buildInboundMessageLockId(options.messageId, options.fallbackKey);
  if (!lockId) {
    return { acquired: true, ref: null, data: null };
  }
  const ref = db.collection('inboundMessageLocks').doc(lockId);
  try {
    await ref.create({
      messageId: options.messageId || null,
      fallbackKey: options.fallbackKey || null,
      provider: options.provider || null,
      source: options.source || null,
      fromEmail: options.fromEmail || null,
      subject: options.subject || '',
      status: 'processing',
      createdAt: new Date(),
    });
    return { acquired: true, ref, data: null };
  } catch (error) {
    if (!isAlreadyExistsError(error)) throw error;
    const snap = await ref.get();
    return { acquired: false, ref, data: snap.exists ? snap.data() : null };
  }
}
async function finalizeInboundMessageLock(ref, ticketId = null) {
  if (!ref) return;
  // Marca como processado em vez de apagar: reentregas da MESMA mensagem
  // (push seguido de sync) reencontram este lock, recaem em acquired:false e
  // são deduplicadas — antes o delete deixava recriar o lock e criava OS dupla.
  await ref
    .set({ status: 'done', ticketId: ticketId || null, completedAt: new Date() }, { merge: true })
    .catch(() => undefined);
}
async function releaseInboundMessageLock(ref) {
  if (!ref) return;
  try {
    await ref.delete();
  } catch (error) {
    // Não bloqueia (permite novo processamento), mas registra: falha recorrente
    // aqui pode indicar problema no lock de deduplicação.
    console.error('[mail] falha ao liberar lock de mensagem inbound', error);
  }
}
// Os apelidos de sede e o matcher do [SEDE] vivem em ./_lib/siteMatch.js
// (lógica pura + testada — foi a origem de vários bugs de inbound).
async function resolveSiteContext(db, siteCode) {
  // Cacheado (TTL ~60s): roda por e-mail de entrada (e por-doc no reprocess).
  const [sites, regions] = await Promise.all([
    getCachedSites(db),
    getCachedRegions(db),
  ]);
  const site = matchSiteCode(siteCode, sites);
  const region = site ? regions.find(item => item.id === site.regionId) || null : null;
  return { site, region };
}

function isActiveUser(user) {
  const status = normalizeKey(user?.status || 'ativo');
  return user?.active !== false && (status === '' || status === 'ativo' || status === 'active');
}

function isGestorRole(role) {
  const normalized = normalizeKey(role);
  return normalized === 'gestor';
}

async function notifyScopedManagersNewInboundTicket(db, ticket, message) {
  const siteId = String(ticket?.siteId || '').trim();
  const regionId = String(ticket?.regionId || '').trim();
  if (!siteId && !regionId) return;

  const copiedRecipients = new Set(
    mergeEmailLists(message?.to, message?.cc)
      .map(value => String(value || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const users = await getCachedUsers(db);
  // ⚠️ PELA REGRA ÚNICA DO TERRITÓRIO (F3.8, A7). Antes, sede e região da OS eram
  // comparadas cruas com `siteIds`/`regionIds`: o Gestor com a região só por UMA sede
  // marcada era avisado da OS nova de outra sede da região — uma OS que ele não abre.
  const territory = await readTerritoryCatalog(db);
  const gestores = users
    .filter(user => isGestorRole(user.role))
    .filter(user => isActiveUser(user))
    .filter(user => canUserAccessTicket(user, ticket, territory.regions, territory.sites))
    .filter(user => {
      const email = firstEmail(user.email);
      if (!email) return false;
      return !copiedRecipients.has(email);
    });

  const ticketId = String(ticket?.id || '').trim();
  if (gestores.length === 0 || !ticketId) return;

  // ENFILEIRA (não envia direto): antes eram N envios SÍNCRONOS no caminho do
  // inbound — uma rajada de OS batia no rate limit do Gmail e o catch engolia a
  // falha, então o gestor simplesmente não era avisado e ninguém percebia. Agora
  // cada aviso é um item da outbox, com retry/backoff e dead-letter alertado; o
  // worker drena com throttle. A chave é determinística por (OS, gestor) e usamos
  // create(): reprocessar a mesma mensagem inbound não duplica o aviso.
  // UM item por OS, com todos os gestores juntos — não um por pessoa.
  //
  // Era um documento por (OS, gestor), e a chave por destinatário existia para
  // idempotência no reprocessamento, não porque envios separados fossem desejáveis.
  // O efeito colateral era volume: 4 e-mails para a mesma OS nova hoje, e a região
  // Benfica tem 7 gestores no escopo — sete mensagens idênticas sobre a mesma OS.
  // Volume de e-mail é o risco nº 1 declarado deste projeto.
  //
  // A idempotência não se perde: a chave continua determinística, agora por OS.
  const now = new Date();
  const destinatarios = [...new Set(
    gestores.map(gestor => firstEmail(gestor.email)).filter(Boolean).map(email => email.toLowerCase())
  )];
  if (destinatarios.length === 0) return;

  const outboxKey = 'mgrnotify';
  try {
    await db.collection('emailOutbox').doc(`${ticketId}__${outboxKey}`).create({
      id: outboxKey,
      commandKey: outboxKey,
      type: EMAIL_OUTBOX_TYPES.MANAGER_NEW_TICKET,
      ticketId,
      trigger: 'EMAIL-NOVA-OS-GESTOR',
      recipients: destinatarios,
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });
  } catch (error) {
    // Já enfileirado (reprocessamento da mesma mensagem) — não duplica o aviso.
    if (isAlreadyExistsError(error)) return;
    console.error('[mail] falha ao enfileirar aviso de nova OS ao gestor', error);
  }
}

const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024; // 10 MB per file

// Teto por campo de corpo de e-mail persistido (~100 KB). Firestore limita cada
// doc a 1 MiB; uma thread reencaminhada N vezes estouraria o limite e derrubaria
// a gravação da mensagem/OS. Truncar mantém o inbound vivo e o doc da OS enxuto.
const MAX_INBOUND_BODY_CHARS = 100_000;
function truncateInboundBody(value) {
  const input = typeof value === 'string' ? value : value == null ? '' : String(value);
  if (input.length <= MAX_INBOUND_BODY_CHARS) return input;
  return `${input.slice(0, MAX_INBOUND_BODY_CHARS)}\n\n[…mensagem truncada pelo sistema…]`;
}

/**
 * Sobe os anexos de um e-mail que entrou.
 *
 * `escopo` existe porque nem toda mensagem tem OS na hora em que chega: a que não
 * casa com nenhuma vai para a fila de não-associados, e até hoje os anexos dela eram
 * simplesmente PERDIDOS — avisar "2 anexos não preservados" é honesto, mas não é
 * preservar. Guardados sob `dropped/`, eles são copiados para a OS quando alguém
 * resolve a fila.
 */
async function uploadInboundAttachments(ticketId, attachments, escopo = 'inbound') {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];

  const filtered = attachments.slice(0, MAX_ATTACHMENTS);

  const bucket = getStorage().bucket();
  const uploadedAt = new Date();
  const results = [];

  for (let index = 0; index < filtered.length; index += 1) {
    const attachment = filtered[index];
    if (!attachment?.buffer) continue;

    const fileSize = Number(attachment.size || attachment.buffer.length || 0);
    if (fileSize > MAX_ATTACHMENT_SIZE) continue;

    // Allow-list de MIME: anexos não permitidos (SVG/HTML/executáveis) são
    // ignorados sem interromper o processamento do e-mail inbound.
    if (!isAllowedAttachmentMime(attachment.mimeType)) continue;
    if (!isAttachmentContentCompatible(attachment.buffer, attachment.mimeType)) continue;
    const contentType = normalizeMimeType(attachment.mimeType);

    const embutida = attachment.inline === true;
    const filename = slugFilename(attachment.filename || `anexo-${index + 1}`);
    const path =
      escopo === 'dropped'
        ? `attachments/dropped/${ticketId}/${Date.now()}-${index + 1}-${filename}`
        : `attachments/tickets/inbound/${ticketId}/${Date.now()}-${index + 1}-${filename}`;
    const file = bucket.file(path);

    await file.save(attachment.buffer, {
      resumable: false,
      contentType,
      metadata: {
        contentType,
      },
    });

    results.push({
      id: randomUUID(),
      name: attachment.filename || filename,
      path,
      url: '',
      contentType,
      size: Number(attachment.size || attachment.buffer.length || 0),
      uploadedAt,
      // Imagem embutida no corpo (assinatura, logo, print colado) fica marcada para a
      // tela poder separá-la da foto do problema. Guardar do mesmo jeito é decisão:
      // a mesma marca vale para a foto que a sede cola no corpo, e apagar por ela
      // jogaria fora a evidência.
      ...(embutida ? { inline: true } : {}),
      category: 'attachment',
    });
  }

  return results;
}

/**
 * Move os anexos guardados na fila para dentro da OS.
 *
 * COPIA, não referencia: o proxy de anexos só libera caminhos em
 * `attachments/tickets/.../<ticketId>/...` — e essa checagem existe para impedir que
 * uma OS sirva arquivo de outra. Apontar para `dropped/` faria o anexo aparecer na
 * tela e dar 403 no clique.
 */
async function copiarAnexosDaFila(dropId, ticketId, guardados) {
  if (!Array.isArray(guardados) || guardados.length === 0) return [];
  const bucket = getStorage().bucket();
  const copiados = [];

  for (const item of guardados) {
    try {
      const origem = String(item?.path || '');
      if (!origem.startsWith('attachments/dropped/')) continue;
      const nome = origem.split('/').pop();
      const destino = `attachments/tickets/inbound/${ticketId}/${nome}`;
      await bucket.file(origem).copy(bucket.file(destino));
      copiados.push({ ...item, id: randomUUID(), path: destino, url: '' });
    } catch (error) {
      // Um anexo que falha não pode impedir a OS de nascer: o e-mail original
      // continua no Gmail, e perder a OS inteira seria pior.
      console.error('[fila] falha ao copiar anexo', dropId, item?.path, error);
    }
  }
  return copiados;
}

/**
 * Primeiro candidato de "[SEDE] assunto" que casa com uma sede REAL do catálogo.
 *
 * A validação é o que separa `[BS]` de `[GitHub]`/`[Action Required]`: o padrão de
 * colchete casa com qualquer notificação, e sem o catálogo o sistema criaria OS-lixo
 * a partir delas. Por isso percorre os candidatos em ordem de confiança em vez de
 * confiar no primeiro colchete que encontrar.
 */
async function resolveSiteFromSubject(db, subject) {
  for (const candidate of parseNewTicketSubjectCandidates(subject)) {
    const { site, region } = await resolveSiteContext(db, candidate.siteCode);
    if (site) return { site, region, parsedSubject: candidate };
  }
  return null;
}

function assuntoSemPrefixos(assunto) {
  let atual = String(assunto || '');
  let anterior = '';
  while (atual !== anterior) {
    anterior = atual;
    atual = stripSubjectPrefixes(atual.replace(/^\s*(?:(?:res|enc)\s*:\s*)+/i, ''));
  }
  return atual;
}

/**
 * A sede citada SOLTA no assunto ("Vazamento Aldeota"), para o e-mail que não trouxe
 * `[SEDE]` reconhecida. Devolve { site, region, parsedSubject, achada } ou null.
 *
 * ⚠️ Fica FORA de `resolveSiteFromSubject` de propósito. Aquela função também serve à
 * Triagem ("Criar OS" com a sede escolhida por quem clicou) e ao reprocessamento, que
 * regrava a sede de OS antigas; um fallback ali escolheria sede fora do território
 * autorizado ou trocaria a sede de OS já existentes (seguranca, E1). A regra de quais
 * palavras contam mora em `sedeCitadaNoAssunto`; a de quais mensagens podem usá-la,
 * em `motivoParaNaoUsarSedeSolta`.
 */
async function resolverSedeSoltaNoAssunto(db, message) {
  // O Reply-To junto: é a caixa da equipe, e e-mail citado DELA também é resposta (E1-a).
  const enderecosDoSistema = [...getSystemMailboxEmails(), String(process.env.GMAIL_REPLY_TO_EMAIL || '').trim().toLowerCase()];
  // O nome como `buildFromHeader` (gmail.js) o escreve: o Outlook mostra só ele ("De: SERV3").
  const nomesDoSistema = [process.env.GMAIL_FROM_NAME ?? 'Serv3'];
  if (motivoParaNaoUsarSedeSolta(message, { enderecosDoSistema, nomesDoSistema })) return null;
  const [sites, regions] = await Promise.all([getCachedSites(db), getCachedRegions(db)]);
  const achada = sedeCitadaNoAssunto(message.subject, sites, regions);
  if (!achada) return null;

  // A conversa já tem mensagem esperando na fila: esta é continuação dela, e virar OS
  // sozinha deixaria a irmã para trás — a próxima triagem criaria a 2ª OS (E5). E se
  // alguém DESCARTOU a 1ª mensagem da conversa, foi decisão de gente sobre o assunto:
  // a continuação não vira OS pelas costas dela (seguranca, R1-c).
  const threadId = String(message.threadId || '').trim();
  if (threadId) {
    const irmas = await db.collection('inboundDropped').where('threadId', '==', threadId).limit(20).get();
    if (irmas.docs.some(doc => doc.data()?.status === 'pendente' || doc.data()?.resolution === 'descartada')) return null;
  }

  // A conversa tem mensagem que ESTA caixa enviou: é resposta ao Serv3 (o aviso de chuva,
  // a checagem de visita, que não tem rodapé) ou à equipe. "Ok, vou ver" não vira OS (E3).
  // Por último, porque custa uma ida ao Gmail — e só a mensagem que achou sede chega aqui.
  // ⚠️ Não pelo Message-Id: o Gmail troca o nosso (ver `conversaTemMensagemEnviada`).
  if (await conversaTemMensagemEnviada(threadId)) return null;

  const region = regions.find(item => item.id === achada.site.regionId) || null;
  if (!region) return null;
  return {
    site: achada.site,
    region,
    parsedSubject: {
      siteCode: achada.site.code || achada.site.id,
      // RES:/ENC: (Outlook em português) junto: aqui a resposta entre pessoas entra, e o
      // assunto da OS não pode nascer "RES: Re: lâmpada Aldeota".
      subject: assuntoSemPrefixos(message.subject) || String(message.subject || '').trim(),
    },
    achada,
  };
}

async function createTicketFromInbound(db, message, { sedeLivreNoAssunto = false, encaminhamento = null } = {}) {
  // Checa antes de consumir um número de OS, para não deixar buracos na sequência.
  const resolved =
    (await resolveSiteFromSubject(db, message.subject)) ||
    (sedeLivreNoAssunto ? await resolverSedeSoltaNoAssunto(db, message) : null);
  if (!resolved) return null;
  const { site, region, parsedSubject, achada } = resolved;

  const ticketId = await buildNextTicketId(db);
  const trackingToken = `trk_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const now = message.internalDate || new Date();
  const attachments = await uploadInboundAttachments(ticketId, message.attachments || []);
  const fromEmail = firstEmail(message.from);
  const ccRecipients = filterCopyRecipients(mergeEmailLists(message.to, message.cc), [fromEmail]);
  const requester = displayNameFromEmail(message.from);
  const description = extractInboundMessageBody(String(message.text || '').trim(), message.html) || parsedSubject.subject;
  const waterIssue = hasWaterIssueSignal(parsedSubject.subject) || hasWaterIssueSignal(description);

  const ticket = {
    id: ticketId,
    trackingToken,
    subject: parsedSubject.subject,
    requester,
    requesterEmail: fromEmail || '',
    requesterCcEmails: ccRecipients,
    time: now,
    status: 'Nova OS',
    stageEnteredAt: now,
    type: 'Manutenção Predial Estrutural',
    macroServiceId: null,
    macroServiceName: null,
    serviceCatalogId: null,
    serviceCatalogName: null,
    regionId: region?.id || null,
    region: region?.name || 'Não definida',
    siteId: site?.id || null,
    sede: site?.code || parsedSubject.siteCode,
    sector: 'E-mail',
    priority: 'Trivial',
    waterIssue,
    attachments,
    history: [
      {
        id: `${ticketId}-c1`,
        type: 'customer',
        sender: requester,
        time: now,
        text: description,
        // ⚠️ Encaminhamento é a conversa de outras pessoas: só a equipe (ver `ehEncaminhamento`).
        // Quem chama com o corpo já extraído (a Triagem) traz o veredito pronto.
        ...((encaminhamento ?? ehEncaminhamento(message)) ? { visibility: 'internal' } : {}),
      },
      {
        id: `${ticketId}-s1`,
        type: 'system',
        sender: 'Sistema',
        time: now,
        text: `${ticketId} registrada automaticamente por e-mail.`,
      },
      // Quem aceitar a OS precisa saber que a sede foi DEDUZIDA, para conferir. Interna:
      // a página pública de acompanhamento recusa a entrada. O trecho citado vem do
      // catálogo (é o nome ou código que casou), nunca do assunto cru (E6).
      ...(achada
        ? [{
            id: `${ticketId}-s2`,
            type: 'system',
            sender: 'Sistema',
            time: now,
            visibility: 'internal',
            text: `Sede ${site.code || site.id} reconhecida pelo ${achada.tipo} "${achada.tipo === 'código' ? achada.trecho.toUpperCase() : achada.trecho}" no assunto (o e-mail veio sem [SEDE]). Se estiver errada, troque a sede da OS.`,
          }]
        : []),
    ],
  };

  // create() (não set()): id vindo de sequência regredida colidiria com uma OS real
  // e set() a sobrescreveria em silêncio. create() falha alto em vez de destruir dados.
  await db.collection('tickets').doc(ticketId).create({
    ...ticket,
    // A OS NASCE de uma mensagem de gente — 234 das 270 vieram assim. Sem este
    // carimbo ela nascia sem projeção nenhuma e só ganharia atenção no SEGUNDO
    // e-mail. Era o buraco mais caro da matriz: o caminho mais comum do sistema.
    lastInboundAt: now,
    lastInboundMessageId: `inbound-${ticketId}`,
    createdAt: now,
    updatedAt: now,
  });
  await copyTicketHistoryToSubcollection(db, db.collection('tickets').doc(ticketId), ticket.history)
    .catch(error => console.error('[mail] falha ao espelhar histórico inicial', { ticketId, error }));

  await recomputeOperationalAttention(db, ticketId);

  // Não bloqueia a criação da OS, mas registra: uma falha TOTAL do enfileiramento
  // (ex.: leitura do diretório de usuários indisponível) deixaria os gestores sem
  // aviso — silenciosamente, se este catch continuasse mudo.
  await notifyScopedManagersNewInboundTicket(db, ticket, message).catch(error => {
    console.error('[mail] falha ao enfileirar avisos de nova OS aos gestores', error);
  });

  return ticket;
}

async function handleSend(req, res) {
  let ticketIdForLog = null;
  let toEmailForLog = null;
  let outboxRefForDelivery = null;
  let outboxLeaseToken = null;
  let outboxDeliveryConfirmed = false;
  // Quem trocou a etapa, gravado pelo SERVIDOR no item da outbox (seguranca, R6/R8).
  let atorDoAviso = null;
  // Item de nova OS vindo da fila (F2.2b-2). Só o ramo da outbox liga: o corpo do pedido
  // não chega aqui.
  let novaOsDaFila = false;
  // Resposta ao solicitante vinda da fila (F2.2b-1): o papel de QUEM ESCREVEU (filtra os
  // anexos, também quando quem entrega é o cron) e quando a resposta foi gravada.
  let respostaDaFila = null;
  const providerForLog = resolveConfiguredEmailProvider();

  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }

    let body = await readJsonBody(req);
    const db = getAdminDb();
    let preauthenticatedUser = null;
    let automatedOutboxDelivery = false;
    const requestedOutboxKey = String(body?.outboxKey || '').trim();
    if (requestedOutboxKey) {
      const authorization = await authorizeEmailOutboxDelivery(req);
      preauthenticatedUser = authorization.user;
      automatedOutboxDelivery = authorization.automated;
      const requestedTicketId = required(body.ticketId, 'ticketId');
      const requestedTicketSnap = await db.collection('tickets').doc(requestedTicketId).get();
      if (!requestedTicketSnap.exists) {
        return sendJson(res, 404, { ok: false, error: 'OS não encontrada.' });
      }
      const requestedTicket = { id: requestedTicketSnap.id, ...requestedTicketSnap.data() };
      if (preauthenticatedUser && preauthenticatedUser.role !== 'Admin') {
        const territory = await readTerritoryCatalog(db);
        if (!canUserAccessTicket(
          preauthenticatedUser,
          requestedTicket,
          territory.regions,
          territory.sites
        )) {
          return sendJson(res, 403, { ok: false, error: 'Sem acesso a esta OS.' });
        }
      }

      // ⚠️ ITEM FINANCEIRO MORTO, SÓ O ADMIN REABRE (seguranca A6, decisão do dono, F2.2b-1).
      // O Gestor reabria qualquer item em dead-letter do seu escopo, quantas vezes quisesse —
      // inclusive o pagamento ao fornecedor. Os outros tipos ele continua reabrindo. O tipo só
      // se conhece na transação do claim; a recusa vira 403 logo abaixo.
      const claim = await claimEmailOutbox(db, requestedTicketId, requestedOutboxKey, {
        respectSchedule: automatedOutboxDelivery,
        allowDeadLetterRetry: automatedOutboxDelivery
          ? false
          : preauthenticatedUser?.role === 'Admin' || (item => item.type !== EMAIL_OUTBOX_TYPES.FINANCE_PAYMENT),
      });
      if (claim.state === 'sent') {
        return sendJson(res, 200, {
          ok: true,
          ticketId: requestedTicketId,
          outboxKey: requestedOutboxKey,
          alreadySent: true,
          messageId: claim.data?.messageId || null,
        });
      }
      if (claim.state === 'busy') {
        return sendJson(res, 409, {
          ok: false,
          error: 'Este e-mail já está sendo enviado. Aguarde alguns instantes.',
        });
      }
      if (claim.state === 'deferred') {
        return sendJson(res, 200, {
          ok: true,
          ticketId: requestedTicketId,
          outboxKey: requestedOutboxKey,
          skipped: 'backoff-active',
        });
      }
      if (claim.state === 'dead-letter' && preauthenticatedUser) {
        // Pessoa (não o cron) só chega aqui sem poder reabrir: o financeiro, sem ser Admin.
        return sendJson(res, 403, {
          ok: false,
          error: 'Só o Admin reabre um e-mail financeiro que esgotou as tentativas.',
        });
      }
      if (claim.state === 'dead-letter') {
        return sendJson(res, 409, {
          ok: false,
          error: 'Este e-mail atingiu o limite de tentativas e requer intervenção administrativa.',
        });
      }

      outboxRefForDelivery = claim.ref;
      outboxLeaseToken = claim.leaseToken;

      // Tipos de comunicação INTERNA saem por entrega avulsa (sem thread/CC da
      // conversa do solicitante). Passá-los pelo corpo do handleSend faria o aviso
      // herdar a thread e o CC do cliente — vazamento de triagem interna.
      if (claim.data.type === EMAIL_OUTBOX_TYPES.MANAGER_NEW_TICKET) {
        // TODOS os gestores num envio só. Ler `recipients[0]` casava com o
        // enfileiramento antigo (um documento por pessoa) e agora seria perda
        // silenciosa: o item traz a lista inteira.
        const destinatarios = resolveOutboxRecipients(claim.data.recipients);
        const recipient = destinatarios.join(', ');
        if (!recipient) {
          await markEmailOutboxSent(claim.ref, claim.leaseToken, { messageId: null, provider: 'skipped' });
          return sendJson(res, 200, {
            ok: true,
            ticketId: requestedTicketId,
            outboxKey: requestedOutboxKey,
            skipped: 'no-recipient',
          });
        }
        const managerEmail = buildManagerNotificationEmail(requestedTicket);
        toEmailForLog = recipient;
        const delivery = await deliverStandaloneEmail({
          toEmail: recipient,
          subject: managerEmail.subject,
          text: managerEmail.text,
          html: managerEmail.html,
          ticketId: requestedTicketId,
          trackingToken: requestedTicket.trackingToken,
        });
        await markEmailOutboxSent(claim.ref, claim.leaseToken, delivery);
        outboxDeliveryConfirmed = true;
        await logEmailEvent({
          type: 'outbound',
          status: 'success',
          provider: delivery.provider,
          ticketId: requestedTicketId,
          toEmail: recipient,
          subject: managerEmail.subject,
        });
        return sendJson(res, 200, {
          ok: true,
          ticketId: requestedTicketId,
          outboxKey: requestedOutboxKey,
          messageId: delivery.messageId,
        });
      }

      if (
        claim.data.type === EMAIL_OUTBOX_TYPES.NEW_TICKET_REQUESTER ||
        claim.data.type === EMAIL_OUTBOX_TYPES.NEW_TICKET_TRIAGE
      ) {
        // ⚠️ NOVA OS PELA FILA (F2.2b-2, 09/12/2026). O item só diz QUAL dos dois e-mails;
        // o resto sai do mesmo renderizador do envio público de criação (montado da OS,
        // nada do pedido), para o solicitante e a triagem receberem exatamente o que
        // recebiam — tests/integration/ouro-confirmacao-de-nova-os.mjs.
        const paraTriagem = claim.data.type === EMAIL_OUTBOX_TYPES.NEW_TICKET_TRIAGE;
        const destino = paraTriagem
          ? getInternalNotificationEmail()
          : firstEmail(String(requestedTicket.requesterEmail || ''));
        if (!destino) {
          // Sem caixa de triagem configurada (ou OS sem e-mail): não há a quem mandar.
          // Fecha o item: deixá-lo reivindicado o faria voltar até virar dead-letter.
          await markEmailOutboxSent(claim.ref, claim.leaseToken, { messageId: null, provider: 'skipped' });
          outboxDeliveryConfirmed = true;
          return sendJson(res, 200, {
            ok: true,
            ticketId: requestedTicketId,
            outboxKey: requestedOutboxKey,
            skipped: 'no-recipient',
          });
        }
        body = paraTriagem
          ? { ticketId: requestedTicketId, trigger: 'EMAIL-NOVA-OS', internalCopy: true, skipThread: true, outboxKey: requestedOutboxKey }
          : { ticketId: requestedTicketId, trigger: 'EMAIL-NOVA-OS', toEmail: destino, outboxKey: requestedOutboxKey };
        novaOsDaFila = true;
      } else if (claim.data.type === EMAIL_OUTBOX_TYPES.REQUESTER_REPLY) {
        // ⚠️ RESPOSTA AO SOLICITANTE PELA FILA (F2.2b-1, 09/12/2026). O item só aponta a
        // entrada (`historyEntries/<chave>`) e quem escreveu; o corpo INTEIRO é trocado pelo
        // montado aqui, da OS relida acima e da entrada gravada — nada do pedido passa
        // (destinatário, cópias, html, gatilho, token). Segue pelo caminho comum, para
        // herdar a conversa, o CC fixo, a nova tentativa e o carimbo de saída. O e-mail é o
        // de antes: tests/integration/ouro-resposta-ao-solicitante.mjs.
        const entradaSnap = await ticketHistoryEntryRef(requestedTicketSnap.ref, String(claim.data.chave || requestedOutboxKey)).get();
        const entrada = entradaSnap.exists ? entradaSnap.data() : null;
        // Só a resposta PÚBLICA da ação `escrever` vira e-mail. Item que aponte outra coisa
        // (nota interna, entrada apagada) é encerrado sem enviar e sem alarme.
        if (!entrada || !entradaDeRespostaPublica(entrada)) {
          await closeEmailOutboxObsolete(claim.ref, 'A resposta deste e-mail não existe mais na OS.', claim.leaseToken);
          outboxDeliveryConfirmed = true;
          return sendJson(res, 200, {
            ok: true,
            ticketId: requestedTicketId,
            outboxKey: requestedOutboxKey,
            skipped: 'sem-resposta',
          });
        }
        const territorio = await readTerritoryCatalog(db);
        const resposta = montarRespostaAoSolicitante(requestedTicket, entrada, claim.data, {
          baseUrl: process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || 'https://serv3.vercel.app',
          regions: territorio.regions,
          sites: territorio.sites,
        });
        if (!resposta) {
          // O e-mail do solicitante saiu da OS depois da resposta: não há a quem mandar.
          await markEmailOutboxSent(claim.ref, claim.leaseToken, { messageId: null, provider: 'skipped' });
          outboxDeliveryConfirmed = true;
          return sendJson(res, 200, {
            ok: true,
            ticketId: requestedTicketId,
            outboxKey: requestedOutboxKey,
            skipped: 'no-recipient',
          });
        }
        body = { ...resposta, outboxKey: requestedOutboxKey };
        respostaDaFila = {
          // String vazia se faltar: o filtro de papel recusa (falha fechada), em vez de pular.
          papel: String(claim.data.ator?.role || ''),
          gravadaEm: toDateOrNull(entrada.time),
        };
      } else if (claim.data.type === EMAIL_OUTBOX_TYPES.STATUS_REQUESTER) {
        // A OS foi relida acima. Se já saiu da etapa deste aviso (ou passou por ela de
        // novo), o item é de uma transição velha: encerra sem enviar (R3). É assim que
        // ir e voltar de etapa dentro dos 30 min manda só o estado final.
        if (!avisoAindaVale(requestedTicket, claim.data)) {
          await closeEmailOutboxObsolete(
            claim.ref,
            'A OS já está em outra etapa: este aviso descrevia uma transição anterior.',
            claim.leaseToken
          );
          outboxDeliveryConfirmed = true;
          return sendJson(res, 200, {
            ok: true,
            ticketId: requestedTicketId,
            outboxKey: requestedOutboxKey,
            skipped: 'etapa-mudou',
          });
        }
        const territorio = await readTerritoryCatalog(db);
        const aviso = montarAvisoAoSolicitante(requestedTicket, claim.data, {
          baseUrl: process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || 'https://serv3.vercel.app',
          regions: territorio.regions,
          sites: territorio.sites,
        });
        if (!aviso) {
          await markEmailOutboxSent(claim.ref, claim.leaseToken, { messageId: null, provider: 'skipped' });
          outboxDeliveryConfirmed = true;
          return sendJson(res, 200, {
            ok: true,
            ticketId: requestedTicketId,
            outboxKey: requestedOutboxKey,
            skipped: 'no-recipient',
          });
        }
        body = { ...aviso, outboxKey: requestedOutboxKey };
        atorDoAviso = claim.data.ator || null;
      } else {
        // Guarda para quem adicionar o PRÓXIMO tipo: sem ramo próprio acima, o item
        // cairia no renderizador financeiro (payload vazio + máquina de thread do
        // solicitante). Falha explícito em vez de enviar um e-mail errado.
        if (claim.data.type !== EMAIL_OUTBOX_TYPES.FINANCE_PAYMENT) {
          throw new Error(`Tipo de e-mail sem renderizador dedicado: ${claim.data.type}`);
        }
        body = {
          ...buildFinanceOutboxPayload(requestedTicket, claim.data),
          outboxKey: requestedOutboxKey,
        };
      }
    }

    const ticketId = required(body.ticketId, 'ticketId');
    ticketIdForLog = ticketId;

    const toEmailInput = body.toEmail ? String(body.toEmail).trim() : '';
    const subject = body.subject ? String(body.subject) : 'Atualização da OS';
    let text = body.text ? String(body.text) : '';
    let html = body.html ? String(body.html) : '';
    const templateId = body.templateId ? String(body.templateId) : null;
    const trigger = body.trigger ? String(body.trigger) : null;
    let templateData = body.templateData && typeof body.templateData === 'object' ? body.templateData : {};
    let variables = body.variables && typeof body.variables === 'object' ? body.variables : {};
    let trackingToken = body.trackingToken ? String(body.trackingToken) : null;
    const skipThread = body.skipThread === true;
    const internalCopy = body.internalCopy === true;
    const allowThreadRecipientFallback = body.allowThreadRecipientFallback !== false;
    const internalEmail = getInternalNotificationEmail();

    // ⚠️ GATILHO DA DIRETORIA: RECUSADO ANTES DE TUDO (04/12/2026, seguranca R1). Antes da
    // cópia interna (que responde 200 sem destinatário), da OS e do modelo — há modelos
    // `EMAIL-DIRETORIA-*` gravados em produção com destinatários. Quem pede é conferido
    // antes da recusa: o registro diz quem foi, e sem login é 401, não um registro anônimo.
    if (gatilhoAposentado(trigger)) {
      const quemPediu = automatedOutboxDelivery ? null : preauthenticatedUser || await requireAuthenticatedUser(req);
      // Quem não envia por esta rota (Usuario) recebe o mesmo 403 do ramo de baixo, SEM
      // registro: senão qualquer conta enchia a auditoria em loop (seguranca, revisão pós).
      if (quemPediu && !['Admin', 'Gestor'].includes(quemPediu.role)) {
        return sendJson(res, 403, { ok: false, error: 'Permissão insuficiente.' });
      }
      await writeAuditLog({
        // O autor vem do CADASTRO: o e-mail do token a conta de senha troca sozinha (F1).
        actor: quemPediu ? quemPediu.name || quemPediu.emailDoCadastro || 'painel' : 'sistema',
        action: 'email.send.rejected',
        entity: 'ticket',
        entityId: String(body.ticketId || '').slice(0, 80) || null,
        before: { motivo: 'gatilho-aposentado', trigger: String(trigger).slice(0, 80), papel: quemPediu?.role || null },
        after: null,
      }).catch(erro => console.error('[mail] falha ao registrar recusa', erro));
      return sendJson(res, 400, { ok: false, codigo: 'gatilho-aposentado', error: 'Este tipo de e-mail não existe mais.' });
    }

    if (internalCopy && !internalEmail) {
      return sendJson(res, 200, { ok: true, skipped: 'internal-copy-without-recipient' });
    }

    if (!templateId && !trigger && !text && !html) {
      throw new Error('Informe text, html, templateId ou trigger para envio.');
    }

    const ticketSnapForSend = await db.collection('tickets').doc(ticketId).get();
    const ticketDataForSend = ticketSnapForSend.exists
      ? { id: ticketSnapForSend.id, ...ticketSnapForSend.data() }
      : null;
    // O item da fila não passa pela janela de 10 min: quem o criou foi o servidor, e a
    // nova tentativa depois de uma falha do Gmail pode vir uma hora depois.
    const isPublicCreationEmail =
      trigger === 'EMAIL-NOVA-OS' &&
      (novaOsDaFila || (await canSendPublicCreationEmail(db, ticketId, firstEmail(toEmailInput) || '', internalCopy)));

    /*
     * ⚠️ UMA VEZ POR OS (contenção, seguranca 09/12/2026). O ramo público não tem login:
     * nos 10 minutos depois de criar a OS, qualquer um pedia esta confirmação quantas
     * vezes quisesse — 15 de 15 saíram na sonda, cada uma com as até 60 cópias que o
     * próprio anônimo gravou no formulário. A caixa corporativa virava relay de spam.
     * Agora o primeiro pedido de cada destino (solicitante, triagem) reivindica o envio
     * no banco (`create()` atômico); os seguintes não enviam. Se o envio falhar depois
     * da reivindicação, a confirmação não sai — como antes, a tela não tenta de novo.
     */
    if (isPublicCreationEmail && !novaOsDaFila) {
      // ⚠️ ABA ANTIGA (F2.2b-2). Depois do deploy, quem ficou com a página velha aberta
      // ainda pede a confirmação por aqui. A OS criada pelo POST novo já tem o item na
      // fila, que a entrega: este pedido não manda nada. O log mede quantos sobram antes
      // de o caminho ser fechado (F2.2b-3) — sem auditoria, que o anônimo encheria.
      const naFila = await db
        .collection('emailOutbox')
        .doc(`${ticketId}__${internalCopy ? NOVA_OS_OUTBOX_KEYS.triagem : NOVA_OS_OUTBOX_KEYS.solicitante}`)
        .get();
      if (naFila.exists) {
        console.info('[mail] envio legado de EMAIL-NOVA-OS: a OS já está na fila', { ticketId, internalCopy });
        return sendJson(res, 200, { ok: true, skipped: 'na-fila' });
      }
      console.info('[mail] envio legado de EMAIL-NOVA-OS', { ticketId, internalCopy });
      const chave = chaveDeEnvio(['nova-os', ticketId, internalCopy ? 'triagem' : 'solicitante']);
      if (!(await reivindicarEnvio(db, chave))) {
        return sendJson(res, 200, { ok: true, skipped: 'ja-enviado' });
      }
    }

    let quemEnvia = null;
    if (!isPublicCreationEmail) {
      const user = automatedOutboxDelivery
        ? null
        : preauthenticatedUser || await requireAuthenticatedUser(req);
      quemEnvia = user;
      // ⚠️ O USUARIO NÃO ENVIA POR AQUI (02/12/2026). Esta rota aceita destinatário e
      // html do chamador e sai assinada pela caixa corporativa; exigia só login +
      // território, então um Usuario mandava qualquer e-mail para qualquer endereço em
      // nome da OS da sede dele (seguranca). Nenhuma tela do Usuario envia — a criação
      // pelo formulário vai pelo caminho público acima.
      if (user && !['Admin', 'Gestor'].includes(user.role)) {
        return sendJson(res, 403, { ok: false, error: 'Permissão insuficiente.' });
      }
      // Perfis não-Admin só disparam e-mail de OS dentro do seu escopo
      // territorial — evita usar o remetente corporativo como relay para OS de
      // outra região (texto/destinatário controlados pelo chamador).
      if (user && user.role !== 'Admin' && ticketId) {
        if (!ticketDataForSend) {
          return sendJson(res, 404, { ok: false, error: 'OS não encontrada.' });
        }
        const territory = await readTerritoryCatalog(db);
        if (!canUserAccessTicket(user, ticketDataForSend, territory.regions, territory.sites)) {
          return sendJson(res, 403, { ok: false, error: 'Sem acesso a esta OS.' });
        }
      }

      /*
       * ⚠️ A ABA VELHA (transição da F2.2b-1, 09/12/2026). Até o deploy, a tela gravava a
       * resposta pela ação `escrever` e mandava o e-mail por aqui, no modo livre. Depois dele
       * a ação já enfileira o e-mail — e a aba aberta antes continua pedindo o envio livre.
       * Se a resposta pública mais recente da OS (até 10 min) já tem o seu item na fila, o
       * pedido não manda nada: o servidor manda (e a aba diz "enviada", o que é verdade).
       * Senão, envia como sempre e deixa a trilha `email.send.legado` (sem o texto): é ela
       * que mede quando o modo livre pode fechar (F2.2b-3, 7 dias sem nenhuma).
       *
       * ⚠️ A TRILHA VALE PARA TODO ENVIO LIVRE DE QUEM ESTÁ LOGADO, não só para este gatilho
       * (seguranca R1, 10/12). Nenhuma tela usa mais o modo livre: o que chega aqui é aba velha
       * ou abuso (um Gestor mandando `toEmail`/`html` livres com outro gatilho, ou sem
       * nenhum, passava sem registro e por fora do limite de respostas). Medir só um gatilho
       * diria "7 dias sem nenhum" com o relay em uso. O PULO continua só para a resposta.
       */
      if (user && !outboxRefForDelivery) {
        const gatilhoLivre = String(trigger || '').trim();
        if (gatilhoLivre === 'EMAIL-NOVA-MENSAGEM') {
          const chaveDaResposta = respostaRecenteDaTela(ticketDataForSend?.history);
          const naFila = chaveDaResposta
            ? (await db.collection('emailOutbox').doc(`${ticketId}__${chaveDaResposta}`).get()).exists
            : false;
          if (naFila) {
            return sendJson(res, 200, { ok: true, ticketId, skipped: 'pelo-servidor' });
          }
        }
        await writeAuditLog({
          actor: user.name || user.emailDoCadastro || 'painel',
          action: 'email.send.legado',
          entity: 'ticket',
          entityId: String(ticketId).slice(0, 80),
          before: null,
          after: {
            trigger: gatilhoLivre.slice(0, 60) || null,
            papel: user.role,
            uid: user.uid || null,
            anexos: Array.isArray(body.attachments) ? body.attachments.length : 0,
          },
        }).catch(erro => console.error('[mail] falha ao registrar envio legado', erro));
      }
    }

    /**
     * ⚠️ O E-MAIL DE ENCERRAMENTO É MONTADO AQUI (01/12/2026).
     *
     * Ele vai para a lista que quem encerra escolhe — às vezes não é o solicitante — e
     * leva o link próprio da avaliação, que abre só o formulário. Trocar só o botão não
     * bastava: o link de acompanhamento também saía no cabeçalho `X-OS-Tracking-Token`,
     * em `{{tracking.url}}` do modelo editável e no html que o cliente manda. Então,
     * para este gatilho, o conteúdo do cliente não vale e o token de acompanhamento sai.
     *
     * O link só nasce para Admin ou Gestor e com a OS Encerrada (relido aqui). Fora
     * disso o e-mail sai sem botão — nunca com o link de acompanhamento.
     */
    let linkDoEncerramento = null;
    // `.trim()` como o que escolhe o modelo: com espaço sobrando, o modelo seria o de
    // encerramento e a trava não valeria (seguranca, 01/12/2026).
    if (String(trigger || '').trim() === 'EMAIL-OS-ENCERRADA' && !isPublicCreationEmail && !internalCopy) {
      html = '';
      text = '';
      trackingToken = null;
      let link = null;
      // No aviso de etapa vale QUEM ENCERROU (gravado pelo servidor no item), não quem
      // entrega: o cron não tem papel, e quem só aperta "enviar" não encerrou nada.
      const quemDecide = atorDoAviso || quemEnvia;
      const podeGerar =
        quemDecide &&
        (quemDecide.role === 'Admin' || quemDecide.role === 'Gestor') &&
        ticketDataForSend?.status === 'Encerrada';
      if (podeGerar) {
        const token = await garantirTokenDeAvaliacao(db, ticketSnapForSend.ref, ticketDataForSend);
        link = token ? linkDeAvaliacao(token) : null;
        linkDoEncerramento = link;
      }
      variables = { ...variables, tracking: { url: link || '' } };
      templateData = {
        ...templateData,
        // Corpo vindo do cliente também não vale neste e-mail.
        bodyText: '',
        useBodyOnly: false,
        ctaUrl: link,
        ctaLabel: 'Avaliar o serviço',
        intro: link
          ? 'Sua solicitação foi concluída. Conte para a gente: o serviço resolveu?'
          : 'Sua solicitação foi concluída.',
      };
    }

    // Fluxo público (SEM autenticação): a caixa corporativa assina DKIM, então
    // aceitar html/assunto/CC/destinatário do cliente transformaria o endpoint em
    // relay de phishing (confirmado por auditoria). Aqui ignoramos TODO conteúdo do
    // cliente e renderizamos o e-mail de nova OS a partir dos dados do servidor,
    // enviando só para o solicitante da própria OS.
    let publicRecipientOverride = null;
    if (isPublicCreationEmail) {
      const t = ticketDataForSend || {};
      html = '';
      text = '';
      body.ccEmail = '';
      body.cc = '';
      // O token do cabeçalho `X-OS-Tracking-Token` é o da OS, não o que veio no pedido.
      trackingToken = t.trackingToken ? String(t.trackingToken) : null;
      const serviceName = String(t.macroServiceName || t.serviceCatalogName || t.service || '');
      const ctaUrl = t.trackingToken
        ? `${process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || 'https://serv3.vercel.app'}/?tracking=${encodeURIComponent(t.trackingToken)}`
        : null;
      // variables vêm do DOC DO SERVIDOR (mesma forma que o cliente montava), não
      // zeradas — senão o template default ("Olá {{requester.name}} … Sede:
      // {{ticket.sede}}") renderiza em branco e o assunto perde a sede.
      variables = {
        requester: { name: String(t.requester || 'Solicitante'), email: String(t.requesterEmail || '') },
        ticket: {
          id: ticketId,
          subject: String(t.subject || ''),
          status: String(t.status || 'Nova OS'),
          region: String(t.region || ''),
          sede: String(t.sede || ''),
          sector: String(t.sector || ''),
          location: String(t.location || ''),
          macroService: String(t.macroServiceName || ''),
          service: String(t.serviceCatalogName || ''),
        },
        tracking: { url: ctaUrl || '' },
      };
      // Confirmação ao solicitante × cópia de triagem à caixa interna: títulos/CTA
      // distintos, mas ambos 100% do servidor (nada do cliente).
      templateData = internalCopy
        ? {
            title: `${ticketId} na fila de triagem`,
            intro: 'Uma nova solicitação foi registrada por e-mail e já pode ser triada pela equipe.',
            ticketSubject: String(t.subject || ''),
            status: String(t.status || 'Nova OS'),
            region: String(t.region || ''),
            site: String(t.sede || ''),
            service: serviceName,
          }
        : {
            title: `${ticketId} registrada`,
            intro: 'Sua solicitação foi registrada. Você pode responder este e-mail para continuar a conversa no sistema.',
            ticketSubject: String(t.subject || ''),
            status: String(t.status || 'Nova OS'),
            region: String(t.region || ''),
            site: String(t.sede || ''),
            service: serviceName,
            ctaUrl,
            ctaLabel: 'Acompanhar OS',
          };
      publicRecipientOverride = internalCopy ? null : firstEmail(String(t.requesterEmail || ''));
    }

    // Anexos de saída resolvidos SÓ após o authz e restritos ao Storage da própria
    // OS — sem isto, qualquer chamador (até não autenticado) baixaria path/URL
    // arbitrários do bucket (SSRF/exfiltração de contratos de outra sede). No fluxo
    // público, as fotos da abertura acompanham o e-mail (feature intencional), mas
    // vindas do DOC DO SERVIDOR (paths da própria OS), não do payload do cliente.
    // M2 (F2.2a): papel de quem envia (o cron e o formulário público não têm) e a OS lida
    // acima, para exigir referência gravada.
    // ⚠️ NA RESPOSTA DA FILA, O PAPEL É O DE QUEM ESCREVEU (F2.2b-1), gravado no item pelo
    // servidor — não o de quem aperta "enviar", e nunca "nenhum" quando quem entrega é o
    // cron: sem isto, o despacho do cron pulava o filtro de papel.
    const contextoDosAnexos = {
      papel: respostaDaFila ? respostaDaFila.papel : quemEnvia?.role || null,
      ator: quemEnvia?.email || null,
      ticketRef: ticketSnapForSend.ref,
      ticketData: ticketDataForSend,
    };
    // ⚠️ A confirmação ao SOLICITANTE sai sem anexos (decisão do dono, 09/12/2026): o
    // endereço é digitado por um anônimo, e os arquivos também. A cópia de triagem,
    // que vai à caixa interna, continua levando as fotos da abertura.
    const outboundAttachments = isPublicCreationEmail && !internalCopy
      ? []
      : isPublicCreationEmail
      ? await resolveOutboundAttachments(
          (Array.isArray(ticketDataForSend?.attachments) ? ticketDataForSend.attachments : []).map(a => ({
            path: a?.path,
            name: a?.name,
            contentType: a?.contentType,
          })),
          ticketId,
          contextoDosAnexos
        )
      : await resolveOutboundAttachments(body.attachments, ticketId, contextoDosAnexos);

    const storedTemplate = await resolveEmailTemplate(db, trigger);
    const templateSubject = repairMojibake(
      storedTemplate?.subject ? renderTemplateString(storedTemplate.subject, variables) : subject
    );
    const triggerKey = String(trigger || '').trim();
    const templateBodyText = String(templateData.bodyText || '').trim();
    const forceBodyFromTemplateData =
      triggerKey === 'EMAIL-FINANCEIRO-PAGAMENTO' ||
      templateData.useBodyOnly === true;
    const isFinanceTrigger = triggerKey === 'EMAIL-FINANCEIRO-PAGAMENTO';
    const shouldUseRequesterThread = !internalCopy && !isFinanceTrigger;
    const shouldUseFinanceThread = !internalCopy && isFinanceTrigger;
    const shouldUseManagedThread = shouldUseRequesterThread || shouldUseFinanceThread;
    const requestedBodyOverride = forceBodyFromTemplateData ? templateBodyText : '';
    const resolvedBody = requestedBodyOverride || repairMojibake(
      storedTemplate?.body ? renderTemplateString(storedTemplate.body, variables) : text
    );
    const resolvedTicket = variables.ticket && typeof variables.ticket === 'object' ? variables.ticket : {};
    const resolvedGuarantee = variables.guarantee && typeof variables.guarantee === 'object' ? variables.guarantee : {};
    const resolvedSubject = ticketId
      ? buildConversationSubject(ticketId, repairMojibake(templateData.ticketSubject || resolvedTicket.subject), 'Atualização da OS', resolvedTicket.sede)
      : templateSubject;


    const threadDocId = shouldUseFinanceThread ? `${ticketId}__finance` : ticketId;
    const threadRef = db.collection('emailThreads').doc(threadDocId);
    const threadSnap = await threadRef.get();
    const thread = threadSnap.exists ? threadSnap.data() : null;
    const ticketSnapForCopies = await db.collection('tickets').doc(ticketId).get();
    const ticketForCopies = ticketSnapForCopies.exists ? ticketSnapForCopies.data() || {} : {};
    const requesterThreadSubject = shouldUseRequesterThread
      ? buildReplySubject(await resolveRequesterThreadSubject(threadRef, thread, ticketId))
      : '';
    const canonicalSubject =
      requesterThreadSubject ||
      (shouldUseFinanceThread && String(thread?.subject || '').trim() ? repairMojibake(String(thread.subject)) : '') ||
      resolvedSubject;

    const explicitRecipients = publicRecipientOverride !== null
      ? (publicRecipientOverride ? [publicRecipientOverride] : [])
      : parseEmailList(toEmailInput);
    const templateRecipients = parseEmailList(storedTemplate?.recipients || '');
    const threadRecipients = parseEmailList(thread?.toEmail || '');
    const recipients = internalCopy
      ? (internalEmail ? [internalEmail] : [])
      : explicitRecipients.length > 0
        ? explicitRecipients
        : templateRecipients.length > 0
          ? templateRecipients
          : allowThreadRecipientFallback
            ? threadRecipients
            : [];
    const toEmail = recipients.join(', ');
    const ticketCopyRecipients = Array.isArray(ticketForCopies.requesterCcEmails)
      ? ticketForCopies.requesterCcEmails
      : parseEmailList(ticketForCopies.requesterCcEmails || ticketForCopies.requesterCcEmail || '');
    const shouldUseConversationCopies =
      !internalCopy &&
      triggerKey !== 'EMAIL-FINANCEIRO-PAGAMENTO';
    const overrideConversationCopies = body.overrideConversationCopies === true;
    // ⚠️ A confirmação pública vai SÓ ao solicitante (contenção, seguranca 09/12/2026):
    // somar as cópias da OS mandava o e-mail aos até 60 endereços que o próprio anônimo
    // gravou no formulário. O CC fixo da caixa de recebimento (abaixo) continua.
    const baseCcRecipients = isPublicCreationEmail
      ? []
      : shouldUseConversationCopies
      ? filterCopyRecipients(
          overrideConversationCopies
            ? mergeEmailLists(body.ccEmail || body.cc || '')
            : mergeEmailLists(body.ccEmail || body.cc || '', thread?.ccEmail || '', ticketCopyRecipients),
          recipients
        )
      : filterCopyRecipients(body.ccEmail || body.cc || '', recipients);
    // CC fixo da caixa de recebimento: garante que a resposta do cliente (mesmo
    // "responder a todos") também chegue à caixa que o sistema vigia — cinto e
    // suspensório com o Reply-To. Só na conversa com o solicitante; adicionado
    // DEPOIS do filtro de mailbox do sistema (senão seria removido, por ser a
    // conta do inbound) e sem duplicar quem já está no To/CC.
    const alwaysCcEmail = firstEmail(process.env.TICKET_ALWAYS_CC_EMAIL || '');
    const ccRecipients =
      alwaysCcEmail &&
      shouldUseConversationCopies &&
      !recipients.some(recipient => firstEmail(recipient) === alwaysCcEmail) &&
      !baseCcRecipients.some(copy => firstEmail(copy) === alwaysCcEmail)
        ? [...baseCcRecipients, alwaysCcEmail]
        : baseCcRecipients;
    const ccEmail = ccRecipients.join(', ');
    toEmailForLog = toEmail;
    if (!toEmail || recipients.length === 0) {
      throw new Error('Campo obrigatório: toEmail (ou thread existente com destinatário).');
    }

    // ⚠️ A RAIZ DA CONVERSA É UMA MENSAGEM QUE EXISTE — não um id inventado.
    //
    // Aqui havia um `|| buildThreadRootMessageId(threadDocId)`, que fabricava
    // `<os-thread-os-0100@serv3>` quando a thread ainda não tinha raiz. Esse id
    // NUNCA saía como `Message-Id` de nada (quem gera o Message-Id real é o
    // `gmailSend`), mas era gravado como `rootMessageId` e depois virava o
    // `In-Reply-To` de TODA resposta seguinte — uma referência para uma mensagem
    // inexistente, que nenhum cliente de e-mail consegue casar. Só acontecia na OS
    // aberta pela WEB: a aberta por e-mail já nasce com a raiz real do solicitante
    // (ver a gravação do inbound, com `rootMessageId: messageId`).
    //
    // Sem raiz gravada, a raiz é ESTA mensagem — e ela só é conhecida depois do
    // envio, por isso `effectiveRootMessageId` (lá embaixo) é quem decide.
    const storedRootMessageId = normalizeMessageIdToken(thread?.rootMessageId);
    const hasRequesterThreadContext = Boolean(storedRootMessageId || thread?.lastMessageId);
    const reuseThread = shouldUseManagedThread && Boolean(thread?.lastMessageId);
    const priorMessageId =
      shouldUseManagedThread && hasRequesterThreadContext
        ? storedRootMessageId || thread?.lastMessageId || null
        : null;
    const references = shouldUseManagedThread && Array.isArray(thread?.references) ? thread.references : [];
    const nextReferences = shouldUseManagedThread && hasRequesterThreadContext
      ? limitarReferencias([...references, storedRootMessageId, priorMessageId])
      : [];

    const _headers = {
      'X-OS-Ticket-ID': ticketId,
      ...(trackingToken ? { 'X-OS-Tracking-Token': trackingToken } : {}),
      ...(priorMessageId ? { 'In-Reply-To': priorMessageId } : {}),
      ...(nextReferences.length > 0 ? { References: nextReferences.join(' ') } : {}),
    };

    const provider = providerForLog;
    const personalizedBody = resolvedBody;
    // `useBodyOnly` continua mandando de onde vem o TEXTO (acima, em
    // forceBodyFromTemplateData). O que saiu daqui foi o segundo efeito, que
    // ninguém tinha pedido: o HTML da nova mensagem escapava do template e ia sem
    // moldura, sem fonte e sem o botão "Ver mensagem" que o chamador manda.
    const fallbackTemplate = buildTicketEmailTemplate({
      trigger: trigger || templateId || resolvedSubject,
      title: repairMojibake(templateData.title || '') || `Atualização de ${ticketId}`,
      intro:
        repairMojibake(templateData.intro || '') ||
        'Sua solicitação recebeu uma nova atualização. Você pode responder este e-mail para continuar a conversa no sistema.',
      ticketId,
      subject: repairMojibake(templateData.ticketSubject || resolvedSubject),
      status: repairMojibake(templateData.status || 'Atualizada'),
      region: repairMojibake(templateData.region || resolvedTicket.region || '') || null,
      site: repairMojibake(templateData.site || resolvedTicket.sede || '') || null,
      sector: repairMojibake(templateData.sector || resolvedTicket.sector || '') || null,
      service: repairMojibake(templateData.service || resolvedTicket.service || resolvedTicket.macroService || '') || null,
      guaranteeSummary: repairMojibake(templateData.guaranteeSummary || resolvedGuarantee.summary || '') || null,
      ctaUrl: templateData.ctaUrl || null,
      ctaLabel: repairMojibake(templateData.ctaLabel || 'Acompanhar OS'),
      bodyText: repairMojibake(personalizedBody || templateData.bodyText || ''),
      metricRows: Array.isArray(templateData.metricRows) ? templateData.metricRows : [],
      detailCards: Array.isArray(templateData.detailCards) ? templateData.detailCards : [],
    });

    const textoBase = repairMojibake(personalizedBody || text || fallbackTemplate.text);
    // O modelo de encerramento (editável) não tem `{{tracking.url}}`: sem isto, quem lê só
    // o texto puro não recebia o link da avaliação — só o botão do HTML levava.
    const finalText =
      linkDoEncerramento && !textoBase.includes(linkDoEncerramento)
        ? `${textoBase}\n\nAvalie o serviço: ${linkDoEncerramento}`
        : textoBase;
    const finalHtml = html || fallbackTemplate.html;

    let sendResult;
    let effectiveInReplyTo = priorMessageId || null;
    let effectiveReferences = nextReferences;
    let recoveredThread = false;

    {
      try {
        const gmailSendResult = await sendWithGmailThreadFallback({
          toEmail,
          ccEmail,
          subject: canonicalSubject,
          text: finalText,
          html: finalHtml,
          inReplyTo: priorMessageId || undefined,
          references: nextReferences,
          ticketId,
          trackingToken: trackingToken || undefined,
          threadId: reuseThread ? thread?.gmailThreadId || undefined : undefined,
          attachments: outboundAttachments,
        });
        sendResult = gmailSendResult.result;
        effectiveInReplyTo = gmailSendResult.inReplyTo;
        effectiveReferences = gmailSendResult.references;
        recoveredThread = gmailSendResult.recoveredThread;
      } catch (error) {
        const shouldBatchRetryFallback =
          !internalCopy &&
          triggerKey === 'EMAIL-NOVA-MENSAGEM' &&
          ccRecipients.length > 0 &&
          recipients.length === 1 &&
          isGenericPolicyBlock(error);

        if (!shouldBatchRetryFallback) throw error;

        // Retry em lote, mantendo todos os destinatários, mas sem contexto de thread.
        // Alguns filtros bloqueiam respostas em corrente com muitos participantes.
        const retrySend = await sendWithGmailThreadFallback({
          toEmail,
          ccEmail,
          subject: canonicalSubject,
          text: finalText,
          html: finalHtml,
          inReplyTo: undefined,
          references: [],
          ticketId,
          trackingToken: trackingToken || undefined,
          threadId: undefined,
          attachments: outboundAttachments,
        });
        sendResult = retrySend.result;
        effectiveInReplyTo = retrySend.inReplyTo;
        effectiveReferences = retrySend.references;
        recoveredThread = retrySend.recoveredThread;
      }
    }

    const now = new Date();
    const messageId = sendResult.messageId || sendResult.id || `<os-${ticketId}-${now.getTime()}@serv3>`;
    if (outboxRefForDelivery && outboxLeaseToken) {
      await markEmailOutboxSent(outboxRefForDelivery, outboxLeaseToken, {
        messageId,
        provider,
      });
      outboxDeliveryConfirmed = true;
    }
    const effectiveRootMessageId = storedRootMessageId || messageId;
    // ⚠️ A CORRENTE GRAVADA NÃO PODE ENCOLHER.
    //
    // `effectiveReferences` é o que FOI no cabeçalho desta mensagem — e nos dois
    // caminhos de recuperação (`sendWithGmailThreadFallback` no 404 e o retry do
    // bloqueio genérico) ele volta VAZIO, porque o reenvio sai de propósito sem
    // contexto de thread. Gravar só ele apagava do doc os Message-Id de todas as
    // mensagens anteriores: a próxima resposta então referenciava apenas a que
    // acabou de sair, e a conversa se partia em duas para sempre — em silêncio,
    // com a rota devolvendo `ok: true`.
    //
    // Guardando também o que a thread já tinha (`references`), a mensagem seguinte
    // volta a citar a corrente inteira e recostura o que a recuperação separou.
    const mergedReferences = limitarReferencias([
      effectiveRootMessageId,
      ...references,
      ...effectiveReferences,
      messageId,
    ]);
    const persistedHeaders = {
      'X-OS-Ticket-ID': ticketId,
      ...(trackingToken ? { 'X-OS-Tracking-Token': trackingToken } : {}),
      ...(effectiveInReplyTo ? { 'In-Reply-To': effectiveInReplyTo } : {}),
      ...(effectiveReferences.length > 0 ? { References: effectiveReferences.join(' ') } : {}),
    };

    if (!skipThread && shouldUseManagedThread) {
      await threadRef.set(
        {
          ticketId,
          threadScope: shouldUseFinanceThread ? 'finance' : 'requester',
          subject: canonicalSubject,
          toEmail,
          ...(ccEmail ? { ccEmail } : {}),
          rootMessageId: effectiveRootMessageId,
          lastMessageId: messageId,
          // `recoveredThread` significa que o Gmail respondeu "entidade não
          // encontrada" para o `gmailThreadId` guardado. Mantê-lo faria o MESMO 404
          // se repetir em todo envio seguinte, e cada um sairia solto. O id novo,
          // do reenvio que deu certo, é o que existe.
          gmailThreadId:
            (reuseThread && !recoveredThread ? thread?.gmailThreadId : null) || sendResult.threadId || null,
          references: mergedReferences,
          lastDirection: 'outbound',
          lastOutboundAt: now,
          updatedAt: now,
          ...(recipients.length + ccRecipients.length > 0
            ? { participants: FieldValue.arrayUnion(...recipients, ...ccRecipients) }
            : {}),
        },
        { merge: true }
      );

      await threadRef.collection('messages').add({
        direction: 'outbound',
        toEmail,
        ccEmail: ccEmail || null,
        subject: canonicalSubject,
        text: finalText || null,
        html: finalHtml || null,
        templateId: templateId || null,
        trigger: trigger || null,
        messageId,
        rootMessageId: effectiveRootMessageId,
        inReplyTo: effectiveInReplyTo,
        references: mergedReferences,
        headers: persistedHeaders,
        attachments: outboundAttachments.map(item => ({
          name: item.filename,
          contentType: item.mimeType,
          size: item.size,
        })),
        createdAt: now,
      });
    }

    await logEmailEvent({
      type: 'outbound',
      status: 'success',
      provider,
      ticketId,
      toEmail,
      ccEmail: ccEmail || null,
      subject: canonicalSubject,
      messageId,
    });

    // Respondemos: o carimbo de saída fecha a atenção "revisar mensagem" que a
    // mensagem de entrada tinha aberto. É o par que faz a fila esvaziar sozinha em
    // vez de exigir que alguém clique "feito".
    //
    // ⚠️ MENOS A CONFIRMAÇÃO DE NOVA OS QUE CHEGA ATRASADA (auditor, F2.2b-2). Pela fila,
    // ela pode sair uma hora depois de uma falha do Gmail — e se o solicitante escreveu
    // nesse meio-tempo (a última entrada deixou de ser a do formulário, `form-…`), o
    // carimbo fecharia a mensagem dele sem ninguém ler. A confirmação é automática:
    // não é a equipe respondendo. Na hora da criação nada muda (é o que o ouro prova).
    const confirmacaoDepoisDeMensagemNova =
      novaOsDaFila && !String(ticketDataForSend?.lastInboundMessageId || '').startsWith('form-');
    //
    // ⚠️ E A RESPOSTA DA FILA CARIMBA QUANDO FOI ESCRITA, não quando saiu (F2.2b-1). Ela pode
    // sair uma hora depois (Gmail fora, aba fechada e o worker entregando): se o solicitante
    // escreveu nesse meio-tempo, carimbar "agora" fecharia a revisão da mensagem dele sem
    // ninguém ler. A equipe respondeu quando escreveu. E o carimbo nunca anda para trás.
    let carimboDeSaida = now;
    if (respostaDaFila?.gravadaEm) {
      const anterior = toDateOrNull(ticketDataForSend?.lastOutboundAt);
      carimboDeSaida = anterior && anterior > respostaDaFila.gravadaEm ? anterior : respostaDaFila.gravadaEm;
    }
    if (ticketId && !confirmacaoDepoisDeMensagemNova) {
      await db.collection('tickets').doc(ticketId).set({ lastOutboundAt: carimboDeSaida }, { merge: true });
      await recomputeOperationalAttention(db, ticketId);
    }

    return sendJson(res, 200, {
      ok: true,
      ticketId,
      toEmail,
      ccEmail: ccEmail || null,
      messageId,
      inReplyTo: effectiveInReplyTo,
      references: mergedReferences,
      recoveredThread,
    });
  } catch (error) {
    if (outboxRefForDelivery && outboxLeaseToken && !outboxDeliveryConfirmed) {
      await markEmailOutboxFailed(outboxRefForDelivery, outboxLeaseToken, error).catch(markError => {
        console.error('[mail] falha ao registrar erro da outbox', markError);
      });
    }
    // ⚠️ RECUSA DE LOGIN OU DE PAPEL SAI COM O STATUS DELA (04/12/2026). Este catch
    // transformava tudo em 400 e gravava um evento de "falha de envio" na OS: com a guarda
    // de papel em `resolveAuthenticatedUser`, o Diretor (papel aposentado) recebia 400 em
    // vez do 403 "Papel sem acesso." que a tela lê, e deixava rastro de envio que não houve.
    if (error instanceof HttpError && (error.statusCode === 401 || error.statusCode === 403)) {
      return sendError(res, error);
    }
    await logEmailEvent({
      type: 'outbound',
      status: 'error',
      provider: providerForLog,
      ticketId: ticketIdForLog,
      toEmail: toEmailForLog,
      error: error.message || 'Falha ao enviar e-mail.',
    });
    return sendJson(res, 400, { ok: false, error: error.message || 'Falha ao enviar e-mail.' });
  }
}

/**
 * FILA DE MENSAGENS NÃO ASSOCIADAS — entrar e sumir deixou de ser opção.
 *
 * Vinte e três e-mails entraram e viraram nada: todos `Re:` de conversas reais
 * (goteiras, telas de portão), a mesma thread voltando semana após semana enquanto
 * as pessoas achavam que tinham avisado. O sistema pode classificar errado; não pode
 * silenciar entrada.
 *
 * GET  -> o que esta pendente
 * POST -> resolve: `vincular` (anexa a uma OS existente) ou `descartar`
 *
 * Criar OS a partir daqui NÃO passa por esta rota: reusa o POST de tickets, que já
 * sabe montar OS com sede, histórico e e-mail de confirmação. Duplicar isso aqui
 * criaria um segundo jeito de nascer OS — e o primeiro já é complicado o bastante.
 */
/**
 * Anexa UMA mensagem da fila a uma OS: histórico, anexos, carimbo de entrada,
 * resolução e log de e-mail.
 *
 * Virou função porque agora roda mais de uma vez por clique — para a mensagem
 * escolhida e para as irmãs da mesma conversa. NÃO recalcula a atenção: quem chama
 * faz isso uma vez no fim, senão a mesma OS seria recalculada a cada irmã.
 */
async function anexarMensagemDaFila(db, { dropRef, dropId, item, ticketRef, ticketId, user, porThread = false }) {
  const quem = displayNameFromEmail(item.fromEmail) || item.fromEmail || 'Remetente desconhecido';
  const corpo = String(item.text || '').trim() || 'Mensagem recebida por e-mail.';
  // O aviso só vale para mensagem que entrou ANTES de a fila guardar anexos.
  const guardou = Array.isArray(item.attachments) && item.attachments.length > 0;
  const aviso = !guardou && Number(item.attachmentCount || 0) > 0
    ? `\n\n(Esta mensagem tinha ${item.attachmentCount} anexo(s) que não foram preservados — abra o e-mail original.)`
    : '';

  const anexosDaFila = await copiarAnexosDaFila(dropId, ticketId, item.attachments);
  await appendTicketHistory(db, ticketRef, [{
    id: `dropped-${dropId}`,
    type: 'customer',
    sender: quem,
    time: toDateOrNull(item.receivedAt) || toDateOrNull(item.createdAt) || new Date(),
    text: `${corpo}${aviso}`,
    visibility: 'internal',
    ...(anexosDaFila.length > 0 ? { attachments: anexosDaFila } : {}),
  }, {
    id: `dropped-sys-${dropId}`,
    type: 'system',
    sender: 'Sistema',
    time: new Date(),
    // O texto diz se foi escolha ou varredura: quem ler o histórico daqui a seis
    // meses precisa saber que ninguém olhou esta mensagem uma a uma.
    text: porThread
      ? `Mensagem anexada automaticamente por ser da MESMA conversa de e-mail que a escolhida por ${user?.name || user?.email || 'painel'}. Assunto original: "${String(item.subject || '').slice(0, 120)}".`
      : `Mensagem que havia entrado sem vínculo foi anexada a esta OS por ${user?.name || user?.email || 'painel'}. Assunto original: "${String(item.subject || '').slice(0, 120)}".`,
    visibility: 'internal',
  }]);

  // O carimbo só ANDA PARA A FRENTE. Vincular hoje um e-mail de junho não pode
  // apagar uma conversa de ontem — a atenção voltaria a apontar para a mensagem
  // errada e a OS pareceria sem resposta quando já foi respondida.
  const chegada = toDateOrNull(item.receivedAt) || toDateOrNull(item.createdAt) || new Date();
  const atual = await ticketRef.get();
  const inboundAtual = toDateOrNull(atual.data()?.lastInboundAt);
  if (!inboundAtual || chegada.getTime() > inboundAtual.getTime()) {
    await ticketRef.set({
      lastInboundAt: chegada,
      lastInboundMessageId: `dropped-${dropId}`,
    }, { merge: true });
  }

  await dropRef.set({
    status: 'resolvido',
    resolution: porThread ? 'vinculada-pela-thread' : 'vinculada',
    resolvedTicketId: ticketId,
    resolvedBy: user?.email || null,
    resolvedAt: new Date(),
  }, { merge: true });

  await logEmailEvent({
    type: 'inbound',
    status: 'success',
    provider: 'gmail',
    ticketId,
    fromEmail: item.fromEmail || null,
    subject: item.subject || '',
    messageId: item.messageId || null,
  });
}

/**
 * AS IRMÃS DA MESMA CONVERSA VÃO JUNTO.
 *
 * Uma thread é UM assunto. Resolver uma mensagem e deixar as outras na fila fazia a
 * pessoa apertar "Criar OS" três vezes na mesma conversa e nascerem três OS para o
 * mesmo problema — a fila mostrava três cartões com o mesmo "Re:" e nada dizia que
 * eram a mesma coisa.
 *
 * ⚠️ THREAD VAZIA NÃO VARRE NADA. Sem o `threadId`, `null` casaria com `null` e uma
 * mensagem sem conversa arrastaria todas as outras sem conversa — o inverso exato
 * do que se quer.
 *
 * ⚠️ E O TETO EXISTE. Conversa de sede com trinta respostas viraria trinta escritas
 * num clique; acima do teto o resto fica na fila para o clique seguinte, em vez de
 * o pedido estourar no meio.
 */
const MAX_IRMAS_POR_VEZ = 20;

async function varrerIrmasDaThread(db, col, { item, exceto, ticketId, user }) {
  const thread = String(item?.threadId || '').trim();
  if (!thread) return 0;

  const snap = await col.where('threadId', '==', thread).limit(MAX_IRMAS_POR_VEZ + 10).get();
  const candidatas = snap.docs.filter(doc => doc.id !== exceto && (doc.data() || {}).status !== 'resolvido');
  // ⚠️ A IRMÃ DE OUTRO TERRITÓRIO FICA NA FILA (F3.6, seguranca, 14/12/2026). Sem isto,
  // vincular uma mensagem visível arrastava junto a irmã que quem vinculou NÃO enxerga
  // (a `os-apagada` de outra região, a que cita OS de outra unidade) para dentro da OS
  // dele. Mesmo predicado do GET; o Admin passa.
  const visivel = await visivelNaFila(db, user, candidatas.map(doc => ({ id: doc.id, ...doc.data() })));
  const pendentes = candidatas
    .filter(doc => visivel({ id: doc.id, ...doc.data() }))
    .slice(0, MAX_IRMAS_POR_VEZ);

  const ticketRef = db.collection('tickets').doc(ticketId);
  for (const doc of pendentes) {
    await anexarMensagemDaFila(db, {
      dropRef: doc.ref,
      dropId: doc.id,
      item: doc.data() || {},
      ticketRef,
      ticketId,
      user,
      porThread: true,
    });
  }
  return pendentes.length;
}

/**
 * A CONVERSA PASSA A SER DA OS — a decisão de quem triou vale para as PRÓXIMAS.
 *
 * ⚠️ SEM ISTO, A MESMA THREAD CAI NA FILA PARA SEMPRE. Medido em produção em
 * 09/09/2026: a thread `19f901f8f9dfa3b9` pertencia à OS-0263, apagada em 12/08. A
 * lápide continuou dona dela. Três mensagens da MESMA conversa caíram na fila —
 * 12/08, 07/09 e 09/09 —, a segunda virou a OS-0417 e a terceira ainda assim foi
 * descartada como "OS apagada", porque anexar a mensagem nunca transferiu a posse
 * da conversa. Alguém teve que anexar à mão de novo. Das 65 mensagens soltas da
 * base, 30 têm esse motivo.
 *
 * A regra da lápide continua inteira: ela só é consultada quando NENHUMA OS viva
 * responde pela thread, que é o caso das 105 OS da universidade que ela nasceu para
 * proteger. O que muda é que uma conversa já roteada por uma pessoa deixa de ser
 * órfã.
 *
 * ⚠️ DOCUMENTO PRÓPRIO, não `emailThreads/{ticketId}`. Uma OS pode participar de
 * DUAS conversas — a humana original e a que o Serv3 abriu ao responder (a OS-0417
 * tem as duas). Escrever no documento da OS sobrescreveria o `gmailThreadId` da
 * outra, e as respostas da conversa sobrescrita passariam a se perder. O leitor
 * (`resolveTicketIdByGmailThread`) já procura por campo, não por id, e o caminho de
 * entrada já sabe escolher entre vários documentos da mesma OS.
 *
 * Id determinístico: reanexar a mesma conversa reescreve o mesmo documento em vez
 * de acumular vínculos concorrentes. A última decisão humana é a que vale.
 */
async function registrarThreadDaFila(db, { threadId, messageId, ticketId, fromEmail }) {
  const thread = String(threadId || '').trim();
  if (!thread || !ticketId) return false;
  // Quem triou aprovou também o REMETENTE: sem isto, a próxima resposta dele, com o
  // número da OS no assunto, cairia de novo na fila (`remetenteDaOs.js`).
  const remetente = firstEmail(fromEmail);
  await db
    .collection('emailThreads')
    .doc(`thread-${thread}`)
    .set(
      {
        ticketId,
        gmailThreadId: thread,
        // O id da mensagem entra em `references` porque o primeiro resolvedor
        // procura por ele: resposta que cite só esta mensagem casa sem depender de
        // o Gmail mandar o mesmo threadId.
        ...(messageId ? { references: FieldValue.arrayUnion(String(messageId)) } : {}),
        ...(remetente ? { participants: FieldValue.arrayUnion(remetente) } : {}),
        origem: 'fila-de-mensagens-soltas',
        updatedAt: new Date(),
      },
      { merge: true }
    );
  return true;
}

/**
 * AS SEDES QUE ESTA PESSOA PODE USAR — quem manda é o servidor.
 *
 * ⚠️ A LISTA DE SEDES DA FILA VINHA DO CATÁLOGO INTEIRO. Medido em 09/09/2026: um
 * Gestor via as 23 sedes do catálogo no seletor da fila de mensagens soltas, e a
 * Thais tem acesso a 6. Não era só ruído visual: criar a OS numa sede fora do
 * território fazia a OS nascer e sumir da vista de quem a criou no mesmo instante.
 *
 * ⚠️ A FILA CONTINUA SEM ESCOPO, e isso é de propósito — mensagem que ainda não
 * virou OS não tem território, e quem tria precisa ver o que chegou. O que ganha
 * escopo é o DESTINO: para onde a mensagem pode ir.
 *
 * Calculado aqui e não no cliente porque território se resolve por região OU por
 * sede, e `buildAllowedScope` é quem sabe a regra. Recalculá-la no navegador seria
 * uma segunda implementação — e as duas divergem no dia em que só uma mudar.
 */
async function sedesPermitidasPara(db, user) {
  const territory = await readTerritoryCatalog(db);
  if (user?.role === 'Admin') {
    return territory.sites.map(site => site.code || site.name).filter(Boolean);
  }
  const scope = buildAllowedScope(user, territory.regions, territory.sites);
  return territory.sites
    .filter(site => scope.allowedSiteIds.includes(site.id))
    .map(site => site.code || site.name)
    .filter(Boolean);
}

/**
 * A TRIAGEM (F3.6, 14/12/2026): o que cada pessoa enxerga da fila e o que pode abrir dela.
 *
 * ⚠️ UMA REGRA SÓ. Lista, contador do menu, OS candidatas e anexo passam TODOS por
 * `pendentesVisiveis`. Contar com `count()`, ou buscar o item por fora, daria no menu um
 * número diferente do da lista — e um anexo que abre para quem não vê a mensagem.
 *
 * ⚠️ D2 — A PENDENTE ANTIGA SUMIA. A lista lia as 60 mais novas e só DEPOIS tirava as
 * resolvidas: uma pendente com 60 mensagens resolvidas por cima deixava de aparecer para
 * todo mundo, sem erro nenhum. Agora a consulta pede só as pendentes (igualdade simples,
 * sem índice composto) e a ordem é feita aqui. O teto existe para a fila não virar uma
 * leitura sem fim; quando ele corta, a tela é avisada (`truncado`) em vez de mentir.
 */
const TETO_DA_FILA = 300;
const ID_DA_FILA = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_CANDIDATAS = 5;
// Inexistente, resolvido e fora do território respondem IGUAL: diferenciar contaria a
// quem não enxerga a mensagem que ela existe.
const NAO_ENCONTRADO_NA_FILA = 'Não encontrado na fila.';
const PARAMETROS_INVALIDOS = 'Parâmetros inválidos.';

function ehDeOsApagada(item) {
  return item?.reason === 'os-apagada' || Boolean(item?.deletedTicketId);
}

/**
 * O filtro de território da fila, como predicado. Admin vê tudo.
 *
 * ⚠️ MENSAGEM QUE CITA UMA OS TEM TERRITÓRIO (14/10/2026). "Sem OS, sem território"
 * deixou de valer quando quem cita uma OS sem ser dela passou a cair aqui
 * (`remetente-desconhecido`): só vê quem consegue abrir a OS citada, e OS citada que
 * não existe some para o Gestor (fail-closed).
 *
 * ⚠️ MENSAGEM DE OS APAGADA TAMBÉM (14/12/2026). Ela herda o território gravado na
 * lápide; sem território (lápide anterior a esta data), só o Admin vê.
 *
 * O resto — mensagem que ainda não virou OS — não tem território, e quem tria precisa
 * ver o que chegou.
 */
async function visivelNaFila(db, user, itens) {
  if (user.role === 'Admin') return () => true;
  const territory = await readTerritoryCatalog(db);
  const citadas = [...new Set(itens.map(item => item.citedTicketId).filter(Boolean).map(String))];
  const acessiveis = new Set();
  if (citadas.length > 0) {
    const docs = await db.getAll(...citadas.map(id => db.collection('tickets').doc(id)));
    for (const doc of docs) {
      if (doc.exists && canUserAccessTicket(user, { id: doc.id, ...doc.data() }, territory.regions, territory.sites)) {
        acessiveis.add(doc.id);
      }
    }
  }
  return item => {
    if (item.citedTicketId) return acessiveis.has(String(item.citedTicketId));
    if (ehDeOsApagada(item)) {
      if (!item.regionId && !item.siteId && !item.sede) return false;
      const territorioDaApagada = {
        id: String(item.deletedTicketId || ''),
        regionId: item.regionId || null,
        siteId: item.siteId || null,
        sede: item.sede || null,
      };
      return canUserAccessTicket(user, territorioDaApagada, territory.regions, territory.sites);
    }
    return true;
  };
}

/** As pendentes que ESTA pessoa vê, das mais novas para as mais antigas, e se o teto cortou. */
async function pendentesVisiveis(db, user) {
  const snap = await db
    .collection('inboundDropped')
    .where('status', '==', 'pendente')
    .limit(TETO_DA_FILA + 1)
    .get();
  const instante = item => toDateOrNull(item.createdAt)?.getTime() || 0;
  const pendentes = snap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .sort((a, b) => instante(b) - instante(a))
    .slice(0, TETO_DA_FILA);
  const visivel = await visivelNaFila(db, user, pendentes);
  return { items: pendentes.filter(visivel), truncado: snap.docs.length > TETO_DA_FILA };
}

/** Id vindo da URL ou do corpo: só a forma que a fila grava. O resto é 400 sem detalhe. */
function idDaFila(valor) {
  if (typeof valor !== 'string' || !ID_DA_FILA.test(valor)) throw new HttpError(400, PARAMETROS_INVALIDOS);
  return valor;
}

/**
 * O caminho GRAVADO do anexo, conferido: tem que morar na pasta desta mensagem.
 * Item adulterado no banco (`attachments/tickets/...`, `..`) não serve arquivo nenhum.
 */
function caminhoDoAnexoDaFila(anexo, dropId) {
  const path = typeof anexo?.path === 'string' ? anexo.path : '';
  const prefixo = `attachments/dropped/${dropId}/`;
  if (!path.startsWith(prefixo) || path.includes('\\')) return null;
  // Confere o SEGMENTO, não o texto: "Orçamento final..pdf" é nome legítimo, e recusar
  // `..` em qualquer lugar fazia o anexo sumir da tela. O prefixo fixo e a ausência de
  // `/` depois dele já impedem atravessar pastas.
  const nome = path.slice(prefixo.length);
  return nome && nome !== '.' && nome !== '..' && !nome.includes('/') ? path : null;
}

/** Só METADADOS: nada de `path` nem `url`. O arquivo se abre pela rota `anexo=`. */
function anexosDaFilaParaTela(item) {
  const lista = Array.isArray(item.attachments) ? item.attachments : [];
  return lista
    .filter(anexo => typeof anexo?.id === 'string' && ID_DA_FILA.test(anexo.id) && caminhoDoAnexoDaFila(anexo, item.id)
      && isAllowedAttachmentMime(anexo.contentType))
    .map(anexo => ({
      id: anexo.id,
      name: String(anexo.name || 'anexo'),
      contentType: anexo.contentType || null,
      size: Number(anexo.size || 0),
      ...(anexo.inline === true ? { inline: true } : {}),
    }));
}

function palavrasDoAssunto(texto) {
  return new Set(
    normalizeKey(stripReplyForwardPrefixes(String(texto || '')))
      .split(/[^a-z0-9]+/)
      .filter(palavra => palavra.length >= 4)
  );
}

/**
 * AS OS PARA ONDE A MENSAGEM PODE IR: mesma conversa, OS citada, mesmo remetente,
 * assunto parecido — e, com `q`, busca por número ou trecho do assunto.
 *
 * ⚠️ O ESCOPO VEM ANTES DO CORTE. A base é `readAccessibleTickets` (a regra que abre
 * uma OS); cortar em 5 antes de filtrar devolveria menos do que a pessoa pode ver e,
 * pior, o tamanho da resposta contaria quantas OS de fora casaram. OS fora do escopo
 * não aparecem e a resposta para "não existe" e "não é seu" é a mesma: `[]`.
 *
 * Projeção FECHADA: só id, assunto, sede e etapa.
 */
async function candidatasDaFila(db, user, item, qBruto) {
  const tickets = await readAccessibleTickets(db, user);
  const thread = String(item.threadId || '').trim();
  const daConversa = new Set();
  if (thread) {
    const snap = await db.collection('emailThreads').where('gmailThreadId', '==', thread).limit(20).get();
    for (const doc of snap.docs) {
      const ticketId = String(doc.data()?.ticketId || '').trim();
      if (ticketId) daConversa.add(ticketId);
    }
  }
  const citada = String(item.citedTicketId || parseTicketId(item.subject) || '').trim().toUpperCase();
  const remetente = normalizeKey(firstEmail(item.fromEmail) || '');
  const palavras = palavrasDoAssunto(item.subject);
  // `q` vem de fora: cortado ANTES de qualquer uso e comparado por `includes`, nunca
  // virando expressão regular.
  const q = normalizeKey(String(qBruto || '').slice(0, 80));
  const numeroPedido = /^(?:os)?[\s-]*0*(\d{1,6})$/.exec(q)?.[1];
  const recencia = ticket => toDateOrNull(ticket.updatedAt || ticket.createdAt)?.getTime() || 0;

  const pontuadas = [];
  for (const ticket of tickets) {
    let pontos = 0;
    if (daConversa.has(ticket.id)) pontos += 100;
    if (citada && String(ticket.id).toUpperCase() === citada) pontos += 80;
    if (remetente && normalizeKey(firstEmail(ticket.requesterEmail) || '') === remetente) pontos += 40;
    let comuns = 0;
    for (const palavra of palavrasDoAssunto(ticket.subject)) if (palavras.has(palavra)) comuns += 1;
    if (comuns >= 2) pontos += Math.min(comuns, 4) * 5;

    if (q) {
      const numeroDaOs = /(\d+)$/.exec(String(ticket.id))?.[1];
      const peloNumero = Boolean(numeroPedido && numeroDaOs && Number(numeroDaOs) === Number(numeroPedido));
      const peloAssunto = normalizeKey(ticket.subject).includes(q);
      if (!peloNumero && !peloAssunto) continue;
      // O número exato é o que a pessoa digitou para achar UMA OS: vem primeiro.
      pontos += peloNumero ? 1000 : 1;
    } else if (pontos === 0) {
      continue;
    }
    pontuadas.push({ ticket, pontos });
  }

  pontuadas.sort((a, b) => b.pontos - a.pontos || recencia(b.ticket) - recencia(a.ticket));
  return pontuadas.slice(0, MAX_CANDIDATAS).map(({ ticket }) => ({
    id: ticket.id,
    subject: String(ticket.subject || ''),
    sede: String(ticket.sede || ''),
    etapa: etapaDe(ticket.status),
  }));
}

/**
 * O ANEXO DE UMA MENSAGEM DA FILA. Ela não tem OS, e o proxy de anexos exige uma (e
 * NÃO deve ser afrouxado: é ele que impede uma OS de servir arquivo de outra).
 *
 * O arquivo é achado pelo `id` dentro do item — nunca por caminho vindo do cliente — e
 * só se o item estiver pendente E visível para quem pede (`pendentesVisiveis`).
 */
async function servirAnexoDaFila(res, db, user, query) {
  const anexoId = idDaFila(query.anexo);
  const dropId = idDaFila(query.item);
  const { items } = await pendentesVisiveis(db, user);
  const item = items.find(candidato => candidato.id === dropId);
  const anexo = (Array.isArray(item?.attachments) ? item.attachments : []).find(guardado => guardado?.id === anexoId);
  const path = anexo ? caminhoDoAnexoDaFila(anexo, dropId) : null;
  // Lista permitida também na SAÍDA: o tipo gravado no banco não é confiável por si só.
  if (!path || !isAllowedAttachmentMime(anexo.contentType)) throw new HttpError(404, NAO_ENCONTRADO_NA_FILA);
  try {
    await streamStorageFile(path, anexo, res);
  } catch (error) {
    // Referência na fila e arquivo fora do bucket: para quem pede, é o mesmo "não existe".
    if (!res.headersSent && Number(error?.code) === 404) throw new HttpError(404, NAO_ENCONTRADO_NA_FILA);
    throw error;
  }
}

async function handleDroppedInbound(req, res) {
  try {
    const user = await requireUserWithRoles(req, ['Admin', 'Gestor']);
    const db = getAdminDb();
    const col = db.collection('inboundDropped');

    if (req.method === 'GET') {
      // É a fila de quem está logado: nada disto pode parar em cache compartilhado.
      res.setHeader('Cache-Control', 'private, no-store');
      const query = req.query || {};
      // `candidatas[]=x` e afins: forma que a rota não fala. Recusa em vez de adivinhar.
      if (Object.keys(query).some(chave => chave.includes('['))) throw new HttpError(400, PARAMETROS_INVALIDOS);

      // PRECEDÊNCIA: `contar=1` > `candidatas` > `anexo`/`item` > lista.
      // `contar` com qualquer outro valor é ignorado e devolve a lista.
      if (query.contar === '1') {
        const { items, truncado } = await pendentesVisiveis(db, user);
        return sendJson(res, 200, { ok: true, pendentes: items.length, truncado });
      }

      if (query.candidatas !== undefined) {
        const dropId = idDaFila(query.candidatas);
        if (query.q !== undefined && typeof query.q !== 'string') throw new HttpError(400, PARAMETROS_INVALIDOS);
        const { items } = await pendentesVisiveis(db, user);
        const item = items.find(candidato => candidato.id === dropId);
        if (!item) throw new HttpError(404, NAO_ENCONTRADO_NA_FILA);
        return sendJson(res, 200, { ok: true, candidatas: await candidatasDaFila(db, user, item, query.q) });
      }

      if (query.anexo !== undefined || query.item !== undefined) {
        return await servirAnexoDaFila(res, db, user, query);
      }

      const { items: visiveis, truncado } = await pendentesVisiveis(db, user);
      const items = visiveis.map(item => ({
        id: item.id,
        fromEmail: item.fromEmail || null,
        subject: item.subject || '',
        text: String(item.text || '').slice(0, 4000),
        attachmentCount: Number(item.attachmentCount || 0),
        reason: item.reason || null,
        citedTicketId: item.citedTicketId || null,
        deletedTicketId: item.deletedTicketId || null,
        threadId: item.threadId || null,
        attachments: anexosDaFilaParaTela(item),
        receivedAt: toDateOrNull(item.receivedAt || item.createdAt)?.toISOString() || null,
        createdAt: toDateOrNull(item.createdAt)?.toISOString() || null,
      }));
      return sendJson(res, 200, { ok: true, items, truncado, sedes: await sedesPermitidasPara(db, user) });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }

    const body = await readJsonBody(req);
    const id = String(body?.id || '').trim();
    const acao = String(body?.action || '').trim();
    if (!id) return sendJson(res, 400, { ok: false, error: 'id é obrigatório.' });
    if (!ID_DA_FILA.test(id)) return sendJson(res, 400, { ok: false, error: PARAMETROS_INVALIDOS });

    const ref = col.doc(id);
    const snap = await ref.get();
    if (!snap.exists) return sendJson(res, 404, { ok: false, error: 'Mensagem não encontrada na fila.' });
    const item = snap.data() || {};
    if (item.status === 'resolvido') {
      return sendJson(res, 409, { ok: false, error: 'Esta mensagem já foi resolvida.' });
    }

    // Mesma regra do GET: mensagem que cita uma OS é do território dela. Sem isto,
    // um Gestor de outra unidade que tivesse o id descartaria a mensagem — ou, com
    // "criar", abriria OS na sede dele com o corpo e os anexos copiados.
    // ⚠️ OS CITADA QUE NÃO EXISTE TAMBÉM RECUSA (F3.6, 14/12/2026). Antes só se conferia
    // a citada que existia: a mensagem que o GET esconde do Gestor (fail-closed) podia ser
    // descartada ou virar OS por ele no POST. Agora é o MESMO predicado do GET.
    if (item.citedTicketId && user.role !== 'Admin') {
      const visivel = await visivelNaFila(db, user, [item]);
      if (!visivel(item)) {
        return sendJson(res, 403, { ok: false, error: 'Sem acesso à OS citada nesta mensagem.' });
      }
    }

    // E a mensagem de OS apagada também (F3.6): a mesma regra que a esconde do GET
    // (`visivelNaFila`) recusa a ação. Sem isto, quem tivesse o id resolveria a mensagem
    // de outro território — ou, com "criar", abriria OS com o corpo e os anexos dela.
    if (ehDeOsApagada(item) && user.role !== 'Admin') {
      const visivel = await visivelNaFila(db, user, [item]);
      if (!visivel(item)) {
        return sendJson(res, 403, { ok: false, error: 'Sem acesso ao território da OS apagada desta mensagem.' });
      }
    }

    if (acao === 'descartar') {
      await ref.set({
        status: 'resolvido',
        resolution: 'descartada',
        resolvedBy: user?.email || null,
        resolvedAt: new Date(),
      }, { merge: true });
      return sendJson(res, 200, { ok: true });
    }

    if (acao === 'criar') {
      const sede = String(body?.sede || '').trim();
      if (!sede) return sendJson(res, 400, { ok: false, error: 'Escolha a sede da nova OS.' });

      // ⚠️ A RECUSA MORA AQUI, e não no seletor. Esconder a sede da lista é conforto;
      // sem esta checagem bastava forjar o corpo do POST — e, mesmo sem má intenção,
      // a OS criada fora do território sumia da vista de quem acabou de criá-la.
      const permitidas = await sedesPermitidasPara(db, user);
      if (!permitidas.some(codigo => normalizeKey(codigo) === normalizeKey(sede))) {
        return sendJson(res, 403, { ok: false, error: `Sem acesso à sede "${sede}".` });
      }

      // REUSA o fluxo que já sabe nascer OS de e-mail: número, token, anexos, cópia,
      // detecção de água, histórico e e-mail de confirmação. O que faltava na
      // mensagem era exatamente a sede — então ela entra no assunto, no formato que
      // o parser já entende, e o resto do caminho é o mesmo de sempre.
      //
      // Segundo botão não pode virar segundo jeito de nascer OS.
      const criada = await createTicketFromInbound(db, {
        // E-mail sem assunto viraria "[PQL3] " — o parser não acha candidato e a recusa
        // saía como "Sede não existe", a causa errada (auditor, 14/12/2026).
        subject: `[${sede}] ${String(item.subject || '').replace(/^\s*re:\s*/i, '').trim() || '(sem assunto)'}`,
        from: item.fromEmail || '',
        cc: item.ccEmail || '',
        text: String(item.text || ''),
        html: '',
        attachments: [],
        internalDate: toDateOrNull(item.receivedAt) || toDateOrNull(item.createdAt) || new Date(),
        messageId: item.messageId || null,
        // Item gravado antes do campo existir: não dá mais para saber, e a dúvida fica
        // com a equipe. Em 04/12/2026 a fila de produção não tinha nenhum pendente.
      }, { encaminhamento: typeof item.encaminhamento === 'boolean' ? item.encaminhamento : true });

      if (!criada?.id) {
        return sendJson(res, 400, { ok: false, error: `Sede "${sede}" não existe no catálogo.` });
      }

      const anexos = await copiarAnexosDaFila(id, criada.id, item.attachments);
      if (anexos.length > 0) {
        await db.collection('tickets').doc(criada.id).set({ attachments: anexos }, { merge: true });
      }

      await ref.set({
        status: 'resolvido',
        resolution: 'virou-os',
        resolvedTicketId: criada.id,
        resolvedBy: user?.email || null,
        resolvedAt: new Date(),
      }, { merge: true });

      // A OS nasce DONA da conversa. `createTicketFromInbound` recebe um assunto
      // remontado e não conhece o threadId da mensagem original — foi assim que a
      // OS-0417 nasceu órfã da própria thread.
      await registrarThreadDaFila(db, {
        threadId: item.threadId,
        messageId: item.messageId,
        fromEmail: item.fromEmail,
        ticketId: criada.id,
      });

      const irmasDaNova = await varrerIrmasDaThread(db, col, {
        item,
        exceto: id,
        ticketId: criada.id,
        user,
      });
      await recomputeOperationalAttention(db, criada.id);
      return sendJson(res, 201, { ok: true, ticketId: criada.id, irmasVinculadas: irmasDaNova });
    }

    if (acao !== 'vincular') {
      return sendJson(res, 400, { ok: false, error: 'action deve ser "vincular", "criar" ou "descartar".' });
    }

    const ticketId = String(body?.ticketId || '').trim();
    if (!ticketId) return sendJson(res, 400, { ok: false, error: 'ticketId é obrigatório para vincular.' });

    const ticketRef = db.collection('tickets').doc(ticketId);
    const ticketSnap = await ticketRef.get();
    if (!ticketSnap.exists) return sendJson(res, 404, { ok: false, error: 'OS não encontrada.' });

    // Mesmo escopo territorial do resto do sistema: ninguém anexa mensagem a uma OS
    // que não consegue abrir.
    const territory = user.role === 'Admin' ? { regions: [], sites: [] } : await readTerritoryCatalog(db);
    if (!canUserAccessTicket(user, { id: ticketSnap.id, ...ticketSnap.data() }, territory.regions, territory.sites)) {
      return sendJson(res, 403, { ok: false, error: 'Sem acesso a esta OS.' });
    }

    await anexarMensagemDaFila(db, { dropRef: ref, dropId: id, item, ticketRef, ticketId, user });
    // Quem anexou decidiu de quem é a conversa. A próxima resposta entra sozinha.
    await registrarThreadDaFila(db, {
      threadId: item.threadId,
      messageId: item.messageId,
      fromEmail: item.fromEmail,
      ticketId,
    });
    const irmas = await varrerIrmasDaThread(db, col, { item, exceto: id, ticketId, user });
    await recomputeOperationalAttention(db, ticketId);

    return sendJson(res, 200, { ok: true, ticketId, irmasVinculadas: irmas });
  } catch (error) {
    // O anexo da fila sai em streaming: falha no meio do arquivo não tem mais como
    // virar JSON, só cortar a conexão.
    if (res.headersSent) {
      res.destroy?.(error instanceof Error ? error : undefined);
      return;
    }
    sendError(res, error);
  }
}

async function handleHealth(req, res) {
  try {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }

    await requireUserWithRoles(req, ['Admin']);

    const db = getAdminDb();
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [snap, outboxSnap] = await Promise.all([
      db
        .collection('emailEvents')
        .where('createdAt', '>=', since)
        .orderBy('createdAt', 'desc')
        .limit(200)
        .get(),
      db
        .collection('emailOutbox')
        .where('status', 'in', ['pending', 'processing', 'failed', 'dead-letter'])
        .limit(500)
        .get(),
    ]);

    // E-MAIL QUE ENTROU E NÃO VIROU NADA.
    //
    // Resposta de uma conversa que nunca virou OS: sem [SEDE] no assunto e sem
    // vínculo com OS existente, o sistema recusa criar (certo) e apenas registrava
    // `skipped` — que esta tela não mostrava, porque só lista `error`. Foram 23
    // mensagens sumindo em silêncio, a mesma conversa voltando semana após semana,
    // com as pessoas achando que tinham avisado.
    const droppedSnap = await db
      .collection('inboundDropped')
      .orderBy('createdAt', 'desc')
      .limit(30)
      .get();
    const droppedInbound = droppedSnap.docs.map(doc => {
      const data = doc.data() || {};
      return {
        id: doc.id,
        createdAt: data.createdAt,
        fromEmail: data.fromEmail || null,
        subject: data.subject || '',
      };
    });

    const events = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    const total = events.length;
    const success = events.filter(event => event.status === 'success').length;
    const errors = events.filter(event => event.status === 'error').length;
    const outbound = events.filter(event => event.type === 'outbound').length;
    const inbound = events.filter(event => event.type === 'inbound').length;
    const sync = events.filter(event => event.type === 'sync').length;
    const byProvider = events.reduce((acc, event) => {
      const key = event.provider || 'unknown';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    const outbox = outboxSnap.docs.reduce((acc, doc) => {
      const status = String(doc.data()?.status || 'pending');
      // Obsoleto não pede intervenção: é o aviso de etapa que a OS já ultrapassou (ir e
      // voltar de etapa gera um por troca, desde 02/12/2026) ou o de OS apagada. Contá-lo
      // em "Intervenção necessária" faria o card crescer com a operação normal (auditor).
      if (status === 'dead-letter' && doc.data()?.obsolete === true) return acc;
      if (status in acc) acc[status] += 1;
      return acc;
    }, { pending: 0, processing: 0, failed: 0, 'dead-letter': 0 });

    // Idade do item mais antigo AINDA NÃO ENTREGUE. O worker roda por cron externo
    // (GitHub Actions), que é best-effort e é DESATIVADO após ~60 dias sem push —
    // se ele morrer, nada falha alto e os e-mails simplesmente param. Uma fila cuja
    // cabeça envelhece (minutos virando horas) é o sintoma visível disso.
    const nowMs = Date.now();
    let oldestPendingMinutes = null;
    for (const doc of outboxSnap.docs) {
      const data = doc.data() || {};
      if (data.status === 'dead-letter') continue;
      const createdAt = data.createdAt?.toDate?.() || (data.createdAt ? new Date(data.createdAt) : null);
      if (!createdAt || Number.isNaN(createdAt.getTime())) continue;
      const ageMinutes = Math.floor((nowMs - createdAt.getTime()) / 60000);
      if (oldestPendingMinutes === null || ageMinutes > oldestPendingMinutes) {
        oldestPendingMinutes = ageMinutes;
      }
    }
    outbox.oldestPendingMinutes = oldestPendingMinutes;

    return sendJson(res, 200, {
      ok: true,
      windowHours: 24,
      summary: {
        total,
        success,
        errors,
        outbound,
        inbound,
        sync,
        byProvider,
      },
      droppedInbound,
      outbox,
      recentErrors: events
        .filter(event => event.status === 'error')
        .slice(0, 20)
        .map(event => ({
          id: event.id,
          createdAt: event.createdAt,
          provider: event.provider || null,
          type: event.type || null,
          ticketId: event.ticketId || null,
          error: event.error || 'Erro não detalhado',
        })),
    });
  } catch (error) {
    // O último 500 fixo do arquivo. Ele devolvia a MENSAGEM certa com o STATUS
    // errado — "Token de autenticação ausente" acompanhado de 500 —, então quem
    // olhava o código de resposta via falha do servidor onde havia sessão vencida.
    // Achado por sonda na produção, não por teste.
    return sendError(res, error, 'Falha ao ler saúde de e-mail.');
  }
}

/**
 * ENTREGA UM ITEM DA OUTBOX NO PRÓPRIO PROCESSO (02/12/2026).
 *
 * ⚠️ ATÉ HOJE O WORKER CHAMAVA A PRÓPRIA ROTA POR HTTP: `fetch` para
 * `APP_BASE_URL/api/mail?route=send`. Três jeitos de falhar sem relação com e-mail —
 * URL errada, proteção de deployment da Vercel devolvendo página de login (era uma das
 * hipóteses dos 213 dead-letter), e uma invocação a mais por item. Agora o `handleSend`
 * roda aqui mesmo, com o MESMO `Authorization: Bearer CRON_SECRET`: nenhum caminho de
 * autorização novo, e a semântica da resposta (409 lease, 404 OS apagada) é a mesma.
 * Prova: tests/integration/worker-sem-http.mjs (URL pública numa porta morta).
 */
async function chamarEnvioNoProcesso(body, cronSecret, tetoMs = 45_000) {
  const req = {
    method: 'POST',
    query: { route: 'send' },
    headers: { authorization: `Bearer ${cronSecret}`, 'content-type': 'application/json' },
    body,
  };
  let corpo = '';
  const res = {
    statusCode: 200,
    setHeader() {},
    end(conteudo) {
      corpo = String(conteudo ?? '');
    },
  };
  // O mesmo teto que o `fetch` tinha (45 s): um envio travado não pode prender o lote
  // inteiro até a Vercel matar a função. Estourado, o item segue com a lease e volta
  // na próxima execução — o mesmo destino que o HTTP abortado tinha.
  let teto;
  try {
    await Promise.race([
      handleSend(req, res),
      new Promise((_, rejeitar) => {
        teto = setTimeout(() => rejeitar(new Error(`Envio passou de ${Math.round(tetoMs / 1000)} s.`)), tetoMs);
      }),
    ]);
  } finally {
    clearTimeout(teto);
  }
  let payload = {};
  try {
    payload = corpo ? JSON.parse(corpo) : {};
  } catch {
    payload = {};
  }
  return { status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, payload };
}

/**
 * OS DOIS E-MAILS DE NOVA OS, LOGO DEPOIS DE CRIAR (F2.2b-2, 09/12/2026).
 *
 * O formulário não tem login e não pode pedir a entrega de um item da fila; o worker
 * passa a cada ~40 min (ciclo-operacional.yml). Quem cria entrega, aqui no processo,
 * na ordem de sempre: a confirmação abre a conversa, a triagem vem depois. Falhou?
 * O item fica na fila e o worker tenta de novo; a OS já está criada de qualquer jeito.
 * Devolve 'enviado' (os dois saíram ou não tinham a quem ir) ou 'na-fila'.
 *
 * ⚠️ UM ORÇAMENTO DE 40 s PARA OS DOIS (seguranca, achado 1). A entrega roda depois
 * da resposta (`waitUntil` em api/tickets.js), mas na MESMA função, que a Vercel mata
 * aos 60 s (vercel.json). Com o teto de 45 s de cada envio, um Gmail lento passava de
 * 90 s e a função morria no meio de um envio — item preso como `processing`, e o
 * worker o retomando depois da lease podia mandar o mesmo e-mail duas vezes. Estourado
 * o orçamento, para aqui e o worker termina.
 */
const ORCAMENTO_DA_ENTREGA_IMEDIATA_MS = 40_000;

export async function entregarNovaOsAgora(ticketId) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return 'na-fila';
  const prazo = Date.now() + ORCAMENTO_DA_ENTREGA_IMEDIATA_MS;
  let resultado = 'enviado';
  for (const outboxKey of [NOVA_OS_OUTBOX_KEYS.solicitante, NOVA_OS_OUTBOX_KEYS.triagem]) {
    const resta = prazo - Date.now();
    if (resta < 1000) return 'na-fila';
    try {
      const resposta = await chamarEnvioNoProcesso({ ticketId, outboxKey }, cronSecret, resta);
      if (!resposta.ok) resultado = 'na-fila';
    } catch (erro) {
      console.error('[mail] entrega imediata da nova OS falhou; o worker tenta de novo', { ticketId, outboxKey, erro });
      resultado = 'na-fila';
    }
  }
  return resultado;
}

async function dispatchAutomatedOutboxItem(item) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) throw new Error('CRON_SECRET não configurado.');

  const inicio = new Date();
  const response = await chamarEnvioNoProcesso(
    { ticketId: item.ticketId, outboxKey: item.outboxKey },
    cronSecret
  );
  const payload = response.payload;
  if (response.status === 409 && /sendo enviado|aguarde/i.test(String(payload?.error || ''))) {
    return { ok: true, skipped: 'lease-active' };
  }
  // OS apagada depois do enfileiramento: a mensagem perdeu o assunto. Tratar como
  // falha faria o item ser retentado seis vezes e virar alerta de intervenção
  // administrativa — sobre uma exclusão que alguém fez de propósito.
  if (response.status === 404) {
    return { ok: true, skipped: 'ticket-inexistente' };
  }
  if (!response.ok) {
    // O corpo do erro pode não ser texto: rota que responde objeto, ou página HTML
    // de proteção de deployment (aí o `response.json()` acima falha e devolve {}).
    // Passar isso direto para `new Error` grava "[object Object]" — o mesmo defeito
    // que cegou os 213 dead-letter, só que um nível acima. O status HTTP entra
    // sempre, porque é ele que separa "credencial recusada" de "rota inalcançável".
    const motivo = describeOutboxError(payload?.error, `HTTP ${response.status}`);
    const erro = new Error(`Falha ao entregar e-mail (HTTP ${response.status}): ${motivo}`);
    // ⚠️ A FALHA ERA GRAVADA DUAS VEZES (02/12/2026, achado no teste do worker). Quando o
    // envio já reivindicou o item, ele mesmo grava a falha (`markEmailOutboxFailed`, com o
    // motivo PRECISO e a tentativa contada); o worker gravava de novo — contando outra
    // tentativa e trocando o motivo pelo genérico da resposta. Uma recusa do Gmail valia
    // duas tentativas: o item desistia com 3 falhas, não 6. Se a falha desta rodada já
    // está no item, o worker só conta, não grava.
    const depois = item.ref ? (await item.ref.get().catch(() => null))?.data() : null;
    const falhouEm = toDateOrNull(depois?.lastFailedAt);
    if (falhouEm && falhouEm.getTime() >= inicio.getTime()) erro.jaRegistrada = true;
    throw erro;
  }
  return payload;
}

/**
 * AVISO DE CHUVA — decide e envia, do lado do servidor.
 *
 * Estava no runner do GitHub Actions, e era o ÚNICO dos quatro workflows que mandava
 * e-mail sozinho: os outros três chamam uma rota daqui com `CRON_SECRET` e quem envia
 * é a Vercel, onde as credenciais do Gmail já moram. A exceção custava caro — exigia
 * as mesmas quatro credenciais num segundo lugar, num repositório público, e com
 * rotação em dobro.
 *
 * `?simular=chovendo` produz o mesmo caminho com leitura sintética, para validar o
 * envio sem esperar chover. O e-mail sai marcado `[TESTE]` no assunto.
 */
/**
 * A AGENDA DAS 07h PARA CADA SEDE.
 *
 * Manda para o coordenador da sede o que está marcado hoje NA SEDE DELE, com um
 * botão por visita. Só sai para sede que tem item no dia: e-mail que vira rotina
 * diária é arquivado sem ler em duas semanas, e aí o sensor todo para de funcionar.
 *
 * ⚠️ Os botões do e-mail NÃO registram nada — levam para a página de confirmação,
 * que grava no toque. Filtro de segurança corporativo abre links sozinho, e um
 * link que gravasse registraria faltas que ninguém informou.
 *
 * `?simular=1` monta tudo e devolve o que sairia, SEM enviar e sem emitir token.
 */
async function handleAgendaDasSedes(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }
    await authorizeEmailOutboxWorker(req);

    const simular = String(req.query?.simular || '') === '1';
    const paraDeTeste = simular ? String(req.query?.para || '').trim() : '';
    if (paraDeTeste && !/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(paraDeTeste)) {
      return sendJson(res, 400, { ok: false, error: 'O parâmetro `para` não é um e-mail válido.' });
    }

    const db = getAdminDb();
    const agora = new Date();
    const baseUrl =
      String(process.env.APP_BASE_URL || '').trim() ||
      String(process.env.PUBLIC_APP_URL || '').trim() ||
      'https://serv3.vercel.app';

    // Janela de 48h em vez da coleção inteira: a cota de leitura do Firestore é
    // por documento DEVOLVIDO, e varrer todos os compromissos todo dia às 07h
    // custaria a coleção inteira por execução.
    const inicioDaJanela = new Date(agora.getTime() - 24 * 3_600_000);
    const fimDaJanela = new Date(agora.getTime() + 24 * 3_600_000);
    const snap = await db
      .collection('commitments')
      .where('startAt', '>=', inicioDaJanela)
      .where('startAt', '<=', fimDaJanela)
      .get();
    const commitments = snap.docs.map(d => ({ id: d.id, ...d.data(), startAt: toDateOrNull(d.data()?.startAt) }));

    const usuarios = (await db.collection('users').where('status', '==', 'Ativo').get()).docs.map(d => ({
      id: d.id,
      ...d.data(),
    }));

    const agenda = montarAgendaDoDia({ commitments, users: usuarios, now: agora });

    const modoAtual = lerConfiguracao(process.env);
    const enviados = [];
    const naoEntregues = [];
    for (const sede of agenda.sedes) {
      for (const destinatario of sede.destinatarios) {
        const itens = [];
        const anexos = [];
        for (const visita of sede.visitas) {
          // Um token por PESSOA e por visita: é o que faz a página saber quem
          // respondeu, e é o que o registro guarda quando o fornecedor contesta.
          let url = `${baseUrl}/`;
          if (!simular) {
            const emitido = novoTokenDeConfirmacao({
              commitmentId: visita.commitmentId,
              email: destinatario.email,
              nome: destinatario.name || '',
              now: agora,
            });
            await db.collection('visitConfirmTokens').doc(emitido.token).set(emitido.doc);
            url = `${baseUrl}/?confirmar=${emitido.token}`;
          }
          itens.push({
            quando: visita.hora,
            titulo: `${visita.fornecedor} — ${visita.ordens.join(', ')}`,
            detalhe: null,
            acoes: [
              { rotulo: 'Chegou', url },
              { rotulo: 'Não chegou', url },
            ],
          });

          /**
           * O COMPROMISSO QUE ENTRA NO CALENDÁRIO.
           *
           * Ataca o furo mais provável do desenho: ler o e-mail das 07h e não
           * voltar às 10h. Entre uma coisa e outra houve aula, obra e telefone — e
           * o alarme do próprio celular resolve isso melhor que qualquer lembrete
           * que a gente mande. Um clique, sem integrar com nada.
           */
          const convite = conviteDaVisita(
            {
              id: visita.commitmentId,
              vendorName: visita.fornecedor,
              sede: sede.sede,
              startAt: visita.startAt,
              ticketIds: visita.ordens,
            },
            url
          );
          if (convite) {
            anexos.push({
              filename: convite.filename,
              mimeType: convite.mimeType,
              buffer: Buffer.from(convite.content, 'utf8'),
            });
          }
        }

        const { html } = buildNoticeEmailTemplate({
          eyebrow: 'Agenda do dia',
          title: `Hoje na ${sede.sede} — ${sede.visitas.length} ${sede.visitas.length === 1 ? 'serviço' : 'serviços'}`,
          subtitle: destinatario.name ? `Para ${destinatario.name}` : '',
          bodyText: 'Bom dia. O que está marcado para hoje na sua sede:',
          itens,
          rodape:
            'Se ninguém aparecer no horário, a gente pergunta de novo — e avisa a manutenção. Não precisa responder este e-mail nem entrar no sistema.',
        });

        const texto = [
          `Hoje na ${sede.sede} — ${sede.visitas.length} serviço(s)`,
          '',
          ...sede.visitas.map(v => `${v.hora} — ${v.fornecedor} (${v.ordens.join(', ')})`),
          '',
          'Confirme pelos botões do e-mail.',
        ].join('\n');

        const destino = paraDeTeste || destinatario.email;
        if (!simular) {
          // Chave por sede + pessoa + DIA: retry, disparo manual e execução
          // agendada concorrente colidem na mesma chave e só um envia.
          const chave = chaveDeEnvio(['agenda', sede.siteId, destino, agenda.dia]);
          const foi = await enviarUmaVez(db, chave, () =>
            gmailSend({
              toEmail: destino,
              subject: `Hoje na ${sede.sede} — ${sede.visitas.length} serviço(s)`,
              text: texto,
              html,
              ticketId: `agenda-sede-${sede.siteId}`,
              references: [],
              attachments: anexos,
            }), agora);
          // Modo escuro produz EVIDÊNCIA sem produzir dano: quem teria recebido
          // volta na resposta, senão a execução em sombra não prova nada.
          if (!foi) {
            naoEntregues.push({ sede: sede.sede, para: mascararEmail(destino), motivo: modoAtual.modo });
            continue;
          }

          // Marca QUANDO a agenda foi de fato processada. É o que impede a
          // checagem de +30min de cobrar resposta de um e-mail que acabou de
          // chegar, quando o agendador do GitHub atrasou o job das 07h.
          for (const visita of sede.visitas) {
            await db.collection('commitments').doc(visita.commitmentId).update({ agendaEnviadaEm: agora });
          }
        }
        enviados.push({ sede: sede.sede, para: mascararEmail(destino), visitas: sede.visitas.length });
      }
    }

    return sendJson(res, 200, {
      ok: true,
      dia: agenda.dia,
      simulado: simular,
      modoDeEnvio: modoAtual.modo,
      enviados,
      naoEntregues,
      // Sede com visita e sem coordenador cadastrado não some em silêncio: é falha
      // de cadastro, e é assim que uma sede fica meses sem ninguém confirmando nada.
      semDestinatario: agenda.semDestinatario,
    });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    console.error('[mail] falha na agenda das sedes', error);
    if (!(error instanceof HttpError)) {
      return sendJson(res, 500, {
        ok: false,
        error: 'Falha ao montar a agenda das sedes.',
        motivo: describeOutboxError(error, 'sem detalhe disponível'),
      });
    }
    return sendError(res, error, 'Falha ao montar a agenda das sedes.');
  }
}

/**
 * A VARREDURA QUE FECHA O LAÇO — roda de poucos em poucos minutos.
 *
 * Duas perguntas:
 *   1. passou o horário e a sede não disse nada -> pergunta de novo, À SEDE;
 *   2. a sede disse que não veio -> avisa quem cobra, na hora.
 *
 * ⚠️ A ORDEM DAS CONSULTAS É PROPOSITAL. A cota de leitura do Firestore cobra por
 * documento DEVOLVIDO, e esta rota roda ~144 vezes por dia. Por isso as consultas
 * de compromisso vêm primeiro e são estreitas (janela de horas, não a coleção); a
 * de usuários só acontece SE houver algo a enviar. No dia comum — ninguém atrasado,
 * nenhuma falta — a varredura custa duas consultas que voltam vazias.
 */
async function handleChecagemDasVisitas(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }
    await authorizeEmailOutboxWorker(req);

    const simular = String(req.query?.simular || '') === '1';
    const db = getAdminDb();
    const agora = new Date();
    const baseUrl =
      String(process.env.APP_BASE_URL || '').trim() ||
      String(process.env.PUBLIC_APP_URL || '').trim() ||
      'https://serv3.vercel.app';

    // Janela curta: quem passou do horário há mais de 12h não vira pergunta nova —
    // já é assunto do digest do dia, e perguntar de noite sobre a manhã é ruído.
    const doze = new Date(agora.getTime() - 12 * 3_600_000);
    const aVencer = await db
      .collection('commitments')
      .where('startAt', '>=', doze)
      .where('startAt', '<=', agora)
      .get();
    const paraChecar = aVencer.docs
      .map(d => ({ id: d.id, ...d.data(), startAt: toDateOrNull(d.data()?.startAt) }))
      .filter(c => precisaDeChecagem(c, agora));

    // Falta confirmada nas últimas 24h. O filtro fino (já avisada?) é em memória:
    // consultar por campo ausente exigiria índice e devolveria os mesmos poucos docs.
    const ontem = new Date(agora.getTime() - 24 * 3_600_000);
    const faltas = await db
      .collection('commitments')
      .where('state', '==', 'faltou')
      .where('confirmedAt', '>=', ontem)
      .get();
    const paraAvisar = faltas.docs
      .map(d => ({ id: d.id, ...d.data(), startAt: toDateOrNull(d.data()?.startAt) }))
      .filter(precisaDeAlertaDeFalta);

    if (paraChecar.length === 0 && paraAvisar.length === 0) {
      return sendJson(res, 200, { ok: true, checagens: [], alertas: [], nadaAFazer: true });
    }

    // Só agora vale a leitura dos usuários.
    const usuarios = (await db.collection('users').where('status', '==', 'Ativo').get()).docs.map(d => ({
      id: d.id,
      ...d.data(),
    }));
    const territorio = paraAvisar.length > 0 ? await readTerritoryCatalog(db) : null;

    /**
     * UM E-MAIL POR SEDE, não por visita.
     *
     * A auditoria (consulta 12) pegou a contradição: o laço antigo enviava um
     * e-mail para CADA visita atrasada, então uma sede com três visitas recebia
     * três perguntas quase idênticas — exatamente o ruído que este desenho existe
     * para evitar, e o mais rápido caminho para o coordenador arquivar o remetente.
     *
     * Agora as visitas atrasadas da mesma sede viram um e-mail com uma linha por
     * visita, cada uma com o seu próprio link.
     */
    const porSede = new Map();
    for (const visita of paraChecar) {
      const siteId = String(visita.siteId || visita.sede || '').trim();
      if (!siteId) continue;
      if (!porSede.has(siteId)) porSede.set(siteId, []);
      porSede.get(siteId).push(visita);
    }

    const modoAtual = lerConfiguracao(process.env);
    const naoEntregues = [];
    const checagens = [];
    for (const [siteId, visitasDaSede] of porSede) {
      const coordenadores = usuarios.filter(u => ehCoordenadorDaSede(u, siteId));
      if (coordenadores.length === 0) continue;

      visitasDaSede.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
      const nomeDaSede = visitasDaSede[0]?.sede || siteId;
      let perguntadas = false;

      for (const quem of coordenadores) {
        const itens = [];
        for (const visita of visitasDaSede) {
          let url = `${baseUrl}/`;
          if (!simular) {
            const emitido = novoTokenDeConfirmacao({
              commitmentId: visita.id,
              email: quem.email,
              nome: quem.name || '',
              now: agora,
            });
            await db.collection('visitConfirmTokens').doc(emitido.token).set(emitido.doc);
            url = `${baseUrl}/?confirmar=${emitido.token}`;
          }
          itens.push({
            quando: horaEmFortaleza(visita.startAt),
            titulo: `${String(visita.vendorName || 'Fornecedor')} — ${(visita.ticketIds || []).join(', ')}`,
            acoes: [
              { rotulo: 'Chegou', url },
              { rotulo: 'Não chegou', url },
            ],
          });
        }

        const quantas = visitasDaSede.length;
        const titulo =
          quantas === 1
            ? `${String(visitasDaSede[0].vendorName || 'O fornecedor')} chegou?`
            : `${quantas} visitas sem confirmação na ${nomeDaSede}`;

        const { html } = buildNoticeEmailTemplate({
          eyebrow: 'Confirmação',
          title: titulo,
          subtitle: `Sede ${nomeDaSede}`,
          bodyText:
            quantas === 1
              ? `Estava marcado para ${itens[0].quando} e já passou do horário.`
              : 'Passou do horário e ainda não sabemos o que aconteceu:',
          itens,
          rodape: 'Um toque em cada uma. Sem resposta, avisamos a manutenção de que ficou sem confirmação.',
        });

        if (!simular) {
          // Janela de 30 min na chave: duas execuções da varredura dentro da mesma
          // janela colidem, e a sede não recebe a mesma pergunta duas vezes.
          const janela = Math.floor(agora.getTime() / (30 * 60_000));
          const chave = chaveDeEnvio(['checagem', siteId, quem.email, janela]);
          const foi = await enviarUmaVez(db, chave, () =>
            gmailSend({
              toEmail: quem.email,
              subject: titulo,
              text: [
                titulo,
                '',
                ...visitasDaSede.map(v => `${horaEmFortaleza(v.startAt)} — ${v.vendorName || 'Fornecedor'} (${(v.ticketIds || []).join(', ')})`),
                '',
                'Confirme pelos links do e-mail.',
              ].join('\n'),
              html,
            // Chave por SEDE e por hora: com `ticketId` por visita, o mesmo
            // e-mail agrupado geraria uma thread diferente a cada volta.
              ticketId: `checagem-${siteId}`,
              references: [],
            }), agora);
          if (!foi) {
            naoEntregues.push({ sede: nomeDaSede, para: mascararEmail(quem.email), motivo: modoAtual.modo });
            continue;
          }
        }
        // Só a partir daqui as visitas deste lote foram REALMENTE perguntadas.
        perguntadas = true;
        checagens.push({ sede: nomeDaSede, para: mascararEmail(quem.email), visitas: quantas });
      }

      /**
       * A marca só vale se ALGUÉM RECEBEU.
       *
       * ⚠️ Aqui morava um defeito achado na auditoria (consulta 13): a marca era
       * gravada fora do laço de envio, então acontecia mesmo quando nenhum e-mail
       * saía. O caso real: uma visita que vence dentro da MESMA janela de 30 min de
       * uma execução anterior colide na chave de idempotência, não entra em e-mail
       * nenhum — e era marcada como perguntada assim mesmo. A sede nunca seria
       * questionada sobre ela, e a visita morreria em "sem confirmação", que o
       * resumo depois leria como silêncio da sede.
       *
       * Marcar sem ter perguntado é a pior falha possível neste circuito: ela
       * fabrica exatamente o sinal que o sistema existe para medir.
       */
      if (!simular && perguntadas) {
        for (const visita of visitasDaSede) {
          await db.collection('commitments').doc(visita.id).update({ checagemEnviadaEm: agora });
        }
      }
    }

    /**
     * UM DONO POR ALERTA. A cadeia está em `donoDoAlertaDeFalta`: responsável da
     * OS -> gestora da sede -> gestora da região -> plantão declarado. Sede sem
     * ninguém volta em `semDono`, para virar resumo administrativo em vez de
     * e-mail para todo Admin.
     */
    const alertas = [];
    const faltasSemDono = [];
    const plantao = String(process.env.ALERTA_FALTA_PLANTAO || '').trim() || null;

    for (const visita of paraAvisar) {
      const siteId = String(visita.siteId || visita.sede || '').trim();
      const regiao = territorio?.sites?.find?.(s => String(s?.id || s?.code || '') === siteId)?.regionId || null;
      const { dono, origem, semDono } = donoDoAlertaDeFalta(usuarios, {
        siteId,
        regiao,
        responsavelDireto: visita.responsavelEmail || null,
        plantao,
        territorio,
      });

      /**
       * FALTA SEM DONO NÃO PODE VIRAR SILÊNCIO.
       *
       * ⚠️ A auditoria (consulta 13) mostrou que eu tinha trocado um problema por
       * outro: saiu o broadcast para todo Admin, entrou o silêncio operacional. A
       * falta simplesmente não virava e-mail e voltava num campo que só o log do
       * GitHub Actions via — e a mesma falta reaparecia na consulta a cada dez
       * minutos, por 24 horas, sem nunca ser resolvida.
       *
       * Agora ela vira PENDÊNCIA PERSISTENTE no próprio compromisso: aparece na
       * tela e nos resumos, e a marca impede a varredura de reprocessá-la em
       * looping. Sede sem responsável configurado é falha de cadastro, e falha de
       * cadastro tem que doer uma vez — não a cada dez minutos, para sempre.
       */
      if (semDono) {
        faltasSemDono.push({ visita: visita.id, sede: visita.sede || siteId, origem });
        if (!simular && !visita.faltaSemDonoEm) {
          await db.collection('commitments').doc(visita.id).update({
            faltaSemDonoEm: agora,
            faltaSemDonoSede: visita.sede || siteId,
          });
        }
      }
      if (!dono) {
        // Sem dono e sem plantão: a marca acima já registrou. Não marca
        // `faltaAvisadaEm`, senão a falta ficaria como avisada sem ninguém saber.
        continue;
      }

      const fornecedor = String(visita.vendorName || 'O fornecedor');
      const { html } = buildNoticeEmailTemplate({
        eyebrow: 'Falta relatada',
        title: `${fornecedor} não apareceu na ${visita.sede || 'sede'}`,
        subtitle: `Estava marcado para ${horaEmFortaleza(visita.startAt)}`,
        // O texto não afirma mais do que o dado prova: veio de um link, e o link
        // prova posse do token, não a identidade de quem tocou.
        bodyText: 'Relatado pelo link da sede. Há prazo correndo para cobrar.',
        detailCards: [
          {
            title: 'A visita',
            rows: [
              { label: 'Fornecedor', value: fornecedor },
              { label: 'Sede', value: String(visita.sede || '-') },
              { label: 'OS', value: (visita.ticketIds || []).join(', ') || '-' },
              { label: 'Relatado por', value: String(visita.confirmedBy || 'link da sede') },
            ],
          },
        ],
        ctaUrl: `${baseUrl}/?view=home`,
        ctaLabel: 'Abrir a agenda',
      });

      if (!simular) {
        // A falta é um evento único da visita: a chave não tem relógio dentro.
        const chave = chaveDeEnvio(['falta', visita.id, dono.email]);
        const foi = await enviarUmaVez(db, chave, () =>
          gmailSend({
            toEmail: dono.email,
            subject: `${fornecedor} não apareceu — ${visita.sede || 'sede'}`,
            text: `Relatado pelo link da sede: ${fornecedor} não apareceu. Marcado para ${horaEmFortaleza(visita.startAt)}. OS: ${(visita.ticketIds || []).join(', ')}.`,
            html,
            ticketId: `falta-${visita.id}`,
            references: [],
          }), agora);
        if (!foi) {
          naoEntregues.push({ visita: visita.id, para: mascararEmail(dono.email), motivo: modoAtual.modo });
          continue;
        }
        await db.collection('commitments').doc(visita.id).update({
          faltaAvisadaEm: agora,
          // Achou dono: a pendência de cadastro deixa de valer.
          ...(visita.faltaSemDonoEm ? { faltaSemDonoEm: null } : {}),
        });
      }
      alertas.push({ visita: visita.id, para: mascararEmail(dono.email), origem });
    }

    return sendJson(res, 200, { ok: true, simulado: simular, modoDeEnvio: modoAtual.modo, checagens, alertas, faltasSemDono, naoEntregues });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    console.error('[mail] falha na checagem das visitas', error);
    if (!(error instanceof HttpError)) {
      return sendJson(res, 500, {
        ok: false,
        error: 'Falha na checagem das visitas.',
        motivo: describeOutboxError(error, 'sem detalhe disponível'),
      });
    }
    return sendError(res, error, 'Falha na checagem das visitas.');
  }
}

/**
 * O FECHAMENTO ASSISTIDO — um e-mail por gestora, uma vez por semana.
 *
 * "Estas 7 OS não têm atividade há 30 dias." Boa parte das mais de duzentas OS
 * abertas já está resolvida e ninguém fechou; isto derruba o número que incomoda a
 * diretoria SEM resolver mais nada, e compra tempo para o desenho grande.
 *
 * ⚠️ NADA ENCERRA SOZINHO. Esta rota só PERGUNTA. Quem encerra é a gestora, na
 * página, com nome gravado — e com desfazer por sete dias.
 */
async function handleRevisaoSemanalEmail(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }
    await authorizeEmailOutboxWorker(req);

    const simular = String(req.query?.simular || '') === '1';
    const db = getAdminDb();
    const agora = new Date();
    const baseUrl =
      String(process.env.APP_BASE_URL || '').trim() ||
      String(process.env.PUBLIC_APP_URL || '').trim() ||
      'https://serv3.vercel.app';

    // Semanal, então a leitura larga aqui é aceitável: são ~4 execuções por mês, e
    // não dá para achar "parada há 30 dias" sem olhar as OS abertas.
    const territorio = await readTerritoryCatalog(db);
    const tickets = (await db.collection('tickets').get()).docs.map(d => ({
      id: d.id,
      ...d.data(),
      updatedAt: toDateOrNull(d.data()?.updatedAt),
      createdAt: toDateOrNull(d.data()?.createdAt),
      revisaoAdiadaAte: toDateOrNull(d.data()?.revisaoAdiadaAte),
    }));

    const gestoras = (await db.collection('users').where('status', '==', 'Ativo').get()).docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(u => u.role === 'Gestor' || u.role === 'Admin');

    const revisao = montarRevisaoSemanal({
      tickets,
      gestoras,
      // A MESMA regra de escopo do resto do sistema. Uma segunda regra de território
      // aqui seria a maneira mais rápida de uma gestora encerrar OS de outra região.
      podeVer: (gestora, ticket) => canUserAccessTicket(gestora, ticket, territorio.regions, territorio.sites),
      now: agora,
    });

    const enviados = [];
    for (const lote of revisao.lotes) {
      let url = `${baseUrl}/`;
      if (!simular) {
        const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '').slice(0, 16);
        await db.collection('revisaoTokens').doc(token).set({
          email: lote.gestora.email,
          nome: lote.gestora.name || '',
          // O token delimita o que o link pode tocar: só estas OS.
          ticketIds: lote.ordens.map(o => o.id),
          createdAt: agora,
        });
        url = `${baseUrl}/?revisar=${token}`;
      }

      const { html } = buildNoticeEmailTemplate({
        eyebrow: 'Revisão semanal',
        title: `${lote.total} ${lote.total === 1 ? 'OS parada' : 'OS paradas'} há mais de 30 dias`,
        subtitle: lote.gestora.name ? `Para ${lote.gestora.name}` : '',
        bodyText:
          lote.excedente > 0
            ? `Boa parte delas provavelmente já foi resolvida e ninguém fechou. As ${lote.ordens.length} mais paradas estão abaixo; as outras ${lote.excedente} entram no próximo resumo.`
            : 'Boa parte delas provavelmente já foi resolvida e ninguém fechou.',
        detailCards: [
          {
            title: 'As mais paradas',
            rows: lote.ordens.map(o => ({
              label: `${o.id} · ${o.dias}d`,
              value: [o.assunto, o.sede].filter(Boolean).join(' — '),
            })),
          },
        ],
        ctaUrl: url,
        ctaLabel: 'Revisar as OS',
        rodape: 'Nada é encerrado sem você dizer. Cada OS tem Encerrar, Ainda pendente e Ver depois — e dá para desfazer.',
      });

      if (!simular) {
        // Chave por gestora + SEMANA: retry e disparo manual no mesmo dia colidem.
        const semana = `${agora.getUTCFullYear()}-${Math.floor(agora.getTime() / (7 * 86_400_000))}`;
        const chave = chaveDeEnvio(['revisao', lote.gestora.email, semana]);
        const foi = await enviarUmaVez(db, chave, () => gmailSend({
          toEmail: lote.gestora.email,
          subject: `${lote.total} OS paradas há mais de 30 dias`,
          text: [
            `${lote.total} OS sem atividade há mais de 30 dias.`,
            '',
            ...lote.ordens.map(o => `${o.id} (${o.dias}d) — ${o.assunto}`),
            '',
            `Revisar: ${url}`,
          ].join('\n'),
          html,
          ticketId: 'revisao-semanal',
          references: [],
        }), agora);
        if (!foi) continue;
      }
      enviados.push({ para: mascararEmail(lote.gestora.email), total: lote.total, no_email: lote.ordens.length });
    }

    return sendJson(res, 200, { ok: true, simulado: simular, paradas: revisao.paradas, enviados });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    console.error('[mail] falha na revisão semanal', error);
    if (!(error instanceof HttpError)) {
      return sendJson(res, 500, {
        ok: false,
        error: 'Falha ao montar a revisão semanal.',
        motivo: describeOutboxError(error, 'sem detalhe disponível'),
      });
    }
    return sendError(res, error, 'Falha ao montar a revisão semanal.');
  }
}

/**
 * OS TRÊS RESUMOS DA OPERAÇÃO — `?tipo=agenda | sem-confirmacao | fim-do-dia`.
 *
 * Uma rota só porque as três compartilham tudo que é caro: a mesma janela de
 * compromissos, o mesmo catálogo de território e a mesma regra de escopo. Três
 * rotas separadas triplicariam a leitura para responder três recortes do mesmo dado
 * — e a Vercel está em 12/12 funções.
 *
 * ⚠️ Resumo vazio NÃO vira e-mail. Dia sem visita, sem pendência e sem falta é um
 * dia em que está tudo certo, e silêncio é a informação. E-mail que chega todo dia
 * dizendo "nada a relatar" é arquivado sem ler em duas semanas — junto com os que
 * importavam.
 */
async function handleResumoDaOperacao(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }
    await authorizeEmailOutboxWorker(req);

    const tipo = String(req.query?.tipo || '').trim();
    if (!['agenda', 'sem-confirmacao', 'fim-do-dia'].includes(tipo)) {
      return sendJson(res, 400, { ok: false, error: 'Tipo desconhecido.' });
    }
    const simular = String(req.query?.simular || '') === '1';

    const db = getAdminDb();
    const agora = new Date();
    const baseUrl =
      String(process.env.APP_BASE_URL || '').trim() ||
      String(process.env.PUBLIC_APP_URL || '').trim() ||
      'https://serv3.vercel.app';

    // Janela de 48h nos compromissos — a cota cobra por documento devolvido.
    const janela = 24 * 3_600_000;
    const commitments = (
      await db
        .collection('commitments')
        .where('startAt', '>=', new Date(agora.getTime() - janela))
        .where('startAt', '<=', new Date(agora.getTime() + janela))
        .get()
    ).docs.map(d => ({
      id: d.id,
      ...d.data(),
      startAt: toDateOrNull(d.data()?.startAt),
      confirmedAt: toDateOrNull(d.data()?.confirmedAt),
    }));

    // As OS só são lidas por quem precisa delas: o resumo de sem-confirmação é só
    // sobre visitas, e ler a coleção de OS ali seria desperdício diário.
    const precisaDeOs = tipo === 'agenda' || tipo === 'fim-do-dia';
    const tickets = precisaDeOs
      ? (await db.collection('tickets').get()).docs.map(d => ({
          id: d.id,
          ...d.data(),
          updatedAt: toDateOrNull(d.data()?.updatedAt),
          createdAt: toDateOrNull(d.data()?.createdAt),
          nextAction: d.data()?.nextAction
            ? { ...d.data().nextAction, dueAt: toDateOrNull(d.data().nextAction.dueAt) }
            : null,
        }))
      : [];

    const territorio = await readTerritoryCatalog(db);
    const todos = (await db.collection('users').where('status', '==', 'Ativo').get()).docs.map(d => ({
      id: d.id,
      ...d.data(),
    }));

    // O fim do dia vai só ao Admin (era Diretor + Admin; o Diretor saiu em 04/12/2026);
    // os outros dois são de quem toca a operação.
    const destinatarios = todos.filter(u =>
      tipo === 'fim-do-dia' ? u.role === 'Admin' : u.role === 'Gestor' || u.role === 'Admin'
    );

    const modoAtual = lerConfiguracao(process.env);
    const enviados = [];
    const naoEntregues = [];
    for (const pessoa of destinatarios) {
      const minhasVisitas = commitments.filter(c => {
        // Com as OS carregadas, vale a regra fina do sistema. Sem elas (o caso do
        // "sem confirmação", que não lê OS de propósito), vale o recorte por sede E
        // REGIÃO — só por sede deixava de fora justamente a gestora que toca uma
        // operação inteira, que é quem mais precisa deste resumo.
        const doEscopoFino = (c.ticketIds || []).some(id => {
          const t = tickets.find(x => x.id === String(id));
          return t ? canUserAccessTicket(pessoa, t, territorio.regions, territorio.sites) : false;
        });
        if (doEscopoFino) return true;

        const siteId = String(c.siteId || c.sede || '');
        const regiao = territorio.sites?.find?.(s => String(s?.id || '') === siteId)?.regionId || null;
        return cobreASede(pessoa, { siteId, regiao }, territorio);
      });
      const minhasOs = tickets.filter(t => canUserAccessTicket(pessoa, t, territorio.regions, territorio.sites));

      let corpo = null;
      let titulo = '';
      let cartoes = [];

      if (tipo === 'agenda') {
        const r = resumoDaAgenda({ commitments: minhasVisitas, tickets: minhasOs, now: agora });
        if (r.vazio) continue;
        titulo = `Hoje na sua operação — ${r.visitas.length} ${r.visitas.length === 1 ? 'visita' : 'visitas'}`;
        corpo = r.vencidas.length > 0 ? `${r.vencidas.length} já passaram do prazo.` : 'Nada vencido até agora.';
        cartoes = [
          r.visitas.length > 0 && {
            title: 'Marcado para hoje',
            rows: r.visitas.map(v => ({ label: `${v.hora} · ${v.sede}`, value: `${v.fornecedor} — ${v.ordens.join(', ')}` })),
          },
          r.vencidas.length > 0 && {
            title: 'Já venceu',
            rows: r.vencidas.map(v => ({ label: v.id, value: v.oQue || v.assunto })),
          },
        ].filter(Boolean);
      } else if (tipo === 'sem-confirmacao') {
        const r = resumoSemConfirmacao({ commitments: minhasVisitas, now: agora });
        if (r.vazio) continue;
        titulo = `${r.visitas.length} ${r.visitas.length === 1 ? 'visita sem confirmação' : 'visitas sem confirmação'}`;
        // O texto diz o que o estado significa: sem isto, "sem confirmação" é lido
        // como falta, e a cobrança sai contra fornecedor que talvez tenha ido.
        corpo = 'A sede ainda não respondeu. Isto não é falta — é ausência de resposta.';
        cartoes = [
          {
            title: 'Sem resposta da sede',
            rows: r.visitas.map(v => ({ label: `${v.hora} · ${v.sede}`, value: `${v.fornecedor} — ${v.ordens.join(', ')}` })),
          },
        ];
      } else {
        const r = resumoDoFimDoDia({ commitments: minhasVisitas, tickets: minhasOs, now: agora });
        if (r.vazio) continue;
        titulo = 'Como foi o dia';
        corpo =
          r.pendentesDeDesfecho > 0
            ? `${r.pendentesDeDesfecho} cobrança(s) foram abertas e ainda não têm desfecho registrado.`
            : 'Toda cobrança aberta hoje já tem desfecho registrado.';
        cartoes = [
          {
            title: 'O dia',
            rows: [
              { label: 'Faltas confirmadas', value: String(r.faltas.length) },
              // Só cobrança com desfecho. Abrir o WhatsApp não é cobrar — inflar
              // este número tornaria inútil a métrica que protege quem cobrou.
              { label: 'Cobranças concluídas', value: String(r.cobrancas) },
              { label: 'Sem confirmação', value: String(r.semConfirmacao) },
              // Prazo furado por terceiro é trabalho pendente: se sumisse daqui, o
              // número da diretoria cairia sem nada ter melhorado.
              { label: 'Impedidas (prazo furado)', value: String(r.impedidas) },
              // Visita que aconteceu e ninguém disse o que saiu dela. É o oposto do
              // painel verde: presença registrada não é manutenção feita.
              ...(r.faltasSemDono > 0
                ? [{
                    label: 'Faltas sem responsável configurado',
                    value: `${r.faltasSemDono} — corrigir o cadastro da sede`,
                  }]
                : []),
              {
                label: 'Desfecho não registrado',
                value: r.desfechosVencidos > 0
                  ? `${r.desfechosPendentes} (${r.desfechosVencidos} fora do prazo)`
                  : String(r.desfechosPendentes),
              },
              {
                label: 'OS sem próxima ação',
                value: r.diasDaMaisAntiga !== null ? `${r.semProximaAcao} (a mais antiga há ${r.diasDaMaisAntiga} dias)` : String(r.semProximaAcao),
              },
            ],
          },
          r.faltas.length > 0 && {
            title: 'Quem não apareceu',
            rows: r.faltas.map(f => ({ label: f.sede, value: `${f.fornecedor} — ${f.ordens.join(', ')}` })),
          },
        ].filter(Boolean);
      }

      const { html } = buildNoticeEmailTemplate({
        eyebrow: tipo === 'fim-do-dia' ? 'Fim do dia' : tipo === 'agenda' ? 'Agenda do dia' : 'Sem confirmação',
        title: titulo,
        subtitle: pessoa.name ? `Para ${pessoa.name}` : '',
        bodyText: corpo,
        detailCards: cartoes,
        ctaUrl: `${baseUrl}/?view=home`,
        ctaLabel: 'Abrir a agenda',
      });

      if (!simular) {
        // 11h30 e 16h30 são DUAS janelas do mesmo tipo no mesmo dia, então a hora
        // entra na chave — senão o resumo da tarde seria engolido como duplicata.
        const janela = tipo === 'sem-confirmacao' ? new Date(agora).getUTCHours() : 'dia';
        const chave = chaveDeEnvio(['resumo', tipo, pessoa.email, diaEmFortaleza(agora), janela]);
        const foi = await enviarUmaVez(db, chave, () =>
          gmailSend({
            toEmail: pessoa.email,
            subject: titulo,
            text: `${titulo}\n\n${corpo}\n\n${baseUrl}/?view=home`,
            html,
            ticketId: `resumo-${tipo}`,
            references: [],
          }), agora);
        if (!foi) {
          naoEntregues.push({ para: mascararEmail(pessoa.email), titulo, motivo: modoAtual.modo });
          continue;
        }
      }
      enviados.push({ para: mascararEmail(pessoa.email), titulo });
    }

    return sendJson(res, 200, { ok: true, tipo, simulado: simular, modoDeEnvio: modoAtual.modo, enviados, naoEntregues });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    console.error('[mail] falha no resumo da operação', error);
    if (!(error instanceof HttpError)) {
      return sendJson(res, 500, {
        ok: false,
        error: 'Falha ao montar o resumo.',
        motivo: describeOutboxError(error, 'sem detalhe disponível'),
      });
    }
    return sendError(res, error, 'Falha ao montar o resumo.');
  }
}

/**
 * AS OS MARCADAS COM RISCO DE GOTEIRA — a leitura. A decisão de quais entram
 * (etapa aberta, sede do aviso) é de `selecionarPontosDeGoteira`, em
 * `_lib/rainAlert.js` — sem Firestore, para dar para testar sem o emulador.
 *
 * ⚠️ IGUALDADE SIMPLES, sem índice composto: `waterIssue == true` sozinho não
 * precisa de nada declarado em `firestore.indexes.json`.
 *
 * O campo é o mesmo que a Gestão liga/desliga na coluna de chuva e a Caixa de
 * Entrada no painel rápido — um só lugar decide "esta OS entra na lista", e aqui só
 * se lê o que já foi decidido.
 */
async function listarPontosDeGoteira(db, sede) {
  const snap = await db.collection('tickets').where('waterIssue', '==', true).get();
  return selecionarPontosDeGoteira(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })), sede);
}

async function handleRainAlert(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }
    await authorizeEmailOutboxWorker(req);

    const simular = String(req.query?.simular || '').trim();
    const forcar = String(req.query?.forcar || '') === '1';
    const sede = String(req.query?.sede || '').trim() || null;

    /**
     * `?para=` desvia o teste para um endereço só — mas SÓ em simulação.
     *
     * Existe porque validar a entrega exigia mandar um e-mail de teste para a caixa
     * de quem opera. Com isto, quem está depurando manda para si mesmo.
     *
     * O `simular` é a trava, e ela não é formalidade: sem ela, quem tivesse o
     * CRON_SECRET poderia usar a rota para disparar mensagem com a identidade do
     * Serv3 para qualquer endereço. Preso à simulação, o corpo sai sempre marcado
     * `[TESTE]` e o pior caso é uma mensagem obviamente falsa — não um relay.
     */
    const paraDeTeste = simular ? String(req.query?.para || '').trim() : '';
    if (paraDeTeste && !/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(paraDeTeste)) {
      return sendJson(res, 400, { ok: false, error: 'O parâmetro `para` não é um e-mail válido.' });
    }

    // Uma fonte fora do ar não pode derrubar a outra: cada uma cai para vazio e o
    // `avaliarChuva` resolve com o que sobrou.
    const [lista, metar] = await Promise.all([
      fetchCemaden({}).catch(() => []),
      fetchMetar({}).catch(() => null),
    ]);

    const now = new Date();
    const real = avaliarChuva({ lista, metar, sede, now });
    const sinal = simular ? sinalSimulado(real, simular) : real;

    const db = getAdminDb();
    const ref = db.collection('config').doc(RAIN_STATE_DOC);
    const snap = await ref.get();
    const estado = snap.exists ? snap.data() || {} : {};
    const chave = sede || 'FORTALEZA';
    const anterior = estado[chave]?.state || null;
    const transicao = detectRainTransition(anterior, sinal.state);

    let enviado = false;
    let origemDosDestinos = 'nao-consultado';
    let destinos = [];
    // `null` = não tinha o que tentar (canal não configurado neste ambiente).
    // `true`/`false` só depois de uma tentativa real de envio.
    let discordEnviado = null;
    let telegramEnviado = null;
    // Só passa a valer DENTRO do bloco abaixo. Fora dele (nenhuma transição
    // relevante) o estado sempre grava — isto não pode mudar esse caso.
    let nenhumCanalConfigurado = false;
    if (transicao === 'comecou' || forcar) {
      /**
       * A LISTA SÓ É LIDA QUANDO VAI SAIR AVISO.
       *
       * A rota roda o dia inteiro e, em 99% dos ciclos, não há transição. Ler o
       * diretório em todos custaria centenas de leituras por dia na cota do Spark
       * para responder uma pergunta que não foi feita.
       *
       * O preço: destinatário mal configurado só aparece no dia em que chove. É o
       * mesmo dia em que ele importa, e o log da execução diz o motivo por extenso.
       */
      let cadastroDosDestinos = new Map();
      if (paraDeTeste) {
        destinos = [paraDeTeste];
        origemDosDestinos = 'teste';
      } else {
        const pessoas = await db.collection('users').get();
        const escolha = destinatariosDoAviso(
          pessoas.docs.map(doc => doc.data() || {}),
          process.env.RAIN_ALERT_TO
        );
        destinos = escolha.destinos;
        origemDosDestinos = escolha.origem;
        cadastroDosDestinos = escolha.pessoas;
      }

      const quando = now.toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' });
      const goteiras = await listarPontosDeGoteira(db, sede);

      /**
       * O AVISO É RECORTADO PELO TERRITÓRIO DE QUEM RECEBE.
       *
       * ⚠️ Antes havia UM corpo para todos. Medido em produção em 10/09/2026: 10
       * marcados, 7 pontos de goteira em 6 sedes, e 7 dos 10 são Gestores que
       * respondem por 3 ou 4 deles. Quem cuida do Eusébio recebia a goteira do SUL1
       * de madrugada.
       *
       * O território sai do MESMO `canUserAccessTicket` que decide o que a pessoa
       * abre na tela: um aviso que mostra OS que ela não consegue abrir é um convite
       * a procurar uma OS que, para ela, não existe.
       *
       * O catálogo só é lido aqui dentro — quando o aviso vai de fato sair —, pela
       * mesma razão que a lista de destinatários: a rota roda o dia inteiro e em 99%
       * dos ciclos não há transição.
       */
      const territorioDoAviso = cadastroDosDestinos.size > 0
        ? await readTerritoryCatalog(db)
        : { regions: [], sites: [] };
      const porDestinatario = goteirasPorDestinatario(
        destinos,
        cadastroDosDestinos,
        goteiras,
        (pessoa, goteira) => canUserAccessTicket(
          pessoa,
          { id: goteira.id, sede: goteira.sede, siteId: goteira.siteId, regionId: goteira.regionId },
          territorioDoAviso.regions,
          territorioDoAviso.sites
        )
      );

      /**
       * UMA CHAVE POR DESTINATÁRIO, e um envio por vez.
       *
       * A chave já incluía o destino, então cada pessoa tem a sua idempotência: se o
       * Gmail recusar a caixa de uma, as outras continuam recebendo, e a repetição da
       * execução seguinte não duplica para quem já recebeu.
       *
       * ⚠️ SEM DESTINO NÃO É MAIS ERRO DE ROTA. Antes, zero destinatário de e-mail
       * encerrava a requisição inteira com 200 antecipado — e agora Discord e
       * Telegram são canais ÚNICOS, independentes de alguém ter marcado a caixinha
       * `avisoDeChuva`: precisam ter a chance de sair mesmo com `destinos` vazio.
       */
      if (destinos.length === 0) {
        origemDosDestinos = origemDosDestinos === 'nao-consultado' ? 'ninguem-marcado' : origemDosDestinos;
      } else {
        for (const destino of destinos) {
          // Um corpo POR PESSOA: a lista de goteiras é a dela. O resto do aviso — o
          // sinal de chuva, as duas fontes, o horário — é o mesmo para todos.
          const email = montarEmail(sinal, quando, sede, porDestinatario.get(destino) || []);
          const chaveEmail = chaveDeEnvio(['chuva', destino, sede || 'cidade', quando]);
          const saiu = await enviarUmaVez(db, chaveEmail, () => gmailSend({
            toEmail: destino,
            subject: email.subject,
            text: email.text,
            html: email.html,
            ticketId: sinal.simulado ? 'aviso-chuva-teste' : 'aviso-chuva',
            references: [],
          }), now);
          if (saiu) enviado = true;
        }
      }

      /**
       * DISCORD E TELEGRAM — CANAL ÚNICO, EM PARALELO AO E-MAIL.
       *
       * Mesma mensagem do e-mail (`montarMensagemDeChat`, `_lib/rainAlert.js`), sem
       * segunda decisão de conteúdo. Sem controle por pessoa: quem está no
       * canal/grupo vê, do jeito que um webhook e um bot funcionam — não há
       * equivalente de `avisoDeChuva` por usuário aqui.
       *
       * ⚠️ E POR ISSO ESTES DOIS NÃO SÃO RECORTADOS POR TERRITÓRIO, enquanto o e-mail
       * passou a ser. Não é esquecimento: um webhook não tem destinatário para
       * consultar. Quem entra no canal vê a lista inteira — decisão de quem
       * administra o canal, não do código. Hoje nenhum dos dois está configurado em
       * produção; se forem, é isto que vale.
       *
       * Cada canal só tenta se as suas próprias variáveis estiverem configuradas —
       * um ambiente pode ter só e-mail, só um dos dois, ou os três juntos.
       */
      const avisoCompleto = montarEmail(sinal, quando, sede, goteiras);
      const webhookDiscord = process.env.RAIN_ALERT_DISCORD_WEBHOOK_URL;
      if (webhookDiscord) {
        const chaveDiscord = chaveDeEnvio(['chuva', 'discord', sede || 'cidade', quando]);
        const texto = montarMensagemDeChat(avisoCompleto, LIMITE_MENSAGEM_DISCORD);
        discordEnviado = await enviarUmaVez(db, chaveDiscord, () => enviarParaDiscord(webhookDiscord, texto), now);
        if (discordEnviado) enviado = true;
      }

      const telegramToken = process.env.RAIN_ALERT_TELEGRAM_BOT_TOKEN;
      const telegramChatId = process.env.RAIN_ALERT_TELEGRAM_CHAT_ID;
      if (telegramToken && telegramChatId) {
        const chaveTelegram = chaveDeEnvio(['chuva', 'telegram', sede || 'cidade', quando]);
        const texto = montarMensagemDeChat(avisoCompleto, LIMITE_MENSAGEM_TELEGRAM);
        telegramEnviado = await enviarUmaVez(db, chaveTelegram, () => enviarParaTelegram(telegramToken, telegramChatId, texto), now);
        if (telegramEnviado) enviado = true;
      }

      /**
       * SE NENHUM CANAL TINHA PARA ONDE MANDAR, O CICLO NÃO CONTA.
       *
       * Antes, zero destinatário de e-mail encerrava a rota mais cedo e deixava o
       * estado sem gravar — de propósito, para a próxima execução ver a mesma
       * transição "começou" e tentar de novo, em vez de aceitar em silêncio que
       * ninguém foi avisado. Generalizado para os três: se e-mail, Discord E
       * Telegram estavam todos vazios/desconfigurados, continua sem gravar.
       */
      nenhumCanalConfigurado = destinos.length === 0 && !webhookDiscord && !(telegramToken && telegramChatId);
    }

    // Grava DEPOIS de enviar: se o envio falhar, o estado não avança e a próxima
    // execução tenta de novo. O contrário perderia o aviso em silêncio.
    const paraGuardar = stateToPersist(anterior, sinal.state);
    if (!nenhumCanalConfigurado && paraGuardar && paraGuardar !== anterior) {
      await ref.set({ [chave]: { state: paraGuardar, at: now } }, { merge: true });
    }

    return sendJson(res, 200, {
      ok: true,
      enviado,
      // Sem isto, um teste que "deu certo" não dizia PARA ONDE foi — e o `?para=`
      // existe justamente para desviar o destino. Agora diz também DE ONDE saiu a
      // lista: `cadastro` é o normal, `ambiente` avisa que ninguém marcou a caixinha
      // e a rede de segurança está segurando o aviso sozinha.
      destino: destinos.length ? destinos.map(mascararEmail).join(', ') : null,
      origemDosDestinos,
      // `null` = canal não configurado neste ambiente; `true`/`false` = tentou e o
      // resultado. As três formas são visíveis de propósito — "não configurado" e
      // "configurado mas não enviou" são diagnósticos diferentes.
      discord: discordEnviado,
      telegram: telegramEnviado,
      nenhumCanalConfigurado,
      estado: { anterior, agora: sinal.state, transicao },
      fontes: sinal.fontes,
      simulado: Boolean(sinal.simulado),
    });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    console.error('[mail] falha no aviso de chuva', error);
    // `sendError` preserva o status do HttpError: sem isto, credencial errada vira
    // 500 e o log do Actions diz "erro interno" quando o problema é o segredo. Foi
    // exatamente o que atrapalhou o diagnóstico da fila de e-mail.
    //
    // Mas para erro que NÃO é HttpError — o caso de o Gmail recusar — o `sendError`
    // devolve só o texto genérico, e a mesma cegueira dos 213 se repetia aqui: o
    // teste `?simular=chovendo` respondia "Falha ao avaliar a chuva." e não dizia
    // se o problema era credencial, rede ou montagem da mensagem. O motivo entra
    // na resposta porque esta rota é a ferramenta de diagnóstico de quem opera.
    if (!(error instanceof HttpError)) {
      return sendJson(res, 500, {
        ok: false,
        error: 'Falha ao avaliar a chuva.',
        motivo: describeOutboxError(error, 'sem detalhe disponível'),
      });
    }
    return sendError(res, error, 'Falha ao avaliar a chuva.');
  }
}

/**
 * DIAGNÓSTICO DA ENTREGA — responde "por que o e-mail não sai?".
 *
 * Motivo de existir: a fila acumulou 213 itens mortos e o campo do motivo dizia
 * "[object Object]". O conserto do texto ajuda a PRÓXIMA falha; esta rota responde
 * sobre a atual, sem esperar a próxima tentativa e sem enviar nada.
 *
 * Protegida pelo mesmo CRON_SECRET das outras rotas automatizadas, e devolve só
 * diagnóstico: presença de variável (nome e sim/não), nunca valor.
 *
 *   curl -X POST "https://<dominio>/api/mail?route=email-diagnose" \
 *        -H "Authorization: Bearer $CRON_SECRET"
 */
async function handleEmailDiagnose(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }
    await authorizeEmailOutboxWorker(req);

    const credencial = await gmailCheckCredential();

    const modo = lerConfiguracao(process.env);

    return sendJson(res, 200, {
      ok: true,
      credencialDoGmail: credencial,
      // A torneira do deploy escuro, em texto claro. Quem opera precisa VER em que
      // modo o sistema está sem adivinhar pela ausência de e-mail — "não chegou"
      // tem causas demais para ser diagnosticado por dedução.
      modoDeEnvio: {
        modo: modo.modo,
        sombraConfigurada: Boolean(modo.sombraPara),
        tiposDesligados: modo.desligados,
      },
      envio: {
        // Desde 02/12/2026 o worker entrega no próprio processo: não há mais URL
        // interna a diagnosticar (era a hipótese da proteção de deployment).
        despachoDoWorker: 'no-processo',
        cronSecretPresente: Boolean(process.env.CRON_SECRET),
        destinatarioDoAvisoDeChuva: Boolean(process.env.RAIN_ALERT_TO),
        avisoDeChuvaNoDiscord: Boolean(process.env.RAIN_ALERT_DISCORD_WEBHOOK_URL),
        avisoDeChuvaNoTelegram: Boolean(process.env.RAIN_ALERT_TELEGRAM_BOT_TOKEN && process.env.RAIN_ALERT_TELEGRAM_CHAT_ID),
      },
    });
  } catch (error) {
    return sendError(res, error, 'Falha ao diagnosticar a entrega de e-mail.');
  }
}

async function handleEmailOutboxWorker(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }
    await authorizeEmailOutboxWorker(req);
    const result = await processEmailOutboxBatch({
      db: getAdminDb(),
      dispatch: dispatchAutomatedOutboxItem,
      batchSize: 8,
    });
    return sendJson(res, 200, result);
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    console.error('[mail] falha no worker da outbox', error);
    // Idem: recusa de credencial precisa chegar como 401/403 no log do Actions. Com
    // o 500 genérico, 10 dias de fila parada não disseram qual era o problema.
    return sendError(res, error, 'Falha ao processar a fila de e-mails.');
  }
}

async function handleGmailSync(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }

    // Gestor entra junto com Admin: o InboxView dispara este sync sozinho (a cada
    // ~60s, para Admin E Gestor) e o backend só aceitava Admin — cada Gestor com a
    // inbox aberta enchia o log de recusa. O sync só PUXA e-mail pra dentro, e o
    // reprocess-inbound (mais pesado) já aceita Gestor.
    await authorizeGmailAutomation(req, ['Admin', 'Gestor']);

    const db = getAdminDb();
    const stateRef = getGmailStateRef(db);
    const stateSnap = await stateRef.get();
    const state = stateSnap.exists ? stateSnap.data() : {};
    const seenIds = new Set(Array.isArray(state.seenMessageIds) ? state.seenMessageIds : []);

    const refs = await gmailListRecentInbox(40);
    let processed = 0;
    const newSeen = [...seenIds];

    for (const ref of refs) {
      if (!ref.id || seenIds.has(ref.id)) continue;
      const result = await processGmailInboundMessageIds(db, [ref.id], 'gmail-api-sync');
      processed += result.processed;
      // Só marca como vista quando NÃO falhou: falha transitória (429/hiccup) é
      // retentada no próximo sync em vez de dropar a mensagem para sempre.
      if (!result.failedIds.includes(ref.id)) {
        newSeen.push(ref.id);
        seenIds.add(ref.id);
      }
    }

    await stateRef.set(
      {
        seenMessageIds: newSeen.slice(-200),
        lastSyncAt: new Date(),
        updatedAt: new Date(),
      },
      { merge: true }
    );

    await logEmailEvent({
      type: 'sync',
      status: 'success',
      provider: 'gmail',
      processed,
    });

    return sendJson(res, 200, { ok: true, processed });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    await logEmailEvent({
      type: 'sync',
      status: 'error',
      provider: 'gmail',
      error: error.message || 'Falha no sync do Gmail.',
    });
    return sendJson(res, 400, { ok: false, error: error.message || 'Falha no sync do Gmail.' });
  }
}

async function reprocessInboundWindow(db, sinceDate) {
  const counters = {
    scanned: 0,
    processed: 0,
    ticketsUpdated: 0,
    historyRecovered: 0,
    threadRecovered: 0,
  };

  let query = db
    .collection('ticketInbound')
    .where('createdAt', '>=', sinceDate)
    .orderBy('createdAt', 'asc')
    .limit(200);

  while (true) {
    const snap = await query.get();
    if (snap.empty) break;

    for (const doc of snap.docs) {
      counters.scanned += 1;
      const inbound = doc.data() || {};
      const ticketId = String(
        inbound.ticketId ||
        parseTicketId(inbound.subject) ||
        parseTicketId(inbound.text) ||
        ''
      )
        .trim()
        .toUpperCase();
      if (!ticketId) continue;

      const ticketRef = db.collection('tickets').doc(ticketId);
      const ticketSnap = await ticketRef.get();
      if (!ticketSnap.exists) continue;

      const ticketData = ticketSnap.data() || {};
      const ticketPatch = {};
      const resolvedSite = await resolveSiteFromSubject(db, inbound.subject || '');
      if (resolvedSite) {
        const { site, region } = resolvedSite;
        if (site?.id && site.id !== ticketData.siteId) ticketPatch.siteId = site.id;
        if (site?.code && site.code !== ticketData.sede) ticketPatch.sede = site.code;
        if (region?.id && region.id !== ticketData.regionId) ticketPatch.regionId = region.id;
        if (region?.name && region.name !== ticketData.region) ticketPatch.region = region.name;
      }
      if (Object.keys(ticketPatch).length > 0) {
        ticketPatch.updatedAt = new Date();
        await ticketRef.set(ticketPatch, { merge: true });
        counters.ticketsUpdated += 1;
      }

      const threadRef = db.collection('emailThreads').doc(ticketId);
      const createdAt = toDateOrNull(inbound.createdAt) || new Date();
      await threadRef.set(
        {
          ticketId,
          subject: repairMojibake(String(inbound.subject || ticketData.subject || '')),
          updatedAt: new Date(),
          lastInboundAt: createdAt,
        },
        { merge: true }
      );

      const messageId = String(inbound.messageId || '').trim();
      if (messageId) {
        const existingMessage = await threadRef
          .collection('messages')
          .where('messageId', '==', messageId)
          .limit(1)
          .get();
        if (existingMessage.empty) {
          await threadRef.collection('messages').add({
            direction: 'inbound',
            fromEmail: inbound.fromEmail || null,
            toEmail: inbound.toEmail || null,
            subject: inbound.subject || '',
            text: inbound.text || null,
            html: inbound.html || null,
            messageId,
            inReplyTo: inbound.inReplyTo || null,
            references: Array.isArray(inbound.references) ? inbound.references : [],
            provider: 'gmail',
            attachments: Array.isArray(inbound.attachments) ? inbound.attachments : [],
            createdAt,
          });
          counters.threadRecovered += 1;
        }
      }

      const historyEntry = buildInboundHistoryEntry(
        {
          from: inbound.from || inbound.fromEmail || ticketData.requesterEmail || '',
          text: inbound.text || '',
          html: inbound.html || '',
          messageId: inbound.messageId || doc.id,
          internalDate: createdAt,
        },
        // ⚠️ A MESMA REGRA DO RECEBIMENTO (`appendInboundMessageToTicketHistory`): só o
        // solicitante, e sem encaminhamento, sai na página pública. Antes tudo o que
        // a recuperação acrescentava era público — inclusive fornecedor e colega, e o
        // encaminhamento que o recebimento escondeu (seguranca, 04/12/2026).
        {
          visibility:
            firstEmail(inbound.fromEmail) &&
            normalizeKey(firstEmail(inbound.fromEmail)) === normalizeKey(firstEmail(ticketData.requesterEmail)) &&
            !ehEncaminhamento(inbound)
              ? 'public'
              : 'internal',
        }
      );
      // Atômico: relê o histórico fresco DENTRO da transação. Antes lia o
      // snapshot stale `ticketData` e escrevia sem transação — race com edição
      // concorrente do painel/inbound podia clobberar entradas.
      if (await appendTicketHistory(db, ticketRef, [historyEntry])) {
        counters.historyRecovered += 1;
      }

      counters.processed += 1;
    }

    if (snap.size < 200) break;
    const last = snap.docs[snap.docs.length - 1];
    query = db
      .collection('ticketInbound')
      .where('createdAt', '>=', sinceDate)
      .orderBy('createdAt', 'asc')
      .startAfter(last)
      .limit(200);
  }

  return counters;
}

async function handleReprocessInbound(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }

    // SÓ Admin: reprocessar reescreve sede, thread e histórico de VÁRIOS tickets
    // numa janela de até 60 dias. Gestor e Diretor tinham acesso, o que contraria
    // a segregação adotada no resto do sistema.
    const actingUser = await requireUserWithRoles(req, ['Admin']);
    const body = await readJsonBody(req);
    const daysRaw = Number(body?.days || 30);
    const days = Number.isFinite(daysRaw) ? Math.min(60, Math.max(1, Math.floor(daysRaw))) : 30;
    const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const db = getAdminDb();

    const result = await reprocessInboundWindow(db, sinceDate);
    await logEmailEvent({
      type: 'sync',
      status: 'success',
      provider: 'gmail',
      action: 'reprocess-inbound',
      processed: result.processed,
      windowDays: days,
    });
    // Trilha permanente: QUEM disparou, sobre QUAL janela e com que RESULTADO.
    // O logEmailEvent acima é operacional (e tem TTL de 90 dias); uma operação
    // que reescreve histórico de várias OS precisa sobreviver a isso.
    await writeAuditLog({
      actor: actingUser?.name || actingUser?.email || 'Admin',
      action: 'mail.reprocess-inbound',
      entity: 'mail',
      entityId: 'inbound-window',
      before: { windowDays: days, since: sinceDate.toISOString() },
      after: result,
    });

    return sendJson(res, 200, {
      ok: true,
      idempotent: true,
      windowDays: days,
      since: sinceDate.toISOString(),
      result,
    });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    await logEmailEvent({
      type: 'sync',
      status: 'error',
      provider: 'gmail',
      action: 'reprocess-inbound',
      error: error.message || 'Falha no reprocessamento inbound.',
    });
    // Antes: 400 para QUALQUER erro, o que transformava o 403 de permissão (e o
    // 401 de sessão ausente) em "requisição inválida" — indistinguíveis para o
    // cliente. sendError preserva o status do HttpError.
    return sendError(res, error, 'Falha no reprocessamento inbound.');
  }
}

// Aceita SÓ anexos do Storage da própria OS: `attachments/tickets/<pasta>/<ticketId>/...`.
// Sem esta checagem, `path` livre baixaria qualquer objeto do bucket (contratos de
// outra sede) e o antigo fallback `fetch(url)` permitia SSRF — ambos disparáveis
// antes mesmo da autenticação. O fallback por URL foi removido de propósito.
//
// ⚠️ E MAIS DUAS TRAVAS (F2.2a, seguranca M2). Estar na pasta da OS não bastava:
//  - o PAPEL de quem envia tem de ler aquela pasta (`canRoleReadAttachmentPath`, a mesma
//    matriz do download) — senão o Diretor (papel aposentado em 04/12/2026) recebia por
//    e-mail o comprovante de pagamento que o download recusa. Sem quem envie (o cron, o
//    formulário público) não há papel a conferir: o caminho e a referência seguram;
//  - o arquivo tem de estar GRAVADO na OS (documento, compras ou histórico — a mesma busca
//    do download). Um arquivo subido e nunca registrado não sai anexado.
// O que falhar sai do e-mail, e fica registrado (`email.anexo.descartado`).
async function resolveOutboundAttachments(attachments, ticketId, { papel = null, ator = null, ticketRef = null, ticketData = null } = {}) {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];

  const filtered = attachments.slice(0, MAX_ATTACHMENTS);
  const bucket = getStorage().bucket();
  const results = [];
  const buscar = ticketRef ? buscadorDeReferencia(ticketRef, ticketData) : async () => null;
  const descartar = async (path, motivo) => {
    console.error('[mail] anexo de saída descartado', { ticketId, path, motivo, papel });
    await writeAuditLog({
      actor: ator || 'sistema',
      action: 'email.anexo.descartado',
      entity: 'ticket',
      entityId: ticketId,
      before: { path, motivo, papel },
      after: null,
    });
  };

  for (const attachment of filtered) {
    const path = String(attachment?.path || '').trim();
    const filename = String(attachment?.name || attachment?.filename || 'anexo').trim() || 'anexo';
    const mimeType = String(attachment?.contentType || attachment?.mimeType || 'application/octet-stream').trim() || 'application/octet-stream';
    let buffer = null;

    if (!isAttachmentPathInTicketScope(path, ticketId)) {
      console.error('[mail] anexo de saída recusado: path fora do escopo da OS', { ticketId, path });
      continue;
    }
    if (papel !== null && !canRoleReadAttachmentPath(papel, path)) {
      await descartar(path, 'papel');
      continue;
    }
    if (!(await buscar({ path, driveFileId: null }))) {
      await descartar(path, 'sem-referencia');
      continue;
    }

    try {
      const [downloaded] = await bucket.file(path).download();
      buffer = downloaded;
    } catch (error) {
      console.error('[mail] falha ao baixar anexo do Storage para reenvio', error);
      buffer = null;
    }

    if (!buffer) continue;
    if (buffer.length > MAX_ATTACHMENT_SIZE) continue;

    results.push({
      filename,
      mimeType,
      size: buffer.length,
      buffer,
    });
  }

  return results;
}

async function handleGmailWatch(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }

    await authorizeGmailAutomation(req);

    const watch = await gmailStartWatch({
      topicName: process.env.GMAIL_PUBSUB_TOPIC_NAME,
    });

    const db = getAdminDb();
    await getGmailStateRef(db).set(
      {
        watchHistoryId: watch.historyId || null,
        lastHistoryId: watch.historyId || null,
        watchExpiration: watch.expiration ? new Date(Number(watch.expiration)) : null,
        lastWatchRenewedAt: new Date(),
        updatedAt: new Date(),
      },
      { merge: true }
    );

    await logEmailEvent({
      type: 'sync',
      status: 'success',
      provider: 'gmail',
      action: 'watch-renew',
      historyId: watch.historyId || null,
    });

    return sendJson(res, 200, {
      ok: true,
      historyId: watch.historyId || null,
      expiration: watch.expiration || null,
    });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    await logEmailEvent({
      type: 'sync',
      status: 'error',
      provider: 'gmail',
      action: 'watch-renew',
      error: error.message || 'Falha ao renovar watch do Gmail.',
    });
    return sendJson(res, 400, { ok: false, error: error.message || 'Falha ao renovar watch do Gmail.' });
  }
}

async function handleGmailPush(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    }

    await authorizeGmailAutomation(req, ['Admin'], { aceitaSegredoNaUrl: true });

    const body = await readJsonBody(req);
    const envelope = body?.message;
    const payload = decodePubSubPayload(envelope?.data);

    if (!payload?.historyId) {
      return sendJson(res, 200, { ok: true, skipped: 'empty-push' });
    }

    const db = getAdminDb();
    const stateRef = getGmailStateRef(db);
    const stateSnap = await stateRef.get();
    const state = stateSnap.exists ? stateSnap.data() : {};
    const previousHistoryId = state.lastHistoryId || state.watchHistoryId || null;
    const nextHistoryId = String(payload.historyId);

    if (!previousHistoryId) {
      await stateRef.set(
        {
          lastHistoryId: nextHistoryId,
          lastPushAt: new Date(),
          updatedAt: new Date(),
        },
        { merge: true }
      );

      return sendJson(res, 200, { ok: true, bootstrap: true, processed: 0, historyId: nextHistoryId });
    }

    let processed = 0;

    try {
      const historyResult = await gmailListHistory({
        startHistoryId: previousHistoryId,
      });

      const messageIds = [
        ...new Set(
          historyResult.history.flatMap(item =>
            (item.messagesAdded || [])
              .map(entry => entry?.message?.id)
              .filter(Boolean)
          )
        ),
      ];

      // Push avança o historyId mesmo com falha por-mensagem: uma msg que falha aqui
      // NÃO entra em seenMessageIds (só o sync o gerencia), então o próximo sync a
      // repega e retenta — sem bloquear o avanço do push nem dropar a mensagem.
      ({ processed } = await processGmailInboundMessageIds(db, messageIds, 'gmail-api-push'));

      await stateRef.set(
        {
          lastHistoryId: String(historyResult.historyId || nextHistoryId),
          lastPushAt: new Date(),
          updatedAt: new Date(),
        },
        { merge: true }
      );
    } catch (error) {
      if (error?.code !== 404) throw error;

      const refs = await gmailListRecentInbox(20);
      processed = await processGmailInboundMessageIds(
        db,
        refs.map(item => item.id).filter(Boolean),
        'gmail-api-push-recovery'
      );

      await stateRef.set(
        {
          lastHistoryId: nextHistoryId,
          lastPushAt: new Date(),
          updatedAt: new Date(),
        },
        { merge: true }
      );
    }

    await logEmailEvent({
      type: 'sync',
      status: 'success',
      provider: 'gmail',
      action: 'push',
      processed,
    });

    return sendJson(res, 200, { ok: true, processed, historyId: nextHistoryId });
  } catch (error) {
    if (ehRecusaDeAcesso(error)) return recusarSemRegistrarMotivo(req, res, error);
    await logEmailEvent({
      type: 'sync',
      status: 'error',
      provider: 'gmail',
      action: 'push',
      error: error.message || 'Falha no push do Gmail.',
    });
    return sendJson(res, 400, { ok: false, error: error.message || 'Falha no push do Gmail.' });
  }
}


/**
 * COLETOR DE RESPOSTA — um `res` de mentira, para chamar um handler sem rede.
 *
 * Os handlers escrevem direto no `res` (`sendJson` mexe em `statusCode`,
 * `setHeader` e `end`). Para encadear quatro deles numa execução só, cada um
 * precisa do seu próprio destino de escrita.
 */
function coletorDeResposta() {
  let corpo = '';
  return {
    statusCode: 200,
    setHeader() {},
    end(texto) {
      corpo = String(texto ?? '');
    },
    lerCorpo() {
      if (!corpo) return {};
      try {
        return JSON.parse(corpo);
      } catch {
        return { bruto: corpo.slice(0, 200) };
      }
    },
  };
}

/**
 * O CICLO OPERACIONAL NUMA CHAMADA SÓ.
 *
 * Existe para um agendador EXTERNO poder disparar tudo com UMA url. O agendador do
 * GitHub é best-effort: medido em 24/08, pedindo uma a cada 5 minutos ele entregou
 * uma a cada ~40 minutos (11:40, 12:21, 12:59, 13:40). Quatro jobs separados no
 * pinger resolveriam a frequência mas perderiam a ORDEM, que era o ganho de ter
 * unificado: a checagem CRIA o e-mail e a fila o ENVIA logo atrás, na mesma
 * execução, em vez de meia hora depois.
 *
 * A ordem aqui é a mesma do workflow, e pelos mesmos motivos:
 *   1. chuva     — a única em que o minuto conta, e a mais barata;
 *   2. gmail     — a entrada: e-mail que chegou vira OS;
 *   3. checagem  — o que GERA mensagem (pergunta à sede, alerta de falta);
 *   4. outbox    — a fila, que leva junto o que a checagem acabou de criar.
 *
 * ⚠️ CADA ETAPA É ISOLADA. Uma falha não derruba as seguintes — mesma escolha do
 * `continue-on-error` do workflow. Sem isso, o Gmail fora do ar levaria o aviso de
 * chuva e a fila junto, e o remédio ficaria pior que a doença.
 *
 * ⚠️ PRAZO, e quem manda nele é O PINGER, não a Vercel.
 *
 * A Vercel corta a função em 60s (`maxDuration`), mas o agendador externo desiste
 * antes: no cron-job.org o teto do plano gratuito é 30s. Se o ciclo passar disso,
 * ele marca FALHA mesmo com o trabalho tendo sido feito — e, com "desabilitar após
 * muitas falhas" ligado, o job se desliga sozinho. Um alerta falso que derruba o
 * agendador é pior que a lentidão que ele estaria denunciando.
 *
 * Por isso 25s, e não os 45 que caberiam na Vercel. O orçamento é conferido ANTES de
 * começar cada etapa: o que não couber fica para a volta seguinte — declarado na
 * resposta (`pulada: true`) em vez de morrer no meio. Com o ciclo a cada 5 minutos,
 * adiar uma etapa custa pouco; ver o agendador se desligar custa caro.
 *
 * Não protege contra UMA etapa que sozinha estoure o prazo: não há como cancelar no
 * meio. A medição local dá folga — a chuva, a mais lenta, levou 11s.
 *
 * ⚠️ RESPONDE 500 SE ALGUMA ETAPA FALHOU, mesmo tendo feito o resto. É o pinger que
 * lê isso: 2xx para ele é "está tudo bem", e um alerta que não dispara é pior que
 * não ter alerta. O corpo diz o que passou e o que não.
 */
const ETAPAS_DO_CICLO = [
  ['chuva', handleRainAlert],
  ['gmail-sync', handleGmailSync],
  ['checagem-visitas', handleChecagemDasVisitas],
  ['outbox-worker', handleEmailOutboxWorker],
];

const ORCAMENTO_DO_CICLO_MS = 25_000;

/**
 * A ETAPA FALHOU? — e status HTTP NÃO BASTA para responder isso.
 *
 * ⚠️ A primeira versão olhava só o código HTTP, e o primeiro disparo em produção
 * mostrou o furo: a outbox devolveu **200** com `failed: 1` no corpo — um e-mail
 * não entregue ("HTTP 401: Protected deployment") — e o ciclo respondeu
 * `ok: true`. O pinger via verde enquanto e-mail deixava de sair.
 *
 * A rota da fila responde 200 porque ELA funcionou: varreu, tentou, registrou. Quem
 * falhou foi um item. Está certo do ponto de vista dela, e por isso quem agrega
 * precisa ler o corpo, não só o envelope.
 *
 * Os três sinais que contam como falha, e o motivo de cada um:
 *   `ok: false`        — a própria etapa se declarou malsucedida;
 *   `failed > 0`       — item da fila que não entregou (e vai ser retentado);
 *   `deadLettered > 0` — item que esgotou as tentativas: ninguém mais tenta por ele.
 */
function etapaFalhou(etapa) {
  if (etapa.erro) return true;
  if (typeof etapa.status === 'number' && (etapa.status < 200 || etapa.status >= 300)) return true;

  const resposta = etapa.resposta;
  if (!resposta || typeof resposta !== 'object') return false;
  if (resposta.ok === false) return true;
  if (Number(resposta.failed) > 0) return true;
  if (Number(resposta.deadLettered) > 0) return true;
  return false;
}

async function handleCicloOperacional(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
  }

  try {
    await authorizeEmailOutboxWorker(req);
  } catch (error) {
    return sendError(res, error, 'Falha ao autorizar o ciclo.');
  }

  const inicio = Date.now();
  const etapas = [];

  for (const [nome, executar] of ETAPAS_DO_CICLO) {
    const decorrido = Date.now() - inicio;
    if (decorrido > ORCAMENTO_DO_CICLO_MS) {
      etapas.push({ etapa: nome, pulada: true, motivo: 'orcamento-de-tempo' });
      continue;
    }

    const comecou = Date.now();
    const coletor = coletorDeResposta();
    try {
      await executar(req, coletor);
      etapas.push({
        etapa: nome,
        status: coletor.statusCode,
        ms: Date.now() - comecou,
        resposta: coletor.lerCorpo(),
      });
    } catch (error) {
      // O handler estourou antes de escrever no `res`. Registra e segue.
      etapas.push({
        etapa: nome,
        status: error?.statusCode || 500,
        ms: Date.now() - comecou,
        erro: String(error?.message || error).slice(0, 300),
      });
    }
  }

  const falharam = etapas.filter(etapaFalhou).map(e => e.etapa);

  return sendJson(res, falharam.length > 0 ? 500 : 200, {
    ok: falharam.length === 0,
    falharam,
    ms: Date.now() - inicio,
    etapas,
  });
}

export default async function handler(req, res) {
  const route = String(req.query?.route || '').trim().toLowerCase();

  if (route === 'send') return handleSend(req, res);
  if (route === 'health') return handleHealth(req, res);
  if (route === 'dropped-inbound') return handleDroppedInbound(req, res);
  if (route === 'outbox-worker') return handleEmailOutboxWorker(req, res);
  // O ciclo inteiro numa chamada so, para agendador externo. Ver o comentario
  // de `handleCicloOperacional`.
  if (route === 'ciclo') return handleCicloOperacional(req, res);
  if (route === 'rain-alert') return handleRainAlert(req, res);
  if (route === 'agenda-sedes') return handleAgendaDasSedes(req, res);
  if (route === 'checagem-visitas') return handleChecagemDasVisitas(req, res);
  if (route === 'revisao-semanal') return handleRevisaoSemanalEmail(req, res);
  if (route === 'resumo-operacao') return handleResumoDaOperacao(req, res);
  if (route === 'email-diagnose') return handleEmailDiagnose(req, res);
  if (route === 'gmail-sync') return handleGmailSync(req, res);
  if (route === 'reprocess-inbound') return handleReprocessInbound(req, res);
  if (route === 'gmail-watch') return handleGmailWatch(req, res);
  if (route === 'gmail-push') return handleGmailPush(req, res);

  res.setHeader('Allow', 'GET, POST');
  return sendJson(res, 404, { ok: false, error: 'Rota de mail inválida.' });
}
