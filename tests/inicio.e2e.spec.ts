import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';
import { irPara } from './e2e/navegar';

/**
 * O INÍCIO (F3.12), pelo protótipo aprovado (`.impeccable/prototipo/inicio.html`): a
 * entrada do Admin e do Gestor, por `?view=home`.
 *
 * O que este arquivo prende:
 *   - os números aparecem com o valor certo e o ZERO NÃO APARECE;
 *   - o clique abre a Gestão pela URL do contrato C2 (`placa`, `minhas`, `recorte`, `os`),
 *     e a Gestão chega com a placa acesa e o mesmo número de linhas (também quando o
 *     pedaço da Gestão já estava carregado, que é quando o `view` se perdia);
 *   - a agenda (Vencidas · Hoje · Esta semana; encerradas e suspensas fora);
 *   - o tempo nas três faixas e na falha, sem nunca escrever "chovendo", e as gotas
 *     paradas com movimento reduzido.
 *
 * ⚠️ A LISTA DE OS É SÓ A DESTE ARQUIVO: a rota de tickets é filtrada para as OS semeadas
 * aqui. O Início soma o território inteiro, e os outros specs deixam OS no emulador; sem
 * o filtro, "zero não aparece" e os valores dependeriam da ordem em que os specs rodam.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const gestorEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const F = {
  nova: 'OS-98801', // Nova OS, sem responsável
  hoje: 'OS-98802', // ação hoje às 23:59
  hojeCedo: 'OS-98803', // ação hoje às 00:01 → Vencidas
  semana: 'OS-98804', // ação daqui a 3 dias
  suspensa: 'OS-98805', // suspensa, com ação hoje: fora da agenda
  encerrada: 'OS-98806', // encerrada, com ação hoje: fora da agenda
  naoResolvida: 'OS-98807', // encerrada há 3 dias, avaliada como não resolvida há 2
  naoResolvidaAntiga: 'OS-98808', // avaliada como não resolvida há 40 dias: fora
  agua: 'OS-98809', // goteira aberta
};
const TODAS = Object.values(F);

const DIA = 86_400_000;
const agora = new Date();
const hojeEmFortaleza = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(agora);
const naHora = (hhmm: string, dia = hojeEmFortaleza) => new Date(`${dia}T${hhmm}:00-03:00`);
const daquiA = (dias: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(new Date(agora.getTime() + dias * DIA));
// Os dois casos de "hoje" dependem da hora em que o teste roda: perto da meia-noite, não valem.
const HOJE_TARDE = naHora('23:59');
const HOJE_CEDO = naHora('00:01');
const daParaHoje = HOJE_TARDE.getTime() - agora.getTime() > 10 * 60_000;
const daParaHojeCedo = agora.getTime() - HOJE_CEDO.getTime() > 60_000;

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia as OS do Início.');
  const nome = 'serv3-e2e-inicio';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

const GESTOR = { email: gestorEmail, name: 'Gestor E2E' };
const acao = (what: string, dueAt: Date) => ({ nextAction: { what, dueAt, ownerEmail: gestorEmail, ownerName: 'Gestor E2E', createdAt: agora } });

async function semear(id: string, extra: Record<string, unknown>) {
  await db()
    .collection('tickets')
    .doc(id)
    .set({
      id,
      trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      subject: `E2E Início ${id}`,
      requester: 'Solicitante E2E',
      requesterEmail: 'solicitante@test.local',
      requesterCcEmails: [],
      type: 'Manutenção Predial Estrutural',
      regionId: 'universidade',
      region: 'Universidade',
      siteId: 'pql3',
      sede: 'PQL3',
      sector: 'Recepção',
      location: '',
      priority: 'Alta',
      macroServiceId: 'm-e2e',
      macroServiceName: 'Civil',
      serviceCatalogId: 's-e2e',
      serviceCatalogName: 'Reparo',
      waterIssue: false,
      status: 'Aguardando Orçamento',
      responsible: GESTOR,
      time: new Date(agora.getTime() - 5 * DIA),
      createdAt: new Date(agora.getTime() - 5 * DIA),
      updatedAt: agora,
      stageEnteredAt: new Date(agora.getTime() - 2 * DIA),
      history: [],
      ...extra,
    });
}

test.beforeAll(async () => {
  await semear(F.nova, { status: 'Nova OS', responsible: null, macroServiceId: null, macroServiceName: null, serviceCatalogId: null, serviceCatalogName: null });
  await semear(F.hoje, acao('Equipe troca o disjuntor', HOJE_TARDE));
  await semear(F.hojeCedo, acao('Receber a proposta do vidro', HOJE_CEDO));
  await semear(F.semana, acao('Mandar o contrato para assinatura', naHora('10:00', daquiA(3))));
  await semear(F.suspensa, {
    ...acao('Ação da suspensa', HOJE_TARDE),
    attention: { state: 'suspensa', reason: 'sem-verba', note: 'Aguardando verba', reviewAt: new Date(agora.getTime() + 10 * DIA), setAt: agora },
  });
  await semear(F.encerrada, { ...acao('Ação da encerrada', HOJE_TARDE), status: 'Encerrada', closedAt: new Date(agora.getTime() - DIA) });
  await semear(F.naoResolvida, {
    status: 'Encerrada',
    closedAt: new Date(agora.getTime() - 3 * DIA),
    avaliacao: { resolveu: false, nota: 2, em: new Date(agora.getTime() - 2 * DIA) },
  });
  await semear(F.naoResolvidaAntiga, {
    status: 'Encerrada',
    closedAt: new Date(agora.getTime() - 41 * DIA),
    avaliacao: { resolveu: false, nota: 1, em: new Date(agora.getTime() - 40 * DIA) },
  });
  await semear(F.agua, { status: 'Em andamento', waterIssue: true });
});

test.afterAll(async () => {
  await Promise.all(TODAS.map(id => db().collection('tickets').doc(id).delete()));
});

/** Só as OS deste arquivo chegam à tela (ver o topo). */
async function soAsOsDoTeste(page: Page) {
  await page.route('**/api/tickets**', async rota => {
    const url = new URL(rota.request().url());
    const lista = rota.request().method() === 'GET' && [...url.searchParams.keys()].every(k => k === 'since');
    if (!lista) return rota.continue();
    const resposta = await rota.fetch();
    const json = await resposta.json();
    if (Array.isArray(json?.tickets)) json.tickets = json.tickets.filter((t: { id: string }) => TODAS.includes(t.id));
    await rota.fulfill({ response: resposta, json });
  });
}

