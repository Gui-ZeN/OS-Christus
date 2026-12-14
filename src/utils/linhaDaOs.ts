import { suspensaVigente } from '../../api/_lib/estadoDaOs.js';
import { etapaDe } from '../../api/_lib/etapas.js';
import { nomeDaOs } from '../../api/_lib/localDaOs.js';
import { ATTENTION_KIND } from '../constants/attentionKind';
import { isTicketOpen } from '../constants/ticketLifecycle';
import type { CatalogSite } from '../services/catalogApi';
import type { Ticket } from '../types';
import { coerceDate } from './date';
import { bloqueioParaAvancar } from './statusChangeGuard';
import { repairMojibake } from './text';
import { getTicketSiteLabel } from './ticketTerritory';

/**
 * A LINHA DA OS — o que a Gestão e a ficha do terceiro mostram de cada OS.
 *
 * Mora aqui, e não numa das duas telas, porque as duas precisam dizer a MESMA coisa
 * sobre a mesma OS: se cada uma derivasse "travada" ou "sem andamento" por conta
 * própria, uma acabaria discordando da outra (foi o que aconteceu, ver `semAndamento`).
 */

const FUSO = 'America/Fortaleza';
export const diaMes = (data: Date) => data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO });

export interface LinhaDeOs {
  ticket: Ticket;
  sede: string;
  /**
   * O NOME DA OS (F3.5, decisão do dono): "Sede - Ambiente - Andar - Assunto", montado na
   * leitura por `nomeDaOs` com a sede que a tela mostra (a sigla do catálogo). Só exibição:
   * o `subject` gravado e o assunto dos e-mails não mudam.
   */
  nome: string;
  local: string;
  etapa: string;
  /** Dias NESTA etapa (`stageEnteredAt`), não a idade da OS. É o número da placa. */
  dias: number;
  travada: boolean;
  semAndamento: boolean;
  proxima: string | null;
  encerrada: boolean;
  suspensa: boolean;
  /** "15/01", a revisão da suspensão vigente. */
  suspensaAte: string | null;
  /** "Macro › Serviço", ou vazio quando falta classificar. */
  classificacao: string;
  responsavel: string | null;
  /** Em minúsculas, para comparar com o e-mail de quem está logado. */
  responsavelEmail: string | null;
  agua: boolean;
}

export function linhaDaOs(ticket: Ticket, sites: CatalogSite[], agora: Date): LinhaDeOs {
  const etapa = etapaDe(ticket.status) as string;
  const encerrada = !isTicketOpen(ticket.status);
  const desde = coerceDate(ticket.stageEnteredAt, ticket.time);
  const dias = Math.max(0, Math.floor((agora.getTime() - desde.getTime()) / 86_400_000));
  const proxima = ticket.nextAction?.what
    ? `${ticket.nextAction.what}${ticket.nextAction.dueAt ? ` · ${diaMes(coerceDate(ticket.nextAction.dueAt))}` : ''}`
    : null;
  const suspensa = suspensaVigente(ticket, agora);
  const email = String(ticket.responsible?.email || '').trim().toLowerCase();
  const sede = getTicketSiteLabel(ticket, sites);
  return {
    ticket,
    sede,
    nome: nomeDaOs({ ...ticket, sede, subject: repairMojibake(ticket.subject || '') }),
    local: [ticket.sector, ticket.location].map(parte => String(parte || '').trim()).filter(Boolean).join(', '),
    etapa,
    dias,
    travada: !encerrada && Boolean(bloqueioParaAvancar(ticket)),
    /*
     * ⚠️ "SEM ANDAMENTO" É A PROJEÇÃO DO SERVIDOR (decisão do dono, 07/12/2026).
     *
     * A cópia anterior contava dias NA ETAPA ≥ 7 e dizia ser a regra do servidor. Não
     * era: `api/_lib/operationalAttention.js` conta da última movimentação (mensagem,
     * troca de etapa) ou de quando alguém assumiu, só vale com responsável, e cede a
     * vez a mensagem sem resposta, visita marcada e suspensão. Resultado: a Gestão
     * pintava de amarelo OS que conversaram ontem e a Hoje não. Aqui só se LÊ o que o
     * servidor já decidiu; o número da placa continua sendo dias na etapa.
     */
    semAndamento: !encerrada && ticket.operationalAttention?.kind === ATTENTION_KIND.NO_PROGRESS,
    proxima,
    encerrada,
    suspensa,
    suspensaAte: suspensa && ticket.attention?.reviewAt ? diaMes(coerceDate(ticket.attention.reviewAt)) : null,
    classificacao: [ticket.macroServiceName, ticket.serviceCatalogName]
      .map(parte => repairMojibake(String(parte || '')).trim())
      .filter(Boolean)
      .join(' › '),
    responsavel: ticket.responsible?.name?.trim() || email || null,
    responsavelEmail: email || null,
    agua: !encerrada && Boolean(ticket.waterIssue),
  };
}
