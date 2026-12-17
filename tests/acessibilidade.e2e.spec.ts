import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loginWithPassword } from './e2e/login';
import { botaoDaConta, descobrirTelas, irPara } from './e2e/navegar';

/**
 * VARREDURA DE ACESSIBILIDADE — todas as telas, todas as regras WCAG 2.1 AA.
 *
 * `foco-visivel` e `alvo-de-clique` cobrem UMA norma cada, escolhida a dedo depois
 * que alguém reparou no problema. O mesmo limite da lista de autorização escrita à
 * mão: a tela nova de amanhã não está nela, e ninguém percebe que não está.
 *
 * Aqui as telas são DESCOBERTAS no menu do topo em tempo de execução. Tela nova
 * entra na varredura no dia em que aparece no menu — e, de brinde, a varredura se
 * ajusta ao papel de quem entrou, porque o menu já é montado por permissão.
 *
 * ⚠️ O QUE ISTO NÃO É. Axe pega o que dá para checar por máquina — rótulo ausente,
 * contraste, ARIA inválida, ordem de cabeçalho. Ele não diz se o texto faz sentido,
 * se o fluxo é razoável, nem se a mensagem de erro ajuda. Passar aqui não é ser
 * acessível; é não ter os defeitos que uma máquina consegue nomear.
 */

const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';

/**
 * WCAG 2.1 nível AA — o mesmo alvo que `alvo-de-clique` já adota. `best-practice`
 * fica FORA: é conselho de usabilidade, não norma, e misturar os dois faz a suíte
 * cobrar do time coisas que ninguém acordou em cumprir.
 */
/** `networkidle` com prazo: sem ele a espera é infinita (ver `largura-da-tela`, a prévia do e-mail em iframe). */
const ESPERA_DA_REDE = 5000;

const NORMAS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Só o que quebra o uso. `minor` vira ruído e ensina a ignorar o vermelho. */
const GRAVIDADES = new Set(['critical', 'serious']);

interface Achado {
  tela: string;
  regra: string;
  gravidade: string;
  quantos: number;
  medida: string;
  regiao: string;
  exemplo: string;
}

/**
 * EM QUE PARTE DA TELA o problema está — a chave estável.
 *
 * ⚠️ A primeira versão usava o seletor CSS que o axe gera. Não serve de chave: a
 * ORDEM DAS CLASSES muda entre execuções, e a mesma violação aparecia ora como
 * `.text-[9px].leading-none...`, ora como `.text-center.tracking-tight...`. A lista
 * de pendências parava de casar e a suíte reprovava sem nada ter mudado no app —
 * exatamente o vermelho aleatório que ensina o time a ignorar o vermelho.
 *
 * A região é semântica e não depende de classe: barra lateral, cabeçalho, conteúdo.
 * E ainda lê melhor num relatório do que um seletor truncado.
 */
async function regiaoDe(page: Page, seletor: string): Promise<string> {
  return page
    .evaluate(alvo => {
      const el = document.querySelector(alvo);
      if (!el) return 'desconhecida';
      if (el.closest('aside')) return 'barra lateral';
      if (el.closest('header')) return 'cabeçalho';
      if (el.closest('nav')) return 'navegação';
      if (el.closest('main')) return 'conteúdo';
      return 'fora das regiões';
    }, seletor)
    .catch(() => 'desconhecida');
}

/**
 * O NUMERO, quando existe.
 *
 * "Tem problema de contraste" nao da para agir. "Mede 2,9:1 e a norma pede 4,5:1"
 * da: diz o quanto falta e permite conferir a correcao. O axe carrega esses valores
 * em `any[].data`, e quase todo relatorio os joga fora.
 */
function medidaDe(no: { any?: Array<{ data?: unknown }> }): string {
  for (const check of no.any || []) {
    const dados = check.data as { contrastRatio?: number; expectedContrastRatio?: string } | undefined;
    if (dados?.contrastRatio != null) {
      const obtido = String(dados.contrastRatio).replace('.', ',');
      return `${obtido}:1 (norma: ${dados.expectedContrastRatio ?? '4.5:1'})`;
    }
  }
  return '';
}

async function varrer(page: Page, tela: string): Promise<Achado[]> {
  const resultado = await new AxeBuilder({ page }).withTags(NORMAS).analyze();
  const graves = resultado.violations.filter(v => GRAVIDADES.has(String(v.impact)));

  const achados: Achado[] = [];
  for (const v of graves) {
    const seletor = String(v.nodes[0]?.target?.[0] ?? '');
    achados.push({
      tela,
      regra: v.id,
      gravidade: String(v.impact),
      quantos: v.nodes.length,
      medida: medidaDe(v.nodes[0] as { any?: Array<{ data?: unknown }> }),
      regiao: await regiaoDe(page, seletor),
      exemplo: seletor.slice(0, 50),
    });
  }
  return achados;
}

/**
 * PENDENCIAS CONHECIDAS, uma a uma justificada e com o numero medido.
 *
 * Mesmo desenho da lista de portas publicas da matriz de autorizacao: o que esta
 * aqui é uma divida ACEITA e visivel; o que nao esta reprova a suite. Sem isto, a
 * varredura vira um relatorio impresso que ninguem compara -- e relatorio que
 * ninguem compara nao protege nada.
 *
 * Cada linha carrega a medida atual de proposito: se piorar, o numero no diff
 * denuncia; se melhorar ate a norma, a linha sai daqui.
 */
