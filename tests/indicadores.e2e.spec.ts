import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword, desligarNovidades } from './e2e/login';
import { irPara, menuDoTopo } from './e2e/navegar';
import { textoDoPdf } from './pdfTexto';

/**
 * OS INDICADORES REMODELADOS (F3.10), pelo protótipo aprovado pelo dono em 15/12.
 *
 * O que este arquivo prende:
 *   - os SEIS defeitos da tela antiga (cada teste diz qual);
 *   - o período de meses: clicar troca, juntar é explícito, e "no período" conta só os
 *     meses marcados — inclusive a frase do fluxo e o "Ganhou ou perdeu";
 *   - todo filtro múltiplo; o que tem uma opção só some (Usuario);
 *   - o clique num número ou numa barra abre ESSAS OS na Gestão; o Usuario não tem o clique;
 *   - os filtros lembrados entre visitas; o PDF com os valores de cada filtro;
 *   - o que saiu: painel de cobrança, "Aguardando pagamento" e "Em garantia".
 *
 * As OS do teste são de uma equipe só delas: filtrando por ela, os números não dependem
 * do que os outros specs deixaram no emulador.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const EQUIPE = 'Equipe E2E Indicadores';
const NOMES_DOS_MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// Três meses de calendário para trás: B (há 3), A (há 2), C (o mês passado).
const hoje = new Date();
const mes = (atras: number, d: number) => new Date(hoje.getFullYear(), hoje.getMonth() - atras, d, 10, 0, 0);
const MES_B = mes(3, 1);
const MES_A = mes(2, 1);
const MES_C = mes(1, 1);

const F = {
  saiuEmB: 'OS-98601', // aberta e encerrada em B
  canceladaEmA: 'OS-98602', // aberta em B, CANCELADA em A
  saiuEmC: 'OS-98603', // aberta em A, encerrada em C
  travada: 'OS-98604', // aberta em A, Em análise sem classificação
  execucao: 'OS-98605', // aberta em C, em andamento
  suspensa: 'OS-98606', // aberta em C, suspensa
  orcamento: 'OS-98607', // aberta em C, SUL3, urgente
  // Uma OS de OUTRA equipe em cada mês: com uma equipe só no período, o filtro some
  // (regra do dono: filtro de uma opção não aparece) e não haveria o que marcar.
  outraB: 'OS-98608',
  outraA: 'OS-98609',
  outraC: 'OS-98610',
};
/*
 * O BLOCO FINANCEIRO (17/12): OS de uma equipe só delas, concluídas no mês C. Os números
 * esperados: orçado 3.000 (A e B), realizado 2.700, diferença 300 abaixo; preenchimento
 * 2 de 3; um estouro (A, +500, +50%). A cancelada e a em andamento ficam fora de tudo.
 */
const EQUIPE_FIN = 'Equipe E2E Financeiro';
const FORNECEDOR = { id: 'e2e-ind-fornecedor', name: 'Fornecedor E2E Indicadores', email: 'fornecedor.ind@test.local' };
const FIN = {
  estouro: 'OS-98621', // PQL3, orçado 1.000, realizado 1.500, com o fornecedor
  economia: 'OS-98622', // SUL3, orçado 2.000, realizado 1.200, sem fornecedor
  semValor: 'OS-98623', // concluída sem valor nenhum
  cancelada: 'OS-98624', // cancelada no mês C, com valor: fora
  andamento: 'OS-98625', // em andamento com valor: fora
};
const TODAS = [...Object.values(F), ...Object.values(FIN)];

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia as OS dos indicadores.');
  const nome = 'serv3-e2e-indicadores';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function semear(id: string, extra: Record<string, unknown>) {
  const time = extra.time as Date;
  await db()
    .collection('tickets')
    .doc(id)
    .set({
      id,
      trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      subject: `E2E Indicadores ${id}`,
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
      assignedTeam: EQUIPE,
      macroServiceId: 'm-e2e',
      macroServiceName: 'Civil',
      serviceCatalogId: 's-e2e',
      serviceCatalogName: 'Reparo',
      waterIssue: false,
      status: 'Aguardando Orçamento',
      createdAt: time,
      updatedAt: time,
      stageEnteredAt: time,
      history: [],
      ...extra,
    });
}

