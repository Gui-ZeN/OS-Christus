import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';

/**
 * MEDIÇÃO (somente leitura): o que só a Caixa faz é usado? (F3.0 do remodelamento)
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE (10/12/2026). A Caixa some na virada (ADR-030) e o que
 * só ela faz precisa de casa no detalhe da OS — ou de uma decisão de não portar. O dono
 * aceitou portar POR MEDIÇÃO: editar a hora de uma mensagem, "Aguardo retorno",
 * @menção e o sino de notificações (recomendações do `arquitetura`, Q2/Q9/Q10/Q11).
 * Duplicar e formatação entram para dar o denominador. E a sincronização do Gmail: a
 * Caixa aberta a dispara a cada 60 s, e sem a Caixa o e-mail que chega só vira OS se o
 * agendador externo (ou o push do Gmail) estiver vivo.
 *
 * O Serv3 não registra uso por tela; o que se conta é o RASTRO de cada recurso:
 *  - duplicar ........ entrada "OS duplicada para …" na OS de origem
 *  - editar a hora ... `tickets.update` na auditoria em que uma entrada do histórico
 *                      mudou de hora. PISO: a auditoria guarda só as últimas entradas,
 *                      e a edição de entrada antiga não aparece.
 *  - aguardo retorno . `followUpRequestedAt` nas OS (o campo é zerado ao desmarcar)
 *  - formatação/foto/@: texto das entradas da EQUIPE (`tech` e `internal`) — o que o
 *                      solicitante escreve por e-mail não conta
 *  - notificações .... `readAt` por pessoa. Clique e "marcar todas" gravam o mesmo
 *                      campo; leitura sozinha naquele instante = clique provável,
 *                      várias no mesmo instante = "marcar todas".
 *  - sincronização ... `emailEvents` do tipo `sync` (TTL de 90 dias), por origem
 *                      (`push` do Gmail, renovação do watch, rodada comum) e por hora.
 *                      A rodada comum não grava quem disparou: fora do horário de
 *                      trabalho ninguém tem a Caixa aberta, então quem roda ali é o
 *                      agendador.
 *
 * Imprime SÓ contagens: nenhum nome, e-mail, assunto, texto ou id de OS. Nada é gravado.
 *
 * ⚠️ Uso do desenvolvedor ou de conta de teste não é uso. Passe nomes ou e-mails em
 * EXCLUIR (separados por vírgula): saem das contagens por autor. Não ponha nome no
 * código: o repositório é público.
 *
 * Uso (PowerShell):
 *   node scripts/infra/medir-uso-da-caixa.mjs                (produção, 60 dias)
 *   node scripts/infra/medir-uso-da-caixa.mjs 90             (janela de 90 dias)
 *   $env:EXCLUIR='Nome Sobrenome,dev@x.com'; node scripts/infra/medir-uso-da-caixa.mjs
 */

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const DIAS = Math.max(1, Number(process.argv[2]) || 60);
const DIA_MS = 24 * 60 * 60 * 1000;
const EXCLUIDOS = new Set(
  String(process.env.EXCLUIR || process.env.EXCLUIR_EMAILS || '')
    .split(',')
    .map(item => item.trim().toLowerCase())
    .filter(Boolean)
);
const chave = valor => String(valor || '').trim().toLowerCase();
const excluido = (...autores) => autores.some(a => a && EXCLUIDOS.has(chave(a)));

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
  if (typeof valor === 'object' && typeof valor._seconds === 'number') return new Date(valor._seconds * 1000);
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

/** Hora e dia da semana em Fortaleza (UTC−3, sem horário de verão). */
function emFortaleza(data) {
  const f = new Date(data.getTime() - 3 * 60 * 60 * 1000);
  return { hora: f.getUTCHours(), diaDaSemana: f.getUTCDay() };
}
const horarioDeTrabalho = data => {
  const { hora, diaDaSemana } = emFortaleza(data);
  return diaDaSemana >= 1 && diaDaSemana <= 5 && hora >= 7 && hora < 19;
};

const linha = (rotulo, n, pessoas) => console.log(`  ${rotulo}: ${n}${pessoas === undefined ? '' : ` · por ${pessoas} pessoa(s) distinta(s)`}`);

