import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';
import { irPara, menuDoTopo } from './e2e/navegar';

/**
 * A TELA CATÁLOGO (F3.7, 12/2026): macroserviços e serviços na moldura nova, como no
 * protótipo aprovado (`.impeccable/prototipo/catalogo.html`).
 *
 * Cada passo confere o DOCUMENTO no Firestore, não só a tela: "criado" e "desativado"
 * apareceriam de qualquer jeito num aviso. O que se prende aqui:
 *  · criar e editar em modal, e editar não duplica (a lição das 83 sobrescritas);
 *  · editar devolve o código e os materiais sugeridos, que a tela não mostra;
 *  · desativar serviço é na hora, um pedido só no duplo clique, com "Desfazer";
 *  · desativar macroserviço pede confirmação, e cancelar não grava;
 *  · excluir o que tem OS é recusado pelo servidor, e a saída é desativar;
 *  · Admin e Gestor mexem igual (é o que `api/catalog.js` permite); Usuário não tem a tela.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const PREFIXO = 'E2E Catálogo';
const BASE = { id: 'e2e-catalogo-base', name: `${PREFIXO} Base` };
const S = {
  editar: { id: 'e2e-catalogo-vazamento', name: `${PREFIXO} Vazamento` },
  usado: { id: 'e2e-catalogo-usado', name: `${PREFIXO} Usado` },
  livre: { id: 'e2e-catalogo-livre', name: `${PREFIXO} Livre` },
};
const OS_USADA = 'OS-99971';

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento do catálogo.');
  }
  const nome = 'serv3-e2e-catalogo';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function limparTudo() {
  const firestore = db();
  for (const colecao of ['macroServices', 'serviceCatalog']) {
    const snap = await firestore.collection(colecao).get();
    await Promise.all(snap.docs.filter(d => String(d.data().name || '').startsWith(PREFIXO)).map(d => d.ref.delete()));
  }
  await firestore.recursiveDelete(firestore.collection('tickets').doc(OS_USADA));
}

async function semearTudo() {
  await limparTudo();
  const firestore = db();
  const agora = new Date();
  await firestore.collection('macroServices').doc(BASE.id).set({ ...BASE, code: 'E2EB', active: true, createdAt: agora, updatedAt: agora });
  await firestore
    .collection('serviceCatalog')
    .doc(S.editar.id)
    .set({ ...S.editar, code: 'E2E-COD', macroServiceId: BASE.id, suggestedMaterialIds: ['e2e-material'], active: true, createdAt: agora, updatedAt: agora });
  for (const s of [S.usado, S.livre]) {
    await firestore
      .collection('serviceCatalog')
      .doc(s.id)
      .set({ ...s, code: '', macroServiceId: BASE.id, suggestedMaterialIds: [], active: true, createdAt: agora, updatedAt: agora });
  }
  // Uma OS classificada no serviço "usado": é o que faz o servidor recusar a exclusão.
  await firestore.collection('tickets').doc(OS_USADA).set({
    id: OS_USADA,
    trackingToken: 'trk_os99971',
    subject: 'E2E Catálogo: OS classificada',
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
    macroServiceId: BASE.id,
    macroServiceName: BASE.name,
    serviceCatalogId: S.usado.id,
    serviceCatalogName: S.usado.name,
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    stageEnteredAt: agora,
    history: [{ id: `h-${OS_USADA}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
  });
}

const docDe = async (colecao: string, id: string) => (await db().collection(colecao).doc(id).get()).data();

/** Espera o servidor gravar e devolve o documento achado pelo nome (tem que ser um só). */
async function docPorNome(colecao: string, nome: string) {
  let achado: { id: string; [campo: string]: unknown } | null = null;
  await expect
    .poll(async () => {
      const snap = await db().collection(colecao).where('name', '==', nome).get();
      achado = snap.docs[0] ? { id: snap.docs[0].id, ...snap.docs[0].data() } : null;
      return snap.size;
    })
    .toBe(1);
  return achado!;
}

async function abrirCatalogo(page: Page, email: string) {
  await loginWithPassword(page, email, password);
  await irPara(page, 'Catálogo');
  await expect(page.getByRole('heading', { name: 'Catálogo técnico', exact: true, level: 1 })).toBeVisible();
  await expect(page.getByText('Carregando o catálogo…')).toHaveCount(0);
  await expect(menuDoTopo(page).getByRole('button', { name: 'Catálogo', exact: true })).toHaveAttribute('aria-current', 'page');
}

