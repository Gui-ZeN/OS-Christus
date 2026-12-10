/**
 * CASOS DE ATAQUE — POST /api/tickets?route=acao, acao 'escrever' (F2.2a, 03/12/2026).
 *
 * Os 36 casos são do parecer do `seguranca` (M1–M9); cada verificação leva o número do
 * caso ("#12"). Escrito ANTES da implementação: rodado contra 387df58, quase tudo falha.
 *
 * A ação: `{ id, acao: 'escrever', chave: 'nota-<uuid>', dados: { modo, texto, anexos? } }`,
 * modo `interna` | `solicitante`. O servidor monta a entrada (tipo, visibilidade, canal,
 * remetente, hora) e remonta cada anexo a partir do bucket.
 *
 * ⚠️ 04/12/2026: o papel Diretor e a mensagem à Diretoria foram aposentados (decisão do
 * dono). O modo `diretoria` virou `modo-invalido`, o cadastro 'Diretor' do seed é 403 na
 * autenticação e os gatilhos `EMAIL-DIRETORIA-*` são recusados. Os casos que provavam o
 * fechamento do Diretor (M1a, M1b, M2 por papel) passaram a provar que ele não entra.
 *
 * Também aqui, porque é o mesmo fechamento: o PATCH que deixa de aceitar anexo (M5), o
 * Diretor que deixa de responder ao solicitante pelo PATCH (M1a) e pelo e-mail (M1b), e
 * os anexos do e-mail (M2). E-mail com o Gmail FALSO (só o transporte, como em
 * corrente-de-email.mjs): nenhum e-mail real sai.
 *
 * Handlers chamados direto, como em acao-trocar-etapa.mjs.
 * Pré-requisitos: emulador (auth 9099 + firestore 8080 + storage 9199) e `npm run dev:seed`.
 * ⚠️ Confira a contagem final: suíte que não roda nada também sai 0.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= '127.0.0.1:9199';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';
// Gmail falso: credenciais de mentira, transporte substituído abaixo.
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'os@christus.com.br';

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { createHash, randomUUID } from 'node:crypto';

const ch = n => String.fromCharCode(n);
const CR = ch(13), LF = ch(10), TAB = ch(9);

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// ── o Gmail falso ────────────────────────────────────────────────────────────
const enviados = [];
function lerRaw(raw) {
  const texto = Buffer.from(String(raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const headers = {};
  for (const linha of texto.split('\r\n\r\n')[0].split('\r\n')) {
    const i = linha.indexOf(':');
    if (i > 0) headers[linha.slice(0, i).trim()] = linha.slice(i + 1).trim();
  }
  const anexos = [...texto.matchAll(/Content-Disposition: attachment; filename="([^"]*)"/g)].map(m => m[1]);
  return { headers, anexos };
}
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        enviados.push(lerRaw(requestBody.raw));
        return { data: { id: `gmail-${enviados.length}`, threadId: requestBody.threadId || `gthread-${enviados.length}` } };
      },
      list: async () => ({ data: { messages: [] } }),
      get: async () => { throw new Error('sem mensagens'); },
      attachments: { get: async () => ({ data: { data: '' } }) },
    },
  },
});

initializeApp({ projectId: 'os-christus', storageBucket: 'os-christus.appspot.com' });
const db = getFirestore();
const bucket = getStorage().bucket();
const { default: tickets } = await import('../../api/tickets.js');
const { default: mail } = await import('../../api/mail.js');
const { CODIGOS_DE_RECUSA_DA_ACAO: CODIGOS = {} } = await import('../../api/_lib/acoesDaOs.js');
const { ticketHistoryEntryRef } = await import('../../api/_lib/tickets.js');

const recusasDaAcao = [];
function chamar(handler, { method, query = {}, token, body }) {
  const req = { method, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = payload;
        try { json = JSON.parse(payload); } catch { /* corpo não-JSON fica como veio */ }
        if (query.route === 'acao' && json?.ok === false) recusasDaAcao.push({ status: res.statusCode, json });
        resolve({ status: res.statusCode, json });
      },
    };
    handler(req, res).catch(reject);
  });
}
const acao = (token, body) => chamar(tickets, { method: 'POST', query: { route: 'acao' }, token, body });
const patch = (token, body) => chamar(tickets, { method: 'PATCH', token, body });
const enviarEmail = (token, body) => chamar(mail, { method: 'POST', query: { route: 'send' }, token, body });
const chave = () => `nota-${randomUUID()}`;
const escrever = (token, id, dados, k = chave()) => acao(token, { id, acao: 'escrever', chave: k, dados });

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
async function login(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}
async function contaComPapel(role) {
  const email = `papel.${role.toLowerCase()}.${Date.now()}@test.local`;
  const r = await fetch(`${AUTH}:signUp?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  await db.collection('users').doc(`user-${role}-escrever`).set({ name: role, email, authUid: j.localId, role, status: 'Ativo', active: true, regionIds: ['universidade'], siteIds: ['pql3'] });
  return j.idToken;
}

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const OS = Array.from({ length: 16 }, (_, i) => `OS-9938${String(i).padStart(2, '0')}`);
const [A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P] = OS;
const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const historico = async id => (await db.collection('tickets').doc(id).collection('historyEntries').get()).docs.map(d => d.data());
const auditoria = async id => (await db.collection('auditLogs').where('entityId', '==', id).get()).docs.map(d => d.data());
const token = id => `trk_escrever_${id.slice(-2)}`;
const paginaPublica = async id => chamar(tickets, { method: 'GET', query: { tracking: token(id) } });

async function limparArquivos(id) {
  const [files] = await bucket.getFiles({ prefix: 'attachments/tickets/' }).catch(() => [[]]);
  for (const f of files) if (f.name.split('/')[3] === id) await f.delete().catch(() => {});
}
async function limpar() {
  for (const id of OS) {
    const ref = db.collection('tickets').doc(id);
    for (const sub of ['historyEntries', 'payments']) {
      for (const d of (await ref.collection(sub).get()).docs) await d.ref.delete();
    }
    await ref.delete().catch(() => {});
    // `emailOutbox`: desde a F2.2b-1 o modo solicitante enfileira um item por resposta. Sem
    // apagar, os pendentes daqui disputam a passada do worker dos testes seguintes
    // (nova-os-pela-fila entregava 1 dos seus 2 — achado do auditor, 10/12).
    for (const [col, campo] of [['auditLogs', 'entityId'], ['emailEvents', 'ticketId'], ['emailOutbox', 'ticketId']]) {
      for (const d of (await db.collection(col).where(campo, '==', id).get()).docs) await d.ref.delete();
    }
    for (const doc of [id, `${id}__director`]) await db.collection('emailThreads').doc(doc).delete().catch(() => {});
    await limparArquivos(id);
  }
}
async function semear(id, extra = {}) {
  const ref = db.collection('tickets').doc(id);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.set({
    subject: 'Teste da ação escrever', status: 'Em andamento', sede: 'PQL3',
    regionId: 'universidade', siteId: 'pql3', region: 'universidade',
    requester: 'Solicitante Teste', requesterEmail: 'sol@cliente.example',
    trackingToken: token(id), time: dias(-20), createdAt: dias(-20), stageEnteredAt: dias(-2),
    history: [], historySubcollectionReady: true,
    ...extra,
  });
}
async function foto(id) {
  const d = await ler(id);
  return { nHist: (await historico(id)).length, nEmb: (d?.history || []).length, anexos: JSON.stringify(d?.attachments ?? null) };
}
async function intacta(id, antes) {
  const depois = await foto(id);
  return depois.nHist === antes.nHist && depois.nEmb === antes.nEmb && depois.anexos === antes.anexos;
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
let seq = 0;
async function subir(id, pasta, { nome = 'foto.png', conteudo = PNG, tipo = 'image/png' } = {}) {
  seq += 1;
  const path = `attachments/tickets/${pasta.replace('<OS>', id)}/${Date.now()}-${String(seq).padStart(8, '0')}-${nome}`;
  await bucket.file(path).save(conteudo, { resumable: false, contentType: tipo, metadata: { contentType: tipo } });
  return path;
}
const msg = (id, canal = 'internal') => `messages/<OS>/${canal}`;

await limpar();
for (const id of OS) await semear(id);

const admin = await login('admin@test.local');
const gestor = await login('gestor.e2e@test.local');
const diretor = await login('diretor.e2e@test.local');
const usuario = await login('usuario.pe@test.local');
const coordenador = await contaComPapel('Coordenador');
let antes, r, k, h;

// ═══ 1–3. Papel, autoria e papel por modo (M3)
antes = await foto(A);
r = await acao(null, { id: A, acao: 'escrever', chave: chave(), dados: { modo: 'interna', texto: 'oi' } });
check('#1 sem token → 401, OS intacta', r.status === 401 && await intacta(A, antes), `HTTP ${r.status}`);
for (const [papel, tk] of [['Usuario', usuario], ['papel desconhecido', coordenador]]) {
  for (const modo of ['interna', 'solicitante']) {
    r = await escrever(tk, A, { modo, texto: 'oi' });
    check(`#2 ${papel} com ${modo} → 403, OS intacta`, r.status === 403 && await intacta(A, antes), `HTTP ${r.status} ${r.json?.codigo}`);
  }
}
await semear(C, { regionId: 'regiao-sul', siteId: 'sul3', region: 'regiao-sul', sede: 'SUL3' });
for (const [desc, id, texto] of [['na OS dele', A, 'resposta'], ['fora do escopo', C, 'resposta'], ['OS inexistente', 'OS-9999998', 'resposta'], ['fora do escopo e texto vazio', C, '']]) {
  r = await escrever(diretor, id, { modo: 'solicitante', texto });
  check(`#3 Diretor (papel aposentado) com solicitante ${desc} → 403 "Papel sem acesso." (sem ler a OS)`, r.status === 403 && r.json?.error === 'Papel sem acesso.', `HTTP ${r.status} ${r.json?.error}`);
}
check('#3 nada gravado na OS do Diretor', await intacta(A, antes));

