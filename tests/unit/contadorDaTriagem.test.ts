import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ligarContador } from '../../src/views/triagem/useContadorDaTriagem';

// O hook importa o cliente da API, que puxa o Firebase; aqui só o relógio interessa.
vi.mock('../../src/services/droppedInboundApi', () => ({ contarPendentesDaTriagem: vi.fn() }));

/** O CONTADOR DA TRIAGEM NO MENU (corte D de 16/12/2026): de 60 s para 5 min; o foco continua recontando. */
const MIN = 60_000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ligarContador', () => {
  it('conta ao ligar e depois só a cada 5 min — não mais a cada minuto', () => {
    const contar = vi.fn();
    const desligar = ligarContador(contar, new EventTarget());
    expect(contar).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1 * MIN);
    expect(contar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(4 * MIN - 1);
    expect(contar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(contar).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5 * MIN);
    expect(contar).toHaveBeenCalledTimes(3);
    desligar();
  });

  it('voltar à janela (foco) reconta na hora, sem esperar o relógio', () => {
    const contar = vi.fn();
    const janela = new EventTarget();
    const desligar = ligarContador(contar, janela);
    janela.dispatchEvent(new Event('focus'));
    expect(contar).toHaveBeenCalledTimes(2);
    desligar();
  });

  it('desligar para o relógio e o foco', () => {
    const contar = vi.fn();
    const janela = new EventTarget();
    ligarContador(contar, janela)();
    vi.advanceTimersByTime(30 * MIN);
    janela.dispatchEvent(new Event('focus'));
    expect(contar).toHaveBeenCalledTimes(1);
  });
});
