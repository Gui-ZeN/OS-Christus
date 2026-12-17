/**
 * O PAPEL DIRETOR E A MENSAGEM À DIRETORIA APOSENTADOS (04/12/2026, decisão do dono).
 *
 * Casos A1–A11 do parecer do `seguranca` (o A12, a varredura de `api/`, é unitário:
 * `tests/unit/papelDiretorAposentado.test.ts`). Cada verificação leva o número do caso.
 *
 *  A1  cadastro 'Diretor' ativo → 403 "Papel sem acesso." em toda rota autenticada
 *  A2  a mesma recusa para grafias e tipos estranhos; claim `admin` não salva o Diretor;
 *      Admin/Gestor/Usuario exatos continuam entrando (por uid e por e-mail verificado)
 *  A3  Admin não cria nem edita cadastro com papel fora dos três
 *  A4  PATCH com `directorIds`/`directorEmails`/`directorCcEmails` → 409 campo-aposentado
 *  A6  ação escrever com modo da Diretoria → 400 modo-invalido
 *  A7  `route=send` com gatilho EMAIL-DIRETORIA-* → 400 gatilho-aposentado, antes do modelo
 *  A8  e-mail que chega de quem só está em `directorEmails` não troca a cópia da conversa
 *  A9  o resumo "fim do dia" vai só ao Admin
 *  A10 a entrada antiga de Diretoria continua interna: fora do público, visível ao Admin
 *  A11 Usuario com o e-mail do token trocado para o de um Gestor recebe só o próprio cadastro
 *
 * "Nada gravado" = o doc da OS igual (updatedAt incluído), as mesmas contagens de
 * historyEntries, emailOutbox e emailEvents, e nenhum objeto novo no bucket.
 *
 * Handlers chamados direto (como em escrever.mjs), Gmail FALSO: nenhum e-mail real sai.
 * Pré-requisitos: emulador (auth 9099 + firestore 8080 + storage 9199) e `npm run dev:seed`.
 * ⚠️ Confira a contagem final: suíte que não roda nada também sai 0.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= '127.0.0.1:9199';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'os@christus.com.br';
process.env.GMAIL_SYNC_SECRET = 'segredo-de-teste';

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { getAuth } from 'firebase-admin/auth';
import { randomUUID } from 'node:crypto';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// ── o Gmail falso: envio capturado, caixa de entrada controlada ──────────────
const enviados = [];
const caixaDeEntrada = [];
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        enviados.push(requestBody.raw);
        return { data: { id: `gmail-${enviados.length}`, threadId: requestBody.threadId || `gthread-${enviados.length}` } };
      },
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

initializeApp({ projectId: 'os-christus', storageBucket: 'os-christus.appspot.com' });
const db = getFirestore();
const bucket = getStorage().bucket();
const auth = getAuth();
const { default: tickets } = await import('../../api/tickets.js');
const { default: mail } = await import('../../api/mail.js');
const { default: attachments } = await import('../../api/attachments.js');
const { default: users } = await import('../../api/users.js');
const { default: notifications } = await import('../../api/notifications.js');
const { default: catalog } = await import('../../api/catalog.js');
const { ticketHistoryEntryRef } = await import('../../api/_lib/tickets.js');
const { mascararEmail } = await import('../../api/_lib/email.js');

function chamar(handler, { method = 'GET', query = {}, token, body } = {}) {
  const req = { method, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        const texto = typeof payload === 'string' ? payload : String(payload ?? '');
        let json = null;
        try { json = JSON.parse(texto); } catch { /* corpo não-JSON fica no texto */ }
        resolve({ status: res.statusCode, json, texto });
      },
    };
    handler(req, res).catch(reject);
  });
}
const lista = token => chamar(tickets, { token });
const acao = (token, body) => chamar(tickets, { method: 'POST', query: { route: 'acao' }, token, body });
const patch = (token, body) => chamar(tickets, { method: 'PATCH', token, body });
const enviarEmail = (token, body) => chamar(mail, { method: 'POST', query: { route: 'send' }, token, body });
const escrever = (token, id, dados) => acao(token, { id, acao: 'escrever', chave: `nota-${randomUUID()}`, dados });

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
const postAuth = async (rota, corpo) => (await fetch(`${AUTH}:${rota}?key=fake-api-key`,
  { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })).json();
async function login(email) {
  const j = await postAuth('signInWithPassword', { email, password: 'Test@123456', returnSecureToken: true });
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}
const payloadDoToken = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));

const RUN = Date.now();
const UIDS = [];
const DOCS = [];
/** Conta de senha nova + cadastro com o papel CRU (qualquer tipo). `papel === undefined` = sem o campo. */
async function conta(apelido, papel, extra = {}) {
  const loginEmail = `pdr.${apelido}.${RUN}@test.local`;
  const j = await postAuth('signUp', { email: loginEmail, password: 'Test@123456', returnSecureToken: true });
  if (!j.localId) throw new Error(`signUp falhou: ${JSON.stringify(j)}`);
  UIDS.push(j.localId);
  const docId = `user-pdr-${apelido}`;
  DOCS.push(docId);
  const doc = { name: `PDR ${apelido}`, email: loginEmail, authUid: j.localId, status: 'Ativo', active: true, regionIds: ['universidade'], siteIds: ['pql3'], ...extra };
  if (papel !== undefined) doc.role = papel;
  await db.collection('users').doc(docId).set(doc);
  return { token: j.idToken, uid: j.localId, docId, loginEmail };
}

