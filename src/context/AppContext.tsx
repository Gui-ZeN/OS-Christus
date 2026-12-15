import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { APP_THEMES, AppThemeId, AppThemeOption, DEFAULT_APP_THEME } from '../constants/themes';
import {
  DirectoryUser,
  fetchUsers,
} from '../services/directoryApi';
import { isAuthEnabled, loginWithEmailPassword, loginWithGoogle, logoutFirebaseAuth, subscribeToAuthState } from '../services/authClient';
import { CatalogRegion, CatalogSite, fetchCatalog } from '../services/catalogApi';
import {
  createTicketInApi,
  createTicketWithFilesInApi,
  entregarAvisoAgora,
  fetchTicketHistoryPage,
  fetchTicketsFromApi,
  normalizarIdDaOs,
  patchTicketInApi,
} from '../services/ticketsApi';
import { PARAMETRO_DA_OS } from '../navegacao/url';
import { requestPasswordResetInApi } from '../services/passwordResetApi';
import { InboxFilter, OsBoardFilter, Ticket, ViewState } from '../types';
import { isPendingUpdateStillProtecting } from '../utils/pendingTicketUpdates';
import { mensagemDeErro } from '../utils/errorMessage';
import { UserFacingError } from '../utils/errorMessage';
import { ApiError } from '../services/apiClient';
import { precisaDaPrimeiraPagina } from '../hooks/gatilhoDoHistorico';
interface TicketUpdateOptions {
  sendEmailUpdate?: boolean;
  /** Edição pontual do horário de UMA entrada de histórico já existente
   *  (o servidor aplica só o `time` da entrada; o array em `updates.history` é
   *  usado apenas para o update otimista local). */
  historyTimeEdit?: { id: string; time: string };
  /** Dia (AAAA-MM-DD) em que a OS entrou na nova etapa; sem ele, vale o clique. */
  statusDate?: string;
  /** Para quem vai o aviso da troca de etapa, conferido no modal; sem ele, o solicitante. */
  destinatarios?: string[];
}

interface AppContextType {
  currentView: ViewState;
  navigateTo: (view: ViewState) => void;
  activeTicketId: string;
  setActiveTicketId: (id: string) => void;
  trackingTicketToken: string | null;
  tokenDeConfirmacaoDaVisita: string | null;
  tokenDaRevisaoSemanal: string | null;
  tokenDeAvaliacao: string | null;
  /** O ID da OS aberta em só leitura (`?acompanhar=`); `null` = ausente ou fora do formato. */
  osParaAcompanhar: string | null;
  setOsParaAcompanhar: (id: string | null) => void;
  setTrackingTicketToken: (token: string | null) => void;
  inboxFilter: InboxFilter;
  osBoardFilter: OsBoardFilter;
  setOsBoardFilter: (filter: OsBoardFilter) => void;
  setInboxFilter: (filter: InboxFilter) => void;
  tickets: Ticket[];
  ticketsLoading: boolean;
  ticketsError: string | null;
  refreshTickets: (options?: { silent?: boolean }) => Promise<void>;
  updateTicket: (id: string, updates: Partial<Ticket>, options?: TicketUpdateOptions) => Promise<boolean>;
  mergeTicketHistoryPage: (id: string, history: Ticket['history'], nextCursor: string | null) => void;
  aplicarOsDaAcao: (ticket: Ticket) => void;
  addTicket: (ticket: Ticket, files?: File[]) => Promise<Ticket>;
  currentUser: DirectoryUser | null;
  currentUserEmail: string;
  setCurrentUserEmail: (email: string) => void;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogleAccount: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  authEnabled: boolean;
  authResolved: boolean;
  authorizationResolved: boolean;
  /** Por que o servidor recusou a pessoa que acabou de entrar (sem cadastro, inativa, papel aposentado). */
  acessoRecusado: string | null;
  theme: AppThemeId;
  setTheme: (theme: AppThemeId) => void;
  availableThemes: AppThemeOption[];
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const DEFAULT_OS_BOARD_FILTER: OsBoardFilter = {
  search: '',
  // Listas vazias = todas. Ver o comentário do tipo: com os valores todos marcados,
  // a OS de uma sede nova nasceria fora da tela.
  sede: [],
  macroService: [],
  service: [],
  team: [],
  status: [],
  responsible: [],
  // Encerradas e canceladas ficam FORA por padrão: são 65 das 268 OS, e quem abre
  // a Gestão está olhando o que ainda dá trabalho.
  showClosed: false,
  bloqueadas: false,
  agua: false,
  suspensas: false,
  // A fila abre pela OS mais parada. A ordem anterior vinha da API e não
  // significava nada — com 97 OS na mesma etapa, sem ordenação não havia como
  // perguntar "qual ataco primeiro".
  ordem: 'parada',
};

const DEFAULT_FILTER: InboxFilter = {
  status: [],
  priority: [],
  region: [],
  site: [],
  type: [],
};

const DIRECTORY_FETCH_FAILED = 'DIRECTORY_FETCH_FAILED';
const OPERATIONAL_POLL_INTERVAL_MS = 30_000;
// A cada N ms o poll faz uma carga COMPLETA (em vez de delta) para reconciliar
// exclusões de OS — o delta por `updatedAt` não enxerga docs apagados.
// ⚠️ Era 5 min: cada carga completa relê TODAS as OS (~330 leituras para Admin), ou
// ~4 mil leituras por hora por aba só para notar exclusão, que é rara. Em 30 min, a
// OS apagada some da tela de quem já estava aberto em até meia hora (25/09/2026).
const FULL_RECONCILE_INTERVAL_MS = 30 * 60_000;

function getInitialView(): ViewState {
  if (typeof window === 'undefined') return 'landing';
  const params = new URLSearchParams(window.location.search);
  const requestedView = params.get('view');
  const queryAllowed: ViewState[] = ['landing', 'login', 'public-form', 'home', 'inbox', 'os-board', 'gestao', 'kpi', 'settings', 'terceiros', 'triagem', 'catalogo', 'tracking', 'finance', 'audit-logs', 'users', 'email-health'];
  if (queryAllowed.includes(requestedView as ViewState)) {
    return requestedView as ViewState;
  }
  const stored = window.localStorage.getItem('serv3-current-view');
  const allowed: ViewState[] = ['landing', 'login', 'public-form', 'home', 'inbox', 'os-board', 'gestao', 'users', 'kpi', 'settings', 'terceiros', 'triagem', 'catalogo', 'tracking', 'finance', 'email-health', 'audit-logs'];
  return allowed.includes(stored as ViewState) ? (stored as ViewState) : 'landing';
}

function getInitialUserEmail() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem('serv3-user-email') || '';
}

