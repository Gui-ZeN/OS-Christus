import { describe, expect, it, vi } from 'vitest';
import {
  AVISO_DATA_INVALIDA,
  AVISO_NADA_MEXIDO,
  AVISO_SEM_DIRETORIO,
  ativosCom,
  baseGravada,
  cadastrarTerceiro,
  camposDoPainelMexidos,
  camposDoTerceiro,
  comEquipe,
  comTerceiroEscolhido,
  emailsDoTerceiro,
  entradaDoPainel,
  idsMontados,
  montarPropriedades,
  planoDoPainel,
  servicosDoMacro,
  urgenciaMontada,
  type DiretorioDaOs,
  type PropriedadesDaOs,
} from '../../src/hooks/propriedadesDaOs';
import { ApiError } from '../../src/services/apiClient';
import type { DirectoryVendor } from '../../src/services/directoryApi';
import type { Ticket } from '../../src/types';

/**
 * AS PROPRIEDADES DA OS (F3.4): a regra do painel da Caixa e do "Editar OS" da Gestão.
 * O que estes casos guardam são as três guardas já pagas: só grava o que a pessoa mexeu,
 * sem diretório não grava terceiro, e nada mexido não grava nada.
 */
const COM_EMAIL: DirectoryVendor = { id: 'com', name: 'Com Email', email: 'com@terceiro.teste', active: true };
const SEM_EMAIL: DirectoryVendor = { id: 'sem', name: 'Sem Email', email: '', active: true };
const INATIVO: DirectoryVendor = { id: 'inativo', name: 'Inativo', email: 'inativo@terceiro.teste', active: false };

const diretorio = (extra: Partial<DiretorioDaOs> = {}): DiretorioDaOs => ({
  carregado: true,
  equipes: [
    { id: 'construtora', name: 'Construtora', type: 'internal' },
    { id: 'terceiro', name: 'Terceiro', type: 'external' },
  ],
  ativos: [COM_EMAIL, SEM_EMAIL],
  todos: [COM_EMAIL, SEM_EMAIL, INATIVO],
  ...extra,
});
const SEM_DIRETORIO: DiretorioDaOs = { carregado: false, equipes: [], ativos: [], todos: [] };
const CATALOGO = {
  macroServices: [
    { id: 'civil', name: 'Civil' },
    { id: 'eletrica', name: 'Elétrica' },
  ],
  servicos: [
    { id: 'reboco', name: 'Reboco', macroServiceId: 'civil' },
    { id: 'tomada', name: 'Tomada', macroServiceId: 'eletrica' },
  ],
};

const ABERTA_EM = new Date('2026-12-01T09:00:00');
const os = (extra: Partial<Ticket> = {}): Ticket =>
  ({
    id: 'OS-1',
    trackingToken: 't',
    subject: 'Goteira',
    requester: 'Fulano',
    requesterEmail: 'fulano@test.local',
    time: ABERTA_EM,
    status: 'Em andamento',
    type: '',
    region: '',
    sede: 'PQL3',
    sector: 'Recepção',
    location: 'Sala 9',
    priority: 'Alta',
    assignedTeam: 'Terceiro',
    vendorIds: ['com', 'sem'],
    assignedEmail: 'com@terceiro.teste',
    macroServiceId: 'civil',
    macroServiceName: 'Civil',
    serviceCatalogId: 'reboco',
    serviceCatalogName: 'Reboco',
    waterIssue: false,
    history: [],
    viewingBy: null,
    ...extra,
  }) as Ticket;

/** Monta como a tela monta: o formulário e a base da mesma OS. */
const montar = (ticket: Ticket, d = diretorio()) => montarPropriedades(ticket, d.ativos);
const plano = (ticket: Ticket, mexer: (r: PropriedadesDaOs) => PropriedadesDaOs, d = diretorio(), base?: ReturnType<typeof montar>['base']) => {
  const montada = montar(ticket, d);
  return planoDoPainel({ rascunho: mexer(montada.rascunho), base: base ?? montada.base, ticket, diretorio: d, catalogo: CATALOGO });
};

