import { describe, expect, it } from 'vitest';
import { palpiteDoLocal } from '../../api/_lib/localDaOs.js';
import type { Ticket } from '../../src/types';
import { linhaDaOs } from '../../src/utils/linhaDaOs';
import { abertasNoMesmoLocal, lugarDaOs } from '../../src/views/gestao/mesmoLocal';
import {
  AVISO_RECARREGUE,
  alternarAmbiente,
  ambientesAVista,
  andarEfetivo,
  dadosDoAceite,
  faltaNoTriar,
  fraseDaRecusa,
  fraseDoQueFalta,
  pedacosDoAssunto,
  type RascunhoDoTriar,
} from '../../src/views/gestao/triagem';

/**
 * O TRIAR DA GESTÃO (F3.5): as decisões da tela, sem React. O servidor confere tudo de novo
 * (`tests/integration/acao-aceitar.mjs`); aqui se prova o que a TELA decide sozinha: o que
 * falta, o andar automático, o corpo do aceite, os chips à vista e o assunto em pedaços.
 */
const vazio: RascunhoDoTriar = {
  ambientes: [],
  andar: '',
  detalhe: '',
  equipe: '',
  urgencia: '',
  terceiros: [],
  macroServiceId: '',
  serviceCatalogId: '',
  avisar: false,
};
const pronto: RascunhoDoTriar = { ...vazio, ambientes: ['banheiro'], andar: '2', equipe: 'Construtora', urgencia: 'Alta' };

describe('o andar', () => {
  it('"Não se aplica" sozinho quando TODOS os ambientes são sem andar', () => {
    expect(andarEfetivo(['telhado', 'quadra'], '')).toBe('nao-se-aplica');
    expect(andarEfetivo(['telhado', 'quadra'], '3')).toBe('nao-se-aplica');
  });
  it('com um ambiente que tem andar, vale o escolhido (e vazio é vazio)', () => {
    expect(andarEfetivo(['telhado', 'sala'], '')).toBe('');
    expect(andarEfetivo(['telhado', 'sala'], '4')).toBe('4');
    expect(andarEfetivo([], 'nao-informado')).toBe('nao-informado');
  });
});

describe('o que falta para aceitar', () => {
  it('nada, com ambiente, andar, equipe e urgência', () => {
    expect(faltaNoTriar(pronto)).toEqual([]);
  });
  it('tudo, na ordem do formulário, numa frase só', () => {
    const falta = faltaNoTriar(vazio);
    expect(falta.map(f => f.campo)).toEqual(['ambiente', 'equipe', 'urgencia']);
    expect(fraseDoQueFalta(falta)).toBe('Falta escolher o ambiente, a equipe e a urgência.');
  });
  it('o andar falta só quando algum ambiente tem andar', () => {
    expect(faltaNoTriar({ ...pronto, andar: '' }).map(f => f.campo)).toEqual(['andar']);
    expect(faltaNoTriar({ ...pronto, ambientes: ['telhado'], andar: '' })).toEqual([]);
  });
  it('"Outro" exige o detalhe; espaço não conta', () => {
    expect(faltaNoTriar({ ...pronto, ambientes: ['outro'], detalhe: '   ' }).map(f => f.campo)).toEqual(['detalhe']);
    expect(faltaNoTriar({ ...pronto, ambientes: ['outro'], detalhe: 'casa do zelador' })).toEqual([]);
  });
});

describe('o corpo do aceite', () => {
  it('só o escolhido; o andar automático vai como nao-se-aplica', () => {
    expect(dadosDoAceite({ ...pronto, ambientes: ['telhado'], andar: '' }, { equipeExterna: false })).toEqual({
      de: 'Nova OS',
      equipe: 'Construtora',
      urgencia: 'Alta',
      ambientes: ['telhado'],
      andar: 'nao-se-aplica',
    });
  });
  it('terceiros só com equipe de terceiros; classificação só com os dois; avisar só ligado', () => {
    const r = { ...pronto, terceiros: ['v1'], macroServiceId: 'm', serviceCatalogId: '', avisar: true, detalhe: ' sala 3 ' };
    const interna = dadosDoAceite(r, { equipeExterna: false, data: '2026-12-10' });
    expect(interna).not.toHaveProperty('terceiros');
    expect(interna).not.toHaveProperty('classificacao');
    expect(interna).toMatchObject({ avisar: true, detalhe: 'sala 3', data: '2026-12-10' });
    expect(dadosDoAceite({ ...r, serviceCatalogId: 's' }, { equipeExterna: true })).toMatchObject({
      terceiros: ['v1'],
      classificacao: { macroServiceId: 'm', serviceCatalogId: 's' },
    });
  });
});

