import { toDateOrNull } from './dates.js';
import { randomUUID } from 'node:crypto';
import { HttpError } from './http.js';
import { notificationTtlAt } from './notificationState.js';

const OUTBOX_KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * O MOTIVO DA FALHA, em texto que serve para alguém decidir algo.
 *
 * Era `String(error?.message || error || fallback)`. Quando o erro é um objeto SEM
 * `.message` — o caso das respostas de erro da API do Gmail, que trazem o motivo em
 * `response.data.error.message` — o `String(objeto)` devolve `"[object Object]"`.
 *
 * Encontrado em produção: o aviso de OS nova da OS-0274 para apoio02@px.example
 * tentou 6 vezes entre 29/07 e 13/08, virou dead-letter, e o único registro do porquê
 * era `[object Object]`. O e-mail não chegou e ninguém tinha como descobrir a causa —
 * que é exatamente o que este campo existe para responder.
 *
 * A ordem abaixo vai do mais específico ao mais bruto, e o JSON é o último recurso
 * antes do texto genérico: feio de ler, mas contém o motivo.
 */
export function describeOutboxError(error, fallback) {
  if (!error) return fallback;
  if (typeof error === 'string') return error.trim() || fallback;

  const message =
    error.message ||
    error.response?.data?.error?.message ||
    error.error?.message ||
    error.error_description ||
    error.errors?.[0]?.message;
  if (message) return String(message);

  try {
    const json = JSON.stringify(error);
    if (json && json !== '{}' && json !== 'null') return json;
  } catch {
    // Referência circular — cai no genérico, que ainda é melhor que "[object Object]".
  }
  return fallback;
}
export const DELIVERY_LEASE_MS = 2 * 60 * 1000;
export const MAX_EMAIL_OUTBOX_ATTEMPTS = 6;

// Tipos de e-mail que a fila sabe entregar. Cada tipo tem um renderizador de
// payload no mail.js (buildOutboxPayload). Manter como allow-list: um doc com tipo
// desconhecido nunca é reivindicado (falha fechada) em vez de virar envio errado.
export const EMAIL_OUTBOX_TYPES = Object.freeze({
  FINANCE_PAYMENT: 'finance.payment',
  MANAGER_NEW_TICKET: 'ticket.manager-notification',
  // Aviso de troca de etapa ao solicitante, enfileirado pela transação do PATCH
  // (api/_lib/avisoDeEtapa.js). Até 02/12/2026 saía do navegador.
  STATUS_REQUESTER: 'ticket.status.requester',
  // Confirmação de nova OS ao solicitante e cópia à triagem, enfileiradas pelo POST que
  // cria a OS, no mesmo batch (F2.2b-2, 09/12/2026). Até aqui o navegador pedia as duas
  // pelo ramo público de route=send, sem login.
  NEW_TICKET_REQUESTER: 'ticket.created.requester',
  NEW_TICKET_TRIAGE: 'ticket.created.triage',
  // Resposta da equipe ao solicitante, enfileirada pela transação da ação `escrever`
  // (F2.2b-1, 09/12/2026). Até aqui o navegador montava e mandava pelo route=send livre.
  REQUESTER_REPLY: 'ticket.reply.requester',
});

// As chaves fixas dos dois itens de nova OS: uma OS, um item de cada.
export const NOVA_OS_OUTBOX_KEYS = Object.freeze({
  solicitante: 'nova-os-solicitante',
  triagem: 'nova-os-triagem',
});
const KNOWN_EMAIL_OUTBOX_TYPES = new Set(Object.values(EMAIL_OUTBOX_TYPES));

export function isKnownEmailOutboxType(type) {
  return KNOWN_EMAIL_OUTBOX_TYPES.has(String(type || ''));
}