function getInitialTheme(): AppThemeId {
  if (typeof window === 'undefined') return DEFAULT_APP_THEME;
  const stored = String(window.localStorage.getItem('serv3-theme') || '').trim() as AppThemeId;
  return APP_THEMES.some(theme => theme.id === stored) ? stored : DEFAULT_APP_THEME;
}

async function resolveAuthorizedUser(email: string) {
  let users: DirectoryUser[] = [];
  try {
    users = await fetchUsers();
  } catch (error) {
    // ⚠️ 403 não é falha passageira: o servidor recusou ESTA pessoa (sem cadastro,
    // inativa, ou papel que não existe mais, como o Diretor aposentado em 04/12/2026).
    // Virar "tente novamente em instantes" mandava a pessoa repetir o que nunca vai passar.
    if (error instanceof ApiError && error.status === 403) {
      throw error.message === 'Papel sem acesso.'
        ? new UserFacingError('Acesso indisponível. O papel do seu cadastro não existe mais no sistema. Procure o administrador para escolher um novo papel.')
        : error;
    }
    throw new Error(DIRECTORY_FETCH_FAILED);
  }

  const found = users.find(user => user.email.toLowerCase() === email.toLowerCase()) || null;

  if (!found) {
    throw new UserFacingError('Acesso não autorizado. Seu e-mail ainda não foi liberado no sistema. Solicite o cadastro ao administrador.');
  }

  if (found.status !== 'Ativo' || found.active === false) {
    throw new UserFacingError('Acesso indisponível. Seu usuário está inativo no sistema. Procure o administrador para reativação.');
  }

  return found;
}

// Assinatura barata por ticket: muda sempre que algo relevante muda. `updatedAt`
// é carimbado pelo backend em TODA escrita (cobre mudanças de detalhe); os demais
// campos cobrem o que a lista/cabeçalho mostram e o caso de `updatedAt` ausente.
function ticketSignature(t: Ticket): string {
  const updated = t.updatedAt instanceof Date ? t.updatedAt.getTime() : String(t.updatedAt ?? '');
  const viewingAt = t.viewingBy?.at instanceof Date ? t.viewingBy.at.getTime() : (t.viewingBy?.at ?? '');
  const viewing = t.viewingBy ? `${t.viewingBy.name}@${viewingAt}` : '';
  const historyCursor = t.historyPagination?.nextCursor || '';
  const historyComplete = t.historyPagination?.isComplete ? 'complete' : 'partial';
  return `${t.id}|${updated}|${t.history?.length ?? 0}|${historyCursor}|${historyComplete}|${t.status}|${t.priority}|${viewing}`;
}