describe('montar', () => {
  it('o formulário nasce da OS, com os terceiros pela regra única', () => {
    const { rascunho, base } = montar(os());
    expect(rascunho).toMatchObject({
      equipe: 'Terceiro',
      urgencia: 'Alta',
      local: 'Recepção',
      detalhe: 'Sala 9',
      macroServiceId: 'civil',
      serviceCatalogId: 'reboco',
      goteira: false,
      terceiros: ['com', 'sem'],
      emailDigitado: 'com@terceiro.teste',
    });
    // A base é o formulário como foi montado, campo a campo: é contra ela que se decide o que a pessoa mexeu.
    expect(base).toEqual(rascunho);
    expect(base).not.toBe(rascunho);
  });

  it('na Nova OS a urgência nasce vazia: o "Trivial" de nascença não é decisão', () => {
    expect(urgenciaMontada({ status: 'Nova OS', priority: 'Trivial' })).toBe('');
    expect(urgenciaMontada({ status: 'Em andamento', priority: 'Trivial' })).toBe('Trivial');
  });

  it('sem o diretório a escolha nasce vazia; com ele, a regra única refaz', () => {
    expect(montar(os(), SEM_DIRETORIO).rascunho.terceiros).toEqual([]);
    expect(idsMontados(os(), diretorio().ativos)).toEqual(['com', 'sem']);
  });
});

describe('Salvar: nada mexido não grava', () => {
  it('formulário como montado: recusa com o aviso, sem updates', () => {
    expect(plano(os(), r => r)).toEqual({ ok: false, motivo: AVISO_NADA_MEXIDO });
  });

  it('espaço a mais no local ou no detalhe não é mudança', () => {
    expect(plano(os(), r => ({ ...r, local: ' Recepção ', detalhe: 'Sala 9 ' }))).toEqual({ ok: false, motivo: AVISO_NADA_MEXIDO });
  });

  it('data mexida em menos de um minuto não é mudança', () => {
    const r = plano(os({ time: new Date('2026-12-01T09:00:30') }), x => x);
    expect(r).toEqual({ ok: false, motivo: AVISO_NADA_MEXIDO });
  });
});

