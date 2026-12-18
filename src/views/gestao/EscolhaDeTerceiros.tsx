import { useId, useMemo } from 'react';
import { FecharIcon, OkIcon } from '../../components/icons/src';
import { campo, rotuloDoCampo } from '../../components/sv/denso';
import type { DirectoryVendor } from '../../services/directoryApi';
import { chaveDaEspecialidade } from '../terceiros/especialidades';

/**
 * ESCOLHER TERCEIROS: os escolhidos em placas, a busca por nome ou especialidade e a lista do
 * cadastro. Saiu do "Editar OS" (18/12/2026) para o modal "Terceiro" usar a mesma.
 */
export function EscolhaDeTerceiros({
  ativos,
  escolhidos,
  onAlternar,
  busca,
  onBusca,
  semEscolha,
  semLista,
  focoInicial = false,
}: {
  ativos: DirectoryVendor[];
  /** Os ids escolhidos. */
  escolhidos: string[];
  onAlternar: (terceiro: DirectoryVendor) => void;
  busca: string;
  onBusca: (busca: string) => void;
  /** O que dizer sem ninguém escolhido. */
  semEscolha: string;
  /** O cadastro não está na tela (carregando, falhou): a lista diz isto, e não "nenhum ativo". */
  semLista?: string;
  focoInicial?: boolean;
}) {
  const idBusca = useId();
  const termo = chaveDaEspecialidade(busca);
  const resultados = useMemo(() => {
    if (!termo) return ativos;
    return ativos.filter(
      vendor => chaveDaEspecialidade(vendor.name).includes(termo) || (vendor.tags || []).some(tag => chaveDaEspecialidade(tag).includes(termo))
    );
  }, [termo, ativos]);
  const marcados = ativos.filter(vendor => escolhidos.includes(vendor.id));

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
        {marcados.length === 0 ? (
          <span className="text-[13px] text-sv-tinta-2">{semEscolha}</span>
        ) : (
          marcados.map(vendor => (
            <span
              key={vendor.id}
              className="inline-flex min-h-7 items-center gap-1 rounded-[3px] border-2 border-sv-regua-forte bg-sv-amarelo py-0 pl-2 pr-0.5 text-[13px] font-semibold text-sv-sobre-amarelo [overflow-wrap:anywhere]"
            >
              {vendor.name}
              <button
                type="button"
                onClick={() => onAlternar(vendor)}
                aria-label={`Tirar ${vendor.name}`}
                title="Tirar"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] hover:bg-black/10"
              >
                <FecharIcon size={14} />
              </button>
            </span>
          ))
        )}
      </div>
      <div className="grid gap-1">
        <label htmlFor={idBusca} className={rotuloDoCampo}>
          Escolher terceiro (nome ou especialidade)
        </label>
        <input
          id={idBusca}
          type="search"
          data-foco-inicial={focoInicial || undefined}
          value={busca}
          onChange={event => onBusca(event.target.value)}
          onKeyDown={event => {
            // Com algo procurado, Enter escolhe o primeiro da lista em vez de salvar. Sem
            // busca, o Enter é o do modal: escolher o primeiro do alfabeto seria um sorteio.
            if (event.key !== 'Enter' || !termo) return;
            event.preventDefault();
            const primeiro = resultados.find(vendor => !escolhidos.includes(vendor.id));
            if (primeiro) {
              onAlternar(primeiro);
              onBusca('');
            }
          }}
          autoComplete="off"
          placeholder="Procurar"
          className={campo}
        />
        <ul aria-label="Terceiros do cadastro" className="max-h-40 overflow-y-auto border-2 border-sv-regua bg-sv-placa">
          {semLista || resultados.length === 0 ? (
            <li className="px-2 py-1.5 text-[13px] text-sv-tinta-2">
              {semLista || (ativos.length === 0 ? 'Nenhum terceiro ativo no cadastro.' : 'Nenhum terceiro com esse nome ou especialidade.')}
            </li>
          ) : (
            resultados.map(vendor => {
              const escolhido = escolhidos.includes(vendor.id);
              return (
                <li key={vendor.id}>
                  <button
                    type="button"
                    aria-pressed={escolhido}
                    onClick={() => onAlternar(vendor)}
                    className="flex min-h-8 w-full items-center gap-2 px-2 py-1 text-left text-[14px] hover:bg-sv-chao aria-pressed:font-semibold"
                  >
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center border-2 border-sv-regua-forte">
                      {escolhido && <OkIcon size={12} />}
                    </span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{vendor.name}</span>
                    {(vendor.tags || []).length > 0 && (
                      <span className="truncate text-[12px] text-sv-tinta-2">{(vendor.tags || []).join(', ')}</span>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </>
  );
}