// Evita re-render do app a cada poll de 10s quando nada relevante mudou. Antes
// fazia JSON.stringify da lista INTEIRA (com todo o histórico) 2x — custo
// O(payload) na main thread a cada ciclo. Agora compara assinaturas, O(N).
function areTicketListsEqual(a: Ticket[], b: Ticket[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (ticketSignature(a[i]) !== ticketSignature(b[i])) return false;
  }
  return true;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const authEnabled = isAuthEnabled();
  const [authResolved, setAuthResolved] = useState(!authEnabled);
  const [authorizationResolved, setAuthorizationResolved] = useState(!authEnabled);
  // ⚠️ Mora AQUI e não no estado da tela de login: enquanto o acesso é conferido, o App
  // troca o login pelo carregador, e o erro que a tela guardava sumia com ela. A pessoa
  // voltava a um formulário limpo, sem saber por que não entrou.
  const [acessoRecusado, setAcessoRecusado] = useState<string | null>(null);
  const [pageVisible, setPageVisible] = useState(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const [currentView, setCurrentView] = useState<ViewState>(getInitialView);
  const [activeTicketId, setActiveTicketId] = useState('');
  const [trackingTicketToken, setTrackingTicketToken] = useState<string | null>(null);
  const [tokenDeConfirmacaoDaVisita, setTokenDeConfirmacaoDaVisita] = useState<string | null>(null);
  const [tokenDaRevisaoSemanal, setTokenDaRevisaoSemanal] = useState<string | null>(null);
  const [tokenDeAvaliacao, setTokenDeAvaliacao] = useState<string | null>(null);
  const [osParaAcompanhar, setOsParaAcompanhar] = useState<string | null>(null);
  const [inboxFilter, setInboxFilterState] = useState<InboxFilter>(DEFAULT_FILTER);
  const [osBoardFilter, setOsBoardFilter] = useState<OsBoardFilter>(DEFAULT_OS_BOARD_FILTER);
  const [allTickets, setAllTickets] = useState<Ticket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [currentUserEmail, setCurrentUserEmailState] = useState(getInitialUserEmail());
  const [currentUser, setCurrentUser] = useState<DirectoryUser | null>(null);
  const [, setCatalogRegions] = useState<CatalogRegion[]>([]);
  const [, setCatalogSites] = useState<CatalogSite[]>([]);
  const [theme, setThemeState] = useState<AppThemeId>(getInitialTheme);

  const refreshCountRef = useRef(0);
  // Quantas cargas NÃO silenciosas estão no ar (contador, não booleano: duas podem se sobrepor).
  const cargasCompletasNoArRef = useRef(0);
  const ultimaCargaCompletaDesdeRef = useRef(0);
  const pendingTicketUpdatesRef = useRef<
    Record<string, { ticket: Ticket; expiresAt: number; confirmedAt: number | null }>
  >({});
  // Leitura incremental: `since` do último poll e quando foi a última carga completa.
  const lastSyncTimeRef = useRef<string | null>(null);
  const lastFullSyncAtRef = useRef<number>(0);
  const historyPageRequestsRef = useRef<Set<string>>(new Set());

  const prunePendingTicketUpdates = () => {
    const now = Date.now();
    const pending = pendingTicketUpdatesRef.current;
    for (const id of Object.keys(pending)) {
      const entry = pending[id];
      if (!entry || entry.expiresAt <= now) {
        delete pending[id];
      }
    }
  };

  const registerPendingTicketUpdate = (id: string, ticket: Ticket) => {
    pendingTicketUpdatesRef.current[id] = {
      ticket,
      expiresAt: Date.now() + 30_000,
      confirmedAt: null,
    };
  };

  /**
   * O PATCH gravou — mas a proteção NÃO cai aqui.
   *
   * Um poll disparado ANTES da gravação leu o valor antigo e ainda está no ar; se
   * a entrada pendente saísse agora, essa resposta atrasada sobrescreveria a tela
   * com o estado velho e só o poll seguinte (30 s depois) corrigiria — foi o bug
   * de "mudei a etapa e voltou; tive que atualizar a página".
   *
   * Marcamos QUANDO gravou. A proteção só sai quando chegar um poll que começou
   * depois disso — esse sim já enxerga a escrita.
   */
  const confirmPendingTicketUpdate = (id: string) => {
    const entry = pendingTicketUpdatesRef.current[id];
    if (entry) entry.confirmedAt = Date.now();
  };

  const clearPendingTicketUpdate = (id: string) => {
    delete pendingTicketUpdatesRef.current[id];
  };

  /** `pollStartedAt`: quando a requisição que trouxe `remote` foi disparada. */
  const mergeRemoteWithPendingTickets = (remote: Ticket[], pollStartedAt: number) => {
    prunePendingTicketUpdates();
    const pending = pendingTicketUpdatesRef.current;
    // Regra em `utils/pendingTicketUpdates` (pura, testada): a versão otimista só
    // sai quando chega um poll que COMEÇOU depois da gravação confirmada.
    const agora = Date.now();
    for (const id of Object.keys(pending)) {
      if (!isPendingUpdateStillProtecting(pending[id], pollStartedAt, agora)) delete pending[id];
    }
    const merged = remote.map(ticket => pending[ticket.id]?.ticket || ticket);
    for (const id of Object.keys(pending)) {
      const entry = pending[id];
      if (!merged.some(ticket => ticket.id === id)) {
        merged.unshift(entry.ticket);
      }
    }
    return merged;
  };

  const mergeTicketHistory = (current: Ticket | undefined, remote: Ticket) => {
    if (!current?.historyPagination) return remote;
    const byId = new Map<string, Ticket['history'][number]>();
    for (const entry of [...current.history, ...remote.history]) {
      if (entry?.id) byId.set(entry.id, entry);
    }
    const history = [...byId.values()].sort((a, b) => a.time.getTime() - b.time.getTime());
    const isComplete = current.historyPagination.isComplete;
    return {
      ...remote,
      history,
      historyPagination: {
        nextCursor:
          isComplete
            ? null
            : current.historyPagination.nextCursor || remote.historyPagination?.nextCursor || null,
        isComplete,
      },
    };
  };

  // Aplica o delta (só OS alteradas) sobre a lista atual: substitui as existentes
  // por id, acrescenta as novas e reordena por data desc (mesma ordem do backend).
  const applyTicketDelta = (current: Ticket[], delta: Ticket[]) => {
    if (delta.length === 0) return current;
    const byId = new Map(current.map(ticket => [ticket.id, ticket]));
    for (const ticket of delta) byId.set(ticket.id, mergeTicketHistory(byId.get(ticket.id), ticket));
    const timeMs = (t: Ticket) => {
      const value = t.time instanceof Date ? t.time.getTime() : new Date(t.time as unknown as string).getTime();
      return Number.isNaN(value) ? 0 : value;
    };
    return [...byId.values()].sort((a, b) => timeMs(b) - timeMs(a));
  };

  const refreshTickets = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false;
    /*
     * ⚠️ SILENCIOSO NÃO PASSA POR CIMA DE UMA CARGA COMPLETA NO AR (auditor, F3.2). A
     * geração abaixo descarta a resposta de quem começou antes; o poll de 30 s ou o
     * `focus` disparando no meio da completa (a que a Gestão pede depois de excluir uma
     * OS) a jogava fora. O silencioso é DELTA e não traz exclusão: a OS apagada voltava
     * à lista, e o `ticketsLoading` ficava preso em true (só a geração atual o desliga).
     * A completa já traz tudo o que o delta traria: o silencioso só desiste.
     *
     * ⚠️ MAS SÓ POR 60 s (Chefe). O `fetch` da lista não tem prazo: uma completa pendurada
     * numa rede morta calaria o poll para sempre, quando antes ele seguia atualizando.
     * Passado o prazo, o silencioso volta a rodar (e a completa pendurada é descartada
     * pela geração, como antes).
     */
    if (
      silent &&
      cargasCompletasNoArRef.current > 0 &&
      Date.now() - ultimaCargaCompletaDesdeRef.current < 60_000
    ) {
      return;
    }
    const generation = ++refreshCountRef.current;
    if (authEnabled && !authResolved) {
      return;
    }

    if (!currentUserEmail || !currentUser) {
      lastSyncTimeRef.current = null;
      lastFullSyncAtRef.current = 0;
      setAllTickets([]);
      setTicketsError(null);
      if (!silent) {
        setTicketsLoading(false);
      }
      return;
    }

    if (!authEnabled) {
      setAllTickets([]);
      setTicketsError(null);
      if (!silent) {
        setTicketsLoading(false);
      }
      return;
    }

    if (!silent) {
      setTicketsLoading(true);
      cargasCompletasNoArRef.current += 1;
      ultimaCargaCompletaDesdeRef.current = Date.now();
    }
    try {
      // Carga COMPLETA na primeira vez, sempre que o usuário abre uma tela
      // (não-silencioso) e periodicamente para reconciliar exclusões. Nos demais
      // polls, DELTA: só o que mudou desde o último `serverTime` — corta as
      // leituras do Firestore de ~164/ciclo para ~0.
      const now = Date.now();
      const forceFull =
        !silent ||
        !lastSyncTimeRef.current ||
        now - lastFullSyncAtRef.current > FULL_RECONCILE_INTERVAL_MS;

      const result = await fetchTicketsFromApi(forceFull ? null : lastSyncTimeRef.current);
      if (generation !== refreshCountRef.current) return;
      setTicketsError(null);
      if (result.serverTime) lastSyncTimeRef.current = result.serverTime;

      if (result.mode === 'delta') {
        // Nada mudou: sem re-render, sem custo. (o delta pode vir vazio)
        if (result.tickets.length === 0) return;
        setAllTickets(prev => {
          const next = mergeRemoteWithPendingTickets(applyTicketDelta(prev, result.tickets), now);
          return areTicketListsEqual(prev, next) ? prev : next;
        });
      } else {
        lastFullSyncAtRef.current = now;
        setAllTickets(prev => {
          const merged = mergeRemoteWithPendingTickets(
            result.tickets.map(ticket => mergeTicketHistory(prev.find(current => current.id === ticket.id), ticket)),
            now
          );
          return areTicketListsEqual(prev, merged) ? prev : merged;
        });
      }
    } catch (error) {
      if (generation === refreshCountRef.current) {
        setTicketsError(mensagemDeErro(error, 'Não foi possível atualizar os tickets.'));
      }
    } finally {
      if (!silent) cargasCompletasNoArRef.current -= 1;
      if (!silent && generation === refreshCountRef.current) {
        setTicketsLoading(false);
      }
    }
  }, [authEnabled, authResolved, currentUser, currentUserEmail]);

  useEffect(() => {
    if (!authEnabled) return undefined;
    let unsubscribe = () => undefined;
    void (async () => {
      unsubscribe = await subscribeToAuthState(user => {
        const nextEmail = user?.email?.trim().toLowerCase() || '';
        setCurrentUser(previous =>
          previous && previous.email?.trim().toLowerCase() === nextEmail ? previous : null
        );
        setCurrentUserEmailState(nextEmail);
        setAuthorizationResolved(!nextEmail);
        setAuthResolved(true);
      });
    })();
    return () => unsubscribe();
  }, [authEnabled]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleVisibilityChange = () => {
      setPageVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  useEffect(() => {
    void refreshTickets();
  }, [refreshTickets]);

  const shouldPollOperationalData = useMemo(() => {
    if (!authEnabled || !authResolved || !authorizationResolved || !currentUserEmail || !currentUser) {
      return false;
    }

    if (!pageVisible) return false;

    return ['home', 'inbox', 'finance', 'kpi', 'gestao'].includes(currentView);
  }, [authEnabled, authResolved, authorizationResolved, currentUser, currentUserEmail, currentView, pageVisible]);

  useEffect(() => {
    if (!shouldPollOperationalData) return undefined;
    void refreshTickets({ silent: true });
    const timer = setInterval(() => void refreshTickets({ silent: true }), OPERATIONAL_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refreshTickets, shouldPollOperationalData]);

  useEffect(() => {
    if (!shouldPollOperationalData) return undefined;

    const handleFocus = () => {
      void refreshTickets({ silent: true });
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshTickets, shouldPollOperationalData]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const catalog = await fetchCatalog();
        if (!cancelled) {
          setCatalogRegions(catalog.regions);
          setCatalogSites(catalog.sites);
        }
      } catch {
        if (!cancelled) {
          setCatalogRegions([]);
          setCatalogSites([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (authEnabled && !authResolved) {
      return undefined;
    }

    if (!currentUserEmail) {
      setCurrentUser(null);
      setAuthorizationResolved(true);
      return undefined;
    }

    (async () => {
      setAuthorizationResolved(false);
      try {
        const found = await resolveAuthorizedUser(currentUserEmail);
        if (!cancelled) {
          setCurrentUser(previous => {
            if (
              previous &&
              previous.email?.trim().toLowerCase() === found.email?.trim().toLowerCase() &&
              previous.name === found.name &&
              previous.role === found.role &&
              previous.status === found.status
            ) {
              return previous;
            }
            return found;
          });
          setAcessoRecusado(null);
          setAuthorizationResolved(true);
        }
      } catch (error) {
        if ((error as Error)?.message === DIRECTORY_FETCH_FAILED) {
          if (!cancelled) {
            setAuthorizationResolved(true);
          }
          return;
        }
        // Antes do logout: ele dispara a troca de e-mail, que cancela esta rodada.
        if (!cancelled) {
          setAcessoRecusado(mensagemDeErro(error, 'Não foi possível confirmar o seu acesso. Procure o administrador do sistema.'));
        }
        await logoutFirebaseAuth().catch(() => undefined);
        if (!cancelled) {
          setCurrentUser(null);
          setCurrentUserEmailState('');
          setAuthorizationResolved(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authEnabled, authResolved, currentUserEmail]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (currentUserEmail) {
      window.localStorage.setItem('serv3-user-email', currentUserEmail);
    } else {
      window.localStorage.removeItem('serv3-user-email');
    }
  }, [currentUserEmail]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const userName = String(currentUser?.name || '').trim();
    if (userName) {
      window.localStorage.setItem('serv3-user-name', userName);
    } else if (!currentUserEmail) {
      window.localStorage.removeItem('serv3-user-name');
    }
  }, [currentUser?.name, currentUserEmail]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('serv3-current-view', currentView);
  }, [currentView]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', theme);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('serv3-theme', theme);
    }
  }, [theme]);

  const tickets = allTickets;

  useEffect(() => {
    if (tickets.length === 0) {
      if (activeTicketId !== '') setActiveTicketId('');
      return;
    }
    if (!tickets.some(ticket => ticket.id === activeTicketId)) {
      setActiveTicketId(tickets[0].id);
    }
  }, [tickets, activeTicketId]);

  const updateTicket = (id: string, updates: Partial<Ticket>, options?: TicketUpdateOptions): Promise<boolean> => {
    const previousTicket = allTickets.find(ticket => ticket.id === id);
    if (!previousTicket) return Promise.resolve(false);

    const nextTicket: Ticket = { ...previousTicket, ...updates };
    registerPendingTicketUpdate(id, nextTicket);
    setAllTickets(prev => prev.map(ticket => (ticket.id === id ? nextTicket : ticket)));

    // Retorna se PERSISTIU: o chamador (composer) pode aguardar antes de limpar o
    // texto e disparar e-mail — sem isto, uma falha de PATCH perdia a mensagem
    // digitada em silêncio e podia notificar o solicitante de algo que não gravou.
    return (async () => {
      let resposta: Awaited<ReturnType<typeof patchTicketInApi>>;
      try {
        // ⚠️ O AVISO DE ETAPA NÃO SAI MAIS DAQUI (02/12/2026). O servidor o enfileira na
        // mesma transação que grava a etapa; daqui vão só a escolha de avisar e a lista
        // do encerramento. Antes, aba fechada depois do PATCH = aviso perdido.
        resposta = await patchTicketInApi(id, updates, {
          ...(options?.historyTimeEdit ? { historyTimeEdit: options.historyTimeEdit } : {}),
          ...(updates.status && options?.statusDate ? { statusDate: options.statusDate } : {}),
          ...(updates.status && options?.sendEmailUpdate === false ? { avisarSolicitante: false } : {}),
          // A lista só vai com o aviso ligado: desmarcado, ela não serve para nada, e uma
          // lista grande demais faria o servidor recusar o encerramento (auditor).
          ...(updates.status && options?.destinatarios && options?.sendEmailUpdate !== false
            ? { destinatarios: options.destinatarios }
            : {}),
        });
        confirmPendingTicketUpdate(id);
      } catch (error) {
        clearPendingTicketUpdate(id);
        setAllTickets(prev => prev.map(ticket => (ticket.id === id ? previousTicket : ticket)));
        console.error('[updateTicket] Failed to persist update for ticket', id, '— reverted optimistic update.', error);
        return false;
      }

      // Pede a entrega já, sem esperar o cron. Sem `await`: o aviso não segura a tela,
      // e se este pedido se perder o worker entrega.
      if (resposta?.avisoDeEtapa?.agora) {
        void entregarAvisoAgora(id, resposta.avisoDeEtapa.outboxKey);
      }
      return true;
    })();
  };

  const mergeTicketHistoryPage = useCallback((id: string, history: Ticket['history'], nextCursor: string | null) => {
    setAllTickets(prev => prev.map(ticket => {
      if (ticket.id !== id) return ticket;
      const byId = new Map(ticket.history.map(entry => [entry.id, entry]));
      for (const entry of history) byId.set(entry.id, entry);
      return {
        ...ticket,
        history: [...byId.values()].sort((a, b) => a.time.getTime() - b.time.getTime()),
        historyPagination: { nextCursor, isComplete: !nextCursor },
      };
    }));
  }, []);

  /**
   * A OS como uma AÇÃO a devolveu (F2.0b, 03/12/2026): já gravada, sem otimista a reverter.
   * Junta o histórico por id com o da tela — as páginas antigas já carregadas não vêm na
   * resposta — e protege a versão nova contra um poll que saiu ANTES da ação e volta
   * DEPOIS: sem isso a etapa "voltava" até o poll seguinte, o defeito que
   * `confirmPendingTicketUpdate` resolve para o PATCH. A proteção também substitui a de um
   * PATCH anterior da mesma OS (a nota gravada antes da troca), que traz a etapa velha.
   */
  const aplicarOsDaAcao = (ticket: Ticket) => {
    setAllTickets(prev => prev.map(atual => {
      if (atual.id !== ticket.id) return atual;
      const juntada = mergeTicketHistory(atual, ticket);
      // ⚠️ EFEITO COLATERAL DENTRO DO UPDATER, DE PROPÓSITO. A proteção precisa da versão
      // JUNTADA (com as páginas de histórico da tela), e só aqui se lê a lista atual: quem
      // chama tem na closure a lista de antes da ação. É idempotente — o StrictMode rodar
      // o updater duas vezes só regrava o mesmo valor. A saída seria um ref com a lista.
      registerPendingTicketUpdate(ticket.id, juntada);
      confirmPendingTicketUpdate(ticket.id);
      return juntada;
    }));
  };

  // Só a Caixa: a Gestão busca pela OS que ELA mostra (`hooks/useHistoricoDaOs`), não pela ativa.
  useEffect(() => {
    if (currentView !== 'inbox' || !activeTicketId) return;
    const ticket = allTickets.find(item => item.id === activeTicketId);
    if (!precisaDaPrimeiraPagina(ticket) || historyPageRequestsRef.current.has(activeTicketId)) {
      return;
    }

    historyPageRequestsRef.current.add(activeTicketId);
    void fetchTicketHistoryPage(activeTicketId, { limit: 50 })
      .then(page => {
        mergeTicketHistoryPage(activeTicketId, page.history, page.nextCursor);
      })
      .catch(error => {
        console.error('[AppContext] Failed to load active ticket history', activeTicketId, error);
      })
      .finally(() => {
        historyPageRequestsRef.current.delete(activeTicketId);
      });
  }, [activeTicketId, allTickets, currentView, mergeTicketHistoryPage]);

  const addTicket = async (ticket: Ticket, files: File[] = []) => {
    const createdTicket = files.length > 0 ? await createTicketWithFilesInApi(ticket, files) : await createTicketInApi(ticket);
    setAllTickets(prev => [createdTicket, ...prev.filter(item => item.id !== createdTicket.id)]);
    return createdTicket;
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    // Vem ANTES do tracking: é o link que o coordenador da sede abre a partir do
    // e-mail, e ele não tem login. Cair na tela de entrada aqui mataria o desenho
    // inteiro — a troca que elimina o telefonema de verificação é "um toque".
    const tokenDaRevisao = params.get('revisar');
    if (tokenDaRevisao) {
      setTokenDaRevisaoSemanal(tokenDaRevisao);
      setCurrentView('revisao-semanal');
      return;
    }

    // O link da avaliação (01/12/2026): sem login, sem menu, sem a OS.
    const tokenDaAvaliacao = params.get('avaliar');
    if (tokenDaAvaliacao) {
      setTokenDeAvaliacao(tokenDaAvaliacao);
      setCurrentView('avaliar');
      return;
    }

    const tokenDeConfirmacao = params.get('confirmar');
    if (tokenDeConfirmacao) {
      setTokenDeConfirmacaoDaVisita(tokenDeConfirmacao);
      setCurrentView('confirmar-visita');
      return;
    }

    // A OS da sede que a pessoa não abriu, só leitura (A5). Vem ANTES do tracking: se as
    // duas chaves vierem juntas, fica o modo que age menos. Exige login — quem chega
    // sem ele vai para a entrada e volta (App.tsx).
    if (params.has('acompanhar')) {
      setOsParaAcompanhar(normalizarIdDaOs(params.get('acompanhar')));
      setCurrentView('acompanhar');
      return;
    }

    const queryTracking = params.get('tracking');
    const pathMatch = window.location.pathname.match(/^\/tracking\/([^/]+)\/?$/);
    const pathTracking = pathMatch ? decodeURIComponent(pathMatch[1]) : null;
    const initialTracking = queryTracking || pathTracking;

    if (initialTracking) {
      setTrackingTicketToken(initialTracking);
      setCurrentView('tracking');
      return;
    }

    const requestedView = params.get('view');
    const allowedViews: ViewState[] = ['public-form', 'login', 'home', 'inbox', 'os-board', 'gestao', 'finance', 'kpi', 'settings', 'terceiros', 'triagem', 'catalogo', 'audit-logs'];
    if (allowedViews.includes(requestedView as ViewState)) {
      setCurrentView(requestedView as ViewState);
      const requestedTicketId = params.get('ticketId');
      if (requestedTicketId) {
        setActiveTicketId(requestedTicketId);
      }
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const newFilter: InboxFilter = { ...DEFAULT_FILTER };

    if (params.has('status')) newFilter.status = params.get('status')?.split(',') || [];
    if (params.has('priority')) newFilter.priority = params.get('priority')?.split(',') || [];
    if (params.has('region')) newFilter.region = params.get('region')?.split(',') || [];
    if (params.has('site')) newFilter.site = params.get('site')?.split(',') || [];
    if (params.has('type')) newFilter.type = params.get('type')?.split(',') || [];

    setInboxFilterState(newFilter);
  }, []);

  const setInboxFilter = (filter: InboxFilter) => {
    setInboxFilterState(filter);
    const params = new URLSearchParams();

    if (filter.status.length > 0) params.set('status', filter.status.join(','));
    if (filter.priority.length > 0) params.set('priority', filter.priority.join(','));
    if (filter.region.length > 0) params.set('region', filter.region.join(','));
    if (filter.site.length > 0) params.set('site', filter.site.join(','));
    if (filter.type.length > 0) params.set('type', filter.type.join(','));

    const newUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
    window.history.replaceState({}, '', newUrl);
  };

  const navigateTo = (view: ViewState) => {
    setCurrentView(view);
  };

  const setCurrentUserEmail = (email: string) => {
    const normalized = email.trim().toLowerCase();
    setCurrentUserEmailState(normalized);
  };

  const setTheme = (nextTheme: AppThemeId) => {
    if (!APP_THEMES.some(themeOption => themeOption.id === nextTheme)) return;
    setThemeState(nextTheme);
  };

  const login = async (email: string, password: string) => {
    const normalized = email.trim().toLowerCase();
    if (authEnabled) {
      // Cada tentativa começa sem o aviso da anterior (seguranca, R1).
      setAcessoRecusado(null);
      let senhaAceita = false;
      try {
        await loginWithEmailPassword(normalized, password);
        senhaAceita = true;
        const authorizedUser = await resolveAuthorizedUser(normalized);
        setCurrentUserEmail(normalized);
        setCurrentUser(authorizedUser);
      } catch (error) {
        if ((error as Error)?.message === DIRECTORY_FETCH_FAILED) {
          throw new UserFacingError('Não foi possível validar seu acesso agora. Tente novamente em instantes.');
        }
        // ⚠️ A recusa vai para o contexto AQUI, e não só no efeito: com a senha aceita, o App
        // troca o login pelo carregador (o setError da tela cai num componente desmontado) e o
        // logout abaixo cancela a rodada do efeito. Quem chegasse primeiro apagava a mensagem
        // (auditor, 04/12: 0 de 12 logins do Diretor mostraram o aviso).
        if (senhaAceita) {
          setAcessoRecusado(mensagemDeErro(error, 'Não foi possível confirmar o seu acesso. Procure o administrador do sistema.'));
        }
        await logoutFirebaseAuth().catch(() => undefined);
        setCurrentUserEmail('');
        setCurrentUser(null);
        throw error;
      }
    } else {
      throw new UserFacingError('Não foi possível concluir o login neste ambiente. A autenticação do sistema ainda não foi configurada no frontend. Verifique as variáveis VITE_FIREBASE_* da aplicação e publique um novo deploy.');
    }
  };

  const loginWithGoogleAccount = async () => {
    if (!authEnabled) {
      throw new UserFacingError('Login com Google indisponível neste ambiente. A autenticação Firebase ainda não foi configurada no frontend.');
    }

    setAcessoRecusado(null);
    let contaAceita = false;
    try {
      const credential = await loginWithGoogle();
      await credential.user.getIdToken(true);
      const email = credential.user.email?.trim().toLowerCase();
      if (!email) {
        throw new UserFacingError('Não foi possível identificar o e-mail da conta Google utilizada.');
      }
      contaAceita = true;
      const authorizedUser = await resolveAuthorizedUser(email);
      setCurrentUserEmail(email);
      setCurrentUser(authorizedUser);
    } catch (error) {
      if ((error as Error)?.message === DIRECTORY_FETCH_FAILED) {
        throw new UserFacingError('Não foi possível validar seu acesso agora. Tente novamente em instantes.');
      }
      // Mesma corrida do login por senha (ver acima).
      if (contaAceita) {
        setAcessoRecusado(mensagemDeErro(error, 'Não foi possível confirmar o seu acesso. Procure o administrador do sistema.'));
      }
      await logoutFirebaseAuth().catch(() => undefined);
      setCurrentUserEmail('');
      setCurrentUser(null);
      throw error;
    }
  };

  const logout = async () => {
    if (authEnabled) {
      await logoutFirebaseAuth();
    }
    setCurrentUserEmail('');
  };

  const requestPasswordReset = async (email: string) => {
    const normalized = email.trim().toLowerCase();
    await requestPasswordResetInApi(normalized);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    // `acompanhar` fica na URL também no login/entrada: é dele que a volta depois do
    // login tira o ID (App.tsx). Em qualquer outra tela, sai.
    if (currentView === 'acompanhar' && osParaAcompanhar) {
      params.set('acompanhar', osParaAcompanhar);
    } else if (currentView !== 'login' && currentView !== 'landing') {
      params.delete('acompanhar');
    }

    // `?os=` é a OS aberta na Gestão nova (navegacao/url.ts): fica nela e na volta do
    // login, que é como sobrevive ao recarregar com a sessão vencida. Em qualquer outra
    // tela, sai.
    if (currentView !== 'gestao' && currentView !== 'login' && currentView !== 'landing') {
      params.delete(PARAMETRO_DA_OS);
    }

    if (currentView === 'tracking' && trackingTicketToken) {
      params.set('tracking', trackingTicketToken);
      params.delete('view');
    } else {
      params.delete('tracking');
      // Os parâmetros do antigo link de senha (oobCode etc.) continuam sendo limpos:
      // um link velho cai no login com a URL limpa (código de acesso, 12/2026).
      if (currentView === 'public-form' || currentView === 'login') {
        params.delete('mode');
        params.delete('oobCode');
        params.delete('apiKey');
        params.delete('lang');
        params.delete('issuedAt');
        params.set('view', currentView);
      } else {
        params.delete('mode');
        params.delete('oobCode');
        params.delete('apiKey');
        params.delete('lang');
        params.delete('issuedAt');
        params.delete('view');
      }
    }

    const query = params.toString();
    const newUrl = `${window.location.pathname}${query ? `?${query}` : ''}`;
    window.history.replaceState({}, '', newUrl);
  }, [currentView, trackingTicketToken, osParaAcompanhar]);

  return (
    <AppContext.Provider
      value={{
        currentView,
        navigateTo,
        activeTicketId,
        setActiveTicketId,
        trackingTicketToken,
        tokenDeConfirmacaoDaVisita,
        tokenDaRevisaoSemanal,
        tokenDeAvaliacao,
        osParaAcompanhar,
        setOsParaAcompanhar,
        setTrackingTicketToken,
        inboxFilter,
        setInboxFilter,
        osBoardFilter,
        setOsBoardFilter,
        tickets,
        ticketsLoading,
        ticketsError,
        refreshTickets,
        updateTicket,
        mergeTicketHistoryPage,
        aplicarOsDaAcao,
        addTicket,
        currentUser,
        currentUserEmail,
        setCurrentUserEmail,
        login,
        loginWithGoogleAccount,
        requestPasswordReset,
        logout,
        authEnabled,
        authResolved,
        authorizationResolved,
        acessoRecusado,
        theme,
        setTheme,
        availableThemes: APP_THEMES,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (!context) {
    throw new UserFacingError('useAppContext must be used within an AppProvider');
  }
  return context;
}

export const useApp = useAppContext;

