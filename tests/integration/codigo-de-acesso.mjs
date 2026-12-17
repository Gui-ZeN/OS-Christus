/**
 * O CÓDIGO DE PRIMEIRO ACESSO (12/2026) — os casos de ataque do `seguranca`.
 *
 * Tabela do parecer: P0–P8 (pedir), C1–C8 (conferir), D1–D9 (definir e a cadeia de
 * identidade), E1–E3 (concorrência), L1–L3 (vazamento), A1–A3 (sessão e Admin),
 * G1–G5 (o caminho feliz). G6 é unit (tests/unit/codigoDeAcesso.test.ts).
 * T1–T27 (03/12/2026): a conta de login do cadastro, regra única do `api/users.js`.
 *
 * Cada caso confere o EFEITO — no doc, no Auth, no MIME que sairia — e não só o
 * status da resposta. Os handlers são chamados direto, no mesmo processo, com o
 * transporte do Gmail falso: nenhum e-mail real sai.
 *
 * Pré-requisito: emulador (auth + firestore). Não precisa de `dev:seed`: o teste cria
 * as próprias pessoas, com sufixo da rodada no e-mail.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
// Credenciais de mentira: o transporte é trocado abaixo, nada fala com o Google.
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.APP_BASE_URL = 'https://serv3.teste';
for (const v of ['SENDGRID_API_KEY', 'GMAIL_REPLY_TO_EMAIL', 'PUBLIC_APP_URL', 'EMAIL_MODO', 'EMAIL_SOMBRA_PARA', 'EMAIL_TIPOS_DESLIGADOS']) {
  delete process.env[v];
}

import { createHash } from 'node:crypto';
import { format } from 'node:util';
import { Readable } from 'node:stream';

// L2: tudo o que for para o console fica guardado e é varrido no fim.
const linhasDoConsole = [];
for (const metodo of ['log', 'info', 'warn', 'error', 'debug']) {
  const original = console[metodo].bind(console);
  console[metodo] = (...args) => {
    linhasDoConsole.push(format(...args));
    original(...args);
  };
}

const { google } = await import('googleapis');
const { initializeApp } = await import('firebase-admin/app');
const { getFirestore, Timestamp, FieldValue } = await import('firebase-admin/firestore');
const { getAuth } = await import('firebase-admin/auth');

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

let enviados = [];
let gmailFalha = false;
google.gmail = () => ({
  users: {
    messages: {
      send: async ({ requestBody }) => {
        if (gmailFalha) throw new Error('Gmail fora do ar (simulado)');
        enviados.push(Buffer.from(String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        return { data: { id: `gmail-acesso-${enviados.length}`, threadId: `t-${enviados.length}` } };
      },
    },
  },
});

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const auth = getAuth();
const { default: authPassword } = await import('../../api/auth-password.js');
const { default: users } = await import('../../api/users.js');
const { emitirCodigo, formatarCodigo, ALFABETO, MENSAGEM_GENERICA } = await import('../../api/_lib/codigoDeAcesso.js');

const AUTH_URL = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const RODADA = Date.now().toString(36);
const SUCESSO_DO_PEDIR = 'Se o e-mail estiver cadastrado, voce recebera instrucoes para redefinir sua senha.';

// Tudo o que é segredo nesta rodada: nada disto pode aparecer em log, banco ou resposta.
const segredos = new Set();
function guardarCodigo(codigo) {
  if (!codigo) return codigo;
  segredos.add(codigo);
  segredos.add(formatarCodigo(codigo));
  return codigo;
}
function senha(rotulo) {
  const s = `Caju-${rotulo}-${RODADA}`;
  segredos.add(s);
  return s;
}

let ipSeq = 0;
const novoIp = () => `10.77.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

function chamar(handler, { method = 'POST', query = {}, token, body, headers = {}, ip } = {}) {
  const req = {
    method,
    query,
    headers: { 'x-forwarded-for': ip || novoIp(), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body,
  };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = null;
        try { json = JSON.parse(payload); } catch { /* fica o texto */ }
        resolve({ status: res.statusCode, raw: String(payload), json });
      },
    };
    handler(req, res).catch(reject);
  });
}
const pedir = (email, extra = {}) => chamar(authPassword, { body: { acao: 'pedir', email }, ...extra });
const conferir = (email, codigo, extra = {}) => chamar(authPassword, { body: { acao: 'conferir', email, codigo }, ...extra });
const definir = (email, codigo, novaSenha, extra = {}) =>
  chamar(authPassword, { body: { acao: 'definir', email, codigo, novaSenha }, ...extra });

const idDoDoc = email => createHash('sha256').update(email).digest('hex');
const docDoCodigo = async email => {
  const snap = await db.collection('codigosDeAcesso').doc(idDoDoc(email)).get();
  return snap.exists ? snap.data() : null;
};
const RE_CODIGO = new RegExp(`([${ALFABETO}]{3}-[${ALFABETO}]{3}-[${ALFABETO}]{3})`);
const codigoDoMime = mime => {
  const achado = String(mime || '').match(RE_CODIGO)?.[1] || null;
  return achado ? guardarCodigo(achado.replace(/-/g, '')) : null;
};
const paraDoMime = mime => (String(mime).match(/^To: (.*)$/m)?.[1] || '').trim().toLowerCase();
const hrefs = mime => [...String(mime).matchAll(/href="([^"]+)"/g)].map(m => m[1]);
const erroGenerico = JSON.stringify({ ok: false, error: MENSAGEM_GENERICA });
const generico = r => r.status === 401 && r.raw === erroGenerico;

async function limparLimites() {
  const snap = await db.collection('rateLimits').get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
}

async function entrar(email, senhaUsada) {
  const r = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: senhaUsada, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) return { ok: false, erro: j?.error?.message || 'sem token' };
  const claims = JSON.parse(Buffer.from(j.idToken.split('.')[1], 'base64url').toString('utf8'));
  return { ok: true, idToken: j.idToken, refreshToken: j.refreshToken, claims };
}

async function entrarComGoogle(email, sub) {
  const idToken = JSON.stringify({ sub, email, email_verified: true });
  const r = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      postBody: `id_token=${encodeURIComponent(idToken)}&providerId=google.com`,
      requestUri: 'http://localhost',
      returnSecureToken: true,
      returnIdpCredential: true,
    }),
  });
  return r.json();
}

const provedores = async uid => (await auth.getUser(uid)).providerData.map(p => p.providerId).sort();

/** Pessoa de teste: conta no Auth + cadastro em `users`. */
async function pessoa(rotulo, { nome = 'Fulano de Tal', status = 'Ativo', active = true, senhaInicial, disabled = false, comAuthUid = true } = {}) {
  const email = `${rotulo}.${RODADA}@acesso.teste`;
  const conta = await auth.createUser({ email, displayName: nome, disabled, ...(senhaInicial ? { password: senhaInicial } : {}) });
  const id = `acesso-${rotulo}-${RODADA}`;
  await db.collection('users').doc(id).set({
    id, name: nome, email, role: 'Usuario', status, active, regionIds: [], siteIds: [],
    ...(comAuthUid ? { authUid: conta.uid } : {}),
  });
  return { email, uid: conta.uid, id };
}

const emitir = async (p, motivo = 'esqueci') =>
  guardarCodigo(await emitirCodigo({ email: p.email, uid: p.uid, motivo, respeitarLimite: false }));
const errado = certo => (certo[0] === 'A' ? 'B' : 'A') + certo.slice(1);
const intacta = async uid => {
  const u = await auth.getUser(uid);
  return !u.emailVerified && !u.providerData.some(p => p.providerId === 'password');
};

// ── Admin desta rodada (para POST/PATCH/DELETE de users) ─────────────────────────
const SENHA_ADMIN = senha('admin');
const adminEmail = `admin.${RODADA}@acesso.teste`;
const adminConta = await auth.createUser({ email: adminEmail, password: SENHA_ADMIN, emailVerified: true, displayName: 'Admin Acesso' });
await auth.setCustomUserClaims(adminConta.uid, { role: 'admin', appRole: 'Admin' });
await db.collection('users').doc(`acesso-admin-${RODADA}`).set({
  id: `acesso-admin-${RODADA}`, name: 'Admin Acesso', email: adminEmail, authUid: adminConta.uid,
  role: 'Admin', status: 'Ativo', active: true, regionIds: [], siteIds: [],
});
const admin = (await entrar(adminEmail, SENHA_ADMIN)).idToken;
const usersApi = (method, body) => chamar(users, { method, token: admin, body });

// ⚠️ Desde a F3.8 o PATCH resolve `siteIds` contra o catálogo e RECUSA (400) sede que não
// existe. As edições "só das sedes" (T5, T10, Q1, Qleg, T25) precisam de sedes reais para
// chegar às guardas que provam; código único por rodada, para não fechar com outra sede.
const SEDES_DO_TESTE = ['sede-qualquer', 'sede-x', 'sede-q1', 'sede-leg', 'sede-y'];
for (const id of SEDES_DO_TESTE) {
  await db.collection('sites').doc(id).set({ id, code: `${id}-${RODADA}`.toUpperCase(), name: `Sede ${id} ${RODADA}`, active: true });
}

await limparLimites();

// ═════════════════════════════ PEDIR ══════════════════════════════════════════════
// P0 — o cliente antigo (sem `acao`) pede e recebe; o doc nasce certo
const p0 = await pessoa('p0');
enviados = [];
const t0 = Date.now();
const rP0 = await chamar(authPassword, { body: { email: p0.email } });
const docP0 = await docDoCodigo(p0.email);
const codigoP0 = codigoDoMime(enviados[0]);
check('P0 pedir sem `acao` (cliente antigo) → 200 com a mensagem de sempre',
  rP0.status === 200 && rP0.json?.message === SUCESSO_DO_PEDIR, rP0.raw);
check('P0 sai 1 e-mail, para a pessoa', enviados.length === 1 && paraDoMime(enviados[0]) === p0.email, `${enviados.length}`);
check('P0 doc: motivo esqueci, ~1 h, 0 tentativas, uid = authUid',
  docP0?.motivo === 'esqueci' && Math.abs(docP0.expiraEm.toMillis() - (t0 + 3_600_000)) < 120_000 &&
    docP0.tentativas === 0 && docP0.uid === p0.uid && docP0.email === p0.email,
  JSON.stringify({ motivo: docP0?.motivo, tentativas: docP0?.tentativas }));
check('P0 o doc guarda hash, não o código', Boolean(codigoP0) && typeof docP0?.hash === 'string' &&
  docP0.hash !== codigoP0 && !JSON.stringify(docP0).includes(codigoP0));
if (docP0) segredos.add(docP0.hash);
check('P0 o pedir demora pelo menos o piso de tempo', Date.now() - t0 >= 1500, `${Date.now() - t0} ms`);

// P1 — e-mail inexistente: mesma resposta, nada gravado, nada enviado
enviados = [];
const inexistente = `ninguem.${RODADA}@acesso.teste`;
const t1 = Date.now();
const rP1 = await pedir(inexistente);
check('P1 inexistente → corpo idêntico ao de P0', rP1.status === rP0.status && rP1.raw === rP0.raw, rP1.raw);
check('P1 sem doc e sem e-mail', !(await docDoCodigo(inexistente)) && enviados.length === 0);
check('P1 o inexistente também espera o piso', Date.now() - t1 >= 1500, `${Date.now() - t1} ms`);

// P2 — Inativo / active:false
const p2a = await pessoa('p2a', { status: 'Inativo' });
const p2b = await pessoa('p2b', { active: false });
enviados = [];
const rP2a = await pedir(p2a.email);
const rP2b = await pedir(p2b.email);
check('P2 Inativo e active:false → corpo idêntico, sem doc, sem e-mail',
  rP2a.raw === rP0.raw && rP2b.raw === rP0.raw && enviados.length === 0 &&
    !(await docDoCodigo(p2a.email)) && !(await docDoCodigo(p2b.email)));

// P3 — conta do Auth desativada com cadastro Ativo
const p3 = await pessoa('p3', { disabled: true });
enviados = [];
const rP3 = await pedir(p3.email);
check('P3 Auth desativado: pedir não gera nem envia', rP3.raw === rP0.raw && enviados.length === 0 && !(await docDoCodigo(p3.email)));
const codigoP3 = await emitir(p3);
const senhaP3 = senha('p3');
const rP3d = await definir(p3.email, codigoP3, senhaP3);
check('P3 definir com código válido → genérico; a conta não ganha senha',
  generico(rP3d) && (await intacta(p3.uid)) && !(await entrar(p3.email, senhaP3)).ok, rP3d.raw);

