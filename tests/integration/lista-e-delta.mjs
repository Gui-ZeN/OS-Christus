/**
 * A LISTA COMPLETA E O DELTA DEVOLVEM AS MESMAS OS, PAPEL A PAPEL.
 *
 * `GET /api/tickets` tem dois modos: sem `since` é a carga completa
 * (`readAccessibleTickets`); com `since` é o delta do polling
 * (`readTicketsChangedSince`). A tela junta os dois — carrega a lista e depois
 * aplica os deltas por cima. Se um modo vê uma OS que o outro não vê, a OS aparece
 * no painel no primeiro poll depois de mexida e some na reconciliação de 30 min.
 *
 * Achado do auditor no emulador (03/12/2026): para Gestor e Diretor o delta trazia
 * OS-LAP01, OS-COR01 e OS-COR02 e a lista não. As três guardam `sede: 'PQL3'` com
 * `siteId`/`regionId` fora do catálogo. A lista BUSCAVA no Firestore com `sede in
 * [...]` usando os valores NORMALIZADOS do catálogo ('pql3') — e o `in` compara
 * exato, então 'PQL3' nunca casava. `canUserAccessTicket`, a regra de referência
 * (a mesma que abre uma OS), normaliza e libera. O delta seguia a regra; a lista não.
 *
 * O que este teste afirma, para cada perfil:
 *   a) lista e delta trazem o MESMO conjunto das OS deste teste;
 *   b) esse conjunto é o que a regra manda (não basta concordarem no erro);
 *   c) no banco inteiro do emulador, toda OS do delta está na lista, e toda OS da
 *      lista alterada depois de `since` está no delta.
 *
 * 04/12/2026: o papel Diretor foi aposentado. Os perfis de Diretor (territorial e
 * designado) e os de papel fora da lista ('Visitante', 'admin' minúsculo) deixaram de
 * ter "teto": recebem 403 nas duas leituras, sem OS nenhuma. As OS com os campos antigos
 * de designação ficam como dado morto, e o Gestor do território continua vendo-as.
 *
 * Pré-requisitos: emulador (auth 9099 + firestore 8080) e `npm run dev:seed`.
 */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIREBASE_PROJECT_ID ||= 'os-christus';
// Ler OS não manda e-mail; sem credencial nenhuma, um envio acidental falha em vez de sair.
for (const chave of ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'SENDGRID_API_KEY']) {
  process.env[chave] = '';
}

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const { default: tickets } = await import('../../api/tickets.js');

function chamar(query, token) {
  const req = { method: 'GET', query, headers: { authorization: `Bearer ${token}` } };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      end(payload) {
        let json = payload;
        try { json = JSON.parse(payload); } catch { /* fica como veio */ }
        resolve({ status: res.statusCode, json });
      },
    };
    tickets(req, res).catch(reject);
  });
}

const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts`;
async function login(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sem idToken para ${email}: ${JSON.stringify(j)}`);
  return j.idToken;
}

/**
 * Usuário próprio do teste: conta no Auth do emulador + cadastro com `authUid`.
 * Apagado no fim: no CI o E2E roda depois, no mesmo emulador, e um Gestor ativo da
 * universidade a mais entraria nas listas de destinatários e de usuários.
 */
const criados = [];
async function garantirUsuario(docId, email, dados) {
  const auth = getAuth();
  const conta = (await auth.getUserByEmail(email).catch(() => null))
    || (await auth.createUser({ email, password: 'Test@123456' }));
  criados.push({ docId, uid: conta.uid });
  await db.collection('users').doc(docId).set({
    email, authUid: conta.uid, status: 'Ativo', active: true, ...dados,
  });
}

