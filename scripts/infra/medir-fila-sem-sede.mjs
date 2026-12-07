import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { parseNewTicketSubjectCandidates, stripReplyForwardPrefixes, motivoParaNaoUsarSedeSolta } from '../../api/_lib/inboundSubject.js';
import { matchSiteCode, SITE_ALIASES, sedesCitadasNoAssunto, tightKey } from '../../api/_lib/siteMatch.js';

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
 *   5. quem escreveu já tinha OS, e todas na mesma sede (dá para sugerir a sede);
 *   6. a sede EM QUALQUER LUGAR do assunto, com a MESMA função e as MESMAS travas que
 *      o servidor usa para criar a OS sozinho, e — o que decide — quantas vezes ela é a
 *      sede que a triagem escolheu. Diz quanto cada trava corta (resposta, colchete) e
 *      lista por trecho (nome/código do catálogo → sede), para o dono revisar o catálogo;
 *   7. tempo da chegada à decisão (mediana, p90, máximo) e quem decide (por papel).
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

/**
 * O que o servidor faria com este assunto: a MESMA função (`sedesCitadasNoAssunto`,
 * uma por documento — o BN das duas regiões conta como dois) e a MESMA trava de
 * mensagem (`motivoParaNaoUsarSedeSolta`).
 *
 * ⚠️ A fila não guarda cabeçalhos: a trava aqui só enxerga o colchete e o remetente.
 * Resposta a e-mail do Serv3 (In-Reply-To/References com Message-Id nosso) e mensagem de
 * lista ou resposta automática passam aqui e seriam barradas no servidor — o número real
 * de OS automáticas é MENOR OU IGUAL ao "passa" desta medição (seguranca, E7).
 */
function sedesNoAssunto(item, sites, regions) {
  const achadas = sedesCitadasNoAssunto(item.subject, sites, regions);
  const motivo = motivoParaNaoUsarSedeSolta({ subject: item.subject, from: item.fromEmail });
  return { achadas, motivo };
}

/**
 * Linha de base ANTES da tela de Triagem (operacao, 04/12): quanto tempo da chegada à
 * decisão e quem decide. Só decisões de gente: `vinculada-pela-thread` é a irmã que foi
 * junto, no mesmo instante, e puxaria a mediana para baixo. O TTL de 120 dias apaga
 * este "antes": por isso mede agora, enquanto a faixa da Caixa ainda existe.
 */
