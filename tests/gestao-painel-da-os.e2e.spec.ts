import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { desligarNovidades } from './e2e/login';

/**
 * O PAINEL DA OS NA GESTÃO NOVA HERDA DA CAIXA (F3.2, 12/2026): os anexos da OS, o "Ver
 * como o solicitante vê" e o "Excluir OS" (só Admin), esses dois no "⋯" do cabeçalho; e a
 * conversa citada da linha do tempo, agora com pele própria (`CorpoDaMensagem`).
 *
 * As OS nascem aqui (o seed não tem anexo nem conversa citada) e saem no fim.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const COM_ANEXOS = 'OS-99601';
const SEM_ANEXOS = 'OS-99602';
const A_EXCLUIR = 'OS-99603';
const EXCLUIR_FALHA = 'OS-99604';
const RASCUNHO_EXCLUIDA = 'OS-99605';
const RASCUNHO_CONTROLE = 'OS-99606';
const CORRIDA = 'OS-99607';
const TODAS = [COM_ANEXOS, SEM_ANEXOS, A_EXCLUIR, EXCLUIR_FALHA, RASCUNHO_EXCLUIDA, RASCUNHO_CONTROLE, CORRIDA];

// Com `+` e `/`: prova o `encodeURIComponent` (sem ele, o `+` chegaria como espaço).
const TOKEN = 'trk_e2e+f32/x';
const ANEXOS = ['foto-da-goteira.png', 'parede.jpg', 'laudo.png'];
const CITADA = 'Texto antigo citado E2E';
const NOVA = 'Resposta nova E2E';
const EMAIL_DE_TERCEIRO = 'E-mail de terceiro E2E';
const NOTA_DIGITADA = 'Nota digitada E2E';

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia as OS do painel.');
  }
  const nome = 'serv3-e2e-painel-da-os';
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
    sector: 'Recepção',
    location: 'Sala 9',
    priority: 'Alta',
    assignedTeam: 'Construtora',
    waterIssue: false,
    status: 'Aguardando Orçamento',
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    stageEnteredAt: agora,
    history: [],
    ...extra,
  });
}

/** O login pela tela, chegando por um link da Gestão com a OS (`?view=gestao&os=`). */
async function entrarNaOs(page: Page, email: string, id: string) {
  await page.addInitScript(() => {
    const PREFIX = 'os-christus-release-seen:';
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith(PREFIX) ? '1' : original(key));
  });
  // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
  await desligarNovidades(page);
  await page.goto(`/?view=gestao&os=${id}`);
  await page.getByLabel('E-mail institucional').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
  const painel = page.getByRole('region', { name: `OS ${id}` });
  await expect(painel.getByRole('heading', { name: id, level: 2 })).toBeVisible({ timeout: 20000 });
  return painel;
}

// Um PNG de 1×1: o visualizador busca cada anexo na API autenticada.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);
const servirAnexos = (page: Page) =>
  page.route(
    url => url.pathname === '/api/attachments',
    route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
  );

const menuDoPainel = (page: Page) => page.getByRole('group', { name: 'Mais ações da OS' });

async function excluirPeloMenu(page: Page, id: string) {
  await page.getByRole('region', { name: `OS ${id}` }).getByRole('button', { name: 'Mais ações da OS' }).click();
  await menuDoPainel(page).getByRole('button', { name: 'Excluir OS' }).click();
  const dialogo = page.getByRole('dialog', { name: `Excluir ${id}` });
  await dialogo.getByRole('button', { name: `Excluir ${id}` }).click();
  await expect(dialogo).toHaveCount(0);
}

/** O que o poll de 30 s e a volta à janela fazem: um refresh silencioso (delta). */
const dispararFocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

/** A caixa (`getBoundingClientRect`) do elemento cabe na janela, nos dois eixos. */
async function cabeNaJanela(page: Page, seletor: string) {
  return page.evaluate(sel => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return `não achei ${sel}`;
    const r = el.getBoundingClientRect();
    const ok = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
    return ok ? 'cabe' : `${sel} sai da janela: ${JSON.stringify(r.toJSON())} em ${window.innerWidth}x${window.innerHeight}`;
  }, seletor);
}

