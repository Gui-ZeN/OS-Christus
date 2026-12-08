import { describe, expect, it } from 'vitest';
import type { Ticket } from '../../src/types';
import { linhaDaOs, type LinhaDeOs } from '../../src/utils/linhaDaOs';
import { ETAPAS_DA_FILA, PLACAS_DA_FILA, contarPlacas, filtrosDoPdf, recortarFila, type EscolhasDaFila } from '../../src/views/gestao/fila';
import { descreverRecorte } from '../../api/_lib/listaPdf.js';

/**
 * A FILA DA GESTÃO NOVA (F2.1a): placas, recortes, busca e ordem, sobre OS montadas
 * pela mesma `linhaDaOs` que a tela usa.
 */
const agora = new Date('2026-12-07T12:00:00-03:00');
const haDias = (n: number) => new Date(agora.getTime() - n * 86_400_000);
const emDias = (n: number) => new Date(agora.getTime() + n * 86_400_000);

let seq = 0;
function os(campos: Partial<Ticket>): Ticket {
  seq += 1;
  return {
    id: `OS-${String(1000 + seq).padStart(4, '0')}`,
    trackingToken: 't',
    subject: `Assunto ${seq}`,
    requester: 'Solicitante',
    time: haDias(30),
    status: 'Em andamento',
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
    responsible: { email: 'ricardo@test.local', name: 'Ricardo' },
    stageEnteredAt: haDias(2),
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
  meuEmail: 'ricardo@test.local',
  ...mais,
});
const ids = (linhas: LinhaDeOs[]) => linhas.map(l => l.ticket.id);

// Um território pequeno, com um caso de cada.
const nova = os({ status: 'Nova OS', responsible: null, subject: 'Torneira quebrada' });
const travada = os({ status: 'Aguardando Parecer Técnico', macroServiceId: undefined, serviceCatalogId: undefined, macroServiceName: undefined, serviceCatalogName: undefined, stageEnteredAt: haDias(3) });
const semAndamento = os({ status: 'Aguardando Orçamento', stageEnteredAt: haDias(1), operationalAttention: { kind: 'sem-progresso', dueAt: haDias(1), sourceId: 'x' } });
const paradaSemAtencao = os({ status: 'Aguardando Orçamento', stageEnteredAt: haDias(40) });
const suspensa = os({ status: 'Aguardando Anexo de Contrato', attention: { state: 'suspensa', reason: 'outro', reviewAt: emDias(10) } as Ticket['attention'] });
const agua = os({ status: 'Em andamento', waterIssue: true, sede: 'BN', responsible: { email: 'joana@test.local', name: 'Joana' }, sector: 'Bloco B' });
const semDono = os({ status: 'Aguardando Execução', responsible: null });
const encerrada = os({ status: 'Encerrada', subject: 'Vazamento antigo resolvido', waterIssue: true, responsible: null });
const cancelada = os({ status: 'Cancelada' });
const todas = montar([nova, travada, semAndamento, paradaSemAtencao, suspensa, agua, semDono, encerrada, cancelada]);

describe('as placas da fila', () => {
  it('são Todas, as seis etapas de trabalho e os quatro recortes, sem "Entrada"', () => {
    expect(ETAPAS_DA_FILA).toEqual(['Nova OS', 'Em análise', 'Em orçamento', 'Contratação', 'Aguardando Execução', 'Em execução']);
    expect(PLACAS_DA_FILA.map(p => p.id)).toEqual([
      'todas',
      ...ETAPAS_DA_FILA.map(e => `etapa:${e}`),
      'travadas',
      'suspensas',
      'agua',
      'sem-responsavel',
    ]);
  });

  it('contam só as OS abertas, cada uma na sua etapa', () => {
    const c = contarPlacas(todas, escolhas());
    expect(c.todas).toBe(7);
    expect(c['etapa:Nova OS']).toBe(1);
    expect(c['etapa:Em análise']).toBe(1);
    expect(c['etapa:Em orçamento']).toBe(2);
    expect(c['etapa:Contratação']).toBe(1);
    expect(c['etapa:Aguardando Execução']).toBe(1);
    expect(c['etapa:Em execução']).toBe(1);
    expect(c.travadas).toBe(1);
    expect(c.suspensas).toBe(1);
    // A encerrada também tem água marcada e não conta: o aviso de chuva é para as vivas.
    expect(c.agua).toBe(1);
    // A Nova sem responsável conta; a encerrada sem responsável, não.
    expect(c['sem-responsavel']).toBe(2);
  });

  it('o número da placa é o tamanho da lista que ela abre, com Minhas e Sedes valendo', () => {
    const e = escolhas({ sedes: ['BN'] });
    const c = contarPlacas(todas, e);
    for (const placa of PLACAS_DA_FILA) {
      expect(recortarFila(todas, { ...e, placa: placa.id }).length, placa.id).toBe(c[placa.id]);
    }
    expect(c.todas).toBe(1);
    expect(c.agua).toBe(1);
  });
});

