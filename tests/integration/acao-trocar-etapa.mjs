/**
 * CASOS DE ATAQUE — POST /api/tickets?route=acao, acao 'trocar-etapa' (F2.0).
 * Escrito ANTES da implementação pelo `seguranca` (02/12/2026, HEAD e886d3f); a seção 12
 * foi acrescentada pelo `back` na implementação. Requisitos R1–R12 no parecer F2.0.
 * Handler chamado direto, como em aviso-de-etapa-no-servidor.mjs.
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`.
 * ⚠️ Confira a contagem final: suíte que não roda nada também sai 0.
 * Casos "(decisão)" fixam uma escolha do desenho; se ela mudar, mude o esperado, não
 * apague o caso.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';

const ch = n => String.fromCharCode(n);
const NUL = ch(0), CR = ch(13), LF = ch(10), TAB = ch(9);
const INVISIVEIS = ch(0x200b) + ch(0xa0) + TAB + LF + ch(0xfeff);
const BIDI = ch(0x202e);

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
const { ticketHistoryEntryRef } = await import('../../api/_lib/tickets.js');

// ⚠️ Sem a rota, todo POST cai na criação de OS, que responde 400 "ticket é obrigatório." —
// o mesmo 400 que os casos de recusa esperam. Rodado contra o código de antes da F2.0, 63
// das 100 verificações passavam assim. A última verificação conta essas respostas.
const respostasDaCriacao = [];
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
        resolve({ status: res.statusCode, json });
      },
    };
    handler(req, res).catch(reject);
  });
}
const acao = (token, body, route = 'acao') => chamar(tickets, { method: 'POST', query: { route }, token, body });
const patch = (token, body) => chamar(tickets, { method: 'PATCH', token, body });
const chave = () => `etapa-${randomUUID()}`; // formato fechado: acoesDaOs.js (R7)
const trocar = (token, id, dados, k = chave()) => acao(token, { id, acao: 'trocar-etapa', chave: k, dados });

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
async function login(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}
// Papel fora da matriz: tem que cair no "não vê nada".
async function contaComPapel(role) {
  const email = `papel.${role.toLowerCase()}.${Date.now()}@test.local`;
  const r = await fetch(`${AUTH}:signUp?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  await db.collection('users').doc(`user-${role}-teste`).set({ name: role, email, authUid: j.localId, role, status: 'Ativo', active: true, regionIds: ['universidade'], siteIds: ['pql3'] });
  return j.idToken;
}

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const OS = Array.from({ length: 16 }, (_, i) => `OS-9937${String(i).padStart(2, '0')}`);
const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const historico = async id => (await db.collection('tickets').doc(id).collection('historyEntries').get()).docs.map(d => d.data());
const outbox = async id => (await db.collection('emailOutbox').where('ticketId', '==', id).get()).docs.map(d => d.data());
const auditoria = async id => (await db.collection('auditLogs').where('entityId', '==', id).get()).docs.map(d => d.data());

async function limpar() {
  for (const id of OS) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
    for (const [col, campo] of [['emailOutbox', 'ticketId'], ['auditLogs', 'entityId']]) {
      for (const d of (await db.collection(col).where(campo, '==', id).get()).docs) await d.ref.delete();
    }
  }
}
async function semear(id, extra = {}) {
  const ref = db.collection('tickets').doc(id);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  for (const d of (await db.collection('emailOutbox').where('ticketId', '==', id).get()).docs) await d.ref.delete();
  await ref.set({
    subject: 'Teste da ação trocar-etapa', status: 'Em andamento', sede: 'PQL3',
    regionId: 'universidade', siteId: 'pql3', region: 'universidade',
    requester: 'Solicitante Teste', requesterEmail: 'sol@cliente.example',
    trackingToken: `trk_acao_${id.slice(-2)}`, time: dias(-20), stageEnteredAt: dias(-2),
    macroServiceId: 'coberta-fachada', serviceCatalogId: 'pintura-fachada',
    history: [], historySubcollectionReady: true,
    ...extra,
  });
}
// Fotografia do que uma recusa NÃO pode ter tocado.
async function foto(id) { const d = await ler(id); return { ...d, nHist: (await historico(id)).length, nOut: (await outbox(id)).length }; }
async function intacta(id, antes) {
  const d = await ler(id);
  return d.status === antes.status && d.stageEnteredAt?.toMillis?.() === antes.stageEnteredAt?.toMillis?.()
    && (await historico(id)).length === antes.nHist && (await outbox(id)).length === antes.nOut;
}

// Catálogo mínimo (o seed não traz).
await db.collection('macroServices').doc('coberta-fachada').set({ name: 'Coberta e fachada', active: true });
await db.collection('macroServices').doc('acabamento-divisorias').set({ name: 'Acabamento', active: true });
await db.collection('serviceCatalog').doc('pintura-fachada').set({ name: 'Pintura de fachada', macroServiceId: 'coberta-fachada', active: true });
await db.collection('serviceCatalog').doc('forro-pvc').set({ name: 'Forro PVC', macroServiceId: 'acabamento-divisorias', active: true });

await limpar();
for (const id of OS) await semear(id);
const [A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P] = OS;

const admin = await login('admin@test.local');
const gestor = await login('gestor.e2e@test.local');
const diretor = await login('diretor.e2e@test.local');
const usuario = await login('usuario.pe@test.local');
const coordenador = await contaComPapel('Coordenador');
let antes, r;

// ── 0. Roteamento: rota com erro de digitação NÃO cai na criação pública de OS
const nTickets = (await db.collection('tickets').count().get()).data().count;
await acao(gestor, { id: A, acao: 'trocar-etapa', chave: chave(), dados: { etapa: 'Concluída' } }, 'acaoo');
check('route desconhecida não cria OS', (await db.collection('tickets').count().get()).data().count === nTickets);

// ── 1. Papel e autoria (R1)
antes = await foto(A);
r = await acao(null, { id: A, acao: 'trocar-etapa', chave: chave(), dados: { etapa: 'Concluída' } });
check('sem token → 401, OS intacta', r.status === 401 && await intacta(A, antes), `HTTP ${r.status}`);
for (const [papel, tk] of [['Usuario', usuario], ['Diretor', diretor], ['papel desconhecido', coordenador]]) {
  r = await trocar(tk, A, { etapa: 'Concluída' });
  check(`${papel} → 403, sem histórico de fachada`, r.status === 403 && await intacta(A, antes), `HTTP ${r.status}`);
}
r = await acao(gestor, { id: A, acao: 'trocar-etapa', chave: chave(), dados: { etapa: 'Concluída' },
  actor: 'Diretoria', ator: { role: 'Admin' }, sender: 'Diretoria', confirmedBy: 'x' });
const entrada = (await historico(A)).find(h => /Conclu|Encerr/i.test(h.text || ''));
check('sender da entrada vem do token', r.status === 200 && /Gestor/.test(entrada?.sender || '') && !/Diretoria/.test(JSON.stringify(entrada)), entrada?.sender);
check('resposta usa o serializador (sem avaliacaoToken)', Boolean(r.json?.ticket) && !('avaliacaoToken' in r.json.ticket));

// ── 2. Ação desconhecida / apelidos (R2)
for (const a of ['trocar-status', 'TROCAR-ETAPA', ' trocar-etapa', '__proto__', 'constructor', 'toString', ['trocar-etapa'], null]) {
  antes = await foto(B);
  r = await acao(gestor, { id: B, acao: a, chave: chave(), dados: { etapa: 'Concluída' } });
  check(`acao ${JSON.stringify(a)} → 400`, r.status === 400 && await intacta(B, antes), `HTTP ${r.status}`);
}

// ── 3. Escopo: fora do escopo responde IGUAL a inexistente, e ANTES de validar o resto (R3)
await semear(C, { regionId: 'regiao-aldeota', siteId: 'bs', region: 'regiao-aldeota', sede: 'BS' });
antes = await foto(C);
const fora = await trocar(gestor, C, { etapa: 'Concluída' });
const inexistente = await trocar(gestor, 'OS-9999999', { etapa: 'Concluída' });
check('fora do escopo = inexistente (status e corpo)', fora.status === 404 && fora.status === inexistente.status
  && JSON.stringify(fora.json) === JSON.stringify(inexistente.json) && await intacta(C, antes), `${fora.status}/${inexistente.status}`);
const oraculo = await trocar(gestor, C, { etapa: 'Nova OS' }); // voltar sem motivo daria 400 se validasse antes do escopo
check('sem oráculo de etapa: voltar sem motivo fora do escopo também dá 404', oraculo.status === 404, `HTTP ${oraculo.status}`);
r = await trocar(admin, C, { etapa: 'Concluída' });
check('Admin alcança qualquer região (passa)', r.status === 200, `HTTP ${r.status}`);
for (const id of [['OS-1'], 123, '', `${A}/historyEntries/x`, `../${A}`]) {
  r = await trocar(admin, id, { etapa: 'Concluída' });
  check(`id malformado ${JSON.stringify(id)} → 400/404`, r.status === 400 || r.status === 404, `HTTP ${r.status}`);
}

// ── 4. Etapa: lista fechada, string exata (R4)
for (const e of ['Encerrada', 'Aguardando Parecer Técnico', 'Aguardando aprovação do contrato', 'Financeiro', '', null,
  '__proto__', 'constructor', ['Concluída'], { toString: () => 'Concluída' }, ' em analise ' /* (decisão): exato */]) {
  await semear(D, { status: 'Em andamento' });
  antes = await foto(D);
  r = await trocar(gestor, D, { etapa: e, motivo: 'teste' });
  check(`etapa ${JSON.stringify(e)} → 400`, r.status === 400 && await intacta(D, antes), `HTTP ${r.status}`);
}
await semear(D, { status: 'Aguardando pagamento' }); // grupo Em execução
antes = await foto(D);
r = await trocar(gestor, D, { etapa: 'Em execução', motivo: 'reset' });
check('mesma etapa → 409: status, relógio e aviso intactos', r.status === 409 && await intacta(D, antes), `HTTP ${r.status}`);

