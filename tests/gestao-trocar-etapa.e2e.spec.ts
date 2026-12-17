import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { abrirNaGestao } from './e2e/gestaoNova';
import { loginWithPassword } from './e2e/login';

/**
 * "TROCAR ETAPA" DA GESTÃO PELA AÇÃO DO SERVIDOR (F2.0b, 03/12/2026) — as duas ressalvas
 * do auditor.
 *
 * 1. O servidor exige classificação válida em TODO destino de Orçamento em diante, e o
 *    modal só oferecia o campo para quem saía do Parecer Técnico: Nova OS → Em orçamento
 *    era recusada ("Classifique o serviço") sem ter onde classificar.
 * 2. Resposta perdida + motivo editado = mesma chave com outro pedido (`chave-em-uso`). A
 *    etapa JÁ tinha mudado, com o 1º motivo, e a tela dizia "a etapa não mudou".
 *
 * O teste confere o DOCUMENTO, não só a tela.
 *
 * F3.12 (g1): era o modal da Gestão antiga (um select de etapa); agora é o "Trocar etapa" do
 * painel da Gestão (`ModalTrocarEtapa`, destinos em botões). A ação e as duas garantias são
 * as mesmas. O 1º caso também cobre o "liberar para orçamento" da Caixa
 * (`inbox-stage-change`, caso 1): Em análise → Em orçamento grava "Aguardando Orçamento".
 */
const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const MACRO = { id: 'macro-gestao-e2e', name: 'Macro Gestão E2E' };
const SERVICO = { id: 'serv-gestao-e2e', name: 'Serviço Gestão E2E', macroServiceId: MACRO.id };
const SEM_CLASSIFICACAO = { id: 'OS-99511', subject: 'E2E Gestão: Nova OS sem classificação' };
const CHAVE_USADA = { id: 'OS-99512', subject: 'E2E Gestão: resposta perdida na troca' };

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-gestao-trocar-etapa';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

const lerOs = async (id: string) => (await db().collection('tickets').doc(id).get()).data() || {};

async function semearOs(os: { id: string; subject: string }, extra: Record<string, unknown>) {
  const agora = new Date();
  const ref = db().collection('tickets').doc(os.id);
  await db().recursiveDelete(ref);
  await ref.set({
    id: os.id,
    trackingToken: `trk_${os.id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject: os.subject,
    requester: 'Solicitante E2E',
    requesterEmail: 'solicitante@test.local',
    requesterCcEmails: [],
    type: 'Manutenção Predial Estrutural',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pql3',
    sede: 'PQL3',
    sector: 'Recepção',
    location: 'Sala 9',
    priority: 'Alta',
    assignedTeam: '',
    macroServiceId: null,
    macroServiceName: null,
    serviceCatalogId: null,
    serviceCatalogName: null,
    directorIds: [],
    directorEmails: [],
    waterIssue: false,
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    history: [{ id: `h-${os.id}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    ...extra,
  });
}

/**
 * Abre a OS na Gestão e o modal "Trocar etapa" do painel. Os campos de classificação são
 * <label> que envolvem o controle: o nome acessível inclui a opção escolhida, por isso são
 * pegos por prefixo.
 */
