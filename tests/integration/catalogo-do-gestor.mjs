/**
 * O QUE O GESTOR MEXE NO CATÁLOGO (decisão do dono, 04/12/2026).
 *
 * Ele CRIA sede e região novas, além do catálogo técnico que já mexia. Editar sede ou
 * região existente — inclusive renomear —, desativar e excluir continuam só do Admin.
 *
 * Por quê: o território de uma OS é calculado na hora, a partir de texto (nome da região
 * e código da sede guardados na OS; `regionIds`/`siteIds` no usuário). O `seguranca`
 * provou duas escaladas: mover/recodificar uma sede, e — em dois passos — renomear a
 * região dos outros para liberar o nome e dá-lo à própria. Por isso o que é novo também
 * não pode bater com texto que OS antigas ou usuários já guardam.
 *
 * Pré-requisitos: emulador (auth + firestore) e `npm run dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';

import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: handler } = await import('../../api/catalog.js');
const { canUserAccessTicket } = await import('../../api/_lib/ticketAccess.js');

function chamar(method, token, body) {
  const req = { method, query: {}, headers: token ? { authorization: `Bearer ${token}` } : {}, body };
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

async function login(email) {
  const r = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }) }
  );
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken: ${JSON.stringify(j)}`);
  return j.idToken;
}

const REGIAO = 'regiao-teste-gestor';
const SEDE = 'sede-teste-gestor';
const MACRO = 'macro-teste-gestor';
const OS_ANTIGA = 'OS-99191';
const USUARIO_ORFAO = 'usuario-teste-gestor';
async function limpar() {
  await db.collection('sites').doc(SEDE).delete().catch(() => {});
  await db.collection('regions').doc(REGIAO).delete().catch(() => {});
  await db.collection('macroServices').doc(MACRO).delete().catch(() => {});
  await db.collection('tickets').doc(OS_ANTIGA).delete().catch(() => {});
  await db.collection('users').doc(USUARIO_ORFAO).delete().catch(() => {});
}
await limpar();
// Texto que já aponta para território sem estar no catálogo: uma OS antiga com o nome
// de uma região que deixou de existir, e um usuário com uma sede órfã no escopo.
await db.collection('tickets').doc(OS_ANTIGA).set({ subject: 'OS antiga', status: 'Encerrada', region: 'Região Antiga', sede: 'ANT1' });
await db.collection('users').doc(USUARIO_ORFAO).set({ email: 'orfao@exemplo.example', role: 'Usuario', regionIds: [], siteIds: ['sede-orfa'] });

const gestor = await login('gestor.e2e@test.local');
const admin = await login('admin@test.local');
const diretor = await login('diretor.e2e@test.local');
const usuario = await login('usuario.pe@test.local');
const ler = async (col, id) => (await db.collection(col).doc(id).get()).data();

// ── o Gestor cria região e sede novas
let r = await chamar('POST', gestor, { entity: 'regions', record: { id: REGIAO, code: 'RTG', name: 'Região de Teste' } });
check('Gestor cria região', r.status === 200 && (await ler('regions', REGIAO))?.name === 'Região de Teste', `HTTP ${r.status} ${r.json?.error || ''}`);

/**
 * F3.8, A10 (decisão do dono): o Gestor só cria sede numa região que ele tem INTEIRA no
 * cadastro. O gestor.e2e tem a universidade só pela PQL3 (parcial) e a região recém-criada
 * nem está no cadastro dele: as duas recusam. Para as checagens de criação abaixo o teste
 * lhe dá a região de teste inteira (o que o Admin faria) e devolve o cadastro no fim.
 */
const refGestor = (await db.collection('users').where('email', '==', 'gestor.e2e@test.local').limit(1).get()).docs[0].ref;
const escopoOriginal = (await refGestor.get()).data();
const comRegiaoInteira = () => refGestor.update({
  regionIds: [...(escopoOriginal.regionIds || []), REGIAO], siteIds: escopoOriginal.siteIds || [], regioesInteiras: [REGIAO],
});
const escopoDeVolta = () => refGestor.update({
  regionIds: escopoOriginal.regionIds || [], siteIds: escopoOriginal.siteIds || [], regioesInteiras: FieldValue.delete(),
});
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'TSTA10A', name: 'Fora do cadastro', regionId: REGIAO } });
check('B16 Gestor NÃO cria sede em região que não está no cadastro dele', r.status === 403 && /inteira/.test(r.json?.error || ''), `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'TSTA10B', name: 'Região parcial', regionId: 'universidade' } });
check('B16 Gestor NÃO cria sede na região que ele tem só por sede marcada', r.status === 403 && /inteira/.test(r.json?.error || ''), `HTTP ${r.status} ${r.json?.error || ''}`);
await comRegiaoInteira();

r = await chamar('POST', gestor, { entity: 'sites', record: { id: SEDE, code: 'TSTG', name: 'Sede de Teste', regionId: REGIAO } });
check('Gestor cria sede (na região que tem inteira)', r.status === 200 && (await ler('sites', SEDE))?.regionId === REGIAO, `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'TSTG2', name: 'Outra Sede de Teste', regionId: REGIAO } });
const geradaId = r.json?.record?.id;
check('Gestor cria sede sem mandar id (o servidor gera)', r.status === 200 && Boolean(geradaId), `HTTP ${r.status} ${r.json?.error || ''}`);
if (geradaId) await db.collection('sites').doc(geradaId).delete();
await escopoDeVolta();

