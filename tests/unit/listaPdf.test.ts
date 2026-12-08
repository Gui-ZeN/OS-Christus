import { describe, it, expect } from 'vitest';
import { buildListaPdf, descreverRecorte } from '../../api/_lib/listaPdf.js';
import { A4_RETRATO, A4_PAISAGEM, drawTable } from '../../api/_lib/pdfPapel.js';
import { ehPdf, textoDoPdf } from '../pdfTexto';

/**
 * A LISTA DA GESTÃO NO PAPEL.
 *
 * O risco deste documento não é o desenho — é ele circular sem dizer de que recorte
 * saiu. "23 OS" num e-mail se lê como "existem 23 OS", e não como "existem 23 no Sul
 * 1, em orçamento, fora as encerradas". Por isso a maior parte destes testes é sobre
 * o cabeçalho, e não sobre a tabela.
 */

const linha = (id: string, assunto = 'Reparo nas traves da quadra') => [
  id, assunto, 'BS', 'Elevadores', 'Metalúrgica', 'Caio Modelo', 'Em orçamento', '1/6', '33 dias',
];

describe('o recorte escrito no cabeçalho', () => {
  it('lista os filtros ativos e ignora os que estão em "todos"', () => {
    const r = descreverRecorte(
      { sede: 'SUL 1', macroServico: 'todos', servico: 'todos', equipe: 'todas', etapa: 'Em orçamento' },
      { total: 207, exibidas: 15 },
    );
    expect(r.filtros).toContain('Sede: SUL 1');
    expect(r.filtros).toContain('Etapa: Em orçamento');
    expect(r.filtros).not.toContain('todos');
    expect(r.contagem).toBe('15 de 207 OS');
  });

  it('escreve as várias escolhas da mesma dimensão numa linha só', () => {
    // A tela virou múltipla escolha; o papel precisa dizer o recorte INTEIRO. "Sede:
    // SUL 1" num documento gerado com duas sedes é uma afirmação falsa sobre a
    // contagem, e é o documento que circula por e-mail sem a tela do lado.
    const r = descreverRecorte(
      { sede: ['SUL 1', 'SUL 3'], etapa: ['Em orçamento', 'Em execução'] },
      { total: 207, exibidas: 31 },
    );
    expect(r.filtros).toContain('Sede: SUL 1, SUL 3');
    expect(r.filtros).toContain('Etapa: Em orçamento, Em execução');
  });

  it('lista vazia é "não estreitou", e não uma linha em branco', () => {
    // Vazio-é-tudo é a convenção da tela. Se o array vazio virasse texto por acaso,
    // o cabeçalho anunciaria um filtro que ninguém ligou.
    const r = descreverRecorte({ sede: [], equipe: [], etapa: ['Em orçamento'] }, { total: 207, exibidas: 15 });
    expect(r.filtros).toContain('Etapa: Em orçamento');
    expect(r.filtros).not.toContain('Sede:');
    expect(r.filtros).not.toContain('Equipe:');
  });

  it('diz que não há filtro em vez de deixar a linha em branco', () => {
    // Linha vazia se lê como "o filtro se perdeu"; a frase se lê como escopo inteiro.
    expect(descreverRecorte({}, { total: 207, exibidas: 207 }).filtros).toContain('Sem filtros');
  });

  it('declara sempre as duas escolhas que mudam o que está na lista', () => {
    // Encerradas e ordem nao aparecem como "filtro" na tela, mas mudam o conteudo do
    // papel — quem le precisa saber se a lista exclui OS encerradas.
    const semEncerradas = descreverRecorte({ ordem: 'parada' }, { total: 9, exibidas: 9 });
    expect(semEncerradas.filtros).toContain('Sem encerradas e canceladas');
    expect(semEncerradas.filtros).toContain('Mais paradas primeiro');

    const comEncerradas = descreverRecorte({ mostrarEncerradas: true, ordem: 'recentes' }, { total: 9, exibidas: 9 });
    expect(comEncerradas.filtros).toContain('Inclui encerradas e canceladas');
    expect(comEncerradas.filtros).toContain('Mais recentes primeiro');
  });

  it('nomeia os atalhos que a tela mostra como botão', () => {
    const r = descreverRecorte({ travadas: true, agua: true, busca: '  quadra  ' }, { total: 207, exibidas: 5 });
    expect(r.filtros).toContain('Somente travadas');
    expect(r.filtros).toContain('Somente problemas de água');
    expect(r.filtros).toContain('Busca: "quadra"');
  });

  it('escreve Suspensas, Sem responsável e Minhas, que antes saíam como "Sem filtros"', () => {
    const r = descreverRecorte({ suspensas: true, semResponsavel: true, minhas: true }, { total: 207, exibidas: 3 });
    expect(r.filtros).toContain('Somente suspensas');
    expect(r.filtros).toContain('Somente sem responsável');
    expect(r.filtros).toContain('Somente as minhas');
    expect(r.filtros).not.toContain('Sem filtros');
    // Cada um sozinho também estreita: nenhum depende do outro para aparecer.
    for (const filtro of ['suspensas', 'semResponsavel', 'minhas']) {
      expect(descreverRecorte({ [filtro]: true }, { total: 9, exibidas: 1 }).filtros).not.toContain('Sem filtros');
    }
  });

  it('a ordem da Gestão nova é dita como ela é, e não como "mais recentes"', () => {
    const r = descreverRecorte({ ordem: 'fila' }, { total: 9, exibidas: 9 });
    expect(r.filtros).toContain('Travadas e sem andamento primeiro');
    expect(r.filtros).not.toContain('Mais recentes primeiro');
  });
});