const dia = (base: Date, d: number) => new Date(base.getFullYear(), base.getMonth(), d, 10, 0, 0);

const indicador = (page: Page, nome: string) => page.locator(`[data-indicador="${nome}"]`);
/** O número da linha do livro (o 2º filho: o valor, botão ou texto). */
const numero = (page: Page, nome: string) => indicador(page, nome).locator(':scope > :nth-child(2)');

async function abrirIndicadores(page: Page, email = adminEmail) {
  await loginWithPassword(page, email, password);
  await irPara(page, 'Indicadores');
  await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible();
  await expect(page.getByText('Carregando as OS para os indicadores')).toHaveCount(0, { timeout: 20000 });
}

async function marcar(page: Page, filtro: RegExp, opcao: string | RegExp) {
  await page.getByRole('button', { name: filtro }).click();
  const grupo = page.getByRole('group', { name: filtro });
  await grupo.getByRole('checkbox', { name: opcao }).check();
  await page.keyboard.press('Escape');
}

/** Abre o período e clica no mês, navegando o ano se precisar. Com `juntar`, usa o "+ juntar outro mês". */
async function escolherMes(page: Page, data: Date, { juntar = false } = {}) {
  const botao = page.getByRole('button', { name: /^Período:/ });
  await botao.click();
  const caixa = page.getByRole('group', { name: 'Escolher o período' });
  if (juntar) await caixa.getByRole('button', { name: '+ juntar outro mês' }).click();
  for (let i = 0; i < 6; i++) {
    const rotulo = (await caixa.getByRole('group', { name: /^Meses de / }).getAttribute('aria-label')) || '';
    const ano = Number(rotulo.replace(/\D/g, ''));
    if (ano === data.getFullYear()) break;
    await caixa.getByRole('button', { name: ano > data.getFullYear() ? 'Ano anterior' : 'Próximo ano' }).click();
  }
  await caixa.getByRole('button', { name: `${NOMES_DOS_MESES[data.getMonth()]} de ${data.getFullYear()}` }).click();
  if (juntar) await caixa.getByRole('button', { name: 'Pronto' }).click();
  await expect(caixa).toHaveCount(0);
}

