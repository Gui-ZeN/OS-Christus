import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CarregandoIcon,
  EnviarIcon,
  EstrelaIcon,
  MensagemIcon,
  OkCirculoIcon,
  OkIcon,
  PessoaIcon,
  SetaLongaEsquerdaIcon,
} from '../components/icons/src';
import { EstadoCarregando, PaginaPublica } from '../components/sv/PaginaPublica';
import { Placa } from '../components/sv/Placa';
import { botaoAcao, botaoApoio, campo } from '../components/sv/estilos';
import { TICKET_STATUS, type TicketStatus } from '../constants/ticketStatus';
import { isTicketOpen } from '../constants/ticketLifecycle';
import { useApp } from '../context/AppContext';
import { fetchCatalog, type CatalogSite } from '../services/catalogApi';
import { ApiError } from '../services/apiClient';
import {
  fetchAcompanhamentoSomenteLeitura,
  fetchTrackingDetailsFromApi,
  patchTrackingTicketInApi,
  postTrackingMessageInApi,
} from '../services/ticketsApi';
import type { HistoryItem, Ticket } from '../types';
import { formatDateTimeSafe } from '../utils/date';
import { cleanForwardedMessageText, normalizeText as stripAccents, repairMojibake } from '../utils/text';
import { getTicketSiteLabel } from '../utils/ticketTerritory';

