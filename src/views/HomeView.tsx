
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart2, Plus, Users } from 'lucide-react';
import { suspensaVigente } from '../../api/_lib/estadoDaOs.js';
import { useAgora } from '../hooks/useAgora';
import { StatCard } from '../components/ui/StatCard';
import { isTicketOpen } from '../constants/ticketLifecycle';
import { TICKET_STATUS } from '../constants/ticketStatus';
// O cartão CONTA por status (é o que o banco grava) e ABRE a Gestão por etapa (é o
// que a fila filtra). Os dois vocabulários convivem, e misturá-los é o defeito que
// está descrito em `abrirGestao`.
import { ETAPA } from '../../api/_lib/etapas.js';
import { useApp } from '../context/AppContext';
import { fetchCatalog, type CatalogRegion, type CatalogSite } from '../services/catalogApi';
import { getTicketRegionLabel, getTicketSiteLabel } from '../utils/ticketTerritory';
import { bloqueioParaAvancar } from '../utils/statusChangeGuard';
import type { OsBoardFilter } from '../types';

function buildGreetingName(name: string | null | undefined, email: string) {
  if (name) return name;
  return (
    email
      .split('@')[0]
      ?.replace(/[-_.]+/g, ' ')
      ?.replace(/\b\w/g, char => char.toUpperCase()) || 'Usuário'
  );
}

