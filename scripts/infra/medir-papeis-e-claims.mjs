import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
// A mesma normalização do `ticketAccess` (text.js não importa nada: roda sem o servidor).
import { normalizeKey } from '../../api/_lib/text.js';

/**
 * MEDIÇÃO (somente leitura): papéis dos cadastros, e contas cujo claim do Auth não
 * confere com o papel do cadastro.
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE (04/12/2026). Substitui `medir-uso-do-diretor.mjs`, que
 * mediu ZERO contas Diretor em produção e levou à aposentadoria do papel. Ficou a
 * pergunta do `seguranca` (R5): o `bootstrap-firestore.mjs` dava o claim `gestor` ao
 * Diretor e ao "Supervisor", e `user` ao Gestor — o contrário de `api/users.js`. As Rules
 * leem o claim `role`; o servidor lê o papel do cadastro. Onde os dois discordam, a mesma
 * pessoa tem um acesso pelo Firestore e outro pela API.
 *
 * O esperado é a regra de `mapRoleToClaim` de `api/users.js`: Admin → `admin`,
 * Gestor → `gestor`, qualquer outro → `user`. Papel fora de Admin/Gestor/Usuario não
 * entra em rota nenhuma (`resolveAuthenticatedUser`), e aparece aqui para ser corrigido.
 *
 * Também conta o ESCOPO TERRITORIAL dos cadastros ativos (ver `medirEscopoTerritorial`):
 * quem a regra "por região", aprovada para a fatia do Território, muda.
 *
 * ⚠️ Imprime SÓ contagens: nenhum nome, e-mail, uid nem id de cadastro. Nada é gravado.
 * O repositório é público.
 *
 * Uso (PowerShell, na pasta do projeto):
 *   node scripts/infra/medir-papeis-e-claims.mjs
 */

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';

function connect() {
  if (getApps().length === 0) {
    // ⚠️ Sem o Auth do emulador, `getUser` cairia na credencial padrão da máquina e leria o
    // Auth de PRODUÇÃO com a tela dizendo "EMULADOR" (seguranca, achado 2).
    if (EMULATOR && !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      throw new Error('FIRESTORE_EMULATOR_HOST sem FIREBASE_AUTH_EMULATOR_HOST: defina os dois ou nenhum.');
    }
    if (EMULATOR) {
      initializeApp({ projectId: PROJECT_ID });
    } else {
      const serviceAccount = readServiceAccount(resolveCredentialsPath());
      initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id || PROJECT_ID });
    }
  }
  return { db: getFirestore(), auth: getAuth() };
}

// A regra de `api/users.js` (sem importar: o script roda sem o servidor).
function claimEsperado(role) {
  const normalized = String(role || '').trim();
  if (normalized === 'Admin') return 'admin';
  if (normalized === 'Gestor') return 'gestor';
  return 'user';
}

const incrementar = (mapa, chave) => mapa.set(chave, (mapa.get(chave) || 0) + 1);

async function main() {
  const { db, auth } = connect();
  // ⚠️ O projeto EFETIVO, não o `GCLOUD_PROJECT`: em produção a conexão usa o da
  // credencial, e uma variável esquecida mostraria um nome e leria outro (seguranca, achado 1).
  const projeto = getApps()[0].options.projectId;
  console.log(`Papéis e claims — ${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} (${projeto})`);
  console.log('Só contagens; nada é gravado.\n');

  // ── Censo de papéis ─────────────────────────────────────────────────────────
  // O papel CRU (JSON): "diretor", "Admin " ou ausente aparecem como são, não normalizados.
  const todos = await db.collection('users').select('role', 'status', 'active', 'authUid', 'regionIds', 'siteIds').get();
  const papeis = new Map();
  for (const doc of todos.docs) {
    const u = doc.data();
    incrementar(papeis, `${JSON.stringify(u.role ?? null)}${u.status === 'Ativo' && u.active !== false ? '' : ' (inativa)'}`);
  }
  console.log(`Cadastros por papel (${todos.size} no total):`);
  for (const [chave, n] of [...papeis.entries()].sort()) console.log(`  ${chave}: ${n}`);

  // ── Claim do Auth × papel do cadastro ──────────────────────────────────────
  // Só pelo `authUid`: o cadastro sem conta vinculada não tem claim a conferir.
  let semConta = 0;
  let contaInexistente = 0;
  let falhas = 0;
  let conferem = 0;
  const divergentes = new Map(); // "papel → claim gravado (esperado)" → n
  for (const doc of todos.docs) {
    const u = doc.data();
    if (!u.authUid) {
      semConta += 1;
      continue;
    }
    let conta;
    try {
      conta = await auth.getUser(u.authUid);
    } catch (error) {
      if (error?.code === 'auth/user-not-found') contaInexistente += 1;
      else falhas += 1;
      continue;
    }
    const gravado = conta.customClaims?.role ?? null;
    const esperado = claimEsperado(u.role);
    if (gravado === esperado) {
      conferem += 1;
    } else {
      incrementar(divergentes, `papel ${JSON.stringify(u.role ?? null)} → claim ${JSON.stringify(gravado)} (esperado "${esperado}")`);
    }
  }
  const totalDivergentes = [...divergentes.values()].reduce((s, n) => s + n, 0);
  console.log('\nClaim `role` do Auth × papel do cadastro:');
  console.log(`  conferem: ${conferem}`);
  console.log(`  NÃO conferem: ${totalDivergentes}`);
  for (const [chave, n] of [...divergentes.entries()].sort()) console.log(`    ${chave}: ${n}`);
  console.log(`  cadastro sem conta vinculada (authUid): ${semConta}`);
  console.log(`  authUid que não existe mais no Auth: ${contaInexistente}`);
  if (falhas > 0) console.log(`  falha ao ler o Auth: ${falhas}`);
  if (totalDivergentes > 0) {
    console.log('\nPara acertar: salvar o cadastro de novo pela tela Usuários regrava os claims pela regra de api/users.js.');
  }

  await medirEscopoTerritorial(db, todos.docs.map(doc => doc.data()));
}

