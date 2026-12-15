import { requireAdminUser, requireAuthenticatedUser, requireOperationalManager, resolveActor , hasRole } from './_lib/authz.js';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import { getAuth } from 'firebase-admin/auth';
import { Timestamp } from 'firebase-admin/firestore';
import { createHash, randomBytes } from 'node:crypto';
import { HttpError, readJsonBody, sendError, sendJson } from './_lib/http.js';
// A rota /api/directory vive AQUI (mesmo domínio: pessoas; o directoryApi do front
// já consumia as duas). O plano Hobby da Vercel limita 12 funções e cada api/*.js
// vira uma; o vercel.json reescreve /api/directory -> /api/users?route=directory.
import { readDirectory, seedDirectoryDefaults } from './_lib/directory.js';
import { normalizeKey, slugify } from './_lib/text.js';
import { writeAuditLog } from './_lib/auditLogs.js';
import { enviarCodigoDeAcesso } from './_lib/passwordAccess.js';
import { apagarCodigosDeAcesso, emitirCodigo } from './_lib/codigoDeAcesso.js';
import { isValidEmail as isDeliverableEmail } from './_lib/email.js';
import { fecharPorCodigo, resolverMarcas } from './_lib/ticketAccess.js';

function normalizeUser(input) {
  const regionIds = Array.isArray(input?.regionIds)
    ? input.regionIds.map(value => String(value || '').trim()).filter(Boolean)
    : [];
  const siteIds = Array.isArray(input?.siteIds)
    ? input.siteIds.map(value => String(value || '').trim()).filter(Boolean)
    : [];

  return {
    name: String(input?.name || '').trim(),
    role: String(input?.role || '').trim(),
    email: String(input?.email || '').trim().toLowerCase(),
    status: String(input?.status || 'Ativo').trim() || 'Ativo',
    regionIds,
    siteIds,
    active: input?.active !== false,
    // `=== true` e não `!== false`: quem não marcou não recebe. O padrão de um
    // aviso que chega de madrugada tem que ser o silêncio.
    avisoDeChuva: input?.avisoDeChuva === true,
  };
}

function describePasswordEmailError(error) {
  const code = String(error?.code || '').trim();
  const message = String(error?.message || '').trim();
  if (code === 'auth/invalid-email' || /invalid.*email/i.test(message)) {
    return 'E-mail inválido para envio de convite. Use um endereço completo, por exemplo nome@empresa.com.br.';
  }
  if (/\b4\d\d\b/.test(message) && /recipient|destinat|address/i.test(message)) {
    return 'O provedor recusou o destinatário. Verifique se o e-mail existe e possui domínio completo.';
  }
  return message || 'Falha ao enviar e-mail de acesso.';
}

// ⚠️ O Diretor SAIU (04/12/2026): zero contas em produção, decisão do dono. Cadastro que
// ainda tenha 'Diretor' não entra em rota nenhuma (`resolveAuthenticatedUser`) e, para
// ser salvo, precisa de um destes três papéis.
const VALID_ROLES = ['Admin', 'Gestor', 'Usuario'];

function mapRoleToClaim(role) {
  const normalized = String(role || '').trim();
  if (normalized === 'Admin') return 'admin';
  if (normalized === 'Gestor') return 'gestor';
  return 'user';
}

const claimsDoPapel = role => ({ role: mapRoleToClaim(role), appRole: role });
const normEmail = valor => String(valor ?? '').trim().toLowerCase();
const estaAtivo = user => user.status === 'Ativo' && user.active !== false;
const nomeDe = doc => String(doc.data()?.name || '').trim() || doc.id;

const MSG_PROPRIO_EMAIL = 'Peça a outro Admin para trocar o seu e-mail.';
const MSG_CADASTRO_MUDOU = 'O cadastro mudou enquanto você salvava. Nada foi alterado nesta tentativa: recarregue a lista e salve de novo.';
const msgIdExistente = (id, nome) => `Já existe um cadastro com o identificador ${id} (${nome}). Para mudar o e-mail dele, edite o cadastro.`;
const msgOutroCadastro = (nome, troca) =>
  `Esse e-mail já é do cadastro ${nome}. Nada foi alterado${troca ? ': o acesso atual deste cadastro continua como está' : ''}.`;

/**
 * Valida o cadastro que chegou. ⚠️ A quebra de linha é conferida no texto CRU, antes do
 * trim do `normalizeUser`, que tiraria o CR/LF do fim e esconderia a tentativa (T26 do
 * `seguranca`; o mesmo cuidado do e-mail de terceiro). NEL e U+2028/2029 também.
 */
function erroDoCadastro(entrada) {
  if (/[\r\n\u0085\u2028\u2029]/.test(String(entrada?.email ?? ''))) return 'O e-mail não pode ter quebra de linha.';
  const user = normalizeUser(entrada);
  if (!user.name || !user.email || !user.role) return 'name, role e email sao obrigatorios.';
  if (!VALID_ROLES.includes(user.role)) return `Perfil inválido. Use um de: ${VALID_ROLES.join(', ')}.`;
  if (user.email.length > 254 || !isDeliverableEmail(user.email)) {
    return 'Informe um e-mail completo, com domínio válido, por exemplo nome@empresa.com.br. E-mails internos como usuario@px não recebem convite de senha.';
  }
  return null;
}

/**
 * O TERRITÓRIO DO CADASTRO, RESOLVIDO PARA ID (F3.8, A11). `regionIds`, `siteIds` e
 * `regioesInteiras` chegam como id, código ou nome; gravam como os ids do catálogo
 * COMPLETO (ativos e inativos), lido agora (sem o cache de 60 s: a sede recém-criada tem
 * que poder ser dada na hora). O que não casa é RECUSADO, nunca descartado: tirar uma sede
 * fantasma do legado faria a região voltar inteira (acesso a mais).
 *
 * `regioesInteiras` (adendo A2): AUSENTE no corpo = não mexe no que está gravado (tela
 * antiga não apaga a intenção); `null` = volta à regra legada; lista = ids ⊆ `regionIds`.
 * Devolve `{ erro }` (400, com `naoResolvidas` para a tela mostrar) ou `{ campos }`.
 */
