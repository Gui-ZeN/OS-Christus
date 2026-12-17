import type { Page } from '@playwright/test';

/**
 * ANDAR PELO APP PELO MENU DO TOPO (desde a virada, F3.12).
 *
 * Até a virada havia duas molduras (a lateral de ícones e a barra do topo) e um menu
 * "Telas antigas" na conta; o auxiliar escolhia o caminho de cada uma. Agora toda tela usa
 * a barra do topo, e cada tela do papel é um item do menu "Telas", achado pelo nome.
 */
export const menuDoTopo = (page: Page) => page.getByRole('navigation', { name: 'Telas' });
export const botaoDaConta = (page: Page) => page.getByRole('button', { name: /, menu da conta$/ });

export async function irPara(page: Page, tela: string) {
  // ⚠️ ESPERA A BARRA ANTES DE PROCURAR (achado A1 do `auditor`, 11/12): num recarregamento
  // (o `__chunkFix` de `App.tsx`, comum com o servidor frio) não há barra naquele instante.
  await menuDoTopo(page).waitFor();
  const item = menuDoTopo(page).getByRole('button', { name: tela, exact: true });
  if (!(await item.count())) throw new Error(`"${tela}" não está no menu do topo.`);
  await item.click();
}

/** As telas que o papel logado alcança: os itens do menu do topo, na ordem. */
export async function descobrirTelas(page: Page): Promise<string[]> {
  await menuDoTopo(page).waitFor();
  const doTopo = await menuDoTopo(page).getByRole('button').evaluateAll(botoes =>
    // O nome acessível (o `aria-label` da Triagem com número) e não o texto, que soma o contador.
    botoes.map(b => b.getAttribute('aria-label') || b.textContent || '')
  );
  return [...new Set(doTopo.map(t => t.trim()).filter(Boolean))];
}
