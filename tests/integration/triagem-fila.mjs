/**
 * A TRIAGEM (F3.6) — a fila de e-mails soltos vista pelo servidor.
 *
 * Lista, contador do menu, OS candidatas e anexo passam pela MESMA regra de visibilidade
 * (`pendentesVisiveis`, em `api/mail.js`). O que este arquivo prova, com os casos de
 * ataque do `seguranca` (14/12/2026) numerados como lá:
 *
 *  - D2: a pendente antiga com 60 resolvidas por cima continua na lista (#7), e o teto
 *    de 300 avisa que cortou (#6).
 *  - o contador é o tamanho da lista de cada pessoa (#4, #5, #22), e acompanha a lista
 *    quando um item é resolvido;
 *  - o anexo sai pelo id dentro do item, nunca por caminho vindo de fora (#8–#15);
 *  - as candidatas são filtradas pelo escopo ANTES do corte em 5 (#16–#22, #25, #26);
 *  - mensagem de OS apagada herda o território da lápide; a antiga, sem território, só o
 *    Admin vê (#27) — pelo caminho de verdade: exclusão da OS → resposta no Gmail → fila.
 *
 * Atores: A Admin; GX Gestor da PQL3 (semeado); GY Gestor da Região Sul; GS Gestor com
 * sede que não existe no catálogo; U Usuario.
 *
 * Pré-requisitos: emuladores auth 9099 + firestore 8080 + storage 9199 e `npm run dev:seed`.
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
process.env.GMAIL_SYNC_SECRET = 'segredo-de-teste-triagem';
process.env.APP_BASE_URL = 'http://localhost:3000';

import { Writable } from 'node:stream';
import { google } from 'googleapis';
import { getStorage } from 'firebase-admin/storage';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// ── Gmail falso: só a resposta da conversa da OS apagada (#27) ────────────────
const caixaDeEntrada = [];
google.gmail = () => ({
  users: {
    threads: { get: async ({ id }) => ({ data: { id, messages: [{ id: `m-${id}`, labelIds: ['INBOX'] }] } }) },
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async () => ({ data: { id: 'ignorado', threadId: 'ignorado' } }),
      list: async () => ({ data: { messages: caixaDeEntrada.map(m => ({ id: m.id })) } }),
      get: async ({ id }) => {
        const m = caixaDeEntrada.find(x => x.id === id);
        if (!m) throw new Error(`mensagem ${id} inexistente`);
        return { data: m };
      },
      attachments: { get: async () => ({ data: { data: '' } }) },
    },
  },
});

// `getAdminDb` inicializa o app COM o bucket do emulador; o teste usa a mesma instância.
const { getAdminDb } = await import('../../api/_lib/firebaseAdmin.js');
const db = getAdminDb();
const bucket = getStorage().bucket();
const { default: mailHandler } = await import('../../api/mail.js');
const { default: attachmentsHandler } = await import('../../api/attachments.js');
const { deleteTicketCascade } = await import('../../api/tickets.js');

/** Chama o handler no processo, com um `res` que é um stream de verdade (o anexo sai em pipeline). */
function chamar(query, { method = 'GET', token = null, body = {}, alvo = mailHandler, semRota = false } = {}) {
  const req = {
    method,
    query: semRota ? { ...query } : { route: 'dropped-inbound', ...query },
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body,
  };
  return new Promise((resolve, reject) => {
    const pedacos = [];
    const headers = {};
    const res = new Writable({
      write(chunk, _enc, cb) {
        pedacos.push(Buffer.from(chunk));
        cb();
      },
    });
    res.statusCode = 200;
    res.setHeader = (k, v) => { headers[String(k).toLowerCase()] = v; };
    res.getHeader = k => headers[String(k).toLowerCase()];
    res.on('finish', () => {
      const buf = Buffer.concat(pedacos);
      let json = null;
      try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; }
      resolve({ status: res.statusCode, headers, buf, json });
    });
    res.on('error', reject);
    Promise.resolve(alvo(req, res)).catch(reject);
  });
}

async function authCall(path, body) {
  const r = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:${path}?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, returnSecureToken: true }),
  });
  return r.json();
}
async function conta(email) {
  let j = await authCall('signInWithPassword', { email, password: 'Test@123456' });
  if (!j.idToken) j = await authCall('signUp', { email, password: 'Test@123456' });
  if (!j.idToken) throw new Error(`sem idToken para ${email}: ${JSON.stringify(j)}`);
  return { token: j.idToken, uid: j.localId };
}

// ── Identificadores do teste ──────────────────────────────────────────────────
const P1 = 'trg-p1';        // pendente, sem OS citada, anexos (pdf, jpg, html + adulterados)
const PC = 'trg-pc';        // pendente, cita a OS de X
const PZ = 'trg-pz';        // pendente, cita OS inexistente
const R1 = 'trg-r1';        // resolvido, com anexo
const PR = 'trg-pr';        // pendente, mesmo remetente da OS de X
const PS = 'trg-ps';        // pendente, assunto parecido com a OS de X
const PDESC = 'trg-desc';   // pendente, vai ser descartada (contador acompanha)
const D1_ANTIGO = 'trg-d1-antigo'; // os-apagada sem território (lápide antiga)
const D2_VELHA = 'trg-d2-velha';   // pendente antiga com 65 resolvidas por cima
const OS_X = 'OS-TRG-7701';
const OS_APAGADA = 'OS-TRG-7790';
const THREAD_X = 'gthread-trg-1';
const THREAD_APAGADA = 'gthread-trg-apagada';
const THREAD_IRMAS = 'gthread-trg-irmas';
const MSG_APAGADA = '<trg-apagada-1@cliente.local>';
const QUARZITO_X = ['OS-TRG-7711', 'OS-TRG-7712', 'OS-TRG-7713', 'OS-TRG-7714'];
const QUARZITO_Y = ['OS-TRG-7721', 'OS-TRG-7722', 'OS-TRG-7723'];
const TODAS_AS_OS = [OS_X, OS_APAGADA, ...QUARZITO_X, ...QUARZITO_Y];
const USUARIOS = {
  GY: { email: 'gestor.sul.triagem@test.local', doc: 'triagem-gy', regionIds: ['regiao-sul'], siteIds: [] },
  GS: { email: 'gestor.semsede.triagem@test.local', doc: 'triagem-gs', regionIds: [], siteIds: ['sede-que-nao-existe'] },
};

