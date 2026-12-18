import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { abrirNaGestao } from './e2e/gestaoNova';
import { loginWithPassword } from './e2e/login';

/**
 * "TROCAR ETAPA" DA GESTÃO PELA AÇÃO DO SERVIDOR (F2.0b, 03/12/2026) — as duas ressalvas
 * do auditor.
 *
 * 1. O servidor exige classificação válida em TODO destino de Orçamento em diante, e o
 *    modal só oferecia o campo para quem saía do Parecer Técnico: Nova OS → Em orçamento
 *    era recusada ("Classifique o serviço") sem ter onde classificar.
 * 2. Resposta perdida + motivo editado = mesma chave com outro pedido (`chave-em-uso`). A
 *    etapa JÁ tinha mudado, com o 1º motivo, e a tela dizia "a etapa não mudou".
 *
 * O teste confere o DOCUMENTO, não só a tela.
 *
 * F3.12 (g1): era o modal da Gestão antiga (um select de etapa); agora é o "Trocar etapa" do
 * painel da Gestão (`ModalTrocarEtapa`, destinos em botões). A ação e as duas garantias são
 * as mesmas. O 1º caso também cobre o "liberar para orçamento" da Caixa
 * (`inbox-stage-change`, caso 1): Em análise → Em orçamento grava "Aguardando Orçamento".
 */
const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const MACRO = { id: 'macro-gestao-e2e', name: 'Macro Gestão E2E' };
const SERVICO = { id: 'serv-gestao-e2e', name: 'Serviço Gestão E2E', macroServiceId: MACRO.id };
const SEM_CLASSIFICACAO = { id: 'OS-99511', subject: 'E2E Gestão: Nova OS sem classificação' };
const CHAVE_USADA = { id: 'OS-99512', subject: 'E2E Gestão: resposta perdida na troca' };
// Os assuntos decidem o palpite: "corredor" é forte (vem marcado); o outro não diz lugar nenhum.
const SEM_LOCAL = { id: 'OS-99513', subject: 'E2E Gestão: goteira no corredor' };
const SEM_NADA = { id: 'OS-99514', subject: 'E2E Gestão: sem classificação e sem lugar' };
const CLASSIFICADA = {
  macroServiceId: MACRO.id,
  macroServiceName: MACRO.name,
  serviceCatalogId: SERVICO.id,
  serviceCatalogName: SERVICO.name,
};
const COM_LOCAL = { ambientes: ['recepcao'], andar: 'terreo' };

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-gestao-trocar-etapa';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

const lerOs = async (id: string) => (await db().collection('tickets').doc(id).get()).data() || {};

async function semearOs(os: { id: string; subject: string }, extra: Record<string, unknown>) {
  const agora = new Date();
  const ref = db().collection('tickets').doc(os.id);
  await db().recursiveDelete(ref);
  await ref.set({
    id: os.id,
    trackingToken: `trk_${os.id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject: os.subject,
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
    assignedTeam: '',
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
    history: [{ id: `h-${os.id}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    ...extra,
  });
}

