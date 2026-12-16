import { TICKET_STATUS } from '../constants/ticketStatus';
import { repairMojibake } from './text';

/**
 * O NOME PÚBLICO DA ETAPA — o que quem pediu a manutenção lê, no lugar do status interno.
 *
 * Saiu do `TrackingView` na F3.11: a lista "Minhas solicitações" precisa dizer a MESMA
 * coisa que a página de acompanhamento que ela abre. Duas cópias do mapa divergiriam na
 * primeira etapa nova, e a pessoa leria um nome na lista e outro ao abrir a OS.
 */
export function getPublicStatusLabel(status: string) {
  const cleanStatus = repairMojibake(status);
  switch (cleanStatus) {
    case TICKET_STATUS.NEW:
      return 'Solicitação registrada';
    case TICKET_STATUS.WAITING_TECH_OPINION:
      return 'Solicitação aceita para atendimento';
    case TICKET_STATUS.WAITING_SOLUTION_APPROVAL:
      return 'Plano técnico em avaliação';
    case TICKET_STATUS.WAITING_BUDGET:
    case TICKET_STATUS.WAITING_BUDGET_APPROVAL:
    case TICKET_STATUS.WAITING_CONTRACT_UPLOAD:
    case TICKET_STATUS.WAITING_CONTRACT_APPROVAL:
      return 'Planejamento administrativo';
    case TICKET_STATUS.WAITING_PRELIM_ACTIONS:
      return 'Ações preliminares';
    case TICKET_STATUS.WAITING_EXECUTION:
      return 'Aguardando execução';
    case TICKET_STATUS.IN_PROGRESS:
      return 'Execução iniciada';
    case TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL:
      return 'Execução concluída';
    case TICKET_STATUS.WAITING_PAYMENT:
      return 'Entrega validada';
    case TICKET_STATUS.CLOSED:
      return 'Obra concluída';
    case TICKET_STATUS.CANCELED:
      return 'Solicitação encerrada';
    default:
      return cleanStatus || 'Atualização';
  }
}

/** Os nomes públicos na ordem do caminho da OS (o filtro de etapa segue esta ordem). */
export const ORDEM_DAS_ETAPAS_PUBLICAS = [
  'Solicitação registrada',
  'Solicitação aceita para atendimento',
  'Plano técnico em avaliação',
  'Planejamento administrativo',
  'Ações preliminares',
  'Aguardando execução',
  'Execução iniciada',
  'Execução concluída',
  'Entrega validada',
  'Obra concluída',
  'Solicitação encerrada',
];
