import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { gravarBuscaNaUrl, gravarOsNaUrl } from '../../navegacao/url';
import { normalizarIdDaOs } from '../../services/ticketsApi';
import { numeroDaBusca } from '../../views/financeiro/lista';
import { BuscaDeOs } from './BuscaDeOs';
import { BuscaDaMoldura } from './Moldura';

/**
 * A BUSCA DO TOPO NAS TELAS SEM LISTA (Início e Indicadores, pedido do dono, 17/12).
 *
 * Sem ela o espaço da busca ficava vazio e o menu de telas pulava para a esquerda. Ela não
 * filtra nada aqui: Enter leva à Gestão. Com um número de OS ("287", "0287", "OS-0287",
 * a mesma leitura da busca do Financeiro) abre a Gestão com essa OS; com texto, abre a
 * Gestão com o texto na busca dela (`?busca=`).
 *
 * O Usuario não tem a Gestão: para ele o Enter leva às Minhas solicitações com o texto na
 * busca de lá. Número também vai como texto, que a busca de lá procura no número; abrir o
 * acompanhamento direto pediria decidir se a OS é dele, e isso é do servidor. Pelo mesmo
 * motivo, só a equipe ganha as sugestões de OS ao digitar (`BuscaDeOs`).
 */
export function BuscaDoTopo({ usuario }: { usuario: boolean }) {
  const { navigateTo } = useApp();
  const [texto, setTexto] = useState('');
  const ref = useRef<HTMLInputElement>(null);

  // Ctrl K, como nas telas com lista (`useAtalhosDaLista`); com um modal aberto, a tecla é dele.
  useEffect(() => {
    const ouvir = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      ref.current?.focus();
      ref.current?.select();
    };
    document.addEventListener('keydown', ouvir);
    return () => document.removeEventListener('keydown', ouvir);
  }, []);

  const ir = () => {
    const pedido = texto.trim();
    if (!pedido) return;
    if (usuario) {
      gravarBuscaNaUrl(pedido);
      navigateTo('home');
      return;
    }
    const numero = numeroDaBusca(pedido);
    const os = numero === null ? null : normalizarIdDaOs(`OS-${String(numero).padStart(4, '0')}`);
    if (os) gravarOsNaUrl(os);
    else gravarBuscaNaUrl(pedido);
    navigateTo('gestao');
  };

  const Campo = usuario ? BuscaDaMoldura : BuscaDeOs;
  return (
    <Campo
      inputRef={ref}
      value={texto}
      onChange={event => setTexto(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          ir();
        }
      }}
      placeholder={usuario ? 'Buscar nas suas solicitações' : 'Abrir OS ou buscar na Gestão'}
      aria-label={
        usuario
          ? 'Buscar nas suas solicitações por número da OS, assunto ou local (Enter abre Minhas solicitações)'
          : 'Abrir uma OS pelo número ou buscar na Gestão (Enter abre a Gestão)'
      }
    />
  );
}
