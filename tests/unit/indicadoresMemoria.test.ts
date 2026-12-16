import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gravarMemoria, lerMemoria } from '../../src/views/indicadores/memoria';
import { filtrosVazios } from '../../src/views/indicadores/painel';
import { PERIODO_PADRAO } from '../../src/views/indicadores/periodo';

/**
 * A MEMÓRIA DOS FILTROS (F3.10): o que sai do localStorage é desconfiado como qualquer
 * entrada, e é por pessoa. O ambiente dos testes é node: o `window.localStorage` é um mapa.
 */
const guardado = new Map<string, string>();
const g = globalThis as unknown as { window?: unknown };
beforeEach(() => {
  guardado.clear();
  g.window = {
    localStorage: {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => void guardado.set(k, v),
    },
  };
});
afterEach(() => {
  delete g.window;
});

describe('a memória dos Indicadores', () => {
  it('grava e lê de volta, por pessoa', () => {
    const memoria = { periodo: { ...PERIODO_PADRAO, modo: 'meses' as const, meses: ['2026-10'] }, filtros: { ...filtrosVazios(), sede: ['PQL3'] } };
    gravarMemoria('Ana@X.com', memoria);
    expect(lerMemoria('ana@x.com')).toEqual(memoria);
    expect(lerMemoria('bia@x.com')).toEqual({ periodo: PERIODO_PADRAO, filtros: filtrosVazios() });
    expect([...guardado.keys()]).toEqual(['serv3-indicadores:ana@x.com']);
  });

  it('lixo vira o padrão, sem quebrar a tela', () => {
    guardado.set('serv3-indicadores:a@x', '{não é json');
    expect(lerMemoria('a@x')).toEqual({ periodo: PERIODO_PADRAO, filtros: filtrosVazios() });
    guardado.set('serv3-indicadores:a@x', JSON.stringify({ periodo: 'x', filtros: { sede: 'PQL3', etapa: [1, null, '', 'Em análise'], outro: ['y'] } }));
    expect(lerMemoria('a@x')).toEqual({ periodo: PERIODO_PADRAO, filtros: { ...filtrosVazios(), etapa: ['Em análise'] } });
  });

  it('cada filtro para em 200 valores, e repetição conta uma vez', () => {
    const muitos = Array.from({ length: 300 }, (_, i) => `S${i}`);
    guardado.set('serv3-indicadores:a@x', JSON.stringify({ filtros: { sede: [...muitos, 'S0'] } }));
    expect(lerMemoria('a@x').filtros.sede).toEqual(muitos.slice(0, 200));
  });

  it('sem pessoa não lê nem grava', () => {
    gravarMemoria('  ', { periodo: PERIODO_PADRAO, filtros: { ...filtrosVazios(), sede: ['X'] } });
    expect(guardado.size).toBe(0);
    expect(lerMemoria('')).toEqual({ periodo: PERIODO_PADRAO, filtros: filtrosVazios() });
  });
});
