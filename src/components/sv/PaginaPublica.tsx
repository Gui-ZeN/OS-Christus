import type { ReactNode } from 'react';
import { AvisoIcon, CarregandoIcon, OkCirculoIcon } from '../icons/src';
import { Marca } from './Marca';

/**
 * A MOLDURA DAS PÁGINAS SEM LOGIN (Sinalização de Obra, 12/2026): formulário,
 * acompanhamento, avaliação, confirmação de visita e revisão semanal.
 *
 * O topo preto estreito com o SERV3 é o mesmo da Gestão: quem pede manutenção vê o
 * mundo de quem atende. Abaixo, uma coluna de leitura no chão claro.
 *
 * ⚠️ A ROLAGEM MORA AQUI, e não no `body`. `html`, `body` e `#root` têm
 * `overflow: hidden` (o app é de altura fixa). As páginas antigas usavam
 * `min-h-screen` sem rolagem própria: no celular, o fim do formulário de avaliação
 * ficava abaixo da dobra e não havia como chegar nele.
 */
export function PaginaPublica({
  children,
  largura = 'estreita',
  lado,
}: {
  children: ReactNode;
  /** `estreita` para uma tarefa (672px); `media` para leitura com lista (768px). */
  largura?: 'estreita' | 'media';
  /** Conteúdo à direita do topo (um "Voltar" que sai do fluxo do solicitante). */
  lado?: ReactNode;
}) {
  const coluna = largura === 'media' ? 'max-w-3xl' : 'max-w-2xl';
  // ⚠️ O ANEL DE FOCO vem da regra global de `index.css` (`button:focus-visible` e
  // cia.), que fica FORA de `@layer` e por isso vence qualquer utilitário do Tailwind,
  // seja qual for a especificidade. Ela pinta com `--color-roman-primary` (o dourado
  // antigo). Aqui a variável é redirecionada: azul no chão claro, tinta clara no topo
  // preto, onde o azul não passa 3:1.
  return (
    <div className="h-full w-full overflow-y-auto overflow-x-hidden bg-sv-chao font-sv text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
      <header className="bg-sv-topo text-sv-topo-tinta [--color-roman-primary:var(--sv-topo-tinta)]">
        <div className={`mx-auto flex h-14 w-full ${coluna} items-center justify-between gap-3 px-4 sm:px-6`}>
          <Marca tamanho={24} tom="escuro" />
          {lado}
        </div>
      </header>
      <main className={`mx-auto w-full ${coluna} px-4 pb-16 pt-6 sm:px-6 sm:pt-10`}>{children}</main>
    </div>
  );
}

/** "Ainda não sabemos": spinner e frase, anunciados ao leitor de tela. */
export function EstadoCarregando({ titulo, detalhe }: { titulo: string; detalhe?: string }) {
  return (
    <div role="status" className="flex items-start gap-3 py-6">
      <CarregandoIcon size={20} className="mt-0.5 shrink-0 animate-spin text-sv-tinta-2" />
      <div>
        <p className="text-[17px] font-semibold">{titulo}</p>
        {detalhe && <p className="mt-0.5 text-[15px] text-sv-tinta-2">{detalhe}</p>}
      </div>
    </div>
  );
}

/**
 * Aviso em placa: erro (vermelho) ou confirmação (verde). Placa branca com a borda
 * na cor do estado, e não fundo colorido: o verde do token não passa 4,5:1 como
 * texto sobre o chão, só sobre o branco.
 */
export function Aviso({
  tom,
  titulo,
  children,
  className = '',
}: {
  tom: 'erro' | 'sucesso';
  titulo: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const erro = tom === 'erro';
  const Icone = erro ? AvisoIcon : OkCirculoIcon;
  return (
    <div
      role={erro ? 'alert' : 'status'}
      className={`flex gap-3 rounded-[3px] border-2 bg-sv-placa px-4 py-3 ${erro ? 'border-sv-vermelho' : 'border-sv-verde'} ${className}`}
    >
      <Icone size={20} className={`mt-0.5 shrink-0 ${erro ? 'text-sv-vermelho' : 'text-sv-verde'}`} />
      <div className="min-w-0 text-[15px]">
        <div className="font-semibold text-sv-tinta">{titulo}</div>
        {children && <div className="mt-1 text-sv-tinta-2">{children}</div>}
      </div>
    </div>
  );
}