// ── 5. Motivo (R5)
for (const [desc, dados] of [
  ['voltar sem motivo', { etapa: 'Em orçamento' }],
  ['voltar com espaços', { etapa: 'Em orçamento', motivo: '    ' }],
  ['voltar com invisíveis', { etapa: 'Em orçamento', motivo: INVISIVEIS }],
  ['cancelar sem motivo', { etapa: 'Cancelada' }],
  ['motivo enorme', { etapa: 'Em orçamento', motivo: 'x'.repeat(5000) }],
  ['motivo com NUL', { etapa: 'Em orçamento', motivo: `ok${NUL}` }],
  ['motivo com CRLF de cabeçalho', { etapa: 'Cancelada', motivo: `ok${CR}${LF}Bcc: z@evil.example` }],
  ['motivo com bidi override', { etapa: 'Cancelada', motivo: `ok${BIDI}gnp.exe` }],
  ['motivo não-string', { etapa: 'Em orçamento', motivo: { toString: () => 'forjado' } }],
]) {
  await semear(E, { status: 'Em andamento' });
  antes = await foto(E);
  r = await trocar(gestor, E, dados);
  check(`${desc} → 400, OS intacta`, r.status === 400 && await intacta(E, antes), `HTTP ${r.status}`);
}
await semear(E, { status: 'Nova OS' });
r = await trocar(gestor, E, { etapa: 'Em orçamento' });
check('pular etapa (Nova → Orçamento) sem motivo → 400', r.status === 400, `HTTP ${r.status}`);
await semear(E, { status: 'Status Legado X' });
r = await trocar(gestor, E, { etapa: 'Nova OS' });
check('status fora do mapa: nenhum destino é "a seguinte" → motivo exigido', r.status === 400, `HTTP ${r.status}`);
await semear(E, { status: 'Encerrada', closedAt: dias(-1) });
r = await trocar(gestor, E, { etapa: 'Cancelada' });
check('Concluída → Cancelada sem motivo → 400', r.status === 400, `HTTP ${r.status}`);
await semear(E, { status: 'Em andamento' });
r = await trocar(gestor, E, { etapa: 'Concluída' });
check('avançar uma sem motivo → 200 (passa)', r.status === 200, `HTTP ${r.status}`);
await semear(E, { status: 'Em andamento' });
r = await trocar(gestor, E, { etapa: 'Em orçamento', motivo: 'voltou: "orçamento de R$ 12.480" refeito' });
const pub = await chamar(tickets, { method: 'GET', query: { tracking: `trk_acao_${E.slice(-2)}` } });
check('motivo com valor (e aspas) não aparece no acompanhamento público', r.status === 200 && pub.status === 200 && !JSON.stringify(pub.json).includes('12.480'), `ação ${r.status} página ${pub.status}`);

