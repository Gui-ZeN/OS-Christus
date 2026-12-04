/**
 * A CHAVE VELHA NA CORRIDA (A5, ressalva R1 do auditor / R-B, 04/12/2026).
 *
 * O PATCH pelo link acha a OS pela chave FORA da transação e só depois relê a OS dentro
 * dela. Se a rotação (`scripts/infra/girar-links-da-validacao.mjs`) gravar a chave nova
 * entre as duas leituras, quem tinha a chave velha — justamente quem a rotação quer
 * desarmar — validava, reprovava ou mandava mensagem mesmo assim. O conserto: dentro das
 * duas transações, `data.trackingToken !== trackingToken` → 404.
 *
 * ⚠️ A CORRIDA É FORÇADA, não esperada. `Query.prototype.get` é interceptado: a busca pela
 * chave (a única consulta do PATCH antes da transação) devolve a OS com a chave velha e,
 * logo em seguida, a rotação REAL roda e grava a nova. Sem isso o teste dependeria de sorte.
 * A OS tem de sair INTEIRA (documento, histórico na subcoleção, auditoria e sino iguais ao
 * que a rotação deixou). A contraprova: com a chave nova, as mesmas ações dão 200.
 *
 * Uso: `node tests/integration/chave-velha-na-corrida.mjs [pasta com api/ e scripts/]`.
 * O argumento serve para provar o vermelho numa cópia sem o conserto (com um `--import`
 * que resolva os pacotes a partir deste repositório). Sem argumento, roda o repositório.
 * Pré-requisitos: emulador (firestore 8080).
 * ⚠️ Confira a contagem final: a suíte falha se o número de PASS não for o esperado.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';
for (const nome of ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'SENDGRID_API_KEY']) delete process.env[nome];

import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Query, Timestamp } from 'firebase-admin/firestore';

// Quantas verificações esta suíte faz. Mudou o número de casos? Mude aqui, de propósito.
const ESPERADO = 8;

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const BASE = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import(pathToFileURL(path.join(BASE, 'api', 'tickets.js')).href);
const { girarLinksDaValidacao, STATUS_DA_VALIDACAO } = await import(pathToFileURL(path.join(BASE, 'scripts', 'infra', 'girarLinksDaValidacao.mjs')).href);

// A corrida: a próxima consulta devolve o que leu e, ANTES de o chamador seguir, roda `armado`.
let armado = null;
const getOriginal = Query.prototype.get;
Query.prototype.get = async function (...args) {
  const r = await getOriginal.apply(this, args);
  if (armado) {
    const f = armado;
    armado = null;
    await f();
  }
  return r;
};

let ipDaVez = 0;
function patch(body) {
  // IP próprio por chamada: o limite por IP do link não pode ser o que responde aqui.
  ipDaVez += 1;
  const req = { method: 'PATCH', query: {}, headers: { 'x-forwarded-for': `10.77.0.${ipDaVez}` }, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = null;
        try { json = JSON.parse(payload); } catch { /* fica null */ }
        resolve({ status: res.statusCode, json });
      },
    };
    tickets(req, res).catch(reject);
  });
}

const RUN = Date.now();
const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const OS = { VALIDAR: 'OS-994701', REPROVAR: 'OS-994702', MENSAGEM: 'OS-994703', CONTRA: 'OS-994704' };
const velha = id => `trk_a5c_velha_${id.slice(-2)}`;
const os = id => ({
  subject: `Teste corrida ${id}`, status: STATUS_DA_VALIDACAO, priority: 'Alta', type: 'Corretiva', sector: 'Manutenção',
  requester: 'Dono da corrida', requesterEmail: `a5c.${id.toLowerCase()}.${RUN}@christus.teste`, trackingToken: velha(id),
  time: dias(-5), createdAt: dias(-5), updatedAt: dias(-1), stageEnteredAt: dias(-1), etapaRegistradaEm: dias(-1),
  sede: 'PQL3', siteId: 'pql3', region: 'Universidade', regionId: 'universidade', history: [],
});

async function apagar(id) {
  const ref = db.collection('tickets').doc(id);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
  for (const [col, campo] of [['emailOutbox', 'ticketId'], ['auditLogs', 'entityId'], ['notifications', 'ticketId']]) {
    for (const d of (await getOriginal.call(db.collection(col).where(campo, '==', id))).docs) await d.ref.delete();
  }
}
/** Tudo o que uma ação pelo link poderia mexer, num texto só. */
async function foto(id) {
  const ref = db.collection('tickets').doc(id);
  const [doc, hist, audit, sino] = await Promise.all([
    ref.get(),
    getOriginal.call(ref.collection('historyEntries')),
    getOriginal.call(db.collection('auditLogs').where('entityId', '==', id)),
    getOriginal.call(db.collection('notifications').where('ticketId', '==', id)),
  ]);
  return JSON.stringify({
    doc: doc.data(),
    hist: hist.docs.map(d => d.id).sort(),
    audit: audit.docs.map(d => d.data().action).sort(),
    sino: sino.size,
  });
}