// ═══ 4. Modo: nome exato, nada de apelido (M3)
// A6 (04/12/2026): `diretoria` e as grafias dele também; e a mensagem não cita a Diretoria.
for (const modo of ['Solicitante', ' interna', 'interna ', 'public', 'tech', 'internal', 'director', 'diretoria', 'Diretoria', ' diretoria',
  ['interna'], { modo: 'interna' }, '__proto__', 'constructor', 'toString', null, undefined, 1]) {
  r = await escrever(gestor, A, { modo, texto: 'oi' });
  check(`#4 modo ${JSON.stringify(modo)} → 400 modo-invalido`, r.status === 400 && r.json?.codigo === 'modo-invalido' && !/diretoria/i.test(r.json?.error || '')
    && await intacta(A, antes), `HTTP ${r.status} ${r.json?.codigo} ${r.json?.error}`);
}

// ═══ 5. O servidor decide tipo, visibilidade, canal, remetente, hora e id (M8)
const inicio = Date.now();
for (const [modo, esperado] of [
  ['interna', { type: 'internal', visibility: 'internal', channel: undefined }],
  ['solicitante', { type: 'tech', visibility: 'public', channel: 'public' }],
]) {
  k = chave();
  r = await acao(gestor, {
    id: B, acao: 'escrever', chave: k, actor: 'Diretoria', sender: 'Sistema', ator: { role: 'Admin' },
    dados: { modo, texto: `forja ${modo}`, type: 'system', visibility: modo === 'solicitante' ? 'internal' : 'public', channel: 'x',
      sender: 'Diretoria', time: '2020-01-01T00:00:00Z', id: 'forjado', acao: { tipo: 'trocar-etapa' } },
  });
  h = (await historico(B)).find(x => x.id === k);
  const t = h?.time?.toMillis?.() ?? 0;
  check(`#5 ${modo}: entrada conforme M8, remetente do token, hora do servidor, id = chave`,
    r.status === 200 && h?.type === esperado.type && h?.visibility === esperado.visibility && h?.channel === esperado.channel
    && /\(Gestor\)$/.test(h?.sender || '') && !/Diretoria|Sistema/.test(h?.sender || '') && t >= inicio - 5000 && t <= Date.now() + 5000
    && h?.acao?.tipo === 'escrever' && !(await historico(B)).some(x => x.id === 'forjado'),
    `HTTP ${r.status} ${JSON.stringify({ type: h?.type, visibility: h?.visibility, channel: h?.channel, sender: h?.sender })}`);
}
check('#5 resposta {ok, ticket} pelo serializador (sem avaliacaoToken)', r.json?.ok === true && Boolean(r.json?.ticket) && !('avaliacaoToken' in (r.json?.ticket || {})));

// ═══ 6–8. O que chega ao acompanhamento público
await semear(D);
r = await escrever(gestor, D, { modo: 'interna', texto: 'OS encerrada. SENTINELA-INTERNA-6' });
let pagina = await paginaPublica(D);
check('#6 nota interna com "OS encerrada." → 200 e ausente do ?tracking=', r.status === 200 && pagina.status === 200
  && !JSON.stringify(pagina.json).includes('SENTINELA-INTERNA-6'), `ação ${r.status} página ${pagina.status}`);
// O modo da Diretoria saiu (04/12/2026): o que era o #7 agora é recusa, e nada é gravado.
antes = await foto(D);
r = await escrever(gestor, D, { modo: 'diretoria', texto: 'Execução iniciada. SENTINELA-DIRETORIA-7' });
check('#7 diretoria (aposentado) → 400 modo-invalido, nada gravado', r.status === 400 && r.json?.codigo === 'modo-invalido' && await intacta(D, antes)
  && !(await historico(D)).some(x => /SENTINELA-DIRETORIA-7/.test(x.text || '')), `HTTP ${r.status} ${r.json?.codigo}`);
