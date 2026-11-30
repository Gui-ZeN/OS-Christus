/**
 * A AVALIAÇÃO DO SOLICITANTE, depois de encerrar (decisão do dono, 30/11/2026).
 *
 * A confirmação de entrega antiga ("Aguardando aprovação da manutenção") saiu do
 * caminho com as seis etapas: "Concluída" grava "Encerrada" direto, e ninguém mais
 * passava por ela. Em vez de voltar a segurar a OS esperando o solicitante — que
 * muitas vezes não responde —, ele avalia DEPOIS: resolveu ou não, e um comentário
 * opcional. Não trava fluxo nenhum; serve para saber se a OS fechada resolveu.
 *
 * Uma vez só, e só com a OS Encerrada (Cancelada não é serviço entregue).
 */

import { TICKET_STATUS } from './statusFlow.js';

export const LIMITE_DO_COMENTARIO = 500;

/** A OS aceita avaliação agora? (o link vencido é conferido à parte, na rota). */
export function podeAvaliar(ticket) {
  return ticket?.status === TICKET_STATUS.CLOSED && !ticket?.avaliacao;
}

/**
 * O que veio do cliente, já no formato de gravar — ou `{ erro }`.
 *
 * Só `resolveu` (booleano de verdade) e `comentario` passam. A data é do servidor:
 * aceitar a do cliente deixaria avaliar "antes" de encerrar.
 */
export function lerAvaliacao(bruto) {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { erro: 'Avaliação inválida.' };
  if (typeof bruto.resolveu !== 'boolean') return { erro: 'Diga se o serviço resolveu.' };
  if (bruto.comentario != null && typeof bruto.comentario !== 'string') return { erro: 'Comentário inválido.' };
  const comentario = String(bruto.comentario || '').trim();
  if (comentario.length > LIMITE_DO_COMENTARIO) {
    return { erro: `O comentário passa de ${LIMITE_DO_COMENTARIO} caracteres.` };
  }
  return { avaliacao: { resolveu: bruto.resolveu, comentario } };
}

/** A entrada de histórico: quem lê a OS vê a avaliação na conversa. */
export function textoDaAvaliacao({ resolveu, comentario }) {
  const veredito = resolveu ? 'O serviço resolveu.' : 'O serviço NÃO resolveu.';
  return comentario ? `Avaliação do solicitante: ${veredito}\n\n${comentario}` : `Avaliação do solicitante: ${veredito}`;
}

/**
 * O placar das OS ENCERRADAS no recorte: quantas foram avaliadas e quantas resolveram.
 * Cancelada fica fora da base — não há serviço para avaliar.
 */
export function placarDasAvaliacoes(tickets = []) {
  const encerradas = tickets.filter(ticket => ticket?.status === TICKET_STATUS.CLOSED);
  const avaliadas = encerradas.filter(ticket => typeof ticket.avaliacao?.resolveu === 'boolean');
  const resolveram = avaliadas.filter(ticket => ticket.avaliacao.resolveu).length;
  return {
    encerradas: encerradas.length,
    avaliadas: avaliadas.length,
    resolveram,
    naoResolveram: avaliadas.length - resolveram,
  };
}
