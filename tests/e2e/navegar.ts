import type { Page } from '@playwright/test';

/**
 * ANDAR PELO APP COM AS DUAS MOLDURAS (F3.1 até a virada, F3.12).
 *
 * As telas remodeladas (Gestão, Terceiros) usam a barra do topo; as antigas, a lateral de
 * ícones. Cada uma oferece um caminho diferente para a mesma tela:
 *   · lateral: o ícone, achado pelo `title`;
 *   · topo: o item do menu "Telas", pelo texto;
 *   · topo, tela antiga sem lugar no menu (Caixa, Gestão de OS, Hoje, Auditoria): o menu
 *     da conta, seção "Telas antigas".
 * O auxiliar usa o caminho que a tela atual tem, como a pessoa faria.
 */
export const menuDoTopo = (page: Page) => page.getByRole('navigation', { name: 'Telas' });
export const botaoDaConta = (page: Page) => page.getByRole('button', { name: /, menu da conta$/ });
export const telasAntigas = (page: Page) => page.getByRole('list', { name: 'Telas antigas' });

export async function irPara(page: Page, tela: string) {
  // ⚠️ ESPERA UMA DAS BARRAS ANTES DE CONTAR (achado A1 do `auditor`, 11/12). `count()` não
  // espera: num recarregamento (o `__chunkFix` de `App.tsx`, comum com o servidor frio) não
  // há barra nenhuma naquele instante, e o auxiliar caía nas "Telas antigas" procurando
  // uma tela que está no topo, até estourar os 3 min do teste.
  await page.locator('aside nav, nav[aria-label="Telas"]').first().waitFor();
  const lateral = page.locator('aside nav').getByTitle(tela, { exact: true });
  if (await lateral.count()) return lateral.click();
  const topo = menuDoTopo(page).getByRole('button', { name: tela, exact: true });
  if (await topo.count()) return topo.click();
  await botaoDaConta(page).click();
  await page.getByRole('group', { name: 'Conta' }).waitFor();
  const antiga =telasAntigas(page).getByRole('button', { name: tela, exact: true });
  if (!(await antiga.count())) throw new Error(`"${tela}" não está na lateral, no topo nem nas "Telas antigas".`);
  await antiga.click();
}

/**
 * As telas que o papel logado alcança, lidas nas DUAS molduras: os ícones da lateral, o
 * menu do topo e as "Telas antigas" do menu da conta. Para ler o topo, abre a Gestão.
 * Deixa a página numa tela com a barra do topo.
 */
export async function descobrirTelas(page: Page): Promise<string[]> {
  const daLateral = await page
    .locator('aside nav button[title]')
    .evaluateAll(botoes => botoes.map(b => b.getAttribute('title') || '').filter(Boolean));
  if ((await menuDoTopo(page).count()) === 0) await irPara(page, 'Gestão');
  const doTopo = await menuDoTopo(page).getByRole('button').allInnerTexts();
  await botaoDaConta(page).click();
  const antigas = await telasAntigas(page).getByRole('button').allInnerTexts();
  await page.keyboard.press('Escape');
  return [...new Set([...daLateral, ...doTopo, ...antigas].map(t => t.trim()).filter(Boolean))];
}
