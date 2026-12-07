import { expect, test, type Page } from '@playwright/test';
import { loginWithPassword } from './e2e/login';

/**
 * GESTÃO (NOVA), F2.1a: a lista nasce ao lado da Gestão antiga (12/2026).
 *
 * Três promessas da fatia: o Gestor vê a tela e o número da placa bate com a lista;
 * quem não é Admin/Gestor não entra nem pela URL; e a OS escolhida (`?os=`) sobrevive
 * ao recarregar, que é o que torna o link copiável.
 */
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const directorEmail = process.env.E2E_DIRECTOR_EMAIL || 'diretor.e2e@test.local';

const linhas = (page: Page) => page.locator('table tbody tr');

/** O login pela tela, sem o `goto('/')` do helper: estes testes chegam por um link com parâmetros. */
async function entrarPeloLink(page: Page, url: string, email: string) {
  await page.addInitScript(() => {
    const PREFIX = 'os-christus-release-seen:';
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
  });
  await page.goto(url);
  await page.getByLabel('E-mail institucional').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
}

async function abrirGestaoNova(page: Page) {
  await page.getByTitle('Gestão (nova)', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
}

test.describe('Gestão (nova)', () => {
  test('o Gestor vê a lista, e a placa Todas conta o que a lista mostra', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);

    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const todas = page.getByRole('toolbar', { name: 'Filtrar a lista de OS' }).getByRole('button', { name: /^Todas/ });
    await expect(todas).toHaveAttribute('aria-pressed', 'true');
    const numero = Number((await todas.innerText()).replace(/\D/g, ''));
    // ⚠️ Sem isto, uma placa que mostra 0 e uma lista vazia passariam juntas.
    expect(numero).toBeGreaterThan(0);
    expect(await linhas(page).count()).toBe(numero);
  });

  test('selecionar grava ?os= e a OS continua escolhida depois de recarregar', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);

    const primeira = linhas(page).first();
    const id = (await primeira.getAttribute('data-os'))!;
    expect(id).toMatch(/^OS-\d+$/);
    await primeira.getByRole('button', { name: new RegExp(id) }).click();

    await expect(page).toHaveURL(new RegExp(`[?&]os=${id}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page).toHaveURL(new RegExp(`[?&]os=${id}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();
    await expect(page.locator(`tr[data-os="${id}"] button[aria-current="true"]`)).toBeVisible();

    // Sair da tela leva o parâmetro embora: ele é da Gestão, não do app.
    await page.getByTitle('Caixa de Entrada', { exact: true }).click();
    await expect(page).not.toHaveURL(/[?&]os=/);
  });

  /**
   * ⚠️ O ENTER ABRE A OS QUE O J/K DESTACOU, não a que tem o foco do navegador
   * (auditor, F2.1a). O J/K só mudava o destaque; o foco ficava no botão da linha
   * clicada antes (o Esc o devolve para lá), e o Enter num botão é do botão: abria a
   * OS antiga. Agora o J/K leva o foco junto.
   */
  test('clique, Esc, J, Enter abre a OS do J', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(1);
    const a = (await linhas(page).nth(0).getAttribute('data-os'))!;
    const b = (await linhas(page).nth(1).getAttribute('data-os'))!;

    await linhas(page).nth(0).getByRole('button').first().click();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${a}(&|$)`));
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/[?&]os=/);
    await page.keyboard.press('j');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${b}(&|$)`));
  });

  test('com a OS aberta, J troca a OS e o Enter fica nela', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(1);
    const b = (await linhas(page).nth(1).getAttribute('data-os'))!;

    await linhas(page).nth(0).getByRole('button').first().click();
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${b}(&|$)`));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${b}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${b}` })).toBeVisible();
  });

  test('o link copiado leva a tela junto: abre a Gestão e a OS em outra sessão', async ({ page, browser }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const id = (await linhas(page).first().getAttribute('data-os'))!;
    await linhas(page).first().getByRole('button').first().click();
    await expect(page).toHaveURL(/[?&]view=gestao(&|$)/);
    const link = new URL(page.url());

    // Outro navegador, sem sessão e sem a última tela guardada: só o link.
    const colega = await browser.newContext();
    const outra = await colega.newPage();
    await entrarPeloLink(outra, `${link.pathname}${link.search}`, managerEmail);
    await expect(outra.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(outra.getByRole('region', { name: `OS ${id}` })).toBeVisible();
    await colega.close();
  });

  test('o Usuario deslogado que chega por um link da Gestão não cai nela depois do login', async ({ page }) => {
    await entrarPeloLink(page, '/?redirectView=gestao&os=OS-0007', usuarioEmail);
    await expect(page.getByTitle('Sair', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Painel de Tickets da Minha Estrutura' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]os=/);
  });

  test('o papel aposentado (Diretor) não entra, nem pela URL da Gestão', async ({ page }) => {
    await entrarPeloLink(page, '/?view=gestao&os=OS-0001', directorEmail);
    await expect(page.getByText(/não existe mais no sistema/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByTitle('Gestão (nova)', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(0);
  });

  test('o Usuario não vê o item no menu e é mandado embora pela URL', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    await expect(page.getByTitle('Gestão (nova)', { exact: true })).toHaveCount(0);

    await page.goto('/?view=gestao&os=OS-0007');
    await expect(page.getByRole('heading', { name: 'Painel de Tickets da Minha Estrutura' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]os=/);
  });
});
