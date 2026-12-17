import { expect, test, type Page } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { botaoDaConta, irPara, menuDoTopo } from './e2e/navegar';

/**
 * A MOLDURA (F3.1, ADR-037): a barra do topo, desde a virada (F3.12) a única do app.
 *
 * O que ela promete: o menu de telas sai das flags de acesso do papel (o Gestor não vê o
 * que é só do Admin); a equipe entra no Início, aceso no menu; a tela atual está marcada;
 * a lateral e o menu "Telas antigas" não existem mais; o tema alterna num clique; o menu
 * da conta mostra o papel e faz o Sair; e a busca da tela, no topo, continua com o Ctrl K
 * e o Enter de antes.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const menuDaConta = (page: Page) => page.getByRole('group', { name: 'Conta' });

// A Triagem (F3.6) entra entre Indicadores e Terceiros. O número dela é desenhado pelo CSS
// (`::after`), fora do texto do botão: a lista continua comparando só os nomes. O
// Catálogo (F3.7) entra entre Terceiros e Configurações; o Início (F3.12), na frente.
const TELAS_DA_EQUIPE = ['Início', 'Gestão', 'Financeiro', 'Indicadores', 'Triagem', 'Terceiros', 'Catálogo', 'Configurações'];

async function abrirGestao(page: Page, email: string) {
  await loginWithPassword(page, email, password);
  await irPara(page, 'Gestão');
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
}

test.describe('Moldura do topo', () => {
  test('o Admin entra no Início, aceso no menu, e não há lateral nem "Telas antigas"', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(menuDoTopo(page).getByRole('button', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
    // `aside nav`: o Início tem um aside (a agenda); a lateral era um aside com o menu de telas.
    await expect(page.locator('aside nav')).toHaveCount(0);

    // Cada tela do menu abre na mesma moldura, acesa no menu, sem lateral.
    for (const tela of TELAS_DA_EQUIPE) {
      await irPara(page, tela);
      await expect(menuDoTopo(page).getByRole('button', { name: tela })).toHaveAttribute('aria-current', 'page');
      await expect(menuDoTopo(page).locator('[aria-current]')).toHaveCount(1);
      await expect(page.locator('aside nav')).toHaveCount(0);
    }

    await botaoDaConta(page).click();
    await expect(menuDaConta(page)).toBeVisible();
    await expect(menuDaConta(page).getByText('Telas antigas')).toHaveCount(0);
    for (const antiga of ['Caixa de Entrada', 'Gestão de OS', 'Hoje']) {
      await expect(page.getByRole('button', { name: antiga, exact: true })).toHaveCount(0);
    }
  });

  test('o Admin vê as telas da equipe, com a atual marcada, e a lateral sai', async ({ page }) => {
    await abrirGestao(page, adminEmail);

    const itens = menuDoTopo(page).getByRole('button');
    await expect(itens).toHaveText(TELAS_DA_EQUIPE);
    await expect(menuDoTopo(page).getByRole('button', { name: 'Gestão' })).toHaveAttribute('aria-current', 'page');
    await expect(menuDoTopo(page).locator('[aria-current]')).toHaveCount(1);
    await expect(page.locator('aside')).toHaveCount(0);
    // Sem o sino: cortado por medição (ADR-037).
    await expect(page.getByTitle('Notificações', { exact: true })).toHaveCount(0);

    await menuDoTopo(page).getByRole('button', { name: 'Terceiros' }).click();
    await expect(page.getByRole('heading', { name: 'Terceiros', exact: true })).toBeVisible();
    await expect(menuDoTopo(page).getByRole('button', { name: 'Terceiros' })).toHaveAttribute('aria-current', 'page');
    await expect(menuDoTopo(page).getByRole('button', { name: 'Gestão' })).not.toHaveAttribute('aria-current', 'page');

    // Configurações também é da moldura (F3.8): a lateral não volta.
    await menuDoTopo(page).getByRole('button', { name: 'Configurações' }).click();
    await expect(page.getByRole('heading', { name: 'Configurações', exact: true, level: 1 })).toBeVisible();
    await expect(menuDoTopo(page).getByRole('button', { name: 'Configurações' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('aside nav')).toHaveCount(0);
  });

  // Pedido do dono (17/12): clicar no logo leva à tela de entrada.
  test('o logo leva ao Início de qualquer tela', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    for (const tela of ['Gestão', 'Configurações']) {
      await irPara(page, tela);
      await page.getByRole('button', { name: 'Serv3: ir para o Início' }).click();
      await expect(page.getByRole('heading', { name: 'Início', exact: true, level: 1 }), `de ${tela}`).toBeVisible({ timeout: 20000 });
      await expect(menuDoTopo(page).getByRole('button', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
    }
  });

  test('o tema alterna entre Claro e Escuro num clique', async ({ page }) => {
    await abrirGestao(page, adminEmail);
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'official');

    await page.getByRole('button', { name: 'Escuro', exact: true }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Claro', exact: true }).click();
    await expect(html).toHaveAttribute('data-theme', 'official');
  });

  test('o menu da conta mostra o papel, fecha com Esc e clique fora, e o Sair sai', async ({ page }) => {
    await abrirGestao(page, adminEmail);
    const conta = botaoDaConta(page);
    await expect(conta).toHaveAttribute('aria-expanded', 'false');

    await conta.click();
    await expect(conta).toHaveAttribute('aria-expanded', 'true');
    await expect(menuDaConta(page).getByText('Admin', { exact: true })).toBeVisible();
    // A Auditoria saiu daqui (virou aba de Configurações, F3.8), e as "Telas antigas" na virada (F3.12).
    await expect(menuDaConta(page).getByRole('button')).toHaveText([/^Novidades/, 'Sair']);

    await page.keyboard.press('Escape');
    await expect(conta).toHaveAttribute('aria-expanded', 'false');
    await expect(conta).toBeFocused();
    await expect(page.getByRole('button', { name: 'Sair', exact: true })).toHaveCount(0);

    await conta.click();
    // Clique fora, num lugar inerte (a marca), para não abrir nada por baixo.
    await page.getByRole('img', { name: 'Serv3, Grupo Christus' }).click();
    await expect(conta).toHaveAttribute('aria-expanded', 'false');

    await conta.click();
    await page.getByRole('button', { name: 'Sair', exact: true }).click();
    await expect(page.getByLabel('E-mail institucional')).toBeVisible({ timeout: 20000 });
    await page.reload();
    await expect(page.getByLabel('E-mail institucional')).toBeVisible({ timeout: 20000 });
  });

  test('o Gestor entra no Início e tem o menu da equipe, sem telas antigas', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(menuDoTopo(page).getByRole('button')).toHaveText(TELAS_DA_EQUIPE);
    await botaoDaConta(page).click();
    await expect(menuDaConta(page).getByText('Gestor', { exact: true })).toBeVisible();
    await expect(menuDaConta(page).getByText('Telas antigas')).toHaveCount(0);
  });

  test('a busca da Gestão mora no topo: Ctrl K foca, Enter abre a primeira OS', async ({ page }) => {
    await abrirGestao(page, adminEmail);
    const linhas = page.locator('table tbody tr[data-os]');
    await expect.poll(() => linhas.count()).toBeGreaterThan(1);
    const id = (await linhas.nth(1).getAttribute('data-os'))!;

    await page.keyboard.press('Control+k');
    const busca = page.getByRole('banner').getByRole('searchbox', { name: /^Buscar em todas as OS/ });
    await expect(busca).toBeFocused();
    await page.keyboard.type(id);
    await expect(page.getByText(`Buscando “${id}”`)).toBeVisible();
    // O Enter abre a PRIMEIRA linha do resultado, como antes da mudança para o topo.
    const primeira = (await linhas.first().getAttribute('data-os'))!;
    expect(primeira).toContain(id);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${primeira}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${primeira}` })).toBeVisible();
  });

  /** ⚠️ O Esc do menu da conta é dele: não pode fechar também a OS aberta por baixo. */
  test('Esc com o menu da conta aberto fecha só o menu, não a OS aberta', async ({ page }) => {
    await abrirGestao(page, adminEmail);
    const linhas = page.locator('table tbody tr[data-os]');
    await expect.poll(() => linhas.count()).toBeGreaterThan(0);
    const id = (await linhas.first().getAttribute('data-os'))!;
    await linhas.first().getByRole('button').first().click();
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();

    await botaoDaConta(page).click();
    await page.keyboard.press('Escape');
    await expect(botaoDaConta(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();
  });

  test('a busca do Terceiros também sobe para o topo', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    await irPara(page, 'Terceiros');
    await expect(page.getByRole('heading', { name: 'Terceiros', exact: true })).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(
      page.getByRole('banner').getByRole('searchbox', { name: 'Buscar terceiro por nome, e-mail ou telefone' })
    ).toBeFocused();
  });
});
