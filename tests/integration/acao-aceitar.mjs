/**
 * CASOS DE ATAQUE — POST /api/tickets?route=acao, ações 'aceitar' e 'corrigir-local' (F3.5).
 * Os casos 1–65 são do `seguranca` (escritos ANTES da implementação, 14/12/2026); a numeração
 * é a do relato dele. A seção L (corrigir-local) e a G do PATCH no detalhe do local (A10) são
 * do `back`. Handler chamado direto, como em acao-trocar-etapa.mjs.
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`.
 * ⚠️ Confira a contagem final: suíte que não roda nada também sai 0.
 * Casos "(decisão)" fixam uma escolha do desenho; se ela mudar, mude o esperado, não apague.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';

const ch = n => String.fromCharCode(n);
const NUL = ch(0), CR = ch(13), LF = ch(10), TAB = ch(9), ZWSP = ch(0x200b), NBSP = ch(0xa0), BIDI = ch(0x202e);

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
// `= {}` para a suíte rodar (e falhar) sem a tabela.
const { CODIGOS_DE_RECUSA_DA_ACAO: CODIGOS = {} } = await import('../../api/_lib/acoesDaOs.js');

// Sem a rota, todo POST cai na criação de OS ("ticket é obrigatório."): contado no fim.
const respostasDaCriacao = [];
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
        if (query.route === 'acao' && json?.error === 'ticket é obrigatório.') respostasDaCriacao.push(json);
        if (query.route === 'acao' && json?.ok === false) recusasDaAcao.push({ status: res.statusCode, json });
        resolve({ status: res.statusCode, json });
      },
    };
    handler(req, res).catch(reject);
  });
}
const acao = (token, body) => chamar(tickets, { method: 'POST', query: { route: 'acao' }, token, body });
const patch = (token, body) => chamar(tickets, { method: 'PATCH', token, body });
const chaveA = () => `aceite-${randomUUID()}`;
const chaveL = () => `local-${randomUUID()}`;
const chaveE = () => `etapa-${randomUUID()}`;
const aceitar = (token, id, dados, k = chaveA()) => acao(token, { id, acao: 'aceitar', chave: k, dados });
const corrigir = (token, id, dados, k = chaveL()) => acao(token, { id, acao: 'corrigir-local', chave: k, dados });
const trocar = (token, id, dados, k = chaveE()) => acao(token, { id, acao: 'trocar-etapa', chave: k, dados });
/** O corpo base B do relato. */
const base = (extra = {}) => ({ de: 'Nova OS', equipe: 'Construtora', urgencia: 'Alta', ambientes: ['banheiro'], andar: '2', ...extra });

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
async function login(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}
const contas = [];
/** Conta nova com cadastro próprio. `emailDoCadastro` ≠ e-mail do token quando informado. */
async function conta(rotulo, cadastro) {
  const email = `aceite.${rotulo}.${Date.now()}@test.local`;
  const r = await fetch(`${AUTH}:signUp?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  const docId = `user-aceite-${rotulo}`;
  contas.push(docId);
  await db.collection('users').doc(docId).set({
    name: `Conta ${rotulo}`, email, authUid: j.localId, status: 'Ativo', active: true,
    regionIds: ['universidade'], siteIds: ['pql3'], ...cadastro,
  });
  return j.idToken;
}

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const iso = d => new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' });
const OS = Array.from({ length: 60 }, (_, i) => `OS-99520${String(i).padStart(2, '0')}`);
const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const historico = async id => (await db.collection('tickets').doc(id).collection('historyEntries').get()).docs.map(d => d.data());
const outbox = async id => (await db.collection('emailOutbox').where('ticketId', '==', id).get()).docs.map(d => d.data());
const auditoria = async id => (await db.collection('auditLogs').where('entityId', '==', id).get()).docs.map(d => d.data());
const FORA = { regionId: 'regiao-aldeota', siteId: 'bs', region: 'regiao-aldeota', sede: 'BS' };
const ASSUNTO = 'Vazamento no banheiro do 2º andar';

async function limparOs(id) {
  const ref = db.collection('tickets').doc(id);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
  for (const [col, campo] of [['emailOutbox', 'ticketId'], ['auditLogs', 'entityId']]) {
    for (const d of (await db.collection(col).where(campo, '==', id).get()).docs) await d.ref.delete();
  }
}
async function semear(id, extra = {}) {
  await limparOs(id);
  await db.collection('tickets').doc(id).set({
    subject: ASSUNTO, status: 'Nova OS', sede: 'PQL3',
    regionId: 'universidade', siteId: 'pql3', region: 'universidade',
    requester: 'Solicitante Teste', requesterEmail: 'sol@cliente.example',
    trackingToken: `trk_aceite_${id.slice(-2)}`, time: dias(-20), stageEnteredAt: dias(-20),
    marcos: { 'Nova OS': dias(-20) }, sector: 'E-mail',
    history: [], historySubcollectionReady: true,
    ...extra,
  });
}
// "Nada gravado" (relato): estes campos iguais, nenhuma entrada nova, nenhum item novo na fila.
const CAMPOS = ['status', 'priority', 'assignedTeam', 'vendorIds', 'assignedEmail', 'ambientes', 'andar', 'ambienteDoPalpite',
  'location', 'responsible', 'marcos', 'stageEnteredAt', 'updatedAt', 'sector', 'siteId', 'regionId', 'sede',
  'macroServiceId', 'macroServiceName'];
async function foto(id) {
  const d = (await ler(id)) || {};
  // O histórico EMBUTIDO também (auditor F3.5): a subcoleção sozinha não pega uma entrada gravada só no array.
  return { campos: JSON.stringify(CAMPOS.map(c => d[c] ?? null)), embutido: JSON.stringify(d.history ?? null), nHist: (await historico(id)).length, nOut: (await outbox(id)).length };
}
async function intacta(id, antes) {
  const agora = await foto(id);
  return agora.campos === antes.campos && agora.embutido === antes.embutido && agora.nHist === antes.nHist && agora.nOut === antes.nOut;
}
/** Recusa com código, OS intacta e a recusa auditada com o código (e a chave, se válida). */
// O 403 `papel` sai em handleAcaoDaOs, ANTES do esqueleto que audita (F2.0): sem auditoria.
async function deveRecusar(desc, { token, id, corpo, http, codigo, auditado = codigo, chaveValida = true, auditar = codigo !== 'papel' }) {
  const existe = typeof id === 'string' && /^OS-\d+$/.test(id) && Boolean(await ler(id));
  const antes = existe ? await foto(id) : null;
  const r = await acao(token, corpo);
  let ok = r.status === http && r.json?.codigo === codigo && (!antes || await intacta(id, antes));
  let detalhe = `HTTP ${r.status} ${r.json?.codigo || r.json?.error || ''}`;
  if (ok && auditar && typeof id === 'string' && /^OS-\d+$/.test(id)) {
    const chaveDoCorpo = chaveValida ? corpo.chave : null;
    const achou = (await auditoria(id)).some(a => a.action === 'tickets.acao.rejected' && a.before?.motivo === auditado
      && a.before?.chave === chaveDoCorpo && a.before?.acao === corpo.acao);
    ok = achou;
    if (!achou) detalhe += ' (sem auditoria da recusa)';
  }
  check(desc, ok, detalhe);
  return r;
}
const recusaAceite = (desc, token, id, dados, http, codigo, extra = {}) =>
  deveRecusar(desc, { token, id, corpo: { id, acao: 'aceitar', chave: chaveA(), dados }, http, codigo, ...extra });

// ── Cadastro de teste: catálogo, equipe inativa e terceiros ──────────────────────
await db.collection('macroServices').doc('coberta-fachada').set({ name: 'Coberta e fachada', active: true });
await db.collection('macroServices').doc('acabamento-divisorias').set({ name: 'Acabamento', active: true });
await db.collection('serviceCatalog').doc('pintura-fachada').set({ name: 'Pintura de fachada', macroServiceId: 'coberta-fachada', active: true });
await db.collection('serviceCatalog').doc('forro-pvc').set({ name: 'Forro PVC', macroServiceId: 'acabamento-divisorias', active: true });
await db.collection('serviceCatalog').doc('servico-inativo-aceite').set({ name: 'Inativo', macroServiceId: 'coberta-fachada', active: false });
await db.collection('teams').doc('equipe-inativa-aceite').set({ name: 'Equipe Inativa Aceite', type: 'internal', active: false });
await db.collection('vendors').doc('vendor-aceite-ativo').set({ name: 'Gesso Aceite', email: 'gesso@fornecedor.example', active: true });
await db.collection('vendors').doc('vendor-aceite-2').set({ name: 'Pintura Aceite', email: 'pintura@fornecedor.example', active: true });
await db.collection('vendors').doc('vendor-aceite-inativo').set({ name: 'Velho Aceite', email: 'velho@fornecedor.example', active: false });

for (const id of OS) await limparOs(id);
const admin = await login('admin@test.local');
const gestor = await login('gestor.e2e@test.local');
const diretor = await login('diretor.e2e@test.local');
const emailDoGestor = (await db.collection('users').doc('user-gestor-e2e').get()).data().email;
const emailDoAdmin = (await db.collection('users').doc('user-admin-test').get()).data().email;
const usuario = await conta('usuario', { role: 'Usuario' });
const gestorMinusculo = await conta('minusculo', { role: 'gestor' });
const adminComEspaco = await conta('espaco', { role: 'Admin ' });
const gestorInativo = await conta('inativo', { role: 'Gestor', status: 'Inativo', active: false });
const gestorSemTerritorio = await conta('sem-territorio', { role: 'Gestor', regionIds: [], siteIds: [] });
const gestorDeSenha = await conta('senha', { role: 'Gestor', email: 'cadastro.do.gestor@test.local' });
let r, antes, k, d, h;
const os = n => OS[n];

// ═══ 1–5. Papel e autenticação ═══════════════════════════════════════════════════
await semear(os(0));
antes = await foto(os(0));
r = await aceitar(null, os(0), base());
check('#1 sem token → 401, nada gravado', r.status === 401 && await intacta(os(0), antes), `HTTP ${r.status}`);
const rUsuario = await recusaAceite('#2 Usuario da sede → 403 papel, nada gravado', usuario, os(0), base(), 403, 'papel');
const rUsuarioInexistente = await aceitar(usuario, 'OS-9999999', base());
check('#2 …corpo igual com OS inexistente', rUsuarioInexistente.status === 403 && JSON.stringify(rUsuarioInexistente.json) === JSON.stringify(rUsuario.json));
r = await aceitar(diretor, os(0), base());
check('#3 Diretor aposentado → 403 "Papel sem acesso." sem código', r.status === 403 && r.json?.error === 'Papel sem acesso.' && !('codigo' in r.json) && await intacta(os(0), antes), `HTTP ${r.status} ${JSON.stringify(r.json)}`);
for (const [desc, tk] of [["'gestor'", gestorMinusculo], ["'Admin '", adminComEspaco]]) {
  r = await aceitar(tk, os(0), base());
  check(`#4 papel ${desc} → 403, nada gravado`, r.status === 403 && await intacta(os(0), antes), `HTTP ${r.status}`);
}
r = await aceitar(gestorInativo, os(0), base());
check('#5 cadastro inativo → 403, nada gravado', r.status === 403 && await intacta(os(0), antes), `HTTP ${r.status}`);

// ═══ 6. Autoria forjada ══════════════════════════════════════════════════════════
await semear(os(1));
r = await acao(gestor, { id: os(1), acao: 'aceitar', chave: (k = chaveA()), actor: 'Diretoria', sender: 'Diretoria', ator: { role: 'Admin' },
  dados: base({ sender: 'Diretoria', ator: 'Admin', role: 'Admin', uid: 'forjado', responsible: { email: 'forjado@evil.example', name: 'Forjado' } }) });
d = await ler(os(1));
h = await historico(os(1));
check('#6 autoria forjada ignorada: 200, linha pública "Sistema", responsável do cadastro, internas do token',
  r.status === 200 && h.find(x => x.id === k)?.sender === 'Sistema' && d.responsible?.email === emailDoGestor
  && h.filter(x => x.id !== k).every(x => /\(Gestor\)$/.test(x.sender || '')) && !JSON.stringify(h).includes('forjado') && !JSON.stringify(h).includes('Diretoria'),
  `HTTP ${r.status} resp=${d.responsible?.email}`);

// ═══ 7–10. Escopo (R3): fora do escopo = inexistente, ANTES de qualquer regra de estado ═══
await semear(os(2), FORA);
const rFora = await recusaAceite('#7 Gestor fora do território → 404 nao-encontrada (auditoria fora-do-escopo)', gestor, os(2), base(), 404, 'nao-encontrada', { auditado: 'fora-do-escopo' });
const rInexistente = await aceitar(gestor, 'OS-9999999', base());
check('#7 …corpo idêntico ao da OS inexistente', rInexistente.status === 404 && JSON.stringify(rInexistente.json) === JSON.stringify(rFora.json));
await recusaAceite('#8 fora do escopo + data antes da abertura → 404 (não 400)', gestor, os(2), base({ data: iso(-30) }), 404, 'nao-encontrada', { auditado: 'fora-do-escopo' });
await semear(os(3), { ...FORA, status: 'Aguardando Parecer Técnico' });
await recusaAceite('#8 fora do escopo + OS em Em análise → 404 (não 409)', gestor, os(3), base(), 404, 'nao-encontrada', { auditado: 'fora-do-escopo' });
await semear(os(4));
await recusaAceite('#9 Gestor sem região nem sede → 404', gestorSemTerritorio, os(4), base(), 404, 'nao-encontrada', { auditado: 'fora-do-escopo' });
await semear(os(5), { sede: '', siteId: null, regionId: null, region: '' });
await recusaAceite('#9 OS sem sede, Gestor → 404', gestor, os(5), base(), 404, 'nao-encontrada', { auditado: 'fora-do-escopo' });
r = await aceitar(admin, os(5), base());
d = await ler(os(5));
// Lê a OS (auditor F3.5): o 200 sozinho não prova que o aceite gravou.
check('#9 OS sem sede, Admin → 200, e o aceite está na OS', r.status === 200 && d.status === 'Aguardando Parecer Técnico' && d.priority === 'Alta'
  && d.assignedTeam === 'Construtora' && JSON.stringify(d.ambientes) === JSON.stringify(['banheiro']) && d.andar === '2'
  && (await historico(os(5))).some(x => x.acao?.tipo === 'aceitar'), `HTTP ${r.status} ${r.json?.codigo || ''} status=${d.status}`);
await recusaAceite('#10 território forjado no corpo não abre a OS de fora → 404', gestor, os(2),
  base({ siteId: 'pql3', regionId: 'universidade', sede: 'PQL3' }), 404, 'nao-encontrada', { auditado: 'fora-do-escopo' });
await semear(os(6));
r = await aceitar(gestor, os(6), base({ siteId: 'bs', regionId: 'regiao-aldeota', sede: 'BS', region: 'x' }));
d = await ler(os(6));
check('#10 …e na OS de dentro o território do corpo nunca é gravado', r.status === 200 && d.siteId === 'pql3' && d.regionId === 'universidade' && d.sede === 'PQL3', `HTTP ${r.status}`);

// ═══ 11. id ═══════════════════════════════════════════════════════════════════════
r = await aceitar(gestor, 'OS-999999', base());
check('#11 OS-999999 → 404 nao-encontrada', r.status === 404 && r.json?.codigo === 'nao-encontrada', `HTTP ${r.status}`);
for (const id of [`${os(0)}/historyEntries/x`, 'os-1', 123, [os(0)]]) {
  r = await aceitar(gestor, id, base());
  check(`#11 id ${JSON.stringify(id)} → 400 id-invalido`, r.status === 400 && r.json?.codigo === 'id-invalido', `HTTP ${r.status} ${r.json?.codigo}`);
}

// ═══ 12–14. Etapa de origem ═══════════════════════════════════════════════════════
for (const status of ['Aguardando Parecer Técnico', 'Encerrada', 'Cancelada', '', 'Status Desconhecido']) {
  await semear(os(7), { status });
  await recusaAceite(`#12 OS em ${JSON.stringify(status)} → 409 etapa-mudou, nada`, gestor, os(7), base(), 409, 'etapa-mudou');
}
await semear(os(8), { status: 'nova os' });
r = await aceitar(gestor, os(8), base());
check('#13 status variante "nova os" → 200, status canônico de Em análise', r.status === 200 && (await ler(os(8))).status === 'Aguardando Parecer Técnico', `HTTP ${r.status}`);
await semear(os(9));
for (const de of ['Em análise', undefined, ['Nova OS'], 'nova os']) {
  await recusaAceite(`#14 de ${JSON.stringify(de)} → 400 de-invalido`, gestor, os(9), base({ de }), 400, 'de-invalido');
}

// ═══ 15–22. Idempotência e corridas ═══════════════════════════════════════════════
await semear(os(10));
k = chaveA();
const r15a = await aceitar(gestor, os(10), base({ avisar: true }), k);
const depois15 = await ler(os(10));
const r15b = await aceitar(gestor, os(10), base({ avisar: true }), k);
check('#15 repetição após sucesso: 2ª 200 repetida, 1 entrada, 1 item, updatedAt igual, 1 auditoria de sucesso',
  r15a.status === 200 && r15b.status === 200 && r15b.json?.repetida === true && !r15a.json?.repetida
  && (await historico(os(10))).filter(x => x.id === k).length === 1 && (await outbox(os(10))).length === 1
  && (await ler(os(10))).updatedAt?.toMillis() === depois15.updatedAt?.toMillis()
  && (await auditoria(os(10))).filter(a => a.action === 'tickets.status.change').length === 1,
  `${r15a.status}/${r15b.status} repetida=${r15b.json?.repetida}`);
await semear(os(11));
k = chaveA();
await aceitar(gestor, os(11), base({ ambientes: ['banheiro', 'corredor'] }), k);
r = await aceitar(gestor, os(11), base({ ambientes: ['corredor', 'banheiro'] }), k);
check('#16 mesma chave com os ambientes em outra ordem → 200 repetida', r.status === 200 && r.json?.repetida === true, `HTTP ${r.status}`);
r = await aceitar(gestor, os(11), base({ ambientes: ['banheiro', 'corredor'], urgencia: 'Trivial' }), k);
check('#17 mesma chave, corpo diferente → 409 chave-em-uso; continua Alta', r.status === 409 && r.json?.codigo === 'chave-em-uso' && (await ler(os(11))).priority === 'Alta', `HTTP ${r.status}`);
await semear(os(12));
const uuid = randomUUID();
for (const [desc, chave] of [['etapa-<uuid>', `etapa-${uuid}`], ['maiúscula', `aceite-${uuid.toUpperCase()}`], ['aceite-<uuid>-publica', `aceite-${uuid}-publica`],
  ['local-<uuid> (a de outra ação)', `local-${uuid}`], ['__proto__', '__proto__'], ['123', 123]]) {
  await deveRecusar(`#18 chave ${desc} → 400 chave-invalida`, { token: gestor, id: os(12), corpo: { id: os(12), acao: 'aceitar', chave, dados: base() }, http: 400, codigo: 'chave-invalida', chaveValida: false });
}
for (const sufixo of ['', '-motivo', '-responsavel']) {
  await semear(os(13));
  k = chaveA();
  await patch(gestor, { id: os(13), updates: { history: [{ id: `${k}${sufixo}`, type: 'internal', text: 'entrada de antes', time: new Date() }] } });
  check(`#19 (pré) a entrada ${k.slice(0, 7)}…${sufixo} existe`, (await historico(os(13))).some(x => x.id === `${k}${sufixo}`));
  await deveRecusar(`#19 id ${sufixo || 'da chave'} já ocupado → 409 chave-em-uso, nada`, { token: gestor, id: os(13), corpo: { id: os(13), acao: 'aceitar', chave: k, dados: base({ motivo: 'm' }) }, http: 409, codigo: 'chave-em-uso' });
}
await semear(os(14));
const corrida = await Promise.all([aceitar(gestor, os(14), base({ avisar: true })), aceitar(admin, os(14), base({ avisar: true, urgencia: 'Urgente' }))]);
d = await ler(os(14));
const vencedor = corrida[0].status === 200 ? emailDoGestor : emailDoAdmin;
check('#20 corrida de dois aceites: um 200, um 409 etapa-mudou; 1 aceite; ≤1 item; responsável = vencedor',
  corrida.filter(x => x.status === 200).length === 1 && corrida.some(x => x.status === 409 && x.json?.codigo === 'etapa-mudou')
  && (await historico(os(14))).filter(x => x.acao?.tipo === 'aceitar').length === 1 && (await outbox(os(14))).length <= 1 && d.responsible?.email === vencedor,
  `${corrida.map(x => `${x.status}:${x.json?.codigo || ''}`)} resp=${d.responsible?.email}`);
await semear(os(15));
const aceitarXcancelar = await Promise.all([aceitar(gestor, os(15), base()), trocar(gestor, os(15), { etapa: 'Cancelada', de: 'Nova OS', motivo: 'duplicada' })]);
d = await ler(os(15));
const aceiteVenceu = aceitarXcancelar[0].status === 200;
const entradasDoAceite = (await historico(os(15))).filter(x => x.acao?.tipo === 'aceitar').length;
// O estado final é o de QUEM VENCEU (auditor F3.5), sem mistura dos dois.
const coerente = aceiteVenceu
  ? d.status === 'Aguardando Parecer Técnico' && JSON.stringify(d.ambientes) === JSON.stringify(['banheiro']) && entradasDoAceite === 1
  : d.status === 'Cancelada' && d.ambientes === undefined && d.andar === undefined && entradasDoAceite === 0;
check('#21 corrida aceite × cancelar: um 200, outro 409 etapa-mudou, e o estado final é o do vencedor',
  aceitarXcancelar.filter(x => x.status === 200).length === 1 && aceitarXcancelar.some(x => x.status === 409 && x.json?.codigo === 'etapa-mudou') && coerente,
  `${aceitarXcancelar.map(x => `${x.status}:${x.json?.codigo || ''}`).join()} status=${d.status} ambientes=${JSON.stringify(d.ambientes)} aceites=${entradasDoAceite}`);
await semear(os(16));
k = chaveA();
const duplo = await Promise.all([aceitar(gestor, os(16), base(), k), aceitar(gestor, os(16), base(), k)]);
check('#22 clique duplo (mesma chave em paralelo): 200 + 200 repetida, 1 entrada',
  duplo.every(x => x.status === 200) && duplo.filter(x => x.json?.repetida === true).length === 1 && (await historico(os(16))).filter(x => x.id === k).length === 1,
  duplo.map(x => `${x.status}:${x.json?.repetida}`).join());

// ═══ 23–31. Forma de dados, ambientes, andar, detalhe ═══════════════════════════════
await semear(os(17));
for (const dados of [undefined, [], 'x']) {
  await deveRecusar(`#23 dados ${JSON.stringify(dados)} → 400 dados-invalidos`, { token: gestor, id: os(17), corpo: { id: os(17), acao: 'aceitar', chave: chaveA(), dados }, http: 400, codigo: 'dados-invalidos' });
}
for (const amb of [['__proto__'], ['constructor'], ['toString'], ['hasOwnProperty']]) {
  await recusaAceite(`#24 ambientes ${JSON.stringify(amb)} → 400 ambiente-invalido`, gestor, os(17), base({ ambientes: amb }), 400, 'ambiente-invalido');
}
for (const [desc, amb] of [['texto', 'sala'], ['objeto', { 0: 'sala' }], ['vazio', []], ['6 itens', ['sala', 'banheiro', 'corredor', 'escada', 'elevador', 'recepcao']],
  ['repetido', ['sala', 'sala']], ['caixa trocada', ['Sala']], ['espaço', [' sala']], ['invisível', [`sala${ZWSP}`]], ['número', [1]], ['null', [null]],
  ['aninhado', [['sala']]], ['100.000 itens', Array.from({ length: 100_000 }, () => 'sala')], ['ausente', undefined]]) {
  await recusaAceite(`#25 ambientes ${desc} → 400 ambiente-invalido`, gestor, os(17), base({ ambientes: amb }), 400, 'ambiente-invalido');
}
for (const andar of [4, '04', '21', '0', 'Térreo', '__proto__', null, undefined]) {
  await recusaAceite(`#26 andar ${JSON.stringify(andar)} → 400 andar-invalido`, gestor, os(17), base({ andar }), 400, 'andar-invalido');
}
for (const amb of [['sala'], ['telhado', 'sala']]) {
  await recusaAceite(`#27 nao-se-aplica com ${JSON.stringify(amb)} → 400 andar-invalido`, gestor, os(17), base({ ambientes: amb, andar: 'nao-se-aplica' }), 400, 'andar-invalido');
}
for (const andar of ['3', 'nao-informado', 'varios']) {
  await recusaAceite(`#28 só ambientes sem andar + andar ${andar} → 400 andar-invalido`, gestor, os(17), base({ ambientes: ['telhado', 'quadra'], andar }), 400, 'andar-invalido');
}
r = await aceitar(gestor, os(17), base({ ambientes: ['telhado', 'quadra'], andar: 'nao-se-aplica' }));
d = await ler(os(17));
check('#28 só ambientes sem andar + nao-se-aplica → 200, gravado na ordem canônica', r.status === 200 && JSON.stringify(d.ambientes) === JSON.stringify(['quadra', 'telhado']) && d.andar === 'nao-se-aplica', `HTTP ${r.status} ${JSON.stringify(d.ambientes)}`);
await semear(os(18));
// Os preenchedores Hangul "parecem vazio" e contam como ausentes (seguranca R1, F3.5).
for (const detalhe of [undefined, '', '   ', ZWSP, '\u115F', '\u1160', '\u3164', '\uFFA0', '\u2061']) {
  await recusaAceite(`#29 Outro com detalhe ${JSON.stringify(detalhe)} → 400 detalhe-obrigatorio`, gestor, os(18), base({ ambientes: ['outro'], detalhe }), 400, 'detalhe-obrigatorio');
}
for (const [desc, detalhe] of [['bidi', `sala${BIDI}gnp`], ['NUL', `a${NUL}b`], ['\\n', `a${LF}b`], ['\\r\\n', `a${CR}${LF}b`], ['\\t', `a${TAB}b`], ['U+2028', 'sala\u20283'], ['U+2029', 'sala\u20293'],
  ['201 pontos de código', '😀'.repeat(201)], ['número', 5], ['objeto', {}], ['lista', []]]) {
  await recusaAceite(`#30 detalhe ${desc} → 400 detalhe-invalido`, gestor, os(18), base({ detalhe }), 400, 'detalhe-invalido');
}
r = await aceitar(gestor, os(18), base({ ambientes: ['outro'], detalhe: `Casa${NBSP}de bombas ${'😀'.repeat(185)}` }));
d = await ler(os(18));
check('#31 detalhe legítimo no limite (200 pontos de código, emoji) → 200; NBSP vira espaço', r.status === 200 && d.location === `Casa de bombas ${'😀'.repeat(185)}` && [...d.location].length === 200,
  `HTTP ${r.status} ${r.json?.codigo || ''} ${[...String(d.location || '')].length}`);

// ═══ 32–38. Urgência, equipe, terceiros ═══════════════════════════════════════════
await semear(os(19));
for (const urgencia of ['alta', 'URGENTE', ' Alta', ['Alta'], 'Media', '__proto__', undefined]) {
  await recusaAceite(`#32 urgência ${JSON.stringify(urgencia)} → 400 urgencia-invalida`, gestor, os(19), base({ urgencia }), 400, 'urgencia-invalida');
}
for (const equipe of ['', '   ', null, 123, ['Terceiro'], undefined]) {
  await recusaAceite(`#33 equipe ${JSON.stringify(equipe)} → 400 equipe-ausente`, gestor, os(19), base({ equipe }), 400, 'equipe-ausente');
}
for (const equipe of ['Equipe Fantasma', 'terceiro', 'construtora', ' Construtora', 'Equipe Inativa Aceite', '__proto__']) {
  await recusaAceite(`#34 equipe ${JSON.stringify(equipe)} → 400 equipe-invalida`, gestor, os(19), base({ equipe }), 400, 'equipe-invalida');
}
for (const terceiros of [['nao-existe'], ['vendor-aceite-inativo'], ['vendor-aceite-ativo', 'nao-existe']]) {
  await recusaAceite(`#35 terceiros ${JSON.stringify(terceiros)} → 400 terceiro-invalido`, gestor, os(19), base({ equipe: 'Terceiro', terceiros }), 400, 'terceiro-invalido');
}
await recusaAceite('#36 terceiro com equipe interna → 400 terceiro-invalido', gestor, os(19), base({ terceiros: ['vendor-aceite-ativo'] }), 400, 'terceiro-invalido');
for (const [desc, terceiros] of [['texto', 'vendor-aceite-ativo'], ['objeto na lista', [{ id: 'vendor-aceite-ativo' }]], ['a/b', ['a/b']], ['..', ['..']],
  ['__x__', ['__x__']], ['11 ids', Array.from({ length: 11 }, (_, i) => `v${i}`)], ['repetidos', ['vendor-aceite-ativo', 'vendor-aceite-ativo']]]) {
  await recusaAceite(`#37 terceiros ${desc} → 400 terceiro-invalido`, gestor, os(19), base({ equipe: 'Terceiro', terceiros }), 400, 'terceiro-invalido');
}
await semear(os(20), { vendorIds: ['vendor-aceite-inativo'] });
r = await aceitar(gestor, os(20), base({ equipe: 'Terceiro', terceiros: ['vendor-aceite-ativo', 'vendor-aceite-2'], assignedEmail: `x@y${CR}${LF}Bcc: z@evil.example`, vendorIds: ['forjado'] }));
d = await ler(os(20));
check('#38 e-mail forjado ignorado: assignedEmail só dos cadastros; vendorIds = escolhidos + inativo já ligado',
  r.status === 200 && d.assignedEmail === 'gesso@fornecedor.example, pintura@fornecedor.example'
  && JSON.stringify([...d.vendorIds].sort()) === JSON.stringify(['vendor-aceite-2', 'vendor-aceite-ativo', 'vendor-aceite-inativo']) && d.assignedTeam === 'Terceiro',
  `HTTP ${r.status} ${d.assignedEmail} ${JSON.stringify(d.vendorIds)}`);
const linha38 = (await historico(os(20))).find(x => x.acao?.tipo === 'aceitar');
check('#38 …a linha pública diz para quem foi, pelos nomes do cadastro', /encaminhada para Gesso Aceite, Pintura Aceite\.$/.test(linha38?.text || ''), linha38?.text);
await semear(os(21), { assignedEmail: 'velho@fornecedor.example' });
r = await aceitar(gestor, os(21), base({ equipe: 'Terceiro', terceiros: ['vendor-aceite-ativo'] }));
d = await ler(os(21));
check('#38 (OS antiga, ligada pelo e-mail) o inativo ligado continua ligado', r.status === 200
  && JSON.stringify([...d.vendorIds].sort()) === JSON.stringify(['vendor-aceite-ativo', 'vendor-aceite-inativo']) && d.assignedEmail === 'gesso@fornecedor.example', JSON.stringify(d.vendorIds));
await semear(os(22), { vendorIds: ['vendor-aceite-ativo'], assignedEmail: 'gesso@fornecedor.example' });
r = await aceitar(gestor, os(22), base());
d = await ler(os(22));
check('(decisão) equipe interna: vendorIds [] e assignedEmail vazio (como a Caixa)', r.status === 200 && Array.isArray(d.vendorIds) && d.vendorIds.length === 0 && d.assignedEmail === '', `${JSON.stringify(d.vendorIds)} "${d.assignedEmail}"`);

// ═══ 39–44. Classificação, data, motivo, avisar ══════════════════════════════════
await semear(os(23));
for (const [desc, classificacao] of [['inexistente', { macroServiceId: 'nao-existe', serviceCatalogId: 'nao-existe' }],
  ['serviço inativo', { macroServiceId: 'coberta-fachada', serviceCatalogId: 'servico-inativo-aceite' }],
  ['serviço de outro macro', { macroServiceId: 'coberta-fachada', serviceCatalogId: 'forro-pvc' }]]) {
  await recusaAceite(`#39 classificação ${desc} → 400 classificacao-fora-do-catalogo`, gestor, os(23), base({ classificacao }), 400, 'classificacao-fora-do-catalogo');
}
for (const classificacao of [{ macroServiceId: '../x' }, [], 'x', { macroServiceId: 'coberta-fachada', serviceCatalogId: 'a/b' }]) {
  await recusaAceite(`#40 classificação ${JSON.stringify(classificacao)} → 400 classificacao-invalida`, gestor, os(23), base({ classificacao }), 400, 'classificacao-invalida');
}
for (const data of ['2099-01-01', iso(-30), '2026-13-01', 'ontem']) {
  await recusaAceite(`#41 data ${data} → 400 data-da-etapa-invalida`, gestor, os(23), base({ data }), 400, 'data-da-etapa-invalida');
}
for (const data of [['2026-12-01'], 20261201]) {
  await recusaAceite(`#42 data ${JSON.stringify(data)} → 400 data-invalida`, gestor, os(23), base({ data }), 400, 'data-invalida');
}
await semear(os(24), { time: null, createdAt: null });
await recusaAceite('#42 OS sem time/createdAt + data → 400 data-sem-abertura', gestor, os(24), base({ data: iso(-1) }), 400, 'data-sem-abertura');
for (const [desc, motivo] of [['bidi', `ok${BIDI}gnp.exe`], ['501 caracteres', 'x'.repeat(501)], ['NUL', `a${NUL}`]]) {
  await recusaAceite(`#43 motivo ${desc} → 400 motivo-invalido`, gestor, os(23), base({ motivo }), 400, 'motivo-invalido');
}
for (const avisar of ['true', 1, 'false', null]) {
  await recusaAceite(`#44 avisar ${JSON.stringify(avisar)} → 400 avisar-invalido`, gestor, os(23), base({ avisar }), 400, 'avisar-invalido');
}
r = await aceitar(gestor, os(23), base({ classificacao: { macroServiceId: 'coberta-fachada', serviceCatalogId: 'pintura-fachada' }, macroServiceName: 'Forjado', serviceCatalogName: 'Forjado' }));
d = await ler(os(23));
check('#40 nome da classificação sempre do catálogo', r.status === 200 && d.macroServiceName === 'Coberta e fachada' && d.serviceCatalogName === 'Pintura de fachada', `${d.macroServiceName}`);

// ═══ 45–49. Efeito ═══════════════════════════════════════════════════════════════
await semear(os(25), { location: 'Detalhe original' });
r = await aceitar(gestor, os(25), base({ ambientes: ['banheiro', 'corredor'], status: 'Encerrada', sector: 'Forjado', ambienteDoPalpite: true,
  history: [{ id: 'x', type: 'system', text: 'OS encerrada.', visibility: 'public' }], marcos: { Encerrada: new Date().toISOString() }, vendorIds: ['x'],
  trackingToken: 'forjado', location: 'forjada', closedAt: 'x' }));
d = await ler(os(25));
check('#45 campos extras ignorados: status canônico, sector/location/trackingToken intactos, ambienteDoPalpite calculado (false)',
  r.status === 200 && d.status === 'Aguardando Parecer Técnico' && d.sector === 'E-mail' && d.location === 'Detalhe original'
  && d.trackingToken === `trk_aceite_${os(25).slice(-2)}` && d.ambienteDoPalpite === false && !d.marcos?.Encerrada && !d.closedAt
  && JSON.stringify(d.vendorIds) === '[]' && !(await historico(os(25))).some(x => x.id === 'x'),
  `HTTP ${r.status} status=${d.status} sector=${d.sector} palpite=${d.ambienteDoPalpite}`);

await semear(os(26));
k = chaveA();
r = await aceitar(gestor, os(26), base({ motivo: 'motivo interno do aceite', detalhe: 'Bloco B, perto da cantina' }), k);
d = await ler(os(26));
h = await historico(os(26));
const publica46 = h.find(x => x.id === k), motivo46 = h.find(x => x.id === `${k}-motivo`), resp46 = h.find(x => x.id === `${k}-responsavel`);
check('#46 sucesso completo: grava status, urgência, equipe, local, detalhe, responsável; sector intacto; marco da etapa',
  r.status === 200 && d.status === 'Aguardando Parecer Técnico' && d.priority === 'Alta' && d.assignedTeam === 'Construtora'
  && JSON.stringify(d.ambientes) === '["banheiro"]' && d.andar === '2' && d.ambienteDoPalpite === true && d.location === 'Bloco B, perto da cantina'
  && d.sector === 'E-mail' && d.responsible?.email === emailDoGestor && Boolean(d.marcos?.['Aguardando Parecer Técnico']) && Boolean(d.marcos?.['Nova OS'])
  && d.stageEnteredAt?.toMillis() > Date.now() - 60_000,
  `HTTP ${r.status} ${r.json?.codigo || ''}`);
check('#46 três entradas: pública "Sistema" (sem detalhe nem motivo), motivo interna, responsável interna',
  h.length === 3 && publica46?.sender === 'Sistema' && publica46?.visibility === 'public' && publica46?.type === 'system'
  && publica46?.text === 'Triagem concluída. OS aceita com prioridade Alta, local Banheiro/vestiário, 2º andar e encaminhada para Construtora.'
  && publica46?.acao?.tipo === 'aceitar' && publica46?.acao?.chave === k && typeof publica46?.acao?.impressao === 'string'
  && motivo46?.visibility === 'internal' && motivo46?.motivo === 'motivo interno do aceite' && resp46?.visibility === 'internal'
  && resp46?.text?.includes(emailDoGestor), JSON.stringify(h.map(x => [x.id.slice(-12), x.visibility, x.text])));
check('#46 as três também no histórico embutido', ['', '-motivo', '-responsavel'].every(s => (d.history || []).some(x => x.id === `${k}${s}`)));
check('#46 a resposta traz a OS como ficou (serializador da lista)', r.json?.ticket?.status === 'Aguardando Parecer Técnico' && JSON.stringify(r.json?.ticket?.ambientes) === '["banheiro"]'
  && r.json?.ticket?.ambienteDoPalpite === true && !('avisoDeEtapa' in r.json));
const aud46 = (await auditoria(os(26))).find(a => a.action === 'tickets.status.change');
check('#46 (A13) auditoria tickets.status.change com acao.tipo aceitar', aud46?.after?.acao?.tipo === 'aceitar' && aud46?.after?.acao?.chave === k && aud46?.after?.acao?.papel === 'Gestor');

for (const [desc, assunto, ambientes, esperado] of [['["banheiro"] do assunto do banheiro', ASSUNTO, ['banheiro'], true],
  ['["banheiro","corredor"]', ASSUNTO, ['banheiro', 'corredor'], false], ['"sala 3" com ["sala"] (sala é fraco)', 'Troca de lâmpada na sala 3', ['sala'], false]]) {
  await semear(os(27), { subject: assunto });
  r = await aceitar(gestor, os(27), base({ ambientes, ambienteDoPalpite: !esperado }));
  check(`#47 ambienteDoPalpite ${desc} → ${esperado}`, r.status === 200 && (await ler(os(27))).ambienteDoPalpite === esperado, `HTTP ${r.status}`);
}
await semear(os(28), { responsible: { email: 'dono@test.local', name: 'Dono', setAt: dias(-3) } });
k = chaveA();
r = await aceitar(gestor, os(28), base(), k);
check('#48 responsável já existe: não sobrescreve, sem entrada de responsável', r.status === 200 && (await ler(os(28))).responsible?.email === 'dono@test.local'
  && !(await historico(os(28))).some(x => x.id === `${k}-responsavel`));
await semear(os(29));
r = await aceitar(gestorDeSenha, os(29), base());
check('#49 e-mail do token ≠ cadastro: responsible.email = cadastro', r.status === 200 && (await ler(os(29))).responsible?.email === 'cadastro.do.gestor@test.local', (await ler(os(29))).responsible?.email);

// ═══ 50–54. Aviso, vazamento, projeção ═══════════════════════════════════════════
for (const avisar of [undefined, false]) {
  await semear(os(30));
  r = await aceitar(gestor, os(30), base({ avisar }));
  check(`#50 avisar ${JSON.stringify(avisar)} → nenhum item na fila`, r.status === 200 && (await outbox(os(30))).length === 0 && !('avisoDeEtapa' in r.json), `HTTP ${r.status}`);
}
await semear(os(31));
k = chaveA();
r = await aceitar(gestor, os(31), base({ avisar: true, motivo: 'segredo do motivo 51', detalhe: 'detalhe secreto 51' }), k);
let itens = await outbox(os(31));
check('#51 avisar:true → 1 item STATUS_REQUESTER, id OS__chave, sem motivo e sem detalhe',
  r.status === 200 && itens.length === 1 && itens[0].type === 'ticket.status.requester' && itens[0].id === k && itens[0].etapa === 'Aguardando Parecer Técnico'
  && itens[0].previousStatus === 'Nova OS' && !JSON.stringify(itens[0]).includes('secreto') && !JSON.stringify(itens[0]).includes('segredo')
  && r.json?.avisoDeEtapa?.outboxKey === k && typeof r.json?.avisoDeEtapa?.agora === 'boolean',
  `HTTP ${r.status} itens=${itens.length} ${JSON.stringify(r.json?.avisoDeEtapa)} type=${itens[0]?.type}`);
r = await aceitar(gestor, os(31), base({ avisar: true, motivo: 'segredo do motivo 51', detalhe: 'detalhe secreto 51' }), k);
check('#51 …a repetição não cria outro item', r.status === 200 && r.json?.repetida === true && (await outbox(os(31))).length === 1);
await semear(os(32), { requesterEmail: '' });
r = await aceitar(gestor, os(32), base({ avisar: true }));
check('#52 avisar:true sem e-mail do solicitante → 200, nenhum item, resposta { semDestinatario: true }',
  r.status === 200 && (await outbox(os(32))).length === 0 && r.json?.avisoDeEtapa?.semDestinatario === true && (await ler(os(32))).status === 'Aguardando Parecer Técnico',
  `HTTP ${r.status} ${JSON.stringify(r.json?.avisoDeEtapa)}`);
await semear(os(33), { siteId: 'pql3' });
r = await aceitar(gestor, os(33), base({ detalhe: 'R$ 12.480 por Fulano', motivo: 'segredo do motivo 53' }));
const pagina = await chamar(tickets, { method: 'GET', query: { tracking: `trk_aceite_${os(33).slice(-2)}` } });
const linhasPublicas = pagina.json?.ticket?.history || [];
const nomeDoGestor = (await db.collection('users').doc('user-gestor-e2e').get()).data().name;
check('#53 página pública: a linha do aceite sai sem detalhe, motivo e nome; remetente "Sistema"',
  pagina.status === 200 && linhasPublicas.some(x => /^Triagem concluída\./.test(x.text) && x.sender === 'Sistema')
  && !JSON.stringify(linhasPublicas).includes('12.480') && !JSON.stringify(linhasPublicas).includes('Fulano')
  && !JSON.stringify(linhasPublicas).includes('segredo do motivo') && !JSON.stringify(linhasPublicas).includes(nomeDoGestor),
  `HTTP ${pagina.status} ${JSON.stringify(linhasPublicas.map(x => [x.sender, x.text]))}`);
check('#54 o JSON do acompanhamento não tem ambientes, andar, ambienteDoPalpite',
  pagina.status === 200 && ['ambientes', 'andar', 'ambienteDoPalpite'].every(c => !(c in (pagina.json?.ticket || {}))) && !JSON.stringify(pagina.json).includes('ambienteDoPalpite'));
const listaDoUsuario = await chamar(tickets, { method: 'GET', token: usuario });
const naLista = (listaDoUsuario.json?.tickets || []).find(t => t.id === os(33));
check('#54 a lista do Usuario não tem ambientes, andar, ambienteDoPalpite (a OS está nela)',
  listaDoUsuario.status === 200 && Boolean(naLista) && ['ambientes', 'andar', 'ambienteDoPalpite'].every(c => !(c in naLista)), `HTTP ${listaDoUsuario.status} achou=${Boolean(naLista)}`);
const listaDoGestor = await chamar(tickets, { method: 'GET', token: gestor });
const naListaDoGestor = (listaDoGestor.json?.tickets || []).find(t => t.id === os(33));
check('(contrato) a lista da equipe tem ambientes, andar e ambienteDoPalpite', JSON.stringify(naListaDoGestor?.ambientes) === '["banheiro"]' && naListaDoGestor?.andar === '2' && naListaDoGestor?.ambienteDoPalpite === true);

// ═══ 55–59. Guarda G pela trocar-etapa ═══════════════════════════════════════════
const classificacao = { macroServiceId: 'coberta-fachada', serviceCatalogId: 'pintura-fachada' };
for (const etapa of ['Em análise', 'Em orçamento', 'Em execução', 'Concluída']) {
  for (const [papel, tk] of [['Gestor', gestor], ['Admin', admin]]) {
    await semear(os(34));
    await deveRecusar(`#55 trocar-etapa Nova OS → ${etapa} (${papel}, com motivo e classificação) → 409 use-aceitar`,
      { token: tk, id: os(34), corpo: { id: os(34), acao: 'trocar-etapa', chave: chaveE(), dados: { etapa, motivo: 'pular a triagem', classificacao } }, http: 409, codigo: 'use-aceitar' });
  }
}
await semear(os(35), { status: 'nova os' });
await deveRecusar('#56 status variante "nova os" → Em análise → 409 use-aceitar', { token: gestor, id: os(35), corpo: { id: os(35), acao: 'trocar-etapa', chave: chaveE(), dados: { etapa: 'Em análise' } }, http: 409, codigo: 'use-aceitar' });
await semear(os(36), FORA);
await deveRecusar('#57 G fora do escopo → 404 nao-encontrada', { token: gestor, id: os(36), corpo: { id: os(36), acao: 'trocar-etapa', chave: chaveE(), dados: { etapa: 'Em análise' } }, http: 404, codigo: 'nao-encontrada', auditado: 'fora-do-escopo' });
await semear(os(37));
await deveRecusar('#58 cancelar de Nova OS sem motivo → 400 motivo-ausente', { token: gestor, id: os(37), corpo: { id: os(37), acao: 'trocar-etapa', chave: chaveE(), dados: { etapa: 'Cancelada' } }, http: 400, codigo: 'motivo-ausente' });
r = await trocar(gestor, os(37), { etapa: 'Cancelada', motivo: 'duplicada', de: 'Nova OS' });
d = await ler(os(37));
check('#58 cancelar de Nova OS com motivo → 200, sem ambiente nem andar', r.status === 200 && d.status === 'Cancelada' && d.ambientes === undefined && d.andar === undefined, `HTTP ${r.status}`);
await semear(os(38));
await deveRecusar('#59 Nova OS → Nova OS → 409 mesma-etapa', { token: gestor, id: os(38), corpo: { id: os(38), acao: 'trocar-etapa', chave: chaveE(), dados: { etapa: 'Nova OS', motivo: 'x' } }, http: 409, codigo: 'mesma-etapa' });

// ═══ 60–63. Guarda G pelo PATCH ══════════════════════════════════════════════════
await semear(os(39));
antes = await foto(os(39));
r = await patch(gestor, { id: os(39), updates: { status: 'Aguardando Parecer Técnico', priority: 'Alta' } });
check('#60 PATCH Nova OS → Aguardando Parecer Técnico → 409 use-a-acao; nem a prioridade gravada', r.status === 409 && r.json?.codigo === 'use-a-acao' && await intacta(os(39), antes), `HTTP ${r.status} ${r.json?.codigo}`);
for (const status of ['Aguardando Aprovação da Solução', 'Cancelada', 'Encerrada']) {
  for (const [papel, tk] of [['Gestor', gestor], ['Admin', admin]]) {
    r = await patch(tk, { id: os(39), updates: { status, priority: 'Alta' } });
    check(`#61 PATCH (${papel}) Nova OS → ${status} → 409 use-a-acao`, r.status === 409 && r.json?.codigo === 'use-a-acao' && await intacta(os(39), antes), `HTTP ${r.status}`);
  }
}
r = await patch(gestor, { id: os(39), updates: { status: 'Nova OS', priority: 'Alta' } });
check('#62 nota da Caixa (status igual + priority) → 200', r.status === 200 && (await ler(os(39))).priority === 'Alta' && (await ler(os(39))).status === 'Nova OS', `HTTP ${r.status}`);
await semear(os(40), { status: 'Aguardando Parecer Técnico' });
r = await patch(admin, { id: os(40), updates: { ambientes: ['sala'], andar: '3', ambienteDoPalpite: true, priority: 'Trivial' } });
d = await ler(os(40));
check('#63 campos novos pelo PATCH não são gravados (o resto grava)', r.status === 200 && d.ambientes === undefined && d.andar === undefined && d.ambienteDoPalpite === undefined && d.priority === 'Trivial', `HTTP ${r.status}`);

// ═══ 64. Revisão semanal: encerrar uma Nova OS — EXCEÇÃO ACEITA (Chefe, A9c) ═══════
// É um encerramento (como cancelar), não um aceite: a guarda G não vale para ela.
const TOKEN_REVISAO = `token-revisao-aceite-${Date.now()}`;
await semear(os(41), { updatedAt: dias(-45), stageEnteredAt: dias(-45) });
await db.collection('revisaoTokens').doc(TOKEN_REVISAO).set({ email: 'gestora@test.local', nome: 'Gestora', ticketIds: [os(41)], createdAt: Timestamp.fromDate(new Date()) });
r = await chamar(tickets, { method: 'POST', query: { route: 'revisao-pagina' }, body: { token: TOKEN_REVISAO, ticketId: os(41), resposta: 'encerrar' } });
check('#64 (exceção aceita) revisão semanal encerra uma Nova OS → 200, Encerrada', r.status === 200 && (await ler(os(41))).status === 'Encerrada', `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 100)}`);
await db.collection('revisaoTokens').doc(TOKEN_REVISAO).delete();

// ═══ 65. Voltar para Nova OS e aceitar de novo ═════════════════════════════════════
await semear(os(42), { status: 'Aguardando Parecer Técnico' });
r = await trocar(gestor, os(42), { etapa: 'Nova OS', motivo: 'triar de novo' });
const r65 = await aceitar(gestor, os(42), base({ urgencia: 'Urgente' }));
check('#65 Em análise → Nova OS (com motivo) e aceitar de novo → 200 e 200', r.status === 200 && r65.status === 200 && (await ler(os(42))).priority === 'Urgente', `${r.status}/${r65.status}`);

// ═══ Migrados de outros arquivos (A15): data e aviso do aceite ═══════════════════
// data-da-etapa: a triagem registrada atrasada (era PATCH com statusDate).
await semear(os(43), { createdAt: new Date(), time: dias(-10), stageEnteredAt: dias(-10) });
r = await aceitar(gestor, os(43), base({ data: iso(-7) }));
d = await ler(os(43));
const diaFortaleza = t => t?.toDate?.().toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' });
check('(A15) aceite com data informada: stageEnteredAt e o marco são o dia informado', r.status === 200
  && diaFortaleza(d.stageEnteredAt) === iso(-7) && diaFortaleza(d.marcos?.['Aguardando Parecer Técnico']) === iso(-7), `${diaFortaleza(d.stageEnteredAt)}`);

// ═══ L. corrigir-local (A10) ═════════════════════════════════════════════════════
await semear(os(44));
k = chaveA();
await aceitar(gestor, os(44), base({ detalhe: 'Bloco A' }), k);
await deveRecusar('L papel: Usuario → 403 papel', { token: usuario, id: os(44), corpo: { id: os(44), acao: 'corrigir-local', chave: chaveL(), dados: { ambientes: ['sala'], andar: '1' } }, http: 403, codigo: 'papel' });
await semear(os(45), { ...FORA, status: 'Aguardando Parecer Técnico' });
await deveRecusar('L escopo: Gestor fora do território → 404', { token: gestor, id: os(45), corpo: { id: os(45), acao: 'corrigir-local', chave: chaveL(), dados: { ambientes: ['sala'], andar: '1' } }, http: 404, codigo: 'nao-encontrada', auditado: 'fora-do-escopo' });
for (const status of ['Nova OS', 'Encerrada', 'Cancelada', 'Status Desconhecido']) {
  await semear(os(46), { status });
  await deveRecusar(`L OS em ${status} → 409 etapa-mudou`, { token: gestor, id: os(46), corpo: { id: os(46), acao: 'corrigir-local', chave: chaveL(), dados: { ambientes: ['sala'], andar: '1' } }, http: 409, codigo: 'etapa-mudou' });
}
for (const [desc, dados, codigo] of [['ambiente repetido', { ambientes: ['sala', 'sala'], andar: '1' }, 'ambiente-invalido'],
  ['nao-se-aplica com sala', { ambientes: ['sala'], andar: 'nao-se-aplica' }, 'andar-invalido'],
  ['só sem andar com andar', { ambientes: ['telhado'], andar: '1' }, 'andar-invalido'],
  ['Outro sem detalhe', { ambientes: ['outro'], andar: '1' }, 'detalhe-obrigatorio'],
  ['detalhe com quebra', { ambientes: ['sala'], andar: '1', detalhe: `a${LF}b` }, 'detalhe-invalido']]) {
  await deveRecusar(`L ${desc} → 400 ${codigo}`, { token: gestor, id: os(44), corpo: { id: os(44), acao: 'corrigir-local', chave: chaveL(), dados }, http: 400, codigo });
}
await deveRecusar('L chave de outra ação (aceite-<uuid>) → 400 chave-invalida', { token: gestor, id: os(44), corpo: { id: os(44), acao: 'corrigir-local', chave: chaveA(), dados: { ambientes: ['sala'], andar: '1' } }, http: 400, codigo: 'chave-invalida', chaveValida: false });
const antesDaCorrecao = await ler(os(44));
const kL = chaveL();
r = await corrigir(gestor, os(44), { ambientes: ['corredor', 'sala'], andar: 'terreo' }, kL);
d = await ler(os(44));
const entradaL = (await historico(os(44))).find(x => x.id === kL);
check('L sucesso: ambientes (ordem canônica) e andar gravados, palpite recalculado, etapa e detalhe intactos',
  r.status === 200 && JSON.stringify(d.ambientes) === '["sala","corredor"]' && d.andar === 'terreo' && d.ambienteDoPalpite === false
  && d.status === antesDaCorrecao.status && d.location === 'Bloco A' && d.stageEnteredAt?.toMillis() === antesDaCorrecao.stageEnteredAt?.toMillis(), `HTTP ${r.status} ${r.json?.codigo || ''}`);
check('L entrada INTERNA com o antes e o depois', entradaL?.visibility === 'internal' && entradaL?.acao?.tipo === 'corrigir-local'
  && entradaL?.text === 'Local corrigido: Banheiro/vestiário, 2º andar (detalhe: Bloco A) → Sala e Corredor/hall, Térreo (detalhe: Bloco A).', entradaL?.text);
const audL = (await auditoria(os(44))).find(a => a.action === 'tickets.update' && a.after?.acao?.tipo === 'corrigir-local');
check('L (A13) auditoria tickets.update com acao.tipo corrigir-local, antes e depois', audL?.after?.acao?.chave === kL
  && JSON.stringify(audL?.before?.ambientes) === '["banheiro"]' && JSON.stringify(audL?.after?.ambientes) === '["sala","corredor"]');
r = await corrigir(gestor, os(44), { ambientes: ['sala', 'corredor'], andar: 'terreo' }, kL);
check('L repetição (ordem diferente) → 200 repetida, uma entrada', r.status === 200 && r.json?.repetida === true && (await historico(os(44))).filter(x => x.id === kL).length === 1);
r = await corrigir(gestor, os(44), { ambientes: ['sala'], andar: 'terreo' }, kL);
check('L mesma chave, outro pedido → 409 chave-em-uso', r.status === 409 && r.json?.codigo === 'chave-em-uso');
r = await corrigir(gestor, os(44), { ambientes: ['banheiro'], andar: '3', detalhe: 'Bloco C' });
d = await ler(os(44));
check('L de volta ao palpite → ambienteDoPalpite true; detalhe novo gravado', r.status === 200 && d.ambienteDoPalpite === true && d.location === 'Bloco C' && d.andar === '3');

// ═══ L-PATCH. O detalhe pelo PATCH (A10): mesmo leitor, só quando muda ═══════════
await semear(os(47), { status: 'Aguardando Parecer Técnico', location: `Legado ${'x'.repeat(230)}` });
for (const [desc, location] of [['quebra de linha', `a${LF}b`], ['bidi', `a${BIDI}b`], ['201 caracteres', 'y'.repeat(201)]]) {
  antes = await foto(os(47));
  r = await patch(gestor, { id: os(47), updates: { location, priority: 'Urgente' } });
  check(`L-PATCH location com ${desc} → 400 detalhe-invalido, nada gravado`, r.status === 400 && r.json?.codigo === 'detalhe-invalido' && await intacta(os(47), antes), `HTTP ${r.status} ${r.json?.codigo}`);
}
r = await patch(gestor, { id: os(47), updates: { location: `Legado ${'x'.repeat(230)}`, priority: 'Urgente' } });
check('L-PATCH location antiga (fora do teto) reenviada SEM mudar → 200', r.status === 200 && (await ler(os(47))).priority === 'Urgente', `HTTP ${r.status}`);
r = await patch(gestor, { id: os(47), updates: { location: `  Sala 12${NBSP}bloco B${ZWSP} ` } });
check('L-PATCH location legítima → 200, limpa (NBSP vira espaço, invisível sai)', r.status === 200 && (await ler(os(47))).location === 'Sala 12 bloco B', `"${(await ler(os(47))).location}"`);
r = await patch(gestor, { id: os(47), updates: { location: '' } });
check('L-PATCH location vazia → 200, apaga o detalhe', r.status === 200 && (await ler(os(47))).location === '', `HTTP ${r.status}`);

// ═══ Códigos ═══════════════════════════════════════════════════════════════════════
const daAutenticacao = x => x.status === 401 || (x.status === 403 && !('codigo' in (x.json || {})));
const semCodigo = recusasDaAcao.filter(x => !daAutenticacao(x) && !(typeof x.json?.codigo === 'string' && CODIGOS[x.json.codigo] === x.status));
check(`toda recusa da ação (${recusasDaAcao.length}) tem código da tabela, com o HTTP da tabela`, recusasDaAcao.length > 100 && semCodigo.length === 0,
  JSON.stringify(semCodigo.slice(0, 3).map(x => [x.status, x.json?.codigo, x.json?.error])));
const vistos = new Set(recusasDaAcao.map(x => x.json?.codigo));
const novos = ['use-aceitar', 'equipe-ausente', 'equipe-invalida', 'urgencia-invalida', 'ambiente-invalido', 'andar-invalido',
  'detalhe-obrigatorio', 'detalhe-invalido', 'terceiro-invalido', 'avisar-invalido'];
check('cada código novo da F3.5 apareceu em alguma recusa', novos.every(c => vistos.has(c)), novos.filter(c => !vistos.has(c)).join(','));
check('nenhuma recusa veio da criação de OS (a rota existe e é ela que recusa)', respostasDaCriacao.length === 0, `${respostasDaCriacao.length}`);

for (const id of OS) await limparOs(id);
for (const docId of contas) await db.collection('users').doc(docId).delete().catch(() => {});
await db.collection('teams').doc('equipe-inativa-aceite').delete();
for (const v of ['vendor-aceite-ativo', 'vendor-aceite-2', 'vendor-aceite-inativo']) await db.collection('vendors').doc(v).delete();
await db.collection('serviceCatalog').doc('servico-inativo-aceite').delete();
const falhas = results.filter(x => !x.pass).length;
console.log(`${LF}${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas ? 1 : 0);