// ── 6. Classificação (R6)
await semear(F, { status: 'Aguardando Parecer Técnico', macroServiceId: null, serviceCatalogId: null });
antes = await foto(F);
r = await trocar(gestor, F, { etapa: 'Em orçamento' });
check('sair de Em análise sem classificação → 409', r.status === 409 && await intacta(F, antes), `HTTP ${r.status}`);
await semear(F, { status: 'Aguardando Aprovação da Solução', macroServiceId: null, serviceCatalogId: null });
r = await trocar(gestor, F, { etapa: 'Em orçamento' });
check('Aprovação da Solução também é Em análise → 409', r.status === 409, `HTTP ${r.status}`);
await semear(F, { status: 'Aguardando Parecer Técnico', macroServiceId: 'lixo', serviceCatalogId: 'lixo' }); // gravável hoje pelo PATCH
r = await trocar(gestor, F, { etapa: 'Em orçamento' });
check('classificação lixo já gravada não destrava', r.status === 409, `HTTP ${r.status}`);
for (const [desc, cl] of [
  ['serviço inexistente', { macroServiceId: 'coberta-fachada', serviceCatalogId: 'nao-existe' }],
  ['serviço de outra árvore', { macroServiceId: 'coberta-fachada', serviceCatalogId: 'forro-pvc' }],
  ['tipo errado', 'pintura-fachada'],
  ['ids não-string', { macroServiceId: ['coberta-fachada'], serviceCatalogId: { a: 1 } }],
]) {
  await semear(F, { status: 'Aguardando Parecer Técnico', macroServiceId: null, serviceCatalogId: null });
  antes = await foto(F);
  r = await trocar(gestor, F, { etapa: 'Em orçamento', classificacao: cl });
  check(`${desc} → 400, OS intacta`, r.status === 400 && await intacta(F, antes), `HTTP ${r.status}`);
}
await semear(F, { status: 'Aguardando Parecer Técnico', macroServiceId: null, serviceCatalogId: null });
r = await trocar(gestor, F, { etapa: 'Em orçamento', classificacao: { macroServiceId: 'coberta-fachada', serviceCatalogId: 'pintura-fachada', serviceCatalogName: '<img src=x onerror=alert(1)>' } });
const fd = await ler(F);
check('classificar na mesma ação → 200, nomes vêm do catálogo', r.status === 200 && fd.serviceCatalogName === 'Pintura de fachada' && fd.status === 'Aguardando Orçamento', `${r.status} ${fd.serviceCatalogName}`);
await semear(F, { status: 'Aguardando Parecer Técnico', macroServiceId: null, serviceCatalogId: null });
r = await trocar(gestor, F, { etapa: 'Cancelada', motivo: 'não vai acontecer' });
check('cancelar sem classificação → 200 (passa)', r.status === 200, `HTTP ${r.status}`);