async function territorioDoCorpo(db, entrada) {
  const presentes = ['regionIds', 'siteIds', 'regioesInteiras'].filter(campo => entrada?.[campo] !== undefined && entrada?.[campo] !== null);
  const tipoErrado = presentes.find(campo => !Array.isArray(entrada[campo]));
  if (tipoErrado) return { erro: { error: `${tipoErrado} precisa ser uma lista.`, campo: tipoErrado, naoResolvidas: [] } };
  const [regioesSnap, sedesSnap] = await Promise.all([db.collection('regions').get(), db.collection('sites').get()]);
  const regioes = regioesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  const sedes = sedesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  const regionIds = resolverMarcas(entrada?.regionIds, regioes);
  if (regionIds.naoResolvidas.length) {
    return { erro: { error: `Região que não existe no catálogo: ${regionIds.naoResolvidas.join(', ')}. Tire do cadastro e salve de novo.`, campo: 'regionIds', naoResolvidas: regionIds.naoResolvidas } };
  }
  const siteIds = resolverMarcas(entrada?.siteIds, sedes);
  if (siteIds.naoResolvidas.length) {
    return { erro: { error: `Sede que não existe no catálogo: ${siteIds.naoResolvidas.join(', ')}. Tire do cadastro e salve de novo.`, campo: 'siteIds', naoResolvidas: siteIds.naoResolvidas } };
  }
  // ⚠️ Sede com código repetido grava TODAS as do código (decisão do dono, 15/12: "BN é os
  // 2 em um lugar só"): marcar `bn` ou `bn-uni` grava as duas — o cadastro mostra o que a
  // pessoa vê (`fecharPorCodigo`, a mesma da regra).
  const campos = { regionIds: regionIds.ids, siteIds: fecharPorCodigo(siteIds.ids, sedes) };
  if (entrada?.regioesInteiras === null) campos.regioesInteiras = null;
  if (Array.isArray(entrada?.regioesInteiras)) {
    const inteiras = resolverMarcas(entrada.regioesInteiras, regioes);
    const fora = [...inteiras.naoResolvidas, ...inteiras.ids.filter(id => !regionIds.ids.includes(id))];
    if (fora.length) {
      return { erro: { error: `Região inteira que não está nas regiões do cadastro: ${fora.join(', ')}.`, campo: 'regioesInteiras', naoResolvidas: fora } };
    }
    campos.regioesInteiras = inteiras.ids;
  }
  return { campos };
}

async function contaPorUid(uid) {
  if (!uid) return null;
  try {
    return await getAuth().getUser(uid);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') return null;
    throw error;
  }
}

async function contaPorEmail(email) {
  try {
    return await getAuth().getUserByEmail(email);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') return null;
    throw error;
  }
}

async function apagarConta(uid) {
  try {
    await getAuth().deleteUser(uid);
  } catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
  }
}

/**
 * Sem papel, desativada, sem senha conhecida, sem login federado e sem sessão: o que a
 * conta antiga vira ANTES de qualquer outra coisa (M1.3).
 *
 * ⚠️ O GOOGLE E A SENHA SAEM TAMBÉM (03/12/2026, bloqueio Q1 do `seguranca`, F1 do
 * `auditor`). Só claims + `disabled` deixavam o Google do e-mail antigo vinculado: se a
 * troca caísse depois deste passo, a conta ficava parada assim, e bastava algo a
 * reativar para o dono do e-mail antigo voltar com o papel. O `emailVerified: false` faz
 * o Google do dono do e-mail, se o cadastro MANTIVER esse e-mail (ciclo Inativo→Ativo,
 * Q1b), entrar pelo mesmo uid em vez de abrir outra conta.
 *
 * `estado.desligada` só vira true depois que o `disabled` foi gravado: é o que autoriza a
 * rota a dizer "o acesso antigo foi desligado" (achado 3 do `seguranca`).
 */
async function neutralizar(uid, estado = {}) {
  const auth = getAuth();
  try {
    const conta = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, null);
    await auth.updateUser(uid, { disabled: true });
    estado.desligada = true;
    const federados = conta.providerData.map(p => p.providerId).filter(p => p !== 'password');
    await auth.updateUser(uid, {
      password: randomBytes(32).toString('base64url'),
      emailVerified: false,
      ...(federados.length ? { providersToUnlink: federados } : {}),
    });
    await auth.revokeRefreshTokens(uid);
  } catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
    estado.desligada = true;
  }
}

/**
 * ⚠️ TRAVA CURTA POR CADASTRO E POR E-MAIL (03/12/2026).
 *
 * A troca apaga a conta solta do e-mail novo ANTES de criar a dela (senão o createUser
 * falha com `email-already-exists`). Sem a trava, a conta que uma troca SIMULTÂNEA
 * acabou de criar, e que ainda não tem cadastro apontando, parece solta para a outra,
 * que a apaga. Duas trocas para o mesmo e-mail (T19) ou no mesmo cadastro (T18)
 * terminavam com um cadastro apontando para uma conta inexistente. Quem chega com a
 * trava tomada recebe 409 sem tocar em nada. Prazo de 60 s: se a função morrer no meio,
 * a trava vence sozinha. Só o Admin SDK usa `travasDeConta` (o fallback das Rules
 * fecha), e o id é hash: nem e-mail nem id de cadastro em claro.
 */
const TRAVA_MS = 60_000;

