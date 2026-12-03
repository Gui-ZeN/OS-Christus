import { useRef } from 'react';
import { useApp } from '../context/AppContext';
import { executarAcao, novaChave, type DadosDaEscrita } from '../services/acoesDaOsApi';
import type { Ticket } from '../types';

/** O mesmo teto do servidor (F2.2a, M6). Acima dele a tela avisa e não manda — nada é cortado. */
export const TETO_DO_TEXTO = 5000;

export const AVISO_ESCRITA_ANTERIOR_GRAVADA =
  'Uma tentativa anterior desta mensagem já foi gravada. Confira o histórico da OS antes de enviar de novo.';
export const AVISO_ESCRITA_SEM_RESPOSTA =
  'O servidor não respondeu, e a mensagem pode ter sido gravada. Confira o histórico da OS e, se ela não estiver lá, envie de novo.';

/** "O texto tem 5.230 caracteres; o limite é 5.000." — ou `null` se cabe. */
export function textoPassaDoTeto(texto: string): string | null {
  if (texto.length <= TETO_DO_TEXTO) return null;
  return `O texto tem ${texto.length.toLocaleString('pt-BR')} caracteres; o limite é ${TETO_DO_TEXTO.toLocaleString('pt-BR')}. Encurte e envie de novo — nada foi gravado.`;
}

/**
 * `ticket` é a OS como o servidor a deixou: é dela que o e-mail tira destinatários e
 * diretores. `incerto` = a mensagem PODE ter sido gravada; a tela mostra `mensagem` como
 * está e mantém o texto.
 */
export type ResultadoDaEscrita = { ok: true; ticket: Ticket } | { ok: false; incerto: boolean; mensagem: string };

/**
 * ESCREVER NA OS PELA AÇÃO DO SERVIDOR (F2.2a) — nota interna, resposta ao solicitante e
 * mensagem à Diretoria, na Caixa e na Gestão. O molde é o do `useTrocaDeEtapa`.
 *
 * ⚠️ POR QUE SAIU DO PATCH. A nota levava junto urgência, equipe, diretores e a lista de
 * anexos montados quando a OS foi aberta: desfazia o que outra pessoa mudou nesse
 * meio-tempo, e um anexo que outra pessoa subiu depois SUMIA da OS. Aqui vai só o texto
 * e os anexos DESTA mensagem; o servidor acrescenta.
 *
 * CHAVE POR TENTATIVA: nasce no primeiro envio e fica até o sucesso. Clique repetido ou
 * rede que reenvia chegam com a mesma chave, e o servidor responde `repetida` em vez de
 * gravar duas vezes. Trocar de OS descarta a chave.
 */
export function useEscrever() {
  const { aplicarOsDaAcao, refreshTickets } = useApp();
  const tentativa = useRef<{ osId: string; chave: string } | null>(null);

  return async (osId: string, dados: DadosDaEscrita): Promise<ResultadoDaEscrita> => {
    if (tentativa.current?.osId !== osId) tentativa.current = { osId, chave: novaChave('nota') };
    const r = await executarAcao(osId, 'escrever', tentativa.current.chave, dados);

    if (r.ok === true) {
      tentativa.current = null;
      aplicarOsDaAcao(r.ticket);
      return { ok: true, ticket: r.ticket };
    }
    // ⚠️ A chave já gravou OUTRO pedido: a 1ª tentativa passou e só a resposta se perdeu
    // (o texto ou os anexos mudaram entre as duas). A próxima precisa de chave nova.
    if (r.codigo === 'chave-em-uso') {
      tentativa.current = null;
      void refreshTickets({ silent: true });
      return { ok: false, incerto: true, mensagem: AVISO_ESCRITA_ANTERIOR_GRAVADA };
    }
    // Sem resposta: a chave fica — repetir o MESMO pedido é seguro (`repetida`).
    if (r.status === 0) {
      void refreshTickets({ silent: true });
      return { ok: false, incerto: true, mensagem: AVISO_ESCRITA_SEM_RESPOSTA };
    }
    return { ok: false, incerto: false, mensagem: r.error };
  };
}
