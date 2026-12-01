import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Loader2, CheckCircle, Users, Activity } from 'lucide-react';
import { TICKET_STATUS, type TicketStatus } from '../constants/ticketStatus';
import { isTicketOpen } from '../constants/ticketLifecycle';
import { useApp } from '../context/AppContext';
import { fetchCatalog, type CatalogSite } from '../services/catalogApi';
import { ASPECTOS_DA_AVALIACAO, LIMITE_DO_COMENTARIO, podeAvaliar } from '../../api/_lib/avaliacao.js';
import { Estrelas } from '../components/ui/Estrelas';
import {
  fetchTrackingDetailsFromApi,
  patchTrackingTicketInApi,
  postTrackingEvaluationInApi,
  postTrackingMessageInApi,
} from '../services/ticketsApi';
import type { HistoryItem, Ticket } from '../types';
import { formatDateTimeSafe } from '../utils/date';
import { cleanForwardedMessageText, normalizeText as stripAccents, repairMojibake } from '../utils/text';
import { getTicketSiteLabel } from '../utils/ticketTerritory';

interface TrackingViewProps {
  ticketToken: string | null;
  onBack: () => void;
}

interface TimelineEntry {
  id: string;
  kind: 'status' | 'message';
  time: Date | null;
  sortMs: number;
  isCustomerMessage: boolean;
  sender: string;
  title: string;
  description: string;
  status?: TicketStatus;
}

interface StatusStage {
  id: string;
  title: string;
  description: string;
  statuses: TicketStatus[];
}

const STATUS_STAGES: StatusStage[] = [
  {
    id: 'new',
    title: 'Nova OS',
    description: 'Solicitação aberta no sistema.',
    statuses: [TICKET_STATUS.NEW],
  },
  {
    id: 'tech-opinion',
    title: 'Aguardando Parecer Técnico',
    description: 'A OS foi aceita e está aguardando parecer técnico.',
    statuses: [TICKET_STATUS.WAITING_TECH_OPINION],
  },
  {
    id: 'solution-approval',
    title: 'Aguardando Aprovação da Solução',
    description: 'A solução técnica está em aprovação da diretoria.',
    statuses: [TICKET_STATUS.WAITING_SOLUTION_APPROVAL],
  },
  {
    id: 'administrative-planning',
    title: 'Planejamento Administrativo',
    description: 'Orçamento e contrato em gestão/aprovação.',
    statuses: [
      TICKET_STATUS.WAITING_BUDGET,
      TICKET_STATUS.WAITING_BUDGET_APPROVAL,
      TICKET_STATUS.WAITING_CONTRACT_UPLOAD,
      TICKET_STATUS.WAITING_CONTRACT_APPROVAL,
    ],
  },
  {
    id: 'prelim-actions',
    title: 'Aguardando Ações Preliminares',
    description: 'Ações preliminares em andamento para início da obra.',
    statuses: [TICKET_STATUS.WAITING_PRELIM_ACTIONS],
  },
  {
    id: 'waiting-execution',
    title: 'Aguardando Execução',
    description: 'Tudo pronto, aguardando o início da execução.',
    statuses: [TICKET_STATUS.WAITING_EXECUTION],
  },
  {
    id: 'in-progress',
    title: 'Em andamento',
    description: 'Execução da obra iniciada.',
    statuses: [TICKET_STATUS.IN_PROGRESS],
  },
  {
    id: 'maintenance-approval',
    title: 'Aguardando aprovação da manutenção',
    description: 'Execução concluída, aguardando validação do solicitante.',
    statuses: [TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL],
  },
  {
    id: 'payment',
    title: 'Aguardando pagamento',
    description: 'Validação concluída. Fluxo financeiro em andamento.',
    statuses: [TICKET_STATUS.WAITING_PAYMENT],
  },
  {
    id: 'closed',
    title: 'Encerrada',
    description: 'OS encerrada.',
    statuses: [TICKET_STATUS.CLOSED],
  },
];

const CANCELED_STAGE: StatusStage = {
  id: 'canceled',
  title: 'Cancelada',
  description: 'OS cancelada.',
  statuses: [TICKET_STATUS.CANCELED],
};

const STATUS_TO_STAGE_INDEX = new Map<TicketStatus, number>();
STATUS_STAGES.forEach((stage, index) => {
  stage.statuses.forEach(status => STATUS_TO_STAGE_INDEX.set(status, index));
});

const NORMALIZED_STATUS_TO_VALUE = new Map<string, TicketStatus>(
  Object.values(TICKET_STATUS).map(status => [normalizeText(status), status as TicketStatus]),
);

