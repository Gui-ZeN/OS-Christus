import { createHash } from 'node:crypto';
import { agendarAviso, avisoChegaAoSolicitante } from './avisoDeEtapa.js';
import { resolverDataDaEtapa } from './dataDaEtapa.js';
import { toDateOrNull } from './dates.js';
import { EMAIL_OUTBOX_TYPES } from './emailOutbox.js';
import { ETAPA, etapaDe } from './etapas.js';
import {
  TICKET_STATUS,
  addStageMarco,
  aplicarMarcosSemData,
  canTransitionStatus,
  isRetiredStatus,
  isValidStatus,
} from './statusFlow.js';

/**
 * A TRANSIÇÃO DE ETAPA — o que muda na OS quando ela troca de status.
 *
 * Saiu de dentro do PATCH de `api/tickets.js` (F2.0, 02/12/2026) SEM mudar comportamento,
 * para a ação `trocar-etapa` (`?route=acao`) usar a MESMA regra. Duas cópias de "o que é
 * trocar de etapa" divergiriam em silêncio — e a diferença só apareceria nos relatórios.
 *
 * ⚠️ PURA SOBRE O SNAPSHOT: recebe o documento já lido NA transação e devolve o que gravar.
 * Não lê nem escreve: no Firestore todas as leituras vêm antes da primeira escrita, e quem
 * chama ainda lê o histórico depois daqui.
 */

/** As duas saídas da fila. Cancelada conta: a OS deixa de ser pendência do mesmo jeito. */
const CLOSED_STATUSES = new Set([TICKET_STATUS.CLOSED, TICKET_STATUS.CANCELED]);

/**
 * @param {object} p
 * @param {FirebaseFirestore.Firestore} p.db           só para montar a ref da outbox
 * @param {string} p.ticketId
 * @param {object} p.data                o documento lido na transação
 * @param {string} p.status              o status de destino
 * @param {{ uid?: string, role: string }} p.user  do TOKEN
 * @param {string} p.rotuloDoAtor        quem aparece no item da outbox
 * @param {unknown} p.statusDate         a data informada (AAAA-MM-DD) ou nada
 * @param {unknown} p.avisarSolicitante  só `=== false` cala
 * @param {string[] | null} p.destinatariosDoAviso  lista já validada, ou null
 * @param {object} p.ticketDepois        a OS como fica (se o aviso chega; base do `preliminaryActions`)
 * @param {string} [p.outboxKey]         id do item; padrão `etapa-<ms>`
 * @returns {{ recusa: object } | { mudancas: object, itemDoAviso: object | null }}
 *   `recusa` tem a MESMA forma que o PATCH devolvia: invalidStatus, retiredStatus,
 *   invalidTransition ou invalidStatusDate.
 */
