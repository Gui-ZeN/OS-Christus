/**
 * O BOTÃO "LISTA" DO COMPOSITOR (F3.12; o ADR-037 manda a lista ficar): põe "- " no
 * começo de cada linha tocada pela seleção. Sem seleção, a linha do cursor.
 *
 * Diferente do da Caixa, que sem seleção inseria "- item" no meio do texto: aqui a linha
 * inteira vira item, que é o que a pessoa quer quando já escreveu a frase. Linha que já é
 * item fica como está (apertar duas vezes não faz "- - "), e linha em branco no meio da
 * seleção não vira um traço solto.
 *
 * Devolve o texto novo e a seleção que cobre as mesmas linhas, para o cursor não pular.
 */
export function emLista(texto: string, inicio: number, fim: number): { texto: string; inicio: number; fim: number } {
  const de = inicio === 0 ? 0 : texto.lastIndexOf('\n', inicio - 1) + 1;
  // A seleção que termina logo depois de uma quebra não pega a linha de baixo.
  const ate = fim > inicio && texto[fim - 1] === '\n' ? fim - 1 : fim;
  const quebra = texto.indexOf('\n', ate);
  const corte = quebra === -1 ? texto.length : quebra;
  const linhas = texto.slice(de, corte).split('\n');
  const umaSo = linhas.length === 1;
  const itens = linhas.map(linha => (/^\s*- /.test(linha) || (!umaSo && !linha.trim()) ? linha : `- ${linha}`)).join('\n');
  const novo = `${texto.slice(0, de)}${itens}${texto.slice(corte)}`;
  const acrescimo = itens.length - (corte - de);
  // Sem seleção, o cursor anda junto com o "- "; com seleção, ela passa a cobrir as linhas inteiras.
  return inicio === fim ? { texto: novo, inicio: inicio + acrescimo, fim: inicio + acrescimo } : { texto: novo, inicio: de, fim: corte + acrescimo };
}