/** O Open-Meteo, interceptado: `null` = a fonte falhou. */
async function tempo(page: Page, chance: number | null) {
  await page.unroute('**/api.open-meteo.com/**');
  await page.route('**/api.open-meteo.com/**', rota =>
    chance === null
      ? rota.fulfill({ status: 503, body: 'fora' })
      : rota.fulfill({
          json: {
            current: { temperature_2m: 27.8 },
            hourly: { precipitation_probability: [Math.min(chance, 10), Math.round(chance / 2), chance, 5, 5, 5, 5, 5] },
          },
        })
  );
}

/** Guarda cada URL que a página grava com `replaceState`: é o que o clique pediu à Gestão. */
async function gravarUrls(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __urls: string[] };
    w.__urls = [];
    const original = history.replaceState.bind(history);
    history.replaceState = (state, titulo, url) => {
      if (url) w.__urls.push(String(url));
      return original(state, titulo, url);
    };
    // A troca de tela entra por `pushState` desde que a tela foi para o caminho (17/12).
    const empurrar = history.pushState.bind(history);
    history.pushState = (state, titulo, url) => {
      if (url) w.__urls.push(String(url));
      return empurrar(state, titulo, url);
    };
  });
}
const urlsGravadas = (page: Page) => page.evaluate(() => (window as unknown as { __urls: string[] }).__urls);
const paramsDoClique = async (page: Page, chave: string) => {
  const urls = await urlsGravadas(page);
  const achada = urls.map(u => new URL(u, 'http://x').searchParams).find(p => p.has(chave));
  expect(achada, `nenhuma URL gravada com "${chave}": ${urls.join(' | ')}`).toBeTruthy();
  return achada!;
};

async function abrirInicio(page: Page, email: string) {
  await loginWithPassword(page, email, password);
  await page.goto('/?view=home');
  await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Contando as OS do seu território')).toHaveCount(0, { timeout: 30_000 });
}

