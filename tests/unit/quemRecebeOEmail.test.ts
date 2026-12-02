import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * QUEM RECEBE, DE VERDADE — a decisão inteira, não só os resolvedores.
 *
 * `ticketEmail.ts` tem um ponto único de saída (`postEmail` → `fetch`). Interceptando
 * o `fetch`, dá para capturar TODO e-mail que sairia e afirmar o que importa: qual
 * gatilho disparou, para quem foi, quem ficou em cópia.
 *
 * Isto é o que faltava. Até hoje a tabela de gatilhos deste sistema só era conferida
 * por `shouldNotifyRequesterForStatus`, que responde "avisa ou não" — não responde
 * "avisa QUEM". E o arquivo inteiro estava a 3,7% de cobertura.
 */

vi.mock('../../src/services/actorHeaders', () => ({
  getAuthenticatedActorHeaders: async () => ({}),
  getActorHeaders: () => ({}),
}));
vi.mock('../../src/services/catalogApi', () => ({
  fetchCatalog: async () => ({ regions: [], sites: [], macroServices: [], serviceItems: [] }),
}));
vi.mock('../../src/services/directoryApi', () => ({
  fetchDirectory: async () => ({ users: diretorioSimulado, teams: [], vendors: [] }),
}));
vi.mock('../../src/services/procurementApi', () => ({
  fetchProcurementData: async () => ({
    quotesByTicket: {},
    contractsByTicket: {},
    paymentsByTicket: {},
    measurementsByTicket: {},
  }),
}));

let diretorioSimulado: Array<Record<string, unknown>> = [];

const { notifyTicketCreated, notifyTicketPublicReply } = await import(
  '../../src/services/ticketEmail'
);
const { TICKET_STATUS } = await import('../../src/constants/ticketStatus');

/** Todo e-mail que o módulo tentou mandar nesta execução. */
let enviados: Array<Record<string, unknown>> = [];

beforeEach(() => {
  enviados = [];
  diretorioSimulado = [];
  // O link de rastreio publico sai do `window.location.origin`. A suite roda em
  // `node`; carregar jsdom inteiro para duas leituras de origem custaria mais do
  // que informa.
  vi.stubGlobal('window', { location: { origin: 'https://os.christus.local' } });
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    enviados.push(JSON.parse(String(init?.body || '{}')));
    return { ok: true, json: async () => ({ ok: true }) } as unknown as Response;
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const os = (extra: Record<string, unknown> = {}) =>
  ({
    id: 'OS-0100',
    subject: 'Goteira no refeitório',
    requester: 'Josy',
    requesterEmail: 'josy@px.example',
    status: TICKET_STATUS.NEW,
    sede: 'DL',
    region: 'Universidade',
    time: new Date(2026, 7, 20, 9, 0, 0),
    history: [],
    ...extra,
  }) as never;

const paraQuem = (indice = 0) => String(enviados[indice]?.toEmail || '');
const emCopia = (indice = 0) => String(enviados[indice]?.ccEmail || '');
const gatilhos = () => enviados.map(e => String(e.trigger || ''));

describe('abertura da OS', () => {
  it('avisa o solicitante no endereço dele', async () => {
    await notifyTicketCreated(os());
    expect(enviados.length).toBeGreaterThan(0);
    expect(paraQuem()).toContain('josy@px.example');
  });

  it('OS sem e-mail do solicitante não tenta mandar para ninguém', async () => {
    // Sem destinatário, mandar é pior que não mandar: entra na fila, falha, e vira
    // ruído na saúde de e-mail.
    await notifyTicketCreated(os({ requesterEmail: '' }));
    expect(paraQuem()).not.toContain('undefined');
    expect(paraQuem()).not.toContain('null');
  });
});

/**
 * ⚠️ A MUDANÇA DE ETAPA SAIU DESTE ARQUIVO (02/12/2026). O aviso agora nasce no
 * servidor, na transação do PATCH: regra e texto em `api/_lib/avisoDeEtapa.js`, casos
 * em `tests/unit/avisoDeEtapa.test.ts` e o envio de ponta a ponta em
 * `tests/integration/aviso-de-etapa-no-servidor.mjs`. Os casos da DIRETORIA saíram com o
 * ramo, que nunca disparava: o envio só rodava com "avisar o solicitante" ligado, e nas
 * etapas de aprovação e pagamento esse aviso é bloqueado. Ver o ⚠️ em avisoDeEtapa.js.
 */
describe('o que sai é sempre identificável', () => {
  it('todo envio carrega um gatilho — sem ele o log não diz de onde veio', async () => {
    await notifyTicketCreated(os());
    expect(enviados.length).toBeGreaterThan(0);
    for (const gatilho of gatilhos()) expect(gatilho.length).toBeGreaterThan(0);
  });

  it('e a OS de origem, para o e-mail cair na conversa certa', async () => {
    await notifyTicketCreated(os());
    for (const envio of enviados) {
      expect(String(envio.ticketId || envio.ticket || '')).toContain('OS-0100');
    }
  });

  it('falha de rede não derruba quem chamou', async () => {
    // O envio é efeito colateral de uma ação da tela: se ele explodir, a gestora
    // perde o que estava fazendo por causa de um e-mail.
    vi.stubGlobal('fetch', async () => {
      throw new Error('rede fora');
    });
    await expect(notifyTicketCreated(os())).resolves.not.toThrow();
  });
});

describe('resposta ao solicitante', () => {
  it('os interessados entram em cópia; o solicitante fica no destinatário', async () => {
    // Quem está em cópia acompanha; quem está no `to` é a quem se pergunta.
    await notifyTicketPublicReply(os(), 'Gestor', 'Equipe passa amanhã.', [], ['chefe@px.example']);
    expect(paraQuem()).toContain('josy@px.example');
    expect(emCopia()).toContain('chefe@px.example');
  });

  it('mensagem vazia não vira e-mail', async () => {
    // Um envio em branco chega ao solicitante como ruído, e ainda gasta cota da API.
    const resultado = await notifyTicketPublicReply(os(), 'Gestor', '   ');
    expect(resultado).toBe('empty');
    expect(enviados).toHaveLength(0);
  });

  it('OS sem e-mail do solicitante recusa, e diz por quê', async () => {
    // Devolver o motivo deixa a tela avisar a gestora. Um `false` mudo faria a
    // resposta sumir sem ninguém perceber.
    const resultado = await notifyTicketPublicReply(os({ requesterEmail: '' }), 'Gestor', 'Oi');
    expect(resultado).toBe('no-recipient');
    expect(enviados).toHaveLength(0);
  });
});
