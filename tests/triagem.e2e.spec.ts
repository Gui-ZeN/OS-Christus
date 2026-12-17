import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { loginWithPassword } from './e2e/login';
import { irPara, menuDoTopo } from './e2e/navegar';

/**
 * A TELA TRIAGEM (F3.6, 12/2026): a fila de e-mails que entraram e não viraram OS
 * (`inboundDropped`), na moldura nova, com o número no menu do topo.
 *
 * Os testes conferem o DOCUMENTO depois de cada decisão (a tela diria "feito" de
 * qualquer jeito), o corpo do e-mail como TEXTO (vem de fora), o 409 de quem chegou
 * depois, o duplo clique, o escopo do Gestor e o celular.
 *
 * As mensagens e a OS de destino nascem aqui e saem no fim. A fila pode ter itens de
 * outros testes: nada aqui depende do tamanho dela, só de que o número do menu seja o
 * da lista.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS_DESTINO = 'OS-99901';
const HOSTIL = '<img src=x onerror=alert(1)>';
const M = {
  hostil: 'e2e-triagem-hostil',
  irma: 'e2e-triagem-irma',
  descartar: 'e2e-triagem-descartar',
  conflito: 'e2e-triagem-conflito',
  fora: 'e2e-triagem-fora',
  criar: 'e2e-triagem-criar',
  vincular: 'e2e-triagem-vincular',
  anexo: 'e2e-triagem-anexo',
};
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const CAMINHO_DO_ANEXO = `attachments/dropped/${M.anexo}/1-foto-do-teto.png`;

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da fila.');
  }
  const nome = 'serv3-e2e-triagem';
  const app =
    getApps().find(a => a.name === nome) ||
    initializeApp(
      {
        projectId: process.env.GCLOUD_PROJECT || 'os-christus',
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${process.env.GCLOUD_PROJECT || 'os-christus'}.appspot.com`,
      },
      nome
    );
  return { firestore: getFirestore(app), storage: getStorage(app) };
}

const horasAtras = (h: number) => new Date(Date.now() - h * 3_600_000);

async function semearMensagem(id: string, extra: Record<string, unknown>) {
  await db()
    .firestore.collection('inboundDropped')
    .doc(id)
    .set({
      fromEmail: 'zeladoria.e2e@test.local',
      ccEmail: null,
      subject: `E2E Triagem ${id}`,
      text: `Corpo de ${id}.`,
      encaminhamento: false,
      messageId: `<${id}@test.local>`,
      threadId: `thread-${id}`,
      attachmentCount: 0,
      attachments: [],
      reason: 'sem-sede-e-sem-vinculo',
      deletedTicketId: null,
      citedTicketId: null,
      status: 'pendente',
      receivedAt: horasAtras(1),
      createdAt: horasAtras(1),
      ...extra,
    });
}

async function semearTudo() {
  const { firestore, storage } = db();
  await limparTudo();
  await firestore.collection('tickets').doc(OS_DESTINO).set({
    id: OS_DESTINO,
    trackingToken: `trk_${OS_DESTINO.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject: 'Infiltração na parede da biblioteca E2E Triagem',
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
    status: 'Aguardando Parecer Técnico',
    time: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    stageEnteredAt: new Date(),
    history: [{ id: `h-${OS_DESTINO}`, type: 'customer', sender: 'Solicitante E2E', time: new Date(), text: 'abertura', visibility: 'public' }],
  });

  await semearMensagem(M.hostil, {
    subject: `E2E Triagem goteira ${HOSTIL}`,
    text: `Bom dia,\n<script>window.__invadiu = true</script>${HOSTIL}\n\n> Em 03/12, alguém escreveu:\n> mensagem anterior`,
    threadId: 'thread-e2e-triagem-conversa',
    receivedAt: horasAtras(2),
    createdAt: horasAtras(2),
  });
  await semearMensagem(M.irma, {
    subject: 'E2E Triagem goteira (primeira)',
    threadId: 'thread-e2e-triagem-conversa',
    receivedAt: horasAtras(30),
    createdAt: horasAtras(30),
  });
  await semearMensagem(M.descartar, { subject: 'E2E Triagem resposta automática' });
  await semearMensagem(M.conflito, { subject: 'E2E Triagem alguém resolve antes' });
  // Cita uma OS da SUL3 (seed), fora do território do Gestor E2E (PQL3/universidade).
  await semearMensagem(M.fora, {
    subject: 'E2E Triagem cita OS de fora',
    reason: 'remetente-desconhecido',
    citedTicketId: 'OS-0003',
  });
  await semearMensagem(M.criar, { subject: 'Re: E2E Triagem lâmpada do corredor' });
  await semearMensagem(M.vincular, {
    subject: `Re: ${OS_DESTINO} infiltração E2E Triagem`,
    fromEmail: 'vendas@vidracaria-e2e.test.local',
    reason: 'remetente-desconhecido',
    citedTicketId: OS_DESTINO,
  });
  await storage.bucket().file(CAMINHO_DO_ANEXO).save(PNG, { contentType: 'image/png' });
  await semearMensagem(M.anexo, {
    subject: 'E2E Triagem com foto',
    attachmentCount: 1,
    attachments: [
      { id: 'anexo-e2e-1', name: 'foto-do-teto.png', path: CAMINHO_DO_ANEXO, url: '', contentType: 'image/png', size: PNG.length, category: 'attachment' },
    ],
  });
}

async function limparTudo() {
  const { firestore, storage } = db();
  for (const id of Object.values(M)) {
    const snap = await firestore.collection('inboundDropped').doc(id).get();
    const criada = snap.data()?.resolution === 'virou-os' ? String(snap.data()?.resolvedTicketId || '') : '';
    if (criada) await firestore.recursiveDelete(firestore.collection('tickets').doc(criada));
    await firestore.collection('inboundDropped').doc(id).delete();
  }
  await firestore.recursiveDelete(firestore.collection('tickets').doc(OS_DESTINO));
  await storage.bucket().file(CAMINHO_DO_ANEXO).delete({ ignoreNotFound: true });
}

const docDa = async (id: string) => (await db().firestore.collection('inboundDropped').doc(id).get()).data() || {};
const itemDaFila = (page: Page, id: string) => page.locator(`[data-mensagem="${id}"]`);
const botaoTriagem = (page: Page) => menuDoTopo(page).getByRole('button', { name: 'Triagem', exact: true });
const buscaDoTopo = (page: Page) => page.getByRole('banner').getByRole('searchbox', { name: 'Buscar na triagem por remetente ou assunto' });

async function abrirTriagem(page: Page, email = adminEmail) {
  await loginWithPassword(page, email, password);
  await irPara(page, 'Triagem');
  await expect(page.getByRole('heading', { name: 'Triagem', exact: true, level: 1 })).toBeVisible();
  await expect(page.getByText('Carregando a triagem…')).toHaveCount(0);
}

/** Procura pelo assunto no topo e abre a primeira (a única) que sobrar. */
async function abrirMensagem(page: Page, id: string) {
  await buscaDoTopo(page).fill(id === M.hostil ? 'goteira' : (await docDa(id)).subject);
  await itemDaFila(page, id).click();
  await expect(itemDaFila(page, id)).toHaveAttribute('aria-current', 'true');
}

