import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';

/**
 * DIRETÓRIO FORA DO AR NÃO DESLIGA O TERCEIRO DA OS (auditor, F1, 03/12/2026).
 *
 * A triagem monta `assignedEmail` e `vendorIds` a partir do diretório (equipes e
 * terceiros). Quando o GET /api/directory falhava — ou ainda não tinha respondido —
 * as listas ficavam vazias, a equipe "Terceiro" deixava de ser reconhecida como
 * externa, e QUALQUER nota interna gravava `vendorIds: []` e `assignedEmail: ""`.
 * O vínculo da OS com o terceiro sumia sem aviso nenhum.
 *
 * O teste confere o DOCUMENTO, não a tela: a tela dizia "nota salva" nos dois casos.
 */
const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS_ID = 'OS-9951';
const ASSUNTO = 'E2E diretório fora do ar não desliga o terceiro';
const VINCULO = { vendorIds: ['e2e-terceiro-diretorio'], assignedEmail: 'contato@e2e-terceiro.teste' };

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-terceiros-diretorio';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function criarOs() {
  const agora = new Date();
  await db().collection('tickets').doc(OS_ID).set({
    id: OS_ID,
    trackingToken: 'trk_e2eterceirodiretorio',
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
    location: 'Sala 9',
    priority: 'Alta',
    status: 'Em andamento',
    assignedTeam: 'Terceiro',
    ...VINCULO,
    macroServiceId: null,
    macroServiceName: null,
    serviceCatalogId: null,
    serviceCatalogName: null,
    directorIds: [],
    directorEmails: [],
    waterIssue: false,
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    history: [{ id: 'h-e2e-9951', type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
  });
}

const lerOs = async () => (await db().collection('tickets').doc(OS_ID).get()).data() || {};

/** Só a LEITURA do diretório cai. A gravação da OS continua indo ao servidor de verdade. */
async function derrubarDiretorio(page: Page) {
  await page.route('**/api/directory**', route =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"indisponível"}' })
      : route.continue()
  );
}

async function abrirOs(page: Page) {
  await page.getByTitle('Caixa de Entrada', { exact: true }).click();
  await page.getByText(ASSUNTO).first().click();
  await expect(page.getByText(OS_ID).first()).toBeVisible();
}

test.describe('triagem com o diretório fora do ar', () => {
  test.describe.configure({ mode: 'serial' });
  // O painel rápido da OS só fica ao lado da conversa em tela larga.
  test.use({ viewport: { width: 1680, height: 950 } });

  test.beforeEach(async ({ page }) => {
    await criarOs();
    // Nenhum e-mail sai daqui.
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    await db().collection('tickets').doc(OS_ID).delete();
  });

  test('a nota interna grava, e o vínculo com o terceiro fica como estava', async ({ page }) => {
    await loginWithPassword(page, loginEmail, loginPassword);
    await derrubarDiretorio(page);
    await abrirOs(page);

    const nota = `nota com o diretório fora ${Date.now()}`;
    await page.getByPlaceholder('Adicione uma nota interna...').fill(nota);
    await page.getByRole('button', { name: 'Salvar Nota' }).click();

    // Espera a nota chegar ao documento: sem isto, o teste leria o doc antes do PATCH
    // e passaria por não ter acontecido nada.
    await expect.poll(async () => JSON.stringify((await lerOs()).history || []), { timeout: 15000 }).toContain(nota);
    const depois = await lerOs();
    expect(depois.vendorIds).toEqual(VINCULO.vendorIds);
    expect(depois.assignedEmail).toBe(VINCULO.assignedEmail);
  });

  test('o painel não salva sem o diretório, e diz por quê', async ({ page }) => {
    await loginWithPassword(page, loginEmail, loginPassword);
    await derrubarDiretorio(page);
    await abrirOs(page);

    const patches: string[] = [];
    page.on('request', r => {
      if (r.method() === 'PATCH' && new URL(r.url()).pathname === '/api/tickets') patches.push(r.postData() || '');
    });
    await page.getByRole('button', { name: 'Atualizar OS' }).click();
    await page.getByRole('button', { name: 'Salvar painel' }).first().click();

    await expect(page.getByText(/terceiros e as equipes não carregaram/i).first()).toBeVisible();
    await page.waitForTimeout(1000);
    expect(patches, 'o painel mandou PATCH sem o diretório').toEqual([]);
    const depois = await lerOs();
    expect(depois.vendorIds).toEqual(VINCULO.vendorIds);
    expect(depois.assignedEmail).toBe(VINCULO.assignedEmail);
  });
});
