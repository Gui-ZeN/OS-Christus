import { describe, it, expect } from 'vitest';
import * as historicoPublico from '../../api/_lib/historicoPublico.js';

const { isPublicTrackingHistoryEntry } = historicoPublico;
// F2.0b: `?? (() => undefined)` para o arquivo rodar (e falhar) antes de a função existir.
const entradaPublicaDoHistorico: (item: Record<string, unknown>) => Record<string, unknown> | null =
  (historicoPublico as Record<string, unknown>).entradaPublicaDoHistorico as never ?? (() => undefined);

/**
 * A REGRA QUE DECIDE O QUE SAI DA ORGANIZAÇÃO — E QUE NÃO TINHA UM TESTE SÓ.
 *
 * Ela filtra o histórico em dois lugares: a página `?tracking=TOKEN`, que o
 * solicitante abre sem login, e o PDF do estado da OS. O PDF é o que aumenta a
 * aposta: página se fecha, arquivo é encaminhado e impresso.
 *
 * ⚠️ ESTE ARQUIVO TEM DOIS LADOS, E O SEGUNDO IMPORTA TANTO QUANTO O PRIMEIRO.
 * Apertar o filtro é fácil; apertar demais cala a página do solicitante, que é a
 * única coisa que ele tem. Então cada caso que PRECISA sair está aqui do lado de
 * cada caso que NÃO pode — é a comparação que segura a régua no lugar.
 */

const entrada = (over: Record<string, unknown>) => ({ type: 'system', ...over });

describe('o que o solicitante PRECISA continuar vendo', () => {
  it('deixa passar o aviso de etapa, mesmo com palavra sensível no NOME da etapa', () => {
    // "Orçamento" aqui é nome de etapa, não valor. Cortar isto deixaria o
    // solicitante sem saber que a OS andou.
    expect(isPublicTrackingHistoryEntry(entrada({
      text: 'Status atualizado de "Aguardando Orçamento" para "Em execução".',
    }))).toBe(true);
  });

  it('deixa passar os marcadores que SÃO a notícia, mesmo contendo palavra sensível', () => {
    for (const text of [
      'Orçamento aprovado.',
      'Contrato anexado pelo gestor.',
      'Contrato aprovado pela diretoria.',
      'Orçamentos consolidados e enviados para aprovação da diretoria.',
    ]) {
      expect(isPublicTrackingHistoryEntry(entrada({ text })), text).toBe(true);
    }
  });

  it('deixa passar o aceite com motivo comum', () => {
    expect(isPublicTrackingHistoryEntry(entrada({
      text: 'Triagem concluída. OS aceita com prioridade Alta, local Refeitório. Motivo da transição: equipe disponível na sexta.',
    }))).toBe(true);
  });

  it('deixa passar o que foi marcado público de propósito', () => {
    expect(isPublicTrackingHistoryEntry({
      type: 'tech',
      visibility: 'public',
      text: 'Qualquer texto que o gestor decidiu publicar.',
    })).toBe(true);
  });
});

