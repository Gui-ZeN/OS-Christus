import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';

/**
 * MEDIÇÃO (somente leitura): o que ainda alimenta os números legados do Financeiro e dos
 * Indicadores, antes de remodelá-los (F3.9/F3.10, decisões do dono em 15/12/2026).
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE. O dono aprovou TIRAR o que não tem mais produtor, mas só
 * depois de medir (ADR-013: sem denominador, "não é usado" não se conclui):
 *  1. O link de pagamento do Financeiro (`?view=finance&ticketId=`) nasce do e-mail
 *     `finance.payment`. Nada mais enfileira esse tipo; ainda há item pendente na fila?
 *  2. "Aguardando aprovação da manutenção" (validação) e "Aguardando pagamento" só entram
 *     por caminhos que a F2.0b fechou. Quantas OS ainda estão neles?
 *  3. "Em garantia": nenhuma tela grava `guarantee`. Quantas OS têm garantia, e vigente?
 *
 * Imprime SÓ contagens: nenhum id, assunto, nome ou e-mail. Nada é gravado.
 *
 * Uso (PowerShell):
 *   node scripts/infra/medir-legado-fin-ind.mjs
 */

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const VALIDACAO = 'Aguardando aprovação da manutenção';
const PAGAMENTO = 'Aguardando pagamento';

function connect() {
  if (getApps().length > 0) return getFirestore();
  if (EMULATOR) {
    initializeApp({ projectId: PROJECT_ID });
  } else {
    const serviceAccount = readServiceAccount(resolveCredentialsPath());
    initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id || PROJECT_ID });
  }
  return getFirestore();
}

function paraData(valor) {
  if (!valor) return null;
  if (typeof valor?.toDate === 'function') return valor.toDate();
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

async function main() {
  const db = connect();
  console.log(`Legado do Financeiro e dos Indicadores — ${EMULATOR ? `EMULADOR (${EMULATOR})` : `PRODUÇÃO (${PROJECT_ID})`}`);
  console.log('Só contagens; nada é gravado.\n');

  // 1. A fila de e-mails de pagamento.
  const fila = await db.collection('emailOutbox').where('type', '==', 'finance.payment').select('status').get();
  const porEstado = {};
  for (const doc of fila.docs) {
    const estado = String(doc.get('status') || 'pending');
    porEstado[estado] = (porEstado[estado] || 0) + 1;
  }
  console.log('E-MAIL DE PAGAMENTO (emailOutbox, type finance.payment)');
  console.log(`  total: ${fila.size}`);
  for (const [estado, n] of Object.entries(porEstado).sort()) console.log(`    ${estado}: ${n}`);
  const vivos = (porEstado.pending || 0) + (porEstado.failed || 0) + (porEstado.processing || 0);
  console.log(`  ainda podem sair (pending + failed + processing): ${vivos}`);

  // 2 e 3. As OS.
  const snap = await db.collection('tickets').select('status', 'guarantee').get();
  const agora = Date.now();
  let validacao = 0;
  let pagamento = 0;
  let comGarantia = 0;
  let garantiaVigente = 0;
  for (const doc of snap.docs) {
    const status = String(doc.get('status') || '');
    if (status === VALIDACAO) validacao += 1;
    if (status === PAGAMENTO) pagamento += 1;
    const garantia = doc.get('guarantee');
    if (garantia && typeof garantia === 'object') {
      comGarantia += 1;
      const fim = paraData(garantia.endAt);
      if (fim && fim.getTime() >= agora) garantiaVigente += 1;
    }
  }
  console.log(`\nOS (todas as ${snap.size})`);
  console.log(`  em "${VALIDACAO}": ${validacao}`);
  console.log(`  em "${PAGAMENTO}": ${pagamento}`);
  console.log(`  com garantia registrada: ${comGarantia} · vigente hoje: ${garantiaVigente}`);
}

main().catch(error => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
