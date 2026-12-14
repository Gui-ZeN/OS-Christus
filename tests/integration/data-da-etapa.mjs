/**
 * A DATA EM QUE A OS ENTROU NA ETAPA, INFORMADA — contra o PATCH de produção.
 *
 * 16/10/2026: a data da etapa era sempre o clique, e a data real da conclusão ia para
 * a observação. Agora a tela manda `statusDate` e o servidor confere e carimba em
 * `stageEnteredAt`, `closedAt` e no marco da etapa. Este teste afirma o que fica
 * GRAVADO, não o que a resposta diz.
 *
 * ⚠️ F2.0b (03/12/2026): o PATCH só troca a etapa no Aceitar (caso 1). As outras trocas
 * passaram para a ação `?route=acao`, que resolve a data pela MESMA `aplicarTransicaoDeEtapa`.
 * ⚠️ F3.5 (14/12/2026): o caso 1 (Aceitar) saiu do PATCH para a ação `aceitar`, com a data
 * em `dados.data`. O PATCH não troca etapa nenhuma (acao-aceitar.mjs #60).
 * Voltar, cancelar e reabrir pedem motivo na ação (pular adiante não, desde 08/12); nos casos de data recusada o `codigo` prova
 * que a recusa é da data, não do motivo.
 *
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';

import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: handler } = await import('../../api/tickets.js');

const OS = 'OS-99081';
const FUSO = 3 * 60 * 60 * 1000;
const dia = deslocamento => new Date(Date.now() - FUSO + deslocamento * 86_400_000).toISOString().slice(0, 10);
const diaDe = valor => (valor?.toDate ? valor.toDate() : valor ? new Date(valor) : null);
const emFortaleza = d => (d ? new Date(d.getTime() - FUSO).toISOString().slice(0, 10) : null);

async function login(email = 'admin@test.local') {
  const r = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) }
  );
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}

// O aceite da triagem (F3.5), com a data informada em `dados.data`.
const aceitar = (token, dados) =>
  chamar(token, 'POST', { route: 'acao' }, { id: OS, acao: 'aceitar', chave: `aceite-${randomUUID()}`,
    dados: { de: 'Nova OS', equipe: 'Construtora', urgencia: 'Alta', ambientes: ['banheiro'], andar: '2', ...dados } });
// A troca de etapa que não é o Aceitar (F2.0b): pela ação.
const trocar = (token, dados) =>
  chamar(token, 'POST', { route: 'acao' }, { id: OS, acao: 'trocar-etapa', chave: `etapa-${randomUUID()}`, dados });
const DATA_RECUSADA = 'data-da-etapa-invalida';

function chamar(token, method, query, body) {
  const req = { method, query, headers: { authorization: `Bearer ${token}` }, body };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        try { resolve({ status: res.statusCode, json: JSON.parse(payload) }); }
        catch { resolve({ status: res.statusCode, json: payload }); }
      },
    };
    handler(req, res).catch(reject);
  });
}

const ler = async () => (await db.collection('tickets').doc(OS).get()).data();

async function limpar() {
  for (const d of (await db.collection('tickets').doc(OS).collection('historyEntries').get()).docs) await d.ref.delete();
  await db.collection('tickets').doc(OS).delete().catch(() => {});
  for (const col of ['emailOutbox', 'emailEvents', 'auditLogs']) {
    for (const d of (await db.collection(col).where('ticketId', '==', OS).get()).docs) await d.ref.delete();
  }
}

await limpar();
// Desde a F2.0 (02/12/2026) sair de "Em análise" exige classificação válida no catálogo,
// também pelo PATCH — os ids 'm'/'s' de antes não existem nele.
await db.collection('macroServices').doc('m').set({ name: 'Macro da data', active: true });
await db.collection('serviceCatalog').doc('s').set({ name: 'Serviço da data', macroServiceId: 'm', active: true });
const abertaEm = new Date(`${dia(-10)}T09:00:00-03:00`);
await db.collection('tickets').doc(OS).set({
  id: OS,
  subject: 'Teste da data da etapa',
  status: 'Nova OS',
  requester: 'Teste',
  requesterEmail: 'teste@cliente.local',
  sede: 'PQL3',
  siteId: 'pql3',
  regionId: 'universidade',
  macroServiceId: 'm',
  serviceCatalogId: 's',
  // Registrada HOJE com a data da OS retroativa (`time`) — o caso de registrar
  // atrasado. O limite tem que ser `time`, o que a tela mostra (auditor, 16/10).
  createdAt: new Date(),
  time: abertaEm,
  updatedAt: abertaEm,
  stageEnteredAt: abertaEm,
  marcos: { 'Nova OS': abertaEm },
  history: [],
});
const token = await login();

// 1. Triagem registrada atrasada: entrou em análise há 7 dias.
let r = await aceitar(token, { data: dia(-7) });
let t = await ler();
check('aceita a mudança com data passada', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 120)}`);
check('stageEnteredAt é o dia informado', emFortaleza(diaDe(t.stageEnteredAt)) === dia(-7), emFortaleza(diaDe(t.stageEnteredAt)));
check('o marco da etapa é o dia informado', emFortaleza(diaDe(t.marcos?.['Aguardando Parecer Técnico'])) === dia(-7));

// 2. Futuro: recusado, e nada muda.
r = await trocar(token, { etapa: 'Em execução', motivo: 'pulou etapas', data: dia(1) });
t = await ler();
check('data no futuro é recusada com 400', r.status === 400 && r.json?.codigo === DATA_RECUSADA, `HTTP ${r.status} ${r.json?.error || ''}`);
check('e a etapa não muda', t.status === 'Aguardando Parecer Técnico', t.status);

// 3. Antes da abertura: recusado.
r = await trocar(token, { etapa: 'Em execução', motivo: 'pulou etapas', data: dia(-11) });
check('data anterior à abertura é recusada com 400', r.status === 400 && r.json?.codigo === DATA_RECUSADA, `HTTP ${r.status} ${r.json?.error || ''}`);

// 3b. TRAVA (decisão do dono, 16/10): antes da entrada na etapa atual, não — o tempo
// por etapa sairia negativo. A OS entrou na etapa atual em dia(-7).
r = await trocar(token, { etapa: 'Concluída', motivo: 'pulou etapas', data: dia(-8) });
t = await ler();
check('data anterior à entrada na etapa atual é recusada com 400', r.status === 400 && r.json?.codigo === DATA_RECUSADA, `HTTP ${r.status} ${r.json?.error || ''}`);
check('e a OS continua aberta', t.status === 'Aguardando Parecer Técnico', t.status);

// 4. Conclusão registrada atrasada: a data vira o closedAt (o que os indicadores leem).
r = await trocar(token, { etapa: 'Concluída', motivo: 'pulou etapas', data: dia(-2) });
t = await ler();
check('encerra com a data informada', r.status === 200 && t.status === 'Encerrada', `HTTP ${r.status}`);
check('closedAt é o dia da conclusão informada', emFortaleza(diaDe(t.closedAt)) === dia(-2), emFortaleza(diaDe(t.closedAt)));
const registro = (Date.now() - diaDe(t.closedRegisteredAt).getTime()) / 1000;
check('o registro do encerramento é AGORA (o prazo do link conta daqui)', registro >= 0 && registro < 60, `${registro.toFixed(1)}s`);

// 5. Sem data: continua valendo o clique (tela antiga não quebra).
r = await trocar(token, { etapa: 'Em análise', motivo: 'reabrir' });
t = await ler();
const segundos = (Date.now() - diaDe(t.stageEnteredAt).getTime()) / 1000;
check('sem statusDate vale o clique', r.status === 200 && segundos >= 0 && segundos < 60, `${segundos.toFixed(1)}s atrás`);
check('reabrir limpa o closedAt e o registro', !t.closedAt && !t.closedRegisteredAt);

// 6. Encerrou por engano HOJE. A trava impede encerrar de novo com data anterior sem
// antes reabrir; a correção é REABRIR informando a data real (reabrir não trava pela
// etapa atual) e encerrar com a data real. O marco acompanha.
r = await trocar(token, { etapa: 'Concluída', motivo: 'pulou etapas' });
check('encerramento por engano, hoje', r.status === 200, `HTTP ${r.status}`);
r = await trocar(token, { etapa: 'Em análise', motivo: 'encerrou por engano', data: dia(-3) });
check('reabrir com data anterior ao encerramento errado é aceito', r.status === 200, `HTTP ${r.status} ${r.json?.error || ''}`);
r = await trocar(token, { etapa: 'Concluída', motivo: 'pulou etapas', data: dia(-1) });
t = await ler();
check(
  'reentrar com data informada sobrescreve o marco — closedAt e linha do tempo concordam',
  emFortaleza(diaDe(t.marcos?.Encerrada)) === dia(-1) && emFortaleza(diaDe(t.closedAt)) === dia(-1),
  `marco=${emFortaleza(diaDe(t.marcos?.Encerrada))} closedAt=${emFortaleza(diaDe(t.closedAt))}`
);

await limpar();
const falhas = results.filter(item => !item.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas > 0 ? 1 : 0);
