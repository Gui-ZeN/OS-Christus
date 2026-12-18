import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * MARCOS DA ETAPA — a linha do tempo que o sistema descartava.
 *
 * `stageEnteredAt` é um carimbo só, sobrescrito a cada transição: o Serv3 sabia há
 * quanto tempo a OS estava na etapa ATUAL e esquecia todas as anteriores. Medido na
 * produção em 13/08/2026: conseguia reconstruir do histórico a visita técnica em 97%
 * das OS e a conclusão em 36%, e as quatro etapas do meio em 1-3%. A planilha que a
 * coordenação mantém em paralelo tem 226 aprovações de solução, 177 orçamentos e 141
 * ações preliminares datadas — o valor dela é ver as datas LADO A LADO.
 *
 * O unitário cobre a regra (`addStageMarco`). Este cobre o que só o servidor de
 * verdade prova: que o marco atravessa a transação, que a REABERTURA não apaga a data
 * original, e que o cliente não consegue forjar o campo.
 *
 * ⚠️ F2.0b (03/12/2026): o PATCH só troca a etapa no Aceitar. As transições daqui vão pela
 * ação `?route=acao` (mesma `aplicarTransicaoDeEtapa`, mesmos marcos); as FORJAS continuam
 * pelo PATCH, sem status — é na allow-list dele que `marcos`/`marcosSemData` são barrados.
 * O passo 4 entrava em "Aguardando Ações Preliminares", que a ação não grava (só o status
 * canônico da etapa); agora volta para "Em análise" (`Aguardando Parecer Técnico`), que
 * também nasce sem data na `d1` — o que se prova é o mesmo: o marco sem data ganha data.
 */

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

initializeApp({ projectId: 'os-christus' });
const db = getFirestore();
const API = 'http://127.0.0.1:3001';
const AUTH = 'http://127.0.0.1:9099';
// Numérico desde a F2.0b: a ação só aceita `OS-<dígitos>` (era 'OS-MARCOS-1').
const OS_ID = 'OS-99771';

const results = [];
function check(name, pass, detail = '') {
  results.push({ pass });
  console.log(`${pass ? 'PASS' : 'FALHOU'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function signIn(email) {
  const res = await fetch(
    `${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Test@123456', returnSecureToken: true }),
    }
  );
  const json = await res.json();
  if (!json.idToken) throw new Error(`sem idToken para ${email}: ${JSON.stringify(json)}`);
  return json.idToken;
}

async function patch(token, updates) {
  const res = await fetch(`${API}/api/tickets`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ id: OS_ID, updates }),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

// A troca de etapa que não é o Aceitar (F2.0b): pela ação.
async function trocar(token, dados) {
  const res = await fetch(`${API}/api/tickets?route=acao`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ id: OS_ID, acao: 'trocar-etapa', chave: `etapa-${randomUUID()}`, dados }),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const ler = async () => (await db.collection('tickets').doc(OS_ID).get()).data() || {};
const dia = v => (v?.toDate ? v.toDate() : new Date(v)).toISOString().slice(0, 10);

