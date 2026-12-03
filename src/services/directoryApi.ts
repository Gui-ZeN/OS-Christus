import { getActorHeaders, getAuthenticatedActorHeaders } from './actorHeaders';
import { expectApiJson } from './apiClient';
import { UserFacingError } from '../utils/errorMessage';
export interface DirectoryUser {
  id: string;
  name: string;
  role: string;
  email: string;
  status: 'Ativo' | 'Inativo';
  regionIds?: string[];
  siteIds?: string[];
  authUid?: string | null;
  active?: boolean;
  /**
   * Recebe o aviso de chuva. Mora no cadastro, e não numa variável de ambiente,
   * porque quem decide isso é quem administra o sistema — trocar o destinatário
   * exigia editar `RAIN_ALERT_TO` na Vercel e um redeploy.
   */
  avisoDeChuva?: boolean;
}

export interface DirectoryTeam {
  id: string;
  name: string;
  type: 'internal' | 'external';
  active?: boolean;
}

export interface DirectoryVendor {
  id: string;
  name: string;
  email?: string;
  contact?: string;
  tags?: string[];
  active?: boolean;
}

interface UserMutationResponse {
  ok: boolean;
  id?: string;
  authUid?: string | null;
  passwordEmailSent?: boolean;
  passwordEmailError?: string | null;
}

export async function fetchDirectory() {
  const response = await fetch('/api/directory', {
    headers: await getAuthenticatedActorHeaders(),
  });
  const json = await expectApiJson<{
    ok: boolean;
    users?: DirectoryUser[];
    teams?: DirectoryTeam[];
    vendors?: DirectoryVendor[];
  }>(response, 'Falha ao buscar diretório.');
  if (!json.ok) {
    throw new UserFacingError('Resposta inválida do diretório.');
  }
  return {
    users: (json.users || []) as DirectoryUser[],
    teams: (json.teams || []) as DirectoryTeam[],
    vendors: (json.vendors || []) as DirectoryVendor[],
  };
}

export async function fetchUsers() {
  const response = await fetch('/api/users', {
    headers: await getAuthenticatedActorHeaders(),
  });
  const json = await expectApiJson<{ ok: boolean; users?: DirectoryUser[] }>(
    response,
    'Falha ao buscar usuários.'
  );
  if (!json.ok || !Array.isArray(json.users)) {
    throw new UserFacingError('Resposta inválida de usuários.');
  }
  return json.users as DirectoryUser[];
}

// O Admin não define senha de ninguém (12/2026): a pessoa cria a dela com o código
// de acesso que chega por e-mail.
export async function createUser(user: DirectoryUser): Promise<UserMutationResponse> {
  const headers = await getAuthenticatedActorHeaders();
  const response = await fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers, ...getActorHeaders() },
    body: JSON.stringify({ user }),
  });
  return expectApiJson<UserMutationResponse>(response, 'Falha ao criar usuário.');
}

export async function updateUser(
  id: string,
  updates: Partial<DirectoryUser>
): Promise<UserMutationResponse> {
  const headers = await getAuthenticatedActorHeaders();
  const response = await fetch('/api/users', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers, ...getActorHeaders() },
    body: JSON.stringify({ id, updates }),
  });
  return expectApiJson<UserMutationResponse>(response, 'Falha ao atualizar usuário.');
}

export async function deleteUser(id: string): Promise<{ ok: boolean }> {
  const headers = await getAuthenticatedActorHeaders();
  const response = await fetch('/api/users', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', ...headers, ...getActorHeaders() },
    body: JSON.stringify({ id }),
  });
  return expectApiJson<{ ok: boolean }>(response, 'Falha ao excluir usuário.');
}

export async function upsertVendor(vendor: Partial<DirectoryVendor> & { name: string }) {
  const headers = await getAuthenticatedActorHeaders();
  const response = await fetch('/api/directory', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers, ...getActorHeaders() },
    body: JSON.stringify({ vendor }),
  });
  return expectApiJson<{ ok: boolean; vendor?: DirectoryVendor }>(response, 'Falha ao salvar terceiro.');
}
