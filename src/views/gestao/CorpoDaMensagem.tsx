import { memo, useMemo, useState } from 'react';
import { SetaBaixoIcon } from '../../components/icons/src';
import { splitMessageQuote } from '../../utils/text';

/**
 * O CORPO DE UMA MENSAGEM NA LINHA DO TEMPO DA GESTÃO NOVA (F3.2, 12/2026), na
 * Sinalização de Obra. Mesmo comportamento do `MessageBody` da Caixa, que continua lá
 * com a cara dela até a virada: a mensagem nova à vista e a conversa citada (respostas
 * e encaminhamentos de antes) recolhida atrás de um botão.
 *
 * ⚠️ A REGRA DO CORTE NÃO MORA AQUI: é o `splitMessageQuote` de `utils/text`, o mesmo da
 * Caixa. Só a pele é desta tela (ADR-036: nada `roman-*` nas telas remodeladas).
 *
 * ⚠️ MENSAGEM QUE É SÓ A CITAÇÃO (a pessoa respondeu sem escrever nada, ou mandou só
 * anexo) diz isso, em vez de jogar o texto cru: era uma linha solta "Em qui… Fulano
 * escreveu:" em 28 das 854 entradas do histórico (25/08/2026). A conversa continua no botão.
 */
function CorpoDaMensagemComponent({ texto }: { texto: string }) {
  const { latest, quoted } = useMemo(() => splitMessageQuote(texto), [texto]);
  const [mostrarCitada, setMostrarCitada] = useState(false);
  const semTextoProprio = !latest.trim() && Boolean(quoted);

  return (
    <div>
      {semTextoProprio ? (
        <p className="italic text-sv-tinta-2">Sem texto novo — só a conversa citada.</p>
      ) : (
        <div className="whitespace-pre-line">{latest || texto}</div>
      )}
      {quoted && (
        <div className="mt-1.5">
          <button
            type="button"
            aria-expanded={mostrarCitada}
            onClick={() => setMostrarCitada(atual => !atual)}
            className="inline-flex min-h-6 items-center gap-1 rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-sv-placa px-2 text-[12px] font-semibold text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-tinta"
          >
            <span aria-hidden="true" className="leading-none tracking-[0.15em]">
              ···
            </span>
            {mostrarCitada ? 'Ocultar conversa anterior' : 'Mostrar conversa anterior'}
            <SetaBaixoIcon size={14} className={`shrink-0 ${mostrarCitada ? 'rotate-180' : ''}`} />
          </button>
          {mostrarCitada && (
            <div
              className="mt-1.5 whitespace-pre-line border-l-2 border-sv-tinta-3 pl-3 text-[13px] leading-relaxed text-sv-tinta-2"
            >
              {quoted}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Memo: o corte só roda de novo quando o texto muda, não a cada tecla no compositor. */
export const CorpoDaMensagem = memo(CorpoDaMensagemComponent);
