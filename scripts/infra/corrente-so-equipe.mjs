import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';

/**
 * A CORRENTE CITADA JÁ IMPORTADA PASSA A SER SÓ DA EQUIPE.
 *
 * O defeito: `importar-corrente-citada.mjs` gravava cada mensagem recuperada como
 * `customer` + `visibility: 'public'`, e a nota de origem (`quote-nota-*`) também como
 * pública. O filtro da página de acompanhamento (`historicoPublico.js`) solta
 * `customer` que não seja 'internal' — então quem tivesse o link lia a conversa
 * inteira de antes do Serv3 entrar em cópia: nomes, e-mails, telefones, "valor
 * aprovado pela direção". O dono decidiu em 04/12/2026: só a equipe. O script de
 * importação já grava 'internal'; este cura as que entraram antes.
 *
 * ⚠️ CURA AS DUAS FONTES. O histórico mora no array `history` do documento E na
 * subcoleção `historyEntries` — e a rota pública lê a SUBCOLEÇÃO quando
 * `historySubcollectionReady` é true, ignorando o array (ver `separar-motivo-do-aviso.mjs`,
 * que aprendeu isso em 04/09). Curar só o array deixaria a página pública como está.
 *
 * Só toca no que o importador escreveu: `importedFromQuote: true` ou id `quote-nota-*`.
 * Mensagem recebida de verdade pela caixa do Serv3 não muda.
 *
 * ENSAIO POR PADRÃO, e IDEMPOTENTE (entrada já 'internal' não conta). Imprime só o id
 * da OS e contagens — nada de nome, e-mail ou texto.
 *
 *   node scripts/infra/corrente-so-equipe.mjs            # ensaio
 *   node scripts/infra/corrente-so-equipe.mjs --aplicar  # grava
 */

const APLICAR = process.argv.includes('--aplicar');
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';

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

const daCorrente = entrada =>
  Boolean(entrada) && (entrada.importedFromQuote === true || String(entrada.id || '').startsWith('quote-nota-'));
const exposta = entrada =>
  daCorrente(entrada) && String(entrada.visibility || '').trim().toLowerCase() !== 'internal';

// Histórico é superfície de auditoria: a entrada curada diz quando e por quem mudou.
const MARCA = { visibilityChangedAt: new Date(), visibilityChangedBy: 'infra:corrente:so-equipe' };

const db = connect();
console.log(`${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} — corrente citada importada que ainda sai na página pública`);

const tickets = await db.collection('tickets').get();
let osAfetadas = 0;
let totalArray = 0;
let totalSub = 0;

for (const doc of tickets.docs) {
  const doArray = (Array.isArray(doc.get('history')) ? doc.get('history') : []).filter(exposta).length;

  const sub = doc.ref.collection('historyEntries');
  const [importadas, notas] = await Promise.all([
    sub.where('importedFromQuote', '==', true).get(),
    sub.where('id', '>=', 'quote-nota-').where('id', '<', 'quote-nota-').get(),
  ]);
  const porCaminho = new Map([...importadas.docs, ...notas.docs].map(d => [d.ref.path, d]));
  const daSub = [...porCaminho.values()].filter(d => exposta(d.data()));

  if (doArray === 0 && daSub.length === 0) continue;
  osAfetadas += 1;
  totalArray += doArray;
  totalSub += daSub.length;
  console.log(`  ${doc.id}: ${daSub.length} na subcoleção, ${doArray} no histórico embutido`);
  if (!APLICAR) continue;

  for (let i = 0; i < daSub.length; i += 400) {
    const lote = db.batch();
    for (const d of daSub.slice(i, i + 400)) lote.update(d.ref, { visibility: 'internal', ...MARCA });
    await lote.commit();
  }
  if (doArray > 0) {
    // Em transação: o array pode ganhar entrada nova (e-mail chegando) no meio.
    await db.runTransaction(async tx => {
      const atual = await tx.get(doc.ref);
      const historico = Array.isArray(atual.get('history')) ? atual.get('history') : [];
      tx.update(doc.ref, {
        history: historico.map(entrada => (exposta(entrada) ? { ...entrada, visibility: 'internal', ...MARCA } : entrada)),
      });
    });
  }
}

console.log(`\n${osAfetadas} OS · ${totalSub} entradas na subcoleção · ${totalArray} no histórico embutido`);
console.log(APLICAR ? 'Gravado.' : 'Ensaio — nada foi escrito. Repita com --aplicar.');
process.exit(0);
