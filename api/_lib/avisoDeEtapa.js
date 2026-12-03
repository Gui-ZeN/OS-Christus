import { TICKET_STATUS } from './statusFlow.js';
import { firstEmail, isValidEmail } from './email.js';
import { resolveTicketRegion, resolveTicketSite } from './territorioDaOs.js';
import { toDateOrNull } from './dates.js';
import { MAX_DESTINATARIOS } from './avisoAoSolicitante.js';

/**
 * O AVISO DE TROCA DE ETAPA AO SOLICITANTE — decidido e montado no SERVIDOR.
 *
 * ⚠️ ATÉ 02/12/2026 QUEM MANDAVA ERA O NAVEGADOR. O PATCH gravava a etapa e, depois da
 * resposta, a aba chamava `notifyTicketStatusChange`: se a aba fechasse, o aviso não
 * saía; se o envio falhasse, sobrava um `console.error`. E o conteúdo (assunto, html,
 * destinatário) vinha do cliente. Agora a transação que valida a transição cria um item
 * na outbox (`emailOutbox`), e o conteúdo nasce aqui, do documento relido no despacho.
 *
 * ⚠️ SÓ O SOLICITANTE. O cliente também tinha ramos para a Diretoria (etapas de
 * aprovação) e o Financeiro ("Aguardando pagamento"), e eles NUNCA disparavam — mas não
 * porque a tela não alcança essas etapas (a Gestão alcança: o EtapaModal oferece
 * `SELECTABLE_TICKET_STATUSES`). É que o envio inteiro só rodava com "avisar o
 * solicitante" ligado, e nessas etapas o aviso ao solicitante é bloqueado
 * (`avisoChegaAoSolicitante`): a Inbox as resolve como silenciosas e o EtapaModal manda
 * `avisarSolicitante && avisoChegaAoSolicitante`, que dá false. Corrigido pelo auditor
 * (02/12/2026) — a primeira versão deste comentário dava o motivo errado.
 *
 * Portar os dois ramos seria ligar um e-mail que nunca saiu — e o da Diretoria mandava
 * resumo, parecer e fotos para `directorEmails`, que o Gestor grava livre (seguranca,
 * R4). Se a Diretoria precisar ser avisada, é decisão de produto, não migração.
 */

export const INTERVALO_ENTRE_AVISOS_MS = 30 * 60 * 1000;
export { MAX_DESTINATARIOS };

// A regra de quem é avisado mora num módulo sem dependência de servidor, porque a
// tela também a usa. Ver o ⚠️ de lá.
export { avisoChegaAoSolicitante } from './avisoAoSolicitante.js';

/**
 * A lista que quem encerra conferiu no modal (`ListaDeDestinatarios`).
 *
 * ⚠️ RECUSA, NÃO LIMPA (seguranca, R1). Item com quebra de linha, vírgula ou `;` é
 * tentativa de enfiar cabeçalho ou segundo destinatário; "consertar" isso esconderia o
 * ataque e mandaria para um endereço que ninguém escolheu. Endereço de fora da OS é
 * permitido — é decisão de quem encerra — e fica na auditoria.
 */
