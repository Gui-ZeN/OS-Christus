import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { telefoneUtilizavel } from '../../api/_lib/cobranca.js';

/**
 * MEDIÇÃO (somente leitura): a tela Hoje é usada ou só é a primeira tela que abre?
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE. No remodelamento de 12/2026 a Gestão vira a tela
 * inicial, e a Hoje (porta de entrada desde 13/08) perde esse lugar. Para decidir
 * entre manter, absorver na Gestão/OS/Terceiros ou aposentar, é preciso saber se o
 * que a Hoje sustenta — próxima ação, visitas, confirmação, cobrança de falta,
 * suspensão — é registrado de fato. O Serv3 não registra uso por tela; o que dá para
 * contar é o rastro desses registros.
 *
 * Imprime SÓ contagens: nenhum nome, e-mail, assunto ou id de OS. Nada é gravado.
 *
 * ⚠️ Escrita feita pelo desenvolvedor ou por conta de teste não é uso. Passe esses
 * e-mails em EXCLUIR_EMAILS (separados por vírgula) e eles saem das contagens de
 * escrita. Não ponha e-mail no código: o repositório é público.
 *
 * Uso (PowerShell):
 *   node scripts/infra/medir-uso-da-hoje.mjs                       (produção, 60 dias)
 *   node scripts/infra/medir-uso-da-hoje.mjs 90                    (janela de 90 dias)
 *   $env:EXCLUIR_EMAILS='dev@x.com,teste@x.com'; node scripts/infra/medir-uso-da-hoje.mjs
 */

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const DIAS = Math.max(1, Number(process.argv[2]) || 60);
const EXCLUIDOS = new Set(
  String(process.env.EXCLUIR_EMAILS || '')
    .split(',')
    .map(item => item.trim().toLowerCase())
    .filter(Boolean)
);
/** A escrita conta como uso? Sem autor registrado conta (não dá para excluir). */
const contaComoUso = autor => !EXCLUIDOS.has(String(autor || '').trim().toLowerCase());
const DIA_MS = 24 * 60 * 60 * 1000;
const ENCERRADAS = new Set(['Encerrada', 'Cancelada']);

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

/** Semana ISO-ish curta (segunda-feira em Fortaleza), só para agrupar. */
function semanaDe(data) {
  const fortaleza = new Date(data.getTime() - 3 * 60 * 60 * 1000);
  const dia = (fortaleza.getUTCDay() + 6) % 7;
  const segunda = new Date(Date.UTC(fortaleza.getUTCFullYear(), fortaleza.getUTCMonth(), fortaleza.getUTCDate() - dia));
  return segunda.toISOString().slice(0, 10);
}

function contar(mapa, chave) {
  mapa.set(chave, (mapa.get(chave) || 0) + 1);
}