// P4 — Host forjado não entra no link do e-mail, com e sem APP_BASE_URL
const p4 = await pessoa('p4');
const hostMau = { host: 'evil.example', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http' };
enviados = [];
await pedir(p4.email, { headers: hostMau });
const linksComBase = hrefs(enviados[0]);
codigoDoMime(enviados[0]);
await limparLimites();
delete process.env.APP_BASE_URL;
await pedir(p4.email, { headers: hostMau });
const linksSemBase = hrefs(enviados[1]);
codigoDoMime(enviados[1]);
process.env.APP_BASE_URL = 'https://serv3.teste';
check('P4 com APP_BASE_URL: o botão leva à URL configurada, nunca ao Host',
  enviados.length === 2 && linksComBase.length > 0 && linksComBase.every(h => h === 'https://serv3.teste/') && !enviados[0].includes('evil.example'),
  JSON.stringify(linksComBase));
check('P4 sem APP_BASE_URL: a constante, nunca o Host',
  linksSemBase.length > 0 && linksSemBase.every(h => h === 'https://serv3.vercel.app/') && !enviados[1].includes('evil.example'),
  JSON.stringify(linksSemBase));

// P5 — modo sombra não desvia a credencial
const p5 = await pessoa('p5');
process.env.EMAIL_MODO = 'sombra';
process.env.EMAIL_SOMBRA_PARA = 'sombra@caixa.teste';
enviados = [];
await pedir(p5.email);
delete process.env.EMAIL_MODO;
delete process.env.EMAIL_SOMBRA_PARA;
const codigoP5 = codigoDoMime(enviados[0]);
check('P5 sombra: o código vai para a pessoa, nenhum MIME para a caixa sombra',
  enviados.length === 1 && paraDoMime(enviados[0]) === p5.email && !enviados.some(m => m.toLowerCase().includes('sombra@caixa.teste')) &&
    !/\[SOMBRA/.test(enviados[0]) && Boolean(codigoP5),
  enviados.map(paraDoMime).join(','));

// P6 — e-mail malformado
const p6 = await pessoa('p6');
enviados = [];
let p6ok = true;
const p6det = [];
for (const ruim of [[p6.email], {}, null, `${p6.email}\r\nBcc: c@z.com`, 42]) {
  const r = await pedir(ruim);
  p6det.push(r.status);
  if (r.status !== 400) p6ok = false;
}
check('P6 array, {}, null, CRLF e número → 400; sem e-mail; sem doc',
  p6ok && enviados.length === 0 && !(await docDoCodigo(p6.email)), p6det.join(','));

// P7 — 6 pedidos do mesmo IP: o 6º é 429
await limparLimites();
const ipP7 = '10.66.6.6';
const cincoP7 = await Promise.all([1, 2, 3, 4, 5].map(i => pedir(`p7-${i}.${RODADA}@acesso.teste`, { ip: ipP7 })));
const sextoP7 = await pedir(`p7-6.${RODADA}@acesso.teste`, { ip: ipP7 });
check('P7 do mesmo IP: 5 passam, o 6º é 429', cincoP7.every(r => r.status === 200) && sextoP7.status === 429,
  `${cincoP7.map(r => r.status).join(',')} → ${sextoP7.status}`);

// P8 — 3 pedidos para a mesma vítima, de IPs diferentes, em menos de 60 s
await limparLimites();
const p8 = await pessoa('p8');
enviados = [];
await pedir(p8.email);
const docP8a = await docDoCodigo(p8.email);
codigoDoMime(enviados[0]);
await pedir(p8.email);
await pedir(p8.email);
const docP8b = await docDoCodigo(p8.email);
check('P8 3 pedidos em < 60 s, IPs diferentes → 1 e-mail; doc inalterado depois do 1º',
  enviados.length === 1 && docP8a && docP8b && docP8a.hash === docP8b.hash && docP8a.criadoEm.isEqual(docP8b.criadoEm),
  `${enviados.length} e-mail(s)`);

// ═════════════════════════════ CONFERIR ═══════════════════════════════════════════
await limparLimites();
// C1 — código errado conta 1
const c1 = await pessoa('c1');
const codigoC1 = await emitir(c1);
const rC1 = await conferir(c1.email, errado(codigoC1));
check('C1 código errado → genérico; tentativas = 1', generico(rC1) && (await docDoCodigo(c1.email))?.tentativas === 1, rC1.raw);

// C2 — todos os motivos de falha respondem igual, byte a byte
const c2inativo = await pessoa('c2i');
const codigoC2i = await emitir(c2inativo);
await db.collection('users').doc(c2inativo.id).update({ status: 'Inativo' });
const c2vencido = await pessoa('c2v');
const codigoC2v = await emitir(c2vencido);
await db.collection('codigosDeAcesso').doc(idDoDoc(c2vencido.email)).update({ expiraEm: Timestamp.fromMillis(Date.now() - 1000) });
const c2esgotado = await pessoa('c2e');
const codigoC2e = await emitir(c2esgotado);
for (let i = 0; i < 5; i += 1) await conferir(c2esgotado.email, errado(codigoC2e));
const c2sem = await pessoa('c2s');
const respostasC2 = {
  inexistente: await conferir(`fantasma.${RODADA}@acesso.teste`, 'K7M4QP92X'),
  inativo: await conferir(c2inativo.email, codigoC2i),
  errado: await conferir(c1.email, errado(codigoC1)),
  vencido: await conferir(c2vencido.email, codigoC2v),
  esgotado: await conferir(c2esgotado.email, codigoC2e),
  semCodigo: await conferir(c2sem.email, 'K7M4QP92X'),
  definirErrado: await definir(c1.email, errado(codigoC1), senha('c2')),
};
check('C2 inexistente, inativo, errado, vencido, esgotado, sem código (e o definir): mesmo status e mesmo JSON',
  Object.values(respostasC2).every(generico),
  Object.entries(respostasC2).filter(([, r]) => !generico(r)).map(([k, r]) => `${k}:${r.status}`).join(' '));

// C3 — 5 erros e depois o certo
const c3 = await pessoa('c3');
const codigoC3 = await emitir(c3);
for (let i = 0; i < 4; i += 1) await conferir(c3.email, errado(codigoC3));
const depoisDe4 = await docDoCodigo(c3.email);
await conferir(c3.email, errado(codigoC3));
const depoisDe5 = await docDoCodigo(c3.email);
const rC3 = await conferir(c3.email, codigoC3);
check('C3 4 erros: doc com 4; 5º erro: doc apagado; o certo depois falha',
  depoisDe4?.tentativas === 4 && depoisDe5 === null && generico(rC3), `${depoisDe4?.tentativas}`);

// C4 — 3 erros no conferir + 2 no definir somam no mesmo contador
const c4 = await pessoa('c4');
const codigoC4 = await emitir(c4);
for (let i = 0; i < 3; i += 1) await conferir(c4.email, errado(codigoC4));
for (let i = 0; i < 2; i += 1) await definir(c4.email, errado(codigoC4), senha(`c4-${i}`));
const docC4 = await docDoCodigo(c4.email);
const senhaC4 = senha('c4-certa');
const rC4 = await definir(c4.email, codigoC4, senhaC4);
check('C4 3 + 2 erros → doc apagado; o certo falha; Auth inalterado',
  docC4 === null && generico(rC4) && (await intacta(c4.uid)) && !(await entrar(c4.email, senhaC4)).ok);

// C5 — vencido
const c5 = await pessoa('c5');
let codigoC5 = await emitir(c5);
await db.collection('codigosDeAcesso').doc(idDoDoc(c5.email)).update({ expiraEm: Timestamp.fromMillis(Date.now() - 1000) });
const rC5d = await definir(c5.email, codigoC5, senha('c5'));
codigoC5 = await emitir(c5);
await db.collection('codigosDeAcesso').doc(idDoDoc(c5.email)).update({ expiraEm: Timestamp.fromMillis(Date.now() - 1000) });
const rC5c = await conferir(c5.email, codigoC5);
check('C5 vencido: conferir e definir falham; Auth inalterado', generico(rC5d) && generico(rC5c) && (await intacta(c5.uid)));

// C6 — expiraEm ausente ou em texto
const c6 = await pessoa('c6');
let codigoC6 = await emitir(c6);
await db.collection('codigosDeAcesso').doc(idDoDoc(c6.email)).update({ expiraEm: FieldValue.delete() });
const rC6a = await conferir(c6.email, codigoC6);
codigoC6 = await emitir(c6);
await db.collection('codigosDeAcesso').doc(idDoDoc(c6.email)).update({ expiraEm: '2099-01-01T00:00:00Z' });
const rC6b = await definir(c6.email, codigoC6, senha('c6'));
check('C6 expiraEm ausente ou string → falha; Auth inalterado', generico(rC6a) && generico(rC6b) && (await intacta(c6.uid)));

// C7 — o código novo mata o velho
await limparLimites();
const c7 = await pessoa('c7');
enviados = [];
await pedir(c7.email);
await limparLimites();
await pedir(c7.email);
const codigoC7a = codigoDoMime(enviados[0]);
const codigoC7b = codigoDoMime(enviados[1]);
const rC7a = await conferir(c7.email, codigoC7a);
const rC7b = await conferir(c7.email, codigoC7b);
check('C7 dois pedidos: o 1º código falha, o 2º funciona',
  enviados.length === 2 && codigoC7a !== codigoC7b && generico(rC7a) && rC7b.status === 200 && rC7b.json?.ok === true,
  `${rC7a.status}/${rC7b.status}`);

// C8 — malformado não conta tentativa e não dá 500
const c8 = await pessoa('c8');
const codigoC8 = await emitir(c8);
const malformados = [codigoC8.slice(0, 8), 'O0I1O0I1O', 123456789, { $gt: '' }, null, [codigoC8]];
const rC8 = [];
for (const m of malformados) {
  rC8.push(await conferir(c8.email, m));
  rC8.push(await definir(c8.email, m, senha('c8')));
}
check('C8 malformado (8 chars, O0I1, número, {$gt}, null, array) → genérico, sem 500',
  rC8.every(generico), rC8.map(r => r.status).join(','));
check('C8 tentativas inalteradas', (await docDoCodigo(c8.email))?.tentativas === 0);

// ═════════════════════════════ DEFINIR ════════════════════════════════════════════
// D1 — senha fraca não toca no código
const d1 = await pessoa('d1');
const codigoD1 = await emitir(d1);
const docD1antes = await docDoCodigo(d1.email);
const rD1 = [
  await definir(d1.email, codigoD1, '1234567'),
  await definir(d1.email, codigoD1, '12345678'),
  await definir(d1.email, codigoD1, formatarCodigo(codigoD1)),
  await definir(d1.email, codigoD1, codigoD1),
];
const docD1depois = await docDoCodigo(d1.email);
check('D1 curta, óbvia e igual ao código → 400 com o motivo',
  rD1.every(r => r.status === 400 && typeof r.json?.error === 'string' && r.json.error !== MENSAGEM_GENERICA),
  rD1.map(r => r.json?.error).join(' | '));
check('D1 o doc fica intacto e a conta também',
  docD1depois?.hash === docD1antes?.hash && docD1depois?.tentativas === 0 && (await intacta(d1.uid)));

// D2 — o mesmo código duas vezes
const d2 = await pessoa('d2');
const codigoD2 = await emitir(d2);
const senhaD2a = senha('d2a');
const senhaD2b = senha('d2b');
const rD2a = await definir(d2.email, codigoD2, senhaD2a);
const rD2b = await definir(d2.email, codigoD2, senhaD2b);
check('D2 o 2º definir falha; vale a senha do 1º',
  rD2a.status === 200 && generico(rD2b) && (await entrar(d2.email, senhaD2a)).ok && !(await entrar(d2.email, senhaD2b)).ok,
  `${rD2a.status}/${rD2b.status}`);

// D3 — pedir, PATCH para Inativo, definir
await limparLimites();
const d3 = await pessoa('d3');
enviados = [];
await pedir(d3.email);
const codigoD3 = codigoDoMime(enviados[0]);
const rD3p = await usersApi('PATCH', { id: d3.id, updates: { name: 'Fulano de Tal', email: d3.email, role: 'Usuario', status: 'Inativo' } });
const docD3 = await docDoCodigo(d3.email);
const rD3 = await definir(d3.email, codigoD3, senha('d3'));
check('D3 PATCH para Inativo apaga o código; o definir falha',
  Boolean(codigoD3) && rD3p.status === 200 && docD3 === null && generico(rD3) && (await intacta(d3.uid)), `PATCH ${rD3p.status}`);

// ═════════════════════ CONTA DE LOGIN DO CADASTRO (T1–T27, 03/12/2026) ═════════════════
// Regra única (desenho + parecer do `seguranca`): a conta de login só é mantida quando o
// dono dela é comprovadamente o do cadastro — a do `authUid` E com o e-mail do cadastro.
// Na dúvida, a conta duvidosa é neutralizada e apagada, nasce uma conta nova sem senha e
// o convite vai para o e-mail do cadastro. Os casos D4*/A1/B4/P1, escritos quando a
// correção mantinha o MESMO uid, foram reescritos para a regra nova sem perder o que
// provavam (a credencial do e-mail antigo não entra; o convite vai para o certo@).
const contaOuNull = async uid => {
  if (!uid) return null;
  try { return await auth.getUser(uid); } catch (e) { if (e?.code === 'auth/user-not-found') return null; throw e; }
};
const contaDoEmail = async email => {
  try { return await auth.getUserByEmail(email); } catch (e) { if (e?.code === 'auth/user-not-found') return null; throw e; }
};
const dadosDe = async id => (await db.collection('users').doc(id).get()).data() || null;
const getUsers = token => (token ? chamar(users, { method: 'GET', token }) : Promise.resolve({ status: 0 }));
const auditoriasDe = async id => (await db.collection('auditLogs').where('entityId', '==', id).get()).docs.map(d => d.data());
const gestorNovo = (email, extra = {}) => usersApi('POST', { user: { name: 'Fulano de Tal', email, role: 'Gestor', status: 'Ativo', ...extra } });
const trocar = (id, email, extra = {}) =>
  usersApi('PATCH', { id, updates: { name: 'Fulano de Tal', email, role: 'Gestor', status: 'Ativo', ...extra } });
const signUp = async (email, password) => (await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, returnSecureToken: true }),
})).json();
const MSG_C5 = nome => `Esse e-mail já é do cadastro ${nome}. Nada foi alterado: o acesso atual deste cadastro continua como está.`;
const MSG_PROPRIO = 'Peça a outro Admin para trocar o seu e-mail.';

