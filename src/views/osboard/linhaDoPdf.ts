import { suspensaVigente } from '../../../api/_lib/estadoDaOs.js';
import { etapaDe } from '../../../api/_lib/etapas.js';
import { nomeDaOs } from '../../../api/_lib/localDaOs.js';
import type { Ticket } from '../../types';
import { coerceDate } from '../../utils/date';
import { contarAcontecidos, contarMarcos } from '../../utils/marcos';
import { bloqueioParaAvancar } from '../../utils/statusChangeGuard';
import { repairMojibake } from '../../utils/text';

/**
 * UMA LINHA DO "PDF DA LISTA" — a mesma nas duas Gestões (F2.1d).
 *
 * ⚠️ AS LINHAS SAEM DA TELA, ao contrário do PDF de uma OS: o pedido é "como está na
 * tela", e refazer o recorte no servidor seria uma segunda implementação dos filtros,
 * que divergiria no dia em que só um mudasse (ver `baixarPdfDaLista`). O que muda de uma
 * Gestão para a outra é QUAIS linhas e em que ordem; as colunas são estas, na ordem de
 * `COLUNAS` em `api/_lib/listaPdf.js`.
 */

/**
 * Há quanto tempo a OS está NESTA etapa — não a idade dela.
 *
 * São perguntas diferentes e a tabela respondia a errada: OS aberta há 40 dias e
 * movida ontem não está parada há 40 dias. `stageEnteredAt` é carimbado pelo servidor
 * a cada transição; sem ele (9 OS na produção), cai para a abertura.
 */
export function diasNaEtapa(ticket: Ticket, agora: Date = new Date()): string {
  const desde = coerceDate(ticket.stageEnteredAt, ticket.time);
  const dias = Math.floor((agora.getTime() - desde.getTime()) / 86_400_000);
  if (dias <= 0) return 'hoje';
  if (dias === 1) return '1 dia';
  return `${dias} dias`;
}

/** `siteLabel`: o rótulo da sede que a tela já resolveu pelo catálogo. */
export function linhaDoPdf(ticket: Ticket, siteLabel: string, agora: Date): string[] {
  const travada = bloqueioParaAvancar(ticket);
  const macro = repairMojibake(ticket.macroServiceName || '');
  const servico = repairMojibake(ticket.serviceCatalogName || '');
  const etapa = etapaDe(ticket.status) as string;
  return [
    ticket.id,
    // O NOME DA OS (F3.5), o mesmo da tela: "Sede - Ambiente - Andar - Assunto", com a sede
    // que a tela resolveu. Papel e tela dizendo a mesma OS com nomes diferentes confundiria.
    nomeDaOs({ ...ticket, sede: siteLabel || ticket.sede, subject: repairMojibake(ticket.subject) }),
    siteLabel || '—',
    servico || macro || '—',
    repairMojibake(ticket.assignedTeam || '') || '—',
    // Sem nome, o e-mail (como `linhaDaOs`): "—" no papel diria "ninguém", e alguém assumiu.
    ticket.responsible?.name?.trim() || ticket.responsible?.email?.trim() || '—',
    // A trava vai junto porque está na tela e é o motivo de a OS não andar —
    // uma lista de cobrança sem ela manda cobrar quem não pode fazer nada.
    suspensaVigente(ticket, agora) ? `Suspensa (estava em ${etapa})` : travada ? `${etapa} · travada` : etapa,
    // Mesmo número da tela, incluindo o asterisco: papel e tela discordando sobre
    // o andamento da mesma OS é como nasce "o sistema está errado".
    `${contarAcontecidos(ticket)}/6${contarAcontecidos(ticket) > contarMarcos(ticket) ? '*' : ''}`,
    diasNaEtapa(ticket, agora),
  ];
}
