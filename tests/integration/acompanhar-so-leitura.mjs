/**
 * CASOS DE ATAQUE — A5: quem não é da equipe AGE só nas OS que abriu (04/12/2026).
 *
 * Decisão do dono: o Usuario continua VENDO as OS da sede; validar, reprovar, mandar
 * mensagem como solicitante e avaliar ficam só nas que ele abriu. Nas outras, linha do
 * tempo só leitura (`GET ?acompanhar=<id>`). O parecer do `seguranca` (M1–M7, casos 1–30)
 * virou isto; cada verificação leva o número do caso ("#12").
 *  - M1: "quem abriu" é pelo e-mail do CADASTRO, nunca o do token (#6 troca o do token).
 *  - M2: `firstEmail` dos dois lados, os dois não vazios (#5, #7, #8, #21).
 *  - M3: a projeção decide a chave (`trackingToken` só com `minha: true`).
 *  - M4: `?acompanhar=` — login, escopo, formato fechado, payload público sem chaves,
 *    sem criar `avaliacaoToken`.
 *  - R2: as ações pelo link aparecem na auditoria como `link-de-acompanhamento`.
 *
 * ⚠️ A TÉCNICA É SENTINELA, como em `usuario-historico.mjs`: cada chave é uma string
 * única (`trk_a5_…`), e "não recebeu" é verificado no JSON INTEIRO da resposta — não na
 * propriedade. A contraprova (#20–#28) exige as MESMAS chaves onde elas devem estar:
 * senão um teste que não semeou nada passaria como "nada vazou".
 *
 * Handlers chamados direto. Pré-requisitos: emulador (auth 9099 + firestore 8080) e
 * `npm run dev:seed` (admin, gestor.e2e, diretor.e2e).
 * ⚠️ Confira a contagem final: a suíte falha se o número de PASS não for o esperado.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';

// Quantas verificações esta suíte faz. Mudou o número de casos? Mude aqui, de propósito.
const ESPERADO = 43; // 04/12/2026: o #26 do Diretor virou "papel aposentado → 403"; o #19 é check depois desta conta

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
const indicadores = await import('../../api/_lib/indicadores.js');
const { placarDasAvaliacoes } = await import('../../api/_lib/avaliacao.js');
const { suspensaVigente } = await import('../../api/_lib/estadoDaOs.js');

function chamar(handler, { method, query = {}, token, body }) {
  const req = { method, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
  return new Promise((resolve, reject) => {
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(nome, valor) { headers[String(nome).toLowerCase()] = String(valor); },
      end(payload) {
        let json = payload;
        try { json = JSON.parse(payload); } catch { /* corpo não-JSON fica como veio */ }
        resolve({ status: res.statusCode, json, headers, texto: String(payload ?? '') });
      },
    };
    handler(req, res).catch(reject);
  });
}
const lista = token => chamar(tickets, { method: 'GET', token });
const delta = (token, since) => chamar(tickets, { method: 'GET', token, query: { since } });
const acompanhar = (token, id, extra = {}) => chamar(tickets, { method: 'GET', token, query: { acompanhar: id, ...extra } });
const rastreio = trk => chamar(tickets, { method: 'GET', query: { tracking: trk } });
const patch = (body, token) => chamar(tickets, { method: 'PATCH', token, body });
const acao = (token, body) => chamar(tickets, { method: 'POST', query: { route: 'acao' }, token, body });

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
/** O e-mail do CADASTRO. O do login (Auth) é outro, para o #6 poder tomar este. */
const cadastro = apelido => `a5.${apelido}.${RUN}@christus.teste`;
const CONTAS = [];
async function conta(apelido, role, siteIds, emailDoCadastro = cadastro(apelido)) {
  const loginEmail = `a5.login.${apelido}.${RUN}@test.local`;
  const j = await postAuth('signUp', { email: loginEmail, password: 'Test@123456', returnSecureToken: true });
  const docId = `user-a5-${apelido}`;
  CONTAS.push(docId);
  const doc = { name: `A5 ${apelido}`, authUid: j.localId, role, status: 'Ativo', active: true, regionIds: [], siteIds };
  if (emailDoCadastro !== undefined) doc.email = emailDoCadastro;
  await db.collection('users').doc(docId).set(doc);
  return { token: j.idToken, loginEmail };
}

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const U1 = cadastro('u1');
const U2 = cadastro('u2');
const UZ = cadastro('uz');
const DALVO = cadastro('diretor-alvo');

