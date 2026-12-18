import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { desligarNovidades } from './e2e/login';

/**
 * O TRIAR NA GESTÃO (F3.5, 12/2026): a OS sai de Nova OS pela ação `aceitar` (equipe,
 * urgência e o LOCAL escolhido) ou recusada (cancelamento com motivo). Os testes conferem o
 * DOCUMENTO e o que a tela MANDOU: a tela diria "aceita" nos dois casos.
 *
 * Também: o "Editar OS" corrige ambiente e andar pela ação `corrigir-local`.
 *
 * As OS nascem aqui e saem no fim.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS = {
  palpite: 'OS-99801',
  outro: 'OS-99802',
  recusar: 'OS-99803',
  hostil: 'OS-99804',
  velha: 'OS-99806',
  corrigir: 'OS-99807',
  vizinha: 'OS-99808',
  jaTriada: 'OS-99809',
  detalheLongo: 'OS-99810',
  inativa: 'OS-99811',
};
const MACRO_INATIVO = { id: 'e2e-triar-macro-inativo', name: 'E2E Triar Macro Desativado' };
const SERVICO_INATIVO = { id: 'e2e-triar-servico-inativo', name: 'E2E Triar Serviço Desativado', macroServiceId: MACRO_INATIVO.id };
const HOSTIL = '<img src=x onerror=alert(1)> sala 3';

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-triar';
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
    sector: 'E-mail',
    location: '',
    priority: 'Trivial',
    status: 'Nova OS',
    assignedTeam: '',
    assignedEmail: '',
    vendorIds: [],
    macroServiceId: null,
    macroServiceName: null,
    serviceCatalogId: null,
    serviceCatalogName: null,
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

/** O que a tela mandou: cada PATCH de OS e cada ação. */
function pedidos(page: Page) {
  const patches: Array<{ updates?: Record<string, unknown> }> = [];
  const acoes: Array<{ acao?: string; chave?: string; id?: string; dados?: Record<string, unknown> }> = [];
  page.on('request', r => {
    const url = new URL(r.url());
    if (url.pathname !== '/api/tickets') return;
    if (r.method() === 'PATCH') patches.push(JSON.parse(r.postData() || '{}'));
    if (r.method() === 'POST' && url.searchParams.get('route') === 'acao') acoes.push(JSON.parse(r.postData() || '{}'));
  });
  return { patches, acoes };
}

/** O login pela tela, chegando por um link da Gestão com a OS. */
async function entrarNaOs(page: Page, id: string, extra = '') {
  await page.addInitScript(() => {
    const PREFIX = 'os-christus-release-seen:';
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
  });
  // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
  await desligarNovidades(page);
  await page.goto(`/?view=gestao&os=${id}${extra}`);
  await page.getByLabel('E-mail institucional').fill(adminEmail);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
  const painel = page.getByRole('region', { name: `OS ${id}` });
  await expect(painel.getByRole('heading', { name: id, level: 2 })).toBeVisible({ timeout: 20000 });
  return painel;
}

/** Abre o Triar pelo botão principal do painel e espera as equipes. */
async function abrirTriar(page: Page, id: string) {
  const painel = await entrarNaOs(page, id);
  await painel.getByRole('button', { name: 'Triar', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: `Triar ${id}` });
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByText('Carregando as equipes…')).toHaveCount(0, { timeout: 15000 });
  return dialogo;
}

const chip = (dialogo: ReturnType<Page['getByRole']>, rotulo: RegExp) => dialogo.getByRole('button', { name: rotulo });
const escolher = (dialogo: ReturnType<Page['getByRole']>, texto: string) =>
  dialogo.locator('label', { hasText: new RegExp(`^${texto}$`) }).click();