/** Semeia, arma a rotação para o meio do PATCH e devolve o que aconteceu. */
async function naCorrida(id, body) {
  await apagar(id);
  await db.collection('tickets').doc(id).set(os(id));
  let rotacao = null;
  let depoisDaRotacao = null;
  armado = async () => {
    rotacao = await girarLinksDaValidacao(db, { aplicar: true, rodada: `corrida-${RUN}` });
    depoisDaRotacao = await foto(id);
  };
  const r = await patch({ trackingToken: velha(id), ...body });
  armado = null;
  const final = await foto(id);
  const doc = JSON.parse(final).doc || {};
  return { r, girou: Boolean(rotacao?.giradas?.includes(id)), intacta: depoisDaRotacao !== null && final === depoisDaRotacao, doc };
}

async function main() {
  const casos = [
    ['validar', OS.VALIDAR, { updates: { closureChecklist: { requesterApproved: true } } }],
    ['reprovar', OS.REPROVAR, { updates: { closureChecklist: { requesterApproved: false } } }],
    ['mensagem', OS.MENSAGEM, { publicMessage: 'A5C mensagem com a chave velha' }],
  ];
  for (const [nome, id, body] of casos) {
    const { r, girou, intacta, doc } = await naCorrida(id, body);
    check(`${nome}: a rotação gravou a chave nova ENTRE a busca e a transação (pré-condição)`,
      girou && doc.trackingToken !== velha(id) && /^trk_[0-9a-f]{16}$/.test(doc.trackingToken || ''), `girou=${girou}`);
    check(`${nome} com a chave velha na corrida: 404, e a OS intacta (status, requesterApproved, histórico, auditoria, sino)`,
      r.status === 404 && intacta && doc.status === STATUS_DA_VALIDACAO && doc.closureChecklist?.requesterApproved === undefined,
      `HTTP ${r.status}, intacta=${intacta}, status=${doc.status}, requesterApproved=${doc.closureChecklist?.requesterApproved}`);
  }

  // Contraprova: a mesma corrida, mas quem chega tem a chave NOVA — a ação passa.
  await apagar(OS.CONTRA);
  await db.collection('tickets').doc(OS.CONTRA).set(os(OS.CONTRA));
  await girarLinksDaValidacao(db, { aplicar: true, rodada: `corrida-contra-${RUN}` });
  const nova = (await db.collection('tickets').doc(OS.CONTRA).get()).data()?.trackingToken;
  const msg = await patch({ trackingToken: nova, publicMessage: 'A5C mensagem com a chave nova' });
  const valida = await patch({ trackingToken: nova, updates: { closureChecklist: { requesterApproved: true } } });
  const docContra = (await db.collection('tickets').doc(OS.CONTRA).get()).data() || {};
  check('contraprova: com a chave nova, a mensagem dá 200 e entra no histórico',
    msg.status === 200 && (docContra.history || []).some(h => h.text === 'A5C mensagem com a chave nova'), `HTTP ${msg.status}`);
  check('contraprova: com a chave nova, a validação dá 200 e a OS vai para "Aguardando pagamento"',
    valida.status === 200 && docContra.status === 'Aguardando pagamento' && docContra.closureChecklist?.requesterApproved === true,
    `HTTP ${valida.status}, status=${docContra.status}`);

  for (const id of Object.values(OS)) await apagar(id);
  const feitas = results.length;
  check(`a suíte fez as ${ESPERADO} verificações esperadas antes desta`, feitas === ESPERADO, `fez ${feitas}`);
  const falhas = results.filter(r => !r.pass).length;
  console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
  return falhas > 0 ? 1 : 0;
}

main()
  .then(async codigo => {
    Query.prototype.get = getOriginal;
    await db.terminate().catch(() => {});
    process.exitCode = codigo;
  })
  .catch(async error => {
    console.error('FALHOU  erro inesperado —', error);
    armado = null;
    for (const id of Object.values(OS)) await apagar(id).catch(() => {});
    Query.prototype.get = getOriginal;
    await db.terminate().catch(() => {});
    process.exitCode = 1;
  });
