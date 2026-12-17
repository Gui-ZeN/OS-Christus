/**
 * A RECUSA SEM CADASTRO LEVA O E-MAIL DE QUEM CHAMOU (17/12/2026) — e por isso não
 * pode ir parar em `emailEvents` (TTL de 90 dias) nem no log do servidor.
 *
 * `resolveAuthenticatedUser` passou a responder "Você entrou como <e-mail>, que não está
 * cadastrado no Serv3…". O texto volta para a própria pessoa (é o e-mail do token dela).
 * O risco era o caminho de volta: os `catch` das rotas de e-mail gravavam
 * `error.message` em `emailEvents` ou imprimiam o erro inteiro no console (seguranca,
 * R1). Aqui cada uma dessas rotas é chamada com o token de uma conta Google SEM
 * cadastro, como um navegador, com os segredos de produção configurados — e o teste
 * confere o EFEITO: 403 com a frase, nenhum `emailEvents` novo com o e-mail, nenhuma
 * linha de console com o e-mail.
 *
 * Pré-requisito: emulador (auth + firestore). Não precisa de `dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
// Como em produção: com os segredos configurados, a chamada de navegador com bearer que
// não é segredo cai no erro do `requireUserWithRoles` (mail.js, `authorizeGmailAutomation`).
process.env.CRON_SECRET = 'segredo-do-cron-de-teste';
process.env.GMAIL_SYNC_SECRET = 'segredo-do-sync-de-teste';
process.env.GMAIL_PUSH_SECRET = 'segredo-do-push-de-teste';

import { format } from 'node:util';

const linhasDoConsole = [];
for (const metodo of ['log', 'info', 'warn', 'error', 'debug']) {
  const original = console[metodo].bind(console);
  console[metodo] = (...args) => {
    linhasDoConsole.push(format(...args));
    original(...args);
  };
}

const { initializeApp } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: mail } = await import('../../api/mail.js');

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const AUTH_URL = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const RODADA = Date.now().toString(36);
const email = `sem.cadastro.${RODADA}@gmail.teste`;
const r = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake-api-key`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    postBody: `id_token=${encodeURIComponent(JSON.stringify({ sub: `sub-${RODADA}`, email, email_verified: true }))}&providerId=google.com`,
    requestUri: 'http://localhost',
    returnSecureToken: true,
  }),
});
const { idToken } = await r.json();
check('sanidade: o emulador entregou o token da conta Google sem cadastro', Boolean(idToken));

function chamar(route) {
  const req = {
    method: 'POST',
    query: { route },
    headers: {
      authorization: `Bearer ${idToken}`,
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0',
      'content-type': 'application/json',
    },
    body: {},
  };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = null;
        try { json = JSON.parse(payload); } catch { /* fica o texto */ }
        resolve({ status: res.statusCode, json });
      },
    };
    mail(req, res).catch(reject);
  });
}

const FRASE = `Você entrou como ${email}, que não tem acesso liberado no Serv3. Entre com o e-mail cadastrado ou peça o cadastro ao administrador.`;
const ROTAS = [
  'agenda-sedes', 'checagem-visitas', 'revisao-semanal', 'resumo-operacao', 'rain-alert', 'outbox-worker',
  'gmail-sync', 'reprocess-inbound', 'gmail-watch', 'gmail-push',
];

const inicio = new Date();
for (const rota of ROTAS) {
  const antesDoConsole = linhasDoConsole.length;
  const resp = await chamar(rota);
  const novas = linhasDoConsole.slice(antesDoConsole).filter(l => l.includes(email));
  check(`${rota}: 403 com a frase (o e-mail é o do token dela)`, resp.status === 403 && resp.json?.error === FRASE, `HTTP ${resp.status} ${JSON.stringify(resp.json)}`);
  check(`${rota}: nenhuma linha de console com o e-mail`, novas.length === 0, novas.join(' | ').slice(0, 300));
}

// A busca não filtra por tipo: qualquer evento gravado nesta rodada que cite o e-mail reprova.
const eventos = await db.collection('emailEvents').where('createdAt', '>=', inicio).get();
const comEmail = eventos.docs.filter(d => JSON.stringify(d.data()).includes(email));
check('nenhum emailEvents desta rodada com o e-mail de quem foi recusado', comEmail.length === 0,
  comEmail.map(d => `${d.data().action || d.data().type}: ${d.data().error}`).join(' | ').slice(0, 400));

const falhas = results.filter(x => !x.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas > 0 ? 1 : 0);
