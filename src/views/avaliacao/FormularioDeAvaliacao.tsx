import React, { useState } from 'react';
import { AvisoIcon, CarregandoIcon, OkIcon } from '../../components/icons/src';
import { botaoAcao, campo, foco } from '../../components/sv/estilos';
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

  const titulo = 'text-[16px] font-semibold text-sv-tinta';

  return (
    <>
      <div className={`mt-6 ${titulo}`}>Como foi o serviço?</div>
      <div className="-ml-2 mt-1">
        <Estrelas rotulo="Nota do serviço, de 1 a 5" valor={nota} aoMudar={setNota} desabilitado={enviando} obrigatorio tamanho={30} />
      </div>

      <div className={`mt-5 ${titulo}`}>O problema foi resolvido?</div>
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
            // Marcada, a placa inverte (tinta cheia), como as placas-filtro da Gestão.
            className={`inline-flex h-11 min-w-24 items-center justify-center gap-1.5 rounded-[3px] border-2 border-sv-regua-forte px-4 font-placa text-[15px] font-bold uppercase tracking-[0.05em] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 ${foco} ${
              resolveu === valor ? 'bg-sv-tinta text-sv-chao' : 'bg-sv-placa text-sv-tinta hover:bg-sv-chao'
            }`}
          >
            {resolveu === valor && <OkIcon size={16} />}
            {rotulo}
          </button>
        ))}
      </div>

      <div className={`mt-6 ${titulo}`}>
        Avalie também <span className="font-normal text-sv-tinta-2">(opcional)</span>
      </div>
      <div className="mt-1 divide-y divide-sv-regua">
        {ASPECTOS_DA_AVALIACAO.map(([chave, rotulo]) => (
          <div key={chave} className="flex flex-col py-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="text-[15px] text-sv-tinta-2">{rotulo}</span>
            <div className="-ml-2 sm:ml-0">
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
                tamanho={22}
                limpavel
              />
            </div>
          </div>
        ))}
      </div>

      <label htmlFor="comentario-avaliacao" className={`mt-6 block ${titulo}`}>
        {resolveu === false ? 'O que faltou? (opcional)' : 'Quer deixar um comentário? (opcional)'}
      </label>
      <textarea
        id="comentario-avaliacao"
        value={comentario}
        onChange={event => setComentario(event.target.value)}
        maxLength={LIMITE_DO_COMENTARIO}
        className={`${campo} mt-2 min-h-24 resize-y py-2.5`}
        disabled={enviando}
      />
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-[14px] text-sv-tinta-2 tabular-nums">
          {nota === null || resolveu === null
            ? 'Dê a nota e diga se o problema foi resolvido para enviar.'
            : `${comentario.length}/${LIMITE_DO_COMENTARIO} caracteres`}
        </span>
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={enviando || nota === null || resolveu === null}
          className={`${botaoAcao} w-full sm:w-auto`}
        >
          {enviando && <CarregandoIcon size={18} className="animate-spin" />}
          Enviar avaliação
        </button>
      </div>
      {erro && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-[15px] font-semibold text-sv-vermelho">
          <AvisoIcon size={18} className="mt-0.5 shrink-0" />
          {erro}
        </p>
      )}
    </>
  );
}
