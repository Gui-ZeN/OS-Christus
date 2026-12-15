import { describe, expect, it } from 'vitest';
import { buildAllowedScope, canUserAccessTicket, resolveTicketRegionIds } from '../../api/_lib/ticketAccess.js';
import { cobreASede, donoDoAlertaDeFalta } from '../../api/_lib/checagemDaVisita.js';

/**
 * TERRITÓRIO "POR REGIÃO" (F3.8, adendo A do contrato; casos P/B do `seguranca`).
 *
 * A intenção é EXPLÍCITA no cadastro (A2, decisão do dono): `regioesInteiras` lista as
 * regiões do cadastro que valem inteiras — inclusive sedes criadas depois. Região do
 * cadastro fora dela vale só pelas sedes marcadas dentro dela. Campo AUSENTE = a regra de
 * antes (sem sede marcada, todas as regiões do cadastro inteiras; com qualquer sede
 * marcada, nenhuma inteira), para ninguém mudar de visão no deploy.
 *
 * Os casos sem `regioesInteiras` são o cadastro LEGADO; os com o campo são os equivalentes
 * explícitos.
 */

const REGIOES = [
  { id: 'reg-aldeota', code: 'ALD', name: 'Aldeota', active: true },
  { id: 'reg-uni', code: 'UNI', name: 'Universidade', active: true },
  { id: 'reg-sul', code: 'SUL', name: 'Região Sul', active: true },
  { id: 'reg-off', code: 'OFF', name: 'Desativada', active: false },
];

const SEDES = [
  { id: 'sede-dl', code: 'DL', name: 'Dom Luís', regionId: 'reg-aldeota', active: true },
  { id: 'sede-alds', code: 'ALDS', name: 'Aldeota Sul', regionId: 'reg-aldeota', active: true },
  // X: sede INATIVA dentro de ALD (B7, A8).
  { id: 'sede-xis', code: 'XIS', name: 'Sede Xis', regionId: 'reg-aldeota', active: false },
  { id: 'sede-eq', code: 'EQ', name: 'Edson Queiroz', regionId: 'reg-uni', active: true },
  { id: 'sede-pql3', code: 'PQL3', name: 'Parquelândia', regionId: 'reg-sul', active: true },
  // Z: sede da região inativa (B10).
  { id: 'sede-z', code: 'Z', name: 'Sede Zê', regionId: 'reg-off', active: true },
];

const OS = {
  DL: { id: 'OS-DL', siteId: 'sede-dl', regionId: 'reg-aldeota' },
  ALDS: { id: 'OS-ALDS', siteId: 'sede-alds', regionId: 'reg-aldeota' },
  XIS: { id: 'OS-XIS', siteId: 'sede-xis', regionId: 'reg-aldeota' },
  EQ: { id: 'OS-EQ', siteId: 'sede-eq', regionId: 'reg-uni' },
  PQL3: { id: 'OS-PQL3', siteId: 'sede-pql3', regionId: 'reg-sul' },
  Z: { id: 'OS-Z', siteId: 'sede-z', regionId: 'reg-off' },
  // OS só com região (sem sede): A4.
  RS: { id: 'OS-RS', regionId: 'reg-aldeota' },
  // OS antiga, só com o texto da sede.
  TXT: { id: 'OS-TXT', sede: 'dl' },
  // Sede de uma região, regionId de outra: A5 ("a sede vale").
  INC: { id: 'OS-INC', siteId: 'sede-eq', regionId: 'reg-aldeota' },
} as const;

type Chave = keyof typeof OS;
const TODAS = Object.keys(OS) as Chave[];

const ve = (user: unknown, regioes = REGIOES, sedes = SEDES) =>
  TODAS.filter(k => canUserAccessTicket(user, OS[k], regioes, sedes)).sort();
const escopo = (user: unknown, regioes = REGIOES, sedes = SEDES) => buildAllowedScope(user, regioes, sedes);
const gestor = (extra: Record<string, unknown>) => ({ role: 'Gestor', ...extra });