// Rótulo humano por tipo — usado no alerta de dead-letter (antes o texto era
// fixo em "e-mail financeiro", o que passou a mentir com a fila generalizada).
export function describeEmailOutboxType(type) {
  switch (String(type || '')) {
    case EMAIL_OUTBOX_TYPES.FINANCE_PAYMENT:
      return 'O e-mail financeiro';
    case EMAIL_OUTBOX_TYPES.MANAGER_NEW_TICKET:
      return 'O aviso de nova OS ao gestor';
    case EMAIL_OUTBOX_TYPES.STATUS_REQUESTER:
      return 'O aviso de troca de etapa ao solicitante';
    case EMAIL_OUTBOX_TYPES.NEW_TICKET_REQUESTER:
      return 'A confirmação de nova OS ao solicitante';
    case EMAIL_OUTBOX_TYPES.NEW_TICKET_TRIAGE:
      return 'A cópia de nova OS à triagem';
    case EMAIL_OUTBOX_TYPES.REQUESTER_REPLY:
      return 'A resposta ao solicitante';
    default:
      return 'Um e-mail da fila';
  }
}
const RETRY_DELAYS_MS = [
  60 * 1000,
  5 * 60 * 1000,
  15 * 60 * 1000,
  60 * 60 * 1000,
  4 * 60 * 60 * 1000,
];

export function normalizeOutboxKey(value) {
  const key = String(value || '').trim();
  if (!OUTBOX_KEY_PATTERN.test(key)) {
    throw new HttpError(400, 'outboxKey inválida.');
  }
  return key;
}

export function isEmailOutboxLeaseActive(data, now = new Date()) {
  const leaseAt = toDateOrNull(data?.leaseAt);
  return Boolean(
    data?.status === 'processing' &&
    leaseAt &&
    leaseAt.getTime() + DELIVERY_LEASE_MS > now.getTime()
  );
}

export function getEmailOutboxRetryDelayMs(attempts) {
  const index = Math.max(0, Math.min(RETRY_DELAYS_MS.length - 1, Number(attempts || 1) - 1));
  return RETRY_DELAYS_MS[index];
}

export function isEmailOutboxEligible(data, now = new Date()) {
  const status = String(data?.status || 'pending');
  const attempts = Number(data?.attempts || 0);
  if (status === 'sent' || status === 'dead-letter' || attempts >= MAX_EMAIL_OUTBOX_ATTEMPTS) {
    return false;
  }
  if (status === 'processing') return !isEmailOutboxLeaseActive(data, now);
  // Pendente pode nascer MARCADO para depois: o aviso de etapa espera 30 min desde o
  // último da mesma OS. Item sem o campo (todos os antigos) sai na hora, como antes.
  if (status === 'pending') {
    const marcadoPara = toDateOrNull(data?.nextAttemptAt);
    return !marcadoPara || marcadoPara.getTime() <= now.getTime();
  }
  if (status !== 'failed') return false;

  const nextAttemptAt = toDateOrNull(data?.nextAttemptAt);
  return !nextAttemptAt || nextAttemptAt.getTime() <= now.getTime();
}

export async function claimEmailOutbox(db, ticketId, outboxKey, options = {}) {
  const key = normalizeOutboxKey(outboxKey);
  const ref = db.collection('emailOutbox').doc(`${ticketId}__${key}`);
  const leaseToken = randomUUID();
  const respectSchedule = options.respectSchedule === true;
  // Booleano, ou função do item: quem reabre o quê depende do TIPO, que só se conhece aqui,
  // na transação (A6: item financeiro morto só o Admin reabre).
  const podeReabrir = data =>
    typeof options.allowDeadLetterRetry === 'function'
      ? options.allowDeadLetterRetry(data) === true
      : options.allowDeadLetterRetry === true;

  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, 'E-mail pendente não encontrado.');
    const data = snap.data() || {};
    if (data.ticketId !== ticketId || !isKnownEmailOutboxType(data.type)) {
      throw new HttpError(409, 'E-mail pendente incompatível com esta OS.');
    }
    if (data.status === 'sent') {
      return { state: 'sent', data, ref };
    }
    if (
      !podeReabrir(data) &&
      (data.status === 'dead-letter' ||
        Number(data.attempts || 0) >= MAX_EMAIL_OUTBOX_ATTEMPTS)
    ) {
      return { state: 'dead-letter', data, ref };
    }

    if (isEmailOutboxLeaseActive(data)) {
      return { state: 'busy', data, ref };
    }
    // O aviso de etapa marcado para depois não sai antes da hora nem quando um usuário
    // pede o envio: senão o limite de 30 min por OS valeria só para o cron.
    const avisoMarcado = data.type === EMAIL_OUTBOX_TYPES.STATUS_REQUESTER && data.status === 'pending';
    if ((respectSchedule || avisoMarcado) && !isEmailOutboxEligible(data)) {
      return { state: 'deferred', data, ref };
    }

    const now = new Date();
    tx.set(ref, {
      status: 'processing',
      leaseToken,
      leaseAt: now,
      attempts: Number(data.attempts || 0) + 1,
      lastError: null,
      nextAttemptAt: null,
      updatedAt: now,
    }, { merge: true });
    return { state: 'claimed', data, ref, leaseToken };
  });

  return result;
}