// ── 7. destinatarios (as regras R1 do aviso)
for (const ruim of [Array.from({ length: 11 }, (_, i) => `p${i}@x.example`), [`a@x.example${CR}${LF}Bcc: z@evil.example`],
  ['a@x.example, b@evil.example'], ['"chefe@christus.com.br" <x@evil.example>'], [42], 'a@x.example']) {
  await semear(G, { status: 'Em andamento' });
  antes = await foto(G);
  r = await trocar(gestor, G, { etapa: 'Concluída', destinatarios: ruim });
  check(`destinatarios malformado → 400: ${JSON.stringify(ruim).slice(0, 30)}`, r.status === 400 && await intacta(G, antes), `HTTP ${r.status}`);
}
await semear(G, { status: 'Nova OS' });
r = await trocar(gestor, G, { etapa: 'Em análise', destinatarios: ['fora@evil.example'] });
check('lista fora do encerramento é ignorada', r.status === 200 && (await outbox(G)).every(i => i.destinatarios == null));
await semear(G, { status: 'Em andamento' });
r = await trocar(gestor, G, { etapa: 'Concluída', avisar: 'false' });
check('avisar "false" (texto) não cala', (await outbox(G)).length === 1);
await semear(G, { status: 'Em andamento' });
r = await trocar(gestor, G, { etapa: 'Concluída', destinatarios: [] });
check('lista vazia ao concluir = ninguém', r.status === 200 && (await outbox(G)).length === 0);

// ── 8. chave / idempotência (R7)
await semear(H, { status: 'Em andamento' });
const k1 = chave();
const r1 = await trocar(gestor, H, { etapa: 'Concluída' }, k1);
const r2 = await trocar(gestor, H, { etapa: 'Concluída' }, k1);
check('replay da mesma chave: 200, um efeito só', r1.status === 200 && r2.status === 200 && (await outbox(H)).length === 1
  && (await historico(H)).filter(h => h.id === k1).length === 1
  && (await auditoria(H)).filter(a => a.action === 'tickets.status.change').length === 1);
const r3 = await trocar(gestor, H, { etapa: 'Cancelada', motivo: 'x' }, k1);
check('mesma chave com dados diferentes → 409', r3.status === 409 && (await ler(H)).status === 'Encerrada', `HTTP ${r3.status}`);
await semear(H, { status: 'Em andamento' });
const kVelha = chave();
await trocar(gestor, H, { etapa: 'Concluída' }, kVelha);
await trocar(gestor, H, { etapa: 'Em execução', motivo: 'refazer' });
await trocar(gestor, H, { etapa: 'Concluída' });
await db.collection('tickets').doc(H).update({ avaliacao: { nota: 2, resolveu: false, em: new Date() } });
r = await trocar(gestor, H, { etapa: 'Concluída' }, kVelha);
check('replay atrasado é no-op (não reabre, não limpa avaliação)', (await ler(H)).status === 'Encerrada' && (await ler(H)).avaliacao?.nota === 2, `HTTP ${r.status}`);
// chave = id de entrada alheia: writeTicketHistoryEntries faz set({merge:true}) e sobrescreveria
await semear(I, { status: 'Em andamento' });
// ⚠️ No formato VÁLIDO (auditor): com `avaliacao-<uuid>` a recusa era a do formato (400) e o
// caminho `chaveEmUso` nunca rodava.
const idAlheio = chave();
await ticketHistoryEntryRef(db.collection('tickets').doc(I), idAlheio)
  .set({ id: idAlheio, ticketId: I, type: 'internal', sender: 'Avaliação pelo link', text: 'ORIGINAL', time: new Date() });
r = await trocar(gestor, I, { etapa: 'Concluída' }, idAlheio);
const alheia = (await historico(I)).find(h => h.id === idAlheio);
check('chave igual a entrada alheia (formato válido) → 409, entrada intacta', r.status === 409
  && alheia?.text === 'ORIGINAL' && alheia?.sender === 'Avaliação pelo link' && (await ler(I)).status === 'Em andamento', `HTTP ${r.status}`);
