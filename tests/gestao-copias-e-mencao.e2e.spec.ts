import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { desligarNovidades } from './e2e/login';

/**
 * O COMPOSITOR DA GESTÃO NOVA EDITA AS CÓPIAS DA OS (F3.3, 12/2026).
 *
 * As cópias são DA OS: o que se mexe no compositor vai ao PATCH antes da resposta, e só se
 * mexeu. O servidor relê a OS para despachar o e-mail (o item da fila não guarda cópia),
 * então o que se confere é o DOCUMENTO da OS e o item que a ação criou. Mais: sugestões da
 * sede, @menção, o modo que volta à nota interna, o erro da OS A que aparece na B, e a
 * mensagem só com anexo.
 *
 * Duas OS travadas há 7000 e 6999 dias: ficam no topo da lista, a A logo acima da B.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';
const OS_A = 'OS-99611';
const OS_B = 'OS-99612';
/** Três OS da mesma sede que a A, com a mesma cópia: o piso de amostra da sugestão. */
const DA_SEDE = ['OS-99613', 'OS-99614', 'OS-99615'];
const TODAS = [OS_A, OS_B, ...DA_SEDE];
const SUGERIDA = 'sugerida.e2e@test.local';

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório.');
  const nome = 'serv3-e2e-copias';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function semearOs(id: string, extra: Record<string, unknown> = {}) {
  const agora = new Date();
  const ref = db().collection('tickets').doc(id);
  await db().recursiveDelete(ref);
  await ref.set({
    id,
    trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject: `E2E cópias ${id}`,
    requester: 'Solicitante E2E',
    requesterEmail: 'solicitante@test.local',
    requesterCcEmails: [],
    type: 'Manutenção Predial Estrutural',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'dl',
    sede: 'DL',
    sector: 'Recepção',
    location: 'Sala 3',
    priority: 'Alta',
    assignedTeam: 'Construtora',
    macroServiceId: null,
    macroServiceName: null,
    serviceCatalogId: null,
    serviceCatalogName: null,
    waterIssue: false,
    status: 'Aguardando Parecer Técnico',
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    stageEnteredAt: agora,
    history: [{ id: `h-${id}`, type: 'customer', visibility: 'public', sender: 'Solicitante E2E', time: agora, text: 'abertura' }],
    ...extra,
  });
}

const lerOs = async (id: string) => (await db().collection('tickets').doc(id).get()).data() || {};

async function entrarPeloLink(page: Page, url: string) {
  await page.addInitScript(() => {
    const PREFIX = 'os-christus-release-seen:';
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
  });
  // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
  await desligarNovidades(page);
  await page.goto(url);
  await page.getByLabel('E-mail institucional').fill(adminEmail);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
}

const painelDe = (page: Page, id: string) => page.getByRole('region', { name: `OS ${id}` });
const campo = (page: Page, id: string) => painelDe(page, id).locator('#compositor-da-os-texto');
const campoDaCopia = (page: Page, id: string) => painelDe(page, id).getByRole('textbox', { name: /Acrescentar cópia/ });
const copias = (page: Page, id: string) => painelDe(page, id).getByRole('list', { name: 'Cópias desta OS' }).getByRole('listitem');
const ehAcao = (url: URL) => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao';

async function abrir(page: Page, id: string) {
  await entrarPeloLink(page, `/?view=gestao&os=${id}`);
  await expect(painelDe(page, id).getByText(`E2E cópias ${id}`).first()).toBeVisible({ timeout: 20000 });
}

async function escolherModo(page: Page, id: string, modo: 'Nota interna' | 'Solicitante') {
  await painelDe(page, id).locator('label').filter({ has: page.getByRole('radio', { name: modo }) }).click();
  await expect(painelDe(page, id).getByRole('radio', { name: modo })).toBeChecked();
}

/** O /api/mail responde 200 sem enviar (nenhum e-mail sai do teste). */
async function semEnvioDeVerdade(page: Page) {
  await page.route(
    url => url.pathname === '/api/mail',
    route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
  );
}

