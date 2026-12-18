import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword, desligarNovidades } from './e2e/login';
import { irPara, menuDoTopo } from './e2e/navegar';

/**
 * O FINANCEIRO NA MOLDURA NOVA (F3.9, 12/2026), pelo protótipo aprovado em 15/12.
 *
 * O que o dono decidiu e estes testes cobram: a busca pelo NÚMERO acha a OS encerrada (e a
 * lista vazia oferece "Mostrar encerradas"); diferença acima do orçado vermelha e abaixo
 * neutra; "em N OS" sob as somas; o número da OS abre a Gestão; "Salvar e próxima"; J/K +
 * Enter; o PDF da nota arrastado na linha; os filtros lembrados entre visitas; e o
 * `ticketId` do link de pagamento, que não filtra mais nada.
 *
 * Gravar é conferido no DOCUMENTO da OS, não na tela (a tela diria "salvo" nos dois casos).
 * As OS nascem aqui e saem no fim; cada grupo tem um assunto próprio, e a busca isola o grupo.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS = {
  encerrada: 'OS-99801',
  acima: 'OS-99802',
  abaixo: 'OS-99803',
  seq1: 'OS-99804',
  seq2: 'OS-99805',
  soltar: 'OS-99806',
  jk1: 'OS-99807',
  jk2: 'OS-99808',
  // A diferença comparável conta só as concluídas (dono, 17/12): uma concluída e uma cancelada.
  difConcluida: 'OS-99821',
  difCancelada: 'OS-99822',
};

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  const nome = 'serv3-e2e-financeiro';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function semearOs(id: string, subject: string, extra: Record<string, unknown> = {}) {
  const agora = new Date();
  const ref = db().collection('tickets').doc(id);
  await db().recursiveDelete(ref);
  await ref.set({
    id,
    trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject,
    requester: 'Solicitante E2E',
    requesterEmail: 'solicitante@test.local',
    requesterCcEmails: [],
    type: 'Manutenção Predial Estrutural',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pql3',
    sede: 'PQL3',
    sector: 'Recepção',
    location: 'Sala 9',
    priority: 'Alta',
    status: 'Em andamento',
    assignedTeam: 'Construtora',
    assignedEmail: '',
    vendorIds: [],
    directorIds: [],
    directorEmails: [],
    waterIssue: false,
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    stageEnteredAt: agora,
    history: [{ id: `h-${id}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    ...extra,
  });
}
const lerOs = async (id: string) => (await db().collection('tickets').doc(id).get()).data() || {};

const linha = (page: Page, id: string) => page.locator(`tr[data-os="${id}"]`);
const busca = (page: Page) => page.getByRole('banner').getByRole('combobox', { name: /^Buscar no Financeiro/ });
const dialogo = (page: Page, titulo: string) => page.getByRole('dialog', { name: titulo });

async function abrirFinanceiro(page: Page) {
  await loginWithPassword(page, adminEmail, password);
  await irPara(page, 'Financeiro');
  await expect(page.getByRole('heading', { name: 'Financeiro', level: 1 })).toBeVisible();
  await expect(menuDoTopo(page).getByRole('button', { name: 'Financeiro' })).toHaveAttribute('aria-current', 'page');
}

async function buscar(page: Page, termo: string) {
  await busca(page).fill(termo);
}

/** Os filtros lembrados do Admin no navegador (`lista.ts`, `chaveDosFiltros`). */
const CHAVE_DOS_FILTROS = `serv3:financeiro:filtros:${adminEmail.toLowerCase()}`;
const lembrado = (sede: string[]) => JSON.stringify({ sede, servico: [], equipe: [], etapa: [], soFalta: false, encerradas: false });
/** A caixa da sede no menu (o nome acessível leva a contagem junto: "DL2"). */
const opcaoDeSede = (page: Page, sede: string) =>
  page.getByRole('group', { name: 'Filtrar por sede' }).locator('label').filter({ has: page.getByText(sede, { exact: true }) }).getByRole('checkbox');
