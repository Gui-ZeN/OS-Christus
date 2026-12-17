import { expect, test, type Page } from '@playwright/test';
import { LEVA, PREFIXO_DAS_NOVIDADES } from '../src/novidades/memoria';
import { loginWithPassword } from './e2e/login';
import { botaoDaConta, irPara, menuDoTopo } from './e2e/navegar';

/**
 * AS NOVIDADES POR TELA (F3.12, a virada). Protótipo aprovado: `.impeccable/prototipo/novidades.html`.
 *
 * Um quadro curto na 1ª visita a cada tela do papel, depois que ela carregou. Pular, Esc e
 * o X contam como visto; "Não mostrar de novo" desliga todos; o menu do nome › Novidades
 * lista, reabre e religa. Não abre em link direto (`?os=`). O "já vi" é do navegador, por
 * pessoa (`serv3-novidades:<e-mail>`).
 *
 * ⚠️ ESTE É O ÚNICO SPEC QUE ENTRA SEM DESLIGAR AS NOVIDADES (`novidades: true`): o
 * `loginWithPassword` as desliga para todos os outros, senão o quadro cobriria a tela deles.
 *
 * ⚠️ LIGAR NA SUB-FATIA (e): o quadro só existe com `<Novidades>` montado no App e cada
 * tela chamando `useNovidadesDaTela`. Até lá o spec fica marcado; vire `LIGADO` para true.
 */
const LIGADO = true;

const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const gestorEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const quadro = (page: Page, nome: string) => page.getByRole('dialog', { name: nome });
const qualquerQuadro = (page: Page) => page.getByRole('dialog', { name: /^O que mudou/ });
const indice = (page: Page) => page.getByRole('dialog', { name: 'Novidades da atualização' });
const aviso = (page: Page) => page.getByRole('status').filter({ hasText: 'seu nome › Novidades' });

/**
 * ⚠️ DESDE A VIRADA A EQUIPE ENTRA NO INÍCIO, e o quadro dele (a visão geral) abre no login,
 * por cima de tudo. Os casos que são sobre OUTRA tela entram com o Início já visto
 * (`inicioVisto`), gravado só se a pessoa ainda não tiver memória: um recarregar no meio do
 * teste não apaga o que ele gravou. O caso do Início em si entra sem isso.
 */
async function entrar(page: Page, email: string, { inicioVisto = email !== usuarioEmail } = {}) {
  if (inicioVisto) {
    await page.addInitScript(
      ({ chave, valor }) => {
        if (!window.localStorage.getItem(chave)) window.localStorage.setItem(chave, valor);
      },
      {
        chave: `${PREFIXO_DAS_NOVIDADES}${email.toLowerCase()}`,
        valor: JSON.stringify({ leva: LEVA, vistas: { inicio: '2026-12-16T08:00' }, desligadas: false }),
      }
    );
  }
  await loginWithPassword(page, email, email === usuarioEmail ? process.env.E2E_TERRITORY_USER_PASSWORD || password : password, {
    novidades: true,
  });
}

/** O que está guardado no navegador para a pessoa. */
const guardado = (page: Page, email: string) =>
  page.evaluate(chave => JSON.parse(window.localStorage.getItem(chave) || 'null'), `serv3-novidades:${email.toLowerCase()}`);

/** A Gestão carregou a lista: daí em diante o quadro, se fosse abrir, já teria aberto. */
async function gestaoCarregada(page: Page) {
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
  await expect.poll(() => page.locator('table tbody tr[data-os]').count(), { timeout: 20000 }).toBeGreaterThan(0);
}

/**
 * Ausência é a parte frágil de qualquer E2E: espera a tela pronta e mais um respiro, e
 * confere de novo. O quadro abre no efeito logo depois do "pronta", bem antes disto.
 */
async function semQuadro(page: Page) {
  await page.waitForTimeout(800);
  await expect(qualquerQuadro(page)).toHaveCount(0);
}