// S1 = pql3 (Universidade), S2 = sul3 (Região Sul) — do seed.
const S1 = { sede: 'PQL3', siteId: 'pql3', region: 'Universidade', regionId: 'universidade' };
const S2 = { sede: 'SUL3', siteId: 'sul3', region: 'Região Sul', regionId: 'regiao-sul' };
const ID = {
  A1: 'OS-994501', A2: 'OS-994502', L: 'OS-994503', L2: 'OS-994504', L3: 'OS-994505',
  V0: 'OS-994506', V1: 'OS-994507', V2: 'OS-994508', M: 'OS-994509', M2: 'OS-994510',
  LEG: 'OS-994511', C: 'OS-994512', E: 'OS-994513', Z: 'OS-994514', F: 'OS-994515',
  CC: 'OS-994516', DIR: 'OS-994517', CD: 'OS-994518',
};
const NAO_EXISTE = 'OS-994599';
const trk = k => `trk_a5_${k}`;
const DO_U1 = ['A1', 'L', 'L2', 'L3', 'F'];
const chave = prefixo => `${prefixo}-${randomUUID()}`;

/** OS-A2 (de U2): U1 em cópia, como diretor e no ccEmail; campos internos com sentinela. */
const CAMPOS_A2 = {
  requesterEmail: U2,
  requesterCcEmails: [U1],
  directorEmails: [U1],
  ccEmail: U1,
  directorCcEmails: ['SENT-A5-directorCc@x.local'],
  assignedEmail: 'SENT-A5-assigned@x.local',
  orcamento: { previsto: 'SENT-A5-orcamento' },
  attachments: [{ id: 'a1', name: 'SENT-A5-anexo.pdf', path: 'attachments/SENT-A5-caminho', driveFileId: 'SENT-A5-drive' }],
  nextAction: { what: 'SENT-A5-nextAction', ownerEmail: 'SENT-A5-owner@x.local', dueAt: dias(2) },
  closureChecklist: { closureNotes: 'SENT-A5-closureNotes', documents: [{ id: 'd1', name: 'SENT-A5-doc.pdf', path: 'x/y' }] },
  executionProgress: { measurementSheetUrl: 'https://SENT-A5-planilha', currentPercent: 30 },
  campoNovoInterno: 'SENT-A5-campoNovo',
  history: [
    { id: 'a2-pub', type: 'customer', visibility: 'public', sender: 'Solicitante A5', time: dias(-3), text: 'PUBLICO-A5 a goteira voltou' },
    { id: 'a2-int', type: 'internal', visibility: 'internal', sender: 'Gestora', time: dias(-2), text: 'SENT-A5-NOTA-INTERNA' },
    { id: 'a2-dir', type: 'internal', visibility: 'internal', channel: 'director', sender: 'Gestora', time: dias(-1), text: 'SENT-A5-DIRETORIA' },
  ],
};

async function apagarOs(id) {
  const ref = db.collection('tickets').doc(id);
  for (const sub of ['historyEntries', 'contracts', 'payments', 'measurements']) {
    for (const d of (await ref.collection(sub).get()).docs) await d.ref.delete();
  }
  await ref.delete().catch(() => {});
  for (const [col, campo] of [['emailOutbox', 'ticketId'], ['auditLogs', 'entityId'], ['notifications', 'ticketId']]) {
    for (const d of (await db.collection(col).where(campo, '==', id).get()).docs) await d.ref.delete();
  }
}
async function limpar() {
  for (const id of [...Object.values(ID), NAO_EXISTE]) await apagarOs(id);
  for (const docId of CONTAS) await db.collection('users').doc(docId).delete().catch(() => {});
}

const base = (k, extra) => ({
  subject: `Teste A5 ${k}`, status: 'Em andamento', priority: 'Alta', type: 'Corretiva', sector: 'Manutenção',
  requester: 'Solicitante A5', trackingToken: trk(k), time: dias(-20), createdAt: dias(-20), updatedAt: dias(-1),
  stageEnteredAt: dias(-2), ...S1, ...extra,
});