describe('o arquivo, aberto', () => {
  const documento = (linhas: string[][], filtros = 'Sede: SUL 1') =>
    buildListaPdf({ linhas, filtros, contagem: `${linhas.length} de 207 OS`, geradoEm: '31/08/2026 10:00', geradoPor: 'Guilherme' });

  it('sai um PDF de verdade, com o recorte e as OS dentro', async () => {
    const pdf = await documento([linha('OS-0271'), linha('OS-0272', 'Troca de lâmpadas')]);
    expect(ehPdf(pdf)).toBe(true);
    const texto = textoDoPdf(pdf);
    expect(texto).toContain('Gestão de OS');
    expect(texto).toContain('Sede: SUL 1');
    expect(texto).toContain('2 de 207 OS');
    expect(texto).toContain('OS-0271');
    expect(texto).toContain('OS-0272');
    expect(texto).toContain('Guilherme');
  });

  it('a lista vazia diz que o recorte está vazio, e não some', async () => {
    const texto = textoDoPdf(await documento([]));
    expect(texto).toContain('Nenhuma OS neste recorte');
  });

  it('aguenta a fila inteira sem estourar', async () => {
    const muitas = Array.from({ length: 207 }, (_, i) => linha(`OS-${String(i).padStart(4, '0')}`));
    const pdf = await documento(muitas);
    expect(ehPdf(pdf)).toBe(true);
    const texto = textoDoPdf(pdf);
    // A primeira e a ULTIMA: paginacao que perde a cauda passaria olhando so a
    // primeira pagina, e e a cauda que interessa numa fila ordenada por tempo parado.
    expect(texto).toContain('OS-0000');
    expect(texto).toContain('OS-0206');
  });
});

describe('a geometria do papel', () => {
  it('paisagem é o retrato deitado, e o retrato continua o que era', () => {
    // ⚠️ O padrao nao pode ter mudado: `ensureSpace` e `drawTable` sem geometria
    // desenham o relatorio gerencial e o retrato da OS, que ja estavam em producao.
    expect(A4_RETRATO).toEqual({ M: 48, PAGE_W: 595.28, PAGE_H: 841.89, CW: 499.28, BOTTOM: 769.89 });
    expect(A4_PAISAGEM.PAGE_W).toBe(A4_RETRATO.PAGE_H);
    expect(A4_PAISAGEM.PAGE_H).toBe(A4_RETRATO.PAGE_W);
    expect(A4_PAISAGEM.CW).toBeGreaterThan(A4_RETRATO.CW);
  });
});

/**
 * A LINHA NÃO PODE COMER A DE BAIXO.
 *
 * ⚠️ O DEFEITO QUE ISTO TRAVA. A tabela tinha altura de linha FIXA (15pt) e passava
 * `lineBreak: false` em cada célula, confiando que nada quebraria. O pdfkit 0.19.1
 * ignora esse `lineBreak` quando há `width` — medido: `heightOfString` devolve o
 * mesmo valor com ele ligado ou desligado. Assunto de 115 caracteres (há vários em
 * produção) quebrava em duas linhas dentro da faixa de 15pt e a segunda era
 * desenhada POR CIMA da OS seguinte.
 *
 * Nem `tsc` nem teste de conteúdo veem isso: o texto está lá, só está sobreposto. O
 * que se afirma aqui é POSIÇÃO — quanto a tabela andou no eixo y.
 */
describe('altura da linha acompanha o conteúdo', () => {
  // Larguras da tabela real (COLUNAS em listaPdf.js): com nove colunas, o Assunto
  // fica com ~270pt. Numa tabela de três colunas ele receberia 687pt, e o assunto
  // mais longo da produção caberia numa linha — o teste passaria sem testar nada.
  const COLS = [
    { label: 'OS', w: 60 },
    { label: 'Assunto', w: 270 },
    { label: 'Sede', w: 46 },
  ];

  const avancoDe = async (assunto: string) => {
    const { default: PDFDocument } = await import('pdfkit');
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape' });
    const yInicial = 100;
    const yFinal = drawTable(
      doc, A4_PAISAGEM.M, yInicial, A4_PAISAGEM.CW, COLS,
      [['OS-0001', assunto, 'BS']], 'vazio', A4_PAISAGEM,
    );
    doc.end();
    return yFinal - yInicial;
  };

  it('assunto que quebra em duas linhas empurra a tabela para baixo', async () => {
    const curto = await avancoDe('Reparo na quadra');
    // O assunto real mais longo da produção, medido em 04/09/2026: 115 caracteres.
    const longo = await avancoDe(
      'Solicitação de pintura de escorregadores - Escorregadores do parquinho do infantil 5 estão com a pintura desgastada'
    );
    expect(longo).toBeGreaterThan(curto);
  });

  it('linha de uma linha continua medindo o que media — o relatório gerencial não muda', async () => {
    // 15pt de faixa + 13 do cabeçalho + 2 do filete = 30. A conta antiga, intacta:
    // esta tabela é a mesma que desenha os números do relatório gerencial, e ele já
    // está em produção.
    const curto = await avancoDe('Reparo na quadra');
    expect(curto).toBe(30);
  });
});
