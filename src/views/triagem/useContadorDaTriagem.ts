import { useEffect, useState } from 'react';
import { contarPendentesDaTriagem } from '../../services/droppedInboundApi';

/** `truncado`: o servidor parou no teto; o menu mostra "300+". */
export type ContagemDaTriagem = { pendentes: number; truncado: boolean };

/**
 * ⚠️ Era 60 s (F3.6); virou 5 min em 16/12/2026. Cada contagem lê do Firestore todas as
 * pendentes da fila (até 300, uma leitura cada — `pendentesVisiveis` em `api/mail.js`), e
 * o menu do topo fica aberto o dia inteiro em toda aba da moldura.
 * O número continua fresco onde importa: a recontagem no foco da janela (voltar à aba)
 * não mudou, e na própria Triagem o número é o da lista.
 */
export const INTERVALO_DO_CONTADOR_MS = 5 * 60_000;

/** Conta agora, a cada `INTERVALO_DO_CONTADOR_MS` e a cada foco da janela. Devolve o desligar. */
export function ligarContador(contar: () => void, janela: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = window) {
  contar();
  const relogio = setInterval(contar, INTERVALO_DO_CONTADOR_MS);
  janela.addEventListener('focus', contar);
  return () => {
    clearInterval(relogio);
    janela.removeEventListener('focus', contar);
  };
}

/**
 * O NÚMERO DA TRIAGEM NO MENU DO TOPO (F3.6): quantas mensagens a Triagem mostraria para
 * esta pessoa (rota `contar`, com o mesmo filtro do Gestor). Lido no foco da janela e a
 * cada 5 min, com a aba à vista.
 *
 * `pollar` desliga a leitura: fora das telas da moldura não há menu do topo, e na própria
 * Triagem o número é o da lista (a tela o devolve pelo `definir`). Falha não apaga o
 * número de antes nem vira erro na tela: o menu é um aviso, não a fila.
 */
export function useContadorDaTriagem(pollar: boolean) {
  const [pendentes, setPendentes] = useState<ContagemDaTriagem | null>(null);

  useEffect(() => {
    if (!pollar) return;
    let vivo = true;
    const desligar = ligarContador(() => {
      if (document.visibilityState !== 'visible') return;
      contarPendentesDaTriagem()
        .then(n => {
          if (vivo) setPendentes(n);
        })
        .catch(erro => console.error('[triagem] o contador não respondeu', erro));
    });
    return () => {
      vivo = false;
      desligar();
    };
  }, [pollar]);

  return [pendentes, setPendentes] as const;
}
