import { useEffect, useId, useMemo, useState, type ComponentProps } from 'react';
import { useApp } from '../../context/AppContext';
import { gravarOsNaUrl } from '../../navegacao/url';
import { fetchCatalog, type CatalogSite } from '../../services/catalogApi';
import { linhaDaOs } from '../../utils/linhaDaOs';
import { BuscaDaMoldura } from './Moldura';
import { escolherSugestoes, podeSugerir, trechosQueCasaram } from './sugestoesDeOs';

/**
 * A BUSCA DO TOPO QUE SUGERE OS (pedido do dono, 17/12: "vai aparecendo a OS para a pessoa
 * apenas clicar"). É a `BuscaDaMoldura` da tela, com a lista de sugestões descendo do campo.
 * Vale onde a busca procura OS: Gestão, Financeiro, Início e Indicadores.
 *
 * O campo continua da tela (valor, `ref`, Enter): as sugestões só se somam. Na Gestão elas
 * não substituem o filtro da lista, que segue filtrando com o mesmo texto.
 *
 * Teclado, no padrão ARIA de combobox com lista: ↓/↑ percorrem (o foco fica no campo,
 * `aria-activedescendant`), Enter abre a marcada (sem marcada, o Enter é o da tela), Esc
 * fecha a lista, Tab sai. Clicar abre; clicar fora fecha.
 *
 * ⚠️ O Esc e o Enter que a lista usa param aqui (`stopPropagation`): sem isso o mesmo Esc
 * chegava ao `useAtalhosDaLista` da tela, que tira o foco do campo, e o Enter abriria a
 * primeira linha da lista por trás.
 *
 * Clicar numa sugestão abre a OS na Gestão, com o painel (`/gestao?os=`), em qualquer tela:
 * o mesmo destino do clique no número da OS no Financeiro. Quem já está na Gestão passa
 * `onAbrirOs` e a OS só abre ali, com a busca e a lista como estavam.
 */
type Props = ComponentProps<typeof BuscaDaMoldura> & { onAbrirOs?: (id: string) => void };

