import { TICKET_STATUS } from './statusFlow.js';

/**
 * Teto da lista que quem encerra confere no modal (seguranca, R1). Mora aqui, e não em
 * `avisoDeEtapa.js`, pelo mesmo motivo da regra abaixo: a tela também usa — para não
 * deixar passar do teto, em vez de descobrir no 400 do servidor.
 */
export const MAX_DESTINATARIOS = 10;

/**
 * Esta troca de etapa gera aviso ao solicitante?
 *
 * ⚠️ MÓDULO PRÓPRIO DE PROPÓSITO: a tela importa esta regra (para perguntar antes de
 * oferecer o checkbox "avisar quem abriu"), então nada aqui pode puxar código de
 * servidor. Em 02/12/2026 ela morava em `avisoDeEtapa.js`, que importa `dates.js` →
 * `firebase-admin`; no navegador isso derrubou a Caixa de Entrada inteira, e só o E2E
 * viu — os testes unitários rodam em Node. Importe só `statusFlow.js` aqui.
 *
 * As etapas bloqueadas são internas: o solicitante não tem o que fazer com "entrou em
 * orçamento", e avisar a cada degrau transforma a OS em spam.
 */
export function avisoChegaAoSolicitante(ticket, status, previousStatus) {
  if (status === TICKET_STATUS.WAITING_TECH_OPINION) {
    return previousStatus === TICKET_STATUS.NEW;
  }
  const bloqueadas = new Set([
    TICKET_STATUS.WAITING_SOLUTION_APPROVAL,
    TICKET_STATUS.WAITING_BUDGET,
    TICKET_STATUS.WAITING_BUDGET_APPROVAL,
    TICKET_STATUS.WAITING_CONTRACT_UPLOAD,
    TICKET_STATUS.WAITING_CONTRACT_APPROVAL,
    // Espera interna: o solicitante é avisado quando a execução começa de fato.
    TICKET_STATUS.WAITING_EXECUTION,
    TICKET_STATUS.WAITING_PAYMENT,
  ]);
  if (bloqueadas.has(status)) return false;

  const voltandoDaAprovacaoParaExecucao =
    status === TICKET_STATUS.IN_PROGRESS &&
    previousStatus === TICKET_STATUS.WAITING_BUDGET_APPROVAL &&
    Boolean(ticket?.executionProgress?.startedAt);
  return !voltandoDaAprovacaoParaExecucao;
}
