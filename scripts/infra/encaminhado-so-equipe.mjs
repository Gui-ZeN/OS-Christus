import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { ehEncaminhamento, extractInboundMessageBody } from '../../api/_lib/inboundBody.js';
import { buildInboundHistoryId } from '../../api/_lib/emailThreading.js';

/**
 * O CORPO DE E-MAIL ENCAMINHADO JÁ GRAVADO PASSA A SER SÓ DA EQUIPE.
 *
 * O defeito: quem encaminha entrega a conversa de outras pessoas, e ela entrava no
 * histórico como `customer` público — a página de acompanhamento, um link que se
 * repassa, mostrava nomes, telefones e valores. O dono decidiu em 04/12/2026: só a
 * equipe. O recebimento já grava 'internal' (`ehEncaminhamento`); este cura o passado.
 *
 * Como acha a entrada, a partir do e-mail cru (o histórico guarda só o texto limpo):
 *  - `ticketInbound` (todo e-mail que caiu numa OS): a resposta anexada tem id
 *    `mail-<Message-Id>`; o e-mail que CRIOU a OS virou `<OS>-c1`.
 *  - `inboundDropped` resolvido como 'virou-os' (a Triagem criou a OS): a `c1`.
 *  A `c1` só é tocada quando é comprovadamente daquele e-mail: o texto é o que o
 *  extrator tira dele, OU ela nasceu até 5 minutos dele. Sem isso, a OS aberta pelo
 *  formulário que depois recebeu um encaminhamento perderia o texto do próprio
 *  solicitante na página.
 *
 * ⚠️ CURA AS DUAS FONTES — o array `history` e a subcoleção `historyEntries`. A rota
 * pública lê a subcoleção quando `historySubcollectionReady` é true; curar só o array
 * deixaria a página como está (ver `corrente-so-equipe.mjs`).
 *
 * ENSAIO POR PADRÃO, e IDEMPOTENTE. Imprime só o id da OS e contagens.
 *
 *   node scripts/infra/encaminhado-so-equipe.mjs            # ensaio
 *   node scripts/infra/encaminhado-so-equipe.mjs --aplicar  # grava
 */

const APLICAR = process.argv.includes('--aplicar');
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const JANELA_DA_C1_MS = 5 * 60 * 1000;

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

const emMs = valor => {
  if (!valor) return null;
  if (typeof valor.toMillis === 'function') return valor.toMillis();
  const ms = new Date(valor).getTime();
  return Number.isFinite(ms) ? ms : null;
};
const publica = entrada => String(entrada?.visibility || '').trim().toLowerCase() !== 'internal';

const MARCA = { visibilityChangedAt: new Date(), visibilityChangedBy: 'infra:encaminhado:so-equipe' };

const db = connect();
console.log(`${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} — corpo encaminhado que ainda sai na página pública`);

// OS → { ids: Set (mail-*), c1: [{ texto, quando }] }
const porOs = new Map();
const daOs = id => {
  if (!porOs.has(id)) porOs.set(id, { ids: new Set(), c1: [] });
  return porOs.get(id);
};
let encaminhamentos = 0;

for (const doc of (await db.collection('ticketInbound').get()).docs) {
  const e = doc.data() || {};
  const ticketId = String(e.ticketId || '').trim().toUpperCase();
  if (!ticketId || !ehEncaminhamento(e)) continue;
  encaminhamentos += 1;
  const alvo = daOs(ticketId);
  // Os dois caminhos que gravam `mail-*`: o recebimento (Message-Id) e a recuperação
  // (Message-Id ou, sem ele, o id deste documento).
  alvo.ids.add(buildInboundHistoryId(e.messageId || doc.id));
  alvo.c1.push({ texto: extractInboundMessageBody(e.text, e.html), quando: emMs(e.createdAt) });
}