describe('Salvar: só grava o que a pessoa mexeu', () => {
  it('mexeu só na urgência: não manda equipe nem terceiro', () => {
    const r = plano(os(), x => ({ ...x, urgencia: 'Urgente' }));
    expect(r).toEqual({ ok: true, updates: { priority: 'Urgente' }, mudancas: ['urgência'] });
  });

  it('outra pessoa tirou um terceiro depois de a tela montar: mexer só na urgência não o devolve', () => {
    const montada = montar(os());
    // A OS chega do refresh sem o terceiro sem e-mail; a escolha da tela continua com os dois.
    const refrescada = os({ vendorIds: ['com'] });
    const r = planoDoPainel({
      rascunho: { ...montada.rascunho, urgencia: 'Urgente' },
      base: montada.base,
      ticket: refrescada,
      diretorio: diretorio(),
      catalogo: CATALOGO,
    });
    expect(r).toEqual({ ok: true, updates: { priority: 'Urgente' }, mudancas: ['urgência'] });
  });

  it('contraprova: tirar o terceiro na tela grava o vendorIds novo', () => {
    const r = plano(os(), x => ({ ...x, terceiros: ['com'] }));
    expect(r).toEqual({ ok: true, updates: { vendorIds: ['com'] }, mudancas: ['terceiro escolhido'] });
  });

  it('escolher um terceiro com e-mail grava o e-mail junto, numa mudança só', () => {
    const ticket = os({ vendorIds: ['sem'], assignedEmail: '' });
    const r = plano(ticket, x => ({ ...x, terceiros: ['sem', 'com'] }));
    expect(r).toMatchObject({ ok: true, updates: { vendorIds: ['sem', 'com'], assignedEmail: 'com@terceiro.teste' } });
    expect(r.ok && r.mudancas).toEqual(['e-mail do terceiro']);
  });

  it('trocar para equipe interna limpa terceiros e e-mail', () => {
    const { rascunho } = montar(os());
    const interna = comEquipe(rascunho, 'Construtora');
    expect(interna).toMatchObject({ equipe: 'Construtora', terceiros: [], emailDigitado: '' });
    const r = plano(os(), () => interna);
    expect(r).toEqual({
      ok: true,
      updates: { assignedTeam: 'Construtora', assignedEmail: '', vendorIds: [] },
      mudancas: ['responsável técnico', 'e-mail do terceiro'],
    });
  });

  it('o terceiro inativo ligado à OS continua dela quando a escolha muda', () => {
    const ticket = os({ vendorIds: ['com', 'inativo'] });
    const r = plano(ticket, x => ({ ...x, terceiros: [] }));
    expect(r.ok && r.updates.vendorIds).toEqual(['inativo']);
  });

  it('cada campo simples entra com a frase do histórico', () => {
    const r = plano(os(), x => ({
      ...x,
      abertura: '2026-11-30T08:15',
      local: 'Biblioteca',
      detalhe: '',
      macroServiceId: 'eletrica',
      serviceCatalogId: 'tomada',
      goteira: true,
    }));
    expect(r.ok).toBe(true);
    if (r.ok === false) return;
    expect(r.updates).toEqual({
      time: new Date('2026-11-30T08:15'),
      sector: 'Biblioteca',
      location: '',
      macroServiceId: 'eletrica',
      macroServiceName: 'Elétrica',
      serviceCatalogId: 'tomada',
      serviceCatalogName: 'Tomada',
      waterIssue: true,
    });
    expect(r.mudancas).toEqual([
      expect.stringMatching(/^data da OS: 01\/12\/2026.* -> 30\/11\/2026/),
      'local: Recepção -> Biblioteca',
      'detalhe do local: Sala 9 -> Não informado',
      'macroserviço',
      'serviço',
      'goteira/infiltração: não marcado -> marcado',
    ]);
  });

  it('local vazio não apaga o local gravado', () => {
    expect(plano(os(), x => ({ ...x, local: '  ' }))).toEqual({ ok: false, motivo: AVISO_NADA_MEXIDO });
  });

  it('data inválida recusa antes de tudo', () => {
    expect(plano(os(), x => ({ ...x, abertura: '', urgencia: 'Urgente' }))).toEqual({ ok: false, motivo: AVISO_DATA_INVALIDA });
  });
});

describe('Salvar: sem diretório não grava', () => {
  it('recusa com o aviso, mesmo com outra coisa mexida', () => {
    expect(plano(os(), x => ({ ...x, urgencia: 'Urgente' }), SEM_DIRETORIO)).toEqual({ ok: false, motivo: AVISO_SEM_DIRETORIO });
  });

  it('camposDoTerceiro devolve vazio sem diretório', () => {
    const { rascunho } = montar(os(), SEM_DIRETORIO);
    expect(camposDoTerceiro(rascunho, os(), SEM_DIRETORIO)).toEqual({});
  });
});

