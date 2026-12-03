/**
 * CADASTRO DE TERCEIROS (12/2026) — PATCH /api/directory.
 *
 * O defeito: o id saía de `slugify(name)` e a gravação era `set(merge)`. Recadastrar
 * "o mesmo nome" pela triagem (que manda `email: ''`) apagava o e-mail do terceiro.
 * Esse e-mail não é destino de envio: serve para mostrar e para ligar a OS ao
 * terceiro (`assignedEmail`). `createdAt` era regravado a cada salvamento e nada ia
 * para a auditoria.
 *
 * O contrato:
 *   - corpo SEM id = cadastro novo. Slug já existe → 409, nada gravado.
 *   - corpo COM id = edição. Id fora de /^[a-z0-9-]{1,120}$/ → 400; id que não
 *     existe → 404; nome novo cujo slug é OUTRO terceiro → 409. Nada gravado.
 *   - nome sem letra nem número → 400.
 *   - createdAt só no cadastro; updatedAt sempre; auditoria em criar e editar,
 *     inclusive de terceiro antigo sem contact/tags/active.
 *   - tetos (R2): nome ≤ 120, e-mail ≤ 254 válido e sem CR/LF, contato ≤ 200, até 20
 *     tags de até 40, tag nova só da lista compartilhada (sem caixa e sem acento) → 400.
 *   - GET (R1): `vendors` vazio para o Usuario (e para papel desconhecido ou ausente);
 *     completo para Admin, Gestor e Diretor.
 *   - "já era" (o que o doc guarda passa) só para tag IDÊNTICA à gravada: variante com
 *     marcas de acento não herda a exceção e cai no teto de 40. Repetidas (sem acento e
 *     sem caixa) são gravadas uma vez só, antes de contar as 20. E-mail com NEL/U+2028
 *     é recusado como CR/LF. (Bloqueio do `seguranca` em 03/12/2026.)
 *
 * Cada caso confere o DOC e a trilha, não só o status. O handler é chamado direto,
 * no mesmo processo. Pré-requisito: emulador (auth + firestore).
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
for (const v of ['SENDGRID_API_KEY', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'GMAIL_FROM_EMAIL', 'GMAIL_REPLY_TO_EMAIL']) {
  delete process.env[v];
}

const { initializeApp } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');
const { getAuth } = await import('firebase-admin/auth');

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const auth = getAuth();
const { default: users } = await import('../../api/users.js');

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const AUTH_URL = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const RODADA = Date.now().toString(36);

function chamar({ method = 'PATCH', token, body }) {
  const req = {
    method,
    query: { route: 'directory' },
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body,
  };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = null;
        try { json = JSON.parse(payload); } catch { /* fica o texto */ }
        resolve({ status: res.statusCode, raw: String(payload), json });
      },
    };
    users(req, res).catch(reject);
  });
}