export async function markEmailOutboxSent(ref, leaseToken, delivery) {
  const now = new Date();
  await ref.firestore.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const data = snap.data() || {};
    if (data.status === 'sent') return;
    if (data.leaseToken !== leaseToken) {
      throw new HttpError(409, 'A tentativa de entrega não possui mais o bloqueio da outbox.');
    }
    tx.set(ref, {
      status: 'sent',
      sentAt: now,
      messageId: delivery?.messageId || null,
      provider: delivery?.provider || null,
      leaseToken: null,
      leaseAt: null,
      lastError: null,
      updatedAt: now,
    }, { merge: true });
  });
}

export async function markEmailOutboxFailed(ref, leaseToken, error) {
  if (!ref || !leaseToken) return;
  const now = new Date();
  await ref.firestore.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const data = snap.data() || {};
    if (data.status === 'sent' || data.leaseToken !== leaseToken) return;
    const attempts = Number(data.attempts || 0);
    const isDeadLetter = attempts >= MAX_EMAIL_OUTBOX_ATTEMPTS;
    tx.set(ref, {
      status: isDeadLetter ? 'dead-letter' : 'failed',
      leaseToken: null,
      leaseAt: null,
      lastError: describeOutboxError(error, 'Falha ao enviar e-mail.').slice(0, 1000),
      lastFailedAt: now,
      nextAttemptAt: isDeadLetter
        ? null
        : new Date(now.getTime() + getEmailOutboxRetryDelayMs(attempts)),
      deadLetterAt: isDeadLetter ? now : null,
      updatedAt: now,
    }, { merge: true });
    if (isDeadLetter) {
      tx.set(ref.firestore.collection('notifications').doc(`outbox-${ref.id}`), {
        type: 'alert',
        ticketId: data.ticketId || null,
        title: `Falha definitiva no envio - ${data.ticketId || 'Serv3'}`,
        body: `${describeEmailOutboxType(data.type)} atingiu o limite de tentativas e precisa de intervenção administrativa.`,
        audienceRoles: ['Admin', 'Gestor'],
        action: data.ticketId
          ? data.type === EMAIL_OUTBOX_TYPES.FINANCE_PAYMENT
            ? { label: 'Abrir financeiro', view: 'finance', ticketId: data.ticketId }
            : { label: 'Abrir OS', view: 'inbox', ticketId: data.ticketId }
          : null,
        createdAt: now,
        updatedAt: now,
        ttlAt: notificationTtlAt(now),
      }, { merge: true });
    }
  });
}

/**
 * Registra falha do DESPACHO — a chamada interna que nem chegou a reivindicar o item.
 *
 * `markEmailOutboxFailed` exige `leaseToken`, que só existe depois que `?route=send`
 * reivindica. Quando a falha é ANTES disso (URL interna irresolvível, 401 na chamada
 * interna, timeout de rede), não havia função nenhuma que registrasse: o worker
 * devolvia `failed: N` no corpo da resposta HTTP e o documento ficava intacto.
 *
 * O efeito medido em 12/08: 85 avisos de "OS nova" parados desde 28/07, todos com
 * `attempts: 0` e `status: pending`, enquanto o workflow do Actions acumulava 277
 * execuções BEM-SUCEDIDAS. Nada estava quebrado do ponto de vista de quem olhava o
 * check verde. A fila era imortal e invisível ao mesmo tempo, e o retry/backoff/
 * dead-letter — que existe e é testado — nunca engatava, porque tudo nele depende de
 * campos que só a outra ponta escrevia.
 *
 * Não sobrescreve quem já tem dono: item com `leaseToken` está EM VOO (a outra camada
 * registra o desfecho) e `sent`/`dead-letter` já terminaram.
 */
