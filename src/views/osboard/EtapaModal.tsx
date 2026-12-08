import React, { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ModalShell } from '../../components/ui/ModalShell';
import { CampoDataDaEtapa, hojeEmFortaleza, limitesDaData, problemaNaDataDaEtapa } from '../../components/ui/CampoDataDaEtapa';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { ListaDeDestinatarios, destinatariosIniciais, listaCabeNoAviso } from '../../components/ui/ListaDeDestinatarios';
import { useApp } from '../../context/AppContext';
import { getAllowedNextStatuses, type AppActorRole } from '../../constants/statusFlow';
import { TICKET_STATUS, type TicketStatus } from '../../constants/ticketStatus';
import { bloqueioParaAvancar, destinoExigeClassificacao, motivoQueImpedeEtapa } from '../../utils/statusChangeGuard';
import { shouldNotifyRequesterForStatus } from '../../services/ticketEmail';
import {
  fetchCatalog,
  type CatalogMacroService,
  type CatalogServiceItem,
} from '../../services/catalogApi';
import { useTrocaDeEtapa } from '../../hooks/useTrocaDeEtapa';
import { ORDEM_DAS_ETAPAS, etapaDe, statusCanonicoDaEtapa } from '../../../api/_lib/etapas.js';
import { motivoExigido } from '../../../api/_lib/acoesDaOs.js';
import { repairMojibake } from '../../utils/text';

/**
 * Trocar a etapa sem abrir a OS inteira.
 *
 * Motivo medido: trocar etapa é **85% de tudo que um Gestor faz** (340 de 402 ações
 * desde 01/05). Para essa única coisa ele atravessava a Inbox inteira — conversa,
 * cotação, contrato, anexos, classificação — e a tela intimida quem só queria mover
 * uma OS de lugar.
 *
 * O que este modal NÃO faz, de propósito: não reimplementa a troca. Usa as mesmas
 * permissões (`getAllowedNextStatuses`), a mesma trava de conteúdo
 * (`motivoQueImpedeEtapa`) e a mesma escrita da Caixa — desde a F2.0b, a ação
 * `trocar-etapa` do servidor (`useTrocaDeEtapa`), que também monta o histórico.
 * Segundo caminho para mudar etapa não pode virar segunda regra.
 */
