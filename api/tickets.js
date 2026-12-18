import { createHash, randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { waitUntil } from '@vercel/functions';
import { writeAuditLog } from './_lib/auditLogs.js';
import { EMAIL_OUTBOX_TYPES, NOVA_OS_OUTBOX_KEYS } from './_lib/emailOutbox.js';
import { entregarNovaOsAgora } from './mail.js';
import { authorizeCronOrAdmin, requireAdminUser, requireAuthenticatedUser, requireUserWithRoles, resolveActor } from './_lib/authz.js';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import { HttpError, parseInboundBody, readJsonBody, sendError, sendJson } from './_lib/http.js';
import {
  COMMITMENT_STATE,
  DEFAULT_TOLERANCE_MINUTES,
  isCommitmentClosed,
  normalizeCommitmentForStorage,
  serializeCommitmentForApi,
  validateConfirmation,
} from './_lib/commitments.js';
import { sedeDaVisita } from './_lib/visitaDaSede.js';
import { montarPergunta, tokenExpirou, validarEscolhaDaSede } from './_lib/visitConfirm.js';
import { concluirSeTemDesfecho, novaPendenciaDeDesfecho, temPendenciaAberta } from './_lib/desfechoPendente.js';
import { donoDoAlertaDeFalta } from './_lib/checagemDaVisita.js';
import { RESPOSTA, diasParada, efeitoDaResposta, podeDesfazer } from './_lib/fechamentoAssistido.js';
import { EVENTO_DE_CONTATO, ehRepeticaoImediata, podeCobrar, tentativasDe, validarDesfecho } from './_lib/cobranca.js';
import { collectMessageIds, recordDeletedTicket } from './_lib/deletedTickets.js';
import { toDateOrNull } from './_lib/dates.js';
import {
  ATTENTION_RULE_VERSION,
  computeOperationalAttention,
  isLegacyAttention,
  recomputeOperationalAttention,
} from './_lib/operationalAttention.js';
import { FieldPath } from 'firebase-admin/firestore';
import { hasWaterIssueSignal } from './_lib/inboundBody.js';
import { canUserAccessTicket, readAccessibleTickets, readTerritoryCatalog, readTicketsChangedSince } from './_lib/ticketAccess.js';
import { ehDaEquipe, projetarOsParaPapel } from './_lib/projecaoDaOs.js';
import { validarDestinatarios } from './_lib/avisoDeEtapa.js';
import { buildListaPdf, descreverRecorte } from './_lib/listaPdf.js';
import { entradaPublicaDoHistorico } from './_lib/historicoPublico.js';
import { lerAvaliacao, podeAvaliar, textoDaAvaliacao } from './_lib/avaliacao.js';
import { garantirTokenDeAvaliacao, tokenDeAvaliacaoValido } from './_lib/linkDeAvaliacao.js';
import {
  boundEmbeddedHistory,
  copyTicketHistoryToSubcollection,
  mergeTicketHistory,
  normalizeTicketForStorage,
  readTicketHistoryPage,
  readTicketHistoryFromSubcollection,
  reserveNextTicketId,
  serializeTicketForApi,
  ticketHistoryEntryRef,
  writeTicketHistoryEntries,
} from './_lib/tickets.js';
import { contarNaJanela, enforceRateLimit } from './_lib/rateLimit.js';
import { JANELA_DO_LIMITE_MS, LIMITE_DE_RESPOSTAS } from './_lib/respostaAoSolicitante.js';
import { assertAllowedAttachmentContent } from './_lib/attachments.js';
import { slugFilename } from './_lib/text.js';
import { parseEmailList } from './_lib/email.js';
import { TICKET_STATUS, addStageMarco, aplicarMarcosSemData, isTicketOpen, isValidStatus } from './_lib/statusFlow.js';

/** As duas saídas da fila. Cancelada conta: a OS deixa de ser pendência do mesmo jeito. */
const CLOSED_STATUSES = new Set([TICKET_STATUS.CLOSED, TICKET_STATUS.CANCELED]);
import { filterTicketPatchFields, patchFieldsForRole } from './_lib/ticketPatchScope.js';
import { pinServerOnlyAttachmentFields, temChaveDeCaminhoDeAnexo } from './_lib/attachmentAccess.js';
import { notificationTtlAt } from './_lib/notificationState.js';
import { handleResumoExecutivo } from './_lib/resumoExecutivo.js';
import { MENSAGEM_DE_LINK_EXPIRADO, acompanhamentoExpirado } from './_lib/validadeDoAcompanhamento.js';

const MENSAGEM_DE_AVALIACAO_EXPIRADA =
  'Este link de avaliação expirou: a OS foi encerrada há mais de 30 dias.';
import { aplicarTransicaoDeEtapa, conferirClassificacao, exigeClassificacao, impressaoDoPedido, lerClassificacao } from './_lib/transicaoDeEtapa.js';
import {
  acaoDaOs,
  chaveDaAcaoValida,
  chaveDaNotaValida,
  chaveDoAceiteValida,
  chaveDoLocalValida,
  etapaDeDestinoValida,
  idDaOsValido,
  lerAnexosDaNota,
  lerMotivo,
  lerTextoDaNota,
  modoDeEscrita,
  motivoExigido,
  pedeLocal,
  podeEscreverNoModo,
  podeExecutarAcao,
  urgenciaValida,
} from './_lib/acoesDaOs.js';
import { ETAPA, etapaConhecida, etapaDe, statusCanonicoDaEtapa } from './_lib/etapas.js';
import { escolhaEhOPalpite, lerDetalhe, lerLocalDaOs, localPorExtenso } from './_lib/localDaOs.js';
// A rota /api/report-pdf vive AQUI (relatório gerencial DAS OS). Limite de 12
// Serverless Functions no plano Hobby: o vercel.json reescreve /api/report-pdf ->
// /api/tickets?route=report-pdf, então o front continua igual.
import { buildReportPdf } from './_lib/reportPdf.js';

// Teto de leituras da subcoleção por PATCH ao deduplicar histórico reenviado pelo
// cliente. Um PATCH legítimo traz 1-3 entradas novas; o resto é histórico paginado.
const HISTORY_DEDUP_LOOKUP_LIMIT = 200;

const STATUS_IN_PROGRESS = 'Em andamento';
const STATUS_WAITING_MAINTENANCE_APPROVAL = 'Aguardando aprovação da manutenção';
const STATUS_WAITING_PAYMENT = 'Aguardando pagamento';
const STATUS_CLOSED = 'Encerrada';
const STATUS_CANCELED = 'Cancelada';
const TICKET_MULTIPART_LIMITS = Object.freeze({
  maxFiles: 10,
  maxFileSizeBytes: 10 * 1024 * 1024,
  maxTotalFileBytes: 25 * 1024 * 1024,
  maxFields: 10,
  maxFieldSizeBytes: 1024 * 1024,
  maxParts: 20,
  maxRequestSizeBytes: 30 * 1024 * 1024,
});



function sortTimeValue(value) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
}

function isAlreadyExistsError(error) {
  return (
    error?.code === 6 ||
    error?.code === 'already-exists' ||
    /already exists/i.test(String(error?.message || ''))
  );
}

function buildActorLabel(user, fallbackActor) {
  if (user?.name) return user.name;
  if (fallbackActor) return fallbackActor;
  if (user?.email) return user.email;
  return 'Sistema';
}

// Tipos válidos de entrada de histórico (espelha HistoryItem em src/types/index.ts).
export const HISTORY_ENTRY_TYPES = new Set(['customer', 'system', 'tech', 'internal', 'field_change']);

// Rótulo do remetente derivado do usuário autenticado, no MESMO formato que o
// front usa ("Nome (Papel)"). Forçar isto como sender das entradas NOVAS impede
// forjar remetentes oficiais ('Diretoria'/'Sistema') que apareceriam na página
// pública como comunicação do sistema — sem alterar o rótulo legítimo (que já é
// exatamente "Nome (Papel)").
export function actorHistoryLabel(user, fallbackActor) {
  const name = user?.name || fallbackActor || user?.email || 'Gestor';
  return user?.role ? `${name} (${user.role})` : name;
}

// Sanitiza uma entrada de histórico NOVA vinda do cliente: coage type inválido e
// força o sender ao ator. NÃO toca em `visibility` ausente — a página pública
// decide por marcador de texto quando ela não vem (coagir para 'internal'
// esconderia marcos como "Triagem concluída"/"Execução iniciada"). Só coage uma
// visibility inválida que veio preenchida.
//
// ⚠️ SÓ OS CAMPOS LISTADOS (F2.2a, ressalva A do seguranca, 03/12/2026). Era `...entry`:
// tudo o que o cliente mandasse ia para o banco. `findAttachmentReference` lê `path`,
// `attachmentPath` e `signedFilePath` em QUALQUER profundidade, então `meta.attachmentPath`
// virava referência de anexo (o arquivo nunca registrado passava a sair por e-mail e a ser
// baixável), e uma `acao` forjada fazia o `escrever` responder "repetida" sem gravar.
// As telas que ainda gravam histórico pelo PATCH — painel, aceite, água, aguardando
// retorno, responsável, duplicar (src/, conferido em 03/12) — mandam só id, type, sender,
// time, text e visibility. Anexo não entra mais por aqui (M5: 409, antes deste ponto).
// ⚠️ `podeTrocarEtapa: false` (F2.0, seguranca item 1): quem não troca etapa — era o
// Diretor — mandava `{type:'system', visibility:'public', text:'OS encerrada.'}` e a entrada
// saía no acompanhamento público como comunicado do sistema. `customer` é a mesma forja: a
// página pública mostra esse tipo SEMPRE. `tech` + `public` é a resposta ao solicitante
// (F2.2a, M1a). As três viram nota interna.
// ⚠️ O PADRÃO É `false` (04/12/2026, seguranca R7): chamada que esquecer a opção trata
// a entrada como de quem NÃO troca etapa. Fail-closed; quem troca diz que troca.
const TIPOS_SO_DE_QUEM_TROCA_ETAPA = new Set(['system', 'customer', 'tech']);

export function sanitizeClientHistoryEntry(entry, senderLabel, { podeTrocarEtapa = false } = {}) {
  const sanitized = {
    id: typeof entry?.id === 'string' ? entry.id : String(entry?.id ?? ''),
    type: HISTORY_ENTRY_TYPES.has(entry?.type) ? entry.type : 'internal',
    sender: senderLabel,
  };
  if (entry?.time !== undefined) sanitized.time = entry.time;
  if (typeof entry?.text === 'string') sanitized.text = entry.text;
  if (entry?.visibility !== undefined) {
    sanitized.visibility = entry.visibility === 'public' || entry.visibility === 'internal' ? entry.visibility : 'internal';
  }
  if (!podeTrocarEtapa && TIPOS_SO_DE_QUEM_TROCA_ETAPA.has(sanitized.type)) {
    sanitized.type = 'internal';
    sanitized.visibility = 'internal';
  }
  return sanitized;
}

function buildAutomaticStatusHistoryEntry(sender, previousStatus, nextStatus) {
  const publicStatusMessages = {
    [STATUS_WAITING_MAINTENANCE_APPROVAL]: 'Execução concluída.',
    [STATUS_IN_PROGRESS]: 'Execução iniciada.',
    [STATUS_CLOSED]: 'OS encerrada.',
    [STATUS_CANCELED]: 'OS cancelada.',
    'Aguardando Parecer Técnico': 'Solicitação aceita e encaminhada para atendimento.',
    'Aguardando Ações Preliminares': 'Ações preliminares em andamento.',
  };

  const publicText = publicStatusMessages[nextStatus] || null;
  return {
    id: `status-${Date.now()}`,
    type: 'system',
    sender,
    time: new Date(),
    text: publicText || `Status atualizado de "${previousStatus}" para "${nextStatus}".`,
    visibility: publicText ? 'public' : 'internal',
  };
}

function buildPublicTrackingHistoryEntry(sender, approved) {
  return {
    id: `tracking-${Date.now()}`,
    type: 'customer',
    sender,
    time: new Date(),
    text: approved
      ? 'Solicitante validou a execução do serviço.'
      : 'Solicitante reprovou a entrega e devolveu a OS para execução.',
    visibility: 'public',
  };
}

// Campos permitidos em cada entrada de histórico pública (sem anexos/URLs assinadas).
function sanitizePublicHistoryEntry(item) {
  if (!item || typeof item !== 'object') return item;
  return {
    id: item.id ?? null,
    type: item.type ?? null,
    sender: item.sender ?? null,
    time: item.time ?? null,
    text: item.text ?? null,
    visibility: item.visibility ?? null,
    channel: item.channel ?? null,
    field: item.field ?? null,
    to: item.to ?? null,
  };
}

// Allow-list: monta o payload público apenas com campos seguros, evitando vazar
// PII (e-mails de solicitante/diretores), anexos e demais dados internos.
function sanitizeTicketForPublicTracking(ticket) {
  if (!ticket || typeof ticket !== 'object') return ticket;

  const history = Array.isArray(ticket.history)
    // F2.0b: além de filtrar, CORTA a linha antiga de sistema no motivo e em quem fez.
    ? ticket.history.map(entradaPublicaDoHistorico).filter(Boolean).map(sanitizePublicHistoryEntry)
    : [];

  let closureChecklist = null;
  if (ticket.closureChecklist && typeof ticket.closureChecklist === 'object') {
    closureChecklist = { ...ticket.closureChecklist };
    delete closureChecklist.infrastructureApprovalPrimary;
    delete closureChecklist.infrastructureApprovalSecondary;
    delete closureChecklist.infrastructureApprovedByRafael;
    delete closureChecklist.infrastructureApprovedByFernando;
    delete closureChecklist.documents;
    // ⚠️ A8 (decisão do dono, 03/12/2026): a nota de encerramento é INTERNA. Saía no
    // JSON público porque esta é uma deny-list — campo novo vaza até entrar aqui.
    delete closureChecklist.closureNotes;
  }

  let executionProgress = null;
  if (ticket.executionProgress && typeof ticket.executionProgress === 'object') {
    executionProgress = { ...ticket.executionProgress };
    delete executionProgress.measurementSheetUrl;
  }

  // Apenas as datas consumidas pelo rastreio; nunca blockerNotes/outros campos internos.
  let preliminaryActions = null;
  if (ticket.preliminaryActions && typeof ticket.preliminaryActions === 'object') {
    preliminaryActions = {
      updatedAt: ticket.preliminaryActions.updatedAt ?? null,
      plannedStartAt: ticket.preliminaryActions.plannedStartAt ?? null,
      actualStartAt: ticket.preliminaryActions.actualStartAt ?? null,
    };
  }

  return {
    id: ticket.id ?? null,
    subject: ticket.subject ?? null,
    status: ticket.status ?? null,
    time: ticket.time ?? null,
    requester: ticket.requester ?? null,
    type: ticket.type ?? null,
    priority: ticket.priority ?? null,
    region: ticket.region ?? null,
    sede: ticket.sede ?? null,
    sector: ticket.sector ?? null,
    location: ticket.location ?? null,
    macroServiceName: ticket.macroServiceName ?? null,
    serviceCatalogName: ticket.serviceCatalogName ?? null,
    // O solicitante já possui o token (está na URL de acompanhamento).
    trackingToken: ticket.trackingToken ?? null,
    preliminaryActions,
    closureChecklist,
    executionProgress,
    // Só QUE houve avaliação: o link de acompanhamento é encaminhável e chega a quem está
    // em cópia, e a nota é de quem avaliou (seguranca, 01/12/2026).
    avaliacao: ticket.avaliacao ? { em: ticket.avaliacao.em ?? null } : null,
    history,
  };
}

async function hydrateTicketHistoryForRead(ticket, ticketRef, options = {}) {
  if (!ticket?.historySubcollectionReady) return ticket;
  if (options.paginated) {
    const page = await readTicketHistoryPage(ticketRef, { limit: options.limit || 50 });
    return {
      ...ticket,
      history: [...page.history].reverse(),
      historyPagination: {
        nextCursor: page.nextCursor,
        isComplete: !page.nextCursor,
      },
    };
  }
  const history = await readTicketHistoryFromSubcollection(ticketRef, ticket.history);
  return { ...ticket, history };
}

function buildPublicTrackingPayload(beforeData, approved) {
  const now = new Date();
  const previousChecklist = beforeData?.closureChecklist || {};
  const requesterLabel = String(beforeData?.requester || '').trim() || 'Solicitante';
  const currentStatus = String(beforeData?.status || '');

  let nextStatus = currentStatus;
  if (approved) {
    if (currentStatus === STATUS_WAITING_MAINTENANCE_APPROVAL) {
      nextStatus = STATUS_WAITING_PAYMENT;
    }
  } else if (isTicketOpen(currentStatus)) {
    nextStatus = STATUS_IN_PROGRESS;
  }

  const nextHistory = [
    ...(Array.isArray(beforeData?.history) ? beforeData.history : []),
    buildPublicTrackingHistoryEntry(requesterLabel, approved),
  ];

  return {
    status: nextStatus,
    closureChecklist: {
      ...previousChecklist,
      requesterApproved: approved,
      requesterApprovedBy: requesterLabel,
      requesterApprovedAt: approved ? now : null,
    },
    // Corte também aqui: a entrada completa vai para a subcoleção no call site, e sem
    // isto o embutido de uma OS migrada voltaria a crescer sem teto pelo caminho
    // público (só seria recortado se um PATCH do painel viesse depois).
    history: boundEmbeddedHistory(nextHistory, beforeData?.historySubcollectionReady === true),
    updatedAt: now,
  };
}

function buildPublicRequesterMessagePayload(beforeData, message) {
  const now = new Date();
  const requesterLabel = String(beforeData?.requester || '').trim() || 'Solicitante';
  const entrada = {
    id: `public-message-${randomUUID()}`,
    type: 'customer',
    sender: requesterLabel,
    time: now,
    text: message,
    visibility: 'public',
    channel: 'public',
  };
  const nextHistory = [...(Array.isArray(beforeData?.history) ? beforeData.history : []), entrada];
  return {
    // Corte também aqui (ver buildPublicTrackingPayload): sem ele o embutido cresce
    // +1 a cada mensagem do solicitante numa OS migrada.
    history: boundEmbeddedHistory(nextHistory, beforeData?.historySubcollectionReady === true),
    // ⚠️ A MENSAGEM PELO LINK TAMBÉM É "CHEGOU MENSAGEM" (F2.2b-1). Só a entrada por e-mail
    // carimbava `lastInboundAt`/`lastInboundMessageId` (mail.js, `carimbo`), e a atenção
    // "revisar mensagem" lê os carimbos, não o histórico: o que o solicitante escrevia pela
    // página de acompanhamento nunca abria a revisão — ficava esperando alguém abrir a OS.
    lastInboundAt: now,
    lastInboundMessageId: entrada.id,
    updatedAt: now,
  };
}

const PUBLIC_TEXT_LIMITS = {
  subject: 200,
  requester: 120,
  type: 60,
  catalogId: 80,
  serviceName: 200,
  region: 160,
  sede: 60,
  sector: 160,
  // 200, o teto do detalhe do local (F3.5, `lerDetalhe`): com 240, o Triar de uma OS do
  // formulário recebia um detalhe que o servidor recusa ao gravar (auditor).
  location: 200,
  description: 5000,
};

function clampText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

// O formulário público envia a descrição do solicitante embutida no primeiro
// item de histórico. Extraímos apenas o texto; o restante do array é descartado
// e reconstruído pelo servidor para impedir injeção de entradas system/tech.
function extractPublicDescription(rawTicket) {
  if (Array.isArray(rawTicket?.history)) {
    const customerEntry = rawTicket.history.find(
      item =>
        item &&
        typeof item === 'object' &&
        String(item.type || '').toLowerCase() === 'customer' &&
        String(item.text || '').trim()
    );
    if (customerEntry) return String(customerEntry.text || '').trim();
    const anyEntry = rawTicket.history.find(item => item && String(item?.text || '').trim());
    if (anyEntry) return String(anyEntry.text || '').trim();
  }
  return String(rawTicket?.description || '').trim();
}

const MAX_INTERESSADOS_NA_ABERTURA = 10;

async function preparePublicTicketCreate(db, rawTicket) {
  const requesterEmail = parseEmailList(rawTicket.requesterEmail || '', { splitWhitespace: true })[0] || '';
  if (!requesterEmail) {
    throw new HttpError(400, 'E-mail do solicitante inválido.');
  }

  const subject = clampText(rawTicket.subject, PUBLIC_TEXT_LIMITS.subject);
  if (!subject) {
    throw new HttpError(400, 'Assunto é obrigatório.');
  }

  const description = clampText(extractPublicDescription(rawTicket), PUBLIC_TEXT_LIMITS.description);
  if (!description) {
    throw new HttpError(400, 'Descrição é obrigatória.');
  }

  const regionId = String(rawTicket.regionId || '').trim();
  const siteId = String(rawTicket.siteId || '').trim();
  if (!regionId || !siteId) {
    throw new HttpError(400, 'Região e sede são obrigatórias.');
  }

  const [regionSnap, siteSnap] = await Promise.all([
    db.collection('regions').doc(regionId).get(),
    db.collection('sites').doc(siteId).get(),
  ]);
  if (!regionSnap.exists || regionSnap.data()?.active === false) {
    throw new HttpError(400, 'Região inválida.');
  }
  if (!siteSnap.exists || siteSnap.data()?.active === false) {
    throw new HttpError(400, 'Sede inválida.');
  }
  const regionData = regionSnap.data() || {};
  const siteData = siteSnap.data() || {};
  if (String(siteData.regionId || '').trim() !== regionId) {
    throw new HttpError(400, 'Sede não pertence à região informada.');
  }

  const requesterName = clampText(rawTicket.requester, PUBLIC_TEXT_LIMITS.requester) || 'Solicitante';
  const now = new Date();

  // Histórico reconstruído pelo servidor: o cliente só influencia o texto da
  // própria descrição (entrada 'customer'); tipo/visibilidade são fixos.
  const history = [
    {
      id: `customer-${randomUUID()}`,
      type: 'customer',
      sender: requesterName,
      time: now,
      text: description,
      visibility: 'public',
    },
    {
      id: `status-${randomUUID()}`,
      type: 'system',
      sender: 'Sistema',
      time: now,
      text: 'Solicitação registrada via formulário público. Aguardando triagem.',
      visibility: 'public',
    },
  ];

  // ⚠️ ATÉ 10 INTERESSADOS (decisão do dono, 09/12/2026). Cada um recebe as respostas
  // da equipe; sem teto, o formulário público gravava até 60 endereços digitados por
  // um anônimo, e a OS virava uma lista de distribuição assinada pela caixa corporativa.
  const interessados = parseEmailList(rawTicket.requesterCcEmails || rawTicket.requesterCcEmail || '', { splitWhitespace: true });
  if (interessados.length > MAX_INTERESSADOS_NA_ABERTURA) {
    throw new HttpError(400, `Informe no máximo ${MAX_INTERESSADOS_NA_ABERTURA} e-mails de interessados.`);
  }

  const allowed = {
    subject,
    requester: requesterName,
    requesterEmail,
    requesterCcEmails: interessados,
    time: now,
    status: 'Nova OS',
    stageEnteredAt: now,
    // Primeiro marco da linha do tempo: a OS existir já é um evento datado. Sem ele,
    // a carteira mostraria a coluna vazia para toda OS que ainda não se moveu.
    marcos: { 'Nova OS': now },
    type: clampText(rawTicket.type, PUBLIC_TEXT_LIMITS.type),
    macroServiceId: clampText(rawTicket.macroServiceId, PUBLIC_TEXT_LIMITS.catalogId),
    macroServiceName: clampText(rawTicket.macroServiceName, PUBLIC_TEXT_LIMITS.serviceName),
    serviceCatalogId: clampText(rawTicket.serviceCatalogId, PUBLIC_TEXT_LIMITS.catalogId),
    serviceCatalogName: clampText(rawTicket.serviceCatalogName, PUBLIC_TEXT_LIMITS.serviceName),
    regionId,
    // Nomes canônicos vêm do catálogo, não do cliente.
    region: clampText(regionData.name || rawTicket.region, PUBLIC_TEXT_LIMITS.region),
    siteId,
    sede: clampText(siteData.code || rawTicket.sede, PUBLIC_TEXT_LIMITS.sede),
    sector: clampText(rawTicket.sector, PUBLIC_TEXT_LIMITS.sector),
    location: clampText(rawTicket.location, PUBLIC_TEXT_LIMITS.location),
    // Prioridade é definida na triagem; o solicitante não escolhe.
    priority: 'Trivial',
    // Problema de água sai do TEXTO, não de uma caixinha. O formulário público nunca
    // marcou isto — 36 OS entraram cegas — e na triagem por e-mail a marcação também
    // ficava para trás: 14 das 270 OS falavam de vazamento no assunto e estavam sem
    // sinal nenhum. Ninguém digita o que o próprio pedido já diz.
    waterIssue: hasWaterIssueSignal(subject) || hasWaterIssueSignal(description),
    // Solicitação do formulário também é mensagem de gente: sem o carimbo, a OS
    // nasceria fora da projeção, igual às que vinham por e-mail.
    lastInboundAt: now,
    lastInboundMessageId: `form-${now.getTime()}`,
    // Anexos JSON do cliente são descartados; arquivos reais sobem por upload.
    attachments: [],
    history,
  };

  return normalizeTicketForStorage(allowed);
}

