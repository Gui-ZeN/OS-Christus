/**
 * TESTE DE OURO — o que sai quando alguém abre uma OS pelo formulário (F2.2b-2).
 *
 * A F2.2b-2 tira o envio da confirmação do navegador e o põe na fila do servidor. O
 * risco de uma troca de encanamento dessas é o e-mail mudar sem ninguém perceber: o
 * assunto perde a sede, a confirmação deixa de abrir a conversa, a triagem perde a
 * foto. Este teste grava, normalizado, TUDO o que o fluxo do formulário produz — os
 * e-mails no fio (To, Cc, assunto, corpo, anexos, cabeçalhos de conversa) e os efeitos
 * no banco (a OS, a conversa, o registro de envio) — e compara com o gravado.
 *
 * `fluxoDoFormulario()` é o que o navegador faz. Até a F2.2b-2: criava a OS e chamava
 * `route=send` duas vezes (o gravado nasceu assim). Agora: só cria — o POST enfileira e
 * entrega os dois. O gravado NÃO mudou junto — é ele que prova
 * que a troca não mexeu no que o solicitante e a triagem recebem.
 *
 *   node tests/integration/ouro-confirmacao-de-nova-os.mjs           compara
 *   node tests/integration/ouro-confirmacao-de-nova-os.mjs --gravar  regrava (só de propósito)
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
process.env.TICKET_ALWAYS_CC_EMAIL = 'caixa-fixa@christus.com.br';
process.env.APP_BASE_URL = 'http://localhost:3000';
// O POST entrega os itens da fila no próprio processo com o segredo do worker.
process.env.CRON_SECRET = 'segredo-do-cron-de-teste-com-mais-de-32-caracteres';

import { readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const GRAVADO = fileURLToPath(new URL('./ouro/confirmacao-de-nova-os.json', import.meta.url));
const GRAVAR = process.argv.includes('--gravar');

// ── Gmail falso: só o transporte; o MIME é o de verdade ────────────────────────
const enviados = [];
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        enviados.push({
          raw: Buffer.from(String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
          threadId: requestBody.threadId || null,
        });
        return { data: { id: `gmail-${enviados.length}`, threadId: requestBody.threadId || 'gthread-1' } };
      },
      get: async () => ({ data: { payload: { headers: [{ name: 'Message-ID', value: `<gmail-${enviados.length}@mail.gmail.com>` }] } } }),
    },
  },
});

initializeApp({ projectId: 'os-christus', storageBucket: 'os-christus.appspot.com' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
const { default: mail } = await import('../../api/mail.js');

function chamar(handler, { route, method = 'POST', headers = {}, body, stream }) {
  const req = stream || {};
  Object.assign(req, {
    method,
    query: route ? { route } : {},
    headers: { 'x-forwarded-for': '203.0.113.77', ...headers },
    ...(body !== undefined ? { body } : {}),
  });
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

// ── O que o navegador faz ao enviar o formulário ──────────────────────────────
async function criarComoOFormulario() {
  const ticket = {
    subject: 'Infiltração no teto da sala 12',
    requester: 'Maria Solicitante',
    requesterEmail: 'maria@cliente.example',
    requesterCcEmails: ['chefe@cliente.example', 'colega@cliente.example'],
    type: 'Corretiva',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pql3',
    sede: 'PQL3',
    sector: 'Bloco B',
    location: 'Sala 12',
    history: [{ type: 'customer', text: 'Pinga água do teto quando chove.' }],
  };
  const form = new FormData();
  form.append('ticket', JSON.stringify(ticket));
  // O servidor confere a assinatura do arquivo: começa como JPEG de verdade.
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('foto-da-infiltracao'), Buffer.from([0xff, 0xd9])]);
  form.append('attachment', new Blob([jpeg], { type: 'image/jpeg' }), 'teto.jpg');
  const montado = new Request('http://localhost/api/tickets', { method: 'POST', body: form });
  const corpo = Buffer.from(await montado.arrayBuffer());
  const criada = await chamar(tickets, {
    stream: Readable.from([corpo]),
    headers: { 'content-type': montado.headers.get('content-type'), 'content-length': String(corpo.length) },
  });
  if (criada.status !== 200) throw new Error(`criação falhou: ${criada.status} ${JSON.stringify(criada.json)}`);
  return criada.json.ticket;
}

async function fluxoDoFormulario() {
  // Desde a F2.2b-2 o formulário só cria a OS (PublicFormView.tsx): a confirmação e a
  // cópia de triagem saem do servidor, depois da resposta (`waitUntil`). Espera a fila.
  const os = await criarComoOFormulario();
  const limite = Date.now() + 20_000;
  for (;;) {
    const itens = await Promise.all(['nova-os-solicitante', 'nova-os-triagem'].map(chave =>
      db.collection('emailOutbox').doc(`${os.id}__${chave}`).get().then(s => s.data())));
    if (itens.every(i => i && i.status === 'sent')) break;
    if (Date.now() > limite) throw new Error(`a fila não fechou: ${itens.map(i => i?.status).join(', ')}`);
    await new Promise(r => setTimeout(r, 100));
  }
  return os;
}

// ── Normalização: tira só o que muda a cada execução ──────────────────────────
function normalizador(os) {
  const trocas = [
    [os.id, '<OS>'],
    [os.trackingToken, '<TRK>'],
  ];
  return function normalizar(valor) {
    if (valor instanceof Timestamp) return '<instante>';
    if (valor instanceof Date) return '<instante>';
    if (Array.isArray(valor)) return valor.map(normalizar);
    if (valor && typeof valor === 'object') {
      return Object.fromEntries(Object.keys(valor).sort().map(k => [k, normalizar(valor[k])]));
    }
    if (typeof valor !== 'string') return valor;
    // Assunto codificado (=?UTF-8?B?…?=) aberto ANTES das trocas: senão o número da
    // OS fica escondido no base64 e a comparação falha por ele.
    let s = valor.replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, b64) => `[B]${Buffer.from(b64, 'base64').toString('utf8')}`);
    for (const [de, para] of trocas) if (de) s = s.split(de).join(para);
    return s
      .replace(/oschristus_(mixed|alt)_[0-9a-f]+/g, 'oschristus_$1_<b>')
      // Message-ID gerado: <os-OS-<epoch>-<aleatório>@…>
      .replace(/(<os-<OS>)-\d{13}-[0-9a-f]+@/g, '$1-<id>@')
      .replace(/\b1\d{12}\b/g, '<ms>')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '<iso>')
      .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, '<data>')
      .replace(/\b\d{2}:\d{2}(:\d{2})?\b/g, '<hora>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>');
  };
}

function lerMime(raw) {
  const [cabeca, ...resto] = raw.split('\r\n\r\n');
  const cabecalhos = {};
  for (const linha of cabeca.split('\r\n')) {
    const i = linha.indexOf(':');
    if (i > 0) cabecalhos[linha.slice(0, i).trim()] = linha.slice(i + 1).trim();
  }
  return { cabecalhos, corpo: resto.join('\r\n\r\n') };
}

async function documentosDa(colecao, campo, valor) {
  const snap = await db.collection(colecao).where(campo, '==', valor).get();
  return snap.docs.map(d => d.data());
}

// ── Execução ──────────────────────────────────────────────────────────────────
const os = await fluxoDoFormulario();
const normalizar = normalizador(os);
const docDaOs = (await db.collection('tickets').doc(os.id).get()).data();
const conversa = (await db.collection('emailThreads').doc(os.id).get()).data() || null;
const mensagensDaConversa = conversa
  ? (await db.collection('emailThreads').doc(os.id).collection('messages').get()).docs.map(d => d.data())
  : [];
const eventos = await documentosDa('emailEvents', 'ticketId', os.id);
const historico = (await db.collection('tickets').doc(os.id).collection('historyEntries').get()).docs.map(d => d.data());

const obtido = normalizar({
  emails: enviados.map(e => ({ threadId: e.threadId, ...lerMime(e.raw) })),
  os: docDaOs,
  historico: historico.sort((a, b) => String(a.text).localeCompare(String(b.text))),
  conversa,
  mensagensDaConversa,
  eventos: eventos.sort((a, b) => String(a.toEmail).localeCompare(String(b.toEmail))),
});

if (GRAVAR) {
  writeFileSync(GRAVADO, `${JSON.stringify(obtido, null, 2)}\n`);
  console.log(`GRAVADO em ${GRAVADO}: ${obtido.emails.length} e-mails.`);
  process.exit(0);
}

const esperado = JSON.parse(readFileSync(GRAVADO, 'utf8'));
const diferencas = [];
(function comparar(a, b, caminho) {
  if (diferencas.length >= 15) return;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) comparar(a[k], b[k], `${caminho}.${k}`);
    return;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    diferencas.push(`${caminho}\n    gravado: ${JSON.stringify(b)?.slice(0, 300)}\n    agora:   ${JSON.stringify(a)?.slice(0, 300)}`);
  }
})(obtido, esperado, '$');

if (diferencas.length) {
  console.log(`FALHOU  o fluxo do formulário não produz mais o gravado:\n  ${diferencas.join('\n  ')}`);
  process.exit(1);
}
console.log(`PASS  o fluxo do formulário produz exatamente o gravado (${obtido.emails.length} e-mails, OS, conversa, eventos)`);
