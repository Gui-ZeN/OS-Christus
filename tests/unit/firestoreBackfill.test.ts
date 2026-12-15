import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/_lib/auditLogs.js', () => ({ writeAuditLog: vi.fn(async () => {}) }));
const { runFirestoreLegacyBackfill } = await import('../../api/_lib/firestoreBackfill.js');

/**
 * O BACKFILL LEGADO NÃO "CONSERTA" TERRITÓRIO DE TIPO ERRADO (F3.8, `seguranca`, baixa).
 * Ele convertia `siteIds: 'sede-dl'` (texto) em `[]` — e `[]` é "sem sede marcada", que no
 * legado dá a região inteira. A regra fecha tudo para tipo errado; o backfill não pode
 * transformar o cadastro fechado em acesso amplo. Agora ele pula o cadastro.
 */
function fakeDb(users) {
  const gravados = new Map();
  const vazio = { docs: [] };
  const colecao = nome => ({
    get: async () =>
      nome === 'users'
        ? { docs: Object.entries(users).map(([id, data]) => ({ id, data: () => data, ref: { set: async (v: unknown) => gravados.set(id, v) } })) }
        : vazio,
  });
  return {
    gravados,
    collection: (nome: string) => ({
      ...colecao(nome),
      doc: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ exists: false }) }) }) }),
    }),
  };
}

describe('backfill legado × território', () => {
  it('cadastro com siteIds/regionIds/regioesInteiras de tipo errado é PULADO, não vira []', async () => {
    const db = fakeDb({
      texto: { role: 'Gestor', regionIds: ['reg-aldeota'], siteIds: 'sede-dl' },
      objeto: { role: 'Gestor', regionIds: { 0: 'reg-aldeota' }, siteIds: [] },
      inteiras: { role: 'Gestor', regionIds: ['reg-aldeota'], siteIds: [], regioesInteiras: 'reg-aldeota' },
    });
    await runFirestoreLegacyBackfill(db as never);
    expect([...db.gravados.keys()]).toEqual([]);
  });

  it('o cadastro de tipo certo continua sendo normalizado (controle)', async () => {
    const db = fakeDb({ ok: { role: 'Financeiro', regionIds: [' reg-aldeota '], siteIds: [] } });
    await runFirestoreLegacyBackfill(db as never);
    expect(db.gravados.get('ok')).toMatchObject({ role: 'Admin', regionIds: ['reg-aldeota'], siteIds: [] });
  });
});
