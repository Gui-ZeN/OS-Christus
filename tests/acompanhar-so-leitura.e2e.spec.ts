import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword, desligarNovidades } from './e2e/login';

/**
 * O USUARIO AGE SÓ NAS OS QUE ELE ABRIU (A5, 04/12/2026).
 *
 * "Minhas solicitações" (F3.11; antes, o Início do solicitante) lista as OS da sede.
 * Antes da A5, o botão "Timeline" abria `/?tracking=<chave>` em TODAS — e a chave é o
 * que deixa validar a entrega, mandar mensagem como solicitante e avaliar. Agora a chave
 * só vem na OS dele (`minha`), e a do colega abre `/?acompanhar=<ID>`: leitura com
 * login, sem os botões de agir.
 *
 * Roda contra o servidor de verdade (emulador + adaptador da API): a prova de que a
 * chave não chega é o JSON que a página recebeu, não o que a tela esconde.
 */
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_TERRITORY_USER_PASSWORD || 'Test@123456';

const OS_MINHA = 'OS-9971';
const OS_DO_COLEGA = 'OS-9972';
const OS_DO_COLEGA_ENCERRADA = 'OS-9973';
const CHAVE_MINHA = 'trk_a5e2e_minha';
const CHAVE_DO_COLEGA = 'trk_a5e2e_colega';
const CHAVE_ENCERRADA = 'trk_a5e2e_encerrada';
const AVALIACAO_DO_COLEGA = 'aval_a5e2e_colega';
const MENSAGEM_DO_COLEGA = 'A infiltração voltou depois da chuva de ontem.';

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia as OS pelo Admin SDK.');
  }
  const nome = 'serv3-e2e-acompanhar';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

function os(id: string, extra: Record<string, unknown>) {
  const agora = new Date();
  return {
    id,
    type: 'Manutenção Predial Estrutural',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pe',
    sede: 'PE',
    sector: 'Biblioteca',
    location: '',
    priority: 'Moderado',
    requesterCcEmails: [],
    macroServiceId: null,
    macroServiceName: null,
    serviceCatalogId: null,
    serviceCatalogName: null,
    directorIds: [],
    directorEmails: [],
    attachments: [],
    waterIssue: false,
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    ...extra,
  };
}

const AS_TRES_OS = () => [
  os(OS_MINHA, {
    trackingToken: CHAVE_MINHA,
    subject: 'E2E A5 — a OS que ele abriu',
    requester: 'Usuário PE',
    requesterEmail: usuarioEmail,
    status: 'Aguardando aprovação da manutenção',
    history: [{ id: 'h-a5-1', type: 'customer', sender: 'Usuário PE', time: new Date(), text: 'Abertura da minha OS', visibility: 'public' }],
  }),
  os(OS_DO_COLEGA, {
    trackingToken: CHAVE_DO_COLEGA,
    subject: 'E2E A5 — a OS do colega',
    requester: 'Colega PE',
    requesterEmail: 'colega.pe@test.local',
    status: 'Aguardando aprovação da manutenção',
    history: [{ id: 'h-a5-2', type: 'customer', sender: 'Colega PE', time: new Date(), text: MENSAGEM_DO_COLEGA, visibility: 'public' }],
  }),
  os(OS_DO_COLEGA_ENCERRADA, {
    trackingToken: CHAVE_ENCERRADA,
    avaliacaoToken: AVALIACAO_DO_COLEGA,
    subject: 'E2E A5 — a OS encerrada do colega',
    requester: 'Colega PE',
    requesterEmail: 'colega.pe@test.local',
    status: 'Encerrada',
    closedAt: new Date(),
    closureChecklist: { requesterApproved: true, requesterApprovedAt: new Date(), closedAt: new Date() },
    history: [{ id: 'h-a5-3', type: 'customer', sender: 'Colega PE', time: new Date(), text: 'Abertura da OS encerrada', visibility: 'public' }],
  }),
];

