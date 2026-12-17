import { useNovidadesDaTela } from '../../novidades/estado';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { AlertaCirculoIcon, AtualizarIcon, CarregandoIcon, FiltrosIcon, OkCirculoIcon, OkIcon } from '../../components/icons/src';
import { BuscaDeOs } from '../../components/sv/BuscaDeOs';
import { acao, linkBotao, numeroDaPlaca, placaFiltro, placaLeve } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useAtalhosDaLista } from '../../hooks/useAtalhosDaLista';
import { gravarOsNaUrl } from '../../navegacao/url';
import { fetchCatalog, type CatalogSite } from '../../services/catalogApi';
import { getTicketSiteLabel } from '../../utils/ticketTerritory';
import { mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';
import { formatCurrency } from '../../utils/currency';
import { isTicketOpen } from '../../constants/ticketLifecycle';
import { etapaDe as etapaDoStatus, ORDEM_DAS_ETAPAS } from '../../../api/_lib/etapas.js';
import { MenuDeFiltro } from '../configuracoes/MenuDeFiltro';
import { BotaoDeOrcado, BotaoDeRealizado, Variacao } from './LinhaDeOrcamento';
import { ModalDeOrcamento, type EntradaDoOrcamento } from './ModalDeOrcamento';
import { ModalDeRealizado } from './ModalDeRealizado';
import { ROTULO_DO_LADO, ladoDaDiferenca, orcamentoParaGravar, resumoDoOrcamento } from './orcamento';
import {
  SEM_FILTRO,
  contarFiltros,
  gravarFiltros,
  lerFiltros,
  numeroDaBusca,
  proximaQueFalta,
  recortar,
  soOQueExiste,
  type FiltrosDoFinanceiro,
  type Lado,
  type LinhaDoFinanceiro,
} from './lista';
import type { NotaFiscalDaOs, Ticket } from '../../types';

/**
 * FINANCEIRO — o que cada OS custou (F3.9, na moldura nova). Desenho:
 * `.impeccable/prototipo/financeiro.html`, aprovado pelo dono em 15/12.
 *
 * ⚠️ SUBSTITUI UM PAINEL QUE NUNCA RODOU. Medido em produção em 10/09/2026: das 281
 * OS, **zero** tinham cotação, contrato, medição ou pagamento. A pergunta que a operação
 * faz está na thread de 04/09 (Larissa): "registrar todos os custos envolvidos,
 * permitindo uma análise mais precisa do custo real de cada serviço".
 *
 * ⚠️ TABELA, E NÃO ACORDEÃO: comparar exige ver muitas OS ao mesmo tempo.
 * ⚠️ SEM APROVAÇÃO, SEM DIRETORIA. Registrar não é pedir permissão. Quem tem acesso à OS
 * registra o valor dela; o território é conferido pelo servidor (`canUserAccessTicket`).
 *
 * Decisões do dono (15/12) que esta tela carrega: MESMO comportamento de antes, sem campo
 * novo; a busca pelo número acha a OS encerrada; diferença acima do orçado em vermelho e
 * abaixo neutra; "em N OS" sob as somas; aviso de "salvo"; o número da OS abre a Gestão.
 * Facilitadores aprovados: "Salvar e próxima", J/K + Enter, arrastar o PDF da nota na
 * linha e os filtros lembrados entre visitas (por pessoa, no navegador).
 *
 * ⚠️ O `ticketId` DO LINK DE PAGAMENTO SAIU (F3.9): medido em produção em 15/12, zero
 * e-mails `finance.payment` na fila. O App não o lê mais para esta tela.
 */

const STATUS_ORDER = ORDEM_DAS_ETAPAS as string[];
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const girando = 'animate-spin motion-reduce:animate-none';
const vazioCss = 'grid max-w-[72ch] content-start justify-items-start gap-1.5 px-[18px] py-10 text-[15px] text-sv-tinta-2 max-md:px-3';

interface Modal {
  tipo: Lado;
  id: string;
  /** A OS como estava ao abrir: o modal não muda debaixo de quem digita quando o poll chega. */
  ticket: Ticket;
  /** O PDF solto na linha: sobe numa nota nova do realizado assim que o modal abre. */
  arquivo?: File;
}

const ehNotaAceita = (f: File) => f.type === 'application/pdf' || f.type.startsWith('image/') || /\.pdf$/i.test(f.name);
const temArquivo = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
const botaoDaLinha = (id: string, tipo: Lado) =>
  document.querySelector<HTMLButtonElement>(`tr[data-os="${CSS.escape(id)}"] [data-abrir="${tipo}"]`);

export function FinanceiroView() {
  const { tickets, ticketsLoading, ticketsError, refreshTickets, currentUser, updateTicket, navigateTo } = useApp();
  const podeAcessar = currentUser?.role === 'Admin' || currentUser?.role === 'Gestor';
  const email = currentUser?.email || '';

  const [sites, setSites] = useState<CatalogSite[]>([]);
  const [busca, setBusca] = useState('');
  const [filtros, setFiltros] = useState<FiltrosDoFinanceiro>(() => lerFiltros(typeof window === 'undefined' ? null : window.localStorage, email));
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null);
  /** "Salvar e próxima": a OS que abre DEPOIS de o modal anterior fechar (ver o efeito). */
  const [aSeguir, setASeguir] = useState<{ tipo: Lado; id: string } | null>(null);
  const [foco, setFoco] = useState<string | null>(null);
  const [soltandoEm, setSoltandoEm] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);

  const raizRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const relogio = useRef<number | undefined>(undefined);
  const ticketsRef = useRef(tickets);
  ticketsRef.current = tickets;

  /** O catálogo de sedes chegou? Sem ele, a sede da OS sai do texto gravado, não do código. */
  const [catalogo, setCatalogo] = useState<'carregando' | 'ok' | 'falhou'>('carregando');
  useEffect(() => {
    let cancelado = false;
    fetchCatalog()
      .then(resposta => {
        if (cancelado) return;
        setSites(resposta.sites);
        setCatalogo('ok');
      })
      .catch(() => {
        if (cancelado) return;
        setSites([]);
        setCatalogo('falhou');
      });
    return () => {
      cancelado = true;
    };
  }, []);

  // Lembrados por pessoa: cada mudança de filtro vai para o navegador (a busca, não).
  useEffect(() => {
    gravarFiltros(window.localStorage, email, filtros);
  }, [email, filtros]);

  const avisar = (texto: string, erro = false) => {
    window.clearTimeout(relogio.current);
    setAviso({ texto, erro });
    relogio.current = window.setTimeout(() => setAviso(null), erro ? 5000 : 3200);
  };
  useEffect(() => () => window.clearTimeout(relogio.current), []);

  // ── Dados ────────────────────────────────────────────────────────────────────
  const decorados = useMemo<LinhaDoFinanceiro[]>(
    () =>
      tickets.map(ticket => ({
        ticket,
        assunto: repairMojibake(ticket.subject),
        siteLabel: getTicketSiteLabel(ticket, sites),
        macro: repairMojibake(ticket.macroServiceName || ''),
        service: repairMojibake(ticket.serviceCatalogName || ''),
        team: repairMojibake(ticket.assignedTeam || ''),
        etapa: etapaDoStatus(ticket.status) as string,
        encerrada: !isTicketOpen(ticket.status),
      })),
    [tickets, sites]
  );

  const opcoes = useMemo(() => {
    const distintos = (valores: string[]) => [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const presentes = new Set(decorados.map(d => d.etapa));
    return {
      sede: distintos(decorados.map(d => d.siteLabel)),
      servico: distintos(decorados.map(d => d.service)),
      equipe: distintos(decorados.map(d => d.team)),
      etapa: [...STATUS_ORDER.filter(s => presentes.has(s)), ...[...presentes].filter(s => !STATUS_ORDER.includes(s)).sort()],
    };
  }, [decorados]);

  // O recorte lembrado pode citar uma sede que não existe mais: na chegada da lista, sai.
  // Uma vez só — um poll sem aquela etapa naquele instante não apaga a escolha de ninguém.
  // ⚠️ SÓ DEPOIS DO CATÁLOGO (auditor, F3.9): antes dele a sede da OS é o texto gravado
  // ("PQL3" em vez do código do cadastro), e a poda apagaria a sede lembrada que existe.
  // Catálogo que falhou não poda nada: melhor um filtro a mais do que a escolha perdida.
  const podado = useRef(false);
  useEffect(() => {
    if (podado.current || catalogo !== 'ok' || decorados.length === 0) return;
    podado.current = true;
    setFiltros(f => soOQueExiste(f, opcoes));
  }, [catalogo, decorados.length, opcoes]);

  const recorte = useMemo(() => recortar(decorados, filtros, busca), [decorados, filtros, busca]);
  const linhas = recorte.linhas;
  const resumo = useMemo(() => resumoDoOrcamento(linhas.map(l => l.ticket)), [linhas]);
  /*
   * ⚠️ A DIFERENÇA OLHA AS CONCLUÍDAS MESMO COM AS ENCERRADAS ESCONDIDAS (dono, 17/12). A conta
   * só vale para concluída, e a lista padrão não mostra nenhuma: o quadro ficaria sempre em
   * branco. Os mesmos filtros e a mesma busca valem; só a regra "encerradas ficam fora" não.
   */
  const encerradasForaDaLista = !filtros.encerradas && filtros.etapa.length === 0;
  const comparacao = useMemo(
    () => (encerradasForaDaLista ? resumoDoOrcamento(recortar(decorados, { ...filtros, encerradas: true }, busca).linhas.map(l => l.ticket)) : resumo),
    [encerradasForaDaLista, decorados, filtros, busca, resumo]
  );
  const nFiltros = contarFiltros(filtros);
  const termo = busca.trim();

  const osCarregando = ticketsLoading && tickets.length === 0;
  const osFalharam = !ticketsLoading && Boolean(ticketsError) && tickets.length === 0;
  const bloqueado = osCarregando || osFalharam;

  // ── Gravar ───────────────────────────────────────────────────────────────────
  /** Devolve a mensagem de erro, ou nada se gravou. */
  const gravar = async (
    snapshot: Ticket,
    entrada: EntradaDoOrcamento | { notas: NotaFiscalDaOs[] }
  ): Promise<string | void> => {
    // A base é a OS como está AGORA (o poll pode ter trazido o outro lado gravado por
    // outra pessoa); o que a entrada não traz continua o que estava.
    const atual = ticketsRef.current.find(t => t.id === snapshot.id) || snapshot;
    const orcamento = orcamentoParaGravar(atual.orcamento, entrada, currentUser?.name || currentUser?.email || '');
    try {
      // ⚠️ `updateTicket` devolve false sem lançar. Sem esta checagem, apagar um valor e
      // ver o campo continuar vazio pareceria sucesso — e o número velho voltaria.
      const salvou = await updateTicket(snapshot.id, { orcamento });
      if (!salvou) return `O valor da ${snapshot.id} não foi gravado. Verifique a conexão e tente de novo; o que você digitou continua aqui.`;
    } catch (erro) {
      return mensagemDeErro(erro, `Falha ao salvar o valor da ${snapshot.id}.`);
    }
  };

  /**
   * ⚠️ O MODAL SÓ FECHA SE GRAVOU (auditor, 16/10): sem rede, as notas digitadas sumiam e
   * o arquivo já enviado ficava sem nota que o cite. Com erro, o modal fica com o que foi
   * digitado e diz o que houve.
   */
  const salvarDoModal = async (entrada: EntradaDoOrcamento | { notas: NotaFiscalDaOs[] }, seguir: boolean): Promise<string | void> => {
    if (!modal) return;
    const { tipo, id, ticket } = modal;
    // A próxima sai da lista COMO ESTAVA: com "Falta preencher" ligado, a OS salva some dela.
    const proxima = seguir ? proximaQueFalta(linhas, id, tipo) : null;
    const falha = await gravar(ticket, entrada);
    if (falha) return falha;
    const nome = tipo === 'orcado' ? 'Orçado' : 'Realizado';
    setModal(null);
    if (proxima) {
      avisar(`${nome} da ${id} salvo · abrindo a ${proxima}`);
      setASeguir({ tipo, id: proxima });
    } else {
      avisar(`${nome} da ${id} salvo`);
    }
  };

  /*
   * "SALVAR E PRÓXIMA" ABRE A SEGUINTE SÓ DEPOIS DE O MODAL ANTERIOR FECHAR. O `Dialogo`
   * devolve o foco a quem o abriu ao desmontar; abrindo aqui, o foco já voltou, a linha da
   * próxima recebe o foco e é ELA que o modal novo guarda para devolver no fim da sequência.
   */
  useEffect(() => {
    if (!aSeguir || modal) return;
    setASeguir(null);
    const ticket = ticketsRef.current.find(t => t.id === aSeguir.id);
    if (!ticket) return;
    const botao = botaoDaLinha(aSeguir.id, aSeguir.tipo);
    botao?.focus({ preventScroll: true });
    botao?.scrollIntoView({ block: 'nearest' });
    setFoco(aSeguir.id);
    setModal({ tipo: aSeguir.tipo, id: aSeguir.id, ticket });
  }, [aSeguir, modal]);

  const abrir = (tipo: Lado, ticket: Ticket, arquivo?: File) => {
    if (modal) return;
    setFoco(ticket.id);
    setModal({ tipo, id: ticket.id, ticket, arquivo });
  };

  const abrirNaGestao = (id: string) => {
    gravarOsNaUrl(id);
    navigateTo('gestao');
  };

  // ── Arrastar o PDF da nota na linha ─────────────────────────────────────────
  const soltar = (ticket: Ticket, arquivos: File[]) => {
    if (arquivos.length !== 1) {
      avisar('Solte um arquivo por vez: cada nota fiscal tem o seu.', true);
      return;
    }
    if (!ehNotaAceita(arquivos[0])) {
      avisar(`“${arquivos[0].name}” não é PDF nem foto. A nota precisa ser um dos dois.`, true);
      return;
    }
    // O foco vai para o Realizado da linha antes de o modal abrir: é para ele que volta.
    botaoDaLinha(ticket.id, 'realizado')?.focus({ preventScroll: true });
    abrir('realizado', ticket, arquivos[0]);
  };

  const mudarFiltros = (mudou: Partial<FiltrosDoFinanceiro>) => setFiltros(f => ({ ...f, ...mudou }));
  const limparTudo = () => {
    setFiltros(SEM_FILTRO);
    setBusca('');
    buscaRef.current?.focus();
  };

  // ── Teclado: Ctrl K busca, J/K anda, Enter abre o orçado ────────────────────
  const posicaoDoFoco = foco ? linhas.findIndex(l => l.ticket.id === foco) : -1;
  useAtalhosDaLista({
    ativo: podeAcessar,
    raizRef,
    buscaRef,
    total: linhas.length,
    travado: bloqueado || Boolean(modal),
    onMover: passo => {
      const alvo = posicaoDoFoco < 0 ? (passo === 1 ? 0 : linhas.length - 1) : Math.min(Math.max(posicaoDoFoco + passo, 0), linhas.length - 1);
      const id = linhas[alvo].ticket.id;
      setFoco(id);
      // ⚠️ O FOCO DO NAVEGADOR VAI JUNTO, para o Orçado da linha: o Enter num botão é do
      // botão, e é o Orçado que o anel mostra que vai abrir (o Tab segue para o Realizado).
      const botao = botaoDaLinha(id, 'orcado');
      botao?.focus({ preventScroll: true });
      botao?.scrollIntoView({ block: 'nearest' });
    },
    onAbrir: () => {
      if (posicaoDoFoco >= 0) abrir('orcado', linhas[posicaoDoFoco].ticket);
    },
  });

  useNovidadesDaTela('financeiro', podeAcessar && !osCarregando && !osFalharam);

  if (!podeAcessar) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta">
        <div className={vazioCss}>
          <h1 className="text-[18px] font-semibold text-sv-tinta">O Financeiro é do Admin e do Gestor.</h1>
          <p>
            Seu perfil{currentUser?.role ? ` (${currentUser.role})` : ''} acompanha as próprias solicitações. Valores de orçamento e notas
            fiscais não aparecem para ele, e o servidor também recusa.
          </p>
        </div>
      </div>
    );
  }

  // ── Desenho ──────────────────────────────────────────────────────────────────
  const corpo = () => {
    if (osCarregando) {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-10 text-[15px] text-sv-tinta-2 max-md:px-3">
          <CarregandoIcon size={16} className={girando} />
          Carregando as OS…
        </div>
      );
    }
    if (osFalharam) {
      return (
        <div role="alert" className={vazioCss}>
          <b className="inline-flex items-center gap-2 text-[19px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />O Financeiro não carregou.
          </b>
          <span>Nada foi alterado. Os valores continuam guardados; só não deu para buscar a lista agora.</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void refreshTickets()} disabled={ticketsLoading}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (linhas.length === 0) return listaVazia();
    return (
      <table className="w-full border-collapse max-md:block">
        <caption className="sr-only">OS do recorte com orçado, realizado e diferença</caption>
        <thead className="max-md:hidden">
          <tr>
            {[
              ['OS', 'pl-[18px]'],
              ['Assunto', ''],
              ['Sede', 'max-[1200px]:hidden'],
              ['Serviço', 'max-[1200px]:hidden'],
              ['Etapa', ''],
              ['Orçado', 'text-right'],
              ['Realizado', 'text-right'],
              ['Diferença', 'pr-[18px]'],
            ].map(([nome, extra]) => (
              <th
                key={nome}
                scope="col"
                className={`sticky top-0 z-[1] whitespace-nowrap border-b-2 border-sv-regua-forte bg-sv-chao px-2 pb-1.5 pt-2 text-left text-[12.5px] font-semibold text-sv-tinta-2 ${extra}`}
              >
                {nome}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-md:block">
          {linhas.map((linha, i) => (
            linhaDaTabela(linha, i === posicaoDoFoco, soltandoEm === linha.ticket.id)
          ))}
        </tbody>
      </table>
    );
  };

  // Funções de desenho, e não componentes: um componente declarado aqui dentro seria outro a
  // cada render, e o React remontaria a linha inteira (o foco do J/K cairia no `body`).
  const linhaDaTabela = (linha: LinhaDoFinanceiro, emFoco: boolean, soltando: boolean) => {
    const { ticket } = linha;
    const fundo = soltando
      ? 'bg-sv-azul-claro shadow-[inset_0_2px_0_var(--sv-azul),inset_0_-2px_0_var(--sv-azul)]'
      : emFoco
        ? 'bg-sv-placa'
        : 'group-hover:bg-[color-mix(in_srgb,var(--sv-placa)_70%,transparent)]';
    const td = `h-[42px] border-b border-sv-regua px-2 py-[3px] align-middle max-md:block max-md:h-auto max-md:border-0 max-md:p-0 max-md:shadow-none ${fundo}`;
    const recuo = linha.encerrada ? 'text-sv-tinta-2' : '';
    const dinheiro = `${td} max-md:col-span-2 max-md:flex max-md:items-center max-md:justify-between max-md:gap-2.5 max-md:text-left max-md:before:text-[12.5px] max-md:before:font-semibold max-md:before:text-sv-tinta-2 max-md:before:content-[attr(data-rot)]`;
    return (
      <tr
        key={ticket.id}
        data-os={ticket.id}
        data-soltando={soltando || undefined}
        onFocus={() => setFoco(ticket.id)}
        onDragEnter={e => {
          if (!temArquivo(e)) return;
          e.preventDefault();
          setSoltandoEm(ticket.id);
        }}
        onDragOver={e => {
          if (!temArquivo(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (soltandoEm !== ticket.id) setSoltandoEm(ticket.id);
        }}
        onDragLeave={e => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setSoltandoEm(atual => (atual === ticket.id ? null : atual));
        }}
        onDrop={e => {
          if (!temArquivo(e)) return;
          e.preventDefault();
          setSoltandoEm(null);
          soltar(ticket, Array.from(e.dataTransfer.files));
        }}
        className={`group max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-2.5 max-md:gap-y-1 max-md:border-b max-md:border-sv-regua max-md:px-3 max-md:py-2.5 ${soltando ? 'max-md:bg-sv-azul-claro' : ''}`}
      >
        <td className={`${td} whitespace-nowrap pl-[18px] max-md:col-start-1`}>
          <button
            type="button"
            onClick={() => abrirNaGestao(ticket.id)}
            aria-label={`Abrir a ${ticket.id} na Gestão`}
            title="Abrir esta OS na Gestão"
            className={`inline-flex min-h-6 items-center border-0 bg-transparent p-0 font-placa text-[16px] font-bold tracking-[0.02em] tabular-nums underline decoration-sv-tinta-3 decoration-1 underline-offset-[3px] hover:decoration-sv-tinta ${recuo || 'text-sv-tinta'}`}
          >
            {ticket.id}
          </button>
        </td>
        <td className={`${td} max-md:col-span-2`}>
          <span title={linha.assunto} className={`line-clamp-2 max-w-[46ch] [overflow-wrap:anywhere] max-md:max-w-none ${recuo}`}>
            {linha.assunto}
          </span>
          <span className="hidden text-[12.5px] text-sv-tinta-2 max-[1200px]:block">
            {linha.siteLabel} · {linha.service || 'sem serviço'}
          </span>
        </td>
        <td className={`${td} whitespace-nowrap font-placa text-[14px] font-bold tracking-[0.05em] max-[1200px]:hidden`}>{linha.siteLabel}</td>
        <td className={`${td} max-w-[200px] text-sv-tinta-2 max-[1200px]:hidden`}>
          <span title={linha.service || undefined} className="block truncate">
            {linha.service || '—'}
          </span>
        </td>
        <td className={`${td} whitespace-nowrap font-placa text-[14px] font-semibold tracking-[0.02em] text-sv-tinta-2 max-md:col-start-2 max-md:row-start-1 max-md:justify-self-end`}>
          {linha.etapa}
        </td>
        <td className={`${dinheiro} text-right`} data-rot="Orçado">
          <BotaoDeOrcado osId={ticket.id} orcamento={ticket.orcamento} onAbrir={() => abrir('orcado', ticket)} />
        </td>
        <td className={`${dinheiro} text-right`} data-rot="Realizado">
          <BotaoDeRealizado osId={ticket.id} orcamento={ticket.orcamento} onAbrir={() => abrir('realizado', ticket)} />
        </td>
        <td className={`${dinheiro} pr-[18px]`} data-rot="Diferença">
          <Variacao orcamento={ticket.orcamento} />
        </td>
      </tr>
    );
  };

  const listaVazia = () => {
    const escondidas = recorte.encerradasEscondidas;
    if (escondidas.length > 0) {
      return (
        <div aria-live="polite" className={vazioCss}>
          <b className="text-[19px] text-sv-tinta">
            {escondidas.length === 1 ? `A ${escondidas[0]} está encerrada.` : `${plural(escondidas.length, 'OS encerrada', 'OS encerradas')} com “${termo}”.`}
          </b>
          <span>As encerradas ficam fora da lista, a não ser que você peça.</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => mudarFiltros({ encerradas: true })}>
            Mostrar encerradas
          </button>
        </div>
      );
    }
    const numero = termo ? numeroDaBusca(termo) : null;
    if (numero !== null) {
      return (
        <div aria-live="polite" className={vazioCss}>
          <b className="text-[19px] text-sv-tinta">Nenhuma OS com o número {numero} na sua lista.</b>
          <span>Ou ela não existe, ou é de uma sede fora do seu território.</span>
          <button type="button" className={`${acao} mt-2`} onClick={limparTudo}>
            Limpar a busca
          </button>
        </div>
      );
    }
    if (filtros.soFalta && decorados.some(d => !d.encerrada)) {
      return (
        <div aria-live="polite" className={vazioCss}>
          <b className="inline-flex items-center gap-2.5 text-[19px] text-sv-tinta">
            <OkCirculoIcon size={20} className="text-sv-verde" />
            Nada por preencher neste recorte.
          </b>
          <span>Toda OS que aparece aqui já tem orçado ou realizado.</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => mudarFiltros({ soFalta: false })}>
            Ver todas
          </button>
        </div>
      );
    }
    const temRecorte = nFiltros > 0 || Boolean(termo);
    return (
      <div aria-live="polite" className={vazioCss}>
        <b className="text-[19px] text-sv-tinta">{temRecorte ? 'Nenhuma OS neste recorte.' : 'Nenhuma OS aberta no seu território.'}</b>
        <span>{temRecorte ? 'Os filtros ou a busca deixaram a lista vazia.' : 'As OS que chegarem aparecem aqui, com o orçado e o realizado de cada uma.'}</span>
        {temRecorte && (
          <button type="button" className={`${acao} mt-2`} onClick={limparTudo}>
            Limpar filtros e busca
          </button>
        )}
      </div>
    );
  };

  const n = linhas.length;
  const lado = ladoDaDiferenca(comparacao.diferencaComparavel);
  const contaDe = (campo: 'siteLabel' | 'service' | 'team' | 'etapa', valor: string) =>
    decorados.filter(d => d[campo] === valor && (filtros.encerradas || filtros.etapa.length > 0 || !d.encerrada)).length;
  const comoOpcoes = (valores: string[], campo: 'siteLabel' | 'service' | 'team' | 'etapa') =>
    valores.map(v => ({ valor: v, rotulo: v, conta: contaDe(campo, v) }));
  const cel = 'grid min-w-0 content-start gap-px border-l border-sv-regua px-[18px] pb-[9px] pt-2 first:border-l-0 max-[1200px]:px-3.5 max-md:px-3 max-md:py-[7px] max-md:[&:nth-child(3)]:border-l-0 max-md:[&:nth-child(n+3)]:border-t';
  const val = 'truncate font-placa text-[27px] font-extrabold leading-[1.05] tracking-[0.01em] tabular-nums max-[1200px]:text-[24px] max-md:text-[22px]';

  return (
    <div
      ref={raizRef}
      // Arquivo solto FORA de uma linha não pode virar navegação para o PDF (a tela inteira
      // sairia do ar, com o que estivesse por gravar). A linha trata o dela antes daqui.
      onDragOver={e => {
        if (!temArquivo(e) || e.defaultPrevented) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'none';
      }}
      onDrop={e => {
        if (!temArquivo(e) || e.defaultPrevented) return;
        e.preventDefault();
        setSoltandoEm(null);
        avisar('Solte o PDF da nota sobre a linha da OS.', true);
      }}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]"
    >
      <BuscaDeOs
        inputRef={buscaRef}
        value={busca}
        onChange={event => setBusca(event.target.value)}
        placeholder="Buscar OS, assunto ou sede"
        aria-label="Buscar no Financeiro por número da OS, assunto ou sede"
      />

      <div className="flex min-h-[46px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-sv-regua bg-sv-placa px-[18px] max-md:px-3 max-md:py-1.5">
        <h1 className="font-placa text-[22px] font-extrabold uppercase leading-none tracking-[0.03em]">Financeiro</h1>
        {!bloqueado && (
          <span aria-live="polite" className="text-[14px] text-sv-tinta-2">
            <b className="font-semibold tabular-nums text-sv-tinta">{plural(n, 'OS', 'OS')}</b> no recorte ·{' '}
            {currentUser?.role === 'Gestor' ? 'só as sedes do seu território' : 'todas as sedes'} ·{' '}
            <span className="tabular-nums">{decorados.length}</span> no total
          </span>
        )}
      </div>

      {!bloqueado && (
        <section
          aria-label="Números do recorte"
          className="grid shrink-0 grid-cols-4 border-b-2 border-sv-regua-forte bg-sv-placa max-md:grid-cols-2"
        >
          {/* ⚠️ O QUE FALTA VEM PRIMEIRO. Num painel que nasce vazio, "R$ 0,00 orçado" se
              lê como "não gastamos nada" em vez de "ninguém preencheu ainda". */}
          <div className={cel}>
            <span className="text-[13px] font-semibold text-sv-tinta-2">Sem valor registrado</span>
            <span className={`${val} flex items-baseline gap-1.5`}>
              {resumo.semRegistro} <small className="font-sv text-[15px] font-semibold tracking-normal text-sv-tinta-2">de {plural(n, 'OS', 'OS')}</small>
            </span>
            <span className="text-[12.5px] text-sv-tinta-2">
              {n === 0
                ? 'nenhuma OS no recorte'
                : resumo.semRegistro === 0
                  ? 'todas têm algum valor'
                  : resumo.semRegistro === n
                    ? 'ninguém preencheu ainda'
                    : `${n - resumo.semRegistro} com algum valor`}
            </span>
          </div>
          {/* ⚠️ "EM N OS" SOB CADA SOMA: os dois conjuntos são diferentes, e sem o número
              subtrair uma soma da outra parece economia (decisão do dono, 15/12). */}
          <div className={cel}>
            <span className="text-[13px] font-semibold text-sv-tinta-2">Orçado</span>
            <span className={`${val} ${resumo.comPrevisto ? '' : 'text-sv-tinta-3'}`}>{resumo.comPrevisto ? formatCurrency(resumo.previsto) : '—'}</span>
            <span className="text-[12.5px] text-sv-tinta-2">
              {resumo.comPrevisto ? `em ${plural(resumo.comPrevisto, 'OS', 'OS')} com orçado` : 'nenhuma OS com orçado'}
            </span>
          </div>
          <div className={cel}>
            <span className="text-[13px] font-semibold text-sv-tinta-2">Realizado</span>
            <span className={`${val} ${resumo.comRealizado ? '' : 'text-sv-tinta-3'}`}>{resumo.comRealizado ? formatCurrency(resumo.realizado) : '—'}</span>
            <span className="text-[12.5px] text-sv-tinta-2">
              {resumo.comRealizado ? `em ${plural(resumo.comRealizado, 'OS', 'OS')} com realizado` : 'nenhuma OS com realizado'}
            </span>
          </div>
          {/* ⚠️ A DIFERENÇA SÓ CONTA AS OS CONCLUÍDAS COM OS DOIS LADOS, e o denominador vai à
              vista: sem ele, "R$ 0,00" não distingue "bateu certinho" de "não havia o que
              comparar". SEM SINAL (dono, 17/12): o lado vai em palavra, acima em vermelho. */}
          <div className={cel} data-diferenca={comparacao.comparaveis ? lado : undefined}>
            <span className="text-[13px] font-semibold text-sv-tinta-2">Diferença comparável</span>
            {comparacao.comparaveis ? (
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                <span className={`${val} ${lado === 'acima' ? 'text-sv-vermelho' : ''}`}>
                  {formatCurrency(Math.abs(comparacao.diferencaComparavel))}
                </span>
                <small
                  className={`text-[15px] font-semibold ${lado === 'acima' ? 'text-sv-vermelho' : 'text-sv-tinta-2'}`}
                >
                  {ROTULO_DO_LADO[lado]}
                </small>
              </span>
            ) : (
              <span className={`${val} text-sv-tinta-3`}>—</span>
            )}
            <span className="text-[12.5px] text-sv-tinta-2">
              {comparacao.comparaveis
                ? `em ${plural(comparacao.comparaveis, 'OS concluída', 'OS concluídas')} com orçado e realizado`
                : 'nenhuma OS concluída tem os dois valores'}
              {comparacao.comparaveisEmAndamento > 0 && ` (+ ${comparacao.comparaveisEmAndamento} em andamento, fora da conta)`}
              {/* A base difere da dos outros quadros: diz, curto. */}
              {encerradasForaDaLista && comparacao.comparaveis > 0 && ' · inclui concluídas fora da lista'}
            </span>
          </div>
        </section>
      )}

      {!bloqueado && (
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
            <MenuDeFiltro rotulo="Sede" opcoes={comoOpcoes(opcoes.sede, 'siteLabel')} marcados={filtros.sede} onChange={sede => mudarFiltros({ sede })} />
            <MenuDeFiltro rotulo="Serviço" opcoes={comoOpcoes(opcoes.servico, 'service')} marcados={filtros.servico} onChange={servico => mudarFiltros({ servico })} />
            <MenuDeFiltro rotulo="Equipe" opcoes={comoOpcoes(opcoes.equipe, 'team')} marcados={filtros.equipe} onChange={equipe => mudarFiltros({ equipe })} />
            <MenuDeFiltro rotulo="Etapa" opcoes={comoOpcoes(opcoes.etapa, 'etapa')} marcados={filtros.etapa} onChange={etapa => mudarFiltros({ etapa })} />
            {/* ⚠️ O ATALHO QUE FAZ O PAINEL SER USADO: "o que ainda não tem valor". Sem ele,
                achar as OS por preencher é rolar a lista inteira procurando traço. */}
            <button type="button" className={placaFiltro} aria-pressed={filtros.soFalta} onClick={() => mudarFiltros({ soFalta: !filtros.soFalta })}>
              Falta preencher
            </button>
            <button type="button" className={placaLeve} aria-pressed={filtros.encerradas} onClick={() => mudarFiltros({ encerradas: !filtros.encerradas })}>
              Mostrar encerradas
            </button>
            {(nFiltros > 0 || termo) && (
              <button type="button" className={`${linkBotao} ml-1`} onClick={limparTudo}>
                Limpar
              </button>
            )}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto pb-6" aria-busy={osCarregando || undefined}>
        {corpo()}
      </div>

      <div className="flex h-[30px] shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-sv-regua px-[18px] text-[12px] text-sv-tinta-2 max-md:hidden">
        {[
          ['CTRL K', 'busca'],
          ['↑ ↓', 'anda na lista'],
          ['ENTER', 'abre o orçado'],
          ['ESC', 'fecha o modal'],
        ].map(([tecla, oQue]) => (
          <span key={oQue} className="inline-flex items-center gap-1">
            <kbd className="rounded-[2px] border-[1.5px] border-sv-tinta-3 px-1 font-placa text-[11px] font-bold text-sv-tinta">{tecla}</kbd> {oQue}
          </span>
        ))}
        {/* Abaixo de 1024 a dica não cabe na faixa (o `largura-da-tela` mediu +22px no tablet). */}
        <span className="max-lg:hidden">Arraste o PDF da nota sobre a linha da OS para lançar o realizado</span>
      </div>

      <div
        className={`absolute bottom-11 left-[18px] z-20 flex min-h-11 max-w-[calc(100%-36px)] items-center gap-2.5 rounded-[3px] py-2 pl-3.5 pr-3.5 text-[14px] shadow-[0_6px_18px_var(--sv-sombra)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none max-md:bottom-3 max-md:left-3 ${
          aviso?.erro ? 'border-2 border-sv-vermelho bg-sv-placa text-sv-tinta' : 'bg-sv-tinta text-sv-chao'
        } ${aviso ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}`}
      >
        {aviso && (aviso.erro ? <AlertaCirculoIcon size={16} className="shrink-0 text-sv-vermelho" /> : <OkIcon size={16} className="shrink-0 text-sv-amarelo" />)}
        <span role="status" className={aviso ? '' : 'sr-only'}>
          {aviso?.texto}
        </span>
      </div>

      {modal?.tipo === 'orcado' && (
        <ModalDeOrcamento
          key={modal.id}
          ticket={modal.ticket}
          proxima={proximaQueFalta(linhas, modal.id, 'orcado')}
          onFechar={() => setModal(null)}
          onSalvar={salvarDoModal}
        />
      )}
      {modal?.tipo === 'realizado' && (
        <ModalDeRealizado
          key={modal.id}
          ticket={modal.ticket}
          arquivoInicial={modal.arquivo}
          proxima={proximaQueFalta(linhas, modal.id, 'realizado')}
          onFechar={() => setModal(null)}
          onSalvar={salvarDoModal}
        />
      )}
    </div>
  );
}
