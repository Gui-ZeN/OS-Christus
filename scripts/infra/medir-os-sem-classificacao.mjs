import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
// A REGRA do servidor, importada (não copiada): o veredito aqui é o da troca de etapa.
import { conferirClassificacao, exigeClassificacao } from '../../api/_lib/transicaoDeEtapa.js';
import { ETAPA, etapaDe } from '../../api/_lib/etapas.js';

/**
 * MEDIÇÃO (somente leitura): OS de Orçamento em diante cuja classificação gravada NÃO
 * passa na conferência da troca de etapa.
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE (10/12/2026). Desde a F2.0 (`6778e6d`), todo destino de
 * Orçamento em diante exige o serviço classificado — e a conferência vale para a
 * classificação JÁ GRAVADA (`transicaoDeEtapa.js`, `conferirClassificacao`): macro e
 * serviço existem no catálogo, ativos, e o serviço é daquele macro. Antes, o PATCH
 * aceitava qualquer id. Uma OS que já está em Orçamento, Contratação, Aguardando
 * execução ou Em execução e não passa leva 409 `sem-classificacao` na PRÓXIMA troca de
 * etapa até alguém classificar. Este script conta quantas são, ANTES do deploy.
 *
 * O veredito é o de `conferirClassificacao` (a mesma função do servidor, lendo pelo
 * `db` em vez da transação). O MOTIVO impresso é só diagnóstico, montado do catálogo
 * lido uma vez.
 *
 * Concluída também exige classificação como DESTINO, mas OS encerrada não "avança": só
 * aparece na contagem informativa (reabrir para Em análise é livre). Cancelada e as
 * etapas de antes (Nova OS, Em análise) não exigem nada.
 *
 * Imprime contagens e os IDs das OS em aberto afetadas (para reclassificar): nenhum
 * nome, e-mail, assunto ou texto. Nada é gravado.
 *
 * Uso (PowerShell, na pasta do projeto):
 *   node scripts/infra/medir-os-sem-classificacao.mjs
 */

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

const incrementar = (mapa, chave) => mapa.set(chave, (mapa.get(chave) || 0) + 1);
const ETAPAS_EM_ABERTO = [ETAPA.ORCAMENTO, ETAPA.CONTRATACAO, ETAPA.AGUARDANDO_EXECUCAO, ETAPA.EXECUCAO];

/** Por que não passou — só para orientar quem vai reclassificar. */
function motivo(os, macros, servicos) {
  const macroId = typeof os.macroServiceId === 'string' ? os.macroServiceId : '';
  const servicoId = typeof os.serviceCatalogId === 'string' ? os.serviceCatalogId : '';
  if (!macroId && !servicoId) return 'sem classificação';
  if (!macroId || !servicoId) return 'classificação pela metade';
  const macro = macros.get(macroId);
  const servico = servicos.get(servicoId);
  if (!macro || !servico) return 'id fora do catálogo';
  if (macro.active === false || servico.active === false) return 'macro ou serviço desativado';
  if (servico.macroServiceId !== macroId) return 'serviço de outro macro';
  return 'id em formato inválido';
}

async function main() {
  const db = connect();
  const projeto = getApps()[0].options.projectId;
  console.log(`OS sem classificação válida — ${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} (${projeto})`);
  console.log('Só leitura; nada é gravado.\n');

  const [macros, servicos] = await Promise.all(
    ['macroServices', 'serviceCatalog'].map(async nome =>
      new Map((await db.collection(nome).get()).docs.map(d => [d.id, d.data() || {}]))
    )
  );
  const todas = await db.collection('tickets').select('status', 'macroServiceId', 'serviceCatalogId').get();

  const exigem = new Map(); // etapa → n (todas as que exigem)
  const falham = new Map(); // etapa → n
  const porMotivo = new Map(); // motivo → n (só em aberto)
  const presas = []; // { id, etapa, motivo }
  for (const doc of todas.docs) {
    const os = doc.data() || {};
    if (!exigeClassificacao(os.status)) continue;
    const etapa = etapaDe(os.status);
    incrementar(exigem, etapa);
    const conferida = await conferirClassificacao(db, db, {
      macroServiceId: os.macroServiceId,
      serviceCatalogId: os.serviceCatalogId,
    });
    if (conferida.ok) continue;
    incrementar(falham, etapa);
    if (ETAPAS_EM_ABERTO.includes(etapa)) {
      const m = motivo(os, macros, servicos);
      incrementar(porMotivo, m);
      presas.push({ id: doc.id, etapa, motivo: m });
    }
  }

  console.log(`OS no banco: ${todas.size}; catálogo: ${macros.size} macros, ${servicos.size} serviços.\n`);
  console.log('Por etapa (exigem classificação → NÃO passam):');
  for (const etapa of [...ETAPAS_EM_ABERTO, ETAPA.CONCLUIDA]) {
    const rotulo = etapa === ETAPA.CONCLUIDA ? `${etapa} (informativo: encerrada não avança)` : etapa;
    console.log(`  ${rotulo}: ${exigem.get(etapa) || 0} → ${falham.get(etapa) || 0}`);
  }

  console.log(`\nEm aberto que levariam 409 sem-classificacao na próxima troca de etapa: ${presas.length}`);
  for (const [m, n] of [...porMotivo.entries()].sort()) console.log(`  ${m}: ${n}`);
  if (presas.length > 0) {
    console.log('\nPara reclassificar (abrir a OS e escolher macro e serviço):');
    for (const p of presas.sort((a, b) => a.id.localeCompare(b.id))) console.log(`  ${p.id} — ${p.etapa} — ${p.motivo}`);
  }
}

main().catch(error => {
  console.error('Falha na medição:', error?.message || error);
  process.exitCode = 1;
});
