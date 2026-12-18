import { comEquipe, comTerceiroEscolhido, equipeExterna, type PropriedadesDaOs } from '../../hooks/propriedadesDaOs';
import type { TerceirosDaSessao } from '../../hooks/terceirosDaSessao';
import type { DirectoryTeam, DirectoryVendor } from '../../services/directoryApi';
import type { Ticket } from '../../types';
import { idsLigadosAOs, terceirosDaOs } from '../terceiros/vinculo';

/**
 * AS DECISÕES DO BOTÃO E DO MODAL "TERCEIRO" (18/12/2026), sem React, para o vitest provar.
 * A gravação não é daqui: é a do Editar OS (`hooks/propriedadesDaOs`).
 */

type OsComTerceiro = Pick<Ticket, 'vendorIds' | 'assignedEmail'>;

/** A OS tem terceiro? Pela lista gravada; na OS antiga (sem ela), pelo e-mail. */
export const temTerceiro = (ticket: OsComTerceiro) =>
  Array.isArray(ticket.vendorIds) ? ticket.vendorIds.length > 0 : Boolean(ticket.assignedEmail?.trim());

/**
 * O que o botão do painel escreve e o que ele diz por extenso. Sem o nome (o cadastro não
 * chegou, ou o terceiro não está nele), "Terceiro (N)": há um ligado, e o botão não finge
 * que a OS está sem ninguém. `mais` vai à parte: o nome corta com reticências, o "+1" não.
 */
export function rotuloDoTerceiro(ticket: OsComTerceiro, cadastro: TerceirosDaSessao): { texto: string; mais: string; extenso: string | null } {
  if (!temTerceiro(ticket)) return { texto: 'Terceiro', mais: '', extenso: null };
  const nomes = Array.isArray(cadastro) ? terceirosDaOs(ticket, cadastro).map(t => t.name) : [];
  const total = Math.max(Array.isArray(ticket.vendorIds) ? ticket.vendorIds.length : nomes.length, 1);
  if (nomes.length === 0) {
    return { texto: `Terceiro (${total})`, mais: '', extenso: `${total} ${total === 1 ? 'ligado' : 'ligados'}, sem o nome do cadastro` };
  }
  const semNome = total - nomes.length;
  return {
    texto: nomes[0],
    mais: total > 1 ? `+${total - 1}` : '',
    extenso: [...nomes, ...(semNome > 0 ? [`${semNome} fora do cadastro`] : [])].join(', '),
  };
}

/** A equipe que a OS passa a ter quando ganha um terceiro. */
export const equipeDeTerceiros = (equipes: DirectoryTeam[]) => equipes.find(team => team.type === 'external') ?? null;

/**
 * Pôr ou tirar um terceiro no formulário.
 *
 *  · Pôr numa OS de equipe interna (ou sem equipe) troca a equipe pela de terceiros, pela
 *    mesma regra do Editar OS (`comEquipe`). Desistir antes de salvar (tirar o único
 *    escolhido) devolve a equipe que a OS tinha: nada a gravar.
 *  · Numa OS que JÁ era de terceiro, tirar todos não troca a equipe de volta sozinho.
 *  · ⚠️ TIRAR LEVA O E-MAIL DELE JUNTO. O `emailDigitado` nasce com o `assignedEmail` inteiro;
 *    o Editar OS mostra esse campo, este modal não, e o tirado continuaria na OS pelo e-mail.
 */
export function alternarTerceiroNaOs(
  r: PropriedadesDaOs,
  terceiro: Pick<DirectoryVendor, 'id' | 'email'>,
  { equipes, antes }: { equipes: DirectoryTeam[]; antes: Pick<PropriedadesDaOs, 'equipe' | 'emailDigitado'> }
): PropriedadesDaOs {
  if (!r.terceiros.includes(terceiro.id)) {
    if (equipeExterna(r.equipe, equipes)) return comTerceiroEscolhido(r, terceiro.id);
    const equipe = equipeDeTerceiros(equipes);
    return equipe ? comTerceiroEscolhido(comEquipe(r, equipe.name), terceiro.id) : r;
  }
  const terceiros = r.terceiros.filter(id => id !== terceiro.id);
  if (terceiros.length === 0 && !equipeExterna(antes.equipe, equipes)) return { ...r, ...antes, terceiros };
  const emailDele = String(terceiro.email || '').trim().toLowerCase();
  const emailDigitado = r.emailDigitado
    .split(',')
    .map(item => item.trim())
    .filter(item => item && item.toLowerCase() !== emailDele)
    .join(', ');
  return { ...r, terceiros, emailDigitado };
}

/**
 * Os ligados que a escolha não mostra (inativos, ou fora do cadastro): continuam na OS ao
 * salvar (`resolverVendorIds`), e o modal diz quais são em vez de calar.
 */
export function ligadosForaDaEscolha(ticket: OsComTerceiro, todos: DirectoryVendor[], ativos: DirectoryVendor[]): string[] {
  return idsLigadosAOs(ticket, todos)
    .filter(id => !ativos.some(t => t.id === id))
    .map(id => {
      const inativo = todos.find(t => t.id === id);
      return inativo ? `${inativo.name} (inativo no cadastro)` : 'um terceiro fora do cadastro';
    });
}
