/**
 * AS ABAS DE CONFIGURAÇÕES (F3.8), na ordem do protótipo `territorio.html`.
 *
 * O Gestor tem só Território (cria sede e região; editar e excluir são do Admin). O
 * Catálogo técnico saiu daqui: é tela própria desde a F3.7. A Auditoria entrou como aba,
 * só do Admin, no lugar da tela antiga (a rota `audit-logs` abre esta aba).
 *
 * Esconder aba é conforto: quem nega é o servidor (`api/catalog.js`, `api/users.js`…).
 */
export type Aba = 'acessos' | 'territorio' | 'comunicacao' | 'prioridades' | 'integracoes' | 'auditoria';

export const ROTULO_DA_ABA: Record<Aba, string> = {
  acessos: 'Acessos',
  territorio: 'Território',
  comunicacao: 'Comunicação',
  prioridades: 'Prioridades',
  integracoes: 'Integrações',
  auditoria: 'Auditoria',
};

const DO_ADMIN: Aba[] = ['acessos', 'territorio', 'comunicacao', 'prioridades', 'integracoes', 'auditoria'];
const DO_GESTOR: Aba[] = ['territorio'];

export function abasDoPapel(papel: string | null | undefined): Aba[] {
  if (papel === 'Admin') return DO_ADMIN;
  if (papel === 'Gestor') return DO_GESTOR;
  return [];
}

/** A aba pedida (pela rota antiga, por exemplo) só vale se o papel a tem; senão, a primeira dele. */
export function abaInicialDoPapel(papel: string | null | undefined, pedida?: Aba): Aba | null {
  const abas = abasDoPapel(papel);
  if (pedida && abas.includes(pedida)) return pedida;
  return abas[0] ?? null;
}
