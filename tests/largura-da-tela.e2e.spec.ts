import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { loginWithPassword } from './e2e/login';
import { botaoDaConta, descobrirTelas, irPara } from './e2e/navegar';

/**
 * NADA PODE FICAR INALCANÇÁVEL FORA DA BORDA — em nenhuma largura, em nenhuma tela.
 *
 * ⚠️ A PRIMEIRA VERSÃO DESTE TESTE MEDIA A COISA ERRADA, e passava com 28 telas
 * verdes sem valer nada. Ela perguntava se a PÁGINA rolava na horizontal
 * (`documentElement.scrollWidth > clientWidth`). Só que `html`, `body` e os divs
 * raiz deste app têm `overflow: hidden` — é layout de altura fixa com rolagem
 * interna, e a página NÃO PODE rolar por construção. A propriedade era impossível
 * de violar. Descoberto plantando um elemento de 2000px numa janela de 1280 e vendo
 * a medida responder "sobra 0".
 *
 * E a descoberta apontou a propriedade que importa de verdade AQUI: com o transbordo
 * escondido na raiz, o que passa da borda não vira rolagem — vira conteúdo
 * INALCANÇÁVEL. Não há barra para chegar nele. É pior que rolar: some sem sintoma.
 *
 * A distinção que faz a medida valer: conteúdo largo DENTRO de um contêiner que rola
 * (`overflow-x: auto`) está correto e proposital — a tabela da Gestão é assim. O
 * que este teste cobra é o que passa da borda SEM ter como chegar lá.
 *
 * Por que agora: o comentário de `alvo-de-clique` registra que a tabela da Gestão
 * cabe com "folga zero" em 1280px. Folga zero é o estado anterior a estourar.
 *
 * As telas saem do menu do topo em tempo de execução (o único desde a virada, F3.12),
 * igual à varredura WCAG.
 */

const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';
const usuarioEmail = process.env.E2E_TERRITORY_USER_EMAIL || 'usuario.pe@test.local';

/**
 * As larguras que a operação usa de verdade.
 *
 * 1280 é a mais importante e a menos óbvia: é o notebook comum, onde a tabela da
 * Gestão já cabe raspando. 390 é o celular do solicitante; 768 é o tablet da
 * recepção; 1920 é o monitor da sala.
 */
const LARGURAS = [
  { nome: 'celular', largura: 390, altura: 844 },
  { nome: 'tablet', largura: 768, altura: 1024 },
  { nome: 'notebook', largura: 1280, altura: 800 },
  { nome: 'monitor', largura: 1920, altura: 1080 },
];

interface Estouro {
  tela: string;
  largura: string;
  sobra: number;
  culpado: string;
}

/**
 * Acha o que passa da borda direita SEM ter como ser alcançado.
 *
 * Sobe pelos ancestrais: se algum deles rola na horizontal (`auto`/`scroll`), o
 * conteúdo largo está acessível e é proposital — cai fora do relatório.
 *
 * E APONTA O CULPADO: "algo está fora da tela" não dá para consertar; "o elemento
 * `table.min-w-...` passa 148px da borda" dá.
 */
/**
 * ⚠️ MEDIR DURANTE UMA ANIMAÇÃO DÁ NÚMERO FALSO.
 *
 * O painel lateral da Caixa (tela antiga, até a F3.12) desliza. Parado, ele está inteiro fora da
 * tela (e a regra da gaveta o ignora); no MEIO do deslize, ele atravessa a borda e
 * vira "conteúdo inalcançável". Resultado: a suíte reprovava em 2 de 3 rodadas, com
 * números diferentes a cada vez (+260px, +206px, +58px) — e o valor mudando é a
 * assinatura de estar medindo algo em movimento.
 *
 * `document.getAnimations()` inclui transições CSS: esperar todas saírem de
 * `running` é genérico e não depende de saber quais animações a tela tem.
 */
async function aguardarAnimacoes(page: Page) {
  await page
    .waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, {
      timeout: 5000,
    })
    .catch(() => {});
}

/**
 * ⚠️ `networkidle` COM PRAZO CURTO (F3.12e). Sem prazo, ele espera para sempre (o padrão do
 * Playwright é 0): o teste travou 229 s em Configurações › Comunicação a 768 px com NENHUM
 * pedido de rede no ar depois do clique (trace da g1). O `networkidle` da página espera também
 * o de cada iframe, e a prévia do e-mail é um `<iframe srcDoc sandbox="">`: de vez em quando o
 * dele nunca chega. Não era um poll. A espera de verdade é a `aguardarTelaMontada`; esta é só
 * um respiro, e passa adiante no prazo.
 */
