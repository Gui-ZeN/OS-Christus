import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { irPara } from './e2e/navegar';
import { ehPdf, textoDoPdf } from './pdfTexto';

const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

/**
 * A FILA FILTRADA EM PDF, PELA TELA DE GESTÃO.
 *
 * ⚠️ ESTE TESTE ABRE O ARQUIVO, pelo mesmo motivo do irmão dele (`exportar-pdf-da-os`):
 * conferir que o download disparou, ou que o corpo veio com `application/pdf`, afirma
 * sobre o TRANSPORTE — e o defeito desta família é o transporte funcionando com o
 * conteúdo vazio. PDF em branco baixa igual a PDF certo.
 *
 * ⚠️ E CONFERE O RECORTE, não só as linhas. O risco deste documento não é sair
 * errado, é sair certo e ser LIDO errado: "3 OS" num e-mail se lê como "existem 3
 * OS". Se o cabeçalho perder os filtros, a tabela continua correta e o papel passa a
 * mentir — por isso o filtro é asserção, e não detalhe de layout.
 *
 * F3.12 (g1): era a Gestão antiga ("Lista em PDF"); agora é o "PDF da lista" da Gestão. O
 * servidor (`api/_lib/listaPdf.js`) e o arquivo são os mesmos: o título do papel continua
 * o da tela antiga (é o cabeçalho do PDF, não a tela).
 */
const TITULO_DO_PAPEL = 'Gestão de OS';
const linhasDaLista = (page: import('@playwright/test').Page) => page.locator('table tbody tr[data-os]');
const idsDaLista = (page: import('@playwright/test').Page) =>
  linhasDaLista(page).evaluateAll(trs => trs.map(tr => tr.getAttribute('data-os') || ''));

