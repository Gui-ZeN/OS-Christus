import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { desligarNovidades } from './e2e/login';

/**
 * PRINTS E MEDIDAS DO TRIAR (F3.5), fora do CI: 1366, 1024 e 390 px, com o axe no modal,
 * os alvos de clique (≥ 24 px) e o contorno de foco no Tab. As imagens vão para `prints/`
 * (no .gitignore), para conferir a olho.
 */
const adminEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const password = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';
const ID = 'OS-99851';
const EDITAR = 'OS-99852';

function db() {
  const nome = 'serv3-e2e-print-triar';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

async function semear(id: string, extra: Record<string, unknown>) {
  const agora = new Date();
  await db().recursiveDelete(db().collection('tickets').doc(id));
  await db().collection('tickets').doc(id).set({
    id,
    trackingToken: `trk_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    subject: 'Goteira no TELHADO e no banheiro do 2º andar',
    requester: 'Solicitante E2E',
    requesterEmail: 'solicitante@test.local',
    regionId: 'universidade',
    region: 'Universidade',
    siteId: 'pql3',
    sede: 'PQL3',
    sector: 'E-mail',
    priority: 'Trivial',
    status: 'Nova OS',
    assignedTeam: '',
    vendorIds: [],
    time: agora,
    createdAt: agora,
    updatedAt: agora,
    stageEnteredAt: agora,
    history: [{ id: `h-${id}`, type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    ...extra,
  });
}

async function entrar(page: Page, id: string) {
  await page.addInitScript(() => {
    const storage = window.localStorage;
    const original = storage.getItem.bind(storage);
    storage.getItem = (key: string) => (key.startsWith('os-christus-release-seen:') ? '1' : original(key));
  });
  // A tela chega por link, sem o `loginWithPassword`: as Novidades (F3.12) ficam desligadas aqui.
  await desligarNovidades(page);
  await page.goto(`/?view=gestao&os=${id}`);
  await page.getByLabel('E-mail institucional').fill(adminEmail);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /acessar o sistema/i }).click();
  await expect(page.getByRole('region', { name: `OS ${id}` })).toBeVisible({ timeout: 20000 });
}

/** Controles do modal com menos de 24 × 24 px (WCAG 2.5.8). */
async function alvosPequenos(page: Page, raiz: string) {
  return page.$$eval(`${raiz} button, ${raiz} select, ${raiz} input:not(.sr-only):not([type=checkbox]), ${raiz} label:has(input.sr-only), ${raiz} label:has(input[type=checkbox])`, els =>
    els
      .map(el => {
        const r = el.getBoundingClientRect();
        return { texto: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) };
      })
      .filter(a => a.w > 0 && (a.w < 24 || a.h < 24))
  );
}

for (const [largura, altura] of [
  [1366, 768],
  [1024, 768],
  [390, 844],
] as const) {
  test(`Triar a ${largura}px: print, axe, alvos e foco`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: altura });
    await semear(ID, {});
    await entrar(page, ID);
    await page.screenshot({ path: `prints/triar-lista-${largura}.png` });
    await page.getByRole('button', { name: 'Triar', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: `Triar ${ID}` });
    await expect(dialogo.getByText('Carregando as equipes…')).toHaveCount(0, { timeout: 15000 });
    await page.screenshot({ path: `prints/triar-modal-${largura}.png` });

    // O que pede ação aparece sem rolar no notebook: o Aceitar está dentro da janela.
    const aceitar = dialogo.getByRole('button', { name: 'Aceitar · Em análise' });
    const caixa = await aceitar.boundingBox();
    expect(caixa && caixa.y + caixa.height <= altura, 'Aceitar à vista sem rolar').toBe(true);

    const axe = await new AxeBuilder({ page }).include('dialog[open]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    const graves = axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
    console.log(`[${largura}] axe:`, JSON.stringify(graves.map(v => ({ id: v.id, alvo: v.nodes.map(n => n.target.join(' ')).slice(0, 4) }))));
    expect(graves).toEqual([]);

    const pequenos = await alvosPequenos(page, 'dialog[open]');
    console.log(`[${largura}] alvos < 24px:`, JSON.stringify(pequenos));
    expect(pequenos).toEqual([]);

    // Tab de verdade: cada parada tem contorno visível (outline ou o anel do rádio).
    const semContorno: string[] = [];
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return null;
        const alvo = el.matches('input.sr-only') ? (el.closest('label') as HTMLElement) : el;
        const estilo = getComputedStyle(alvo);
        return { nome: (alvo.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30), contorno: estilo.outlineStyle !== 'none' && parseFloat(estilo.outlineWidth) > 0 };
      });
      if (info && !info.contorno) semContorno.push(info.nome);
    }
    console.log(`[${largura}] sem contorno no Tab:`, JSON.stringify(semContorno));
    expect(semContorno).toEqual([]);

    // O pedido de "falta" e o "mais…" aberto.
    await page.getByRole('button', { name: 'mais…' }).click();
    await page.screenshot({ path: `prints/triar-mais-${largura}.png` });
    await aceitar.click();
    await page.screenshot({ path: `prints/triar-falta-${largura}.png` });
  });
}

test('Editar OS com ambiente e andar, a 1366 e 1024', async ({ page }) => {
  await semear(EDITAR, { status: 'Em andamento', ambientes: ['telhado', 'banheiro'], andar: '2', priority: 'Alta', assignedTeam: 'Construtora' });
  for (const largura of [1366, 1024]) {
    await page.setViewportSize({ width: largura, height: 768 });
    if (largura === 1366) await entrar(page, EDITAR);
    await page.getByRole('region', { name: `OS ${EDITAR}` }).getByRole('button', { name: 'Editar', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: 'Editar OS' });
    await expect(dialogo.getByLabel('Equipe responsável')).toBeEnabled({ timeout: 15000 });
    await page.screenshot({ path: `prints/editar-local-${largura}.png` });
    const pequenos = await alvosPequenos(page, 'dialog[open]');
    console.log(`[editar ${largura}] alvos < 24px:`, JSON.stringify(pequenos));
    await page.keyboard.press('Escape');
    await expect(dialogo).toHaveCount(0);
  }
  await page.screenshot({ path: 'prints/painel-nome-1024.png' });
});

test.afterAll(async () => {
  for (const id of [ID, EDITAR]) await db().recursiveDelete(db().collection('tickets').doc(id));
});