const ESPERA_DA_REDE = 5000;

/**
 * ⚠️ `networkidle` NÃO ESPERA A TELA NOVA — e por isso este teste ficou intermitente.
 *
 * `waitForLoadState('networkidle')` responde na hora se a página JÁ passou por esse
 * estado desde o carregamento — e passou, no login. Trocar de tela pela barra lateral
 * não é carregamento de página. Resultado: a Caixa (tela antiga) era medida ainda em
 * "Carregando..." (o módulo dela é carregado sob demanda) e passava; só quando a suíte
 * anterior tinha deixado o módulo em cache a Caixa aparecia a tempo e o estouro real
 * de +6px no tablet surgia — 1 rodada em 3, sem mudança nenhuma no código.
 *
 * Medir a tela de carregamento é verde falso. Aqui a tela precisa estar montada.
 */
async function aguardarTelaMontada(page: Page) {
  await expect(page.locator('main')).not.toContainText(/Carregando/, { timeout: 20000 });
}

async function medirUmaVez(page: Page) {
  return page.evaluate(() => {
    const limite = document.documentElement.clientWidth;
    const TOLERANCIA = 2; // arredondamento de subpixel não é defeito

    const rolaNaHorizontal = (el: Element) => {
      const overflow = getComputedStyle(el as HTMLElement).overflowX;
      return overflow === 'auto' || overflow === 'scroll';
    };

    let pior = { excesso: 0, descricao: '' };

    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const caixa = el.getBoundingClientRect();
      if (caixa.width === 0 || caixa.height === 0) continue;

      const excesso = Math.round(caixa.right - limite);
      if (excesso <= TOLERANCIA) continue;

      /**
       * ⚠️ GAVETA FECHADA NÃO É CONTEÚDO PERDIDO.
       *
       * Painel lateral que desliza fica ESTACIONADO fora da tela quando fechado
       * (`aside.fixed.inset-y-0.right-0`, 260px além da borda). É padrão, não
       * defeito — e a primeira versão acusava, mas só às vezes: dependia de um
       * teste anterior ter deixado o painel montado. Vermelho que aparece e some
       * conforme a ordem da suíte é o que ensina o time a ignorar vermelho.
       *
       * A distinção: gaveta fechada fica INTEIRAMENTE fora (começa na borda ou
       * depois dela); conteúdo clipado ATRAVESSA a borda — começa visível e o resto
       * some. Só o segundo é perda.
       */
      if (caixa.left >= limite - TOLERANCIA) continue;

      const estilo = getComputedStyle(el);
      if (estilo.visibility === 'hidden' || estilo.opacity === '0') continue;
      // Decorativo e escondido de leitor de tela não é conteúdo perdido.
      if (el.closest('[aria-hidden="true"]')) continue;

      // Alcançável por rolagem de algum ancestral? Então está tudo certo.
      let alcancavel = false;
      let pai: Element | null = el.parentElement;
      while (pai && pai !== document.body) {
        if (rolaNaHorizontal(pai)) { alcancavel = true; break; }
        pai = pai.parentElement;
      }
      if (alcancavel) continue;

      if (excesso > pior.excesso) {
        const classes = String(el.className || '').split(/\s+/).slice(0, 3).join('.');
        pior = {
          excesso,
          descricao: `${el.tagName.toLowerCase()}${classes ? '.' + classes : ''}`.slice(0, 70),
        };
      }
    }

    return { sobra: pior.excesso, culpado: pior.descricao };
  });
}

/**
 * SÓ CONTA O QUE PERSISTE — duas medidas, mesmo culpado nas duas.
 *
 * Esperar `document.getAnimations()` ajudou, mas não bastou: sobrava 1 reprovação a
 * cada 3 rodadas, sempre no painel lateral da Caixa (tela antiga) e sempre com número
 * diferente (+260px, +206px, +58px). Valor que muda a cada rodada é a assinatura de
 * estado transitório, e o estado dependia do que o teste ANTERIOR da suíte tinha
 * deixado aberto.
 *
 * Duas amostras com um intervalo curto resolvem sem depender de saber quais
 * animações existem: o que está de passagem some entre uma e outra; o que está
 * realmente fora da borda continua lá. Perder um defeito que dure menos de 400ms é
 * um preço barato — vermelho intermitente custa mais, porque ensina a ignorar o
 * vermelho.
 */
