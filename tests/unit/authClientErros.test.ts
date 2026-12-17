import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Login com Google: cada código do Firebase vira uma frase que diz O QUE FAZER (17/12/2026).
 * Antes, os códigos abaixo caíam no genérico "Tente novamente em instantes" — e tentar de
 * novo nunca ia passar (conta sem cadastro, acesso já criado por código/senha, domínio).
 */

let falhaDoPopup: unknown = null;

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class { setCustomParameters() {} },
  onAuthStateChanged: () => () => undefined,
  signInWithEmailAndPassword: async () => ({}),
  signOut: async () => undefined,
  signInWithPopup: async () => {
    throw falhaDoPopup;
  },
}));

vi.mock('../../src/lib/firebaseClient', () => ({
  getFirebaseClientAuth: async () => ({}),
  isFirebaseAuthConfigured: () => true,
}));

const { mapFirebaseAuthError, loginWithGoogle } = await import('../../src/services/authClient');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mapFirebaseAuthError', () => {
  it.each([
    ['auth/account-exists-with-different-credential', 'Já existe um acesso ao Serv3 com o e-mail dessa conta Google. Entre com esse e-mail e a sua senha (ou o código de acesso que chegou por e-mail).'],
    ['auth/admin-restricted-operation', 'Esta conta Google não está cadastrada no Serv3. Use a conta do e-mail cadastrado ou peça o cadastro ao administrador.'],
    ['auth/unauthorized-domain', 'Login com Google indisponível. Avise o administrador.'],
    ['auth/operation-not-allowed', 'Login com Google indisponível. Avise o administrador.'],
    ['auth/popup-closed-by-user', 'A janela do Google foi fechada antes de escolher a conta. Clique em entrar com Google de novo quando quiser.'],
    ['auth/cancelled-popup-request', 'Já há uma janela do Google aberta. Termine o login nela ou feche-a e tente de novo.'],
  ])('%s → frase que diz o que fazer', (code, frase) => {
    expect(mapFirebaseAuthError({ code })).toBe(frase);
  });

  it('código desconhecido continua sem frase (o chamador usa o genérico dele)', () => {
    expect(mapFirebaseAuthError({ code: 'auth/qualquer-outro' })).toBeNull();
    expect(mapFirebaseAuthError(new Error('sem código'))).toBeNull();
  });
});

describe('loginWithGoogle: o console recebe o CÓDIGO, nunca e-mail nem token', () => {
  it('account-exists: a frase vai para a tela; o log leva só o código', async () => {
    const erro = Object.assign(new Error('Firebase: Error (auth/account-exists-with-different-credential).'), {
      code: 'auth/account-exists-with-different-credential',
      customData: { email: 'pessoa.teste@test.local', _tokenResponse: { idToken: 'eyJ.segredo.token', oauthAccessToken: 'ya29.segredo' } },
    });
    falhaDoPopup = erro;
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(loginWithGoogle()).rejects.toMatchObject({
      name: 'UserFacingError',
      message: expect.stringContaining('Já existe um acesso ao Serv3'),
    });

    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]).toEqual(['[auth] login com Google recusado', 'auth/account-exists-with-different-credential']);
    const tudo = JSON.stringify(log.mock.calls);
    expect(tudo).not.toContain('pessoa.real');
    expect(tudo).not.toContain('segredo');
  });

  it('erro sem código: log diz "sem-codigo" e a tela recebe o genérico', async () => {
    falhaDoPopup = new Error('pessoa.teste@test.local quebrou');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(loginWithGoogle()).rejects.toMatchObject({ message: 'Nao foi possivel concluir o login com Google agora. Tente novamente em instantes.' });
    expect(log.mock.calls).toEqual([['[auth] login com Google recusado', 'sem-codigo']]);
  });
});