describe('TEM QUE PASSAR', () => {
  it('P1 região [ALD] sem sede (legado) = ALD inteira, inclusive a sede inativa e a OS só com região', () => {
    expect(ve(gestor({ regionIds: ['reg-aldeota'], siteIds: [] }))).toEqual(['ALDS', 'DL', 'RS', 'TXT', 'XIS']);
  });

  it('P1 explícito: regioesInteiras [ALD] dá o mesmo', () => {
    expect(ve(gestor({ regionIds: ['reg-aldeota'], siteIds: [], regioesInteiras: ['reg-aldeota'] }))).toEqual([
      'ALDS', 'DL', 'RS', 'TXT', 'XIS',
    ]);
  });

  it('P2 ALD inteira + EQ marcada em UNI parcial', () => {
    const u = gestor({ regionIds: ['reg-aldeota', 'reg-uni'], siteIds: ['sede-eq'], regioesInteiras: ['reg-aldeota'] });
    expect(ve(u)).toEqual(['ALDS', 'DL', 'EQ', 'INC', 'RS', 'TXT', 'XIS']);
    expect([...escopo(u).allowedSiteIds].sort()).toEqual(['sede-alds', 'sede-dl', 'sede-eq', 'sede-xis']);
    expect(escopo(u).fullRegionIds).toEqual(['reg-aldeota']);
    // UNI é parcial: OS só com a região UNI não abre.
    expect(canUserAccessTicket(u, { regionId: 'reg-uni' }, REGIOES, SEDES)).toBe(false);
  });

  it('P3 sede NOVA criada em ALD entra sozinha para quem tem ALD inteira', () => {
    const u = gestor({ regionIds: ['reg-aldeota', 'reg-uni'], siteIds: ['sede-eq'], regioesInteiras: ['reg-aldeota'] });
    const comNova = [...SEDES, { id: 'sede-nova', code: 'NOVA', name: 'Nova', regionId: 'reg-aldeota', active: true }];
    expect(escopo(u, REGIOES, comNova).allowedSiteIds).toContain('sede-nova');
    expect(canUserAccessTicket(u, { siteId: 'sede-nova' }, REGIOES, comNova)).toBe(true);
    // E quem tem ALD só por sede NÃO a recebe.
    const parcial = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-dl'] });
    expect(canUserAccessTicket(parcial, { siteId: 'sede-nova' }, REGIOES, comNova)).toBe(false);
  });

  it('P4 ALD inteira + PQL3 marcada fora das regiões do cadastro', () => {
    const u = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-pql3'], regioesInteiras: ['reg-aldeota'] });
    expect(ve(u)).toEqual(['ALDS', 'DL', 'PQL3', 'RS', 'TXT', 'XIS']);
  });

  it('P4 no legado (campo ausente): sede marcada tira a região inteira, como antes', () => {
    expect(ve(gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-pql3'] }))).toEqual(['PQL3']);
  });

  it.each([['ALDEOTA'], [' Aldeota '], ['ALD']])('P5 região %j + sede "dl" = parcial, só DL (compara ids resolvidos)', reg => {
    expect(ve(gestor({ regionIds: [reg], siteIds: ['dl'] }))).toEqual(['DL', 'TXT']);
    expect(ve(gestor({ regionIds: [reg], siteIds: ['dl'], regioesInteiras: [] }))).toEqual(['DL', 'TXT']);
  });

  it('P5 a região inteira explícita também casa por código', () => {
    expect(escopo(gestor({ regionIds: ['ALD'], siteIds: [], regioesInteiras: ['ALD'] })).fullRegionIds).toEqual(['reg-aldeota']);
  });

  it('P6 sem região, sede DL = só DL', () => {
    expect(ve(gestor({ regionIds: [], siteIds: ['sede-dl'] }))).toEqual(['DL', 'TXT']);
  });

  it('P7 sede em branco não é marca: ALD inteira', () => {
    expect(ve(gestor({ regionIds: ['reg-aldeota'], siteIds: ['  ', ''] }))).toEqual(['ALDS', 'DL', 'RS', 'TXT', 'XIS']);
  });

  it('P8 sem ALD no cadastro, nada de ALD', () => {
    expect(ve(gestor({ regionIds: [], siteIds: [] }))).toEqual([]);
    expect(ve(gestor({ regionIds: [], siteIds: [], regioesInteiras: ['reg-aldeota'] }))).toEqual([]);
  });
});

describe('TEM QUE BLOQUEAR', () => {
  it.each([
    ['legado', {}],
    ['explícito', { regioesInteiras: [] }],
  ])('B1 (%s) ALD parcial com DL: não vê ALDS, X nem a OS só com região (A4)', (_n, extra) => {
    const u = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-dl'], ...extra });
    expect(ve(u)).toEqual(['DL', 'TXT']);
    expect(escopo(u).allowedSiteIds).toEqual(['sede-dl']);
    expect(escopo(u).fullRegionIds).toEqual([]);
  });

  it.each([
    ['legado', {}],
    ['explícito', { regioesInteiras: [] }],
  ])('B2 (%s) sede inexistente com região: nada (A1)', (_n, extra) => {
    const u = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-inexistente'], ...extra });
    expect(ve(u)).toEqual([]);
    expect(escopo(u).allowedSiteIds).toEqual([]);
  });

  it.each([
    ['legado', {}],
    ['explícito', { regioesInteiras: [] }],
  ])('B3 (%s) EQ + sede que não existe: só EQ, NÃO ALD inteira (A1)', (_n, extra) => {
    const u = gestor({ regionIds: ['reg-aldeota', 'reg-uni'], siteIds: ['sede-eq', 'sede-x'], ...extra });
    expect(ve(u)).toEqual(['EQ', 'INC']);
    expect(escopo(u).allowedSiteIds).toEqual(['sede-eq']);
    expect(escopo(u).fullRegionIds).toEqual([]);
  });

  it.each([['D L'], ['DL-']])('B4 marca %j não casa: nada', marca => {
    expect(ve(gestor({ regionIds: ['reg-aldeota'], siteIds: [marca] }))).toEqual([]);
  });

  it('B5 a sede marcada foi excluída do catálogo: não ganha ALD inteira (A1)', () => {
    const semDl = SEDES.filter(s => s.id !== 'sede-dl');
    const u = gestor({ regionIds: ['reg-aldeota'], siteIds: ['DL'] });
    expect(ve(u, REGIOES, semDl)).toEqual([]);
    expect(escopo(u, REGIOES, semDl).allowedSiteIds).toEqual([]);
  });

  it.each([
    ['legado', {}],
    ['explícito', { regioesInteiras: [] }],
  ])('B6 (%s) DL movida para UNI: continua só DL, não ganha ALD inteira (A2)', (_n, extra) => {
    const movida = SEDES.map(s => (s.id === 'sede-dl' ? { ...s, regionId: 'reg-uni' } : s));
    const u = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-dl'], ...extra });
    expect(escopo(u, REGIOES, movida).allowedSiteIds).toEqual(['sede-dl']);
    expect(canUserAccessTicket(u, OS.ALDS, REGIOES, movida)).toBe(false);
    expect(canUserAccessTicket(u, OS.RS, REGIOES, movida)).toBe(false);
  });

  it('B7 sede marcada INATIVA vale como sede, e não vira ALD inteira (A1/A6)', () => {
    const u = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-xis'] });
    expect(ve(u)).toEqual(['XIS']);
    expect(escopo(u).allowedSiteIds).toEqual(['sede-xis']);
  });

  it.each([['reg-fantasma'], ['ALD']])('B8 sede marcada com regionId %j (inexistente/código): nenhuma região expande', regionId => {
    const torta = SEDES.map(s => (s.id === 'sede-dl' ? { ...s, regionId } : s));
    const u = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-dl'] });
    expect(escopo(u, REGIOES, torta).allowedSiteIds).toEqual(['sede-dl']);
    expect(escopo(u, REGIOES, torta).fullRegionIds).toEqual([]);
    expect(canUserAccessTicket(u, OS.ALDS, REGIOES, torta)).toBe(false);
  });

  it.each([
    ['legado', {}],
    ['explícito', { regioesInteiras: ['reg-aldeota'] }],
  ])('B9 (%s) ALD inteira NÃO vê a OS com sede de UNI e regionId de ALD: a sede vale (A5)', (_n, extra) => {
    expect(canUserAccessTicket(gestor({ regionIds: ['reg-aldeota'], siteIds: [], ...extra }), OS.INC, REGIOES, SEDES)).toBe(false);
    // E quem tem UNI inteira vê.
    expect(canUserAccessTicket(gestor({ regionIds: ['reg-uni'], siteIds: [] }), OS.INC, REGIOES, SEDES)).toBe(true);
  });

  it('A5: a região da OS sai da sede quando a sede está no catálogo', () => {
    expect(resolveTicketRegionIds(OS.INC, REGIOES, SEDES)).toEqual(['reg-uni']);
    // Sede fora do catálogo (ainda não carregada, apagada): vale a região escrita.
    expect(resolveTicketRegionIds({ siteId: 'sede-desconhecida', regionId: 'reg-aldeota' }, REGIOES, SEDES)).toEqual(['reg-aldeota']);
  });

  it('B10 região INATIVA no cadastro continua valendo (A8: desativar não muda acesso)', () => {
    const u = gestor({ regionIds: ['reg-off'], siteIds: [] });
    expect(ve(u)).toEqual(['Z']);
    expect(escopo(u).allowedSiteIds).toEqual(['sede-z']);
  });

  it('A8 desativar ALD ou a sede DL não tira nem dá acesso', () => {
    const inteira = gestor({ regionIds: ['reg-aldeota'], siteIds: [] });
    const parcial = gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-dl'] });
    const regDesligada = REGIOES.map(r => (r.id === 'reg-aldeota' ? { ...r, active: false } : r));
    const sedeDesligada = SEDES.map(s => (s.id === 'sede-dl' ? { ...s, active: false } : s));
    for (const u of [inteira, parcial]) {
      expect(ve(u, regDesligada, SEDES)).toEqual(ve(u));
      expect(ve(u, REGIOES, sedeDesligada)).toEqual(ve(u));
      expect(escopo(u, regDesligada, sedeDesligada).allowedSiteIds).toEqual(escopo(u).allowedSiteIds);
    }
  });

  it.each(['Diretor', 'Supervisor', 'admin', '', undefined])('B11 papel %j com região [ALD]: nada, nem no escopo', role => {
    const u = { role, regionIds: ['reg-aldeota'], siteIds: [] };
    expect(ve(u)).toEqual([]);
    expect(escopo(u).allowedSiteIds).toEqual([]);
    expect(escopo(u).fullRegionIds).toEqual([]);
  });

  it('B11 cadastro vazio: nada', () => {
    expect(ve(gestor({}))).toEqual([]);
    expect(escopo(gestor({})).allowedSiteIds).toEqual([]);
  });

  it.each([
    ['siteIds texto', { regionIds: ['reg-aldeota'], siteIds: 'sede-dl' }],
    ['regionIds texto', { regionIds: 'reg-aldeota', siteIds: [] }],
    ['regioesInteiras texto', { regionIds: ['reg-aldeota'], siteIds: [], regioesInteiras: 'reg-aldeota' }],
    ['siteIds objeto', { regionIds: ['reg-aldeota'], siteIds: { 0: 'sede-dl' } }],
  ])('B12 %s: tipo errado fecha', (_n, extra) => {
    const u = gestor(extra);
    expect(ve(u)).toEqual([]);
    expect(escopo(u).allowedSiteIds).toEqual([]);
  });

  it('regioesInteiras fora de regionIds não vale (⊆ regionIds)', () => {
    const u = gestor({ regionIds: ['reg-uni'], siteIds: [], regioesInteiras: ['reg-aldeota'] });
    expect(escopo(u).fullRegionIds).toEqual([]);
    expect(ve(u)).toEqual([]);
  });

  it('regioesInteiras null = campo ausente (legado)', () => {
    expect(ve(gestor({ regionIds: ['reg-aldeota'], siteIds: [], regioesInteiras: null }))).toEqual(['ALDS', 'DL', 'RS', 'TXT', 'XIS']);
  });
});

describe('B19 UMA regra: as sedes do escopo e o acesso a uma OS concordam (A3)', () => {
  const perfis = [
    { role: 'Admin' },
    { role: 'Diretor', regionIds: ['reg-aldeota'] },
    gestor({ regionIds: ['reg-aldeota'], siteIds: [] }),
    gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-dl'] }),
    gestor({ regionIds: ['reg-aldeota', 'reg-uni'], siteIds: ['sede-eq'], regioesInteiras: ['reg-aldeota'] }),
    gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-pql3'], regioesInteiras: ['reg-aldeota'] }),
    gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-inexistente'] }),
    gestor({ regionIds: ['reg-aldeota', 'reg-uni'], siteIds: ['sede-eq', 'sede-x'] }),
    gestor({ regionIds: ['reg-aldeota'], siteIds: ['sede-xis'] }),
    gestor({ regionIds: ['reg-off'], siteIds: [] }),
    gestor({ regionIds: ['reg-aldeota'], siteIds: 'sede-dl' }),
    gestor({ regionIds: ['reg-uni'], siteIds: [], regioesInteiras: ['reg-aldeota'] }),
    { role: 'Usuario', regionIds: [], siteIds: ['dl'] },
    { role: 'Usuario', regionIds: [], siteIds: [] },
  ];
  const catalogos = [
    ['base', SEDES],
    ['DL movida', SEDES.map(s => (s.id === 'sede-dl' ? { ...s, regionId: 'reg-uni' } : s))],
    ['DL com região fantasma', SEDES.map(s => (s.id === 'sede-dl' ? { ...s, regionId: 'reg-fantasma' } : s))],
    ['DL excluída', SEDES.filter(s => s.id !== 'sede-dl')],
  ] as const;

  it.each(catalogos)('catálogo %s: para todo perfil e sede, allowedSiteIds.includes(s) === canUserAccessTicket({siteId:s})', (_n, sedes) => {
    for (const perfil of perfis) {
      const s = buildAllowedScope(perfil, REGIOES, sedes);
      for (const sede of sedes) {
        const naBusca = s.allowedSiteIds.includes(sede.id);
        const abre = canUserAccessTicket(perfil, { siteId: sede.id }, REGIOES, sedes);
        expect(naBusca, `${JSON.stringify(perfil)} × ${sede.id}`).toBe(abre);
      }
    }
  });
});

describe('BN É TERRITÓRIO COMPARTILHADO (decisão do dono, 15/12: "BN é os 2 em um lugar só")', () => {
  /**
   * Duas sedes com o MESMO código, em regiões de grupos diferentes (Colégio e Universidade).
   * Quem tem uma das duas vê as OS das duas e é avisado das duas. O `seguranca` provou a
   * divergência que isto fecha: com `siteIds: ['bn-uni']`, `allowedSiteIds` não tinha `bn`,
   * mas `canUserAccessTicket({ siteId: 'bn' })` dava true (o id `bn` casa a `bn-uni` pelo
   * código) — a propriedade B19 falhava.
   */
  const REG_BN = [
    { id: 'reg-colegio', code: 'COL', name: 'Colégio', group: 'operacao' },
    { id: 'reg-uni', code: 'UNI', name: 'Universidade', group: 'universidade' },
  ];
  const SEDES_BN = [
    { id: 'bn', code: 'BN', name: 'Benfica', regionId: 'reg-colegio' },
    { id: 'bn-uni', code: 'BN', name: 'Benfica Universidade', regionId: 'reg-uni' },
    { id: 'sede-col', code: 'COL1', name: 'Outra do Colégio', regionId: 'reg-colegio' },
    { id: 'sede-uni', code: 'UNI1', name: 'Outra da Universidade', regionId: 'reg-uni' },
  ];
  const perfis = [
    gestor({ regionIds: [], siteIds: ['bn'] }),
    gestor({ regionIds: [], siteIds: ['bn-uni'] }),
    gestor({ regionIds: [], siteIds: ['BN'] }),
    gestor({ regionIds: ['reg-colegio'], siteIds: [] }),
    gestor({ regionIds: ['reg-uni'], siteIds: [] }),
    gestor({ regionIds: ['reg-uni'], siteIds: ['sede-uni'] }),
    gestor({ regionIds: ['reg-colegio', 'reg-uni'], siteIds: ['bn-uni'], regioesInteiras: ['reg-colegio'] }),
  ];

  it.each([[['bn']], [['bn-uni']], [['BN']], [['Benfica Universidade']]])('quem tem %j vê as duas BN, e só elas', marcas => {
    const u = gestor({ regionIds: [], siteIds: marcas });
    expect([...buildAllowedScope(u, REG_BN, SEDES_BN).allowedSiteIds].sort()).toEqual(['bn', 'bn-uni']);
    expect([...buildAllowedScope(u, REG_BN, SEDES_BN).explicitSiteIds].sort()).toEqual(['bn', 'bn-uni']);
    for (const s of ['bn', 'bn-uni']) expect(canUserAccessTicket(u, { siteId: s }, REG_BN, SEDES_BN)).toBe(true);
    for (const s of ['sede-col', 'sede-uni']) expect(canUserAccessTicket(u, { siteId: s }, REG_BN, SEDES_BN)).toBe(false);
  });

  it('quem tem a região de uma das BN inteira vê as duas', () => {
    for (const reg of ['reg-colegio', 'reg-uni']) {
      const u = gestor({ regionIds: [reg], siteIds: [] });
      expect(buildAllowedScope(u, REG_BN, SEDES_BN).allowedSiteIds).toEqual(expect.arrayContaining(['bn', 'bn-uni']));
      expect(canUserAccessTicket(u, { siteId: 'bn' }, REG_BN, SEDES_BN)).toBe(true);
      expect(canUserAccessTicket(u, { siteId: 'bn-uni' }, REG_BN, SEDES_BN)).toBe(true);
    }
  });

  it('os avisos de visita também tratam as duas BN como uma (resumo e alerta de falta)', () => {
    const territorio = { regions: REG_BN, sites: SEDES_BN };
    const doColegio = { ...gestor({ regionIds: ['reg-colegio'], siteIds: [] }), email: 'col@px.example', status: 'Ativo' };
    const daBnUni = { ...gestor({ regionIds: [], siteIds: ['bn-uni'] }), email: 'bnuni@px.example', status: 'Ativo' };
    // Visita na BN da Universidade: quem tem o Colégio inteiro (onde está a outra BN) recebe.
    expect(cobreASede(doColegio, { siteId: 'bn-uni', regiao: 'reg-uni' }, territorio)).toBe(true);
    // Falta na BN do Colégio: a gestora marcada na BN da Universidade é "da sede".
    const r = donoDoAlertaDeFalta([doColegio, daBnUni], { siteId: 'bn', regiao: 'reg-colegio', territorio });
    expect(r.dono?.email).toBe('bnuni@px.example');
    expect(r.origem).toBe('escopo-de-sede');
  });

  it('B19 com código repetido: allowedSiteIds.includes(s) === canUserAccessTicket({siteId:s}), por id e por código', () => {
    for (const perfil of perfis) {
      const s = buildAllowedScope(perfil, REG_BN, SEDES_BN);
      for (const sede of SEDES_BN) {
        expect(s.allowedSiteIds.includes(sede.id), `${JSON.stringify(perfil)} × ${sede.id}`).toBe(
          canUserAccessTicket(perfil, { siteId: sede.id }, REG_BN, SEDES_BN)
        );
        // A OS que só guarda o código ('BN') abre para quem tem qualquer uma das duas.
        if (sede.code === 'BN') {
          expect(canUserAccessTicket(perfil, { sede: 'BN' }, REG_BN, SEDES_BN)).toBe(s.allowedSiteIds.includes(sede.id));
        }
      }
    }
  });
});

describe('o fechamento por código só junta CÓDIGO igual (guarda dos mutantes F3/F4)', () => {
  const REG_G = [{ id: 'r1', code: 'R1', name: 'Um' }, { id: 'r2', code: 'R2', name: 'Dois' }];
  const SEDES_G = [
    { id: 'vazio-a', code: '', name: 'Vazio A', regionId: 'r1' },
    { id: 'vazio-b', code: '', name: 'Vazio B', regionId: 'r2' },
    { id: 'sem-codigo', name: 'Sem Código', regionId: 'r2' },
    { id: 'branco', code: '   ', name: 'Branco', regionId: 'r2' },
    { id: 'nome-1', code: 'N1', name: 'Mesmo Nome', regionId: 'r1' },
    { id: 'nome-2', code: 'N2', name: 'Mesmo Nome', regionId: 'r2' },
  ];
  const sedesDe = (siteIds: string[]) => [...buildAllowedScope(gestor({ regionIds: [], siteIds }), REG_G, SEDES_G).allowedSiteIds].sort();

  it.each([['vazio-a'], ['vazio-b'], ['sem-codigo'], ['branco']])('sede sem código (%s) não se junta a nenhuma outra', id => {
    expect(sedesDe([id])).toEqual([id]);
    for (const outra of SEDES_G.filter(s => s.id !== id)) {
      expect(canUserAccessTicket(gestor({ regionIds: [], siteIds: [id] }), { siteId: outra.id }, REG_G, SEDES_G)).toBe(false);
    }
  });

  it('duas sedes com o mesmo NOME e códigos diferentes não se juntam', () => {
    expect(sedesDe(['nome-1'])).toEqual(['nome-1']);
    expect(sedesDe(['nome-2'])).toEqual(['nome-2']);
    expect(canUserAccessTicket(gestor({ regionIds: [], siteIds: ['nome-1'] }), { siteId: 'nome-2' }, REG_G, SEDES_G)).toBe(false);
  });

  it('região inteira com sede sem código não puxa sede sem código de outra região', () => {
    expect(sedesDe([])).toEqual([]);
    const u = gestor({ regionIds: ['r1'], siteIds: [] });
    expect([...buildAllowedScope(u, REG_G, SEDES_G).allowedSiteIds].sort()).toEqual(['nome-1', 'vazio-a']);
  });
});
