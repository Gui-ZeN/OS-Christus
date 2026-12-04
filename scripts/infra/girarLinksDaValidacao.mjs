/**
 * O MIOLO DE `girar-links-da-validacao.mjs` — separado para o teste de integração chamar
 * com o banco do emulador (`tests/integration/girar-links-da-validacao.mjs`).
 *
 * POR QUE GIRAR (A5/Q4, decisão do dono, 04/12/2026): até a A5, o Início entregava a chave
 * de acompanhamento de TODA OS da sede a qualquer Usuario, e o botão "Timeline" a punha na
 * URL (histórico do navegador). Com ela se valida a entrega — efeito financeiro: a OS vai
 * para "Aguardando pagamento". O dono escolheu girar SÓ as OS que estão esperando essa
 * validação e reenviar o link novo a quem abriu; as outras continuam com o link dos e-mails.
 *
 * Por OS, numa transação só (tudo ou nada):
 *  - relê a OS e só segue se ela AINDA estiver em validação;
 *  - grava a chave nova (mesmo formato do POST de criação);
 *  - enfileira o aviso na outbox (`ticket.status.requester`, `motivo: 'link-girado'`): o
 *    worker que já manda o aviso de etapa manda este, montado da OS relida — com a chave
 *    nova — por `montarAvisoAoSolicitante`. Só para quem abriu: lista EXATA, sem as cópias
 *    da conversa (quem está em cópia é justamente quem pode ter a chave velha);
 *  - grava a auditoria `tickets.link.girado` SEM chave nenhuma (nem a velha, nem a nova).
 *
 * IDEMPOTÊNCIA: a rodada tem nome (`rodada`). A OS guarda `linkGiradoNaRodada`, e o item da
 * outbox tem id fixo `<OS>__link-girado-<rodada>`. Na transação, se qualquer um dos dois já
 * existe, a OS é pulada — rodar de novo a MESMA rodada (por exemplo, depois de cair no meio)
 * não gira de novo nem manda segundo e-mail. Uma rodada com outro nome gira de novo, de
 * propósito.
 *
 * Quem abriu sem e-mail válido: a chave TAMBÉM é trocada (decisão do dono, 04/12/2026) —
 * marca da rodada e auditoria normais, mas sem item na fila (não há destinatário). Sai em
 * `giradasSemAviso`, e a linha de comando manda reenviar o link pela Caixa. A marca
 * `linkGiradoNaRodada` é o que segura a repetição dessas.
 */
import { randomUUID } from 'node:crypto';
import { TICKET_STATUS } from '../../api/_lib/statusFlow.js';
import { EMAIL_OUTBOX_TYPES } from '../../api/_lib/emailOutbox.js';
import { MOTIVO_LINK_GIRADO } from '../../api/_lib/avisoDeEtapa.js';
import { firstEmail } from '../../api/_lib/email.js';
import { toDateOrNull } from '../../api/_lib/dates.js';

export const STATUS_DA_VALIDACAO = TICKET_STATUS.WAITING_MAINTENANCE_APPROVAL;
export const RODADA_PADRAO = 'a5-2026-12';
const ATOR = 'script-girar-links-da-validacao';

