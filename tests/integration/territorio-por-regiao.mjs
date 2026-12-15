/**
 * TERRITÓRIO "POR REGIÃO" — A REGRA ÚNICA, PELAS ROTAS DE VERDADE (F3.8, 15/12/2026).
 *
 * Contrato, adendo A (decisões do dono): `regioesInteiras` no cadastro diz quais regiões
 * valem inteiras (inclusive sedes criadas depois); região do cadastro fora dela vale só
 * pelas sedes marcadas. Campo AUSENTE = a regra de antes. A sede da OS manda na região
 * dela (A5). Desativar não muda acesso (A8). O Gestor só cria sede em região que tem
 * inteira (A10). `/api/users` resolve para id e recusa o que não casa (A11).
 *
 * Casos P/B do `seguranca` (`casos-f38.md`), em cada superfície que decide território:
 *   S1 lista · S2 delta · S3 páginas do histórico · S4 PATCH · S6 fila (item que cita a OS,
 *   lápide) · S7 sedes da fila e acao=criar · S8 `sedesDoEscopo` do catálogo (com e sem
 *   `incluirInativos`) · S9 destinatários do aviso de OS nova ao Gestor.
 * As regras dos avisos de visita (`cobreASede`, `donoDoAlertaDeFalta`) estão em
 * `tests/unit/checagemDaVisita.test.ts`.
 *
 * Fixture própria (prefixo f38), apagada no fim.
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'os@christus.com.br';
process.env.APP_BASE_URL = 'http://localhost:3000';

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// Nada sai: o Gmail é falso.
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async () => ({ data: { id: 'ignorado', threadId: 'ignorado' } }),
      list: async () => ({ data: { messages: [] } }),
      attachments: { get: async () => ({ data: { data: '' } }) },
    },
  },
});

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: ticketsApi } = await import('../../api/tickets.js');
const { default: mailApi } = await import('../../api/mail.js');
const { default: catalogApi } = await import('../../api/catalog.js');
const { default: usersApi } = await import('../../api/users.js');
const { invalidateRefCache } = await import('../../api/_lib/refCache.js');

function chamar(handler, { method = 'GET', query = {}, body, token } = {}) {
  const req = { method, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = payload;
        try { json = JSON.parse(payload); } catch { /* fica como veio */ }
        resolve({ status: res.statusCode, json });
      },
    };
    handler(req, res).catch(reject);
  });
}

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
async function login(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken para ${email}: ${JSON.stringify(j)}`);
  return j.idToken;
}

// ── catálogo da fixture ───────────────────────────────────────────────────────
const REG = { ALD: 'f38-reg-ald', UNI: 'f38-reg-uni', SUL: 'f38-reg-sul', OFF: 'f38-reg-off' };
const SEDE = { DL: 'f38-dl', ALDS: 'f38-alds', XIS: 'f38-xis', EQ: 'f38-eq', PQL3: 'f38-pql3', Z: 'f38-z', NOVA: 'f38-nova', BN: 'f38-bn', BNUNI: 'f38-bn-uni',
  BNX1: 'f38-bnx1', BNX2: 'f38-bnx2', DUP: 'f38-dup', RACEA: 'f38-race-a', RACEB: 'f38-race-b', REUSO: 'f38-reuso' };
const regioes = [
  { id: REG.ALD, code: 'F8ALD', name: 'Aldeota F38', active: true },
  { id: REG.UNI, code: 'F8UNI', name: 'Universidade F38', active: true },
  { id: REG.SUL, code: 'F8SUL', name: 'Sul F38', active: true },
  { id: REG.OFF, code: 'F8OFF', name: 'Desativada F38', active: false },
];
const sedes = [
  { id: SEDE.DL, code: 'F8DL', name: 'Dom Luis F38', regionId: REG.ALD, active: true },
  { id: SEDE.ALDS, code: 'F8ALDS', name: 'Aldeota Sul F38', regionId: REG.ALD, active: true },
  { id: SEDE.XIS, code: 'F8XIS', name: 'Xis F38', regionId: REG.ALD, active: false },
  { id: SEDE.EQ, code: 'F8EQ', name: 'Edson Queiroz F38', regionId: REG.UNI, active: true },
  { id: SEDE.PQL3, code: 'F8PQL', name: 'Parquelandia F38', regionId: REG.SUL, active: true },
  { id: SEDE.Z, code: 'F8Z', name: 'Ze F38', regionId: REG.OFF, active: true },
];
const CODIGO = Object.fromEntries(sedes.map(s => [s.id, s.code]));
CODIGO[SEDE.NOVA] = 'F8NOVA';

const OS = {
  DL: { siteId: SEDE.DL, regionId: REG.ALD, sede: 'F8DL' },
  ALDS: { siteId: SEDE.ALDS, regionId: REG.ALD, sede: 'F8ALDS' },
  XIS: { siteId: SEDE.XIS, regionId: REG.ALD, sede: 'F8XIS' },
  EQ: { siteId: SEDE.EQ, regionId: REG.UNI, sede: 'F8EQ' },
  PQL3: { siteId: SEDE.PQL3, regionId: REG.SUL, sede: 'F8PQL' },
  Z: { siteId: SEDE.Z, regionId: REG.OFF, sede: 'F8Z' },
  RS: { regionId: REG.ALD, region: 'Aldeota F38' },
  TXT: { sede: 'f8dl' },
  INC: { siteId: SEDE.EQ, regionId: REG.ALD, sede: 'F8EQ', region: 'Aldeota F38' },
};
const idDa = chave => `OS-F38-${chave}`;
const IDS_FIXTURE = Object.keys(OS).map(idDa);

// ── pessoas ───────────────────────────────────────────────────────────────────
const PESSOAS = {
  P1: { role: 'Gestor', regionIds: [REG.ALD], siteIds: [] },
  B1: { role: 'Gestor', regionIds: [REG.ALD], siteIds: [SEDE.DL] },
  P2: { role: 'Gestor', regionIds: [REG.ALD, REG.UNI], siteIds: [SEDE.EQ], regioesInteiras: [REG.ALD] },
  P4: { role: 'Gestor', regionIds: [REG.ALD], siteIds: [SEDE.PQL3], regioesInteiras: [REG.ALD] },
  P5: { role: 'Gestor', regionIds: [' Aldeota F38 '], siteIds: ['f8dl'] },
  B2: { role: 'Gestor', regionIds: [REG.ALD], siteIds: ['sede-inexistente'] },
  B3: { role: 'Gestor', regionIds: [REG.ALD, REG.UNI], siteIds: [SEDE.EQ, 'sede-x'] },
  B7: { role: 'Usuario', regionIds: [REG.ALD], siteIds: [SEDE.XIS] },
  B10: { role: 'Gestor', regionIds: [REG.OFF], siteIds: [] },
  B12: { role: 'Gestor', regionIds: [REG.ALD], siteIds: SEDE.DL },
};
// O que cada um TEM que ver (chaves de OS) e as sedes do escopo.
const ESPERADO = {
  P1: { os: ['ALDS', 'DL', 'RS', 'TXT', 'XIS'], sedes: [SEDE.ALDS, SEDE.DL, SEDE.XIS] },
  B1: { os: ['DL', 'TXT'], sedes: [SEDE.DL] },
  P2: { os: ['ALDS', 'DL', 'EQ', 'INC', 'RS', 'TXT', 'XIS'], sedes: [SEDE.ALDS, SEDE.DL, SEDE.EQ, SEDE.XIS] },
  P4: { os: ['ALDS', 'DL', 'PQL3', 'RS', 'TXT', 'XIS'], sedes: [SEDE.ALDS, SEDE.DL, SEDE.PQL3, SEDE.XIS] },
  P5: { os: ['DL', 'TXT'], sedes: [SEDE.DL] },
  B2: { os: [], sedes: [] },
  B3: { os: ['EQ', 'INC'], sedes: [SEDE.EQ] },
  B7: { os: ['XIS'], sedes: [SEDE.XIS] },
  B10: { os: ['Z'], sedes: [SEDE.Z] },
  B12: { os: [], sedes: [] },
};
const emailDe = nome => `f38.${nome.toLowerCase()}@test.local`;
const docDe = nome => `f38-user-${nome.toLowerCase()}`;

const criados = [];
async function garantirUsuario(nome, dados) {
  const auth = getAuth();
  const email = emailDe(nome);
  const conta = (await auth.getUserByEmail(email).catch(() => null)) || (await auth.createUser({ email, password: 'Test@123456' }));
  criados.push({ docId: docDe(nome), uid: conta.uid });
  await db.collection('users').doc(docDe(nome)).set({
    name: `F38 ${nome}`, email, authUid: conta.uid, status: 'Ativo', active: true, ...dados,
  });
}

const FILA = { CITA: 'f38-fila-cita-alds', LAPIDE: 'f38-fila-lapide-alds', SOLTA: 'f38-fila-solta' };

async function limpar() {
  const criadas = (await db.collection('tickets').where('f38', '==', true).get()).docs.map(d => d.id);
  for (const id of [...IDS_FIXTURE, ...criadas]) {
    await db.collection('tickets').doc(id).delete().catch(() => {});
    for (const d of (await db.collection('emailOutbox').where('ticketId', '==', id).get()).docs) await d.ref.delete();
  }
  for (const id of Object.values(FILA)) await db.collection('inboundDropped').doc(id).delete().catch(() => {});
  for (const id of Object.values(SEDE)) await db.collection('sites').doc(id).delete().catch(() => {});
  // Reservas de código de sede (F3.8) que apontam para sedes da fixture.
  for (const d of (await db.collection('siteCodes').get()).docs) {
    if (Object.values(SEDE).includes(d.data()?.siteId)) await d.ref.delete();
  }
  for (const id of Object.values(REG)) await db.collection('regions').doc(id).delete().catch(() => {});
  for (const s of (await db.collection('sites').where('code', '==', 'F8NOVA2').get()).docs) await s.ref.delete();
}
await limpar();

for (const r of regioes) await db.collection('regions').doc(r.id).set(r);
for (const s of sedes) await db.collection('sites').doc(s.id).set(s);
const ANTES = new Date(Date.now() - 1000);
for (const [chave, dados] of Object.entries(OS)) {
  await db.collection('tickets').doc(idDa(chave)).set({
    id: idDa(chave), subject: `F38 ${chave}`, status: 'Nova OS', requester: 'Teste', requesterEmail: 'solicitante@test.local',
    history: [], createdAt: new Date(), updatedAt: new Date(), time: new Date(), ...dados,
  });
}
for (const [nome, dados] of Object.entries(PESSOAS)) await garantirUsuario(nome, dados);

const tokenAdmin = await login('admin@test.local');
const token = {};
for (const nome of Object.keys(PESSOAS)) token[nome] = await login(emailDe(nome));

const daFixture = lista => (lista || []).map(t => t.id).filter(id => IDS_FIXTURE.includes(id)).map(id => id.replace('OS-F38-', '')).sort();
const sedesDaFixture = lista => (lista || []).filter(id => Object.values(SEDE).includes(id)).sort();
const codigosDaFixture = lista => (lista || []).filter(c => Object.values(CODIGO).includes(c)).sort();
const iguais = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

async function superficies(nome) {
  const lista = await chamar(ticketsApi, { token: token[nome] });
  const delta = await chamar(ticketsApi, { token: token[nome], query: { since: ANTES.toISOString() } });
  const cat = await chamar(catalogApi, { token: token[nome] });
  const catInativos = await chamar(catalogApi, { token: token[nome], query: { incluirInativos: '1' } });
  const fila = await chamar(mailApi, { token: token[nome], query: { route: 'dropped-inbound' } });
  return {
    s1: daFixture(lista.json?.tickets),
    s2: daFixture(delta.json?.tickets),
    s8: sedesDaFixture(cat.json?.sedesDoEscopo),
    s8i: sedesDaFixture(catInativos.json?.sedesDoEscopo),
    s7: codigosDaFixture(fila.json?.sedes),
    filaIds: (fila.json?.items || []).map(i => i.id),
    status: [lista.status, delta.status, cat.status, catInativos.status, fila.status],
  };
}

// ── fila: um item que cita a OS de ALDS, uma lápide de OS apagada em ALDS, um solto ──
const agora = new Date();
const itemDaFila = extra => ({
  fromEmail: 'alguem@cliente.local', subject: 'F38 fila', text: 'texto', status: 'pendente',
  attachmentCount: 0, attachments: [], receivedAt: agora, createdAt: agora, encaminhamento: false, ...extra,
});
await db.collection('inboundDropped').doc(FILA.CITA).set(itemDaFila({ reason: 'remetente-desconhecido', citedTicketId: idDa('ALDS') }));
await db.collection('inboundDropped').doc(FILA.LAPIDE).set(itemDaFila({ reason: 'os-apagada', deletedTicketId: 'OS-F38-APAGADA', siteId: SEDE.ALDS, regionId: REG.ALD, sede: 'F8ALDS' }));
await db.collection('inboundDropped').doc(FILA.SOLTA).set(itemDaFila({ reason: 'sem-sede-e-sem-vinculo', subject: 'F38 solta' }));

// ── 1. cada perfil, em cada superfície ───────────────────────────────────────
invalidateRefCache();
for (const nome of Object.keys(PESSOAS)) {
  const s = await superficies(nome);
  const e = ESPERADO[nome];
  const codigos = e.sedes.map(id => CODIGO[id]).sort();
  check(`${nome} S1 lista = ${JSON.stringify(e.os)}`, iguais(s.s1, e.os), JSON.stringify(s.s1));
  check(`${nome} S2 delta = lista`, iguais(s.s2, e.os), JSON.stringify(s.s2));
  check(`${nome} S8 sedesDoEscopo = ${JSON.stringify(e.sedes)}`, iguais(s.s8, e.sedes), JSON.stringify(s.s8));
  check(`${nome} S8 com incluirInativos=1 igual (A6/A8)`, iguais(s.s8i, e.sedes), JSON.stringify(s.s8i));
  if (PESSOAS[nome].role === 'Usuario') {
    // A fila de triagem é só de Admin e Gestor: o Usuario não chega a ver sede nenhuma dela.
    check(`${nome} S6/S7 a fila de triagem recusa o Usuario (403)`, s.status[4] === 403, `HTTP ${s.status[4]}`);
    continue;
  }
  check(`${nome} S7 sedes da fila = ${JSON.stringify(codigos)}`, iguais(s.s7, codigos), JSON.stringify(s.s7));
  const veAlds = e.os.includes('ALDS');
  check(`${nome} S6 item que cita a OS de ALDS ${veAlds ? 'aparece' : 'NÃO aparece'}`, s.filaIds.includes(FILA.CITA) === veAlds);
  check(`${nome} S6 lápide de OS apagada em ALDS ${veAlds ? 'aparece' : 'NÃO aparece'}`, s.filaIds.includes(FILA.LAPIDE) === veAlds);
}

// ── 2. B1 nas superfícies de escrita/leitura pontual ─────────────────────────
let r = await chamar(ticketsApi, { token: token.B1, query: { historyTicketId: idDa('ALDS') } });
check('B1 S3 páginas do histórico da OS de ALDS: 403', r.status === 403, `HTTP ${r.status}`);
r = await chamar(ticketsApi, { token: token.B1, query: { historyTicketId: idDa('RS') } });
check('B1 S3 páginas do histórico da OS só com região: 403 (A4)', r.status === 403, `HTTP ${r.status}`);
r = await chamar(ticketsApi, { token: token.P1, query: { historyTicketId: idDa('ALDS') } });
check('P1 S3 (controle): a OS de ALDS não é recusada por território', r.status !== 403, `HTTP ${r.status}`);
const setorAntes = (await db.collection('tickets').doc(idDa('ALDS')).get()).data()?.sector ?? null;
r = await chamar(ticketsApi, { method: 'PATCH', token: token.B1, body: { id: idDa('ALDS'), updates: { sector: 'Mexido pelo B1' } } });
const setorDepois = (await db.collection('tickets').doc(idDa('ALDS')).get()).data()?.sector ?? null;
check('B1 S4 PATCH na OS de ALDS: recusado, nada gravado', r.status === 403 && setorDepois === setorAntes, `HTTP ${r.status} setor=${setorDepois}`);
r = await chamar(ticketsApi, { method: 'PATCH', token: token.P1, body: { id: idDa('ALDS'), updates: { sector: 'Mexido pelo P1' } } });
check('P1 S4 (controle): o mesmo PATCH na OS de ALDS passa para quem tem ALD inteira', r.status === 200, `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar(ticketsApi, { method: 'PATCH', token: token.P1, body: { id: idDa('INC'), updates: { sector: 'Mexido pelo P1' } } });
check('B9 S4 P1 (ALD inteira) NÃO mexe na OS com sede de UNI e regionId de ALD (A5)', r.status === 403, `HTTP ${r.status}`);

r = await chamar(mailApi, { method: 'POST', token: token.B1, query: { route: 'dropped-inbound' }, body: { id: FILA.SOLTA, action: 'criar', sede: 'F8ALDS' } });
check('B1 S7 criar OS com sede ALDS forjada: 403', r.status === 403, `HTTP ${r.status} ${r.json?.error || ''}`);
check('e a mensagem continua pendente', (await db.collection('inboundDropped').doc(FILA.SOLTA).get()).data()?.status === 'pendente');

// ── 3. P2 cria OS em ALDS pela fila: aparece para ele; aviso de OS nova (B18) ──
r = await chamar(mailApi, { method: 'POST', token: token.P2, query: { route: 'dropped-inbound' }, body: { id: FILA.SOLTA, action: 'criar', sede: 'F8ALDS' } });
const criada = r.json?.ticketId;
check('P2 S7 criar OS em ALDS (região inteira): 201', r.status === 201 && Boolean(criada), `HTTP ${r.status} ${r.json?.error || ''}`);
if (criada) {
  await db.collection('tickets').doc(criada).set({ f38: true }, { merge: true });
  const lista = await chamar(ticketsApi, { token: token.P2 });
  const delta = await chamar(ticketsApi, { token: token.P2, query: { since: ANTES.toISOString() } });
  check('P2 a OS criada aparece na lista e no delta', (lista.json?.tickets || []).some(t => t.id === criada) && (delta.json?.tickets || []).some(t => t.id === criada));
  const aviso = (await db.collection('emailOutbox').doc(`${criada}__mgrnotify`).get()).data();
  const para = (aviso?.recipients || []).map(e => String(e).toLowerCase());
  check('B18 S9 o aviso de OS nova vai a P1 (ALD inteira)', para.includes(emailDe('P1')), JSON.stringify(para));
  check('B18 S9 o aviso de OS nova NÃO vai a B1 (ALD só pela DL)', !para.includes(emailDe('B1')), JSON.stringify(para));
  check('B18 S9 nem a B2 (sede fantasma) nem a B3 (EQ)', !para.includes(emailDe('B2')) && !para.includes(emailDe('B3')), JSON.stringify(para));
}

// ── 4. A10 / B16: o Gestor só cria sede em região que tem inteira ────────────
r = await chamar(catalogApi, { method: 'POST', token: token.B1, body: { entity: 'sites', record: { id: 'f38-tentou-b1', code: 'F8B1A', name: 'Tentou B1 ALD', regionId: REG.ALD } } });
check('B16 B1 (ALD parcial) cria sede em ALD: 403', r.status === 403 && !(await db.collection('sites').doc('f38-tentou-b1').get()).exists, `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar(catalogApi, { method: 'POST', token: token.B1, body: { entity: 'sites', record: { id: 'f38-tentou-b1u', code: 'F8B1U', name: 'Tentou B1 UNI', regionId: REG.UNI } } });
check('B16 B1 cria sede em UNI (fora do cadastro): 403', r.status === 403, `HTTP ${r.status}`);
r = await chamar(catalogApi, { method: 'POST', token: token.P2, body: { entity: 'sites', record: { id: 'f38-tentou-p2u', code: 'F8P2U', name: 'Tentou P2 UNI', regionId: REG.UNI } } });
check('B16 P2 cria sede em UNI (que tem só pela EQ): 403', r.status === 403, `HTTP ${r.status}`);
r = await chamar(catalogApi, { method: 'POST', token: token.P1, body: { entity: 'sites', record: { id: SEDE.NOVA, code: 'F8NOVA', name: 'Nova F38', regionId: REG.ALD } } });
check('B16 P1 (ALD inteira) cria sede em ALD: 200', r.status === 200 && (await db.collection('sites').doc(SEDE.NOVA).get()).exists, `HTTP ${r.status} ${r.json?.error || ''}`);

// ── 4b. "Quem autoriza" é só do Admin (F3.8, decisão do dono de 04/12) ─────────
const docAutorizadores = db.collection('settings').doc('authorizers').collection('items').doc('default');
const autorizadoresAntes = JSON.stringify((await docAutorizadores.get()).data()?.emails ?? null);
r = await chamar(catalogApi, { method: 'POST', token: token.P1, query: { route: 'settings' }, body: { section: 'authorizers', data: { emails: ['intruso.f38@test.local'] } } });
const autorizadoresDepois = JSON.stringify((await docAutorizadores.get()).data()?.emails ?? null);
check('Gestor NÃO grava "Quem autoriza": 403, lista intacta', r.status === 403 && autorizadoresDepois === autorizadoresAntes, `HTTP ${r.status} ${autorizadoresDepois}`);

// ── 4c. CÓDIGO DE SEDE REPETIDO (F3.8, seguranca + auditor) ──────────────────
// Código igual vira território compartilhado (`fecharPorCodigo`). Só a BN é compartilhada
// por decisão do dono; qualquer outro código repetido é recusado, para Admin e Gestor.
const sedesComCodigo = async codigo => (await db.collection('sites').where('code', '==', codigo).get()).docs.map(d => d.id).sort();
r = await chamar(catalogApi, { method: 'POST', token: tokenAdmin, body: { entity: 'sites', record: { id: SEDE.DUP, code: 'F8DL', name: 'Duplicada F38', regionId: REG.UNI } } });
check('Admin cria sede com código que já existe (F8DL): 409, nada gravado', r.status === 409 && !(await db.collection('sites').doc(SEDE.DUP).get()).exists, `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar(catalogApi, { method: 'POST', token: tokenAdmin, body: { entity: 'sites', record: { code: ' f8dl ', name: 'Duplicada sem id F38', regionId: REG.UNI } } });
check('Admin cria sede SEM id com o código de outra (grafia diferente): 409', r.status === 409 && iguais(await sedesComCodigo('F8DL'), [SEDE.DL]), `HTTP ${r.status} ${JSON.stringify(await sedesComCodigo('F8DL'))}`);
const alds = (await db.collection('sites').doc(SEDE.ALDS).get()).data();
r = await chamar(catalogApi, { method: 'POST', token: tokenAdmin, body: { entity: 'sites', record: { ...alds, id: SEDE.ALDS, code: 'F8DL' } } });
check('Admin troca o código de uma sede para o de outra: 409, código intacto', r.status === 409 && (await db.collection('sites').doc(SEDE.ALDS).get()).data()?.code === 'F8ALDS', `HTTP ${r.status}`);
r = await chamar(catalogApi, { method: 'POST', token: tokenAdmin, body: { entity: 'sites', record: { ...alds, id: SEDE.ALDS, name: 'Aldeota Sul F38 (renomeada)' } } });
check('Admin edita a sede mantendo o próprio código (controle): 200', r.status === 200, `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar(catalogApi, { method: 'POST', token: token.P1, body: { entity: 'sites', record: { id: 'f38-tentou-dup', code: 'F8EQ', name: 'Gestor dup F38', regionId: REG.ALD } } });
check('Gestor cria sede com código que já existe: recusado (403 da trava), nada gravado', r.status === 403 && !(await db.collection('sites').doc('f38-tentou-dup').get()).exists, `HTTP ${r.status}`);
r = await chamar(catalogApi, { method: 'POST', token: tokenAdmin, body: { entity: 'sites', record: { id: SEDE.BNX1, code: 'BN', name: 'BN um F38', regionId: REG.ALD } } });
const bnx2 = await chamar(catalogApi, { method: 'POST', token: tokenAdmin, body: { entity: 'sites', record: { id: SEDE.BNX2, code: 'BN', name: 'BN dois F38', regionId: REG.UNI } } });
check('BN é a exceção do dono: duas sedes com o código BN gravam (200, 200)', r.status === 200 && bnx2.status === 200, `HTTP ${r.status} ${bnx2.status} ${bnx2.json?.error || ''}`);
await db.collection('sites').doc(SEDE.BNX1).delete();
await db.collection('sites').doc(SEDE.BNX2).delete();
// Corrida: dois Gestores com ALD inteira criam, ao mesmo tempo, sedes diferentes com o MESMO
// código novo. As duas passam pela trava (nenhuma existe ainda); só a reserva decide.
const [corridaA, corridaB] = await Promise.all([
  chamar(catalogApi, { method: 'POST', token: token.P1, body: { entity: 'sites', record: { id: SEDE.RACEA, code: 'F8RACE', name: 'Corrida A F38', regionId: REG.ALD } } }),
  chamar(catalogApi, { method: 'POST', token: token.P4, body: { entity: 'sites', record: { id: SEDE.RACEB, code: 'F8RACE', name: 'Corrida B F38', regionId: REG.ALD } } }),
]);
const naCorrida = await sedesComCodigo('F8RACE');
check('corrida de dois Gestores com o mesmo código: UMA só grava', naCorrida.length === 1 && [corridaA.status, corridaB.status].sort().join(',') === '200,409', `HTTP ${corridaA.status}/${corridaB.status} ${JSON.stringify(naCorrida)} ${corridaA.json?.error || corridaB.json?.error || ''}`);
r = await chamar(catalogApi, { method: 'DELETE', token: tokenAdmin, body: { entity: 'sites', id: naCorrida[0] } });
const reuso = await chamar(catalogApi, { method: 'POST', token: tokenAdmin, body: { entity: 'sites', record: { id: SEDE.REUSO, code: 'F8RACE', name: 'Reuso F38', regionId: REG.ALD } } });
check('excluída a sede, o código fica livre de novo', r.status === 200 && reuso.status === 200, `HTTP ${r.status} ${reuso.status} ${reuso.json?.error || ''}`);
await db.collection('sites').doc(SEDE.REUSO).delete();
invalidateRefCache();

// ── 5. P3: a sede nova entra sozinha para quem tem ALD inteira ───────────────
await db.collection('tickets').doc('OS-F38-NOVA').set({
  id: 'OS-F38-NOVA', subject: 'F38 NOVA', status: 'Nova OS', siteId: SEDE.NOVA, regionId: REG.ALD, sede: 'F8NOVA',
  history: [], createdAt: new Date(), updatedAt: new Date(), time: new Date(), f38: true,
});
for (const [nome, ve] of [['P1', true], ['P2', true], ['B1', false], ['B3', false]]) {
  const cat = await chamar(catalogApi, { token: token[nome] });
  const fila = await chamar(mailApi, { token: token[nome], query: { route: 'dropped-inbound' } });
  const lista = await chamar(ticketsApi, { token: token[nome] });
  check(`P3 ${nome} ${ve ? 'recebe' : 'NÃO recebe'} a sede nova em S8/S7 e a OS dela em S1`,
    (cat.json?.sedesDoEscopo || []).includes(SEDE.NOVA) === ve
      && (fila.json?.sedes || []).includes('F8NOVA') === ve
      && (lista.json?.tickets || []).some(t => t.id === 'OS-F38-NOVA') === ve);
}

// ── 6. /api/users: só o Admin grava; resolve para id; recusa o que não casa ──
const atualDe = async nome => (await db.collection('users').doc(docDe(nome)).get()).data();
const corpo = (nome, territorio) => ({ name: `F38 ${nome}`, role: PESSOAS[nome].role, email: emailDe(nome), status: 'Ativo', ...territorio });

r = await chamar(usersApi, { method: 'PATCH', token: token.B1, body: { id: docDe('B1'), updates: corpo('B1', { regionIds: [REG.ALD, REG.UNI], siteIds: [], regioesInteiras: [REG.ALD, REG.UNI] }) } });
check('B13 Gestor dando território a si mesmo: 403, nada gravado', r.status === 403 && iguais((await atualDe('B1')).regionIds, [REG.ALD]), `HTTP ${r.status}`);
r = await chamar(usersApi, { method: 'POST', token: token.B1, body: { user: corpo('B1', { regionIds: [REG.UNI], regioesInteiras: [REG.UNI] }) } });
check('B13 Gestor criando cadastro: 403', r.status === 403, `HTTP ${r.status}`);

r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('B1'), updates: corpo('B1', { regionIds: [REG.ALD], siteIds: [SEDE.DL], regioesInteiras: [REG.UNI] }) } });
check('B20 regioesInteiras fora de regionIds: 400, nada gravado', r.status === 400 && (await atualDe('B1')).regioesInteiras === undefined, `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('B1'), updates: corpo('B1', { regionIds: [REG.ALD], siteIds: [SEDE.DL], regioesInteiras: ['regiao-que-nao-existe'] }) } });
check('B20 regioesInteiras com id que não resolve: 400', r.status === 400 && r.json?.campo === 'regioesInteiras', `HTTP ${r.status} ${JSON.stringify(r.json)}`);
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('B1'), updates: corpo('B1', { regionIds: [REG.ALD], siteIds: ['sede-fantasma'] }) } });
check('A11 sede que não resolve: 400 com a lista do que não casou', r.status === 400 && r.json?.campo === 'siteIds' && iguais(r.json?.naoResolvidas || [], ['sede-fantasma']), `HTTP ${r.status} ${JSON.stringify(r.json)}`);
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('B1'), updates: corpo('B1', { regionIds: [REG.ALD], siteIds: SEDE.DL }) } });
check('A11 siteIds que não é lista: 400', r.status === 400, `HTTP ${r.status}`);