// ── as OS da suíte ───────────────────────────────────────────────────────────
const T = 'OS-994001';      // PQL3, território do Gestor do seed
const FORA = 'OS-994002';   // SUL3, fora do território
const PE = 'OS-994003';     // PE, aberta pelo Usuario do seed (A10)
const INB = 'OS-994004';    // conversa por e-mail (A8)
const ACE = 'OS-994005';    // Aceitar OS (A4)
const OUTRA = 'OS-994006';  // chaves parecidas com as aposentadas (A4)
const NAO_EXISTE = 'OS-994099';
const OS = [T, FORA, PE, INB, ACE, OUTRA];
const S1 = { sede: 'PQL3', siteId: 'pql3', region: 'Universidade', regionId: 'universidade' };
const S2 = { sede: 'SUL3', siteId: 'sul3', region: 'Região Sul', regionId: 'regiao-sul' };
const SPE = { sede: 'PE', siteId: 'pe', region: 'Universidade', regionId: 'universidade' };
const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const SUBJECT_POST = `PDR-POST-DIRETOR-${RUN}`;
const MODELO_DIRETORIA = db.collection('settings').doc('emailTemplates').collection('items').doc('EMAIL-DIRETORIA-SOLUCAO');
const MSG_IDS = ['<pdr-a8-dir@cliente.example>', '<pdr-a8-coord@cliente.example>', '<pdr-a8-rcc@cliente.example>'];

const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const contar = async (col, campo, id) => (await db.collection(col).where(campo, '==', id).get()).size;
async function objetosDaOs(id) {
  const [files] = await bucket.getFiles({ prefix: 'attachments/' }).catch(() => [[]]);
  return files.filter(f => f.name.includes(`/${id}/`)).length;
}
/** O retrato de "nada gravado". */
async function foto(id) {
  const ref = db.collection('tickets').doc(id);
  return JSON.stringify({
    doc: (await ref.get()).data() ?? null,
    nHist: (await ref.collection('historyEntries').get()).size,
    nOutbox: await contar('emailOutbox', 'ticketId', id),
    nEventos: await contar('emailEvents', 'ticketId', id),
    nObjetos: await objetosDaOs(id),
  });
}
const auditoria = async id => (await db.collection('auditLogs').where('entityId', '==', id).get()).docs.map(d => d.data());

async function apagarOs(id) {
  const ref = db.collection('tickets').doc(id);
  for (const sub of ['historyEntries', 'payments', 'contracts', 'measurements']) {
    for (const d of (await ref.collection(sub).get()).docs) await d.ref.delete();
  }
  await ref.delete().catch(() => {});
  for (const [col, campo] of [['auditLogs', 'entityId'], ['emailEvents', 'ticketId'], ['emailOutbox', 'ticketId'], ['notifications', 'ticketId'], ['ticketInbound', 'ticketId']]) {
    for (const d of (await db.collection(col).where(campo, '==', id).get()).docs) await d.ref.delete();
  }
  for (const d of (await db.collection('emailThreads').where('ticketId', '==', id).get()).docs) {
    for (const m of (await d.ref.collection('messages').get()).docs) await m.ref.delete();
    await d.ref.delete();
  }
  for (const doc of [id, `${id}__director`]) await db.collection('emailThreads').doc(doc).delete().catch(() => {});
  const [files] = await bucket.getFiles({ prefix: 'attachments/' }).catch(() => [[]]);
  for (const f of files) if (f.name.includes(`/${id}/`)) await f.delete().catch(() => {});
}
let modeloOriginal = null;
async function limpar() {
  for (const id of [...OS, NAO_EXISTE]) await apagarOs(id);
  for (const d of (await db.collection('tickets').where('subject', '==', SUBJECT_POST).get()).docs) await d.ref.delete();
  for (const mid of MSG_IDS) {
    for (const col of ['inboundMessageLocks', 'inboundDropped']) {
      for (const d of (await db.collection(col).where('messageId', '==', mid).get()).docs) await d.ref.delete();
    }
  }
  await db.collection('config').doc('gmailSync').delete().catch(() => {});
}
async function semear(id, local, extra = {}) {
  await db.collection('tickets').doc(id).set({
    subject: `Teste papel aposentado ${id}`, status: 'Em andamento', priority: 'Alta', type: 'Corretiva',
    requester: 'Solicitante PDR', requesterEmail: 'sol@cliente.example',
    trackingToken: `trk_pdr_${id.slice(-2)}`, time: dias(-20), createdAt: dias(-20), updatedAt: dias(-1),
    stageEnteredAt: dias(-2), history: [], historySubcollectionReady: true, ...local, ...extra,
  });
}

