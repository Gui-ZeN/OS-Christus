import { describe, it, expect } from 'vitest';
import { matchSiteCode, sedeCitadaNoAssunto, sedesCitadasNoAssunto, SITE_ALIASES, tightKey } from '../../api/_lib/siteMatch.js';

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


// Dez/2026: 82% da fila "sem sede" chega sem colchete. Medido em 120 dias de produção,
// a sede citada uma única vez no assunto era a que a triagem escolheu em 57 de 59.
// Os casos A1–A13 são os de ataque do seguranca (revisão de desenho, 04/12).
describe('sedeCitadaNoAssunto — sede em qualquer lugar do assunto', () => {
  const REGIOES = [
    { id: 'uni', name: 'Universidade' },
    { id: 'sul', name: 'Região Sul' },
    { id: 'col', name: 'Colégio' },
    { id: 'morta', name: 'Região desativada', active: false },
  ];
  const CATALOGO = [
    { id: 'ald', code: 'ALD', name: 'Aldeota (ALD)', regionId: 'uni' },
    { id: 'bn-u', code: 'BN', name: 'Benfica', regionId: 'uni' },
    { id: 'bn-c', code: 'BN', name: 'BN', regionId: 'col' },
    { id: 'per', code: 'PER', name: 'Percurso', regionId: 'col' },
    { id: 'pe', code: 'PE', name: 'Parque Ecológico (PE)', regionId: 'uni' },
    { id: 'sul1', code: 'SUL1', name: 'SUL1', regionId: 'sul' },
    { id: 'sul2', code: 'SUL2', name: 'SUL2', regionId: 'sul' },
    { id: 'pql3', code: 'PQL3', name: 'PQL3', regionId: 'uni' },
    { id: 'dl', code: 'DL', name: 'Dom Luís (DL)', regionId: 'col' },
    { id: 'dt', code: 'DT', name: 'DT', regionId: 'col' },
    { id: 'dt2', code: 'DT2', name: 'DT2', regionId: 'col' },
    { id: 'pjf', code: 'PJF', name: 'PJF', regionId: 'sul' },
    { id: 'idiomas', code: 'IDIOMAS', name: 'IDIOMAS', regionId: 'uni' },
    { id: 'velha', code: 'VLH', name: 'Velhinha', regionId: 'uni', active: false },
    { id: 'orfa', code: 'ORF', name: 'Orfanato', regionId: 'morta' },
    { id: 'sem-regiao', code: 'SRG', name: 'Solitária', regionId: 'nao-existe' },
  ];
  const sede = (assunto: string) => sedeCitadaNoAssunto(assunto, CATALOGO, REGIOES)?.site.id ?? null;
  const todas = (assunto: string) => sedesCitadasNoAssunto(assunto, CATALOGO, REGIOES).map(a => a.site.id);

  it.each([
    ['A1', 'Vazamento SUL II', 'sul2'],
    ['A4', 'Lâmpada PE bloco 2', 'pe'],
    ['A6b', 'Curso de IDIOMAS sala 3', 'idiomas'],
    ['A9', 'Vazamento Aldeota', 'ald'],
    ['A9', 'vazamento aldeota', 'ald'],
    ['A9', 'ALDEOTA', 'ald'],
    ['nome', 'Re: TELHADO PERCURSO', 'per'],
    ['nome', 'Benfica goteira', 'bn-u'],
    ['nome', 'Dom Luís portão', 'dl'],
    ['nome', 'Vazamento sala 3 - Parque Ecológico', 'pe'],
    ['código', 'ALD portão', 'ald'],
    ['código', 'PQL 3 sem luz', 'pql3'],
    ['prefixo', 'Fwd: Percurso', 'per'],
    ['prefixo', 'Título: Re: Percurso', 'per'],
  ])('%s: %s → %s', (_caso, assunto, esperado) => {
    expect(sede(assunto)).toBe(esperado);
  });

  it.each([
    ['A2', 'Ar-condicionado da ala sul'],
    ['A2', 'Ar-condicionado da ala SUL'],
    ['A3', 'Infiltração no pé direito'],
    ['A3', 'PÉ DIREITO'],
    ['A3', 'pe direito'],
    ['A3', 'Pé'],
    ['A5', 'Unichristus convida: semana'],
    ['A5', 'UNICHRISTUS - porta'],
    ['A5', 'PRÉ JF sem água'],
    ['A6', 'Curso de idiomas sala 3'],
    ['A6', 'Curso de Idiomas sala 3'],
    ['A7', 'Torneira BN'],
    ['A8', 'Problema DT e DT2'],
    ['A8', 'Aldeota/Benfica'],
    ['A10', 'Bloco D L 3'],
    ['A11', 'Alde​ota'],
    ['A11', 'Аldeota'],
    ['A12', 'Velhinha sem luz'],
    ['A12', 'Orfanato sem luz'],
    ['A12', 'Solitária sem luz'],
    ['palavra inteira', 'Aldeotas'],
    ['palavra inteira', 'Percursos novos'],
    ['minúscula', 'ald portão'],
  ])('%s: %s → nenhuma', (_caso, assunto) => {
    expect(sede(assunto)).toBeNull();
  });

  it('duas sedes citadas = ambíguo, e a lista diz quais', () => {
    expect(todas('PQL 3 e DL')).toEqual(['pql3', 'dl']);
    expect(sede('PQL 3 e DL')).toBeNull();
  });
  it('a leitura mais longa vence: "SUL II" não conta também o "SUL"', () => {
    expect(todas('SUL II')).toEqual(['sul2']);
  });
  it('diz por onde reconheceu, com o trecho normalizado do catálogo', () => {
    expect(sedeCitadaNoAssunto('Portão da Aldeota', CATALOGO, REGIOES)).toMatchObject({ tipo: 'nome', trecho: 'aldeota' });
    expect(sedeCitadaNoAssunto('ALD portão', CATALOGO, REGIOES)).toMatchObject({ tipo: 'código', trecho: 'ald' });
  });
  it('o apelido do CATÁLOGO (site.aliases) vale, o fixo não', () => {
    const comApelido = [...CATALOGO, { id: 'cvu', code: 'CVU', name: 'Clínica', regionId: 'uni', aliases: ['VET'] }];
    expect(sedeCitadaNoAssunto('Porta VET', comApelido, REGIOES)?.site.id).toBe('cvu');
    expect(sedeCitadaNoAssunto('Porta CESIU', comApelido, REGIOES)).toBeNull();
  });
  it('A13: entrada degenerada não quebra nem trava', () => {
    expect(sede('')).toBeNull();
    expect(sedeCitadaNoAssunto(null as unknown as string, CATALOGO, REGIOES)).toBeNull();
    expect(sedeCitadaNoAssunto('Percurso', [] , REGIOES)).toBeNull();
    expect(sedeCitadaNoAssunto('Percurso', null as unknown as [], REGIOES)).toBeNull();
    expect(sedeCitadaNoAssunto('Percurso', CATALOGO, null as unknown as [])).toBeNull();
    const inicio = Date.now();
    expect(sede(`${'palavra '.repeat(625)}Percurso`)).toBe('per');
    expect(Date.now() - inicio).toBeLessThan(2000);
  });
});
