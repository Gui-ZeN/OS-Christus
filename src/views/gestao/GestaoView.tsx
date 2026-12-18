import { useNovidadesDaTela } from '../../novidades/estado';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ETAPA } from '../../../api/_lib/etapas.js';
import {
  AguaIcon,
  AlertaCirculoIcon,
  AtualizarIcon,
  AvisoIcon,
  BaixarDocumentoIcon,
  CarregandoIcon,
  CriarOsIcon,
  FecharIcon,
  LocalIcon,
  OkCirculoIcon,
  PausaIcon,
  PessoaIcon,
  PessoasIcon,
  SetaBaixoIcon,
  SetaCimaIcon,
  SetaDireitaIcon,
} from '../../components/icons/src';
import {
  acao,
  acaoPrincipal,
  botaoIcone,
  linkBotao,
  numeroDaPlaca,
  placaFiltro,
  placaFiltroAzul,
  placaFiltroVermelha,
  placaLeve,
} from '../../components/sv/denso';
import { BuscaDeOs } from '../../components/sv/BuscaDeOs';
import { useApp } from '../../context/AppContext';
import { useAgora } from '../../hooks/useAgora';
import { useAlternarAgua } from '../../hooks/useAlternarAgua';
import { useAtalhosDaLista } from '../../hooks/useAtalhosDaLista';
import { useGravarResponsavel } from '../../hooks/useResponsavelDaOs';
import { criarGuardaDeRascunhos, semRascunhoDe } from '../../hooks/compositorDaOs';
import {
  codigoDoResponsavel,
  gravarBuscaNaUrl,
  gravarFiltrosNaUrl,
  gravarOsNaUrl,
  lerBuscaDaUrl,
  lerFiltrosDaUrl,
  lerOsDaUrl,
  lerRecorteDaUrl,
  lerTriarDaUrl,
  pedirRecorteNaUrl,
  responsaveisDosCodigos,
  tirarBuscaDaUrl,
  tirarFiltrosDaUrl,
  tirarRecorteDaUrl,
  tirarTriarDaUrl,
} from '../../navegacao/url';
import { fetchCatalog, type CatalogSite } from '../../services/catalogApi';
import { baixarPdfDaLista } from '../../services/ticketsApi';
import type { Ticket } from '../../types';
import { mensagemDeErro } from '../../utils/errorMessage';
import { linhaDaOs, type LinhaDeOs } from '../../utils/linhaDaOs';
import { linhaDoPdf } from '../../utils/linhaDoPdf';
import { MenuDeFiltro } from '../configuracoes/MenuDeFiltro';
import { PublicFormView } from '../PublicFormView';
import {
  ETAPAS_DA_FILA,
  PLACAS_DA_FILA,
  SEM_RESPONSAVEL,
  contarOpcoesDaFila,
  contarPlacas,
  equipeDaLinha,
  filtrosDoPdf,
  recortarFila,
  type OrdemDaFila,
  type PlacaDaFila,
} from './fila';
import { ID_DO_TEXTO_DO_COMPOSITOR } from './CompositorDaOs';
import { ModalAtribuir } from './ModalAtribuir';
import { ModalEditarOs } from './ModalEditarOs';
import { ModalExcluirOs } from './ModalExcluirOs';
import { ModalQuandoAnda } from './ModalQuandoAnda';
import { ModalTerceiro } from './ModalTerceiro';
import { ModalTrocarEtapa } from './ModalTrocarEtapa';
import { ModalTriar } from './ModalTriar';
import { abertasNoMesmoLocal } from './mesmoLocal';
import {
  BOTAO_ATRIBUIR,
  BOTAO_EDITAR,
  BOTAO_TROCAR_ETAPA,
  BOTAO_TRIAR,
  CabecalhoDoPainel,
  PainelDaOs,
  tituloDaAgua,
  type AcaoDoPainel,
} from './PainelDaOs';

/**
 * GESTÃO (NOVA) — a lista de OS na Sinalização de Obra (F2.1a, 12/2026).
 *
 * Desenho: `.impeccable/prototipo/gestao.html`, aprovado pelo dono. Nasceu AO LADO da
 * Gestão antiga (`OsBoardView`), que saiu na virada (F3.12). Selecionar
 * uma OS grava `?os=`, acende a linha e abre o painel de leitura (`PainelDaOs`, F2.1b);
 * o compositor do painel (F2.1c) escreve na OS; as ações (F2.1d) abrem modais, que desde
 * a F2.1e são os desta tela (nada da Gestão antiga); a água se aperta na linha e no painel,
 * e o "PDF da lista" leva o recorte.
 */

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** A faixa: um quadrado por etapa depois da Nova, até Concluída. */
const FAIXA = [...ETAPAS_DA_FILA.slice(1), ETAPA.CONCLUIDA];

const TOM_DA_PLACA = { neutra: placaFiltro, vermelha: placaFiltroVermelha, azul: placaFiltroAzul } as const;

const celula = 'h-[38px] overflow-hidden border-b border-sv-regua px-2 align-middle';
/*
 * ⚠️ O TEXTO LONGO QUEBRA DENTRO DA CÉLULA e só a primeira linha aparece (`line-clamp`),
 * em vez de `nowrap` + reticências. Com `nowrap` o texto cortado continuava ocupando
 * a largura inteira por baixo do corte: o `largura-da-tela` mede a caixa e acusava
 * +158px no notebook. Quebrando, a caixa nunca passa da coluna.
 */
const umaLinha = 'line-clamp-1 [overflow-wrap:anywhere]';
const cabecalho =
  'sticky top-0 z-[1] overflow-hidden text-ellipsis whitespace-nowrap border-b-2 border-sv-regua-forte bg-sv-chao px-2 pb-1.5 pt-2 text-left text-[12px] font-semibold text-sv-tinta-2';
/*
 * ⚠️ AS COLUNAS SAEM PELA LARGURA DA LISTA, NÃO DA JANELA (container query): é o
 * painel aberto que estreita a lista. A tabela é `table-fixed` e as células cortam
 * com reticências, então ela nunca rola de lado. Contas a 1366px (lista 1310, ou
 * ~873 com o painel): abaixo de 1180 sai a Classificação (a zebra continua dizendo
 * "travada"); abaixo de 960 sai a faixa, e o nome da etapa fica; abaixo
 * de 700 (1024px com o painel) saem a coluna da água e a próxima ação.
 */
const ESCONDE_CLASSIFICACAO = '@max-[1180px]:hidden';
const ESTREITA = '@max-[960px]:hidden';
const MUITO_ESTREITA = '@max-[700px]:hidden';

function Faixa({ linha }: { linha: LinhaDeOs }) {
  const concluida = linha.etapa === ETAPA.CONCLUIDA;
  const atual = FAIXA.indexOf(linha.etapa);
  return (
    <span className={`inline-flex shrink-0 gap-0.5 ${ESTREITA}`} aria-hidden="true">
      {FAIXA.map((etapa, i) => (
        <i
          key={etapa}
          className={`h-2.5 w-[13px] ${
            concluida
              ? 'bg-sv-verde'
              : i < atual
                ? 'bg-sv-tinta'
                : i === atual
                  ? 'bg-sv-amarelo shadow-[0_0_0_1.5px_var(--sv-regua-forte)]'
                  : 'bg-sv-regua'
          }`}
        />
      ))}
    </span>
  );
}