export function EtapaModal({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const { tickets, currentUser } = useApp();
  const trocarEtapa = useTrocaDeEtapa();
  // A OS viva do contexto, não uma cópia: se alguém mudar a etapa em outra aba
  // enquanto este modal está aberto, as opções oferecidas acompanham.
  const ticket = tickets.find(item => item.id === ticketId) || null;
  const actorRole = (currentUser?.role || 'Usuario') as AppActorRole;

  // A ETAPA escolhida (uma das oito), não o status: é o que a ação recebe. Desde a F2.0b
  // este modal oferece as mesmas etapas do seletor da Caixa, e não os treze status.
  const [destino, setDestino] = useState('');
  const [motivo, setMotivo] = useState('');
  // Dia em que a OS entrou na nova etapa (16/10/2026) — o mesmo campo da Caixa.
  // O modal nasce a cada abertura, então começa sempre em hoje.
  const [dataDaEtapa, setDataDaEtapa] = useState(hojeEmFortaleza);
  const [avisarSolicitante, setAvisarSolicitante] = useState(false);
  // Só no encerramento (30/11/2026): é o e-mail que leva o link de avaliação, e quem
  // abriu a OS pode ter sido a infra, não quem pediu.
  const [destinatarios, setDestinatarios] = useState<string[]>(() => (ticket ? destinatariosIniciais(ticket) : []));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  // Classificação DENTRO deste modal, e não numa tela à parte: a trava só aparece
  // quando alguém tenta avançar, então é aqui que ela precisa ser resolvida. Mandar
  // a pessoa classificar noutro lugar e voltar é o que faz 88 OS continuarem paradas.
  const [macros, setMacros] = useState<CatalogMacroService[]>([]);
  const [servicos, setServicos] = useState<CatalogServiceItem[]>([]);
  const [macroEscolhido, setMacroEscolhido] = useState('');
  const [servicoEscolhido, setServicoEscolhido] = useState('');

  // As etapas dos status que o papel pode escolher, menos a atual — a mesma derivação do
  // `etapasSelecionaveis` da Caixa. A ação recusaria a etapa atual (`mesma-etapa`).
  const opcoes = useMemo(() => {
    if (!ticket) return [];
    const atual = etapaDe(ticket.status);
    const permitidas = new Set(getAllowedNextStatuses(actorRole, 'inbox', ticket.status as TicketStatus).map(etapaDe));
    return ORDEM_DAS_ETAPAS.filter(etapa => etapa !== atual && permitidas.has(etapa));
  }, [actorRole, ticket]);
  // O status que a etapa grava — para as regras que ainda falam em status.
  const statusDestino = (destino ? statusCanonicoDaEtapa(destino) : null) as TicketStatus | null;

  const bloqueio = ticket ? bloqueioParaAvancar(ticket) : null;
  /**
   * ⚠️ A TRAVA É PELO DESTINO, NÃO SÓ PELA SAÍDA DO PARECER (auditor, 03/12/2026). O
   * servidor exige classificação válida de Orçamento em diante, venha a OS de onde vier:
   * Nova OS → Em orçamento era recusada com "Classifique o serviço" e o modal não tinha
   * onde classificar. "Válida" = no catálogo, ativa e coerente, como o servidor confere;
   * enquanto o catálogo não chega, os dois ids preenchidos bastam.
   */
  const destinoExige = Boolean(statusDestino) && destinoExigeClassificacao(statusDestino as string);
  const [catalogoCarregado, setCatalogoCarregado] = useState(false);
  const classificacaoGravadaValida =
    Boolean(ticket?.macroServiceId && ticket?.serviceCatalogId) &&
    (!catalogoCarregado ||
      (macros.some(m => m.id === ticket?.macroServiceId) &&
        servicos.some(s => s.id === ticket?.serviceCatalogId && s.macroServiceId === ticket?.macroServiceId)));
  const precisaCatalogo = bloqueio?.campo === 'classificacao' || destinoExige;
  const precisaClassificar = bloqueio?.campo === 'classificacao' || (destinoExige && !classificacaoGravadaValida);

  /**
   * Este destino gera aviso ao solicitante? Seis etapas internas não geram, por regra
   * deliberada — e a tela oferecia o checkbox mesmo assim, descartando a escolha em
   * silêncio. Perguntar aqui, ANTES do clique, é a diferença entre uma regra e uma
   * promessa quebrada.
   */
  const avisoChegaAoSolicitante = Boolean(
    ticket && statusDestino && shouldNotifyRequesterForStatus(ticket, statusDestino, ticket.status)
  );

  useEffect(() => {
    if (!precisaCatalogo || catalogoCarregado) return;
    let cancelado = false;
    (async () => {
      try {
        const catalogo = await fetchCatalog();
        if (cancelado) return;
        setMacros((catalogo.macroServices || []).filter(m => m.active !== false));
        setServicos((catalogo.serviceCatalog || []).filter(s => s.active !== false));
        setCatalogoCarregado(true);
      } catch {
        if (!cancelado) setErro('Não foi possível carregar o catálogo de serviços.');
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [precisaCatalogo, catalogoCarregado]);

  if (!ticket) return null;

  const servicosDoMacro = servicos.filter(s => s.macroServiceId === macroEscolhido);
  // A classificação escolhida AQUI vale para a trava: senão o botão continuaria
  // bloqueado mesmo com a pessoa tendo acabado de preencher os dois campos.
  const ticketComClassificacao = precisaClassificar
    ? { ...ticket, macroServiceId: macroEscolhido, serviceCatalogId: servicoEscolhido }
    : ticket;
  const classificouAqui = Boolean(macroEscolhido && servicoEscolhido);
  const impedimento =
    precisaClassificar && destinoExige && !classificouAqui
      ? 'Classifique o serviço para avançar.'
      : statusDestino
        ? motivoQueImpedeEtapa(ticketComClassificacao, statusDestino)
        : null;
  const encerrando = statusDestino === TICKET_STATUS.CLOSED;
  const avisoSemNinguem = encerrando && avisarSolicitante && avisoChegaAoSolicitante && destinatarios.length === 0;
  // Acima do teto o servidor recusa e a OS não encerra; a lista diz por quê.
  const avisoGrandeDemais =
    encerrando && avisarSolicitante && avisoChegaAoSolicitante && !listaCabeNoAviso(destinatarios);
  /*
   * ⚠️ O MOTIVO É OBRIGATÓRIO SÓ QUANDO O SERVIDOR EXIGE (F2.1d): voltar, pular, cancelar
   * ou reabrir. A função é a MESMA da ação (`api/_lib/acoesDaOs.js`), não um espelho.
   * Antes o modal pedia motivo sempre, e andar uma casa (o caso comum) custava uma frase
   * que ninguém lê. Sem etapa escolhida, o rótulo diz "obrigatório" até saber o destino.
   */
  const motivoObrigatorio = !destino || motivoExigido(ticket.status, destino);
  const podeSalvar =
    Boolean(destino) &&
    (!motivoObrigatorio || motivo.trim().length > 0) &&
    !impedimento &&
    !salvando &&
    !avisoSemNinguem &&
    !avisoGrandeDemais;

  const salvar = async () => {
    if (!podeSalvar || !destino) return;
    const problemaNaData = problemaNaDataDaEtapa(dataDaEtapa, limitesDaData(ticket));
    if (problemaNaData) {
      setErro(problemaNaData);
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      const avisar = avisarSolicitante && avisoChegaAoSolicitante;
      // Classificar e avançar numa escrita só: duas escritas separadas deixariam a OS
      // classificada e parada se a segunda falhasse. Só os ids: os nomes o servidor
      // tira do catálogo.
      const resultado = await trocarEtapa(ticket, {
        etapa: destino,
        // Opcional quando a etapa anda uma casa: vazio não vai.
        ...(motivo.trim() ? { motivo: motivo.trim() } : {}),
        data: dataDaEtapa,
        // Só com os dois escolhidos: campo vazio o servidor recusa (`classificacao-invalida`),
        // e cancelar uma OS do Parecer não precisa de classificação.
        ...(precisaClassificar && classificouAqui
          ? { classificacao: { macroServiceId: macroEscolhido, serviceCatalogId: servicoEscolhido } }
          : {}),
        // Só `false` cala; a lista só vai com o aviso ligado, e só ao encerrar.
        ...(avisar ? (encerrando ? { destinatarios } : {}) : { avisar: false }),
      });
      // Recusado: o modal fica aberto, com o texto digitado e a frase do servidor.
      if (resultado.ok === false) {
        setErro(resultado.incerto ? resultado.mensagem : `A etapa não mudou: ${resultado.mensagem} Seu texto foi mantido.`);
        return;
      }
      onClose();
    } finally {
      setSalvando(false);
    }
  };

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      title="Trocar etapa"
      description={`${ticket.id} · ${repairMojibake(ticket.subject)}`}
      maxWidthClass="max-w-lg"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm border border-roman-border bg-roman-surface px-4 py-2 text-sm font-medium text-roman-text-sub hover:text-roman-text-main"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void salvar()}
            disabled={!podeSalvar}
            className="inline-flex items-center gap-2 rounded-sm bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:bg-roman-sidebar-light disabled:opacity-60"
          >
            {salvando && <Loader2 size={14} className="animate-spin" />}
            Trocar etapa
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm text-roman-text-sub">
          <span>Hoje:</span>
          <StatusBadge status={ticket.status} />
        </div>

        <label className="block">
          <span className="mb-1 block text-sm font-medium text-roman-text-main">Nova etapa</span>
          <select
            value={destino}
            onChange={event => {
              const proximo = event.target.value;
              setDestino(proximo);
              // Encerrar avisa por padrão: sem o e-mail, ninguém avalia o serviço.
              // Nas outras etapas o padrão continua desmarcado.
              setAvisarSolicitante(statusCanonicoDaEtapa(proximo) === TICKET_STATUS.CLOSED);
            }}
            className="w-full rounded-sm border border-roman-border bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
          >
            <option value="">Escolha para onde vai…</option>
            {opcoes.map(etapa => (
              <option key={etapa} value={etapa}>{etapa}</option>
            ))}
          </select>
        </label>

        {precisaClassificar && (
          <div className="space-y-3 rounded-sm border border-roman-primary/35 bg-roman-primary/12 p-3">
            <p className="text-sm text-roman-primary">
              <strong>{bloqueio?.motivo || 'Esta etapa exige o serviço classificado'}.</strong> Classifique aqui e a OS avança na mesma ação.
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-roman-primary">Macroserviço</span>
              <select
                value={macroEscolhido}
                onChange={event => {
                  setMacroEscolhido(event.target.value);
                  setServicoEscolhido('');
                }}
                className="w-full rounded-sm border border-roman-primary/35 bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
              >
                <option value="">Escolha…</option>
                {macros.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-roman-primary">Serviço</span>
              <select
                value={servicoEscolhido}
                onChange={event => setServicoEscolhido(event.target.value)}
                disabled={!macroEscolhido}
                className="w-full rounded-sm border border-roman-primary/35 bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary disabled:opacity-60"
              >
                <option value="">{macroEscolhido ? 'Escolha…' : 'Escolha o macroserviço antes'}</option>
                {servicosDoMacro.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          </div>
        )}

        {impedimento && !precisaClassificar && (
          <div className="rounded-sm border border-roman-primary/35 bg-roman-primary/12 p-3 text-sm text-roman-text-main">
            {impedimento}
          </div>
        )}

        <label className="block">
          <span className="mb-1 block text-sm font-medium text-roman-text-main">
            Por quê{' '}
            <span className="font-normal text-roman-text-sub">
              {motivoObrigatorio ? '(obrigatório: voltar, pular, cancelar ou reabrir)' : '(opcional: a OS anda uma casa)'}
            </span>
          </span>
          <textarea
            value={motivo}
            onChange={event => setMotivo(event.target.value)}
            rows={3}
            required={motivoObrigatorio}
            placeholder="Uma linha basta — fica no histórico da OS."
            className="w-full resize-y rounded-sm border border-roman-border bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
          />
        </label>

        <CampoDataDaEtapa
          rotulo="Data em que entrou nesta etapa"
          valor={dataDaEtapa}
          aoMudar={setDataDaEtapa}
          limites={limitesDaData(ticket)}
          desabilitado={salvando}
        />

        {/* Desmarcado por padrão: avisar o solicitante é decisão, não rotina. Cada
            troca de etapa vira e-mail para a sede se ninguém pensar a respeito. */}
        {avisoChegaAoSolicitante ? (
          <label className="flex cursor-pointer items-start gap-2 text-sm text-roman-text-sub">
            <input
              type="checkbox"
              checked={avisarSolicitante}
              onChange={event => setAvisarSolicitante(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-roman-primary"
            />
            {encerrando ? (
              <span>Avisar por e-mail, com o link para avaliar o serviço</span>
            ) : (
              <span>
                Avisar quem abriu a OS por e-mail
                {ticket.requesterEmail ? ` (${ticket.requesterEmail})` : ' — esta OS não tem e-mail do solicitante'}
              </span>
            )}
          </label>
        ) : (
          destino && (
            <p className="rounded-sm border border-roman-border bg-roman-bg/60 px-3 py-2 text-xs text-roman-text-sub">
              <strong className="font-medium text-roman-text-main">Esta etapa não avisa o solicitante.</strong>{' '}
              É um passo interno — quem abriu a OS não tem o que fazer com ele, e avisar a
              cada passo transforma a OS em spam. Para falar com o solicitante, use{' '}
              <span className="text-roman-text-main">Conversa</span>.
            </p>
          )
        )}

        {encerrando && avisoChegaAoSolicitante && avisarSolicitante && (
          <div className="rounded-sm border border-roman-border bg-roman-bg/60 p-3">
            <p className="mb-2 text-xs text-roman-text-sub">
              Vai para estes endereços. Se a OS foi aberta pela infra, troque por quem pediu
              o serviço — só para este e-mail; o solicitante da OS não muda.
            </p>
            <ListaDeDestinatarios valor={destinatarios} aoMudar={setDestinatarios} desabilitado={salvando} />
            {avisoSemNinguem && (
              <p className="mt-2 text-xs text-roman-danger">
                Adicione ao menos um e-mail, ou desmarque o aviso.
              </p>
            )}
          </div>
        )}

        {erro && <div role="alert" className="rounded-sm border border-roman-danger/35 bg-roman-danger/12 p-3 text-sm text-roman-danger">{erro}</div>}

        {statusDestino === TICKET_STATUS.CANCELED && (
          <div className="rounded-sm border border-roman-border bg-roman-bg p-3 text-sm text-roman-text-sub">
            Cancelar não é o mesmo que encerrar. Se o serviço foi feito, use{' '}
            <strong className="text-roman-text-main">Concluída</strong> — o relatório separa os dois.
          </div>
        )}
      </div>
    </ModalShell>
  );
}
