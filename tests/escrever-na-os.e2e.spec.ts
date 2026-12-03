import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';

/**
 * A NOTA PELA AÇÃO `escrever` (F2.2a, 03/12/2026).
 *
 * A nota ia pelo PATCH genérico e levava junto urgência, equipe, diretores e a lista de
 * anexos montados quando a OS foi aberta. Com a tela aberta há algum tempo, a nota
 * desfazia a urgência que outra pessoa tinha mudado e apagava da OS o anexo que ela
 * tinha subido. Agora a nota vai só com o texto (e os anexos DELA), e o que a pessoa
 * mexeu no painel vai num PATCH só com esses campos.
 *
 * A "outra pessoa" grava pelo servidor (Admin SDK), como em `terceiros-nota-concorrente`:
 * o que importa é a tela desta pessoa estar com a OS de ANTES. O teste confere o DOCUMENTO.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const directorEmail = process.env.E2E_DIRECTOR_EMAIL || 'diretor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS_ID = 'OS-9954';
const ASSUNTO = 'E2E nota pela ação escrever';
const ANEXO_DE_B = {
  id: 'e2e-anexo-de-b',
  name: 'foto-de-b.jpg',
  path: `attachments/tickets/messages/${OS_ID}/internal/foto-de-b.jpg`,
  url: '',
  contentType: 'image/jpeg',
  size: 10,
  category: 'message',
};

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-escrever';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

const lerOs = async () => (await db().collection('tickets').doc(OS_ID).get()).data() || {};

/** O que a tela mandou: corpo de cada PATCH e de cada ação. */
function gravarPedidos(page: Page) {
  const patches: Array<{ updates?: Record<string, unknown> }> = [];
  const acoes: Array<{ acao?: string; chave?: string; dados?: Record<string, unknown> }> = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname !== '/api/tickets') return;
    if (request.method() === 'PATCH') patches.push(JSON.parse(request.postData() || '{}'));
    if (request.method() === 'POST' && url.searchParams.get('route') === 'acao') acoes.push(JSON.parse(request.postData() || '{}'));
  });
  return { patches, acoes };
}

