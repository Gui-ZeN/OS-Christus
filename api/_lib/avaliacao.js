/**
 * A AVALIAÇÃO DO SOLICITANTE, depois de encerrar (decisão do dono, 30/11/2026).
 *
 * A confirmação de entrega antiga ("Aguardando aprovação da manutenção") saiu do
 * caminho com as seis etapas: "Concluída" grava "Encerrada" direto, e ninguém mais
 * passava por ela. Em vez de voltar a segurar a OS esperando o solicitante — que
 * muitas vezes não responde —, ele avalia DEPOIS. Não trava fluxo nenhum.
 *
 * O formulário (01/12/2026): nota geral de 1 a 5 (obrigatória), "resolveu?" (obrigatório,
 * é ele que avisa a equipe), quatro aspectos de 1 a 5 (opcionais) e comentário. Cada
 * pergunta obrigatória a mais derruba a taxa de resposta — por isso só duas.
 *
 * Uma vez só, e só com a OS Encerrada (Cancelada não é serviço entregue). Avaliação
 * gravada antes das notas (só `resolveu`) continua valendo; ela só não entra nas médias.
 */

import { TICKET_STATUS } from './statusFlow.js';

export const LIMITE_DO_COMENTARIO = 500;

/** Os aspectos, na ordem do formulário: chave gravada e rótulo da tela. */
export const ASPECTOS_DA_AVALIACAO = [
  ['qualidade', 'Qualidade do serviço'],
  ['prazo', 'Prazo'],
  ['atendimento', 'Atendimento'],
  ['organizacao', 'Organização e limpeza do local'],
];

const notaValida = valor => Number.isInteger(valor) && valor >= 1 && valor <= 5;

/** A OS aceita avaliação agora? (o link vencido é conferido à parte, na rota). */
export function podeAvaliar(ticket) {
  return ticket?.status === TICKET_STATUS.CLOSED && !ticket?.avaliacao;
}

/**
 * O que veio do cliente, já no formato de gravar — ou `{ erro }`.
 *
 * Só passam `nota`, `resolveu`, `aspectos` conhecidos e `comentario`, cada um no tipo
 * exato: "4" em texto ou 4.5 não viram nota. Aspecto desconhecido é descartado. A data
 * é do servidor: aceitar a do cliente deixaria avaliar "antes" de encerrar.
 */
export function lerAvaliacao(bruto) {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { erro: 'Avaliação inválida.' };
  if (!notaValida(bruto.nota)) return { erro: 'Dê uma nota de 1 a 5 ao serviço.' };
  if (typeof bruto.resolveu !== 'boolean') return { erro: 'Diga se o problema foi resolvido.' };
  if (bruto.aspectos != null && (typeof bruto.aspectos !== 'object' || Array.isArray(bruto.aspectos))) {
    return { erro: 'Aspectos inválidos.' };
  }
  const aspectos = {};
  for (const [chave] of ASPECTOS_DA_AVALIACAO) {
    const valor = bruto.aspectos?.[chave];
    if (valor == null) continue;
    if (!notaValida(valor)) return { erro: 'As notas dos aspectos vão de 1 a 5.' };
    aspectos[chave] = valor;
  }
  if (bruto.comentario != null && typeof bruto.comentario !== 'string') return { erro: 'Comentário inválido.' };
  const comentario = String(bruto.comentario || '').trim();
  if (comentario.length > LIMITE_DO_COMENTARIO) {
    return { erro: `O comentário passa de ${LIMITE_DO_COMENTARIO} caracteres.` };
  }
  return { avaliacao: { nota: bruto.nota, resolveu: bruto.resolveu, aspectos, comentario } };
}

/** A entrada de histórico: quem lê a OS vê a avaliação na conversa. */
export function textoDaAvaliacao({ nota, resolveu, aspectos = {}, comentario }) {
  const linhas = [
    `Avaliação do solicitante: nota ${nota}/5. ${resolveu ? 'O problema foi resolvido.' : 'O problema NÃO foi resolvido.'}`,
  ];
  const detalhes = ASPECTOS_DA_AVALIACAO.filter(([chave]) => aspectos[chave]).map(
    ([chave, rotulo]) => `${rotulo}: ${aspectos[chave]}/5`
  );
  if (detalhes.length) linhas.push(detalhes.join(' · '));
  if (comentario) linhas.push('', comentario);
  return linhas.join('\n');
}

const media = valores => (valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null);

/**
 * O placar das OS ENCERRADAS no recorte. Cancelada fica fora da base — não há serviço
 * para avaliar. Médias só sobre quem deu a nota: avaliação antiga (sem nota) e aspecto
 * deixado em branco não puxam a média para baixo.
 */
export function placarDasAvaliacoes(tickets = []) {
  const encerradas = tickets.filter(ticket => ticket?.status === TICKET_STATUS.CLOSED);
  const avaliadas = encerradas.filter(ticket => typeof ticket.avaliacao?.resolveu === 'boolean');
  const resolveram = avaliadas.filter(ticket => ticket.avaliacao.resolveu).length;
  const notas = avaliadas.map(ticket => ticket.avaliacao.nota).filter(notaValida);
  const aspectos = ASPECTOS_DA_AVALIACAO.map(([chave, rotulo]) => {
    const valores = avaliadas.map(ticket => ticket.avaliacao.aspectos?.[chave]).filter(notaValida);
    return { chave, rotulo, media: media(valores), respostas: valores.length };
  });
  return {
    encerradas: encerradas.length,
    avaliadas: avaliadas.length,
    resolveram,
    naoResolveram: avaliadas.length - resolveram,
    notaMedia: media(notas),
    comNota: notas.length,
    aspectos,
  };
}
