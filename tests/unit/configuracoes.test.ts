import { describe, expect, it } from 'vitest';
import { abaInicialDoPapel, abasDoPapel } from '../../src/views/configuracoes/abas';
import {
  bateBusca,
  donoDoApelido,
  escopoDe,
  fecharPorCodigo,
  quemVeNaRegiao,
  resolverMarcas,
  regioesInteirasDe,
  regioesOndeCria,
  sedesQueVe,
  soAdminVeRegiao,
  soAdminVeSede,
} from '../../src/views/configuracoes/territorio';
import { ator, categoriaDe, filtrarAuditoria, referenciaDaOs, resumo, type CategoriaDaAuditoria } from '../../src/views/configuracoes/auditoria';
import type { AuditLogEntry } from '../../src/services/auditLogsApi';

/**
 * CONFIGURAÇÕES (F3.8): as abas por papel, a regra de território "por região" como a
 * tela a explica, e o recorte da Auditoria com filtros de múltipla escolha.
 */

describe('abas por papel', () => {
  it('Admin tem as seis, na ordem do protótipo, e o Catálogo não é uma delas', () => {
    expect(abasDoPapel('Admin')).toEqual(['acessos', 'territorio', 'comunicacao', 'prioridades', 'integracoes', 'auditoria']);
  });
  it('Gestor tem só Território; Usuário e papel desconhecido, nada', () => {
    expect(abasDoPapel('Gestor')).toEqual(['territorio']);
    expect(abasDoPapel('Usuario')).toEqual([]);
    expect(abasDoPapel('Diretor')).toEqual([]);
    expect(abasDoPapel(undefined)).toEqual([]);
  });
  it('a aba pedida pela rota antiga só vale para quem a tem', () => {
    expect(abaInicialDoPapel('Admin', 'auditoria')).toBe('auditoria');
    expect(abaInicialDoPapel('Gestor', 'auditoria')).toBe('territorio');
    expect(abaInicialDoPapel('Admin')).toBe('acessos');
    expect(abaInicialDoPapel('Usuario', 'auditoria')).toBeNull();
  });
});

const regioes = [
  { id: 'uni', code: 'UNI', name: 'Universidade', group: 'universidade' },
  { id: 'sul', code: 'RSU', name: 'Região Sul', group: 'operacao' },
  { id: 'ben', code: 'RBN', name: 'Região Benfica', group: 'operacao' },
];
const sedes = [
  { id: 'ald', code: 'ALD', name: 'Aldeota', regionId: 'uni', aliases: ['CESIU', 'CVU'] },
  { id: 'pql3', code: 'PQL3', name: 'Parquelândia', regionId: 'uni', aliases: [] },
  { id: 'sul1', code: 'SUL1', name: 'SUL1', regionId: 'sul', aliases: [] },
  { id: 'sul3', code: 'SUL3', name: 'SUL3', regionId: 'sul', aliases: ['PRÉ SUL'] },
  { id: 'bn', code: 'BN', name: 'BN', regionId: 'ben', aliases: [] },
];
const ids = (s: Set<string>) => [...s].sort();