const linhaDoServico = (page: Page, id: string) => page.locator(`tr[data-item="serviceCatalog:${id}"]`);
const cabecaDoMacro = (page: Page, id: string) => page.locator(`th[data-item="macroServices:${id}"]`);

test.describe('Catálogo', () => {
  test.describe.configure({ timeout: 120_000 });
  test.beforeEach(semearTudo);
  test.afterAll(limparTudo);

  test('o Gestor cria macro e serviço, edita, desativa o serviço com Desfazer e o macro com confirmação', async ({ page }) => {
    await abrirCatalogo(page, managerEmail);
    const sufixo = Date.now().toString(36);
    const macroNome = `${PREFIXO} Família ${sufixo}`;
    const servNome = `${PREFIXO} Troca de rufo ${sufixo}`;
    const servNovoNome = `${PREFIXO} Troca de rufo e calha ${sufixo}`;

    // ── Criar macroserviço: modal, nome obrigatório, Enter salva ──────────────────
    await page.getByRole('button', { name: 'Novo macroserviço', exact: true }).click();
    const novoMacro = page.getByRole('dialog', { name: 'Novo macroserviço' });
    await expect(novoMacro.getByLabel('Nome')).toBeFocused();
    await novoMacro.getByRole('button', { name: 'Criar macroserviço' }).click();
    await expect(novoMacro.getByText('Informe o nome do macroserviço.')).toBeVisible();
    await expect(novoMacro.getByLabel('Nome')).toBeFocused();
    await novoMacro.getByLabel('Nome').fill(macroNome);
    await novoMacro.getByLabel('Nome').press('Enter');
    await expect(novoMacro).toHaveCount(0);
    await expect(page.getByText(`Macroserviço “${macroNome}” criado`)).toBeVisible();
    const macro = await docPorNome('macroServices', macroNome);
    expect(macro.active).toBe(true);
    await expect(cabecaDoMacro(page, macro.id)).toBeVisible();

    // ── Criar serviço pelo "Serviço aqui": o macro do grupo já vem escolhido ────────
    await cabecaDoMacro(page, macro.id).getByRole('button', { name: `Novo serviço em ${macroNome}` }).click();
    const novoServico = page.getByRole('dialog', { name: 'Novo serviço' });
    await expect(novoServico.getByLabel('Macroserviço')).toHaveValue(macro.id);
    await novoServico.getByLabel('Nome').fill(servNome);
    await novoServico.getByRole('button', { name: 'Criar serviço' }).click();
    await expect(novoServico).toHaveCount(0);
    await expect(page.getByText(`Serviço “${servNome}” criado em ${macroNome}`)).toBeVisible();
    const servico = await docPorNome('serviceCatalog', servNome);
    expect(servico.macroServiceId).toBe(macro.id);
    const linha = linhaDoServico(page, servico.id);
    await expect(linha).toBeVisible();

    // ── Editar: o modal nomeia o item; salvar renomeia o MESMO documento ────────────
    await linha.getByRole('button', { name: `Editar serviço ${servNome}` }).click();
    const editar = page.getByRole('dialog', { name: 'Editar serviço' });
    await expect(editar).toContainText(`Alterando "${servNome}"`);
    await editar.getByLabel('Nome').fill(servNovoNome);
    await editar.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(editar).toHaveCount(0);
    await expect(page.getByText('Alterações salvas')).toBeVisible();
    await expect.poll(async () => (await docDe('serviceCatalog', servico.id))?.name).toBe(servNovoNome);
    expect((await db().collection('serviceCatalog').where('name', '==', servNome).get()).size).toBe(0);

    // ── Desativar serviço: na hora, sem modal; o duplo clique manda UM pedido ──────
    const posts: string[] = [];
    page.on('request', r => {
      if (r.method() === 'POST' && r.url().includes('/api/catalog')) posts.push(r.url());
    });
    await linha.getByRole('button', { name: `Desativar serviço ${servNovoNome}` }).dblclick();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const desfazer = page.getByRole('button', { name: 'Desfazer', exact: true });
    await expect(desfazer).toBeFocused();
    await expect(page.getByText(`“${servNovoNome}” desativado · saiu dos seletores`)).toBeVisible();
    await expect.poll(async () => (await docDe('serviceCatalog', servico.id))?.active).toBe(false);
    expect(posts).toHaveLength(1);
    // Sem "Mostrar desativados", ele sai da lista.
    await expect(linha).toHaveCount(0);

    await desfazer.click();
    await expect.poll(async () => (await docDe('serviceCatalog', servico.id))?.active).toBe(true);
    await expect(page.getByText(`“${servNovoNome}” voltou aos seletores`)).toBeVisible();
    await expect(linha).toBeVisible();
    // O Desfazer devolve o serviço ao mesmo macro (código e materiais: no teste do Admin abaixo).
    expect((await docDe('serviceCatalog', servico.id))?.macroServiceId).toBe(macro.id);

    // ── Desativar macroserviço: pede confirmação; cancelar não grava ───────────────
    const desativarMacro = cabecaDoMacro(page, macro.id).getByRole('button', { name: `Desativar macroserviço ${macroNome}` });
    await desativarMacro.click();
    const confirmar = page.getByRole('dialog', { name: `Desativar “${macroNome}”?` });
    await expect(confirmar.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await expect(confirmar).toContainText('1 serviço ativo');
    await confirmar.getByRole('button', { name: 'Cancelar' }).click();
    await expect(confirmar).toHaveCount(0);
    expect((await docDe('macroServices', macro.id))?.active).toBe(true);

    await desativarMacro.click();
    await confirmar.getByRole('button', { name: 'Desativar', exact: true }).click();
    await expect(confirmar).toHaveCount(0);
    await expect.poll(async () => (await docDe('macroServices', macro.id))?.active).toBe(false);
    await expect(page.getByText(`“${macroNome}” desativado · ele e os serviços dele saíram dos seletores`)).toBeVisible();
    await expect(cabecaDoMacro(page, macro.id)).toHaveCount(0);

    // ── Mostrar desativados: o macro volta à lista e reativa sem confirmação ───────
    await page.getByRole('button', { name: /^Mostrar desativados/ }).click();
    await expect(cabecaDoMacro(page, macro.id)).toContainText('desativado');
    await cabecaDoMacro(page, macro.id).getByRole('button', { name: `Reativar macroserviço ${macroNome}` }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => (await docDe('macroServices', macro.id))?.active).toBe(true);
    await expect(cabecaDoMacro(page, macro.id).getByRole('button', { name: `Desativar macroserviço ${macroNome}` })).toBeFocused();
  });

  test('o Admin: editar guarda código e materiais; excluir o que tem OS é recusado e oferece desativar; o livre sai de vez', async ({
    page,
  }) => {
    await abrirCatalogo(page, adminEmail);

    // ── Busca no topo, inclusive desativados, com Ctrl K ───────────────────────────
    await page.keyboard.press('Control+k');
    const busca = page.getByRole('banner').getByRole('searchbox', { name: 'Buscar serviço ou macroserviço, inclusive desativados' });
    await expect(busca).toBeFocused();
    await busca.fill('catalogo vazamento');
    await expect(page.getByText('Buscando “catalogo vazamento”')).toBeVisible();
    await expect(linhaDoServico(page, S.editar.id)).toBeVisible();
    await expect(linhaDoServico(page, S.livre.id)).toHaveCount(0);

    // Sem resultado: os parecidos antes de "Criar".
    await busca.fill('Vazamentos no teto E2E');
    await expect(page.getByRole('heading', { name: 'Parecidos: confira antes de criar' })).toBeVisible();
    await expect(page.getByRole('button', { name: `Abrir ${S.editar.name}` })).toBeVisible();
    await page.getByRole('button', { name: 'Limpar busca', exact: true }).click();
    await expect(busca).toBeFocused();
    await expect(busca).toHaveValue('');

    // ── Editar devolve o código e os materiais sugeridos (escondidos na tela) ──────
    await linhaDoServico(page, S.editar.id).click();
    const editar = page.getByRole('dialog', { name: 'Editar serviço' });
    await editar.getByLabel('Nome').fill(`${S.editar.name} na pia`);
    await editar.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(editar).toHaveCount(0);
    await expect.poll(async () => (await docDe('serviceCatalog', S.editar.id))?.name).toBe(`${S.editar.name} na pia`);
    const editado = await docDe('serviceCatalog', S.editar.id);
    expect(editado?.code).toBe('E2E-COD');
    expect(editado?.suggestedMaterialIds).toEqual(['e2e-material']);
    expect(editado?.macroServiceId).toBe(BASE.id);
    expect(editado?.active).toBe(true);

    // ── Excluir o que tem OS: o servidor recusa e a saída é desativar ─────────────
    await linhaDoServico(page, S.usado.id).getByRole('button', { name: `Editar serviço ${S.usado.name}` }).click();
    await page.getByRole('dialog', { name: 'Editar serviço' }).getByRole('button', { name: 'Excluir' }).click();
    const excluir = page.getByRole('dialog', { name: `Excluir “${S.usado.name}” de vez?` });
    await expect(excluir.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await excluir.getByRole('button', { name: 'Excluir' }).click();
    await expect(excluir).toContainText('Não excluiu.');
    await expect(excluir).toContainText('já existem OS classificadas nele');
    const emVezDisso = excluir.getByRole('button', { name: 'Desativar em vez disso' });
    await expect(emVezDisso).toBeFocused();
    expect(await docDe('serviceCatalog', S.usado.id)).toBeTruthy();
    await emVezDisso.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => (await docDe('serviceCatalog', S.usado.id))?.active).toBe(false);
    await expect(page.getByRole('button', { name: 'Desfazer', exact: true })).toBeFocused();

    // ── Excluir o livre: sai do banco ─────────────────────────────────────────────
    await linhaDoServico(page, S.livre.id).getByRole('button', { name: `Editar serviço ${S.livre.name}` }).click();
    await page.getByRole('dialog', { name: 'Editar serviço' }).getByRole('button', { name: 'Excluir' }).click();
    await page.getByRole('dialog', { name: `Excluir “${S.livre.name}” de vez?` }).getByRole('button', { name: 'Excluir' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(`“${S.livre.name}” excluído`)).toBeVisible();
    await expect.poll(async () => await docDe('serviceCatalog', S.livre.id)).toBeUndefined();
    await expect(linhaDoServico(page, S.livre.id)).toHaveCount(0);
  });

  test('desativar → Desfazer e reativar o serviço de um macro desativado guardam código e materiais; os dois voltam', async ({
    page,
  }) => {
    await abrirCatalogo(page, adminEmail);
    const conferirServico = async () => {
      const s = await docDe('serviceCatalog', S.editar.id);
      expect(s?.code).toBe('E2E-COD');
      expect(s?.suggestedMaterialIds).toEqual(['e2e-material']);
      expect(s?.macroServiceId).toBe(BASE.id);
    };

    // ── Desativar → Desfazer num serviço COM código e materiais ────────────────────
    await page.getByRole('button', { name: `Desativar serviço ${S.editar.name}` }).click();
    await expect.poll(async () => (await docDe('serviceCatalog', S.editar.id))?.active).toBe(false);
    await conferirServico();
    await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
    await expect.poll(async () => (await docDe('serviceCatalog', S.editar.id))?.active).toBe(true);
    await conferirServico();

    // ── Macro e serviço desativados: reativar o serviço traz os dois de volta ──────
    await page.getByRole('button', { name: `Desativar serviço ${S.editar.name}` }).click();
    await expect.poll(async () => (await docDe('serviceCatalog', S.editar.id))?.active).toBe(false);
    await cabecaDoMacro(page, BASE.id).getByRole('button', { name: `Desativar macroserviço ${BASE.name}` }).click();
    await page.getByRole('dialog', { name: `Desativar “${BASE.name}”?` }).getByRole('button', { name: 'Desativar', exact: true }).click();
    await expect.poll(async () => (await docDe('macroServices', BASE.id))?.active).toBe(false);

    await page.getByRole('button', { name: /^Mostrar desativados/ }).click();
    await linhaDoServico(page, S.editar.id).getByRole('button', { name: `Reativar serviço ${S.editar.name}` }).click();
    await expect.poll(async () => (await docDe('serviceCatalog', S.editar.id))?.active).toBe(true);
    await expect.poll(async () => (await docDe('macroServices', BASE.id))?.active).toBe(true);
    await expect(page.getByText(`“${S.editar.name}” reativado · volta aos seletores`)).toBeVisible();
    expect((await docDe('macroServices', BASE.id))?.code).toBe('E2EB');
    await conferirServico();
  });

  /**
   * ⚠️ OUTRA AÇÃO DURANTE UMA GRAVAÇÃO NÃO É ENGOLIDA CALADA (auditor, F3.7). Antes, o
   * "Desfazer" sumia sem reativar nada e o "Desativar" de outro item não fazia nada.
   */
  test('durante uma gravação da lista, o Desfazer fica e pede para esperar, e outro Desativar não some calado', async ({ page }) => {
    await abrirCatalogo(page, managerEmail);
    let segurar = false;
    let soltar!: () => void;
    const portao = new Promise<void>(r => (soltar = r));
    await page.route('**/api/catalog', async route => {
      if (segurar && route.request().method() === 'POST') await portao;
      await route.continue();
    });

    // A desativado, com o Desfazer no aviso.
    await page.getByRole('button', { name: `Desativar serviço ${S.livre.name}` }).click();
    const desfazer = page.getByRole('button', { name: 'Desfazer', exact: true });
    await expect(desfazer).toBeVisible();
    await expect.poll(async () => (await docDe('serviceCatalog', S.livre.id))?.active).toBe(false);

    // B segurado no meio da gravação.
    segurar = true;
    await page.getByRole('button', { name: `Desativar serviço ${S.usado.name}` }).click();
    await expect(page.getByRole('button', { name: `Desativar serviço ${S.usado.name}` })).toHaveAttribute('aria-disabled', 'true');

    // O Desfazer de A: não some, e o aviso pede para esperar.
    await desfazer.click();
    await expect(desfazer).toBeVisible();
    await expect(page.getByText('Espere a gravação anterior terminar e tente de novo.')).toBeVisible();
    // Desativar C: também avisa, em vez de não fazer nada.
    await page.getByRole('button', { name: `Desativar serviço ${S.editar.name}` }).click();
    await expect(page.getByText('Espere a gravação anterior terminar e tente de novo.')).toBeVisible();

    segurar = false;
    soltar();
    await expect.poll(async () => (await docDe('serviceCatalog', S.usado.id))?.active).toBe(false);
    await expect(page.getByText(`“${S.usado.name}” desativado · saiu dos seletores`)).toBeVisible();
    // Nada foi gravado por baixo: A continua desativado, C continua ativo.
    expect((await docDe('serviceCatalog', S.livre.id))?.active).toBe(false);
    expect((await docDe('serviceCatalog', S.editar.id))?.active).toBe(true);
  });

  /**
   * ⚠️ MONITOR LARGO (17/12): a 1850 px a lista parava em 960 px e deixava metade da tela
   * vazia. De 1600 px de largura útil para cima, os macroserviços se dividem em duas
   * colunas (cada uma é uma tabela, a 1ª lida inteira antes da 2ª); no notebook, uma só.
   */
  test('a 1920 px os macroserviços vão em duas colunas, sem rolagem lateral; a 1366 px, uma', async ({ page }) => {
    const agora = new Date();
    await db().collection('macroServices').doc('e2e-catalogo-segundo').set({ id: 'e2e-catalogo-segundo', name: `${PREFIXO} Segundo`, code: '', active: true, createdAt: agora, updatedAt: agora });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await abrirCatalogo(page, adminEmail);
    const tabelas = page.locator('table:has(th[data-item^="macroServices:"])');
    await expect(tabelas).toHaveCount(2);
    const [a, b] = await Promise.all([tabelas.nth(0).boundingBox(), tabelas.nth(1).boundingBox()]);
    expect(b!.x).toBeGreaterThan(a!.x + a!.width - 1);
    expect(Math.abs(b!.y - a!.y)).toBeLessThan(2);
    const semRolagemLateral = () =>
      page.evaluate(() => [document.documentElement, ...document.querySelectorAll<HTMLElement>('div.overflow-auto')].every(el => el.scrollWidth <= el.clientWidth));
    expect(await semRolagemLateral()).toBe(true);
    // Cada linha continua curta: o Editar fica perto do nome, dentro da metade dele.
    const editar = cabecaDoMacro(page, BASE.id).getByRole('button', { name: `Editar macroserviço ${BASE.name}` });
    const tabelaDoBase = page.locator(`table:has(th[data-item="macroServices:${BASE.id}"])`);
    const [botao, metade] = await Promise.all([editar.boundingBox(), tabelaDoBase.boundingBox()]);
    expect(botao!.x + botao!.width).toBeLessThanOrEqual(metade!.x + metade!.width);
    expect(metade!.width).toBeLessThanOrEqual(960);

    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(tabelas).toHaveCount(1);
    await expect(cabecaDoMacro(page, BASE.id)).toBeVisible();
    expect(await semRolagemLateral()).toBe(true);
  });

  test('o Usuário não tem o Catálogo, nem pelo menu nem pela URL', async ({ page }) => {
    await loginWithPassword(page, usuarioEmail, password);
    await expect(menuDoTopo(page)).toBeVisible({ timeout: 20000 });
    await expect(menuDoTopo(page).getByRole('button', { name: 'Catálogo', exact: true })).toHaveCount(0);
    await page.goto('/?view=catalogo');
    // Espera a tela do papel montar antes de conferir a ausência (senão passaria vazio).
    await expect(menuDoTopo(page)).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Catálogo técnico' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Novo serviço', exact: true })).toHaveCount(0);
  });
});