test.describe('Indicadores (F3.10)', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    await semear(F.saiuEmB, { time: dia(MES_B, 5), status: 'Encerrada', closedAt: dia(MES_B, 20) });
    await semear(F.canceladaEmA, { time: dia(MES_B, 6), status: 'Cancelada', closedAt: dia(MES_A, 10) });
    await semear(F.saiuEmC, { time: dia(MES_A, 3), status: 'Encerrada', closedAt: dia(MES_C, 5) });
    await semear(F.travada, {
      time: dia(MES_A, 4),
      status: 'Aguardando Parecer Técnico',
      macroServiceId: null,
      macroServiceName: null,
      serviceCatalogId: null,
      serviceCatalogName: null,
    });
    await semear(F.execucao, { time: dia(MES_C, 2), status: 'Em andamento', priority: 'Moderado' });
    await semear(F.suspensa, {
      time: dia(MES_C, 3),
      attention: { state: 'suspensa', reason: 'sem-verba', note: 'E2E', reviewAt: new Date(Date.now() + 20 * 86_400_000), setAt: new Date() },
    });
    for (const [id, base] of [[F.outraB, MES_B], [F.outraA, MES_A], [F.outraC, MES_C]] as const) {
      await semear(id, { time: dia(base, 12), status: 'Encerrada', closedAt: dia(base, 13), assignedTeam: 'Equipe E2E Outra' });
    }
    await semear(F.orcamento, { time: dia(MES_C, 8), priority: 'Urgente', siteId: 'sul3', sede: 'SUL3', regionId: 'regiao-sul', region: 'Região Sul' });

    const agora = new Date();
    await db().collection('vendors').doc(FORNECEDOR.id).set({ ...FORNECEDOR, contact: '', tags: [], active: true, createdAt: agora, updatedAt: agora });
    const concluida = (extra: Record<string, unknown>) => ({ time: dia(MES_C, 2), status: 'Encerrada', closedAt: dia(MES_C, 9), assignedTeam: EQUIPE_FIN, vendorIds: [], ...extra });
    const sul3 = { siteId: 'sul3', sede: 'SUL3', regionId: 'regiao-sul', region: 'Região Sul' };
    await semear(FIN.estouro, concluida({ vendorIds: [FORNECEDOR.id], orcamento: { previsto: '1.000,00', realizado: '1.500,00' } }));
    await semear(FIN.economia, concluida({ ...sul3, orcamento: { previsto: '2.000,00', realizado: '1.200,00' } }));
    await semear(FIN.semValor, concluida({}));
    await semear(FIN.cancelada, concluida({ status: 'Cancelada', orcamento: { previsto: '100,00', realizado: '5.000,00' } }));
    await semear(FIN.andamento, concluida({ status: 'Em andamento', closedAt: null, orcamento: { previsto: '100,00', realizado: '9.000,00' } }));
  });

  test.afterAll(async () => {
    for (const id of TODAS) await db().recursiveDelete(db().collection('tickets').doc(id));
    await db().collection('vendors').doc(FORNECEDOR.id).delete();
  });

  test('defeito 5: enquanto as OS não chegam, a tela diz “Carregando” — e não zero', async ({ page }) => {
    await page.route('**/api/tickets', async rota => {
      if (rota.request().method() === 'GET') await new Promise(r => setTimeout(r, 5000));
      await rota.continue();
    });
    await page.addInitScript(() => {
      const PREFIX = 'os-christus-release-seen:';
      const original = window.localStorage.getItem.bind(window.localStorage);
      window.localStorage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
    });
    // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
    await desligarNovidades(page);
    await page.goto('/?view=kpi');
    await page.getByLabel('E-mail institucional').fill(adminEmail);
    await page.getByLabel('Senha').fill(password);
    await page.getByRole('button', { name: /acessar o sistema/i }).click();
    // A âncora é o título da tela já montada: antes dele, o "carregando" seria o do app.
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('status').filter({ hasText: 'Carregando as OS para os indicadores' })).toBeVisible();
    await expect(page.getByText(/\b0 OS abertas\b/)).toHaveCount(0);
    await expect(page.getByText('Carregando as OS para os indicadores')).toHaveCount(0, { timeout: 20000 });
    await expect(indicador(page, 'Abertas no período')).toBeVisible();
  });

  test('na moldura do topo, sem o painel de cobrança, sem pagamento e garantia; a aprovação da manutenção fica', async ({ page }) => {
    // Só o que a tela pede depois de aberta: a Hoje, onde o login cai, pede os compromissos dela.
    const cobranca: string[] = [];
    let nosIndicadores = false;
    page.on('request', req => {
      if (nosIndicadores && /commitments/.test(req.url())) cobranca.push(req.url());
    });
    await loginWithPassword(page, adminEmail, password);
    await page.waitForLoadState('networkidle').catch(() => {});
    nosIndicadores = true;
    await irPara(page, 'Indicadores');
    await expect(indicador(page, 'Abertas no período')).toBeVisible({ timeout: 20000 });
    await page.waitForLoadState('networkidle').catch(() => {});
    await expect(menuDoTopo(page).getByRole('button', { name: 'Indicadores' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('aside')).toHaveCount(0);
    await expect(indicador(page, 'Aguardando aprovação da manutenção')).toBeVisible();
    await expect(page.getByText('Aguardando pagamento')).toHaveCount(0);
    await expect(page.getByText(/em garantia/i)).toHaveCount(0);
    await expect(page.getByText(/cobrança/i)).toHaveCount(0);
    expect(cobranca, 'o painel de cobrança saiu: nada de ?route=commitments').toEqual([]);
  });

  test('defeito 6: o atalho se chama “30 dias”, que é o que ele faz', async ({ page }) => {
    await abrirIndicadores(page);
    await page.getByRole('button', { name: /^Período:/ }).click();
    const caixa = page.getByRole('group', { name: 'Escolher o período' });
    await expect(caixa.getByRole('button', { name: '30 dias', exact: true })).toBeVisible();
    await expect(caixa.getByText('Este mês')).toHaveCount(0);
  });

  test('clicar num mês troca; juntar é explícito; “no período” conta só os meses marcados', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_B);
    await expect(page.getByRole('button', { name: /^Período:/ })).toHaveAccessibleName(`Período: ${NOMES_DOS_MESES[MES_B.getMonth()]} de ${MES_B.getFullYear()}`);
    await marcar(page, /^Filtrar por equipe/, new RegExp(EQUIPE));
    await expect(page.getByRole('button', { name: /^Filtrar por equipe/ })).toHaveAccessibleName(`Filtrar por equipe: ${EQUIPE}`);
    await expect(numero(page, 'Abertas no período')).toHaveText('2');

    // O clique comum TROCA: B sai, A entra.
    await escolherMes(page, MES_A);
    await expect(numero(page, 'Abertas no período')).toHaveText('2');

    // Juntar B a A, pelo "+ juntar outro mês".
    await escolherMes(page, MES_B, { juntar: true });
    await expect(numero(page, 'Abertas no período')).toHaveText('4');

    // Meses salteados: B e C, sem A. A cancelada em A e a OS aberta em A ficam de fora.
    await escolherMes(page, MES_C);
    await escolherMes(page, MES_B, { juntar: true });
    // Abertas em B (2) e em C (2; a suspensa fica fora de tudo).
    await expect(numero(page, 'Abertas no período')).toHaveText('4');
    // Saíram em B (1) e em C (1); a cancelada em A não.
    await expect(indicador(page, 'Tempo de resolução')).toContainText('Mediana de 2 OS que saíram da fila no período');
    const fluxo = page.getByRole('figure', { name: /^Fluxo de demandas/ });
    await expect(fluxo).toContainText('Nos meses marcados: 4 abertas e 2 saíram');

    // O "Ganhou ou perdeu" soma só os meses marcados.
    const saldo = page.getByRole('figure', { name: /^Ganhou ou perdeu/ });
    await saldo.getByRole('button', { name: 'Tabela' }).click();
    const somar = async (coluna: number) =>
      (await saldo.locator(`tbody tr td:nth-child(${coluna})`).allInnerTexts()).reduce((s, v) => s + Number(v), 0);
    expect(await somar(2)).toBe(4);
    expect(await somar(3)).toBe(2);
  });

  test('defeito 3: “Tempo de resolução” diz que a cancelada SAIU da fila, não que foi concluída', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_A);
    await marcar(page, /^Filtrar por equipe/, new RegExp(EQUIPE));
    // Em A só a cancelada saiu da fila.
    await expect(indicador(page, 'Tempo de resolução')).toContainText('Mediana de 1 OS que saiu da fila no período');
    await expect(page.getByText(/conclu[ií]da\(s\)/)).toHaveCount(0);
  });

  test('defeitos 1 e 4: a fila por equipe tem a líder, e as abertas fora de suspensão têm o nome certo', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_C);
    await marcar(page, /^Filtrar por equipe/, new RegExp(EQUIPE));
    // Abertas da equipe: a travada, a em execução e a de orçamento (a suspensa não).
    await expect(indicador(page, 'Fila por equipe')).toContainText(`${EQUIPE} lidera com 3 OS`);
    await expect(page.getByText('Nenhuma equipe com fila ativa')).toHaveCount(0);
    await expect(numero(page, 'Suspensas')).toHaveText('1');
    await expect(indicador(page, 'Suspensas')).toContainText('Abertas fora de suspensão: 3');
    await expect(page.getByText(/paradas sem previsão/i)).toHaveCount(0);
  });

  test('defeito 2: “Limpar filtros” limpa a Unidade também', async ({ page }) => {
    await abrirIndicadores(page);
    await marcar(page, /^Filtrar por unidade/, /^Colégio/);
    await expect(page.getByRole('button', { name: /^Filtrar por unidade/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(page.getByRole('button', { name: /^Filtrar por unidade/ })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: /^Filtrar por unidade/ })).toHaveAccessibleName('Filtrar por unidade: as duas');
  });

  /*
   * Sem catálogo, toda OS tem a unidade "Não definida". A falha marcava o catálogo como
   * pronto e a poda apagava a Unidade lembrada — para sempre, porque a memória regravava sem
   * ela (auditor, F3.10). Agora a falha não poda: a Unidade volta a valer quando o catálogo vem.
   */
  test('catálogo que falha não apaga a Unidade lembrada', async ({ page }) => {
    await abrirIndicadores(page);
    const unidade = page.getByRole('button', { name: /^Filtrar por unidade/ });
    await marcar(page, /^Filtrar por unidade/, /^Colégio/);
    await expect(unidade).toHaveAttribute('aria-pressed', 'true');

    await page.route('**/api/catalog**', rota => rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' }));
    await page.reload();
    await expect(indicador(page, 'Abertas no período')).toBeVisible({ timeout: 20000 });
    await page.waitForLoadState('networkidle').catch(() => {});

    await page.unroute('**/api/catalog**');
    await page.reload();
    await expect(unidade).toHaveAccessibleName('Filtrar por unidade: Colégio', { timeout: 20000 });
  });

  test('filtro múltiplo: duas sedes somam, e o recorte fica lembrado depois de recarregar', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_C);
    await marcar(page, /^Filtrar por equipe/, new RegExp(EQUIPE));
    await expect(numero(page, 'Abertas no período')).toHaveText('2');
    await marcar(page, /^Filtrar por sede/, /^PQL3/);
    await expect(numero(page, 'Abertas no período')).toHaveText('1');
    await marcar(page, /^Filtrar por sede/, /^SUL3/);
    await expect(page.getByRole('button', { name: /^Filtrar por sede/ })).toHaveAccessibleName(/^Filtrar por sede: 2 de \d+$/);
    await expect(numero(page, 'Abertas no período')).toHaveText('2');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('button', { name: /^Filtrar por sede/ })).toHaveAccessibleName(/^Filtrar por sede: 2 de \d+$/, { timeout: 20000 });
    await expect(page.getByRole('button', { name: /^Período:/ })).toHaveAccessibleName(`Período: ${NOMES_DOS_MESES[MES_C.getMonth()]} de ${MES_C.getFullYear()}`);
    const guardado = await page.evaluate(email => window.localStorage.getItem(`serv3-indicadores:${email}`), adminEmail);
    expect(guardado, 'a memória é por pessoa: a chave leva o e-mail').toContain(EQUIPE);
  });

  test('o PDF leva os valores de cada filtro, e o erro aparece na tela', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_C);
    await marcar(page, /^Filtrar por sede/, /^PQL3/);
    await marcar(page, /^Filtrar por sede/, /^SUL3/);

    const pedido = page.waitForRequest(req => req.url().includes('/api/report-pdf') && req.method() === 'POST');
    const baixando = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar PDF' }).click();
    const corpo = (await pedido).postDataJSON() as { data: { filtros: Array<{ label: string; value: string }> } };
    expect(corpo.data.filtros).toContainEqual({ label: 'Sede', value: 'PQL3, SUL3' });
    const download = await baixando;
    const texto = textoDoPdf(readFileSync((await download.path())!));
    // Os pedaços do PDF chegam colados (ver pdfTexto): compara sem espaços.
    expect(texto.replace(/\s+/g, '')).toContain('Sede:PQL3,SUL3');

    await page.route('**/api/report-pdf', rota => rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' }));
    await page.getByRole('button', { name: 'Exportar PDF' }).click();
    const faixa = page.getByRole('alert').filter({ hasText: 'O PDF não foi gerado.' });
    await expect(faixa).toBeVisible();
    await faixa.getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByText('O PDF não foi gerado.')).toHaveCount(0);
  });

  test('clicar num número abre ESSAS OS na Gestão; voltar à fila toda tira o recorte', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_C);
    await marcar(page, /^Filtrar por equipe/, new RegExp(EQUIPE));
    await expect(numero(page, 'Travadas por bloqueio')).toHaveText('1');
    await indicador(page, 'Travadas por bloqueio').getByRole('button').click();

    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/[?&]recorte=98604(&|$)/);
    await expect(page.getByText('Dos Indicadores:')).toContainText('Travadas por bloqueio');
    const linhas = page.locator('table tbody tr[data-os]');
    await expect(linhas).toHaveCount(1);
    await expect(linhas.first()).toHaveAttribute('data-os', F.travada);

    // Recarregar mantém o recorte (o link copiado também).
    await page.reload();
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(1, { timeout: 20000 });

    await page.getByRole('button', { name: 'Voltar à fila toda' }).click();
    await expect(page).not.toHaveURL(/recorte=/);
    await expect.poll(() => linhas.count()).toBeGreaterThan(1);
  });

  test('clicar numa barra (ou na linha da Tabela) abre as OS daquela barra na Gestão', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_C);
    await marcar(page, /^Filtrar por equipe/, new RegExp(EQUIPE));
    const etapas = page.getByRole('figure', { name: 'Backlog por etapa' });
    // A primeira barra é Em análise (ordem do fluxo): a travada.
    await etapas.locator('g[data-clicavel]').first().click();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(1);
    await expect(page.locator('table tbody tr[data-os]').first()).toHaveAttribute('data-os', F.travada);

    // Pelo teclado: a Tabela do mesmo gráfico.
    await irPara(page, 'Indicadores');
    const figura = page.getByRole('figure', { name: 'Backlog por etapa' });
    await figura.getByRole('button', { name: 'Tabela' }).click();
    await figura.getByRole('button', { name: /^Abrir as 1 OS de Em orçamento na Gestão$/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(1);
    await expect(page.locator('table tbody tr[data-os]').first()).toHaveAttribute('data-os', F.orcamento);
  });

  test('Financeiro: concluídas no período, com totais, barras, estouros e preenchimento; o clique abre essas OS', async ({ page }) => {
    await abrirIndicadores(page);
    await escolherMes(page, MES_C);
    await marcar(page, /^Filtrar por equipe/, new RegExp(EQUIPE_FIN));
    const bloco = page.getByRole('region', { name: 'Financeiro' });
    await expect(bloco).toBeVisible();
    const naBloco = (nome: string) => bloco.locator(`[data-indicador="${nome}"]`);
    await expect(naBloco('Orçado')).toContainText(/R\$\s3\.000,00/);
    await expect(naBloco('Orçado')).toContainText('em 2 OS concluídas com orçado');
    await expect(naBloco('Realizado')).toContainText(/R\$\s2\.700,00/);
    // A diferença escrita sem sinal, com o lado em palavra.
    await expect(naBloco('Diferença')).toContainText(/R\$\s300,00\s*abaixo do orçado/);
    await expect(naBloco('Diferença')).not.toContainText('-R$');
    await expect(naBloco('Preenchimento')).toContainText(/2\s*de 3/);
    await expect(naBloco('Preenchimento')).toContainText('1 sem os dois valores');

    // Acessibilidade e largura do bloco COM dados: as varreduras gerais rodam sem OS concluída com valor.
    const axe = await new AxeBuilder({ page }).include('section[aria-labelledby="sec-financeiro"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
    for (const largura of [1366, 390]) {
      await page.setViewportSize({ width: largura, height: 800 });
      await expect.poll(() => bloco.evaluate(el => el.scrollWidth - el.clientWidth), { message: `o bloco não rola de lado em ${largura} px` }).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    // Por fornecedor: o terceiro ligado pelo vendorIds, e "Sem fornecedor".
    const fornecedor = bloco.getByRole('figure', { name: 'Realizado por fornecedor' });
    await fornecedor.getByRole('button', { name: 'Tabela' }).click();
    await expect(fornecedor.locator('tbody tr')).toHaveText([/Fornecedor E2E Indicadores\s*R\$\s1\.500,00\s*1/, /Sem fornecedor\s*R\$\s1\.200,00\s*1/]);
    const sede = bloco.getByRole('figure', { name: 'Realizado por sede' });
    await sede.getByRole('button', { name: 'Tabela' }).click();
    await expect(sede.locator('tbody tr')).toHaveText([/PQL3\s*R\$\s1\.500,00\s*1/, /SUL3\s*R\$\s1\.200,00\s*1/]);

    // O estouro: número, nome, +R$ e %.
    const estouros = bloco.getByRole('list', { name: 'Maiores estouros' });
    await expect(estouros.getByRole('listitem')).toHaveCount(1);
    await expect(estouros.getByRole('listitem')).toContainText(/OS-98621\s*E2E Indicadores OS-98621\s*\+R\$\s500,00\s*\(\+50%\)/);

    // A diferença abre as duas OS que ela compara.
    await naBloco('Diferença').getByRole('button').click();
    await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/[?&]recorte=(98621\.98622|98622\.98621)(&|$)/);
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(2);

    // A que falta preencher, pela ficha.
    await irPara(page, 'Indicadores');
    await page.getByRole('region', { name: 'Financeiro' }).getByRole('button', { name: 'Abrir as 1 OS sem os dois valores na Gestão' }).click();
    await expect(page.locator('table tbody tr[data-os]')).toHaveCount(1);
    await expect(page.locator('table tbody tr[data-os]').first()).toHaveAttribute('data-os', FIN.semValor);

    // O estouro abre a própria OS.
    await irPara(page, 'Indicadores');
    await page.getByRole('list', { name: 'Maiores estouros' }).getByRole('button', { name: `Abrir a ${FIN.estouro} na Gestão` }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${FIN.estouro}(&|$)`));
  });

  async function abrirComoUsuario(page: Page) {
    await loginWithPassword(page, usuarioEmail, password);
    await menuDoTopo(page).getByRole('button', { name: 'Indicadores' }).click();
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible();
    await expect(indicador(page, 'Abertas no período')).toBeVisible({ timeout: 20000 });
  }

  test('o Usuario vê o painel inteiro da sede dele, sem filtro de uma opção só', async ({ page }) => {
    await abrirComoUsuario(page);
    await expect(menuDoTopo(page).getByRole('button')).toHaveText(['Minhas solicitações', 'Indicadores']);
    await expect(indicador(page, 'Aguardando decisão operacional')).toBeVisible();
    await expect(page.getByRole('figure', { name: 'Backlog por etapa' })).toBeVisible();
    // Uma sede, uma região, uma unidade: os três filtros não aparecem.
    await expect(page.getByRole('button', { name: /^Filtrar por (sede|região|unidade)/ })).toHaveCount(0);
  });

  test('o Usuario não tem o clique para a Gestão (ele não tem a Gestão)', async ({ page }) => {
    await abrirComoUsuario(page);
    await expect(page.getByRole('button', { name: /na Gestão$/ })).toHaveCount(0);
    await expect(page.locator('g[data-clicavel]')).toHaveCount(0);
  });

  test('o Usuario não vê o bloco Financeiro (nem pede o cadastro de terceiros)', async ({ page }) => {
    const diretorio: string[] = [];
    page.on('request', req => {
      if (/\/api\/directory/.test(req.url())) diretorio.push(req.url());
    });
    await abrirComoUsuario(page);
    await expect(page.getByRole('region', { name: 'Financeiro' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Financeiro' })).toHaveCount(0);
    await expect(page.getByText(/R\$/)).toHaveCount(0);
    expect(diretorio, 'o Usuario não pede o cadastro de terceiros nos Indicadores').toEqual([]);
  });
});
