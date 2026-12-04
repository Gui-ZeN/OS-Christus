import { describe, expect, it } from 'vitest';
import { enderecoDoSolicitante } from '../../src/services/ticketEmail/destinatarios';
import type { Ticket } from '../../src/types';

/**
 * QUEM RECEBE CADA E-MAIL.
 *
 * `ticketEmail.ts` tem 870 linhas e estava a 3,7% de cobertura — medida hoje, pela
 * primeira vez. E-mail é a saída inteira deste produto: errar aqui não deixa a tela
 * feia, manda informação de OS para quem não devia ou deixa de avisar quem esperava.
 *
 * Os casos da DIRETORIA (cópia, destino, rede de diretores ativos, tradução por id)
 * saíram em 04/12/2026 com o papel Diretor e a mensagem à Diretoria.
 */

const os = (extra: Record<string, unknown> = {}) => extra as unknown as Ticket;

describe('o endereço do solicitante', () => {
  it('sai limpo, sem espaço em volta', () => {
    expect(enderecoDoSolicitante(os({ requesterEmail: '  josy@px.example  ' }))).toBe('josy@px.example');
  });

  it('ausente devolve null, NÃO string vazia', () => {
    // String vazia atravessa um `if` como se fosse endereço. Quem chama precisa
    // decidir o que fazer sem destinatário, e para isso precisa enxergar a ausência.
    expect(enderecoDoSolicitante(os({}))).toBeNull();
    expect(enderecoDoSolicitante(os({ requesterEmail: '' }))).toBeNull();
    expect(enderecoDoSolicitante(os({ requesterEmail: '   ' }))).toBeNull();
  });

  it('OS ausente devolve ausencia, nao explode', () => {
    // O `?.` do modulo sobreviveu a mutacao quando nenhum teste chamava sem a OS.
    expect(enderecoDoSolicitante(null as never)).toBeNull();
  });
});
