import { useNovidadesDaTela } from '../../novidades/estado';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  AbrirForaIcon,
  AdicionarIcon,
  AlertaCirculoIcon,
  AtualizarIcon,
  CarregandoIcon,
  EstrelaIcon,
  FecharIcon,
  FiltrosIcon,
  OkCirculoIcon,
  PausaIcon,
} from '../../components/icons/src';
import { BuscaDaMoldura } from '../../components/sv/Moldura';
import { acao, acaoPrincipal, linkBotao, numeroDaPlaca, placaFiltro, placaLeve } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useAgora } from '../../hooks/useAgora';
import { useAtalhosDaLista } from '../../hooks/useAtalhosDaLista';
import { lerBuscaDaUrl, tirarBuscaDaUrl } from '../../navegacao/url';
import { fetchCatalog, type CatalogSite } from '../../services/catalogApi';
import type { Ticket } from '../../types';
import { ORDEM_DAS_ETAPAS_PUBLICAS } from '../../utils/etapaPublica';
import { repairMojibake } from '../../utils/text';
import { getTicketSiteLabel } from '../../utils/ticketTerritory';
import { MenuDeFiltro } from '../configuracoes/MenuDeFiltro';
import { PublicFormView } from '../PublicFormView';
import {
  SEM_FILTRO,
  acompanhamentoVencido,
  dataBR,
  desdeDe,
  emEsperaAte,
  estaEncerrada,
  etapaPublicaDe,
  faixaDoSolicitante,
  haQuantoTempo,
  localDe,
  ordenar,
  pedidoDe,
  podeAgirNaOs,
  recortar,
  urlDoAcompanhamento,
  type FiltrosDoSolicitante,
  type Pedido,
} from './regras';

/**
 * MINHAS SOLICITAÇÕES — a tela do perfil Usuario (F3.11, na moldura do topo). Desenho:
 * `.impeccable/prototipo/minhas-solicitacoes.html`, aprovado pelo dono em 16/12/2026.
 *
 * Substitui o ramo `isRequester` do `HomeView` ("Painel de Tickets da Minha Estrutura"):
 * uma tabela de 880px que rolava de lado, com o status INTERNO e a data de ABERTURA
 * chamada de "Atualizado". Agora: o que só ele pode fazer no topo ("Precisa de você"),
 * a etapa com o nome público (o mesmo do acompanhamento), há quanto tempo está nela e
 * uma lista só, com as abertas paradas há mais tempo primeiro.
 *
 * ⚠️ SEM CAMPO NOVO e sem mudança no servidor: tudo o que a tela lê já vem na projeção
 * do Usuario (`api/_lib/projecaoDaOs.js`). Orçado, realizado e nota interna não chegam,
 * e a tela não os pede.
 *
 * ⚠️ A REGRA A5 NÃO MUDA: a OS dele abre `?tracking=<chave>` (valida, responde, avalia);
 * a do colega abre `?acompanhar=<ID>`, só leitura. Quem nega é o servidor; aqui o botão
 * só diz a verdade sobre o que vai abrir.
 */

