import React, { Component, lazy, ReactNode, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  BarChart2,
  AlertTriangle,
  CalendarCheck,
  DollarSign,
  Home,
  Inbox,
  LogOut,
  Palette,
  RefreshCw,
  Settings,
  Table,
} from 'lucide-react';

import {
  AbrirForaIcon,
  AlertaCirculoIcon,
  AtualizarIcon,
  AvisoIcon,
  CarregandoIcon,
  DocumentoIcon,
  EmailSoltoIcon,
  FecharIcon,
  ImagemIcon,
  ListaIcon,
  MaletaIcon,
  QuadroIcon,
} from './components/icons/src';
import { acao, botaoIcone, linkBotao, tag } from './components/sv/denso';
import { Moldura, type TelaDaMoldura } from './components/sv/Moldura';
import { SidebarIcon } from './components/ui/SidebarIcon';
import { NotificationsPopover } from './components/NotificationsPopover';
import { WhatsNewModal } from './components/WhatsNewModal';
import { podeVerIndicadores } from './constants/acessoIndicadores';
import { CURRENT_RELEASE, hasSeenRelease, markReleaseSeen } from './constants/releaseNotes';
import { useApp } from './context/AppContext';
import { useAttachmentPreview } from './context/AttachmentPreviewContext';
import type { AttachmentPreviewItem } from './context/AttachmentPreviewContext';
import { resolveAttachmentUrl } from './services/attachmentAccess';
import { normalizarIdDaOs } from './services/ticketsApi';
import { useContadorDaTriagem } from './views/triagem/useContadorDaTriagem';
import { mensagemDeErro } from './utils/errorMessage';
import { ViewState } from './types';

const CHUNK_RELOAD_KEY = 'os-chunk-reloaded-once';
function isChunkLoadError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || '');
  const normalized = message.toLowerCase();
  return (
    normalized.includes('failed to fetch dynamically imported module') ||
    normalized.includes('importing a module script failed') ||
    normalized.includes('chunkloaderror') ||
    normalized.includes('loading chunk')
  );
}
function lazyWithAutoRecovery<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const module = await loader();
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      }
      return module;
    } catch (error) {
      if (typeof window !== 'undefined' && isChunkLoadError(error)) {
        const alreadyReloaded = window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1';
        if (!alreadyReloaded) {
          window.sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
          const url = new URL(window.location.href);
          url.searchParams.set('__chunkFix', String(Date.now()));
          window.location.replace(url.toString());
        } else {
          window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
        }
      }
      throw error;
    }
  });
}
const KpiView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/indicadores/IndicadoresView')).IndicadoresView }));
const ConfiguracoesView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/configuracoes/ConfiguracoesView')).ConfiguracoesView }));
const TerceirosView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/terceiros/TerceirosView')).TerceirosView }));
const TriagemView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/triagem/TriagemView')).TriagemView }));
const CatalogoView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/catalogo/CatalogoView')).CatalogoView }));
const TrackingView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/TrackingView')).TrackingView }));
const ConfirmacaoDaVisitaView = lazyWithAutoRecovery(() => import('./views/ConfirmacaoDaVisitaView'));
const RevisaoSemanalView = lazyWithAutoRecovery(() => import('./views/RevisaoSemanalView'));
const AvaliacaoView = lazyWithAutoRecovery(() => import('./views/AvaliacaoView'));
const FinanceiroView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/financeiro/FinanceiroView')).FinanceiroView }));
const HomeView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/HomeView')).HomeView }));
const MinhasSolicitacoesView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/solicitante/MinhasSolicitacoesView')).MinhasSolicitacoesView }));
const InboxView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/InboxView')).InboxView }));
const OsBoardView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/OsBoardView')).OsBoardView }));
const GestaoView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/gestao/GestaoView')).GestaoView }));
const TodayView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/TodayView')).TodayView }));
const SplitLoginView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/SplitLoginView')).SplitLoginView }));
const PublicFormView = lazyWithAutoRecovery(async () => ({ default: (await import('./views/PublicFormView')).PublicFormView }));