async function medirEstouro(page: Page) {
  const primeira = await medirUmaVez(page);
  if (primeira.sobra === 0) return primeira;

  await page.waitForTimeout(400);
  const segunda = await medirUmaVez(page);

  if (segunda.culpado !== primeira.culpado) return { sobra: 0, culpado: '' };
  return segunda;
}

/**
 * PENDÊNCIAS CONHECIDAS — mesmo desenho da varredura WCAG e da matriz de
 * autorização: o que está aqui é dívida aceita e visível; o que não está reprova.
 */
const PENDENCIAS: Array<{ tela: string; largura: string; motivo: string }> = [];

function ehPendencia(e: Estouro) {
  return PENDENCIAS.some(p => p.tela === e.tela && p.largura === e.largura);
}

test('nada fica inalcançável fora da borda, em nenhuma largura', async ({ page }) => {
  test.setTimeout(240000);
  await loginWithPassword(page, loginEmail, loginPassword);

  const telas = await descobrirTelas(page);
  expect(telas).toEqual(['Início', 'Gestão', 'Financeiro', 'Indicadores', 'Triagem', 'Terceiros', 'Catálogo', 'Configurações']);

  const estouros: Estouro[] = [];
  const medidas: Array<Record<string, string>> = [];

  for (const tela of telas) {
    const linha: Record<string, string> = { tela };
    for (const { nome, largura, altura } of LARGURAS) {
      await page.setViewportSize({ width: largura, height: altura });
      await irPara(page, tela);
      await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
      await aguardarTelaMontada(page);
      await aguardarAnimacoes(page);

      const { sobra, culpado } = await medirEstouro(page);
      linha[nome] = sobra > 0 ? `+${sobra}px` : 'ok';
      if (sobra > 0) estouros.push({ tela, largura: nome, sobra, culpado });
    }
    medidas.push(linha);
  }

  // CONFIGURAÇÕES TEM ABAS (F3.8), e os menus só levam à primeira: as outras são medidas
  // aqui, cada uma como se fosse uma tela ("Configurações › Território"…).
  await irPara(page, 'Configurações');
  const secoes = page.getByRole('navigation', { name: 'Seções de Configurações' });
  const abas = (await secoes.getByRole('button').allInnerTexts()).slice(1);
  expect(abas.length, 'o Admin precisa ter abas além da primeira em Configurações').toBeGreaterThan(3);
  for (const aba of abas) {
    const linha: Record<string, string> = { tela: `Configurações › ${aba}` };
    for (const { nome, largura, altura } of LARGURAS) {
      await page.setViewportSize({ width: largura, height: altura });
      await irPara(page, 'Configurações');
      await secoes.getByRole('button', { name: aba, exact: true }).click();
      await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
      await aguardarTelaMontada(page);
      await aguardarAnimacoes(page);
      const { sobra, culpado } = await medirEstouro(page);
      linha[nome] = sobra > 0 ? `+${sobra}px` : 'ok';
      if (sobra > 0) estouros.push({ tela: linha.tela, largura: nome, sobra, culpado });
    }
    medidas.push(linha);
  }

  // A barra do topo com o menu da conta aberto: o painel pende do canto direito.
  const comMenu: Record<string, string> = { tela: 'Gestão › menu da conta' };
  for (const { nome, largura, altura } of LARGURAS) {
    await page.setViewportSize({ width: largura, height: altura });
    await irPara(page, 'Gestão');
    await aguardarTelaMontada(page);
    await botaoDaConta(page).click();
    const { sobra, culpado } = await medirEstouro(page);
    comMenu[nome] = sobra > 0 ? `+${sobra}px` : 'ok';
    if (sobra > 0) estouros.push({ tela: comMenu.tela, largura: nome, sobra, culpado });
    await page.keyboard.press('Escape');
  }
  medidas.push(comMenu);

  console.log('\n── conteúdo fora da borda, por tela e largura ──');
  console.table(medidas);

  if (estouros.length > 0) {
    console.log('── quem está estourando ──');
    console.table(estouros);
  }

  const novos = estouros.filter(e => !ehPendencia(e));
  expect(
    novos,
    `conteúdo inalcançável fora da borda: ${novos
      .map(e => `${e.tela} em ${e.largura} (+${e.sobra}px, ${e.culpado})`)
      .join(' | ')}`
  ).toEqual([]);
});

