import { describe, expect, it } from 'vitest';
import {
  SEM_FILTRO,
  chaveDosFiltros,
  gravarFiltros,
  lerFiltros,
  numeroDaBusca,
  proximaQueFalta,
  recortar,
  soOQueExiste,
  type FiltrosDoFinanceiro,
  type LinhaDoFinanceiro,
} from '../../src/views/financeiro/lista';
import type { OrcamentoDaOs, Ticket } from '../../src/types';

/**
 * A LISTA DO FINANCEIRO (F3.9): as decisões do dono de 15/12 que moram fora da tela —
 * a busca pelo número acha a OS encerrada, "Salvar e próxima" e os filtros lembrados.
 */
const linha = (id: string, extra: Partial<LinhaDoFinanceiro> & { orcamento?: OrcamentoDaOs; subject?: string } = {}): LinhaDoFinanceiro => ({
  ticket: { id, subject: extra.subject ?? `Assunto da ${id}`, sede: extra.siteLabel ?? 'PQL3', orcamento: extra.orcamento } as unknown as Ticket,
  assunto: extra.subject ?? `Assunto da ${id}`,
  siteLabel: extra.siteLabel ?? 'PQL3',
  macro: '',
  service: extra.service ?? '',
  team: extra.team ?? '',
  etapa: extra.etapa ?? 'Em execução',
  encerrada: extra.encerrada ?? false,
});
const ids = (l: LinhaDoFinanceiro[]) => l.map(x => x.ticket.id);
const f = (mudou: Partial<FiltrosDoFinanceiro> = {}): FiltrosDoFinanceiro => ({ ...SEM_FILTRO, ...mudou });

describe('numeroDaBusca', () => {
  it('lê o número em todas as formas de escrever', () => {
    for (const s of ['OS-0287', 'os-0287', 'OS 287', 'os287', '0287', '287', '  287 ']) expect(numeroDaBusca(s)).toBe(287);
  });
  it('palavra ou frase não é número de OS', () => {
    for (const s of ['sala 12', 'telhado', 'OS-', '', 'OS-12a']) expect(numeroDaBusca(s)).toBeNull();
  });
});

describe('recortar', () => {
  const todas = [
    linha('OS-0002'),
    linha('OS-0012', { encerrada: true, etapa: 'Concluída', subject: 'Telhado da quadra' }),
    linha('OS-0030', { subject: 'Goteira na sala 12' }),
    linha('OS-0040', { encerrada: true, etapa: 'Concluída', subject: 'Telhado do bloco B' }),
  ];

  it('encerradas ficam fora por padrão', () => {
    expect(ids(recortar(todas, f(), '').linhas)).toEqual(['OS-0002', 'OS-0030']);
  });

  it('⚠️ a busca pelo número mostra a OS encerrada', () => {
    expect(ids(recortar(todas, f(), 'OS-0012').linhas)).toContain('OS-0012');
    expect(ids(recortar(todas, f(), '0040').linhas)).toEqual(['OS-0040']);
  });

  it('o número entra por cima dos filtros, e a busca de texto continua valendo', () => {
    // "12" acha a sala 12 (texto) e a OS-0012 (número), mesmo encerrada e fora da sede.
    const r = recortar(todas, f({ sede: ['DL'] }), '12');
    expect(ids(r.linhas)).toEqual(['OS-0012']);
    expect(ids(recortar(todas, f(), '12').linhas)).toEqual(['OS-0012', 'OS-0030']);
  });

  it('busca de texto que só acha encerradas devolve quais (para a lista vazia oferecer)', () => {
    const r = recortar(todas, f(), 'telhado');
    expect(r.linhas).toEqual([]);
    expect(r.encerradasEscondidas).toEqual(['OS-0012', 'OS-0040']);
    // Com "Mostrar encerradas", elas aparecem e não há o que oferecer.
    const ligado = recortar(todas, f({ encerradas: true }), 'telhado');
    expect(ids(ligado.linhas)).toEqual(['OS-0012', 'OS-0040']);
    expect(ligado.encerradasEscondidas).toEqual([]);
  });

  it('filtrar uma etapa traz as encerradas daquela etapa', () => {
    expect(ids(recortar(todas, f({ etapa: ['Concluída'] }), '').linhas)).toEqual(['OS-0012', 'OS-0040']);
  });

  it('"Falta preencher" deixa só quem não tem valor nenhum', () => {
    const l = [linha('OS-0001', { orcamento: { previsto: '10' } }), linha('OS-0003'), linha('OS-0004', { orcamento: { realizado: '0' } })];
    expect(ids(recortar(l, f({ soFalta: true }), '').linhas)).toEqual(['OS-0003']);
  });

  it('sem busca, nada é "encerrada escondida"', () => {
    expect(recortar(todas, f(), '').encerradasEscondidas).toEqual([]);
  });
});