async function main() {
  const token = await signIn('admin@test.local');

  // Desde a F2.0 (02/12/2026) sair de "Em análise" exige classificação válida no
  // catálogo, também pelo PATCH. A fixture nasce classificada: o assunto aqui é o marco.
  await db.collection('macroServices').doc('macro-marcos').set({ name: 'Macro dos marcos', active: true });
  await db.collection('serviceCatalog').doc('servico-marcos').set({ name: 'Serviço dos marcos', macroServiceId: 'macro-marcos', active: true });

  // OS nasce direto no banco (sem marcos), simulando as 181 que existiam antes deste
  // campo — é justamente nelas que o mapa precisa saber nascer.
  await db.collection('tickets').doc(OS_ID).set({
    id: OS_ID,
    subject: 'Fixture de marcos',
    status: 'Aguardando Parecer Técnico',
    macroServiceId: 'macro-marcos',
    serviceCatalogId: 'servico-marcos',
    // E com local: desde 18/12/2026 avançar sem ele é `sem-local`.
    ambientes: ['banheiro'],
    andar: '2',
    requester: 'Fixture',
    requesterEmail: 'fixture@test.local',
    regionId: 'regiao-sul',
    siteId: 'sul1',
    sede: 'SUL1',
    region: 'Sul',
    priority: 'Alta',
    createdAt: new Date('2026-08-01T09:00:00Z'),
    stageEnteredAt: new Date('2026-08-01T09:00:00Z'),
    history: [],
  });

  check('OS legada começa sem o mapa', !(await ler()).marcos);

  // --- 1. a transição grava o marco
  const r1 = await trocar(token, { etapa: 'Em orçamento' });
  const d1 = await ler();
  check('transição aceita', r1.status === 200, `HTTP ${r1.status}`);
  check(
    'marco da etapa NOVA gravado',
    Boolean(d1.marcos?.['Aguardando Orçamento']),
    d1.marcos ? dia(d1.marcos['Aguardando Orçamento']) : 'sem mapa'
  );
  check(
    'o marco é o MESMO instante do stageEnteredAt (uma transação, um relógio)',
    String(d1.marcos?.['Aguardando Orçamento']?.toDate?.().toISOString()) ===
      String(d1.stageEnteredAt?.toDate?.().toISOString()),
    dia(d1.stageEnteredAt)
  );

  // --- 2. avançar preserva o marco anterior (o que stageEnteredAt não faz)
  const r2 = await trocar(token, { etapa: 'Em execução', motivo: 'pulou a contratação' });
  const d2 = await ler();
  check('pular para Em execução aceito', r2.status === 200, `HTTP ${r2.status}`);
  check(
    'etapa anterior PRESERVADA ao avançar',
    Boolean(d2.marcos?.['Aguardando Orçamento']) && Boolean(d2.marcos?.['Em andamento']),
    Object.keys(d2.marcos || {}).join(', ')
  );
  check(
    'stageEnteredAt, esse sim, andou junto com a etapa atual',
    dia(d2.stageEnteredAt) === dia(d2.marcos['Em andamento']),
    dia(d2.stageEnteredAt)
  );

  // --- 3. REABERTURA não apaga a linha do tempo
  const marcoExecucaoOriginal = d2.marcos['Em andamento'].toDate().toISOString();
  const r3 = await trocar(token, { etapa: 'Concluída' });
  const d3 = await ler();
  check('concluir aceito', r3.status === 200, `HTTP ${r3.status}`);
  check('marco de conclusão gravado', Boolean(d3.marcos?.Encerrada));

  const r4 = await trocar(token, { etapa: 'Em execução', motivo: 'reabrir' });
  const d4 = await ler();
  check('reabrir aceito', r4.status === 200, `HTTP ${r4.status}`);
  check(
    'reabrir NÃO reescreve o início da execução',
    d4.marcos['Em andamento'].toDate().toISOString() === marcoExecucaoOriginal,
    marcoExecucaoOriginal
  );
  check(
    'reabrir NÃO apaga o marco de conclusão (o histórico é do que aconteceu)',
    Boolean(d4.marcos?.Encerrada)
  );
  check(
    'mas o closedAt é limpo, porque ele responde "está fechada AGORA"',
    d4.closedAt === null || d4.closedAt === undefined,
    String(d4.closedAt)
  );

  // --- 4. o cliente não forja marco
  const forja = await patch(token, {
    marcos: { 'Aguardando Orçamento': new Date('2020-01-01T00:00:00Z').toISOString() },
  });
  const r5 = await trocar(token, { etapa: 'Em análise', motivo: 'voltar para a visita' });
  const d5 = await ler();
  check('voltar para Em análise aceito', r5.status === 200, `HTTP ${r5.status}`);
  check('PATCH com marcos forjados não é erro (o campo é só ignorado)', forja.status === 200, `HTTP ${forja.status}`);
  check(
    'a data forjada NÃO entrou — marcos está fora da allow-list do PATCH',
    dia(d5.marcos['Aguardando Orçamento']) === dia(d1.marcos['Aguardando Orçamento']),
    dia(d5.marcos['Aguardando Orçamento'])
  );
  check(
    'e a etapa da própria transição foi gravada normalmente',
    Boolean(d5.marcos?.['Aguardando Parecer Técnico'])
  );

  // --- 5. a linha do tempo inteira, que é o ponto
  check(
    'a OS terminou com a linha do tempo completa do que percorreu',
    ['Aguardando Orçamento', 'Em andamento', 'Encerrada', 'Aguardando Parecer Técnico'].every(
      etapa => Boolean(d5.marcos?.[etapa])
    ),
    Object.keys(d5.marcos || {}).join(' · ')
  );

  /*
   * --- 6. OS MARCOS QUE ACONTECERAM SEM DATA (03/09/2026)
   *
   * O unitário cobre a regra. Aqui prova-se o que só o servidor prova: que o campo
   * atravessa a MESMA transação do carimbo, e que o cliente não o forja.
   */
  check(
    'a transição marca os marcos anteriores que ficaram sem carimbo',
    JSON.stringify(d1.marcosSemData) ===
      JSON.stringify(['Aguardando Parecer Técnico', 'Aguardando Aprovação da Solução']),
    JSON.stringify(d1.marcosSemData)
  );
  check(
    'avançar acrescenta o que passou, e NÃO cita marco que tem data',
    JSON.stringify(d2.marcosSemData) ===
      JSON.stringify([
        'Aguardando Parecer Técnico',
        'Aguardando Aprovação da Solução',
        'Aguardando Ações Preliminares',
      ]),
    JSON.stringify(d2.marcosSemData)
  );
  check(
    'o marco que GANHOU carimbo sai da lista — a ressalva some sozinha',
    Array.isArray(d5.marcosSemData) && d2.marcosSemData?.includes('Aguardando Parecer Técnico')
      && !d5.marcosSemData.includes('Aguardando Parecer Técnico'),
    JSON.stringify(d5.marcosSemData)
  );

  const forjaSemData = await patch(token, {
    marcosSemData: ['Aguardando Orçamento', 'inventado'],
  });
  const r6 = await trocar(token, { etapa: 'Concluída', motivo: 'pulou etapas' });
  const d6 = await ler();
  check('PATCH com marcosSemData forjado não é erro (o campo é ignorado)', forjaSemData.status === 200 && r6.status === 200, `PATCH ${forjaSemData.status} ação ${r6.status}`);
  check(
    'o cliente NÃO escreve marcosSemData — campo só-servidor, como marcos',
    !d6.marcosSemData?.includes('inventado') && !d6.marcosSemData?.includes('Aguardando Orçamento'),
    JSON.stringify(d6.marcosSemData)
  );

  await db.collection('tickets').doc(OS_ID).delete();

  const falhas = results.filter(item => !item.pass).length;
  console.log(`\n=== ${results.length - falhas}/${results.length} OK ===`);
  process.exit(falhas > 0 ? 1 : 0);
}

main().catch(error => {
  console.error('FALHOU  erro inesperado —', error);
  process.exit(1);
});
