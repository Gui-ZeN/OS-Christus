import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';
import { botaoDaConta, irPara, menuDoTopo } from './e2e/navegar';

/**
 * CONFIGURAÇÕES NA MOLDURA (F3.8): abas por papel, Território pelo protótipo aprovado
 * (`.impeccable/prototipo/territorio.html`), Auditoria como aba só do Admin, "Quem
 * autoriza" em Comunicação, Catálogo fora.
 *
 * O que se prende aqui, conferindo o DOCUMENTO no Firestore quando há gravação:
 *  · o Admin tem as seis abas, na ordem, e nenhuma é o Catálogo; o Gestor tem só Território;
 *  · o Gestor cria região e cria sede (só em região que tem inteira, adendo A10), e não
 *    tem "Editar" em lugar nenhum; sem região inteira, "Nova sede" fica travada;
 *  · o Admin edita a sede no modal, e editar não duplica nem reativa;
 *  · a rota antiga `audit-logs` abre a aba Auditoria, só para o Admin, e ela saiu das
 *    "Telas antigas"; os filtros dela são de múltipla escolha;
 *  · em Acessos, o cadastro antigo (sem `regioesInteiras`) aparece como o servidor o lê
 *    hoje, e desmarcar a última sede de uma região pede confirmação (adendo A12).
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const GESTOR_DOC = 'user-gestor-e2e';
const PREFIXO = 'E2E Config';
const SEDE_DO_ADMIN = { id: 'e2e-config-sede', code: 'E2ECFG', name: `${PREFIXO} Sede`, regionId: 'regiao-sul', aliases: ['E2E APELIDO'] };

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere os documentos.');
  }
  const nome = 'serv3-e2e-configuracoes';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function limpar() {
  const firestore = db();
  for (const colecao of ['regions', 'sites']) {
    const snap = await firestore.collection(colecao).get();
    await Promise.all(snap.docs.filter(d => String(d.data().name || '').startsWith(PREFIXO)).map(d => d.ref.delete()));
  }
  await restaurarGestor();
}

/** O Gestor E2E volta ao cadastro do seed (Universidade só pela PQL3, sem o campo novo). */
async function restaurarGestor() {
  await db()
    .collection('users')
    .doc(GESTOR_DOC)
    .set({ regionIds: ['universidade'], siteIds: ['pql3'], regioesInteiras: FieldValue.delete() }, { merge: true });
}

async function porNome(colecao: string, nome: string) {
  let achado: Record<string, unknown> | null = null;
  await expect
    .poll(async () => {
      const snap = await db().collection(colecao).where('name', '==', nome).get();
      achado = snap.docs[0] ? { id: snap.docs[0].id, ...snap.docs[0].data() } : null;
      return snap.size;
    })
    .toBe(1);
  return achado!;
}

const abas = (page: Page) => page.getByRole('navigation', { name: 'Seções de Configurações' }).getByRole('button');
const aba = (page: Page, nome: string) => page.getByRole('navigation', { name: 'Seções de Configurações' }).getByRole('button', { name: nome, exact: true });

async function abrirConfiguracoes(page: Page, email: string) {
  await loginWithPassword(page, email, password);
  await irPara(page, 'Configurações');
  await expect(page.getByRole('heading', { name: 'Configurações', exact: true, level: 1 })).toBeVisible();
  await expect(menuDoTopo(page).getByRole('button', { name: 'Configurações', exact: true })).toHaveAttribute('aria-current', 'page');
}

