import type { AuditLogEntry } from '../../services/auditLogsApi';
import { formatDateTimeSafe } from '../../utils/date';

/**
 * O QUE A AUDITORIA DIZ DE CADA REGISTRO (veio do `AuditLogsView`, que virou a aba
 * Auditoria de Configurações na F3.8). Os textos e as categorias são os mesmos; os
 * filtros de OS e de categoria passaram a aceitar mais de uma escolha.
 */

const ENTITY_LABELS: Record<string, string> = {
  regions: 'Regiões',
  sites: 'Sedes',
  users: 'Usuários',
  user: 'Usuário',
  ticket: 'OS',
  tickets: 'OS',
  settings: 'Configurações',
  catalog: 'Catálogo',
  notifications: 'Notificações',
  procurement: 'Financeiro e execução',
  finance: 'Financeiro',
  email: 'E-mail',
  'firestore.legacy': 'Legado do Firestore',
};

const ACTION_LABELS: Record<string, string> = {
  'catalog.delete': 'Exclusão de item do catálogo',
  'catalog.upsert': 'Atualização de item do catálogo',
  'users.create': 'Criação de usuário',
  'users.update': 'Atualização de usuário',
  'users.delete': 'Exclusão de usuário',
  'tickets.create': 'Criação de OS',
  'tickets.update': 'Atualização de OS',
  'tickets.delete': 'Exclusão de OS',
  'tickets.status.change': 'Mudança de status da OS',
  'settings.update': 'Atualização de configurações',
  'procurement.quotes.save': 'Atualização de cotações',
  'procurement.contract.save': 'Atualização de contrato',
  'procurement.payment.save': 'Atualização de lançamento',
  'procurement.measurement.save': 'Registro de medição',
  'procurement.update': 'Atualização de orçamento/contrato',
  'approval.approveSolution': 'Aprovação da solução técnica',
  'approval.rejectSolution': 'Reprovação da solução técnica',
  'approval.approveBudget': 'Aprovação de orçamento/aditivo',
  'approval.rejectBudget': 'Reprovação de orçamento/aditivo',
  'approval.approveContract': 'Aprovação de contrato',
  'approval.rejectContract': 'Reprovação de contrato',
  'finance.recordMeasurement': 'Registro de medição e lançamento',
  'finance.settlePayment': 'Confirmação de pagamento',
  'notifications.dismiss': 'Notificação dispensada',
};

export type CategoriaDaAuditoria = 'status' | 'financeiro' | 'aprovacao' | 'cadastro' | 'exclusao' | 'configuracao' | 'outros';

export const ROTULO_DA_CATEGORIA: Record<CategoriaDaAuditoria, string> = {
  status: 'Status',
  financeiro: 'Financeiro',
  aprovacao: 'Aprovação',
  cadastro: 'Cadastro',
  exclusao: 'Exclusão',
  configuracao: 'Configuração',
  outros: 'Outros',
};

export function ator(actor: string) {
  const value = String(actor || '').trim();
  if (!value) return 'Sistema';
  if (/^admin\b/i.test(value) || /@serv3\.local$/i.test(value)) return 'Administrador Serv3';
  const match = value.match(/^(.+?)\s*<(.+?)>$/);
  if (match) return match[1].trim();
  return value;
}

export const rotuloDaEntidade = (entity: string) => ENTITY_LABELS[entity] || entity;
export const rotuloDaAcao = (action: string) => ACTION_LABELS[action] || action;

