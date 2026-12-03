import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';

/**
 * UMA NOTA NÃO DESFAZ A ESCOLHA DE TERCEIROS DE OUTRA PESSOA (auditor, 03/12/2026).
 *
 * A seleção de terceiros da triagem é montada ao abrir a OS. Toda nota interna
 * regravava `vendorIds` e `assignedEmail` a partir dela: se outro gestor tirasse um
 * terceiro da OS enquanto esta tela estava aberta, a primeira nota daqui o devolvia,
 * sem ninguém ter mexido em terceiro. (Com `assignedEmail` o padrão já existia antes.)
 *
 * O auditor reproduziu esperando os 30 s do refresh trazerem a mudança para a tela.
 * A espera não muda o defeito — o refresh atualiza a OS, não a seleção —, então aqui
 * a outra pessoa grava e a nota sai logo em seguida. O teste confere o DOCUMENTO.
 *
 * O PAINEL tinha o mesmo defeito pelo caminho inverso: ele compara a escolha com a OS
 * já refrescada, e por isso o refresh é o que o expõe. Mudar só a urgência e salvar
 * devolvia o terceiro tirado pela outra pessoa (cenário S6 do auditor).
 */
const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS_ID = 'OS-9952';
const ASSUNTO = 'E2E nota não desfaz a escolha de terceiro de outra pessoa';
const COM_EMAIL = { id: 'e2e-concorrente-com', name: 'E2E Concorrente Com Email', email: 'com@e2e-concorrente.teste' };
const SEM_EMAIL = { id: 'e2e-concorrente-sem', name: 'E2E Concorrente Sem Email', email: '' };

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-terceiros-concorrente';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

const lerOs = async () => (await db().collection('tickets').doc(OS_ID).get()).data() || {};

test.describe('nota e painel com a escolha de terceiros mudada por outra pessoa', () => {
  test.use({ viewport: { width: 1680, height: 950 } });

  test.beforeEach(async ({ page }) => {
    const agora = new Date();
    for (const v of [COM_EMAIL, SEM_EMAIL]) {
      await db().collection('vendors').doc(v.id).set({ ...v, contact: '', tags: [], active: true, createdAt: agora, updatedAt: agora });
    }
    await db().collection('tickets').doc(OS_ID).set({
      id: OS_ID,
      trackingToken: 'trk_e2eterceiroconcorrente',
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
      vendorIds: [COM_EMAIL.id, SEM_EMAIL.id],
      assignedEmail: COM_EMAIL.email,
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
      history: [{ id: 'h-e2e-9952', type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    });
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    await db().collection('tickets').doc(OS_ID).delete();
    for (const v of [COM_EMAIL, SEM_EMAIL]) await db().collection('vendors').doc(v.id).delete();
  });

  /** Abre a OS com o diretório já lido e o painel aberto: a seleção tem os dois. */
  async function abrirOs(page: Page) {
    await loginWithPassword(page, loginEmail, loginPassword);
    const diretorio = page.waitForResponse(r => new URL(r.url()).pathname === '/api/directory' && r.request().method() === 'GET');
    await page.getByTitle('Caixa de Entrada', { exact: true }).click();
    await diretorio;
    await page.getByText(ASSUNTO).first().click();
    await expect(page.getByText(OS_ID).first()).toBeVisible();
    await page.getByRole('button', { name: 'Atualizar OS' }).click();
    await expect(page.getByRole('button', { name: 'Gerenciar terceiros' })).toBeVisible();
  }

  /** Outro gestor tira o terceiro sem e-mail, pelo servidor. */
  const outraPessoaTiraOSemEmail = () =>
    db().collection('tickets').doc(OS_ID).update({ vendorIds: [COM_EMAIL.id], updatedAt: new Date() });

  /**
   * O refresh traz a OS atualizada para a tela, mas não refaz a seleção. É o que o
   * auditor esperava 33 s para acontecer; aqui ele vem pelo gatilho que o próprio app
   * já tem (voltar o foco à janela), e o teste espera a leitura incremental chegar.
   */
  /**
   * ⚠️ A leitura incremental precisa TRAZER a mudança da outra pessoa. Sem conferir o
   * corpo, uma leitura vazia deixaria a tela com a OS antiga, o painel não veria
   * diferença nenhuma e o teste passaria sem exercitar o defeito (auditor, 03/12).
   */
  async function refrescar(page: Page, vendorIdsEsperados: string[]) {
    const leitura = page.waitForResponse(
      r => new URL(r.url()).pathname === '/api/tickets' && new URL(r.url()).searchParams.has('since') && r.request().method() === 'GET'
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const corpo = (await (await leitura).json()) as { tickets?: Array<{ id: string; vendorIds?: string[] }> };
    const os = (corpo.tickets || []).find(t => t.id === OS_ID);
    expect(os?.vendorIds, 'a leitura incremental trouxe a OS com a escolha da outra pessoa').toEqual(vendorIdsEsperados);
    await page.waitForTimeout(300);
  }

  const urgencia = (page: Page) => page.locator('select:has(option:text("Selecione a urgência..."))');

  test('o painel que muda só a urgência mantém o terceiro que a outra pessoa gravou', async ({ page }) => {
    await abrirOs(page);
    await outraPessoaTiraOSemEmail();
    await refrescar(page, [COM_EMAIL.id]);

    await urgencia(page).selectOption('Urgente');
    await page.getByRole('button', { name: 'Salvar painel' }).first().click();

    await expect.poll(async () => (await lerOs()).priority, { timeout: 15000 }).toBe('Urgente');
    const depois = await lerOs();
    expect(depois.vendorIds).toEqual([COM_EMAIL.id]);
    expect(depois.assignedEmail).toBe(COM_EMAIL.email);
  });

  test('contraprova: tirar o terceiro no painel ainda grava', async ({ page }) => {
    await abrirOs(page);
    await page.getByRole('button', { name: 'Gerenciar terceiros' }).click();
    await page.getByRole('dialog').getByRole('button', { name: `Remover ${SEM_EMAIL.name}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click();
    await page.getByRole('button', { name: 'Salvar painel' }).first().click();

    await expect.poll(async () => JSON.stringify((await lerOs()).vendorIds), { timeout: 15000 }).toBe(JSON.stringify([COM_EMAIL.id]));
  });

  test('o documento mantém o que a outra pessoa gravou', async ({ page }) => {
    await abrirOs(page);
    await outraPessoaTiraOSemEmail();

    const nota = `nota sem mexer em terceiro ${Date.now()}`;
    await page.getByPlaceholder('Adicione uma nota interna...').fill(nota);
    await page.getByRole('button', { name: 'Salvar Nota' }).click();

    await expect.poll(async () => JSON.stringify((await lerOs()).history || []), { timeout: 15000 }).toContain(nota);
    const depois = await lerOs();
    expect(depois.vendorIds).toEqual([COM_EMAIL.id]);
    expect(depois.assignedEmail).toBe(COM_EMAIL.email);
  });
});
