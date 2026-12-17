import { useEffect, useState, useSyncExternalStore } from 'react';
import type { TelaDeNovidades } from './memoria';
import { chegouPorLinkDireto, type TelaNaFrente } from './regra';

/**
 * O FIO ENTRE AS TELAS, O QUADRO E O MENU DO NOME (F3.12), sem passar por props do App.
 *
 *  · cada tela diz qual é e se carregou (`useNovidadesDaTela`);
 *  · `<Novidades>` (montado uma vez no App) lê isso e decide se abre;
 *  · o item "Novidades" do menu do nome (`Moldura`) só aparece com o `<Novidades>`
 *    montado, e o chama por aqui.
 */
let frente: TelaNaFrente | null = null;
let indice: IndiceDasNovidades | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach(ouvinte => ouvinte());
const assinar = (ouvinte: () => void) => {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
};

/**
 * A LINHA QUE CADA TELA CHAMA, antes de qualquer `return` antecipado:
 *
 *     useNovidadesDaTela('financeiro', podeAcessar && !osCarregando && !osFalharam);
 *
 * `pronta` é "carregou, sem erro e com acesso". O link direto é lido aqui, uma vez, na
 * montagem: ⚠️ na 1ª renderização, ANTES dos efeitos da tela, porque a Gestão tira o
 * `triar` da URL num efeito e grava o `os` ao abrir uma OS da lista.
 */
export function useNovidadesDaTela(tela: TelaDeNovidades, pronta: boolean) {
  const [linkDireto] = useState(() => chegouPorLinkDireto(window.location.search));
  useEffect(() => {
    const minha: TelaNaFrente = { tela, pronta, linkDireto };
    frente = minha;
    avisar();
    return () => {
      if (frente !== minha) return;
      frente = null;
      avisar();
    };
  }, [tela, pronta, linkDireto]);
}

export const useTelaNaFrente = () =>
  useSyncExternalStore(
    assinar,
    () => frente,
    () => null
  );

export interface IndiceDasNovidades {
  /** "3 de 8 vistas", ao lado do item do menu. */
  resumo: string;
  abrir: () => void;
}

export function publicarIndice(novo: IndiceDasNovidades | null) {
  indice = novo;
  avisar();
}

/** Para o menu do nome: `null` enquanto o `<Novidades>` não estiver montado. */
export const useIndiceDasNovidades = () =>
  useSyncExternalStore(
    assinar,
    () => indice,
    () => null
  );