function serializeValue(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value && typeof value === 'object' && typeof value.toDate === 'function') {
    const parsed = value.toDate();
    return parsed instanceof Date && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null;
  }

  if (Array.isArray(value)) {
    return value.map(serializeValue);
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, serializeValue(entry)]));
  }

  return value ?? null;
}

async function deleteCollectionDocs(query) {
  const snap = await query.get();
  if (snap.empty) return 0;
  const batch = query.firestore.batch();
  snap.docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
  return snap.size;
}

async function deleteSubcollection(ticketRef, name) {
  return deleteCollectionDocs(ticketRef.collection(name));
}

// Só apaga arquivos DENTRO do Storage da própria OS: `attachments/tickets/<pasta>/<ticketId>/...`.
// Sem isto, um gestor plantaria em `attachments`/`closureChecklist.documents` (ambos na
// allow-list do PATCH) o path de OUTRA OS; ao Admin excluir a OS descartável, o arquivo
// alheio (ou qualquer objeto do bucket) seria destruído sem ninguém perceber.
function isPathInTicketScope(path, ticketId) {
  if (!path || !ticketId) return false;
  const parts = path.split('/');
  return parts.length > 4 && parts[0] === 'attachments' && parts[1] === 'tickets' && parts[3] === ticketId;
}

/**
 * Lista os arquivos da OS VARRENDO o bucket pelo prefixo dela — não a lista de
 * paths do documento.
 *
 * A versão anterior lia só `attachments[]` e `closureChecklist.documents[]`. Mas
 * anexo que chega por e-mail é gravado em `attachments/tickets/inbound/<id>/` e fica
 * referenciado pelo HISTÓRICO, nunca por aqueles arrays — então nenhuma exclusão
 * jamais o apagava. O passivo limpo em 12/08/2026 era de 459 arquivos e 761 MB de
 * OS que já não existiam, com PII de e-mail de gente real dentro.
 *
 * A varredura mantém a mesma trava (`isPathInTicketScope`): o prefixo já limita à
 * pasta da OS, e a checagem por arquivo é a rede embaixo dela.
 *
 * Separada da exclusão porque o BACKUP precisa da MESMA resposta. Enquanto ele lia
 * os arrays do documento e a cascata varria o prefixo, o backup salvava menos do que
 * a exclusão destruía — o anexo de e-mail ia embora sem cópia, que é o oposto do
 * motivo de o backup existir. Um critério só, lido pelos dois lados.
 */
export async function listTicketStorageFiles(ticketId) {
  if (!ticketId) return [];
  const bucket = getStorage().bucket();

  // As pastas por tipo (inbound, messages, quotes, contracts…) são DESCOBERTAS, e não
  // fixadas numa lista: uma pasta nova criada amanhã voltaria a vazar arquivo órfão.
  const [, , resposta] = await bucket.getFiles({
    prefix: 'attachments/tickets/',
    delimiter: '/',
    autoPaginate: false,
  });

  const arquivos = [];
  for (const pasta of resposta?.prefixes || []) {
    const [files] = await bucket.getFiles({ prefix: `${pasta}${ticketId}/` });
    for (const file of files) {
      if (!isPathInTicketScope(file.name, ticketId)) {
        console.error('[tickets] path de anexo fora do escopo da OS recusado', { ticketId, path: file.name });
        continue;
      }
      arquivos.push(file);
    }
  }

  return arquivos;
}

export async function deleteTicketStorageFolder(ticketId) {
  if (!ticketId) return 0;

  let deleted = 0;
  for (const file of await listTicketStorageFiles(ticketId)) {
    try {
      await file.delete({ ignoreNotFound: true });
      deleted += 1;
    } catch (error) {
      // Não interrompe a exclusão da OS, mas registra: o arquivo pode ficar órfão.
      console.error('[tickets] falha ao apagar anexo do Storage', file.name, error);
    }
  }

  return deleted;
}

const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024; // 10 MB per file

async function uploadTicketAttachments(ticketId, attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];

  if (attachments.length > MAX_ATTACHMENTS) {
    throw new HttpError(400, `Máximo de ${MAX_ATTACHMENTS} anexos por ticket.`);
  }

  let bucket;
  try {
    bucket = getStorage().bucket();
  } catch {
    throw new HttpError(500, 'Nao foi possivel acessar o armazenamento de anexos. Registre a solicitacao sem foto ou tente novamente mais tarde.');
  }
  const uploadedAt = new Date();
  const results = [];

  for (let index = 0; index < attachments.length; index += 1) {
    const attachment = attachments[index];
    if (!attachment?.buffer) continue;

    const fileSize = Number(attachment.size || attachment.buffer.length || 0);
    if (fileSize > MAX_ATTACHMENT_SIZE) {
      throw new HttpError(400, `Arquivo "${attachment.filename || `anexo-${index + 1}`}" excede o tamanho máximo de 10 MB.`);
    }

    // Allow-list de MIME: rejeita SVG/HTML/executáveis (XSS armazenado).
    const contentType = assertAllowedAttachmentContent(
      attachment.buffer,
      attachment.mimeType,
      attachment.filename || `anexo-${index + 1}`
    );

    const filename = slugFilename(attachment.filename || `anexo-${index + 1}`) || `anexo-${Date.now()}-${index + 1}`;
    const isPdf = contentType === 'application/pdf';
    const baseFolder = isPdf ? 'attachments/tickets/pdfs' : 'attachments/tickets/images';
    const path = `${baseFolder}/${ticketId}/public-${Date.now()}-${index + 1}-${filename}`;
    const file = bucket.file(path);

    try {
      await file.save(attachment.buffer, {
        resumable: false,
        contentType,
        metadata: {
          contentType,
        },
      });

    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(500, `Nao foi possivel salvar o anexo "${attachment.filename || `anexo-${index + 1}`}". Tente com uma imagem menor ou registre a solicitacao sem foto.`);
    }

    results.push({
      id: randomUUID(),
      name: attachment.filename || filename,
      path,
      url: '',
      contentType,
      size: Number(attachment.size || attachment.buffer.length || 0),
      uploadedAt,
      category: 'attachment',
    });
  }

  return results;
}

export async function deleteTicketCascade(db, ticketId) {
  const ticketRef = db.collection('tickets').doc(ticketId);
  const ticketSnap = await ticketRef.get();
  if (!ticketSnap.exists) {
    throw new HttpError(404, 'Ticket não encontrado.');
  }

  const ticketData = ticketSnap.data() || {};

  const [quotesDeleted, contractsDeleted, paymentsDeleted, measurementsDeleted, historyEntriesDeleted] = await Promise.all([
    deleteSubcollection(ticketRef, 'quotes'),
    deleteSubcollection(ticketRef, 'contracts'),
    deleteSubcollection(ticketRef, 'payments'),
    deleteSubcollection(ticketRef, 'measurements'),
    deleteSubcollection(ticketRef, 'historyEntries'),
  ]);

  const threadRef = db.collection('emailThreads').doc(ticketId);

  // LÁPIDE, antes de apagar: a conversa continua viva na caixa de quem participou
  // dela, e a primeira resposta faria o inbound criar uma OS NOVA — sem histórico,
  // ressuscitando o trabalho que alguém decidiu apagar. Só identificadores técnicos;
  // conteúdo aqui derrotaria o propósito de excluir.
  try {
    const [threadSnap, mensagensSnap, inboundSnap] = await Promise.all([
      threadRef.get(),
      threadRef.collection('messages').limit(200).get(),
      db.collection('ticketInbound').where('ticketId', '==', ticketId).limit(200).get(),
    ]);
    const thread = threadSnap.exists ? threadSnap.data() || {} : {};
    await recordDeletedTicket(db, {
      ticketId,
      gmailThreadId: thread.gmailThreadId,
      // O território vai junto: decide quem vê a resposta que cair na fila (F3.6).
      regionId: ticketData.regionId,
      siteId: ticketData.siteId,
      sede: ticketData.sede,
      messageIds: collectMessageIds([
        thread.lastMessageId,
        thread.rootMessageId,
        thread.references,
        mensagensSnap.docs.map(doc => doc.data()?.messageId),
        inboundSnap.docs.map(doc => doc.data()?.messageId),
      ]),
    });
  } catch (error) {
    // Best-effort: a lápide não pode impedir a exclusão que alguém pediu.
    console.error('[tickets] falha ao registrar lápide da OS apagada', ticketId, error);
  }

  const [threadMessagesDeleted, inboundDeleted, emailEventsDeleted, preferenceEventsDeleted, filesDeleted] = await Promise.all([
    deleteSubcollection(threadRef, 'messages'),
    deleteCollectionDocs(db.collection('ticketInbound').where('ticketId', '==', ticketId)),
    deleteCollectionDocs(db.collection('emailEvents').where('ticketId', '==', ticketId)),
    deleteCollectionDocs(db.collection('vendorPreferenceEvents').where('ticketId', '==', ticketId)),
    deleteTicketStorageFolder(ticketId),
  ]);

  await Promise.all([
    threadRef.delete().catch(() => undefined),
    ticketRef.delete(),
  ]);

  return {
    before: { id: ticketSnap.id, ...ticketData },
    deleted: {
      ticket: true,
      quotes: quotesDeleted,
      contracts: contractsDeleted,
      payments: paymentsDeleted,
      measurements: measurementsDeleted,
      historyEntries: historyEntriesDeleted,
      threadMessages: threadMessagesDeleted,
      inbound: inboundDeleted,
      emailEvents: emailEventsDeleted,
      preferenceEvents: preferenceEventsDeleted,
      storageFiles: filesDeleted,
    },
  };
}

async function readPublicTrackingProcurement(ticketRef) {
  // Contrato canônico ('contract-1') com fallback ao legado: o `.limit(1)` sem
  // orderBy resolve por ID, então um doc com id menor venceria o contrato real.
  const [canonicalContractSnap, contractSnap, paymentsSnap, measurementsSnap] = await Promise.all([
    ticketRef.collection('contracts').doc('contract-1').get(),
    ticketRef.collection('contracts').limit(1).get(),
    ticketRef.collection('payments').get(),
    ticketRef.collection('measurements').get(),
  ]);

  const contractDoc = canonicalContractSnap.exists
    ? canonicalContractSnap
    : (contractSnap.empty ? null : contractSnap.docs[0]);
  const contractRaw = contractDoc
    ? serializeValue({
        id: contractDoc.id,
        ...contractDoc.data(),
      })
    : null;

  const contract = contractRaw
    ? {
        id: contractRaw.id,
        vendor: '',
        value: '',
        status: contractRaw.status || '',
        signedFileName: null,
      }
    : null;

  const payments = paymentsSnap.docs
    .map(doc => {
      const payment = serializeValue({ id: doc.id, ...doc.data() });
      return {
        id: payment.id,
        vendor: '',
        value: '',
        status: payment.status || '',
        label: null,
        installmentNumber: null,
        totalInstallments: null,
        dueAt: payment.dueAt || null,
        paidAt: payment.paidAt || null,
      };
    })
    .sort((a, b) => Number(a.installmentNumber || 0) - Number(b.installmentNumber || 0));

  const measurements = measurementsSnap.docs
    .map(doc => {
      const measurement = serializeValue({ id: doc.id, ...doc.data() });
      return {
        id: measurement.id,
        label: measurement.label || '',
        status: measurement.status || 'pending',
        progressPercent: measurement.progressPercent || 0,
        releasePercent: measurement.releasePercent || 0,
        requestedAt: measurement.requestedAt || null,
        approvedAt: measurement.approvedAt || null,
      };
    })
    .sort((a, b) => sortTimeValue(b.requestedAt || b.approvedAt) - sortTimeValue(a.requestedAt || a.approvedAt));

  return {
    contract,
    payments,
    measurements,
  };
}

/**
 * Gera o Relatório Gerencial de OS em PDF no servidor (pdfkit) — impecável pra
 * diretoria, sem barra do navegador. Recebe do front os números já computados
 * (ver KpiView.reportData) e devolve o PDF pra download. Autenticado.
 */
/**
 * COMPROMISSOS — a promessa do terceiro de comparecer.
 *
 * Entra como `?route=commitments` dentro de tickets.js de propósito: o plano da
 * Vercel está no teto de funções, então rota nova não pode virar arquivo novo.
 */
/**
 * As OS deste compromisso estão no território de quem pediu?
 *
 * Toda rota de OS do sistema passa por `canUserAccessTicket`; esta nasceu sem o
 * filtro. Sem ele, um Gestor de uma região lia (e confirmava) visitas de outra —
 * nome de fornecedor, data, sede — de OS que ele nem consegue abrir.
 *
 * Basta UMA OS acessível: a visita atende várias, e esconder a visita inteira porque
 * uma das OS é de outro território esconderia trabalho que é dele.
 */
function novoCacheDeEscopo() {
  return { territory: null, tickets: new Map() };
}

async function podeVerCompromisso(db, user, ticketIds, cache) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  const ids = (ticketIds || []).map(value => String(value || '').trim()).filter(Boolean);
  if (ids.length === 0) return false;

  if (!cache.territory) cache.territory = await readTerritoryCatalog(db);

  for (const id of ids) {
    // Cache por requisição: uma lista de 500 compromissos toca as MESMAS OS várias
    // vezes, e sem isto cada carregamento da tela viraria centenas de leituras.
    if (!cache.tickets.has(id)) {
      const snap = await db.collection('tickets').doc(id).get();
      cache.tickets.set(id, snap.exists ? { id: snap.id, ...snap.data() } : null);
    }
    const ticket = cache.tickets.get(id);
    if (!ticket) continue;
    if (canUserAccessTicket(user, ticket, cache.territory.regions, cache.territory.sites)) {
      return true;
    }
  }
  return false;
}

async function handleCommitments(req, res) {
  try {
    const actor = await requireUserWithRoles(req, ['Admin', 'Gestor']);
    const db = getAdminDb();
    const col = db.collection('commitments');
    const agora = new Date();

    if (req.method === 'GET') {
      /**
       * Sem índice composto (o projeto não usa nenhum): faixa num campo só, e o
       * resto em memória. São poucas visitas por semana.
       *
       * ⚠️ AS DUAS FRONTEIRAS SÃO DO MESMO CAMPO, então o índice simples dá conta.
       * Antes só havia limite inferior: a consulta trazia todo o futuro junto e,
       * ordenada por data crescente, o `limit` cortava as visitas MAIS RECENTES —
       * as únicas que importam para a agenda e para a cobrança. O painel mostraria
       * menos trabalho do que houve, sem nada na tela dizendo que faltava coisa.
       */
      const LIMITE = 500;
      const janela = 30 * 24 * 60 * 60 * 1000;
      const de = toDateOrNull(req.query?.de) || new Date(agora.getTime() - janela);
      const ate = toDateOrNull(req.query?.ate) || new Date(agora.getTime() + janela);
      const snap = await col
        .where('startAt', '>=', de)
        .where('startAt', '<=', ate)
        .orderBy('startAt', 'asc')
        .limit(LIMITE)
        .get();
      const escopo = novoCacheDeEscopo();
      const commitments = [];
      for (const doc of snap.docs) {
        const data = { id: doc.id, ...doc.data() };
        if (!(await podeVerCompromisso(db, actor, data.ticketIds, escopo))) continue;
        commitments.push(serializeCommitmentForApi(data, agora));
      }
      // A cobertura viaja com a resposta. Limite silencioso vira, na tela, um
      // resultado completo — e é assim que um indicador mente sem ninguém mentir.
      return sendJson(res, 200, {
        ok: true,
        commitments,
        cobertura: { de: de.toISOString(), ate: ate.toISOString(), truncado: snap.size >= LIMITE },
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const ticketIds = (Array.isArray(body?.ticketIds) ? body.ticketIds : [])
        .map(value => String(value || '').trim())
        .filter(Boolean);
      const startAt = toDateOrNull(body?.startAt);
      if (ticketIds.length === 0) throw new HttpError(400, 'Informe ao menos uma OS.');
      if (!startAt) throw new HttpError(400, 'Informe a data e a hora combinadas.');

      if (!(await podeVerCompromisso(db, actor, ticketIds, novoCacheDeEscopo()))) {
        throw new HttpError(403, 'Sem acesso a esta OS.');
      }

      /**
       * A sede sai das OS, não do corpo da requisição — e todas precisam ser a mesma.
       *
       * Sem isto, misturar OS de sedes diferentes criava uma visita que aparece nos
       * DOIS filtros de sede do painel, levando as mesmas cobranças para os dois. E
       * como a autorização é "basta uma OS acessível", quem tem acesso só a PE podia
       * montar a lista com uma OS de DL junto e passar a alterar o compromisso
       * inteiro. A regra do "basta uma" existe para LER visita legítima, não para
       * quem monta a lista fabricar o próprio acesso.
       */
      const territorio = await readTerritoryCatalog(db);
      const osDaVisita = await Promise.all(
        ticketIds.map(async alvoId => {
          const doc = await db.collection('tickets').doc(alvoId).get();
          return doc.exists ? { id: doc.id, ...doc.data() } : null;
        })
      );
      if (osDaVisita.some(t => !t)) throw new HttpError(404, 'Alguma das OS informadas não existe.');
      const local = sedeDaVisita(osDaVisita, territorio.sites);
      if (!local.ok) throw new HttpError(400, local.erro);

      const id = `cmt-${randomUUID()}`;
      const commitment = normalizeCommitmentForStorage({
        kind: 'visita-fornecedor',
        ticketIds,
        siteId: local.siteId,
        sede: local.sede,
        vendorId: String(body?.vendorId || '').trim() || null,
        vendorName: String(body?.vendorName || '').trim() || null,
        startAt,
        endAt: body?.endAt || null,
        toleranceMinutes: Number(body?.toleranceMinutes) || DEFAULT_TOLERANCE_MINUTES,
        state: COMMITMENT_STATE.SCHEDULED,
        outcome: null,
        createdAt: agora,
        createdBy: actor?.email || null,
        updatedAt: agora,
      });
      await col.doc(id).set(commitment);
      // A visita muda o que a OS exige: sem recalcular aqui, a atenção só apareceria
      // no próximo e-mail — que pode nunca vir.
      for (const alvoId of ticketIds) await recomputeOperationalAttention(db, alvoId);
      return sendJson(res, 201, {
        ok: true,
        commitment: serializeCommitmentForApi({ id, ...commitment }, agora),
      });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const id = String(body?.id || '').trim();
      if (!id) throw new HttpError(400, 'Compromisso não informado.');

      const ref = col.doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw new HttpError(404, 'Compromisso não encontrado.');
      const atual = { id, ...snap.data() };
      if (!(await podeVerCompromisso(db, actor, atual.ticketIds, novoCacheDeEscopo()))) {
        throw new HttpError(403, 'Sem acesso a esta OS.');
      }

      /**
       * COBRANÇA — duas ações num campo só.
       *
       * `tentativa` grava que alguém foi cobrar e abre a conversa. Ela NÃO conta
       * como atuação: a auditoria pegou que registrar-antes-de-cobrar inflava
       * justamente a métrica que existe para proteger quem cobrou. O que conta é o
       * `desfecho`, que vem depois — respondeu, não respondeu, ou marcou nova data.
       */
      if (body?.cobranca) {
        const acao = String(body.cobranca.acao || '').trim();

        /**
         * ⚠️ EM TRANSAÇÃO, e não leitura-modifica-escreve.
         *
         * As cobranças vivem num ARRAY dentro do compromisso, então gravar uma é
         * reescrever a lista inteira. Duas gestoras cobrando o mesmo fornecedor ao
         * mesmo tempo — que é o cenário normal quando o fornecedor falta numa sede
         * grande — liam a mesma lista e a última escrita apagava a outra. O trabalho
         * sumia sem erro, e é exatamente o registro que o indicador existe para
         * proteger. O mesmo valia para tentativa concorrendo com desfecho.
         */
        if (acao === 'tentativa') {
          const resultado = await db.runTransaction(async trx => {
            const fresco = await trx.get(ref);
            if (!fresco.exists) throw new HttpError(404, 'Compromisso não encontrado.');
            const dados = { id, ...fresco.data() };
            if (!podeCobrar(dados)) {
              throw new HttpError(409, 'Só se cobra falta confirmada pela sede.');
            }
            // Clique duplo e retry de rede não viram dois acionamentos. Cobrar de
            // novo dias depois vira, porque aí é segunda tentativa de verdade.
            if (ehRepeticaoImediata(dados, agora)) {
              return { jaAberta: true, tentativas: tentativasDe(dados) };
            }
            const tentativa = {
              em: agora,
              por: String(actor?.email || '').trim() || null,
              canal: String(body.cobranca.canal || 'whatsapp'),
              // O nome diz o que o dado PROVA: a conversa foi aberta. Se a mensagem
              // foi enviada, só quem registra o desfecho sabe.
              evento: EVENTO_DE_CONTATO,
              desfecho: null,
            };
            trx.update(ref, {
              cobrancas: [...(Array.isArray(dados.cobrancas) ? dados.cobrancas : []), tentativa],
              updatedAt: agora,
            });
            return { jaAberta: false, tentativas: tentativasDe(dados) + 1 };
          });
          return sendJson(res, 200, { ok: true, ...resultado });
        }

        if (acao === 'desfecho') {
          const concluidas = await db.runTransaction(async trx => {
            const fresco = await trx.get(ref);
            if (!fresco.exists) throw new HttpError(404, 'Compromisso não encontrado.');
            const dados = { id, ...fresco.data() };
            const check = validarDesfecho(dados, body.cobranca.desfecho);
            if (!check.ok) throw new HttpError(409, check.error);
            const lista = [...dados.cobrancas];
            lista[check.indice] = {
              ...lista[check.indice],
              desfecho: String(body.cobranca.desfecho),
              desfechoEm: agora,
              desfechoPor: String(actor?.email || '').trim() || null,
            };
            trx.update(ref, { cobrancas: lista, updatedAt: agora });
            return lista.filter(c => c.desfecho).length;
          });
          return sendJson(res, 200, { ok: true, concluidas });
        }

        throw new HttpError(400, 'Ação de cobrança desconhecida.');
      }

      if (body?.cancel) {
        if (isCommitmentClosed(atual)) throw new HttpError(409, 'Este compromisso já foi encerrado.');
        await ref.update({ state: COMMITMENT_STATE.CANCELED, updatedAt: agora });
        return sendJson(res, 200, { ok: true });
      }

      const state = String(body?.state || '').trim();
      const outcome = body?.outcome ? String(body.outcome).trim() : null;
      const check = validateConfirmation(atual, { state, outcome });
      if (!check.ok) throw new HttpError(409, check.error);

      // A pendência de desfecho se conclui SOZINHA aqui. É o que separa esta de uma
      // tarefa comum: ninguém precisa lembrar de marcá-la feita, e por isso ela não
      // vira a próxima gaveta. (Consulta 13.)
      const concluida = outcome ? concluirSeTemDesfecho({ ...atual, outcome }, agora) : null;

      await ref.update({
        state,
        outcome: outcome || null,
        confirmedBy: String(body?.confirmedBy || actor?.email || '').trim() || null,
        confirmedAt: agora,
        updatedAt: agora,
        ...(concluida ? { desfechoPendente: concluida } : {}),
      });
      for (const alvoId of atual.ticketIds || []) await recomputeOperationalAttention(db, alvoId);

      return sendJson(res, 200, {
        ok: true,
        commitment: serializeCommitmentForApi({ ...atual, state, outcome, confirmedAt: agora }, agora),
      });
    }

    res.setHeader('Allow', 'GET, POST, PATCH');
    throw new HttpError(405, 'Método não permitido.');
  } catch (error) {
    sendError(res, error);
  }
}

/**
 * BACKFILL DA ATENÇÃO OPERACIONAL.
 *
 * A atenção é incremental: nasce de eventos. As 194 OS vivas de hoje nunca receberam
 * esses eventos, então sem este backfill elas só entrariam no modelo novo quando
 * chegasse e-mail — o que, pelos números, seria pouca coisa por semana.
 *
 * Deriva os carimbos do histórico COMPLETO (subcoleção), não da janela embutida no
 * documento: a janela tem só as últimas N entradas e daria uma conclusão diferente da
 * verdade.
 *
 * `?route=rebuild-attention&limit=40&cursor=OS-0100&apply=1`
 * Sem `apply`, é DRY-RUN: conta e mostra, não grava.
 */
async function handleRebuildAttention(req, res) {
  try {
    // Cron OU Admin. Deixou de ser só-Admin porque a atenção precisa de varredura
    // PERIÓDICA, não de um backfill de uma vez: as regras são de TEMPO ("parada há 7
    // dias") e o recálculo nascia de EVENTO. OS que fica parada não gera evento — ou
    // seja, a população que as regras existem para pegar era exatamente a que nunca
    // era recalculada. Medido em 12/08: as regras apontavam 116 OS e havia 4 gravadas,
    // todas de e-mail recebido nas 48 h anteriores.
    await authorizeCronOrAdmin(req);
    const db = getAdminDb();
    const agora = new Date();

    const aplicar = String(req.query?.apply || '') === '1';
    const forcar = String(req.query?.force || '') === '1';
    const limite = Math.min(50, Math.max(5, Number(req.query?.limit) || 25));
    const cursor = String(req.query?.cursor || '').trim();

    // Pagina por ID do documento: ordenação num campo só, sem índice composto.
    let consulta = db.collection('tickets').orderBy(FieldPath.documentId()).limit(limite);
    if (cursor) consulta = consulta.startAfter(cursor);
    const snap = await consulta.get();

    const resultado = { lidas: snap.size, ignoradas: 0, calculadas: 0, gravadas: 0, legado: 0, porTipo: {}, amostra: [] };
    let ultimo = cursor;

    for (const doc of snap.docs) {
      ultimo = doc.id;
      const ticket = { id: doc.id, ...doc.data() };

      if (MORTAS_BACKFILL.has(String(ticket.status || ''))) { resultado.ignoradas += 1; continue; }
      // NÃO pula por `ruleVersion`: os dados mudam mesmo com a regra igual, e pular
      // deixaria a projeção velha para sempre. Recalcula sempre; quem evita escrita à
      // toa é o `attentionChanged` lá embaixo. `force` existe só para reprocessar o
      // que já está igual, quando se quer medir.

      const historico = await doc.ref.collection('historyEntries').get();
      let lastInboundAt = null;
      let lastInboundMessageId = null;
      let lastOutboundAt = null;
      historico.forEach(entrada => {
        const item = entrada.data() || {};
        const quando = toDateOrNull(item.time);
        if (!quando) return;
        if (item.type === 'customer') {
          if (!lastInboundAt || quando > lastInboundAt) {
            lastInboundAt = quando;
            lastInboundMessageId = entrada.id;
          }
        } else if (item.type === 'internal' || item.type === 'outbound') {
          if (!lastOutboundAt || quando > lastOutboundAt) lastOutboundAt = quando;
        }
      });

      const visitas = await db.collection('commitments').where('ticketIds', 'array-contains', doc.id).limit(20).get();
      const atencao = computeOperationalAttention(
        {
          ticket: { ...ticket, lastInboundAt, lastInboundMessageId, lastOutboundAt },
          commitments: visitas.docs.map(d => ({ id: d.id, ...d.data() })),
        },
        agora
      );

      resultado.calculadas += 1;
      const tipo = atencao ? atencao.kind : '(sem sinal)';
      resultado.porTipo[tipo] = (resultado.porTipo[tipo] || 0) + 1;
      const ehLegado = isLegacyAttention(atencao, agora);
      if (ehLegado) resultado.legado += 1;
      if (resultado.amostra.length < 8) {
        resultado.amostra.push({ id: doc.id, kind: tipo, dueAt: atencao?.dueAt?.toISOString() || null, legacy: ehLegado });
      }

      if (!aplicar) continue;
      // `force` grava mesmo quando nada mudou — útil para carimbar `ruleVersion` numa
      // migração de regra. Sem ele, o set abaixo só acontece quando há diferença.
      if (!forcar && ticket.operationalAttention?.ruleVersion === ATTENTION_RULE_VERSION
          && ticket.operationalAttention?.sourceId === (atencao?.sourceId ?? null)) {
        continue;
      }

      await doc.ref.set({
        lastInboundAt: lastInboundAt || null,
        lastInboundMessageId: lastInboundMessageId || null,
        lastOutboundAt: lastOutboundAt || null,
        operationalAttention: atencao
          ? {
              kind: atencao.kind,
              dueAt: atencao.dueAt,
              sourceId: atencao.sourceId,
              ruleVersion: ATTENTION_RULE_VERSION,
              legacy: ehLegado,
              computedAt: agora,
            }
          : null,
      }, { merge: true });
      resultado.gravadas += 1;
    }

    return sendJson(res, 200, {
      ok: true,
      dryRun: !aplicar,
      ...resultado,
      proximoCursor: snap.size === limite ? ultimo : null,
    });
  } catch (error) {
    sendError(res, error);
  }
}

const MORTAS_BACKFILL = new Set(['Encerrada', 'Cancelada']);

async function handleReportPdf(req, res) {
  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Método não permitido.');
    }
    await requireAuthenticatedUser(req);

    const body = await readJsonBody(req);
    const data = body?.data;
    if (!data || typeof data !== 'object') {
      throw new HttpError(400, 'Dados do relatório ausentes.');
    }

    const pdf = await buildReportPdf(data);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="relatorio-gerencial-os.pdf"');
    res.setHeader('Content-Length', String(pdf.length));
    res.end(pdf);
  } catch (error) {
    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, error);
  }
}

