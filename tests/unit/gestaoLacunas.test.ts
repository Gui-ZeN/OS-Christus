import { describe, expect, it } from 'vitest';
import type { Ticket } from '../../src/types';
import { descreverRecorte } from '../../api/_lib/listaPdf.js';
import {
  FILTROS_PADRAO_DA_FILA,
  codigoDoResponsavel,
  filtrosDaQuery,
  queryComOs,
  queryDaFila,
  responsaveisDosCodigos,
  urlComEstadoDaGestao,
} from '../../src/navegacao/url';
import { linhaDaOs, type LinhaDeOs } from '../../src/utils/linhaDaOs';
import {
  SEM_RESPONSAVEL,
  contarOpcoesDaFila,
  contarPlacas,
  ehMinha,
  filtrosDoPdf,
  ordenarFila,
  recortarFila,
  type EscolhasDaFila,
} from '../../src/views/gestao/fila';
import { emLista } from '../../src/views/gestao/emLista';
import { calcularPainel, filtrosVazios } from '../../src/views/indicadores/painel';
import { territorioDoFormulario } from '../../src/views/publicForm/regras';

/**
 * AS LACUNAS DA GESTÃO NOVA (F3.12, sub-fatia G): o que só a Caixa e a Gestão antiga faziam.
 *   - C2: a URL da Gestão leva placa, Minhas, ordem, Equipe e Responsável (a porta do Início),
 *     com valor estranho caindo no padrão e o recorte valendo mais que a placa;
 *   - a ordem "mais paradas" / "mais recentes";
 *   - os filtros múltiplos Equipe e Responsável ("Sem responsável" soma com nomes);
 *   - o botão "Lista" do compositor;
 *   - os Locais com repetição dos Indicadores (a Reincidência da Gestão antiga).
 */

// ── C2: a URL ─────────────────────────────────────────────────────────────────

describe('C2: os filtros da fila na URL', () => {
  it('lê placa, Minhas, ordem e as listas', () => {
    expect(
      filtrosDaQuery('?view=gestao&placa=agua&minhas=1&ordem=recente&equipe=Civil&equipe=El%C3%A9trica&responsavel=1A2B3C4D&responsavel=none')
    ).toEqual({
      placa: 'agua',
      minhas: true,
      ordem: 'recente',
      equipes: ['Civil', 'Elétrica'],
      responsaveis: ['1a2b3c4d', SEM_RESPONSAVEL],
    });
    expect(filtrosDaQuery('?placa=etapa%3AEm%20an%C3%A1lise').placa).toBe('etapa:Em análise');
  });

  it('valor inválido cai no padrão', () => {
    expect(filtrosDaQuery('')).toEqual(FILTROS_PADRAO_DA_FILA);
    expect(filtrosDaQuery('?placa=qualquer&minhas=true&ordem=alfabetica')).toEqual(FILTROS_PADRAO_DA_FILA);
    expect(filtrosDaQuery('?placa=etapa%3AInventada').placa).toBe('todas');
    // Vazio e repetido não viram opção; lista fabricada é cortada.
    expect(filtrosDaQuery('?equipe=&equipe=%20&equipe=Civil&equipe=Civil').equipes).toEqual(['Civil']);
    const muitas = Array.from({ length: 80 }, (_, i) => `equipe=E${i}`).join('&');
    expect(filtrosDaQuery(`?${muitas}`).equipes).toHaveLength(50);
  });

  it('com recorte, os filtros da URL não valem (a ordem vale)', () => {
    expect(filtrosDaQuery('?recorte=0012.0034&de=x&placa=agua&minhas=1&equipe=Civil&ordem=recente')).toEqual({
      ...FILTROS_PADRAO_DA_FILA,
      ordem: 'recente',
    });
  });

  it('escreve só o que não é padrão, leva o view junto e não mexe no resto', () => {
    expect(queryDaFila('', FILTROS_PADRAO_DA_FILA)).toBe('');
    const q = queryDaFila('?os=OS-0007&placa=travadas&equipe=Velha', {
      placa: 'agua',
      minhas: true,
      ordem: 'recente',
      equipes: ['Civil', 'A.B'],
      responsaveis: ['1a2b3c4d'],
    });
    const p = new URLSearchParams(q);
    expect(p.get('os')).toBe('OS-0007');
    expect(p.get('view')).toBe('gestao');
    expect(p.get('placa')).toBe('agua');
    expect(p.get('minhas')).toBe('1');
    expect(p.get('ordem')).toBe('recente');
    // Repetidos, não separados por ponto: nome de equipe pode ter ponto.
    expect(p.getAll('equipe')).toEqual(['Civil', 'A.B']);
    expect(p.getAll('responsavel')).toEqual(['1a2b3c4d']);
    // Ida e volta.
    expect(filtrosDaQuery(q)).toEqual({ placa: 'agua', minhas: true, ordem: 'recente', equipes: ['Civil', 'A.B'], responsaveis: ['1a2b3c4d'] });
    // Voltar ao padrão limpa os parâmetros.
    expect(queryDaFila(q, FILTROS_PADRAO_DA_FILA)).toBe('?os=OS-0007&view=gestao');
  });

  it('o estado da Gestão na URL (OS, recorte ou filtro) é o que segura o view', () => {
    for (const q of ['?os=OS-0001', '?recorte=0001&de=x', '?placa=agua', '?minhas=1', '?ordem=recente', '?equipe=Civil', '?responsavel=none'])
      expect(urlComEstadoDaGestao(new URLSearchParams(q)), q).toBe(true);
    expect(urlComEstadoDaGestao(new URLSearchParams('?view=gestao&tema=x'))).toBe(false);
  });

  it('fechar a OS não tira o view quando há filtro na URL', () => {
    expect(queryComOs('?view=gestao&os=OS-0001&placa=agua', null)).toBe('?view=gestao&placa=agua');
    expect(queryComOs('?view=gestao&os=OS-0001', null)).toBe('');
  });
});

