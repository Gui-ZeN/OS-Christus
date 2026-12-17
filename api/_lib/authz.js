import { createHash, timingSafeEqual } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getAdminDb } from './firebaseAdmin.js';
import { firstEmail } from './email.js';
import { HttpError } from './http.js';

/**
 * Os únicos papéis com acesso. `Object.freeze` não impede `.add` num Set — o que impede
 * é ele não ser exportado: nenhum outro módulo alcança esta instância.
 */
const PAPEIS_VALIDOS = Object.freeze(new Set(['Admin', 'Gestor', 'Usuario']));

function readBearerToken(req) {
  const header = String(req.headers.authorization || '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  return header.slice(7).trim() || null;
}

/**
 * ⚠️ A RECUSA DIZ COM QUAL E-MAIL A PESSOA ENTROU (17/12/2026). Quem escolhia outra conta
 * Google (a pessoal, um apelido) lia "sem cadastro no diretório" e não sabia o que fazer.
 * - O e-mail é o do TOKEN da própria pessoa: ela só lê de volta o que acabou de usar.
 * - A frase é a MESMA exista ou não cadastro com esse e-mail (de outra conta, ou com o
 *   e-mail do token não verificado): não vira consulta de "esse e-mail está cadastrado?".
 * - Sem "saia": o app já desloga a sessão do Firebase em todo 403 do diretório
 *   (AppContext, `logoutFirebaseAuth`), e a pessoa volta ao login para tentar outra conta.
 * - Controle e direção (U+202E etc.) saem; teto de 254 (o máximo de um endereço).
 */
function recusaSemCadastro(email) {
  const limpo = String(email || '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  const acao = 'Entre com o e-mail cadastrado ou peça o cadastro ao administrador.';
  if (!limpo) return `Esta conta não tem acesso liberado no Serv3. ${acao}`;
  const mostrado = limpo.length > 254 ? `${limpo.slice(0, 254)}…` : limpo;
  return `Você entrou como ${mostrado}, que não tem acesso liberado no Serv3. ${acao}`;
}

async function resolveAuthenticatedUser(req) {
  const token = readBearerToken(req);
  if (!token) {
    throw new HttpError(401, 'Token de autenticação ausente.');
  }

  const db = getAdminDb();
  // Token ilegível ou vencido é 401, não 500. Sem este embrulho, o erro cru do
  // Firebase escapa como "falha interna" — e foi assim que 44 sessões expiradas
  // desde 01/08 viraram "erro inesperado" no log em vez de dizer o que eram.
  //
  // ⚠️ SEM `checkRevoked`, DE PROPÓSITO (decisão do dono, 02/12/2026, F11). Depois do
  // "esqueci minha senha" o servidor revoga os refresh tokens, mas o ID token que já
  // está na mão de alguém continua aceito aqui até vencer — até 1 h. Fechar isso custa
  // uma leitura no Auth por requisição; a janela foi aceita. Quem mudar de ideia liga
  // `verifyIdToken(token, true)` e trata `auth/id-token-revoked` como 401.
  let decoded;
  try {
    decoded = await getAuth().verifyIdToken(token);
  } catch (error) {
    console.error('[authz] token recusado', error?.code || error?.message || error);
    throw new HttpError(401, 'Sessão inválida ou expirada. Entre novamente.');
  }

  let userDoc = null;
  let userDocId = null;
  if (decoded.uid) {
    const byUid = await db.collection('users').where('authUid', '==', decoded.uid).limit(1).get();
    if (!byUid.empty) {
      userDoc = byUid.docs[0].data();
      userDocId = byUid.docs[0].id;
    }
  }

  /**
   * ⚠️ PELO E-MAIL, SÓ COM E-MAIL VERIFICADO E CADASTRO SEM DONO (14/10/2026).
   *
   * Este caminho existe para cadastro antigo sem `authUid`. Ele aceitava qualquer
   * token com aquele e-mail: quem criasse uma conta no Firebase com o endereço de
   * um funcionário herdaria o papel dele. O que segurava era só a configuração do
   * projeto (cadastro público desligado), não o código — auditoria de segurança.
   *
   * Conta de senha criada pelo painel tem `emailVerified` false, mas grava o
   * `authUid` no cadastro e entra pelo caminho de cima. Login Google vem verificado.
   */
  if (!userDoc && decoded.email && decoded.email_verified === true) {
    const byEmail = await db.collection('users').where('email', '==', String(decoded.email).toLowerCase()).limit(1).get();
    const candidato = byEmail.empty ? null : byEmail.docs[0].data();
    // Cadastro que já pertence a OUTRA conta não é herdado por e-mail.
    if (candidato && (!candidato.authUid || candidato.authUid === decoded.uid)) {
      userDoc = candidato;
      userDocId = byEmail.docs[0].id;
    }
  }

  if (!userDoc) {
    throw new HttpError(403, recusaSemCadastro(decoded.email));
  }

  if (userDoc.status !== 'Ativo' || userDoc.active === false) {
    throw new HttpError(403, 'Usuário inativo.');
  }

  // ⚠️ PAPEL FORA DA LISTA NÃO ENTRA (04/12/2026, papel Diretor aposentado). Antes, papel
  // desconhecido caía no bloco territorial do `ticketAccess` como se fosse Usuario e nas
  // listas por papel. Um 'Diretor' que reapareça (import, restore de backup, edição no
  // console) agora para aqui, em QUALQUER rota autenticada. Comparação exata, sem trim
  // nem normalização: 'Admin ' ou 'diretor' é papel desconhecido.
  if (!(typeof userDoc.role === 'string' && PAPEIS_VALIDOS.has(userDoc.role))) {
    throw new HttpError(403, 'Papel sem acesso.');
  }

  return {
    id: userDocId,
    uid: decoded.uid,
    email: decoded.email || null,
    // ⚠️ O e-mail do TOKEN (acima) a conta de senha troca sem verificação (seguranca, F1).
    // Quem decide "é dele" lê este, o do cadastro, que só o Admin grava (A5, M1).
    emailDoCadastro: firstEmail(userDoc.email),
    name: userDoc.name || decoded.name || null,
    role: userDoc.role,
    ...territorioDoCadastro(userDoc),
  };
}

/**
 * O território que segue para a regra (`buildAllowedScope`). ⚠️ TIPO ERRADO FECHA (F3.8,
 * B12): antes, `siteIds: 'sede-dl'` (texto) virava `[]` aqui — "sem sede marcada" — e o
 * cadastro ganhava a região inteira. Agora qualquer um dos três campos presente e fora de
 * lista zera o território. `regioesInteiras` ausente/null segue ausente: é o cadastro
 * legado, com a regra de antes (adendo A2).
 */
function territorioDoCadastro(userDoc) {
  const campos = [userDoc.regionIds, userDoc.siteIds, userDoc.regioesInteiras];
  if (!campos.every(valor => valor === undefined || valor === null || Array.isArray(valor))) {
    return { regionIds: [], siteIds: [], regioesInteiras: [] };
  }
  return {
    regionIds: userDoc.regionIds || [],
    siteIds: userDoc.siteIds || [],
    ...(Array.isArray(userDoc.regioesInteiras) ? { regioesInteiras: userDoc.regioesInteiras } : {}),
  };
}

export async function requireAuthenticatedUser(req) {
  return resolveAuthenticatedUser(req);
}

export async function requireUserWithRoles(req, allowedRoles) {
  const user = await resolveAuthenticatedUser(req);
  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    return user;
  }

  if (!allowedRoles.includes(user.role)) {
    throw new HttpError(403, 'Permissão insuficiente.');
  }

  return user;
}

export async function requireAdminUser(req) {
  return requireUserWithRoles(req, ['Admin']);
}

export async function requireOperationalManager(req) {
  return requireUserWithRoles(req, ['Admin', 'Gestor']);
}

/** Rótulo do ator para audit logs, a partir do usuário autenticado. */
export function resolveActor(user, fallback = 'painel') {
  return user?.name || user?.email || fallback;
}

/** True se o papel do usuário está na lista informada. */
export function hasRole(user, roles) {
  return Array.isArray(roles) && roles.includes(user?.role);
}

/**
 * Compara segredo em tempo constante.
 *
 * Mora aqui, e não solto em cada arquivo que precisa: era uma cópia local no
 * `mail.js`, e primitiva de segurança duplicada é a que se conserta num lado e
 * fica velha no outro.
 */
export function secretsMatch(provided, expected) {
  if (!provided || !expected) return false;
  const providedHash = createHash('sha256').update(String(provided)).digest();
  const expectedHash = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(providedHash, expectedHash);
}

/**
 * Aceita o `CRON_SECRET` OU um Admin logado — mesmo par de portas dos outros
 * agendados. A porta humana continua aberta de propósito: uma rotina que só o cron
 * consegue disparar é uma rotina que ninguém consegue conferir na hora.
 */
export async function authorizeCronOrAdmin(req) {
  const header = String(req.headers.authorization || '');
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (process.env.CRON_SECRET && secretsMatch(bearer, process.env.CRON_SECRET)) return;
  await requireAdminUser(req);
}