// Busca na página pública: conserta mojibake ANTES de tirar acento, senão um
// "Refeitório" quebrado nunca casa com o que a pessoa digita.
function normalizeText(value: unknown) {
  return stripAccents(repairMojibake(String(value ?? '')));
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (value && typeof value === 'object') {
    if ('toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
      const parsed = (value as { toDate: () => unknown }).toDate();
      if (parsed instanceof Date && !Number.isNaN(parsed.getTime())) return parsed;
    }
    if ('_seconds' in value) {
      const seconds = Number((value as { _seconds?: unknown })._seconds || 0);
      const parsed = new Date(seconds * 1000);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    if ('seconds' in value) {
      const seconds = Number((value as { seconds?: unknown }).seconds || 0);
      const parsed = new Date(seconds * 1000);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
  }
  if (!value) return null;
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
}

function formatPercent(value: number) {
  if (!Number.isFinite(value)) return '0%';
  return `${value.toFixed(2).replace(/\.00$/, '').replace('.', ',')}%`;
}

function isSensitiveText(normalizedText: string) {
  return (
    normalizedText.includes('orcamento') ||
    normalizedText.includes('contrato') ||
    normalizedText.includes('aditivo') ||
    normalizedText.includes('pagamento') ||
    normalizedText.includes('parcela') ||
    normalizedText.includes('r$')
  );
}

function getPublicStatusLabel(status: string) {
  const cleanStatus = repairMojibake(status);
  switch (cleanStatus) {
    case TICKET_STATUS.NEW:
      return 'Solicitação registrada';
    case TICKET_STATUS.WAITING_TECH_OPINION:
      return 'Solicitação aceita para atendimento';
    case TICKET_STATUS.WAITING_SOLUTION_APPROVAL:
      return 'Plano técnico em avaliação';
    case TICKET_STATUS.WAITING_BUDGET:
    case TICKET_STATUS.WAITING_BUDGET_APPROVAL:
    case TICKET_STATUS.WAITING_CONTRACT_UPLOAD:
    case TICKET_STATUS.WAITING_CONTRACT_APPROVAL:
      return 'Planejamento administrativo';
    case TICKET_STATUS.WAITING_PRELIM_ACTIONS:
      return 'Ações preliminares';
    case TICKET_STATUS.WAITING_EXECUTION:
      return 'Aguardando execução';
    case TICKET_STATUS.IN_PROGRESS:
      return 'Execução iniciada';
    case TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL:
      return 'Execução concluída';
    case TICKET_STATUS.WAITING_PAYMENT:
      return 'Entrega validada';
    case TICKET_STATUS.CLOSED:
      return 'Obra concluída';
    case TICKET_STATUS.CANCELED:
      return 'Solicitação encerrada';
    default:
      return cleanStatus || 'Atualização';
  }
}

function resolveStatusTimestamp(ticket: Ticket, status: TicketStatus): Date | null {
  switch (status) {
    case TICKET_STATUS.NEW:
      return parseDate(ticket.time);
    case TICKET_STATUS.WAITING_PRELIM_ACTIONS:
      return parseDate(ticket.preliminaryActions?.updatedAt) || parseDate(ticket.preliminaryActions?.plannedStartAt);
    case TICKET_STATUS.IN_PROGRESS:
      return parseDate(ticket.closureChecklist?.serviceStartedAt)
        || parseDate(ticket.preliminaryActions?.actualStartAt)
        || parseDate(ticket.executionProgress?.startedAt);
    case TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL:
      return parseDate(ticket.closureChecklist?.serviceCompletedAt);
    case TICKET_STATUS.WAITING_PAYMENT:
      return parseDate(ticket.closureChecklist?.requesterApprovedAt);
    case TICKET_STATUS.CLOSED:
      return parseDate(ticket.closureChecklist?.closedAt);
    default:
      return null;
  }
}

function extractStatusFromHistoryItem(item: HistoryItem): TicketStatus | null {
  const field = normalizeText(item.field || '');
  if (field === 'status' && item.to) {
    const parsedFromField = NORMALIZED_STATUS_TO_VALUE.get(normalizeText(item.to));
    if (parsedFromField) return parsedFromField;
  }

  const text = repairMojibake(item.text || '').trim();
  if (!text) return null;

  const statusMatch = text.match(/Status atualizado de\s+"([^"]+)"\s+para\s+"([^"]+)"/i);
  if (statusMatch?.[2]) {
    const parsed = NORMALIZED_STATUS_TO_VALUE.get(normalizeText(statusMatch[2]));
    if (parsed) return parsed;
  }

  const panelStatusMatch = text.match(/status:\s*(.+?)\s*->\s*(.+?)(?:\.|$)/i);
  if (panelStatusMatch?.[2]) {
    const parsed = NORMALIZED_STATUS_TO_VALUE.get(normalizeText(panelStatusMatch[2]));
    if (parsed) return parsed;
  }

  const normalized = normalizeText(text);
  if (normalized.includes('triagem concluida') && normalized.includes('encaminhada para')) {
    return TICKET_STATUS.WAITING_TECH_OPINION;
  }
  if (normalized.includes('parecer consolidado e enviado para aprovacao da diretoria')) {
    return TICKET_STATUS.WAITING_SOLUTION_APPROVAL;
  }
  if (normalized.includes('solucao tecnica aprovada') && normalized.includes('orcamentacao')) {
    return TICKET_STATUS.WAITING_BUDGET;
  }
  if (normalized.includes('orcamentos consolidados e enviados para aprovacao da diretoria')) {
    return TICKET_STATUS.WAITING_BUDGET_APPROVAL;
  }
  if (normalized.includes('orcamento aprovado') && normalized.includes('seguir com o contrato')) {
    return TICKET_STATUS.WAITING_CONTRACT_UPLOAD;
  }
  if (normalized.includes('contrato anexado pelo gestor') && normalized.includes('enviado para aprovacao da diretoria')) {
    return TICKET_STATUS.WAITING_CONTRACT_APPROVAL;
  }
  if (normalized.includes('contrato aprovado pela diretoria')) {
    return TICKET_STATUS.WAITING_PRELIM_ACTIONS;
  }
  if (normalized.includes('acoes preliminares concluidas')) {
    return TICKET_STATUS.WAITING_PRELIM_ACTIONS;
  }
  if (normalized.includes('solicitacao aceita e encaminhada para atendimento')) return TICKET_STATUS.WAITING_TECH_OPINION;
  if (normalized.includes('registrada automaticamente por e-mail')) return TICKET_STATUS.NEW;
  if (normalized.includes('acoes preliminares em andamento')) return TICKET_STATUS.WAITING_PRELIM_ACTIONS;
  if (normalized.includes('execucao iniciada') || normalized.includes('inicio da execucao')) return TICKET_STATUS.IN_PROGRESS;
  if (normalized.includes('execucao concluida')) return TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL;
  if (normalized.includes('solicitante validou a execucao do servico')) return TICKET_STATUS.WAITING_PAYMENT;
  if (normalized.includes('os encerrada')) return TICKET_STATUS.CLOSED;
  if (normalized.includes('os cancelada')) return TICKET_STATUS.CANCELED;

  return null;
}

function shouldShowMessageInPublicTimeline(item: HistoryItem) {
  const text = repairMojibake(item?.text || '').trim();
  if (!text) return false;

  // Marco de status (só de system/field_change) aparece na trilha de estágios, não
  // como mensagem — não repete aqui. Mensagem do cliente NÃO é status, então nunca
  // é filtrada por engano por esta linha.
  if ((item.type === 'system' || item.type === 'field_change') && extractStatusFromHistoryItem(item)) {
    return false;
  }

  if (item.type === 'customer') return true;

  const normalized = normalizeText(text);
  if (isSensitiveText(normalized)) return false;

  // Opt-IN para tech/system: só exibe publicamente com visibility === 'public'
  // explícito. Todo o histórico legado (anterior ao campo visibility) e as entradas
  // internas ficam OCULTAS por padrão — antes vazavam (ex.: "Fornecedor ABC orçou
  // 12 mil") por não conterem nenhuma palavra da lista de sensíveis. Os marcos de
  // status seguem na trilha de estágios, então a timeline não fica vazia.
  if (item.type === 'tech' || item.type === 'system') {
    if (item.visibility !== 'public') return false;
    return !normalized.includes('painel da os atualizado');
  }

  return false;
}

function getStageForStatus(status: TicketStatus): StatusStage {
  if (status === TICKET_STATUS.CANCELED) return CANCELED_STAGE;

  const stageIndex = STATUS_TO_STAGE_INDEX.get(status);
  if (typeof stageIndex === 'number') {
    return STATUS_STAGES[stageIndex];
  }

  return {
    id: `fallback-${normalizeText(status)}`,
    title: repairMojibake(status),
    description: 'Status atualizado.',
    statuses: [status],
  };
}

function buildTimelineEntries(ticket: Ticket): TimelineEntry[] {
  const history = [...(ticket.history || [])].sort((a, b) => {
    const aTime = parseDate(a.time)?.getTime() ?? 0;
    const bTime = parseDate(b.time)?.getTime() ?? 0;
    return aTime - bTime;
  });
  const earliestHistoryTime = history.reduce<Date | null>((earliest, item) => {
    const parsed = parseDate(item.time);
    if (!parsed) return earliest;
    if (!earliest) return parsed;
    return parsed.getTime() < earliest.getTime() ? parsed : earliest;
  }, null);

  const openedAt = earliestHistoryTime || parseDate(ticket.time) || new Date();
  const baseMs = openedAt.getTime();
  const currentStatus = ticket.status as TicketStatus;
  const statusEvents: Array<{ status: TicketStatus; time: Date | null; index: number }> = [
    { status: TICKET_STATUS.NEW, time: openedAt, index: -1 },
  ];

  history.forEach((item, index) => {
    // Só entradas do sistema/mudança-de-campo viram marco de status. Sem esta
    // guarda, uma MENSAGEM do solicitante ("a execução concluída foi verificada?")
    // casava um marcador de texto e criava um marco de status FALSO na página
    // pública (e ainda sumia da timeline como mensagem).
    if (item.type !== 'system' && item.type !== 'field_change') return;
    const status = extractStatusFromHistoryItem(item);
    if (!status) return;
    statusEvents.push({
      status,
      time: parseDate(item.time),
      index,
    });
  });

  const resolvedCurrentStatusTime = resolveStatusTimestamp(ticket, currentStatus);
  const hasCurrentStatusEvent = statusEvents.some(event => event.status === currentStatus);
  if (!hasCurrentStatusEvent) {
    statusEvents.push({
      status: currentStatus,
      time: resolvedCurrentStatusTime,
      index: history.length + 1,
    });
  }

  const publicStatusEvents = statusEvents.reduce<Array<{ status: TicketStatus; time: Date | null; index: number }>>((events, event) => {
    const stage = getStageForStatus(event.status);
    const previous = events[events.length - 1];
    if (previous && getStageForStatus(previous.status).id === stage.id) {
      events[events.length - 1] = event;
      return events;
    }
    events.push(event);
    return events;
  }, []);

  const statusEntries: TimelineEntry[] = publicStatusEvents.map((event, index) => {
    const stage = getStageForStatus(event.status);
    const fallbackSortBase = baseMs + 10_000_000;
    const sortMs = event.time?.getTime() ?? (fallbackSortBase + index);
    return {
      id: `status-${event.status}-${index}-${sortMs}`,
      kind: 'status',
      time: event.time,
      sortMs,
      isCustomerMessage: false,
      sender: 'Sistema',
      title: stage.title,
      description: stage.description,
      status: event.status,
    };
  });

  const messageEntries: TimelineEntry[] = history
    .filter(shouldShowMessageInPublicTimeline)
    .map((item, index) => {
      const parsedTime = parseDate(item.time);
      const fallbackSortBase = baseMs + 20_000_000;
      return {
        id: item.id || `msg-${index}`,
        kind: 'message',
        time: parsedTime,
        sortMs: parsedTime?.getTime() ?? (fallbackSortBase + index),
        isCustomerMessage: item.type === 'customer',
        sender: repairMojibake(item.sender || (item.type === 'customer' ? ticket.requester : 'Sistema')),
        title: repairMojibake(item.sender || (item.type === 'customer' ? ticket.requester : 'Sistema')),
        description: cleanForwardedMessageText(item.text || ''),
      };
    });

  return [...statusEntries, ...messageEntries].sort((a, b) => {
    if (a.sortMs === b.sortMs) {
      if (a.kind === b.kind) {
        if (a.kind === 'status' && b.kind === 'status') {
          const aOrder = STATUS_TO_STAGE_INDEX.get(a.status || TICKET_STATUS.NEW) ?? 999;
          const bOrder = STATUS_TO_STAGE_INDEX.get(b.status || TICKET_STATUS.NEW) ?? 999;
          return aOrder - bOrder;
        }
        return 0;
      }
      return a.kind === 'status' ? -1 : 1;
    }
    return a.sortMs - b.sortMs;
  });
}

export function TrackingView({ ticketToken, onBack }: TrackingViewProps) {
  const { tickets } = useApp();
  const latestTicketsRef = useRef(tickets);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmittingValidation, setIsSubmittingValidation] = useState(false);
  const [publicMessage, setPublicMessage] = useState('');
  const [isSubmittingMessage, setIsSubmittingMessage] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nota, setNota] = useState<number | null>(null);
  const [resolveu, setResolveu] = useState<boolean | null>(null);
  const [aspectos, setAspectos] = useState<Record<string, number>>({});
  const [comentario, setComentario] = useState('');
  const [isSubmittingAvaliacao, setIsSubmittingAvaliacao] = useState(false);
  const [erroDaAvaliacao, setErroDaAvaliacao] = useState<string | null>(null);

  useEffect(() => {
    latestTicketsRef.current = tickets;
  }, [tickets]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const catalog = await fetchCatalog();
        if (!cancelled) {
          setSites(catalog.sites);
        }
      } catch {
        if (!cancelled) {
          setSites([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!ticketToken) {
      setTicket(null);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    (async () => {
      try {
        const remote = await fetchTrackingDetailsFromApi(ticketToken);
        if (!cancelled) {
          setTicket(remote.ticket);
        }
      } catch {
        if (!cancelled) {
          setTicket(latestTicketsRef.current.find(item => item.trackingToken === ticketToken) || null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ticketToken]);

  const canRequesterApprove =
    Boolean(ticket) &&
    (ticket.status === TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL || ticket.status === TICKET_STATUS.WAITING_PAYMENT) &&
    !ticket.closureChecklist?.requesterApproved;

  const timelineEntries = useMemo(() => {
    if (!ticket) return [];
    return buildTimelineEntries(ticket);
  }, [ticket]);

  const executionProgressCard = useMemo(() => {
    if (!ticket || ticket.status !== TICKET_STATUS.IN_PROGRESS) return null;
    const progress = ticket.executionProgress;
    if (!progress) return null;

    const currentPercentVisual = clampPercent(Number(progress.currentPercent || 0));

    return {
      currentPercentVisual,
      currentPercentLabel: formatPercent(Number(progress.currentPercent || 0)),
      lastUpdatedAt: parseDate(progress.lastUpdatedAt),
    };
  }, [ticket]);

  const handleRequesterApproval = async () => {
    if (!ticket || isSubmittingValidation) return;
    setIsSubmittingValidation(true);
    try {
      await patchTrackingTicketInApi(ticket.trackingToken, {
        closureChecklist: {
          requesterApprovedBy: ticket.closureChecklist?.requesterApprovedBy || null,
          requesterApprovedAt: ticket.closureChecklist?.requesterApprovedAt || null,
          requesterApproved: true,
          infrastructureApprovalPrimary: ticket.closureChecklist?.infrastructureApprovalPrimary ?? false,
          infrastructureApprovalSecondary: ticket.closureChecklist?.infrastructureApprovalSecondary ?? false,
          closureNotes: ticket.closureChecklist?.closureNotes || '',
          serviceStartedAt: ticket.closureChecklist?.serviceStartedAt || null,
          serviceCompletedAt: ticket.closureChecklist?.serviceCompletedAt || null,
          closedAt: ticket.closureChecklist?.closedAt || null,
          documents: ticket.closureChecklist?.documents || [],
        },
      });
      const refreshed = await fetchTrackingDetailsFromApi(ticket.trackingToken);
      setTicket(refreshed.ticket);
      setFeedback('Entrega validada com sucesso. A equipe interna dará sequência ao fluxo financeiro.');
      window.setTimeout(() => setFeedback(null), 4000);
    } catch {
      setFeedback('Não foi possível confirmar a entrega agora. Tente novamente em instantes.');
      window.setTimeout(() => setFeedback(null), 5000);
    } finally {
      setIsSubmittingValidation(false);
    }
  };

  const handleAvaliacao = async () => {
    if (!ticket || nota === null || resolveu === null || isSubmittingAvaliacao) return;
    setIsSubmittingAvaliacao(true);
    setErroDaAvaliacao(null);
    try {
      await postTrackingEvaluationInApi(ticket.trackingToken, { nota, resolveu, aspectos, comentario: comentario.trim() });
      const refreshed = await fetchTrackingDetailsFromApi(ticket.trackingToken);
      setTicket(refreshed.ticket);
    } catch (error) {
      // 409 = já avaliada (outra aba, ou gravou e a releitura falhou): mostra o que vale.
      if ((error as { status?: number })?.status === 409) {
        try {
          setTicket((await fetchTrackingDetailsFromApi(ticket.trackingToken)).ticket);
          return;
        } catch {
          // cai na mensagem de erro abaixo
        }
      }
      // Fica na tela até a próxima tentativa: sumir em 5 s deixava a pessoa sem saber
      // se a avaliação foi.
      setErroDaAvaliacao(error instanceof Error ? error.message : 'Não foi possível enviar a avaliação agora.');
    } finally {
      setIsSubmittingAvaliacao(false);
    }
  };

  const handleRequesterMessage = async () => {
    if (!ticket || isSubmittingMessage) return;
    const message = publicMessage.trim();
    if (!message) {
      setFeedback('Escreva uma mensagem antes de enviar.');
      window.setTimeout(() => setFeedback(null), 3500);
      return;
    }

    setIsSubmittingMessage(true);
    try {
      await postTrackingMessageInApi(ticket.trackingToken, message);
      const refreshed = await fetchTrackingDetailsFromApi(ticket.trackingToken);
      setTicket(refreshed.ticket);
      setPublicMessage('');
      setFeedback('Mensagem enviada para a equipe interna.');
      window.setTimeout(() => setFeedback(null), 4000);
    } catch {
      setFeedback('Não foi possível enviar a mensagem agora. Tente novamente em instantes.');
      window.setTimeout(() => setFeedback(null), 5000);
    } finally {
      setIsSubmittingMessage(false);
    }
  };

  if (loading) {
    return (
      <div className="h-screen w-full bg-roman-bg overflow-y-auto flex flex-col items-center justify-center px-4">
        <div className="bg-roman-surface border border-roman-border p-6 rounded-xl shadow-sm text-center max-w-md w-full">
          <Loader2 size={28} className="animate-spin mx-auto text-roman-primary mb-4" />
          <h1 className="text-xl font-serif text-roman-text-main font-medium mb-2">Carregando acompanhamento</h1>
          <p className="text-roman-text-sub">Estamos buscando sua OS no sistema.</p>
        </div>
      </div>
    );
  }

  if (!ticket || !ticketToken) {
    return (
      <div className="h-screen w-full bg-roman-bg overflow-y-auto flex flex-col items-center py-12 px-4 relative">
        <button onClick={onBack} className="absolute top-6 left-6 flex items-center gap-2 text-roman-text-sub hover:text-roman-text-main font-medium transition-colors">
          <ArrowLeft size={16} /> Voltar
        </button>
        <div className="max-w-3xl w-full">
          <div className="bg-roman-surface border border-roman-border p-6 rounded-xl shadow-sm mb-6 text-center">
            <h1 className="text-2xl font-serif text-roman-text-main font-medium mb-2">OS não encontrada</h1>
            <p className="text-roman-text-sub">O link de acompanhamento é inválido ou expirou.</p>
          </div>
        </div>
      </div>
    );
  }

  const siteLabel = getTicketSiteLabel(ticket, sites);

  return (
    <div className="h-screen w-full bg-roman-bg overflow-y-auto flex flex-col items-center py-12 px-4 relative">
      <button onClick={onBack} className="absolute top-6 left-6 flex items-center gap-2 text-roman-text-sub hover:text-roman-text-main font-medium transition-colors">
        <ArrowLeft size={16} /> Voltar ao sistema interno
      </button>

      <div className="max-w-4xl w-full">
        <div className="bg-roman-surface border border-roman-border p-5 md:p-6 rounded-xl shadow-sm mb-6">
          <div className="flex flex-wrap justify-between items-start mb-6 border-b border-roman-border pb-5 gap-4">
            <div className="min-w-0">
              <span className="mb-4 inline-flex rounded-xl bg-roman-sidebar p-2.5">
                <img src="/serv3-selo.svg" alt="Serv3" className="h-9 w-9" />
              </span>
              <h1 className="text-2xl sm:text-[1.75rem] font-serif text-roman-text-main font-medium mb-1">Acompanhamento de OS</h1>
              <p className="text-roman-text-sub font-serif italic">Portal do solicitante</p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-serif text-roman-text-main font-medium">#{ticket.id}</div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-roman-primary/10 text-roman-primary border border-roman-primary/20 rounded-xl text-sm font-medium mt-2">
                <span className="w-2 h-2 rounded-full bg-roman-primary animate-pulse" /> {getPublicStatusLabel(ticket.status)}
              </div>
            </div>
          </div>

          <div className="mb-6">
            <h2 className="text-xl font-serif text-roman-text-main mb-2">{ticket.subject}</h2>
            <p className="text-roman-text-sub">
              Solicitado por: {ticket.requester} - Local: {ticket.sector}
              {ticket.location ? ` - Detalhe do local: ${ticket.location}` : ''} ({siteLabel})
            </p>
          </div>

          {executionProgressCard && (
            <div className="mb-6 rounded-xl border border-roman-border bg-roman-bg/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm font-medium text-roman-text-main">Andamento da execução</div>
                <div className="text-sm font-semibold text-roman-primary">{executionProgressCard.currentPercentLabel}</div>
              </div>

              <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-roman-surface/78 border border-roman-border/70">
                <div
                  className="h-full rounded-full bg-roman-primary transition-all duration-500"
                  style={{ width: `${executionProgressCard.currentPercentVisual}%` }}
                />
              </div>

              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-roman-text-sub">
                {executionProgressCard.lastUpdatedAt && (
                  <span>Última atualização: {formatDateTimeSafe(executionProgressCard.lastUpdatedAt)}</span>
                )}
              </div>
            </div>
          )}

          {(canRequesterApprove || ticket.closureChecklist?.requesterApproved || feedback) && (
            <div className="mb-6 rounded-xl border border-roman-border bg-roman-bg/70 p-4">
              <div className="text-sm font-medium text-roman-text-main">Validação da entrega</div>
              {ticket.closureChecklist?.requesterApproved ? (
                <p className="mt-1 text-sm text-roman-success">
                  Entrega validada em {formatDateTimeSafe(ticket.closureChecklist.requesterApprovedAt || ticket.time)}.
                </p>
              ) : (
                <p className="mt-1 text-sm text-roman-text-sub">
                  Se a obra foi entregue conforme esperado, confirme abaixo para liberar a continuidade interna.
                </p>
              )}
              {feedback && <p className="mt-2 text-sm text-roman-text-sub">{feedback}</p>}
              {canRequesterApprove && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => void handleRequesterApproval()}
                    disabled={isSubmittingValidation}
                    className="inline-flex items-center gap-2 rounded-full bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary transition-colors hover:bg-roman-primary-hover disabled:opacity-70"
                  >
                    {isSubmittingValidation ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                    Confirmar entrega da obra
                  </button>
                </div>
              )}
            </div>
          )}

          {(podeAvaliar(ticket) || ticket.avaliacao) && (
            <section aria-labelledby="titulo-avaliacao" className="mb-6 rounded-xl border border-roman-border bg-roman-bg/70 p-4">
              <h2 id="titulo-avaliacao" className="text-sm font-medium text-roman-text-main">Avaliação do serviço</h2>
              {ticket.avaliacao ? (
                <p className="mt-1 text-sm text-roman-text-sub">
                  Obrigado.{' '}
                  {ticket.avaliacao.nota ? `Você deu nota ${ticket.avaliacao.nota} de 5 e disse que o problema ` : 'Você disse que o problema '}
                  {ticket.avaliacao.resolveu ? 'foi resolvido' : 'não foi resolvido'}.
                </p>
              ) : (
                <>
                  <p className="mt-1 text-sm text-roman-text-sub">A OS foi encerrada. Conte como foi — leva menos de um minuto.</p>

                  <div className="mt-4 text-sm font-medium text-roman-text-main">Como foi o serviço?</div>
                  <Estrelas rotulo="Nota do serviço, de 1 a 5" valor={nota} aoMudar={setNota} desabilitado={isSubmittingAvaliacao} obrigatorio />

                  <div className="mt-4 text-sm font-medium text-roman-text-main">O problema foi resolvido?</div>
                  <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="O problema foi resolvido?">
                    {([
                      [true, 'Sim'],
                      [false, 'Não'],
                    ] as const).map(([valor, rotulo]) => (
                      <button
                        key={rotulo}
                        type="button"
                        aria-pressed={resolveu === valor}
                        onClick={() => setResolveu(valor)}
                        disabled={isSubmittingAvaliacao}
                        className={`min-w-20 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                          resolveu === valor
                            ? 'border-roman-sidebar bg-roman-sidebar text-white'
                            : 'border-roman-border bg-roman-surface text-roman-text-sub hover:text-roman-text-main'
                        }`}
                      >
                        {rotulo}
                      </button>
                    ))}
                  </div>

                  <div className="mt-5 text-sm font-medium text-roman-text-main">
                    Avalie também <span className="font-normal text-roman-text-sub">(opcional)</span>
                  </div>
                  <div className="mt-1 divide-y divide-roman-border/60">
                    {ASPECTOS_DA_AVALIACAO.map(([chave, rotulo]) => (
                      <div key={chave} className="flex flex-col py-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <span className="text-sm text-roman-text-sub">{rotulo}</span>
                        <Estrelas
                          rotulo={`${rotulo}, de 1 a 5`}
                          valor={aspectos[chave] ?? null}
                          aoMudar={valor =>
                            setAspectos(atual => {
                              const { [chave]: _, ...resto } = atual;
                              return valor === null ? resto : { ...resto, [chave]: valor };
                            })
                          }
                          desabilitado={isSubmittingAvaliacao}
                          tamanho={20}
                          limpavel
                        />
                      </div>
                    ))}
                  </div>

                  <label htmlFor="comentario-avaliacao" className="mt-4 block text-sm text-roman-text-main">
                    {resolveu === false ? 'O que faltou? (opcional)' : 'Quer deixar um comentário? (opcional)'}
                  </label>
                  <textarea
                    id="comentario-avaliacao"
                    value={comentario}
                    onChange={event => setComentario(event.target.value)}
                    maxLength={LIMITE_DO_COMENTARIO}
                    className="mt-2 min-h-20 w-full resize-y rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
                    disabled={isSubmittingAvaliacao}
                  />
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-roman-text-sub">
                      {nota === null || resolveu === null
                        ? 'Dê a nota e diga se o problema foi resolvido para enviar.'
                        : `${comentario.length}/${LIMITE_DO_COMENTARIO}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAvaliacao()}
                      disabled={isSubmittingAvaliacao || nota === null || resolveu === null}
                      className="inline-flex items-center gap-2 rounded-full bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary transition-colors hover:bg-roman-primary-hover disabled:opacity-50"
                    >
                      {isSubmittingAvaliacao && <Loader2 size={14} className="animate-spin" />}
                      Enviar avaliação
                    </button>
                  </div>
                  {erroDaAvaliacao && (
                    <p role="alert" className="mt-2 text-sm text-roman-danger">{erroDaAvaliacao}</p>
                  )}
                </>
              )}
            </section>
          )}

          {isTicketOpen(ticket.status) && (
            <div className="mb-6 rounded-xl border border-roman-border bg-roman-bg/70 p-4">
              <div className="text-sm font-medium text-roman-text-main">Mensagem para a equipe</div>
              <p className="mt-1 text-sm text-roman-text-sub">
                Envie uma atualização ou dúvida diretamente pelo acompanhamento.
              </p>
              <textarea
                value={publicMessage}
                onChange={event => setPublicMessage(event.target.value)}
                maxLength={3000}
                className="mt-3 min-h-28 w-full resize-y rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
                placeholder="Digite sua mensagem..."
                disabled={isSubmittingMessage}
              />
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-roman-text-sub">{publicMessage.trim().length}/3000</span>
                <button
                  type="button"
                  onClick={() => void handleRequesterMessage()}
                  disabled={isSubmittingMessage || !publicMessage.trim()}
                  className="inline-flex items-center gap-2 rounded-full bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary transition-colors hover:bg-roman-primary-hover disabled:opacity-70"
                >
                  {isSubmittingMessage ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                  Enviar mensagem
                </button>
              </div>
            </div>
          )}

          <div>
            <h3 className="font-serif text-lg font-medium text-roman-text-main mb-6">Linha do tempo</h3>
            <div className="space-y-4 relative md:before:absolute md:before:inset-0 md:before:mx-auto md:before:h-full md:before:w-0.5 md:before:bg-gradient-to-b md:before:from-transparent md:before:via-roman-border md:before:to-transparent">
              {timelineEntries.map((entry, index) => {
                const isCustomerMessage = entry.kind === 'message' && entry.isCustomerMessage;
                const isStatusEntry = entry.kind === 'status';

                return (
                  <div
                    key={`${entry.id}-${index}`}
                    className={`relative flex flex-col md:flex-row items-start md:items-center justify-between md:justify-normal gap-4 md:gap-0 ${
                      isCustomerMessage ? 'md:flex-row-reverse' : ''
                    }`}
                  >
                    <div
                      className={`flex items-center justify-center w-10 h-10 rounded-full border border-white shadow shrink-0 md:order-1 z-10 self-start md:self-center ${
                        isCustomerMessage
                          ? 'bg-roman-primary text-roman-on-primary md:-translate-x-1/2'
                          : isStatusEntry
                            ? 'bg-roman-primary/15 text-roman-primary md:translate-x-1/2'
                            : 'bg-roman-surface text-roman-primary md:translate-x-1/2'
                      }`}
                    >
                      {isStatusEntry ? <CheckCircle size={16} /> : isCustomerMessage ? <Users size={16} /> : <Activity size={16} />}
                    </div>

                    <div
                      className={`w-full md:w-[calc(50%-2.5rem)] border px-4 py-3.5 rounded-xl shadow-sm ${
                        isStatusEntry
                          ? 'bg-roman-primary/5 border-roman-primary/25 text-left'
                          : isCustomerMessage
                            ? 'bg-roman-primary/5 border-roman-primary/20 text-right'
                            : 'bg-roman-surface border-roman-border text-left'
                      }`}
                    >
                      <div className={`flex items-center gap-3 mb-1 ${isCustomerMessage ? 'justify-end' : 'justify-between'}`}>
                        <div className="font-serif font-medium text-roman-text-main">
                          {isStatusEntry ? 'Status da OS' : entry.sender}
                        </div>
                        <div className="text-xs text-roman-text-sub font-serif italic">
                          {entry.time ? formatDateTimeSafe(entry.time) : 'Data não registrada'}
                        </div>
                      </div>

                      {isStatusEntry ? (
                        <>
                          <div className="inline-flex items-center rounded-full border border-roman-primary/30 bg-roman-primary/10 px-2 py-0.5 text-xs font-medium text-roman-primary">
                            {entry.title}
                          </div>
                          <div className="mt-2 text-sm text-roman-text-sub leading-relaxed">{entry.description}</div>
                        </>
                      ) : (
                        <div className="text-sm text-roman-text-main leading-relaxed">{entry.description}</div>
                      )}
                    </div>
                  </div>
                );
              })}

              {timelineEntries.length === 0 && (
                <div className="rounded-xl border border-roman-border bg-roman-surface px-4 py-3 text-sm text-roman-text-sub">
                  Ainda não há atualizações públicas disponíveis na linha do tempo.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
