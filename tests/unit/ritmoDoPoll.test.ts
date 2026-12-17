import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deveFazerCargaCompleta,
  LIMITE_DE_INATIVIDADE_MS,
  vigiarInatividade,
} from '../../src/context/ritmoDoPoll';

/**
 * O RITMO DO POLL DAS OS (cortes B e C de 16/12/2026): a reconciliação completa passa a
 * cada 2 h, e o poll para depois de 12 min sem interação mesmo com a aba à vista.
 */
const MIN = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-16T12:00:00-03:00'));
});
afterEach(() => vi.useRealTimers());

describe('reconciliação completa (B)', () => {
  const desde = Date.parse('2026-12-16T08:00:00-03:00');
  const silencioso = (minutosDepois: number) =>
    deveFazerCargaCompleta({ silencioso: true, ultimoSync: '2026-12-16T11:00:00.000Z', ultimaCompletaEm: desde, agora: desde + minutosDepois * MIN });

  it('o poll silencioso segue em delta por quase 2 h — 30 min já não reconcilia', () => {
    expect(silencioso(31)).toBe(false);
    expect(silencioso(119)).toBe(false);
  });

  it('passadas 2 h, o poll silencioso faz a carga completa', () => {
    expect(silencioso(121)).toBe(true);
  });

  it('abrir tela e não ter `since` continuam forçando a completa', () => {
    expect(deveFazerCargaCompleta({ silencioso: false, ultimoSync: 'x', ultimaCompletaEm: desde, agora: desde + MIN })).toBe(true);
    expect(deveFazerCargaCompleta({ silencioso: true, ultimoSync: null, ultimaCompletaEm: desde, agora: desde + MIN })).toBe(true);
  });
});

describe('pausa por inatividade (C)', () => {
  it('sem interação, avisa "ocioso" aos 12 min e não antes', () => {
    const janela = new EventTarget();
    const aoMudar = vi.fn();
    const desligar = vigiarInatividade(janela, LIMITE_DE_INATIVIDADE_MS, aoMudar);

    vi.advanceTimersByTime(12 * MIN - 1);
    expect(aoMudar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(aoMudar).toHaveBeenCalledExactlyOnceWith(true);
    desligar();
  });

  it('cada interação empurra o prazo: mexer aos 10 min adia a pausa até os 22', () => {
    const janela = new EventTarget();
    const aoMudar = vi.fn();
    const desligar = vigiarInatividade(janela, LIMITE_DE_INATIVIDADE_MS, aoMudar);

    vi.advanceTimersByTime(10 * MIN);
    janela.dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(11 * MIN);
    expect(aoMudar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1 * MIN);
    expect(aoMudar).toHaveBeenCalledExactlyOnceWith(true);
    desligar();
  });

  it.each(['keydown', 'pointerdown', 'wheel', 'scroll', 'touchstart', 'focus'])(
    'a primeira interação (%s) depois da pausa retoma na hora',
    tipo => {
      const janela = new EventTarget();
      const aoMudar = vi.fn();
      const desligar = vigiarInatividade(janela, LIMITE_DE_INATIVIDADE_MS, aoMudar);

      vi.advanceTimersByTime(12 * MIN);
      expect(aoMudar).toHaveBeenLastCalledWith(true);
      janela.dispatchEvent(new Event(tipo));
      expect(aoMudar).toHaveBeenLastCalledWith(false);
      // Só uma vez: a segunda interação não avisa de novo.
      janela.dispatchEvent(new Event(tipo));
      expect(aoMudar).toHaveBeenCalledTimes(2);
      desligar();
    }
  );

  it('depois de retomar, pausa de novo após mais 12 min parado', () => {
    const janela = new EventTarget();
    const aoMudar = vi.fn();
    const desligar = vigiarInatividade(janela, LIMITE_DE_INATIVIDADE_MS, aoMudar);

    vi.advanceTimersByTime(12 * MIN);
    janela.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(12 * MIN);
    expect(aoMudar.mock.calls.map(c => c[0])).toEqual([true, false, true]);
    desligar();
  });

  it('é barato: mil movimentos de mouse não deixam mais de um relógio armado', () => {
    const janela = new EventTarget();
    const desligar = vigiarInatividade(janela, LIMITE_DE_INATIVIDADE_MS, () => undefined);
    for (let i = 0; i < 1000; i += 1) janela.dispatchEvent(new Event('pointermove'));
    expect(vi.getTimerCount()).toBe(1);
    desligar();
  });

  it('desligar tira o relógio e os ouvintes', () => {
    const janela = new EventTarget();
    const aoMudar = vi.fn();
    vigiarInatividade(janela, LIMITE_DE_INATIVIDADE_MS, aoMudar)();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60 * MIN);
    janela.dispatchEvent(new Event('keydown'));
    expect(aoMudar).not.toHaveBeenCalled();
  });
});