describe('o detalhe que a OS já tinha (auditor F3.5)', () => {
  const longo = 'x'.repeat(230);
  it('intocado, não vai no aceite e não trava: nem 230 caracteres nem quebra de linha', () => {
    for (const antigo of [longo, 'sala 3\nbloco B']) {
      const r = { ...pronto, detalhe: antigo };
      expect(faltaNoTriar(r)).toEqual([]);
      expect(dadosDoAceite(r, { equipeExterna: false, detalheInicial: antigo })).not.toHaveProperty('detalhe');
    }
  });
  it('mexido, vai (e o servidor confere); com "Outro", vai mesmo intocado', () => {
    expect(dadosDoAceite({ ...pronto, detalhe: 'sala 4' }, { equipeExterna: false, detalheInicial: 'sala 3' })).toMatchObject({ detalhe: 'sala 4' });
    expect(dadosDoAceite({ ...pronto, ambientes: ['outro'], detalhe: 'casa do zelador' }, { equipeExterna: false, detalheInicial: 'casa do zelador' }))
      .toMatchObject({ detalhe: 'casa do zelador' });
  });
});

describe('a classificação que a OS já tem (auditor F3.5)', () => {
  const gravada = { macroServiceId: 'm-desativado', serviceCatalogId: 's-desativado' };
  it('intocada, não vai: a desativada não faz o servidor recusar o aceite', () => {
    expect(dadosDoAceite({ ...pronto, ...gravada }, { equipeExterna: false, classificacaoInicial: gravada })).not.toHaveProperty('classificacao');
  });
  it('trocada, vai', () => {
    expect(dadosDoAceite({ ...pronto, macroServiceId: 'm', serviceCatalogId: 's' }, { equipeExterna: false, classificacaoInicial: gravada }))
      .toMatchObject({ classificacao: { macroServiceId: 'm', serviceCatalogId: 's' } });
  });
});

describe('os chips de ambiente', () => {
  it('8 à vista, mais o palpite e o escolhido que estariam no "mais…"', () => {
    const ids = ambientesAVista({ escolhidos: ['elevador'], palpite: ['piscina'], todos: false }).map(a => a.id);
    expect(ids.slice(0, 8)).toEqual(['sala', 'portao', 'quadra', 'telhado', 'refeitorio', 'estacionamento', 'fachada', 'banheiro']);
    expect(ids).toContain('elevador');
    expect(ids).toContain('piscina');
    expect(ids).toHaveLength(10);
  });
  it('"mais…" mostra todos', () => {
    expect(ambientesAVista({ escolhidos: [], palpite: [], todos: true }).length).toBeGreaterThan(30);
  });
  it('no máximo 5: o sexto não entra, e tirar sempre funciona', () => {
    const cinco = ['sala', 'portao', 'quadra', 'telhado', 'fachada'];
    expect(alternarAmbiente(cinco, 'banheiro')).toBe(cinco);
    expect(alternarAmbiente(cinco, 'sala')).toEqual(['portao', 'quadra', 'telhado', 'fachada']);
  });
});

describe('o assunto em pedaços (vem de e-mail externo)', () => {
  it('marca o que o palpite casou, nos índices do assunto original', () => {
    const assunto = 'Infiltração no BANHEIRO do 2º andar';
    const pedacos = pedacosDoAssunto(assunto, palpiteDoLocal(assunto).trechos);
    expect(pedacos.filter(p => p.casou).map(p => p.texto)).toEqual(['BANHEIRO', '2º andar']);
    expect(pedacos.map(p => p.texto).join('')).toBe(assunto);
  });
  it('o assunto hostil continua sendo só texto, inteiro', () => {
    const assunto = '<img src=x onerror=alert(1)> sala 3';
    const pedacos = pedacosDoAssunto(assunto, palpiteDoLocal(assunto).trechos);
    expect(pedacos.map(p => p.texto).join('')).toBe(assunto);
    expect(pedacos.find(p => p.casou)?.texto).toBe('sala');
  });
  it('trecho fora do texto ou sobreposto é ignorado, sem perder texto', () => {
    expect(pedacosDoAssunto('abc', [{ inicio: 1, fim: 9 }, { inicio: 0, fim: 1 }]).map(p => p.texto).join('')).toBe('abc');
  });
});

