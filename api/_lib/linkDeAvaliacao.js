/**
 * O LINK PRÓPRIO DA AVALIAÇÃO (decisão do dono, 01/12/2026).
 *
 * O e-mail de encerramento vai para quem quem encerrou escolheu — às vezes não é o
 * solicitante (a infra abre a OS pela sede). Com o link de acompanhamento, essa pessoa
 * via a OS inteira: histórico, mensagens, anexos. O link de avaliação abre SÓ o
 * formulário, e os dois tokens não se trocam.
 *
 * Arquivo só do servidor: `node:crypto` não pode ir para o código da tela.
 *
 * O token fica em texto no banco pelo mesmo motivo do de acompanhamento
 * (validadeDoAcompanhamento.js): o servidor remonta o link no reenvio e no botão da
 * página de acompanhamento. Tem 128 bits e vale uma avaliação só.
 */

import { randomBytes } from 'node:crypto';
import { TICKET_STATUS } from './statusFlow.js';

const FORMATO = /^aval_[0-9a-f]{32}$/;

/** Confere o formato ANTES de consultar: tipo errado não pode virar "[object Object]". */
export function tokenDeAvaliacaoValido(valor) {
  return typeof valor === 'string' && FORMATO.test(valor);
}

/**
 * O token da OS, criado na primeira vez que alguém precisa dele.
 *
 * Só nasce para OS Encerrada e ainda sem avaliação. Em transação, para dois envios
 * simultâneos não gravarem tokens diferentes. Grava SÓ o token: mexer em `updatedAt`
 * esticaria o prazo do link das OS antigas, que conta dele quando falta data de
 * encerramento (validadeDoAcompanhamento.js).
 *
 * @returns {Promise<string|null>}
 */
export async function garantirTokenDeAvaliacao(db, ref, dadosLidos = null) {
  if (dadosLidos && tokenDeAvaliacaoValido(dadosLidos.avaliacaoToken)) return dadosLidos.avaliacaoToken;
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const data = snap.data() || {};
    if (tokenDeAvaliacaoValido(data.avaliacaoToken)) return data.avaliacaoToken;
    if (data.status !== TICKET_STATUS.CLOSED || data.avaliacao) return null;
    const token = `aval_${randomBytes(16).toString('hex')}`;
    tx.set(ref, { avaliacaoToken: token }, { merge: true });
    return token;
  });
}

/**
 * O endereço do link. Só https: um endereço-base errado mandaria o token para outro
 * host. O padrão é o domínio de produção (o mesmo que os workflows usam).
 */
export function linkDeAvaliacao(token) {
  const base = String(process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || 'https://serv3.vercel.app')
    .trim()
    .replace(/\/+$/, '');
  if (!/^https:\/\/[^/?#\s]+$/.test(base) || !tokenDeAvaliacaoValido(token)) return null;
  return `${base}/?avaliar=${token}`;
}
