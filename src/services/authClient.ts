import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirebaseClientAuth, isFirebaseAuthConfigured } from '../lib/firebaseClient';
import { UserFacingError } from '../utils/errorMessage';

export function isAuthEnabled() {
  return isFirebaseAuthConfigured();
}

function codigoDoErro(error: unknown) {
  return typeof error === 'object' && error && 'code' in error ? String((error as { code?: unknown }).code || '') : '';
}

export function mapFirebaseAuthError(error: unknown) {
  const code = codigoDoErro(error);

  switch (code) {
    /**
     * ⚠️ ISTO CONFIRMA QUE O E-MAIL TEM ACESSO — E É DE PROPÓSITO (17/12/2026; para o
     * `seguranca` julgar). A frase não fere a proteção contra enumeração porque:
     * 1. o Firebase só levanta este código DEPOIS de o Google autenticar a pessoa numa
     *    conta Google com aquele e-mail. Quem lê a frase já entrou no Google como dona do
     *    endereço; não dá para "perguntar" por um e-mail alheio, como no formulário de senha;
     * 2. o próprio erro do SDK já entrega isso ao navegador (o código e o
     *    `customData.email`): a frase não revela nada que o DevTools não mostre.
     * O que NÃO prometemos: "depois o Google passa a funcionar". Sem `linkWithCredential`
     * o app não vincula o Google à conta de senha, e em produção o mesmo erro pode voltar
     * na próxima tentativa com Google — por isso a frase manda entrar por senha/código.
     */
    case 'auth/account-exists-with-different-credential':
      return 'Já existe um acesso ao Serv3 com o e-mail dessa conta Google. Entre com esse e-mail e a sua senha (ou o código de acesso que chegou por e-mail).';
    case 'auth/admin-restricted-operation':
      return 'Esta conta Google não está cadastrada no Serv3. Use a conta do e-mail cadastrado ou peça o cadastro ao administrador.';
    case 'auth/unauthorized-domain':
    case 'auth/operation-not-allowed':
      return 'Login com Google indisponível. Avise o administrador.';
    case 'auth/invalid-email':
      return 'O e-mail informado e invalido. Revise o endereco e tente novamente.';
    case 'auth/user-not-found':
      return 'Nenhuma conta foi encontrada com esse e-mail.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'E-mail, senha ou código incorretos. Se é seu primeiro acesso, use o código que chegou por e-mail.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas de acesso em sequencia. Aguarde alguns minutos e tente novamente.';
    // Fechar a janela não é erro da pessoa: a frase só diz como recomeçar.
    case 'auth/popup-closed-by-user':
      return 'A janela do Google foi fechada antes de escolher a conta. Clique em entrar com Google de novo quando quiser.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela de login com Google. Libere pop-ups e tente novamente.';
    case 'auth/cancelled-popup-request':
      return 'Já há uma janela do Google aberta. Termine o login nela ou feche-a e tente de novo.';
    case 'auth/network-request-failed':
      return 'Nao foi possivel conectar ao servico de autenticacao. Verifique sua conexao e tente novamente.';
    case 'auth/missing-email':
      return 'Informe um e-mail valido para continuar.';
    default:
      return null;
  }
}

/**
 * O Firebase recusou a CREDENCIAL (não a rede, não o limite de tentativas). Só neste
 * caso o login tenta o que foi digitado como código de acesso: em erro de rede, a
 * senha certa iria para a nossa API e a pessoa leria "código inválido" (auditoria
 * de 02/12/2026).
 */
export class ErroDeCredencial extends UserFacingError {}

const CODIGOS_DE_CREDENCIAL = new Set(['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials']);

export async function loginWithEmailPassword(email: string, password: string) {
  const auth = await getFirebaseClientAuth();
  if (!auth) {
    return { email };
  }
  try {
    return await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? String((error as { code?: unknown }).code || '') : '';
    if (CODIGOS_DE_CREDENCIAL.has(code)) {
      throw new ErroDeCredencial(mapFirebaseAuthError(error) || 'E-mail, senha ou código incorretos.');
    }
    throw new UserFacingError(mapFirebaseAuthError(error) || 'Nao foi possivel concluir o login agora. Tente novamente em instantes.');
  }
}

export async function loginWithGoogle() {
  const auth = await getFirebaseClientAuth();
  if (!auth) {
    throw new UserFacingError('Login com Google indisponivel neste ambiente. A autenticacao Firebase ainda nao foi configurada no frontend.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await signInWithPopup(auth, provider);
  } catch (error) {
    // Só o CÓDIGO: o erro do SDK carrega o e-mail e o token do Google em `customData`.
    console.error('[auth] login com Google recusado', codigoDoErro(error).slice(0, 80) || 'sem-codigo');
    throw new UserFacingError(mapFirebaseAuthError(error) || 'Nao foi possivel concluir o login com Google agora. Tente novamente em instantes.');
  }
}

export async function logoutFirebaseAuth() {
  const auth = await getFirebaseClientAuth();
  if (!auth) return;
  await signOut(auth);
}

export async function subscribeToAuthState(listener: (user: User | null) => void) {
  const auth = await getFirebaseClientAuth();
  if (!auth) {
    listener(null);
    return () => undefined;
  }
  return onAuthStateChanged(auth, listener);
}

async function waitForCurrentUser(timeoutMs = 4000) {
  const auth = await getFirebaseClientAuth();
  if (!auth) return null;
  if (auth.currentUser) return auth.currentUser;

  return await new Promise<User | null>(resolve => {
    let unsubscribe = () => undefined;
    const timeout = setTimeout(() => {
      unsubscribe();
      resolve(auth.currentUser || null);
    }, timeoutMs);

    unsubscribe = onAuthStateChanged(auth, user => {
      if (!user) return;
      clearTimeout(timeout);
      unsubscribe();
      resolve(user);
    });
  });
}

export async function getCurrentIdToken() {
  const user = await waitForCurrentUser();
  if (!user) return null;
  return user.getIdToken();
}
