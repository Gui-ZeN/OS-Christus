import { useRef } from 'react';
import { useApp } from '../context/AppContext';
import { executarAcao, novaChave, type DadosDaEscrita, type EmailDaEscrita } from '../services/acoesDaOsApi';
import type { Ticket } from '../types';

/** O mesmo teto do servidor (F2.2a, M6). Acima dele a tela avisa e não manda — nada é cortado. */
export const TETO_DO_TEXTO = 5000;
/** A partir daqui o campo mostra a conta (Caixa e Gestão nova): longe do teto, nada. */
export const AVISAR_DO_TETO_A_PARTIR_DE = Math.floor(TETO_DO_TEXTO * 0.9);

export const AVISO_ESCRITA_ANTERIOR_GRAVADA =
  'Uma tentativa anterior desta mensagem já foi gravada. Confira o histórico da OS antes de enviar de novo.';
export const AVISO_ESCRITA_SEM_RESPOSTA =
  'O servidor não respondeu, e a mensagem pode ter sido gravada. Confira o histórico da OS e, se ela não estiver lá, envie de novo.';
/** O 429 `limite-de-respostas` (F2.2b-1): nada foi gravado, e a mesma chave serve depois. */
export const AVISO_LIMITE_DE_RESPOSTAS = 'Limite de respostas por e-mail atingido. Aguarde alguns minutos.';

/** "O texto tem 5.230 caracteres; o limite é 5.000." — ou `null` se cabe. */
export function textoPassaDoTeto(texto: string): string | null {
  if (texto.length <= TETO_DO_TEXTO) return null;
  return `O texto tem ${texto.length.toLocaleString('pt-BR')} caracteres; o limite é ${TETO_DO_TEXTO.toLocaleString('pt-BR')}. Encurte e envie de novo — nada foi gravado.`;
}

/**
 * `ticket` é a OS como o servidor a deixou. `email` é o item que o servidor enfileirou
 * na resposta ao solicitante (ausente na nota interna).
 * `incerto` = a mensagem PODE ter sido gravada; a tela mostra `mensagem` como está e
 * mantém o texto.
 */
export type ResultadoDaEscrita =
  | { ok: true; ticket: Ticket; email?: EmailDaEscrita }
  | { ok: false; incerto: boolean; mensagem: string };

/**
 * ESCREVER NA OS PELA AÇÃO DO SERVIDOR (F2.2a) — nota interna e resposta ao solicitante,
 * na Caixa e na Gestão. O molde é o do `useTrocaDeEtapa`.
 *
 * ⚠️ POR QUE SAIU DO PATCH. A nota levava junto urgência, equipe, diretores e a lista de
 * anexos montados quando a OS foi aberta: desfazia o que outra pessoa mudou nesse
 * meio-tempo, e um anexo que outra pessoa subiu depois SUMIA da OS. Aqui vai só o texto
 * e os anexos DESTA mensagem; o servidor acrescenta.
 *
 * CHAVE POR TENTATIVA, POR OS: nasce no primeiro envio e fica até o sucesso. Clique
 * repetido ou rede que reenvia chegam com a mesma chave, e o servidor responde `repetida`
 * em vez de gravar duas vezes.
 *
 * ⚠️ `chaves` (12/2026, auditoria da F2.1c): era UMA chave, descartada ao trocar de OS.
 * Na Gestão nova o rascunho sobrevive a J/K e a fechar o painel, e a chave não: resposta
 * perdida na A, ida à B e volta, e o reenvio da A gravava a entrada DUAS vezes. Quem
 * guarda o rascunho passa aqui onde guardar a chave, para ela viver o mesmo tanto.
 */
export function useEscrever(chaves?: Map<string, string>) {
  const { aplicarOsDaAcao, refreshTickets } = useApp();
  const propria = useRef<Map<string, string>>(new Map());
  const mapa = chaves ?? propria.current;

  return async (osId: string, dados: DadosDaEscrita): Promise<ResultadoDaEscrita> => {
    const chave = mapa.get(osId) ?? novaChave('nota');
    mapa.set(osId, chave);
    const r = await executarAcao(osId, 'escrever', chave, dados);

    if (r.ok === true) {
      mapa.delete(osId);
      aplicarOsDaAcao(r.ticket);
      return { ok: true, ticket: r.ticket, ...(r.email ? { email: r.email } : {}) };
    }
    if (r.codigo === 'limite-de-respostas') return { ok: false, incerto: false, mensagem: AVISO_LIMITE_DE_RESPOSTAS };
    // ⚠️ A chave já gravou OUTRO pedido: a 1ª tentativa passou e só a resposta se perdeu
    // (o texto ou os anexos mudaram entre as duas). A próxima precisa de chave nova.
    if (r.codigo === 'chave-em-uso') {
      mapa.delete(osId);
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