test.describe('Triagem', () => {
  // O primeiro teste paga o Vite frio + o login: com os 30 s padrão, o `fill` da busca estourava
  // sob carga (3 flaky na suíte integrada, 14/12).
  test.describe.configure({ timeout: 90_000 });
  test.beforeEach(semearTudo);
  test.afterAll(limparTudo);

  test('o número do menu vem da rota contar e é o tamanho da lista; o corpo do e-mail é texto', async ({ page }) => {
    // ⚠️ NA GESTÃO PRIMEIRO, antes de a Triagem existir na página: o número só pode ter
    // vindo do `contar=1` (auditor, F3.6 — conferido depois da Triagem, ele era o da lista).
    // A espera vem ANTES do login (F3.12): ele cai no Início, que já tem o menu do topo e
    // conta ali; a Gestão não reconta (o intervalo é de 5 min).
    const contagem = page.waitForResponse(r => r.url().includes('route=dropped-inbound') && r.url().includes('contar=1'));
    await loginWithPassword(page, adminEmail, password);
    await irPara(page, 'Gestão');
    const json = await (await contagem).json();
    expect(json.ok).toBe(true);
    const pendentes = Number(json.pendentes);
    expect(pendentes).toBeGreaterThanOrEqual(Object.keys(M).length);
    await expect(botaoTriagem(page)).toHaveAttribute('data-conta', String(pendentes));

    await botaoTriagem(page).click();
    await expect(page.getByRole('heading', { name: 'Triagem', exact: true, level: 1 })).toBeVisible();
    await expect(botaoTriagem(page)).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-mensagem]')).toHaveCount(pendentes);
    const total = pendentes;
    await expect(botaoTriagem(page)).toHaveAttribute('data-conta', String(total));
    await expect(page.getByText(new RegExp(`^${total} mensagens$`))).toBeVisible();

    // O corpo hostil aparece LITERAL; nenhum <img>/<script> nasce dele.
    await abrirMensagem(page, M.hostil);
    const leitura = page.getByRole('region', { name: /^Mensagem: E2E Triagem goteira/ });
    await expect(leitura.getByRole('heading', { level: 2 })).toHaveText(`E2E Triagem goteira ${HOSTIL}`);
    await expect(leitura.getByText('<script>window.__invadiu = true</script>', { exact: false })).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __invadiu?: boolean }).__invadiu)).toBeUndefined();
    // A irmã da mesma conversa aparece, e a barra avisa que ela vai junto.
    await expect(leitura.getByText('Da mesma conversa, também na fila')).toBeVisible();
    await expect(leitura.getByText('leva junto 1 mensagem da conversa')).toBeVisible();
  });

  /**
   * ⚠️ RESPOSTA VELHA NÃO RESSUSCITA MENSAGEM DECIDIDA (auditor, F3.6). A recarga do foco
   * sai ANTES do descarte e chega DEPOIS dele, com a mensagem ainda pendente: só a
   * leitura mais nova pode valer.
   */
  test('a recarga silenciosa que chega atrasada não traz de volta a mensagem descartada', async ({ page }) => {
    await abrirTriagem(page);
    await abrirMensagem(page, M.descartar);

    let segurar = true;
    let soltar = () => {};
    const solta = new Promise<void>(resolve => (soltar = resolve));
    let atrasada: Promise<void> | null = null;
    await page.route(/route=dropped-inbound(?!.*(contar|candidatas|anexo))/, async route => {
      if (route.request().method() !== 'GET' || !segurar) return route.continue();
      segurar = false;
      const resposta = await route.fetch(); // lida AGORA: a mensagem ainda está pendente
      atrasada = solta.then(() => route.fulfill({ response: resposta }));
      await atrasada;
    });
    const pedida = page.waitForRequest(r => r.method() === 'GET' && /route=dropped-inbound$/.test(r.url()));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pedida;

    await page.getByRole('button', { name: 'Descartar', exact: true }).click();
    await page.getByRole('dialog', { name: 'Descartar a mensagem?' }).getByRole('button', { name: 'Descartar', exact: true }).click();
    await expect(page.getByRole('status').getByText('Mensagem descartada.')).toBeVisible();
    await expect(itemDaFila(page, M.descartar)).toHaveCount(0);

    soltar();
    await atrasada;
    await page.waitForTimeout(500);
    await expect(itemDaFila(page, M.descartar)).toHaveCount(0);
  });

  test('descartar pede confirmação com o foco no Cancelar, grava uma vez só e segue para a próxima', async ({ page }) => {
    await abrirTriagem(page);
    await abrirMensagem(page, M.descartar);
    await page.getByRole('button', { name: 'Descartar', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Descartar a mensagem?' });
    await expect(modal.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    expect((await docDa(M.descartar)).status).toBe('pendente');

    await page.getByRole('button', { name: 'Descartar', exact: true }).click();
    const posts: string[] = [];
    page.on('request', r => {
      if (r.method() === 'POST' && r.url().includes('route=dropped-inbound')) posts.push(r.postData() || '');
    });
    await modal.getByRole('button', { name: 'Descartar', exact: true }).dblclick();
    await expect(page.getByRole('status').getByText('Mensagem descartada.')).toBeVisible();
    expect(posts).toHaveLength(1);
    const gravado = await docDa(M.descartar);
    expect(gravado.status).toBe('resolvido');
    expect(gravado.resolution).toBe('descartada');
    await expect(itemDaFila(page, M.descartar)).toHaveCount(0);
  });

  test('409: outra pessoa resolveu enquanto o modal estava aberto', async ({ page }) => {
    await abrirTriagem(page);
    await abrirMensagem(page, M.conflito);
    await page.getByRole('button', { name: 'Descartar', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Descartar a mensagem?' });
    await db().firestore.collection('inboundDropped').doc(M.conflito).set({ status: 'resolvido', resolution: 'descartada' }, { merge: true });
    await modal.getByRole('button', { name: 'Descartar', exact: true }).click();
    await expect(modal.getByText('Outra pessoa já decidiu esta mensagem.')).toBeVisible();
    const fechar = modal.getByRole('button', { name: 'Fechar e ir para a próxima' });
    await expect(fechar).toBeFocused();
    await fechar.click();
    await expect(modal).toHaveCount(0);
    await expect(itemDaFila(page, M.conflito)).toHaveCount(0);
  });

  test('criar OS pede só a sede, nasce com [SEDE] no assunto e leva à Gestão', async ({ page }) => {
    await abrirTriagem(page);
    await abrirMensagem(page, M.criar);
    await page.getByRole('button', { name: 'Criar OS', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Criar OS a partir desta mensagem' });
    await expect(modal.getByRole('button', { name: 'Criar OS', exact: true })).toBeDisabled();
    await modal.getByRole('radio', { name: 'PQL3' }).check();
    await expect(modal.getByText('[PQL3] E2E Triagem lâmpada do corredor')).toBeVisible();
    await modal.getByRole('button', { name: 'Criar OS em PQL3' }).click();

    const faixa = page.getByRole('status').filter({ hasText: /criada em PQL3/ });
    await expect(faixa).toBeVisible({ timeout: 20000 });
    const gravado = await docDa(M.criar);
    expect(gravado.status).toBe('resolvido');
    expect(gravado.resolution).toBe('virou-os');
    const criada = String(gravado.resolvedTicketId);
    await expect(faixa.getByText(`${criada} criada em PQL3`)).toBeVisible();
    const os = (await db().firestore.collection('tickets').doc(criada).get()).data() || {};
    expect(os.sede).toBe('PQL3');

    await faixa.getByRole('button', { name: `Abrir ${criada}` }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${criada}(&|$)`));
  });

  test('vincular mostra a OS citada entre as sugeridas e grava a mensagem nela', async ({ page }) => {
    await abrirTriagem(page);
    await abrirMensagem(page, M.vincular);
    await page.getByRole('button', { name: 'Vincular a uma OS' }).click();
    const modal = page.getByRole('dialog', { name: 'Vincular a uma OS' });
    await expect(modal.getByText('Quem escreveu passa a fazer parte da OS')).toBeVisible();
    await modal.getByRole('radio', { name: new RegExp(OS_DESTINO) }).check();
    await modal.getByRole('button', { name: `Vincular à ${OS_DESTINO}` }).click();
    await expect(page.getByRole('status').getByText(`Vinculada à ${OS_DESTINO}`)).toBeVisible({ timeout: 20000 });
    const gravado = await docDa(M.vincular);
    expect(gravado.resolution).toBe('vinculada');
    expect(gravado.resolvedTicketId).toBe(OS_DESTINO);
  });

  test('a busca do modal acha a OS pelo número, e vincular leva a irmã da conversa junto', async ({ page }) => {
    await abrirTriagem(page);
    await abrirMensagem(page, M.hostil);
    await page.getByRole('button', { name: 'Vincular a uma OS' }).click();
    const modal = page.getByRole('dialog', { name: 'Vincular a uma OS' });
    const busca = modal.getByRole('searchbox', { name: 'Procurar OS por número ou assunto' });
    await expect(busca).toBeFocused();
    await busca.fill('99901');
    await expect(modal.getByText(/^Resultado da busca · 1 OS$/)).toBeVisible();
    await busca.press('Enter');
    await expect(modal.getByRole('radio', { name: new RegExp(OS_DESTINO) })).toBeChecked();
    await modal.getByRole('button', { name: `Vincular à ${OS_DESTINO}` }).click();
    await expect(page.getByRole('status').getByText('com mais 1 mensagem da mesma conversa')).toBeVisible({ timeout: 20000 });
    expect((await docDa(M.irma)).resolvedTicketId).toBe(OS_DESTINO);
    await expect(itemDaFila(page, M.irma)).toHaveCount(0);
  });

  test('o anexo guardado abre no visualizador', async ({ page }) => {
    await abrirTriagem(page);
    await abrirMensagem(page, M.anexo);
    await page.getByRole('button', { name: 'foto-do-teto.png' }).click();
    const visualizador = page.getByRole('dialog', { name: 'Visualizador de anexo' });
    await expect(visualizador.getByRole('img', { name: 'foto-do-teto.png' })).toBeVisible();
  });

  test('o Gestor não vê a mensagem que cita OS de fora do território, e o número dele bate com a lista dele', async ({ page }) => {
    await abrirTriagem(page, managerEmail);
    await expect(itemDaFila(page, M.criar)).toBeVisible();
    await expect(itemDaFila(page, M.fora)).toHaveCount(0);
    const total = await page.locator('[data-mensagem]').count();
    await expect(botaoTriagem(page)).toHaveAttribute('data-conta', String(total));
  });

  test('no celular, a fila e a mensagem se revezam, com Voltar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await abrirTriagem(page);
    await buscaDoTopo(page).fill('resposta automática');
    const leitura = page.getByRole('region', { name: /^Mensagem: / });
    await expect(leitura).toBeHidden();
    await itemDaFila(page, M.descartar).click();
    await expect(leitura).toBeVisible();
    await expect(itemDaFila(page, M.descartar)).toBeHidden();
    await leitura.getByRole('button', { name: 'Voltar para a fila' }).click();
    await expect(itemDaFila(page, M.descartar)).toBeVisible();
    await expect(itemDaFila(page, M.descartar)).toBeFocused();
  });
});
