import type { Ticket } from '../types';

/**
 * QUANDO BUSCAR A PRIMEIRA PÁGINA DO HISTÓRICO DE UMA OS — a regra e o adiamento.
 *
 * A lista do servidor traz só uma janela do histórico embutido (as últimas 50). Na OS
 * migrada (`historySubcollectionReady`), o histórico completo mora na subcoleção e vem
 * por página; `historyPagination` diz que a primeira página já chegou.
 */
export type OsDoHistorico = Pick<Ticket, 'historySubcollectionReady' | 'historyPagination'>;

/** A regra única: a Caixa (`AppContext`) e a Gestão perguntam aqui. */
export function precisaDaPrimeiraPagina(os: OsDoHistorico | null | undefined): boolean {
  return Boolean(os?.historySubcollectionReady && !os.historyPagination);
}

export const ATRASO_DO_HISTORICO_MS = 300;

/**
 * ⚠️ ADIADO, PORQUE J/K ANDA UMA OS POR TECLA. Sem o atraso, segurar o J numa lista de
 * 40 OS dispararia 40 pedidos ao servidor, um por OS que só passou pela tela. Só busca
 * a OS em que a pessoa PAROU: mirar outra antes do prazo cancela a anterior.
 *
 * O mesmo id já no ar não sai de novo (voltar a ela com K antes da resposta). `buscar`
 * cuida dos próprios erros; uma rejeição aqui só libera o id.
 */
export function criarGatilhoDoHistorico(buscar: (id: string) => Promise<unknown>, atrasoMs = ATRASO_DO_HISTORICO_MS) {
  let pendente: ReturnType<typeof setTimeout> | null = null;
  const noAr = new Set<string>();
  const cancelar = () => {
    if (pendente) clearTimeout(pendente);
    pendente = null;
  };
  return {
    /** A OS que a tela mostra agora (`null` = nenhuma, ou nenhuma que precise). */
    mirar(id: string | null) {
      cancelar();
      if (!id || noAr.has(id)) return;
      pendente = setTimeout(() => {
        pendente = null;
        noAr.add(id);
        void Promise.resolve()
          .then(() => buscar(id))
          .catch(() => undefined)
          .finally(() => noAr.delete(id));
      }, atrasoMs);
    },
    parar: cancelar,
  };
}