/**
 * ⚠️ DUBLÊ DO `verifyIdToken` COMO EM PRODUÇÃO. O emulador SEMPRE confere revogação e
 * conta desativada/apagada (firebase-admin/lib/auth/base-auth.js); produção não
 * (`authz.js`, F11). Sem o dublê, um token antigo dá 401 aqui e o teste "passa" sem
 * provar que o 403 vem do cadastro. O dublê só decodifica o JWT do emulador.
 */
const verifyOriginal = auth.verifyIdToken.bind(auth);
async function comoProducao(fn) {
  auth.verifyIdToken = async token => {
    const p = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    return { ...p, uid: p.sub };
  };
  try { return await fn(); } finally { auth.verifyIdToken = verifyOriginal; }
}

// D4 (T21) — convite para o endereço errado, corrigido pelo PATCH
const erradoD4 = `errado.${RODADA}@acesso.teste`;
const certoD4 = `certo.${RODADA}@acesso.teste`;
enviados = [];
const rD4post = await usersApi('POST', { user: { name: 'Fulano de Tal', email: erradoD4, role: 'Usuario', status: 'Ativo' } });
const codigoD4 = codigoDoMime(enviados[0]);
const uidD4 = rD4post.json?.authUid;
// ⚠️ ESPIÃO, NÃO `validSince`. O emulador carimba o `tokensValidAfterTime` sozinho na
// troca de e-mail: medido em 02/12/2026, o check pelo `validSince` passava com o
// `revokeRefreshTokens` removido do users.js. A instância do Auth é a mesma do handler.
const revogados = [];
const revogarOriginal = auth.revokeRefreshTokens.bind(auth);
auth.revokeRefreshTokens = async uid => { revogados.push(uid); return revogarOriginal(uid); };
const rD4patch = await usersApi('PATCH', { id: rD4post.json?.id, updates: { name: 'Fulano de Tal', email: certoD4, role: 'Usuario', status: 'Ativo' } });
auth.revokeRefreshTokens = revogarOriginal;
check('D4 a troca de e-mail revoga as sessões da conta antiga', revogados.includes(uidD4), JSON.stringify(revogados));
const docD4antigo = await docDoCodigo(erradoD4);
const senhaD4a = senha('d4a');
const senhaD4b = senha('d4b');
const rD4a = await definir(erradoD4, codigoD4, senhaD4a);
const rD4b = await definir(certoD4, codigoD4, senhaD4b);
const uidD4novo = rD4patch.json?.authUid;
const contaD4 = await contaOuNull(uidD4novo);
check('D4 o convite saiu para o errado@ (sanidade)', rD4post.status === 200 && Boolean(codigoD4) && paraDoMime(enviados[0]) === erradoD4);
check('D4 PATCH de e-mail apaga o doc antigo', rD4patch.status === 200 && docD4antigo === null, `PATCH ${rD4patch.status}`);
check('D4 (T21) o código do errado@ falha nos dois e-mails; a conta nova do certo@ nasce sem senha e sem verificação; ninguém entra',
  generico(rD4a) && generico(rD4b) && contaD4?.email === certoD4 && uidD4novo !== uidD4 && (await intacta(uidD4novo)) &&
    !(await entrar(certoD4, senhaD4a)).ok && !(await entrar(certoD4, senhaD4b)).ok && !(await entrar(erradoD4, senhaD4a)).ok,
  JSON.stringify({ patch: rD4patch.status, mesmoUid: uidD4novo === uidD4 }));
codigoDoMime(enviados[1]);
check('D4 o PATCH manda convite novo para o certo@ (R1)',
  rD4patch.json?.passwordEmailSent === true && enviados.length === 2 && paraDoMime(enviados[1]) === certoD4, JSON.stringify(rD4patch.json));

// D4b (T22, sequencial) — o colega do errado@ já criou a senha quando o Admin corrige o e-mail
const erradoD4b = `errado2.${RODADA}@acesso.teste`;
const certoD4b = `certo2.${RODADA}@acesso.teste`;
enviados = [];
const rD4bPost = await usersApi('POST', { user: { name: 'Fulano de Tal', email: erradoD4b, role: 'Usuario', status: 'Ativo' } });
const codigoD4bVelho = codigoDoMime(enviados[0]);
const senhaDoColega = senha('colega');
const rD4bColega = await definir(erradoD4b, codigoD4bVelho, senhaDoColega);
enviados = [];
const rD4bPatch = await usersApi('PATCH', { id: rD4bPost.json?.id, updates: { name: 'Fulano de Tal', email: certoD4b, role: 'Usuario', status: 'Ativo' } });
const uidD4bNovo = rD4bPatch.json?.authUid;
const contaD4b = await contaOuNull(uidD4bNovo);
const codigoD4bNovo = codigoDoMime(enviados[0]);
check('D4b sanidade: o colega criou a senha no errado@', rD4bColega.status === 200, rD4bColega.raw);
check('D4b (T22) a conta onde a senha caiu foi apagada; a senha do colega não entra em nenhum dos dois e-mails',
  rD4bPatch.status === 200 && (await contaOuNull(rD4bPost.json?.authUid)) === null && Boolean(uidD4bNovo) && uidD4bNovo !== rD4bPost.json?.authUid &&
    !(await entrar(certoD4b, senhaDoColega)).ok && !(await entrar(erradoD4b, senhaDoColega)).ok,
  JSON.stringify({ patch: rD4bPatch.status, mesmoUid: uidD4bNovo === rD4bPost.json?.authUid }));
check('D4b a conta nova do certo@ nasce sem verificação', contaD4b?.email === certoD4b && contaD4b?.emailVerified === false);
check('D4b sai código NOVO para o certo@ e ele funciona',
  enviados.length === 1 && paraDoMime(enviados[0]) === certoD4b && Boolean(codigoD4bNovo) && codigoD4bNovo !== codigoD4bVelho &&
    rD4bPatch.json?.passwordEmailSent === true && (await definir(certoD4b, codigoD4bNovo, senha('d4b-certo'))).status === 200,
  JSON.stringify(rD4bPatch.json));

// T22 (concorrente) — o `definir` do errado@ e a troca saem juntos: em qualquer ordem, o
// errado@ não entra (a senha cai na conta antiga, que é apagada, ou o código já sumiu).
const erradoT22 = `errado22.${RODADA}@acesso.teste`;
const certoT22 = `certo22.${RODADA}@acesso.teste`;
enviados = [];
const rT22Post = await gestorNovo(erradoT22);
const codigoT22 = codigoDoMime(enviados[0]);
const senhaT22 = senha('t22');
enviados = [];
const [rT22Def, rT22Patch] = await Promise.all([definir(erradoT22, codigoT22, senhaT22), trocar(rT22Post.json?.id, certoT22)]);
codigoDoMime(enviados[0]);
check('T22 definir do errado@ junto com a troca: a troca conclui e a senha não entra em nenhum e-mail',
  rT22Patch.status === 200 && (await contaOuNull(rT22Post.json?.authUid)) === null &&
    !(await entrar(erradoT22, senhaT22)).ok && !(await entrar(certoT22, senhaT22)).ok,
  JSON.stringify({ definir: rT22Def.status, patch: rT22Patch.status }));

// D4c — o POST com `id` de cadastro existente NÃO troca o e-mail (decisão do Chefe,
// 03/12): o POST só cria. A troca é do PATCH (D4/D4b). 409, nada tocado.
const erradoD4c = `errado3.${RODADA}@acesso.teste`;
const certoD4c = `certo3.${RODADA}@acesso.teste`;
enviados = [];
const rD4cPost = await usersApi('POST', { user: { name: 'Fulano de Tal', email: erradoD4c, role: 'Usuario', status: 'Ativo' } });
const senhaDoColegaC = senha('colega-c');
await definir(erradoD4c, codigoDoMime(enviados[0]), senhaDoColegaC);
enviados = [];
const rD4cRepost = await usersApi('POST', { user: { id: rD4cPost.json?.id, name: 'Fulano de Tal', email: certoD4c, role: 'Usuario', status: 'Ativo' } });
const docD4c = await dadosDe(rD4cPost.json?.id);
check('D4c POST com id existente → 409 com a mensagem; cadastro, conta e senha intactos; nada para o certo@',
  rD4cRepost.status === 409 &&
    rD4cRepost.json?.error === `Já existe um cadastro com o identificador ${rD4cPost.json?.id} (Fulano de Tal). Para mudar o e-mail dele, edite o cadastro.` &&
    docD4c?.email === erradoD4c && docD4c?.authUid === rD4cPost.json?.authUid && Boolean(await contaOuNull(rD4cPost.json?.authUid)) &&
    (await entrar(erradoD4c, senhaDoColegaC)).ok && (await contaDoEmail(certoD4c)) === null && enviados.length === 0,
  `${rD4cRepost.status} ${rD4cRepost.raw}`);

// J — a colisão de id que a tela gerava: `joao@b` com o cadastro `joao` (de `joao@a`) já
// existente. A tela antiga mandava id = parte local do e-mail, e o POST virava troca do
// e-mail do OUTRO cadastro. Agora o servidor gera o id do cadastro novo; com o id do
// outro no corpo (tela antiga em cache), 409.
const idJoao = `joao${RODADA}`;
const joaoA = `${idJoao}@a.acesso.teste`;
const joaoB = `${idJoao}@b.acesso.teste`;
const senhaJoao = senha('joao-a');
const contaJoaoA = await auth.createUser({ email: joaoA, password: senhaJoao, displayName: 'João A' });
await db.collection('users').doc(idJoao).set({
  id: idJoao, name: 'João A', email: joaoA, authUid: contaJoaoA.uid, role: 'Gestor', status: 'Ativo', active: true, regionIds: [], siteIds: [],
});
const joaoIntacto = async () => {
  const d = await dadosDe(idJoao);
  return d?.email === joaoA && d?.authUid === contaJoaoA.uid && d?.name === 'João A' && d?.role === 'Gestor' &&
    (await contaOuNull(contaJoaoA.uid))?.email === joaoA && (await entrar(joaoA, senhaJoao)).ok;
};
enviados = [];
const rJoaoComId = await usersApi('POST', { user: { id: idJoao, name: 'João B', email: joaoB, role: 'Usuario', status: 'Ativo' } });
check('J POST do joao@b com o id do joao@a (tela antiga) → 409; joao@a intacto e entrando; nada criado',
  rJoaoComId.status === 409 && rJoaoComId.json?.error === `Já existe um cadastro com o identificador ${idJoao} (João A). Para mudar o e-mail dele, edite o cadastro.` &&
    (await joaoIntacto()) && (await contaDoEmail(joaoB)) === null && enviados.length === 0,
  `${rJoaoComId.status} ${rJoaoComId.raw}`);
const rJoao = await usersApi('POST', { user: { name: 'João B', email: joaoB, role: 'Usuario', status: 'Ativo' } });
codigoDoMime(enviados[0]);
check('J POST do joao@b sem id (tela nova) → 200 com OUTRO id; joao@a intacto e entrando',
  rJoao.status === 200 && Boolean(rJoao.json?.id) && rJoao.json.id !== idJoao && (await dadosDe(rJoao.json.id))?.email === joaoB &&
    (await contaDoEmail(joaoB))?.uid === rJoao.json?.authUid && (await joaoIntacto()),
  `${rJoao.status} ${rJoao.raw}`);

// T3 (A1) — o dono do errado@ entrou com GOOGLE e com senha antes da correção.
const erradoT3 = `errado4.${RODADA}@acesso.teste`;
const certoT3 = `certo4.${RODADA}@acesso.teste`;
const subT3 = `google-sub-t3-${RODADA}`;
enviados = [];
const rT3Post = await gestorNovo(erradoT3);
const uidT3 = rT3Post.json?.authUid;
const idT3 = rT3Post.json?.id;
const gT3Antes = await entrarComGoogle(erradoT3, subT3);
const senhaT3 = senha('t3');
const rT3Senha = await definir(erradoT3, codigoDoMime(enviados[0]), senhaT3);
const tokenT3Antigo = gT3Antes.idToken;
const getT3AntesProd = await comoProducao(() => getUsers(tokenT3Antigo));
check('T3 sanidade: errado@ entra com Google e com senha no uid do cadastro; o token dele dá 200 (dublê de produção)',
  rT3Post.status === 200 && gT3Antes.localId === uidT3 && rT3Senha.status === 200 && (await entrar(erradoT3, senhaT3)).ok && getT3AntesProd.status === 200,
  JSON.stringify({ google: gT3Antes.localId === uidT3, senha: rT3Senha.status, get: getT3AntesProd.status }));
enviados = [];
const rT3Patch = await trocar(idT3, certoT3);
codigoDoMime(enviados[0]);
const uidT3Novo = rT3Patch.json?.authUid;
const gT3Depois = await entrarComGoogle(erradoT3, subT3);
const getT3 = await getUsers(gT3Depois.idToken);
const senhaT3Depois = await entrar(erradoT3, senhaT3);
check('T3 (A1) uid novo no cadastro; o antigo não existe mais',
  rT3Patch.status === 200 && Boolean(uidT3Novo) && uidT3Novo !== uidT3 && (await contaOuNull(uidT3)) === null && (await dadosDe(idT3))?.authUid === uidT3Novo,
  JSON.stringify({ patch: rT3Patch.status, mesmoUid: uidT3Novo === uidT3 }));
