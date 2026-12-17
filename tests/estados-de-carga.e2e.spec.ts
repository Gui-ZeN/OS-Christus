import { expect, test } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { irPara } from './e2e/navegar';

/**
 * A TELA NÃO PODE AFIRMAR O QUE AINDA NÃO SABE.
 *
 * Irmão do `ui-truthfulness`, que cobre o outro lado da mesma regra: lá, a interface
 * não pode declarar SUCESSO antes do servidor confirmar. Aqui, ela não pode declarar
 * AUSÊNCIA antes de ter carregado.
 *
 * As duas mentiras têm o mesmo formato e consequências opostas: uma faz a pessoa
 * achar que fez algo que não foi feito; a outra faz achar que não há trabalho
 * quando há. Nesta operação, "nenhuma OS" é uma frase cara — a gestora fecha a tela
 * e vai fazer outra coisa.
 *
 * Três estados que precisam ser DISTINGUÍVEIS entre si:
 *   · carregando  — ainda não sabemos
 *   · falhou      — não conseguimos saber, e aqui está a saída
 *   · vazio       — sabemos, e não há nada
 *
 * Antes deste teste, "carregando" e "vazio" eram a MESMA tela.
 *
 * F3.12 (g1): os casos eram da Gestão antiga e da Caixa, que saem na virada; agora medem a
 * Gestão. As frases mudaram com a tela ("As OS não carregaram." no lugar de "Nenhuma OS
 * carregada"; as placas sem número no lugar do "— OS"), e o que cada caso cobra é o mesmo.
 */

const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

/** A rota que alimenta as listas de OS — a que importa nos três estados. */
const ROTA_TICKETS = '**/api/tickets**';

test.describe('os três estados são distinguíveis', () => {
  test('CARREGANDO não pode parecer vazio', async ({ page }) => {
    /**
     * O defeito que este teste trava: a tela mostrava "Nenhuma OS carregada." desde
     * o primeiro instante, sem spinner, sem `role="status"`, sem `aria-busy` —
     * medido, era zero de cada. Numa sede com link ruim, a gestora via por segundos
     * uma tela idêntica a "não há trabalho".
     *
     * `ticketsLoading` já existia no contexto; as telas é que não consultavam.
     */
    await page.route(ROTA_TICKETS, async rota => {
      await new Promise(r => setTimeout(r, 6000));
      await rota.continue();
    });

    await loginWithPassword(page, loginEmail, loginPassword);
    await irPara(page, 'Gestão');

    /**
     * ⚠️ ESPERAR A VIEW MONTAR ANTES DE AFIRMAR — senão o teste é vácuo.
     *
     * São DOIS carregamentos em sequência, e só o segundo interessa:
     *   1. o app troca de tela e mostra um "Carregando..." global (chunk da view);
     *   2. a view monta com a lista VAZIA enquanto o fetch ainda está no ar.
     *
     * A mentira mora no passo 2. A primeira versão deste teste afirmava no passo 1 e
     * casava com o "Carregando..." global — passava com o conserto revertido.
     * Descoberto revertendo o conserto de propósito e vendo o verde continuar.
     *
     * A barra de filtros só existe depois que a view montou: é a âncora do passo 2.
     */
    const conteudo = page.locator('main');
    await expect(page.getByRole('toolbar', { name: 'Filtrar a lista de OS' })).toBeVisible({ timeout: 15000 });

    await expect(
      conteudo,
      'a view montou com a lista vazia e o fetch ainda no ar: precisa dizer que está carregando'
    ).toContainText('Carregando as OS');
    await expect(
      conteudo,
      'enquanto carrega, a tela não pode afirmar que não há OS'
    ).not.toContainText(/Nenhuma OS/i);
  });

  test('FALHOU precisa aparecer, e com caminho de saída', async ({ page }) => {
    // Falha silenciosa é a pior das três: a tela fica igual a "não há nada", e a
    // pessoa não tem o que fazer a respeito porque nem sabe que houve problema.
    await page.route(ROTA_TICKETS, rota =>
      rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' })
    );

    await loginWithPassword(page, loginEmail, loginPassword);
    await irPara(page, 'Gestão');

    await expect(page.getByText(/não foi possível atualizar os tickets/i)).toBeVisible({
      timeout: 15000,
    });
    // O botão é o que separa "avisar" de "só reclamar": sem ele, a única saída da
    // pessoa é recarregar a página inteira e perder o que estava fazendo.
    await expect(page.getByRole('button', { name: /tentar novamente/i })).toBeVisible();
  });

  test('o vazio de falha diz que não carregou, não que não há OS', async ({ page }) => {
    /**
     * Uma palavra, e ela é a diferença entre verdade e mentira.
     *
     * "Nenhuma OS CARREGADA" fala do que o sistema conseguiu buscar. "Nenhuma OS
     * encontrada" afirmaria que não existem — e com a API fora, o sistema não sabe
     * disso. Alguém escolheu essa palavra com cuidado; sem teste, é o tipo de coisa
     * que a próxima passada de copy "melhora" para pior.
     */
    await page.route(ROTA_TICKETS, rota =>
      rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' })
    );

    await loginWithPassword(page, loginEmail, loginPassword);
    await irPara(page, 'Gestão');

    const conteudo = page.locator('main');
    await expect(conteudo).toContainText('As OS não carregaram.', { timeout: 15000 });
    await expect(conteudo).not.toContainText(/nenhuma OS/i);
    await expect(conteudo).not.toContainText(/não há OS/i);
  });
});