describe('proximaQueFalta', () => {
  const l = [
    linha('OS-0001', { orcamento: { previsto: '10' } }),
    linha('OS-0002'),
    linha('OS-0003', { orcamento: { previsto: '30', realizado: '30' } }),
    linha('OS-0004', { orcamento: { realizado: '5' } }),
  ];

  it('a seguinte na ordem da tela que não tem aquele lado', () => {
    expect(proximaQueFalta(l, 'OS-0001', 'orcado')).toBe('OS-0002');
    expect(proximaQueFalta(l, 'OS-0002', 'orcado')).toBe('OS-0004');
    expect(proximaQueFalta(l, 'OS-0001', 'realizado')).toBe('OS-0002');
    expect(proximaQueFalta(l, 'OS-0002', 'realizado')).toBe('OS-0001');
  });

  it('⚠️ parte da OS atual, e não do topo: com várias sem valor, é a SEGUINTE a ela', () => {
    // Recomeçar do topo devolveria a OS-0011 toda vez: a pessoa andaria em círculo nas primeiras.
    const todas = [linha('OS-0011'), linha('OS-0012'), linha('OS-0013'), linha('OS-0014')];
    expect(proximaQueFalta(todas, 'OS-0012', 'orcado')).toBe('OS-0013');
    expect(proximaQueFalta(todas, 'OS-0013', 'realizado')).toBe('OS-0014');
    expect(proximaQueFalta(todas, 'OS-0014', 'orcado')).toBe('OS-0011');
  });

  it('dá a volta no fim e nunca devolve a própria OS', () => {
    expect(proximaQueFalta(l, 'OS-0004', 'orcado')).toBe('OS-0002');
    expect(proximaQueFalta([linha('OS-0009')], 'OS-0009', 'orcado')).toBeNull();
    expect(proximaQueFalta(l.slice(2, 3), 'OS-0003', 'orcado')).toBeNull();
  });

  it('OS fora da lista começa do topo', () => {
    expect(proximaQueFalta(l, 'OS-9999', 'orcado')).toBe('OS-0002');
    expect(proximaQueFalta([], 'OS-0001', 'orcado')).toBeNull();
  });
});

describe('filtros lembrados', () => {
  const memoria = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      m,
    };
  };

  it('guarda e lê por pessoa', () => {
    const s = memoria();
    const meus = f({ sede: ['PQL3'], soFalta: true });
    gravarFiltros(s, 'Ana@Christus.br', meus);
    expect(lerFiltros(s, 'ana@christus.br')).toEqual(meus);
    expect(lerFiltros(s, 'bia@christus.br')).toEqual(SEM_FILTRO);
  });

  it('sem filtro nenhum, apaga a chave', () => {
    const s = memoria();
    gravarFiltros(s, 'ana@x', f({ sede: ['PQL3'] }));
    gravarFiltros(s, 'ana@x', SEM_FILTRO);
    expect(s.m.has(chaveDosFiltros('ana@x'))).toBe(false);
  });

  it('⚠️ o que veio do navegador é conferido: lixo vira "sem filtro"', () => {
    const s = memoria();
    s.setItem(chaveDosFiltros('ana@x'), '{quebrado');
    expect(lerFiltros(s, 'ana@x')).toEqual(SEM_FILTRO);
    s.setItem(chaveDosFiltros('ana@x'), JSON.stringify({ sede: 'PQL3', servico: [1, 'Poda', ''], soFalta: 'sim', encerradas: true }));
    expect(lerFiltros(s, 'ana@x')).toEqual(f({ servico: ['Poda'], encerradas: true }));
  });

  it('sem e-mail ou sem armazenamento, não lembra e não quebra', () => {
    expect(lerFiltros(null, 'a@x')).toEqual(SEM_FILTRO);
    expect(lerFiltros(memoria(), '')).toEqual(SEM_FILTRO);
    const cheio = { setItem: () => { throw new Error('QuotaExceeded'); }, removeItem: () => {} };
    expect(() => gravarFiltros(cheio, 'a@x', f({ soFalta: true }))).not.toThrow();
  });

  it('tira o que não existe mais nas opções', () => {
    const r = soOQueExiste(f({ sede: ['PQL3', 'VELHA'], etapa: ['Concluída'], soFalta: true }), {
      sede: ['PQL3'],
      servico: [],
      equipe: [],
      etapa: ['Concluída'],
    });
    expect(r).toEqual(f({ sede: ['PQL3'], etapa: ['Concluída'], soFalta: true }));
  });
});