describe('sedesQueVe: a regra do adendo A2 (regioesInteiras)', () => {
  const comNova = [...sedes, { id: 'sul4', code: 'SUL4', name: 'SUL4', regionId: 'sul' }];
  it('região em regioesInteiras é inteira, inclusive sede criada depois; a outra vale só pelas sedes', () => {
    const p = { regionIds: ['uni', 'sul'], siteIds: ['pql3'], regioesInteiras: ['sul'] };
    expect(ids(sedesQueVe(p, regioes, comNova))).toEqual(['pql3', 'sul1', 'sul3', 'sul4']);
    expect(regioesInteirasDe(p, regioes)).toEqual(['sul']);
  });
  it('regioesInteiras fora de regionIds não abre nada (⊆ regionIds)', () => {
    expect(regioesInteirasDe({ regionIds: ['sul'], siteIds: [], regioesInteiras: ['sul', 'ben'] }, regioes)).toEqual(['sul']);
  });
  it('campo ausente, sem sede marcada: todas as regiões do cadastro inteiras (como antes)', () => {
    expect(ids(sedesQueVe({ regionIds: ['sul'], siteIds: [] }, regioes, comNova))).toEqual(['sul1', 'sul3', 'sul4']);
  });
  it('campo ausente, com sede marcada: nenhuma inteira, só as sedes (como antes)', () => {
    expect(ids(sedesQueVe({ regionIds: ['uni', 'sul'], siteIds: ['pql3'] }, regioes, sedes))).toEqual(['pql3']);
    // Sede que não casa com o catálogo também conta como "tem sede": nada se expande (A1).
    expect(ids(sedesQueVe({ regionIds: ['sul'], siteIds: ['sumiu'] }, regioes, sedes))).toEqual([]);
  });
  it('campo presente e vazio: nenhuma inteira, mesmo sem sede marcada', () => {
    expect(ids(sedesQueVe({ regionIds: ['sul'], siteIds: [], regioesInteiras: [] }, regioes, sedes))).toEqual([]);
  });
  it('sede marcada fora das regiões do cadastro continua valendo', () => {
    expect(ids(sedesQueVe({ regionIds: ['sul'], siteIds: ['bn'], regioesInteiras: ['sul'] }, regioes, sedes))).toEqual(['bn', 'sul1', 'sul3']);
  });
  it('sem região e sem sede: nada (fail-closed); campo que não é lista também', () => {
    expect(ids(sedesQueVe({}, regioes, sedes))).toEqual([]);
    expect(ids(sedesQueVe({ regionIds: 'sul' as unknown as string[] }, regioes, sedes))).toEqual([]);
  });
  // T3: marca em branco não conta — nem como sede, nem como "tem sede" (que tiraria a região inteira).
  it('marca em branco não conta como sede marcada', () => {
    expect(ids(sedesQueVe({ regionIds: ['sul'], siteIds: ['', '  '] }, regioes, sedes))).toEqual(['sul1', 'sul3']);
  });
});

/**
 * ⚠️ MARCA PELO CÓDIGO OU PELO NOME (auditor, F3.8): o servidor (`resolverMarcas`) casa
 * por id, código ou nome; a tela casava só por id, e mostrava como "não existe mais" uma
 * região que o servidor reconhece — com um "Tirar" que a tiraria do cadastro.
 */
