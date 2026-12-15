import { useId } from 'react';
import { sinal } from '../../components/sv/denso';
import { bloco, tituloDeBloco } from './estilos';

const MARCADORES = ['Urgente', 'Alta', 'Trivial'] as const;

/**
 * PRIORIDADES (F3.8, só leitura, como era): as três marcações que a OS pode ter. Não há
 * prazo nem cronômetro por prioridade; elas só classificam a urgência.
 */
export function AbaPrioridades() {
  const id = useId();
  return (
    <div className="min-h-0 flex-1 overflow-auto pb-6">
      <section aria-labelledby={id} className={bloco}>
        <div>
          <h2 id={id} className={tituloDeBloco}>
            Marcadores de prioridade
          </h2>
          <p className="mt-1.5 max-w-[80ch] text-[13.5px] text-sv-tinta-2">
            As prioridades não têm prazo fixo: servem só para classificar a urgência operacional.
          </p>
        </div>
        <ul aria-label="Marcadores" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {MARCADORES.map(nome => (
            <li key={nome} className={sinal}>
              {nome}
            </li>
          ))}
        </ul>
        <p className="text-[13px] text-sv-tinta-2">Não há cronômetro nem prazo automático por prioridade.</p>
      </section>
    </div>
  );
}