r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('P5'), updates: corpo('P5', { regionIds: ['F8ALD', 'f8uni'], siteIds: ['F8DL'], regioesInteiras: ['Universidade F38'] }) } });
const p5 = await atualDe('P5');
check('A11 código/nome gravam como id', r.status === 200 && iguais(p5.regionIds, [REG.ALD, REG.UNI]) && iguais(p5.siteIds, [SEDE.DL]) && iguais(p5.regioesInteiras, [REG.UNI]), `HTTP ${r.status} ${JSON.stringify({ regionIds: p5.regionIds, siteIds: p5.siteIds, regioesInteiras: p5.regioesInteiras })}`);
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('P5'), updates: corpo('P5', { regionIds: [REG.ALD, REG.UNI], siteIds: [SEDE.DL] }) } });
check('A2 PATCH sem regioesInteiras não apaga a intenção gravada (tela antiga)', r.status === 200 && iguais((await atualDe('P5')).regioesInteiras, [REG.UNI]), JSON.stringify((await atualDe('P5')).regioesInteiras));
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('P5'), updates: corpo('P5', { regionIds: [REG.ALD, REG.UNI], siteIds: [SEDE.DL], regioesInteiras: null }) } });
check('A2 regioesInteiras null volta ao legado', r.status === 200 && (await atualDe('P5')).regioesInteiras === null);
const s5 = await superficies('P5');
check('e no legado com sede marcada, P5 volta a ver só a DL', iguais(s5.s1, ['DL', 'TXT']), JSON.stringify(s5.s1));

