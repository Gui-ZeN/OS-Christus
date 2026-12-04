import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { parseNewTicketSubjectCandidates, stripReplyForwardPrefixes } from '../../api/_lib/inboundSubject.js';
import { matchSiteCode, SITE_ALIASES, tightKey } from '../../api/_lib/siteMatch.js';

/**
 * MEDIÇÃO (somente leitura): o que cai na fila de e-mails que não viraram OS
 * (`inboundDropped`) e por quê.
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE (04/12/2026). O `[SUL II]` só foi notado porque o dono
 * viu na caixa: nada contava o que caía na fila "sem sede". Antes de mexer de novo na
 * captura (assunto sem colchete, sugerir a sede pelo histórico de quem escreveu), este
 * script dá o número de cada caso:
 *   1. motivo × destino (pendente, virou OS, vinculada, descartada);
 *   2. dos "sem sede": quantos o código de HOJE já casaria (ex.: o romano de 04/12);
 *   3. o texto entre colchetes que não casou, e em que sede a pessoa da triagem pôs a
 *      OS quando resolveu (é a lista de apelidos que falta);
 *   4. assunto sem colchete que COMEÇA com um código de sede ("SUL II - lâmpada");
 *   5. quem escreveu já tinha OS, e todas na mesma sede (dá para sugerir a sede).
 *
 * A fila tem TTL de 120 dias (`NOTIFICATION_TTL_MS`): é o máximo que dá para olhar.
 *
 * ⚠️ Não imprime nome, e-mail, assunto nem corpo. Imprime contagens e, no item 3, o
 * texto do colchete já normalizado (`tightKey`), cortado em 16 caracteres e só quando
 * aparece 2 vezes ou mais. Nada é gravado. NÃO cole a saída no repositório (é público).
 *
 * Uso (PowerShell, na pasta do projeto):
 *   node scripts/infra/medir-fila-sem-sede.mjs            (últimos 120 dias)
 *   node scripts/infra/medir-fila-sem-sede.mjs --dias 30
 */

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const MOTIVO_SEM_SEDE = 'sem-sede-e-sem-vinculo';

function lerDias(argv) {
  const i = argv.indexOf('--dias');
  if (i === -1) return 120;
  const n = Number(argv[i + 1]);
  if (!Number.isInteger(n) || n < 1 || n > 400) throw new Error('--dias precisa ser um inteiro de 1 a 400.');
  return n;
}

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

const paraData = valor => (valor?.toDate ? valor.toDate() : valor ? new Date(valor) : null);
const contar = (mapa, chave, n = 1) => mapa.set(chave, (mapa.get(chave) || 0) + n);
const emOrdem = mapa => [...mapa.entries()].sort((a, b) => b[1] - a[1]);

/**
 * Casamento SÓ exato (código, id, apelido da sede, apelido fixo): sem a busca aproximada
 * do `matchSiteCode`, que acharia "pe" dentro de qualquer palavra. É o critério que uma
 * captura sem colchete teria de usar.
 */
function sedeExata(texto, sites) {
  const chave = tightKey(texto);
  if (!chave) return null;
  const direta = sites.find(s =>
    [s.id, s.code].some(v => tightKey(v) === chave) ||
    (Array.isArray(s.aliases) && s.aliases.some(a => tightKey(a) === chave))
  );
  if (direta) return direta;
  const fixo = SITE_ALIASES[chave];
  return fixo ? sites.find(s => tightKey(s.code) === tightKey(fixo)) || null : null;
}

/** O começo do assunto até o 1º separador ("SUL II - lâmpada" → "SUL II"). */
function comecoDoAssunto(assunto) {
  const limpo = stripReplyForwardPrefixes(assunto);
  const [inicio] = limpo.split(/\s[-–—|:]\s|\s*[:|]\s*/);
  const texto = String(inicio || '').trim();
  return texto.length > 0 && texto.length <= 12 ? texto : null;
}

async function historicoDoRemetente(db, email, cache) {
  if (cache.has(email)) return cache.get(email);
  const snap = await db.collection('tickets').where('requesterEmail', '==', email).select('siteId', 'sede').limit(50).get();
  const sedes = new Set(snap.docs.map(d => d.get('siteId') || d.get('sede')).filter(Boolean));
  const resultado = { total: snap.size, sedes: sedes.size };
  cache.set(email, resultado);
  return resultado;
}

