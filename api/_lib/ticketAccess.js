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

/**
 * As marcas de um cadastro (`siteIds`, `regionIds`, `regioesInteiras`) resolvidas contra o
 * catálogo COMPLETO (ativos e inativos: desativar não muda acesso, A8). Cada marca casa por
 * id, código ou nome, normalizados; marca em branco não conta. `naoResolvidas` são as que
 * não casaram com nada (grafia velha, item apagado) — `api/users.js` recusa gravá-las (A11).
 */
function resolverMarcas(valores, itens) {
  const ids = [];
  const naoResolvidas = [];
  for (const valor of Array.isArray(valores) ? valores : []) {
    const chave = normalizeKey(valor);
    if (!chave) continue;
    const achados = itens.filter(item => [item.id, item.code, item.name].map(normalizeKey).includes(chave));
    if (achados.length === 0) naoResolvidas.push(valor);
    else ids.push(...achados.map(item => item.id));
  }
  return { ids: uniqueValues(ids), naoResolvidas };
}

/**
 * ⚠️ SEDES COM O MESMO CÓDIGO SÃO UM LUGAR SÓ (decisão do dono, 15/12/2026: "BN é os 2 em
 * um lugar só"). A BN existe duas vezes no catálogo — `bn` no Colégio e `bn-uni` na
 * Universidade, as duas com o código BN — e é território COMPARTILHADO: quem tem uma vê as
 * OS das duas e é avisado das duas (OS nova, resumo de visitas, alerta de falta).
 *
 * O conjunto de sedes de uma pessoa é fechado por código. Sem isto as duas metades da regra
 * divergiam (`seguranca`, 15/12): com `siteIds: ['bn-uni']`, `allowedSiteIds` não tinha `bn`,
 * mas a OS `{ siteId: 'bn' }` abria, porque o id `bn` casa a `bn-uni` pelo código.
 */
function fecharPorCodigo(siteIds, sites) {
  const codigos = new Set(
    sites.filter(site => siteIds.includes(site.id)).map(site => normalizeKey(site.code)).filter(Boolean)
  );
  if (codigos.size === 0) return uniqueValues(siteIds);
  return uniqueValues([...siteIds, ...sites.filter(site => codigos.has(normalizeKey(site.code))).map(site => site.id)]);
}

/**
 * A região da OS. ⚠️ A SEDE VALE (A5, decisão do dono, 15/12/2026): se a sede da OS está
 * no catálogo, a região é a da sede — o `regionId`/`region` gravado na OS é ignorado. Antes
 * os dois somavam, e uma OS com sede de UNI e `regionId` de ALD abria para as duas regiões.
 * Sede fora do catálogo (ainda não carregada, apagada) ou sede sem região: vale a região
 * escrita na OS, como antes.
 */
function resolveTicketRegionIds(ticket, regions, sites) {
  const sitesDaOs = resolveTicketSiteIds(ticket, sites).map(siteId => sites.find(site => site.id === siteId)).filter(Boolean);
  const regioesDaSede = uniqueValues(sitesDaOs.map(site => site?.regionId));
  if (regioesDaSede.length > 0) return regioesDaSede;

  const rawValues = [ticket?.regionId, ticket?.region].map(value => normalizeKey(value)).filter(Boolean);
  const matches = regions
    .filter(region => rawValues.some(value => [region.id, region.code, region.name].map(normalizeKey).includes(value)))
    .map(region => region.id);

  if (ticket?.regionId && !matches.includes(ticket.regionId)) {
    matches.push(ticket.regionId);
  }

  return matches;
}

/**
 * QUEM VÊ UMA OS. Não reimplementa o território: consome `buildAllowedScope` (A3).
 *
 * - a sede da OS está nas sedes do escopo → vê;
 * - senão, só a região INTEIRA abre pela região da OS — inclusive OS sem sede (A4). Região
 *   parcial (só por sedes marcadas) nunca abre OS pela região.
 */
