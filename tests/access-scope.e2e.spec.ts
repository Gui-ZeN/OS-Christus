import { expect, test } from '@playwright/test';
import { loginWithPassword } from './e2e/login';

const loginEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const loginPassword = process.env.E2E_TERRITORY_USER_PASSWORD || 'Test@123456';

test('Usuário vinculado à sede PE não visualiza outras sedes da mesma região', async ({ page }) => {
  await loginWithPassword(page, loginEmail, loginPassword);

  // "Minhas solicitações" (F3.11): com uma sede só, a sede vai no resumo do cabeçalho,
  // e a coluna Sede nem aparece.
  await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible();
  await expect(page.locator('tr[data-os="OS-0007"]')).toBeVisible();
  await expect(page.getByText(/ · sede PE/)).toBeVisible();
  await expect(page.locator('tr[data-os="OS-0001"]')).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Sede' })).toHaveCount(0);
  await expect(page.locator('table').getByText(/PQL3|\bDL\b/)).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Telas' }).getByRole('button', { name: 'Indicadores' }).click();
  await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible();
});
