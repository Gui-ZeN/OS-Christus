import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { BuscarIcon, SetaBaixoIcon } from '../../components/icons/src';
import { linkBotao, numeroDaPlaca, placaLeve } from '../../components/sv/denso';
import type { Opcao } from './painel';

/**
 * UM FILTRO DE MÚLTIPLA ESCOLHA DOS INDICADORES (regra do dono, 15/12: todo filtro é
 * múltiplo). O desenho do protótipo: a placa diz o recorte inteiro — "Sede: todas",
 * "Sede: PQL3", "Sede: 2 de 9" — e abre caixas de seleção com quantas OS abertas no
 * período cada opção tem. Lista com mais de 8 opções ganha busca.
 *
 * É o mesmo comportamento do `MenuDeFiltro` de Configurações (Esc na captura, clique
 * fora, Tab para fora fecham), com o texto da placa do protótipo. Uma view não importa
 * da outra; a diferença de texto é o que justifica as duas.
 */
export function FiltroDoPainel({
  rotulo,
  todos,
  opcoes,
  marcados,
  onChange,
}: {
  rotulo: string;
  /** "todas"/"as duas": a concordância é de quem chama. */
  todos: string;
  opcoes: Opcao[];
  marcados: string[];
  onChange: (valores: string[]) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState('');
  const [aDireita, setADireita] = useState(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const grupoRef = useRef<HTMLDivElement>(null);
  const idDoGrupo = useId();
  const comBusca = opcoes.length > 8;

  useEffect(() => {
    if (!aberto) return;
    const fora = (event: MouseEvent) => {
      if (raizRef.current && !raizRef.current.contains(event.target as Node)) setAberto(false);
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setAberto(false);
      botaoRef.current?.focus();
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc, true);
    };
  }, [aberto]);

  // O último filtro da linha abre para a esquerda quando não cabe (no celular passava da borda).
  useLayoutEffect(() => {
    if (!aberto) return setADireita(false);
    const r = grupoRef.current?.getBoundingClientRect();
    if (r && r.right > window.innerWidth - 8) setADireita(true);
  }, [aberto]);

  const texto = marcados.length === 0 ? todos : marcados.length === 1 ? marcados[0] : `${marcados.length} de ${opcoes.length}`;
  const q = termo.trim().toLowerCase();
  const visiveis = q ? opcoes.filter(o => o.valor.toLowerCase().includes(q)) : opcoes;

  return (
    <div
      ref={raizRef}
      className="relative inline-flex"
      onBlur={event => {
        const destino = event.relatedTarget as Node | null;
        if (aberto && destino && !raizRef.current?.contains(destino)) setAberto(false);
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        className={`${placaLeve} max-w-[260px]`}
        aria-expanded={aberto}
        aria-controls={aberto ? idDoGrupo : undefined}
        aria-pressed={marcados.length > 0}
        aria-label={`Filtrar por ${rotulo.toLowerCase()}: ${texto}`}
        title={marcados.length > 1 ? marcados.join(' · ') : undefined}
        onClick={() => {
          setAberto(a => !a);
          setTermo('');
        }}
      >
        {rotulo}:
        <span className={`${numeroDaPlaca} truncate`}>{texto}</span>
        <SetaBaixoIcon size={16} className="shrink-0" />
      </button>
      {aberto && (
        <div
          ref={grupoRef}
          id={idDoGrupo}
          role="group"
          aria-label={`Filtrar por ${rotulo.toLowerCase()}`}
          className={`absolute top-[38px] z-20 grid max-h-[min(420px,60vh)] w-max min-w-[230px] max-w-[min(340px,calc(100vw-24px))] content-start gap-0.5 overflow-y-auto rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2 shadow-[0_8px_20px_var(--sv-sombra)] ${
            aDireita ? 'right-0' : 'left-0'
          }`}
        >
          {comBusca && (
            <label className="mb-1 flex h-8 items-center gap-2 rounded-[3px] border-[1.5px] border-sv-tinta-3 px-2">
              <BuscarIcon size={14} className="shrink-0 text-sv-tinta-2" />
              <input
                type="search"
                autoFocus
                value={termo}
                onChange={event => setTermo(event.target.value)}
                aria-label={`Procurar ${rotulo.toLowerCase()}`}
                placeholder="Procurar…"
                className="h-6 min-w-0 flex-1 border-0 bg-transparent text-[14px] placeholder:text-sv-tinta-3"
              />
            </label>
          )}
          {visiveis.length === 0 && <span className="px-1 py-1 text-[13px] text-sv-tinta-2">Nada com “{termo.trim()}”.</span>}
          {visiveis.map((o, i) => (
            <label key={o.valor} className="flex min-h-7 cursor-pointer items-center gap-2 rounded-[2px] px-1 text-[14px] hover:bg-sv-chao">
              <input
                type="checkbox"
                autoFocus={!comBusca && i === 0}
                className="h-4 w-4 shrink-0"
                checked={marcados.includes(o.valor)}
                onChange={event =>
                  onChange(event.target.checked ? [...marcados, o.valor] : marcados.filter(v => v !== o.valor))
                }
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{o.valor}</span>
              <span className="ml-auto pl-3 text-[13px] text-sv-tinta-2 tabular-nums">
                {o.conta}
              </span>
            </label>
          ))}
          <div className="mt-1 flex justify-between gap-3 border-t border-sv-regua pt-1.5">
            <button type="button" className={`${linkBotao} disabled:cursor-default disabled:text-sv-tinta-3 disabled:no-underline`} disabled={!marcados.length} onClick={() => onChange([])}>
              Limpar {rotulo.toLowerCase()}
            </button>
            <button
              type="button"
              className={linkBotao}
              onClick={() => {
                setAberto(false);
                botaoRef.current?.focus();
              }}
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
