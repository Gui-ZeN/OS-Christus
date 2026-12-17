import { parseCurrencyOrNull } from '../../../api/_lib/currency.js';
import { LIFECYCLE, isTicketOpen, lifecycleOf } from '../../constants/ticketLifecycle';
import { formatCurrency } from '../../utils/currency';
import type { ItemDoOrcamento, NotaFiscalDaOs, OrcamentoDaOs, Ticket, TicketAttachment } from '../../types';

/**
 * A CONTA DO ORÇAMENTO — orçado, realizado, e a diferença entre os dois.
 *
 * Puro, sem tela e sem Firestore, porque é dinheiro: a regra tem que ser afirmável
 * com objetos soltos. O painel anterior tinha 2.293 linhas e nenhum teste sobre o
 * número que ele mostrava.
 *
 * ⚠️ `parseCurrencyOrNull` E NÃO `parseCurrency`. O segundo devolve 0 para entrada
 * inválida, e aqui zero é uma resposta legítima ("custou nada") que não pode se
 * confundir com "não deu para ler". A distinção é o assunto deste arquivo inteiro.
 */

/** O que a pessoa digitou, lido como número. `null` = vazio ou ilegível. */
export const valorDe = (texto?: string | null): number | null => parseCurrencyOrNull(texto);

/**
 * A soma das linhas digitadas à mão. `null` quando não há linha alguma com valor.
 *
 * ⚠️ LINHA SEM VALOR LEGÍVEL NÃO ZERA A SOMA — ela fica de fora. Quem digitou o
 * material e ainda não pôs o preço não pode fazer o total despencar; o total some
 * só quando NENHUMA linha tem valor.
 */
export function totalDosItens(itens?: ItemDoOrcamento[] | null): number | null {
  const valores = (Array.isArray(itens) ? itens : [])
    .map(item => valorDe(item?.valor))
    .filter((v): v is number => v !== null);
  if (valores.length === 0) return null;
  return valores.reduce((soma, v) => soma + v, 0);
}

/**
 * O ORÇADO QUE VALE — a soma das linhas quando elas existem, senão o total digitado.
 *
 * ⚠️ A SOMA GANHA DO TOTAL DIGITADO, sempre. Alguém digita R$ 2.000 no total, depois
 * lança as linhas e elas somam R$ 2.350: se o total escrito vencesse, a tabela
 * mostraria um número que o próprio detalhamento dela contradiz — e a variação
 * sairia errada em cima disso. O campo `previsto` continua guardado como foi
 * escrito; o que muda é qual dos dois a conta usa.
 */
export function previstoEfetivo(orcamento?: OrcamentoDaOs | null): number | null {
  const daSoma = totalDosItens(orcamento?.itens);
  return daSoma !== null ? daSoma : valorDe(orcamento?.previsto);
}

/** A soma das notas fiscais. `null` quando nenhuma nota tem valor legível. */
export function totalDasNotas(notas?: NotaFiscalDaOs[] | null): number | null {
  const valores = (Array.isArray(notas) ? notas : [])
    .map(nota => valorDe(nota?.valor))
    .filter((v): v is number => v !== null);
  if (valores.length === 0) return null;
  return valores.reduce((soma, v) => soma + v, 0);
}

/** A nota foi tocada? A linha em branco do modal não conta. */
export const notaPreenchida = (n?: NotaFiscalDaOs | null) => Boolean(String(n?.valor ?? '').trim() || n?.pagoEm || n?.anexo);

/**
 * O que falta em cada nota preenchida para poder salvar. Vazio = pode.
 *
 * ⚠️ VALOR E DATA SÃO OBRIGATÓRIOS (auditor, 16/10): nota só com arquivo era gravada
 * com valor vazio, a célula mostrava "1 NF" e o realizado caía no valor digitado
 * antes — dois números misturados. O ARQUIVO não trava o salvar (a nota chega depois
 * do pagamento, às vezes), mas a nota sem ele aparece como "sem arquivo".
 */
