import { describe, expect, it } from 'vitest';
import { recorteDaQuery } from '../../src/navegacao/url';
import type { Ticket } from '../../src/types';
import { linhaDaOs, type LinhaDeOs } from '../../src/utils/linhaDaOs';
import { contarPlacas, recortarFila, type EscolhasDaFila, type PlacaDaFila } from '../../src/views/gestao/fila';
import { agendaDoInicio } from '../../src/views/inicio/agenda';
import { PLACA_NOVA_OS, escolhasDaGestaoAoAbrir, numerosDoInicio, queryDaPlaca, type ChaveDoNumero } from '../../src/views/inicio/numeros';
import { faixaDaChuva } from '../../src/views/inicio/tempo';

/**
 * O INÍCIO (F3.12): números que são os da Gestão, a agenda de Fortaleza e as faixas
 * do tempo. Funções puras; a tela é prova do E2E (`tests/inicio.e2e.spec.ts`).
 */
const EU = 'eu@test.local';
const agora = new Date('2026-12-16T10:00:00-03:00'); // quarta, 10h em Fortaleza
const haDias = (n: number, de = agora) => new Date(de.getTime() - n * 86_400_000);
const emDias = (n: number, de = agora) => new Date(de.getTime() + n * 86_400_000);

let seq = 0;
function os(campos: Partial<Ticket>): Ticket {
  seq += 1;
  return {
    id: `OS-${String(2000 + seq).padStart(4, '0')}`,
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
    responsible: { email: 'outra@test.local', name: 'Outra' },
    stageEnteredAt: haDias(2),
    ...campos,
  } as Ticket;
}
const montar = (tickets: Ticket[], quando = agora): LinhaDeOs[] => tickets.map(t => linhaDaOs(t, [], quando));
const acao = (dueAt: Date | null, what = 'Fazer a coisa', dono?: { ownerEmail?: string; ownerName?: string }) =>
  ({ nextAction: { what, dueAt, ...dono } }) as Partial<Ticket>;
const suspensao = (reviewAt: Date) => ({ attention: { state: 'suspensa', reason: 'outro', reviewAt } }) as Partial<Ticket>;
const ids = (lista: { id: string }[]) => lista.map(a => a.id);

// ── Um território com um caso de cada ────────────────────────────────────────────
const nova1 = os({ status: 'Nova OS', responsible: null, stageEnteredAt: haDias(5) });
const nova2 = os({ status: 'Nova OS', responsible: null, stageEnteredAt: haDias(1) });
const travada = os({ status: 'Aguardando Parecer Técnico', macroServiceId: undefined, serviceCatalogId: undefined, macroServiceName: undefined, serviceCatalogName: undefined });
const minha = os({ status: 'Aguardando Orçamento', responsible: { email: 'EU@test.local', name: 'Eu' } });
const minhaEncerrada = os({ status: 'Encerrada', responsible: { email: EU, name: 'Eu' } });
const semAndamento = os({ status: 'Aguardando Orçamento', stageEnteredAt: haDias(12), operationalAttention: { kind: 'sem-progresso', dueAt: haDias(1), sourceId: 'x' } });
const validar = os({ status: 'Aguardando aprovação da manutenção' });
const suspensa = os({ status: 'Aguardando Anexo de Contrato', responsible: null, ...suspensao(emDias(10)) });
const agua = os({ status: 'Em andamento', waterIssue: true });
const naoResolvida = os({ status: 'Encerrada', avaliacao: { resolveu: false, em: haDias(10) }, closedAt: haDias(12) });
const naoResolvidaSemData = os({ status: 'Encerrada', avaliacao: { resolveu: false, em: null }, closedAt: haDias(3) });
const naoResolvidaAntiga = os({ status: 'Encerrada', avaliacao: { resolveu: false, em: haDias(40) }, closedAt: haDias(41) });
const resolvida = os({ status: 'Encerrada', avaliacao: { resolveu: true, em: haDias(2) }, closedAt: haDias(3) });
const canceladaNaoResolvida = os({ status: 'Cancelada', avaliacao: { resolveu: false, em: haDias(2) } });
const todas = montar([nova1, nova2, travada, minha, minhaEncerrada, semAndamento, validar, suspensa, agua, naoResolvida, naoResolvidaSemData, naoResolvidaAntiga, resolvida, canceladaNaoResolvida]);

