import { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { Ticket } from '../types';

/**
 * MARCAR/DESMARCAR ÁGUA (GOTEIRA) NA OS — o mesmo caminho na Gestão antiga e na nova.
 *
 * Saiu da `OsBoardView` (F2.1d) quando a Gestão nova ganhou o mesmo botão: duas cópias
 * divergiriam no texto do histórico, que é o que diz depois quem ligou e quando.
 *
 * ⚠️ É ESTE CAMPO QUE ALIMENTA O AVISO DE CHUVA. O e-mail que sai quando começa a
 * chover em Fortaleza lista as OS com `waterIssue === true` — ligar aqui é o que
 * põe esta OS nessa lista; não é um rótulo cosmético na tela.
 *
 * UM CLIQUE POR VEZ POR OS: o segundo clique com o primeiro no ar é ignorado. A guarda é
 * um ref, e não o estado: dois cliques no mesmo quadro leriam o estado antigo os dois.
 * Quem quiser travar todas as linhas (a Gestão antiga) olha `algumSalvando`.
 *
 * Devolve se GRAVOU (`null`: havia um clique desta OS no ar e este não fez nada); a
 * mensagem de erro é de quem chama (a antiga mantém o `alert`).
 */
export function useAlternarAgua() {
  const { updateTicket, currentUser } = useApp();
  const noAr = useRef(new Set<string>());
  const [salvando, setSalvando] = useState<ReadonlySet<string>>(() => new Set());

  const marcar = (id: string, ligado: boolean) => {
    if (ligado) noAr.current.add(id);
    else noAr.current.delete(id);
    setSalvando(new Set(noAr.current));
  };

  const alternar = async (ticket: Ticket): Promise<boolean | null> => {
    if (noAr.current.has(ticket.id)) return null;
    marcar(ticket.id, true);
    try {
      const proximo = !ticket.waterIssue;
      return await updateTicket(ticket.id, {
        waterIssue: proximo,
        history: [
          ...ticket.history,
          {
            id: crypto.randomUUID(),
            type: 'system',
            sender: currentUser?.name || 'Sistema',
            time: new Date(),
            text: proximo ? 'Marcado risco de goteira/infiltração.' : 'Desmarcado risco de goteira/infiltração.',
            visibility: 'internal',
          },
        ],
      });
    } finally {
      marcar(ticket.id, false);
    }
  };

  return {
    alternar,
    salvandoAgua: (id: string) => salvando.has(id),
    algumSalvando: salvando.size > 0,
  };
}