export function BuscaDeOs({ onAbrirOs, onKeyDown, onChange, onBlur, value, ...campo }: Props) {
  const { tickets, ticketsLoading, ticketsError, navigateTo } = useApp();
  const termo = String(value ?? '');
  const [aberta, setAberta] = useState(false);
  const [marcada, setMarcada] = useState(-1);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const idDaLista = useId();
  const quer = aberta && podeSugerir(termo);

  // A sigla da sede vem do catálogo, que a tela já pediu (o `fetchCatalog` memoriza). Sem
  // ele, o nome da OS cai na sede gravada, como na lista.
  useEffect(() => {
    if (!quer) return;
    let vivo = true;
    fetchCatalog()
      .then(catalogo => vivo && setSites(catalogo.sites))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [quer]);

  // As linhas só são montadas com a lista aberta, e uma vez por chegada de OS, não por tecla.
  const linhas = useMemo(() => (quer ? tickets.map(t => linhaDaOs(t, sites, new Date())) : []), [quer, tickets, sites]);
  const sugestoes = useMemo(() => escolherSugestoes(linhas, termo), [linhas, termo]);
  const comLista = quer && sugestoes.length > 0;
  const idDaOpcao = (i: number) => `${idDaLista}-${i}`;

  useEffect(() => {
    if (comLista && marcada >= 0) document.getElementById(`${idDaLista}-${marcada}`)?.scrollIntoView({ block: 'nearest' });
  }, [marcada, comLista, idDaLista]);

  const fechar = () => {
    setAberta(false);
    setMarcada(-1);
  };
  const abrir = (id: string) => {
    fechar();
    if (onAbrirOs) {
      onAbrirOs(id);
      return;
    }
    gravarOsNaUrl(id);
    navigateTo('gestao');
  };

  // O que a lista diz quando não há o que sugerir: carregando e falha não são "nenhuma OS".
  const semSugestao = !quer || comLista
    ? null
    : tickets.length === 0 && ticketsLoading
      ? 'Carregando as OS…'
      : tickets.length === 0 && ticketsError
        ? 'As OS não carregaram: não há o que sugerir agora.'
        : `Nenhuma OS com “${termo.trim()}”.`;
  const aviso = comLista ? `${sugestoes.length} ${sugestoes.length === 1 ? 'OS sugerida' : 'OS sugeridas'}` : semSugestao || '';

  return (
    <BuscaDaMoldura
      {...campo}
      value={value}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={comLista}
      aria-controls={comLista ? idDaLista : undefined}
      aria-activedescendant={comLista && marcada >= 0 ? idDaOpcao(marcada) : undefined}
      onChange={event => {
        setAberta(true);
        setMarcada(-1);
        onChange?.(event);
      }}
      onBlur={event => {
        fechar();
        onBlur?.(event);
      }}
      onKeyDown={event => {
        const n = sugestoes.length;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (!podeSugerir(termo)) return;
          event.preventDefault();
          if (!aberta) {
            setAberta(true);
            setMarcada(event.key === 'ArrowDown' ? 0 : -1);
            return;
          }
          if (!n) return;
          const passo = event.key === 'ArrowDown' ? 1 : -1;
          setMarcada(atual => (atual < 0 ? (passo === 1 ? 0 : n - 1) : (atual + passo + n) % n));
          return;
        }
        if (event.key === 'Escape' && quer) {
          event.preventDefault();
          event.stopPropagation();
          fechar();
          return;
        }
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          if (comLista && marcada >= 0 && sugestoes[marcada]) {
            event.preventDefault();
            event.stopPropagation();
            abrir(sugestoes[marcada].ticket.id);
            return;
          }
          fechar();
        }
        onKeyDown?.(event);
      }}
      abaixo={
        <>
          <span className="sr-only" aria-live="polite">
            {aviso}
          </span>
          {comLista && (
            <ul
              id={idDaLista}
              role="listbox"
              aria-label="Sugestões de OS"
              className={popup}
            >
              {sugestoes.map((linha, i) => (
                <li
                  key={linha.ticket.id}
                  id={idDaOpcao(i)}
                  role="option"
                  aria-selected={i === marcada}
                  // O foco fica no campo: sem isto o clique tirava o foco e o `onBlur` fechava
                  // a lista antes de o clique chegar.
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => abrir(linha.ticket.id)}
                  className="group grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 rounded-[2px] border-l-[3px] border-transparent px-2 py-1.5 hover:bg-sv-chao aria-selected:border-sv-azul aria-selected:bg-sv-azul-claro"
                >
                  <span className="font-placa text-[15px] font-bold tracking-[0.02em] tabular-nums">
                    <Marcado texto={linha.ticket.id} termo={termo} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px]">
                      <Marcado texto={linha.nome} termo={termo} />
                    </span>
                    <span className="block text-[12.5px] text-sv-tinta-2 group-aria-selected:text-sv-tinta">{linha.etapa}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {semSugestao && (
            <p aria-hidden="true" className={`${popup} px-3 py-2.5 text-[14px] text-sv-tinta-2`}>
              {semSugestao}
            </p>
          )}
        </>
      }
    />
  );
}

/** Desce do campo, alinhado à esquerda dele; no campo estreito (1024) não fica mais fino que ~26rem. */
const popup =
  'absolute left-0 top-[calc(100%+4px)] z-[150] m-0 grid w-full min-w-[min(26rem,calc(100vw-24px))] max-h-[min(70vh,420px)] list-none gap-0.5 overflow-y-auto rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-1 text-sv-tinta shadow-[0_8px_20px_var(--sv-sombra)]';

function Marcado({ texto, termo }: { texto: string; termo: string }) {
  return (
    <>
      {trechosQueCasaram(texto, termo).map((trecho, i) =>
        trecho.casou ? (
          <mark key={i} className="bg-transparent font-bold text-inherit underline decoration-sv-azul decoration-2 underline-offset-[3px]">
            {trecho.texto}
          </mark>
        ) : (
          trecho.texto
        )
      )}
    </>
  );
}