export function aplicarTransicaoDeEtapa({
  db,
  ticketId,
  data,
  status,
  user,
  rotuloDoAtor,
  statusDate,
  avisarSolicitante,
  destinatariosDoAviso,
  ticketDepois,
  outboxKey,
}) {
  // Integridade do fluxo: rejeita status inexistente e transições fora
  // do que o papel pode acionar (Admin/Gestor livres; nenhum outro papel troca).
  if (!isValidStatus(status)) {
    return { recusa: { invalidStatus: status } };
  }
  // Etapa aposentada não aceita ENTRADA nova. A tela já não oferece, mas
  // `canTransitionStatus` libera Admin/Gestor para qualquer destino — sem esta
  // recusa, um bundle em cache recolocaria a OS numa etapa que não existe mais.
  if (isRetiredStatus(status)) {
    return { recusa: { retiredStatus: status } };
  }
  if (!canTransitionStatus(user.role, data.status, status)) {
    return { recusa: { invalidTransition: { from: data.status, to: status } } };
  }
  // Quando a OS entrou NESTA etapa. Carimbado pelo SERVIDOR, junto da
  // transição que ele acabou de validar — se viesse do cliente seria só mais
  // um campo que uma tela poderia esquecer de mandar, e o relógio de "etapa
  // parada" mediria a memória da tela em vez do fluxo.
  //
  // Existe porque cada regra precisa do SEU relógio: "parada" e "parada nesta
  // etapa" são perguntas diferentes, e responder as duas com o mesmo carimbo
  // dá precisão aparente com semântica errada.
  //
  // ⚠️ DESDE 16/10/2026 A DATA PODE SER INFORMADA (`body.statusDate`): a operação
  // registra atrasado, e a data real da conclusão ia para a observação. O
  // servidor continua decidindo — recusa futuro e data anterior à abertura —,
  // e sem a data vale o clique, como antes. Ver api/_lib/dataDaEtapa.js.
  // Limite = `time`, a abertura que a TELA mostra e usa como mínimo do campo.
  // Com `createdAt` primeiro, OS registrada hoje com data retroativa (o caso de
  // registrar atrasado) era recusada com o campo dizendo que podia.
  const registradoAgora = new Date();
  const dataDaEtapa = resolverDataDaEtapa(statusDate, {
    agora: registradoAgora,
    abertaEm: toDateOrNull(data.time) || toDateOrNull(data.createdAt),
    // Reabrir é a exceção: é por ali que se corrige um encerramento com a data
    // errada (reabre informando a data real anterior, encerra de novo).
    entrouNaAtualEm: CLOSED_STATUSES.has(data.status) ? null : toDateOrNull(data.stageEnteredAt),
  });
  if (dataDaEtapa.erro) return { recusa: { invalidStatusDate: dataDaEtapa.erro } };
  const mudancas = { stageEnteredAt: dataDaEtapa.data };

  // Quando a OS SAIU da fila. Carimbado aqui pela mesma razão do
  // `stageEnteredAt`: sair da fila é um evento, e evento que depende de a
  // tela lembrar de mandar não acontece.
  //
  // Existia um candidato — `closureChecklist.closedAt` — e ele estava vazio
  // em 92 de 92 OS fechadas na produção, porque o checklist de encerramento
  // tem 0 usos em 61 encerramentos. O gráfico de tendência lia desse campo e
  // por isso mostrava ZERO encerradas desde sempre, sem ninguém notar.
  //
  // Limpa ao REABRIR: desde hoje dá para tirar uma OS de "Encerrada", e sem
  // isto ela ficaria fora da contagem de pendências para sempre — viva na
  // tela e morta no gráfico.
  if (CLOSED_STATUSES.has(status)) {
    mudancas.closedAt = mudancas.stageEnteredAt;
    // Quando o encerramento foi REGISTRADO, separado da data informada: o prazo
    // do link público conta daqui (validadeDoAcompanhamento.js). Encerrar hoje
    // com a conclusão de 01/09 não pode vencer o link do solicitante na hora.
    mudancas.closedRegisteredAt = registradoAgora;
  } else if (CLOSED_STATUSES.has(data.status)) {
    mudancas.closedAt = null;
    mudancas.closedRegisteredAt = null;
    // A avaliação era do encerramento que deixou de existir: reaberta, ela
    // seria contada no fechamento errado e esconderia os botões do próximo.
    mudancas.avaliacao = null;
    // E o link também: quem recebeu o do 1º encerramento não avalia o próximo.
    mudancas.avaliacaoToken = null;
    // ⚠️ REABRIR PARA EM EXECUÇÃO REPÕE O INÍCIO DA EXECUÇÃO (F2.0b, 03/12/2026). Era a
    // Caixa que fazia, no cliente (`buildStatusSideEffects`): a ação e qualquer outra tela
    // reabririam sem ele, e o acompanhamento público (TrackingView) e o checklist de
    // encerramento leem `actualStartAt` como "quando a execução começou". Só preenche o
    // que FALTA — nunca sobrescreve um início registrado. A data é a da entrada na etapa
    // (a informada, se houver; senão o clique, como na Caixa).
    // A base é `ticketDepois`: no PATCH, um `preliminaryActions` vindo junto não se perde.
    // `updatedAt` do bloco NÃO muda: o acompanhamento lê dele a data das ações preliminares.
    // Só na reabertura, como a Caixa; avançar para Em execução segue sem carimbo (decisão
    // pendente do dono — mudar aqui mudaria o que o acompanhamento mostra em toda OS).
    const preliminares = ticketDepois?.preliminaryActions;
    if (status === TICKET_STATUS.IN_PROGRESS && !preliminares?.actualStartAt) {
      mudancas.preliminaryActions = {
        ...(preliminares && typeof preliminares === 'object' ? preliminares : {}),
        actualStartAt: mudancas.stageEnteredAt,
      };
    }
  }

  // O marco PERMANENTE da etapa, ao lado do relógio que é sobrescrito.
  // Nasce aqui, dentro da MESMA transação que acabou de validar a transição:
  // numa segunda escrita ele poderia falhar sozinho e a linha do tempo ficaria
  // com buraco justamente na OS que se moveu. `marcos` não está na allow-list
  // do PATCH (`ticketPatchScope.js`), então é campo só-servidor por construção.
  // ⚠️ DATA INFORMADA SOBRESCREVE O MARCO (auditor, 16/10). `addStageMarco` guarda
  // a PRIMEIRA vez e não sobrescreve — certo para o clique, errado quando a
  // pessoa diz a data oficial: encerrar por engano, reabrir e encerrar com a data
  // real deixaria o marco no engano e o `closedAt` na data real.
  const dataFoiInformada = mudancas.stageEnteredAt !== registradoAgora;
  const marcos = dataFoiInformada
    ? { ...(data.marcos && typeof data.marcos === 'object' ? data.marcos : {}), [status]: mudancas.stageEnteredAt }
    : addStageMarco(data.marcos, status, mudancas.stageEnteredAt);
  if (marcos) mudancas.marcos = marcos;
  // Os marcos ANTERIORES que a OS ultrapassou sem carimbo — "aconteceu, o
  // sistema não sabe quando". Mesma transação, mesmo motivo do comentário
  // acima, e também fora da allow-list do PATCH: campo só-servidor.
  const semData = aplicarMarcosSemData(marcos || data.marcos, data.marcosSemData, status);
  if (semData) mudancas.marcosSemData = semData;

  // QUANDO esta transição foi registrada, pelo relógio do servidor. É por ele que
  // o aviso enfileirado sabe se ainda descreve a etapa atual (avisoAindaVale).
  mudancas.etapaRegistradaEm = registradoAgora;

  // ⚠️ O AVISO AO SOLICITANTE NASCE AQUI (02/12/2026), na transação que acabou de
  // validar a transição. Até então saía do NAVEGADOR depois da resposta: aba
  // fechada, aviso perdido; envio recusado, um console.error.
  // `avisarSolicitante` só cala com `=== false` (seguranca, R2). A lista do
  // encerramento só vale para Encerrada e para quem encerra (Admin/Gestor); fora
  // disso é ignorada e o aviso vai ao solicitante (R1). Lista vazia = ninguém.
  let itemDoAviso = null;
  const listaDoEncerramento =
    status === TICKET_STATUS.CLOSED && (user.role === 'Admin' || user.role === 'Gestor')
      ? destinatariosDoAviso
      : null;
  const avisar =
    avisarSolicitante !== false &&
    avisoChegaAoSolicitante(ticketDepois, status, data.status) &&
    !(listaDoEncerramento && listaDoEncerramento.length === 0);
  if (avisar) {
    const vez = agendarAviso({
      agora: registradoAgora,
      agendadoAte: data.avisoDeEtapaAgendadoAte,
      fechamentoAvisadoEm: data.fechamentoAvisadoEm,
      status,
    });
    mudancas.avisoDeEtapaAgendadoAte = vez.agendadoAte;
    // O último encerramento que furou a fila: só um por janela de 30 min (R7).
    mudancas.fechamentoAvisadoEm = vez.fechamentoAvisadoEm;
    const chaveDoItem = outboxKey || `etapa-${registradoAgora.getTime()}`;
    itemDoAviso = {
      ref: db.collection('emailOutbox').doc(`${ticketId}__${chaveDoItem}`),
      outboxKey: chaveDoItem,
      agora: !vez.enviarEm,
      dados: {
        id: chaveDoItem,
        commandKey: chaveDoItem,
        type: EMAIL_OUTBOX_TYPES.STATUS_REQUESTER,
        ticketId,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: vez.enviarEm,
        etapa: status,
        previousStatus: String(data.status || ''),
        etapaRegistradaEm: registradoAgora.getTime(),
        destinatarios: listaDoEncerramento,
        // Do TOKEN, nunca do corpo (R8): é o papel daqui que decide, no despacho,
        // se o e-mail de encerramento leva o link de avaliação (R6).
        ator: { uid: user.uid || null, role: user.role, label: rotuloDoAtor },
        // ⚠️ SEM O MOTIVO (F2.0b, decisão do dono): ele é interno e o item vira e-mail ao
        // solicitante. O motivo fica na entrada interna do histórico e na auditoria.
        createdAt: registradoAgora,
        updatedAt: registradoAgora,
      },
    };
  }

  return { mudancas, itemDoAviso };
}

