import { describe, expect, it } from 'vitest';
import { pessoasQueContam, soAdminVeSede } from '../../src/views/configuracoes/territorio';

/**
 * "QUEM VÊ" NA TELA DO TERRITÓRIO conta só quem a regra deixa ver por cadastro (F3.8,
 * `seguranca`): Gestor e Usuario. Papel desconhecido ('Diretor', aposentado em 04/12/2026;
 * 'admin' minúsculo) não vê nada no servidor (`canUserAccessTicket`/`buildAllowedScope`), e
 * contá-lo escondia o aviso "só o Admin vê" de uma sede que, de fato, ninguém mais vê.
 */
const sedes = [{ id: 'dl', code: 'DL', name: 'Dom Luís', regionId: 'ald', active: true }];
const regioes = [{ id: 'ald', code: 'ALD', name: 'Aldeota', active: true }];

describe('pessoasQueContam', () => {
  it.each(['Diretor', 'admin', 'Supervisor', '', undefined])('papel %j não conta', role => {
    expect(pessoasQueContam([{ role, regionIds: ['ald'], siteIds: [] }])).toEqual([]);
  });

  it('Gestor e Usuario ativos contam; Admin e inativo não', () => {
    const p = [
      { name: 'G', role: 'Gestor', regionIds: ['ald'] },
      { name: 'U', role: 'Usuario', siteIds: ['dl'] },
      { name: 'A', role: 'Admin' },
      { name: 'I', role: 'Gestor', status: 'Inativo', regionIds: ['ald'] },
    ];
    expect(pessoasQueContam(p).map(x => x.name)).toEqual(['G', 'U']);
  });

  it('sede que só um Diretor "vê" continua marcada como "só o Admin vê"', () => {
    expect(soAdminVeSede([{ role: 'Diretor', regionIds: ['ald'], siteIds: [] }], sedes[0], regioes as never, sedes as never)).toBe(true);
  });
});