/**
 * A FILA DA GESTAO NO PAPEL — `?route=lista-pdf` (POST).
 *
 * Entra como `?route=` em tickets.js pelo mesmo motivo das outras: a Vercel
 * esta no teto de funcoes do plano.
 *
 * ⚠️ AQUI O CLIENTE MANDA AS LINHAS. Um retrato de UMA OS que existia aqui fazia o
 * contrario, lendo tudo do banco — foi removido depois, mas a razao de cada escolha
 * segue valendo para quem decidir o proximo documento desta familia.
 *
 * Nao e desleixo, e a mesma escolha do relatorio gerencial e pela mesma razao: quem
 * le este PDF e quem estava olhando a tela que o produziu. O pedido e literalmente
 * "como esta na tela" — sede, etapa, marcos e "parada ha" sao quatro derivacoes que
 * o front ja faz, e refaze-las aqui criaria quatro implementacoes paralelas que
 * divergem no dia em que alguem ajusta uma so. Foi exatamente assim que a moeda
 * acabou com quatro implementacoes e tres comportamentos.
 *
 * ⚠️ O QUE O SERVIDOR NAO DELEGA E O TERRITORIO. As linhas vem do cliente, mas quais
 * OS podem sair no papel e decisao daqui: cada id e conferido contra
 * `canUserAccessTicket`. Sem isso, bastaria forjar o corpo do POST para imprimir a
 * fila de outra sede.
 *
 * ⚠️ E O QUE FOR CORTADO E DECLARADO no cabecalho, nao sumido em silencio — omissao
 * calada se le como ausencia, e uma lista curta demais sem aviso vira decisao errada
 * na reuniao.
 */
async function handleListaPdf(req, res) {
  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Método não permitido.');
    }
    const user = await requireUserWithRoles(req, ['Admin', 'Gestor']);

    const body = await readJsonBody(req);
    const linhas = Array.isArray(body?.linhas) ? body.linhas : null;
    if (!linhas) {
      throw new HttpError(400, 'Lista ausente.');
    }
    // Teto grosseiro: a fila inteira sao ~207 OS. O limite existe para um corpo
    // absurdo nao virar um PDF de mil paginas gerado dentro do orcamento da funcao.
    if (linhas.length > 600) {
      throw new HttpError(413, 'Lista grande demais para o papel. Filtre antes de exportar.');
    }

    const db = getAdminDb();
    const ids = linhas.map(linha => String(linha?.[0] || '').trim().toUpperCase());

    let permitidas = new Set(ids.filter(Boolean));
    if (user.role !== 'Admin') {
      const territory = await readTerritoryCatalog(db);
      const refs = [...permitidas].map(id => db.collection('tickets').doc(id));
      const snaps = refs.length ? await db.getAll(...refs) : [];
      permitidas = new Set(
        snaps
          .filter(snap => snap.exists
            && canUserAccessTicket(user, { id: snap.id, ...snap.data() }, territory.regions, territory.sites))
          .map(snap => snap.id)
      );
    }

    const visiveis = linhas.filter((_, i) => permitidas.has(ids[i]));
    const cortadas = linhas.length - visiveis.length;

    const recorte = descreverRecorte(body?.filtros, {
      total: Number(body?.total) || linhas.length,
      exibidas: visiveis.length,
    });

    const pdf = await buildListaPdf({
      linhas: visiveis,
      contagem: recorte.contagem,
      filtros: cortadas > 0
        ? `${recorte.filtros} · ${cortadas} OS fora do seu território não entram neste documento`
        : recorte.filtros,
      geradoEm: new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Fortaleza',
      }).format(new Date()),
      geradoPor: user.name || user.email || '',
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="gestao-de-os.pdf"');
    res.setHeader('Content-Length', String(pdf.length));
    res.end(pdf);
  } catch (error) {
    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, error);
  }
}

/**
 * A CONFIRMAÇÃO DA SEDE, sem login.
 *
 * Entra como `?route=confirm-visit` dentro de tickets.js pelo mesmo motivo de
 * `commitments`: a Vercel está no teto de funções do plano, então rota nova não
 * pode virar arquivo novo.
 *
 * ⚠️ O GET NÃO ESCREVE. É a trava mais importante desta rota: filtro de segurança
 * de e-mail corporativo abre os links sozinho para checar se são seguros. Se o
 * botão do e-mail gravasse direto, o sistema registraria "não apareceu" em visitas
 * que ninguém olhou — e cobraria fornecedor que compareceu. O e-mail abre a
 * página; a página grava no POST.
 */
async function handleConfirmVisit(req, res) {
  try {
    const db = getAdminDb();
    const agora = new Date();

    // Lê o corpo UMA vez: `readJsonBody` consome o stream, e uma segunda leitura
    // devolveria vazio — o `escolha` chegaria nulo e nada seria gravado.
    const corpo = req.method === 'POST' ? await readJsonBody(req) : null;
    const token =
      req.method === 'GET'
        ? String(req.query?.token || '').trim()
        : String(corpo?.token || '').trim();

    // Teto por IP: o token tem 192 bits, mas caminho público sem teto é convite
    // para varredura. Folgado o bastante para quem recarrega a página.
    await enforceRateLimit(req, {
      bucket: 'confirm-visit',
      limit: 120,
      windowMs: 5 * 60 * 1000,
      message: 'Muitas tentativas. Aguarde alguns instantes.',
    });

    if (!token) throw new HttpError(400, 'Link incompleto.');

    const tokenSnap = await db.collection('visitConfirmTokens').doc(token).get();
    // Mesma resposta para token inexistente e token expirado: distinguir os dois
    // diria a quem varre que aquele token um dia existiu.
    const dadosDoToken = tokenSnap.exists
      ? { ...tokenSnap.data(), createdAt: toDateOrNull(tokenSnap.data()?.createdAt) }
      : null;
    if (!dadosDoToken || tokenExpirou(dadosDoToken, agora)) {
      throw new HttpError(410, 'Este link não vale mais. Peça um novo à equipe de manutenção.');
    }

    // Token gravado torto (versão antiga, migração pela metade) não pode virar 500
    // numa rota pública: `doc('')` levanta exceção do Firestore e a pessoa recebe
    // "falha interna" em vez de "peça um link novo". A resposta é a mesma do token
    // inexistente, pelo mesmo motivo de sempre: não contar nada a quem varre.
    const idDaVisita = String(dadosDoToken.commitmentId || '').trim();
    if (!idDaVisita) {
      throw new HttpError(410, 'Este link não vale mais. Peça um novo à equipe de manutenção.');
    }
    const ref = db.collection('commitments').doc(idDaVisita);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, 'Visita não encontrada.');
    const commitment = { id: snap.id, ...snap.data(), startAt: toDateOrNull(snap.data()?.startAt) };

    const resumoDasOrdens = async () => {
      const ids = (commitment.ticketIds || []).slice(0, 5);
      const docs = await Promise.all(ids.map(id => db.collection('tickets').doc(String(id)).get()));
      return docs
        .filter(d => d.exists)
        .map(d => ({ id: d.id, assunto: String(d.data()?.subject || '') }));
    };

    if (req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        pergunta: montarPergunta({
          commitment: { ...commitment, confirmedAt: toDateOrNull(commitment.confirmedAt) },
          token: dadosDoToken,
          ticketsResumo: await resumoDasOrdens(),
        }),
      });
    }

    if (req.method === 'POST') {
      const escolha = String(corpo?.escolha || '').trim();
      const check = validarEscolhaDaSede(commitment, escolha);
      if (!check.ok) {
        return sendJson(res, check.jaRespondido ? 409 : 400, {
          ok: false,
          error: check.error,
          pergunta: montarPergunta({
            commitment: { ...commitment, confirmedAt: toDateOrNull(commitment.confirmedAt) },
            token: dadosDoToken,
            ticketsResumo: await resumoDasOrdens(),
          }),
        });
      }

      /**
       * "Chegou" NÃO fecha a OS — abre a pendência de registrar o desfecho.
       *
       * A pendência mora no COMPROMISSO, não em `ticket.nextAction`. A primeira
       * versão criava uma ação por OS da visita: visita com três OS gerava três
       * cartões idênticos, e a ação carregava `commitmentId`, que a agenda
       * classifica como "Aguardando a sede" — a tarefa da gestora aparecia como
       * silêncio da sede, acusando quem já tinha respondido. (Consulta 13.)
       *
       * ⚠️ ESCRITA ÚNICA. A pendência entra no MESMO `update` da confirmação. São
       * o mesmo documento, então não há janela entre uma coisa e outra: ou a visita
       * fica respondida COM dono do desfecho, ou não fica de jeito nenhum.
       */
      let pendencia = null;
      if (check.efeito.state === COMMITMENT_STATE.ARRIVED && !check.efeito.outcome && !temPendenciaAberta(commitment)) {
        const siteId = String(commitment.siteId || commitment.sede || '').trim();
        const territorio = await readTerritoryCatalog(db);
        const regiao = territorio?.sites?.find?.(t => String(t?.id || '') === siteId)?.regionId || null;
        const ativos = (await db.collection('users').where('status', '==', 'Ativo').get()).docs.map(d => ({
          id: d.id,
          ...d.data(),
        }));
        const { dono } = donoDoAlertaDeFalta(ativos, {
          siteId,
          regiao,
          responsavelDireto: commitment.alertOwnerEmail || null,
          plantao: String(process.env.ALERTA_FALTA_PLANTAO || '').trim() || null,
          territorio,
        });
        pendencia = novaPendenciaDeDesfecho({ dono, now: agora });
      }

      const quem = String(dadosDoToken.email || '').trim() || null;

      /**
       * O HISTÓRICO É APPEND-ONLY.
       *
       * O PDF pede, com todas as letras, que o desfazer tenha "registro de quem
       * corrigiu e quando". Sobrescrevendo `confirmedBy`/`confirmedAt` a cada
       * resposta, o relato anterior sumia — e com ele a única prova de que uma
       * falta chegou a ser relatada antes de alguém corrigir. Quem contesta a falta
       * depois precisa poder ver a sequência inteira.
       *
       * `confirmedBy` continua existindo (é o que a tela e os e-mails leem), mas
       * agora é o ÚLTIMO evento, não o único.
       */
      const eventos = Array.isArray(commitment.confirmationEvents) ? commitment.confirmationEvents : [];
      eventos.push({
        em: agora,
        escolha,
        estado: check.efeito.state,
        // `convidado`, não "autor": o token prova posse do link, não identidade.
        convidado: quem,
        via: 'link-da-sede',
      });

      /**
       * ⚠️ A ESCRITA É TRANSACIONAL, com releitura do estado dentro.
       *
       * Duas respostas simultâneas — dois toques, ou o link aberto em dois
       * aparelhos — liam `agendado`, passavam as duas pela validação, e a última
       * escrita vencia em silêncio. Numa visita, isso é a diferença entre "faltou"
       * e "compareceu" decidida por ordem de chegada de pacote.
       *
       * A transação relê e revalida: quem chega depois recebe 409 e a página mostra
       * o que já ficou registrado, em vez de gravar por cima.
       */
      await db.runTransaction(async trx => {
        const atual = await trx.get(ref);
        if (!atual.exists) throw new HttpError(404, 'Visita não encontrada.');
        const conferido = validarEscolhaDaSede({ ...atual.data(), id: ref.id }, escolha);
        if (!conferido.ok) {
          throw new HttpError(409, conferido.error || 'Esta visita já foi respondida.');
        }
        trx.update(ref, {
        state: check.efeito.state,
        outcome: check.efeito.outcome,
        confirmedBy: quem,
        confirmedAt: agora,
        confirmationEvents: eventos.slice(-20),
        updatedAt: agora,
        // Fica registrado que veio da sede, e não de dentro do app: é o que permite
        // distinguir depois "a sede respondeu" de "o gestor preencheu por ela".
        //
        // O link prova POSSE DO TOKEN, nao a identidade de quem tocou (auditoria
        // consulta 12). Por isso a origem e "link da sede": quem ler o registro
        // depois precisa saber que isto e relato, nao identificacao.
        confirmedVia: 'link-da-sede',
          ...(pendencia ? { desfechoPendente: pendencia } : {}),
        });
      });

      for (const alvoId of commitment.ticketIds || []) await recomputeOperationalAttention(db, alvoId);

      const atualizado = { ...commitment, ...check.efeito, confirmedBy: quem, confirmedAt: agora };
      return sendJson(res, 200, {
        ok: true,
        pergunta: montarPergunta({
          commitment: atualizado,
          token: dadosDoToken,
          ticketsResumo: await resumoDasOrdens(),
        }),
      });
    }

    res.setHeader('Allow', 'GET, POST');
    throw new HttpError(405, 'Método não permitido.');
  } catch (error) {
    sendError(res, error);
  }
}

/**
 * A REVISÃO SEMANAL — a página do fechamento assistido.
 *
 * Mesma trava da confirmação da visita, e aqui ela pesa mais: encerrar OS é a ação
 * mais destrutiva do sistema. O e-mail NÃO encerra nada — leva para esta página, e
 * o GET não escreve. Um link que fechasse OS ao ser aberto entregaria uma limpeza
 * silenciosa do backlog ao antivírus do servidor de e-mail.
 */
