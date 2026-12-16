import { describe, it, expect, vi, afterEach } from 'vitest';
import PDFDocument from 'pdfkit';
import { CW, M } from '../../api/_lib/pdfPapel.js';
import { buildReportPdf } from '../../api/_lib/reportPdf.js';
import { textoDoPdf } from '../pdfTexto';

/** Payload mínimo válido; cada teste troca só o recorte. */
const BASE = {
  geradoEm: '10/08/2026 10:40',
  totalOs: 17,
  abertas: 11,
  encerradas: 5,
  canceladas: 1,
  urgentesAbertas: 3,
  osMaisAntigaDias: 94,
  osPorSede: [{ name: 'PQL1', abertas: 11, concluidas: 6, canceladas: 2 }],
  backlogPorEtapa: [{ name: 'Orçamento', total: 7 }],
  agingBuckets: [{ name: '8-30d', total: 5 }],
  // `dias: null` é etapa sem OS — o PDF tem que imprimir travessão, não zero.
  tempoPorEtapa: [{ name: 'Em orçamento', dias: 18.7, osNaEtapa: 4 }, { name: 'Contratação', dias: null, osNaEtapa: 0 }],
  tendenciaMensal: [{ name: 'jul', abertas: 8, encerradas: 5 }],
  distribuicaoUrgencia: [{ name: 'Alta', total: 11 }],
  backlogPorEquipe: [{ name: 'Infra - Sede', total: 9 }],
};

const ehPdf = (buf: Buffer) => buf.subarray(0, 5).toString('latin1') === '%PDF-';

describe('buildReportPdf', () => {
  it('gera PDF com o recorte de três filtros', async () => {
    const pdf = await buildReportPdf({
      ...BASE,
      filtros: [
        { label: 'Período', value: 'Últimos 30 dias' },
        { label: 'Sede', value: 'Todas' },
        { label: 'Região', value: 'Todas' },
      ],
    });
    expect(ehPdf(pdf)).toBe(true);
    expect(pdf.length).toBeGreaterThan(2000);
  });

  // Sete filtros não cabem numa linha de A4: sem a quebra, o excedente saía pela
  // margem sem erro nenhum — relatório mutilado que ninguém percebe até imprimir.
  it('acomoda sete filtros sem estourar', async () => {
    const pdf = await buildReportPdf({
      ...BASE,
      filtros: [
        { label: 'Período', value: 'Últimos 30 dias' },
        { label: 'Sede', value: 'Parquelândia (PQL1)' },
        { label: 'Região', value: 'Universidade' },
        { label: 'Etapa', value: 'Aguardando aprovação do orçamento' },
        { label: 'Urgência', value: 'Alta' },
        { label: 'Equipe', value: 'Infra - Sede' },
        { label: 'Fornecedor', value: 'Construtora Exemplo Ltda ME' },
      ],
    });
    expect(ehPdf(pdf)).toBe(true);
  });

  // A aba aberta durante o deploy manda o formato antigo por alguns minutos.
  it('aceita o formato antigo (periodoLabel/sedeLabel/regiaoLabel)', async () => {
    const pdf = await buildReportPdf({
      ...BASE,
      periodoLabel: 'Últimos 30 dias',
      sedeLabel: 'Todas',
      regiaoLabel: 'Todas',
    });
    expect(ehPdf(pdf)).toBe(true);
  });

  it('sem recorte nenhum ainda produz PDF, em vez de estourar', async () => {
    const pdf = await buildReportPdf({ ...BASE, filtros: [] });
    expect(ehPdf(pdf)).toBe(true);
  });

  // Os números já chegam sem as suspensas (26/10/2026). Sem a linha, "10 em aberto"
  // num papel que sai da empresa esconderia as 2 que ficaram de fora.
  it("diz quantas suspensas ficaram fora dos números", async () => {
    const com = textoDoPdf(await buildReportPdf({ ...BASE, filtros: [], suspensas: 2 }));
    expect(com).toContain("+2 suspensas à parte");
    const sem = textoDoPdf(await buildReportPdf({ ...BASE, filtros: [], suspensas: 0 }));
    expect(sem).not.toContain("à parte");
  });

  /*
   * F3.10: com a múltipla escolha, um valor sozinho pode passar da largura da folha
   * (sedes demais, vários meses). Antes ele era escrito com `lineBreak: false` e saía pela
   * margem sem erro nenhum. Mede cada pedaço escrito do recorte contra a margem direita.
   */
  describe('valor longo no recorte', () => {
    afterEach(() => vi.restoreAllMocks());

    it('quebra dentro da margem, e o texto inteiro está no papel', async () => {
      const longo = Array.from({ length: 24 }, (_, i) => `SEDE-${String(i + 1).padStart(2, '0')}`).join(', ');
      const escritos: Array<{ texto: string; direita: number }> = [];
      const original = PDFDocument.prototype.text;
      vi.spyOn(PDFDocument.prototype, 'text').mockImplementation(function (this: InstanceType<typeof PDFDocument>, texto: unknown, x?: unknown, y?: unknown, opcoes?: unknown) {
        const t = String(texto);
        if (t.includes('SEDE-') || t.startsWith('Equipe')) {
          const largura = (opcoes as { width?: number } | undefined)?.width;
          escritos.push({ texto: t, direita: Number(x) + (largura ?? this.widthOfString(t)) });
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (original as any).call(this, texto, x, y, opcoes);
      });
      const pdf = await buildReportPdf({
        ...BASE,
        filtros: [
          { label: 'Período', value: 'Últimos 30 dias' },
          { label: 'Sede', value: longo },
          { label: 'Equipe', value: 'Construtora' },
        ],
      });
      expect(escritos.length).toBeGreaterThan(0);
      for (const e of escritos) expect(e.direita, e.texto).toBeLessThanOrEqual(M + CW + 0.5);
      const texto = textoDoPdf(pdf).replace(/\s+/g, '');
      expect(texto).toContain(longo.replace(/\s+/g, ''));
      expect(texto).toContain('Construtora');
    });
  });
});
