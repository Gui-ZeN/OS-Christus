import { resolveTicketRegion, resolveTicketSite } from './territorioDaOs.js';
import { resumoDaGarantia } from './avisoDeEtapa.js';
import { parseEmailList } from './email.js';
import { toDateOrNull } from './dates.js';

/**
 * A RESPOSTA DA EQUIPE AO SOLICITANTE — montada no SERVIDOR (F2.2b-1, 09/12/2026).
 *
 * ⚠️ ATÉ AQUI QUEM MONTAVA ERA O NAVEGADOR (`notifyTicketPublicReply`, ticketEmail.ts). Depois
 * de gravar a resposta pela ação `escrever`, a tela mandava ao `route=send` destinatário,
 * cópias, título, corpo e variáveis — e o servidor confiava. Um Gestor mandava HTML livre
 * para qualquer endereço, assinado pela caixa da casa (C13). Agora a ação enfileira um
 * item que só guarda REFERÊNCIAS (a chave da entrada, quem escreveu); o conteúdo nasce
 * aqui, da OS relida e da entrada gravada, no despacho.
 *
 * O formato é o que a tela mandava, campo a campo: o solicitante recebe o mesmo e-mail.
 * A prova é tests/integration/ouro-resposta-ao-solicitante.mjs (gravado com o fluxo antigo).
 * A única diferença deliberada: o corpo é o TEXTO GRAVADO. Só com anexo, a Caixa mandava
 * "Mensagem com anexo." e o compositor mandava só a lista; a entrada diz "Mensagem enviada
 * com anexo.", e é isso que vai.
 */

/** Teto de respostas ao solicitante por pessoa (decisão do dono, 09/12/2026). */
export const LIMITE_DE_RESPOSTAS = 20;
export const JANELA_DO_LIMITE_MS = 10 * 60 * 1000;

/** Até quando a aba velha ainda pode pedir o envio de uma resposta já gravada. */
export const JANELA_DA_ABA_VELHA_MS = 10 * 60 * 1000;

function corpoComAnexos(texto, anexos) {
  const lista = anexos
    .filter(item => String(item?.path || item?.url || '').trim())
    .map(item => `- ${item.name || 'Arquivo'}`);
  const base = String(texto || '').trim();
  if (lista.length === 0) return base;
  if (!base) return ['Anexos enviados:', ...lista].join('\n');
  return [base, '', 'Anexos enviados:', ...lista].join('\n');
}

function copiasDaOs(ticket) {
  const bruto = ticket?.requesterCcEmails;
  return Array.isArray(bruto)
    ? bruto.map(email => String(email || '')).filter(Boolean)
    : parseEmailList(bruto || ticket?.requesterCcEmail || '');
}

/**
 * O corpo que o `handleSend` recebe para a resposta, ou `null` quando a OS não tem a quem
 * mandar. `ticket` é a OS RELIDA no despacho; `entrada`, a de `historyEntries/<chave>`.
 *
 * ⚠️ AS CÓPIAS SÃO AS DA OS, com `overrideConversationCopies` (seguranca, A3): a lista da
 * conversa (`emailThreads.toEmail`/`ccEmail`) era escrita pelo pedido do modo livre e não é
 * lida aqui.
 */
export function montarRespostaAoSolicitante(ticket, entrada, item, { baseUrl, regions = [], sites = [] }) {
  const toEmail = String(ticket?.requesterEmail ?? '').trim();
  if (!parseEmailList(toEmail).length) return null;

  const anexos = Array.isArray(entrada?.attachments) ? entrada.attachments : [];
  const bodyText = corpoComAnexos(entrada?.text, anexos);
  // Sem o papel: "Caio (Gestor)" leva para fora o organograma interno (decisão registrada
  // na Caixa, InboxView). O rótulo com papel fica no histórico e na auditoria.
  const remetente = String(item?.remetente || '').trim() || 'Gestão';
  const regiao = resolveTicketRegion(ticket, regions, sites);
  const sede = resolveTicketSite(ticket, sites);

  return {
    ticketId: ticket.id,
    trackingToken: ticket.trackingToken,
    toEmail,
    ccEmail: copiasDaOs(ticket).join(', '),
    overrideConversationCopies: true,
    trigger: 'EMAIL-NOVA-MENSAGEM',
    // Os da ENTRADA (caminho conferido pela ação), nunca os da OS inteira.
    attachments: anexos
      .filter(anexo => String(anexo?.path || '').trim())
      .map(anexo => ({ name: anexo.name, path: anexo.path, contentType: anexo.contentType })),
    variables: {
      requester: { name: ticket.requester, email: ticket.requesterEmail || '' },
      ticket: {
        id: ticket.id,
        subject: ticket.subject,
        status: ticket.status,
        region: regiao?.name || ticket.region || 'Não definida',
        sede: sede ? sede.code || sede.name : ticket.sede || 'Não definida',
        sector: ticket.sector,
        location: ticket.location || '',
        macroService: ticket.macroServiceName || '',
        service: ticket.serviceCatalogName || '',
      },
      tracking: { url: `${baseUrl}/?tracking=${encodeURIComponent(String(ticket.trackingToken || ''))}` },
      guarantee: { summary: resumoDaGarantia(ticket) },
      message: { sender: remetente, body: bodyText },
    },
    templateData: {
      // Quem escreveu vai no TÍTULO: é o único campo que atravessa `useBodyOnly` (ver o
      // comentário que morava em ticketEmail.ts).
      title: `${remetente} enviou uma nova mensagem`,
      ticketSubject: ticket.subject,
      status: ticket.status,
      bodyText,
      useBodyOnly: true,
      // Sem link de acompanhamento, de propósito: quem quiser responder responde o e-mail.
    },
  };
}

/** A entrada pode virar e-mail ao solicitante? Só a resposta pública da ação `escrever`. */
export function entradaDeRespostaPublica(entrada) {
  return entrada?.acao?.tipo === 'escrever' && entrada?.visibility === 'public';
}

/**
 * A ABA VELHA (transição da F2.2b-1). A tela de antes do deploy grava pela ação nova — que
 * já enfileira o e-mail — e em seguida pede o envio pelo modo livre, como sempre fez. A
 * resposta mais recente da OS, se foi gravada há até 10 min, é a candidata: o chamador
 * confere se ela já tem item na fila. Devolve o id da entrada, ou `null`.
 *
 * Lê o histórico EMBUTIDO: a resposta acabou de ser gravada, e o embutido guarda as últimas.
 */
export function respostaRecenteDaTela(historico, agora = new Date()) {
  const lista = Array.isArray(historico) ? historico : [];
  for (let i = lista.length - 1; i >= 0; i -= 1) {
    const entrada = lista[i];
    if (!entradaDeRespostaPublica(entrada)) continue;
    const quando = toDateOrNull(entrada.time);
    if (!quando || agora.getTime() - quando.getTime() > JANELA_DA_ABA_VELHA_MS) return null;
    return String(entrada.id || '') || null;
  }
  return null;
}