export function validarDestinatarios(valor) {
  if (!Array.isArray(valor)) return { erro: 'destinatarios precisa ser uma lista.' };
  if (valor.length > MAX_DESTINATARIOS) {
    return { erro: `No máximo ${MAX_DESTINATARIOS} destinatários no aviso.` };
  }
  const lista = [];
  for (const item of valor) {
    if (typeof item !== 'string' || /[\r\n,;<>"]/.test(item)) {
      return { erro: 'Destinatário inválido no aviso.' };
    }
    const email = firstEmail(item);
    if (!email || !isValidEmail(email) || email !== item.trim().toLowerCase()) {
      return { erro: 'Destinatário inválido no aviso.' };
    }
    if (!lista.includes(email)) lista.push(email);
  }
  return { lista };
}

/**
 * QUANDO o aviso sai: no máximo um por OS a cada 30 minutos (decisão de 02/12/2026).
 *
 * `agendadoAte` é o horário do último aviso marcado nesta OS. Três casos:
 * - há um aviso marcado no futuro: este vai no MESMO horário, e no despacho só o da
 *   etapa em que a OS estiver sai — ir e voltar de etapa manda só o estado final;
 * - o último foi há 30 minutos ou mais: sai agora;
 * - foi há menos: marca para 30 minutos depois dele.
 *
 * Encerramento e cancelamento furam a fila e saem na hora: é o aviso que o solicitante
 * espera, e o de encerramento leva a avaliação.
 *
 * ⚠️ MAS SÓ UM POR JANELA (seguranca, R7). Furando sempre, encerrar → reabrir →
 * encerrar dava a um Gestor um e-mail por ciclo, cada um para até 10 endereços que ele
 * escolhe. `fechamentoAvisadoEm` guarda o último que furou; outro em menos de 30 min
 * entra na fila comum, e no despacho só o da etapa final sai.
 *
 * `enviarEm: null` = agora.
 */
export function agendarAviso({ agora, agendadoAte, fechamentoAvisadoEm = null, status }) {
  const ate = toDateOrNull(agendadoAte)?.getTime() || 0;
  const fechouEm = toDateOrNull(fechamentoAvisadoEm)?.getTime() || 0;
  const agoraMs = agora.getTime();
  const fecha = status === TICKET_STATUS.CLOSED || status === TICKET_STATUS.CANCELED;
  if (fecha && agoraMs - fechouEm >= INTERVALO_ENTRE_AVISOS_MS) {
    return { enviarEm: null, agendadoAte: new Date(Math.max(ate, agoraMs)), fechamentoAvisadoEm: agora };
  }
  const mantem = { fechamentoAvisadoEm: fechouEm ? new Date(fechouEm) : null };
  if (ate > agoraMs) return { enviarEm: new Date(ate), agendadoAte: new Date(ate), ...mantem };
  if (agoraMs - ate >= INTERVALO_ENTRE_AVISOS_MS) return { enviarEm: null, agendadoAte: agora, ...mantem };
  const vez = new Date(ate + INTERVALO_ENTRE_AVISOS_MS);
  return { enviarEm: vez, agendadoAte: vez, ...mantem };
}

/**
 * O item ainda descreve a etapa em que a OS está? Senão ele é de uma transição velha.
 *
 * Sem isto, encerrar → reabrir → encerrar mandaria o 2º link de avaliação para a lista
 * escolhida no 1º encerramento (seguranca, R3). `etapa` e não `status`: o item da
 * outbox já usa `status` para o próprio estado (pending, sent…).
 */
export function avisoAindaVale(ticket, item) {
  const registrada = toDateOrNull(ticket?.etapaRegistradaEm)?.getTime();
  return ticket?.status === item?.etapa && registrada === Number(item?.etapaRegistradaEm);
}

// ── O texto ──────────────────────────────────────────────────────────────────────
// Portado de `src/services/ticketEmail.ts` sem mudar uma palavra: o solicitante recebe
// o mesmo e-mail de antes, só que montado aqui.

/**
 * Qual modelo de e-mail. Os `case` dos status não-canônicos ficam: a API aceita PATCH
 * com qualquer status válido (importação, script), e o texto deles já foi revisado.
 */
function gatilhoDaEtapa(status) {
  switch (status) {
    case TICKET_STATUS.WAITING_TECH_OPINION: return 'EMAIL-TRIAGEM-EM-ANDAMENTO';
    case TICKET_STATUS.WAITING_SOLUTION_APPROVAL: return 'EMAIL-PARECER-TECNICO';
    case TICKET_STATUS.WAITING_BUDGET: return 'EMAIL-AGUARDANDO-ORCAMENTO';
    case TICKET_STATUS.WAITING_BUDGET_APPROVAL:
    case TICKET_STATUS.WAITING_CONTRACT_APPROVAL: return 'EMAIL-EM-APROVACAO';
    case TICKET_STATUS.WAITING_PRELIM_ACTIONS: return 'EMAIL-ACOES-PRELIMINARES';
    case TICKET_STATUS.IN_PROGRESS: return 'EMAIL-EXECUCAO-INICIADA';
    case TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL: return 'EMAIL-VALIDACAO-SOLICITANTE';
    case TICKET_STATUS.WAITING_PAYMENT: return 'EMAIL-AGUARDANDO-PAGAMENTO';
    case TICKET_STATUS.CLOSED: return 'EMAIL-OS-ENCERRADA';
    case TICKET_STATUS.CANCELED: return 'EMAIL-OS-CANCELADA';
    default: return null;
  }
}

function rotuloDaEtapa(status) {
  switch (status) {
    case TICKET_STATUS.NEW: return 'Solicitação registrada';
    case TICKET_STATUS.WAITING_TECH_OPINION: return 'Solicitação aceita para atendimento';
    case TICKET_STATUS.WAITING_SOLUTION_APPROVAL: return 'Plano técnico em avaliação';
    case TICKET_STATUS.WAITING_BUDGET:
    case TICKET_STATUS.WAITING_BUDGET_APPROVAL:
    case TICKET_STATUS.WAITING_CONTRACT_UPLOAD:
    case TICKET_STATUS.WAITING_CONTRACT_APPROVAL: return 'Planejamento administrativo em andamento';
    case TICKET_STATUS.WAITING_PRELIM_ACTIONS: return 'Obra em preparação';
    case TICKET_STATUS.IN_PROGRESS: return 'Execução iniciada';
    case TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL: return 'Execução concluída';
    case TICKET_STATUS.WAITING_PAYMENT: return 'Entrega validada';
    case TICKET_STATUS.CLOSED: return 'Obra concluída';
    case TICKET_STATUS.CANCELED: return 'Solicitação encerrada';
    default: return status || 'Atualização da solicitação';
  }
}

function textoDoAviso(status, corpo, motivoDoCancelamento) {
  const acompanhar = 'Acompanhar solicitação';
  switch (status) {
    case TICKET_STATUS.WAITING_TECH_OPINION:
      return { title: 'Solicitação aceita para atendimento', intro: 'Sua solicitação foi aceita pela equipe e seguirá para o plano técnico.', ctaLabel: acompanhar };
    case TICKET_STATUS.WAITING_SOLUTION_APPROVAL:
      return { title: 'Plano técnico em avaliação', intro: 'O parecer técnico foi consolidado e está em avaliação da diretoria.', ctaLabel: acompanhar };
    case TICKET_STATUS.WAITING_BUDGET:
    case TICKET_STATUS.WAITING_BUDGET_APPROVAL:
    case TICKET_STATUS.WAITING_CONTRACT_UPLOAD:
    case TICKET_STATUS.WAITING_CONTRACT_APPROVAL:
      return { title: 'Planejamento administrativo em andamento', intro: 'Sua OS está em preparação administrativa para execução.', ctaLabel: acompanhar };
    case TICKET_STATUS.WAITING_PRELIM_ACTIONS:
      return { title: 'Obra em preparação', intro: 'A equipe está concluindo as preparações para iniciar a execução.', ctaLabel: acompanhar };
    case TICKET_STATUS.IN_PROGRESS:
      return { title: 'Execução da obra iniciada', intro: 'A obra foi iniciada pela equipe técnica.', ctaLabel: 'Acompanhar execução' };
    case TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL:
      return { title: 'Execução concluída', intro: 'A obra foi concluída. Confirme a entrega no link para seguir com o encerramento.', ctaLabel: 'Avaliar e confirmar entrega' };
    case TICKET_STATUS.CLOSED:
      // O botão leva à avaliação: quem monta o link é o `handleSend` (mail.js).
      return { title: 'Obra concluída e encerrada', intro: 'Sua solicitação foi concluída. Conte para a gente: o serviço resolveu?', ctaLabel: 'Avaliar o serviço' };
    case TICKET_STATUS.CANCELED:
      return { title: 'Solicitação encerrada', intro: motivoDoCancelamento || corpo, ctaLabel: 'Ver atualização' };
    default:
      return { title: 'Atualização da solicitação', intro: corpo, ctaLabel: 'Ver atualização' };
  }
}

/** O motivo do cancelamento, lido da entrada "OS cancelada ... Motivo: X" mais recente. */
function motivoDoCancelamento(historico) {
  const itens = Array.isArray(historico) ? historico : [];
  for (let i = itens.length - 1; i >= 0; i -= 1) {
    const texto = String(itens[i]?.text || '').trim();
    if (!texto || !/OS cancelada/i.test(texto)) continue;
    const motivo = texto.match(/Motivo:\s*(.+)$/i)?.[1]?.trim();
    return motivo || texto;
  }
  return null;
}

/**
 * ⚠️ O MOTIVO VAI AO SOLICITANTE, MAS NÃO COMO LINK (seguranca, R5; decisão do Chefe).
 * Quem cancela digita o motivo, e o corpo do e-mail passa por `linkifyEscaped`: uma URL
 * ali virava link clicável num e-mail com a cara do sistema — o formato de phishing. O
 * motivo não é recusado (a URL pode ser legítima); sai desarmado: `https[:]//evil[.]com`.
 *
 * ⚠️ SEM `\b` NO ESQUEMA (auditor, bloqueio da F2.0): `xhttps://evil` não tem fronteira de
 * palavra antes do `h`, passava inteiro, e o `linkifyEscaped` achava o `https://` no meio.
 * ⚠️ E O DOMÍNIO SEM ESQUEMA TAMBÉM: `christus-boleto.com/2via` o Gmail e o Outlook
 * linkificam sozinhos. Todo ponto entre letra/dígito/hífen e uma LETRA vira `[.]` — o lado
 * direito de um domínio é sempre letra; número com ponto (`R$ 12.480`, `3.2`) fica intacto.
 */
function semLink(texto) {
  return texto
    .replace(/(?:https?|ftp):\/\//gi, esquema => esquema.replace('://', '[:]//'))
    .replace(/(?<=[\p{L}\p{N}-])\.(?=\p{L})/gu, '[.]');
}

function resumoDaGarantia(ticket) {
  const inicio = toDateOrNull(ticket?.guarantee?.startAt);
  const fim = toDateOrNull(ticket?.guarantee?.endAt);
  if (!inicio || !fim) return 'Não informada';
  const data = fim.toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
  return `${ticket.guarantee.months} mês(es) - até ${data}`;
}

/**
 * O corpo que o `handleSend` recebe para este aviso — o mesmo formato que o cliente
 * mandava, agora sem nada vindo dele. `null` quando não há para quem mandar.
 */
export function montarAvisoAoSolicitante(ticket, item, { baseUrl, regions = [], sites = [] }) {
  const status = String(ticket?.status || '');
  const anterior = String(item?.previousStatus || '');
  const destinatarios = Array.isArray(item?.destinatarios) ? item.destinatarios : null;
  const toEmail = destinatarios
    ? destinatarios.join(', ')
    : String(ticket?.requesterEmail || '').trim();
  if (!toEmail) return null;

  // O item da ação `trocar-etapa` traz o motivo em campo próprio; o do PATCH, não — para
  // ele continua valendo a leitura do histórico.
  const motivoBruto = status === TICKET_STATUS.CANCELED
    ? (typeof item?.motivo === 'string' && item.motivo.trim() ? item.motivo.trim() : motivoDoCancelamento(ticket?.history))
    : null;
  const motivo = motivoBruto ? semLink(motivoBruto) : null;
  const corpo = motivo || `Status alterado de "${anterior}" para "${status}".`;
  const trackingUrl = `${baseUrl}/?tracking=${encodeURIComponent(String(ticket?.trackingToken || ''))}`;
  const texto = textoDoAviso(status, corpo, motivo);
  const regiao = resolveTicketRegion(ticket, regions, sites);
  const sede = resolveTicketSite(ticket, sites);

  return {
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken,
    toEmail,
    // A lista conferida no modal é EXATA: sem somar as cópias da OS, "tirar" um
    // endereço não tiraria nada.
    ...(destinatarios ? { ccEmail: '', overrideConversationCopies: true } : {}),
    trigger: gatilhoDaEtapa(status) || 'EMAIL-NOVA-MENSAGEM',
    variables: {
      requester: { name: ticket.requester, email: ticket.requesterEmail || '' },
      ticket: {
        id: ticket.id,
        subject: ticket.subject,
        status,
        region: regiao?.name || ticket.region || 'Não definida',
        sede: sede ? sede.code || sede.name : ticket.sede || 'Não definida',
        sector: ticket.sector,
        location: ticket.location || '',
        macroService: ticket.macroServiceName || '',
        service: ticket.serviceCatalogName || '',
      },
      tracking: { url: trackingUrl },
      guarantee: { summary: resumoDaGarantia(ticket) },
      previousStatus: anterior,
      currentStatus: status,
      director: { summary: '' },
      message: { sender: 'Sistema Serv3', body: corpo },
    },
    templateData: {
      title: texto.title,
      intro: texto.intro,
      ticketSubject: ticket.subject,
      status: rotuloDaEtapa(status),
      ctaUrl: trackingUrl,
      ctaLabel: texto.ctaLabel,
    },
  };
}