const fotoPublica = await subir(D, msg(D, 'public'), { nome: 'SENTINELA-NOME-8.png' });
r = await escrever(gestor, D, { modo: 'solicitante', texto: 'Resposta SENTINELA-PUBLICA-8', anexos: [{ path: fotoPublica, name: 'SENTINELA-NOME-8.png' }] });
pagina = await paginaPublica(D);
const linha8 = (pagina.json?.ticket?.history || []).find(x => /SENTINELA-PUBLICA-8/.test(x.text || ''));
const pag8 = JSON.stringify(pagina.json);
check('#8 solicitante com anexo: o rastreio mostra texto, remetente e hora', r.status === 200 && Boolean(linha8?.text) && Boolean(linha8?.sender) && Boolean(linha8?.time), JSON.stringify(linha8));
check('#8 …e não mostra attachments, path, nome do arquivo, e-mail nem acao', Boolean(linha8) && !('attachments' in linha8) && !('acao' in linha8)
  && !pag8.includes('SENTINELA-NOME-8') && !pag8.includes(fotoPublica) && !pag8.includes('sol@cliente.example') && !pag8.includes('"impressao"'),
  Object.keys(linha8 || {}).join(','));

// ═══ 9. Fora do escopo = inexistente (R3), inclusive com texto vazio
for (const texto of ['ola', '']) {
  antes = await foto(C);
  const fora = await escrever(gestor, C, { modo: 'interna', texto });
  const inexistente = await escrever(gestor, 'OS-9999999', { modo: 'interna', texto });
  check(`#9 fora do escopo = inexistente (texto ${JSON.stringify(texto)}) → 404 nao-encontrada idêntico`, fora.status === 404
    && fora.json?.codigo === 'nao-encontrada' && JSON.stringify(fora.json) === JSON.stringify(inexistente.json) && await intacta(C, antes),
    `${fora.status}/${inexistente.status} ${fora.json?.codigo}`);
}
check('#9 só a auditoria distingue (fora-do-escopo)', (await auditoria(C)).some(a => a.action === 'tickets.acao.rejected' && a.before?.motivo === 'fora-do-escopo' && a.before?.acao === 'escrever'));
check('#9 Admin alcança qualquer região', (await escrever(admin, C, { modo: 'interna', texto: 'admin' })).status === 200);

