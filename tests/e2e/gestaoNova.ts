import { expect, type Page } from '@playwright/test';

/**
 * A OS NA GESTÃO NOVA, para os specs que vieram da Caixa e da Gestão antiga (F3.12, g1).
 * Os mesmos seletores de `gestao-nova`: o painel é a região "OS <id>", o compositor é o
 * `#compositor-da-os-texto` dele.
 */
export const painelDe = (page: Page, id: string) => page.getByRole('region', { name: `OS ${id}` });
export const campoDoCompositor = (page: Page, id: string) => painelDe(page, id).locator('#compositor-da-os-texto');

/** Abre a OS pelo link da Gestão (`?view=gestao&os=`), com a sessão já aberta. */
export async function abrirNaGestao(page: Page, id: string) {
  await page.goto(`/?view=gestao&os=${id}`);
  const painel = painelDe(page, id);
  await expect(painel.getByRole('heading', { name: id, level: 2 })).toBeVisible({ timeout: 20000 });
  return painel;
}

/** O rádio fica escondido e a placa é o rótulo: clica-se nela, como a pessoa faz. */
export async function escolherModo(page: Page, id: string, modo: 'Nota interna' | 'Solicitante') {
  await painelDe(page, id).locator('label').filter({ has: page.getByRole('radio', { name: modo }) }).click();
  await expect(painelDe(page, id).getByRole('radio', { name: modo })).toBeChecked();
}

/** O "Editar OS" do painel, com os cadastros carregados (sem o diretório, o Salvar trava). */
export async function abrirEditar(page: Page, id: string, { esperarDiretorio = true } = {}) {
  await painelDe(page, id).getByRole('button', { name: 'Editar', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: 'Editar OS' });
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByText('Carregando equipes, terceiros e catálogo…')).toHaveCount(0, { timeout: 15000 });
  if (esperarDiretorio) await expect(dialogo.getByLabel('Equipe responsável')).toBeEnabled();
  return dialogo;
}