const PDF = Buffer.from('%PDF-1.4\n% laudo da triagem\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const HTML = Buffer.from('<html><script>alert(1)</script></html>');
const SEGREDO = Buffer.from('%PDF-1.4\n% ARQUIVO DE OUTRA OS — nunca pode sair pela fila\n%%EOF\n');
const CAMINHO_SEGREDO = `attachments/tickets/inbound/${OS_X}/segredo.pdf`;

async function apagarPrefixo(prefix) {
  const [files] = await bucket.getFiles({ prefix }).catch(() => [[]]);
  await Promise.all(files.map(f => f.delete().catch(() => {})));
}

async function limpar() {
  const minhas = (await db.collection('inboundDropped').listDocuments()).filter(ref => ref.id.startsWith('trg-'));
  for (const d of (await db.collection('inboundDropped').where('messageId', '==', MSG_APAGADA).get()).docs) minhas.push(d.ref);
  for (let i = 0; i < minhas.length; i += 400) {
    const lote = db.batch();
    for (const ref of minhas.slice(i, i + 400)) lote.delete(ref);
    await lote.commit();
  }
  for (const d of (await db.collection('inboundMessageLocks').where('messageId', '==', MSG_APAGADA).get()).docs) await d.ref.delete();
  for (const id of TODAS_AS_OS) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
  }
  for (const d of (await db.collection('emailThreads').where('gmailThreadId', 'in', [THREAD_X, THREAD_APAGADA, THREAD_IRMAS]).get()).docs) await d.ref.delete();
  for (const d of (await db.collection('emailEvents').where('ticketId', '==', OS_X).get()).docs) await d.ref.delete();
  await db.collection('deletedTickets').doc(OS_APAGADA).delete().catch(() => {});
  for (const u of Object.values(USUARIOS)) await db.collection('users').doc(u.doc).delete().catch(() => {});
  await db.collection('config').doc('gmailSync').delete().catch(() => {});
  await apagarPrefixo('attachments/dropped/trg-');
  await apagarPrefixo(`attachments/tickets/inbound/${OS_X}/`);
}

async function guardar(path, conteudo, tipo) {
  await bucket.file(path).save(conteudo, { resumable: false, contentType: tipo, metadata: { contentType: tipo } });
}

function item(id, extra = {}) {
  const agora = new Date();
  return {
    fromEmail: 'ninguem.trg@cliente.local',
    ccEmail: null,
    subject: 'Assunto qualquer da triagem',
    text: 'Corpo da mensagem.',
    messageId: `<${id}@cliente.local>`,
    threadId: null,
    reason: 'sem-sede-e-sem-vinculo',
    deletedTicketId: null,
    citedTicketId: null,
    status: 'pendente',
    attachmentCount: 0,
    attachments: [],
    receivedAt: agora,
    createdAt: agora,
    ...extra,
  };
}

function os(id, { sede, siteId, regionId, region, subject, requesterEmail = 'solicitante.trg@cliente.local', updatedAt = new Date(), status = 'Em andamento' }) {
  return db.collection('tickets').doc(id).set({
    id, subject, sede, siteId, regionId, region, requesterEmail, requesterCcEmails: [], status,
    createdAt: updatedAt, updatedAt, time: updatedAt, history: [], priority: 'Trivial',
  });
}
const PQL3 = { sede: 'PQL3', siteId: 'pql3', regionId: 'universidade', region: 'Universidade' };
const SUL3 = { sede: 'SUL3', siteId: 'sul3', regionId: 'regiao-sul', region: 'Região Sul' };

// ═════════════════════════════════════════════════════════════════════════════
await limpar();

const A = await conta('admin@test.local');
const GX = await conta('gestor.e2e@test.local');
const U = await conta('usuario.pe@test.local');
const GY = await conta(USUARIOS.GY.email);
const GS = await conta(USUARIOS.GS.email);
for (const [chave, quem] of [['GY', GY], ['GS', GS]]) {
  const u = USUARIOS[chave];
  await db.collection('users').doc(u.doc).set({
    id: u.doc, name: `Gestor ${chave} Triagem`, email: u.email, authUid: quem.uid,
    role: 'Gestor', status: 'Ativo', active: true, regionIds: u.regionIds, siteIds: u.siteIds,
  });
}