describe('resolverMarcas: como o servidor lê as marcas', () => {
  it('casa por id, código e nome, sem acento nem caixa nem espaço nas pontas', () => {
    expect(resolverMarcas(['uni', 'RSU', ' região benfica '], regioes)).toEqual({ ids: ['uni', 'sul', 'ben'], naoResolvidas: [] });
    expect(resolverMarcas(['parquelandia', 'sul1'], sedes)).toEqual({ ids: ['pql3', 'sul1'], naoResolvidas: [] });
  });
  it('só o que não casa com nada é "não existe"; em branco é ignorado', () => {
    expect(resolverMarcas(['R9', '', 'uni'], regioes)).toEqual({ ids: ['uni'], naoResolvidas: ['R9'] });
  });
  it('a BN compartilhada: a marca "bn" casa a sede do Colégio (id) e a da Universidade (código)', () => {
    const comBnUni = [...sedes, { id: 'bn-uni', code: 'BN', name: 'Benfica (BN)', regionId: 'uni' }];
    expect(resolverMarcas(['bn'], comBnUni).ids).toEqual(['bn', 'bn-uni']);
    expect(ids(sedesQueVe({ regionIds: [], siteIds: ['BN'] }, regioes, comBnUni))).toEqual(['bn', 'bn-uni']);
  });
  // O fecho por código do servidor (`fecharPorCodigo`): quem tem uma metade tem as duas.
  it('a BN fecha por código: a marca bn-uni sozinha, ou a região inteira de uma metade, vê as duas', () => {
    const comBnUni = [...sedes, { id: 'bn-uni', code: 'BN', name: 'Benfica (BN)', regionId: 'uni' }];
    expect(ids(sedesQueVe({ regionIds: [], siteIds: ['bn-uni'] }, regioes, comBnUni))).toEqual(['bn', 'bn-uni']);
    expect(escopoDe({ regionIds: [], siteIds: ['bn-uni'] }, regioes, comBnUni).sedesMarcadas.sort()).toEqual(['bn', 'bn-uni']);
    expect(ids(sedesQueVe({ regionIds: ['ben'], siteIds: [] }, regioes, comBnUni))).toEqual(['bn', 'bn-uni']);
    // Quem marcou só a BN da Universidade NÃO vê sede nova da Universidade, e entra em "marcadas" das duas regiões.
    const p = [{ name: 'Lia', role: 'Usuario', regionIds: ['uni'], siteIds: ['bn-uni'] }];
    expect(quemVeNaRegiao(p, 'uni', regioes, comBnUni).marcadas.map(x => x.name)).toEqual(['Lia']);
    expect(quemVeNaRegiao(p, 'ben', regioes, comBnUni).marcadas.map(x => x.name)).toEqual(['Lia']);
    expect(fecharPorCodigo(['bn-uni'], comBnUni).sort()).toEqual(['bn', 'bn-uni']);
  });
  it('cadastro com o CÓDIGO da região vê a região inteira, como no servidor', () => {
    const p = { regionIds: ['RSU'], siteIds: [] };
    expect(ids(sedesQueVe(p, regioes, sedes))).toEqual(['sul1', 'sul3']);
    expect(escopoDe(p, regioes, sedes).regioes).toEqual(['sul']);
    expect(regioesOndeCria(p, regioes).map(r => r.id)).toEqual(['sul']);
  });
  it('regioesInteiras pelo nome e sede pelo código também valem', () => {
    const p = { regionIds: ['UNI', 'sul'], siteIds: ['PQL3'], regioesInteiras: ['Região Sul'] };
    expect(ids(sedesQueVe(p, regioes, sedes))).toEqual(['pql3', 'sul1', 'sul3']);
  });
});

