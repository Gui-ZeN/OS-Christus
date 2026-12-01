import { describe, expect, it } from 'vitest';
import { lerAvaliacao, placarDasAvaliacoes, podeAvaliar, textoDaAvaliacao } from '../../api/_lib/avaliacao.js';

/** Avaliação do solicitante depois de encerrar (30/11/2026); notas desde 01/12/2026. */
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
  it('aceita nota, resolveu, aspectos conhecidos e comentário aparado', () => {
    expect(
      lerAvaliacao({ nota: 4, resolveu: false, aspectos: { prazo: 2, qualidade: 5 }, comentario: '  faltou a pintura  ' })
    ).toEqual({ avaliacao: { nota: 4, resolveu: false, aspectos: { qualidade: 5, prazo: 2 }, comentario: 'faltou a pintura' } });
    expect(lerAvaliacao({ nota: 5, resolveu: true })).toEqual({
      avaliacao: { nota: 5, resolveu: true, aspectos: {}, comentario: '' },
    });
  });

  it('nota fora de 1 a 5, quebrada, em texto ou ausente não vale', () => {
    for (const nota of [0, 6, 4.5, '4', null, undefined, -1]) {
      expect(lerAvaliacao({ nota, resolveu: true })).toHaveProperty('erro');
    }
  });

  it('"true" em texto, número ou ausente não vira resolveu', () => {
    for (const resolveu of ['true', 1, null, undefined]) {
      expect(lerAvaliacao({ nota: 3, resolveu })).toHaveProperty('erro');
    }
    expect(lerAvaliacao(null)).toHaveProperty('erro');
    expect(lerAvaliacao([true])).toHaveProperty('erro');
  });

  it('aspecto com nota inválida é recusado; aspecto desconhecido é descartado', () => {
    expect(lerAvaliacao({ nota: 3, resolveu: true, aspectos: { prazo: 7 } })).toHaveProperty('erro');
    expect(lerAvaliacao({ nota: 3, resolveu: true, aspectos: { prazo: '2' } })).toHaveProperty('erro');
    expect(lerAvaliacao({ nota: 3, resolveu: true, aspectos: [3] })).toHaveProperty('erro');
    expect(lerAvaliacao({ nota: 3, resolveu: true, aspectos: { inventado: 5, prazo: null } }).avaliacao?.aspectos).toEqual({});
  });

  it('comentário acima do limite é recusado, não cortado em silêncio', () => {
    expect(lerAvaliacao({ nota: 3, resolveu: true, comentario: 'x'.repeat(501) })).toHaveProperty('erro');
    expect(lerAvaliacao({ nota: 3, resolveu: true, comentario: { texto: 'oi' } })).toHaveProperty('erro');
  });

  it('a data e qualquer campo a mais do cliente são descartados', () => {
    const { avaliacao } = lerAvaliacao({ nota: 5, resolveu: true, em: '2020-01-01', status: 'Em andamento' });
    expect(avaliacao).toEqual({ nota: 5, resolveu: true, aspectos: {}, comentario: '' });
  });
});

describe('texto no histórico', () => {
  it('traz nota, veredito, aspectos respondidos e comentário', () => {
    expect(textoDaAvaliacao({ nota: 5, resolveu: true, aspectos: {}, comentario: '' })).toBe(
      'Avaliação do solicitante: nota 5/5. O problema foi resolvido.'
    );
    const texto = textoDaAvaliacao({ nota: 2, resolveu: false, aspectos: { prazo: 1 }, comentario: 'voltou a vazar' });
    expect(texto).toContain('nota 2/5. O problema NÃO foi resolvido.');
    expect(texto).toContain('Prazo: 1/5');
    expect(texto).not.toContain('Qualidade');
    expect(texto).toContain('\n\nvoltou a vazar');
  });
});

describe('placar dos Indicadores', () => {
  it('base são as Encerradas; médias só sobre quem deu a nota', () => {
    const placar = placarDasAvaliacoes([
      { status: 'Encerrada', avaliacao: { nota: 5, resolveu: true, aspectos: { prazo: 4 } } },
      { status: 'Encerrada', avaliacao: { nota: 2, resolveu: false, aspectos: { prazo: 1, qualidade: 3 } } },
      // avaliação de antes das notas: conta no "resolveu", fica fora das médias
      { status: 'Encerrada', avaliacao: { resolveu: true } },
      { status: 'Encerrada' },
      { status: 'Cancelada', avaliacao: { nota: 1, resolveu: false } },
      { status: 'Em andamento' },
    ]);
    expect(placar).toMatchObject({ encerradas: 4, avaliadas: 3, resolveram: 2, naoResolveram: 1, notaMedia: 3.5, comNota: 2 });
    expect(placar.aspectos.find(a => a.chave === 'prazo')).toMatchObject({ media: 2.5, respostas: 2 });
    expect(placar.aspectos.find(a => a.chave === 'qualidade')).toMatchObject({ media: 3, respostas: 1 });
    expect(placar.aspectos.find(a => a.chave === 'atendimento')).toMatchObject({ media: null, respostas: 0 });
  });
});