function Dias({ linha }: { linha: LinhaDeOs }) {
  if (linha.encerrada) return null;
  if (linha.suspensa) {
    return (
      <span
        title="Suspensa: não conta dias"
        className="inline-flex min-w-[34px] shrink-0 items-center justify-center rounded-[2px] border-[1.5px] border-dashed border-sv-tinta-3 px-1.5 py-px text-sv-tinta-2"
      >
        <PausaIcon size={14} />
        <span className="sr-only">suspensa</span>
      </span>
    );
  }
  const dica = linha.semAndamento ? `Sem andamento · ${linha.dias} dias nesta etapa` : `${linha.dias} dias nesta etapa`;
  return (
    <span
      title={dica}
      className={`inline-block min-w-[34px] shrink-0 rounded-[2px] px-1.5 py-px text-center font-placa text-[14px] font-bold tabular-nums ${
        linha.semAndamento ? 'bg-sv-amarelo text-sv-sobre-amarelo' : 'text-sv-tinta-2'
      }`}
    >
      <span aria-hidden="true">{linha.dias}d</span>
      <span className="sr-only">{dica}</span>
    </span>
  );
}

export function GestaoView() {
  const { currentUser, tickets, ticketsLoading, ticketsError, refreshTickets } = useApp();
  const canAccess = currentUser?.role === 'Admin' || currentUser?.role === 'Gestor';
  const agora = useAgora();

  // ── Dados ────────────────────────────────────────────────────────────────────
  const [sites, setSites] = useState<CatalogSite[]>([]);
  // Ids das sedes do território (o servidor calcula; null = Admin, vê todas).
  const [sedesDoEscopo, setSedesDoEscopo] = useState<string[] | null>(null);
  // ⚠️ Catálogo que falhou não some em silêncio: sem ele o menu Sedes mostra só as
  // sedes que têm OS, e a sigla da linha cai no nome gravado. A tela avisa no menu.
  const [catalogoFalhou, setCatalogoFalhou] = useState(false);
  useEffect(() => {
    if (!canAccess) return;
    let vivo = true;
    // A sigla da sede vem do catálogo; sem ele, a linha cai no nome gravado na OS.
    void fetchCatalog()
      .then(catalogo => {
        if (!vivo) return;
        setSites(catalogo.sites);
        setSedesDoEscopo(catalogo.sedesDoEscopo);
        setCatalogoFalhou(false);
      })
      .catch(erro => {
        console.error('Gestão: o catálogo de sedes não carregou.', erro);
        if (vivo) setCatalogoFalhou(true);
      });
    return () => {
      vivo = false;
    };
  }, [canAccess]);

  const todas = useMemo(() => tickets.map(t => linhaDaOs(t, sites, agora)), [tickets, sites, agora]);
  const osCarregando = ticketsLoading && tickets.length === 0;
  // ⚠️ Lista que não carregou não é lista vazia: "Nenhuma OS" aqui mentiria.
  const osFalharam = !ticketsLoading && Boolean(ticketsError) && tickets.length === 0;
  const bloqueado = osCarregando || osFalharam;

  // ── Tela ─────────────────────────────────────────────────────────────────────
  // Placa, Minhas, ordem, Equipe e Responsável nascem da URL (F3.12, C2: a porta do Início),
  // com a precedência de `filtrosDaQuery` (o recorte anula os filtros).
  const [daUrl] = useState(lerFiltrosDaUrl);
  const [placa, setPlaca] = useState<PlacaDaFila>(daUrl.placa);
  const [minhas, setMinhas] = useState(daUrl.minhas);
  const [ordem, setOrdem] = useState<OrdemDaFila>(daUrl.ordem);
  const [equipes, setEquipes] = useState<string[]>(daUrl.equipes);
  // ⚠️ CÓDIGOS, NÃO E-MAILS (`codigoDoResponsavel`): é o que vai para a URL. O filtro usa os
  // e-mails, resolvidos contra a lista (`responsaveisValidos`).
  const [responsaveis, setResponsaveis] = useState<string[]>(daUrl.responsaveis);
  // A "Nova OS" (F3.12): o formulário logado ocupa a tela, e registrar volta com a OS aberta.
  const [novaOs, setNovaOs] = useState(false);
  const novaOsRef = useRef<HTMLButtonElement>(null);
  const [sedes, setSedes] = useState<string[]>([]);
  const [concluidas, setConcluidas] = useState(false);
  // A busca que veio do topo do Início/Indicadores (`?busca=`, 17/12) nasce aqui e fica na URL
  // até a pessoa mexer nela; ao sair da tela, sai da URL. Gravar de novo no efeito (e não só
  // ler) é o que a mantém depois da desmontagem de mentira do StrictMode.
  const [busca, setBusca] = useState(lerBuscaDaUrl);
  const buscaDaUrl = useRef(busca);
  useEffect(() => {
    if (busca && busca === buscaDaUrl.current) gravarBuscaNaUrl(busca);
    else tirarBuscaDaUrl();
  }, [busca]);
  useEffect(() => () => tirarBuscaDaUrl(), []);
  const [menuSedes, setMenuSedes] = useState(false);
  // O recorte que veio de um clique nos Indicadores (F3.10): essas OS e só elas, até a
  // pessoa voltar à fila toda ou mexer num filtro da Gestão.
  const [recorte, setRecorte] = useState(() => lerRecorteDaUrl());
  // ⚠️ A OS SELECIONADA É DESTA TELA, e nasce da URL. O `activeTicketId` do contexto
  // não serve: ele escolhe `tickets[0]` sozinho quando está vazio, e a Gestão abriria
  // com uma OS que ninguém escolheu.
  const [selecionada, setSelecionada] = useState<string | null>(() => lerOsDaUrl());
  // O foco do teclado é um ID, e não a posição: o poll reordena a lista e a posição
  // passaria a apontar para outra OS.
  const [foco, setFoco] = useState<string | null>(selecionada);

  const raizRef = useRef<HTMLDivElement>(null);
  // Os rascunhos do compositor, por OS e só na memória: trocar de OS (J/K) ou fechar o
  // painel não perde o texto. Ninguém aqui os ouve: digitar não redesenha a lista.
  const [rascunhos] = useState(criarGuardaDeRascunhos);
  const buscaRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const botaoSedesRef = useRef<HTMLButtonElement>(null);
  // O modal de ação aberto, pela OS que ele mexe (os modais leem a OS viva do contexto).
  const [modal, setModal] = useState<{ acao: AcaoDoPainel; id: string } | null>(null);
  // ⚠️ A OS SUMIU COM O MODAL ABERTO: o modal some sozinho (sem OS, não desenha), mas o
  // estado ficava, e a OS voltando no próximo poll reabria o modal do nada (auditor, F2.1d).
  useEffect(() => {
    if (modal && !tickets.some(t => t.id === modal.id)) setModal(null);
  }, [modal, tickets]);
  const { alternar: alternarAgua, salvandoAgua } = useAlternarAgua();
  const gravarResponsavel = useGravarResponsavel();
  // A OS que está sendo assumida pelo "Assumir" do painel (uma por vez).
  const [assumindo, setAssumindo] = useState<string | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  // O erro da água e o do PDF, sem `window.alert`: uma frase só, na faixa abaixo das placas.
  const [aviso, setAviso] = useState<string | null>(null);
  // O que deu certo e não deixa rastro na tela (a OS excluída some): sem o vermelho do aviso.
  const [feito, setFeito] = useState<string | null>(null);

  /*
   * EQUIPE E RESPONSÁVEL (F3.12, paridade com a Gestão antiga): as opções saem das OS que a
   * tela tem (todas, concluídas também), como lá: o diretório inteiro traria nomes sem OS.
   * ⚠️ O QUE VEIO DA URL E NÃO É OPÇÃO NÃO VALE, mas só com a lista na mão: antes dela
   * nenhuma equipe "existe", e a da URL se perderia antes de poder valer.
   */
  const opcoesDeEquipe = useMemo(
    () => [...new Set(todas.map(equipeDaLinha).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [todas]
  );
  const nomesDosResponsaveis = useMemo(() => {
    const nomes = new Map<string, string>();
    for (const l of todas) if (l.responsavelEmail) nomes.set(l.responsavelEmail, l.responsavel || l.responsavelEmail);
    return nomes;
  }, [todas]);
  const equipesValidas = useMemo(
    () => (bloqueado ? equipes : equipes.filter(e => opcoesDeEquipe.includes(e))),
    [bloqueado, equipes, opcoesDeEquipe]
  );
  const responsaveisValidos = useMemo(
    () => (bloqueado ? [] : responsaveisDosCodigos(responsaveis, nomesDosResponsaveis.keys())),
    [bloqueado, responsaveis, nomesDosResponsaveis]
  );
  // Antes da lista, o código da URL fica como veio (não dá para conferir ainda).
  const responsaveisNaUrl = useMemo(
    () => (bloqueado ? responsaveis : responsaveisValidos.map(codigoDoResponsavel)),
    [bloqueado, responsaveis, responsaveisValidos]
  );

  const termo = busca.trim();
  const meuEmail = currentUser?.email || '';
  const escolhas = useMemo(
    () => ({
      placa,
      minhas,
      sedes,
      concluidas,
      busca,
      meuEmail,
      recorte: recorte?.ids ?? null,
      ordem,
      equipes: equipesValidas,
      responsaveis: responsaveisValidos,
    }),
    [placa, minhas, sedes, concluidas, busca, meuEmail, recorte, ordem, equipesValidas, responsaveisValidos]
  );
  const linhas = useMemo(() => recortarFila(todas, escolhas), [todas, escolhas]);
  const contagem = useMemo(() => contarPlacas(todas, escolhas), [todas, escolhas]);
  const contasDasOpcoes = useMemo(() => contarOpcoesDaFila(todas, escolhas), [todas, escolhas]);
  const opcoesDoMenuDeEquipe = opcoesDeEquipe.map(e => ({ valor: e, rotulo: e, conta: contasDasOpcoes.equipes.get(e) || 0 }));
  const opcoesDoMenuDeResponsavel = [
    { valor: SEM_RESPONSAVEL, rotulo: 'Sem responsável', conta: contasDasOpcoes.responsaveis.get(SEM_RESPONSAVEL) || 0 },
    ...[...nomesDosResponsaveis.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
      .map(([email, nome]) => ({ valor: email, rotulo: nome, conta: contasDasOpcoes.responsaveis.get(email) || 0 })),
  ];

  // A URL acompanha os filtros (mexer num filtro reescreve); ao sair da tela, eles saem dela.
  useEffect(() => {
    gravarFiltrosNaUrl({ placa, minhas, ordem, equipes: equipesValidas, responsaveis: responsaveisNaUrl });
  }, [placa, minhas, ordem, equipesValidas, responsaveisNaUrl]);
  useEffect(() => () => tirarFiltrosDaUrl(), []);

  // Sedes das OS + as do cadastro que a pessoa alcança, como na Gestão antiga: sede
  // recém-criada, ainda sem OS, também aparece.
  const opcoesDeSede = useMemo(() => {
    const doCadastro = (currentUser?.role === 'Admin' ? sites : sites.filter(s => sedesDoEscopo?.includes(s.id))).map(
      s => s.code || s.name
    );
    return [...new Set([...todas.map(l => l.sede), ...doCadastro].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [todas, sites, sedesDoEscopo, currentUser?.role]);

  /*
   * ⚠️ FOCO NUMA OS QUE NÃO ESTÁ NA LISTA (sumiu no poll, ou o filtro a tirou): nenhuma
   * linha fica destacada, o J vai para a primeira e o K para a última. Antes a posição
   * caía em 0 e o J somava 1: pulava a primeira linha (auditor, F2.1b). Sem nada
   * escolhido ainda (`foco` vazio), a primeira linha continua sendo o ponto de partida.
   */
  const posicaoDoFoco = linhas.findIndex(l => l.ticket.id === foco);
  const focoForaDaLista = Boolean(foco) && posicaoDoFoco === -1;
  const indiceDoFoco = focoForaDaLista ? -1 : Math.max(0, posicaoDoFoco);
  const aberta = selecionada ? todas.find(l => l.ticket.id === selecionada) || null : null;
  const naLista = Boolean(selecionada && linhas.some(l => l.ticket.id === selecionada));
  /*
   * ⚠️ A OS QUE SOME DA LISTA COM O PAINEL ABERTO (o poll não a trouxe: apagada, ou saiu
   * do território) continua no painel com o último estado que chegou, e um aviso. Sem
   * isto o painel virava "não existe" no meio da leitura, sem dizer o que aconteceu.
   */
  const [ultimaVista, setUltimaVista] = useState<LinhaDeOs | null>(null);
  if (aberta && aberta !== ultimaVista) setUltimaVista(aberta);
  // Com a lista carregando ou falhando, sumir não quer dizer nada: valem os avisos da lista.
  const mostrada = aberta || (!bloqueado && ultimaVista?.ticket.id === selecionada ? ultimaVista : null);
  // C4 (F3.5): contado na lista que a tela já tem, no território que o servidor mandou (A14).
  const noMesmoLocal = useMemo(() => (mostrada ? abertasNoMesmoLocal(mostrada, todas) : []), [mostrada, todas]);

  // ── Ações ────────────────────────────────────────────────────────────────────
  const rolarAte = (id: string) =>
    document.querySelector(`[data-os="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  /**
   * ⚠️ O J/K LEVA O FOCO DO NAVEGADOR JUNTO COM O DESTAQUE. Sem isto o foco ficava no
   * botão da linha clicada antes (o Esc o devolve para lá) e o Enter, que num botão é
   * do botão, abria a OS antiga em vez da destacada (auditor, F2.1a).
   */
  const focarLinha = (id: string) => {
    document.querySelector<HTMLElement>(`[data-os="${CSS.escape(id)}"] button`)?.focus({ preventScroll: true });
    rolarAte(id);
  };

  const selecionar = (id: string) => {
    setSelecionada(id);
    setFoco(id);
    gravarOsNaUrl(id);
    // O "OS-x excluída." é da ação que acabou: abrir outra OS já é a próxima coisa.
    setFeito(null);
  };
  const fechar = () => {
    const id = selecionada;
    setSelecionada(null);
    gravarOsNaUrl(null);
    // O foco volta para a linha de onde a OS saiu, não para o topo da página.
    requestAnimationFrame(() => {
      const alvo = id ? document.querySelector<HTMLElement>(`[data-os="${CSS.escape(id)}"] button`) : null;
      (alvo || buscaRef.current)?.focus();
    });
  };
  const limparBusca = () => {
    setBusca('');
    buscaRef.current?.focus();
  };
  /** Qualquer filtro da Gestão tira o recorte dos Indicadores: ele não se soma a eles. */
  const sairDoRecorte = () => {
    if (!recorte) return;
    setRecorte(null);
    tirarRecorteDaUrl();
  };
  const escolherPlaca = (id: PlacaDaFila) => {
    setPlaca(id);
    setBusca('');
    sairDoRecorte();
  };

  /**
   * A volta da "Nova OS" (F3.12). Registrada, a OS nova abre no painel (o `addTicket` já a
   * pôs na lista) e o foco vai para a linha dela; desistindo, volta ao botão.
   */
  // `undefined`: não voltou; `null`: voltou sem registrar. Lido depois que a lista voltou à tela.
  const voltouDaNovaOs = useRef<string | null | undefined>(undefined);
  const voltarDaNovaOs = (criada?: string) => {
    setNovaOs(false);
    voltouDaNovaOs.current = criada || null;
    if (criada) {
      selecionar(criada);
      setAviso(null);
      setFeito(`${criada} registrada. Ela está aberta ao lado.`);
    }
  };
  // ⚠️ Num efeito, e não num `requestAnimationFrame`: o registrar volta de um `await`, e o
  // quadro seguinte podia chegar antes de a lista estar de volta no DOM.
  useEffect(() => {
    if (novaOs || voltouDaNovaOs.current === undefined) return;
    const criada = voltouDaNovaOs.current;
    voltouDaNovaOs.current = undefined;
    const linha = criada ? document.querySelector<HTMLElement>(`[data-os="${CSS.escape(criada)}"] button`) : null;
    if (criada) rolarAte(criada);
    (linha || novaOsRef.current)?.focus();
  }, [novaOs]);
  // No formulário, o "Gestão" do menu do topo é o Voltar dele (pergunta antes de descartar o
  // que foi escrito), como em Minhas solicitações. A tela já é a atual: sem isto, nada acontecia.
  useEffect(() => {
    if (!novaOs) return;
    const noMenu = (event: globalThis.MouseEvent) => {
      if (!(event.target as Element | null)?.closest('nav[aria-label="Telas"] button[aria-current="page"]')) return;
      event.preventDefault();
      event.stopPropagation();
      document.querySelector<HTMLButtonElement>('[data-voltar-do-formulario]')?.click();
    };
    document.addEventListener('click', noMenu, true);
    return () => document.removeEventListener('click', noMenu, true);
  }, [novaOs]);

  /**
   * ⚠️ A ÁGUA DA LINHA NÃO ABRE A OS: o clique para no botão (`stopPropagation`), senão a
   * linha inteira seria selecionada junto. Um clique por vez por OS (o gancho ignora o
   * segundo com o primeiro no ar). O estado novo aparece na hora (o `updateTicket` é
   * otimista) e volta atrás, com o aviso, se não gravar.
   */
  const trocarAgua = async (ticket: Ticket) => {
    setAviso(null);
    if ((await alternarAgua(ticket)) === false) {
      setAviso(`A goteira da ${ticket.id} não mudou. Verifique a conexão e tente de novo.`);
    }
  };

  /**
   * O PDF DA LISTA: as linhas são as da tela, na ordem da tela, e o recorte vai escrito
   * no papel (`filtrosDoPdf`). As colunas e o porquê de as linhas saírem daqui estão em
   * `utils/linhaDoPdf`; o servidor ainda confere o território de cada OS.
   */
  const exportarPdf = async () => {
    if (gerandoPdf) return;
    setGerandoPdf(true);
    setAviso(null);
    try {
      const agoraDoPdf = new Date();
      const blob = await baixarPdfDaLista({
        linhas: linhas.map(l => linhaDoPdf(l.ticket, l.sede, agoraDoPdf)),
        filtros: filtrosDoPdf(escolhas, valor =>
          valor === SEM_RESPONSAVEL ? 'Sem responsável' : nomesDosResponsaveis.get(valor) || valor
        ),
        total: tickets.length,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'gestao-de-os.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (erro) {
      setAviso(mensagemDeErro(erro, 'O PDF da lista não saiu. Confira a conexão e tente de novo.'));
    } finally {
      setGerandoPdf(false);
    }
  };

  const abrirAcao = (acao: AcaoDoPainel) => {
    if (selecionada) setModal({ acao, id: selecionada });
  };
  /** Quem abriu o modal pode ter sumido (o "Reabrir" de uma OS que reabriu): o foco cai na 1ª ação do painel. */
  const primeiraAcaoDoPainel = () => document.querySelector<HTMLElement>('[data-acao-da-os]');

  /**
   * A OS EXCLUÍDA (F3.2): o servidor já a apagou. O modal e o painel fecham, o `?os=` sai
   * da URL, o rascunho dela sai da guarda e a lista recarrega. ⚠️ O foco vai para a
   * primeira linha que NÃO é ela: a linha dela ainda está na tela até a lista voltar, e o
   * foco que caísse ali iria para o `body` quando ela sumisse.
   */
  const excluida = (id: string) => {
    setModal(null);
    if (selecionada === id) {
      setSelecionada(null);
      gravarOsNaUrl(null);
    }
    if (foco === id) setFoco(null);
    rascunhos.chaves.delete(id);
    rascunhos.mudar(estado => semRascunhoDe(estado, id));
    setAviso(null);
    setFeito(`${id} excluída.`);
    // ⚠️ CARGA COMPLETA, não a silenciosa: a silenciosa é por DELTA, que não traz exclusão,
    // e a linha apagada ficaria na lista até a próxima reconciliação. Com a lista na tela,
    // a completa não pisca: o "Carregando" só aparece com a lista vazia.
    void refreshTickets();
  };
  const focoDepoisDeExcluir = () =>
    document.querySelector<HTMLElement>(`table tbody tr[data-os]:not([data-os="${CSS.escape(modal?.id || '')}"]) button`) ||
    buscaRef.current;

  /**
   * "Assumir" na placa "Sem responsável": a pessoa logada vira responsável, com a mesma
   * gravação e a mesma entrada de histórico do modal (`useGravarResponsavel`). O botão
   * some quando grava, e o foco vai para o "Atribuir" (que pode desfazer).
   */
  const assumir = async (ticket: Ticket) => {
    if (assumindo || !currentUser?.email) return;
    setAssumindo(ticket.id);
    setAviso(null);
    try {
      const problema = await gravarResponsavel(ticket, { email: currentUser.email, name: currentUser.name || currentUser.email });
      if (problema) {
        setAviso(`A ${ticket.id} continua sem responsável: ${problema}`);
        return;
      }
      requestAnimationFrame(() => document.querySelector<HTMLElement>(BOTAO_ATRIBUIR)?.focus());
    } finally {
      setAssumindo(null);
    }
  };

  // Ao montar com `?os=` ou `?recorte=`, regrava a URL na forma normalizada (desde 17/12 a
  // tela vai no caminho, `/gestao`, e isto não acrescenta mais nada). O recorte dos
  // Indicadores vai embora com a tela ao sair dela.
  useEffect(() => {
    if (recorte) pedirRecorteNaUrl(recorte.ids, recorte.rotulo, selecionada);
    else if (selecionada) gravarOsNaUrl(selecionada);
    return () => tirarRecorteDaUrl();
    // Só na montagem: depois disso, quem grava é `selecionar`/`fechar`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * O TRIAR NA CHEGADA (F3.5): o "Aceitar OS" da Caixa leva para cá com `?os=…&triar=1`. O
   * pedido sai da URL na montagem (recarregar não reabre) e vale UMA vez, quando a lista
   * chega: com a OS ainda em Nova OS, o Triar abre por cima; se outra pessoa já triou, a
   * faixa diz e o painel mostra como ela está.
   */
  const [triarNaChegada, setTriarNaChegada] = useState(() => Boolean(selecionada) && lerTriarDaUrl());
  useEffect(() => {
    tirarTriarDaUrl();
  }, []);
  useEffect(() => {
    if (!triarNaChegada || !selecionada || osCarregando) return;
    setTriarNaChegada(false);
    if (!aberta) return;
    if (aberta.etapa === ETAPA.NOVA) setModal({ acao: 'triar', id: selecionada });
    else setAviso(`A ${selecionada} já saiu de Nova OS (agora em ${aberta.etapa}): outra pessoa triou.`);
  }, [triarNaChegada, selecionada, osCarregando, aberta]);

  // Quem chega pelo link (ou recarrega) com `?os=` vê a linha, mesmo no fim da lista.
  const rolouParaAUrl = useRef(false);
  useEffect(() => {
    if (rolouParaAUrl.current || !selecionada || !naLista) return;
    rolouParaAUrl.current = true;
    rolarAte(selecionada);
  }, [selecionada, naLista]);

  useAtalhosDaLista({
    // Com o formulário da Nova OS na tela, J/K/E/Esc não mexem na lista escondida.
    ativo: canAccess && !novaOs,
    raizRef,
    buscaRef,
    total: linhas.length,
    travado: bloqueado,
    onEscapePrimeiro: () => {
      if (!menuSedes) return false;
      setMenuSedes(false);
      botaoSedesRef.current?.focus();
      return true;
    },
    onFechar: () => {
      if (selecionada) fechar();
    },
    onMover: passo => {
      const alvo = focoForaDaLista
        ? passo === 1
          ? 0
          : linhas.length - 1
        : Math.min(Math.max(indiceDoFoco + passo, 0), linhas.length - 1);
      const proxima = linhas[alvo].ticket.id;
      setFoco(proxima);
      if (selecionada) selecionar(proxima);
      focarLinha(proxima);
    },
    onAbrir: () => {
      if (indiceDoFoco >= 0) selecionar(linhas[indiceDoFoco].ticket.id);
    },
    // R escreve: leva o foco ao compositor da OS aberta (se houver um na tela).
    // E troca a etapa (ou reabre, na encerrada), A atribui e P edita a OS (F3.4): apertam o botão do painel,
    // com o foco nele antes, para o modal devolver o foco ao botão quando fechar (a
    // moldura `Dialogo` guarda quem tinha o foco).
    onTecla: tecla => {
      // T tria a Nova OS (F3.5); na Nova OS não há "Trocar etapa", e o E também tria.
      const botaoDaTecla = { e: `${BOTAO_TROCAR_ETAPA}, ${BOTAO_TRIAR}`, t: BOTAO_TRIAR, a: BOTAO_ATRIBUIR, p: BOTAO_EDITAR }[tecla.toLowerCase()];
      if (botaoDaTecla) {
        const botao = document.querySelector<HTMLButtonElement>(botaoDaTecla);
        if (!botao) return false;
        botao.focus();
        botao.click();
        return true;
      }
      if (tecla !== 'r' && tecla !== 'R') return false;
      const campo = document.getElementById(ID_DO_TEXTO_DO_COMPOSITOR);
      if (!campo) return false;
      campo.focus();
      return true;
    },
  });

  // O menu de sedes fecha ao clicar fora dele.
  useEffect(() => {
    if (!menuSedes) return;
    const fora = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuSedes(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [menuSedes]);

  useNovidadesDaTela('gestao', canAccess && !osCarregando && !osFalharam);

  if (!canAccess) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta">
        <div className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          <h1 className="text-[18px] font-semibold text-sv-tinta">A Gestão é do Admin e do Gestor.</h1>
          <p>Seu perfil{currentUser?.role ? ` (${currentUser.role})` : ''} acompanha as próprias solicitações pelo Início.</p>
        </div>
      </div>
    );
  }

  /*
   * A NOVA OS (F3.12): o MESMO formulário logado de Minhas solicitações (F3.11), com o
   * mesmo envio (`addTicket`). Nome e e-mail do cadastro, e-mail fixo: a OS nasce no nome
   * de quem a abriu. Região e sede vêm do cadastro quando ele tem uma só; senão, escolhe-se.
   */
  if (novaOs) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
        <PublicFormView
          logado={{
            nome: currentUser?.name || '',
            email: currentUser?.email || '',
            siteIds: currentUser?.siteIds,
            regionIds: currentUser?.regionIds,
            daGestao: true,
          }}
          onBack={voltarDaNovaOs}
        />
      </div>
    );
  }

  // ── Desenho ──────────────────────────────────────────────────────────────────
  const corpoDaLista = () => {
    if (osCarregando) {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando as OS…
        </div>
      );
    }
    if (osFalharam) {
      return (
        <div role="alert" className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />
            As OS não carregaram.
          </b>
          <span>Nada foi alterado. Confira a conexão e tente de novo.</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void refreshTickets()} disabled={ticketsLoading}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (linhas.length === 0) {
      return (
        <div aria-live="polite" className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          {tickets.length === 0 ? (
            <>
              <b className="text-[18px] text-sv-tinta">Nenhuma OS no seu território.</b>
              <span>As OS que chegarem por e-mail ou pelo formulário aparecem aqui.</span>
            </>
          ) : !termo && recorte ? (
            <>
              <b className="text-[18px] text-sv-tinta">Nenhuma destas OS está na sua lista.</b>
              <span>Elas podem ter sido excluídas, ou são de fora do seu território.</span>
              <button type="button" className={`${acao} mt-2`} onClick={sairDoRecorte}>
                Voltar à fila toda
              </button>
            </>
          ) : termo ? (
            <>
              <b className="text-[18px] text-sv-tinta">Nenhuma OS com “{termo}”.</b>
              <span>Procurei em todas, inclusive nas concluídas.</span>
              <button type="button" className={`${acao} mt-2`} onClick={limparBusca}>
                Limpar busca
              </button>
            </>
          ) : (
            <>
              <b className="text-[18px] text-sv-tinta">Nenhuma OS aqui.</b>
              <span>Tire um filtro ou busque pelo número (Ctrl K).</span>
            </>
          )}
        </div>
      );
    }
    return (
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">{plural(linhas.length, 'OS na lista', 'OS na lista')}</caption>
        <thead>
          <tr>
            <th scope="col" className={`${cabecalho} w-[124px] pl-[18px] @max-[700px]:w-[112px]`}>
              OS
            </th>
            <th scope="col" className={`${cabecalho} w-[30px] px-0 text-center ${MUITO_ESTREITA}`}>
              <span className="sr-only">Goteira</span>
            </th>
            {/* O NOME DA OS (F3.5) junta sede, ambiente, andar e assunto: a coluna "Sede · local"
                saiu. A sede continua no começo do nome (e no filtro Sedes), e o "local" antigo
                era o "E-mail" de nascença em 98% das OS (medido em 10/12). */}
            <th scope="col" className={cabecalho}>
              Nome da OS
            </th>
            <th scope="col" className={`${cabecalho} w-[13%] ${ESCONDE_CLASSIFICACAO}`}>
              Classificação
            </th>
            {/* A ORDEM MORA AQUI (pedido do dono, 17/12), no lugar dos botões "Mais paradas" e
                "Mais recentes" da barra: o clique alterna, `aria-sort` diz qual vale. Descendente
                é a "mais paradas" (`ordenarFila`: travadas e sem andamento primeiro, depois mais
                dias na etapa); ascendente, a que entrou na etapa por último primeiro. Continua
                no `?ordem=` e no PDF da lista, e não tira o recorte: ordem não esconde OS. */}
            <th
              scope="col"
              aria-sort={ordem === 'parada' ? 'descending' : 'ascending'}
              className={`${cabecalho} w-[290px] @max-[960px]:w-[200px] @max-[700px]:w-[150px]`}
            >
              <button
                type="button"
                onClick={() => setOrdem(ordem === 'parada' ? 'recente' : 'parada')}
                title={ordem === 'parada' ? 'Ordenar: mais paradas primeiro (clique para as mais recentes)' : 'Ordenar: mais recentes primeiro (clique para as mais paradas)'}
                className="inline-flex min-h-6 max-w-full items-center gap-1 rounded-[2px] border-0 bg-transparent p-0 font-semibold text-inherit hover:text-sv-tinta"
              >
                <span className="truncate">Etapa · dias</span>
                {ordem === 'parada' ? (
                  <SetaBaixoIcon size={14} className="shrink-0" />
                ) : (
                  <SetaCimaIcon size={14} className="shrink-0" />
                )}
              </button>
            </th>
            <th scope="col" className={`${cabecalho} w-[19%] @max-[960px]:w-[28%]`}>
              Responsável<span className={MUITO_ESTREITA}> · próxima ação</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha, i) => {
            const { ticket } = linha;
            const estaAberta = selecionada === ticket.id;
            const fundo = estaAberta ? 'bg-sv-azul-claro' : i === indiceDoFoco ? 'bg-sv-placa' : 'group-hover:bg-sv-placa/70';
            const cor = estaAberta || (!selecionada && !linha.encerrada) ? 'text-sv-tinta' : 'text-sv-tinta-2';
            const c = `${celula} ${fundo} ${cor}`;
            // ⚠️ Na linha aberta o alerta sai do vermelho: no tema escuro, #f0566a sobre o
            // azul-claro dá 4,28:1 (abaixo de 4,5). O texto continua dizendo o problema.
            const alerta = estaAberta ? 'text-sv-tinta' : 'text-sv-vermelho';
            const quando = linha.suspensa
              ? `Suspensa${linha.suspensaAte ? ` até ${linha.suspensaAte}` : ''}`
              : linha.proxima || (linha.encerrada ? linha.etapa.toLowerCase() : 'sem próxima ação');
            return (
              <tr
                key={ticket.id}
                data-os={ticket.id}
                // Clicar de novo na linha aberta fecha o painel (dono, 17/12).
                onClick={() => (estaAberta ? fechar() : selecionar(ticket.id))}
                className="group cursor-pointer"
              >
                <td className={`${c} pl-[18px]`}>
                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation();
                      // Só o clique do mouse fecha (detail > 0): o Enter do teclado na linha aberta
                      // continua nela, como antes (J/K + Enter).
                      if (estaAberta && event.detail > 0) fechar();
                      else selecionar(ticket.id);
                    }}
                    aria-current={estaAberta ? 'true' : undefined}
                    className="inline-flex min-h-6 items-center gap-1.5 border-0 bg-transparent p-0 font-placa text-[16px] font-bold tracking-[0.02em] text-inherit tabular-nums"
                  >
                    <span className="inline-flex w-3.5 shrink-0 text-sv-azul" aria-hidden="true">
                      {estaAberta && <SetaDireitaIcon size={14} />}
                    </span>
                    {/* Vaga fixa da zebra: com ou sem ela, o número começa no mesmo lugar. */}
                    <span className="inline-flex w-4 shrink-0" aria-hidden="true">
                      {linha.travada && (
                        <span
                          title="Travada: falta classificação"
                          className="inline-block h-4 w-4 rounded-[2px] bg-[repeating-linear-gradient(-45deg,var(--sv-amarelo)_0_4px,var(--sv-zebra-escura)_4px_8px)]"
                        />
                      )}
                    </span>
                    {ticket.id}
                    {linha.travada && <span className="sr-only">, travada: falta classificação</span>}
                  </button>
                </td>
                <td className={`${c} px-0 text-center ${MUITO_ESTREITA}`}>
                  {/* Marcada, a gota fica sempre; solta, aparece no hover e no foco da linha
                      (como no protótipo). ⚠️ Encerrada não tem gota: o aviso de chuva só lê
                      OS abertas (`api/_lib/rainAlert.js`), e ligar ali não avisaria ninguém. */}
                  {!linha.encerrada && (
                  <button
                    type="button"
                    aria-pressed={Boolean(ticket.waterIssue)}
                    aria-disabled={salvandoAgua(ticket.id) || undefined}
                    aria-label={`Goteira na ${ticket.id}`}
                    title={tituloDaAgua(linha.encerrada)}
                    onClick={event => {
                      event.stopPropagation();
                      void trocarAgua(ticket);
                    }}
                    className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-[3px] border-0 bg-transparent align-middle hover:bg-sv-chao aria-disabled:cursor-wait ${
                      ticket.waterIssue ? 'text-sv-azul' : 'text-sv-tinta-2 hover:text-sv-tinta'
                    } ${
                      ticket.waterIssue || salvandoAgua(ticket.id) || i === indiceDoFoco
                        ? ''
                        : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    <AguaIcon size={16} />
                  </button>
                  )}
                </td>
                <td className={c} title={linha.nome}>
                  <div className={umaLinha}>{linha.nome}</div>
                </td>
                <td className={`${c} ${ESCONDE_CLASSIFICACAO}`} title={linha.classificacao || undefined}>
                  {linha.classificacao ? (
                    <div className={`${umaLinha} text-sv-tinta-2`}>{linha.classificacao}</div>
                  ) : linha.travada ? (
                    <span className={`font-placa text-[12px] font-bold uppercase tracking-[0.06em] ${alerta}`}>classificar</span>
                  ) : (
                    <span className="text-sv-tinta-2">—</span>
                  )}
                </td>
                <td className={c}>
                  <span className="flex min-w-0 items-center gap-2">
                    <Faixa linha={linha} />
                    <Dias linha={linha} />
                    <span className="truncate font-placa text-[14px] font-semibold text-sv-tinta-2">{linha.etapa}</span>
                  </span>
                </td>
                <td className={c} title={[linha.responsavel, quando].filter(Boolean).join(' · ')}>
                  <div className={umaLinha}>
                    {linha.responsavel ? (
                      linha.responsavel
                    ) : linha.encerrada ? (
                      <span className="text-sv-tinta-2">—</span>
                    ) : (
                      <b className={`font-semibold ${alerta}`}>Sem responsável</b>
                    )}
                    <span className={`text-sv-tinta-2 ${MUITO_ESTREITA}`}>
                      {' · '}
                      {quando}
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <div
      ref={raizRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]"
    >
      {/* O nome da tela fica para o leitor de tela; quem vê lê o item aceso no menu do topo.
          A busca, que procura em TODAS as OS, mora no topo (F3.1). */}
      <h1 className="sr-only">Gestão</h1>
      <BuscaDeOs
        inputRef={buscaRef}
        value={busca}
        onChange={event => setBusca(event.target.value)}
        onAbrirOs={selecionar}
        onKeyDown={event => {
          if (event.key === 'Enter' && linhas[0]) selecionar(linhas[0].ticket.id);
        }}
        placeholder="Buscar em todas as OS: número, assunto, sede, solicitante, responsável…"
        aria-label="Buscar em todas as OS por número, assunto, sede, local, classificação, solicitante ou responsável"
      />

      {/* Placas-filtro: as etapas, os recortes de problema e, à direita, os de quem olha.
          A "Nova OS" fica fora da barra de filtros: ela não filtra, e o nome é o da placa. */}
      <div className="flex items-start gap-3 border-b border-sv-regua px-[18px] py-3">
      <div role="toolbar" aria-label="Filtrar a lista de OS" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {PLACAS_DA_FILA.map(p => (
          <span key={p.id} className="contents">
            {p.separada && <span className="mx-1 w-px self-stretch bg-sv-regua" aria-hidden="true" />}
            <button
              type="button"
              aria-pressed={!termo && !recorte && placa === p.id}
              disabled={bloqueado}
              onClick={() => escolherPlaca(p.id)}
              className={`${TOM_DA_PLACA[p.tom]} ${termo || recorte ? 'opacity-45' : ''}`}
            >
              {p.rotulo}
              <span className={numeroDaPlaca}>{bloqueado ? '' : contagem[p.id]}</span>
            </button>
          </span>
        ))}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={placaLeve}
            aria-pressed={minhas}
            disabled={bloqueado}
            onClick={() => {
              setMinhas(atual => !atual);
              sairDoRecorte();
            }}
          >
            <PessoaIcon size={16} />
            Minhas
          </button>
          <div className="relative inline-flex" ref={menuRef}>
            <button
              ref={botaoSedesRef}
              type="button"
              className={placaLeve}
              aria-expanded={menuSedes}
              aria-haspopup="true"
              aria-pressed={sedes.length > 0}
              disabled={bloqueado}
              onClick={() => setMenuSedes(atual => !atual)}
            >
              <LocalIcon size={16} />
              Sedes
              {sedes.length > 0 && <span className={numeroDaPlaca}>{sedes.length}</span>}
              <SetaBaixoIcon size={16} />
            </button>
            {menuSedes && (
              <div
                role="group"
                aria-label="Sedes"
                className="absolute right-0 top-[38px] z-10 grid max-h-[60vh] min-w-[200px] gap-0.5 overflow-y-auto rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2 shadow-[0_8px_20px_var(--sv-sombra)]"
              >
                {catalogoFalhou && (
                  <span role="status" className="flex max-w-[260px] items-start gap-1.5 px-1 pb-1 text-[13px] text-sv-tinta-2">
                    <AvisoIcon size={14} className="mt-0.5 shrink-0" />
                    O cadastro de sedes não carregou: aparecem só as sedes que têm OS.
                  </span>
                )}
                {opcoesDeSede.length === 0 && <span className="px-1 text-[13px] text-sv-tinta-2">Nenhuma sede no seu território.</span>}
                {opcoesDeSede.map((sede, i) => (
                  <label key={sede} className="flex min-h-7 items-center gap-2 rounded-[2px] px-1 text-[14px] hover:bg-sv-chao">
                    <input
                      type="checkbox"
                      autoFocus={i === 0}
                      className="h-4 w-4"
                      checked={sedes.includes(sede)}
                      onChange={event => {
                        setSedes(atual => (event.target.checked ? [...atual, sede] : atual.filter(s => s !== sede)));
                        sairDoRecorte();
                      }}
                    />
                    {sede}
                  </label>
                ))}
                {sedes.length > 0 && (
                  <div className="mt-1 border-t border-sv-regua pt-1.5">
                    <button type="button" className={linkBotao} onClick={() => setSedes([])}>
                      Limpar sedes
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          {/* Filtro de uma opção só não aparece (a mesma regra dos Indicadores), a não ser
              que algo esteja marcado: sumir com o filtro ligado esconderia por que a lista encolheu. */}
          {(opcoesDeEquipe.length > 1 || equipesValidas.length > 0) && (
            <MenuDeFiltro
              rotulo="Equipe"
              icone={<PessoasIcon size={16} />}
              opcoes={opcoesDoMenuDeEquipe}
              marcados={equipesValidas}
              disabled={bloqueado}
              alinharDireita
              onChange={valores => {
                setEquipes(valores);
                sairDoRecorte();
              }}
            />
          )}
          {(opcoesDoMenuDeResponsavel.length > 1 || responsaveisValidos.length > 0) && (
            <MenuDeFiltro
              rotulo="Responsável"
              icone={<PessoaIcon size={16} />}
              opcoes={opcoesDoMenuDeResponsavel}
              marcados={responsaveisValidos}
              disabled={bloqueado}
              alinharDireita
              onChange={valores => {
                setResponsaveis(valores.map(codigoDoResponsavel));
                sairDoRecorte();
              }}
            />
          )}
          <button
            type="button"
            className={placaLeve}
            aria-pressed={concluidas}
            disabled={bloqueado}
            onClick={() => {
              setConcluidas(atual => !atual);
              sairDoRecorte();
            }}
          >
            <OkCirculoIcon size={16} />
            Concluídas
          </button>
          {/* As OS da lista NA TELA, na ordem da tela, com o recorte escrito no papel.
              Desligado com a lista vazia, como na antiga: PDF de zero OS é papel que não diz nada. */}
          <button
            type="button"
            className={placaLeve}
            aria-disabled={gerandoPdf || undefined}
            disabled={bloqueado || linhas.length === 0 || (Boolean(recorte) && !termo)}
            title={
              recorte && !termo
                ? 'O PDF da lista não sabe escrever o recorte dos Indicadores: volte à fila toda, ou use o PDF dos Indicadores'
                : linhas.length === 0
                  ? 'Nenhuma OS neste recorte'
                  : undefined
            }
            onClick={() => void exportarPdf()}
          >
            {gerandoPdf ? (
              <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
            ) : (
              <BaixarDocumentoIcon size={16} />
            )}
            {gerandoPdf ? 'Gerando PDF…' : 'PDF da lista'}
          </button>
        </div>
      </div>
      <button ref={novaOsRef} type="button" className={acaoPrincipal} onClick={() => setNovaOs(true)}>
        <CriarOsIcon size={16} />
        Nova OS
      </button>
      </div>

      {/* Sempre montada: região viva que nasce junto com o texto não é lida. */}
      <div role="alert">
        {aviso && (
          <div className="flex items-start gap-2 border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta">
            <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{aviso}</span>
            <button type="button" className={`${botaoIcone} -my-1`} aria-label="Fechar o aviso" onClick={() => setAviso(null)}>
              <FecharIcon size={14} />
            </button>
          </div>
        )}
      </div>
      <div role="status">
        {feito && (
          <div className="flex items-start gap-2 border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta">
            <OkCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-verde" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{feito}</span>
            <button type="button" className={`${botaoIcone} -my-1`} aria-label="Fechar o aviso" onClick={() => setFeito(null)}>
              <FecharIcon size={14} />
            </button>
          </div>
        )}
      </div>

      <div aria-live="polite">
        {recorte && !termo && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              Dos Indicadores: <b className="text-sv-tinta">{recorte.rotulo}</b> ·{' '}
              <span className="tabular-nums">{plural(linhas.length, 'OS', 'OS')}</span>
              {!bloqueado && linhas.length < recorte.ids.length && (
                <span className="tabular-nums">
                  {' '}
                  ({recorte.ids.length - linhas.length} de {recorte.ids.length} não {recorte.ids.length - linhas.length === 1 ? 'está' : 'estão'} na sua lista)
                </span>
              )}
            </span>
            <button type="button" className={linkBotao} onClick={sairDoRecorte}>
              Voltar à fila toda
            </button>
          </div>
        )}
        {termo && (
          <div className="border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta-2">
            Buscando <b className="text-sv-tinta">“{termo}”</b> em todas as OS, inclusive concluídas:{' '}
            <span className="tabular-nums">{plural(linhas.length, 'resultado', 'resultados')}</span> ·{' '}
            <button type="button" className={linkBotao} onClick={limparBusca}>
              limpar busca
            </button>
          </div>
        )}
      </div>

      <div
        className={`grid min-h-0 flex-1 ${selecionada ? 'grid-cols-[minmax(0,1fr)_clamp(360px,32vw,460px)]' : 'grid-cols-[minmax(0,1fr)]'}`}
      >
        {/* `overflow-auto` nos dois eixos, como em Terceiros: no desktop a tabela cabe e nada
            rola de lado; abaixo dele (fora do alvo) a soma das colunas fixas passa da
            largura e o resto fica alcançável pela rolagem, em vez de perdido. */}
        <div className="@container min-h-0 overflow-auto">{corpoDaLista()}</div>
        {selecionada && (
          // A rolagem é do painel inteiro, cabeçalho junto (como no protótipo); de lado, nunca.
          <section
            role="region"
            aria-label={`OS ${selecionada}`}
            // `scroll-pb`: o Tab que desce pela conversa não para escondido atrás do compositor, que gruda no pé.
            className="flex min-h-0 scroll-pb-48 flex-col overflow-y-auto overflow-x-hidden border-l-2 border-sv-regua-forte bg-sv-placa"
          >
            {mostrada ? (
              <PainelDaOs
                linha={mostrada}
                agora={agora}
                sumiu={!aberta}
                foraDoFiltro={Boolean(aberta) && !naLista}
                onFechar={fechar}
                onAbrirOs={selecionar}
                rascunhos={rascunhos}
                onAcao={abrirAcao}
                agua={{ onAlternar: () => void trocarAgua(mostrada.ticket), salvando: salvandoAgua(mostrada.ticket.id) }}
                assumir={{ onAssumir: () => void assumir(mostrada.ticket), assumindo: assumindo === mostrada.ticket.id }}
                podeExcluir={currentUser?.role === 'Admin'}
                noMesmoLocal={noMesmoLocal}
              />
            ) : (
              <>
                <div className="border-b border-sv-regua px-4 pb-3 pt-3.5">
                  <CabecalhoDoPainel id={selecionada} onFechar={fechar} />
                </div>
                <div className="grid justify-items-start gap-2 px-4 py-3 text-[14px] text-sv-tinta-2">
                  {osCarregando ? (
                    <p role="status">Carregando as OS…</p>
                  ) : osFalharam ? (
                    // ⚠️ Sem a lista, não dá para dizer que a OS não existe: ela só não chegou.
                    <p>As OS não carregaram, então ainda não dá para mostrar a {selecionada}. Tente de novo pela lista.</p>
                  ) : (
                    <p>
                      A {selecionada} não está entre as OS que você vê: ou não existe, ou é de fora do seu território.
                    </p>
                  )}
                </div>
              </>
            )}
          </section>
        )}
      </div>

      <div className="flex h-[30px] shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-sv-regua px-[18px] text-[12px] text-sv-tinta-2 max-md:hidden">
        {[
          [['CTRL K'], 'busca em tudo'],
          [['↑', '↓'], 'anda'],
          [['ENTER'], 'abre'],
          // Sem um T à parte: na Nova OS o E também tria, e a barra não cabe no tablet com mais um (largura-da-tela, +42 px).
          [['E'], 'etapa'],
          [['A'], 'atribui'],
          [['P'], 'edita'],
          [['R'], 'escreve'],
          [['CTRL', 'ENTER'], 'envia'],
          [['ESC'], 'fecha'],
        ].map(([teclasDoAtalho, oQue]) => (
          <span key={String(oQue)} className="inline-flex items-center gap-1">
            {(teclasDoAtalho as string[]).map(t => (
              <kbd key={t} className="rounded-[2px] border-[1.5px] border-sv-tinta-3 px-1 font-placa text-[11px] font-bold text-sv-tinta">
                {t}
              </kbd>
            ))}{' '}
            {oQue as string}
          </span>
        ))}
      </div>

      {/* Os modais desta tela (F2.1e). ⚠️ Com um deles aberto, J/K/E/A/R/Esc da lista ficam
          mudos: a guarda de `useAtalhosDaLista` olha `dialog[open]`, que a moldura
          (`Dialogo`, `showModal`) é. O Esc é do modal, e o foco volta ao botão que o abriu. */}
      {modal?.acao === 'etapa' && (
        <ModalTrocarEtapa ticketId={modal.id} onFechar={() => setModal(null)} focoDeVolta={primeiraAcaoDoPainel} />
      )}
      {modal?.acao === 'triar' && (
        <ModalTriar
          ticketId={modal.id}
          sede={todas.find(l => l.ticket.id === modal.id)?.sede || ''}
          onFechar={() => setModal(null)}
          onAceita={frase => {
            setAviso(null);
            setFeito(frase);
          }}
          onRecusada={frase => {
            setAviso(null);
            setFeito(frase);
          }}
          focoDeVolta={primeiraAcaoDoPainel}
        />
      )}
      {modal?.acao === 'responsavel' && (
        <ModalAtribuir ticketId={modal.id} onFechar={() => setModal(null)} focoDeVolta={primeiraAcaoDoPainel} />
      )}
      {modal?.acao === 'terceiro' && (
        <ModalTerceiro
          ticketId={modal.id}
          onFechar={() => setModal(null)}
          onSalvo={id => setFeito(`${id} atualizada.`)}
          focoDeVolta={primeiraAcaoDoPainel}
        />
      )}
      {modal?.acao === 'proxima' && (
        <ModalQuandoAnda ticketId={modal.id} onFechar={() => setModal(null)} focoDeVolta={primeiraAcaoDoPainel} />
      )}
      {(modal?.acao === 'editar' || modal?.acao === 'classificar') && (
        <ModalEditarOs
          ticketId={modal.id}
          focoNaClassificacao={modal.acao === 'classificar'}
          onFechar={() => setModal(null)}
          onSalvo={id => setFeito(`${id} atualizada.`)}
          focoDeVolta={primeiraAcaoDoPainel}
        />
      )}
      {modal?.acao === 'excluir' && (
        <ModalExcluirOs ticketId={modal.id} onFechar={() => setModal(null)} onExcluida={excluida} focoDeVolta={focoDepoisDeExcluir} />
      )}
    </div>
  );
}
