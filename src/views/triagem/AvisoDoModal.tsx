import { AlertaCirculoIcon, PessoasIcon } from '../../components/icons/src';

/** O que voltou do servidor quando a decisão não gravou. */
export type Desfecho = { tipo: 'erro'; texto: string } | { tipo: 'conflito' };

/**
 * O AVISO DENTRO DOS MODAIS DA TRIAGEM (F3.6). Erro em vermelho; o 409 em placa NEUTRA,
 * porque outra pessoa ter decidido antes não é erro de ninguém (protótipo, `.m-conflito`).
 *
 * ⚠️ A região viva fica SEMPRE montada: a que nasce junto com o texto não é lida.
 */
export function AvisoDoModal({ desfecho }: { desfecho: Desfecho | null }) {
  return (
    <div role="alert">
      {desfecho?.tipo === 'erro' && (
        <div className="mt-3 flex items-start gap-2.5 rounded-[3px] border-2 border-sv-vermelho px-3 py-2.5 text-[13.5px]">
          <AlertaCirculoIcon size={20} className="shrink-0 text-sv-vermelho" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <b className="block text-sv-vermelho">Não gravou.</b>
            {desfecho.texto} Nada mudou e a sua escolha continua aqui.
          </div>
        </div>
      )}
      {desfecho?.tipo === 'conflito' && (
        <div className="mt-3 flex items-start gap-2.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 py-2.5 text-[13.5px] text-sv-tinta-2">
          <PessoasIcon size={20} className="shrink-0 text-sv-tinta" />
          <div>
            <b className="block text-[15px] text-sv-tinta">Outra pessoa já decidiu esta mensagem.</b>
            Enquanto você olhava, ela foi resolvida por alguém da equipe. Nada foi gravado por você, e ela sai da fila.
          </div>
        </div>
      )}
    </div>
  );
}