// ── perfis ───────────────────────────────────────────────────────────────────
const DESIGNADO_ID = 'user-lxd-diretor-designado';
const DESIGNADO_EMAIL = 'diretor.designado.lxd@test.local';
await garantirUsuario('user-lxd-gestor-regiao', 'gestor.regiao.lxd@test.local', {
  name: 'Gestor Região LXD', role: 'Gestor', regionIds: ['universidade'], siteIds: [],
});
// Diretor SEM território: tudo o que ele vê vem da designação.
await garantirUsuario(DESIGNADO_ID, DESIGNADO_EMAIL, {
  name: 'Diretor Designado LXD', role: 'Diretor', regionIds: [], siteIds: [],
});
// Negativos (casos de ataque do `seguranca`, 04/12/2026). Sem a busca por escopo, a
// única trava que sobra é a regra — e a lista agora lê a coleção inteira.
await garantirUsuario('user-lxd-fantasma', 'gestor.fantasma.lxd@test.local', {
  name: 'Gestor Sede Fantasma LXD', role: 'Gestor', regionIds: ['universidade'], siteIds: ['sede-que-nao-existe'],
});
await garantirUsuario('user-lxd-gestor-sem-escopo', 'gestor.semescopo.lxd@test.local', {
  name: 'Gestor Sem Escopo LXD', role: 'Gestor', regionIds: [], siteIds: [],
});
await garantirUsuario('user-lxd-usuario-sem-escopo', 'usuario.semescopo.lxd@test.local', {
  name: 'Usuario Sem Escopo LXD', role: 'Usuario', regionIds: [], siteIds: [],
});
await garantirUsuario('user-lxd-visitante', 'visitante.lxd@test.local', {
  name: 'Visitante LXD', role: 'Visitante', regionIds: [], siteIds: ['pql3'],
});
await garantirUsuario('user-lxd-admin-minusculo', 'admin.minusculo.lxd@test.local', {
  name: 'admin minúsculo LXD', role: 'admin', regionIds: [], siteIds: ['pql3'],
});
await garantirUsuario('user-lxd-inativo', 'gestor.inativo.lxd@test.local', {
  name: 'Gestor Inativo LXD', role: 'Gestor', regionIds: [], siteIds: ['pql3'], status: 'Inativo',
});

// ── OS do teste ──────────────────────────────────────────────────────────────
// Todas com updatedAt: o delta só enxerga OS alteradas depois de `since`.
const agora = new Date();
const OS = {
  // O formato do achado: só a sede, em maiúsculas, como `api/mail.js` grava o código.
  LXD01: { sede: 'PQL3' },
  // O formato exato de OS-COR01/OS-LAP01: ids fora do catálogo, sede válida.
  LXD02: { sede: 'PQL3', siteId: 's1', regionId: 'r1', region: 'Fortaleza' },
  // Grafias que a regra normaliza e o `in` do Firestore não.
  LXD03: { sede: ' pql3 ' },
  LXD04: { region: 'UNIVERSIDADE' },
  LXD09: { sede: 'Parquelândia (PQL3)' },
  // Fora de qualquer território dos não-Admin.
  LXD05: { siteId: 'sul3', sede: 'SUL3', regionId: 'regiao-sul', region: 'Região Sul' },
  // Designada ao diretor sem território, fora do território dos outros — por e-mail…
  LXD06: { siteId: 'sul3', sede: 'SUL3', directorEmails: [DESIGNADO_EMAIL.toUpperCase()] },
  // …e por id, dentro da universidade (o Diretor territorial NÃO vê: tem dono).
  LXD10: { siteId: 'dl', sede: 'DL', regionId: 'universidade', directorIds: [DESIGNADO_ID] },
  // Na PQL3, mas designada a OUTRO diretor.
  LXD07: { siteId: 'pql3', sede: 'PQL3', regionId: 'universidade', directorIds: ['user-outro-diretor'] },
  LXD08: { siteId: 'pe', sede: 'PE', regionId: 'universidade', region: 'Universidade' },
  // Grafias legítimas que a regra normaliza: id em maiúsculas, nome sem acento.
  LXD13: { siteId: 'PQL3' },
  LXD14: { sede: 'Parquelandia (PQL3)' },
  // SEM updatedAt: o delta não as enxerga (esperado), e a lista, que agora lê a
  // coleção inteira, não pode trazer a de fora do território só por isso.
  LXD11: { siteId: 'pql3', updatedAt: null },
  LXD12: { siteId: 'sul3', updatedAt: null },
};
const IDS = Object.keys(OS).map(k => `OS-${k}`);
const SEM_UPDATED_AT = ['OS-LXD11', 'OS-LXD12'];

