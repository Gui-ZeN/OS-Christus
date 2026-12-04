import { firstEmail } from './email.js';

/**
 * QUEM ABRIU A OS — o critério único de "esta OS é dele" (A5, 04/12/2026).
 *
 * Decisão do dono: quem não é da equipe VÊ as OS da sede, mas só recebe a chave de
 * acompanhamento (`trackingToken`: validar, reprovar, mandar mensagem, avaliar) das OS
 * que ele mesmo abriu. Este é o único lugar que decide isso.
 *
 * ⚠️ O E-MAIL É O DO CADASTRO (`users.email`), NUNCA O DO TOKEN (seguranca, M1/F1). Na
 * conta de senha, o e-mail do token não exige `email_verified` e a pessoa pode trocá-lo
 * (`accounts:update`): demonstrado no emulador, o colega virava "dono" das OS de outro.
 * O cadastro só o Admin grava, e chega aqui pelo `authUid` (`authz.js`, `emailDoCadastro`).
 *
 * ⚠️ `firstEmail` DOS DOIS LADOS, E OS DOIS NÃO VAZIOS (M2). `trim().toLowerCase()` casava
 * OS sem e-mail com usuário sem e-mail (`'' === ''`) e não casava `Fulano <ana@…>`. Lista
 * legada `'a@…, b@…'` conta só o primeiro — o solicitante.
 *
 * ⚠️ NÃO É `remetenteDonoDaOs` (`remetenteDaOs.js`): aquele considera "dono" quem está em
 * cópia e os diretores. Reaproveitá-lo entregaria a chave a quem só está em CC.
 */
export function ehQuemAbriu(user, ticket) {
  const doCadastro = firstEmail(user?.emailDoCadastro);
  const daOs = firstEmail(ticket?.requesterEmail);
  return Boolean(doCadastro && daOs && doCadastro === daOs);
}
