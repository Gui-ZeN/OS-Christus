import { describe, expect, it } from 'vitest';
import type { Ticket } from '../../src/types';
import { calcularPainel, filtrosVazios } from '../../src/views/indicadores/painel';
import { PERIODO_PADRAO } from '../../src/views/indicadores/periodo';
import {
  FORA_DO_CADASTRO,
  OUTROS,
  SEM_FORNECEDOR,
  blocoFinanceiro,
  fornecedorDaOs,
  maioresComOutros,
  podeVerValores,
} from '../../src/views/indicadores/financeiro';

/**
 * O BLOCO FINANCEIRO DOS INDICADORES (17/12): a base (concluídas no período, sem as
 * canceladas), os totais com a mesma regra do Financeiro, as fatias com "Outros", os
 * estouros, o preenchimento e quem vê.
 */
const agora = new Date(2026, 11, 15, 15, 0, 0);
const dia = (a: number, m: number, d: number) => new Date(a, m - 1, d, 10, 0, 0);

let seq = 0;
function os(campos: Partial<Ticket>): Ticket {
  seq += 1;
  return {
    id: `OS-${String(7000 + seq).padStart(4, '0')}`,
    trackingToken: 't',
    subject: `Assunto ${seq}`,
    requester: 'Solicitante',
    time: dia(2026, 12, 1),
    closedAt: dia(2026, 12, 10),
    status: 'Encerrada',
    type: 'Manutenção',
    region: 'Universidade',
    sede: 'PQL3',
    sector: '',
    priority: 'Alta',
    assignedTeam: 'Construtora',
    serviceCatalogName: 'Pintura',
    vendorIds: [],
    history: [],
    stageEnteredAt: dia(2026, 12, 1),
    ...campos,
  } as Ticket;
}
const orc = (previsto: string | null, realizado: string | null) => ({ orcamento: { previsto, realizado } });

const rotulos = {
  sede: (t: Ticket) => t.sede,
  servico: (t: Ticket) => t.serviceCatalogName || 'Sem serviço',
  fornecedor: null,
};

describe('a base: concluídas no período, pela data de conclusão', () => {
  const concluida = os({ ...orc('100', '120') });
  const cancelada = os({ status: 'Cancelada', ...orc('100', '500') });
  const aberta = os({ status: 'Em andamento', closedAt: undefined, ...orc('100', '90') });
  const foraDoPeriodo = os({ closedAt: dia(2026, 8, 1), ...orc('100', '300') });
  const p = calcularPainel({
    todas: [concluida, cancelada, aberta, foraDoPeriodo],
    agora,
    periodo: PERIODO_PADRAO,
    filtros: filtrosVazios(),
    regions: [],
    sites: [],
    nomesDeMacroservico: new Map(),
  });

  it('a cancelada, a aberta e a concluída fora do período ficam fora', () => {
    expect(p.periodo.concluidas.map(t => t.id)).toEqual([concluida.id]);
  });

  it('os totais somam só elas, pela regra do Financeiro', () => {
    const b = blocoFinanceiro(p.periodo.concluidas, rotulos);
    expect(b.resumo.previsto).toBe(100);
    expect(b.resumo.realizado).toBe(120);
    expect(b.resumo.diferencaComparavel).toBe(20);
    expect(b.resumo.comparaveis).toBe(1);
  });

  it('o filtro da tela vale (sede de outra OS some)', () => {
    const outra = os({ sede: 'SUL3', ...orc('10', '10') });
    const q = calcularPainel({
      todas: [concluida, outra],
      agora,
      periodo: PERIODO_PADRAO,
      filtros: { ...filtrosVazios(), sede: ['SUL3'] },
      regions: [],
      sites: [],
      nomesDeMacroservico: new Map(),
    });
    expect(q.periodo.concluidas.map(t => t.id)).toEqual([outra.id]);
  });
});

describe('os totais, o preenchimento e os ids de cada número', () => {
  const a = os({ ...orc('1000', '1500') }); // +500
  const b = os({ ...orc('2000', '1000') }); // -1000
  const soOrcado = os({ ...orc('300', null) });
  const soRealizado = os({ ...orc(null, '80') });
  const nada = os({});
  const bloco = blocoFinanceiro([a, b, soOrcado, soRealizado, nada], rotulos);

  it('orçado e realizado somam cada lado; a diferença só as que têm os dois', () => {
    expect(bloco.resumo.previsto).toBe(3300);
    expect(bloco.resumo.realizado).toBe(2580);
    expect(bloco.resumo.diferencaComparavel).toBe(-500);
    expect(bloco.idsComOrcado).toEqual([a.id, b.id, soOrcado.id]);
    expect(bloco.idsComRealizado).toEqual([a.id, b.id, soRealizado.id]);
    expect(bloco.idsComparaveis).toEqual([a.id, b.id]);
  });

  it('preenchimento: N de M, e as que faltam são as outras', () => {
    expect(bloco.concluidas).toBe(5);
    expect(bloco.idsComparaveis).toHaveLength(2);
    expect(bloco.idsQueFaltam).toEqual([soOrcado.id, soRealizado.id, nada.id]);
  });

  it('nada com valor: o resumo diz zero registros (a tela mostra o vazio)', () => {
    const v = blocoFinanceiro([os({}), os({})], rotulos);
    expect(v.resumo.comRegistro).toBe(0);
    expect(v.porSede).toEqual([]);
    expect(v.estouros).toEqual([]);
    expect(v.idsQueFaltam).toHaveLength(2);
  });
});

