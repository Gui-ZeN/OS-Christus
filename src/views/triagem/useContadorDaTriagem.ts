import { useEffect, useState } from 'react';
import { contarPendentesDaTriagem } from '../../services/droppedInboundApi';

/** `truncado`: o servidor parou no teto; o menu mostra "300+". */
export type ContagemDaTriagem = { pendentes: number; truncado: boolean };

const INTERVALO_MS = 60_000;

/**
 * O NÚMERO DA TRIAGEM NO MENU DO TOPO (F3.6): quantas mensagens a Triagem mostraria para
 * esta pessoa (rota `contar`, com o mesmo filtro do Gestor). Lido no foco da janela e a
 * cada 60 s, com a aba à vista.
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
    const contar = () => {
      if (document.visibilityState !== 'visible') return;
      contarPendentesDaTriagem()
        .then(n => {
          if (vivo) setPendentes(n);
        })
        .catch(erro => console.error('[triagem] o contador não respondeu', erro));
    };
    contar();
    const relogio = window.setInterval(contar, INTERVALO_MS);
    window.addEventListener('focus', contar);
    return () => {
      vivo = false;
      window.clearInterval(relogio);
      window.removeEventListener('focus', contar);
    };
  }, [pollar]);

  return [pendentes, setPendentes] as const;
}
