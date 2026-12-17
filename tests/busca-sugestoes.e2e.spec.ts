import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';
import { botaoDaConta, irPara } from './e2e/navegar';

/**
 * AS SUGESTÕES DE OS NA BUSCA DO TOPO (pedido do dono, 17/12: "quando vai digitando vai
 * aparecendo a OS para a pessoa apenas clicar"). E o selo "CTRL K" saiu de dentro do campo,
 * com o atalho funcionando em silêncio.
 *
 * O que este arquivo prende: digitar parte do assunto mostra a OS; clicar (ou ↓ + Enter)
 * abre a OS na Gestão (`/gestao?os=`); na Gestão a busca e a lista ficam como estavam; Esc
 * fecha só a lista; sem resultado diz "Nenhuma OS com …"; o menu da conta não fica por
 * baixo; a lista cabe em 390 e 1024; o Usuario não ganha sugestões.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS = 'OS-98951';
const ASSUNTO = 'Troca do bebedouro do bloco Kappa';

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia a OS das sugestões.');
  const nome = 'serv3-e2e-sugestoes';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

test.beforeAll(async () => {
  const agora = new Date();
  await db()
    .collection('tickets')
    .doc(OS)
    .set({
      id: OS,
      trackingToken: 'trk_os98951',
      subject: ASSUNTO,
      requester: 'Solicitante E2E',
      requesterEmail: 'solicitante@test.local',
      requesterCcEmails: [],
      type: 'Manutenção Predial Estrutural',
      regionId: 'universidade',
      region: 'Universidade',
      siteId: 'pql3',
      sede: 'PQL3',
      sector: 'Recepção',
      location: '',
      priority: 'Alta',
      macroServiceId: 'm-e2e',
      macroServiceName: 'Civil',
      serviceCatalogId: 's-e2e',
      serviceCatalogName: 'Reparo',
      waterIssue: false,
      status: 'Aguardando Orçamento',
      time: agora,
      createdAt: agora,
      updatedAt: agora,
      stageEnteredAt: agora,
      history: [],
    });
});

test.afterAll(async () => {
  await db().collection('tickets').doc(OS).delete();
});

const campo = (page: Page) => page.getByRole('banner').getByRole('combobox');
const sugestoes = (page: Page) => page.getByRole('listbox', { name: 'Sugestões de OS' });
const sugestao = (page: Page) => sugestoes(page).getByRole('option', { name: new RegExp(OS) });

async function entrar(page: Page, email: string) {
  await loginWithPassword(page, email, password);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached({ timeout: 30_000 });
}

/** A OS semeada já chegou na lista do contexto: sem isto o primeiro "kappa" não acharia nada. */
async function digitarAteSugerir(page: Page, texto: string) {
  await expect(async () => {
    await campo(page).fill('');
    await campo(page).pressSequentially(texto);
    await expect(sugestao(page)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

test.describe('Sugestões de OS na busca do topo', () => {
  test.describe.configure({ timeout: 120_000 });

  test('Gestão: sem o selo CTRL K, o atalho foca; digitar parte do assunto sugere, e clicar abre a OS sem mexer na busca', async ({ page }) => {
    await entrar(page, adminEmail);
    await irPara(page, 'Gestão');
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    await expect(page.getByRole('banner')).not.toContainText(/ctrl\s*k/i);

    await page.keyboard.press('Control+k');
    await expect(campo(page)).toBeFocused();
    await expect(campo(page)).toHaveAttribute('aria-expanded', 'false');

    await digitarAteSugerir(page, 'bebedouro kap');
    await expect(campo(page)).toHaveAttribute('aria-expanded', 'true');
    // O trecho que casou vai marcado (texto, não HTML).
    await expect(sugestao(page).locator('mark').first()).toHaveText('bebedouro');
    await expect(sugestao(page)).toContainText('Em orçamento');

    await sugestao(page).click();
    await expect(page.getByRole('region', { name: `OS ${OS}` })).toBeVisible();
    const url = new URL(page.url());
    expect([url.pathname, url.searchParams.get('os')]).toEqual(['/gestao', OS]);
    // A busca e a lista continuam como estavam: as sugestões não substituem o filtro.
    await expect(campo(page)).toHaveValue('bebedouro kap');
    await expect(campo(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(1);
    await expect(page.locator(`table tbody tr[data-os="${OS}"]`)).toBeVisible();
  });

  test('Início: ↓ marca a sugestão e Enter abre a OS na Gestão', async ({ page }) => {
    await entrar(page, adminEmail);
    await page.goto('/?view=home');
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible({ timeout: 30_000 });
    await digitarAteSugerir(page, 'kappa');

    await campo(page).press('ArrowDown');
    const marcada = sugestoes(page).getByRole('option', { selected: true });
    await expect(marcada).toHaveCount(1);
    await expect(campo(page)).toHaveAttribute('aria-activedescendant', (await marcada.getAttribute('id'))!);
    // Só a OS deste teste casa com "kappa"; se outra casar, a marcada é a primeira.
    const id = (await marcada.textContent())!.match(/OS-\d+/)![0];

    await campo(page).press('Enter');
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible({ timeout: 30_000 });
    const url = new URL(page.url());
    expect([url.pathname, url.searchParams.get('os')]).toEqual(['/gestao', id]);
  });

  test('Financeiro: Esc fecha só a lista, "Nenhuma OS com …" sem resultado, e o clique leva à Gestão', async ({ page }) => {
    await entrar(page, adminEmail);
    await irPara(page, 'Financeiro');
    await expect(page.getByRole('heading', { name: 'Financeiro', level: 1 })).toBeVisible({ timeout: 30_000 });
    await campo(page).click();
    await digitarAteSugerir(page, 'kappa');

    await campo(page).press('Escape');
    await expect(sugestoes(page)).toHaveCount(0);
    await expect(campo(page)).toBeFocused();
    await expect(campo(page)).toHaveValue('kappa');

    await campo(page).pressSequentially('zzqq');
    await expect(page.getByRole('banner').locator('p').getByText('Nenhuma OS com “kappazzqq”.')).toBeVisible();
    await expect(campo(page)).toHaveAttribute('aria-expanded', 'false');

    await digitarAteSugerir(page, 'kappa');
    await sugestao(page).click();
    await expect(page.getByRole('region', { name: `OS ${OS}` })).toBeVisible({ timeout: 30_000 });
    expect(new URL(page.url()).pathname).toBe('/gestao');
  });

  test('o menu da conta não fica por baixo: abri-lo fecha as sugestões', async ({ page }) => {
    await entrar(page, adminEmail);
    await irPara(page, 'Gestão');
    await digitarAteSugerir(page, 'kappa');
    await botaoDaConta(page).click();
    await expect(sugestoes(page)).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Conta' })).toBeVisible();
  });

  for (const largura of [390, 1024]) {
    test(`em ${largura}px a lista cabe na tela, sem passar da borda`, async ({ page }) => {
      await page.setViewportSize({ width: largura, height: largura === 390 ? 844 : 768 });
      await entrar(page, adminEmail);
      await irPara(page, 'Gestão');
      await digitarAteSugerir(page, 'kappa');
      const caixa = (await sugestoes(page).boundingBox())!;
      expect(caixa.x).toBeGreaterThanOrEqual(0);
      expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
    });
  }

  test('o Usuario não ganha sugestões: a busca dele continua a de antes', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    await expect(page.getByRole('banner').getByRole('searchbox')).toBeVisible({ timeout: 30_000 });
    await expect(campo(page)).toHaveCount(0);
  });
});
