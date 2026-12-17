import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ETAPA, etapaDe } from '../../../api/_lib/etapas.js';
import { AMBIENTE_OUTRO, MAX_DETALHE, lerDetalhe, palpiteDoLocal } from '../../../api/_lib/localDaOs.js';
import { AlertaCirculoIcon, AtualizarIcon, CarregandoIcon, FecharIcon, OkIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import {
  acao,
  acaoPerigo,
  acaoPerigoCheia,
  acaoPrincipal,
  campo,
  escolha,
  linkBotao,
  rotuloDoCampo,
} from '../../components/sv/denso';
import { hojeEmFortaleza, limitesDaData, minimoDe, problemaNaDataDaEtapa } from '../../components/ui/CampoDataDaEtapa';
import { useApp } from '../../context/AppContext';
import { useAcaoComChave } from '../../hooks/useAcaoComChave';
import { equipeExterna } from '../../hooks/propriedadesDaOs';
import { useCadastrosDaOs } from '../../hooks/usePropriedadesDaOs';
import { useTrocaDeEtapa } from '../../hooks/useTrocaDeEtapa';
import type { Ticket } from '../../types';
import { repairMojibake } from '../../utils/text';
import { opcoesComOAtual } from '../../utils/classificacao';
import { chaveDaEspecialidade } from '../terceiros/especialidades';
import { CamposDoLocal } from './CamposDoLocal';
import { oQueODestinoPede } from './destinosDaEtapa';
import {
  URGENCIAS,
  dadosDoAceite,
  faltaNoTriar,
  fraseDaRecusa,
  fraseDoQueFalta,
  pedacosDoAssunto,
  vaiODetalhe,
  type CampoDoTriar,
  type RascunhoDoTriar,
} from './triagem';

/**
 * TRIAR NA GESTÃO (F3.5, 12/2026): a OS sai de Nova OS aceita (Em análise) ou recusada.
 * Desenho: `gavetaTriar` do protótipo (`.impeccable/prototipo/gestao.html`), como modal, com
 * os 8 ajustes do `operacao` aceitos pelo dono (devlog 10/12, "Triar passado pelo operacao").
 *
 * Campos na ordem do custo: o ASSUNTO no topo com o que o palpite casou marcado, Ambiente,
 * Andar, Detalhe, Equipe e Urgência (obrigatórias), Responsável (só mostra), Classificação
 * (opcional), Terceiros (só equipe de terceiros) e Avisar (desligado).
 *
 * Aceitar é a ação `aceitar` do servidor (chave `aceite-<uuid>`, `useAcaoComChave`); Recusar
 * é o cancelamento com motivo que já existe (`useTrocaDeEtapa`). O servidor confere TUDO de
 * novo: esta tela só evita a viagem quando falta algo.
 *
 * ⚠️ O ASSUNTO VEM DE E-MAIL EXTERNO e é desenhado como texto (`pedacosDoAssunto`), nunca
 * como HTML. Um assunto `<img src=x onerror=…>` aparece escrito, não executa.
 */

const radioEscolha = `${escolha} cursor-pointer has-checked:bg-sv-amarelo has-checked:text-sv-sobre-amarelo has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sv-azul`;
const DATA = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const diaParaTela = (dia: string) => DATA.format(new Date(`${dia}T00:00:00Z`));
const ativo = (item: object) => (item as { active?: boolean }).active !== false;

export function ModalTriar({
  ticketId,
  sede,
  onFechar,
  onAceita,
  onRecusada,
  focoDeVolta,
}: {
  ticketId: string;
  /** A sede como a lista a mostra (sigla do catálogo). */
  sede: string;
  onFechar: () => void;
  /** Aceitou: a frase do que aconteceu, para a faixa da Gestão. */
  onAceita: (frase: string) => void;
  onRecusada: (frase: string) => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const { tickets } = useApp();
  // A OS VIVA: se outra pessoa triar com o modal aberto, ele mostra e trava o Aceitar.
  const ticket = tickets.find(item => item.id === ticketId);
  if (!ticket) return null;
  return (
    <Triar ticket={ticket} sede={sede} onFechar={onFechar} onAceita={onAceita} onRecusada={onRecusada} focoDeVolta={focoDeVolta} />
  );
}

function Triar({
  ticket,
  sede,
  onFechar,
  onAceita,
  onRecusada,
  focoDeVolta,
}: {
  ticket: Ticket;
  sede: string;
  onFechar: () => void;
  onAceita: (frase: string) => void;
  onRecusada: (frase: string) => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const { currentUser } = useApp();
  const aceitar = useAcaoComChave('aceitar', 'aceite');
  const trocarEtapa = useTrocaDeEtapa();
  const cadastros = useCadastrosDaOs();
  const { diretorio, catalogo } = cadastros;

  const assunto = repairMojibake(ticket.subject || '');
  // O palpite é do assunto da ABERTURA do modal: o formulário nasce dele e não muda sozinho.
  const [palpite] = useState(() => palpiteDoLocal(assunto));
  const pedacos = useMemo(() => pedacosDoAssunto(assunto, palpite.trechos), [assunto, palpite.trechos]);

  // O detalhe que a OS já tinha: intocado, ele não vai no aceite (`vaiODetalhe`).
  const [detalheInicial] = useState(() => ticket.location || '');
  const [classificacaoInicial] = useState(() => ({ macroServiceId: ticket.macroServiceId || '', serviceCatalogId: ticket.serviceCatalogId || '' }));
  const [r, setR] = useState<RascunhoDoTriar>(() => ({
    ambientes: palpite.ambientes.slice(0, 5),
    andar: palpite.andar || '',
    detalhe: ticket.location || '',
    equipe: '',
    urgencia: '',
    terceiros: [],
    macroServiceId: ticket.macroServiceId || '',
    serviceCatalogId: ticket.serviceCatalogId || '',
    avisar: false,
  }));
  const mudar = (parcial: Partial<RascunhoDoTriar>) => setR(atual => ({ ...atual, ...parcial }));

  const [data, setData] = useState(hojeEmFortaleza);
  const [mudandoData, setMudandoData] = useState(false);
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [invalidos, setInvalidos] = useState<Set<CampoDoTriar>>(() => new Set());
  // A trava do duplo clique: o estado só muda no próximo render. A chave do servidor
  // seguraria a 2ª gravação; esta evita o 2º pedido.
  const emCurso = useRef(false);
  const corpoRef = useRef<HTMLDivElement>(null);
  const idDetalhe = useId();
  const idMotivo = useId();

  // A equipe que a OS já tem (rara na Nova OS) e os terceiros ativos dela vêm escolhidos
  // quando o cadastro chega: aceitar não pode desligar o terceiro que já estava ligado.
  const montouDoCadastro = useRef(false);
  useEffect(() => {
    if (!diretorio.carregado || montouDoCadastro.current) return;
    montouDoCadastro.current = true;
    const equipe = diretorio.equipes.find(team => team.name === ticket.assignedTeam);
    if (!equipe) return;
    const terceiros =
      equipe.type === 'external'
        ? diretorio.ativos.filter(vendor => (ticket.vendorIds || []).includes(vendor.id)).map(vendor => vendor.id)
        : [];
    setR(atual => (atual.equipe ? atual : { ...atual, equipe: equipe.name, terceiros }));
  }, [diretorio, ticket.assignedTeam, ticket.vendorIds]);

  const externa = diretorio.carregado && equipeExterna(r.equipe, diretorio.equipes);
  const aindaNova = etapaDe(ticket.status) === ETAPA.NOVA;
  const limites = limitesDaData(ticket);
  const hoje = hojeEmFortaleza();
  const recusaAvisa = oQueODestinoPede(ticket, ETAPA.CANCELADA, { classificacaoValida: true }).aviso;
  const carregandoDiretorio = cadastros.estadoDoDiretorio === 'carregando';

  const focarCampo = (campoQueFalta: CampoDoTriar) => {
    const alvo =
      campoQueFalta === 'detalhe'
        ? document.getElementById(idDetalhe)
        : corpoRef.current?.querySelector<HTMLElement>(
            `[data-campo-do-triar="${campoQueFalta}"] button, [data-campo-do-triar="${campoQueFalta}"] input, [data-campo-do-triar="${campoQueFalta}"] select`
          );
    alvo?.focus();
  };

  const mandarAceite = async () => {
    if (emCurso.current || !aindaNova) return;
    if (carregandoDiretorio) return setErro('Espere as equipes carregarem.');
    const falta = faltaNoTriar(r);
    setInvalidos(new Set(falta.map(f => f.campo)));
    if (falta.length > 0) {
      setErro(fraseDoQueFalta(falta));
      focarCampo(falta[0].campo);
      return;
    }
    // A regra do servidor para o detalhe (uma linha, sem controle), dita antes da viagem — só
    // quando ele vai: o detalhe antigo intocado não trava o Triar.
    const detalheLido = vaiODetalhe(r, detalheInicial) ? lerDetalhe(r.detalhe) : { detalhe: null };
    if ('erro' in detalheLido) {
      setInvalidos(new Set(['detalhe']));
      setErro(detalheLido.erro);
      return focarCampo('detalhe');
    }
    const problemaNaData = problemaNaDataDaEtapa(data, limites);
    if (problemaNaData) {
      setMudandoData(true);
      return setErro(problemaNaData);
    }
    emCurso.current = true;
    setSalvando(true);
    setErro('');
    try {
      const resultado = await aceitar(ticket.id, dadosDoAceite(r, { equipeExterna: externa, data: data === hoje ? undefined : data, detalheInicial, classificacaoInicial }));
      if (resultado.ok === false) {
        setErro(fraseDaRecusa(resultado));
        return;
      }
      const semEmail = resultado.avisoDeEtapa && 'semDestinatario' in resultado.avisoDeEtapa;
      onAceita(
        `${ticket.id} aceita: Em análise.${r.avisar ? (semEmail ? ' A OS não tem e-mail do solicitante: nenhum aviso saiu.' : ' Aviso ao solicitante na fila.') : ''}`
      );
      onFechar();
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  };

  const mandarRecusa = async () => {
    if (emCurso.current || !aindaNova) return;
    if (!motivo.trim()) {
      setErro('Diga o motivo da recusa: ele fica no histórico interno.');
      document.getElementById(idMotivo)?.focus();
      return;
    }
    const problemaNaData = problemaNaDataDaEtapa(data, limites);
    if (problemaNaData) {
      setMudandoData(true);
      return setErro(problemaNaData);
    }
    emCurso.current = true;
    setSalvando(true);
    setErro('');
    try {
      const resultado = await trocarEtapa(ticket, {
        etapa: ETAPA.CANCELADA,
        motivo: motivo.trim(),
        data,
        // Só `false` cala (o servidor avisa por padrão); onde o aviso não chega, cala sempre.
        ...(recusaAvisa && r.avisar ? {} : { avisar: false }),
      });
      if (resultado.ok === false) {
        setErro(resultado.incerto ? resultado.mensagem : `A OS não foi recusada: ${resultado.mensagem} Seu texto foi mantido.`);
        return;
      }
      onRecusada(`${ticket.id} recusada: Cancelada.`);
      onFechar();
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  };

  const abrirRecusa = () => {
    if (salvando) return;
    setRecusando(true);
    setErro('');
    requestAnimationFrame(() => document.getElementById(idMotivo)?.focus());
  };

  // ── Opções ──────────────────────────────────────────────────────────────────────
  // A classificação que a OS já tem aparece mesmo fora do catálogo (desativada), como no Editar OS:
  // sem isto o seletor mostrava "Classificar depois" numa OS classificada.
  const macros = opcoesComOAtual(catalogo.macroServices.filter(ativo), { id: ticket.macroServiceId, name: ticket.macroServiceName });
  const servicos = opcoesComOAtual(
    catalogo.servicos.filter(s => ativo(s) && s.macroServiceId === r.macroServiceId),
    r.macroServiceId === (ticket.macroServiceId || '') ? { id: ticket.serviceCatalogId, name: ticket.serviceCatalogName } : {}
  );
  const terceirosFiltrados = useMemo(() => {
    const termo = chaveDaEspecialidade(busca);
    if (!termo) return diretorio.ativos;
    return diretorio.ativos.filter(
      v => chaveDaEspecialidade(v.name).includes(termo) || (v.tags || []).some(tag => chaveDaEspecialidade(tag).includes(termo))
    );
  }, [busca, diretorio.ativos]);
  const alternarTerceiro = (id: string) =>
    setR(atual => ({ ...atual, terceiros: atual.terceiros.includes(id) ? atual.terceiros.filter(t => t !== id) : [...atual.terceiros, id] }));
  const invalido = (c: CampoDoTriar) => invalidos.has(c) || undefined;
  const ocupado = salvando ? true : undefined;
  const requester = repairMojibake(ticket.requester || '');

  return (
    <Dialogo
      titulo={`Triar ${ticket.id}`}
      subtitulo={[sede, requester && `aberta por ${requester}`].filter(Boolean).join(' · ') || undefined}
      onFechar={onFechar}
      ocupado={salvando}
      onEnter={() => void (recusando ? mandarRecusa() : mandarAceite())}
      focoDeVolta={focoDeVolta}
      largura="w-[min(720px,calc(100vw-32px))]"
    >
      <div ref={corpoRef} className="grid gap-3">
        {/* O assunto, com o que o palpite casou marcado: é por ele que a pessoa confere o chip. */}
        <p className="text-[16px] font-semibold leading-snug [overflow-wrap:anywhere]" data-assunto-do-triar>
          {pedacos.length === 0
            ? 'Sem assunto'
            : pedacos.map((p, i) =>
                p.casou ? (
                  <mark key={i} className="rounded-[2px] bg-sv-amarelo px-0.5 text-sv-sobre-amarelo">
                    {p.texto}
                  </mark>
                ) : (
                  <span key={i}>{p.texto}</span>
                )
              )}
        </p>

        {!aindaNova && (
          <p role="status" className="flex items-start gap-1.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 py-2 text-[13px]">
            <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
            Esta OS saiu de Nova OS (agora em {etapaDe(ticket.status)}): outra pessoa já triou. Feche e confira.
          </p>
        )}

        <CamposDoLocal
          ambientes={r.ambientes}
          onAmbientes={ambientes => {
            mudar({ ambientes });
            setInvalidos(atual => (atual.has('ambiente') ? new Set([...atual].filter(c => c !== 'ambiente')) : atual));
          }}
          andar={r.andar}
          onAndar={andar => {
            mudar({ andar });
            setInvalidos(atual => (atual.has('andar') ? new Set([...atual].filter(c => c !== 'andar')) : atual));
          }}
          palpite={palpite}
          invalido={{ ambiente: invalido('ambiente'), andar: invalido('andar') }}
          focoInicial
        />

        <div className="grid gap-1">
          <label htmlFor={idDetalhe} className={rotuloDoCampo}>
            Detalhe do local{' '}
            <span className="font-normal">
              · {r.ambientes.includes(AMBIENTE_OUTRO) ? 'obrigatório com “Outro”' : 'opcional'} · público: o solicitante e quem acompanha a sede veem
            </span>
          </label>
          <input
            id={idDetalhe}
            value={r.detalhe}
            onChange={event => mudar({ detalhe: event.target.value })}
            maxLength={MAX_DETALHE}
            autoComplete="off"
            aria-invalid={invalido('detalhe')}
            aria-required={r.ambientes.includes(AMBIENTE_OUTRO) || undefined}
            placeholder="Ex.: sala 12, bloco B, perto da cantina"
            className={campo}
          />
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <fieldset className="grid gap-1.5" aria-invalid={invalido('equipe')} data-campo-do-triar="equipe">
            <legend className={`${rotuloDoCampo} mb-1`}>Equipe</legend>
            {cadastros.estadoDoDiretorio === 'falhou' ? (
              <p className="flex flex-wrap items-start gap-x-2 text-[13px]">
                <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
                As equipes não carregaram.
                <button type="button" className={`${linkBotao} gap-1`} onClick={cadastros.tentarDeNovo}>
                  <AtualizarIcon size={14} />
                  tentar de novo
                </button>
              </p>
            ) : carregandoDiretorio ? (
              <p role="status" className="inline-flex items-center gap-1.5 text-[13px] text-sv-tinta-2">
                <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />
                Carregando as equipes…
              </p>
            ) : diretorio.equipes.length === 0 ? (
              <p className="text-[13px] text-sv-tinta-2">Nenhuma equipe ativa no cadastro.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {diretorio.equipes.map(team => (
                  <label key={team.id} className={radioEscolha}>
                    <input
                      type="radio"
                      name={`equipe-${ticket.id}`}
                      value={team.name}
                      checked={r.equipe === team.name}
                      onChange={() => {
                        // Trocar a equipe limpa os terceiros: eram da equipe anterior.
                        setR(atual => ({ ...atual, equipe: team.name, terceiros: atual.equipe === team.name ? atual.terceiros : [] }));
                        setInvalidos(atual => new Set([...atual].filter(c => c !== 'equipe')));
                      }}
                      className="sr-only"
                    />
                    {team.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <fieldset className="grid content-start gap-1.5" aria-invalid={invalido('urgencia')} data-campo-do-triar="urgencia">
            <legend className={`${rotuloDoCampo} mb-1`}>Urgência</legend>
            <div className="flex flex-wrap gap-1.5">
              {URGENCIAS.map(valor => (
                <label key={valor} className={radioEscolha}>
                  <input
                    type="radio"
                    name={`urgencia-triar-${ticket.id}`}
                    value={valor}
                    checked={r.urgencia === valor}
                    onChange={() => {
                      mudar({ urgencia: valor });
                      setInvalidos(atual => new Set([...atual].filter(c => c !== 'urgencia')));
                    }}
                    className="sr-only"
                  />
                  {valor}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {externa && (
          <fieldset className="grid gap-1.5">
            <legend className={`${rotuloDoCampo} mb-1`}>
              Terceiros <span className="font-normal">· opcional</span>
            </legend>
            <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
              {r.terceiros.length === 0 ? (
                <span className="text-[13px] text-sv-tinta-2">Nenhum escolhido.</span>
              ) : (
                diretorio.ativos
                  .filter(v => r.terceiros.includes(v.id))
                  .map(v => (
                    <span
                      key={v.id}
                      className="inline-flex min-h-7 items-center gap-1 rounded-[3px] border-2 border-sv-regua-forte bg-sv-amarelo py-0 pl-2 pr-0.5 text-[13px] font-semibold text-sv-sobre-amarelo [overflow-wrap:anywhere]"
                    >
                      {v.name}
                      <button
                        type="button"
                        onClick={() => alternarTerceiro(v.id)}
                        aria-label={`Tirar ${v.name}`}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] hover:bg-black/10"
                      >
                        <FecharIcon size={14} />
                      </button>
                    </span>
                  ))
              )}
            </div>
            <input
              type="search"
              value={busca}
              onChange={event => setBusca(event.target.value)}
              onKeyDown={event => {
                // Enter escolhe o primeiro da lista; não aceita a OS.
                if (event.key !== 'Enter') return;
                event.preventDefault();
                const primeiro = terceirosFiltrados.find(v => !r.terceiros.includes(v.id));
                if (primeiro) {
                  alternarTerceiro(primeiro.id);
                  setBusca('');
                }
              }}
              aria-label="Procurar terceiro por nome ou especialidade"
              placeholder="Procurar terceiro (nome ou especialidade)"
              autoComplete="off"
              className={`${campo} h-8`}
            />
            <ul aria-label="Terceiros do cadastro" className="max-h-28 overflow-y-auto border-2 border-sv-regua bg-sv-placa">
              {terceirosFiltrados.length === 0 ? (
                <li className="px-2 py-1.5 text-[13px] text-sv-tinta-2">
                  {diretorio.ativos.length === 0 ? 'Nenhum terceiro ativo no cadastro.' : 'Nenhum terceiro com esse nome ou especialidade.'}
                </li>
              ) : (
                terceirosFiltrados.map(v => {
                  const escolhido = r.terceiros.includes(v.id);
                  return (
                    <li key={v.id}>
                      <button
                        type="button"
                        aria-pressed={escolhido}
                        onClick={() => alternarTerceiro(v.id)}
                        className="flex min-h-7 w-full items-center gap-2 px-2 py-0.5 text-left text-[14px] hover:bg-sv-chao aria-pressed:font-semibold"
                      >
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center border-2 border-sv-regua-forte">
                          {escolhido && <OkIcon size={12} />}
                        </span>
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{v.name}</span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </fieldset>
        )}

        <div className="grid gap-2 md:grid-cols-2">
          <label className="grid gap-1">
            <span className={rotuloDoCampo}>
              Macroserviço <span className="font-normal">· opcional, para a OS não travar depois</span>
            </span>
            <select
              value={r.macroServiceId}
              onChange={event => mudar({ macroServiceId: event.target.value, serviceCatalogId: '' })}
              disabled={cadastros.estadoDoCatalogo !== 'pronto'}
              className={`${campo} disabled:opacity-60`}
            >
              <option value="">{cadastros.estadoDoCatalogo === 'falhou' ? 'O catálogo não carregou' : 'Classificar depois'}</option>
              {macros.map(m => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className={rotuloDoCampo}>Serviço</span>
            <select
              value={r.serviceCatalogId}
              onChange={event => mudar({ serviceCatalogId: event.target.value })}
              disabled={!r.macroServiceId}
              className={`${campo} disabled:opacity-60`}
            >
              <option value="">{r.macroServiceId ? 'Escolha…' : 'Escolha o macroserviço antes'}</option>
              {servicos.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <Linha rotulo="Responsável">
          {ticket.responsible?.email
            ? `fica com ${ticket.responsible.name || ticket.responsible.email}`
            : `você (${currentUser?.name || currentUser?.email || 'quem aceita'}), ao aceitar`}
        </Linha>

        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-sv-tinta-2">
          {mudandoData ? (
            <label className="flex flex-wrap items-center gap-2">
              Data da triagem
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
              Data da triagem: <b className="font-semibold tabular-nums text-sv-tinta">{data === hoje ? 'hoje' : diaParaTela(data)}</b>
              <span aria-hidden="true">·</span>
              <button type="button" className={linkBotao} onClick={() => setMudandoData(true)}>
                mudar
              </button>
            </>
          )}
        </div>

        <label className="flex min-h-6 items-start gap-2 text-[14px]">
          <input
            type="checkbox"
            checked={r.avisar}
            onChange={event => mudar({ avisar: event.target.checked })}
            className="mt-0.5 h-[18px] w-[18px] shrink-0"
          />
          <span className="[overflow-wrap:anywhere]">
            Avisar o solicitante por e-mail
            {ticket.requesterEmail ? ` (${ticket.requesterEmail})` : ' — esta OS não tem e-mail do solicitante'}
          </span>
        </label>

        {recusando && (
          <div className="grid gap-2 rounded-[3px] border-2 border-sv-vermelho bg-sv-chao p-3">
            <label htmlFor={idMotivo} className={rotuloDoCampo}>
              Motivo da recusa <span className="font-normal">· obrigatório · fica no histórico interno, o solicitante não vê</span>
            </label>
            <input
              id={idMotivo}
              value={motivo}
              onChange={event => setMotivo(event.target.value)}
              maxLength={500}
              autoComplete="off"
              aria-required="true"
              placeholder="Uma linha basta"
              className={campo}
            />
            <p className="text-[13px] text-sv-tinta-2">Recusar não pede ambiente nem andar. A OS vai para Cancelada.</p>
          </div>
        )}
      </div>

      {/* O pé gruda no fim do corpo: com terceiros abertos o corpo rola, e os botões ficam à vista. */}
      <div className="sticky bottom-0 z-10 -mx-[18px] -mb-4 mt-4 border-t border-sv-regua bg-sv-placa px-[18px] pb-4 pt-3">
        <div role="alert">
          {erro ? (
            <p className="mb-2 flex items-start gap-1.5 text-[14px] text-sv-tinta [overflow-wrap:anywhere]">
              <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
              {erro}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {recusando ? (
            <>
              <button type="button" className={acaoPerigoCheia} aria-disabled={ocupado || !aindaNova || undefined} onClick={() => void mandarRecusa()}>
                {salvando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <FecharIcon size={16} />}
                {salvando ? 'Recusando…' : 'Recusar a OS'}
              </button>
              <button
                type="button"
                className={acao}
                aria-disabled={ocupado}
                onClick={() => {
                  if (salvando) return;
                  setRecusando(false);
                  setErro('');
                }}
              >
                Voltar ao aceite
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`${acaoPrincipal} aria-disabled:cursor-wait aria-disabled:opacity-60`}
                aria-disabled={ocupado || !aindaNova || carregandoDiretorio || undefined}
                onClick={() => void mandarAceite()}
              >
                {salvando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
                {salvando ? 'Aceitando…' : 'Aceitar · Em análise'}
              </button>
              <button type="button" className={acaoPerigo} aria-disabled={ocupado || !aindaNova || undefined} onClick={abrirRecusa}>
                Recusar…
              </button>
            </>
          )}
          <span className="ml-auto text-[13px] text-sv-tinta-2 max-md:hidden">
            {recusando ? 'Enter recusa' : 'Enter aceita'} · Esc fecha sem gravar
          </span>
        </div>
      </div>
    </Dialogo>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <p className="text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">
      <span className="font-semibold">{rotulo}:</span> {children}
    </p>
  );
}