/** As telas do Usuario (o solicitante, muitas vezes no celular): as mesmas quatro larguras. */
test('nada fica inalcançável fora da borda nas telas do Usuario', async ({ page }) => {
  test.setTimeout(120000);
  await loginWithPassword(page, usuarioEmail, loginPassword);
  const telas = await descobrirTelas(page);
  expect(telas).toEqual(['Minhas solicitações', 'Indicadores']);

  const estouros: Estouro[] = [];
  for (const tela of telas) {
    for (const { nome, largura, altura } of LARGURAS) {
      await page.setViewportSize({ width: largura, height: altura });
      await irPara(page, tela);
      await aguardarTelaMontada(page);
      await aguardarAnimacoes(page);
      const { sobra, culpado } = await medirEstouro(page);
      if (sobra > 0) estouros.push({ tela, largura: nome, sobra, culpado });
    }
  }
  const novos = estouros.filter(e => !ehPendencia(e));
  expect(novos, `conteúdo inalcançável fora da borda: ${novos.map(e => `${e.tela} em ${e.largura} (+${e.sobra}px, ${e.culpado})`).join(' | ')}`).toEqual([]);
});

/**
 * O CABEÇALHO DA OS ABERTA DEPENDE DA OS — então mede com cada uma delas.
 *
 * A varredura acima só vê a tela sem OS escolhida. Foi assim que o estouro de +6px no
 * tablet aparecia e sumia na Caixa: com `#OS-99501 Fixture E2E - pagame…` na aba, o bloco
 * da direita ("Painel da OS" + quem está logado) era empurrado para fora da borda; com
 * `#OS-0001 Lâmpada…`, cabia. O conteúdo do cabeçalho é dado, não layout — então o teste
 * percorre a lista.
 *
 * F3.12 (g1): era a Caixa, que sai na virada; agora é o painel da Gestão, no mesmo tablet.
 * (O teste de baixo mede o painel nas larguras do escritório, com as 6 primeiras OS.)
 */
test('o cabeçalho da OS aberta na Gestão cabe no tablet com qualquer OS', async ({ page }) => {
  test.setTimeout(240000);
  await loginWithPassword(page, loginEmail, loginPassword);
  await page.setViewportSize({ width: 768, height: 1024 });
  await irPara(page, 'Gestão');
  await aguardarTelaMontada(page);

  const linhas = page.locator('table tbody tr[data-os]');
  await expect.poll(() => linhas.count(), { timeout: 20000 }).toBeGreaterThan(3);
  const ids = await linhas.evaluateAll(trs => trs.map(tr => tr.getAttribute('data-os') || ''));

  const estouros: string[] = [];
  for (const id of ids) {
    await page.locator(`tr[data-os="${id}"] button`).first().click();
    await expect(page.getByRole('region', { name: `OS ${id}` }).getByRole('heading', { name: id, level: 2 })).toBeVisible({ timeout: 20000 });
    await aguardarAnimacoes(page);
    const { sobra, culpado } = await medirEstouro(page);
    if (sobra > 0) estouros.push(`${id} (+${sobra}px, ${culpado})`);
  }

  expect(estouros, `cabeçalho fora da borda no tablet com: ${estouros.join(' | ')}`).toEqual([]);
});

/**
 * ⚠️ TEXTO CORTADO NÃO É ELEMENTO FORA DA BORDA. O painel da Gestão corta a horizontal
 * (`overflow-x-hidden`) e as colunas do detalhe são `minmax(0,1fr)`: a CAIXA do `dd`
 * cabe, e um e-mail de 140 letras sem espaço passa por cima dela e some no corte. A
 * medida por elemento ficava verde com 1100px de texto inalcançável (auditor, F2.1b).
 * Aqui mede-se o TEXTO, pelos retângulos de um `Range`, contra a borda do painel.
 *
 * Fica de fora o que se corta de propósito, com reticências (`text-overflow: ellipsis`):
 * ali o corte é o desenho, e o título leva o texto inteiro.
 */