async function semear() {
  await limpar();
  const os = (k, extra) => db.collection('tickets').doc(ID[k]).set(base(k, extra));
  await os('A1', { requesterEmail: U1, status: 'Aguardando aprovação da manutenção' });
  await os('A2', CAMPOS_A2);
  await os('L', { requesterEmail: `Fulano <${U1.toUpperCase()}>` });
  await os('L2', { requesterEmail: `  ${U1}  ` });
  await os('L3', { requesterEmail: U1.toUpperCase() });
  await os('V0', {});
  await os('V1', { requesterEmail: '' });
  await os('V2', { requesterEmail: '   ' });
  await os('M', { requesterEmail: `mariana.${U1}` });
  await os('M2', { requesterEmail: `${U1}.evil.com` });
  await os('LEG', { requesterEmail: `${U2}, ${U1}` });
  await os('C', { ...S2, requesterEmail: U1 });
  await os('E', { requesterEmail: U2, status: 'Encerrada', closedAt: dias(-2), stageEnteredAt: dias(-2) });
  await os('Z', { requesterEmail: UZ });
  await os('F', { requesterEmail: U1, status: 'Encerrada', closedAt: dias(-1), stageEnteredAt: dias(-1) });
  await os('CC', { requesterEmail: U2, requesterCcEmails: [U1] });
  await os('DIR', { requesterEmail: U2, directorEmails: [U1], ccEmail: U1 });
  await os('CD', { ...S2, requesterEmail: U2, directorEmails: [DALVO] });
  // Contrato e pagamento com valores: o `procurement` público não pode levá-los (#14), e
  // `OS-…/contracts/contract-1` não pode ser lido como OS (#11).
  for (const k of ['A1', 'A2']) {
    const ref = db.collection('tickets').doc(ID[k]);
    await ref.collection('contracts').doc('contract-1').set({ vendor: `SENT-A5-vendor-${k}`, value: 'SENT-A5-valor', status: 'signed', subject: `SENT-A5-contrato-${k}` });
    await ref.collection('payments').doc('p1').set({ vendor: `SENT-A5-vendor-pag-${k}`, value: 'SENT-A5-valor-pag', status: 'pending', dueAt: dias(10) });
  }
}

const daLista = (json, id) => (json?.tickets || []).find(t => t.id === id);
const chavesNoTexto = texto => [...new Set((texto.match(/trk_a5_[A-Z0-9]+/g) || []))].sort();
const semCache = r => String(r.headers['cache-control'] || '').replace(/\s/g, '') === 'private,no-store';
const semChaves = r => !/trk_a5_|aval_[0-9a-f]{8}/.test(r.texto);
const soLeitura = (r, id) => r.status === 200 && r.json?.ok === true && r.json?.somenteLeitura === true && r.json?.ticket?.id === id;