// ── A classificação (seguranca, R6) ──────────────────────────────────────────────

/**
 * Todo destino de Orçamento em diante exige o serviço classificado — venha de onde vier.
 *
 * ⚠️ PELO DESTINO, NÃO PELA ORIGEM (decisão do dono, correção da F2.0; seguranca item 2).
 * A primeira versão olhava "sair de Em análise": Nova OS → Orçamento e Encerrada →
 * Orçamento (reabrir) passavam sem classificação, e a OS chegava ao custo sem saber o que
 * é. Nova OS e Em análise ficam livres (é lá que se classifica); Cancelada também: OS que
 * não vai acontecer não precisa ser classificada para morrer.
 */
const ETAPAS_QUE_EXIGEM_CLASSIFICACAO = new Set([
  ETAPA.ORCAMENTO,
  ETAPA.CONTRATACAO,
  ETAPA.AGUARDANDO_EXECUCAO,
  ETAPA.EXECUCAO,
  ETAPA.CONCLUIDA,
]);
export function exigeClassificacao(statusDestino) {
  return ETAPAS_QUE_EXIGEM_CLASSIFICACAO.has(etapaDe(statusDestino));
}

// Id de documento do Firestore que não vira caminho: sem `/`, nem `.`/`..`, nem `__x__`.
const ID_DE_CATALOGO = /^(?!\.\.?$)(?!__.*__$)[^/]{1,150}$/;

