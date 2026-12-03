import { normalizeKey } from '../../../api/_lib/text.js';

/**
 * A CHAVE DE UMA ESPECIALIDADE — uma regra só para comparar (auditor F3, 03/12/2026).
 *
 * A triagem grava a tag normalizada ("eletrica"), a lista compartilhada tem "Elétrica".
 * Comparar só com `toLowerCase()` contava "Elétrica 0", escondia o terceiro no filtro
 * e deixava tirar a especialidade sem confirmação, com a tag órfã no terceiro. É a
 * mesma regra que o servidor usa ao aceitar as tags (`api/users.js`): sem acento,
 * sem caixa, sem espaço sobrando — e é a própria função dele.
 */
export function chaveDaEspecialidade(valor?: string | null): string {
  return normalizeKey(valor) as string;
}

export const mesmaEspecialidade = (a?: string | null, b?: string | null) => chaveDaEspecialidade(a) === chaveDaEspecialidade(b);

/** O terceiro tem esta especialidade, em qualquer grafia? */
export const temEspecialidade = (tags: string[] | undefined, especialidade: string) =>
  (tags || []).some(tag => mesmaEspecialidade(tag, especialidade));

/** As tags sem esta especialidade, em qualquer grafia. As outras saem exatamente como vieram. */
export const semEspecialidade = (tags: string[] | undefined, especialidade: string) =>
  (tags || []).filter(tag => !mesmaEspecialidade(tag, especialidade));