/** A Gestão, com a lista carregada. */
async function abrirGestao(page: import('@playwright/test').Page) {
  await irPara(page, 'Gestão');
  await expect.poll(() => linhasDaLista(page).count(), { timeout: 20000 }).toBeGreaterThan(0);
}
test.describe('exportar a lista da Gestão em PDF', () => {
  test.describe.configure({ mode: 'serial' });

  /**
   * ⚠️ O AVISO DE ERRO PRECISA APARECER NA FALHA DO TESTE.
   *
   * Sem isto, um erro do servidor vira "esperei 30s por um download" — a mensagem que
   * explicava tudo some antes de alguém ler. Falha muda tem que sair. (A Gestão antiga
   * avisava com `window.alert`; a Gestão avisa na tela, no `role="alert"`.)
   */
  async function baixarLista(page: import('@playwright/test').Page) {
    const lerAviso = async () => (await page.getByRole('alert').allInnerTexts()).join(' ').trim();
    const botao = page.getByRole('button', { name: 'PDF da lista' });
    await expect(botao).toBeEnabled();

    // A resposta ANTES do download, e separadas de propósito: se as duas esperas
    // fossem uma só, "o servidor recusou" e "o arquivo não desceu" dariam a mesma
    // falha — trinta segundos de silêncio — e seriam investigadas como a mesma coisa.
    const resposta = page.waitForResponse(r => r.url().includes('route=lista-pdf'));
    const baixando = page.waitForEvent('download');
    await botao.click();

    const r = await resposta.catch(() => null);
    if (!r) {
      const aviso = await lerAviso();
      throw new Error(aviso ? `a tela recusou: ${aviso}` : 'a tela não chegou a pedir o PDF');
    }
    expect(r.status(), 'resposta do servidor').toBe(200);

    const download = await baixando.catch(async () => {
      const aviso = await lerAviso();
      throw new Error(`o servidor respondeu ${r.status()}, mas nada foi baixado${aviso ? ` — ${aviso}` : ''}`);
    });
    return { download, pdf: readFileSync((await download.path())!) };
  }

  /**
   * Uma sede no filtro. ⚠️ Era um `<select>` até o 6ca71c9 (10/09), quando virou
   * `FiltroMultiplo`: o seletor antigo quebrou os dois primeiros testes, e ninguém viu
   * porque este spec não está na lista do `test:e2e:ci`. Na Gestão (F3.12) é o menu
   * "Sedes", também de múltipla escolha.
   */
  async function filtrarSede(page: import('@playwright/test').Page, sede: string) {
    await page.getByRole('button', { name: /^Sedes/ }).click();
    await page.getByRole('group', { name: 'Sedes' }).getByRole('checkbox', { name: new RegExp(`^${sede}\\b`) }).check();
    await page.getByRole('button', { name: /^Sedes/ }).click();
    await expect(page.getByRole('group', { name: 'Sedes' })).toHaveCount(0);
  }

  test('o arquivo traz as OS do recorte e diz de que recorte saiu', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    await abrirGestao(page);

    // Um filtro de verdade, como o da operação: uma sede.
    await filtrarSede(page, 'SUL3');
    const linhas = linhasDaLista(page);
    await expect.poll(() => linhas.count()).toBeGreaterThan(0);
    const esperadas = await linhas.count();

    const { download, pdf } = await baixarLista(page);
    expect(download.suggestedFilename()).toBe('gestao-de-os.pdf');
    expect(ehPdf(pdf)).toBe(true);

    const texto = textoDoPdf(pdf);
    expect(texto).toContain(TITULO_DO_PAPEL);
    // O RECORTE, escrito no papel — o que impede a leitura falsa.
    expect(texto).toContain('Sede: SUL3');
    expect(texto).toContain('Sem encerradas e canceladas');
    expect(texto).toContain(`${esperadas} de`);

    // E as OS que estão na tela, uma a uma — contagem certa com linha errada
    // continuaria passando se o teste olhasse só o número.
    // ⚠️ Um id por LINHA (o `data-os` de cada uma). Na Gestão antiga era `td:first-child`,
    // e não `locator('td').first()`: o segundo pega a primeira célula da TABELA inteira, e o
    // laço conferia uma OS achando que conferia todas.
    const ids = await idsDaLista(page);
    // ⚠️ Sem esta linha o laço abaixo é VÁCUO: lista vazia não itera, e um teste que
    // não roda nenhuma asserção passa. Já custou 28 verdes falsos neste projeto.
    expect(ids.length).toBe(esperadas);
    for (const id of ids) {
      expect(texto).toContain(id.trim());
    }
  });

  test('as OS de fora do recorte NÃO entram no arquivo', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    await abrirGestao(page);

    // Sem filtro, guarda uma OS de outra sede para cobrar a ausência dela depois.
    const forasteira = (await linhasDaLista(page).filter({ hasText: 'PQL3' }).first().getAttribute('data-os')) || '';
    expect(forasteira).toMatch(/^OS-\d+$/);

    await filtrarSede(page, 'SUL3');
    await expect.poll(() => linhasDaLista(page).count()).toBeGreaterThan(0);
    expect(await idsDaLista(page)).not.toContain(forasteira);

    const { pdf } = await baixarLista(page);
    expect(textoDoPdf(pdf)).not.toContain(forasteira);
  });

  test('o recorte de suspensas vai escrito no papel (antes saía "Sem filtros")', async ({ page }) => {
    // F2.1d: a tela não mandava `suspensas` e o servidor não o descrevia. A lista de
    // suspensas circulava como se fosse a fila completa.
    await loginWithPassword(page, adminEmail, password);
    await abrirGestao(page);
    await page.getByRole('toolbar', { name: 'Filtrar a lista de OS' }).getByRole('button', { name: /^Suspensas/ }).click();

    const { pdf } = await baixarLista(page);
    const texto = textoDoPdf(pdf);
    expect(texto).toContain('Somente suspensas');
    expect(texto).not.toContain('Sem filtros');
  });

  test('o Gestor exporta o que ele enxerga', async ({ page }) => {
    // O portão de território é do SERVIDOR: as linhas vêm do cliente, mas quais podem
    // sair no papel é decisão de `handleListaPdf`. Sem isto, bastaria forjar o corpo
    // do POST para imprimir a fila de outra sede.
    await loginWithPassword(page, managerEmail, password);
    await abrirGestao(page);

    const { pdf } = await baixarLista(page);
    expect(ehPdf(pdf)).toBe(true);
    expect(textoDoPdf(pdf)).toContain(TITULO_DO_PAPEL);
  });
});