export function categoriaDe(log: AuditLogEntry): CategoriaDaAuditoria {
  const action = log.action || '';
  if (action.includes('delete')) return 'exclusao';
  if (action === 'tickets.status.change' || action === 'tickets.update') return 'status';
  if (action.startsWith('procurement.payment') || action.startsWith('procurement.measurement')) return 'financeiro';
  if (action.startsWith('finance.')) return 'financeiro';
  if (action.startsWith('approval.')) return 'aprovacao';
  if (action.startsWith('procurement.quotes') || action.startsWith('procurement.contract')) return 'aprovacao';
  if (action.startsWith('users.') || action.startsWith('catalog.')) return 'cadastro';
  if (action.startsWith('settings.') || action.startsWith('notifications.')) return 'configuracao';
  return 'outros';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nomeDoObjeto(log: AuditLogEntry) {
  const source = (isRecord(log.after) ? log.after : null) || (isRecord(log.before) ? log.before : null);
  const name = source?.name;
  if (typeof name === 'string' && name.trim()) return name;
  return log.entityId || '';
}

function dataDoTimestamp(value: Record<string, unknown>) {
  const seconds = typeof value._seconds === 'number' ? value._seconds : typeof value.seconds === 'number' ? value.seconds : null;
  const nanos = typeof value._nanoseconds === 'number' ? value._nanoseconds : typeof value.nanoseconds === 'number' ? value.nanoseconds : 0;
  if (seconds == null) return null;
  return new Date(seconds * 1000 + Math.floor(nanos / 1_000_000));
}

export function referenciaDaOs(log: AuditLogEntry) {
  for (const value of [log.entityId, nomeDoObjeto(log)]) {
    const match = String(value || '').trim().match(/OS-\d{4,}/i);
    if (match) return match[0].toUpperCase();
  }
  const before = isRecord(log.before) ? log.before : null;
  const after = isRecord(log.after) ? log.after : null;
  const sourceId = typeof after?.id === 'string' ? after.id : typeof before?.id === 'string' ? before.id : null;
  if (sourceId?.match(/^OS-\d+/i)) return sourceId.toUpperCase();
  return null;
}

export function resumo(log: AuditLogEntry) {
  const after = isRecord(log.after) ? log.after : null;
  const before = isRecord(log.before) ? log.before : null;
  const classification = after && isRecord(after.classification) ? after.classification : before && isRecord(before.classification) ? before.classification : null;
  const measurement = after && isRecord(after.measurement) ? after.measurement : null;
  const payment = after && isRecord(after.payment) ? after.payment : null;
  const contract = after && isRecord(after.contract) ? after.contract : null;
  const source = measurement || payment || contract || after || before;

  const service = classification?.serviceCatalogName || classification?.macroServiceName || null;
  const region = classification?.regionName || null;
  const site = classification?.siteName || null;
  const subject = typeof after?.subject === 'string' ? after.subject : typeof before?.subject === 'string' ? before.subject : null;

  switch (log.action) {
    case 'procurement.measurement.save': {
      const label = typeof source?.label === 'string' ? source.label : 'Medição registrada';
      const progress = source?.progressPercent != null ? `${source.progressPercent}%` : null;
      return [label, progress ? `andamento em ${progress}` : null, service ? `serviço: ${service}` : null].filter(Boolean).join(' · ');
    }
    case 'procurement.payment.save': {
      const label = typeof source?.label === 'string' ? source.label : 'Lançamento atualizado';
      const status = typeof source?.status === 'string' ? source.status : null;
      return [label, status ? `status: ${status}` : null, service ? `serviço: ${service}` : null].filter(Boolean).join(' · ');
    }
    case 'tickets.status.change': {
      const previousStatus = typeof before?.status === 'string' ? before.status : null;
      const nextStatus = typeof after?.status === 'string' ? after.status : null;
      // Era " ? " entre as duas etapas: a seta tinha virado interrogação num salvamento antigo.
      return [subject, previousStatus && nextStatus ? `${previousStatus} → ${nextStatus}` : nextStatus].filter(Boolean).join(' · ');
    }
    case 'tickets.create':
    case 'tickets.update':
    case 'tickets.delete':
      return [subject, region, site].filter(Boolean).join(' · ');
    case 'catalog.delete':
      return `${rotuloDaEntidade(log.entity)} removido(a): ${nomeDoObjeto(log) || log.entityId || 'item sem nome'}`;
    case 'catalog.upsert':
      return `${rotuloDaEntidade(log.entity)} salvo(a): ${nomeDoObjeto(log) || log.entityId || 'item sem nome'}`;
    case 'users.create':
    case 'users.update':
    case 'users.delete':
      return nomeDoObjeto(log) || log.entityId || 'Usuário';
    default: {
      const label = nomeDoObjeto(log);
      const created = after && isRecord(after.createdAt) ? dataDoTimestamp(after.createdAt) : null;
      return [label, created ? formatDateTimeSafe(created) : null].filter(Boolean).join(' · ');
    }
  }
}

/**
 * O recorte da lista. Lista vazia é "todas" (a convenção do `FiltroMultiplo`): ninguém
 * marcou nada ainda não pode ser uma tela vazia.
 */
export function filtrarAuditoria(
  logs: AuditLogEntry[],
  { busca, oss, categorias }: { busca: string; oss: string[]; categorias: CategoriaDaAuditoria[] }
) {
  const termo = busca.trim().toLowerCase();
  return logs.filter(log => {
    const os = referenciaDaOs(log);
    const categoria = categoriaDe(log);
    if (oss.length && (!os || !oss.includes(os))) return false;
    if (categorias.length && !categorias.includes(categoria)) return false;
    if (!termo) return true;
    return [
      os || '',
      ROTULO_DA_CATEGORIA[categoria],
      rotuloDaEntidade(log.entity),
      rotuloDaAcao(log.action),
      ator(log.actor),
      nomeDoObjeto(log),
      log.entityId || '',
      resumo(log),
    ]
      .join(' ')
      .toLowerCase()
      .includes(termo);
  });
}