async function medirTempoEQuemResolve(db, fila) {
  const horas = ms => ms / 3600000;
  const fmt = h => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} dias`);
  const quantil = (ordenado, q) => ordenado[Math.min(ordenado.length - 1, Math.floor(q * ordenado.length))];

  const decisoes = fila.filter(i => i.status === 'resolvido' && i.resolution !== 'vinculada-pela-thread');
  const tempos = decisoes
    .map(i => {
      const chegou = paraData(i.receivedAt) || paraData(i.createdAt);
      const resolveu = paraData(i.resolvedAt);
      return chegou && resolveu ? horas(resolveu - chegou) : null;
    })
    .filter(h => h !== null && h >= 0)
    .sort((a, b) => a - b);

  const usuarios = await db.collection('users').get();
  const papelDoEmail = new Map(usuarios.docs.map(d => [String(d.get('email') || '').trim().toLowerCase(), d.get('role') || '?']));
  const porPapel = new Map();
  const pessoas = new Set();
  for (const i of decisoes) {
    const email = String(i.resolvedBy || '').trim().toLowerCase();
    if (!email) { contar(porPapel, '(sem registro)'); continue; }
    pessoas.add(email);
    contar(porPapel, papelDoEmail.get(email) || '(fora do cadastro)');
  }

  const pendentes = fila.filter(i => i.status !== 'resolvido');
  const maisVelho = pendentes
    .map(i => paraData(i.receivedAt) || paraData(i.createdAt))
    .filter(Boolean)
    .sort((a, b) => a - b)[0];

  console.log(`\n7. Tempo até a decisão e quem decide (${decisoes.length} decisões; as irmãs que foram junto ficam de fora)`);
  if (tempos.length > 0) {
    console.log(`   mediana ${fmt(quantil(tempos, 0.5))} · p90 ${fmt(quantil(tempos, 0.9))} · máximo ${fmt(tempos[tempos.length - 1])}`);
    console.log(`   ${String(tempos.filter(h => h > 24).length).padStart(4)}  esperaram mais de 24 h`);
  }
  console.log(`   ${String(pendentes.length).padStart(4)}  pendentes agora${maisVelho ? ` (o mais antigo chegou há ${fmt(horas(Date.now() - maisVelho))})` : ''}`);
  console.log(`   Quem decidiu (${pessoas.size} pessoas diferentes):`);
  for (const [papel, n] of emOrdem(porPapel)) console.log(`   ${String(n).padStart(4)}  ${papel}`);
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

  const [filaSnap, sitesSnap, regionsSnap] = await Promise.all([
    db.collection('inboundDropped').where('createdAt', '>=', desde).get(),
    db.collection('sites').get(),
    db.collection('regions').get(),
  ]);
  const sites = sitesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const regions = regionsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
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

  await medirTempoEQuemResolve(db, fila);

  // 2–6. Só os "sem sede".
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
  const solta = { nenhuma: 0, uma: 0, varias: 0, certo: 0, errado: 0, semOs: 0 };
  // Motivo da trava → quantas das "uma sede" ela segurou, e se a sede citada era a que a
  // triagem escolheu. É o preço de cada trava: OS que deixariam de esperar na fila.
  const barradas = new Map();
  const soltaPorTrecho = new Map(); // "aldeota → ALD (nome)" → { achados, certo, errado }

  for (const item of semSede) {
    const assunto = String(item.subject || '');
    const candidatos = parseNewTicketSubjectCandidates(assunto);
    const casa = candidatos.map(c => matchSiteCode(c.siteCode, sites)).find(Boolean);

    if (!casa) {
      const { achadas, motivo } = sedesNoAssunto(item, sites, regions);
      const escolhida = item.resolvedTicketId ? sedeDaOs.get(String(item.resolvedTicketId)) : null;
      if (achadas.length === 0) solta.nenhuma += 1;
      else if (achadas.length > 1) solta.varias += 1;
      else if (motivo) {
        const codigo = achadas[0].site.code || achadas[0].site.id;
        const b = barradas.get(motivo) || { n: 0, certo: 0, errado: 0, semOs: 0 };
        b.n += 1;
        if (!escolhida) b.semOs += 1;
        else if (tightKey(escolhida) === tightKey(codigo)) b.certo += 1;
        else b.errado += 1;
        barradas.set(motivo, b);
      } else {
        solta.uma += 1;
        const [{ site, trecho, tipo }] = achadas;
        const codigo = site.code || site.id;
        const chave = `${trecho} → ${codigo} (${tipo})`;
        const linha = soltaPorTrecho.get(chave) || { achados: 0, certo: 0, errado: 0 };
        linha.achados += 1;
        if (!escolhida) solta.semOs += 1;
        else if (tightKey(escolhida) === tightKey(codigo)) { solta.certo += 1; linha.certo += 1; }
        else { solta.errado += 1; linha.errado += 1; }
        soltaPorTrecho.set(chave, linha);
      }
    }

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
  console.log(`   (${cache.size} remetentes diferentes)`);

  const semCasar = semSede.length - casariaHoje;
  console.log(`\n6. Sede em QUALQUER lugar do assunto (dos ${semCasar} que o código de hoje não casa)`);
  console.log(`   ${String(solta.nenhuma).padStart(4)}  nenhuma sede citada`);
  console.log(`   ${String(solta.varias).padStart(4)}  mais de uma sede citada (ambíguo)`);
  for (const [motivo, b] of [...barradas.entries()].sort((a, b) => b[1].n - a[1].n)) {
    console.log(`   ${String(b.n).padStart(4)}  uma sede citada, mas a trava segura (${motivo}):`);
    console.log(`         ${String(b.certo).padStart(4)}  a triagem pôs NESSA sede`);
    console.log(`         ${String(b.errado).padStart(4)}  a triagem pôs em OUTRA sede`);
    console.log(`         ${String(b.semOs).padStart(4)}  não virou OS: não dá para conferir`);
  }
  console.log(`   ${String(solta.uma).padStart(4)}  uma sede citada e PASSA nas travas — viraria OS sozinha:`);
  console.log(`         ${String(solta.certo).padStart(4)}  virou OS NESSA sede (acerto)`);
  console.log(`         ${String(solta.errado).padStart(4)}  virou OS em OUTRA sede (erro)`);
  console.log(`         ${String(solta.semOs).padStart(4)}  não virou OS (vinculada, descartada ou pendente): não dá para conferir`);
  if (soltaPorTrecho.size > 0) {
    console.log('   Por trecho do catálogo (achados · acerto · erro):');
    for (const [chave, l] of [...soltaPorTrecho.entries()].sort((a, b) => b[1].achados - a[1].achados)) {
      console.log(`   ${String(l.achados).padStart(4)} · ${l.certo} · ${l.errado}   ${chave}`);
    }
  }
  console.log('');
}

main().catch(error => {
  console.error('Falhou:', error.message);
  process.exit(1);
});