/** As ações que a tela mandou. */
function acoesPedidas(page: Page) {
  const acoes: Array<{ acao: string; dados: Record<string, unknown> }> = [];
  page.on('request', r => {
    const url = new URL(r.url());
    if (url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao' && r.method() === 'POST') acoes.push(JSON.parse(r.postData() || '{}'));
  });
  return acoes;
}

/**
 * Abre a OS na Gestão e o modal "Trocar etapa" do painel. Os campos de classificação são
 * <label> que envolvem o controle: o nome acessível inclui a opção escolhida, por isso são
 * pegos por prefixo.
 */
async function abrirTrocaDeEtapa(page: Page, osId: string) {
  await loginWithPassword(page, loginEmail, loginPassword);
  const painel = await abrirNaGestao(page, osId);
  await painel.getByRole('button', { name: 'Trocar etapa', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
  await expect(dialogo).toBeVisible();
  return dialogo;
}

test.describe('Trocar etapa na Gestão', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await db().collection('macroServices').doc(MACRO.id).set({ name: MACRO.name, active: true });
    await db().collection('serviceCatalog').doc(SERVICO.id).set({ name: SERVICO.name, macroServiceId: MACRO.id, active: true });
    // Nenhum e-mail sai daqui: o teste é sobre a etapa.
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    for (const os of [SEM_CLASSIFICACAO, CHAVE_USADA, SEM_LOCAL, SEM_NADA]) await db().recursiveDelete(db().collection('tickets').doc(os.id));
    await db().collection('macroServices').doc(MACRO.id).delete();
    await db().collection('serviceCatalog').doc(SERVICO.id).delete();
  });

  // ⚠️ Era de Nova OS até a F3.5: desde a guarda G, de Nova OS só se sai pelo Triar (ação
  // `aceitar`) ou cancelando, e a `trocar-etapa` recusa com `use-aceitar`. O que o teste guarda
  // (classificar e trocar numa ação só) vale igual saindo de Em análise.
  test('Em análise sem classificação → Em orçamento: classifica no modal e grava as duas numa ação só', async ({ page }) => {
    await semearOs(SEM_CLASSIFICACAO, { status: 'Aguardando Parecer Técnico', ...COM_LOCAL });
    const patches: unknown[] = [];
    const acoes: Array<Record<string, unknown>> = [];
    page.on('request', r => {
      const url = new URL(r.url());
      if (url.pathname !== '/api/tickets') return;
      if (r.method() === 'PATCH') patches.push(r.postData());
      if (r.method() === 'POST' && url.searchParams.get('route') === 'acao') acoes.push(JSON.parse(r.postData() || '{}'));
    });

    const dialogo = await abrirTrocaDeEtapa(page, SEM_CLASSIFICACAO.id);
    // Avançar não pede motivo (F2.1e); o "…" diz que este destino ainda pede algo.
    await dialogo.getByRole('button', { name: 'Avançar · Em orçamento…' }).click();

    // O campo aparece PORQUE o destino exige — e sem ele nada é gravado.
    // Em análise sem classificação a OS está travada, e a frase é a da trava.
    await expect(dialogo.getByText('Falta classificar o serviço.', { exact: true })).toBeVisible();
    const salvar = dialogo.getByRole('button', { name: 'Mover para Em orçamento', exact: true });
    await salvar.click();
    await expect(dialogo.getByRole('alert')).toContainText('Classifique o serviço');
    await page.waitForTimeout(300);
    expect(acoes).toEqual([]);

    await dialogo.getByLabel(/^Macroserviço/).selectOption(MACRO.id);
    await dialogo.getByLabel(/^Serviço/).selectOption(SERVICO.id);
    await salvar.click();
    await expect(dialogo).toHaveCount(0);

    await expect.poll(async () => (await lerOs(SEM_CLASSIFICACAO.id)).status, { timeout: 15000 }).toBe('Aguardando Orçamento');
    const os = await lerOs(SEM_CLASSIFICACAO.id);
    // Os nomes vêm do CATÁLOGO (o modal só manda os ids).
    expect(os).toMatchObject({
      macroServiceId: MACRO.id,
      macroServiceName: MACRO.name,
      serviceCatalogId: SERVICO.id,
      serviceCatalogName: SERVICO.name,
    });
    // Numa ação só: classificação e etapa no mesmo pedido, nenhum PATCH.
    expect(patches).toEqual([]);
    expect(acoes).toHaveLength(1);
    expect(acoes[0].dados).toMatchObject({
      etapa: 'Em orçamento',
      de: 'Em análise',
      classificacao: { macroServiceId: MACRO.id, serviceCatalogId: SERVICO.id },
    });
  });

  test('resposta perdida e motivo editado: a tela não diz que a etapa não mudou', async ({ page }) => {
    await semearOs(CHAVE_USADA, {
      status: 'Em andamento',
      macroServiceId: MACRO.id,
      macroServiceName: MACRO.name,
      serviceCatalogId: SERVICO.id,
      serviceCatalogName: SERVICO.name,
    });
    const primeiroMotivo = 'Cliente desistiu do serviço (1ª tentativa).';
    const segundoMotivo = 'Motivo editado depois da resposta perdida.';

    // A 1ª troca CHEGA ao servidor e grava; só a resposta se perde no caminho de volta.
    let cortadas = 0;
    await page.route(
      url => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao',
      async route => {
        if (cortadas > 0) return route.fallback();
        cortadas += 1;
        await route.fetch();
        await route.abort('failed');
      }
    );

    await abrirTrocaDeEtapa(page, CHAVE_USADA.id);
    // ⚠️ O diálogo é pego sem o nome: com a OS já Cancelada (o refresh depois da resposta
    // perdida), o mesmo modal passa a se chamar "Reabrir a OS".
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('button', { name: 'Cancelar OS…' }).click();
    const motivo = dialogo.getByPlaceholder('Uma linha basta');
    await motivo.fill(primeiroMotivo);
    await dialogo.getByRole('button', { name: 'Cancelar a OS', exact: true }).click();

    const alerta = dialogo.getByRole('alert');
    await expect(alerta).toContainText('pode ter sido gravada');
    await expect(alerta).not.toContainText(/a etapa não mudou/i);
    await expect.poll(async () => (await lerOs(CHAVE_USADA.id)).status, { timeout: 15000 }).toBe('Cancelada');

    // A pessoa edita o motivo e tenta de novo: mesma chave, outro pedido.
    await motivo.fill(segundoMotivo);
    await dialogo.getByRole('button', { name: 'Cancelar a OS', exact: true }).click();
    await expect(alerta).toContainText('Uma tentativa anterior já foi gravada');
    await expect(alerta).not.toContainText(/a etapa não mudou/i);

    // Gravou o 1º pedido, e só ele.
    const historico = JSON.stringify((await lerOs(CHAVE_USADA.id)).history || []);
    expect(historico).toContain(primeiroMotivo);
    expect(historico).not.toContain(segundoMotivo);
  });

  /*
   * O LOCAL NA TROCA (dono, 18/12): a OS que saiu de Nova OS antes do Triar (F3.5) não tem
   * Ambiente e Andar, e ganha ao avançar ou concluir. Os testes leem o documento.
   */
  test('sem local: avançar pede Ambiente e Andar, e grava a etapa e o local numa ação só', async ({ page }) => {
    await semearOs(SEM_LOCAL, { status: 'Aguardando Orçamento', ...CLASSIFICADA });
    const acoes = acoesPedidas(page);
    const dialogo = await abrirTrocaDeEtapa(page, SEM_LOCAL.id);
    const linha = page.locator(`tr[data-os="${SEM_LOCAL.id}"]`);
    // Sem local não é trava: nem na linha, nem no modal.
    await expect(linha).not.toContainText(/travada/i);
    await expect(dialogo.getByText(/Travada/)).toHaveCount(0);

    await dialogo.getByRole('button', { name: 'Avançar · Contratação…' }).click();
    await expect(dialogo.getByText('Esta OS ainda não tem local.')).toBeVisible();
    await expect(dialogo.getByLabel(/^Macroserviço/)).toHaveCount(0);
    // O palpite forte do assunto vem marcado; o que falta é o andar, e o foco está nele.
    const corredor = dialogo.getByRole('button', { name: /^Corredor\/hall/ });
    await expect(corredor).toHaveAttribute('aria-pressed', 'true');
    await expect(dialogo.getByRole('radio', { name: 'Térreo' })).toBeFocused();
    const mover = dialogo.getByRole('button', { name: 'Mover para Contratação', exact: true });
    await mover.click();
    await expect(dialogo.getByRole('alert')).toHaveText('Falta escolher o andar (ou “Não informado”).');
    await expect(dialogo.getByRole('radio', { name: 'Térreo' })).toBeFocused();
    await page.waitForTimeout(300);
    expect(acoes).toEqual([]);
    expect((await lerOs(SEM_LOCAL.id)).status).toBe('Aguardando Orçamento');

    // Escolhe, passa por um destino que não pede (cancelar) e volta: a escolha continua.
    await dialogo.getByRole('button', { name: 'Banheiro/vestiário', exact: true }).click();
    await dialogo.getByText('2º', { exact: true }).click();
    await dialogo.getByRole('button', { name: 'Cancelar OS…' }).click();
    await expect(dialogo.getByText('Esta OS ainda não tem local.')).toHaveCount(0);
    await dialogo.getByRole('button', { name: 'Avançar · Contratação…' }).click();
    await expect(corredor).toHaveAttribute('aria-pressed', 'true');
    await expect(dialogo.getByRole('radio', { name: '2º' })).toBeChecked();
    // Nada falta: o foco já está no Confirmar, e o Enter grava.
    await expect(mover).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialogo).toHaveCount(0);

    await expect.poll(async () => (await lerOs(SEM_LOCAL.id)).status, { timeout: 15000 }).toBe('Aguardando Anexo de Contrato');
    expect(await lerOs(SEM_LOCAL.id)).toMatchObject({ ambientes: ['banheiro', 'corredor'], andar: '2' });
    expect(acoes).toHaveLength(1);
    expect([...(acoes[0].dados.local as { ambientes: string[] }).ambientes].sort()).toEqual(['banheiro', 'corredor']);
    expect(acoes[0].dados).toMatchObject({ etapa: 'Contratação', de: 'Em orçamento', local: { andar: '2' } });
    // O nome na lista já traz o lugar, sem recarregar.
    await expect(linha).toContainText('Banheiro/Corredor - 2º andar - E2E Gestão: goteira no corredor');
  });

  test('com local: avançar grava no clique, sem pedir nem mandar o local', async ({ page }) => {
    await semearOs(SEM_LOCAL, { status: 'Aguardando Orçamento', ...CLASSIFICADA, ...COM_LOCAL });
    const acoes = acoesPedidas(page);
    const dialogo = await abrirTrocaDeEtapa(page, SEM_LOCAL.id);
    await dialogo.getByRole('button', { name: 'Avançar · Contratação', exact: true }).click();
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(SEM_LOCAL.id)).status, { timeout: 15000 }).toBe('Aguardando Anexo de Contrato');
    expect(acoes).toHaveLength(1);
    expect(acoes[0].dados).not.toHaveProperty('local');
    expect(await lerOs(SEM_LOCAL.id)).toMatchObject(COM_LOCAL);
  });

  test('sem local: voltar e cancelar não pedem o local, só o motivo', async ({ page }) => {
    await semearOs(SEM_LOCAL, { status: 'Aguardando Orçamento', ...CLASSIFICADA });
    const acoes = acoesPedidas(page);
    const dialogo = await abrirTrocaDeEtapa(page, SEM_LOCAL.id);
    // Passa antes pelo avançar: o palpite marcado ali não pode ir escondido no "voltar".
    await dialogo.getByRole('button', { name: 'Avançar · Contratação…' }).click();
    await dialogo.getByRole('button', { name: 'Em análise…' }).click();
    await expect(dialogo.getByText('Esta OS ainda não tem local.')).toHaveCount(0);
    const motivo = dialogo.getByPlaceholder('Uma linha basta');
    await expect(motivo).toBeFocused();
    await motivo.fill('orçamento refeito');
    await page.keyboard.press('Enter');
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(SEM_LOCAL.id)).status, { timeout: 15000 }).toBe('Aguardando Parecer Técnico');

    await page.getByRole('region', { name: `OS ${SEM_LOCAL.id}` }).getByRole('button', { name: 'Trocar etapa', exact: true }).click();
    await dialogo.getByRole('button', { name: 'Cancelar OS…' }).click();
    await expect(dialogo.getByText('Esta OS ainda não tem local.')).toHaveCount(0);
    await motivo.fill('duplicada');
    await dialogo.getByRole('button', { name: 'Cancelar a OS', exact: true }).click();
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(SEM_LOCAL.id)).status, { timeout: 15000 }).toBe('Cancelada');

    expect(acoes).toHaveLength(2);
    for (const { dados } of acoes) expect(dados).not.toHaveProperty('local');
    expect((await lerOs(SEM_LOCAL.id)).ambientes ?? null).toBeNull();
  });

  test('sem classificação e sem local: os dois no mesmo modal, e a recusa do servidor não perde nada', async ({ page }) => {
    await semearOs(SEM_NADA, { status: 'Aguardando Parecer Técnico', location: '' });
    const acoes = acoesPedidas(page);
    // A 1ª tentativa é recusada com um 400 do validador do local.
    let recusas = 1;
    await page.route(
      url => url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao',
      route =>
        recusas-- > 0
          ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, codigo: 'detalhe-invalido', error: 'O detalhe do local precisa ser texto.' }) })
          : route.fallback()
    );
    const dialogo = await abrirTrocaDeEtapa(page, SEM_NADA.id);
    await dialogo.getByRole('button', { name: 'Avançar · Em orçamento…' }).click();
    await expect(dialogo.getByText('Falta classificar o serviço.', { exact: true })).toBeVisible();
    await expect(dialogo.getByText('Esta OS ainda não tem local.')).toBeVisible();
    await expect(dialogo.getByLabel(/^Macroserviço/)).toBeFocused();

    const alerta = dialogo.getByRole('alert');
    const mover = dialogo.getByRole('button', { name: 'Mover para Em orçamento', exact: true });
    await mover.click();
    await expect(alerta).toHaveText('Classifique o serviço para avançar. Falta escolher o ambiente.');

    await dialogo.getByLabel(/^Macroserviço/).selectOption(MACRO.id);
    await dialogo.getByLabel(/^Serviço/).selectOption(SERVICO.id);
    // Classificado, falta só o local, e o foco vai para ele.
    await mover.click();
    await expect(alerta).toHaveText('Falta escolher o ambiente.');
    await expect(dialogo.getByRole('button', { name: 'Sala', exact: true })).toBeFocused();

    // "Outro" exige o detalhe.
    await dialogo.getByRole('button', { name: 'mais…' }).click();
    await dialogo.getByRole('button', { name: 'Outro', exact: true }).click();
    await dialogo.getByText('Não informado', { exact: true }).click();
    await mover.click();
    const detalhe = dialogo.getByLabel(/^Detalhe do local/);
    await expect(alerta).toContainText('o detalhe do local');
    await expect(detalhe).toBeFocused();
    expect(acoes).toEqual([]);
    await detalhe.fill('casinha do gerador');

    await page.keyboard.press('Enter');
    await expect(alerta).toContainText('A etapa não mudou: O detalhe do local precisa ser texto.');
    await expect(detalhe).toHaveValue('casinha do gerador');
    await expect(dialogo.getByRole('button', { name: 'Outro', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialogo.getByLabel(/^Serviço/)).toHaveValue(SERVICO.id);

    await mover.click();
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(SEM_NADA.id)).status, { timeout: 15000 }).toBe('Aguardando Orçamento');
    expect(await lerOs(SEM_NADA.id)).toMatchObject({
      ambientes: ['outro'],
      andar: 'nao-informado',
      location: 'casinha do gerador',
      macroServiceId: MACRO.id,
      serviceCatalogId: SERVICO.id,
    });
    expect(acoes).toHaveLength(2);
  });

  // O aviso ficava na tela depois de preenchido o campo, e só saía no Confirmar seguinte.
  test('o aviso do que falta acompanha os campos: passa ao próximo e some quando nada falta', async ({ page }) => {
    await semearOs(SEM_NADA, { status: 'Aguardando Parecer Técnico', location: '' });
    const acoes = acoesPedidas(page);
    const dialogo = await abrirTrocaDeEtapa(page, SEM_NADA.id);
    await dialogo.getByRole('button', { name: 'Avançar · Em orçamento…' }).click();
    const alerta = dialogo.getByRole('alert');
    // Antes de confirmar, nada é cobrado.
    await expect(alerta).toHaveText('');
    await dialogo.getByRole('button', { name: 'Mover para Em orçamento', exact: true }).click();
    await expect(alerta).toHaveText('Classifique o serviço para avançar. Falta escolher o ambiente.');

    await dialogo.getByRole('button', { name: 'Sala', exact: true }).click();
    await expect(alerta).toHaveText('Classifique o serviço para avançar. Falta escolher o andar (ou “Não informado”).');
    await dialogo.getByText('2º', { exact: true }).click();
    await expect(alerta).toHaveText('Classifique o serviço para avançar.');
    await dialogo.getByLabel(/^Macroserviço/).selectOption(MACRO.id);
    await expect(alerta).toHaveText('Classifique o serviço para avançar.');
    await dialogo.getByLabel(/^Serviço/).selectOption(SERVICO.id);
    await expect(alerta).toHaveText('');

    // O mesmo com o motivo; e trocar de destino não leva a cobrança do anterior.
    await dialogo.getByRole('button', { name: 'Cancelar OS…' }).click();
    await expect(alerta).toHaveText('');
    await dialogo.getByRole('button', { name: 'Cancelar a OS', exact: true }).click();
    await expect(alerta).toContainText('Diga o porquê');
    await dialogo.getByPlaceholder('Uma linha basta').fill('duplicada');
    await expect(alerta).toHaveText('');
    expect(acoes).toEqual([]);
  });

  test('tela velha: o servidor recusa com sem-local, o modal diz, e o próximo clique pede o local', async ({ page }) => {
    await semearOs(SEM_LOCAL, { status: 'Aguardando Orçamento', ...CLASSIFICADA, ...COM_LOCAL });
    const dialogo = await abrirTrocaDeEtapa(page, SEM_LOCAL.id);
    // A OS perde o local depois que a tela a leu: quem nega é o servidor. O `updatedAt` anda
    // como em toda gravação: a recarga silenciosa da recusa só traz o que mudou.
    await db().collection('tickets').doc(SEM_LOCAL.id).update({ ambientes: FieldValue.delete(), andar: FieldValue.delete(), updatedAt: new Date() });
    await dialogo.getByRole('button', { name: 'Avançar · Contratação', exact: true }).click();
    await expect(dialogo.getByRole('alert')).toContainText('A etapa não mudou: Informe o ambiente e o andar para avançar.');
    expect((await lerOs(SEM_LOCAL.id)).status).toBe('Aguardando Orçamento');
    await dialogo.getByRole('button', { name: 'Avançar · Contratação…' }).click({ timeout: 15000 });
    await expect(dialogo.getByText('Esta OS ainda não tem local.')).toBeVisible();
  });

  for (const [largura, altura] of [[390, 768], [1366, 768]]) {
    test(`${largura}×${altura}: com classificação, local e aviso abertos, nada rola de lado e o Confirmar fica à vista`, async ({ page }) => {
      await semearOs(SEM_NADA, { status: 'Aguardando Parecer Técnico', location: '' });
      const dialogo = await abrirTrocaDeEtapa(page, SEM_NADA.id);
      await page.setViewportSize({ width: largura, height: altura });
      await dialogo.getByRole('button', { name: 'Concluir…' }).click();
      await dialogo.getByRole('button', { name: 'mais…' }).click();
      await dialogo.getByRole('button', { name: 'Outro', exact: true }).click();
      const concluir = dialogo.getByRole('button', { name: 'Concluir a OS', exact: true });
      await concluir.click();
      await expect(dialogo.getByRole('alert')).toContainText('Classifique o serviço');
      await expect(dialogo.getByRole('alert')).toBeInViewport({ ratio: 1 });
      await expect(concluir).toBeInViewport({ ratio: 1 });
      const rolaDeLado = await dialogo.evaluate(d =>
        [d, ...d.querySelectorAll('*')].filter(el => el.clientWidth > 0 && getComputedStyle(el).overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && !el.classList.contains('sr-only')).map(el => el.className)
      );
      expect(rolaDeLado).toEqual([]);
      // Andando com Tab, nenhum campo focado para atrás do pé que gruda.
      await dialogo.getByLabel(/^Macroserviço/).focus();
      for (let i = 0; i < 60; i++) {
        const atras = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const pe = document.querySelector('dialog[open] .sticky')!;
          if (pe.contains(el) || el.classList.contains('sr-only')) return null;
          return el.getBoundingClientRect().bottom > pe.getBoundingClientRect().top + 1 ? el.outerHTML.slice(0, 120) : null;
        });
        expect(atras).toBeNull();
        if (await concluir.evaluate(b => b === document.activeElement)) break;
        await page.keyboard.press('Tab');
      }
      await expect(concluir).toBeFocused();
    });
  }
});