test.describe('Gestão: Triar (F3.5)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test.beforeEach(async ({ page }) => {
    // Nenhum e-mail sai daqui: os testes são sobre o documento.
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    for (const id of Object.values(OS)) await db().recursiveDelete(db().collection('tickets').doc(id));
    await db().collection('macroServices').doc(MACRO_INATIVO.id).delete();
    await db().collection('serviceCatalog').doc(SERVICO_INATIVO.id).delete();
  });

  test('?triar=1 com a OS já fora de Nova OS: não abre o Triar e diz por quê', async ({ page }) => {
    await semearOs(OS.jaTriada, 'Triada por outra pessoa', { status: 'Aguardando Parecer Técnico', ambientes: ['sala'], andar: '1' });
    await entrarNaOs(page, OS.jaTriada, '&triar=1');
    await expect(page.getByRole('alert')).toContainText(`A ${OS.jaTriada} já saiu de Nova OS (agora em Em análise)`);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('triar')).toBeNull();
  });

  test('o detalhe antigo intocado (230 caracteres, do formulário) não trava o aceite e fica como estava', async ({ page }) => {
    const antigo = 'd'.repeat(230);
    await semearOs(OS.detalheLongo, 'Lâmpada do banheiro', { location: antigo });
    const { acoes } = pedidos(page);
    const dialogo = await abrirTriar(page, OS.detalheLongo);
    await escolher(dialogo, 'Não informado');
    await escolher(dialogo, 'Construtora');
    await escolher(dialogo, 'Trivial');
    await dialogo.getByRole('button', { name: 'Aceitar · Em análise' }).click();
    await expect(dialogo).toHaveCount(0, { timeout: 15000 });
    const os = await lerOs(OS.detalheLongo);
    expect(os).toMatchObject({ status: 'Aguardando Parecer Técnico', location: antigo });
    expect(acoes[0].dados).not.toHaveProperty('detalhe');
  });

  test('a classificação desativada da OS aparece no Triar e, intocada, não trava o aceite', async ({ page }) => {
    await db().collection('macroServices').doc(MACRO_INATIVO.id).set({ ...MACRO_INATIVO, active: false });
    await db().collection('serviceCatalog').doc(SERVICO_INATIVO.id).set({ ...SERVICO_INATIVO, active: false });
    await semearOs(OS.inativa, 'Torneira do banheiro', {
      macroServiceId: MACRO_INATIVO.id, macroServiceName: MACRO_INATIVO.name, serviceCatalogId: SERVICO_INATIVO.id, serviceCatalogName: SERVICO_INATIVO.name,
    });
    const { acoes } = pedidos(page);
    const dialogo = await abrirTriar(page, OS.inativa);
    await expect(dialogo.getByRole('combobox', { name: /^Macroserviço/ }).locator('option:checked')).toHaveText(`${MACRO_INATIVO.name} (fora do catálogo)`);
    await expect(dialogo.getByRole('combobox', { name: /^Serviço/ }).locator('option:checked')).toHaveText(`${SERVICO_INATIVO.name} (fora do catálogo)`);
    await escolher(dialogo, 'Não informado');
    await escolher(dialogo, 'Construtora');
    await escolher(dialogo, 'Alta');
    await dialogo.getByRole('button', { name: 'Aceitar · Em análise' }).click();
    await expect(dialogo).toHaveCount(0, { timeout: 15000 });
    expect(await lerOs(OS.inativa)).toMatchObject({ status: 'Aguardando Parecer Técnico', macroServiceId: MACRO_INATIVO.id, serviceCatalogId: SERVICO_INATIVO.id });
    expect(acoes[0].dados).not.toHaveProperty('classificacao');
  });

  test('palpite pré-marcado e trocado: "Não se aplica" sozinho, um envio no duplo clique, e o nome novo na lista', async ({ page }) => {
    await semearOs(OS.palpite, 'Goteira no TELHADO do teatro');
    const { patches, acoes } = pedidos(page);
    const dialogo = await abrirTriar(page, OS.palpite);

    // O assunto no topo com o que casou marcado, e os dois chips do palpite marcados.
    await expect(dialogo.locator('mark', { hasText: 'TELHADO' })).toBeVisible();
    const telhado = chip(dialogo, /^Telhado\/cobertura · do assunto$/);
    const teatro = chip(dialogo, /^Teatro\/auditório · do assunto$/);
    await expect(telhado).toHaveAttribute('aria-pressed', 'true');
    await expect(teatro).toHaveAttribute('aria-pressed', 'true');
    // Teatro tem andar: a pergunta aparece.
    await expect(dialogo.getByRole('group', { name: 'Andar' })).toBeVisible();

    // Trocar: tirar o Teatro deixa só o Telhado, que não tem andar → a pergunta some.
    await teatro.click();
    await expect(teatro).toHaveAttribute('aria-pressed', 'false');
    await expect(dialogo.getByRole('group', { name: 'Andar' })).toHaveCount(0);
    await expect(dialogo.getByText(/não se aplica: nenhum desses ambientes tem andar/)).toBeVisible();

    await escolher(dialogo, 'Construtora');
    await escolher(dialogo, 'Alta');
    await dialogo.getByRole('button', { name: 'Aceitar · Em análise' }).dblclick();

    await expect(dialogo).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByRole('status').filter({ hasText: `${OS.palpite} aceita: Em análise.` })).toBeVisible();
    const os = await lerOs(OS.palpite);
    expect(os).toMatchObject({
      status: 'Aguardando Parecer Técnico',
      priority: 'Alta',
      assignedTeam: 'Construtora',
      ambientes: ['telhado'],
      andar: 'nao-se-aplica',
      ambienteDoPalpite: false,
      sector: 'E-mail',
    });
    // Um aceite só, pela ação, com a chave do aceite e nada fora de `dados`; nenhum PATCH.
    const aceites = acoes.filter(a => a.acao === 'aceitar');
    expect(aceites).toHaveLength(1);
    expect(aceites[0].chave).toMatch(/^aceite-[0-9a-f-]{36}$/);
    expect(Object.keys(aceites[0]).sort()).toEqual(['acao', 'chave', 'dados', 'id']);
    expect(aceites[0].dados).toEqual({ de: 'Nova OS', equipe: 'Construtora', urgencia: 'Alta', ambientes: ['telhado'], andar: 'nao-se-aplica' });
    expect(patches).toEqual([]);

    // A lista mostra o nome novo: sede, ambiente e assunto (o assunto gravado não muda).
    await expect(page.locator(`tr[data-os="${OS.palpite}"]`)).toContainText('PQL3 - Telhado - Goteira no TELHADO do teatro');
    expect(os.subject).toBe('Goteira no TELHADO do teatro');
    // E o painel troca o Triar pelo Trocar etapa.
    const painel = page.getByRole('region', { name: `OS ${OS.palpite}` });
    await expect(painel.getByRole('button', { name: 'Trocar etapa', exact: true })).toBeVisible();
  });

  test('"Outro" exige o detalhe antes de mandar; com ele, o detalhe vai para o local', async ({ page }) => {
    await semearOs(OS.outro, 'Vazamento perto do zelador');
    const { acoes } = pedidos(page);
    const dialogo = await abrirTriar(page, OS.outro);

    await dialogo.getByRole('button', { name: 'mais…' }).click();
    await chip(dialogo, /^Outro$/).click();
    await escolher(dialogo, 'Não informado');
    await escolher(dialogo, 'Construtora');
    await escolher(dialogo, 'Trivial');
    await dialogo.getByRole('button', { name: 'Aceitar · Em análise' }).click();

    await expect(dialogo.getByRole('alert')).toContainText('Falta escolher o detalhe do local (com “Outro”).');
    const detalhe = dialogo.getByLabel(/^Detalhe do local/);
    await expect(detalhe).toBeFocused();
    expect(acoes.filter(a => a.acao === 'aceitar')).toEqual([]);

    await detalhe.fill('Casa do zelador, fundos');
    await page.keyboard.press('Enter');
    await expect(dialogo).toHaveCount(0, { timeout: 15000 });
    const os = await lerOs(OS.outro);
    expect(os).toMatchObject({ status: 'Aguardando Parecer Técnico', ambientes: ['outro'], andar: 'nao-informado', location: 'Casa do zelador, fundos' });
  });

  // O aviso ficava na tela depois de preenchido o campo, e só saía no Aceitar seguinte.
  test('o aviso do que falta acompanha os campos, e o pé encosta na borda de baixo', async ({ page }) => {
    await semearOs(OS.outro, 'Vazamento perto do zelador');
    const { acoes } = pedidos(page);
    const dialogo = await abrirTriar(page, OS.outro);
    const alerta = dialogo.getByRole('alert');
    await expect(alerta).toHaveText('');
    const aceitar = dialogo.getByRole('button', { name: 'Aceitar · Em análise' });
    await aceitar.click();
    await expect(alerta).toHaveText('Falta escolher o ambiente, a equipe e a urgência.');
    await chip(dialogo, /^Sala/).click();
    await expect(alerta).toHaveText('Falta escolher o andar (ou “Não informado”), a equipe e a urgência.');
    await escolher(dialogo, '2º');
    await escolher(dialogo, 'Construtora');
    await expect(alerta).toHaveText('Falta escolher a urgência.');
    await escolher(dialogo, 'Alta');
    await expect(alerta).toHaveText('');

    await dialogo.getByRole('button', { name: 'Recusar…' }).click();
    await expect(alerta).toHaveText('');
    await dialogo.getByRole('button', { name: 'Recusar a OS' }).click();
    await expect(alerta).toContainText('Diga o motivo da recusa');
    await dialogo.getByLabel(/^Motivo da recusa/).fill('duplicada');
    await expect(alerta).toHaveText('');
    expect(acoes).toEqual([]);

    // Com todos os ambientes abertos o corpo rola: nada do formulário aparece por baixo do pé.
    await dialogo.getByRole('button', { name: 'mais…' }).click();
    await page.setViewportSize({ width: 1024, height: 600 });
    const medida = await dialogo.evaluate(el => {
      const corpo = el.firstElementChild!.lastElementChild as HTMLElement;
      corpo.scrollTop = 0;
      return {
        rola: corpo.scrollHeight > corpo.clientHeight,
        folga: Math.round(corpo.getBoundingClientRect().bottom - corpo.querySelector('.sticky')!.getBoundingClientRect().bottom),
      };
    });
    expect(medida).toEqual({ rola: true, folga: 0 });
  });

  test('Recusar: pede o motivo e cancela pelo caminho que já existe, sem ambiente nem andar', async ({ page }) => {
    await semearOs(OS.recusar, 'Pedido de churrasqueira nova');
    const { acoes } = pedidos(page);
    const dialogo = await abrirTriar(page, OS.recusar);

    await dialogo.getByRole('button', { name: 'Recusar…' }).click();
    const motivo = dialogo.getByLabel(/^Motivo da recusa/);
    await expect(motivo).toBeFocused();
    await dialogo.getByRole('button', { name: 'Recusar a OS' }).click();
    await expect(dialogo.getByRole('alert')).toContainText('Diga o motivo da recusa');
    expect(acoes).toEqual([]);

    await motivo.fill('Não é manutenção: é compra.');
    await dialogo.getByRole('button', { name: 'Recusar a OS' }).click();
    await expect(dialogo).toHaveCount(0, { timeout: 15000 });
    await expect.poll(async () => (await lerOs(OS.recusar)).status, { timeout: 15000 }).toBe('Cancelada');
    expect(acoes).toHaveLength(1);
    expect(acoes[0]).toMatchObject({ acao: 'trocar-etapa', dados: { etapa: 'Cancelada', motivo: 'Não é manutenção: é compra.', de: 'Nova OS' } });
    expect((await lerOs(OS.recusar)).ambientes).toBeUndefined();
  });

  test('o assunto hostil aparece como texto: nada executa, nenhum <img> nasce, e "sala" só é sugerida', async ({ page }) => {
    await semearOs(OS.hostil, HOSTIL);
    let alertou = false;
    page.on('dialog', async d => {
      alertou = true;
      await d.dismiss();
    });
    const dialogo = await abrirTriar(page, OS.hostil);

    await expect(dialogo.locator('[data-assunto-do-triar]')).toHaveText(HOSTIL);
    await expect(dialogo.locator('img')).toHaveCount(0);
    await expect(dialogo.locator('mark')).toHaveText(['sala']);
    // "sala" é palpite FRACO: aparece como sugestão, sem vir marcada.
    await expect(chip(dialogo, /^Sala · sugerido$/)).toHaveAttribute('aria-pressed', 'false');
    // Na lista e no painel, também texto.
    await expect(page.locator(`tr[data-os="${OS.hostil}"] img`)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(alertou).toBe(false);
  });

  test('a recusa do servidor fica no modal com a frase humana; a de tela velha pede para recarregar', async ({ page }) => {
    await semearOs(OS.velha, 'Porta do banheiro emperrada');
    let resposta = { status: 400, body: { ok: false, codigo: 'detalhe-invalido', error: 'x' } };
    await page.route(
      url => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao',
      route => route.fulfill({ status: resposta.status, contentType: 'application/json', body: JSON.stringify(resposta.body) })
    );
    const dialogo = await abrirTriar(page, OS.velha);
    await expect(chip(dialogo, /^Banheiro\/vestiário · do assunto$/)).toHaveAttribute('aria-pressed', 'true');
    await escolher(dialogo, 'Térreo');
    await escolher(dialogo, 'Construtora');
    await escolher(dialogo, 'Urgente');

    await dialogo.getByRole('button', { name: 'Aceitar · Em análise' }).click();
    await expect(dialogo.getByRole('alert')).toContainText('O detalhe precisa ser uma linha só');
    await expect(dialogo).toBeVisible();

    resposta = { status: 409, body: { ok: false, codigo: 'use-a-acao', error: 'Troque a etapa pela ação da OS.' } };
    await dialogo.getByRole('button', { name: 'Aceitar · Em análise' }).click();
    await expect(dialogo.getByRole('alert')).toContainText('Recarregue a página');
    // A escolha continua lá.
    await expect(chip(dialogo, /^Banheiro\/vestiário · do assunto$/)).toHaveAttribute('aria-pressed', 'true');
    expect((await lerOs(OS.velha)).status).toBe('Nova OS');
  });

  test('Editar OS: ambiente e andar pela ação corrigir-local, com a entrada interna; nada pelo PATCH', async ({ page }) => {
    await semearOs(OS.corrigir, 'Infiltração no banheiro', { status: 'Em andamento', ambientes: ['banheiro'], andar: '2', priority: 'Alta', assignedTeam: 'Construtora' });
    await semearOs(OS.vizinha, 'Mofo no corredor', { status: 'Em andamento', ambientes: ['corredor'], andar: '3', priority: 'Alta', assignedTeam: 'Construtora' });
    const { patches, acoes } = pedidos(page);
    const painel = await entrarNaOs(page, OS.corrigir);
    // C4: a vizinha (corredor, 3º) ainda não é do mesmo local: esta OS é do banheiro.
    // (Outras OS abertas da sede com banheiro podem contar; o teste olha só a vizinha.)
    const listaDoLocal = painel.getByRole('list', { name: 'OS abertas neste local' });
    const ver = painel.getByRole('button', { name: 'ver', exact: true });
    if (await ver.isVisible()) {
      await ver.click();
      await expect(listaDoLocal.getByRole('button', { name: OS.vizinha })).toHaveCount(0);
    }

    await painel.getByRole('button', { name: 'Editar', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: 'Editar OS' });
    await expect(dialogo.getByLabel('Equipe responsável')).toBeEnabled({ timeout: 15000 });
    await expect(dialogo.getByRole('button', { name: 'Banheiro/vestiário' })).toHaveAttribute('aria-pressed', 'true');
    // Corredor é o 9º da lista: fica no "mais…".
    await expect(dialogo.getByRole('button', { name: 'Corredor/hall' })).toHaveCount(0);
    await dialogo.getByRole('button', { name: 'mais…' }).click();
    await dialogo.getByRole('button', { name: 'Corredor/hall' }).click();
    await dialogo.locator('label', { hasText: /^3º$/ }).click();
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();

    await expect(dialogo).toHaveCount(0, { timeout: 15000 });
    const os = await lerOs(OS.corrigir);
    expect(os).toMatchObject({ ambientes: ['banheiro', 'corredor'], andar: '3' });
    const entrada = (os.history as Array<{ text?: string; visibility?: string }>).find(e => String(e.text).startsWith('Local corrigido:'));
    expect(entrada?.visibility).toBe('internal');
    expect(acoes.map(a => a.acao)).toEqual(['corrigir-local']);
    expect(acoes[0].chave).toMatch(/^local-[0-9a-f-]{36}$/);
    expect(patches).toEqual([]);

    // C4: agora o corredor do 3º é o mesmo local, e o "ver" leva à vizinha.
    await expect(painel.getByText(/abertas? neste local/)).toBeVisible();
    if (!(await listaDoLocal.isVisible())) await ver.click();
    await listaDoLocal.getByRole('button', { name: OS.vizinha }).click();
    await expect(page.getByRole('region', { name: `OS ${OS.vizinha}` })).toBeVisible();
  });
});
