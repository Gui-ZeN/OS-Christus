import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteCatalogEntry,
  fetchCatalog,
  limparCacheDoCatalogo,
  saveCatalogEntry,
} from '../../src/services/catalogApi';

/**
 * O CATÁLOGO GUARDADO POR 5 MIN (corte E de 16/12/2026). Cada `/api/catalog` custa ~161
 * leituras do Firestore; estes casos guardam as quatro bordas do guardado: vence, cai ao
 * gravar nesta aba, não guarda falha e não atravessa a troca de pessoa.
 */
let emailAtual = 'gestor@christus.teste';
vi.mock('../../src/services/actorHeaders', () => ({
  getActorHeaders: () => (emailAtual ? { 'X-Actor-Email': emailAtual } : {}),
  getAuthenticatedActorHeaders: async () => (emailAtual ? { 'X-Actor-Email': emailAtual } : {}),
}));

const MIN = 60_000;
const CATALOGO = { ok: true, regions: [{ id: 'r1', code: 'R1', name: 'Região 1' }], sites: [] };
const respostaOk = (corpo: unknown = CATALOGO) =>
  new Response(JSON.stringify(corpo), { status: 200, headers: { 'Content-Type': 'application/json' } });

let fetchFalso: ReturnType<typeof vi.fn>;
const leiturasDoCatalogo = () => fetchFalso.mock.calls.filter(([, init]) => !init?.method || init.method === 'GET').length;

beforeEach(() => {
  vi.useFakeTimers();
  emailAtual = 'gestor@christus.teste';
  limparCacheDoCatalogo();
  fetchFalso = vi.fn(async () => respostaOk());
  vi.stubGlobal('fetch', fetchFalso);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('fetchCatalog guardado', () => {
  it('memoriza: a segunda chamada (e a simultânea) não vai ao servidor', async () => {
    const [a, b] = await Promise.all([fetchCatalog(), fetchCatalog()]);
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(1);
    expect(a).toBe(b);
    expect(a.regions[0].id).toBe('r1');
  });

  it('vence em 5 min: aos 4:59 ainda é o guardado, aos 5:00 busca de novo', async () => {
    await fetchCatalog();
    vi.advanceTimersByTime(5 * MIN - 1);
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(1);
    vi.advanceTimersByTime(1);
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(2);
  });

  it('"com inativos" (telas de edição) busca sempre e não mexe no guardado dos ativos', async () => {
    await fetchCatalog();
    await fetchCatalog({ incluirInativos: true });
    await fetchCatalog({ incluirInativos: true });
    expect(leiturasDoCatalogo()).toBe(3);
    expect(fetchFalso.mock.calls[1][0]).toBe('/api/catalog?incluirInativos=1');
    expect(fetchFalso.mock.calls[2][0]).toBe('/api/catalog?incluirInativos=1');
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(3);
  });

  it('salvar nesta aba invalida — inclusive quando o servidor recusa', async () => {
    await fetchCatalog();
    await saveCatalogEntry('sites', { name: 'Sede nova' });
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(2);

    fetchFalso.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ ok: false, error: 'Código repetido.' }), { status: 409, headers: { 'Content-Type': 'application/json' } })
    );
    await expect(saveCatalogEntry('sites', { name: 'Outra' })).rejects.toThrow('Código repetido.');
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(3);
  });

  it('excluir nesta aba invalida', async () => {
    await fetchCatalog();
    await deleteCatalogEntry('sites', 's1');
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(2);
  });

  it('o que outra tela pediu DURANTE a gravação também é esquecido (leu o de antes)', async () => {
    let soltarGravacao!: () => void;
    fetchFalso.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') await new Promise<void>(fim => (soltarGravacao = fim));
      return respostaOk();
    });
    const gravando = saveCatalogEntry('sites', { name: 'Sede nova' });
    await vi.waitFor(() => expect(soltarGravacao).toBeTypeOf('function'));
    await fetchCatalog(); // leu o catálogo de antes da gravação
    soltarGravacao();
    await gravando;
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(2);
  });

  it('falha não fica guardada: a próxima chamada tenta de novo', async () => {
    fetchFalso.mockImplementationOnce(async () => new Response('erro', { status: 500 }));
    await expect(fetchCatalog()).rejects.toThrow();
    const catalogo = await fetchCatalog();
    expect(catalogo.regions).toHaveLength(1);
    expect(leiturasDoCatalogo()).toBe(2);
  });

  it('não atravessa a troca de pessoa: outra chave por e-mail, e limpar esquece tudo (sair)', async () => {
    await fetchCatalog();
    emailAtual = 'admin@christus.teste';
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(2);

    // O `AppContext` chama isto quando o e-mail muda (login, troca ou saída).
    limparCacheDoCatalogo();
    emailAtual = 'gestor@christus.teste';
    await fetchCatalog();
    expect(leiturasDoCatalogo()).toBe(3);
  });
});
