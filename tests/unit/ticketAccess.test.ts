import { describe, expect, it } from 'vitest';
import * as ticketAccess from '../../api/_lib/ticketAccess.js';

// O papel Diretor saiu em 04/12/2026, e com ele a designação por `directorIds` /
// `directorEmails`. O escopo de quem vê qual OS está em `quemVeQualOs.test.ts`.
describe('ticketAccess sem o papel Diretor', () => {
  it('não exporta mais a designação de diretor', () => {
    expect('isDirectorAssignedToTicket' in ticketAccess).toBe(false);
  });
});
