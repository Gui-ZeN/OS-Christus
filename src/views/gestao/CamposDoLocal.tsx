import { useId, useState } from 'react';
import { ANDARES_OFERECIDOS, MAX_AMBIENTES, todosSemAndar } from '../../../api/_lib/localDaOs.js';
import { escolha, linkBotao, rotuloDoCampo } from '../../components/sv/denso';
import { alternarAmbiente, ambientesAVista } from './triagem';

/**
 * AMBIENTE E ANDAR (F3.5): o Triar e o "Editar OS" escolhem o local com os mesmos controles
 * e o mesmo vocabulário do servidor (`api/_lib/localDaOs.js`).
 *
 *  · Ambiente: chips (vários, até 5), os 8 mais frequentes à vista e o resto no "mais…". O
 *    palpite FORTE do assunto vem marcado com o selo "do assunto"; o FRACO ("sala", "copa"…)
 *    só aparece tracejado, com "sugerido", sem marcar (medido: "sala" sozinha engana).
 *  · Andar: Térreo, 1º…20º, Vários, Não informado, como rádios. Com TODOS os ambientes sem
 *    andar, a pergunta some e o andar vai "Não se aplica" sozinho (`andarEfetivo`).
 */

/** Os andares que ganham chip; o resto (4º–20º) fica no seletor, que é raro (12% citam andar). */
const ANDARES_EM_CHIP = new Set(['terreo', '1', '2', '3', 'varios', 'nao-informado']);
const ANDARES_NO_SELETOR = ANDARES_OFERECIDOS.filter(a => !ANDARES_EM_CHIP.has(a.id));

/** O selo pequeno dentro do chip: minúsculo, sem o caixa-alta da placa. */
const selo = 'font-sv text-[11px] font-semibold normal-case tracking-normal';

export function CamposDoLocal({
  ambientes,
  onAmbientes,
  andar,
  onAndar,
  palpite,
  invalido,
  focoInicial = false,
}: {
  ambientes: string[];
  onAmbientes: (ambientes: string[]) => void;
  andar: string;
  onAndar: (andar: string) => void;
  /** Os fortes (selo "do assunto") e os fracos (só sugeridos). */
  palpite: { ambientes: string[]; sugeridos: string[] };
  invalido?: { ambiente?: boolean; andar?: boolean };
  /** O primeiro chip recebe o foco quando o modal abre (`data-foco-inicial`). */
  focoInicial?: boolean;
}) {
  const [todos, setTodos] = useState(false);
  const id = useId();
  const chips = ambientesAVista({ escolhidos: ambientes, palpite: [...palpite.ambientes, ...palpite.sugeridos], todos });
  const semAndar = todosSemAndar(ambientes);
  const cheio = ambientes.length >= MAX_AMBIENTES;
  const noSeletor = ANDARES_NO_SELETOR.some(a => a.id === andar) ? andar : '';
  const radio = (valor: string, rotulo: string) => (
    <label
      key={valor}
      className={`${escolha} cursor-pointer has-checked:bg-sv-amarelo has-checked:text-sv-sobre-amarelo has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sv-azul`}
    >
      <input type="radio" name={`andar-${id}`} value={valor} checked={andar === valor} onChange={() => onAndar(valor)} className="sr-only" />
      {rotulo}
    </label>
  );

  return (
    <>
      <fieldset className="grid gap-1.5" aria-invalid={invalido?.ambiente || undefined} data-campo-do-triar="ambiente">
        <legend className={`${rotuloDoCampo} mb-1`}>
          Ambiente <span className="font-normal">· um ou mais, até {MAX_AMBIENTES}</span>
        </legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip, i) => {
            const marcado = ambientes.includes(chip.id);
            const doAssunto = palpite.ambientes.includes(chip.id);
            const sugerido = !doAssunto && palpite.sugeridos.includes(chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                data-foco-inicial={focoInicial && i === 0 ? true : undefined}
                aria-pressed={marcado}
                aria-disabled={(!marcado && cheio) || undefined}
                title={!marcado && cheio ? `No máximo ${MAX_AMBIENTES} ambientes` : undefined}
                onClick={() => onAmbientes(alternarAmbiente(ambientes, chip.id))}
                className={`${escolha} ${sugerido && !marcado ? 'border-dashed' : ''} aria-disabled:cursor-not-allowed`}
              >
                {chip.rotulo}
                {doAssunto && <span className={selo}>· do assunto</span>}
                {sugerido && <span className={selo}>· sugerido</span>}
              </button>
            );
          })}
          <button type="button" className={`${linkBotao} ml-1 text-[13px]`} aria-expanded={todos} onClick={() => setTodos(t => !t)}>
            {todos ? 'menos' : 'mais…'}
          </button>
        </div>
      </fieldset>

      {semAndar ? (
        <p className="text-[13px] text-sv-tinta-2" data-campo-do-triar="andar">
          <span className={rotuloDoCampo}>Andar</span> · não se aplica: nenhum desses ambientes tem andar.
        </p>
      ) : (
        <fieldset className="grid gap-1.5" aria-invalid={invalido?.andar || undefined} data-campo-do-triar="andar">
          <legend className={`${rotuloDoCampo} mb-1`}>Andar</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            {radio('terreo', 'Térreo')}
            {radio('1', '1º')}
            {radio('2', '2º')}
            {radio('3', '3º')}
            <select
              aria-label="Outro andar (4º ao 20º)"
              value={noSeletor}
              onChange={event => event.target.value && onAndar(event.target.value)}
              className={`h-[30px] rounded-[3px] border-2 border-sv-regua-forte px-1.5 font-placa text-[13px] font-bold tracking-[0.05em] ${
                noSeletor ? 'bg-sv-amarelo text-sv-sobre-amarelo' : 'bg-sv-placa text-sv-tinta'
              }`}
            >
              <option value="">4º ao 20º…</option>
              {ANDARES_NO_SELETOR.map(a => (
                <option key={a.id} value={a.id}>
                  {a.rotulo}
                </option>
              ))}
            </select>
            {radio('varios', 'Vários')}
            {radio('nao-informado', 'Não informado')}
          </div>
        </fieldset>
      )}
    </>
  );
}