// A nota que a TELA grava pelo PATCH com id `etapa-<uuid>` também é alheia (sonda P14 do auditor).
await semear(I, { status: 'Em andamento' });
const kDaNota = chave();
const rNota = await patch(gestor, { id: I, updates: { history: [{ id: kDaNota, type: 'internal', visibility: 'internal', text: 'nota do cliente', time: new Date() }] } });
r = await trocar(gestor, I, { etapa: 'Concluída' }, kDaNota);
check('nota do PATCH com id etapa-<uuid> não é sobrescrita pela ação → 409', rNota.status === 200 && r.status === 409
  && (await historico(I)).find(h => h.id === kDaNota)?.text === 'nota do cliente' && (await ler(I)).status === 'Em andamento', `PATCH ${rNota.status} ação ${r.status}`);
for (const k of ['', 'a/b', 'x'.repeat(1500), 42, '__proto__', null, `status-${Date.now()}`]) {
  r = await trocar(gestor, I, { etapa: 'Concluída' }, k);
  check(`chave malformada ${JSON.stringify(k).slice(0, 20)} → 400`, r.status === 400, `HTTP ${r.status}`);
}
await semear(J, { status: 'Em andamento' });
await semear(K, { status: 'Em andamento' });
const kx = chave();
await trocar(gestor, J, { etapa: 'Concluída' }, kx);
r = await trocar(gestor, K, { etapa: 'Concluída' }, kx);
check('chave usada em outra OS: processa como nova, sem devolver a outra', r.status === 200 && r.json?.ticket?.id === K && (await ler(K)).status === 'Encerrada');
await semear(J, { status: 'Em andamento' });
const kc = chave();
const par = await Promise.all([trocar(gestor, J, { etapa: 'Concluída' }, kc), trocar(gestor, J, { etapa: 'Concluída' }, kc)]);
check('duas chamadas simultâneas, mesma chave: um efeito', (await outbox(J)).length === 1
  && (await historico(J)).filter(h => h.id === kc).length === 1, par.map(p => p.status).join(','));

// ── 9. Convivência com o PATCH (R9 / parte c)
await semear(L, { status: 'Em andamento' });
const [rp, ra] = await Promise.all([patch(gestor, { id: L, updates: { status: 'Cancelada' } }), trocar(gestor, L, { etapa: 'Concluída' })]);
const fim = await ler(L);
check('corrida PATCH × ação: estado final coerente, no máximo um aviso válido',
  ['Encerrada', 'Cancelada'].includes(fim.status) && (await outbox(L)).filter(i => i.etapa === fim.status).length <= 1, `${rp.status}/${ra.status} ${fim.status}`);
await semear(L, { status: 'Aguardando Parecer Técnico', macroServiceId: null, serviceCatalogId: null });
r = await patch(gestor, { id: L, updates: { status: 'Aguardando Orçamento' } });
check('(decisão c) PATCH não burla a trava de classificação', r.status === 409 && (await ler(L)).status === 'Aguardando Parecer Técnico', `HTTP ${r.status}`);
// (decisão c, revista na correção da F2.0) Quem não troca etapa tem o `status` DESCARTADO e
// o resto segue — a nota não se perde. O que impede a fachada é a entrada `system` virar
// interna (seguranca, item 1). A tentativa de trocar fica registrada.
const paginaPublica = async id => chamar(tickets, { method: 'GET', query: { tracking: `trk_acao_${id.slice(-2)}` } });
await semear(L, { status: 'Em andamento' });
const fachada = `x-${randomUUID()}`;
r = await patch(diretor, { id: L, updates: { status: 'Encerrada', history: [{ id: fachada, type: 'system', visibility: 'public', text: 'OS encerrada.', time: new Date() }] } });
let pagina = await paginaPublica(L);
const entradaDaFachada = (await historico(L)).find(h => h.id === fachada);
check('(decisão c) Diretor com status diferente → 200, etapa intacta, a entrada fica INTERNA',
  r.status === 200 && (await ler(L)).status === 'Em andamento' && entradaDaFachada?.visibility === 'internal' && entradaDaFachada?.type === 'internal', `HTTP ${r.status} ${JSON.stringify(entradaDaFachada && [entradaDaFachada.type, entradaDaFachada.visibility])}`);
check('(decisão c) a "OS encerrada." do Diretor não aparece no acompanhamento público', pagina.status === 200 && !JSON.stringify(pagina.json).includes('OS encerrada'), `HTTP ${pagina.status}`);
check('(decisão c) a tentativa de trocar a etapa fica registrada, sem o texto da nota',
  (await auditoria(L)).some(a => a.action === 'tickets.acao.rejected' && a.before?.motivo === 'status-fora-do-papel' && a.before?.para === 'Encerrada' && !JSON.stringify(a).includes('OS encerrada')));