export function problemasNasNotas(notas?: NotaFiscalDaOs[] | null): string[] {
  return (Array.isArray(notas) ? notas : []).flatMap((nota, i) => {
    if (!notaPreenchida(nota)) return [];
    const falta = [
      valorDe(nota.valor) === null ? 'valor' : null,
      /^\d{4}-\d{2}-\d{2}$/.test(String(nota.pagoEm || '')) ? null : 'data do pagamento',
    ].filter(Boolean);
    return falta.length ? [`Nota ${i + 1}: falta ${falta.join(' e ')}.`] : [];
  });
}

/**
 * O REALIZADO QUE VALE — a soma das notas quando elas existem, senão o digitado.
 *
 * ⚠️ MESMA REGRA DO ORÇADO (`previstoEfetivo`): o detalhamento ganha do número solto.
 * Até 16/10/2026 o realizado era só um valor digitado, sem nota nenhuma; as 19 OS que
 * têm esse valor continuam mostrando ele até ganharem notas.
 */
export function realizadoEfetivo(orcamento?: OrcamentoDaOs | null): number | null {
  const daSoma = totalDasNotas(orcamento?.notas);
  return daSoma !== null ? daSoma : valorDe(orcamento?.realizado);
}

export interface Variacao {
  /** Realizado menos orçado. Negativo = gastou menos que o previsto. */
  diferenca: number;
  /** Fração, não porcentagem: 0.1 é 10% acima. `null` quando o orçado é zero. */
  fracao: number | null;
}

/**
 * ⚠️ SÓ EXISTE COM OS DOIS LADOS PREENCHIDOS.
 *
 * Faltando um, a resposta é `null` — e não zero, e não "-100%". Uma OS orçada em
 * R$ 2.000 e ainda não paga mostraria "-100% (economizou tudo)" se o vazio virasse
 * zero, e essa linha entraria na soma de economia do período. É o erro que faz um
 * painel financeiro mentir para cima.
 *
 * ⚠️ E A FRAÇÃO É `null` QUANDO O ORÇADO É ZERO. Dividir por zero dá `Infinity`, que
 * o `Intl` formata como "∞%" sem reclamar. A diferença em reais continua valendo:
 * orçado 0 e realizado 500 é um gasto de R$ 500 que ninguém previu, e o número que
 * conta ali é o 500.
 */
export function variacaoDe(orcamento?: OrcamentoDaOs | null): Variacao | null {
  const previsto = previstoEfetivo(orcamento);
  const realizado = realizadoEfetivo(orcamento);
  if (previsto === null || realizado === null) return null;
  return {
    diferenca: realizado - previsto,
    fracao: previsto === 0 ? null : (realizado - previsto) / previsto,
  };
}

/** Estado de preenchimento — é o que a tela usa para dizer o que falta. */
export type EstadoDoOrcamento = 'vazio' | 'so-previsto' | 'so-realizado' | 'completo';

export function estadoDoOrcamento(orcamento?: OrcamentoDaOs | null): EstadoDoOrcamento {
  const temPrevisto = previstoEfetivo(orcamento) !== null;
  const temRealizado = realizadoEfetivo(orcamento) !== null;
  if (temPrevisto && temRealizado) return 'completo';
  if (temPrevisto) return 'so-previsto';
  if (temRealizado) return 'so-realizado';
  return 'vazio';
}

/** Concluída = encerrada e NÃO cancelada (`lifecycleOf`, a leitura grossa do projeto). */
export const osConcluida = (status?: string | null) => lifecycleOf(status) === LIFECYCLE.CLOSED;

export type LadoDaDiferenca = 'acima' | 'abaixo' | 'igual';

/** Em centavos: a soma de muitos `number` deixa resto de 1e-12, que não é "acima" de nada. */
export const ladoDaDiferenca = (diferenca: number): LadoDaDiferenca => {
  const centavos = Math.round(diferenca * 100);
  return centavos === 0 ? 'igual' : centavos > 0 ? 'acima' : 'abaixo';
};

