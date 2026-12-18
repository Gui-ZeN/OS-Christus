import { useSyncExternalStore } from 'react';
import { fetchDirectory, type DirectoryVendor } from '../services/directoryApi';

/**
 * O CADASTRO DE TERCEIROS, UMA VEZ POR SESSÃO (18/12/2026): o nome no botão "Terceiro" e no
 * "Detalhe da OS" do painel.
 *
 * ⚠️ CADA `/api/directory` LÊ TRÊS COLEÇÕES INTEIRAS (usuários, equipes e terceiros), e o
 * Firebase é o do plano gratuito. Lido a cada OS aberta, andar com J/K gastaria a cota. Aqui
 * é um pedido por sessão, e só quando uma OS com terceiro aparece; os modais que leem o
 * diretório (`useCadastrosDaOs`) atualizam esta cópia de graça.
 */
export type TerceirosDaSessao = 'ocioso' | 'carregando' | 'falhou' | DirectoryVendor[];

let estado: TerceirosDaSessao = 'ocioso';
const ouvintes = new Set<() => void>();
const publicar = (novo: TerceirosDaSessao) => {
  estado = novo;
  ouvintes.forEach(avisar => avisar());
};

/** Não repete o que já veio nem o que está no ar; o que falhou só volta quando alguém pede. */
export function carregarTerceirosDaSessao() {
  if (estado !== 'ocioso' && estado !== 'falhou') return;
  publicar('carregando');
  fetchDirectory()
    .then(d => publicar(d.vendors))
    .catch(erro => {
      console.error('Gestão: o cadastro de terceiros não carregou.', erro);
      // Um modal pode ter trazido a lista nesse meio-tempo.
      if (!Array.isArray(estado)) publicar('falhou');
    });
}

export const guardarTerceirosDaSessao = (todos: DirectoryVendor[]) => publicar(todos);

const assinar = (avisar: () => void) => {
  ouvintes.add(avisar);
  return () => {
    ouvintes.delete(avisar);
  };
};
export const useTerceirosDaSessao = () => useSyncExternalStore(assinar, () => estado);
