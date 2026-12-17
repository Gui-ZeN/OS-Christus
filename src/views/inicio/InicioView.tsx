import { useEffect, useMemo, useState, type ComponentType, type MouseEvent } from 'react';
import {
  AlertaCirculoIcon,
  AmpulhetaIcon,
  AtividadeIcon,
  AtualizarIcon,
  CadeadoIcon,
  CaixasIcon,
  CalendarioIcon,
  CarregandoIcon,
  EmailSoltoIcon,
  EstrelaVaziaIcon,
  MaletaIcon,
  OkCirculoIcon,
  OkDuploIcon,
  PausaIcon,
  PessoaIcon,
  QuadroIcon,
  SetaDireitaIcon,
  TriarIcon,
} from '../../components/icons/src';
import { acao, acaoPrincipal, linkBotao } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useAgora } from '../../hooks/useAgora';
import { useNovidadesDaTela } from '../../novidades/estado';
import { caminhoDaTela, queryComOs } from '../../navegacao/url';
import { fetchCatalog, type CatalogSite } from '../../services/catalogApi';
import type { ViewState } from '../../types';
import { diaMes, linhaDaOs } from '../../utils/linhaDaOs';
import { contarPlacas } from '../gestao/fila';
import { agendaDoInicio, type AcaoDaAgenda } from './agenda';
import { escolhasDaGestaoAoAbrir, numerosDoInicio, queryDaPlaca, type ChaveDoNumero, type ContagemDeSoltos, type NumeroDoInicio } from './numeros';
import { TempoDoInicio, useTempoAgora } from './TempoDoInicio';

/**
 * O INÍCIO (F3.12) — a entrada do Admin e do Gestor: o que precisa de você em poucos
 * números, cada um abrindo a Gestão já filtrada, e as próximas ações numa coluna
 * estreita à direita. Desenho: `.impeccable/prototipo/inicio.html`, aprovado pelo dono.
 *
 * Os números saem das mesmas OS que a Gestão lê (`tickets` do contexto, já recortadas
 * pelo servidor no território de quem entra) e das mesmas regras (`numeros.ts`). Os
 * e-mails soltos chegam pelo App, que já roda o contador da Triagem para o menu.
 *
 * ⚠️ NADA AQUI DECIDE ACESSO. Quem não é Admin nem Gestor nunca chega a esta tela (o App
 * mostra "Minhas solicitações" ao Usuario), e o que cada um vê é decisão do servidor.
 */

interface Props {
  /** O contador da Triagem que o App já mantém para o menu; `null` = ainda não sabe. */
  emailsSoltos: ContagemDeSoltos | null;
}

const FUSO = 'America/Fortaleza';
const LIMITE_DA_SEMANA = 4;

const ICONE: Record<ChaveDoNumero, ComponentType<{ size?: number; className?: string }>> = {
  soltos: EmailSoltoIcon,
  nova: TriarIcon,
  semResponsavel: PessoaIcon,
  travadas: CadeadoIcon,
  minhas: MaletaIcon,
  semAndamento: AmpulhetaIcon,
  validar: OkDuploIcon,
  naoResolvidas: EstrelaVaziaIcon,
  suspensas: PausaIcon,
};

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const hora = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO });
const diaDaSemana = (d: Date) => d.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: FUSO }).replace('.', '');
function dataDeHoje(d: Date) {
  const dia = d.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: FUSO }).replace(/-feira$/, '');
  return `${dia.charAt(0).toUpperCase()}${dia.slice(1)}, ${d.toLocaleDateString('pt-BR', { timeZone: FUSO })}`;
}

const vazioCss = 'grid max-w-[72ch] justify-items-start gap-1.5 px-6 py-10 text-[15px] text-sv-tinta-2 max-md:px-3';

