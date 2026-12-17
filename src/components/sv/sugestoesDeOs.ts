import { normalizarIdDaOs } from '../../services/ticketsApi';
import type { LinhaDeOs } from '../../utils/linhaDaOs';
import { matchesSearch, normalizeSearchText, searchTokens } from '../../utils/search';
import { numeroDaBusca } from '../../views/financeiro/lista';
import { ordenarFila, textoDaBusca } from '../../views/gestao/fila';

/**
 * AS SUGESTÕES DA BUSCA DO TOPO (pedido do dono, 17/12): ao digitar, até 8 OS logo abaixo
 * do campo, para a pessoa só clicar.
 *
 * ⚠️ A REGRA É A DA BUSCA DA GESTÃO (`textoDaBusca` + `matchesSearch`), não outra: a OS que
 * a sugestão mostra é uma OS que a lista da Gestão mostraria com o mesmo texto. E só sai
 * da lista que o servidor já entregou: a sugestão não amplia o que a pessoa vê.
 */
export const LIMITE_DE_SUGESTOES = 8;

/** A partir de 2 caracteres, ou 1 dígito (o número de uma OS pode ter um só). */
export const podeSugerir = (termo: string) => {
  const t = termo.trim();
  return t.length >= 2 || /^\d$/.test(t);
};

/**
 * Na ordem da lista da Gestão (`ordenarFila`), com uma exceção: quando o termo é um número
 * de OS ("287", "0287", "OS-0287"), a OS daquele número vem primeiro. "287" também casa com
 * OS-2870, e a que a pessoa digitou não pode ficar atrás dela.
 */
export function escolherSugestoes(linhas: LinhaDeOs[], termo: string, limite = LIMITE_DE_SUGESTOES): LinhaDeOs[] {
  if (!podeSugerir(termo)) return [];
  const casaram = ordenarFila(linhas.filter(linha => matchesSearch(textoDaBusca(linha), termo)));
  const numero = numeroDaBusca(termo);
  const exata = numero === null ? null : normalizarIdDaOs(`OS-${String(numero).padStart(4, '0')}`);
  const i = exata ? casaram.findIndex(linha => linha.ticket.id === exata) : -1;
  if (i > 0) casaram.unshift(...casaram.splice(i, 1));
  return casaram.slice(0, limite);
}

/**
 * O texto em pedaços, marcando os que casaram com alguma palavra do termo, para desenhar
 * em negrito. A comparação é sem acento e sem caixa, mas o pedaço devolvido é o ORIGINAL
 * ("Auditório" para "auditorio"): cada caractere é normalizado sozinho e lembra de onde veio.
 * Texto, nunca HTML: quem desenha põe os pedaços como filhos do React.
 */
export function trechosQueCasaram(texto: string, termo: string): { texto: string; casou: boolean }[] {
  const chars = Array.from(texto);
  const origem: number[] = [];
  let normal = '';
  chars.forEach((c, i) => {
    const n = normalizeSearchText(c);
    normal += n;
    for (let k = 0; k < n.length; k += 1) origem.push(i);
  });
  const casou = chars.map(() => false);
  for (const palavra of searchTokens(termo)) {
    for (let p = normal.indexOf(palavra); p >= 0; p = normal.indexOf(palavra, p + 1)) {
      for (let k = p; k < p + palavra.length; k += 1) casou[origem[k]] = true;
    }
  }
  const trechos: { texto: string; casou: boolean }[] = [];
  chars.forEach((c, i) => {
    const ultimo = trechos[trechos.length - 1];
    if (ultimo && ultimo.casou === casou[i]) ultimo.texto += c;
    else trechos.push({ texto: c, casou: casou[i] });
  });
  return trechos;
}