async function travar(db, chaves) {
  const refs = chaves.map(chave => db.collection('travasDeConta').doc(createHash('sha256').update(chave).digest('hex')));
  const token = randomBytes(16).toString('hex');
  const livre = await db.runTransaction(async tx => {
    const snaps = await tx.getAll(...refs);
    const agora = Date.now();
    if (snaps.some(snap => snap.exists && snap.data().expiraEm?.toMillis?.() > agora)) return false;
    for (const ref of refs) tx.set(ref, { token, expiraEm: Timestamp.fromMillis(agora + TRAVA_MS) });
    return true;
  });
  if (!livre) {
    throw new HttpError(409, 'Outra alteração deste cadastro ou deste e-mail está em andamento. Aguarde alguns segundos e salve de novo.');
  }
  return async () => {
    try {
      await db.runTransaction(async tx => {
        const snaps = await tx.getAll(...refs);
        for (const snap of snaps) if (snap.exists && snap.data().token === token) tx.delete(snap.ref);
      });
    } catch (error) {
      console.error('[users] trava não liberada; ela vence sozinha', error?.code || error?.message);
    }
  };
}

/** Emite o convite (48 h) e diz se ele saiu de fato, não "não deu erro" (F1). */
async function convidar(user, authUid) {
  try {
    // O código vai só no e-mail: nem a resposta nem a auditoria o veem (F13).
    const codigo = await emitirCodigo({ email: user.email, uid: authUid, motivo: 'convite', respeitarLimite: false });
    const { enviado } = await enviarCodigoDeAcesso({ email: user.email, nome: user.name, codigo, motivo: 'convite' });
    return { passwordEmailSent: enviado, passwordEmailError: enviado ? null : 'O e-mail de acesso não saiu. Reenvie o convite.' };
  } catch (error) {
    return { passwordEmailSent: false, passwordEmailError: describePasswordEmailError(error) };
  }
}

/**
 * ⚠️ A CONTA DE LOGIN SÓ FICA QUANDO O DONO DELA É COMPROVADAMENTE O DO CADASTRO
 * (03/12/2026, desenho replanejado + parecer do `seguranca`, decisões do dono).
 *
 * "Comprovadamente" = é a conta do `authUid` do cadastro E o e-mail dela é o do cadastro.
 * Toda vez que isso não vale (cadastro novo, troca de e-mail), a conta duvidosa é
 * neutralizada e APAGADA, nasce uma conta nova sem senha e sem papel, e o convite vai
 * para o e-mail do cadastro.
 *
 * Substitui três voltas de remendo que mantinham o MESMO uid e tentavam limpar as
 * credenciais dele (senha aleatória, `providersToUnlink`, conta desativada durante um
 * "conflito"). Cada estado intermediário abriu um furo, todos provados no emulador:
 *   A1  o Google do e-mail antigo continuava vinculado ao uid do cadastro;
 *   B4  o e-mail novo já tinha uma conta solta: 500, e nada do resto rodava;
 *   P1  quem criasse antes, pelo `accounts:signUp` público, uma conta com o e-mail do
 *       futuro Gestor herdava o papel quando o Admin cadastrava;
 *   C4b qualquer edição depois do conflito reativava a conta com o Google do errado@;
 *   C5  o e-mail de um colega digitado por engano desativava a conta do editado.
 *
 * O que se apaga, e só isto: (i) a conta do `authUid` do próprio cadastro, na troca de
 * e-mail; (ii) a conta do e-mail novo que NENHUM cadastro aponta (solta: nem por
 * `authUid` nem por e-mail). A conta apontada por outro cadastro nunca é tocada (409).
 * O Auth do `os-christus` é só do Serv3 (decisão do dono): conta solta lá é nossa.
 *
 * ORDEM (M1) e o que fica se cair no meio:
 *   1. outro cadastro com o e-mail → 409, nada tocado. Conta do e-mail apontada por
 *      outro cadastro (sobra de falha antiga, e-mail divergente) → 409, nada tocado.
 *   2. apaga os códigos de acesso dos dois e-mails;
 *   3. neutraliza a conta antiga (sem claims, desativada, senha aleatória, federados
 *      desvinculados, sessões revogadas);
 *   4. apaga a conta que ocupa o e-mail novo (a solta);
 *   5. cria a conta nova, sem senha e sem claims;
 *      → falha em 3, 4 ou 5: 500, cadastro inalterado, conta antiga desativada e sem
 *        papel (fecha seguro); salvar de novo conclui (T16). A edição de rotina NÃO a
 *        reativa: 409 (Q1, ver `editarSemTrocarEmail`).
 *   6. transação: grava e-mail e `authUid` novos SE o cadastro ainda é o lido no início
 *      e nenhum outro cadastro pegou o e-mail (M3). Perdeu → apaga a conta que criou, 409.
 *      → falha (exceção): 500; a conta nova fica sem claims e sem cadastro apontando,
 *        ou seja, solta; a próxima tentativa a apaga (T17). Ela NÃO é apagada aqui
 *        porque a falha pode ser ambígua (o commit pode ter acontecido).
 *   7. claims na conta nova, só depois que o cadastro aponta para ela;
 *   8. apaga a conta antiga. Falhou → ela já está sem papel e desativada; fica o
 *      `console.error` e a auditoria `users.conta-antiga.nao-apagada` (T14/T15);
 *   9. auditoria (com `authUidAntes`/`authUidDepois`, M7);
 *  10. convite, se o cadastro está Ativo.
 *
 * O token antigo (até 1 h, F11) não acha mais cadastro: o uid dele não é o `authUid` de
 * ninguém e o fallback por e-mail do `authz.js` não acha o e-mail antigo → 403 (T12/T13).
 * Nas Rules ele ainda carrega a claim até vencer (F11, aceito pelo dono).
 */
