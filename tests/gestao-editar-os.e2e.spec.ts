import { expect, test, type Locator, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { desligarNovidades } from './e2e/login';

/**
 * "EDITAR OS" NA GESTÃO NOVA (F3.4, 12/2026): o painel de propriedades da Caixa como modal,
 * com a MESMA gravação (`hooks/propriedadesDaOs`). Os testes conferem o DOCUMENTO, não a
 * tela: a tela diria "salvo" nos dois casos.
 *
 * Trazidos da Caixa (que continuam lá até a F3.12):
 *  · `terceiros-diretorio-fora`: com o diretório fora do ar, salvar não grava e diz por quê;
 *  · `terceiros-nota-concorrente`: mudar só a urgência mantém o terceiro que outra pessoa
 *    tirou depois de o modal abrir (e a contraprova: tirar no modal ainda grava).
 *
 * As OS, os terceiros e o catálogo nascem aqui e saem no fim.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS = {
  campos: 'OS-99701',
  catalogo: 'OS-99702',
  cadastro: 'OS-99703',
  conflito: 'OS-99704',
  duplo: 'OS-99705',
  falha: 'OS-99706',
  nada: 'OS-99707',
  nadaNova: 'OS-99713',
  diretorio: 'OS-99708',
  concorrente: 'OS-99709',
  contraprova: 'OS-99710',
  teclado: 'OS-99711',
  tela: 'OS-99712',
  travada: 'OS-99714',
  travadaComMacro: 'OS-99715',
  sinaisNenhum: 'OS-99716',
  sinaisTodos: 'OS-99717',
  sinaisComGoteira: 'OS-99718',
};
/** Parecer técnico sem classificação: o que `bloqueioParaAvancar` chama de travada. */
const TRAVADA = { status: 'Aguardando Parecer Técnico' };
const SUSPENSA = { attention: { state: 'suspensa', reason: 'outro', note: 'E2E', reviewAt: new Date(Date.now() + 10 * 86_400_000), setAt: new Date() } };
// ⚠️ O id é o slug do nome, como o servidor grava: é por ele que o cadastro acusa o 409.
const COM_EMAIL = { id: 'e2e-editar-com-email', name: 'E2E Editar Com Email', email: 'com@e2e-editar.teste' };
const SEM_EMAIL = { id: 'e2e-editar-sem-email', name: 'E2E Editar Sem Email', email: '' };
const MACRO = { id: 'e2e-editar-macro', name: 'E2E Editar Macro' };
const SERVICO = { id: 'e2e-editar-servico', name: 'E2E Editar Serviço', macroServiceId: MACRO.id };
const NOVO_TERCEIRO = 'E2E Editar Terceiro Novo';
const NOVO_MACRO = 'E2E Editar Macro Criado';
const NOVO_SERVICO = 'E2E Editar Serviço Criado';
const NOVA_ESPECIALIDADE = 'E2E Editar Especialidade';
const TAGS_REF = ['settings', 'thirdPartyTags', 'items', 'default'] as const;

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-editar-os';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}
const tagsRef = () => db().collection(TAGS_REF[0]).doc(TAGS_REF[1]).collection(TAGS_REF[2]).doc(TAGS_REF[3]);

async function semearOs(id: string, extra: Record<string, unknown> = {}) {
  const agora = new Date();
  const ref = db().collection('tickets').doc(id);
  await db().recursiveDelete(ref);
  await ref.set({
    id,
    trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject: `E2E Editar OS ${id}`,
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
    assignedTeam: 'Construtora',
    assignedEmail: '',
    vendorIds: [],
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
    stageEnteredAt: agora,
    history: [{ id: `h-${id}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    ...extra,
  });
}
const COM_TERCEIROS = { assignedTeam: 'Terceiro', vendorIds: [COM_EMAIL.id, SEM_EMAIL.id], assignedEmail: COM_EMAIL.email };

const lerOs = async (id: string) => (await db().collection('tickets').doc(id).get()).data() || {};
const entradasDoPainel = (os: Record<string, unknown>) =>
  ((os.history as Array<{ text?: string }>) || []).filter(e => String(e.text || '').startsWith('Painel da OS atualizado:'));

async function apagarPorNome(colecao: string, nome: string) {
  const snap = await db().collection(colecao).where('name', '==', nome).get();
  await Promise.all(snap.docs.map(doc => doc.ref.delete()));
}

/** O login pela tela, chegando por um link da Gestão com a OS (`?view=gestao&os=`). */
async function entrarNaOs(page: Page, id: string) {
  await page.addInitScript(() => {
    const PREFIX = 'os-christus-release-seen:';
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
  });
  // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
  await desligarNovidades(page);
  await page.goto(`/?view=gestao&os=${id}`);
  await page.getByLabel('E-mail institucional').fill(adminEmail);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
  const painel = page.getByRole('region', { name: `OS ${id}` });
  await expect(painel.getByRole('heading', { name: id, level: 2 })).toBeVisible({ timeout: 20000 });
  return painel;
}

/** Abre o "Editar OS" pelo botão do painel e espera os cadastros chegarem. */
async function abrirEditar(page: Page, id: string, { esperarDiretorio = true } = {}) {
  const painel = await entrarNaOs(page, id);
  await painel.getByRole('button', { name: 'Editar', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: 'Editar OS' });
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByText('Carregando equipes, terceiros e catálogo…')).toHaveCount(0, { timeout: 15000 });
  if (esperarDiretorio) await expect(dialogo.getByLabel('Equipe responsável')).toBeEnabled();
  return dialogo;
}

const urgencia = (dialogo: Locator, valor: string) => dialogo.locator('label', { hasText: new RegExp(`^${valor}$`) }).click();

/** Os PATCH de OS que saem da página (o "Salvar" é um). */
function contarPatches(page: Page) {
  const corpos: string[] = [];
  page.on('request', r => {
    if (r.method() === 'PATCH' && new URL(r.url()).pathname === '/api/tickets') corpos.push(r.postData() || '');
  });
  return corpos;
}

/** O que o poll de 30 s e a volta à janela fazem: um refresh silencioso (delta). */
async function refrescar(page: Page, id: string, vendorIdsEsperados: string[]) {
  const leitura = page.waitForResponse(
    r => new URL(r.url()).pathname === '/api/tickets' && new URL(r.url()).searchParams.has('since') && r.request().method() === 'GET'
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const corpo = (await (await leitura).json()) as { tickets?: Array<{ id: string; vendorIds?: string[] }> };
  // ⚠️ A leitura precisa TRAZER a mudança da outra pessoa: sem isto, o teste passaria sem
  // exercitar o defeito (auditor, 03/12).
  expect(corpo.tickets?.find(t => t.id === id)?.vendorIds, 'o refresh trouxe a escolha da outra pessoa').toEqual(vendorIdsEsperados);
  await page.waitForTimeout(300);
}

test.describe('Gestão (nova): Editar OS (F3.4)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  let tagsOriginais: unknown = null;

  test.beforeAll(async () => {
    const agora = new Date();
    for (const v of [COM_EMAIL, SEM_EMAIL]) {
      await db().collection('vendors').doc(v.id).set({ ...v, contact: '', tags: [], active: true, createdAt: agora, updatedAt: agora });
    }
    await db().collection('macroServices').doc(MACRO.id).set({ ...MACRO, active: true });
    await db().collection('serviceCatalog').doc(SERVICO.id).set({ ...SERVICO, active: true });
    tagsOriginais = (await tagsRef().get()).data() ?? null;
  });

  test.beforeEach(async ({ page }) => {
    // Nenhum e-mail sai daqui.
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    for (const id of Object.values(OS)) await db().recursiveDelete(db().collection('tickets').doc(id));
    for (const v of [COM_EMAIL, SEM_EMAIL]) await db().collection('vendors').doc(v.id).delete();
    await apagarPorNome('vendors', NOVO_TERCEIRO);
    await db().collection('macroServices').doc(MACRO.id).delete();
    await db().collection('serviceCatalog').doc(SERVICO.id).delete();
    await apagarPorNome('macroServices', NOVO_MACRO);
    await apagarPorNome('serviceCatalog', NOVO_SERVICO);
    if (tagsOriginais) await tagsRef().set(tagsOriginais as Record<string, unknown>);
    else await tagsRef().delete();
  });

  test('P abre com o foco no primeiro campo; Esc fecha e devolve o foco ao Editar', async ({ page }) => {
    await semearOs(OS.teclado);
    const painel = await entrarNaOs(page, OS.teclado);
    // Foco num botão do painel (fora de campo de texto): a tecla é da lista.
    await painel.getByRole('button', { name: 'Atribuir', exact: true }).focus();
    await page.keyboard.press('p');
    const dialogo = page.getByRole('dialog', { name: 'Editar OS' });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByLabel('Local', { exact: true })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialogo).toHaveCount(0);
    await expect(painel.getByRole('button', { name: 'Editar', exact: true })).toBeFocused();
  });

  test('salva cada campo, com a entrada no histórico, e o painel mostra o novo estado', async ({ page }) => {
    await semearOs(OS.campos);
    const dialogo = await abrirEditar(page, OS.campos);

    await dialogo.getByLabel('Local', { exact: true }).fill('Biblioteca');
    await dialogo.getByLabel('Detalhe do local').fill('Térreo, sala 3');
    await dialogo.getByLabel('Equipe responsável').selectOption({ label: 'Infra - Sede' });
    await urgencia(dialogo, 'Urgente');
    await dialogo.getByLabel('Macroserviço', { exact: true }).selectOption({ label: MACRO.name });
    await dialogo.getByLabel('Serviço', { exact: true }).selectOption({ label: SERVICO.name });
    await dialogo.getByLabel('Aberta em').fill('2026-11-30T08:15');
    await dialogo.getByLabel(/Goteira ou infiltração/).check();
    const abertaEm = await page.evaluate(() => new Date('2026-11-30T08:15').toISOString());
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();

    await expect(dialogo).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: `${OS.campos} atualizada.` })).toBeVisible();
    await expect.poll(async () => (await lerOs(OS.campos)).sector, { timeout: 15000 }).toBe('Biblioteca');
    const os = await lerOs(OS.campos);
    expect(os).toMatchObject({
      sector: 'Biblioteca',
      location: 'Térreo, sala 3',
      assignedTeam: 'Infra - Sede',
      priority: 'Urgente',
      macroServiceId: MACRO.id,
      macroServiceName: MACRO.name,
      serviceCatalogId: SERVICO.id,
      serviceCatalogName: SERVICO.name,
      waterIssue: true,
    });
    expect((os.time as { toDate: () => Date }).toDate().toISOString()).toBe(abertaEm);
    const [entrada] = entradasDoPainel(os) as Array<{ text: string; visibility?: string }>;
    expect(entrada.visibility).toBe('internal');
    expect(entrada.text).toContain('local: Recepção -> Biblioteca');
    expect(entrada.text).toContain('responsável técnico');
    expect(entrada.text).toContain('goteira/infiltração: não marcado -> marcado');

    // O painel lê a OS do contexto: a goteira virou placa, e o local aparece no detalhe.
    const painel = page.getByRole('region', { name: `OS ${OS.campos}` });
    await expect(painel.getByRole('button', { name: 'Goteira', exact: true })).toBeVisible();
    await expect(painel.getByText(/Biblioteca/).first()).toBeVisible();
  });

  test('cria macroserviço e serviço sem sair da OS, e eles já saem escolhidos', async ({ page }) => {
    await semearOs(OS.catalogo);
    const dialogo = await abrirEditar(page, OS.catalogo);

    await dialogo.getByRole('button', { name: 'novo macroserviço' }).click();
    await dialogo.getByLabel('Nome do macroserviço novo').fill(NOVO_MACRO);
    await page.keyboard.press('Enter');
    const macro = dialogo.getByLabel('Macroserviço', { exact: true });
    await expect(macro.locator('option:checked')).toHaveText(NOVO_MACRO);
    // Enter na criação não salvou a OS.
    await expect(dialogo).toBeVisible();

    await dialogo.getByRole('button', { name: 'novo serviço' }).click();
    await dialogo.getByLabel('Nome do serviço novo').fill(NOVO_SERVICO);
    await dialogo.getByRole('button', { name: 'Criar', exact: true }).click();
    await expect(dialogo.getByLabel('Serviço', { exact: true }).locator('option:checked')).toHaveText(NOVO_SERVICO);

    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(OS.catalogo)).serviceCatalogName, { timeout: 15000 }).toBe(NOVO_SERVICO);
    expect((await lerOs(OS.catalogo)).macroServiceName).toBe(NOVO_MACRO);
  });

  test('cadastra terceiro com especialidade nova, e ele sai escolhido na OS', async ({ page }) => {
    await semearOs(OS.cadastro, { assignedTeam: 'Terceiro' });
    const dialogo = await abrirEditar(page, OS.cadastro);

    await dialogo.getByLabel('Escolher terceiro (nome ou especialidade)').fill(NOVO_TERCEIRO);
    await dialogo.getByRole('button', { name: `cadastrar terceiro “${NOVO_TERCEIRO}”` }).click();
    const cadastro = page.getByRole('dialog', { name: 'Cadastrar terceiro' });
    await expect(cadastro.getByLabel('Nome')).toHaveValue(NOVO_TERCEIRO);
    await expect(cadastro.getByLabel('Nome')).toBeFocused();
    await cadastro.getByLabel('E-mail').fill('novo@e2e-editar.teste');
    await cadastro.getByLabel('Especialidade nova').fill(NOVA_ESPECIALIDADE);
    await page.keyboard.press('Enter');
    await expect(cadastro.getByRole('button', { name: NOVA_ESPECIALIDADE })).toHaveAttribute('aria-pressed', 'true');
    await cadastro.getByRole('button', { name: 'Cadastrar e escolher' }).click();

    const editar = page.getByRole('dialog', { name: 'Editar OS' });
    await expect(editar.getByRole('button', { name: `Tirar ${NOVO_TERCEIRO}` })).toBeVisible();
    await expect(editar.getByText(`${NOVO_TERCEIRO} cadastrado e escolhido. Falta salvar a OS.`)).toBeVisible();
    await editar.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(editar).toHaveCount(0);

    const snap = await db().collection('vendors').where('name', '==', NOVO_TERCEIRO).get();
    expect(snap.size).toBe(1);
    const novo = snap.docs[0];
    expect(novo.data().tags).toEqual([NOVA_ESPECIALIDADE]);
    expect((await tagsRef().get()).data()?.tags).toContain(NOVA_ESPECIALIDADE);
    await expect.poll(async () => (await lerOs(OS.cadastro)).vendorIds, { timeout: 15000 }).toEqual([novo.id]);
    expect((await lerOs(OS.cadastro)).assignedEmail).toBe('novo@e2e-editar.teste');
  });

  test('cadastrar um nome que já existe (409) escolhe o existente e diz', async ({ page }) => {
    await semearOs(OS.conflito, { assignedTeam: 'Terceiro' });
    const dialogo = await abrirEditar(page, OS.conflito);

    await dialogo.getByRole('button', { name: 'cadastrar terceiro' }).click();
    const cadastro = page.getByRole('dialog', { name: 'Cadastrar terceiro' });
    // Outra grafia do mesmo nome: o servidor decide pelo slug.
    await cadastro.getByLabel('Nome').fill(COM_EMAIL.name.toUpperCase());
    await cadastro.getByLabel('E-mail').fill('nao-aplica@e2e-editar.teste');
    const resposta = page.waitForResponse(r => new URL(r.url()).pathname === '/api/directory' && r.request().method() === 'PATCH');
    await cadastro.getByRole('button', { name: 'Cadastrar e escolher' }).click();
    expect((await resposta).status()).toBe(409);

    const editar = page.getByRole('dialog', { name: 'Editar OS' });
    await expect(editar.getByRole('button', { name: `Tirar ${COM_EMAIL.name}` })).toBeVisible();
    await expect(editar.getByText(`${COM_EMAIL.name} já estava cadastrado e foi selecionado.`, { exact: false })).toBeVisible();
    await editar.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect.poll(async () => (await lerOs(OS.conflito)).vendorIds, { timeout: 15000 }).toEqual([COM_EMAIL.id]);
    // O e-mail digitado no cadastro não foi aplicado ao terceiro existente.
    expect((await db().collection('vendors').doc(COM_EMAIL.id).get()).data()?.email).toBe(COM_EMAIL.email);
  });

  test('duplo clique no Salvar grava uma vez só', async ({ page }) => {
    await semearOs(OS.duplo);
    const patches = contarPatches(page);
    const dialogo = await abrirEditar(page, OS.duplo);
    await urgencia(dialogo, 'Urgente');
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).dblclick();

    await expect.poll(async () => (await lerOs(OS.duplo)).priority, { timeout: 15000 }).toBe('Urgente');
    await page.waitForTimeout(1000);
    expect(patches, 'PATCH de OS saindo do modal').toHaveLength(1);
    expect(entradasDoPainel(await lerOs(OS.duplo))).toHaveLength(1);
  });

  test('erro do servidor mantém o modal aberto, com a mensagem, e a nova tentativa grava', async ({ page }) => {
    await semearOs(OS.falha);
    const dialogo = await abrirEditar(page, OS.falha);
    const falhar = (url: URL) => url.pathname === '/api/tickets';
    await page.route(falhar, route =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"falhou"}' })
        : route.continue()
    );
    await urgencia(dialogo, 'Urgente');
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();

    await expect(dialogo.getByRole('alert')).toContainText('Não foi possível salvar o painel da OS');
    await expect(dialogo).toBeVisible();
    // O que a pessoa escolheu continua lá.
    await expect(dialogo.getByRole('radio', { name: 'Urgente' })).toBeChecked();
    expect((await lerOs(OS.falha)).priority).toBe('Alta');

    await page.unroute(falhar);
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(OS.falha)).priority, { timeout: 15000 }).toBe('Urgente');
  });

  test('nada mexido não grava e diz', async ({ page }) => {
    await semearOs(OS.nada);
    const patches = contarPatches(page);
    const dialogo = await abrirEditar(page, OS.nada);
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(dialogo.getByRole('alert')).toContainText('Nenhuma alteração encontrada');
    await page.waitForTimeout(500);
    expect(patches).toEqual([]);
  });

  /*
   * Auditor F3.4 (P1): a Nova OS nasce "Trivial" e o formulário monta a urgência VAZIA (é
   * decisão da triagem). Comparar com a OS viva gravava `priority: ''` e "Painel da OS
   * atualizado: urgência." num Salvar em que ninguém mexeu em nada.
   */
  test('Nova OS "Trivial": Salvar sem mexer não grava nada e diz', async ({ page }) => {
    await semearOs(OS.nadaNova, { status: 'Nova OS', priority: 'Trivial' });
    const patches = contarPatches(page);
    const dialogo = await abrirEditar(page, OS.nadaNova);
    await expect(dialogo.getByText('Ainda sem urgência.')).toBeVisible();
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(dialogo.getByRole('alert')).toContainText('Nenhuma alteração encontrada');
    await page.waitForTimeout(500);
    expect(patches).toEqual([]);
    const os = await lerOs(OS.nadaNova);
    expect(os.priority).toBe('Trivial');
    expect(entradasDoPainel(os)).toEqual([]);
  });

  test('com o diretório fora do ar, não salva e diz por quê (era da Caixa)', async ({ page }) => {
    await semearOs(OS.diretorio, COM_TERCEIROS);
    // Só a LEITURA do diretório cai. A gravação da OS continuaria indo ao servidor.
    await page.route('**/api/directory**', route =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"indisponível"}' })
        : route.continue()
    );
    const patches = contarPatches(page);
    const dialogo = await abrirEditar(page, OS.diretorio, { esperarDiretorio: false });
    await expect(dialogo.getByText(/equipes e os terceiros não carregaram/)).toBeVisible();

    await urgencia(dialogo, 'Urgente');
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(dialogo.getByRole('alert')).toContainText('terceiros e as equipes não carregaram');
    await page.waitForTimeout(1000);
    expect(patches, 'o modal mandou PATCH sem o diretório').toEqual([]);
    const os = await lerOs(OS.diretorio);
    expect(os.vendorIds).toEqual(COM_TERCEIROS.vendorIds);
    expect(os.assignedEmail).toBe(COM_TERCEIROS.assignedEmail);
    expect(os.priority).toBe('Alta');
  });

  test('mudar só a urgência mantém o terceiro que outra pessoa tirou com o modal aberto (era da Caixa)', async ({ page }) => {
    await semearOs(OS.concorrente, COM_TERCEIROS);
    const dialogo = await abrirEditar(page, OS.concorrente);
    await expect(dialogo.getByRole('button', { name: `Tirar ${SEM_EMAIL.name}` })).toBeVisible();

    // Outro gestor tira o terceiro sem e-mail, pelo servidor; o refresh traz a OS nova.
    await db().collection('tickets').doc(OS.concorrente).update({ vendorIds: [COM_EMAIL.id], updatedAt: new Date() });
    await refrescar(page, OS.concorrente, [COM_EMAIL.id]);

    await urgencia(dialogo, 'Urgente');
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect.poll(async () => (await lerOs(OS.concorrente)).priority, { timeout: 15000 }).toBe('Urgente');
    const os = await lerOs(OS.concorrente);
    expect(os.vendorIds).toEqual([COM_EMAIL.id]);
    expect(os.assignedEmail).toBe(COM_EMAIL.email);
  });

  test('contraprova: tirar o terceiro no modal ainda grava', async ({ page }) => {
    await semearOs(OS.contraprova, COM_TERCEIROS);
    const dialogo = await abrirEditar(page, OS.contraprova);
    await dialogo.getByRole('button', { name: `Tirar ${SEM_EMAIL.name}` }).click();
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect.poll(async () => JSON.stringify((await lerOs(OS.contraprova)).vendorIds), { timeout: 15000 }).toBe(
      JSON.stringify([COM_EMAIL.id])
    );
  });

  test('cabe em 1366, 1024 e 390; alvos de 24 px; o Tab tem foco visível', async ({ page }) => {
    await semearOs(OS.tela, COM_TERCEIROS);
    const dialogo = await abrirEditar(page, OS.tela);

    for (const [largura, altura] of [
      [1366, 768],
      [1024, 768],
      [390, 844],
    ]) {
      await page.setViewportSize({ width: largura, height: altura });
      const medida = await dialogo.evaluate(el => {
        const r = el.getBoundingClientRect();
        // O corpo do `Dialogo` (o que rola): o segundo filho da coluna.
        const corpo = el.firstElementChild!.lastElementChild as HTMLElement;
        return { left: r.left, right: r.right, janela: window.innerWidth, rolaDeLado: corpo.scrollWidth > corpo.clientWidth + 1 };
      });
      expect(medida.left, `${largura}: modal começa dentro da janela`).toBeGreaterThanOrEqual(0);
      expect(medida.right, `${largura}: modal termina dentro da janela`).toBeLessThanOrEqual(medida.janela);
      expect(medida.rolaDeLado, `${largura}: nada rola de lado`).toBe(false);
      // O pé encosta na borda de baixo: nada do formulário aparece por baixo dele (18/12).
      const folga = await dialogo.evaluate(el => {
        const corpo = el.firstElementChild!.lastElementChild as HTMLElement;
        return Math.round(corpo.getBoundingClientRect().bottom - corpo.querySelector('.sticky')!.getBoundingClientRect().bottom);
      });
      expect(folga, `${largura}: vão embaixo do pé`).toBe(0);
      // O que pede ação aparece sem rolar: o pé do modal gruda no fim, mesmo com os terceiros abertos.
      if (largura >= 1024) {
        const salvar = await dialogo.getByRole('button', { name: 'Salvar', exact: true }).boundingBox();
        expect(salvar && salvar.y >= 0 && salvar.y + salvar.height <= altura, `${largura}: Salvar à vista sem rolar`).toBe(true);
      }
      // Alvos: botões, campos, selects e as placas de urgência (o rádio é `sr-only`, o alvo é a placa).
      const pequenos = await dialogo.evaluate(el =>
        [...el.querySelectorAll<HTMLElement>('button, select, input:not([type="radio"]):not([type="checkbox"]), label:has(> input[type="radio"]), label:has(> input[type="checkbox"])')]
          .filter(item => item.getClientRects().length > 0)
          .map(item => ({ nome: (item.getAttribute('aria-label') || item.textContent || item.tagName).trim().slice(0, 40), r: item.getBoundingClientRect() }))
          .filter(({ r }) => r.width < 24 || r.height < 24)
          .map(({ nome, r }) => `${nome} ${Math.round(r.width)}x${Math.round(r.height)}`)
      );
      expect(pequenos, `${largura}: alvos menores que 24 px`).toEqual([]);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    // O corpo do modal rola; o que se confere aqui é que todo controle tem foco visível no Tab.
    const semFoco: string[] = [];
    const percurso: string[] = [];
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      const estado = await page.evaluate(() => {
        const ativo = document.activeElement as HTMLElement | null;
        if (!ativo || ativo === document.body) return { nome: 'body', visivel: false };
        // O rádio é `sr-only`: quem desenha o foco é a placa (o `label`).
        const alvo = ativo.matches('input[type="radio"]') ? (ativo.closest('label') as HTMLElement) : ativo;
        const estilo = getComputedStyle(alvo);
        // ⚠️ O último ponto do Tab num `datetime-local` é o botão nativo do calendário: o campo
        // deixa de casar `:focus` e quem desenha o anel é o Chrome (preto e branco, grosso),
        // que o `getComputedStyle` não enxerga. Conferido à mão num print, F3.4.
        const calendarioNativo = ativo.matches('input[type="datetime-local"]') && !ativo.matches(':focus');
        const visivel =
          calendarioNativo || (estilo.outlineStyle !== 'none' && parseFloat(estilo.outlineWidth) > 0) || estilo.boxShadow !== 'none';
        const rotulo = ativo.getAttribute('aria-label') || (ativo as HTMLInputElement).labels?.[0]?.textContent || ativo.textContent || '';
        const nome = `${ativo.tagName.toLowerCase()}${ativo.getAttribute('type') ? `[${ativo.getAttribute('type')}]` : ''} ${rotulo.trim().slice(0, 40)}`;
        return { nome: `${nome} (${estilo.outlineStyle} ${estilo.outlineWidth})`, visivel };
      });
      percurso.push(estado.nome);
      if (!estado.visivel) semFoco.push(estado.nome);
    }
    expect(semFoco, `controles sem foco visível no Tab. Percurso: ${percurso.join(' > ')}`).toEqual([]);
    await expect(dialogo).toBeVisible();
  });

  /*
   * A FAIXA "TRAVADA" DESTRAVA ALI MESMO (17/12): ela é um botão que abre este modal com o
   * foco no campo da classificação que falta. O documento é que prova o destravar.
   */
  test('a faixa "Travada" abre o Editar OS no macroserviço; classificar e salvar destrava', async ({ page }) => {
    await semearOs(OS.travada, TRAVADA);
    const painel = await entrarNaOs(page, OS.travada);
    const faixa = painel.getByRole('button', { name: /^Travada · Falta classificar o serviço: classificar o serviço para destravar$/ });
    await expect(faixa).toBeVisible();
    await expect(faixa).toHaveAttribute('title', 'Classificar o serviço para destravar');

    // Foco visível no Tab: chega-se à faixa pelo teclado, e ela desenha o contorno.
    await painel.getByRole('button', { name: 'Assumir' }).focus();
    await page.keyboard.press('Tab');
    await expect(faixa).toBeFocused();
    expect(await faixa.evaluate(el => getComputedStyle(el).outlineStyle !== 'none' && parseFloat(getComputedStyle(el).outlineWidth) > 0)).toBe(true);

    await faixa.click();
    const dialogo = page.getByRole('dialog', { name: 'Editar OS' });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByLabel('Macroserviço', { exact: true })).toBeFocused();
    await expect(dialogo.getByText('Carregando equipes, terceiros e catálogo…')).toHaveCount(0, { timeout: 15000 });
    await expect(dialogo.getByLabel('Equipe responsável')).toBeEnabled();

    await dialogo.getByLabel('Macroserviço', { exact: true }).selectOption({ label: MACRO.name });
    await dialogo.getByLabel('Serviço', { exact: true }).selectOption({ label: SERVICO.name });
    await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click();

    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(OS.travada)).serviceCatalogId, { timeout: 15000 }).toBe(SERVICO.id);
    expect(await lerOs(OS.travada)).toMatchObject({ macroServiceId: MACRO.id, serviceCatalogId: SERVICO.id });
    await expect(painel.getByText(/Travada ·/)).toHaveCount(0);
    // A faixa que abriu o modal sumiu: o foco vai para a 1ª ação do painel, não para o `body`.
    await expect(painel.getByRole('button', { name: 'Trocar etapa' })).toBeFocused();
  });

  test('com o macroserviço já escolhido, a faixa abre no Serviço', async ({ page }) => {
    await semearOs(OS.travadaComMacro, { ...TRAVADA, macroServiceId: MACRO.id, macroServiceName: MACRO.name });
    const painel = await entrarNaOs(page, OS.travadaComMacro);
    await painel.getByRole('button', { name: /^Travada · / }).click();
    const dialogo = page.getByRole('dialog', { name: 'Editar OS' });
    await expect(dialogo.getByLabel('Serviço', { exact: true })).toBeFocused();
    // O EDITAR de sempre continua abrindo no Local.
    await page.keyboard.press('Escape');
    await expect(dialogo).toHaveCount(0);
    await painel.getByRole('button', { name: 'Editar', exact: true }).click();
    await expect(dialogo.getByLabel('Local', { exact: true })).toBeFocused();
  });

  /*
   * O "MARCAR GOTEIRA" (17/12): com uma faixa "Travada" longa ele descia para uma linha só
   * dele, desalinhado. Agora fica à direita das placas, no centro da 1ª fileira, e nenhuma
   * placa passa por baixo dele.
   */
  for (const [nome, id, extra, comMarcar] of [
    ['sem Goteira, Suspensa nem Travada', OS.sinaisNenhum, {}, true],
    ['Suspensa e Travada', OS.sinaisTodos, { ...TRAVADA, ...SUSPENSA }, true],
    ['Goteira, Suspensa e Travada', OS.sinaisComGoteira, { ...TRAVADA, ...SUSPENSA, waterIssue: true }, false],
  ] as Array<[string, string, Record<string, unknown>, boolean]>) {
    test(`placas do painel ${nome}: "Marcar goteira" alinhado em 1366, 1024 e 390`, async ({ page }) => {
      await semearOs(id, extra);
      const painel = await entrarNaOs(page, id);
      const marcar = painel.getByRole('button', { name: 'Marcar goteira' });
      if (!comMarcar) {
        await expect(marcar).toHaveCount(0);
        await expect(painel.getByRole('button', { name: 'Goteira', pressed: true })).toBeVisible();
        await expect(painel.getByRole('button', { name: /^Travada · / })).toBeVisible();
        return;
      }
      for (const [largura, altura] of [
        [1366, 768],
        [1024, 768],
        [390, 844],
      ]) {
        await page.setViewportSize({ width: largura, height: altura });
        await expect(marcar).toBeVisible();
        const m = await marcar.evaluate(botao => {
          const placas = botao.parentElement!.firstElementChild as HTMLElement;
          const caixa = (el: Element) => el.getBoundingClientRect();
          const b = caixa(botao);
          const primeira = caixa(placas.firstElementChild!);
          const filhos = [...placas.children].map(caixa);
          return {
            desvio: Math.abs(b.top + b.height / 2 - (primeira.top + primeira.height / 2)),
            invasoras: filhos.filter(r => r.right > b.left + 0.5 && r.bottom > b.top && r.top < b.bottom).length,
            dentro: b.right <= caixa(botao.parentElement!).right + 0.5,
            altura: b.height,
          };
        });
        expect(m.desvio, `${largura}: centro do "Marcar goteira" = centro da 1ª placa`).toBeLessThanOrEqual(1);
        expect(m.invasoras, `${largura}: nenhuma placa por baixo do botão`).toBe(0);
        expect(m.dentro, `${largura}: dentro do painel`).toBe(true);
        expect(m.altura, `${largura}: alvo de 24 px`).toBeGreaterThanOrEqual(24);
      }
    });
  }
});
