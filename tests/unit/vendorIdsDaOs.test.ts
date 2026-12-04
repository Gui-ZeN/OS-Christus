import { describe, expect, it } from 'vitest';
import { normalizeTicketForStorage, serializeTicketForApi } from '../../api/_lib/tickets.js';
import { canUserAccessTicket } from '../../api/_lib/ticketAccess.js';
import { projetarOsParaPapel } from '../../api/_lib/projecaoDaOs.js';
import { HttpError } from '../../api/_lib/http.js';

/**
 * OS → TERCEIROS ESCOLHIDOS (`vendorIds`, 12/2026).
 *
 * Antes a OS só se ligava ao terceiro pelo e-mail em `assignedEmail`, e terceiro sem
 * e-mail perdia o vínculo ao reabrir a OS. O contrato:
 *   - campo AUSENTE = OS antiga (vale o e-mail exato de `assignedEmail`);
 *   - `[]` = sem terceiro;
 *   - lista = ids da coleção `vendors`, no mesmo formato da edição do cadastro.
 * Formato inválido é recusado com 400, não "consertado": a tela nova está sendo escrita
 * contra este contrato, e adivinhar o que uma string solta queria dizer esconderia o
 * defeito dela.
 */

const SEDES = [{ id: 'sede-dl', code: 'DL', name: 'Dom Luís', regionId: 'reg-aldeota' }];
const REGIOES = [{ id: 'reg-aldeota', code: 'ALD', name: 'Aldeota' }];

function recusa(valor: unknown) {
  try {
    normalizeTicketForStorage({ vendorIds: valor });
  } catch (error) {
    return error;
  }
  return null;
}

describe('normalizeTicketForStorage — vendorIds', () => {
  it('guarda a lista como veio', () => {
    expect(normalizeTicketForStorage({ vendorIds: ['gesso-silva', 'reforma-2'] }).vendorIds)
      .toEqual(['gesso-silva', 'reforma-2']);
  });

  it('[] continua [] (sem terceiro), não some', () => {
    expect(normalizeTicketForStorage({ vendorIds: [] }).vendorIds).toEqual([]);
  });

  it('ausente continua ausente (OS antiga)', () => {
    expect(normalizeTicketForStorage({ priority: 'Alta' })).not.toHaveProperty('vendorIds');
  });

  it('repetição cai, na ordem da primeira ocorrência', () => {
    expect(normalizeTicketForStorage({ vendorIds: ['b', 'a', 'b', 'a'] }).vendorIds).toEqual(['b', 'a']);
  });

  it('aceita até 20 ids e id de 120 caracteres', () => {
    const vinte = Array.from({ length: 20 }, (_, i) => `terceiro-${i}`);
    expect(normalizeTicketForStorage({ vendorIds: vinte }).vendorIds).toHaveLength(20);
    expect(normalizeTicketForStorage({ vendorIds: ['a'.repeat(120)] }).vendorIds).toEqual(['a'.repeat(120)]);
  });

  it.each([
    ['string solta', 'gesso-silva'],
    ['objeto', { 0: 'gesso-silva' }],
    ['número', 5],
    ['null', null],
    ['booleano', true],
    ['item número', [5]],
    ['item objeto', [{ id: 'gesso-silva' }]],
    ['nome em vez de id', ['Gesso Silva']],
    ['maiúscula', ['Gesso-silva']],
    ['barra (caminho)', ['a/sub']],
    ['ponto-ponto', ['..']],
    ['vazio', ['']],
    ['espaço em volta', [' gesso-silva']],
    ['121 caracteres', ['a'.repeat(121)]],
    ['21 ids', Array.from({ length: 21 }, (_, i) => `t-${i}`)],
  ])('recusa %s com 400 "vendorIds inválido."', (_nome, valor) => {
    const erro = recusa(valor);
    expect(erro).toBeInstanceOf(HttpError);
    expect((erro as HttpError).statusCode).toBe(400);
    expect((erro as HttpError).message).toBe('vendorIds inválido.');
  });
});

describe('serializeTicketForApi — vendorIds', () => {
  it('a OS sai com a lista', () => {
    expect(serializeTicketForApi({ id: 'OS-1', vendorIds: ['gesso-silva'] }).vendorIds).toEqual(['gesso-silva']);
  });

  it('OS antiga continua sem o campo (o front distingue ausente de [])', () => {
    expect(serializeTicketForApi({ id: 'OS-1' })).not.toHaveProperty('vendorIds');
    expect(serializeTicketForApi({ id: 'OS-1', vendorIds: [] }).vendorIds).toEqual([]);
  });
});

describe('vendorIds NÃO é campo de acesso', () => {
  // A OS está em Dom Luís; ninguém abaixo tem escopo nela. O id e o e-mail de cada
  // pessoa estão em `vendorIds`: se o campo virasse acesso, algum destes abriria.
  const fora = (user: Record<string, unknown>) => ({
    siteId: 'sede-fora',
    regionId: 'reg-fora',
    vendorIds: [user.id, String(user.email)],
    assignedEmail: user.email,
  });

  it.each([
    { id: 'usuario-1', email: 'u@x.teste', role: 'Usuario', siteIds: ['sede-dl'], regionIds: [] },
    { id: 'diretor-1', email: 'd@x.teste', role: 'Diretor', siteIds: ['sede-dl'], regionIds: [] },
    { id: 'gestor-1', email: 'g@x.teste', role: 'Gestor', siteIds: [], regionIds: ['reg-aldeota'] },
    // Sem escopo nenhum: fail-closed continua fail-closed com o id dele na OS.
    { id: 'usuario-2', email: 'u2@x.teste', role: 'Usuario', siteIds: [], regionIds: [] },
  ])('$role com o próprio id em vendorIds não vê OS fora do escopo', user => {
    expect(canUserAccessTicket(user, fora(user), REGIOES, SEDES)).toBe(false);
  });

  it('e dentro do escopo vê, com ou sem vendorIds (o campo não tira acesso)', () => {
    const user = { id: 'usuario-1', role: 'Usuario', siteIds: ['sede-dl'], regionIds: [] };
    expect(canUserAccessTicket(user, { siteId: 'sede-dl', vendorIds: [] }, REGIOES, SEDES)).toBe(true);
    expect(canUserAccessTicket(user, { siteId: 'sede-dl', vendorIds: ['outro'] }, REGIOES, SEDES)).toBe(true);
  });
});

describe('projeção por papel — mesmo critério de assignedEmail', () => {
  it.each(['Admin', 'Gestor', 'Diretor'])('%s recebe vendorIds e assignedEmail', role => {
    const os = projetarOsParaPapel({ id: 'OS-1', assignedEmail: 'a@x.teste', vendorIds: ['gesso-silva'] }, { role });
    expect(os.vendorIds).toEqual(['gesso-silva']);
    expect(os.assignedEmail).toBe('a@x.teste');
  });

  // 03/12/2026: quem não é da equipe recebe a OS por lista de permitidos
  // (`projecaoDaOs.js`), e terceiro/pessoa interna não está nela (parecer do `seguranca`).
  it('Usuario não recebe nenhum dos dois — o mesmo critério, agora do lado de fora', () => {
    const os = projetarOsParaPapel({ id: 'OS-1', assignedEmail: 'a@x.teste', vendorIds: ['gesso-silva'] }, { role: 'Usuario' });
    expect(os).not.toHaveProperty('vendorIds');
    expect(os).not.toHaveProperty('assignedEmail');
  });
});
