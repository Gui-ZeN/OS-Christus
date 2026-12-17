import { useNovidadesDaTela } from '../../novidades/estado';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertaCirculoIcon,
  AtualizarIcon,
  BaixarDocumentoIcon,
  CadeadoIcon,
  CarregandoIcon,
  SetaLongaDireitaIcon,
} from '../../components/icons/src';
import { acao, linkBotao } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useAgora } from '../../hooks/useAgora';
import { PAPEIS_COM_INDICADORES_LABEL, podeVerIndicadores } from '../../constants/acessoIndicadores';
import { pedirRecorteNaUrl } from '../../navegacao/url';
import { getAuthenticatedActorHeaders } from '../../services/actorHeaders';
import { fetchCatalog, type CatalogMacroService, type CatalogRegion, type CatalogSite } from '../../services/catalogApi';
import { fetchDirectory, type DirectoryVendor } from '../../services/directoryApi';
import { formatCurrency } from '../../utils/currency';
import { repairMojibake } from '../../utils/text';
import { getTicketSiteLabel } from '../../utils/ticketTerritory';
import { ROTULO_DO_LADO, ladoDaDiferenca } from '../financeiro/orcamento';
import { UserFacingError, mensagemDeErro } from '../../utils/errorMessage';
import { PLACE_LABEL } from '../../utils/placeTags';
import type { KpiReportData } from '../kpi/reportTypes';
import { Figura, type Tabela } from './Figura';
import { blocoFinanceiro, fornecedorDaOs, podeVerValores, type FatiaDeValor } from './financeiro';
import { FiltroDoPainel } from './FiltroDoPainel';
import { Areas, BarrasDeSaldo, BarrasDeitadas, BarrasEmPe, type Barra, type Dica, type Serie } from './Graficos';
import { gravarMemoria, lerMemoria } from './memoria';
import { CHAVES_DOS_FILTROS, calcularPainel, filtrosVazios, type ChaveDoFiltro, type ComIds, type FiltrosDoPainel } from './painel';
import type { Periodo } from './periodo';
import { ROTULOS_DOS_FILTROS, filtrosDoRelatorio, rotuloDoClique } from './recorte';
import { SeletorDePeriodo } from './SeletorDePeriodo';
import './indicadores.css';

/**
 * OS INDICADORES REMODELADOS (F3.10), na moldura do topo.
 *
 * Desenho: `.impeccable/prototipo/indicadores.html`, aprovado pelo dono em 15/12. Os
 * mesmos números de antes (as contas continuam em `kpi/calculos.ts`), sem campo novo e
 * sem o painel de cobrança. O que mudou:
 *   - todo filtro é de múltipla escolha, e o que só tem uma opção não aparece;
 *   - o período junta meses (explicitamente) e "no período" conta só os marcados;
 *   - os 15 cartões e os dois quadros de alertas viraram dois livros-razão, cada número
 *     uma vez: FILA AGORA e NO PERÍODO;
 *   - clicar num número ou numa barra abre ESSAS OS na Gestão (Admin e Gestor; o Usuario
 *     não tem Gestão, e para ele o número não é botão);
 *   - os filtros ficam lembrados entre visitas, por pessoa.
 *
 * Os seis defeitos da tela antiga, corrigidos aqui (e presos no `indicadores.e2e.spec.ts`):
 * "Capacidade por equipe" sempre vazia, "Limpar filtros" sem a Unidade, "concluídas"
 * contando canceladas, "paradas sem previsão" que era o total de abertas, zeros no lugar
 * de "carregando", e o "Este mês" que sempre foi 30 dias.
 */

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const nota1 = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dataBR = (d: Date) => d.toLocaleDateString('pt-BR');
const pct = (a: number, b: number) => Math.round((a / b) * 100);

const SERIES3: Serie[] = [
  ['abertas', 'Em aberto', 's-aberta'],
  ['concluidas', 'Concluídas', 's-concl'],
  ['canceladas', 'Canceladas', 's-canc'],
];
const UNICA: Serie[] = [['total', 'OS', 's-unica']];

const TODOS_DO_FILTRO: Record<ChaveDoFiltro, string> = {
  grupo: 'todas',
  regiao: 'todas',
  sede: 'todas',
  etapa: 'todas',
  urgencia: 'todas',
  equipe: 'todas',
};