await limpar();
await semear(T, S1);
await semear(FORA, S2);
await semear(ACE, S1, { status: 'Nova OS' });
await semear(OUTRA, S1);
const PUBLICO = `PDR-PUBLICO-${RUN}`;
const SENT_DIRETORIA = `PDR-SENT-DIRETORIA-${RUN}`;
const ENTRADA_PUBLICA = { id: 'pdr-pub', type: 'customer', visibility: 'public', sender: 'Solicitante PDR', time: dias(-3), text: PUBLICO };
const ENTRADA_DIRETORIA = { id: 'pdr-dir', type: 'internal', visibility: 'internal', channel: 'director', sender: 'Gestora', time: dias(-2), text: SENT_DIRETORIA };
await semear(PE, SPE, { requesterEmail: 'usuario.pe@test.local', history: [ENTRADA_PUBLICA, ENTRADA_DIRETORIA] });
for (const entrada of [ENTRADA_PUBLICA, ENTRADA_DIRETORIA]) {
  await ticketHistoryEntryRef(db.collection('tickets').doc(PE), entrada.id).set({ ...entrada, ticketId: PE });
}
// Um anexo de verdade na OS T: o GET de anexo do Diretor pede um caminho que existe.
const ARQUIVO_T = `attachments/tickets/messages/${T}/internal/${RUN}-00000001-foto.png`;
await bucket.file(ARQUIVO_T).save(Buffer.from('89504e470d0a1a0a', 'hex'), { resumable: false, contentType: 'image/png', metadata: { contentType: 'image/png' } });

const admin = await login('admin@test.local');
const gestor = await login('gestor.e2e@test.local');
const diretor = await login('diretor.e2e@test.local');
const usuario = await login('usuario.pe@test.local');
const PAPEL = 'Papel sem acesso.';
const recusadoPeloPapel = r => r.status === 403 && r.json?.ok === false && r.json?.error === PAPEL;
let r;

