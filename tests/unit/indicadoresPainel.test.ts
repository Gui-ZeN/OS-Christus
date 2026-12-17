import { describe, expect, it } from 'vitest';
import type { Ticket } from '../../src/types';
import { calcularPainel, filtrosVazios, type FiltrosDoPainel } from '../../src/views/indicadores/painel';
import { PERIODO_PADRAO, alternarMes, janelaDoPeriodo, periodoValido, trocarMes, type Periodo } from '../../src/views/indicadores/periodo';
import { filtrosDoRelatorio, rotuloDoClique } from '../../src/views/indicadores/recorte';
import { queryDoRecorte, recorteDaQuery } from '../../src/navegacao/url';
import { linhaDaOs } from '../../src/utils/linhaDaOs';
import { recortarFila } from '../../src/views/gestao/fila';

/**
 * OS INDICADORES REMODELADOS (F3.10): as contas novas — as LISTAS de OS por trás de cada
 * número, o período de meses marcados, o recorte escrito no PDF e o caminho até a Gestão.
 *
 * ⚠️ O PRIMEIRO BLOCO É O QUE IMPEDE O CLIQUE DE MENTIR: cada número da tela sai de
 * `kpi/calculos.ts` e cada lista de OS é montada aqui à parte. Se as duas regras se
 * separarem, o número diz 5 e a Gestão abre 4.
 */
const agora = new Date(2026, 11, 15, 15, 0, 0);
const dia = (a: number, m: number, d: number) => new Date(a, m - 1, d, 10, 0, 0);

let seq = 0;
function os(campos: Partial<Ticket>): Ticket {
  seq += 1;
  return {
    id: `OS-${String(5000 + seq).padStart(4, '0')}`,
    trackingToken: 't',
    subject: `Assunto ${seq}`,
    requester: 'Solicitante',
    time: dia(2026, 12, 10),
    status: 'Aguardando Orçamento',
    type: 'Manutenção',
    region: 'Universidade',
    sede: 'PQL3',
    sector: '',
    priority: 'Alta',
    assignedTeam: 'Construtora',
    history: [],
    stageEnteredAt: dia(2026, 12, 10),
    ...campos,
  } as Ticket;
}

// Um território pequeno com um caso de cada número.
const base: Ticket[] = [
  os({ status: 'Aguardando Parecer Técnico', priority: 'Urgente' }), // travada (sem classificação)
  os({ status: 'Em andamento', priority: 'Moderado', assignedTeam: 'Elétrica', nextAction: { what: 'x', dueAt: dia(2026, 12, 1) } as Ticket['nextAction'] }),
  os({ status: 'Em andamento', priority: 'Trivial', assignedTeam: 'Elétrica', nextAction: { what: 'x', dueAt: dia(2026, 12, 30) } as Ticket['nextAction'] }),
  os({ status: 'Aguardando aprovação da manutenção', sede: 'SUL3', region: 'Região Sul' }),
  os({ status: 'Nova OS', time: dia(2026, 9, 3), sede: 'SUL3', region: 'Região Sul' }),
  os({ status: 'Encerrada', time: dia(2026, 9, 5), closedAt: dia(2026, 10, 2), avaliacao: { resolveu: false } as Ticket['avaliacao'] }),
  os({ status: 'Cancelada', time: dia(2026, 10, 7), closedAt: dia(2026, 11, 20) }),
  os({ status: 'Encerrada', time: dia(2026, 11, 2), closedAt: dia(2026, 12, 3), avaliacao: { resolveu: true, nota: 5 } as Ticket['avaliacao'] }),
  os({ status: 'Aguardando Orçamento', attention: { state: 'suspensa', reason: 'sem-verba', reviewAt: dia(2027, 1, 20) } as Ticket['attention'] }),
  os({ status: 'Aguardando Orçamento', excludedFromMetrics: true }),
];

const calcular = (periodo: Periodo = PERIODO_PADRAO, filtros: FiltrosDoPainel = filtrosVazios(), todas = base) =>
  calcularPainel({ todas, agora, periodo, filtros, regions: [], sites: [], nomesDeMacroservico: new Map() });

