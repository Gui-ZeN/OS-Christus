import { describe, expect, it } from 'vitest';
import { autorDoRegistro } from '../../src/utils/text';

describe('autorDoRegistro — quem aparece no balão do sistema', () => {
  it('mostra o nome de quem mudou a etapa pela Gestão', () => {
    expect(autorDoRegistro('Maria Teste')).toBe('Maria Teste');
    expect(autorDoRegistro('  Maria Teste ')).toBe('Maria Teste');
  });

  it('esconde quando não houve pessoa', () => {
    expect(autorDoRegistro('Sistema')).toBeNull();
    expect(autorDoRegistro('sistema')).toBeNull();
    expect(autorDoRegistro('')).toBeNull();
    expect(autorDoRegistro('   ')).toBeNull();
    expect(autorDoRegistro(undefined)).toBeNull();
    expect(autorDoRegistro(42)).toBeNull();
  });
});

/* O balão de verdade: o nome sai NA TELA, ao lado do texto (renderização no servidor). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TicketHistory } from '../../src/views/inbox/TicketHistory';

describe('o balão do sistema no chat da OS', () => {
  const montar = (sender?: string) =>
    renderToStaticMarkup(
      createElement(TicketHistory, {
        ticketId: 't1',
        history: [{ id: 'h1', type: 'system', sender, time: new Date('2026-11-30T12:00:00Z'), text: 'Transição manual via Gestão: A -> Encerrada. Motivo: feito.' }],
        canManageStatus: false,
        isSending: false,
        onUpdateItemTime: () => {},
        onOpenAttachment: () => {},
      }),
    );

  it('mostra quem encerrou', () => {
    const html = montar('Maria Teste');
    expect(html).toContain('Transição manual via Gestão');
    expect(html).toContain('· Maria Teste');
  });

  it('sem pessoa, não inventa nome', () => {
    expect(montar('Sistema')).not.toContain('·');
    expect(montar(undefined)).not.toContain('·');
  });
});