describe('realizado por sede, serviço e fornecedor', () => {
  it('soma o realizado por sede, as maiores primeiro, e a OS sem realizado não entra', () => {
    const b = blocoFinanceiro(
      [os({ sede: 'PQL3', ...orc(null, '100') }), os({ sede: 'SUL3', ...orc(null, '300') }), os({ sede: 'PQL3', ...orc(null, '50') }), os({ sede: 'DL2', ...orc('999', null) })],
      rotulos
    );
    expect(b.porSede.map(f => [f.name, f.total, f.ids.length])).toEqual([
      ['SUL3', 300, 1],
      ['PQL3', 150, 2],
    ]);
  });

  it('passando de 8, o resto vira "Outros" com as OS dele', () => {
    const fatias = Array.from({ length: 10 }, (_, i) => ({ name: `S${i}`, total: 100 - i, ids: [`OS-${i}`] }));
    const r = maioresComOutros(fatias);
    expect(r).toHaveLength(9);
    expect(r[8]).toEqual({ name: OUTROS, total: 92 + 91, ids: ['OS-8', 'OS-9'] });
    // Até 8, sem "Outros".
    expect(maioresComOutros(fatias.slice(0, 8)).map(f => f.name)).not.toContain(OUTROS);
  });

  it('por serviço usa o rótulo dado pela tela', () => {
    const b = blocoFinanceiro([os({ serviceCatalogName: 'Elétrica', ...orc(null, '10') }), os({ serviceCatalogName: undefined, ...orc(null, '20') })], rotulos);
    expect(b.porServico.map(f => f.name)).toEqual(['Sem serviço', 'Elétrica']);
  });

  it('o fornecedor é o terceiro do vínculo; dois viram uma fatia; sem terceiro é "Sem fornecedor"', () => {
    const terceiros = [
      { id: 'v1', name: 'Gesso Silva', email: 'gesso@x.local' },
      { id: 'v2', name: 'Alfa Elétrica' },
    ];
    expect(fornecedorDaOs({ vendorIds: ['v1'] }, terceiros)).toBe('Gesso Silva');
    // Ordem alfabética: a mesma dupla é sempre a mesma fatia.
    expect(fornecedorDaOs({ vendorIds: ['v1', 'v2'] }, terceiros)).toBe('Alfa Elétrica + Gesso Silva');
    expect(fornecedorDaOs({ vendorIds: [] }, terceiros)).toBe(SEM_FORNECEDOR);
    // OS antiga: pelo e-mail.
    expect(fornecedorDaOs({ assignedEmail: 'GESSO@x.local' }, terceiros)).toBe('Gesso Silva');
    expect(fornecedorDaOs({ assignedEmail: '' }, terceiros)).toBe(SEM_FORNECEDOR);
    expect(fornecedorDaOs({ vendorIds: ['apagado'] }, terceiros)).toBe(FORA_DO_CADASTRO);

    const b = blocoFinanceiro([os({ vendorIds: ['v1', 'v2'], ...orc(null, '700') }), os({ vendorIds: [], ...orc(null, '30') })], {
      ...rotulos,
      fornecedor: t => fornecedorDaOs(t, terceiros),
    });
    // 700 uma vez só (nada de contar o mesmo dinheiro para os dois).
    expect(b.porFornecedor?.map(f => [f.name, f.total])).toEqual([
      ['Alfa Elétrica + Gesso Silva', 700],
      [SEM_FORNECEDOR, 30],
    ]);
  });

  it('sem o cadastro de terceiros na mão, não há fatia por fornecedor', () => {
    expect(blocoFinanceiro([os({ ...orc(null, '1') })], rotulos).porFornecedor).toBeNull();
  });
});

describe('os maiores estouros', () => {
  it('até 5, do maior acima do orçado em reais para o menor; abaixo e igual não entram', () => {
    const acima = [100, 900, 50, 400, 700, 300].map(d => os({ ...orc('1000', String(1000 + d)) }));
    const abaixo = os({ ...orc('1000', '10') });
    const igual = os({ ...orc('1000', '1000') });
    const b = blocoFinanceiro([...acima, abaixo, igual], rotulos);
    expect(b.estouros.map(e => e.diferenca)).toEqual([900, 700, 400, 300, 100]);
    expect(b.estouros[0]).toMatchObject({ id: acima[1].id, subject: acima[1].subject, fracao: 0.9 });
    // Com menos de 5 acima, a lista não completa com quem ficou abaixo ou igual.
    const poucos = blocoFinanceiro([acima[0], abaixo, igual], rotulos);
    expect(poucos.estouros.map(e => e.id)).toEqual([acima[0].id]);
  });

  it('orçado zero: o estouro entra, sem porcentagem', () => {
    const b = blocoFinanceiro([os({ ...orc('0', '250') })], rotulos);
    expect(b.estouros).toEqual([expect.objectContaining({ diferenca: 250, fracao: null })]);
  });
});

describe('quem vê os valores', () => {
  it('Admin e Gestor; o Usuario não', () => {
    expect(podeVerValores('Admin')).toBe(true);
    expect(podeVerValores('Gestor')).toBe(true);
    expect(podeVerValores('Usuario')).toBe(false);
    expect(podeVerValores(undefined)).toBe(false);
  });
});