describe('cada número tem a lista das OS que ele conta', () => {
  const p = calcular({ ...PERIODO_PADRAO, modo: 'custom' });

  it('fila agora', () => {
    expect(p.fila.abertas).toHaveLength(5);
    expect(p.fila.travadas.ids).toHaveLength(p.fila.travadas.total);
    expect(p.fila.travadas.motivos.every(m => m.ids.length === m.total)).toBe(true);
    expect(p.fila.proxima.idsComData).toHaveLength(p.fila.proxima.comData);
    expect(p.fila.proxima.idsVencidas).toHaveLength(p.fila.proxima.vencidas);
    expect(p.fila.proxima.vencidas).toBe(1);
    expect(p.fila.urgentes).toHaveLength(3);
    // A aprovação da manutenção é etapa Em execução (etapas.js), como no cartão de antes.
    expect(p.fila.execucao).toHaveLength(3);
    expect(p.fila.validacao).toHaveLength(1);
    // A suspensa fica fora de tudo e aparece só aqui; a de teste, em lugar nenhum.
    expect(p.fila.suspensas).toHaveLength(1);
    for (const grupo of [p.fila.etapas, p.fila.idade, p.fila.urgencia, p.fila.equipes.todas]) {
      expect(grupo.every(g => g.ids.length === g.total)).toBe(true);
    }
    expect(p.fila.esperaNaEtapa.every(e => e.ids.length === e.osNaEtapa)).toBe(true);
  });

  it('“Fila por equipe” tem a líder (a “Capacidade por equipe” lia `[0]` de um objeto e dizia “nenhuma”)', () => {
    expect(p.fila.equipes.itens[0]).toMatchObject({ name: 'Construtora', total: 3 });
    expect(p.fila.equipes.itens).toEqual(p.fila.equipes.todas.slice(0, 8));
  });

  it('no período', () => {
    expect(p.periodo.abertas).toHaveLength(p.periodo.volume.total);
    expect(p.periodo.saidas).toHaveLength(p.periodo.resolucao.amostra);
    expect(p.periodo.avaliacao.idsAvaliadas).toHaveLength(p.periodo.avaliacao.avaliadas);
    expect(p.periodo.avaliacao.idsNaoResolveram).toHaveLength(p.periodo.avaliacao.naoResolveram);
    for (const grupo of [p.periodo.porSede, p.periodo.porCategoria]) {
      expect(grupo.every(g => g.ids.length === g.abertas + g.concluidas + g.canceladas)).toBe(true);
    }
  });

  it('o tempo de resolução conta a cancelada (por isso a tela diz “saíram da fila”, e não “concluídas”)', () => {
    expect(p.periodo.resolucao.amostra).toBe(3);
    expect(p.periodo.saidas.length).toBeGreaterThan(p.periodo.avaliacao.encerradas);
  });
});

