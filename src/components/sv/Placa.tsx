import type { ReactNode } from 'react';

/**
 * A placa de estado (Sinalização de Obra, 12/2026): borda de 2px, cantos de 3px,
 * Barlow Condensed em caixa alta. A cor é o estado e nunca enfeite: amarelo sem
 * andamento, vermelho travada ou erro, verde concluída, azul ação. Sem estado a
 * dizer, a placa é neutra (branca de borda preta).
 */
const TONS = {
  neutra: 'border-sv-regua-forte bg-sv-placa text-sv-tinta',
  amarelo: 'border-sv-amarelo bg-sv-amarelo text-sv-sobre-amarelo',
  vermelho: 'border-sv-vermelho bg-sv-vermelho text-sv-sobre-vermelho',
  verde: 'border-sv-verde bg-sv-verde text-sv-sobre-verde',
  azul: 'border-sv-azul bg-sv-azul text-sv-sobre-azul',
  /** Um fato, não uma ação (Água, no painel da Gestão): o azul só no contorno. */
  'azul-contorno': 'border-sv-azul bg-sv-placa text-sv-azul',
} as const;

export type TomDaPlaca = keyof typeof TONS;

export function Placa({
  tom = 'neutra',
  children,
  className = '',
}: {
  tom?: TomDaPlaca;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex min-h-8 items-center gap-1.5 rounded-[3px] border-2 px-2.5 py-0.5 font-placa text-[14px] font-extrabold uppercase leading-tight tracking-[0.05em] ${TONS[tom]} ${className}`}
    >
      {children}
    </span>
  );
}
