import { describe, expect, it } from 'vitest';
import { osDaQuery, traduzirQueryAntiga } from '../../src/navegacao/url';

/** C1 da virada (F3.12): os links da Caixa, da Gestão de OS e da Hoje caem nas telas novas. */
describe('as URLs de antes da virada', () => {
  const p = (query: string) => new URLSearchParams(traduzirQueryAntiga(query));

  it('a Caixa com OS abre a Gestão com a OS (normalizada)', () => {
    const q = p('?view=inbox&ticketId=os-0123');
    expect(q.get('view')).toBe('gestao');
    expect(q.get('os')).toBe('OS-0123');
    expect(q.has('ticketId')).toBe(false);
    expect(osDaQuery(traduzirQueryAntiga('?view=inbox&ticketId=OS-0123'))).toBe('OS-0123');
  });

  it('id sem formato de OS vira só a Gestão', () => {
    for (const ruim of ['javascript:alert(1)', '../../admin', '', 'OS-12']) {
      const q = p(`?view=inbox&ticketId=${encodeURIComponent(ruim)}`);
      expect(q.get('view')).toBe('gestao');
      expect(q.has('os')).toBe(false);
      expect(q.has('ticketId')).toBe(false);
    }
  });

  it('Caixa e Gestão de OS sem OS viram a Gestão; a Hoje vira o Início', () => {
    expect(traduzirQueryAntiga('?view=inbox')).toBe('?view=gestao');
    expect(traduzirQueryAntiga('?view=os-board')).toBe('?view=gestao');
    expect(traduzirQueryAntiga('?view=today')).toBe('?view=home');
  });

  it('a volta do login (`redirectView`) também é traduzida', () => {
    const q = p('?redirectView=inbox&ticketId=OS-0042&view=login');
    expect(q.get('redirectView')).toBe('gestao');
    expect(q.get('os')).toBe('OS-0042');
    expect(q.get('view')).toBe('login');
    expect(p('?redirectView=today').get('redirectView')).toBe('home');
  });

  it('um `os` já na URL não é trocado pelo ticketId', () => {
    expect(p('?view=inbox&ticketId=OS-0002&os=OS-0001').get('os')).toBe('OS-0001');
  });

  it('os filtros da Caixa saem; o resto fica', () => {
    expect(traduzirQueryAntiga('?status=Nova,Em%20andamento&priority=Alta&region=Sul&site=ALD&type=x')).toBe('');
    expect(traduzirQueryAntiga('?view=inbox&status=Nova&acompanhar=OS-0001')).toBe('?view=gestao&acompanhar=OS-0001');
  });

  it('o que não é antigo volta igual (a mesma string)', () => {
    for (const query of ['', '?view=gestao&os=OS-0001', '?view=finance&ticketId=OS-0009', '?view=home', '?tracking=abc', '?redirectView=gestao&os=OS-0003']) {
      expect(traduzirQueryAntiga(query)).toBe(query);
    }
  });
});
