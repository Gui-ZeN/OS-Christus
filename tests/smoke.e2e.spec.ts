import { expect, test } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { irPara, menuDoTopo } from './e2e/navegar';

const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

test('login e navegação principal do Admin', async ({ page }) => {
  await loginWithPassword(page, loginEmail, loginPassword);

  // F3.12: a equipe entra no Início, e a Gestão é a tela de trabalho (a Caixa saiu na virada).
  await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible({ timeout: 20000 });
  await expect(menuDoTopo(page).getByRole('button', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
  await irPara(page, 'Gestão');
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();

  // Configurações é remodelada (F3.8): abre na barra do topo, sem a lateral.
  await irPara(page, 'Configurações');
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

test('responsividade básica em 390 px, e o sino saiu com a lateral', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginWithPassword(page, loginEmail, loginPassword);

  // O sino morava na lateral antiga e saiu com ela na virada (F3.12): a barra do topo não o
  // tem, cortado por medição no ADR-037 (o `moldura` confere o mesmo na Gestão).
  await expect(menuDoTopo(page)).toBeVisible();
  await expect(page.getByTitle('Notificações', { exact: true })).toHaveCount(0);

  await irPara(page, 'Gestão');
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
  await expect.poll(() => page.locator('table tbody tr[data-os]').count(), { timeout: 20000 }).toBeGreaterThan(0);
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(hasHorizontalOverflow).toBe(false);
});
