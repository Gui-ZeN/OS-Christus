import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * CONTRASTE DA SINALIZAÇÃO (remodelamento, 12/2026).
 *
 * Na Sinalização de Obra a cor É o estado: amarelo atenção, vermelho travada,
 * verde concluída, azul ação. Cada cor tem DOIS usos, e cada uso é um par:
 *   - a placa cheia com rótulo em cima  → `sobre-X` contra `X`;
 *   - o texto e o ícone soltos na página → `tinta`, `tinta-2` contra `chao` e `placa`.
 * Este teste relê `src/index.css` e refaz a conta nos dois temas. Mesma lição do
 * dourado (contrasteDoAcento): um tom trocado "só para ficar bonito" quebra aqui.
 */

const CSS = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
const MINIMO = 4.5; // WCAG 1.4.3, texto normal: os rótulos das placas têm 12 a 14 px.
const TEMAS = ['official', 'dark'] as const;

function canal(v: number) {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function luminancia(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}
function contraste(a: string, b: string) {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

function tokens(tema: string): Record<string, string> {
  const blocos: string[] = CSS.match(/[^{}]*\{[^{}]*\}/g) ?? [];
  const bloco = blocos.find(b => b.includes(`[data-theme="${tema}"]`) && b.includes('--sv-chao:'));
  if (!bloco) throw new Error(`não achei os tokens da Sinalização do tema "${tema}"`);
  return Object.fromEntries([...bloco.matchAll(/--sv-([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(([, n, v]) => [n, v]));
}

const PARES: Array<[string, string, string]> = [
  ['tinta', 'chao', 'texto principal na página'],
  ['tinta', 'placa', 'texto principal no painel'],
  ['tinta-2', 'chao', 'texto secundário na página'],
  ['tinta-2', 'placa', 'texto secundário no painel'],
  ['sobre-amarelo', 'amarelo', 'rótulo na placa amarela'],
  ['sobre-vermelho', 'vermelho', 'rótulo na placa vermelha'],
  ['sobre-verde', 'verde', 'rótulo na placa verde'],
  ['sobre-azul', 'azul', 'rótulo no botão azul'],
  ['azul', 'placa', 'ação azul como texto'],
  ['vermelho', 'placa', 'aviso vermelho como texto'],
  ['topo-tinta', 'topo', 'texto no topo'],
];

describe.each(TEMAS)('Sinalização, tema %s', tema => {
  const t = tokens(tema);
  it.each(PARES)('%s sobre %s (%s) passa 4,5:1', (frente, fundo) => {
    expect(t[frente], `--sv-${frente}`).toBeTruthy();
    expect(t[fundo], `--sv-${fundo}`).toBeTruthy();
    expect(contraste(t[frente], t[fundo])).toBeGreaterThanOrEqual(MINIMO);
  });

  // A régua forte delimita controles (WCAG 1.4.11 pede 3:1 para componente de interface).
  it('a régua forte dos controles passa 3:1 contra o chão e a placa', () => {
    expect(contraste(t['regua-forte'], t.chao)).toBeGreaterThanOrEqual(3);
    expect(contraste(t['regua-forte'], t.placa)).toBeGreaterThanOrEqual(3);
  });
});
