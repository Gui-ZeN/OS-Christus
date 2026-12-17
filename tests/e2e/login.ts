import { expect, type Page } from '@playwright/test';
import { LEVA, PREFIXO_DAS_NOVIDADES } from '../../src/novidades/memoria';

/**
 * As Novidades da virada (F3.12) abrem um quadro na 1ª visita a cada tela, e cada teste
 * roda em contexto limpo: o quadro apareceria em todo spec, por cima do que ele testa.
 * Toda pessoa lê "Não mostrar de novo" ligado.
 * A leva vem do próprio módulo: trocar de leva não derruba a suíte.
 *
 * Exportado para os specs que fazem o login à mão: chame antes do `page.goto`.
 */
export async function desligarNovidades(page: Page) {
  await page.addInitScript(
    ({ prefixo, desligadas }) => {
      const storage = window.localStorage;
      const originalGetItem = storage.getItem.bind(storage);
      storage.getItem = (key: string) => (key.startsWith(prefixo) ? desligadas : originalGetItem(key));
    },
    { prefixo: PREFIXO_DAS_NOVIDADES, desligadas: JSON.stringify({ leva: LEVA, vistas: {}, desligadas: true }) }
  );
}

export async function loginWithPassword(
  page: Page,
  email: string | undefined,
  password: string | undefined,
  /** `novidades: true` deixa os quadros de Novidades abrirem (só o spec delas). */
  opcoes: { novidades?: boolean } = {}
) {
  if (!email || !password) {
    throw new Error('Credenciais E2E não configuradas.');
  }

  if (!opcoes.novidades) await desligarNovidades(page);

  await page.goto('/');
  // A landing deixou de existir em 13/08: ela repetia o painel do login e cobrava um
  // clique a mais por dia das 28 pessoas com acesso. Agora `/` JÁ é o formulário —
  // por isso não há mais um "Acesso à Gestão" para clicar antes.
  await page.getByLabel('E-mail institucional').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
  // O sinal de "entrou" é a MOLDURA (o botão do menu da conta), não o conteúdo de uma
  // tela específica.
  //
  // Antes esperava o cabeçalho "Olá," — que é do Início. Quando quem opera passou a
  // cair direto no Hoje (13/08), esse heading deixou de existir para Admin/Gestor e
  // CINCO specs quebraram de uma vez, todos por esta linha. Amarrar o login à tela de
  // destino faz o helper reprovar sempre que a porta de entrada mudar, que é decisão
  // de produto e não regressão.
  //
  // Timeout maior que o global (5s): este é o primeiro render pós-login e no CI ele
  // paga o cold start (bundle + Auth do emulador). Com 5s o spec de escopo de acesso
  // ficava flaky justamente por ser o primeiro a rodar.
  //
  // Desde a virada (F3.12) toda tela está na moldura do topo: o sinal é o botão do menu
  // da conta, onde mora o Sair.
  await expect(page.getByRole('button', { name: /, menu da conta$/ })).toBeVisible({ timeout: 20000 });
}
