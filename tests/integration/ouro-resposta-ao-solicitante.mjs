/**
 * TESTE DE OURO — o que sai quando a equipe responde ao solicitante (F2.2b-1).
 *
 * A F2.2b-1 tira a montagem do e-mail da resposta do navegador (`notifyTicketPublicReply`,
 * src/services/ticketEmail.ts) e a põe no servidor: a ação `escrever` enfileira um item
 * `ticket.reply.requester` e a tela só pede a entrega pelo `outboxKey`. O risco dessa troca
 * de encanamento é o e-mail mudar sem ninguém perceber: o assunto perder a sede, o cartão
 * perder a garantia, a resposta sair fora da conversa, o anexo sumir. Este teste grava,
 * normalizado, TUDO o que o fluxo produz — o e-mail no fio (To, Cc, assunto, corpo,
 * anexos, cabeçalhos de conversa) e os efeitos no banco (a OS, o histórico, a conversa,
 * o registro de envio) — e compara com o gravado.
 *
 * Dois casos: OS com conversa aberta e anexo (e garantia com data); OS sem conversa, com
 * os interessados em cópia e garantia "Não informada".
 *
 * O gravado nasceu do FLUXO ANTIGO (`--fluxo-antigo`, na HEAD c82b1e8): `escrever` e depois
 * `route=send` com o corpo EXATO que `notifyTicketPublicReply` montava (reproduzido em
 * `corpoComoATela`, com o catálogo lido pela mesma rota que a tela lê). Depois da F2.2b-1 o
 * fluxo antigo não roda mais até o fim — a aba velha é reconhecida e não manda o segundo
 * e-mail (`skipped: 'pelo-servidor'`) —, e o padrão passa a ser o NOVO: `escrever`, depois
 * a entrega pelo `outboxKey` devolvido. O gravado NÃO muda junto: é ele que prova que a
 * troca não mexeu no que o solicitante recebe.
 *
 *   node tests/integration/ouro-resposta-ao-solicitante.mjs                         compara (fluxo novo)
 *   node tests/integration/ouro-resposta-ao-solicitante.mjs --gravar --fluxo-antigo regrava (só de propósito)
 *
 * Pré-requisitos: emulador (auth + firestore + storage) e `npm run dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= '127.0.0.1:9199';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'triagem@christus.com.br';
process.env.TICKET_ALWAYS_CC_EMAIL = 'caixa-fixa@christus.com.br';
process.env.APP_BASE_URL = 'http://localhost:3000';
process.env.CRON_SECRET = 'segredo-do-cron-de-teste-com-mais-de-32-caracteres';

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const GRAVADO = fileURLToPath(new URL('./ouro/resposta-ao-solicitante.json', import.meta.url));
const GRAVAR = process.argv.includes('--gravar');
const FLUXO_ANTIGO = process.argv.includes('--fluxo-antigo');

// ── Gmail falso: só o transporte; o MIME é o de verdade ────────────────────────
const enviados = [];
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        enviados.push({
          raw: Buffer.from(String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
          threadId: requestBody.threadId || null,
        });
        return { data: { id: `gmail-${enviados.length}`, threadId: requestBody.threadId || 'gthread-nova' } };
      },
      get: async () => ({ data: { payload: { headers: [{ name: 'Message-ID', value: `<gmail-${enviados.length}@mail.gmail.com>` }] } } }),
    },
  },
});

initializeApp({ projectId: 'os-christus', storageBucket: 'os-christus.appspot.com' });
const db = getFirestore();
const bucket = getStorage().bucket();
const { default: tickets } = await import('../../api/tickets.js');
const { default: mail } = await import('../../api/mail.js');
const { default: catalog } = await import('../../api/catalog.js');
const { resolveTicketRegion, resolveTicketSite } = await import('../../api/_lib/territorioDaOs.js');

function chamar(handler, { method = 'POST', query = {}, token, body }) {
  const req = { method, query, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        try { resolve({ status: res.statusCode, json: JSON.parse(payload) }); }
        catch { resolve({ status: res.statusCode, json: payload }); }
      },
    };
    handler(req, res).catch(reject);
  });
}

async function login(email) {
  const r = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}

// ── A massa: duas OS fixas (ids fixos: a impressão da ação depende do caminho do anexo) ──
const COM_CONVERSA = 'OS-997101';
const COM_COPIAS = 'OS-997102';
const abertura = Timestamp.fromDate(new Date('2026-11-20T13:00:00Z'));

async function limpar(id) {
  const ref = db.collection('tickets').doc(id);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
  const conversa = db.collection('emailThreads').doc(id);
  for (const d of (await conversa.collection('messages').get()).docs) await d.ref.delete();
  await conversa.delete().catch(() => {});
  for (const col of ['emailOutbox', 'emailEvents']) {
    for (const d of (await db.collection(col).where('ticketId', '==', id).get()).docs) await d.ref.delete();
  }
  for (const d of (await db.collection('auditLogs').where('entityId', '==', id).get()).docs) await d.ref.delete();
  const [arquivos] = await bucket.getFiles({ prefix: `attachments/tickets/messages/${id}/` }).catch(() => [[]]);
  for (const f of arquivos) await f.delete().catch(() => {});
}

const base = {
  status: 'Em andamento',
  regionId: 'universidade', region: 'universidade', siteId: 'pql3', sede: 'PQL3',
  sector: 'Bloco B', location: 'Sala 12',
  macroServiceName: 'Hidráulica', serviceCatalogName: 'Vazamento',
  requester: 'Maria Solicitante', requesterEmail: 'maria@cliente.example',
  time: abertura, createdAt: abertura, stageEnteredAt: abertura,
  history: [], attachments: [],
};

async function semear() {
  await limpar(COM_CONVERSA);
  await limpar(COM_COPIAS);
  await db.collection('tickets').doc(COM_CONVERSA).set({
    ...base,
    subject: 'Infiltração no teto da sala 12',
    requesterCcEmails: [],
    trackingToken: 'trk_ouro_resposta_conversa',
    guarantee: { months: 6, startAt: Timestamp.fromDate(new Date('2026-06-01T15:00:00Z')), endAt: Timestamp.fromDate(new Date('2026-12-01T15:00:00Z')) },
  });
  // A conversa já aberta pelo e-mail do solicitante: a resposta tem de sair DENTRO dela.
  await db.collection('emailThreads').doc(COM_CONVERSA).set({
    ticketId: COM_CONVERSA,
    threadScope: 'requester',
    subject: `${COM_CONVERSA} - PQL3 - Infiltração no teto da sala 12`,
    toEmail: 'maria@cliente.example',
    rootMessageId: `<raiz-${COM_CONVERSA}@cliente.example>`,
    lastMessageId: `<raiz-${COM_CONVERSA}@cliente.example>`,
    references: [`<raiz-${COM_CONVERSA}@cliente.example>`],
    gmailThreadId: 'gthread-raiz',
    participants: ['maria@cliente.example'],
    lastDirection: 'inbound',
  });
  await db.collection('tickets').doc(COM_COPIAS).set({
    ...base,
    subject: 'Porta emperrada no bloco C',
    requesterCcEmails: ['chefe@cliente.example', 'colega@cliente.example'],
    trackingToken: 'trk_ouro_resposta_copias',
  });
}

// ── O que a tela fazia até a F2.2b-1 (src/services/ticketEmail.ts, HEAD c82b1e8) ──
// `buildVariables`, `appendAttachmentsToBody` e `normalizeEmailAttachments`, linha a
// linha; o catálogo vem da MESMA rota que a tela lê (`fetchCatalog` → GET /api/catalog).
async function corpoComoATela(ticket, sender, message, attachments, ccEmails, token) {
  const cat = (await chamar(catalog, { method: 'GET', token })).json;
  const regionLabel = resolveTicketRegion(ticket, cat.regions, cat.sites)?.name || ticket.region || 'Não definida';
  const site = resolveTicketSite(ticket, cat.sites);
  const siteLabel = site ? site.code || site.name : ticket.sede || 'Não definida';
  const garantia = ticket.guarantee?.startAt && ticket.guarantee?.endAt
    ? `${ticket.guarantee.months} mês(es) - até ${new Date(ticket.guarantee.endAt).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' })}`
    : 'Não informada';
  const links = attachments.filter(item => String(item?.path || item?.url || '').trim()).map(item => `- ${item.name || 'Arquivo'}`);
  const baseTexto = message.trim();
  const bodyText = links.length === 0 ? baseTexto : !baseTexto ? ['Anexos enviados:', ...links].join('\n') : [baseTexto, '', 'Anexos enviados:', ...links].join('\n');
  return {
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken,
    toEmail: String(ticket.requesterEmail ?? '').trim(),
    ccEmail: ccEmails.join(', '),
    overrideConversationCopies: true,
    trigger: 'EMAIL-NOVA-MENSAGEM',
    attachments: attachments.filter(item => String(item?.path || item?.url || '').trim())
      .map(item => ({ id: item.id, name: item.name, path: item.path, url: item.url, contentType: item.contentType, size: item.size })),
    variables: {
      requester: { name: ticket.requester, email: ticket.requesterEmail || '' },
      ticket: {
        id: ticket.id, subject: ticket.subject, status: ticket.status, region: regionLabel, sede: siteLabel,
        sector: ticket.sector, location: ticket.location || '', macroService: ticket.macroServiceName || '', service: ticket.serviceCatalogName || '',
      },
      // `window.location.origin` na tela; não aparece no e-mail (sem CTA nesta mensagem).
      tracking: { url: `http://localhost:3000/?tracking=${encodeURIComponent(ticket.trackingToken)}` },
      guarantee: { summary: garantia },
      message: { sender, body: bodyText },
    },
    templateData: {
      title: `${sender} enviou uma nova mensagem`,
      ticketSubject: ticket.subject,
      status: ticket.status,
      bodyText,
      useBodyOnly: true,
    },
  };
}

// O compositor (useCompositorDaOs.ts): grava, e depois manda com a OS devolvida pela ação.
async function fluxoAntigo({ id, texto, anexos }, token, nome) {
  const r = await chamar(tickets, { query: { route: 'acao' }, token, body: { id, acao: 'escrever', chave: `nota-${randomUUID()}`, dados: { modo: 'solicitante', texto, anexos } } });
  if (r.status !== 200) throw new Error(`escrever falhou: ${r.status} ${JSON.stringify(r.json)}`);
  const anexosDaTela = anexos.map(a => ({ name: a.name, path: a.path, url: '', contentType: 'application/pdf' }));
  const corpo = await corpoComoATela(r.json.ticket, nome || 'Gestão', texto, anexosDaTela, r.json.ticket.requesterCcEmails || [], token);
  const s = await chamar(mail, { query: { route: 'send' }, token, body: corpo });
  if (s.status !== 200 || s.json?.skipped) throw new Error(`envio falhou: ${s.status} ${JSON.stringify(s.json)}`);
}

// Desde a F2.2b-1: grava (o servidor enfileira) e pede a entrega pelo outboxKey devolvido.
async function fluxoNovo({ id, texto, anexos }, token) {
  const r = await chamar(tickets, { query: { route: 'acao' }, token, body: { id, acao: 'escrever', chave: `nota-${randomUUID()}`, dados: { modo: 'solicitante', texto, anexos } } });
  if (r.status !== 200) throw new Error(`escrever falhou: ${r.status} ${JSON.stringify(r.json)}`);
  const outboxKey = r.json?.email?.outboxKey;
  if (!outboxKey) throw new Error(`a ação não devolveu email.outboxKey: ${JSON.stringify(r.json?.email)}`);
  const s = await chamar(mail, { query: { route: 'send' }, token, body: { ticketId: id, outboxKey } });
  if (s.status !== 200 || s.json?.skipped) throw new Error(`entrega falhou: ${s.status} ${JSON.stringify(s.json)}`);
}

// ── Normalização: tira só o que muda a cada execução ──────────────────────────
function normalizador(id) {
  return function normalizar(valor) {
    if (valor instanceof Timestamp || valor instanceof Date) return '<instante>';
    if (Array.isArray(valor)) return valor.map(normalizar);
    if (valor && typeof valor === 'object') {
      return Object.fromEntries(Object.keys(valor).sort().map(k => [k, normalizar(valor[k])]));
    }
    if (typeof valor !== 'string') return valor;
    // Assunto codificado (=?UTF-8?B?…?=) aberto ANTES das trocas: senão o número da OS
    // fica escondido no base64.
    let s = valor.replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, b64) => `[B]${Buffer.from(b64, 'base64').toString('utf8')}`);
    s = s.split(id).join('<OS>');
    return s
      .replace(/oschristus_(mixed|alt)_[0-9a-f]+/g, 'oschristus_$1_<b>')
      .replace(/(<os-<OS>)-\d{13}-[0-9a-f]+@/g, '$1-<id>@')
      .replace(/\b1\d{12}\b/g, '<ms>')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '<iso>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>');
  };
}

function lerMime(raw) {
  const [cabeca, ...resto] = raw.split('\r\n\r\n');
  const cabecalhos = {};
  for (const linha of cabeca.split('\r\n')) {
    const i = linha.indexOf(':');
    if (i > 0) cabecalhos[linha.slice(0, i).trim()] = linha.slice(i + 1).trim();
  }
  return { cabecalhos, corpo: resto.join('\r\n\r\n') };
}

async function retrato(id, emails) {
  const conversaRef = db.collection('emailThreads').doc(id);
  const conversa = (await conversaRef.get()).data() || null;
  const mensagens = (await conversaRef.collection('messages').get()).docs.map(d => d.data())
    .filter(m => m.direction === 'outbound');
  const eventos = (await db.collection('emailEvents').where('ticketId', '==', id).get()).docs.map(d => d.data());
  const historico = (await db.collection('tickets').doc(id).collection('historyEntries').get()).docs.map(d => d.data());
  return normalizador(id)({
    emails: emails.map(e => ({ threadId: e.threadId, ...lerMime(e.raw) })),
    os: (await db.collection('tickets').doc(id).get()).data(),
    historico,
    conversa,
    mensagensDaConversa: mensagens,
    eventos,
  });
}

// ── Execução ──────────────────────────────────────────────────────────────────
await semear();
const gestor = await login('gestor.e2e@test.local');
const nomeDoGestor = (await db.collection('users').doc('user-gestor-e2e').get()).data()?.name;
const laudo = `attachments/tickets/messages/${COM_CONVERSA}/public/laudo-tecnico.pdf`;
await bucket.file(laudo).save(Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'), { contentType: 'application/pdf' });

const casos = [
  ['comConversaEAnexo', { id: COM_CONVERSA, texto: 'Visita técnica marcada para quinta, às 9h.\nSegue o laudo.', anexos: [{ path: laudo, name: 'laudo-tecnico.pdf' }] }],
  ['comCopiasSemGarantia', { id: COM_COPIAS, texto: 'Recebemos o pedido. A equipe passa aí amanhã.', anexos: [] }],
];
const obtido = {};
for (const [nome, caso] of casos) {
  const antes = enviados.length;
  if (FLUXO_ANTIGO) await fluxoAntigo(caso, gestor, nomeDoGestor);
  else await fluxoNovo(caso, gestor);
  obtido[nome] = await retrato(caso.id, enviados.slice(antes));
}
await limpar(COM_CONVERSA);
await limpar(COM_COPIAS);

if (GRAVAR) {
  writeFileSync(GRAVADO, `${JSON.stringify(obtido, null, 2)}\n`);
  console.log(`GRAVADO em ${GRAVADO} (${FLUXO_ANTIGO ? 'fluxo antigo' : 'fluxo novo'}): ${Object.values(obtido).map(c => c.emails.length).join(' + ')} e-mails.`);
  process.exit(0);
}

const esperado = JSON.parse(readFileSync(GRAVADO, 'utf8'));
const diferencas = [];
(function comparar(a, b, caminho) {
  if (diferencas.length >= 15) return;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) comparar(a[k], b[k], `${caminho}.${k}`);
    return;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    diferencas.push(`${caminho}\n    gravado: ${JSON.stringify(b)?.slice(0, 300)}\n    agora:   ${JSON.stringify(a)?.slice(0, 300)}`);
  }
})(obtido, esperado, '$');

let falhou = false;
for (const [nome] of casos) {
  const n = obtido[nome].emails.length;
  if (n !== 1) { console.log(`FALHOU  ${nome}: ${n} e-mails (esperado 1)`); falhou = true; }
}
if (diferencas.length) {
  console.log(`FALHOU  a resposta ao solicitante não produz mais o gravado:\n  ${diferencas.join('\n  ')}`);
  falhou = true;
}
if (falhou) process.exit(1);
console.log(`PASS  a resposta ao solicitante produz exatamente o gravado (${casos.length} casos: e-mail, OS, histórico, conversa, eventos)`);
