import { describe, expect, it } from 'vitest';
import { createTicketDetailsFormState } from '../../src/views/inbox/ticketForms';
import { formatInputDate, formatInputDateTime } from '../../src/utils/date';
import type { Ticket } from '../../src/types';

describe('formulários da OS', () => {
  it('detalhes hidratam do ticket, com data no formato datetime-local', () => {
    const form = createTicketDetailsFormState({
      subject: 'Vazamento',
      requesterEmail: 'a@b.com',
      time: new Date('2026-03-10T15:30:00Z'),
    } as Ticket);
    expect(form.subject).toBe('Vazamento');
    expect(form.requesterEmail).toBe('a@b.com');
    expect(form.time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(createTicketDetailsFormState().subject).toBe('');
  });
});

describe('formatInputDate x formatInputDateTime', () => {
  // Este bloco documentava um DESVIO e agora cobra o conserto. `formatInputDate`
  // usava `toISOString()` direto: em fuso negativo (Fortaleza é UTC-3), uma data do
  // fim do dia virava o DIA SEGUINTE. Chegava ao usuário no checklist de
  // encerramento financeiro, que pré-preenche início e conclusão do serviço — um
  // registro salvo às 21h30 voltava para a tela com a data de amanhã.
  //
  // A asserção só prova algo onde existe defasagem de fuso; num ambiente em UTC as
  // duas implementações coincidem e o teste passaria sem testar nada.
  const fimDoDia = new Date(2026, 2, 10, 23, 0, 0);
  const temDefasagem = fimDoDia.getTimezoneOffset() !== 0;

  it.skipIf(!temDefasagem)('o fim do dia continua sendo o MESMO dia', () => {
    expect(formatInputDate(fimDoDia)).toBe('2026-03-10');
    expect(formatInputDateTime(fimDoDia)).toBe('2026-03-10T23:00');
  });

  it('a data do input é sempre o prefixo do datetime — são a mesma conta', () => {
    for (const h of [0, 3, 12, 21, 23]) {
      const d = new Date(2026, 2, 10, h, 30, 0);
      expect(formatInputDate(d), `${h}h`).toBe(formatInputDateTime(d).slice(0, 10));
    }
  });

  it('meio-dia é seguro nos dois (é o caso comum)', () => {
    const meioDia = new Date(2026, 2, 10, 12, 0, 0);
    expect(formatInputDate(meioDia)).toBe('2026-03-10');
    expect(formatInputDateTime(meioDia)).toBe('2026-03-10T12:00');
  });

  it('data inválida vira string vazia nos dois', () => {
    expect(formatInputDate(null)).toBe('');
    expect(formatInputDate(new Date('x'))).toBe('');
    expect(formatInputDateTime(null)).toBe('');
  });
});
