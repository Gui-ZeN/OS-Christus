import type { ReactNode } from 'react';
import { GraficoIcon, ListaIcon } from '../../components/icons/src';
import { linkBotao } from '../../components/sv/denso';
import type { Serie } from './Graficos';

export interface Tabela {
  cabecalho: string[];
  linhas: Array<{ celulas: Array<string | number>; abrir?: () => void; rotuloDoAbrir?: string }>;
}

/**
 * UM GRÁFICO COM A SUA TABELA (F3.10). Todo gráfico tem o botão "Tabela": é a
 * alternativa em números (leitor de tela, impressão de cabeça) e, quando o gráfico abre
 * OS na Gestão, é o caminho pelo teclado — o nome da linha vira o botão que abre.
 */
export function Figura({
  id,
  titulo,
  base,
  vazio,
  frase,
  legenda,
  emTabela,
  onAlternar,
  tabela,
  className = '',
  children,
}: {
  id: string;
  titulo: string;
  base: ReactNode;
  /** Texto do estado vazio; sem ele, desenha. */
  vazio?: string | false;
  frase?: ReactNode;
  legenda?: Serie[];
  emTabela: boolean;
  onAlternar: () => void;
  tabela: Tabela;
  className?: string;
  children: ReactNode;
}) {
  return (
    <figure aria-labelledby={`h-${id}`} className={`m-0 min-w-0 ${className}`}>
      <header className="mb-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-0.5">
        <h3 id={`h-${id}`} className="text-[15px] font-semibold">
          {titulo}
        </h3>
        <p className="col-start-1 max-w-[72ch] text-[12.5px] text-sv-tinta-2 [&_b]:font-semibold [&_b]:text-sv-tinta">{base}</p>
        {!vazio && (
          <button
            type="button"
            aria-pressed={emTabela}
            onClick={onAlternar}
            className="col-start-2 row-span-2 row-start-1 inline-flex h-7 items-center gap-1.5 rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-sv-placa px-2 text-[12.5px] font-semibold text-sv-tinta-2 hover:border-sv-regua-forte hover:text-sv-tinta"
          >
            {emTabela ? <GraficoIcon size={14} /> : <ListaIcon size={14} />}
            {emTabela ? 'Gráfico' : 'Tabela'}
          </button>
        )}
      </header>
      {frase && <p className="mb-1 max-w-[80ch] text-[14px] text-sv-tinta-2 [&_b]:text-sv-tinta [&_b]:tabular-nums">{frase}</p>}
      {vazio ? (
        <p className="py-6 text-[14px] text-sv-tinta-2">{vazio}</p>
      ) : emTabela ? (
        // Rola por dentro (a do fluxo tem uma linha por semana): alcançável pelo teclado.
        <div className="max-h-[340px] overflow-auto" tabIndex={0} role="region" aria-label={`${titulo}, em tabela`}>
          <table className="w-full border-collapse text-[13.5px] tabular-nums">
            <caption className="sr-only">{titulo}</caption>
            <thead>
              <tr>
                {tabela.cabecalho.map((c, i) => (
                  <th
                    key={c}
                    scope="col"
                    className={`border-b-2 border-sv-regua-forte py-1 pr-2 text-[12.5px] font-semibold text-sv-tinta-2 ${i ? 'text-right' : 'text-left'}`}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tabela.linhas.map((linha, n) => (
                <tr key={`${linha.celulas[0]}-${n}`}>
                  {linha.celulas.map((v, i) =>
                    i === 0 ? (
                      <th key={i} scope="row" className="border-b border-sv-regua py-1 pr-2 text-left font-medium text-sv-tinta">
                        {linha.abrir ? (
                          <button type="button" className={linkBotao} onClick={linha.abrir} aria-label={linha.rotuloDoAbrir}>
                            {v}
                          </button>
                        ) : (
                          v
                        )}
                      </th>
                    ) : (
                      <td key={i} className="border-b border-sv-regua py-1 pr-2 text-right">
                        {v}
                      </td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {legenda && legenda.length > 1 && (
            <div className="legenda mb-1 mt-0.5 flex flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] text-sv-tinta-2" aria-hidden="true">
              {legenda.map(([, nome, classe]) => (
                <span key={nome} className="inline-flex items-center gap-1.5">
                  <i className={classe} />
                  {nome}
                </span>
              ))}
            </div>
          )}
          {children}
        </>
      )}
    </figure>
  );
}