export async function markEmailOutboxDispatchFailure(ref, error, now = new Date()) {
  if (!ref) return false;
  return ref.firestore.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const data = snap.data() || {};
    if (data.status === 'sent' || data.status === 'dead-letter') return false;
    if (data.leaseToken) return false;

    const attempts = Number(data.attempts || 0) + 1;
    const isDeadLetter = attempts >= MAX_EMAIL_OUTBOX_ATTEMPTS;
    tx.set(ref, {
      status: isDeadLetter ? 'dead-letter' : 'failed',
      attempts,
      leaseToken: null,
      leaseAt: null,
      lastError: describeOutboxError(error, 'Falha ao despachar e-mail.').slice(0, 1000),
      lastFailedAt: now,
      nextAttemptAt: isDeadLetter ? null : new Date(now.getTime() + getEmailOutboxRetryDelayMs(attempts)),
      deadLetterAt: isDeadLetter ? now : null,
      updatedAt: now,
    }, { merge: true });

    if (isDeadLetter) {
      tx.set(ref.firestore.collection('notifications').doc(`outbox-${ref.id}`), {
        type: 'alert',
        ticketId: data.ticketId || null,
        title: `Falha definitiva no envio - ${data.ticketId || 'Serv3'}`,
        body: `${describeEmailOutboxType(data.type)} atingiu o limite de tentativas e precisa de intervenção administrativa.`,
        audienceRoles: ['Admin', 'Gestor'],
        action: data.ticketId
          ? data.type === EMAIL_OUTBOX_TYPES.FINANCE_PAYMENT
            ? { label: 'Abrir financeiro', view: 'finance', ticketId: data.ticketId }
            : { label: 'Abrir OS', view: 'inbox', ticketId: data.ticketId }
          : null,
        createdAt: now,
        updatedAt: now,
        ttlAt: notificationTtlAt(now),
      }, { merge: true });
    }
    return true;
  });
}

/**
 * Todos os destinatários de um item da outbox, num envio só.
 *
 * A entrega lia `recipients[0]` e ignorava o resto — o que casava com o enfileiramento
 * antigo (um documento por pessoa) e produzia N mensagens idênticas sobre a mesma OS:
 * 4 no pior caso medido, 7 no escopo com mais gestores. Agora o item carrega todos, e
 * ler só o primeiro passaria a ser perda silenciosa de destinatário.
 *
 * Aceita string ou array, apara, normaliza para minúsculas e remove repetido — a mesma
 * pessoa em dois escopos (sede e região) não pode virar dois endereços no cabeçalho.
 */
export function resolveOutboxRecipients(value) {
  const bruto = Array.isArray(value) ? value : [value];
  const limpos = bruto
    .flatMap(item => String(item || '').split(','))
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(limpos)];
}

/**
 * Encerra um item cuja OS não existe mais — sem alarme.
 *
 * Não é falha de entrega: é mensagem que perdeu o assunto. Em 12/08 a coordenadora
 * pediu a exclusão das OS da universidade (solicitantes abrindo duplicadas) e 105 OS
 * sairam do banco; 22 avisos enfileirados passaram a apontar para o vazio. Sem este
 * caminho eles seriam retentados seis vezes e cada um viraria um alerta de "falha
 * definitiva" para Admin e Gestor — 22 alarmes sobre exclusões deliberadas.
 *
 * Fica em `dead-letter` (estado terminal que já existe, e o painel de Saúde de E-mail
 * lista) com o motivo escrito, mas NÃO gera notificação: some da fila, continua
 * auditável, não acorda ninguém.
 */
// `leaseToken`: quem reivindicou o item pode encerrá-lo (o aviso de etapa só descobre no
// despacho que a OS já mudou de etapa). Sem ele, item em voo não é tocado.
export async function closeEmailOutboxObsolete(ref, motivo = 'A OS desta mensagem não existe mais.', leaseToken = null) {
  if (!ref) return false;
  return ref.firestore.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const data = snap.data() || {};
    if (data.status === 'sent' || data.status === 'dead-letter') return false;
    if (data.leaseToken && data.leaseToken !== leaseToken) return false;
    tx.set(ref, {
      status: 'dead-letter',
      leaseToken: null,
      leaseAt: null,
      nextAttemptAt: null,
      deadLetterAt: new Date(),
      obsolete: true,
      lastError: String(motivo).slice(0, 1000),
      updatedAt: new Date(),
    }, { merge: true });
    return true;
  });
}
