import { normalizeKey } from './text.js';
import { getCachedRegions, getCachedSites } from './refCache.js';

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

function resolveTicketSiteIds(ticket, sites) {
  const rawValues = [ticket?.siteId, ticket?.sede].map(value => normalizeKey(value)).filter(Boolean);
  const matches = sites
    .filter(site => rawValues.some(value => [site.id, site.code, site.name].map(normalizeKey).includes(value)))
    .map(site => site.id);

  if (ticket?.siteId && !matches.includes(ticket.siteId)) {
    matches.push(ticket.siteId);
  }

  return matches;
}

function resolveUserSiteIds(user, sites) {
  const rawValues = Array.isArray(user?.siteIds) ? uniqueValues(user.siteIds) : [];
  if (rawValues.length === 0) return [];
  const normalizedValues = rawValues.map(normalizeKey).filter(Boolean);
  return uniqueValues(
    sites
      .filter(site =>
        normalizedValues.some(value => [site.id, site.code, site.name].map(normalizeKey).includes(value))
      )
      .map(site => site.id)
  );
}

function resolveUserRegionIds(user, regions) {
  const rawValues = Array.isArray(user?.regionIds) ? uniqueValues(user.regionIds) : [];
  if (rawValues.length === 0) return [];
  const normalizedValues = rawValues.map(normalizeKey).filter(Boolean);
  return uniqueValues(
    regions
      .filter(region =>
        normalizedValues.some(value => [region.id, region.code, region.name].map(normalizeKey).includes(value))
      )
      .map(region => region.id)
  );
}

function resolveTicketRegionIds(ticket, regions, sites) {
  const rawValues = [ticket?.regionId, ticket?.region].map(value => normalizeKey(value)).filter(Boolean);
  const matches = regions
    .filter(region => rawValues.some(value => [region.id, region.code, region.name].map(normalizeKey).includes(value)))
    .map(region => region.id);

  const siteRegionIds = resolveTicketSiteIds(ticket, sites)
    .map(siteId => sites.find(site => site.id === siteId)?.regionId)
    .filter(Boolean);

  for (const regionId of siteRegionIds) {
    if (!matches.includes(regionId)) matches.push(regionId);
  }

  if (ticket?.regionId && !matches.includes(ticket.regionId)) {
    matches.push(ticket.regionId);
  }

  return matches;
}

