import { expect, test, type Page } from '@playwright/test';
import { desligarNovidades, loginWithPassword } from './e2e/login';
import { menuDoTopo } from './e2e/navegar';

/**
 * OS LINKS DE ANTES DA VIRADA (F3.12, C1). A Caixa, a Gestão de OS e a Hoje saíram, mas os
 * endereços delas continuam em favoritos, e-mails e na volta do login. Cada um tem de cair
 * numa tela que existe, nunca na tela em branco:
 *
 *  · `?view=inbox&ticketId=OS-x` → Gestão com a OS aberta;  `?view=os-board` → Gestão;
 *  · `?view=today` → Início;  `serv3-current-view=inbox` guardado → a tela de entrada;
 *  · o Usuario que chega por um link da Caixa → Minhas solicitações (a Gestão não é dele);
 *  · `?view=finance&ticketId=…` continua no Financeiro.
 *
 * A regra pura está em `navegacao/url.ts` (`traduzirQueryAntiga`, com teste unitário); aqui
 * é o caminho inteiro: deslogado → login → tela.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';
const OS = 'OS-0002';

/** Abre o link deslogado e entra pelo formulário, como quem clica num favorito antigo. */
async function entrarPeloLink(page: Page, url: string, email: string) {
  await page.addInitScript(() => {
    const PREFIX = 'os-christus-release-seen:';
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
  });
  await desligarNovidades(page);
  await page.goto(url);
  await page.getByLabel('E-mail institucional').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
  await expect(menuDoTopo(page)).toBeVisible({ timeout: 20000 });
}

const gestao = (page: Page) => page.getByRole('heading', { name: 'Gestão', exact: true, level: 1 });
const inicio = (page: Page) => page.getByRole('heading', { name: 'Início', exact: true, level: 1 });

test.describe('URLs de antes da virada', () => {
  test('a Caixa com uma OS abre a Gestão com a OS aberta', async ({ page }) => {
    await entrarPeloLink(page, `/?view=inbox&ticketId=${OS}`, adminEmail);
    await expect(gestao(page)).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('region', { name: `OS ${OS}` })).toBeVisible({ timeout: 20000 });
    await expect(page).toHaveURL(new RegExp(`[?&]os=${OS}(&|$)`));
    await expect(page).not.toHaveURL(/ticketId=/);
    await expect(menuDoTopo(page).getByRole('button', { name: 'Gestão' })).toHaveAttribute('aria-current', 'page');
  });

  test('a Caixa com um id que não é de OS abre só a Gestão', async ({ page }) => {
    await entrarPeloLink(page, '/?view=inbox&ticketId=..%2F..%2Fadmin&status=Nova', adminEmail);
    await expect(gestao(page)).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('region', { name: /^OS / })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&](os|ticketId|status)=/);
  });

  test('a Gestão de OS antiga abre a Gestão', async ({ page }) => {
    await entrarPeloLink(page, '/?view=os-board', adminEmail);
    await expect(gestao(page)).toBeVisible({ timeout: 20000 });
  });

  test('a Hoje abre o Início', async ({ page }) => {
    await entrarPeloLink(page, '/?view=today', adminEmail);
    await expect(inicio(page)).toBeVisible({ timeout: 20000 });
    await expect(menuDoTopo(page).getByRole('button', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
  });

  test('a tela guardada no navegador que saiu (Caixa) cai no Início, sem tela em branco', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    await expect(inicio(page)).toBeVisible({ timeout: 20000 });
    for (const antiga of ['inbox', 'os-board', 'today']) {
      await page.evaluate(v => window.localStorage.setItem('serv3-current-view', v), antiga);
      await page.goto('/');
      await expect(inicio(page), `serv3-current-view=${antiga}`).toBeVisible({ timeout: 20000 });
      await expect(page.locator('main').first()).not.toBeEmpty();
    }
  });

  // ⚠️ 17/12, achado em produção: o convite de primeiro acesso aponta para a raiz, e quem
  // tinha aberto um acompanhamento antes caía em "OS não encontrada" (a tela `tracking`
  // vinha do localStorage, sem a chave).
  test('o acompanhamento guardado no navegador não abre sem a chave: a raiz mostra a entrada', async ({ page }) => {
    await desligarNovidades(page);
    await page.goto('/');
    await page.evaluate(() => window.localStorage.setItem('serv3-current-view', 'tracking'));
    await page.goto('/');
    await expect(page.getByRole('button', { name: /acessar o sistema/i }).or(page.getByRole('link', { name: /entrar/i })).first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('OS não encontrada')).toHaveCount(0);
  });

  // ⚠️ 17/12, achado em produção: sair deixava `?os=…&redirectView=gestao` na URL do login.
  test('sair limpa a OS e o redirectView da URL', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${OS}`, adminEmail);
    await expect(page.getByRole('region', { name: `OS ${OS}` })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: /, menu da conta$/ }).click();
    await page.getByRole('button', { name: 'Sair', exact: true }).click();
    await expect(page.getByRole('button', { name: /acessar o sistema/i })).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(500);
    await expect(page).not.toHaveURL(/[?&](os|redirectView)=/);
  });

  test('o Usuario que chega por um link da Caixa cai em Minhas solicitações', async ({ page }) => {
    await entrarPeloLink(page, '/?view=inbox&ticketId=OS-0007', usuarioEmail);
    await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(gestao(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&](os|ticketId)=/);
  });

  test('o Financeiro com ticketId continua no Financeiro', async ({ page }) => {
    await entrarPeloLink(page, `/?view=finance&ticketId=${OS}`, adminEmail);
    await expect(page.getByRole('heading', { name: 'Financeiro', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(menuDoTopo(page).getByRole('button', { name: 'Financeiro' })).toHaveAttribute('aria-current', 'page');
  });
});