/** O corpo de toda resposta de `/api/tickets` que qualquer aba do contexto recebeu. */
function gravarRespostas(context: BrowserContext) {
  const respostas: Array<{ url: URL; status: number; corpo: Promise<string> }> = [];
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.pathname !== '/api/tickets' || response.request().method() !== 'GET') return;
    respostas.push({ url, status: response.status(), corpo: response.text().catch(() => '') });
  });
  return respostas;
}

/**
 * Abre a OS pelo botão da linha dela em "Minhas solicitações". A linha é a mesma na tabela
 * (1366) e no cartão (390): abaixo de `md` o `tr` vira cartão. O nome do botão começa
 * pelo que ele faz ("Validar a entrega", "Abrir", "Ver (só leitura)") e segue com a OS.
 */
async function abrirPeloInicio(page: Page, osId: string, rotulo: string) {
  const linha = page.locator(`tr[data-os="${osId}"]`);
  const botao = linha.getByRole('button', { name: new RegExp(`^${rotulo.replace(/[()]/g, '\\$&')}: ${osId},`) });
  await expect(botao).toBeVisible();
  const [aba2] = await Promise.all([page.context().waitForEvent('page'), botao.click()]);
  await aba2.waitForLoadState();
  await expect(aba2.getByRole('heading', { name: 'Acompanhamento de OS' })).toBeVisible({ timeout: 20000 });
  await expect(aba2.getByText(`#${osId}`)).toBeVisible();
  return aba2;
}

