import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { LEVA, PREFIXO_DAS_NOVIDADES } from '../src/novidades/memoria';
import { loginWithPassword } from './e2e/login';
import { irPara } from './e2e/navegar';

/**
 * AS LACUNAS DA GESTÃO NOVA (F3.12, sub-fatia G): o que só a Caixa e a Gestão antiga faziam,
 * pela tabela de paridade aprovada pelo dono em 16/12.
 *   - "Nova OS" na Gestão (Admin e Gestor), pelo formulário logado da F3.11, voltando com a OS aberta;
 *   - ordenar "mais paradas" / "mais recentes";
 *   - Equipe e Responsável, múltiplos ("Sem responsável" soma com nomes);
 *   - o botão "Lista" do compositor;
 *   - "É uma visita de fornecedor" fora do "Quando anda";
 *   - a URL da Gestão com `placa`, `minhas`, `ordem`, `equipe`, `responsavel` (C2: a porta do Início);
 *   - os Locais com repetição nos Indicadores (a Reincidência da Gestão antiga).
 *
 * As OS do teste são de equipes só delas: filtrando por elas, a lista não depende do que os
 * outros specs deixaram no emulador.
 */
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const EQUIPE_ORDEM = 'E2E Lacunas Ordem';
const HIDRAULICA = 'E2E Lacunas Hidráulica';
const ELETRICA = 'E2E Lacunas Elétrica';
const REPETICAO = 'E2E Lacunas Repetição';
const REPETICAO_OUTRA = 'E2E Lacunas Repetição B';
const ANA = { email: 'ana.lacunas@test.local', name: 'Ana Lacunas' };
const BRUNO = { email: 'bruno.lacunas@test.local', name: 'Bruno Lacunas' };

const F = {
  // Ordem: sem responsável (sem "sem andamento", que mudaria o grupo), dias diferentes na etapa.
  parada30: 'OS-98701',
  parada1: 'OS-98702',
  parada10: 'OS-98703',
  // Equipe e Responsável.
  hidraulicaAna: 'OS-98704',
  eletricaBruno: 'OS-98705',
  eletricaSem: 'OS-98706',
  eletricaAna: 'OS-98707',
  // Locais com repetição: duas de goteira na mesma laje da PQL3, uma de outra equipe.
  laje1: 'OS-98708',
  laje2: 'OS-98709',
  lajeOutraEquipe: 'OS-98710',
  // Na sede do Usuario do emulador (PE): sem elas, o teste "não é botão" passaria com a lista vazia.
  bibliotecaPe1: 'OS-98711',
  bibliotecaPe2: 'OS-98712',
};

const DIA = 86_400_000;
const agora = Date.now();

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia as OS.');
  const nome = 'serv3-e2e-gestao-lacunas';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function semear(id: string, extra: Record<string, unknown>) {
  const time = (extra.time as Date) || new Date(agora - 40 * DIA);
  await db()
    .collection('tickets')
    .doc(id)
    .set({
      id,
      trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      subject: `E2E Lacunas ${id}`,
      requester: 'Solicitante E2E',
      requesterEmail: 'solicitante@test.local',
      requesterCcEmails: [],
      type: 'Manutenção Predial Estrutural',
      regionId: 'universidade',
      region: 'Universidade',
      siteId: 'pql3',
      sede: 'PQL3',
      sector: 'Bloco A',
      location: 'Sala 1',
      priority: 'Moderado',
      macroServiceId: 'm-e2e',
      macroServiceName: 'Civil',
      serviceCatalogId: 's-e2e',
      serviceCatalogName: 'Reparo',
      waterIssue: false,
      status: 'Aguardando Orçamento',
      responsible: null,
      createdAt: time,
      updatedAt: time,
      stageEnteredAt: time,
      history: [],
      ...extra,
      time,
    });
}