const numero = (page: Page, chave: string) => page.locator(`[data-numero="${chave}"]`);
const valor = (page: Page, chave: string) => numero(page, chave).locator(':scope > span').first();
const agenda = (page: Page) => page.getByRole('complementary', { name: /Próximas ações/ });
const linhasDaGestao = (page: Page) => page.locator('table tbody tr[data-os]');
const placaDaGestao = (page: Page, rotulo: string) =>
  page.getByRole('toolbar', { name: 'Filtrar a lista de OS' }).getByRole('button', { name: new RegExp(`^${rotulo}`) });

test.describe('Início', () => {
  test.describe.configure({ timeout: 180_000 });

  test.beforeEach(async ({ page }) => {
    await soAsOsDoTeste(page);
    await tempo(page, 20);
  });

  test('Admin: os números aparecem com o valor da Gestão, e zero não aparece', async ({ page }) => {
    await abrirInicio(page, adminEmail);
    await expect(page.getByRole('heading', { name: 'Para triar e distribuir' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Para acompanhar' })).toBeVisible();

    await expect(valor(page, 'nova')).toHaveText('1');
    await expect(valor(page, 'semResponsavel')).toHaveText('1');
    await expect(valor(page, 'suspensas')).toHaveText('1');
    // Só a recente: a de 40 dias atrás fica fora da janela de 30.
    await expect(valor(page, 'naoResolvidas')).toHaveText('1');

    // Zero não aparece: nada travado, sem andamento, esperando validar, nem do Admin.
    for (const chave of ['travadas', 'semAndamento', 'validar', 'minhas']) await expect(numero(page, chave)).toHaveCount(0);

    // O cabeçalho conta as abertas (as 6 que não estão encerradas).
    await expect(page.getByText(/6 OS abertas/)).toBeVisible();
  });

  test('Gestor: "Sob sua responsabilidade" aparece e abre a Gestão com Minhas', async ({ page }) => {
    await gravarUrls(page);
    await abrirInicio(page, gestorEmail);
    // hoje, hojeCedo, semana, suspensa e agua: abertas com o Gestor como responsável.
    await expect(valor(page, 'minhas')).toHaveText('5');
    await expect(numero(page, 'minhas')).toHaveAttribute('href', '/gestao?minhas=1');

    await numero(page, 'minhas').click();
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    expect((await paramsDoClique(page, 'minhas')).get('minhas')).toBe('1');
  });

  test('o clique num número abre a Gestão pela URL do contrato (placa e recorte)', async ({ page }) => {
    await gravarUrls(page);
    await abrirInicio(page, adminEmail);

    await numero(page, 'nova').click();
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    const placa = await paramsDoClique(page, 'placa');
    expect(placa.get('placa')).toBe('etapa:Nova OS');
    await expect(page).toHaveURL(/\/gestao\?(.*&)?placa=/);

    await page.goto('/?view=home');
    await numero(page, 'naoResolvidas').click();
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    const recorte = await paramsDoClique(page, 'recorte');
    await expect(page).toHaveURL(/\/gestao\?(.*&)?recorte=98807/);
    expect(recorte.get('recorte')).toBe('98807');
    expect(recorte.get('de')).toBe('Início · Avaliadas como não resolvidas');
  });

  test('o número leva à Gestão com a placa acesa e a mesma quantidade de linhas', async ({ page }) => {
    await abrirInicio(page, adminEmail);
    const esperado = Number(await valor(page, 'nova').textContent());
    expect(esperado).toBeGreaterThan(0);

    await numero(page, 'nova').click();
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(placaDaGestao(page, 'Nova OS')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await expect(linhasDaGestao(page)).toHaveCount(esperado, { timeout: 30_000 });
    await expect(linhasDaGestao(page).first()).toHaveAttribute('data-os', F.nova);
  });

  /**
   * ⚠️ COM A GESTÃO JÁ CARREGADA, O `view=gestao` FICAVA PARA TRÁS (auditor, F3.12). O pedaço
   * da Gestão já baixado monta no mesmo desenho, o efeito dela vê a URL certa e não grava;
   * logo depois o efeito de URL do `AppContext` tirava o `view`, e sobrava `?placa=…`: o
   * link copiado (ou a volta do login) não levava mais à Gestão.
   *
   * Medido em 17/12: o buraco era de passagem (um redesenho seguinte da Gestão regravava a
   * URL com o `view`), mas dependia desse redesenho, que ninguém garante. Por isso o teste
   * confere TODA URL gravada depois do clique, e não só a última.
   *
   * Desde 17/12 a tela vai no caminho (`/gestao`), e a pergunta passou a ser: depois de
   * chegar à Gestão, alguma URL gravada sai do `/gestao`?
   */
  test('do Início para a Gestão sem recarregar, já tendo passado nela: o caminho /gestao fica', async ({ page }) => {
    await gravarUrls(page);
    await abrirInicio(page, adminEmail);
    await irPara(page, 'Gestão');
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(linhasDaGestao(page).first()).toBeVisible({ timeout: 30_000 });
    await irPara(page, 'Início');
    await expect(numero(page, 'nova')).toBeVisible({ timeout: 30_000 });

    const antes = (await urlsGravadas(page)).length;
    await numero(page, 'nova').click();
    await expect(placaDaGestao(page, 'Nova OS')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    // Dá tempo a um efeito atrasado de mexer na URL antes de conferir.
    await page.waitForTimeout(500);
    const depois = (await urlsGravadas(page)).slice(antes).map(u => new URL(u, 'http://x'));
    const chegada = depois.findIndex(u => u.pathname === '/gestao');
    expect(chegada, 'nenhuma URL da Gestão gravada').toBeGreaterThanOrEqual(0);
    const fora = depois.slice(chegada).filter(u => u.pathname !== '/gestao').map(u => `${u.pathname}${u.search}`);
    expect(fora, 'URL gravada fora de /gestao depois de chegar a ela').toEqual([]);
    const url = new URL(page.url());
    expect(url.searchParams.get('placa')).toBe('etapa:Nova OS');
    expect(url.pathname).toBe('/gestao');
  });

  /*
   * A BUSCA DO TOPO NO INÍCIO E NOS INDICADORES (pedido do dono, 17/12): sem ela o espaço
   * ficava vazio e o menu pulava para a esquerda. Enter leva à Gestão: com número, a OS
   * aberta; com texto, a busca da Gestão com esse texto.
   */
  const buscaDoTopo = (page: Page) => page.getByRole('searchbox', { name: /^Abrir uma OS pelo número ou buscar na Gestão/ });

  test('a busca do topo: número abre a OS na Gestão, texto vai para a busca da Gestão, Ctrl K a alcança', async ({ page }) => {
    await abrirInicio(page, adminEmail);
    await expect(buscaDoTopo(page)).toHaveAttribute('placeholder', 'Abrir OS ou buscar na Gestão');
    await page.getByRole('heading', { name: 'Início', level: 1 }).click();
    await page.keyboard.press('Control+k');
    await expect(buscaDoTopo(page)).toBeFocused();

    // "os 98804", sem o hífen nem o formato: a mesma leitura da busca do Financeiro.
    await buscaDoTopo(page).fill('os 98804');
    await buscaDoTopo(page).press('Enter');
    await expect(page.getByRole('region', { name: `OS ${F.semana}` }).getByRole('heading', { name: F.semana, level: 2 })).toBeVisible({
      timeout: 30_000,
    });
    expect(new URL(page.url()).searchParams.get('os')).toBe(F.semana);

    await irPara(page, 'Início');
    await buscaDoTopo(page).fill('E2E Início');
    await buscaDoTopo(page).press('Enter');
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    const buscaDaGestao = page.getByRole('searchbox', { name: /^Buscar em todas as OS/ });
    await expect(buscaDaGestao).toHaveValue('E2E Início');
    await expect(linhasDaGestao(page).first()).toBeVisible({ timeout: 30_000 });
    const url = new URL(page.url());
    expect([url.pathname, url.searchParams.get('busca')]).toEqual(['/gestao', 'E2E Início']);
    // Mexer na busca a tira da URL.
    await buscaDaGestao.fill('E2E');
    await expect.poll(() => new URL(page.url()).searchParams.has('busca')).toBe(false);
  });

  test('nos Indicadores a busca está no topo, e o menu fica onde estava no Início e na Gestão', async ({ page }) => {
    await abrirInicio(page, adminEmail);
    const itemGestao = () => page.getByRole('navigation', { name: 'Telas' }).getByRole('button', { name: 'Gestão', exact: true });
    const xNoInicio = (await itemGestao().boundingBox())!.x;
    await irPara(page, 'Indicadores');
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(buscaDoTopo(page)).toBeVisible();
    expect((await itemGestao().boundingBox())!.x, 'Indicadores: o menu não pula').toBeCloseTo(xNoInicio, 0);
    await irPara(page, 'Gestão');
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    expect((await itemGestao().boundingBox())!.x, 'Gestão: o mesmo lugar').toBeCloseTo(xNoInicio, 0);
  });

  test('a agenda: Vencidas, Hoje e Esta semana; encerradas e suspensas fora; o clique abre a OS', async ({ page }) => {
    await gravarUrls(page);
    await abrirInicio(page, adminEmail);
    const coluna = agenda(page);
    await expect(coluna).toBeVisible();

    const secao = (nome: string) => coluna.getByRole('list', { name: new RegExp(`^${nome}`) });
    if (daParaHojeCedo) {
      // Venceu hoje cedo: já passou, então é Vencida, e não "Hoje".
      await expect(secao('Vencidas').locator(`[data-os="${F.hojeCedo}"]`)).toContainText('hoje cedo');
    }
    if (daParaHoje) await expect(secao('Hoje').locator(`[data-os="${F.hoje}"]`)).toContainText('Equipe troca o disjuntor');
    await expect(secao('Esta semana').locator(`[data-os="${F.semana}"]`)).toContainText('Mandar o contrato para assinatura');
    for (const fora of [F.suspensa, F.encerrada, F.nova, F.agua]) await expect(coluna.locator(`[data-os="${fora}"]`)).toHaveCount(0);
    await expect(coluna.getByText('Você')).toHaveCount(0); // o Admin não responde por nenhuma

    await coluna.locator(`[data-os="${F.semana}"]`).click();
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    const os = await paramsDoClique(page, 'os');
    expect(os.get('os')).toBe(F.semana);
    await expect(page).toHaveURL(new RegExp(`/gestao\\?(.*&)?os=${F.semana}(&|$)`));
  });

  test('o tempo: 20%, 60%, 92% e falha, sem nunca dizer "chovendo"', async ({ page }) => {
    await gravarUrls(page);
    await abrirInicio(page, adminEmail);
    const bloco = page.getByRole('region', { name: 'Tempo em Fortaleza' });

    await expect(bloco).toHaveAttribute('data-faixa', 'seca');
    await expect(bloco).toContainText('20% de chuva nas próximas horas');
    await expect(bloco.getByRole('link')).toHaveCount(0); // seco: sem porta para goteira
    await expect(page.locator('body')).not.toContainText(/chovendo/i);

    await tempo(page, 60);
    await page.goto('/?view=home');
    await expect(bloco).toHaveAttribute('data-faixa', 'pode');
    await expect(bloco).toContainText('Pode chover');
    await expect(bloco).toContainText('60% em 2 h');
    await expect(bloco.locator('.inicio-gotas')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/chovendo/i);

    await tempo(page, 92);
    await page.goto('/?view=home');
    await expect(bloco).toHaveAttribute('data-faixa', 'quase');
    await expect(bloco).toContainText('Chuva quase certa');
    await expect(bloco).toContainText('92% em 2 h');
    await expect(bloco.locator('.inicio-gotas i').first()).toBeAttached();
    await expect(page.locator('body')).not.toContainText(/chovendo/i);
    // A goteira: 1 OS de água aberta, e o botão abre a placa Goteira.
    const goteira = bloco.getByRole('link', { name: /1 OS de goteira aberta/ });
    await expect(goteira).toHaveAttribute('href', '/gestao?placa=agua');
    await goteira.click();
    await expect(page.getByRole('heading', { name: 'Gestão', level: 1 })).toBeAttached({ timeout: 30_000 });
    expect((await paramsDoClique(page, 'placa')).get('placa')).toBe('agua');

    await tempo(page, null);
    await page.goto('/?view=home');
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(numero(page, 'nova')).toBeVisible();
    await expect(bloco, 'a fonte falhou: o bloco some, sem tarja').toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/chovendo/i);
  });

  test('com movimento reduzido, as gotas ficam paradas', async ({ page }) => {
    await tempo(page, 92);
    await abrirInicio(page, adminEmail);
    const gota = page.locator('.inicio-gotas i').first();
    await expect(gota).toBeAttached();
    expect(await gota.evaluate(el => getComputedStyle(el).animationName)).toBe('inicio-cair');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => gota.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  });
});
