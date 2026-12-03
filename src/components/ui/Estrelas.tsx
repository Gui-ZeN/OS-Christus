import React, { useRef } from 'react';
import { EstrelaIcon, EstrelaVaziaIcon } from '../icons/src';

/**
 * Nota de 1 a 5 em estrelas (avaliação do solicitante, 01/12/2026).
 *
 * Grupo de opções, não cinco botões soltos: uma parada de Tab por grupo e as setas
 * mudam a nota, como pede o padrão de radiogroup — com 25 estrelas no formulário,
 * Tab em cada uma tornava o teclado inutilizável. Cada estrela tem 40px de toque: o
 * solicitante avalia pelo celular, a partir do e-mail.
 *
 * `limpavel`: tocar de novo na nota marcada desmarca. Para os aspectos opcionais — um
 * toque por engano não pode obrigar a pessoa a manter uma nota que não quis dar.
 */
export function Estrelas({
  rotulo,
  valor,
  aoMudar,
  desabilitado = false,
  tamanho = 26,
  obrigatorio = false,
  limpavel = false,
}: {
  rotulo: string;
  valor: number | null;
  aoMudar: (nota: number | null) => void;
  desabilitado?: boolean;
  tamanho?: number;
  obrigatorio?: boolean;
  limpavel?: boolean;
}) {
  const botoes = useRef<Array<HTMLButtonElement | null>>([]);

  const escolher = (nota: number) => {
    aoMudar(limpavel && nota === valor ? null : nota);
  };

  const teclado = (event: React.KeyboardEvent, nota: number) => {
    const passo = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0;
    if (!passo) return;
    event.preventDefault();
    const proxima = Math.min(5, Math.max(1, nota + passo));
    aoMudar(proxima);
    botoes.current[proxima - 1]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={rotulo} aria-required={obrigatorio || undefined} className="flex items-center">
      {[1, 2, 3, 4, 5].map(nota => {
        const acesa = valor !== null && nota <= valor;
        // Tabindex móvel: entra no grupo pela nota marcada (ou pela primeira).
        const naVez = valor === null ? nota === 1 : nota === valor;
        return (
          <button
            key={nota}
            ref={elemento => {
              botoes.current[nota - 1] = elemento;
            }}
            type="button"
            role="radio"
            aria-checked={valor === nota}
            aria-label={`${nota} de 5`}
            tabIndex={naVez ? 0 : -1}
            onClick={() => escolher(nota)}
            onKeyDown={event => teclado(event, nota)}
            disabled={desabilitado}
            className="flex h-10 w-10 items-center justify-center rounded-[3px] text-sv-tinta transition-transform hover:scale-110 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:scale-100 focus-visible:outline-3 focus-visible:outline-offset-0 focus-visible:outline-sv-azul"
          >
            {/* Tinta, e não amarelo: amarelo é estado na Sinalização, e a estrela amarela
                sobre o branco não passa 3:1. Acesa e apagada diferem pela FORMA (cheia ou
                vazada), não só pela cor. */}
            {acesa ? <EstrelaIcon size={tamanho} /> : <EstrelaVaziaIcon size={tamanho} className="text-sv-tinta-2" />}
          </button>
        );
      })}
    </div>
  );
}