describe('a frase de cada recusa', () => {
  it('código conhecido vira a frase da tela; desconhecido, a do servidor; sem resposta, a da incerteza', () => {
    expect(fraseDaRecusa({ codigo: 'detalhe-obrigatorio', status: 400, erro: 'x' })).toContain('Outro');
    expect(fraseDaRecusa({ codigo: 'use-a-acao', status: 409, erro: 'x' })).toBe(AVISO_RECARREGUE);
    expect(fraseDaRecusa({ codigo: 'novo-codigo', status: 400, erro: 'Frase do servidor.' })).toBe('Frase do servidor.');
    expect(fraseDaRecusa({ codigo: null, status: 0, erro: 'x' })).toContain('pode ter sido gravada');
  });
});

describe('C4: abertas no mesmo local', () => {
  const agora = new Date('2026-12-14T12:00:00-03:00');
  const os = (id: string, over: Partial<Ticket>) =>
    linhaDaOs(
      {
        id,
        trackingToken: id,
        subject: 'Pedido',
        requester: 'S',
        time: agora,
        status: 'Em andamento',
        sede: 'PQL3',
        sector: 'E-mail',
        priority: 'Alta',
        history: [],
        ...over,
      } as Ticket,
      [],
      agora
    );

  it('mesma sede + ambiente em comum; o andar separa só quando os dois dizem um andar', () => {
    const aqui = os('OS-1', { ambientes: ['banheiro', 'corredor'], andar: '2' });
    const todas = [
      aqui,
      os('OS-2', { ambientes: ['banheiro'], andar: '2' }),
      os('OS-3', { ambientes: ['corredor'], andar: 'nao-informado' }),
      os('OS-4', { ambientes: ['banheiro'], andar: '3' }),
      os('OS-5', { ambientes: ['banheiro'], andar: '2', sede: 'BN' }),
      os('OS-6', { ambientes: ['banheiro'], andar: '2', status: 'Encerrada' }),
      os('OS-7', { ambientes: ['sala'], andar: '2' }),
    ];
    expect(abertasNoMesmoLocal(aqui, todas).map(l => l.ticket.id)).toEqual(['OS-2', 'OS-3']);
  });

  it('OS antiga sem ambientes cai no palpite FORTE do assunto (o "sala" fraco não junta)', () => {
    const aqui = os('OS-1', { ambientes: ['telhado'], andar: 'nao-se-aplica' });
    const antiga = os('OS-2', { subject: 'Goteira no telhado do bloco B' });
    const sala = os('OS-3', { subject: 'Lâmpada da sala 4' });
    expect(lugarDaOs(antiga.ticket).ambientes).toEqual(['telhado']);
    expect(abertasNoMesmoLocal(aqui, [aqui, antiga, sala]).map(l => l.ticket.id)).toEqual(['OS-2']);
    expect(abertasNoMesmoLocal(sala, [aqui, antiga, sala])).toEqual([]);
  });

  it('duas OS antigas que só dizem "sala" NÃO se juntam (sala é palpite fraco)', () => {
    const a = os('OS-1', { subject: 'Ar da sala 4 pingando' });
    const b = os('OS-2', { subject: 'Cadeira quebrada na sala 4' });
    expect(abertasNoMesmoLocal(a, [a, b])).toEqual([]);
  });

  it('"Outro" e "Sede inteira" não juntam ninguém', () => {
    const aqui = os('OS-1', { ambientes: ['outro'], andar: 'nao-informado', location: 'casa do zelador' });
    expect(abertasNoMesmoLocal(aqui, [aqui, os('OS-2', { ambientes: ['outro'], andar: 'nao-informado' })])).toEqual([]);
  });
});
