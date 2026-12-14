import { useRef } from 'react';
import { useApp } from '../context/AppContext';
import { executarAcao, novaChave, type AvisoDaAcao, type DadosPorAcao } from '../services/acoesDaOsApi';
import { entregarAvisoAgora } from '../services/ticketsApi';

/**
 * `incerto`: a gravação PODE ter acontecido (rede caiu, ou a chave já gravou outro pedido).
 * `codigo` é o do servidor (`CODIGOS_DE_RECUSA_DA_ACAO`), para a tela dizer a frase dela.
 */
export type ResultadoDaAcaoComChave =
  | { ok: true; avisoDeEtapa?: AvisoDaAcao }
  | { ok: false; incerto: boolean; status: number; codigo: string | null; erro: string };

/**
 * AS AÇÕES DA F3.5 (`aceitar`, `corrigir-local`) com as garantias da `useTrocaDeEtapa`:
 *
 *  · CHAVE POR TENTATIVA (`aceite-<uuid>`, `local-<uuid>`): nasce no primeiro clique e fica
 *    até o sucesso. Clique repetido ou rede que reenvia chegam com a mesma chave, e o
 *    servidor responde `repetida` em vez de gravar duas vezes. Trocar de OS descarta a chave.
 *    Recusa certa (400/409 com código) não gravou nada: a mesma chave segue valendo.
 *  · `chave-em-uso`: a 1ª tentativa PASSOU e só a resposta se perdeu. A próxima precisa de
 *    chave nova e da OS recarregada; a tela não pode dizer "não gravou".
 *  · A OS devolvida entra na tela (`aplicarOsDaAcao`) e o aviso, se houver, sai já.
 */
export function useAcaoComChave<A extends 'aceitar' | 'corrigir-local'>(acao: A, prefixo: 'aceite' | 'local') {
  const { aplicarOsDaAcao, refreshTickets } = useApp();
  const tentativa = useRef<{ osId: string; chave: string } | null>(null);

  return async (osId: string, dados: DadosPorAcao[A]): Promise<ResultadoDaAcaoComChave> => {
    if (tentativa.current?.osId !== osId) tentativa.current = { osId, chave: novaChave(prefixo) };
    const { chave } = tentativa.current;
    const r = await executarAcao(osId, acao, chave, dados);

    if (r.ok === true) {
      tentativa.current = null;
      aplicarOsDaAcao(r.ticket);
      if (r.avisoDeEtapa && 'agora' in r.avisoDeEtapa && r.avisoDeEtapa.agora) void entregarAvisoAgora(osId, r.avisoDeEtapa.outboxKey);
      return { ok: true, ...(r.avisoDeEtapa ? { avisoDeEtapa: r.avisoDeEtapa } : {}) };
    }
    if (r.codigo === 'chave-em-uso') {
      tentativa.current = null;
      void refreshTickets({ silent: true });
      return { ok: false, incerto: true, status: r.status, codigo: r.codigo, erro: r.error };
    }
    if (r.status === 409) void refreshTickets({ silent: true });
    if (r.status === 0) {
      void refreshTickets({ silent: true });
      return { ok: false, incerto: true, status: 0, codigo: null, erro: r.error };
    }
    return { ok: false, incerto: false, status: r.status, codigo: r.codigo, erro: r.error };
  };
}
