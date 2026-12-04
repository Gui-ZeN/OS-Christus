import type { Ticket } from '../../types';

/**
 * QUEM RECEBE CADA E-MAIL — a decisão mais cara do sistema, e a menos testada.
 *
 * Saiu de dentro do `ticketEmail.ts` (870 linhas, 3,7% de cobertura) porque ali
 * estas regras só eram alcançáveis disparando um envio de verdade. E-mail é a saída
 * inteira do produto: errar aqui não deixa a tela feia — manda informação de OS
 * para quem não devia, ou não manda para quem esperava.
 *
 * Sem I/O: recebe a OS e responde endereços.
 *
 * ⚠️ As regras da Diretoria (cópia, destino, rede de diretores ativos, resolução por
 * id) saíram em 04/12/2026 junto com o papel Diretor e a mensagem à Diretoria.
 */

/**
 * O endereço do solicitante, ou `null`.
 *
 * `null` e não string vazia: quem chama precisa DECIDIR o que fazer sem
 * destinatário, e string vazia atravessa um `if` como se fosse endereço.
 */
export function enderecoDoSolicitante(ticket: Pick<Ticket, 'requesterEmail'>): string | null {
  const email = String(ticket?.requesterEmail ?? '').trim();
  return email || null;
}