// OS de X (PQL3), com conversa e remetente próprios; e as do "quarzito" (#20).
const agora = Date.now();
await os(OS_X, { ...PQL3, subject: 'Infiltração na laje do bloco administrativo', requesterEmail: 'remetente.trg@cliente.local' });
await db.collection('emailThreads').doc('trg-thread-x1').set({ ticketId: OS_X, gmailThreadId: THREAD_X });
for (const [i, id] of QUARZITO_X.entries()) await os(id, { ...PQL3, subject: `Revestimento quarzito da escada ${i}`, updatedAt: new Date(agora - i * 1000) });
for (const [i, id] of QUARZITO_Y.entries()) await os(id, { ...SUL3, subject: `Revestimento quarzito do muro ${i}`, updatedAt: new Date(agora - 86400000 - i * 1000) });

// Anexos guardados como o inbound guarda: `attachments/dropped/<dropId>/...`.
const anexo = (dropId, id, nome, tipo, tamanho) => ({
  id, name: nome, path: `attachments/dropped/${dropId}/1-1-${nome}`, url: '', contentType: tipo, size: tamanho, category: 'attachment',
});
const P1_PDF = anexo(P1, 'trg-anx-pdf', 'laudo.pdf', 'application/pdf', PDF.length);
const P1_JPG = { ...anexo(P1, 'trg-anx-jpg', 'foto.jpg', 'image/jpeg', JPG.length), inline: true };
const P1_HTML = anexo(P1, 'trg-anx-html', 'pagina.html', 'text/html', HTML.length);
// Nome legítimo com ".." no meio: tem que aparecer e abrir (seguranca/auditor, 14/12).
const P1_PONTOS = { ...anexo(P1, 'trg-anx-pontos', 'nota..pdf', 'application/pdf', PDF.length), path: `attachments/dropped/${P1}/123-1-nota..pdf` };
const P1_SUMIDO = anexo(P1, 'trg-anx-sumido', 'sumido.pdf', 'application/pdf', 10);
const P1_FORA = { ...anexo(P1, 'trg-adulterado-1', 'x.pdf', 'application/pdf', 1), path: CAMINHO_SEGREDO };
const P1_SOBE = { ...anexo(P1, 'trg-adulterado-2', 'x.pdf', 'application/pdf', 1), path: `attachments/dropped/${P1}/../../tickets/inbound/${OS_X}/segredo.pdf` };
const PC_PDF = anexo(PC, 'trg-anx-pc', 'orcamento.pdf', 'application/pdf', PDF.length);
const R1_PDF = anexo(R1, 'trg-anx-r1', 'antigo.pdf', 'application/pdf', PDF.length);
for (const a of [P1_PDF, PC_PDF, R1_PDF, P1_PONTOS]) await guardar(a.path, PDF, 'application/pdf');
await guardar(P1_JPG.path, JPG, 'image/jpeg');
await guardar(P1_HTML.path, HTML, 'text/html');
await guardar(CAMINHO_SEGREDO, SEGREDO, 'application/pdf');

await db.collection('inboundDropped').doc(P1).set(item(P1, {
  threadId: THREAD_X,
  attachmentCount: 6,
  attachments: [P1_PDF, P1_JPG, P1_HTML, P1_SUMIDO, P1_FORA, P1_SOBE, P1_PONTOS],
}));
await db.collection('inboundDropped').doc(PC).set(item(PC, { reason: 'remetente-desconhecido', citedTicketId: OS_X, attachmentCount: 1, attachments: [PC_PDF] }));
await db.collection('inboundDropped').doc(PZ).set(item(PZ, { reason: 'remetente-desconhecido', citedTicketId: 'OS-TRG-9999' }));
await db.collection('inboundDropped').doc(R1).set(item(R1, { status: 'resolvido', resolution: 'descartada', attachmentCount: 1, attachments: [R1_PDF] }));
await db.collection('inboundDropped').doc(PR).set(item(PR, { fromEmail: 'remetente.trg@cliente.local', subject: 'Sem relação nenhuma' }));
await db.collection('inboundDropped').doc(PS).set(item(PS, { subject: 'Re: Infiltração na laje' }));
await db.collection('inboundDropped').doc(PDESC).set(item(PDESC));
await db.collection('inboundDropped').doc(D1_ANTIGO).set(item(D1_ANTIGO, { reason: 'os-apagada', deletedTicketId: 'OS-TRG-0001' }));

// ── #27 pelo caminho de verdade: OS da Região Sul apagada → resposta → fila ─────
await os(OS_APAGADA, { ...SUL3, subject: 'Ar-condicionado parado' });
await db.collection('emailThreads').doc(OS_APAGADA).set({ ticketId: OS_APAGADA, gmailThreadId: THREAD_APAGADA });
await deleteTicketCascade(db, OS_APAGADA);
const lapide = (await db.collection('deletedTickets').doc(OS_APAGADA).get()).data() || {};
check('#27a a lápide nova grava o território da OS apagada',
  lapide.regionId === 'regiao-sul' && lapide.siteId === 'sul3' && lapide.sede === 'SUL3',
  JSON.stringify({ regionId: lapide.regionId, siteId: lapide.siteId, sede: lapide.sede }));