async function limpar() {
  await Promise.all(IDS.map(id => db.collection('tickets').doc(id).delete().catch(() => {})));
}
await limpar();
for (const [chave, campos] of Object.entries(OS)) {
  const id = `OS-${chave}`;
  const doc = {
    id, subject: `Teste lista × delta ${chave}`, status: 'Nova OS',
    createdAt: agora, time: agora, updatedAt: agora, history: [], ...campos,
  };
  if (doc.updatedAt === null) delete doc.updatedAt;
  await db.collection('tickets').doc(id).set(doc);
}

// ── o que cada papel deve ver, pela regra ────────────────────────────────────
const os = (...ks) => ks.map(k => `OS-${k}`).sort();
const PERFIS = [
  { nome: 'Admin', email: 'admin@test.local', espera: [...IDS].sort() },
  {
    nome: 'Gestor territorial por região (universidade)',
    email: 'gestor.regiao.lxd@test.local',
    espera: os('LXD01', 'LXD02', 'LXD03', 'LXD04', 'LXD07', 'LXD08', 'LXD09', 'LXD10', 'LXD11', 'LXD13', 'LXD14'),
  },
  {
    // Sede vinculada restringe à sede: a OS só com região (LXD04) não entra.
    nome: 'Gestor territorial por sede (PQL3)',
    email: 'gestor.e2e@test.local',
    espera: os('LXD01', 'LXD02', 'LXD03', 'LXD07', 'LXD09', 'LXD11', 'LXD13', 'LXD14'),
  },
  { nome: 'Usuario (PE)', email: 'usuario.pe@test.local', espera: os('LXD08') },
  // Sede que não existe no catálogo não vira a região inteira.
  { nome: 'Gestor com sede fantasma + região', email: 'gestor.fantasma.lxd@test.local', espera: [] },
  { nome: 'Gestor sem escopo', email: 'gestor.semescopo.lxd@test.local', espera: [] },
  { nome: 'Usuario sem escopo', email: 'usuario.semescopo.lxd@test.local', espera: [] },
];
// Papel fora de Admin/Gestor/Usuario: 403 nas duas leituras (guarda de
// `resolveAuthenticatedUser`, 04/12/2026). Antes caía no bloco territorial da regra.
const RECUSADOS = [
  { nome: 'Diretor territorial (PQL3, papel aposentado)', email: 'diretor.e2e@test.local' },
  { nome: 'Diretor designado (sem território, papel aposentado)', email: DESIGNADO_EMAIL },
  { nome: 'papel desconhecido (Visitante, PQL3)', email: 'visitante.lxd@test.local' },
  { nome: "papel 'admin' minúsculo (PQL3)", email: 'admin.minusculo.lxd@test.local' },
];

const SINCE = new Date('2000-01-01T00:00:00Z');
// OS do banco inteiro que o delta consegue enxergar (updatedAt depois de SINCE).
const todas = await db.collection('tickets').get();
const visiveisAoDelta = new Set(
  todas.docs
    .filter(doc => {
      const u = doc.get('updatedAt');
      const quando = u?.toDate ? u.toDate() : u ? new Date(u) : null;
      return quando && quando > SINCE;
    })
    .map(doc => doc.id)
);

const doTeste = ids => ids.filter(id => IDS.includes(id)).sort();
const fmt = ids => JSON.stringify(ids);
const listas = new Map();