describe('os recortes', () => {
  it('cada placa mostra só o que ela diz', () => {
    expect(ids(recortarFila(todas, escolhas({ placa: 'travadas' })))).toEqual([travada.id]);
    expect(ids(recortarFila(todas, escolhas({ placa: 'suspensas' })))).toEqual([suspensa.id]);
    expect(ids(recortarFila(todas, escolhas({ placa: 'agua' })))).toEqual([agua.id]);
    expect(ids(recortarFila(todas, escolhas({ placa: 'sem-responsavel' }))).sort()).toEqual([nova.id, semDono.id].sort());
    expect(ids(recortarFila(todas, escolhas({ placa: 'etapa:Em orçamento' }))).sort()).toEqual([semAndamento.id, paradaSemAtencao.id].sort());
  });

  it('encerradas ficam fora por padrão e entram com Concluídas', () => {
    expect(ids(recortarFila(todas, escolhas()))).not.toContain(encerrada.id);
    const comConcluidas = ids(recortarFila(todas, escolhas({ concluidas: true })));
    expect(comConcluidas).toContain(encerrada.id);
    expect(comConcluidas).toContain(cancelada.id);
  });

  it('Minhas compara o responsável com quem está logado, sem caixa', () => {
    const minhas = recortarFila(todas, escolhas({ minhas: true, meuEmail: 'JOANA@test.local' }));
    expect(ids(minhas)).toEqual([agua.id]);
  });

  it('Minhas sem e-mail de quem olha não vira "todas"', () => {
    expect(recortarFila(todas, escolhas({ minhas: true, meuEmail: '' }))).toEqual([]);
  });

  it('Sedes é múltipla escolha: uma OU outra', () => {
    const duas = recortarFila(todas, escolhas({ sedes: ['BN', 'PQL3'] }));
    expect(duas.length).toBe(7);
    expect(ids(recortarFila(todas, escolhas({ sedes: ['BN'] })))).toEqual([agua.id]);
  });
});

describe('a busca', () => {
  it('ignora a placa e Minhas, e inclui as concluídas', () => {
    const achou = recortarFila(todas, escolhas({ placa: 'travadas', minhas: true, meuEmail: 'outro@test.local', busca: 'vazamento antigo' }));
    expect(ids(achou)).toEqual([encerrada.id]);
  });

  it('acha pelo número, sem acento, pelo local e pelo responsável', () => {
    expect(ids(recortarFila(todas, escolhas({ busca: agua.id.toLowerCase() })))).toEqual([agua.id]);
    expect(ids(recortarFila(todas, escolhas({ busca: 'bloco b' })))).toEqual([agua.id]);
    expect(ids(recortarFila(todas, escolhas({ busca: 'joana' })))).toEqual([agua.id]);
    expect(ids(recortarFila(todas, escolhas({ busca: 'pintura', placa: 'agua' }))).length).toBeGreaterThan(1);
  });
});

describe('a ordem', () => {
  it('travada, depois sem andamento, depois o resto (mais dias primeiro), encerradas no fim', () => {
    const lista = ids(recortarFila(todas, escolhas({ concluidas: true })));
    expect(lista[0]).toBe(travada.id);
    expect(lista[1]).toBe(semAndamento.id);
    // 40 dias na etapa, mas sem a projeção do servidor: é "resto", à frente dos outros pelos dias.
    expect(lista[2]).toBe(paradaSemAtencao.id);
    expect(lista.slice(-2).sort()).toEqual([encerrada.id, cancelada.id].sort());
  });
});

describe('"sem andamento" é a regra do servidor', () => {
  it('vem de operationalAttention, não dos dias na etapa', () => {
    const porId = new Map(todas.map(l => [l.ticket.id, l]));
    expect(porId.get(semAndamento.id)!.semAndamento).toBe(true);
    expect(porId.get(semAndamento.id)!.dias).toBe(1);
    expect(porId.get(paradaSemAtencao.id)!.semAndamento).toBe(false);
    expect(porId.get(paradaSemAtencao.id)!.dias).toBe(40);
  });

  it('outra atenção do servidor não é "sem andamento"', () => {
    const [linha] = montar([os({ stageEnteredAt: haDias(30), operationalAttention: { kind: 'revisar-mensagem', dueAt: agora, sourceId: 'm' } })]);
    expect(linha.semAndamento).toBe(false);
  });
});

describe('o recorte que vai escrito no PDF da lista', () => {
  const papel = (e: EscolhasDaFila) => descreverRecorte(filtrosDoPdf(e), { total: 9, exibidas: 1 }).filtros;

  it('cada placa de problema e o Minhas aparecem no papel', () => {
    expect(papel(escolhas({ placa: 'suspensas' }))).toContain('Somente suspensas');
    expect(papel(escolhas({ placa: 'sem-responsavel' }))).toContain('Somente sem responsável');
    expect(papel(escolhas({ placa: 'travadas' }))).toContain('Somente travadas');
    expect(papel(escolhas({ placa: 'agua' }))).toContain('Somente problemas de água');
    expect(papel(escolhas({ minhas: true }))).toContain('Somente as minhas');
    expect(papel(escolhas({ placa: 'etapa:Em orçamento', sedes: ['BN', 'PQL3'] }))).toContain('Sede: BN, PQL3 · Etapa: Em orçamento');
    expect(papel(escolhas())).toContain('Sem filtros');
    expect(papel(escolhas({ concluidas: true }))).toContain('Inclui encerradas');
  });

  it('Concluídas com uma placa de problema ou de etapa NÃO diz que inclui encerradas', () => {
    // Essas placas nunca mostram encerrada; o papel não pode dizer que sim.
    for (const placa of ['travadas', 'suspensas', 'agua', 'sem-responsavel', 'etapa:Em orçamento'] as const) {
      expect(papel(escolhas({ placa, concluidas: true })), placa).toContain('Sem encerradas e canceladas');
    }
  });

  it('com busca, só a busca: a placa marcada não foi aplicada e não vai ao papel', () => {
    const texto = papel(escolhas({ busca: ' torneira ', placa: 'suspensas', minhas: true, sedes: ['BN'] }));
    expect(texto).toContain('Busca: "torneira"');
    expect(texto).toContain('Inclui encerradas');
    expect(texto).not.toMatch(/suspensas|minhas|Sede:/);
  });
});
