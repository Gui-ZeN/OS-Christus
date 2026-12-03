import { isTicketOpen } from '../../constants/ticketLifecycle';
import type { Ticket } from '../../types';

/**
 * O VÍNCULO OS ↔ TERCEIRO — uma regra só, para a tela de Terceiros e para a triagem.
 *
 * Eram duas: a Caixa de Entrada reconstruía a seleção pelo e-mail ao reabrir a OS, e
 * a ficha do terceiro precisaria de outra. Duas regras discordam no primeiro caso de
 * borda, e o gestor vê um terceiro com "3 OS" numa tela e outra coisa na outra.
 *
 *   - OS com `vendorIds` (gravado pela triagem desde 12/2026): vale a lista, e só ela.
 *     ⚠️ `[]` é "sem terceiro" e NÃO cai para o e-mail: a triagem escolheu equipe
 *     interna, e um e-mail digitado à mão no campo não religa a OS a ninguém.
 *   - OS antiga (sem o campo): vale o e-mail exato do terceiro dentro de
 *     `assignedEmail` (lista separada por vírgula), sem caixa e sem espaço.
 *   - Terceiro sem e-mail numa OS antiga: não há vínculo. E também não há como saber
 *     se deveria haver; por isso `osDoTerceiro` devolve `completo`.
 */
export interface TerceiroDoVinculo {
  id: string;
  email?: string;
}

type OsDoVinculo = Pick<Ticket, 'vendorIds' | 'assignedEmail'>;

const emailNormalizado = (valor?: string | null) => String(valor || '').trim().toLowerCase();

export function osLigadaAoTerceiro(ticket: OsDoVinculo, terceiro: TerceiroDoVinculo): boolean {
  if (Array.isArray(ticket.vendorIds)) return ticket.vendorIds.includes(terceiro.id);
  const email = emailNormalizado(terceiro.email);
  if (!email) return false;
  return String(ticket.assignedEmail || '')
    .split(',')
    .map(emailNormalizado)
    .includes(email);
}

/** Os terceiros que a OS tem hoje — é a seleção que a triagem mostra ao reabrir. */
export function terceirosDaOs<T extends TerceiroDoVinculo>(ticket: OsDoVinculo, terceiros: T[]): T[] {
  return terceiros.filter(terceiro => osLigadaAoTerceiro(ticket, terceiro));
}

/** Os ids ligados à OS agora, por qualquer das duas regras. `todos` inclui os inativos. */
export function idsLigadosAOs(ticket: OsDoVinculo, todos: TerceiroDoVinculo[]): string[] {
  return Array.isArray(ticket.vendorIds) ? ticket.vendorIds : terceirosDaOs(ticket, todos).map(t => t.id);
}

export const mesmosIds = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id));

/**
 * O `vendorIds` que a triagem grava. `undefined` = NÃO gravar o campo (nem o
 * `assignedEmail`, que vem do mesmo diretório).
 *
 * ⚠️ Três armadilhas, todas pagas (auditor, 03/12/2026):
 *  - DIRETÓRIO SEM CARREGAR (falhou, ou ainda não respondeu): sem equipes, a equipe
 *    "Terceiro" deixa de ser externa e a conta dava `[]`. Uma nota interna desligava o
 *    terceiro da OS sem aviso. Sem diretório, não se grava nada sobre terceiro.
 *  - A ESCOLHA SÓ MOSTRA ATIVOS: um terceiro ligado à OS e que a escolha não mostra
 *    (inativo) continua ligado. Desativar "não muda as OS".
 *  - OS ANTIGA (sem o campo): o terceiro inativo ligado pelo e-mail também conta, por
 *    isso `todos` traz os inativos. Escolha que não mudou deixa a OS na regra do e-mail.
 */