const numeros = (linhas = todas, soltos: Parameters<typeof numerosDoInicio>[3] = null) => numerosDoInicio(linhas, EU, agora, soltos);
const valorDe = (chave: ChaveDoNumero, lista = numeros()) => lista.find(n => n.chave === chave)?.valor ?? 0;
const escolhas = (mais: Partial<EscolhasDaFila> = {}): EscolhasDaFila => ({ ...escolhasDaGestaoAoAbrir(EU), ...mais });

describe('o número do Início é o da placa da Gestão', () => {
  const PLACAS: Array<[ChaveDoNumero, PlacaDaFila]> = [
    ['nova', PLACA_NOVA_OS],
    ['semResponsavel', 'sem-responsavel'],
    ['travadas', 'travadas'],
    ['suspensas', 'suspensas'],
  ];

  it.each(PLACAS)('%s = a contagem da placa e o tamanho da lista que ela abre', (chave, placa) => {
    const daGestao = contarPlacas(todas, escolhas())[placa];
    expect(daGestao).toBeGreaterThan(0);
    expect(valorDe(chave)).toBe(daGestao);
    expect(valorDe(chave)).toBe(recortarFila(todas, escolhas({ placa })).length);
  });

  it('"Sob sua responsabilidade" = a Gestão com Minhas ligado (abertas, e-mail sem caixa)', () => {
    const daGestao = recortarFila(todas, escolhas({ minhas: true })).length;
    expect(daGestao).toBe(1);
    expect(valorDe('minhas')).toBe(daGestao);
  });

  it('cada número leva à Gestão filtrada pela URL do contrato C2', () => {
    const porChave = Object.fromEntries(numeros().map(n => [n.chave, n.query]));
    expect(new URLSearchParams(porChave.nova).get('view')).toBe('gestao');
    expect(new URLSearchParams(porChave.nova).get('placa')).toBe('etapa:Nova OS');
    expect(new URLSearchParams(porChave.travadas).get('placa')).toBe('travadas');
    expect(porChave.minhas).toBe('?view=gestao&minhas=1');
    expect(recorteDaQuery(porChave.semAndamento)?.ids).toEqual([semAndamento.id]);
    expect(recorteDaQuery(porChave.validar)?.ids).toEqual([validar.id]);
    expect(new URLSearchParams(queryDaPlaca('agua')).get('placa')).toBe('agua');
  });

  it('com a mesma base, a goteira do Início é a placa Goteira', () => {
    expect(contarPlacas(todas, escolhas()).agua).toBe(1);
  });
});

describe('"Avaliadas como não resolvidas"', () => {
  it('conta encerradas com resolveu === false nos últimos 30 dias (data da avaliação; sem ela, a do fechamento)', () => {
    const n = numeros().find(x => x.chave === 'naoResolvidas');
    expect(n?.grupo).toBe('acompanhar');
    expect(n?.valor).toBe(2);
    expect(recorteDaQuery(n!.query)?.ids.sort()).toEqual([naoResolvida.id, naoResolvidaSemData.id].sort());
  });

  it('não conta a antiga, a resolvida, a cancelada nem a que reabriu', () => {
    const reaberta = os({ status: 'Em andamento', avaliacao: { resolveu: false, em: haDias(1) } });
    const so = montar([naoResolvidaAntiga, resolvida, canceladaNaoResolvida, reaberta]);
    expect(numeros(so).some(n => n.chave === 'naoResolvidas')).toBe(false);
  });

  it('a data que vale é a da avaliação: fechada há 40 dias e avaliada há 5 conta', () => {
    const avaliadaTarde = os({ status: 'Encerrada', avaliacao: { resolveu: false, em: haDias(5) }, closedAt: haDias(40) });
    expect(valorDe('naoResolvidas', numeros(montar([avaliadaTarde])))).toBe(1);
  });

  it('a janela é de 30 dias exatos, com o 30º dentro', () => {
    const noLimite = os({ status: 'Encerrada', avaliacao: { resolveu: false, em: haDias(30) }, closedAt: haDias(31) });
    const umMinutoAlem = os({ status: 'Encerrada', avaliacao: { resolveu: false, em: new Date(haDias(30).getTime() - 60_000) } });
    expect(valorDe('naoResolvidas', numeros(montar([noLimite])))).toBe(1);
    expect(valorDe('naoResolvidas', numeros(montar([umMinutoAlem])))).toBe(0);
  });
});