async function medirTextoNoPainel(page: Page, id: string) {
  return page.evaluate(id => {
    const painel = document.querySelector(`section[aria-label="OS ${id}"]`);
    if (!painel) return { sobra: -1, culpado: 'painel não achado' };
    const borda = painel.getBoundingClientRect().right;
    const reticencias = (el: Element) => {
      for (let p: Element | null = el; p && p !== painel; p = p.parentElement) {
        if (getComputedStyle(p).textOverflow === 'ellipsis') return true;
      }
      return false;
    };
    let pior = { sobra: 0, culpado: '' };
    const andador = document.createTreeWalker(painel, NodeFilter.SHOW_TEXT);
    for (let no = andador.nextNode(); no; no = andador.nextNode()) {
      const pai = no.parentElement;
      if (!pai || !no.textContent?.trim()) continue;
      if (pai.closest('[aria-hidden="true"], .sr-only')) continue;
      const detalhe = pai.closest('details');
      if (detalhe && !detalhe.open && !pai.closest('summary')) continue;
      if (reticencias(pai)) continue;
      const faixa = document.createRange();
      faixa.selectNodeContents(no);
      for (const r of Array.from(faixa.getClientRects())) {
        const sobra = Math.round(r.right - borda);
        if (sobra > 2 && sobra > pior.sobra) pior = { sobra, culpado: `${pai.tagName.toLowerCase()} "${no.textContent.slice(0, 30)}"` };
      }
    }
    return pior;
  }, id);
}

/**
 * A GESTÃO NOVA COM O PAINEL DA OS ABERTO (F2.1b). A varredura acima mede a tela sem
 * OS escolhida; o painel tira de 360 a 460px da lista e traz texto de gente (assunto,
 * e-mail, nome do responsável, corpo de e-mail). Mede nas larguras do escritório, com o
 * detalhe aberto, percorrendo as primeiras OS: o conteúdo é dado, não layout.
 */
test('a Gestão nova com o painel aberto cabe no notebook e no 1024', async ({ page }) => {
  test.setTimeout(180000);
  await loginWithPassword(page, loginEmail, loginPassword);
  await irPara(page, 'Gestão');
  await expect(page.getByRole('heading', { name: 'Gestão', exact: true })).toBeVisible();
  const linhas = page.locator('table tbody tr[data-os]');
  await expect.poll(() => linhas.count()).toBeGreaterThan(0);

  const estouros: string[] = [];
  for (const largura of [1366, 1280, 1024]) {
    await page.setViewportSize({ width: largura, height: 768 });
    const total = Math.min(await linhas.count(), 6);
    for (let i = 0; i < total; i++) {
      const id = (await linhas.nth(i).getAttribute('data-os'))!;
      await linhas.nth(i).getByRole('button').first().click();
      const painel = page.getByRole('region', { name: `OS ${id}` });
      await expect(painel).toBeVisible();
      const detalhe = painel.locator('details');
      if (!(await detalhe.evaluate(d => (d as HTMLDetailsElement).open))) await painel.getByText('Detalhe da OS').click();
      await aguardarAnimacoes(page);
      const { sobra, culpado } = await medirEstouro(page);
      if (sobra > 0) estouros.push(`${largura}px ${id} (+${sobra}px, ${culpado})`);
      const texto = await medirTextoNoPainel(page, id);
      if (texto.sobra !== 0) estouros.push(`${largura}px ${id} texto (+${texto.sobra}px, ${texto.culpado})`);
    }
  }
  expect(estouros, `painel da Gestão fora da borda: ${estouros.join(' | ')}`).toEqual([]);
});

/**
 * DADO HOSTIL: texto de gente sem espaço, de 100 a 260 caracteres, em todo campo que o
 * painel mostra (assunto, e-mail, CC, nome, local, equipe, classificação, responsável,
 * "quando anda") e um corpo de e-mail com URL comprida. Os dados do seed são curtos e
 * não provariam nada. Nos dois temas: a largura não depende da cor, mas a fonte carregada
 * e o tema são o que a pessoa vê.
 */