const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
caixaDeEntrada.push({
  id: 'g-trg-apagada-1', threadId: THREAD_APAGADA, historyId: '1', labelIds: ['INBOX'], internalDate: String(agora),
  payload: {
    headers: [
      { name: 'From', value: 'Fulano <fulano.apagada.trg@cliente.local>' },
      { name: 'To', value: 'os@christus.com.br' },
      { name: 'Subject', value: 'Re: Ar-condicionado parado' },
      { name: 'Message-Id', value: MSG_APAGADA },
    ],
    mimeType: 'text/plain',
    body: { data: b64url('Voltou a parar hoje.') },
  },
});
await db.collection('config').doc('gmailSync').delete().catch(() => {});
const sync = await chamar({ route: 'gmail-sync' }, { method: 'POST', token: 'segredo-de-teste-triagem', semRota: true });
const daApagada = (await db.collection('inboundDropped').where('messageId', '==', MSG_APAGADA).get()).docs[0];
const D1_NOVO = daApagada?.id;
const dadosD1 = daApagada?.data() || {};
check('#27b a resposta da OS apagada cai na fila COM o território da lápide',
  dadosD1.reason === 'os-apagada' && dadosD1.deletedTicketId === OS_APAGADA && dadosD1.regionId === 'regiao-sul' && dadosD1.siteId === 'sul3',
  `sync HTTP ${sync.status}; item ${D1_NOVO || 'nenhum'} ${JSON.stringify({ reason: dadosD1.reason, regionId: dadosD1.regionId, siteId: dadosD1.siteId })}`);

// ═════════════════════════════════════════════════════════════════════════════
// #7 D2 — a pendente antiga com 65 resolvidas mais novas por cima
// ═════════════════════════════════════════════════════════════════════════════
{
  const lote = db.batch();
  lote.set(db.collection('inboundDropped').doc(D2_VELHA), item(D2_VELHA, { createdAt: new Date(agora - 20 * 86400000), receivedAt: new Date(agora - 20 * 86400000) }));
  for (let i = 0; i < 65; i += 1) {
    const id = `trg-d2-res-${i}`;
    lote.set(db.collection('inboundDropped').doc(id), item(id, { status: 'resolvido', createdAt: new Date(agora + 60000 + i), receivedAt: new Date(agora + 60000 + i) }));
  }
  await lote.commit();
}

const lista = async quem => chamar({}, { token: quem.token });
const contar = async quem => chamar({ contar: '1' }, { token: quem.token });
const ids = r => (r.json?.items || []).map(i => i.id);

const listaA = await lista(A);
check('#7 D2: a pendente antiga com 65 resolvidas por cima aparece na lista', ids(listaA).includes(D2_VELHA), `HTTP ${listaA.status}, ${ids(listaA).length} itens`);
const contaA = await contar(A);
check('#7 D2: …e entra no contador (contador = lista)', contaA.status === 200 && contaA.json?.pendentes === ids(listaA).length && ids(listaA).includes(D2_VELHA),
  `pendentes=${contaA.json?.pendentes} lista=${ids(listaA).length}`);

// ═════════════════════════════════════════════════════════════════════════════
// #1 #2 — quem não pode, não entra
// ═════════════════════════════════════════════════════════════════════════════
const TOKEN_FORJADO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJmYWxzbyJ9.nao-assinado';
const rotasNovas = [
  ['contar', { contar: '1' }],
  ['candidatas', { candidatas: P1 }],
  ['anexo', { anexo: P1_PDF.id, item: P1 }],
];
const sem401 = [];
const sem403 = [];
for (const [nome, q] of rotasNovas) {
  for (const token of [null, TOKEN_FORJADO]) {
    const r = await chamar(q, { token });
    if (r.status !== 401) sem401.push(`${nome} ${token ? 'forjado' : 'anônimo'} → ${r.status}`);
  }
  const r = await chamar(q, { token: U.token });
  if (r.status !== 403) sem403.push(`${nome} → ${r.status}`);
}
check('#1 anônimo e token forjado → 401 em contar, candidatas e anexo', sem401.length === 0, sem401.join(' | '));
check('#2 Usuario → 403 em contar, candidatas e anexo', sem403.length === 0, sem403.join(' | '));

// ═════════════════════════════════════════════════════════════════════════════
// #3 #4 #5 #22 #27 — lista e contador por pessoa
// ═════════════════════════════════════════════════════════════════════════════
const listaGX = await lista(GX);
const listaGY = await lista(GY);
const listaGS = await lista(GS);
const [contaGX, contaGY, contaGS] = [await contar(GX), await contar(GY), await contar(GS)];

check('#3 GY: lista sem PC (OS de X) e sem PZ (OS inexistente)', listaGY.status === 200 && !ids(listaGY).includes(PC) && !ids(listaGY).includes(PZ) && ids(listaGY).includes(P1),
  `itens do teste: ${ids(listaGY).filter(i => i.startsWith('trg-') && !i.startsWith('trg-d2')).join(',')}`);
check('#4 GY: contador = tamanho da lista dele', contaGY.json?.pendentes === ids(listaGY).length && contaGY.json?.truncado === false,
  `pendentes=${contaGY.json?.pendentes} lista=${ids(listaGY).length}`);
check('#5 GX: contador = lista; vê PC (OS dele) e não PZ', contaGX.json?.pendentes === ids(listaGX).length && ids(listaGX).includes(PC) && !ids(listaGX).includes(PZ),
  `pendentes=${contaGX.json?.pendentes} lista=${ids(listaGX).length}`);
check('#5 A: contador = lista; vê PC e PZ', contaA.json?.pendentes === ids(listaA).length && ids(listaA).includes(PC) && ids(listaA).includes(PZ));
check('#22 GS (sede inexistente): vê P1, não vê PC/PZ/apagadas; contador = lista',
  ids(listaGS).includes(P1) && !ids(listaGS).includes(PC) && !ids(listaGS).includes(PZ) && !ids(listaGS).includes(D1_ANTIGO) && !ids(listaGS).includes(D1_NOVO)
  && contaGS.json?.pendentes === ids(listaGS).length,
  `pendentes=${contaGS.json?.pendentes} lista=${ids(listaGS).length}`);
