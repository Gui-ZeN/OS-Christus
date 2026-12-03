/**
 * O CÓDIGO DE PRIMEIRO ACESSO (12/2026) — substitui o link de redefinição do Firebase.
 *
 * A pessoa recebe por e-mail um código (K7M-4QP-92X), digita no campo de senha do
 * login, e o sistema pede para ela criar a própria senha. Vale para o convite (o Admin
 * cadastrou) e para o "esqueci minha senha".
 *
 * Desenho conferido pelo `seguranca` antes de codar (furos F1–F15). O que mora aqui:
 *
 *   · o código nunca é gravado: o doc guarda o scrypt com salt;
 *   · um doc por e-mail (`codigosDeAcesso/{sha256(email)}`): código novo mata o velho;
 *   · conferir e definir somam no MESMO contador; no 5º erro o doc some;
 *   · ler, conferir e contar/consumir numa transação só (F6) — dois `definir` certos
 *     em paralelo passam UMA vez;
 *   · a senha vai para o uid guardado no doc, e só se a cadeia inteira bater: um
 *     cadastro Ativo com o e-mail, o `authUid` dele igual ao do doc, a conta do Auth
 *     com o mesmo e-mail e não desativada (F2).
 *
 * ⚠️ O código não vai para log, auditoria nem resposta. Nenhum `console.*` daqui
 * imprime o código, o hash ou a senha — e nem o objeto de erro inteiro, que pode
 * carregar a requisição.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getAuth } from 'firebase-admin/auth';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from './firebaseAdmin.js';
import { isValidEmail } from './email.js';

const scrypt = promisify(scryptCb);

/**
 * 30 símbolos: o alfabeto de Crockford (sem I, L, O, U) menos o 0 e o 1. Nada que se
 * confunda lido no celular ou ditado por telefone. 30^9 ≈ 2·10^13 combinações, com 5
 * tentativas por código.
 */
export const ALFABETO = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const TAMANHO_DO_CODIGO = 9;
export const MAX_TENTATIVAS = 5;
const HORA = 60 * 60 * 1000;
/** Convite 48 h (decisão do dono, 02/12/2026); esqueci 1 h. */
export const VALIDADE_MS = { convite: 48 * HORA, esqueci: HORA };
const COLECAO = 'codigosDeAcesso';

/** A ÚNICA resposta de falha de `conferir` e `definir`, para todo motivo (F10). */
export const MENSAGEM_GENERICA = 'Código inválido ou vencido. Confira o e-mail ou peça um novo código.';

// 256 - (256 % 30): bytes de 240 a 255 são descartados, senão os 16 primeiros
// símbolos sairiam com mais frequência que os outros.
const TETO_SEM_VICIO = 256 - (256 % ALFABETO.length);

export function gerarCodigo(sortear = randomBytes) {
  let codigo = '';
  while (codigo.length < TAMANHO_DO_CODIGO) {
    for (const byte of sortear(16)) {
      if (byte >= TETO_SEM_VICIO) continue;
      codigo += ALFABETO[byte % ALFABETO.length];
      if (codigo.length === TAMANHO_DO_CODIGO) break;
    }
  }
  return codigo;
}

export function formatarCodigo(codigo) {
  return `${codigo.slice(0, 3)}-${codigo.slice(3, 6)}-${codigo.slice(6)}`;
}

const FORMATO = new RegExp(`^[${ALFABETO}]{${TAMANHO_DO_CODIGO}}$`);

/** Caixa alta, sem espaço, traço (inclusive o – do celular), ponto ou sublinhado. */
export function normalizarCodigo(valor) {
  if (typeof valor !== 'string' || valor.length > 40) return null;
  const limpo = valor.toUpperCase().replace(/[\s\-‐-―_.]/g, '');
  return FORMATO.test(limpo) ? limpo : null;
}

