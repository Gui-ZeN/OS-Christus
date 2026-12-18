/**
 * O AVISO DE ETAPA SAI DO SERVIDOR (02/12/2026).
 *
 * Até hoje o PATCH gravava a etapa e o NAVEGADOR mandava o aviso depois: aba fechada,
 * aviso perdido; conteúdo e destinatário vindos do cliente. Agora a transação do PATCH
 * enfileira o item na outbox e o `handleSend` monta o e-mail da OS relida. Casos do
 * `seguranca` (R1–R8) que valem para o aviso ao solicitante.
 *
 * Os handlers são chamados direto, no mesmo processo, com o transporte do Gmail falso;
 * o MIME lido aqui é o que sairia. A entrega "do cron" é a mesma chamada que o worker
 * faz (Bearer CRON_SECRET + outboxKey).
 *
 * ⚠️ F2.0b (03/12/2026): o PATCH só troca a etapa no Aceitar (Nova OS → Aguardando Parecer
 * Técnico). As outras trocas daqui passaram para a ação `?route=acao`, que enfileira o MESMO
 * aviso pela mesma `aplicarTransicaoDeEtapa`; as asserções não mudaram. O Diretor (seção 8)
 * continua pelo PATCH.
 * ⚠️ F3.5 (14/12/2026): o Aceitar também saiu do PATCH (seguranca A9b) — seções 6 e 7 pela
 * ação `aceitar`, com `avisar: true` (o padrão dela é não avisar). As asserções não mudaram.
 *
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'os@christus.com.br';
process.env.APP_BASE_URL = 'https://serv3.teste';
process.env.CRON_SECRET = 'segredo-do-cron-de-teste-com-mais-de-32-caracteres';

import { randomUUID } from 'node:crypto';
import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

let enviados = [];
let contador = 0;
google.gmail = () => ({
  users: {
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async ({ requestBody }) => {
        contador += 1;
        enviados.push(Buffer.from(String(requestBody.raw).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        return { data: { id: `gmail-etapa-${contador}`, threadId: requestBody.threadId || `gthread-etapa-${contador}` } };
      },
    },
  },
});

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
const { default: mail } = await import('../../api/mail.js');

function chamar(handler, { method, query = {}, token, body }) {
  const req = { method, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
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
const patch = (token, body) => chamar(tickets, { method: 'PATCH', token, body });
// A troca de etapa que não é o Aceitar (F2.0b). `extra` vai no corpo, fora de `dados`.
const trocar = (token, id, dados, extra = {}) => chamar(tickets, {
  method: 'POST', query: { route: 'acao' }, token,
  body: { id, acao: 'trocar-etapa', chave: `etapa-${randomUUID()}`, dados, ...extra },
});
// O aceite da triagem (F3.5): a única saída de Nova OS além do cancelamento.
const aceitar = (token, id, dados = {}) => chamar(tickets, {
  method: 'POST', query: { route: 'acao' }, token,
  body: { id, acao: 'aceitar', chave: `aceite-${randomUUID()}`,
    dados: { de: 'Nova OS', equipe: 'Construtora', urgencia: 'Alta', ambientes: ['banheiro'], andar: '2', avisar: true, ...dados } },
});
const enviar = (token, body) => chamar(mail, { method: 'POST', query: { route: 'send' }, token, body });
const peloCron = (id, outboxKey) => enviar(process.env.CRON_SECRET, { ticketId: id, outboxKey });

async function login(email) {
  const r = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) }
  );
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const OS = ['OS-99281', 'OS-99282', 'OS-99283', 'OS-99284'];
const ler = async id => (await db.collection('tickets').doc(id).get()).data();
const itens = async id =>
  (await db.collection('emailOutbox').where('ticketId', '==', id).get()).docs.map(d => ({ docId: d.id, ...d.data() }));
const para = mime => (mime.match(/^To: (.*)$/m)?.[1] || '').toLowerCase();

async function limpar() {
  for (const id of OS) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
    for (const col of ['emailThreads', 'emailEvents', 'emailOutbox']) {
      for (const d of (await db.collection(col).where('ticketId', '==', id).get()).docs) await d.ref.delete();
    }
    for (const d of (await db.collection('auditLogs').where('entityId', '==', id).get()).docs) await d.ref.delete();
    await db.collection('emailThreads').doc(id).delete().catch(() => {});
  }
}

async function semear(id, extra = {}) {
  await db.collection('tickets').doc(id).set({
    subject: 'Teste do aviso de etapa', status: 'Em andamento', sede: 'PQL3',
    regionId: 'universidade', siteId: 'pql3', region: 'universidade',
    requester: 'Solicitante Teste', requesterEmail: 'sol@cliente.example',
    requesterCcEmails: ['copia@cliente.example'],
    trackingToken: `trk_etapa_${id.slice(-3)}`, time: dias(-20), stageEnteredAt: dias(-1), history: [],
    // Classificadas: desde a F2.0 todo destino de Orçamento em diante exige classificação
    // válida no catálogo, também pelo PATCH.
    macroServiceId: 'macro-aviso', serviceCatalogId: 'servico-aviso',
    // Com local: desde 18/12/2026 avançar sem ele é `sem-local`.
    ambientes: ['banheiro'], andar: '2',
    ...extra,
  });
}

await db.collection('macroServices').doc('macro-aviso').set({ name: 'Macro do aviso', active: true });
await db.collection('serviceCatalog').doc('servico-aviso').set({ name: 'Serviço do aviso', macroServiceId: 'macro-aviso', active: true });
await limpar();
for (const id of OS) await semear(id);

const gestor = await login('gestor.e2e@test.local');
const diretor = await login('diretor.e2e@test.local');
const [A, B, C, D] = OS;

// ── 1. Gestor encerra com a lista do modal: o item nasce na transação, com ator do token
// Forjados: nada disto pode chegar ao item nem ao e-mail (R8) — no corpo E em `dados`.
const FORJADOS = {
  actor: 'Diretoria', ator: { role: 'Admin' }, actorRole: 'Admin',
  html: '<b>PHISH-MARCA</b>', subject: 'PHISH-MARCA', toEmail: 'fora@evil.example',
  templateData: { ctaUrl: 'https://evil.example/PHISH-MARCA' },
};
let r = await trocar(gestor, A, {
  etapa: 'Concluída',
  destinatarios: ['sol@cliente.example', 'Quem.Pediu@cliente.example'],
  ...FORJADOS,
}, FORJADOS);
let lista = await itens(A);
const item = lista[0];
check('encerrar responde 200 com o aviso pronto para sair', r.status === 200 && r.json?.avisoDeEtapa?.agora === true, JSON.stringify(r.json));
check('um item de aviso de etapa na outbox', lista.length === 1 && item?.type === 'ticket.status.requester', `${lista.length} ${item?.type}`);
check('a lista vai normalizada (caixa baixa)', JSON.stringify(item?.destinatarios) === '["sol@cliente.example","quem.pediu@cliente.example"]', JSON.stringify(item?.destinatarios));
check('o ator vem do TOKEN, não do corpo (R8)', item?.ator?.role === 'Gestor' && Boolean(item?.ator?.uid), JSON.stringify(item?.ator));
check('nada do corpo forjado entra no item (R8)', !JSON.stringify(item).includes('PHISH-MARCA') && !JSON.stringify(item).includes('evil.example'));
const auditoria = (await db.collection('auditLogs').where('entityId', '==', A).get()).docs
  .map(d => d.data()).find(a => a.action === 'tickets.status.change');
check('a auditoria guarda a lista e quem encerrou (R1)', auditoria?.after?.avisoDeEtapa?.destinatarios?.includes('quem.pediu@cliente.example') && /gestor/i.test(String(auditoria?.actor)), String(auditoria?.actor));

// Os campos que o aviso grava na OS saem da API como data em texto, nunca como
// Timestamp cru (auditor): o teste de contrato não os via porque este teste apaga as OS.
const respostaDaLista = await chamar(tickets, { method: 'GET', token: gestor });
const naApi = (respostaDaLista.json?.tickets || []).find(t => t.id === A) || {};
for (const campo of ['etapaRegistradaEm', 'avisoDeEtapaAgendadoAte', 'fechamentoAvisadoEm']) {
  check(`a API devolve ${campo} como data em texto`,
    typeof naApi[campo] === 'string' && !Number.isNaN(Date.parse(naApi[campo])),
    JSON.stringify(naApi[campo]));
}

// A tela pede a entrega já
enviados = [];
r = await enviar(gestor, { ticketId: A, outboxKey: item.id });
const mimeA = enviados.join('\n');
const tokenA = (await ler(A)).avaliacaoToken;
check('o pedido da tela entrega um e-mail', r.status === 200 && enviados.length === 1, `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
check('vai SÓ para a lista conferida, sem as cópias da OS', para(mimeA).includes('quem.pediu@cliente.example') && para(mimeA).includes('sol@cliente.example') && !mimeA.toLowerCase().includes('copia@cliente.example'), para(mimeA));
check('leva o link de avaliação (quem encerrou é Gestor)', Boolean(tokenA) && mimeA.includes(`?avaliar=${tokenA}`));
check('não leva o link de acompanhamento', !mimeA.includes('?tracking='));
check('nada do corpo forjado no e-mail (H1)', !mimeA.includes('PHISH-MARCA') && !mimeA.includes('evil.example'));

// Repetir não duplica (C1/C2)
enviados = [];
r = await enviar(gestor, { ticketId: A, outboxKey: item.id });
const r2 = await peloCron(A, item.id);
check('pedir de novo, ou o cron passar, não manda outro', enviados.length === 0 && r.json?.alreadySent && r2.json?.alreadySent, `${enviados.length} ${JSON.stringify(r.json)}`);

// ── 2. A lista malformada é recusada ANTES de tocar na OS (R1)
for (const ruim of [
  Array.from({ length: 11 }, (_, i) => `p${i}@x.example`),
  ['a@x.example\r\nBcc: z@evil.example'],
  ['a@x.example, b@evil.example'],
  ['"chefe@christus.com.br" <x@evil.example>'],
  [42],
]) {
  const antes = (await itens(B)).length;
  r = await trocar(gestor, B, { etapa: 'Concluída', destinatarios: ruim });
  check(`lista malformada → 400, OS intacta: ${JSON.stringify(ruim).slice(0, 40)}`,
    r.status === 400 && (await ler(B)).status === 'Em andamento' && (await itens(B)).length === antes, `HTTP ${r.status}`);
}

// Com o aviso desligado a lista grande não trava o encerramento (auditor, achado 3).
await semear(B);
for (const d of (await db.collection('emailOutbox').where('ticketId', '==', B).get()).docs) await d.ref.delete();
r = await trocar(gestor, B, {
  etapa: 'Concluída', avisar: false,
  destinatarios: Array.from({ length: 15 }, (_, i) => `p${i}@x.example`),
});
check('aviso desligado + lista de 15: encerra, sem aviso', r.status === 200 && (await ler(B)).status === 'Encerrada' && (await itens(B)).length === 0, `HTTP ${r.status}`);
await semear(B);
for (const d of (await db.collection('emailOutbox').where('ticketId', '==', B).get()).docs) await d.ref.delete();

// ── 3. Lista vazia ao encerrar = ninguém; fora do encerramento a lista é ignorada
r = await trocar(gestor, B, { etapa: 'Concluída', destinatarios: [] });
check('encerrar com lista vazia não enfileira aviso', r.status === 200 && (await itens(B)).length === 0 && !r.json?.avisoDeEtapa);
r = await trocar(gestor, B, { etapa: 'Em execução', motivo: 'reabrir', destinatarios: ['fora@x.example'] });
lista = await itens(B);
check('reabrir com lista: a lista é ignorada, o aviso é do solicitante (A3)', lista.length === 1 && lista[0].destinatarios == null, JSON.stringify(lista.map(i => i.destinatarios)));

// ── 4. Só `avisarSolicitante === false` cala (R2)
r = await trocar(gestor, C, { etapa: 'Concluída', avisar: 'false' });
check('"false" em texto NÃO cala o aviso', (await itens(C)).length === 1);
r = await trocar(gestor, C, { etapa: 'Em execução', motivo: 'reabrir', avisar: false });
check('false cala: nenhum item novo', (await itens(C)).length === 1);
const auditoriaC = (await db.collection('auditLogs').where('entityId', '==', C).get()).docs
  .map(d => d.data()).filter(a => a.action === 'tickets.status.change')
  .find(a => a.after?.status === 'Em andamento');
check('quem calou o aviso fica na auditoria', auditoriaC?.after?.avisoDeEtapa?.avisarSolicitante === false);

// ── 5. Encerrar → reabrir → encerrar: o item do 1º encerramento não sai (R3)
await semear(D, { status: 'Em andamento' });
await trocar(gestor, D, { etapa: 'Concluída', destinatarios: ['lista1@cliente.example'] });
const velho = (await itens(D))[0];
await trocar(gestor, D, { etapa: 'Em execução', motivo: 'reabrir', avisar: false });
await trocar(gestor, D, { etapa: 'Concluída', destinatarios: ['lista2@cliente.example'] });
const novo = (await itens(D)).find(i => i.id !== velho.id && i.etapa === 'Encerrada');
// R7: só um encerramento por janela fura a fila. O 2º, minutos depois, espera.
const esperaDoNovo = novo?.nextAttemptAt?.toDate?.().getTime() - Date.now();
check('o 2º encerramento em menos de 30 min NÃO sai na hora (R7)', esperaDoNovo > 25 * 60_000, `${Math.round(esperaDoNovo / 60_000)} min`);
enviados = [];
r = await enviar(gestor, { ticketId: D, outboxKey: novo.id });
check('e a tela não consegue adiantá-lo', enviados.length === 0 && r.json?.skipped === 'backoff-active', JSON.stringify(r.json));
// Passada a janela (simulada), segue a prova do R3 e do link.
await db.collection('emailOutbox').doc(novo.docId).update({ nextAttemptAt: null });
enviados = [];
r = await peloCron(D, velho.id);
const velhoDepois = (await itens(D)).find(i => i.id === velho.id);
check('o item velho é encerrado sem enviar', r.json?.skipped === 'etapa-mudou' && enviados.length === 0, JSON.stringify(r.json));
check('e fica marcado como obsoleto', velhoDepois?.status === 'dead-letter' && velhoDepois?.obsolete === true);
r = await peloCron(D, novo.id);
const tokenD = (await ler(D)).avaliacaoToken;
const mimeD = enviados.join('\n');
check('o cron entrega o do 2º encerramento, com o link (quem encerrou é Gestor)', enviados.length === 1 && mimeD.includes(`?avaliar=${tokenD}`), `${enviados.length} ${JSON.stringify(r.json).slice(0, 120)}`);
check('a lista do 1º encerramento nunca recebe o 2º link', !para(mimeD).includes('lista1@cliente.example') && para(mimeD).includes('lista2@cliente.example'), para(mimeD));

// O aviso que ficou para trás não é "intervenção necessária" na Saúde do E-mail: ir e
// voltar de etapa é operação normal, e o card não pode crescer com ela (auditor).
const admin = await login('admin@test.local');
const saude = await chamar(mail, { method: 'GET', query: { route: 'health' }, token: admin });
const mortosDeVerdade = (await db.collection('emailOutbox').where('status', '==', 'dead-letter').get())
  .docs.filter(d => d.data().obsolete !== true).length;
check('a Saúde do E-mail não conta o aviso obsoleto como intervenção',
  saude.status === 200 && saude.json?.outbox?.['dead-letter'] === mortosDeVerdade,
  `HTTP ${saude.status} card=${saude.json?.outbox?.['dead-letter']} reais=${mortosDeVerdade}`);

// ── 6. No máximo um aviso por OS a cada 30 min; o que espera não sai antes (R7)
await semear(B, { status: 'Nova OS', avisoDeEtapaAgendadoAte: Timestamp.fromDate(new Date(Date.now() - 5 * 60_000)) });
for (const d of (await db.collection('emailOutbox').where('ticketId', '==', B).get()).docs) await d.ref.delete();
r = await aceitar(gestor, B);
const marcado = (await itens(B))[0];
const espera = marcado?.nextAttemptAt?.toDate?.().getTime() - Date.now();
check('aviso 5 min depois do anterior fica marcado para ~25 min', r.json?.avisoDeEtapa?.agora === false && espera > 20 * 60_000 && espera <= 25 * 60_000, `${Math.round(espera / 60_000)} min`);
enviados = [];
const pelaTela = await enviar(gestor, { ticketId: B, outboxKey: marcado.id });
const doCron = await peloCron(B, marcado.id);
check('nem a tela nem o cron adiantam o aviso marcado', enviados.length === 0 && pelaTela.json?.skipped === 'backoff-active' && doCron.json?.skipped === 'backoff-active', `${JSON.stringify(pelaTela.json)} ${JSON.stringify(doCron.json)}`);

// ── 7. Aviso que não é de encerramento nunca leva a avaliação (G2)
await semear(C, { status: 'Nova OS' });
for (const d of (await db.collection('emailOutbox').where('ticketId', '==', C).get()).docs) await d.ref.delete();
r = await aceitar(gestor, C);
check('(F3.5) o aceite pela ação responde 200 e enfileira o aviso', r.status === 200 && (await itens(C)).length === 1, `HTTP ${r.status} ${r.json?.codigo || ''}`);
enviados = [];
r = await peloCron(C, (await itens(C))[0].id);
const mimeC = enviados.join('\n');
const copiaC = (mimeC.match(/^Cc: (.*)$/m)?.[1] || '').toLowerCase();
check('a triagem avisa o solicitante e as cópias da OS',
  enviados.length === 1 && para(mimeC).includes('sol@cliente.example') && copiaC.includes('copia@cliente.example'),
  `${enviados.length} To=${para(mimeC)} Cc=${copiaC}`);
check('sem link de avaliação fora do encerramento', !mimeC.includes('?avaliar='));
check('com o link de acompanhamento', mimeC.includes('?tracking='));

// ── 8. Etapa interna não avisa; Diretor não troca etapa
await trocar(gestor, C, { etapa: 'Em orçamento' });
check('etapa interna (orçamento) não enfileira aviso', (await itens(C)).length === 1);
// O Diretor foi aposentado em 04/12/2026: o PATCH dele é 403 na autenticação. O que
// importa é o efeito: nada encerra e nenhum aviso nasce.
r = await patch(diretor, { id: C, updates: { status: 'Encerrada' } });
check('Diretor (papel aposentado) → 403, não encerra e não gera aviso', r.status === 403 && (await ler(C)).status === 'Aguardando Orçamento' && (await itens(C)).length === 1 && !r.json?.avisoDeEtapa, `HTTP ${r.status}`);

await limpar();
const falhas = results.filter(x => !x.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas ? 1 : 0);