const sedesGuardadas = (page: Page) =>
  page.evaluate(chave => (JSON.parse(localStorage.getItem(chave) || 'null') as { sede?: string[] } | null)?.sede ?? null, CHAVE_DOS_FILTROS);

test.describe('Financeiro', () => {
  test.beforeAll(async () => {
    await semearOs(OS.encerrada, 'E2E Fin Encerrada telhado', { status: 'Encerrada', orcamento: { previsto: '900,00' } });
    await semearOs(OS.acima, 'E2E Fin Dif acima', { orcamento: { previsto: '100,00', realizado: '150,00' } });
    await semearOs(OS.abaixo, 'E2E Fin Dif abaixo', { orcamento: { previsto: '200,00', realizado: '170,00' } });
    await semearOs(OS.difConcluida, 'E2E Fin Dif concluida', { status: 'Encerrada', orcamento: { previsto: '500,00', realizado: '400,00' } });
    await semearOs(OS.difCancelada, 'E2E Fin Dif cancelada', { status: 'Cancelada', orcamento: { previsto: '100,00', realizado: '900,00' } });
    await semearOs(OS.seq1, 'E2E Fin Seq primeira');
    await semearOs(OS.seq2, 'E2E Fin Seq segunda');
    await semearOs(OS.soltar, 'E2E Fin Soltar nota');
    await semearOs(OS.jk1, 'E2E Fin Teclado um');
    await semearOs(OS.jk2, 'E2E Fin Teclado dois');
  });

  test.afterAll(async () => {
    for (const id of Object.values(OS)) await db().recursiveDelete(db().collection('tickets').doc(id));
  });

  test('a busca pelo número acha a OS encerrada; pelo texto, a lista vazia oferece as encerradas', async ({ page }) => {
    await abrirFinanceiro(page);
    // Encerrada fica fora por padrão.
    await buscar(page, 'E2E Fin');
    await expect(linha(page, OS.acima)).toBeVisible();
    await expect(linha(page, OS.encerrada)).toHaveCount(0);

    // Pelo número (com e sem o "OS-"), ela aparece.
    await buscar(page, '99801');
    await expect(linha(page, OS.encerrada)).toBeVisible();
    await buscar(page, OS.encerrada);
    await expect(linha(page, OS.encerrada)).toBeVisible();

    // Pelo texto, a lista fica vazia e diz por quê, com o caminho de volta.
    await buscar(page, 'E2E Fin Encerrada');
    await expect(page.getByText(`A ${OS.encerrada} está encerrada.`)).toBeVisible();
    // O botão da lista vazia (o da barra de filtros vem antes, com o mesmo nome).
    await page.getByRole('button', { name: 'Mostrar encerradas' }).last().click();
    await expect(linha(page, OS.encerrada)).toBeVisible();
    await expect(page.getByRole('group', { name: 'Filtros' }).getByRole('button', { name: 'Mostrar encerradas' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('diferença acima do orçado é vermelha e abaixo é neutra; as somas dizem em quantas OS', async ({ page }) => {
    await abrirFinanceiro(page);
    await buscar(page, 'E2E Fin Dif');
    await expect(page.locator('tbody tr[data-os]')).toHaveCount(2);

    const acima = linha(page, OS.acima).locator('[data-variacao]');
    const abaixo = linha(page, OS.abaixo).locator('[data-variacao]');
    await expect(acima).toHaveAttribute('data-variacao', 'acima');
    await expect(abaixo).toHaveAttribute('data-variacao', 'abaixo');
    await expect(acima).toContainText(/\+R\$\s50,00/);
    await expect(abaixo).toContainText(/-R\$\s30,00/);
    // Tema claro: vermelho #C8102E; o "abaixo" tem a cor do texto (#15171A), e não o verde (#00843D).
    await expect(acima).toHaveCSS('color', 'rgb(200, 16, 46)');
    await expect(abaixo).toHaveCSS('color', 'rgb(21, 23, 26)');

    // Cada célula conferida sozinha: "em 2 OS com orçado" também é o começo do texto da Diferença.
    const numeros = page.getByRole('region', { name: 'Números do recorte' });
    const celula = (rotulo: RegExp) => numeros.locator(':scope > div').filter({ hasText: rotulo });
    await expect(celula(/^Orçado/)).toHaveText(/^Orçado\s*R\$\s300,00\s*em 2 OS com orçado$/);
    await expect(celula(/^Realizado/)).toHaveText(/^Realizado\s*R\$\s320,00\s*em 2 OS com realizado$/);
    // As duas da lista estão em andamento: ficam FORA da diferença. A concluída, escondida da
    // lista, ENTRA (dono, 17/12): o quadro sempre tem número e diz que a base é outra.
    await expect(celula(/^Diferença comparável/)).toHaveText(
      /^Diferença comparável\s*R\$\s100,00\s*abaixo do orçado\s*em 1 OS concluída com orçado e realizado \(\+ 2 em andamento, fora da conta\) · inclui concluídas fora da lista$/
    );
  });

  test('a diferença comparável conta só as concluídas, escrita sem sinal: "abaixo do orçado"', async ({ page }) => {
    await abrirFinanceiro(page);
    await buscar(page, 'E2E Fin Dif');
    await page.getByRole('group', { name: 'Filtros' }).getByRole('button', { name: 'Mostrar encerradas' }).click();
    // Acima, abaixo (em andamento), a concluída e a cancelada.
    await expect(page.locator('tbody tr[data-os]')).toHaveCount(4);
    const numeros = page.getByRole('region', { name: 'Números do recorte' });
    const celula = (rotulo: RegExp) => numeros.locator(':scope > div').filter({ hasText: rotulo });
    // Orçado e Realizado continuam somando a lista toda.
    await expect(celula(/^Orçado/)).toHaveText(/^Orçado\s*R\$\s900,00\s*em 4 OS com orçado$/);
    await expect(celula(/^Realizado/)).toHaveText(/^Realizado\s*R\$\s1\.620,00\s*em 4 OS com realizado$/);
    // Só a concluída: 400 - 500 = 100 abaixo. A cancelada (+800) e as duas em andamento (+20) ficam fora.
    const diferenca = celula(/^Diferença comparável/);
    await expect(diferenca).toHaveText(
      /^Diferença comparável\s*R\$\s100,00\s*abaixo do orçado\s*em 1 OS concluída com orçado e realizado \(\+ 2 em andamento, fora da conta\)$/
    );
    await expect(diferenca).not.toContainText('-R$');
    await expect(diferenca).toHaveAttribute('data-diferenca', 'abaixo');
    // Abaixo é neutro (a cor do texto), como na linha.
    await expect(diferenca.getByText(/^R\$\s100,00$/)).toHaveCSS('color', 'rgb(21, 23, 26)');
  });

  test('o número da OS abre a OS na Gestão', async ({ page }) => {
    await abrirFinanceiro(page);
    await buscar(page, 'E2E Fin Dif');
    await page.getByRole('button', { name: `Abrir a ${OS.acima} na Gestão` }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${OS.acima}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${OS.acima}` })).toBeVisible();
  });

  test('"Salvar e próxima" grava e abre a próxima OS sem orçado; o foco volta para ela', async ({ page }) => {
    await abrirFinanceiro(page);
    await buscar(page, 'E2E Fin Seq');
    await linha(page, OS.seq1).locator('[data-abrir="orcado"]').click();
    const primeiro = dialogo(page, `Orçamento da ${OS.seq1}`);
    await expect(primeiro).toBeVisible();
    // O foco abre na primeira linha do orçamento.
    await expect(primeiro.getByLabel('Descrição da linha 1')).toBeFocused();
    await primeiro.getByLabel('Descrição da linha 1').fill('Troca de vidro');
    await primeiro.getByLabel('Valor da linha 1, em reais').fill('250,00');
    await primeiro.getByRole('button', { name: 'Salvar e próxima' }).click();

    const segundo = dialogo(page, `Orçamento da ${OS.seq2}`);
    await expect(segundo).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: `Orçado da ${OS.seq1} salvo` })).toBeVisible();
    await expect.poll(async () => ((await lerOs(OS.seq1)).orcamento?.itens || []).map((i: { valor?: string }) => i.valor)).toEqual(['250,00']);
    // A segunda é a última sem orçado: o botão some.
    await expect(segundo.getByRole('button', { name: 'Salvar e próxima' })).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(segundo).toHaveCount(0);
    await expect(linha(page, OS.seq2).locator('[data-abrir="orcado"]')).toBeFocused();
  });

  test('J/K anda pela lista levando o foco ao Orçado, e Enter abre', async ({ page }) => {
    await abrirFinanceiro(page);
    await buscar(page, 'E2E Fin Teclado');
    await expect(page.locator('tbody tr[data-os]')).toHaveCount(2);
    // Fora do campo de busca, o J/K é da lista. (O Esc ali limparia o campo: é do `type=search`.)
    await page.getByRole('heading', { name: 'Financeiro', level: 1 }).click();
    await page.keyboard.press('j');
    await expect(linha(page, OS.jk1).locator('[data-abrir="orcado"]')).toBeFocused();
    await page.keyboard.press('j');
    await expect(linha(page, OS.jk2).locator('[data-abrir="orcado"]')).toBeFocused();
    await page.keyboard.press('k');
    await expect(linha(page, OS.jk1).locator('[data-abrir="orcado"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialogo(page, `Orçamento da ${OS.jk1}`)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(linha(page, OS.jk1).locator('[data-abrir="orcado"]')).toBeFocused();
  });

  test('↓/↑ andam como J/K, sem rolar a página; na busca, a seta não mexe na lista', async ({ page }) => {
    await abrirFinanceiro(page);
    await buscar(page, 'E2E Fin Teclado');
    await expect(page.locator('tbody tr[data-os]')).toHaveCount(2);
    // Com o foco na busca, a seta é das sugestões: nenhuma linha recebe o foco.
    await busca(page).press('ArrowDown');
    await expect(busca(page)).toBeFocused();
    await expect(page.locator('tbody [data-abrir="orcado"]:focus')).toHaveCount(0);

    await page.getByRole('heading', { name: 'Financeiro', level: 1 }).click();
    await page.evaluate(() => {
      const w = window as unknown as { setas: [string, boolean][] };
      w.setas = [];
      document.addEventListener('keydown', e => {
        if (e.key.startsWith('Arrow')) w.setas.push([e.key, e.defaultPrevented]);
      });
    });
    await page.keyboard.press('ArrowDown');
    await expect(linha(page, OS.jk1).locator('[data-abrir="orcado"]')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(linha(page, OS.jk2).locator('[data-abrir="orcado"]')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(linha(page, OS.jk1).locator('[data-abrir="orcado"]')).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { setas: unknown }).setas)).toEqual([
      ['ArrowDown', true],
      ['ArrowDown', true],
      ['ArrowUp', true],
    ]);
  });

  test('o PDF da nota solto na linha abre o realizado com ele anexado; salvar grava a nota', async ({ page }) => {
    await abrirFinanceiro(page);
    await buscar(page, 'E2E Fin Soltar');
    const alvo = linha(page, OS.soltar);
    await expect(alvo).toBeVisible();

    // Arquivo que não é nota: aviso, e nada abre.
    const texto = await page.evaluateHandle(() => {
      const d = new DataTransfer();
      d.items.add(new File(['oi'], 'leia-me.txt', { type: 'text/plain' }));
      return d;
    });
    await alvo.dispatchEvent('dragenter', { dataTransfer: texto });
    await alvo.dispatchEvent('drop', { dataTransfer: texto });
    await expect(page.getByRole('status').filter({ hasText: 'não é PDF nem foto' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const pdf = await page.evaluateHandle(() => {
      const d = new DataTransfer();
      d.items.add(new File(['%PDF-1.4\n%%EOF\n'], 'nf-e2e.pdf', { type: 'application/pdf' }));
      return d;
    });
    await alvo.dispatchEvent('dragenter', { dataTransfer: pdf });
    await alvo.dispatchEvent('dragover', { dataTransfer: pdf });
    await expect(alvo).toHaveAttribute('data-soltando', 'true');
    await alvo.dispatchEvent('drop', { dataTransfer: pdf });

    const modal = dialogo(page, `Realizado da ${OS.soltar}`);
    await expect(modal).toBeVisible();
    await expect(modal.getByText('nf-e2e.pdf')).toBeVisible({ timeout: 15000 });
    await expect(modal.getByLabel('Valor da nota 1, em reais')).toBeFocused();
    // O nome do anexo abre o arquivo no visualizador, POR CIMA do modal; o Esc fecha só o
    // visualizador e o modal continua (18/12).
    await modal.getByRole('button', { name: 'Abrir nf-e2e.pdf' }).click();
    const visualizador = page.getByRole('dialog', { name: 'Visualizador de anexo' });
    await expect(visualizador).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(visualizador).toHaveCount(0);
    await expect(modal).toBeVisible();
    await modal.getByLabel('Valor da nota 1, em reais').fill('320,00');
    await modal.getByLabel('Data do pagamento da nota 1').fill('2026-12-10');
    await modal.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(modal).toHaveCount(0);

    await expect
      .poll(async () => {
        const notas = (await lerOs(OS.soltar)).orcamento?.notas || [];
        return notas.map((n: { valor?: string; pagoEm?: string; anexo?: { name?: string } }) => `${n.valor}|${n.pagoEm}|${n.anexo?.name}`);
      })
      .toEqual(['320,00|2026-12-10|nf-e2e.pdf']);
    await expect(linha(page, OS.soltar).locator('[data-abrir="realizado"]')).toContainText('1 NF');
  });

  test('os filtros ficam lembrados entre visitas, e o Limpar esquece', async ({ page }) => {
    await abrirFinanceiro(page);
    const filtros = page.getByRole('group', { name: 'Filtros' });
    await filtros.getByRole('button', { name: 'Falta preencher' }).click();
    await filtros.getByRole('button', { name: 'Mostrar encerradas' }).click();
    await expect(filtros.getByRole('button', { name: 'Falta preencher' })).toHaveAttribute('aria-pressed', 'true');

    await menuDoTopo(page).getByRole('button', { name: 'Gestão' }).click();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
    await menuDoTopo(page).getByRole('button', { name: 'Financeiro' }).click();
    await expect(filtros.getByRole('button', { name: 'Falta preencher' })).toHaveAttribute('aria-pressed', 'true');
    await expect(filtros.getByRole('button', { name: 'Mostrar encerradas' })).toHaveAttribute('aria-pressed', 'true');

    // Recarregar a página também não esquece.
    await page.reload();
    await expect(page.getByRole('group', { name: 'Filtros' }).getByRole('button', { name: 'Falta preencher' })).toHaveAttribute('aria-pressed', 'true', {
      timeout: 20000,
    });

    await page.getByRole('group', { name: 'Filtros' }).getByRole('button', { name: 'Limpar', exact: true }).click();
    await menuDoTopo(page).getByRole('button', { name: 'Gestão' }).click();
    await menuDoTopo(page).getByRole('button', { name: 'Financeiro' }).click();
    await expect(page.getByRole('group', { name: 'Filtros' }).getByRole('button', { name: 'Falta preencher' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('a sede lembrada volta depois de recarregar; a que deixou de existir sai', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    // Um recorte lembrado de antes, com uma sede que não existe mais no cadastro.
    await page.evaluate(([chave, valor]) => localStorage.setItem(chave, valor), [CHAVE_DOS_FILTROS, lembrado(['PQL3', 'SEDE-QUE-SUMIU'])]);
    await irPara(page, 'Financeiro');
    const filtros = page.getByRole('group', { name: 'Filtros' });
    const sede = filtros.getByRole('button', { name: /^Sede/ });
    await expect(sede).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => sedesGuardadas(page)).toEqual(['PQL3']);
    await expect(sede).toHaveText(/^Sede\s*1$/);

    // Marcar mais uma pela tela e recarregar: as duas continuam marcadas.
    await sede.click();
    await opcaoDeSede(page, 'DL').check();
    await page.keyboard.press('Escape');
    await expect.poll(() => sedesGuardadas(page)).toEqual(['PQL3', 'DL']);
    await page.reload();
    const depois = page.getByRole('group', { name: 'Filtros' }).getByRole('button', { name: /^Sede/ });
    await expect(depois).toHaveText(/^Sede\s*2$/, { timeout: 20000 });
    await depois.click();
    await expect(opcaoDeSede(page, 'PQL3')).toBeChecked();
    await expect(opcaoDeSede(page, 'DL')).toBeChecked();
    await expect(opcaoDeSede(page, 'SUL3')).not.toBeChecked();
  });

  test('com o catálogo fora do ar, o recorte lembrado não é podado', async ({ page }) => {
    // Sem o catálogo, a sede da OS sai do texto gravado: podar ali apagaria escolha válida.
    // ⚠️ O CATÁLOGO SAI DO AR ANTES DO LOGIN (F3.12). O login cai no Início, que já pede o
    // catálogo: com a rota instalada depois, o Início o guardava (5 min, `catalogApi`) e o
    // Financeiro nem pedia — o cenário "fora do ar" não acontecia. Falha não fica guardada,
    // então o Financeiro pede de novo e recebe o 500.
    await page.route('**/api/catalog**', rota => rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' }));
    const doInicio = page.waitForResponse(r => r.url().includes('/api/catalog'));
    await loginWithPassword(page, adminEmail, password);
    await doInicio;
    await page.evaluate(([chave, valor]) => localStorage.setItem(chave, valor), [CHAVE_DOS_FILTROS, lembrado(['PQL3', 'SEDE-QUE-SUMIU'])]);
    const pedido = page.waitForResponse(r => r.url().includes('/api/catalog') && r.status() === 500);
    await irPara(page, 'Financeiro');
    await pedido;
    await buscar(page, 'E2E Fin Dif');
    await expect(linha(page, OS.acima)).toBeVisible();
    // Tempo para uma poda que viesse indevida acontecer (ela roda logo que a lista chega).
    await page.waitForTimeout(1500);
    expect(await sedesGuardadas(page)).toEqual(['PQL3', 'SEDE-QUE-SUMIU']);
  });

  test('o link antigo do e-mail de pagamento (?ticketId=) abre o Financeiro sem filtrar nada', async ({ page }) => {
    await page.addInitScript(() => {
      const storage = window.localStorage;
      const original = storage.getItem.bind(storage);
      storage.getItem = (key: string) => (key.startsWith('os-christus-release-seen:') ? '1' : original(key));
    });
    // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
    await desligarNovidades(page);
    await page.goto(`/?view=finance&ticketId=${OS.encerrada}`);
    await page.getByLabel('E-mail institucional').fill(adminEmail);
    await page.getByLabel('Senha').fill(password);
    await page.getByRole('button', { name: /acessar o sistema/i }).click();
    await expect(page.getByRole('heading', { name: 'Financeiro', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(busca(page)).toHaveValue('');
    await expect(page.getByText(/link do e-mail/i)).toHaveCount(0);
    await expect(linha(page, OS.acima)).toBeVisible();
    await expect(linha(page, OS.encerrada)).toHaveCount(0);
  });
});