// ── o filtro da Caixa: sedes do território vêm do servidor (04/12/2026)
r = await chamar('GET', admin);
check('Admin não recebe sedesDoEscopo (vê todas)', r.status === 200 && r.json?.sedesDoEscopo === undefined, JSON.stringify(r.json?.sedesDoEscopo));
r = await chamar('GET', gestor);
check('Gestor recebe só as sedes do território dele', r.status === 200 && JSON.stringify(r.json?.sedesDoEscopo) === '["pql3"]', JSON.stringify(r.json?.sedesDoEscopo));
r = await chamar('GET', usuario);
check('Usuario recebe só a sede dele', r.status === 200 && JSON.stringify(r.json?.sedesDoEscopo) === '["pe"]', JSON.stringify(r.json?.sedesDoEscopo));
r = await chamar('GET', null);
check('sem login não recebe sedesDoEscopo', r.status === 200 && r.json?.sedesDoEscopo === undefined);
// Gestor escopado por REGIÃO (sem sede fixa): a sede nova da região dele entra na lista
// mesmo sem nenhuma OS — o caso "criei a sede e ela não aparece".
await refGestor.update({ regionIds: [REGIAO], siteIds: [] });
r = await chamar('GET', gestor);
check('Gestor por região: a sede recém-criada (sem OS) aparece na lista', r.status === 200 && (r.json?.sedesDoEscopo || []).includes(SEDE) && !(r.json?.sedesDoEscopo || []).includes('pql3'), JSON.stringify(r.json?.sedesDoEscopo));
await refGestor.update({ regionIds: escopoOriginal.regionIds || [], siteIds: escopoOriginal.siteIds || [] });

// ── existente: nada, nem o nome — fecha a escalada em dois passos
const sul = await ler('regions', 'regiao-sul');
r = await chamar('POST', gestor, { entity: 'regions', record: { id: 'regiao-sul', code: sul?.code || '', name: 'Sul (antiga)' } });
check('Gestor NÃO renomeia região de outro território (1º passo da escalada)', r.status === 403 && (await ler('regions', 'regiao-sul'))?.name === sul?.name, `HTTP ${r.status}`);
const uni = await ler('regions', 'universidade');
r = await chamar('POST', gestor, { entity: 'regions', record: { id: 'universidade', code: uni?.code || '', name: sul?.name } });
check('Gestor NÃO renomeia a própria região para o nome da outra (2º passo)', r.status === 403 && (await ler('regions', 'universidade'))?.name === uni?.name, `HTTP ${r.status}`);
const os3 = await ler('tickets', 'OS-0003');
const gestorDoc = (await db.collection('users').where('email', '==', 'gestor.e2e@test.local').limit(1).get()).docs[0]?.data();
const regioes = (await db.collection('regions').get()).docs.map(d => ({ id: d.id, ...d.data() }));
const sedes = (await db.collection('sites').get()).docs.map(d => ({ id: d.id, ...d.data() }));
check('e a OS da outra região continua fora do alcance do Gestor', canUserAccessTicket({ ...gestorDoc, role: 'Gestor' }, { id: 'OS-0003', ...os3 }, regioes, sedes) === false);
const sedeDeFora = (await db.collection('sites').where('regionId', '!=', 'universidade').limit(1).get()).docs[0];
const antes = sedeDeFora.data();
r = await chamar('POST', gestor, { entity: 'sites', record: { ...antes, id: sedeDeFora.id, regionId: 'universidade' } });
check('Gestor NÃO move sede de outra região para a dele', r.status === 403 && (await ler('sites', sedeDeFora.id))?.regionId === antes.regionId, `HTTP ${r.status}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { ...antes, id: sedeDeFora.id, name: 'Nome Novo' } });
check('Gestor NÃO renomeia sede existente', r.status === 403 && (await ler('sites', sedeDeFora.id))?.name === antes.name, `HTTP ${r.status}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { id: SEDE, code: 'TSTG', name: 'Sede de Teste', regionId: REGIAO, active: false } });
check('Gestor NÃO desativa nem a sede que ele criou', r.status === 403 && (await ler('sites', SEDE))?.active !== false, `HTTP ${r.status}`);

