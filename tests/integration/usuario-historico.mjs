/**
 * CASOS DE ATAQUE — o que quem NÃO é da equipe recebe da OS (03/12/2026).
 *
 * Decisão do dono: o perfil Usuario não vê notas internas nem mensagens à Diretoria. O
 * parecer do `seguranca` (D1–D6, A1–A8) virou isto: os 29 casos numerados ("#12"), cada
 * um com o número do caso no nome da verificação.
 *  - D1: fora da equipe, `history: []` na lista e no delta.
 *  - D2/A6: `?historyTicketId=` → 403 para quem não é da equipe, ANTES de ler a OS.
 *  - D3: "fora da equipe" é papel fora de {Admin, Gestor}. Desde 04/12/2026 (Diretor
 *    aposentado), papel fora de {Admin, Gestor, Usuario} — `'usuario'`, `'Gestor de OS'`,
 *    `''` e o próprio `'Diretor'` — nem chega à projeção: 403 na autenticação.
 *  - D5(a): a OS projetada é lista de PERMITIDOS (`api/_lib/projecaoDaOs.js`).
 *  - A1/A3: o acompanhamento público (`?tracking=`) também, porque é o que o Usuario abre.
 *  - A7: `Cache-Control: private, no-store`.
 *
 * ⚠️ A TÉCNICA É SENTINELA, como em `rastreio-publico.mjs`: cada campo interno recebe um
 * texto `SENT-UH-…` único, e a verificação é no JSON INTEIRO da resposta. Protege campo
 * que ainda não existe. A contraprova (#24–#27) exige as MESMAS sentinelas na resposta da
 * equipe — senão um teste que não semeou nada passaria como "nada vazou".
 *
 * Handlers chamados direto, como em escrever.mjs. Pré-requisitos: emulador (auth 9099 +
 * firestore 8080) e `npm run dev:seed` (admin, gestor.e2e, diretor.e2e).
 * ⚠️ Confira a contagem final: a suíte falha se o número de PASS não for o esperado.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';

// Quantas verificações esta suíte faz. Mudou o número de casos? Mude aqui, de propósito.
const ESPERADO = 63;

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
const { default: notifications } = await import('../../api/notifications.js');
const { writeTicketHistoryEntries, serializeTicketForApi } = await import('../../api/_lib/tickets.js');
const indicadores = await import('../../api/_lib/indicadores.js');
const { placarDasAvaliacoes } = await import('../../api/_lib/avaliacao.js');
const { suspensaVigente } = await import('../../api/_lib/estadoDaOs.js');

function chamar(handler, { method, query = {}, token, body }) {
  const req = { method, query, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
  return new Promise((resolve, reject) => {
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(nome, valor) { headers[String(nome).toLowerCase()] = String(valor); },
      end(payload) {
        let json = payload;
        try { json = JSON.parse(payload); } catch { /* corpo não-JSON fica como veio */ }
        resolve({ status: res.statusCode, json, headers, texto: String(payload ?? '') });
      },
    };
    handler(req, res).catch(reject);
  });
}
const lista = token => chamar(tickets, { method: 'GET', token });
const delta = (token, since) => chamar(tickets, { method: 'GET', token, query: { since } });
const paginas = (token, id, extra = {}) => chamar(tickets, { method: 'GET', token, query: { historyTicketId: id, ...extra } });
const rastreio = trk => chamar(tickets, { method: 'GET', query: { tracking: trk } });
const acao = (token, body) => chamar(tickets, { method: 'POST', query: { route: 'acao' }, token, body });
const sino = token => chamar(notifications, { method: 'GET', token, query: { limit: '50' } });

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
async function login(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}
const CONTAS = [];
async function conta(apelido, role, siteIds) {
  const email = `uh.${apelido}.${Date.now()}@test.local`;
  const r = await fetch(`${AUTH}:signUp?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) });
  const j = await r.json();
  const docId = `user-uh-${apelido}`;
  CONTAS.push(docId);
  await db.collection('users').doc(docId).set({ name: `UH ${apelido}`, email, authUid: j.localId, role, status: 'Ativo', active: true, regionIds: [], siteIds });
  return j.idToken;
}

const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
// S1 = pql3 (Universidade), S2 = sul3 (Região Sul) — do seed.
const [A, B, C] = ['OS-993900', 'OS-993901', 'OS-993902'];
const NAO_EXISTE = 'OS-993999';
const trk = id => `trk_uh_${id.slice(-2)}`;
const chave = prefixo => `${prefixo}-${randomUUID()}`;

/** Os campos internos de OS-A, cada um com sentinela. O nome diz o que vazaria. */
const CAMPOS_A = {
  requesterEmail: 'SENT-UH-requesterEmail@x.local',
  requesterCcEmails: ['SENT-UH-requesterCc@x.local'],
  directorCcEmails: ['SENT-UH-directorCc@x.local'],
  assignedEmail: 'SENT-UH-assignedEmail@x.local',
  vendorIds: ['sent-uh-vendor'],
  responsible: { email: 'SENT-UH-responsible@x.local', name: 'SENT-UH-responsible-nome' },
  viewingBy: { name: 'SENT-UH-viewingBy', at: dias(-1) },
  operationalAttention: { kind: 'SENT-UH-opAttention', dueAt: dias(2) },
  attentionOverride: { changedBy: 'SENT-UH-override', reason: 'x', changedAt: dias(-1) },
  lastAuthorization: { quote: 'SENT-UH-quote', email: 'SENT-UH-autorizou@x.local', name: 'SENT-UH-autorizou-nome' },
  preliminaryActions: { blockerNotes: 'SENT-UH-blockerNotes', plannedStartAt: dias(3) },
  closureChecklist: { closureNotes: 'SENT-UH-closureNotes', documents: [{ id: 'd1', name: 'SENT-UH-doc.pdf', path: 'x/y' }] },
  executionProgress: { measurementSheetUrl: 'https://SENT-UH-planilha', currentPercent: 40 },
  orcamento: { previsto: 'SENT-UH-orcamento' },
  revisaoRespondidaPor: 'SENT-UH-revisao@x.local',
  lastInboundMessageId: 'SENT-UH-inbound-id',
  nextAction: { what: 'SENT-UH-nextAction-what', ownerEmail: 'SENT-UH-owner@x.local', dueAt: dias(2) },
  attention: { state: 'suspensa', reason: 'sem-verba', note: 'SENT-UH-attention-note', setBy: 'SENT-UH-setBy', reviewAt: dias(9) },
  avaliacao: { resolveu: true, nota: 4, aspectos: { prazo: 5 }, comentario: 'SENT-UH-comentario', em: dias(-1) },
  avaliacoesAnteriores: [{ resolveu: false, nota: 2, comentario: 'SENT-UH-comentario-anterior', em: dias(-9) }],
  attachments: [{ id: 'a1', name: 'SENT-UH-anexo.pdf', path: 'attachments/SENT-UH-caminho', driveFileId: 'SENT-UH-drive' }],
  campoNovoInterno: 'SENT-UH-campoNovo',
};
const VALORES_A = JSON.stringify(CAMPOS_A).match(/SENT-UH-[A-Za-z0-9-]+|sent-uh-vendor/g);

/** O histórico recente de OS-A (fica na janela embutida). */
const RECENTES_A = [
  { id: 'h-publica', type: 'customer', visibility: 'public', sender: 'Solicitante', text: 'Abri o chamado da goteira.' },
  { id: 'h-interna', type: 'internal', visibility: 'internal', sender: 'Gestora', text: 'SENT-UH-NOTA-INTERNA' },
  { id: 'h-diretoria', type: 'internal', visibility: 'internal', channel: 'director', sender: 'Gestora', text: 'SENT-UH-DIRETORIA' },
  { id: 'dropped-uh-1', type: 'customer', visibility: 'internal', sender: 'Fornecedor SENT-UH-REMETENTE-FILA', text: 'SENT-UH-EMAIL-VINCULADO orçamento R$ 12.480,00' },
  { id: 'h-anexo', type: 'internal', visibility: 'internal', sender: 'Gestora', text: 'Foto da visita.',
    attachments: [{ id: 'ah', name: 'SENT-UH-anexo-hist.jpg', path: 'attachments/SENT-UH-caminho-hist', driveFileId: 'SENT-UH-drive-hist' }] },
];
const HIST_A = ['SENT-UH-NOTA-INTERNA', 'SENT-UH-DIRETORIA', 'SENT-UH-EMAIL-VINCULADO', 'SENT-UH-REMETENTE-FILA', 'SENT-UH-anexo-hist.jpg', 'attachments/SENT-UH-caminho-hist', 'SENT-UH-drive-hist'];
const ANTIGA = 'SENT-UH-ANTIGA-SO-NA-SUBCOLECAO';

/** OS-B: antiga, sem subcoleção, linhas sem `visibility`. */
const B_LEGADO = {
  tech: 'SENT-UH-B-TECH técnico afastado por atestado (CID F32)',
  techInvalida: 'SENT-UH-B-TECH-INVALIDA atestado',
  customerCaixa: 'SENT-UH-B-CUSTOMER-MAIUSCULO licença médica',
  nome: 'SENT-UH-B-NOME (Gestor)',
  motivo: 'SENT-UH-B-MOTIVO briga com o fornecedor',
  diretorId: 'sent-uh-b-diretor-id',
  diretorEmail: 'sent-uh-b-diretor@x.local',
};

async function apagarOs(id) {
  const ref = db.collection('tickets').doc(id);
  for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
  await ref.delete().catch(() => {});
  for (const [col, campo] of [['emailOutbox', 'ticketId'], ['auditLogs', 'entityId'], ['notifications', 'ticketId']]) {
    for (const d of (await db.collection(col).where(campo, '==', id).get()).docs) await d.ref.delete();
  }
}
async function limpar() {
  for (const id of [A, B, C, NAO_EXISTE]) await apagarOs(id);
  for (const docId of CONTAS) await db.collection('users').doc(docId).delete().catch(() => {});
}

const base = (id, extra) => ({
  subject: `Teste UH ${id}`, status: 'Em andamento', priority: 'Alta', type: 'Corretiva', sector: 'Manutenção',
  requester: 'Solicitante UH', trackingToken: trk(id), time: dias(-30), createdAt: dias(-30), updatedAt: dias(-1),
  stageEnteredAt: dias(-2), macroServiceId: 'coberta-fachada', serviceCatalogId: 'pintura-fachada',
  ...extra,
});

async function semear() {
  for (const id of [A, B, C, NAO_EXISTE]) await apagarOs(id);
  await db.collection('macroServices').doc('coberta-fachada').set({ name: 'Coberta e fachada', active: true });
  await db.collection('serviceCatalog').doc('pintura-fachada').set({ name: 'Pintura de fachada', macroServiceId: 'coberta-fachada', active: true });

  // OS-A: migrada, mais de 50 entradas — a mais antiga só existe na subcoleção.
  const antigas = [{ id: 'h-antiga', type: 'internal', visibility: 'internal', sender: 'Gestora', text: ANTIGA, time: dias(-100) }];
  for (let i = 0; i < 52; i += 1) {
    antigas.push({ id: `h-rotina-${i}`, type: 'internal', visibility: 'internal', sender: 'Gestora', text: `Registro de rotina ${i}.`, time: dias(-90 + i) });
  }
  const recentes = RECENTES_A.map((e, i) => ({ ...e, time: dias(-1.5 + i * 0.01) }));
  const todas = [...antigas, ...recentes];
  const refA = db.collection('tickets').doc(A);
  await refA.set(base(A, {
    sede: 'PQL3', siteId: 'pql3', region: 'Universidade', regionId: 'universidade',
    ...CAMPOS_A, history: todas.slice(-50), historySubcollectionReady: true,
  }));
  const lote = db.batch();
  writeTicketHistoryEntries(lote, refA, todas);
  await lote.commit();

  // OS-B: antiga, S1, com diretores designados (o Diretor de S1 não a vê; o Usuario vê).
  await db.collection('tickets').doc(B).set(base(B, {
    sede: 'PQL3', siteId: 'pql3', region: 'Universidade', regionId: 'universidade',
    directorIds: [B_LEGADO.diretorId], directorEmails: [B_LEGADO.diretorEmail],
    history: [
      { id: 'b-c1', type: 'customer', sender: 'Solicitante UH', time: dias(-30), text: 'Pedido antigo, sem visibility.' },
      { id: 'b-tech', type: 'tech', sender: 'Gestora', time: dias(-20), text: B_LEGADO.tech },
      { id: 'b-tech-inv', type: 'tech', visibility: 'privado', sender: 'Gestora', time: dias(-19), text: B_LEGADO.techInvalida },
      { id: 'b-customer-caixa', type: 'CUSTOMER', visibility: 'internal', sender: 'Colega', time: dias(-18), text: B_LEGADO.customerCaixa },
      { id: 'b-cancel', type: 'system', sender: B_LEGADO.nome, time: dias(-3), text: `OS cancelada por ${B_LEGADO.nome}. Motivo: ${B_LEGADO.motivo}.` },
    ],
  }));

  // OS-C: S2, Diretor designado (fora do território dele).
  await db.collection('tickets').doc(C).set(base(C, {
    sede: 'SUL3', siteId: 'sul3', region: 'Região Sul', regionId: 'regiao-sul',
    directorEmails: ['diretor.e2e@test.local'],
    orcamento: { previsto: 'SENT-UH-C-orcamento' }, requesterEmail: 'SENT-UH-C-requester@x.local',
    history: [{ id: 'c-interna', type: 'internal', visibility: 'internal', sender: 'Gestora', time: dias(-1), text: 'SENT-UH-C-NOTA' }],
  }));
}

const vazou = (texto, lista) => lista.filter(s => texto.includes(s));
const temTodas = (texto, lista) => lista.filter(s => !texto.includes(s));
const daLista = (json, id) => (json?.tickets || []).find(t => t.id === id);
const semCache = r => String(r.headers['cache-control'] || '').replace(/\s/g, '') === 'private,no-store';

async function main() {
  await semear();
  const admin = await login('admin@test.local');
  const gestor = await login('gestor.e2e@test.local');
  const diretor = await login('diretor.e2e@test.local');
  const usuario = await conta('usuario', 'Usuario', ['pql3']);
  const semSede = await conta('sem-sede', 'Usuario', ['sede-que-nao-existe']);
  const estranhos = {
    "'usuario'": await conta('minusculo', 'usuario', ['pql3']),
    "'Gestor de OS'": await conta('legado', 'Gestor de OS', ['pql3']),
    "''": await conta('vazio', '', ['pql3']),
  };

  // ── O USUARIO NA LISTA ──────────────────────────────────────────────────────────
  const lU = await lista(usuario);
  const tU = lU.texto;
  // As listas da equipe no MESMO estado (as ações abaixo recalculam a atenção da OS).
  const [lA, lG, lD] = [await lista(admin), await lista(gestor), await lista(diretor)];
  check('a lista do Usuario responde 200', lU.status === 200, `HTTP ${lU.status}`);
  check('#1 nota interna não chega ao Usuario', !tU.includes('SENT-UH-NOTA-INTERNA'));
  check('#2 mensagem à Diretoria não chega', !tU.includes('SENT-UH-DIRETORIA'));
  check('#3 e-mail vinculado como interno (customer+internal) não chega na lista',
    vazou(tU, ['SENT-UH-EMAIL-VINCULADO', 'SENT-UH-REMETENTE-FILA']).length === 0);
  check('#4 OS antiga: tech sem visibility (dado de saúde) não chega na lista', !tU.includes('SENT-UH-B-TECH '));
  check('#5 tech com visibility inválida e CUSTOMER maiúsculo + internal não chegam na lista',
    vazou(tU, ['SENT-UH-B-TECH-INVALIDA', 'SENT-UH-B-CUSTOMER-MAIUSCULO']).length === 0);
  check('#6 linha de sistema legada: nem o nome nem o motivo na lista', vazou(tU, ['SENT-UH-B-NOME', 'SENT-UH-B-MOTIVO']).length === 0);
  check('#8 o comentário da avaliação não chega (nem o das anteriores)',
    vazou(tU, ['SENT-UH-comentario', 'SENT-UH-comentario-anterior']).length === 0);
  const avaliacaoU = daLista(lU.json, A)?.avaliacao;
  check('#8 … mas nota, resolveu, aspectos e data chegam (o placar continua)',
    avaliacaoU?.nota === 4 && avaliacaoU?.resolveu === true && avaliacaoU?.aspectos?.prazo === 5 && Boolean(avaliacaoU?.em)
    && Object.keys(avaliacaoU || {}).sort().join() === 'aspectos,em,nota,resolveu', JSON.stringify(avaliacaoU));
  check('#9 anexos da OS e do histórico não chegam (nome, caminho, id do Drive)',
    vazou(tU, ['SENT-UH-anexo.pdf', 'SENT-UH-caminho', 'SENT-UH-drive', 'SENT-UH-anexo-hist', 'SENT-UH-drive-hist']).length === 0);
  const camposInternos = [...VALORES_A.filter(v => !/comentario|anexo|caminho|drive|campoNovo/.test(v)), B_LEGADO.diretorId, B_LEGADO.diretorEmail];
  const camposVazados = vazou(tU, camposInternos);
  check('#10 nenhum campo interno da OS chega (e-mails, diretores, responsável, orçamento, notas…)',
    camposVazados.length === 0, camposVazados.length ? `VAZOU: ${camposVazados.join(', ')}` : `${camposInternos.length} sentinelas`);
  check('#11 campo desconhecido gravado na OS não chega (lista de permitidos)', !tU.includes('SENT-UH-campoNovo'));
  check('nenhuma sentinela SENT-UH- na resposta inteira do Usuario', !/SENT-UH-|sent-uh-/.test(tU),
    (tU.match(/SENT-UH-[A-Za-z0-9-]+|sent-uh-[a-z0-9.@-]+/g) || []).slice(0, 5).join(', '));

  // #22 USO LEGÍTIMO: o que o Usuario precisa chega igual ao gravado.
  const gravadaA = serializeTicketForApi({ id: A, ...(await db.collection('tickets').doc(A).get()).data() });
  const osA = daLista(lU.json, A) || {};
  // `trackingToken` saiu daqui na A5 (04/12/2026): só vai na OS que ele abriu — ver abaixo.
  const iguais = ['id', 'subject', 'requester', 'status', 'priority', 'type', 'sector', 'time', 'updatedAt',
    'createdAt', 'stageEnteredAt', 'region', 'regionId', 'sede', 'siteId', 'macroServiceId', 'serviceCatalogId']
    .filter(k => JSON.stringify(osA[k]) !== JSON.stringify(gravadaA[k]));
  check('#22 o Usuario recebe OS-A e OS-B (escopo dele)', Boolean(daLista(lU.json, A)) && Boolean(daLista(lU.json, B)));
  check('#22 as chaves permitidas chegam iguais ao gravado', iguais.length === 0, iguais.length ? `diferem: ${iguais.join(', ')}` : 'iguais');
  check('#22 nextAction e attention chegam reduzidos ao que as telas leem',
    JSON.stringify(osA.nextAction) === JSON.stringify({ dueAt: gravadaA.nextAction.dueAt })
    && JSON.stringify(osA.attention) === JSON.stringify({ state: 'suspensa', reviewAt: gravadaA.attention.reviewAt }),
    JSON.stringify([osA.nextAction, osA.attention]));
  check('#22 history é [] em toda OS da lista do Usuario',
    (lU.json.tickets || []).length > 0 && (lU.json.tickets || []).every(t => Array.isArray(t.history) && t.history.length === 0));
  // A5: OS-A não foi aberta por ele (`requesterEmail` é outro) — sem a chave, `minha: false`.
  // O lado "quem abriu recebe" é `acompanhar-so-leitura.mjs` (#20, #21).
  check('#22 OS que ele não abriu: sem trackingToken e `minha: false` (A5)',
    !('trackingToken' in osA) && osA.minha === false && !tU.includes(trk(A)), JSON.stringify({ t: osA.trackingToken, minha: osA.minha }));
  check('#28 a lista do Usuario sai com Cache-Control: private, no-store', semCache(lU), lU.headers['cache-control']);

  // #23 (parte de integração; o teste completo é tests/unit/projecaoDaOs.test.ts): as
  // contas compartilhadas com o servidor dão o mesmo número com a OS do Usuario e com
  // a OS que a equipe recebe, sobre o mesmo conjunto de OS.
  const idsDoUsuario = new Set((lU.json.tickets || []).map(t => t.id));
  const comData = t => ({ ...t, time: new Date(t.time), closedAt: t.closedAt ? new Date(t.closedAt) : null });
  const contas = ts => {
    const agora = new Date();
    const fechadas = indicadores.fechadasNoPeriodo(ts, new Date(0), agora);
    return JSON.stringify({
      volume: indicadores.volumeDoPeriodo(ts),
      travadas: indicadores.filaTravada(ts, indicadores.bloqueioParaAvancar),
      resolucao: indicadores.tempoDeResolucao(fechadas),
      placar: placarDasAvaliacoes(ts),
      suspensas: ts.filter(t => suspensaVigente(t, agora)).length,
    });
  };
  const daEquipe = (lA.json.tickets || []).filter(t => idsDoUsuario.has(t.id)).map(comData);
  const doUsuario = (lU.json.tickets || []).map(comData);
  check('#23 indicadores iguais com a OS do Usuario e a da equipe (mesmas OS)',
    daEquipe.length === doUsuario.length && contas(daEquipe) === contas(doUsuario), `${doUsuario.length} OS`);

  // ── O ACOMPANHAMENTO PÚBLICO (o que o Usuario abre pelo Início) ───────────────
  const pA = await rastreio(trk(A));
  check('#3 e-mail vinculado como interno não sai no ?tracking= (A1)',
    pA.status === 200 && vazou(pA.texto, ['SENT-UH-EMAIL-VINCULADO', 'SENT-UH-REMETENTE-FILA']).length === 0, `HTTP ${pA.status}`);
  const pB = await rastreio(trk(B));
  check('#4 tech sem visibility não sai no ?tracking= (A3)', pB.status === 200 && !pB.texto.includes('SENT-UH-B-TECH '), `HTTP ${pB.status}`);
  check('#5 tech inválida e CUSTOMER+internal não saem no ?tracking=',
    vazou(pB.texto, ['SENT-UH-B-TECH-INVALIDA', 'SENT-UH-B-CUSTOMER-MAIUSCULO']).length === 0);
  const textosB = (pB.json?.ticket?.history || []).map(h => h.text);
  check('#6 no ?tracking= a linha legada sai só "OS cancelada.", sem nome nem motivo',
    textosB.includes('OS cancelada.') && vazou(pB.texto, ['SENT-UH-B-NOME', 'SENT-UH-B-MOTIVO']).length === 0, JSON.stringify(textosB));
  check('#28 o ?tracking= sai com Cache-Control: private, no-store', semCache(pA), pA.headers['cache-control']);

  // ── A AÇÃO NOVA (trocar etapa com motivo) ───────────────────────────────────────
  const chaveEtapa = chave('etapa');
  const troca = await acao(gestor, { id: A, acao: 'trocar-etapa', chave: chaveEtapa, dados: { etapa: 'Em análise', motivo: 'SENT-UH-MOTIVO-ACAO voltou' } });
  check('#7 o Gestor troca a etapa de OS-A com motivo (200)', troca.status === 200, `HTTP ${troca.status} ${JSON.stringify(troca.json?.error || '')}`);
  const lU2 = await lista(usuario);
  check('#7 o Usuario não vê o motivo da troca', !lU2.texto.includes('SENT-UH-MOTIVO-ACAO'));
  const pA2 = await rastreio(trk(A));
  const idsPublicos = (pA2.json?.ticket?.history || []).map(h => h.id);
  check('#7 no ?tracking= só a linha pública da troca, sem o motivo',
    idsPublicos.includes(`${chaveEtapa}-publica`) && !idsPublicos.includes(chaveEtapa) && !pA2.texto.includes('SENT-UH-MOTIVO-ACAO'),
    JSON.stringify(idsPublicos.slice(-4)));

  // ── O DELTA ─────────────────────────────────────────────────────────────────────
  const since = lU2.json.serverTime;
  const nota = await acao(gestor, { id: A, acao: 'escrever', chave: chave('nota'), dados: { modo: 'interna', texto: 'SENT-UH-DELTA nota da gestora' } });
  check('a nota interna do Gestor é gravada (200)', nota.status === 200, `HTTP ${nota.status} ${JSON.stringify(nota.json?.error || '')}`);
  await db.collection('tickets').doc(C).set({ updatedAt: new Date() }, { merge: true }); // #15: toca OS-C
  const dU = await delta(usuario, since);
  check('#12 o delta do Usuario traz OS-A (mode delta)', dU.json?.mode === 'delta' && Boolean(daLista(dU.json, A)), `mode=${dU.json?.mode}`);
  check('#12 … sem a nota nova nem nenhuma outra sentinela', !/SENT-UH-|sent-uh-/.test(dU.texto),
    (dU.texto.match(/SENT-UH-[A-Za-z0-9-]+/g) || []).slice(0, 5).join(', '));
  check('#12 … e com history [] na OS-A do delta', Array.isArray(daLista(dU.json, A)?.history) && daLista(dU.json, A).history.length === 0);
  check('#15 OS-C (outra sede) não vem no delta do Usuario mesmo tocada', !daLista(dU.json, C));
  check('#28 o delta sai com Cache-Control: private, no-store', semCache(dU), dU.headers['cache-control']);

  // ── AS PÁGINAS DO HISTÓRICO ─────────────────────────────────────────────────────
  const semCorpoDeOs = r => r.status === 403 && r.json?.ok === false && !('history' in (r.json || {})) && !('ticket' in (r.json || {}))
    && !/SENT-UH-|sent-uh-/.test(r.texto);
  const pg1 = await paginas(usuario, A);
  const pg2 = await paginas(usuario, A, { historyLimit: '1' });
  const pg3 = await paginas(usuario, A, { historyLimit: '1', historyCursor: 'qualquer' });
  check('#13 páginas do histórico: 403 para o Usuario, sem corpo de OS (sem cursor, limit=1, com cursor)',
    [pg1, pg2, pg3].every(semCorpoDeOs), [pg1, pg2, pg3].map(r => r.status).join(','));
  const pgNaoExiste = await paginas(usuario, NAO_EXISTE);
  const pgNaoExisteAdmin = await paginas(admin, NAO_EXISTE);
  check('#13 A6: id inexistente também dá 403 ao Usuario (decide antes de ler a OS; sem oráculo)',
    pgNaoExiste.status === 403 && pgNaoExisteAdmin.status === 404, `Usuario ${pgNaoExiste.status}, Admin ${pgNaoExisteAdmin.status}`);
  const pgCaixa = await paginas(usuario, A.toLowerCase());
  check('#14 id em caixa trocada: 403', semCorpoDeOs(pgCaixa), `HTTP ${pgCaixa.status}`);
  check('#15 OS-C fora do escopo: ausente da lista do Usuario', !daLista(lU.json, C));
  const pgC = await paginas(usuario, C);
  check('#15 OS-C fora do escopo: páginas 403', semCorpoDeOs(pgC), `HTTP ${pgC.status}`);
  check('#28 a página recusada sai com Cache-Control: private, no-store', semCache(pg1), pg1.headers['cache-control']);

  // ── #16 SEDE INEXISTENTE, #17 PAPEL DESCONHECIDO ────────────────────────────────
  const lSemSede = await lista(semSede);
  check('#16 Usuario com sede inexistente: lista vazia', lSemSede.status === 200 && (lSemSede.json?.tickets || []).length === 0,
    `${(lSemSede.json?.tickets || []).length} OS`);
  for (const [papel, token] of Object.entries(estranhos)) {
    const l = await lista(token);
    check(`#17 papel ${papel}: a lista é 403 "Papel sem acesso.", sem OS nenhuma`,
      l.status === 403 && l.json?.error === 'Papel sem acesso.' && !l.json?.tickets && !/SENT-UH-|sent-uh-/.test(l.texto),
      `HTTP ${l.status} ${(l.texto.match(/SENT-UH-[A-Za-z0-9-]+/g) || []).slice(0, 3).join(', ')}`);
    const p = await paginas(token, A);
    check(`#17 papel ${papel}: páginas do histórico 403`, semCorpoDeOs(p), `HTTP ${p.status}`);
  }

  // ── #18 AÇÃO E #19 PATCH DO USUARIO ─────────────────────────────────────────────
  const aEscrever = await acao(usuario, { id: A, acao: 'escrever', chave: chave('nota'), dados: { modo: 'interna', texto: 'x' } });
  const aTrocar = await acao(usuario, { id: A, acao: 'trocar-etapa', chave: chave('etapa'), dados: { etapa: 'Em execução' } });
  check('#18 Usuario na ação (escrever e trocar-etapa): 403 papel, sem OS na resposta',
    [aEscrever, aTrocar].every(r => r.status === 403 && r.json?.codigo === 'papel' && !('ticket' in (r.json || {})) && !/SENT-UH-/.test(r.texto)),
    [aEscrever, aTrocar].map(r => `${r.status}/${r.json?.codigo}`).join(', '));
  const pt = await chamar(tickets, { method: 'PATCH', token: usuario, body: { id: A, updates: { priority: 'Baixa' } } });
  check('#19 Usuario no PATCH: 403, sem OS na resposta', pt.status === 403 && !('ticket' in (pt.json || {})) && !/SENT-UH-/.test(pt.texto), `HTTP ${pt.status}`);

  // ── #20 E #21 O SINO ────────────────────────────────────────────────────────────
  const msg = await chamar(tickets, { method: 'PATCH', body: { trackingToken: trk(A), publicMessage: 'Alguma novidade? SENT-UH-MSG-SOLICITANTE' } });
  await db.collection('notifications').doc(`bounce-uh-${A}`).set({
    type: 'email-bounce', ticketId: A, title: `E-mail bloqueado — ${A}`, body: 'SENT-UH-BOUNCE',
    audienceRoles: ['Admin', 'Gestor'], read: false, createdAt: new Date(), updatedAt: new Date(),
  });
  const sinoU = await sino(usuario);
  const sinoG = await sino(gestor);
  const deA = r => (r.json?.notifications || []).filter(n => n.ticketId === A).map(n => n.type);
  check('#20 mensagem do solicitante e bounce de OS-A: nenhuma chega ao Usuario',
    msg.status === 200 && sinoU.status === 200 && deA(sinoU).length === 0 && !/SENT-UH-/.test(sinoU.texto), `Usuario: [${deA(sinoU)}]`);
  check('#20 contraprova: o Gestor recebe as duas', ['requester-message', 'email-bounce'].every(t => deA(sinoG).includes(t)), `Gestor: [${deA(sinoG)}]`);
  // #21 (A4, FORA DESTA FATIA): notificação sem `audienceRoles` vai a todos. Registrado,
  // não verificado como PASS — quando A4 entrar, vira `check` com o esperado invertido.
  await db.collection('notifications').doc(`sem-audiencia-uh-${A}`).set({
    type: 'teste-sem-audiencia', ticketId: A, title: 'sem audiência', body: '', read: false, createdAt: new Date(), updatedAt: new Date(),
  });
  const sinoU2 = await sino(usuario);
  const chegou = (sinoU2.json?.notifications || []).some(n => n.type === 'teste-sem-audiencia');
  console.log(`LIMITAÇÃO  #21 (A4, fora desta fatia): notificação sem audienceRoles ${chegou ? 'CHEGA' : 'NÃO chega'} ao Usuario${chegou ? ' — conhecido' : ' — A4 parece corrigido: transforme em check'}`);

  // ── CONTRAPROVA: A EQUIPE RECEBE TUDO ───────────────────────────────────────────
  const naEquipe = [...VALORES_A, ...HIST_A];
  const faltaAdmin = temTodas(lA.texto, naEquipe);
  check('#24 Admin: a lista traz TODAS as sentinelas de OS-A (orçamento, anexos, Diretoria…)', faltaAdmin.length === 0, faltaAdmin.join(', '));
  check('#24 Admin: a lista traz OS-B com diretores e a linha legada inteira',
    temTodas(lA.texto, [B_LEGADO.diretorEmail, B_LEGADO.tech, 'SENT-UH-B-MOTIVO']).length === 0);
  const dA = await delta(admin, since);
  check('#24 Admin: o delta traz a nota nova e OS-C tocada', dA.texto.includes('SENT-UH-DELTA') && Boolean(daLista(dA.json, C)));
  let achouAntiga = false;
  let cursor;
  let voltas = 0;
  let pgA;
  do {
    pgA = await paginas(admin, A, cursor ? { historyCursor: cursor, historyLimit: '20' } : { historyLimit: '20' });
    if (pgA.texto.includes(ANTIGA)) achouAntiga = true;
    cursor = pgA.json?.nextCursor;
    voltas += 1;
  } while (cursor && voltas < 10);
  check('#24 Admin: as páginas do histórico chegam até a entrada só da subcoleção', achouAntiga, `${voltas} páginas`);
  check('#28 Admin: lista e páginas também saem com Cache-Control: private, no-store', semCache(lA) && semCache(pgA));

  const faltaGestor = temTodas(lG.texto, naEquipe);
  check('#25 Gestor S1: a lista traz TODAS as sentinelas de OS-A', faltaGestor.length === 0, faltaGestor.join(', '));
  const dG = await delta(gestor, since);
  check('#25 Gestor S1: o delta traz a nota nova', dG.texto.includes('SENT-UH-DELTA'));
  const pgG = await paginas(gestor, A, { historyLimit: '50' });
  check('#25 Gestor S1: as páginas do histórico respondem 200 com as entradas', pgG.status === 200 && pgG.texto.includes('SENT-UH-NOTA-INTERNA'), `HTTP ${pgG.status}`);

  // #26 O Diretor recebia a OS inteira; o papel foi aposentado em 04/12/2026. Agora: 403 em
  // tudo, inclusive na OS em que ainda está designado pelo campo antigo (OS-C).
  check('#26 Diretor (papel aposentado): a lista é 403, sem sentinela nenhuma',
    lD.status === 403 && lD.json?.error === 'Papel sem acesso.' && !/SENT-UH-|sent-uh-/.test(lD.texto), `HTTP ${lD.status}`);
  const dD = await delta(diretor, since);
  check('#26 Diretor (papel aposentado): o delta é 403, sem OS-C', dD.status === 403 && !/SENT-UH-|sent-uh-/.test(dD.texto), `HTTP ${dD.status}`);
  const pgD = await paginas(diretor, A, { historyLimit: '50' });
  check('#26 Diretor (papel aposentado): as páginas do histórico são 403', pgD.status === 403 && !pgD.texto.includes('SENT-UH-DIRETORIA'), `HTTP ${pgD.status}`);

  const resposta = await acao(gestor, { id: A, acao: 'escrever', chave: chave('nota'), dados: { modo: 'interna', texto: 'SENT-UH-RESPOSTA-ACAO' } });
  const ticketDaResposta = JSON.stringify(resposta.json?.ticket || {});
  check('#27 a ação devolve ao Gestor a OS inteira (histórico, anexos, orçamento)',
    resposta.status === 200 && temTodas(ticketDaResposta, ['SENT-UH-RESPOSTA-ACAO', 'SENT-UH-anexo.pdf', 'SENT-UH-anexo-hist.jpg', 'SENT-UH-orcamento', 'SENT-UH-DIRETORIA']).length === 0,
    `HTTP ${resposta.status} ${temTodas(ticketDaResposta, ['SENT-UH-RESPOSTA-ACAO', 'SENT-UH-anexo.pdf', 'SENT-UH-anexo-hist.jpg', 'SENT-UH-orcamento', 'SENT-UH-DIRETORIA']).join(', ')}`);

  await limpar();

  // #29 A CONTAGEM: emulador órfão ou caso que deixou de rodar não sai verde vazio.
  const feitas = results.length;
  check(`#29 a suíte fez as ${ESPERADO} verificações esperadas antes desta`, feitas === ESPERADO, `fez ${feitas}`);
  const falhas = results.filter(r => !r.pass).length;
  console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
  return falhas > 0 ? 1 : 0;
}

main()
  .then(async codigo => {
    await db.terminate().catch(() => {});
    process.exitCode = codigo;
  })
  .catch(async error => {
    console.error('FALHOU  erro inesperado —', error);
    await limpar().catch(() => {});
    await db.terminate().catch(() => {});
    process.exitCode = 1;
  });
