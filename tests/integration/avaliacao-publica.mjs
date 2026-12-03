/**
 * A AVALIAÇÃO PELO LINK PRÓPRIO (30/11 e 01/12/2026) — o que a porta pública NÃO pode deixar.
 *
 * É uma escrita sem login: quem tem o link avalia a OS encerrada. Os casos abaixo
 * são os que o `seguranca` entregou antes do código: token de outra OS, link vencido,
 * OS cancelada ou aberta, corrida dupla, tipo errado, campo que o servidor controla,
 * ação combinada, comentário fora do limite, vazamento do comentário pela página
 * pública, forja pelo painel e reabertura.
 *
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';

import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: handler } = await import('../../api/tickets.js');

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const COMENTARIO = 'SENTINELA-COMENTARIO <img src=x onerror=alert(1)>';

// Um IP por chamada: o limite por IP é de outro teste, não deste.
let ip = 0;
function chamar(method, { body, query = {}, token } = {}) {
  ip += 1;
  const headers = { 'x-forwarded-for': `10.9.${Math.floor(ip / 250)}.${ip % 250}` };
  if (token) headers.authorization = `Bearer ${token}`;
  const req = { method, query, headers, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        try { resolve({ status: res.statusCode, json: JSON.parse(payload), raw: payload }); }
        catch { resolve({ status: res.statusCode, json: payload, raw: payload }); }
      },
    };
    handler(req, res).catch(reject);
  });
}
// O link de avaliação de cada OS de teste: `aval_` + 32 hex, derivado do id.
const aval = trk => `aval_${Buffer.from(trk).toString('hex').padEnd(32, '0').slice(0, 32)}`;
// A chamada usa o link de AVALIAÇÃO; a chave é o token de acompanhamento só para achar a OS.
const avaliar = (trk, avaliacao, extra = {}) =>
  chamar('PATCH', { body: { avaliacaoToken: typeof trk === 'string' && trk.startsWith('trk_') ? aval(trk) : trk, avaliacao, ...extra } });

async function login(email = 'admin@test.local') {
  const r = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) }
  );
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}

const OS = {
  A: ['OS-99091', 'trk_aval_a', 'Encerrada', -2],
  B: ['OS-99092', 'trk_aval_b', 'Encerrada', -2],
  CANCELADA: ['OS-99093', 'trk_aval_c', 'Cancelada', -2],
  ABERTA: ['OS-99094', 'trk_aval_d', 'Em andamento', null],
  VENCIDA: ['OS-99095', 'trk_aval_e', 'Encerrada', -31],
  CORRIDA: ['OS-99096', 'trk_aval_f', 'Encerrada', -1],
  TIPOS: ['OS-99097', 'trk_aval_g', 'Encerrada', -1],
  EXTRAS: ['OS-99098', 'trk_aval_h', 'Encerrada', -1],
  // sem link ainda: nasce quando a página de acompanhamento o pede
  SEM_LINK: ['OS-99099', 'trk_aval_i', 'Encerrada', -1],
};
const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const notificacoes = async id => (await db.collection('notifications').where('ticketId', '==', id).get()).docs.map(d => d.data());

async function limpar() {
  for (const [id] of Object.values(OS)) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
    for (const col of ['notifications', 'auditLogs', 'emailOutbox', 'emailEvents']) {
      for (const d of (await db.collection(col).where('ticketId', '==', id).get()).docs) await d.ref.delete();
    }
  }
}

await limpar();
// Classificadas: desde a correção da F2.0 todo destino de Orçamento em diante (inclusive
// reabrir para Em andamento) exige classificação válida no catálogo.
await db.collection('macroServices').doc('macro-avaliacao').set({ name: 'Macro da avaliação', active: true });
await db.collection('serviceCatalog').doc('servico-avaliacao').set({ name: 'Serviço da avaliação', macroServiceId: 'macro-avaliacao', active: true });
for (const [id, token, status, fechou] of Object.values(OS)) {
  await db.collection('tickets').doc(id).set({
    macroServiceId: 'macro-avaliacao', serviceCatalogId: 'servico-avaliacao',
    subject: 'Teste da avaliação', status, requester: 'Solicitante Teste', sede: 'DL', region: 'Universidade',
    trackingToken: token, time: dias(-40), stageEnteredAt: fechou == null ? dias(-3) : dias(fechou),
    ...(id === OS.SEM_LINK[0] ? { updatedAt: dias(-1) } : { avaliacaoToken: aval(token) }),
    ...(fechou == null ? {} : { closedAt: dias(fechou), closedRegisteredAt: dias(fechou) }),
    history: [{ id: 'h1', type: 'customer', sender: 'Solicitante Teste', time: dias(-40), text: 'Abri.', visibility: 'public' }],
  });
}

// ── o caminho feliz, e o que ele grava
let r = await avaliar(OS.A[1], { nota: 2, resolveu: false, aspectos: { prazo: 1, inventado: 5 }, comentario: COMENTARIO });
let t = await ler(OS.A[0]);
check('avaliação sozinha (sem `updates`) é aceita', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 100)}`);
check('grava só nota, resolveu, aspectos, comentario e em', JSON.stringify(Object.keys(t.avaliacao || {}).sort()) === '["aspectos","comentario","em","nota","resolveu"]', JSON.stringify(Object.keys(t.avaliacao || {})));
check('resolveu é o booleano enviado', t.avaliacao?.resolveu === false);
check('nota e aspecto conhecido gravados; aspecto inventado descartado', t.avaliacao?.nota === 2 && JSON.stringify(t.avaliacao?.aspectos) === '{"prazo":1}', JSON.stringify(t.avaliacao?.aspectos));
const entrada = (t.history || []).find(h => String(h.id).startsWith('avaliacao-'));
check('o histórico ganha UMA nota interna (balão, não pílula de sistema) com o comentário', entrada?.type === 'internal' && entrada?.visibility === 'internal' && entrada?.text.includes('SENTINELA-COMENTARIO'), JSON.stringify(entrada || {}).slice(0, 120));
check('a autoria é do link, não do solicitante', entrada?.sender === 'Avaliação pelo link', entrada?.sender);
const auditA = (await db.collection('auditLogs').where('entityId', '==', OS.A[0]).get()).docs.map(d => d.data());
check('a auditoria registra o link como autor, e sem o token', auditA.some(a => a.actor === 'link-de-avaliacao') && !/aval_[0-9a-f]{32}/.test(JSON.stringify(auditA)), JSON.stringify(auditA.map(a => a.actor)));
const notifA = await notificacoes(OS.A[0]);
check('"não resolveu" gera um aviso preso à OS, sem o comentário', notifA.length === 1 && notifA[0].type === 'requester-evaluation' && !JSON.stringify(notifA[0]).includes('SENTINELA'), JSON.stringify(notifA).slice(0, 160));

// ── uma vez só
const emAntes = t.avaliacao.em.toMillis();
r = await avaliar(OS.A[1], { nota: 4, resolveu: true });
t = await ler(OS.A[0]);
check('segunda avaliação é recusada com 409', r.status === 409, `HTTP ${r.status}`);
check('e não sobrescreve nada', t.avaliacao.resolveu === false && t.avaliacao.em.toMillis() === emAntes);

// ── o alvo vem do token, nunca de `id`
r = await avaliar(OS.B[1], { nota: 4, resolveu: true }, {});
const rB = await ler(OS.B[0]);
check('o token de B avalia B', r.status === 200 && rB.avaliacao?.resolveu === true, `HTTP ${r.status}`);
r = await chamar('PATCH', { body: { avaliacaoToken: aval(OS.B[1]), id: OS.A[0], avaliacao: { nota: 4, resolveu: true } } });
check('`id` de outra OS junto com o token não troca o alvo', r.status === 409 && (await ler(OS.A[0])).avaliacao.resolveu === false, `HTTP ${r.status}`);

// ── token inválido
for (const token of ['trk_que_nao_existe', { x: 1 }]) {
  r = await avaliar(token, { nota: 4, resolveu: true });
  check(`token ${JSON.stringify(token)} não grava`, r.status === 404, `HTTP ${r.status}`);
}

// ── status e validade
r = await avaliar(OS.VENCIDA[1], { nota: 4, resolveu: true });
check('link vencido (31 dias) dá 410', r.status === 410, `HTTP ${r.status}`);
r = await avaliar(OS.CANCELADA[1], { nota: 4, resolveu: true });
check('OS cancelada dá 409', r.status === 409 && !(await ler(OS.CANCELADA[0])).avaliacao, `HTTP ${r.status}`);
r = await avaliar(OS.ABERTA[1], { nota: 4, resolveu: true });
check('OS aberta dá 409', r.status === 409 && !(await ler(OS.ABERTA[0])).avaliacao, `HTTP ${r.status}`);

// ── corrida: dois envios ao mesmo tempo, um só grava
const [c1, c2] = await Promise.all([avaliar(OS.CORRIDA[1], { nota: 4, resolveu: true }), avaliar(OS.CORRIDA[1], { nota: 4, resolveu: false })]);
const tc = await ler(OS.CORRIDA[0]);
const statuses = [c1.status, c2.status].sort().join(',');
check('na corrida, exatamente um 200 e um 409', statuses === '200,409', statuses);
check('na corrida, uma entrada de histórico só', (tc.history || []).filter(h => String(h.id).startsWith('avaliacao-')).length === 1);
check('na corrida, no máximo um aviso', (await notificacoes(OS.CORRIDA[0])).length <= 1);

// ── tipos errados
for (const resolveu of ['false', 'true', 1, 0, null, [true]]) {
  r = await avaliar(OS.TIPOS[1], { nota: 4, resolveu });
  check(`resolveu=${JSON.stringify(resolveu)} dá 400`, r.status === 400, `HTTP ${r.status}`);
}
for (const nota of [0, 6, 4.5, '4', null]) {
  r = await avaliar(OS.TIPOS[1], { nota, resolveu: true });
  check(`nota=${JSON.stringify(nota)} dá 400`, r.status === 400, `HTTP ${r.status}`);
}
for (const aspectos of [{ prazo: 9 }, { prazo: '3' }, [3]]) {
  r = await avaliar(OS.TIPOS[1], { nota: 4, resolveu: true, aspectos });
  check(`aspectos=${JSON.stringify(aspectos)} dá 400`, r.status === 400, `HTTP ${r.status}`);
}
r = await chamar('PATCH', { body: { trackingToken: OS.TIPOS[1], avaliacao: {} } });
check('resolveu ausente dá 400', r.status === 400, `HTTP ${r.status}`);
for (const avaliacao of [true, 'x', [], null]) {
  r = await avaliar(OS.TIPOS[1], avaliacao);
  check(`avaliacao=${JSON.stringify(avaliacao)} dá 400`, r.status === 400, `HTTP ${r.status}`);
}
r = await avaliar(OS.TIPOS[1], { nota: 4, resolveu: true, comentario: 'x'.repeat(501) });
check('comentário de 501 caracteres dá 400', r.status === 400, `HTTP ${r.status}`);

// ── ação combinada
r = await avaliar(OS.TIPOS[1], { nota: 4, resolveu: true }, { updates: { closureChecklist: { requesterApproved: true }, status: 'Nova OS' } });
check('avaliação com `updates` junto dá 400', r.status === 400, `HTTP ${r.status}`);
r = await avaliar(OS.TIPOS[1], { nota: 4, resolveu: true }, { publicMessage: 'oi' });
check('avaliação com mensagem junto dá 400', r.status === 400, `HTTP ${r.status}`);
const tt = await ler(OS.TIPOS[0]);
check('nenhuma dessas gravou', !tt.avaliacao && tt.status === 'Encerrada' && (tt.history || []).length === 1);

// ── campos que o servidor controla
r = await avaliar(OS.EXTRAS[1], { nota: 4, resolveu: true, em: '2020-01-01', autor: 'X', comentario: '  ok  ' });
const te = await ler(OS.EXTRAS[0]);
check('`em` e `autor` do cliente são ignorados', r.status === 200 && te.avaliacao.em.toDate().getFullYear() > 2020 && !('autor' in te.avaliacao));
check('comentário gravado aparado', te.avaliacao.comentario === 'ok', JSON.stringify(te.avaliacao.comentario));
check('"resolveu" não gera aviso', (await notificacoes(OS.EXTRAS[0])).length === 0);

// ── a página pública não devolve o comentário
r = await chamar('GET', { query: { tracking: OS.A[1] } });
check('rastreio responde 200', r.status === 200, `HTTP ${r.status}`);
check('o acompanhamento só diz QUE houve avaliação (sem nota, veredito, aspectos nem comentário)', JSON.stringify(Object.keys(r.json?.ticket?.avaliacao || {}).sort()) === '["em"]', JSON.stringify(r.json?.ticket?.avaliacao));
check('o comentário não aparece em lugar nenhum da resposta', !String(r.raw).includes('SENTINELA-COMENTARIO'));

// ── o painel não forja nem apaga avaliação
const admin = await login();
r = await chamar('PATCH', { token: admin, body: { id: OS.TIPOS[0], updates: { avaliacao: { nota: 4, resolveu: true, comentario: 'forjada' }, priority: 'Alta' } } });
check('Admin mandando `avaliacao` pelo painel: o campo é descartado', !(await ler(OS.TIPOS[0])).avaliacao, `HTTP ${r.status}`);

// ── reabrir apaga a avaliação daquele encerramento
// F2.0b: reabrir é pela ação (o PATCH só troca a etapa no Aceitar), com motivo.
r = await chamar('POST', { token: admin, query: { route: 'acao' }, body: {
  id: OS.B[0], acao: 'trocar-etapa', chave: `etapa-${randomUUID()}`, dados: { etapa: 'Em execução', motivo: 'retrabalho', data: hoje },
} });
const tb = await ler(OS.B[0]);
check('reabrir a OS limpa a avaliação e troca o link', r.status === 200 && tb.avaliacao == null && tb.avaliacaoToken == null, `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 100)}`);
r = await avaliar(aval(OS.B[1]), { nota: 5, resolveu: true });
check('o link do encerramento anterior não vale mais', r.status === 404, `HTTP ${r.status}`);

// ── os dois tokens não se trocam
r = await chamar('GET', { query: { tracking: aval(OS.EXTRAS[1]) } });
check('link de avaliação não abre o acompanhamento', r.status === 404, `HTTP ${r.status}`);
r = await chamar('PATCH', { body: { trackingToken: aval(OS.EXTRAS[1]), publicMessage: 'x' } });
check('link de avaliação não manda mensagem na OS', r.status === 404, `HTTP ${r.status}`);
r = await chamar('GET', { query: { avaliar: OS.EXTRAS[1] } });
check('token de acompanhamento não abre a avaliação', r.status === 404, `HTTP ${r.status}`);
r = await chamar('PATCH', { body: { avaliacaoToken: OS.TIPOS[1], avaliacao: { nota: 4, resolveu: true } } });
check('token de acompanhamento não avalia', r.status === 404 && !(await ler(OS.TIPOS[0])).avaliacao, `HTTP ${r.status}`);
r = await chamar('PATCH', { body: { trackingToken: OS.TIPOS[1], avaliacao: { nota: 4, resolveu: true } } });
check('o caminho antigo (avaliar pelo acompanhamento) não grava', r.status === 400 && !(await ler(OS.TIPOS[0])).avaliacao, `HTTP ${r.status}`);
r = await chamar('PATCH', { body: { avaliacaoToken: aval(OS.TIPOS[1]), trackingToken: OS.TIPOS[1], avaliacao: { nota: 4, resolveu: true } } });
check('os dois tokens juntos dão 400', r.status === 400 && !(await ler(OS.TIPOS[0])).avaliacao, `HTTP ${r.status}`);

// ── a página do link: só o mínimo
r = await chamar('GET', { query: { avaliar: aval(OS.TIPOS[1]) } });
check('a página do link abre', r.status === 200 && r.json?.avaliacao?.podeAvaliar === true, `HTTP ${r.status}`);
check('e devolve só id, assunto, sede e estado', JSON.stringify(Object.keys(r.json?.avaliacao || {}).sort()) === '["avaliada","encerrada","id","podeAvaliar","sede","subject"]', JSON.stringify(Object.keys(r.json?.avaliacao || {})));
check('sem solicitante, e-mail, token nem histórico na resposta', !/@|trk_|aval_|Solicitante Teste|history|Abri\./.test(String(r.raw)), String(r.raw).slice(0, 160));
for (const token of ['', 'aval_', 'AVAL_' + '0'.repeat(32), 'aval_' + '0'.repeat(31), aval(OS.TIPOS[1]) + ' ', ['a', 'b']]) {
  r = await chamar('GET', { query: { avaliar: token } });
  check(`link malformado ${JSON.stringify(token).slice(0, 24)} dá 404`, r.status === 404, `HTTP ${r.status}`);
}
for (const avaliacaoToken of [{}, [], 123, null]) {
  r = await chamar('PATCH', { body: { avaliacaoToken, avaliacao: { nota: 4, resolveu: true } } });
  check(`avaliacaoToken=${JSON.stringify(avaliacaoToken)} não grava`, r.status === 404 || r.status === 400, `HTTP ${r.status}`);
}
r = await chamar('GET', { query: { avaliar: aval(OS.CANCELADA[1]) } });
check('OS cancelada: a página abre, mas não deixa avaliar', r.status === 200 && r.json?.avaliacao?.podeAvaliar === false, JSON.stringify(r.json?.avaliacao));
r = await chamar('GET', { query: { avaliar: aval(OS.VENCIDA[1]) } });
check('link vencido dá 410 também na página', r.status === 410, `HTTP ${r.status}`);
r = await chamar('GET', { query: { avaliar: aval(OS.A[1]) } });
check('OS já avaliada: a página diz que foi avaliada', r.status === 200 && r.json?.avaliacao?.avaliada === true && r.json?.avaliacao?.podeAvaliar === false);

// ── o botão da página de acompanhamento (o caminho do e-mail antigo)
const antesDoLink = (await ler(OS.SEM_LINK[0])).updatedAt.toMillis();
r = await chamar('GET', { query: { tracking: OS.SEM_LINK[1] } });
const tokenDoBotao = r.json?.ticket?.avaliacaoToken;
check('OS encerrada sem avaliação: o acompanhamento traz o link do botão', /^aval_[0-9a-f]{32}$/.test(String(tokenDoBotao)), String(tokenDoBotao).slice(0, 8));
const tl = await ler(OS.SEM_LINK[0]);
check('o link foi gravado na OS sem mexer no updatedAt (prazo do link)', tl.avaliacaoToken === tokenDoBotao && tl.updatedAt.toMillis() === antesDoLink);
const [g1, g2] = await Promise.all([chamar('GET', { query: { tracking: OS.SEM_LINK[1] } }), chamar('GET', { query: { tracking: OS.SEM_LINK[1] } })]);
check('pedidos seguidos devolvem o MESMO link', g1.json?.ticket?.avaliacaoToken === tokenDoBotao && g2.json?.ticket?.avaliacaoToken === tokenDoBotao);
r = await avaliar(tokenDoBotao, { nota: 5, resolveu: true });
check('o link do botão avalia', r.status === 200, `HTTP ${r.status}`);
r = await chamar('GET', { query: { tracking: OS.SEM_LINK[1] } });
check('depois de avaliada, o acompanhamento não traz mais o link', r.status === 200 && !r.json?.ticket?.avaliacaoToken);
r = await chamar('GET', { query: { tracking: OS.ABERTA[1] } });
check('OS aberta: o acompanhamento não traz link de avaliação', r.status === 200 && !r.json?.ticket?.avaliacaoToken);

// ── o painel não vê nem grava o link
r = await chamar('GET', { token: admin, query: {} });
check('a lista do painel não traz o link de avaliação', r.status === 200 && !/aval_[0-9a-f]{32}/.test(String(r.raw)), `HTTP ${r.status}`);
r = await chamar('PATCH', { token: admin, body: { id: OS.CANCELADA[0], updates: { avaliacaoToken: 'aval_' + 'f'.repeat(32), priority: 'Alta' } } });
check('o painel não grava o link', (await ler(OS.CANCELADA[0])).avaliacaoToken === aval(OS.CANCELADA[1]), `HTTP ${r.status}`);

await limpar();
const falhas = results.filter(x => !x.pass).length;
console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
process.exit(falhas ? 1 : 0);
