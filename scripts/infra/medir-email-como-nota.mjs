import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { displayNameFromEmail } from '../../api/_lib/inboundBody.js';
import { isPublicTrackingHistoryEntry } from '../../api/_lib/historicoPublico.js';
import { normalizeKey } from '../../api/_lib/text.js';

/**
 * MEDIÇÃO (somente leitura): o que vem do E-MAIL está entrando como NOTA INTERNA? E o
 * contrário — e-mail de terceiro saindo na página PÚBLICA de acompanhamento?
 *
 * Balde A — entradas internas (`visibility: 'internal'` ou `type: 'internal'`), por origem:
 *   mail-             resposta recebida pela caixa (`buildInboundHistoryId`)
 *   dropped-          mensagem da fila anexada à OS (`anexarMensagemDaFila`; sem `dropped-sys-`)
 *   importedFromQuote corrente citada importada (`importar-corrente-citada.mjs`)
 *   <id>-c1           a 1ª mensagem da OS nascida por e-mail (encaminhamento vira interna)
 *   nota-             nota escrita no painel (`acoesDaOs.js`, ação `escrever`)
 *   "(Papel)"         outra, com remetente "Fulano (Gestor)" — padrão de quem escreve no painel
 *   inline            outra, sem papel e com anexo `inline` (imagem embutida: cara de e-mail)
 *   nada              outra, sem nenhum dos sinais acima
 *
 * Balde B — POSSÍVEL VAZAMENTO: entrada de e-mail (mail-, dropped-, importedFromQuote) que
 * NÃO é interna (logo, a regra de `historicoPublico.js` solta na página pública) e cujo
 * remetente não parece ser o solicitante da OS. A entrada não guarda o `From`: compara-se o
 * `sender` com `ticket.requester`, com o nome que `displayNameFromEmail` tiraria do
 * `requesterEmail` (é o que a recuperação grava) e com o próprio e-mail. É APROXIMADO: o
 * solicitante que assina com outro nome conta como "≠". Separado pela data da entrada:
 * antes/depois de 04/12/2026 (Fortaleza), quando a recuperação passou a usar a regra do
 * recebimento (`api/mail.js`, "A MESMA REGRA DO RECEBIMENTO"). A data é a do e-mail, não a
 * da gravação: uma recuperação de depois de 04/12 sobre e-mail antigo cai em "antes".
 *
 * Fonte: a subcoleção `historyEntries` quando `historySubcollectionReady === true` (é o que
 * a página pública lê), senão o array `history`. Ignora `system` e `field_change`.
 *
 * ⚠️ Imprime só contagens, ids de OS e ids de entrada — nada de nome, e-mail ou texto.
 * Ainda assim, o id de `mail-` deriva do Message-ID do e-mail (pode trazer domínio):
 * NÃO cole a saída no repositório (é público). Nada é gravado.
 *
 * Uso (PowerShell, na pasta do projeto):
 *   node scripts/infra/medir-email-como-nota.mjs
 */

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const PAGINA = 300;
const AMOSTRA = 20;
// 04/12/2026 00:00 em Fortaleza (UTC-3).
const CORTE = new Date('2026-12-04T03:00:00Z');

function connect() {
  if (getApps().length === 0) {
    if (EMULATOR) {
      initializeApp({ projectId: PROJECT_ID });
    } else {
      const serviceAccount = readServiceAccount(resolveCredentialsPath());
      initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id || PROJECT_ID });
    }
  }
  return getFirestore();
}

const baixo = v => String(v || '').trim().toLowerCase();
const norm = v => normalizeKey(v).replace(/\s+/g, ' ');
const PAPEL = /\([^()]+\)\s*$/;