describe('o que NÃO pode sair', () => {
  /**
   * O DEFEITO: o marcador público devolvia `true` antes de olhar o sensível.
   *
   * E era alcançável sem malícia — a Caixa de Entrada grava o aceite como
   * "Triagem concluída. … Motivo da transição: <texto digitado>", SEM `visibility`.
   * Um valor escrito no motivo ia junto.
   */
  it('não deixa o valor pegar carona no marcador de etapa', () => {
    expect(isPublicTrackingHistoryEntry(entrada({
      text: 'Triagem concluída. OS aceita e encaminhada para Fornecedor X. Motivo da transição: aprovado o orçamento de R$ 12.480,00 com o João.',
    }))).toBe(false);
  });

  it('não deixa o valor pegar carona numa entrada técnica', () => {
    expect(isPublicTrackingHistoryEntry({
      type: 'tech',
      text: 'Status atualizado de "Nova OS" para "Em execução". Contrato fechado em R$ 12.480,00.',
    })).toBe(false);
  });

  it('não deixa parcela nem aditivo saírem colados no marcador', () => {
    for (const text of [
      'Status atualizado de "A" para "B". Parcela 2 de 3 paga.',
      'Execução iniciada. Aditivo assinado ontem.',
      'OS encerrada. Pagamento liberado.',
    ]) {
      expect(isPublicTrackingHistoryEntry(entrada({ text })), text).toBe(false);
    }
  });

  /**
   * O CONSERTO NA ORIGEM: aviso e motivo viraram DUAS entradas.
   *
   * O filtro acima é a rede; isto é o chão. A Caixa de Entrada agora grava o aviso
   * separado do texto digitado, e só o texto digitado leva `internal`. Assim o
   * solicitante continua sabendo que a OS andou sem depender de o filtro adivinhar
   * o que veio de um teclado.
   */
  it('o par que a Caixa grava: o aviso sai, o motivo digitado não', () => {
    const [aviso, motivo] = [
      { type: 'system', text: 'Triagem concluída. OS aceita com prioridade Alta, local Refeitório e encaminhada para Equipe Interna.' },
      { type: 'system', text: 'Motivo da transição: o fornecedor cobrou caro demais, vamos pressionar.', visibility: 'internal' },
    ];
    expect(isPublicTrackingHistoryEntry(aviso)).toBe(true);
    expect(isPublicTrackingHistoryEntry(motivo)).toBe(false);
  });

  it('o par do cancelamento se comporta igual', () => {
    expect(isPublicTrackingHistoryEntry({ type: 'system', text: 'OS cancelada por Guilherme.' })).toBe(true);
    expect(isPublicTrackingHistoryEntry({
      type: 'system',
      text: 'Motivo do cancelamento: obra suspensa por falta de verba.',
      visibility: 'internal',
    })).toBe(false);
  });

  it('continua respeitando o interno explícito', () => {
    expect(isPublicTrackingHistoryEntry(entrada({
      visibility: 'internal',
      text: 'Triagem concluída.',
    }))).toBe(false);
  });

  it('continua barrando quem não tem marcador nenhum', () => {
    expect(isPublicTrackingHistoryEntry(entrada({ text: 'Painel da OS atualizado.' }))).toBe(false);
    expect(isPublicTrackingHistoryEntry({ type: 'internal', text: 'Triagem concluída.' })).toBe(false);
  });

  /**
   * A1 (seguranca, 03/12/2026): vincular uma mensagem da fila grava `customer` +
   * `internal` com o e-mail de QUALQUER remetente. O `customer` saía antes de alguém
   * olhar a visibilidade.
   */
  it('A1: `customer` marcado interno não sai, em qualquer caixa', () => {
    for (const type of ['customer', 'CUSTOMER', 'Customer ']) {
      for (const visibility of ['internal', 'INTERNAL', ' Internal']) {
        expect(isPublicTrackingHistoryEntry({ type, visibility, text: 'Orçamento do fornecedor: R$ 12.480.' }), `${type}/${visibility}`).toBe(false);
      }
    }
    // O lado de lá: a mensagem do solicitante continua saindo.
    expect(isPublicTrackingHistoryEntry({ type: 'customer', visibility: 'public', text: 'Obrigado.' })).toBe(true);
    expect(isPublicTrackingHistoryEntry({ type: 'customer', text: 'Mensagem antiga sem visibilidade.' })).toBe(true);
  });

  /**
   * A3 (seguranca, 03/12/2026): `tech` só com `public` explícito, como a tela do
   * rastreio já fazia. O filtro de sensível só conhece dinheiro.
   */
  it('A3: `tech` sem `public` explícito não sai, nem com marcador público', () => {
    for (const visibility of [undefined, '', 'privado', 'publico']) {
      expect(isPublicTrackingHistoryEntry({ type: 'tech', visibility, text: 'Técnico afastado por atestado (CID F32).' }), String(visibility)).toBe(false);
      expect(isPublicTrackingHistoryEntry({ type: 'tech', visibility, text: 'Triagem concluída.' }), String(visibility)).toBe(false);
    }
    expect(isPublicTrackingHistoryEntry({ type: 'tech', visibility: 'public', text: 'Visita marcada para sexta.' })).toBe(true);
  });
});

/**
 * ⚠️ LINHA ANTIGA DE SISTEMA COM MOTIVO E NOME (seguranca, F2.0b, 03/12/2026).
 *
 * Sem `visibility`, o marcador ("os cancelada", "status atualizado de") tornava a linha
 * pública INTEIRA, e o filtro de sensível só conhece dinheiro: "atestado do técnico"
 * (saúde) e "fornecedor brigou com a coordenação" saíam, com o nome de quem cancelou. A
 * linha continua saindo — o solicitante precisa saber que a OS foi cancelada —, mas
 * cortada no "Motivo" e no "por <nome>", e com o remetente "Sistema".
 */
