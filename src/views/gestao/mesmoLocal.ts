import { AMBIENTE_OUTRO, emOrdemCanonica, palpiteDoLocal } from '../../../api/_lib/localDaOs.js';
import type { Ticket } from '../../types';
import type { LinhaDeOs } from '../../utils/linhaDaOs';

/**
 * C4, "N ABERTAS NESTE LOCAL" (F3.5): quantas OS abertas da mesma sede caem no mesmo lugar.
 * Conta na lista que a tela JÁ TEM (A14): o território é o do servidor, e nada de rota nova.
 *
 * O lugar de cada OS: a escolha gravada no Triar (`ambientes`/`andar`); a OS antiga, sem
 * ela, cai no palpite do ASSUNTO, só o forte (o fraco, como "sala", juntaria o que não é o
 * mesmo lugar: 59 OS citam "sala", só 16 com número).
 */

/** "Outro" e "Sede inteira" não dizem um lugar: dois "Outro" não são o mesmo local. */
const VAGOS = new Set([AMBIENTE_OUTRO, 'sede-inteira']);
/** Só andar que é um andar (térreo ou número) separa; "Vários" e "Não informado" não. */
const andarPreciso = (andar: string | null | undefined) => (andar === 'terreo' || /^\d{1,2}$/.test(andar || '') ? andar : null);

export function lugarDaOs(ticket: Pick<Ticket, 'ambientes' | 'andar' | 'subject'>): { ambientes: string[]; andar: string | null } {
  const gravados = emOrdemCanonica(ticket.ambientes);
  if (gravados.length > 0) return { ambientes: gravados, andar: andarPreciso(ticket.andar) };
  const palpite = palpiteDoLocal(ticket.subject || '');
  return { ambientes: palpite.ambientes, andar: andarPreciso(palpite.andar) };
}

/**
 * As OUTRAS OS abertas no mesmo local: mesma sede + algum ambiente em comum + o mesmo andar
 * quando as duas dizem um andar preciso. Na ordem da lista.
 */
export function abertasNoMesmoLocal(linha: LinhaDeOs, todas: LinhaDeOs[]): LinhaDeOs[] {
  if (!linha.sede) return [];
  const aqui = lugarDaOs(linha.ticket);
  const ambientes = new Set(aqui.ambientes.filter(id => !VAGOS.has(id)));
  if (ambientes.size === 0) return [];
  return todas.filter(outra => {
    if (outra.ticket.id === linha.ticket.id || outra.encerrada || outra.sede !== linha.sede) return false;
    const ali = lugarDaOs(outra.ticket);
    if (!ali.ambientes.some(id => ambientes.has(id))) return false;
    return !(aqui.andar && ali.andar && aqui.andar !== ali.andar);
  });
}