// O que a Caixa insere no texto (InboxView: applyFormatting, inserir foto, @menção).
const NEGRITO = /\*\*[^*\n]+\*\*/;
const ITALICO = /(^|[^*])\*[^*\s][^*\n]*\*(?!\*)/;
const LISTA = /^- \S/m;
const FOTO_NO_TEXTO = /📷 [^\n]*: https?:\/\//;
const MENCAO = /(^|\s)@\p{L}/u;

async function main() {
  const db = connect();
  const projeto = getApps()[0].options.projectId;
  const desde = new Date(Date.now() - DIAS * DIA_MS);
  const naJanela = data => data && data >= desde;
  console.log(`Medição de uso da Caixa — ${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} (${projeto})`);
  console.log(`Janela: últimos ${DIAS} dias (desde ${desde.toISOString().slice(0, 10)}). Só contagens; nada é gravado.`);
  if (EXCLUIDOS.size > 0) console.log(`${EXCLUIDOS.size} nome(s)/e-mail(s) excluído(s) das contagens por autor.`);

  // ── Histórico: subcoleção, ou o array embutido nas OS ainda não migradas ─────────
  const tickets = await db.collection('tickets').select('historySubcollectionReady', 'followUpRequestedAt', 'status').get();
  const entradas = (await db.collectionGroup('historyEntries').get()).docs.map(d => d.data() || {});
  const naoMigradas = tickets.docs.filter(d => d.data().historySubcollectionReady !== true);
  for (const doc of naoMigradas) {
    const cheio = await db.collection('tickets').doc(doc.id).get();
    const historico = cheio.data()?.history;
    if (Array.isArray(historico)) entradas.push(...historico);
  }
  const daJanela = entradas.filter(e => naJanela(paraData(e.time)));
  const daEquipe = daJanela.filter(e => (e.type === 'tech' || e.type === 'internal') && !excluido(e.sender));

  console.log(`\nHISTÓRICO`);
  console.log(`  OS: ${tickets.size} (${naoMigradas.length} com histórico ainda embutido) · entradas na janela: ${daJanela.length}`);

  // Duplicar
  const duplicacoes = daJanela.filter(e => /^OS duplicada (para|como) /.test(String(e.text || '')) && !excluido(e.sender));
  console.log('\nDUPLICAR OS');
  linha('duplicações na janela', duplicacoes.length, new Set(duplicacoes.map(e => chave(e.sender))).size);

  // Formatação, foto no texto, @menção
  console.log('\nESCREVER (entradas da equipe na janela: ' + daEquipe.length + ')');
  for (const [rotulo, regra] of [
    ['negrito (**)', NEGRITO],
    ['itálico (*)', ITALICO],
    ['lista (- )', LISTA],
    ['foto no texto (📷 … : link)', FOTO_NO_TEXTO],
    ['@menção', MENCAO],
  ]) {
    const com = daEquipe.filter(e => regra.test(String(e.text || '')));
    linha(rotulo, com.length, new Set(com.map(e => chave(e.sender))).size);
  }

  // ── Editar a hora de uma mensagem (auditoria) ────────────────────────────────
  const logs = await db.collection('auditLogs').where('createdAt', '>=', desde).get();
  let edicoesDeHora = 0;
  const quemEditou = new Set();
  for (const doc of logs.docs) {
    const log = doc.data() || {};
    if (log.action !== 'tickets.update' || excluido(log.actor)) continue;
    const antes = new Map((Array.isArray(log.before?.history) ? log.before.history : []).map(e => [e?.id, paraData(e?.time)?.getTime()]));
    const mudou = (Array.isArray(log.after?.history) ? log.after.history : []).some(e => {
      const t0 = antes.get(e?.id);
      const t1 = paraData(e?.time)?.getTime();
      return e?.id && t0 !== undefined && t1 !== undefined && t0 !== t1;
    });
    if (mudou) {
      edicoesDeHora += 1;
      quemEditou.add(chave(log.actor));
    }
  }
  console.log('\nEDITAR A HORA DE UMA MENSAGEM (piso: só a janela recente do histórico entra na auditoria)');
  linha('edições na janela', edicoesDeHora, quemEditou.size);
  console.log(`  registros de auditoria lidos: ${logs.size}`);

  // ── Aguardo retorno ─────────────────────────────────────────────────────────
  const aguardando = tickets.docs.map(d => d.data()).filter(t => paraData(t.followUpRequestedAt));
  console.log('\nAGUARDO RETORNO (Gestão antiga › Conversa)');
  linha('OS marcadas agora', aguardando.length);
  linha('marcadas dentro da janela', aguardando.filter(t => naJanela(paraData(t.followUpRequestedAt))).length);

  // ── Notificações: clique provável × "marcar todas" ───────────────────────────
  const usuarios = new Map((await db.collection('users').select('name', 'email').get()).docs.map(d => [d.id, d.data()]));
  const estados = await db.collectionGroup('notificationStates').get();
  const porInstante = new Map(); // "uid|ms" → n
  let dispensadas = 0;
  for (const doc of estados.docs) {
    const e = doc.data() || {};
    const uid = e.userId || doc.ref.parent.parent?.id;
    const u = usuarios.get(uid) || {};
    if (excluido(u.name, u.email)) continue;
    if (naJanela(paraData(e.dismissedAt))) dispensadas += 1;
    const lida = paraData(e.readAt);
    if (!naJanela(lida)) continue;
    const k = `${uid}|${lida.getTime()}`;
    porInstante.set(k, (porInstante.get(k) || 0) + 1);
  }
  const sozinhas = [...porInstante.entries()].filter(([, n]) => n === 1);
  const emLote = [...porInstante.entries()].filter(([, n]) => n > 1);
  console.log('\nSINO DE NOTIFICAÇÕES');
  linha('lidas uma a uma (clique provável)', sozinhas.length, new Set(sozinhas.map(([k]) => k.split('|')[0])).size);
  linha('"marcar todas" acionado', emLote.length, new Set(emLote.map(([k]) => k.split('|')[0])).size);
  linha('notificações lidas pelo "marcar todas"', emLote.reduce((s, [, n]) => s + n, 0));
  linha('dispensadas', dispensadas);

  // ── Sincronização do Gmail ──────────────────────────────────────────────────
  const eventos = await db.collection('emailEvents').where('createdAt', '>=', desde).select('type', 'status', 'action', 'createdAt').get();
  const syncs = eventos.docs.map(d => d.data()).filter(e => e.type === 'sync');
  const porAcao = new Map();
  for (const e of syncs) {
    const k = `${e.action || 'rodada comum'} (${e.status || '?'})`;
    porAcao.set(k, (porAcao.get(k) || 0) + 1);
  }
  const comuns = syncs.filter(e => !e.action && e.status === 'success').map(e => paraData(e.createdAt)).filter(Boolean).sort((a, b) => a - b);
  const foraDoHorario = comuns.filter(d => !horarioDeTrabalho(d));
  const diasComRodadaFora = new Set(foraDoHorario.map(d => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10)));
  let maiorBuraco = 0;
  for (let i = 1; i < comuns.length; i += 1) maiorBuraco = Math.max(maiorBuraco, comuns[i] - comuns[i - 1]);
  const pushes = syncs.filter(e => e.action === 'push' && e.status === 'success').map(e => paraData(e.createdAt)).filter(Boolean);
  const ultimo = lista => (lista.length ? new Date(Math.max(...lista.map(d => d.getTime()))).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '(nenhum)');

  console.log('\nSINCRONIZAÇÃO DO GMAIL (emailEvents, TTL 90 dias)');
  console.log(`  eventos de e-mail lidos na janela: ${eventos.size} · de sincronização: ${syncs.length}`);
  console.log('  por origem e resultado:');
  if (porAcao.size === 0) console.log('    (nenhum)');
  for (const [k, n] of [...porAcao.entries()].sort()) console.log(`    ${k}: ${n}`);
  linha('rodadas comuns com sucesso', comuns.length);
  linha('  fora do horário de trabalho (seg–sex 7h–19h, Fortaleza) — agendador', foraDoHorario.length);
  linha('  dias com rodada fora do horário', diasComRodadaFora.size);
  console.log(`  maior intervalo sem rodada comum: ${comuns.length > 1 ? `${(maiorBuraco / 3600000).toFixed(1)} h` : '(sem dado)'}`);
  console.log(`  última rodada comum: ${ultimo(comuns)} · último push do Gmail: ${ultimo(pushes)}`);
}

main().catch(error => {
  console.error('Falha na medição:', error?.message || error);
  process.exitCode = 1;
});