test.describe('escrever na OS pela ação do servidor', () => {
  test.describe.configure({ mode: 'serial' });
  // O painel da OS só fica ao lado da conversa em tela larga.
  test.use({ viewport: { width: 1680, height: 950 } });

  test.beforeEach(async ({ page }) => {
    const agora = new Date();
    await db().collection('tickets').doc(OS_ID).set({
      id: OS_ID,
      trackingToken: 'trk_e2eescrevernaos',
      subject: ASSUNTO,
      requester: 'Solicitante E2E',
      requesterEmail: 'solicitante@test.local',
      requesterCcEmails: [],
      type: 'Manutenção Predial Estrutural',
      regionId: 'universidade',
      region: 'Universidade',
      siteId: 'pql3',
      sede: 'PQL3',
      sector: 'Recepção',
      location: 'Sala 4',
      priority: 'Alta',
      status: 'Em andamento',
      assignedTeam: '',
      assignedEmail: '',
      macroServiceId: null,
      macroServiceName: null,
      serviceCatalogId: null,
      serviceCatalogName: null,
      directorIds: ['user-director-e2e'],
      directorEmails: [directorEmail],
      attachments: [],
      waterIssue: false,
      time: agora,
      createdAt: agora,
      updatedAt: agora,
      history: [{ id: 'h-e2e-9954', type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    });
    // Nenhum e-mail sai daqui.
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    await db().collection('tickets').doc(OS_ID).delete();
  });

  async function abrirOs(page: Page, email: string) {
    await loginWithPassword(page, email, password);
    const diretorio = page.waitForResponse(r => new URL(r.url()).pathname === '/api/directory' && r.request().method() === 'GET');
    await page.getByTitle('Caixa de Entrada', { exact: true }).click();
    await diretorio;
    await page.getByText(ASSUNTO).first().click();
    await expect(page.getByText(OS_ID).first()).toBeVisible();
  }

  const campoDaNota = (page: Page) => page.getByPlaceholder('Adicione uma nota interna...');

  test('a nota não desfaz o anexo nem a urgência que outra pessoa gravou', async ({ page }) => {
    const { patches, acoes } = gravarPedidos(page);
    await abrirOs(page, adminEmail);

    // B, com a OS aberta em outra tela: sobe um anexo e muda a urgência.
    await db().collection('tickets').doc(OS_ID).update({
      attachments: [{ ...ANEXO_DE_B, uploadedAt: new Date() }],
      priority: 'Urgente',
      updatedAt: new Date(),
    });

    const nota = `nota de A com a tela antiga ${Date.now()}`;
    await campoDaNota(page).fill(nota);
    await page.getByRole('button', { name: 'Salvar Nota' }).click();

    await expect.poll(async () => JSON.stringify((await lerOs()).history || []), { timeout: 15000 }).toContain(nota);
    const depois = await lerOs();
    expect(depois.priority).toBe('Urgente');
    expect((depois.attachments || []).map((a: { path?: string }) => a.path)).toEqual([ANEXO_DE_B.path]);

    // A nota foi pela ação, só com o texto; nenhum PATCH (A não mexeu no painel).
    const escritas = acoes.filter(a => a.acao === 'escrever');
    expect(escritas).toHaveLength(1);
    expect(escritas[0].chave).toMatch(/^nota-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(escritas[0].dados).toEqual({ modo: 'interna', texto: nota, anexos: [] });
    expect(patches).toEqual([]);
    // A entrada é do servidor: interna, com o remetente do token.
    const entrada = (depois.history as Array<Record<string, unknown>>).find(e => e.text === nota);
    expect(entrada).toMatchObject({ type: 'internal', visibility: 'internal', id: escritas[0].chave });
  });

  test('a urgência mexida por A vai num PATCH só com ela, e a nota pela ação', async ({ page }) => {
    const { patches, acoes } = gravarPedidos(page);
    await abrirOs(page, adminEmail);
    await page.getByRole('button', { name: 'Atualizar OS' }).click();

    await page.locator('select:has(option:text("Selecione a urgência..."))').selectOption('Urgente');
    const nota = `nota com urgência mexida ${Date.now()}`;
    await campoDaNota(page).fill(nota);
    await page.getByRole('button', { name: 'Salvar Nota' }).click();

    await expect.poll(async () => JSON.stringify((await lerOs()).history || []), { timeout: 15000 }).toContain(nota);
    expect((await lerOs()).priority).toBe('Urgente');
    expect(patches.map(p => p.updates)).toEqual([{ priority: 'Urgente' }]);
    expect(acoes.filter(a => a.acao === 'escrever').map(a => a.dados)).toEqual([{ modo: 'interna', texto: nota, anexos: [] }]);
  });

  /**
   * ⚠️ O PATCH recusa `history[].attachments` desde a F2.2a — mas as telas que ainda
   * gravam pelo PATCH (painel, aceite, duplicar, aguardando retorno) mandam o histórico
   * INTEIRO, com as mensagens antigas e os anexos delas. A recusa só pode olhar as
   * entradas NOVAS; senão nenhuma OS com foto na conversa salvaria o painel de novo.
   */
  test('o painel ainda salva numa OS que já tem mensagem com anexo', async ({ page }) => {
    const agora = new Date();
    await db().collection('tickets').doc(OS_ID).update({
      attachments: [{ ...ANEXO_DE_B, uploadedAt: agora }],
      history: [
        { id: 'h-e2e-9954', type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' },
        {
          id: 'h-e2e-9954-foto',
          type: 'internal',
          sender: 'Gestor E2E (Gestor)',
          time: agora,
          text: 'foto do local',
          visibility: 'internal',
          attachments: [{ ...ANEXO_DE_B, uploadedAt: agora }],
        },
      ],
    });
    await abrirOs(page, adminEmail);
    await page.getByRole('button', { name: 'Atualizar OS' }).click();
    await page.locator('select:has(option:text("Selecione a urgência..."))').selectOption('Urgente');
    await page.getByRole('button', { name: 'Salvar painel' }).first().click();

    await expect(page.getByText('Painel da OS atualizado.')).toBeVisible({ timeout: 10000 });
    expect((await lerOs()).priority).toBe('Urgente');
  });

  test('o Diretor escreve nota e à Diretoria, mas não responde ao solicitante', async ({ page }) => {
    await abrirOs(page, directorEmail);

    await expect(page.getByRole('button', { name: 'Mensagem à Diretoria' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mensagem aos Interessados' })).toHaveCount(0);

    // A nota interna continua dele.
    const nota = `nota do diretor ${Date.now()}`;
    await campoDaNota(page).fill(nota);
    await page.getByRole('button', { name: 'Salvar Nota' }).click();
    await expect.poll(async () => JSON.stringify((await lerOs()).history || []), { timeout: 15000 }).toContain(nota);
  });

  /**
   * ⚠️ Na conversa da Gestão o anexo sumia se a pessoa digitasse ANTES de anexar: o campo
   * de arquivo era limpo antes de o React ler a lista, e a nota ia com `anexos: []`.
   */
  test('na Gestão, digitar e depois anexar: o anexo vai junto com a nota', async ({ page }) => {
    const { acoes } = gravarPedidos(page);
    await loginWithPassword(page, adminEmail, password);
    await page.goto('/?view=os-board');
    const linha = page.locator('table tbody tr').filter({ hasText: OS_ID });
    await linha.getByTitle('Conversa').click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Conversa da OS').first()).toBeVisible();

    const nota = `nota com anexo pela Gestão ${Date.now()}`;
    await modal.locator('textarea').fill(nota);
    await modal.locator('input[type=file]').setInputFiles({
      name: 'planta.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
    });
    await expect(modal.getByText('planta.pdf')).toBeVisible();
    await modal.getByRole('button', { name: 'Registrar nota' }).click();

    await expect.poll(async () => JSON.stringify((await lerOs()).history || []), { timeout: 15000 }).toContain(nota);
    const escritas = acoes.filter(a => a.acao === 'escrever');
    expect(escritas).toHaveLength(1);
    expect((escritas[0].dados?.anexos as Array<{ name?: string }>).map(a => a.name)).toEqual(['planta.pdf']);
    expect(((await lerOs()).attachments || []).map((a: { name?: string }) => a.name)).toContain('planta.pdf');
  });

  test('texto acima do teto: a tela avisa e não grava', async ({ page }) => {
    const { patches, acoes } = gravarPedidos(page);
    await abrirOs(page, adminEmail);
    const antes = ((await lerOs()).history || []).length;

    await campoDaNota(page).fill('a'.repeat(5001));
    await expect(page.getByText('5.001 de 5.000 caracteres')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'passou do limite' })).toBeVisible();
    await page.getByRole('button', { name: 'Salvar Nota' }).click();

    await expect(page.getByText(/limite é 5\.000.*nada foi gravado/)).toBeVisible();
    // O texto continua lá, inteiro: nada foi cortado.
    await expect(campoDaNota(page)).toHaveValue('a'.repeat(5001));
    await page.waitForTimeout(1000);
    expect(acoes).toEqual([]);
    expect(patches).toEqual([]);
    expect(((await lerOs()).history || []).length).toBe(antes);
  });
});