describe('ponte da nota na Caixa (camposDoPainelMexidos)', () => {
  it('nada mexido: null', () => {
    const { rascunho, base } = montar(os());
    expect(camposDoPainelMexidos(rascunho, base, os(), diretorio())).toBeNull();
  });

  it('mexeu só na urgência: não manda terceiro', () => {
    const { rascunho, base } = montar(os());
    expect(camposDoPainelMexidos({ ...rascunho, urgencia: 'Urgente' }, base, os(), diretorio())).toEqual({
      campos: { priority: 'Urgente' },
      rotulos: ['urgência'],
    });
  });

  it('mexeu no terceiro sem diretório: não manda terceiro', () => {
    const { rascunho, base } = montar(os(), SEM_DIRETORIO);
    const mexido = { ...rascunho, terceiros: ['com'] };
    expect(camposDoPainelMexidos(mexido, base, os(), SEM_DIRETORIO)).toBeNull();
  });

  it('mexeu no terceiro com diretório: manda terceiro e e-mail', () => {
    const { rascunho, base } = montar(os());
    expect(camposDoPainelMexidos({ ...rascunho, terceiros: ['com'] }, base, os(), diretorio())).toEqual({
      campos: { assignedEmail: 'com@terceiro.teste', vendorIds: ['com'] },
      rotulos: ['equipe e terceiro'],
    });
  });

  it('depois de gravar, a tela vira a base e nada fica "mexido"', () => {
    const { rascunho, base } = montar(os());
    const mexido = { ...rascunho, urgencia: 'Urgente', terceiros: ['com'] };
    const nova = baseGravada(mexido, base);
    expect(camposDoPainelMexidos(mexido, nova, os({ priority: 'Urgente', vendorIds: ['com'] }), diretorio())).toBeNull();
  });
});

describe('peças do formulário', () => {
  it('e-mails do terceiro: os dos escolhidos mais os digitados, sem repetir', () => {
    const r = { ...montar(os()).rascunho, terceiros: ['com', 'sem'], emailDigitado: 'outro@x.teste, com@terceiro.teste' };
    expect(emailsDoTerceiro(r, diretorio().ativos)).toBe('com@terceiro.teste, outro@x.teste');
  });

  it('escolher o mesmo terceiro duas vezes não duplica', () => {
    const r = montar(os()).rascunho;
    expect(comTerceiroEscolhido(r, 'com').terceiros).toEqual(['com', 'sem']);
    expect(comTerceiroEscolhido({ ...r, terceiros: [] }, 'com').terceiros).toEqual(['com']);
  });

  it('serviços só do macroserviço escolhido', () => {
    expect(servicosDoMacro(CATALOGO.servicos, 'civil').map(s => s.id)).toEqual(['reboco']);
    expect(servicosDoMacro(CATALOGO.servicos, '')).toEqual([]);
  });

  it('a entrada do histórico é interna e diz o que mudou', () => {
    const e = entradaDoPainel(['urgência', 'local: A -> B'], 'Ana (Gestor)', new Date('2026-12-14T10:00:00Z'));
    expect(e).toMatchObject({ type: 'system', sender: 'Ana (Gestor)', visibility: 'internal', text: 'Painel da OS atualizado: urgência · local: A -> B.' });
    expect(e.id).toBeTruthy();
  });
});

