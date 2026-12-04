/**
 * GIRAR A CHAVE DAS OS EM VALIDAÇÃO (A5/Q4, decisão do dono, 04/12/2026).
 *
 * `scripts/infra/girar-links-da-validacao.mjs` roda em produção pelo dono. Aqui o miolo
 * (`girarLinksDaValidacao.mjs`) roda contra o emulador:
 *  - a simulação não grava nem enfileira;
 *  - a aplicação troca a chave; a velha dá 404 no `?tracking=`, a nova abre a OS;
 *  - OS fora da validação não é tocada; OS sem e-mail de quem abriu tem a chave trocada,
 *    mas sem nada na fila (decisão do dono: "reenviar pela Caixa");
 *  - a auditoria e o item da outbox não contêm `trk_`;
 *  - o aviso fica ENFILEIRADO (GMAIL vazio: nada sai), só para quem abriu, e o e-mail que
 *    o worker montaria leva o link NOVO e o texto de "o anterior deixou de valer";
 *  - a mesma rodada de novo não gira nem enfileira outra vez.
 *
 * Pré-requisitos: emulador (firestore 8080).
 * ⚠️ Confira a contagem final: a suíte falha se o número de PASS não for o esperado.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
process.env.APP_BASE_URL = 'https://serv3.teste';
for (const nome of ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'SENDGRID_API_KEY']) delete process.env[nome];

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

// Quantas verificações esta suíte faz. Mudou o número de casos? Mude aqui, de propósito.
const ESPERADO = 19;

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');
const { girarLinksDaValidacao, STATUS_DA_VALIDACAO } = await import('../../scripts/infra/girarLinksDaValidacao.mjs');
const { montarAvisoAoSolicitante, avisoAindaVale } = await import('../../api/_lib/avisoDeEtapa.js');
const { serializeTicketForApi } = await import('../../api/_lib/tickets.js');

const rastreio = trk => chamar({ method: 'GET', query: { tracking: trk }, headers: {} });
// IP próprio: o limite por IP do link não pode ser o que responde aqui.
const pelaChave = body => chamar({ method: 'PATCH', query: {}, headers: { 'x-forwarded-for': '10.78.0.1' }, body });
function chamar(req) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = null;
        try { json = JSON.parse(payload); } catch { /* fica null */ }
        resolve({ status: res.statusCode, json });
      },
    };
    tickets(req, res).catch(reject);
  });
}

const RUN = Date.now();
const RODADA = `teste-${RUN}`;
const dias = d => Timestamp.fromDate(new Date(Date.now() + d * 86_400_000));
const G = { G1: 'OS-994601', G2: 'OS-994602', G3: 'OS-994603', G4: 'OS-994604' };
const IDS = Object.values(G);
const email = k => `a5g.${k.toLowerCase()}.${RUN}@christus.teste`;
const velha = k => `trk_a5g_velha_${k.toLowerCase()}`;

async function apagar() {
  for (const id of IDS) {
    await db.collection('tickets').doc(id).delete().catch(() => {});
    for (const [col, campo] of [['emailOutbox', 'ticketId'], ['auditLogs', 'entityId'], ['notifications', 'ticketId']]) {
      for (const d of (await db.collection(col).where(campo, '==', id).get()).docs) await d.ref.delete();
    }
  }
}
const base = (k, extra) => ({
  subject: `Teste A5G ${k}`, status: STATUS_DA_VALIDACAO, priority: 'Alta', type: 'Corretiva', sector: 'Manutenção',
  requester: 'Solicitante A5G', trackingToken: velha(k), time: dias(-20), createdAt: dias(-20), updatedAt: dias(-1),
  stageEnteredAt: dias(-1), sede: 'PQL3', siteId: 'pql3', region: 'Universidade', regionId: 'universidade', ...extra,
});
const lerOs = async id => (await db.collection('tickets').doc(id).get()).data() || {};
const doBanco = async () => {
  const fotos = {};
  for (const id of IDS) {
    const [os, fila, audit] = await Promise.all([
      lerOs(id),
      db.collection('emailOutbox').where('ticketId', '==', id).get(),
      db.collection('auditLogs').where('entityId', '==', id).get(),
    ]);
    fotos[id] = { os, fila: fila.docs.map(d => ({ ...d.data(), docId: d.id })), audit: audit.docs.map(d => d.data()) };
  }
  return fotos;
};

