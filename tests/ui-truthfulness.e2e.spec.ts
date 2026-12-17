import { expect, test } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { abrirNaGestao } from './e2e/gestaoNova';
import { LIFECYCLE_TICKET_IDS, readTicketState, resetLifecycleFixtures } from './e2e/lifecycle-state';

/**
 * Regressão do P2 "sucesso sem aguardar o backend" (4ª auditoria).
 *
 * A Inbox tinha 12 chamadas de `updateTicket` sem `await`: o modal fechava e o
 * toast de sucesso aparecia ANTES (e independentemente) da resposta do servidor.
 * Com o PATCH falhando, o usuário via "OS cancelada" e a OS continuava ativa.
 *
 * Este teste força o PATCH a falhar e exige que a tela conte a verdade.
 *
 * F3.12 (g1): o cancelamento é o da Gestão, "Trocar etapa › Cancelar OS…" (a Caixa sai na
 * virada). A gravação é a mesma ação `trocar-etapa`; a verdade da tela, agora, é o modal
 * ficar aberto com a recusa, e a etapa não mudar na lista.
 */

const managerEmail = process.env.E2E_MANAGER_EMAIL || 'gestor.e2e@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

test.describe('a interface não declara sucesso sem confirmação do servidor', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async () => {
    await resetLifecycleFixtures();
  });

  /** Trocar etapa › Cancelar OS… › motivo › "Cancelar a OS". Devolve o modal. */
  async function cancelarNaGestao(page: import('@playwright/test').Page, ticketId: string, motivo: string) {
    const painel = await abrirNaGestao(page, ticketId);
    await painel.getByRole('button', { name: 'Trocar etapa', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: 'Trocar etapa' });
    await dialogo.getByRole('button', { name: 'Cancelar OS…' }).click();
    const campo = dialogo.getByLabel(/^Motivo do cancelamento/);
    await expect(campo).toBeVisible();
    await campo.fill(motivo);
    await dialogo.getByRole('button', { name: 'Cancelar a OS', exact: true }).click();
    return dialogo;
  }

  test('gravação falhando: cancelamento mostra erro, não sucesso — e a OS continua ativa', async ({
    page,
  }) => {
    await loginWithPassword(page, managerEmail, password);

    const ticketId = LIFECYCLE_TICKET_IDS.payment;
    const estadoInicial = await readTicketState(ticketId);
    expect(estadoInicial?.status).not.toBe('Cancelada');

    // Só a gravação é derrubada: o resto da tela continua funcionando, então o teste
    // isola exatamente o caminho de gravação. Desde a F2.0b (03/12/2026) o cancelamento
    // vai pela ação (`POST ?route=acao`), não pelo PATCH — os dois caem aqui.
    await page.route('**/api/tickets**', async route => {
      const pedido = route.request();
      const ehAcao = pedido.method() === 'POST' && new URL(pedido.url()).searchParams.get('route') === 'acao';
      if (pedido.method() === 'PATCH' || ehAcao) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ ok: false, error: 'Falha simulada de persistência.' }),
        });
        return;
      }
      await route.fallback();
    });

    const dialogo = await cancelarNaGestao(page, ticketId, 'Teste de falha de persistência');

    // A afirmação central: a tela NÃO pode dizer que cancelou. Ela diz que não mudou, o
    // modal fica aberto com o motivo, e a lista continua com a etapa de antes.
    await expect(dialogo.getByRole('alert')).toContainText(/a etapa não mudou/i, { timeout: 10000 });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByLabel(/^Motivo do cancelamento/)).toHaveValue('Teste de falha de persistência');
    await expect(page.locator(`tr[data-os="${ticketId}"]`)).not.toContainText('Cancelada');

    // E a prova de que o toast estaria mentindo: o dado não mudou.
    const estadoFinal = await readTicketState(ticketId);
    expect(estadoFinal?.status).toBe(estadoInicial?.status);
    expect(estadoFinal?.status).not.toBe('Cancelada');
  });

  test('sem interferência, o mesmo cancelamento conclui e persiste', async ({ page }) => {
    await loginWithPassword(page, managerEmail, password);

    const ticketId = LIFECYCLE_TICKET_IDS.payment;
    const dialogo = await cancelarNaGestao(page, ticketId, 'Cancelamento legítimo do teste');

    // Sucesso de verdade: o modal fecha sem recusa, e o painel mostra a etapa nova.
    await expect(dialogo).toHaveCount(0, { timeout: 10000 });
    await expect(page.getByRole('region', { name: `OS ${ticketId}` }).getByText('Cancelada', { exact: true }).first()).toBeVisible();
    const estadoFinal = await readTicketState(ticketId);
    expect(estadoFinal?.status).toBe('Cancelada');
  });
});