describe('o período de meses', () => {
  it('clicar num mês troca; “+ juntar outro mês” soma e tira; tirar o último volta aos 30 dias', () => {
    let periodo = trocarMes(PERIODO_PADRAO, '2026-09');
    periodo = trocarMes(periodo, '2026-10');
    expect(periodo.meses).toEqual(['2026-10']);
    periodo = alternarMes(periodo, '2026-12');
    periodo = alternarMes(periodo, '2026-09');
    expect(periodo.meses).toEqual(['2026-09', '2026-10', '2026-12']);
    periodo = alternarMes(alternarMes(alternarMes(periodo, '2026-09'), '2026-10'), '2026-12');
    expect(periodo.modo).toBe('month');
  });

  it('“no período” conta SÓ os meses marcados: a OS aberta e a fechada em novembro ficam de fora', () => {
    const salteado = calcular({ ...PERIODO_PADRAO, modo: 'meses', meses: ['2026-09', '2026-10', '2026-12'] });
    expect(salteado.janela.salteados).toBe(true);
    // Abertas em set (2), out (1) e dez (4); a de novembro não.
    expect(salteado.periodo.abertas).toHaveLength(7);
    // Saídas: out (1) e dez (1); a cancelada de novembro não.
    expect(salteado.periodo.saidas).toHaveLength(2);
    // A frase do fluxo e o "Ganhou ou perdeu" contam o mesmo que os números.
    expect(salteado.fluxo.abertas).toBe(7);
    expect(salteado.fluxo.saidas).toBe(2);
    const somaDoSaldo = salteado.fluxo.doPeriodo.reduce((s, ponto) => s + ponto.saldoNoPeriodo, 0);
    expect(somaDoSaldo).toBe(salteado.fluxo.saldo);
    // Novembro inteiro fica fora do "Ganhou ou perdeu"; a linha do tempo continua passando por ele.
    expect(salteado.fluxo.doPeriodo.some(ponto => ponto.inicio.getMonth() === 10 && ponto.fim.getMonth() === 10)).toBe(false);
    expect(salteado.fluxo.pontos.some(ponto => ponto.inicio.getMonth() === 10)).toBe(true);
  });

  it('a frase do fluxo bate com “Abertas no período” também nos 30 dias (a semana do balde não vaza)', () => {
    const p = calcular(PERIODO_PADRAO);
    expect(p.periodo.abertas).toHaveLength(4);
    expect(p.fluxo.abertas).toBe(p.periodo.abertas.length);
  });

  it('os rótulos: o atalho é “30 dias” mesmo, e os meses se escrevem curtos', () => {
    const ultima = agora;
    expect(janelaDoPeriodo(PERIODO_PADRAO, agora, ultima).rotulo).toBe('Últimos 30 dias');
    expect(janelaDoPeriodo(trocarMes(PERIODO_PADRAO, '2026-11'), agora, ultima).rotulo).toBe('Novembro de 2026');
    expect(janelaDoPeriodo({ ...PERIODO_PADRAO, modo: 'meses', meses: ['2026-12', '2026-09'] }, agora, ultima).rotulo).toBe('set/26, dez/26');
  });

  it('a memória do navegador é desconfiada: forma errada vira o padrão', () => {
    expect(periodoValido({ modo: 'meses', meses: ['2026-13', 'x'] })).toEqual(PERIODO_PADRAO);
    expect(periodoValido({ modo: 'range', ini: '2026-12-10', fim: '2026-12-01' })).toEqual(PERIODO_PADRAO);
    expect(periodoValido('lixo')).toEqual(PERIODO_PADRAO);
    expect(periodoValido({ modo: 'meses', meses: ['2026-10', '2026-09', '2026-10'] }).meses).toEqual(['2026-09', '2026-10']);
  });
});

describe('os filtros de múltipla escolha', () => {
  it('somam as escolhas e podam o que deixou de ser opção', () => {
    const p = calcular({ ...PERIODO_PADRAO, modo: 'custom' }, { ...filtrosVazios(), sede: ['PQL3', 'SUL3', 'XYZ'] });
    expect(p.efetivos.sede).toEqual(['PQL3', 'SUL3']);
    const so = calcular({ ...PERIODO_PADRAO, modo: 'custom' }, { ...filtrosVazios(), sede: ['SUL3'] });
    expect(so.periodo.abertas).toHaveLength(2);
  });

  it('cada opção traz quantas OS abertas no período ela tem', () => {
    const p = calcular({ ...PERIODO_PADRAO, modo: 'custom' });
    expect(p.opcoes.sede).toEqual([
      { valor: 'PQL3', conta: 6 },
      { valor: 'SUL3', conta: 2 },
    ]);
    expect(p.opcoes.sede.reduce((s, o) => s + o.conta, 0)).toBe(p.periodo.abertas.length);
  });
});

describe('o recorte escrito', () => {
  const opcoes = { grupo: [], regiao: [], etapa: [], urgencia: [], equipe: [], sede: 'ABCDEFGHIJKLM'.split('').map(valor => ({ valor, conta: 1 })) };
  it('lista poucos valores e resume muitos em “7 de 13”; Período, Sede e Região saem sempre', () => {
    expect(filtrosDoRelatorio('Últimos 30 dias', { ...filtrosVazios(), sede: ['A', 'B'] }, opcoes)).toEqual([
      { label: 'Período', value: 'Últimos 30 dias' },
      { label: 'Sede', value: 'A, B' },
      { label: 'Região', value: 'Todas' },
    ]);
    const muitos = filtrosDoRelatorio('x', { ...filtrosVazios(), sede: 'ABCDEFG'.split(''), urgencia: ['Alta'] }, opcoes);
    expect(muitos.find(f => f.label === 'Sede')?.value).toBe('7 de 13');
    expect(muitos.find(f => f.label === 'Urgência')?.value).toBe('Alta');
  });

  it('o rótulo do clique leva o que foi clicado e o recorte', () => {
    expect(rotuloDoClique('Travadas', null, { ...filtrosVazios(), sede: ['PQL3'] })).toBe('Travadas · Sede: PQL3');
  });
});