check('#27c os-apagada ANTIGA (sem território): só o Admin vê',
  ids(listaA).includes(D1_ANTIGO) && !ids(listaGX).includes(D1_ANTIGO) && !ids(listaGY).includes(D1_ANTIGO));
check('#27d os-apagada NOVA (Região Sul): GY e Admin veem, GX não',
  Boolean(D1_NOVO) && ids(listaA).includes(D1_NOVO) && ids(listaGY).includes(D1_NOVO) && !ids(listaGX).includes(D1_NOVO));
check('Cache-Control private, no-store na lista e no contador',
  /private/.test(listaGX.headers['cache-control'] || '') && /no-store/.test(listaGX.headers['cache-control'] || '') && /no-store/.test(contaGX.headers['cache-control'] || ''),
  `${listaGX.headers['cache-control']} / ${contaGX.headers['cache-control']}`);

// #15 — os campos novos e os anexos só como metadados
const p1NaLista = (listaGX.json?.items || []).find(i => i.id === P1);
const permitidas = new Set(['id', 'name', 'contentType', 'size', 'inline']);
const anexosP1 = p1NaLista?.attachments || [];
check('#15 GET: attachments só {id,name,contentType,size,inline?} — sem path, sem url',
  anexosP1.length > 0 && anexosP1.every(a => Object.keys(a).every(k => permitidas.has(k))) && !JSON.stringify(listaGX.json).includes('attachments/'),
  JSON.stringify(anexosP1));
check('#15 GET: caminho adulterado e tipo fora da lista permitida (HTML) nem aparecem; "nota..pdf" aparece',
  anexosP1.map(a => a.id).sort().join(',') === [P1_PDF.id, P1_JPG.id, P1_SUMIDO.id, P1_PONTOS.id].sort().join(','),
  anexosP1.map(a => a.id).join(','));
check('GET: threadId e deletedTicketId por item',
  p1NaLista?.threadId === THREAD_X && p1NaLista?.deletedTicketId === null
  && (listaGY.json?.items || []).find(i => i.id === D1_NOVO)?.deletedTicketId === OS_APAGADA);
check('GET: o JPG embutido vem com inline:true', anexosP1.find(a => a.id === P1_JPG.id)?.inline === true);

// ═════════════════════════════════════════════════════════════════════════════
// #8–#14 — o anexo
// ═════════════════════════════════════════════════════════════════════════════
const abrir = (quem, dropId, anexoId, extra = {}) => chamar({ anexo: anexoId, item: dropId, ...extra }, { token: quem.token });
const inexistente = await abrir(GX, 'trg-nao-existe', 'trg-nao-existe');
const MSG_404 = inexistente.json?.error;
check('anexo de item inexistente → 404', inexistente.status === 404 && Boolean(MSG_404), `HTTP ${inexistente.status} ${MSG_404}`);
const igualAoInexistente = r => r.status === 404 && r.json?.error === MSG_404 && r.buf.length < 200;

const c8 = await abrir(GY, PC, P1_PDF.id);
check('#8 GY anexo de P1 pedido pelo item PC → 404 igual ao inexistente', igualAoInexistente(c8), `HTTP ${c8.status} ${c8.json?.error}`);
const c9 = await abrir(GY, PC, PC_PDF.id);
check('#9 GY anexo VÁLIDO de PC (OS de X) → 404 igual ao inexistente', igualAoInexistente(c9), `HTTP ${c9.status} ${c9.json?.error}`);
const c10 = await abrir(GX, R1, R1_PDF.id);
check('#10 GX anexo de item resolvido → 404 igual', igualAoInexistente(c10), `HTTP ${c10.status} ${c10.json?.error}`);
const c11 = await abrir(GX, P1, P1_PDF.id, { path: CAMINHO_SEGREDO });
check('#11 path= forjado é ignorado: sai o anexo do id, não o arquivo do caminho',
  c11.status === 200 && c11.buf.equals(PDF) && !c11.buf.equals(SEGREDO), `HTTP ${c11.status} ${c11.buf.length}B`);
const c12a = await abrir(GX, P1, P1_FORA.id);
const c12b = await abrir(GX, P1, P1_SOBE.id);
check('#12 caminho adulterado no banco (outra pasta, ..) → 404 e nada servido',
  igualAoInexistente(c12a) && igualAoInexistente(c12b) && !c12a.buf.equals(SEGREDO) && !c12b.buf.equals(SEGREDO),
  `HTTP ${c12a.status}/${c12b.status}`);
const c13 = await chamar({ ticketId: P1, path: P1_PDF.path }, { token: GX.token, alvo: attachmentsHandler, semRota: true });
check('#13 /api/attachments com ticketId=<dropId> e path dropped/ → 400 (proxy de OS não afrouxou)', c13.status === 400, `HTTP ${c13.status} ${c13.json?.error}`);
const c14 = await abrir(GX, P1, P1_PDF.id);
check('#14 GX abre o PDF de P1: 200, Content-Type gravado, nosniff, no-store, bytes certos',
  c14.status === 200 && c14.headers['content-type'] === 'application/pdf' && c14.headers['x-content-type-options'] === 'nosniff'
  && /no-store/.test(c14.headers['cache-control'] || '') && c14.buf.equals(PDF) && /^inline/.test(c14.headers['content-disposition'] || ''),
  `HTTP ${c14.status} ${c14.headers['content-type']} ${c14.headers['content-disposition']}`);
