import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';
import { parseCurrencyOrNull } from '../../api/_lib/currency.js';

/**
 * MEDIÇÃO (somente leitura): o valor em reais que chega no E-MAIL da OS bate com o
 * PREVISTO que alguém digitou depois no orçamento?
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE (04/12/2026). Chegou "Valor total: R$ 3.500,00 …
 * O senhor nos autoriza?" e a ideia foi o sistema levar o valor para o Financeiro.
 * Antes de construir, o número: se o previsto digitado quase sempre É o valor do
 * e-mail, uma sugestão de um clique ("Usar R$ 3.500,00 como previsto") poupa
 * digitação. Se quase nunca é (desconto, renegociação, outra proposta), a sugestão
 * seria um número convincente e errado no lugar de um campo vazio — e não se constrói.
 *
 * O que conta:
 *   1. quantas OS têm e-mail com valor em reais, e quantas com o padrão CLARO
 *      ("Valor total: R$ …", "Valor: R$ …", "Total: R$ …");
 *   2. ambiguidade: quantos valores DIFERENTES a OS recebeu por e-mail;
 *   3. o que decide: entre as OS com padrão claro E previsto preenchido, o previsto é
 *      o último valor claro? algum valor claro? algum R$ qualquer? perto (±10%)? outro?
 *   4. o ganho: OS com padrão claro e SEM previsto (a tela diz "falta orçar");
 *   5. o contrato (`contracts/*.totalValue`), que é o valor que de fato foi fechado.
 *
 * Fonte: entradas `customer` do histórico (a subcoleção quando a OS já migrou; senão
 * o array). A corrente citada importada conta à parte (pode trazer a proposta de antes
 * do Serv3 entrar em cópia).
 *
 * ⚠️ Não imprime valor, nome, e-mail, assunto nem corpo: só contagens. Nada é gravado.
 * NÃO cole a saída no repositório (é público).
 *
 * Uso (PowerShell, na pasta do projeto):
 *   node scripts/infra/medir-valor-no-email.mjs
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

// "R$ 3.500,00", "R$3500", "R$ 12.480". O número em si é lido por `parseCurrencyOrNull`,
// a MESMA leitura do Financeiro — senão a comparação mediria a diferença entre parsers.
const REAIS = /R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)/gi;
// O padrão claro: o rótulo na MESMA linha, antes do valor.
const ROTULO_CLARO = /\b(?:valor\s+total|valor\s+global|total\s+geral|valor|total)\b[^\n\d]{0,25}R\$/i;

/** Valores em reais de um texto: { todos, claros } (números). */
export function valoresDoTexto(texto) {
  const todos = [];
  const claros = [];
  for (const linha of String(texto || '').split(/\r?\n/)) {
    for (const casou of linha.matchAll(REAIS)) {
      const valor = parseCurrencyOrNull(casou[1]);
      if (valor === null || valor <= 0) continue;
      todos.push(valor);
      const antes = linha.slice(0, casou.index + casou[0].length);
      if (ROTULO_CLARO.test(antes.slice(-60))) claros.push(valor);
    }
  }
  return { todos, claros };
}

/** O orçado que vale: a soma das linhas quando existem, senão o total digitado (`previstoEfetivo`). */
function previstoEfetivo(orcamento) {
  const itens = (Array.isArray(orcamento?.itens) ? orcamento.itens : [])
    .map(item => parseCurrencyOrNull(item?.valor))
    .filter(v => v !== null);
  if (itens.length > 0) return itens.reduce((s, v) => s + v, 0);
  return parseCurrencyOrNull(orcamento?.previsto);
}

const centavos = v => Math.round(v * 100);
const igual = (a, b) => centavos(a) === centavos(b);
const perto = (a, b) => Math.abs(a - b) <= 0.1 * Math.max(a, b);
const paraData = valor => (valor?.toDate ? valor.toDate() : valor ? new Date(valor) : new Date(0));

async function mensagensDoSolicitante(doc) {
  const dados = doc.data() || {};
  let entradas;
  if (dados.historySubcollectionReady === true) {
    entradas = (await doc.ref.collection('historyEntries').where('type', '==', 'customer').get()).docs.map(d => d.data());
  } else {
    entradas = (Array.isArray(dados.history) ? dados.history : [])
      .filter(e => String(e?.type || '').toLowerCase() === 'customer');
  }
  return entradas.sort((a, b) => paraData(a.time) - paraData(b.time));
}