// Corpo sem regioesInteiras com regionIds MUDANDO: fica a interseção (seguranca, 15/12).
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('P5'), updates: corpo('P5', { regionIds: [REG.ALD, REG.UNI], siteIds: [SEDE.DL], regioesInteiras: [REG.UNI] }) } });
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('P5'), updates: corpo('P5', { regionIds: [REG.ALD], siteIds: [SEDE.DL] }) } });
check('UNI sai do cadastro sem regioesInteiras no corpo: a intenção gravada perde UNI', r.status === 200 && iguais((await atualDe('P5')).regioesInteiras, []), JSON.stringify((await atualDe('P5')).regioesInteiras));
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('P5'), updates: corpo('P5', { regionIds: [REG.ALD, REG.UNI], siteIds: [SEDE.DL] }) } });
check('e quando UNI volta (sem o campo) NÃO volta inteira', r.status === 200 && iguais((await atualDe('P5')).regioesInteiras, []), JSON.stringify((await atualDe('P5')).regioesInteiras));
const s5b = await superficies('P5');
check('P5 vê só a DL (UNI ficou parcial, sem sede)', iguais(s5b.s1, ['DL', 'TXT']), JSON.stringify(s5b.s1));

// ── 7. P8: o Admin tira ALD de P1 → o pedido seguinte já nega ────────────────
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('P1'), updates: corpo('P1', { regionIds: [], siteIds: [] }) } });
check('P8 Admin tira ALD do cadastro de P1', r.status === 200, `HTTP ${r.status} ${r.json?.error || ''}`);
const s8 = await superficies('P1');
check('P8 S1/S2/S7/S8 vazios no pedido seguinte', s8.s1.length === 0 && s8.s2.length === 0 && s8.s7.length === 0 && s8.s8.length === 0, JSON.stringify(s8));
check('P8 S6 o item que cita a OS de ALDS e a lápide somem', !s8.filaIds.includes(FILA.CITA) && !s8.filaIds.includes(FILA.LAPIDE));
r = await chamar(ticketsApi, { token: token.P1, query: { historyTicketId: idDa('ALDS') } });
check('P8 S3 páginas do histórico: 403', r.status === 403, `HTTP ${r.status}`);

