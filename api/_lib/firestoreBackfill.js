import { toDateOrNull } from './dates.js';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { writeAuditLog } from './auditLogs.js';
import { normalizeKey } from './text.js';

const LEGACY_ROLE_MAP = {
  'Gestor de OS': 'Usuario',
  Financeiro: 'Admin',
  'Aprovador Contratos': 'Usuario',
  'Técnico (Interno)': 'Usuario',
  Terceirizado: 'Usuario',
};

function normalizeSla(data) {
  const allowedPriorities = ['Urgente', 'Alta', 'Trivial'];

  if (Array.isArray(data?.rules)) {
    const normalizedRules = data.rules
      .map(rule => ({
        priority: String(rule?.priority || '').trim(),
        prazo: String(rule?.prazo || '').trim() || 'Sem medição de tempo',
      }))
      .filter(rule => allowedPriorities.includes(rule.priority));
    const byPriority = new Map(normalizedRules.map(rule => [rule.priority, rule]));
    return {
      rules: allowedPriorities.map(priority => byPriority.get(priority) || ({ priority, prazo: 'Sem medição de tempo' })),
    };
  }

  if (data && typeof data === 'object') {
    return {
      rules: [
        { priority: 'Urgente', prazo: 'Sem medição de tempo' },
        { priority: 'Alta', prazo: 'Sem medição de tempo' },
        { priority: 'Trivial', prazo: 'Sem medição de tempo' },
      ],
    };
  }

  return {
    rules: [
      { priority: 'Urgente', prazo: 'Sem medição de tempo' },
      { priority: 'Alta', prazo: 'Sem medição de tempo' },
      { priority: 'Trivial', prazo: 'Sem medição de tempo' },
    ],
  };
}

function resolveSiteId(ticket, sites) {
  const raw = [ticket.siteId, ticket.sede].map(normalizeKey).filter(Boolean);
  const site = sites.find(entry =>
    raw.some(value => [entry.id, entry.code, entry.name].map(normalizeKey).includes(value))
  );
  return site?.id || null;
}

function resolveRegionId(ticket, regions, sites) {
  const raw = [ticket.regionId, ticket.region].map(normalizeKey).filter(Boolean);
  const directMatch = regions.find(region =>
    raw.some(value => [region.id, region.code, region.name].map(normalizeKey).includes(value))
  );
  if (directMatch) return directMatch.id;

  const siteId = resolveSiteId(ticket, sites);
  if (!siteId) return null;
  return sites.find(site => site.id === siteId)?.regionId || null;
}

function resolveSite(ticket, sites) {
  const siteId = resolveSiteId(ticket, sites);
  return sites.find(site => site.id === siteId) || null;
}

function resolveRegion(ticket, regions, sites) {
  const regionId = resolveRegionId(ticket, regions, sites);
  return regions.find(region => region.id === regionId) || null;
}

export async function runFirestoreLegacyBackfill(db, actor = 'sistema') {
  const [regionsSnap, sitesSnap, usersSnap, ticketsSnap, notificationsSnap, slaSnap] = await Promise.all([
    db.collection('regions').get(),
    db.collection('sites').get(),
    db.collection('users').get(),
    db.collection('tickets').get(),
    db.collection('notifications').get(),
    db.collection('settings').doc('sla').collection('items').doc('default').get(),
  ]);

  const regions = regionsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  const sites = sitesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  let updatedUsers = 0;
  let updatedTickets = 0;
  let updatedNotifications = 0;
  let updatedSla = 0;

  for (const doc of usersSnap.docs) {
    const data = doc.data();
    // ⚠️ TERRITÓRIO DE TIPO ERRADO FICA COMO ESTÁ (F3.8, `seguranca`). Converter
    // `siteIds: 'sede-dl'` (texto) em `[]` transformava o cadastro que a regra fecha
    // (`buildAllowedScope`: tipo errado = nada) em "sem sede marcada" — a região inteira.
    // O cadastro é pulado e quem corrige é o Admin, pela tela.
    const campos = [data.regionIds, data.siteIds, data.regioesInteiras];
    if (!campos.every(valor => valor === undefined || valor === null || Array.isArray(valor))) continue;
    const nextRole = LEGACY_ROLE_MAP[data.role] || data.role;
    const nextRegionIds = Array.isArray(data.regionIds) ? data.regionIds.map(value => String(value || '').trim()).filter(Boolean) : [];
    const nextSiteIds = Array.isArray(data.siteIds) ? data.siteIds.map(value => String(value || '').trim()).filter(Boolean) : [];

    const changed =
      nextRole !== data.role ||
      JSON.stringify(nextRegionIds) !== JSON.stringify(data.regionIds || []) ||
      JSON.stringify(nextSiteIds) !== JSON.stringify(data.siteIds || []);

    if (!changed) continue;

    await doc.ref.set(
      {
        role: nextRole,
        regionIds: nextRegionIds,
        siteIds: nextSiteIds,
        updatedAt: new Date(),
      },
      { merge: true }
    );
    updatedUsers += 1;
  }

  for (const doc of ticketsSnap.docs) {
    const data = doc.data();
    const site = resolveSite(data, sites);
    const region = resolveRegion(data, regions, sites);
    const siteId = site?.id || null;
    const regionId = region?.id || null;
    const patch = {};

    if (siteId && data.siteId !== siteId) patch.siteId = siteId;
    if (regionId && data.regionId !== regionId) patch.regionId = regionId;
    if (site?.code && data.sede !== site.code) patch.sede = site.code;
    if (region?.name && data.region !== region.name) patch.region = region.name;

    if (Object.keys(patch).length === 0) continue;

    await doc.ref.set({ ...patch, updatedAt: new Date() }, { merge: true });
    updatedTickets += 1;
  }

  for (const doc of notificationsSnap.docs) {
    const data = doc.data();
    const time = toDateOrNull(data.time) || toDateOrNull(data.createdAt);
    if (!time) continue;

    const changed = !(data.time instanceof Timestamp) && !(data.time?.toDate instanceof Function);
    if (!changed) continue;

    await doc.ref.set({ time, updatedAt: new Date() }, { merge: true });
    updatedNotifications += 1;
  }

  if (slaSnap.exists) {
    const data = slaSnap.data();
    if (!Array.isArray(data?.rules)) {
      await slaSnap.ref.set(
        {
          ...normalizeSla(data),
          migratedAt: FieldValue.serverTimestamp(),
          updatedAt: new Date(),
        },
        { merge: true }
      );
      updatedSla += 1;
    }
  }

  const result = {
    updatedUsers,
    updatedTickets,
    updatedNotifications,
    updatedSla,
  };

  await writeAuditLog({
    actor,
    action: 'firestore.backfill_legacy',
    entity: 'firestore',
    entityId: 'legacy',
    before: null,
    after: result,
    metadata: {
      executedAt: new Date().toISOString(),
    },
  });

  return result;
}

