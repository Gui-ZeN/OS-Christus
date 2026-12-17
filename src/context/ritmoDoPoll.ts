/**
 * O RITMO DO POLL DAS OS (cortes de leitura de 16/12/2026, virada F3.12).
 *
 * Plano Spark: 50 mil leituras/dia, e o Firestore cobra uma por documento devolvido. A
 * estimativa para depois da virada era de 60–130 mil/dia. As regras daqui são as do
 * `AppContext`, separadas para o relógio poder ser testado sem montar React.
 */

/** O delta (só o que mudou desde o último `serverTime`): perto de zero leitura por ciclo. */
export const INTERVALO_DO_POLL_MS = 30_000;

/**
 * A cada quanto o poll troca o delta por uma carga COMPLETA, só para notar OS apagada ou
 * que saiu do escopo — o delta por `updatedAt` não enxerga documento apagado.
 *
 * ⚠️ Era 5 min, virou 30 min em 25/09/2026 e virou 2 h em 16/12/2026. Cada carga completa
 * relê TODAS as OS do escopo (~330 leituras para o Admin): em 30 min eram ~5,3 mil
 * leituras por aba aberta num dia de 8 h (em 2 h, ~1,3 mil), só para notar exclusão,
 * que é rara. O preço:
 * uma OS apagada por OUTRA pessoa pode continuar na aba já aberta por até 2 h. Quem
 * exclui não paga esse preço — a Gestão pede a carga completa logo depois de excluir.
 */
export const INTERVALO_DA_RECONCILIACAO_MS = 2 * 60 * 60_000;

/**
 * ⚠️ Sem interação por este tempo, o poll para MESMO COM A ABA À VISTA: a aba esquecida
 * aberta na mesa a noite inteira lia a cada 30 s e reconciliava a cada ciclo da regra
 * acima, para ninguém. Na primeira interação o delta sai na hora e o ritmo volta.
 */
export const LIMITE_DE_INATIVIDADE_MS = 12 * 60_000;

/** Carga completa: na abertura de tela (não silenciosa), sem `since` ou com a reconciliação vencida. */
export function deveFazerCargaCompleta({
  silencioso,
  ultimoSync,
  ultimaCompletaEm,
  agora,
}: {
  silencioso: boolean;
  ultimoSync: string | null;
  ultimaCompletaEm: number;
  agora: number;
}): boolean {
  return !silencioso || !ultimoSync || agora - ultimaCompletaEm > INTERVALO_DA_RECONCILIACAO_MS;
}

// Teclado, mouse, toque, roda e rolagem; `focus` cobre a volta à janela pelo Alt+Tab.
const EVENTOS_DE_INTERACAO = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart', 'focus'] as const;

/**
 * Avisa quando a pessoa fica `limiteMs` sem interagir (`aoMudar(true)`) e quando volta
 * (`aoMudar(false)`, já na primeira interação).
 *
 * ⚠️ BARATO DE PROPÓSITO: o `pointermove` dispara dezenas de vezes por segundo. O
 * ouvinte é um só para todos os eventos, passivo, e só grava a hora — não rearma
 * relógio por evento. Um único `setTimeout` confere o prazo quando ele vence e, se
 * houve atividade no meio, se reagenda para o que falta.
 *
 * Escuta na fase de captura: `scroll` não sobe de uma lista rolável até a janela.
 */
export function vigiarInatividade(
  alvo: EventTarget,
  limiteMs: number,
  aoMudar: (ocioso: boolean) => void
): () => void {
  let ultimaAtividade = Date.now();
  let ocioso = false;
  let relogio: ReturnType<typeof setTimeout> | undefined;

  const conferir = () => {
    const falta = ultimaAtividade + limiteMs - Date.now();
    if (falta > 0) {
      relogio = setTimeout(conferir, falta);
      return;
    }
    ocioso = true;
    relogio = undefined;
    aoMudar(true);
  };

  const aoInteragir = () => {
    ultimaAtividade = Date.now();
    if (!ocioso) return;
    ocioso = false;
    relogio = setTimeout(conferir, limiteMs);
    aoMudar(false);
  };

  const opcoes: AddEventListenerOptions = { passive: true, capture: true };
  for (const tipo of EVENTOS_DE_INTERACAO) alvo.addEventListener(tipo, aoInteragir, opcoes);
  relogio = setTimeout(conferir, limiteMs);

  return () => {
    if (relogio !== undefined) clearTimeout(relogio);
    for (const tipo of EVENTOS_DE_INTERACAO) alvo.removeEventListener(tipo, aoInteragir, opcoes);
  };
}
