import { describe, expect, it } from 'vitest';
import type { Ticket } from '../../src/types';
import { linhaDoPdf } from '../../src/views/osboard/linhaDoPdf';

/**
 * UMA LINHA DO "PDF DA LISTA" (F2.1d): saiu da Gestão antiga para as duas Gestões usarem.
 * As nove colunas, na ordem de `COLUNAS` em api/_lib/listaPdf.js.
 */
const agora = new Date('2026-12-08T12:00:00-03:00');
const base = {
  id: 'OS-0001',
  trackingToken: 't',
  subject: 'Reparo na quadra',
  requester: 'Solicitante',
  time: new Date('2026-11-01T12:00:00-03:00'),
  stageEnteredAt: new Date('2026-11-05T12:00:00-03:00'),
  status: 'Aguardando Orçamento',
  sede: 'PQL3',
  history: [],
  macroServiceId: 'm',
  macroServiceName: 'Civil',
  serviceCatalogId: 's',
  serviceCatalogName: 'Pintura',
  assignedTeam: 'Construtora',
  responsible: { email: 'r@test.local', name: 'Ricardo' },
} as unknown as Ticket;

describe('linhaDoPdf', () => {
  it('as nove colunas, com a etapa (não o status) e os dias na etapa', () => {
    expect(linhaDoPdf(base, 'PQL3', agora)).toEqual([
      'OS-0001', 'Reparo na quadra', 'PQL3', 'Pintura', 'Construtora', 'Ricardo', 'Em orçamento', '0/6', '33 dias',
    ]);
  });

  it('responsável sem nome sai pelo e-mail, e não como "ninguém"', () => {
    const soEmail = { ...base, responsible: { email: 'r@test.local', name: '' } } as unknown as Ticket;
    expect(linhaDoPdf(soEmail, 'PQL3', agora)[5]).toBe('r@test.local');
    expect(linhaDoPdf({ ...base, responsible: undefined } as unknown as Ticket, 'PQL3', agora)[5]).toBe('—');
  });

  it('travada e suspensa dizem por que a OS não anda', () => {
    const travada = linhaDoPdf({ ...base, status: 'Aguardando Parecer Técnico', macroServiceId: undefined, serviceCatalogId: undefined } as Ticket, '', agora);
    expect(travada[2]).toBe('—');
    expect(travada[6]).toBe('Em análise · travada');
    const suspensa = linhaDoPdf(
      { ...base, attention: { state: 'suspensa', reason: 'outro', reviewAt: new Date('2026-12-20T12:00:00-03:00') } } as unknown as Ticket,
      'PQL3',
      agora
    );
    expect(suspensa[6]).toBe('Suspensa (estava em Em orçamento)');
  });
});
