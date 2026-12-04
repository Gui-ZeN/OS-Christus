/**
 * O E-MAIL DE ENCERRAMENTO LEVA SÓ O LINK DA AVALIAÇÃO (01/12/2026).
 *
 * Ele vai para a lista que quem encerra escolhe — às vezes não é o solicitante. O link de
 * acompanhamento abre a OS inteira, então não pode sair em lugar nenhum deste e-mail: nem
 * no botão, nem em `{{tracking.url}}`, nem no html que o cliente mandar, nem no cabeçalho
 * `X-OS-Tracking-Token`. Casos do `seguranca` (P0-6 a P0-11).
 *
 * O transporte do Gmail é falso; `buildRawMessage` é o de verdade, e o MIME lido aqui é
 * o que sairia.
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
process.env.APP_BASE_URL = 'https://serv3.teste';

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

let enviados = [];
let contador = 0;
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        contador += 1;
        enviados.push(Buffer.from(String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        return { data: { id: `gmail-aval-${contador}`, threadId: requestBody.threadId || `gthread-aval-${contador}` } };
      },
    },
  },
});

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: handler } = await import('../../api/mail.js');

function enviar(token, body) {
  const req = { method: 'POST', query: { route: 'send' }, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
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

async function login(email) {
  const r = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) }
  );
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const OS = {
  ENCERRADA: ['OS-99181', 'trk_link_email_a', 'Encerrada', 'PQL3', 'universidade', 'pql3'],
  ABERTA: ['OS-99182', 'trk_link_email_b', 'Em andamento', 'PQL3', 'universidade', 'pql3'],
  OUTRA_REGIAO: ['OS-99183', 'trk_link_email_c', 'Encerrada', 'SUL3', 'regiao-sul', 'sul3'],
  DIRETOR: ['OS-99184', 'trk_link_email_d', 'Encerrada', 'PQL3', 'universidade', 'pql3'],
};
const ler = async id => (await db.collection('tickets').doc(id).get()).data();

async function limpar() {
  for (const [id] of Object.values(OS)) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
    for (const col of ['emailThreads', 'emailEvents', 'emailOutbox', 'auditLogs']) {
      for (const d of (await db.collection(col).where('ticketId', '==', id).get()).docs) await d.ref.delete();
    }
    await db.collection('emailThreads').doc(id).delete().catch(() => {});
  }
}

await limpar();
for (const [id, trk, status, sede, regionId, siteId] of Object.values(OS)) {
  await db.collection('tickets').doc(id).set({
    subject: 'Teste do link de avaliação', status, sede, regionId, siteId, region: regionId,
    requester: 'Solicitante Teste', requesterEmail: 'solicitante@exemplo.example',
    trackingToken: trk, time: dias(-20), stageEnteredAt: dias(-1),
    ...(status === 'Encerrada' ? { closedAt: dias(-1), closedRegisteredAt: dias(-1) } : {}),
    ...(id === OS.DIRETOR[0] ? { directorEmails: ['diretor.e2e@test.local'] } : {}),
    history: [],
  });
}

// O que o cliente manda hoje, e o que um cliente adulterado poderia mandar.
const corpoMalicioso = (id, trk) => ({
  ticketId: id,
  trackingToken: trk,
  toEmail: 'alguem.de.fora@exemplo.example',
  ccEmail: '',
  overrideConversationCopies: true,
  trigger: 'EMAIL-OS-ENCERRADA',
  html: `<a href="https://serv3.teste/?tracking=${trk}">abrir a OS</a>`,
  text: `https://serv3.teste/?tracking=${trk}`,
  variables: { tracking: { url: `https://serv3.teste/?tracking=${trk}` } },
  templateData: { ctaUrl: `https://serv3.teste/?tracking=${trk}`, ctaLabel: 'Acompanhar', title: 'Obra concluída' },
});

const admin = await login('admin@test.local');
const gestor = await login('gestor.e2e@test.local');
const diretor = await login('diretor.e2e@test.local');

// ── Gestor da sede encerra e manda: só o link de avaliação
enviados = [];
let r = await enviar(gestor, corpoMalicioso(OS.ENCERRADA[0], OS.ENCERRADA[1]));
const tokenGerado = (await ler(OS.ENCERRADA[0])).avaliacaoToken;
const mime = enviados.join('\n');
check('o envio do Gestor da sede sai', r.status === 200 && enviados.length === 1, `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 120)}`);
check('o link de avaliação nasce na OS', /^aval_[0-9a-f]{32}$/.test(String(tokenGerado)));
check('o e-mail leva o link de avaliação', mime.includes(`https://serv3.teste/?avaliar=${tokenGerado}`));
const partes = mime.split(/Content-Type: /);
const textoPuro = partes.find(p => p.startsWith('text/plain')) || '';
check('a parte de texto puro também leva o link', textoPuro.includes(`?avaliar=${tokenGerado}`), textoPuro.slice(0, 80).replace(/\s+/g, ' '));
check('o e-mail NÃO leva o link de acompanhamento (botão, html, texto ou variável)', !mime.includes('?tracking=') && !mime.includes(OS.ENCERRADA[1]));
check('nem o cabeçalho X-OS-Tracking-Token', !/X-OS-Tracking-Token/i.test(mime));
const conversa = JSON.stringify((await db.collection('emailThreads').doc(OS.ENCERRADA[0]).collection('messages').get()).docs.map(d => d.data()));
check('o registro da conversa também não guarda o token de acompanhamento', !conversa.includes(OS.ENCERRADA[1]));

// ── Mesmo link nos envios seguintes (dois destinatários, dois envios)
enviados = [];
r = await enviar(admin, corpoMalicioso(OS.ENCERRADA[0], OS.ENCERRADA[1]));
check('o segundo envio usa o MESMO link', r.status === 200 && enviados.join('').includes(`?avaliar=${tokenGerado}`) && (await ler(OS.ENCERRADA[0])).avaliacaoToken === tokenGerado);

// ── Diretor não gera o link
enviados = [];
r = await enviar(diretor, corpoMalicioso(OS.DIRETOR[0], OS.DIRETOR[1]));
// 04/12/2026: o papel foi aposentado — a recusa agora é na autenticação.
check('Diretor (papel aposentado): 403 e o link não nasce', r.status === 403 && !(await ler(OS.DIRETOR[0])).avaliacaoToken, `HTTP ${r.status}`);
check('Diretor: o e-mail (se sair) não leva link de avaliação nem de acompanhamento', !enviados.join('').includes('?avaliar=') && !enviados.join('').includes('?tracking='));

// ── Gestor de outra região não envia
enviados = [];
r = await enviar(gestor, corpoMalicioso(OS.OUTRA_REGIAO[0], OS.OUTRA_REGIAO[1]));
check('Gestor de outra região: 403 e nenhum link', r.status === 403 && !(await ler(OS.OUTRA_REGIAO[0])).avaliacaoToken && enviados.length === 0, `HTTP ${r.status}`);

// ── Sem login não envia
// (a rota responde 400 a qualquer falha, inclusive a de login — comportamento antigo dela)
await db.collection('tickets').doc(OS.DIRETOR[0]).update({ avaliacaoToken: null });
enviados = [];
r = await enviar(null, corpoMalicioso(OS.DIRETOR[0], OS.DIRETOR[1]));
check('sem login: recusado, nada sai e nenhum link nasce', r.status >= 400 && enviados.length === 0 && !(await ler(OS.DIRETOR[0])).avaliacaoToken, `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 80)}`);

// ── OS aberta: nenhum link
enviados = [];
r = await enviar(admin, corpoMalicioso(OS.ABERTA[0], OS.ABERTA[1]));
check('OS aberta: o link não nasce', !(await ler(OS.ABERTA[0])).avaliacaoToken, `HTTP ${r.status}`);
check('OS aberta: o e-mail não leva link nenhum', !enviados.join('').includes('?avaliar=') && !enviados.join('').includes('?tracking='));

// ── Outro gatilho não é afetado
enviados = [];
r = await enviar(admin, {
  ticketId: OS.ABERTA[0],
  trackingToken: OS.ABERTA[1],
  toEmail: 'solicitante@exemplo.example',
  trigger: 'EMAIL-NOVA-MENSAGEM',
  templateData: { ctaUrl: `https://serv3.teste/?tracking=${OS.ABERTA[1]}`, ctaLabel: 'Ver mensagem' },
});
check('outro gatilho mantém o link de acompanhamento', r.status === 200 && enviados.join('').includes(`?tracking=${OS.ABERTA[1]}`), `HTTP ${r.status}`);

// ── Gatilho com espaço sobrando: a trava vale igual
enviados = [];
r = await enviar(admin, { ...corpoMalicioso(OS.ENCERRADA[0], OS.ENCERRADA[1]), trigger: 'EMAIL-OS-ENCERRADA ' });
check('gatilho com espaço sobrando também não leva o acompanhamento', r.status === 200 && !enviados.join('').includes('?tracking=') && !/X-OS-Tracking-Token/i.test(enviados.join('')), `HTTP ${r.status}`);
enviados = [];
r = await enviar(admin, { ...corpoMalicioso(OS.ENCERRADA[0], OS.ENCERRADA[1]), templateData: { useBodyOnly: true, bodyText: `https://serv3.teste/?tracking=${OS.ENCERRADA[1]}` } });
check('corpo (bodyText/useBodyOnly) do cliente não vale no encerramento', r.status === 200 && !enviados.join('').includes('?tracking='), `HTTP ${r.status}`);

// ── Endereço-base que não é https: sem link
process.env.APP_BASE_URL = 'http://serv3.teste';
await db.collection('tickets').doc(OS.ENCERRADA[0]).update({ avaliacaoToken: null });
enviados = [];
r = await enviar(admin, corpoMalicioso(OS.ENCERRADA[0], OS.ENCERRADA[1]));
check('endereço-base sem https: o e-mail sai sem link de avaliação', !enviados.join('').includes('?avaliar=') && !enviados.join('').includes('?tracking='), `HTTP ${r.status}`);
process.env.APP_BASE_URL = 'https://serv3.teste';

await limpar();
const falhas = results.filter(x => !x.pass).length;
console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
process.exit(falhas ? 1 : 0);
