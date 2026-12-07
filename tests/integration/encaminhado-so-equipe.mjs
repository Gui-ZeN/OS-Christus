/**
 * O CORPO DE UM E-MAIL ENCAMINHADO É SÓ DA EQUIPE (decisão do dono, 04/12/2026).
 *
 * Quem encaminha entrega a conversa de outras pessoas, e ela saía como `customer`
 * público na página de acompanhamento — um link que se repassa.
 *
 * ⚠️ O EFEITO É MEDIDO NA ROTA PÚBLICA (`/api/tickets?tracking=`), não no campo: o
 * histórico mora no array e na subcoleção, e a rota lê a subcoleção. Cada sentinela
 * "ENC" tem que SUMIR da página; cada sentinela "NORMAL" tem que CONTINUAR nela —
 * esconder tudo passaria na metade de cima e quebraria o que o solicitante vê.
 *
 *  A. Recebimento: OS nascida de encaminhamento (Gmail e Outlook) e respostas
 *     anexadas à OS, do próprio solicitante.
 *  B. Cura do que já foi gravado (`encaminhado-so-equipe.mjs`), incluindo a `c1` da
 *     OS aberta pelo formulário, que NÃO é do encaminhamento e fica.
 *  C. A recuperação de histórico (reprocess-inbound) não republica.
 *
 * Pré-requisitos: emulador + `npm run dev:seed` + API na 3001 (o `test:integration:ci`
 * sobe tudo).
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'os@christus.com.br';
process.env.GMAIL_SYNC_SECRET = 'segredo-de-teste';
process.env.APP_BASE_URL = 'http://localhost:3000';

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

let caixaDeEntrada = [];
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async () => ({ data: { id: 'ignorado', threadId: 'ignorado' } }),
      list: async () => ({ data: { messages: caixaDeEntrada.map(m => ({ id: m.id })) } }),
      get: async ({ id }) => {
        const m = caixaDeEntrada.find(x => x.id === id);
        if (!m) throw new Error(`mensagem ${id} inexistente`);
        return { data: m };
      },
      attachments: { get: async () => ({ data: { data: '' } }) },
    },
  },
});

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: handler } = await import('../../api/mail.js');
const { appendTicketHistory } = await import('../../api/_lib/tickets.js');
const { extractInboundMessageBody } = await import('../../api/_lib/inboundBody.js');
const { buildInboundHistoryId } = await import('../../api/_lib/emailThreading.js');

const API = 'http://127.0.0.1:3001';
const EMAIL = 'beltrana.enc@cliente.local';
const PESSOA = `Beltrana <${EMAIL}>`;

function chamar(route, { body = {}, token = null } = {}) {
  const req = { method: 'POST', query: { route }, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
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

const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function mensagem(n, { thread, assunto, corpo }) {
  return {
    id: `g-enc-${n}`,
    threadId: thread,
    historyId: String(n),
    labelIds: ['INBOX'],
    internalDate: String(Date.now() + n),
    payload: {
      headers: [
        { name: 'From', value: PESSOA },
        { name: 'To', value: 'os@christus.com.br' },
        { name: 'Subject', value: assunto },
        { name: 'Message-Id', value: `<enc-${n}@cliente.local>` },
      ],
      mimeType: 'text/plain',
      body: { data: b64url(corpo) },
    },
  };
}

const gmail = (prefacio, sentinela) => [prefacio, '', '---------- Forwarded message ---------',
  'De: Fulano Terceiro <fulano@terceiro.local>', 'Date: qua., 3 de dez. de 2026', 'Subject: Portão', '',
  `${sentinela} o valor aprovado pela direção foi R$ 3.500,00.`].join('\n');
// Outlook: sem marcador, só o bloco De:/Enviado: — quem diz que é encaminhamento é o assunto.
const outlook = sentinela => ['De: Fulano Terceiro', 'Enviado: quarta-feira, 3 de dezembro de 2026 10:00',
  'Para: Manutenção', 'Assunto: Lâmpada', '', `${sentinela} ligar para o ramal 4321.`].join('\n');

async function paginaPublica(ticketId) {
  const token = (await db.collection('tickets').doc(ticketId).get()).get('trackingToken');
  const res = await fetch(`${API}/api/tickets?tracking=${encodeURIComponent(token)}`);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, textos: (json.ticket?.history || []).map(h => String(h.text || '')).join('\n§\n') };
}
async function osDaConversa(threadId) {
  const conversas = await db.collection('emailThreads').where('gmailThreadId', '==', threadId).get();
  return [...new Set(conversas.docs.map(d => d.data()?.ticketId).filter(Boolean))];
}
async function sincronizar() {
  await db.collection('config').doc('gmailSync').delete().catch(() => {});
  const r = await chamar('gmail-sync', { token: 'segredo-de-teste' });
  if (r.status !== 200) throw new Error(`gmail-sync respondeu ${r.status}: ${JSON.stringify(r.json)}`);
}
// ⚠️ ASSÍNCRONO DE PROPÓSITO (07/12/2026). Com execFileSync o processo do teste ficava
// parado enquanto o script rodava; a API fechava a conexão ociosa (keep-alive) nesse
// meio-tempo e o fetch seguinte reaproveitava o socket morto → ECONNRESET, só quando o
// script demorava mais que o timeout do keep-alive. Assíncrono, o fechamento é visto.
async function rodarCura(...args) {
  return (await promisify(execFile)(process.execPath, ['scripts/infra/encaminhado-so-equipe.mjs', ...args], { env: process.env, encoding: 'utf8' })).stdout;
}

const LEGADO = 'OS-ENC-LEGADO';
const FORM = 'OS-ENC-FORM';
const TRIAGEM = 'OS-ENC-TRIAGEM';
const SEMEADAS = [LEGADO, FORM, TRIAGEM];
const DROP = 'drop-enc-triagem';

async function apagarOs(id) {
  const ref = db.collection('tickets').doc(id);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
  for (const col of ['emailOutbox', 'emailEvents', 'ticketInbound']) {
    for (const d of (await db.collection(col).where('ticketId', '==', id).get()).docs) await d.ref.delete();
  }
  const t = db.collection('emailThreads').doc(id);
  for (const d of (await t.collection('messages').get()).docs) await d.ref.delete();
  await t.delete().catch(() => {});
}
async function limpar() {
  const ids = new Set(SEMEADAS);
  for (const d of (await db.collection('tickets').where('requesterEmail', '==', EMAIL).get()).docs) ids.add(d.id);
  for (const th of ['gthread-enc-1', 'gthread-enc-2', 'gthread-enc-6', 'gthread-enc-7', 'gthread-enc-8', 'gthread-enc-10']) for (const id of await osDaConversa(th)) ids.add(id);
  for (const id of ids) await apagarOs(id);
  for (let n = 1; n <= 10; n += 1) {
    for (const col of ['inboundDropped', 'inboundMessageLocks']) {
      for (const d of (await db.collection(col).where('messageId', '==', `<enc-${n}@cliente.local>`).get()).docs) await d.ref.delete();
    }
  }
  await db.collection('inboundDropped').doc(DROP).delete().catch(() => {});
  await db.collection('inboundDropped').doc('drop-enc-fila-antiga').delete().catch(() => {});
  await db.collection('config').doc('gmailSync').delete().catch(() => {});
}

await limpar();

// ── A. Recebimento ───────────────────────────────────────────────────────────
caixaDeEntrada = [
  mensagem(1, { thread: 'gthread-enc-1', assunto: '[DL] ENC: Portão emperrado', corpo: gmail('Segue para providência.', 'SENTINELA-ENC-1') }),
  mensagem(2, { thread: 'gthread-enc-2', assunto: '[DL] Lâmpada queimada no bloco B', corpo: 'SENTINELA-NORMAL-2 a lâmpada do corredor queimou.' }),
  mensagem(6, { thread: 'gthread-enc-6', assunto: 'FW: [DL] Ar-condicionado pingando', corpo: outlook('SENTINELA-ENC-6') }),
  // E3-a (07/12): Apple Mail em inglês, assunto reescrito — só a conferência na saída pega.
  mensagem(10, { thread: 'gthread-enc-10', assunto: '[DL] Telhado bloco B', corpo: ['Vejam abaixo.', '', 'Begin forwarded message:', '',
    'From: Fulano Terceiro <fulano@terceiro.local>', 'Subject: Telhado', 'Date: 3 December 2026', '', 'SENTINELA-ENC-10 valor R$ 35.000.'].join('\n') }),
];
await sincronizar();
caixaDeEntrada = [
  mensagem(3, { thread: 'gthread-enc-2', assunto: 'Re: [DL] Lâmpada queimada no bloco B', corpo: gmail('Olha o que o vigia mandou.', 'SENTINELA-ENC-3') }),
  mensagem(4, { thread: 'gthread-enc-2', assunto: 'Re: [DL] Lâmpada queimada no bloco B', corpo: 'SENTINELA-NORMAL-4 continua queimada.' }),
  mensagem(5, { thread: 'gthread-enc-2', assunto: 'Fwd: [DL] Lâmpada queimada no bloco B', corpo: outlook('SENTINELA-ENC-5') }),
];
await sincronizar();

const [os1] = await osDaConversa('gthread-enc-1');
const [os2] = await osDaConversa('gthread-enc-2');
const [os6] = await osDaConversa('gthread-enc-6');
check('A0 as três OS nasceram', Boolean(os1 && os2 && os6), JSON.stringify({ os1, os2, os6 }));

if (os1 && os2 && os6) {
  const p1 = await paginaPublica(os1);
  check('A1 rota pública responde', p1.status === 200, `HTTP ${p1.status}`);
  check('A1 OS nascida de encaminhamento do Gmail ([DL] ENC:): a conversa NÃO sai na página', !p1.textos.includes('SENTINELA-ENC-1'));
  const naSub = (await db.collection('tickets').doc(os1).collection('historyEntries').where('id', '==', `${os1}-c1`).get()).docs[0]?.data();
  check('A1 a c1 existe e é interna (a equipe ainda lê)', naSub?.visibility === 'internal' && String(naSub?.text).includes('SENTINELA-ENC-1'));

  const p6 = await paginaPublica(os6);
  check('A2 OS nascida de encaminhamento do Outlook (FW:, sem marcador): não sai na página', !p6.textos.includes('SENTINELA-ENC-6'));
  const [os10] = await osDaConversa('gthread-enc-10');
  check('A2b Apple Mail em inglês com o assunto reescrito (E3-a): não sai na página',
    Boolean(os10) && !(await paginaPublica(os10)).textos.includes('SENTINELA-ENC-10'), String(os10));

  const p2 = await paginaPublica(os2);
  check('A3 controle: OS de e-mail comum CONTINUA mostrando o que o solicitante escreveu', p2.textos.includes('SENTINELA-NORMAL-2'));
  check('A4 resposta do solicitante com encaminhamento no corpo (Re:, marcador): não sai', !p2.textos.includes('SENTINELA-ENC-3'));
  check('A5 controle: resposta comum do solicitante CONTINUA na página', p2.textos.includes('SENTINELA-NORMAL-4'));
  check('A6 encaminhamento do Outlook anexado (Fwd:, sem marcador): não sai', !p2.textos.includes('SENTINELA-ENC-5'));
  const anexadas = (await db.collection('tickets').doc(os2).collection('historyEntries').get()).docs.map(d => d.data());
  check('A7 as anexadas encaminhadas ficaram no histórico, internas',
    ['SENTINELA-ENC-3', 'SENTINELA-ENC-5'].every(s => anexadas.some(e => String(e.text).includes(s) && e.visibility === 'internal')));
}

// ── A'. Triagem: "Criar OS" a partir da fila ─────────────────────────────────
// ⚠️ A fila guarda o corpo JÁ EXTRAÍDO, sem a linha "Forwarded message" (achado 1 do
// seguranca, 04/12): olhar só ele no "criar" publicava a conversa. Por isso o caminho
// inteiro, do e-mail cru até a página pública, passando pela rota de verdade.
const admin = await login('admin@test.local');
caixaDeEntrada = [
  mensagem(7, { thread: 'gthread-enc-7', assunto: 'Ar-condicionado pingando', corpo: gmail('Vejam o que o fornecedor mandou.', 'SENTINELA-ENC-7') }),
  mensagem(8, { thread: 'gthread-enc-8', assunto: 'Torneira pingando', corpo: 'SENTINELA-NORMAL-8 a torneira pinga.' }),
];
await sincronizar();
// Item gravado ANTES do campo `encaminhamento` existir: a dúvida fica com a equipe.
await db.collection('inboundDropped').doc('drop-enc-fila-antiga').set({
  fromEmail: EMAIL, subject: 'Lâmpada do corredor', text: 'SENTINELA-FILA-ANTIGA a lâmpada queimou.',
  messageId: '<enc-9@cliente.local>', threadId: 'gthread-enc-9', reason: 'sem-sede-e-sem-vinculo', status: 'pendente',
  attachmentCount: 0, attachments: [], receivedAt: new Date(), createdAt: new Date(),
});

async function criarPelaTriagem(n) {
  const snap = await db.collection('inboundDropped').where('messageId', '==', `<enc-${n}@cliente.local>`).get();
  if (snap.empty) return { status: 'não caiu na fila' };
  const item = snap.docs[0];
  const r = await chamar('dropped-inbound', { token: admin, body: { id: item.id, action: 'criar', sede: 'DL' } });
  const os = (await item.ref.get()).get('resolvedTicketId');
  return { status: r.status, marca: item.data().encaminhamento, os, pagina: os ? await paginaPublica(os) : { textos: '' } };
}
const t7 = await criarPelaTriagem(7);
const t8 = await criarPelaTriagem(8);
const t9 = await criarPelaTriagem(9);
check('A8 a fila marcou o encaminhamento no e-mail cru (e não o comum)', t7.marca === true && t8.marca === false, JSON.stringify({ t7: t7.marca, t8: t8.marca }));
check('A8 "Criar OS" respondeu 201 e criou as três', [t7, t8, t9].every(t => t.status === 201 && t.os), JSON.stringify([t7.status, t8.status, t9.status]));
check('A8 OS criada na Triagem a partir de encaminhamento: a conversa NÃO sai na página', Boolean(t7.os) && !t7.pagina.textos.includes('SENTINELA-ENC-7'));
check('A9 controle: OS criada na Triagem de e-mail comum CONTINUA mostrando o texto', t8.pagina.textos.includes('SENTINELA-NORMAL-8'));
check('A10 item antigo da fila, sem a marca: fica só com a equipe', Boolean(t9.os) && !t9.pagina.textos.includes('SENTINELA-FILA-ANTIGA'));

// ── B. Cura do que já foi gravado ────────────────────────────────────────────
const agora = new Date();
const corpoLegado = gmail('Encaminho.', 'SENTINELA-LEGADO-C1');
const corpoAnexado = gmail('Mais isto.', 'SENTINELA-LEGADO-ANEXADA');
const corpoForm = outlook('SENTINELA-FORM-ENC');
const corpoTriagem = gmail('Vejam.', 'SENTINELA-TRIAGEM');
const base = id => ({ subject: 'Assunto', status: 'Em andamento', sede: 'DL', region: 'Universidade', requester: 'Beltrana',
  requesterEmail: EMAIL, time: agora, trackingToken: `trk_${id.toLowerCase()}`, historySubcollectionReady: true, history: [] });

for (const id of SEMEADAS) await db.collection('tickets').doc(id).set(base(id));
// Exatamente como o recebimento gravava ANTES desta correção: tudo público.
await appendTicketHistory(db, db.collection('tickets').doc(LEGADO), [
  { id: `${LEGADO}-c1`, type: 'customer', sender: 'Beltrana', time: agora, text: extractInboundMessageBody(corpoLegado, '') },
  { id: buildInboundHistoryId('<legado-2@cliente.local>'), type: 'customer', sender: 'Beltrana', time: agora, text: extractInboundMessageBody(corpoAnexado, ''), visibility: 'public' },
  { id: 'h-normal', type: 'customer', sender: 'Beltrana', time: agora, text: 'SENTINELA-LEGADO-NORMAL' },
]);
// OS do FORMULÁRIO, três dias antes; depois chegou um encaminhamento. A c1 é da pessoa.
const tresDiasAtras = new Date(agora.getTime() - 3 * 86_400_000);
await appendTicketHistory(db, db.collection('tickets').doc(FORM), [
  { id: `${FORM}-c1`, type: 'customer', sender: 'Beltrana', time: tresDiasAtras, text: 'SENTINELA-FORM-C1 escrevi no formulário.' },
  { id: buildInboundHistoryId('<form-2@cliente.local>'), type: 'customer', sender: 'Beltrana', time: agora, text: extractInboundMessageBody(corpoForm, ''), visibility: 'public' },
]);
// Triagem: a c1 nasce com a data do E-MAIL (`receivedAt`), dias antes do clique, e foi
// editada depois (texto diferente do extraído).
const doisDiasAtras = new Date(agora.getTime() - 2 * 86_400_000);
await appendTicketHistory(db, db.collection('tickets').doc(TRIAGEM), [
  { id: `${TRIAGEM}-c1`, type: 'customer', sender: 'Beltrana', time: doisDiasAtras, text: 'SENTINELA-TRIAGEM editada pela equipe.' },
]);
await db.collection('ticketInbound').add({ ticketId: LEGADO, fromEmail: EMAIL, subject: 'Portão', text: corpoLegado, html: null, messageId: '<legado-1@cliente.local>', createdAt: agora, source: 'gmail' });
await db.collection('ticketInbound').add({ ticketId: LEGADO, fromEmail: EMAIL, subject: 'Re: Portão', text: corpoAnexado, html: null, messageId: '<legado-2@cliente.local>', createdAt: agora, source: 'gmail' });
await db.collection('ticketInbound').add({ ticketId: FORM, fromEmail: EMAIL, subject: 'ENC: Lâmpada', text: corpoForm, html: null, messageId: '<form-2@cliente.local>', createdAt: agora, source: 'gmail' });
// Como a fila grava de verdade: o corpo EXTRAÍDO (sem marcador) e a marca do e-mail cru.
await db.collection('inboundDropped').doc(DROP).set({ fromEmail: EMAIL, subject: 'Ar-condicionado', text: extractInboundMessageBody(corpoTriagem, ''),
  encaminhamento: true, messageId: '<triagem-1@cliente.local>', status: 'resolvido', resolution: 'virou-os', resolvedTicketId: TRIAGEM,
  receivedAt: doisDiasAtras, resolvedAt: agora, createdAt: doisDiasAtras, attachments: [] });

const antes = await paginaPublica(LEGADO);
check('B0 pré-condição: o encaminhamento legado APARECE na página (o defeito existe)', antes.textos.includes('SENTINELA-LEGADO-C1') && antes.textos.includes('SENTINELA-LEGADO-ANEXADA'));

const ensaio = await rodarCura();
check('B1 o ensaio acha a OS legada e conta as entradas', ensaio.includes(`${LEGADO}: 2 na subcoleção, 2 no histórico embutido`), ensaio.split('\n').find(l => l.includes(LEGADO)) || '');
check('B1 o ensaio não grava nada', (await paginaPublica(LEGADO)).textos.includes('SENTINELA-LEGADO-C1'));

await rodarCura('--aplicar');
const legado = await paginaPublica(LEGADO);
check('B2 c1 encaminhada sai da página', !legado.textos.includes('SENTINELA-LEGADO-C1'));
check('B2 anexada encaminhada sai da página', !legado.textos.includes('SENTINELA-LEGADO-ANEXADA'));
check('B2 controle: a mensagem comum CONTINUA', legado.textos.includes('SENTINELA-LEGADO-NORMAL'));
const form = await paginaPublica(FORM);
check('B3 OS do formulário: o encaminhamento que chegou depois sai', !form.textos.includes('SENTINELA-FORM-ENC'));
check('B3 OS do formulário: a c1 (texto da própria pessoa, 3 dias antes) FICA', form.textos.includes('SENTINELA-FORM-C1'));
check('B4 OS da Triagem (corpo extraído na fila, c1 com a data do e-mail, editada): sai', !(await paginaPublica(TRIAGEM)).textos.includes('SENTINELA-TRIAGEM'));

const ref = db.collection('tickets').doc(LEGADO);
const curadas = lista => lista.filter(e => e.id !== 'h-normal');
for (const [fonte, lista] of [['array', (await ref.get()).get('history') || []], ['subcoleção', (await ref.collection('historyEntries').get()).docs.map(d => d.data())]]) {
  check(`B5 ${fonte}: as duas ficaram internas, com a marca de quem mudou`,
    curadas(lista).length === 2 && curadas(lista).every(e => e.visibility === 'internal' && e.visibilityChangedBy === 'infra:encaminhado:so-equipe' && e.visibilityChangedAt));
  check(`B5 ${fonte}: a entrada comum não foi tocada`, lista.find(e => e.id === 'h-normal')?.visibility === undefined);
}
const denovo = await rodarCura();
check('B6 idempotente: a 2ª passada não acha mais as OS semeadas', !SEMEADAS.some(id => denovo.includes(`${id}:`)));

// ── C. A recuperação de histórico não republica ──────────────────────────────
// E-mails que estão em `ticketInbound` mas nunca chegaram ao histórico (falha no meio do
// recebimento): o de um fornecedor e um comum da própria solicitante.
await db.collection('ticketInbound').add({ ticketId: LEGADO, fromEmail: 'fornecedor@terceiro.local', subject: 'Re: Portão',
  text: 'SENTINELA-FORNECEDOR orçamento de R$ 12.000,00.', html: null, messageId: '<legado-3@cliente.local>', createdAt: agora, source: 'gmail' });
await db.collection('ticketInbound').add({ ticketId: LEGADO, fromEmail: EMAIL, subject: 'Re: Portão',
  text: 'SENTINELA-LEGADO-RECUPERADA o portão segue emperrado.', html: null, messageId: '<legado-4@cliente.local>', createdAt: agora, source: 'gmail' });
const rec = await chamar('reprocess-inbound', { token: admin, body: { days: 1 } });
check('C0 reprocess-inbound respondeu', rec.status === 200, `HTTP ${rec.status}`);
const depoisDaRecuperacao = await paginaPublica(LEGADO);
check('C1 a recuperação não devolve o encaminhamento à página (c1 re-anexada como mail-*)', !depoisDaRecuperacao.textos.includes('SENTINELA-LEGADO-C1'));
check('C1 nem a anexada', !depoisDaRecuperacao.textos.includes('SENTINELA-LEGADO-ANEXADA'));
if (os1) check('C2 nem a OS nascida de encaminhamento pelo recebimento', !(await paginaPublica(os1)).textos.includes('SENTINELA-ENC-1'));
check('C3 a recuperação não publica o e-mail de quem não é o solicitante', !depoisDaRecuperacao.textos.includes('SENTINELA-FORNECEDOR'));
check('C4 controle: a mensagem comum da solicitante recuperada SAI na página', depoisDaRecuperacao.textos.includes('SENTINELA-LEGADO-RECUPERADA'));
const doFornecedor = (await ref.collection('historyEntries').get()).docs.map(d => d.data()).find(e => String(e.text).includes('SENTINELA-FORNECEDOR'));
check('C3 ...mas a equipe o tem no histórico, interno', doFornecedor?.visibility === 'internal');

await limpar();
const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas > 0 ? 1 : 0);
