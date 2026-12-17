import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../src/types';
import { lerEntrada } from '../../src/utils/lerEntrada';

/**
 * "NOTA INTERNA" É SÓ O QUE A EQUIPE DIGITOU (17/12/2026).
 *
 * E-mail de quem não é o solicitante entra como `internal` (só a equipe vê) — e a tela
 * o chamava de "Nota interna". O que separa um do outro é o id da entrada.
 */
const OS = 'OS-0345';
const entrada = (extra: Partial<HistoryItem> & Record<string, unknown>): HistoryItem => ({
  id: 'x',
  type: 'internal',
  visibility: 'internal',
  sender: 'Fulano',
  time: new Date('2026-12-17T12:00:00Z'),
  text: 'texto',
  ...extra,
});
const ler = (extra: Partial<HistoryItem> & Record<string, unknown>) => lerEntrada(entrada(extra), OS);

describe('lerEntrada — e-mail só da equipe x nota interna', () => {
  it('`mail-<messageId>` interno é e-mail, não nota', () => {
    const r = ler({ id: 'mail-CAF1234-abc-mail-gmail-com', sender: 'Colaborador' });
    expect(r.emailSoEquipe).toBe(true);
    expect(r.notaInterna).toBe(false);
  });

  it('`dropped-<id>` (fila sem vínculo) é e-mail', () => {
    const r = ler({ id: 'dropped-abc123', type: 'customer' });
    expect(r.emailSoEquipe).toBe(true);
    expect(r.notaInterna).toBe(false);
  });

  it('`dropped-sys-<id>` é aviso do Sistema, NÃO e-mail', () => {
    const r = ler({ id: 'dropped-sys-abc123', type: 'system', sender: 'Sistema' });
    expect(r.emailSoEquipe).toBe(false);
  });

  it('corrente citada importada (`importedFromQuote`) é e-mail', () => {
    const r = ler({ id: 'quote-AbC123', type: 'customer', importedFromQuote: true });
    expect(r.emailSoEquipe).toBe(true);
    expect(r.notaInterna).toBe(false);
  });

  it('`<OS>-c1` (abertura por e-mail encaminhado) é e-mail — também numa OS duplicada', () => {
    expect(ler({ id: `${OS}-c1`, type: 'customer' }).emailSoEquipe).toBe(true);
    expect(ler({ id: 'OS-0100-c1', type: 'customer' }).emailSoEquipe).toBe(true);
  });

  it('nota digitada (`nota-<uuid>`) é nota interna', () => {
    const r = ler({ id: 'nota-0b8f3c1e-6c2a-4d7e-9f10-2a3b4c5d6e7f', sender: 'Ricardo (Gestor)' });
    expect(r.notaInterna).toBe(true);
    expect(r.emailSoEquipe).toBe(false);
  });

  it('nota antiga, de id livre, com "Nome (Papel)", continua nota interna', () => {
    const r = ler({ id: '1733412345678', sender: 'Ricardo (Gestor)' });
    expect(r.notaInterna).toBe(true);
    expect(r.emailSoEquipe).toBe(false);
  });

  it('a avaliação pelo link (`avaliacao-`) não é nota interna nem e-mail', () => {
    const r = ler({ id: 'avaliacao-abc', sender: 'Solicitante' });
    expect(r.avaliacao).toBe(true);
    expect(r.notaInterna).toBe(false);
    expect(r.emailSoEquipe).toBe(false);
  });

  it('e-mail PÚBLICO do solicitante não ganha selo nenhum', () => {
    const r = ler({ id: 'mail-xyz', type: 'customer', visibility: 'public' });
    expect(r.notaInterna).toBe(false);
    expect(r.emailSoEquipe).toBe(false);
  });

  it('anexo embutido (assinatura) só existe em e-mail: entrada interna com ele é e-mail', () => {
    const r = ler({
      id: 'legado-sem-prefixo',
      attachments: [{ id: 'a', name: 'assinatura.png', path: 'tickets/OS-0345/a.png', url: '', inline: true } as never],
    });
    expect(r.emailSoEquipe).toBe(true);
    expect(r.notaInterna).toBe(false);
  });
});