const girando = 'animate-spin motion-reduce:animate-none';
const vazioCss = 'grid max-w-[72ch] content-start justify-items-start gap-1.5 px-[18px] py-10 text-[15px] text-sv-tinta-2 max-md:px-3';
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const juntar = (itens: string[]) => (itens.length <= 1 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`);

const ROTULO_DO_PEDIDO: Record<Pedido, string> = { validar: 'Validar a entrega', avaliar: 'Avaliar' };
const AJUDA_DA_MINHA = 'Abre o acompanhamento numa nova aba';
// A OS é dele, mas o link venceu (30 dias depois de encerrar): o servidor responde 410 a ele.
const AJUDA_VENCIDA = 'O link desta OS venceu: ela foi encerrada há mais de 30 dias. Abre só para leitura, numa nova aba.';
const AJUDA_SO_LEITURA = 'Só quem abriu a OS pode validar a entrega, responder ou avaliar. Abre numa nova aba.';

export function MinhasSolicitacoesView() {
  const { tickets, ticketsLoading, ticketsError, refreshTickets, currentUser } = useApp();
  const agora = useAgora();
  const [tela, setTela] = useState<'lista' | 'form'>('lista');
  const [recemCriada, setRecemCriada] = useState<string | null>(null);
  // A busca do topo dos Indicadores (`?busca=`, 17/12) chega aqui uma vez e sai da URL.
  const [busca, setBusca] = useState(lerBuscaDaUrl);
  useEffect(() => tirarBuscaDaUrl(), []);
  const [filtros, setFiltros] = useState<FiltrosDoSolicitante>(SEM_FILTRO);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [sites, setSites] = useState<CatalogSite[]>([]);

  const raizRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const novaRef = useRef<HTMLButtonElement>(null);
  const voltouDoForm = useRef(false);
  const ultimoAbrir = useRef({ id: '', t: 0 });

  useEffect(() => {
    let cancelado = false;
    fetchCatalog()
      .then(resposta => {
        if (!cancelado) setSites(resposta.sites);
      })
      // Sem o catálogo, a sede sai do texto gravado na OS (`getTicketSiteLabel`).
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, []);

  useAtalhosDaLista({
    ativo: tela === 'lista',
    raizRef,
    buscaRef,
    total: 0,
    onMover: () => undefined,
    onAbrir: () => undefined,
  });

  // ── Dados ────────────────────────────────────────────────────────────────────
  const sedeDe = useMemo(() => {
    const cache = new Map<string, string>();
    return (ticket: Ticket) => {
      if (!cache.has(ticket.id)) cache.set(ticket.id, getTicketSiteLabel(ticket, sites));
      return cache.get(ticket.id)!;
    };
  }, [sites]);

  const sedes = useMemo(() => [...new Set(tickets.map(sedeDe))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [tickets, sedeDe]);
  const variasSedes = sedes.length > 1;
  const nMinhas = tickets.filter(t => t.minha).length;
  const temDosDois = nMinhas > 0 && nMinhas < tickets.length;
  const faixa = useMemo(() => faixaDoSolicitante(tickets, agora), [tickets, agora]);
  const lista = useMemo(() => ordenar(recortar(tickets, filtros, busca, sedeDe)), [tickets, filtros, busca, sedeDe]);
  const abertas = lista.filter(t => !estaEncerrada(t));
  const encerradas = lista.filter(estaEncerrada);

  const opcoesDeEtapa = useMemo(() => {
    const contas = new Map<string, number>();
    for (const t of tickets) contas.set(etapaPublicaDe(t), (contas.get(etapaPublicaDe(t)) || 0) + 1);
    const conhecidas = ORDEM_DAS_ETAPAS_PUBLICAS.filter(e => contas.has(e));
    const outras = [...contas.keys()].filter(e => !ORDEM_DAS_ETAPAS_PUBLICAS.includes(e)).sort();
    return [...conhecidas, ...outras].map(e => ({ valor: e, rotulo: e, conta: contas.get(e) }));
  }, [tickets]);
  const opcoesDeSede = useMemo(
    () => sedes.map(s => ({ valor: s, rotulo: s, conta: tickets.filter(t => sedeDe(t) === s).length })),
    [sedes, tickets, sedeDe]
  );

  const nFiltros = (temDosDois && !(filtros.minhas && filtros.colegas) ? 1 : 0) + (filtros.etapa.length ? 1 : 0) + (variasSedes && filtros.sede.length ? 1 : 0);
  const termo = busca.trim();

  const carregando = ticketsLoading && tickets.length === 0;
  const falhou = !ticketsLoading && Boolean(ticketsError) && tickets.length === 0;
  const bloqueado = carregando || falhou;

  // Voltando do formulário: o foco volta ao "Nova solicitação" e a OS nova entra à vista.
  useEffect(() => {
    if (tela !== 'lista' || !voltouDoForm.current) return;
    voltouDoForm.current = false;
    novaRef.current?.focus({ preventScroll: true });
    if (recemCriada) document.querySelector(`tr[data-os="${CSS.escape(recemCriada)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [tela, recemCriada]);

  // No formulário, o "Minhas solicitações" do menu do topo é o Voltar dele (pergunta antes
  // de descartar o que foi escrito). A tela já é a atual: sem isto o clique não fazia nada.
  useEffect(() => {
    if (tela !== 'form') return;
    const noMenu = (event: globalThis.MouseEvent) => {
      if (!(event.target as Element | null)?.closest('nav[aria-label="Telas"] button[aria-current="page"]')) return;
      event.preventDefault();
      event.stopPropagation();
      document.querySelector<HTMLButtonElement>('[data-voltar-do-formulario]')?.click();
    };
    document.addEventListener('click', noMenu, true);
    return () => document.removeEventListener('click', noMenu, true);
  }, [tela]);

  // ── Ações ────────────────────────────────────────────────────────────────────
  const abrir = (ticket: Ticket) => {
    // Duplo clique no mesmo botão (ou na linha) não abre uma segunda aba.
    const t = Date.now();
    if (ultimoAbrir.current.id === ticket.id && t - ultimoAbrir.current.t < 1500) return;
    ultimoAbrir.current = { id: ticket.id, t };
    window.open(urlDoAcompanhamento(ticket, agora), '_blank', 'noopener,noreferrer');
  };

  /** A linha inteira abre; o botão é o alvo do teclado. Texto selecionado não abre. */
  const cliqueNaLinha = (event: MouseEvent, ticket: Ticket) => {
    if ((event.target as HTMLElement).closest('button, a, input, label')) return;
    if (window.getSelection()?.toString()) return;
    abrir(ticket);
  };

  const limparTudo = () => {
    setFiltros(SEM_FILTRO);
    setBusca('');
    buscaRef.current?.focus();
  };

  const mudar = (mudou: Partial<FiltrosDoSolicitante>) => setFiltros(f => ({ ...f, ...mudou }));

  useNovidadesDaTela('minhas', tela === 'lista' && !carregando && !falhou);

  if (tela === 'form') {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
        <PublicFormView
          logado={{
            nome: currentUser?.name || '',
            email: currentUser?.email || '',
            siteIds: currentUser?.siteIds,
            regionIds: currentUser?.regionIds,
          }}
          onBack={criada => {
            if (criada) setRecemCriada(criada);
            voltouDoForm.current = true;
            setTela('lista');
          }}
        />
      </div>
    );
  }

  // ── Desenho ──────────────────────────────────────────────────────────────────
  const rotuloDaAcao = (ticket: Ticket) => {
    const pedido = pedidoDe(ticket, agora);
    if (pedido) return ROTULO_DO_PEDIDO[pedido];
    return podeAgirNaOs(ticket, agora) ? 'Abrir' : 'Ver (só leitura)';
  };
  const iconeDaAcao = (rotulo: string) =>
    rotulo === 'Validar a entrega' ? <OkCirculoIcon size={16} /> : rotulo === 'Avaliar' ? <EstrelaIcon size={16} /> : <AbrirForaIcon size={16} />;

  const botaoDeAbrir = (ticket: Ticket, principal: boolean) => {
    const rotulo = rotuloDaAcao(ticket);
    const assunto = repairMojibake(ticket.subject || '');
    return (
      <button
        type="button"
        onClick={() => abrir(ticket)}
        title={podeAgirNaOs(ticket, agora) ? AJUDA_DA_MINHA : ticket.minha && acompanhamentoVencido(ticket, agora) ? AJUDA_VENCIDA : AJUDA_SO_LEITURA}
        aria-label={`${rotulo}: ${ticket.id}, ${assunto} (abre numa nova aba)`}
        className={principal ? acaoPrincipal : `${acao} h-[30px] border-[1.5px] border-sv-tinta-3 hover:border-sv-regua-forte`}
      >
        {iconeDaAcao(rotulo)}
        {rotulo}
      </button>
    );
  };

  const resumo = () => {
    if (tickets.length === 0) return 'Nenhuma OS ainda';
    const nAbertas = tickets.filter(t => !estaEncerrada(t)).length;
    const minhasAbertas = tickets.filter(t => t.minha && !estaEncerrada(t)).length;
    return (
      <>
        <b className="font-semibold tabular-nums text-sv-tinta">{plural(nAbertas, 'aberta', 'abertas')}</b>, <span className="tabular-nums">{minhasAbertas}</span> por você
        {' · '}
        <span className="tabular-nums">{plural(tickets.length - nAbertas, 'encerrada', 'encerradas')}</span>
        {' · '}
        {variasSedes ? `sedes ${juntar(sedes)}` : `sede ${sedes[0]}`}
        {faixa.length === 0 && ' · nada esperando por você'}
        {lista.length !== tickets.length && (
          <>
            {' · '}mostrando <span className="tabular-nums">{lista.length}</span> de <span className="tabular-nums">{tickets.length}</span>
          </>
        )}
      </>
    );
  };

  const th = 'sticky top-0 z-[1] whitespace-nowrap border-b-2 border-sv-regua-forte bg-sv-chao px-2 pb-1.5 pt-2 text-left text-[12.5px] font-semibold text-sv-tinta-2';
  const nColunas = variasSedes ? 7 : 6;

  const linha = (ticket: Ticket) => {
    const encerrada = estaEncerrada(ticket);
    const nova = ticket.id === recemCriada;
    const desde = desdeDe(ticket);
    const espera = encerrada ? null : emEsperaAte(ticket, agora);
    const assunto = repairMojibake(ticket.subject || '') || '—';
    const local = localDe(ticket);
    const td = `h-12 border-b border-sv-regua px-2 py-1 align-middle max-md:block max-md:h-auto max-md:border-0 max-md:p-0 ${nova ? 'bg-sv-azul-claro' : 'group-hover:bg-sv-placa'}`;
    return (
      <tr
        key={ticket.id}
        data-os={ticket.id}
        data-nova={nova || undefined}
        onClick={event => cliqueNaLinha(event, ticket)}
        className={`group cursor-pointer max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-[3px] max-md:border-b max-md:border-sv-regua max-md:px-3 max-md:pb-3 max-md:pt-2.5 ${nova ? 'max-md:bg-sv-azul-claro' : ''}`}
      >
        <td className={`${td} pl-[18px] max-md:col-start-1 max-md:row-start-1`}>
          <span title={assunto} className="line-clamp-2 max-w-[60ch] font-medium [overflow-wrap:anywhere] max-md:max-w-none">
            {assunto}
          </span>
          <span className="block text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">
            {local || 'Local não informado'}
            <span className="hidden tabular-nums max-xl:inline max-md:hidden"> · {ticket.id}</span>
            {variasSedes && <span className="hidden max-md:inline"> · {sedeDe(ticket)}</span>}
          </span>
        </td>
        <td className={`${td} max-md:col-start-1 max-md:row-start-2 max-md:mt-1`}>
          <span className={`font-placa text-[14.5px] font-semibold leading-tight tracking-[0.02em] ${encerrada ? 'text-sv-tinta-2' : ''}`}>
            {etapaPublicaDe(ticket)}
          </span>
          {espera && (
            <span className="mt-px flex items-center gap-1.5 text-[13px]">
              <PausaIcon size={14} className="shrink-0 text-sv-azul" />
              em espera até <span className="tabular-nums">{espera}</span>
            </span>
          )}
        </td>
        <td className={`${td} whitespace-nowrap tabular-nums max-md:col-start-2 max-md:row-start-2 max-md:mt-1 max-md:text-right`}>
          <span title={desde ? `${encerrada ? 'Encerrada em' : 'Nesta etapa desde'} ${dataBR(desde)}` : undefined}>
            {haQuantoTempo(desde, agora)}
            {desde && (
              <small className="block text-[12.5px] text-sv-tinta-2 max-md:hidden">
                {encerrada ? 'em' : 'desde'} {dataBR(desde)}
              </small>
            )}
          </span>
        </td>
        <td className={`${td} max-md:col-start-1 max-md:row-start-3 max-md:self-center`}>
          {ticket.minha ? (
            <>
              <b className="font-bold">Você</b>
              <span className="hidden max-md:inline"> abriu</span>
            </>
          ) : (
            <>
              <span className="hidden max-md:inline">Aberta por </span>
              {repairMojibake(ticket.requester || '') || 'um colega'}
            </>
          )}
        </td>
        <td className={`${td} whitespace-nowrap font-placa text-[15px] font-bold tracking-[0.02em] text-sv-tinta-2 tabular-nums max-xl:hidden max-md:col-start-2 max-md:row-start-1 max-md:block! max-md:text-right`}>
          {ticket.id}
        </td>
        {variasSedes && (
          <td className={`${td} whitespace-nowrap font-placa text-[14px] font-bold tracking-[0.05em] max-md:hidden!`}>{sedeDe(ticket)}</td>
        )}
        <td className={`${td} pr-[18px] text-right max-md:col-start-2 max-md:row-start-3`}>{botaoDeAbrir(ticket, Boolean(pedidoDe(ticket, agora)))}</td>
      </tr>
    );
  };

  const grupo = (rotulo: string, itens: Ticket[]) =>
    itens.length > 0 && (
      <tbody className="max-md:block">
        <tr className="max-md:block">
          <th
            colSpan={nColunas}
            scope="colgroup"
            className="border-b border-sv-regua-forte px-2 pb-[5px] pl-[18px] pt-3.5 text-left font-placa text-[15px] font-extrabold uppercase tracking-[0.05em] max-md:block max-md:px-3"
          >
            {rotulo}
            <span className="ml-1.5 font-sv text-[14px] font-semibold normal-case tracking-normal text-sv-tinta-2 tabular-nums">{itens.length}</span>
          </th>
        </tr>
        {itens.map(linha)}
      </tbody>
    );

  const corpo = () => {
    if (carregando) {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-10 text-[15px] text-sv-tinta-2 max-md:px-3">
          <CarregandoIcon size={16} className={girando} />
          Carregando as suas solicitações…
        </div>
      );
    }
    if (falhou) {
      return (
        <div role="alert" className={vazioCss}>
          <b className="inline-flex items-center gap-2 text-[19px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />A lista não carregou.
          </b>
          <span>
            Nada foi alterado: as suas OS continuam registradas e as respostas continuam chegando no seu e-mail. Só não deu para buscar a
            lista agora.
          </span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void refreshTickets()} disabled={ticketsLoading}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (tickets.length === 0) {
      return (
        <div className={vazioCss}>
          <b className="text-[19px] text-sv-tinta">Nenhuma solicitação da sua sede ainda.</b>
          <span>Quando você ou um colega da sua sede abrir uma OS, por e-mail ou por aqui, ela aparece nesta lista com a etapa em que está.</span>
        </div>
      );
    }
    if (lista.length === 0) {
      const semQuem = temDosDois && !filtros.minhas && !filtros.colegas;
      return (
        <div aria-live="polite" className={vazioCss}>
          <b className="text-[19px] text-sv-tinta">Nenhuma OS {termo ? `com “${termo}”` : 'com esses filtros'}.</b>
          <span>{semQuem ? 'Nenhuma das duas opções de “Quem abriu” está marcada.' : 'A busca procura no número, no assunto e no local.'}</span>
          <button type="button" className={`${acao} mt-2`} onClick={limparTudo}>
            <FecharIcon size={16} />
            Limpar filtros e busca
          </button>
        </div>
      );
    }
    return (
      <table className="w-full border-collapse max-md:block">
        <caption className="sr-only">Solicitações da sua sede: abertas, paradas há mais tempo primeiro, e encerradas</caption>
        <thead className="max-md:hidden">
          <tr>
            <th scope="col" className={`${th} pl-[18px]`}>Solicitação</th>
            <th scope="col" className={th}>Etapa</th>
            <th scope="col" className={th}>Há quanto tempo</th>
            <th scope="col" className={th}>Quem abriu</th>
            <th scope="col" className={`${th} max-xl:hidden`}>OS</th>
            {variasSedes && <th scope="col" className={th}>Sede</th>}
            <th scope="col" className={`${th} pr-[18px]`}>
              <span className="sr-only">Ação</span>
            </th>
          </tr>
        </thead>
        {grupo('Abertas', abertas)}
        {grupo('Encerradas', encerradas)}
      </table>
    );
  };

  return (
    <div
      ref={raizRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao max-md:overflow-y-auto font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]"
    >
      <BuscaDaMoldura
        inputRef={buscaRef}
        value={busca}
        onChange={event => setBusca(event.target.value)}
        placeholder="Buscar nº, assunto ou local"
        aria-label="Buscar nas suas solicitações por número da OS, assunto ou local"
      />

      <div className="flex min-h-[50px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-sv-regua bg-sv-placa px-[18px] max-md:px-3 max-md:py-2">
        <h1 className="font-placa text-[22px] font-extrabold uppercase leading-none tracking-[0.03em]">Minhas solicitações</h1>
        <span aria-live="polite" className="text-[14px] text-sv-tinta-2">
          {!bloqueado && resumo()}
        </span>
        <button ref={novaRef} type="button" className={`${acaoPrincipal} ml-auto max-md:ml-0`} onClick={() => setTela('form')}>
          <AdicionarIcon size={16} />
          Nova solicitação
        </button>
      </div>

      {!bloqueado && faixa.length > 0 && (
        <section aria-labelledby="precisa-de-voce" className="shrink-0 border-b-2 border-sv-regua-forte bg-sv-placa">
          <h2
            id="precisa-de-voce"
            className="flex items-center gap-2 px-[18px] pb-[5px] pt-[9px] font-placa text-[17px] font-extrabold uppercase leading-none tracking-[0.05em] max-md:px-3"
          >
            Precisa de você
            <span
              aria-hidden="true"
              className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-[2px] bg-sv-amarelo px-[5px] font-sv text-[14px] font-bold tracking-normal text-sv-sobre-amarelo tabular-nums"
            >
              {faixa.length}
            </span>
            <span className="sr-only">: {plural(faixa.length, 'pedido', 'pedidos')}</span>
          </h2>
          <ul className="m-0 list-none p-0 pb-1">
            {faixa.map(({ ticket, pedido }) => {
              const validar = pedido === 'validar';
              const desde = desdeDe(ticket);
              return (
                <li
                  key={ticket.id}
                  data-pedido={ticket.id}
                  onClick={event => cliqueNaLinha(event, ticket)}
                  className="grid min-h-[46px] cursor-pointer grid-cols-[150px_minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-1 border-t border-sv-regua px-[18px] py-[5px] first:border-t-0 hover:bg-sv-chao max-xl:grid-cols-[130px_minmax(0,1fr)_auto] max-md:grid-cols-[minmax(0,1fr)] max-md:gap-y-0.5 max-md:px-3 max-md:pb-2.5 max-md:pt-2"
                >
                  <span className="whitespace-nowrap font-placa text-[15px] font-bold uppercase tracking-[0.04em]">{ROTULO_DO_PEDIDO[pedido]}</span>
                  <span className="min-w-0 truncate max-md:whitespace-normal">
                    <b className="font-semibold">{repairMojibake(ticket.subject || '')}</b>
                    {localDe(ticket) && <span className="text-sv-tinta-2"> · {localDe(ticket)}</span>}
                    <span className="text-sv-tinta-2 tabular-nums"> · {ticket.id}</span>
                  </span>
                  <span className="whitespace-nowrap text-[13.5px] text-sv-tinta-2 tabular-nums max-xl:hidden max-md:block max-md:whitespace-normal">
                    {validar
                      ? `A equipe concluiu ${haQuantoTempo(desde, agora)}. Confira o serviço.`
                      : `Obra concluída${desde ? ` em ${dataBR(desde)}` : ''}. Sem avaliação.`}
                  </span>
                  <span className="max-md:mt-1 max-md:justify-self-start">{botaoDeAbrir(ticket, true)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!bloqueado && tickets.length > 0 && (
        <div role="group" aria-label="Filtros" className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-sv-regua px-[18px] py-2.5 max-md:px-3 max-md:py-2">
          <button
            type="button"
            className={`${placaLeve} md:hidden`}
            aria-expanded={filtrosAbertos}
            aria-pressed={nFiltros > 0}
            onClick={() => setFiltrosAbertos(a => !a)}
          >
            <FiltrosIcon size={16} />
            Filtros
            {nFiltros > 0 && <span className={numeroDaPlaca}>{nFiltros}</span>}
          </button>
          <div className={`${filtrosAbertos ? 'flex' : 'hidden'} basis-full flex-wrap items-center gap-1.5 md:contents`}>
            {temDosDois && (
              <span role="group" aria-label="Quem abriu" className="inline-flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[13px] text-sv-tinta-2">Quem abriu</span>
                <button type="button" className={placaFiltro} aria-pressed={filtros.minhas} onClick={() => mudar({ minhas: !filtros.minhas })}>
                  Abertas por mim <span className={numeroDaPlaca}>{nMinhas}</span>
                </button>
                <button type="button" className={placaFiltro} aria-pressed={filtros.colegas} onClick={() => mudar({ colegas: !filtros.colegas })}>
                  Por colegas da sede <span className={numeroDaPlaca}>{tickets.length - nMinhas}</span>
                </button>
                <span aria-hidden="true" className="mx-1.5 h-[22px] w-px bg-sv-regua max-md:hidden" />
              </span>
            )}
            <MenuDeFiltro rotulo="Etapa" opcoes={opcoesDeEtapa} marcados={filtros.etapa} onChange={etapa => mudar({ etapa })} />
            {variasSedes && <MenuDeFiltro rotulo="Sede" opcoes={opcoesDeSede} marcados={filtros.sede} onChange={sede => mudar({ sede })} />}
            {(nFiltros > 0 || termo) && (
              <button type="button" className={`${linkBotao} ml-1`} onClick={limparTudo}>
                Limpar
              </button>
            )}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto pb-6 max-md:flex-none max-md:overflow-visible" aria-busy={carregando || undefined}>
        {corpo()}
      </div>
    </div>
  );
}