describe('entradaPublicaDoHistorico — a linha antiga sai sem motivo e sem nome', () => {
  const NOME = 'Fulano de Tal (Gestor)';
  it.each([
    ['OS cancelada por Fulano de Tal (Gestor). Motivo: fornecedor brigou com a coordenação.', 'OS cancelada.'],
    ['Status atualizado de "Em andamento" para "Cancelada". Motivo: atestado do técnico', 'Status atualizado de "Em andamento" para "Cancelada".'],
    ['OS cancelada por J. Silva (Gestor). Motivo: atestado médico', 'OS cancelada.'],
    ['OS cancelada por Guilherme.', 'OS cancelada.'],
    ['OS cancelada por Ana. MOTIVO: licença de saúde', 'OS cancelada.'],
    ['Status atualizado de "A" para "B". motivo da transicao : atestado', 'Status atualizado de "A" para "B".'],
    ['Status atualizado de "A" para "B" — Motivo da Transição: internação do técnico', 'Status atualizado de "A" para "B".'],
    ['Triagem concluída. OS aceita com prioridade Alta, local Refeitório. Motivo da transição: equipe disponível na sexta.',
      'Triagem concluída. OS aceita com prioridade Alta, local Refeitório.'],
    ['OS encerrada por Fulano de Tal (Gestor).', 'OS encerrada.'],
    ['Execução iniciada. Motivos: o técnico voltou do afastamento', 'Execução iniciada.'],
  ])('%s', (text, esperado) => {
    const saida = entradaPublicaDoHistorico({ type: 'system', sender: NOME, text });
    expect(saida?.text).toBe(esperado);
    expect(saida?.sender).toBe('Sistema');
    expect(JSON.stringify(saida)).not.toMatch(/Fulano|Silva|Guilherme|Ana\b|atestado|sa[uú]de|interna[cç][aã]o|afastamento|fornecedor|sexta/i);
  });

  it('o cancelamento nunca mostra quem cancelou — nem com visibility pública (PATCH antigo)', () => {
    const saida = entradaPublicaDoHistorico({ type: 'system', sender: NOME, text: 'OS cancelada.', visibility: 'public' });
    expect(saida).toMatchObject({ text: 'OS cancelada.', sender: 'Sistema' });
  });

  it('o que já sai limpo não muda (o filtro decide sobre o texto INTEIRO, antes do corte)', () => {
    // Valor colado ao marcador continua barrando a linha inteira: o corte não a "limpa".
    expect(entradaPublicaDoHistorico(entrada({
      text: 'Triagem concluída. OS aceita e encaminhada para Fornecedor X. Motivo da transição: aprovado o orçamento de R$ 12.480,00 com o João.',
    }))).toBeNull();
    expect(entradaPublicaDoHistorico({ type: 'system', text: 'Motivo do cancelamento: atestado.', visibility: 'internal' })).toBeNull();
    expect(entradaPublicaDoHistorico(entrada({ text: 'Painel da OS atualizado.' }))).toBeNull();
    for (const text of ['Orçamento aprovado.', 'Status atualizado de "Aguardando Orçamento" para "Em execução".', 'Contrato anexado pelo gestor.']) {
      expect(entradaPublicaDoHistorico({ type: 'system', sender: 'Sistema', text })?.text, text).toBe(text);
    }
    // A linha pública nova da ação (decisão do Chefe): texto e remetente como foram gravados.
    const daAcao = { type: 'system', sender: NOME, text: 'OS encerrada.', visibility: 'public' };
    expect(entradaPublicaDoHistorico(daAcao)).toEqual(daAcao);
    // O que alguém publicou de propósito, e o solicitante, não são reescritos.
    const tech = { type: 'tech', visibility: 'public', sender: NOME, text: 'Visita remarcada por Ana. Motivo: chuva.' };
    expect(entradaPublicaDoHistorico(tech)).toEqual(tech);
    const cliente = { type: 'customer', sender: 'Solicitante', text: 'Motivo: preciso da sala.' };
    expect(entradaPublicaDoHistorico(cliente)).toEqual(cliente);
  });
});