describe('cadastrar terceiro', () => {
  const dados = { name: '  Gesso Silva ', email: ' ', contact: '(85) 9', tags: ['gesso'] };

  it('novo: manda vazio como ausente e devolve o do servidor', async () => {
    const upsertVendor = vi.fn().mockResolvedValue({ vendor: { id: 'gesso-silva', name: 'Gesso Silva' } });
    const r = await cadastrarTerceiro(dados, [], { upsertVendor, fetchDirectory: vi.fn() });
    expect(upsertVendor).toHaveBeenCalledWith({ name: 'Gesso Silva', email: undefined, contact: '(85) 9', tags: ['gesso'], active: true });
    expect(r).toEqual({ tipo: 'novo', terceiro: { id: 'gesso-silva', name: 'Gesso Silva' } });
  });

  it('409 com o existente na tela: escolhe ele, pelo NOME e não pelo id', async () => {
    const renomeado = { id: 'gesso-silva', name: 'Outra Empresa' };
    const certo = { id: 'gesso-silva-2', name: 'Gesso  SILVA' };
    const upsertVendor = vi.fn().mockRejectedValue(new ApiError('Já existe um terceiro com esse nome: Gesso Silva.', 409));
    const fetchDirectory = vi.fn();
    const r = await cadastrarTerceiro(dados, [renomeado, certo], { upsertVendor, fetchDirectory });
    expect(r).toEqual({ tipo: 'existente', terceiro: certo });
    expect(fetchDirectory).not.toHaveBeenCalled();
  });

  it('409 sem o existente na tela: relê o diretório e devolve a lista nova', async () => {
    const existente = { id: 'gesso-silva', name: 'Gesso Silva', active: true };
    const upsertVendor = vi.fn().mockRejectedValue(new ApiError('Já existe', 409));
    const fetchDirectory = vi.fn().mockResolvedValue({ vendors: [existente, { id: 'x', name: 'X', active: false }] });
    const r = await cadastrarTerceiro(dados, [], { upsertVendor, fetchDirectory });
    expect(r).toEqual({ tipo: 'existente', terceiro: existente, ativos: [existente] });
  });

  it('outro erro (ou 409 sem achar): erro, com o erro do servidor', async () => {
    const falha = new ApiError('Nome do terceiro é obrigatório.', 400);
    const r = await cadastrarTerceiro(dados, [], { upsertVendor: vi.fn().mockRejectedValue(falha), fetchDirectory: vi.fn() });
    expect(r).toEqual({ tipo: 'erro', erro: falha });
    const conflito = new ApiError('Já existe', 409);
    const r2 = await cadastrarTerceiro(dados, [], {
      upsertVendor: vi.fn().mockRejectedValue(conflito),
      fetchDirectory: vi.fn().mockRejectedValue(new Error('fora')),
    });
    expect(r2).toEqual({ tipo: 'erro', erro: conflito });
  });
});

/**
 * AUDITOR F3.4 (P1 e P2): "só grava o que a pessoa mexeu" vale para TODOS os campos. Antes,
 * data, urgência, local, detalhe, classificação e goteira eram comparados com a OS VIVA: a
 * Nova OS (urgência montada vazia, "Trivial" de nascença) gravava `priority: ''` num Salvar
 * sem mexer em nada, e o que outra pessoa mudou com o formulário aberto era desfeito.
 */
describe('Salvar: todos os campos contra o que foi montado (auditor F3.4)', () => {
  it('P1: Nova OS "Trivial" com o formulário como montado não grava nada', () => {
    expect(plano(os({ status: 'Nova OS', priority: 'Trivial' }), r => r)).toEqual({ ok: false, motivo: AVISO_NADA_MEXIDO });
  });

  it('P1: na Nova OS, mexer só na goteira não leva a urgência junto', () => {
    expect(plano(os({ status: 'Nova OS', priority: 'Trivial' }), r => ({ ...r, goteira: true }))).toEqual({
      ok: true,
      updates: { waterIssue: true },
      mudancas: ['goteira/infiltração: não marcado -> marcado'],
    });
  });

  it('P1: na Nova OS, escolher a urgência grava a urgência', () => {
    const r = plano(os({ status: 'Nova OS', priority: 'Trivial' }), x => ({ ...x, urgencia: 'Alta' }));
    expect(r).toEqual({ ok: true, updates: { priority: 'Alta' }, mudancas: ['urgência'] });
  });

  it('P2: outra pessoa mudou detalhe, urgência, goteira, data e classificação; esta mexe só no Local: vai só o `sector`', () => {
    const montada = montar(os());
    const outraPessoa = os({
      location: 'Sala 10',
      priority: 'Urgente',
      waterIssue: true,
      time: new Date('2026-11-20T07:00:00'),
      macroServiceId: 'eletrica',
      macroServiceName: 'Elétrica',
      serviceCatalogId: 'tomada',
      serviceCatalogName: 'Tomada',
    });
    const r = planoDoPainel({
      rascunho: { ...montada.rascunho, local: 'Biblioteca' },
      base: montada.base,
      ticket: outraPessoa,
      diretorio: diretorio(),
      catalogo: CATALOGO,
    });
    expect(r).toEqual({ ok: true, updates: { sector: 'Biblioteca' }, mudancas: ['local: Recepção -> Biblioteca'] });
  });

  it('P2: mexeu, mas a OS já tem o mesmo valor (outra pessoa gravou igual): não é mudança', () => {
    const montada = montar(os());
    const r = planoDoPainel({
      rascunho: { ...montada.rascunho, detalhe: 'Sala 10' },
      base: montada.base,
      ticket: os({ location: 'Sala 10' }),
      diretorio: diretorio(),
      catalogo: CATALOGO,
    });
    expect(r).toEqual({ ok: false, motivo: AVISO_NADA_MEXIDO });
  });
});

