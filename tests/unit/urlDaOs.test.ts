import { describe, expect, it } from 'vitest';
import { buscaDaQuery, osDaQuery, queryComOs, queryDoTriar, triarNaQuery, urlComEstadoDaGestao } from '../../src/navegacao/url';

/** `?os=` da Gestão nova: o que entra da URL e o que sai para ela (navegacao/url.ts). */
describe('a OS na URL', () => {
  it('lê e normaliza o id', () => {
    expect(osDaQuery('?os=os-0123')).toBe('OS-0123');
    expect(osDaQuery('?view=gestao&os=%20OS-0042%20')).toBe('OS-0042');
  });

  it('o que não tem formato de OS vira "nenhuma"', () => {
    expect(osDaQuery('')).toBeNull();
    expect(osDaQuery('?os=')).toBeNull();
    expect(osDaQuery('?os=javascript:alert(1)')).toBeNull();
    expect(osDaQuery('?os=../../admin')).toBeNull();
  });

  it('grava a OS com o view=gestao junto, sem mexer nos outros parâmetros', () => {
    expect(queryComOs('?tracking=abc&redirectView=gestao', 'OS-0007')).toBe('?tracking=abc&redirectView=gestao&os=OS-0007&view=gestao');
    expect(queryComOs('?os=OS-0001&acompanhar=OS-0002', 'OS-0003')).toBe('?os=OS-0003&acompanhar=OS-0002&view=gestao');
  });

  it('o link gravado abre a Gestão: tem a tela e a OS', () => {
    const q = new URLSearchParams(queryComOs('', 'OS-0010'));
    expect(q.get('view')).toBe('gestao');
    expect(osDaQuery(`?${q}`)).toBe('OS-0010');
  });

  it('tira só o parâmetro dela, e a query vazia some', () => {
    expect(queryComOs('?avaliar=tok&os=OS-0001', null)).toBe('?avaliar=tok');
    expect(queryComOs('?view=gestao&os=OS-0001', null)).toBe('');
    // `view` de outra tela não é da Gestão para apagar.
    expect(queryComOs('?view=login&os=OS-0001', null)).toBe('?view=login');
  });

  it('id inválido não chega à URL', () => {
    expect(queryComOs('?os=OS-0001', '<script>')).toBe('');
  });
});

/** `?triar=1` (F3.5): o "Aceitar OS" da Caixa leva à Gestão nesta OS, com o Triar aberto. */
describe('o Triar na URL', () => {
  it('grava a OS, a tela e o pedido do Triar', () => {
    const q = queryDoTriar('?status=Nova', 'os-0042');
    expect(osDaQuery(q)).toBe('OS-0042');
    expect(new URLSearchParams(q).get('view')).toBe('gestao');
    expect(triarNaQuery(q)).toBe(true);
    expect(new URLSearchParams(q).get('status')).toBe('Nova');
  });

  it('id sem formato de OS não pede Triar nenhum', () => {
    expect(triarNaQuery(queryDoTriar('', '<img src=x>'))).toBe(false);
    expect(osDaQuery(queryDoTriar('', '<img src=x>'))).toBeNull();
  });

  it('só "1" vale como pedido', () => {
    expect(triarNaQuery('?os=OS-1&triar=1')).toBe(true);
    expect(triarNaQuery('?os=OS-1&triar=true')).toBe(false);
    expect(triarNaQuery('?os=OS-1')).toBe(false);
  });
});

/** `?busca=` (17/12): a busca do topo do Início e dos Indicadores levada à Gestão. */
describe('a busca na URL', () => {
  it('lê o texto, sem espaço sobrando e cortado em 160', () => {
    expect(buscaDaQuery('?view=gestao&busca=%20vazamento%20%20no%20bloco%20')).toBe('vazamento no bloco');
    expect(buscaDaQuery('')).toBe('');
    expect(buscaDaQuery('?busca=' + 'x'.repeat(500))).toHaveLength(160);
  });

  it('prende o view=gestao: a busca é estado da Gestão, e fechar a OS não o tira', () => {
    expect(urlComEstadoDaGestao(new URLSearchParams('?view=gestao&busca=vazamento'))).toBe(true);
    expect(urlComEstadoDaGestao(new URLSearchParams('?view=gestao'))).toBe(false);
    expect(queryComOs('?view=gestao&busca=vazamento&os=OS-0001', null)).toBe('?view=gestao&busca=vazamento');
  });
});
