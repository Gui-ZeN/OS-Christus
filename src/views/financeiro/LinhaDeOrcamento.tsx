import { forwardRef } from 'react';
import { AnexoIcon } from '../../components/icons/src';
import { formatCurrency } from '../../utils/currency';
import { anexosDoOrcamento, previstoEfetivo, realizadoEfetivo, valorDe, variacaoDe } from './orcamento';
import type { OrcamentoDaOs } from '../../types';

/**
 * AS CÉLULAS DE DINHEIRO DE UMA OS — orçado e realizado abrem o detalhamento.
 *
 * ⚠️ O REALIZADO ERA DIGITADO NA LINHA ATÉ 16/10/2026 — sem nota fiscal nenhuma: 19
 * OS tinham valor e nenhuma tinha comprovante. Agora ele abre o modal das notas
 * (valor, data do pagamento, arquivo) e a célula mostra a soma (`realizadoEfetivo`).
 *
 * Desenho da F3.9 (`.impeccable/prototipo/financeiro.html`): o valor é o próprio botão,
 * com o que existe atrás dele dito sem abrir, e o rótulo do leitor de tela conta tudo.
 */

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export const BOTAO_DE_VALOR =
  'inline-flex min-h-[30px] min-w-[118px] items-center justify-end gap-1.5 whitespace-nowrap rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-sv-placa px-2 text-[14px] tabular-nums text-sv-tinta hover:border-sv-regua-forte active:translate-y-px';

interface CelulaProps {
  osId: string;
  orcamento?: OrcamentoDaOs | null;
  onAbrir: () => void;
}

/** A CÉLULA DO REALIZADO — a soma das notas (ou o valor digitado antes delas). */
export const BotaoDeRealizado = forwardRef<HTMLButtonElement, CelulaProps>(function BotaoDeRealizado({ osId, orcamento, onAbrir }, ref) {
  const valor = realizadoEfetivo(orcamento);
  const notas = orcamento?.notas?.length || 0;
  const semArquivo = orcamento?.notas?.filter(n => !n.anexo).length || 0;
  const semNota = valor !== null && notas === 0;
  const rotulo =
    `Realizado da ${osId}: ${valor === null ? 'sem valor' : formatCurrency(valor)}` +
    `${notas ? `, ${notas} NF` : ''}${semArquivo ? `, ${semArquivo} sem arquivo` : ''}${semNota ? ', sem nota fiscal' : ''}. Abrir as notas fiscais`;
  return (
    <button ref={ref} type="button" data-abrir="realizado" onClick={onAbrir} className={BOTAO_DE_VALOR} aria-label={rotulo} title="Abrir as notas fiscais desta OS">
      <span className={valor === null ? 'text-sv-tinta-2' : ''}>{valor === null ? '—' : formatCurrency(valor)}</span>
      {notas > 0 && <span className="text-[12px] text-sv-tinta-2">{notas} NF</span>}
      {/* Nota lançada sem o arquivo: o valor conta, mas o comprovante falta. */}
      {semArquivo > 0 && <span className="text-[12px] font-semibold text-sv-vermelho">{semArquivo} sem arquivo</span>}
      {/* Valor de antes das notas: aparece, mas avisa que não tem comprovante. */}
      {semNota && <span className="text-[12px] font-semibold text-sv-vermelho">sem NF</span>}
    </button>
  );
});

/**
 * A CÉLULA DO ORÇADO — mostra o valor e abre o detalhamento: as linhas de material e a
 * proposta anexada não cabem numa célula. O valor é o `previstoEfetivo` — a soma das
 * linhas quando elas existem.
 */
export const BotaoDeOrcado = forwardRef<HTMLButtonElement, CelulaProps>(function BotaoDeOrcado({ osId, orcamento, onAbrir }, ref) {
  const valor = previstoEfetivo(orcamento);
  const linhas = orcamento?.itens?.filter(i => valorDe(i.valor) !== null).length || 0;
  const anexos = anexosDoOrcamento(orcamento).length;
  const rotulo =
    `Orçado da ${osId}: ${valor === null ? 'sem valor' : formatCurrency(valor)}` +
    `${linhas ? `, ${plural(linhas, 'linha', 'linhas')}` : ''}${anexos ? `, ${plural(anexos, 'anexo', 'anexos')}` : ''}. Abrir o orçamento`;
  return (
    <button ref={ref} type="button" data-abrir="orcado" onClick={onAbrir} className={BOTAO_DE_VALOR} aria-label={rotulo} title="Abrir o orçamento desta OS">
      <span className={valor === null ? 'text-sv-tinta-2' : ''}>{valor === null ? '—' : formatCurrency(valor)}</span>
      {/* Os dois sinais do que existe atrás do número, sem abrir: quantas linhas foram
          lançadas e se há proposta anexada. */}
      {linhas > 0 && <span className="text-[12px] text-sv-tinta-2">{plural(linhas, 'linha', 'linhas')}</span>}
      {anexos > 0 && <AnexoIcon size={14} className="text-sv-tinta-2" />}
    </button>
  );
});

/**
 * A variação, quando ela existe. Ver `variacaoDe`: meia-preenchida não vira "-100%".
 *
 * ⚠️ ACIMA DO ORÇADO É VERMELHO; ABAIXO É NEUTRO, e não verde (decisão do dono, 15/12).
 * O vermelho fica só para o que pede atenção; gastar menos que o previsto não é alerta
 * nem prêmio. O sinal e a palavra (para o leitor de tela) dizem o lado, não a cor.
 */
export function Variacao({ orcamento }: { orcamento?: OrcamentoDaOs | null }) {
  const v = variacaoDe(orcamento);
  if (!v) {
    const falta = previstoEfetivo(orcamento) === null ? 'orçado' : 'realizado';
    return <span className="text-[12.5px] text-sv-tinta-2">falta o {falta}</span>;
  }
  const acima = v.diferenca > 0;
  const leitura = v.diferenca === 0 ? 'igual ao orçado' : acima ? 'acima do orçado' : 'abaixo do orçado';
  const cor = v.diferenca === 0 ? 'text-sv-tinta-2' : acima ? 'text-sv-vermelho' : 'text-sv-tinta';
  return (
    <span data-variacao={v.diferenca === 0 ? 'igual' : acima ? 'acima' : 'abaixo'} className={`whitespace-nowrap tabular-nums ${cor}`} title={leitura}>
      {acima ? '+' : ''}
      {formatCurrency(v.diferenca)}
      {v.fracao !== null && (
        <small className="ml-1 text-[12px]">
          ({acima ? '+' : ''}
          {(v.fracao * 100).toFixed(0)}%)
        </small>
      )}
      <span className="sr-only"> {leitura}</span>
    </span>
  );
}