function imprimirMapa(titulo, mapa) {
  console.log(`  ${titulo}:`);
  if (mapa.size === 0) {
    console.log('    (nenhum)');
    return;
  }
  for (const [chave, n] of [...mapa.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
    console.log(`    ${chave}: ${n}`);
  }
}

async function main() {
  const db = connect();
  const agora = new Date();
  const desde = new Date(agora.getTime() - DIAS * DIA_MS);
  console.log(`Medição de uso da tela Hoje — ${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} (${PROJECT_ID})`);
  console.log(`Janela: últimos ${DIAS} dias (desde ${desde.toISOString().slice(0, 10)}). Só contagens; nada é gravado.\n`);

  // ── OS: próxima ação e suspensão ──────────────────────────────────────────────
  console.log(`Escritas de ${EXCLUIDOS.size} conta(s) excluída(s) das contagens de uso.\n`);
  const tickets = await db
    .collection('tickets')
    .select('status', 'nextAction', 'attention', 'attentionOverride', 'operationalAttention')
    .get();
  const sugestoesPorResolucao = new Map();
  const sugestoesPorTipo = new Map();
  let sugestoesVigentes = 0;
  let correcoesNaJanela = 0;
  let abertas = 0;
  let abertasComProxima = 0;
  let proximaVencida = 0;
  let proximaFutura = 0;
  let proximaCriadaNaJanela = 0;
  let proximaComVisita = 0;
  let suspensasValendo = 0;
  let suspensaoNaJanela = 0;
  const quemCriaProxima = new Set();
  const proximaPorSemana = new Map();
  for (const doc of tickets.docs) {
    const t = doc.data();
    const aberta = !ENCERRADAS.has(String(t.status || ''));
    if (aberta) abertas += 1;
    const proxima = t.nextAction;
    if (proxima && proxima.what) {
      const due = paraData(proxima.dueAt);
      const criada = paraData(proxima.createdAt);
      if (aberta) {
        abertasComProxima += 1;
        if (due && due < agora) proximaVencida += 1;
        if (due && due >= agora) proximaFutura += 1;
      }
      if (proxima.commitmentId) proximaComVisita += 1;
      if (criada && criada >= desde && contaComoUso(proxima.createdBy)) {
        proximaCriadaNaJanela += 1;
        contar(proximaPorSemana, semanaDe(criada));
        if (proxima.createdBy) quemCriaProxima.add(String(proxima.createdBy).toLowerCase());
      }
    }
    const att = t.attention;
    if (att && att.reason) {
      const revisao = paraData(att.reviewAt);
      if (aberta && revisao && revisao >= agora) suspensasValendo += 1;
      const quando = paraData(att.setAt);
      if (quando && quando >= desde && contaComoUso(att.setBy)) suspensaoNaJanela += 1;
    }
    // Sugestão do sistema (o que a Hoje mostra com Feito · Amanhã · +3 dias · Não se aplica).
    if (aberta && t.operationalAttention && t.operationalAttention.kind) sugestoesVigentes += 1;
    const correcao = t.attentionOverride;
    const corrigidaEm = paraData(correcao?.changedAt);
    if (correcao && corrigidaEm && corrigidaEm >= desde && contaComoUso(correcao.changedBy)) {
      correcoesNaJanela += 1;
      contar(sugestoesPorResolucao, String(correcao.resolution || (correcao.dismissed ? 'dispensada' : 'adiada/sem motivo')));
      contar(sugestoesPorTipo, String(correcao.kind || t.operationalAttention?.kind || '(sem tipo)'));
    }
  }
  console.log('OS');
  console.log(`  total: ${tickets.size} · abertas: ${abertas}`);
  console.log(`  abertas com próxima ação: ${abertasComProxima} (vencida: ${proximaVencida} · futura: ${proximaFutura})`);
  console.log(`  próximas ações criadas na janela: ${proximaCriadaNaJanela} · por ${quemCriaProxima.size} pessoa(s) distinta(s)`);
  console.log(`  próximas ações ligadas a uma visita (todas): ${proximaComVisita}`);
  console.log(`  suspensas valendo agora: ${suspensasValendo} · suspensões registradas na janela: ${suspensaoNaJanela}`);
  imprimirMapa('próximas ações criadas por semana', proximaPorSemana);
  console.log(`  sugestões do sistema vigentes em OS abertas: ${sugestoesVigentes}`);
  console.log(`  sugestões corrigidas na janela (botões da Hoje): ${correcoesNaJanela}`);
  imprimirMapa('correções por resolução', sugestoesPorResolucao);
  imprimirMapa('correções por tipo de sugestão', sugestoesPorTipo);

  // ── Visitas (compromissos) ────────────────────────────────────────────────────
  const visitas = await db.collection('commitments').get();
  const porEstado = new Map();
  const porDesfecho = new Map();
  const criadasPorSemana = new Map();
  let criadasNaJanela = 0;
  let confirmadasNaJanela = 0;
  let comVendorId = 0;
  let comVendorName = 0;
  let comCobranca = 0;
  let tentativasDeCobranca = 0;
  let cobrancaNaJanela = 0;
  let cobrancaComDesfecho = 0;
  let canceladasNaJanela = 0;
  let confirmadasPelaSede = 0;
  let confirmadasPelaTela = 0;
  let comStartNaJanela = 0;
  const quemCriaVisita = new Set();
  const quemConfirma = new Set();
  for (const doc of visitas.docs) {
    const v = doc.data();
    const criada = paraData(v.createdAt);
    const confirmada = paraData(v.confirmedAt);
    const inicio = paraData(v.startAt);
    if (inicio && inicio >= desde && inicio <= agora) comStartNaJanela += 1;
    if (criada && criada >= desde && contaComoUso(v.createdBy)) {
      criadasNaJanela += 1;
      contar(criadasPorSemana, semanaDe(criada));
      contar(porEstado, String(v.state || '(sem estado)'));
      if (v.outcome) contar(porDesfecho, String(v.outcome));
      if (v.createdBy) quemCriaVisita.add(String(v.createdBy).toLowerCase());
      if (v.state === 'cancelado' || v.state === 'cancelada') canceladasNaJanela += 1;
    }
    if (confirmada && confirmada >= desde) {
      // Canal: o link da sede grava `confirmationEvents` com via 'link-da-sede'; a
      // confirmação pela tela (Veio · Não veio na Hoje) só grava confirmedBy/At.
      const eventos = Array.isArray(v.confirmationEvents) ? v.confirmationEvents : [];
      const pelaSede = eventos.some(e => e?.via === 'link-da-sede');
      if (pelaSede) {
        confirmadasPelaSede += 1;
        confirmadasNaJanela += 1;
      } else if (contaComoUso(v.confirmedBy)) {
        confirmadasPelaTela += 1;
        confirmadasNaJanela += 1;
        if (v.confirmedBy) quemConfirma.add(String(v.confirmedBy).toLowerCase());
      }
    }
    if (v.vendorId) comVendorId += 1;
    if (String(v.vendorName || '').trim()) comVendorName += 1;
    const cobrancas = Array.isArray(v.cobrancas) ? v.cobrancas : [];
    if (cobrancas.length) comCobranca += 1;
    tentativasDeCobranca += cobrancas.length;
    for (const c of cobrancas) {
      const quando = paraData(c?.em || c?.at || c?.createdAt);
      if (quando && quando >= desde && contaComoUso(c?.por)) {
        cobrancaNaJanela += 1;
        if (c?.desfecho) cobrancaComDesfecho += 1;
      }
    }
  }
  console.log('\nVISITAS (compromissos)');
  console.log(`  total (todas): ${visitas.size} · com vendorId: ${comVendorId} · com nome do terceiro digitado: ${comVendorName}`);
  console.log(`  criadas na janela: ${criadasNaJanela} · por ${quemCriaVisita.size} pessoa(s) distinta(s) · canceladas: ${canceladasNaJanela}`);
  console.log(`  visitas com horário dentro da janela (já passadas): ${comStartNaJanela}`);
  console.log(`  confirmadas na janela (chegou/não chegou): ${confirmadasNaJanela} · pelo link da sede: ${confirmadasPelaSede} · pela tela: ${confirmadasPelaTela} (${quemConfirma.size} pessoa(s))`);
  console.log(`  com cobrança de falta (todas): ${comCobranca} · tentativas (todas): ${tentativasDeCobranca} · tentativas na janela: ${cobrancaNaJanela} · com desfecho: ${cobrancaComDesfecho}`);
  imprimirMapa('estado das criadas na janela', porEstado);
  imprimirMapa('desfecho das criadas na janela', porDesfecho);
  imprimirMapa('visitas criadas por semana', criadasPorSemana);

  // ── Terceiros: dá para cobrar pelo WhatsApp? ──────────────────────────────────
  // Se quase nenhum terceiro tem número legível, cobrança baixa mede fluxo travado,
  // não falta de necessidade (ressalva do `operacao`, ADR-013).
  const vendors = await db.collection('vendors').select('contact', 'active').get();
  let vendorsAtivos = 0;
  let comNumero = 0;
  for (const doc of vendors.docs) {
    const v = doc.data();
    if (v.active === false) continue;
    vendorsAtivos += 1;
    if (telefoneUtilizavel(v.contact)) comNumero += 1;
  }
  console.log('\nTERCEIROS');
  console.log(`  ativos: ${vendorsAtivos} · com telefone legível para o botão Cobrar: ${comNumero}`);

  // ── Auditoria: ações ligadas à agenda na janela ───────────────────────────────
  const logs = await db.collection('auditLogs').where('createdAt', '>=', desde).select('action', 'actor').get();
  const acoes = new Map();
  for (const doc of logs.docs) {
    const dados = doc.data();
    const acao = String(dados.action || '');
    const autor = typeof dados.actor === 'string' ? dados.actor : dados.actor?.email;
    if (!contaComoUso(autor)) continue;
    if (/commit|visita|next|proxima|attention|suspen|agenda|cobran/i.test(acao)) contar(acoes, acao);
  }
  console.log('\nAUDITORIA na janela (ações ligadas à agenda)');
  console.log(`  registros de auditoria lidos na janela: ${logs.size}`);
  imprimirMapa('por ação', acoes);
}

main().catch(error => {
  console.error('Falha na medição:', error?.message || error);
  process.exitCode = 1;
});