// ── R1 (seguranca): o responsável vai na URL como código, nunca como e-mail ────

describe('o código do responsável na URL', () => {
  const EMAILS = ['ana@test.local', 'bruno@test.local', 'carla.souza@test.local'];

  it('é curto, estável, sem "@" e não depende da caixa nem de espaço', () => {
    const codigo = codigoDoResponsavel('ana@test.local');
    expect(codigo).toMatch(/^[0-9a-f]{8}$/);
    expect(codigoDoResponsavel(' Ana@Test.LOCAL ')).toBe(codigo);
    expect(codigoDoResponsavel('bruno@test.local')).not.toBe(codigo);
    expect(codigoDoResponsavel(SEM_RESPONSAVEL)).toBe('none');
  });

  it('ida e volta: e-mails → códigos na URL → os mesmos e-mails, e a URL não leva "@"', () => {
    const marcados = ['bruno@test.local', SEM_RESPONSAVEL];
    const q = queryDaFila('', { ...FILTROS_PADRAO_DA_FILA, responsaveis: marcados.map(codigoDoResponsavel) });
    expect(q).not.toMatch(/@|%40/);
    expect(responsaveisDosCodigos(filtrosDaQuery(q).responsaveis, EMAILS)).toEqual(marcados);
  });

  it('código estranho, e-mail cru ou de quem não está na lista é ignorado', () => {
    const forasteiro = codigoDoResponsavel('outro@test.local');
    const daUrl = filtrosDaQuery(`?responsavel=zzzz&responsavel=ana%40test.local&responsavel=${forasteiro}&responsavel=${codigoDoResponsavel('ana@test.local')}`);
    expect(responsaveisDosCodigos(daUrl.responsaveis, EMAILS)).toEqual(['ana@test.local']);
    expect(responsaveisDosCodigos([], EMAILS)).toEqual([]);
  });

  it('dois e-mails com o mesmo código: vale o primeiro na ordem alfabética, sempre', () => {
    // Par achado por força bruta (FNV-1a de 32 bits): os dois dão cf0ca21c.
    const [a, b] = ['2slby12n3@test.local', '3f9ig1g8x@test.local'];
    expect(codigoDoResponsavel(a)).toBe(codigoDoResponsavel(b));
    expect(responsaveisDosCodigos([codigoDoResponsavel(b)], [b, a])).toEqual([a]);
    expect(responsaveisDosCodigos([codigoDoResponsavel(a)], [a, b])).toEqual([a]);
  });
});

// ── A fila: ordem, Equipe, Responsável ────────────────────────────────────────