describe('o clique até a Gestão (`?recorte=`)', () => {
  it('vai e volta pela URL, sem o "OS-" e sem repetir', () => {
    const q = queryDoRecorte('', ['OS-0012', 'os-0345', 'OS-0012'], 'Travadas');
    expect(q).toContain('recorte=0012.0345');
    // A tela vai no caminho (`/gestao`, 17/12), não na query.
    expect(q).not.toContain('view=');
    expect(recorteDaQuery(q)).toEqual({ ids: ['OS-0012', 'OS-0345'], rotulo: 'Travadas' });
  });

  it('o que vem de fora é desconfiado: id sem formato cai, rótulo é cortado', () => {
    const r = recorteDaQuery(`?recorte=0012.abc.<script>.99999999999&de=${encodeURIComponent('x'.repeat(500))}`);
    expect(r?.ids).toEqual(['OS-0012']);
    expect(r?.rotulo).toHaveLength(160);
    expect(recorteDaQuery('?view=gestao')).toBeNull();
  });

  it('pode abrir uma OS junto (a maior espera)', () => {
    expect(new URLSearchParams(queryDoRecorte('', ['OS-0001'], 'x', 'OS-0001')).get('os')).toBe('OS-0001');
  });

  it('na Gestão, o recorte mostra essas OS e só elas, encerradas inclusive; a busca vale por cima', () => {
    const linhas = base.map(t => linhaDaOs(t, [], agora));
    const encerrada = base[5].id;
    const escolhas = { placa: 'travadas' as const, minhas: true, sedes: ['SUL3'], concluidas: false, busca: '', meuEmail: 'a@b', recorte: [encerrada, base[1].id] };
    expect(recortarFila(linhas, escolhas).map(l => l.ticket.id).sort()).toEqual([encerrada, base[1].id].sort());
    expect(recortarFila(linhas, { ...escolhas, busca: base[3].id }).map(l => l.ticket.id)).toEqual([base[3].id]);
  });
});

/*
 * AJUSTES PÓS-AUDITOR (16/12). Cada bloco abaixo nasceu de um mutante que sobreviveu à
 * primeira bateria: o código podia estar errado daquele jeito e nada ficava vermelho.
 */
describe('o PDF bate com a tela (a série mensal conta pela regra do período)', () => {
  const extra = [
    // Abertas e fechadas no começo do mês da ponta, fora dos 30 dias: o balde inteiro as contava.
    os({ status: 'Encerrada', time: dia(2026, 11, 3), closedAt: dia(2026, 11, 10) }),
    os({ status: 'Cancelada', time: dia(2026, 6, 2), closedAt: dia(2026, 6, 20) }),
    os({ status: 'Encerrada', time: dia(2026, 6, 25), closedAt: dia(2026, 7, 1) }),
  ];
  const casos: Array<[string, Periodo]> = [
    ['30 dias', PERIODO_PADRAO],
    ['6 meses', { ...PERIODO_PADRAO, modo: 'semester' }],
    ['intervalo', { ...PERIODO_PADRAO, modo: 'range', ini: '2026-10-15', fim: '2026-12-05' }],
    ['meses salteados', { ...PERIODO_PADRAO, modo: 'meses', meses: ['2026-09', '2026-10', '2026-12'] }],
  ];
  it.each(casos)('%s: a soma do PDF é o número da tela', (_nome, periodo) => {
    const todas = [...base, ...extra];
    const p = calcular(periodo, filtrosVazios(), todas);
    const porId = new Map(todas.map(t => [t.id, t]));
    const soma = (k: 'abertas' | 'encerradas') => p.tendenciaMensal.reduce((s, m) => s + m[k], 0);
    expect(soma('abertas')).toBe(p.fluxo.abertas);
    expect(soma('abertas')).toBe(p.periodo.abertas.length);
    expect(soma('encerradas')).toBe(p.periodo.saidas.filter(id => porId.get(id)?.status !== 'Cancelada').length);
  });
});