export function InicioView({ emailsSoltos }: Props) {
  const { currentUser, tickets, ticketsLoading, ticketsError, refreshTickets, navigateTo } = useApp();
  const podeVer = currentUser?.role === 'Admin' || currentUser?.role === 'Gestor';
  const agora = useAgora();
  const tempo = useTempoAgora();
  const [semanaAberta, setSemanaAberta] = useState(false);

  // A sigla da sede vem do catálogo, como na Gestão; sem ele, cai no nome gravado na OS.
  const [sites, setSites] = useState<CatalogSite[]>([]);
  useEffect(() => {
    if (!podeVer) return;
    let vivo = true;
    void fetchCatalog()
      .then(catalogo => {
        if (vivo) setSites(catalogo.sites);
      })
      .catch(erro => console.error('Início: o catálogo de sedes não carregou.', erro));
    return () => {
      vivo = false;
    };
  }, [podeVer]);

  const meuEmail = (currentUser?.email || '').trim().toLowerCase();
  const linhas = useMemo(() => tickets.map(t => linhaDaOs(t, sites, agora)), [tickets, sites, agora]);
  const numeros = useMemo(() => numerosDoInicio(linhas, meuEmail, agora, emailsSoltos), [linhas, meuEmail, agora, emailsSoltos]);
  const placas = useMemo(() => contarPlacas(linhas, escolhasDaGestaoAoAbrir(meuEmail)), [linhas, meuEmail]);
  const agenda = useMemo(() => agendaDoInicio(linhas, agora), [linhas, agora]);

  const carregando = ticketsLoading && tickets.length === 0;
  // ⚠️ Lista que não carregou não é "nada esperando por você": isso mentiria.
  const falhou = !ticketsLoading && Boolean(ticketsError) && tickets.length === 0;

  /**
   * Abre a outra tela já filtrada, sem recarregar: grava a query (a Gestão a lê ao montar,
   * como o `?recorte=` dos Indicadores) e troca de tela. Ctrl/meio-clique fica com o
   * navegador: o `href` é o mesmo link, e abre numa aba nova.
   */
  const ir = (query: string, view: ViewState) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${window.location.hash}`);
    navigateTo(view);
  };
  /** O mesmo destino como link (Ctrl/meio-clique): a tela no caminho, o filtro na query. */
  const href = (query: string, view: ViewState) => `${caminhoDaTela(view)}${query}`;

  useNovidadesDaTela('inicio', podeVer && !carregando && !falhou);

  if (!podeVer) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta">
        <div className={vazioCss}>
          <h1 className="text-[18px] font-semibold text-sv-tinta">O Início é do Admin e do Gestor.</h1>
          <p>Seu perfil{currentUser?.role ? ` (${currentUser.role})` : ''} acompanha as próprias solicitações em Minhas solicitações.</p>
        </div>
      </div>
    );
  }

  const irParaGestao = (
    <a href={href('', 'gestao')} onClick={ir('', 'gestao')} className={acaoPrincipal}>
      <QuadroIcon size={16} />
      Ir para a Gestão
    </a>
  );

  // ── Os números ─────────────────────────────────────────────────────────────────
  const linhaDoNumero = (n: NumeroDoInicio) => {
    const Icone = ICONE[n.chave];
    const view: ViewState = n.chave === 'soltos' ? 'triagem' : 'gestao';
    return (
      <li key={n.chave}>
        <a
          href={href(n.query, view)}
          onClick={ir(n.query, view)}
          data-numero={n.chave}
          className="group grid min-h-[62px] w-full grid-cols-[92px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 border-b border-sv-regua px-[18px] py-1.5 text-left text-sv-tinta no-underline hover:bg-sv-placa active:translate-y-px max-[1200px]:grid-cols-[76px_minmax(0,1fr)] max-md:grid-cols-[58px_minmax(0,1fr)] max-md:px-3"
        >
          <span className="text-right font-placa text-[36px] font-extrabold leading-none tracking-[0.01em] tabular-nums max-[1200px]:text-[30px] max-md:text-[28px]">
            {n.valor}
            {n.mais && '+'}
          </span>
          <span className="grid min-w-0 gap-px">
            <b className="inline-flex items-center gap-2 text-[16px] font-semibold">
              <Icone size={16} className="shrink-0 text-sv-tinta-2" />
              {n.rotulo}
            </b>
            <span className="pl-6 text-[13.5px] text-sv-tinta-2">{n.detalhe}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-sv-tinta-2 group-hover:text-sv-tinta max-[1200px]:col-start-2">
            {n.destino}
            <SetaDireitaIcon size={16} />
          </span>
        </a>
      </li>
    );
  };

  const bloco = (grupo: 'triar' | 'acompanhar', titulo: string, Icone: typeof CaixasIcon) => {
    const itens = numeros.filter(n => n.grupo === grupo);
    if (itens.length === 0) return null;
    return (
      <section aria-labelledby={`inicio-${grupo}`}>
        <h2
          id={`inicio-${grupo}`}
          className="flex items-center gap-2.5 border-b-2 border-sv-regua-forte px-[18px] pb-1.5 pt-3.5 font-placa text-[15px] font-extrabold uppercase tracking-[0.05em] max-md:px-3"
        >
          <Icone size={16} />
          {titulo}
        </h2>
        <ul className="list-none p-0">{itens.map(linhaDoNumero)}</ul>
      </section>
    );
  };

  // ── A agenda ───────────────────────────────────────────────────────────────────
  const totalDaAgenda = agenda.vencidas.length + agenda.hoje.length + agenda.semana.length;

  const linhaDaAcao = (a: AcaoDaAgenda, tipo: 'vencidas' | 'hoje' | 'semana') => {
    const query = queryComOs('', a.id);
    const eu = Boolean(a.donoEmail) && a.donoEmail === meuEmail;
    const venceu = tipo === 'vencidas';
    const [grande, pequeno] = venceu
      ? a.diasDeAtraso === 0
        ? [hora(a.quando), 'hoje cedo']
        : [diaMes(a.quando), `há ${plural(a.diasDeAtraso, 'dia', 'dias')}`]
      : tipo === 'hoje'
        ? [hora(a.quando), 'hoje']
        : [diaMes(a.quando), `${diaDaSemana(a.quando)} ${hora(a.quando)}`];
    return (
      <li key={`${a.id}-${a.quando.getTime()}`}>
        <a
          href={href(query, 'gestao')}
          onClick={ir(query, 'gestao')}
          data-os={a.id}
          className="grid w-full grid-cols-[54px_minmax(0,1fr)] gap-x-2.5 border-b border-sv-regua px-4 py-1.5 text-left text-sv-tinta no-underline hover:bg-sv-chao active:translate-y-px"
        >
          <span className={`font-placa text-[14px] font-bold leading-[1.3] tracking-[0.02em] tabular-nums ${venceu ? 'text-sv-vermelho' : ''}`}>
            {grande}
            <small className={`block font-sv text-[12px] font-normal tracking-normal ${venceu ? 'text-sv-vermelho' : 'text-sv-tinta-2'}`}>{pequeno}</small>
          </span>
          <span className="min-w-0">
            <span className="block text-[14px] [overflow-wrap:anywhere]">{a.oQue}</span>
            <span className="block truncate text-[12.5px] text-sv-tinta-2">
              <span className="font-placa text-[13px] font-bold tracking-[0.02em] text-sv-tinta tabular-nums">{a.id}</span> · {a.nome}
            </span>
            {a.dono && <span className="block truncate text-[12.5px] text-sv-tinta-2">{eu ? 'Você' : a.dono}</span>}
          </span>
        </a>
      </li>
    );
  };

  const secao = (tipo: 'vencidas' | 'hoje' | 'semana', titulo: string, lista: AcaoDaAgenda[]) => {
    if (lista.length === 0) return null;
    const mostradas = tipo === 'semana' && !semanaAberta ? lista.slice(0, LIMITE_DA_SEMANA) : lista;
    return (
      <>
        <h3
          id={`inicio-agenda-${tipo}`}
          className={`flex items-baseline gap-1.5 px-4 pb-1 pt-2.5 text-[13px] font-semibold ${tipo === 'vencidas' ? 'text-sv-vermelho' : 'text-sv-tinta-2'}`}
        >
          {titulo} <span className={`tabular-nums ${tipo === 'vencidas' ? '' : 'text-sv-tinta'}`}>{lista.length}</span>
        </h3>
        <ul aria-labelledby={`inicio-agenda-${tipo}`} className="list-none p-0">
          {mostradas.map(a => linhaDaAcao(a, tipo))}
        </ul>
        {tipo === 'semana' && lista.length > LIMITE_DA_SEMANA && (
          <div className="px-4 pb-2 pt-1.5">
            <button type="button" className={linkBotao} aria-expanded={semanaAberta} onClick={() => setSemanaAberta(aberta => !aberta)}>
              {semanaAberta ? 'Mostrar menos' : `Mostrar mais ${lista.length - LIMITE_DA_SEMANA}`}
            </button>
          </div>
        )}
      </>
    );
  };

  const blocoDoTempo = (naAgenda: boolean) =>
    tempo ? (
      <TempoDoInicio
        tempo={tempo}
        osDeAgua={placas.agua}
        hrefDaGoteira={href(queryDaPlaca('agua'), 'gestao')}
        onGoteira={ir(queryDaPlaca('agua'), 'gestao')}
        naAgenda={naAgenda}
      />
    ) : null;

  // ── Corpo ──────────────────────────────────────────────────────────────────────
  const corpo = () => {
    if (carregando) {
      return (
        <div role="status" className={`${vazioCss} inline-flex! items-center gap-2`}>
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Contando as OS do seu território…
        </div>
      );
    }
    if (falhou) {
      return (
        <div role="alert" className={vazioCss}>
          <b className="inline-flex items-center gap-2.5 text-[19px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />
            Os números não carregaram.
          </b>
          <span>Nada foi alterado. A Gestão abre independente desta tela; dá para seguir por ela.</span>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={acao} onClick={() => void refreshTickets()} disabled={ticketsLoading}>
              <AtualizarIcon size={16} />
              Tentar de novo
            </button>
            {irParaGestao}
          </div>
        </div>
      );
    }

    const triar = bloco('triar', 'Para triar e distribuir', CaixasIcon);
    const acompanhar = bloco('acompanhar', 'Para acompanhar', AtividadeIcon);
    return (
      <div className={`grid min-h-0 flex-1 ${totalDaAgenda ? 'grid-cols-[minmax(0,1fr)_360px] max-[1200px]:grid-cols-[minmax(0,1fr)_300px]' : 'grid-cols-1'} max-md:grid-cols-1 max-md:overflow-auto`}>
        <div className="min-h-0 overflow-auto pb-[18px] max-md:overflow-visible">
          {triar}
          {acompanhar}
          {!triar && !acompanhar && (
            <div className="grid max-w-[72ch] justify-items-start gap-1.5 px-[18px] pb-2 pt-[22px] text-[15px] text-sv-tinta-2 max-md:px-3">
              <b className="inline-flex items-center gap-2.5 text-[19px] text-sv-tinta">
                <OkCirculoIcon size={20} className="text-sv-verde" />
                Nada esperando por você agora.
              </b>
              <span>Nenhuma OS nova, travada ou sem responsável; nada parado sem andamento. A lista completa continua na Gestão.</span>
              <span className="mt-2">{irParaGestao}</span>
            </div>
          )}
          {!totalDaAgenda && (
            <>
              {blocoDoTempo(false)}
              <p className="mx-[18px] mt-[18px] flex items-center gap-2.5 rounded-[3px] border-[1.5px] border-sv-regua bg-sv-placa px-3 py-2 text-[14px] text-sv-tinta-2 max-md:mx-3">
                <CalendarioIcon size={16} className="shrink-0" />
                <span>
                  <b className="font-semibold text-sv-tinta">Próximas ações:</b> nenhuma vencida, para hoje ou para esta semana.
                </span>
              </p>
            </>
          )}
        </div>
        {totalDaAgenda > 0 && (
          <aside aria-labelledby="inicio-agenda" className="min-h-0 overflow-auto border-l border-sv-regua bg-sv-placa max-md:overflow-visible max-md:border-l-0 max-md:border-t-2 max-md:border-sv-regua-forte">
            {blocoDoTempo(true)}
            <h2
              id="inicio-agenda"
              className="sticky top-0 z-[1] flex items-center gap-2 border-b border-sv-regua-forte bg-sv-placa px-4 pb-1.5 pt-3.5 font-placa text-[15px] font-extrabold uppercase tracking-[0.05em]"
            >
              <CalendarioIcon size={16} />
              Próximas ações
              <small className="font-sv text-[13px] font-normal normal-case tracking-normal text-sv-tinta-2 tabular-nums">{totalDaAgenda} com data</small>
            </h2>
            {secao('vencidas', 'Vencidas', agenda.vencidas)}
            {secao('hoje', 'Hoje', agenda.hoje)}
            {secao('semana', 'Esta semana', agenda.semana)}
          </aside>
        )}
      </div>
    );
  };

  const ok = !carregando && !falhou;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
      <div className="flex min-h-[50px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-sv-regua bg-sv-placa px-[18px] max-md:px-3 max-md:py-2">
        <h1 className="font-placa text-[22px] font-extrabold uppercase leading-none tracking-[0.03em]">Início</h1>
        {ok && (
          <span className="text-[14px] text-sv-tinta-2">
            <span>{dataDeHoje(agora)}</span> · <b className="font-semibold tabular-nums text-sv-tinta">{plural(placas.todas, 'OS aberta', 'OS abertas')}</b>
          </span>
        )}
        {ok && <span className="ml-auto max-md:ml-0">{irParaGestao}</span>}
      </div>
      <div aria-busy={carregando} className="flex min-h-0 flex-1 flex-col">
        {corpo()}
      </div>
    </div>
  );
}