const agora = new Date('2026-12-16T12:00:00-03:00');
const haDias = (n: number) => new Date(agora.getTime() - n * 86_400_000);
let seq = 0;
function os(campos: Partial<Ticket>): Ticket {
  seq += 1;
  return {
    id: `OS-${String(2000 + seq).padStart(4, '0')}`,
    trackingToken: 't',
    subject: `Assunto ${seq}`,
    requester: 'Solicitante',
    time: haDias(60),
    status: 'Aguardando Orçamento',
    type: 'Manutenção',
    region: 'Universidade',
    sede: 'PQL3',
    sector: '',
    priority: 'Média',
    history: [],
    macroServiceId: 'm',
    macroServiceName: 'Civil',
    serviceCatalogId: 's',
    serviceCatalogName: 'Pintura',
    responsible: { email: 'ana@test.local', name: 'Ana' },
    assignedTeam: 'Civil',
    stageEnteredAt: haDias(5),
    ...campos,
  } as Ticket;
}
const montar = (tickets: Ticket[]): LinhaDeOs[] => tickets.map(t => linhaDaOs(t, [], agora));
const escolhas = (mais: Partial<EscolhasDaFila> = {}): EscolhasDaFila => ({
  placa: 'todas',
  minhas: false,
  sedes: [],
  concluidas: false,
  busca: '',
  meuEmail: 'ana@test.local',
  ...mais,
});
const ids = (linhas: LinhaDeOs[]) => linhas.map(l => l.ticket.id);

const antiga = os({ stageEnteredAt: haDias(40) });
const travadaRecente = os({ status: 'Aguardando Parecer Técnico', macroServiceId: undefined, serviceCatalogId: undefined, macroServiceName: undefined, serviceCatalogName: undefined, stageEnteredAt: haDias(1) });
const media = os({ stageEnteredAt: haDias(10), assignedTeam: 'Elétrica', responsible: { email: 'bruno@test.local', name: 'Bruno' } });
const semDono = os({ stageEnteredAt: haDias(3), assignedTeam: 'Elétrica', responsible: null });
const concluida = os({ status: 'Encerrada', stageEnteredAt: haDias(0) });
const todas = montar([antiga, travadaRecente, media, semDono, concluida]);

describe('a ordem da lista', () => {
  it('"mais paradas" é a ordem da fila; é o padrão', () => {
    expect(ids(ordenarFila(todas))).toEqual([travadaRecente.id, antiga.id, media.id, semDono.id, concluida.id]);
    expect(ids(recortarFila(todas, escolhas({ concluidas: true })))).toEqual(ids(ordenarFila(todas, 'parada')));
  });

  it('"mais recentes": a que entrou na etapa por último primeiro, encerradas no fim', () => {
    expect(ids(ordenarFila(todas, 'recente'))).toEqual([travadaRecente.id, semDono.id, media.id, antiga.id, concluida.id]);
    expect(ids(recortarFila(todas, escolhas({ ordem: 'recente' })))).toEqual([travadaRecente.id, semDono.id, media.id, antiga.id]);
  });

  it('vale também na busca e no recorte', () => {
    expect(ids(recortarFila(todas, escolhas({ ordem: 'recente', busca: 'Assunto' })))[0]).toBe(travadaRecente.id);
    expect(ids(recortarFila(todas, escolhas({ ordem: 'recente', recorte: [antiga.id, media.id] })))).toEqual([media.id, antiga.id]);
  });
});

