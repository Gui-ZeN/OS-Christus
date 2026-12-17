import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';

/**
 * "MINHAS SOLICITAÇÕES" — a tela do Usuario (F3.11). Protótipo aprovado pelo dono em
 * 16/12: `.impeccable/prototipo/minhas-solicitacoes.html`.
 *
 * Roda contra o servidor de verdade (emulador + adaptador da API): o que a tela mostra
 * sai da projeção que o Usuario recebe, não de dado montado no teste.
 */
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_TERRITORY_USER_PASSWORD || 'Test@123456';
const ASSUNTO_DO_FORM = 'E2E F3.11 — interruptor dando choque';

const DIA = 86_400_000;
const agora = Date.now();
const haDias = (n: number) => new Date(agora - n * DIA);
const emDias = (n: number) => new Date(agora + n * DIA);
const diaMes = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Fortaleza' });

const F = {
  validar: 'OS-9981', // minha, aguardando a aprovação da manutenção há 3 dias
  avaliar: 'OS-9982', // minha, encerrada há 14 dias sem avaliação
  avaliada: 'OS-9983', // minha, encerrada há 25 dias e avaliada (o link ainda vale)
  cancelada: 'OS-9984', // minha, cancelada
  colegaValidar: 'OS-9985', // do colega, aguardando a aprovação da manutenção
  orcamento: 'OS-9986', // do colega, aberta há 200 dias, em orçamento há 40
  velha: 'OS-9987', // do colega, na etapa há 60 dias
  suspensa: 'OS-9988', // do colega, suspensa até daqui a 5 dias
  vencida: 'OS-9989', // minha, encerrada há 40 dias sem avaliação: o link dela já venceu
};
const REVISAO_DA_SUSPENSA = emDias(5);

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia as OS pelo Admin SDK.');
  const nome = 'serv3-e2e-minhas';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

function os(id: string, minha: boolean, extra: Record<string, unknown>) {
  return {
    id,
    trackingToken: `trk_f311_${id}`,
    subject: `E2E F3.11 ${id}`,
    requester: minha ? 'Usuário PE' : 'Colega PE',
    requesterEmail: minha ? usuarioEmail : 'colega.pe@test.local',
    type: 'Manutenção Predial Estrutural',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pe',
    sede: 'PE',
    sector: 'Biblioteca',
    location: 'Térreo',
    priority: 'Moderado',
    requesterCcEmails: [],
    directorIds: [],
    directorEmails: [],
    attachments: [],
    waterIssue: false,
    time: haDias(200),
    createdAt: haDias(200),
    updatedAt: new Date(),
    history: [],
    ...extra,
  };
}

const SEMENTE = () => [
  os(F.validar, true, { status: 'Aguardando aprovação da manutenção', stageEnteredAt: haDias(3) }),
  os(F.avaliar, true, { status: 'Encerrada', stageEnteredAt: haDias(14), closedAt: haDias(14) }),
  os(F.avaliada, true, { status: 'Encerrada', stageEnteredAt: haDias(25), closedAt: haDias(25), avaliacao: { resolveu: true, nota: 5, em: haDias(24) } }),
  os(F.vencida, true, { status: 'Encerrada', stageEnteredAt: haDias(40), closedAt: haDias(40) }),
  os(F.cancelada, true, { status: 'Cancelada', stageEnteredAt: haDias(20), closedAt: haDias(20) }),
  os(F.colegaValidar, false, { status: 'Aguardando aprovação da manutenção', stageEnteredAt: haDias(2) }),
  os(F.orcamento, false, { status: 'Aguardando Orçamento', subject: 'E2E F3.11 Infiltração no muro', stageEnteredAt: haDias(40) }),
  os(F.velha, false, { status: 'Aguardando Parecer Técnico', stageEnteredAt: haDias(60) }),
  os(F.suspensa, false, {
    status: 'Aguardando Execução',
    stageEnteredAt: haDias(10),
    attention: { state: 'suspensa', reason: 'material', note: 'MOTIVO INTERNO E2E', reviewAt: REVISAO_DA_SUSPENSA },
  }),
];

const linha = (page: Page, id: string) => page.locator(`tr[data-os="${id}"]`);
const idsNaOrdem = (page: Page) => page.locator('tr[data-os]').evaluateAll(trs => trs.map(tr => tr.getAttribute('data-os') || ''));
const deTeste = (ids: string[]) => ids.filter(id => Object.values(F).includes(id));

async function entrar(page: Page) {
  await loginWithPassword(page, usuarioEmail, password);
  await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible({ timeout: 20000 });
  await expect(linha(page, F.validar)).toBeVisible({ timeout: 20000 });
}