// ── 8. BN É TERRITÓRIO COMPARTILHADO (decisão do dono, 15/12: "BN é os 2 em um lugar só") ──
// Duas sedes com o mesmo código em regiões de grupos diferentes. Quem tem uma vê as OS das
// duas e é avisado das duas.
await db.collection('sites').doc(SEDE.BN).set({ id: SEDE.BN, code: 'F8BN', name: 'Benfica F38', regionId: REG.ALD, active: true });
await db.collection('sites').doc(SEDE.BNUNI).set({ id: SEDE.BNUNI, code: 'F8BN', name: 'Benfica Uni F38', regionId: REG.UNI, active: true });
invalidateRefCache();
// OS só com o id da OUTRA BN, sem o código em texto: só a regra fecha o par.
await db.collection('tickets').doc('OS-F38-BNCOL').set({
  id: 'OS-F38-BNCOL', subject: 'F38 BN Colégio', status: 'Nova OS', siteId: SEDE.BN, history: [], createdAt: new Date(), updatedAt: new Date(), time: new Date(), f38: true,
});
await garantirUsuario('BNU', { role: 'Gestor', regionIds: [], siteIds: [SEDE.BNUNI] });
token.BNU = await login(emailDe('BNU'));
let bn = await chamar(ticketsApi, { token: token.BNU });
check('BN quem tem a BN da Universidade vê a OS da BN do Colégio (S1)', (bn.json?.tickets || []).some(t => t.id === 'OS-F38-BNCOL'));
bn = await chamar(catalogApi, { token: token.BNU });
check('BN e as duas BN estão nas sedes do escopo (S8)', iguais(sedesDaFixture(bn.json?.sedesDoEscopo), [SEDE.BN, SEDE.BNUNI]), JSON.stringify(bn.json?.sedesDoEscopo));
r = await chamar(usersApi, { method: 'PATCH', token: tokenAdmin, body: { id: docDe('BNU'), updates: { name: 'F38 BNU', role: 'Gestor', email: emailDe('BNU'), status: 'Ativo', regionIds: [], siteIds: [SEDE.BNUNI] } } });
check('BN marcar UMA BN no cadastro grava as DUAS (A11 + decisão do dono)', r.status === 200 && iguais((await atualDe('BNU')).siteIds, [SEDE.BN, SEDE.BNUNI]), JSON.stringify((await atualDe('BNU')).siteIds));
await db.collection('inboundDropped').doc(FILA.SOLTA).set(itemDaFila({ reason: 'sem-sede-e-sem-vinculo', subject: 'F38 BN' }));
r = await chamar(mailApi, { method: 'POST', token: tokenAdmin, query: { route: 'dropped-inbound' }, body: { id: FILA.SOLTA, action: 'criar', sede: 'F8BN' } });
const daBn = r.json?.ticketId;
if (daBn) await db.collection('tickets').doc(daBn).set({ f38: true }, { merge: true });
const sedeDaBn = daBn ? (await db.collection('tickets').doc(daBn).get()).data()?.siteId : null;
const avisoBn = daBn ? ((await db.collection('emailOutbox').doc(`${daBn}__mgrnotify`).get()).data()?.recipients || []).map(e => String(e).toLowerCase()) : [];
check('BN OS nova numa BN avisa o Gestor da outra BN (S9)', r.status === 201 && Boolean(sedeDaBn) && avisoBn.includes(emailDe('BNU')), `HTTP ${r.status} sede=${sedeDaBn} para=${JSON.stringify(avisoBn)}`);

// ── limpeza ──────────────────────────────────────────────────────────────────
await limpar();
for (const { docId, uid } of criados) {
  await db.collection('users').doc(docId).delete().catch(() => {});
  await getAuth().deleteUser(uid).catch(() => {});
}
for (const d of (await db.collection('auditLogs').where('entityId', 'in', [SEDE.NOVA, ...criados.map(c => c.docId).slice(0, 9)]).get()).docs) await d.ref.delete();

const falhas = results.filter(x => !x.pass);
console.log(`\n=== ${results.length - falhas.length}/${results.length} OK ===`);
if (falhas.length) console.log(`falharam: ${falhas.map(f => f.name).join(' | ')}`);
process.exit(falhas.length ? 1 : 0);