// Item 1 do seguranca, o cenário original: SEM status, só a entrada de fachada.
await semear(L, { status: 'Em andamento' });
for (const [tipo, texto] of [['system', 'OS encerrada.'], ['customer', 'Solicitante validou a execução do serviço.']]) {
  r = await patch(diretor, { id: L, updates: { history: [{ id: `x-${randomUUID()}`, type: tipo, visibility: 'public', text: texto, time: new Date() }] } });
  pagina = await paginaPublica(L);
  check(`Diretor sem status, entrada "${tipo}" pública → gravada interna, fora da página pública`,
    r.status === 200 && pagina.status === 200 && !JSON.stringify(pagina.json).includes(texto.slice(0, 20)), `HTTP ${r.status}/${pagina.status}`);
}
// A resposta pública legítima do Diretor (modo "público" da Caixa) continua pública.
const respostaDoDiretor = `x-${randomUUID()}`;
r = await patch(diretor, { id: L, updates: { history: [{ id: respostaDoDiretor, type: 'tech', visibility: 'public', text: 'Resposta da diretoria ao solicitante.', time: new Date() }] } });
pagina = await paginaPublica(L);
check('resposta pública do Diretor (tech) continua no acompanhamento', r.status === 200 && pagina.status === 200 && JSON.stringify(pagina.json).includes('Resposta da diretoria'), `HTTP ${r.status}/${pagina.status}`);
// ⚠️ A nota interna da Caixa (modo padrão do compositor, que o Diretor usa) manda `status`
// SEMPRE, igual ao atual. Recusar pela simples presença da chave calaria o Diretor.
await semear(L, { status: 'Em andamento' });
const notaDoDiretor = `nota-${randomUUID()}`;
r = await patch(diretor, { id: L, updates: { status: 'Em andamento', history: [{ id: notaDoDiretor, type: 'internal', visibility: 'internal', text: 'Nota da diretoria.', time: new Date() }] } });
check('(decisão c) Diretor com o MESMO status (nota da Caixa) → 200, nota gravada, etapa intacta',
  r.status === 200 && (await historico(L)).some(h => h.id === notaDoDiretor) && (await ler(L)).status === 'Em andamento', `HTTP ${r.status}`);

// ── 10. Data (R8)
const iso = d => new Date(Date.now() + d * 86_400_000 - 3 * 3600_000).toISOString().slice(0, 10);
for (const [desc, data] of [['futura', iso(+1)], ['antes da abertura', iso(-30)], ['antes da etapa atual', iso(-10)],
  ['impossível 02-30', `${new Date().getUTCFullYear()}-02-30`], ['tipo errado', [iso(-1)]], ['formato BR', '01/12/2026']]) {
  await semear(A, { status: 'Em andamento', time: dias(-20), stageEnteredAt: dias(-5) });
  antes = await foto(A);
  r = await trocar(gestor, A, { etapa: 'Concluída', data });
  check(`data ${desc} → 400`, r.status === 400 && await intacta(A, antes), `HTTP ${r.status}`);
}
await semear(A, { status: 'Encerrada', time: dias(-20), stageEnteredAt: dias(-1), closedAt: dias(-1) });
r = await trocar(gestor, A, { etapa: 'Em execução', motivo: 'data errada', data: iso(-3) });
check('reabrir com data anterior ao encerramento → 200 (exceção do dataDaEtapa)', r.status === 200, `HTTP ${r.status}`);

// ── 11. Reabrir para apagar avaliação ruim (R10)
await semear(B, { status: 'Encerrada', closedAt: dias(-1), avaliacao: { nota: 1, resolveu: false, em: new Date() }, avaliacaoToken: 'a'.repeat(43) });
r = await trocar(gestor, B, { etapa: 'Em execução' });
check('reabrir sem motivo → 400, avaliação intacta', r.status === 400 && (await ler(B)).avaliacao?.nota === 1, `HTTP ${r.status}`);
r = await trocar(gestor, B, { etapa: 'Em execução', motivo: 'retrabalho' });
const bd = await ler(B);
const aud = (await auditoria(B)).find(a => a.action === 'tickets.status.change');
check('reabrir com motivo: avaliação anterior preservada (avaliacoesAnteriores ou auditoria)', r.status === 200 && bd.avaliacao == null
  && (Array.isArray(bd.avaliacoesAnteriores) ? bd.avaliacoesAnteriores.some(a => a.nota === 1) : aud?.before?.avaliacao?.nota === 1));
check('auditoria: ator do token, chave e motivo', /Gestor/.test(String(aud?.actor)) && Boolean(aud?.after?.acao?.chave) && aud?.after?.acao?.motivo === 'retrabalho');

