import { useNovidadesDaTela } from '../../novidades/estado';
import { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { abaInicialDoPapel, abasDoPapel, ROTULO_DA_ABA, type Aba } from './abas';
import { AbaAcessos } from './AbaAcessos';
import { AbaAuditoria } from './AbaAuditoria';
import { AbaComunicacao } from './AbaComunicacao';
import { AbaIntegracoes } from './AbaIntegracoes';
import { AbaPrioridades } from './AbaPrioridades';
import { AbaTerritorio } from './AbaTerritorio';
import { vazio } from './estilos';

/**
 * CONFIGURAÇÕES NA MOLDURA (F3.8). Desenho: `.impeccable/prototipo/territorio.html` (2ª
 * versão, aprovada pelo dono em 04/12): o nome da tela e as abas numa faixa branca sob o
 * topo; cada aba traz as próprias placas e a própria busca (no topo, `BuscaDaMoldura`).
 *
 * Saiu daqui o "Catálogo técnico" (tela própria desde a F3.7). Entrou a Auditoria, só do
 * Admin: a rota antiga `audit-logs` abre esta tela já nela, e a `email-health`, em
 * Integrações (onde a Saúde do E-mail mora).
 *
 * O monolito `SettingsView.tsx` (2.055 linhas) virou um arquivo por aba nesta pasta.
 */
export function ConfiguracoesView({ abaPedida }: { abaPedida?: Aba }) {
  const { currentUser } = useApp();
  const papel = currentUser?.role;
  const abas = abasDoPapel(papel);
  const [aba, setAba] = useState<Aba | null>(() => abaInicialDoPapel(papel, abaPedida));
  const atual = aba && abas.includes(aba) ? aba : abaInicialDoPapel(papel);
  useNovidadesDaTela('configuracoes', Boolean(atual));

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
      <div className="flex shrink-0 items-stretch gap-x-[18px] border-b border-sv-regua bg-sv-placa px-[18px] max-md:flex-col max-md:px-3">
        <h1 className="self-center py-2 font-placa text-[22px] font-extrabold uppercase leading-none tracking-[0.03em] max-md:pb-0 max-md:pt-2.5">
          Configurações
        </h1>
        {abas.length > 0 && (
          <nav aria-label="Seções de Configurações" className="flex flex-wrap items-stretch gap-x-0.5">
            {abas.map(id => (
              <button
                key={id}
                type="button"
                aria-current={id === atual ? 'page' : undefined}
                onClick={() => setAba(id)}
                className="-mb-px inline-flex h-11 items-center whitespace-nowrap border-0 border-b-[3px] border-transparent bg-transparent px-3 font-semibold text-sv-tinta-2 hover:text-sv-tinta aria-[current=page]:border-sv-tinta aria-[current=page]:text-sv-tinta max-md:h-10 max-md:px-2"
              >
                {ROTULO_DA_ABA[id]}
              </button>
            ))}
          </nav>
        )}
      </div>

      {!atual ? (
        <div className={vazio}>
          <b className="text-[18px] text-sv-tinta">Configurações é do Admin e do Gestor.</b>
          <span>
            Seu perfil{papel ? ` (${papel === 'Usuario' ? 'Usuário' : papel})` : ''} vê as OS das sedes do seu cadastro. Para ver outra
            sede, fale com o Admin.
          </span>
        </div>
      ) : (
        <>
          {atual === 'acessos' && <AbaAcessos />}
          {atual === 'territorio' && <AbaTerritorio onAbrirAcessos={abas.includes('acessos') ? () => setAba('acessos') : undefined} />}
          {atual === 'comunicacao' && <AbaComunicacao />}
          {atual === 'prioridades' && <AbaPrioridades />}
          {atual === 'integracoes' && <AbaIntegracoes />}
          {atual === 'auditoria' && <AbaAuditoria />}
        </>
      )}
    </div>
  );
}
