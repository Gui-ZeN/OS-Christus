/**
 * RESPOSTA AO SOLICITANTE PELA FILA (F2.2b-1, 09/12/2026).
 *
 * A ação `escrever` no modo `solicitante` cria, na mesma transação da entrada, o item
 * `emailOutbox/${id}__${chave}` (tipo `ticket.reply.requester`), só com referências; o
 * despacho monta o e-mail da OS relida e da entrada gravada. Aqui conta QUEM recebe, O QUE
 * vai e QUANTOS saem — com efeito conferido no MIME do Gmail falso, no item da fila, na OS
 * e na auditoria. O CONTEÚDO completo é o do teste de ouro (ouro-resposta-ao-solicitante.mjs).
 *
 * Os casos E3–E9 vêm do roteiro do `seguranca` (scratchpad f22b-email-no-servidor.mjs);
 * cada verificação leva o critério do briefing ("C2"…"C9").
 *
 * Pré-requisitos: emulador (auth + firestore + storage) e `npm run dev:seed`.
 * ⚠️ Confira a contagem final: suíte que não roda nada também sai 0.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= '127.0.0.1:9199';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'os@christus.com.br';
process.env.TICKET_ALWAYS_CC_EMAIL = 'caixa-fixa@christus.com.br';
process.env.APP_BASE_URL = 'https://serv3.teste';
process.env.CRON_SECRET = 'segredo-do-cron-de-teste-com-mais-de-32-caracteres';

import { randomUUID } from 'node:crypto';
import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldPath, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// ── Gmail falso: só o transporte; o MIME é o de verdade ────────────────────────
const enviados = [];
let gmailFalha = 0;
function lerRaw(raw) {
  const texto = Buffer.from(String(raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const headers = {};
  for (const linha of texto.split('\r\n\r\n')[0].split('\r\n')) {
    const i = linha.indexOf(':');
    if (i > 0) headers[linha.slice(0, i).trim()] = linha.slice(i + 1).trim();
  }
  const anexos = [...texto.matchAll(/Content-Disposition: attachment; filename="([^"]*)"/g)].map(m => m[1]);
  const titulo = Buffer.from(String((/=\?UTF-8\?B\?([^?]*)\?=/.exec(headers.Subject || '') || [])[1] || ''), 'base64').toString('utf8') || headers.Subject || '';
  return { texto, headers, anexos, titulo, os: headers['X-OS-Ticket-ID'], to: (headers.To || '').toLowerCase(), cc: (headers.Cc || '').toLowerCase() };
}
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        if (gmailFalha > 0) { gmailFalha -= 1; throw Object.assign(new Error('Gmail fora (teste)'), { code: 503 }); }
        enviados.push(lerRaw(requestBody.raw));
        return { data: { id: `g-${enviados.length}`, threadId: requestBody.threadId || `gt-${enviados.length}` } };
      },
      get: async () => ({ data: { payload: { headers: [{ name: 'Message-ID', value: `<g-${enviados.length}@mail.gmail.com>` }] } } }),
      list: async () => ({ data: { messages: [] } }),
    },
  },
});

initializeApp({ projectId: 'os-christus', storageBucket: 'os-christus.appspot.com' });
const db = getFirestore();
const bucket = getStorage().bucket();
const { default: tickets } = await import('../../api/tickets.js');
const { default: mail } = await import('../../api/mail.js');
const { ticketHistoryEntryRef } = await import('../../api/_lib/tickets.js');
const { recomputeOperationalAttention } = await import('../../api/_lib/operationalAttention.js');

function chamar(handler, { method = 'POST', query = {}, token, body, headers = {} }) {
  const req = { method, query, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(p) { try { resolve({ status: res.statusCode, json: JSON.parse(p) }); } catch { resolve({ status: res.statusCode, json: p }); } },
    };
    handler(req, res).catch(reject);
  });
}
const enviar = (token, body) => chamar(mail, { query: { route: 'send' }, token, body });
const peloCron = (ticketId, outboxKey) => enviar(process.env.CRON_SECRET, { ticketId, outboxKey });
const chave = () => `nota-${randomUUID()}`;
const escrever = (token, id, dados, k = chave(), extra = {}) => chamar(tickets, { query: { route: 'acao' }, token, body: { id, acao: 'escrever', chave: k, dados, ...extra } });
const patch = (token, body) => chamar(tickets, { method: 'PATCH', token, body });

async function login(email) {
  const r = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}

const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const itens = async id => (await db.collection('emailOutbox').where('ticketId', '==', id).get()).docs.map(d => ({ docId: d.id, ...d.data() }));
const item = async (id, k) => (await db.collection('emailOutbox').doc(`${id}__${k}`).get()).data() || null;
const auditoria = async id => (await db.collection('auditLogs').where('entityId', '==', id).get()).docs.map(d => d.data());
const entrada = async (id, k) => (await ticketHistoryEntryRef(db.collection('tickets').doc(id), k).get()).data() || null;
const saidasDa = (id, desde) => enviados.slice(desde).filter(m => m.os === id);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
async function subir(path) { await bucket.file(path).save(PDF, { contentType: 'application/pdf' }); return path; }

// ── Massa ────────────────────────────────────────────────────────────────────
const velho = Timestamp.fromDate(new Date(Date.now() - 20 * 86400000));
const OS = Array.from({ length: 23 }, (_, i) => `OS-9972${String(i).padStart(2, '0')}`);
const [A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S, T, U, V, W] = OS;
const PREFIXO_DO_LIMITE = 'resposta-ao-solicitante__';

async function limparLimites() {
  const snap = await db.collection('rateLimits')
    .where(FieldPath.documentId(), '>=', PREFIXO_DO_LIMITE)
    .where(FieldPath.documentId(), '<', `${PREFIXO_DO_LIMITE}~`).get();
  for (const d of snap.docs) await d.ref.delete();
}
async function limpar() {
  for (const id of OS) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
    const conversa = db.collection('emailThreads').doc(id);
    for (const d of (await conversa.collection('messages').get()).docs) await d.ref.delete();
    await conversa.delete().catch(() => {});
    for (const col of ['emailOutbox', 'emailEvents']) for (const d of (await db.collection(col).where('ticketId', '==', id).get()).docs) await d.ref.delete();
    for (const d of (await db.collection('auditLogs').where('entityId', '==', id).get()).docs) await d.ref.delete();
    const [arquivos] = await bucket.getFiles({ prefix: `attachments/tickets/messages/${id}/` }).catch(() => [[]]);
    for (const f of arquivos) await f.delete().catch(() => {});
  }
  await limparLimites();
}
async function semear(id, extra = {}) {
  await db.collection('tickets').doc(id).set({
    subject: 'Infiltração na sala 3', status: 'Em andamento', sede: 'PQL3', regionId: 'universidade', siteId: 'pql3', region: 'universidade',
    requester: 'Solicitante', requesterEmail: 'sol@cliente.example', requesterCcEmails: ['copia@cliente.example'],
    trackingToken: `trk_fila_${id.slice(-2)}`, time: velho, createdAt: velho, stageEnteredAt: velho, history: [], attachments: [], ...extra,
  });
}
await limpar();
for (const id of OS) await semear(id);
await semear(D, { sede: 'SUL3', regionId: 'regiao-sul', siteId: 'sul3', region: 'regiao-sul' }); // fora do escopo do Gestor

const admin = await login('admin@test.local');
const gestor = await login('gestor.e2e@test.local'); // universidade/pql3
const usuario = await login('usuario.pe@test.local');
const nomeDoGestor = (await db.collection('users').doc('user-gestor-e2e').get()).data()?.name;
let r;

// ═══ C2 — o item nasce na transação da escrita, só com referências ════════════════════
const FORJADO = 'MARCA-FORJADA';
const laudo = await subir(`attachments/tickets/messages/${A}/public/laudo-${randomUUID().slice(0, 8)}.pdf`);
const kA = chave();
let n = enviados.length;
r = await escrever(gestor, A, {
  modo: 'solicitante', texto: 'Visita marcada para quinta.\n<a href="https://phish.example">clique</a>', anexos: [{ path: laudo, name: 'laudo.pdf' }],
  toEmail: 'atacante@fora.example', ccEmail: 'cc-injetado@fora.example', html: FORJADO, trigger: 'EMAIL-FINANCEIRO-PAGAMENTO', sender: 'Diretoria Christus',
}, kA, { toEmail: 'atacante@fora.example', html: FORJADO, sender: 'Diretoria Christus' });
check('C2 escrever (solicitante) → 200 e devolve email.outboxKey = chave', r.status === 200 && r.json?.email?.outboxKey === kA, `HTTP ${r.status} email=${JSON.stringify(r.json?.email)}`);
const itemA = await item(A, kA);
check('C2 o item existe, tipo ticket.reply.requester, pendente', itemA?.type === 'ticket.reply.requester' && itemA?.status === 'pending' && itemA?.chave === kA && itemA?.attempts === 0, JSON.stringify(itemA && { type: itemA.type, status: itemA.status }));
check('C2 o item guarda o ator do TOKEN {uid, role, label} e o remetente sem papel',
  Boolean(itemA?.ator?.uid) && itemA?.ator?.role === 'Gestor' && Boolean(itemA?.ator?.label) && itemA?.remetente === nomeDoGestor, JSON.stringify(itemA?.ator) + ` remetente=${itemA?.remetente}`);
check('C2 o item NÃO guarda texto, destinatário, cópias nem nada do pedido',
  Boolean(itemA) && !/Visita marcada|atacante@|cc-injetado@|MARCA-FORJADA|FINANCEIRO|Diretoria Christus|sol@cliente|copia@cliente/.test(JSON.stringify(itemA))
  && !['texto', 'text', 'toEmail', 'para', 'copias', 'html', 'ccEmail'].some(c => c in itemA), Object.keys(itemA || {}).join(','));
check('C2 nenhum e-mail sai só por escrever (a entrega é pedida depois)', enviados.length === n, `saídas+${enviados.length - n}`);
const entradaA = await entrada(A, kA);
check('C2 a entrada pública da mesma chave existe', entradaA?.visibility === 'public' && entradaA?.acao?.tipo === 'escrever');

// Mesma transação: se o item não pode nascer, a entrada também não.
const kB = chave();
await db.collection('emailOutbox').doc(`${B}__${kB}`).set({ id: kB, ticketId: B, type: 'ticket.reply.requester', status: 'sent', plantado: true });
r = await escrever(gestor, B, { modo: 'solicitante', texto: 'não pode gravar sozinha' }, kB);
check('C2 item já ocupado → a ação falha e a ENTRADA também não grava (mesma transação)', r.status >= 500 && !(await entrada(B, kB)) && (await item(B, kB))?.plantado === true, `HTTP ${r.status}`);

// Nota interna: nenhum item, garantido pelo servidor.
r = await escrever(gestor, C, { modo: 'interna', texto: 'Fornecedor X cobrou caro' });
check('C2 nota interna → 200, sem `email` na resposta e NENHUM item da OS', r.status === 200 && !('email' in (r.json || {})) && (await itens(C)).length === 0, `email=${JSON.stringify(r.json?.email)} itens=${(await itens(C)).length}`);
// …e uma chave de nota interna forjada como outboxKey não acha nada.
n = enviados.length;
r = await enviar(gestor, { ticketId: C, outboxKey: chave() });
// (O 404 do claim sai 400 pelo catch genérico do handleSend — comportamento antigo, fora da fatia.)
check('C2 outboxKey de nota sem item → 4xx, nada sai', r.status >= 400 && r.status < 500 && enviados.length === n, `HTTP ${r.status}`);

// Sem e-mail do solicitante.
await semear(E, { requesterEmail: '' });
const kE = chave();
r = await escrever(gestor, E, { modo: 'solicitante', texto: 'sem para quem mandar' }, kE);
check('C2 OS sem requesterEmail → 200, email:{semDestinatario:true}, nenhum item', r.status === 200 && r.json?.email?.semDestinatario === true && (await itens(E)).length === 0, JSON.stringify(r.json?.email));
r = await escrever(gestor, E, { modo: 'solicitante', texto: 'sem para quem mandar' }, kE);
check('C2 a repetição sem destinatário → repetida e semDestinatario', r.status === 200 && r.json?.repetida === true && r.json?.email?.semDestinatario === true, JSON.stringify(r.json?.email));

// Repetição: 1 item e a chave devolvida.
r = await escrever(gestor, A, { modo: 'solicitante', texto: 'Visita marcada para quinta.\n<a href="https://phish.example">clique</a>', anexos: [{ path: laudo, name: 'laudo.pdf' }] }, kA);
check('C2 repetição → 200 repetida, email.outboxKey e continua 1 item', r.status === 200 && r.json?.repetida === true && r.json?.email?.outboxKey === kA && (await itens(A)).length === 1, JSON.stringify(r.json?.email));
r = await escrever(gestor, A, { modo: 'solicitante', texto: 'outro texto, mesma chave' }, kA);
check('C2 mesma chave com outro texto → 409 chave-em-uso, sem 2º item', r.status === 409 && (await itens(A)).length === 1, `HTTP ${r.status}`);
const auditA = (await auditoria(A)).find(a => a.action === 'tickets.escrever');
check('C2 auditoria tickets.escrever diz que foi para a fila, sem o texto', auditA?.after?.email === 'na-fila' && !JSON.stringify(auditA).includes('Visita marcada'));

// Usuario não escreve ao solicitante; Gestor fora do escopo não acha a OS.
r = await escrever(usuario, F, { modo: 'solicitante', texto: 'oi' });
check('C2 Usuario → 403 papel, nenhum item', r.status === 403 && (await itens(F)).length === 0, `HTTP ${r.status}`);
r = await escrever(gestor, D, { modo: 'solicitante', texto: 'oi' });
check('C2 Gestor em OS de outra região → 404 nao-encontrada, nenhum item', r.status === 404 && (await itens(D)).length === 0, `HTTP ${r.status}`);

// ═══ C3 — o despacho monta tudo da OS e da entrada ═══════════════════════════════════
n = enviados.length;
const corpoLivre = id => ({
  ticketId: id, trigger: 'EMAIL-FINANCEIRO-PAGAMENTO', toEmail: 'atacante@fora.example', ccEmail: 'cc-injetado@fora.example', cc: 'cc2@fora.example',
  html: `<a href="https://phish.example">${FORJADO}</a>`, text: FORJADO, subject: FORJADO,
  templateData: { title: FORJADO, bodyText: FORJADO, useBodyOnly: true, ctaUrl: 'https://phish.example' },
  variables: { tracking: { url: 'https://phish.example' } }, trackingToken: FORJADO, overrideConversationCopies: false, skipThread: true, internalCopy: true,
  attachments: [{ path: `attachments/tickets/payments/${id}/comprovante.pdf`, name: 'comprovante.pdf' }],
});
r = await enviar(gestor, { ...corpoLivre(A), outboxKey: kA });
const mA = saidasDa(A, n)[0];
check('C3 entrega pelo Gestor com corpo livre junto da chave → 200 e 1 e-mail', r.status === 200 && saidasDa(A, n).length === 1, `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
check('C3 To = requesterEmail da OS', mA?.to === 'sol@cliente.example', `To=${mA?.to}`);
check('C3 Cc = requesterCcEmails da OS + CC fixo, nada do pedido', /copia@cliente\.example/.test(mA?.cc || '') && /caixa-fixa@christus\.com\.br/.test(mA?.cc || '') && !/fora\.example/.test(mA?.cc || ''), `Cc=${mA?.cc}`);
check('C3 nada forjado no e-mail (html, ctaUrl, título, token, gatilho)', Boolean(mA) && !mA.texto.includes(FORJADO) && !/financeiro|pagamento/i.test(mA.titulo), mA?.titulo);
// O texto digitado vai como TEXTO: no HTML, o `<a href>` da pessoa sai escapado, nunca link.
const htmlA = String(mA?.texto || '').split('Content-Type: text/html')[1]?.split('--oschristus_alt')[0] || '';
check('C3 HTML digitado sai escapado (sem <a href> do usuário)', htmlA.includes('&lt;a href=') && !/<a href="https:\/\/phish\.example"/.test(htmlA), htmlA.slice(htmlA.indexOf('Visita'), htmlA.indexOf('Visita') + 120));
check('C3 título "<nome> enviou uma nova mensagem", sem o papel', Boolean(mA) && mA.texto.includes(`${nomeDoGestor} enviou uma nova mensagem`) && !mA.texto.includes(`${nomeDoGestor} (Gestor)`));
check('C3 o corpo é o texto gravado (com a lista de anexos)', Boolean(mA) && mA.texto.includes('Visita marcada para quinta.') && mA.texto.includes('Anexos enviados:\n- laudo.pdf'));
check('C3 vai o anexo DA ENTRADA; o do corpo livre não', mA?.anexos?.includes('laudo.pdf') && !mA?.anexos?.includes('comprovante.pdf'), JSON.stringify(mA?.anexos));
check('C3 X-OS-Tracking-Token é o da OS', mA?.headers?.['X-OS-Tracking-Token'] === `trk_fila_${A.slice(-2)}`, mA?.headers?.['X-OS-Tracking-Token']);
check('C3 o item ficou sent', (await item(A, kA))?.status === 'sent');
check('C3 a conversa da OS nasceu (skipThread do pedido ignorado)', (await db.collection('emailThreads').doc(A).get()).data()?.toEmail === 'sol@cliente.example');
n = enviados.length;
const d2 = await enviar(gestor, { ticketId: A, outboxKey: kA });
const d3 = await peloCron(A, kA);
check('C3 a mesma chave de novo (Gestor + cron) → alreadySent, nada sai', enviados.length === n && d2.json?.alreadySent === true && d3.json?.alreadySent === true, `saídas+${enviados.length - n}`);

// A3: conversa sequestrada por envio antigo do modo livre não decide nada.
await db.collection('emailThreads').doc(G).set({ ticketId: G, threadScope: 'requester', toEmail: 'atacante@fora.example', ccEmail: 'outro@fora.example', participants: ['atacante@fora.example'], lastMessageId: '<x@y>' });
const kG = chave();
await escrever(gestor, G, { modo: 'solicitante', texto: 'Resposta normal' }, kG);
n = enviados.length;
await enviar(gestor, { ticketId: G, outboxKey: kG });
const mG = saidasDa(G, n)[0];
check('C3 conversa com To/Cc alheios → vai ao solicitante e às cópias DA OS', mG?.to === 'sol@cliente.example' && !/fora\.example/.test(`${mG?.to} ${mG?.cc}`), `To=${mG?.to} Cc=${mG?.cc}`);

// Gestor de outro território pedindo a entrega de um item legítimo (do Admin, na OS de fora).
const kD = chave();
r = await escrever(admin, D, { modo: 'solicitante', texto: 'Resposta do Admin' }, kD);
check('C3 Admin responde em qualquer região → 200 e 1 item', r.status === 200 && r.json?.email?.outboxKey === kD);
n = enviados.length;
r = await enviar(gestor, { ticketId: D, outboxKey: kD });
check('C3 Gestor de outro território pede a entrega → 403, nada sai, item intacto',
  r.status === 403 && enviados.length === n && Number((await item(D, kD))?.attempts || 0) === 0, `HTTP ${r.status}`);
for (const [desc, corpo] of [
  ['chave alheia com o id de uma OS dele', { ticketId: H, outboxKey: kD }],
  ['chave com barra', { ticketId: H, outboxKey: `../${D}__${kD}` }],
  ['ticketId com o prefixo da OS alheia', { ticketId: `${D}__${kD}`, outboxKey: kD }],
]) {
  n = enviados.length;
  r = await enviar(gestor, corpo);
  check(`C3 ${desc} → 4xx, nada sai`, r.status >= 400 && r.status < 500 && enviados.length === n, `HTTP ${r.status}`);
}

// Aba fechada: ninguém pede; o worker entrega, e a atenção "revisar mensagem" fecha.
await semear(H, { lastInboundAt: Timestamp.fromDate(new Date(Date.now() - 3600_000)), lastInboundMessageId: 'inbound-h' });
await recomputeOperationalAttention(db, H);
check('C3 (pré) OS com mensagem do solicitante sem resposta → revisar-mensagem', (await ler(H)).operationalAttention?.kind === 'revisar-mensagem', (await ler(H)).operationalAttention?.kind);
const kH = chave();
await escrever(gestor, H, { modo: 'solicitante', texto: 'Respondendo pelo worker' }, kH);
n = enviados.length;
// O worker pega 8 por passada, em ordem de id: o que outros testes deixaram na fila vem antes.
for (let volta = 0; volta < 25 && (await item(H, kH))?.status !== 'sent'; volta++) {
  r = await chamar(mail, { query: { route: 'outbox-worker' }, token: process.env.CRON_SECRET, body: {} });
}
r = await chamar(mail, { query: { route: 'outbox-worker' }, token: process.env.CRON_SECRET, body: {} });
const depoisH = await ler(H);
check('C3 aba fechada: o worker entrega exatamente 1 (e a passada seguinte, nenhum)', r.status === 200 && saidasDa(H, n).length === 1 && (await item(H, kH))?.status === 'sent', `HTTP ${r.status} saídas=${saidasDa(H, n).length}`);
check('C3 …e carimba lastOutboundAt e fecha revisar-mensagem', Boolean(depoisH.lastOutboundAt) && depoisH.operationalAttention?.kind !== 'revisar-mensagem', `kind=${depoisH.operationalAttention?.kind}`);

// Entrega ATRASADA: o solicitante escreveu depois da resposta; a entrega não fecha a revisão dele.
const kI = chave();
await escrever(gestor, I, { modo: 'solicitante', texto: 'Resposta que vai atrasar' }, kI);
await new Promise(res => setTimeout(res, 20));
await db.collection('tickets').doc(I).set({ lastInboundAt: new Date(), lastInboundMessageId: 'inbound-depois' }, { merge: true });
await recomputeOperationalAttention(db, I);
n = enviados.length;
await peloCron(I, kI);
const depoisI = await ler(I);
check('C3 entrega atrasada depois de nova mensagem → sai, mas revisar-mensagem CONTINUA aberta',
  saidasDa(I, n).length === 1 && depoisI.operationalAttention?.kind === 'revisar-mensagem', `kind=${depoisI.operationalAttention?.kind}`);

// Falha do Gmail, nova tentativa, concorrência.
const kJ = chave();
await escrever(gestor, J, { modo: 'solicitante', texto: 'Gmail vai falhar' }, kJ);
gmailFalha = 1;
await enviar(gestor, { ticketId: J, outboxKey: kJ });
const falhou = await item(J, kJ);
check('C3 falha do Gmail → item failed com nextAttemptAt (não some)', falhou?.status === 'failed' && Boolean(falhou?.nextAttemptAt), `status=${falhou?.status}`);
n = enviados.length;
await enviar(gestor, { ticketId: J, outboxKey: kJ });
await enviar(gestor, { ticketId: J, outboxKey: kJ });
check('C3 nova tentativa depois da falha → 1 e-mail no total', saidasDa(J, n).length === 1, `saídas=${saidasDa(J, n).length}`);
const kL = chave();
await escrever(gestor, L, { modo: 'solicitante', texto: 'Três ao mesmo tempo' }, kL);
n = enviados.length;
await Promise.all([enviar(gestor, { ticketId: L, outboxKey: kL }), peloCron(L, kL), enviar(admin, { ticketId: L, outboxKey: kL })]);
check('C3 três entregas simultâneas → 1 e-mail', saidasDa(L, n).length === 1, `saídas=${saidasDa(L, n).length}`);

// O e-mail do solicitante saiu da OS antes da entrega: nada sai, o item fecha.
const kM = chave();
await escrever(gestor, M, { modo: 'solicitante', texto: 'O endereço vai sumir' }, kM);
await db.collection('tickets').doc(M).set({ requesterEmail: '' }, { merge: true });
n = enviados.length;
r = await peloCron(M, kM);
check('C3 OS sem requesterEmail na entrega → skipped no-recipient, nada sai, item fechado',
  r.json?.skipped === 'no-recipient' && saidasDa(M, n).length === 0 && (await item(M, kM))?.status === 'sent', JSON.stringify(r.json));

// O filtro de papel usa o AUTOR do item, também quando quem entrega é o cron.
async function itemPlantado(id, papel) {
  const k = chave();
  const arquivo = await subir(`attachments/tickets/messages/${id}/public/planta-${randomUUID().slice(0, 8)}.pdf`);
  const anexo = { id: randomUUID(), name: 'planta.pdf', path: arquivo, contentType: 'application/pdf', size: PDF.length, url: '', category: 'attachment' };
  await db.collection('tickets').doc(id).set({ attachments: [anexo] }, { merge: true });
  await ticketHistoryEntryRef(db.collection('tickets').doc(id), k).set({
    id: k, type: 'tech', visibility: 'public', channel: 'public', sender: 'X (Gestor)', time: new Date(), text: 'Segue a planta', attachments: [anexo], acao: { tipo: 'escrever', chave: k, impressao: 'x' },
  });
  await db.collection('emailOutbox').doc(`${id}__${k}`).set({
    id: k, commandKey: k, chave: k, type: 'ticket.reply.requester', ticketId: id, status: 'pending', attempts: 0, nextAttemptAt: null,
    ...(papel === undefined ? {} : { ator: { uid: 'u', role: papel, label: 'X' } }), remetente: 'X', createdAt: new Date(), updatedAt: new Date(),
  });
  return { k, arquivo };
}
for (const [desc, id, papel] of [['papel Usuario', N, 'Usuario'], ['sem ator gravado', O, undefined]]) {
  const { k, arquivo } = await itemPlantado(id, papel);
  n = enviados.length;
  await peloCron(id, k);
  const m = saidasDa(id, n)[0];
  check(`C3 item com ${desc}, entregue pelo cron → sai SEM o anexo`, Boolean(m) && !m.anexos.includes('planta.pdf'), JSON.stringify(m?.anexos));
  check(`C3 …e o descarte fica na auditoria (email.anexo.descartado, papel)`, (await auditoria(id)).some(a => a.action === 'email.anexo.descartado' && a.before?.path === arquivo && a.before?.motivo === 'papel'));
}
{
  // O mesmo item legítimo (papel Gestor) pelo cron leva o anexo: o filtro não é "nunca".
  const { k } = await itemPlantado(P, 'Gestor');
  n = enviados.length;
  await peloCron(P, k);
  check('C3 item do Gestor entregue pelo cron → leva o anexo', saidasDa(P, n)[0]?.anexos?.includes('planta.pdf'), JSON.stringify(saidasDa(P, n)[0]?.anexos));
}
{
  // Item apontando uma nota INTERNA (plantado): encerrado, nada sai.
  const k = chave();
  await ticketHistoryEntryRef(db.collection('tickets').doc(Q), k).set({ id: k, type: 'internal', visibility: 'internal', sender: 'X (Gestor)', time: new Date(), text: 'segredo interno', acao: { tipo: 'escrever', chave: k, impressao: 'x' } });
  await db.collection('emailOutbox').doc(`${Q}__${k}`).set({ id: k, chave: k, type: 'ticket.reply.requester', ticketId: Q, status: 'pending', attempts: 0, ator: { uid: 'u', role: 'Gestor', label: 'X' }, remetente: 'X' });
  n = enviados.length;
  r = await peloCron(Q, k);
  check('C3 item que aponta nota interna → nada sai, item encerrado sem alarme', saidasDa(Q, n).length === 0 && r.json?.skipped === 'sem-resposta' && (await item(Q, k))?.status === 'dead-letter' && (await item(Q, k))?.obsolete === true, JSON.stringify(r.json));
}

// ═══ C4 — arquivo da pasta internal/ numa resposta ao solicitante ═════════════════════
// Decisão do dono (09/12): ACEITA, como antes. A Caixa sobe a foto inserida no canal da aba
// aberta; quem insere em "Nota Interna" e troca para o solicitante não pode ver erro.
{
  const interno = await subir(`attachments/tickets/messages/${R}/internal/foto-colada-${randomUUID().slice(0, 8)}.pdf`);
  const publico = await subir(`attachments/tickets/messages/${R}/public/foto-${randomUUID().slice(0, 8)}.pdf`);
  const k = chave();
  r = await escrever(gestor, R, { modo: 'solicitante', texto: 'Segue', anexos: [{ path: publico, name: 'foto.pdf' }, { path: interno, name: 'colada.pdf' }] }, k);
  check('C4 anexo internal/ em resposta ao solicitante → 200, com item na fila', r.status === 200 && r.json?.email?.outboxKey === k && (await itens(R)).length === 1, `HTTP ${r.status} ${r.json?.codigo || ''}`);
  const n = enviados.length;
  r = await enviar(gestor, { ticketId: R, outboxKey: k });
  const m = saidasDa(R, n)[0];
  check('C4 …e os dois arquivos vão no e-mail', r.status === 200 && Boolean(m) && m.anexos.includes('foto.pdf') && m.anexos.includes('colada.pdf'), `HTTP ${r.status} ${JSON.stringify(m?.anexos)}`);
}

// ═══ C5 — limite de 20 respostas ao solicitante por pessoa em 10 min ══════════════════
await limparLimites();
{
  let aceitas = 0;
  const chaves = [];
  for (let i = 0; i < 20; i++) {
    const k = chave();
    chaves.push(k);
    const rr = await escrever(gestor, S, { modo: 'solicitante', texto: `mensagem ${i}` }, k);
    if (rr.status === 200) aceitas++;
  }
  const k21 = chave();
  const r21 = await escrever(gestor, S, { modo: 'solicitante', texto: 'a vigésima primeira' }, k21);
  check('C5 20 respostas aceitas; a 21ª → 429 limite-de-respostas', aceitas === 20 && r21.status === 429 && r21.json?.codigo === 'limite-de-respostas', `aceitas=${aceitas} 21ª=${r21.status} ${r21.json?.codigo}`);
  check('C5 …sem entrada e sem item da 21ª', !(await entrada(S, k21)) && !(await item(S, k21)) && (await itens(S)).length === 20, `itens=${(await itens(S)).length}`);
  const rep = await escrever(gestor, S, { modo: 'solicitante', texto: 'mensagem 3' }, chaves[3]);
  check('C5 repetir um pedido já gravado no limite → 200 repetida (repetição não conta)', rep.status === 200 && rep.json?.repetida === true, `HTTP ${rep.status}`);
  r = await escrever(gestor, S, { modo: 'interna', texto: 'nota interna continua' });
  check('C5 nota interna não conta no limite', r.status === 200, `HTTP ${r.status}`);
  r = await escrever(admin, S, { modo: 'solicitante', texto: 'outra pessoa' });
  check('C5 o limite é por pessoa (o Admin ainda responde)', r.status === 200 && Boolean(r.json?.email?.outboxKey), `HTTP ${r.status}`);
  // Passada a janela, a MESMA chave da recusa serve (nada foi gravado com ela).
  const snap = await db.collection('rateLimits').where(FieldPath.documentId(), '>=', PREFIXO_DO_LIMITE).where(FieldPath.documentId(), '<', `${PREFIXO_DO_LIMITE}~`).get();
  for (const d of snap.docs) await d.ref.set({ windowStart: Date.now() - 11 * 60 * 1000 }, { merge: true });
  const depois = await escrever(gestor, S, { modo: 'solicitante', texto: 'a vigésima primeira' }, k21);
  check('C5 passada a janela, a mesma chave da recusa grava → 200', depois.status === 200 && depois.json?.email?.outboxKey === k21, `HTTP ${depois.status}`);
}
await limparLimites();

// ═══ C6 — item financeiro em dead-letter: só o Admin reabre ═══════════════════════════
await db.collection('emailOutbox').doc(`${T}__fin-aaaaaaaa`).set({ id: 'fin-aaaaaaaa', ticketId: T, type: 'finance.payment', status: 'dead-letter', attempts: 6, recipients: ['fornecedor@fora.example'] });
n = enviados.length;
r = await enviar(gestor, { ticketId: T, outboxKey: 'fin-aaaaaaaa' });
const fin = await item(T, 'fin-aaaaaaaa');
check('C6 Gestor reabre item FINANCEIRO morto → 403, nada sai, item intacto', r.status === 403 && enviados.length === n && fin?.status === 'dead-letter' && fin?.attempts === 6, `HTTP ${r.status} status=${fin?.status}`);
r = await enviar(admin, { ticketId: T, outboxKey: 'fin-aaaaaaaa' });
check('C6 Admin reabre o mesmo item → passa (não 403) e o item é reivindicado', r.status !== 403 && (await item(T, 'fin-aaaaaaaa'))?.attempts === 7, `HTTP ${r.status} attempts=${(await item(T, 'fin-aaaaaaaa'))?.attempts}`);
{
  // Outros tipos o Gestor continua reabrindo.
  const k = chave();
  await escrever(gestor, T, { modo: 'solicitante', texto: 'resposta que morreu' }, k);
  await db.collection('emailOutbox').doc(`${T}__${k}`).set({ status: 'dead-letter', attempts: 6 }, { merge: true });
  n = enviados.length;
  r = await enviar(gestor, { ticketId: T, outboxKey: k });
  check('C6 Gestor reabre resposta ao solicitante morta → 200 e sai', r.status === 200 && saidasDa(T, n).length === 1, `HTTP ${r.status}`);
  n = enviados.length;
  r = await peloCron(T, `fin-aaaaaaaa`);
  check('C6 depois disso o cron não manda o financeiro de novo', [409, 200].includes(r.status) && saidasDa(T, n).length === 0, `HTTP ${r.status}`);
}

// ═══ C7 — PATCH requesterCcEmails valida e recusa ════════════════════════════════════
for (const [desc, cc] of [
  ['CRLF + Bcc', ['ok@cliente.example\r\nBcc: oculto@fora.example']],
  ['vírgula dentro do item', ['a@cliente.example,b@fora.example']],
  ['nome com <>', ['"Fulano" <x@fora.example>']],
  ['11 cópias', Array.from({ length: 11 }, (_, i) => `c${i}@cliente.example`)],
  ['objeto', { a: 'x@fora.example' }],
  ['texto em vez de lista', 'a@cliente.example'],
]) {
  const antes = JSON.stringify((await ler(U)).requesterCcEmails);
  const rr = await patch(gestor, { id: U, updates: { requesterCcEmails: cc } });
  const depois = JSON.stringify((await ler(U)).requesterCcEmails);
  check(`C7 PATCH requesterCcEmails com ${desc} → 400, nada gravado`, rr.status === 400 && rr.json?.codigo === 'copias-invalidas' && antes === depois, `HTTP ${rr.status} gravado=${depois.slice(0, 80)}`);
}
{
  const antes = JSON.stringify((await ler(U)).requesterCcEmails);
  const rr = await patch(gestor, { id: U, updates: { requesterCcEmails: ['ok@cliente.example'], location: 'Sala A' } });
  check('C7 controle: cópia válida junto de outro campo → 200, os dois gravam', rr.status === 200 && antes !== JSON.stringify((await ler(U)).requesterCcEmails) && (await ler(U)).location === 'Sala A', `HTTP ${rr.status}`);
  const rr2 = await patch(gestor, { id: U, updates: { requesterCcEmails: ['x@cliente.example\nBcc: y@fora.example'], location: 'Sala B' } });
  check('C7 cópia ruim junto de outro campo → 400 e NENHUM dos dois grava', rr2.status === 400 && (await ler(U)).location === 'Sala A', `HTTP ${rr2.status} location=${(await ler(U)).location}`);
}
{
  const rr = await patch(gestor, { id: U, updates: { requesterCcEmails: ['nova.copia@cliente.example', 'outra@cliente.example'] } });
  check('C7 troca válida → 200, gravada e auditada', rr.status === 200
    && JSON.stringify((await ler(U)).requesterCcEmails) === JSON.stringify(['nova.copia@cliente.example', 'outra@cliente.example'])
    && (await auditoria(U)).some(a => a.action !== 'tickets.update.rejected' && JSON.stringify(a.after || {}).includes('nova.copia@cliente.example')), `HTTP ${rr.status}`);
  const rr2 = await patch(gestor, { id: U, updates: { requesterCcEmails: [] } });
  check('C7 esvaziar as cópias → 200', rr2.status === 200 && (await ler(U)).requesterCcEmails?.length === 0, `HTTP ${rr2.status}`);
}

// ═══ C8 — a aba velha (modo livre) durante a transição ════════════════════════════════
const corpoDaAbaVelha = (id, texto) => ({
  ticketId: id, trackingToken: `trk_fila_${id.slice(-2)}`, toEmail: 'sol@cliente.example', ccEmail: 'copia@cliente.example', overrideConversationCopies: true,
  trigger: 'EMAIL-NOVA-MENSAGEM', attachments: [],
  variables: { ticket: { id, subject: 'Infiltração na sala 3', sede: 'PQL3' }, message: { sender: nomeDoGestor, body: texto } },
  templateData: { title: `${nomeDoGestor} enviou uma nova mensagem`, ticketSubject: 'Infiltração na sala 3', status: 'Em andamento', bodyText: texto, useBodyOnly: true },
});
{
  const k = chave();
  await escrever(gestor, V, { modo: 'solicitante', texto: 'TEXTO-DA-ABA-VELHA' }, k);
  n = enviados.length;
  r = await enviar(gestor, corpoDaAbaVelha(V, 'TEXTO-DA-ABA-VELHA'));
  check('C8 aba velha depois de escrever (item na fila) → 200 skipped pelo-servidor, nada sai', r.status === 200 && r.json?.skipped === 'pelo-servidor' && saidasDa(V, n).length === 0, JSON.stringify(r.json));
  r = await enviar(admin, corpoDaAbaVelha(V, 'TEXTO-DA-ABA-VELHA'));
  check('C8 …também pelo Admin', r.status === 200 && r.json?.skipped === 'pelo-servidor' && saidasDa(V, n).length === 0, JSON.stringify(r.json));
  await enviar(gestor, { ticketId: V, outboxKey: k });
  check('C8 e a entrega pela fila sai uma vez só (1 e-mail no total)', saidasDa(V, n).length === 1, `saídas=${saidasDa(V, n).length}`);
  check('C8 nenhum email.send.legado quando foi pelo servidor', !(await auditoria(V)).some(a => a.action === 'email.send.legado'));
}
{
  // Sem resposta recente na fila (o envio livre de sempre): envia e deixa a trilha.
  n = enviados.length;
  r = await enviar(gestor, corpoDaAbaVelha(K, 'TEXTO-LEGADO-SIGILOSO'));
  const legado = (await auditoria(K)).filter(a => a.action === 'email.send.legado');
  check('C8 modo livre sem item correlato → envia como hoje (200, 1 e-mail)', r.status === 200 && !r.json?.skipped && saidasDa(K, n).length === 1, JSON.stringify(r.json).slice(0, 120));
  check('C8 …e grava email.send.legado, sem o texto', legado.length === 1 && legado[0].after?.papel === 'Gestor' && !JSON.stringify(legado[0]).includes('TEXTO-LEGADO-SIGILOSO') && !JSON.stringify(legado[0]).includes('sol@cliente'), JSON.stringify(legado[0]?.after));
  // seguranca R1 (10/12): o relay não escolhe o gatilho da resposta. Sem gatilho, também fica a trilha.
  const { trigger: _semGatilho, ...relay } = corpoDaAbaVelha(K, 'RELAY-SEM-GATILHO');
  r = await enviar(gestor, { ...relay, html: '<p>RELAY-SEM-GATILHO</p>' });
  const semGatilho = (await auditoria(K)).filter(a => a.action === 'email.send.legado' && a.after?.trigger === null);
  check('C8 envio livre SEM o gatilho da resposta também grava email.send.legado, sem o texto', semGatilho.length === 1 && semGatilho[0].after?.papel === 'Gestor' && !JSON.stringify(semGatilho[0]).includes('RELAY-SEM-GATILHO'), `HTTP ${r.status} ${JSON.stringify(semGatilho.map(a => a.after))}`);
  // Resposta antiga (mais de 10 min) com item: não correlaciona.
  const k = chave();
  await escrever(gestor, F, { modo: 'solicitante', texto: 'resposta de ontem' }, k);
  const os = await ler(F);
  const historico = (os.history || []).map(h => (h.id === k ? { ...h, time: Timestamp.fromDate(new Date(Date.now() - 11 * 60 * 1000)) } : h));
  await db.collection('tickets').doc(F).set({ history: historico }, { merge: true });
  n = enviados.length;
  r = await enviar(gestor, corpoDaAbaVelha(F, 'mensagem nova pela aba velha'));
  check('C8 resposta da fila com mais de 10 min → não correlaciona: envia e audita legado', r.status === 200 && saidasDa(F, n).length === 1 && (await auditoria(F)).some(a => a.action === 'email.send.legado'), JSON.stringify(r.json).slice(0, 120));
  n = enviados.length;
  r = await enviar(usuario, corpoDaAbaVelha(F, 'x'));
  check('C8 Usuario no modo livre continua 403', r.status === 403 && saidasDa(F, n).length === 0, `HTTP ${r.status}`);
}

// ═══ C9 — mensagem do solicitante pela página de acompanhamento ═════════════════════
{
  const id = O;
  await semear(id, { lastOutboundAt: Timestamp.fromDate(new Date(Date.now() - 86400000)) });
  await recomputeOperationalAttention(db, id);
  r = await chamar(tickets, { method: 'PATCH', body: { trackingToken: `trk_fila_${id.slice(-2)}`, publicMessage: 'A goteira voltou hoje cedo.' } });
  const os = await ler(id);
  const ultima = (os.history || []).at(-1);
  check('C9 mensagem pelo link → 200 e grava lastInboundAt', r.status === 200 && Boolean(os.lastInboundAt), `HTTP ${r.status}`);
  check('C9 lastInboundMessageId = id da entrada public-message-…', String(os.lastInboundMessageId || '').startsWith('public-message-') && os.lastInboundMessageId === ultima?.id, `${os.lastInboundMessageId} × ${ultima?.id}`);
  check('C9 …e abre revisar-mensagem', os.operationalAttention?.kind === 'revisar-mensagem' && os.operationalAttention?.sourceId === os.lastInboundMessageId, JSON.stringify(os.operationalAttention));
  const k = chave();
  await escrever(gestor, id, { modo: 'solicitante', texto: 'Vamos verificar.' }, k);
  await enviar(gestor, { ticketId: id, outboxKey: k });
  check('C9 a resposta da equipe entregue fecha a revisão', (await ler(id)).operationalAttention?.kind !== 'revisar-mensagem', (await ler(id)).operationalAttention?.kind);
}

// ═══ C10 — a entrega ATRASADA de uma resposta velha não faz o carimbo andar para trás ═
// (auditor, 10/12: o mutante `carimboDeSaida = gravadaEm` sobrevivia.) R1 falha no Gmail; o
// solicitante escreve; R2 sai e fecha a revisão; o worker entrega R1. Sem o "nunca regride",
// lastOutboundAt volta para t1 e a OS reabre "revisar mensagem" já respondida.
{
  const id = W;
  const pausa = () => new Promise(ok => setTimeout(ok, 30));
  const ms = v => (v?.toDate ? v.toDate() : new Date(v)).getTime();
  const k1 = chave();
  await escrever(gestor, id, { modo: 'solicitante', texto: 'R1 vai atrasar' }, k1);
  gmailFalha = 1;
  await enviar(gestor, { ticketId: id, outboxKey: k1 });
  await pausa();
  await db.collection('tickets').doc(id).set({ lastInboundAt: new Date(), lastInboundMessageId: 'inbound-t2' }, { merge: true });
  await recomputeOperationalAttention(db, id);
  await pausa();
  const k2 = chave();
  await escrever(gestor, id, { modo: 'solicitante', texto: 'R2 responde a mensagem nova' }, k2);
  await enviar(gestor, { ticketId: id, outboxKey: k2 });
  const depoisR2 = await ler(id);
  check('C10 R2 entregue fecha a revisão', depoisR2.operationalAttention?.kind !== 'revisar-mensagem', depoisR2.operationalAttention?.kind);
  await db.collection('emailOutbox').doc(`${id}__${k1}`).update({ nextAttemptAt: null });
  const n = enviados.length;
  r = await peloCron(id, k1);
  const fim = await ler(id);
  check('C10 R1 atrasada sai pelo worker', r.status === 200 && saidasDa(id, n).length === 1, `HTTP ${r.status}`);
  check('C10 …e lastOutboundAt não regride', ms(fim.lastOutboundAt) >= ms(depoisR2.lastOutboundAt), `${ms(depoisR2.lastOutboundAt)} -> ${ms(fim.lastOutboundAt)}`);
  check('C10 …nem reabre revisar-mensagem', fim.operationalAttention?.kind !== 'revisar-mensagem', fim.operationalAttention?.kind);
}

await limpar();
const falhas = results.filter(x => !x.pass).length;
console.log(`\n${results.length - falhas}/${results.length} PASS`);
process.exit(falhas ? 1 : 0);
