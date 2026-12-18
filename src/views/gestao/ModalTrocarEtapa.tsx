import { useEffect, useId, useRef, useState } from 'react';
import { ETAPA, etapaDe, statusCanonicoDaEtapa } from '../../../api/_lib/etapas.js';
import { AMBIENTE_OUTRO, MAX_AMBIENTES, MAX_DETALHE, lerDetalhe, palpiteDoLocal } from '../../../api/_lib/localDaOs.js';
import {
  AlertaCirculoIcon,
  CarregandoIcon,
  FecharIcon,
  OkCirculoIcon,
  SetaEsquerdaIcon,
  SetaLongaDireitaIcon,
} from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import {
  acao,
  acaoPerigoCheia,
  acaoPrincipal,
  campo,
  escolha,
  escolhaPerigo,
  linkBotao,
  rotuloDoCampo,
} from '../../components/sv/denso';
import { Placa } from '../../components/sv/Placa';
import { hojeEmFortaleza, limitesDaData, minimoDe, problemaNaDataDaEtapa } from '../../components/ui/CampoDataDaEtapa';
import {
  adicionarDestinatario,
  destinatariosIniciais,
  listaCabeNoAviso,
} from '../../components/ui/ListaDeDestinatarios';
import type { AppActorRole } from '../../constants/statusFlow';
import { TICKET_STATUS } from '../../constants/ticketStatus';
import { useApp } from '../../context/AppContext';
import { useTrocaDeEtapa } from '../../hooks/useTrocaDeEtapa';
import { fetchCatalog, type CatalogMacroService, type CatalogServiceItem } from '../../services/catalogApi';
import { MAX_DESTINATARIOS } from '../../../api/_lib/avisoAoSolicitante.js';
import type { Ticket } from '../../types';
import { bloqueioParaAvancar } from '../../utils/statusChangeGuard';
import { repairMojibake } from '../../utils/text';
import { CamposDoLocal } from './CamposDoLocal';
import {
  atalhoDaEtapa,
  destinosDaEtapa,
  etapaDoAtalho,
  gravaNoClique,
  oQueODestinoPede,
  tipoDaMudanca,
  type TipoDaMudanca,
} from './destinosDaEtapa';
import { andarEfetivo, faltaNoLocal, fraseDoQueFalta, type CampoDoTriar } from './triagem';

/**
 * TROCAR ETAPA NA GESTÃO NOVA (F2.1e, 12/2026). Desenho: a `gavetaEtapa` do protótipo
 * (`.impeccable/prototipo/gestao.html`), como modal (decisão do dono, 07/12).
 *
 * Os destinos são BOTÕES, não um select: "Avançar" (com o foco) e "Concluir" em
 * destaque, o resto num grupo menor. O destino que não pede nada além do clique GRAVA
 * no clique — "E, Enter" anda uma casa em dois toques (`gravaNoClique`). O que pede
 * motivo, classificação, local ou a decisão do aviso abre a confirmação logo abaixo, com o
 * foco no campo que falta; o rótulo do botão termina em "…" para avisar isso antes.
 *
 * Nada aqui reimplementa a troca: as etapas, o motivo, a trava e o aviso são as regras
 * do servidor (`destinosDaEtapa`), e a gravação é a ação `trocar-etapa` com chave de
 * idempotência (`useTrocaDeEtapa`), a mesma da Caixa e da Gestão antiga.
 */

const DATA = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const diaParaTela = (dia: string) => DATA.format(new Date(`${dia}T00:00:00Z`));

const PERGUNTA_DO_MOTIVO: Record<TipoDaMudanca, string> = {
  avanca: 'Por quê?',
  volta: 'Por que voltar?',
  pula: 'Por que pular etapa?',
  cancela: 'Motivo do cancelamento',
  reabre: 'Por que reabrir?',
};

/*
 * Os dois botões do destaque. Não são o `acaoPrincipal`/`acao` de `denso`: aqueles não
 * quebram linha, e "Avançar · Aguardando Execução…" passa de meio modal. Aqui o rótulo
 * quebra e o botão cresce, com a mesma placa.
 */