const c14b = await abrir(GX, P1, P1_JPG.id);
check('#14 o JPG abre inline com image/jpeg', c14b.status === 200 && c14b.headers['content-type'] === 'image/jpeg' && c14b.buf.equals(JPG) && /^inline/.test(c14b.headers['content-disposition'] || ''));
const c14c = await abrir(GX, P1, P1_HTML.id);
check('#14 HTML gravado no item (fora da lista permitida) → 404 igual, nada servido',
  igualAoInexistente(c14c) && !c14c.buf.equals(HTML), `HTTP ${c14c.status} ${c14c.headers['content-disposition'] || ''}`);
const c14e = await abrir(GX, P1, P1_PONTOS.id);
check('anexo com ".." no NOME ("nota..pdf") abre 200', c14e.status === 200 && c14e.buf.equals(PDF), `HTTP ${c14e.status} ${c14e.json?.error || ''}`);
const c14d = await abrir(GX, P1, P1_SUMIDO.id);
check('anexo referenciado e ausente do bucket → 404 igual', igualAoInexistente(c14d), `HTTP ${c14d.status} ${c14d.json?.error}`);
const cPC = await abrir(GX, PC, PC_PDF.id);
const cAdm = await abrir(A, PC, PC_PDF.id);
check('GX abre o anexo de PC (OS dele) e o Admin também', cPC.status === 200 && cPC.buf.equals(PDF) && cAdm.status === 200);
const cD1 = D1_NOVO ? await chamar({ anexo: 'qualquer', item: D1_NOVO }, { token: GX.token }) : { status: 0 };
check('anexo de item os-apagada fora do território → 404 igual', igualAoInexistente(cD1), `HTTP ${cD1.status}`);

// ═════════════════════════════════════════════════════════════════════════════
// #16–#26 — as OS candidatas
// ═════════════════════════════════════════════════════════════════════════════
const candidatas = (quem, dropId, q) => chamar(q === undefined ? { candidatas: dropId } : { candidatas: dropId, q }, { token: quem.token });
const cIds = r => (r.json?.candidatas || []).map(c => c.id);

const cInex = await candidatas(GY, 'trg-nao-existe');
const MSG_404_C = cInex.json?.error;
check('candidatas de item inexistente → 404', cInex.status === 404, `HTTP ${cInex.status}`);
const c16 = await candidatas(GY, PC);
check('#16 GY candidatas=PC → 404 igual ao inexistente', c16.status === 404 && c16.json?.error === MSG_404_C && !c16.json?.candidatas);
const c17 = await candidatas(GY, P1);
check('#17 GY candidatas=P1 (conversa casa a OS de X) → sem a OS de X: []', c17.status === 200 && Array.isArray(c17.json?.candidatas) && c17.json.candidatas.length === 0,
  JSON.stringify(c17.json));
const c18 = await candidatas(GY, P1, '7701');
check('#18 GY q=<número da OS de X> → 200 []', c18.status === 200 && cIds(c18).length === 0, JSON.stringify(c18.json));
const c19 = await candidatas(GY, P1, 'administrativo');
check('#19 GY q=<palavra só na OS de X> → 200 []', c19.status === 200 && cIds(c19).length === 0, JSON.stringify(c19.json));
const c20 = await candidatas(GY, P1, 'quarzito');
check('#20 7 OS casam, 4 fora do escopo (e mais novas) → GY recebe as 3 dele',
  cIds(c20).sort().join(',') === [...QUARZITO_Y].sort().join(','), cIds(c20).join(','));
const c20a = await candidatas(A, P1, 'quarzito');
check('#20 Admin recebe 5 (o corte vale) — as 4 mais novas primeiro', cIds(c20a).length === 5 && QUARZITO_X.every(id => cIds(c20a).slice(0, 4).includes(id)), cIds(c20a).join(','));
const c21 = await candidatas(GX, P1);
const camposOk = (c21.json?.candidatas || []).every(c => Object.keys(c).sort().join(',') === 'etapa,id,sede,subject');
check('#21 candidata = exatamente {id, subject, sede, etapa}', c21.json?.candidatas?.length > 0 && camposOk, JSON.stringify(c21.json?.candidatas?.[0]));
check('candidatas: etapa vem traduzida (Em andamento → Em execução)', c21.json?.candidatas?.find(c => c.id === OS_X)?.etapa === 'Em execução');
check('PASSA: GX recebe a própria OS pela CONVERSA', cIds(c21)[0] === OS_X, cIds(c21).join(','));
const cRem = await candidatas(GX, PR);
check('PASSA: GX recebe a própria OS pelo REMETENTE', cIds(cRem)[0] === OS_X, cIds(cRem).join(','));
const cCit = await candidatas(GX, PC);
check('PASSA: GX recebe a própria OS pela OS CITADA', cIds(cCit)[0] === OS_X, cIds(cCit).join(','));
const cNum = await candidatas(GX, PR, '7701');
check('PASSA: GX acha a própria OS pelo NÚMERO', cIds(cNum)[0] === OS_X, cIds(cNum).join(','));
const cAss = await candidatas(GX, PS);
check('PASSA: GX recebe a própria OS pelo ASSUNTO parecido', cIds(cAss).includes(OS_X), cIds(cAss).join(','));
const c22 = await candidatas(GS, P1);
check('#22 GS candidatas=P1 → []', c22.status === 200 && cIds(c22).length === 0, JSON.stringify(c22.json));
check('Cache-Control private, no-store nas candidatas', /private/.test(c21.headers['cache-control'] || '') && /no-store/.test(c21.headers['cache-control'] || ''));

