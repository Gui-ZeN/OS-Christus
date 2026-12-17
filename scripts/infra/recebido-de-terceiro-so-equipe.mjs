import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { firstEmail } from '../../api/_lib/email.js';
import { normalizeKey } from '../../api/_lib/text.js';
import { buildInboundHistoryId } from '../../api/_lib/emailThreading.js';

/**
 * E-MAIL DE TERCEIRO JÁ GRAVADO NA OS PASSA A SER SÓ DA EQUIPE.
 *
 * O defeito: até 04/12/2026 a RECUPERAÇÃO de e-mails (`reprocessInboundWindow`, em
 * `api/mail.js`) gravava qualquer remetente como `customer` + `public` — fornecedor,
 * colega, Diretoria respondendo a thread. A página de acompanhamento (um link que se
 * repassa) mostrava tudo. Desde 04/12 a recuperação usa a regra do recebimento; este
 * script cura o que entrou antes. `medir-email-como-nota.mjs` (balde B) mede o resto.
 *
 * Como decide, pelo E-MAIL e não pelo nome: o histórico não guarda o `From`, mas
 * `ticketInbound` guarda o de todo e-mail que caiu numa OS, e a entrada tem id
 * `mail-<Message-Id>` (recebimento) ou `mail-<id do ticketInbound>` (recuperação sem
 * Message-Id) — os dois caminhos de `buildInboundHistoryId`, como em
 * `encaminhado-so-equipe.mjs`. Achado o e-mail cru, aplica a regra do recebimento:
 * From vazio, OS sem `requesterEmail` ou From ≠ `requesterEmail` → `type: 'internal'`,
 * `visibility: 'internal'`.
 *
 * Só toca em entrada `mail-` que ainda não é interna. Entrada `mail-` sem e-mail cru
 * NÃO muda: é contada à parte ("sem origem — conferir à mão"), com o id da OS.
 * O encaminhamento do próprio solicitante é a outra metade da regra e já tem cura
 * própria (`encaminhado-so-equipe.mjs`); aqui não entra.
 *
 * ⚠️ CURA AS DUAS FONTES — o array `history` e a subcoleção `historyEntries`. A rota
 * pública lê a subcoleção quando `historySubcollectionReady` é true; curar só o array
 * deixaria a página como está (ver `corrente-so-equipe.mjs`).
 *
 * ENSAIO POR PADRÃO, e IDEMPOTENTE (entrada já interna não conta). A entrada curada
 * guarda o que era (`antesDaCura`), para desfazer à mão se preciso. Imprime só o id da
 * OS e contagens — nada de nome, e-mail, texto ou id de entrada (deriva do Message-ID).
 *
 *   node scripts/infra/recebido-de-terceiro-so-equipe.mjs            # ensaio
 *   node scripts/infra/recebido-de-terceiro-so-equipe.mjs --aplicar  # grava
 */

const APLICAR = process.argv.includes('--aplicar');
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const PAGINA = 300;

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

/**
 * ⚠️ ESPELHO da regra do recebimento — `api/mail.js:567`
 * (`appendInboundMessageToTicketHistory`) e `api/mail.js:4860-4862` (a recuperação,
 * desde 04/12). Lá ela é inline, não exportada: se mudar lá, mude aqui.
 * true = o From é o solicitante, a entrada pode ser pública.
 */
function ehDoSolicitante(fromEmail, requesterEmail) {
  const de = firstEmail(fromEmail);
  const solicitante = firstEmail(requesterEmail);
  return Boolean(de && solicitante && normalizeKey(de) === normalizeKey(solicitante));
}

const baixo = v => String(v || '').trim().toLowerCase();
// Mesmo critério de "interna" da medição (`medir-email-como-nota.mjs`).
const interna = e => baixo(e.visibility) === 'internal' || baixo(e.type) === 'internal';
const candidata = e => Boolean(e) && String(e.id || '').startsWith('mail-') && !interna(e);

const MARCA = { visibilityChangedAt: new Date(), visibilityChangedBy: 'infra:recebido-de-terceiro:so-equipe' };
const curada = e => ({
  type: 'internal',
  visibility: 'internal',
  antesDaCura: { type: e.type ?? null, visibility: e.visibility ?? null },
  ...MARCA,
});

const db = connect();
console.log(`${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} — e-mail de terceiro que ainda sai na página pública`);