async function darContaNova({ db, id, docRef, antes, user, actor }) {
  const novo = !antes;
  const authUidAntes = antes?.authUid || null;
  const todos = (await db.collection('users').get()).docs;

  const outro = todos.find(doc => doc.id !== id && normEmail(doc.data()?.email) === user.email);
  if (outro) throw new HttpError(409, msgOutroCadastro(nomeDe(outro), !novo));

  const ocupante = await contaPorEmail(user.email);
  const propria = Boolean(ocupante) && ocupante.uid === authUidAntes;
  if (ocupante && !propria) {
    const dono = todos.find(doc => doc.data()?.authUid === ocupante.uid);
    if (dono) {
      throw new HttpError(409, `A conta de login de ${user.email} está ligada ao cadastro ${nomeDe(dono)}, que tem outro e-mail. Nada foi alterado. Essa conta precisa ser conferida no Firebase antes de usar este e-mail.`);
    }
  }

  await apagarCodigosDeAcesso([antes?.email, user.email]);

  let nova;
  const antiga = { desligada: false };
  try {
    if (authUidAntes) await neutralizar(authUidAntes, antiga);
    if (ocupante) {
      // A própria (sobra de falha antiga: a conta do cadastro já tinha o e-mail novo)
      // também sai aqui, senão o createUser abaixo colide com ela.
      await apagarConta(ocupante.uid);
      if (!propria) {
        await writeAuditLog({
          actor,
          action: 'users.conta-solta.apagada',
          entity: 'user',
          entityId: id,
          before: null,
          after: null,
          metadata: { uid: ocupante.uid },
        });
      }
    }
    nova = await getAuth().createUser({ email: user.email, displayName: user.name, disabled: !estaAtivo(user) });
  } catch (error) {
    console.error('[users] conta de login não trocada (passos 3–5)', error?.code || String(error?.message || error).slice(0, 200));
    // Só afirma que o acesso antigo foi desligado se o `disabled` foi gravado de fato.
    throw new HttpError(500, novo
      ? 'Não foi possível criar a conta de login agora. O cadastro não foi gravado; salve de novo.'
      : antiga.desligada
        ? 'Não foi possível trocar o e-mail agora. Por segurança, o acesso antigo deste cadastro foi desligado; salve de novo para concluir.'
        : 'Não foi possível trocar o e-mail agora. O cadastro não foi alterado; salve de novo para concluir.');
  }

  let resultado;
  try {
    resultado = await db.runTransaction(async tx => {
      const docs = (await tx.get(db.collection('users'))).docs;
      const atual = docs.find(doc => doc.id === id);
      const mesmoCadastro = novo
        ? !atual
        : Boolean(atual) && (atual.data().authUid || null) === authUidAntes && normEmail(atual.data().email) === normEmail(antes.email);
      if (!mesmoCadastro) return { status: 409, error: MSG_CADASTRO_MUDOU };
      const outroAgora = docs.find(doc => doc.id !== id && normEmail(doc.data()?.email) === user.email);
      if (outroAgora) return { status: 409, error: msgOutroCadastro(nomeDe(outroAgora), !novo) };
      const agora = new Date();
      if (novo) tx.create(docRef, { id, ...user, authUid: nova.uid, createdAt: agora, updatedAt: agora });
      else tx.set(docRef, { ...user, id, authUid: nova.uid, updatedAt: agora }, { merge: true });
      return { status: 200 };
    });
  } catch (error) {
    console.error('[users] cadastro não gravado depois de criar a conta nova (passo 6)', error?.code || String(error?.message || error).slice(0, 200));
    throw new HttpError(500, 'Não foi possível gravar o cadastro agora. Salve de novo para concluir.');
  }
  if (resultado.status !== 200) {
    await apagarConta(nova.uid).catch(error => console.error('[users] conta criada para uma gravação perdida não foi apagada', { uid: nova.uid, erro: error?.code }));
    throw new HttpError(resultado.status, resultado.error);
  }

  await getAuth().setCustomUserClaims(nova.uid, claimsDoPapel(user.role));

  if (authUidAntes && !propria) {
    try {
      await getAuth().deleteUser(authUidAntes);
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') {
        console.error('[users] conta antiga desativada e sem papel, mas não apagada', { uid: authUidAntes, erro: error?.code || error?.message });
        await writeAuditLog({
          actor,
          action: 'users.conta-antiga.nao-apagada',
          entity: 'user',
          entityId: id,
          before: null,
          after: null,
          metadata: { uid: authUidAntes },
        });
      }
    }
  }

  await writeAuditLog({
    actor,
    action: novo ? 'users.create' : 'users.update',
    entity: 'user',
    entityId: id,
    before: antes,
    after: { id, ...user, authUid: nova.uid },
    metadata: novo ? null : { authUidAntes, authUidDepois: nova.uid },
  });

  const convite = estaAtivo(user) ? await convidar(user, nova.uid) : null;
  return { authUid: nova.uid, ...(convite || {}) };
}

/**
 * Edição sem troca de e-mail (nome, papel, sedes, status): a conta do `authUid` segue a
 * mesma, com nome, `disabled` e claims atualizados. Nenhuma conta é criada ou apagada.
 *
 * ⚠️ CADASTRO ANTIGO SEM CONTA (sem `authUid`, ou com `authUid` que não existe mais):
 * a edição de rotina NÃO adota conta pelo e-mail (decisão do dono, 03/12, T25). Antes,
 * o `upsertAuthUser` pegava a conta do e-mail e dava o papel a ela, fosse de quem fosse.
 * A pessoa segue entrando pelo fallback do `authz.js` (e-mail verificado).
 *
 * ⚠️ CONTA DO `authUid` COM OUTRO E-MAIL (sobra de falha antiga): o dono não está
 * provado, então ela não ganha papel e PERDE o que tinha (claims `null`, achado 2 do
 * `seguranca`: rebaixar o Gestor deixava `role: gestor` na conta, e as Rules liam isso).
 * Inativar ainda a desliga.
 *
 * ⚠️ CONTA NEUTRALIZADA POR UMA TROCA QUE PAROU NO MEIO (03/12/2026, bloqueio Q1 do
 * `seguranca`, F1 do `auditor`). Conta desativada, SEM claim de papel, com o cadastro
 * Ativo: é o que sobra quando a troca de e-mail cai nos passos 3–5. O e-mail do cadastro
 * ainda é o antigo (o errado@), então ela "bate" com o cadastro, e a edição de rotina
 * (só as sedes) a reativava com papel: o Google do errado@ voltava a entrar. Agora: 409,
 * nada gravado. Conta inativa legítima não cai aqui, porque a edição grava as claims
 * mesmo com o status Inativo. Para MANTER esse e-mail, o caminho é explícito: desativar
 * e reativar o cadastro (Q1b). A reativação não manda convite, como toda reativação: a
 * senha e o Google saíram na neutralização, e o dono do e-mail volta pelo Google (o
 * `emailVerified: false` faz o login cair no mesmo uid) ou pelo "esqueci".
 */