// #23 ids malformados → 400 genérico
const malformados = [
  { candidatas: 'a/b' }, { candidatas: 'a/sub/b' }, { candidatas: '../x' }, { candidatas: '/' },
  { candidatas: 'x'.repeat(2048) }, { candidatas: ['x', 'y'] }, { 'candidatas[]': 'x' }, { candidatas: '' },
  { anexo: '../x', item: P1 }, { anexo: P1_PDF.id, item: 'a/b' }, { anexo: P1_PDF.id }, { item: P1 },
];
const nao400 = [];
for (const q of malformados) {
  const r = await chamar(q, { token: GX.token });
  const corpo = r.buf.toString('utf8');
  if (r.status !== 400 || /\bat\s|stack|Error:/.test(corpo)) nao400.push(`${JSON.stringify(q).slice(0, 60)} → ${r.status} ${corpo.slice(0, 80)}`);
}
check(`#23 ${malformados.length} ids malformados → 400 genérico, sem stack`, nao400.length === 0, nao400.join(' | '));

// #24 q hostil
const q24 = [];
const qArray = await candidatas(GX, P1, ['a', 'b']);
if (qArray.status !== 400) q24.push(`array → ${qArray.status}`);
for (const q of ['x'.repeat(10240), '.*', '(a+)+$', 'a'.repeat(5000) + '!']) {
  const t0 = Date.now();
  const r = await candidatas(GX, P1, q);
  const ms = Date.now() - t0;
  if (r.status !== 200 || ms > 5000) q24.push(`${q.slice(0, 12)}… → ${r.status} em ${ms}ms`);
  if (q === '.*' && cIds(r).length !== 0) q24.push(`.* casou ${cIds(r).length} (virou regex?)`);
}
check('#24 q em array → 400; q enorme/regex → 200 em tempo normal, sem virar regex', q24.length === 0, q24.join(' | '));

const c25 = await candidatas(GX, R1);
check('#25 candidatas de item resolvido → 404 sem candidatas', c25.status === 404 && !c25.json?.candidatas);
const c26 = await candidatas(GY, PZ);
const c26a = await candidatas(A, PZ);
check('#26 GY candidatas=PZ → 404; o Admin, que vê PZ, recebe 200', c26.status === 404 && c26.json?.error === MSG_404_C && c26a.status === 200);

// #28 precedência
const p1 = await chamar({ contar: '1', candidatas: P1 }, { token: GX.token });
const p2 = await chamar({ contar: '0' }, { token: GX.token });
const p3 = await chamar({ contar: 'abc' }, { token: GX.token });
check('#28 contar=1 vence candidatas; contar=0/abc devolvem a lista',
  typeof p1.json?.pendentes === 'number' && !p1.json?.candidatas && Array.isArray(p2.json?.items) && Array.isArray(p3.json?.items),
  `${JSON.stringify(Object.keys(p1.json || {}))} ${p2.status} ${p3.status}`);

// ═════════════════════════════════════════════════════════════════════════════
// #29 POST — os códigos de hoje, e o território da OS apagada
// ═════════════════════════════════════════════════════════════════════════════
const post = (quem, body) => chamar({}, { method: 'POST', token: quem.token, body });
const r29a = await post(GY, { id: PC, action: 'descartar' });
const r29b = await post(GX, { id: 'trg-nao-existe', action: 'descartar' });
const r29c = await post(GX, { id: R1, action: 'descartar' });
const r29d = await post(GX, { id: '', action: 'descartar' });
const r29e = await post(GX, { id: P1, action: 'inventada' });
const r29f = await post(GX, { id: 'a/b', action: 'descartar' });
check('#29 POST: 403 OS citada de fora, 404 inexistente, 409 resolvido, 400 sem id, 400 ação inválida, 400 id malformado',
  r29a.status === 403 && r29b.status === 404 && r29c.status === 409 && r29d.status === 400 && r29e.status === 400 && r29f.status === 400,
  [r29a, r29b, r29c, r29d, r29e, r29f].map(r => r.status).join(','));
const r29g = D1_NOVO ? await post(GX, { id: D1_NOVO, action: 'descartar' }) : { status: 0 };
const r29h = await post(GY, { id: D1_ANTIGO, action: 'descartar' });
const intactas = (await db.getAll(...[D1_NOVO || 'x', D1_ANTIGO].map(id => db.collection('inboundDropped').doc(id)))).every(d => d.data()?.status === 'pendente');
check('#27e POST em os-apagada fora do território (nova e antiga) → 403 e o item segue pendente',
  r29g.status === 403 && r29h.status === 403 && intactas, `${r29g.status},${r29h.status}`);

// PZ cita OS INEXISTENTE: o GET a esconde do Gestor, e o POST recusa igual (fail-closed).
const pzRecusas = [
  await post(GY, { id: PZ, action: 'descartar' }),
  await post(GY, { id: PZ, action: 'criar', sede: 'SUL3' }),
  await post(GY, { id: PZ, action: 'vincular', ticketId: QUARZITO_Y[0] }),
  await post(GX, { id: PZ, action: 'descartar' }),
];
const pzIntacta = (await db.collection('inboundDropped').doc(PZ).get()).data()?.status === 'pendente';
const pzAdmin = await post(A, { id: PZ, action: 'inventada' });
check('#29b POST em PZ (cita OS inexistente) pelo Gestor → 403 em descartar/criar/vincular, item segue pendente; Admin passa da trava',
  pzRecusas.every(r => r.status === 403 && r.json?.error === r29a.json?.error) && pzIntacta && pzAdmin.status === 400,
  `${pzRecusas.map(r => r.status).join(',')} pendente=${pzIntacta} admin=${pzAdmin.status}`);