export function IndicadoresView() {
  const { currentUser, tickets: todas, ticketsLoading, ticketsError, refreshTickets, navigateTo } = useApp();
  const agora = useAgora();
  const canAccess = podeVerIndicadores(currentUser?.role);
  // O Usuario não tem a Gestão: para ele o número não é botão (o servidor também não lhe daria a tela).
  const abreNaGestao = currentUser?.role === 'Admin' || currentUser?.role === 'Gestor';
  const pessoa = currentUser?.email || currentUser?.id || '';

  const [memoria] = useState(() => lerMemoria(pessoa));
  const [periodo, setPeriodo] = useState<Periodo>(memoria.periodo);
  const [filtros, setFiltros] = useState<FiltrosDoPainel>(memoria.filtros);
  useEffect(() => gravarMemoria(pessoa, { periodo, filtros }), [pessoa, periodo, filtros]);

  const [regions, setRegions] = useState<CatalogRegion[]>([]);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const [macroServices, setMacroServices] = useState<CatalogMacroService[]>([]);
  const [catalogoPronto, setCatalogoPronto] = useState(false);
  useEffect(() => {
    let vivo = true;
    fetchCatalog()
      .then(catalogo => {
        if (!vivo) return;
        setRegions(catalogo.regions);
        setSites(catalogo.sites);
        setMacroServices(catalogo.macroServices);
        setCatalogoPronto(true);
      })
      /*
       * Sem catálogo, as sedes e regiões caem no nome gravado na OS (como antes) e a unidade
       * de toda OS é "Não definida". ⚠️ A FALHA NÃO MARCA O CATÁLOGO COMO PRONTO: a poda
       * apagaria a Unidade e a Região lembradas só porque o catálogo não veio (auditor, F3.10).
       * Elas ficam guardadas, sem valer, até a próxima visita com catálogo.
       */
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);
  const nomesDeMacroservico = useMemo(() => new Map(macroServices.map(m => [m.id, m.name])), [macroServices]);

  // O bloco Financeiro (17/12): só Admin e Gestor. O cadastro de terceiros dá o nome do
  // fornecedor; o Usuario nem pede (o servidor também lhe devolveria a lista vazia).
  const veValores = podeVerValores(currentUser?.role);
  const [terceiros, setTerceiros] = useState<DirectoryVendor[] | 'carregando' | 'falhou'>('carregando');
  useEffect(() => {
    if (!veValores) return;
    let vivo = true;
    fetchDirectory()
      .then(d => vivo && setTerceiros(d.vendors))
      .catch(() => vivo && setTerceiros('falhou'));
    return () => {
      vivo = false;
    };
  }, [veValores]);

  const carregando = ticketsLoading && todas.length === 0;
  const falhou = !ticketsLoading && Boolean(ticketsError) && todas.length === 0;

  const painel = useMemo(
    () => calcularPainel({ todas, agora, periodo, filtros, regions, sites, nomesDeMacroservico }),
    [todas, agora, periodo, filtros, regions, sites, nomesDeMacroservico]
  );
  const { janela, fila, opcoes, efetivos } = painel;
  const doPeriodo = painel.periodo;
  const financeiro = useMemo(
    () =>
      veValores
        ? blocoFinanceiro(doPeriodo.concluidas, {
            sede: t => getTicketSiteLabel(t, sites),
            servico: t => repairMojibake(t.serviceCatalogName || '') || 'Sem serviço',
            fornecedor: Array.isArray(terceiros) ? t => fornecedorDaOs(t, terceiros) : null,
          })
        : null,
    [veValores, doPeriodo.concluidas, sites, terceiros]
  );

  /*
   * ⚠️ O QUE DEIXOU DE SER OPÇÃO SAI DO MARCADO — mas só com as OS e o catálogo na mão.
   * Antes do catálogo, toda OS tem a unidade "Não definida", e a poda apagaria a
   * "Colégio" lembrada da visita anterior antes de ela poder valer.
   */
  useEffect(() => {
    if (!catalogoPronto || carregando || falhou) return;
    if (CHAVES_DOS_FILTROS.some(k => efetivos[k].length !== filtros[k].length)) setFiltros(efetivos);
  }, [catalogoPronto, carregando, falhou, efetivos, filtros]);

  const [emTabela, setEmTabela] = useState<Set<string>>(() => new Set());
  const alternar = (id: string) =>
    setEmTabela(atual => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  const [dica, setDica] = useState<Dica | null>(null);
  // "Só goteira" dos Locais com repetição (F3.12): só da tela, não entra na memória dos filtros.
  const [soGoteira, setSoGoteira] = useState(false);

  // ── Clicar abre na Gestão ───────────────────────────────────────────────────
  const abrir = (ids: string[], oQue: string, doPeriodoDaTela: boolean, abrirOs: string | null = null) => {
    pedirRecorteNaUrl(ids, rotuloDoClique(oQue, doPeriodoDaTela ? janela.rotulo : null, efetivos), abrirOs);
    navigateTo('gestao');
  };
  /** O abrir de um número, ou nada (Usuario, ou zero OS: não há o que abrir). */
  const abridor = (ids: string[], oQue: string, doPeriodoDaTela: boolean) =>
    abreNaGestao && ids.length ? () => abrir(ids, oQue, doPeriodoDaTela) : undefined;

  // ── PDF ─────────────────────────────────────────────────────────────────────
  const [gerando, setGerando] = useState(false);
  const [erroDoPdf, setErroDoPdf] = useState<string | null>(null);
  const exportarPdf = async () => {
    if (gerando) return;
    setGerando(true);
    setErroDoPdf(null);
    try {
      const semIds = <T extends { ids: string[] }>({ ids: _ids, ...resto }: T) => resto;
      const dados: KpiReportData = {
        filtros: filtrosDoRelatorio(janela.rotulo, efetivos, opcoes),
        geradoEm: new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
        totalOs: doPeriodo.abertas.length,
        abertas: doPeriodo.volume.emCurso,
        encerradas: doPeriodo.volume.concluidas,
        canceladas: doPeriodo.volume.canceladas,
        urgentesAbertas: fila.urgentes.length,
        suspensas: fila.suspensas.length,
        osMaisAntigaDias: fila.espera?.dias ?? null,
        osPorSede: doPeriodo.porSede.map(semIds),
        backlogPorEtapa: fila.etapas.map(semIds),
        agingBuckets: fila.idade.map(semIds),
        tempoPorEtapa: fila.esperaNaEtapa.map(semIds),
        tendenciaMensal: painel.tendenciaMensal,
        distribuicaoUrgencia: fila.urgencia.map(semIds),
        backlogPorEquipe: fila.equipes.itens.map(semIds),
      };
      const headers = await getAuthenticatedActorHeaders();
      const resposta = await fetch('/api/report-pdf', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: dados }),
      });
      if (!resposta.ok) throw new UserFacingError('O servidor não gerou o PDF.');
      const blob = await resposta.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'relatorio-gerencial-os.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (erro) {
      setErroDoPdf(mensagemDeErro(erro, 'O PDF não foi gerado. Confira a conexão e tente de novo.'));
    } finally {
      setGerando(false);
    }
  };

  useNovidadesDaTela('indicadores', canAccess && !carregando && !falhou);

  if (!canAccess) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta">
        <div className="grid max-w-[72ch] justify-items-start gap-1.5 px-6 py-10 text-[15px] text-sv-tinta-2">
          <h1 className="inline-flex items-center gap-2.5 text-[19px] font-semibold text-sv-tinta">
            <CadeadoIcon size={20} />
            Os indicadores são de: {PAPEIS_COM_INDICADORES_LABEL}.
          </h1>
          <p>Seu papel não está nessa lista, e o servidor também não entrega os dados. Se isto parece errado, peça a um Admin para conferir o seu cadastro.</p>
        </div>
      </div>
    );
  }

  // ── Cabeçalho ───────────────────────────────────────────────────────────────
  const recorteEscrito = (() => {
    const partes = (['grupo', 'regiao', 'sede'] as ChaveDoFiltro[])
      .filter(k => efetivos[k].length)
      .map(k => (efetivos[k].length === 1 ? efetivos[k][0] : `${efetivos[k].length} ${k === 'sede' ? 'sedes' : k === 'regiao' ? 'regiões' : 'unidades'}`));
    if (partes.length) return partes.join(' › ');
    return currentUser?.role === 'Admin' ? 'todas as sedes' : currentUser?.role === 'Gestor' ? 'as sedes do seu território' : 'a sua sede';
  })();
  const algumFiltro = CHAVES_DOS_FILTROS.some(k => filtros[k].length);
  const mostrar = (k: ChaveDoFiltro) => opcoes[k].length > 1 || efetivos[k].length > 0;

  // ── Corpo ───────────────────────────────────────────────────────────────────
  const corpo = (): ReactNode => {
    if (carregando) {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-10 text-[15px] text-sv-tinta-2">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando as OS para os indicadores…
        </div>
      );
    }
    if (falhou) {
      return (
        <div role="alert" className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-10 text-[15px] text-sv-tinta-2">
          <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />
            As OS não carregaram.
          </b>
          <span>Sem elas não há número para mostrar — e zero aqui mentiria. Confira a conexão e tente de novo.</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void refreshTickets()} disabled={ticketsLoading}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    return (
      <>
        <Secao id="num" titulo="Os números" sub="Suspensas vigentes e OS de teste ficam fora de todos eles.">
          {livros()}
        </Secao>
        <Secao id="fila" titulo="Onde a fila está" sub="Sem corte de data: a OS de janeiro ainda parada conta aqui.">
          <Graficos3>
            {figEtapa}
            {figEspera}
            {figIdade}
          </Graficos3>
          <Graficos2>
            {figEquipe}
            {figUrgencia}
          </Graficos2>
        </Secao>
        <Secao id="fluxo" titulo="O fluxo do período" sub={`${janela.rotulo}, por ${painel.granularidade}.`}>
          <div className="grid grid-cols-1 gap-x-10 gap-y-5 min-[1201px]:grid-cols-3">
            <div className="min-w-0 min-[1201px]:col-span-2">{figFluxo}</div>
            {figSaldo}
          </div>
          <Graficos2>
            {figFilaSo}
            {figSede}
          </Graficos2>
        </Secao>
        <Secao id="categoria" titulo="Por categoria" sub="Abertas no período, por categoria de serviço.">
          {figCategoria}
        </Secao>
        {/* ⚠️ SÓ ADMIN E GESTOR (dono, 17/12): o Usuario abre esta tela e não vê valor. */}
        {financeiro && (
          <Secao
            id="financeiro"
            titulo="Financeiro"
            sub={
              <>
                <b>Concluídas no período</b>, pela data de conclusão, com o orçado e o realizado lançados no Financeiro. Canceladas ficam fora.
              </>
            }
          >
            {blocoDoFinanceiro(financeiro)}
          </Secao>
        )}
        {/* ⚠️ SÓ ADMIN E GESTOR (decisão do dono, 16/12). A OS que o Usuario recebe é projetada
            (`api/_lib/projecaoDaOs.js`) e não leva `ambientes`: para ele só contaria o lugar lido
            no assunto, e a OS triada ficaria de fora em silêncio. Liberar é a F4, com o
            `seguranca` (pôr `ambientes` na lista da projeção). */}
        {abreNaGestao && (
          <Secao
            id="repeticao"
            titulo="Locais com repetição"
            sub={
              <>
                <b>Abertas no período</b>, mais de uma no mesmo lugar da mesma sede. O lugar é o escolhido na triagem ou, na OS antiga, o lido no assunto.
                Clique no número para abrir essas OS na Gestão.
              </>
            }
          >
            {repeticao()}
          </Secao>
        )}
        {regua()}
      </>
    );
  };

  // ── Os números: dois livros-razão ───────────────────────────────────────────
  // Chamadas como função, e não como <Componente />: declaradas aqui dentro, a cada passada
  // do ponteiro num gráfico o React as veria como componente novo e remontaria o livro
  // inteiro, tirando o foco de quem anda pelos números com o Tab.
  const livros = () => {
    const av = doPeriodo.avaliacao;
    const prox = fila.proxima;
    const res = doPeriodo.resolucao;
    const vol = doPeriodo.volume;
    const lider = fila.equipes.itens[0];
    const dominante = fila.urgencia[0];
    return (
      <div className="grid grid-cols-1 gap-y-4 min-[761px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 min-[761px]:border-r min-[761px]:border-sv-regua min-[761px]:pr-[22px]">
          <h3 className={cabecaDoLivro}>
            Fila agora <span className={subDoLivro}>sem corte de data · <span className="tabular-nums">{plural(fila.abertas.length, 'OS aberta', 'OS abertas')}</span> no recorte</span>
          </h3>
          <div className="grid grid-cols-1 gap-x-[22px] min-[1201px]:grid-cols-2">
            <Registro
              rot="Travadas por bloqueio"
              valor={fila.travadas.total}
              abrir={abridor(fila.travadas.ids, 'Travadas por bloqueio', false)}
              det={fila.travadas.total ? 'Não avançam enquanto isto não for resolvido' : 'Nenhuma OS bloqueada: a fila anda'}
              extra={
                fila.travadas.motivos.length > 0 && (
                  <Fichas>
                    {fila.travadas.motivos.map(m => (
                      <Ficha key={m.name}>
                        {m.name}: <b className="font-semibold text-sv-tinta">{m.total}</b>
                      </Ficha>
                    ))}
                  </Fichas>
                )
              }
            />
            <Registro
              rot="Próxima ação definida"
              valor={prox.total ? `${pct(prox.comData, prox.total)}%` : '—'}
              nada={!prox.total}
              abrir={abridor(fila.proxima.idsComData, 'Com próxima ação definida', false)}
              rotuloDoAbrir={`Abrir as ${prox.comData} OS com data para andar na Gestão`}
              det={
                prox.total ? (
                  <>
                    <b>{prox.comData}</b> de {plural(prox.total, 'OS aberta tem', 'OS abertas têm')} data para andar
                  </>
                ) : (
                  'Nenhuma OS aberta no recorte'
                )
              }
              extra={
                prox.vencidas > 0 && (
                  <Fichas>
                    <FichaQueAbre
                      alerta
                      abrir={abridor(fila.proxima.idsVencidas, 'Próxima ação com a data vencida', false)}
                      rotuloDoAbrir={`Abrir as ${prox.vencidas} OS com a data vencida na Gestão`}
                    >
                      {prox.vencidas} com a data já vencida
                    </FichaQueAbre>
                  </Fichas>
                )
              }
            />
            <Registro
              rot="Maior espera em aberto"
              valor={fila.espera ? `${fila.espera.dias}` : '—'}
              unidade={fila.espera ? 'dias' : undefined}
              nada={!fila.espera}
              abrir={
                abreNaGestao && fila.espera
                  ? () => abrir([fila.espera!.id], 'Maior espera em aberto', false, fila.espera!.id)
                  : undefined
              }
              rotuloDoAbrir={fila.espera ? `Abrir a ${fila.espera.id} na Gestão` : undefined}
              det={
                fila.espera ? (
                  <>
                    <span className="font-placa text-[14px] font-bold tracking-[0.02em] text-sv-tinta">{fila.espera.id}</span> · {fila.espera.subject}
                  </>
                ) : (
                  'Nenhuma OS aberta no recorte'
                )
              }
            />
            <Registro
              rot="Prioridade alta ou urgente"
              valor={fila.urgentes.length}
              abrir={abridor(fila.urgentes, 'Prioridade alta ou urgente, em aberto', false)}
              det="Em aberto, ainda sem encerramento"
            />
            <Registro rot="Na execução agora" valor={fila.execucao.length} abrir={abridor(fila.execucao, 'Na execução agora', false)} det="OS na etapa Em execução" />
            <Registro
              rot="Fila por equipe"
              valor={fila.equipes.total}
              unidade={fila.equipes.total === 1 ? 'equipe' : 'equipes'}
              nada={!fila.equipes.total}
              det={
                lider ? (
                  <>
                    <b>{lider.name}</b> lidera com {plural(lider.total, 'OS', 'OS')}
                  </>
                ) : (
                  'Nenhuma equipe com fila ativa'
                )
              }
            />
            <Registro
              rot="Prioridade dominante"
              valor={dominante ? dominante.name : '—'}
              nada={!dominante}
              abrir={dominante ? abridor(dominante.ids, `Urgência ${dominante.name}, em aberto`, false) : undefined}
              rotuloDoAbrir={dominante ? `Abrir as ${dominante.total} OS de urgência ${dominante.name} na Gestão` : undefined}
              det={dominante ? `${plural(dominante.total, 'OS', 'OS')} em aberto` : 'Nenhuma OS em aberto'}
            />
            <Registro
              rot="Suspensas"
              valor={fila.suspensas.length}
              abrir={abridor(fila.suspensas, 'Suspensas', false)}
              det="Com motivo e data de revisão, fora dos demais números desta tela"
              extra={
                <Fichas>
                  {/* ⚠️ Era "Paradas sem previsão", e contava o total de abertas: as suspensas já
                      tinham saído da base antes da conta (defeito 4 da F3.10). O número fica; o
                      nome diz o que ele é. */}
                  <Ficha>
                    Abertas fora de suspensão: <b className="font-semibold text-sv-tinta">{fila.abertas.length}</b>
                  </Ficha>
                </Fichas>
              }
            />
            <Registro
              rot="Aguardando aprovação da manutenção"
              valor={fila.validacao.length}
              abrir={abridor(fila.validacao, 'Aguardando aprovação da manutenção', false)}
              det="Entregas que dependem de aceite para fechar o ciclo"
            />
          </div>
        </div>
        <div className="min-w-0 min-[761px]:pl-[22px]">
          <h3 className={cabecaDoLivro}>
            No período{' '}
            <span className={subDoLivro}>
              {periodo.modo === 'meses' ? janela.rotulo : `${dataBR(janela.inicio)} a ${dataBR(janela.fim)}`}
            </span>
          </h3>
          <Registro
            rot="Abertas no período"
            valor={vol.total}
            abrir={abridor(doPeriodo.abertas, 'Abertas no período', true)}
            det={`${vol.emCurso} em curso · ${vol.concluidas} ${vol.concluidas === 1 ? 'concluída' : 'concluídas'} · ${vol.canceladas} ${vol.canceladas === 1 ? 'cancelada' : 'canceladas'}`}
          />
          <Registro
            rot="Aguardando decisão operacional"
            valor={doPeriodo.decisao.length}
            abrir={abridor(doPeriodo.decisao, 'Aguardando decisão operacional', true)}
            det="Das abertas no período, ainda em Nova OS, Em análise ou Em orçamento"
          />
          <Registro
            rot="Tempo de resolução"
            valor={res.mediana === null ? '—' : `${res.mediana}`}
            unidade={res.mediana === null ? undefined : 'dias'}
            nada={res.mediana === null}
            abrir={abridor(doPeriodo.saidas, 'Saíram da fila no período', true)}
            rotuloDoAbrir={`Abrir as ${doPeriodo.saidas.length} OS que saíram da fila no período na Gestão`}
            // ⚠️ "saíram da fila", e não "concluídas": a base conta as canceladas também
            // (cancelar grava `closedAt`). Era o defeito 3 da F3.10.
            det={res.amostra ? `Mediana de ${plural(res.amostra, 'OS que saiu', 'OS que saíram')} da fila no período` : 'Nenhuma OS saiu da fila neste período'}
            extra={
              res.maisLento !== null && (
                <Fichas>
                  <Ficha>
                    Mais demorada: <b className="font-semibold text-sv-tinta">{res.maisLento} dias</b>
                  </Ficha>
                </Fichas>
              )
            }
          />
          <Registro
            rot="Avaliação do solicitante"
            valor={av.notaMedia === null ? '—' : nota1(av.notaMedia)}
            unidade={av.notaMedia === null ? undefined : 'de 5'}
            nada={av.notaMedia === null}
            abrir={abridor(av.idsAvaliadas, 'Avaliadas pelo solicitante', true)}
            rotuloDoAbrir={`Abrir as ${av.avaliadas} OS avaliadas na Gestão`}
            det={
              av.avaliadas === 0
                ? `Nenhuma avaliação ${av.encerradas === 1 ? 'da 1 OS encerrada' : `das ${av.encerradas} OS encerradas`} no período`
                : `${pct(av.resolveram, av.avaliadas)}% resolveram · ${plural(av.avaliadas, 'avaliação', 'avaliações')} de ${plural(av.encerradas, 'OS encerrada', 'OS encerradas')}`
            }
            extra={
              <>
                {av.aspectos.some(a => a.media !== null) && (
                  <dl className="col-span-2 mt-1 grid grid-cols-1 gap-x-4 text-[13px] text-sv-tinta-2 min-[1201px]:grid-cols-2">
                    {av.aspectos
                      .filter(a => a.media !== null)
                      .map(a => (
                        <div key={a.chave} className="flex justify-between gap-2 border-t border-dotted border-sv-regua py-0.5" title={plural(a.respostas, 'resposta', 'respostas')}>
                          <dt>{a.rotulo}</dt>
                          <dd className="m-0 font-semibold text-sv-tinta tabular-nums">{nota1(a.media as number)}</dd>
                        </div>
                      ))}
                  </dl>
                )}
                {av.naoResolveram > 0 && (
                  <Fichas>
                    <FichaQueAbre
                      alerta
                      abrir={abridor(av.idsNaoResolveram, 'Disseram que não resolveu', true)}
                      rotuloDoAbrir={`Abrir as ${av.naoResolveram} OS que não resolveram na Gestão`}
                    >
                      {av.naoResolveram} {av.naoResolveram === 1 ? 'disse' : 'disseram'} que não resolveu
                    </FichaQueAbre>
                  </Fichas>
                )}
              </>
            }
          />
        </div>
      </div>
    );
  }

  // ── Gráficos ────────────────────────────────────────────────────────────────
  const nadaAberto = !fila.abertas.length && 'Nenhuma OS aberta no recorte.';
  const nadaNoPeriodo = !doPeriodo.abertas.length && 'Nenhuma OS aberta neste período.';
  const linhaQueAbre = (ids: string[], oQue: string, nome: string, doPeriodoDaTela: boolean) => {
    const f = abridor(ids, oQue, doPeriodoDaTela);
    return f ? { abrir: f, rotuloDoAbrir: `Abrir as ${plural(ids.length, 'OS', 'OS')} de ${nome} na Gestão` } : {};
  };
  const dicaClique = abreNaGestao ? ' Clique numa barra para abrir essas OS na Gestão.' : '';
  const barrasSimples = (itens: ComIds<{ name: string; total: number }>[], rot: (n: string) => string = n => n, dicaDe: (i: ComIds<{ name: string; total: number }>) => string[]): Barra[] =>
    itens.map(i => ({ rotulo: rot(i.name), valores: { total: i.total }, dica: dicaDe(i), clicavel: abreNaGestao && i.ids.length > 0 }));
  const abrePor = (itens: Array<{ ids: string[]; name: string }>, prefixo: string, doPeriodoDaTela: boolean) =>
    abreNaGestao ? (i: number) => itens[i].ids.length && abrir(itens[i].ids, `${prefixo}${itens[i].name}`, doPeriodoDaTela) : undefined;
  const intervaloDoBalde = (p: { inicio: Date; fim: Date; rotulo: string }) =>
    painel.granularidade === 'semana'
      ? `${p.inicio.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} a ${p.fim.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
      : p.rotulo;
  const tresDica = (d: { name: string; abertas: number; concluidas: number; canceladas: number }) => [
    d.name,
    `Em aberto: ${d.abertas}`,
    `Concluídas: ${d.concluidas}`,
    `Canceladas: ${d.canceladas}`,
    `Total: ${d.abertas + d.concluidas + d.canceladas}`,
  ];
  const fig = (id: string, props: Omit<Parameters<typeof Figura>[0], 'id' | 'emTabela' | 'onAlternar'>) => (
    <Figura id={id} emTabela={emTabela.has(id)} onAlternar={() => alternar(id)} {...props} />
  );
  const tabelaSimples = (cab: [string, string], itens: Array<{ name: string; total: number; ids: string[] }>, prefixo: string, doPeriodoDaTela: boolean): Tabela => ({
    cabecalho: cab,
    linhas: itens.map(i => ({ celulas: [i.name, i.total], ...linhaQueAbre(i.ids, `${prefixo}${i.name}`, i.name, doPeriodoDaTela) })),
  });

  const figEtapa = fig('etapa', {
    titulo: 'Backlog por etapa',
    base: <><b>Fila agora</b>. OS abertas em cada etapa, na ordem do fluxo.{dicaClique}</>,
    vazio: nadaAberto,
    tabela: tabelaSimples(['Etapa', 'OS abertas'], fila.etapas, 'Fila agora: ', false),
    children: (
      <BarrasEmPe
        rotulo="Backlog por etapa"
        series={UNICA}
        barras={barrasSimples(fila.etapas, n => n.replace('Aguardando Execução', 'Ag. execução'), i => [i.name, plural(i.total, 'OS aberta', 'OS abertas')])}
        onDica={setDica}
        onAbrir={abrePor(fila.etapas, 'Fila agora: ', false)}
      />
    ),
  });
  const figEspera = fig('espera', {
    titulo: 'Espera média na etapa atual',
    base: <><b>Fila agora</b>. Dias desde que a OS entrou na etapa em que está.</>,
    vazio: nadaAberto,
    tabela: {
      cabecalho: ['Etapa', 'Espera média (dias)', 'OS na etapa'],
      linhas: fila.esperaNaEtapa.map(d => ({
        celulas: [d.name, d.dias === null ? '—' : nota1(d.dias), d.osNaEtapa],
        ...linhaQueAbre(d.ids, `Fila agora: ${d.name}`, d.name, false),
      })),
    },
    children: (
      <BarrasDeitadas
        rotulo="Espera média na etapa atual"
        larguraDoRotulo={128}
        series={UNICA}
        barras={fila.esperaNaEtapa.map(d => ({
          rotulo: d.name,
          valores: { total: d.dias || 0 },
          texto: d.dias === null ? '—' : `${nota1(d.dias)}d`,
          dica: [d.name, d.dias === null ? 'sem OS na etapa' : `${nota1(d.dias)} dias em média, ${plural(d.osNaEtapa, 'OS', 'OS')}`],
          clicavel: abreNaGestao && d.ids.length > 0,
        }))}
        onDica={setDica}
        onAbrir={abrePor(fila.esperaNaEtapa, 'Fila agora: ', false)}
      />
    ),
  });
  const figIdade = fig('idade', {
    titulo: 'Envelhecimento do backlog',
    base: <><b>Fila agora</b>. Há quanto tempo cada OS aberta foi aberta.</>,
    vazio: nadaAberto,
    tabela: tabelaSimples(['Idade', 'OS abertas'], fila.idade, 'Abertas há ', false),
    children: (
      <BarrasEmPe
        rotulo="Envelhecimento do backlog"
        series={UNICA}
        barras={barrasSimples(fila.idade, n => n.replace(' dias', ''), i => [i.name, plural(i.total, 'OS aberta', 'OS abertas')])}
        onDica={setDica}
        onAbrir={abrePor(fila.idade, 'Abertas há ', false)}
      />
    ),
  });
  const figEquipe = fig('equipe', {
    titulo: 'Backlog por equipe',
    base: (
      <>
        <b>Fila agora</b>. As 8 maiores filas
        {fila.equipes.ocultos > 0 && (
          <>
            ; <b>+{plural(fila.equipes.ocultos, 'equipe', 'equipes')}</b> fora do gráfico (na tabela)
          </>
        )}
        .
      </>
    ),
    vazio: !fila.abertas.length && 'Nenhuma equipe com fila ativa.',
    tabela: tabelaSimples(['Equipe', 'OS abertas'], fila.equipes.todas, 'Equipe ', false),
    children: (
      <BarrasDeitadas
        rotulo="Backlog por equipe"
        larguraDoRotulo={150}
        series={UNICA}
        barras={barrasSimples(fila.equipes.itens, n => n, i => [i.name, plural(i.total, 'OS aberta', 'OS abertas')])}
        onDica={setDica}
        onAbrir={abrePor(fila.equipes.itens, 'Equipe ', false)}
      />
    ),
  });
  const figUrgencia = fig('urgencia', {
    titulo: 'Distribuição por urgência',
    base: <><b>Fila agora</b>. Só OS em aberto.</>,
    vazio: nadaAberto,
    tabela: tabelaSimples(['Urgência', 'OS abertas'], fila.urgencia, 'Urgência ', false),
    children: (
      <BarrasEmPe
        rotulo="Distribuição por urgência"
        series={UNICA}
        barras={barrasSimples(fila.urgencia, n => n, i => [i.name, plural(i.total, 'OS aberta', 'OS abertas')])}
        onDica={setDica}
        onAbrir={abrePor(fila.urgencia, 'Urgência ', false)}
      />
    ),
  });

  const fx = painel.fluxo;
  const grao = painel.granularidade === 'semana' ? 'Semana' : 'Mês';
  const saldoEscrito = (n: number) => (n === 0 ? ' (empate).' : n > 0 ? ` (${n} a mais).` : ` (${-n} a menos).`);
  const figFluxo = fig('fluxo', {
    titulo: 'Fluxo de demandas: o que entrou, o que saiu, o que sobrou',
    base: (
      <>
        Acumulado desde a primeira OS, por {painel.granularidade}. Embaixo, o que já saiu; em cima, em amarelo, <b>a fila</b>. Não segue o filtro de etapa: etapa é o
        estado de hoje e o gráfico é histórico.
        {janela.salteados && (
          <>
            {' '}
            <b>Meses salteados:</b> a linha do tempo vai do primeiro ao último mês marcado, inclusive os do meio, para a fila não dar saltos; os números contam só os marcados.
          </>
        )}
      </>
    ),
    frase: janela.salteados ? (
      <>
        Nos meses marcados: <b>{fx.abertas}</b> abertas e <b>{fx.saidas}</b> saíram{saldoEscrito(fx.saldo)} Contando também os meses do meio, a fila foi de <b>{fx.filaNoInicio}</b> para{' '}
        <b>{fx.filaNoFim}</b>.
      </>
    ) : (
      <>
        No período: <b>{fx.abertas}</b> abertas e <b>{fx.saidas}</b> saíram. A fila foi de <b>{fx.filaNoInicio}</b> para <b>{fx.filaNoFim}</b>
        {saldoEscrito(fx.saldo)}
      </>
    ),
    legenda: [
      ['', 'Já saíram da fila (acumulado)', 's-saida'],
      ['', 'Ainda na fila', 's-aberta'],
    ],
    tabela: {
      cabecalho: [grao, 'Abertas no período', 'Saíram no período', 'Na fila no fim', 'Saíram (acumulado)'],
      linhas: fx.pontos.map(p => ({
        celulas: [intervaloDoBalde(p), p.dentro ? p.abertasNoPeriodo : '—', p.dentro ? p.saidasNoPeriodo : '—', p.pendencias, p.saidasAcumuladas],
      })),
    },
    children: (
      <Areas
        rotulo="Fluxo de demandas"
        onDica={setDica}
        camadas={[
          { chave: 'saidasAcumuladas', area: 's-saida', linha: 'l-saida' },
          { chave: 'pendencias', area: 's-fila', linha: 'l-fila' },
        ]}
        pontos={fx.pontos.map(p => ({
          rotulo: p.rotulo,
          valores: { saidasAcumuladas: p.saidasAcumuladas, pendencias: p.pendencias },
          dica: [
            intervaloDoBalde(p),
            p.dentro ? `${p.abertasNoPeriodo} abertas, ${p.saidasNoPeriodo} saíram` : 'Fora dos meses marcados',
            `Já saíram (acumulado): ${p.saidasAcumuladas}`,
            `Na fila: ${p.pendencias}`,
          ],
        }))}
      />
    ),
  });
  const figSaldo = fig('saldo', {
    titulo: `Ganhou ou perdeu ${painel.granularidade === 'semana' ? 'a semana' : 'o mês'}`,
    base: (
      <>
        Entrou menos saiu, só no período. Barra <b>para baixo</b>: a fila encolheu; para cima (amarela): cresceu. Cancelada conta como saída.
      </>
    ),
    vazio: !fx.doPeriodo.length && 'Nada no período.',
    tabela: {
      cabecalho: [grao, 'Abertas', 'Saíram', 'Saldo'],
      linhas: fx.doPeriodo.map(p => ({
        celulas: [intervaloDoBalde(p), p.abertasNoPeriodo, p.saidasNoPeriodo, p.saldoNoPeriodo > 0 ? `+${p.saldoNoPeriodo}` : p.saldoNoPeriodo],
      })),
    },
    children: (
      <BarrasDeSaldo
        rotulo="Ganhou ou perdeu"
        onDica={setDica}
        pontos={fx.doPeriodo.map(p => ({
          rotulo: p.rotulo,
          saldo: p.saldoNoPeriodo,
          dica: [
            intervaloDoBalde(p),
            `${p.abertasNoPeriodo} abertas, ${p.saidasNoPeriodo} saíram`,
            `Saldo: ${p.saldoNoPeriodo === 0 ? 'empate' : p.saldoNoPeriodo > 0 ? `${p.saldoNoPeriodo} a mais na fila` : `${-p.saldoNoPeriodo} a menos`}`,
          ],
        }))}
      />
    ),
  });
  const figFilaSo = fig('filaSo', {
    titulo: 'A fila, sozinha',
    base: 'A mesma faixa amarela do fluxo, medida a partir do zero: sobe quando entra mais do que sai. Não segue o filtro de etapa.',
    tabela: { cabecalho: [grao, 'Na fila no fim'], linhas: fx.pontos.map(p => ({ celulas: [intervaloDoBalde(p), p.pendencias] })) },
    children: (
      <Areas
        rotulo="A fila, sozinha"
        alt={200}
        onDica={setDica}
        camadas={[{ chave: 'pendencias', area: 's-fila', linha: 'l-fila' }]}
        pontos={fx.pontos.map(p => ({ rotulo: p.rotulo, valores: { pendencias: p.pendencias }, dica: [intervaloDoBalde(p), `Na fila: ${plural(p.pendencias, 'OS', 'OS')}`] }))}
      />
    ),
  });
  const tabelaTres = (cab: string, itens: ComIds<{ name: string; abertas: number; concluidas: number; canceladas: number }>[], prefixo: string): Tabela => ({
    cabecalho: [cab, 'Em aberto', 'Concluídas', 'Canceladas', 'Total'],
    linhas: itens.map(d => ({
      celulas: [d.name, d.abertas, d.concluidas, d.canceladas, d.abertas + d.concluidas + d.canceladas],
      ...linhaQueAbre(d.ids, `${prefixo}${d.name}`, d.name, true),
    })),
  });
  const barrasTres = (itens: ComIds<{ name: string; abertas: number; concluidas: number; canceladas: number }>[]): Barra[] =>
    itens.map(d => ({
      rotulo: d.name,
      valores: { abertas: d.abertas, concluidas: d.concluidas, canceladas: d.canceladas },
      dica: tresDica(d),
      clicavel: abreNaGestao && d.ids.length > 0,
    }));
  const figSede = fig('sede', {
    titulo: 'Volume de OS por sede',
    base: <><b>Abertas no período</b>, pela situação de hoje.{dicaClique}</>,
    vazio: nadaNoPeriodo,
    legenda: SERIES3,
    tabela: tabelaTres('Sede', doPeriodo.porSede, 'Abertas no período na sede '),
    children: (
      <BarrasEmPe rotulo="Volume de OS por sede" alt={230} series={SERIES3} barras={barrasTres(doPeriodo.porSede)} onDica={setDica} onAbrir={abrePor(doPeriodo.porSede, 'Abertas no período na sede ', true)} />
    ),
  });
  const figCategoria = fig('categoria', {
    titulo: 'Volume de OS por categoria',
    base: (
      <>
        <b>Abertas no período</b>, por macroserviço. Com uma sede escolhida, mostra a concentração daquela sede. “Não classificada” fica à vista.
      </>
    ),
    vazio: nadaNoPeriodo,
    legenda: SERIES3,
    tabela: tabelaTres('Macroserviço', doPeriodo.porCategoria, 'Abertas no período em '),
    children: (
      <BarrasDeitadas
        rotulo="Volume de OS por categoria"
        larguraDoRotulo={180}
        series={SERIES3}
        barras={barrasTres(doPeriodo.porCategoria)}
        onDica={setDica}
        onAbrir={abrePor(doPeriodo.porCategoria, 'Abertas no período em ', true)}
      />
    ),
  });

  // ── Locais com repetição (F3.12) ────────────────────────────────────────────
  /*
   * A "Reincidência" da Gestão antiga, que saiu com ela: o mesmo lugar voltando (em 17/07 o
   * PQL1 abriu cinco OS de goteira num dia: era um telhado, não cinco problemas). A regra é
   * a de lá (`recurrentPlaces`), sobre as abertas no período com os filtros desta tela.
   */
  const repeticao = () => {
    const lugares = soGoteira ? doPeriodo.reincidencia.agua : doPeriodo.reincidencia.todos;
    return (
      <>
        <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
          <span aria-live="polite" className="text-sv-tinta-2">
            <b className="font-semibold text-sv-tinta tabular-nums">{plural(lugares.length, 'lugar', 'lugares')}</b> com mais de uma OS
            {soGoteira ? ' de goteira' : ''}
          </span>
          <label className="inline-flex min-h-6 items-center gap-2">
            <input type="checkbox" className="h-4 w-4" checked={soGoteira} onChange={event => setSoGoteira(event.target.checked)} />
            Só goteira
          </label>
        </div>
        {lugares.length === 0 ? (
          <p className="py-3 text-[14px] text-sv-tinta-2">
            {soGoteira ? 'Nenhum lugar com mais de uma OS de goteira neste período.' : 'Nenhum lugar com mais de uma OS neste período.'}
          </p>
        ) : (
          <ul aria-label="Locais com repetição" className="grid grid-cols-1 gap-x-[22px] border-t border-sv-regua min-[761px]:grid-cols-2 min-[1201px]:grid-cols-3">
            {lugares.map(g => {
              const local = PLACE_LABEL[g.tag] || g.tag;
              const quantas = plural(g.ticketIds.length, 'OS', 'OS');
              return (
                <li
                  key={`${g.sede}::${g.tag}`}
                  data-lugar={`${g.sede} · ${local}`}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-sv-regua py-1.5 text-[14px]"
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <b className="font-placa text-[14px] font-bold tracking-[0.02em]">{g.sede}</b> · {local}
                  </span>
                  <button
                    type="button"
                    onClick={() => abrir(g.ticketIds, `Repetição em ${g.sede} · ${local}${soGoteira ? ', só goteira' : ''}`, true)}
                    aria-label={`Abrir as ${quantas} de ${g.sede} · ${local} na Gestão`}
                    title="Abrir essas OS na Gestão"
                    className="min-h-6 min-w-6 whitespace-nowrap rounded-[2px] border-0 bg-transparent p-0 font-semibold tabular-nums underline decoration-sv-tinta-3 decoration-dotted decoration-2 underline-offset-4 hover:text-sv-azul hover:decoration-sv-azul"
                  >
                    {quantas}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  };

  // ── Financeiro (17/12) ──────────────────────────────────────────────────────
  /*
   * As contas moram em `financeiro.ts` (que lê o valor por `financeiro/orcamento.ts`, a
   * mesma regra da tabela do Financeiro). Aqui é desenho e clique: cada número e cada barra
   * abre na Gestão as OS que ele soma.
   */
  const blocoDoFinanceiro = (F: NonNullable<typeof financeiro>) => {
    const r = F.resumo;
    const lado = ladoDaDiferenca(r.diferencaComparavel);
    const nadaComValor = r.comRegistro === 0;
    const reais = (itens: FatiaDeValor[]): Barra[] =>
      itens.map(i => ({
        rotulo: i.name,
        valores: { total: i.total },
        texto: formatCurrency(i.total),
        dica: [i.name, formatCurrency(i.total), `realizado em ${plural(i.ids.length, 'OS', 'OS')}`],
        clicavel: abreNaGestao && i.ids.length > 0,
      }));
    const tabelaDeReais = (cab: string, itens: FatiaDeValor[], prefixo: string): Tabela => ({
      cabecalho: [cab, 'Realizado', 'OS'],
      linhas: itens.map(i => ({
        celulas: [i.name, formatCurrency(i.total), i.ids.length],
        ...linhaQueAbre(i.ids, `${prefixo}${i.name}`, i.name, true),
      })),
    });
    const figReais = (id: string, titulo: string, cab: string, itens: FatiaDeValor[] | null, prefixo: string, carregandoOuFalha?: string) =>
      fig(id, {
        titulo,
        base: (
          <>
            Realizado das concluídas no período; as 8 maiores e o resto em “Outros”.{dicaClique}
          </>
        ),
        vazio: carregandoOuFalha || (!itens?.length && 'Nenhuma OS concluída no período com realizado.'),
        tabela: tabelaDeReais(cab, itens || [], prefixo),
        children: (
          <BarrasDeitadas
            rotulo={titulo}
            larguraDoRotulo={150}
            series={UNICA}
            barras={reais(itens || [])}
            onDica={setDica}
            onAbrir={abrePor(itens || [], prefixo, true)}
          />
        ),
      });
    const avisoDoFornecedor =
      terceiros === 'carregando' ? 'Carregando o cadastro de terceiros…' : terceiros === 'falhou' ? 'O cadastro de terceiros não carregou: sem ele não há nome de fornecedor.' : undefined;
    return (
      <>
        {nadaComValor && (
          <p className="pb-2 pt-1 text-[14px] text-sv-tinta-2">Nenhuma OS concluída no período com valor.</p>
        )}
        <div className="grid grid-cols-1 gap-x-[22px] min-[761px]:grid-cols-2">
          {!nadaComValor && (
            <>
              <Registro
                rot="Orçado"
                valor={r.comPrevisto ? formatCurrency(r.previsto) : '—'}
                nada={!r.comPrevisto}
                abrir={abridor(F.idsComOrcado, 'Concluídas no período com orçado', true)}
                rotuloDoAbrir={`Abrir as ${plural(F.idsComOrcado.length, 'OS', 'OS')} com orçado na Gestão`}
                det={r.comPrevisto ? `em ${plural(r.comPrevisto, 'OS concluída', 'OS concluídas')} com orçado` : 'Nenhuma OS concluída com orçado'}
              />
              <Registro
                rot="Realizado"
                valor={r.comRealizado ? formatCurrency(r.realizado) : '—'}
                nada={!r.comRealizado}
                abrir={abridor(F.idsComRealizado, 'Concluídas no período com realizado', true)}
                rotuloDoAbrir={`Abrir as ${plural(F.idsComRealizado.length, 'OS', 'OS')} com realizado na Gestão`}
                det={r.comRealizado ? `em ${plural(r.comRealizado, 'OS concluída', 'OS concluídas')} com realizado` : 'Nenhuma OS concluída com realizado'}
              />
              <Registro
                rot="Diferença"
                valor={r.comparaveis ? formatCurrency(Math.abs(r.diferencaComparavel)) : '—'}
                unidade={r.comparaveis ? ROTULO_DO_LADO[lado] : undefined}
                alerta={Boolean(r.comparaveis) && lado === 'acima'}
                nada={!r.comparaveis}
                abrir={abridor(F.idsComparaveis, 'Concluídas no período com orçado e realizado', true)}
                rotuloDoAbrir={`Abrir as ${plural(F.idsComparaveis.length, 'OS', 'OS')} com orçado e realizado na Gestão`}
                det={
                  r.comparaveis
                    ? `em ${plural(r.comparaveis, 'OS concluída', 'OS concluídas')} com orçado e realizado`
                    : 'Nenhuma OS concluída tem os dois valores'
                }
              />
            </>
          )}
          {F.concluidas > 0 && (
            <Registro
              rot="Preenchimento"
              valor={F.idsComparaveis.length}
              unidade={`de ${F.concluidas}`}
              det={`${F.concluidas === 1 ? 'OS concluída' : 'OS concluídas'} no período ${F.idsComparaveis.length === 1 ? 'tem' : 'têm'} orçado e realizado`}
              extra={
                F.idsQueFaltam.length > 0 && (
                  <Fichas>
                    <FichaQueAbre
                      abrir={abridor(F.idsQueFaltam, 'Concluídas no período sem orçado e realizado', true)}
                      rotuloDoAbrir={`Abrir as ${plural(F.idsQueFaltam.length, 'OS', 'OS')} sem os dois valores na Gestão`}
                    >
                      {F.idsQueFaltam.length} sem os dois valores
                    </FichaQueAbre>
                  </Fichas>
                )
              }
            />
          )}
        </div>
        {!nadaComValor && (
          <>
            <Graficos3>
              {figReais('fin-sede', 'Realizado por sede', 'Sede', F.porSede, 'Realizado na sede ')}
              {figReais('fin-servico', 'Realizado por serviço', 'Serviço', F.porServico, 'Realizado em ')}
              {figReais('fin-fornecedor', 'Realizado por fornecedor', 'Fornecedor', F.porFornecedor, 'Realizado com ', avisoDoFornecedor)}
            </Graficos3>
            <h3 className="mt-4 text-[15px] font-semibold">Maiores estouros</h3>
            <p className="text-[12.5px] text-sv-tinta-2">Até 5 OS concluídas no período com o realizado mais acima do orçado, em reais.</p>
            {F.estouros.length === 0 ? (
              <p className="py-3 text-[14px] text-sv-tinta-2">Nenhuma OS concluída no período ficou acima do orçado.</p>
            ) : (
              <ul aria-label="Maiores estouros" className="mt-1 border-t border-sv-regua">
                {F.estouros.map(e => (
                  <li key={e.id} data-estouro={e.id} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-sv-regua py-1.5 text-[14px]">
                    {abreNaGestao ? (
                      <button
                        type="button"
                        onClick={() => abrir([e.id], `Estouro: ${e.id}`, true, e.id)}
                        aria-label={`Abrir a ${e.id} na Gestão`}
                        title="Abrir esta OS na Gestão"
                        className="min-h-6 whitespace-nowrap rounded-[2px] border-0 bg-transparent p-0 font-placa text-[14px] font-bold tracking-[0.02em] tabular-nums underline decoration-sv-tinta-3 decoration-dotted decoration-2 underline-offset-4 hover:text-sv-azul hover:decoration-sv-azul"
                      >
                        {e.id}
                      </button>
                    ) : (
                      <span className="font-placa text-[14px] font-bold tracking-[0.02em] tabular-nums">{e.id}</span>
                    )}
                    <span className="truncate" title={repairMojibake(e.subject)}>
                      {repairMojibake(e.subject)}
                    </span>
                    <span className="whitespace-nowrap font-semibold tabular-nums text-sv-vermelho">
                      +{formatCurrency(e.diferenca)}
                      {e.fracao !== null && <small className="ml-1 text-[12.5px]">(+{Math.round(e.fracao * 100)}%)</small>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </>
    );
  };

  // ── A régua da coordenação ──────────────────────────────────────────────────
  const regua = () => {
    const R = doPeriodo.regua;
    return (
      <Secao
        id="regua"
        titulo="A régua da coordenação"
        sub={
          <>
            {R.coorte ? (
              <>
                <b>{plural(R.coorte, 'OS saiu', 'OS saíram')}</b> da fila no período.
              </>
            ) : (
              'Nenhuma OS saiu da fila no período.'
            )}{' '}
            Marco em branco é informação, não pendência: muita OS pula etapa. Aqui se lê o que o sistema <b>registrou</b> e quanto tempo passou entre um marco e o seguinte, só nas
            OS que têm os dois.
          </>
        }
      >
        {R.coorte === 0 ? (
          <p className="py-6 text-[14px] text-sv-tinta-2">
            Sem OS que saiu da fila neste recorte, não há régua para ler. Numa OS ainda aberta, marco vazio no fim não é falta de registro: é a verdade.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 border-t-2 border-sv-regua-forte min-[761px]:grid-cols-3 min-[1201px]:grid-cols-6">
              {R.marcos.map(m => {
                const p = pct(m.registradas, R.coorte);
                return (
                  <div key={m.curto} className="min-w-0 border-b border-sv-regua py-2 pr-3">
                    <div className="font-placa text-[15px] font-extrabold tracking-[0.06em]">
                      {m.curto}
                      <span className="ml-1 font-sv text-[13px] font-normal tracking-normal text-sv-tinta-2">{m.rotulo}</span>
                    </div>
                    <div className="font-placa text-[26px] font-extrabold leading-[1.1] tabular-nums">{p}%</div>
                    <div className="text-[12.5px] text-sv-tinta-2 tabular-nums">
                      {m.registradas} de {R.coorte} com data
                    </div>
                    <div className="mt-1.5 h-1.5 border border-sv-regua bg-sv-chao" aria-hidden="true">
                      <i className="block h-full bg-sv-tinta-2" style={{ width: `${p}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[13.5px] font-semibold text-sv-tinta-2">Tempo entre marcos vizinhos</p>
            <div className="grid grid-cols-2 min-[761px]:grid-cols-3 min-[1201px]:grid-cols-5">
              {R.intervalos.map(i => (
                <div key={`${i.de}-${i.para}`} className="min-w-0 border-b border-sv-regua py-2 pr-3">
                  <div className="flex items-center gap-1.5 font-placa text-[14px] font-bold tracking-[0.06em]">
                    {i.de}
                    <SetaLongaDireitaIcon size={14} className="text-sv-tinta-2" />
                    <span className="sr-only">até</span>
                    {i.para}
                  </div>
                  <div className="font-placa text-[22px] font-extrabold leading-[1.15] tabular-nums">{i.medianaDias === null ? '—' : `${i.medianaDias} dias`}</div>
                  <div className="text-[12.5px] text-sv-tinta-2">{i.amostra ? `mediana de ${plural(i.amostra, 'OS', 'OS')}` : 'nenhuma OS com os dois marcos'}</div>
                  {i.foraDeOrdem > 0 && (
                    <div className="text-[12.5px] font-semibold text-sv-vermelho">{plural(i.foraDeOrdem, 'com data invertida', 'com data invertida')}, fora da conta</div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </Secao>
    );
  }

  // ── Desenho ─────────────────────────────────────────────────────────────────
  return (
    <div className="indicadores relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <pattern id="ind-hachura" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="5" />
          </pattern>
        </defs>
      </svg>

      <div className="flex min-h-[46px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 max-md:px-3">
        <h1 className="font-placa text-[22px] font-extrabold uppercase leading-none tracking-[0.03em]">Indicadores</h1>
        <span className="text-[14px] text-sv-tinta-2" aria-live="polite">
          {!carregando && !falhou && (
            <>
              <b className="font-semibold text-sv-tinta">{janela.rotulo}</b> · {recorteEscrito} ·{' '}
              <span className="tabular-nums">{plural(fila.abertas.length, 'OS aberta', 'OS abertas')}</span> na fila
            </>
          )}
        </span>
        <span className="ml-auto max-md:ml-0">
          <button
            type="button"
            className={acao}
            onClick={() => void exportarPdf()}
            disabled={carregando || falhou}
            aria-disabled={gerando || undefined}
            title="Relatório gerencial em PDF com os filtros atuais"
          >
            {gerando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <BaixarDocumentoIcon size={16} />}
            {gerando ? 'Gerando…' : 'Exportar PDF'}
          </button>
        </span>
      </div>

      {!carregando && !falhou && (
        <div role="group" aria-label="Recorte dos indicadores" className="flex shrink-0 flex-wrap items-center gap-1.5 border-b-2 border-sv-regua-forte bg-sv-chao px-[18px] py-2.5 max-md:px-3">
          <SeletorDePeriodo periodo={periodo} rotulo={janela.rotulo} anos={painel.anos} onChange={setPeriodo} />
          {(['grupo', 'regiao', 'sede', 'etapa', 'urgencia', 'equipe'] as ChaveDoFiltro[]).filter(mostrar).map(k => (
            <FiltroDoPainel
              key={k}
              rotulo={ROTULOS_DOS_FILTROS[k]}
              todos={k === 'grupo' && opcoes.grupo.length === 2 ? 'as duas' : TODOS_DO_FILTRO[k]}
              opcoes={opcoes[k]}
              marcados={efetivos[k]}
              onChange={valores => setFiltros(atual => ({ ...atual, [k]: valores }))}
            />
          ))}
          {algumFiltro && (
            // ⚠️ Limpa os SEIS, inclusive a Unidade: a tela antiga esquecia dela (defeito 2 da F3.10).
            <button type="button" className={`${linkBotao} ml-1`} onClick={() => setFiltros(filtrosVazios())}>
              Limpar filtros
            </button>
          )}
        </div>
      )}

      <div role="alert">
        {erroDoPdf && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-sv-vermelho bg-sv-placa px-[18px] py-1.5 text-[14px] max-md:px-3">
            <AlertaCirculoIcon size={16} className="shrink-0 text-sv-vermelho" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <b className="font-bold">O PDF não foi gerado.</b> {erroDoPdf} Os filtros continuam como estão.
            </span>
            <span className="flex gap-3">
              <button type="button" className={linkBotao} onClick={() => void exportarPdf()}>
                Tentar de novo
              </button>
              <button type="button" className={linkBotao} onClick={() => setErroDoPdf(null)}>
                Fechar
              </button>
            </span>
          </div>
        )}
      </div>

      {/* A moldura já tem o <main>: aqui é só a área que rola. */}
      <div
        className="min-h-0 flex-1 overflow-auto bg-sv-placa"
        aria-busy={carregando}
        onScroll={() => setDica(null)}
      >
        {corpo()}
      </div>

      <div className="flex h-[30px] shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-sv-regua px-[18px] text-[12px] text-sv-tinta-2 max-md:hidden">
        Passe o mouse num gráfico para ver o dado · <b className="font-semibold">Tabela</b> mostra tudo em números
        {abreNaGestao && <> · clique num número ou numa barra para abrir essas OS na Gestão</>}
      </div>

      {dica && <CaixaDaDica dica={dica} />}
    </div>
  );
}

// ── Peças ─────────────────────────────────────────────────────────────────────

const cabecaDoLivro =
  'flex flex-wrap items-baseline gap-2 border-b-2 border-sv-regua-forte pb-1 font-placa text-[15px] font-bold uppercase tracking-[0.05em]';
const subDoLivro = 'font-sv text-[13px] font-normal normal-case tracking-normal text-sv-tinta-2';

function Secao({ id, titulo, sub, children }: { id: string; titulo: string; sub: ReactNode; children: ReactNode }) {
  return (
    // `sec-`: os gráficos usam `h-<id>` e "fluxo"/"categoria" são nome de seção E de gráfico.
    <section aria-labelledby={`sec-${id}`} className="border-b-2 border-sv-regua-forte px-[18px] pb-[18px] pt-3.5 max-md:px-3">
      <header className="mb-2 flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
        <h2 id={`sec-${id}`} className="font-placa text-[20px] font-extrabold uppercase leading-[1.1] tracking-[0.03em]">
          {titulo}
        </h2>
        <p className="text-[13px] text-sv-tinta-2 [&_b]:font-semibold [&_b]:text-sv-tinta">{sub}</p>
      </header>
      {children}
    </section>
  );
}

function Graficos3({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-x-10 gap-y-5 min-[761px]:grid-cols-2 min-[1201px]:grid-cols-3">{children}</div>;
}
function Graficos2({ children }: { children: ReactNode }) {
  return <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-5 border-t border-sv-regua pt-3 min-[761px]:grid-cols-2">{children}</div>;
}

/**
 * Uma linha do livro: o que é, o número, o detalhe. Com `abrir`, o número é o botão que
 * leva essas OS para a Gestão (sublinhado pontilhado: diz que é clicável sem gritar).
 */
function Registro({
  rot,
  valor,
  unidade,
  det,
  extra,
  nada,
  alerta,
  abrir,
  rotuloDoAbrir,
}: {
  rot: string;
  valor: string | number;
  unidade?: string;
  det?: ReactNode;
  extra?: ReactNode;
  nada?: boolean;
  /** Vermelho no número: só para o que é alerta (o realizado acima do orçado). */
  alerta?: boolean;
  abrir?: () => void;
  rotuloDoAbrir?: string;
}) {
  const numero = (
    <>
      {valor}
      {unidade && <small className={`ml-1 font-sv text-[14px] font-semibold tracking-normal ${alerta ? 'text-sv-vermelho' : 'text-sv-tinta-2'}`}>{unidade}</small>}
    </>
  );
  const classeDoValor = `whitespace-nowrap text-right font-placa text-[25px] font-extrabold leading-none tracking-[0.01em] tabular-nums ${nada ? 'text-sv-tinta-3' : alerta ? 'text-sv-vermelho' : ''}`;
  return (
    <div data-indicador={rot} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-sv-regua pb-2 pt-[7px]">
      <span className="text-[14px] font-semibold">{rot}</span>
      {abrir ? (
        <button
          type="button"
          onClick={abrir}
          aria-label={rotuloDoAbrir || `Abrir as ${valor} OS de “${rot}” na Gestão`}
          title="Abrir essas OS na Gestão"
          className={`${classeDoValor} min-h-6 min-w-6 rounded-[2px] border-0 bg-transparent p-0 underline decoration-sv-tinta-3 decoration-dotted decoration-2 underline-offset-4 hover:text-sv-azul hover:decoration-sv-azul`}
        >
          {numero}
        </button>
      ) : (
        <span className={classeDoValor}>{numero}</span>
      )}
      {det && <span className="col-span-2 text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere] [&_b]:font-semibold [&_b]:text-sv-tinta">{det}</span>}
      {extra}
    </div>
  );
}

function Fichas({ children }: { children: ReactNode }) {
  return <span className="col-span-2 mt-1 flex flex-wrap gap-1.5">{children}</span>;
}
const ficha = 'inline-flex min-h-[22px] items-center gap-1 whitespace-nowrap rounded-[3px] border-[1.5px] px-[7px] text-[12.5px] tabular-nums';
function Ficha({ children }: { children: ReactNode }) {
  return <span className={`${ficha} border-sv-regua text-sv-tinta-2`}>{children}</span>;
}
/** Vermelho só para o que é alerta (data vencida, "não resolveu"). Clicável quando dá. */
function FichaQueAbre({ children, alerta, abrir, rotuloDoAbrir }: { children: ReactNode; alerta?: boolean; abrir?: () => void; rotuloDoAbrir?: string }) {
  const cor = alerta ? 'border-sv-vermelho font-semibold text-sv-vermelho' : 'border-sv-regua text-sv-tinta-2';
  if (!abrir) return <span className={`${ficha} ${cor}`}>{children}</span>;
  // ⚠️ `min-h-6!`: sem o `!` o `min-h-[22px]` da ficha vencia, e o alvo media 22 px (a WCAG 2.5.8
  // pede 24). Achado pelo `alvo-de-clique` quando os Indicadores entraram na lista (F3.12).
  return (
    <button type="button" onClick={abrir} aria-label={rotuloDoAbrir} className={`${ficha} ${cor} min-h-6! bg-transparent underline decoration-dotted underline-offset-2 hover:bg-sv-chao`}>
      {children}
    </button>
  );
}

/** A dica do gráfico: o dado sob o ponteiro. Vira para dentro da tela perto das bordas. */
function CaixaDaDica({ dica }: { dica: Dica }) {
  const [primeira, ...resto] = dica.linhas;
  const largura = 280;
  const altura = 14 + dica.linhas.length * 19;
  let x = dica.x + 14;
  let y = dica.y + 14;
  if (x + largura > window.innerWidth - 8) x = Math.max(8, dica.x - largura - 14);
  if (y + altura > window.innerHeight - 8) y = Math.max(8, dica.y - altura - 14);
  return (
    <div
      role="presentation"
      className="pointer-events-none fixed z-30 max-w-[280px] rounded-[3px] bg-sv-tinta px-2.5 py-[7px] text-[13px] leading-[1.4] text-sv-chao shadow-[0_6px_18px_var(--sv-sombra)] tabular-nums"
      style={{ left: x, top: y }}
    >
      <b className="font-bold">{primeira}</b>
      {resto.map((linha, i) => (
        <div key={i}>{linha}</div>
      ))}
    </div>
  );
}
