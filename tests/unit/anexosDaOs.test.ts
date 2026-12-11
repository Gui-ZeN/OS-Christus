import { describe, expect, it } from 'vitest';
import type { TicketAttachment } from '../../src/types';
import { anexosDaOs } from '../../src/utils/anexosDaOs';

/**
 * OS ANEXOS DA OS (F3.2): a Caixa e o painel da Gestão nova abrem o visualizador com
 * esta lista. Válido é o que tem por onde ser lido (Storage, Drive ou a url antiga).
 */
const anexo = (parcial: Partial<TicketAttachment>): TicketAttachment =>
  ({ id: 'a', name: 'arquivo', path: '', url: '', ...parcial }) as TicketAttachment;

describe('anexosDaOs', () => {
  it('leva todos os anexos com arquivo, na ordem da OS, e o tipo de cada um', () => {
    const itens = anexosDaOs({
      id: 'OS-0042',
      attachments: [
        anexo({ name: 'foto.jpg', path: 'tickets/OS-0042/foto.jpg', contentType: 'image/jpeg' }),
        anexo({ name: 'orcamento.pdf', driveFileId: 'drive-1', path: 'tickets/OS-0042/orcamento.pdf' }),
        anexo({ name: 'planilha.xlsx', url: 'https://antigo.example/planilha.xlsx' }),
      ],
    });
    expect(itens).toEqual([
      { title: 'foto.jpg', type: 'image', url: '', ticketId: 'OS-0042', path: 'tickets/OS-0042/foto.jpg', driveFileId: undefined },
      { title: 'orcamento.pdf', type: 'pdf', url: '', ticketId: 'OS-0042', path: 'tickets/OS-0042/orcamento.pdf', driveFileId: 'drive-1' },
      { title: 'planilha.xlsx', type: 'file', url: 'https://antigo.example/planilha.xlsx', ticketId: 'OS-0042', path: '', driveFileId: undefined },
    ]);
  });

  it('registro sem arquivo (sem path, sem Drive, sem url) e entrada nula ficam de fora', () => {
    const itens = anexosDaOs({
      id: 'OS-1',
      attachments: [anexo({ name: 'fantasma' }), null as unknown as TicketAttachment, anexo({ name: 'ok.png', path: 'p/ok.png' })],
    });
    expect(itens.map(i => i.title)).toEqual(['ok.png']);
  });

  it('OS sem anexos: lista vazia (o painel não mostra o controle)', () => {
    expect(anexosDaOs({ id: 'OS-1' })).toEqual([]);
    expect(anexosDaOs({ id: 'OS-1', attachments: [] })).toEqual([]);
  });
});
