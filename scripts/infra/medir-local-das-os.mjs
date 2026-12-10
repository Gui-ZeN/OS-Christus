import process from 'node:process';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { PLACE_LABEL, placeHintOf } from '../../src/utils/placeTags.ts';

/**
 * MEDIÇÃO (somente leitura): o que as OS dizem sobre o LUGAR (antes do Triar novo, F3.5).
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE (10/12/2026). O Triar novo pede Ambiente e Andar
 * estruturados. O `operacao` levantou três dúvidas que só a produção responde:
 *
 *  1. O "E-mail" que ocupa o local em ~214 de 270 OS (comentário de `placeTags.ts`)
 *     foi DIGITADO ou é o padrão do servidor? Toda OS de e-mail nasce com
 *     `sector: 'E-mail'` (`api/mail.js`) e o "Aceitar OS" rápido da Caixa não mostra o
 *     campo. Se for o padrão exato e sobreviver ao aceite, a lição é "palpite que não
 *     obriga a olhar sobrevive errado" — e isso decide como o palpite do Ambiente
 *     aparece.
 *  2. Quantos assuntos citam BLOCO — se a recorrência precisa do bloco além de
 *     sede + ambiente + andar.
 *  3. A frequência de cada etiqueta do palpite — a ordem da lista no Triar.
 *
 * O palpite é o MESMO do app (`placeHintOf`, importado do `.ts`; Node 24 tira os tipos).
 *
 * Imprime SÓ contagens e os rótulos das etiquetas: nenhum assunto, texto, nome ou id.
 * Nada é gravado.
 *
 * Uso (PowerShell):
 *   node scripts/infra/medir-local-das-os.mjs
 */

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'os-christus';
const NOVA_OS = 'Nova OS';
const PADRAO_DO_SERVIDOR = 'E-mail';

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

const normalizar = texto =>
  String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

const PARECE_EMAIL = /^e[\s-]?mail$/;
const BLOCO = /\bbloco\s*[a-z0-9]{1,3}\b/;
const SALA_COM_NUMERO = /\bsalas?\s*(n[o.º°]?\s*)?\d+/;
const ANDAR_NO_TEXTO = /\d{1,2}\s*[oa°ºª⁰]?\s*andar|\bterreo\b|\bsubsolo\b|\bmezanino\b/;

/** Classifica o valor de um campo de local em: padrão do servidor, outra grafia de e-mail, vazio, texto. */
function tipoDoCampo(valor) {
  if (valor === PADRAO_DO_SERVIDOR) return 'padrao';
  const v = normalizar(valor);
  if (!v) return 'vazio';
  if (PARECE_EMAIL.test(v)) return 'email';
  return 'texto';
}

const pct = (parte, todo) => (todo ? `${Math.round((parte / todo) * 100)}%` : '—');
const linha = (rotulo, n, todo) => console.log(`  ${rotulo}: ${n}${todo !== undefined ? ` (${pct(n, todo)})` : ''}`);

