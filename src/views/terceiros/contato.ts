import { telefoneUtilizavel } from '../../../api/_lib/cobranca.js';

/**
 * TEM WHATSAPP? — uma SUPOSIÇÃO, decidida pelo dono (12/2026), não um dado.
 *
 * O cadastro não tem campo para isso, e criar um só para a lista seria mais uma coisa
 * que ninguém preenche. Celular brasileiro (DDD + 9 dígitos começando em 9) é tratado
 * como "tem WhatsApp"; número de 8 dígitos é fixo. O telefone é extraído com a mesma
 * regra do botão Cobrar (`telefoneUtilizavel`), para as duas telas concordarem sobre
 * o que é um número usável no meio de um texto livre como "João — (85) 99999-0000".
 */
export type TipoDoNumero = 'celular' | 'fixo' | 'sem-numero';

export function tipoDoNumero(contato?: string | null): { tipo: TipoDoNumero; telefone: string | null } {
  const telefone = telefoneUtilizavel(contato) as string | null;
  if (!telefone) return { tipo: 'sem-numero', telefone: null };
  // `telefone` sai como 55 + DDD + número: 13 dígitos é celular, 12 é fixo.
  const celular = telefone.length === 13 && telefone[4] === '9';
  return { tipo: celular ? 'celular' : 'fixo', telefone };
}

/** Link da conversa, sem texto pronto: a ficha só abre o contato. */
export function linkDoWhatsApp(contato?: string | null): string | null {
  const { tipo, telefone } = tipoDoNumero(contato);
  return tipo === 'celular' && telefone ? `https://wa.me/${telefone}` : null;
}