// ⚠️ A fila guarda o corpo JÁ EXTRAÍDO, sem a linha "Forwarded message": o veredito
// confiável é o campo `encaminhamento`, decidido no e-mail cru. Item anterior ao campo
// só se reconhece pelo assunto ou pelo cabeçalho no topo — o encaminhamento que só o
// marcador denunciava NÃO é recuperável com o que está gravado (seguranca, 04/12/2026).
const daTriagem = await db.collection('inboundDropped').where('resolution', '==', 'virou-os').get();
let triagemSemVeredito = 0;
for (const doc of daTriagem.docs) {
  const e = doc.data() || {};
  const ticketId = String(e.resolvedTicketId || '').trim().toUpperCase();
  if (!ticketId) continue;
  const temVeredito = typeof e.encaminhamento === 'boolean';
  if (!temVeredito) triagemSemVeredito += 1;
  if (!(temVeredito ? e.encaminhamento : ehEncaminhamento({ subject: e.subject, text: e.text, html: '' }))) continue;
  encaminhamentos += 1;
  // A c1 da Triagem nasce com a data do E-MAIL (`receivedAt`), não com a do clique.
  daOs(ticketId).c1.push({ texto: extractInboundMessageBody(e.text, ''), quando: emMs(e.receivedAt || e.createdAt) });
}

let osAfetadas = 0;
let totalArray = 0;
let totalSub = 0;

for (const [ticketId, alvo] of porOs) {
  const ref = db.collection('tickets').doc(ticketId);
  const c1 = `${ticketId}-c1`;
  const ehAlvo = entrada => {
    if (!entrada || !publica(entrada)) return false;
    if (alvo.ids.has(entrada.id)) return true;
    if (entrada.id !== c1) return false;
    const texto = String(entrada.text || '').trim();
    const quando = emMs(entrada.time);
    return alvo.c1.some(c => (c.texto && c.texto.trim() === texto)
      || (quando !== null && c.quando !== null && Math.abs(quando - c.quando) <= JANELA_DA_C1_MS));
  };

  const snap = await ref.get();
  if (!snap.exists) continue;
  const doArray = (Array.isArray(snap.get('history')) ? snap.get('history') : []).filter(ehAlvo).length;

  const procurados = [...alvo.ids, c1];
  const daSub = [];
  for (let i = 0; i < procurados.length; i += 30) {
    const lote = await ref.collection('historyEntries').where('id', 'in', procurados.slice(i, i + 30)).get();
    daSub.push(...lote.docs.filter(d => ehAlvo(d.data())));
  }

  if (doArray === 0 && daSub.length === 0) continue;
  osAfetadas += 1;
  totalArray += doArray;
  totalSub += daSub.length;
  console.log(`  ${ticketId}: ${daSub.length} na subcoleção, ${doArray} no histórico embutido`);
  if (!APLICAR) continue;

  for (let i = 0; i < daSub.length; i += 400) {
    const lote = db.batch();
    for (const d of daSub.slice(i, i + 400)) lote.update(d.ref, { visibility: 'internal', ...MARCA });
    await lote.commit();
  }
  if (doArray > 0) {
    // Em transação: o array pode ganhar entrada nova (e-mail chegando) no meio.
    await db.runTransaction(async tx => {
      const atual = await tx.get(ref);
      const historico = Array.isArray(atual.get('history')) ? atual.get('history') : [];
      tx.update(ref, {
        history: historico.map(entrada => (ehAlvo(entrada) ? { ...entrada, visibility: 'internal', ...MARCA } : entrada)),
      });
    });
  }
}

console.log(`\n${encaminhamentos} e-mails encaminhados · ${osAfetadas} OS · ${totalSub} entradas na subcoleção · ${totalArray} no histórico embutido`);
console.log(`${triagemSemVeredito} OS criadas pela Triagem antes do campo \`encaminhamento\`: nelas só o assunto e o cabeçalho no topo são reconhecidos.`);
console.log(APLICAR ? 'Gravado.' : 'Ensaio — nada foi escrito. Repita com --aplicar.');
process.exit(0);