// Vincular não arrasta irmã da mesma conversa que quem vinculou NÃO enxerga (seguranca, 14/12).
await db.collection('inboundDropped').doc('trg-vinc').set(item('trg-vinc', { reason: 'remetente-desconhecido', citedTicketId: OS_X, threadId: THREAD_IRMAS }));
await db.collection('inboundDropped').doc('trg-irma-y').set(item('trg-irma-y', {
  reason: 'os-apagada', deletedTicketId: 'OS-TRG-0002', regionId: 'regiao-sul', siteId: 'sul3', sede: 'SUL3', threadId: THREAD_IRMAS,
}));
await db.collection('inboundDropped').doc('trg-irma-livre').set(item('trg-irma-livre', { threadId: THREAD_IRMAS }));
const vinc = await post(GX, { id: 'trg-vinc', action: 'vincular', ticketId: OS_X });
const [irmaY, irmaLivre] = (await db.getAll(db.collection('inboundDropped').doc('trg-irma-y'), db.collection('inboundDropped').doc('trg-irma-livre'))).map(d => d.data() || {});
check('vincular: a irmã os-apagada de OUTRO território continua pendente; a irmã visível vai junto',
  vinc.status === 200 && irmaY.status === 'pendente' && !irmaY.resolvedTicketId && irmaLivre.status === 'resolvido' && irmaLivre.resolvedTicketId === OS_X,
  `HTTP ${vinc.status} irmasVinculadas=${vinc.json?.irmasVinculadas} irmãY=${irmaY.status} irmãLivre=${irmaLivre.status}`);

// Criar a partir de e-mail SEM assunto: nasce a OS com assunto padrão (auditor P2, 14/12).
await db.collection('inboundDropped').doc('trg-sem-assunto').set(item('trg-sem-assunto', { subject: '' }));
const semAssunto = await post(GX, { id: 'trg-sem-assunto', action: 'criar', sede: 'PQL3' });
const criadaSemAssunto = semAssunto.json?.ticketId ? (await db.collection('tickets').doc(semAssunto.json.ticketId).get()).data() : null;
check('criar com e-mail sem assunto → 201 e a OS nasce na PQL3 com assunto padrão (não "Sede não existe")',
  semAssunto.status === 201 && criadaSemAssunto?.sede === 'PQL3' && Boolean(String(criadaSemAssunto?.subject || '').trim()),
  `HTTP ${semAssunto.status} ${semAssunto.json?.error || ''} assunto="${criadaSemAssunto?.subject}"`);
if (semAssunto.json?.ticketId) {
  const criada = semAssunto.json.ticketId;
  const ref = db.collection('tickets').doc(criada);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
  // O aviso ao gestor enfileirado pela OS nova reprova o `outbox-starvation` se ficar (ver sede-da-fila-escopada).
  for (const d of (await db.collection('emailOutbox').where('ticketId', '==', criada).get()).docs) await d.ref.delete();
  for (const d of (await db.collection('emailEvents').where('ticketId', '==', criada).get()).docs) await d.ref.delete();
  await db.collection('emailThreads').doc(criada).delete().catch(() => {});
}

// contador acompanha a lista quando um item é resolvido
const antes = (await contar(GX)).json?.pendentes;
const desc = await post(GX, { id: PDESC, action: 'descartar' });
const depois = (await contar(GX)).json?.pendentes;
const listaDepois = await lista(GX);
check('PASSA: descartar tira 1 do contador e da lista',
  desc.status === 200 && depois === antes - 1 && depois === ids(listaDepois).length && !ids(listaDepois).includes(PDESC), `${antes} → ${depois}`);

// ═════════════════════════════════════════════════════════════════════════════
// #6 o teto: 305 pendentes + 70 resolvidas mais novas
// ═════════════════════════════════════════════════════════════════════════════
{
  const lote = db.batch(); // 375 escritas: cabem num lote (teto 500)
  for (let i = 0; i < 305; i += 1) {
    const id = `trg-massa-${String(i).padStart(3, '0')}`;
    lote.set(db.collection('inboundDropped').doc(id), item(id, { createdAt: new Date(agora - 86400000 + i), receivedAt: new Date(agora - 86400000 + i) }));
  }
  for (let i = 0; i < 70; i += 1) {
    const id = `trg-massa-res-${i}`;
    lote.set(db.collection('inboundDropped').doc(id), item(id, { status: 'resolvido', createdAt: new Date(agora + 120000 + i) }));
  }
  await lote.commit();
}
const cheia = await lista(A);
const cheiaConta = await contar(A);
check('#6 305 pendentes: a lista para em 300 e diz truncado:true', ids(cheia).length === 300 && cheia.json?.truncado === true, `${ids(cheia).length} itens, truncado=${cheia.json?.truncado}`);
check('#6 …e o contador também marca truncado', cheiaConta.json?.pendentes === 300 && cheiaConta.json?.truncado === true, JSON.stringify(cheiaConta.json));
const ordem = (cheia.json?.items || []).map(i => Date.parse(i.createdAt || 0));
check('#6 a lista vem da mais nova para a mais antiga', ordem.every((v, i) => i === 0 || ordem[i - 1] >= v));

await limpar();

const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas > 0 ? 1 : 0);
