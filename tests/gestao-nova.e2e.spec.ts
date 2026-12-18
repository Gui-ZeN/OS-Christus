import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword, desligarNovidades } from './e2e/login';
import { irPara } from './e2e/navegar';
import { textoDoPdf } from './pdfTexto';

/**
 * GESTÃO (NOVA), F2.1a: a lista nasce ao lado da Gestão antiga (12/2026).
 *
 * Três promessas da fatia: o Gestor vê a tela e o número da placa bate com a lista;
 * quem não é Admin/Gestor não entra nem pela URL; e a OS escolhida (`?os=`) sobrevive
 * ao recarregar, que é o que torna o link copiável.
 */
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const directorEmail = process.env.E2E_DIRECTOR_EMAIL || 'diretor.e2e@test.local';

const linhas = (page: Page) => page.locator('table tbody tr');

/** O login pela tela, sem o `goto('/')` do helper: estes testes chegam por um link com parâmetros. */
async function entrarPeloLink(page: Page, url: string, email: string) {
  await page.addInitScript(() => {
    const PREFIX = 'os-christus-release-seen:';
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
  });
  // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
  await desligarNovidades(page);
  await page.goto(url);
  await page.getByLabel('E-mail institucional').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
}

async function abrirGestaoNova(page: Page) {
  // O login cai no Início (F3.12); a Gestão é um item do menu do topo.
  await irPara(page, 'Gestão');
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
}

test.describe('Gestão (nova)', () => {
  test('o Gestor vê a lista, e a placa Todas conta o que a lista mostra', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);

    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const todas = page.getByRole('toolbar', { name: 'Filtrar a lista de OS' }).getByRole('button', { name: /^Todas/ });
    await expect(todas).toHaveAttribute('aria-pressed', 'true');
    const numero = Number((await todas.innerText()).replace(/\D/g, ''));
    // ⚠️ Sem isto, uma placa que mostra 0 e uma lista vazia passariam juntas.
    expect(numero).toBeGreaterThan(0);
    expect(await linhas(page).count()).toBe(numero);
  });

  test('selecionar grava ?os= e a OS continua escolhida depois de recarregar', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);

    const primeira = linhas(page).first();
    const id = (await primeira.getAttribute('data-os'))!;
    expect(id).toMatch(/^OS-\d+$/);
    // Ancorado no início: desde a F2.1d a gota da linha também leva o id ("Goteira na OS-…").
    await primeira.getByRole('button', { name: new RegExp(`^${id}`) }).click();

    await expect(page).toHaveURL(new RegExp(`[?&]os=${id}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page).toHaveURL(new RegExp(`[?&]os=${id}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();
    await expect(page.locator(`tr[data-os="${id}"] button[aria-current="true"]`)).toBeVisible();

    // Sair da tela leva o parâmetro embora: ele é da Gestão, não do app. (Era a Caixa até a
    // F3.12; qualquer outra tela do menu do topo prova o mesmo.)
    await irPara(page, 'Indicadores');
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible();
    await expect(page).not.toHaveURL(/[?&]os=/);
  });

  /**
   * ⚠️ O ENTER ABRE A OS QUE O J/K DESTACOU, não a que tem o foco do navegador
   * (auditor, F2.1a). O J/K só mudava o destaque; o foco ficava no botão da linha
   * clicada antes (o Esc o devolve para lá), e o Enter num botão é do botão: abria a
   * OS antiga. Agora o J/K leva o foco junto.
   */
  test('clique, Esc, J, Enter abre a OS do J', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(1);
    const a = (await linhas(page).nth(0).getAttribute('data-os'))!;
    const b = (await linhas(page).nth(1).getAttribute('data-os'))!;

    await linhas(page).nth(0).getByRole('button').first().click();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${a}(&|$)`));
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/[?&]os=/);
    await page.keyboard.press('j');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${b}(&|$)`));
  });

  test('com a OS aberta, J troca a OS e o Enter fica nela', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(1);
    const b = (await linhas(page).nth(1).getAttribute('data-os'))!;

    await linhas(page).nth(0).getByRole('button').first().click();
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${b}(&|$)`));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${b}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${b}` })).toBeVisible();
  });

  /*
   * AS SETAS ANDAM COMO O J/K (pedido do dono, 17/12): ↓ desce, ↑ sobe, a página não rola
   * junto (o `preventDefault` é medido por um ouvinte registrado depois do da tela), e no
   * campo de busca as setas são das sugestões, não da lista.
   */
  test('↓/↑ andam pela lista como J/K, sem rolar a página; na busca, não mexem na lista', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(1);
    const a = (await linhas(page).nth(0).getAttribute('data-os'))!;
    const b = (await linhas(page).nth(1).getAttribute('data-os'))!;
    await page.evaluate(() => {
      const w = window as unknown as { setas: [string, boolean][] };
      w.setas = [];
      document.addEventListener('keydown', e => {
        if (e.key.startsWith('Arrow')) w.setas.push([e.key, e.defaultPrevented]);
      });
    });

    await linhas(page).nth(0).getByRole('button').first().click();
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/[?&]os=/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${b}(&|$)`));
    // Com a OS aberta, a seta troca a OS (como o K).
    await page.keyboard.press('ArrowUp');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${a}(&|$)`));
    expect(await page.evaluate(() => (window as unknown as { setas: unknown }).setas)).toEqual([
      ['ArrowDown', true],
      ['ArrowUp', true],
    ]);

    // No campo de busca, a seta não anda a lista.
    await page.keyboard.press('Control+k');
    const busca = page.getByRole('banner').getByRole('combobox', { name: /^Buscar em todas as OS/ });
    await expect(busca).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(busca).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${a}(&|$)`));
  });

  test('o link copiado leva a tela junto: abre a Gestão e a OS em outra sessão', async ({ page, browser }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const id = (await linhas(page).first().getAttribute('data-os'))!;
    await linhas(page).first().getByRole('button').first().click();
    // Desde 17/12 a tela vai no caminho: o link é `/gestao?os=…`.
    await expect(page).toHaveURL(new RegExp(`/gestao\\?(.*&)?os=${id}(&|$)`));
    const link = new URL(page.url());

    // Outro navegador, sem sessão e sem a última tela guardada: só o link.
    const colega = await browser.newContext();
    const outra = await colega.newPage();
    await entrarPeloLink(outra, `${link.pathname}${link.search}`, managerEmail);
    await expect(outra.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(outra.getByRole('region', { name: `OS ${id}` })).toBeVisible();
    await colega.close();
  });

  test('o Usuario deslogado que chega por um link da Gestão não cai nela depois do login', async ({ page }) => {
    await entrarPeloLink(page, '/?redirectView=gestao&os=OS-0007', usuarioEmail);
    await expect(page.getByRole('button', { name: /, menu da conta$/ })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]os=/);
  });

  test('o papel aposentado (Diretor) não entra, nem pela URL da Gestão', async ({ page }) => {
    await entrarPeloLink(page, '/?view=gestao&os=OS-0001', directorEmail);
    await expect(page.getByText(/não existe mais no sistema/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('navigation', { name: 'Telas' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(0);
  });

  test('abrir uma OS mostra o cabeçalho, o quando anda e a linha do tempo', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const primeira = linhas(page).first();
    const id = (await primeira.getAttribute('data-os'))!;
    const assunto = (await primeira.locator('td').nth(2).innerText()).trim();
    await primeira.getByRole('button').first().click();

    const painel = page.getByRole('region', { name: `OS ${id}` });
    await expect(painel.getByRole('heading', { name: id, level: 2 })).toBeVisible();
    await expect(painel.getByText(assunto, { exact: true }).first()).toBeVisible();
    // A lista não mostra concluídas: a primeira está viva e tem o "quando anda".
    await expect(painel.getByText('Quando anda')).toBeVisible();
    await expect(painel.getByRole('heading', { name: 'Linha do tempo' })).toBeVisible();
    // O painel escreve (F2.1c) e, desde a F2.1d, tem as três ações, ligadas.
    await expect(painel.getByRole('form', { name: 'Escrever na OS' })).toBeVisible();
    // Na Nova OS, desde a F3.5, a ação principal é o Triar, no lugar do Trocar etapa.
    const principal = (await primeira.innerText()).includes('Nova OS') ? 'Triar' : 'Trocar etapa';
    for (const acao of [principal, 'Escrever', 'Atribuir']) {
      await expect(painel.getByRole('button', { name: acao, exact: true })).toBeEnabled();
    }
  });

  test('Esc fecha o painel e devolve o foco à linha', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const id = (await linhas(page).first().getAttribute('data-os'))!;
    await linhas(page).first().getByRole('button').first().click();
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('region', { name: `OS ${id}` })).toHaveCount(0);
    await expect(page.locator(`tr[data-os="${id}"] button`).first()).toBeFocused();
  });

  // Pedido do dono (17/12): clicar de novo na linha aberta fecha o painel.
  test('clicar de novo na linha aberta fecha o painel', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const id = (await linhas(page).first().getAttribute('data-os'))!;
    const celula = page.locator(`tr[data-os="${id}"] td`).nth(2);
    await celula.click();
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${id}`));

    await celula.click();
    await expect(page.getByRole('region', { name: `OS ${id}` })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]os=/);
  });

  test('o Usuario não vê o item no menu e é mandado embora pela URL', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    // Desde a F3.11 o Usuario está na moldura do topo: o menu existe, sem a Gestão.
    await expect(page.getByRole('navigation', { name: 'Telas' }).getByRole('button')).toHaveText(['Minhas solicitações', 'Indicadores']);

    await page.goto('/?view=gestao&os=OS-0007');
    await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]os=/);
  });
});

