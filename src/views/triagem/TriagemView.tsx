import { useNovidadesDaTela } from '../../novidades/estado';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  AlertaCirculoIcon,
  AnexoIcon,
  AtualizarIcon,
  AvisoIcon,
  CadeadoIcon,
  CarregandoIcon,
  CriarOsIcon,
  DocumentoIcon,
  EmailIcon,
  EmailSoltoIcon,
  FecharIcon,
  ImagemIcon,
  LixeiraIcon,
  OkCirculoIcon,
  OkIcon,
  RelogioIcon,
  SetaEsquerdaIcon,
  VincularIcon,
} from '../../components/icons/src';
import { BuscaDaMoldura } from '../../components/sv/Moldura';
import { acao, acaoPerigo, acaoPrincipal, botaoIcone, linkBotao, tag as tagLeve } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { resolveAttachmentPreviewType, useAttachmentPreview } from '../../context/AttachmentPreviewContext';
import { useAtalhosDaLista } from '../../hooks/useAtalhosDaLista';
import { gravarOsNaUrl } from '../../navegacao/url';
import { ApiError } from '../../services/apiClient';
import {
  abrirAnexoDaFila,
  soltarAnexoDaFila,
  fetchDroppedInbound,
  type AnexoDaFila,
  type DroppedInboundItem,
  type ResultadoDaFila,
} from '../../services/droppedInboundApi';
import { mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';
import {
  chegadaDe,
  dataBR,
  diasEsperando,
  filtrarFila,
  irmasDe,
  ordenarFila,
  plural,
  proximaDepois,
  quandoCurto,
  quandoLongo,
  sedesUnicas,
} from './fila';
import { ModalCriarOs, Placa } from './ModalCriarOs';
import { ModalDescartar } from './ModalDescartar';
import { ligarRecargaDaFila } from './recargaDaFila';
import { ModalVincular } from './ModalVincular';

/**
 * TRIAGEM (F3.6, 12/2026): a fila de e-mails que entraram e NÃO viraram OS
 * (`inboundDropped`), na moldura nova. Desenho: `.impeccable/prototipo/triagem.html`,
 * aprovado pelo dono — a fila à esquerda, a mensagem aberta à direita, e as três
 * decisões (Criar OS, Vincular, Descartar) sempre em MODAL.
 *
 * Substitui a faixa da Caixa (`DroppedInboundQueue`, apagada na F3.12). Quem decide é o
 * servidor (`handleDroppedInbound`): o escopo do Gestor, a sede permitida, a OS que ele
 * pode abrir. Esconder aqui é conforto.
 *
 * ⚠️ O CORPO DO E-MAIL VEM DE FORA: é desenhado como TEXTO pelo React, nunca como HTML.
 *
 * O número do menu do topo é a lista desta tela: ao carregar, ela o devolve ao `App`
 * (`onContagem`), e com a tela aberta quem o atualiza é ela (no foco e a cada 60 s, parada
 * com a pessoa ociosa: `ligarRecargaDaFila`).
 */

type Carga = 'carregando' | 'ok' | 'falha' | 'negado';
/** `pos`: onde a mensagem estava ao abrir o modal, se ela já tiver saído da lista na volta. */
type Modal = { tipo: 'criar' | 'vincular' | 'descartar'; item: DroppedInboundItem; irmas: number; pos: number };
type Resultado =
  | { tipo: 'descartar'; antes: number; depois: number }
  | { tipo: 'criar' | 'vincular'; ticketId: string; sede?: string; irmas: number; antes: number; depois: number };

const tagForte =
  'inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-[3px] border-[1.5px] border-sv-regua-forte px-[7px] text-[12.5px] font-semibold text-sv-tinta';

interface Motivo {
  tag: ReactNode;
  icone: ReactNode;
  titulo: string;
  texto: string;
}

/** O motivo em linguagem de gente. Motivo desconhecido cai no mais comum. */
function motivoDe(item: DroppedInboundItem): Motivo {
  if (item.reason === 'remetente-desconhecido') {
    const os = item.citedTicketId || 'a OS citada';
    return {
      tag: (
        <>
          <CadeadoIcon size={14} />
          De fora da {os}
        </>
      ),
      icone: <CadeadoIcon size={20} />,
      titulo: `Cita a ${os}, mas quem escreveu não faz parte dela`,
      texto: `${item.fromEmail || 'O remetente'} nunca participou da ${os}. O Serv3 não anexa sozinho, para ninguém entrar numa OS só por citar o número. Confira antes de vincular.`,
    };
  }
  if (item.reason === 'os-apagada') {
    const os = item.deletedTicketId;
    return {
      tag: (
        <>
          <LixeiraIcon size={14} />
          {os ? `${os} apagada` : 'OS apagada'}
        </>
      ),
      icone: <LixeiraIcon size={20} />,
      titulo: `A OS desta conversa${os ? ` (${os})` : ''} foi apagada`,
      texto:
        'Alguém apagou a OS de propósito e a conversa continuou. Criar OS reabre um assunto que foi encerrado; vincular leva a mensagem para outra OS; descartar deixa como está.',
    };
  }
  return {
    tag: (
      <>
        <EmailSoltoIcon size={14} />
        Sem sede
      </>
    ),
    icone: <EmailSoltoIcon size={20} />,
    titulo: 'Sem sede no assunto e sem OS para se ligar',
    texto:
      'O assunto não traz uma [SEDE] que o Serv3 reconheça, e a conversa não pertence a nenhuma OS. Por isso não virou OS sozinha.',
  };
}

export function TriagemView({ onContagem }: { onContagem?: (contagem: { pendentes: number; truncado: boolean }) => void }) {
  const { currentUser, navigateTo, refreshTickets, ocioso } = useApp();
  const { attachmentPreview, openAttachment } = useAttachmentPreview();
  const papel = currentUser?.role || '';
  const canAccess = papel === 'Admin' || papel === 'Gestor';
  const admin = papel === 'Admin';

  const [carga, setCarga] = useState<Carga>('carregando');
  const [itens, setItens] = useState<DroppedInboundItem[]>([]);
  const [sedes, setSedes] = useState<string[]>([]);
  const [truncado, setTruncado] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  // Celular: a mensagem aberta toma o lugar da fila, com "Voltar".
  const [lendo, setLendo] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [abrindoAnexo, setAbrindoAnexo] = useState<string | null>(null);
  const [erroAnexo, setErroAnexo] = useState<string | null>(null);

  const raizRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const roloRef = useRef<HTMLDivElement>(null);
  const vazioRef = useRef<HTMLDivElement>(null);
  /** Para onde o foco vai depois do próximo desenho (a próxima da fila, ou o "em dia"). */
  const focoPendente = useRef<string | null>(null);
  const contagemRef = useRef(onContagem);
  useEffect(() => {
    contagemRef.current = onContagem;
  });
  /** Cada leitura da fila ganha um número; só a última aplica a resposta. */
  const geracao = useRef(0);

  // ── Dados ────────────────────────────────────────────────────────────────────
  /** Lê a fila. Silenciosa (foco, 60 s, depois de decidir): sem "Carregando", e a falha não apaga o que já está na tela. */
  const carregar = useCallback(async (silenciosa = false): Promise<DroppedInboundItem[] | null> => {
    const minha = ++geracao.current;
    if (!silenciosa) setCarga('carregando');
    try {
      const r = await fetchDroppedInbound();
      // ⚠️ SÓ A LEITURA MAIS NOVA VALE (auditor, F3.6). A recarga do foco/60 s que saiu
      // ANTES de uma decisão e chega DEPOIS traz de volta a mensagem já decidida.
      if (minha !== geracao.current) return null;
      const lista = ordenarFila(r.items);
      setItens(lista);
      setSedes(sedesUnicas(r.sedes));
      setTruncado(r.truncado);
      setCarga('ok');
      contagemRef.current?.({ pendentes: lista.length, truncado: r.truncado });
      return lista;
    } catch (erro) {
      if (minha !== geracao.current) return null;
      if (erro instanceof ApiError && (erro.status === 401 || erro.status === 403)) {
        setCarga('negado');
        return null;
      }
      console.error('[triagem] a fila não carregou', erro);
      if (!silenciosa) setCarga('falha');
      return null;
    }
  }, []);

  useEffect(() => {
    if (canAccess) void carregar();
  }, [canAccess, carregar]);
  // A recarga silenciosa para com a pessoa ociosa e, na volta, relê na hora.
  const estavaOciosa = useRef(false);
  useEffect(() => {
    if (!canAccess) return;
    const voltando = estavaOciosa.current && !ocioso;
    estavaOciosa.current = ocioso;
    return ligarRecargaDaFila(() => void carregar(true), { ocioso, voltando });
  }, [canAccess, carregar, ocioso]);

  // ── Recorte ──────────────────────────────────────────────────────────────────
  const termo = busca.trim();
  const visiveis = useMemo(() => filtrarFila(itens, termo), [itens, termo]);
  // A selecionada que sumiu (outra pessoa decidiu, a busca a escondeu) cede a vez à primeira.
  const sel = visiveis.find(item => item.id === selId) || visiveis[0] || null;
  const irmasDaSel = useMemo(() => (sel ? irmasDe(sel, itens) : []), [sel, itens]);
  // O estado de AGORA para quem termina depois de um `await` (o fim de uma decisão).
  const atual = useRef({ itens, termo, truncado });
  useEffect(() => {
    atual.current = { itens, termo, truncado };
  });

  // O anexo aberto sai da memória da aba quando o visualizador fecha e quando a tela sai.
  useEffect(() => {
    if (!attachmentPreview) soltarAnexoDaFila();
  }, [attachmentPreview]);
  useEffect(() => soltarAnexoDaFila, []);

  useEffect(() => {
    const alvo = focoPendente.current;
    if (!alvo) return;
    focoPendente.current = null;
    const el =
      alvo === ':vazio'
        ? vazioRef.current
        : document.querySelector<HTMLElement>(`[data-mensagem="${CSS.escape(alvo)}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  });

  // ── Ações ────────────────────────────────────────────────────────────────────
  const escolher = (id: string, focar = false) => {
    setSelId(id);
    setErroAnexo(null);
    roloRef.current?.scrollTo({ top: 0 });
    if (focar) focoPendente.current = id;
  };

  const abrirNoCelular = (id: string) => {
    escolher(id);
    setLendo(true);
    if (window.matchMedia('(max-width: 767px)').matches) requestAnimationFrame(() => roloRef.current?.focus());
  };

  const voltarParaFila = () => {
    setLendo(false);
    if (sel) focoPendente.current = sel.id;
  };

  const andar = (tecla: string) => {
    if (!visiveis.length) return;
    const i = sel ? visiveis.findIndex(item => item.id === sel.id) : 0;
    const j =
      tecla === 'Home'
        ? 0
        : tecla === 'End'
          ? visiveis.length - 1
          : Math.max(0, Math.min(visiveis.length - 1, i + (tecla === 'ArrowDown' || tecla === 'j' ? 1 : -1)));
    escolher(visiveis[j].id, true);
  };

  const limparBusca = () => {
    setBusca('');
    buscaRef.current?.focus();
  };

  /**
   * Depois de uma decisão: relê a fila (o servidor leva as irmãs junto, e a fila
   * encolhe mais do que o clique explica), diz o que aconteceu na faixa e segue para a
   * próxima NA MESMA POSIÇÃO, para decidir em sequência sem caçar.
   */
  const depoisDeDecidir = async (
    tipo: Modal['tipo'],
    item: DroppedInboundItem,
    posAoAbrir: number,
    dados: ResultadoDaFila | null,
    sede?: string
  ) => {
    // ⚠️ A FILA DE AGORA, não a do desenho em que o modal abriu: uma recarga silenciosa
    // no meio do pedido já pode ter trocado a lista (auditor, F3.6).
    const { itens: atuais, termo: termoAtual } = atual.current;
    const posAgora = filtrarFila(atuais, termoAtual).findIndex(m => m.id === item.id);
    const pos = posAgora >= 0 ? posAgora : posAoAbrir;
    const antes = atuais.length + (atuais.some(m => m.id === item.id) ? 0 : 1);
    setModal(null);
    // Some já da tela, sem esperar a releitura.
    const local = atuais.filter(m => m.id !== item.id);
    setItens(local);
    const relida = await carregar(true);
    if (!relida) contagemRef.current?.({ pendentes: local.length, truncado: atual.current.truncado });
    const lista = relida || local;
    const proxima = proximaDepois(pos, filtrarFila(lista, atual.current.termo));
    setSelId(proxima);
    setLendo(false);
    focoPendente.current = proxima || ':vazio';
    if (tipo === 'descartar' || !dados) {
      setResultado({ tipo: 'descartar', antes, depois: lista.length });
      return;
    }
    setResultado({
      tipo,
      ticketId: dados.ticketId,
      sede,
      irmas: dados.irmasVinculadas,
      antes,
      depois: lista.length,
    });
    // A OS nova (ou a que recebeu a mensagem) aparece na Gestão sem esperar o poll.
    void refreshTickets({ silent: true });
  };

  /** 409: outra pessoa decidiu. O modal fecha, a fila é relida e a seleção segue na posição. */
  const depoisDoConflito = async (item: DroppedInboundItem, posAoAbrir: number) => {
    const { itens: atuais, termo: termoAtual } = atual.current;
    const posAgora = filtrarFila(atuais, termoAtual).findIndex(m => m.id === item.id);
    const pos = posAgora >= 0 ? posAgora : posAoAbrir;
    setModal(null);
    const lista = (await carregar(true)) || atuais.filter(m => m.id !== item.id);
    const proxima = proximaDepois(pos, filtrarFila(lista, atual.current.termo));
    setSelId(proxima);
    setLendo(false);
    focoPendente.current = proxima || ':vazio';
  };

  const abrirOs = (id: string) => {
    gravarOsNaUrl(id);
    navigateTo('gestao');
  };

  const abrirAnexo = async (item: DroppedInboundItem, anexo: AnexoDaFila) => {
    if (abrindoAnexo) return;
    setAbrindoAnexo(anexo.id);
    setErroAnexo(null);
    try {
      const url = await abrirAnexoDaFila(item.id, anexo.id);
      openAttachment(anexo.name, resolveAttachmentPreviewType(anexo.contentType, anexo.name), { url });
    } catch (erro) {
      setErroAnexo(mensagemDeErro(erro, `Não foi possível abrir ${anexo.name}.`));
    } finally {
      setAbrindoAnexo(null);
    }
  };

  const abrirModal = (tipo: Modal['tipo']) => {
    if (sel) setModal({ tipo, item: sel, irmas: irmasDaSel.length, pos: visiveis.findIndex(m => m.id === sel.id) });
  };

  // ── Teclado: Ctrl K busca, J/K e ↑/↓ andam, Enter abre (celular), Esc volta ──
  useAtalhosDaLista({
    ativo: canAccess,
    raizRef,
    buscaRef,
    total: visiveis.length,
    travado: carga !== 'ok',
    onMover: passo => andar(passo === 1 ? 'j' : 'k'),
    onAbrir: () => {
      if (sel) abrirNoCelular(sel.id);
    },
    onFechar: () => {
      if (lendo) voltarParaFila();
    },
  });

  const teclaNaFila = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (!(event.target as HTMLElement).closest('[data-mensagem]')) return;
    event.preventDefault();
    andar(event.key);
  };

  useNovidadesDaTela('triagem', canAccess && carga === 'ok');

  // ── Desenho ──────────────────────────────────────────────────────────────────
  const agora = new Date();
  const maisAntiga = itens.reduce<Date | null>((a, item) => {
    const c = chegadaDe(item);
    return c && (!a || c < a) ? c : a;
  }, null);

  const estado = (): ReactNode => {
    if (carga === 'carregando') {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-6 py-12 text-[15px] text-sv-tinta-2">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando a triagem…
        </div>
      );
    }
    if (carga === 'falha') {
      return (
        <div role="alert" className="grid max-w-[72ch] justify-items-start gap-1.5 px-6 py-12 text-[15px] text-sv-tinta-2">
          <b className="inline-flex items-center gap-2.5 text-[19px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />
            A triagem não carregou.
          </b>
          <span>Nada foi alterado. As mensagens continuam guardadas; só não deu para buscar a lista agora.</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void carregar()}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (carga === 'negado' || !canAccess) {
      return (
        <div className="grid max-w-[72ch] justify-items-start gap-1.5 px-6 py-12 text-[15px] text-sv-tinta-2">
          <b className="inline-flex items-center gap-2.5 text-[19px] text-sv-tinta">
            <CadeadoIcon size={20} />
            Triagem é do Admin e do Gestor.
          </b>
          <span>
            Seu perfil{papel ? ` (${papel})` : ''} acompanha as OS pela Gestão. E-mail que chega sem sede é decidido por quem
            opera.
          </span>
        </div>
      );
    }
    return (
      <div
        ref={vazioRef}
        tabIndex={-1}
        aria-live="polite"
        className="grid max-w-[72ch] justify-items-start gap-1.5 px-6 py-12 text-[15px] text-sv-tinta-2"
      >
        <b className="inline-flex items-center gap-2.5 text-[19px] text-sv-tinta">
          <OkCirculoIcon size={20} className="text-sv-verde" />
          Nada esperando triagem.
        </b>
        <span>
          Todo e-mail que chegou virou OS, entrou numa OS ou foi descartado. Quando um chegar sem sede no assunto e sem OS para
          se ligar, ele aparece aqui e o menu mostra quantos são.
        </span>
      </div>
    );
  };

  const leitura = (item: DroppedInboundItem) => {
    const motivo = motivoDe(item);
    const chegada = chegadaDe(item);
    const esperando = chegada ? diasEsperando(chegada, agora) : 0;
    const texto = repairMojibake(item.text);
    const anexos = item.attachments || [];
    return (
      <>
        <div ref={roloRef} tabIndex={-1} className="min-h-0 flex-1 overflow-auto focus-visible:outline-offset-[-3px]">
          <div className="grid gap-1.5 border-b border-sv-regua px-5 pb-3 pt-3.5 max-md:px-3">
            <button type="button" className={`${acao} justify-self-start md:hidden`} onClick={voltarParaFila}>
              <SetaEsquerdaIcon size={16} />
              Voltar para a fila
            </button>
            <h2 className="max-w-[40ch] font-placa text-[28px] font-extrabold leading-[1.08] tracking-[0.01em] [overflow-wrap:anywhere] max-md:text-[24px]">
              {repairMojibake(item.subject) || '(sem assunto)'}
            </h2>
            <div className="flex flex-wrap gap-x-[18px] gap-y-0.5 text-[14px] text-sv-tinta-2">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <EmailIcon size={16} className="shrink-0" />
                <b className="font-semibold text-sv-tinta [overflow-wrap:anywhere]">{item.fromEmail || 'remetente desconhecido'}</b>
              </span>
              {chegada && <span className="tabular-nums">{quandoLongo(chegada)}</span>}
              {esperando >= 2 && (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <RelogioIcon size={16} />
                  esperando há {esperando} dias
                </span>
              )}
            </div>
          </div>

          <section aria-label="Por que não virou OS" className="border-b border-sv-regua px-5 pb-3.5 pt-3 max-md:px-3">
            <div className="max-w-[78ch] bg-sv-chao">
              <Placa icone={motivo.icone} titulo={motivo.titulo}>
                {motivo.texto}
              </Placa>
            </div>
          </section>

          <section aria-label="Mensagem" className="grid gap-2 border-b border-sv-regua px-5 pb-3.5 pt-3 max-md:px-3">
            <h3 className="text-[14px] font-semibold text-sv-tinta-2">Mensagem</h3>
            {texto.trim() ? (
              // ⚠️ TEXTO, nunca HTML: o corpo vem de quem mandou o e-mail.
              <div className="max-w-[72ch] whitespace-pre-wrap text-[14.5px] leading-[1.55] [overflow-wrap:anywhere]">
                {texto.split('\n').map((linha, i, todas) => (
                  <span key={i} className={linha.startsWith('>') ? 'text-sv-tinta-2' : undefined}>
                    {linha}
                    {i < todas.length - 1 ? '\n' : ''}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-sv-tinta-2">E-mail sem texto no corpo.</p>
            )}
            {texto.length >= 4000 && (
              <p className="text-[13px] text-sv-tinta-2">Mostrando os primeiros 4.000 caracteres. O e-mail inteiro continua no Gmail.</p>
            )}
          </section>

          <section aria-label="Anexos" className="grid gap-2 border-b border-sv-regua px-5 pb-3.5 pt-3 max-md:px-3">
            <h3 className="text-[14px] font-semibold text-sv-tinta-2">Anexos</h3>
            {anexos.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {anexos.map(anexo => {
                    const Icone = resolveAttachmentPreviewType(anexo.contentType, anexo.name) === 'image' ? ImagemIcon : DocumentoIcon;
                    const abrindo = abrindoAnexo === anexo.id;
                    return (
                      <button
                        key={anexo.id}
                        type="button"
                        aria-disabled={abrindo || undefined}
                        onClick={() => void abrirAnexo(item, anexo)}
                        className="inline-flex min-h-[30px] max-w-full items-center gap-1.5 rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-sv-placa px-2.5 text-left text-[13.5px] [overflow-wrap:anywhere] hover:border-sv-regua-forte aria-disabled:cursor-wait"
                      >
                        {abrindo ? (
                          <CarregandoIcon size={16} className="shrink-0 animate-spin motion-reduce:animate-none" />
                        ) : (
                          <Icone size={16} className="shrink-0" />
                        )}
                        {anexo.name}
                      </button>
                    );
                  })}
                </div>
                <p className="flex items-start gap-1.5 text-[12.5px] text-sv-tinta-2">
                  <OkIcon size={14} className="mt-0.5 shrink-0" />
                  Guardados: vão junto para a OS, se você criar ou vincular.
                </p>
              </>
            ) : item.attachmentCount > 0 ? (
              <p className="flex items-start gap-2 text-[13.5px] text-sv-tinta-2">
                <AvisoIcon size={16} className="mt-0.5 shrink-0" />
                <span>
                  {plural(item.attachmentCount, 'anexo não foi guardado', 'anexos não foram guardados')}: o e-mail chegou antes de a
                  triagem guardar anexos. Se precisar, abra o original no Gmail e encaminhe.
                </span>
              </p>
            ) : (
              <p className="text-[13.5px] text-sv-tinta-2">Sem anexos.</p>
            )}
            <div role="alert">
              {erroAnexo && (
                <p className="flex items-start gap-1.5 text-[13.5px] text-sv-tinta [overflow-wrap:anywhere]">
                  <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
                  {erroAnexo}
                </p>
              )}
            </div>
          </section>

          {irmasDaSel.length > 0 && (
            <section aria-label="Da mesma conversa, também na fila" className="grid gap-2 border-b border-sv-regua px-5 pb-3.5 pt-3 max-md:px-3">
              <h3 className="text-[14px] font-semibold text-sv-tinta-2">Da mesma conversa, também na fila</h3>
              <div className="grid max-w-[78ch] border-t border-sv-regua">
                {irmasDaSel.map(irma => (
                  <button
                    key={irma.id}
                    type="button"
                    onClick={() => escolher(irma.id, true)}
                    className="grid min-h-[34px] grid-cols-[96px_minmax(0,1fr)] items-center gap-2.5 border-0 border-b border-sv-regua bg-transparent py-1 text-left text-[13.5px] hover:bg-sv-chao"
                  >
                    <span className="tabular-nums text-sv-tinta-2">{quandoCurto(chegadaDe(irma), agora)}</span>
                    <span className="truncate">{repairMojibake(irma.subject) || '(sem assunto)'}</span>
                  </button>
                ))}
              </div>
              <p className="flex items-start gap-1.5 text-[12.5px] text-sv-tinta-2">
                <VincularIcon size={14} className="mt-0.5 shrink-0" />
                Criar ou vincular leva {irmasDaSel.length === 1 ? 'ela' : 'elas'} junto para a mesma OS. Descartar, não.
              </p>
            </section>
          )}
        </div>

        {/* As três decisões numa barra fixa: nunca rolam para fora. */}
        <div className="flex flex-wrap items-center gap-1.5 border-t-2 border-sv-regua-forte bg-sv-placa px-5 py-2.5 max-md:px-3 max-md:py-2">
          <button type="button" className={acaoPrincipal} onClick={() => abrirModal('criar')}>
            <CriarOsIcon size={16} />
            Criar OS
          </button>
          <button type="button" className={acao} onClick={() => abrirModal('vincular')}>
            <VincularIcon size={16} />
            Vincular a uma OS
          </button>
          {irmasDaSel.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-sv-tinta-2 max-md:basis-full">
              <EmailSoltoIcon size={16} />
              leva junto {plural(irmasDaSel.length, 'mensagem', 'mensagens')} da conversa
            </span>
          )}
          <button type="button" className={`${acaoPerigo} ml-auto max-md:ml-0`} onClick={() => abrirModal('descartar')}>
            <LixeiraIcon size={16} />
            Descartar
          </button>
        </div>
      </>
    );
  };

  const resto = (r: Resultado) => (r.depois ? `A fila tinha ${r.antes} e agora tem ${r.depois}.` : 'A fila ficou vazia.');
  const comFila = carga === 'ok' && canAccess && itens.length > 0;

  return (
    <div
      ref={raizRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]"
    >
      <BuscaDaMoldura
        inputRef={buscaRef}
        value={busca}
        onChange={event => setBusca(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && visiveis[0]) abrirNoCelular(visiveis[0].id);
        }}
        placeholder="Buscar na triagem: remetente ou assunto"
        aria-label="Buscar na triagem por remetente ou assunto"
      />

      <div className="flex min-h-[46px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-sv-regua bg-sv-placa px-[18px] max-md:flex-nowrap max-md:px-3 max-md:py-1.5">
        <h1 className="font-placa text-[22px] font-extrabold uppercase leading-none tracking-[0.03em]">Triagem</h1>
        <span aria-live="polite" className="text-[14px] text-sv-tinta-2 max-md:min-w-0 max-md:flex-1 max-md:text-[13px]">
          {carga !== 'ok' ? null : itens.length === 0 ? (
            'Nada esperando decisão.'
          ) : (
            <>
              <b className="font-semibold text-sv-tinta">{plural(itens.length, 'mensagem', 'mensagens')}</b> sem OS esperando decisão
              {maisAntiga && (
                <>
                  {' '}
                  · a mais antiga chegou em <span className="tabular-nums">{dataBR(maisAntiga)}</span>
                </>
              )}
              {truncado && ' · a lista parou no limite: há mais pendentes no servidor'}
            </>
          )}
        </span>
        <button
          type="button"
          className={`${botaoIcone} ml-auto min-h-8 min-w-8`}
          aria-label="Recarregar a triagem"
          title="Recarregar"
          disabled={carga === 'carregando' || carga === 'negado'}
          onClick={() => void carregar()}
        >
          <AtualizarIcon size={16} />
        </button>
      </div>

      <div role="status">
        {resultado && (
          <div className="flex items-center gap-2.5 border-b-2 border-sv-regua-forte bg-sv-placa py-1.5 pl-[18px] pr-2.5 text-[14px] max-md:pl-3 max-md:pr-1.5">
            {resultado.tipo === 'descartar' ? (
              <LixeiraIcon size={16} className="shrink-0" />
            ) : (
              <OkCirculoIcon size={16} className="shrink-0 text-sv-verde" />
            )}
            <span className="min-w-0 flex-1">
              {resultado.tipo === 'descartar' ? (
                <>
                  <b>Mensagem descartada.</b> {resto(resultado)}
                </>
              ) : (
                <>
                  <b>
                    {resultado.tipo === 'vincular'
                      ? `Vinculada à ${resultado.ticketId}`
                      : `${resultado.ticketId} criada${resultado.sede ? ` em ${resultado.sede}` : ''}`}
                  </b>
                  {resultado.irmas > 0 ? ` com mais ${plural(resultado.irmas, 'mensagem', 'mensagens')} da mesma conversa` : ''}.{' '}
                  {resto(resultado)}
                </>
              )}
            </span>
            {resultado.tipo !== 'descartar' && (
              <button type="button" className={linkBotao} onClick={() => abrirOs(resultado.ticketId)}>
                Abrir {resultado.ticketId}
              </button>
            )}
            <button type="button" className={botaoIcone} aria-label="Dispensar este aviso" onClick={() => setResultado(null)}>
              <FecharIcon size={16} />
            </button>
          </div>
        )}
      </div>

      {comFila ? (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
          <section
            aria-label="Mensagens esperando decisão"
            className={`min-h-0 overflow-auto border-sv-regua-forte bg-sv-chao md:border-r-2 ${lendo ? 'max-md:hidden' : ''}`}
          >
            {visiveis.length === 0 ? (
              <div aria-live="polite" className="grid justify-items-start gap-1.5 px-[18px] py-8 text-[15px] text-sv-tinta-2">
                <b className="text-[17px] text-sv-tinta">Nada com “{termo}”.</b>
                <span>Procurei no remetente e no assunto das {plural(itens.length, 'mensagem', 'mensagens')} da fila.</span>
                <button type="button" className={`${acao} mt-2`} onClick={limparBusca}>
                  Limpar busca
                </button>
              </div>
            ) : (
              <ul className="m-0 list-none p-0" onKeyDown={teclaNaFila}>
                {visiveis.map(item => {
                  const motivo = motivoDe(item);
                  const irmas = irmasDe(item, itens).length;
                  const anexos = item.attachments?.length || item.attachmentCount;
                  const quando = quandoCurto(chegadaDe(item), agora);
                  const assunto = repairMojibake(item.subject) || '(sem assunto)';
                  const atual = sel?.id === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        data-mensagem={item.id}
                        aria-current={atual ? 'true' : undefined}
                        aria-label={`${assunto}, de ${item.fromEmail || 'remetente desconhecido'}, ${quando}`}
                        onClick={() => abrirNoCelular(item.id)}
                        className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-px border-0 border-b border-sv-regua py-[9px] pl-[18px] pr-3.5 text-left focus-visible:-outline-offset-[3px] max-md:px-3 ${
                          atual ? 'bg-sv-azul-claro' : 'bg-transparent hover:bg-sv-placa'
                        }`}
                      >
                        <span className="truncate text-[13px] text-sv-tinta-2">{item.fromEmail || 'remetente desconhecido'}</span>
                        <span className="whitespace-nowrap text-[13px] tabular-nums text-sv-tinta-2">{quando}</span>
                        <span className="col-span-full truncate text-[14.5px] font-semibold">{assunto}</span>
                        <span className="col-span-full mt-1 flex flex-wrap items-center gap-1.5">
                          <span className={tagForte}>{motivo.tag}</span>
                          {anexos > 0 && (
                            <span className={`${tagLeve} gap-1`}>
                              <AnexoIcon size={14} />
                              <span className="tabular-nums">{anexos}</span>
                              <span className="sr-only">{anexos === 1 ? 'anexo' : 'anexos'}</span>
                            </span>
                          )}
                          {irmas > 0 && (
                            <span
                              className="inline-flex h-[22px] items-center rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 px-[7px] text-[12.5px] font-semibold text-sv-tinta-2"
                              title={`Mais ${irmas} desta mesma conversa na fila`}
                            >
                              mesma conversa +{irmas}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section
            aria-label={sel ? `Mensagem: ${repairMojibake(sel.subject) || '(sem assunto)'}` : 'Mensagem'}
            className={`flex min-h-0 flex-col bg-sv-placa ${lendo ? '' : 'max-md:hidden'}`}
          >
            {sel ? leitura(sel) : null}
          </section>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">{estado()}</div>
      )}

      <div className="flex h-[30px] shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-sv-regua px-[18px] text-[12px] text-sv-tinta-2 max-md:hidden">
        {[
          [['CTRL K'], 'busca'],
          [['↑', '↓'], 'anda na fila'],
          [['ESC'], 'fecha o modal'],
        ].map(([teclas, oQue]) => (
          <span key={String(oQue)} className="inline-flex items-center gap-1">
            {(teclas as string[]).map(t => (
              <kbd key={t} className="rounded-[2px] border-[1.5px] border-sv-tinta-3 px-1 font-placa text-[11px] font-bold text-sv-tinta">
                {t}
              </kbd>
            ))}{' '}
            {oQue as string}
          </span>
        ))}
      </div>

      {modal?.tipo === 'criar' && (
        <ModalCriarOs
          item={modal.item}
          sedes={sedes}
          irmas={modal.irmas}
          admin={admin}
          onFechar={() => setModal(null)}
          onFeito={(dados, sede) => void depoisDeDecidir('criar', modal.item, modal.pos, dados, sede)}
          onConflito={() => void depoisDoConflito(modal.item, modal.pos)}
        />
      )}
      {modal?.tipo === 'vincular' && (
        <ModalVincular
          item={modal.item}
          irmas={modal.irmas}
          admin={admin}
          onFechar={() => setModal(null)}
          onFeito={dados => void depoisDeDecidir('vincular', modal.item, modal.pos, dados)}
          onConflito={() => void depoisDoConflito(modal.item, modal.pos)}
        />
      )}
      {modal?.tipo === 'descartar' && (
        <ModalDescartar
          item={modal.item}
          irmas={modal.irmas}
          onFechar={() => setModal(null)}
          onFeito={() => void depoisDeDecidir('descartar', modal.item, modal.pos, null)}
          onConflito={() => void depoisDoConflito(modal.item, modal.pos)}
        />
      )}
    </div>
  );
}
