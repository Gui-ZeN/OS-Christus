import { describe, expect, it } from 'vitest';
import { escolhaMudou, osDoTerceiro, osLigadaAoTerceiro, resolverVendorIds, terceirosDaOs, vendorIdsMudaram, visitaDoTerceiro } from '../../src/views/terceiros/vinculo';
import { chaveDaEspecialidade, mesmaEspecialidade, semEspecialidade, temEspecialidade } from '../../src/views/terceiros/especialidades';
import { linkDoWhatsApp, tipoDoNumero } from '../../src/views/terceiros/contato';

const gesso = { id: 'gesso-silva', email: 'contato@gessosilva.test', name: 'Gesso Silva' };
const semEmail = { id: 'volt-mais', email: '', name: 'Volt Mais' };
const aberta = 'Aguardando Orçamento';
const encerrada = 'Encerrada';

describe('osLigadaAoTerceiro', () => {
  it('com vendorIds, vale a lista', () => {
    expect(osLigadaAoTerceiro({ vendorIds: ['gesso-silva'] }, gesso)).toBe(true);
    expect(osLigadaAoTerceiro({ vendorIds: ['outro'] }, gesso)).toBe(false);
  });

  it('com vendorIds, o e-mail em assignedEmail não religa', () => {
    expect(osLigadaAoTerceiro({ vendorIds: ['outro'], assignedEmail: 'contato@gessosilva.test' }, gesso)).toBe(false);
  });

  it('vendorIds vazio é "sem terceiro", mesmo com o e-mail dele em assignedEmail', () => {
    expect(osLigadaAoTerceiro({ vendorIds: [], assignedEmail: 'contato@gessosilva.test' }, gesso)).toBe(false);
  });

  it('OS antiga (sem vendorIds): liga pelo e-mail exato dentro da lista', () => {
    expect(osLigadaAoTerceiro({ assignedEmail: 'fulano@x.test, contato@gessosilva.test' }, gesso)).toBe(true);
  });

  it('OS antiga: e-mail em caixa diferente e com espaço ainda liga', () => {
    expect(osLigadaAoTerceiro({ assignedEmail: '  CONTATO@GessoSilva.TEST ' }, gesso)).toBe(true);
  });

  it('OS antiga: e-mail digitado à mão que não é do terceiro não liga', () => {
    expect(osLigadaAoTerceiro({ assignedEmail: 'manual@empresa.test' }, gesso)).toBe(false);
    // Parecido não é igual: contém o e-mail, mas é outro endereço.
    expect(osLigadaAoTerceiro({ assignedEmail: 'xcontato@gessosilva.test' }, gesso)).toBe(false);
  });

  it('terceiro sem e-mail numa OS antiga não liga a nada', () => {
    expect(osLigadaAoTerceiro({ assignedEmail: '' }, semEmail)).toBe(false);
    expect(osLigadaAoTerceiro({ assignedEmail: 'a@b.test' }, semEmail)).toBe(false);
  });

  it('terceiro sem e-mail liga pela lista de ids', () => {
    expect(osLigadaAoTerceiro({ vendorIds: ['volt-mais'] }, semEmail)).toBe(true);
  });
});

describe('terceirosDaOs (a seleção que a triagem reconstrói)', () => {
  it('usa a mesma regra', () => {
    const todos = [gesso, semEmail];
    expect(terceirosDaOs({ assignedEmail: 'contato@gessosilva.test' }, todos).map(t => t.id)).toEqual(['gesso-silva']);
    expect(terceirosDaOs({ vendorIds: ['volt-mais'], assignedEmail: 'contato@gessosilva.test' }, todos).map(t => t.id)).toEqual(['volt-mais']);
    expect(terceirosDaOs({ vendorIds: [], assignedEmail: 'contato@gessosilva.test' }, todos)).toEqual([]);
  });
});

describe('osDoTerceiro', () => {
  const os = [
    { id: 'A', status: aberta, assignedEmail: 'contato@gessosilva.test' },
    { id: 'B', status: encerrada, vendorIds: ['gesso-silva'] },
    { id: 'C', status: aberta, vendorIds: ['volt-mais'] },
    { id: 'D', status: aberta, vendorIds: [] as string[], assignedEmail: 'contato@gessosilva.test' },
  ];

  it('separa abertas e encerradas', () => {
    const r = osDoTerceiro(os, gesso);
    expect(r.abertas.map(t => t.id)).toEqual(['A']);
    expect(r.encerradas.map(t => t.id)).toEqual(['B']);
    expect(r.completo).toBe(true);
  });

  it('terceiro sem e-mail com OS antiga no recorte: contagem incompleta, nunca "0 OS" verdadeiro', () => {
    const r = osDoTerceiro(os, semEmail);
    expect(r.abertas.map(t => t.id)).toEqual(['C']);
    expect(r.completo).toBe(false);
  });

  it('terceiro sem e-mail quando todas as OS têm vendorIds: a contagem é a verdade', () => {
    const r = osDoTerceiro(os.filter(t => t.id !== 'A'), semEmail);
    expect(r.completo).toBe(true);
  });
});

