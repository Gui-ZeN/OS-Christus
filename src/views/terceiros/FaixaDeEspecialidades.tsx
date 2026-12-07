import { useState } from 'react';
import { FecharIcon, OkIcon } from '../../components/icons/src';
import { acao } from '../../components/sv/denso';

/**
 * O MODO "Editar especialidades": uma faixa sob as placas, não uma aba (12/2026).
 *
 * A lista é compartilhada por todos os terceiros. Tirar uma daqui tira do cadastro de
 * quem tem — a confirmação, com os nomes, fica com quem chama (`TerceirosView`).
 * Enquanto a lista de terceiros não estiver inteira, o × trava: tirar sem ela não
 * chegaria a todos os que usam a especialidade.
 */
export function FaixaDeEspecialidades({
  especialidades,
  usoDe,
  tirarTravado,
  criarTravado,
  aviso,
  onTirar,
  onCriar,
  onFechar,
}: {
  especialidades: string[];
  usoDe: (especialidade: string) => number;
  tirarTravado: boolean;
  criarTravado: boolean;
  aviso: string | null;
  onTirar: (especialidade: string) => void;
  /** Devolve `true` quando gravou, para limpar o campo. */
  onCriar: (especialidade: string) => Promise<boolean>;
  onFechar: () => void;
}) {
  const [nova, setNova] = useState('');
  const [criando, setCriando] = useState(false);
  const plural = (n: number) => `${n} ${n === 1 ? 'terceiro' : 'terceiros'}`;

  const criar = async () => {
    const valor = nova.trim();
    if (!valor || criando || criarTravado) return;
    setCriando(true);
    try {
      if (await onCriar(valor)) setNova('');
    } finally {
      setCriando(false);
    }
  };

  return (
    <section aria-label="Editar especialidades" className="grid gap-2 border-b-2 border-sv-regua-forte bg-sv-placa px-[18px] pb-3 pt-2.5 max-md:px-3">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h2 className="text-[14px] font-semibold">Especialidades</h2>
        <span className="flex-1 text-[13px] text-sv-tinta-2">
          Valem para todos os terceiros. Tirar uma daqui tira do cadastro de quem tem.
        </span>
        <button type="button" className={acao} onClick={onFechar}>
          <OkIcon size={16} />
          Pronto
        </button>
      </div>
      {aviso && <p className="text-[13px] text-sv-tinta-2">{aviso}</p>}
      <div className="flex flex-wrap items-center gap-[5px]">
        {especialidades.length === 0 && <span className="text-[13px] text-sv-tinta-2">Nenhuma especialidade cadastrada.</span>}
        {especialidades.map(especialidade => {
          const n = usoDe(especialidade);
          return (
            <span
              key={especialidade}
              className="inline-flex min-h-7 items-center gap-1.5 rounded-[3px] border-[1.5px] border-sv-regua-forte bg-sv-placa py-0 pl-[9px] pr-0.5 text-[13px]"
            >
              {especialidade}
              <span className="text-[12px] text-sv-tinta-3 tabular-nums">{n}</span>
              <button
                type="button"
                onClick={() => onTirar(especialidade)}
                disabled={tirarTravado}
                aria-label={`Tirar a especialidade ${especialidade} (${plural(n)})`}
                title="Tirar"
                className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] border-0 bg-transparent text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-vermelho disabled:cursor-not-allowed disabled:opacity-45"
              >
                <FecharIcon size={14} />
              </button>
            </span>
          );
        })}
        <input
          value={nova}
          onChange={event => setNova(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void criar();
            }
          }}
          disabled={criarTravado}
          aria-busy={criando || undefined}
          placeholder="+ especialidade nova (Enter)"
          aria-label="Especialidade nova"
          className="min-h-7 w-[220px] rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 bg-transparent px-[9px] text-[13px] text-sv-tinta placeholder:text-sv-tinta-3 disabled:cursor-not-allowed disabled:opacity-45 max-md:w-full"
        />
      </div>
    </section>
  );
}
