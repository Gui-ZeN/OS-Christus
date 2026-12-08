import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';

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
  await page.goto(url);
  await page.getByLabel('E-mail institucional').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
}

async function abrirGestaoNova(page: Page) {
  await page.getByTitle('Gestão (nova)', { exact: true }).click();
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
    await primeira.getByRole('button', { name: new RegExp(id) }).click();

    await expect(page).toHaveURL(new RegExp(`[?&]os=${id}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page).toHaveURL(new RegExp(`[?&]os=${id}(&|$)`));
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();
    await expect(page.locator(`tr[data-os="${id}"] button[aria-current="true"]`)).toBeVisible();

    // Sair da tela leva o parâmetro embora: ele é da Gestão, não do app.
    await page.getByTitle('Caixa de Entrada', { exact: true }).click();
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

  test('o link copiado leva a tela junto: abre a Gestão e a OS em outra sessão', async ({ page, browser }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirGestaoNova(page);
    await expect.poll(() => linhas(page).count()).toBeGreaterThan(0);
    const id = (await linhas(page).first().getAttribute('data-os'))!;
    await linhas(page).first().getByRole('button').first().click();
    await expect(page).toHaveURL(/[?&]view=gestao(&|$)/);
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
    await expect(page.getByTitle('Sair', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Painel de Tickets da Minha Estrutura' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]os=/);
  });

  test('o papel aposentado (Diretor) não entra, nem pela URL da Gestão', async ({ page }) => {
    await entrarPeloLink(page, '/?view=gestao&os=OS-0001', directorEmail);
    await expect(page.getByText(/não existe mais no sistema/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByTitle('Gestão (nova)', { exact: true })).toHaveCount(0);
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
    // Nesta fatia o painel só lê: nenhuma ação, nem desligada.
    await expect(painel.getByRole('button', { name: /trocar etapa|atribuir|registrar|escrever/i })).toHaveCount(0);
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

  test('o Usuario não vê o item no menu e é mandado embora pela URL', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    await expect(page.getByTitle('Gestão (nova)', { exact: true })).toHaveCount(0);

    await page.goto('/?view=gestao&os=OS-0007');
    await expect(page.getByRole('heading', { name: 'Painel de Tickets da Minha Estrutura' })).toBeVisible({ timeout: 20000 });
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

  /**
   * ⚠️ O "carregar anteriores" saiu da InboxView para um hook que as duas telas usam.
   * A Caixa precisa continuar igual: primeira página pelo gatilho dela (o do contexto),
   * a anterior pelo botão.
   */
  test('na Caixa, o "carregar anteriores" continua trazendo a entrada mais antiga', async ({ page }) => {
    const primeiras: string[] = [];
    page.on('request', r => {
      if (pedidoDaPrimeiraPagina(new URL(r.url()))) primeiras.push(r.url());
    });
    await loginWithPassword(page, adminEmail, password);
    await page.getByTitle('Caixa de Entrada', { exact: true }).click();
    await page.getByText('E2E Gestão: histórico longo').first().click();
    await expect(page.getByText(COM_SUBCOLECAO).first()).toBeVisible();

    const botao = page.getByRole('button', { name: 'Carregar mensagens anteriores' });
    await expect(botao).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(MAIS_ANTIGA)).toHaveCount(0);
    await botao.click();
    await expect(page.getByText(MAIS_ANTIGA)).toBeVisible({ timeout: 15000 });
    expect(primeiras).toHaveLength(1);
  });

  test('"Abrir na Caixa" leva a Caixa para a OS do painel', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${SEM_HISTORICO}`, adminEmail);
    const painel = page.getByRole('region', { name: `OS ${SEM_HISTORICO}` });
    await expect(painel).toBeVisible({ timeout: 20000 });
    await painel.getByRole('button', { name: 'Abrir na Caixa' }).click();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toHaveCount(0);
    await expect(page.getByText('E2E Gestão: sem histórico').first()).toBeVisible();
    await expect(page.locator('#ticket-list-drawer [aria-current="true"]')).toContainText(SEM_HISTORICO);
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

  test('a OS some da lista com o painel aberto: aviso, sem "Abrir na Caixa", e o J vai para a primeira linha', async ({ page }) => {
    test.setTimeout(150000);
    await entrarPeloLink(page, `/?view=gestao&os=${SOME}`, adminEmail);
    const painel = painelDe(page, SOME);
    await expect(painel.getByText('E2E Gestão: vai sumir')).toBeVisible({ timeout: 20000 });
    await expect(painel.getByRole('button', { name: 'Abrir na Caixa' })).toBeVisible();

    await sumirComOPainelAberto(page, SOME);
    await expect(painel.getByText(/Esta OS saiu da sua lista/)).toBeVisible();
    await expect(painel.getByText('E2E Gestão: vai sumir')).toBeVisible();
    // A Caixa cairia na primeira OS da lista: agir nela achando que era esta.
    // `soft`: o J, logo abaixo, é outro defeito e precisa ser medido mesmo com este vermelho.
    await expect.soft(painel.getByRole('button', { name: 'Abrir na Caixa' })).toHaveCount(0);

    const primeira = await page.locator('table tbody tr[data-os]').first().getAttribute('data-os');
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${primeira}(&|$)`));
  });
});