/**
 * O HISTÓRICO NA SUBCOLEÇÃO (F2.1b). A lista traz só as últimas 50 entradas embutidas;
 * o painel pede a primeira página e, pelo "carregar anteriores", as de antes. O seed não
 * tem OS migrada, então ela nasce aqui, com 55 entradas: a mais antiga só aparece
 * depois do clique.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const COM_SUBCOLECAO = 'OS-99531';
const SEM_HISTORICO = 'OS-99532';
const MAIS_ANTIGA = 'E2E-ENTRADA-MAIS-ANTIGA';

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia a OS com histórico na subcoleção.');
  }
  const nome = 'serv3-e2e-gestao-nova';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function semearOs(id: string, subject: string, extra: Record<string, unknown>) {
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
    assignedTeam: 'Construtora',
    macroServiceId: null,
    macroServiceName: null,
    serviceCatalogId: null,
    serviceCatalogName: null,
    waterIssue: false,
    status: 'Aguardando Orçamento',
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    stageEnteredAt: agora,
    history: [],
    ...extra,
  });
  return ref;
}

async function semearComSubcolecao() {
  const inicio = Date.now() - 60 * 86_400_000;
  const entradas = Array.from({ length: 55 }, (_, i) => ({
    id: `h-e2e-${String(i).padStart(2, '0')}`,
    type: i % 5 === 0 ? 'internal' : 'customer',
    visibility: i % 5 === 0 ? 'internal' : 'public',
    sender: 'Solicitante E2E',
    time: new Date(inicio + i * 3_600_000),
    text: i === 0 ? MAIS_ANTIGA : `Registro ${i} da conversa`,
  }));
  const ref = await semearOs(COM_SUBCOLECAO, 'E2E Gestão: histórico longo', {
    historySubcollectionReady: true,
    // A janela embutida, como o servidor guarda: só as 50 mais recentes.
    history: entradas.slice(-50),
  });
  for (const entrada of entradas) {
    await ref.collection('historyEntries').doc(entrada.id).set({ ...entrada, ticketId: COM_SUBCOLECAO });
  }
}

const pedidoDaPrimeiraPagina = (url: URL) =>
  url.pathname === '/api/tickets' &&
  url.searchParams.get('historyTicketId') === COM_SUBCOLECAO &&
  !url.searchParams.has('historyCursor');

test.describe('Gestão (nova): o painel lê o histórico inteiro', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    await semearComSubcolecao();
    await semearOs(SEM_HISTORICO, 'E2E Gestão: sem histórico', {
      requesterCcEmails: ['copia.um@test.local', 'copia.dois@test.local'],
    });
  });

  test.afterAll(async () => {
    for (const id of [COM_SUBCOLECAO, SEM_HISTORICO]) await db().recursiveDelete(db().collection('tickets').doc(id));
  });

  test('a entrada mais antiga só aparece depois de "carregar anteriores", e a primeira página sai uma vez', async ({ page }) => {
    const primeiras: string[] = [];
    const anteriores: string[] = [];
    page.on('request', r => {
      const url = new URL(r.url());
      if (pedidoDaPrimeiraPagina(url)) primeiras.push(r.url());
      else if (url.searchParams.get('historyTicketId') === COM_SUBCOLECAO) anteriores.push(r.url());
    });

    await entrarPeloLink(page, `/?view=gestao&os=${COM_SUBCOLECAO}`, adminEmail);
    const painel = page.getByRole('region', { name: `OS ${COM_SUBCOLECAO}` });
    await expect(painel.getByText('E2E Gestão: histórico longo')).toBeVisible({ timeout: 20000 });

    const botao = painel.getByRole('button', { name: 'Carregar mensagens anteriores' });
    await expect(botao).toBeVisible({ timeout: 15000 });
    await expect(painel.getByText('Registro 54 da conversa')).toBeVisible();
    await expect(painel.getByText(MAIS_ANTIGA)).toHaveCount(0);

    await botao.click();
    await expect(painel.getByText(MAIS_ANTIGA)).toBeVisible({ timeout: 15000 });
    // Cinco que não vieram na primeira página: nada se perdeu nem duplicou.
    for (const i of [1, 2, 3, 4]) await expect(painel.getByText(`Registro ${i} da conversa`, { exact: true })).toHaveCount(1);
    await expect(botao).toHaveCount(0);

    expect(primeiras).toHaveLength(1);
    expect(anteriores).toHaveLength(1);
  });

  test('a primeira página que falha diz que falhou, e "Tentar de novo" traz o histórico', async ({ page }) => {
    let falhas = 0;
    await page.route(
      url => pedidoDaPrimeiraPagina(url),
      async route => {
        if (falhas === 0) {
          falhas += 1;
          await route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"falha de ensaio"}' });
          return;
        }
        await route.continue();
      }
    );

    await entrarPeloLink(page, `/?view=gestao&os=${COM_SUBCOLECAO}`, adminEmail);
    const painel = page.getByRole('region', { name: `OS ${COM_SUBCOLECAO}` });
    await expect(painel.getByText(/O histórico completo não carregou/)).toBeVisible({ timeout: 20000 });
    // O que veio com a lista continua na tela.
    await expect(painel.getByText('Registro 54 da conversa')).toBeVisible();
    await expect(painel.getByRole('button', { name: 'Carregar mensagens anteriores' })).toHaveCount(0);

    await painel.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(painel.getByRole('button', { name: 'Carregar mensagens anteriores' })).toBeVisible({ timeout: 15000 });
    await expect(painel.getByText(/O histórico completo não carregou/)).toHaveCount(0);
    expect(falhas).toBe(1);
  });

  test('OS sem histórico diz que não há nada, e o detalhe abre com os dados da OS', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${SEM_HISTORICO}`, adminEmail);
    const painel = page.getByRole('region', { name: `OS ${SEM_HISTORICO}` });
    await expect(painel.getByText('Nada registrado nesta OS ainda.')).toBeVisible({ timeout: 20000 });

    await painel.getByText('Detalhe da OS').click();
    await expect(painel.getByText('solicitante@test.local')).toBeVisible();
    await expect(painel.getByText('copia.um@test.local, copia.dois@test.local')).toBeVisible();
    await expect(painel.getByText('Construtora')).toBeVisible();
    await expect(painel.getByText(/Marcos · 0 de 6/)).toBeVisible();
    await expect(painel.getByRole('button', { name: 'copiar link' })).toBeVisible();
  });
});

/**
 * AS RESSALVAS DA AUDITORIA DA F2.1b (08/12). Seis OS migradas e travadas há 3000 dias ou
 * mais, uma a menos por OS: ficam juntas no topo da lista, na ordem semeada.
 */
const JK = ['OS-99541', 'OS-99542', 'OS-99543', 'OS-99544', 'OS-99545', 'OS-99546'];
const SOME = 'OS-99547';
const ehPrimeiraPagina = (url: URL) =>
  url.pathname === '/api/tickets' && url.searchParams.has('historyTicketId') && !url.searchParams.has('historyCursor');
const painelDe = (page: Page, id: string) => page.getByRole('region', { name: `OS ${id}` });

async function semearMigrada(id: string, diasNaEtapa: number) {
  const inicio = Date.now() - 60 * 86_400_000;
  const entradas = Array.from({ length: 55 }, (_, i) => ({
    id: `h-e2e-${id}-${String(i).padStart(2, '0')}`,
    type: 'customer',
    visibility: 'public',
    sender: 'Solicitante E2E',
    time: new Date(inicio + i * 3_600_000),
    text: i === 0 ? `MAIS-ANTIGA-${id}` : `Registro ${i} de ${id}`,
  }));
  const ref = await semearOs(id, `E2E Gestão: migrada ${id}`, {
    // Parecer sem classificação = travada, o grupo que a fila põe no topo.
    status: 'Aguardando Parecer Técnico',
    stageEnteredAt: new Date(Date.now() - diasNaEtapa * 86_400_000),
    historySubcollectionReady: true,
    history: entradas.slice(-50),
  });
  for (const entrada of entradas) await ref.collection('historyEntries').doc(entrada.id).set({ ...entrada, ticketId: id });
}

/**
 * Faz a OS sumir da lista com o painel aberto. O poll é por DELTA e não traz exclusão;
 * só a carga completa (a do "Tentar novamente" depois de uma falha) a tira da tela.
 */
