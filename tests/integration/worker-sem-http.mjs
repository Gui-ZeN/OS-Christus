/**
 * O WORKER DA OUTBOX NÃO DEPENDE DA URL PÚBLICA (02/12/2026).
 *
 * Ele entregava cada item chamando a PRÓPRIA rota de envio por HTTP — `fetch` para
 * `APP_BASE_URL/api/mail?route=send` com o `CRON_SECRET`. Isso acrescentava três jeitos
 * de falhar que não têm nada a ver com e-mail: URL errada, proteção de deployment da
 * Vercel respondendo uma página de login, e uma invocação a mais por item. Foi a
 * hipótese em aberto dos 213 dead-letter e dos 85 avisos parados.
 *
 * Aqui a URL pública aponta para uma porta morta. Se o worker ainda fizer HTTP, nada
 * sai; chamando o envio no próprio processo, o e-mail sai.
 *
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
process.env.CRON_SECRET = 'segredo-do-cron-de-teste-com-mais-de-32-caracteres';
// Porta 9 (discard): ninguém escuta. É para onde um `fetch` do worker iria.
process.env.APP_BASE_URL = 'http://127.0.0.1:9';
delete process.env.PUBLIC_APP_URL;
delete process.env.VERCEL_URL;

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

let enviados = [];
let gmailRecusa = false;
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        // O formato de erro da API do Gmail: o motivo em `response.data.error`, sem `.message`
        // útil — é o caso que já virou "[object Object]" no dead-letter.
        if (gmailRecusa) throw Object.assign(new Error(''), { response: { data: { error: { message: 'invalid_grant' } } } });
        enviados.push(Buffer.from(String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        return { data: { id: `gmail-worker-${enviados.length}`, threadId: requestBody.threadId || `gthread-worker-${enviados.length}` } };
      },
    },
  },
});

// Qualquer `fetch` para a URL pública é o worker voltando a se chamar por HTTP.
const chamadasParaFora = [];
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (url, init) => {
  if (String(url).startsWith('http://127.0.0.1:9/')) chamadasParaFora.push(String(url));
  return fetchOriginal(url, init);
};

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: mail } = await import('../../api/mail.js');

function chamar(query, token, body) {
  const req = { method: 'POST', query, headers: { authorization: `Bearer ${token}` }, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        try { resolve({ status: res.statusCode, json: JSON.parse(payload) }); }
        catch { resolve({ status: res.statusCode, json: payload }); }
      },
    };
    mail(req, res).catch(reject);
  });
}

const OS = 'OS-99381';
const CHAVE = 'etapa-1700000000000';
const marco = new Date(1_700_000_000_000);

async function limpar() {
  // A fila inteira: o worker processa o que achar, e item de outro teste mudaria a conta.
  for (const d of (await db.collection('emailOutbox').get()).docs) await d.ref.delete();
  const ref = db.collection('tickets').doc(OS);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
  for (const col of ['emailThreads', 'emailEvents']) {
    for (const d of (await db.collection(col).where('ticketId', '==', OS).get()).docs) await d.ref.delete();
  }
  await db.collection('emailThreads').doc(OS).delete().catch(() => {});
}

await limpar();
await db.collection('tickets').doc(OS).set({
  subject: 'Teste do worker sem HTTP', status: 'Em andamento', sede: 'PQL3',
  regionId: 'universidade', siteId: 'pql3', region: 'universidade',
  requester: 'Solicitante Teste', requesterEmail: 'sol@cliente.example',
  trackingToken: 'trk_worker_381', time: Timestamp.fromDate(new Date(Date.now() - 20 * 86_400_000)),
  stageEnteredAt: Timestamp.fromDate(marco), etapaRegistradaEm: Timestamp.fromDate(marco), history: [],
});
// O item exatamente como a transação do PATCH o grava.
await db.collection('emailOutbox').doc(`${OS}__${CHAVE}`).set({
  id: CHAVE, commandKey: CHAVE, type: 'ticket.status.requester', ticketId: OS,
  status: 'pending', attempts: 0, nextAttemptAt: null,
  etapa: 'Em andamento', previousStatus: 'Aguardando Execução', etapaRegistradaEm: marco.getTime(),
  destinatarios: null, ator: { uid: 'u-gestor', role: 'Gestor', label: 'Gestor Teste' },
  createdAt: new Date(), updatedAt: new Date(),
});

const r = await chamar({ route: 'outbox-worker' }, process.env.CRON_SECRET, {});
const item = (await db.collection('emailOutbox').doc(`${OS}__${CHAVE}`).get()).data();

check('o worker responde 200 e conta o envio', r.status === 200 && r.json?.sent === 1 && r.json?.failed === 0, JSON.stringify(r.json).slice(0, 200));
check('o e-mail saiu de fato (MIME para o solicitante)', enviados.length === 1 && /^To: .*sol@cliente\.example/m.test(enviados[0] || ''));
check('o item ficou como enviado', item?.status === 'sent', String(item?.status));
check('nenhuma chamada HTTP para a própria URL', chamadasParaFora.length === 0, chamadasParaFora.join(' '));

// OS apagada depois do enfileiramento: o 404 do envio vira "obsoleto", não falha
// (sonda do auditor; nenhum teste passava pelo despacho real neste caminho).
const FANTASMA = 'OS-99389';
await db.collection('emailOutbox').doc(`${FANTASMA}__${CHAVE}`).set({
  id: CHAVE, commandKey: CHAVE, type: 'ticket.status.requester', ticketId: FANTASMA,
  status: 'pending', attempts: 0, etapa: 'Em andamento', etapaRegistradaEm: marco.getTime(),
  ator: { role: 'Gestor' }, createdAt: new Date(), updatedAt: new Date(),
});
enviados = [];
const rFantasma = await chamar({ route: 'outbox-worker' }, process.env.CRON_SECRET, {});
const fantasma = (await db.collection('emailOutbox').doc(`${FANTASMA}__${CHAVE}`).get()).data();
check('OS apagada: nada sai e o item fecha como obsoleto',
  rFantasma.json?.skipped === 1 && enviados.length === 0 && fantasma?.status === 'dead-letter' && fantasma?.obsolete === true,
  `${JSON.stringify({ skipped: rFantasma.json?.skipped, failed: rFantasma.json?.failed })} ${fantasma?.status}`);
await db.collection('emailOutbox').doc(`${FANTASMA}__${CHAVE}`).delete();

// Gmail recusa: a falha é contada e o motivo fica gravado EM TEXTO no item.
const RECUSA = 'etapa-1700000000001';
await db.collection('tickets').doc(OS).update({ etapaRegistradaEm: Timestamp.fromDate(new Date(1_700_000_000_001)) });
await db.collection('emailOutbox').doc(`${OS}__${RECUSA}`).set({
  id: RECUSA, commandKey: RECUSA, type: 'ticket.status.requester', ticketId: OS,
  status: 'pending', attempts: 0, etapa: 'Em andamento', etapaRegistradaEm: 1_700_000_000_001,
  destinatarios: null, ator: { role: 'Gestor' }, createdAt: new Date(), updatedAt: new Date(),
});
gmailRecusa = true;
const rRecusa = await chamar({ route: 'outbox-worker' }, process.env.CRON_SECRET, {});
gmailRecusa = false;
const recusado = (await db.collection('emailOutbox').doc(`${OS}__${RECUSA}`).get()).data();
check('Gmail recusa: o worker conta a falha', rRecusa.json?.failed === 1, JSON.stringify({ failed: rRecusa.json?.failed, sent: rRecusa.json?.sent }));
// Uma falha real é UMA tentativa. A falha era gravada duas vezes (pelo envio, que já
// tinha reivindicado o item, e de novo pelo worker): o item desistia com 3 falhas, não 6.
check('uma recusa conta uma tentativa, não duas', recusado?.attempts === 1, `attempts=${recusado?.attempts}`);
check('e o motivo fica em texto, não "[object Object]"',
  /invalid_grant/.test(String(recusado?.lastError || '')) && !/object Object/.test(String(recusado?.lastError || '')),
  String(recusado?.lastError));

// Quem chama o worker sem o segredo continua barrado: o despacho em processo não
// abre caminho novo de autorização.
const semSegredo = await chamar({ route: 'outbox-worker' }, 'segredo-errado', {});
check('worker sem o CRON_SECRET é recusado', semSegredo.status === 401 || semSegredo.status === 403, `HTTP ${semSegredo.status}`);

await limpar();
const falhas = results.filter(x => !x.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas ? 1 : 0);
