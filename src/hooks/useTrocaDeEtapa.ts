import { useRef } from 'react';
import { useApp } from '../context/AppContext';
import { executarAcao, novaChave, type DadosDaTrocaDeEtapa } from '../services/acoesDaOsApi';
import { entregarAvisoAgora } from '../services/ticketsApi';
import { etapaConhecida, etapaDe } from '../../api/_lib/etapas.js';

export const AVISO_ETAPA_MUDOU = 'Outra pessoa mudou a etapa. Confira e tente de novo.';
export const AVISO_TENTATIVA_ANTERIOR_GRAVADA =
  'Uma tentativa anterior já foi gravada. Confira a etapa e o histórico da OS antes de tentar de novo.';
/**
 * De Nova OS só se sai pelo Triar ou cancelando (F3.5, guarda G): a `trocar-etapa` recusa o
 * resto com `use-aceitar`. A Caixa e a Gestão antiga ainda oferecem o seletor de etapa.
 */
export const AVISO_USE_O_TRIAR =
  'Para tirar a OS de Nova OS, aceite pelo Triar da Gestão (ele pede equipe, urgência e local) ou cancele.';
export const AVISO_SEM_RESPOSTA =
  'O servidor não respondeu, e a troca pode ter sido gravada. Confira a etapa da OS e, se ela continuar a mesma, tente de novo.';

/**
 * `incerto`: a troca PODE ter acontecido (ou aconteceu). A tela mostra `mensagem` como
 * está, sem prefixo de "não mudou"; nos outros casos a recusa é certa.
 */
export type ResultadoDaTroca = { ok: true } | { ok: false; incerto: boolean; mensagem: string };

/**
 * TROCAR A ETAPA PELA AÇÃO DO SERVIDOR — o mesmo caminho na Caixa e na Gestão (F2.0b).
 *
 * Um lugar só porque as duas telas precisam das mesmas três garantias, e duas cópias
 * delas divergiriam em silêncio:
 *
 *  · CHAVE POR TENTATIVA: nasce no primeiro clique e fica até o sucesso. Clique repetido
 *    ou rede que reenvia chegam com a mesma chave, e o servidor responde `repetida` em vez
 *    de gravar duas vezes. Trocar de OS descarta a chave.
 *  · `de`: a etapa que a tela mostrava. Se outra pessoa mudou a OS nesse meio-tempo, o
 *    servidor recusa (409) em vez de passar por cima; a tela recarrega e quem chamou
 *    mantém o motivo digitado.
 *  · O HISTÓRICO É DO SERVIDOR: a tela não monta mais a entrada da troca.
 */
export function useTrocaDeEtapa() {
  const { aplicarOsDaAcao, refreshTickets } = useApp();
  const tentativa = useRef<{ osId: string; chave: string } | null>(null);

  return async (
    os: { id: string; status: string },
    dados: Omit<DadosDaTrocaDeEtapa, 'de'>
  ): Promise<ResultadoDaTroca> => {
    if (tentativa.current?.osId !== os.id) tentativa.current = { osId: os.id, chave: novaChave('etapa') };
    const { chave } = tentativa.current;
    // ⚠️ Status fora do mapa não tem etapa válida para mandar como `de` — o servidor o
    // recusaria e a OS ficaria presa nele. Sem `de`, a troca segue sem a pré-condição.
    const de = etapaConhecida(os.status) ? etapaDe(os.status) : undefined;
    const r = await executarAcao(os.id, 'trocar-etapa', chave, { ...dados, ...(de ? { de } : {}) });

    if (r.ok === true) {
      tentativa.current = null;
      aplicarOsDaAcao(r.ticket);
      // Pede a entrega já, sem esperar o cron; se se perder, o worker entrega.
      if (r.avisoDeEtapa && 'agora' in r.avisoDeEtapa && r.avisoDeEtapa.agora) void entregarAvisoAgora(os.id, r.avisoDeEtapa.outboxKey);
      return { ok: true };
    }
    // ⚠️ A CHAVE JÁ GRAVOU OUTRO PEDIDO: a 1ª tentativa PASSOU e só a resposta se perdeu
    // (auditor, 03/12). A etapa MUDOU — com o pedido da 1ª tentativa. Dizer "a etapa não
    // mudou" aqui é mentira; a próxima tentativa precisa de chave nova e da OS recarregada.
    if (r.codigo === 'chave-em-uso') {
      tentativa.current = null;
      void refreshTickets({ silent: true });
      return { ok: false, incerto: true, mensagem: AVISO_TENTATIVA_ANTERIOR_GRAVADA };
    }
    if (r.status === 409) void refreshTickets({ silent: true });
    // Sem resposta (rede): a troca pode ter sido gravada. A chave fica — repetir o MESMO
    // pedido é seguro (`repetida`) — e a frase não afirma o que não se sabe.
    if (r.status === 0) {
      void refreshTickets({ silent: true });
      return { ok: false, incerto: true, mensagem: AVISO_SEM_RESPOSTA };
    }
    return {
      ok: false,
      incerto: false,
      mensagem: r.codigo === 'etapa-mudou' ? AVISO_ETAPA_MUDOU : r.codigo === 'use-aceitar' ? AVISO_USE_O_TRIAR : r.error,
    };
  };
}