async function handleRevisaoSemanal(req, res) {
  try {
    const db = getAdminDb();
    const agora = new Date();

    const corpo = req.method === 'POST' ? await readJsonBody(req) : null;
    const token = req.method === 'GET' ? String(req.query?.token || '').trim() : String(corpo?.token || '').trim();

    await enforceRateLimit(req, {
      bucket: 'revisao-semanal',
      limit: 200,
      windowMs: 5 * 60 * 1000,
      message: 'Muitas tentativas. Aguarde alguns instantes.',
    });
    if (!token) throw new HttpError(400, 'Link incompleto.');

    const tokenSnap = await db.collection('revisaoTokens').doc(token).get();
    const dadosDoToken = tokenSnap.exists
      ? { ...tokenSnap.data(), createdAt: toDateOrNull(tokenSnap.data()?.createdAt) }
      : null;
    // Uma semana: o e-mail é semanal, e um link que morre antes do próximo faria a
    // gestora abrir na sexta e encontrar porta fechada.
    if (!dadosDoToken || tokenExpirou(dadosDoToken, agora, 7 * 24)) {
      throw new HttpError(410, 'Este link não vale mais. O próximo resumo chega na semana que vem.');
    }

    const idsDoLote = (dadosDoToken.ticketIds || []).map(String);

    const lerOrdens = async () => {
      const docs = await Promise.all(idsDoLote.map(id => db.collection('tickets').doc(id).get()));
      return docs
        .filter(d => d.exists)
        .map(d => {
          const t = { id: d.id, ...d.data(), updatedAt: toDateOrNull(d.data()?.updatedAt) };
          const marca = t.fechamentoAssistido;
          return {
            id: t.id,
            assunto: String(t.subject || ''),
            sede: String(t.sede || ''),
            status: String(t.status || ''),
            dias: diasParada(t, agora),
            encerradaAqui: Boolean(marca?.em),
            podeDesfazer: podeDesfazer({ ...t, fechamentoAssistido: marca ? { ...marca, em: toDateOrNull(marca.em) } : null }, agora),
            adiadaAte: t.revisaoAdiadaAte ? String(toDateOrNull(t.revisaoAdiadaAte)?.toISOString() || '') : null,
          };
        });
    };

    if (req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        gestora: { nome: dadosDoToken.nome || null, email: dadosDoToken.email || null },
        ordens: await lerOrdens(),
      });
    }

    if (req.method === 'POST') {
      const ticketId = String(corpo?.ticketId || '').trim();
      const resposta = String(corpo?.resposta || '').trim();
      // O token delimita o que este link pode tocar: sem isto, quem o tivesse
      // encerraria qualquer OS do sistema mandando outro id.
      if (!idsDoLote.includes(ticketId)) throw new HttpError(403, 'Esta OS não faz parte deste resumo.');

      const ref = db.collection('tickets').doc(ticketId);
      const snap = await ref.get();
      if (!snap.exists) throw new HttpError(404, 'OS não encontrada.');
      const ticket = { id: snap.id, ...snap.data() };

      if (resposta === RESPOSTA.DESFAZER) {
        const marca = ticket.fechamentoAssistido;
        const normalizada = marca ? { ...marca, em: toDateOrNull(marca.em) } : null;
        if (!podeDesfazer({ ...ticket, fechamentoAssistido: normalizada }, agora)) {
          throw new HttpError(409, 'Esta OS não pode mais ser reaberta por este link.');
        }
        const efeito = efeitoDaResposta(RESPOSTA.DESFAZER, { now: agora, statusAnterior: normalizada?.statusAnterior });
        /**
         * ⚠️ REABRIR LIMPA O `closedAt` — e este ramo não limpava.
         *
         * O resto do sistema já segue a regra, e ela está escrita no teste de
         * integração dos marcos: o `closedAt` responde "está fechada AGORA", então
         * reabertura o zera enquanto o MARCO de encerramento permanece (o histórico
         * é do que aconteceu, não do que está valendo).
         *
         * Aqui a OS voltava para a etapa anterior carregando o `closedAt` da
         * limpeza: aberta na tela e fechada no gráfico de encerramentos. É o mesmo
         * defeito que o comentário logo abaixo descreve, ao contrário — e o
         * `stageEnteredAt` precisa andar pelo mesmo motivo, porque a OS entrou numa
         * etapa nova.
         */
        const extrasDoDesfazer = {};
        if (efeito.status && efeito.status !== ticket.status) {
          extrasDoDesfazer.stageEnteredAt = agora;
          // `closedRegisteredAt` anda junto: o prazo do link público conta dele.
          if (CLOSED_STATUSES.has(efeito.status)) {
            extrasDoDesfazer.closedAt = agora;
            extrasDoDesfazer.closedRegisteredAt = agora;
          } else if (CLOSED_STATUSES.has(String(ticket.status || ''))) {
            extrasDoDesfazer.closedAt = null;
            extrasDoDesfazer.closedRegisteredAt = null;
            extrasDoDesfazer.avaliacao = null;
            extrasDoDesfazer.avaliacaoToken = null;
          }
        }
        await ref.update({
          ...efeito,
          ...extrasDoDesfazer,
          revisaoRespondidaPor: String(dadosDoToken.email || '') || null,
        });
        return sendJson(res, 200, { ok: true, ordens: await lerOrdens() });
      }

      // ⚠️ `ticketAtual` NÃO é opcional. Sem ele, `efeitoDaResposta` não tem como
      // preservar o tempo parado nem ler o contador, e o adiamento zerava os dois —
      // a correção existia só no teste, que passava o objeto. (Consulta 13.)
      const efeito = efeitoDaResposta(resposta, {
        now: agora,
        statusAnterior: String(ticket.status || ''),
        ticketAtual: ticket,
      });
      if (!efeito) throw new HttpError(400, 'Resposta desconhecida.');

      /**
       * ENCERRAR AQUI PASSA PELA MESMA TRANSIÇÃO DO RESTO DO SISTEMA.
       *
       * ⚠️ Antes esta rota mudava só o `status`. A auditoria (consulta 13) mostrou
       * que isso repete um defeito histórico conhecido do projeto: sem `closedAt`,
       * `stageEnteredAt` e `marcos`, a OS some do gráfico de encerramentos — foi
       * exatamente assim que 92 de 92 OS fechadas apareceram como zero, por meses,
       * sem ninguém notar. Uma limpeza que não aparece no indicador que ela existe
       * para mover não serve para nada.
       */
      const extras = {};
      if (efeito.status && efeito.status !== ticket.status) {
        extras.stageEnteredAt = agora;
        if (CLOSED_STATUSES.has(efeito.status)) {
          extras.closedAt = agora;
          extras.closedRegisteredAt = agora;
        } else if (CLOSED_STATUSES.has(String(ticket.status || ''))) {
          extras.closedAt = null;
          extras.closedRegisteredAt = null;
          extras.avaliacao = null;
          extras.avaliacaoToken = null;
        }
        const marcos = addStageMarco(ticket.marcos, efeito.status, agora);
        if (marcos) extras.marcos = marcos;
        const semData = aplicarMarcosSemData(marcos || ticket.marcos, ticket.marcosSemData, efeito.status);
        if (semData) extras.marcosSemData = semData;
      }

      // Quem respondeu fica gravado em TODOS os casos: é o que faz a limpeza ter
      // autor, e sem autor ninguém consegue dizer depois o que foi fechado e por quem.
      const autor = String(dadosDoToken.email || '') || null;
      await ref.update({ ...efeito, ...extras, revisaoRespondidaPor: autor });

      /**
       * OS encerrada não deixa visita marcada de pé.
       *
       * Sem isto o fornecedor apareceria para um serviço que já não existe — com
       * deslocamento cobrado —, ou seria marcado como faltoso numa visita que a
       * própria manutenção cancelou. É o mesmo motivo pelo qual "resolvido pela
       * sede" cancela o compromisso.
       */
      if (efeito.status && CLOSED_STATUSES.has(efeito.status)) {
        const visitas = await db
          .collection('commitments')
          .where('ticketIds', 'array-contains', ticketId)
          .get();
        for (const doc of visitas.docs) {
          const estado = String(doc.data()?.state || '');
          if (estado === 'agendado' || estado === 'sem-confirmacao') {
            await doc.ref.update({
              state: 'cancelado',
              canceladaPor: 'os-encerrada-na-revisao',
              updatedAt: agora,
            });
          }
        }
      }

      if (autor) {
        await writeAuditLog({
          action: efeito.status === 'Encerrada' ? 'ticket.close.revisao-semanal' : 'ticket.revisao-semanal',
          actor: autor,
          entity: 'ticket',
          entityId: ticketId,
          before: { status: String(ticket.status || '') },
          after: { resposta, status: efeito.status || String(ticket.status || '') },
          // O link prova posse do token, não a identidade: a origem fica no registro.
          metadata: { via: 'link-da-revisao' },
        }).catch(() => {});
      }

      return sendJson(res, 200, { ok: true, ordens: await lerOrdens() });
    }

    res.setHeader('Allow', 'GET, POST');
    throw new HttpError(405, 'Método não permitido.');
  } catch (error) {
    sendError(res, error);
  }
}

/**
 * AS AÇÕES DA OS — `POST /api/tickets?route=acao` (F2.0, 02/12/2026).
 *
 * O PATCH recebe o documento montado pela tela e tenta deduzir a intenção ("mudou o
 * status? então foi uma troca de etapa, e o histórico que veio junto é dela"). A ação diz
 * a intenção — `{ id, acao: 'trocar-etapa', chave, dados: { etapa, motivo?, … } }` — e o
 * servidor decide o resto sobre o estado que ELE lê, na transação. A tabela de quem pode
 * o quê mora em `api/_lib/acoesDaOs.js`, que a tela também importa.
 *
 * Requisitos do `seguranca` (parecer F2.0, R1–R12): papel e ator só do token; ação, etapa,
 * chave e id em formato fechado; fora do escopo responde IGUAL a inexistente, antes de
 * qualquer validação que dependa do estado; tudo decidido sobre o snapshot da transação;
 * mesma chave + mesmo pedido = 200 sem efeito.
 */
const OS_NAO_ENCONTRADA = 'OS não encontrada.';
const MENSAGEM_CAMPO_APOSENTADO = 'Anexo não entra mais pela atualização da OS: use a ação escrever.';
const MENSAGEM_DIRETOR_DA_OS_APOSENTADO = 'O diretor da OS não existe mais: atualize a página e salve de novo.';
// [chave do PATCH, mensagem]. Lista, não objeto: a busca é por `hasOwnProperty` no corpo.
const CAMPOS_APOSENTADOS_DO_PATCH = Object.freeze([
  ['attachments', MENSAGEM_CAMPO_APOSENTADO],
  ['directorIds', MENSAGEM_DIRETOR_DA_OS_APOSENTADO],
  ['directorEmails', MENSAGEM_DIRETOR_DA_OS_APOSENTADO],
  ['directorCcEmails', MENSAGEM_DIRETOR_DA_OS_APOSENTADO],
]);

async function handleAcaoDaOs(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, codigo: 'metodo-nao-permitido', error: 'Método não permitido.' });
    }
    // R1: quem é e que papel tem vem do TOKEN. actor/ator/sender do corpo não são lidos.
    const user = await requireAuthenticatedUser(req);
    const body = await readJsonBody(req);
    const corpo = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    // R2: nome exato, tabela em Map. Papel conferido ANTES de ler a OS.
    const descrever = acaoDaOs(corpo.acao) ? DESCRICOES_DAS_ACOES.get(corpo.acao) : null;
    if (!descrever) {
      return sendJson(res, 400, { ok: false, codigo: 'acao-desconhecida', error: 'Ação desconhecida.' });
    }
    if (!podeExecutarAcao(corpo.acao, user.role)) {
      return sendJson(res, 403, { ok: false, codigo: 'papel', error: 'Seu perfil não pode executar esta ação.' });
    }
    return await executarAcaoDaOs(res, getAdminDb(), user, corpo, descrever());
  } catch (error) {
    return sendError(res, error, 'Falha na ação da OS.');
  }
}

const CHAVE_EM_USO = Object.freeze([409, 'chave-em-uso', 'Esta chave já foi usada em outro pedido.']);

/**
 * O ESQUELETO DE TODA AÇÃO DA OS (extraído na F2.2a, 03/12/2026, quando a 2ª ação entrou).
 *
 * O que é IGUAL em toda ação mora aqui, uma vez só:
 *  - o papel da AÇÃO já foi conferido pelo token em `handleAcaoDaOs` (R1/R2);
 *  - id, chave e `dados` em formato fechado, ANTES de ler qualquer coisa;
 *  - fora do escopo responde IGUAL a inexistente (R3), antes de qualquer validação que
 *    dependa da OS — a diferença fica só na auditoria;
 *  - idempotência na MESMA transação (R7): a chave é o id da entrada de histórico, e o
 *    escritor dela faz merge. Mesma chave + mesmo pedido = `repetida` (200 sem efeito);
 *    outro pedido, ou entrada alheia com o mesmo id, = 409 — nunca sobrescrita;
 *  - toda recusa auditada em `tickets.acao.rejected`, com o `codigo` também na resposta
 *    (R12, F2.0b; a tabela é `CODIGOS_DE_RECUSA_DA_ACAO`, acoesDaOs.js);
 *  - a atenção recalculada (também na repetição) e a OS devolvida pelo mesmo serializador
 *    e projeção da listagem.
 *
 * O que muda por ação vem na DESCRIÇÃO:
 *  - `nome`, `chaveValida(chave)`, `mensagemDaChaveInvalida`;
 *  - `idsDerivados(chave)`: outras entradas que a ação cria a partir da chave — ocupadas
 *    por outra entrada também é conflito (o mesmo merge as sobrescreveria);
 *  - `validar(dados, { user, id })` → `{ pedido }` ou `{ recusa: [http, codigo, mensagem] }`;
 *  - `impressao(pedido)`: o que torna duas chamadas "o mesmo pedido";
 *  - `aplicar(tx, contexto)`: decide e grava sobre o snapshot DESTA transação, depois do
 *    escopo e da chave. Devolve o resultado, ou `{ recusa }`. Leituras antes da 1ª escrita;
 *  - `auditoria(resultado, contexto)` → `{ action, before, after }` do sucesso;
 *  - `extrasDaResposta(resultado)`, opcional.
 */
async function executarAcaoDaOs(res, db, user, corpo, acao) {
  const actor = resolveActor(user);
  const rotuloDoAtor = buildActorLabel(user, actor);
  const { id, chave } = corpo;
  const idValido = idDaOsValido(id);

  // R12: a recusa também vira registro — sem dado pessoal, só o que ajuda a entender.
  // F2.0b: o `codigo` sai também na resposta, para a tela decidir. O 4º elemento só existe
  // no escopo: a auditoria diz `fora-do-escopo`, a resposta diz `nao-encontrada` (R3).
  const recusar = async ([status, codigo, mensagem, codigoDaResposta = codigo]) => {
    await writeAuditLog({
      actor: rotuloDoAtor,
      action: 'tickets.acao.rejected',
      entity: 'ticket',
      entityId: idValido ? id : null,
      before: { acao: acao.nome, motivo: codigo, chave: acao.chaveValida(chave) ? chave : null, papel: user.role },
      after: null,
    });
    return sendJson(res, status, { ok: false, codigo: codigoDaResposta, error: mensagem });
  };

  // ── O que não depende do estado da OS: conferido antes de ler qualquer coisa ──
  if (!idValido) return recusar([400, 'id-invalido', 'id da OS inválido.']);
  if (!acao.chaveValida(chave)) return recusar([400, 'chave-invalida', acao.mensagemDaChaveInvalida]);
  const dados = corpo.dados;
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
    return recusar([400, 'dados-invalidos', 'dados é obrigatório.']);
  }
  const lido = acao.validar(dados, { user, id });
  if (lido.recusa) return recusar(lido.recusa);
  const { pedido } = lido;
  const impressao = acao.impressao(pedido);
  const docRef = db.collection('tickets').doc(id);
  const territory = user.role === 'Admin' ? { regions: [], sites: [] } : await readTerritoryCatalog(db);
  const contexto = { db, id, chave, user, actor, rotuloDoAtor, pedido, impressao, docRef };

  const r = await db.runTransaction(async tx => {
    const snap = await tx.get(docRef);
    if (!snap.exists) return { recusa: [404, 'nao-encontrada', OS_NAO_ENCONTRADA] };
    const data = snap.data() || {};
    // R3: escopo ANTES de qualquer validação que dependa do estado — senão "voltar sem
    // motivo" responderia 400 e contaria a etapa de uma OS de outra região.
    if (!canUserAccessTicket(user, { id: snap.id, ...data }, territory.regions, territory.sites)) {
      return { recusa: [404, 'fora-do-escopo', OS_NAO_ENCONTRADA, 'nao-encontrada'] };
    }
    // R7: idempotência ANTES da regra da ação, na mesma transação.
    const [entradaSnap, ...derivadas] = await tx.getAll(
      ...[chave, ...acao.idsDerivados(chave)].map(entrada => ticketHistoryEntryRef(docRef, entrada))
    );
    if (entradaSnap.exists) {
      const gravada = entradaSnap.data()?.acao;
      const mesmoPedido = gravada?.tipo === acao.nome && gravada?.chave === chave && gravada?.impressao === impressao;
      return mesmoPedido ? { repetida: true } : { recusa: CHAVE_EM_USO };
    }
    if (derivadas.some(derivada => derivada.exists)) return { recusa: CHAVE_EM_USO };
    return acao.aplicar(tx, { ...contexto, data });
  });

  if (r.recusa) return recusar(r.recusa);
  if (!r.repetida) {
    await writeAuditLog({ actor: rotuloDoAtor, entity: 'ticket', entityId: id, ...acao.auditoria(r, contexto) });
  }
  // Também na repetição: se a 1ª tentativa caiu DEPOIS do commit (aqui), a nova tentativa
  // com a mesma chave é "repetida" e não passaria mais por este ponto. Recalcular é idempotente.
  await recomputeOperationalAttention(db, id);

  // R12: a OS como ficou, pelo mesmo serializador e projeção da listagem.
  const depois = await docRef.get();
  const ticket = projetarOsParaPapel(serializeTicketForApi({ id, ...(depois.data() || {}) }), user);
  return sendJson(res, 200, {
    ok: true,
    ...(r.repetida ? { repetida: true } : {}),
    ticket,
    ...(acao.extrasDaResposta ? await acao.extrasDaResposta(r, contexto) : {}),
  });
}

// ── trocar-etapa (F2.0) ──────────────────────────────────────────────────────────

const TROCAR_ETAPA = Object.freeze({
  nome: 'trocar-etapa',
  chaveValida: chaveDaAcaoValida,
  mensagemDaChaveInvalida: 'chave inválida: use etapa-<uuid>.',
  // A linha pública (transição com motivo) e a entrada do local têm id derivado da chave.
  idsDerivados: chave => [`${chave}-publica`, `${chave}-local`],
  validar: lerPedidoDeTrocaDeEtapa,
  impressao: pedido => impressaoDoPedido({
    etapa: pedido.etapa,
    motivo: pedido.motivo,
    classificacao: pedido.classificacao,
    data: pedido.dataInformada || null,
    de: pedido.de ?? null,
    avisar: pedido.avisar,
    destinatarios: pedido.destinatarios,
    local: pedido.local,
  }),
  aplicar: aplicarTrocaDeEtapa,
  auditoria: (r, { chave, user, pedido }) => ({
    action: 'tickets.status.change',
    before: r.before,
    after: {
      ...r.before,
      ...r.payload,
      acao: { tipo: 'trocar-etapa', chave, motivo: pedido.motivo, uid: user.uid || null, papel: user.role },
      avisoDeEtapa: { avisarSolicitante: pedido.avisar, destinatarios: pedido.destinatarios, outboxKey: r.aviso?.outboxKey || null },
    },
  }),
  extrasDaResposta: r => (r.aviso ? { avisoDeEtapa: r.aviso } : {}),
});

function lerPedidoDeTrocaDeEtapa(dados) {
  // R4: igualdade exata com uma das oito etapas; nada de status cru.
  if (!etapaDeDestinoValida(dados.etapa)) return { recusa: [400, 'etapa-invalida', 'Etapa inválida.'] };
  // R9: `de` é pré-condição opcional — a etapa que a tela mostrava quando a pessoa decidiu.
  if (dados.de !== undefined && !etapaDeDestinoValida(dados.de)) {
    return { recusa: [400, 'de-invalido', 'Etapa de origem inválida.'] };
  }
  // R5
  const lidoMotivo = lerMotivo(dados.motivo);
  if (lidoMotivo.erro) return { recusa: [400, 'motivo-invalido', lidoMotivo.erro] };
  // R6 (a forma; o catálogo é conferido na transação)
  const lidaClassificacao = lerClassificacao(dados.classificacao);
  if (lidaClassificacao.erro) return { recusa: [400, 'classificacao-invalida', lidaClassificacao.erro] };
  // R8: só string. `['2026-12-01']` viraria data pelo String() do resolvedor.
  if (dados.data !== undefined && dados.data !== null && typeof dados.data !== 'string') {
    return { recusa: [400, 'data-invalida', 'Data da etapa inválida: use AAAA-MM-DD.'] };
  }
  const dataInformada = typeof dados.data === 'string' ? dados.data.trim() : '';
  // R11: só `=== false` cala; a lista passa pela MESMA validação do PATCH.
  const avisar = dados.avisar !== false;
  let destinatarios = null;
  if (dados.destinatarios !== undefined && avisar) {
    const validacao = validarDestinatarios(dados.destinatarios);
    if (validacao.erro) return { recusa: [400, 'destinatarios-invalidos', validacao.erro] };
    destinatarios = validacao.lista;
  }
  // O local (18/12/2026): a forma é conferida sempre; se ele é exigido ou ignorado, só a
  // transação sabe (`pedeLocal`).
  let local = null;
  if (dados.local !== undefined && dados.local !== null) {
    if (typeof dados.local !== 'object' || Array.isArray(dados.local)) {
      return { recusa: [400, 'local-invalido', 'Local inválido: informe ambientes e andar.'] };
    }
    const lidoLocal = lerLocalDaOs(dados.local);
    if (lidoLocal.codigo) return { recusa: [400, lidoLocal.codigo, lidoLocal.erro] };
    local = lidoLocal.local;
  }
  return {
    pedido: {
      etapa: dados.etapa,
      de: dados.de,
      motivo: lidoMotivo.motivo,
      classificacao: lidaClassificacao.classificacao,
      dataInformada,
      avisar,
      destinatarios,
      local,
      statusDestino: statusCanonicoDaEtapa(dados.etapa),
    },
  };
}

