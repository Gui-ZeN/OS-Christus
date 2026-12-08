import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ATRASO_DO_HISTORICO_MS,
  criarGatilhoDoHistorico,
  precisaDaPrimeiraPagina,
} from '../../src/hooks/gatilhoDoHistorico';

/**
 * O HISTÓRICO DA OS NA GESTÃO (F2.1b): quando a primeira página é pedida ao servidor.
 * O J/K anda uma OS por tecla; só a OS em que a pessoa para pode virar pedido.
 */
describe('precisaDaPrimeiraPagina', () => {
  it('só a OS migrada para a subcoleção, e só antes da primeira página chegar', () => {
    expect(precisaDaPrimeiraPagina({ historySubcollectionReady: true })).toBe(true);
    expect(precisaDaPrimeiraPagina({ historySubcollectionReady: false })).toBe(false);
    expect(precisaDaPrimeiraPagina({})).toBe(false);
    expect(
      precisaDaPrimeiraPagina({ historySubcollectionReady: true, historyPagination: { nextCursor: 'c', isComplete: false } })
    ).toBe(false);
    expect(
      precisaDaPrimeiraPagina({ historySubcollectionReady: true, historyPagination: { nextCursor: null, isComplete: true } })
    ).toBe(false);
    expect(precisaDaPrimeiraPagina(null)).toBe(false);
  });
});

describe('criarGatilhoDoHistorico', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('J/K por cinco OS em sequência rápida: um pedido só, o da OS em que parou', async () => {
    const buscar = vi.fn(async () => {});
    const gatilho = criarGatilhoDoHistorico(buscar);
    for (const id of ['OS-0001', 'OS-0002', 'OS-0003', 'OS-0004', 'OS-0005']) {
      gatilho.mirar(id);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(buscar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS);
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(buscar).toHaveBeenCalledWith('OS-0005');
  });

  it('o pedido sai só depois do atraso, nem antes', async () => {
    const buscar = vi.fn(async () => {});
    const gatilho = criarGatilhoDoHistorico(buscar);
    gatilho.mirar('OS-0001');
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS - 1);
    expect(buscar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it('mirar nenhuma (fechar o painel) cancela o pedido que ia sair', async () => {
    const buscar = vi.fn(async () => {});
    const gatilho = criarGatilhoDoHistorico(buscar);
    gatilho.mirar('OS-0001');
    gatilho.mirar(null);
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS * 3);
    expect(buscar).not.toHaveBeenCalled();
  });

  it('parar (a tela saiu) cancela o pedido que ia sair', async () => {
    const buscar = vi.fn(async () => {});
    const gatilho = criarGatilhoDoHistorico(buscar);
    gatilho.mirar('OS-0001');
    gatilho.parar();
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS * 3);
    expect(buscar).not.toHaveBeenCalled();
  });

  it('a mesma OS com o pedido ainda no ar não sai de novo; depois da resposta, sai', async () => {
    let responder: () => void = () => {};
    const buscar = vi.fn(() => new Promise<void>(resolve => (responder = resolve)));
    const gatilho = criarGatilhoDoHistorico(buscar);
    gatilho.mirar('OS-0001');
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS);
    expect(buscar).toHaveBeenCalledTimes(1);

    // K e J de volta para ela antes da resposta.
    gatilho.mirar('OS-0002');
    gatilho.mirar('OS-0001');
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS);
    expect(buscar).toHaveBeenCalledTimes(1);

    responder();
    await vi.advanceTimersByTimeAsync(0);
    gatilho.mirar('OS-0001');
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS);
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  it('uma falha que escapa de `buscar` libera a OS para a próxima tentativa', async () => {
    const buscar = vi.fn(async () => {
      throw new Error('rede');
    });
    const gatilho = criarGatilhoDoHistorico(buscar);
    gatilho.mirar('OS-0001');
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS);
    gatilho.mirar('OS-0001');
    await vi.advanceTimersByTimeAsync(ATRASO_DO_HISTORICO_MS);
    expect(buscar).toHaveBeenCalledTimes(2);
  });
});