/**
 * A FORMA da classificação que veio no corpo, antes de olhar o catálogo.
 * @returns {{ classificacao: { macroServiceId: string, serviceCatalogId: string } | null } | { erro: string }}
 */
export function lerClassificacao(valor) {
  if (valor === undefined || valor === null) return { classificacao: null };
  if (typeof valor !== 'object' || Array.isArray(valor)) {
    return { erro: 'Classificação inválida.' };
  }
  const { macroServiceId, serviceCatalogId } = valor;
  if (
    typeof macroServiceId !== 'string' || !ID_DE_CATALOGO.test(macroServiceId) ||
    typeof serviceCatalogId !== 'string' || !ID_DE_CATALOGO.test(serviceCatalogId)
  ) {
    return { erro: 'Classificação inválida.' };
  }
  return { classificacao: { macroServiceId, serviceCatalogId } };
}

/**
 * A classificação existe no catálogo, ativa e coerente (o serviço é do macro)?
 * Lê pela TRANSAÇÃO — chame antes de qualquer escrita nela.
 *
 * ⚠️ Vale também para a classificação JÁ GRAVADA: o PATCH aceita qualquer id em
 * `macroServiceId`, e "tem algo no campo" não é "está classificada".
 *
 * `active !== false`, o mesmo critério do `normalizeCatalogRecord` do catálogo.
 *
 * @returns {Promise<{ ok: true, nomes: { macroServiceName: string, serviceCatalogName: string } } | { ok: false }>}
 */
export async function conferirClassificacao(tx, db, classificacao) {
  const macroServiceId = classificacao?.macroServiceId;
  const serviceCatalogId = classificacao?.serviceCatalogId;
  if (
    typeof macroServiceId !== 'string' || !ID_DE_CATALOGO.test(macroServiceId) ||
    typeof serviceCatalogId !== 'string' || !ID_DE_CATALOGO.test(serviceCatalogId)
  ) {
    return { ok: false };
  }
  const [macro, servico] = await tx.getAll(
    db.collection('macroServices').doc(macroServiceId),
    db.collection('serviceCatalog').doc(serviceCatalogId)
  );
  const m = macro.exists ? macro.data() || {} : null;
  const s = servico.exists ? servico.data() || {} : null;
  if (!m || !s || m.active === false || s.active === false || s.macroServiceId !== macroServiceId) {
    return { ok: false };
  }
  return { ok: true, nomes: { macroServiceName: String(m.name || ''), serviceCatalogName: String(s.name || '') } };
}

// ── Idempotência (seguranca, R7) ─────────────────────────────────────────────────

/**
 * A impressão digital do PEDIDO: mesma chave com o mesmo pedido é repetição (200 sem
 * efeito); mesma chave com outro pedido é conflito (409). Só o que a pessoa escolheu
 * entra — já normalizado, para o motivo com espaço a mais não virar "outro pedido".
 */
export function impressaoDoPedido(pedido) {
  const canonico = JSON.stringify([
    pedido.etapa,
    pedido.motivo ?? null,
    pedido.classificacao ? [pedido.classificacao.macroServiceId, pedido.classificacao.serviceCatalogId] : null,
    pedido.data ?? null,
    pedido.de ?? null,
    pedido.avisar !== false,
    pedido.destinatarios ?? null,
    // Só quando veio: sem local a impressão é a de antes de 18/12/2026, e a repetição de um
    // pedido gravado antes do deploy continua sendo a mesma.
    ...(pedido.local ? [[pedido.local.ambientes, pedido.local.andar, pedido.local.detalhe]] : []),
  ]);
  return createHash('sha256').update(canonico).digest('hex').slice(0, 32);
}