// R9: tudo decidido sobre o snapshot DESTA transação. Leituras (catálogo) antes da
// primeira escrita — exigência do Firestore.
async function aplicarTrocaDeEtapa(tx, { db, id, chave, user, actor, rotuloDoAtor, pedido, impressao, data, docRef }) {
  const { etapa, motivo, classificacao, dataInformada, avisar, destinatarios, statusDestino } = pedido;
  const idDaLinhaPublica = `${chave}-publica`;

  const etapaAtual = etapaDe(data.status);
  if (pedido.de !== undefined && etapaAtual !== pedido.de) {
    return { recusa: [409, 'etapa-mudou', 'A OS mudou de etapa. Recarregue antes de decidir.'] };
  }
  // R4: a mesma etapa reescreveria o status canônico e zeraria o relógio da etapa.
  if (etapaAtual === etapa) return { recusa: [409, 'mesma-etapa', 'A OS já está nesta etapa.'] };
  // ⚠️ GUARDA G (F3.5, 14/12/2026): de Nova OS só se sai pelo ACEITE (ação `aceitar`, que
  // grava equipe, urgência e local) ou cancelando. Depois do escopo e da chave, e também
  // para o Admin: pular a triagem deixava a OS andar sem local nem equipe.
  if (etapaAtual === ETAPA.NOVA && etapa !== ETAPA.CANCELADA) {
    return { recusa: [409, 'use-aceitar', 'Para tirar a OS de Nova OS, aceite pela triagem (ou cancele).'] };
  }
  // R5 / R10: voltar, cancelar e reabrir pedem motivo (pular adiante deixou de pedir em 08/12).
  if (!motivo && motivoExigido(data.status, etapa)) {
    return { recusa: [400, 'motivo-ausente', 'Informe o motivo: voltar, cancelar ou reabrir pede explicação.'] };
  }
  // O LOCAL DE QUEM NÃO TEM (dono, 18/12/2026): a OS que saiu de Nova OS antes do Triar ganha
  // Ambiente e Andar ao avançar. Vem ANTES da classificação: faltando os dois, `sem-local` sai
  // primeiro, e nada é gravado pela metade. Quem já tem NÃO é sobrescrito (outra pessoa pode
  // ter preenchido no meio; corrigir é `corrigir-local`), e voltar/cancelar/reabrir ignora.
  const faltaLocal = pedeLocal(data, etapa);
  if (faltaLocal && !pedido.local) {
    return { recusa: [409, 'sem-local', 'Informe o ambiente e o andar para avançar.'] };
  }
  const local = faltaLocal ? pedido.local : null;

  // R6: classificação contra o catálogo — a que veio agora, ou a já gravada. Exigida
  // pelo DESTINO: de Orçamento em diante, venha de onde vier (decisão do dono).
  let classificacaoGravada = null;
  if (classificacao || exigeClassificacao(statusDestino)) {
    const alvo = classificacao || { macroServiceId: data.macroServiceId, serviceCatalogId: data.serviceCatalogId };
    const conferida = await conferirClassificacao(tx, db, alvo);
    if (!conferida.ok) {
      return classificacao
        ? { recusa: [400, 'classificacao-fora-do-catalogo', 'Classificação fora do catálogo de serviços.'] }
        : { recusa: [409, 'sem-classificacao', 'Classifique o serviço para avançar.'] };
    }
    if (classificacao) {
      // Os nomes vêm do CATÁLOGO, nunca do corpo.
      classificacaoGravada = {
        macroServiceId: classificacao.macroServiceId,
        macroServiceName: conferida.nomes.macroServiceName,
        serviceCatalogId: classificacao.serviceCatalogId,
        serviceCatalogName: conferida.nomes.serviceCatalogName,
      };
    }
  }

  // R8: sem data de abertura não há contra o que conferir a data informada.
  if (dataInformada && !(toDateOrNull(data.time) || toDateOrNull(data.createdAt))) {
    return { recusa: [400, 'data-sem-abertura', 'A OS não tem data de abertura: informe a etapa sem data.'] };
  }

  const transicao = aplicarTransicaoDeEtapa({
    db,
    ticketId: id,
    data,
    status: statusDestino,
    user,
    rotuloDoAtor,
    statusDate: dataInformada || undefined,
    avisarSolicitante: avisar,
    destinatariosDoAviso: destinatarios,
    ticketDepois: { ...data, ...(classificacaoGravada || {}), status: statusDestino },
    outboxKey: chave,
  });
  if (transicao.recusa) {
    const recusa = transicao.recusa;
    if (recusa.invalidStatusDate) return { recusa: [400, 'data-da-etapa-invalida', recusa.invalidStatusDate] };
    return { recusa: [409, 'transicao-nao-permitida', 'Transição não permitida.'] };
  }

  const agora = new Date();
  // O status vai aqui: o módulo devolve só o que a transição MUDA além dele (no PATCH
  // o status já vinha em `updates`).
  const payload = {
    status: statusDestino,
    ...transicao.mudancas,
    ...(classificacaoGravada || {}),
    ...(local ? camposDoLocal(data, local) : {}),
    updatedAt: agora,
  };

  // R10: reabrir descarta a avaliação do encerramento que deixou de existir — mas a
  // nota não some: vai para `avaliacoesAnteriores`, campo só do servidor (fora da
  // allow-list do PATCH). Senão reabrir seria o jeito de apagar avaliação ruim.
  if (CLOSED_STATUSES.has(data.status) && !CLOSED_STATUSES.has(statusDestino) && data.avaliacao) {
    const anteriores = Array.isArray(data.avaliacoesAnteriores) ? data.avaliacoesAnteriores : [];
    payload.avaliacoesAnteriores = [
      ...anteriores,
      {
        ...data.avaliacao,
        // ISO, não Timestamp: o campo sai na API como está (serializeTicketForApi não o conhece).
        em: toDateOrNull(data.avaliacao.em)?.toISOString() || null,
        descartadaEm: agora.toISOString(),
        chave,
      },
    ];
  }

  // A entrada de histórico tem o id da CHAVE: é ela que a próxima repetição encontra.
  const sender = actorHistoryLabel(user, actor);
  const automatica = buildAutomaticStatusHistoryEntry(sender, data.status || 'Sem status', statusDestino);
  const entrada = {
    id: chave,
    type: 'system',
    sender,
    time: agora,
    // R5: com motivo, INTERNA. A página pública apaga o trecho entre aspas antes de
    // procurar valor sensível — "orçamento de R$ 12.480" entre aspas vazaria.
    ...(motivo
      ? { text: `Etapa alterada de "${etapaAtual || 'Sem etapa'}" para "${etapa}". Motivo: ${motivo}`, visibility: 'internal', motivo }
      : { text: automatica.text, visibility: automatica.visibility }),
    acao: { tipo: 'trocar-etapa', chave, impressao },
  };
  // ⚠️ COM MOTIVO, A LINHA PÚBLICA NÃO SOME (F2.0b, 03/12/2026). A entrada acima fica
  // interna (leva o motivo), e sem esta o solicitante perdia "OS encerrada.", "Execução
  // iniciada." etc. justamente quando alguém pulou, voltou ou reabriu. É a MESMA entrada
  // automática do caminho sem motivo (`buildAutomaticStatusHistoryEntry`, a função do PATCH),
  // e só existe se ela for pública. Sem `acao`: a repetição é reconhecida pela entrada da
  // chave, e as duas nascem na mesma transação.
  // Exceção, Cancelada (decisão do dono): "OS cancelada." com remetente "Sistema" — o
  // `sender` também sai na página pública, e o solicitante não vê quem cancelou.
  const linhaPublica = motivo && automatica.visibility === 'public'
    ? {
        ...automatica,
        id: idDaLinhaPublica,
        time: agora,
        ...(statusDestino === TICKET_STATUS.CANCELED ? { sender: 'Sistema' } : {}),
      }
    : null;
  // O local em entrada INTERNA própria: na linha da etapa, que pode ser pública, o que a
  // pessoa digitou no detalhe iria para o solicitante.
  const entradaDoLocal = local && {
    id: `${chave}-local`,
    type: 'system',
    sender,
    time: agora,
    visibility: 'internal',
    text: `Local informado na troca de etapa: ${descreverLocal(local.ambientes, local.andar, local.detalhe)}.`,
  };
  const novas = [linhaPublica, entradaDoLocal, entrada].filter(Boolean);
  const freshHistory = Array.isArray(data.history) ? data.history : [];
  payload.history = boundEmbeddedHistory([...freshHistory, ...novas], data.historySubcollectionReady === true);

  writeTicketHistoryEntries(tx, docRef, novas);
  tx.set(docRef, payload, { merge: true });
  if (transicao.itemDoAviso) tx.set(transicao.itemDoAviso.ref, transicao.itemDoAviso.dados);
  return {
    before: data,
    payload,
    aviso: transicao.itemDoAviso ? { outboxKey: transicao.itemDoAviso.outboxKey, agora: transicao.itemDoAviso.agora } : null,
  };
}

// ── escrever (F2.2a, 03/12/2026) ─────────────────────────────────────────────────

/**
 * ESCREVER NA OS: nota interna ou resposta ao solicitante. (A mensagem à Diretoria saiu em
 * 04/12/2026, com o papel Diretor; pedir esse modo é `modo-invalido`.)
 *
 * Até aqui elas iam pelo PATCH genérico e levavam junto campos montados quando a tela
 * abriu a OS — urgência, equipe, diretores, CC e a lista INTEIRA de anexos (escrita
 * perdida: o anexo que outra pessoa subiu depois sumia da OS). A ação grava só a entrada
 * e acrescenta os anexos sobre o que ela lê na transação.
 *
 * Parecer do `seguranca` (M3–M9): papel por modo antes de ler a OS; o servidor decide
 * tipo, visibilidade, canal, remetente e hora; cada anexo é remontado do bucket (do
 * cliente só `path` e `name`); texto conferido com teto; auditoria SEM o texto.
 *
 * ⚠️ O E-MAIL DA RESPOSTA NASCE AQUI (F2.2b-1, 09/12/2026). Até então a tela, depois do
 * sucesso da ação, montava e mandava o e-mail pelo route=send livre (destinatário, cópias
 * e html do cliente — o C13), e o texto do e-mail podia diferir do gravado. Agora o modo
 * `solicitante` cria, NA MESMA TRANSAÇÃO da entrada, o item `${id}__${chave}` da outbox
 * (tipo `ticket.reply.requester`), só com referências; o despacho (mail.js) monta o e-mail
 * da OS relida e da entrada gravada. A tela só pede a entrega pelo `outboxKey`; se a aba
 * fechar, o worker entrega. A nota interna não cria item: a garantia é do servidor.
 *
 * ⚠️ ARQUIVO ÓRFÃO (decisão do Chefe, Q2): se a ação recusa, o arquivo que a tela já subiu
 * fica no bucket sem referência. Não é baixável (o download exige referência) nem vai por
 * e-mail (idem, M2); a limpeza é o script manual.
 */
function descreverEscrita() {
  // Metadado do bucket por caminho, guardado entre as tentativas da transação (ela repete
  // na disputa, e o arquivo não muda de uma para outra).
  const metadados = new Map();
  return {
    nome: 'escrever',
    chaveValida: chaveDaNotaValida,
    mensagemDaChaveInvalida: 'chave inválida: use nota-<uuid>.',
    idsDerivados: () => [],
    validar: lerPedidoDeEscrita,
    impressao: impressaoDaEscrita,
    aplicar: (tx, contexto) => aplicarEscrita(tx, contexto, metadados),
    // M9: SEM o texto (pode ter dado pessoal, e a trilha guarda por mais tempo que a OS).
    auditoria: (r, { chave, user, pedido }) => ({
      action: 'tickets.escrever',
      before: null,
      after: {
        modo: pedido.modo,
        chave,
        tamanho: [...pedido.texto].length,
        anexos: r.anexos.length,
        caminhos: r.anexos.map(anexo => anexo.path),
        uid: user.uid || null,
        papel: user.role,
        // Mede a F2.2b-1: respostas públicas × itens na fila (a diferença é só sem-destinatario).
        email: r.email ? (r.email.outboxKey ? 'na-fila' : 'sem-destinatario') : null,
      },
    }),
    // Contrato com a tela (F2.2b-1): `email` só no modo solicitante — `{ outboxKey }` para
    // pedir a entrega, ou `{ semDestinatario: true }`. Na repetição, o item é relido: a 1ª
    // tentativa pode ter gravado e perdido a resposta, e a tela ainda precisa da chave.
    extrasDaResposta: async (r, { db, id, chave, pedido }) => {
      if (pedido.modo !== 'solicitante') return {};
      if (!r.repetida) return r.email ? { email: r.email } : {};
      const item = await db.collection('emailOutbox').doc(`${id}__${chave}`).get();
      return { email: item.exists ? { outboxKey: chave } : { semDestinatario: true } };
    },
  };
}

// O contador do limite de respostas, por pessoa. Hash como o do IP em rateLimit.js.
function limiteDeRespostasRef(db, user) {
  const quem = createHash('sha256').update(`resposta-ao-solicitante:${user.uid || user.email || ''}`).digest('hex').slice(0, 40);
  return db.collection('rateLimits').doc(`resposta-ao-solicitante__${quem}`);
}

function lerPedidoDeEscrita(dados, { user, id }) {
  // M3: o modo pelo nome exato, e o papel DO MODO antes de ler a OS — papel sem o modo
  // recebe 403 sem saber se a OS existe ou é dele.
  if (!modoDeEscrita(dados.modo)) {
    return { recusa: [400, 'modo-invalido', 'Modo inválido: use interna ou solicitante.'] };
  }
  if (!podeEscreverNoModo(dados.modo, user.role)) {
    return { recusa: [403, 'papel', 'Seu perfil não pode escrever neste modo.'] };
  }
  // M6
  const lidoTexto = lerTextoDaNota(dados.texto);
  if (lidoTexto.erro) return { recusa: [400, 'texto-invalido', lidoTexto.erro] };
  // M4 (a forma; a existência no bucket é conferida depois do escopo)
  const lidos = lerAnexosDaNota(dados.anexos, id);
  if (lidos.erro) return { recusa: [400, lidos.codigo, lidos.erro] };
  // ⚠️ ARQUIVO DA PASTA INTERNA PODE IR AO SOLICITANTE (decisão do dono, 09/12/2026). O
  // `seguranca` propôs recusar (um orçamento interno sairia por engano), mas a Caixa sobe a
  // foto inserida no canal da aba aberta — quem insere em "Nota Interna" e troca para
  // "Mensagem aos Interessados" teria erro e anexaria de novo. Quem envia escolheu o arquivo,
  // e ele aparece na mensagem; o ganho não pagava o atrito (escrever.mjs #22).
  // Risco aceito junto (seguranca R3, 10/12): quem tem a OS no escopo e sabe o CAMINHO exato
  // de um arquivo em `internal/` — inclusive um órfão de ação recusada de outra pessoa — pode
  // mandá-lo ao solicitante. Para fechar: aceitar de `internal/` só o já referenciado na OS.
  return { pedido: { modo: dados.modo, texto: lidoTexto.texto, anexos: lidos.anexos } };
}

/** M7: modo + texto normalizado + caminhos ordenados. O nome do arquivo não muda o pedido. */
function impressaoDaEscrita(pedido) {
  const canonico = JSON.stringify([pedido.modo, pedido.texto, pedido.anexos.map(anexo => anexo.path).sort()]);
  return createHash('sha256').update(canonico).digest('hex').slice(0, 32);
}

async function lerMetadadoDoArquivo(path) {
  try {
    const [metadado] = await getStorage().bucket().file(path).getMetadata();
    return metadado;
  } catch (erro) {
    // Só "não existe" é recusa do pedido; Storage fora do ar é erro do servidor (500).
    if (erro?.code === 404) return null;
    throw erro;
  }
}

async function aplicarEscrita(tx, { db, id, chave, user, actor, rotuloDoAtor, pedido, impressao, data, docRef }, metadados) {
  // Vazio é conferido DEPOIS do escopo (parecer, caso 9): fora dele, a resposta é a da OS
  // inexistente, com ou sem texto.
  if (!pedido.texto && pedido.anexos.length === 0) {
    return { recusa: [400, 'texto-vazio', 'Escreva a mensagem ou anexe um arquivo.'] };
  }

  // M4: o arquivo tem de existir; tipo e tamanho vêm do bucket, nunca do cliente. Depois
  // do escopo de propósito: antes, a resposta diria se existe um arquivo na pasta de uma
  // OS alheia.
  // Ressalva C: os até 10 pedidos ao bucket correm JUNTOS (a transação segura a OS enquanto
  // isso). O cache é de promessas, e vale entre as tentativas da transação.
  const agora = new Date();
  for (const { path } of pedido.anexos) {
    if (!metadados.has(path)) metadados.set(path, lerMetadadoDoArquivo(path));
  }
  const lidos = await Promise.all(pedido.anexos.map(({ path }) => metadados.get(path)));
  if (lidos.some(metadado => !metadado)) {
    return { recusa: [400, 'anexo-invalido', 'Um dos anexos não está mais no armazenamento. Envie o arquivo de novo.'] };
  }
  const anexos = [];
  for (const [indice, { path, name }] of pedido.anexos.entries()) {
    const metadado = lidos[indice];
    anexos.push({
      id: randomUUID(),
      name,
      path,
      url: '',
      contentType: String(metadado.contentType || 'application/octet-stream'),
      size: Number(metadado.size) || 0,
      uploadedAt: toDateOrNull(metadado.timeCreated) || agora,
      category: 'attachment',
    });
  }

  // M8: tipo, visibilidade e canal pela tabela do modo; remetente do token; hora daqui.
  const modo = modoDeEscrita(pedido.modo);
  const entrada = {
    id: chave,
    ...modo.entrada,
    sender: actorHistoryLabel(user, actor),
    time: agora,
    text: pedido.texto || modo.textoSoComAnexo,
    ...(anexos.length > 0 ? { attachments: anexos } : {}),
    acao: { tipo: 'escrever', chave, impressao },
  };

  // M4: ACRESCENTA ao que está gravado agora (lido nesta transação), sem repetir caminho —
  // nunca substitui a lista. É o que conserta a escrita perdida.
  const gravados = Array.isArray(data.attachments) ? data.attachments : [];
  const caminhosGravados = new Set(gravados.map(anexo => String(anexo?.path || '').trim()).filter(Boolean));
  const novosNaOs = anexos.filter(anexo => !caminhosGravados.has(anexo.path));
  const freshHistory = Array.isArray(data.history) ? data.history : [];
  const payload = {
    updatedAt: agora,
    history: boundEmbeddedHistory([...freshHistory, entrada], data.historySubcollectionReady === true),
  };
  if (novosNaOs.length > 0) payload.attachments = [...gravados, ...novosNaOs];

  // ⚠️ LIMITE DE RESPOSTAS AO SOLICITANTE (decisão do dono, F2.2b-1): 20 por pessoa em 10 min.
  // Cada resposta é um e-mail assinado pela caixa da casa para a lista de cópias da OS; sem
  // teto, um Gestor (ou uma sessão roubada) disparava quantas quisesse (sonda: 25 de 25).
  // Contado NESTA transação, depois de toda validação e antes de gravar: a recusa não grava
  // nada (a mesma chave serve depois), a repetição não conta, e a nota interna não passa aqui.
  let limite = null;
  let email;
  if (pedido.modo === 'solicitante') {
    const limiteRef = limiteDeRespostasRef(db, user);
    const conta = contarNaJanela((await tx.get(limiteRef)).data() || null, {
      limite: LIMITE_DE_RESPOSTAS,
      janelaMs: JANELA_DO_LIMITE_MS,
      agora: agora.getTime(),
    });
    if (conta.excedeu) {
      return {
        recusa: [429, 'limite-de-respostas', `Você já enviou ${LIMITE_DE_RESPOSTAS} respostas ao solicitante nos últimos 10 minutos. Espere alguns minutos e envie de novo: o texto foi mantido.`],
      };
    }
    limite = { ref: limiteRef, dados: conta.proximo };
  }

  writeTicketHistoryEntries(tx, docRef, [entrada]);
  tx.set(docRef, payload, { merge: true });

  if (limite) {
    tx.set(limite.ref, limite.dados);
    // O e-mail da resposta, NA MESMA TRANSAÇÃO da entrada (F2.2b-1): não existe resposta
    // gravada sem o seu item, nem item sem a resposta. O item guarda REFERÊNCIAS — a chave
    // (= id da entrada), quem escreveu, o nome que vai no título —, nunca o texto, o
    // destinatário ou as cópias: o despacho relê a OS e a entrada. `create`: nunca
    // sobrescreve um item que já exista com o mesmo id.
    if (parseEmailList(String(data.requesterEmail ?? '').trim()).length > 0) {
      tx.create(db.collection('emailOutbox').doc(`${id}__${chave}`), {
        id: chave,
        commandKey: chave,
        chave,
        type: EMAIL_OUTBOX_TYPES.REQUESTER_REPLY,
        ticketId: id,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: null,
        // Do TOKEN, nunca do corpo. O papel decide, no despacho, que anexo pode ir (mail.js).
        ator: { uid: user.uid || null, role: user.role, label: rotuloDoAtor },
        // Sem o papel (ver respostaAoSolicitante.js).
        remetente: user.name || 'Gestão',
        createdAt: agora,
        updatedAt: agora,
      });
      email = { outboxKey: chave };
    } else {
      email = { semDestinatario: true };
    }
  }
  return { anexos, ...(email ? { email } : {}) };
}

// ── aceitar (F3.5, 14/12/2026) ───────────────────────────────────────────────────

/**
 * ACEITAR A OS: a saída de Nova OS pela triagem. A outra saída é cancelar (`trocar-etapa`
 * para Cancelada); qualquer outro destino a partir de Nova OS é `use-aceitar` (guarda G).
 *
 * Até aqui o aceite era um PATCH montado pela Caixa: status, urgência, equipe, terceiros,
 * e-mail do terceiro, local e três entradas de histórico, tudo do cliente. A ação recebe
 * só a ESCOLHA (equipe, urgência, local, terceiros, classificação) e o servidor monta o
 * resto sobre o que ele lê na transação.
 *
 * Parecer do `seguranca` (F3.5, A1–A13): `de` obrigatório e exatamente Nova OS; equipe e
 * terceiros lidos do cadastro NA transação (nenhum e-mail do corpo); a linha pública só com
 * vocabulário do servidor — SEM o detalhe e sem o motivo, remetente "Sistema"; o motivo e o
 * responsável em entradas INTERNAS próprias; o aviso só com `avisar === true`;
 * `ambienteDoPalpite` calculado aqui.
 */
const STATUS_DO_ACEITE = statusCanonicoDaEtapa(ETAPA.ANALISE);
const MAX_TERCEIROS_DO_ACEITE = 10;
// Id de documento do Firestore que não vira caminho (o mesmo de `lerClassificacao`).
const ID_DE_DOCUMENTO = /^(?!\.\.?$)(?!__.*__$)[^/]{1,150}$/;

const ACEITAR = Object.freeze({
  nome: 'aceitar',
  chaveValida: chaveDoAceiteValida,
  mensagemDaChaveInvalida: 'chave inválida: use aceite-<uuid>.',
  // A entrada da CHAVE é a linha pública; motivo e responsável são as derivadas (A8).
  idsDerivados: chave => [`${chave}-motivo`, `${chave}-responsavel`],
  validar: lerPedidoDeAceite,
  impressao: impressaoDoAceite,
  aplicar: aplicarAceite,
  auditoria: (r, { chave, user, pedido }) => ({
    action: 'tickets.status.change',
    before: r.before,
    after: {
      ...r.before,
      ...r.payload,
      acao: { tipo: 'aceitar', chave, motivo: pedido.motivo, uid: user.uid || null, papel: user.role },
      avisoDeEtapa: { avisarSolicitante: pedido.avisar, outboxKey: r.aviso?.outboxKey || null },
    },
  }),
  // Contrato com a tela: `avisoDeEtapa` só quando pediu para avisar — `{ outboxKey, agora }`
  // (item na fila; `agora` = pedir a entrega já) ou `{ semDestinatario: true }` (OS sem
  // e-mail do solicitante: o aceite valeu, nada foi para a fila). Na repetição, nada.
  extrasDaResposta: r => (r.aviso ? { avisoDeEtapa: r.aviso } : {}),
});

/** A4: lista de ids de `vendors`, na FORMA, antes de ler o banco. */
function lerTerceirosDoAceite(valor) {
  if (valor === undefined || valor === null) return { ids: [] };
  if (!Array.isArray(valor) || valor.length > MAX_TERCEIROS_DO_ACEITE) {
    return { erro: `Terceiros: informe até ${MAX_TERCEIROS_DO_ACEITE} cadastros.` };
  }
  const vistos = new Set();
  for (const id of valor) {
    if (typeof id !== 'string' || !ID_DE_DOCUMENTO.test(id) || vistos.has(id)) return { erro: 'Terceiro inválido.' };
    vistos.add(id);
  }
  return { ids: [...vistos] };
}

function lerPedidoDeAceite(dados) {
  // A5: o aceite só sai de Nova OS, e a tela diz que viu a OS lá. Antes de ler a OS.
  if (dados.de !== ETAPA.NOVA) return { recusa: [400, 'de-invalido', 'O aceite sai de Nova OS: informe de "Nova OS".'] };
  if (typeof dados.equipe !== 'string' || !dados.equipe.trim()) {
    return { recusa: [400, 'equipe-ausente', 'Escolha a equipe.'] };
  }
  if (!urgenciaValida(dados.urgencia)) {
    return { recusa: [400, 'urgencia-invalida', 'Urgência inválida: use Urgente, Alta ou Trivial.'] };
  }
  // A7: ambientes, andar e detalhe pelo vocabulário compartilhado (localDaOs.js).
  const lidoLocal = lerLocalDaOs({ ambientes: dados.ambientes, andar: dados.andar, detalhe: dados.detalhe });
  if (lidoLocal.codigo) return { recusa: [400, lidoLocal.codigo, lidoLocal.erro] };
  const lidosTerceiros = lerTerceirosDoAceite(dados.terceiros);
  if (lidosTerceiros.erro) return { recusa: [400, 'terceiro-invalido', lidosTerceiros.erro] };
  const lidaClassificacao = lerClassificacao(dados.classificacao);
  if (lidaClassificacao.erro) return { recusa: [400, 'classificacao-invalida', lidaClassificacao.erro] };
  if (dados.data !== undefined && dados.data !== null && typeof dados.data !== 'string') {
    return { recusa: [400, 'data-invalida', 'Data da etapa inválida: use AAAA-MM-DD.'] };
  }
  const lidoMotivo = lerMotivo(dados.motivo);
  if (lidoMotivo.erro) return { recusa: [400, 'motivo-invalido', lidoMotivo.erro] };
  // A3: só o booleano. `'true'` e `1` são recusados; ausente = não avisar (Q20).
  if (dados.avisar !== undefined && typeof dados.avisar !== 'boolean') {
    return { recusa: [400, 'avisar-invalido', 'avisar precisa ser true ou false.'] };
  }
  return {
    pedido: {
      equipe: dados.equipe,
      urgencia: dados.urgencia,
      ...lidoLocal.local,
      terceiros: lidosTerceiros.ids,
      classificacao: lidaClassificacao.classificacao,
      dataInformada: typeof dados.data === 'string' ? dados.data.trim() : '',
      motivo: lidoMotivo.motivo,
      avisar: dados.avisar === true,
    },
  };
}