/**
 * ⚠️ ESCOPO TERRITORIAL (04/12/2026, pedido do Chefe para a fatia do Território). O dono
 * aprovou a regra "por região": região SEM sede marcada vale inteira (inclusive sedes
 * criadas depois); região COM sedes marcadas vale só para elas. Hoje (`ticketAccess.js`,
 * `canUserAccessTicket`/`buildAllowedScope`) qualquer sede marcada vira o escopo inteiro e
 * as regiões sem sede marcada se perdem. Esta seção conta quem a regra nova muda, antes
 * de mexer nela. O casamento por id/código/nome (normalizado) é o mesmo do `ticketAccess`.
 *
 * Só cadastros ativos, por papel (o Admin vê tudo de qualquer jeito; entra na contagem
 * para o total bater).
 */
const casa = (valores, item) => valores.some(v => [item.id, item.code, item.name].map(normalizeKey).includes(v));
const marcados = lista => (Array.isArray(lista) ? lista : []).map(normalizeKey).filter(Boolean);

async function medirEscopoTerritorial(db, cadastros) {
  const [regioes, sedes] = await Promise.all(
    ['regions', 'sites'].map(async nome => (await db.collection(nome).get()).docs.map(d => ({ id: d.id, ...d.data() })))
  );
  const CATEGORIAS = [
    ['a', 'só região'],
    ['b', 'só sede'],
    ['c', 'região e sede, toda região coberta por sede marcada (a visão não muda)'],
    ['d', 'alguma região SEM sede marcada + sedes em outra região (hoje perde a região; com a regra nova ganha)'],
    ['e', 'nenhum dos dois'],
    ['f', 'região e sede, mas nenhuma sede casa com o catálogo (hoje sem acesso)'],
  ];
  const porPapel = new Map(); // papel → Map(categoria → n)
  let comMarcaSemCatalogo = 0;
  for (const u of cadastros) {
    if (!(u.status === 'Ativo' && u.active !== false)) continue;
    const regioesMarcadas = marcados(u.regionIds);
    const sedesMarcadas = marcados(u.siteIds);
    const regioesDoUsuario = regioes.filter(r => casa(regioesMarcadas, r));
    const sedesDoUsuario = sedes.filter(s => casa(sedesMarcadas, s));
    // Marca que não casa com nenhum item do catálogo (grafia velha, item apagado).
    if (regioesMarcadas.some(v => !regioes.some(r => casa([v], r))) || sedesMarcadas.some(v => !sedes.some(s => casa([v], s)))) {
      comMarcaSemCatalogo += 1;
    }

    let categoria;
    if (regioesMarcadas.length === 0 && sedesMarcadas.length === 0) categoria = 'e';
    else if (sedesMarcadas.length === 0) categoria = 'a';
    else if (regioesMarcadas.length === 0) categoria = 'b';
    else if (sedesDoUsuario.length === 0) categoria = 'f';
    else {
      const regioesCobertas = new Set(sedesDoUsuario.map(s => s.regionId).filter(Boolean));
      categoria = regioesDoUsuario.some(r => !regioesCobertas.has(r.id)) ? 'd' : 'c';
    }
    const papel = JSON.stringify(u.role ?? null);
    if (!porPapel.has(papel)) porPapel.set(papel, new Map());
    incrementar(porPapel.get(papel), categoria);
  }

  console.log(`\nEscopo territorial (cadastros ativos; catálogo: ${regioes.length} regiões, ${sedes.length} sedes):`);
  for (const [letra, rotulo] of CATEGORIAS) {
    const linha = [...porPapel.entries()].sort().map(([papel, mapa]) => `${papel} ${mapa.get(letra) || 0}`).join(', ');
    const total = [...porPapel.values()].reduce((s, mapa) => s + (mapa.get(letra) || 0), 0);
    console.log(`  (${letra}) ${rotulo}: ${total}${total > 0 ? ` — ${linha}` : ''}`);
  }
  console.log(`  cadastros ativos com alguma região/sede que não casa com o catálogo: ${comMarcaSemCatalogo}`);
}

main().catch(error => {
  console.error('Falha na medição:', error?.message || error);
  process.exitCode = 1;
});