async function main() {
  const dias = lerDias(process.argv);
  const db = connect();
  const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);

  const [filaSnap, sitesSnap] = await Promise.all([
    db.collection('inboundDropped').where('createdAt', '>=', desde).get(),
    db.collection('sites').get(),
  ]);
  const sites = sitesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const codigoDaSede = new Map(sites.map(s => [s.id, s.code || s.id]));
  const fila = filaSnap.docs.map(d => d.data() || {});

  console.log(`\n${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} — fila de e-mails sem OS, últimos ${dias} dias`);
  console.log(`Total: ${fila.length}   (sedes no catálogo: ${sites.length})\n`);
  if (fila.length === 0) return;

  // 1. Motivo × destino.
  const porMotivo = new Map();
  for (const item of fila) {
    const destino = item.status === 'resolvido' ? item.resolution || 'resolvido' : 'pendente';
    contar(porMotivo, `${item.reason || '(sem motivo)'}  →  ${destino}`);
  }
  console.log('1. Motivo → destino');
  for (const [chave, n] of emOrdem(porMotivo)) console.log(`   ${String(n).padStart(4)}  ${chave}`);

  // 2–5. Só os "sem sede".
  const semSede = fila.filter(item => item.reason === MOTIVO_SEM_SEDE);
  if (semSede.length === 0) return;

  const ticketsResolvidos = [...new Set(semSede.map(i => i.resolvedTicketId).filter(Boolean))];
  const sedeDaOs = new Map();
  for (let i = 0; i < ticketsResolvidos.length; i += 100) {
    const lote = ticketsResolvidos.slice(i, i + 100).map(id => db.collection('tickets').doc(String(id)));
    for (const doc of await db.getAll(...lote)) {
      if (doc.exists) sedeDaOs.set(doc.id, codigoDaSede.get(doc.get('siteId')) || doc.get('sede') || '?');
    }
  }

  let casariaHoje = 0;
  let semColchete = 0;
  let comecaComSede = 0;
  const casariaPorSede = new Map();
  const colcheteSemSede = new Map();
  const destinoDoColchete = new Map();
  const historico = { semEmail: 0, semOsAntes: 0, umaSede: 0, variasSedes: 0 };
  const cache = new Map();

  for (const item of semSede) {
    const assunto = String(item.subject || '');
    const candidatos = parseNewTicketSubjectCandidates(assunto);
    const casa = candidatos.map(c => matchSiteCode(c.siteCode, sites)).find(Boolean);

    if (casa) {
      casariaHoje += 1;
      contar(casariaPorSede, casa.code || casa.id);
    } else if (candidatos.length > 0) {
      for (const c of candidatos) {
        const chave = tightKey(c.siteCode).slice(0, 16) || '(vazio)';
        contar(colcheteSemSede, chave);
        const destino = item.resolvedTicketId ? sedeDaOs.get(String(item.resolvedTicketId)) : null;
        if (destino) contar(destinoDoColchete, `${chave} → ${destino}`);
      }
    } else {
      semColchete += 1;
      const inicio = comecoDoAssunto(assunto);
      if (inicio && sedeExata(inicio, sites)) comecaComSede += 1;
    }

    const email = String(item.fromEmail || '').trim().toLowerCase();
    if (!email) historico.semEmail += 1;
    else {
      const h = await historicoDoRemetente(db, email, cache);
      if (h.total === 0) historico.semOsAntes += 1;
      else if (h.sedes <= 1) historico.umaSede += 1;
      else historico.variasSedes += 1;
    }
  }

  const pct = n => `${Math.round((n / semSede.length) * 100)}%`;
  console.log(`\n2. "Sem sede": ${semSede.length}`);
  console.log(`   ${String(casariaHoje).padStart(4)}  (${pct(casariaHoje)}) o código de HOJE já casaria uma sede`);
  for (const [sede, n] of emOrdem(casariaPorSede)) console.log(`         ${String(n).padStart(4)}  ${sede}`);

  console.log('\n3. Colchete que não casou nenhuma sede (normalizado; só os que aparecem 2+ vezes)');
  const repetidos = emOrdem(colcheteSemSede).filter(([, n]) => n >= 2);
  const unicos = emOrdem(colcheteSemSede).filter(([, n]) => n < 2).length;
  for (const [chave, n] of repetidos) console.log(`   ${String(n).padStart(4)}  [${chave}]`);
  console.log(`         + ${unicos} textos que apareceram 1 vez só`);
  if (destinoDoColchete.size > 0) {
    console.log('   Onde a triagem pôs a OS (colchete → sede escolhida):');
    for (const [chave, n] of emOrdem(destinoDoColchete).filter(([k]) => colcheteSemSede.get(k.split(' → ')[0]) >= 2)) {
      console.log(`   ${String(n).padStart(4)}  ${chave}`);
    }
  }

  console.log(`\n4. Sem colchete nem parêntese: ${semColchete} (${pct(semColchete)})`);
  console.log(`   ${String(comecaComSede).padStart(4)}  começam com um código de sede exato ("SUL II - ...")`);

  console.log('\n5. Quem escreveu (por e-mail; nenhum endereço é impresso)');
  console.log(`   ${String(historico.umaSede).padStart(4)}  já tinha OS, todas numa sede só (dá para sugerir)`);
  console.log(`   ${String(historico.variasSedes).padStart(4)}  já tinha OS em mais de uma sede`);
  console.log(`   ${String(historico.semOsAntes).padStart(4)}  nunca abriu OS`);
  if (historico.semEmail) console.log(`   ${String(historico.semEmail).padStart(4)}  sem remetente legível`);
  console.log(`   (${cache.size} remetentes diferentes)\n`);
}

main().catch(error => {
  console.error('Falhou:', error.message);
  process.exit(1);
});
