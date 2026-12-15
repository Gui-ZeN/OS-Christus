import type { ReactNode } from 'react';
import { AlertaCirculoIcon, AvisoIcon, FecharIcon, OkIcon } from '../../components/icons/src';
import { botaoIcone } from '../../components/sv/denso';

export type TomDoRecado = 'ok' | 'aviso' | 'erro';

/**
 * O RESULTADO DE UMA AÇÃO QUE PRECISA FICAR NA TELA (F3.8): "usuário criado, mas o
 * código não foi enviado", "backfill executado". Não é aviso que some: o texto às vezes
 * diz o que a pessoa ainda tem de fazer. Vermelho só no erro; o aviso é o amarelo do
 * ícone, não do fundo.
 */
export function Recado({ tom, children, onFechar }: { tom: TomDoRecado; children: ReactNode; onFechar?: () => void }) {
  const Icone = tom === 'erro' ? AlertaCirculoIcon : tom === 'aviso' ? AvisoIcon : OkIcon;
  return (
    <div
      className={`flex items-start gap-2.5 rounded-[3px] border-2 bg-sv-placa px-3 py-2 text-[13.5px] text-sv-tinta ${
        tom === 'erro' ? 'border-sv-vermelho' : 'border-sv-regua-forte'
      }`}
    >
      <Icone
        size={16}
        className={`mt-0.5 shrink-0 ${tom === 'erro' ? 'text-sv-vermelho' : tom === 'aviso' ? 'text-sv-tinta' : 'text-sv-verde'}`}
      />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
      {onFechar && (
        <button type="button" className={`${botaoIcone} -my-1 -mr-1.5`} aria-label="Fechar o recado" onClick={onFechar}>
          <FecharIcon size={16} />
        </button>
      )}
    </div>
  );
}