function quando(v) {
  if (!v) return null;
  const d = typeof v.toDate === 'function' ? v.toDate() : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Origem da entrada (para o balde A); `null` em B quer dizer "não é de e-mail". */
function origemDe(entrada, ticketId) {
  const id = String(entrada.id || '');
  if (id.startsWith('mail-')) return 'mail-';
  if (id.startsWith('dropped-') && !id.startsWith('dropped-sys-')) return 'dropped-';
  if (entrada.importedFromQuote === true) return 'importedFromQuote';
  if (id === `${ticketId}-c1`) return '<id>-c1';
  if (id.startsWith('nota-')) return 'nota-';
  if (PAPEL.test(String(entrada.sender || ''))) return 'outro (Papel)';
  const anexos = Array.isArray(entrada.attachments) ? entrada.attachments : [];
  if (anexos.some(a => a?.inline === true)) return 'outro inline';
  return 'outro sem sinal';
}
const ORIGENS = ['mail-', 'dropped-', 'importedFromQuote', '<id>-c1', 'nota-', 'outro (Papel)', 'outro inline', 'outro sem sinal'];
const DE_EMAIL = new Set(['mail-', 'dropped-', 'importedFromQuote']);

/** true = parece o solicitante; false = não parece; null = a OS não tem com o que comparar. */
function ehDoSolicitante(sender, ticket) {
  const email = norm(ticket.requesterEmail);
  const nomes = [ticket.requester, email ? displayNameFromEmail(ticket.requesterEmail) : '']
    .map(norm)
    .filter(Boolean);
  if (!email && nomes.length === 0) return null;
  const s = norm(sender);
  return Boolean(s) && (nomes.includes(s) || (email !== '' && s === email));
}

function novoBalde() {
  return { entradas: 0, os: new Map() };
}
function anotar(balde, ticketId, entradaId) {
  balde.entradas += 1;
  if (!balde.os.has(ticketId)) balde.os.set(ticketId, []);
  balde.os.get(ticketId).push(entradaId || '(sem id)');
}
function imprimir(titulo, balde) {
  console.log(`  ${titulo}: ${balde.entradas} entradas em ${balde.os.size} OS`);
  for (const [ticketId, ids] of [...balde.os].slice(0, AMOSTRA)) {
    const mostra = ids.slice(0, 5).join(', ');
    console.log(`      ${ticketId}: ${mostra}${ids.length > 5 ? ` (+${ids.length - 5})` : ''}`);
  }
  if (balde.os.size > AMOSTRA) console.log(`      … e mais ${balde.os.size - AMOSTRA} OS`);
}

const db = connect();
console.log(
  EMULATOR
    ? `EMULADOR (${EMULATOR}) · só contagens; nada é gravado`
    : 'PRODUÇÃO (os-christus) · só contagens; nada é gravado',
);

const baldeA = Object.fromEntries(ORIGENS.map(o => [o, novoBalde()]));
const baldeB = { antes: novoBalde(), depois: novoBalde(), semData: novoBalde() };
const semSolicitante = novoBalde();
let bQueARegraSolta = 0;
let lidas = 0;
let viaSub = 0;
let viaArray = 0;
let entradasLidas = 0;

let ultimo = null;
for (;;) {
  let consulta = db.collection('tickets').orderBy(FieldPath.documentId()).limit(PAGINA);
  if (ultimo) consulta = consulta.startAfter(ultimo);
  const pagina = await consulta.get();
  if (pagina.empty) break;

  for (const doc of pagina.docs) {
    lidas += 1;
    const ticket = doc.data() || {};
    let historico;
    if (ticket.historySubcollectionReady === true) {
      viaSub += 1;
      historico = (await doc.ref.collection('historyEntries').get()).docs.map(d => ({ id: d.id, ...d.data() }));
    } else {
      viaArray += 1;
      historico = Array.isArray(ticket.history) ? ticket.history : [];
    }

    for (const entrada of historico) {
      if (!entrada || typeof entrada !== 'object') continue;
      const type = baixo(entrada.type);
      if (type === 'system' || type === 'field_change') continue;
      entradasLidas += 1;

      const origem = origemDe(entrada, doc.id);
      const interna = baixo(entrada.visibility) === 'internal' || type === 'internal';
      if (interna) {
        anotar(baldeA[origem], doc.id, entrada.id);
        continue;
      }
      if (!DE_EMAIL.has(origem)) continue;

      const doSolicitante = ehDoSolicitante(entrada.sender, ticket);
      if (doSolicitante === true) continue;
      if (doSolicitante === null) {
        anotar(semSolicitante, doc.id, entrada.id);
        continue;
      }
      if (isPublicTrackingHistoryEntry(entrada)) bQueARegraSolta += 1;
      const data = quando(entrada.time);
      anotar(!data ? baldeB.semData : data < CORTE ? baldeB.antes : baldeB.depois, doc.id, entrada.id);
    }
  }

  if (pagina.size < PAGINA) break;
  ultimo = pagina.docs[pagina.docs.length - 1];
}

console.log(`\n${lidas} OS lidas (${viaSub} pela subcoleção, ${viaArray} pelo array) · ${entradasLidas} entradas fora system/field_change`);

const totalA = ORIGENS.reduce((soma, o) => soma + baldeA[o].entradas, 0);
console.log(`\nBALDE A — entradas internas, por origem (${totalA} no total)`);
for (const o of ORIGENS) imprimir(o, baldeA[o]);

const totalB = baldeB.antes.entradas + baldeB.depois.entradas + baldeB.semData.entradas;
console.log(`\nBALDE B — POSSÍVEL VAZAMENTO: e-mail não interno, remetente ≠ solicitante (aproximado) — ${totalB} entradas`);
console.log(`  (destas, ${bQueARegraSolta} passam hoje em isPublicTrackingHistoryEntry — as demais não têm texto ou têm type sem saída pública)`);
imprimir('antes de 04/12/2026', baldeB.antes);
imprimir('de 04/12/2026 em diante', baldeB.depois);
imprimir('sem data', baldeB.semData);
imprimir('e-mail não interno em OS SEM solicitante gravado (não deu para comparar)', semSolicitante);

console.log('\nNada foi gravado. Não cole esta saída no repositório.');
process.exit(0);