describe('cada número respeita a sua base', () => {
  const doze = { ...PERIODO_PADRAO, modo: 'custom' as const };

  it('“Aguardando aprovação da manutenção” segue o recorte', () => {
    expect(calcular(doze).fila.validacao).toHaveLength(1);
    expect(calcular(doze, { ...filtrosVazios(), sede: ['PQL3'] }).fila.validacao).toHaveLength(0);
  });

  it('“Suspensas” segue o recorte (a suspensa é da PQL3)', () => {
    expect(calcular(doze, { ...filtrosVazios(), sede: ['PQL3'] }).fila.suspensas).toHaveLength(1);
    expect(calcular(doze, { ...filtrosVazios(), sede: ['SUL3'] }).fila.suspensas).toHaveLength(0);
  });

  it('“Aguardando decisão” conta as abertas NO PERÍODO, não a fila (a Nova OS de setembro fica fora dos 30 dias)', () => {
    expect(calcular(PERIODO_PADRAO).periodo.decisao).toEqual([base[0].id]);
  });

  it('“disseram que não resolveu” lista quem disse que NÃO resolveu', () => {
    const p = calcular(doze);
    expect(p.periodo.avaliacao.idsNaoResolveram).toEqual([base[5].id]);
    expect(p.periodo.avaliacao.idsAvaliadas.sort()).toEqual([base[5].id, base[7].id].sort());
  });
});

describe('a janela do período (o defeito 6 é o NOME; a janela tem que continuar 30 dias)', () => {
  it('30 dias começam à meia-noite de 29 dias atrás e terminam agora', () => {
    const j = janelaDoPeriodo(PERIODO_PADRAO, agora, agora);
    expect(j.inicio).toEqual(new Date(2026, 10, 16, 0, 0, 0, 0));
    expect(j.fim).toEqual(agora);
    expect(j.noPeriodo(new Date(2026, 10, 16, 0, 30))).toBe(true);
    expect(j.noPeriodo(new Date(2026, 10, 15, 23, 30))).toBe(false);
  });

  it('6 meses também começam à meia-noite', () => {
    expect(janelaDoPeriodo({ ...PERIODO_PADRAO, modo: 'semester' }, agora, agora).inicio).toEqual(new Date(2026, 5, 19, 0, 0, 0, 0));
  });

  it('o intervalo inclui o último dia inteiro', () => {
    const j = janelaDoPeriodo({ ...PERIODO_PADRAO, modo: 'range', ini: '2026-12-01', fim: '2026-12-05' }, agora, agora);
    expect(j.fim).toEqual(new Date(2026, 11, 5, 23, 59, 59, 999));
    expect(j.noPeriodo(new Date(2026, 11, 5, 18, 0))).toBe(true);
    expect(j.noPeriodo(new Date(2026, 11, 6, 0, 0))).toBe(false);
  });
});

describe('o recorte no papel e na URL', () => {
  it('a Unidade sai no PDF quando estreita', () => {
    const vazias = { grupo: [], regiao: [], sede: [], etapa: [], urgencia: [], equipe: [] };
    expect(filtrosDoRelatorio('x', { ...filtrosVazios(), grupo: ['Colégio'] }, vazias)).toContainEqual({ label: 'Unidade', value: 'Colégio' });
    expect(filtrosDoRelatorio('x', filtrosVazios(), vazias).map(f => f.label)).not.toContain('Unidade');
  });

  it('o `?recorte=` para em 5000 ids', () => {
    const numeros = Array.from({ length: 6000 }, (_, i) => String(i + 1).padStart(4, '0')).join('.');
    expect(recorteDaQuery(`?recorte=${numeros}`)?.ids).toHaveLength(5000);
  });
});
