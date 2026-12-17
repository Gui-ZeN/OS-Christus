import { describe, expect, it } from 'vitest';
import { emDuasColunas, gruposVisiveis, parecidos } from '../../src/views/catalogo/lista';

/**
 * A LISTA DA TELA CATÁLOGO (F3.7): o que entra com e sem busca, e os parecidos que
 * aparecem antes de "Criar". Regra do protótipo aprovado (`catalogo.html`).
 */
const macros = [
  { id: 'hid', code: '', name: 'Hidráulica' },
  { id: 'ele', code: '', name: 'Elétrica' },
  { id: 'pin', code: '', name: 'Pintura', active: false },
];
const servicos = [
  { id: 's1', code: '', name: 'Desentupimento', macroServiceId: 'hid' },
  { id: 's2', code: '', name: 'Troca de torneira ou registro', macroServiceId: 'hid' },
  { id: 's3', code: '', name: 'Boia de caixa d’água', macroServiceId: 'hid', active: false },
  { id: 's4', code: '', name: 'Troca de lâmpada', macroServiceId: 'ele' },
  { id: 's5', code: '', name: 'Pintura de sala', macroServiceId: 'pin' },
];
const nomes = (g: ReturnType<typeof gruposVisiveis>) => g.map(x => `${x.macro.id}:${x.servicos.map(s => s.id).join(',')}`);

describe('gruposVisiveis', () => {
  it('sem filtro, só o ativo: o macro desativado e o serviço desativado saem', () => {
    expect(nomes(gruposVisiveis(macros, servicos, { busca: '', macros: [], desativados: false }))).toEqual(['ele:s4', 'hid:s1,s2']);
  });

  it('"Mostrar desativados" traz os dois de volta', () => {
    expect(nomes(gruposVisiveis(macros, servicos, { busca: '', macros: [], desativados: true }))).toEqual([
      'ele:s4',
      'hid:s3,s1,s2',
      'pin:s5',
    ]);
  });

  it('o filtro de macroserviço é de múltipla escolha', () => {
    expect(nomes(gruposVisiveis(macros, servicos, { busca: '', macros: ['hid'], desativados: false }))).toEqual(['hid:s1,s2']);
  });

  it('a busca ignora os filtros, vai nos desativados e não liga para acento', () => {
    expect(nomes(gruposVisiveis(macros, servicos, { busca: 'agua', macros: ['ele'], desativados: false }))).toEqual(['hid:s3']);
    // Bater no nome do macro traz os serviços dele.
    expect(nomes(gruposVisiveis(macros, servicos, { busca: 'pintura', macros: [], desativados: false }))).toEqual(['pin:s5']);
  });

  it('a busca pelo nome do macro traz todos os serviços dele, mesmo sem bater no nome deles', () => {
    // Nenhum serviço de Hidráulica tem "hidraulica" no nome; o desativado vem junto.
    expect(nomes(gruposVisiveis(macros, servicos, { busca: 'hidraulica', macros: [], desativados: false }))).toEqual(['hid:s3,s1,s2']);
  });
});

describe('parecidos', () => {
  it('casa pela raiz da palavra e põe o ativo antes', () => {
    expect(parecidos('Trocar sifão', servicos).map(s => s.id)).toEqual(['s4', 's2']);
  });

  it('palavra curta não conta', () => {
    expect(parecidos('de', servicos)).toEqual([]);
  });

  it('ativos antes, mesmo quando o desativado vem antes no alfabeto', () => {
    const mistos = [
      { id: 'a', code: '', name: 'Troca de boia', macroServiceId: 'hid', active: false },
      { id: 'b', code: '', name: 'Troca de lâmpada', macroServiceId: 'ele' },
      { id: 'c', code: '', name: 'Troca de torneira', macroServiceId: 'hid' },
    ];
    expect(parecidos('trocar', mistos).map(s => s.id)).toEqual(['b', 'c', 'a']);
  });

  it('o desativado também aparece, depois dos ativos', () => {
    expect(parecidos('boias', servicos).map(s => s.id)).toEqual(['s3']);
  });
});

describe('emDuasColunas', () => {
  const grupo = (id: string, n: number) => ({
    macro: { id, code: '', name: id },
    servicos: Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, code: '', name: `${id}${i}`, macroServiceId: id })),
  });
  const ids = ([a, b]: ReturnType<typeof emDuasColunas>) => [a.map(g => g.macro.id), b.map(g => g.macro.id)];

  it('corta em ordem, num ponto só, onde as alturas ficam mais perto', () => {
    // Alturas 11,5 | 2,5 · 2,5 · 2,5 · 2,5: o grande sozinho na 1ª (11,5 contra 10).
    expect(ids(emDuasColunas([grupo('a', 10), grupo('b', 1), grupo('c', 1), grupo('d', 1), grupo('e', 1)]))).toEqual([
      ['a'],
      ['b', 'c', 'd', 'e'],
    ]);
    expect(ids(emDuasColunas([grupo('a', 3), grupo('b', 3), grupo('c', 3), grupo('d', 3)]))).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('o macro sem serviço visível ainda ocupa a linha do aviso', () => {
    expect(ids(emDuasColunas([grupo('a', 0), grupo('b', 0), grupo('c', 2)]))).toEqual([['a', 'b'], ['c']]);
  });

  it('um macro só fica numa coluna', () => {
    expect(ids(emDuasColunas([grupo('a', 5)]))).toEqual([['a'], []]);
  });
});