async function pessoa(papel, { comPapel = true } = {}) {
  const email = `${papel.toLowerCase()}.${RODADA}@terceiros.teste`;
  const senha = `Caju-${papel}-${RODADA}`;
  const conta = await auth.createUser({ email, password: senha, displayName: `${papel} Terceiros` });
  await db.collection('users').doc(`terceiros-${papel.toLowerCase()}-${RODADA}`).set({
    id: `terceiros-${papel.toLowerCase()}-${RODADA}`, name: `${papel} Terceiros`, email, authUid: conta.uid,
    ...(comPapel ? { role: papel } : {}), status: 'Ativo', active: true, regionIds: [], siteIds: [],
  });
  const r = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: senha, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken para ${papel}: ${JSON.stringify(j)}`);
  return j.idToken;
}

const salvar = (token, vendor) => chamar({ token, body: { vendor } });
const lerVendor = async id => {
  const s = await db.collection('vendors').doc(id).get();
  return s.exists ? s.data() : null;
};
const ms = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);
const auditoriasDe = async id =>
  (await db.collection('auditLogs').where('entity', '==', 'vendor').where('entityId', '==', id).get()).docs
    .map(d => d.data())
    .sort((a, b) => ms(a.createdAt) - ms(b.createdAt));

// O teste usa o nome do briefing ("Gesso Silva"): o doc é do emulador, limpa antes.
const ID = 'gesso-silva';
const INVENTADO = 'inventado-no-cliente';
for (const id of [ID, INVENTADO]) {
  await db.collection('vendors').doc(id).delete();
  for (const d of (await db.collection('auditLogs').where('entityId', '==', id).get()).docs) await d.ref.delete();
}

const gestor = await pessoa('Gestor');
const usuario = await pessoa('Usuario');
const diretor = await pessoa('Diretor');
const fantasma = await pessoa('Fantasma');
const semPapel = await pessoa('SemPapel', { comPapel: false });

const EMAIL_A = 'contato@gessosilva.teste';

// A lista compartilhada de especialidades (api/catalog.js grava em
// settings/thirdPartyTags/items/default). Desde o R2 o servidor confere as tags contra
// ela; em outra caixa e com acento, para os casos abaixo exercitarem a comparação.
const TAGS_REF = db.collection('settings').doc('thirdPartyTags').collection('items').doc('default');
const tagsAntes = await TAGS_REF.get();
await TAGS_REF.set({ tags: ['Gesso', 'Forro', 'Civil', 'Elétrica', 'Hidráulica'] });

// ── 1. Cadastro novo ─────────────────────────────────────────────────────────────
const r1 = await salvar(gestor, { name: 'Gesso Silva', email: EMAIL_A, contact: '(85) 9999-0000', tags: ['gesso'], active: true });
const doc1 = await lerVendor(ID);
check('1 cadastro novo → 200 {ok, vendor} com o id do slug',
  r1.status === 200 && r1.json?.ok === true && r1.json?.vendor?.id === ID && r1.json?.vendor?.email === EMAIL_A, r1.raw);
check('1 o doc nasce com e-mail, contato, tags, active, createdAt e updatedAt',
  doc1?.email === EMAIL_A && doc1?.contact === '(85) 9999-0000' && doc1?.tags?.[0] === 'gesso' && doc1?.active === true &&
    ms(doc1?.createdAt) !== null && ms(doc1?.updatedAt) !== null,
  JSON.stringify(doc1));
const aud1 = await auditoriasDe(ID);
check('1 uma entrada vendors.create, before null, after com os campos, ator do token',
  aud1.length === 1 && aud1[0].action === 'vendors.create' && aud1[0].before === null &&
    aud1[0].after?.email === EMAIL_A && aud1[0].after?.name === 'Gesso Silva' && aud1[0].actor === 'Gestor Terceiros',
  JSON.stringify(aud1.map(a => ({ action: a.action, actor: a.actor }))));
const createdAt1 = ms(doc1?.createdAt);

// ── 2. Recadastro do mesmo nome, como a triagem manda (sem id, e-mail vazio) ─────
const r2 = await salvar(gestor, { name: 'Gesso Silva', email: '', contact: '', tags: [], active: true });
const doc2 = await lerVendor(ID);
check('2 recadastro sem id → 409 com o nome existente',
  r2.status === 409 && r2.json?.ok === false && r2.json?.error === 'Já existe um terceiro com esse nome: Gesso Silva.', r2.raw);
check('2 o e-mail A, o contato e as tags continuam intactos',
  doc2?.email === EMAIL_A && doc2?.contact === '(85) 9999-0000' && doc2?.tags?.length === 1, JSON.stringify(doc2));

// Variação de grafia que cai no mesmo slug também é recusada.
const r2b = await salvar(gestor, { name: '  gesso  SÍLVA ', email: 'outro@x.teste' });
check('2b outra grafia com o mesmo slug → 409, e-mail intacto',
  r2b.status === 409 && (await lerVendor(ID))?.email === EMAIL_A, r2b.raw);
check('2 o 409 não grava auditoria', (await auditoriasDe(ID)).length === 1);

// ── 3. Edição com id ─────────────────────────────────────────────────────────────
await new Promise(r => setTimeout(r, 20));
const EMAIL_B = 'novo@gessosilva.teste';
const r3 = await salvar(gestor, { id: ID, name: 'Gesso Silva Ltda', email: EMAIL_B, contact: 'Seu Zé', tags: ['gesso', 'forro'], active: true });
const doc3 = await lerVendor(ID);
check('3 edição com id → 200 {ok, vendor} com os valores novos',
  r3.status === 200 && r3.json?.ok === true && r3.json?.vendor?.id === ID && r3.json?.vendor?.email === EMAIL_B &&
    r3.json?.vendor?.name === 'Gesso Silva Ltda', r3.raw);
check('3 o doc tem os valores novos', doc3?.email === EMAIL_B && doc3?.name === 'Gesso Silva Ltda' && doc3?.tags?.length === 2,
  JSON.stringify(doc3));
check('3 createdAt não muda na edição', ms(doc3?.createdAt) === createdAt1, `${createdAt1} → ${ms(doc3?.createdAt)}`);
check('3 updatedAt avança na edição', ms(doc3?.updatedAt) > createdAt1, `${createdAt1} → ${ms(doc3?.updatedAt)}`);
const aud3 = await auditoriasDe(ID);
const upd = aud3.find(a => a.action === 'vendors.update');
check('3 uma entrada vendors.update com before/after',
  aud3.length === 2 && upd?.before?.email === EMAIL_A && upd?.after?.email === EMAIL_B &&
    upd?.before?.name === 'Gesso Silva' && upd?.after?.name === 'Gesso Silva Ltda' &&
    upd?.before?.contact === '(85) 9999-0000' && upd?.after?.contact === 'Seu Zé' &&
    upd?.after?.tags?.length === 2 && upd?.before?.active === true && upd?.after?.active === true &&
    upd?.actor === 'Gestor Terceiros' && upd?.entity === 'vendor',
  JSON.stringify(upd));

// ── 4. Remover tag que propaga (SettingsView: upsertVendor com id existente) ─────
const r4 = await salvar(gestor, { id: ID, name: 'Gesso Silva Ltda', email: EMAIL_B, contact: 'Seu Zé', tags: ['gesso'], active: true });
const doc4 = await lerVendor(ID);
check('4 remoção de tag com id existente → 200, só a tag sai',
  r4.status === 200 && doc4?.tags?.length === 1 && doc4?.tags?.[0] === 'gesso' && doc4?.email === EMAIL_B &&
    ms(doc4?.createdAt) === createdAt1, JSON.stringify(doc4));

// ── 5. Id que não existe ─────────────────────────────────────────────────────────
const r5 = await salvar(gestor, { id: INVENTADO, name: 'Gesso Silva', email: '' });
check('5 id inexistente → 404', r5.status === 404 && r5.json?.ok === false && r5.json?.error === 'Terceiro não encontrado.', r5.raw);
check('5 nada é criado no id inventado', (await lerVendor(INVENTADO)) === null);
check('5 nem gravado por cima do slug', (await lerVendor(ID))?.email === EMAIL_B);

// ── 6. Quem não pode ─────────────────────────────────────────────────────────────
for (const [papel, token] of [['Usuario', usuario], ['Diretor', diretor]]) {
  const rc = await salvar(token, { name: `Novo ${papel} ${RODADA}`, email: 'x@x.teste' });
  const re = await salvar(token, { id: ID, name: 'Hackeado', email: 'atacante@x.teste' });
  const docN = await lerVendor(`novo-${papel.toLowerCase()}-${RODADA}`);
  const docE = await lerVendor(ID);
  check(`6 ${papel} → 403 no cadastro e na edição, nada gravado`,
    rc.status === 403 && re.status === 403 && docN === null && docE?.email === EMAIL_B && docE?.name === 'Gesso Silva Ltda',
    `${rc.status}/${re.status}`);
}
check('6 sem token → 401', (await salvar(null, { name: 'Sem Token' })).status === 401);

// ── 7. Cadastro concorrente do mesmo nome: um vence, o outro 409 ─────────────────
const NOME_C = `Elétrica Concorrente ${RODADA}`;
const [ca, cb] = await Promise.all([
  salvar(gestor, { name: NOME_C, email: 'a@c.teste' }),
  salvar(gestor, { name: NOME_C, email: 'b@c.teste' }),
]);
const statuses = [ca.status, cb.status].sort();
const docC = await lerVendor(`eletrica-concorrente-${RODADA}`);
const audC = await auditoriasDe(`eletrica-concorrente-${RODADA}`);
check('7 dois cadastros simultâneos do mesmo nome → um 200 e um 409, uma auditoria',
  statuses[0] === 200 && statuses[1] === 409 && audC.length === 1 &&
    docC?.email === (ca.status === 200 ? 'a@c.teste' : 'b@c.teste'),
  `${statuses.join('/')} audit=${audC.length}`);

const contarVendors = async () => (await db.collection('vendors').count().get()).data().count;
const contarAuditoriasDeVendor = async () =>
  (await db.collection('auditLogs').where('entity', '==', 'vendor').count().get()).data().count;

// ── 8. Terceiro antigo (seed sem contact/tags/active) editado gera auditoria ─────
// O seed (bootstrap-firestore.mjs / directoryDefaults.js) grava sem `contact` e sem
// `tags`: o `before` levava `undefined`, o Firestore recusava e o writeAuditLog
// engolia o erro — a edição saía sem trilha.
const LEGADO = `legado-${RODADA}`;
await db.collection('vendors').doc(LEGADO).set({ id: LEGADO, name: `Legado ${RODADA}`, email: '' });
const r8 = await salvar(gestor, { id: LEGADO, name: `Legado ${RODADA}`, email: 'legado@x.teste', contact: 'Dona Maria', tags: ['civil'], active: true });
const doc8 = await lerVendor(LEGADO);
check('8 edição de terceiro antigo → 200 e o doc atualizado',
  r8.status === 200 && doc8?.email === 'legado@x.teste' && doc8?.contact === 'Dona Maria', r8.raw);
const aud8 = (await auditoriasDe(LEGADO)).filter(a => a.action === 'vendors.update');
check('8 exatamente 1 vendors.update, com o before normalizado',
  aud8.length === 1 && aud8[0].before?.contact === '' && Array.isArray(aud8[0].before?.tags) && aud8[0].before.tags.length === 0 &&
    aud8[0].before?.active === true && aud8[0].before?.email === '' && aud8[0].after?.contact === 'Dona Maria',
  JSON.stringify(aud8.map(a => a.before)));

// ── 9. Renomear para o nome de OUTRO terceiro ────────────────────────────────────
const ALFA = `alfa-${RODADA}`;
const BETA = `beta-${RODADA}`;
await salvar(gestor, { name: `Alfa ${RODADA}`, email: 'alfa@x.teste' });
await salvar(gestor, { name: `Beta ${RODADA}`, email: 'beta@x.teste' });
const r9 = await salvar(gestor, { id: ALFA, name: `beta ${RODADA}`, email: 'alfa@x.teste' });
const [alfa9, beta9] = [await lerVendor(ALFA), await lerVendor(BETA)];
check('9 renomear Alfa para o nome de Beta → 409 com o nome de Beta, nada muda',
  r9.status === 409 && r9.json?.error === `Já existe um terceiro com esse nome: Beta ${RODADA}.` &&
    alfa9?.name === `Alfa ${RODADA}` && beta9?.name === `Beta ${RODADA}` && beta9?.email === 'beta@x.teste',
  r9.raw);
const r9b = await salvar(gestor, { id: ALFA, name: `Alfa Renomeada ${RODADA}`, email: 'alfa@x.teste' });
check('9 renomear para um nome livre (slug ≠ id, sem doc) → 200, o id continua',
  r9b.status === 200 && r9b.json?.vendor?.id === ALFA && (await lerVendor(ALFA))?.name === `Alfa Renomeada ${RODADA}` &&
    (await lerVendor(`alfa-renomeada-${RODADA}`)) === null, r9b.raw);

// O seed tem `reforma-facil` chamado "Reforma Fácil LTDA" (slug reforma-facil-ltda).
// Se esse slug também existir, editar o seed SEM renomear (remover tag) segue 200.
const SEED = `reforma-${RODADA}`;
const SEED_NOME = `Reforma Fácil ${RODADA} LTDA`;
await db.collection('vendors').doc(SEED).set({ id: SEED, name: SEED_NOME, email: '', tags: ['civil', 'hidraulica'], active: true });
await salvar(gestor, { name: SEED_NOME, email: 'outra@x.teste' });
const r9c = await salvar(gestor, { id: SEED, name: SEED_NOME, email: '', tags: ['civil'], active: true });
check('9 editar o seed sem renomear, com o slug do nome ocupado por outro doc → 200 (remoção de tag)',
  r9c.status === 200 && (await lerVendor(SEED))?.tags?.length === 1 &&
    (await lerVendor(`reforma-facil-${RODADA}-ltda`))?.email === 'outra@x.teste', r9c.raw);

// ── 10. Id malformado na edição ──────────────────────────────────────────────────
const vendorsAntes10 = await contarVendors();
const auditAntes10 = await contarAuditoriasDeVendor();
for (const ruim of ['a/sub', '..', '__x__', '/']) {
  const r = await salvar(gestor, { id: ruim, name: 'Qualquer', email: 'x@x.teste' });
  check(`10 id ${JSON.stringify(ruim)} → 400 "Terceiro inválido."`,
    r.status === 400 && r.json?.error === 'Terceiro inválido.', r.raw);
}
check('10 nada gravado com id malformado (vendors e auditoria)',
  (await contarVendors()) === vendorsAntes10 && (await contarAuditoriasDeVendor()) === auditAntes10);

// ── 11. Nome só com símbolos ─────────────────────────────────────────────────────
const vendorsAntes11 = await contarVendors();
const r11a = await salvar(gestor, { name: '***', email: '' });
const r11b = await salvar(gestor, { name: '***', email: '' });
check('11 nome "***" → 400 duas vezes',
  [r11a, r11b].every(r => r.status === 400 && r.json?.error === 'Informe um nome com letras ou números.'), `${r11a.raw} ${r11b.raw}`);
check('11 nenhum terceiro-<ms> criado', (await contarVendors()) === vendorsAntes11);

// ── 12. Nome longo: o id gerado cabe no padrão da edição ─────────────────────────
// A rodada vai NA FRENTE para o slug não se repetir entre rodadas. Com o teto de 120
// no nome (R2), o nome de 120 exatos é o maior possível: o id cabe e é editável.
const NOME_LONGO = `Construtora ${RODADA} ${'Muito '.repeat(25)}Longa`.slice(0, 120);
const r12 = await salvar(gestor, { name: NOME_LONGO, email: 'longo@x.teste' });
const r12b = r12.json?.vendor?.id ? await salvar(gestor, { id: r12.json.vendor.id, name: NOME_LONGO, email: 'longo2@x.teste' }) : null;
check('12 cadastro de nome com 120 caracteres → id de até 120, e a edição por esse id → 200',
  NOME_LONGO.length === 120 && r12.status === 200 && /^[a-z0-9-]{1,120}$/.test(r12.json?.vendor?.id || '') && r12b?.status === 200,
  `${r12.json?.vendor?.id?.length} ${r12b?.raw}`);

// ── 13. GET do diretório: `vendors` projetado por papel (R1, LGPD) ───────────────
// O Usuario não tem tela que use terceiros (App.tsx: Hoje, Caixa e Terceiros fechadas a
// ele): recebe `[]`. O Diretor abre Hoje (botão Cobrar usa `contact`) e a Caixa (chips
// com `contact`, vínculo da OS antiga pelo `email`): recebe tudo, como o Gestor.
const ler = token => chamar({ method: 'GET', token });
const [gUsuario, gGestor, gDiretor] = [await ler(usuario), await ler(gestor), await ler(diretor)];
const gessoNo = r => (r.json?.vendors || []).find(v => v.id === ID);
check('13 Usuario no GET → 200 e vendors vazio (sem email, contact nem tags de ninguém)',
  gUsuario.status === 200 && Array.isArray(gUsuario.json?.vendors) && gUsuario.json.vendors.length === 0 &&
    !/gessosilva|Seu Zé/.test(gUsuario.raw),
  `${gUsuario.status} vendors=${JSON.stringify(gUsuario.json?.vendors)?.slice(0, 200)}`);
check('13 Gestor no GET → o terceiro com email, contact e tags',
  gGestor.status === 200 && gessoNo(gGestor)?.email === EMAIL_B && gessoNo(gGestor)?.contact === 'Seu Zé' &&
    gessoNo(gGestor)?.tags?.[0] === 'gesso',
  JSON.stringify(gessoNo(gGestor)));
check('13 Diretor no GET → o terceiro com email, contact e tags (Cobrar e Caixa usam)',
  gDiretor.status === 200 && gessoNo(gDiretor)?.email === EMAIL_B && gessoNo(gDiretor)?.contact === 'Seu Zé' &&
    gessoNo(gDiretor)?.tags?.[0] === 'gesso',
  JSON.stringify(gessoNo(gDiretor)));
// Papel fora da lista ou sem papel: a regra é "só quem usa", então o padrão é vazio.
for (const [rotulo, token] of [['papel desconhecido ("Fantasma")', fantasma], ['sem papel no cadastro', semPapel]]) {
  const g = await ler(token);
  check(`13 ${rotulo} no GET → 200 e vendors vazio`,
    g.status === 200 && Array.isArray(g.json?.vendors) && g.json.vendors.length === 0 && !/gessosilva|Seu Zé/.test(g.raw),
    `${g.status} vendors=${JSON.stringify(g.json?.vendors)?.slice(0, 120)}`);
}

// ── 14. Tetos no servidor (R2): 400 com mensagem e NADA gravado ───────────────────
await TAGS_REF.set({ tags: ['Elétrica', 'Gesso', 'Forro', 'Hidráulica'] });

const TETO = `teto-${RODADA}`;
await salvar(gestor, { name: `Teto ${RODADA}`, email: 'teto@x.teste', contact: 'Seu Teto', tags: ['gesso'], active: true });
const docTeto = await lerVendor(TETO);
const casos = [
  ['nome com 121 caracteres', { name: `N${RODADA}`.padEnd(121, 'x') }, /nome/i],
  ['e-mail com 255 caracteres', { email: `${'a'.repeat(243)}@empresa.com` }, /e-mail/i],
  ['e-mail sem domínio', { email: 'fulano@empresa' }, /e-mail/i],
  ['e-mail com CR/LF', { email: 'a@b.com\r\nBcc: c@d.com' }, /e-mail/i],
  ['e-mail com LF no fim', { email: 'a@b.com\n' }, /e-mail/i],
  ['contato com 201 caracteres', { contact: '9'.repeat(201) }, /contato/i],
  // 21 DIFERENTES: repetidas viram uma só (caso 16), então 21 iguais não testariam o teto.
  ['21 especialidades', { tags: Array.from({ length: 21 }, (_, i) => `Especialidade ${i}`) }, /especialidade/i],
  ['especialidade com 41 caracteres', { tags: ['g'.repeat(41)] }, /especialidade/i],
  ['especialidade fora da lista', { tags: ['gesso', 'Marcenaria'] }, /especialidade/i],
];
for (const [rotulo, troca, msg] of casos) {
  const vendorsAntes = await contarVendors();
  const auditAntes = await contarAuditoriasDeVendor();
  // Na edição (id existente) e no cadastro (sem id, nome novo): os dois caminhos.
  const base = { name: `Teto ${RODADA}`, email: 'teto@x.teste', contact: 'Seu Teto', tags: ['gesso'], active: true };
  const re = await salvar(gestor, { id: TETO, ...base, ...troca });
  const rc = await salvar(gestor, { ...base, name: `Teto Novo ${RODADA}`, ...troca });
  const depois = await lerVendor(TETO);
  check(`14 ${rotulo} → 400 com mensagem, na edição e no cadastro, nada gravado`,
    re.status === 400 && rc.status === 400 && msg.test(re.json?.error || '') && msg.test(rc.json?.error || '') &&
      ms(depois?.updatedAt) === ms(docTeto?.updatedAt) && depois?.email === 'teto@x.teste' &&
      (await contarVendors()) === vendorsAntes && (await contarAuditoriasDeVendor()) === auditAntes,
    `${re.status}/${rc.status} ${re.json?.error} | ${rc.json?.error}`);
}

// No limite exato passa.
const r14ok = await salvar(gestor, {
  id: TETO, name: `T${RODADA}`.padEnd(120, 'x'), email: `${'a'.repeat(242)}@empresa.com`, contact: '9'.repeat(200),
  tags: ['gesso'], active: true,
});
check('14 nos limites exatos (120/254/200) → 200', r14ok.status === 200 && (await lerVendor(TETO))?.email?.length === 254, r14ok.raw);

// A triagem grava a tag normalizada ("Elétrica" → "eletrica", normalizeForMatching).
const r14t = await salvar(gestor, { id: TETO, name: `Teto ${RODADA}`, email: '', tags: ['eletrica', 'HIDRAULICA', 'Forro'], active: true });
check('14 tag sem acento e com outra caixa que a da lista → 200, gravada como veio',
  r14t.status === 200 && JSON.stringify((await lerVendor(TETO))?.tags) === JSON.stringify(['eletrica', 'HIDRAULICA', 'Forro']),
  r14t.raw);

// ── 15. Remoção de tag propagada continua funcionando ────────────────────────────
// TerceirosView.handleRemoveSharedTag: grava a lista sem a tag e depois manda cada
// terceiro com as tags restantes — inclusive tag que já estava no doc e não está na
// lista (o seed grava 'civil', 'hidraulica'… com a lista nascendo vazia).
const LEGADO_TAG = `legado-tag-${RODADA}`;
await db.collection('vendors').doc(LEGADO_TAG).set({
  id: LEGADO_TAG, name: `Legado Tag ${RODADA}`, email: 'sem-dominio@legado', tags: ['gesso', 'civil', 'forro'], active: true,
});
await TAGS_REF.set({ tags: ['Elétrica', 'Forro', 'Hidráulica'] }); // "Gesso" saiu da lista
const r15 = await salvar(gestor, {
  id: LEGADO_TAG, name: `Legado Tag ${RODADA}`, email: 'sem-dominio@legado', tags: ['civil', 'forro'], active: true,
});
check('15 propagação: terceiro antigo perde a tag removida e mantém a que já tinha fora da lista → 200',
  r15.status === 200 && JSON.stringify((await lerVendor(LEGADO_TAG))?.tags) === JSON.stringify(['civil', 'forro']), r15.raw);
const r15b = await salvar(gestor, {
  id: LEGADO_TAG, name: `Legado Tag ${RODADA}`, email: 'sem-dominio@legado', tags: ['civil', 'forro', 'gesso'], active: false,
});
check('15 mas a tag que saiu da lista não volta: 400, nada gravado',
  r15b.status === 400 && /especialidade/i.test(r15b.json?.error || '') && (await lerVendor(LEGADO_TAG))?.active === true, r15b.raw);

// ── 16. O "já era" não abre os tetos (bloqueio do `seguranca`, 03/12/2026) ────────
// A exceção casava pela chave normalizada, que tira as marcas de acento (U+0300–U+036F):
// "forro" + 110 mil U+0301 virava "forro", passava como tag do doc e gravava ~220 KB.
// Com o doc gordo, a troca de e-mail seguinte saía na auditoria como "omitido/oversize".
const GORDO = `gordo-${RODADA}`;
await salvar(gestor, { name: `Gordo ${RODADA}`, email: '', contact: '', tags: ['forro'], active: true });
const docGordo = await lerVendor(GORDO);
const auditGordo = (await auditoriasDe(GORDO)).length;
const r16a = await salvar(gestor, { id: GORDO, name: `Gordo ${RODADA}`, email: '', tags: ['forro' + '́'.repeat(110000)], active: true });
const depois16a = await lerVendor(GORDO);
check('16 tag do doc + marcas de acento passando de 40 → 400, nada gravado, sem auditoria',
  r16a.status === 400 && /especialidade/i.test(r16a.json?.error || '') && ms(depois16a?.updatedAt) === ms(docGordo?.updatedAt) &&
    JSON.stringify(depois16a?.tags) === JSON.stringify(['forro']) && (await auditoriasDe(GORDO)).length === auditGordo,
  `${r16a.status} ${r16a.json?.error} tamanho=${depois16a?.tags?.[0]?.length}`);

// A troca de e-mail manda as tags como estão no doc (como a tela faz): a trilha tem que
// trazer o before/after de verdade, não o marcador de tamanho.
const r16e = await salvar(gestor, { id: GORDO, name: `Gordo ${RODADA}`, email: 'novo@gordo.teste', tags: (await lerVendor(GORDO))?.tags || [], active: true });
const aud16 = (await auditoriasDe(GORDO)).filter(a => a.action === 'vendors.update').at(-1);
check('16 troca de e-mail num terceiro normal → auditoria com before/after reais',
  r16e.status === 200 && aud16?.before?.email === '' && aud16?.after?.email === 'novo@gordo.teste' &&
    aud16?.before?.__audit === undefined && aud16?.after?.__audit === undefined,
  `${r16e.status} ${JSON.stringify(aud16?.before)?.slice(0, 100)} | ${JSON.stringify(aud16?.after)?.slice(0, 100)}`);

// Repetidas (sem acento e sem caixa) são gravadas uma vez, a primeira: a tela já tira
// repetidas, e 400 aqui travaria um salvamento inofensivo.
const r16b = await salvar(gestor, { id: GORDO, name: `Gordo ${RODADA}`, email: 'novo@gordo.teste', tags: Array.from({ length: 20 }, () => 'Forro'), active: true });
check('16 20 repetições da mesma tag → 200, gravada uma vez só',
  r16b.status === 200 && JSON.stringify((await lerVendor(GORDO))?.tags) === JSON.stringify(['Forro']) &&
    JSON.stringify(r16b.json?.vendor?.tags) === JSON.stringify(['Forro']),
  `${r16b.status} ${JSON.stringify((await lerVendor(GORDO))?.tags)}`);

const antes16c = await lerVendor(GORDO);
const r16c = await salvar(gestor, { id: GORDO, name: `Gordo ${RODADA}`, email: 'novo@gordo.teste', tags: Array.from({ length: 20 }, () => 'forro' + '̀'.repeat(100)), active: true });
check('16 20 cópias "gordas" da tag do doc → 400, nada gravado',
  r16c.status === 400 && /especialidade/i.test(r16c.json?.error || '') && ms((await lerVendor(GORDO))?.updatedAt) === ms(antes16c?.updatedAt),
  `${r16c.status} ${r16c.json?.error} n=${(await lerVendor(GORDO))?.tags?.length}`);

// Quebra de linha que o /[\r\n]/ não pega: NEL (U+0085) passava no isValidEmail.
for (const [rotulo, email] of [['NEL (U+0085)', 'a@b.com\u0085x'], ['U+2028', 'a@b.com x']]) {
  const antes16d = await lerVendor(GORDO);
  const r = await salvar(gestor, { id: GORDO, name: `Gordo ${RODADA}`, email, tags: ['Forro'], active: true });
  check(`16 e-mail com ${rotulo} → 400, nada gravado`,
    r.status === 400 && /e-mail/i.test(r.json?.error || '') && ms((await lerVendor(GORDO))?.updatedAt) === ms(antes16d?.updatedAt),
    `${r.status} ${r.json?.error} | gravado=${JSON.stringify((await lerVendor(GORDO))?.email)}`);
}

if (tagsAntes.exists) await TAGS_REF.set(tagsAntes.data());
else await TAGS_REF.delete();

// ── Fim ────────────────────────────────────────────────────────────────────────────
const ESPERADOS = 57;
const passaram = results.filter(r => r.pass).length;
console.log(`\n${passaram}/${results.length} verificações passaram (esperadas: ${ESPERADOS})`);
if (passaram !== ESPERADOS || results.length !== ESPERADOS) process.exitCode = 1;
process.exit(process.exitCode || 0);