async function irParaTerritorio(page: Page) {
  await aba(page, 'Território').click();
  await expect(aba(page, 'Território')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Carregando regiões e sedes…')).toHaveCount(0);
  await expect(page.locator('th[data-regiao="universidade"]')).toBeVisible();
}

test.describe('Configurações (F3.8)', () => {
  test.beforeAll(limpar);
  test.afterAll(limpar);
  // Um teste mexe no cadastro do Gestor; os seguintes (e os outros specs) contam com o do seed.
  test.afterEach(restaurarGestor);

  test('o Admin tem as seis abas, na ordem, sem o Catálogo, e a tela está na moldura do topo', async ({ page }) => {
    await abrirConfiguracoes(page, adminEmail);
    await expect(abas(page)).toHaveText(['Acessos', 'Território', 'Comunicação', 'Prioridades', 'Integrações', 'Auditoria']);
    await expect(aba(page, 'Acessos')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: /^Catálogo técnico$/ })).toHaveCount(0);
    await expect(page.locator('aside')).toHaveCount(0);

    // "Quem autoriza" mora em Comunicação.
    await aba(page, 'Comunicação').click();
    await expect(page.getByRole('heading', { name: 'Quem pode autorizar por e-mail' })).toBeVisible();
    await expect(page.getByLabel('E-mail de quem autoriza')).toBeEnabled();
  });

  test('o Gestor só tem Território: sem Editar, sem Comunicação, sem Auditoria; sem região inteira, não cria sede', async ({ page }) => {
    await abrirConfiguracoes(page, managerEmail);
    await expect(abas(page)).toHaveText(['Território']);
    await expect(aba(page, 'Território')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('th[data-regiao="universidade"]')).toBeVisible();
    await expect(page.getByText('Editar e excluir é do Admin')).toBeVisible();

    const main = page.locator('main');
    await expect(main.getByRole('button', { name: /^Editar/ })).toHaveCount(0);
    await expect(main.getByText('Quem pode autorizar por e-mail')).toHaveCount(0);
    // O seed dá ao Gestor a Universidade só pela PQL3: nenhuma região inteira (adendo A10).
    await expect(main.getByRole('button', { name: 'Nova sede', exact: true })).toBeDisabled();
    await expect(main.getByRole('button', { name: /^Nova sede em / })).toHaveCount(0);

    // Região ele cria: nasce Colégio (sem campo Operação) e sem "Editar região" para ele.
    const nome = `${PREFIXO} Região do Gestor`;
    await main.getByRole('button', { name: 'Nova região', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Nova região' });
    await expect(modal).toBeVisible();
    await expect(modal.getByText('Depois de criada, mudar nome, código é com o Admin.')).toBeVisible();
    await modal.getByLabel('Código').fill('e2ecg');
    await modal.getByLabel('Nome').fill(nome);
    await modal.getByRole('button', { name: 'Criar região' }).click();
    await expect(modal).toHaveCount(0);
    const regiao = await porNome('regions', nome);
    expect(regiao).toMatchObject({ code: 'E2ECG', group: 'operacao', active: true });
    await expect(page.locator(`th[data-regiao="${regiao.id}"]`)).toContainText(nome);
    await expect(main.getByRole('button', { name: /^Editar/ })).toHaveCount(0);
  });

  test('o Gestor com a região inteira cria sede nela; o código é obrigatório', async ({ page }) => {
    // Cadastro antigo sem sede marcada = Universidade inteira (a semântica de antes do campo novo).
    await db().collection('users').doc(GESTOR_DOC).set({ regionIds: ['universidade'], siteIds: [] }, { merge: true });
    await abrirConfiguracoes(page, managerEmail);
    const main = page.locator('main');
    await expect(main.getByRole('button', { name: 'Nova sede em Universidade' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Nova sede em Região Sul' })).toHaveCount(0);

    await main.getByRole('button', { name: 'Nova sede em Universidade' }).click();
    const modal = page.getByRole('dialog', { name: 'Nova sede' });
    await expect(modal.getByLabel('Região', { exact: true })).toHaveValue('universidade');
    await expect(modal.getByText('Você vê esta sede:')).toBeVisible();
    const nome = `${PREFIXO} Sede do Gestor`;
    await modal.getByLabel('Nome').fill(nome);
    await modal.getByRole('button', { name: 'Criar sede' }).click();
    await expect(modal.getByText('Informe o código: é o que vem entre colchetes no assunto do e-mail.')).toBeVisible();
    await expect(modal.getByLabel('Código')).toBeFocused();

    await modal.getByLabel('Código').fill('e2eges');
    await modal.getByLabel(/^Apelidos no assunto do e-mail/).fill('E2E GES');
    await modal.getByLabel(/^Apelidos no assunto do e-mail/).press('Enter');
    await expect(modal.getByRole('button', { name: 'Tirar o apelido E2E GES' })).toBeVisible();
    await modal.getByRole('button', { name: 'Criar sede' }).click();
    await expect(modal).toHaveCount(0);

    const sede = await porNome('sites', nome);
    expect(sede).toMatchObject({ code: 'E2EGES', regionId: 'universidade', aliases: ['E2E GES'], active: true });
    const linha = page.locator(`tr[data-sede="${sede.id}"]`);
    await expect(linha).toBeVisible();
    await expect(linha.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Sede E2EGES criada em Universidade' })).toBeVisible();
  });

  test('o Admin edita a sede no modal: o mesmo documento, sem reativar nem duplicar', async ({ page }) => {
    const agora = new Date();
    await db().collection('sites').doc(SEDE_DO_ADMIN.id).set({ ...SEDE_DO_ADMIN, active: true, createdAt: agora, updatedAt: agora });
    await abrirConfiguracoes(page, adminEmail);
    await irParaTerritorio(page);

    await page.getByRole('button', { name: `Editar a sede ${SEDE_DO_ADMIN.code}` }).click();
    const modal = page.getByRole('dialog', { name: 'Editar sede' });
    await expect(modal.getByText(`Alterando ${SEDE_DO_ADMIN.code} · ${SEDE_DO_ADMIN.name}`)).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Excluir sede' })).toBeVisible();
    const novoNome = `${PREFIXO} Sede Renomeada`;
    await modal.getByLabel('Nome').fill(novoNome);
    // Trocar a região mostra quem ganha e quem perde, antes de salvar.
    await modal.getByLabel('Região', { exact: true }).selectOption('universidade');
    await expect(modal.getByRole('heading', { name: 'Trocar a região muda quem vê as OS desta sede' })).toBeVisible();
    await modal.getByLabel('Região', { exact: true }).selectOption('regiao-sul');
    await modal.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(modal).toHaveCount(0);

    await expect
      .poll(async () => (await db().collection('sites').doc(SEDE_DO_ADMIN.id).get()).data()?.name)
      .toBe(novoNome);
    const doc = (await db().collection('sites').doc(SEDE_DO_ADMIN.id).get()).data();
    expect(doc).toMatchObject({ code: SEDE_DO_ADMIN.code, regionId: 'regiao-sul', aliases: SEDE_DO_ADMIN.aliases, active: true });
    const iguais = await db().collection('sites').where('code', '==', SEDE_DO_ADMIN.code).get();
    expect(iguais.size).toBe(1);
  });

  test('Auditoria: a rota antiga abre a aba, só do Admin, e os filtros são de múltipla escolha', async ({ page }) => {
    await loginWithPassword(page, adminEmail, password);
    // Não está no menu do topo nem no da conta (as "Telas antigas" saíram na virada, F3.12).
    await irPara(page, 'Configurações');
    await expect(menuDoTopo(page).getByRole('button', { name: 'Auditoria' })).toHaveCount(0);
    await botaoDaConta(page).click();
    await expect(page.getByRole('group', { name: 'Conta' }).getByRole('button', { name: /Auditoria/ })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto('/?view=audit-logs');
    await expect(aba(page, 'Auditoria')).toHaveAttribute('aria-current', 'page', { timeout: 20000 });
    await expect(menuDoTopo(page).getByRole('button', { name: 'Configurações', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('Carregando a auditoria…')).toHaveCount(0);

    const total = page.getByRole('toolbar', { name: 'Filtrar a auditoria' }).getByText(/^\d+( de \d+)? registros?$/);
    await expect(total).toHaveText(/^\d+ registros?$/);
    const placa = page.getByRole('button', { name: /^Categoria/ });
    await placa.click();
    const grupo = page.getByRole('group', { name: 'Filtrar por categoria' });
    await grupo.getByRole('checkbox', { name: /Cadastro/ }).check();
    await grupo.getByRole('checkbox', { name: /Status/ }).check();
    await expect(grupo.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await expect(placa).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(grupo).toHaveCount(0);
    await expect(placa).toBeFocused();
    await expect(total).toHaveText(/^\d+ de \d+ registros?$/);
  });

  test('o Gestor que chega pela rota da Auditoria não a vê', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await page.goto('/?view=audit-logs');
    await expect(menuDoTopo(page)).toBeVisible({ timeout: 20000 });
    await expect(aba(page, 'Auditoria')).toHaveCount(0);
    await expect(page.getByRole('toolbar', { name: 'Filtrar a auditoria' })).toHaveCount(0);
  });

  test('Acessos: marca que não existe no catálogo aparece, trava o salvar e sai pela mão do Admin', async ({ page }) => {
    await db().collection('users').doc(GESTOR_DOC).set({ siteIds: ['pql3', 'e2e-sede-fantasma'] }, { merge: true });
    await abrirConfiguracoes(page, adminEmail);
    await expect(page.getByText('Carregando usuários…')).toHaveCount(0);
    await page.locator('tr[data-usuario="user-gestor-e2e"]').getByRole('button', { name: 'Editar Gestor E2E' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar usuário' });
    const soltas = modal.getByRole('group', { name: 'Marcas que não existem no catálogo' });
    await expect(soltas).toContainText('e2e-sede-fantasma (sede que não existe mais no catálogo)');

    // Salvar com a marca: o servidor recusa e nada muda no documento.
    await modal.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(modal.getByRole('alert')).toContainText('Não salvou.');
    await expect(modal.getByRole('alert')).toContainText('e2e-sede-fantasma');
    expect((await db().collection('users').doc(GESTOR_DOC).get()).data()?.siteIds).toEqual(['pql3', 'e2e-sede-fantasma']);

    // Tirar e salvar: a fantasma sai, a PQL3 fica, e a Universidade NÃO vira inteira.
    await soltas.getByRole('button', { name: 'Tirar e2e-sede-fantasma do cadastro' }).click();
    await expect(soltas).toHaveCount(0);
    await modal.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => (await db().collection('users').doc(GESTOR_DOC).get()).data()?.siteIds).toEqual(['pql3']);
    const doc = (await db().collection('users').doc(GESTOR_DOC).get()).data();
    expect(doc?.regionIds).toEqual(['universidade']);
    expect(doc?.regioesInteiras).toEqual([]);
  });

  /**
   * ⚠️ MARCA PELO CÓDIGO NÃO É "NÃO EXISTE" (auditor, F3.8): o servidor casa a marca por id,
   * código ou nome. A tela casava só por id, listava a região como fantasma e oferecia um
   * "Tirar" que a tiraria do cadastro.
   */
  test('Acessos: região gravada pelo código aparece marcada, inteira, e não como "não existe"', async ({ page }) => {
    await db().collection('users').doc(GESTOR_DOC).set({ regionIds: ['UNI'], siteIds: [] }, { merge: true });
    await abrirConfiguracoes(page, adminEmail);
    await expect(page.getByText('Carregando usuários…')).toHaveCount(0);
    const linha = page.locator('tr[data-usuario="user-gestor-e2e"]');
    await expect(linha).toContainText('UNI inteira');
    await expect(linha).not.toContainText('não existe');
    await linha.getByRole('button', { name: 'Editar Gestor E2E' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar usuário' });
    await expect(modal.getByRole('radiogroup', { name: 'Como vale Universidade' }).getByRole('radio', { name: /^Região inteira/ })).toBeChecked();
    await expect(modal.getByRole('group', { name: 'Marcas que não existem no catálogo' })).toHaveCount(0);
    await modal.getByRole('button', { name: 'Cancelar' }).click();
  });

  test('a recusa do servidor ao Gestor aparece com a frase dele', async ({ page }) => {
    await db().collection('users').doc(GESTOR_DOC).set({ regionIds: ['universidade'], siteIds: [] }, { merge: true });
    await abrirConfiguracoes(page, managerEmail);
    await page.locator('main').getByRole('button', { name: 'Nova sede em Universidade' }).click();
    const modal = page.getByRole('dialog', { name: 'Nova sede' });
    // O cadastro muda depois do login: a tela ainda acha que ele tem a região inteira.
    await db().collection('users').doc(GESTOR_DOC).set({ siteIds: ['pql3'] }, { merge: true });
    await modal.getByLabel('Código').fill('e2erec');
    await modal.getByLabel('Nome').fill(`${PREFIXO} Sede Recusada`);
    await modal.getByRole('button', { name: 'Criar sede' }).click();
    await expect(modal.getByRole('alert')).toContainText('O Gestor só cria sede numa região que ele tem inteira no cadastro. Peça ao Admin.');
    expect((await db().collection('sites').where('code', '==', 'E2EREC').get()).size).toBe(0);
  });

  test('Acessos: o cadastro antigo aparece como o servidor o lê, e a última sede pede confirmação', async ({ page }) => {
    await abrirConfiguracoes(page, adminEmail);
    await expect(page.getByText('Carregando usuários…')).toHaveCount(0);
    const linha = page.locator('tr[data-usuario="user-gestor-e2e"]');
    // Seed: Universidade com a PQL3 marcada e sem o campo novo = só a PQL3.
    await expect(linha).toContainText('UNI: PQL3');
    await linha.getByRole('button', { name: 'Editar Gestor E2E' }).click();

    const modal = page.getByRole('dialog', { name: 'Editar usuário' });
    const modo = modal.getByRole('radiogroup', { name: 'Como vale Universidade' });
    await expect(modo.getByRole('radio', { name: /^Só: PQL3/ })).toBeChecked();
    await expect(modo.getByRole('radio', { name: /^Região inteira/ })).not.toBeChecked();

    await modal.getByRole('button', { name: 'PQL3', exact: true }).click();
    const confirma = page.getByRole('dialog', { name: 'Desmarcar PQL3?' });
    await expect(confirma).toBeVisible();
    await expect(confirma.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await confirma.getByRole('button', { name: 'Cancelar' }).click();
    await expect(confirma).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'PQL3', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // "Região inteira" pela confirmação: a PQL3 sai (inteira já a inclui).
    await modal.getByRole('button', { name: 'PQL3', exact: true }).click();
    await page.getByRole('dialog', { name: 'Desmarcar PQL3?' }).getByRole('button', { name: 'Região inteira' }).click();
    await expect(modo.getByRole('radio', { name: /^Região inteira/ })).toBeChecked();
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await expect(modal).toHaveCount(0);
  });

  /**
   * SEDES COM O MESMO CÓDIGO SÃO UM LUGAR SÓ (a BN, decisão do dono de 15/12): o servidor
   * fecha o cadastro por código ao gravar. Marcar uma na tela marca as duas, e a região da
   * outra metade entra "só por sedes" — senão o cadastro voltaria diferente do que se viu.
   */
  test('Acessos: marcar uma sede de código compartilhado marca as duas', async ({ page }) => {
    const agora = new Date();
    const sitesRef = db().collection('sites');
    await sitesRef.doc('e2e-bn-col').set({ id: 'e2e-bn-col', code: 'E2EBN', name: `${PREFIXO} BN Colégio`, regionId: 'regiao-sul', aliases: [], active: true, createdAt: agora, updatedAt: agora });
    await sitesRef.doc('e2e-bn-uni').set({ id: 'e2e-bn-uni', code: 'E2EBN', name: `${PREFIXO} BN Universidade`, regionId: 'universidade', aliases: [], active: true, createdAt: agora, updatedAt: agora });
    try {
      await abrirConfiguracoes(page, adminEmail);
      await expect(page.getByText('Carregando usuários…')).toHaveCount(0);
      await page.locator('tr[data-usuario="user-gestor-e2e"]').getByRole('button', { name: 'Editar Gestor E2E' }).click();
      const modal = page.getByRole('dialog', { name: 'Editar usuário' });
      await expect(modal.getByRole('radiogroup', { name: 'Como vale Região Sul' })).toHaveCount(0);

      // Na Universidade só a metade dela aparece; marcada, a do Colégio surge marcada na Região Sul.
      await expect(modal.getByRole('button', { name: 'E2EBN', exact: true })).toHaveCount(1);
      await modal.getByTitle(`${PREFIXO} BN Universidade`).click();
      await expect(modal.getByTitle(`${PREFIXO} BN Universidade`)).toHaveAttribute('aria-pressed', 'true');
      await expect(modal.getByTitle(`${PREFIXO} BN Colégio`)).toHaveAttribute('aria-pressed', 'true');
      const sul = modal.getByRole('radiogroup', { name: 'Como vale Região Sul' });
      await expect(sul.getByRole('radio', { name: /^Só: E2EBN/ })).toBeChecked();
      await expect(modal.getByRole('radiogroup', { name: 'Como vale Universidade' }).getByRole('radio', { name: /^Só: PQL3, E2EBN|^Só: E2EBN, PQL3/ })).toBeChecked();

      await modal.getByRole('button', { name: 'Salvar alterações' }).click();
      await expect(modal).toHaveCount(0);
      await expect
        .poll(async () => ((await db().collection('users').doc(GESTOR_DOC).get()).data()?.siteIds || []).slice().sort())
        .toEqual(['e2e-bn-col', 'e2e-bn-uni', 'pql3']);
    } finally {
      await sitesRef.doc('e2e-bn-col').delete();
      await sitesRef.doc('e2e-bn-uni').delete();
    }
  });
});
