import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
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
// O cadastro do seed com papel 'Diretor', que foi aposentado em 04/12/2026: serve para
// provar que o papel antigo não entra e recebe uma mensagem legível.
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
  return getFirestore(appDoTeste());
}

function appDoTeste() {
  const nome = 'serv3-e2e-escrever';
  return getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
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

/**
 * Todo pedido da tela a `/api/mail` (qualquer método), com o corpo. Fora ficam só as
 * rotas de fundo da Caixa, que não nascem do envio: a sincronização do Gmail (a cada
 * minuto) e a fila de descartados.
 */
function pedidosAoMail(page: Page) {
  const pedidos: Array<{ route: string | null; corpo: Record<string, unknown> }> = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname !== '/api/mail') return;
    const route = url.searchParams.get('route');
    if (route === 'gmail-sync' || route === 'dropped-inbound') return;
    pedidos.push({ route, corpo: JSON.parse(request.postData() || '{}') });
  });
  return pedidos;
}

/** O `email` que a ação `escrever` devolveu (F2.2b-1). Esperar a resposta ANTES do clique. */
function emailDaAcao(page: Page) {
  return page
    .waitForResponse(r => {
      const url = new URL(r.url());
      return r.request().method() === 'POST' && url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao';
    })
    .then(async r => ((await r.json()) as { email?: { outboxKey?: string } }).email);
}

