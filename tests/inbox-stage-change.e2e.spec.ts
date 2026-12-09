import { expect, test } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { LIFECYCLE_TICKET_IDS, readTicketState, resetLifecycleFixtures } from './e2e/lifecycle-state';

const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

/**
 * TROCA DE ETAPA PELA INBOX — a lacuna que deixou três defeitos chegarem à operação.
 *
 * Em 12/08 chegaram dois relatos ("não está atualizando o status", "se foi concluída
 * não deixa alterar") e por trás deles havia TRÊS causas diferentes. Nenhuma foi
 * pega por teste: o spec de ciclo crítico exercita o encerramento pelo FINANCEIRO, e
 * o seletor da Inbox — por onde a operação realmente mexe — não tinha cobertura
 * nenhuma. Os três chegaram em produção e voltaram como captura de tela.
 *
 * Cada teste aqui reproduz um deles. Se algum voltar, cai aqui e não na mesa do
 * Thiers.
 */
test.describe('troca de etapa pela Inbox', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await resetLifecycleFixtures();
    // Nenhum e-mail sai daqui: o teste é sobre a ETAPA. Sem isto, cada transição
    // voltada para fora tentaria o Gmail de verdade e o spec ficaria dependente de
    // credencial que o CI não tem.
    await page.route(
      url => url.pathname === '/api/mail' && url.searchParams.get('route') === 'send',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  /** Abre a OS na Inbox e revela o seletor de etapa (fica atrás de "Alterar etapa"). */
  async function abrirSeletorDeEtapa(page: import('@playwright/test').Page, ticketId: string) {
    await page.goto(`/?view=inbox`);
    const item = page.getByRole('button', { name: new RegExp(ticketId, 'i') }).first();
    // A lista esconde encerradas e canceladas por padrão. Sem revelar, a OS que o
    // teste precisa simplesmente não existe na tela — e o erro sai como "não achei o
    // botão", que não explica nada.
    if (!(await item.isVisible().catch(() => false))) {
      await page.getByRole('button', { name: /mostrar encerradas/i }).click();
    }
    await item.click();
    await expect(page.getByText(ticketId, { exact: false }).first()).toBeVisible();
    const alterar = page.getByRole('button', { name: /alterar etapa/i });
    if (await alterar.isVisible().catch(() => false)) await alterar.click();
  }

  async function escolherEtapa(page: import('@playwright/test').Page, etapa: string, motivo: string) {
    await page.getByLabel('Nova etapa da OS').selectOption(etapa);
    await page.getByPlaceholder(/motivo da transição/i).fill(motivo);
    await page.getByRole('button', { name: new RegExp(`Salvar e mover para`, 'i') }).click();
  }

  // DEFEITO 1: com diretor selecionado, o parecer ia para "Aguardando Aprovação da
  // Solução" — na época uma etapa aposentada, que o servidor recusava com 409. A OS
  // não saía do lugar e a tela não dizia por quê.
  //
  // A etapa VOLTOU em 13/08 (a operação usa esse marco; ver `statusFlow.js`), mas
  // este botão continua indo para orçamento de propósito: ele se chama "Liberar para
  // orçamento". Quem quer registrar a espera por aprovação usa o seletor — coberto
  // pelo teste logo abaixo.
  test('o botão "liberar para orçamento" vai para orçamento, mesmo com diretor', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await page.goto('/?view=inbox');
    await page.getByRole('button', { name: new RegExp(LIFECYCLE_TICKET_IDS.parecer, 'i') }).first().click();

    await page.getByRole('button', { name: /liberar para orçamento/i }).click();

    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.parecer))?.status, { timeout: 15000 })
      .toBe('Aguardando Orçamento');
  });

  /**
   * O TESTE QUE TERIA PEGO O 409 DE 07/08 — reescrito para as SEIS ETAPAS.
   *
   * A versão anterior escolhia "Aguardando Aprovação da Solução" no seletor. Em
   * 19/08 o seletor passou a oferecer SEIS etapas em vez de treze, e essa deixou de
   * ser escolhível: ela é um degrau interno de "Em análise". O teste quebrou, e
   * quebrou CERTO — ele afirmava algo que a decisão de produto removeu de propósito.
   *
   * O que ele guarda continua valendo, porque a recusa que causou o 409 era do
   * SERVIDOR: o mapa de transições do front podia estar coerente consigo mesmo e a
   * gravação falhar mesmo assim. Medido na época: das 85 saídas de "Aguardando
   * Parecer Técnico", 64 foram direto para Encerrada e só 4 para Orçamento — não
   * havia para onde ir.
   *
   * Então a asserção passa a ser a que o desenho novo promete: escolher uma etapa no
   * seletor grava o STATUS CANÔNICO dela, e o servidor aceita. "Em orçamento" grava
   * "Aguardando Orçamento".
   */
  test('escolher uma etapa no seletor grava o status canônico dela', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.parecer);

    await escolherEtapa(page, 'Em orçamento', 'Parecer concluído, liberando orçamento.');
    // A transição pode ou não ser voltada para fora; se o diálogo aparecer, seguimos
    // sem e-mail — o que este teste afirma é a ETAPA, não o aviso.
    const semAvisar = page.getByRole('button', { name: /alterar sem avisar/i });
    if (await semAvisar.isVisible().catch(() => false)) await semAvisar.click();

    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.parecer))?.status, { timeout: 15000 })
      .toBe('Aguardando Orçamento');
  });

  // DEFEITO 2: o seletor vinha `disabled` em OS encerrada, embora o código montasse
  // as opções de reabertura. Encerrar por engano é comum; ficar preso no engano não
  // pode ser o preço.
  test('OS encerrada por engano pode ser reaberta', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.encerrada);

    // 'Em execução' é o nome no seletor desde as seis etapas; o banco continua
    // recebendo 'Em andamento', e é isso que a asserção confere.
    await escolherEtapa(page, 'Em execução', 'Reabertura: encerrada por engano.');
    await page.getByRole('button', { name: /alterar sem avisar/i }).click();

    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.encerrada))?.status, { timeout: 15000 })
      .toBe('Em andamento');
  });

  // DEFEITO 3: o diálogo se chama "Avisar o solicitante?" e o botão de abortar se
  // chamava "Cancelar" — lido como "cancelar o e-mail". Cancelava a troca INTEIRA, em
  // silêncio. Duas pessoas caíram nisso no mesmo dia.
  test('desistir avisa o que ficou, em vez de sair calado', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.desistir);

    await escolherEtapa(page, 'Concluída', 'Teste de desistência.');
    await page.getByRole('button', { name: /não alterar a etapa/i }).click();

    // O aviso é a metade que importa: sem ele, a pessoa conclui que o sistema quebrou.
    await expect(page.getByText(/nada foi alterado/i)).toBeVisible();
    expect((await readTicketState(LIFECYCLE_TICKET_IDS.desistir))?.status).toBe(
      'Aguardando Parecer Técnico'
    );
  });

  /**
   * O que a tela mandou: corpo de cada PATCH /api/tickets, de cada ação (`?route=acao`) e
   * de cada POST route=send.
   */
  function gravarPedidos(page: import('@playwright/test').Page) {
    const patches: Record<string, unknown>[] = [];
    const acoes: Record<string, unknown>[] = [];
    const envios: Record<string, unknown>[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/api/tickets' && request.method() === 'PATCH') {
        patches.push(JSON.parse(request.postData() || '{}'));
      }
      if (url.pathname === '/api/tickets' && url.searchParams.get('route') === 'acao' && request.method() === 'POST') {
        acoes.push(JSON.parse(request.postData() || '{}'));
      }
      if (url.pathname === '/api/mail' && url.searchParams.get('route') === 'send') {
        envios.push(JSON.parse(request.postData() || '{}'));
      }
    });
    return { patches, acoes, envios };
  }

  /** A troca para Concluída, e a prova de que NENHUM PATCH tentou trocar a etapa (F2.0b). */
  function trocaParaConcluida(patches: Record<string, unknown>[], acoes: Record<string, unknown>[]) {
    expect(patches.filter(p => Object.prototype.hasOwnProperty.call(p.updates || {}, 'status'))).toEqual([]);
    const trocas = acoes.filter(a => a.acao === 'trocar-etapa' && (a.dados as Record<string, unknown>)?.etapa === 'Concluída');
    expect(trocas).toHaveLength(1);
    return trocas[0] as { id: string; chave: string; dados: Record<string, unknown> };
  }

  test('o caminho normal grava: encerrar sem avisar o solicitante', async ({ page }) => {
    const { patches, acoes, envios } = gravarPedidos(page);
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.desistir);

    await escolherEtapa(page, 'Concluída', 'Serviço concluído e conferido.');
    await page.getByRole('button', { name: /alterar sem avisar/i }).click();

    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.desistir))?.status, { timeout: 15000 })
      .toBe('Encerrada');
    // Desde 02/12/2026 quem decide o aviso é o servidor: a tela só diz "não avise".
    // Desde 03/12 (F2.0b) pela ação, com a etapa que a tela mostrava (`de`) e o motivo.
    const daEtapa = trocaParaConcluida(patches, acoes);
    expect(daEtapa.id).toBe(LIFECYCLE_TICKET_IDS.desistir);
    expect(daEtapa.chave).toMatch(/^etapa-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(daEtapa.dados).toMatchObject({ de: 'Em análise', motivo: 'Serviço concluído e conferido.', avisar: false });
    expect(daEtapa.dados).not.toHaveProperty('destinatarios');
    expect(envios).toHaveLength(0);
  });

  // O aviso saiu do navegador (02/12/2026): a tela manda a lista na troca e depois só
  // pede a entrega do item que o SERVIDOR criou — sem texto, sem destinatário.
  test('encerrar avisando: a lista vai na troca e a tela só pede a entrega do item', async ({ page }) => {
    const { patches, acoes, envios } = gravarPedidos(page);
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.desistir);

    await escolherEtapa(page, 'Concluída', 'Serviço concluído e conferido.');
    await page.getByRole('button', { name: /alterar e avisar solicitante/i }).click();

    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.desistir))?.status, { timeout: 15000 })
      .toBe('Encerrada');
    const daEtapa = trocaParaConcluida(patches, acoes);
    expect(daEtapa.dados).not.toHaveProperty('avisar');
    expect(daEtapa.dados.destinatarios).toEqual(['solicitante.e2e@test.local']);

    // O item do aviso tem a chave da troca como id: é o que a tela pede para entregar.
    await expect.poll(() => envios.length, { timeout: 10000 }).toBe(1);
    expect(envios[0]).toEqual({
      ticketId: LIFECYCLE_TICKET_IDS.desistir,
      outboxKey: daEtapa.chave,
    });
  });

  /** As entradas de histórico embutidas na OS, como o servidor gravou. */
  async function historicoDaOs(ticketId: string) {
    const os = await readTicketState(ticketId);
    return (Array.isArray(os?.history) ? os.history : []) as Array<Record<string, unknown>>;
  }

  // F2.1e: a Caixa pede o motivo só quando o servidor exige (`motivoExigido`, a mesma
  // função da ação). Andar para a frente vai sem motivo; voltar ainda exige.
  test('avançar vai sem motivo; voltar ainda exige o motivo', async ({ page }) => {
    const { acoes } = gravarPedidos(page);
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.parecer);

    await page.getByLabel('Nova etapa da OS').selectOption('Em orçamento');
    await expect(page.getByPlaceholder(/motivo da transição \(opcional/i)).toBeVisible();
    await page.getByRole('button', { name: /Salvar e mover para/i }).click();
    const semAvisar = page.getByRole('button', { name: /alterar sem avisar/i });
    if (await semAvisar.isVisible().catch(() => false)) await semAvisar.click();
    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.parecer))?.status, { timeout: 15000 })
      .toBe('Aguardando Orçamento');
    const troca = acoes.find(a => a.acao === 'trocar-etapa') as { dados: Record<string, unknown> };
    expect(troca.dados).toMatchObject({ etapa: 'Em orçamento' });
    expect(troca.dados).not.toHaveProperty('motivo');

    // Voltar (Em orçamento → Em análise) sem motivo: avisa e não grava.
    const alterar = page.getByRole('button', { name: /alterar etapa/i });
    if (await alterar.isVisible().catch(() => false)) await alterar.click();
    await page.getByLabel('Nova etapa da OS').selectOption('Em análise');
    await expect(page.getByPlaceholder(/motivo da transição \(obrigatório\)/i)).toBeVisible();
    await page.getByRole('button', { name: /Salvar e mover para/i }).click();
    await expect(page.getByText('Informe o motivo da transição manual de status.')).toBeVisible();
    await page.waitForTimeout(500);
    expect((await readTicketState(LIFECYCLE_TICKET_IDS.parecer))?.status).toBe('Aguardando Orçamento');
    expect(acoes.filter(a => a.acao === 'trocar-etapa')).toHaveLength(1);
  });

  // F2.0b: com uma troca armada, o texto do composer era APAGADO sem ir a lugar nenhum.
  // Agora vira nota interna — e a troca acontece do mesmo jeito.
  test('texto digitado junto com a troca de etapa vira nota interna', async ({ page }) => {
    const texto = 'Nota E2E escrita junto com a troca de etapa.';
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.parecer);

    await page.getByLabel('Nova etapa da OS').selectOption('Em orçamento');
    await page.getByPlaceholder(/motivo da transição/i).fill('Parecer concluído.');
    await page.getByPlaceholder(/consolide o parecer técnico/i).fill(texto);
    await page.getByRole('button', { name: /Salvar e mover para/i }).click();
    const semAvisar = page.getByRole('button', { name: /alterar sem avisar/i });
    if (await semAvisar.isVisible().catch(() => false)) await semAvisar.click();

    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.parecer))?.status, { timeout: 15000 })
      .toBe('Aguardando Orçamento');
    const nota = (await historicoDaOs(LIFECYCLE_TICKET_IDS.parecer)).filter(e => e.text === texto);
    expect(nota).toHaveLength(1);
    expect(nota[0]).toMatchObject({ type: 'internal', visibility: 'internal' });
  });

  // F2.0b: reabrir pelo menu "Ações" lia o motivo do seletor de etapa, que ali nem
  // aparece — com a ação exigindo motivo, o botão sempre falhava. Agora tem modal.
  test('reabrir pelo menu pede o motivo num modal e grava', async ({ page }) => {
    const motivo = 'Reaberta pelo menu: o serviço precisa ser refeito.';
    await loginWithPassword(page, managerEmail, password);
    await abrirSeletorDeEtapa(page, LIFECYCLE_TICKET_IDS.encerrada);

    await page.getByRole('button', { name: 'Ações da OS' }).click();
    await page.getByRole('button', { name: 'Reabrir OS', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: `Reabrir ${LIFECYCLE_TICKET_IDS.encerrada}` })).toBeVisible();

    // Sem motivo: avisa e não grava.
    await page.getByRole('button', { name: 'Confirmar reabertura' }).click();
    await expect(page.getByText('Por favor, informe o motivo.')).toBeVisible();
    expect((await readTicketState(LIFECYCLE_TICKET_IDS.encerrada))?.status).toBe('Encerrada');

    await page.locator('#confirm-modal-reason').fill(motivo);
    await page.getByRole('button', { name: 'Confirmar reabertura' }).click();

    await expect(page.getByText(`OS ${LIFECYCLE_TICKET_IDS.encerrada} reaberta.`)).toBeVisible({ timeout: 10000 });
    await expect
      .poll(async () => (await readTicketState(LIFECYCLE_TICKET_IDS.encerrada))?.status, { timeout: 15000 })
      .toBe('Em andamento');
    // O motivo fica no histórico, e INTERNO.
    const comMotivo = (await historicoDaOs(LIFECYCLE_TICKET_IDS.encerrada)).filter(e => String(e.text || '').includes(motivo));
    expect(comMotivo.length).toBeGreaterThan(0);
    for (const entrada of comMotivo) expect(entrada.visibility).toBe('internal');
  });
});