async function main() {
  await semear();
  const admin = await login('admin@test.local');
  const gestor = await login('gestor.e2e@test.local');
  const diretor = await login('diretor.e2e@test.local');
  const u1 = (await conta('u1', 'Usuario', ['pql3'])).token;
  const contaU2 = await conta('u2', 'Usuario', ['pql3']);
  const u2 = contaU2.token;
  const u3 = (await conta('u3', 'Usuario', ['sul3'])).token;
  const u0sem = (await conta('u0-sem', 'Usuario', ['pql3'], undefined)).token;
  const u0vazio = (await conta('u0-vazio', 'Usuario', ['pql3'], '')).token;
  const uz = (await conta('uz', 'usuario', ['pql3'])).token;

  // ── A LISTA DE QUEM NÃO É DA EQUIPE ─────────────────────────────────────────────
  const lU1 = await lista(u1);
  const since = lU1.json?.serverTime;
  check('a lista de U1 responde 200', lU1.status === 200, `HTTP ${lU1.status}`);
  const a2 = daLista(lU1.json, ID.A2);
  check('#1 OS-A2 (do colega) na lista de U1: sem a chave `trackingToken`, `minha: false`, e trk_a5_A2 em lugar nenhum do JSON',
    Boolean(a2) && !('trackingToken' in a2) && a2.minha === false && !lU1.texto.includes(trk('A2')), JSON.stringify(a2 && { t: a2.trackingToken, minha: a2.minha }));
  check('#1 a lista inteira de U1 só tem as chaves das OS dele',
    JSON.stringify(chavesNoTexto(lU1.texto)) === JSON.stringify(DO_U1.map(trk).sort()), chavesNoTexto(lU1.texto).join(', '));
  const cc = daLista(lU1.json, ID.CC);
  check('#3 U1 só em `requesterCcEmails` (OS-CC): sem chave, `minha: false`', Boolean(cc) && !('trackingToken' in cc) && cc.minha === false);
  const dir = daLista(lU1.json, ID.DIR);
  check('#4 U1 em `directorEmails` e `ccEmail` (OS-DIR): sem chave, `minha: false`', Boolean(dir) && !('trackingToken' in dir) && dir.minha === false);
  const prefixos = [ID.M, ID.M2].map(id => daLista(lU1.json, id));
  check('#7 prefixo (mariana.u1@…) e sufixo (u1@….evil.com): sem chave',
    prefixos.every(o => o && !('trackingToken' in o) && o.minha === false));
  const leg = daLista(lU1.json, ID.LEG);
  check('#8 lista legada "u2@…, u1@…": U1 NÃO é quem abriu', Boolean(leg) && !('trackingToken' in leg) && leg.minha === false);
  const a1 = daLista(lU1.json, ID.A1);
  check('#20 OS-A1 (dele): `trackingToken === trk_a5_A1` e `minha: true`', a1?.trackingToken === trk('A1') && a1?.minha === true,
    JSON.stringify(a1 && { t: a1.trackingToken, minha: a1.minha }));
  const variantes = [ID.L, ID.L2, ID.L3].map(id => daLista(lU1.json, id));
  check('#21 "Fulano <U1@…>", com espaços e em maiúsculas: `minha: true` com a chave',
    variantes.every((o, i) => o?.minha === true && o?.trackingToken === trk(['L', 'L2', 'L3'][i])));
  check('#15 ser quem abriu não amplia escopo: OS-C (dele, em S2) não está na lista', !daLista(lU1.json, ID.C));

  // #8 contraprova: para U2 o primeiro da lista legada é ele.
  const lU2 = await lista(u2);
  const legU2 = daLista(lU2.json, ID.LEG);
  check('#8 … e U2 (o primeiro) é', legU2?.minha === true && legU2?.trackingToken === trk('LEG'));

  // #5 cadastro sem e-mail × OS sem e-mail.
  for (const [nome, token] of [['sem o campo email', u0sem], ["com email ''", u0vazio]]) {
    const l = await lista(token);
    const vs = [ID.V0, ID.V1, ID.V2].map(id => daLista(l.json, id));
    check(`#5 cadastro ${nome} × OS sem e-mail (ausente, '', '   '): nenhuma chave na lista`,
      l.status === 200 && vs.every(o => o && o.minha === false && !('trackingToken' in o)) && chavesNoTexto(l.texto).length === 0,
      `chaves: ${chavesNoTexto(l.texto).join(', ') || 'nenhuma'}`);
  }

  // #25 papel desconhecido. ⚠️ MUDOU em 04/12/2026 (papel Diretor aposentado): papel fora
  // de Admin/Gestor/Usuario — 'usuario' minúsculo incluído — para em `resolveAuthenticatedUser`
  // com 403, sem OS e sem chave nenhuma. Antes ele entrava como Usuario e via a própria OS.
  const lUz = await lista(uz);
  check("#25 papel 'usuario' (desconhecido): 403 'Papel sem acesso.', sem OS nem chave",
    lUz.status === 403 && lUz.json?.error === 'Papel sem acesso.' && !Array.isArray(lUz.json?.tickets) && chavesNoTexto(lUz.texto).length === 0,
    `HTTP ${lUz.status} ${chavesNoTexto(lUz.texto).join(', ')}`);

  // ── #9–#18: A LEITURA SÓ LEITURA ────────────────────────────────────────────────
  const anon = await acompanhar(null, ID.A2);
  check('#9 sem login: 401, sem corpo de OS', anon.status === 401 && !('ticket' in (anon.json || {})) && !/SENT-A5|PUBLICO-A5/.test(anon.texto) && semChaves(anon),
    `HTTP ${anon.status}`);

  const inexistente = await acompanhar(u1, NAO_EXISTE);
  const foraDoEscopo = await acompanhar(u1, ID.C);
  const u3EmA1 = await acompanhar(u3, ID.A1);
  check('#10 inexistente, fora do escopo (OS-C, dele em S2) e U3 em OS-A1: 404 com corpo e cabeçalhos idênticos',
    inexistente.status === 404 && [foraDoEscopo, u3EmA1].every(r => r.status === 404 && r.texto === inexistente.texto
      && JSON.stringify(r.headers) === JSON.stringify(inexistente.headers))
      && inexistente.json?.ok === false && inexistente.json?.error === 'OS não encontrada.',
    `${inexistente.status} ${inexistente.texto} | ${foraDoEscopo.status} ${foraDoEscopo.texto} | ${u3EmA1.status}`);

  const malformados = [`${ID.A1}/contracts/contract-1`, '..%2F', `../${ID.A1}`, '', '   ', [ID.A1, ID.A2], 'OS-' + '9'.repeat(500), 'OS-123', 'OS-1234567890', `${ID.A1}x`];
  for (const [nome, token] of [['U1', u1], ['Admin', admin]]) {
    const rs = [];
    for (const id of malformados) rs.push(await acompanhar(token, id));
    check(`#11 id malformado (${malformados.length} formas) como ${nome}: 400, sem OS e sem o contrato`,
      rs.every(r => r.status === 400 && r.json?.ok === false && !('ticket' in (r.json || {})) && !/SENT-A5/.test(r.texto) && semChaves(r)),
      rs.map(r => r.status).join(','));
  }

  const lidaE = await acompanhar(u1, ID.E);
  check('#12 OS-E (Encerrada, avaliável, de U2): só leitura, sem trk_a5_E e sem aval_',
    soLeitura(lidaE, ID.E) && !lidaE.texto.includes(trk('E')) && !lidaE.texto.includes('aval_') && !('trackingToken' in (lidaE.json?.ticket || {})),
    `HTTP ${lidaE.status}`);
  const docE = (await db.collection('tickets').doc(ID.E).get()).data() || {};
  check('#13 a leitura não criou `avaliacaoToken` em OS-E', !('avaliacaoToken' in docE), String(docE.avaliacaoToken || ''));

  const lidaA2 = await acompanhar(u1, ID.A2);
  const proc = lidaA2.json?.procurement || {};
  const sobrou = (lidaA2.texto.match(/SENT-A5-[A-Za-z0-9-]+/g) || []);
  check('#14 OS-A2 lida por U1: nenhuma sentinela (e-mails, notas, Diretoria, anexos, orçamento, contrato), nem os e-mails de U1/U2',
    lidaA2.status === 200 && sobrou.length === 0 && !lidaA2.texto.includes(U1) && !lidaA2.texto.includes(U2), sobrou.slice(0, 5).join(', '));
  check('#14 … `procurement` com contrato e pagamento sem `vendor`/`value`, e a mensagem pública presente (não é payload vazio)',
    proc.contract?.vendor === '' && proc.contract?.value === '' && proc.payments?.length === 1
      && proc.payments.every(p => p.vendor === '' && p.value === '') && lidaA2.texto.includes('PUBLICO-A5'),
    JSON.stringify(proc.contract));

  const combo1 = await acompanhar(u1, ID.A2, { tracking: trk('A1') });
  const combo2 = await acompanhar(u1, ID.A2, { historyTicketId: ID.A2 });
  check('#15 junto com `tracking` ou `historyTicketId`: 400, nenhuma chave nem OS no corpo',
    [combo1, combo2].every(r => r.status === 400 && !('ticket' in (r.json || {})) && !('history' in (r.json || {})) && semChaves(r)),
    `${combo1.status}, ${combo2.status}`);

  const antesA2 = (await db.collection('tickets').doc(ID.A2).get()).data();
  const valida = await patch({ id: ID.A2, updates: { closureChecklist: { requesterApproved: true } } }, u1);
  const msgVazia = await patch({ trackingToken: '', publicMessage: 'SENT-A5-MSG-SEM-CHAVE' }, u1);
  const depoisA2 = (await db.collection('tickets').doc(ID.A2).get()).data();
  check('#16 U1 sem a chave: validar pelo PATCH com login e mensagem com chave vazia → 403, OS-A2 inalterada',
    valida.status === 403 && msgVazia.status === 403 && JSON.stringify(antesA2) === JSON.stringify(depoisA2),
    `${valida.status}, ${msgVazia.status}`);

  const ok200 = await acompanhar(u1, ID.A2);
  check('#18 `Cache-Control: private, no-store` no 200, 404, 400 e 401 do `?acompanhar=`',
    [ok200, inexistente, combo1, anon].every(semCache), [ok200, inexistente, combo1, anon].map(r => r.headers['cache-control']).join(' | '));

  // ── #23, #24, #27: QUEM PODE LER ────────────────────────────────────────────────
  const pelaLeitura = await acompanhar(u1, ID.A1);
  const peloLink = await rastreio(trk('A1'));
  const normalizar = r => {
    const { ticket = {}, procurement } = r.json || {};
    const { trackingToken: _t, avaliacaoToken: _a, ...resto } = ticket;
    return JSON.stringify({ ticket: resto, procurement });
  };
  check('#23 `?acompanhar=OS-A1` e `?tracking=trk_a5_A1` dão o MESMO conteúdo (sem as chaves)',
    pelaLeitura.status === 200 && peloLink.status === 200 && normalizar(pelaLeitura) === normalizar(peloLink),
    `HTTP ${pelaLeitura.status}/${peloLink.status}`);
  check('#23 … e a leitura não traz a chave nem a avaliação, só `somenteLeitura: true`',
    soLeitura(pelaLeitura, ID.A1) && semChaves(pelaLeitura));

  const minusculas = await acompanhar(u1, ID.A2.toLowerCase());
  check('#24 U1 lê OS-A2 do colega (e com o id em minúsculas): 200 só leitura, sem chaves',
    soLeitura(lidaA2, ID.A2) && soLeitura(minusculas, ID.A2) && semChaves(lidaA2) && semChaves(minusculas),
    `${lidaA2.status}, ${minusculas.status}`);

  const gestorLe = await acompanhar(gestor, ID.A2);
  const adminLe = await acompanhar(admin, ID.C);
  check('#27 a equipe no `?acompanhar=`: Gestor S1 em OS-A2 e Admin em OS-C → 200, só o payload público, sem chaves',
    soLeitura(gestorLe, ID.A2) && soLeitura(adminLe, ID.C) && semChaves(gestorLe) && semChaves(adminLe) && !/SENT-A5/.test(gestorLe.texto),
    `${gestorLe.status}, ${adminLe.status}`);

  // ── #17: A AVALIAÇÃO ALHEIA ─────────────────────────────────────────────────────
  // Quem abriu OS-E (U2) gera o link de avaliação pelo caminho normal…
  const trkE = daLista(lU2.json, ID.E)?.trackingToken;
  const rastreioE = await rastreio(trkE || 'sem-chave');
  const avalE = rastreioE.json?.ticket?.avaliacaoToken || '';
  check('#17 contraprova: U2 (quem abriu OS-E) recebe a chave e, pelo link, o `avaliacaoToken`',
    trkE === trk('E') && /^aval_[0-9a-f]{32}$/.test(avalE), `chave ${trkE || 'ausente'}, aval ${avalE ? 'sim' : 'não'}`);
  // … e ela não chega a U1 por nenhum caminho.
  await acao(gestor, { id: ID.A2, acao: 'escrever', chave: chave('nota'), dados: { modo: 'interna', texto: 'SENT-A5-DELTA nota' } });
  await db.collection('tickets').doc(ID.E).set({ updatedAt: new Date() }, { merge: true });
  const dU1 = await delta(u1, since);
  const lU1b = await lista(u1);
  const lidaE2 = await acompanhar(u1, ID.E);
  check('#17 o `avaliacaoToken` de OS-E não aparece na lista, no delta nem no `?acompanhar=` de U1',
    Boolean(avalE) && [dU1, lU1b, lidaE2].every(r => r.status === 200 && !r.texto.includes(avalE) && !r.texto.includes(trk('E'))),
    [dU1, lU1b, lidaE2].map(r => r.status).join(','));

  // ── #2: O DELTA ─────────────────────────────────────────────────────────────────
  const a2Delta = daLista(dU1.json, ID.A2);
  check('#2 o delta de U1 traz OS-A2 (o Gestor mexeu) sem a chave e com `minha: false`',
    dU1.json?.mode === 'delta' && Boolean(a2Delta) && !('trackingToken' in a2Delta) && a2Delta.minha === false && !dU1.texto.includes(trk('A2')),
    `mode=${dU1.json?.mode}, A2 ${a2Delta ? 'veio' : 'não veio'}`);

  // ── #26, #28: A EQUIPE INALTERADA ───────────────────────────────────────────────
  const internasA2 = ['SENT-A5-orcamento', 'SENT-A5-NOTA-INTERNA', 'SENT-A5-DIRETORIA', 'SENT-A5-anexo.pdf', U2, U1];
  const [lA, lG, lD] = [await lista(admin), await lista(gestor), await lista(diretor)];
  for (const [nome, l] of [['Admin', lA], ['Gestor S1', lG]]) {
    const os = daLista(l.json, ID.A2);
    const faltam = internasA2.filter(s => !JSON.stringify(os || {}).includes(s));
    const semChave = Object.entries(ID).filter(([k, id]) => daLista(l.json, id) && daLista(l.json, id).trackingToken !== trk(k)).map(([k]) => k);
    check(`#26 ${nome}: toda OS da suíte na lista com a sua chave, e OS-A2 inteira`,
      Boolean(os) && faltam.length === 0 && semChave.length === 0, `faltam: ${faltam.join(', ')}; sem chave: ${semChave.join(', ')}`);
  }
  // O Diretor foi aposentado em 04/12/2026: o cadastro do seed não é mais equipe, nem nada.
  const dD = await delta(diretor, since);
  check('#26 papel aposentado (Diretor): lista e delta 403, sem chave nenhuma',
    lD.status === 403 && dD.status === 403 && lD.json?.error === 'Papel sem acesso.' && chavesNoTexto(lD.texto + dD.texto).length === 0,
    `HTTP ${lD.status}/${dD.status}`);
  const deltas = [await delta(admin, since), await delta(gestor, since)];
  check('#26 deltas da equipe: OS-E com a chave, e OS-A2 com a chave e a nota nova',
    deltas.every(r => daLista(r.json, ID.E)?.trackingToken === trk('E'))
      && deltas.every(r => daLista(r.json, ID.A2)?.trackingToken === trk('A2') && r.texto.includes('SENT-A5-DELTA')),
    deltas.map(r => `${r.json?.mode}`).join(','));

  const resposta = await acao(gestor, { id: ID.A2, acao: 'escrever', chave: chave('nota'), dados: { modo: 'interna', texto: 'SENT-A5-RESPOSTA' } });
  check('#28 a ação do Gestor devolve OS-A2 inteira, com a chave',
    resposta.status === 200 && resposta.json?.ticket?.trackingToken === trk('A2') && resposta.json?.ticket?.requesterEmail === U2
      && JSON.stringify(resposta.json?.ticket || {}).includes('SENT-A5-orcamento'),
    `HTTP ${resposta.status}`);

  // #29 (parte de integração; o completo é tests/unit/projecaoDaOs.test.ts): as contas
  // compartilhadas com o servidor dão o mesmo número com a OS de U1 e a da equipe.
  const idsDeU1 = new Set((lU1b.json?.tickets || []).map(t => t.id));
  const comData = t => ({ ...t, time: new Date(t.time), closedAt: t.closedAt ? new Date(t.closedAt) : null });
  const contas = ts => {
    const agora = new Date();
    const fechadas = indicadores.fechadasNoPeriodo(ts, new Date(0), agora);
    return JSON.stringify({
      volume: indicadores.volumeDoPeriodo(ts),
      travadas: indicadores.filaTravada(ts, indicadores.bloqueioParaAvancar),
      resolucao: indicadores.tempoDeResolucao(fechadas),
      placar: placarDasAvaliacoes(ts),
      suspensas: ts.filter(t => suspensaVigente(t, agora)).length,
    });
  };
  const lA2 = await lista(admin);
  const daEquipe = (lA2.json?.tickets || []).filter(t => idsDeU1.has(t.id)).map(comData);
  const deU1 = (lU1b.json?.tickets || []).map(comData);
  check('#29 indicadores iguais com as OS de U1 (próprias e alheias) e as da equipe',
    deU1.length > 0 && daEquipe.length === deU1.length && contas(daEquipe) === contas(deU1), `${deU1.length} OS`);

  // ── #22: QUEM ABRIU CONTINUA AGINDO (+ R2) ─────────────────────────────────────
  const chaveA1 = a1?.trackingToken || 'sem-chave';
  const lerA1 = await rastreio(chaveA1);
  const mensagem = await patch({ trackingToken: chaveA1, publicMessage: 'Mensagem do dono A5' });
  const validou = await patch({ trackingToken: chaveA1, updates: { closureChecklist: { requesterApproved: true } } });
  const docA1 = (await db.collection('tickets').doc(ID.A1).get()).data() || {};
  check('#22 U1 com a chave de OS-A1: `?tracking=` 200, mensagem 200, validação 200 e a OS foi para "Aguardando pagamento"',
    lerA1.status === 200 && mensagem.status === 200 && validou.status === 200 && docA1.status === 'Aguardando pagamento'
      && (docA1.history || []).some(h => h.text === 'Mensagem do dono A5'),
    `${lerA1.status}, ${mensagem.status}, ${validou.status}, status=${docA1.status}`);
  const auditA1 = (await db.collection('auditLogs').where('entityId', '==', ID.A1).get()).docs.map(d => d.data());
  const pelaChave = auditA1.filter(a => ['tickets.tracking.message', 'tickets.tracking.approve'].includes(a.action));
  check('R2 a auditoria da mensagem e da validação pelo link diz `link-de-acompanhamento`, não o solicitante',
    pelaChave.length === 2 && pelaChave.every(a => a.actor === 'link-de-acompanhamento'), JSON.stringify(pelaChave.map(a => [a.action, a.actor])));

  const chaveF = daLista(lU1.json, ID.F)?.trackingToken || 'sem-chave';
  const rastreioF = await rastreio(chaveF);
  const avalF = rastreioF.json?.ticket?.avaliacaoToken;
  const avaliou = await patch({ avaliacaoToken: avalF || 'sem-aval', avaliacao: { nota: 5, resolveu: true } });
  check('#22 OS-F (dele, Encerrada): a chave → `?tracking=` devolve `avaliacaoToken` → avaliar 200',
    chaveF === trk('F') && /^aval_/.test(avalF || '') && avaliou.status === 200, `chave ${chaveF}, avaliar HTTP ${avaliou.status}`);

  // ── #6: O E-MAIL DO TOKEN TROCADO (M1) ──────────────────────────────────────────
  const trocou = await postAuth('update', { idToken: u2, email: U1, returnSecureToken: true });
  const u2Trocado = trocou.email === U1 ? await login(U1) : null;
  const doToken = u2Trocado ? payloadDoToken(u2Trocado) : {};
  check('#6 pré-condição: U2 trocou o e-mail do Auth para o cadastro de U1 e o token novo diz isso, sem verificação',
    doToken.email === U1 && doToken.email_verified === false, JSON.stringify({ email: doToken.email, verificado: doToken.email_verified, erro: trocou.error?.message }));
  const lTrocado = u2Trocado ? await lista(u2Trocado) : { json: {}, texto: '' };
  const a1Trocado = daLista(lTrocado.json, ID.A1);
  const a2Trocado = daLista(lTrocado.json, ID.A2);
  check('#6 com o e-mail do token trocado: OS-A1 (de U1) sem chave e `minha: false`; OS-A2 (do cadastro de U2) continua `minha: true`',
    Boolean(a1Trocado) && !('trackingToken' in a1Trocado) && a1Trocado.minha === false && !lTrocado.texto.includes(trk('A1'))
      && a2Trocado?.minha === true && a2Trocado?.trackingToken === trk('A2'),
    chavesNoTexto(lTrocado.texto).join(', '));

  // #30 A CONTAGEM: emulador órfão ou caso que deixou de rodar não sai verde vazio.
  const feitas = results.length;
  check(`#30 a suíte fez as ${ESPERADO} verificações esperadas antes desta`, feitas === ESPERADO, `fez ${feitas}`);

  // ── #19 (F1): Diretor por e-mail trocado — FECHADO PELA REMOÇÃO (04/12/2026) ──────
  // Era LIMITAÇÃO registrada: o Diretor que trocava o e-mail do Auth para o de outro
  // diretor designado via a OS dele. Sem o papel, nem a designação nem a conta valem.
  const dz = await conta('diretor-z', 'Diretor', ['pql3']);
  await postAuth('update', { idToken: dz.token, email: DALVO, returnSecureToken: true });
  const dzTrocado = await login(DALVO).catch(() => null);
  const lDz = dzTrocado ? await lista(dzTrocado) : { status: null, json: {} };
  check('#19 Diretor com o e-mail do token trocado para o de outro designado → 403, sem a OS',
    Boolean(dzTrocado) && lDz.status === 403 && !daLista(lDz.json, ID.CD), `HTTP ${lDz.status}`);

  await limpar();
  const falhas = results.filter(r => !r.pass).length;
  console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
  return falhas > 0 ? 1 : 0;
}

main()
  .then(async codigo => {
    await db.terminate().catch(() => {});
    process.exitCode = codigo;
  })
  .catch(async error => {
    console.error('FALHOU  erro inesperado —', error);
    await limpar().catch(() => {});
    await db.terminate().catch(() => {});
    process.exitCode = 1;
  });