const MSG_PELA_METADE = 'A troca de e-mail deste cadastro ficou pela metade. Salve com o e-mail novo para concluir (ou desative e reative o cadastro para manter este e-mail).';

async function editarSemTrocarEmail({ db, id, docRef, antes, user, actor }) {
  const authUid = antes.authUid || null;
  const conta = await contaPorUid(authUid);
  const comprovada = Boolean(conta) && normEmail(conta.email) === user.email;
  if (comprovada && conta.disabled === true && !conta.customClaims?.role && estaAtivo(antes) && estaAtivo(user)) {
    throw new HttpError(409, MSG_PELA_METADE);
  }
  // Código de acesso pendente não sobrevive à troca de status (F2).
  const mudouStatus = antes.status !== user.status || (antes.active !== false) !== user.active;
  if (mudouStatus) await apagarCodigosDeAcesso([antes.email, user.email]);

  const gravou = await db.runTransaction(async tx => {
    const snap = await tx.get(docRef);
    const atual = snap.exists ? snap.data() : null;
    if (!atual || (atual.authUid || null) !== authUid || normEmail(atual.email) !== user.email) return false;
    tx.set(docRef, { ...user, id, updatedAt: new Date() }, { merge: true });
    return true;
  });
  if (!gravou) throw new HttpError(409, MSG_CADASTRO_MUDOU);

  if (comprovada) {
    await getAuth().updateUser(conta.uid, { displayName: user.name, disabled: !estaAtivo(user) });
    await getAuth().setCustomUserClaims(conta.uid, claimsDoPapel(user.role));
  } else if (conta) {
    console.warn('[users] a conta do cadastro tem outro e-mail; papel retirado', { uid: conta.uid });
    await getAuth().setCustomUserClaims(conta.uid, null);
    if (!estaAtivo(user)) await neutralizar(conta.uid);
  }

  await writeAuditLog({
    actor,
    action: 'users.update',
    entity: 'user',
    entityId: id,
    before: antes,
    after: { ...user, id, authUid },
  });
  return { authUid };
}

/**
 * POST e PATCH chegam aqui. POST = só cadastro novo (`podeCriar`), nunca edita; PATCH
 * com e-mail diferente do gravado = troca de e-mail; PATCH com o mesmo e-mail = edição.
 *
 * ⚠️ O ADMIN NÃO TROCA O PRÓPRIO E-MAIL por esta rota (M6, decisão do dono, 03/12): a
 * troca apaga a conta dele no meio da sessão.
 */
async function salvarCadastro({ db, admin, actor, id, user, podeCriar }) {
  const docRef = db.collection('users').doc(id);
  const primeiraLeitura = await docRef.get();
  const visto = primeiraLeitura.exists ? primeiraLeitura.data() : null;
  if (!visto && !podeCriar) throw new HttpError(404, 'Usuário não encontrado.');
  if (visto && podeCriar) throw new HttpError(409, msgIdExistente(id, String(visto.name || '').trim() || id));
  const troca = !visto || normEmail(visto.email) !== user.email;
  if (visto && troca && (admin.id === id || (visto.authUid && visto.authUid === admin.uid))) {
    throw new HttpError(400, MSG_PROPRIO_EMAIL);
  }

  const liberar = await travar(db, troca ? [`cadastro:${id}`, `email:${user.email}`] : [`cadastro:${id}`]);
  try {
    // Relido com a trava na mão: o que decide é o estado de agora, não o de antes dela.
    const snap = await docRef.get();
    const antes = snap.exists ? snap.data() : null;
    if (Boolean(antes) !== Boolean(visto) || (antes && normEmail(antes.email) !== normEmail(visto.email))) {
      throw new HttpError(409, MSG_CADASTRO_MUDOU);
    }
    // ⚠️ CORPO SEM `regioesInteiras` NÃO RESSUSCITA REGIÃO (F3.8, `seguranca`). Ausente, o
    // campo gravado ficava como estava mesmo com `regionIds` mudando: a região que saía do
    // cadastro e voltava depois voltava INTEIRA, sem ninguém ter marcado. Fica a interseção
    // do gravado com as regiões novas. Lido aqui, com a trava do cadastro na mão.
    if (user.regioesInteiras === undefined && Array.isArray(antes?.regioesInteiras)) {
      user = { ...user, regioesInteiras: antes.regioesInteiras.filter(regiao => user.regionIds.includes(regiao)) };
    }
    if (!troca) return await editarSemTrocarEmail({ db, id, docRef, antes, user, actor });
    return await darContaNova({ db, id, docRef, antes, user, actor });
  } finally {
    await liberar();
  }
}

/**
 * ⚠️ O DELETE SÓ APAGA A CONTA QUE É SÓ DESTE CADASTRO (03/12/2026, M8 do `seguranca`).
 * Pelo caminho do e-mail (cadastro sem `authUid`, ou com `authUid` que não existe mais),
 * ele apagava QUALQUER conta com aquele e-mail, inclusive a de outro cadastro ativo
 * (T24). Agora a conta só sai se nenhum OUTRO cadastro aponta para ela, nem pelo
 * `authUid` nem pelo e-mail. Vale também para o `authUid`: duas linhas antigas com o
 * mesmo uid não derrubam o acesso da outra.
 */
