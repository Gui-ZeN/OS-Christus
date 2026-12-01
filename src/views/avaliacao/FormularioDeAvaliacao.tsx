import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ASPECTOS_DA_AVALIACAO, LIMITE_DO_COMENTARIO } from '../../../api/_lib/avaliacao.js';
import { Estrelas } from '../../components/ui/Estrelas';

export type AvaliacaoEnviada = {
  nota: number;
  resolveu: boolean;
  aspectos: Record<string, number>;
  comentario: string;
};

/**
 * O formulário da avaliação (notas desde 01/12/2026). Mora na página do link próprio
 * (`?avaliar=`), que não abre a OS. Só a nota e o "resolveu?" são obrigatórios: cada
 * pergunta obrigatória a mais derruba a taxa de resposta.
 *
 * `aoEnviar` lança em erro; a mensagem fica na tela até a próxima tentativa — sumir em
 * 5 s deixava a pessoa sem saber se a avaliação foi.
 */
export function FormularioDeAvaliacao({ aoEnviar }: { aoEnviar: (avaliacao: AvaliacaoEnviada) => Promise<void> }) {
  const [nota, setNota] = useState<number | null>(null);
  const [resolveu, setResolveu] = useState<boolean | null>(null);
  const [aspectos, setAspectos] = useState<Record<string, number>>({});
  const [comentario, setComentario] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const enviar = async () => {
    if (nota === null || resolveu === null || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      await aoEnviar({ nota, resolveu, aspectos, comentario: comentario.trim() });
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível enviar a avaliação agora.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <div className="mt-4 text-sm font-medium text-roman-text-main">Como foi o serviço?</div>
      <Estrelas rotulo="Nota do serviço, de 1 a 5" valor={nota} aoMudar={setNota} desabilitado={enviando} obrigatorio />

      <div className="mt-4 text-sm font-medium text-roman-text-main">O problema foi resolvido?</div>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="O problema foi resolvido?">
        {([
          [true, 'Sim'],
          [false, 'Não'],
        ] as const).map(([valor, rotulo]) => (
          <button
            key={rotulo}
            type="button"
            aria-pressed={resolveu === valor}
            onClick={() => setResolveu(valor)}
            disabled={enviando}
            className={`min-w-20 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
              resolveu === valor
                ? 'border-roman-sidebar bg-roman-sidebar text-white'
                : 'border-roman-border bg-roman-surface text-roman-text-sub hover:text-roman-text-main'
            }`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      <div className="mt-5 text-sm font-medium text-roman-text-main">
        Avalie também <span className="font-normal text-roman-text-sub">(opcional)</span>
      </div>
      <div className="mt-1 divide-y divide-roman-border/60">
        {ASPECTOS_DA_AVALIACAO.map(([chave, rotulo]) => (
          <div key={chave} className="flex flex-col py-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="text-sm text-roman-text-sub">{rotulo}</span>
            <Estrelas
              rotulo={`${rotulo}, de 1 a 5`}
              valor={aspectos[chave] ?? null}
              aoMudar={valor =>
                setAspectos(atual => {
                  const { [chave]: _, ...resto } = atual;
                  return valor === null ? resto : { ...resto, [chave]: valor };
                })
              }
              desabilitado={enviando}
              tamanho={20}
              limpavel
            />
          </div>
        ))}
      </div>

      <label htmlFor="comentario-avaliacao" className="mt-4 block text-sm text-roman-text-main">
        {resolveu === false ? 'O que faltou? (opcional)' : 'Quer deixar um comentário? (opcional)'}
      </label>
      <textarea
        id="comentario-avaliacao"
        value={comentario}
        onChange={event => setComentario(event.target.value)}
        maxLength={LIMITE_DO_COMENTARIO}
        className="mt-2 min-h-20 w-full resize-y rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
        disabled={enviando}
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-roman-text-sub">
          {nota === null || resolveu === null
            ? 'Dê a nota e diga se o problema foi resolvido para enviar.'
            : `${comentario.length}/${LIMITE_DO_COMENTARIO}`}
        </span>
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={enviando || nota === null || resolveu === null}
          className="inline-flex items-center gap-2 rounded-full bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary transition-colors hover:bg-roman-primary-hover disabled:opacity-50"
        >
          {enviando && <Loader2 size={14} className="animate-spin" />}
          Enviar avaliação
        </button>
      </div>
      {erro && (
        <p role="alert" className="mt-2 text-sm text-roman-danger">{erro}</p>
      )}
    </>
  );
}