try {
  // ═══ A9. O resumo "fim do dia" vai só ao Admin ═══════════════════════════════
  // Antes das contas temporárias: o conjunto de destinatários é medido sobre o seed.
  // A OS T (aberta, sem próxima ação, PQL3) dá conteúdo ao resumo do Gestor do seed —
  // é ela que faria o e-mail dele sair se o filtro voltasse a incluí-lo.
  {
    r = await chamar(mail, { method: 'POST', query: { route: 'resumo-operacao', tipo: 'fim-do-dia', simular: '1' }, token: admin });
    const ativos = (await db.collection('users').where('status', '==', 'Ativo').get()).docs.map(d => d.data()).filter(u => u.active !== false);
    const doAdmin = new Set(ativos.filter(u => u.role === 'Admin').map(u => mascararEmail(u.email)).filter(Boolean));
    const deOutros = new Set(ativos.filter(u => u.role !== 'Admin').map(u => mascararEmail(u.email)).filter(m => m && !doAdmin.has(m)));
    const para = (r.json?.enviados || []).map(e => e.para);
    check('A9 fim do dia: 200 e ao menos um destinatário (senão o resto passaria à toa)', r.status === 200 && para.length > 0, `HTTP ${r.status} enviados=${para.length}`);
    check('A9 fim do dia: todo destinatário é Admin', para.every(p => doAdmin.has(p)), JSON.stringify(para));
    check('A9 fim do dia: nenhum Gestor, Usuario ou Diretor recebe', !para.some(p => deOutros.has(p)), JSON.stringify(para.filter(p => deOutros.has(p))));
  }

  // ═══ A1. Cadastro 'Diretor' ativo → 403 em toda rota autenticada ═════════════
  {
    const antesT = await foto(T);
    const antesFora = await foto(FORA);
    const nPostAntes = (await db.collection('tickets').where('subject', '==', SUBJECT_POST).get()).size;
    const ontem = new Date(Date.now() - 86_400_000).toISOString();
    const ROTAS = [
      ['lista', () => lista(diretor)],
      ['delta', () => chamar(tickets, { token: diretor, query: { since: ontem } })],
      ['?acompanhar= dentro do território', () => chamar(tickets, { token: diretor, query: { acompanhar: T } })],
      ['?acompanhar= fora do território', () => chamar(tickets, { token: diretor, query: { acompanhar: FORA } })],
      ['?acompanhar= OS inexistente', () => chamar(tickets, { token: diretor, query: { acompanhar: NAO_EXISTE } })],
      ['?historyTicketId=', () => chamar(tickets, { token: diretor, query: { historyTicketId: T } })],
      ['route=acao (escrever)', () => escrever(diretor, T, { modo: 'interna', texto: 'PDR-A1 nota' })],
      ['PATCH', () => patch(diretor, { id: T, updates: { priority: 'Baixa' } })],
      ['route=commitments', () => chamar(tickets, { token: diretor, query: { route: 'commitments' } })],
      ['anexos GET', () => chamar(attachments, { token: diretor, query: { ticketId: T, path: ARQUIVO_T } })],
      ['anexos POST', () => chamar(attachments, { method: 'POST', token: diretor, body: { ticketId: T, scope: 'message', channel: 'internal' } })],
      ['mail route=send', () => enviarEmail(diretor, { ticketId: T, trigger: 'EMAIL-NOVA-MENSAGEM', toEmail: 'sol@cliente.example', templateData: { title: 'x', bodyText: 'x', useBodyOnly: true } })],
      ['mail route=health', () => chamar(mail, { token: diretor, query: { route: 'health' } })],
      ['users GET', () => chamar(users, { token: diretor })],
      ['users route=directory', () => chamar(users, { token: diretor, query: { route: 'directory' } })],
      ['notifications GET', () => chamar(notifications, { token: diretor })],
      ['POST /api/tickets com Authorization', () => chamar(tickets, { method: 'POST', token: diretor, body: { ticket: { subject: SUBJECT_POST, requester: 'PDR', requesterEmail: 'pdr@cliente.example', ...S1, description: 'x' } } })],
    ];
    const corposDoAcompanhar = [];
    for (const [nome, fazer] of ROTAS) {
      r = await fazer();
      if (nome.startsWith('?acompanhar=')) corposDoAcompanhar.push(r.texto);
      check(`A1 Diretor: ${nome} → 403 "${PAPEL}"`, recusadoPeloPapel(r) && !('tickets' in (r.json || {})) && !('users' in (r.json || {})), `HTTP ${r.status} ${r.texto.slice(0, 120)}`);
    }
    check('A1 ?acompanhar=: a MESMA resposta dentro, fora do território e para OS inexistente (nada revela a OS)',
      corposDoAcompanhar.length === 3 && new Set(corposDoAcompanhar).size === 1, JSON.stringify(corposDoAcompanhar));
    check('A1 nada gravado na OS T (doc, histórico, outbox, eventos, bucket)', (await foto(T)) === antesT);
    check('A1 nada gravado na OS de fora do território', (await foto(FORA)) === antesFora);
    check('A1 o POST com Authorization não criou OS', (await db.collection('tickets').where('subject', '==', SUBJECT_POST).get()).size === nPostAntes);
    r = await chamar(catalog, { token: diretor });
    check('A1 GET /api/catalog continua 200 (o formulário público usa sem login)', r.status === 200 && r.json?.ok !== false, `HTTP ${r.status}`);
  }

  // ═══ A2. Grafias e tipos estranhos: a mesma recusa ════════════════════════════
  {
    const SEM_CAMPO = Symbol('sem campo');
    const VALORES = ['diretor', 'Diretor ', ' Diretor', 'DIRETOR', 'director', 'Supervisor', 'admin', 'Admin ', 'Gestor​',
      'Usuário', 'usuario', '', null, SEM_CAMPO, ['Admin'], {}, 1, 'constructor', '__proto__', 'toString'];
    const estranho = await conta('a2-estranho', 'Usuario');
    const ref = db.collection('users').doc(estranho.docId);
    for (const valor of VALORES) {
      const base = (await ref.get()).data();
      delete base.role;
      await ref.set(valor === SEM_CAMPO ? base : { ...base, role: valor });
      const rotulo = valor === SEM_CAMPO ? 'campo ausente' : JSON.stringify(valor);
      const rLista = await lista(estranho.token);
      const rUsers = await chamar(users, { token: estranho.token });
      check(`A2 papel ${rotulo}: lista e users → 403 "${PAPEL}"`, recusadoPeloPapel(rLista) && recusadoPeloPapel(rUsers), `lista ${rLista.status} ${rLista.json?.error} | users ${rUsers.status} ${rUsers.json?.error}`);
    }

    // Diretor com o claim `admin` no token: o servidor lê o cadastro, não o claim.
    const comClaim = await conta('a2-claim', 'Diretor');
    await auth.setCustomUserClaims(comClaim.uid, { role: 'admin', appRole: 'Admin' });
    const tokenComClaim = await login(comClaim.loginEmail);
    check('A2 pré-condição: o token novo carrega o claim admin', payloadDoToken(tokenComClaim).role === 'admin', JSON.stringify(payloadDoToken(tokenComClaim).role));
    for (const [nome, fazer] of [
      ['lista', () => lista(tokenComClaim)],
      ['users GET', () => chamar(users, { token: tokenComClaim })],
      ['mail route=health', () => chamar(mail, { token: tokenComClaim, query: { route: 'health' } })],
    ]) {
      r = await fazer();
      check(`A2 Diretor com claim admin: ${nome} → 403 "${PAPEL}"`, recusadoPeloPapel(r), `HTTP ${r.status} ${r.json?.error}`);
    }

    // Os três papéis exatos continuam entrando: por uid (seed) e pelo e-mail verificado (legado sem authUid).
    for (const [papel, tk] of [['Admin', admin], ['Gestor', gestor], ['Usuario', usuario]]) {
      r = await lista(tk);
      check(`A2 ${papel} exato (uid) → lista 200`, r.status === 200 && Array.isArray(r.json?.tickets), `HTTP ${r.status}`);
    }
    for (const papel of ['Admin', 'Gestor', 'Usuario']) {
      const email = `pdr.legado.${papel.toLowerCase()}.${RUN}@test.local`;
      const criada = await auth.createUser({ email, password: 'Test@123456', emailVerified: true });
      UIDS.push(criada.uid);
      const docId = `user-pdr-legado-${papel.toLowerCase()}`;
      DOCS.push(docId);
      await db.collection('users').doc(docId).set({ name: `Legado ${papel}`, email, role: papel, status: 'Ativo', active: true, regionIds: ['universidade'], siteIds: ['pql3'] });
      r = await lista(await login(email));
      check(`A2 ${papel} exato (e-mail verificado, cadastro sem authUid) → lista 200`, r.status === 200 && Array.isArray(r.json?.tickets), `HTTP ${r.status} ${r.json?.error || ''}`);
    }
  }

  // ═══ A3. Admin não grava papel fora dos três ══════════════════════════════════
  {
    const RUINS = ['Diretor', 'diretor', 'Diretor ', 'Supervisor'];
    for (const [i, papel] of RUINS.entries()) {
      const email = `pdr.a3.novo${i}.${RUN}@christus.com.br`;
      r = await chamar(users, { method: 'POST', token: admin, body: { user: { name: 'PDR A3 novo', email, role: papel, status: 'Ativo', regionIds: ['universidade'], siteIds: ['pql3'] } } });
      const criados = (await db.collection('users').where('email', '==', email).get()).size;
      check(`A3 Admin cria cadastro com papel ${JSON.stringify(papel)} → 400, nada criado`, r.status === 400 && /^Perfil inválido/.test(r.json?.error || '') && criados === 0, `HTTP ${r.status} ${r.json?.error} criados=${criados}`);
    }

    const alvo = await conta('a3-alvo', 'Usuario');
    await auth.setCustomUserClaims(alvo.uid, { role: 'user', appRole: 'Usuario' });
    const refAlvo = db.collection('users').doc(alvo.docId);
    const docAntes = JSON.stringify((await refAlvo.get()).data());
    const claimsAntes = JSON.stringify((await auth.getUser(alvo.uid)).customClaims ?? null);
    for (const papel of RUINS) {
      const atual = (await refAlvo.get()).data();
      r = await chamar(users, { method: 'PATCH', token: admin, body: { id: alvo.docId, updates: { name: atual.name, email: atual.email, role: papel, status: 'Ativo', regionIds: atual.regionIds, siteIds: atual.siteIds } } });
      const claimsDepois = JSON.stringify((await auth.getUser(alvo.uid)).customClaims ?? null);
      check(`A3 Admin edita cadastro para ${JSON.stringify(papel)} → 400, cadastro e claims intactos`,
        r.status === 400 && JSON.stringify((await refAlvo.get()).data()) === docAntes && claimsDepois === claimsAntes, `HTTP ${r.status} ${r.json?.error}`);
    }

    // Cadastro LEGADO com 'Diretor': mudar só o nome (a tela manda o papel que está gravado) → 400.
    const legado = await conta('a3-legado', 'Diretor');
    const refLegado = db.collection('users').doc(legado.docId);
    const legadoAntes = JSON.stringify((await refLegado.get()).data());
    const d = (await refLegado.get()).data();
    r = await chamar(users, { method: 'PATCH', token: admin, body: { id: legado.docId, updates: { name: 'Nome Novo PDR', email: d.email, role: 'Diretor', status: 'Ativo', regionIds: d.regionIds, siteIds: d.siteIds } } });
    check('A3 cadastro legado Diretor: editar só o nome → 400 (exige escolher outro papel), nada muda',
      r.status === 400 && JSON.stringify((await refLegado.get()).data()) === legadoAntes, `HTTP ${r.status} ${r.json?.error}`);
  }

  // ═══ A4. PATCH com os campos do diretor da OS → 409 campo-aposentado ═════════
  {
    const MSG_DIRETOR = 'O diretor da OS não existe mais: atualize a página e salve de novo.';
    const recusasAuditadas = async campo => (await auditoria(T)).filter(a => a.action === 'tickets.update.rejected'
      && a.before?.motivo === 'campo-aposentado' && a.before?.detalhe === campo).length;
    for (const [papel, tk] of [['Gestor', gestor], ['Admin', admin]]) {
      for (const campo of ['directorIds', 'directorEmails', 'directorCcEmails']) {
        for (const valor of [[`dir.${campo.toLowerCase()}@cliente.example`], []]) {
          const antes = await foto(T);
          const nAud = await recusasAuditadas(campo);
          r = await patch(tk, { id: T, updates: { priority: 'Baixa', [campo]: valor } });
          const depois = await ler(T);
          check(`A4 ${papel} PATCH { priority, ${campo}: ${JSON.stringify(valor)} } → 409 campo-aposentado, OS intacta (priority incluída), recusa auditada`,
            r.status === 409 && r.json?.codigo === 'campo-aposentado' && r.json?.error === MSG_DIRETOR
              && (await foto(T)) === antes && depois.priority === 'Alta' && (await recusasAuditadas(campo)) === nAud + 1,
            `HTTP ${r.status} ${r.json?.codigo} priority=${depois.priority}`);
        }
      }
    }
    // Chaves PARECIDAS não são as aposentadas: passam pela allow-list, que as descarta.
    for (const chave of ['directorIDs', 'director_ids']) {
      await semear(OUTRA, S1);
      r = await patch(gestor, { id: OUTRA, updates: { priority: 'Baixa', [chave]: ['x@cliente.example'] } });
      const d = await ler(OUTRA);
      check(`A4 PATCH com ${chave} → 200, a chave não é gravada (e o resto é)`, r.status === 200 && !(chave in d) && d.priority === 'Baixa', `HTTP ${r.status} ${r.json?.error || ''}`);
    }
    // O "Aceitar OS" da tela, sem essas chaves, continua passando. ⚠️ Desde a F3.5 o aceite
    // é a ação `aceitar` (o PATCH de status dá 409 `use-a-acao`); a urgência vira a prioridade
    // (só Urgente | Alta | Trivial: "Média" saiu). Trivial ≠ a Alta semeada, para provar a escrita.
    r = await acao(gestor, { id: ACE, acao: 'aceitar', chave: `aceite-${randomUUID()}`,
      dados: { de: 'Nova OS', equipe: 'Construtora', urgencia: 'Trivial', ambientes: ['banheiro'], andar: '2' } });
    const aceita = await ler(ACE);
    check('A4 Aceitar OS sem as chaves do diretor → 200 e gravado', r.status === 200 && aceita.status === 'Aguardando Parecer Técnico' && aceita.priority === 'Trivial',
      `HTTP ${r.status} ${r.json?.codigo || ''} ${r.json?.error || ''} status=${aceita.status}`);
    check('A4 nenhuma OS da suíte ganhou campo do diretor',
      (await Promise.all([T, ACE, OUTRA].map(ler))).every(o => !('directorIds' in o) && !('directorEmails' in o) && !('directorCcEmails' in o)));
  }

  // ═══ A6. escrever com modo da Diretoria → 400 modo-invalido ══════════════════
  {
    for (const [papel, tk] of [['Gestor', gestor], ['Admin', admin]]) {
      for (const modo of ['diretoria', 'Diretoria', ' diretoria', 'director']) {
        const antes = await foto(T);
        r = await escrever(tk, T, { modo, texto: `PDR-A6 ${modo}` });
        check(`A6 ${papel} escrever modo ${JSON.stringify(modo)} → 400 modo-invalido, sem citar Diretoria, nada gravado`,
          r.status === 400 && r.json?.codigo === 'modo-invalido' && !/diretoria/i.test(r.json?.error || '') && (await foto(T)) === antes,
          `HTTP ${r.status} ${r.json?.codigo} ${r.json?.error}`);
      }
    }
  }

  // ═══ A7. route=send com gatilho EMAIL-DIRETORIA-* → 400 gatilho-aposentado ═══
  {
    // Um modelo da Diretoria GRAVADO com destinatários (há em produção): a recusa vem antes da leitura.
    const snapModelo = await MODELO_DIRETORIA.get();
    modeloOriginal = snapModelo.exists ? snapModelo.data() : null;
    await MODELO_DIRETORIA.set({
      trigger: 'EMAIL-DIRETORIA-SOLUCAO', subject: 'PDR-MODELO-DIRETORIA', active: true,
      toEmail: 'vazou@evil.example', recipients: ['vazou@evil.example'], ccEmails: ['vazou.cc@evil.example'],
    });
    const GATILHOS = ['EMAIL-DIRETORIA-SOLUCAO', 'EMAIL-DIRETORIA-APROVACAO', ' EMAIL-DIRETORIA-SOLUCAO', 'email-diretoria-solucao', 'EMAIL-DIRETORIA-X'];
    const CORPOS = [
      ['sem toEmail', {}],
      ['com toEmail', { toEmail: 'externo@evil.example' }],
      ['internalCopy', { internalCopy: true }],
      ['toEmail + internalCopy', { toEmail: 'externo@evil.example', internalCopy: true }],
    ];
    const recusasDoGatilho = async () => (await auditoria(T)).filter(a => a.action === 'email.send.rejected' && a.before?.motivo === 'gatilho-aposentado').length;
    const nAud = await recusasDoGatilho();
    let tentativas = 0;
    for (const [papel, tk] of [['Gestor', gestor], ['Admin', admin]]) {
      for (const trigger of GATILHOS) {
        for (const [desc, extra] of CORPOS) {
          const antes = await foto(T);
          const nEnviados = enviados.length;
          r = await enviarEmail(tk, { ticketId: T, trigger, templateData: { title: 'x', bodyText: 'x' }, ...extra });
          tentativas += 1;
          check(`A7 ${papel} ${JSON.stringify(trigger)} ${desc} → 400 gatilho-aposentado, nada enviado nem gravado`,
            r.status === 400 && r.json?.codigo === 'gatilho-aposentado' && enviados.length === nEnviados && (await foto(T)) === antes,
            `HTTP ${r.status} ${r.json?.codigo} enviados+${enviados.length - nEnviados}`);
        }
      }
    }
    check('A7 cada recusa ficou registrada na auditoria', (await recusasDoGatilho()) === nAud + tentativas, `${(await recusasDoGatilho()) - nAud}/${tentativas}`);
    check('A7 nenhuma conversa da Diretoria nasceu', !(await db.collection('emailThreads').doc(`${T}__director`).get()).exists);
    r = await enviarEmail(null, { ticketId: T, trigger: 'EMAIL-DIRETORIA-SOLUCAO', toEmail: 'externo@evil.example' });
    check('A7 sem login, com o gatilho da Diretoria → 401 (não é registro anônimo)', r.status === 401, `HTTP ${r.status}`);
    r = await enviarEmail(diretor, { ticketId: T, trigger: 'EMAIL-DIRETORIA-SOLUCAO', toEmail: 'externo@evil.example' });
    check(`A7 Diretor com o gatilho da Diretoria → 403 "${PAPEL}"`, recusadoPeloPapel(r), `HTTP ${r.status} ${r.json?.error}`);
    // Revisão pós do seguranca: o Usuario não enche a auditoria com recusas em loop.
    const nAudUsuario = await recusasDoGatilho();
    r = await enviarEmail(usuario, { ticketId: T, trigger: 'EMAIL-DIRETORIA-X', toEmail: 'externo@evil.example' });
    check('A7 Usuario com o gatilho da Diretoria → 403, sem registro na auditoria',
      r.status === 403 && (await recusasDoGatilho()) === nAudUsuario, `HTTP ${r.status} +${(await recusasDoGatilho()) - nAudUsuario}`);
    const recusasComAutor = (await auditoria(T)).filter(a => a.action === 'email.send.rejected');
    check('A7 toda recusa tem autor do cadastro (nunca vazio nem "sistema")',
      recusasComAutor.length > 0 && recusasComAutor.every(a => typeof a.actor === 'string' && a.actor && a.actor !== 'sistema'),
      [...new Set(recusasComAutor.map(a => a.actor))].join(', '));
    // Contraprova: o gatilho de conversa continua saindo.
    const nEnviados = enviados.length;
    r = await enviarEmail(gestor, { ticketId: T, trigger: 'EMAIL-NOVA-MENSAGEM', toEmail: 'sol@cliente.example', overrideConversationCopies: true,
      templateData: { title: 'Gestor enviou uma mensagem', bodyText: 'Segue', useBodyOnly: true } });
    check('A7 EMAIL-NOVA-MENSAGEM pelo Gestor → 200 e sai', r.status === 200 && enviados.length === nEnviados + 1, `HTTP ${r.status} ${r.json?.error || ''}`);
  }

  // ═══ A8. Quem só está em `directorEmails` não troca a cópia da conversa ══════
  {
    const SOL = 'sol.a8@cliente.example';
    const COORD = 'coord.a8@cliente.example';
    const RCC = 'rcc.a8@cliente.example';
    const DIR = 'dir.a8@cliente.example';
    const ANTIGO = 'antigo.a8@cliente.example';
    await semear(INB, S1, {
      requesterEmail: SOL, ccEmail: COORD, requesterCcEmails: [RCC],
      directorEmails: [DIR], directorCcEmails: ['dircc.a8@cliente.example'], history: [], historySubcollectionReady: false,
    });
    await db.collection('emailThreads').doc(INB).set({ ticketId: INB, ccEmail: ANTIGO, participants: [SOL, ANTIGO], updatedAt: new Date() });
    const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    async function chega({ id, from, cc, messageId, texto }) {
      caixaDeEntrada.length = 0;
      caixaDeEntrada.push({
        id, threadId: `gthread-${id}`, historyId: '1', labelIds: ['INBOX'], internalDate: String(Date.now()),
        payload: {
          headers: [
            { name: 'From', value: from }, { name: 'To', value: 'os@christus.com.br' }, { name: 'Cc', value: cc },
            { name: 'Subject', value: `Re: ${INB} - Teste papel aposentado` }, { name: 'Message-Id', value: messageId },
          ],
          mimeType: 'text/plain', body: { data: b64url(texto) },
        },
      });
      await db.collection('config').doc('gmailSync').delete().catch(() => {});
      await chamar(mail, { method: 'POST', query: { route: 'gmail-sync' }, token: 'segredo-de-teste' });
    }
    const copia = async () => String((await db.collection('emailThreads').doc(INB).get()).data()?.ccEmail || '');
    const textos = async () => {
      const d = await ler(INB);
      const sub = (await db.collection('tickets').doc(INB).collection('historyEntries').get()).docs.map(x => String(x.data()?.text || ''));
      return [...(d?.history || []).map(h => String(h?.text || '')), ...sub].join('\n');
    };

    await chega({ id: 'pdr-a8-dir', from: `Diretor Antigo <${DIR}>`, cc: 'novo.dir.a8@cliente.example', messageId: MSG_IDS[0], texto: 'PDR-A8 do endereço do diretor' });
    const depoisDoDir = await copia();
    check('A8 quem só está em directorEmails NÃO substitui a cópia (quem estava continua)', depoisDoDir.includes(ANTIGO), depoisDoDir);
    // ⚠️ Mais estrito que "só acrescenta": sem o `directorEmails` entre os donos (R3), o
    // endereço também deixa de ser reconhecido, e a mensagem vai para a fila de triagem
    // como a de qualquer remetente desconhecido. Nem acrescenta.
    const naFila = await db.collection('inboundDropped').where('messageId', '==', MSG_IDS[0]).get();
    check('A8 (interpretação) o endereço do diretor é remetente desconhecido: fila de triagem, cópia sem o convidado dele',
      !naFila.empty && naFila.docs[0].data().reason === 'remetente-desconhecido' && !depoisDoDir.includes('novo.dir.a8@cliente.example'),
      naFila.empty ? `não caiu na fila; cópia: ${depoisDoDir}` : `motivo: ${naFila.docs[0].data().reason}`);

    await chega({ id: 'pdr-a8-coord', from: `Coord <${COORD}>`, cc: 'novo.coord.a8@cliente.example', messageId: MSG_IDS[1], texto: 'PDR-A8 do ccEmail' });
    const depoisDoCoord = await copia();
    check('A8 o endereço do ccEmail da OS continua dono: a mensagem entra e TROCA a cópia',
      (await textos()).includes('PDR-A8 do ccEmail') && depoisDoCoord.includes('novo.coord.a8@cliente.example') && !depoisDoCoord.includes(ANTIGO), depoisDoCoord);

    await chega({ id: 'pdr-a8-rcc', from: `Copia <${RCC}>`, cc: 'novo.rcc.a8@cliente.example', messageId: MSG_IDS[2], texto: 'PDR-A8 do requesterCcEmails' });
    const depoisDoRcc = await copia();
    check('A8 o endereço de requesterCcEmails continua dono: entra e TROCA a cópia',
      (await textos()).includes('PDR-A8 do requesterCcEmails') && depoisDoRcc.includes('novo.rcc.a8@cliente.example') && !depoisDoRcc.includes('novo.coord.a8@cliente.example'), depoisDoRcc);
  }

  // ═══ A10. A entrada antiga da Diretoria continua interna ═══════════════════════
  {
    r = await chamar(tickets, { query: { tracking: `trk_pdr_${PE.slice(-2)}` } });
    check('A10 ?tracking=: 200 com a mensagem pública (senão o resto passaria à toa)', r.status === 200 && r.texto.includes(PUBLICO), `HTTP ${r.status}`);
    check('A10 ?tracking=: a entrada da Diretoria não aparece', !r.texto.includes(SENT_DIRETORIA));
    r = await chamar(tickets, { token: usuario, query: { acompanhar: PE } });
    check('A10 ?acompanhar= do Usuario: 200 com a mensagem pública', r.status === 200 && r.json?.somenteLeitura === true && r.texto.includes(PUBLICO), `HTTP ${r.status} ${r.json?.error || ''}`);
    check('A10 ?acompanhar=: a entrada da Diretoria não aparece', !r.texto.includes(SENT_DIRETORIA));
    r = await lista(usuario);
    check('A10 lista do Usuario: a OS está lá', r.status === 200 && (r.json?.tickets || []).some(t => t.id === PE), `HTTP ${r.status}`);
    check('A10 lista do Usuario: a entrada da Diretoria não aparece', !r.texto.includes(SENT_DIRETORIA));
    r = await chamar(tickets, { token: admin, query: { historyTicketId: PE } });
    check('A10 Admin (?historyTicketId=): a entrada antiga continua visível à equipe', r.status === 200 && r.texto.includes(SENT_DIRETORIA), `HTTP ${r.status} ${r.json?.error || ''}`);
  }

  // ═══ A11. E-mail do token trocado para o de um Gestor: só o próprio cadastro ═══
  {
    const EMAIL_DO_GESTOR = `pdr.a11.gestor.cadastro.${RUN}@christus.teste`;
    const gestorAlvo = await conta('a11-gestor', 'Gestor', { email: EMAIL_DO_GESTOR });
    const u = await conta('a11-usuario', 'Usuario');
    const trocou = await postAuth('update', { idToken: u.token, email: EMAIL_DO_GESTOR, returnSecureToken: true });
    const trocado = trocou.email === EMAIL_DO_GESTOR ? await login(EMAIL_DO_GESTOR) : null;
    check('A11 pré-condição: o token do Usuario agora diz o e-mail do cadastro do Gestor', Boolean(trocado) && payloadDoToken(trocado).email === EMAIL_DO_GESTOR,
      JSON.stringify(trocou.error || trocou.email));
    for (const [nome, query] of [['users GET', {}], ['users route=directory', { route: 'directory' }]]) {
      r = trocado ? await chamar(users, { token: trocado, query }) : { status: null, json: {}, texto: '' };
      const lidos = r.json?.users || [];
      check(`A11 ${nome}: só o próprio cadastro, pelo id (nada do Gestor)`,
        r.status === 200 && lidos.length === 1 && lidos[0].id === u.docId && !lidos.some(x => x.id === gestorAlvo.docId) && !r.texto.includes(EMAIL_DO_GESTOR),
        `HTTP ${r.status} ids=${JSON.stringify(lidos.map(x => x.id))}`);
    }
  }
} finally {
  await limpar();
  if (modeloOriginal) await MODELO_DIRETORIA.set(modeloOriginal);
  else await MODELO_DIRETORIA.delete().catch(() => {});
  for (const docId of DOCS) await db.collection('users').doc(docId).delete().catch(() => {});
  for (const uid of UIDS) await auth.deleteUser(uid).catch(() => {});
}

const falhas = results.filter(x => !x.pass).length;
console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
process.exit(falhas > 0 || results.length === 0 ? 1 : 0);
