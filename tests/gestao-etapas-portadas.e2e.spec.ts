import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { abrirNaGestao, painelDe } from './e2e/gestaoNova';
import { loginWithPassword } from './e2e/login';

/**
 * A TROCA DE ETAPA QUE SÓ A CAIXA PROVAVA, AGORA NA GESTÃO (F3.12, g1).
 *
 * `inbox-stage-change` guardava três defeitos que chegaram à operação em 12/08 (e os que
 * vieram depois). A tabela de paridade da virada marcou cinco casos dele sem equivalente na
 * Gestão: o "liberar para orçamento" (1), desistir no meio do encerramento (4), encerrar sem
 * avisar (5) e avisando (6), e o motivo da reabertura ficar interno (9). Os casos 2, 3 e 7 já
 * estão em `gestao-nova`. O caso 8 ("o texto digitado junto com a troca vira nota") não tem
 * objeto aqui: na Gestão o compositor e a troca são separados, a troca não lê o texto.
 *
 * O "mesmo com diretor" do caso 1 perdeu o objeto: o papel Diretor saiu em 04/12/2026.
 *
 * Os testes conferem o DOCUMENTO (Admin SDK) e o que a tela MANDOU (a ação e o pedido de
 * entrega), não só a tela.
 */
const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS = {
  liberar: 'OS-98901',
  desistir: 'OS-98902',
  semAvisar: 'OS-98903',
  avisando: 'OS-98904',
  reabrir: 'OS-98905',
};
const SOLICITANTE = 'solicitante.portadas@test.local';
// Classificada: a trava de classificação tem teste próprio (`gestao-trocar-etapa`).
const MACRO = { id: 'macro-portadas-e2e', name: 'Macro Portadas E2E' };
const SERVICO = { id: 'serv-portadas-e2e', name: 'Serviço Portadas E2E' };
const CHAVE_DE_ETAPA = /^etapa-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  const nome = 'serv3-e2e-gestao-etapas-portadas';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

const lerOs = async (id: string) => (await db().collection('tickets').doc(id).get()).data() || {};
const historico = async (id: string) => ((await lerOs(id)).history || []) as Array<Record<string, unknown>>;

