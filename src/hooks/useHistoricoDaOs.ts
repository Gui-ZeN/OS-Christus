import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { fetchTicketHistoryPage } from '../services/ticketsApi';
import type { Ticket } from '../types';
import { criarGatilhoDoHistorico, precisaDaPrimeiraPagina } from './gatilhoDoHistorico';

const POR_PAGINA = 50;

/**
 * A PRIMEIRA PÁGINA DO HISTÓRICO DA OS QUE A GESTÃO MOSTRA, com carregando e falha.
 *
 * ⚠️ RECEBE A OS, E NÃO LÊ O `activeTicketId`. O gatilho da Caixa (`AppContext`) segue a
 * OS ativa, e o contexto escolhe `tickets[0]` sozinho quando ela está vazia: ligar a
 * Gestão nele buscaria o histórico de uma OS que ninguém abriu, e sincronizar a seleção
 * com ele faria a Caixa abrir na OS que a Gestão mostrou por último. Ele também só
 * escreve no console quando falha, e aqui a tela precisa dizer que falhou.
 */
export function usePrimeiraPaginaDoHistorico(ticket: Ticket | null) {
  const { mergeTicketHistoryPage } = useApp();
  const [falhouEm, setFalhouEm] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  const gatilho = useMemo(
    () =>
      criarGatilhoDoHistorico(async id => {
        try {
          const pagina = await fetchTicketHistoryPage(id, { limit: POR_PAGINA });
          // Junta mesmo que a tela já esteja em outra OS: a página é daquela OS, e voltar a ela não pede de novo.
          mergeTicketHistoryPage(id, pagina.history, pagina.nextCursor);
          setFalhouEm(atual => (atual === id ? null : atual));
        } catch (erro) {
          console.error('[Gestão] O histórico da OS não carregou.', id, erro);
          setFalhouEm(id);
        }
      }),
    [mergeTicketHistoryPage]
  );
  useEffect(() => gatilho.parar, [gatilho]);

  const id = ticket?.id ?? null;
  const precisa = precisaDaPrimeiraPagina(ticket);
  const falhou = precisa && falhouEm === id;
  useEffect(() => {
    gatilho.mirar(precisa && !falhou ? id : null);
  }, [gatilho, id, precisa, falhou, tentativa]);

  const tentarDeNovo = useCallback(() => {
    setFalhouEm(null);
    setTentativa(n => n + 1);
  }, []);

  return { carregando: precisa && !falhou, falhou, tentarDeNovo };
}

/**
 * "CARREGAR MENSAGENS ANTERIORES" — a página seguinte do histórico, para a Caixa e a
 * Gestão. Nasceu dentro da InboxView e saiu quando a Gestão precisou do mesmo botão.
 *
 * Um pedido de cada vez, em qualquer OS: é o mesmo freio que a Caixa tinha. `ocupadoCom`
 * diz QUAL OS está pedindo, para a tela não oferecer um botão que não faria nada. Quem
 * chama decide como avisar a falha (a Caixa usa o toast; a Gestão, um aviso no painel).
 *
 * ⚠️ `aoFalhar` RECEBE O ID DA OS QUE FALHOU. A resposta pode chegar com a pessoa já em
 * outra OS (J/K), e a closure do último render é a da OS NOVA: o aviso da falha de A
 * aparecia em B, e A não dizia nada (auditor, F2.1b).
 */
export function useHistoricoAnterior(
  ticket: Pick<Ticket, 'id' | 'historyPagination'> | null,
  aoFalhar: (id: string) => void
) {
  const { mergeTicketHistoryPage } = useApp();
  const [carregandoDe, setCarregandoDe] = useState<string | null>(null);
  const aoFalharRef = useRef(aoFalhar);
  useEffect(() => {
    aoFalharRef.current = aoFalhar;
  });

  const id = ticket?.id || '';
  const cursor = ticket?.historyPagination?.nextCursor || null;
  const carregar = useCallback(async () => {
    if (!id || !cursor || carregandoDe) return;
    setCarregandoDe(id);
    try {
      const pagina = await fetchTicketHistoryPage(id, { cursor, limit: POR_PAGINA });
      mergeTicketHistoryPage(id, pagina.history, pagina.nextCursor);
    } catch (erro) {
      console.error('[histórico] As mensagens anteriores não carregaram.', id, erro);
      aoFalharRef.current(id);
    } finally {
      setCarregandoDe(null);
    }
  }, [id, cursor, carregandoDe, mergeTicketHistoryPage]);

  return {
    temAnteriores: Boolean(cursor),
    carregando: Boolean(id) && carregandoDe === id,
    ocupadoCom: carregandoDe,
    carregar,
  };
}