export const ROTULO_DO_LADO: Record<LadoDaDiferenca, string> = {
  acima: 'acima do orçado',
  abaixo: 'abaixo do orçado',
  igual: 'igual ao orçado',
};

/**
 * A DIFERENÇA ESCRITA SEM SINAL (dono, 17/12): "-R$ 113.570,94" se lia como prejuízo. O
 * lado vai em palavra — "R$ 113.570,94 abaixo do orçado" — e o zero é "igual ao orçado".
 */
export function diferencaEscrita(diferenca: number): string {
  const lado = ladoDaDiferenca(diferenca);
  return lado === 'igual' ? ROTULO_DO_LADO.igual : `${formatCurrency(Math.abs(diferenca))} ${ROTULO_DO_LADO[lado]}`;
}

export interface ResumoDoOrcamento {
  /** Quantas OS do recorte têm algum valor registrado. */
  comRegistro: number;
  /** Quantas não têm nada — o número que diz se o painel está sendo usado. */
  semRegistro: number;
  previsto: number;
  realizado: number;
  /** Só das OS CONCLUÍDAS com os DOIS lados. Somar variação de OS meia-preenchida seria
   *  somar ruído; somar a de OS em andamento, comparar um realizado que ainda vai crescer. */
  diferencaComparavel: number;
  /** Quantas entraram na conta acima. Sem isto, "diferença: R$ 0" não distingue
   *  "bateu certinho" de "não havia nada para comparar". */
  comparaveis: number;
  /** OS ainda abertas com os dois lados: ficam FORA da diferença, e a tela diz quantas. */
  comparaveisEmAndamento: number;
  /** Quantas têm orçado / realizado: o "em N OS" sob cada soma (F3.9). As duas somas vêm
   *  de conjuntos diferentes, e sem o número subtrair uma da outra parece economia. */
  comPrevisto: number;
  comRealizado: number;
}

/**
 * ⚠️ AS SOMAS SÃO PARCIAIS DE PROPÓSITO, e a tela precisa dizer isso.
 *
 * `previsto` soma o que tem previsto; `realizado`, o que tem realizado. Os dois
 * conjuntos podem ser diferentes, então subtrair um do outro NÃO dá a economia do
 * período — dá a diferença entre duas amostras distintas. Quem quer a comparação usa
 * `diferencaComparavel`, que só olha OS com os dois lados.
 *
 * ⚠️ E SÓ AS CONCLUÍDAS (dono, 17/12). A OS em andamento tem o realizado de hoje, não o
 * final: a primeira nota de R$ 5.000 num orçado de R$ 20.000 entrava como R$ 15.000
 * "abaixo do orçado" — e a soma do recorte saía em -R$ 113 mil, lida como economia. A
 * cancelada também fica fora (não é custo de serviço feito). As abertas com os dois lados
 * são contadas à parte (`comparaveisEmAndamento`) para a tela dizer que ficaram fora.
 */
export function resumoDoOrcamento(tickets: Array<Pick<Ticket, 'orcamento' | 'status'>>): ResumoDoOrcamento {
  const resumo: ResumoDoOrcamento = {
    comRegistro: 0,
    semRegistro: 0,
    previsto: 0,
    realizado: 0,
    diferencaComparavel: 0,
    comparaveis: 0,
    comparaveisEmAndamento: 0,
    comPrevisto: 0,
    comRealizado: 0,
  };

  for (const ticket of tickets) {
    // O mesmo orçado que a linha mostra: a soma das linhas quando elas existem.
    const previsto = previstoEfetivo(ticket.orcamento);
    const realizado = realizadoEfetivo(ticket.orcamento);
    if (previsto === null && realizado === null) {
      resumo.semRegistro += 1;
      continue;
    }
    resumo.comRegistro += 1;
    if (previsto !== null) {
      resumo.previsto += previsto;
      resumo.comPrevisto += 1;
    }
    if (realizado !== null) {
      resumo.realizado += realizado;
      resumo.comRealizado += 1;
    }
    if (previsto !== null && realizado !== null) {
      if (osConcluida(ticket.status)) {
        resumo.comparaveis += 1;
        resumo.diferencaComparavel += realizado - previsto;
      } else if (isTicketOpen(ticket.status)) {
        resumo.comparaveisEmAndamento += 1;
      }
    }
  }
  return resumo;
}

