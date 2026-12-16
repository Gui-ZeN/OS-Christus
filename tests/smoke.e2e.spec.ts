import { expect, test } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { irPara, menuDoTopo } from './e2e/navegar';

const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

test('login e navegação principal do Admin', async ({ page }) => {
  await loginWithPassword(page, loginEmail, loginPassword);

  await page.getByTitle('Caixa de Entrada').click();
  await expect(page.getByRole('heading', { name: 'Caixa de Entrada' })).toBeVisible();

  // Configurações é remodelada (F3.8): abre na barra do topo, sem a lateral.
  await page.getByTitle('Configurações').click();
  await expect(page.getByRole('heading', { name: 'Configurações', exact: true, level: 1 })).toBeVisible();
  await expect(page.locator('aside')).toHaveCount(0);

  // Terceiros também (F3.1): daqui, pelo menu do topo.
  await irPara(page, 'Terceiros');
  await expect(page.getByRole('heading', { name: 'Terceiros', exact: true })).toBeVisible();
  await expect(menuDoTopo(page).getByRole('button', { name: 'Terceiros' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('aside')).toHaveCount(0);

  // Daqui, pelo menu do topo.
  await irPara(page, 'Indicadores');
  await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible();
});

test('notificações e responsividade básica em 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginWithPassword(page, loginEmail, loginPassword);

  // exact: o popover tem também "Atualizar notificações" — sem isto o seletor casa
  // dois elementos e o Playwright falha por strict mode.
  const notificationButton = page.getByTitle('Notificações', { exact: true });
  await notificationButton.click();
  await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
  await notificationButton.click();

  await page.getByTitle('Caixa de Entrada').click();
  await expect(page.getByRole('heading', { name: 'Caixa de Entrada' })).toBeVisible();
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(hasHorizontalOverflow).toBe(false);
});