async function apagarContaDoExcluido(db, cadastro) {
  const conta = (await contaPorUid(cadastro.authUid)) || (cadastro.email ? await contaPorEmail(normEmail(cadastro.email)) : null);
  if (!conta) return false;
  const outros = (await db.collection('users').get()).docs.filter(doc => doc.id !== cadastro.id);
  const deOutro = outros.some(doc => doc.data()?.authUid === conta.uid || normEmail(doc.data()?.email) === normEmail(conta.email));
  if (deOutro) {
    console.warn('[users] a conta de login também é de outro cadastro; não foi apagada', { uid: conta.uid });
    return false;
  }
  await apagarConta(conta.uid);
  return true;
}

/**
 * ⚠️ TETOS DO TERCEIRO NO SERVIDOR (03/12/2026, R2 do `seguranca`).
 *
 * A tela não tem `maxLength` e o PATCH aceitava qualquer tamanho e qualquer tag: um
 * token de Gestor gravava um "contato" de 1 MB ou inventava especialidade fora da lista
 * compartilhada (`settings/thirdPartyTags`). Agora: nome ≤ 120, e-mail ≤ 254 e válido,
 * contato ≤ 200, até 20 tags de até 40, e tag NOVA só da lista. A lista é comparada sem
 * acento e sem caixa (`normalizeKey`): a triagem grava "eletrica" para "Elétrica".
 *
 * O QUE O DOC JÁ GUARDA PASSA. A remoção de especialidade (TerceirosView, que reenvia
 * cada terceiro com as tags restantes) e o ativar/desativar mandam o terceiro inteiro
 * como ele está. Sem esta exceção, um terceiro antigo com e-mail sem domínio, contato
 * longo ou tag que nunca esteve na lista (o seed grava 'civil', 'hidraulica' com a lista
 * nascendo vazia) travaria essas ações. A exceção não deixa nada crescer: tag que saiu
 * do doc só volta se estiver na lista, e o teto de 20 só cede se as tags não aumentaram.
 *
 * ⚠️ "JÁ ERA" É TAG IDÊNTICA, CARACTERE POR CARACTERE (03/12/2026, bloqueio do
 * `seguranca`). Casava pela `normalizeKey`, que tira as marcas de acento (U+0300–U+036F):
 * "gesso" + 30 mil U+0301 virava "gesso", herdava a exceção e furava o teto de 40 — o
 * doc chegou a 220 KB e a auditoria da edição seguinte saiu como "omitido/oversize".
 * A tela reenvia as tags exatamente como as leu, então a propagação não perde nada.
 * Só a comparação com a LISTA segue normalizada, e ela vem depois do teto de 40.
 */
function erroDoTerceiro(dados, antes, tagsDaLista) {
  const jaEra = campo => Boolean(antes) && dados[campo] === String(antes[campo] ?? '').trim();
  if (dados.name.length > 120 && !jaEra('name')) return 'O nome do terceiro pode ter no máximo 120 caracteres.';
  if (dados.email && !jaEra('email')) {
    if (dados.email.length > 254) return 'O e-mail do terceiro pode ter no máximo 254 caracteres.';
    if (!isDeliverableEmail(dados.email)) {
      return 'E-mail do terceiro inválido. Use um endereço completo, por exemplo nome@empresa.com.br.';
    }
  }
  if (dados.contact.length > 200 && !jaEra('contact')) return 'O contato do terceiro pode ter no máximo 200 caracteres.';
  const tagsAntes = Array.isArray(antes?.tags) ? antes.tags : [];
  if (dados.tags.length > 20 && dados.tags.length > tagsAntes.length) {
    return 'Um terceiro pode ter no máximo 20 especialidades.';
  }
  const doDoc = new Set(tagsAntes.map(tag => String(tag)));
  const permitidas = new Set(tagsDaLista.map(normalizeKey));
  for (const tag of dados.tags.filter(item => !doDoc.has(item))) {
    if (tag.length > 40) return 'Cada especialidade pode ter no máximo 40 caracteres.';
    if (!permitidas.has(normalizeKey(tag))) {
      return `Especialidade fora da lista: ${tag}. Cadastre-a em Terceiros › Editar especialidades antes.`;
    }
  }
  return null;
}