// ── nova: nada que já aponte para território (com a região de teste inteira, para a
// recusa ser a da colisão e não a do A10)
await comRegiaoInteira();
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'P.Q.L 03', name: 'Clone', regionId: REGIAO } });
check('NÃO cria sede com código que já existe (mesmo escrito diferente)', r.status === 403, `HTTP ${r.status}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'NOVA1', name: 'Sede Nova', regionId: REGIAO, aliases: ['D.L'] } });
check('NÃO cria sede com apelido que leva e-mail de outra sede', r.status === 403, `HTTP ${r.status}`);
r = await chamar('POST', gestor, { entity: 'regions', record: { code: 'RANT', name: 'Região Antiga' } });
check('NÃO cria região com nome que OS antigas ainda guardam', r.status === 403 && /OS antigas/.test(r.json?.error || ''), `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'ANT1', name: 'Sede Antiga', regionId: REGIAO } });
check('NÃO cria sede com código que OS antigas ainda guardam', r.status === 403, `HTTP ${r.status}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'SEDE-ORFA', name: 'Órfã', regionId: REGIAO } });
check('NÃO cria sede com código que está no escopo de algum usuário', r.status === 403 && /escopo/.test(r.json?.error || ''), `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar('POST', gestor, { entity: 'sites', record: { code: 'NOVA2', name: 'Sede Fantasma', regionId: 'regiao-que-nao-existe' } });
check('NÃO cria sede em região que não existe', r.status === 403, `HTTP ${r.status}`);
r = await chamar('POST', gestor, { entity: 'regions', record: { code: 'NOVAR', name: 'Região Inativa', active: false } });
check('NÃO cria região desativada', r.status === 403, `HTTP ${r.status}`);
await escopoDeVolta();

// ── excluir e recriar o padrão continuam do Admin
r = await chamar('DELETE', gestor, { entity: 'sites', id: SEDE });
check('Gestor NÃO exclui sede', r.status === 403 && Boolean(await ler('sites', SEDE)), `HTTP ${r.status}`);
r = await chamar('DELETE', gestor, { entity: 'regions', id: REGIAO });
check('Gestor NÃO exclui região', r.status === 403 && Boolean(await ler('regions', REGIAO)), `HTTP ${r.status}`);
r = await chamar('POST', gestor, { seedDefaults: true });
check('Gestor continua sem recriar o catálogo padrão', r.status === 403, `HTTP ${r.status}`);

// ── o catálogo técnico segue como era
r = await chamar('POST', gestor, { entity: 'macroServices', record: { id: MACRO, name: 'Macro de Teste' } });
check('Gestor continua criando macroserviço', r.status === 200, `HTTP ${r.status}`);
r = await chamar('DELETE', gestor, { entity: 'macroServices', id: MACRO });
check('Gestor continua excluindo macroserviço', r.status === 200, `HTTP ${r.status} ${r.json?.error || ''}`);

// ── outros papéis
r = await chamar('POST', diretor, { entity: 'sites', record: { code: 'DIR1', name: 'Diretor tentou', regionId: REGIAO } });
check('Diretor não escreve no catálogo', r.status === 403, `HTTP ${r.status}`);
r = await chamar('POST', usuario, { entity: 'regions', record: { code: 'USR1', name: 'Usuario tentou' } });
check('Usuario não escreve no catálogo', r.status === 403, `HTTP ${r.status}`);
r = await chamar('POST', null, { entity: 'sites', record: { code: 'ANON', name: 'Sem login', regionId: REGIAO } });
check('sem login não escreve', r.status >= 400, `HTTP ${r.status}`);

// ── o Admin continua editando tudo (controle)
r = await chamar('POST', admin, { entity: 'sites', record: { id: SEDE, code: 'TSTG', name: 'Renomeada pelo Admin', regionId: 'universidade' } });
check('Admin renomeia e move sede', r.status === 200 && (await ler('sites', SEDE))?.regionId === 'universidade', `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar('DELETE', admin, { entity: 'sites', id: SEDE });
check('Admin exclui sede', r.status === 200 && !(await ler('sites', SEDE)), `HTTP ${r.status} ${r.json?.error || ''}`);
r = await chamar('DELETE', admin, { entity: 'regions', id: REGIAO });
check('Admin exclui região', r.status === 200 && !(await ler('regions', REGIAO)), `HTTP ${r.status} ${r.json?.error || ''}`);

const auditoria = (await db.collection('auditLogs').where('entityId', '==', SEDE).get()).docs.map(d => d.data().action);
check('o que o Gestor cria fica na auditoria', auditoria.includes('catalog.upsert'), JSON.stringify(auditoria));

await limpar();
for (const d of (await db.collection('auditLogs').where('entityId', 'in', [SEDE, REGIAO, MACRO]).get()).docs) await d.ref.delete();
const falhas = results.filter(x => !x.pass).length;
console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
process.exit(falhas ? 1 : 0);
