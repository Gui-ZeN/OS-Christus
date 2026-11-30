import { describe, expect, it } from 'vitest';
import { lerAvaliacao, placarDasAvaliacoes, podeAvaliar, textoDaAvaliacao } from '../../api/_lib/avaliacao.js';

/** Avaliação do solicitante depois de encerrar (decisão do dono, 30/11/2026). */
describe('quem pode avaliar', () => {
  it('só OS Encerrada e ainda sem avaliação', () => {
    expect(podeAvaliar({ status: 'Encerrada' })).toBe(true);
    expect(podeAvaliar({ status: 'Encerrada', avaliacao: { resolveu: true } })).toBe(false);
  });

  it('Cancelada não é serviço entregue, e OS aberta ainda não terminou', () => {
    expect(podeAvaliar({ status: 'Cancelada' })).toBe(false);
    expect(podeAvaliar({ status: 'Em andamento' })).toBe(false);
    expect(podeAvaliar(null)).toBe(false);
  });
});

describe('o que vem do cliente', () => {
  it('aceita resolveu booleano e comentário aparado', () => {
    expect(lerAvaliacao({ resolveu: false, comentario: '  faltou a pintura  ' })).toEqual({
      avaliacao: { resolveu: false, comentario: 'faltou a pintura' },
    });
    expect(lerAvaliacao({ resolveu: true })).toEqual({ avaliacao: { resolveu: true, comentario: '' } });
  });

  it('"true" em texto, número ou ausente não vira avaliação', () => {
    for (const resolveu of ['true', 1, null, undefined]) {
      expect(lerAvaliacao({ resolveu })).toHaveProperty('erro');
    }
    expect(lerAvaliacao(null)).toHaveProperty('erro');
    expect(lerAvaliacao([true])).toHaveProperty('erro');
  });

  it('comentário acima do limite é recusado, não cortado em silêncio', () => {
    expect(lerAvaliacao({ resolveu: true, comentario: 'x'.repeat(501) })).toHaveProperty('erro');
    expect(lerAvaliacao({ resolveu: true, comentario: { texto: 'oi' } })).toHaveProperty('erro');
  });

  it('a data e qualquer campo a mais do cliente são descartados', () => {
    const { avaliacao } = lerAvaliacao({ resolveu: true, em: '2020-01-01', status: 'Em andamento' });
    expect(avaliacao).toEqual({ resolveu: true, comentario: '' });
  });
});

describe('texto no histórico', () => {
  it('diz o veredito e traz o comentário quando há', () => {
    expect(textoDaAvaliacao({ resolveu: true, comentario: '' })).toBe('Avaliação do solicitante: O serviço resolveu.');
    expect(textoDaAvaliacao({ resolveu: false, comentario: 'voltou a vazar' })).toContain('NÃO resolveu.\n\nvoltou a vazar');
  });
});

describe('placar dos Indicadores', () => {
  it('base são as Encerradas; Cancelada e aberta ficam fora', () => {
    const placar = placarDasAvaliacoes([
      { status: 'Encerrada', avaliacao: { resolveu: true } },
      { status: 'Encerrada', avaliacao: { resolveu: false } },
      { status: 'Encerrada' },
      { status: 'Cancelada', avaliacao: { resolveu: true } },
      { status: 'Em andamento' },
    ]);
    expect(placar).toEqual({ encerradas: 3, avaliadas: 2, resolveram: 1, naoResolveram: 1 });
  });
});