async function handleDirectory(req, res) {
  try {
    const db = getAdminDb();

    if (req.method === 'GET') {
      const currentUser = await requireAuthenticatedUser(req);
      const directory = await readDirectory(db);
      // ⚠️ QUEM NÃO É DA EQUIPE RECEBE SÓ O PRÓPRIO CADASTRO, PELO ID (04/12/2026,
      // seguranca R4). Era pelo e-mail do TOKEN, que a conta de senha troca sozinha: o
      // Usuario que pusesse o e-mail de um Gestor na própria conta recebia o cadastro dele.
      // O id é o do cadastro que `resolveAuthenticatedUser` achou.
      const users =
        hasRole(currentUser, ['Admin', 'Gestor'])
          ? directory.users
          : directory.users.filter(user => user.id === currentUser.id);
      // ⚠️ TERCEIROS SÓ PARA QUEM USA (03/12/2026, R1 do `seguranca`, mínimo necessário
      // da LGPD). E-mail e contato de terceiro são dado pessoal de gente de fora. O
      // Usuario não tem tela que os use (Hoje, Caixa e Terceiros fechadas a ele no
      // App.tsx): recebe lista vazia.
      const vendors = hasRole(currentUser, ['Admin', 'Gestor']) ? directory.vendors : [];
      return sendJson(res, 200, {
        ok: true,
        users,
        teams: directory.teams,
        vendors,
      });
    }

    if (req.method === 'POST') {
      await requireAdminUser(req);
      const body = await readJsonBody(req);
      if (body?.seedDefaults !== true) {
        return sendJson(res, 400, { ok: false, error: 'Envie { seedDefaults: true } para popular o diretório.' });
      }
      await seedDirectoryDefaults(db);
      const directory = await readDirectory(db);
      return sendJson(res, 200, { ok: true, seeded: true, ...directory });
    }

    if (req.method === 'PATCH') {
      const gestor = await requireOperationalManager(req);
      const actor = resolveActor(gestor);
      const body = await readJsonBody(req);
      const vendor = body?.vendor || {};
      const vendorName = String(vendor.name || '').trim();
      if (!vendorName) {
        return sendJson(res, 400, { ok: false, error: 'Nome do terceiro é obrigatório.' });
      }

      /**
       * ⚠️ SEM ID = CADASTRO; COM ID = EDIÇÃO DE QUEM JÁ EXISTE (02/12/2026).
       *
       * Era `set(merge)` no id do slug: recadastrar "o mesmo nome" pela triagem (que
       * manda `email: ''`) apagava o e-mail do terceiro. Esse e-mail não é destino de
       * envio: serve para mostrar e para ligar a OS ao terceiro (`assignedEmail`).
       * Agora o cadastro recusa slug existente (409) e a edição recusa id que não
       * existe (404, em vez de virar cadastro: um id inventado no cliente não escolhe
       * onde gravar) e nome novo cujo slug já é OUTRO terceiro (409, senão ficam dois
       * com o mesmo nome). A leitura e a escrita vão na mesma transação: dois cadastros
       * simultâneos do mesmo nome dão um 200 e um 409.
       *
       * O id é sempre slug (seed, `slugify`), por isso a edição exige o mesmo formato:
       * `a/sub`, `..` e `__x__` virariam outro caminho ou um 500 do Firestore. O
       * slug é cortado em 120 para que todo id gerado aqui continue editável. Nome sem
       * letra nem número não tem slug: antes caía em `terceiro-<ms>` e cadastrava
       * duplicado a cada clique.
       */
      const idInformado = String(vendor.id || '').trim();
      const edicao = Boolean(idInformado);
      if (edicao && !/^[a-z0-9-]{1,120}$/.test(idInformado)) {
        return sendJson(res, 400, { ok: false, error: 'Terceiro inválido.' });
      }
      const slugDoNome = slugify(vendorName).slice(0, 120).replace(/-+$/, '');
      if (!slugDoNome) {
        return sendJson(res, 400, { ok: false, error: 'Informe um nome com letras ou números.' });
      }
      // Antes do trim, que tiraria o CR/LF do fim e esconderia a tentativa (R2). NEL
      // (U+0085) não é \s no JavaScript e passava no isValidEmail; U+2028/2029 também
      // quebram linha em alguns leitores.
      if (/[\r\n\u0085\u2028\u2029]/.test(String(vendor.email ?? ''))) {
        return sendJson(res, 400, { ok: false, error: 'O e-mail do terceiro não pode ter quebra de linha.' });
      }
      const id = idInformado || slugDoNome;
      // Repetidas (sem acento e sem caixa) ficam uma vez, a primeira, ANTES de contar as
      // 20: vinte cópias da mesma tag não são vinte especialidades (`seguranca`, 03/12).
      const chavesVistas = new Set();
      const tags = Array.isArray(vendor.tags)
        ? vendor.tags
            .map(tag => String(tag || '').trim())
            .filter(Boolean)
            .filter(tag => !chavesVistas.has(normalizeKey(tag)) && Boolean(chavesVistas.add(normalizeKey(tag))))
        : [];
      const dados = {
        name: vendorName,
        email: vendor.email ? String(vendor.email).trim() : '',
        contact: vendor.contact ? String(vendor.contact).trim() : '',
        tags,
        active: vendor.active !== false,
      };
      const docRef = db.collection('vendors').doc(id);
      const listaRef = db.collection('settings').doc('thirdPartyTags').collection('items').doc('default');
      const now = new Date();

      const resultado = await db.runTransaction(async tx => {
        // A lista de especialidades é lida DENTRO da transação, não antes: a remoção de
        // especialidade grava a lista e depois os terceiros, e um salvamento de outra
        // aba com a lista velha na tela poderia devolver a tag removida na janela entre
        // ler e gravar. Aqui a lista que decide é a que vale no commit (R2).
        const [snap, listaSnap] = await tx.getAll(docRef, listaRef);
        if (edicao && !snap.exists) return { status: 404 };
        if (!edicao && snap.exists) return { status: 409, nomeExistente: snap.data()?.name || id };
        const tagsDaLista = Array.isArray(listaSnap.data()?.tags) ? listaSnap.data().tags.map(tag => String(tag || '')) : [];
        const erro = erroDoTerceiro(dados, edicao ? snap.data() : null, tagsDaLista);
        if (erro) return { status: 400, erro };
        if (edicao) {
          const antes = snap.data();
          // Só quando o NOME muda de slug: o seed tem `reforma-facil` chamado "Reforma
          // Fácil LTDA"; se existir também `reforma-facil-ltda`, editar o primeiro sem
          // renomear (ex.: remover tag) não pode virar 409.
          const slugAntes = slugify(antes.name).slice(0, 120).replace(/-+$/, '');
          if (slugDoNome !== id && slugDoNome !== slugAntes) {
            const outro = await tx.get(db.collection('vendors').doc(slugDoNome));
            if (outro.exists) return { status: 409, nomeExistente: outro.data()?.name || slugDoNome };
          }
          tx.update(docRef, { id, ...dados, updatedAt: now });
          // ⚠️ O seed grava terceiro sem `contact`/`tags`: `undefined` no before faz o
          // Firestore recusar a auditoria, e o writeAuditLog só loga o erro.
          return {
            status: 200,
            before: {
              name: antes.name ?? '',
              email: antes.email ?? '',
              contact: antes.contact ?? '',
              tags: antes.tags ?? [],
              active: antes.active ?? true,
            },
          };
        }
        tx.create(docRef, { id, ...dados, createdAt: now, updatedAt: now });
        return { status: 200, before: null };
      });

      if (resultado.status === 404) {
        return sendJson(res, 404, { ok: false, error: 'Terceiro não encontrado.' });
      }
      if (resultado.status === 400) {
        return sendJson(res, 400, { ok: false, error: resultado.erro });
      }
      if (resultado.status === 409) {
        return sendJson(res, 409, { ok: false, error: `Já existe um terceiro com esse nome: ${resultado.nomeExistente}.` });
      }

      await writeAuditLog({
        actor,
        action: edicao ? 'vendors.update' : 'vendors.create',
        entity: 'vendor',
        entityId: id,
        before: resultado.before,
        after: dados,
      });

      return sendJson(res, 200, { ok: true, vendor: { id, ...dados } });
    }

    res.setHeader('Allow', 'GET, POST, PATCH');
    return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
  } catch (error) {
    return sendError(res, error, 'Falha no diretório.');
  }
}

