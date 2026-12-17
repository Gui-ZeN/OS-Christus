import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECARGA_DA_FILA_MS, ligarRecargaDaFila } from '../../src/views/triagem/recargaDaFila';

/** A RECARGA DA TRIAGEM ABERTA (F3.12): a cada minuto e no foco, parada com a pessoa ociosa. */
const MIN = 60_000;
const visivel = () => true;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ligarRecargaDaFila', () => {
  it('ativa: relê a cada minuto e no foco, e não relê ao ligar', () => {
    const recarregar = vi.fn();
    const janela = new EventTarget();
    const desligar = ligarRecargaDaFila(recarregar, { ocioso: false, voltando: false }, janela, visivel);
    expect(RECARGA_DA_FILA_MS).toBe(MIN);
    expect(recarregar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3 * MIN);
    expect(recarregar).toHaveBeenCalledTimes(3);
    janela.dispatchEvent(new Event('focus'));
    expect(recarregar).toHaveBeenCalledTimes(4);
    desligar();
  });

  it('ociosa: nada, nem no relógio nem no foco', () => {
    const recarregar = vi.fn();
    const janela = new EventTarget();
    ligarRecargaDaFila(recarregar, { ocioso: true, voltando: false }, janela, visivel);
    vi.advanceTimersByTime(60 * MIN);
    janela.dispatchEvent(new Event('focus'));
    expect(recarregar).not.toHaveBeenCalled();
  });

  it('a volta do ocioso relê na hora e retoma o minuto', () => {
    const recarregar = vi.fn();
    const janela = new EventTarget();
    // O que a tela faz: ativa → ociosa (desliga e religa parada) → volta.
    ligarRecargaDaFila(recarregar, { ocioso: false, voltando: false }, janela, visivel)();
    ligarRecargaDaFila(recarregar, { ocioso: true, voltando: false }, janela, visivel)();
    ligarRecargaDaFila(recarregar, { ocioso: false, voltando: true }, janela, visivel);
    expect(recarregar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MIN);
    expect(recarregar).toHaveBeenCalledTimes(2);
  });

  it('com a aba escondida não relê; desligada, para de vez', () => {
    const recarregar = vi.fn();
    const janela = new EventTarget();
    let aVista = false;
    const desligar = ligarRecargaDaFila(recarregar, { ocioso: false, voltando: true }, janela, () => aVista);
    vi.advanceTimersByTime(2 * MIN);
    expect(recarregar).not.toHaveBeenCalled();
    aVista = true;
    vi.advanceTimersByTime(MIN);
    expect(recarregar).toHaveBeenCalledTimes(1);
    desligar();
    vi.advanceTimersByTime(10 * MIN);
    janela.dispatchEvent(new Event('focus'));
    expect(recarregar).toHaveBeenCalledTimes(1);
  });
});
