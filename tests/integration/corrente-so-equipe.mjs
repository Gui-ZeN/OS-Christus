/**
 * A CORRENTE CITADA IMPORTADA SAI DA PÁGINA PÚBLICA (decisão do dono, 04/12/2026).
 *
 * `importar-corrente-citada.mjs` gravava a conversa de antes do Serv3 como `customer`
 * PÚBLICO, e a página de acompanhamento mostrava tudo a quem tivesse o link.
 * `corrente-so-equipe.mjs` cura o que já foi gravado.
 *
 * ⚠️ O EFEITO É MEDIDO NA ROTA PÚBLICA, não no campo. O histórico mora no array e na
 * subcoleção, e a rota lê a subcoleção quando `historySubcollectionReady` é true: um
 * reparo que só mexesse no array passaria num teste que olha o array e deixaria a
 * página exatamente como estava. Por isso o teste primeiro PROVA que a sentinela
 * aparece na página, depois roda o script, depois prova que sumiu.
 *
 * E o lado de lá: a mensagem do solicitante recebida de verdade continua pública.
 *
 * Pré-requisitos: emulador + API na 3001 (o `test:integration:ci` sobe os dois).
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { appendTicketHistory } from '../../api/_lib/tickets.js';

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const API = 'http://127.0.0.1:3001';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const ID = 'OS-CORRENTE-EQUIPE';
const TOKEN = 'trk_teste_corrente_so_equipe';
const SENTINELA = 'SENTINELA-CORRENTE-CITADA valor aprovado pela direção';
const SENTINELA_NOTA = 'mensagens anteriores importadas do histórico citado';
const NORMAL = 'Abri o chamado do portão.';

async function limpar() {
  const ref = db.collection('tickets').doc(ID);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
}

// ⚠️ ASSÍNCRONO DE PROPÓSITO (07/12/2026). Com execFileSync o processo do teste ficava
// parado enquanto o script rodava; a API fechava a conexão ociosa (keep-alive) nesse
// meio-tempo e o fetch seguinte reaproveitava o socket morto → ECONNRESET, só quando o
// script demorava mais que o timeout do keep-alive. Assíncrono, o fechamento é visto.
async function rodarScript(...args) {
  return (await promisify(execFile)(process.execPath, ['scripts/infra/corrente-so-equipe.mjs', ...args], {
    env: process.env,
    encoding: 'utf8',
  })).stdout;
}

async function paginaPublica() {
  const res = await fetch(`${API}/api/tickets?tracking=${encodeURIComponent(TOKEN)}`);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, textos: (json.ticket?.history || []).map(h => String(h.text || '')) };
}

await limpar();
const agora = new Date();
const ref = db.collection('tickets').doc(ID);
await ref.set({
  subject: 'Portão emperrado',
  status: 'Em andamento',
  sede: 'DL',
  region: 'Universidade',
  requester: 'Solicitante',
  time: agora,
  trackingToken: TOKEN,
  historySubcollectionReady: true,
  history: [],
});
// Exatamente como o importador gravava ANTES desta correção.
await appendTicketHistory(db, ref, [
  { id: 'h-normal', type: 'customer', sender: 'Solicitante', time: agora, text: NORMAL },
  { id: 'quote-teste-1', type: 'customer', sender: 'Fulano', time: agora, text: SENTINELA,
    visibility: 'public', importedFromQuote: true, importedAt: agora, importedBy: 'infra:corrente:importar' },
  { id: 'quote-nota-teste', type: 'system', sender: 'Sistema', time: agora,
    text: `1 ${SENTINELA_NOTA} do e-mail.`, visibility: 'public' },
]);

const antes = await paginaPublica();
check('pré-condição: a rota pública responde', antes.status === 200, `HTTP ${antes.status}`);
check('pré-condição: a corrente importada APARECE na página (o defeito existe)',
  antes.textos.some(t => t.includes('SENTINELA-CORRENTE-CITADA')));

const ensaio = await rodarScript();
const depoisDoEnsaio = await paginaPublica();
check('o ensaio acha a OS e conta as entradas', ensaio.includes(`${ID}: 2 na subcoleção, 2 no histórico embutido`), ensaio.trim().split('\n').find(l => l.includes(ID)) || '');
check('o ensaio não grava nada', depoisDoEnsaio.textos.some(t => t.includes('SENTINELA-CORRENTE-CITADA')));

await rodarScript('--aplicar');
const depois = await paginaPublica();
check('depois: a corrente importada SAI da página pública', !depois.textos.some(t => t.includes('SENTINELA-CORRENTE-CITADA')));
check('depois: a nota de origem também sai', !depois.textos.some(t => t.includes(SENTINELA_NOTA)));
check('depois: a mensagem recebida de verdade CONTINUA na página', depois.textos.includes(NORMAL));

const embutido = (await ref.get()).get('history') || [];
const naSub = (await ref.collection('historyEntries').get()).docs.map(d => d.data());
for (const [fonte, lista] of [['array', embutido], ['subcoleção', naSub]]) {
  const corrente = lista.filter(e => e.importedFromQuote === true || String(e.id).startsWith('quote-nota-'));
  check(`${fonte}: as 2 entradas da corrente ficaram internas`, corrente.length === 2 && corrente.every(e => e.visibility === 'internal'));
  check(`${fonte}: a cura deixa a marca de quem mudou`, corrente.every(e => e.visibilityChangedBy === 'infra:corrente:so-equipe' && e.visibilityChangedAt));
  check(`${fonte}: a entrada normal não foi tocada`, lista.find(e => e.id === 'h-normal')?.visibility === undefined);
}

const denovo = await rodarScript();
// Outra OS do emulador pode ter corrente de outro teste: a conta é só sobre esta.
check('idempotente: a 2ª passada não acha mais esta OS', !denovo.includes(ID));

await limpar();
const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas > 0 ? 1 : 0);