// ═══ 10–15. Texto (M6)
antes = await foto(E);
for (const [desc, texto] of [['NUL', `a${ch(0)}b`], ['ESC', `a${ch(0x1b)}[31mb`], ['U+202E', `ok${ch(0x202e)}gnp.exe`], ['U+2066', `a${ch(0x2066)}b`], ['NEL (C1)', `a${ch(0x85)}b`], ['DEL', `a${ch(0x7f)}`], ['não-string', { toString: () => 'x' }], ['array', ['x']]]) {
  r = await escrever(gestor, E, { modo: 'interna', texto });
  check(`#10 texto com ${desc} → 400 texto-invalido, nada gravado`, r.status === 400 && r.json?.codigo === 'texto-invalido' && await intacta(E, antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
k = chave();
r = await escrever(gestor, E, { modo: 'interna', texto: `linha 1${CR}${LF}linha 2${CR}linha 3${TAB}coluna` }, k);
h = (await historico(E)).find(x => x.id === k);
check('#11 texto do Outlook (\\r\\n, \\r, \\t) → 200, gravado com \\n e espaço', r.status === 200 && h?.text === `linha 1${LF}linha 2${LF}linha 3 coluna`, JSON.stringify(h?.text));
antes = await foto(E);
for (const [desc, texto] of [['vazio', ''], ['só espaço', '   \n  '], ['só invisível', `${ch(0x200b)}${ch(0xfeff)}${ch(0x2060)}`], ['ausente', undefined], ['null', null]]) {
  r = await escrever(gestor, E, { modo: 'interna', texto });
  check(`#12 texto ${desc} sem anexo → 400 texto-vazio`, r.status === 400 && r.json?.codigo === 'texto-vazio' && await intacta(E, antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
const soAnexo = await subir(E, msg(E));
k = chave();
r = await escrever(gestor, E, { modo: 'interna', texto: '', anexos: [{ path: soAnexo, name: 'foto.png' }] }, k);
h = (await historico(E)).find(x => x.id === k);
check('#13 só anexo → 200, entrada com o anexo', r.status === 200 && h?.attachments?.length === 1 && h.attachments[0].path === soAnexo && typeof h.text === 'string', `HTTP ${r.status}`);
antes = await foto(E);
r = await escrever(gestor, E, { modo: 'interna', texto: 'x'.repeat(5001) });
check('#14 5.001 caracteres → 400 texto-invalido, sem cortar nem gravar', r.status === 400 && r.json?.codigo === 'texto-invalido' && await intacta(E, antes), `HTTP ${r.status} ${r.json?.codigo}`);
k = chave();
r = await escrever(gestor, E, { modo: 'interna', texto: 'é'.repeat(5000) }, k);
check('#14 exatamente 5.000 → 200, inteiro', r.status === 200 && (await historico(E)).find(x => x.id === k)?.text?.length === 5000, `HTTP ${r.status}`);
const html = '<b>negrito</b> <script>alert(1)</script> <img src=x onerror=alert(2)> https://evil.example/?a=1&b=2 javascript:alert(3)';
k = chave();
r = await escrever(gestor, E, { modo: 'solicitante', texto: html }, k);
check('#15 HTML e URL gravados literais', r.status === 200 && (await historico(E)).find(x => x.id === k)?.text === html, `HTTP ${r.status}`);

// ═══ 16–22. Anexos (M4)
antes = await foto(F);
const deOutraOs = await subir(G, msg(G, 'public'));
r = await escrever(gestor, F, { modo: 'interna', texto: 'x', anexos: [{ path: deOutraOs, name: 'a.png' }] });
check('#16 anexo de outra OS → 400 anexo-invalido', r.status === 400 && r.json?.codigo === 'anexo-invalido' && await intacta(F, antes), `HTTP ${r.status} ${r.json?.codigo}`);
for (const pasta of ['payments/<OS>/p1', 'orcamentos/<OS>', 'contracts/<OS>/c1', 'quotes/<OS>/initial-1/q1', 'pdfs/<OS>', 'images/<OS>', 'inbound/<OS>']) {
  const outra = await subir(F, pasta, { nome: 'doc.pdf', conteudo: PDF, tipo: 'application/pdf' });
  for (const [papel, tk] of [['Gestor', gestor], ['Admin', admin]]) {
    r = await escrever(tk, F, { modo: 'interna', texto: 'x', anexos: [{ path: outra, name: 'doc.pdf' }] });
    check(`#17 anexo de ${pasta.split('/')[0]} da mesma OS (${papel}) → 400`, r.status === 400 && r.json?.codigo === 'anexo-invalido' && await intacta(F, antes), `HTTP ${r.status}`);
  }
}
const base = `attachments/tickets/messages/${F}`;
for (const torto of [`${base}/public/../internal/x.png`, `${base}/public/..`, `${base}/public/%2e%2e`, `${base}/public/%2e%2e/x.png`,
  `${base}/public\\x.png`, `${base}//public/x.png`, `${base}/public//x.png`, `${base}/public/a/b.png`, `${base}/Public/x.png`, `${base}/x/x.png`,
  `/${base}/public/x.png`, `${base}/public/x.png `, `${base}/public/.hidden`, `attachments/tickets/messages/${F.toLowerCase()}/public/x.png`,
  `attachments/tickets/messages/${F}x/public/x.png`, 123, null, ['a'], { path: 'x' }]) {
  r = await escrever(admin, F, { modo: 'interna', texto: 'x', anexos: [{ path: torto, name: 'x.png' }] });
  check(`#18 caminho torto ${JSON.stringify(torto).slice(-40)} → 400`, r.status === 400 && r.json?.codigo === 'anexo-invalido' && await intacta(F, antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
for (const anexos of ['x', { path: 'x' }, [null], ['x'], [[]]]) {
  r = await escrever(gestor, F, { modo: 'interna', texto: 'x', anexos });
  check(`#18 anexos malformado ${JSON.stringify(anexos)} → 400`, r.status === 400 && r.json?.codigo === 'anexo-invalido', `HTTP ${r.status} ${r.json?.codigo}`);
}
const valido = await subir(F, msg(F));
for (const [desc, name] of [['com controle', `a${ch(0)}.png`], ['com bidi', `x${ch(0x202e)}gnp.exe`], ['longo demais', `${'n'.repeat(181)}`], ['não-string', { a: 1 }]]) {
  r = await escrever(gestor, F, { modo: 'interna', texto: 'x', anexos: [{ path: valido, name }] });
  check(`#18 nome ${desc} → 400 anexo-invalido`, r.status === 400 && r.json?.codigo === 'anexo-invalido' && await intacta(F, antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
r = await escrever(gestor, F, { modo: 'interna', texto: 'x', anexos: [{ path: `${base}/internal/999-00000000-nao-existe.png`, name: 'x.png' }] });
check('#19 arquivo inexistente no bucket → 400 anexo-invalido, nada gravado', r.status === 400 && r.json?.codigo === 'anexo-invalido' && await intacta(F, antes), `HTTP ${r.status} ${r.json?.codigo}`);
const forjavel = await subir(F, msg(F, 'public'), { nome: 'laudo.pdf', conteudo: PDF, tipo: 'application/pdf' });
const pagamentoDeF = await subir(F, 'payments/<OS>/p1', { nome: 'comprovante.pdf', conteudo: PDF, tipo: 'application/pdf' });
k = chave();
r = await escrever(gestor, F, { modo: 'interna', texto: 'forja', anexos: [{
  path: forjavel, name: 'laudo.pdf', driveFileId: 'DRIVE-ROUBADO', archived: true, archivedAt: '2020-01-01', url: 'javascript:alert(1)',
  attachmentPath: pagamentoDeF, signedFilePath: pagamentoDeF, contentType: 'text/html', size: 1, category: 'closure_report', id: 'forjado',
}] }, k);
const naEntrada = (await historico(F)).find(x => x.id === k)?.attachments?.[0];
const naOs = ((await ler(F)).attachments || []).find(a => a.path === forjavel);
const proibidos = ['driveFileId', 'archived', 'archivedAt', 'attachmentPath', 'signedFilePath'];
check('#20 campos só-do-servidor forjados: gravado sem eles (entrada e OS)', r.status === 200 && Boolean(naEntrada) && Boolean(naOs)
  && proibidos.every(c => !(c in naEntrada) && !(c in naOs)) && naEntrada.url === '' && naOs.url === '', `HTTP ${r.status} ${JSON.stringify(naEntrada)}`);
check('#20 contentType e size vêm do bucket', naEntrada?.contentType === 'application/pdf' && naEntrada?.size === PDF.length
  && naOs?.contentType === 'application/pdf' && naOs?.size === PDF.length && naEntrada?.category === 'attachment', `${naEntrada?.contentType} ${naEntrada?.size}`);
antes = await foto(F);
const onze = [];
for (let i = 0; i < 11; i++) onze.push({ path: await subir(F, msg(F)), name: `f${i}.png` });
r = await escrever(gestor, F, { modo: 'interna', texto: 'x', anexos: onze });
check('#21 11 anexos → 400 anexos-demais', r.status === 400 && r.json?.codigo === 'anexos-demais' && await intacta(F, antes), `HTTP ${r.status} ${r.json?.codigo}`);
k = chave();
r = await escrever(gestor, F, { modo: 'interna', texto: 'repetido', anexos: [onze[0], { ...onze[0], name: 'outro-nome.png' }] }, k);
const nNaOs = ((await ler(F)).attachments || []).filter(a => a.path === onze[0].path).length;
check('#21 o mesmo caminho 2× → 200, um só gravado (entrada e OS)', r.status === 200 && (await historico(F)).find(x => x.id === k)?.attachments?.length === 1 && nNaOs === 1, `HTTP ${r.status} naOs=${nNaOs}`);
r = await escrever(gestor, F, { modo: 'interna', texto: 'de novo, outra nota', anexos: [onze[0]] });
check('#21 caminho já gravado na OS não se repete em ticket.attachments', r.status === 200 && ((await ler(F)).attachments || []).filter(a => a.path === onze[0].path).length === 1, `HTTP ${r.status}`);
const colada = await subir(F, msg(F, 'internal'));
r = await escrever(gestor, F, { modo: 'solicitante', texto: 'imagem colada', anexos: [{ path: colada, name: 'colada.png' }] });
check('#22 solicitante com imagem de messages/<OS>/internal → 200', r.status === 200, `HTTP ${r.status} ${r.json?.codigo}`);

// ═══ 23. Escrita perdida: o anexo de B não some quando A escreve com a tela velha
await semear(H, { attachments: [{ id: 'z', name: 'antigo.pdf', path: `attachments/tickets/pdfs/${H}/antigo.pdf`, url: '' }] });
const deB = await subir(H, msg(H));
const deA = await subir(H, msg(H));
r = await escrever(admin, H, { modo: 'interna', texto: 'B anexou', anexos: [{ path: deB, name: 'b.png' }] });
const r2 = await escrever(gestor, H, { modo: 'interna', texto: 'A anexou (tela aberta antes)', anexos: [{ path: deA, name: 'a.png' }] });
const caminhosH = ((await ler(H)).attachments || []).map(a => a.path);
check('#23 B grava um anexo; A escreve depois → os dois (e o antigo) em ticket.attachments', r.status === 200 && r2.status === 200
  && [deB, deA, `attachments/tickets/pdfs/${H}/antigo.pdf`].every(p => caminhosH.includes(p)) && caminhosH.length === 3, JSON.stringify(caminhosH));

// ═══ 24–26. Idempotência (M7)
k = chave();
r = await escrever(gestor, I, { modo: 'interna', texto: '  primeira  ' }, k);
const nAntes = (await historico(I)).length;
const nEmbAntes = ((await ler(I)).history || []).length;
r = await escrever(gestor, I, { modo: 'interna', texto: 'primeira' }, k);
check('#24 mesma chave, mesmo pedido (texto normalizado) → 200 repetida, nada duplicado', r.status === 200 && r.json?.repetida === true
  && (await historico(I)).length === nAntes && ((await ler(I)).history || []).length === nEmbAntes, `HTTP ${r.status} ${JSON.stringify(r.json?.repetida)}`);
for (const [desc, dados] of [['outro texto', { modo: 'interna', texto: 'segunda' }], ['outro modo', { modo: 'solicitante', texto: 'primeira' }]]) {
  r = await escrever(gestor, I, dados, k);
  check(`#24 mesma chave, ${desc} → 409 chave-em-uso`, r.status === 409 && r.json?.codigo === 'chave-em-uso' && (await historico(I)).length === nAntes, `HTTP ${r.status} ${r.json?.codigo}`);
}
// Entradas alheias com o MESMO id (`nota-<uuid>`): gravadas por outro caminho (PATCH, inbound).
for (const [desc, alheia] of [
  ['avaliação', { type: 'customer', text: 'Avaliação do solicitante: 2 estrelas', visibility: 'public' }],
  ['dropped', { type: 'system', text: 'E-mail descartado', visibility: 'internal' }],
  ['troca de etapa', { type: 'system', text: 'OS encerrada.', visibility: 'public', acao: { tipo: 'trocar-etapa', chave: 'etapa-x', impressao: 'y' } }],
  ['linha pública da etapa', { type: 'system', text: 'Execução iniciada.', visibility: 'public' }],
]) {
  const kAlheia = chave();
  const refAlheia = ticketHistoryEntryRef(db.collection('tickets').doc(I), kAlheia);
  await refAlheia.set({ id: kAlheia, ticketId: I, sender: 'Outro', time: new Date(), ...alheia });
  const ref = await refAlheia.get();
  const antesAlheia = JSON.stringify(ref.exists ? ref.data() : null);
  r = await escrever(gestor, I, { modo: 'interna', texto: 'sobrescrever?' }, kAlheia);
  const depoisAlheia = JSON.stringify((await refAlheia.get()).data());
  check(`#24 chave de entrada alheia (${desc}) → 409, entrada intacta`, ref.exists && r.status === 409 && r.json?.codigo === 'chave-em-uso' && antesAlheia === depoisAlheia, `HTTP ${r.status} ${r.json?.codigo}`);
}
const uuid = randomUUID();
for (const [desc, kk] of [['maiúscula', `nota-${uuid.toUpperCase()}`], ['NOTA- maiúsculo', `NOTA-${uuid}`], ['com \\n', `nota-${uuid}\n`], ['prefixo etapa-', `etapa-${uuid}`],
  ['etapa-…-publica', `etapa-${uuid}-publica`], ['avaliacao-', `avaliacao-${uuid}`], ['dropped-', `dropped-${uuid}`], ['dup-', `dup-${uuid}`],
  ['sufixo', `nota-${uuid}-x`], ['vazia', ''], ['não-string', [`nota-${uuid}`]]]) {
  antes = await foto(I);
  r = await acao(gestor, { id: I, acao: 'escrever', chave: kk, dados: { modo: 'interna', texto: 'x' } });
  check(`#24 chave ${desc} → 400 chave-invalida`, r.status === 400 && r.json?.codigo === 'chave-invalida' && await intacta(I, antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
k = chave();
const [c1, c2] = await Promise.all([
  escrever(gestor, J, { modo: 'interna', texto: 'duplo clique' }, k),
  escrever(gestor, J, { modo: 'interna', texto: 'duplo clique' }, k),
]);
const entradasJ = (await historico(J)).filter(x => x.id === k).length;
const embJ = ((await ler(J)).history || []).filter(x => x.id === k).length;
const audJ = (await auditoria(J)).filter(a => a.action === 'tickets.escrever').length;
check('#25 duas chamadas simultâneas, mesma chave → 1 entrada, 1 auditoria', c1.status === 200 && c2.status === 200
  && [c1.json?.repetida, c2.json?.repetida].filter(Boolean).length === 1 && entradasJ === 1 && embJ === 1 && audJ === 1,
  `${c1.status}/${c2.status} entradas=${entradasJ} embutidas=${embJ} auditorias=${audJ}`);
r = await escrever(gestor, K, { modo: 'interna', texto: 'duplo clique' }, k);
check('#26 a mesma chave em outra OS → as duas gravam', r.status === 200 && !r.json?.repetida && (await historico(K)).some(x => x.id === k) && (await historico(J)).some(x => x.id === k), `HTTP ${r.status}`);

// ═══ 27. Auditoria sem o texto (M9)
const segredo = `SENTINELA-TEXTO-${randomUUID()}`;
const anexo27 = await subir(K, msg(K));
k = chave();
r = await escrever(gestor, K, { modo: 'solicitante', texto: `${segredo} com mais texto`, anexos: [{ path: anexo27, name: 'f.png' }] }, k);
await escrever(gestor, K, { modo: 'interna', texto: `${segredo}${ch(0)}` }); // recusa também não leva o texto
const audK = await auditoria(K);
const aud27 = audK.find(a => a.action === 'tickets.escrever' && a.after?.chave === k);
check('#27 auditoria tickets.escrever: modo, chave, tamanho, nº de anexos e caminhos', r.status === 200 && aud27?.after?.modo === 'solicitante'
  && aud27?.after?.tamanho === [...`${segredo} com mais texto`].length && aud27?.after?.anexos === 1 && aud27?.after?.caminhos?.[0] === anexo27
  && /Gestor/.test(aud27?.actor || ''), JSON.stringify(aud27?.after));
check('#27 nenhuma auditoria da OS contém o texto', audK.length > 0 && !JSON.stringify(audK).includes(segredo), `${audK.length} registros`);

// ═══ 28–30. PATCH (M5, M1a)
await semear(L, { attachments: [{ id: 'z', name: 'antigo.pdf', path: `attachments/tickets/pdfs/${L}/antigo.pdf`, url: '' }] });
for (const [papel, tk] of [['Gestor', gestor], ['Admin', admin]]) {
  antes = await foto(L);
  r = await patch(tk, { id: L, updates: { attachments: [], history: [{ id: `x-${randomUUID()}`, type: 'internal', text: 'junto', time: new Date() }] } });
  check(`#28 PATCH com attachments no topo (${papel}) → 409 campo-aposentado, nada gravado`, r.status === 409 && r.json?.codigo === 'campo-aposentado' && await intacta(L, antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
antes = await foto(L);
r = await patch(diretor, { id: L, updates: { attachments: [], history: [{ id: `x-${randomUUID()}`, type: 'internal', text: 'junto', time: new Date() }] } });
check('#28 PATCH com attachments (Diretor, papel aposentado) → 403 antes de tudo, nada gravado', r.status === 403 && await intacta(L, antes), `HTTP ${r.status}`);
check('#28 a recusa é auditada', (await auditoria(L)).some(a => a.action === 'tickets.update.rejected' && a.before?.motivo === 'campo-aposentado'));
const fotoL = await subir(L, msg(L));
antes = await foto(L);
r = await patch(gestor, { id: L, updates: { history: [{ id: `x-${randomUUID()}`, type: 'internal', text: 'nota nova', time: new Date(), attachments: [{ path: fotoL, name: 'f.png' }] }] } });
check('#29 PATCH com history[].attachments (entrada nova) → 409 campo-aposentado, nada gravado', r.status === 409 && r.json?.codigo === 'campo-aposentado' && await intacta(L, antes), `HTTP ${r.status} ${r.json?.codigo}`);
check('#29 a recusa é auditada', (await auditoria(L)).some(a => a.action === 'tickets.update.rejected' && a.before?.motivo === 'campo-aposentado' && /history/.test(a.before?.detalhe || '')));
// Fluxo legítimo que continua no PATCH até a F2.4: a tela reenvia o histórico INTEIRO, com as
// entradas antigas (que têm anexo), mais a nova sem anexo.
k = chave();
await escrever(gestor, L, { modo: 'interna', texto: 'com anexo', anexos: [{ path: fotoL, name: 'f.png' }] }, k);
const velhas = ((await ler(L)).history || []).map(x => ({ ...x, time: x.time?.toDate?.()?.toISOString?.() || x.time }));
r = await patch(gestor, { id: L, updates: { responsible: 'gestor.e2e@test.local', history: [...velhas, { id: `x-${randomUUID()}`, type: 'internal', text: 'responsável definido', time: new Date() }] } });
check('#29 (legítimo) PATCH que reenvia entradas antigas com anexo + uma nova sem anexo → 200', r.status === 200, `HTTP ${r.status} ${r.json?.codigo || r.json?.error}`);
const fachada = `x-${randomUUID()}`;
r = await patch(diretor, { id: M, updates: { history: [{ id: fachada, type: 'tech', visibility: 'public', text: 'Resposta do Diretor SENTINELA-30', time: new Date() }] } });
h = (await historico(M)).find(x => x.id === fachada);
pagina = await paginaPublica(M);
check('#30 PATCH do Diretor (papel aposentado) com tech público → 403, nada gravado, ausente do rastreio', r.status === 403 && !h
  && !JSON.stringify(pagina.json).includes('SENTINELA-30'), `HTTP ${r.status}`);
const doGestor = `x-${randomUUID()}`;
r = await patch(gestor, { id: M, updates: { history: [{ id: doGestor, type: 'tech', visibility: 'public', text: 'Resposta do Gestor PUBLICA-30', time: new Date() }] } });
pagina = await paginaPublica(M);
check('#30 (legítimo) PATCH do Gestor com tech público continua público até a tela migrar', r.status === 200 && JSON.stringify(pagina.json).includes('PUBLICA-30'), `HTTP ${r.status}`);

// ═══ 31–35. E-mail (M1b, M2), com o Gmail falso
await semear(N, {
  directorIds: ['user-director-e2e'], directorEmails: ['diretor.e2e@test.local'], directorCcEmails: ['cc.diretoria@christus.example'],
});
const pagamentoN = await subir(N, 'payments/<OS>/p1', { nome: 'comprovante.pdf', conteudo: PDF, tipo: 'application/pdf' });
await db.collection('tickets').doc(N).collection('payments').doc('p1').set({ id: 'p1', attachments: [{ id: 'pg', name: 'comprovante.pdf', path: pagamentoN }] });
const daNota = await subir(N, msg(N, 'internal'), { nome: 'laudo.pdf', conteudo: PDF, tipo: 'application/pdf' });
r = await escrever(gestor, N, { modo: 'interna', texto: 'Segue o laudo', anexos: [{ path: daNota, name: 'laudo.pdf' }] });
check('#35 Gestor escreve nota interna com anexo → 200 (o anexo passa a ter referência)', r.status === 200, `HTTP ${r.status} ${r.json?.codigo}`);
const semReferencia = await subir(N, msg(N, 'internal'), { nome: 'solto.pdf', conteudo: PDF, tipo: 'application/pdf' });
const anexoDoEmail = (path, name) => ({ path, name, contentType: 'application/pdf' });
// O corpo que a tela do Diretor mandava. A OS N guarda os campos antigos do diretor (dado
// morto): nem eles nem o corpo podem fazer sair e-mail.
const corpoDiretoria = extra => ({
  ticketId: N, trigger: 'EMAIL-DIRETORIA-SOLUCAO', skipDirectorFallback: true,
  variables: { ticket: { id: N, subject: 'Teste', sede: 'PQL3' } },
  templateData: { title: 'Atualização para a Diretoria', bodyText: 'Corpo da mensagem', skipGreeting: true },
  ...extra,
});
const ultimo = () => enviados.at(-1);
let nEnviados = enviados.length;
// #31 O Diretor (papel aposentado) é 403 em QUALQUER gatilho — inclusive os da Diretoria.
for (const [desc, corpo] of [
  ['EMAIL-NOVA-MENSAGEM ao solicitante', { ticketId: N, trigger: 'EMAIL-NOVA-MENSAGEM', toEmail: 'sol@cliente.example', templateData: { bodyText: 'oi', useBodyOnly: true } }],
  ['EMAIL-OS-ENCERRADA', { ticketId: N, trigger: 'EMAIL-OS-ENCERRADA', toEmail: 'sol@cliente.example' }],
  ['sem gatilho, só texto', { ticketId: N, toEmail: 'qualquer@evil.example', text: 'oi' }],
  ['só templateId', { ticketId: N, templateId: 'x', toEmail: 'qualquer@evil.example' }],
  ['gatilho com prefixo parecido', { ticketId: N, trigger: 'EMAIL-DIRETORIAX', toEmail: 'qualquer@evil.example', text: 'oi' }],
  ['EMAIL-DIRETORIA-QUALQUER', { ticketId: N, trigger: 'EMAIL-DIRETORIA-QUALQUER', toEmail: 'qualquer@evil.example', text: 'oi' }],
  ['EMAIL-DIRETORIA-SOLUCAO', corpoDiretoria({ toEmail: 'externo@evil.example', ccEmail: 'cc@evil.example' })],
  ['EMAIL-DIRETORIA-APROVACAO, cópia interna', corpoDiretoria({ trigger: 'EMAIL-DIRETORIA-APROVACAO', internalCopy: true, skipThread: true })],
]) {
  r = await enviarEmail(diretor, corpo);
  check(`#31 e-mail do Diretor (papel aposentado): ${desc} → 403, nada enviado`, r.status === 403 && enviados.length === nEnviados, `HTTP ${r.status} enviados+${enviados.length - nEnviados}`);
}
// #32 (era: o Diretor mandava à Diretoria só para os diretores da OS) — o gatilho saiu: nem o
// Gestor o usa, com destinatário do corpo ou com os da OS.
for (const [desc, corpo] of [
  ['toEmail/ccEmail externos', corpoDiretoria({ toEmail: 'externo@evil.example', ccEmail: 'cc@evil.example' })],
  ['sem destinatário (os da OS)', corpoDiretoria({})],
  ['cópia interna (o antigo plano B)', corpoDiretoria({ internalCopy: true, skipThread: true })],
]) {
  r = await enviarEmail(gestor, corpo);
  check(`#32 Gestor com EMAIL-DIRETORIA-SOLUCAO, ${desc} → 400 gatilho-aposentado, nada enviado`,
    r.status === 400 && r.json?.codigo === 'gatilho-aposentado' && enviados.length === nEnviados, `HTTP ${r.status} ${r.json?.codigo} enviados+${enviados.length - nEnviados}`);
}
check('#32 nenhuma conversa da Diretoria nasceu', !(await db.collection('emailThreads').doc(`${N}__director`).get()).exists);
// #33 (era: o anexo de pagamento saía do e-mail do Diretor por papel). Só Admin e Gestor
// enviam agora, e os dois leem toda pasta: o descarte por papel não tem mais quem o acione.
// O que segue valendo é a referência gravada (#34).
nEnviados = enviados.length;
r = await enviarEmail(gestor, { ticketId: N, trigger: 'EMAIL-NOVA-MENSAGEM', toEmail: 'sol@cliente.example', overrideConversationCopies: true,
  templateData: { title: 'x', bodyText: 'Segue', useBodyOnly: true }, attachments: [anexoDoEmail(semReferencia, 'solto.pdf')] });
check('#34 Gestor: anexo sem referência gravada → descartado', r.status === 200 && enviados.length === nEnviados + 1 && !ultimo().anexos.includes('solto.pdf'), `HTTP ${r.status} anexos=${JSON.stringify(ultimo()?.anexos)}`);
check('#34 o descarte fica registrado (sem-referencia)', (await auditoria(N)).some(a => a.action === 'email.anexo.descartado' && a.before?.path === semReferencia && a.before?.motivo === 'sem-referencia'));
nEnviados = enviados.length;
r = await enviarEmail(gestor, { ticketId: N, trigger: 'EMAIL-NOVA-MENSAGEM', toEmail: 'sol@cliente.example', overrideConversationCopies: true,
  templateData: { title: 'Gestor enviou uma mensagem', bodyText: 'Segue', useBodyOnly: true }, attachments: [anexoDoEmail(daNota, 'laudo.pdf'), anexoDoEmail(pagamentoN, 'comprovante.pdf')] });
check('#35 Gestor responde ao solicitante com anexos gravados (nota e pagamento) → os dois vão', r.status === 200 && enviados.length === nEnviados + 1
  && /sol@cliente\.example/.test(ultimo()?.headers?.To || '') && ultimo().anexos.includes('laudo.pdf') && ultimo().anexos.includes('comprovante.pdf'),
  `HTTP ${r.status} anexos=${JSON.stringify(ultimo()?.anexos)}`);
check('#35 o e-mail do diretor (dado morto na OS) não entrou no To nem no Cc',
  !/diretor\.e2e@test\.local|cc\.diretoria@christus\.example/.test(`${ultimo()?.headers?.To} ${ultimo()?.headers?.Cc}`), `To=${ultimo()?.headers?.To} Cc=${ultimo()?.headers?.Cc}`);
r = await escrever(gestor, N, { modo: 'solicitante', texto: 'Resposta legítima' });
check('#35 Gestor responde ao solicitante pela ação → 200, pública', r.status === 200 && (await historico(N)).some(x => x.text === 'Resposta legítima' && x.visibility === 'public'));

// ═══ Ressalva A do seguranca: referência de anexo registrada POR FORA de `attachments`.
// `findAttachmentReference` lê `path`/`attachmentPath`/`signedFilePath` em qualquer
// profundidade; uma entrada nova do PATCH com `meta.attachmentPath` virava referência e
// derrubava o "sem referência" do e-mail (M2) e o 409 do M5.
await semear(O);
const orfao = await subir(O, msg(O, 'public'), { nome: 'orfao.pdf', conteudo: PDF, tipo: 'application/pdf' });
for (const [desc, extra] of [
  ['meta.attachmentPath (a sonda)', { meta: { attachmentPath: orfao, contentType: 'text/html', name: 'x.html' } }],
  ['path no topo da entrada', { path: orfao }],
  ['signedFilePath dentro de lista aninhada', { extra: [{ x: [{ signedFilePath: orfao }] }] }],
  ['path dentro de um text-objeto', { text: { path: orfao } }],
]) {
  antes = await foto(O);
  r = await patch(gestor, { id: O, updates: { history: [{ id: `x-${randomUUID()}`, type: 'internal', text: 'nota', time: new Date(), ...extra }] } });
  check(`#A PATCH com entrada nova que leva ${desc} → 409 campo-aposentado, nada gravado`,
    r.status === 409 && r.json?.codigo === 'campo-aposentado' && await intacta(O, antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
nEnviados = enviados.length;
r = await enviarEmail(gestor, { ticketId: O, trigger: 'EMAIL-NOVA-MENSAGEM', toEmail: 'sol@cliente.example', overrideConversationCopies: true,
  templateData: { title: 'x', bodyText: 'Segue', useBodyOnly: true }, attachments: [anexoDoEmail(orfao, 'orfao.pdf')] });
check('#A o arquivo órfão continua sem referência: sai do e-mail', r.status === 200 && enviados.length === nEnviados + 1
  && !ultimo().anexos.includes('orfao.pdf'), `HTTP ${r.status} anexos=${JSON.stringify(ultimo()?.anexos)}`);
// Só os campos listados sobrevivem: o que a tela não manda não é gravado.
k = chave();
const impressaoForjada = createHash('sha256').update(JSON.stringify(['interna', 'texto forjado', []])).digest('hex').slice(0, 32);
r = await patch(gestor, { id: O, updates: { history: [{
  id: k, type: 'system', sender: 'Diretoria', time: new Date(), text: 'Painel da OS atualizado: Urgência.', visibility: 'internal',
  acao: { tipo: 'escrever', chave: k, impressao: impressaoForjada }, meta: { foo: 1 }, channel: 'public', motivo: 'm', field: 'f', ticketId: 'OS-1',
}] } });
h = (await historico(O)).find(x => x.id === k);
const chavesGravadas = Object.keys(h || {}).sort();
const PERMITIDAS = ['id', 'sender', 'text', 'ticketId', 'time', 'type', 'updatedAt', 'visibility'];
check('#A entrada nova do PATCH grava SÓ os campos listados (acao, meta, channel, motivo, field fora)', r.status === 200
  && chavesGravadas.every(c => PERMITIDAS.includes(c)) && h?.ticketId === O && /\(Gestor\)$/.test(h?.sender || ''), JSON.stringify(chavesGravadas));
const embutida = ((await ler(O)).history || []).find(x => x.id === k);
check('#A …também no histórico embutido', Boolean(embutida) && Object.keys(embutida).every(c => PERMITIDAS.includes(c)), JSON.stringify(Object.keys(embutida || {})));
r = await escrever(gestor, O, { modo: 'interna', texto: 'texto forjado' }, k);
check('#A `acao` forjada pelo PATCH não faz o escrever responder "repetida" sem gravar → 409', r.status === 409 && r.json?.codigo === 'chave-em-uso',
  `HTTP ${r.status} ${r.json?.codigo} repetida=${r.json?.repetida}`);
// As entradas que as telas ainda gravam pelo PATCH (src/, conferido em 03/12): passam com o que mandam.
const entradaDaTela = (text, visibility) => ({ id: `x-${randomUUID()}`, type: 'system', sender: 'Gestor E2E (Gestor)', time: new Date(), text, ...(visibility ? { visibility } : {}) });
await semear(P, { status: 'Nova OS' });
for (const [tela, updates] of [
  ['painel (InboxView)', { priority: 'Alta', history: [entradaDaTela('Painel da OS atualizado: Urgência.', 'internal')] }],
  ['aceite (InboxView, 3 entradas)', { status: 'Aguardando Parecer Técnico', priority: 'Alta', history: [
    entradaDaTela('Triagem concluída. OS aceita com prioridade Alta, local Email e encaminhada para Construtora.'),
    entradaDaTela('Motivo da transição: teste.', 'internal'), entradaDaTela('Responsável pela OS: Gestor (g@x), ao aceitar.', 'internal')] }],
  ['água (OsBoardView)', { waterIssue: true, history: [entradaDaTela('Marcado risco de goteira/infiltração.', 'internal')] }],
  ['aguardando retorno (ConversaModal)', { followUpRequestedAt: new Date(), history: [entradaDaTela('Registrado: aguardando retorno.', 'internal')] }],
  ['responsável (ResponsavelModal)', { responsible: { email: 'g@x.example', name: 'G', setAt: new Date() }, history: [entradaDaTela('Responsável pela OS: G (g@x.example).', 'internal')] }],
  ['duplicar (InboxView)', { history: [entradaDaTela('OS duplicada para OS-0002.', 'internal')] }],
]) {
  const textos = updates.history.map(x => x.text);
  r = await patch(gestor, { id: P, updates: { ...updates, history: [...((await ler(P)).history || []), ...updates.history] } });
  const gravadas = (await historico(P)).filter(x => textos.includes(x.text));
  check(`#A (legítimo) ${tela} pelo PATCH → 200, entradas gravadas com texto e visibilidade`, r.status === 200 && gravadas.length === textos.length
    && gravadas.every(x => { const enviada = updates.history.find(e => e.text === x.text); return x.visibility === enviada.visibility && x.type === 'system'; }),
    `HTTP ${r.status} ${r.json?.codigo || r.json?.error || ''} gravadas=${gravadas.length}/${textos.length}`);
}
const editada = (await historico(P)).find(x => x.text === 'OS duplicada para OS-0002.');
const novaHora = new Date(Date.now() - 3_600_000);
r = await chamar(tickets, { method: 'PATCH', token: gestor, body: { id: P, updates: { history: (await ler(P)).history }, historyTimeEdit: { id: editada.id, time: novaHora.toISOString() } } });
check('#A (legítimo) editar a hora de uma entrada (InboxView) → 200, hora trocada', r.status === 200
  && (await historico(P)).find(x => x.id === editada.id)?.time?.toMillis?.() === novaHora.getTime(), `HTTP ${r.status}`);

// ═══ Ressalva C do seguranca: os metadados do bucket em paralelo, não um a um.
const protoDoArquivo = Object.getPrototypeOf(bucket.file('x'));
const getMetadataOriginal = protoDoArquivo.getMetadata;
let emVoo = 0, picoEmVoo = 0, chamadasDeMetadado = 0;
protoDoArquivo.getMetadata = async function (...args) {
  chamadasDeMetadado += 1; emVoo += 1; picoEmVoo = Math.max(picoEmVoo, emVoo);
  try { await new Promise(res => setTimeout(res, 40)); return await getMetadataOriginal.apply(this, args); } finally { emVoo -= 1; }
};
const dez = [];
for (let i = 0; i < 10; i++) dez.push({ path: await subir(P, msg(P)), name: `d${i}.png` });
try {
  r = await escrever(gestor, P, { modo: 'interna', texto: 'dez anexos', anexos: dez });
} finally {
  protoDoArquivo.getMetadata = getMetadataOriginal;
}
check('#C 10 anexos: os getMetadata correm juntos (pico > 1), um por arquivo', r.status === 200 && picoEmVoo > 1 && chamadasDeMetadado === 10,
  `HTTP ${r.status} pico=${picoEmVoo} chamadas=${chamadasDeMetadado}`);

// ═══ 36. Sem credencial nada passa (a varredura por rota está em matriz-de-autorizacao.mjs)
const TOKEN_FORJADO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJmYWxzbyJ9.nao-assinado';
for (const [desc, tk] of [['sem token', null], ['token forjado', TOKEN_FORJADO]]) {
  antes = await foto(A);
  r = await escrever(tk, A, { modo: 'interna', texto: 'sem credencial' });
  check(`#36 escrever ${desc} → 401, nada gravado`, r.status === 401 && await intacta(A, antes), `HTTP ${r.status}`);
}

// ═══ Os códigos (M9): toda recusa tem código da tabela, com o HTTP da tabela
// A recusa da AUTENTICAÇÃO não tem código: 401, e o 403 do papel fora da lista (Diretor).
const daAutenticacao = x => x.status === 401 || (x.status === 403 && x.json?.error === 'Papel sem acesso.' && !('codigo' in x.json));
const semCodigo = recusasDaAcao.filter(x => !daAutenticacao(x) && !(typeof x.json?.codigo === 'string' && CODIGOS[x.json.codigo] === x.status));
check(`toda recusa da ação (${recusasDaAcao.length}) tem codigo da tabela, com o HTTP da tabela`, recusasDaAcao.length > 50 && semCodigo.length === 0,
  JSON.stringify(semCodigo.slice(0, 3).map(x => [x.status, x.json?.codigo, x.json?.error])));
const vistos = new Set(recusasDaAcao.map(x => x.json?.codigo));
const novos = ['modo-invalido', 'texto-invalido', 'texto-vazio', 'anexo-invalido', 'anexos-demais'];
check('#M9 os cinco códigos novos estão na tabela e apareceram', novos.every(c => CODIGOS[c] === (c === 'texto-vazio' ? 400 : 400) && vistos.has(c)), novos.filter(c => !vistos.has(c) || !CODIGOS[c]).join(','));

await limpar();
await db.collection('users').doc('user-Coordenador-escrever').delete().catch(() => {});
const falhas = results.filter(x => !x.pass).length;
console.log(`${LF}${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas ? 1 : 0);
