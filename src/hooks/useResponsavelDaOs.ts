import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { fetchUsers, type DirectoryUser } from '../services/directoryApi';
import type { HistoryItem, Ticket } from '../types';
import { mensagemDeErro } from '../utils/errorMessage';

/**
 * O RESPONSÁVEL PELA OS — quem pode ser e como se grava, num lugar só (F2.1e).
 *
 * Saiu de dentro do `ResponsavelModal` (Gestão antiga) quando a Gestão nova ganhou o
 * modal "Atribuir" próprio: a lista de quem pode responder e a entrada de histórico que
 * diz quem assumiu têm de ser as mesmas nas duas, ou uma passaria a gravar diferente.
 *
 * A lista oferece só Admin e Gestor — são os papéis que conseguem agir sobre a OS.
 * Nomear alguém que não pode mexer seria criar responsabilidade sem poder.
 */
export function usePessoasResponsaveis() {
  const [pessoas, setPessoas] = useState<DirectoryUser[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const todos = await fetchUsers();
        if (cancelado) return;
        setPessoas(
          todos.filter(
            pessoa =>
              (pessoa.role === 'Admin' || pessoa.role === 'Gestor') &&
              pessoa.active !== false &&
              pessoa.status !== 'Inativo'
          )
        );
      } catch (e) {
        if (!cancelado) setErro(mensagemDeErro(e, 'Não foi possível carregar as pessoas.'));
      } finally {
        if (!cancelado) setCarregando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [tentativa]);

  const tentarDeNovo = useCallback(() => {
    setCarregando(true);
    setErro('');
    setTentativa(n => n + 1);
  }, []);
  return { pessoas, carregando, erro, tentarDeNovo };
}

/**
 * Grava o responsável (ou o tira, com `null`) e a entrada interna do histórico. Devolve
 * a frase do erro, ou `null` quando gravou.
 *
 * `setAt` reinicia o relógio de "sem progresso": quem assume uma OS parada há 39 dias
 * merece a janela inteira, não uma cobrança no mesmo segundo.
 */
export function useGravarResponsavel() {
  const { currentUser, updateTicket } = useApp();
  return async (ticket: Ticket, pessoa: { email: string; name: string } | null): Promise<string | null> => {
    try {
      const atual = ticket.responsible;
      const responsible = pessoa ? { email: pessoa.email, name: pessoa.name, setAt: new Date() } : null;
      const entrada: HistoryItem = {
        id: crypto.randomUUID(),
        type: 'system',
        sender: currentUser?.name || 'Sistema',
        time: new Date(),
        text: responsible
          ? `Responsável pela OS: ${responsible.name} (${responsible.email}).`
          : `Responsável removido${atual ? ` (era ${atual.name})` : ''}.`,
        visibility: 'internal',
      };
      const ok = await updateTicket(ticket.id, {
        responsible,
        history: [...(ticket.history || []), entrada],
      });
      return ok ? null : 'Não foi possível salvar. Verifique a conexão e tente de novo.';
    } catch (e) {
      return mensagemDeErro(e, 'Não foi possível definir o responsável.');
    }
  };
}