async function semearOs(id: string, assunto: string, status: string) {
  const agora = new Date();
  const ref = db().collection('tickets').doc(id);
  await db().recursiveDelete(ref);
  await ref.set({
    id,
    trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject: assunto,
    requester: 'Solicitante E2E',
    requesterEmail: SOLICITANTE,
    requesterCcEmails: [],
    type: 'Manutenção Predial Estrutural',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pql3',
    sede: 'PQL3',
    sector: 'Recepção',
    location: 'Sala 7',
    // Com local: avançar a OS sem ele pede Ambiente e Andar (teste próprio em `gestao-trocar-etapa`).
    ambientes: ['recepcao'],
    andar: 'terreo',
    priority: 'Moderado',
    assignedTeam: '',
    macroServiceId: MACRO.id,
    macroServiceName: MACRO.name,
    serviceCatalogId: SERVICO.id,
    serviceCatalogName: SERVICO.name,
    waterIssue: false,
    status,
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    stageEnteredAt: agora,
    history: [{ id: `h-${id}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: assunto, visibility: 'public' }],
  });
}

/** O que a tela mandou: corpo de cada PATCH, de cada ação e de cada pedido de entrega. */
function gravarPedidos(page: Page) {
  const patches: Array<{ updates?: Record<string, unknown> }> = [];
  const acoes: Array<{ id?: string; acao?: string; chave?: string; dados?: Record<string, unknown> }> = [];
  const envios: Array<Record<string, unknown>> = [];
  page.on('request', r => {
    const url = new URL(r.url());
    if (url.pathname === '/api/tickets' && r.method() === 'PATCH') patches.push(JSON.parse(r.postData() || '{}'));
    if (url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao' && r.method() === 'POST') acoes.push(JSON.parse(r.postData() || '{}'));
    if (url.pathname === '/api/mail' && url.searchParams.get('route') === 'send') envios.push(JSON.parse(r.postData() || '{}'));
  });
  const trocas = () => acoes.filter(a => a.acao === 'trocar-etapa');
  /** Nenhum PATCH tentou trocar a etapa (desde a F2.0b ela vai só pela ação). */
  const semPatchDeStatus = () => expect(patches.filter(p => 'status' in (p.updates || {}))).toEqual([]);
  return { trocas, envios, semPatchDeStatus };
}

async function abrirTroca(page: Page, id: string) {
  await loginWithPassword(page, managerEmail, password);
  const painel = await abrirNaGestao(page, id);
  await painel.getByRole('button', { name: /^(Trocar etapa|Reabrir)$/ }).click();
  return painel;
}

test.describe('Gestão: a troca de etapa que era da Caixa', () => {
  test.beforeAll(async () => {
    await db().collection('macroServices').doc(MACRO.id).set({ name: MACRO.name, active: true });
    await db().collection('serviceCatalog').doc(SERVICO.id).set({ name: SERVICO.name, macroServiceId: MACRO.id, active: true });
  });

  test.beforeEach(async ({ page }) => {
    // Nenhum e-mail sai daqui: o pedido de entrega é contado e respondido sem enviar.
    await page.route(
      url => url.pathname === '/api/mail' && url.searchParams.get('route') === 'send',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    for (const id of Object.values(OS)) {
      await db().recursiveDelete(db().collection('tickets').doc(id));
      for (const d of (await db().collection('emailOutbox').where('ticketId', '==', id).get()).docs) await d.ref.delete();
    }
    await db().collection('macroServices').doc(MACRO.id).delete();
    await db().collection('serviceCatalog').doc(SERVICO.id).delete();
  });

  // Caso 1 da Caixa: o "Liberar para orçamento" ia para outra etapa (409, sem sair do lugar).
  // Na Gestão é o "Avançar · Em orçamento" de Em análise, que grava no clique.
  test('liberar para orçamento: Em análise avança para Em orçamento numa ação, sem PATCH', async ({ page }) => {
    await semearOs(OS.liberar, 'E2E portadas: liberar para orçamento', 'Aguardando Parecer Técnico');
    const { trocas, envios, semPatchDeStatus } = gravarPedidos(page);
    await abrirTroca(page, OS.liberar);
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await dialogo.getByRole('button', { name: 'Avançar · Em orçamento', exact: true }).click();

    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(OS.liberar)).status, { timeout: 15000 }).toBe('Aguardando Orçamento');
    expect(trocas()).toHaveLength(1);
    expect(trocas()[0].dados).toMatchObject({ etapa: 'Em orçamento', de: 'Em análise' });
    semPatchDeStatus();
    // Em orçamento é espera interna: nenhum aviso ao solicitante.
    expect(envios).toEqual([]);
  });

  // Caso 4: o "Cancelar" do "Avisar o solicitante?" cancelava a troca INTEIRA, em silêncio.
  // Na Gestão o aviso é uma caixa dentro da confirmação; desistir é fechar o modal.
  test('abrir "Concluir…" e desistir com Esc: nada é gravado e a etapa continua', async ({ page }) => {
    await semearOs(OS.desistir, 'E2E portadas: desistir', 'Aguardando Parecer Técnico');
    const { trocas, envios, semPatchDeStatus } = gravarPedidos(page);
    const painel = await abrirTroca(page, OS.desistir);
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await dialogo.getByRole('button', { name: 'Concluir…' }).click();
    // A confirmação abriu com o aviso: é o ponto em que a Caixa perguntava "Avisar?".
    await expect(dialogo.getByRole('checkbox', { name: /Avisar por e-mail/ })).toBeChecked();
    await expect(dialogo.getByRole('button', { name: 'Concluir a OS', exact: true })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialogo).toHaveCount(0);
    await page.waitForTimeout(800);
    expect(trocas()).toEqual([]);
    semPatchDeStatus();
    expect(envios).toEqual([]);
    expect((await lerOs(OS.desistir)).status).toBe('Aguardando Parecer Técnico');
    await expect(page.locator(`tr[data-os="${OS.desistir}"]`)).toContainText('Em análise');
    await expect(painel.getByRole('button', { name: 'Trocar etapa', exact: true })).toBeVisible();
  });

  // Caso 5: o caminho normal, sem e-mail. A tela só diz "não avise"; quem decide é o servidor.
  test('concluir sem avisar: avisar:false, sem destinatários, sem pedido de entrega', async ({ page }) => {
    await semearOs(OS.semAvisar, 'E2E portadas: concluir sem avisar', 'Aguardando Parecer Técnico');
    const { trocas, envios, semPatchDeStatus } = gravarPedidos(page);
    await abrirTroca(page, OS.semAvisar);
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await dialogo.getByRole('button', { name: 'Concluir…' }).click();
    await dialogo.getByRole('checkbox', { name: /Avisar por e-mail/ }).uncheck();
    await expect(dialogo.getByRole('list', { name: 'Destinatários do aviso' })).toHaveCount(0);
    await dialogo.getByRole('button', { name: 'Concluir a OS', exact: true }).click();

    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(OS.semAvisar)).status, { timeout: 15000 }).toBe('Encerrada');
    expect(trocas()).toHaveLength(1);
    const troca = trocas()[0];
    expect(troca.id).toBe(OS.semAvisar);
    expect(troca.chave).toMatch(CHAVE_DE_ETAPA);
    expect(troca.dados).toMatchObject({ etapa: 'Concluída', de: 'Em análise', avisar: false });
    expect(troca.dados).not.toHaveProperty('destinatarios');
    semPatchDeStatus();
    await page.waitForTimeout(800);
    expect(envios).toEqual([]);
    expect((await db().collection('emailOutbox').where('ticketId', '==', OS.semAvisar).get()).size).toBe(0);
  });

  // Caso 6: o aviso saiu do navegador (02/12/2026). A lista vai na troca; depois a tela só
  // pede a entrega do item que o SERVIDOR criou, que tem a chave da troca como id.
  test('concluir avisando: a lista vai na troca e a tela só pede a entrega do item', async ({ page }) => {
    await semearOs(OS.avisando, 'E2E portadas: concluir avisando', 'Aguardando Parecer Técnico');
    const { trocas, envios, semPatchDeStatus } = gravarPedidos(page);
    await abrirTroca(page, OS.avisando);
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await dialogo.getByRole('button', { name: 'Concluir…' }).click();
    // Encerrar avisa por padrão: é o e-mail que leva o link de avaliação.
    await expect(dialogo.getByRole('checkbox', { name: /Avisar por e-mail/ })).toBeChecked();
    await expect(dialogo.getByRole('list', { name: 'Destinatários do aviso' }).getByRole('listitem')).toHaveText([SOLICITANTE]);
    await dialogo.getByRole('button', { name: 'Concluir a OS', exact: true }).click();

    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(OS.avisando)).status, { timeout: 15000 }).toBe('Encerrada');
    expect(trocas()).toHaveLength(1);
    const troca = trocas()[0];
    expect(troca.chave).toMatch(CHAVE_DE_ETAPA);
    expect(troca.dados).toMatchObject({ etapa: 'Concluída', de: 'Em análise', destinatarios: [SOLICITANTE] });
    expect(troca.dados).not.toHaveProperty('avisar');
    semPatchDeStatus();

    await expect.poll(() => envios.length, { timeout: 10000 }).toBe(1);
    expect(envios[0]).toEqual({ ticketId: OS.avisando, outboxKey: troca.chave });
    expect((await db().collection('emailOutbox').doc(`${OS.avisando}__${troca.chave}`).get()).exists).toBe(true);
  });

  // Caso 9: reabrir pedia o motivo e o gravava; o motivo é da casa, não do solicitante.
  test('reabrir pede o motivo, grava, e a entrada com o motivo é interna', async ({ page }) => {
    await semearOs(OS.reabrir, 'E2E portadas: reabrir', 'Encerrada');
    const { trocas } = gravarPedidos(page);
    await abrirTroca(page, OS.reabrir);
    const dialogo = page.getByRole('dialog', { name: 'Reabrir a OS' });
    const porque = dialogo.getByLabel(/^Por que reabrir\?/);
    await expect(porque).toBeFocused();

    // Sem motivo: diz o que falta e não grava.
    await page.keyboard.press('Enter');
    await expect(dialogo.getByRole('alert')).toContainText('Diga o porquê');
    expect(trocas()).toEqual([]);
    expect((await lerOs(OS.reabrir)).status).toBe('Encerrada');

    const motivo = `Reaberta pela Gestão: o serviço precisa ser refeito ${Date.now()}.`;
    await porque.fill(motivo);
    await page.keyboard.press('Enter');
    await expect(dialogo).toHaveCount(0);
    await expect.poll(async () => (await lerOs(OS.reabrir)).status, { timeout: 15000 }).toBe('Em andamento');
    expect(trocas()[0].dados).toMatchObject({ etapa: 'Em execução', de: 'Concluída', motivo });

    // O motivo fica no histórico, e INTERNO (o embutido e o da subcoleção).
    const comMotivo = (await historico(OS.reabrir)).filter(e => String(e.text || '').includes(motivo) || e.motivo === motivo);
    expect(comMotivo.length).toBeGreaterThan(0);
    for (const entrada of comMotivo) expect(entrada.visibility).toBe('internal');
    const naSubcolecao = (await db().collection('tickets').doc(OS.reabrir).collection('historyEntries').get()).docs
      .map(d => d.data())
      .filter(e => String(e.text || '').includes(motivo) || e.motivo === motivo);
    for (const entrada of naSubcolecao) expect(entrada.visibility).toBe('internal');
    await expect(painelDe(page, OS.reabrir).getByRole('button', { name: 'Trocar etapa', exact: true })).toBeVisible();
  });
});