/** O `route=send` cai: a entrega imediata falha, e o item fica para o worker. */
const derrubarEntrega = (page: Page) =>
  page.route(
    url => url.pathname === '/api/mail' && url.searchParams.get('route') === 'send',
    route => route.abort('failed')
  );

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
      // ⚠️ Dado MORTO de propósito: OS antigas guardam os campos da Diretoria, o servidor
      // ainda os entrega, e o PATCH responde 409 à mera presença da chave. A tela não pode
      // devolvê-los em nenhum payload.
      directorIds: ['user-director-e2e'],
      directorEmails: ['diretor.antigo@test.local'],
      directorCcEmails: ['cc.diretoria@test.local'],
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
    const itens = await db().collection('emailOutbox').where('ticketId', '==', OS_ID).get();
    await Promise.all(itens.docs.map(d => d.ref.delete()));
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

  const CHAVES_DA_DIRETORIA = ['directorIds', 'directorEmails', 'directorCcEmails'];

  test('OS antiga com campos da Diretoria: a Caixa não oferece o modo nem o seletor, e o painel salva sem as chaves', async ({ page }) => {
    const { patches } = gravarPedidos(page);
    await abrirOs(page, adminEmail);

    await expect(page.getByRole('button', { name: 'Mensagem à Diretoria' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mensagem aos Interessados' })).toBeVisible();

    await page.getByRole('button', { name: 'Atualizar OS' }).click();
    await expect(page.getByText('Diretores envolvidos')).toHaveCount(0);
    await page.locator('select:has(option:text("Selecione a urgência..."))').selectOption('Urgente');
    await page.getByRole('button', { name: 'Salvar painel' }).first().click();

    await expect(page.getByText('Painel da OS atualizado.')).toBeVisible({ timeout: 10000 });
    expect((await lerOs()).priority).toBe('Urgente');
    expect(patches.length).toBeGreaterThan(0);
    for (const pedido of patches) {
      for (const chave of CHAVES_DA_DIRETORIA) expect(pedido.updates || {}).not.toHaveProperty(chave);
    }
  });

  /**
   * ⚠️ O "Aceitar OS" mandava `directorIds`/`directorEmails` SEMPRE, mesmo vazios. Com o
   * servidor recusando a chave (409 `campo-aposentado`), aceitar qualquer OS falharia.
   *
   * Desde a F3.5 o aceite é o Triar da Gestão (ação `aceitar`): o "Aceitar OS" da Caixa só
   * leva até ele. A guarda continua: nem o PATCH nem a ação levam chave da Diretoria.
   */
  test('aceitar uma OS antiga com campos da Diretoria não manda as chaves', async ({ page }) => {
    await db().collection('tickets').doc(OS_ID).update({ status: 'Nova OS', priority: '', assignedTeam: 'Terceiro' });
    const { patches, acoes } = gravarPedidos(page);
    await abrirOs(page, adminEmail);

    await page.getByRole('button', { name: 'Aceitar OS' }).first().click();
    const triar = page.getByRole('dialog', { name: `Triar ${OS_ID}` });
    await expect(triar).toBeVisible({ timeout: 20000 });
    await expect(triar.getByText('Carregando as equipes…')).toHaveCount(0, { timeout: 15000 });
    await triar.getByRole('button', { name: /^Banheiro/ }).click();
    await triar.locator('label', { hasText: /^Não informado$/ }).click();
    await triar.locator('label', { hasText: /^Urgente$/ }).click();
    await triar.getByRole('button', { name: 'Aceitar · Em análise' }).click();

    await expect.poll(async () => (await lerOs()).status, { timeout: 15000 }).toBe('Aguardando Parecer Técnico');
    // A equipe que a OS já tinha (Terceiro) veio escolhida no Triar.
    expect((await lerOs()).assignedTeam).toBe('Terceiro');
    expect(patches.filter(p => 'status' in (p.updates || {}))).toEqual([]);
    const aceites = acoes.filter(a => a.acao === 'aceitar');
    expect(aceites).toHaveLength(1);
    for (const pedido of [...patches.map(p => p.updates || {}), ...aceites.map(a => a.dados || {})]) {
      for (const chave of CHAVES_DA_DIRETORIA) expect(pedido).not.toHaveProperty(chave);
    }
  });

  /**
   * ⚠️ A mensagem dependia da ORDEM de chegada de duas chamadas concorrentes a /api/users
   * (a do `login()` e a do efeito do e-mail): numa ordem ela sumia e a pessoa via só o
   * formulário vazio (auditor, 04/12: 0 de 12). Por isso o Diretor tenta várias vezes.
   */
  test('login recusado (papel Diretor, sem cadastro, inativo): a mensagem aparece e ninguém entra', async ({ page }) => {
    const auth = getAuth(appDoTeste());
    const sufixo = Date.now();
    const semCadastro = `sem.cadastro.${sufixo}@test.local`;
    const inativo = `inativo.${sufixo}@test.local`;
    const contas = [
      await auth.createUser({ email: semCadastro, password, emailVerified: true }),
      await auth.createUser({ email: inativo, password, emailVerified: true }),
    ];
    const docInativo = db().collection('users').doc(`user-inativo-${sufixo}`);
    await docInativo.set({ name: 'Inativo E2E', email: inativo, authUid: contas[1].uid, role: 'Usuario', status: 'Inativo', active: false, regionIds: [], siteIds: [] });

    const tentar = async (email: string, esperado: RegExp) => {
      await page.goto('/');
      await page.getByLabel('E-mail institucional').fill(email);
      await page.getByLabel('Senha').fill(password);
      await page.getByRole('button', { name: /acessar o sistema/i }).click();
      await expect(page.getByText(esperado), email).toBeVisible({ timeout: 20000 });
      await expect(page.getByTitle('Sair', { exact: true })).toHaveCount(0);
      // A sessão do Firebase morreu de fato: viva, o reload voltaria ao carregador e à recusa.
      await page.reload();
      await expect(page.getByLabel('E-mail institucional')).toBeVisible({ timeout: 20000 });
      await expect(page.getByText(esperado)).toHaveCount(0);
      await expect(page.getByTitle('Sair', { exact: true })).toHaveCount(0);
    };

    try {
      for (let i = 0; i < 4; i += 1) await tentar(directorEmail, /papel do seu cadastro não existe mais/i);
      await tentar(semCadastro, /sem cadastro no diretório/i);
      await tentar(inativo, /inativo/i);
    } finally {
      await docInativo.delete();
      await Promise.all(contas.map(c => auth.deleteUser(c.uid)));
    }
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

  /**
   * ⚠️ O "Aguardo retorno" ficou no modal quando o envio saiu para o `useCompositorDaOs`
   * (F2.1c), com estado próprio: este teste é o que prova que ele não se perdeu na mudança.
   */
  test('na Gestão, Aguardo retorno e Já retornaram gravam na OS', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    await page.goto('/?view=os-board');
    const linha = page.locator('table tbody tr').filter({ hasText: OS_ID });
    await linha.getByTitle('Conversa').click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Conversa da OS').first()).toBeVisible();

    await modal.getByRole('button', { name: 'Aguardo retorno' }).click();
    await expect(modal.getByText(/Aguardando retorno desde/)).toBeVisible({ timeout: 15000 });
    await expect.poll(async () => Boolean((await lerOs()).followUpRequestedAt), { timeout: 15000 }).toBe(true);
    await modal.getByRole('button', { name: 'Já retornaram' }).click();
    await expect.poll(async () => (await lerOs()).followUpRequestedAt ?? null, { timeout: 15000 }).toBeNull();
  });

  /**
   * ⚠️ F2.2b-1: a tela mandava destinatário, cópia, gatilho e corpo ao `route=send`, e o
   * servidor confiava (C13). Agora a ação `escrever` enfileira o e-mail na mesma gravação,
   * e a tela só pede a entrega daquele item. Com a entrega imediata caída, o item fica
   * para o worker — e o aviso NÃO pode mandar reenviar: duplicaria resposta e e-mail.
   */
  test('na Gestão, a conversa: nota sem e-mail, resposta só pede o item da fila, entrega caída não manda reenviar', async ({ page }) => {
    const pedidos = pedidosAoMail(page);
    await loginWithPassword(page, adminEmail, password);
    await page.goto('/?view=os-board');
    await page.locator('table tbody tr').filter({ hasText: OS_ID }).getByTitle('Conversa').click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Conversa da OS').first()).toBeVisible();

    const nota = `nota da conversa sem e-mail ${Date.now()}`;
    await modal.locator('textarea').fill(nota);
    await modal.getByRole('button', { name: 'Registrar nota' }).click();
    await expect(modal.getByText('Nota interna registrada. Ninguém foi notificado.')).toBeVisible({ timeout: 15000 });
    expect(pedidos).toEqual([]);

    await modal.getByRole('button', { name: 'Mensagem ao solicitante' }).click();
    const resposta = `resposta pela conversa ${Date.now()}`;
    await modal.locator('textarea').fill(resposta);
    const email = emailDaAcao(page);
    await modal.getByRole('button', { name: 'Enviar ao solicitante' }).click();
    const outboxKey = (await email)?.outboxKey;
    expect(outboxKey, 'a ação escrever devolve o item da fila').toBeTruthy();
    await expect(modal.getByText('Mensagem registrada e enviada.')).toBeVisible({ timeout: 15000 });
    expect(pedidos).toEqual([{ route: 'send', corpo: { ticketId: OS_ID, outboxKey } }]);

    await derrubarEntrega(page);
    const caida = `resposta com a entrega caída ${Date.now()}`;
    await modal.locator('textarea').fill(caida);
    const email2 = emailDaAcao(page);
    await modal.getByRole('button', { name: 'Enviar ao solicitante' }).click();
    const outboxKey2 = (await email2)?.outboxKey;
    expect(outboxKey2, 'a ação escrever devolve o item da fila').toBeTruthy();
    await expect(modal.getByText('Mensagem registrada. O e-mail não saiu agora; o sistema tenta de novo sozinho.')).toBeVisible({ timeout: 15000 });
    await expect(modal.getByText(/reenvi/i)).toHaveCount(0);
    await expect(modal.locator('textarea')).toHaveValue('');
    expect(pedidos.slice(1)).toEqual([{ route: 'send', corpo: { ticketId: OS_ID, outboxKey: outboxKey2 } }]);
    expect(JSON.stringify((await lerOs()).history || [])).toContain(caida);
    expect((await db().collection('emailOutbox').doc(`${OS_ID}__${outboxKey2}`).get()).exists).toBe(true);
  });

  test('na Caixa, Responder: nota sem e-mail, resposta só pede o item da fila, entrega caída não manda reenviar', async ({ page }) => {
    const pedidos = pedidosAoMail(page);
    await abrirOs(page, adminEmail);
    const aviso = (texto: string | RegExp) => page.getByRole('status').filter({ hasText: texto });

    const nota = `nota da Caixa sem e-mail ${Date.now()}`;
    await campoDaNota(page).fill(nota);
    await page.getByRole('button', { name: 'Salvar Nota' }).click();
    // O composer só limpa no fim do envio: depois daqui, nenhum e-mail sairia mais.
    await expect(campoDaNota(page)).toHaveValue('', { timeout: 15000 });
    expect(JSON.stringify((await lerOs()).history || [])).toContain(nota);
    expect(pedidos).toEqual([]);

    await page.getByRole('button', { name: 'Mensagem aos Interessados' }).click();
    const campo = page.getByPlaceholder('Mensagem para solicitante e interessados...');
    const resposta = `resposta pela Caixa ${Date.now()}`;
    await campo.fill(resposta);
    const email = emailDaAcao(page);
    await page.getByRole('button', { name: 'Enviar aos Interessados' }).click();
    const outboxKey = (await email)?.outboxKey;
    expect(outboxKey, 'a ação escrever devolve o item da fila').toBeTruthy();
    await expect(aviso('Resposta registrada e enviada.')).toBeVisible({ timeout: 15000 });
    expect(pedidos).toEqual([{ route: 'send', corpo: { ticketId: OS_ID, outboxKey } }]);

    await derrubarEntrega(page);
    const caida = `resposta da Caixa com a entrega caída ${Date.now()}`;
    await campo.fill(caida);
    const email2 = emailDaAcao(page);
    await page.getByRole('button', { name: 'Enviar aos Interessados' }).click();
    const outboxKey2 = (await email2)?.outboxKey;
    expect(outboxKey2, 'a ação escrever devolve o item da fila').toBeTruthy();
    await expect(aviso('Resposta registrada. O e-mail não saiu agora; o sistema tenta de novo sozinho.')).toBeVisible({ timeout: 15000 });
    await expect(aviso(/reenvi/i)).toHaveCount(0);
    expect(pedidos.slice(1)).toEqual([{ route: 'send', corpo: { ticketId: OS_ID, outboxKey: outboxKey2 } }]);
    expect(JSON.stringify((await lerOs()).history || [])).toContain(caida);
    expect((await db().collection('emailOutbox').doc(`${OS_ID}__${outboxKey2}`).get()).exists).toBe(true);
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