const destaque =
  'inline-flex min-h-10 grow basis-[200px] items-center justify-center gap-1.5 rounded-[3px] border-2 px-3 py-1 text-center font-placa text-[14px] font-bold uppercase leading-tight tracking-[0.05em] active:translate-y-px aria-disabled:cursor-wait aria-disabled:opacity-60';
/** O número do atalho no botão. Fora do nome acessível: ele vai no `aria-keyshortcuts`. */
function Atalho({ etapa }: { etapa: string }) {
  const tecla = atalhoDaEtapa(etapa);
  if (!tecla) return null;
  return (
    <kbd aria-hidden className="ml-1 rounded-[2px] border border-current px-1 font-placa text-[11px] leading-[1.3] opacity-70">
      {tecla}
    </kbd>
  );
}

const destaquePrincipal = `${destaque} border-sv-azul bg-sv-azul text-sv-sobre-azul hover:brightness-110`;
const destaqueApoio = `${destaque} border-sv-regua-forte bg-sv-placa text-sv-tinta hover:bg-sv-chao aria-pressed:bg-sv-tinta aria-pressed:text-sv-chao`;

function rotuloDaConfirmacao(tipo: TipoDaMudanca, destino: string) {
  if (destino === ETAPA.CONCLUIDA) return 'Concluir a OS';
  if (destino === ETAPA.CANCELADA) return 'Cancelar a OS';
  if (tipo === 'reabre') return `Reabrir em ${destino}`;
  return `Mover para ${destino}`;
}