const linhas = (page: Page) => page.locator('table tbody tr[data-os]');
const idsDaLista = (page: Page) => linhas(page).evaluateAll(trs => trs.map(tr => tr.getAttribute('data-os')));
const barra = (page: Page) => page.getByRole('toolbar', { name: 'Filtrar a lista de OS' });

/** O login pela tela, sem o `goto('/')` do helper: estes testes chegam por um link com parâmetros. */
async function entrarPeloLink(page: Page, url: string, email: string) {
  await page.addInitScript(
    ({ prefixo, desligadas }) => {
      const storage = window.localStorage;
      const original = storage.getItem.bind(storage);
      storage.getItem = (key: string) =>
        key.startsWith('os-christus-release-seen:') ? '1' : key.startsWith(prefixo) ? desligadas : original(key);
    },
    { prefixo: PREFIXO_DAS_NOVIDADES, desligadas: JSON.stringify({ leva: LEVA, vistas: {}, desligadas: true }) }
  );
  await page.goto(url);
  await page.getByLabel('E-mail institucional').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 30000 });
}

async function abrirGestao(page: Page, email = managerEmail) {
  await loginWithPassword(page, email, password);
  await irPara(page, 'Gestão');
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
  await expect.poll(() => linhas(page).count(), { timeout: 20000 }).toBeGreaterThan(0);
}