const HOSTIL = 'OS-99535';
const W = (n: number) => 'W'.repeat(n);

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste semeia a OS de texto hostil.');
  }
  const nome = 'serv3-e2e-largura';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function semearHostil() {
  const agora = Date.now();
  const email = 'w'.repeat(120) + '@unichristus.edu.br';
  const url = 'https://exemplo.unichristus.edu.br/' + 'a'.repeat(260);
  const ref = db().collection('tickets').doc(HOSTIL);
  await db().recursiveDelete(ref);
  await ref.set({
    id: HOSTIL,
    trackingToken: 'trk_os99535',
    subject: 'Assunto' + W(220),
    requester: 'Maria' + W(120),
    requesterEmail: email,
    requesterCcEmails: [email, 'cc' + email, 'outro' + email],
    type: 'Manutenção Predial Estrutural',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pql3',
    sede: 'PQL3',
    sector: 'Setor' + W(100),
    location: 'Sala' + W(100),
    priority: 'Alta',
    assignedTeam: 'Equipe' + W(100),
    macroServiceName: 'Macro' + W(80),
    serviceCatalogName: 'Servico' + W(80),
    waterIssue: true,
    status: 'Aguardando Orçamento',
    time: new Date(agora),
    createdAt: new Date(agora),
    updatedAt: new Date(agora),
    stageEnteredAt: new Date(agora - 4000 * 86_400_000),
    responsible: { name: 'Responsavel' + W(100), email: 'resp' + 'w'.repeat(80) + '@unichristus.edu.br' },
    nextAction: { what: 'Ligar' + W(150), dueAt: new Date(agora - 86_400_000), ownerName: 'Dono' + W(80), ownerEmail: 'dono@test.local' },
    history: Array.from({ length: 4 }, (_, i) => ({
      id: `h-hostil-${i}`,
      type: i === 1 ? 'internal' : 'customer',
      visibility: i === 1 ? 'internal' : 'public',
      sender: 'Remetente' + W(90),
      time: new Date(agora - (5 - i) * 3_600_000),
      text: `Veja ${url} e ${W(200)}`,
    })),
  });
}

for (const tema of ['official', 'dark']) {
  test(`o painel da Gestão com texto hostil cabe, tema ${tema}`, async ({ page }) => {
    test.setTimeout(120000);
    await semearHostil();
    try {
      await page.addInitScript(t => window.localStorage.setItem('serv3-theme', t), tema);
      await loginWithPassword(page, loginEmail, loginPassword);
      await page.goto(`/?view=gestao&os=${HOSTIL}`);
      const painel = page.getByRole('region', { name: `OS ${HOSTIL}` });
      await expect(painel.getByText('Quando anda')).toBeVisible({ timeout: 20000 });
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(tema);

      const estouros: string[] = [];
      for (const largura of [1366, 1280, 1024]) {
        await page.setViewportSize({ width: largura, height: 768 });
        if (!(await painel.locator('details').evaluate(d => (d as HTMLDetailsElement).open))) {
          await painel.getByText('Detalhe da OS').click();
        }
        // Os dois modos do compositor (F2.1c): o do solicitante escreve o e-mail e as cópias hostis.
        for (const modo of ['Nota interna', 'Solicitante']) {
          // O rádio fica escondido e a placa é o rótulo: clica-se nela, como a pessoa faz.
          await painel.locator('label').filter({ has: page.getByRole('radio', { name: modo }) }).click();
          await expect(painel.getByRole('radio', { name: modo })).toBeChecked();
          await aguardarAnimacoes(page);
          const elemento = await medirEstouro(page);
          if (elemento.sobra > 0) estouros.push(`${largura}px ${modo} elemento (+${elemento.sobra}px, ${elemento.culpado})`);
          const texto = await medirTextoNoPainel(page, HOSTIL);
          if (texto.sobra !== 0) estouros.push(`${largura}px ${modo} texto (+${texto.sobra}px, ${texto.culpado})`);
        }
      }
      expect(estouros, `texto hostil fora do painel: ${estouros.join(' | ')}`).toEqual([]);
    } finally {
      await db().recursiveDelete(db().collection('tickets').doc(HOSTIL));
    }
  });
}

test('a porta pública cabe no celular', async ({ page }) => {
  // O formulário público é usado do celular, em pé, por quem está olhando o
  // problema na parede. É a largura que mais importa dele.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
  await aguardarAnimacoes(page);

  const login = await medirEstouro(page);
  expect(login.sobra, `o login joga ${login.sobra}px fora da borda (${login.culpado})`).toBe(0);

  await page.getByRole('button', { name: /abrir chamado/i }).click();
  await expect(page.getByRole('heading', { name: 'Nova Ordem de Serviço' })).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: ESPERA_DA_REDE }).catch(() => {});
  await aguardarAnimacoes(page);

  const formulario = await medirEstouro(page);
  expect(
    formulario.sobra,
    `o formulário público joga ${formulario.sobra}px fora da borda (${formulario.culpado})`
  ).toBe(0);
});
