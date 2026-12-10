import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';

/**
 * A RESPOSTA AO SOLICITANTE, FLUXO INTEIRO (F2.2b-1) — sem stub do /api/mail.
 *
 * Os specs escrever-na-os e gestao-nova fazem stub do envio; aqui a tela passa pelo caminho
 * de verdade: ação `escrever` → item na fila → `route=send` real → claim do item. O emulador
 * roda com o Gmail SEM credencial, então a entrega imediata falha de fato: a tela tem de dizer
 * que o sistema tenta de novo, e o item fica `failed` com uma tentativa (o worker entrega).
 *
 * E os destinos que nenhuma tela cobria (auditor, 10/12): sem e-mail do solicitante, o limite
 * de 20 respostas (429) e mais de 10 cópias, na Caixa; sem e-mail do solicitante no modal
 * Conversa da Gestão.
 */
const adminEmail = 'admin@test.local';
const password = 'Test@123456';
const OS_COM = 'OS-9961';
const OS_SEM = 'OS-9962';
const ASSUNTO_COM = 'E2E resposta com solicitante';
const ASSUNTO_SEM = 'E2E resposta sem solicitante';
const PLACEHOLDER = 'Mensagem para solicitante e interessados...';

const db = () => getFirestore(getApps().find(a => a.name === 'resposta') || initializeApp({ projectId: 'os-christus' }, 'resposta'));