export const VIEWS = {
  LANDING: 'landing',
  LOGIN: 'login',
  PUBLIC_FORM: 'public-form',
  HOME: 'home',
  TODAY: 'today',
  INBOX: 'inbox',
  OS_BOARD: 'os-board',
  GESTAO: 'gestao',
  USERS: 'users',
  KPI: 'kpi',
  SETTINGS: 'settings',
  TERCEIROS: 'terceiros',
  TRIAGEM: 'triagem',
  CATALOGO: 'catalogo',
  TRACKING: 'tracking',
  ACOMPANHAR: 'acompanhar',
  CONFIRMAR_VISITA: 'confirmar-visita',
  REVISAO_SEMANAL: 'revisao-semanal',
  AVALIAR: 'avaliar',
  FINANCE: 'finance',
  EMAIL_HEALTH: 'email-health',
  AUDIT_LOGS: 'audit-logs',
} as const;

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Quando muda, o boundary tenta renderizar de novo (ex.: ao trocar de view). */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: unknown) {
     
    console.error('Erro não tratado na view:', error, info);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="flex flex-1 flex-col bg-sv-chao font-sv text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
          <div className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2">
            <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
              <AlertaCirculoIcon size={20} />
              Algo deu errado ao carregar esta tela.
            </b>
            <span>Tente recarregar a página. Se o problema persistir, contate o suporte.</span>
            <button type="button" onClick={() => window.location.reload()} className={`${acao} mt-2`}>
              <AtualizarIcon size={16} />
              Recarregar
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function ViewLoader({ fullScreen = false }: { fullScreen?: boolean }) {
  // ⚠️ A palavra "Carregando" é a âncora do `largura-da-tela` (espera a tela montar).
  return (
    <div
      role="status"
      className={`${fullScreen ? 'h-screen w-full' : 'flex-1'} flex items-center justify-center gap-2 bg-sv-chao font-sv text-[15px] text-sv-tinta-2`}
    >
      <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
      Carregando…
    </div>
  );
}

export default function App() {
  const { attachmentPreview, closeAttachment } = useAttachmentPreview();
  const {
    currentView,
    navigateTo,
    trackingTicketToken,
    tokenDeConfirmacaoDaVisita,
    tokenDaRevisaoSemanal,
    tokenDeAvaliacao,
    osParaAcompanhar,
    setOsParaAcompanhar,
    setActiveTicketId,
    tickets,
    ticketsError,
    refreshTickets,
    updateTicket,
    login,
    loginWithGoogleAccount,
    requestPasswordReset,
    logout,
    currentUser,
    currentUserEmail,
    authEnabled,
    authResolved,
    authorizationResolved,
    acessoRecusado,
    theme,
    setTheme,
    availableThemes,
  } = useApp();

  const themeMenuRef = useRef<HTMLDivElement>(null);
  const attachmentContentRef = useRef<HTMLDivElement>(null);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showAllAttachmentNames, setShowAllAttachmentNames] = useState(false);
  const [resolvedAttachmentItems, setResolvedAttachmentItems] = useState<AttachmentPreviewItem[]>([]);
  const [attachmentResolveLoading, setAttachmentResolveLoading] = useState(false);
  const [attachmentResolveError, setAttachmentResolveError] = useState<string | null>(null);
  const currentRole = currentUser?.role || '';
  const isRequesterRole = currentRole === 'Usuario';
  const canAccessInbox = !isRequesterRole;
  const canAccessOsBoard = currentRole === 'Admin' || currentRole === 'Gestor';
  /**
   * A tela Hoje deixou de ser prévia de Admin — ela é a porta de entrada.
   *
   * Ficou fechada enquanto era experimento, e o preço apareceu na medição de 13/08:
   * a agenda existe COMPLETA (campo, gravação, precedência, tela), e tinha **1 OS
   * com data futura em 181**. Não era desenho ruim nem falta de adesão — os 7
   * gestores, incluindo quem responde por 406 das 1.207 ações dos últimos 90 dias,
   * não enxergavam a tela onde a próxima ação se define.
   *
   * `Usuario` (solicitante, 18 dos 28 cadastrados) continua fora: a agenda é
   * operacional, e a tela dele é o portal de acompanhamento no Início.
   */
  const canAccessToday = currentRole === 'Admin' || currentRole === 'Gestor';

  /**
   * Onde a pessoa cai ao entrar — e para onde volta quando a tela atual é negada.
   *
   * Quem opera cai na agenda; o solicitante cai no portal dele. Derivado do papel de
   * propósito: mandar todo mundo para uma constante foi o que criou o saguão que não
   * levava a lugar nenhum.
   */
  const telaDeEntrada = canAccessToday ? VIEWS.TODAY : VIEWS.HOME;
  const canAccessFinance = currentRole === 'Admin' || currentRole === 'Gestor';
  const canAccessEmailHealth = currentRole === 'Admin';
  const canAccessAudit = currentRole === 'Admin';
  const canAccessKpi = podeVerIndicadores(currentRole);
  const canAccessSettings = currentRole === 'Admin' || currentRole === 'Gestor';
  const canAccessTerceiros = currentRole === 'Admin' || currentRole === 'Gestor';
  // A fila de e-mails soltos (F3.6): as mesmas flags da faixa da Caixa e do servidor.
  const canAccessTriagem = currentRole === 'Admin' || currentRole === 'Gestor';
  // O catálogo técnico (F3.7): as mesmas flags que abrem a aba dele em Configurações.
  const canAccessCatalogo = canAccessSettings;
  const isManagerOrAdmin = currentRole === 'Admin' || currentRole === 'Gestor';

  /**
   * O NÚMERO DA TRIAGEM NO MENU DO TOPO (F3.6). Só se lê nas telas da moldura (fora dela
   * não há menu do topo) e fora da própria Triagem, que devolve o número da lista dela.
   */
  const telaComMenuDoTopo =
    (currentView === VIEWS.HOME && isRequesterRole) ||
    currentView === VIEWS.GESTAO ||
    currentView === VIEWS.KPI ||
    currentView === VIEWS.FINANCE ||
    currentView === VIEWS.TERCEIROS ||
    currentView === VIEWS.CATALOGO ||
    currentView === VIEWS.SETTINGS ||
    currentView === VIEWS.AUDIT_LOGS ||
    currentView === VIEWS.EMAIL_HEALTH;
  const [pendentesDaTriagem, setPendentesDaTriagem] = useContadorDaTriagem(canAccessTriagem && telaComMenuDoTopo);

  // Novidades (patch notes): aparece uma vez por versão, só para Admin/Gestor.
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  useEffect(() => {
    if (isManagerOrAdmin && !hasSeenRelease(CURRENT_RELEASE.version)) {
      setShowWhatsNew(true);
    }
  }, [isManagerOrAdmin]);
  const closeWhatsNew = () => {
    markReleaseSeen(CURRENT_RELEASE.version);
    setShowWhatsNew(false);
  };

  const restrictedViews = useMemo(
    () =>
      new Set<ViewState>(
        [
          !canAccessInbox ? VIEWS.INBOX : null,
          !canAccessToday ? VIEWS.TODAY : null,
          !canAccessOsBoard ? VIEWS.OS_BOARD : null,
          !canAccessOsBoard ? VIEWS.GESTAO : null,
          !canAccessFinance ? VIEWS.FINANCE : null,
          !canAccessEmailHealth ? VIEWS.EMAIL_HEALTH : null,
          !canAccessAudit ? VIEWS.AUDIT_LOGS : null,
          !canAccessKpi ? VIEWS.KPI : null,
          !canAccessSettings ? VIEWS.SETTINGS : null,
          !canAccessTerceiros ? VIEWS.TERCEIROS : null,
          !canAccessTriagem ? VIEWS.TRIAGEM : null,
          !canAccessCatalogo ? VIEWS.CATALOGO : null,
        ].filter(Boolean) as ViewState[]
      ),
    [canAccessInbox, canAccessToday, canAccessOsBoard, canAccessFinance, canAccessEmailHealth, canAccessAudit, canAccessKpi, canAccessSettings, canAccessTerceiros, canAccessTriagem, canAccessCatalogo]
  );
  const initials =
    (currentUser?.name || currentUserEmail || 'RG')
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0]?.toUpperCase() || '')
      .join('') || 'RG';


  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node) && showThemeMenu) {
        setShowThemeMenu(false);
      }
    }

    if (showThemeMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showThemeMenu]);

  useEffect(() => {
    function handleEsc(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (attachmentPreview) closeAttachment();
      if (showThemeMenu) setShowThemeMenu(false);
    }
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [attachmentPreview, closeAttachment, showThemeMenu]);

  useEffect(() => {
    if (!attachmentPreview) return;
    setShowAllAttachmentNames(false);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Always start attachment modal at the top to avoid opening mid-scroll.
    window.requestAnimationFrame(() => {
      if (attachmentContentRef.current) {
        attachmentContentRef.current.scrollTop = 0;
      }
    });
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [attachmentPreview]);

  useEffect(() => {
    let cancelled = false;
    if (!attachmentPreview) {
      setResolvedAttachmentItems([]);
      setAttachmentResolveLoading(false);
      setAttachmentResolveError(null);
      return;
    }

    const rawItems = attachmentPreview.items && attachmentPreview.items.length > 0
      ? attachmentPreview.items
      : [{
          title: attachmentPreview.title,
          type: attachmentPreview.type,
          url: attachmentPreview.url || null,
          ticketId: attachmentPreview.ticketId || null,
          path: attachmentPreview.path || null,
          driveFileId: attachmentPreview.driveFileId || null,
        }];
    const visibleItems = rawItems.filter(item => {
      const fileRef = `${String(item.title || '')} ${String(item.url || '')} ${String(item.path || '')}`.toLowerCase();
      return !fileRef.includes('.gif');
    });

    setAttachmentResolveLoading(true);
    setAttachmentResolveError(null);
    setResolvedAttachmentItems([]);
    void Promise.all(
      visibleItems.map(async item => {
        try {
          const url = await resolveAttachmentUrl(item);
          return { item: { ...item, url }, error: null };
        } catch (error) {
          return {
            item: { ...item, url: null },
            error: mensagemDeErro(error, 'Não foi possível abrir o anexo.'),
          };
        }
      })
    ).then(results => {
      if (cancelled) return;
      setResolvedAttachmentItems(results.map(result => result.item));
      const failed = results.filter(result => result.error);
      if (failed.length > 0) {
        setAttachmentResolveError(
          failed.length === results.length
            ? failed[0].error
            : `${failed.length} anexo(s) não puderam ser carregados.`
        );
      }
      setAttachmentResolveLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [attachmentPreview]);

  useEffect(() => {
    if (authEnabled && (!authResolved || (currentUserEmail && !authorizationResolved))) {
      return;
    }
    if (!currentUser) return;
    if (restrictedViews.has(currentView)) {
      navigateTo(telaDeEntrada);
    }
  }, [authEnabled, authResolved, authorizationResolved, currentUser, currentUserEmail, currentView, navigateTo, restrictedViews, telaDeEntrada]);

  useEffect(() => {
    const reviewerName = currentUser?.name?.trim();
    if (!reviewerName) return;
    const reviewerKey = reviewerName.toLocaleLowerCase('pt-BR');

    tickets
      .filter(ticket => String(ticket.viewingBy?.name || '').trim().toLocaleLowerCase('pt-BR') === reviewerKey)
      .forEach(ticket => {
        updateTicket(ticket.id, { viewingBy: null });
      });
  }, [currentView, currentUser?.name, tickets, updateTicket]);

  useEffect(() => {
    if (currentView === VIEWS.USERS) {
      navigateTo(VIEWS.SETTINGS);
    }
  }, [currentView, navigateTo]);

  useEffect(() => {
    const publicViews = new Set<ViewState>([VIEWS.LANDING, VIEWS.LOGIN, VIEWS.PUBLIC_FORM, VIEWS.TRACKING, VIEWS.CONFIRMAR_VISITA, VIEWS.REVISAO_SEMANAL, VIEWS.AVALIAR]);
    if (authEnabled && (!authResolved || (currentUserEmail && !authorizationResolved))) {
      return;
    }
    if (!currentUser && !publicViews.has(currentView)) {
      const params = new URLSearchParams(window.location.search);
      params.set('redirectView', currentView);
      const query = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
      const timer = window.setTimeout(() => {
        navigateTo(VIEWS.LOGIN);
      }, 900);
      return () => window.clearTimeout(timer);
    }
    // LANDING conta junto com LOGIN desde 13/08: as duas renderizam a MESMA tela de
    // entrada. Sem isto, quem chegou por `/` (o caso normal, e o valor guardado em
    // localStorage) logava com sucesso e ficava preso no próprio formulário, porque o
    // redirecionamento só olhava para LOGIN. Seis E2E caíram por isso.
    if (currentUser && (currentView === VIEWS.LOGIN || currentView === VIEWS.LANDING)) {
      const params = new URLSearchParams(window.location.search);
      const redirectView = params.get('redirectView') || params.get('view');
      if (redirectView === VIEWS.FINANCE || redirectView === VIEWS.INBOX || redirectView === VIEWS.GESTAO || redirectView === VIEWS.SETTINGS || redirectView === VIEWS.TERCEIROS || redirectView === VIEWS.TRIAGEM || redirectView === VIEWS.CATALOGO || redirectView === VIEWS.KPI || redirectView === VIEWS.AUDIT_LOGS) {
        // ⚠️ SÓ A CAIXA LÊ O `ticketId` (F3.9). O do Financeiro vinha do e-mail de pagamento,
        // e nenhum saiu desde set/2026 (medido em produção em 15/12: zero `finance.payment`).
        const requestedTicketId = params.get('ticketId');
        if (requestedTicketId && redirectView === VIEWS.INBOX) {
          setActiveTicketId(requestedTicketId);
        }
        navigateTo(redirectView as ViewState);
      } else if (redirectView === VIEWS.ACOMPANHAR && normalizarIdDaOs(params.get('acompanhar'))) {
        // A volta da leitura só leitura (A5): a tela é fixa e o ID só passa se tiver o
        // formato de OS. Nada da URL vira destino livre (M5).
        setOsParaAcompanhar(normalizarIdDaOs(params.get('acompanhar')));
        navigateTo(VIEWS.ACOMPANHAR);
      } else {
        navigateTo(telaDeEntrada);
      }
    }
  }, [authEnabled, authResolved, authorizationResolved, currentUser, currentUserEmail, currentView, navigateTo, setActiveTicketId, setOsParaAcompanhar, telaDeEntrada]);

  /**
   * A LANDING VIROU O PRÓPRIO LOGIN (13/08).
   *
   * A tela anterior repetia o painel esquerdo do login — mesmo logo, mesmo "Gestão de
   * Manutenção" em serifa com o dourado no itálico — e o único conteúdo dela eram dois
   * cartões: entrar e abrir chamado. As 28 pessoas com acesso pagavam um clique por
   * dia para atravessar uma tela que repetia a seguinte.
   *
   * `LANDING` continua existindo como rota (é o valor guardado em localStorage e o
   * padrão de quem chega deslogado) — só que agora renderiza a mesma coisa que
   * `LOGIN`, sem "Voltar", porque não há para onde voltar.
   */
  if (currentView === VIEWS.LANDING || currentView === VIEWS.LOGIN) {
    if (authEnabled && (!authResolved || (currentUserEmail && !authorizationResolved))) {
      return <ViewLoader fullScreen />;
    }
    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <SplitLoginView
          onLogin={async (email, password) => {
            await login(email, password);
          }}
          onGoogleLogin={async () => {
            await loginWithGoogleAccount();
          }}
          onForgotPassword={async email => {
            await requestPasswordReset(email);
          }}
          onOpenForm={() => navigateTo(VIEWS.PUBLIC_FORM)}
          authEnabled={authEnabled}
          acessoRecusado={acessoRecusado}
        />
      </Suspense>
    );
  }

  if (currentView === VIEWS.PUBLIC_FORM) {
    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <PublicFormView onBack={() => navigateTo(VIEWS.LANDING)} />
      </Suspense>
    );
  }

  if (currentView === VIEWS.AVALIAR && tokenDeAvaliacao) {
    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <AvaliacaoView token={tokenDeAvaliacao} />
      </Suspense>
    );
  }

  if (currentView === VIEWS.REVISAO_SEMANAL && tokenDaRevisaoSemanal) {
    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <RevisaoSemanalView token={tokenDaRevisaoSemanal} />
      </Suspense>
    );
  }

  // Antes de tudo: quem chega por este link não tem login e não deve ver menu.
  if (currentView === VIEWS.CONFIRMAR_VISITA && tokenDeConfirmacaoDaVisita) {
    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <ConfirmacaoDaVisitaView token={tokenDeConfirmacaoDaVisita} />
      </Suspense>
    );
  }

  if (currentView === VIEWS.TRACKING) {
    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <TrackingView ticketToken={trackingTicketToken} onBack={() => navigateTo(canAccessInbox ? VIEWS.INBOX : VIEWS.HOME)} />
      </Suspense>
    );
  }

  // A OS da sede que a pessoa não abriu: mesma página do acompanhamento, SÓ LEITURA, e
  // com login (fora de `publicViews`: sem login, o efeito acima manda para a entrada).
  if (currentView === VIEWS.ACOMPANHAR) {
    if (!currentUser || (authEnabled && (!authResolved || (currentUserEmail && !authorizationResolved)))) {
      return <ViewLoader fullScreen />;
    }
    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <TrackingView ticketToken={null} osSomenteLeitura={osParaAcompanhar} onBack={() => navigateTo(canAccessInbox ? VIEWS.INBOX : VIEWS.HOME)} />
      </Suspense>
    );
  }

  if (authEnabled && (!authResolved || (currentUserEmail && !authorizationResolved))) {
    return <ViewLoader fullScreen />;
  }

  const conteudo = (
    <ErrorBoundary resetKey={currentView}>
      <Suspense fallback={<ViewLoader />}>
        {/* O Usuario tem a tela dele desde a F3.11; o Início antigo fica para os outros até a F3.12. */}
        {currentView === VIEWS.HOME && (isRequesterRole ? <MinhasSolicitacoesView /> : <HomeView />)}
        {currentView === VIEWS.TODAY && canAccessToday && <TodayView />}
        {currentView === VIEWS.INBOX && canAccessInbox && <InboxView />}
        {currentView === VIEWS.OS_BOARD && canAccessOsBoard && <OsBoardView />}
        {currentView === VIEWS.GESTAO && canAccessOsBoard && <GestaoView />}
        {currentView === VIEWS.FINANCE && canAccessFinance && <FinanceiroView />}
        {/* As rotas antigas da Saúde do E-mail e da Auditoria abrem a aba delas em Configurações (F3.8). */}
        {currentView === VIEWS.EMAIL_HEALTH && canAccessEmailHealth && <ConfiguracoesView abaPedida="integracoes" />}
        {currentView === VIEWS.AUDIT_LOGS && canAccessAudit && <ConfiguracoesView abaPedida="auditoria" />}
        {currentView === VIEWS.KPI && canAccessKpi && <KpiView />}
        {currentView === VIEWS.SETTINGS && canAccessSettings && <ConfiguracoesView />}
        {currentView === VIEWS.TERCEIROS && canAccessTerceiros && <TerceirosView />}
        {currentView === VIEWS.TRIAGEM && canAccessTriagem && <TriagemView onContagem={setPendentesDaTriagem} />}
        {currentView === VIEWS.CATALOGO && canAccessCatalogo && <CatalogoView />}
      </Suspense>
    </ErrorBoundary>
  );

  /**
   * A MOLDURA É ESCOLHIDA POR TELA (F3.1, ADR-037): as remodeladas usam a barra do topo;
   * as antigas continuam na lateral até a virada (F3.12), quando a lateral sai inteira.
   * Nada é publicado antes do fim do remodelamento: a mistura só existe em desenvolvimento.
   */
  const usaMoldura =
    (currentView === VIEWS.HOME && isRequesterRole) ||
    currentView === VIEWS.GESTAO ||
    currentView === VIEWS.KPI ||
    currentView === VIEWS.FINANCE ||
    currentView === VIEWS.TERCEIROS ||
    currentView === VIEWS.TRIAGEM ||
    currentView === VIEWS.CATALOGO ||
    currentView === VIEWS.SETTINGS ||
    currentView === VIEWS.AUDIT_LOGS ||
    currentView === VIEWS.EMAIL_HEALTH;
  // O menu do topo responde às MESMAS flags da lateral, na ordem dos protótipos.
  const telasDoTopo = ([
    isRequesterRole && { view: VIEWS.HOME, rotulo: 'Minhas solicitações' },
    canAccessOsBoard && { view: VIEWS.GESTAO, rotulo: 'Gestão' },
    canAccessFinance && { view: VIEWS.FINANCE, rotulo: 'Financeiro' },
    canAccessKpi && { view: VIEWS.KPI, rotulo: 'Indicadores' },
    canAccessTriagem && {
      view: VIEWS.TRIAGEM,
      rotulo: 'Triagem',
      contador: pendentesDaTriagem?.pendentes ?? 0,
      contadorMais: pendentesDaTriagem?.truncado,
      descricao: pendentesDaTriagem?.pendentes
        ? `${pendentesDaTriagem.pendentes}${pendentesDaTriagem.truncado ? ' ou mais' : ''} ${pendentesDaTriagem.pendentes === 1 ? 'mensagem esperando' : 'mensagens esperando'} decisão`
        : undefined,
    },
    canAccessTerceiros && { view: VIEWS.TERCEIROS, rotulo: 'Terceiros' },
    canAccessCatalogo && { view: VIEWS.CATALOGO, rotulo: 'Catálogo' },
    canAccessSettings && { view: VIEWS.SETTINGS, rotulo: 'Configurações' },
  ] as Array<TelaDaMoldura | false>).filter((tela): tela is TelaDaMoldura => Boolean(tela));
  // ⚠️ SAI NA F3.12 (a virada), junto com estas telas: até lá, quem está numa tela
  // remodelada precisa de um caminho para elas (ADR-037, "cuidado de momento").
  const telasAntigas = ([
    canAccessInbox && { view: VIEWS.INBOX, rotulo: 'Caixa de Entrada' },
    canAccessOsBoard && { view: VIEWS.OS_BOARD, rotulo: 'Gestão de OS' },
    canAccessToday && { view: VIEWS.TODAY, rotulo: 'Hoje' },
  ] as Array<TelaDaMoldura | false>).filter((tela): tela is TelaDaMoldura => Boolean(tela));
  const temaSeguinte = availableThemes.find(option => option.id !== theme) ?? availableThemes[0];

  return (
    <>
      {usaMoldura ? (
        <Moldura
          // As rotas antigas que viraram aba acendem Configurações no menu (F3.8).
          telaAtual={currentView === VIEWS.AUDIT_LOGS || currentView === VIEWS.EMAIL_HEALTH ? VIEWS.SETTINGS : currentView}
          telas={telasDoTopo}
          telasAntigas={telasAntigas}
          onIr={view => navigateTo(view as ViewState)}
          nome={currentUser?.name || currentUserEmail || 'Usuário'}
          papel={currentRole === 'Usuario' ? 'Usuário' : currentRole}
          temaSeguinte={{ rotulo: temaSeguinte.label, escuro: temaSeguinte.id === 'dark' }}
          onAlternarTema={() => setTheme(temaSeguinte.id)}
          onSair={() => {
            void logout().finally(() => navigateTo(VIEWS.LANDING));
          }}
        >
          {ticketsError && (
            <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta [--color-roman-primary:var(--sv-azul)] max-md:px-3">
              <span className="flex min-w-0 items-center gap-2">
                <AvisoIcon size={14} className="shrink-0" />
                <span className="truncate">Não foi possível atualizar os tickets. Os dados já carregados foram mantidos.</span>
              </span>
              <button type="button" onClick={() => void refreshTickets()} className={acao}>
                <AtualizarIcon size={16} />
                Tentar novamente
              </button>
            </div>
          )}
          {conteudo}
        </Moldura>
      ) : (
        <div className="relative flex h-screen overflow-hidden bg-roman-bg text-roman-text-main font-sans text-sm">
          <aside className="sticky top-0 flex h-screen w-14 shrink-0 overflow-visible bg-roman-sidebar flex-col py-3 z-[90] border-r border-roman-border">
            <div className="flex items-center justify-center px-2 mb-6">
              <img src="/serv3-placa.svg" alt="Serv3" className="h-8 w-8" />
            </div>
            <nav className="flex flex-col gap-1.5 w-full px-1.5">
              {/* Gestão, Triagem, Terceiros, Catálogo e Configurações abrem na Moldura (F3.1): aqui elas nunca são a tela atual. A Auditoria virou aba de Configurações (F3.8). */}
              {/* O Início virou o portal DO SOLICITANTE e sai da barra de quem opera.
                  Medido em 13/08: para Admin/Gestor/Diretor, 100% do que havia nele era
                  link para outra tela — quatro cartões e três atalhos que abriam a Gestão.
                  Saguão que só aponta para as duas telas onde o trabalho acontece é uma
                  parada a mais no caminho, não uma tela. */}
              {isRequesterRole && (
                <SidebarIcon icon={<Home size={20} />} active={currentView === VIEWS.HOME} onClick={() => navigateTo(VIEWS.HOME)} title="Minhas solicitações" />
              )}
              {canAccessToday && <SidebarIcon icon={<CalendarCheck size={20} />} active={currentView === VIEWS.TODAY} onClick={() => navigateTo(VIEWS.TODAY)} title="Hoje" />}
              {canAccessInbox && (
                <SidebarIcon icon={<Inbox size={20} />} active={currentView === VIEWS.INBOX} onClick={() => navigateTo(VIEWS.INBOX)} title="Caixa de Entrada" />
              )}
              {canAccessOsBoard && <SidebarIcon icon={<Table size={20} />} active={currentView === VIEWS.OS_BOARD} onClick={() => navigateTo(VIEWS.OS_BOARD)} title="Gestão de OS" />}
              {canAccessOsBoard && <SidebarIcon icon={<QuadroIcon size={20} />} active={false} onClick={() => navigateTo(VIEWS.GESTAO)} title="Gestão" />}
              {canAccessFinance && <SidebarIcon icon={<DollarSign size={20} />} active={false} onClick={() => navigateTo(VIEWS.FINANCE)} title="Financeiro" />}
              {canAccessKpi && <SidebarIcon icon={<BarChart2 size={20} />} active={false} onClick={() => navigateTo(VIEWS.KPI)} title="Indicadores" />}
              {canAccessTriagem && <SidebarIcon icon={<EmailSoltoIcon size={20} />} active={false} onClick={() => navigateTo(VIEWS.TRIAGEM)} title="Triagem" />}
              {canAccessTerceiros && <SidebarIcon icon={<MaletaIcon size={20} />} active={false} onClick={() => navigateTo(VIEWS.TERCEIROS)} title="Terceiros" />}
              {canAccessCatalogo && <SidebarIcon icon={<ListaIcon size={20} />} active={false} onClick={() => navigateTo(VIEWS.CATALOGO)} title="Catálogo" />}
              {canAccessSettings && <SidebarIcon icon={<Settings size={20} />} active={false} onClick={() => navigateTo(VIEWS.SETTINGS)} title="Configurações" />}
            </nav>
            <div className="mt-auto flex flex-col gap-3 px-2.5">
              {currentUser?.id && <NotificationsPopover userKey={currentUser.id} />}
              <div className="relative" ref={themeMenuRef}>
                <button
                  onClick={event => {
                    event.stopPropagation();
                    setShowThemeMenu(previous => !previous);
                  }}
                  className={`w-full flex items-center justify-center py-2 transition-colors ${showThemeMenu ? 'text-roman-primary' : 'text-white/70 hover:text-white'}`}
                  title="Temas"
                  aria-label="Temas"
                  aria-expanded={showThemeMenu}
                >
                  <Palette size={16} />
                </button>
                {showThemeMenu && (
                  <div className="fixed left-[4.25rem] bottom-24 z-[220] w-64 rounded-xl border border-roman-border bg-roman-surface p-2.5 shadow-2xl">
                    <p className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-wide text-roman-text-sub">Temas</p>
                    <div className="space-y-1">
                      {availableThemes.map(option => {
                        const selected = theme === option.id;
                        return (
                          <button
                            key={option.id}
                            onClick={() => {
                              setTheme(option.id);
                              setShowThemeMenu(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-sm px-2.5 py-2 text-left text-xs transition-colors ${selected ? 'bg-roman-primary/15 text-roman-primary' : 'text-roman-text-main hover:bg-roman-bg'}`}
                          >
                            <span>{option.label}</span>
                            {selected && <span className="text-[11px] font-semibold uppercase tracking-wide">Ativo</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              <button onClick={() => { void logout().finally(() => navigateTo(VIEWS.LANDING)); }} className="flex items-center justify-center text-white/70 hover:text-white transition-colors py-2" title="Sair" aria-label="Sair">
                <LogOut size={16} />
              </button>
              <div className="flex items-center justify-center rounded-xl border border-white/10 bg-roman-sidebar-light px-1.5 py-1.5" title={`Logado como: ${currentUser?.name || currentUserEmail || 'Usuário'}`}>
                <div className="w-8 h-8 rounded-full bg-roman-sidebar border border-roman-primary/30 flex items-center justify-center text-roman-primary font-serif font-medium text-xs">
                  {initials}
                </div>
              </div>
            </div>
          </aside>

          <main className="flex-1 min-h-0 flex flex-col min-w-0 overflow-hidden">
            {ticketsError && (
              <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-roman-primary/35 bg-roman-primary/12 px-3 py-2 text-xs text-roman-text-main md:px-4">
                <div className="flex min-w-0 items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span className="truncate">
                    Não foi possível atualizar os tickets. Os dados já carregados foram mantidos.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshTickets()}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-sm border border-roman-primary/35 bg-roman-surface px-2.5 font-medium hover:bg-roman-primary/12"
                >
                  <RefreshCw size={14} />
                  Tentar novamente
                </button>
              </div>
            )}
            {conteudo}
          </main>
        </div>
      )}

      {/* O modal antigo herda a fonte e a cor da moldura antiga; fora dela, recebe as mesmas aqui. */}
      <div className="font-sans text-sm text-roman-text-main">
        <WhatsNewModal isOpen={showWhatsNew} onClose={closeWhatsNew} />
      </div>

      {attachmentPreview && (() => {
        const attachmentItems = resolvedAttachmentItems;
        const previewUrl = attachmentItems[0]?.url || null;
        const visibleAttachmentNames = showAllAttachmentNames ? attachmentItems : attachmentItems.slice(0, 6);
        const hasMoreAttachmentNames = attachmentItems.length > 6;
        const IconeDoAnexo = attachmentPreview.type === 'image' ? ImagemIcon : DocumentoIcon;

        // O visualizador de anexo, na Sinalização de Obra desde a F3.1 (mesmo comportamento:
        // Esc e clique fora fecham, abre no topo, avisa o anexo que não carregou).
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 md:p-8"
            onClick={event => {
              if (event.target === event.currentTarget) closeAttachment();
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Visualizador de anexo"
          >
            <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa font-sv text-[14px] leading-[1.45] text-sv-tinta shadow-[0_12px_32px_var(--sv-sombra)] [--color-roman-primary:var(--sv-azul)] md:h-[82vh]">
              <div className="flex items-start gap-3 border-b border-sv-regua px-[18px] pb-3 pt-3.5">
                <IconeDoAnexo size={20} className="mt-1 shrink-0 text-sv-tinta-2" />
                <h2 className="min-w-0 flex-1 font-placa text-[22px] font-extrabold leading-tight [overflow-wrap:anywhere]">{attachmentPreview.title}</h2>
                <button type="button" onClick={closeAttachment} className={`${botaoIcone} -mr-1.5`} aria-label="Fechar (Esc)" title="Fechar (Esc)">
                  <FecharIcon size={16} />
                </button>
              </div>
              {attachmentItems.length > 1 && (
                <div className="border-b border-sv-regua bg-sv-chao px-[18px] py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {visibleAttachmentNames.map((item, index) => (
                      <span key={`${item.title}-${index}`} className={`${tag} h-auto min-h-[22px] py-0.5 [overflow-wrap:anywhere]`}>
                        {item.title}
                      </span>
                    ))}
                  </div>
                  {hasMoreAttachmentNames && (
                    <button
                      type="button"
                      onClick={() => setShowAllAttachmentNames(current => !current)}
                      className={`${linkBotao} mt-1.5 text-[13px]`}
                    >
                      {showAllAttachmentNames ? 'Mostrar menos' : `Ver todos (${attachmentItems.length})`}
                    </button>
                  )}
                </div>
              )}
              {attachmentResolveError && (
                <div className="flex items-start gap-2 border-b border-sv-regua px-[18px] py-1.5 text-[13px] text-sv-tinta" role="alert">
                  <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{attachmentResolveError}</span>
                </div>
              )}
              <div ref={attachmentContentRef} className="flex-1 overflow-auto bg-sv-chao p-6">
                {attachmentResolveLoading ? (
                  <div role="status" className="flex h-full items-center justify-center gap-2 text-[15px] text-sv-tinta-2">
                    <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
                    Carregando anexo…
                  </div>
                ) : attachmentPreview.type === 'image' && attachmentItems.some(item => item.url) ? (
                  <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
                    {attachmentItems.map((item, index) => (
                      <div key={`${item.title}-${index}`} className="overflow-hidden rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa">
                        <div className="border-b border-sv-regua px-3 py-2 text-[13px] font-semibold [overflow-wrap:anywhere]">{item.title}</div>
                        {item.url ? (
                          <img
                            src={item.url}
                            alt={item.title}
                            className="max-h-[60vh] w-full bg-sv-chao object-contain"
                          />
                        ) : (
                          <div className="flex h-80 items-center justify-center text-sv-tinta-2">Pré-visualização indisponível</div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : attachmentPreview.type === 'pdf' && previewUrl ? (
                  <iframe
                    title={attachmentPreview.title}
                    src={previewUrl}
                    className="h-full w-full border-2 border-sv-regua-forte bg-sv-placa"
                  />
                ) : attachmentPreview.type === 'image' ? (
                  <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-sv-tinta-2">
                    <ImagemIcon size={20} />
                    <p className="text-[15px] font-semibold text-sv-tinta">Pré-visualização indisponível</p>
                    <p className="text-[13px] [overflow-wrap:anywhere]">{attachmentPreview.title}</p>
                  </div>
                ) : (
                  <div className="grid max-w-[60ch] justify-items-start gap-1.5 text-[15px] text-sv-tinta-2">
                    <b className="text-[18px] text-sv-tinta">Prévia indisponível</b>
                    <p>O arquivo não pôde ser renderizado no navegador.</p>
                    {previewUrl && (
                      <a href={previewUrl} target="_blank" rel="noreferrer" className={`${linkBotao} gap-1.5`}>
                        <AbrirForaIcon size={14} />
                        Abrir arquivo em nova aba
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
