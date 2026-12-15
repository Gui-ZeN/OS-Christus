import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
// A mesma normalização do `ticketAccess` (text.js não importa nada: roda sem o servidor).
import { normalizeKey } from '../../api/_lib/text.js';
// A regra em vigor (ticketAccess só importa text.js e refCache.js: também roda sem o servidor).
import { canUserAccessTicket, resolveTicketSiteIds } from '../../api/_lib/ticketAccess.js';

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
  const todos = await db.collection('users').select('role', 'status', 'active', 'authUid', 'regionIds', 'siteIds', 'regioesInteiras').get();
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
    ['d', 'alguma região SEM sede marcada + sedes em outra região (perde a região; com a F3.8 só ganha se o Admin a marcar inteira)'],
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

  await medirF38(db, cadastros, regioes, sedes);
}

/**
 * ⚠️ F3.8 — A REGRA ÚNICA DO TERRITÓRIO (15/12/2026, adendo A9 do contrato). Rodar NO DIA
 * DO DEPLOY, contra produção, antes de publicar. Responde:
 *  - quantas OS cada pessoa GANHA ou PERDE com a regra nova (comparada com a congelada
 *    abaixo, a de até a F3.7), em números sem identidade;
 *  - as OS com sede de uma região e `regionId`/`region` de outra (A5: "a sede vale");
 *  - os cadastros com marca que não casa + região, sede com `regionId` que não resolve,
 *    região/sede inativa no cadastro, e campo de território com tipo errado (fecha tudo).
 */
function regraAteF37(user, ticket, regions, sites) {
  // Cópia CONGELADA de `canUserAccessTicket`/`resolveTicketRegionIds` no HEAD 3c6cee7.
  if (!user) return false;
  if (user.role === 'Admin') return true;
  if (user.role !== 'Gestor' && user.role !== 'Usuario') return false;
  const resolve = (valores, itens) => {
    const chaves = (Array.isArray(valores) ? valores : []).map(normalizeKey).filter(Boolean);
    return itens.filter(item => casa(chaves, item)).map(item => item.id);
  };
  const explicita = Array.isArray(user.siteIds) && user.siteIds.some(v => String(v || '').trim());
  const siteIds = resolve(user.siteIds, sites);
  const regionIds = resolve(user.regionIds, regions);
  if (explicita && siteIds.length === 0) return false;
  if (regionIds.length === 0 && siteIds.length === 0) return false;
  const sedesDaOs = resolveTicketSiteIds(ticket, sites);
  if (siteIds.length > 0) return siteIds.some(id => sedesDaOs.includes(id));
  const brutos = [ticket?.regionId, ticket?.region].map(normalizeKey).filter(Boolean);
  const regioesDaOs = regions.filter(r => casa(brutos, r)).map(r => r.id);
  for (const id of sedesDaOs.map(id => sites.find(s => s.id === id)?.regionId).filter(Boolean)) regioesDaOs.push(id);
  if (ticket?.regionId) regioesDaOs.push(ticket.regionId);
  return regionIds.some(id => regioesDaOs.includes(id));
}

