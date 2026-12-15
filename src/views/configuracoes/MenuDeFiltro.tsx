import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BuscarIcon, SetaBaixoIcon } from '../../components/icons/src';
import { linkBotao, numeroDaPlaca, placaLeve } from '../../components/sv/denso';

export interface OpcaoDoMenu {
  valor: string;
  rotulo: string;
  /** Quantos itens a escolha traz (aparece à direita, algarismos tabulares). */
  conta?: number;
}

/**
 * FILTRO DE MÚLTIPLA ESCOLHA NA PLACA (F3.8), o mesmo desenho do "Macroserviço" do
 * Catálogo e do "Sedes" da Gestão: placa leve que abre caixas de seleção. Lista vazia é
 * "todas". Com mais de 8 opções ganha um campo de busca no topo (lista longa vira
 * combobox com busca). Fecha com Esc (o foco volta à placa) e com clique fora.
 *
 * ⚠️ O Esc é ouvido na CAPTURA e parado ali, como o do menu da conta: sem isso o mesmo Esc
 * chegaria aos atalhos da tela.
 */
export function MenuDeFiltro({
  rotulo,
  icone,
  opcoes,
  marcados,
  onChange,
  disabled,
  alinharDireita,
}: {
  rotulo: string;
  icone?: ReactNode;
  opcoes: OpcaoDoMenu[];
  marcados: string[];
  onChange: (valores: string[]) => void;
  disabled?: boolean;
  alinharDireita?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState('');
  const raizRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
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

  const q = termo.trim().toLowerCase();
  const visiveis = q ? opcoes.filter(o => o.rotulo.toLowerCase().includes(q)) : opcoes;

  return (
    <div
      className="relative inline-flex"
      ref={raizRef}
      onBlur={event => {
        const destino = event.relatedTarget as Node | null;
        if (aberto && destino && !raizRef.current?.contains(destino)) setAberto(false);
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        className={placaLeve}
        aria-expanded={aberto}
        aria-controls={aberto ? idDoGrupo : undefined}
        aria-pressed={marcados.length > 0}
        disabled={disabled}
        onClick={() => {
          setAberto(a => !a);
          setTermo('');
        }}
      >
        {icone}
        {rotulo}
        {marcados.length > 0 && <span className={numeroDaPlaca}>{marcados.length}</span>}
        <SetaBaixoIcon size={16} />
      </button>
      {aberto && (
        <div
          id={idDoGrupo}
          role="group"
          aria-label={`Filtrar por ${rotulo.toLowerCase()}`}
          className={`absolute top-[38px] z-10 grid max-h-[60vh] w-max min-w-[230px] max-w-[min(320px,calc(100vw-24px))] content-start gap-0.5 overflow-y-auto rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2 shadow-[0_8px_20px_var(--sv-sombra)] ${
            alinharDireita ? 'right-0' : 'left-0'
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
            <label key={o.valor} className="flex min-h-7 items-center gap-2 rounded-[2px] px-1 text-[14px] hover:bg-sv-chao">
              <input
                type="checkbox"
                autoFocus={!comBusca && i === 0}
                className="h-4 w-4 shrink-0"
                checked={marcados.includes(o.valor)}
                onChange={event =>
                  onChange(event.target.checked ? [...marcados, o.valor] : marcados.filter(v => v !== o.valor))
                }
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{o.rotulo}</span>
              {o.conta !== undefined && <span className="ml-auto pl-3 text-[13px] text-sv-tinta-2 tabular-nums">{o.conta}</span>}
            </label>
          ))}
          {marcados.length > 0 && (
            <div className="mt-1 border-t border-sv-regua pt-1.5">
              <button type="button" className={linkBotao} onClick={() => onChange([])}>
                Limpar {rotulo.toLowerCase()}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