describe('mutantes vivos do auditor (F3.4)', () => {
  it('(a) erro que não é 409, com o mesmo nome na tela: NÃO escolhe o existente', async () => {
    const naTela = { id: 'gesso-silva', name: 'Gesso Silva' };
    const falha = new ApiError('Terceiro inválido.', 400);
    const fetchDirectory = vi.fn();
    const r = await cadastrarTerceiro({ name: 'Gesso Silva', email: '', contact: '', tags: [] }, [naTela], {
      upsertVendor: vi.fn().mockRejectedValue(falha),
      fetchDirectory,
    });
    expect(r).toEqual({ tipo: 'erro', erro: falha });
    expect(fetchDirectory).not.toHaveBeenCalled();
  });

  it('(b) a escolha mexida que não muda os terceiros não manda `vendorIds`', () => {
    // Só o e-mail digitado mudou: os ids continuam os mesmos da OS.
    const r = plano(os(), x => ({ ...x, emailDigitado: 'outro@x.teste' }));
    expect(r).toEqual({
      ok: true,
      updates: { assignedEmail: 'com@terceiro.teste, outro@x.teste' },
      mudancas: ['e-mail do terceiro'],
    });
  });

  it('(c) ativosCom troca o repetido pelo novo e mantém a ordem de nome', () => {
    const velho = { id: 'b', name: 'Beta antigo' };
    const novo = { id: 'b', name: 'Beta' };
    expect(ativosCom([{ id: 'c', name: 'Gama' }, velho, { id: 'a', name: 'Alfa' }], novo)).toEqual([
      { id: 'a', name: 'Alfa' },
      novo,
      { id: 'c', name: 'Gama' },
    ]);
  });
});

/** F3.5 (A10): o detalhe torto é barrado com a frase do servidor, e não vira "verifique a conexão". */
describe('planoDoPainel: o detalhe do local segue a regra do servidor', () => {
  it('quebra de linha ou caractere de controle não vai ao PATCH', async () => {
    const { planoDoPainel, montarPropriedades } = await import('../../src/hooks/propriedadesDaOs');
    const ticket = { id: 'OS-1', time: new Date('2026-12-01T12:00:00-03:00'), status: 'Em andamento', location: '', sector: 'E-mail', history: [] } as unknown as import('../../src/types').Ticket;
    const { rascunho, base } = montarPropriedades(ticket, []);
    const diretorio = { carregado: true, equipes: [], ativos: [], todos: [] };
    const catalogo = { macroServices: [], servicos: [] };
    const torto = planoDoPainel({ rascunho: { ...rascunho, detalhe: 'sala 3\nbloco B' }, base, ticket, diretorio, catalogo });
    expect(torto).toEqual({ ok: false, motivo: expect.stringContaining('uma linha') });
    const bom = planoDoPainel({ rascunho: { ...rascunho, detalhe: 'sala 3, bloco B' }, base, ticket, diretorio, catalogo });
    expect(bom.ok && bom.updates.location).toBe('sala 3, bloco B');
  });
});