describe('visitaDoTerceiro', () => {
  it('pelo nome, sem caixa e sem espaço sobrando', () => {
    expect(visitaDoTerceiro({ vendorName: '  gesso   SILVA ' }, gesso)).toBe(true);
  });
  it('grafia diferente não liga', () => {
    expect(visitaDoTerceiro({ vendorName: 'Gessaria Silva' }, gesso)).toBe(false);
  });
  it('sem nome não liga a terceiro nenhum', () => {
    expect(visitaDoTerceiro({ vendorName: '' }, { id: 'x', name: '' })).toBe(false);
  });
  it('o id, quando existe, vale', () => {
    expect(visitaDoTerceiro({ vendorId: 'gesso-silva', vendorName: 'outro nome' }, gesso)).toBe(true);
  });
});

describe('tipoDoNumero (suposição de WhatsApp)', () => {
  it('celular com DDD tem WhatsApp', () => {
    expect(tipoDoNumero('(85) 99999-0101').tipo).toBe('celular');
    expect(linkDoWhatsApp('(85) 99999-0101')).toBe('https://wa.me/5585999990101');
  });
  it('fixo não tem', () => {
    expect(tipoDoNumero('(85) 3000-0106').tipo).toBe('fixo');
    expect(linkDoWhatsApp('(85) 3000-0106')).toBeNull();
  });
  it('vazio ou sem DDD é "sem número"', () => {
    expect(tipoDoNumero('').tipo).toBe('sem-numero');
    expect(tipoDoNumero('99999-0101').tipo).toBe('sem-numero');
  });
  it('acha o número no meio do texto', () => {
    expect(tipoDoNumero('João — +55 85 98888-1111').tipo).toBe('celular');
  });
});

describe('resolverVendorIds (o que a triagem grava)', () => {
  const ativo = { id: 'ativo', email: 'ativo@x.test' };
  const inativo = { id: 'inativo', email: 'ina@x.test' };
  const todos = [ativo, inativo];
  const base = { todos, ativos: [ativo], equipeExterna: true, diretorioCarregado: true };

  it('F1: diretório sem carregar não grava nada (nem como lista vazia)', () => {
    const ticket = { vendorIds: ['ativo'], assignedEmail: 'ativo@x.test' };
    expect(resolverVendorIds({ ...base, ticket, todos: [], ativos: [], selecionados: [], equipeExterna: false, diretorioCarregado: false })).toBeUndefined();
  });

  it('equipe interna com o diretório carregado é "sem terceiro"', () => {
    expect(resolverVendorIds({ ...base, ticket: { vendorIds: ['ativo'] }, selecionados: [], equipeExterna: false })).toEqual([]);
  });

  it('OS nova: o terceiro que a escolha não mostra (inativo) fica', () => {
    expect(resolverVendorIds({ ...base, ticket: { vendorIds: ['inativo'] }, selecionados: ['ativo'] })).toEqual(['ativo', 'inativo']);
  });

  it('F2: OS antiga ligada pelo e-mail a um INATIVO, e a triagem acrescenta outro: o inativo fica', () => {
    const ticket = { assignedEmail: 'ina@x.test' };
    expect(resolverVendorIds({ ...base, ticket, selecionados: ['ativo'] })).toEqual(['ativo', 'inativo']);
  });

  it('OS antiga cuja escolha não mudou continua na regra do e-mail', () => {
    const ticket = { assignedEmail: 'ativo@x.test, ina@x.test' };
    expect(resolverVendorIds({ ...base, ticket, selecionados: ['ativo'] })).toBeUndefined();
  });

  it('tirar um ativo da escolha tira da lista', () => {
    expect(resolverVendorIds({ ...base, ticket: { vendorIds: ['ativo'] }, selecionados: [] })).toEqual([]);
  });

  it('vendorIdsMudaram compara com o que a OS tem por qualquer regra', () => {
    expect(vendorIdsMudaram(['inativo'], { assignedEmail: 'ina@x.test' }, todos)).toBe(false);
    expect(vendorIdsMudaram(['ativo', 'inativo'], { assignedEmail: 'ina@x.test' }, todos)).toBe(true);
    expect(vendorIdsMudaram(undefined, { vendorIds: [] }, todos)).toBe(false);
  });
});

describe('chave da especialidade (F3)', () => {
  it('sem acento, sem caixa, sem espaço sobrando', () => {
    expect(chaveDaEspecialidade('  Elétrica ')).toBe('eletrica');
    expect(mesmaEspecialidade('eletrica', 'Elétrica')).toBe(true);
    expect(mesmaEspecialidade('Gesso', 'Elétrica')).toBe(false);
  });
  it('temEspecialidade acha a tag gravada pela triagem', () => {
    expect(temEspecialidade(['eletrica'], 'Elétrica')).toBe(true);
  });
  it('semEspecialidade tira em qualquer grafia e devolve as outras como vieram', () => {
    expect(semEspecialidade(['eletrica', 'Gesso', 'ELÉTRICA'], 'Elétrica')).toEqual(['Gesso']);
  });
});

describe('escolhaMudou (nota só grava terceiro se a pessoa mexeu)', () => {
  const base = { ids: ['a', 'b'], email: 'a@x.test', equipe: 'Terceiro' };
  it('a mesma escolha, em outra ordem, não mudou', () => {
    expect(escolhaMudou({ ids: ['b', 'a'], email: ' a@x.test ', equipe: 'Terceiro' }, base)).toBe(false);
  });
  it('tirar um terceiro, trocar o e-mail manual ou a equipe mudou', () => {
    expect(escolhaMudou({ ...base, ids: ['a'] }, base)).toBe(true);
    expect(escolhaMudou({ ...base, email: 'outro@x.test' }, base)).toBe(true);
    expect(escolhaMudou({ ...base, equipe: 'Construtora' }, base)).toBe(true);
  });
});