/**
 * Os anexos do orçamento, venham do campo novo ou do antigo.
 *
 * ⚠️ ERA UM ANEXO SÓ (`anexo`) ATÉ 15/10/2026 — a proposta do fornecedor —, e quem
 * precisava juntar fotos ou uma segunda proposta não tinha onde. Agora é a lista
 * `anexos`. O campo velho é lido como lista de um, para nada anexado antes sumir.
 */
export function anexosDoOrcamento(orcamento?: OrcamentoDaOs | null): TicketAttachment[] {
  if (Array.isArray(orcamento?.anexos)) return orcamento.anexos;
  return orcamento?.anexo ? [orcamento.anexo] : [];
}

/**
 * O que vai gravado quando alguém salva.
 *
 * ⚠️ CAMPO APAGADO VIRA `null`, e não some do objeto. `{...antigo, ...novo}` no
 * Firestore com a chave ausente MANTÉM o valor velho — quem limpasse o realizado
 * veria o número voltar no reload, sem erro nenhum.
 */
export function orcamentoParaGravar(
  atual: OrcamentoDaOs | undefined,
  entrada: {
    previsto?: string | null;
    realizado?: string | null;
    itens?: ItemDoOrcamento[] | null;
    anexos?: TicketAttachment[] | null;
    notas?: NotaFiscalDaOs[] | null;
  },
  quem: string,
  agora: Date = new Date()
): OrcamentoDaOs {
  const limpo = (v?: string | null) => {
    const texto = String(v ?? '').trim();
    return texto ? texto : null;
  };
  /**
   * ⚠️ LINHA SEM DESCRIÇÃO E SEM VALOR NÃO É GRAVADA. O modal começa com uma linha
   * em branco para haver onde digitar; sem esta limpeza, abrir e fechar sem escrever
   * nada gravaria uma linha fantasma que aparece vazia toda vez que alguém reabre.
   */
  const notasGravadas = 'notas' in entrada
    ? (entrada.notas || [])
        .filter(notaPreenchida)
        .map(n => ({ id: n.id, valor: String(n.valor ?? '').trim(), pagoEm: n.pagoEm || null, anexo: n.anexo ?? null }))
    : (atual?.notas ?? []);
  /**
   * ⚠️ SALVAR NOTAS SUBSTITUI O REALIZADO DIGITADO ANTES (auditor, 16/10). Sem isso,
   * apagar todas as notas ressuscitava o número antigo, sem comprovante.
   */
  const realizadoDigitado = 'realizado' in entrada
    ? limpo(entrada.realizado)
    : 'notas' in entrada && notasGravadas.length > 0
      ? null
      : (atual?.realizado ?? null);
  const itens = 'itens' in entrada
    ? (entrada.itens || []).filter(i => String(i?.descricao ?? '').trim() || String(i?.valor ?? '').trim())
    : (atual?.itens ?? []);

  return {
    previsto: 'previsto' in entrada ? limpo(entrada.previsto) : (atual?.previsto ?? null),
    realizado: realizadoDigitado,
    itens,
    anexos: 'anexos' in entrada ? (entrada.anexos || []) : anexosDoOrcamento(atual),
    // Nota sem valor, sem data e sem arquivo é a linha em branco do modal: não grava.
    notas: notasGravadas,
    // O campo antigo sai na primeira gravação: a lista já carrega o que ele tinha.
    anexo: null,
    atualizadoEm: agora.toISOString(),
    atualizadoPor: quem || null,
  };
}