export function ModalTrocarEtapa({
  ticketId,
  onFechar,
  focoDeVolta,
}: {
  ticketId: string;
  onFechar: () => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const { tickets, currentUser } = useApp();
  // A OS viva do contexto: se outra pessoa mudar a etapa com o modal aberto, os destinos acompanham.
  const ticket = tickets.find(item => item.id === ticketId);
  if (!ticket) return null;
  return (
    <TrocaDeEtapa
      ticket={ticket}
      papel={(currentUser?.role || 'Usuario') as AppActorRole}
      onFechar={onFechar}
      focoDeVolta={focoDeVolta}
    />
  );
}

function TrocaDeEtapa({
  ticket,
  papel,
  onFechar,
  focoDeVolta,
}: {
  ticket: Ticket;
  papel: AppActorRole;
  onFechar: () => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const trocarEtapa = useTrocaDeEtapa();
  const destinos = destinosDaEtapa(ticket.status, papel);
  const atual = etapaDe(ticket.status);

  // Reabrir sempre pede motivo: o destino sugerido já vem escolhido, e o foco vai direto ao porquê.
  const [destino, setDestino] = useState<string | null>(() => (destinos.reabrindo ? destinos.reabrirEm : null));
  const [motivo, setMotivo] = useState('');
  const [data, setData] = useState(hojeEmFortaleza);
  const [mudandoData, setMudandoData] = useState(false);
  const [avisar, setAvisar] = useState(false);
  const [destinatarios, setDestinatarios] = useState<string[]>(() => destinatariosIniciais(ticket));
  const [novoEmail, setNovoEmail] = useState('');
  const [erroDoEmail, setErroDoEmail] = useState('');
  const [macro, setMacro] = useState('');
  const [servico, setServico] = useState('');
  const [catalogo, setCatalogo] = useState<{ macros: CatalogMacroService[]; servicos: CatalogServiceItem[] } | 'carregando' | 'falhou'>(
    'carregando'
  );
  /*
   * O LOCAL da OS que saiu de Nova OS antes do Triar (dono, 18/12): nasce do palpite do
   * assunto, como no Triar (o forte marcado, o fraco só sugerido), e é um só para todos os
   * destinos — trocar de destino não perde a escolha. O `location` antigo pode ter quebra
   * de linha, que o campo de uma linha esconderia e o servidor recusaria: vira espaço.
   */
  const [palpite] = useState(() => palpiteDoLocal(repairMojibake(ticket.subject || '')));
  const [local, setLocal] = useState(() => ({
    ambientes: palpite.ambientes.slice(0, MAX_AMBIENTES),
    andar: palpite.andar || '',
    detalhe: (ticket.location || '').replace(/\s+/g, ' ').trim(),
  }));
  // Confirmou com algo faltando: daí em diante o aviso é CALCULADO dos campos (`oQueFalta`).
  // Guardado como texto, ele continuava na tela depois de a pessoa preencher (dono, 18/12).
  const [cobrando, setCobrando] = useState(false);
  const idDetalhe = useId();
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  // A trava do duplo clique: o estado só muda no próximo render, e dois cliques no mesmo
  // quadro leriam `salvando` falso os dois. A chave da ação seguraria a 2ª gravação no
  // servidor; esta evita o 2º pedido.
  const emCurso = useRef(false);
  // Reabrindo, a confirmação já nasce aberta: o foco vai direto ao porquê (o efeito roda
  // depois do da moldura, que é filha deste componente).
  const [pedidoDeFoco, setPedidoDeFoco] = useState(() => (destinos.reabrindo ? 1 : 0));

  /*
   * O catálogo vem na abertura, e não só quando um destino o pede: a classificação
   * GRAVADA precisa ser conferida (no catálogo, ativa, coerente) antes do clique que
   * grava, senão o servidor recusaria o "Avançar" de uma OS que parecia classificada.
   */
  useEffect(() => {
    let vivo = true;
    fetchCatalog()
      .then(c => {
        if (!vivo) return;
        setCatalogo({
          macros: (c.macroServices || []).filter(m => m.active !== false),
          servicos: (c.serviceCatalog || []).filter(s => s.active !== false),
        });
      })
      .catch(() => {
        if (vivo) setCatalogo('falhou');
      });
    return () => {
      vivo = false;
    };
  }, []);

  const catalogoPronto = typeof catalogo === 'object' ? catalogo : null;
  // Enquanto o catálogo não chega, os dois ids preenchidos bastam (a mesma regra da Gestão antiga).
  const classificacaoGravadaValida =
    Boolean(ticket.macroServiceId && ticket.serviceCatalogId) &&
    (!catalogoPronto ||
      (catalogoPronto.macros.some(m => m.id === ticket.macroServiceId) &&
        catalogoPronto.servicos.some(s => s.id === ticket.serviceCatalogId && s.macroServiceId === ticket.macroServiceId)));
  const classificouAqui = Boolean(macro && servico);
  const comClassificacao = classificouAqui ? { ...ticket, macroServiceId: macro, serviceCatalogId: servico } : ticket;
  /** O que o destino pede, já com a classificação escolhida aqui. */
  const pede = (d: string) =>
    oQueODestinoPede(comClassificacao, d, { classificacaoValida: classificouAqui || classificacaoGravadaValida });
  /** A classificação aparece pelo que a OS GRAVADA pede: escolher os dois não a esconde. */
  const pedeClassificacao = (d: string) =>
    oQueODestinoPede(ticket, d, { classificacaoValida: classificacaoGravadaValida }).classificacao;

  const bloqueio = bloqueioParaAvancar(ticket);
  const limites = limitesDaData(ticket);
  const hoje = hojeEmFortaleza();

  const escolhido = destino ? { pede: pede(destino), tipo: tipoDaMudanca(ticket.status, destino) } : null;
  const mostrarClassificacao = Boolean(destino && pedeClassificacao(destino));
  const encerrando = destino === ETAPA.CONCLUIDA;
  const avisoLigado = Boolean(escolhido?.pede.aviso && avisar);
  const comOutro = local.ambientes.includes(AMBIENTE_OUTRO);

  // Depois de abrir a confirmação, o foco vai ao primeiro campo que falta (ou ao botão). Os
  // campos do local são do `CamposDoLocal`, e o alvo é o controle dentro do grupo que falta.
  useEffect(() => {
    if (!pedidoDeFoco) return;
    const alvo = document.querySelector<HTMLElement>('dialog[open] [data-foco-da-confirmacao]');
    const campoDoLocal = alvo?.dataset.focoDaConfirmacao;
    (campoDoLocal && campoDoLocal !== 'true'
      ? alvo?.querySelector<HTMLElement>(`[data-campo-do-triar="${campoDoLocal}"] :is(button, input)`)
      : alvo
    )?.focus();
  }, [pedidoDeFoco]);

  const faltaLocal = faltaNoLocal(local);
  const detalheLido = comOutro ? lerDetalhe(local.detalhe) : { detalhe: null };
  const erroDoDetalhe = 'erro' in detalheLido ? detalheLido.erro : '';
  const campoDoLocalQueFalta: CampoDoTriar | undefined = faltaLocal[0]?.campo ?? (erroDoDetalhe ? 'detalhe' : undefined);
  /** A frase do que o destino ainda pede ('' = pode gravar). Classificação e local saem juntos. */
  const oQueFalta = (d: string) => {
    const p = pede(d);
    if (p.motivo && !motivo.trim()) return 'Diga o porquê: voltar, cancelar ou reabrir fica explicado no histórico da OS.';
    const frases = [p.classificacao ? 'Classifique o serviço para avançar.' : '', p.local ? fraseDoQueFalta(faltaLocal) : ''].filter(Boolean);
    return frases.join(' ') || (p.local ? erroDoDetalhe : '');
  };
  const aviso = erro || (cobrando && destino ? oQueFalta(destino) : '');
  const invalido = (c: CampoDoTriar) =>
    (cobrando && (faltaLocal.some(f => f.campo === c) || (c === 'detalhe' && Boolean(erroDoDetalhe)))) || undefined;

  const gravar = async (d: string) => {
    if (emCurso.current) return;
    const p = pede(d);
    const problemaNaData = problemaNaDataDaEtapa(data, limites);
    if (problemaNaData) {
      setMudandoData(true);
      return setErro(problemaNaData);
    }
    if (oQueFalta(d)) {
      setErro('');
      setCobrando(true);
      return setPedidoDeFoco(n => n + 1);
    }
    // O aviso só vale onde ele chega ao solicitante; no clique direto ele nem foi oferecido.
    const comAviso = p.aviso && avisar && d === destino;
    const fecha = d === ETAPA.CONCLUIDA;
    if (fecha && comAviso && destinatarios.length === 0) return setErro('Adicione ao menos um e-mail, ou desmarque o aviso.');
    if (fecha && comAviso && !listaCabeNoAviso(destinatarios)) {
      return setErro(`São ${destinatarios.length} endereços; o aviso vai para no máximo ${MAX_DESTINATARIOS}. Tire alguns.`);
    }

    emCurso.current = true;
    setSalvando(true);
    setErro('');
    try {
      const resultado = await trocarEtapa(ticket, {
        etapa: d,
        // Só o motivo que o destino pede: o digitado para outro destino, escondido agora, não vai junto.
        ...(p.motivo && motivo.trim() ? { motivo: motivo.trim() } : {}),
        data,
        // Classificar e trocar numa escrita só, e só com os dois escolhidos (vazio o servidor recusa).
        ...(pedeClassificacao(d) && classificouAqui ? { classificacao: { macroServiceId: macro, serviceCatalogId: servico } } : {}),
        // Só quando o destino pede: escolhido para avançar e escondido ao cancelar, não vai.
        ...(p.local
          ? {
              local: {
                ambientes: local.ambientes,
                andar: andarEfetivo(local.ambientes, local.andar),
                ...('detalhe' in detalheLido && detalheLido.detalhe ? { detalhe: detalheLido.detalhe } : {}),
              },
            }
          : {}),
        // Só `false` cala (o servidor avisa por padrão); a lista só vai ao encerrar avisando.
        ...(comAviso ? (fecha ? { destinatarios } : {}) : { avisar: false }),
      });
      // Recusado: o modal fica aberto, com o texto digitado e a frase do servidor.
      if (resultado.ok === false) {
        setErro(resultado.incerto ? resultado.mensagem : `A etapa não mudou: ${resultado.mensagem} Seu texto foi mantido.`);
        return;
      }
      onFechar();
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  };

  const escolher = (d: string) => {
    if (emCurso.current) return;
    if (gravaNoClique(pede(d))) {
      void gravar(d);
      return;
    }
    if (d !== destino) {
      setDestino(d);
      // Encerrar avisa por padrão: é o e-mail que leva o link de avaliação. Nos outros
      // destinos o aviso começa desligado — avisar é decisão, não rotina.
      setAvisar(statusCanonicoDaEtapa(d) === TICKET_STATUS.CLOSED);
      setErro('');
      setCobrando(false);
    }
    setPedidoDeFoco(n => n + 1);
  };

  /*
   * 1–6 escolhem a etapa como o clique (grava no clique ou abre a confirmação). Só as
   * etapas oferecidas aqui; dentro de campo o dígito é do campo. Na página toda, e não
   * no `onKeyDown` da moldura, para valer também com o foco no próprio diálogo.
   */
  const oferecidas = [destinos.avancar, destinos.reabrirEm, ...destinos.outras].filter((d): d is string => Boolean(d));
  const atalho = useRef({ oferecidas, escolher });
  useEffect(() => {
    atalho.current = { oferecidas, escolher };
  });
  useEffect(() => {
    const tecla = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if ((event.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const etapa = etapaDoAtalho(event.key);
      if (!etapa || !atalho.current.oferecidas.includes(etapa)) return;
      event.preventDefault();
      atalho.current.escolher(etapa);
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, []);

  const adicionarEmail = () => {
    const r = adicionarDestinatario(destinatarios, novoEmail);
    if ('erro' in r) return setErroDoEmail(r.erro);
    setDestinatarios(r.lista);
    setNovoEmail('');
    setErroDoEmail('');
  };

  /** "…" no rótulo: este destino ainda pede alguma coisa antes de gravar. */
  const reticencias = (d: string) => (gravaNoClique(pede(d)) ? '' : '…');
  const marcado = (d: string) => destino === d;
  const ocupado = salvando ? true : undefined;

  /** O primeiro campo que falta recebe o foco quando a confirmação abre. */
  const campoQueFaltaNoLocal = escolhido?.pede.local ? campoDoLocalQueFalta : undefined;
  const focoEm: 'classificacao' | 'local' | 'motivo' | 'confirmar' = !escolhido
    ? 'confirmar'
    : mostrarClassificacao && !classificouAqui
      ? 'classificacao'
      : campoQueFaltaNoLocal
        ? 'local'
        : escolhido.pede.motivo
          ? 'motivo'
          : 'confirmar';
  const mudarLocal = (parcial: Partial<typeof local>) => setLocal(l => ({ ...l, ...parcial }));

  const macrosDisponiveis = catalogoPronto?.macros || [];
  const servicosDoMacro = (catalogoPronto?.servicos || []).filter(s => s.macroServiceId === macro);

  return (
    <Dialogo
      titulo={destinos.reabrindo ? 'Reabrir a OS' : 'Trocar etapa'}
      subtitulo={`${ticket.id} · ${repairMojibake(ticket.subject)}`}
      onFechar={onFechar}
      ocupado={salvando}
      onEnter={destino ? () => void gravar(destino) : undefined}
      focoDeVolta={focoDeVolta}
    >
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-sv-tinta-2">
          Agora em
          <Placa tom={atual === ETAPA.CONCLUIDA ? 'verde' : 'neutra'}>{atual}</Placa>
          {bloqueio && (
            <Placa tom="vermelho" className="max-w-full [overflow-wrap:anywhere]">
              Travada · {bloqueio.motivo}
            </Placa>
          )}
        </div>

        {/* De Nova OS só se sai pelo Triar ou cancelando (F3.5): o servidor recusa o resto. */}
        {atual === ETAPA.NOVA && (
          <p className="text-[13px] text-sv-tinta-2">
            <b className="font-semibold text-sv-tinta">Para aceitar, use o Triar (T).</b> Ele pede equipe, urgência e local de uma vez.
          </p>
        )}

        {/* O destaque: o caminho comum, com o foco. */}
        {destinos.reabrindo ? (
          destinos.reabrirEm && (
            <div className="grid">
              <button
                type="button"
                className={destaquePrincipal}
                aria-pressed={marcado(destinos.reabrirEm)}
                aria-disabled={ocupado}
                aria-keyshortcuts={atalhoDaEtapa(destinos.reabrirEm) ?? undefined}
                onClick={() => escolher(destinos.reabrirEm!)}
              >
                <SetaLongaDireitaIcon size={16} />
                Reabrir em {destinos.reabrirEm}
                {reticencias(destinos.reabrirEm)}
                <Atalho etapa={destinos.reabrirEm} />
              </button>
            </div>
          )
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {destinos.avancar && (
              <button
                type="button"
                data-foco-inicial
                className={destaquePrincipal}
                aria-pressed={marcado(destinos.avancar)}
                aria-disabled={ocupado}
                aria-keyshortcuts={atalhoDaEtapa(destinos.avancar) ?? undefined}
                onClick={() => escolher(destinos.avancar!)}
              >
                {destinos.avancar === ETAPA.CONCLUIDA ? <OkCirculoIcon size={16} /> : <SetaLongaDireitaIcon size={16} />}
                {destinos.avancar === ETAPA.CONCLUIDA ? 'Concluir' : `Avançar · ${destinos.avancar}`}
                {reticencias(destinos.avancar)}
                <Atalho etapa={destinos.avancar} />
              </button>
            )}
            {destinos.concluir && (
              <button
                type="button"
                data-foco-inicial={destinos.avancar ? undefined : true}
                className={destaqueApoio}
                aria-pressed={marcado(ETAPA.CONCLUIDA)}
                aria-disabled={ocupado}
                onClick={() => escolher(ETAPA.CONCLUIDA)}
              >
                <OkCirculoIcon size={16} />
                Concluir{reticencias(ETAPA.CONCLUIDA)}
              </button>
            )}
          </div>
        )}

        {/* O resto: voltar, pular para o meio, cancelar. Menor, de propósito. */}
        {(destinos.outras.length > 0 || destinos.cancelar) && (
          <div className="grid gap-1.5">
            <p className={rotuloDoCampo}>{destinos.reabrindo ? 'Ou reabrir em' : atual === ETAPA.NOVA ? 'Ou' : 'Voltar ou pular para'}</p>
            <div className="flex flex-wrap gap-1.5">
              {destinos.outras.map(d => {
                const volta = tipoDaMudanca(ticket.status, d) === 'volta';
                return (
                  <button
                    key={d}
                    type="button"
                    className={escolha}
                    aria-pressed={marcado(d)}
                    aria-disabled={ocupado}
                    aria-keyshortcuts={atalhoDaEtapa(d) ?? undefined}
                    onClick={() => escolher(d)}
                  >
                    {volta && <SetaEsquerdaIcon size={14} />}
                    {d}
                    {reticencias(d)}
                    <Atalho etapa={d} />
                  </button>
                );
              })}
              {destinos.cancelar && (
                <button
                  type="button"
                  className={`${escolhaPerigo} ml-auto`}
                  aria-pressed={marcado(ETAPA.CANCELADA)}
                  aria-disabled={ocupado}
                  onClick={() => escolher(ETAPA.CANCELADA)}
                >
                  <FecharIcon size={14} />
                  Cancelar OS{reticencias(ETAPA.CANCELADA)}
                </button>
              )}
            </div>
          </div>
        )}

        {/* A data vale para o clique direto também, por isso fica à vista antes da escolha. */}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-sv-tinta-2">
          {mudandoData ? (
            <label className="flex flex-wrap items-center gap-2">
              Entrou na nova etapa em
              <input
                type="date"
                value={data}
                min={minimoDe(limites)}
                max={hoje}
                onChange={event => setData(event.target.value || hoje)}
                className={`${campo} h-8 w-auto tabular-nums`}
              />
            </label>
          ) : (
            <>
              Data da troca: <b className="font-semibold tabular-nums text-sv-tinta">{data === hoje ? 'hoje' : diaParaTela(data)}</b>
              <span aria-hidden="true">·</span>
              <button type="button" className={linkBotao} onClick={() => setMudandoData(true)}>
                mudar
              </button>
            </>
          )}
        </div>

        {destino && escolhido && (
          <div className="grid gap-2.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao p-3">
            <p className="text-[14px]">
              {escolhido.tipo === 'reabre' ? 'Reabrir em ' : 'Para '}
              <b className="font-semibold">{destino}</b>
            </p>

            {mostrarClassificacao && (
              <div className="grid gap-2">
                <p className="text-[13px] text-sv-tinta-2">
                  <b className="font-semibold text-sv-tinta">{bloqueio?.motivo || 'Esta etapa exige o serviço classificado'}.</b>{' '}
                  Classifique aqui e a OS anda na mesma ação.
                </p>
                {catalogo === 'falhou' ? (
                  <p className="flex items-start gap-1.5 text-[13px] text-sv-tinta">
                    <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
                    O catálogo de serviços não carregou. Feche e abra de novo.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1">
                      <span className={rotuloDoCampo}>Macroserviço</span>
                      <select
                        data-foco-da-confirmacao={focoEm === 'classificacao' || undefined}
                        value={macro}
                        onChange={event => {
                          setMacro(event.target.value);
                          setServico('');
                        }}
                        disabled={!catalogoPronto}
                        className={campo}
                      >
                        <option value="">{catalogoPronto ? 'Escolha…' : 'Carregando…'}</option>
                        {macrosDisponiveis.map(m => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="grid gap-1">
                      <span className={rotuloDoCampo}>Serviço</span>
                      <select value={servico} onChange={event => setServico(event.target.value)} disabled={!macro} className={campo}>
                        <option value="">{macro ? 'Escolha…' : 'Escolha o macroserviço antes'}</option>
                        {servicosDoMacro.map(s => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            {escolhido.pede.local && (
              <div className="grid gap-2" data-foco-da-confirmacao={focoEm === 'local' ? campoQueFaltaNoLocal : undefined}>
                <p className="text-[13px] text-sv-tinta-2">
                  <b className="font-semibold text-sv-tinta">Esta OS ainda não tem local.</b> Escolha aqui e ele vai junto com a troca.
                </p>
                <CamposDoLocal
                  ambientes={local.ambientes}
                  onAmbientes={ambientes => mudarLocal({ ambientes })}
                  andar={local.andar}
                  onAndar={andar => mudarLocal({ andar })}
                  palpite={palpite}
                  invalido={{ ambiente: invalido('ambiente'), andar: invalido('andar') }}
                />
                {comOutro && (
                  <div className="grid gap-1" data-campo-do-triar="detalhe">
                    <label htmlFor={idDetalhe} className={rotuloDoCampo}>
                      Detalhe do local{' '}
                      <span className="font-normal">· obrigatório com “Outro” · público: o solicitante e quem acompanha a sede veem</span>
                    </label>
                    <input
                      id={idDetalhe}
                      value={local.detalhe}
                      onChange={event => mudarLocal({ detalhe: event.target.value })}
                      maxLength={MAX_DETALHE}
                      autoComplete="off"
                      aria-required="true"
                      aria-invalid={invalido('detalhe')}
                      placeholder="Ex.: sala 12, bloco B, perto da cantina"
                      className={campo}
                    />
                  </div>
                )}
              </div>
            )}

            {escolhido.pede.motivo && (
              <label className="grid gap-1">
                <span className={rotuloDoCampo}>
                  {PERGUNTA_DO_MOTIVO[escolhido.tipo]} <span className="font-normal">Obrigatório · fica no histórico interno, o solicitante não vê</span>
                </span>
                <input
                  type="text"
                  data-foco-da-confirmacao={focoEm === 'motivo' || undefined}
                  value={motivo}
                  onChange={event => setMotivo(event.target.value)}
                  maxLength={500}
                  required
                  aria-required="true"
                  autoComplete="off"
                  placeholder="Uma linha basta"
                  className={campo}
                />
              </label>
            )}

            {escolhido.pede.aviso && (
              <div className="grid gap-2">
                <label className="flex items-start gap-2 text-[14px]">
                  <input
                    type="checkbox"
                    checked={avisar}
                    onChange={event => setAvisar(event.target.checked)}
                    className="mt-0.5 h-[18px] w-[18px] shrink-0"
                  />
                  <span className="[overflow-wrap:anywhere]">
                    {encerrando
                      ? 'Avisar por e-mail, com o link para avaliar o serviço'
                      : ticket.requesterEmail
                        ? `Avisar quem abriu a OS por e-mail (${ticket.requesterEmail})`
                        : 'Avisar quem abriu a OS por e-mail — esta OS não tem e-mail do solicitante'}
                  </span>
                </label>
                {encerrando && avisoLigado && (
                  <div className="grid gap-1.5">
                    <p className="text-[13px] text-sv-tinta-2">
                      Vai para estes endereços. Se a OS foi aberta pela infra, troque por quem pediu o serviço: vale só para este e-mail.
                    </p>
                    <ul aria-label="Destinatários do aviso" className="flex flex-wrap gap-1">
                      {destinatarios.map(email => (
                        <li
                          key={email}
                          className="inline-flex max-w-full items-center gap-1 rounded-[3px] border-[1.5px] border-sv-regua-forte bg-sv-placa py-px pl-2 pr-0.5 text-[13px]"
                        >
                          <span className="min-w-0 [overflow-wrap:anywhere]">{email}</span>
                          <button
                            type="button"
                            aria-label={`Tirar ${email}`}
                            onClick={() => setDestinatarios(lista => lista.filter(item => item !== email))}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-tinta"
                          >
                            <FecharIcon size={14} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="flex gap-1.5">
                      <input
                        type="email"
                        value={novoEmail}
                        onChange={event => {
                          setNovoEmail(event.target.value);
                          setErroDoEmail('');
                        }}
                        onKeyDown={event => {
                          // O Enter aqui soma o endereço; não confirma a troca.
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            adicionarEmail();
                          }
                        }}
                        placeholder="Adicionar e-mail"
                        aria-label="Adicionar e-mail"
                        className={`${campo} h-8 flex-1`}
                      />
                      <button type="button" className={`${acao} h-8`} onClick={adicionarEmail} disabled={!novoEmail.trim()}>
                        Adicionar
                      </button>
                    </div>
                    {(erroDoEmail || destinatarios.length === 0 || !listaCabeNoAviso(destinatarios)) && (
                      <p className="text-[13px] font-semibold text-sv-vermelho">
                        {erroDoEmail ||
                          (destinatarios.length === 0
                            ? 'Adicione ao menos um e-mail, ou desmarque o aviso.'
                            : `São ${destinatarios.length} endereços; o aviso vai para no máximo ${MAX_DESTINATARIOS}. Tire alguns.`)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {destino === ETAPA.CANCELADA && (
              <p className="text-[13px] text-sv-tinta-2">
                <b className="font-semibold text-sv-tinta">Cancelar não é o mesmo que concluir.</b> Se o serviço foi feito, use
                Concluir: o relatório separa os dois.
              </p>
            )}
          </div>
        )}

      </div>

      {/* O pé gruda no fim do corpo, como no Triar: com classificação e local abertos o corpo
          rola em tela baixa, e o Confirmar e a recusa ficam à vista. Fora da grade (o vão dela
          contaria a região vazia) e sempre montado: região viva que nasce junto com o texto
          não é lida. */}
      <div className={destino ? 'sticky -bottom-4 z-10 -mx-[18px] -mb-4 mt-3 border-t border-sv-regua bg-sv-placa px-[18px] pb-4 pt-3' : undefined}>
        <div role="alert">
          {aviso ? (
            <p className={`${destino ? 'mb-2' : 'mt-3'} flex items-start gap-1.5 text-[14px] text-sv-tinta [overflow-wrap:anywhere]`}>
              <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
              {aviso}
            </p>
          ) : null}
        </div>
        {destino && escolhido && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-foco-da-confirmacao={focoEm === 'confirmar' || undefined}
              className={destino === ETAPA.CANCELADA ? acaoPerigoCheia : acaoPrincipal}
              aria-disabled={ocupado}
              onClick={() => void gravar(destino)}
            >
              {salvando && <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />}
              {rotuloDaConfirmacao(escolhido.tipo, destino)}
            </button>
            <span className="text-[13px] text-sv-tinta-2">Enter confirma</span>
          </div>
        )}
      </div>
      {/* O clique direto não tem botão de confirmar: a espera aparece aqui. */}
      <div aria-live="polite">
        {salvando && !destino ? (
          <p className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-sv-tinta-2">
            <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />
            Trocando a etapa…
          </p>
        ) : null}
      </div>
    </Dialogo>
  );
}