test.describe('Gestão: as lacunas da virada (F3.12)', () => {
  // Sem `serial`: os testes não dependem um do outro, e o semear é idempotente (`set`).
  test.beforeAll(async () => {
    await semear(F.parada30, { assignedTeam: EQUIPE_ORDEM, stageEnteredAt: new Date(agora - 30 * DIA) });
    await semear(F.parada1, { assignedTeam: EQUIPE_ORDEM, stageEnteredAt: new Date(agora - 1 * DIA) });
    await semear(F.parada10, { assignedTeam: EQUIPE_ORDEM, stageEnteredAt: new Date(agora - 10 * DIA) });
    await semear(F.hidraulicaAna, { assignedTeam: HIDRAULICA, responsible: ANA });
    await semear(F.eletricaBruno, { assignedTeam: ELETRICA, responsible: BRUNO });
    await semear(F.eletricaSem, { assignedTeam: ELETRICA });
    await semear(F.eletricaAna, { assignedTeam: ELETRICA, responsible: ANA });
    const recente = new Date(agora - 2 * 3_600_000);
    await semear(F.laje1, { assignedTeam: REPETICAO, ambientes: ['laje'], waterIssue: true, time: recente });
    await semear(F.laje2, { assignedTeam: REPETICAO, ambientes: ['laje'], waterIssue: true, time: recente });
    await semear(F.lajeOutraEquipe, { assignedTeam: REPETICAO_OUTRA, ambientes: ['laje'], time: recente });
    // ⚠️ O lugar vai no ASSUNTO: a OS que o Usuario recebe é projetada (`api/_lib/projecaoDaOs.js`)
    // e não leva `ambientes`; para ele, a repetição só enxerga o palpite do assunto.
    const naPe = (id: string) => ({ siteId: 'pe', sede: 'PE', assignedTeam: REPETICAO, subject: `E2E Lacunas ${id} goteira na biblioteca`, time: recente });
    await semear(F.bibliotecaPe1, naPe(F.bibliotecaPe1));
    await semear(F.bibliotecaPe2, naPe(F.bibliotecaPe2));
  });

  test('Nova OS do Gestor: o formulário logado, um envio só, e a volta com a OS nova aberta', async ({ page }) => {
    await abrirGestao(page);
    // ⚠️ `exact`: a placa da etapa também começa por "Nova OS", mas leva o número junto.
    const novaOs = page.getByRole('button', { name: 'Nova OS', exact: true });
    await expect(barra(page).getByRole('button', { name: 'Nova OS', exact: true })).toHaveCount(0);

    // Sem nada digitado, o Voltar volta direto e o foco volta ao botão.
    await novaOs.click();
    await expect(page.getByRole('heading', { name: 'Nova OS', level: 1 })).toBeVisible();
    await page.locator('[data-voltar-do-formulario]').click();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
    await expect(novaOs).toBeFocused();

    await novaOs.click();
    await expect(page.getByLabel('Seu nome')).toHaveValue('Gestor E2E');
    const email = page.getByLabel('Seu e-mail');
    await expect(email).toHaveValue(managerEmail);
    await expect(email).not.toBeEditable();
    // O território do Gestor do emulador é uma sede (PQL3): região e sede já vêm escolhidas, e
    // as listas só oferecem o território (decisão do dono, 16/12), não o catálogo inteiro.
    await expect(page.getByLabel('Região')).toHaveValue('Universidade');
    await expect(page.getByLabel('Sede')).toHaveValue('PQL3');
    await expect(page.getByLabel('Região').locator('option')).toHaveText(['Selecione…', 'Universidade']);
    await expect(page.getByLabel('Sede').locator('option')).toHaveText(['Selecione…', 'Parquelândia (PQL3)']);

    const assunto = `E2E Lacunas Nova OS ${Date.now()}`;
    await page.getByLabel(/^Assunto/).fill(assunto);
    // O "Gestão" do menu do topo é o mesmo Voltar: com algo digitado, pergunta.
    await page.getByRole('navigation', { name: 'Telas' }).getByRole('button', { name: 'Gestão' }).click();
    const descartar = page.getByRole('dialog', { name: 'Descartar a solicitação?' });
    await expect(descartar).toBeVisible();
    await descartar.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByLabel(/^Assunto/)).toHaveValue(assunto);

    await page.getByLabel('Descrição curta').fill('Tomada da sala 3 soltando faísca.');
    await page.getByLabel('Local', { exact: true }).fill('Bloco C');
    await page.getByLabel('Detalhe do local').fill('Sala 3');

    const posts: string[] = [];
    page.on('request', r => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/tickets') posts.push(r.url());
    });
    await page.getByRole('button', { name: /Enviar solicitação/ }).dblclick();

    // De volta à Gestão, com a OS nova aberta no painel e na URL.
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page).toHaveURL(/[?&]os=OS-\d+(&|$)/);
    const id = new URL(page.url()).searchParams.get('os') || '';
    expect(id).toMatch(/^OS-\d+$/);
    expect(posts).toHaveLength(1);
    await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible();
    await expect(page.getByText(`${id} registrada. Ela está aberta ao lado.`)).toBeVisible();
    await expect(page.locator(`tr[data-os="${id}"] button[aria-current="true"]`)).toBeFocused();

    // Gravada no nome de quem abriu, em Nova OS, na sede escolhida; uma só com esse assunto.
    const gravadas = await db().collection('tickets').where('subject', '==', assunto).get();
    expect(gravadas.size).toBe(1);
    const os = gravadas.docs[0].data();
    expect(os.id).toBe(id);
    expect(os.requesterEmail).toBe(managerEmail);
    expect(os.status).toBe('Nova OS');
    expect(os.sede).toBe('PQL3');
  });

  /*
   * A ORDEM MORA NO CABEÇALHO "Etapa · dias" (pedido do dono, 17/12): os dois botões da barra
   * saíram. Clicar alterna; `aria-sort` diz qual vale (descendente = mais paradas).
   */
  test('ordenar pelo cabeçalho "Etapa · dias": mais paradas por padrão, o clique troca para mais recentes e vai para a URL', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&equipe=${encodeURIComponent(EQUIPE_ORDEM)}`, managerEmail);
    await expect(linhas(page)).toHaveCount(3, { timeout: 20000 });
    await expect(page.getByRole('group', { name: 'Ordem da lista' })).toHaveCount(0);
    const coluna = page.getByRole('columnheader', { name: /Etapa · dias/ });
    await expect(coluna).toHaveAttribute('aria-sort', 'descending');
    expect(await idsDaLista(page)).toEqual([F.parada30, F.parada10, F.parada1]);

    await coluna.getByRole('button', { name: /Etapa · dias/ }).click();
    await expect(coluna).toHaveAttribute('aria-sort', 'ascending');
    expect(await idsDaLista(page)).toEqual([F.parada1, F.parada10, F.parada30]);
    await expect(page).toHaveURL(/[?&]ordem=recente(&|$)/);

    // Recarregar mantém a ordem (e a equipe).
    await page.reload();
    await expect(linhas(page)).toHaveCount(3, { timeout: 20000 });
    expect(await idsDaLista(page)).toEqual([F.parada1, F.parada10, F.parada30]);

    await page.getByRole('columnheader', { name: /Etapa · dias/ }).getByRole('button').click();
    await expect(page.getByRole('columnheader', { name: /Etapa · dias/ })).toHaveAttribute('aria-sort', 'descending');
    await expect(page).not.toHaveURL(/[?&]ordem=/);
    expect(await idsDaLista(page)).toEqual([F.parada30, F.parada10, F.parada1]);
  });

  test('Equipe e Responsável são múltiplos, com a conta nas opções, e vão para a URL', async ({ page }) => {
    await abrirGestao(page);

    await page.getByRole('button', { name: /^Equipe/ }).click();
    const equipes = page.getByRole('group', { name: 'Filtrar por equipe' });
    await expect(equipes.getByRole('checkbox', { name: new RegExp(`^${ELETRICA} 3$`) })).toBeVisible();
    await equipes.getByRole('checkbox', { name: new RegExp(`^${HIDRAULICA}`) }).check();
    await equipes.getByRole('checkbox', { name: new RegExp(`^${ELETRICA}`) }).check();
    await page.keyboard.press('Escape');
    await expect(equipes).toHaveCount(0);
    await expect(linhas(page)).toHaveCount(4);

    await page.getByRole('button', { name: /^Responsável/ }).click();
    const responsaveis = page.getByRole('group', { name: 'Filtrar por responsável' });
    // A conta já respeita as duas equipes marcadas: Ana tem uma em cada.
    await expect(responsaveis.getByRole('checkbox', { name: /^Ana Lacunas 2$/ })).toBeVisible();
    await responsaveis.getByRole('checkbox', { name: /^Sem responsável/ }).check();
    await responsaveis.getByRole('checkbox', { name: /^Bruno Lacunas/ }).check();
    await page.keyboard.press('Escape');

    // "Sem responsável" soma com o nome: as do Bruno e as de ninguém, nas duas equipes.
    await expect(linhas(page)).toHaveCount(2);
    expect((await idsDaLista(page)).sort()).toEqual([F.eletricaBruno, F.eletricaSem].sort());
    // A placa Todas conta o que a lista mostra.
    await expect(barra(page).getByRole('button', { name: /^Todas/ })).toContainText('2');

    const url = new URL(page.url());
    expect(url.searchParams.getAll('equipe').sort()).toEqual([ELETRICA, HIDRAULICA].sort());
    // R1 (seguranca): o responsável vai como código, nunca como e-mail. Que o código é o do
    // Bruno, prova o recarregar abaixo (as mesmas 2 linhas); a conta é do teste unitário.
    const codigos = url.searchParams.getAll('responsavel').sort();
    expect(codigos).toHaveLength(2);
    expect(codigos[0]).toMatch(/^[0-9a-f]{8}$/);
    expect(codigos[1]).toBe('none');
    expect(page.url()).not.toMatch(/@|%40/i);
    // A tela vai no caminho desde 17/12 (antes, `view=gestao` na query).
    expect(url.pathname).toBe('/gestao');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(linhas(page)).toHaveCount(2, { timeout: 20000 });
    await expect(page.getByRole('button', { name: /^Equipe/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /^Responsável/ })).toHaveAttribute('aria-pressed', 'true');
    expect(new URL(page.url()).searchParams.getAll('responsavel').sort()).toEqual(codigos);

    // Sair da tela leva os filtros embora: são da Gestão, não do app.
    await irPara(page, 'Indicadores');
    await expect(page).not.toHaveURL(/[?&](equipe|responsavel)=/);
    // E o `view=gestao` também sai: ele só fica com a Gestão na tela (auditor, F3.12).
    await expect(page).not.toHaveURL(/view=gestao/);
  });

  test('o botão Lista põe "- " nas linhas selecionadas e na linha do cursor', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${F.eletricaBruno}`, managerEmail);
    const campo = page.locator('#compositor-da-os-texto');
    await campo.click();
    await campo.fill('lâmpada\ntomada');
    await campo.press('Control+A');
    await page.getByRole('button', { name: 'Lista', exact: true }).click();
    await expect(campo).toHaveValue('- lâmpada\n- tomada');
    await expect(campo).toBeFocused();

    // Sem seleção: a linha do cursor; e apertar de novo não faz "- - ".
    await campo.press('Control+End');
    await campo.press('Enter');
    await campo.pressSequentially('fio');
    await page.getByRole('button', { name: 'Lista', exact: true }).click();
    await page.getByRole('button', { name: 'Lista', exact: true }).click();
    await expect(campo).toHaveValue('- lâmpada\n- tomada\n- fio');
  });

  test('"É uma visita de fornecedor" não está mais no "Quando anda"', async ({ page }) => {
    await entrarPeloLink(page, `/?view=gestao&os=${F.eletricaSem}`, managerEmail);
    const painel = page.getByRole('region', { name: `OS ${F.eletricaSem}` });
    await painel.getByRole('button', { name: 'combinar', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Quando anda' });
    await expect(modal.getByLabel('O que vai acontecer')).toBeFocused();
    await expect(modal.getByText(/visita de fornecedor/i)).toHaveCount(0);
    await expect(modal.getByRole('checkbox')).toHaveCount(0);
    await expect(modal.getByLabel('Quem prometeu vir')).toHaveCount(0);
  });

  test('a URL abre a Gestão na placa, em Minhas e na ordem; valor estranho cai no padrão; o recorte vale mais', async ({ page, browser }) => {
    await entrarPeloLink(page, '/?view=gestao&placa=agua', managerEmail);
    const goteira = barra(page).getByRole('button', { name: /^Goteira/ });
    await expect(goteira).toHaveAttribute('aria-pressed', 'true');
    const numero = Number((await goteira.innerText()).replace(/\D/g, ''));
    await expect(linhas(page)).toHaveCount(numero);

    // Mexer em outro filtro reescreve a URL (a placa fica, o Minhas entra).
    await page.getByRole('button', { name: 'Minhas', exact: true }).click();
    await expect(page).toHaveURL(/[?&]placa=agua(&|$)/);
    await expect(page).toHaveURL(/[?&]minhas=1(&|$)/);
    await barra(page).getByRole('button', { name: /^Todas/ }).click();
    await expect(page).not.toHaveURL(/[?&]placa=/);

    // Outra sessão: minhas + ordem, e a placa inventada vira Todas.
    const outro = await browser.newContext();
    const segunda = await outro.newPage();
    await entrarPeloLink(segunda, '/?view=gestao&placa=inventada&minhas=1&ordem=recente', managerEmail);
    await expect(barra(segunda).getByRole('button', { name: /^Todas/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(segunda.getByRole('button', { name: 'Minhas', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // A ordem mora no cabeçalho da lista, que não existe com a lista vazia (o Minhas do Gestor
    // pode vir vazio): a prova é a URL, que a Gestão regrava a partir do estado (a placa
    // inventada sai dela; a ordem lida fica).
    await expect(segunda).toHaveURL(/[?&]ordem=recente(&|$)/);
    await expect(segunda).not.toHaveURL(/[?&]placa=/);
    await outro.close();

    // O recorte dos Indicadores vale mais que a placa.
    const terceiro = await browser.newContext();
    const recortada = await terceiro.newPage();
    await entrarPeloLink(recortada, `/?view=gestao&recorte=${F.eletricaSem.slice(3)}&de=Teste&placa=agua`, managerEmail);
    await expect(recortada.getByText('Dos Indicadores:')).toBeVisible({ timeout: 20000 });
    await expect(linhas(recortada)).toHaveCount(1);
    // Voltando à fila toda, a placa da URL não acende de surpresa: com o recorte, ela não valeu.
    await recortada.getByRole('button', { name: 'Voltar à fila toda' }).click();
    await expect(barra(recortada).getByRole('button', { name: /^Todas/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(barra(recortada).getByRole('button', { name: /^Goteira/ })).toHaveAttribute('aria-pressed', 'false');
    await expect(recortada).not.toHaveURL(/[?&](placa|recorte)=/);
    await terceiro.close();
  });

  test('Indicadores: Locais com repetição, com "só goteira", e o clique abre essas OS na Gestão', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await irPara(page, 'Indicadores');
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible();
    await expect(page.getByText('Carregando as OS para os indicadores')).toHaveCount(0, { timeout: 20000 });
    await page.getByRole('button', { name: /^Período:/ }).waitFor();
    // Só as equipes do teste: a conta não depende do que os outros specs deixaram.
    await page.getByRole('button', { name: /^Filtrar por equipe/ }).click();
    const grupo = page.getByRole('group', { name: /^Filtrar por equipe/ });
    await grupo.getByRole('checkbox', { name: new RegExp(`^${REPETICAO} \\d`) }).check();
    await grupo.getByRole('checkbox', { name: new RegExp(`^${REPETICAO_OUTRA} \\d`) }).check();
    await page.keyboard.press('Escape');

    const secao = page.getByRole('region', { name: 'Locais com repetição' });
    await secao.scrollIntoViewIfNeeded();
    const laje = secao.locator('[data-lugar="PQL3 · Laje"]');
    await expect(laje).toContainText('3 OS');
    await secao.getByLabel('Só goteira').check();
    await expect(laje).toContainText('2 OS');

    await laje.getByRole('button', { name: 'Abrir as 2 OS de PQL3 · Laje na Gestão' }).click();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
    await expect(page.getByText('Dos Indicadores:')).toContainText('Repetição em PQL3 · Laje');
    expect((await idsDaLista(page)).sort()).toEqual([F.laje1, F.laje2].sort());
  });

  test('Indicadores: o Usuario não vê os Locais com repetição', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    await page.getByRole('navigation', { name: 'Telas' }).getByRole('button', { name: 'Indicadores' }).click();
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible();
    // A tela carregou (há repetição na sede dele, semeada acima), e a seção não está lá:
    // a projeção do Usuario não leva `ambientes`, e a conta sairia errada (decisão do dono, 16/12).
    await expect(page.locator('[data-indicador="Abertas no período"]')).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Os números', level: 2 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Locais com repetição' })).toHaveCount(0);
    await expect(page.getByText('Locais com repetição')).toHaveCount(0);
  });

  test.afterAll(async () => {
    const banco = db();
    await Promise.all(Object.values(F).map(id => banco.collection('tickets').doc(id).delete()));
  });
});

// O Admin também tem a Nova OS (a regra é Admin e Gestor; o Usuario tem a dele em Minhas solicitações),
// e para ele o formulário oferece o catálogo inteiro (`sedesDoEscopo` nulo).
test('o Admin também tem a Nova OS, com todas as regiões', async ({ page }) => {
  await abrirGestao(page, adminEmail);
  await page.getByRole('button', { name: 'Nova OS', exact: true }).click();
  const regiao = page.getByLabel('Região');
  await expect(regiao.locator('option', { hasText: 'Região Sul' })).toHaveCount(1);
  await expect(regiao.locator('option', { hasText: 'Universidade' })).toHaveCount(1);
});