/** Os pedidos que mudam a OS, na ordem: PATCH (cópias) e POST da ação. */
function pedidosQueGravam(page: Page) {
  const pedidos: string[] = [];
  page.on('request', r => {
    const url = new URL(r.url());
    if (url.pathname !== '/api/tickets') return;
    if (r.method() === 'PATCH') pedidos.push(`PATCH ${r.postData()}`);
    else if (r.method() === 'POST' && ehAcao(url)) pedidos.push('ACAO');
  });
  return pedidos;
}

test.describe('Gestão (nova): cópias, sugestões e @menção no compositor', () => {
  test.beforeEach(async () => {
    await semearOs(OS_A, { requesterCcEmails: ['velha@test.local'], stageEnteredAt: new Date(Date.now() - 7000 * 86_400_000) });
    await semearOs(OS_B, { stageEnteredAt: new Date(Date.now() - 6999 * 86_400_000) });
    for (const id of DA_SEDE) await semearOs(id, { requesterCcEmails: [SUGERIDA] });
  });

  test.afterAll(async () => {
    for (const id of TODAS) {
      await db().recursiveDelete(db().collection('tickets').doc(id));
      for (const d of (await db().collection('emailOutbox').where('ticketId', '==', id).get()).docs) await d.ref.delete();
    }
  });

  test('acrescentar e tirar cópia e enviar: o PATCH vai antes da ação, a OS fica com as cópias, o item entra na fila e o modo volta', async ({ page }) => {
    await semEnvioDeVerdade(page);
    const pedidos = pedidosQueGravam(page);
    await abrir(page, OS_A);
    // Na nota interna, a linha de cópias não aparece: elas só valem para o solicitante.
    await expect(campoDaCopia(page, OS_A)).toHaveCount(0);
    await escolherModo(page, OS_A, 'Solicitante');
    await expect(copias(page, OS_A)).toHaveText(['velha@test.local']);

    // Vários de uma vez; o inválido fica no campo, dito pelo nome.
    await campoDaCopia(page, OS_A).fill('Nova1@test.local, nova2@test.local ruim');
    await campoDaCopia(page, OS_A).press('Enter');
    await expect(copias(page, OS_A)).toHaveText(['velha@test.local', 'nova1@test.local', 'nova2@test.local']);
    await expect(painelDe(page, OS_A).getByRole('alert')).toContainText('Não parece e-mail: ruim');
    await expect(campoDaCopia(page, OS_A)).toHaveValue('ruim');
    await campoDaCopia(page, OS_A).fill('');

    await painelDe(page, OS_A).getByRole('button', { name: 'Tirar velha@test.local da cópia' }).click();
    await expect(copias(page, OS_A)).toHaveText(['nova1@test.local', 'nova2@test.local']);
    await expect(painelDe(page, OS_A).getByText(/Vai por e-mail para solicitante@test\.local, com cópia para 2 pessoas/)).toBeVisible();

    const mensagem = `resposta com cópias novas ${Date.now()}`;
    await campo(page, OS_A).fill(mensagem);
    const acao = page.waitForResponse(r => r.request().method() === 'POST' && ehAcao(new URL(r.url())));
    await painelDe(page, OS_A).getByRole('button', { name: 'Enviar e-mail' }).click();
    const outboxKey = ((await (await acao).json()) as { email?: { outboxKey?: string } }).email?.outboxKey;
    expect(outboxKey, 'a ação escrever devolve o item da fila').toBeTruthy();
    await expect(painelDe(page, OS_A).getByText('Mensagem registrada e enviada.')).toBeVisible({ timeout: 15000 });

    // A ordem: cópias primeiro (só elas no PATCH), a resposta depois.
    expect(pedidos).toHaveLength(2);
    expect(pedidos[1]).toBe('ACAO');
    expect(JSON.parse(pedidos[0].replace(/^PATCH /, ''))).toMatchObject({ updates: { requesterCcEmails: ['nova1@test.local', 'nova2@test.local'] } });
    expect(Object.keys(JSON.parse(pedidos[0].replace(/^PATCH /, '')).updates)).toEqual(['requesterCcEmails']);

    // O documento: a OS tem as cópias, e o item da fila é dela (o despacho relê a OS).
    expect((await lerOs(OS_A)).requesterCcEmails).toEqual(['nova1@test.local', 'nova2@test.local']);
    const item = (await db().collection('emailOutbox').doc(`${OS_A}__${outboxKey}`).get()).data();
    expect(item).toMatchObject({ ticketId: OS_A, type: 'ticket.reply.requester' });

    // Depois de enviar, o modo volta à nota interna (decisão do dono, F3.3).
    await expect(painelDe(page, OS_A).getByRole('radio', { name: 'Nota interna' })).toBeChecked();
    await expect(campo(page, OS_A)).toHaveValue('');
  });

  test('cópias intocadas: a resposta não manda PATCH nenhum', async ({ page }) => {
    await semEnvioDeVerdade(page);
    const pedidos = pedidosQueGravam(page);
    await abrir(page, OS_A);
    await escolherModo(page, OS_A, 'Solicitante');
    await campo(page, OS_A).fill(`sem mexer nas cópias ${Date.now()}`);
    await painelDe(page, OS_A).getByRole('button', { name: 'Enviar e-mail' }).click();
    await expect(painelDe(page, OS_A).getByText('Mensagem registrada e enviada.')).toBeVisible({ timeout: 15000 });
    expect(pedidos).toEqual(['ACAO']);
    expect((await lerOs(OS_A)).requesterCcEmails).toEqual(['velha@test.local']);
  });

  /**
   * ⚠️ RESSALVA R1 DO `seguranca`: o rascunho guardava a lista inteira, e a cópia que outra
   * pessoa tirou nesse meio-tempo VOLTAVA no envio. Vai só a mexida, sobre a OS de agora.
   */
  test('a cópia que outra pessoa tirou com o rascunho aberto não volta no envio', async ({ page }) => {
    await semEnvioDeVerdade(page);
    await abrir(page, OS_A);
    await escolherModo(page, OS_A, 'Solicitante');
    await campoDaCopia(page, OS_A).fill('posta.por.mim@test.local');
    await campoDaCopia(page, OS_A).press('Enter');
    await expect(copias(page, OS_A)).toHaveText(['velha@test.local', 'posta.por.mim@test.local']);

    // Outra pessoa tira a "velha" e põe outra; a tela recarrega a lista (o mesmo do foco na aba).
    await db().collection('tickets').doc(OS_A).update({ requesterCcEmails: ['de.outra@test.local'], updatedAt: new Date() });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(copias(page, OS_A)).toHaveText(['de.outra@test.local', 'posta.por.mim@test.local'], { timeout: 20000 });

    await campo(page, OS_A).fill(`resposta depois da mudança alheia ${Date.now()}`);
    await painelDe(page, OS_A).getByRole('button', { name: 'Enviar e-mail' }).click();
    await expect(painelDe(page, OS_A).getByText('Mensagem registrada e enviada.')).toBeVisible({ timeout: 15000 });
    expect((await lerOs(OS_A)).requesterCcEmails).toEqual(['de.outra@test.local', 'posta.por.mim@test.local']);
  });

  test('onze cópias: avisa antes de gravar, nada vai ao servidor e o texto fica', async ({ page }) => {
    const dez = Array.from({ length: 10 }, (_, i) => `copia${i}@cliente.example`);
    await semearOs(OS_A, { requesterCcEmails: dez, stageEnteredAt: new Date(Date.now() - 7000 * 86_400_000) });
    const pedidos = pedidosQueGravam(page);
    await abrir(page, OS_A);
    await escolherModo(page, OS_A, 'Solicitante');
    await campoDaCopia(page, OS_A).fill('mais.um@cliente.example');
    await campoDaCopia(page, OS_A).press('Enter');
    await expect(copias(page, OS_A)).toHaveCount(11);
    const texto = `onze cópias ${Date.now()}`;
    await campo(page, OS_A).fill(texto);
    await painelDe(page, OS_A).getByRole('button', { name: 'Enviar e-mail' }).click();

    await expect(painelDe(page, OS_A).getByRole('alert')).toContainText(
      'Nada foi gravado: a OS aceita no máximo 10 cópias. Tire 1 e envie de novo. Seu texto foi mantido.'
    );
    await expect(campo(page, OS_A)).toHaveValue(texto);
    await page.waitForTimeout(800);
    expect(pedidos).toEqual([]);
    expect((await lerOs(OS_A)).requesterCcEmails).toEqual(dez);
    expect(JSON.stringify((await lerOs(OS_A)).history)).not.toContain(texto);
  });

  test('a cópia em edição é da OS: trocar com J/K não a leva, nem o meio-endereço digitado', async ({ page }) => {
    await abrir(page, OS_A);
    await escolherModo(page, OS_A, 'Solicitante');
    await campoDaCopia(page, OS_A).fill('so.da.a@test.local');
    await campoDaCopia(page, OS_A).press('Enter');
    await page.keyboard.press('Escape');
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${OS_B}(&|$)`));
    // A B começa na nota interna (o modo também é da OS).
    await expect(painelDe(page, OS_B).getByRole('radio', { name: 'Nota interna' })).toBeChecked();
    await escolherModo(page, OS_B, 'Solicitante');
    await expect(copias(page, OS_B)).toHaveCount(0);
    await expect(campoDaCopia(page, OS_B)).toHaveValue('');
    // As duas no modo Solicitante: a linha de cópias fica na tela de uma OS para a outra, e
    // o meio-endereço digitado na B não pode aparecer na A.
    await campoDaCopia(page, OS_B).fill('meio.da.b@');

    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('k');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${OS_A}(&|$)`));
    await expect(painelDe(page, OS_A).getByRole('radio', { name: 'Solicitante' })).toBeChecked();
    await expect(copias(page, OS_A)).toHaveText(['velha@test.local', 'so.da.a@test.local']);
    await expect(campoDaCopia(page, OS_A)).toHaveValue('');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('j');
    await expect(copias(page, OS_B)).toHaveCount(0);
    // Nada foi gravado só por mexer: as cópias vão no envio.
    expect((await lerOs(OS_A)).requesterCcEmails).toEqual(['velha@test.local']);
  });

  test('sugestão da sede: um clique põe em cópia, com o "N de M" para conferir', async ({ page }) => {
    await abrir(page, OS_A);
    await escolherModo(page, OS_A, 'Solicitante');
    const sugestao = painelDe(page, OS_A).getByRole('button', { name: new RegExp(`Pôr ${SUGERIDA.replace(/\./g, '\\.')} em cópia`) });
    await expect(sugestao).toBeVisible();
    await expect(sugestao).toContainText(/\d+ de \d+/);
    await sugestao.click();
    await expect(copias(page, OS_A)).toHaveText(['velha@test.local', SUGERIDA]);
    // Quem já está em cópia sai das sugestões.
    await expect(sugestao).toHaveCount(0);
  });

  test('@menção: a lista abre, Esc fecha só ela, Enter insere @Nome e põe o e-mail em cópia', async ({ page }) => {
    await abrir(page, OS_A);
    await escolherModo(page, OS_A, 'Solicitante');
    const texto = campo(page, OS_A);
    await texto.click();
    await page.keyboard.type('Olá @Gest');
    const lista = painelDe(page, OS_A).getByRole('listbox');
    await expect(lista.getByRole('option', { name: /Gestor E2E/ })).toBeVisible({ timeout: 15000 });

    // Esc fecha SÓ a lista: o campo segue focado e o painel aberto.
    await page.keyboard.press('Escape');
    await expect(lista).toHaveCount(0);
    await expect(texto).toBeFocused();
    await expect(painelDe(page, OS_A)).toBeVisible();
    // Uma letra a mais não reabre a lista dispensada.
    await page.keyboard.type('o');
    await expect(lista).toHaveCount(0);

    // Um @ novo abre de novo; Enter escolhe a primeira.
    await page.keyboard.type(' e @Gest');
    await expect(lista.getByRole('option', { name: /Gestor E2E/ })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(lista).toHaveCount(0);
    await expect(texto).toHaveValue('Olá @Gesto e @Gestor E2E ');
    await expect(texto).toBeFocused();
    await expect(copias(page, OS_A)).toHaveText(['velha@test.local', 'gestor.e2e@test.local']);
  });

  /** ⚠️ RESSALVA R2: marcar alguém numa nota interna não pode pô-lo na cópia da próxima resposta. */
  test('@menção na nota interna: só o @Nome no texto, ninguém entra em cópia', async ({ page }) => {
    await abrir(page, OS_A);
    const texto = campo(page, OS_A);
    await texto.click();
    await page.keyboard.type('Ver com @Gest');
    await expect(painelDe(page, OS_A).getByText('Marcar pessoa · só no texto da nota')).toBeVisible({ timeout: 15000 });
    await expect(painelDe(page, OS_A).getByRole('option', { name: /Gestor E2E/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(texto).toHaveValue('Ver com @Gestor E2E ');
    await escolherModo(page, OS_A, 'Solicitante');
    await expect(copias(page, OS_A)).toHaveText(['velha@test.local']);
  });

  test('o envio da A falha com a pessoa na B: o erro aparece na B, e "Voltar à" leva à A com o texto', async ({ page }) => {
    let liberar: () => void = () => {};
    const liberado = new Promise<void>(resolve => (liberar = resolve));
    await page.route(
      url => ehAcao(url),
      async route => {
        if (route.request().method() !== 'POST') return route.continue();
        await liberado;
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"falha de ensaio"}' });
      }
    );
    await abrir(page, OS_A);
    const nota = `nota que falha longe ${Date.now()}`;
    await campo(page, OS_A).fill(nota);
    await page.keyboard.press('Control+Enter');
    await expect(painelDe(page, OS_A).getByRole('button', { name: 'Registrando…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.keyboard.press('j');
    await expect(page).toHaveURL(new RegExp(`[?&]os=${OS_B}(&|$)`));

    liberar();
    const naB = painelDe(page, OS_B);
    await expect(naB.getByText(`Envio da ${OS_A}:`)).toBeVisible({ timeout: 15000 });
    await expect(naB.getByText(/falha de ensaio/)).toBeVisible();
    await naB.getByRole('button', { name: `Voltar à ${OS_A}` }).click();

    await expect(page).toHaveURL(new RegExp(`[?&]os=${OS_A}(&|$)`));
    await expect(campo(page, OS_A)).toHaveValue(nota);
    await expect(campo(page, OS_A)).toBeFocused();
    await expect(painelDe(page, OS_A).getByRole('alert')).toContainText('A mensagem não foi registrada: falha de ensaio');
    // Na A o aviso "de outra OS" não aparece; voltando à B, ele já foi visto e sumiu.
    await expect(painelDe(page, OS_A).getByText(`Envio da ${OS_A}:`)).toHaveCount(0);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('j');
    await expect(painelDe(page, OS_B).getByText(`Envio da ${OS_A}:`)).toHaveCount(0);
  });

  test('só anexo, sem texto: o botão liga e a mensagem é registrada com o anexo', async ({ page }) => {
    await abrir(page, OS_A);
    const registrar = painelDe(page, OS_A).getByRole('button', { name: 'Registrar' });
    await expect(registrar).toBeDisabled();
    await painelDe(page, OS_A)
      .locator('input[type=file]')
      .setInputFiles({ name: 'so-anexo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
    await expect(registrar).toBeEnabled();
    await registrar.click();
    await expect(painelDe(page, OS_A).getByText('Nota interna registrada. Ninguém foi notificado.')).toBeVisible({ timeout: 15000 });

    const os = await lerOs(OS_A);
    const entrada = ((os.history || []) as Array<Record<string, unknown>>).find(e => e.text === 'Mensagem interna enviada com anexo.');
    expect(entrada).toMatchObject({ type: 'internal', visibility: 'internal' });
    expect(((os.attachments || []) as Array<{ name?: string }>).map(a => a.name)).toContain('so-anexo.pdf');
    await expect(painelDe(page, OS_A).locator('form').getByText('so-anexo.pdf')).toHaveCount(0);
  });
});