async function sumirComOPainelAberto(page: Page, id: string) {
  const lista = (url: URL) => url.pathname === '/api/tickets' && !url.searchParams.has('historyTicketId') && !url.searchParams.has('tracking');
  await page.route(lista, route =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"ensaio"}' })
      : route.continue()
  );
  await expect(page.getByText('Não foi possível atualizar os tickets')).toBeVisible({ timeout: 50000 });
  await db().recursiveDelete(db().collection('tickets').doc(id));
  await page.unroute(lista);
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.locator(`tr[data-os="${id}"]`)).toHaveCount(0, { timeout: 20000 });
}

// Sem `serial`: cada teste prova um defeito diferente, e um vermelho não pode esconder os outros.
test.describe('Gestão (nova): ressalvas da auditoria da F2.1b', () => {

  test.beforeAll(async () => {
    test.setTimeout(120000);
    for (let i = 0; i < JK.length; i++) await semearMigrada(JK[i], 3000 - i);
    await semearOs(SOME, 'E2E Gestão: vai sumir', {});
  });

  test.afterAll(async () => {
    for (const id of [...JK, SOME]) await db().recursiveDelete(db().collection('tickets').doc(id));
  });

  test('J rápido por cinco OS migradas: um pedido de primeira página só, o da OS em que parou', async ({ page }) => {
    const pedidos: Record<string, number> = {};
    page.on('request', r => {
      const url = new URL(r.url());
      if (!ehPrimeiraPagina(url)) return;
      const id = url.searchParams.get('historyTicketId')!;
      pedidos[id] = (pedidos[id] || 0) + 1;
    });
    await entrarPeloLink(page, `/?view=gestao&os=${JK[0]}`, adminEmail);
    await expect(painelDe(page, JK[0]).getByRole('button', { name: 'Carregar mensagens anteriores' })).toBeVisible({ timeout: 20000 });
    const ids = await page.locator('table tbody tr[data-os]').evaluateAll(trs => trs.map(t => t.getAttribute('data-os')));
    const inicio = ids.indexOf(JK[0]);
    // Sem isto, o J andaria por outras OS e o teste não mediria o que diz.
    expect(ids.slice(inicio, inicio + JK.length), 'as seis migradas juntas, na ordem semeada').toEqual(JK);
    expect(pedidos[JK[0]]).toBe(1);

    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('j');
      await page.waitForTimeout(60);
    }
    await expect(page).toHaveURL(new RegExp(`[?&]os=${JK[5]}(&|$)`));
    await expect(painelDe(page, JK[5]).getByRole('button', { name: 'Carregar mensagens anteriores' })).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200);
    for (const id of JK.slice(1, 5)) expect(pedidos[id] || 0, `pedido da ${id}, que só passou pela tela`).toBe(0);
    expect(pedidos[JK[5]]).toBe(1);
  });

  test('"carregar anteriores" da OS A falha com a B aberta: o aviso fica na A, e a B espera a vez', async ({ page }) => {
    const [a, b] = JK;
    await entrarPeloLink(page, `/?view=gestao&os=${a}`, adminEmail);
    const pa = painelDe(page, a);
    const botaoA = pa.getByRole('button', { name: 'Carregar mensagens anteriores' });
    await expect(botaoA).toBeVisible({ timeout: 20000 });
    let responder: () => void = () => {};
    const liberado = new Promise<void>(resolve => (responder = resolve));
    await page.route(
      url => url.pathname === '/api/tickets' && url.searchParams.get('historyTicketId') === a && url.searchParams.has('historyCursor'),
      async route => {
        await liberado;
        await route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"ensaio"}' });
      }
    );
    await botaoA.click();
    await page.locator(`tr[data-os="${b}"] button`).first().click();
    const pb = painelDe(page, b);
    // Com o pedido da A no ar, o botão da B não finge que funciona. `soft`: a falha disto
    // não pode esconder a do aviso na OS errada, que é o defeito principal.
    await expect.soft(pb.getByRole('button', { name: 'Carregar mensagens anteriores' })).toBeDisabled({ timeout: 15000 });
    await expect.soft(pb.getByText(`As mensagens anteriores da ${a} ainda estão chegando`)).toBeVisible();

    responder();
    await expect.soft(pb.getByRole('button', { name: 'Carregar mensagens anteriores' })).toBeEnabled({ timeout: 15000 });
    // A falha da A já voltou (o botão da B liberou); dá tempo de o aviso, se for errar, errar.
    await page.waitForTimeout(500);
    await expect(pb.getByText('As mensagens anteriores não carregaram')).toHaveCount(0);
    await page.locator(`tr[data-os="${a}"] button`).first().click();
    await expect(pa.getByText('As mensagens anteriores não carregaram')).toBeVisible();
  });

  test('a OS some da lista com o painel aberto: aviso, e o J vai para a primeira linha', async ({ page }) => {
    test.setTimeout(150000);
    await entrarPeloLink(page, `/?view=gestao&os=${SOME}`, adminEmail);
    const painel = painelDe(page, SOME);
    await expect(painel.getByText('E2E Gestão: vai sumir')).toBeVisible({ timeout: 20000 });
    // Desde a virada (F3.12) não há Caixa: o "Abrir na Caixa" não existe nem com a OS na lista.
    await expect(painel.getByRole('button', { name: 'Abrir na Caixa' })).toHaveCount(0);

    await sumirComOPainelAberto(page, SOME);
    await expect(painel.getByText(/Esta OS saiu da sua lista/)).toBeVisible();
    await expect(painel.getByText('E2E Gestão: vai sumir')).toBeVisible();
    const primeira = await page.locator('table tbody tr[data-os]').first().getAttribute('data-os');
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${primeira}(&|$)`));
  });
});

/**
 * O COMPOSITOR DO PAINEL (F2.1c): nota interna e resposta ao solicitante pela ação
 * `escrever`, o mesmo caminho da conversa da Gestão antiga. Os testes conferem o
 * DOCUMENTO (o histórico embutido e a subcoleção), não só a tela.
 *
 * Duas OS travadas há 5000 e 4999 dias: ficam no topo da lista, a A logo acima da B.
 */
const COMP_A = 'OS-99561';
const COMP_B = 'OS-99562';
const campoDoCompositor = (page: Page, id: string) => painelDe(page, id).locator('#compositor-da-os-texto');
const ehAcao = (url: URL) => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao';
/** O rádio fica escondido e a placa é o rótulo: clica-se nela, como a pessoa faz. */
async function escolherModo(page: Page, id: string, modo: 'Nota interna' | 'Solicitante') {
  await painelDe(page, id).locator('label').filter({ has: page.getByRole('radio', { name: modo }) }).click();
  await expect(painelDe(page, id).getByRole('radio', { name: modo })).toBeChecked();
}

async function entradasDe(id: string, texto: string) {
  const ref = db().collection('tickets').doc(id);
  const embutidas = (((await ref.get()).data()?.history || []) as Array<Record<string, unknown>>).filter(e => e.text === texto);
  const naSubcolecao = (await ref.collection('historyEntries').where('text', '==', texto).get()).docs.map(d => d.data());
  return { embutidas, naSubcolecao };
}

/** Os e-mails que a tela pediu (nenhum sai daqui: a rota responde 200 sem enviar). */
/** Os pedidos da ação do servidor que a tela fez (só os POST). */
function acoesPedidas(page: Page) {
  const acoes: Array<Record<string, unknown>> = [];
  page.on('request', r => {
    if (r.method() === 'POST' && ehAcao(new URL(r.url()))) acoes.push(JSON.parse(r.postData() || '{}'));
  });
  return acoes;
}

const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });

async function gravarEmails(page: Page) {
  const emails: Array<Record<string, unknown>> = [];
  await page.route(
    url => url.pathname === '/api/mail',
    route => {
      if (route.request().method() === 'POST') emails.push(JSON.parse(route.request().postData() || '{}'));
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    }
  );
  return emails;
}

/**
 * F2.2b-1: o `email` que a ação `escrever` devolveu no modo solicitante (o servidor
 * enfileira o e-mail na MESMA gravação). Esperar a resposta ANTES do clique.
 */
function emailDaAcao(page: Page) {
  return page
    .waitForResponse(r => r.request().method() === 'POST' && ehAcao(new URL(r.url())))
    .then(async r => ((await r.json()) as { email?: { outboxKey?: string; semDestinatario?: boolean } }).email);
}

/** O item da fila que a ação criou: `emailOutbox/<OS>__<outboxKey>` (api/_lib/emailOutbox.js). */
const itemDaFila = async (id: string, outboxKey: string) => db().collection('emailOutbox').doc(`${id}__${outboxKey}`).get();

async function apagarItensDaFila(ids: string[]) {
  for (const id of ids) {
    const itens = await db().collection('emailOutbox').where('ticketId', '==', id).get();
    await Promise.all(itens.docs.map(d => d.ref.delete()));
  }
}

test.describe('Gestão (nova): o compositor do painel', () => {
  test.beforeEach(async () => {
    for (const [id, dias] of [[COMP_A, 5000], [COMP_B, 4999]] as const) {
      await semearOs(id, `E2E Gestão: compositor ${id}`, {
        status: 'Aguardando Parecer Técnico',
        stageEnteredAt: new Date(Date.now() - dias * 86_400_000),
        history: [{ id: `h-${id}`, type: 'customer', visibility: 'public', sender: 'Solicitante E2E', time: new Date(), text: 'abertura' }],
      });
    }
  });

  test.afterAll(async () => {
    for (const id of [COMP_A, COMP_B]) await db().recursiveDelete(db().collection('tickets').doc(id));
    await apagarItensDaFila([COMP_A, COMP_B]);
  });

  test('nota interna: R foca, Ctrl+Enter grava como interna, nenhum e-mail sai e a entrada aparece', async ({ page }) => {
    const emails = await gravarEmails(page);
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    const painel = painelDe(page, COMP_A);
    await expect(painel.getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    // Nota interna é o padrão. Sem aviso de "só a equipe vê" na tela (dono, 17/12): a etiqueta basta.
    await expect(painel.getByRole('radio', { name: 'Nota interna' })).toBeChecked();
    await expect(painel.getByText('só a equipe vê')).toHaveCount(0);

    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('r');
    await expect(campoDoCompositor(page, COMP_A)).toBeFocused();
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue('');

    const nota = `nota pela Gestão nova ${Date.now()}`;
    await page.keyboard.type(nota);
    await page.keyboard.press('Control+Enter');

    await expect(painel.getByText('Nota interna registrada. Ninguém foi notificado.')).toBeVisible({ timeout: 15000 });
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue('');
    await expect(painel.getByRole('listitem').filter({ hasText: nota }).getByText('Nota interna', { exact: true })).toBeVisible();

    const { embutidas, naSubcolecao } = await entradasDe(COMP_A, nota);
    expect(embutidas).toHaveLength(1);
    expect(embutidas[0]).toMatchObject({ type: 'internal', visibility: 'internal' });
    expect(naSubcolecao).toHaveLength(1);
    expect(naSubcolecao[0]).toMatchObject({ type: 'internal', visibility: 'internal', ticketId: COMP_A });
    expect(emails).toEqual([]);
  });

  /**
   * ⚠️ F2.2b-1: a tela mandava destinatário, cópia, gatilho e corpo ao `route=send`, e o
   * servidor confiava (C13). Agora o e-mail nasce na ação `escrever`, e daqui só sai QUAL
   * item da fila entregar.
   */
  test('solicitante: diz para quem vai, grava como pública e só pede a entrega do item da fila', async ({ page }) => {
    const emails = await gravarEmails(page);
    await db().collection('tickets').doc(COMP_A).update({ requesterCcEmails: ['copia.e2e@test.local'] });
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    const painel = painelDe(page, COMP_A);
    await expect(painel.getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    await escolherModo(page, COMP_A, 'Solicitante');
    // F3.3: as cópias viraram placas editáveis na linha "Para · Cc"; colado no botão fica a conta.
    await expect(painel.getByRole('list', { name: 'Cópias desta OS' }).getByRole('listitem')).toHaveText(['copia.e2e@test.local']);
    await expect(painel.getByText(/Vai por e-mail para solicitante@test\.local, com cópia para 1 pessoa/)).toBeVisible();

    const mensagem = `resposta pela Gestão nova ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(mensagem);
    const email = emailDaAcao(page);
    await painel.getByRole('button', { name: 'Enviar e-mail' }).click();
    const outboxKey = (await email)?.outboxKey;
    expect(outboxKey, 'a ação escrever devolve o item da fila').toBeTruthy();

    await expect(painel.getByText('Mensagem registrada e enviada.')).toBeVisible({ timeout: 15000 });
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue('');
    const { embutidas, naSubcolecao } = await entradasDe(COMP_A, mensagem);
    expect(embutidas).toHaveLength(1);
    expect(embutidas[0]).toMatchObject({ type: 'tech', visibility: 'public' });
    expect(naSubcolecao[0]).toMatchObject({ type: 'tech', visibility: 'public' });

    // Só QUAL item: nada de destinatário, gatilho, modelo, corpo ou HTML.
    expect(emails).toEqual([{ ticketId: COMP_A, outboxKey }]);
    expect((await itemDaFila(COMP_A, String(outboxKey))).exists).toBe(true);
  });

  test('solicitante com a entrega imediata caída: o aviso diz que o sistema tenta de novo, não "reenvie"', async ({ page }) => {
    const emails = await gravarEmails(page);
    // Registrada depois do `gravarEmails`, esta rota ganha no `route=send`: o pedido é
    // contado aqui e abortado (o `emails` de cima fica vazio).
    const pedidos: Array<Record<string, unknown>> = [];
    await page.route(
      url => url.pathname === '/api/mail' && url.searchParams.get('route') === 'send',
      route => {
        pedidos.push(JSON.parse(route.request().postData() || '{}'));
        return route.abort('failed');
      }
    );
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    const painel = painelDe(page, COMP_A);
    await expect(painel.getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    await escolherModo(page, COMP_A, 'Solicitante');
    const mensagem = `resposta com entrega caída ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(mensagem);
    const email = emailDaAcao(page);
    await painel.getByRole('button', { name: 'Enviar e-mail' }).click();
    const outboxKey = (await email)?.outboxKey;
    expect(outboxKey, 'a ação escrever devolve o item da fila').toBeTruthy();

    await expect(painel.getByText('Mensagem registrada. O e-mail não saiu agora; o sistema tenta de novo sozinho.')).toBeVisible({ timeout: 15000 });
    await expect(painel.getByText(/reenvi/i)).toHaveCount(0);
    // A mensagem está gravada, o texto saiu do compositor e o item continua na fila.
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue('');
    expect((await entradasDe(COMP_A, mensagem)).embutidas).toHaveLength(1);
    expect(pedidos).toEqual([{ ticketId: COMP_A, outboxKey }]);
    expect(emails).toEqual([]);
    expect((await itemDaFila(COMP_A, String(outboxKey))).exists).toBe(true);
  });

  test('limite de respostas (429): a mensagem diz o que é, o texto fica e nenhum e-mail é pedido', async ({ page }) => {
    const emails = await gravarEmails(page);
    await page.route(
      url => ehAcao(url),
      route =>
        route.request().method() === 'POST'
          ? route.fulfill({
              status: 429,
              contentType: 'application/json',
              body: '{"ok":false,"codigo":"limite-de-respostas","error":"limite"}',
            })
          : route.continue()
    );
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    const painel = painelDe(page, COMP_A);
    await expect(painel.getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    await escolherModo(page, COMP_A, 'Solicitante');
    const mensagem = `resposta acima do limite ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(mensagem);
    await painel.getByRole('button', { name: 'Enviar e-mail' }).click();

    await expect(painel.getByRole('alert')).toContainText('Limite de respostas por e-mail atingido. Aguarde alguns minutos.');
    await expect(painel.getByRole('alert')).toContainText('Seu texto foi mantido.');
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue(mensagem);
    await expect(painel.getByRole('button', { name: 'Enviar e-mail' })).toBeEnabled();
    expect(emails).toEqual([]);
  });

  test('erro no envio: a mensagem aparece, o texto fica e nada é gravado', async ({ page }) => {
    await gravarEmails(page);
    await page.route(
      url => ehAcao(url),
      route =>
        route.request().method() === 'POST'
          ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"falha de ensaio"}' })
          : route.continue()
    );
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    const painel = painelDe(page, COMP_A);
    await expect(painel.getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    const nota = `nota que não passa ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(nota);
    await painel.getByRole('button', { name: 'Registrar' }).click();

    await expect(painel.getByRole('alert')).toContainText('A mensagem não foi registrada: falha de ensaio Seu texto foi mantido.');
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue(nota);
    await expect(painel.getByRole('button', { name: 'Registrar' })).toBeEnabled();
    const { embutidas, naSubcolecao } = await entradasDe(COMP_A, nota);
    expect([...embutidas, ...naSubcolecao]).toEqual([]);
  });

  test('o rascunho é da OS: J/K e fechar o painel devolvem cada texto à sua OS', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    await expect(painelDe(page, COMP_A).getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    await campoDoCompositor(page, COMP_A).fill('rascunho de A');
    // Esc no campo só tira o foco: o painel com texto digitado não fecha.
    await page.keyboard.press('Escape');
    await expect(campoDoCompositor(page, COMP_A)).not.toBeFocused();
    await expect(painelDe(page, COMP_A)).toBeVisible();

    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${COMP_B}(&|$)`));
    await expect(campoDoCompositor(page, COMP_B)).toHaveValue('');
    await campoDoCompositor(page, COMP_B).fill('rascunho de B');
    await page.keyboard.press('Escape');

    await page.keyboard.press('k');
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue('rascunho de A');
    await page.keyboard.press('j');
    await expect(campoDoCompositor(page, COMP_B)).toHaveValue('rascunho de B');

    // Fechar o painel (o segundo Esc) também não perde: o rascunho mora na Gestão.
    await page.keyboard.press('Escape');
    await expect(painelDe(page, COMP_B)).toHaveCount(0);
    await page.locator(`tr[data-os="${COMP_A}"] button`).first().click();
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue('rascunho de A');
  });

  test('trocar de OS no meio do envio: grava na OS de onde saiu e não limpa o rascunho da outra', async ({ page }) => {
    let liberar: () => void = () => {};
    const liberado = new Promise<void>(resolve => (liberar = resolve));
    await page.route(
      url => ehAcao(url),
      async route => {
        await liberado;
        await route.continue();
      }
    );
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    await expect(painelDe(page, COMP_A).getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    const nota = `nota que sai da A ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(nota);
    await page.keyboard.press('Control+Enter');
    await expect(painelDe(page, COMP_A).getByRole('button', { name: 'Registrando…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${COMP_B}(&|$)`));
    await campoDoCompositor(page, COMP_B).fill('rascunho de B');
    // Um envio de cada vez: a B espera, e diz por quê.
    await expect(painelDe(page, COMP_B).getByText(`A mensagem da ${COMP_A} ainda está saindo`)).toBeVisible();
    await expect(painelDe(page, COMP_B).getByRole('button', { name: 'Registrar' })).toBeDisabled();

    liberar();
    await expect.poll(async () => (await entradasDe(COMP_A, nota)).embutidas.length, { timeout: 15000 }).toBe(1);
    // O envio da A terminou na tela (a vez foi liberada) antes de olhar a B.
    await expect(painelDe(page, COMP_B).getByText(`A mensagem da ${COMP_A} ainda está saindo`)).toHaveCount(0, { timeout: 15000 });
    // O rascunho da B primeiro: limpo por engano, o botão também desligaria, e o motivo sumiria.
    await expect(campoDoCompositor(page, COMP_B)).toHaveValue('rascunho de B');
    await expect(painelDe(page, COMP_B).getByRole('button', { name: 'Registrar' })).toBeEnabled({ timeout: 15000 });
    const naB = await entradasDe(COMP_B, nota);
    expect([...naB.embutidas, ...naB.naSubcolecao]).toEqual([]);

    await page.keyboard.press('Escape');
    await page.keyboard.press('k');
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue('');
    await expect(painelDe(page, COMP_A).getByText('Nota interna registrada. Ninguém foi notificado.')).toBeVisible();
  });

  test('trocar de OS no meio de uma resposta ao solicitante: o e-mail vai ao solicitante da OS de onde saiu', async ({ page }) => {
    // A B tem OUTRO solicitante: se o e-mail seguisse a OS da tela, ele iria para cá.
    await db().collection('tickets').doc(COMP_B).update({ requesterEmail: 'outro.solicitante@test.local' });
    const emails = await gravarEmails(page);
    let liberar: () => void = () => {};
    const liberado = new Promise<void>(resolve => (liberar = resolve));
    await page.route(
      url => ehAcao(url),
      async route => {
        await liberado;
        await route.continue();
      }
    );
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    await expect(painelDe(page, COMP_A).getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    await escolherModo(page, COMP_A, 'Solicitante');
    const mensagem = `resposta que sai da A ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(mensagem);
    await page.keyboard.press('Control+Enter');
    await expect(painelDe(page, COMP_A).getByRole('button', { name: 'Enviando…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${COMP_B}(&|$)`));
    await expect(campoDoCompositor(page, COMP_B)).toBeVisible();

    liberar();
    await expect.poll(() => emails.length, { timeout: 15000 }).toBe(1);
    // F2.2b-1: o destinatário é do servidor; a tela só diz de qual OS é o item.
    expect(Object.keys(emails[0]).sort()).toEqual(['outboxKey', 'ticketId']);
    expect(emails[0].ticketId).toBe(COMP_A);
    expect(JSON.stringify(emails[0])).not.toContain('outro.solicitante@test.local');
    const naA = await entradasDe(COMP_A, mensagem);
    expect(naA.embutidas).toHaveLength(1);
    expect(naA.embutidas[0]).toMatchObject({ type: 'tech', visibility: 'public' });
    const naB = await entradasDe(COMP_B, mensagem);
    expect([...naB.embutidas, ...naB.naSubcolecao]).toEqual([]);
  });

  test('anexo que não sobe: nada é gravado, e o texto e o anexo ficam', async ({ page }) => {
    const acoes = acoesPedidas(page);
    await page.route(
      url => url.pathname === '/api/attachments',
      route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"upload de ensaio falhou"}' })
    );
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    const painel = painelDe(page, COMP_A);
    await expect(painel.getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    const nota = `nota com anexo que falha ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(nota);
    await painel.locator('input[type=file]').setInputFiles(pdf('falha.pdf'));
    await painel.getByRole('button', { name: 'Registrar' }).click();

    await expect(painel.getByRole('alert')).toBeVisible({ timeout: 15000 });
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue(nota);
    await expect(painel.locator('form').getByText('falha.pdf')).toBeVisible();
    expect(acoes).toEqual([]);
    const { embutidas, naSubcolecao } = await entradasDe(COMP_A, nota);
    expect([...embutidas, ...naSubcolecao]).toEqual([]);
  });

  test('onze anexos: a tela barra antes de subir qualquer um', async ({ page }) => {
    const acoes = acoesPedidas(page);
    const uploads: string[] = [];
    page.on('request', r => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/attachments') uploads.push(r.url());
    });
    await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
    const painel = painelDe(page, COMP_A);
    await expect(painel.getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

    const nota = `nota com onze anexos ${Date.now()}`;
    await campoDoCompositor(page, COMP_A).fill(nota);
    await painel.locator('input[type=file]').setInputFiles(Array.from({ length: 11 }, (_, i) => pdf(`onze-${i}.pdf`)));
    await painel.getByRole('button', { name: 'Registrar' }).click();

    await expect(painel.getByRole('alert')).toContainText('limite é 10 por mensagem');
    await expect(campoDoCompositor(page, COMP_A)).toHaveValue(nota);
    await page.waitForTimeout(1000);
    expect(uploads).toEqual([]);
    expect(acoes).toEqual([]);
  });

  /**
   * ⚠️ AUDITORIA DA F2.1c: a chave de idempotência era uma só e se perdia ao trocar de OS
   * ou fechar o painel, enquanto o rascunho sobrevivia. Resposta perdida (o servidor gravou,
   * a tela não soube), ida e volta, reenvio: a entrada aparecia DUAS vezes.
   */
  for (const caminho of ['fechar e reabrir o painel', 'ir à B, enviar lá e voltar'] as const) {
    test(`resposta perdida e reenvio depois de ${caminho}: uma entrada só`, async ({ page }) => {
      let pedidos = 0;
      await page.route(
        url => ehAcao(url),
        async route => {
          pedidos += 1;
          if (pedidos === 1) {
            // O servidor grava; a resposta não chega à tela.
            await route.fetch();
            return route.abort('failed');
          }
          return route.continue();
        }
      );
      await entrarPeloLink(page, `/?view=gestao&os=${COMP_A}`, adminEmail);
      await expect(painelDe(page, COMP_A).getByText(`E2E Gestão: compositor ${COMP_A}`)).toBeVisible({ timeout: 20000 });

      const nota = `nota de resposta perdida ${Date.now()}`;
      await campoDoCompositor(page, COMP_A).fill(nota);
      await painelDe(page, COMP_A).getByRole('button', { name: 'Registrar' }).click();
      await expect(painelDe(page, COMP_A).getByRole('alert')).toContainText('O servidor não respondeu', { timeout: 15000 });
      await expect.poll(async () => (await entradasDe(COMP_A, nota)).embutidas.length).toBe(1);
      await page.locator('body').click({ position: { x: 5, y: 5 } });

      if (caminho === 'fechar e reabrir o painel') {
        await page.keyboard.press('Escape');
        await expect(painelDe(page, COMP_A)).toHaveCount(0);
        await page.locator(`tr[data-os="${COMP_A}"] button`).first().click();
      } else {
        await page.keyboard.press('j');
        await expect(page).toHaveURL(new RegExp(`[?&]os=${COMP_B}(&|$)`));
        await campoDoCompositor(page, COMP_B).fill('nota da B no meio');
        await painelDe(page, COMP_B).getByRole('button', { name: 'Registrar' }).click();
        await expect(painelDe(page, COMP_B).getByText('Nota interna registrada.', { exact: false })).toBeVisible({ timeout: 15000 });
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('k');
      }
      await expect(campoDoCompositor(page, COMP_A)).toHaveValue(nota);
      await painelDe(page, COMP_A).getByRole('button', { name: 'Registrar' }).click();

      await expect(painelDe(page, COMP_A).getByText('Nota interna registrada. Ninguém foi notificado.')).toBeVisible({ timeout: 15000 });
      const { embutidas, naSubcolecao } = await entradasDe(COMP_A, nota);
      expect(embutidas).toHaveLength(1);
      expect(naSubcolecao).toHaveLength(1);
    });
  }
});

/**
 * AS AÇÕES DO PAINEL (F2.1d): trocar etapa, atribuir e "combinar" abrem modais, que desde a
 * F2.1e são os da Gestão nova (`ModalTrocarEtapa`, `ModalAtribuir`, `ModalQuandoAnda`);
 * a goteira se aperta na linha e no painel; a encerrada diz "como fechou" e reabre; o
 * "PDF da lista" leva as OS da tela e o recorte. Os testes conferem o DOCUMENTO.
 */
const ETAPA_OS = 'OS-99581';
const DONO_OS = 'OS-99582';
const AGUA_OS = 'OS-99583';
const SUSP_OS = 'OS-99584';
const FECHADA_OS = 'OS-99585';
const ACOES_OS = [ETAPA_OS, DONO_OS, AGUA_OS, SUSP_OS, FECHADA_OS];
// Classificada: sem isso a OS fica travada, e sair do Parecer pede classificação.
const CLASSIFICADA = { macroServiceId: 'm-e2e', macroServiceName: 'Civil', serviceCatalogId: 's-e2e', serviceCatalogName: 'Pintura' };
const lerOs = async (id: string) => (await db().collection('tickets').doc(id).get()).data() || {};
const entradasDeAgua = async (id: string) =>
  (((await lerOs(id)).history || []) as Array<Record<string, unknown>>).filter(e => e.type === 'system' && /goteira/.test(String(e.text)));
const botaoDaAcao = (page: Page, id: string, nome: string) => painelDe(page, id).getByRole('button', { name: nome, exact: true });

test.describe('Gestão (nova): as ações do painel', () => {
  test.beforeAll(async () => {
    // A classificação é conferida no CATÁLOGO (no modal e no servidor): ids soltos não bastam.
    await db().collection('macroServices').doc(CLASSIFICADA.macroServiceId).set({ name: CLASSIFICADA.macroServiceName, active: true });
    await db()
      .collection('serviceCatalog')
      .doc(CLASSIFICADA.serviceCatalogId)
      .set({ name: CLASSIFICADA.serviceCatalogName, macroServiceId: CLASSIFICADA.macroServiceId, active: true });
  });

  test.beforeEach(async ({ page }) => {
    // Em orçamento e classificada: avançar (Contratação) é etapa interna, sem aviso nem motivo.
    // Com local: sem ele, avançar pede Ambiente e Andar e não grava no clique.
    await semearOs(ETAPA_OS, 'E2E Gestão: troca de etapa', {
      ...CLASSIFICADA,
      ambientes: ['recepcao'],
      andar: 'terreo',
      stageEnteredAt: new Date(Date.now() - 3 * 86_400_000),
    });
    await semearOs(DONO_OS, 'E2E Gestão: atribuir e combinar', { ...CLASSIFICADA, responsible: null, nextAction: null });
    await semearOs(AGUA_OS, 'E2E Gestão: água', { ...CLASSIFICADA, waterIssue: false });
    await semearOs(SUSP_OS, 'E2E Gestão: suspensa', {
      ...CLASSIFICADA,
      attention: { state: 'suspensa', reason: 'outro', note: 'e2e', reviewAt: new Date(Date.now() + 10 * 86_400_000) },
    });
    await semearOs(FECHADA_OS, 'E2E Gestão: encerrada', {
      ...CLASSIFICADA,
      status: 'Encerrada',
      closedAt: new Date('2026-12-05T15:00:00Z'),
      stageEnteredAt: new Date('2026-12-05T15:00:00Z'),
      time: new Date('2026-11-20T12:00:00Z'),
      avaliacao: { resolveu: false, nota: 2, em: new Date('2026-12-06T12:00:00Z') },
    });
    // Nenhum e-mail sai daqui: os testes são sobre o documento.
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    for (const id of ACOES_OS) await db().recursiveDelete(db().collection('tickets').doc(id));
    await db().collection('macroServices').doc(CLASSIFICADA.macroServiceId).delete();
    await db().collection('serviceCatalog').doc(CLASSIFICADA.serviceCatalogId).delete();
  });

  test('E, Enter: avança uma casa para etapa interna em dois toques, sem motivo; o foco não está no X', async ({ page }) => {
    const acoes = acoesPedidas(page);
    await entrarPeloLink(page, `/?view=gestao&os=${ETAPA_OS}`, adminEmail);
    const painel = painelDe(page, ETAPA_OS);
    await expect(painel.getByText('E2E Gestão: troca de etapa')).toBeVisible({ timeout: 20000 });
    await page.locator('body').click({ position: { x: 5, y: 5 } });

    await page.keyboard.press('e');
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await expect(dialogo).toBeVisible();
    // ⚠️ O foco inicial é o "Avançar" (no modal antigo era o X, e o Enter fechava).
    await expect(dialogo.getByRole('button', { name: /^Avançar · Contratação$/ })).toBeFocused();
    await expect(dialogo.getByRole('button', { name: 'Fechar (Esc)' })).not.toBeFocused();
    await page.keyboard.press('Enter');

    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(ETAPA_OS)).status, { timeout: 15000 }).toBe('Aguardando Anexo de Contrato');
    expect(acoes).toHaveLength(1);
    expect(acoes[0].dados).toMatchObject({ etapa: 'Contratação', de: 'Em orçamento', avisar: false });
    expect(acoes[0].dados).not.toHaveProperty('motivo');
    await expect(botaoDaAcao(page, ETAPA_OS, 'Trocar etapa')).toBeFocused();
    await expect(page.locator(`tr[data-os="${ETAPA_OS}"]`)).toContainText('Contratação');
  });

  test('Esc, Esc com a gravação no ar: o modal fica e mostra a recusa do servidor', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${ETAPA_OS}`, adminEmail);
    await expect(painelDe(page, ETAPA_OS).getByText('E2E Gestão: troca de etapa')).toBeVisible({ timeout: 20000 });
    await page.route(
      url => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao',
      async route => {
        if (route.request().method() !== 'POST') return route.continue();
        await new Promise(fim => setTimeout(fim, 2500));
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ ok: false, codigo: 'transicao-nao-permitida', error: 'Transição não permitida.' }) });
      }
    );
    await botaoDaAcao(page, ETAPA_OS, 'Trocar etapa').click();
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await dialogo.getByRole('button', { name: 'Aguardando Execução', exact: true }).click();
    // ⚠️ NADA de ler a página entre os dois Esc (auditor): qualquer `evaluate`/`count` dá
    // ativação de usuário ao Chrome, e aí o 2º Esc não fecha à força — o teste passaria à toa.
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await expect(dialogo.getByText('A etapa não mudou')).toBeVisible({ timeout: 10000 });
    expect((await lerOs(ETAPA_OS)).status).toBe('Aguardando Orçamento');
  });

  test('atalhos 1–6: o número é a etapa; no campo o dígito é texto; a etapa atual não faz nada', async ({ page }) => {
    const acoes = acoesPedidas(page);
    await entrarPeloLink(page, `/?view=gestao&os=${ETAPA_OS}`, adminEmail);
    await expect(painelDe(page, ETAPA_OS).getByText('E2E Gestão: troca de etapa')).toBeVisible({ timeout: 20000 });
    await botaoDaAcao(page, ETAPA_OS, 'Trocar etapa').click();
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await expect(dialogo.getByRole('button', { name: /^Avançar · Contratação$/ })).toHaveAttribute('aria-keyshortcuts', '4');

    // Em orçamento é a etapa atual: o 3 não está oferecido. O 1 volta e abre o motivo.
    await page.keyboard.press('3');
    await expect(dialogo.getByPlaceholder('Uma linha basta')).toHaveCount(0);
    await page.keyboard.press('1');
    const motivo = dialogo.getByPlaceholder('Uma linha basta');
    await expect(motivo).toBeFocused();
    await page.keyboard.press('2');
    await expect(motivo).toHaveValue('2');
    await expect(dialogo.getByRole('button', { name: /^Nova OS/ })).toHaveAttribute('aria-pressed', 'true');
    expect(acoes).toHaveLength(0);

    // Pular adiante pelo número grava no clique, como o botão.
    await dialogo.getByRole('button', { name: /^Nova OS/ }).focus();
    await page.keyboard.press('5');
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(ETAPA_OS)).status, { timeout: 15000 }).toBe('Aguardando Execução');
    expect(acoes).toHaveLength(1);
    expect(acoes[0].dados).toMatchObject({ etapa: 'Aguardando Execução', de: 'Em orçamento' });
    expect(acoes[0].dados).not.toHaveProperty('motivo');
  });

  test('pular adiante grava no clique, sem motivo; voltar exige o motivo e o grava', async ({ page }) => {
    const acoes = acoesPedidas(page);
    await entrarPeloLink(page, `/?view=gestao&os=${ETAPA_OS}`, adminEmail);
    const painel = painelDe(page, ETAPA_OS);
    await expect(painel.getByText('E2E Gestão: troca de etapa')).toBeVisible({ timeout: 20000 });
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });

    // Em orçamento → Aguardando Execução: pula Contratação, etapa interna, nada a pedir.
    await botaoDaAcao(page, ETAPA_OS, 'Trocar etapa').click();
    await dialogo.getByRole('button', { name: 'Aguardando Execução', exact: true }).click();
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(ETAPA_OS)).status, { timeout: 15000 }).toBe('Aguardando Execução');
    expect(acoes[0].dados).toMatchObject({ etapa: 'Aguardando Execução', de: 'Em orçamento' });
    expect(acoes[0].dados).not.toHaveProperty('motivo');

    // Aguardando Execução → Em análise: voltar pede o porquê, com o foco nele.
    await botaoDaAcao(page, ETAPA_OS, 'Trocar etapa').click();
    await dialogo.getByRole('button', { name: /Em análise…$/ }).click();
    const porque = dialogo.getByLabel(/^Por que voltar\?/);
    await expect(porque).toBeFocused();
    // Enter sem motivo: diz o que falta e não grava.
    await page.keyboard.press('Enter');
    await expect(dialogo.getByRole('alert')).toContainText('Diga o porquê');
    expect(acoes).toHaveLength(1);
    const motivo = `volta para a análise ${Date.now()}`;
    await porque.fill(motivo);
    await page.keyboard.press('Enter');
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(ETAPA_OS)).status, { timeout: 15000 }).toBe('Aguardando Parecer Técnico');
    const historia = ((await lerOs(ETAPA_OS)).history || []) as Array<Record<string, unknown>>;
    expect(historia.filter(e => e.motivo === motivo)).toHaveLength(1);
  });

  test('atribuir: "Eu" vem primeiro, e clicar no nome já grava, com a entrada no histórico', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${DONO_OS}`, adminEmail);
    const painel = painelDe(page, DONO_OS);
    await expect(painel.getByText('E2E Gestão: atribuir e combinar')).toBeVisible({ timeout: 20000 });
    await expect(painel.getByText('Sem responsável')).toBeVisible();

    const atribuir = botaoDaAcao(page, DONO_OS, 'Atribuir');
    await atribuir.click();
    const dono = page.getByRole('dialog', { name: 'Responsável pela OS' });
    await expect(dono.getByRole('button', { name: /^Eu · / })).toBeFocused();
    // Sem "Salvar": o clique no nome grava.
    await expect(dono.getByRole('button', { name: 'Salvar' })).toHaveCount(0);
    await dono.getByRole('button', { name: 'Gestor E2E', exact: true }).click();
    await expect(dono).toHaveCount(0);
    await expect(atribuir).toBeFocused();
    await expect.poll(async () => (await lerOs(DONO_OS)).responsible?.email, { timeout: 15000 }).toBe(managerEmail);
    const entradas = (((await lerOs(DONO_OS)).history || []) as Array<Record<string, unknown>>).filter(e =>
      String(e.text).startsWith('Responsável pela OS: Gestor E2E')
    );
    expect(entradas).toHaveLength(1);
    expect(entradas[0]).toMatchObject({ type: 'system', visibility: 'internal' });
    await expect(painel.getByText('Com Gestor E2E')).toBeVisible();

    // A tecla A abre o mesmo modal; "Tirar responsável" grava a remoção.
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('a');
    await dono.getByRole('button', { name: 'Tirar responsável' }).click();
    await expect.poll(async () => (await lerOs(DONO_OS)).responsible ?? null, { timeout: 15000 }).toBeNull();
  });

  test('"Assumir" na placa "Sem responsável" grava a pessoa logada num clique', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${DONO_OS}`, adminEmail);
    const painel = painelDe(page, DONO_OS);
    await expect(painel.getByText('Sem responsável')).toBeVisible({ timeout: 20000 });
    await painel.getByRole('button', { name: 'Assumir', exact: true }).click();
    await expect.poll(async () => (await lerOs(DONO_OS)).responsible?.email, { timeout: 15000 }).toBe(adminEmail);
    await expect(painel.getByRole('button', { name: 'Assumir', exact: true })).toHaveCount(0);
    await expect(botaoDaAcao(page, DONO_OS, 'Atribuir')).toBeFocused();
  });

  test('quando anda: a sugestão nunca é passado, gravar no passado é recusado, e suspender exige escolher o motivo', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${DONO_OS}`, adminEmail);
    const painel = painelDe(page, DONO_OS);
    await expect(painel.getByText('E2E Gestão: atribuir e combinar')).toBeVisible({ timeout: 20000 });

    const combinar = painel.getByRole('button', { name: 'Combinar', exact: true });
    await combinar.click();
    const modal = page.getByRole('dialog', { name: 'Quando anda' });
    const oQueCampo = modal.getByLabel('O que vai acontecer');
    await expect(oQueCampo).toBeFocused();
    const quando = modal.getByLabel('Data e hora da próxima ação');
    // A data sugerida já está no futuro (o "Hoje 14h" antigo nascia vencido à tarde).
    const sugerida = await quando.inputValue();
    expect(new Date(sugerida).getTime()).toBeGreaterThan(Date.now());

    const oQue = `cobrar o eletricista ${Date.now()}`;
    await oQueCampo.fill(oQue);
    await quando.fill('2026-01-05T09:00');
    await oQueCampo.press('Enter');
    await expect(modal.getByRole('alert')).toContainText('já passou');
    expect((await lerOs(DONO_OS)).nextAction ?? null).toBeNull();

    await modal.getByRole('button', { name: 'Amanhã 9h' }).click();
    await oQueCampo.press('Enter');
    await expect(modal).toHaveCount(0);
    await expect(combinar).toHaveCount(0);
    await expect.poll(async () => (await lerOs(DONO_OS)).nextAction?.what, { timeout: 15000 }).toBe(oQue);
    const due = (await lerOs(DONO_OS)).nextAction.dueAt;
    expect((due.toDate ? due.toDate() : new Date(due)).getTime()).toBeGreaterThan(Date.now());
    await expect(painel.getByText(oQue)).toBeVisible();

    // Suspender: nada vem marcado, e sem escolha não grava.
    await painel.getByRole('button', { name: 'Mudar', exact: true }).click();
    await modal.getByRole('button', { name: 'Suspender…' }).click();
    for (const radio of await modal.getByRole('radio').all()) await expect(radio).not.toBeChecked();
    await modal.getByRole('button', { name: 'Suspender', exact: true }).click();
    await expect(modal.getByRole('alert')).toContainText('Escolha por que a OS fica parada');
    expect((await lerOs(DONO_OS)).attention ?? null).toBeNull();
    await modal.getByText('Aguardando terceiro', { exact: true }).click();
    await modal.getByRole('button', { name: 'Suspender', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => (await lerOs(DONO_OS)).attention?.reason, { timeout: 15000 }).toBe('aguardando-terceiro');

    // Suspensa: o modal abre no "Retomar agora", com o foco nele.
    await painel.getByRole('button', { name: 'Mudar', exact: true }).click();
    await expect(modal.getByRole('button', { name: 'Retomar agora' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => (await lerOs(DONO_OS)).attention ?? null, { timeout: 15000 }).toBeNull();
  });

  test('encerrada: "Como fechou" no lugar do quando anda; Reabrir principal se não resolveu, e pede o motivo', async ({ page }) => {
    const acoes = acoesPedidas(page);
    await entrarPeloLink(page, `/?view=gestao&os=${FECHADA_OS}`, adminEmail);
    const painel = painelDe(page, FECHADA_OS);
    await expect(painel.getByText('E2E Gestão: encerrada')).toBeVisible({ timeout: 20000 });
    await expect(painel.getByText(/Como fechou\s*Concluída em 05\/12\/2026 · avaliação: não resolveu · nota 2 de 5/)).toBeVisible();
    await expect(painel.getByText('Quando anda')).toHaveCount(0);
    await expect(painel.getByRole('button', { name: /combinar|mudar/i })).toHaveCount(0);
    await expect(botaoDaAcao(page, FECHADA_OS, 'Atribuir')).toHaveCount(0);
    await expect(botaoDaAcao(page, FECHADA_OS, 'Trocar etapa')).toHaveCount(0);
    // Encerrada não tem goteira para apertar: o aviso de chuva só lê OS abertas.
    await expect(painel.getByRole('button', { name: /goteira/i })).toHaveCount(0);
    // Não resolveu: o Reabrir é a ação principal, a primeira da linha.
    const reabrir = botaoDaAcao(page, FECHADA_OS, 'Reabrir');
    await expect(painel.locator('[data-acao-da-os="etapa"]')).toHaveText('Reabrir');
    await expect(reabrir).toHaveClass(/bg-sv-azul/);

    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('e');
    const dialogo = page.getByRole('dialog', { name: 'Reabrir a OS' });
    await expect(dialogo).toBeVisible();
    // Só destinos de reabertura: nada de Concluir nem de Cancelar.
    await expect(dialogo.getByRole('button', { name: /^Concluir/ })).toHaveCount(0);
    await expect(dialogo.getByRole('button', { name: /Cancelar OS/ })).toHaveCount(0);
    const porque = dialogo.getByLabel(/^Por que reabrir\?/);
    await expect(porque).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialogo.getByRole('alert')).toContainText('Diga o porquê');
    expect(acoes).toHaveLength(0);
    const motivo = `o solicitante disse que não resolveu ${Date.now()}`;
    await porque.fill(motivo);
    await page.keyboard.press('Enter');
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(FECHADA_OS)).status, { timeout: 15000 }).toBe('Em andamento');
    expect(acoes[0].dados).toMatchObject({ etapa: 'Em execução', de: 'Concluída', motivo });
    // Reabriu: o Reabrir sumiu, e o foco foi para a 1ª ação do painel, não para o body.
    await expect(botaoDaAcao(page, FECHADA_OS, 'Trocar etapa')).toBeFocused();
  });

  test('tecla E abre o modal; com ele aberto J/K/A/R não agem; Esc fecha só o modal e o foco volta', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${ETAPA_OS}`, adminEmail);
    const painel = painelDe(page, ETAPA_OS);
    await expect(painel.getByText('E2E Gestão: troca de etapa')).toBeVisible({ timeout: 20000 });
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(1);
    await page.locator('body').click({ position: { x: 5, y: 5 } });

    await page.keyboard.press('e');
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await expect(dialogo).toBeVisible();
    const url = page.url();
    for (const tecla of ['j', 'k', 'j', 'a', 'r']) await page.keyboard.press(tecla);
    await page.waitForTimeout(300);
    expect(page.url()).toBe(url);
    await expect(dialogo).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Responsável pela OS' })).toHaveCount(0);
    await expect(campoDoCompositor(page, ETAPA_OS)).not.toBeFocused();
    // O Tab dá a volta dentro do modal: nunca chega à lista por trás.
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('dialog')))).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(dialogo).toHaveCount(0);
    await expect(painel).toBeVisible();
    expect(page.url()).toBe(url);
    await expect(botaoDaAcao(page, ETAPA_OS, 'Trocar etapa')).toBeFocused();
    expect((await lerOs(ETAPA_OS)).status).toBe('Aguardando Orçamento');
  });

  test('goteira na linha: dois cliques seguidos gravam uma vez, e a linha não é selecionada', async ({ page }) => {
    await entrarPeloLink(page, '/?view=gestao', adminEmail);
    const linha = page.locator(`tr[data-os="${AGUA_OS}"]`);
    await expect(linha).toHaveCount(1, { timeout: 20000 });
    const gota = linha.getByRole('button', { name: `Goteira na ${AGUA_OS}` });
    await expect(gota).toHaveAttribute('aria-pressed', 'false');

    // Um clique por vez por OS: o segundo, com o primeiro no ar, não desfaz o primeiro.
    await gota.dblclick();
    await expect(gota).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await lerOs(AGUA_OS)).waterIssue, { timeout: 15000 }).toBe(true);
    await page.waitForTimeout(1000);
    expect((await lerOs(AGUA_OS)).waterIssue).toBe(true);
    const entradas = await entradasDeAgua(AGUA_OS);
    expect(entradas).toHaveLength(1);
    expect(entradas[0]).toMatchObject({ text: 'Marcado risco de goteira/infiltração.', visibility: 'internal' });
    // Quem marcou: o servidor carimba o papel junto do nome ("Admin Teste (Admin)").
    expect(String(entradas[0].sender)).toContain('Admin Teste');
    // A goteira não abre a OS.
    await expect(page).not.toHaveURL(/[?&]os=/);
    await expect(painelDe(page, AGUA_OS)).toHaveCount(0);

    // No painel, marcada é a placa azul que se aperta para desmarcar; desmarcada, vira
    // o "Marcar goteira", e o foco acompanha o controle que trocou de lugar.
    await linha.locator('td').first().getByRole('button').click();
    const placa = painelDe(page, AGUA_OS).getByRole('button', { name: 'Goteira', exact: true });
    await expect(placa).toHaveAttribute('aria-pressed', 'true');
    await placa.click();
    const marcar = painelDe(page, AGUA_OS).getByRole('button', { name: 'Marcar goteira' });
    await expect(marcar).toBeFocused();
    await expect(placa).toHaveCount(0);
    await expect(gota).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await lerOs(AGUA_OS)).waterIssue, { timeout: 15000 }).toBe(false);
    await expect.poll(async () => (await entradasDeAgua(AGUA_OS)).length, { timeout: 15000 }).toBe(2);
    expect((await entradasDeAgua(AGUA_OS))[1]).toMatchObject({ text: 'Desmarcado risco de goteira/infiltração.' });
  });

  test('goteira que não grava: volta atrás e diz, sem window.alert', async ({ page }) => {
    const dialogos: string[] = [];
    page.on('dialog', d => {
      dialogos.push(d.message());
      void d.dismiss();
    });
    await page.route(
      url => url.pathname === '/api/tickets',
      route =>
        route.request().method() === 'PATCH'
          ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"ensaio"}' })
          : route.continue()
    );
    await entrarPeloLink(page, `/?view=gestao&os=${AGUA_OS}`, adminEmail);
    const marcar = painelDe(page, AGUA_OS).getByRole('button', { name: 'Marcar goteira' });
    await expect(marcar).toBeVisible({ timeout: 20000 });
    await marcar.click();
    await expect(page.getByRole('alert').filter({ hasText: `A goteira da ${AGUA_OS} não mudou` })).toBeVisible({ timeout: 15000 });
    await expect(marcar).toBeVisible();
    await expect(painelDe(page, AGUA_OS).getByRole('button', { name: 'Goteira', exact: true })).toHaveCount(0);
    expect(dialogos).toEqual([]);
    expect((await lerOs(AGUA_OS)).waterIssue).toBe(false);
  });

  test('PDF da lista: as OS da tela, na ordem da tela, e o recorte escrito no papel', async ({ page }) => {
    const pedidos: Array<{ linhas: string[][]; filtros: Record<string, unknown>; total: number }> = [];
    const papeis: string[] = [];
    await page.route(
      url => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'lista-pdf',
      async route => {
        pedidos.push(JSON.parse(route.request().postData() || '{}'));
        const resposta = await route.fetch();
        const corpo = await resposta.body();
        papeis.push(textoDoPdf(corpo));
        await route.fulfill({ response: resposta, body: corpo });
      }
    );
    await entrarPeloLink(page, '/?view=gestao', adminEmail);
    await expect.poll(() => linhas(page).count(), { timeout: 20000 }).toBeGreaterThan(1);
    const pdf = page.getByRole('button', { name: 'PDF da lista' });

    // O recorte das suspensas.
    await page.getByRole('toolbar', { name: 'Filtrar a lista de OS' }).getByRole('button', { name: /^Suspensas/ }).click();
    await expect(page.locator(`tr[data-os="${SUSP_OS}"]`)).toHaveCount(1);
    const naTela = await page.locator('table tbody tr[data-os]').evaluateAll(trs => trs.map(t => t.getAttribute('data-os')));
    expect(naTela.length).toBeGreaterThan(0);
    await pdf.click();
    await expect.poll(() => papeis.length, { timeout: 15000 }).toBe(1);
    expect(pedidos[0].linhas.map(l => l[0])).toEqual(naTela);
    expect(pedidos[0].filtros).toEqual({
      sede: [], etapa: [], travadas: false, suspensas: true, agua: false, semResponsavel: false, minhas: false,
      mostrarEncerradas: false, ordem: 'fila',
    });
    expect(papeis[0]).toContain('Somente suspensas');
    expect(papeis[0]).toContain(`${naTela.length} de`);
    expect(papeis[0]).toContain(SUSP_OS);

    // Com busca, só a busca: a placa marcada não foi aplicada e não vai ao papel.
    await page.getByRole('combobox', { name: /^Buscar em todas as OS/ }).fill(AGUA_OS);
    await expect.poll(() => linhas(page).count()).toBe(1);
    await pdf.click();
    await expect.poll(() => papeis.length, { timeout: 15000 }).toBe(2);
    expect(pedidos[1].linhas.map(l => l[0])).toEqual([AGUA_OS]);
    expect(pedidos[1].filtros).toEqual({ busca: AGUA_OS, mostrarEncerradas: true, ordem: 'fila' });
    expect(papeis[1]).toContain(`Busca: "${AGUA_OS}"`);
    expect(papeis[1]).not.toContain('Somente suspensas');

    // Lista vazia: o botão desliga, e nenhum papel de zero OS é pedido.
    await page.getByRole('combobox', { name: /^Buscar em todas as OS/ }).fill('zzqqxx-nada-existe');
    await expect.poll(() => linhas(page).count()).toBe(0);
    await expect(pdf).toBeDisabled();
    expect(pedidos).toHaveLength(2);
  });
});
