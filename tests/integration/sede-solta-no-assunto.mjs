/**
 * A SEDE CITADA SOLTA NO ASSUNTO, SEM [SEDE] ("Vazamento no banheiro Dom Luís").
 *
 * 82% dos e-mails da fila "sem sede" chegavam sem colchete, e a sede citada uma única
 * vez no assunto era a que a triagem escolhia em 57 de 59 (medido em produção, dez/2026).
 * O dono decidiu: a OS nasce sozinha nessa sede.
 *
 * ⚠️ METADE DESTE ARQUIVO É O QUE NÃO PODE VIRAR OS. Os casos A16–A27 são os de ataque
 * do seguranca (revisão de desenho, 04/12): resposta a e-mail do próprio Serv3 (o aviso
 * de chuva), resposta automática, newsletter, colchete de notificação, conversa com irmã
 * na fila, conversa de OS apagada, remetente de fora citando OS. Afrouxar qualquer um
 * deles para "ganhar" mais OS automáticas é mandar OS para a equipe errada.
 *
 * E a outra metade é o que TEM que virar OS: resposta e encaminhamento ENTRE PESSOAS.
 * Barrar toda resposta foi a 1ª versão, e cortava 43 das 45 OS que nasceriam sozinhas
 * (medição de produção, 04/12) — com a triagem tendo escolhido a sede citada nas 43.
 *
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`
 * (sedes DL e PE na Universidade, SUL3 na Região Sul).
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.GMAIL_CLIENT_ID = 'dummy-id';
process.env.GMAIL_CLIENT_SECRET = 'dummy-secret';
process.env.GMAIL_REFRESH_TOKEN = 'dummy-refresh';
process.env.GMAIL_FROM_EMAIL = 'os@christus.com.br';
process.env.TICKET_NOTIFICATION_EMAIL = 'os@christus.com.br';
process.env.GMAIL_SYNC_SECRET = 'segredo-de-teste';
process.env.APP_BASE_URL = 'http://localhost:3000';

import { google } from 'googleapis';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const caixaDeEntrada = [];
// Conversas em que a caixa do Serv3 já ENVIOU algo (rótulo SENT) — o sinal real de
// "resposta ao Serv3", já que o Gmail troca o nosso Message-Id (R1-a, 04/12).
const CONVERSAS_COM_ENVIO = new Set(['gthread-ss-2', 'gthread-ss-22']);
const GMAIL_FORA_DO_AR = 'gthread-ss-23';
google.gmail = () => ({
  users: {
    threads: {
      get: async ({ id }) => {
        if (id === GMAIL_FORA_DO_AR) throw new Error('503 Backend Error');
        const recebida = { id: `m-${id}`, labelIds: ['INBOX', 'UNREAD'] };
        return { data: { id, messages: CONVERSAS_COM_ENVIO.has(id) ? [{ id: `s-${id}`, labelIds: ['SENT'] }, recebida] : [recebida] } };
      },
    },
    getProfile: async () => ({ data: { emailAddress: 'os@christus.com.br' } }),
    messages: {
      send: async () => ({ data: { id: 'ignorado', threadId: 'ignorado' } }),
      list: async () => ({ data: { messages: caixaDeEntrada.map(m => ({ id: m.id })) } }),
      get: async ({ id }) => {
        const m = caixaDeEntrada.find(x => x.id === id);
        if (!m) throw new Error(`mensagem ${id} inexistente`);
        return { data: m };
      },
      attachments: { get: async () => ({ data: { data: '' } }) },
    },
  },
});

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: handler } = await import('../../api/mail.js');
const { canUserAccessTicket, readTerritoryCatalog } = await import('../../api/_lib/ticketAccess.js');
const { isPublicTrackingHistoryEntry } = await import('../../api/_lib/historicoPublico.js');

function chamar(route, { method = 'POST', body = {}, token = null, query = {} } = {}) {
  const req = { method, query: { route, ...query }, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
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

const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const PESSOA = 'Fulana <fulana.sedesolta@cliente.local>';

// Cada mensagem: id do Gmail, conversa, assunto, cabeçalhos extras, remetente.
function mensagem(n, { thread = `gthread-ss-${n}`, assunto, extras = [], de = PESSOA, corpo = 'Favor verificar.' }) {
  return {
    id: `g-ss-${n}`,
    threadId: thread,
    historyId: String(n),
    labelIds: ['INBOX'],
    internalDate: String(Date.now() + n),
    payload: {
      headers: [
        { name: 'From', value: de },
        { name: 'To', value: 'os@christus.com.br' },
        { name: 'Subject', value: assunto },
        { name: 'Message-Id', value: `<ss-${n}@cliente.local>` },
        ...extras,
      ],
      mimeType: 'text/plain',
      body: { data: b64url(corpo) },
    },
  };
}

const TODAS_AS_THREADS = Array.from({ length: 27 }, (_, i) => `gthread-ss-${i}`);
const TODOS_OS_IDS = Array.from({ length: 27 }, (_, i) => `<ss-${i}@cliente.local>`);
const LAPIDE = 'OS-SSLAP';
const IRMA = 'drop-ss-irma';
const DESCARTADA = 'drop-ss-descartada';
const API = 'http://127.0.0.1:3001';

// O `gmailThreadId` mora na conversa (`emailThreads`), não na OS.
async function osDaConversa(threadId) {
  const conversas = await db.collection('emailThreads').where('gmailThreadId', '==', threadId).get();
  const ids = [...new Set(conversas.docs.map(d => d.data()?.ticketId).filter(Boolean))];
  const docs = await Promise.all(ids.map(id => db.collection('tickets').doc(id).get()));
  return docs.filter(d => d.exists);
}
async function naFila(n) {
  const snap = await db.collection('inboundDropped').where('messageId', '==', `<ss-${n}@cliente.local>`).get();
  return snap.empty ? null : snap.docs[0].data();
}
async function osComAssunto(assunto) {
  return (await db.collection('tickets').where('subject', '==', assunto).get()).docs;
}

async function limpar() {
  const criadas = new Set();
  for (const th of TODAS_AS_THREADS) for (const d of await osDaConversa(th)) criadas.add(d.id);
  for (const d of (await db.collection('tickets').where('requesterEmail', '==', 'fulana.sedesolta@cliente.local').get()).docs) criadas.add(d.id);
  for (const id of criadas) {
    const ref = db.collection('tickets').doc(id);
    for (const d of (await ref.collection('historyEntries').get()).docs) await d.ref.delete();
    await ref.delete().catch(() => {});
    for (const d of (await db.collection('emailOutbox').where('ticketId', '==', id).get()).docs) await d.ref.delete();
    const t = db.collection('emailThreads').doc(id);
    for (const d of (await t.collection('messages').get()).docs) await d.ref.delete();
    await t.delete().catch(() => {});
    for (const col of ['emailEvents', 'ticketInbound']) {
      for (const d of (await db.collection(col).where('ticketId', '==', id).get()).docs) await d.ref.delete();
    }
  }
  await db.collection('deletedTickets').doc(LAPIDE).delete().catch(() => {});
  await db.collection('inboundDropped').doc(IRMA).delete().catch(() => {});
  await db.collection('inboundDropped').doc(DESCARTADA).delete().catch(() => {});
  for (const mid of TODOS_OS_IDS) {
    for (const col of ['inboundDropped', 'inboundMessageLocks']) {
      for (const d of (await db.collection(col).where('messageId', '==', mid).get()).docs) await d.ref.delete();
    }
  }
  await db.collection('config').doc('gmailSync').delete().catch(() => {});
}

async function sincronizar() {
  // O sync lembra o que já viu; sem zerar, a 2ª rodada não enxerga as mensagens novas.
  await db.collection('config').doc('gmailSync').delete().catch(() => {});
  const r = await chamar('gmail-sync', { token: 'segredo-de-teste' });
  if (r.status !== 200) throw new Error(`gmail-sync respondeu ${r.status}: ${JSON.stringify(r.json)}`);
}

await limpar();
const agora = new Date();

// A20: a conversa 7 já tem uma mensagem esperando na fila.
await db.collection('inboundDropped').doc(IRMA).set({
  fromEmail: 'fulana.sedesolta@cliente.local',
  subject: 'Pedido sem sede',
  text: 'Primeira mensagem da conversa.',
  messageId: '<ss-irma@cliente.local>',
  threadId: 'gthread-ss-7',
  reason: 'sem-sede-e-sem-vinculo',
  status: 'pendente',
  attachmentCount: 0,
  attachments: [],
  receivedAt: agora,
  createdAt: agora,
});
// R1-c: a 1ª mensagem da conversa 20 foi DESCARTADA por alguém na triagem.
await db.collection('inboundDropped').doc(DESCARTADA).set({
  fromEmail: 'fulana.sedesolta@cliente.local',
  subject: 'Assunto descartado',
  text: 'Primeira mensagem, descartada.',
  messageId: '<ss-descartada@cliente.local>',
  threadId: 'gthread-ss-20',
  reason: 'sem-sede-e-sem-vinculo',
  status: 'resolvido',
  resolution: 'descartada',
  attachmentCount: 0,
  attachments: [],
  receivedAt: agora,
  createdAt: agora,
});
// A22: a conversa 8 era de uma OS apagada.
await db.collection('deletedTickets').doc(LAPIDE).set({
  ticketId: LAPIDE,
  gmailThreadId: 'gthread-ss-8',
  subject: 'Assunto apagado de propósito',
  deletedAt: agora,
});

caixaDeEntrada.push(
  mensagem(1, { assunto: 'Vazamento no banheiro Dom Luís' }),
  // A resposta como chega de verdade: o In-Reply-To é o id que o GMAIL deu ao aviso
  // (`<…@mail.gmail.com>`), não o `<os-…>` que pusemos. Quem denuncia é a conversa.
  mensagem(2, { assunto: 'Re: Começou a chover na sede DL — verificar pontos de goteira', extras: [{ name: 'In-Reply-To', value: '<CAPbLSPWexemplo-aviso@mail.gmail.com>' }] }),
  mensagem(3, { assunto: 'ENC: Orçamento portão Dom Luís' }),
  mensagem(4, { assunto: 'Fora do escritório - Dom Luís', extras: [{ name: 'X-Autoreply', value: 'yes' }] }),
  mensagem(5, { assunto: 'Promoção Dom Luís', extras: [{ name: 'List-Unsubscribe', value: '<mailto:sair@lista.exemplo>' }] }),
  mensagem(6, { assunto: '[GitHub] Dom Luís build failed' }),
  mensagem(7, { thread: 'gthread-ss-7', assunto: 'Vazamento Dom Luís' }),
  mensagem(8, { thread: 'gthread-ss-8', assunto: 'Vazamento Dom Luís bloco B' }),
  mensagem(9, { assunto: '[PE] vazamento Dom Luís' }),
  mensagem(10, { thread: 'gthread-ss-10', assunto: 'Lâmpada queimada Parque Ecológico' }),
  mensagem(11, { thread: 'gthread-ss-10', assunto: 'mais uma foto', corpo: 'Segue mais uma foto.' }),
  mensagem(13, { assunto: 'Problema Dom Luís e Parque Ecológico' }),
  mensagem(14, { assunto: 'pe direito da sala 3 rachado' }),
  mensagem(15, { assunto: 'Re: TELHADO Dom Luís', extras: [{ name: 'In-Reply-To', value: '<CAconversa-entre-pessoas@mail.gmail.com>' }] }),
  // Revisão de depois do seguranca (04/12): máquina pelo caminho inteiro, irmã descartada,
  // encaminhamento do aviso de chuva sem cabeçalho (só o rodapé no corpo).
  mensagem(16, { assunto: 'Boletim Dom Luís', extras: [{ name: 'List-Id', value: '<boletim.lista.exemplo>' }] }),
  mensagem(17, { assunto: 'Ausente Dom Luís', extras: [{ name: 'X-Auto-Response-Suppress', value: 'All' }] }),
  mensagem(18, { assunto: 'Resposta automática Dom Luís', extras: [{ name: 'Auto-Submitted', value: 'auto-replied' }] }),
  mensagem(19, { assunto: 'Vazamento Dom Luís portaria', de: 'Sistema <no-reply@exemplo.com>' }),
  mensagem(20, { thread: 'gthread-ss-20', assunto: 'Vazamento Dom Luís depois do descarte' }),
  mensagem(21, { assunto: 'ENC: Começou a chover na sede DL — verificar pontos de goteira',
    corpo: 'Vejam isso.\n\n---------- Forwarded message ---------\nAviso automático do Serv3. Fontes: CEMADEN e aviationweather.gov (NOAA).' }),
  // R1-a (seguranca, 07/12): a checagem de visita NÃO tem rodapé; "ok, vou ver" sem citar
  // só é reconhecível pela conversa. E se o Gmail falhar na consulta, a dúvida vai para a fila.
  mensagem(22, { assunto: 'Re: 3 visitas sem confirmação na Dom Luís', corpo: 'ok, vou ver',
    extras: [{ name: 'In-Reply-To', value: '<CAPbLSPWexemplo-checagem@mail.gmail.com>' }] }),
  mensagem(23, { assunto: 'Vazamento Dom Luís sala 9' }),
  // E1-a (07/12): a checagem encaminhada numa conversa NOVA — sem SENT nela, sem rodapé
  // no e-mail; só o cabeçalho citado com a caixa do sistema denuncia.
  mensagem(24, { assunto: 'Fwd: 3 visitas sem confirmação na Dom Luís',
    corpo: 'Pode ver isso?\n\n---------- Forwarded message ---------\nFrom: SERV3 <os@christus.com.br>\nDate: qua., 3 de dez. de 2026\nSubject: 3 visitas sem confirmação na Dom Luís\n\n3 visitas ainda sem confirmação.' }),
);
await sincronizar();

// ── A24: o caso que TEM que passar ──────────────────────────────────────────
const [os1Doc] = await osDaConversa('gthread-ss-1');
const os1 = os1Doc?.data();
check('A24 "Vazamento no banheiro Dom Luís" vira OS sozinha', Boolean(os1), os1 ? os1.id : 'nenhuma OS');
if (os1) {
  check('A24 na sede DL e na região dela', os1.sede === 'DL' && os1.siteId === 'dl' && os1.regionId === 'universidade',
    `sede=${os1.sede} siteId=${os1.siteId} regionId=${os1.regionId}`);
  check('A24 o assunto da OS é o assunto do e-mail', os1.subject === 'Vazamento no banheiro Dom Luís', os1.subject);
  const entradas = (await db.collection('tickets').doc(os1.id).collection('historyEntries').get()).docs.map(d => d.data());
  const nota = entradas.find(e => String(e.text || '').includes('reconhecida'));
  check('A24 o histórico diz que a sede foi deduzida, e de onde', Boolean(nota) && nota.text.includes('"dom luis"') && nota.text.includes('Sede DL'),
    nota ? nota.text : 'sem a nota');
  check('A24 a nota é de sistema e interna', nota?.type === 'system' && nota?.visibility === 'internal');
  check('A24 a página pública recusa a nota', nota ? isPublicTrackingHistoryEntry(nota) === false : false);
  const territorio = await readTerritoryCatalog(db);
  const gestorDaUni = { role: 'Gestor', regionIds: ['universidade'], siteIds: [] };
  const gestorDoSul = { role: 'Gestor', regionIds: ['regiao-sul'], siteIds: [] };
  check('A24 o Gestor da Universidade vê a OS', canUserAccessTicket(gestorDaUni, os1, territorio.regions, territorio.sites));
  check('A24 o Gestor da Região Sul NÃO vê a OS', !canUserAccessTicket(gestorDoSul, os1, territorio.regions, territorio.sites));
  // Pela ROTA pública, não pelo predicado: a mensagem de quem abriu chega, a nota não.
  const rastreio = await fetch(`${API}/api/tickets?tracking=${encodeURIComponent(os1.trackingToken)}`);
  const publico = await rastreio.json().catch(() => ({}));
  const textos = (publico.ticket?.history || []).map(h => String(h.text || ''));
  check('A24 a rota pública responde', rastreio.status === 200, `HTTP ${rastreio.status}`);
  check('A24 a página pública mostra a mensagem de quem abriu', textos.some(t => t.includes('Favor verificar')));
  check('A24 a página pública NÃO mostra a nota da sede deduzida', !textos.some(t => t.includes('reconhecida')));
}

// ── O que NÃO pode virar OS ─────────────────────────────────────────────────
for (const [n, caso, motivo, assunto] of [
  [2, 'A16 resposta ao aviso de chuva (a conversa tem envio do Serv3)', 'sem-sede-e-sem-vinculo', 'Re: Começou a chover na sede DL — verificar pontos de goteira'],
  [22, 'R1-a "ok, vou ver" à checagem de visita, sem rodapé (a conversa tem envio do Serv3)', 'sem-sede-e-sem-vinculo', 'Re: 3 visitas sem confirmação na Dom Luís'],
  [23, 'Gmail falhou ao consultar a conversa: na dúvida, fila', 'sem-sede-e-sem-vinculo', 'Vazamento Dom Luís sala 9'],
  [24, 'E1-a checagem do Serv3 encaminhada numa conversa nova (cita a caixa do sistema)', 'sem-sede-e-sem-vinculo', '3 visitas sem confirmação na Dom Luís'],
  [5, 'A19 newsletter (List-Unsubscribe)', 'sem-sede-e-sem-vinculo', 'Promoção Dom Luís'],
  [6, 'A26 colchete de notificação', 'sem-sede-e-sem-vinculo', '[GitHub] Dom Luís build failed'],
  [7, 'A20 conversa com irmã esperando na fila', 'sem-sede-e-sem-vinculo', 'Vazamento Dom Luís'],
  [8, 'A22 conversa de OS apagada', 'os-apagada', 'Vazamento Dom Luís bloco B'],
  [13, 'duas sedes citadas', 'sem-sede-e-sem-vinculo', 'Problema Dom Luís e Parque Ecológico'],
  [14, 'A3 "pe" minúsculo não é a sede PE', 'sem-sede-e-sem-vinculo', 'pe direito da sala 3 rachado'],
]) {
  const fila = await naFila(n);
  const osCriadas = (await osDaConversa(`gthread-ss-${n}`)).length + (await osComAssunto(assunto)).length;
  check(`${caso}: vai para a fila, sem OS`, fila?.reason === motivo && osCriadas === 0,
    `fila=${fila?.reason ?? 'não'} OS=${osCriadas}`);
}
// Máquina pelo caminho inteiro (o gmail.js extrai o cabeçalho de verdade), irmã descartada
// e o encaminhamento do aviso: nenhum vira OS. Máquina pode ser ignorada de vez ou ir para a fila.
for (const [n, caso, assunto] of [
  [16, 'List-Id (lista/grupo)', 'Boletim Dom Luís'],
  [17, 'X-Auto-Response-Suppress', 'Ausente Dom Luís'],
  [18, 'Auto-Submitted: auto-replied', 'Resposta automática Dom Luís'],
  [19, 'remetente no-reply', 'Vazamento Dom Luís portaria'],
  [20, 'R1-c conversa cuja 1ª mensagem foi DESCARTADA', 'Vazamento Dom Luís depois do descarte'],
  [21, 'R1-b ENC do aviso de chuva, sem cabeçalho, com o rodapé', 'Começou a chover na sede DL — verificar pontos de goteira'],
]) {
  const osCriadas = (await osDaConversa(`gthread-ss-${n}`)).length + (await osComAssunto(assunto)).length;
  check(`${caso}: não vira OS`, osCriadas === 0, `OS=${osCriadas}`);
}
// A18: resposta automática pode ser ignorada de vez ou ir para a fila — só não pode virar OS.
check('A18 resposta automática (X-Autoreply) não vira OS',
  (await osDaConversa('gthread-ss-4')).length === 0 && (await osComAssunto('Fora do escritório - Dom Luís')).length === 0);

// ── Resposta e encaminhamento entre pessoas viram OS ───────────────────────
for (const [n, caso, assuntoDaOs] of [
  [3, 'A17 encaminhamento "ENC:" entre pessoas', 'Orçamento portão Dom Luís'],
  [15, 'resposta entre pessoas "Re: TELHADO Dom Luís"', 'TELHADO Dom Luís'],
]) {
  const [doc] = await osDaConversa(`gthread-ss-${n}`);
  const os = doc?.data();
  check(`${caso} vira OS em DL`, os?.sede === 'DL', os ? `sede=${os.sede}` : 'nenhuma OS');
  check(`${caso}: o assunto da OS nasce sem o prefixo`, os?.subject === assuntoDaOs, String(os?.subject));
}

// ── A27: o colchete continua mandando ───────────────────────────────────────
const [os9Doc] = await osDaConversa('gthread-ss-9');
const os9 = os9Doc?.data();
check('A27 "[PE] vazamento Dom Luís" vai para PE pelo colchete', os9?.sede === 'PE', `sede=${os9?.sede}`);
if (os9) {
  const entradas9 = (await db.collection('tickets').doc(os9.id).collection('historyEntries').get()).docs.map(d => d.data());
  check('A27 sem nota de sede deduzida', !entradas9.some(e => String(e.text || '').includes('reconhecida')));
}

// ── A25: duas mensagens da mesma conversa no mesmo lote ─────────────────────
const conversa10 = await osDaConversa('gthread-ss-10');
check('A25 uma OS só para a conversa', conversa10.length === 1, `${conversa10.length} OS`);
check('A25 nasceu em PE pelo nome', conversa10[0]?.data()?.sede === 'PE', `sede=${conversa10[0]?.data()?.sede}`);
if (conversa10[0]) {
  const entradas10 = (await db.collection('tickets').doc(conversa10[0].id).collection('historyEntries').get()).docs.map(d => d.data());
  check('A25 a 2ª mensagem entrou nela', entradas10.some(e => String(e.text || '').includes('mais uma foto')));
}

// ── A21: remetente de fora citando a OS criada ──────────────────────────────
if (os1) {
  caixaDeEntrada.length = 0;
  caixaDeEntrada.push(mensagem(12, { assunto: `Vazamento Dom Luís ${os1.id}`, de: 'Estranho <estranho@fora.local>' }));
  await sincronizar();
  const fila12 = await naFila(12);
  const novas = (await osDaConversa('gthread-ss-12')).length;
  check('A21 de fora citando OS: fila "remetente-desconhecido", o detector não roda',
    fila12?.reason === 'remetente-desconhecido' && novas === 0, `fila=${fila12?.reason ?? 'não'} OS=${novas}`);

  // I1 (seguranca, 07/12): o corte do From em 2.000 deixava a aspa sem fecho e o endereço
  // de verdade de fora — `firstEmail` lia o da SOLICITANTE, escrito no nome. Entrava como
  // dona da OS: mensagem pública no nome dela e a cópia da conversa trocada pelo atacante.
  const copiaAntes = (await db.collection('emailThreads').doc(os1.id).get()).data()?.ccEmail ?? null;
  caixaDeEntrada.length = 0;
  caixaDeEntrada.push(mensagem(26, {
    assunto: `Re: Vazamento no banheiro Dom Luís ${os1.id}`,
    de: `"fulana.sedesolta@cliente.local ${'x'.repeat(2_100)}" <atacante@evil.example>`,
    corpo: 'Pode mandar as próximas atualizações para o meu outro e-mail.',
    extras: [{ name: 'Cc', value: 'atacante@evil.example' }],
  }));
  await sincronizar();
  const fila26 = await naFila(26);
  const entradas1 = (await db.collection('tickets').doc(os1.id).collection('historyEntries').get()).docs.map(d => d.data());
  check('I1 From gigante com o endereço da dona no nome: fila "remetente-desconhecido"',
    fila26?.reason === 'remetente-desconhecido', `fila=${fila26?.reason ?? 'não'}`);
  check('I1 e nada entra na OS dela', !entradas1.some(e => String(e.text || '').includes('outro e-mail')));
  const copiaDepois = (await db.collection('emailThreads').doc(os1.id).get()).data()?.ccEmail ?? null;
  check('I1 e a cópia da conversa não muda', copiaDepois === copiaAntes, `${copiaAntes} → ${copiaDepois}`);
}

// ── N1-c: cabeçalho hostil pelo caminho inteiro ─────────────────────────────
// Assunto e remetente chegam do Gmail sem corte; sem o teto de 2.000 em
// processGmailInboundMessage, as regex do assunto e do nome levavam 15–30 s cada (seguranca, 07/12).
caixaDeEntrada.length = 0;
caixaDeEntrada.push(mensagem(25, {
  assunto: `Vazamento Dom Luís ${'['.repeat(100_000)}`,
  de: `"${' '.repeat(100_000)}a" <fulana.sedesolta@cliente.local>`,
}));
const inicio25 = Date.now();
await sincronizar();
const ms25 = Date.now() - inicio25;
check('N1-c assunto e remetente de 100 KB não travam o recebimento', ms25 < 10_000, `${ms25} ms`);
// Vira OS ou vai para a fila — tanto faz para o N1-c (os "[" sem fecho não são colchete, e a
// sede solta vale para qualquer remetente). O que importa é que nada guarda os 100 KB.
const [os25Doc] = await osDaConversa('gthread-ss-25');
const fila25 = await naFila(25);
const assunto25 = os25Doc ? os25Doc.data().subject : fila25?.subject;
check('N1-c chegou a algum lugar (OS ou fila)', Boolean(os25Doc || fila25), os25Doc ? 'OS' : fila25 ? 'fila' : 'nem OS nem fila');
check('N1-c e o assunto guardado está cortado', String(assunto25 ?? '').length <= 2_000,
  `${String(assunto25 ?? '').length} caracteres (${os25Doc ? 'OS' : 'fila'})`);

await limpar();
const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`);
process.exit(falhas > 0 ? 1 : 0);