async function main() {
  const db = connect();
  const tickets = await db.collection('tickets').get();
  console.log(`\n${EMULATOR ? 'EMULADOR' : 'PRODUÇÃO'} — valor em reais no e-mail × previsto do orçamento`);
  console.log(`OS no banco: ${tickets.size}\n`);

  const n = {
    comReais: 0, comClaro: 0, soNaCorrente: 0,
    distintos: { um: 0, dois: 0, tresOuMais: 0 },
    comparaveis: 0, ultimoClaro: 0, algumClaro: 0, algumReais: 0, perto: 0, outro: 0,
    claroSemPrevisto: 0, previstoSemReais: 0,
    comContrato: 0, contratoIgualClaro: 0, contratoIgualPrevisto: 0,
  };

  for (const doc of tickets.docs) {
    const mensagens = await mensagensDoSolicitante(doc);
    const recebidas = { todos: [], claros: [] };
    const daCorrente = { todos: [], claros: [] };
    for (const m of mensagens) {
      const alvo = m.importedFromQuote === true ? daCorrente : recebidas;
      const { todos, claros } = valoresDoTexto(m.text || m.message);
      alvo.todos.push(...todos);
      alvo.claros.push(...claros);
    }
    const todos = [...daCorrente.todos, ...recebidas.todos];
    const claros = [...daCorrente.claros, ...recebidas.claros];
    const previsto = previstoEfetivo(doc.get('orcamento'));

    if (todos.length === 0) {
      if (previsto !== null) n.previstoSemReais += 1;
      continue;
    }
    n.comReais += 1;
    if (recebidas.todos.length === 0) n.soNaCorrente += 1;

    const distintos = new Set(todos.map(centavos)).size;
    if (distintos === 1) n.distintos.um += 1;
    else if (distintos === 2) n.distintos.dois += 1;
    else n.distintos.tresOuMais += 1;

    if (claros.length > 0) {
      n.comClaro += 1;
      if (previsto === null) n.claroSemPrevisto += 1;
      else {
        n.comparaveis += 1;
        // Em cascata: cada OS cai na PRIMEIRA resposta verdadeira.
        if (igual(previsto, claros[claros.length - 1])) n.ultimoClaro += 1;
        else if (claros.some(v => igual(previsto, v))) n.algumClaro += 1;
        else if (todos.some(v => igual(previsto, v))) n.algumReais += 1;
        else if (claros.some(v => perto(previsto, v))) n.perto += 1;
        else n.outro += 1;
      }

      const contratos = (await doc.ref.collection('contracts').get()).docs
        .map(d => parseCurrencyOrNull(d.get('totalValue')))
        .filter(v => v !== null);
      if (contratos.length > 0) {
        n.comContrato += 1;
        if (contratos.some(c => claros.some(v => igual(c, v)))) n.contratoIgualClaro += 1;
        if (previsto !== null && contratos.some(c => igual(c, previsto))) n.contratoIgualPrevisto += 1;
      }
    }
  }

  const linha = (valor, texto) => console.log(`   ${String(valor).padStart(4)}  ${texto}`);
  console.log('1. E-mail com valor em reais');
  linha(n.comReais, 'OS com algum R$ em mensagem do solicitante');
  linha(n.soNaCorrente, '   …só na corrente citada importada');
  linha(n.comClaro, 'OS com o padrão CLARO ("Valor total: R$ …")');
  console.log('\n2. Quantos valores DIFERENTES a OS recebeu (das que têm R$)');
  linha(n.distintos.um, 'um só');
  linha(n.distintos.dois, 'dois');
  linha(n.distintos.tresOuMais, 'três ou mais');
  console.log(`\n3. Padrão claro E previsto preenchido: ${n.comparaveis} OS — o previsto é…`);
  linha(n.ultimoClaro, 'o ÚLTIMO valor claro (o que a sugestão ofereceria)');
  linha(n.algumClaro, 'outro valor claro (uma proposta anterior)');
  linha(n.algumReais, 'um R$ sem rótulo claro');
  linha(n.perto, 'perto de um valor claro (±10%: desconto, renegociação)');
  linha(n.outro, 'outra coisa');
  console.log('\n4. O ganho');
  linha(n.claroSemPrevisto, 'OS com padrão claro e SEM previsto (a tela diz "falta orçar")');
  linha(n.previstoSemReais, '(para comparar) OS com previsto e NENHUM R$ no e-mail');
  console.log(`\n5. Contrato fechado (das ${n.comClaro} com padrão claro)`);
  linha(n.comContrato, 'têm contrato com valor');
  linha(n.contratoIgualClaro, 'o contrato é um dos valores claros do e-mail');
  linha(n.contratoIgualPrevisto, 'o contrato é o previsto');
  console.log('');
}

// Só roda como script; importar `valoresDoTexto` (para conferir a leitura) não toca no banco.
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then(() => process.exit(0)).catch(error => {
    console.error('Falhou:', error.message);
    process.exit(1);
  });
}
