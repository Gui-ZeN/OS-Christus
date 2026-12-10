import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A RESPOSTA AO SOLICITANTE PELA FILA DO SERVIDOR (F2.2b-1) — o lado da tela.
 *
 * A ação `escrever` enfileira o e-mail na mesma gravação e devolve `email`; a tela só
 * pede a entrega daquele item. Aqui: o que a tela manda (só `{ticketId, outboxKey}`), o
 * que ela entende da resposta, e que o resultado da entrega nunca vira exceção.
 */

vi.mock('../../src/services/actorHeaders', () => ({
  getAuthenticatedActorHeaders: async () => ({ Authorization: 'Bearer teste' }),
  getActorHeaders: () => ({}),
}));

const { entregarEmailAgora } = await import('../../src/services/ticketsApi');
const { executarAcao } = await import('../../src/services/acoesDaOsApi');

let pedidos: Array<{ url: string; corpo: Record<string, unknown> }> = [];
let responder: () => Promise<Response>;

const resposta = (status: number, corpo: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => corpo, text: async () => JSON.stringify(corpo) }) as unknown as Response;

beforeEach(() => {
  pedidos = [];
  responder = async () => resposta(200, { ok: true });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    pedidos.push({ url, corpo: JSON.parse(String(init?.body || '{}')) });
    return responder();
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('entregarEmailAgora', () => {
  it('manda só qual item: nada de destinatário, modelo ou corpo', async () => {
    await entregarEmailAgora('OS-1', 'nota-abc');
    expect(pedidos).toEqual([{ url: '/api/mail?route=send', corpo: { ticketId: 'OS-1', outboxKey: 'nota-abc' } }]);
  });

  it('qualquer 2xx é enviado, inclusive o item que outra aba ou o worker já entregou', async () => {
    await expect(entregarEmailAgora('OS-1', 'nota-abc')).resolves.toBe('enviado');
    responder = async () => resposta(200, { ok: true, alreadySent: true });
    await expect(entregarEmailAgora('OS-1', 'nota-abc')).resolves.toBe('enviado');
  });

  it('outro status ou rede caída é na-fila, e não levanta exceção', async () => {
    for (const status of [409, 500, 503]) {
      responder = async () => resposta(status, { ok: false, error: 'x' });
      await expect(entregarEmailAgora('OS-1', 'nota-abc')).resolves.toBe('na-fila');
    }
    responder = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(entregarEmailAgora('OS-1', 'nota-abc')).resolves.toBe('na-fila');
  });
});

describe('executarAcao: o `email` da escrita', () => {
  const ticket = { id: 'OS-1', subject: 'x', status: 'Nova OS', time: new Date().toISOString(), history: [] };

  it('o item da fila e o sem-destinatário chegam à tela; na nota interna, nada', async () => {
    responder = async () => resposta(200, { ok: true, ticket, email: { outboxKey: 'nota-abc' } });
    expect(await executarAcao('OS-1', 'escrever', 'nota-abc', { modo: 'solicitante', texto: 'oi' })).toMatchObject({
      ok: true,
      email: { outboxKey: 'nota-abc' },
    });

    responder = async () => resposta(200, { ok: true, ticket, email: { semDestinatario: true } });
    expect(await executarAcao('OS-1', 'escrever', 'nota-abd', { modo: 'solicitante', texto: 'oi' })).toMatchObject({
      ok: true,
      email: { semDestinatario: true },
    });

    responder = async () => resposta(200, { ok: true, ticket });
    expect(await executarAcao('OS-1', 'escrever', 'nota-abe', { modo: 'interna', texto: 'oi' })).not.toHaveProperty('email');
  });

  it('o 429 do limite de respostas chega com o código, para a tela dizer o que é', async () => {
    responder = async () => resposta(429, { ok: false, codigo: 'limite-de-respostas', error: 'Muitas respostas.' });
    expect(await executarAcao('OS-1', 'escrever', 'nota-abf', { modo: 'solicitante', texto: 'oi' })).toMatchObject({
      ok: false,
      status: 429,
      codigo: 'limite-de-respostas',
    });
  });
});