function isDirectorAssignedToTicket(user, ticket) {
  if (user?.role !== 'Diretor') return false;
  const directorIds = Array.isArray(ticket?.directorIds)
    ? ticket.directorIds.map(value => String(value || '').trim()).filter(Boolean)
    : [];
  const directorEmails = Array.isArray(ticket?.directorEmails)
    ? ticket.directorEmails.map(value => String(value || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const userId = String(user?.id || '').trim();
  const userEmail = String(user?.email || '').trim().toLowerCase();

  return Boolean(
    (userId && directorIds.includes(userId)) ||
    (userEmail && directorEmails.includes(userEmail))
  );
}

function canUserAccessTicket(user, ticket, regions, sites) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  // Gestor é escopado por território (regionIds/siteIds), igual ao perfil Usuario:
  // cai no bloco genérico abaixo. Fail-closed se não tiver escopo vinculado.
  if (user.role === 'Diretor') {
    const directorIds = Array.isArray(ticket?.directorIds) ? ticket.directorIds.map(value => String(value || '').trim()).filter(Boolean) : [];
    const directorEmails = Array.isArray(ticket?.directorEmails)
      ? ticket.directorEmails.map(value => String(value || '').trim().toLowerCase()).filter(Boolean)
      : [];
    // OS com diretores designados: somente eles têm acesso (mesmo fora do território).
    if (directorIds.length > 0 || directorEmails.length > 0) {
      if (isDirectorAssignedToTicket(user, ticket)) return true;
      return false;
    }
    // OS sem diretor designado: cai no escopo territorial (regionIds/siteIds),
    // tratada pelo bloco genérico abaixo. Fail-closed se o diretor não tiver escopo.
  }

  const hasExplicitSiteScope = Array.isArray(user?.siteIds) && user.siteIds.some(value => String(value || '').trim());
  const siteIds = resolveUserSiteIds(user, sites);
  const regionIds = resolveUserRegionIds(user, regions);
  if (hasExplicitSiteScope && siteIds.length === 0) return false;
  if (regionIds.length === 0 && siteIds.length === 0) return false;

  const ticketSiteIds = resolveTicketSiteIds(ticket, sites);
  const ticketRegionIds = resolveTicketRegionIds(ticket, regions, sites);

  // Para perfil Usuario: se houver sedes vinculadas, restringe somente a essas sedes.
  if (siteIds.length > 0) {
    return siteIds.some(siteId => ticketSiteIds.includes(siteId));
  }
  if (regionIds.length > 0 && regionIds.some(regionId => ticketRegionIds.includes(regionId))) return true;
  return false;
}

async function readTerritoryCatalog(db) {
  // Cacheado (TTL ~60s): regions/sites mudam raramente e isto roda em todo poll
  // de notificações, PATCH de ticket e procurement. Uso é read-only (filtros),
  // então compartilhar as instâncias é seguro.
  const [regions, sites] = await Promise.all([
    getCachedRegions(db),
    getCachedSites(db),
  ]);
  return { regions, sites };
}

/**
 * AS SEDES DO TERRITÓRIO: para quais sedes a pessoa pode mandar uma mensagem da
 * fila de triagem (`sedesPermitidasPara`, em `api/mail.js`). Não decide mais quais OS
 * a lista traz — isso é `canUserAccessTicket` (ver `readAccessibleTickets`).
 *
 * Precisa concordar com `canUserAccessTicket`, que decide uma OS por vez. Se os dois
 * divergirem, a OS criada numa sede "permitida" nasce fora da vista de quem a criou.
 *
 * ⚠️ Os dois primeiros ramos de `allowedSiteIds` são iguais, e isso NÃO é
 * redundância: o primeiro cobre o caso em que a pessoa tem sede vinculada que não
 * existe no catálogo. Ali `userSiteIds` fica vazio, e sem esse ramo a expressão
 * cairia no ramo da região — um cadastro com sede errada viraria acesso à região
 * inteira em vez de acesso nenhum. Com ele, o escopo fica vazio. Fail-closed.
 */
function buildAllowedScope(user, regions, sites) {
  const hasExplicitSiteScope = Array.isArray(user?.siteIds) && user.siteIds.some(value => String(value || '').trim());
  const userSiteIds = resolveUserSiteIds(user, sites);
  const userRegionIds = resolveUserRegionIds(user, regions);

  const allowedSiteIds = hasExplicitSiteScope
    ? uniqueValues([...userSiteIds])
    : userSiteIds.length > 0
    ? uniqueValues([...userSiteIds])
    : uniqueValues([
        ...sites.filter(site => userRegionIds.includes(site.regionId)).map(site => site.id),
      ]);

  return {
    hasExplicitSiteScope,
    allowedSiteIds,
  };
}

/**
 * A LISTA COMPLETA: a coleção inteira, filtrada pela MESMA regra que abre uma OS e
 * que filtra o delta (`readTicketsChangedSince`).
 *
 * ⚠️ NÃO VOLTE A BUSCAR POR ESCOPO NO FIRESTORE (04/12/2026). Até aqui a lista
 * consultava `sede in [...]`, `region in [...]` e `directorEmails array-contains`
 * com valores NORMALIZADOS do catálogo ('pql3'), e o Firestore compara exato: a OS
 * que guarda 'PQL3' — o código que `api/mail.js` grava — nunca casava. A regra
 * normaliza e libera, então o delta trazia a OS e a lista não: aparecia no painel
 * depois de mexida e sumia na reconciliação. Medido no emulador: Gestor, Diretor
 * territorial e Diretor designado perdiam OS (`tests/integration/lista-e-delta.mjs`).
 * Uma busca por campo exato só concorda com uma regra que normaliza se toda grafia
 * possível estiver na busca, e isso não se garante.
 *
 * Custo: a carga completa de quem não é Admin lê o mesmo que a do Admin já lia
 * (~330 OS em 09/2026). Ela roda ao abrir/recarregar a página, no botão Atualizar e
 * a cada 30 min (`src/context/AppContext.tsx`); o polling de 30 s é o delta.
 */
async function readAccessibleTickets(db, user) {
  if (!user) return [];
  const snap = await db.collection('tickets').get();
  const all = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  if (user.role === 'Admin') return all;
  const territory = await readTerritoryCatalog(db);
  return all.filter(ticket => canUserAccessTicket(user, ticket, territory.regions, territory.sites));
}

// Leitura INCREMENTAL: só as OS alteradas desde `since` (updatedAt > since). O
// polling do painel usa isto no lugar de reler a coleção inteira a cada ciclo —
// em regime, quase todo poll volta com 0–2 docs. Índice de campo único em
// updatedAt já existe por padrão no Firestore (sem índice composto).
//
// Para não-Admin, filtra o escopo EM MEMÓRIA em vez de casar `in updatedAt` com
// os filtros territoriais (que exigiriam vários índices compostos): como o delta
// é minúsculo, ler o que mudou e filtrar depois custa quase nada.
async function readTicketsChangedSince(db, user, since) {
  if (!user || !since) return [];
  const snap = await db.collection('tickets').where('updatedAt', '>', since).get();
  if (snap.empty) return [];
  const changed = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  if (user.role === 'Admin') return changed;
  const territory = await readTerritoryCatalog(db);
  return changed.filter(ticket => canUserAccessTicket(user, ticket, territory.regions, territory.sites));
}

export {
  normalizeKey,
  resolveTicketSiteIds,
  resolveTicketRegionIds,
  isDirectorAssignedToTicket,
  canUserAccessTicket,
  // Usado pela fila de triagem (api/mail.js) e testado contra `canUserAccessTicket`.
  buildAllowedScope,
  readTerritoryCatalog,
  readAccessibleTickets,
  readTicketsChangedSince,
};
