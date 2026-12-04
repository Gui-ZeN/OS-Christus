/**
 * OS → TERCEIROS ESCOLHIDOS (`vendorIds`, 12/2026) — PATCH e GET /api/tickets.
 *
 * Antes a OS só se ligava ao terceiro pelo e-mail em `assignedEmail`; terceiro sem
 * e-mail perdia o vínculo ao reabrir a OS. Agora a OS guarda os ids da coleção
 * `vendors`. O contrato:
 *   - ausente = OS antiga (vale o e-mail); `[]` = sem terceiro; lista = ids.
 *   - Admin/Gestor gravam pelo PATCH, como `assignedEmail`. Diretor (papel aposentado em
 *     04/12/2026) é 403 em tudo.
 *   - formato fora de /^[a-z0-9-]{1,120}$/, mais de 20 ou tipo errado → 400
 *     "vendorIds inválido.", sem gravar NADA do resto do payload.
 *   - `vendorIds` NÃO é campo de acesso: ter o próprio id na OS não abre OS fora do
 *     escopo para ninguém.
 *   - o acompanhamento público não mostra o campo.
 *
 * Cada caso confere o DOC, não só o status. Handler chamado direto, no mesmo processo.
 * Pré-requisitos: emulador (auth + firestore) e `npm run dev:seed`.
 * ⚠️ Confira a contagem final: suíte que não roda nada também sai 0.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
for (const v of ['SENDGRID_API_KEY', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'GMAIL_FROM_EMAIL', 'GMAIL_REPLY_TO_EMAIL']) {
  delete process.env[v];
}

const { initializeApp } = await import('firebase-admin/app');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const RODADA = Date.now().toString(36);
function chamar({ method, query = {}, token, body }) {
  const headers = { 'x-forwarded-for': '10.77.0.1' };
  if (token) headers.authorization = `Bearer ${token}`;
  const req = { method, query, headers, body };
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
    tickets(req, res).catch(reject);
  });
}
const patch = (token, id, updates) => chamar({ method: 'PATCH', token, body: { id, updates } });
const listar = async token => {
  const r = await chamar({ method: 'GET', token });
  return Array.isArray(r.json?.tickets) ? r.json.tickets : [];
};

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
async function login(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken para ${email} (rodou o dev:seed?): ${JSON.stringify(j)}`);
  return j.idToken;
}

// Ids das pessoas do seed: é com eles que se tentaria "virar terceiro" de uma OS.
const ID_USUARIO = 'user-pe-test';
const ID_DIRETOR = 'user-director-e2e';
const ID_GESTOR = 'user-gestor-e2e';

const OS_GESTOR = 'OS-994701'; // PQL3: escopo do Gestor e do Diretor do seed
const OS_FORA = 'OS-994702'; // SUL3: fora do escopo de todos, menos o Admin
const OS_USUARIO = 'OS-994703'; // PE: escopo do Usuario do seed
const TODAS = [OS_GESTOR, OS_FORA, OS_USUARIO];
const TOKEN_PUBLICO = `trk_vnd_${RODADA}`;
const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const auditoria = async id =>
  (await db.collection('auditLogs').where('entityId', '==', id).get()).docs.map(d => d.data());

async function limpar() {
  for (const id of TODAS) {
    await db.collection('tickets').doc(id).delete().catch(() => {});
    for (const d of (await db.collection('auditLogs').where('entityId', '==', id).get()).docs) await d.ref.delete();
  }
}

const base = {
  subject: 'Teste de terceiros na OS', status: 'Em andamento', priority: 'Moderado',
  requester: 'Solicitante Teste', requesterEmail: 'sol@cliente.example',
  time: dias(-10), updatedAt: dias(-1), history: [],
};

await limpar();
await db.collection('tickets').doc(OS_GESTOR).set({
  ...base, sede: 'PQL3', siteId: 'pql3', regionId: 'universidade', region: 'Universidade',
  trackingToken: TOKEN_PUBLICO, assignedEmail: 'contato@gessosilva.teste',
});
await db.collection('tickets').doc(OS_FORA).set({
  ...base, sede: 'SUL3', siteId: 'sul3', regionId: 'regiao-sul', region: 'Região Sul',
  // O id de cada pessoa do seed está na OS: se o campo abrisse acesso, abriria aqui.
  vendorIds: [ID_USUARIO, ID_DIRETOR, ID_GESTOR],
});
await db.collection('tickets').doc(OS_USUARIO).set({
  ...base, sede: 'PE', siteId: 'pe', regionId: 'universidade', region: 'Universidade',
  vendorIds: ['gesso-silva'], assignedEmail: 'contato@gessosilva.teste',
});

const admin = await login('admin@test.local');
const gestor = await login('gestor.e2e@test.local');
const diretor = await login('diretor.e2e@test.local');
const usuario = await login('usuario.pe@test.local');

// ── 1. Gestor grava e lê de volta ────────────────────────────────────────────────
const r1 = await patch(gestor, OS_GESTOR, { vendorIds: ['gesso-silva', 'reforma-facil'] });
const d1 = await ler(OS_GESTOR);
check('1 Gestor grava vendorIds → 200', r1.status === 200 && r1.json?.ok === true, r1.raw);
check('1 o doc guarda a lista', JSON.stringify(d1?.vendorIds) === '["gesso-silva","reforma-facil"]', JSON.stringify(d1?.vendorIds));
check('1 assignedEmail não foi tocado', d1?.assignedEmail === 'contato@gessosilva.teste', d1?.assignedEmail);
const lidaGestor = (await listar(gestor)).find(t => t.id === OS_GESTOR);
check('1 o GET do Gestor devolve vendorIds', JSON.stringify(lidaGestor?.vendorIds) === '["gesso-silva","reforma-facil"]',
  JSON.stringify(lidaGestor?.vendorIds));
const aud1 = (await auditoria(OS_GESTOR)).find(a => a.action === 'tickets.update');
check('1 a auditoria do update registra o depois com vendorIds',
  JSON.stringify(aud1?.after?.vendorIds) === '["gesso-silva","reforma-facil"]', JSON.stringify(aud1?.after?.vendorIds));

// ── 2. Repetição cai; [] limpa (sem terceiro), não apaga o campo ────────────────
const r2 = await patch(gestor, OS_GESTOR, { vendorIds: ['b-terceiro', 'a-terceiro', 'b-terceiro'] });
check('2 repetição → 200 e o doc fica sem repetição',
  r2.status === 200 && JSON.stringify((await ler(OS_GESTOR))?.vendorIds) === '["b-terceiro","a-terceiro"]',
  JSON.stringify((await ler(OS_GESTOR))?.vendorIds));
const r2b = await patch(gestor, OS_GESTOR, { vendorIds: [] });
const d2b = await ler(OS_GESTOR);
check('2 [] → 200 e o doc guarda [] (sem terceiro ≠ OS antiga)',
  r2b.status === 200 && Array.isArray(d2b?.vendorIds) && d2b.vendorIds.length === 0, JSON.stringify(d2b?.vendorIds));
const r2c = await patch(admin, OS_GESTOR, { vendorIds: ['gesso-silva'] });
check('2 Admin também grava', r2c.status === 200 && JSON.stringify((await ler(OS_GESTOR))?.vendorIds) === '["gesso-silva"]', r2c.raw);

// ── 3. Formato inválido → 400, e nada do payload é gravado ───────────────────────
const antes3 = await ler(OS_GESTOR);
const invalidos = [
  ['string solta', 'gesso-silva'],
  ['objeto', { 0: 'gesso-silva' }],
  ['número', 7],
  ['null', null],
  ['nome em vez de id', ['Gesso Silva']],
  ['caminho', ['a/sub']],
  ['21 ids', Array.from({ length: 21 }, (_, i) => `t-${i}`)],
];
for (const [nome, valor] of invalidos) {
  // `priority` junto: prova que o 400 não deixa passar o RESTO do payload.
  const r = await patch(gestor, OS_GESTOR, { vendorIds: valor, priority: 'Urgente' });
  check(`3 ${nome} → 400 "vendorIds inválido."`, r.status === 400 && r.json?.error === 'vendorIds inválido.', r.raw);
}
const depois3 = await ler(OS_GESTOR);
check('3 o doc continua igual (vendorIds, priority e updatedAt)',
  JSON.stringify(depois3?.vendorIds) === JSON.stringify(antes3?.vendorIds) &&
    depois3?.priority === antes3?.priority &&
    depois3?.updatedAt?.toMillis?.() === antes3?.updatedAt?.toMillis?.(),
  `${JSON.stringify(depois3?.vendorIds)} ${depois3?.priority}`);

// ── 4. Diretor não grava ─────────────────────────────────────────────────────────
// A OS está no território dele (PQL3): o que barra é o papel, aposentado em 04/12/2026.
const r4 = await patch(diretor, OS_GESTOR, { vendorIds: ['forjado-pelo-diretor'] });
check('4 Diretor (papel aposentado) manda vendorIds → 403 e o doc não muda',
  r4.status === 403 && JSON.stringify((await ler(OS_GESTOR))?.vendorIds) === '["gesso-silva"]', `HTTP ${r4.status} ${JSON.stringify((await ler(OS_GESTOR))?.vendorIds)}`);
const r4b = await patch(usuario, OS_USUARIO, { vendorIds: ['forjado-pelo-usuario'] });
check('4 Usuario → 403 e o doc não muda',
  r4b.status === 403 && JSON.stringify((await ler(OS_USUARIO))?.vendorIds) === '["gesso-silva"]', r4b.raw);

// ── 5. vendorIds não abre acesso ─────────────────────────────────────────────────
const listaUsuario = await listar(usuario);
const rListaDiretor = await chamar({ method: 'GET', token: diretor });
const listaGestor = await listar(gestor);
// 03/12/2026: quem não é da equipe recebe a OS por lista de permitidos (`projecaoDaOs.js`),
// e terceiro/pessoa interna não está nela — o mesmo critério de `assignedEmail`, agora fora.
const osDoUsuario = listaUsuario.find(t => t.id === OS_USUARIO);
check('5 controle: o Usuario vê a OS da sede dele, sem vendorIds (mesmo critério de assignedEmail)',
  Boolean(osDoUsuario) && !('vendorIds' in osDoUsuario) && !('assignedEmail' in osDoUsuario),
  `${listaUsuario.length} na lista; chaves: ${osDoUsuario ? Object.keys(osDoUsuario).filter(k => /vendor|assigned/i.test(k)).join(',') || 'nenhuma de terceiro' : 'sem a OS'}`);
check('5 o Diretor (papel aposentado) não vê nem a OS do território dele → 403 na lista',
  rListaDiretor.status === 403 && !Array.isArray(rListaDiretor.json?.tickets), `HTTP ${rListaDiretor.status}`);
check('5 Usuario com o próprio id em vendorIds NÃO vê a OS de fora', !listaUsuario.some(t => t.id === OS_FORA));
check('5 Gestor com o próprio id em vendorIds NÃO vê a OS de fora', !listaGestor.some(t => t.id === OS_FORA));
const r5 = await chamar({ method: 'GET', token: usuario, query: { historyTicketId: OS_FORA } });
check('5 Usuario não lê o histórico da OS de fora → 403', r5.status === 403, r5.raw);
const r5b = await chamar({ method: 'GET', token: diretor, query: { historyTicketId: OS_FORA } });
check('5 Diretor não lê o histórico da OS de fora → 403', r5b.status === 403, r5b.raw);
const r5c = await patch(gestor, OS_FORA, { priority: 'Urgente' });
check('5 Gestor não edita a OS de fora → 403, doc intacto',
  r5c.status === 403 && (await ler(OS_FORA))?.priority === 'Moderado', r5c.raw);
check('5 controle: o Admin vê a OS de fora (ela existe e volta na lista)',
  (await listar(admin)).some(t => t.id === OS_FORA));

// ── 6. Acompanhamento público não mostra o campo ─────────────────────────────────
const r6 = await chamar({ method: 'GET', query: { tracking: TOKEN_PUBLICO } });
check('6 o acompanhamento público responde 200 com a OS', r6.status === 200 && r6.json?.ticket?.id === OS_GESTOR, r6.raw.slice(0, 200));
check('6 o ticket público não tem a chave vendorIds', r6.json?.ticket && !('vendorIds' in r6.json.ticket),
  Object.keys(r6.json?.ticket || {}).join(','));
check('6 nem o id do terceiro aparece em lugar nenhum da resposta',
  !r6.raw.includes('vendorIds') && !r6.raw.includes('gesso-silva'));

await limpar();

// ── Fim ──────────────────────────────────────────────────────────────────────────
const ESPERADOS = 29; // 30 → 29 (04/12/2026): saiu "Diretor com o próprio id em vendorIds", coberto pelo 403 do papel aposentado.
const passaram = results.filter(r => r.pass).length;
console.log(`\n${passaram}/${results.length} verificações passaram (esperadas: ${ESPERADOS})`);
if (passaram !== ESPERADOS || results.length !== ESPERADOS) process.exitCode = 1;
process.exit(process.exitCode || 0);