export function HomeView() {
  const { navigateTo, setInboxFilter, setOsBoardFilter, tickets, currentUser, currentUserEmail } = useApp();
  const [selectedRegion, setSelectedRegion] = useState('all');
  const [selectedSite, setSelectedSite] = useState('all');
  const [regions, setRegions] = useState<CatalogRegion[]>([]);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const greetingName = buildGreetingName(currentUser?.name, currentUserEmail);
  const isExecutive = currentUser?.role === 'Admin';
  const canApprove = currentUser?.role === 'Admin';
  const canOperate = currentUser?.role === 'Admin' || currentUser?.role === 'Gestor';
  const hasOperationalActions = canApprove || canOperate;

  const openInboxWithStatus = (statuses: string[]) => {
    setInboxFilter({ status: statuses, priority: [], region: [], site: [], type: [] });
    navigateTo('inbox');
  };

  /**
   * Abre a Gestão já filtrada. Limpa o resto do filtro de propósito: cartão que
   * herda seleção anterior mostra um número na tela inicial e outro na tabela, e
   * quem clicou conclui que o sistema perdeu OS.
   *
   * ⚠️ `status` AQUI É ETAPA, não status do banco (04/09/2026).
   *
   * Os cartões mandavam `TICKET_STATUS.WAITING_BUDGET` ("Aguardando Orçamento"),
   * mas a Gestão compara com `etapaDe(status)` — "Em orçamento". Nunca casava:
   * cinco dos seis cartões que filtram por status abriam uma lista VAZIA, e o único
   * que funcionava era "Nova OS", cujo nome é igual nos dois vocabulários. Quem
   * clicava num número diferente de zero via zero, e é assim que se conclui que o
   * sistema perdeu OS — exatamente o que o parágrafo acima queria evitar.
   *
   * O cartão continua CONTANDO por status (é o que o banco grava); só o que ele
   * manda para a fila virou etapa.
   */
  const abrirGestao = (patch: Partial<OsBoardFilter>) => {
    setOsBoardFilter({
      search: '',
      sede: [],
      macroService: [],
      service: [],
      team: [],
      status: [],
      responsible: [],
      showClosed: false,
      bloqueadas: false,
      agua: false,
      suspensas: false,
      ordem: 'parada',
      ...patch,
    });
    navigateTo('os-board');
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const catalog = await fetchCatalog();
        if (!cancelled) {
          setRegions(catalog.regions);
          setSites(catalog.sites);
        }
      } catch {
        if (!cancelled) {
          setRegions([]);
          setSites([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const availableRegions = useMemo(() => {
    const values: string[] = tickets.map(ticket => getTicketRegionLabel(ticket, regions, sites)).filter((value): value is string => Boolean(value));
    const fallbackValues: string[] = regions.map(region => region.name).filter((value): value is string => Boolean(value));
    const source = values.length ? values : fallbackValues;
    return [...new Set(source)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [regions, sites, tickets]);

  const selectedRegionId = useMemo(() => {
    if (selectedRegion === 'all') return null;
    return regions.find(region => region.name === selectedRegion)?.id || null;
  }, [regions, selectedRegion]);

  const availableSites = useMemo(() => {
    const values: string[] = tickets
      .filter(ticket => selectedRegion === 'all' || getTicketRegionLabel(ticket, regions, sites) === selectedRegion)
      .map(ticket => getTicketSiteLabel(ticket, sites))
      .filter((value): value is string => Boolean(value));
    const fallbackValues: string[] = sites
      .filter(site => selectedRegion === 'all' || !selectedRegionId || site.regionId === selectedRegionId)
      .map(site => site.code || site.name)
      .filter((value): value is string => Boolean(value));
    const source = values.length ? values : fallbackValues;
    return [...new Set(source)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [selectedRegion, selectedRegionId, sites, tickets, regions]);

  useEffect(() => {
    if (selectedRegion !== 'all' && !availableRegions.includes(selectedRegion)) setSelectedRegion('all');
  }, [availableRegions, selectedRegion]);

  useEffect(() => {
    if (selectedSite !== 'all' && !availableSites.includes(selectedSite)) setSelectedSite('all');
  }, [availableSites, selectedSite]);

  const scopedTickets = useMemo(() => {
    return tickets.filter(ticket => {
      if (selectedRegion !== 'all' && getTicketRegionLabel(ticket, regions, sites) !== selectedRegion) return false;
      if (selectedSite !== 'all' && getTicketSiteLabel(ticket, sites) !== selectedSite) return false;
      return true;
    });
  }, [regions, selectedRegion, selectedSite, sites, tickets]);

  /**
   * Os números que o Início mostra passaram a ser os que doem.
   *
   * Eram "Novas OS / Aguardando Orçamento / Aguardando Aprovação / Concluídas" — e a
   * fila dominante não aparecia em nenhum: 97 das 117 OS vivas estão em Parecer
   * Técnico, com mediana de 23 dias. "Aguardando Aprovação" nem clicável era, e
   * aponta para etapas aposentadas.
   *
   * Todos contam na hora, sobre o escopo territorial de quem está olhando.
   */
  /**
   * ⚠️ OS NÚMEROS DO INÍCIO NÃO CONTAM SUSPENSA VIGENTE (decisão do dono, 26/10/2026):
   * é espera declarada, não trabalho. O cartão "Suspensas" mostra quantas são. As
   * listas do solicitante (abaixo) continuam com todas — lá é acompanhamento, não painel.
   */
  const agora = useAgora();
  const ticketsDosNumeros = useMemo(
    () => scopedTickets.filter(ticket => !suspensaVigente(ticket, agora)),
    [scopedTickets, agora]
  );
  const totalSuspensas = scopedTickets.length - ticketsDosNumeros.length;

  const stats = useMemo(() => ({
    novas: ticketsDosNumeros.filter(ticket => ticket.status === TICKET_STATUS.NEW).length,
    aguardandoParecer: ticketsDosNumeros.filter(ticket => ticket.status === TICKET_STATUS.WAITING_TECH_OPINION).length,
    travadas: ticketsDosNumeros.filter(ticket => isTicketOpen(ticket.status) && bloqueioParaAvancar(ticket)).length,
    semResponsavel: ticketsDosNumeros.filter(ticket => isTicketOpen(ticket.status) && !ticket.responsible?.email).length,
  }), [ticketsDosNumeros]);

  /** O trio de entrega, pela mesma regra: cartão zerado não aparece, e trio vazio some. */
  const entregas = useMemo(() => {
    const aguardandoAceite = ticketsDosNumeros.filter(t => t.status === TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL).length;
    const emCampo = ticketsDosNumeros.filter(t => t.status === TICKET_STATUS.IN_PROGRESS).length;
    const finalizadas = ticketsDosNumeros.filter(t => t.status === TICKET_STATUS.CLOSED).length;
    return { aguardandoAceite, emCampo, finalizadas, total: aguardandoAceite + emCampo + finalizadas };
  }, [ticketsDosNumeros]);

  /** Quantos gargalos têm o que mostrar. Zero em todos = a fileira inteira some. */
  const gargalosVisiveis = [
    stats.aguardandoParecer,
    stats.travadas,
    stats.semResponsavel,
    stats.novas,
    totalSuspensas,
  ].filter(quantidade => quantidade > 0).length;

  const executiveNextActions = useMemo(() => {
    if (!hasOperationalActions) return [];
    return [
      canOperate ? {
        key: 'budget',
        // "Cobrar" é verbo de ordem — o oposto da decisão de produto ("o Serv3
        // registra, não cobra"). O cartão constata; quem cobra é gente.
        title: 'Aguardando orçamento',
        subtitle: 'esperando composição financeira.',
        count: ticketsDosNumeros.filter(ticket => ticket.status === TICKET_STATUS.WAITING_BUDGET).length,
        action: () => abrirGestao({ status: [ETAPA.ORCAMENTO] }),
      } : null,
      canOperate ? {
        key: 'payment',
        title: 'Liberar pagamentos',
        subtitle: 'Lançamento ou quitação pendente.',
        count: ticketsDosNumeros.filter(ticket => ticket.status === TICKET_STATUS.WAITING_PAYMENT).length,
        action: () => navigateTo('finance'),
      } : null,
      canOperate ? {
        key: 'execution',
        title: 'Em execução',
        subtitle: 'obra ativa ou aguardando fechamento.',
        count: ticketsDosNumeros.filter(ticket =>
          ticket.status === TICKET_STATUS.WAITING_PRELIM_ACTIONS ||
          ticket.status === TICKET_STATUS.IN_PROGRESS ||
          ticket.status === TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL
        ).length,
        action: () => abrirGestao({ status: [ETAPA.EXECUCAO] }),
      } : null,
    ]
      .filter((item): item is NonNullable<typeof item> => Boolean(item) && item.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }, [canApprove, canOperate, hasOperationalActions, navigateTo, openInboxWithStatus, ticketsDosNumeros]);


  return (
    <div className="flex-1 overflow-y-auto bg-roman-bg p-4 md:p-5 xl:p-6 2xl:p-8">
      <div className="max-w-7xl mx-auto">
        {/* O cabeçalho também perdeu a moldura: ele não se clica, e a borda agora
            significa só isso. O que separa do resto é o espaço e a escala do nome. */}
        <header className="mb-6 px-1">
          {/* O solicitante tem a tela dele desde a F3.11 (`solicitante/MinhasSolicitacoesView`). */}
          <div className="text-[11px] font-serif uppercase tracking-[0.24em] text-roman-text-sub">
            Painel operacional
          </div>
          <h1 className="mt-2 text-[1.65rem] font-serif font-medium text-roman-text-main md:text-[2rem]">Olá, {greetingName}</h1>
          <p className="mt-2 text-sm text-roman-text-sub font-serif italic">
            {isExecutive
              ? 'Visão operacional consolidada por região e sede, com foco em fluxo, decisão e acompanhamento das OS.'
              : 'Aqui está o resumo das suas responsabilidades operacionais de hoje.'}
          </p>
        </header>
        {isExecutive ? (
          <div className="mb-6 grid gap-3 lg:grid-cols-[1fr_220px_220px] lg:items-center">
            {/* Sem caixa: é uma frase de contexto, não um objeto. Medido em 13/08, o
                Início tinha 18 elementos com borda ou sombra e 9 deles dentro de
                outros — moldura em tudo faz tudo pesar igual e nada se destacar.
                Borda aqui passa a significar "isto se clica". */}
            <div className="text-sm text-roman-text-sub px-1 py-2.5">
              Recorte atual: <span className="font-medium text-roman-text-main">{selectedRegion === 'all' ? 'todas as regiões visíveis' : selectedRegion}</span>
              {selectedSite !== 'all' && <span className="font-medium text-roman-text-main"> • {selectedSite}</span>}
            </div>
            <select value={selectedRegion} onChange={event => { setSelectedRegion(event.target.value); setSelectedSite('all'); }} className="border border-roman-border rounded-xl px-3 py-2.5 bg-roman-surface text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary">
              <option value="all">Todas as regiões</option>
              {availableRegions.map(region => <option key={region} value={region}>{region}</option>)}
            </select>
            <select value={selectedSite} onChange={event => setSelectedSite(event.target.value)} className="border border-roman-border rounded-xl px-3 py-2.5 bg-roman-surface text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary">
              <option value="all">Todas as sedes</option>
              {availableSites.map(site => <option key={site} value={site}>{site}</option>)}
            </select>
          </div>
        ) : (
          <div className="mb-6 px-1 text-sm text-roman-text-sub">
            <span className="font-medium text-roman-text-main">Recorte atual:</span> suas solicitações visíveis no sistema
          </div>
        )}

        {/* CARTÃO ZERADO NÃO APARECE.
            Medido em 13/08: o Início mostrava 19 números, 15 sem abrir nada e 8
            zerados. Zero ocupa o mesmo espaço de um problema real e não é nem
            informação nem convite — e uma tela cheia de números que não respondem ao
            clique ensina a pessoa a não clicar.
            É a mesma regra que a faixa de próxima ação já aplica (`NextActionStrip`):
            aviso que aparece sempre vira moldura; sumindo, o silêncio passa a
            significar "nada pendente", e isso é informação. */}
        {gargalosVisiveis === 0 ? (
          <p className="mb-5 border-l-2 border-roman-primary/40 pl-4 font-serif italic text-roman-text-sub">
            Nenhum gargalo agora: nada aguardando parecer, travado, sem responsável ou por triar.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-5">
            {/* Todos abrem a GESTÃO filtrada, não a Inbox. A Inbox é a tela que o dono
                chamou de ameaçadora, e mandar alguém para lá para responder "quais
                estão paradas" é pedir que ela atravesse 3.000 linhas de conversa para
                ver uma lista. */}
            {stats.aguardandoParecer > 0 && (
              <StatCard
                title="Aguardando parecer"
                value={String(stats.aguardandoParecer)}
                subtitle="a fila que segura o resto"
                highlight
                onClick={canOperate ? () => abrirGestao({ status: [ETAPA.ANALISE] }) : undefined}
              />
            )}
            {stats.travadas > 0 && (
              <StatCard
                title="Travadas"
                value={String(stats.travadas)}
                subtitle="falta classificar para avançar"
                onClick={canOperate ? () => abrirGestao({ bloqueadas: true }) : undefined}
              />
            )}
            {stats.semResponsavel > 0 && (
              <StatCard
                title="Sem responsável"
                value={String(stats.semResponsavel)}
                subtitle="ninguém respondendo por elas"
                onClick={canOperate ? () => abrirGestao({ responsible: ['none'] }) : undefined}
              />
            )}
            {stats.novas > 0 && (
              <StatCard
                title="Novas OS"
                value={String(stats.novas)}
                subtitle="ainda não triadas"
                onClick={canOperate ? () => abrirGestao({ status: [ETAPA.NOVA] }) : undefined}
              />
            )}
            {totalSuspensas > 0 && (
              <StatCard
                title="Suspensas"
                value={String(totalSuspensas)}
                subtitle="com motivo e revisão — fora dos números acima"
                onClick={canOperate ? () => abrirGestao({ suspensas: true }) : undefined}
              />
            )}
          </div>
        )}

        {/* Seção sem moldura: o título e o espaço agrupam, a borda fica para o que se
            clica. Antes eram três níveis de borda encaixados — painel, botão e pílula. */}
        {hasOperationalActions && (
          <div className="mb-6">
            <div className="flex items-center gap-2 border-b border-roman-border/70 pb-2">
              <AlertTriangle size={14} className="text-roman-primary" />
              <h2 className="font-serif text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Próximas decisões</h2>
            </div>
            {executiveNextActions.length === 0 ? (
              <p className="pt-4 text-sm text-roman-text-sub font-serif italic">Nenhuma pendência crítica no recorte atual.</p>
            ) : (
              <div className="mt-4 grid grid-cols-1 xl:grid-cols-4 gap-3">
                {executiveNextActions.map(item => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.action}
                    className="rounded-xl border border-roman-border bg-roman-bg px-4 py-4 text-left transition-colors hover:border-roman-primary hover:bg-roman-primary/5"
                  >
                    <div className="font-serif text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Próxima ação</div>
                    <div className="mt-2 text-lg font-medium text-roman-text-main">{item.title}</div>
                    <div className="mt-1 text-sm text-roman-text-sub">{item.subtitle}</div>
                    {/* Era uma pílula com borda DENTRO de um botão com borda. A
                        contagem é texto, não objeto: o número em serifa e cor de
                        destaque pesa mais que a moldura pesava. */}
                    <div className="mt-4 font-serif text-roman-primary">
                      <span className="text-xl leading-none">{item.count}</span>
                      <span className="ml-1 text-[11px] uppercase tracking-[0.18em] text-roman-text-sub">OS</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Estes três também abrem a Gestão filtrada — eram os últimos números do
            Início que não levavam a lugar nenhum.
            A guarda do clique é `canOperate` (Admin/Gestor) e não `isExecutive`: só quem
            acessa a Gestão (`canAccessOsBoard` em App.tsx) pode ser levado até ela. Clique
            para uma tela que não renderiza foi o defeito do botão "Abrir em Financeiro",
            removido em 12/08 por levar sempre ao vazio. */}
        {isExecutive && entregas.total > 0 && (
          <div className="grid grid-cols-2 xl:grid-cols-3 gap-3 mb-5">
            {entregas.aguardandoAceite > 0 && (
              <StatCard
                title="Entrega aguardando aceite"
                value={String(entregas.aguardandoAceite)}
                subtitle="Obras prontas para fechamento"
                // ⚠️ A LISTA VEM MAIS LARGA QUE O NÚMERO, e não há como não vir: a
                // Gestão filtra por etapa, e "aguardando aprovação da manutenção"
                // não é etapa — mora dentro de "Em execução" junto com o resto da
                // obra. Superconjunto com o filtro à vista é pior que exato e
                // melhor que a lista vazia que este cartão abria.
                onClick={canOperate ? () => abrirGestao({ status: [ETAPA.EXECUCAO] }) : undefined}
              />
            )}
            {entregas.emCampo > 0 && (
              <StatCard
                title="Obras em campo"
                value={String(entregas.emCampo)}
                subtitle="Execução ativa agora"
                onClick={canOperate ? () => abrirGestao({ status: [ETAPA.EXECUCAO] }) : undefined}
              />
            )}
            {entregas.finalizadas > 0 && (
              <StatCard
                title="Entregas finalizadas"
                value={String(entregas.finalizadas)}
                subtitle="OS já encerradas"
                // `showClosed` só esconde encerradas quando não há etapa escolhida —
                // filtrar por Concluída já as revela. Ligado mesmo assim para que
                // limpar a etapa na tabela não faça a lista sumir na cara de quem
                // acabou de chegar por este cartão.
                onClick={canOperate ? () => abrirGestao({ status: [ETAPA.CONCLUIDA], showClosed: true }) : undefined}
              />
            )}
          </div>
        )}

        {/* O "Painel por Região" saiu daqui em 13/08.
            Ele era 12 dos 34 números mortos do sistema — 3 regiões × 4 contadores,
            nenhum clicável — e o maior bloco isolado de leitura sem saída. O recorte
            por região/sede continua existindo onde dá para AGIR sobre ele: os filtros
            no topo desta tela e a Gestão. Se voltar, que volte com cada número
            abrindo a lista correspondente. */}
        {isExecutive && (
        <div className="mb-5">
          <div className="xl:max-w-sm">
            <h2 className="font-serif text-[11px] uppercase tracking-[0.24em] text-roman-text-sub mb-3 border-b border-roman-border/70 pb-2">Ações Rápidas</h2>
            <div className="space-y-3">
              <button onClick={() => navigateTo('public-form')} className="w-full text-left px-4 py-3 border border-roman-border rounded-sm hover:border-roman-primary hover:bg-roman-primary/5 transition-colors flex items-center gap-3">
                <Plus size={16} className="text-roman-primary" />
                <span className="font-medium">Registrar Nova OS</span>
              </button>
              {currentUser?.role === 'Admin' && (
                <button onClick={() => navigateTo('settings')} className="w-full text-left px-4 py-3 border border-roman-border rounded-sm hover:border-roman-primary hover:bg-roman-primary/5 transition-colors flex items-center gap-3">
                  <Users size={16} className="text-roman-primary" />
                  <span className="font-medium">Gerenciar Acessos</span>
                </button>
              )}
              {isExecutive && (
                <button onClick={() => navigateTo('kpi')} className="w-full text-left px-4 py-3 border border-roman-border rounded-sm hover:border-roman-primary hover:bg-roman-primary/5 transition-colors flex items-center gap-3">
                  <BarChart2 size={16} className="text-roman-primary" />
                  <span className="font-medium">Ver Indicadores</span>
                </button>
              )}
            </div>
          </div>
        </div>
        )}

      </div>
    </div>
  );
}
