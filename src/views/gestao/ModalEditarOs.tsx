import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ETAPA, etapaDe } from '../../../api/_lib/etapas.js';
import { AMBIENTE_OUTRO, palpiteDoLocal } from '../../../api/_lib/localDaOs.js';
import { AdicionarIcon, AlertaCirculoIcon, AtualizarIcon, CarregandoIcon, FecharIcon, OkIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPrincipal, botaoIcone, campo, escolha, linkBotao, rotuloDoCampo } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useAcaoComChave } from '../../hooks/useAcaoComChave';
import {
  AVISO_NADA_MEXIDO,
  avisoDoExistente,
  emailsDoTerceiro,
  equipeExterna,
  servicosDoMacro,
  terceirosEscolhidos,
} from '../../hooks/propriedadesDaOs';
import { useCadastrosDaOs, usePropriedadesDaOs } from '../../hooks/usePropriedadesDaOs';
import { ApiError } from '../../services/apiClient';
import type { Ticket } from '../../types';
import { mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';
import { opcoesComOAtual } from '../../utils/classificacao';
import { chaveDaEspecialidade } from '../terceiros/especialidades';
import { FormularioDoTerceiro, type RascunhoDoTerceiro } from '../terceiros/FormularioDoTerceiro';
import { CamposDoLocal } from './CamposDoLocal';
import { andarEfetivo, fraseDaRecusa } from './triagem';

/**
 * "EDITAR OS" NA GESTÃO NOVA (F3.4, 12/2026): o painel de propriedades da Caixa, como modal
 * (regra do dono: o que crescia na tela vira modal). Mesmos campos e MESMA gravação: as
 * regras são de `hooks/propriedadesDaOs`, que a Caixa também usa até sair (F3.12). Grava
 * só o que a pessoa mexeu, nada de terceiro sem o diretório, e a entrada "Painel da OS
 * atualizado: …" no histórico.
 *
 * Sem sair da OS: criar macroserviço ou serviço (já sai escolhido) e cadastrar terceiro e
 * especialidade (o terceiro sai escolhido; nome que já existe escolhe o existente).
 *
 * Os cadastros (diretório, catálogo, especialidades) são lidos AO ABRIR. Enquanto o
 * diretório não chega, salvar espera; se ele falhar, salvar recusa e diz por quê.
 *
 * Esc fecha sem perguntar, como os outros modais da Gestão (nada é gravado sem o Salvar).
 */
const URGENCIAS = ['Urgente', 'Alta', 'Trivial'] as const;

/** O título de cada bloco. O "Onde" tem Ambiente e Andar desde a F3.5. */
const tituloDoBloco = 'mb-1.5 text-[14px] font-semibold text-sv-tinta';

function Campo({ rotulo, dica, children }: { rotulo: string; dica?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className={rotuloDoCampo}>
        {rotulo}
      </label>
      {children(id)}
      {dica}
    </div>
  );
}

export function ModalEditarOs({
  ticketId,
  onFechar,
  onSalvo,
  focoDeVolta,
  focoNaClassificacao = false,
}: {
  ticketId: string;
  onFechar: () => void;
  onSalvo: (id: string) => void;
  focoDeVolta?: () => HTMLElement | null;
  /** Aberto pela faixa "Travada": o foco nasce no campo da classificação que falta. */
  focoNaClassificacao?: boolean;
}) {
  const { tickets } = useApp();
  const ticket = tickets.find(item => item.id === ticketId);
  if (!ticket) return null;
  return (
    <EditarOs ticket={ticket} onFechar={onFechar} onSalvo={onSalvo} focoDeVolta={focoDeVolta} focoNaClassificacao={focoNaClassificacao} />
  );
}

type Criando = 'macroServices' | 'serviceCatalog' | null;

function EditarOs({
  ticket,
  onFechar,
  onSalvo,
  focoDeVolta,
  focoNaClassificacao,
}: {
  ticket: Ticket;
  onFechar: () => void;
  onSalvo: (id: string) => void;
  focoDeVolta?: () => HTMLElement | null;
  focoNaClassificacao: boolean;
}) {
  const cadastros = useCadastrosDaOs();
  const { diretorio, catalogo } = cadastros;
  const propriedades = usePropriedadesDaOs(ticket, diretorio, catalogo);
  const { rascunho, mudar } = propriedades;

  const [vista, setVista] = useState<'os' | 'terceiro'>('os');
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState('');
  const [criando, setCriando] = useState<Criando>(null);
  const [nomeNovo, setNomeNovo] = useState('');
  const [busca, setBusca] = useState('');
  const [cadastrando, setCadastrando] = useState(false);
  const [erroDoCadastro, setErroDoCadastro] = useState<{ campo: 'nome' | 'geral'; texto: string } | null>(null);

  const idBusca = useId();
  const botaoCadastrarRef = useRef<HTMLButtonElement>(null);
  const selectMacroRef = useRef<HTMLSelectElement>(null);
  const selectServicoRef = useRef<HTMLSelectElement>(null);

  const carregandoDiretorio = cadastros.estadoDoDiretorio === 'carregando';
  const algoFalhou = [cadastros.estadoDoDiretorio, cadastros.estadoDoCatalogo, cadastros.estadoDasEspecialidades].includes('falhou');
  const externa = diretorio.carregado && equipeExterna(rascunho.equipe, diretorio.equipes);
  const escolhidos = terceirosEscolhidos(rascunho, diretorio.ativos);

  // ── Ambiente e andar (F3.5, A10) ────────────────────────────────────────────────
  // Só na OS aceita e aberta, e pela ação `corrigir-local` (fora do PATCH): em Nova OS o local é
  // do Triar. A OS antiga, sem a escolha, mostra o palpite do assunto só como sugestão.
  const corrigirLocal = useAcaoComChave('corrigir-local', 'local');
  const localEditavel = ![ETAPA.NOVA, ETAPA.CONCLUIDA, ETAPA.CANCELADA].includes(etapaDe(ticket.status));
  const [localBase] = useState(() => ({ ambientes: ticket.ambientes || [], andar: ticket.andar || '' }));
  const [ambientes, setAmbientes] = useState<string[]>(localBase.ambientes);
  const [andar, setAndar] = useState(localBase.andar);
  const [palpite] = useState(() => {
    if (localBase.ambientes.length > 0) return { ambientes: [], sugeridos: [] };
    const doAssunto = palpiteDoLocal(repairMojibake(ticket.subject || ''));
    return { ambientes: [], sugeridos: [...doAssunto.ambientes, ...doAssunto.sugeridos] };
  });
  // "Não se aplica" é automático: com um ambiente que tem andar, ele deixa de valer e falta escolher.
  const andarFinal = andarEfetivo(ambientes, andar === 'nao-se-aplica' ? '' : andar);
  const mexeuNoLocal =
    localEditavel &&
    (ambientes.length !== localBase.ambientes.length ||
      ambientes.some(id => !localBase.ambientes.includes(id)) ||
      andarFinal !== localBase.andar);
  const [salvandoLocal, setSalvandoLocal] = useState(false);
  const localEmCurso = useRef(false);

  // ── Salvar ──────────────────────────────────────────────────────────────────────
  const salvar = async () => {
    if (propriedades.salvando || localEmCurso.current) return;
    if (carregandoDiretorio) {
      setErro('Espere as equipes e os terceiros carregarem para salvar.');
      return;
    }
    setErro('');
    setFeito('');
    if (mexeuNoLocal) {
      await salvarComLocal();
      return;
    }
    const resultado = await propriedades.salvar();
    if (resultado.ok === false) {
      // Vazio = já havia um salvamento no ar (duplo clique): a frase é a dele.
      if (resultado.motivo) setErro(resultado.motivo);
      return;
    }
    onSalvo(ticket.id);
    onFechar();
  };

  /**
   * Com ambiente/andar mexidos: confere, grava o local pela ação `corrigir-local` e, se a
   * pessoa mexeu em mais coisa, o resto pelo PATCH de sempre. ⚠️ O local VAI PRIMEIRO: se ele
   * for recusado, nada foi gravado; se o PATCH falhar depois, a frase diz o que já ficou.
   */
  const salvarComLocal = async () => {
    if (ambientes.length === 0) return setErro('Escolha ao menos um ambiente.');
    if (!andarFinal) return setErro('Escolha o andar (ou “Não informado”).');
    const comOutro = ambientes.includes(AMBIENTE_OUTRO);
    if (comOutro && !rascunho.detalhe.trim()) return setErro('Com “Outro”, diga no detalhe do local onde é.');
    const plano = propriedades.planejar();
    if (plano.ok === false && plano.motivo !== AVISO_NADA_MEXIDO) return setErro(plano.motivo);
    localEmCurso.current = true;
    setSalvandoLocal(true);
    try {
      // O detalhe só vai junto quando o servidor o exige ("Outro"); fora disso ele segue pelo PATCH.
      const r = await corrigirLocal(ticket.id, { ambientes, andar: andarFinal, ...(comOutro ? { detalhe: rascunho.detalhe.trim() } : {}) });
      if (r.ok === false) {
        setErro(r.incerto ? fraseDaRecusa(r) : `O local não mudou: ${fraseDaRecusa(r)}`);
        return;
      }
    } finally {
      localEmCurso.current = false;
      setSalvandoLocal(false);
    }
    if (plano.ok) {
      const resultado = await propriedades.salvar();
      if (resultado.ok === false) {
        if (resultado.motivo) setErro(`Ambiente e andar foram gravados; o resto não: ${resultado.motivo}`);
        return;
      }
    }
    onSalvo(ticket.id);
    onFechar();
  };

  // ── Catálogo ────────────────────────────────────────────────────────────────────
  const abrirCriacao = (entidade: Criando) => {
    setCriando(entidade);
    setNomeNovo('');
    setErro('');
  };
  const criarNoCatalogo = async () => {
    if (!criando || !nomeNovo.trim()) return;
    const entidade = criando;
    const resultado = await propriedades.criarNoCatalogo(entidade, nomeNovo);
    if (resultado.ok === false) {
      if (resultado.motivo) setErro(resultado.motivo);
      return;
    }
    cadastros.guardarCatalogo(resultado.catalogo);
    setCriando(null);
    setFeito(`${entidade === 'macroServices' ? 'Macroserviço' : 'Serviço'} “${nomeNovo.trim()}” criado e escolhido. Falta salvar a OS.`);
    requestAnimationFrame(() => (entidade === 'macroServices' ? selectMacroRef : selectServicoRef).current?.focus());
  };

  // ── Terceiros ───────────────────────────────────────────────────────────────────
  const resultados = useMemo(() => {
    const termo = chaveDaEspecialidade(busca);
    if (!termo) return diretorio.ativos;
    return diretorio.ativos.filter(
      vendor => chaveDaEspecialidade(vendor.name).includes(termo) || (vendor.tags || []).some(tag => chaveDaEspecialidade(tag).includes(termo))
    );
  }, [busca, diretorio.ativos]);
  const alternarTerceiro = (id: string) =>
    mudar(r => ({ ...r, terceiros: r.terceiros.includes(id) ? r.terceiros.filter(item => item !== id) : [...r.terceiros, id] }));

  const voltarParaOs = () => {
    setVista('os');
    setErroDoCadastro(null);
  };
  // Voltar do cadastro leva o foco ao "Cadastrar terceiro" (ou ao que o substituir).
  const vistaAnterior = useRef(vista);
  useEffect(() => {
    if (vistaAnterior.current === 'terceiro' && vista === 'os') botaoCadastrarRef.current?.focus();
    vistaAnterior.current = vista;
  }, [vista]);

  const cadastrar = async (dados: RascunhoDoTerceiro) => {
    if (cadastrando) return;
    if (cadastros.estadoDasEspecialidades !== 'pronto') {
      setErroDoCadastro({ campo: 'geral', texto: 'As especialidades não carregaram. Tente de novo antes de cadastrar.' });
      return;
    }
    setCadastrando(true);
    setErroDoCadastro(null);
    try {
      const resultado = await propriedades.cadastrarTerceiro(dados);
      if (resultado.tipo === 'erro') {
        const texto = mensagemDeErro(resultado.erro, 'Falha ao cadastrar o terceiro.');
        const status = resultado.erro instanceof ApiError ? resultado.erro.status : 0;
        setErroDoCadastro({ campo: status === 409 || (status === 400 && /nome/i.test(texto)) ? 'nome' : 'geral', texto });
        return;
      }
      cadastros.guardarTerceiro(resultado);
      setBusca('');
      setFeito(
        resultado.tipo === 'novo'
          ? `${resultado.terceiro.name} cadastrado e escolhido. Falta salvar a OS.`
          : `${avisoDoExistente(resultado.terceiro)} Falta salvar a OS.`
      );
      voltarParaOs();
    } finally {
      setCadastrando(false);
    }
  };

  // ── Opções ──────────────────────────────────────────────────────────────────────
  const equipes = diretorio.equipes.some(team => team.name === rascunho.equipe) || !rascunho.equipe
    ? diretorio.equipes
    : [...diretorio.equipes, { id: '__atual__', name: rascunho.equipe, type: 'internal' as const }];
  const macros = opcoesComOAtual(catalogo.macroServices, { id: ticket.macroServiceId, name: ticket.macroServiceName });
  const servicos = opcoesComOAtual(
    servicosDoMacro(catalogo.servicos, rascunho.macroServiceId),
    // O serviço gravado só aparece sob o macroserviço dele.
    rascunho.macroServiceId === (ticket.macroServiceId || '') ? { id: ticket.serviceCatalogId, name: ticket.serviceCatalogName } : {}
  );

  const ocupado = propriedades.salvando || cadastrando || salvandoLocal;
  /*
   * Onde o foco nasce (`data-foco-inicial`, lido pelo `Dialogo` só ao abrir): no Local, ou,
   * vindo da faixa "Travada", no que falta classificar. Com o macroserviço já escolhido,
   * falta o serviço.
   */
  const focoInicial = !focoNaClassificacao ? 'local' : ticket.macroServiceId ? 'servico' : 'macro';
  const subtitulo = `${ticket.id} · ${repairMojibake(ticket.subject || 'sem assunto')}`;

  if (vista === 'terceiro') {
    return (
      <Dialogo titulo="Cadastrar terceiro" subtitulo={subtitulo} onFechar={voltarParaOs} ocupado={ocupado} focoDeVolta={focoDeVolta} largura="w-[min(560px,calc(100vw-32px))]">
        <p className="mb-3 text-[13px] text-sv-tinta-2">Ele entra no cadastro de Terceiros e sai escolhido nesta OS. Esc volta para a OS.</p>
        <FormularioDoTerceiro
          inicial={{ name: busca.trim(), email: '', contact: '', tags: [] }}
          especialidades={cadastros.especialidades}
          especialidadesCarregando={cadastros.estadoDasEspecialidades === 'carregando'}
          especialidadesFalharam={cadastros.estadoDasEspecialidades === 'falhou'}
          erroNoNome={erroDoCadastro?.campo === 'nome' ? erroDoCadastro.texto : null}
          erroGeral={erroDoCadastro?.campo === 'geral' ? erroDoCadastro.texto : null}
          salvando={cadastrando}
          rotuloSalvar="Cadastrar e escolher"
          rotuloSalvando="Cadastrando…"
          focoInicial="name"
          onSalvar={dados => void cadastrar(dados)}
          onCancelar={voltarParaOs}
          onNomeMudou={() => setErroDoCadastro(atual => (atual?.campo === 'nome' ? null : atual))}
          onCriarEspecialidade={cadastros.criarEspecialidade}
        />
      </Dialogo>
    );
  }

  const linhaDeCriar = (entidade: Exclude<Criando, null>) =>
    criando === entidade ? (
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          // Abriu agora, por pedido da pessoa: o foco vai para o nome.
          autoFocus
          value={nomeNovo}
          onChange={event => setNomeNovo(event.target.value)}
          onKeyDown={event => {
            // Enter cria o item; não salva a OS.
            if (event.key === 'Enter') {
              event.preventDefault();
              void criarNoCatalogo();
            } else if (event.key === 'Escape') {
              // Esc fecha só a criação, não o modal.
              event.preventDefault();
              event.stopPropagation();
              setCriando(null);
            }
          }}
          aria-label={entidade === 'macroServices' ? 'Nome do macroserviço novo' : 'Nome do serviço novo'}
          placeholder={entidade === 'macroServices' ? 'Nome do macroserviço' : 'Nome do serviço'}
          autoComplete="off"
          className={`${campo} h-8 w-auto min-w-0 flex-1`}
        />
        <button type="button" className={acao} aria-disabled={propriedades.criandoNoCatalogo || !nomeNovo.trim() || undefined} onClick={() => void criarNoCatalogo()}>
          {propriedades.criandoNoCatalogo ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
          Criar
        </button>
        <button type="button" className={botaoIcone} aria-label="Desistir de criar" title="Desistir" onClick={() => setCriando(null)}>
          <FecharIcon size={16} />
        </button>
      </div>
    ) : (
      <button
        type="button"
        className={`${linkBotao} justify-self-start gap-1 text-[13px]`}
        aria-disabled={(entidade === 'serviceCatalog' && !rascunho.macroServiceId) || undefined}
        onClick={() => {
          if (entidade === 'serviceCatalog' && !rascunho.macroServiceId) {
            setErro('Escolha o macroserviço antes de criar um serviço.');
            return;
          }
          abrirCriacao(entidade);
        }}
      >
        <AdicionarIcon size={14} />
        {entidade === 'macroServices' ? 'novo macroserviço' : 'novo serviço'}
      </button>
    );

  return (
    <Dialogo
      titulo="Editar OS"
      subtitulo={subtitulo}
      onFechar={onFechar}
      ocupado={ocupado}
      onEnter={() => void salvar()}
      focoDeVolta={focoDeVolta}
      largura="w-[min(760px,calc(100vw-32px))]"
    >
      {(carregandoDiretorio || algoFalhou) && (
        <div role="status" className="mb-3 grid gap-1 text-[13px]">
          {carregandoDiretorio && (
            <p className="inline-flex items-center gap-1.5 text-sv-tinta-2">
              <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />
              Carregando equipes, terceiros e catálogo…
            </p>
          )}
          {algoFalhou && (
            <p className="flex flex-wrap items-start gap-x-2 text-sv-tinta [overflow-wrap:anywhere]">
              <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
              <span className="min-w-0 flex-1">
                {cadastros.estadoDoDiretorio === 'falhou'
                  ? 'As equipes e os terceiros não carregaram: dá para olhar, mas salvar fica travado para não gravar a OS sem o terceiro dela.'
                  : cadastros.estadoDoCatalogo === 'falhou'
                    ? 'O catálogo não carregou: a classificação fica como está.'
                    : 'As especialidades não carregaram: cadastrar terceiro fica travado.'}
              </span>
              <button type="button" className={`${linkBotao} gap-1`} onClick={cadastros.tentarDeNovo}>
                <AtualizarIcon size={14} />
                tentar de novo
              </button>
            </p>
          )}
        </div>
      )}

      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
        {/* F3.5: Ambiente e Andar (a escolha do Triar) entram aqui, e o bloco ocupa a largura
            toda para os chips caberem numa linha no notebook. Local e Detalhe seguem pelo PATCH. */}
        <fieldset className="grid content-start gap-2.5 md:col-span-2 md:grid-cols-2 md:gap-x-6">
          <legend className={tituloDoBloco}>Onde</legend>
          <Campo rotulo="Local">
            {id => (
              <input
                id={id}
                data-foco-inicial={focoInicial === 'local' || undefined}
                value={rascunho.local}
                onChange={event => mudar({ local: event.target.value })}
                autoComplete="off"
                placeholder="Ex.: Coordenação, Infantil, Manutenção"
                className={campo}
              />
            )}
          </Campo>
          <Campo
            rotulo="Detalhe do local"
            // Vai para `location`, que sai no acompanhamento público (seguranca R2, F3.5).
            dica={<span className="text-[12.5px] text-sv-tinta-2">Público: o solicitante e quem acompanha a sede veem.</span>}
          >
            {id => (
              <input
                id={id}
                value={rascunho.detalhe}
                onChange={event => mudar({ detalhe: event.target.value })}
                autoComplete="off"
                placeholder="Ex.: Bloco A, sala 12, corredor"
                className={campo}
              />
            )}
          </Campo>
          <div className="grid gap-2.5 md:col-span-2">
            {localEditavel ? (
              <CamposDoLocal ambientes={ambientes} onAmbientes={setAmbientes} andar={andar} onAndar={setAndar} palpite={palpite} />
            ) : (
              <p className="text-[13px] text-sv-tinta-2">
                {etapaDe(ticket.status) === ETAPA.NOVA
                  ? 'Ambiente e andar se escolhem no Triar, ao aceitar a OS.'
                  : 'Ambiente e andar não mudam com a OS encerrada: reabra antes.'}
              </p>
            )}
          </div>
        </fieldset>

        <fieldset className="grid content-start gap-2.5">
          <legend className={tituloDoBloco}>Atendimento</legend>
          <Campo rotulo="Equipe responsável">
            {id => (
              <select
                id={id}
                value={rascunho.equipe}
                onChange={event => propriedades.trocarEquipe(event.target.value)}
                disabled={!diretorio.carregado}
                className={`${campo} disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <option value="">Sem equipe</option>
                {equipes.map(team => (
                  <option key={team.id} value={team.name}>
                    {team.type === 'external' ? 'Terceiro' : team.name}
                  </option>
                ))}
              </select>
            )}
          </Campo>
          <fieldset className="grid gap-1">
            <legend className={`${rotuloDoCampo} mb-1`}>Urgência</legend>
            <div className="flex flex-wrap gap-1.5">
              {URGENCIAS.map(valor => (
                <label
                  key={valor}
                  className={`${escolha} cursor-pointer has-checked:bg-sv-amarelo has-checked:text-sv-sobre-amarelo has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sv-azul`}
                >
                  <input
                    type="radio"
                    name={`urgencia-${ticket.id}`}
                    value={valor}
                    checked={rascunho.urgencia === valor}
                    onChange={() => mudar({ urgencia: valor })}
                    className="sr-only"
                  />
                  {valor}
                </label>
              ))}
            </div>
            {!rascunho.urgencia && <span className="text-[12.5px] text-sv-tinta-2">Ainda sem urgência.</span>}
          </fieldset>
        </fieldset>

        <fieldset className="grid content-start gap-2.5">
          <legend className={tituloDoBloco}>Classificação</legend>
          <div className="grid gap-1">
            <Campo rotulo="Macroserviço">
              {id => (
                <select
                  id={id}
                  ref={selectMacroRef}
                  data-foco-inicial={focoInicial === 'macro' || undefined}
                  value={rascunho.macroServiceId}
                  onChange={event => mudar({ macroServiceId: event.target.value, serviceCatalogId: '' })}
                  className={campo}
                >
                  <option value="">Sem macroserviço</option>
                  {macros.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
            {cadastros.estadoDoCatalogo === 'pronto' && linhaDeCriar('macroServices')}
          </div>
          <div className="grid gap-1">
            <Campo rotulo="Serviço">
              {id => (
                <select
                  id={id}
                  ref={selectServicoRef}
                  data-foco-inicial={focoInicial === 'servico' || undefined}
                  value={rascunho.serviceCatalogId}
                  onChange={event => mudar({ serviceCatalogId: event.target.value })}
                  disabled={!rascunho.macroServiceId}
                  className={`${campo} disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  <option value="">{rascunho.macroServiceId ? 'Sem serviço' : 'Escolha antes o macroserviço'}</option>
                  {servicos.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
            {cadastros.estadoDoCatalogo === 'pronto' && linhaDeCriar('serviceCatalog')}
          </div>
        </fieldset>

        <fieldset className="grid content-start gap-2.5">
          <legend className={tituloDoBloco}>Registro</legend>
          <Campo rotulo="Aberta em">
            {id => (
              <input
                id={id}
                type="datetime-local"
                value={rascunho.abertura}
                onChange={event => mudar({ abertura: event.target.value })}
                className={`${campo} tabular-nums`}
              />
            )}
          </Campo>
          <label className="flex min-h-6 items-center gap-2 text-[14px]">
            <input
              type="checkbox"
              checked={rascunho.goteira}
              onChange={event => mudar({ goteira: event.target.checked })}
              className="h-[18px] w-[18px]"
            />
            Goteira ou infiltração (entra no aviso de chuva)
          </label>
        </fieldset>

        {externa && (
          <fieldset className="grid content-start gap-2.5 md:col-span-2">
            <legend className={tituloDoBloco}>Terceiros</legend>
            <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
              {escolhidos.length === 0 ? (
                <span className="text-[13px] text-sv-tinta-2">Nenhum terceiro escolhido. É opcional.</span>
              ) : (
                escolhidos.map(vendor => (
                  <span
                    key={vendor.id}
                    className="inline-flex min-h-7 items-center gap-1 rounded-[3px] border-2 border-sv-regua-forte bg-sv-amarelo py-0 pl-2 pr-0.5 text-[13px] font-semibold text-sv-sobre-amarelo [overflow-wrap:anywhere]"
                  >
                    {vendor.name}
                    <button
                      type="button"
                      onClick={() => alternarTerceiro(vendor.id)}
                      aria-label={`Tirar ${vendor.name}`}
                      title="Tirar"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] hover:bg-black/10"
                    >
                      <FecharIcon size={14} />
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="grid gap-1">
              <label htmlFor={idBusca} className={rotuloDoCampo}>
                Escolher terceiro (nome ou especialidade)
              </label>
              <input
                id={idBusca}
                type="search"
                value={busca}
                onChange={event => setBusca(event.target.value)}
                onKeyDown={event => {
                  // Enter escolhe o primeiro da lista; não salva a OS.
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  const primeiro = resultados.find(vendor => !rascunho.terceiros.includes(vendor.id));
                  if (primeiro) {
                    alternarTerceiro(primeiro.id);
                    setBusca('');
                  }
                }}
                autoComplete="off"
                placeholder="Procurar"
                className={campo}
              />
              <ul aria-label="Terceiros do cadastro" className="max-h-40 overflow-y-auto border-2 border-sv-regua bg-sv-placa">
                {resultados.length === 0 ? (
                  <li className="px-2 py-1.5 text-[13px] text-sv-tinta-2">
                    {diretorio.ativos.length === 0 ? 'Nenhum terceiro ativo no cadastro.' : 'Nenhum terceiro com esse nome ou especialidade.'}
                  </li>
                ) : (
                  resultados.map(vendor => {
                    const escolhido = rascunho.terceiros.includes(vendor.id);
                    return (
                      <li key={vendor.id}>
                        <button
                          type="button"
                          aria-pressed={escolhido}
                          onClick={() => alternarTerceiro(vendor.id)}
                          className="flex min-h-8 w-full items-center gap-2 px-2 py-1 text-left text-[14px] hover:bg-sv-chao aria-pressed:font-semibold"
                        >
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center border-2 border-sv-regua-forte">
                            {escolhido && <OkIcon size={12} />}
                          </span>
                          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{vendor.name}</span>
                          {(vendor.tags || []).length > 0 && (
                            <span className="truncate text-[12px] text-sv-tinta-2">{(vendor.tags || []).join(', ')}</span>
                          )}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
              <button
                ref={botaoCadastrarRef}
                type="button"
                className={`${linkBotao} justify-self-start gap-1 text-[13px]`}
                aria-haspopup="dialog"
                onClick={() => {
                  setErro('');
                  setVista('terceiro');
                }}
              >
                <AdicionarIcon size={14} />
                cadastrar terceiro{busca.trim() ? ` “${busca.trim()}”` : ''}
              </button>
            </div>
            <Campo
              rotulo="E-mails do terceiro digitados (opcional)"
              dica={
                <span className="text-[12.5px] text-sv-tinta-2 [overflow-wrap:anywhere]">
                  Separe por vírgula. Vão para a OS: {emailsDoTerceiro(rascunho, diretorio.ativos) || 'nenhum'}.
                </span>
              }
            >
              {id => (
                <input
                  id={id}
                  value={rascunho.emailDigitado}
                  onChange={event => mudar({ emailDigitado: event.target.value })}
                  autoComplete="off"
                  placeholder="terceiro@empresa.com.br"
                  className={campo}
                />
              )}
            </Campo>
          </fieldset>
        )}
      </div>

      {/*
       * O pé gruda no fim do corpo do modal: com o bloco de terceiros aberto, o corpo rola, e
       * o Salvar (e o que ele respondeu) continua à vista em 1366 × 768. As mensagens ficam
       * logo acima dos botões. Sempre montadas: região viva que nasce com o texto não é lida.
       */}
      <div className="sticky bottom-0 z-10 -mx-[18px] -mb-4 mt-4 border-t border-sv-regua bg-sv-placa px-[18px] pb-4 pt-3">
        <div role="alert">
          {erro ? (
            <p className="mb-2 flex items-start gap-1.5 text-[14px] text-sv-tinta [overflow-wrap:anywhere]">
              <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
              {erro}
            </p>
          ) : null}
        </div>
        <div role="status">
          {feito ? <p className="mb-2 text-[13px] text-sv-tinta [overflow-wrap:anywhere]">{feito}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={`${acaoPrincipal} aria-disabled:cursor-wait aria-disabled:opacity-60`}
            aria-disabled={ocupado || carregandoDiretorio || undefined}
            onClick={() => void salvar()}
          >
            {propriedades.salvando || salvandoLocal ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
            {propriedades.salvando || salvandoLocal ? 'Salvando…' : 'Salvar'}
          </button>
          <button type="button" className={acao} aria-disabled={ocupado || undefined} onClick={() => !ocupado && onFechar()}>
            Cancelar
          </button>
          <span className="ml-auto text-[13px] text-sv-tinta-2">Enter salva · Esc fecha sem salvar</span>
        </div>
      </div>
    </Dialogo>
  );
}