test('“Tentar novamente” recupera de verdade', async ({ page }) => {
  // Botão que não funciona é pior que botão ausente: a pessoa clica, nada muda, e
  // conclui que o sistema está quebrado de vez.
  let derrubar = true;
  await page.route(ROTA_TICKETS, async rota => {
    if (derrubar) {
      await rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' });
      return;
    }
    await rota.continue();
  });

  await loginWithPassword(page, loginEmail, loginPassword);
  await irPara(page, 'Gestão');

  const aviso = page.getByText(/não foi possível atualizar os tickets/i);
  await expect(aviso).toBeVisible({ timeout: 15000 });

  derrubar = false;
  await page.getByRole('button', { name: /tentar novamente/i }).click();

  await expect(aviso, 'com a API de volta, o aviso tem que sair').toBeHidden({ timeout: 15000 });
  await expect(page.locator('main')).not.toContainText('As OS não carregaram');
  await expect.poll(() => page.locator('table tbody tr[data-os]').count(), { timeout: 15000 }).toBeGreaterThan(0);
});

test('o contador não inventa um número que não conhece', async ({ page }) => {
  /**
   * Número é afirmação, e é o que se lê de relance. Com a API fora, o cabeçalho
   * exibia "0 OS" — e não são zero, é que não sabemos. O aviso ao lado salva quem
   * para para ler; o contador é lido sem parar.
   *
   * ⚠️ SÃO DOIS os motivos para não saber, e o segundo escapou na primeira tentativa
   * de conserto: carregando E falhou. Com a API fora, `ticketsLoading` já voltou a
   * `false` — cobrir só o carregamento deixava o "0 OS" de pé exatamente no caso que
   * motivou a mudança. Este teste era a caracterização do defeito e virou a prova do
   * conserto; foi ele que denunciou a meia-correção, ao continuar passando.
   */
  await page.route(ROTA_TICKETS, rota =>
    rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' })
  );

  await loginWithPassword(page, loginEmail, loginPassword);
  await irPara(page, 'Gestão');

  await expect(page.getByText(/não foi possível atualizar os tickets/i)).toBeVisible({
    timeout: 15000,
  });

  // Na Gestão o número mora nas placas: com a lista sem carregar, elas ficam sem número
  // (e desligadas), em vez de "0".
  const placas = page.getByRole('toolbar', { name: 'Filtrar a lista de OS' }).getByRole('button');
  const todas = placas.filter({ hasText: /^Todas/ });
  await expect(todas).toBeDisabled();
  await expect(todas).toHaveText(/^Todas$/);
  const textos = await placas.allInnerTexts();
  expect(textos.length, 'a barra de placas montou').toBeGreaterThan(3);
  for (const texto of textos) expect(texto, 'zero é uma afirmação, e o sistema não sabe').not.toMatch(/\d/);
  await expect(page.locator('main')).not.toContainText(/\b0 OS\b/);
});

test('a Gestão não culpa a permissão de quem está esperando', async ({ page }) => {
  /**
   * O PIOR DOS VAZIOS, e o motivo de este teste existir.
   *
   * Enquanto o fetch estava no ar, a Caixa não dizia apenas "não há nada" — dizia
   * POR QUÊ, e a razão era falsa: "este usuário não possui OS visíveis com as
   * permissões atuais de região e sede".
   *
   * Uma gestora com acesso correto lia que o acesso dela estava errado, e ia pedir o
   * que já tinha. Explicação específica e errada é pior que nenhuma explicação: manda
   * a pessoa resolver um problema que não existe.
   *
   * F3.12 (g1): era a Caixa. Na Gestão a explicação do vazio é o território ("Nenhuma OS no
   * seu território."): é ela que não pode aparecer enquanto a lista carrega.
   */
  await page.route(ROTA_TICKETS, async rota => {
    await new Promise(r => setTimeout(r, 6000));
    await rota.continue();
  });

  await loginWithPassword(page, loginEmail, loginPassword);
  await irPara(page, 'Gestão');

  const conteudo = page.locator('main');
  await expect(conteudo).toContainText(/carregando as OS/i, { timeout: 15000 });
  await expect(
    conteudo,
    'enquanto carrega, a tela não pode culpar a permissão de quem está esperando'
  ).not.toContainText(/permiss|território/i);
});