try {
  for (const perfil of PERFIS) {
    const token = await login(perfil.email);
    const lista = await chamar({}, token);
    const delta = await chamar({ since: SINCE.toISOString() }, token);
    if (lista.status !== 200 || delta.status !== 200) {
      check(`${perfil.nome}: as duas leituras respondem 200`, false, `lista ${lista.status}, delta ${delta.status}`);
      continue;
    }
    // Sem isto, um `since` ignorado faria o "delta" ser a lista, e tudo passaria à toa.
    check(
      `${perfil.nome}: cada leitura veio no modo pedido`,
      lista.json.mode === 'full' && delta.json.mode === 'delta',
      `lista ${lista.json.mode}, delta ${delta.json.mode}`
    );
    const idsLista = lista.json.tickets.map(t => t.id);
    const idsDelta = delta.json.tickets.map(t => t.id);
    // O delta, por desenho, não vê OS sem updatedAt; fora isso, tem que ser igual.
    const listaComparavel = doTeste(idsLista).filter(id => !SEM_UPDATED_AT.includes(id));

    check(
      `${perfil.nome}: lista e delta trazem as mesmas OS do teste`,
      fmt(listaComparavel) === fmt(doTeste(idsDelta)),
      `lista ${fmt(listaComparavel)} × delta ${fmt(doTeste(idsDelta))}`
    );
    if (perfil.espera) {
      check(
        `${perfil.nome}: e são as OS que a regra manda`,
        fmt(doTeste(idsLista)) === fmt(perfil.espera),
        `esperado ${fmt(perfil.espera)}, lista ${fmt(doTeste(idsLista))}`
      );
    } else {
      // Teto: das OS do teste, só as da PQL3; do banco semeado, nada além do que o
      // Gestor da PQL3 vê.
      const teto = listas.get('gestor.e2e@test.local') || [];
      const fora = idsLista.filter(id =>
        IDS.includes(id) ? !perfil.dentroDe.includes(id) : !teto.includes(id)
      );
      check(
        `${perfil.nome}: nada fora do território`,
        teto.length > 0 && fora.length === 0,
        `fora: ${fmt(fora)}`
      );
    }
    listas.set(perfil.email, idsLista);

    const soNoDelta = idsDelta.filter(id => !idsLista.includes(id));
    const soNaLista = idsLista.filter(id => visiveisAoDelta.has(id) && !idsDelta.includes(id));
    check(
      `${perfil.nome}: no banco inteiro, nenhuma OS só no delta nem só na lista`,
      soNoDelta.length === 0 && soNaLista.length === 0,
      `só no delta ${fmt(soNoDelta)}, só na lista ${fmt(soNaLista)}`
    );
  }

  for (const perfil of RECUSADOS) {
    const token = await login(perfil.email);
    const lista = await chamar({}, token);
    const delta = await chamar({ since: SINCE.toISOString() }, token);
    check(
      `${perfil.nome}: 403 "Papel sem acesso." na lista e no delta, sem OS`,
      lista.status === 403 && delta.status === 403 && lista.json?.error === 'Papel sem acesso.'
        && delta.json?.error === 'Papel sem acesso.' && !lista.json?.tickets && !delta.json?.tickets,
      `lista ${lista.status} ${lista.json?.error}, delta ${delta.status}`
    );
  }

  // Inativo: a leitura completa não responde antes da autenticação.
  const tokenInativo = await login('gestor.inativo.lxd@test.local');
  const listaInativo = await chamar({}, tokenInativo);
  const deltaInativo = await chamar({ since: SINCE.toISOString() }, tokenInativo);
  check(
    'usuário inativo recebe 403 na lista e no delta',
    listaInativo.status === 403 && deltaInativo.status === 403 && !listaInativo.json?.tickets,
    `lista ${listaInativo.status}, delta ${deltaInativo.status}`
  );
} finally {
  await limpar();
  for (const { docId, uid } of criados) {
    await db.collection('users').doc(docId).delete().catch(() => {});
    await getAuth().deleteUser(uid).catch(() => {});
  }
}

const falhas = results.filter(r => !r.pass).length;
console.log(`\n${results.length - falhas}/${results.length} verificações passaram.`);
process.exit(falhas === 0 ? 0 : 1);