/** E-mail de entrada: só string, sem espaço no meio (corta `\r\nBcc:`), caixa baixa. */
export function normalizarEmailDeEntrada(valor) {
  if (typeof valor !== 'string' || valor.length > 254) return null;
  const email = valor.trim().toLowerCase();
  return isValidEmail(email) ? email : null;
}

const SENHAS_OBVIAS = new Set([
  '12345678', '123456789', '1234567890', '87654321', '12341234', '11111111', '00000000',
  '12344321', 'abcd1234', 'abc12345', 'a1b2c3d4', 'qwerty12', 'qwerty123', 'qwertyui',
  'password', 'password1', 'senha123', 'senha1234', 'senha@123', 'senhasenha', 'mudar123',
  'admin123', 'christus', 'christus1', 'christus123', 'serv3123', 'iloveyou', 'aaaaaaaa',
]);

/** Motivo da recusa, ou null se a senha serve. Não toca no banco. */
export function motivoDeSenhaFraca(senha, codigo) {
  if (typeof senha !== 'string' || senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (senha.length > 128) return 'A senha pode ter no máximo 128 caracteres.';
  if (normalizarCodigo(senha) === codigo) return 'A senha não pode ser o próprio código.';
  if (SENHAS_OBVIAS.has(senha.toLowerCase())) return 'Essa senha é fácil demais de adivinhar. Escolha outra.';
  return null;
}

export function idDoCodigo(email) {
  return createHash('sha256').update(email).digest('hex');
}

async function hashDoCodigo(codigo, saltHex) {
  return (await scrypt(codigo, Buffer.from(saltHex, 'hex'), 32)).toString('hex');
}

// O caminho sem doc também roda um scrypt, para não responder mais rápido (F8).
const SALT_FICTICIO = randomBytes(16).toString('hex');
const HASH_FICTICIO = randomBytes(32).toString('hex');

function hashesIguais(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  return x.length === 32 && y.length === 32 && timingSafeEqual(x, y);
}

/**
 * A cadeia de identidade (F2). Devolve null se qualquer elo falhar — sem dizer qual.
 * Busca até 2 cadastros: com o e-mail em dois, não dá para saber de quem é (F14).
 */
export async function lerIdentidade(email) {
  const db = getAdminDb();
  const [cadastros, conta] = await Promise.all([
    db.collection('users').where('email', '==', email).limit(2).get(),
    getAuth().getUserByEmail(email).catch(error => {
      if (error?.code === 'auth/user-not-found') return null;
      throw error;
    }),
  ]);
  if (cadastros.size > 1) {
    // Só a contagem: o id de `users` nasce da parte local do e-mail (R2 do `seguranca`).
    console.warn('[acesso] e-mail em mais de um cadastro; código recusado', { cadastros: cadastros.size });
    return null;
  }
  if (cadastros.size !== 1 || !conta) return null;
  const doc = cadastros.docs[0];
  const user = doc.data() || {};
  if (user.status !== 'Ativo' || user.active === false) return null;
  if (!user.authUid || user.authUid !== conta.uid) return null;
  if (String(conta.email || '').toLowerCase() !== email) return null;
  if (conta.disabled) return null;
  return { uid: conta.uid, userId: doc.id, nome: String(user.name || '').trim() };
}

/**
 * Gera, grava e devolve o código em claro (para o e-mail). Devolve null quando o
 * limite por e-mail segura o pedido (F5): menos de 60 s desde o último, ou 3 na hora.
 *
 * ⚠️ O HISTÓRICO DE EMISSÕES MORA EM `rateLimits`, NÃO NO DOC DO CÓDIGO. O doc some no
 * 5º erro — e quem erra 5 vezes de propósito é justamente quem quer outro e-mail na
 * caixa da vítima. Guardado no doc, o limite zeraria a cada ciclo de 5 erros.
 *
 * O convite do Admin não respeita o limite (`respeitarLimite: false`), mas entra no
 * histórico.
 */
export async function emitirCodigo({ email, uid, motivo, respeitarLimite = true }) {
  if (!VALIDADE_MS[motivo]) throw new Error(`motivo de código desconhecido: ${motivo}`);
  const db = getAdminDb();
  const codigo = gerarCodigo();
  const salt = randomBytes(16).toString('hex');
  const hash = await hashDoCodigo(codigo, salt);
  const ref = db.collection(COLECAO).doc(idDoCodigo(email));
  const limiteRef = db.collection('rateLimits').doc(`acesso-email__${idDoCodigo(`limite:${email}`).slice(0, 40)}`);

  const emitido = await db.runTransaction(async tx => {
    const agora = Date.now();
    const snap = await tx.get(limiteRef);
    const anteriores = snap.exists && Array.isArray(snap.data().emitidosEm) ? snap.data().emitidosEm : [];
    const naHora = anteriores.filter(t => typeof t === 'number' && agora - t < HORA);
    if (respeitarLimite && (naHora.some(t => agora - t < 60_000) || naHora.length >= 3)) return false;
    tx.set(ref, {
      hash,
      salt,
      uid,
      email,
      motivo,
      expiraEm: Timestamp.fromMillis(agora + VALIDADE_MS[motivo]),
      tentativas: 0,
      criadoEm: Timestamp.fromMillis(agora),
    });
    tx.set(limiteRef, { emitidosEm: [...naHora, agora].slice(-10), updatedAt: new Date() });
    return true;
  });
  return emitido ? codigo : null;
}

/**
 * Confere o código e conta o erro no mesmo contador de `conferir` e `definir`.
 * Com `consumir`, apaga o doc na mesma transação: o segundo `definir` não acha nada.
 * A identidade é lida antes; o doc guarda o uid, e os dois têm que bater.
 */
export async function verificarCodigo({ email, codigo, consumir }) {
  const db = getAdminDb();
  const identidade = await lerIdentidade(email);
  const ref = db.collection(COLECAO).doc(idDoCodigo(email));

  const resultado = await db.runTransaction(
    async tx => {
      const snap = await tx.get(ref);
      const dados = snap.exists ? snap.data() : null;
      const temHash = typeof dados?.salt === 'string' && typeof dados?.hash === 'string';
      const calculado = await hashDoCodigo(codigo, temHash ? dados.salt : SALT_FICTICIO);
      const confere = hashesIguais(calculado, temHash ? dados.hash : HASH_FICTICIO) && temHash;
      if (!dados) return { ok: false };

      const expira = typeof dados.expiraEm?.toMillis === 'function' ? dados.expiraEm.toMillis() : NaN;
      if (!temHash || !(expira > Date.now())) {
        tx.delete(ref);
        return { ok: false };
      }
      if (!confere) {
        const tentativas = (Number.isInteger(dados.tentativas) ? dados.tentativas : 0) + 1;
        if (tentativas >= MAX_TENTATIVAS) tx.delete(ref);
        else tx.update(ref, { tentativas });
        return { ok: false };
      }
      // Código certo, mas a cadeia não fecha (cadastro inativado, e-mail trocado,
      // conta desativada): o código não serve mais para ninguém.
      if (!identidade || dados.uid !== identidade.uid || dados.email !== email) {
        tx.delete(ref);
        return { ok: false };
      }
      if (consumir) tx.delete(ref);
      return { ok: true, motivo: dados.motivo };
    },
    // Dez erros em paralelo no mesmo doc disputam a mesma trava.
    { maxAttempts: 15 }
  );

  return resultado.ok ? { ...resultado, ...identidade } : { ok: false };
}

/** Apaga o código dos e-mails dados (PATCH de e-mail/status, DELETE). */
export async function apagarCodigosDeAcesso(emails) {
  const db = getAdminDb();
  const unicos = [...new Set((emails || []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean))];
  await Promise.all(unicos.map(email => db.collection(COLECAO).doc(idDoCodigo(email)).delete()));
}