// id da entrada (`mail-…`) → os From gravados para aquele e-mail. Só os dois campos:
// o corpo (text/html) não interessa e é o grosso do documento.
const origem = new Map();
for (const doc of (await db.collection('ticketInbound').select('messageId', 'fromEmail').get()).docs) {
  const e = doc.data() || {};
  const id = buildInboundHistoryId(e.messageId || doc.id);
  if (!origem.has(id)) origem.set(id, []);
  origem.get(id).push(e.fromEmail ?? null);
}
console.log(`${origem.size} e-mails crus em ticketInbound`);

/** 'curar' | 'fica' | 'semOrigem' — só para entrada candidata. */
function veredito(entrada, requesterEmail) {
  const froms = origem.get(entrada.id);
  if (!froms) return 'semOrigem';
  // O mesmo Message-Id é o mesmo e-mail; ainda assim, se algum registro disser que é o
  // solicitante, não mexe.
  return froms.some(de => ehDoSolicitante(de, requesterEmail)) ? 'fica' : 'curar';
}

let lidas = 0;
let osAfetadas = 0;
let totalArray = 0;
let totalSub = 0;
let doSolicitante = 0;
const semOrigem = new Map(); // OS → entradas (somando as duas fontes)

let ultimo = null;
for (;;) {
  let consulta = db.collection('tickets').orderBy(FieldPath.documentId()).limit(PAGINA);
  if (ultimo) consulta = consulta.startAfter(ultimo);
  const pagina = await consulta.get();
  if (pagina.empty) break;

  for (const doc of pagina.docs) {
    lidas += 1;
    const requesterEmail = doc.get('requesterEmail');
    const ehAlvo = e => candidata(e) && veredito(e, requesterEmail) === 'curar';

    const doArray = (Array.isArray(doc.get('history')) ? doc.get('history') : []).filter(candidata);
    const daSubTodas = (
      await doc.ref.collection('historyEntries').where('id', '>=', 'mail-').where('id', '<', 'mail.').get()
    ).docs.filter(d => candidata(d.data()));

    let semOrigemAqui = 0;
    for (const e of [...doArray, ...daSubTodas.map(d => d.data())]) {
      const v = veredito(e, requesterEmail);
      if (v === 'semOrigem') semOrigemAqui += 1;
      if (v === 'fica') doSolicitante += 1;
    }
    if (semOrigemAqui > 0) semOrigem.set(doc.id, semOrigemAqui);

    const nArray = doArray.filter(ehAlvo).length;
    const daSub = daSubTodas.filter(d => ehAlvo(d.data()));
    if (nArray === 0 && daSub.length === 0) continue;
    osAfetadas += 1;
    totalArray += nArray;
    totalSub += daSub.length;
    console.log(`  ${doc.id}: ${daSub.length} na subcoleção, ${nArray} no histórico embutido`);
    if (!APLICAR) continue;

    for (let i = 0; i < daSub.length; i += 400) {
      const lote = db.batch();
      for (const d of daSub.slice(i, i + 400)) lote.update(d.ref, curada(d.data()));
      await lote.commit();
    }
    if (nArray > 0) {
      // Em transação: o array pode ganhar entrada nova (e-mail chegando) no meio, e o
      // solicitante pode ter sido trocado — a decisão é refeita sobre o documento fresco.
      await db.runTransaction(async tx => {
        const atual = await tx.get(doc.ref);
        const historico = Array.isArray(atual.get('history')) ? atual.get('history') : [];
        const req = atual.get('requesterEmail');
        tx.update(doc.ref, {
          history: historico.map(e =>
            candidata(e) && veredito(e, req) === 'curar' ? { ...e, ...curada(e) } : e,
          ),
        });
      });
    }
  }

  if (pagina.size < PAGINA) break;
  ultimo = pagina.docs[pagina.docs.length - 1];
}

console.log(`\n${lidas} OS lidas · ${osAfetadas} OS · ${totalSub} entradas na subcoleção · ${totalArray} no histórico embutido`);
console.log(`${doSolicitante} entradas mail- públicas do próprio solicitante (pelo e-mail; somando as duas fontes) — ficam como estão`);
const totalSemOrigem = [...semOrigem.values()].reduce((s, n) => s + n, 0);
console.log(`${totalSemOrigem} entradas mail- públicas SEM ORIGEM em ticketInbound (somando as duas fontes), em ${semOrigem.size} OS — não mexidas; conferir à mão:`);
for (const [ticketId, n] of semOrigem) console.log(`  ${ticketId}: ${n}`);
console.log(APLICAR ? 'Gravado.' : 'Ensaio — nada foi escrito. Repita com --aplicar.');
process.exit(0);
