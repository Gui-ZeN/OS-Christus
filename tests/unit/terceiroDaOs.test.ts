import { describe, expect, it } from 'vitest';
import type { PropriedadesDaOs } from '../../src/hooks/propriedadesDaOs';
import type { DirectoryTeam, DirectoryVendor } from '../../src/services/directoryApi';
import { alternarTerceiroNaOs, ligadosForaDaEscolha, rotuloDoTerceiro } from '../../src/views/gestao/terceiroDaOs';

const ALFA: DirectoryVendor = { id: 'alfa', name: 'Alfa', email: 'Alfa@x.com' };
const BETA: DirectoryVendor = { id: 'beta', name: 'Beta', email: '' };
const PARADO: DirectoryVendor = { id: 'parado', name: 'Parado', active: false };
const TODOS = [ALFA, BETA, PARADO];
const equipes: DirectoryTeam[] = [
  { id: 'i', name: 'Construtora', type: 'internal' },
  { id: 'e', name: 'Terceiro', type: 'external' },
];
const form = (over: Partial<PropriedadesDaOs> = {}) => ({ equipe: 'Construtora', terceiros: [], emailDigitado: '', urgencia: 'Alta', ...over }) as PropriedadesDaOs;

describe('rotuloDoTerceiro: o texto do botão', () => {
  it('sem terceiro, "Terceiro"; `[]` é sem terceiro mesmo com e-mail na OS', () => {
    expect(rotuloDoTerceiro({ vendorIds: [], assignedEmail: 'x@x.com' }, TODOS)).toEqual({ texto: 'Terceiro', mais: '', extenso: null });
  });
  it('o nome; com mais de um, "Nome +N", e por extenso todos', () => {
    expect(rotuloDoTerceiro({ vendorIds: ['alfa'] }, TODOS)).toEqual({ texto: 'Alfa', mais: '', extenso: 'Alfa' });
    expect(rotuloDoTerceiro({ vendorIds: ['alfa', 'beta', 'sumiu'] }, TODOS)).toEqual({ texto: 'Alfa', mais: '+2', extenso: 'Alfa, Beta, 1 fora do cadastro' });
  });
  it('OS antiga, ligada pelo e-mail', () => {
    expect(rotuloDoTerceiro({ assignedEmail: 'alfa@x.com' }, TODOS).texto).toBe('Alfa');
  });
  it('sem o cadastro (ou fora dele), diz que há um ligado em vez de calar', () => {
    for (const cadastro of ['ocioso', 'carregando', 'falhou'] as const) {
      expect(rotuloDoTerceiro({ vendorIds: ['alfa', 'beta'] }, cadastro)).toEqual({ texto: 'Terceiro (2)', mais: '', extenso: '2 ligados, sem o nome do cadastro' });
    }
    expect(rotuloDoTerceiro({ vendorIds: ['sumiu'] }, TODOS).texto).toBe('Terceiro (1)');
    expect(rotuloDoTerceiro({ assignedEmail: 'avulso@x.com' }, TODOS).texto).toBe('Terceiro (1)');
  });
});

describe('alternarTerceiroNaOs', () => {
  const interna = { equipes, antes: { equipe: 'Construtora', emailDigitado: '' } };
  const externa = { equipes, antes: { equipe: 'Terceiro', emailDigitado: 'alfa@x.com, manual@x.com' } };

  it('pôr numa OS interna troca a equipe; tirar antes de salvar devolve a que ela tinha', () => {
    const posto = alternarTerceiroNaOs(form(), ALFA, interna);
    expect(posto).toMatchObject({ equipe: 'Terceiro', terceiros: ['alfa'] });
    const dois = alternarTerceiroNaOs(posto, BETA, interna);
    expect(alternarTerceiroNaOs(dois, ALFA, interna)).toMatchObject({ equipe: 'Terceiro', terceiros: ['beta'] });
    expect(alternarTerceiroNaOs(posto, ALFA, interna)).toEqual(form());
  });
  it('tirar todos numa OS de terceiro não troca a equipe, e leva só o e-mail do tirado', () => {
    const r = form({ equipe: 'Terceiro', terceiros: ['alfa'], emailDigitado: 'alfa@x.com, manual@x.com' });
    expect(alternarTerceiroNaOs(r, ALFA, externa)).toMatchObject({ equipe: 'Terceiro', terceiros: [], emailDigitado: 'manual@x.com' });
  });
  it('sem equipe de terceiros ativa no cadastro, nada muda', () => {
    const r = form();
    expect(alternarTerceiroNaOs(r, ALFA, { ...interna, equipes: [equipes[0]] })).toBe(r);
  });
});

describe('ligadosForaDaEscolha', () => {
  it('o inativo e o que não está no cadastro', () => {
    expect(ligadosForaDaEscolha({ vendorIds: ['alfa', 'parado', 'sumiu'] }, TODOS, [ALFA, BETA])).toEqual([
      'Parado (inativo no cadastro)',
      'um terceiro fora do cadastro',
    ]);
  });
});
