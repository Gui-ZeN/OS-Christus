/**
 * A CONFIRMAÇÃO PÚBLICA DE NOVA OS NÃO É RELAY (contenção, seguranca 09/12/2026).
 *
 * O ramo público de `route=send` não tem login. Nos 10 minutos depois de criar a OS,
 * um anônimo pedia a confirmação quantas vezes quisesse (15 de 15 saíram na sonda),
 * e cada uma ia, assinada pela caixa corporativa, para o endereço que ele digitou e
 * para as até 60 cópias que ele mesmo gravou no formulário — com os arquivos que ele
 * subiu. Aqui o anônimo tenta de novo, e o que conta é o que SAI no fio (o MIME).
 *
 * Pré-requisitos: emulador (auth 9099 + firestore 8080 + storage 9199).
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= '127.0.0.1:9199';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'triagem@christus.com.br';
process.env.APP_BASE_URL = 'http://localhost:3000';

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// Só o transporte é falso: o MIME é o que `buildRawMessage` produziria de verdade.
const enviados = [];
function lerRaw(raw) {
  const texto = Buffer.from(String(raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const headers = {};
  for (const linha of texto.split('\r\n\r\n')[0].split('\r\n')) {
    const i = linha.indexOf(':');
    if (i > 0) headers[linha.slice(0, i).trim().toLowerCase()] = linha.slice(i + 1).trim();
  }
  return { headers, texto };
}
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        enviados.push(lerRaw(requestBody.raw));
        return { data: { id: `gmail-${enviados.length}`, threadId: requestBody.threadId || `gthread-${enviados.length}` } };
      },
    },
  },
});

initializeApp({ projectId: 'os-christus', storageBucket: 'os-christus.appspot.com' });
const db = getFirestore();
const { default: handler } = await import('../../api/mail.js');

const OS = 'OS-CT01';
const SOLICITANTE = 'solicitante@cliente.local';
const COPIAS = ['vitima1@fora.example', 'vitima2@fora.example', 'vitima3@fora.example'];
const FOTO = `attachments/tickets/abertura/${OS}/foto.jpg`;

function chamar(body) {
  const req = { method: 'POST', query: { route: 'send' }, headers: {}, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        try { resolve({ status: res.statusCode, json: JSON.parse(payload) }); }
        catch { resolve({ status: res.statusCode, json: payload }); }
      },
    };
    handler(req, res).catch(reject);
  });
}

async function limpar() {
  await db.recursiveDelete(db.collection('tickets').doc(OS));
  await db.collection('emailThreads').doc(OS).delete().catch(() => {});
  for (const destino of ['solicitante', 'triagem']) {
    await db.collection('enviosUnicos').doc(`nova-os__${OS.toLowerCase()}__${destino}`).delete().catch(() => {});
  }
}

await limpar();
await getStorage().bucket().file(FOTO).save(Buffer.from('foto da abertura'), { contentType: 'image/jpeg' });
await db.collection('tickets').doc(OS).set({
  id: OS,
  subject: 'Vazamento na recepção',
  requester: 'Solicitante',
  requesterEmail: SOLICITANTE,
  requesterCcEmails: COPIAS,
  trackingToken: 'trk-da-os',
  status: 'Nova OS',
  sede: 'PQL3',
  region: 'Universidade',
  attachments: [{ path: FOTO, name: 'foto.jpg', contentType: 'image/jpeg' }],
  createdAt: new Date(),
});

// ── 1. o anônimo pede a confirmação ao solicitante cinco vezes, forjando o resto ──
const pedido = {
  ticketId: OS,
  toEmail: SOLICITANTE,
  trigger: 'EMAIL-NOVA-OS',
  trackingToken: 'forjado-pelo-cliente',
  ccEmail: 'intruso@fora.example',
  html: '<a href="https://phish.example">clique</a>',
};
const respostas = [];
for (let i = 0; i < 5; i += 1) respostas.push(await chamar(pedido));

check('as cinco chamadas respondem 200 (a aba legítima não vê erro)', respostas.every(r => r.status === 200), respostas.map(r => r.status).join(','));
check('só a primeira envia; as outras dizem "ja-enviado"',
  respostas.slice(1).every(r => r.json?.skipped === 'ja-enviado'), JSON.stringify(respostas.map(r => r.json?.skipped ?? 'enviou')));
const aoSolicitante = enviados.filter(e => (e.headers.to || '').includes(SOLICITANTE));
check('exatamente UM e-mail ao solicitante', aoSolicitante.length === 1, `saíram ${aoSolicitante.length}`);

const confirmacao = aoSolicitante[0] || { headers: {}, texto: '' };
const cc = confirmacao.headers.cc || '';
check('nenhuma das cópias gravadas pelo formulário vai em Cc', COPIAS.every(c => !cc.includes(c)), `Cc: ${cc || '(vazio)'}`);
check('o Cc pedido pelo anônimo também não vai', !cc.includes('intruso@fora.example') && !(confirmacao.headers.bcc || ''));
check('o token do cabeçalho é o da OS, não o forjado',
  confirmacao.headers['x-os-tracking-token'] === 'trk-da-os', confirmacao.headers['x-os-tracking-token']);
check('o html do anônimo não vai no corpo', !confirmacao.texto.includes('phish.example'));
check('a confirmação ao solicitante sai SEM anexo', !/content-disposition:\s*attachment/i.test(confirmacao.texto));

// ── 2. a cópia de triagem: uma vez, e com a foto da abertura ──
for (let i = 0; i < 5; i += 1) await chamar({ ticketId: OS, trigger: 'EMAIL-NOVA-OS', internalCopy: true });
const aTriagem = enviados.filter(e => (e.headers.to || '').includes('triagem@christus.com.br'));
check('exatamente UMA cópia de triagem', aTriagem.length === 1, `saíram ${aTriagem.length}`);
check('a cópia de triagem leva a foto da abertura',
  /content-disposition:\s*attachment[^\r\n]*foto\.jpg/i.test(aTriagem[0]?.texto || '') || /filename="?foto\.jpg/i.test(aTriagem[0]?.texto || ''));
check('nada além desses dois e-mails saiu', enviados.length === 2, `total ${enviados.length}`);

// ── 3. continua fechado para o que já era fechado ──
const outroDestino = await chamar({ ...pedido, toEmail: 'vitima1@fora.example' });
check('confirmação para endereço que não é o solicitante: recusa sem login (4xx)',
  outroDestino.status >= 400 && outroDestino.status < 500, String(outroDestino.status));
check('e não envia nada', enviados.length === 2);

// ── 4. o caminho livre só para a equipe (trava de 02/12, trazida aqui) ──
async function enviarLogado(email, ticketId) {
  const login = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }),
    }
  ).then(r => r.json());
  return new Promise((resolve, reject) => {
    const req = {
      method: 'POST',
      query: { route: 'send' },
      headers: { authorization: `Bearer ${login.idToken}` },
      body: { ticketId, toEmail: 'alvo@fora.example', subject: 'oi', html: '<p>texto livre</p>' },
    };
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) { resolve({ status: res.statusCode, json: JSON.parse(payload) }); },
    };
    handler(req, res).catch(reject);
  });
}

// ⚠️ Uma OS DA SEDE DELE (a OS-0007 do seed é da PE, como o usuario.pe): numa OS de
// fora, quem recusa é o território, e o teste passaria sem a trava de papel existir.
const doUsuario = await enviarLogado('usuario.pe@test.local', 'OS-0007');
check('Usuario logado, numa OS da sede dele, mandando destinatário e html livres: 403 pelo PAPEL',
  doUsuario.status === 403 && doUsuario.json?.error === 'Permissão insuficiente.', `HTTP ${doUsuario.status} ${doUsuario.json?.error}`);
check('e nada sai', enviados.length === 2, `total ${enviados.length}`);

// ⚠️ O DIRETOR CONTINUA ENVIANDO. No publicado o papel existe e responde no modo
// Diretoria por esta rota; a aposentadoria dele (1566b7a) não foi publicada. A trava
// copiada da HEAD local o barrava, e nenhum teste reclamava (seguranca, 09/12).
const doDiretor = await enviarLogado('diretor.e2e@test.local', 'OS-0001');
check('Diretor, numa OS do território dele, continua enviando (200)', doDiretor.status === 200, `HTTP ${doDiretor.status} ${doDiretor.json?.error || ''}`);
check('e o e-mail dele sai', enviados.length === 3, `total ${enviados.length}`);

await limpar();
await getStorage().bucket().file(FOTO).delete().catch(() => {});

const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} checks`);
process.exit(falhas ? 1 : 0);