test.describe('Novidades por tela', () => {
  test.fixme(!LIGADO, 'Liga na sub-fatia (e), com o <Novidades> montado no App e o gancho nas telas.');

  test('1ª visita abre depois de carregar; setas trocam o passo; Pular conta como visto e não volta ao recarregar', async ({ page }) => {
    await entrar(page, gestorEmail);
    await irPara(page, 'Gestão');

    const q = quadro(page, 'O que mudou na Gestão');
    await expect(q).toBeVisible({ timeout: 20000 });
    await expect(q).toContainText('Passo 1 de 4');
    // O foco começa na ação principal, não no X.
    await expect(q.getByRole('button', { name: 'Próximo' })).toBeFocused();
    await expect(q.getByRole('button', { name: 'Voltar' })).toHaveCount(0);

    await page.keyboard.press('ArrowRight');
    await expect(q).toContainText('Passo 2 de 4');
    await expect(q.getByRole('heading', { name: 'Placas no lugar dos filtros' })).toBeVisible();
    // O passo novo é anunciado ao leitor de tela.
    await expect(q.locator('[aria-live="polite"]')).toHaveText('Passo 2 de 4: Placas no lugar dos filtros');
    await page.keyboard.press('ArrowLeft');
    await expect(q).toContainText('Passo 1 de 4');
    // O Voltar sumiu com o foco nele? O foco não cai no body: volta ao Próximo.
    await q.getByRole('button', { name: 'Próximo' }).click();
    await q.getByRole('button', { name: 'Voltar' }).click();
    await expect(q.getByRole('button', { name: 'Próximo' })).toBeFocused();

    await q.getByRole('button', { name: 'Pular' }).click();
    await expect(qualquerQuadro(page)).toHaveCount(0);
    await expect(aviso(page)).toHaveText('Para rever depois: seu nome › Novidades.');
    const memoria = await guardado(page, gestorEmail);
    expect(memoria).toMatchObject({ leva: '2026-12-virada', desligadas: false });
    expect(memoria.vistas.gestao).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    await page.reload();
    await gestaoCarregada(page);
    await semQuadro(page);

    // Controle positivo: o mecanismo segue vivo depois do recarregar; só a Gestão foi vista.
    await menuDoTopo(page).getByRole('button', { name: 'Terceiros', exact: true }).click();
    await expect(quadro(page, 'O que mudou em Terceiros')).toBeVisible({ timeout: 20000 });
  });

  test('Esc conta como visto, o Tab dá a volta dentro do quadro e o foco volta a quem abriu', async ({ page }) => {
    await entrar(page, gestorEmail);
    await irPara(page, 'Gestão');
    await quadro(page, 'O que mudou na Gestão').getByRole('button', { name: 'Pular' }).click();

    const terceiros = menuDoTopo(page).getByRole('button', { name: 'Terceiros', exact: true });
    await terceiros.click();
    const q = quadro(page, 'O que mudou em Terceiros');
    await expect(q).toBeVisible({ timeout: 20000 });

    // Tab dá a volta: do último controle volta ao primeiro, sem sair do quadro.
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await q.evaluate(d => d.contains(document.activeElement))).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(q).toHaveCount(0);
    await expect(terceiros).toBeFocused();
    expect((await guardado(page, gestorEmail)).vistas.terceiros).toBeTruthy();
    await expect(aviso(page)).toHaveText('Para rever depois: seu nome › Novidades.');
  });

  test('outra pessoa no mesmo navegador tem o seu "já vi"', async ({ page }) => {
    await entrar(page, gestorEmail);
    await irPara(page, 'Gestão');
    await quadro(page, 'O que mudou na Gestão').getByRole('button', { name: 'Pular' }).click();

    await botaoDaConta(page).click();
    await page.getByRole('group', { name: 'Conta' }).getByRole('button', { name: 'Sair', exact: true }).click();
    await expect(page.getByLabel('E-mail institucional')).toBeVisible({ timeout: 20000 });

    await entrar(page, adminEmail);
    await irPara(page, 'Gestão');
    await expect(quadro(page, 'O que mudou na Gestão')).toBeVisible({ timeout: 20000 });
    expect((await guardado(page, gestorEmail)).vistas.gestao).toBeTruthy();
    expect((await guardado(page, adminEmail)).vistas.gestao).toBeUndefined();
  });

  test('"Não mostrar de novo" desliga todos; o menu do nome lista, reabre e religa', async ({ page }) => {
    await entrar(page, gestorEmail);
    await irPara(page, 'Gestão');
    await quadro(page, 'O que mudou na Gestão').getByRole('button', { name: 'Não mostrar de novo' }).click();
    await expect(qualquerQuadro(page)).toHaveCount(0);
    await expect(aviso(page)).toHaveText('Novidades desligadas. Para rever ou religar: seu nome › Novidades.');
    expect(await guardado(page, gestorEmail)).toMatchObject({ desligadas: true });

    await menuDoTopo(page).getByRole('button', { name: 'Terceiros', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Terceiros', exact: true })).toBeVisible();
    await semQuadro(page);

    // O índice: as 8 telas do Gestor, a Gestão vista com data e hora, o resto não.
    await botaoDaConta(page).click();
    await page.getByRole('group', { name: 'Conta' }).getByRole('button', { name: /^Novidades/ }).click();
    const ind = indice(page);
    await expect(ind).toBeVisible();
    const telas = ind.getByRole('list').first().getByRole('button');
    await expect(telas).toHaveCount(8);
    await expect(telas.first()).toBeFocused();
    await expect(ind.getByRole('button', { name: /^Gestão visto em \d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}/ })).toBeVisible();
    await expect(ind.getByRole('button', { name: /^Terceiros ainda não visto/ })).toBeVisible();
    const mostrar = ind.getByRole('checkbox', { name: /Mostrar o quadro na primeira vez/ });
    await expect(mostrar).not.toBeChecked();

    // Reabre um quadro pelo índice; ao fechar, o foco volta ao nome.
    await ind.getByRole('button', { name: /^Terceiros/ }).click();
    const q = quadro(page, 'O que mudou em Terceiros');
    await expect(q).toBeVisible();
    await q.getByRole('button', { name: 'Próximo' }).click();
    await q.getByRole('button', { name: 'Entendi' }).click();
    await expect(q).toHaveCount(0);
    await expect(botaoDaConta(page)).toBeFocused();
    // Ver pelo índice também conta como visto; ninguém é avisado de "onde rever" (já estava lá).
    expect((await guardado(page, gestorEmail)).vistas.terceiros).toBeTruthy();

    // Religar: a próxima tela ainda não vista volta a abrir sozinha.
    await botaoDaConta(page).click();
    await page.getByRole('group', { name: 'Conta' }).getByRole('button', { name: /^Novidades/ }).click();
    await indice(page).getByRole('checkbox', { name: /Mostrar o quadro na primeira vez/ }).check();
    await expect(indice(page).getByRole('status')).toHaveText('Quadros religados: aparecem nas telas que você ainda não viu.');
    await indice(page).getByRole('button', { name: 'Fechar', exact: true }).click();
    expect(await guardado(page, gestorEmail)).toMatchObject({ desligadas: false });

    await menuDoTopo(page).getByRole('button', { name: 'Catálogo', exact: true }).click();
    await expect(quadro(page, 'O que mudou no Catálogo')).toBeVisible({ timeout: 20000 });
  });

  test('link direto (?os=) não abre o quadro; na próxima visita, abre', async ({ page }) => {
    await entrar(page, adminEmail);
    await page.goto('/?view=gestao&os=OS-0002');
    await gestaoCarregada(page);
    await expect(page).toHaveURL(/os=OS-0002/);
    await semQuadro(page);
    expect((await guardado(page, adminEmail)).vistas.gestao).toBeUndefined();

    await page.goto('/?view=gestao');
    await gestaoCarregada(page);
    await expect(quadro(page, 'O que mudou na Gestão')).toBeVisible({ timeout: 20000 });
  });

  test('a equipe entra no Início, e a entrada abre com a visão geral da virada', async ({ page }) => {
    await entrar(page, gestorEmail, { inicioVisto: false });
    const q = quadro(page, 'O que mudou no Serv3');
    await expect(q).toBeVisible({ timeout: 20000 });
    await expect(q.getByRole('heading', { name: 'As telas agora ficam no alto' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(q).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible();
    expect((await guardado(page, gestorEmail)).vistas.inicio).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    await botaoDaConta(page).click();
    await page.getByRole('group', { name: 'Conta' }).getByRole('button', { name: /^Novidades 1 de 8 vistas/ }).click();
    await expect(indice(page).getByRole('list').first().getByRole('button')).toHaveCount(8);
  });

  test('o Usuario tem 2 telas: a entrada abre com a visão geral', async ({ page }) => {
    await entrar(page, usuarioEmail);
    const q = quadro(page, 'O que mudou no Serv3');
    await expect(q).toBeVisible({ timeout: 20000 });
    await expect(q).toContainText('Passo 1 de 3');
    await page.keyboard.press('Escape');
    await expect(q).toHaveCount(0);

    await botaoDaConta(page).click();
    await page.getByRole('group', { name: 'Conta' }).getByRole('button', { name: /^Novidades 1 de 2 vistas/ }).click();
    await expect(indice(page).getByRole('list').first().getByRole('button')).toHaveCount(2);
  });
});