// A única pendência aceita (o rótulo ativo da barra lateral, 2,37:1 a 2,94:1) saiu com a
// lateral na virada (F3.12). A lista continua: a próxima dívida aceita entra aqui, com a medida.
const PENDENCIAS: Array<{ regra: string; regiao: string; medida: string; motivo: string }> = [];

function ehPendenciaConhecida(achado: Achado) {
  return PENDENCIAS.some(p => achado.regra === p.regra && achado.regiao === p.regiao);
}

function relatar(achados: Achado[]) {
  if (achados.length === 0) {
    console.log('\nNenhuma violação crítica ou séria.\n');
    return;
  }
  console.log(`\n── ${achados.length} violações (crítica/séria) ──`);
  console.table(achados);

  const porRegra = new Map<string, number>();
  for (const a of achados) porRegra.set(a.regra, (porRegra.get(a.regra) || 0) + a.quantos);
  console.log('── por regra ──');
  console.table([...porRegra.entries()].map(([regra, ocorrencias]) => ({ regra, ocorrencias })));
}

test('varredura WCAG em todas as telas do Admin', async ({ page }) => {
  test.setTimeout(180000);
  await loginWithPassword(page, loginEmail, loginPassword);

  // As telas vêm do próprio menu do topo, o único desde a virada (F3.12). A lista abaixo
  // não as escolhe: confere que o Admin alcança as telas novas, e só elas.
  const telas = await descobrirTelas(page);
  expect(telas).toEqual(['Início', 'Gestão', 'Financeiro', 'Indicadores', 'Triagem', 'Terceiros', 'Catálogo', 'Configurações']);
  console.log(`\ntelas descobertas: ${telas.join(', ')}`);

  const achados: Achado[] = [];
  for (const tela of telas) {
    await irPara(page, tela);
    // Sem espera, o axe mede a tela ainda montando e acusa problema que não existe.
    await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
    achados.push(...(await varrer(page, tela)));
  }

  // CONFIGURAÇÕES TEM ABAS (F3.8), e os menus só levam à primeira: varre as outras também.
  await irPara(page, 'Configurações');
  const secoes = page.getByRole('navigation', { name: 'Seções de Configurações' });
  const abas = (await secoes.getByRole('button').allInnerTexts()).slice(1);
  expect(abas.length, 'o Admin precisa ter abas além da primeira em Configurações').toBeGreaterThan(3);
  for (const aba of abas) {
    await secoes.getByRole('button', { name: aba, exact: true }).click();
    await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
    achados.push(...(await varrer(page, `Configurações › ${aba}`)));
  }

  // O menu da conta da barra do topo só existe aberto: varre também assim.
  await irPara(page, 'Gestão');
  await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
  await botaoDaConta(page).click();
  achados.push(...(await varrer(page, 'Gestão › menu da conta')));
  await page.keyboard.press('Escape');

  relatar(achados);

  const novas = achados.filter(a => !ehPendenciaConhecida(a));
  expect(
    novas,
    `violação fora da lista de pendências: ${novas.map(a => `${a.tela}/${a.regra} ${a.medida}`).join(' | ')}`
  ).toEqual([]);
});

test('varredura WCAG nas telas do Usuario', async ({ page }) => {
  test.setTimeout(120000);
  await loginWithPassword(page, usuarioEmail, loginPassword);
  const telas = await descobrirTelas(page);
  expect(telas).toEqual(['Minhas solicitações', 'Indicadores']);

  const achados: Achado[] = [];
  for (const tela of telas) {
    await irPara(page, tela);
    await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
    achados.push(...(await varrer(page, `Usuario › ${tela}`)));
  }
  relatar(achados);

  const novas = achados.filter(a => !ehPendenciaConhecida(a));
  expect(novas, `violação fora da lista de pendências: ${novas.map(a => `${a.tela}/${a.regra} ${a.medida}`).join(' | ')}`).toEqual([]);
});

test('varredura WCAG na porta pública: login e formulário', async ({ page }) => {
  test.setTimeout(120000);
  const achados: Achado[] = [];

  // Estas duas telas pesam mais que as internas: quem as usa não tem conta, não teve
  // treinamento e não tem a quem pedir ajuda quando algo não funciona.
  await page.goto('/');
  await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
  achados.push(...(await varrer(page, 'login')));

  // O formulário não tem URL própria: abre por botão na mesma página do login.
  await page.getByRole('button', { name: /abrir chamado/i }).click();
  await expect(page.getByRole('heading', { name: 'Nova Ordem de Serviço' })).toBeVisible();
  achados.push(...(await varrer(page, 'formulário público')));

  relatar(achados);

  // A porta publica não tem pendência aceita: quem a usa não tem conta, não teve
  // treinamento e não tem a quem pedir ajuda. Aqui o piso é zero.
  expect(
    achados,
    `a porta pública precisa ficar limpa: ${achados.map(a => `${a.tela}/${a.regra}`).join(' | ')}`
  ).toEqual([]);
});