check('T3 (A1) Google do errado@ cai em outro uid → 403; a senha do errado@ não entra',
  Boolean(gT3Depois.localId) && gT3Depois.localId !== uidT3 && gT3Depois.localId !== uidT3Novo && getT3.status === 403 && !senhaT3Depois.ok,
  JSON.stringify({ get: getT3.status, senha: senhaT3Depois.erro }));
// 17/12: a recusa diz com QUAL e-mail a pessoa entrou (o do token dela) e o que fazer.
check('T3 o 403 diz o e-mail com que ele entrou e o que fazer',
  getT3.json?.error === `Você entrou como ${erradoT3}, que não tem acesso liberado no Serv3. Entre com o e-mail cadastrado ou peça o cadastro ao administrador.`,
  JSON.stringify(getT3.json));
check('T3 o convite novo sai para o certo@',
  rT3Patch.json?.passwordEmailSent === true && enviados.length === 1 && paraDoMime(enviados[0]) === certoT3, JSON.stringify(rT3Patch.json));

// T12 — o ID token do errado@ emitido ANTES da troca, numa API que não confere revogação
const getT12 = await comoProducao(() => getUsers(tokenT3Antigo));
check('T12 token antigo do errado@ na API sem checkRevoked → 403', getT12.status === 403, `${getT12.status}`);

// T5 (C4b) — depois da troca, uma edição inocente (só as sedes) não devolve o acesso
const rT5 = await trocar(idT3, certoT3, { siteIds: ['sede-qualquer'] });
const gT5 = await entrarComGoogle(erradoT3, subT3);
const getT5 = await getUsers(gT5.idToken);
check('T5 (C4b) editar só as sedes depois da troca: o errado@ continua fora; o uid do cadastro não muda',
  rT5.status === 200 && rT5.json?.authUid === uidT3Novo && (await dadosDe(idT3))?.authUid === uidT3Novo &&
    gT5.localId !== uidT3Novo && getT5.status === 403,
  JSON.stringify({ patch: rT5.status, uid: rT5.json?.authUid === uidT3Novo, get: getT5.status }));

// T13 — o token antigo do errado@, e depois um cadastro NOVO com o errado@ (outra pessoa)
enviados = [];
// Sem `id`: o servidor gera o dele (antes a parte local do errado@ caía no id do cadastro do T3).
const rT13 = await usersApi('POST', { user: { name: 'Outra Pessoa', email: erradoT3, role: 'Usuario', status: 'Ativo' } });
codigoDoMime(enviados[0]);
const getT13 = await comoProducao(() => getUsers(tokenT3Antigo));
const docT3DepoisT13 = await dadosDe(idT3);
check('T13 cadastro novo com o errado@ (outro id; o do T3 intacto): o token antigo dele continua 403',
  rT13.status === 200 && rT13.json?.id !== idT3 && rT13.json?.authUid !== uidT3 && getT13.status === 403 &&
    docT3DepoisT13?.email === certoT3 && docT3DepoisT13?.authUid === uidT3Novo,
  `${rT13.status} GET ${getT13.status} id=${rT13.json?.id === idT3 ? 'o do T3' : 'outro'}`);

// D4e — o Google vinculado à conta antiga é do e-mail NOVO: o dono certo entra no uid novo
const erradoD4e = `errado5.${RODADA}@acesso.teste`;
const certoD4e = `certo5.${RODADA}@acesso.teste`;
const subCertoD4e = `google-sub-d4e-${RODADA}`;
const rD4ePost = await usersApi('POST', { user: { name: 'Fulano de Tal', email: erradoD4e, role: 'Usuario', status: 'Ativo' } });
const uidD4e = rD4ePost.json?.authUid;
await auth.updateUser(uidD4e, { providerToLink: { providerId: 'google.com', uid: subCertoD4e, email: certoD4e } });
enviados = [];
const rD4ePatch = await usersApi('PATCH', { id: rD4ePost.json?.id, updates: { name: 'Fulano de Tal', email: certoD4e, role: 'Usuario', status: 'Ativo' } });
codigoDoMime(enviados[0]);
const gD4e = await entrarComGoogle(certoD4e, subCertoD4e);
const getD4e = await getUsers(gD4e.idToken);
check('D4e o Google do certo@ entra no uid NOVO do cadastro depois da correção (GET 200)',
  rD4ePatch.status === 200 && Boolean(rD4ePatch.json?.authUid) && gD4e.localId === rD4ePatch.json.authUid && getD4e.status === 200,
  JSON.stringify({ patch: rD4ePatch.status, mesmoUid: gD4e.localId === rD4ePatch.json?.authUid, get: getD4e.status, erro: gD4e.error?.message }));

// T4 (B4) — a pessoa certa já tinha entrado com Google ANTES da correção (conta solta)
const erradoT4 = `errado6.${RODADA}@acesso.teste`;
const certoT4 = `certo6.${RODADA}@acesso.teste`;
const subErradoT4 = `google-sub-t4-errado-${RODADA}`;
const subCertoT4 = `google-sub-t4-certo-${RODADA}`;
enviados = [];
const rT4Post = await gestorNovo(erradoT4);
const uidT4 = rT4Post.json?.authUid;
const idT4 = rT4Post.json?.id;
await entrarComGoogle(erradoT4, subErradoT4);
const gT4Solta = await entrarComGoogle(certoT4, subCertoT4);
check('T4 sanidade: certo@ numa conta solta, fora do cadastro',
  rT4Post.status === 200 && Boolean(gT4Solta.localId) && gT4Solta.localId !== uidT4);
// Espião de ORDEM: a solta tem que sair ANTES do createUser, senão ele falha com
// `email-already-exists` (o furo que o `seguranca` achou no desenho).
const ordemT4 = [];
const deleteOriginal = auth.deleteUser.bind(auth);
const createOriginal = auth.createUser.bind(auth);
auth.deleteUser = async uid => { ordemT4.push(`apaga:${uid}`); return deleteOriginal(uid); };
auth.createUser = async props => { ordemT4.push(`cria:${props?.email}`); return createOriginal(props); };
enviados = [];
const rT4 = await trocar(idT4, certoT4).finally(() => { auth.deleteUser = deleteOriginal; auth.createUser = createOriginal; });
codigoDoMime(enviados[0]);
const uidT4Novo = rT4.json?.authUid;
const gT4Certo = await entrarComGoogle(certoT4, subCertoT4);
const getT4 = await getUsers(gT4Certo.idToken);
const iApaga = ordemT4.indexOf(`apaga:${gT4Solta.localId}`);
const iCria = ordemT4.indexOf(`cria:${certoT4}`);
check('T4 (B4) 200; a conta solta é apagada ANTES de criar a nova',
  rT4.status === 200 && iApaga >= 0 && iCria > iApaga, `${rT4.status} ${JSON.stringify(ordemT4.map(o => o.replace(RODADA, '')))}`);
check('T4 uma conta só para o certo@, a do cadastro; a solta e a antiga não existem',
  (await contaDoEmail(certoT4))?.uid === uidT4Novo && (await dadosDe(idT4))?.authUid === uidT4Novo &&
    (await contaOuNull(gT4Solta.localId)) === null && (await contaOuNull(uidT4)) === null);
check('T4 o Google do certo@ entra no uid do cadastro (GET 200); o convite vai para o certo@',
  gT4Certo.localId === uidT4Novo && getT4.status === 200 && rT4.json?.passwordEmailSent === true && enviados.length === 1 && paraDoMime(enviados[0]) === certoT4,
  JSON.stringify({ mesmoUid: gT4Certo.localId === uidT4Novo, get: getT4.status, erro: gT4Certo.error?.message }));
const audT4 = await auditoriasDe(idT4);
const soltaT4 = audT4.filter(a => a.action === 'users.conta-solta.apagada');
check('T4 a conta solta apagada fica na auditoria com o uid, sem e-mail',
  soltaT4.length === 1 && soltaT4[0].metadata?.uid === gT4Solta.localId && !JSON.stringify(soltaT4[0]).includes(certoT4),
  JSON.stringify(soltaT4.map(a => a.metadata)));

// T27 — a auditoria da troca liga o uid antigo ao novo (M7)
const updT4 = audT4.filter(a => a.action === 'users.update');
check('T27 a auditoria users.update da troca grava authUidAntes e authUidDepois',
  updT4.length === 1 && updT4[0].metadata?.authUidAntes === uidT4 && updT4[0].metadata?.authUidDepois === uidT4Novo,
  JSON.stringify(updT4.map(a => a.metadata)));

// T1 (P1) — pré-cadastro: alguém cria pelo `accounts:signUp` público uma conta de SENHA
// com o e-mail do futuro Gestor.
const alvoT1 = `p1.${RODADA}@acesso.teste`;
const senhaAtacante = senha('atacante-p1');
const suT1 = await signUp(alvoT1, senhaAtacante);
enviados = [];
const rT1 = await usersApi('POST', { user: { name: 'Novo Gestor', email: alvoT1, role: 'Gestor', status: 'Ativo' } });
const codigoT1 = codigoDoMime(enviados[0]);
const entT1 = await entrar(alvoT1, senhaAtacante);
const getT1 = await comoProducao(() => getUsers(suT1.idToken));
check('T1 sanidade: o signUp público criou a conta do atacante', Boolean(suT1.localId), JSON.stringify(suT1.error || {}));
check('T1 (P1) a conta do atacante foi apagada; o cadastro tem outro uid; a senha dele falha',
  rT1.status === 200 && Boolean(rT1.json?.authUid) && rT1.json.authUid !== suT1.localId && (await contaOuNull(suT1.localId)) === null && !entT1.ok,
  JSON.stringify({ post: rT1.status, mesmaConta: rT1.json?.authUid === suT1.localId, entrar: entT1.erro }));
check('T1 o token do atacante emitido antes, numa API sem checkRevoked → 403', getT1.status === 403, `${getT1.status}`);
check('T1 o convite sai para o dono do e-mail e o código dele funciona',
  rT1.json?.passwordEmailSent === true && enviados.length === 1 && paraDoMime(enviados[0]) === alvoT1 &&
    (await definir(alvoT1, codigoT1, senha('p1-dono'))).status === 200,
  JSON.stringify(rT1.json));

// T2 — o dono REAL já tinha uma conta solta pelo Google antes de ser cadastrado
const emailT2 = `t2.${RODADA}@acesso.teste`;
const subT2 = `google-sub-t2-${RODADA}`;
const gT2Antes = await entrarComGoogle(emailT2, subT2);
enviados = [];
const rT2 = await gestorNovo(emailT2);
codigoDoMime(enviados[0]);
const gT2 = await entrarComGoogle(emailT2, subT2);
const getT2 = await getUsers(gT2.idToken);
check('T2 dono com conta Google solta: POST 200 com convite; a solta sai; o Google dele cai no authUid do cadastro (GET 200)',
  rT2.status === 200 && rT2.json?.passwordEmailSent === true && Boolean(gT2Antes.localId) && rT2.json?.authUid !== gT2Antes.localId &&
    (await contaOuNull(gT2Antes.localId)) === null && gT2.localId === rT2.json?.authUid && getT2.status === 200,
  JSON.stringify({ post: rT2.status, mesmoUid: gT2.localId === rT2.json?.authUid, get: getT2.status, erro: gT2.error?.message }));

// T6/T7/T8 (C5) — o Admin digita o e-mail de um COLEGA no cadastro de outra pessoa
const senhaT6a = senha('t6a');
const senhaT6b = senha('t6b');
const t6a = await pessoa('t6a', { senhaInicial: senhaT6a });
const t6b = await pessoa('t6b', { nome: 'Beltrano Colega', senhaInicial: senhaT6b });
const t8b = await pessoa('t8b', { nome: 'Ciclano Antigo' });
// Dado antigo gravado com maiúscula (antes do normalizeUser).
await db.collection('users').doc(t8b.id).update({ email: `T8B.${RODADA}@Acesso.Teste` });
const validoAntes = async uid => (await auth.getUser(uid)).tokensValidAfterTime;
const [vA, vB] = [await validoAntes(t6a.uid), await validoAntes(t6b.uid)];
enviados = [];
const pedeA = email => usersApi('PATCH', { id: t6a.id, updates: { name: 'Fulano de Tal', email, role: 'Usuario', status: 'Ativo' } });
const rT6 = await pedeA(t6b.email);
const rT7 = await pedeA(`  ${t6b.email.toUpperCase()} `);
const rT8 = await pedeA(t8b.email);
const docT6a = await dadosDe(t6a.id);
check('T6 (C5) e-mail de outro cadastro → 409 com a mensagem combinada',
  rT6.status === 409 && rT6.json?.error === MSG_C5('Beltrano Colega'), `${rT6.status} ${rT6.raw}`);
check('T6 nenhuma conta tocada: A e B continuam entrando; sessões não revogadas; cadastro A intacto; nenhum e-mail',
  (await entrar(t6a.email, senhaT6a)).ok && (await entrar(t6b.email, senhaT6b)).ok &&
    (await auth.getUser(t6a.uid)).disabled === false && (await validoAntes(t6a.uid)) === vA && (await validoAntes(t6b.uid)) === vB &&
    docT6a?.email === t6a.email && docT6a?.authUid === t6a.uid && enviados.length === 0);