async function medirF38(db, cadastros, regioes, sedes) {
  const tickets = (await db.collection('tickets').select('siteId', 'sede', 'regionId', 'region').get()).docs.map(d => ({ id: d.id, ...d.data() }));
  const ativos = cadastros.filter(u => u.status === 'Ativo' && u.active !== false);
  const naoLista = v => v !== undefined && v !== null && !Array.isArray(v);
  const resolve = (valores, itens) => (Array.isArray(valores) ? valores : []).map(normalizeKey).filter(Boolean).map(v => itens.filter(i => casa([v], i)));
  const idsDeRegiao = new Set(regioes.map(r => r.id));
  const sedesSemRegiao = sedes.filter(s => !idsDeRegiao.has(String(s.regionId || '')));
  // Código de sede repetido junta as sedes num território só (`fecharPorCodigo`). Só a BN é
  // assim por decisão do dono (15/12); qualquer outro é para corrigir ANTES do deploy, e o
  // catálogo passa a recusar gravar código repetido (409).
  const porCodigo = new Map();
  for (const s of sedes) {
    const codigo = normalizeKey(s.code);
    if (codigo) porCodigo.set(codigo, (porCodigo.get(codigo) || 0) + 1);
  }
  const repetidos = [...porCodigo.entries()].filter(([codigo, n]) => n > 1 && codigo !== 'bn');

  let tipoErrado = 0;
  let marcaQueNaoCasaComRegiao = 0;
  let comSedeDeRegiaoQueNaoResolve = 0;
  let comRegiaoInativa = 0;
  let comSedeInativa = 0;
  let comRegioesInteiras = 0;
  // Marca que casa pelo código/nome e não pelo id (seed, importação, tela antiga) e marca que
  // casa com MAIS de uma sede (código repetido: BN é as duas, decisão do dono de 15/12).
  let marcasSoPorCodigoOuNome = 0;
  let cadastrosComMarcaSoPorCodigoOuNome = 0;
  let marcasEmVariasSedes = 0;
  let cadastrosComMarcaEmVariasSedes = 0;
  for (const u of ativos) {
    if ([u.siteIds, u.regionIds, u.regioesInteiras].some(naoLista)) tipoErrado += 1;
    if (Array.isArray(u.regioesInteiras)) comRegioesInteiras += 1;
    let soPorCodigo = 0;
    let emVarias = 0;
    for (const [campo, itens] of [['regionIds', regioes], ['siteIds', sedes], ['regioesInteiras', regioes]]) {
      for (const marca of (Array.isArray(u[campo]) ? u[campo] : []).map(normalizeKey).filter(Boolean)) {
        const achados = itens.filter(i => casa([marca], i));
        if (achados.length > 0 && !achados.some(i => normalizeKey(i.id) === marca)) soPorCodigo += 1;
        if (campo === 'siteIds' && achados.length > 1) emVarias += 1;
      }
    }
    marcasSoPorCodigoOuNome += soPorCodigo;
    if (soPorCodigo) cadastrosComMarcaSoPorCodigoOuNome += 1;
    marcasEmVariasSedes += emVarias;
    if (emVarias) cadastrosComMarcaEmVariasSedes += 1;
    const sedesMarcadas = resolve(u.siteIds, sedes);
    const regioesMarcadas = resolve(u.regionIds, regioes);
    if (sedesMarcadas.some(achadas => achadas.length === 0) && regioesMarcadas.length > 0) marcaQueNaoCasaComRegiao += 1;
    if (sedesMarcadas.flat().some(s => sedesSemRegiao.includes(s))) comSedeDeRegiaoQueNaoResolve += 1;
    if (regioesMarcadas.flat().some(r => r.active === false)) comRegiaoInativa += 1;
    if (sedesMarcadas.flat().some(s => s.active === false)) comSedeInativa += 1;
  }

  // A5: sede no catálogo com região X; a OS grava região Y (que casa com o catálogo).
  let inconsistentes = 0;
  for (const t of tickets) {
    const daSede = resolveTicketSiteIds(t, sedes).map(id => sedes.find(s => s.id === id)?.regionId).filter(Boolean);
    if (daSede.length === 0) continue;
    const brutos = [t.regionId, t.region].map(normalizeKey).filter(Boolean);
    const escritas = regioes.filter(r => casa(brutos, r)).map(r => r.id);
    if (escritas.some(id => !daSede.includes(id))) inconsistentes += 1;
  }

  const ganhos = [];
  const perdas = [];
  for (const u of ativos.filter(x => x.role === 'Gestor' || x.role === 'Usuario')) {
    let ganha = 0;
    let perde = 0;
    for (const t of tickets) {
      const antes = regraAteF37(u, t, regioes, sedes);
      const agora = canUserAccessTicket(u, t, regioes, sedes);
      if (agora && !antes) ganha += 1;
      if (antes && !agora) perde += 1;
    }
    if (ganha) ganhos.push(ganha);
    if (perde) perdas.push(perde);
  }
  const resumo = lista => (lista.length ? `${lista.length} pessoa(s), ${lista.reduce((s, n) => s + n, 0)} OS — por pessoa: [${lista.sort((a, b) => b - a).join(', ')}]` : '0');

  console.log(`\nF3.8 — regra única do território (${ativos.length} cadastros ativos, ${tickets.length} OS):`);
  console.log(`  cadastros com regioesInteiras gravado (os demais seguem a regra legada): ${comRegioesInteiras}`);
  console.log(`  campo de território com tipo errado (a F3.8 FECHA tudo): ${tipoErrado}`);
  console.log(`  sede marcada que não casa + alguma região no cadastro: ${marcaQueNaoCasaComRegiao}`);
  console.log(`  sedes do catálogo com regionId que não resolve: ${sedesSemRegiao.length}; cadastros com uma delas marcada: ${comSedeDeRegiaoQueNaoResolve}`);
  console.log(`  cadastros com região inativa: ${comRegiaoInativa}; com sede inativa: ${comSedeInativa} (A8: continuam valendo)`);
  console.log(`  marcas que casam por código/nome e não por id: ${marcasSoPorCodigoOuNome} (em ${cadastrosComMarcaSoPorCodigoOuNome} cadastros)`);
  console.log(`  sedes marcadas que casam com MAIS de uma sede (código repetido, ex.: BN): ${marcasEmVariasSedes} (em ${cadastrosComMarcaEmVariasSedes} cadastros)`);
  console.log(`  códigos de sede repetidos no catálogo, fora a BN: ${repetidos.length} código(s), ${repetidos.reduce((s, [, n]) => s + n, 0)} sedes${repetidos.length ? ' — CORRIGIR ANTES DO DEPLOY' : ''}`);
  console.log(`  OS com sede de uma região e região escrita de outra (A5, "a sede vale"): ${inconsistentes}`);
  console.log(`  quem GANHA OS com a regra nova: ${resumo(ganhos)}`);
  console.log(`  quem PERDE OS com a regra nova: ${resumo(perdas)}`);
}

main().catch(error => {
  console.error('Falha na medição:', error?.message || error);
  process.exitCode = 1;
});
