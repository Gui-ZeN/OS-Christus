import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * O CONTEXTO NÃO CARREGA O CATÁLOGO (corte A de 16/12/2026).
 *
 * O `AppProvider` monta em TODA página, inclusive nas públicas (formulário, rastreio,
 * avaliação), e pedia o `/api/catalog` na montagem — ~161 leituras do Firestore por carga —
 * para guardar num estado que ninguém lia (`const [, setCatalogRegions]`).
 *
 * Prova estática, porque os unitários rodam em Node sem DOM para montar o provedor: o
 * arquivo não pode chamar `fetchCatalog` (nem importá-lo). O único uso do módulo do
 * catálogo que resta é limpar o guardado na troca de login.
 */
const fonte = readFileSync(resolve(__dirname, '../../src/context/AppContext.tsx'), 'utf8');
const semComentarios = fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('AppContext e o catálogo', () => {
  it('não chama nem importa fetchCatalog', () => {
    expect(semComentarios).not.toMatch(/\bfetchCatalog\b/);
  });

  it('não guarda regiões nem sedes do catálogo em estado', () => {
    expect(semComentarios).not.toMatch(/setCatalogRegions|setCatalogSites/);
  });

  it('limpa o catálogo guardado quando a pessoa muda (login, troca, saída)', () => {
    expect(semComentarios).toMatch(/limparCacheDoCatalogo\(\);\s*\}, \[currentUserEmail\]\)/);
  });
});