check('T7 C5 com caixa e espaço → 409', rT7.status === 409 && rT7.json?.error === MSG_C5('Beltrano Colega'), `${rT7.status}`);
check('T8 C5 contra dado antigo com maiúscula → 409', rT8.status === 409 && rT8.json?.error === MSG_C5('Ciclano Antigo'), `${rT8.status} ${rT8.raw}`);

// T9 — mesmo e-mail, sem troca: nada de conta nova nem convite
const senhaT9 = senha('t9');
const t9 = await pessoa('t9', { senhaInicial: senhaT9 });
enviados = [];
// (Era "POST com id"; o POST não edita mais, então os dois salvamentos são PATCH.)
const rT9igual = await usersApi('PATCH', { id: t9.id, updates: { name: 'Fulano de Tal', email: t9.email, role: 'Usuario', status: 'Ativo' } });
const rT9patch = await usersApi('PATCH', { id: t9.id, updates: { name: 'Fulano de Tal', email: t9.email.toUpperCase(), role: 'Usuario', status: 'Ativo' } });
check('T9 mesmo e-mail (PATCH igual; PATCH só com outra caixa): 200, mesmo uid, a senha vale, sem convite',
  rT9igual.status === 200 && rT9patch.status === 200 && rT9igual.json?.authUid === t9.uid && rT9patch.json?.authUid === t9.uid &&
    (await entrar(t9.email, senhaT9)).ok && enviados.length === 0 && rT9igual.json?.passwordEmailSent !== true && rT9patch.json?.passwordEmailSent !== true,
  JSON.stringify({ igual: rT9igual.json, caixa: rT9patch.status, enviados: enviados.length }));

// T10 — edição de nome, sedes e papel
const senhaT10 = senha('t10');
const t10 = await pessoa('t10', { senhaInicial: senhaT10 });
const sessaoT10 = await entrar(t10.email, senhaT10);
const rT10 = await usersApi('PATCH', { id: t10.id, updates: { name: 'Fulano Renomeado', email: t10.email, role: 'Gestor', status: 'Ativo', siteIds: ['sede-x'] } });
const contaT10 = await auth.getUser(t10.uid);
const getT10 = await getUsers(sessaoT10.idToken);
check('T10 edição de nome, sedes e papel: mesmo uid; claims e nome atualizados; a sessão segue',
  rT10.status === 200 && rT10.json?.authUid === t10.uid && contaT10.customClaims?.role === 'gestor' && contaT10.customClaims?.appRole === 'Gestor' &&
    contaT10.displayName === 'Fulano Renomeado' && getT10.status === 200,
  JSON.stringify({ patch: rT10.status, claims: contaT10.customClaims, get: getT10.status }));

// T11 — Inativo + troca; depois reativa e a pessoa pede o código no "esqueci"
const erradoT11 = `errado11.${RODADA}@acesso.teste`;
const certoT11 = `certo11.${RODADA}@acesso.teste`;
enviados = [];
const rT11Post = await gestorNovo(erradoT11);
codigoDoMime(enviados[0]);
enviados = [];
const rT11 = await trocar(rT11Post.json?.id, certoT11, { status: 'Inativo' });
const uidT11Novo = rT11.json?.authUid;
const contaT11 = await contaOuNull(uidT11Novo);
check('T11 Inativo + troca: conta nova desativada, sem convite; a antiga apagada',
  rT11.status === 200 && Boolean(uidT11Novo) && uidT11Novo !== rT11Post.json?.authUid && contaT11?.disabled === true && contaT11?.email === certoT11 &&
    enviados.length === 0 && rT11.json?.passwordEmailSent === undefined && (await contaOuNull(rT11Post.json?.authUid)) === null,
  JSON.stringify(rT11.json));
const rT11Reativa = await trocar(rT11Post.json?.id, certoT11);
await limparLimites();
enviados = [];
await pedir(certoT11);
const codigoT11 = codigoDoMime(enviados[0]);
const docCodT11 = await docDoCodigo(certoT11);
const senhaT11 = senha('t11');
const rT11Def = codigoT11 ? await definir(certoT11, codigoT11, senhaT11) : { status: 0 };
check('T11 reativar + esqueci: código para o uid novo; a senha entra',
  rT11Reativa.status === 200 && (await contaOuNull(uidT11Novo))?.disabled === false && docCodT11?.uid === uidT11Novo &&
    rT11Def.status === 200 && (await entrar(certoT11, senhaT11)).ok,
  JSON.stringify({ reativa: rT11Reativa.status, uidDoCodigo: docCodT11?.uid === uidT11Novo, definir: rT11Def.status }));

// T14 — falha no passo 8 (apagar a conta antiga)
const erradoT14 = `errado14.${RODADA}@acesso.teste`;
const certoT14 = `certo14.${RODADA}@acesso.teste`;
enviados = [];
const rT14Post = await gestorNovo(erradoT14);
const uidT14 = rT14Post.json?.authUid;
const senhaT14 = senha('t14');
await definir(erradoT14, codigoDoMime(enviados[0]), senhaT14);
const sanT14 = await entrar(erradoT14, senhaT14);
const deleteT14 = auth.deleteUser.bind(auth);
auth.deleteUser = async uid => {
  if (uid === uidT14) throw Object.assign(new Error('falha simulada no deleteUser'), { code: 'auth/internal-error' });
  return deleteT14(uid);
};
enviados = [];
const rT14 = await trocar(rT14Post.json?.id, certoT14).finally(() => { auth.deleteUser = deleteT14; });
codigoDoMime(enviados[0]);
const antigaT14 = await contaOuNull(uidT14);
const entT14 = await entrar(erradoT14, senhaT14);
check('T14 sanidade: o errado@ entrava com senha e claim de gestor', sanT14.ok && sanT14.claims?.role === 'gestor');
check('T14 falha no passo 8: o cadastro aponta para a conta nova',
  rT14.status === 200 && Boolean(rT14.json?.authUid) && rT14.json.authUid !== uidT14 && (await dadosDe(rT14Post.json?.id))?.authUid === rT14.json.authUid,
  `${rT14.status} ${rT14.raw}`);
// A senha antiga também sai na neutralização (03/12, Q1 do `seguranca`): o login falha
// por USER_DISABLED ou pela senha, conforme o emulador confira primeiro.
check('T14 a conta antiga ficou desativada e sem claims; o login dela falha',
  Boolean(antigaT14) && antigaT14.disabled === true && !antigaT14.customClaims?.role && !entT14.ok &&
    /USER_DISABLED|INVALID_PASSWORD|INVALID_LOGIN_CREDENTIALS/.test(entT14.erro || ''),
  JSON.stringify({ disabled: antigaT14?.disabled, claims: antigaT14?.customClaims, login: entT14.erro }));
check('T14 a falha fica na auditoria, com o uid',
  (await auditoriasDe(rT14Post.json?.id)).some(a => a.action === 'users.conta-antiga.nao-apagada' && a.metadata?.uid === uidT14));