/** O mesmo formato do POST de criação (`api/tickets.js`). */
export function novaChaveDeAcompanhamento() {
  return `trk_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function rodadaValida(rodada) {
  return typeof rodada === 'string' && /^[a-z0-9-]{3,40}$/.test(rodada);
}

/**
 * `alvos`/`semEmail`: o que a leitura viu (com e sem e-mail de quem abriu). Na aplicação,
 * `giradas` (com aviso enfileirado), `giradasSemAviso` (chave trocada, sem destinatário:
 * reenviar pela Caixa) e `puladas` — decididas pela OS RELIDA na transação.
 * @returns {Promise<{ alvos: {id, sede}[], semEmail: {id, sede}[], giradas: string[], giradasSemAviso: {id, sede}[], puladas: {id, motivo}[] }>}
 */
export async function girarLinksDaValidacao(db, { aplicar = false, rodada = RODADA_PADRAO, agora = () => new Date() } = {}) {
  if (!rodadaValida(rodada)) throw new Error('rodada inválida: use letras minúsculas, números e hífen (3 a 40).');
  const snap = await db.collection('tickets').where('status', '==', STATUS_DA_VALIDACAO).get();
  const alvos = [];
  const semEmail = [];
  for (const doc of snap.docs) {
    const t = doc.data() || {};
    const linha = { id: doc.id, sede: String(t.sede || t.siteId || '—') };
    (firstEmail(t.requesterEmail) ? alvos : semEmail).push(linha);
  }
  const resultado = { alvos, semEmail, giradas: [], giradasSemAviso: [], puladas: [] };
  if (!aplicar) return resultado;

  const chaveDoItem = `link-girado-${rodada}`;
  for (const { id, sede } of [...alvos, ...semEmail]) {
    const ref = db.collection('tickets').doc(id);
    const itemRef = db.collection('emailOutbox').doc(`${id}__${chaveDoItem}`);
    const auditRef = db.collection('auditLogs').doc();
    const r = await db.runTransaction(async tx => {
      const [osSnap, itemSnap] = await tx.getAll(ref, itemRef);
      const data = osSnap.data() || {};
      if (!osSnap.exists || data.status !== STATUS_DA_VALIDACAO) return { pulou: 'saiu-da-validacao' };
      // A marca da OS segura também quem não tem item na fila (sem e-mail).
      if (data.linkGiradoNaRodada === rodada || itemSnap.exists) return { pulou: 'ja-girada-nesta-rodada' };
      const para = firstEmail(data.requesterEmail);
      const quando = agora();
      // O despacho confere se o aviso ainda descreve a etapa (`avisoAindaVale`): etapa e
      // `etapaRegistradaEm` iguais aos da OS. OS antiga sem o campo ganha o de agora.
      const registrada = toDateOrNull(data.etapaRegistradaEm) || quando;
      tx.set(ref, {
        trackingToken: novaChaveDeAcompanhamento(),
        linkGiradoNaRodada: rodada,
        linkGiradoEm: quando,
        // A lista do Usuario pega a chave nova pelo delta.
        updatedAt: quando,
        ...(para && !toDateOrNull(data.etapaRegistradaEm) ? { etapaRegistradaEm: registrada } : {}),
      }, { merge: true });
      if (para) {
        tx.set(itemRef, {
          id: chaveDoItem,
          commandKey: chaveDoItem,
          type: EMAIL_OUTBOX_TYPES.STATUS_REQUESTER,
          motivo: MOTIVO_LINK_GIRADO,
          ticketId: id,
          status: 'pending',
          attempts: 0,
          nextAttemptAt: null,
          etapa: STATUS_DA_VALIDACAO,
          previousStatus: STATUS_DA_VALIDACAO,
          etapaRegistradaEm: registrada.getTime(),
          destinatarios: [para],
          ator: { uid: null, role: null, label: ATOR },
          createdAt: quando,
          updatedAt: quando,
        });
      }
      // Mesma forma de `writeAuditLog`, mas DENTRO da transação: girou ⇔ auditou.
      tx.set(auditRef, {
        actor: ATOR,
        action: 'tickets.link.girado',
        entity: 'ticket',
        entityId: id,
        before: { status: data.status },
        after: { status: data.status, linkGiradoNaRodada: rodada },
        metadata: { rodada, aviso: Boolean(para), motivo: 'A5: a chave de acompanhamento saiu para colegas da sede.' },
        createdAt: quando,
      });
      return { girou: true, avisou: Boolean(para) };
    });
    if (!r.girou) resultado.puladas.push({ id, motivo: r.pulou });
    else if (r.avisou) resultado.giradas.push(id);
    else resultado.giradasSemAviso.push({ id, sede });
  }
  return resultado;
}
