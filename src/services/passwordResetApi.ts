import { expectApiJson } from './apiClient';
import { UserFacingError } from '../utils/errorMessage';
type PasswordResetResponse = {
  ok: boolean;
  message?: string;
};

/**
 * O código de primeiro acesso (12/2026) substitui o link do Firebase: chega por e-mail,
 * a pessoa digita no campo de senha do login e cria a própria. As três ações moram em
 * `/api/auth-password` (teto de 12 funções da Vercel).
 */
async function postarAcesso<T>(corpo: Record<string, string>, fallback: string): Promise<T> {
  const response = await fetch('/api/auth-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  return expectApiJson<T>(response, fallback);
}

/**
 * Tem cara de código (K7M-4QP-92X, com ou sem separador)? Só então o login consulta o
 * servidor depois de a senha falhar no Firebase. Exigir só letras, números, espaço e
 * traço deixa de fora a senha comum de 9 caracteres com símbolo; o resto o servidor
 * recusa sem gastar tentativa.
 */
export function pareceCodigoDeAcesso(valor: string) {
  const bruto = String(valor || '').trim();
  return /^[A-Za-z0-9\s\-–]{9,13}$/.test(bruto) && bruto.replace(/[^A-Za-z0-9]/g, '').length === 9;
}

export async function requestPasswordResetInApi(email: string) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    throw new UserFacingError('Informe um e-mail para recuperar a senha.');
  }

  const json = await postarAcesso<PasswordResetResponse>(
    { acao: 'pedir', email: normalizedEmail },
    'Nao foi possivel enviar o e-mail de recuperacao agora. Tente novamente em instantes.'
  );

  if (!json.ok) {
    throw new UserFacingError('Nao foi possivel processar a recuperacao de senha.');
  }
}

/** Confere o código sem consumi-lo. Devolve o primeiro nome para cumprimentar. */
export async function conferirCodigoDeAcesso(email: string, codigo: string) {
  const json = await postarAcesso<{ ok: boolean; nome?: string }>(
    { acao: 'conferir', email: String(email || '').trim().toLowerCase(), codigo },
    'Não foi possível conferir o código agora. Tente novamente em instantes.'
  );
  return { nome: String(json.nome || '') };
}

/** Troca o código pela senha nova. Depois disso o login entra com a senha. */
export async function definirSenhaComCodigo(email: string, codigo: string, novaSenha: string) {
  await postarAcesso<{ ok: boolean }>(
    { acao: 'definir', email: String(email || '').trim().toLowerCase(), codigo, novaSenha },
    'Não foi possível criar a senha agora. Tente novamente em instantes.'
  );
}