/** A8: TODOS os campos do pedido, canônicos (ambientes já na ordem da tabela). */
function impressaoDoAceite(pedido) {
  const canonico = JSON.stringify([
    pedido.equipe,
    pedido.urgencia,
    pedido.ambientes,
    pedido.andar,
    pedido.detalhe,
    [...pedido.terceiros].sort(),
    pedido.classificacao ? [pedido.classificacao.macroServiceId, pedido.classificacao.serviceCatalogId] : null,
    pedido.dataInformada || null,
    pedido.motivo,
    pedido.avisar,
  ]);
  return createHash('sha256').update(canonico).digest('hex').slice(0, 32);
}

const emailDoVinculo = valor => String(valor || '').trim().toLowerCase();

/**
 * A4: os terceiros escolhidos, conferidos no cadastro, e o `vendorIds` que a OS passa a ter
 * — a MESMA regra de `resolverVendorIds` (`src/views/terceiros/vinculo.ts`): os escolhidos
 * mais os já ligados que a escolha não mostra (inativos ou apagados), para desativar um
 * terceiro não desligar as OS dele. OS antiga sem `vendorIds` é ligada pelo e-mail.
 * Lê pela TRANSAÇÃO — chame antes de qualquer escrita nela.
 */
async function terceirosDoAceite(tx, db, data, escolhidos) {
  const gravados = Array.isArray(data.vendorIds)
    ? data.vendorIds.filter(id => typeof id === 'string' && ID_DE_DOCUMENTO.test(id))
    : null;
  const porId = new Map();
  const ids = [...new Set([...escolhidos, ...(gravados || [])])];
  if (ids.length > 0) {
    for (const snap of await tx.getAll(...ids.map(id => db.collection('vendors').doc(id)))) {
      porId.set(snap.id, snap.exists ? snap.data() || {} : null);
    }
  }
  if (escolhidos.some(id => !porId.get(id) || porId.get(id).active === false)) return { invalido: true };

  let ligados = gravados;
  if (!ligados) {
    const emails = String(data.assignedEmail || '').split(',').map(emailDoVinculo).filter(Boolean);
    ligados = [];
    if (emails.length > 0) {
      for (const doc of (await tx.get(db.collection('vendors'))).docs) {
        const vendor = doc.data() || {};
        const email = emailDoVinculo(vendor.email);
        if (email && emails.includes(email)) {
          ligados.push(doc.id);
          porId.set(doc.id, vendor);
        }
      }
    }
  }
  const foraDaEscolha = ligados.filter(id => !porId.get(id) || porId.get(id).active === false);
  const escolhidosLidos = escolhidos.map(id => porId.get(id));
  return {
    vendorIds: [...new Set([...escolhidos, ...foraDaEscolha])],
    // Só dos cadastros (A4): nenhum e-mail do corpo.
    assignedEmail: [...new Set(escolhidosLidos.map(v => String(v.email || '').trim()).filter(Boolean))].join(', '),
    nomes: escolhidosLidos.map(v => String(v.name || '').trim()).filter(Boolean),
  };
}

async function aplicarAceite(tx, { db, id, chave, user, actor, rotuloDoAtor, pedido, impressao, data, docRef }) {
  // A5: na transação. Status variante ("nova os") é Nova OS; vazio ou desconhecido, não.
  if (etapaDe(data.status) !== ETAPA.NOVA) {
    return { recusa: [409, 'etapa-mudou', 'A OS não está mais em Nova OS. Recarregue antes de decidir.'] };
  }

  // A4: a equipe pelo CADASTRO, lido nesta transação; igualdade exata com uma ativa.
  const equipes = await tx.get(db.collection('teams').where('name', '==', pedido.equipe));
  const equipe = equipes.docs.map(doc => doc.data() || {}).find(team => team.active !== false);
  if (!equipe) return { recusa: [400, 'equipe-invalida', 'Equipe fora do cadastro de equipes ativas.'] };
  const externa = equipe.type === 'external';
  if (!externa && pedido.terceiros.length > 0) {
    return { recusa: [400, 'terceiro-invalido', 'Terceiro só com equipe terceirizada.'] };
  }
  let terceiros = { vendorIds: [], assignedEmail: '', nomes: [] };
  if (externa) {
    terceiros = await terceirosDoAceite(tx, db, data, pedido.terceiros);
    if (terceiros.invalido) return { recusa: [400, 'terceiro-invalido', 'Terceiro inexistente ou inativo.'] };
  }

  // Classificação: opcional em Em análise; se veio, contra o catálogo (nomes do catálogo).
  let classificacaoGravada = null;
  if (pedido.classificacao) {
    const conferida = await conferirClassificacao(tx, db, pedido.classificacao);
    if (!conferida.ok) {
      return { recusa: [400, 'classificacao-fora-do-catalogo', 'Classificação fora do catálogo de serviços.'] };
    }
    classificacaoGravada = {
      macroServiceId: pedido.classificacao.macroServiceId,
      macroServiceName: conferida.nomes.macroServiceName,
      serviceCatalogId: pedido.classificacao.serviceCatalogId,
      serviceCatalogName: conferida.nomes.serviceCatalogName,
    };
  }

  if (pedido.dataInformada && !(toDateOrNull(data.time) || toDateOrNull(data.createdAt))) {
    return { recusa: [400, 'data-sem-abertura', 'A OS não tem data de abertura: aceite sem data.'] };
  }

  // A3: avisar só com `true` E com alguém para receber. Sem e-mail do solicitante, o aceite
  // vale e nada vai para a fila (a resposta diz).
  const temSolicitante = parseEmailList(String(data.requesterEmail ?? '').trim()).length > 0;
  const transicao = aplicarTransicaoDeEtapa({
    db,
    ticketId: id,
    // O status gravado pode ser variante ("nova os"): a transição e o aviso o leem como
    // Nova OS — é o que `etapaDe` acabou de confirmar —, senão o aviso do aceite (que só
    // sai "vindo de Nova OS") calaria por grafia.
    data: { ...data, status: TICKET_STATUS.NEW },
    status: STATUS_DO_ACEITE,
    user,
    rotuloDoAtor,
    statusDate: pedido.dataInformada || undefined,
    avisarSolicitante: pedido.avisar && temSolicitante,
    destinatariosDoAviso: null,
    ticketDepois: { ...data, ...(classificacaoGravada || {}), status: STATUS_DO_ACEITE },
    outboxKey: chave,
  });
  if (transicao.recusa) {
    if (transicao.recusa.invalidStatusDate) return { recusa: [400, 'data-da-etapa-invalida', transicao.recusa.invalidStatusDate] };
    return { recusa: [409, 'transicao-nao-permitida', 'Transição não permitida.'] };
  }

  const agora = new Date();
  // A6: quem aceita responde pela OS, se ela ainda não tem responsável — do CADASTRO.
  const emailDoResponsavel = String(user.emailDoCadastro || '').trim();
  const responsavel = !data.responsible?.email && emailDoResponsavel
    ? { email: emailDoResponsavel, name: String(user.name || '').trim() || emailDoResponsavel, setAt: agora }
    : null;

  const payload = {
    status: STATUS_DO_ACEITE,
    ...transicao.mudancas,
    ...(classificacaoGravada || {}),
    priority: pedido.urgencia,
    assignedTeam: equipe.name,
    vendorIds: terceiros.vendorIds,
    assignedEmail: terceiros.assignedEmail,
    ambientes: pedido.ambientes,
    andar: pedido.andar,
    ambienteDoPalpite: escolhaEhOPalpite(data.subject, pedido.ambientes),
    ...(pedido.detalhe ? { location: pedido.detalhe } : {}),
    ...(responsavel ? { responsible: responsavel } : {}),
    updatedAt: agora,
  };

  // A2: a linha PÚBLICA só com vocabulário do servidor — sem o detalhe e sem o motivo.
  const sender = actorHistoryLabel(user, actor);
  const destino = terceiros.nomes.length > 0 ? terceiros.nomes.join(', ') : equipe.name;
  const novas = [
    {
      id: chave,
      type: 'system',
      sender: 'Sistema',
      time: agora,
      visibility: 'public',
      text: `Triagem concluída. OS aceita com prioridade ${pedido.urgencia}, local ${localPorExtenso(pedido.ambientes, pedido.andar)} e encaminhada para ${destino}.`,
      acao: { tipo: 'aceitar', chave, impressao },
    },
    // ⚠️ O MOTIVO E O RESPONSÁVEL SÃO ENTRADAS INTERNAS PRÓPRIAS (o desenho da Caixa): numa
    // frase só com a linha pública, o que alguém digitou iria para o solicitante.
    ...(pedido.motivo
      ? [{ id: `${chave}-motivo`, type: 'system', sender, time: agora, visibility: 'internal', text: `Motivo do aceite: ${pedido.motivo}`, motivo: pedido.motivo }]
      : []),
    ...(responsavel
      ? [{ id: `${chave}-responsavel`, type: 'system', sender, time: agora, visibility: 'internal', text: `Responsável pela OS: ${responsavel.name} (${responsavel.email}), ao aceitar.` }]
      : []),
  ];
  const freshHistory = Array.isArray(data.history) ? data.history : [];
  payload.history = boundEmbeddedHistory([...freshHistory, ...novas], data.historySubcollectionReady === true);

  writeTicketHistoryEntries(tx, docRef, novas);
  tx.set(docRef, payload, { merge: true });
  if (transicao.itemDoAviso) tx.set(transicao.itemDoAviso.ref, transicao.itemDoAviso.dados);
  let aviso = null;
  if (transicao.itemDoAviso) aviso = { outboxKey: transicao.itemDoAviso.outboxKey, agora: transicao.itemDoAviso.agora };
  else if (pedido.avisar && !temSolicitante) aviso = { semDestinatario: true };
  return { before: data, payload, aviso };
}

// ── corrigir-local (F3.5, A10) ───────────────────────────────────────────────────

/**
 * CORRIGIR O LOCAL DEPOIS DO ACEITE: ambientes, andar e (se vier) o detalhe. Os dois
 * primeiros não entram pelo PATCH (fora da allow-list): o mesmo validador do aceite, a
 * entrada INTERNA com o antes e o depois, e `ambienteDoPalpite` recalculado.
 *
 * Só com a OS aceita e aberta: em Nova OS o local é escolhido pelo aceite; Concluída e
 * Cancelada estão fechadas (reabrir primeiro). Fora disso, `etapa-mudou` — a tela mostrava
 * uma etapa que não é mais a da OS.
 */
const CORRIGIR_LOCAL = Object.freeze({
  nome: 'corrigir-local',
  chaveValida: chaveDoLocalValida,
  mensagemDaChaveInvalida: 'chave inválida: use local-<uuid>.',
  idsDerivados: () => [],
  validar: dados => {
    const lido = lerLocalDaOs({ ambientes: dados.ambientes, andar: dados.andar, detalhe: dados.detalhe });
    return lido.codigo ? { recusa: [400, lido.codigo, lido.erro] } : { pedido: lido.local };
  },
  impressao: pedido =>
    createHash('sha256').update(JSON.stringify([pedido.ambientes, pedido.andar, pedido.detalhe])).digest('hex').slice(0, 32),
  aplicar: aplicarCorrecaoDoLocal,
  auditoria: (r, { chave, user }) => ({
    action: 'tickets.update',
    before: r.antes,
    after: { ...r.depois, acao: { tipo: 'corrigir-local', chave, uid: user.uid || null, papel: user.role } },
  }),
});

/** O que um local escolhido grava na OS (`corrigir-local` e `trocar-etapa`). `location` só com detalhe. */
function camposDoLocal(data, { ambientes, andar, detalhe }) {
  return {
    ambientes,
    andar,
    ambienteDoPalpite: escolhaEhOPalpite(data.subject, ambientes),
    ...(detalhe ? { location: detalhe } : {}),
  };
}

function descreverLocal(ambientes, andar, detalhe) {
  const local = localPorExtenso(ambientes, andar) || 'sem local';
  return detalhe ? `${local} (detalhe: ${detalhe})` : local;
}

const ETAPAS_SEM_CORRECAO_DE_LOCAL = new Set([ETAPA.NOVA, ETAPA.CONCLUIDA, ETAPA.CANCELADA]);

async function aplicarCorrecaoDoLocal(tx, { chave, user, actor, pedido, impressao, data, docRef }) {
  if (!etapaConhecida(data.status) || ETAPAS_SEM_CORRECAO_DE_LOCAL.has(etapaDe(data.status))) {
    return { recusa: [409, 'etapa-mudou', 'O local só se corrige com a OS aceita e aberta. Recarregue antes de decidir.'] };
  }
  const agora = new Date();
  const location = pedido.detalhe || data.location || '';
  const antes = {
    ambientes: Array.isArray(data.ambientes) ? data.ambientes : null,
    andar: data.andar ?? null,
    location: data.location ?? null,
  };
  const depois = camposDoLocal(data, pedido);
  const entrada = {
    id: chave,
    type: 'system',
    sender: actorHistoryLabel(user, actor),
    time: agora,
    visibility: 'internal',
    text: `Local corrigido: ${descreverLocal(antes.ambientes, antes.andar, antes.location)} → ${descreverLocal(pedido.ambientes, pedido.andar, location)}.`,
    acao: { tipo: 'corrigir-local', chave, impressao },
  };
  const freshHistory = Array.isArray(data.history) ? data.history : [];
  const payload = {
    ...depois,
    updatedAt: agora,
    history: boundEmbeddedHistory([...freshHistory, entrada], data.historySubcollectionReady === true),
  };
  writeTicketHistoryEntries(tx, docRef, [entrada]);
  tx.set(docRef, payload, { merge: true });
  return { antes, depois };
}

// Nome → descrição. Ação na tabela de `acoesDaOs.js` sem descrição aqui responde
// `acao-desconhecida`, em vez de cair na troca de etapa.
const DESCRICOES_DAS_ACOES = new Map([
  ['trocar-etapa', () => TROCAR_ETAPA],
  ['escrever', descreverEscrita],
  ['aceitar', () => ACEITAR],
  ['corrigir-local', () => CORRIGIR_LOCAL],
]);

