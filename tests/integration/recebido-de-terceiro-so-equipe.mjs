/**
 * E-MAIL DE TERCEIRO JÁ GRAVADO SAI DA PÁGINA PÚBLICA (`recebido-de-terceiro-so-equipe.mjs`).
 *
 * Até 04/12/2026 a recuperação de e-mails gravava qualquer remetente como `customer`
 * público. A cura decide pelo `From` do e-mail cru em `ticketInbound`, com a regra do
 * recebimento — não pelo nome.
 *
 * ⚠️ O EFEITO É MEDIDO NA ROTA PÚBLICA, não só no campo (ver `corrente-so-equipe.mjs`):
 * a rota lê a subcoleção quando `historySubcollectionReady` é true.
 *
 * Casos: (a) do solicitante fica; (b) de terceiro sai, nas duas fontes; (b') o mesmo
 * pelo id da recuperação sem Message-Id; (c) sem e-mail cru fica e é contado; (d) já
 * interna não é tocada; (e) OS sem `requesterEmail` → sai; e entrada que não é `mail-`
 * nunca muda.
 *
 * Pré-requisitos: emulador + API (padrão 127.0.0.1:3001; `API_URL` troca).
 * `MOSTRAR=1` imprime as saídas da medição e da cura.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { appendTicketHistory } from '../../api/_lib/tickets.js';
import { buildInboundHistoryId } from '../../api/_lib/emailThreading.js';

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const API = process.env.API_URL || 'http://127.0.0.1:3001';
const MOSTRAR = process.env.MOSTRAR === '1';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const COM = 'OS-TERCEIRO-COM-SOLICITANTE';
const SEM = 'OS-TERCEIRO-SEM-SOLICITANTE';
const SEMEADAS = [COM, SEM];
const TOKEN = { [COM]: 'trk_teste_terceiro_com', [SEM]: 'trk_teste_terceiro_sem' };
const INBOUND_RECUPERACAO = 'inb-teste-recuperacao-sem-message-id';

const ID = {
  a: buildInboundHistoryId('<sol-1@cliente.local>'),
  b: buildInboundHistoryId('<forn-1@terceiro.local>'),
  b2: buildInboundHistoryId(INBOUND_RECUPERACAO),
  c: buildInboundHistoryId('<sumiu-1@terceiro.local>'),
  d: buildInboundHistoryId('<forn-2@terceiro.local>'),
  e: buildInboundHistoryId('<alguem-1@terceiro.local>'),
};

async function limpar() {
  for (const id of SEMEADAS) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
    for (const d of (await db.collection('ticketInbound').where('ticketId', '==', id).get()).docs) await d.ref.delete();
  }
}

// Assíncrono de propósito: ver o comentário em `corrente-so-equipe.mjs` (ECONNRESET).
async function rodar(script, ...args) {
  return (await promisify(execFile)(process.execPath, [script, ...args], { env: process.env, encoding: 'utf8' })).stdout;
}
const rodarCura = (...args) => rodar('scripts/infra/recebido-de-terceiro-so-equipe.mjs', ...args);
const mostrar = (titulo, saida) => {
  if (MOSTRAR) console.log(`\n──── ${titulo} ────\n${saida.trim()}\n────`);
};

async function paginaPublica(id) {
  const res = await fetch(`${API}/api/tickets?tracking=${encodeURIComponent(TOKEN[id])}`);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, textos: (json.ticket?.history || []).map(h => String(h.text || '')) };
}

await limpar();
const agora = new Date();
const base = { subject: 'Portão emperrado', status: 'Em andamento', sede: 'DL', region: 'Universidade',
  requester: 'Beltrana Solicitante', time: agora, historySubcollectionReady: true, history: [] };
// O solicitante gravado com nome e maiúsculas: a regra compara o ENDEREÇO (`firstEmail`).
await db.collection('tickets').doc(COM).set({ ...base, requesterEmail: 'Beltrana <Beltrana@Cliente.local>', trackingToken: TOKEN[COM] });
await db.collection('tickets').doc(SEM).set({ ...base, requesterEmail: null, trackingToken: TOKEN[SEM] });

// Exatamente como a recuperação gravava ANTES de 04/12: tudo `customer` + `public`.
await appendTicketHistory(db, db.collection('tickets').doc(COM), [
  { id: 'h-normal', type: 'customer', sender: 'Fornecedor', time: agora, text: 'SENTINELA-NAO-MAIL' },
  { id: ID.a, type: 'customer', sender: 'Outro Nome', time: agora, text: 'SENTINELA-A do solicitante', visibility: 'public' },
  { id: ID.b, type: 'customer', sender: 'Beltrana Solicitante', time: agora, text: 'SENTINELA-B fornecedor', visibility: 'public' },
  { id: ID.b2, type: 'customer', sender: 'Colega', time: agora, text: 'SENTINELA-B2 recuperada sem message-id', visibility: 'public' },
  { id: ID.c, type: 'customer', sender: 'Alguém', time: agora, text: 'SENTINELA-C sem origem', visibility: 'public' },
  { id: ID.d, type: 'internal', sender: 'Fornecedor', time: agora, text: 'SENTINELA-D já interna', visibility: 'internal' },
]);
await appendTicketHistory(db, db.collection('tickets').doc(SEM), [
  { id: ID.e, type: 'customer', sender: 'Beltrana Solicitante', time: agora, text: 'SENTINELA-E OS sem solicitante', visibility: 'public' },
]);
const inbound = (ticketId, fromEmail, messageId) =>
  ({ ticketId, fromEmail, messageId, subject: 'Re: Portão', text: 'corpo', html: null, createdAt: agora, source: 'gmail' });
await db.collection('ticketInbound').add(inbound(COM, 'beltrana@cliente.local', '<sol-1@cliente.local>'));
await db.collection('ticketInbound').add(inbound(COM, 'fornecedor@terceiro.local', '<forn-1@terceiro.local>'));
await db.collection('ticketInbound').doc(INBOUND_RECUPERACAO).set(inbound(COM, 'colega@christus.local', null));
await db.collection('ticketInbound').add(inbound(COM, 'fornecedor@terceiro.local', '<forn-2@terceiro.local>'));
await db.collection('ticketInbound').add(inbound(SEM, 'beltrana@cliente.local', '<alguem-1@terceiro.local>'));
// (c) não tem e-mail cru.

const antes = await paginaPublica(COM);
check('pré-condição: a rota pública responde', antes.status === 200, `HTTP ${antes.status}`);
check('pré-condição: o e-mail de terceiro APARECE na página (o defeito existe)',
  antes.textos.some(t => t.includes('SENTINELA-B ')) && antes.textos.some(t => t.includes('SENTINELA-B2')));
check('pré-condição: na OS sem solicitante também', (await paginaPublica(SEM)).textos.some(t => t.includes('SENTINELA-E')));

mostrar('medir-email-como-nota ANTES', await rodar('scripts/infra/medir-email-como-nota.mjs'));

const ensaio = await rodarCura();
mostrar('cura — ensaio', ensaio);
const linha = id => ensaio.split('\n').find(l => l.includes(`${id}:`) && l.includes('subcoleção')) || '';
check('ensaio: conta (b) e (b\') nas duas fontes', linha(COM).includes(`${COM}: 2 na subcoleção, 2 no histórico embutido`), linha(COM).trim());
check('ensaio: conta (e) nas duas fontes', linha(SEM).includes(`${SEM}: 1 na subcoleção, 1 no histórico embutido`), linha(SEM).trim());
check('ensaio: (c) aparece em "sem origem" (array + subcoleção)', new RegExp(`^  ${COM}: 2$`, 'm').test(ensaio));
check('ensaio: não grava nada', (await paginaPublica(COM)).textos.some(t => t.includes('SENTINELA-B ')));

const aplicar = await rodarCura('--aplicar');
mostrar('cura — --aplicar', aplicar);

const com = await paginaPublica(COM);
check('depois: (b) sai da página', !com.textos.some(t => t.includes('SENTINELA-B ')));
check('depois: (b\') sai da página', !com.textos.some(t => t.includes('SENTINELA-B2')));
check('depois: (e) sai da página da OS sem solicitante', !(await paginaPublica(SEM)).textos.some(t => t.includes('SENTINELA-E')));
check('depois: (a) do solicitante CONTINUA (mesmo assinando com outro nome)', com.textos.some(t => t.includes('SENTINELA-A')));
check('depois: (c) sem origem CONTINUA (não se chuta)', com.textos.some(t => t.includes('SENTINELA-C')));
check('depois: entrada que não é mail- CONTINUA', com.textos.includes('SENTINELA-NAO-MAIL'));

const fontes = async id => {
  const ref = db.collection('tickets').doc(id);
  return [['array', (await ref.get()).get('history') || []],
    ['subcoleção', (await ref.collection('historyEntries').get()).docs.map(d => d.data())]];
};
const pega = (lista, id) => lista.find(e => e.id === id) || {};
for (const [fonte, lista] of await fontes(COM)) {
  for (const k of ['b', 'b2']) {
    const e = pega(lista, ID[k]);
    check(`${fonte}: (${k}) virou type+visibility internal, com marca e o que era`,
      e.type === 'internal' && e.visibility === 'internal' && e.visibilityChangedBy === 'infra:recebido-de-terceiro:so-equipe'
      && e.visibilityChangedAt && e.antesDaCura?.type === 'customer' && e.antesDaCura?.visibility === 'public');
  }
  check(`${fonte}: (a) intacta`, pega(lista, ID.a).type === 'customer' && pega(lista, ID.a).visibility === 'public');
  check(`${fonte}: (c) intacta`, pega(lista, ID.c).visibility === 'public' && !pega(lista, ID.c).visibilityChangedBy);
  check(`${fonte}: (d) já interna não foi tocada`, pega(lista, ID.d).visibility === 'internal' && !pega(lista, ID.d).visibilityChangedBy);
  check(`${fonte}: entrada não mail- intacta`, pega(lista, 'h-normal').visibility === undefined && pega(lista, 'h-normal').type === 'customer');
}
for (const [fonte, lista] of await fontes(SEM)) {
  check(`${fonte}: (e) virou interna`, pega(lista, ID.e).type === 'internal' && pega(lista, ID.e).visibility === 'internal');
}

const denovo = await rodarCura();
mostrar('cura — ensaio de novo', denovo);
check('idempotente: a 2ª passada não acha mais as OS semeadas para curar',
  !SEMEADAS.some(id => denovo.split('\n').some(l => l.includes(`${id}:`) && l.includes('subcoleção'))));
check('idempotente: (c) continua em "sem origem"', new RegExp(`^  ${COM}: 2$`, 'm').test(denovo));

mostrar('medir-email-como-nota DEPOIS', await rodar('scripts/infra/medir-email-como-nota.mjs'));

await limpar();
const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas > 0 ? 1 : 0);