// ── 12. Acrescentados na implementação (back, 02/12/2026)
r = await chamar(tickets, { method: 'GET', query: { route: 'acao' }, token: gestor });
check('?route=acao só aceita POST → 405', r.status === 405, `HTTP ${r.status}`);
// R9: `de` é pré-condição — a tela decidiu olhando outra etapa.
await semear(C, { status: 'Em andamento' });
antes = await foto(C);
r = await trocar(gestor, C, { etapa: 'Concluída', de: 'Em orçamento' });
check('`de` diferente da etapa atual → 409, OS intacta', r.status === 409 && await intacta(C, antes), `HTTP ${r.status}`);
r = await trocar(gestor, C, { etapa: 'Concluída', de: 'Em execução' });
check('`de` igual à etapa atual → 200', r.status === 200, `HTTP ${r.status}`);
// R12: a recusa vira registro, com o código e sem o texto digitado.
await semear(D, { status: 'Em andamento' });
r = await trocar(gestor, D, { etapa: 'Em orçamento' });
const recusas = (await auditoria(D)).filter(a => a.action === 'tickets.acao.rejected');
check('recusa por motivo ausente é auditada', r.status === 400 && recusas.some(a => a.before?.motivo === 'motivo-ausente' && a.before?.chave?.startsWith('etapa-')));
const doEscopo = (await auditoria(OS[2])).filter(a => a.action === 'tickets.acao.rejected' && a.before?.motivo === 'fora-do-escopo');
check('recusa por escopo fica registrada no servidor (a resposta é a de inexistente)', doEscopo.length >= 1, `${doEscopo.length}`);
// R5 + item 4: o motivo do cancelamento vai em CAMPO no item da outbox, não relido do histórico.
await semear(E, { status: 'Em andamento' });
r = await trocar(gestor, E, { etapa: 'Cancelada', motivo: 'obra suspensa, ver https://evil.example/x' });
const itemDoCancelamento = (await outbox(E))[0];
const entradaDoCancelamento = (await historico(E)).find(h => h.acao?.tipo === 'trocar-etapa');
check('cancelar: item da outbox leva o motivo em campo', r.status === 200 && itemDoCancelamento?.motivo === 'obra suspensa, ver https://evil.example/x' && itemDoCancelamento?.etapa === 'Cancelada');
check('cancelar: entrada interna, com o motivo em campo próprio', entradaDoCancelamento?.visibility === 'internal' && entradaDoCancelamento?.motivo === 'obra suspensa, ver https://evil.example/x');

// ── 13. Classificação pelo DESTINO (decisão do dono, seguranca item 2)
// De Orçamento em diante todo destino exige classificação válida, venha de onde vier.
for (const [desc, origem, destino, extra] of [
  ['Nova OS → Em orçamento', 'Nova OS', 'Em orçamento', {}],
  ['reabrir Encerrada → Em orçamento', 'Encerrada', 'Em orçamento', { closedAt: dias(-1) }],
  ['Em análise (classificação lixo) → Em execução', 'Aguardando Parecer Técnico', 'Em execução', { macroServiceId: 'lixo', serviceCatalogId: 'lixo' }],
]) {
  await semear(M, { status: origem, macroServiceId: null, serviceCatalogId: null, ...extra });
  antes = await foto(M);
  r = await trocar(gestor, M, { etapa: destino, motivo: 'teste' });
  check(`ação ${desc} sem classificação → 409, OS intacta`, r.status === 409 && await intacta(M, antes), `HTTP ${r.status}`);
}
await semear(M, { status: 'Nova OS', macroServiceId: null, serviceCatalogId: null });
r = await trocar(gestor, M, { etapa: 'Cancelada', motivo: 'duplicada' });
check('ação Nova OS → Cancelada sem classificação → 200 (cancelar é livre)', r.status === 200 && (await ler(M)).status === 'Cancelada', `HTTP ${r.status}`);
await semear(M, { status: 'Nova OS', macroServiceId: null, serviceCatalogId: null });
r = await trocar(gestor, M, { etapa: 'Em orçamento', motivo: 'já orçado', classificacao: { macroServiceId: 'coberta-fachada', serviceCatalogId: 'pintura-fachada' } });
check('ação Nova OS → Em orçamento classificando junto → 200', r.status === 200 && (await ler(M)).status === 'Aguardando Orçamento', `HTTP ${r.status}`);
for (const [desc, origem, destino, extra] of [
  ['Nova OS → Aguardando Orçamento', 'Nova OS', 'Aguardando Orçamento', {}],
  ['reabrir Encerrada → Aguardando Orçamento', 'Encerrada', 'Aguardando Orçamento', { closedAt: dias(-1) }],
  ['Em andamento → Encerrada', 'Em andamento', 'Encerrada', {}],
]) {
  await semear(M, { status: origem, macroServiceId: null, serviceCatalogId: null, ...extra });
  antes = await foto(M);
  r = await patch(gestor, { id: M, updates: { status: destino } });
  check(`PATCH ${desc} sem classificação → 409, OS intacta`, r.status === 409 && await intacta(M, antes), `HTTP ${r.status}`);
}
await semear(M, { status: 'Nova OS', macroServiceId: null, serviceCatalogId: null });
r = await patch(gestor, { id: M, updates: { status: 'Cancelada' } });
check('PATCH Nova OS → Cancelada sem classificação → 200', r.status === 200 && (await ler(M)).status === 'Cancelada', `HTTP ${r.status}`);