describe('quem vê, e o sinal "só o Admin vê"', () => {
  const pessoas = [
    { name: 'Admin', role: 'Admin', regionIds: [], siteIds: [] },
    { name: 'Tânia', role: 'Usuario', regionIds: ['uni'], siteIds: ['pql3'] },
    { name: 'Rafael', role: 'Gestor', regionIds: ['sul'], siteIds: [] },
    { name: 'Inativo', role: 'Usuario', status: 'Inativo', regionIds: ['ben'], siteIds: [] },
  ];
  it('sede nova na região: quem tem a região inteira vê; quem marcou sedes dela, não', () => {
    const uni = quemVeNaRegiao(pessoas, 'uni', regioes, sedes);
    expect(uni.inteira.map(p => p.name)).toEqual([]);
    expect(uni.marcadas.map(p => p.name)).toEqual(['Tânia']);
    expect(quemVeNaRegiao(pessoas, 'sul', regioes, sedes).inteira.map(p => p.name)).toEqual(['Rafael']);
  });
  it('Admin e cadastro inativo não contam: a região Benfica é "só o Admin vê"', () => {
    expect(soAdminVeRegiao(pessoas, 'ben', regioes, sedes)).toBe(true);
    expect(soAdminVeRegiao(pessoas, 'uni', regioes, sedes)).toBe(false);
    expect(soAdminVeSede(pessoas, sedes.find(s => s.id === 'ald')!, regioes, sedes)).toBe(true);
    expect(soAdminVeSede(pessoas, sedes.find(s => s.id === 'pql3')!, regioes, sedes)).toBe(false);
  });
  // T6: Admin COM território no cadastro continua fora da conta (ele vê tudo pelo papel).
  it('Admin com território marcado não conta como "quem vê"', () => {
    const p = [{ name: 'Admin', role: 'Admin', regionIds: ['ben'], siteIds: ['bn'] }];
    expect(quemVeNaRegiao(p, 'ben', regioes, sedes)).toEqual({ inteira: [], marcadas: [] });
    expect(soAdminVeRegiao(p, 'ben', regioes, sedes)).toBe(true);
    expect(soAdminVeSede(p, sedes.find(s => s.id === 'bn')!, regioes, sedes)).toBe(true);
  });
  // T14: sede vista SÓ porque alguém tem a região inteira (ninguém a marcou) não é "só o Admin vê".
  it('sede vista só pela região inteira de alguém não leva o sinal', () => {
    const p = [{ name: 'Rafael', role: 'Gestor', regionIds: ['sul'], siteIds: [] }];
    expect(soAdminVeSede(p, sedes.find(s => s.id === 'sul3')!, regioes, sedes)).toBe(false);
    expect(soAdminVeSede(p, sedes.find(s => s.id === 'bn')!, regioes, sedes)).toBe(true);
  });
  // T7/T8: "marcadas" = tem a região só por sede, OU marcou sede da região sem ter a região.
  it('compõe "marcadas" pela região do cadastro e pela sede marcada de fora', () => {
    const p = [
      { name: 'SoRegiao', role: 'Usuario', regionIds: ['sul'], siteIds: [], regioesInteiras: [] },
      { name: 'SoSede', role: 'Usuario', regionIds: [], siteIds: ['sul3'] },
      { name: 'PorCodigo', role: 'Usuario', regionIds: [], siteIds: ['SUL1'] },
      { name: 'Inteira', role: 'Usuario', regionIds: ['sul'], siteIds: [], regioesInteiras: ['sul'] },
      { name: 'Outra', role: 'Usuario', regionIds: ['uni'], siteIds: [] },
    ];
    const q = quemVeNaRegiao(p, 'sul', regioes, sedes);
    expect(q.inteira.map(x => x.name)).toEqual(['Inteira']);
    expect(q.marcadas.map(x => x.name)).toEqual(['SoRegiao', 'SoSede', 'PorCodigo']);
  });
  it('o Gestor cria sede só nas regiões que tem inteiras (A10)', () => {
    expect(regioesOndeCria({ regionIds: ['uni', 'sul'], siteIds: ['pql3'], regioesInteiras: ['sul'] }, regioes).map(r => r.id)).toEqual(['sul']);
    expect(regioesOndeCria({ regionIds: ['uni'], siteIds: ['pql3'] }, regioes)).toEqual([]);
    expect(regioesOndeCria({ regionIds: ['uni', 'sul'], siteIds: [] }, regioes).map(r => r.id)).toEqual(['uni', 'sul']);
  });
});

describe('busca e apelidos', () => {
  const [uni, sul] = regioes;
  it('acha por código, nome, apelido e nome da região, sem acento nem caixa', () => {
    expect(bateBusca(sedes[0], uni, 'cesiu')).toBe(true);
    expect(bateBusca(sedes[1], uni, 'parquelandia')).toBe(true);
    expect(bateBusca(sedes[2], sul, 'região sul')).toBe(true);
    expect(bateBusca(sedes[2], sul, 'pql')).toBe(false);
  });
  // T11: o código da REGIÃO casa por igualdade, não por pedaço ("RS" não traz a RSU).
  it('código da região casa por igualdade', () => {
    expect(bateBusca(sedes[2], sul, 'rsu')).toBe(true);
    expect(bateBusca(sedes[2], sul, 'rs')).toBe(false);
  });
  it('o apelido que já leva e-mails para outra sede tem dono; o da própria sede, não', () => {
    expect(donoDoApelido('pre sul', sedes)?.id).toBe('sul3');
    expect(donoDoApelido('PRÉ SUL', sedes, 'sul3')).toBeUndefined();
    expect(donoDoApelido('ALD', sedes)?.id).toBe('ald');
    expect(donoDoApelido('NOVO', sedes)).toBeUndefined();
  });
  // T13: apelido vazio (ou só pontuação) não "pertence" a ninguém, nem a sede sem código.
  it('apelido vazio não tem dono', () => {
    const comSemCodigo = [...sedes, { id: 'x', code: '', name: 'Sem código', regionId: 'sul', aliases: [''] }];
    expect(donoDoApelido('', comSemCodigo)).toBeUndefined();
    expect(donoDoApelido(' - ', comSemCodigo)).toBeUndefined();
  });
});