async function main() {
  await apagar();
  // G1: sem `etapaRegistradaEm` (OS antiga) e com gente em cópia. G2: com o campo.
  // G3: fora da validação. G4: em validação, sem e-mail de quem abriu.
  await db.collection('tickets').doc(G.G1).set(base('G1', { requesterEmail: `Fulano <${email('G1').toUpperCase()}>`, requesterCcEmails: [`cc.${RUN}@christus.teste`], ccEmail: `cc2.${RUN}@christus.teste` }));
  await db.collection('tickets').doc(G.G2).set(base('G2', { requesterEmail: email('G2'), etapaRegistradaEm: dias(-1) }));
  await db.collection('tickets').doc(G.G3).set(base('G3', { requesterEmail: email('G3'), status: 'Em andamento' }));
  await db.collection('tickets').doc(G.G4).set(base('G4', { requesterEmail: '' }));

  // ── SIMULAÇÃO ───────────────────────────────────────────────────────────────────
  const antes = await doBanco();
  const sim = await girarLinksDaValidacao(db, { rodada: RODADA });
  const alvos = sim.alvos.map(a => a.id);
  check('simulação: G1 e G2 listadas, G3 (fora da validação) não, G4 só como "sem e-mail"',
    alvos.includes(G.G1) && alvos.includes(G.G2) && !alvos.includes(G.G3) && !alvos.includes(G.G4)
      && sim.semEmail.some(a => a.id === G.G4) && sim.alvos.find(a => a.id === G.G1)?.sede === 'PQL3',
    `alvos da suíte: ${alvos.filter(id => IDS.includes(id)).join(', ')}`);
  check('simulação: nada gravado (OS, fila e auditoria iguais) e nada girado',
    JSON.stringify(await doBanco()) === JSON.stringify(antes) && sim.giradas.length === 0);

  // ── APLICAÇÃO ───────────────────────────────────────────────────────────────────
  const ap = await girarLinksDaValidacao(db, { aplicar: true, rodada: RODADA });
  const [g1, g2, g3, g4] = await Promise.all(IDS.map(lerOs));
  check('aplicação: G1 e G2 giradas, com chave nova no formato do POST e diferente da velha',
    ap.giradas.includes(G.G1) && ap.giradas.includes(G.G2)
      && [[g1, 'G1'], [g2, 'G2']].every(([os, k]) => /^trk_[0-9a-f]{16}$/.test(os.trackingToken) && os.trackingToken !== velha(k)),
    `giradas da suíte: ${ap.giradas.filter(id => IDS.includes(id)).join(', ')}`);
  check('G3 (fora da validação) intacta', JSON.stringify(g3) === JSON.stringify(antes[G.G3].os));
  // Decisão do dono (04/12/2026): sem e-mail de quem abriu, troca MESMO ASSIM, sem aviso.
  const auditG4 = (await db.collection('auditLogs').where('entityId', '==', G.G4).get()).docs.map(d => d.data());
  check('G4 (sem e-mail): chave TROCADA, no bloco "sem aviso" com a sede, NADA na fila, auditoria com `aviso: false`',
    /^trk_[0-9a-f]{16}$/.test(g4.trackingToken) && g4.trackingToken !== velha('G4') && g4.linkGiradoNaRodada === RODADA
      && !ap.giradas.includes(G.G4) && JSON.stringify(ap.giradasSemAviso.filter(a => IDS.includes(a.id))) === JSON.stringify([{ id: G.G4, sede: 'PQL3' }])
      && (await db.collection('emailOutbox').where('ticketId', '==', G.G4).get()).empty
      && auditG4.length === 1 && auditG4[0].action === 'tickets.link.girado' && auditG4[0].metadata?.aviso === false,
    JSON.stringify({ semAviso: ap.giradasSemAviso.filter(a => IDS.includes(a.id)), audit: auditG4.length }));
  const [velhaG4, novaG4] = [await rastreio(velha('G4')), await rastreio(g4.trackingToken)];
  check('G4: `?tracking=` com a chave velha → 404; com a nova → 200', velhaG4.status === 404 && novaG4.status === 200 && novaG4.json?.ticket?.id === G.G4,
    `${velhaG4.status}, ${novaG4.status}`);

  // Depois da rotação, quem guardou a chave velha tenta agir (sem corrida; a corrida é
  // `chave-velha-na-corrida.mjs`).
  const antesDoPatch = JSON.stringify((await doBanco())[G.G2]);
  const validaVelha = await pelaChave({ trackingToken: velha('G2'), updates: { closureChecklist: { requesterApproved: true } } });
  const msgVelha = await pelaChave({ trackingToken: velha('G2'), publicMessage: 'A5G mensagem com a chave velha' });
  const depoisDoPatch = (await doBanco())[G.G2];
  check('a chave velha depois da rotação: validar e mensagem → 404, G2 intacta (OS, fila, auditoria, sino)',
    validaVelha.status === 404 && msgVelha.status === 404 && JSON.stringify(depoisDoPatch) === antesDoPatch
      && depoisDoPatch.os.status === STATUS_DA_VALIDACAO
      && (await db.collection('notifications').where('ticketId', '==', G.G2).get()).empty,
    `${validaVelha.status}, ${msgVelha.status}`);

  const [velhaG1, novaG1] = [await rastreio(velha('G1')), await rastreio(g1.trackingToken)];
  check('`?tracking=` com a chave velha → 404; com a nova → 200 na OS certa',
    velhaG1.status === 404 && novaG1.status === 200 && novaG1.json?.ticket?.id === G.G1, `${velhaG1.status}, ${novaG1.status}`);

  const depois = await doBanco();
  const auditorias = [G.G1, G.G2, G.G4].map(id => depois[id].audit.filter(a => a.action === 'tickets.link.girado'));
  check('auditoria `tickets.link.girado`: uma por OS girada, sem `trk_` (nem a velha, nem a nova)',
    auditorias.every(a => a.length === 1) && !JSON.stringify(IDS.map(id => depois[id].audit)).includes('trk_'),
    auditorias.map(a => a.length).join(','));

  const item = depois[G.G1].fila[0] || {};
  check('o aviso de G1 está ENFILEIRADO (pending, não saiu) no tipo do aviso de etapa, `motivo: link-girado`',
    depois[G.G1].fila.length === 1 && item.docId === `${G.G1}__link-girado-${RODADA}` && item.status === 'pending'
      && item.type === 'ticket.status.requester' && item.motivo === 'link-girado' && Number(item.attempts) === 0,
    JSON.stringify({ status: item.status, type: item.type }));
  check('… só para quem abriu (sem as cópias), e o item não guarda chave',
    JSON.stringify(item.destinatarios) === JSON.stringify([email('G1')]) && !JSON.stringify(depois[G.G1].fila).includes('trk_'),
    JSON.stringify(item.destinatarios));

  // O que o worker faria ao despachar: confere a etapa e monta da OS RELIDA.
  const osG1 = serializeTicketForApi({ id: G.G1, ...g1 });
  const itemG2 = depois[G.G2].fila[0] || {};
  check('o despacho não descarta o aviso como "etapa mudou" (G1 sem `etapaRegistradaEm` e G2 com)',
    avisoAindaVale(g1, item) && avisoAindaVale(g2, itemG2));
  const aviso = montarAvisoAoSolicitante(osG1, item, { baseUrl: 'https://serv3.teste' }) || {};
  const linkNovo = `https://serv3.teste/?tracking=${g1.trackingToken}`;
  check('o e-mail montado leva o link NOVO (botão e corpo), não o velho',
    aviso.templateData?.ctaUrl === linkNovo && aviso.variables?.message?.body.includes(linkNovo) && !JSON.stringify(aviso).includes(velha('G1')));
  check('… diz que o anterior deixou de valer, vai só a quem abriu e sem as cópias da conversa',
    /deixou de valer/.test(aviso.templateData?.intro || '') && /deixou de valer/.test(aviso.variables?.message?.body || '')
      && aviso.toEmail === email('G1') && aviso.ccEmail === '' && aviso.overrideConversationCopies === true
      && aviso.trigger === 'EMAIL-NOVA-MENSAGEM',
    JSON.stringify({ to: aviso.toEmail, cc: aviso.ccEmail, trigger: aviso.trigger }));

  // ── IDEMPOTÊNCIA ────────────────────────────────────────────────────────────────
  const de2 = await girarLinksDaValidacao(db, { aplicar: true, rodada: RODADA });
  const depois2 = await doBanco();
  check('a MESMA rodada de novo: G1 e G2 puladas ("já girada"), chave igual, nenhum item nem auditoria a mais',
    !de2.giradas.includes(G.G1) && !de2.giradas.includes(G.G2)
      && de2.puladas.filter(p => [G.G1, G.G2].includes(p.id)).every(p => p.motivo === 'ja-girada-nesta-rodada')
      && JSON.stringify(depois2) === JSON.stringify(depois),
    JSON.stringify(de2.puladas.filter(p => IDS.includes(p.id))));
  check('… e G4 (sem fila) também é pulada: a marca da OS segura, chave igual, nada novo',
    !de2.giradasSemAviso.some(a => a.id === G.G4) && de2.puladas.some(p => p.id === G.G4 && p.motivo === 'ja-girada-nesta-rodada')
      && JSON.stringify(depois2[G.G4]) === JSON.stringify(depois[G.G4]) && depois2[G.G4].os.trackingToken === g4.trackingToken);

  // A outbox processada (ex.: já enviada) não pode liberar um 2º envio na mesma rodada.
  await db.collection('tickets').doc(G.G2).set({ linkGiradoNaRodada: null }, { merge: true });
  const de3 = await girarLinksDaValidacao(db, { aplicar: true, rodada: RODADA });
  check('… e mesmo sem a marca na OS, o item da outbox da rodada segura (não gira nem enfileira de novo)',
    !de3.giradas.includes(G.G2) && (await lerOs(G.G2)).trackingToken === g2.trackingToken
      && (await db.collection('emailOutbox').where('ticketId', '==', G.G2).get()).size === 1);

  const outra = await girarLinksDaValidacao(db, { aplicar: true, rodada: `${RODADA}-b` });
  const g1b = await lerOs(G.G1);
  check('uma rodada com OUTRO nome gira de novo, de propósito (chave nova, 2º item)',
    outra.giradas.includes(G.G1) && g1b.trackingToken !== g1.trackingToken
      && (await db.collection('emailOutbox').where('ticketId', '==', G.G1).get()).size === 2);

  let recusou = false;
  try { await girarLinksDaValidacao(db, { aplicar: true, rodada: '../x' }); } catch { recusou = true; }
  check('rodada com caractere fora do formato é recusada antes de ler', recusou);

  await apagar();
  const feitas = results.length;
  check(`a suíte fez as ${ESPERADO} verificações esperadas antes desta`, feitas === ESPERADO, `fez ${feitas}`);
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
    await apagar().catch(() => {});
    await db.terminate().catch(() => {});
    process.exitCode = 1;
  });