// ── 14. O efeito do caminho feliz, comparado ao PATCH (sonda P1 do auditor)
await semear(M, { status: 'Em andamento' });
await semear(N, { status: 'Em andamento' });
const kFeliz = chave();
const rAcao = await trocar(gestor, M, { etapa: 'Concluída' }, kFeliz);
const rPatch = await patch(gestor, { id: N, updates: { status: 'Encerrada' } });
const dAcao = await ler(M), dPatch = await ler(N);
const CAMPOS_DA_TRANSICAO = ['status', 'stageEnteredAt', 'closedAt', 'closedRegisteredAt', 'etapaRegistradaEm', 'marcos', 'marcosSemData', 'avisoDeEtapaAgendadoAte', 'fechamentoAvisadoEm', 'operationalAttention'];
const presentes = d => CAMPOS_DA_TRANSICAO.filter(c => d[c] !== undefined).join(',');
check('caminho feliz: ação e PATCH gravam os mesmos campos', rAcao.status === 200 && rPatch.status === 200 && presentes(dAcao) === presentes(dPatch), `ação=${presentes(dAcao)} | patch=${presentes(dPatch)}`);
check('caminho feliz: marcos.Encerrada = closedAt = stageEnteredAt', dAcao.marcos?.Encerrada?.toMillis() === dAcao.closedAt?.toMillis() && dAcao.closedAt?.toMillis() === dAcao.stageEnteredAt?.toMillis());
check('caminho feliz: marcosSemData igual ao do PATCH', JSON.stringify(dAcao.marcosSemData) === JSON.stringify(dPatch.marcosSemData), `${JSON.stringify(dAcao.marcosSemData)} | ${JSON.stringify(dPatch.marcosSemData)}`);
const itensAcao = (await db.collection('emailOutbox').where('ticketId', '==', M).get()).docs;
const itensPatch = (await db.collection('emailOutbox').where('ticketId', '==', N).get()).docs;
const formaDoItem = docs => Object.keys(docs[0]?.data() || {}).sort().join(',');
check('caminho feliz: um item na outbox, id OS__chave, ator do token', itensAcao.length === 1 && itensAcao[0].id === `${M}__${kFeliz}`
  && itensAcao[0].data().commandKey === kFeliz && itensAcao[0].data().ator?.role === 'Gestor' && itensAcao[0].data().etapa === 'Encerrada' && itensAcao[0].data().previousStatus === 'Em andamento', itensAcao.map(d => d.id).join());
check('caminho feliz: o item tem a mesma forma do item do PATCH', itensPatch.length === 1 && formaDoItem(itensAcao) === formaDoItem(itensPatch), `${formaDoItem(itensAcao)} | ${formaDoItem(itensPatch)}`);
const entradasDaAcao = (await historico(M)).filter(h => h.acao);
check('caminho feliz: uma entrada, id = chave, pública "OS encerrada.", também no embutido', entradasDaAcao.length === 1 && entradasDaAcao[0].id === kFeliz
  && entradasDaAcao[0].text === 'OS encerrada.' && entradasDaAcao[0].visibility === 'public' && (dAcao.history || []).some(h => h.id === kFeliz));
pagina = await paginaPublica(M);
// ⚠️ A CHAVE APARECE como `id` da entrada pública (sonda P5 do auditor): é o id da entrada.
// Pendência declarada, não conserto desta rodada — só quem pode chamar a ação a usaria, e
// repeti-la é no-op ou 409. O que não pode sair é a impressão do pedido.
check('caminho feliz: a página pública não mostra a impressão do pedido', pagina.status === 200 && !JSON.stringify(pagina.json).includes('impressao'), `HTTP ${pagina.status}`);

// ── 15. Corridas (sondas P2 e P3 do auditor)
await semear(O, { status: 'Nova OS' });
const cinco = await Promise.all(Array.from({ length: 5 }, () => trocar(gestor, O, { etapa: 'Em análise' })));
const statusDasCinco = cinco.map(x => x.status).sort().join(',');
check('5 ações simultâneas com chaves diferentes: uma vale, 4 × 409, uma entrada, no máximo um aviso',
  statusDasCinco === '200,409,409,409,409' && (await historico(O)).filter(h => h.acao).length === 1 && (await outbox(O)).length <= 1, `${statusDasCinco}`);
await semear(P, { status: 'Em andamento' });
const duas = await Promise.all([trocar(gestor, P, { etapa: 'Concluída', de: 'Em execução' }), trocar(gestor, P, { etapa: 'Cancelada', de: 'Em execução', motivo: 'desistiu' })]);
const finalP = await ler(P), avisosP = await outbox(P);
check('Concluída × Cancelada com `de`: uma vence, a outra 409, um aviso da etapa final, uma entrada',
  duas.filter(x => x.status === 200).length === 1 && duas.filter(x => x.status === 409).length === 1 && avisosP.length === 1
  && avisosP[0].etapa === finalP.status && (await historico(P)).filter(h => h.acao).length === 1, `${duas.map(x => x.status)} ${finalP.status} avisos=${avisosP.length}`);

check('nenhuma recusa acima veio da criação de OS (a rota existe e é ela que recusa)', respostasDaCriacao.length === 0, `${respostasDaCriacao.length}`);

await limpar();
await db.collection('users').doc('user-Coordenador-teste').delete().catch(() => {});
const falhas = results.filter(x => !x.pass).length;
console.log(`${LF}${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas ? 1 : 0);