export default async function handler(req, res) {
  const route = String(req.query?.route || '').trim().toLowerCase();
  if (route === 'directory') return handleDirectory(req, res);

  try {
    const db = getAdminDb();

    if (req.method === 'GET') {
      const currentUser = await requireAuthenticatedUser(req);
      const directory = await readDirectory(db);
      // Pelo id do cadastro, não pelo e-mail do token (seguranca R4; ver handleDirectory).
      const users =
        hasRole(currentUser, ['Admin', 'Gestor'])
          ? directory.users
          : directory.users.filter(user => user.id === currentUser.id);
      return sendJson(res, 200, { ok: true, users });
    }

    if (req.method === 'POST') {
      const admin = await requireAdminUser(req);
      const actor = resolveActor(admin);
      const body = await readJsonBody(req);
      const erro = erroDoCadastro(body?.user);
      if (erro) return sendJson(res, 400, { ok: false, error: erro });
      const territorio = await territorioDoCorpo(db, body?.user);
      if (territorio.erro) return sendJson(res, 400, { ok: false, ...territorio.erro });
      const user = { ...normalizeUser(body?.user), ...territorio.campos };
      /**
       * ⚠️ O POST SÓ CRIA, E O ID É DO SERVIDOR (03/12/2026, decisão do Chefe).
       *
       * A tela mandava id = parte local do e-mail, e "POST com id existente" era troca de
       * e-mail: cadastrar `joao@b.com` com o `joao` (de `joao@a.com`) já existente trocava
       * o e-mail do OUTRO cadastro e, com a regra da conta de login, apagava a conta dele.
       * Agora o `id` do corpo só serve para recusar: se for de um cadastro existente (tela
       * antiga em cache), 409 sem tocar em nada. O id do cadastro novo é o automático do
       * Firestore: não colide, não carrega a parte local do e-mail (dado pessoal, R2 do
       * `seguranca`) e o cliente não escolhe onde gravar. Os ids antigos ficam como estão;
       * nada lê o id como e-mail. A troca de e-mail é só do PATCH.
       */
      const idDoCorpo = typeof body?.user?.id === 'string' ? body.user.id.trim() : '';
      if (/^[A-Za-z0-9._@+-]{1,200}$/.test(idDoCorpo) && !/^\.{1,2}$/.test(idDoCorpo)) {
        const existente = await db.collection('users').doc(idDoCorpo).get();
        if (existente.exists) {
          return sendJson(res, 409, { ok: false, error: msgIdExistente(idDoCorpo, String(existente.data()?.name || '').trim() || idDoCorpo) });
        }
      }
      const id = db.collection('users').doc().id;
      const resultado = await salvarCadastro({ db, admin, actor, id, user, podeCriar: true });
      return sendJson(res, 200, { ok: true, id, ...resultado });
    }

    if (req.method === 'PATCH') {
      const admin = await requireAdminUser(req);
      const actor = resolveActor(admin);
      const body = await readJsonBody(req);
      const id = String(body?.id || '').trim();
      if (!id) {
        return sendJson(res, 400, { ok: false, error: 'id e obrigatorio.' });
      }
      const erro = erroDoCadastro(body?.updates);
      if (erro) return sendJson(res, 400, { ok: false, error: erro });
      const territorio = await territorioDoCorpo(db, body?.updates);
      if (territorio.erro) return sendJson(res, 400, { ok: false, ...territorio.erro });
      const user = { ...normalizeUser(body?.updates), ...territorio.campos };
      const resultado = await salvarCadastro({ db, admin, actor, id, user, podeCriar: false });
      return sendJson(res, 200, { ok: true, id, ...resultado });
    }

    if (req.method === 'DELETE') {
      const admin = await requireAdminUser(req);
      const actor = resolveActor(admin);
      const body = await readJsonBody(req);
      const id = String(body?.id || '').trim();
      if (!id) {
        return sendJson(res, 400, { ok: false, error: 'id é obrigatório.' });
      }

      const docRef = db.collection('users').doc(id);
      const beforeSnap = await docRef.get();
      if (!beforeSnap.exists) {
        return sendJson(res, 404, { ok: false, error: 'Usuário não encontrado.' });
      }

      const before = { id: beforeSnap.id, ...beforeSnap.data() };
      await apagarCodigosDeAcesso([before.email]);
      const contaApagada = await apagarContaDoExcluido(db, before);
      await docRef.delete();

      await writeAuditLog({
        actor,
        action: 'users.delete',
        entity: 'user',
        entityId: id,
        before,
        after: null,
      });

      return sendJson(res, 200, {
        ok: true,
        id,
        deleted: {
          firestoreUser: true,
          firebaseAuth: contaApagada,
        },
      });
    }

    res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    return sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
  } catch (error) {
    return sendError(res, error, 'Falha no endpoint de usuários.');
  }
}