describe('Auditoria: filtros de múltipla escolha', () => {
  const log = (id: string, action: string, entityId: string | null, after: unknown = null, actor = 'Fulana <f@x.com>'): AuditLogEntry => ({
    id,
    actor,
    action,
    entity: 'tickets',
    entityId,
    before: null,
    after,
    metadata: null,
    createdAt: null,
  });
  const logs = [
    log('1', 'tickets.update', 'OS-0001'),
    log('2', 'tickets.delete', 'OS-0002'),
    log('3', 'users.create', 'u1', { name: 'Beto' }),
    log('4', 'finance.settlePayment', 'OS-0003'),
  ];
  const so = (r: AuditLogEntry[]) => r.map(l => l.id);
  const vazio = { busca: '', oss: [] as string[], categorias: [] as CategoriaDaAuditoria[] };
  it('vazio é "todas"', () => {
    expect(so(filtrarAuditoria(logs, vazio))).toEqual(['1', '2', '3', '4']);
  });
  it('duas OS e duas categorias ao mesmo tempo', () => {
    expect(so(filtrarAuditoria(logs, { ...vazio, oss: ['OS-0001', 'OS-0003'] }))).toEqual(['1', '4']);
    expect(so(filtrarAuditoria(logs, { ...vazio, categorias: ['exclusao', 'cadastro'] }))).toEqual(['2', '3']);
  });
  it('a busca soma com os filtros', () => {
    expect(so(filtrarAuditoria(logs, { ...vazio, busca: 'beto', categorias: ['cadastro'] }))).toEqual(['3']);
    expect(so(filtrarAuditoria(logs, { ...vazio, busca: 'beto', categorias: ['status'] }))).toEqual([]);
  });
  it('a troca de etapa mostra a seta, não interrogação', () => {
    const l = { ...log('5', 'tickets.status.change', 'OS-0009', { status: 'Em execução' }), before: { status: 'Orçamento' } };
    expect(resumo(l)).toBe('Orçamento → Em execução');
  });
  // A1: atualização de OS conta como "status" (e exclusão de OS, como exclusão).
  it('tickets.update é categoria status', () => {
    expect(categoriaDe(logs[0])).toBe('status');
    expect(categoriaDe(logs[1])).toBe('exclusao');
  });
  // A4: a busca não depende de caixa.
  it('busca em maiúscula acha igual', () => {
    expect(so(filtrarAuditoria(logs, { ...vazio, busca: 'BETO' }))).toEqual(['3']);
    expect(so(filtrarAuditoria(logs, { ...vazio, busca: 'os-0002' }))).toEqual(['2']);
  });
  // A5: só "OS-" com quatro dígitos ou mais é referência de OS.
  it('referência de OS exige OS- e quatro dígitos', () => {
    expect(referenciaDaOs(log('a', 'tickets.update', 'os-12345'))).toBe('OS-12345');
    expect(referenciaDaOs(log('b', 'tickets.update', 'OS-123'))).toBeNull();
    expect(referenciaDaOs(log('c', 'tickets.update', 'abc', { name: 'Ver OS-0042 depois' }))).toBe('OS-0042');
  });
  // A7: o ator sai pelo nome, sem o e-mail; vazio é Sistema; a conta de serviço, Administrador.
  it('o ator aparece pelo nome', () => {
    expect(ator('Fulana de Tal <f@x.com>')).toBe('Fulana de Tal');
    expect(ator('')).toBe('Sistema');
    expect(ator('robo@serv3.local')).toBe('Administrador Serv3');
    expect(so(filtrarAuditoria([log('9', 'tickets.update', 'OS-0009', null, 'Cícero <c@x.com>')], { ...vazio, busca: 'cícero' }))).toEqual(['9']);
  });
  // A9: a busca olha também o resumo (o nome do item, o assunto da OS).
  it('a busca acha pelo resumo', () => {
    const l = log('7', 'tickets.update', 'OS-0007', { subject: 'Vazamento no banheiro' });
    expect(so(filtrarAuditoria([...logs, l], { ...vazio, busca: 'vazamento' }))).toEqual(['7']);
  });
});