function canUserAccessTicket(user, ticket, regions, sites) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  // ⚠️ Papel fora de Gestor/Usuario não cai no território (04/12/2026): antes, papel
  // desconhecido era tratado como Usuario aqui. A guarda de `resolveAuthenticatedUser`
  // já recusa; esta é a 2ª camada, para quem chamar a regra com um usuário de outra fonte.
  if (user.role !== 'Gestor' && user.role !== 'Usuario') return false;

  const { allowedSiteIds, fullRegionIds } = buildAllowedScope(user, regions, sites);
  if (resolveTicketSiteIds(ticket, sites).some(siteId => allowedSiteIds.includes(siteId))) return true;
  if (fullRegionIds.length === 0) return false;
  return resolveTicketRegionIds(ticket, regions, sites).some(regionId => fullRegionIds.includes(regionId));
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
 * O TERRITÓRIO DE UMA PESSOA — a regra única (F3.8, adendo A do contrato).
 *
 * Devolve `allowedSiteIds` (as sedes que ela vê), `fullRegionIds` (as regiões que ela tem
 * INTEIRAS: abrem também OS sem sede e sedes criadas depois) e `explicitSiteIds` (as sedes
 * marcadas no cadastro que casam com o catálogo). `canUserAccessTicket`, a lista, o delta,
 * as sedes da fila (`sedesPermitidasPara`), o `sedesDoEscopo` do catálogo e os avisos
 * (`notifyScopedManagersNewInboundTicket`, `cobreASede`, `donoDoAlertaDeFalta`) saem daqui.
 *
 * - `regioesInteiras` (array) é a intenção EXPLÍCITA (A2): região do cadastro que está nela
 *   vale inteira; fora dela, só as sedes marcadas. Vale só o que também está em `regionIds`.
 * - `regioesInteiras` ausente (ou null) = a regra de antes, para ninguém mudar de visão no
 *   deploy: sem sede marcada, todas as regiões do cadastro inteiras; com QUALQUER sede
 *   marcada, nenhuma inteira — só as sedes.
 * - sede marcada vale mesmo fora das regiões do cadastro.
 *
 * ⚠️ NADA SE EXPANDE POR INFERÊNCIA (A1). Sede marcada que não casa com o catálogo
 * (`['sede-inexistente']`) não vira "região sem sede marcada" — no legado, qualquer marca
 * já tira a região inteira, e as que casam continuam valendo. Era esta a armadilha que o
 * ramo "repetido" da versão anterior fechava: com a sede errada, a expressão caía no ramo
 * da região e o cadastro errado virava acesso amplo.
 *
 * ⚠️ TIPO ERRADO FECHA (B12). `siteIds: 'sede-dl'` (texto) era lido como "sem sede" e dava
 * a região inteira. Qualquer um dos três campos presente com tipo que não é lista → nada.
 *
 * Papel: Admin = tudo; fora de Gestor/Usuario = nada (o mesmo de `canUserAccessTicket`).
 */
const ESCOPO_VAZIO = Object.freeze({ hasExplicitSiteScope: false, allowedSiteIds: [], fullRegionIds: [], explicitSiteIds: [] });
const listaOuAusente = valor => valor === undefined || valor === null || Array.isArray(valor);

function buildAllowedScope(user, regions, sites) {
  if (!user) return { ...ESCOPO_VAZIO };
  if (user.role === 'Admin') {
    return {
      hasExplicitSiteScope: false,
      allowedSiteIds: uniqueValues(sites.map(site => site.id)),
      fullRegionIds: uniqueValues(regions.map(region => region.id)),
      explicitSiteIds: [],
    };
  }
  if (user.role !== 'Gestor' && user.role !== 'Usuario') return { ...ESCOPO_VAZIO };
  if (![user.siteIds, user.regionIds, user.regioesInteiras].every(listaOuAusente)) return { ...ESCOPO_VAZIO };

  const hasExplicitSiteScope = (user.siteIds || []).some(value => String(value || '').trim());
  const explicitSiteIds = fecharPorCodigo(resolverMarcas(user.siteIds, sites).ids, sites);
  const regioesDoCadastro = resolverMarcas(user.regionIds, regions).ids;

  let fullRegionIds;
  if (Array.isArray(user.regioesInteiras)) {
    const inteiras = resolverMarcas(user.regioesInteiras, regions).ids;
    fullRegionIds = regioesDoCadastro.filter(regionId => inteiras.includes(regionId));
  } else {
    fullRegionIds = hasExplicitSiteScope ? [] : regioesDoCadastro;
  }

  const allowedSiteIds = fecharPorCodigo([
    ...explicitSiteIds,
    ...sites.filter(site => fullRegionIds.includes(site.regionId)).map(site => site.id),
  ], sites);

  return { hasExplicitSiteScope, allowedSiteIds, fullRegionIds, explicitSiteIds };
}

/**
 * A LISTA COMPLETA: a coleção inteira, filtrada pela MESMA regra que abre uma OS e
 * que filtra o delta (`readTicketsChangedSince`).
 *
 * ⚠️ NÃO VOLTE A BUSCAR POR ESCOPO NO FIRESTORE (04/12/2026). Até aqui a lista
 * consultava `sede in [...]`, `region in [...]` e o e-mail do diretor (array-contains)
 * com valores NORMALIZADOS do catálogo ('pql3'), e o Firestore compara exato: a OS
 * que guarda 'PQL3' — o código que `api/mail.js` grava — nunca casava. A regra
 * normaliza e libera, então o delta trazia a OS e a lista não: aparecia no painel
 * depois de mexida e sumia na reconciliação. Medido no emulador: Gestor, Diretor
 * territorial e Diretor designado (papel aposentado em 04/12/2026) perdiam OS
 * (`tests/integration/lista-e-delta.mjs`).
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
  canUserAccessTicket,
  // Usado pela fila de triagem (api/mail.js) e testado contra `canUserAccessTicket`.
  buildAllowedScope,
  // `api/users.js` resolve o cadastro para ids e recusa o que não casa (A11).
  resolverMarcas,
  fecharPorCodigo,
  readTerritoryCatalog,
  readAccessibleTickets,
  readTicketsChangedSince,
};
