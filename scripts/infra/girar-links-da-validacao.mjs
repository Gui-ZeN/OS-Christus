/**
 * GIRA A CHAVE DE ACOMPANHAMENTO DAS OS EM VALIDAÇÃO E REENVIA O LINK A QUEM ABRIU.
 *
 * Por quê, o que grava e como é idempotente: `girarLinksDaValidacao.mjs`.
 *
 *   node scripts/infra/girar-links-da-validacao.mjs                       # simulação (padrão)
 *   node scripts/infra/girar-links-da-validacao.mjs --aplicar             # grava e enfileira
 *   node scripts/infra/girar-links-da-validacao.mjs --aplicar --rodada=a5-2026-12b
 *
 * Credencial: conta de serviço do projeto de produção em GOOGLE_APPLICATION_CREDENTIALS
 * ou em `.secrets/firebase-admin.json` (como os outros scripts de `scripts/infra`).
 *
 * A simulação só lê: lista id e sede das OS que seriam giradas, sem gravar e sem e-mail.
 * OS sem e-mail de quem abriu também são giradas, mas sem aviso: saem no bloco "link
 * trocado sem aviso — reenviar pela Caixa".
 * O console não mostra e-mail nem chave — só o id da OS e a sede.
 * O e-mail sai pelo worker da outbox (cron), não por este script.
 */
import process from 'node:process';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveCredentialsPath, readServiceAccount } from './shared-auth.mjs';
import { RODADA_PADRAO, girarLinksDaValidacao, rodadaValida } from './girarLinksDaValidacao.mjs';

const APLICAR = process.argv.includes('--aplicar');
const rodada = (process.argv.find(a => a.startsWith('--rodada=')) || '').slice('--rodada='.length) || RODADA_PADRAO;
if (!rodadaValida(rodada)) {
  console.error('--rodada inválida: letras minúsculas, números e hífen (3 a 40).');
  process.exit(2);
}

const contaDeServico = readServiceAccount(resolveCredentialsPath());
initializeApp({ credential: cert(contaDeServico) });
const db = getFirestore();

console.log(`projeto: ${contaDeServico.project_id} · rodada: ${rodada} · ${APLICAR ? 'APLICANDO' : 'simulação (nada é gravado)'}\n`);
const r = await girarLinksDaValidacao(db, { aplicar: APLICAR, rodada });

console.log(`OS em validação com e-mail de quem abriu: ${r.alvos.length}`);
for (const { id, sede } of r.alvos) console.log(`  ${id}  ${sede}`);
if (r.semEmail.length && !APLICAR) {
  console.log(`\nSEM e-mail válido de quem abriu — a chave SERÁ trocada, sem aviso (reenviar pela Caixa): ${r.semEmail.length}`);
  for (const { id, sede } of r.semEmail) console.log(`  ${id}  ${sede}`);
}
if (APLICAR) {
  console.log(`\ngiradas agora, com aviso na fila: ${r.giradas.length}`);
  for (const id of r.giradas) console.log(`  ${id}`);
  if (r.giradasSemAviso.length) {
    console.log(`\nlink trocado sem aviso — reenviar pela Caixa: ${r.giradasSemAviso.length}`);
    for (const { id, sede } of r.giradasSemAviso) console.log(`  ${id}  ${sede}`);
  }
  if (r.puladas.length) {
    console.log(`puladas: ${r.puladas.length}`);
    for (const { id, motivo } of r.puladas) console.log(`  ${id}  ${motivo}`);
  }
  console.log('\nOs avisos estão na outbox (emailOutbox, `<OS>__link-girado-<rodada>`); o cron os entrega.');
} else {
  console.log('\nNada foi gravado. Para aplicar: --aplicar');
}