test.describe('Usuario: agir só nas OS que ele abriu', () => {
  test.describe.configure({ mode: 'serial' });
  // O alvo real: notebook 14". A tabela só aparece de `md` para cima.
  test.use({ viewport: { width: 1366, height: 768 } });

  test.beforeAll(async () => {
    const banco = db();
    await Promise.all(AS_TRES_OS().map(o => banco.collection('tickets').doc(o.id).set(o)));
  });

  test.afterAll(async () => {
    const banco = db();
    await Promise.all([OS_MINHA, OS_DO_COLEGA, OS_DO_COLEGA_ENCERRADA].map(id => banco.collection('tickets').doc(id).delete()));
  });

  test('a OS que ele abriu: link com a chave e os botões de agir', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    const aba = await abrirPeloInicio(page, OS_MINHA, 'Validar a entrega');

    expect(new URL(aba.url()).searchParams.get('tracking')).toBe(CHAVE_MINHA);
    await expect(aba.getByRole('button', { name: 'Confirmar entrega da obra' })).toBeVisible();
    await expect(aba.getByRole('textbox', { name: 'Mensagem para a equipe' })).toBeVisible();
    await expect(aba.getByText(/^Só leitura:/)).toHaveCount(0);
  });

  test('a OS do colega: só leitura, e a chave não chega a lugar nenhum', async ({ page }) => {
    const respostas = gravarRespostas(page.context());
    await loginWithPassword(page, usuarioEmail, password);
    const aba = await abrirPeloInicio(page, OS_DO_COLEGA, 'Ver (só leitura)');

    const url = new URL(aba.url());
    expect(url.searchParams.get('acompanhar')).toBe(OS_DO_COLEGA);
    expect(url.search).not.toContain('trk_');

    // A linha do tempo (mensagem pública e etapa) aparece; agir, não.
    await expect(aba.getByText(MENSAGEM_DO_COLEGA)).toBeVisible();
    await expect(aba.getByText(/^Só leitura: validar a entrega, responder e avaliar ficam com quem abriu a OS/)).toBeVisible();
    await expect(aba.getByRole('button', { name: 'Confirmar entrega da obra' })).toHaveCount(0);
    await expect(aba.getByRole('textbox', { name: 'Mensagem para a equipe' })).toHaveCount(0);
    await expect(aba.getByRole('button', { name: 'Enviar mensagem' })).toHaveCount(0);

    // O que a página só leitura recebeu: 200, só leitura, nenhuma chave. (Uma ou duas
    // leituras: no `vite dev` o StrictMode roda o efeito duas vezes.)
    const leitura = respostas.filter(r => r.url.searchParams.get('acompanhar') === OS_DO_COLEGA);
    expect(leitura.length).toBeGreaterThan(0);
    for (const r of leitura) {
      expect(r.status).toBe(200);
      const corpo = await r.corpo;
      expect(JSON.parse(corpo).somenteLeitura).toBe(true);
      expect(corpo).not.toContain('trk_');
      expect(corpo).not.toContain('aval_');
    }
    // Nenhuma aba pediu o acompanhamento pela chave do colega.
    expect(respostas.some(r => r.url.searchParams.has('tracking'))).toBe(false);
    // E a lista do Início não trouxe a chave dele.
    const listas = await Promise.all(respostas.filter(r => !r.url.search || r.url.searchParams.has('since')).map(r => r.corpo));
    expect(listas.length).toBeGreaterThan(0);
    for (const lista of listas) expect(lista).not.toContain(CHAVE_DO_COLEGA);
  });

  test.describe('em 390 px (lista em cartões)', () => {
    // O celular é o outro caminho até os mesmos botões: os cartões têm os próprios, e
    // foi por eles que o 1366 não passava (ressalva R2 do auditor).
    test.use({ viewport: { width: 390, height: 844 } });

    test('a OS dele abre com a chave; a do colega, só leitura e sem a chave', async ({ page }) => {
      const respostas = gravarRespostas(page.context());
      await loginWithPassword(page, usuarioEmail, password);
      // O cabeçalho da tabela não está na tela: o que se clica é o cartão.
      await expect(page.locator('tr[data-os]').first()).toBeVisible({ timeout: 20000 });
      await expect(page.locator('thead').first()).toBeHidden();

      const minha = await abrirPeloInicio(page, OS_MINHA, 'Validar a entrega');
      expect(new URL(minha.url()).searchParams.get('tracking')).toBe(CHAVE_MINHA);
      await expect(minha.getByRole('button', { name: 'Confirmar entrega da obra' })).toBeVisible();
      await expect(minha.getByRole('textbox', { name: 'Mensagem para a equipe' })).toBeVisible();
      await minha.close();

      const doColega = await abrirPeloInicio(page, OS_DO_COLEGA, 'Ver (só leitura)');
      const url = new URL(doColega.url());
      expect(url.searchParams.get('acompanhar')).toBe(OS_DO_COLEGA);
      expect(url.search).not.toContain('trk_');
      await expect(doColega.getByText(MENSAGEM_DO_COLEGA)).toBeVisible();
      await expect(doColega.getByText(/^Só leitura: validar a entrega, responder e avaliar ficam com quem abriu a OS/)).toBeVisible();
      await expect(doColega.getByRole('button', { name: 'Confirmar entrega da obra' })).toHaveCount(0);
      await expect(doColega.getByRole('textbox', { name: 'Mensagem para a equipe' })).toHaveCount(0);
      await expect(doColega.getByRole('button', { name: 'Enviar mensagem' })).toHaveCount(0);

      const leitura = respostas.filter(r => r.url.searchParams.get('acompanhar') === OS_DO_COLEGA);
      expect(leitura.length).toBeGreaterThan(0);
      for (const r of leitura) {
        expect(r.status).toBe(200);
        const corpo = await r.corpo;
        expect(JSON.parse(corpo).somenteLeitura).toBe(true);
        expect(corpo).not.toContain('trk_');
        expect(corpo).not.toContain('aval_');
      }
      // Só a OS dele foi pedida pela chave; a do colega, nunca.
      const pelaChave = respostas.filter(r => r.url.searchParams.has('tracking')).map(r => r.url.searchParams.get('tracking'));
      expect(pelaChave.length).toBeGreaterThan(0);
      expect(pelaChave.every(chave => chave === CHAVE_MINHA)).toBe(true);
      const listas = await Promise.all(respostas.filter(r => !r.url.search || r.url.searchParams.has('since')).map(r => r.corpo));
      expect(listas.length).toBeGreaterThan(0);
      for (const lista of listas) expect(lista).not.toContain(CHAVE_DO_COLEGA);
    });
  });

  test('a OS encerrada do colega: sem avaliar, e o link de avaliação não chega', async ({ page }) => {
    const respostas = gravarRespostas(page.context());
    await loginWithPassword(page, usuarioEmail, password);
    // Sem abas desde a F3.11: a encerrada está na mesma lista, no grupo "Encerradas".
    const aba = await abrirPeloInicio(page, OS_DO_COLEGA_ENCERRADA, 'Ver (só leitura)');

    await expect(aba.getByText(/^Só leitura:/)).toBeVisible();
    await expect(aba.getByRole('link', { name: 'Avaliar o serviço' })).toHaveCount(0);
    await expect(aba.getByRole('heading', { name: 'Avaliação do serviço' })).toHaveCount(0);

    const leitura = respostas.filter(r => r.url.searchParams.get('acompanhar') === OS_DO_COLEGA_ENCERRADA);
    expect(leitura.length).toBeGreaterThan(0);
    for (const r of leitura) {
      const corpo = await r.corpo;
      expect(corpo).not.toContain(AVALIACAO_DO_COLEGA);
      expect(corpo).not.toContain(CHAVE_ENCERRADA);
    }
  });

  test('sem login: vai para a entrada e volta para a mesma OS, só leitura', async ({ page }) => {
    // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
    await desligarNovidades(page);
    await page.goto(`/?acompanhar=${OS_DO_COLEGA}`);
    await page.getByLabel('E-mail institucional').fill(usuarioEmail);
    await page.getByLabel('Senha').fill(password);
    await page.getByRole('button', { name: /acessar o sistema/i }).click();

    await expect(page.getByRole('heading', { name: 'Acompanhamento de OS' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(`#${OS_DO_COLEGA}`)).toBeVisible();
    await expect(page.getByText(/^Só leitura:/)).toBeVisible();
    expect(new URL(page.url()).searchParams.get('acompanhar')).toBe(OS_DO_COLEGA);
  });

  test('ID fora do formato: não vira destino nem pedido ao servidor', async ({ page }) => {
    const respostas = gravarRespostas(page.context());
    // Sem login, com um "ID" que é caminho de subcoleção: a volta do login cai no Início.
    // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
    await desligarNovidades(page);
    await page.goto(`/?acompanhar=${encodeURIComponent(`${OS_DO_COLEGA}/contracts/contract-1`)}`);
    await page.getByLabel('E-mail institucional').fill(usuarioEmail);
    await page.getByLabel('Senha').fill(password);
    await page.getByRole('button', { name: /acessar o sistema/i }).click();
    await expect(page.getByRole('heading', { name: 'Minhas solicitações', level: 1 })).toBeVisible({ timeout: 20000 });

    // Já logado, aberto direto: "OS não encontrada", sem perguntar ao servidor.
    await page.goto('/?acompanhar=https%3A%2F%2Fexemplo.invalido');
    await expect(page.getByRole('heading', { name: 'OS não encontrada' })).toBeVisible({ timeout: 20000 });
    expect(respostas.some(r => r.url.searchParams.has('acompanhar'))).toBe(false);
  });

  test('OS fora do escopo ou inexistente: a mesma "OS não encontrada"', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    // OS-0001 existe no seed, mas é de PQL3 — fora da sede dele.
    for (const id of ['OS-0001', 'OS-999999']) {
      await page.goto(`/?acompanhar=${id}`);
      await expect(page.getByRole('heading', { name: 'OS não encontrada' })).toBeVisible({ timeout: 20000 });
      await expect(page.getByText('Ela não existe ou não está entre as OS que você pode acompanhar.')).toBeVisible();
    }
  });
});