async function main() {
  const db = connect();
  console.log(`Medição do local das OS — ${EMULATOR ? `EMULADOR (${EMULATOR})` : `PRODUÇÃO (${PROJECT_ID})`}`);
  console.log('Só contagens; nada é gravado.\n');

  const snap = await db.collection('tickets').select('status', 'sector', 'location', 'subject', 'sede').get();
  const os = snap.docs.map(doc => doc.data());
  const total = os.length;
  const foraDeNova = os.filter(o => o.status !== NOVA_OS);

  // 1. Os campos de local ---------------------------------------------------------
  const contar = (lista, campo) => {
    const c = { padrao: 0, email: 0, vazio: 0, texto: 0 };
    for (const o of lista) c[tipoDoCampo(o[campo])] += 1;
    return c;
  };
  const setor = contar(os, 'sector');
  const detalhe = contar(os, 'location');
  const setorForaDeNova = contar(foraDeNova, 'sector');

  console.log(`CAMPOS DE LOCAL (todas as ${total} OS)`);
  console.log('  "Local" na Caixa (`sector`):');
  linha(`  exatamente "${PADRAO_DO_SERVIDOR}" (o padrão do servidor)`, setor.padrao, total);
  linha('  outra grafia de e-mail (digitada)', setor.email, total);
  linha('  vazio', setor.vazio, total);
  linha('  outro texto', setor.texto, total);
  console.log('  "Detalhe do local" na Caixa (`location`):');
  linha(`  exatamente "${PADRAO_DO_SERVIDOR}"`, detalhe.padrao, total);
  linha('  outra grafia de e-mail', detalhe.email, total);
  linha('  vazio', detalhe.vazio, total);
  linha('  outro texto', detalhe.texto, total);
  console.log(`  Já saíram de Nova OS (aceitas ou canceladas): ${foraDeNova.length}`);
  linha(`  ainda com "Local" = "${PADRAO_DO_SERVIDOR}" exato`, setorForaDeNova.padrao, foraDeNova.length);
  linha('  com "Local" digitado (outro texto)', setorForaDeNova.texto, foraDeNova.length);

  // 2. O palpite do assunto ---------------------------------------------------------
  const porEtiqueta = new Map();
  let comPalpite = 0;
  let comVarias = 0;
  let comAndar = 0;
  let salaComNumero = 0;
  let comSala = 0;
  const andares = new Map();
  for (const o of os) {
    const { tags, floor } = placeHintOf(o.subject);
    if (tags.length) comPalpite += 1;
    if (tags.length > 1) comVarias += 1;
    for (const tag of tags) porEtiqueta.set(tag, (porEtiqueta.get(tag) || 0) + 1);
    if (tags.includes('sala')) {
      comSala += 1;
      if (SALA_COM_NUMERO.test(normalizar(o.subject))) salaComNumero += 1;
    }
    if (floor) {
      comAndar += 1;
      andares.set(floor, (andares.get(floor) || 0) + 1);
    }
  }

  console.log('\nPALPITE DO ASSUNTO (o mesmo `placeHintOf` do app)');
  linha('OS com pelo menos um ambiente reconhecido', comPalpite, total);
  linha('  com dois ou mais', comVarias, total);
  linha('OS sem ambiente reconhecido', total - comPalpite, total);
  console.log('  por ambiente (mais frequente primeiro):');
  const ordem = [...porEtiqueta.entries()].sort((a, b) => b[1] - a[1]);
  for (const [tag, n] of ordem) console.log(`    ${PLACE_LABEL[tag] || tag}: ${n}`);
  const nunca = Object.keys(PLACE_LABEL).filter(tag => !porEtiqueta.has(tag));
  console.log(`  nunca reconhecidos: ${nunca.length ? nunca.map(tag => PLACE_LABEL[tag]).join(', ') : '(nenhum)'}`);
  console.log(`  "Sala": ${comSala} · com número no assunto: ${salaComNumero}`);
  linha('OS com andar no assunto', comAndar, total);
  for (const [andar, n] of [...andares.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${andar}: ${n}`);

  // 3. Bloco ------------------------------------------------------------------------
  const blocoNoAssunto = os.filter(o => BLOCO.test(normalizar(o.subject)));
  const blocoNoDetalhe = os.filter(o => BLOCO.test(normalizar(o.location)));
  const blocoEmAlgum = os.filter(o => BLOCO.test(normalizar(o.subject)) || BLOCO.test(normalizar(o.location)));
  const sedesComBloco = new Set(blocoEmAlgum.map(o => normalizar(o.sede)).filter(Boolean));
  const andarNoDetalhe = os.filter(o => ANDAR_NO_TEXTO.test(normalizar(o.location)));

  console.log('\nBLOCO');
  linha('assunto cita "bloco <x>"', blocoNoAssunto.length, total);
  linha('"Detalhe do local" cita "bloco <x>"', blocoNoDetalhe.length, total);
  linha('em pelo menos um dos dois', blocoEmAlgum.length, total);
  console.log(`  sedes distintas com bloco citado: ${sedesComBloco.size}`);
  linha('"Detalhe do local" cita andar', andarNoDetalhe.length, total);
}

main().catch(error => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
