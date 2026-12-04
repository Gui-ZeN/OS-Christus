import { describe, it, expect } from 'vitest';
import { matchSiteCode, SITE_ALIASES, tightKey } from '../../api/_lib/siteMatch.js';

// Catálogo-mock espelhando a produção (só os campos que o matcher usa).
const SITES = [
  { id: 'ald', code: 'ALD', name: 'Aldeota (ALD)' },
  { id: 'bn', code: 'BN', name: 'Benfica (BN)' },
  { id: 'dl', code: 'DL', name: 'Dom Luís (DL)' },
  { id: 'eus', code: 'EUS', name: 'Eusébio (EUS)' },
  { id: 'pe', code: 'PE', name: 'Parque Ecológico (PE)' },
  { id: 'pql3', code: 'PQL3', name: 'Parquelândia (PQL3)' },
  { id: 'psul', code: 'PSUL', name: 'PSUL' },
  { id: 'sul1', code: 'SUL1', name: 'SUL1' },
  { id: 'sul2', code: 'SUL2', name: 'SUL2' },
  { id: 'sul3', code: 'SUL3', name: 'SUL3' },
  { id: 'dt', code: 'DT', name: 'DT' },
  { id: 'dt2', code: 'DT2', name: 'DT2' },
  { id: 'pjf', code: 'PJF', name: 'PJF' },
  { id: 'pql1', code: 'PQL1', name: 'PQL1' },
  { id: 'pql2', code: 'PQL2', name: 'PQL2' },
  { id: 'pnv', code: 'PNV', name: 'PNV' },
];
const code = (siteCode: string) => matchSiteCode(siteCode, SITES)?.code ?? null;

describe('matchSiteCode — casamento exato / apertado', () => {
  it('casa código exato', () => {
    expect(code('PE')).toBe('PE');
    expect(code('DT2')).toBe('DT2');
  });
  it('casamento apertado ignora espaço/pontuação e leading zeros', () => {
    expect(code('SUL 2')).toBe('SUL2');
    expect(code('PQL 3')).toBe('PQL3');
    expect(code('PQL03')).toBe('PQL3');
    expect(code('D.L')).toBe('DL');
  });
});

// Dez/2026: o pessoal passou a escrever as sedes em romano e esses e-mails caíam na fila
// "sem sede" (antes: null para todos os romanos abaixo).
describe('matchSiteCode — número romano no fim', () => {
  it.each([
    ['SUL I', 'SUL1'],
    ['SUL II', 'SUL2'],
    ['SUL III', 'SUL3'],
    ['Sul-II', 'SUL2'],
    ['sul  iii', 'SUL3'],
    ['PQL II', 'PQL2'],
    ['PQL III', 'PQL3'],
    ['DT II', 'DT2'],
    ['DT I', 'DT'],
  ])('%s → %s', (input, expected) => {
    expect(code(input)).toBe(expected);
  });
  it('romano sem sede correspondente não inventa sede', () => {
    expect(code('SUL IV')).toBeNull();
  });
  it('código feito de letras romanas não vira número', () => {
    expect(code('DL')).toBe('DL');
    expect(code('CVU')).toBe('ALD');
    expect(tightKey('DL')).toBe('dl');
    expect(tightKey('D L')).toBe('dl');
    expect(tightKey('CIV')).toBe('civ');
  });
  it('colado não é convertido (SULII seria ambíguo)', () => {
    expect(tightKey('SULII')).toBe('sulii');
  });
});

describe('matchSiteCode — apelidos (os que quebraram no inbound)', () => {
  it.each([
    ['CESIU', 'ALD'],
    ['CVU', 'ALD'],
    ['PRÉ SUL', 'PSUL'],
    ['PRE SUL', 'PSUL'],
    ['PRÉ NUNES', 'PNV'],
    ['DT1', 'DT'],
    ['DT 1', 'DT'],
    ['SUL', 'SUL1'],
    ['JV', 'PJF'],
    ['PRÉ-JOVITA', 'PJF'],
    ['PQL 2/3', 'PQL3'],
    // Medidos na fila sem sede (04/12/2026).
    ['UNICHRISTUS', 'ALD'],
    ['Unichristus', 'ALD'],
    ['PRE JF', 'PJF'],
    ['PRÉ-JF', 'PJF'],
  ])('%s → %s', (input, expected) => {
    expect(code(input)).toBe(expected);
  });
});

describe('matchSiteCode — fallback por substring e não-casamento', () => {
  it('casa por nome parcial/completo', () => {
    expect(code('Aldeota')).toBe('ALD');
    expect(code('ald')).toBe('ALD');
  });
  it('ruído não casa nenhuma sede', () => {
    expect(code('NotaQuest')).toBeNull();
    expect(code('GitHub')).toBeNull();
    expect(code('')).toBeNull();
    expect(code('TESTE')).toBeNull();
  });
  it('lida com sites inválido/ausente', () => {
    expect(matchSiteCode('PE', null as unknown as [])).toBeNull();
    expect(matchSiteCode('PE', [])).toBeNull();
  });
});

describe('matchSiteCode — apelido por-sede no catálogo (site.aliases[])', () => {
  const withAliases = [
    ...SITES,
    { id: 'xyz', code: 'XYZ', name: 'Sede Nova', aliases: ['APELIDO NOVO', 'AN 2'] },
  ];
  it('casa por um apelido do próprio doc da sede (editável sem deploy)', () => {
    expect(matchSiteCode('APELIDO NOVO', withAliases)?.code).toBe('XYZ');
    expect(matchSiteCode('an2', withAliases)?.code).toBe('XYZ'); // apertado
  });
  it('sede sem aliases não quebra (campo ausente = sem efeito)', () => {
    expect(matchSiteCode('PE', withAliases)?.code).toBe('PE');
  });
});

describe('tightKey', () => {
  it('normaliza acento, pontuação e leading zeros', () => {
    expect(tightKey('PQL 03')).toBe('pql3');
    expect(tightKey('D.L')).toBe('dl');
    expect(tightKey('PRÉ-JOVITA')).toBe('prejovita');
  });
});

describe('SITE_ALIASES', () => {
  it('mapa dos apelidos confirmados pelo time', () => {
    expect(SITE_ALIASES).toMatchObject({
      cesiu: 'ALD', cvu: 'ALD', presul: 'PSUL', prenunes: 'PNV',
      dt1: 'DT', sul: 'SUL1', jv: 'PJF', prejovita: 'PJF', pql23: 'PQL3',
      unichristus: 'ALD', prejf: 'PJF',
    });
  });
});