async function semear(id: string, assunto: string, requesterEmail: string, requesterCcEmails: string[] = []) {
  const agora = new Date();
  await db().collection('tickets').doc(id).set({
    id, trackingToken: `trk_resposta_${id}`, subject: assunto, requester: 'Solicitante E2E', requesterEmail, requesterCcEmails,
    type: 'Manutenção Predial Estrutural', regionId: 'universidade', region: 'Universidade', siteId: 'pql3', sede: 'PQL3',
    sector: 'Recepção', location: 'Sala 4', priority: 'Alta', status: 'Em andamento', assignedTeam: '', assignedEmail: '',
    macroServiceId: null, macroServiceName: null, serviceCatalogId: null, serviceCatalogName: null, attachments: [], waterIssue: false,
    time: agora, createdAt: agora, updatedAt: agora,
    history: [{ id: `h-${id}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
  });
}

async function abrirNaCaixa(page: Page, assunto: string, id: string) {
  await loginWithPassword(page, adminEmail, password);
  const diretorio = page.waitForResponse(r => new URL(r.url()).pathname === '/api/directory' && r.request().method() === 'GET');
  await page.getByTitle('Caixa de Entrada', { exact: true }).click();
  await diretorio;
  await page.getByText(assunto).first().click();
  await expect(page.getByText(id).first()).toBeVisible();
  await page.getByRole('button', { name: 'Mensagem aos Interessados' }).click();
}

const historicoTem = async (id: string, texto: string) =>
  JSON.stringify((await db().collection('tickets').doc(id).get()).data()?.history || []).includes(texto);

test.describe('resposta ao solicitante: fluxo integrado', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ viewport: { width: 1680, height: 950 } });

  test.beforeEach(async () => {
    await semear(OS_COM, ASSUNTO_COM, 'solicitante.e2e@test.local');
    await semear(OS_SEM, ASSUNTO_SEM, '');
    for (const d of (await db().collection('rateLimits').get()).docs) if (d.id.startsWith('resposta-ao-solicitante__')) await d.ref.delete();
  });
  test.afterAll(async () => {
    for (const id of [OS_COM, OS_SEM]) {
      await db().recursiveDelete(db().collection('tickets').doc(id));
      for (const d of (await db().collection('emailOutbox').where('ticketId', '==', id).get()).docs) await d.ref.delete();
    }
    for (const d of (await db().collection('rateLimits').get()).docs) if (d.id.startsWith('resposta-ao-solicitante__')) await d.ref.delete();
  });

  test('Caixa: a entrega real falha (Gmail sem credencial) → aviso de nova tentativa, item failed', async ({ page }) => {
    // Com GMAIL_* no ambiente, a API herdaria a credencial e tentaria um envio REAL (auditor, 10/12).
    test.skip(Boolean(process.env.GMAIL_CLIENT_ID || process.env.GMAIL_REFRESH_TOKEN), 'precisa da API sem credencial do Gmail');
    let envios = 0;
    page.on('response', r => {
      const u = new URL(r.url());
      if (u.pathname === '/api/mail' && u.searchParams.get('route') === 'send') envios += 1;
    });
    await abrirNaCaixa(page, ASSUNTO_COM, OS_COM);
    await page.getByPlaceholder(PLACEHOLDER).fill(`resposta integrada ${Date.now()}`);
    const acao = page.waitForResponse(r => new URL(r.url()).searchParams.get('route') === 'acao' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Enviar aos Interessados' }).click();
    const outboxKey = ((await (await acao).json()) as { email?: { outboxKey?: string } }).email?.outboxKey;
    expect(outboxKey).toBeTruthy();
    await expect(page.getByRole('status').filter({ hasText: 'o sistema tenta de novo sozinho' })).toBeVisible({ timeout: 20000 });
    await expect.poll(() => envios, { timeout: 15000 }).toBe(1);
    const item = (await db().collection('emailOutbox').doc(`${OS_COM}__${outboxKey}`).get()).data();
    expect(item?.attempts).toBe(1);
    expect(item?.status).toBe('failed');
  });

  test('Caixa: OS sem e-mail do solicitante → aviso, nenhum item na fila', async ({ page }) => {
    await abrirNaCaixa(page, ASSUNTO_SEM, OS_SEM);
    await page.getByPlaceholder(PLACEHOLDER).fill(`sem solicitante ${Date.now()}`);
    await page.getByRole('button', { name: 'Enviar aos Interessados' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'não tem e-mail do solicitante' })).toBeVisible({ timeout: 20000 });
    expect((await db().collection('emailOutbox').where('ticketId', '==', OS_SEM).get()).size).toBe(0);
  });

  test('Caixa: limite de respostas (429 real) → aviso, texto mantido, nada gravado', async ({ page }) => {
    // Enche o MESMO contador que o servidor lê (tickets.js `limiteDeRespostasRef`): 20 na janela.
    const admin = (await db().collection('users').where('email', '==', adminEmail).get()).docs[0];
    const quem = createHash('sha256').update(`resposta-ao-solicitante:${admin?.data()?.authUid}`).digest('hex').slice(0, 40);
    await db().collection('rateLimits').doc(`resposta-ao-solicitante__${quem}`).set({ windowStart: Date.now(), count: 20, updatedAt: new Date() });
    await abrirNaCaixa(page, ASSUNTO_COM, OS_COM);
    const campo = page.getByPlaceholder(PLACEHOLDER);
    const texto = `limite ${Date.now()}`;
    await campo.fill(texto);
    const acao = page.waitForResponse(r => new URL(r.url()).searchParams.get('route') === 'acao' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Enviar aos Interessados' }).click();
    expect((await acao).status()).toBe(429);
    await expect(page.getByRole('status').filter({ hasText: 'Limite de respostas' })).toBeVisible({ timeout: 20000 });
    await expect(campo).toHaveValue(texto);
    expect(await historicoTem(OS_COM, texto)).toBe(false);
  });

  test('Caixa: mais de 10 cópias → diz o motivo (não "a conexão"), texto mantido, nada gravado', async ({ page }) => {
    // OS aberta por e-mail chega com 11+ interessados (mail.js não tem teto na entrada).
    const onze = Array.from({ length: 11 }, (_, i) => `copia${i}@cliente.example`);
    await semear(OS_COM, ASSUNTO_COM, 'solicitante.e2e@test.local', onze);
    await abrirNaCaixa(page, ASSUNTO_COM, OS_COM);
    const novo = page.getByPlaceholder('email@dominio.com, outro@dominio.com');
    await novo.fill('mais.um@cliente.example');
    await novo.press('Enter');
    const campo = page.getByPlaceholder(PLACEHOLDER);
    const texto = `copias ${Date.now()}`;
    await campo.fill(texto);
    let patches = 0;
    page.on('request', r => { if (new URL(r.url()).pathname === '/api/tickets' && r.method() === 'PATCH') patches += 1; });
    await page.getByRole('button', { name: 'Enviar aos Interessados' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'no máximo 10 cópias. Tire 2' })).toBeVisible({ timeout: 20000 });
    await expect(campo).toHaveValue(texto);
    expect(patches).toBe(0);
    expect(await historicoTem(OS_COM, texto)).toBe(false);
    expect((await db().collection('tickets').doc(OS_COM).get()).data()?.requesterCcEmails).toEqual(onze);
  });

  test('Conversa da Gestão: OS sem e-mail do solicitante → aviso', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    await page.goto('/?view=os-board');
    await page.locator('table tbody tr').filter({ hasText: OS_SEM }).getByTitle('Conversa').click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Conversa da OS').first()).toBeVisible();
    await modal.getByRole('button', { name: 'Mensagem ao solicitante' }).click();
    await modal.locator('textarea').fill(`conversa sem solicitante ${Date.now()}`);
    await modal.getByRole('button', { name: 'Enviar ao solicitante' }).click();
    await expect(modal.getByText(/não tem e-mail de solicitante/)).toBeVisible({ timeout: 20000 });
  });
});