export default async function handler(req, res) {
  const route = String(req.query?.route || '').trim().toLowerCase();
  // `revisao-pagina` (aqui) x `revisao-semanal` (em mail.js, que MANDA o e-mail).
  // Tinham o mesmo nome em arquivos diferentes: funcionava, e era armadilha para
  // quem chegasse depois.
  if (route === 'revisao-pagina') return handleRevisaoSemanal(req, res);
  if (route === 'report-pdf') return handleReportPdf(req, res);
  if (route === 'lista-pdf') return handleListaPdf(req, res);
  if (route === 'commitments') return handleCommitments(req, res);
  if (route === 'confirm-visit') return handleConfirmVisit(req, res);
  if (route === 'rebuild-attention') return handleRebuildAttention(req, res);
  // Resumo Executivo do Chromos: token próprio, só contadores. Ver api/_lib/resumoExecutivo.js.
  if (route === 'resumo-executivo') return handleResumoExecutivo(req, res);
  // Ações da OS (F2.0): a troca de etapa como AÇÃO, não como PATCH do documento.
  if (route === 'acao') return handleAcaoDaOs(req, res);
  // ⚠️ ROTA DESCONHECIDA É 404 (seguranca, R2). Antes ela caía no corpo abaixo, e um
  // POST com `?route=acaoo` (erro de digitação) virava a CRIAÇÃO PÚBLICA de uma OS.
  if (route) return sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' });

  try {
    const db = getAdminDb();
    const col = db.collection('tickets');

    if (req.method === 'GET') {
      /**
       * A PÁGINA DO LINK DE AVALIAÇÃO (01/12/2026): o mínimo para o formulário — sem
       * solicitante, e-mails, histórico, anexos ou valores. Lista fechada, campo a campo.
       */
      if (req.query?.avaliar !== undefined) {
        await enforceRateLimit(req, {
          bucket: 'avaliacao-get',
          limit: 60,
          windowMs: 5 * 60 * 1000,
          message: 'Muitas consultas. Aguarde alguns instantes e tente novamente.',
        });
        if (!tokenDeAvaliacaoValido(req.query.avaliar)) {
          return sendJson(res, 404, { ok: false, error: 'Link de avaliação não encontrado.' });
        }
        const snapDaAvaliacao = await col.where('avaliacaoToken', '==', req.query.avaliar).limit(1).get();
        if (snapDaAvaliacao.empty) {
          return sendJson(res, 404, { ok: false, error: 'Link de avaliação não encontrado.' });
        }
        const docDaAvaliacao = snapDaAvaliacao.docs[0];
        const dados = docDaAvaliacao.data() || {};
        if (acompanhamentoExpirado(dados)) {
          return sendJson(res, 410, { ok: false, error: MENSAGEM_DE_AVALIACAO_EXPIRADA });
        }
        return sendJson(res, 200, {
          ok: true,
          avaliacao: {
            id: docDaAvaliacao.id,
            subject: String(dados.subject || ''),
            sede: String(dados.sede || ''),
            encerrada: dados.status === TICKET_STATUS.CLOSED,
            avaliada: Boolean(dados.avaliacao),
            podeAvaliar: podeAvaliar(dados),
          },
        });
      }

      // A7 (seguranca, 03/12/2026): daqui para baixo a resposta é a OS de alguém — o
      // acompanhamento, as páginas do histórico, a lista e o delta. Nenhum cache guarda.
      res.setHeader('Cache-Control', 'private, no-store');

      /**
       * ⚠️ A LEITURA SÓ LEITURA DA OS (A5, 04/12/2026 — decisão do dono + seguranca M4).
       * Quem não abriu a OS não recebe mais a chave dela (`projecaoDaOs.js`); para ler a
       * linha do tempo das OS da sede, é esta rota: login + escopo, e o MESMO payload
       * público do `?tracking=`, sem chave nenhuma.
       *  - SOZINHA: junto com `tracking` ou `historyTicketId`, a ordem dos `if` decidiria.
       *  - id em formato fechado ANTES de ler: `OS-0001/contracts/contract-1` é um caminho
       *    válido no Firestore e leria o contrato como se fosse uma OS.
       *  - inexistente e fora do escopo: a MESMA resposta (ids são sequenciais). Ser quem
       *    abriu não amplia o escopo. Sem atalho "equipe recebe a OS inteira" aqui (Q2).
       *  - NÃO chama `garantirTokenDeAvaliacao`: ela GRAVA um token novo na OS, e a leitura
       *    de um colega criaria e devolveria o link de avaliação.
       *  - sem o prazo de 30 dias do link: quem lê está logado e com escopo (M4).
       *  - F5 (decisão do dono): as mensagens públicas do solicitante passam a ser lidas
       *    pela sede inteira — "mensagens públicas e etapas".
       */
      if (req.query?.acompanhar !== undefined) {
        const user = await requireAuthenticatedUser(req);
        if (req.query?.tracking !== undefined || req.query?.historyTicketId !== undefined) {
          return sendJson(res, 400, { ok: false, error: 'Peça o acompanhamento sozinho.' });
        }
        const pedido = typeof req.query.acompanhar === 'string' ? req.query.acompanhar.trim().toUpperCase() : '';
        if (!/^OS-\d{4,9}$/.test(pedido)) {
          return sendJson(res, 400, { ok: false, error: 'Número de OS inválido.' });
        }
        const snapDaOs = await col.doc(pedido).get();
        const territory = user.role === 'Admin' ? { regions: [], sites: [] } : await readTerritoryCatalog(db);
        if (!snapDaOs.exists
          || !canUserAccessTicket(user, { id: snapDaOs.id, ...(snapDaOs.data() || {}) }, territory.regions, territory.sites)) {
          return sendJson(res, 404, { ok: false, error: OS_NAO_ENCONTRADA });
        }
        const hidratada = await hydrateTicketHistoryForRead({ id: snapDaOs.id, ...snapDaOs.data() }, snapDaOs.ref);
        const ticket = sanitizeTicketForPublicTracking(serializeTicketForApi(hidratada));
        // O sanitizador põe a chave (é o payload de quem já a tem na URL); aqui ela não sai.
        delete ticket.trackingToken;
        const procurement = await readPublicTrackingProcurement(snapDaOs.ref);
        return sendJson(res, 200, { ok: true, ticket, procurement, somenteLeitura: true });
      }

      const trackingToken = String(req.query?.tracking || '').trim();
      if (trackingToken) {
        // Rate-limit por IP no acompanhamento público. O token tem 64 bits (brute
        // force inviável), mas o GET era o único caminho público sem teto — folgado
        // o bastante para o polling da página, só barra varredura/abuso sem custo.
        await enforceRateLimit(req, {
          bucket: 'ticket-tracking-get',
          limit: 300,
          windowMs: 5 * 60 * 1000,
          message: 'Muitas consultas de acompanhamento. Aguarde alguns instantes e tente novamente.',
        });
        const trackingSnap = await col.where('trackingToken', '==', trackingToken).limit(1).get();
        if (trackingSnap.empty) {
          return sendJson(res, 404, { ok: false, error: 'Ticket não encontrado.' });
        }

        const trackingDoc = trackingSnap.docs[0];
        // 410, não 404: o link existiu e venceu — ver validadeDoAcompanhamento.js.
        if (acompanhamentoExpirado(trackingDoc.data())) {
          return sendJson(res, 410, { ok: false, error: MENSAGEM_DE_LINK_EXPIRADO });
        }
        const hydratedTicket = await hydrateTicketHistoryForRead({
          id: trackingDoc.id,
          ...trackingDoc.data(),
        }, trackingDoc.ref);
        const ticket = sanitizeTicketForPublicTracking(serializeTicketForApi(hydratedTicket));
        // O botão "Avaliar o serviço" (01/12/2026): o token só sai aqui quando a OS está
        // encerrada e sem avaliação — é o caminho de quem recebeu o e-mail antigo.
        if (podeAvaliar(trackingDoc.data())) {
          const tokenDeAvaliacao = await garantirTokenDeAvaliacao(db, trackingDoc.ref, trackingDoc.data());
          if (tokenDeAvaliacao) ticket.avaliacaoToken = tokenDeAvaliacao;
        }
        const procurement = await readPublicTrackingProcurement(trackingDoc.ref);

        return sendJson(res, 200, { ok: true, ticket, procurement });
      }

      const historyTicketId = String(req.query?.historyTicketId || '').trim().toUpperCase();
      if (historyTicketId) {
        const user = await requireAuthenticatedUser(req);
        /**
         * ⚠️ AS PÁGINAS DO HISTÓRICO SÃO SÓ DA EQUIPE (seguranca, D2/A6, 03/12/2026). Elas
         * saíam cruas — nota interna, Diretoria, motivos, anexos — para qualquer papel com
         * escopo na OS. Nenhuma tela de fora da equipe pede páginas (só a Caixa), e a lista
         * já entrega `history: []` a esse papel (`projecaoDaOs.js`).
         *
         * ANTES de ler a OS, e com a mesma resposta do escopo: depois da leitura, 404 × 403
         * dizia se o id existe, e os ids são sequenciais.
         */
        if (!ehDaEquipe(user.role)) {
          return sendJson(res, 403, { ok: false, error: 'Você não tem acesso a esta OS.' });
        }
        const ticketRef = col.doc(historyTicketId);
        const ticketSnap = await ticketRef.get();
        if (!ticketSnap.exists) return sendJson(res, 404, { ok: false, error: 'OS não encontrada.' });
        const ticketData = ticketSnap.data() || {};
        const territory = user.role === 'Admin'
          ? { regions: [], sites: [] }
          : await readTerritoryCatalog(db);
        if (!canUserAccessTicket(user, { id: ticketSnap.id, ...ticketData }, territory.regions, territory.sites)) {
          return sendJson(res, 403, { ok: false, error: 'Você não tem acesso a esta OS.' });
        }
        if (!ticketData.historySubcollectionReady) {
          return sendJson(res, 409, {
            ok: false,
            error: 'O histórico desta OS ainda não foi migrado para paginação.',
          });
        }
        const page = await readTicketHistoryPage(ticketRef, {
          cursor: req.query?.historyCursor,
          limit: req.query?.historyLimit,
        });
        return sendJson(res, 200, {
          ok: true,
          history: serializeTicketForApi({ history: page.history }).history,
          nextCursor: page.nextCursor,
        });
      }

      const user = await requireAuthenticatedUser(req);

      // Carimbado ANTES da leitura: o cliente devolve este `serverTime` como o
      // próximo `since`, então nada escrito durante a query se perde (cai no
      // próximo delta). Mesmo domínio de relógio do updatedAt (Date do servidor),
      // sem depender do relógio do cliente.
      const serverTime = new Date();
      const sinceRaw = req.query?.since ? String(req.query.since).trim() : '';
      const sinceDate = sinceRaw ? new Date(sinceRaw) : null;
      const useDelta = Boolean(sinceDate) && !Number.isNaN(sinceDate.getTime());

      const tickets = useDelta
        ? await readTicketsChangedSince(db, user, sinceDate)
        : await readAccessibleTickets(db, user);

      return sendJson(
        res,
        200,
        {
          ok: true,
          mode: useDelta ? 'delta' : 'full',
          serverTime: serverTime.toISOString(),
          tickets: tickets
            .map(ticket => projetarOsParaPapel(serializeTicketForApi(ticket), user))
            .sort((a, b) => sortTimeValue(b.time) - sortTimeValue(a.time)),
        }
      );
    }

    if (req.method === 'POST') {
      let user = null;
      const hasAuthHeader = String(req.headers.authorization || '').trim().length > 0;
      if (hasAuthHeader) {
        const authedUser = await requireAuthenticatedUser(req);
        // Só papéis de gestão usam o caminho autenticado. Usuários comuns seguem
        // pelo fluxo público e continuam sujeitos ao limite por IP.
        if (authedUser.role === 'Admin' || authedUser.role === 'Gestor') {
          user = authedUser;
        }
      }
      if (!user) {
        // O rate limit vem antes do parse multipart para rejeitar abuso sem
        // carregar anexos potencialmente grandes em memória.
        await enforceRateLimit(req, {
          bucket: 'ticket-create',
          limit: 5,
          windowMs: 10 * 60 * 1000,
          message: 'Muitas solicitações enviadas. Aguarde alguns minutos e tente novamente.',
        });
      }

      const parsedBody = await parseInboundBody(req, {
        multipartLimits: TICKET_MULTIPART_LIMITS,
      });
      let ticketPayload = parsedBody?.ticket;
      if (typeof ticketPayload === 'string') {
        try {
          ticketPayload = JSON.parse(ticketPayload);
        } catch {
          ticketPayload = null;
        }
      }

      if (!ticketPayload || typeof ticketPayload !== 'object') {
        return sendJson(res, 400, { ok: false, error: 'ticket é obrigatório.' });
      }

      const now = new Date();

      // Duplicação autenticada manda `duplicateFromTicketId`: o servidor copia a
      // conversa REAL da origem (o cliente não dita mais o histórico — era
      // forjável). QUALQUER outra criação — pública OU o "Nova OS" do painel de um
      // gestor logado (mesmo PublicFormView) — passa pelo rebuild completo de
      // preparePublicTicketCreate (allow-list de campos + histórico reconstruído a
      // partir da descrição do solicitante).
      const duplicateFromId = user ? String(ticketPayload.duplicateFromTicketId || '').trim().toUpperCase() : '';
      let ticket;
      if (duplicateFromId) {
        const sourceSnap = await col.doc(duplicateFromId).get();
        if (!sourceSnap.exists) {
          return sendJson(res, 404, { ok: false, error: 'OS de origem da duplicação não encontrada.' });
        }
        const sourceData = sourceSnap.data() || {};
        const territory = user.role === 'Admin' ? { regions: [], sites: [] } : await readTerritoryCatalog(db);
        if (!canUserAccessTicket(user, { id: sourceSnap.id, ...sourceData }, territory.regions, territory.sites)) {
          return sendJson(res, 403, { ok: false, error: 'Você não tem acesso à OS de origem da duplicação.' });
        }
        // Duplicata = MESMA requisição, workflow ZERADO. Os campos de identidade/
        // requisição vêm da OS de ORIGEM (dado do servidor, confiável), NUNCA do
        // payload do cliente — senão um gestor forjaria sede/região (reclassificação
        // territorial que o PATCH restringe a Admin) ou o e-mail do solicitante ao
        // "duplicar". Só a conversa da origem é copiada; todo o resto é regenerado.
        const DUPLICATE_REQUEST_FIELDS = [
          'subject', 'requester', 'requesterEmail', 'requesterCcEmails',
          'type', 'macroServiceId', 'macroServiceName', 'serviceCatalogId', 'serviceCatalogName',
          'regionId', 'region', 'siteId', 'sede', 'sector', 'location', 'priority', 'waterIssue',
        ];
        ticket = {};
        for (const field of DUPLICATE_REQUEST_FIELDS) {
          if (Object.prototype.hasOwnProperty.call(sourceData, field)) {
            ticket[field] = sourceData[field];
          }
        }
        ticket.status = 'Nova OS';
        ticket.attachments = []; // arquivos reais sobem por upload; refs da origem apontam pro Storage dela
        // OS migrada guarda no doc só a JANELA recente — a conversa completa está na
        // subcoleção. Hidrata dela para a duplicata não nascer com o histórico
        // truncado (a cópia é o que semeia a subcoleção da OS nova; a perda seria
        // permanente).
        const sourceHistory = sourceData.historySubcollectionReady
          ? await readTicketHistoryFromSubcollection(sourceSnap.ref, sourceData.history)
          : (Array.isArray(sourceData.history) ? sourceData.history : []);
        ticket.history = [
          // A avaliação é da OS de origem, não desta.
          ...sourceHistory.filter(entrada => !String(entrada?.id || '').startsWith('avaliacao-')),
          {
            id: `dup-${randomUUID()}`,
            type: 'system',
            sender: 'Sistema',
            time: now,
            text: `OS duplicada de ${duplicateFromId} e reiniciada para triagem.`,
            visibility: 'internal',
          },
        ];
        ticket = normalizeTicketForStorage(ticket);
      } else {
        ticket = await preparePublicTicketCreate(db, ticketPayload);
      }

      const ticketId = await reserveNextTicketId(db);
      // trackingToken é capacidade de acesso público à OS — SEMPRE gerado no
      // servidor, nunca aceito do cliente. Aceitá-lo permitia criar uma OS com o
      // token de OUTRA (GET/PATCH público usam limit(1) → o link do solicitante
      // viraria não determinístico). A duplicação ganha um token novo — o certo.
      const trackingToken = `trk_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const uploadedAttachments = await uploadTicketAttachments(
        ticketId,
        Array.isArray(parsedBody?.attachments) ? parsedBody.attachments : []
      );
      const createdTicket = {
        ...ticket,
        id: ticketId,
        trackingToken,
        time: ticket.time || now,
        attachments: [...(Array.isArray(ticket.attachments) ? ticket.attachments : []), ...uploadedAttachments],
        createdAt: now,
        updatedAt: now,
      };

      // create() (não set()): se a sequência de OS regredir (restauração de backup,
      // seed de emulador apontado pra prod, edição manual do contador), o id colidiria
      // com uma OS real — set() a sobrescreveria INTEIRA em silêncio. create() falha
      // alto, forçando o conserto da sequência em vez de destruir a OS existente.
      // ⚠️ A OS E OS SEUS DOIS E-MAILS NUM LOTE SÓ (F2.2b-2, 09/12/2026). Até aqui o
      // navegador pedia a confirmação e a cópia de triagem depois, pelo ramo público de
      // route=send — sem login, e perdidas se a aba fechasse no meio. Agora a OS não
      // existe sem os dois itens na fila, e quem os entrega é o servidor. A duplicação
      // do painel não avisa ninguém (nunca avisou).
      const enfileirarNovaOs = !duplicateFromId;
      const lote = db.batch();
      lote.create(col.doc(ticketId), createdTicket);
      if (enfileirarNovaOs) {
        for (const [chave, tipo] of [
          [NOVA_OS_OUTBOX_KEYS.solicitante, EMAIL_OUTBOX_TYPES.NEW_TICKET_REQUESTER],
          [NOVA_OS_OUTBOX_KEYS.triagem, EMAIL_OUTBOX_TYPES.NEW_TICKET_TRIAGE],
        ]) {
          lote.create(db.collection('emailOutbox').doc(`${ticketId}__${chave}`), {
            id: chave,
            commandKey: chave,
            type: tipo,
            ticketId,
            status: 'pending',
            attempts: 0,
            nextAttemptAt: null,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      try {
        await lote.commit();
      } catch (error) {
        if (isAlreadyExistsError(error)) {
          console.error('[tickets] colisão de id na criação — sequência de OS regredida?', { ticketId, error: error?.message });
          throw new HttpError(409, 'Conflito ao gerar o número da OS. A sequência precisa ser verificada — avise o suporte.');
        }
        throw error;
      }
      await copyTicketHistoryToSubcollection(db, col.doc(ticketId), createdTicket.history)
        .catch(error => console.error('[tickets] falha ao espelhar histórico inicial', { ticketId, error }));

      await writeAuditLog({
        actor: user ? buildActorLabel(user, user.email || user.name || 'painel') : 'Sistema',
        action: 'tickets.create',
        entity: 'ticket',
        entityId: ticketId,
        before: null,
        after: createdTicket,
      });

      // Depois da resposta, sem prender quem abriu a OS: o `waitUntil` mantém a função
      // viva até a entrega acabar (sem ele, a Vercel pode congelar o que sobra depois da
      // resposta). Fora da Vercel (testes, dev local) é só uma promessa solta.
      if (enfileirarNovaOs) waitUntil(entregarNovaOsAgora(ticketId));

      return sendJson(res, 200, { ok: true, ticket: serializeTicketForApi(createdTicket) });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      if (!body?.updates && !body?.publicMessage && !body?.historyTimeEdit && body?.avaliacao === undefined) {
        return sendJson(res, 400, { ok: false, error: 'updates são obrigatórios.' });
      }

      /**
       * AVALIAÇÃO PELO LINK PRÓPRIO (01/12/2026). Ver avaliacao.js e linkDeAvaliacao.js.
       *
       * SOZINHA: com o token de acompanhamento, `updates` ou mensagem junto, a ordem
       * dos `if` decidiria qual ação roda.
       */
      if (body?.avaliacaoToken !== undefined) {
        if (
          body.trackingToken !== undefined ||
          body.updates !== undefined ||
          body.publicMessage !== undefined ||
          body.historyTimeEdit !== undefined
        ) {
          return sendJson(res, 400, { ok: false, error: 'Envie a avaliação sozinha.' });
        }
        await enforceRateLimit(req, {
          bucket: 'avaliacao-patch',
          limit: 30,
          windowMs: 10 * 60 * 1000,
        });
        // Formato conferido ANTES de consultar; inexistente e malformado respondem igual.
        if (!tokenDeAvaliacaoValido(body.avaliacaoToken)) {
          return sendJson(res, 404, { ok: false, error: 'Link de avaliação não encontrado.' });
        }
        const lida = lerAvaliacao(body.avaliacao);
        if (lida.erro) {
          return sendJson(res, 400, { ok: false, error: lida.erro });
        }
        const snapDaAvaliacao = await col.where('avaliacaoToken', '==', body.avaliacaoToken).limit(1).get();
        if (snapDaAvaliacao.empty) {
          return sendJson(res, 404, { ok: false, error: 'Link de avaliação não encontrado.' });
        }
        const docDaAvaliacao = snapDaAvaliacao.docs[0];
        if (acompanhamentoExpirado(docDaAvaliacao.data() || {})) {
          return sendJson(res, 410, { ok: false, error: MENSAGEM_DE_AVALIACAO_EXPIRADA });
        }

          // Status e "uma vez só" relidos DENTRO da transação: a OS pode ter sido
          // reaberta, ou outra aba ter avaliado, entre a busca pelo token e aqui.
          const resultado = await db.runTransaction(async tx => {
            const snap = await tx.get(docDaAvaliacao.ref);
            const data = snap.data() || {};
            // O link ainda é o desta OS? Reaberta e reencerrada entre a busca e aqui, o
            // token mudou — e o do encerramento anterior não pode avaliar o novo.
            if (data.avaliacaoToken !== body.avaliacaoToken) return { linkTrocado: true };
            if (data.avaliacao) return { jaAvaliada: true };
            if (!podeAvaliar(data)) return { naoPode: true };
            const agora = new Date();
            // Objeto montado aqui: do cliente só passam nota, resolveu, aspectos e comentario.
            const avaliacao = {
              nota: lida.avaliacao.nota,
              resolveu: lida.avaliacao.resolveu,
              aspectos: lida.avaliacao.aspectos,
              comentario: lida.avaliacao.comentario,
              em: agora,
            };
            // Entrada INTERNA: o comentário é para a equipe, não para quem tiver o link.
            // ⚠️ `internal`, não `system`: system vira pílula de UMA linha cortada, e o
            // texto passa por `cleanForwardedMessageText`, que apaga linha começando com
            // "Para:", "Data:"… — a equipe lia 70 dos 500 caracteres (auditoria, 30/11).
            const entrada = {
              id: `avaliacao-${randomUUID()}`,
              type: 'internal',
              // Quem avaliou é quem tinha o link — a lista do encerramento é editável, então
              // atribuir ao solicitante seria autoria falsa.
              sender: 'Avaliação pelo link',
              time: agora,
              text: textoDaAvaliacao(avaliacao),
              visibility: 'internal',
            };
            const history = boundEmbeddedHistory(
              [...(Array.isArray(data.history) ? data.history : []), entrada],
              data.historySubcollectionReady === true
            );
            writeTicketHistoryEntries(tx, docDaAvaliacao.ref, [entrada]);
            tx.set(docDaAvaliacao.ref, { avaliacao, history, updatedAt: agora }, { merge: true });
            if (!avaliacao.resolveu) {
              // Na MESMA transação: depois dela, uma falha no aviso perdia o "não
              // resolveu" para sempre — reenviar dá 409. Só o título, sem o comentário:
              // quem for ler abre a OS, com o escopo dela; o `ticketId` prende ao território.
              tx.set(db.collection('notifications').doc(), {
                type: 'requester-evaluation',
                ticketId: docDaAvaliacao.id,
                title: `${docDaAvaliacao.id}: a avaliação diz que o serviço não resolveu`,
                body: '',
                audienceRoles: ['Admin', 'Gestor'],
                read: false,
                createdAt: agora,
                updatedAt: agora,
                ttlAt: notificationTtlAt(),
              });
            }
            return { before: data, avaliacao };
          });

          if (resultado.linkTrocado) {
            return sendJson(res, 404, { ok: false, error: 'Link de avaliação não encontrado.' });
          }
          if (resultado.jaAvaliada) {
            return sendJson(res, 409, { ok: false, error: 'Esta OS já foi avaliada.' });
          }
          if (resultado.naoPode) {
            return sendJson(res, 409, { ok: false, error: 'Só dá para avaliar uma OS encerrada.' });
          }
          await writeAuditLog({
            actor: 'link-de-avaliacao',
            action: 'tickets.avaliacao',
            entity: 'ticket',
            entityId: docDaAvaliacao.id,
            before: resultado.before,
            after: { ...resultado.before, avaliacao: resultado.avaliacao },
          });
          return sendJson(res, 200, { ok: true });
      }

      if (body?.trackingToken) {
        const trackingToken = String(body.trackingToken || '').trim();
        if (!trackingToken) {
          return sendJson(res, 400, { ok: false, error: 'trackingToken inválido.' });
        }

        // Ações públicas via link (aprovação/mensagem): limita abuso por IP.
        await enforceRateLimit(req, {
          bucket: 'ticket-tracking-patch',
          limit: 30,
          windowMs: 10 * 60 * 1000,
        });

        const trackingSnap = await col.where('trackingToken', '==', trackingToken).limit(1).get();
        if (trackingSnap.empty) {
          return sendJson(res, 404, { ok: false, error: 'Ticket não encontrado.' });
        }

        const trackingDoc = trackingSnap.docs[0];
        const beforeData = trackingDoc.data() || {};
        // As ações do solicitante pelo link vencem junto com a leitura.
        if (acompanhamentoExpirado(beforeData)) {
          return sendJson(res, 410, { ok: false, error: MENSAGEM_DE_LINK_EXPIRADO });
        }
        // A avaliação saiu daqui (01/12/2026): vai pelo link próprio (`avaliacaoToken`),
        // que não abre a OS. Quem tem o acompanhamento vê um botão que leva a ele.
        if (body?.avaliacao !== undefined) {
          return sendJson(res, 400, { ok: false, error: 'A avaliação é feita pelo link de avaliação.' });
        }

        const publicMessage = String(body?.publicMessage || '').trim().slice(0, 3000);
        if (publicMessage) {
          const currentStatus = String(beforeData.status || '');
          if (!isTicketOpen(currentStatus)) {
            return sendJson(res, 409, { ok: false, error: 'Esta OS nao aceita novas mensagens pelo link.' });
          }

          // Transação: relê o estado fresco antes de anexar a mensagem ao histórico.
          const msgResult = await db.runTransaction(async tx => {
            const snap = await tx.get(trackingDoc.ref);
            const data = snap.data() || {};
            // ⚠️ A chave é conferida DE NOVO aqui (seguranca, R-B, A5): a busca por ela foi
            // feita fora da transação, e a rotação dos links (`girar-links-da-validacao`) pode
            // trocá-la nesse meio-tempo — a chave velha não pode agir na OS.
            if (data.trackingToken !== trackingToken) return { chaveTrocada: true };
            const status = String(data.status || '');
            if (!isTicketOpen(status)) {
              return { blocked: true };
            }
            const payload = buildPublicRequesterMessagePayload(data, publicMessage);
            writeTicketHistoryEntries(tx, trackingDoc.ref, [payload.history.at(-1)]);
            tx.set(trackingDoc.ref, payload, { merge: true });
            return { before: data, payload };
          });

          if (msgResult.chaveTrocada) {
            return sendJson(res, 404, { ok: false, error: 'Ticket não encontrado.' });
          }
          if (msgResult.blocked) {
            return sendJson(res, 409, { ok: false, error: 'Esta OS nao aceita novas mensagens pelo link.' });
          }
          const payload = msgResult.payload;
          // O carimbo acima só vira "revisar mensagem" quando a atenção é recalculada — o
          // mesmo par da entrada por e-mail (mail.js).
          await recomputeOperationalAttention(db, trackingDoc.id);
          await db.collection('notifications').add({
            type: 'requester-message',
            ticketId: trackingDoc.id,
            title: `Nova mensagem do solicitante - ${trackingDoc.id}`,
            body: publicMessage,
            audienceRoles: ['Admin', 'Gestor'],
            read: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            ttlAt: notificationTtlAt(),
          });
          await writeAuditLog({
            // R2 (seguranca, A5): quem usou o link, não o solicitante — a chave vai a quem
            // está em cópia e já saiu para colegas da sede. Como na avaliação pelo link.
            actor: 'link-de-acompanhamento',
            action: 'tickets.tracking.message',
            entity: 'ticket',
            entityId: trackingDoc.id,
            before: beforeData,
            after: {
              ...beforeData,
              ...payload,
            },
          });
          return sendJson(res, 200, { ok: true });
        }

        const approved = body?.updates?.closureChecklist?.requesterApproved;
        if (approved !== true && approved !== false) {
          return sendJson(res, 400, {
            ok: false,
            error: 'A confirmação do solicitante deve informar closureChecklist.requesterApproved.',
          });
        }

        // Transação: revalida status e idempotência sobre o estado fresco e
        // anexa a entrada de histórico atomicamente.
        const approvalResult = await db.runTransaction(async tx => {
          const snap = await tx.get(trackingDoc.ref);
          const data = snap.data() || {};
          // ⚠️ A chave é conferida DE NOVO aqui (seguranca, R-B, A5): a busca por ela foi
          // feita fora da transação, e a rotação dos links (`girar-links-da-validacao`) pode
          // trocá-la nesse meio-tempo — a chave velha não pode agir na OS.
          if (data.trackingToken !== trackingToken) return { chaveTrocada: true };
          // Idempotência: reenvio do link após a aprovação já registrada não repete.
          if (approved && data?.closureChecklist?.requesterApproved === true) {
            return { alreadyApproved: true };
          }
          const status = String(data.status || '');
          // APROVAR: a UI oferece a confirmação em WAITING_MAINTENANCE_APPROVAL
          // (→ Aguardando pagamento) E em "Aguardando pagamento" (validação tardia,
          // quando o gestor já moveu a OS antes do clique — aqui só carimba, sem
          // transição). REPROVAR: só de WAITING_MAINTENANCE_APPROVAL (→ Em andamento).
          // Fora disso → 409: senão um "reprovar" devolveria pra execução uma OS já
          // em pagamento/encerrada e mutilaria o checklist (transição fora da máquina).
          const canApprove =
            approved && (status === STATUS_WAITING_MAINTENANCE_APPROVAL || status === STATUS_WAITING_PAYMENT);
          const canReject = !approved && status === STATUS_WAITING_MAINTENANCE_APPROVAL;
          if (!canApprove && !canReject) {
            return { notAllowed: true };
          }
          const payload = buildPublicTrackingPayload(data, approved);
          writeTicketHistoryEntries(tx, trackingDoc.ref, [payload.history.at(-1)]);
          tx.set(trackingDoc.ref, payload, { merge: true });
          return { before: data, payload };
        });

        if (approvalResult.chaveTrocada) {
          return sendJson(res, 404, { ok: false, error: 'Ticket não encontrado.' });
        }
        if (approvalResult.notAllowed) {
          return sendJson(res, 409, { ok: false, error: 'Status atual não permite validação pública.' });
        }
        if (approvalResult.alreadyApproved) {
          return sendJson(res, 200, { ok: true, alreadyApproved: true });
        }
        const payload = approvalResult.payload;

        await writeAuditLog({
          actor: 'link-de-acompanhamento', // R2: ver a mensagem pelo link, acima.
          action: approved ? 'tickets.tracking.approve' : 'tickets.tracking.reject',
          entity: 'ticket',
          entityId: trackingDoc.id,
          before: beforeData,
          after: {
            ...beforeData,
            ...payload,
          },
        });

        return sendJson(res, 200, { ok: true });
      }

      const user = await requireAuthenticatedUser(req);
      const actor = resolveActor(user);

      if (user.role !== 'Admin' && user.role !== 'Gestor') {
        return sendJson(res, 403, { ok: false, error: 'Somente Admin ou Gestor podem atualizar tickets pelo painel.' });
      }

      if (!body?.id) {
        return sendJson(res, 400, { ok: false, error: 'id e updates são obrigatórios.' });
      }

      const rawUpdates = body.updates && typeof body.updates === 'object' ? body.updates : {};
      // ⚠️ ANEXO NÃO ENTRA MAIS PELO PATCH (F2.2a, seguranca M5). A tela mandava a lista
      // montada quando a OS foi aberta, e o anexo que outra pessoa subiu depois SUMIA da OS.
      // Agora é a ação `escrever`, que acrescenta sobre o que lê. 409 e não descarte calado:
      // a tela velha diria "salvo" para um anexo que não gravou. `history[]` com anexo é
      // conferido na transação, só nas entradas NOVAS (a tela reenvia as antigas, com anexo).
      //
      // ⚠️ OS CAMPOS DO DIRETOR DA OS TAMBÉM (04/12/2026, papel Diretor e mensagem à
      // Diretoria aposentados; seguranca D4). Qualquer valor, inclusive `[]`: a chave basta.
      // Mesmo 409 `campo-aposentado`, com mensagem própria, e nada desta requisição é
      // gravado — nem os outros campos que vieram junto. Estar fora da allow-list
      // (`ticketPatchScope.js`) é a 2ª camada.
      const campoAposentado = CAMPOS_APOSENTADOS_DO_PATCH.find(([campo]) =>
        Object.prototype.hasOwnProperty.call(rawUpdates, campo)
      );
      if (campoAposentado) {
        const [detalhe, mensagem] = campoAposentado;
        await writeAuditLog({
          actor: buildActorLabel(user, actor),
          action: 'tickets.update.rejected',
          entity: 'ticket',
          entityId: body.id,
          before: { motivo: 'campo-aposentado', detalhe, campos: Object.keys(rawUpdates) },
          after: null,
        }).catch(erro => console.error('[tickets] falha ao registrar recusa', erro));
        return sendJson(res, 409, { ok: false, codigo: 'campo-aposentado', error: mensagem });
      }
      // ⚠️ AS CÓPIAS DA OS SÃO CONFERIDAS E RECUSADAS, NÃO LIMPAS (seguranca A4, F2.2b-1). São
      // elas que a resposta ao solicitante usa como Cc, relidas no despacho. O PATCH gravava
      // qualquer coisa — CRLF com `Bcc:`, vírgula dentro do item, `"Nome" <x>`, 60 endereços,
      // até um objeto —, e o envio "consertava" na hora. Mesma regra da lista do aviso de
      // etapa (`validarDestinatarios`: lista, até 10, um endereço limpo por item, minúsculo),
      // ANTES de normalizar: a normalização esconderia a tentativa. Nada desta requisição é
      // gravado.
      if (Object.prototype.hasOwnProperty.call(rawUpdates, 'requesterCcEmails')) {
        const validacao = validarDestinatarios(rawUpdates.requesterCcEmails);
        if (validacao.erro) {
          await writeAuditLog({
            actor: buildActorLabel(user, actor),
            action: 'tickets.update.rejected',
            entity: 'ticket',
            entityId: body.id,
            before: { motivo: 'copias-invalidas', campos: Object.keys(rawUpdates) },
            after: null,
          }).catch(erro => console.error('[tickets] falha ao registrar recusa', erro));
          return sendJson(res, 400, {
            ok: false,
            codigo: 'copias-invalidas',
            error: 'Cópias inválidas: informe até 10 e-mails, um endereço por item, sem nome nem separador.',
          });
        }
      }
      // ⚠️ QUEM NÃO TROCA ETAPA: O `status` É DESCARTADO E O RESTO SEGUE (correção da F2.0).
      // Hoje nenhum papel que chega aqui deixa de trocar etapa (Admin e Gestor; o Diretor
      // saiu em 04/12/2026) — a trava fica para o dia em que um papel assim voltar.
      // Primeiro foi 403 na requisição inteira, e a nota do Diretor se perdia: a nota interna
      // da Caixa manda `status` SEMPRE, e com a tela desatualizada ele vem diferente do
      // gravado. Descartar é seguro porque a fachada ("OS encerrada." pública) foi fechada
      // onde ela nasce — `sanitizeClientHistoryEntry` torna interna a entrada de sistema de
      // quem não troca etapa. O status nunca chega à transição: `filterTicketPatchFields`
      // o tira de `updates` (era a allow-list do Diretor: viewingBy e history). A tentativa de
      // trocar (status diferente do gravado) vira registro, conferido na transação.
      const statusForaDoPapel =
        Object.prototype.hasOwnProperty.call(rawUpdates, 'status') && !patchFieldsForRole(user.role).has('status');
      const normalizedUpdates = normalizeTicketForStorage(rawUpdates);
      // Allow-list: só passa campo que (a) está na lista E (b) o cliente REALMENTE
      // enviou. O `hasOwnProperty(rawUpdates, field)` é essencial: o normalizer
      // injeta `time: agora` quando ausente — sem o guard, TODO PATCH parcial
      // (inclusive o heartbeat de viewingBy de 45s) sobrescreveria a data de
      // abertura da OS. Identidade (id/trackingToken/createdAt), campos do servidor
      // (updatedAt) e sensíveis (requesterEmail/requester/subject) ficam fora da lista.
      // Escopo POR PAPEL (ver _lib/ticketPatchScope.js): Admin tudo, Gestor os
      // operacionais.
      const updates = filterTicketPatchFields(
        user.role,
        normalizedUpdates,
        new Set(Object.keys(rawUpdates))
      );
      const docRef = col.doc(body.id);

      // A lista que quem encerra conferiu no modal. Malformada é recusada AQUI, antes
      // da transação: 400 sem tocar na OS (seguranca, R1).
      // Com o aviso desligado a lista não é usada, então nem é validada: uma OS com
      // muitas cópias não pode deixar de encerrar por causa de um e-mail que não sai.
      let destinatariosDoAviso = null;
      if (body?.destinatarios !== undefined && body?.avisarSolicitante !== false) {
        const validacao = validarDestinatarios(body.destinatarios);
        if (validacao.erro) return sendJson(res, 400, { ok: false, error: validacao.erro });
        destinatariosDoAviso = validacao.lista;
      }

      // Catálogo territorial para checar escopo (Gestor e Usuario são
      // escopados por região/sede). Admin ignora o escopo, então não carrega.
      const territory = user.role === 'Admin'
        ? { regions: [], sites: [] }
        : await readTerritoryCatalog(db);

      // Preenchido na transação (que pode repetir): a etapa que quem não troca tentou pôr.
      let tentativaDeTrocar = null;
      // Transação: relê o documento e remonta o histórico a partir do estado
      // fresco, evitando que edições concorrentes (ex.: inbound) sejam perdidas.
      const txResult = await db.runTransaction(async tx => {
        const snap = await tx.get(docRef);
        if (!snap.exists) return { notFound: true };

        const data = snap.data() || {};
        if (!canUserAccessTicket(user, { id: snap.id, ...data }, territory.regions, territory.sites)) {
          return { forbidden: true };
        }
        tentativaDeTrocar =
          statusForaDoPapel && normalizedUpdates.status !== data.status
            ? { de: String(data.status || ''), para: isValidStatus(normalizedUpdates.status) ? normalizedUpdates.status : 'status-invalido' }
            : null;

        // ⚠️ O DETALHE DO LOCAL PELO LEITOR DA AÇÃO (F3.5, seguranca A10): uma linha, sem
        // controle nem bidi, até 200. Só quando MUDA: o formulário público aceitava 240 e
        // quebra de linha, e a OS antiga não pode deixar de salvar por um texto que ninguém
        // mexeu. Recusa a requisição inteira, antes de qualquer escrita.
        if (Object.prototype.hasOwnProperty.call(updates, 'location') && String(updates.location ?? '') !== String(data.location ?? '')) {
          const lido = lerDetalhe(updates.location);
          if (lido.erro) return { detalheInvalido: lido.erro };
          updates.location = lido.detalhe ?? '';
        }

        // ⚠️ `driveFileId`/`archived`/`archivedAt` de anexo são do SERVIDOR: o download
        // entrega o arquivo do Drive pelo `driveFileId` gravado na OS. Vindos do cliente,
        // um Gestor apontaria um anexo da OS dele para o arquivo de outra OS. Descarta o
        // do cliente e repõe o já gravado para o mesmo `path` (relido nesta transação).
        Object.assign(updates, pinServerOnlyAttachmentFields(updates, data));

        const freshHistory = Array.isArray(data.history) ? data.history : [];
        const subcollectionReady = data.historySubcollectionReady === true;
        const payload = { ...updates, updatedAt: new Date() };
        let newHistoryEntries = [];
        let editedHistoryEntry = null;
        // Montado no bloco da etapa, GRAVADO no fim: o Firestore exige todas as leituras
        // antes da primeira escrita, e o histórico ainda é lido mais abaixo.
        let itemDoAviso = null;
        const statusChanged = updates.status && updates.status !== data.status;

        // ⚠️ O PATCH NÃO TROCA A ETAPA (F2.0b, ressalva A do seguranca). Pelo devtools,
        // Admin/Gestor cancelavam e reabriam sem motivo, sem `de` e sem idempotência — e
        // reabrir descarta a avaliação. Toda troca vai pela ação `?route=acao`.
        // ⚠️ O ACEITE TAMBÉM (F3.5, 14/12/2026, seguranca A9b): era a única exceção (Nova OS →
        // Em análise, o "Aceitar OS" da Caixa), e virou a ação `aceitar`, que grava o local.
        // Status igual ao gravado não é troca (a nota da Caixa o manda sempre); status
        // inexistente segue para a recusa de sempre (400).
        // Recusa a requisição INTEIRA, antes de qualquer escrita: aceitar o resto e descartar
        // o status diria "salvo" para uma troca que não aconteceu.
        if (statusChanged && isValidStatus(updates.status)) {
          return { useAAcao: { from: String(data.status || ''), to: updates.status } };
        }

        // A transição mora em api/_lib/transicaoDeEtapa.js desde a F2.0 (02/12/2026): a
        // ação `?route=acao` usa a MESMA regra. Os ⚠️ de cada campo foram junto com ela.
        if (statusChanged) {
          const transicao = aplicarTransicaoDeEtapa({
            db,
            ticketId: body.id,
            data,
            status: updates.status,
            user,
            rotuloDoAtor: buildActorLabel(user, actor),
            statusDate: body?.statusDate,
            avisarSolicitante: body?.avisarSolicitante,
            destinatariosDoAviso,
            ticketDepois: { ...data, ...updates },
          });
          if (transicao.recusa) return transicao.recusa;
          // ⚠️ A MESMA TRAVA DE CLASSIFICAÇÃO DA AÇÃO (F2.0, decisão do Chefe): sem ela o
          // PATCH seria o atalho que burla a regra de `?route=acao`. Pelo DESTINO: de
          // Orçamento em diante, venha de onde vier (decisão do dono). Confere também o que
          // JÁ está gravado — o PATCH aceita qualquer id nesses campos. Lê pela transação,
          // antes de qualquer escrita.
          if (exigeClassificacao(updates.status)) {
            const conferida = await conferirClassificacao(tx, db, {
              macroServiceId: 'macroServiceId' in updates ? updates.macroServiceId : data.macroServiceId,
              serviceCatalogId: 'serviceCatalogId' in updates ? updates.serviceCatalogId : data.serviceCatalogId,
            });
            if (!conferida.ok) return { semClassificacao: { from: data.status, to: updates.status } };
          }
          Object.assign(payload, transicao.mudancas);
          itemDoAviso = transicao.itemDoAviso;
        }

        if (Array.isArray(updates.history)) {
          // Cliente enviou histórico (ex.: nova mensagem). Mescla só as entradas
          // NOVAS (por id) sobre o histórico fresco + a entrada de status auto.
          // Sanitiza só as novas (as já existentes o merge ignora): type inválido
          // coagido e sender FORÇADO ao ator — impede forjar entrada "oficial"
          // (type:'system'/sender:'Diretoria') na página pública de acompanhamento.
          const senderLabel = actorHistoryLabel(user, actor);
          const existingIds = new Set(freshHistory.map(entry => entry?.id).filter(Boolean));
          let candidates = updates.history.filter(entry => entry?.id && !existingIds.has(entry.id));

          // Com a subcoleção como fonte da verdade, o array embutido é só uma JANELA
          // recente — o cliente pode ter paginado entradas antigas e reenviá-las.
          // Sem deduplicar contra a subcoleção, elas passariam por "novas": o
          // sanitize reescreveria o `sender` das ORIGINAIS (forja retroativa do que
          // ele existe para impedir) e a janela seria reordenada. O cap evita
          // explodir a transação; PATCH legítimo traz 1-3 entradas novas.
          if (subcollectionReady && candidates.length > 0) {
            // Checa os MAIS RECENTES primeiro: o array do cliente é cronológico, então
            // um slice cru pegaria as mais ANTIGAS e descartaria justamente a mensagem
            // recém-escrita (perda silenciosa). O que passar do cap é tratado como já
            // existente — conservador: no pior caso não regrava algo antigo, nunca
            // perde o que é novo.
            const byRecency = [...candidates].sort((a, b) => sortTimeValue(b?.time) - sortTimeValue(a?.time));
            const checked = byRecency.slice(0, HISTORY_DEDUP_LOOKUP_LIMIT);
            const snaps = await tx.getAll(...checked.map(entry => ticketHistoryEntryRef(docRef, entry.id)));
            const trulyNewIds = new Set(
              checked.filter((_entry, index) => !snaps[index]?.exists).map(entry => entry.id)
            );
            // Reaplica sobre `candidates` para preservar a ordem cronológica original.
            candidates = candidates.filter(entry => trulyNewIds.has(entry.id));
          }

          // M5 (F2.2a): entrada NOVA com anexo não passa — a antiga reenviada pela tela, sim.
          // Nem `attachments`, nem chave de caminho de anexo em QUALQUER profundidade
          // (ressalva A: `meta.attachmentPath` registrava anexo por fora). Antes de qualquer
          // escrita: nada desta requisição é gravado.
          const comAnexo = candidates.find(entry => entry?.attachments !== undefined || temChaveDeCaminhoDeAnexo(entry));
          if (comAnexo) {
            return { campoAposentado: comAnexo.attachments !== undefined ? 'history[].attachments' : 'history[].caminho-de-anexo' };
          }

          const podeTrocarEtapa = patchFieldsForRole(user.role).has('status');
          const sanitizedNew = candidates.map(entry => sanitizeClientHistoryEntry(entry, senderLabel, { podeTrocarEtapa }));
          // Entrada automática de status só quando o cliente NÃO registrou nenhuma
          // entrada nova. A heurística antiga comparava TAMANHOS de array, o que
          // deixa de valer quando o embutido é uma janela (cliente com histórico
          // paginado mandaria mais itens que o servidor e duplicaria o marco).
          const statusEntry =
            statusChanged && sanitizedNew.length === 0
              ? [buildAutomaticStatusHistoryEntry(buildActorLabel(user, actor), data.status || 'Sem status', updates.status)]
              : [];
          newHistoryEntries = [...sanitizedNew, ...statusEntry];
          payload.history = mergeTicketHistory(freshHistory, newHistoryEntries).merged;
        } else if (statusChanged) {
          const statusEntry = buildAutomaticStatusHistoryEntry(
            buildActorLabel(user, actor),
            data.status || 'Sem status',
            updates.status
          );
          newHistoryEntries = [statusEntry];
          payload.history = [...freshHistory, statusEntry];
        }

        // Edição de horário de UMA entrada JÁ existente (caminho dedicado): o
        // cliente manda {id, time}, não o array inteiro — o merge dedup-por-id
        // ignoraria a alteração. SÓ o campo `time` da entrada muda; texto/sender/
        // type/visibility permanecem imutáveis, e as demais entradas não são
        // tocadas (sem o clobber de reescrever todos os horários da visão do cliente).
        if (body.historyTimeEdit && body.historyTimeEdit.id) {
          const editTime = new Date(body.historyTimeEdit.time);
          if (!Number.isNaN(editTime.getTime())) {
            const base = Array.isArray(payload.history) ? payload.history : freshHistory;
            const isInWindow = base.some(entry => entry?.id === body.historyTimeEdit.id);
            if (isInWindow) {
              payload.history = base.map(entry =>
                entry?.id === body.historyTimeEdit.id ? { ...entry, time: editTime } : entry
              );
              editedHistoryEntry = payload.history.find(entry => entry?.id === body.historyTimeEdit.id) || null;
            } else if (subcollectionReady) {
              // Entrada mais antiga que a janela do embutido: edita direto na
              // subcoleção (merge de `time` apenas). Sem isto a edição virava no-op
              // silencioso — a API respondia 200 e o horário voltava no próximo poll.
              const entrySnap = await tx.get(ticketHistoryEntryRef(docRef, body.historyTimeEdit.id));
              if (entrySnap.exists) {
                editedHistoryEntry = { id: body.historyTimeEdit.id, time: editTime };
              }
            }
          }
        }

        if (newHistoryEntries.length > 0 || editedHistoryEntry) {
          writeTicketHistoryEntries(tx, docRef, [...newHistoryEntries, editedHistoryEntry].filter(Boolean));
        }
        // Corta o array embutido: as entradas completas já foram para a subcoleção,
        // que é a fonte de leitura das OS migradas. Sem o corte o doc segue rumo ao
        // teto de 1 MiB (o motivo da migração).
        if (Array.isArray(payload.history)) {
          payload.history = boundEmbeddedHistory(payload.history, subcollectionReady);
        }
        tx.set(docRef, payload, { merge: true });
        if (itemDoAviso) tx.set(itemDoAviso.ref, itemDoAviso.dados);
        return {
          before: data,
          payload,
          aviso: itemDoAviso ? { outboxKey: itemDoAviso.outboxKey, agora: itemDoAviso.agora } : null,
        };
      });

      /**
       * A RECUSA TAMBÉM VIRA REGISTRO.
       *
       * Motivo concreto: chegou um relato de "às vezes ocorrem erros quando
       * atualizamos" e não havia como responder — `writeAuditLog` só rodava no
       * caminho de sucesso, então toda recusa morria na tela de quem tentou. Relato
       * assim vira caça ao fantasma, e a mesma coisa acontece de novo no mês
       * seguinte.
       *
       * Não registra 404 nem 403 de propósito: o primeiro é ruído de link velho, e
       * o segundo já tem trilha própria no acesso negado.
       */
      const recusa =
        (txResult.campoAposentado && { motivo: 'campo-aposentado', detalhe: txResult.campoAposentado }) ||
        (txResult.detalheInvalido && { motivo: 'detalhe-invalido', detalhe: 'location' }) ||
        (txResult.useAAcao && { motivo: 'use-a-acao', detalhe: `${txResult.useAAcao.from} -> ${txResult.useAAcao.to}` }) ||
        (txResult.retiredStatus && { motivo: 'etapa-aposentada', detalhe: txResult.retiredStatus }) ||
        (txResult.invalidStatus && { motivo: 'status-invalido', detalhe: String(txResult.invalidStatus).slice(0, 40) }) ||
        (txResult.invalidStatusDate && { motivo: 'data-da-etapa-invalida', detalhe: String(body?.statusDate || '').slice(0, 40) }) ||
        (txResult.semClassificacao && {
          motivo: 'sem-classificacao',
          detalhe: `${txResult.semClassificacao.from} -> ${txResult.semClassificacao.to}`,
        }) ||
        (txResult.invalidTransition && {
          motivo: 'transicao-nao-permitida',
          detalhe: `${txResult.invalidTransition.from} -> ${txResult.invalidTransition.to}`,
        }) ||
        null;
      if (recusa) {
        // Não derruba a resposta se a auditoria falhar: a recusa é o que importa.
        await writeAuditLog({
          actor: buildActorLabel(user, actor),
          action: 'tickets.update.rejected',
          entity: 'ticket',
          entityId: body.id,
          before: { motivo: recusa.motivo, detalhe: recusa.detalhe, campos: Object.keys(updates) },
          after: null,
        }).catch(erro => console.error('[tickets] falha ao registrar recusa', erro));
      }

      if (txResult.notFound) {
        return sendJson(res, 404, { ok: false, error: 'Ticket não encontrado.' });
      }
      if (txResult.forbidden) {
        return sendJson(res, 403, { ok: false, error: 'Você não tem acesso a esta OS.' });
      }
      if (txResult.campoAposentado) {
        return sendJson(res, 409, { ok: false, codigo: 'campo-aposentado', error: MENSAGEM_CAMPO_APOSENTADO });
      }
      if (txResult.useAAcao) {
        return sendJson(res, 409, { ok: false, codigo: 'use-a-acao', error: 'Troque a etapa pela ação da OS.' });
      }
      if (txResult.detalheInvalido) {
        return sendJson(res, 400, { ok: false, codigo: 'detalhe-invalido', error: txResult.detalheInvalido });
      }
      if (txResult.retiredStatus) {
        return sendJson(res, 409, {
          ok: false,
          error: `A etapa "${txResult.retiredStatus}" saiu do fluxo: a aprovação da diretoria não existe mais.`,
        });
      }
      if (txResult.invalidStatus) {
        // Teto como o da data (seguranca, F2.0b): o status veio cru do corpo.
        return sendJson(res, 400, { ok: false, error: `Status inválido: "${String(txResult.invalidStatus).slice(0, 40)}".` });
      }
      if (txResult.invalidStatusDate) {
        return sendJson(res, 400, { ok: false, error: txResult.invalidStatusDate });
      }
      if (txResult.semClassificacao) {
        return sendJson(res, 409, { ok: false, error: 'Classifique o serviço para avançar.' });
      }
      if (txResult.invalidTransition) {
        return sendJson(res, 409, {
          ok: false,
          error: `Transição não permitida para o seu perfil: "${txResult.invalidTransition.from}" → "${txResult.invalidTransition.to}".`,
        });
      }

      // Sem dado pessoal: o papel e as duas etapas (o "para" só se for um status válido).
      if (tentativaDeTrocar) {
        await writeAuditLog({
          actor: buildActorLabel(user, actor),
          action: 'tickets.acao.rejected',
          entity: 'ticket',
          entityId: body.id,
          before: { motivo: 'status-fora-do-papel', papel: user.role, ...tentativaDeTrocar },
          after: null,
        });
      }

      const beforeData = txResult.before;
      const payload = txResult.payload;

      const auditAction =
        updates.status && updates.status !== beforeData.status
          ? 'tickets.status.change'
          : 'tickets.update';

      await writeAuditLog({
        actor: buildActorLabel(user, actor),
        action: auditAction,
        entity: 'ticket',
        entityId: body.id,
        before: beforeData,
        after: {
          ...beforeData,
          ...payload,
          // Quem calou o aviso, ou para quem ele foi: a lista do encerramento pode ter
          // endereço de fora da OS, e isso precisa ter dono (seguranca, R1/R2).
          ...(auditAction === 'tickets.status.change'
            ? {
                avisoDeEtapa: {
                  avisarSolicitante: body?.avisarSolicitante !== false,
                  destinatarios: destinatariosDoAviso,
                  outboxKey: txResult.aviso?.outboxKey || null,
                },
              }
            : {}),
        },
      });

      // A projeção depende de campos que ESTE patch escreve: suspensão, status,
      // próxima ação e a própria correção humana. Sem recalcular aqui, suspender uma
      // OS deixava a atenção antiga na tela até chegar um e-mail — que pode nunca vir.
      if (
        'attention' in updates ||
        'attentionOverride' in updates ||
        'nextAction' in updates ||
        'status' in updates
      ) {
        await recomputeOperationalAttention(db, body.id);
      }

      // `agora`: o aviso pode sair já — a tela pede o envio em seguida e não espera o
      // cron. Marcado para depois (limite de 30 min), quem entrega é o worker.
      return sendJson(res, 200, { ok: true, ...(txResult.aviso ? { avisoDeEtapa: txResult.aviso } : {}) });
    }

    if (req.method === 'DELETE') {
      const admin = await requireAdminUser(req);
      const actor = resolveActor(admin);
      const body = await readJsonBody(req);
      const id = String(body?.id || '').trim();
      if (!id) {
        return sendJson(res, 400, { ok: false, error: 'id é obrigatório.' });
      }

      const result = await deleteTicketCascade(db, id);
      await writeAuditLog({
        actor,
        action: 'tickets.delete',
        entity: 'ticket',
        entityId: id,
        before: result.before,
        after: result.deleted,
      });

      return sendJson(res, 200, { ok: true, id, deleted: result.deleted });
    }

    res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
  } catch (error) {
    return sendError(res, error, 'Falha no endpoint de tickets.');
  }
}