describe('Equipe e Responsável, múltiplos', () => {
  it('dentro do filtro é OU; entre filtros é E', () => {
    expect(ids(recortarFila(todas, escolhas({ equipes: ['Elétrica'] }))).sort()).toEqual([media.id, semDono.id].sort());
    expect(recortarFila(todas, escolhas({ equipes: ['Elétrica', 'Civil'] }))).toHaveLength(4);
    expect(ids(recortarFila(todas, escolhas({ equipes: ['Elétrica'], responsaveis: ['bruno@test.local'] })))).toEqual([media.id]);
  });

  it('"Sem responsável" soma com nomes', () => {
    expect(ids(recortarFila(todas, escolhas({ responsaveis: [SEM_RESPONSAVEL] })))).toEqual([semDono.id]);
    expect(ids(recortarFila(todas, escolhas({ responsaveis: [SEM_RESPONSAVEL, 'bruno@test.local'] }))).sort()).toEqual([media.id, semDono.id].sort());
  });

  it('as placas contam com Equipe e Responsável aplicados', () => {
    expect(contarPlacas(todas, escolhas({ equipes: ['Elétrica'] })).todas).toBe(2);
    expect(contarPlacas(todas, escolhas({ equipes: ['Elétrica'] }))['sem-responsavel']).toBe(1);
  });

  it('a conta de cada opção ignora o próprio menu e respeita o resto', () => {
    const c = contarOpcoesDaFila(todas, escolhas({ equipes: ['Elétrica'] }));
    // O menu de Equipe conta como se nada estivesse marcado nele.
    expect(c.equipes.get('Civil')).toBe(2);
    expect(c.equipes.get('Elétrica')).toBe(2);
    // O de Responsável conta só dentro da Elétrica.
    expect(c.responsaveis.get('bruno@test.local')).toBe(1);
    expect(c.responsaveis.get(SEM_RESPONSAVEL)).toBe(1);
    expect(c.responsaveis.get('ana@test.local')).toBeUndefined();
    // A placa também vale.
    expect(contarOpcoesDaFila(todas, escolhas({ placa: 'travadas' })).equipes.get('Civil')).toBe(1);
  });

  it('com um responsável marcado, os outros do menu continuam com a sua conta', () => {
    const c = contarOpcoesDaFila(todas, escolhas({ responsaveis: ['ana@test.local'] }));
    expect(c.responsaveis.get('bruno@test.local')).toBe(1);
    expect(c.responsaveis.get(SEM_RESPONSAVEL)).toBe(1);
    expect(c.responsaveis.get('ana@test.local')).toBe(2);
    // E o de Equipe, com o responsável marcado, conta só as dela.
    expect(c.equipes.get('Elétrica')).toBeUndefined();
  });

  it('"Minhas" é o mesmo predicado exportado para o Início', () => {
    expect(ehMinha(todas[0], 'ANA@test.local ')).toBe(true);
    expect(ehMinha(todas[3], 'ana@test.local')).toBe(false);
    // Sem e-mail de quem está logado não casa com ninguém (nem com a OS sem responsável).
    expect(ehMinha(todas[3], '')).toBe(false);
    expect(recortarFila(todas, escolhas({ minhas: true, meuEmail: '' }))).toHaveLength(0);
    expect(ids(recortarFila(todas, escolhas({ minhas: true })))).toEqual(
      ids(recortarFila(todas, escolhas())).filter(id => id !== media.id && id !== semDono.id)
    );
  });

  it('o PDF escreve Equipe, Responsável (pelo nome) e a ordem', () => {
    const papel = descreverRecorte(
      filtrosDoPdf(escolhas({ equipes: ['Elétrica'], responsaveis: [SEM_RESPONSAVEL, 'bruno@test.local'], ordem: 'recente' }), v =>
        v === SEM_RESPONSAVEL ? 'Sem responsável' : 'Bruno'
      ),
      { total: 5, exibidas: 2 }
    ).filtros;
    expect(papel).toContain('Equipe: Elétrica');
    expect(papel).toContain('Responsável: Sem responsável, Bruno');
    expect(papel).toContain('Mais recentes primeiro');
    expect(descreverRecorte(filtrosDoPdf(escolhas()), { total: 5, exibidas: 4 }).filtros).toContain(
      'Travadas e sem andamento primeiro'
    );
  });
});

// ── O botão Lista ─────────────────────────────────────────────────────────────

describe('Lista no compositor', () => {
  it('sem seleção, a linha do cursor vira item e o cursor anda junto', () => {
    expect(emLista('trocar a lâmpada', 5, 5)).toEqual({ texto: '- trocar a lâmpada', inicio: 7, fim: 7 });
    const texto = 'Itens:\nlâmpada\ntomada';
    expect(emLista(texto, 10, 10)).toEqual({ texto: 'Itens:\n- lâmpada\ntomada', inicio: 12, fim: 12 });
    // Campo vazio: o traço para começar a lista.
    expect(emLista('', 0, 0)).toEqual({ texto: '- ', inicio: 2, fim: 2 });
    // Cursor no começo de uma linha que começa com quebra.
    expect(emLista('\nabc', 0, 0).texto).toBe('- \nabc');
  });

  it('com seleção, cada linha tocada vira item; a seleção cobre as linhas', () => {
    const texto = 'Itens:\nlâmpada\ntomada\nfim';
    const inicio = texto.indexOf('mpada');
    const fim = texto.indexOf('mada') + 2;
    const r = emLista(texto, inicio, fim);
    expect(r.texto).toBe('Itens:\n- lâmpada\n- tomada\nfim');
    expect(r.texto.slice(r.inicio, r.fim)).toBe('- lâmpada\n- tomada');
  });

  it('linha que já é item não vira "- - "; linha em branco no meio fica em branco', () => {
    expect(emLista('- a\nb', 0, 5).texto).toBe('- a\n- b');
    expect(emLista('a\n\nb', 0, 4).texto).toBe('- a\n\n- b');
    // A seleção que termina logo depois da quebra não pega a linha de baixo.
    expect(emLista('a\nb', 0, 2).texto).toBe('- a\nb');
  });
});

// ── Locais com repetição (Indicadores) ────────────────────────────────────────

