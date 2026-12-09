/**
 * NOVA OS PELA FILA (F2.2b-2, 09/12/2026).
 *
 * A OS do formulário nasce com os seus dois e-mails na fila — a confirmação ao
 * solicitante e a cópia à triagem — no mesmo lote, e o próprio POST os entrega. Aqui:
 * os dois saem na criação; a aba antiga que ainda pede por route=send não manda nada;
 * uma falha do Gmail deixa a OS criada e o worker entrega depois, mesmo passada a
 * janela de 10 min do caminho público; mais de 10 interessados é recusado; a
 * duplicação do painel não avisa ninguém. O CONTEÚDO dos e-mails é o do teste de ouro
 * (ouro-confirmacao-de-nova-os.mjs) — aqui conta quem recebe, quantos e quando.
 *
 * Pré-requisitos: emulador (auth + firestore + storage) e `npm run dev:seed`.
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
process.env.CRON_SECRET = 'segredo-do-cron-de-teste-com-mais-de-32-caracteres';

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// ── Gmail falso, com um interruptor de falha ──────────────────────────────────
const enviados = [];
let falharProximos = 0;
let atrasoMs = 0;
const paraDe = raw => (/\r\nTo: ([^\r\n]*)/.exec(raw) || [])[1] || '';
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        if (atrasoMs) await new Promise(r => setTimeout(r, atrasoMs));
        if (falharProximos > 0) {
          falharProximos -= 1;
          throw Object.assign(new Error('Gmail fora do ar (teste)'), { code: 503 });
        }
        const raw = Buffer.from(String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
        enviados.push({ to: paraDe(`\r\n${raw}`), raw });
        return { data: { id: `gmail-${enviados.length}`, threadId: requestBody.threadId || `gthread-${enviados.length}` } };
      },
    },
  },
});

initializeApp({ projectId: 'os-christus', storageBucket: 'os-christus.appspot.com' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
const { default: mail } = await import('../../api/mail.js');
const { recomputeOperationalAttention } = await import('../../api/_lib/operationalAttention.js');

function chamar(handler, { route, headers = {}, body, ip = '198.51.100.10' }) {
  const req = { method: 'POST', query: route ? { route } : {}, headers: { 'x-forwarded-for': ip, ...headers }, body };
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

let contadorDeIp = 20;
function criar(extra = {}) {
  // Um IP por criação: o limite do formulário (5 a cada 10 min por IP) não é o assunto.
  contadorDeIp += 1;
  return chamar(tickets, {
    ip: `198.51.100.${contadorDeIp}`,
    headers: { 'content-type': 'application/json' },
    body: { ticket: {
      subject: 'Lâmpada queimada no corredor',
      requester: 'Pedro Solicitante',
      requesterEmail: 'pedro@cliente.example',
      requesterCcEmails: ['chefe@cliente.example'],
      regionId: 'universidade',
      siteId: 'pql3',
      sector: 'Bloco A',
      location: 'Corredor',
      history: [{ type: 'customer', text: 'A lâmpada do corredor queimou.' }],
      ...extra,
    } },
  });
}

const itemDa = (id, chave) => db.collection('emailOutbox').doc(`${id}__${chave}`).get().then(s => s.data() || null);

// A entrega roda DEPOIS da resposta (`waitUntil`; fora da Vercel, uma promessa solta):
// espera os dois itens saírem de pendente/em envio, ou desiste em 20 s.
async function esperarFila(id) {
  const limite = Date.now() + 20_000;
  for (;;) {
    const itens = await Promise.all(['nova-os-solicitante', 'nova-os-triagem'].map(c => itemDa(id, c)));
    if (itens.every(i => i && !['pending', 'processing'].includes(i.status))) return itens;
    if (Date.now() > limite) return itens;
    await new Promise(r => setTimeout(r, 100));
  }
}

async function login(email) {
  const r = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) }
  ).then(x => x.json());
  return r.idToken;
}

// ── 1. criar: os dois saem na resposta, na ordem, e os itens fecham ────────────
const criada = await criar();
const os1 = criada.json?.ticket;
await esperarFila(os1?.id);
check('a criação responde 200 com a OS', criada.status === 200 && Boolean(os1?.id), `HTTP ${criada.status}`);
check('saíram dois e-mails a partir da criação, sem ninguém pedir', enviados.length === 2, `saíram ${enviados.length}`);
check('primeiro a confirmação ao solicitante, depois a triagem',
  enviados[0]?.to === 'pedro@cliente.example' && enviados[1]?.to === 'triagem@christus.com.br',
  enviados.map(e => e.to).join(' → '));
const sol1 = await itemDa(os1.id, 'nova-os-solicitante');
const tri1 = await itemDa(os1.id, 'nova-os-triagem');
check('os dois itens existem na fila, do tipo certo',
  sol1?.type === 'ticket.created.requester' && tri1?.type === 'ticket.created.triage');
check('e estão fechados como enviados, numa tentativa só',
  sol1?.status === 'sent' && tri1?.status === 'sent' && sol1?.attempts === 1 && tri1?.attempts === 1,
  `${sol1?.status}/${sol1?.attempts} ${tri1?.status}/${tri1?.attempts}`);

// ── 2. a aba antiga ainda pede pelo caminho público: nada sai ──────────────────
const antes = enviados.length;
const legadoSol = await chamar(mail, { route: 'send', body: { ticketId: os1.id, toEmail: 'pedro@cliente.example', trigger: 'EMAIL-NOVA-OS' } });
const legadoTri = await chamar(mail, { route: 'send', body: { ticketId: os1.id, trigger: 'EMAIL-NOVA-OS', internalCopy: true, skipThread: true } });
check('o pedido da aba antiga responde 200 "na-fila" (a tela velha não vê erro)',
  legadoSol.status === 200 && legadoSol.json?.skipped === 'na-fila' && legadoTri.json?.skipped === 'na-fila',
  `${legadoSol.status} ${legadoSol.json?.skipped} / ${legadoTri.status} ${legadoTri.json?.skipped}`);
check('e não sai e-mail nenhum a mais', enviados.length === antes, `saíram ${enviados.length - antes}`);

// ── 3. anônimo não pede a entrega de um item da fila ───────────────────────────
const anonimo = await chamar(mail, { route: 'send', body: { ticketId: os1.id, outboxKey: 'nova-os-solicitante' } });
check('anônimo pedindo a entrega de um item da fila: recusado', anonimo.status === 401 || anonimo.status === 403, `HTTP ${anonimo.status}`);

// ── 4. o Gmail falha na criação: a OS existe e o worker entrega depois ─────────
falharProximos = 2;
const antesDaFalha = enviados.length;
const comFalha = await criar({ subject: 'Tomada sem energia' });
const os2 = comFalha.json?.ticket;
await esperarFila(os2?.id);
check('com o Gmail fora, a criação ainda responde 200', comFalha.status === 200 && Boolean(os2?.id), `HTTP ${comFalha.status}`);
check('a OS foi gravada', (await db.collection('tickets').doc(os2.id).get()).exists);
const sol2 = await itemDa(os2.id, 'nova-os-solicitante');
const tri2 = await itemDa(os2.id, 'nova-os-triagem');
check('os dois itens ficam na fila como falhos, para nova tentativa',
  sol2?.status === 'failed' && tri2?.status === 'failed', `${sol2?.status} ${tri2?.status}`);
check('nada saiu', enviados.length === antesDaFalha);

// Uma hora depois: passou a janela de 10 min do caminho público, e o atraso venceu.
const umaHoraAtras = new Date(Date.now() - 60 * 60 * 1000);
await db.collection('tickets').doc(os2.id).update({ createdAt: umaHoraAtras });
for (const chave of ['nova-os-solicitante', 'nova-os-triagem']) {
  await db.collection('emailOutbox').doc(`${os2.id}__${chave}`).update({ nextAttemptAt: umaHoraAtras });
}
// Enquanto o e-mail não saía, o solicitante respondeu por e-mail (a mensagem pela página
// de acompanhamento não carimba `lastInboundAt` — defeito antigo, anotado para a F2.2b-1).
const mensagemNova = new Date(Date.now() - 30 * 60 * 1000);
await db.collection('tickets').doc(os2.id).update({ lastInboundAt: mensagemNova, lastInboundMessageId: 'publico-depois-da-criacao' });
await recomputeOperationalAttention(db, os2.id);
check('a mensagem nova abre a atenção "revisar mensagem"',
  (await db.collection('tickets').doc(os2.id).get()).data()?.operationalAttention?.kind === 'revisar-mensagem');
const worker = await chamar(mail, { route: 'outbox-worker', headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, body: {} });
const depoisDoWorker = enviados.slice(antesDaFalha);
check('o worker responde 200', worker.status === 200, `HTTP ${worker.status} ${JSON.stringify(worker.json).slice(0, 120)}`);
check('e entrega os dois, uma hora depois da criação',
  depoisDoWorker.some(e => e.to === 'pedro@cliente.example') && depoisDoWorker.some(e => e.to === 'triagem@christus.com.br'),
  depoisDoWorker.map(e => e.to).join(', ') || '(nada)');
check('um de cada, sem repetir', depoisDoWorker.length === 2, `saíram ${depoisDoWorker.length}`);
// O CONTEÚDO da entrega atrasada (auditor, R1): sem o desvio da janela de 10 min ela
// caía no envio comum — com os interessados em Cc, assunto genérico e sem o token.
const atrasada = depoisDoWorker.find(e => e.to === 'pedro@cliente.example')?.raw || '';
function cabecalho(nome) {
  for (const linha of atrasada.split('\r\n\r\n')[0].split('\r\n')) {
    const i = linha.indexOf(':');
    if (i > 0 && linha.slice(0, i).trim().toLowerCase() === nome.toLowerCase()) return linha.slice(i + 1).trim();
  }
  return '';
}
const assuntoAtrasado = (() => {
  const bruto = cabecalho('Subject');
  const b64 = /=\?UTF-8\?B\?([^?]*)\?=/.exec(bruto);
  return b64 ? Buffer.from(b64[1], 'base64').toString('utf8') : bruto;
})();
check('a confirmação atrasada vai sem os interessados em Cc', !cabecalho('Cc').includes('chefe@cliente.example'), `Cc: ${cabecalho('Cc') || '(vazio)'}`);
check('com o assunto da OS e a sede, não o genérico', assuntoAtrasado === `${os2.id} - PQL3 - Tomada sem energia`, assuntoAtrasado);
check('e com o token da OS no cabeçalho', cabecalho('X-OS-Tracking-Token') === os2.trackingToken, cabecalho('X-OS-Tracking-Token'));
const osDepois = (await db.collection('tickets').doc(os2.id).get()).data();
check('e não fecha a mensagem que o solicitante mandou enquanto esperava (auditor, R2)',
  !osDepois.lastOutboundAt && osDepois.operationalAttention?.kind === 'revisar-mensagem',
  `lastOutboundAt=${osDepois.lastOutboundAt ? 'carimbado' : 'não'} atenção=${osDepois.operationalAttention?.kind}`);
const sol2b = await itemDa(os2.id, 'nova-os-solicitante');
check('o item fecha como enviado na 2ª tentativa', sol2b?.status === 'sent' && sol2b?.attempts === 2, `${sol2b?.status}/${sol2b?.attempts}`);

// ── 5. o teto de interessados ──────────────────────────────────────────────────
const onze = Array.from({ length: 11 }, (_, i) => `interessado${i}@cliente.example`);
const antesDoTeto = enviados.length;
const comOnze = await criar({ subject: 'Teto de interessados (11)', requesterCcEmails: onze });
check('11 interessados: recusado com 400', comOnze.status === 400, `HTTP ${comOnze.status} ${comOnze.json?.error || ''}`);
const gravadas = await db.collection('tickets').where('subject', '==', 'Teto de interessados (11)').get();
check('e nenhuma OS nasce', gravadas.empty, `${gravadas.size} gravada(s)`);
check('nem e-mail', enviados.length === antesDoTeto);
const comDez = await criar({ subject: 'Teto de interessados (10)', requesterCcEmails: onze.slice(0, 10) });
await esperarFila(comDez.json?.ticket?.id);
check('10 interessados: aceito', comDez.status === 200, `HTTP ${comDez.status} ${comDez.json?.error || ''}`);

// ── 6. a duplicação do painel não avisa ninguém (nunca avisou) ────────────────
const tokenDoGestor = await login('gestor.e2e@test.local');
const antesDaDuplicata = enviados.length;
const duplicata = await chamar(tickets, {
  ip: '198.51.100.250',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenDoGestor}` },
  body: { ticket: { duplicateFromTicketId: 'OS-0001' } },
});
const os3 = duplicata.json?.ticket;
check('a duplicação pelo Gestor responde 200', duplicata.status === 200 && Boolean(os3?.id), `HTTP ${duplicata.status} ${duplicata.json?.error || ''}`);
check('e não enfileira nem manda e-mail de nova OS',
  !(await itemDa(os3?.id, 'nova-os-solicitante')) && !(await itemDa(os3?.id, 'nova-os-triagem')) && enviados.length === antesDaDuplicata,
  `saíram ${enviados.length - antesDaDuplicata}`);

// ── 7. Gmail lento: quem abre a OS não espera o e-mail (seguranca, achado 1) ────
// Até aqui o POST esperava os dois envios; com o Gmail lento passava dos 60 s da função,
// o formulário mostrava erro com a OS já gravada, e quem abriu reenviava (OS duplicada).
atrasoMs = 5_000;
const antesDoLento = enviados.length;
const inicio = Date.now();
const lenta = await criar({ subject: 'Gmail lento' });
const levou = Date.now() - inicio;
const os4 = lenta.json?.ticket;
check('com o Gmail lento (5 s por envio), a criação responde 200 em menos de 3 s',
  lenta.status === 200 && Boolean(os4?.id) && levou < 3_000, `HTTP ${lenta.status} em ${levou} ms`);
check('e nesse momento nada saiu ainda (a entrega vem depois da resposta)', enviados.length === antesDoLento);
await esperarFila(os4?.id);
atrasoMs = 0;
const doLento = enviados.slice(antesDoLento);
check('depois saem os dois, um de cada, sem worker',
  doLento.filter(e => e.to === 'pedro@cliente.example').length === 1 &&
  doLento.filter(e => e.to === 'triagem@christus.com.br').length === 1,
  doLento.map(e => e.to).join(', ') || '(nada)');

const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} checks`);
process.exit(falhas ? 1 : 0);