interface TrackingViewProps {
  ticketToken: string | null;
  /**
   * Presente = modo SÓ LEITURA (`?acompanhar=<ID>`, A5): a OS da sede que a pessoa
   * logada não abriu. `null` = o ID da URL não passou no formato.
   */
  osSomenteLeitura?: string | null;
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

export function TrackingView({ ticketToken, osSomenteLeitura, onBack }: TrackingViewProps) {
  const { tickets } = useApp();
  const latestTicketsRef = useRef(tickets);
  const somenteLeitura = osSomenteLeitura !== undefined;
  const chave = somenteLeitura ? osSomenteLeitura : ticketToken;
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const [loading, setLoading] = useState(true);
  // Só no modo só leitura: falha de rede/servidor não é "OS não encontrada".
  const [falhaNaLeitura, setFalhaNaLeitura] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [isSubmittingValidation, setIsSubmittingValidation] = useState(false);
  const [publicMessage, setPublicMessage] = useState('');
  const [isSubmittingMessage, setIsSubmittingMessage] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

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

    if (!chave) {
      setTicket(null);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setFalhaNaLeitura(false);
    (async () => {
      try {
        const remote = somenteLeitura
          ? await fetchAcompanhamentoSomenteLeitura(chave)
          : await fetchTrackingDetailsFromApi(chave);
        if (!cancelled) {
          setTicket(remote.ticket);
        }
      } catch (error) {
        if (cancelled) return;
        if (somenteLeitura) {
          // ⚠️ SEM O PLANO B DA LISTA (M5, A5). No modo só leitura a resposta do servidor
          // é a única fonte: cair na OS da memória da aba mostraria o que o servidor
          // acabou de negar (404 = inexistente OU fora do escopo, de propósito iguais).
          setTicket(null);
          const naoEncontrada = error instanceof ApiError && (error.status === 404 || error.status === 400);
          setFalhaNaLeitura(!naoEncontrada);
        } else {
          setTicket(latestTicketsRef.current.find(item => item.trackingToken === chave) || null);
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
  }, [chave, somenteLeitura, tentativa]);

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

  // O "Voltar" daqui leva ao sistema INTERNO: serve a quem é da equipe e abriu o link.
  // Fica no topo, fora do conteúdo do solicitante. Sobre o preto, o anel de foco é claro
  // (o azul do token não passa 3:1 sobre o topo).
  const voltar = (texto: string) => (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex min-h-11 items-center gap-2 text-[14px] font-semibold text-sv-topo-tinta/80 hover:text-sv-topo-tinta focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sv-topo-tinta"
    >
      <SetaLongaEsquerdaIcon size={16} /> {texto}
    </button>
  );

  if (loading) {
    return (
      <PaginaPublica largura="media">
        <EstadoCarregando
          titulo="Carregando acompanhamento"
          detalhe={somenteLeitura ? 'Estamos buscando a OS no sistema.' : 'Estamos buscando sua OS no sistema.'}
        />
      </PaginaPublica>
    );
  }

  if (falhaNaLeitura) {
    return (
      <PaginaPublica largura="media" lado={voltar('Voltar')}>
        <h1 className="text-[28px] font-semibold leading-tight">Não foi possível abrir a OS</h1>
        <p role="alert" className="mt-2 text-[16px] text-sv-tinta-2">A conexão com o sistema falhou. Tente de novo em instantes.</p>
        <button type="button" onClick={() => setTentativa(n => n + 1)} className={`${botaoApoio} mt-5`}>
          Tentar novamente
        </button>
      </PaginaPublica>
    );
  }

  if (!ticket || !chave) {
    return (
      <PaginaPublica largura="media" lado={voltar('Voltar')}>
        <h1 className="text-[28px] font-semibold leading-tight">OS não encontrada</h1>
        <p className="mt-2 text-[16px] text-sv-tinta-2">
          {somenteLeitura
            ? 'Ela não existe ou não está entre as OS que você pode acompanhar.'
            : 'O link de acompanhamento é inválido ou expirou.'}
        </p>
      </PaginaPublica>
    );
  }

  const siteLabel = getTicketSiteLabel(ticket, sites);
  // Agir (validar, mandar mensagem, avaliar) exige a chave do link e não estar no modo
  // só leitura (M5). É conforto de tela: sem a chave o servidor recusa de qualquer jeito.
  const podeAgir = !somenteLeitura && Boolean(ticket.trackingToken);
  const validacaoVisivel = (podeAgir && canRequesterApprove) || Boolean(ticket.closureChecklist?.requesterApproved);
  // Um aviso só, perto da ação que o gerou: na validação quando ela está na tela;
  // senão, junto da mensagem. Antes ele abria a caixa "Validação da entrega" mesmo
  // depois de enviar só uma mensagem, com o texto pedindo para confirmar a obra.
  const avisoNaTela = feedback && (
    <p role="status" className="mt-3 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-3 py-2 text-[15px] font-semibold">
      {feedback}
    </p>
  );
  const encerrada = ticket.status === TICKET_STATUS.CLOSED;

  return (
    <PaginaPublica largura="media" lado={voltar('Voltar ao sistema interno')}>
      <h1 className="text-[28px] font-semibold leading-tight">Acompanhamento de OS</h1>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-[24px] font-semibold leading-none tabular-nums">#{ticket.id}</span>
        <Placa tom={encerrada ? 'verde' : 'neutra'}>
          {encerrada && <OkIcon size={16} />}
          {getPublicStatusLabel(ticket.status)}
        </Placa>
      </div>

      <h2 className="mt-5 text-[21px] font-semibold leading-snug">{ticket.subject}</h2>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[15px]">
        <dt className="font-semibold text-sv-tinta-2">Solicitado por</dt>
        <dd className="min-w-0 break-words">{ticket.requester}</dd>
        <dt className="font-semibold text-sv-tinta-2">Local</dt>
        <dd className="min-w-0 break-words">{ticket.sector}</dd>
        {ticket.location ? (
          <>
            <dt className="font-semibold text-sv-tinta-2">Detalhe do local</dt>
            <dd className="min-w-0 break-words">{ticket.location}</dd>
          </>
        ) : null}
        <dt className="font-semibold text-sv-tinta-2">Sede</dt>
        <dd className="min-w-0 break-words">{siteLabel}</dd>
      </dl>

      {somenteLeitura && (
        <p className="mt-5 border-l-2 border-sv-regua-forte pl-3 text-[15px] text-sv-tinta-2">
          Só leitura: apenas quem abriu a OS pode validar a entrega, responder ou avaliar.
        </p>
      )}

      {executionProgressCard && (
        <section aria-labelledby="titulo-andamento" className="mt-8 border-t border-sv-regua pt-6">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="titulo-andamento" className="text-[17px] font-semibold">Andamento da execução</h2>
            <span className="text-[17px] font-semibold tabular-nums">{executionProgressCard.currentPercentLabel}</span>
          </div>
          <div
            role="progressbar"
            aria-labelledby="titulo-andamento"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(executionProgressCard.currentPercentVisual)}
            aria-valuetext={executionProgressCard.currentPercentLabel}
            className="mt-3 h-3 w-full overflow-hidden rounded-[2px] border border-sv-regua-forte bg-sv-placa"
          >
            <div className="h-full bg-sv-tinta" style={{ width: `${executionProgressCard.currentPercentVisual}%` }} />
          </div>
          {executionProgressCard.lastUpdatedAt && (
            <p className="mt-2 text-[14px] text-sv-tinta-2 tabular-nums">
              Última atualização: {formatDateTimeSafe(executionProgressCard.lastUpdatedAt)}
            </p>
          )}
        </section>
      )}

      {validacaoVisivel && (
        <section aria-labelledby="titulo-validacao" className="mt-8 border-t border-sv-regua pt-6">
          <h2 id="titulo-validacao" className="text-[17px] font-semibold">Validação da entrega</h2>
          {ticket.closureChecklist?.requesterApproved ? (
            <p className="mt-2 flex items-start gap-2 text-[15px]">
              <OkCirculoIcon size={18} className="mt-0.5 shrink-0 text-sv-verde" />
              <span className="tabular-nums">
                Entrega validada em {formatDateTimeSafe(ticket.closureChecklist.requesterApprovedAt || ticket.time)}.
              </span>
            </p>
          ) : (
            <p className="mt-1 text-[15px] text-sv-tinta-2">
              Se a obra foi entregue conforme esperado, confirme abaixo para liberar a continuidade interna.
            </p>
          )}
          {avisoNaTela}
          {podeAgir && canRequesterApprove && (
            <button
              type="button"
              onClick={() => void handleRequesterApproval()}
              disabled={isSubmittingValidation}
              className={`${botaoAcao} mt-4 w-full sm:w-auto`}
            >
              {isSubmittingValidation ? (
                <CarregandoIcon size={18} className="animate-spin" />
              ) : (
                <OkCirculoIcon size={18} />
              )}
              Confirmar entrega da obra
            </button>
          )}
        </section>
      )}

      {podeAgir && (ticket.avaliacaoToken || ticket.avaliacao) && (
        <section aria-labelledby="titulo-avaliacao" className="mt-8 border-t border-sv-regua pt-6">
          <h2 id="titulo-avaliacao" className="text-[17px] font-semibold">Avaliação do serviço</h2>
          {ticket.avaliacao ? (
            <p className="mt-2 flex items-start gap-2 text-[15px]">
              <OkCirculoIcon size={18} className="mt-0.5 shrink-0 text-sv-verde" />
              Avaliação recebida. Obrigado.
            </p>
          ) : (
            <>
              {/* O formulário mora no link próprio (01/12/2026). Este botão é o caminho
                  de quem recebeu o e-mail antigo, com o link de acompanhamento. */}
              <p className="mt-1 text-[15px] text-sv-tinta-2">A OS foi encerrada. Conte como foi, leva menos de um minuto.</p>
              <a
                href={`/?avaliar=${encodeURIComponent(ticket.avaliacaoToken || '')}`}
                className={`${botaoAcao} mt-4 w-full sm:w-auto`}
              >
                <EstrelaIcon size={18} /> Avaliar o serviço
              </a>
            </>
          )}
        </section>
      )}

      {podeAgir && isTicketOpen(ticket.status) && (
        <section aria-labelledby="titulo-mensagem" className="mt-8 border-t border-sv-regua pt-6">
          <h2 id="titulo-mensagem" className="text-[17px] font-semibold">
            <label htmlFor="tracking-mensagem">Mensagem para a equipe</label>
          </h2>
          <p id="tracking-mensagem-ajuda" className="mt-1 text-[15px] text-sv-tinta-2">
            Envie uma atualização ou dúvida diretamente pelo acompanhamento.
          </p>
          <textarea
            id="tracking-mensagem"
            aria-describedby="tracking-mensagem-ajuda"
            value={publicMessage}
            onChange={event => setPublicMessage(event.target.value)}
            maxLength={3000}
            className={`${campo} mt-3 min-h-28 resize-y py-2.5`}
            placeholder="Digite sua mensagem..."
            disabled={isSubmittingMessage}
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[14px] text-sv-tinta-2 tabular-nums">
              {publicMessage.trim().length}/3000 caracteres
            </span>
            <button
              type="button"
              onClick={() => void handleRequesterMessage()}
              disabled={isSubmittingMessage || !publicMessage.trim()}
              className={botaoApoio}
            >
              {isSubmittingMessage ? <CarregandoIcon size={18} className="animate-spin" /> : <EnviarIcon size={18} />}
              Enviar mensagem
            </button>
          </div>
          {!validacaoVisivel && avisoNaTela}
        </section>
      )}

      <section aria-labelledby="titulo-linha-do-tempo" className="mt-8 border-t border-sv-regua pt-6">
        <h2 id="titulo-linha-do-tempo" className="text-[17px] font-semibold">Linha do tempo</h2>
        {timelineEntries.length === 0 ? (
          <p className="mt-3 text-[15px] text-sv-tinta-2">
            Ainda não há atualizações públicas disponíveis na linha do tempo.
          </p>
        ) : (
          <ol className="mt-4">
            {timelineEntries.map((entry, index) => {
              const isCustomerMessage = entry.kind === 'message' && entry.isCustomerMessage;
              const isStatusEntry = entry.kind === 'status';
              const ultima = index === timelineEntries.length - 1;

              return (
                <li key={`${entry.id}-${index}`} className="relative grid grid-cols-[28px_1fr] gap-x-3 pb-6 last:pb-0">
                  {/* A régua que liga os marcos. Decorativa. */}
                  {!ultima && <span aria-hidden="true" className="absolute bottom-0 left-[13px] top-8 w-0.5 bg-sv-regua" />}
                  <span
                    aria-hidden="true"
                    className={`relative mt-0.5 flex h-7 w-7 items-center justify-center rounded-[3px] border-2 ${
                      isStatusEntry
                        ? 'border-sv-regua-forte bg-sv-tinta text-sv-chao'
                        : 'border-sv-regua-forte bg-sv-placa text-sv-tinta'
                    }`}
                  >
                    {isStatusEntry ? <OkIcon size={14} /> : isCustomerMessage ? <PessoaIcon size={14} /> : <MensagemIcon size={14} />}
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-[15px] font-semibold">{isStatusEntry ? entry.title : entry.sender}</span>
                      <span className="text-[14px] text-sv-tinta-2 tabular-nums">
                        {entry.time ? formatDateTimeSafe(entry.time) : 'Data não registrada'}
                      </span>
                    </div>

                    {isStatusEntry ? (
                      <p className="mt-0.5 text-[15px] text-sv-tinta-2">{entry.description}</p>
                    ) : (
                      <p className="mt-1.5 break-words rounded-[3px] border border-sv-regua bg-sv-placa px-3 py-2 text-[15px] leading-relaxed">
                        {entry.description}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </PaginaPublica>
  );
}