async function abrirTrocaDeEtapa(page: Page, osId: string) {
  await loginWithPassword(page, loginEmail, loginPassword);
  const painel = await abrirNaGestao(page, osId);
  await painel.getByRole('button', { name: 'Trocar etapa', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
  await expect(dialogo).toBeVisible();
  return dialogo;
}

test.describe('Trocar etapa na Gestão', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await db().collection('macroServices').doc(MACRO.id).set({ name: MACRO.name, active: true });
    await db().collection('serviceCatalog').doc(SERVICO.id).set({ name: SERVICO.name, macroServiceId: MACRO.id, active: true });
    // Nenhum e-mail sai daqui: o teste é sobre a etapa.
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    for (const os of [SEM_CLASSIFICACAO, CHAVE_USADA]) await db().recursiveDelete(db().collection('tickets').doc(os.id));
    await db().collection('macroServices').doc(MACRO.id).delete();
    await db().collection('serviceCatalog').doc(SERVICO.id).delete();
  });

  // ⚠️ Era de Nova OS até a F3.5: desde a guarda G, de Nova OS só se sai pelo Triar (ação
  // `aceitar`) ou cancelando, e a `trocar-etapa` recusa com `use-aceitar`. O que o teste guarda
  // (classificar e trocar numa ação só) vale igual saindo de Em análise.
  test('Em análise sem classificação → Em orçamento: classifica no modal e grava as duas numa ação só', async ({ page }) => {
    await semearOs(SEM_CLASSIFICACAO, { status: 'Aguardando Parecer Técnico' });
    const patches: unknown[] = [];
    const acoes: Array<Record<string, unknown>> = [];
    page.on('request', r => {
      const url = new URL(r.url());
      if (url.pathname !== '/api/tickets') return;
      if (r.method() === 'PATCH') patches.push(r.postData());
      if (r.method() === 'POST' && url.searchParams.get('route') === 'acao') acoes.push(JSON.parse(r.postData() || '{}'));
    });

    const dialogo = await abrirTrocaDeEtapa(page, SEM_CLASSIFICACAO.id);
    // Avançar não pede motivo (F2.1e); o "…" diz que este destino ainda pede algo.
    await dialogo.getByRole('button', { name: 'Avançar · Em orçamento…' }).click();

    // O campo aparece PORQUE o destino exige — e sem ele nada é gravado.
    // Em análise sem classificação a OS está travada, e a frase é a da trava.
    await expect(dialogo.getByText('Falta classificar o serviço.', { exact: true })).toBeVisible();
    const salvar = dialogo.getByRole('button', { name: 'Mover para Em orçamento', exact: true });
    await salvar.click();
    await expect(dialogo.getByRole('alert')).toContainText('Classifique o serviço');
    await page.waitForTimeout(300);
    expect(acoes).toEqual([]);

    await dialogo.getByLabel(/^Macroserviço/).selectOption(MACRO.id);
    await dialogo.getByLabel(/^Serviço/).selectOption(SERVICO.id);
    await salvar.click();
    await expect(dialogo).toHaveCount(0);

    await expect.poll(async () => (await lerOs(SEM_CLASSIFICACAO.id)).status, { timeout: 15000 }).toBe('Aguardando Orçamento');
    const os = await lerOs(SEM_CLASSIFICACAO.id);
    // Os nomes vêm do CATÁLOGO (o modal só manda os ids).
    expect(os).toMatchObject({
      macroServiceId: MACRO.id,
      macroServiceName: MACRO.name,
      serviceCatalogId: SERVICO.id,
      serviceCatalogName: SERVICO.name,
    });
    // Numa ação só: classificação e etapa no mesmo pedido, nenhum PATCH.
    expect(patches).toEqual([]);
    expect(acoes).toHaveLength(1);
    expect(acoes[0].dados).toMatchObject({
      etapa: 'Em orçamento',
      de: 'Em análise',
      classificacao: { macroServiceId: MACRO.id, serviceCatalogId: SERVICO.id },
    });
  });

  test('resposta perdida e motivo editado: a tela não diz que a etapa não mudou', async ({ page }) => {
    await semearOs(CHAVE_USADA, {
      status: 'Em andamento',
      macroServiceId: MACRO.id,
      macroServiceName: MACRO.name,
      serviceCatalogId: SERVICO.id,
      serviceCatalogName: SERVICO.name,
    });
    const primeiroMotivo = 'Cliente desistiu do serviço (1ª tentativa).';
    const segundoMotivo = 'Motivo editado depois da resposta perdida.';

    // A 1ª troca CHEGA ao servidor e grava; só a resposta se perde no caminho de volta.
    let cortadas = 0;
    await page.route(
      url => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao',
      async route => {
        if (cortadas > 0) return route.fallback();
        cortadas += 1;
        await route.fetch();
        await route.abort('failed');
      }
    );

    await abrirTrocaDeEtapa(page, CHAVE_USADA.id);
    // ⚠️ O diálogo é pego sem o nome: com a OS já Cancelada (o refresh depois da resposta
    // perdida), o mesmo modal passa a se chamar "Reabrir a OS".
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('button', { name: 'Cancelar OS…' }).click();
    const motivo = dialogo.getByPlaceholder('Uma linha basta');
    await motivo.fill(primeiroMotivo);
    await dialogo.getByRole('button', { name: 'Cancelar a OS', exact: true }).click();

    const alerta = dialogo.getByRole('alert');
    await expect(alerta).toContainText('pode ter sido gravada');
    await expect(alerta).not.toContainText(/a etapa não mudou/i);
    await expect.poll(async () => (await lerOs(CHAVE_USADA.id)).status, { timeout: 15000 }).toBe('Cancelada');

    // A pessoa edita o motivo e tenta de novo: mesma chave, outro pedido.
    await motivo.fill(segundoMotivo);
    await dialogo.getByRole('button', { name: 'Cancelar a OS', exact: true }).click();
    await expect(alerta).toContainText('Uma tentativa anterior já foi gravada');
    await expect(alerta).not.toContainText(/a etapa não mudou/i);

    // Gravou o 1º pedido, e só ele.
    const historico = JSON.stringify((await lerOs(CHAVE_USADA.id)).history || []);
    expect(historico).toContain(primeiroMotivo);
    expect(historico).not.toContain(segundoMotivo);
  });
});