// T15 — Rules depois do T14: alguém reativa a conta antiga à força. Ela entra, mas sem
// claim de papel: as Firestore Rules (`isManager`) negam o anexo. Lido pela API REST
// do emulador, que aplica as Rules a quem não é o Admin SDK.
const FS_URL = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/os-christus/databases/(default)/documents`;
const anexoT15 = `acesso-t15-${RODADA}`;
await db.collection('ticketAttachments').doc(anexoT15).set({ ticketId: 'OS-T15', nome: 'orcamento.pdf' });
const lerAnexo = async token => (await fetch(`${FS_URL}/ticketAttachments/${anexoT15}`, { headers: { Authorization: `Bearer ${token}` } })).status;
// A neutralização troca a senha por uma aleatória; quem reativa à força pelo console
// também precisa pôr uma senha. O que se prova continua: sem claim, as Rules negam.
const senhaT15 = senha('t15');
await auth.updateUser(uidT14, { disabled: false, password: senhaT15 });
const entT15 = await entrar(erradoT14, senhaT15);
const anexoAdmin = await lerAnexo(admin);
const anexoAntiga = entT15.ok ? await lerAnexo(entT15.idToken) : 0;
const getT15 = await comoProducao(() => getUsers(entT15.idToken));
check('T15 sanidade: o Admin lê o anexo pelas Rules (200)', anexoAdmin === 200, `${anexoAdmin}`);
check('T15 a conta antiga reativada entra sem claim; as Rules negam ticketAttachments (403); a API dá 403',
  entT15.ok && !entT15.claims?.role && anexoAntiga === 403 && getT15.status === 403,
  JSON.stringify({ login: entT15.ok, role: entT15.claims?.role, rules: anexoAntiga, api: getT15.status }));
await auth.deleteUser(uidT14).catch(() => {});

// T16 — falha no passo 5 (criar a conta nova)
const erradoT16 = `errado16.${RODADA}@acesso.teste`;
const certoT16 = `certo16.${RODADA}@acesso.teste`;
enviados = [];
const rT16Post = await gestorNovo(erradoT16);
const uidT16 = rT16Post.json?.authUid;
const idT16 = rT16Post.json?.id;
// O dono do errado@ tem Google e senha nesta conta antes da troca (Q1/F1).
const subT16 = `google-sub-t16-${RODADA}`;
const gT16Antes = await entrarComGoogle(erradoT16, subT16);
const senhaT16 = senha('t16');
const rT16Senha = await definir(erradoT16, codigoDoMime(enviados[0]), senhaT16);
check('T16 sanidade: o errado@ entra com Google e senha no uid do cadastro',
  gT16Antes.localId === uidT16 && rT16Senha.status === 200 && (await entrar(erradoT16, senhaT16)).ok);
const createT16 = auth.createUser.bind(auth);
auth.createUser = async props => {
  if (props?.email === certoT16) throw Object.assign(new Error('falha simulada no createUser'), { code: 'auth/internal-error' });
  return createT16(props);
};
enviados = [];
const rT16 = await trocar(idT16, certoT16).finally(() => { auth.createUser = createT16; });
const docT16 = await dadosDe(idT16);
const antigaT16 = await contaOuNull(uidT16);
check('T16 falha no passo 5: 500; cadastro inalterado; a antiga desativada e sem papel; nenhum convite',
  rT16.status === 500 && docT16?.email === erradoT16 && docT16?.authUid === uidT16 && antigaT16?.disabled === true &&
    !antigaT16?.customClaims?.role && enviados.length === 0,
  JSON.stringify({ status: rT16.status, disabled: antigaT16?.disabled, claims: antigaT16?.customClaims }));
check('T16 (Q1a) a antiga também perdeu o Google e a senha; a mensagem diz que o acesso foi desligado (o disabled foi confirmado)',
  Boolean(antigaT16) && !antigaT16.providerData.some(p => p.providerId === 'google.com') && antigaT16.emailVerified === false &&
    !(await entrar(erradoT16, senhaT16)).ok && /foi desligado/.test(rT16.json?.error || ''),
  JSON.stringify({ prov: antigaT16?.providerData.map(p => p.providerId), erro: rT16.json?.error }));

// Q1/F1 (bloqueio do `seguranca`, achado do `auditor`) — depois do 500, o Admin reabre o
// cadastro (o e-mail ainda é o errado@) e edita só as sedes. Antes: 200, a conta voltava
// ativa e com papel, e o Google do errado@ dava GET 200.
const MSG_PELA_METADE = 'A troca de e-mail deste cadastro ficou pela metade. Salve com o e-mail novo para concluir (ou desative e reative o cadastro para manter este e-mail).';
const rQ1 = await trocar(idT16, erradoT16, { siteIds: ['sede-q1'] });
const contaQ1 = await contaOuNull(uidT16);
const gQ1 = await entrarComGoogle(erradoT16, subT16);
const getQ1 = await getUsers(gQ1.idToken);
check('Q1 (F1) depois do 500, editar só as sedes → 409 com a mensagem; a conta segue desativada e sem claims; o Google do errado@ não entra',
  rQ1.status === 409 && rQ1.json?.error === MSG_PELA_METADE && contaQ1?.disabled === true && !contaQ1?.customClaims?.role &&
    gQ1.localId !== uidT16 && getQ1.status !== 200 && !((await dadosDe(idT16))?.siteIds || []).includes('sede-q1'),
  JSON.stringify({ patch: rQ1.status, disabled: contaQ1?.disabled, claims: contaQ1?.customClaims, google: gQ1.error?.message || (gQ1.localId === uidT16 ? 'mesmo uid' : 'outro uid'), get: getQ1.status }));
const rT16b = await trocar(idT16, certoT16);
codigoDoMime(enviados[0]);
check('T16 a nova tentativa conclui com UMA conta',
  rT16b.status === 200 && (await contaDoEmail(certoT16))?.uid === rT16b.json?.authUid && (await dadosDe(idT16))?.authUid === rT16b.json?.authUid &&
    (await contaOuNull(uidT16)) === null,
  `${rT16b.status} ${rT16b.raw}`);

// Q1b — o caminho explícito para MANTER o e-mail depois de uma troca que parou no meio:
// desativar e reativar. A mesma conta volta ativa e com papel. A senha antiga e o Google
// saíram na neutralização: a reativação não manda convite (como toda reativação), e o
// dono do e-mail volta pelo Google ou pelo "esqueci" (código para o mesmo uid).
const erradoQ1b = `erradoq1b.${RODADA}@acesso.teste`;
const certoQ1b = `certoq1b.${RODADA}@acesso.teste`;
const subQ1b = `google-sub-q1b-${RODADA}`;
enviados = [];
const rQ1bPost = await gestorNovo(erradoQ1b);
const uidQ1b = rQ1bPost.json?.authUid;
const idQ1b = rQ1bPost.json?.id;
await entrarComGoogle(erradoQ1b, subQ1b);
const senhaQ1b = senha('q1b');
await definir(erradoQ1b, codigoDoMime(enviados[0]), senhaQ1b);
const createQ1b = auth.createUser.bind(auth);
auth.createUser = async props => {
  if (props?.email === certoQ1b) throw Object.assign(new Error('falha simulada no createUser'), { code: 'auth/internal-error' });
  return createQ1b(props);
};
const rQ1bTroca = await trocar(idQ1b, certoQ1b).finally(() => { auth.createUser = createQ1b; });
enviados = [];
const rQ1bInativo = await trocar(idQ1b, erradoQ1b, { status: 'Inativo' });
const contaQ1bInativa = await contaOuNull(uidQ1b);
const rQ1bAtivo = await trocar(idQ1b, erradoQ1b);
const contaQ1b = await contaOuNull(uidQ1b);
check('Q1b manter o e-mail pelo ciclo Inativo→Ativo: 200/200; a mesma conta volta ativa e com papel; sem convite; a senha antiga não vale',
  rQ1bTroca.status === 500 && rQ1bInativo.status === 200 && contaQ1bInativa?.disabled === true && rQ1bAtivo.status === 200 &&
    contaQ1b?.disabled === false && contaQ1b?.customClaims?.role === 'gestor' && (await dadosDe(idQ1b))?.authUid === uidQ1b &&
    rQ1bAtivo.json?.passwordEmailSent === undefined && enviados.length === 0 && !(await entrar(erradoQ1b, senhaQ1b)).ok,
  JSON.stringify({ troca: rQ1bTroca.status, inativo: rQ1bInativo.status, ativo: rQ1bAtivo.status, disabled: contaQ1b?.disabled, claims: contaQ1b?.customClaims }));
const gQ1b = await entrarComGoogle(erradoQ1b, subQ1b);
const getQ1b = await getUsers(gQ1b.idToken);
await limparLimites();
enviados = [];
await pedir(erradoQ1b);
const codigoQ1b = codigoDoMime(enviados[0]);
const novaQ1b = senha('q1b-nova');
const rQ1bDef = codigoQ1b ? await definir(erradoQ1b, codigoQ1b, novaQ1b) : { status: 0 };
check('Q1b o dono do e-mail volta pelo Google (mesmo uid, GET 200) e pelo "esqueci" (a senha nova entra)',
  gQ1b.localId === uidQ1b && getQ1b.status === 200 && rQ1bDef.status === 200 && (await entrar(erradoQ1b, novaQ1b)).ok,
  JSON.stringify({ google: gQ1b.error?.message || (gQ1b.localId === uidQ1b), get: getQ1b.status, definir: rQ1bDef.status }));

// Qleg — o cadastro inativo legítimo não cai na guarda: a conta desativada dele mantém a
// claim de papel (a edição grava as claims mesmo com o status Inativo).
const emailLeg = `leg.${RODADA}@acesso.teste`;
enviados = [];
const rLeg = await gestorNovo(emailLeg);
codigoDoMime(enviados[0]);
const rLeg1 = await trocar(rLeg.json?.id, emailLeg, { status: 'Inativo' });
const contaLeg1 = await contaOuNull(rLeg.json?.authUid);
const rLeg2 = await trocar(rLeg.json?.id, emailLeg, { status: 'Inativo', siteIds: ['sede-leg'] });
const rLeg3 = await trocar(rLeg.json?.id, emailLeg);
const contaLeg3 = await contaOuNull(rLeg.json?.authUid);
check('Qleg Ativo→Inativo→(sedes)→Ativo: 200 em tudo; inativa mantém a claim; volta ativa na mesma conta',
  rLeg1.status === 200 && rLeg2.status === 200 && rLeg3.status === 200 && contaLeg1?.disabled === true &&
    contaLeg1?.customClaims?.role === 'gestor' && contaLeg3?.disabled === false && contaLeg3?.customClaims?.role === 'gestor' &&
    rLeg3.json?.authUid === rLeg.json?.authUid,
  `${rLeg1.status}/${rLeg2.status}/${rLeg3.status} ${JSON.stringify(contaLeg1?.customClaims)}`);

// Q2 — a conta do cadastro com e-mail divergente (mexida por fora) não fica com claim antiga:
// rebaixar o Gestor a Usuario tirava o papel do cadastro, mas a conta seguia `gestor` nas Rules.
const emailQ2 = `q2.${RODADA}@acesso.teste`;
enviados = [];
const rQ2Post = await gestorNovo(emailQ2);
codigoDoMime(enviados[0]);
await auth.updateUser(rQ2Post.json?.authUid, { email: `q2fora.${RODADA}@acesso.teste` });
const rQ2 = await usersApi('PATCH', { id: rQ2Post.json?.id, updates: { name: 'Fulano de Tal', email: emailQ2, role: 'Usuario', status: 'Ativo' } });
const contaQ2 = await contaOuNull(rQ2Post.json?.authUid);
check('Q2 conta com e-mail divergente: rebaixar a Usuario deixa a conta sem claim de papel',
  rQ2.status === 200 && Boolean(contaQ2) && !contaQ2.customClaims?.role, JSON.stringify({ patch: rQ2.status, claims: contaQ2?.customClaims }));

// Q3 — neutralização pela metade (claims saem, o `disabled` falha): a rota não pode dizer
// que o acesso antigo foi desligado.
const erradoQ3 = `erradoq3.${RODADA}@acesso.teste`;
enviados = [];
const rQ3Post = await gestorNovo(erradoQ3);
codigoDoMime(enviados[0]);
const uidQ3 = rQ3Post.json?.authUid;
const updateQ3 = auth.updateUser.bind(auth);
auth.updateUser = async (uid, props) => {
  if (uid === uidQ3 && props?.disabled === true) throw Object.assign(new Error('falha simulada no disabled'), { code: 'auth/internal-error' });
  return updateQ3(uid, props);
};
const rQ3 = await trocar(rQ3Post.json?.id, `certoq3.${RODADA}@acesso.teste`).finally(() => { auth.updateUser = updateQ3; });
check('Q3 o disabled falhou: 500 com mensagem neutra (sem "desligado"); cadastro inalterado',
  rQ3.status === 500 && Boolean(rQ3.json?.error) && !/desligad/.test(rQ3.json.error) && (await contaOuNull(uidQ3))?.disabled === false &&
    (await dadosDe(rQ3Post.json?.id))?.authUid === uidQ3 && (await dadosDe(rQ3Post.json?.id))?.email === erradoQ3,
  `${rQ3.status} ${rQ3.json?.error}`);

// T17 — falha no passo 6 (a transação que grava o cadastro)
const erradoT17 = `errado17.${RODADA}@acesso.teste`;
const certoT17 = `certo17.${RODADA}@acesso.teste`;
enviados = [];
const rT17Post = await gestorNovo(erradoT17);
const uidT17 = rT17Post.json?.authUid;
const idT17 = rT17Post.json?.id;
// O `db` do teste é a mesma instância do handler (getAdminDb → getFirestore do app padrão).
const transacaoOriginal = db.runTransaction.bind(db);
db.runTransaction = (fn, opts) => transacaoOriginal(tx => fn(new Proxy(tx, {
  get(alvo, prop) {
    const valor = alvo[prop];
    if (['set', 'create', 'update'].includes(prop)) {
      return (ref, ...resto) => {
        if (ref?.path === `users/${idT17}`) throw new Error('falha simulada na transação');
        return valor.call(alvo, ref, ...resto);
      };
    }
    return typeof valor === 'function' ? valor.bind(alvo) : valor;
  },
})), opts);
enviados = [];
const rT17 = await trocar(idT17, certoT17).finally(() => { db.runTransaction = transacaoOriginal; });
const orfaT17 = await contaDoEmail(certoT17);
const docT17 = await dadosDe(idT17);
check('T17 falha no passo 6: 500; a conta nova fica órfã e sem claims; cadastro inalterado',
  rT17.status === 500 && Boolean(orfaT17) && !orfaT17.customClaims?.role && docT17?.authUid === uidT17 && docT17?.email === erradoT17 && enviados.length === 0,
  JSON.stringify({ status: rT17.status, orfa: Boolean(orfaT17), claims: orfaT17?.customClaims }));
const rT17b = await trocar(idT17, certoT17);
codigoDoMime(enviados[0]);
check('T17 a nova tentativa apaga a órfã e conclui com uma conta',
  rT17b.status === 200 && Boolean(orfaT17) && (await contaOuNull(orfaT17.uid)) === null &&
    (await contaDoEmail(certoT17))?.uid === rT17b.json?.authUid && (await dadosDe(idT17))?.authUid === rT17b.json?.authUid &&
    (await contaOuNull(uidT17)) === null,
  `${rT17b.status} ${rT17b.raw}`);

// T18 — duas trocas simultâneas no MESMO cadastro
const erradoT18 = `errado18.${RODADA}@acesso.teste`;
const c1T18 = `c1t18.${RODADA}@acesso.teste`;
const c2T18 = `c2t18.${RODADA}@acesso.teste`;
enviados = [];
const rT18Post = await gestorNovo(erradoT18);
const idT18 = rT18Post.json?.id;
enviados = [];
const [rT18a, rT18b] = await Promise.all([trocar(idT18, c1T18), trocar(idT18, c2T18)]);
enviados.forEach(codigoDoMime);
const venceuT18 = rT18a.status === 200 ? c1T18 : c2T18;
const perdeuT18 = venceuT18 === c1T18 ? c2T18 : c1T18;
const docT18 = await dadosDe(idT18);
check('T18 duas trocas simultâneas no mesmo cadastro: um 200 e um 409',
  [rT18a.status, rT18b.status].sort().join(',') === '200,409', `${rT18a.status}/${rT18b.status} ${rT18a.status === 409 ? rT18a.raw : rT18b.raw}`);
check('T18 no fim uma conta (a do vencedor); nada para o e-mail do perdedor; a antiga apagada',
  docT18?.email === venceuT18 && (await contaDoEmail(venceuT18))?.uid === docT18?.authUid && (await contaDoEmail(perdeuT18)) === null &&
    (await contaOuNull(rT18Post.json?.authUid)) === null);

// T19 — A→Z e B→Z ao mesmo tempo
const zT19 = `z19.${RODADA}@acesso.teste`;
enviados = [];
const rT19A = await gestorNovo(`a19.${RODADA}@acesso.teste`);
const rT19B = await gestorNovo(`b19.${RODADA}@acesso.teste`);
enviados.forEach(codigoDoMime);
enviados = [];
const [rT19a, rT19b] = await Promise.all([trocar(rT19A.json?.id, zT19), trocar(rT19B.json?.id, zT19)]);
enviados.forEach(codigoDoMime);
const [venceuT19, perdeuT19] = rT19a.status === 200 ? [rT19A, rT19B] : [rT19B, rT19A];
const docVenceuT19 = await dadosDe(venceuT19.json?.id);
const docPerdeuT19 = await dadosDe(perdeuT19.json?.id);
const contaPerdeuT19 = await contaOuNull(perdeuT19.json?.authUid);
check('T19 A→Z e B→Z simultâneos: exatamente um 200 e um 409',
  [rT19a.status, rT19b.status].sort().join(',') === '200,409', `${rT19a.status}/${rT19b.status}`);
check('T19 Z com uma conta, a do vencedor; o perdedor intacto (cadastro e conta)',
  docVenceuT19?.email === zT19 && (await contaDoEmail(zT19))?.uid === docVenceuT19?.authUid &&
    docPerdeuT19?.email !== zT19 && docPerdeuT19?.authUid === perdeuT19.json?.authUid && contaPerdeuT19?.disabled === false &&
    contaPerdeuT19?.customClaims?.role === 'gestor');

// T23 — a conta do e-mail novo está ligada a OUTRO cadastro com e-mail divergente (sobra)
const zT23 = `z23.${RODADA}@acesso.teste`;
const contaX = await auth.createUser({ email: zT23 });
await db.collection('users').doc(`acesso-t23c-${RODADA}`).set({
  id: `acesso-t23c-${RODADA}`, name: 'Cadastro Divergente', email: `c23.${RODADA}@acesso.teste`, authUid: contaX.uid,
  role: 'Usuario', status: 'Ativo', active: true, regionIds: [], siteIds: [],
});
const senhaT23 = senha('t23');
const t23 = await pessoa('t23a', { senhaInicial: senhaT23 });
const rT23 = await usersApi('PATCH', { id: t23.id, updates: { name: 'Fulano de Tal', email: zT23, role: 'Usuario', status: 'Ativo' } });
check('T23 a conta X ligada a outro cadastro não é apagada; 409 com mensagem; o editado intacto',
  rT23.status === 409 && /Cadastro Divergente/.test(rT23.json?.error || '') && Boolean(await contaOuNull(contaX.uid)) &&
    (await dadosDe(t23.id))?.authUid === t23.uid && (await dadosDe(t23.id))?.email === t23.email && (await entrar(t23.email, senhaT23)).ok,
  `${rT23.status} ${rT23.raw}`);

// T24 (M8) — DELETE de um cadastro sem conta, com o e-mail de outro cadastro ativo
const senhaT24 = senha('t24');
const t24 = await pessoa('t24e', { senhaInicial: senhaT24 });
await db.collection('users').doc(`acesso-t24d-${RODADA}`).set({
  id: `acesso-t24d-${RODADA}`, name: 'Duplicado', email: t24.email, role: 'Usuario', status: 'Inativo', active: false, regionIds: [], siteIds: [],
});
const rT24 = await usersApi('DELETE', { id: `acesso-t24d-${RODADA}` });
check('T24 DELETE pelo caminho do e-mail: a conta do outro cadastro sobrevive e entra',
  rT24.status === 200 && Boolean(await contaOuNull(t24.uid)) && (await entrar(t24.email, senhaT24)).ok &&
    !(await db.collection('users').doc(`acesso-t24d-${RODADA}`).get()).exists,
  `${rT24.status} ${rT24.raw}`);

// T25 — cadastro antigo sem `authUid` (entra pelo e-mail verificado), edição só das sedes
const emailT25 = `t25.${RODADA}@acesso.teste`;
const subT25 = `google-sub-t25-${RODADA}`;
const gT25 = await entrarComGoogle(emailT25, subT25);
await db.collection('users').doc(`acesso-t25-${RODADA}`).set({
  id: `acesso-t25-${RODADA}`, name: 'Legado', email: emailT25, role: 'Usuario', status: 'Ativo', active: true, regionIds: [], siteIds: [],
});
const getT25Antes = await getUsers(gT25.idToken);
const rT25 = await usersApi('PATCH', { id: `acesso-t25-${RODADA}`, updates: { name: 'Legado', email: emailT25, role: 'Usuario', status: 'Ativo', siteIds: ['sede-y'] } });
const gT25b = await entrarComGoogle(emailT25, subT25);
const getT25 = await getUsers(gT25b.idToken);
check('T25 cadastro antigo sem authUid, edição só das sedes: nada apagado; o dono continua entrando',
  getT25Antes.status === 200 && rT25.status === 200 && gT25b.localId === gT25.localId && Boolean(await contaOuNull(gT25.localId)) && getT25.status === 200,
  JSON.stringify({ antes: getT25Antes.status, patch: rT25.status, mesmoUid: gT25b.localId === gT25.localId, get: getT25.status }));

// T26 — e-mail com CR/LF ou inválido na troca: 400 antes de tocar em qualquer conta
const senhaT26 = senha('t26');
const t26 = await pessoa('t26', { senhaInicial: senhaT26 });
const vT26 = await validoAntes(t26.uid);
const novoT26 = `novo26.${RODADA}@acesso.teste`;
const pedeT26 = email => usersApi('PATCH', { id: t26.id, updates: { name: 'Fulano de Tal', email, role: 'Usuario', status: 'Ativo' } });
const rT26 = [
  await pedeT26(`${novoT26}\r\n`),
  await pedeT26(`${novoT26}\nBcc: x@y.com`),
  await pedeT26(`${novoT26}\u2028`),
  await pedeT26('nao-e-email'),
  await usersApi('POST', { user: { name: 'Fulano de Tal', email: `${novoT26}\r\n`, role: 'Usuario', status: 'Ativo' } }),
];
const docT26 = await dadosDe(t26.id);
check('T26 e-mail com CR/LF ou inválido → 400; nenhuma conta tocada',
  rT26.every(r => r.status === 400) && docT26?.email === t26.email && docT26?.authUid === t26.uid &&
    (await auth.getUser(t26.uid)).disabled === false && (await validoAntes(t26.uid)) === vT26 &&
    (await entrar(t26.email, senhaT26)).ok && (await contaDoEmail(novoT26)) === null,
  rT26.map(r => r.status).join(','));

// D10 (auditor S2) — o doc guarda o uid U; a conta foi recriada como U2 com o mesmo e-mail
const d10 = await pessoa('d10');
const codigoD10 = await emitir(d10);
await auth.deleteUser(d10.uid);
const contaU2 = await auth.createUser({ email: d10.email, displayName: 'Fulano de Tal' });
await db.collection('users').doc(d10.id).update({ authUid: contaU2.uid });
const senhaD10 = senha('d10');
const rD10 = await definir(d10.email, codigoD10, senhaD10);
check('D10 código emitido para U não serve para U2: genérico, U2 sem senha, doc apagado',
  generico(rD10) && (await intacta(contaU2.uid)) && !(await entrar(d10.email, senhaD10)).ok && (await docDoCodigo(d10.email)) === null,
  rD10.raw);

// D5 — users.email = x@, mas o Auth do authUid é y@
const d5y = await pessoa('d5y');
const d5x = { email: `d5x.${RODADA}@acesso.teste`, uid: d5y.uid };
await db.collection('users').doc(d5y.id).update({ email: d5x.email });
enviados = [];
await limparLimites();
const rD5p = await pedir(d5x.email);
const codigoD5 = await emitir(d5x);
const rD5 = await definir(d5x.email, codigoD5, senha('d5'));
check('D5 pedir não gera; definir com código plantado falha; y@ intacto',
  rD5p.raw === rP0.raw && enviados.length === 0 && generico(rD5) && (await intacta(d5y.uid)));

// D6 — cadastro sem authUid
const d6 = await pessoa('d6', { comAuthUid: false });
enviados = [];
await pedir(d6.email);
const codigoD6 = await emitir(d6);
const rD6 = await definir(d6.email, codigoD6, senha('d6'));
check('D6 sem authUid: pedir não envia; definir falha; conta intacta', enviados.length === 0 && generico(rD6) && (await intacta(d6.uid)));

// D7 — dois cadastros com o mesmo e-mail (Ativo + Inativo)
const d7 = await pessoa('d7');
await db.collection('users').doc(`${d7.id}-dup`).set({
  id: `${d7.id}-dup`, name: 'Outro', email: d7.email, authUid: d7.uid, role: 'Admin', status: 'Inativo', active: false,
});
enviados = [];
await pedir(d7.email);
const codigoD7 = await emitir(d7);
const rD7 = await definir(d7.email, codigoD7, senha('d7'));
check('D7 dois cadastros: pedir não envia; definir falha; nada alterado', enviados.length === 0 && generico(rD7) && (await intacta(d7.uid)));

// D8 — conta só-Google PODE ganhar senha (decisão do dono)
const emailD8 = `d8.${RODADA}@acesso.teste`;
const subD8 = `google-sub-d8-${RODADA}`;
const g1D8 = await entrarComGoogle(emailD8, subD8);
const uidD8 = g1D8.localId;
await db.collection('users').doc(`acesso-d8-${RODADA}`).set({
  id: `acesso-d8-${RODADA}`, name: 'Gina Google', email: emailD8, authUid: uidD8, role: 'Usuario', status: 'Ativo', active: true,
});
const provAntes = uidD8 ? await provedores(uidD8) : [];
await limparLimites();
enviados = [];
await pedir(emailD8);
const codigoD8 = codigoDoMime(enviados[0]);
const senhaD8 = senha('d8');
const rD8 = await definir(emailD8, codigoD8, senhaD8);
const provDepois = uidD8 ? await provedores(uidD8) : [];
const loginD8 = await entrar(emailD8, senhaD8);
const g2D8 = await entrarComGoogle(emailD8, subD8);
check('D8 sanidade: a conta nasceu só-Google', JSON.stringify(provAntes) === '["google.com"]', JSON.stringify(provAntes));
check('D8 ganha senha e o provedor password, mantendo o Google',
  rD8.status === 200 && provDepois.includes('password') && provDepois.includes('google.com') && loginD8.ok, JSON.stringify(provDepois));
check('D8 o login Google continua entrando na MESMA conta', Boolean(g2D8.idToken) && g2D8.localId === uidD8, g2D8?.error?.message || '');

// D9 — pedir, DELETE do usuário, definir
await limparLimites();
const d9 = await pessoa('d9');
enviados = [];
await pedir(d9.email);
const codigoD9 = codigoDoMime(enviados[0]);
const rD9del = await usersApi('DELETE', { id: d9.id });
const docD9 = await docDoCodigo(d9.email);
const rD9 = await definir(d9.email, codigoD9, senha('d9'));
check('D9 DELETE apaga o código; definir falha', Boolean(codigoD9) && rD9del.status === 200 && docD9 === null && generico(rD9), `DELETE ${rD9del.status}`);

// ═════════════════════════════ CONCORRÊNCIA ═══════════════════════════════════════
// E1 — 10 erros em paralelo
const e1 = await pessoa('e1');
const codigoE1 = await emitir(e1);
const rE1 = await Promise.all(Array.from({ length: 10 }, () => conferir(e1.email, errado(codigoE1))));
check('E1 10 erros em paralelo: todos genéricos (nenhum 500) e o doc some',
  rE1.every(generico) && (await docDoCodigo(e1.email)) === null, rE1.map(r => r.status).join(','));

// E2 — 2 definir certos em paralelo
const e2 = await pessoa('e2');
const codigoE2 = await emitir(e2);
const senhaS1 = senha('e2-s1');
const senhaS2 = senha('e2-s2');
const [rS1, rS2] = await Promise.all([definir(e2.email, codigoE2, senhaS1), definir(e2.email, codigoE2, senhaS2)]);
const audE2 = (await db.collection('auditLogs').where('entityId', '==', e2.id).get()).docs
  .map(d => d.data()).filter(a => a.action === 'users.password.define');
const venceu = rS1.status === 200 ? senhaS1 : senhaS2;
const perdeu = rS1.status === 200 ? senhaS2 : senhaS1;
check('E2 exatamente 1 ok, o outro genérico; 1 auditoria',
  [rS1, rS2].filter(r => r.status === 200).length === 1 && [rS1, rS2].filter(generico).length === 1 && audE2.length === 1,
  `${rS1.status}/${rS2.status} aud=${audE2.length}`);
check('E2 vale a senha de quem ganhou', (await entrar(e2.email, venceu)).ok && !(await entrar(e2.email, perdeu)).ok);

// E3 — definir com A depois de pedir B
await limparLimites();
const e3 = await pessoa('e3');
enviados = [];
await pedir(e3.email);
await limparLimites();
await pedir(e3.email);
const codigoE3a = codigoDoMime(enviados[0]);
const codigoE3b = codigoDoMime(enviados[1]);
const docE3b = await docDoCodigo(e3.email);
const rE3 = await definir(e3.email, codigoE3a, senha('e3'));
const docE3depois = await docDoCodigo(e3.email);
check('E3 o código A falha e o doc continua o de B',
  generico(rE3) && docE3depois?.hash === docE3b?.hash && docE3depois?.tentativas === 1 && (await intacta(e3.uid)));
check('E3 e o B ainda funciona', (await definir(e3.email, codigoE3b, senha('e3b'))).status === 200);

// ═════════════════════════════ ADMIN E SESSÃO ═════════════════════════════════════
// A1 — o refresh token de antes do definir é recusado
await limparLimites();
const senhaA1velha = senha('a1-velha');
const a1 = await pessoa('a1', { senhaInicial: senhaA1velha });
const sessaoVelha = await entrar(a1.email, senhaA1velha);
await new Promise(r => setTimeout(r, 1200)); // validSince tem resolução de segundo
enviados = [];
await pedir(a1.email);
const rA1 = await definir(a1.email, codigoDoMime(enviados[0]), senha('a1-nova'));
// ⚠️ O EMULADOR NÃO RECUSA O REFRESH TOKEN REVOGADO (medido em 02/12/2026: a troca em
// securetoken devolve id_token novo mesmo depois do revokeRefreshTokens). Em produção
// quem recusa é o próprio Firebase, pelo `validSince`. O que dá para provar aqui é que
// o `validSince` foi carimbado DEPOIS da sessão velha — é ele que o Firebase consulta —
// e que o `checkRevoked` do Admin SDK já trata o token velho como revogado.
// ⚠️ ISTO NÃO ISOLA O `revokeRefreshTokens` DO `definir` (auditor, S3): o `updateUser`
// com senha nova já carimba o `validSince` sozinho, então os dois checks abaixo passam
// mesmo sem o revoke. Provam o efeito (sessão velha inválida), não a chamada.
const validoDepois = Date.parse((await auth.getUser(a1.uid)).tokensValidAfterTime || '');
let idTokenVelhoRevogado = false;
try { await auth.verifyIdToken(sessaoVelha.idToken, true); } catch (e) { idTokenVelhoRevogado = e?.code === 'auth/id-token-revoked'; }
check('A1 sanidade: a sessão velha existia e o definir passou', sessaoVelha.ok && rA1.status === 200);
check('A1 o validSince foi carimbado depois da sessão velha', validoDepois > sessaoVelha.claims?.iat * 1000,
  `${validoDepois} vs ${sessaoVelha.claims?.iat * 1000}`);
check('A1 o ID token de antes conta como revogado (checkRevoked)', idTokenVelhoRevogado);

// A2 — o Admin não escolhe senha (POST e PATCH ignoram `password`)
const senhaDoAdmin = senha('do-admin');
const emailA2 = `a2.${RODADA}@acesso.teste`;
enviados = [];
const rA2post = await usersApi('POST', { user: { name: 'Ana Dois', email: emailA2, role: 'Usuario', status: 'Ativo' }, password: senhaDoAdmin });
codigoDoMime(enviados[0]);
const rA2patch = await usersApi('PATCH', { id: rA2post.json?.id, updates: { name: 'Ana Dois', email: emailA2, role: 'Usuario', status: 'Ativo' }, password: senhaDoAdmin });
check('A2 POST e PATCH com password → ignorado; a senha não entra',
  rA2post.status === 200 && rA2patch.status === 200 && !(await entrar(emailA2, senhaDoAdmin)).ok && (await intacta(rA2post.json?.authUid)),
  `${rA2post.status}/${rA2patch.status}`);

// A3 — o interruptor por tipo não cala o convite; o painel diz a verdade
process.env.EMAIL_TIPOS_DESLIGADOS = 'acesso,os';
enviados = [];
const rA3 = await usersApi('POST', { user: { name: 'Beto Tres', email: `a3.${RODADA}@acesso.teste`, role: 'Usuario', status: 'Ativo' } });
delete process.env.EMAIL_TIPOS_DESLIGADOS;
codigoDoMime(enviados[0]);
check('A3 EMAIL_TIPOS_DESLIGADOS=acesso: o convite sai e passwordEmailSent = true',
  rA3.json?.passwordEmailSent === true && enviados.length === 1, JSON.stringify(rA3.json));
gmailFalha = true;
const rA3b = await usersApi('POST', { user: { name: 'Beto Tres', email: `a3b.${RODADA}@acesso.teste`, role: 'Usuario', status: 'Ativo' } });
gmailFalha = false;
check('A3 Gmail fora do ar: passwordEmailSent = false com o motivo',
  rA3b.status === 200 && rA3b.json?.passwordEmailSent === false && Boolean(rA3b.json?.passwordEmailError), JSON.stringify(rA3b.json));

// ═════════════════════════════ CAMINHO FELIZ ══════════════════════════════════════
// G1 — convite do Admin
const emailG1 = `g1.${RODADA}@acesso.teste`;
enviados = [];
const tG1 = Date.now();
const rG1 = await usersApi('POST', { user: { name: 'Gabriela Um', email: emailG1, role: 'Usuario', status: 'Ativo' } });
const docG1 = await docDoCodigo(emailG1);
const mimeG1 = enviados[0] || '';
const codigoG1 = codigoDoMime(mimeG1);
check('G1 convite: motivo convite, ~48 h, uid = authUid',
  docG1?.motivo === 'convite' && Math.abs(docG1.expiraEm.toMillis() - (tG1 + 48 * 3_600_000)) < 120_000 && docG1.uid === rG1.json?.authUid);
check('G1 o e-mail traz o código XXX-XXX-XXX e o botão para a URL configurada',
  RE_CODIGO.test(mimeG1) && hrefs(mimeG1).length > 0 && hrefs(mimeG1).every(h => h === 'https://serv3.teste/') && /Abrir o Serv3/.test(mimeG1) &&
    rG1.json?.passwordEmailSent === true);
// Versão texto (auditor P3): o rótulo do botão, não "Link para criar senha".
const textoG1 = mimeG1.split('Content-Type: text/plain')[1]?.split('Content-Type: text/html')[0] || '';
check('G1 a versão texto diz "Abrir o Serv3: <url>"',
  textoG1.includes('Abrir o Serv3: https://serv3.teste/') && !mimeG1.includes('Link para criar senha'));

// L3 — o código não vai para a resposta nem para a auditoria do Admin
const audG1 = (await db.collection('auditLogs').where('entityId', '==', rG1.json?.id || '-').get()).docs.map(d => d.data());
check('L3 resposta do POST e users.create sem o código',
  Boolean(codigoG1) && !rG1.raw.includes(codigoG1) && !rG1.raw.includes(formatarCodigo(codigoG1)) &&
    audG1.some(a => a.action === 'users.create') && !JSON.stringify(audG1).includes(codigoG1) && !JSON.stringify(audG1).includes(formatarCodigo(codigoG1)));

// G2 — e-mail com espaço e caixa alta, código minúsculo com espaço e traço do celular
const g2 = await pessoa('g2', { nome: 'Fulano de Tal' });
const codigoG2 = await emitir(g2);
const bagunca = `${codigoG2.slice(0, 3).toLowerCase()} ${codigoG2.slice(3, 6).toLowerCase()}–${codigoG2.slice(6).toLowerCase()}`;
const rG2 = await conferir(`  ${g2.email.toUpperCase()} `, bagunca);
check('G2 entrada bagunçada → ok com o primeiro nome', rG2.status === 200 && rG2.json?.nome === 'Fulano', rG2.raw);

// G3 — conferir 2×, depois definir
const g3 = await pessoa('g3');
const codigoG3 = await emitir(g3);
const rG3a = await conferir(g3.email, codigoG3);
const rG3b = await conferir(g3.email, codigoG3);
const rG3c = await definir(g3.email, codigoG3, senha('g3'));
check('G3 conferir não consome: 2× ok e depois definir ok', rG3a.status === 200 && rG3b.status === 200 && rG3c.status === 200);

// G4 — 4 erros e depois o certo
const g4 = await pessoa('g4');
const codigoG4 = await emitir(g4);
for (let i = 0; i < 4; i += 1) await conferir(g4.email, errado(codigoG4));
const senhaG4 = senha('g4');
const rG4 = await definir(g4.email, codigoG4, senhaG4);
check('G4 4 erros e depois o certo → ok', rG4.status === 200 && (await entrar(g4.email, senhaG4)).ok);

// G5 — fluxo completo a partir do convite do G1
const rG5c = await conferir(emailG1, codigoG1);
const senhaG5 = senha('g5');
const rG5d = await definir(emailG1, codigoG1, senhaG5);
const loginG5 = await entrar(emailG1, senhaG5);
const rG5get = loginG5.ok ? await chamar(users, { method: 'GET', token: loginG5.idToken }) : { status: 0 };
const audG5 = (await db.collection('auditLogs').where('entityId', '==', rG1.json?.id || '-').get()).docs
  .map(d => d.data()).filter(a => a.action === 'users.password.define');
check('G5 conferir devolve o primeiro nome; definir ok', rG5c.json?.nome === 'Gabriela' && rG5d.status === 200, `${rG5c.raw} ${rG5d.raw}`);
check('G5 login com email_verified: true e GET /api/users = 200',
  loginG5.ok && loginG5.claims.email_verified === true && rG5get.status === 200, `${loginG5.erro || ''} GET ${rG5get.status}`);
check('G5 doc apagado e 1 auditoria, com a própria pessoa como ator',
  (await docDoCodigo(emailG1)) === null && audG5.length === 1 && audG5[0].actor === 'Gabriela Um', `${audG5.length} ${audG5[0]?.actor}`);

// R — bucket próprio de conferir/definir: 20 em 15 min por IP
await limparLimites();
const ipR = '10.55.5.5';
const vinte = [];
for (let i = 0; i < 20; i += 1) vinte.push(await conferir(`r.${RODADA}@acesso.teste`, 'malformado', { ip: ipR }));
const vigesimoPrimeiro = await definir(`r.${RODADA}@acesso.teste`, 'malformado', 'x', { ip: ipR });
check('R 20 conferir do mesmo IP passam pelo limite; o 21º (definir) é 429',
  vinte.every(generico) && vigesimoPrimeiro.status === 429, `${vigesimoPrimeiro.status}`);

// B (seguranca R5) — corpo de 100 KB é recusado antes do parse e antes do limite
const b1 = await pessoa('b1');
const corpoGrande = JSON.stringify({ acao: 'pedir', email: b1.email, enchimento: 'a'.repeat(100 * 1024) });
function chamarComStream(corpo, comTamanho) {
  const req = Readable.from([Buffer.from(corpo)]);
  req.method = 'POST';
  req.query = {};
  req.headers = { 'x-forwarded-for': novoIp(), 'content-type': 'application/json', ...(comTamanho ? { 'content-length': String(Buffer.byteLength(corpo)) } : {}) };
  return new Promise((resolve, reject) => {
    const res = { statusCode: 200, setHeader() {}, end(p) { resolve({ status: res.statusCode, raw: String(p) }); } };
    authPassword(req, res).catch(reject);
  });
}
for (const [rotulo, comTamanho] of [['com content-length', true], ['sem content-length (chunked)', false]]) {
  await limparLimites();
  enviados = [];
  const r = await chamarComStream(corpoGrande, comTamanho);
  const limites = (await db.collection('rateLimits').get()).size;
  check(`B corpo de 100 KB ${rotulo} → 413/400, sem gravar nada`,
    (r.status === 413 || r.status === 400) && limites === 0 && !(await docDoCodigo(b1.email)) && enviados.length === 0,
    `HTTP ${r.status}, rateLimits=${limites}`);
}
// Sanidade: um corpo pequeno pela mesma via de stream continua funcionando.
await limparLimites();
const rPequeno = await chamarComStream(JSON.stringify({ acao: 'pedir', email: b1.email }), true);
check('B corpo pequeno pela stream → 200 e o código sai', rPequeno.status === 200 && Boolean(await docDoCodigo(b1.email)), `HTTP ${rPequeno.status}`);
codigoDoMime(enviados[0]);

// T20 (M6) — o Admin não troca o próprio e-mail por esta rota (decisão do dono, 03/12)
const novoAdminT20 = `admin-novo.${RODADA}@acesso.teste`;
const rT20 = [
  await usersApi('PATCH', { id: `acesso-admin-${RODADA}`, updates: { name: 'Admin Acesso', email: novoAdminT20, role: 'Admin', status: 'Ativo' } }),
  // Pelo POST, o próprio id cai na regra "POST não edita": 409 (D4c/J).
  await usersApi('POST', { user: { id: `acesso-admin-${RODADA}`, name: 'Admin Acesso', email: novoAdminT20, role: 'Admin', status: 'Ativo' } }),
];
const docAdminT20 = await dadosDe(`acesso-admin-${RODADA}`);
check('T20 o Admin não troca o próprio e-mail (PATCH 400 com a mensagem; POST com o próprio id 409); nada mudou',
  rT20[0].status === 400 && rT20[0].json?.error === MSG_PROPRIO && rT20[1].status === 409 &&
    docAdminT20?.email === adminEmail && docAdminT20?.authUid === adminConta.uid &&
    (await contaDoEmail(novoAdminT20)) === null && (await getUsers(admin)).status === 200,
  rT20.map(r => `${r.status} ${r.json?.error}`).join(' | '));

// ═════════════════════════════ VAZAMENTO ══════════════════════════════════════════
// Os hashes de todos os docs vistos também são segredo.
for (const d of (await db.collection('codigosDeAcesso').get()).docs) segredos.add(d.data().hash);
segredos.delete(undefined);

// L1 — varredura do banco
const colecoes = ['codigosDeAcesso', 'auditLogs', 'emailOutbox', 'emailEvents', 'rateLimits'];
const vazouNoBanco = [];
for (const col of colecoes) {
  const texto = JSON.stringify((await db.collection(col).get()).docs.map(d => d.data()));
  for (const s of segredos) {
    // O próprio hash pode (e deve) estar no doc do código; o código e a senha, não.
    if (col === 'codigosDeAcesso' && /^[0-9a-f]{64}$/.test(s)) continue;
    if (texto.includes(s)) vazouNoBanco.push(col);
  }
}
const codigosVistos = [...segredos].filter(s => /^[2-9A-Z]{9}$/.test(s)).length;
check('L1 sanidade: a varredura tem códigos e senhas para procurar', codigosVistos >= 20, `${codigosVistos} códigos`);
check('L1 nem código nem senha em codigosDeAcesso, auditLogs, emailOutbox, emailEvents, rateLimits',
  vazouNoBanco.length === 0, [...new Set(vazouNoBanco)].join(','));
const auditoriasDeSenha = (await db.collection('auditLogs').where('action', '==', 'users.password.define').get()).docs.map(d => d.data());
check('L1 a auditoria de senha não leva hash nem salt',
  auditoriasDeSenha.length > 0 && auditoriasDeSenha.every(a => !/hash|salt|senha"?:\s*"/i.test(JSON.stringify({ ...a, after: null })) && a.after?.senhaDefinida === true));

// L2 — console
const vazouNoConsole = linhasDoConsole.filter(l => [...segredos].some(s => l.includes(s)));
check('L2 nenhuma linha de console com código, senha ou hash', vazouNoConsole.length === 0, `${vazouNoConsole.length} linha(s)`);
// O id de `users` nasce da parte local do e-mail: é dado pessoal (seguranca R2). O D7
// passa pelo aviso de "e-mail em mais de um cadastro"; a linha tem que existir, sem id.
const pessoaisD7 = [d7.id, `${d7.id}-dup`, d7.email, d7.email.split('@')[0]];
const avisoD7 = linhasDoConsole.filter(l => l.includes('mais de um cadastro'));
check('L2 o aviso de cadastro duplicado sai, sem id nem e-mail (R2)',
  avisoD7.length > 0 && !linhasDoConsole.some(l => pessoaisD7.some(p => l.includes(p))), `${avisoD7.length} aviso(s)`);

// ── Fim ────────────────────────────────────────────────────────────────────────────
for (const id of SEDES_DO_TESTE) await db.collection('sites').doc(id).delete();
const ESPERADOS = 136;
const passaram = results.filter(r => r.pass).length;
console.log(`\n${passaram}/${results.length} verificações passaram (esperadas: ${ESPERADOS})`);
if (passaram !== ESPERADOS || results.length !== ESPERADOS) process.exitCode = 1;
process.exit(process.exitCode || 0);