test.describe('Gestão (nova): o painel herda da Caixa (F3.2)', () => {
  test.beforeEach(async () => {
    const agora = Date.now();
    await semearOs(COM_ANEXOS, 'E2E Painel: anexos e conversa citada', {
      trackingToken: TOKEN,
      attachments: [
        ...ANEXOS.map((nome, i) => ({
          id: `anexo-${i}`,
          name: nome,
          path: `tickets/${COM_ANEXOS}/${nome}`,
          url: '',
          contentType: 'image/png',
        })),
        // Registro sem arquivo (sem path, Drive ou url): não conta.
        { id: 'anexo-fantasma', name: 'fantasma.png', path: '', url: '' },
      ],
      history: [
        {
          id: 'h-citada',
          type: 'customer',
          visibility: 'public',
          sender: 'Solicitante E2E',
          time: new Date(agora - 2 * 3_600_000),
          text: `${NOVA}\n\nEm qui., 10 de dez. de 2026 às 10:00, Fulano escreveu:\n> ${CITADA}`,
        },
        {
          id: 'h-so-citada',
          type: 'customer',
          visibility: 'public',
          sender: 'Solicitante E2E',
          time: new Date(agora - 3_600_000),
          text: 'Em qui., 10 de dez. de 2026 às 11:00, Fulano escreveu:\n> só a citação',
        },
        // O que `appendInboundMessageToTicketHistory` grava quando quem escreve não é o
        // solicitante: `internal` (só a equipe), mas é e-mail — não "Nota interna".
        {
          id: 'mail-CAF-e2e-terceiro-mail-gmail-com',
          type: 'internal',
          visibility: 'internal',
          sender: 'Colaborador E2E',
          time: new Date(agora - 50 * 60_000),
          text: EMAIL_DE_TERCEIRO,
        },
        {
          id: 'nota-0b8f3c1e-6c2a-4d7e-9f10-2a3b4c5d6e7f',
          type: 'internal',
          visibility: 'internal',
          sender: 'Gestor E2E (Gestor)',
          time: new Date(agora - 40 * 60_000),
          text: NOTA_DIGITADA,
        },
      ],
    });
    await semearOs(SEM_ANEXOS, 'E2E Painel: sem anexos e sem acompanhamento', { trackingToken: '' });
    await semearOs(A_EXCLUIR, 'E2E Painel: OS a excluir');
    await semearOs(EXCLUIR_FALHA, 'E2E Painel: exclusão recusada');
    await semearOs(RASCUNHO_EXCLUIDA, 'E2E Painel: rascunho da excluída');
    await semearOs(RASCUNHO_CONTROLE, 'E2E Painel: rascunho de controle');
    await semearOs(CORRIDA, 'E2E Painel: corrida com o poll');
  });

  test.afterAll(async () => {
    for (const id of TODAS) await db().recursiveDelete(db().collection('tickets').doc(id));
  });

  test('"Anexos (N)" abre o visualizador com todos os anexos válidos da OS', async ({ page }) => {
    await servirAnexos(page);
    const painel = await entrarNaOs(page, managerEmail, COM_ANEXOS);

    const botao = painel.getByRole('button', { name: `Anexos (${ANEXOS.length})` });
    await expect(botao).toBeVisible();
    await botao.click();

    const visualizador = page.getByRole('dialog', { name: 'Visualizador de anexo' });
    await expect(visualizador).toBeVisible();
    await expect(visualizador.getByRole('heading', { name: 'Anexos: E2E Painel: anexos e conversa citada' })).toBeVisible();
    // Um quadro por anexo válido, com o arquivo carregado; o registro sem arquivo não entra.
    await expect(visualizador.locator('img')).toHaveCount(ANEXOS.length);
    for (const nome of ANEXOS) await expect(visualizador.getByRole('img', { name: nome })).toBeVisible();
    await expect(visualizador.getByText('fantasma.png')).toHaveCount(0);

    // Esc fecha o visualizador, e só ele: o painel continua.
    await page.keyboard.press('Escape');
    await expect(visualizador).toHaveCount(0);
    await expect(painel).toBeVisible();
  });

  test('OS sem anexos não mostra o controle; sem token, o "⋯" do Gestor não tem item e não aparece', async ({ page }) => {
    const painel = await entrarNaOs(page, managerEmail, SEM_ANEXOS);
    await expect(painel.getByRole('button', { name: /^Anexos/ })).toHaveCount(0);
    await expect(painel.getByRole('button', { name: 'Mais ações da OS' })).toHaveCount(0);
  });

  test('"Ver como o solicitante vê" abre a página pública em outra aba, com o token codificado', async ({ page, context }) => {
    const painel = await entrarNaOs(page, managerEmail, COM_ANEXOS);
    await painel.getByRole('button', { name: 'Mais ações da OS' }).click();
    const [aba] = await Promise.all([
      context.waitForEvent('page'),
      menuDoPainel(page).getByRole('button', { name: 'Ver como o solicitante vê' }).click(),
    ]);
    await aba.waitForLoadState('domcontentloaded');
    const url = new URL(aba.url());
    expect(url.search).toBe(`?tracking=${encodeURIComponent(TOKEN)}`);
    expect(url.searchParams.get('tracking')).toBe(TOKEN);
    // `noopener`: a aba nova não alcança a Gestão.
    expect(await aba.evaluate(() => window.opener)).toBeNull();
    // O menu fechou; a Gestão segue na OS.
    await expect(menuDoPainel(page)).toHaveCount(0);
    await expect(painel).toBeVisible();
    await aba.close();
  });

  test('Esc no "⋯" fecha só o menu e devolve o foco; o Esc seguinte fecha o painel', async ({ page }) => {
    const painel = await entrarNaOs(page, managerEmail, COM_ANEXOS);
    const mais = painel.getByRole('button', { name: 'Mais ações da OS' });
    await mais.click();
    await expect(mais).toHaveAttribute('aria-expanded', 'true');
    await expect(menuDoPainel(page)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(menuDoPainel(page)).toHaveCount(0);
    await expect(painel).toBeVisible();
    await expect(mais).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${COM_ANEXOS}(&|$)`));

    await page.keyboard.press('Escape');
    await expect(painel).toHaveCount(0);
  });

  test('clique fora fecha o "⋯"', async ({ page }) => {
    const painel = await entrarNaOs(page, managerEmail, COM_ANEXOS);
    await painel.getByRole('button', { name: 'Mais ações da OS' }).click();
    await expect(menuDoPainel(page)).toBeVisible();
    await painel.getByRole('heading', { name: 'Linha do tempo' }).click();
    await expect(menuDoPainel(page)).toHaveCount(0);
    await expect(painel).toBeVisible();
  });

  test('o Gestor não vê "Excluir OS" no "⋯"', async ({ page }) => {
    const painel = await entrarNaOs(page, managerEmail, A_EXCLUIR);
    await painel.getByRole('button', { name: 'Mais ações da OS' }).click();
    await expect(menuDoPainel(page).getByRole('button', { name: 'Ver como o solicitante vê' })).toBeVisible();
    await expect(menuDoPainel(page).getByRole('button', { name: 'Excluir OS' })).toHaveCount(0);
  });

  test('Admin exclui: foco no Cancelar, um DELETE só no duplo clique, a OS some da lista, do Firestore e da URL', async ({ page }) => {
    const deletes: string[] = [];
    page.on('request', r => {
      if (r.method() === 'DELETE' && new URL(r.url()).pathname === '/api/tickets') deletes.push(r.postData() || '');
    });
    // Rascunho na OS que vai ser excluída: ele precisa sair junto.
    const painel = await entrarNaOs(page, adminEmail, A_EXCLUIR);
    await painel.getByRole('textbox', { name: 'Nota interna' }).fill('rascunho que morre com a OS');

    // Cancelar primeiro: nada é apagado, e o foco volta ao "⋯".
    const mais = painel.getByRole('button', { name: 'Mais ações da OS' });
    await mais.click();
    await menuDoPainel(page).getByRole('button', { name: 'Excluir OS' }).click();
    const dialogo = page.getByRole('dialog', { name: `Excluir ${A_EXCLUIR}` });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByText('Serão excluídos:')).toBeVisible();
    await expect(dialogo.getByText(/ticket, cotações, contrato, lançamentos, medições, conversa por e-mail e anexos vinculados/)).toBeVisible();
    await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    // Enter no foco inicial é cancelar, não excluir.
    await page.keyboard.press('Enter');
    await expect(dialogo).toHaveCount(0);
    await expect(mais).toBeFocused();
    expect(deletes).toHaveLength(0);
    await expect(painel).toBeVisible();

    await mais.click();
    await menuDoPainel(page).getByRole('button', { name: 'Excluir OS' }).click();
    await dialogo.getByRole('button', { name: `Excluir ${A_EXCLUIR}` }).dblclick();

    await expect(dialogo).toHaveCount(0);
    await expect(page.getByRole('region', { name: `OS ${A_EXCLUIR}` })).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: `${A_EXCLUIR} excluída.` })).toBeVisible();
    await expect(page).not.toHaveURL(/[?&]os=/);
    await expect(page.locator(`tr[data-os="${A_EXCLUIR}"]`)).toHaveCount(0, { timeout: 20000 });
    expect((await db().collection('tickets').doc(A_EXCLUIR).get()).exists).toBe(false);
    expect(deletes).toEqual([JSON.stringify({ id: A_EXCLUIR })]);
    // O foco não cai no `body`: vai para uma linha da lista.
    await expect(page.locator('table tbody tr[data-os] button:focus')).toHaveCount(1);
  });

  test('a exclusão recusada pelo servidor deixa o diálogo aberto com a mensagem dele', async ({ page }) => {
    await page.route(
      url => url.pathname === '/api/tickets',
      route =>
        route.request().method() === 'DELETE'
          ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Recusa do servidor E2E.' }) })
          : route.continue()
    );
    const painel = await entrarNaOs(page, adminEmail, EXCLUIR_FALHA);
    await painel.getByRole('button', { name: 'Mais ações da OS' }).click();
    await menuDoPainel(page).getByRole('button', { name: 'Excluir OS' }).click();
    const dialogo = page.getByRole('dialog', { name: `Excluir ${EXCLUIR_FALHA}` });
    await dialogo.getByRole('button', { name: `Excluir ${EXCLUIR_FALHA}` }).click();

    await expect(dialogo.getByRole('alert')).toContainText('Recusa do servidor E2E.');
    await expect(dialogo).toBeVisible();
    await expect(painel).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]os=${EXCLUIR_FALHA}(&|$)`));
    expect((await db().collection('tickets').doc(EXCLUIR_FALHA).get()).exists).toBe(true);
  });

  test('a conversa citada fica recolhida e abre/fecha pelo botão; só-citação diz que não há texto novo', async ({ page }) => {
    const painel = await entrarNaOs(page, managerEmail, COM_ANEXOS);
    const linha = painel.getByRole('region', { name: 'Linha do tempo' });
    await expect(linha.getByText(NOVA)).toBeVisible();
    await expect(linha.getByText(CITADA)).toHaveCount(0);
    await expect(linha.getByText('Sem texto novo — só a conversa citada.')).toBeVisible();

    const mostrar = linha.getByRole('button', { name: 'Mostrar conversa anterior' }).first();
    await expect(mostrar).toHaveAttribute('aria-expanded', 'false');
    await mostrar.click();
    await expect(linha.getByText(CITADA)).toBeVisible();
    const ocultar = linha.getByRole('button', { name: 'Ocultar conversa anterior' });
    await expect(ocultar).toHaveAttribute('aria-expanded', 'true');
    await ocultar.click();
    await expect(linha.getByText(CITADA)).toHaveCount(0);
  });

  test('e-mail de terceiro (só a equipe) diz "E-mail · só a equipe"; só a nota digitada diz "Nota interna"', async ({ page }) => {
    const painel = await entrarNaOs(page, managerEmail, COM_ANEXOS);
    const linha = painel.getByRole('region', { name: 'Linha do tempo' });
    const email = linha.getByRole('listitem').filter({ hasText: EMAIL_DE_TERCEIRO });
    const nota = linha.getByRole('listitem').filter({ hasText: NOTA_DIGITADA });

    await expect(email.getByText('E-mail · só a equipe', { exact: true })).toBeVisible();
    await expect(email.getByText('Nota interna', { exact: true })).toHaveCount(0);
    // Interno: não saiu para o solicitante.
    await expect(email.getByText('→ solicitante')).toHaveCount(0);

    await expect(nota.getByText('Nota interna', { exact: true })).toBeVisible();
    await expect(nota.getByText('E-mail · só a equipe', { exact: true })).toHaveCount(0);

    const pasta = process.env.PRINTS_F32;
    if (pasta) {
      mkdirSync(pasta, { recursive: true });
      await linha.screenshot({ path: join(pasta, 'linha-email-so-equipe.png') });
    }
  });

  test('a borda: sem rolagem de lado no painel, e o "⋯" e o diálogo dentro da janela em 1366, 1024 e 390', async ({ page }) => {
    const painel = await entrarNaOs(page, adminEmail, COM_ANEXOS);
    const mais = painel.getByRole('button', { name: 'Mais ações da OS' });
    for (const [largura, altura] of [
      [1366, 768],
      [1024, 768],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: largura, height: altura });
      await mais.click();
      await expect(menuDoPainel(page)).toBeVisible();
      const rolagem = await page.evaluate(() => {
        const sec = document.querySelector('section[role="region"]') as HTMLElement;
        return { scroll: sec.scrollWidth, cliente: sec.clientWidth };
      });
      expect(rolagem.scroll, `painel rola de lado em ${largura}`).toBeLessThanOrEqual(rolagem.cliente);
      expect(await cabeNaJanela(page, '[role="group"][aria-label="Mais ações da OS"]'), `"⋯" em ${largura}`).toBe('cabe');
      expect(await cabeNaJanela(page, 'section[role="region"] h2'), `cabeçalho em ${largura}`).toBe('cabe');

      await menuDoPainel(page).getByRole('button', { name: 'Excluir OS' }).click();
      const dialogo = page.getByRole('dialog', { name: `Excluir ${COM_ANEXOS}` });
      await expect(dialogo).toBeVisible();
      expect(await cabeNaJanela(page, 'dialog[open]'), `diálogo em ${largura}`).toBe('cabe');
      // Os dois botões do diálogo inteiros à vista (o de confirmar é o mais largo).
      expect(await cabeNaJanela(page, 'dialog[open] div.justify-end > button:last-child'), `confirmar em ${largura}`).toBe('cabe');
      await dialogo.getByRole('button', { name: 'Cancelar' }).click();
      await expect(dialogo).toHaveCount(0);
    }
  });

  /**
   * ⚠️ A CORRIDA DO AUDITOR (F3.2, sonda B): a carga completa pedida depois de excluir
   * demora, e um refresh silencioso (o poll de 30 s ou o `focus`) começa no meio. Antes, a
   * geração do silencioso descartava a completa, o delta não traz exclusão e a OS apagada
   * voltava à lista. Agora o silencioso não começa com uma completa no ar.
   */
  test('excluir com um refresh silencioso no meio da carga completa: a OS não volta à lista', async ({ page }) => {
    let excluiu = false;
    await page.route(
      url => url.pathname === '/api/tickets',
      async route => {
        const pedido = route.request();
        const url = new URL(pedido.url());
        if (pedido.method() === 'DELETE') {
          const resposta = await route.fetch();
          excluiu = true;
          return route.fulfill({ response: resposta });
        }
        // Segura a carga COMPLETA (sem `since`) pedida depois da exclusão.
        if (pedido.method() === 'GET' && excluiu && !url.searchParams.has('since') && !url.searchParams.has('historyTicketId')) {
          await new Promise(resolve => setTimeout(resolve, 4000));
        }
        return route.continue();
      }
    );
    await entrarNaOs(page, adminEmail, CORRIDA);
    await excluirPeloMenu(page, CORRIDA);
    await page.waitForTimeout(500);
    await dispararFocus(page);
    await expect(page.locator(`tr[data-os="${CORRIDA}"]`)).toHaveCount(0, { timeout: 15000 });
    // E continua fora: nada a traz de volta depois.
    await page.waitForTimeout(3000);
    await expect(page.locator(`tr[data-os="${CORRIDA}"]`)).toHaveCount(0);
    expect((await db().collection('tickets').doc(CORRIDA).get()).exists).toBe(false);
  });

  test('o rascunho da OS excluída não volta quando o mesmo número reaparece', async ({ page }) => {
    const painel = await entrarNaOs(page, adminEmail, RASCUNHO_EXCLUIDA);
    await painel.getByRole('textbox', { name: 'Nota interna' }).fill('texto da OS excluída');
    await excluirPeloMenu(page, RASCUNHO_EXCLUIDA);
    await expect(page.locator(`tr[data-os="${RASCUNHO_EXCLUIDA}"]`)).toHaveCount(0, { timeout: 20000 });

    await semearOs(RASCUNHO_EXCLUIDA, 'E2E Painel: rascunho da excluída (de volta)');
    await dispararFocus(page);
    await expect(page.locator(`tr[data-os="${RASCUNHO_EXCLUIDA}"]`)).toHaveCount(1, { timeout: 45000 });
    await page.locator(`tr[data-os="${RASCUNHO_EXCLUIDA}"] button`).first().click();
    const campo = page.getByRole('region', { name: `OS ${RASCUNHO_EXCLUIDA}` }).getByRole('textbox', { name: 'Nota interna' });
    await expect(campo).toBeVisible();
    await expect(campo).toHaveValue('');
  });

  test('controle: o mesmo número regravado sem excluir pela tela MANTÉM o rascunho', async ({ page }) => {
    const painel = await entrarNaOs(page, adminEmail, RASCUNHO_CONTROLE);
    await painel.getByRole('textbox', { name: 'Nota interna' }).fill('texto que fica');
    // Esc sai do campo; o segundo fecha o painel.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(painel).toHaveCount(0);

    await semearOs(RASCUNHO_CONTROLE, 'E2E Painel: rascunho de controle (regravada)');
    await dispararFocus(page);
    await expect(page.locator(`tr[data-os="${RASCUNHO_CONTROLE}"]`)).toContainText('regravada', { timeout: 45000 });
    await page.locator(`tr[data-os="${RASCUNHO_CONTROLE}"] button`).first().click();
    await expect(
      page.getByRole('region', { name: `OS ${RASCUNHO_CONTROLE}` }).getByRole('textbox', { name: 'Nota interna' })
    ).toHaveValue('texto que fica');
  });

  test('o aviso "OS-x excluída." some ao abrir outra OS', async ({ page }) => {
    await entrarNaOs(page, adminEmail, A_EXCLUIR);
    await excluirPeloMenu(page, A_EXCLUIR);
    const aviso = page.getByRole('status').filter({ hasText: `${A_EXCLUIR} excluída.` });
    await expect(aviso).toBeVisible();
    await page.locator(`tr[data-os="${SEM_ANEXOS}"] button`).first().click();
    await expect(page.getByRole('region', { name: `OS ${SEM_ANEXOS}` })).toBeVisible();
    await expect(aviso).toHaveCount(0);
  });

  /** Não é teste: os prints para o dono (`PRINTS_F32=<pasta>`). */
  test('prints do painel: "⋯" aberto, diálogo de excluir e visualizador (1366 e 390)', async ({ page }) => {
    const pasta = process.env.PRINTS_F32;
    test.skip(!pasta, 'só com PRINTS_F32');
    mkdirSync(pasta!, { recursive: true });
    await servirAnexos(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    const painel = await entrarNaOs(page, adminEmail, COM_ANEXOS);
    for (const [largura, altura] of [
      [1366, 768],
      [1024, 768],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: largura, height: altura });
      const mais = painel.getByRole('button', { name: 'Mais ações da OS' });
      await mais.click();
      await expect(menuDoPainel(page)).toBeVisible();
      await page.screenshot({ path: join(pasta!, `${largura}-menu-aberto.png`) });
      await page.keyboard.press('Escape');

      await mais.click();
      await menuDoPainel(page).getByRole('button', { name: 'Excluir OS' }).click();
      const dialogo = page.getByRole('dialog', { name: `Excluir ${COM_ANEXOS}` });
      await expect(dialogo).toBeVisible();
      await page.screenshot({ path: join(pasta!, `${largura}-dialogo-excluir.png`) });
      await dialogo.getByRole('button', { name: 'Cancelar' }).click();

      await painel.getByRole('button', { name: /^Anexos/ }).click();
      const visualizador = page.getByRole('dialog', { name: 'Visualizador de anexo' });
      await expect(visualizador.locator('img')).toHaveCount(ANEXOS.length);
      await page.screenshot({ path: join(pasta!, `${largura}-visualizador.png`) });
      await page.keyboard.press('Escape');
      await expect(visualizador).toHaveCount(0);
    }
  });
});
