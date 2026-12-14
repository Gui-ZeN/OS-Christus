import type { Ticket } from '../types';
import { AMBIENTES, palpiteDoLocal } from '../../api/_lib/localDaOs.js';

/**
 * ONDE, extraído do texto do pedido.
 *
 * O campo `location` existe desde sempre e está inutilizável: em **214 das 270 OS**
 * ele diz "E-mail" — a triagem pergunta o local e a pessoa responde com o canal por
 * onde a mensagem chegou. Enquanto isso o lugar está escrito no assunto:
 * "GOTEIRAS TELHADO TEATRO", "Infiltração Biblioteca 5º Andar", "Portaria 01".
 *
 * Duas decisões que valem explicação:
 *
 * 1. **Etiqueta canônica, não texto livre.** Extrair "o teto do Hall do 4º andar"
 *    como frase não agrupa com "Hall 4 andar". O objetivo é justamente contar
 *    repetição, e para contar é preciso que o mesmo lugar tenha o mesmo nome.
 *
 * 2. **Derivado na leitura, não gravado.** É função pura do assunto: gravar criaria
 *    uma segunda verdade que envelhece toda vez que o vocabulário melhorar. Com ~270
 *    OS em memória, calcular na hora não custa nada.
 *    ⚠️ Desde a F3.5 (14/12/2026) a triagem GRAVA o local escolhido (`ambientes`), com o
 *    palpite só pré-marcando: a escolha de uma pessoa não envelhece com o vocabulário. O
 *    palpite derivado continua valendo para a OS antiga, que não tem `ambientes`.
 *
 * Cobertura medida em produção: 157 das 270 OS (58%). O resto não tem lugar
 * reconhecível no assunto — e aí a resposta certa é "não sei", não um palpite.
 */

// ⚠️ O VOCABULÁRIO MUDOU-SE (F3.5, 14/12/2026) para `api/_lib/localDaOs.js`, que a triagem,
// o servidor e o nome da OS também usam. Duas listas de lugares divergiriam no primeiro
// sinônimo novo, e a recorrência contaria por uma enquanto a triagem grava pela outra.

/** Os rótulos dos ambientes, pelo id (o vocabulário é o de `localDaOs.js`). */
export const PLACE_LABEL: Record<string, string> = Object.fromEntries(
  AMBIENTES.map(ambiente => [ambiente.id, ambiente.rotulo])
);

export interface PlaceHint {
  tags: string[];
  floor: string | null;
}

export function placeHintOf(subject: string | undefined | null): PlaceHint {
  // Fortes e fracos: para CONTAR repetição, "sala" e "passagem" valem (sempre valeram aqui).
  const palpite = palpiteDoLocal(subject || '');
  const andar = palpite.andar;
  const floor = andar === null ? null : andar === 'terreo' ? 'terreo' : `${andar}º andar`;
  return { tags: [...palpite.ambientes, ...palpite.sugeridos], floor };
}

export interface RecurrentPlace {
  sede: string;
  tag: string;
  ticketIds: string[];
}

/**
 * Lugares que repetem dentro de um recorte de OS.
 *
 * Serve para a pergunta que o sistema tinha os dados para responder e não respondia:
 * *"esta é a terceira goteira no mesmo telhado"*. Sem `sede` não dá para agrupar —
 * "telhado" sozinho não é lugar nenhum.
 */
export function recurrentPlaces(tickets: Ticket[], minimo = 2): RecurrentPlace[] {
  const grupos = new Map<string, RecurrentPlace>();

  for (const ticket of tickets) {
    const sede = (ticket.sede || '').trim();
    if (!sede) continue;
    // Triada (F3.5): vale a escolha gravada. Antiga, sem `ambientes`: o palpite do assunto.
    const tags = ticket.ambientes?.length ? ticket.ambientes : placeHintOf(ticket.subject).tags;
    for (const tag of tags) {
      const chave = `${sede}::${tag}`;
      const atual = grupos.get(chave) || { sede, tag, ticketIds: [] };
      atual.ticketIds.push(ticket.id);
      grupos.set(chave, atual);
    }
  }

  return [...grupos.values()]
    .filter(g => g.ticketIds.length >= minimo)
    .sort((a, b) => b.ticketIds.length - a.ticketIds.length);
}