test.describe('Minhas solicitações (Usuario)', () => {
  // Sem `serial`: os testes não dependem um do outro, e uma falha não esconde as seguintes.
  test.use({ viewport: { width: 1366, height: 768 } });

  test.beforeAll(async () => {
    const banco = db();
    await Promise.all(SEMENTE().map(o => banco.collection('tickets').doc(o.id).set(o)));
  });

  test.afterAll(async () => {
    const banco = db();
    await Promise.all(Object.values(F).map(id => banco.collection('tickets').doc(id).delete()));
    const criadas = await banco.collection('tickets').where('subject', '==', ASSUNTO_DO_FORM).get();
    await Promise.all(criadas.docs.map(d => d.ref.delete()));
  });

  test('cai na moldura do topo, com o menu dele', async ({ page }) => {
    await entrar(page);
    const menu = page.getByRole('navigation', { name: 'Telas' });
    await expect(menu.getByRole('button')).toHaveText(['Minhas solicitações', 'Indicadores']);
    await expect(menu.getByRole('button', { name: 'Minhas solicitações' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: /, menu da conta$/ }).click();
    await expect(page.getByRole('group', { name: 'Conta' }).getByRole('button', { name: 'Sair' })).toBeVisible();
  });

  // A busca do topo dos Indicadores (17/12): o Usuario não tem a Gestão, então ela o leva às Minhas solicitações.
  test('nos Indicadores, a busca do topo leva às Minhas solicitações com o texto', async ({ page }) => {
    await entrar(page);
    const menu = page.getByRole('navigation', { name: 'Telas' });
    await menu.getByRole('button', { name: 'Indicadores' }).click();
    await expect(page.getByRole('heading', { name: 'Indicadores', level: 1 })).toBeVisible({ timeout: 30_000 });
    const campo = page.getByRole('searchbox', { name: /\(Enter abre Minhas solicitações\)$/ });
    await expect(campo).toHaveAttribute('placeholder', 'Buscar nas suas solicitações');
    await campo.fill(F.validar);
    await campo.press('Enter');
    await expect(menu.getByRole('button', { name: 'Minhas solicitações' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('searchbox', { name: /^Buscar nas suas solicitações por número da OS, assunto ou local$/ })).toHaveValue(F.validar);
    await expect(linha(page, F.validar)).toBeVisible();
    expect(deTeste(await idsNaOrdem(page))).toEqual([F.validar]);
    expect(new URL(page.url()).searchParams.has('busca')).toBe(false);
  });

  test('"Precisa de você": só as dele, validar antes de avaliar', async ({ page }) => {
    await entrar(page);
    const faixa = page.getByRole('region', { name: /Precisa de você/ });
    await expect(faixa).toBeVisible();
    const pedidos = await faixa.locator('li[data-pedido]').evaluateAll(lis => lis.map(li => li.getAttribute('data-pedido')));
    // A do colega (mesma etapa), a avaliada e a cancelada não entram.
    expect(deTeste(pedidos as string[])).toEqual([F.validar, F.avaliar]);
    await expect(faixa.locator(`li[data-pedido="${F.validar}"]`).getByRole('button', { name: new RegExp(`^Validar a entrega: ${F.validar},`) })).toBeVisible();
    await expect(faixa.locator(`li[data-pedido="${F.avaliar}"]`).getByRole('button', { name: new RegExp(`^Avaliar: ${F.avaliar},`) })).toBeVisible();
    // O número do título é o tamanho da lista.
    await expect(faixa.getByRole('heading')).toContainText(String(pedidos.length));
  });

  test('a OS dele encerrada há mais de 30 dias: fora da faixa e só leitura, sem o link vencido', async ({ page }) => {
    await entrar(page);
    // O servidor responde 410 ao `?tracking=` dela (30 dias depois de encerrar): pedir
    // "Avaliar" ali era pedir o impossível (auditor, F3.11).
    await expect(page.locator(`li[data-pedido="${F.vencida}"]`)).toHaveCount(0);
    const botao = linha(page, F.vencida).getByRole('button', { name: new RegExp(`^Ver \\(só leitura\\): ${F.vencida},`) });
    await expect(botao).toBeVisible();
    const [aba] = await Promise.all([page.context().waitForEvent('page'), botao.click()]);
    await aba.waitForLoadState();
    const url = new URL(aba.url());
    expect(url.searchParams.get('acompanhar')).toBe(F.vencida);
    expect(url.search).not.toContain('trk_');
    await aba.close();
  });

  test('etapa com o nome público e há quanto tempo pela etapa, nunca pela abertura', async ({ page }) => {
    await entrar(page);
    const orc = linha(page, F.orcamento);
    await expect(orc).toContainText('Planejamento administrativo');
    await expect(orc).not.toContainText('Aguardando Orçamento');
    // Aberta há 200 dias, na etapa há 40: a tela diz 40.
    await expect(orc).toContainText('há 40 dias');
    await expect(orc).not.toContainText('há 200 dias');
    await expect(linha(page, F.avaliar)).toContainText('Obra concluída');
    await expect(linha(page, F.avaliar)).toContainText('há 14 dias');
    // "Você" na dele, o nome na do colega; a ação diz o que abre.
    await expect(linha(page, F.validar)).toContainText('Você');
    await expect(orc).toContainText('Colega PE');
    await expect(orc.getByRole('button', { name: new RegExp(`^Ver \\(só leitura\\): ${F.orcamento},`) })).toBeVisible();
    await expect(linha(page, F.avaliada).getByRole('button', { name: new RegExp(`^Abrir: ${F.avaliada},`) })).toBeVisible();
  });

  test('ordem: abertas paradas há mais tempo primeiro; encerradas depois, mais recentes primeiro', async ({ page }) => {
    await entrar(page);
    const ids = deTeste(await idsNaOrdem(page));
    expect(ids).toEqual([F.velha, F.orcamento, F.suspensa, F.validar, F.colegaValidar, F.avaliar, F.cancelada, F.avaliada, F.vencida]);
  });

  test('suspensa: "em espera até dd/mm", sem o motivo', async ({ page }) => {
    await entrar(page);
    await expect(linha(page, F.suspensa)).toContainText(`em espera até ${diaMes(REVISAO_DA_SUSPENSA)}`);
    await expect(page.getByText('MOTIVO INTERNO E2E')).toHaveCount(0);
    await expect(linha(page, F.orcamento)).not.toContainText('em espera');
  });

  test('filtros de múltipla escolha e a busca', async ({ page }) => {
    await entrar(page);
    // Uma sede no escopo: não há filtro de sede.
    await expect(page.getByRole('button', { name: /^Sede/ })).toHaveCount(0);

    // Quem abriu: desmarcar "Por colegas" deixa só as dele.
    await page.getByRole('button', { name: /^Por colegas da sede/ }).click();
    await expect(linha(page, F.orcamento)).toHaveCount(0);
    await expect(linha(page, F.validar)).toBeVisible();
    await page.getByRole('button', { name: /^Por colegas da sede/ }).click();
    await expect(linha(page, F.orcamento)).toBeVisible();

    // Etapa: duas marcadas ao mesmo tempo, pelos nomes públicos.
    await page.getByRole('button', { name: /^Etapa/ }).click();
    const menu = page.getByRole('group', { name: 'Filtrar por etapa' });
    await expect(menu.getByText('Aguardando Orçamento')).toHaveCount(0);
    await menu.getByRole('checkbox', { name: /Planejamento administrativo/ }).check();
    await menu.getByRole('checkbox', { name: /Obra concluída/ }).check();
    await page.keyboard.press('Escape');
    const ids = deTeste(await idsNaOrdem(page));
    expect(ids).toEqual([F.orcamento, F.avaliar, F.avaliada, F.vencida]);
    await expect(page.getByRole('button', { name: /^Etapa/ })).toContainText('2');

    await page.getByRole('button', { name: 'Limpar', exact: true }).click();
    // A busca acha pelo número e pelo assunto (sem acento).
    const busca = page.getByRole('searchbox', { name: /Buscar nas suas solicitações/ });
    await busca.fill('9986');
    expect(deTeste(await idsNaOrdem(page))).toEqual([F.orcamento]);
    await busca.fill('infiltracao no muro');
    expect(deTeste(await idsNaOrdem(page))).toEqual([F.orcamento]);
    await busca.fill('nada-com-isto-e2e');
    await expect(page.getByText(/Nenhuma OS com “nada-com-isto-e2e”/)).toBeVisible();
  });

  test('a linha inteira abre o acompanhamento (o botão é o caminho do teclado)', async ({ page }) => {
    await entrar(page);
    const [aba] = await Promise.all([page.context().waitForEvent('page'), linha(page, F.orcamento).getByText('Colega PE').click()]);
    await aba.waitForLoadState();
    expect(new URL(aba.url()).searchParams.get('acompanhar')).toBe(F.orcamento);
    await aba.close();
  });

  test('nova solicitação: nome e e-mail do cadastro, Voltar à lista, envio único, a OS nova destacada', async ({ page }) => {
    await entrar(page);
    const novaOs = page.getByRole('button', { name: 'Nova solicitação' });

    // Sem nada digitado, Voltar volta direto.
    await novaOs.click();
    await expect(page.getByRole('heading', { name: 'Nova solicitação', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Minhas solicitações', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible();

    await novaOs.click();
    await expect(page.getByLabel('Seu nome')).toHaveValue('Usuário PE');
    const email = page.getByLabel('Seu e-mail');
    await expect(email).toHaveValue(usuarioEmail);
    await expect(email).not.toBeEditable();
    await expect(page.getByText('Do seu cadastro. É por ele que a OS fica ligada a você')).toBeVisible();
    // Uma sede no escopo: região e sede já vêm escolhidas.
    await expect(page.getByLabel('Região')).toHaveValue('Universidade');
    await expect(page.getByLabel('Sede')).toHaveValue('PE');

    // Com algo digitado, Voltar pergunta antes de descartar.
    await page.getByLabel(/^Assunto/).fill(ASSUNTO_DO_FORM);
    await page.getByRole('button', { name: 'Voltar sem enviar' }).click();
    const modal = page.getByRole('dialog', { name: 'Descartar a solicitação?' });
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByLabel(/^Assunto/)).toHaveValue(ASSUNTO_DO_FORM);
    // O "Minhas solicitações" do menu do topo é o mesmo Voltar: também pergunta.
    await page.getByRole('navigation', { name: 'Telas' }).getByRole('button', { name: 'Minhas solicitações' }).click();
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByLabel(/^Assunto/)).toHaveValue(ASSUNTO_DO_FORM);

    await page.getByLabel('Descrição curta').fill('Ao acender a luz da sala 9, choque leve.');
    await page.getByLabel('Local', { exact: true }).fill('Bloco A');
    await page.getByLabel('Detalhe do local').fill('Sala 9');

    // Duplo clique no enviar: um POST só.
    const posts: string[] = [];
    page.on('request', r => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/tickets') posts.push(r.url());
    });
    await page.getByRole('button', { name: /Enviar solicitação/ }).dblclick();
    const titulo = page.getByRole('heading', { name: /^Solicitação registrada: OS-/ });
    await expect(titulo).toBeVisible({ timeout: 20000 });
    expect(posts).toHaveLength(1);
    await expect(page.getByText(usuarioEmail)).toBeVisible();
    const id = ((await titulo.textContent()) || '').match(/OS-\d+/)?.[0] || '';
    expect(id).toMatch(/^OS-\d+$/);

    await page.getByRole('button', { name: 'Voltar para Minhas solicitações' }).click();
    const nova = linha(page, id);
    await expect(nova).toBeVisible();
    await expect(nova).toHaveAttribute('data-nova', 'true');
    await expect(nova).toContainText('Solicitação registrada');
    // A versão do servidor chega (projetada): é dele, com a chave.
    await expect(nova).toContainText('Você', { timeout: 20000 });
    await expect(nova.getByRole('button', { name: new RegExp(`^Abrir: ${id},`) })).toBeVisible({ timeout: 20000 });
    await expect(novaOs).toBeFocused();
  });

  test('carregando, e a falha com "Tentar de novo"', async ({ page }) => {
    let falhar = true;
    let soltar: () => void = () => undefined;
    const segurando = new Promise<void>(r => (soltar = r));
    await page.route('**/api/tickets**', async rota => {
      const url = new URL(rota.request().url());
      const ehLista = rota.request().method() === 'GET' && !url.searchParams.has('tracking') && !url.searchParams.has('acompanhar');
      if (!ehLista) return rota.continue();
      await segurando;
      if (falhar) return rota.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' });
      return rota.continue();
    });
    await loginWithPassword(page, usuarioEmail, password);
    await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Carregando as suas solicitações…')).toBeVisible();
    await expect(page.getByText('Nenhuma solicitação da sua sede ainda.')).toHaveCount(0);

    soltar();
    await expect(page.getByText('A lista não carregou.')).toBeVisible({ timeout: 20000 });
    falhar = false;
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(linha(page, F.validar)).toBeVisible({ timeout: 20000 });
  });

  test.describe('em 390 px', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('cartões, sem rolagem lateral', async ({ page }) => {
      await entrar(page);
      await expect(page.locator('thead').first()).toBeHidden();
      const larguras = await page.locator('tr[data-os]').evaluateAll(trs => trs.map(tr => tr.getBoundingClientRect().right));
      expect(Math.max(...larguras)).toBeLessThanOrEqual(390);
      const sobra = await page.evaluate(() =>
        [...document.querySelectorAll('main *')].filter(el => el.getBoundingClientRect().right > window.innerWidth + 1).map(el => el.outerHTML.slice(0, 80))
      );
      expect(sobra).toEqual([]);
      // O cartão diz quem abriu e o número.
      await expect(linha(page, F.orcamento)).toContainText('Aberta por Colega PE');
      await expect(linha(page, F.orcamento)).toContainText(F.orcamento);
    });
  });
});