export function resolverVendorIds({
  ticket,
  todos,
  ativos,
  selecionados,
  equipeExterna,
  diretorioCarregado,
}: {
  ticket: OsDoVinculo;
  todos: TerceiroDoVinculo[];
  ativos: TerceiroDoVinculo[];
  selecionados: string[];
  equipeExterna: boolean;
  diretorioCarregado: boolean;
}): string[] | undefined {
  if (!diretorioCarregado) return undefined;
  if (!equipeExterna) return [];
  const ligados = idsLigadosAOs(ticket, todos);
  const foraDaEscolha = ligados.filter(id => !ativos.some(t => t.id === id));
  const ids = Array.from(new Set([...selecionados, ...foraDaEscolha]));
  if (!Array.isArray(ticket.vendorIds) && mesmosIds(ids, ligados)) return undefined;
  return ids;
}

/** O que a triagem mostra como escolha: terceiros, e-mail manual e equipe. */
export interface EscolhaDeTerceiros {
  ids: string[];
  email: string;
  equipe: string;
}

/**
 * A PESSOA mexeu na escolha desde que ela foi montada?
 *
 * ⚠️ Uma nota interna só grava terceiro quando a resposta é sim (auditor, 03/12/2026).
 * A escolha é montada ao abrir a OS e o refresh periódico não a refaz: regravá-la em
 * toda nota desfazia o que outro gestor tinha acabado de gravar na mesma OS.
 */
export function escolhaMudou(atual: EscolhaDeTerceiros, base: EscolhaDeTerceiros): boolean {
  return !mesmosIds(atual.ids, base.ids) || atual.email.trim() !== base.email.trim() || atual.equipe !== base.equipe;
}

/** A escolha mudou o que a OS tem hoje? (para o "Salvar painel" saber se há mudança) */
export function vendorIdsMudaram(proximos: string[] | undefined, ticket: OsDoVinculo, todos: TerceiroDoVinculo[]): boolean {
  return Boolean(proximos) && !mesmosIds(proximos as string[], idsLigadosAOs(ticket, todos));
}

/**
 * As OS do terceiro, separadas em abertas e encerradas.
 *
 * `completo` diz se a contagem é a verdade inteira. Só deixa de ser quando o terceiro
 * não tem e-mail E existe alguma OS antiga (sem `vendorIds`) no recorte: aquela OS
 * pode ser dele e não há como saber. A tela usa isso para dizer "sem e-mail: OS não
 * ligadas" em vez de "0 OS", que seria uma afirmação falsa.
 */
export function osDoTerceiro<T extends OsDoVinculo & { status?: string | null }>(
  tickets: T[],
  terceiro: TerceiroDoVinculo
): { abertas: T[]; encerradas: T[]; completo: boolean } {
  const abertas: T[] = [];
  const encerradas: T[] = [];
  for (const ticket of tickets) {
    if (!osLigadaAoTerceiro(ticket, terceiro)) continue;
    (isTicketOpen(ticket.status) ? abertas : encerradas).push(ticket);
  }
  const completo = Boolean(emailNormalizado(terceiro.email)) || tickets.every(t => Array.isArray(t.vendorIds));
  return { abertas, encerradas, completo };
}

/**
 * A visita marcada é deste terceiro? O compromisso quase nunca tem `vendorId` (a tela
 * de marcar visita grava só o nome digitado), então vale o nome, sem caixa e sem
 * espaço sobrando. É a mesma ligação que o botão Cobrar do Hoje faz. Grafia diferente
 * ("Gesso Silva" × "Gessaria Silva") não liga, e a ficha diz que a fonte é o nome.
 */
export function visitaDoTerceiro(
  visita: { vendorId?: string | null; vendorName?: string | null },
  terceiro: { id: string; name: string }
): boolean {
  if (visita.vendorId && visita.vendorId === terceiro.id) return true;
  const nome = (valor?: string | null) => String(valor || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return Boolean(nome(visita.vendorName)) && nome(visita.vendorName) === nome(terceiro.name);
}
