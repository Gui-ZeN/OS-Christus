/** De quanto em quanto a Triagem aberta relê a fila. */
export const RECARGA_DA_FILA_MS = 60_000;

/**
 * A RECARGA DA FILA COM A TRIAGEM ABERTA: a cada 60 s e no foco da janela, só com a aba à
 * vista. Devolve o desligar.
 *
 * ⚠️ PARADA COM A PESSOA OCIOSA (`ocioso` do `AppContext`, como o contador do menu e o poll
 * das OS). Cada leitura da fila lê do Firestore todas as pendentes, e a Triagem esquecida
 * aberta pagava isso a cada minuto o dia inteiro. `voltando`: a tela acaba de sair do
 * ocioso, então relê na hora, sem esperar o próximo minuto.
 */
export function ligarRecargaDaFila(
  recarregar: () => void,
  { ocioso, voltando }: { ocioso: boolean; voltando: boolean },
  janela: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = window,
  visivel: () => boolean = () => document.visibilityState === 'visible'
): () => void {
  if (ocioso) return () => {};
  const silenciosa = () => {
    if (visivel()) recarregar();
  };
  if (voltando) silenciosa();
  const relogio = setInterval(silenciosa, RECARGA_DA_FILA_MS);
  janela.addEventListener('focus', silenciosa);
  return () => {
    clearInterval(relogio);
    janela.removeEventListener('focus', silenciosa);
  };
}