describe('zero não aparece', () => {
  it('sem OS, nenhum número; nem e-mails soltos zerados ou desconhecidos', () => {
    expect(numeros([], null)).toEqual([]);
    expect(numeros([], { pendentes: 0, truncado: false })).toEqual([]);
  });

  it('só o que tem: sem "Sob sua responsabilidade" para quem não responde por nada', () => {
    const lista = numerosDoInicio(todas, 'ninguem@test.local', agora);
    expect(lista.every(n => n.valor > 0)).toBe(true);
    expect(lista.some(n => n.chave === 'minhas')).toBe(false);
  });

  it('e-mails soltos vêm primeiro, em "triar", com o teto do servidor', () => {
    const lista = numeros(todas, { pendentes: 300, truncado: true });
    expect(lista[0]).toMatchObject({ chave: 'soltos', grupo: 'triar', valor: 300, mais: true, query: '?view=triagem' });
  });
});

describe('a agenda: Vencidas · Hoje · Esta semana, no dia de Fortaleza', () => {
  const as = (h: string, dia = '2026-12-16') => new Date(`${dia}T${h}:00-03:00`);

  it('separa pelo instante e pelo dia de Fortaleza; o que venceu hoje cedo vai para Vencidas', () => {
    const hojeCedo = os(acao(as('09:30'), 'Visita do fornecedor'));
    const hojeTarde = os(acao(as('14:00')));
    const ha4dias = os(acao(as('08:00', '2026-12-12')));
    const amanha = os(acao(as('10:00', '2026-12-17')));
    const em7 = os(acao(as('23:59', '2026-12-23')));
    const em8 = os(acao(as('00:01', '2026-12-24')));
    const a = agendaDoInicio(montar([hojeTarde, em8, hojeCedo, amanha, ha4dias, em7]), agora);
    expect(ids(a.vencidas)).toEqual([ha4dias.id, hojeCedo.id]);
    expect(a.vencidas.map(v => v.diasDeAtraso)).toEqual([4, 0]);
    expect(ids(a.hoje)).toEqual([hojeTarde.id]);
    expect(ids(a.semana)).toEqual([amanha.id, em7.id]);
  });

  it('encerradas, canceladas e suspensas (vigentes) ficam fora; a suspensão vencida volta', () => {
    const encerrada = os({ status: 'Encerrada', ...acao(as('14:00')) });
    const cancelada = os({ status: 'Cancelada', ...acao(as('14:00')) });
    const suspensaVigente = os({ ...acao(as('14:00')), ...suspensao(emDias(3)) });
    const suspensaVencida = os({ ...acao(as('15:00')), ...suspensao(haDias(1)) });
    const a = agendaDoInicio(montar([encerrada, cancelada, suspensaVigente, suspensaVencida]), agora);
    expect(ids([...a.vencidas, ...a.hoje, ...a.semana])).toEqual([suspensaVencida.id]);
  });

  it('sem data ou sem texto não entra: a agenda é só o que alguém combinou', () => {
    const a = agendaDoInicio(montar([os(acao(null)), os(acao(as('14:00'), '   ')), os({ nextAction: null })]), agora);
    expect(a).toEqual({ vencidas: [], hoje: [], semana: [] });
  });

  it('a virada é à meia-noite de Fortaleza, não à de UTC', () => {
    const tarde = os(acao(as('23:30')));
    const madrugada = os(acao(as('00:30', '2026-12-17')));
    // 23h em Fortaleza já é 02h do dia 17 em UTC.
    const as23 = as('23:00');
    let a = agendaDoInicio(montar([tarde, madrugada], as23), as23);
    expect(ids(a.hoje)).toEqual([tarde.id]);
    expect(ids(a.semana)).toEqual([madrugada.id]);

    const as0010 = as('00:10', '2026-12-17');
    a = agendaDoInicio(montar([tarde, madrugada], as0010), as0010);
    expect(ids(a.vencidas)).toEqual([tarde.id]);
    expect(a.vencidas[0].diasDeAtraso).toBe(1);
    expect(ids(a.hoje)).toEqual([madrugada.id]);
  });

  it('guarda quem responde', () => {
    const a = agendaDoInicio(montar([os(acao(as('14:00'), 'Ligar', { ownerEmail: 'Joana@Test.local', ownerName: 'Joana' }))]), agora);
    expect(a.hoje[0]).toMatchObject({ oQue: 'Ligar', dono: 'Joana', donoEmail: 'joana@test.local' });
  });
});

describe('as faixas do tempo', () => {
  it.each([
    [0, 'seca'],
    [39, 'seca'],
    [40, 'pode'],
    [89, 'pode'],
    [90, 'quase'],
    [100, 'quase'],
  ] as const)('%i%% → %s', (chance, faixa) => {
    expect(faixaDaChuva(chance)).toBe(faixa);
  });
});
