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

/* O registro de verdade: o nome sai NA TELA, ao lado do texto (renderização no servidor). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LinhaDoTempo } from '../../src/views/gestao/LinhaDoTempo';

describe('o registro do sistema na linha do tempo da OS', () => {
  // A linha é "Sistema · {data} · {autor}". O React separa textos vizinhos com `<!-- -->`;
  // tirá-los deixa a asserção ler o que a pessoa lê.
  const montar = (sender?: string) =>
    renderToStaticMarkup(
      createElement(LinhaDoTempo, {
        ticketId: 't1',
        history: [{ id: 'h1', type: 'system', sender, time: new Date('2026-11-30T12:00:00Z'), text: 'Transição manual via Gestão: A -> Encerrada. Motivo: feito.' }],
        temAnteriores: false,
        carregandoAnteriores: false,
        onAbrirAnexo: () => {},
      }),
    ).replace(/<!-- -->/g, '');
  const separadores = (html: string) => html.split('·').length - 1;

  it('mostra quem encerrou', () => {
    const html = montar('Maria Teste');
    expect(html).toContain('Transição manual via Gestão');
    expect(html).toContain('· Maria Teste');
  });

  it('sem pessoa, não inventa nome: só o "Sistema · data", sem um segundo separador', () => {
    for (const sender of ['Sistema', undefined]) {
      const html = montar(sender);
      expect(separadores(html), String(sender)).toBe(1);
      expect(html).not.toContain('· Sistema');
    }
  });
});