describe('Locais com repetição nos Indicadores', () => {
  const noMes = (d: number) => new Date(2026, 11, d, 10, 0, 0);
  const t = (campos: Partial<Ticket>) => os({ time: noMes(5), stageEnteredAt: noMes(5), ...campos });
  const telhado1 = t({ ambientes: ['telhado'], waterIssue: true });
  const telhado2 = t({ subject: 'Goteira no telhado do bloco B', waterIssue: true });
  const telhado3 = t({ ambientes: ['telhado'], status: 'Encerrada', closedAt: noMes(8) });
  const telhadoOutraSede = t({ ambientes: ['telhado'], sede: 'SUL3', waterIssue: true });
  const banheiro1 = t({ ambientes: ['banheiro'], assignedTeam: 'Elétrica' });
  const banheiro2 = t({ ambientes: ['banheiro'], assignedTeam: 'Elétrica' });
  const foraDoPeriodo = t({ ambientes: ['banheiro'], time: new Date(2026, 5, 1) });
  const suspensa = t({ ambientes: ['telhado'], attention: { state: 'suspensa', reason: 'sem-verba', reviewAt: new Date(2027, 1, 1) } as Ticket['attention'] });
  const base = [telhado1, telhado2, telhado3, telhadoOutraSede, banheiro1, banheiro2, foraDoPeriodo, suspensa];
  const calcular = (filtros = filtrosVazios()) =>
    calcularPainel({
      todas: base,
      agora: new Date(2026, 11, 16, 12),
      periodo: { modo: 'month', meses: [], ini: '', fim: '' },
      filtros,
      regions: [],
      sites: [],
      nomesDeMacroservico: new Map(),
    }).periodo.reincidencia;

  it('agrupa por sede e lugar, entre as abertas no período (suspensa e de outro período fora)', () => {
    const r = calcular();
    expect(r.todos.map(g => [g.sede, g.tag, [...g.ticketIds].sort()])).toEqual([
      ['PQL3', 'telhado', [telhado1.id, telhado2.id, telhado3.id].sort()],
      ['PQL3', 'banheiro', [banheiro1.id, banheiro2.id].sort()],
    ]);
  });

  it('"só goteira" refaz a conta só com as de goteira', () => {
    expect(calcular().agua.map(g => [g.sede, g.tag, [...g.ticketIds].sort()])).toEqual([
      ['PQL3', 'telhado', [telhado1.id, telhado2.id].sort()],
    ]);
  });

  it('os filtros da tela valem', () => {
    expect(calcular({ ...filtrosVazios(), equipe: ['Elétrica'] }).todos.map(g => g.tag)).toEqual(['banheiro']);
  });
});

// ── Nova OS da Gestão: só o território ────────────────────────────────────────

describe('Nova OS da Gestão: região e sede só do território', () => {
  const regioes = [
    { id: 'uni', name: 'Universidade' },
    { id: 'sul', name: 'Região Sul' },
  ];
  const sedes = [
    { id: 'pql3', code: 'PQL3', regionId: 'uni' },
    { id: 'dl', code: 'DL', regionId: 'uni' },
    { id: 'sul3', code: 'SUL3', regionId: 'sul' },
  ];

  it('Admin (sem escopo): tudo, nada escolhido', () => {
    const t = territorioDoFormulario(regioes, sedes, null);
    expect(t.regioes).toEqual(regioes);
    expect(t.sedes).toEqual(sedes);
    expect(t.preenchido).toBeNull();
  });

  it('uma sede no território: só ela, já escolhida', () => {
    const t = territorioDoFormulario(regioes, sedes, ['pql3']);
    expect(t.regioes.map(r => r.id)).toEqual(['uni']);
    expect(t.sedes.map(s => s.id)).toEqual(['pql3']);
    expect(t.preenchido).toEqual({ region: 'Universidade', sede: 'PQL3' });
  });

  it('uma região com duas sedes: a região vem escolhida, a sede não', () => {
    const t = territorioDoFormulario(regioes, sedes, ['pql3', 'dl']);
    expect(t.sedes.map(s => s.id)).toEqual(['pql3', 'dl']);
    expect(t.preenchido).toEqual({ region: 'Universidade', sede: '' });
  });

  it('duas regiões: as duas, nada escolhido; território vazio não abre o catálogo', () => {
    const t = territorioDoFormulario(regioes, sedes, ['pql3', 'sul3']);
    expect(t.regioes.map(r => r.id)).toEqual(['uni', 'sul']);
    expect(t.preenchido).toBeNull();
    const vazio = territorioDoFormulario(regioes, sedes, []);
    expect(vazio.regioes).toEqual([]);
    expect(vazio.sedes).toEqual([]);
  });
});
