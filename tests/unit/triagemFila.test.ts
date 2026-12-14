import { describe, expect, it } from 'vitest';
import type { DroppedInboundItem } from '../../src/services/droppedInboundApi';
import {
  assuntoDaNovaOs,
  chegadaDe,
  dataBR,
  diasEsperando,
  filtrarFila,
  irmasDe,
  ordenarFila,
  proximaDepois,
  quandoCurto,
  quandoLongo,
  sedesUnicas,
} from '../../src/views/triagem/fila';

/** As regras da tela Triagem (F3.6) que não dependem de navegador. */
const msg = (id: string, extra: Partial<DroppedInboundItem> = {}): DroppedInboundItem => ({
  id,
  fromEmail: `${id}@test.local`,
  subject: `Assunto ${id}`,
  text: '',
  attachmentCount: 0,
  receivedAt: null,
  createdAt: null,
  ...extra,
});

describe('fila da Triagem', () => {
  it('ordena da mais nova para a mais antiga, e a sem data vai para o fim', () => {
    const fila = ordenarFila([
      msg('velha', { receivedAt: '2026-12-01T12:00:00.000Z' }),
      msg('sem-data'),
      msg('nova', { receivedAt: '2026-12-04T12:00:00.000Z' }),
      msg('so-createdAt', { createdAt: '2026-12-03T12:00:00.000Z' }),
    ]);
    expect(fila.map(m => m.id)).toEqual(['nova', 'so-createdAt', 'velha', 'sem-data']);
  });

  it('a busca acha por remetente ou assunto, sem acento e por palavras soltas', () => {
    const fila = [
      msg('a', { fromEmail: 'zeladoria.bloco2@test.local', subject: 'Goteira na sala 12' }),
      msg('b', { fromEmail: 'vendas@vidracaria.test.local', subject: 'Orçamento do vidro' }),
    ];
    expect(filtrarFila(fila, 'orcamento vidro').map(m => m.id)).toEqual(['b']);
    expect(filtrarFila(fila, 'zeladoria').map(m => m.id)).toEqual(['a']);
    expect(filtrarFila(fila, '   ')).toHaveLength(2);
  });

  it('irmãs são as outras da MESMA conversa; sem threadId, nenhuma', () => {
    const a = msg('a', { threadId: 't1' });
    const b = msg('b', { threadId: 't1' });
    const c = msg('c', { threadId: 't2' });
    const d = msg('d');
    const fila = [a, b, c, d];
    expect(irmasDe(a, fila).map(m => m.id)).toEqual(['b']);
    expect(irmasDe(c, fila)).toEqual([]);
    expect(irmasDe(d, [d, msg('e')])).toEqual([]);
  });

  it('depois de decidir, a seleção fica na mesma posição (ou na última)', () => {
    const lista = [msg('a'), msg('b'), msg('c')];
    expect(proximaDepois(1, lista)).toBe('b');
    expect(proximaDepois(5, lista)).toBe('c');
    expect(proximaDepois(-1, lista)).toBe('a');
    expect(proximaDepois(0, [])).toBeNull();
  });

  it('a data é dita em Fortaleza: 01:30 UTC do dia 05 ainda é dia 04 lá', () => {
    const agora = new Date('2026-12-05T01:30:00.000Z'); // 04/12 22:30 em Fortaleza
    expect(quandoCurto(new Date('2026-12-04T11:17:00.000Z'), agora)).toBe('hoje 08:17');
    expect(quandoCurto(new Date('2026-12-03T19:40:00.000Z'), agora)).toBe('ontem 16:40');
    expect(quandoCurto(new Date('2026-12-02T17:05:00.000Z'), agora)).toBe('02/12 14:05');
    expect(quandoCurto(null, agora)).toBe('sem data');
    expect(quandoLongo(new Date('2026-12-04T11:17:00.000Z'))).toBe('Recebida em 04/12/2026 às 08:17');
    expect(diasEsperando(new Date('2026-11-28T13:05:00.000Z'), agora)).toBe(6);
  });

  it('a data vira o dia em Fortaleza, não em UTC', () => {
    // 02:30 UTC do dia 05 = 23:30 do dia 04 em Fortaleza; 03:00 UTC = 00:00 do dia 05.
    expect(dataBR(new Date('2026-12-05T02:30:00.000Z'))).toBe('04/12/2026');
    expect(dataBR(new Date('2026-12-05T03:00:00.000Z'))).toBe('05/12/2026');
    // Virada de ano também.
    expect(dataBR(new Date('2027-01-01T02:59:00.000Z'))).toBe('31/12/2026');
  });

  it('a chegada é o receivedAt, mesmo com o createdAt mais antigo (ou mais novo)', () => {
    const item = msg('x', { receivedAt: '2026-12-04T12:00:00.000Z', createdAt: '2026-12-01T12:00:00.000Z' });
    expect(chegadaDe(item)?.toISOString()).toBe('2026-12-04T12:00:00.000Z');
    // A ordem segue a chegada, não a gravação: o createdAt mais novo não passa na frente.
    const fila = ordenarFila([
      item,
      msg('gravada-depois', { receivedAt: '2026-12-02T12:00:00.000Z', createdAt: '2026-12-05T12:00:00.000Z' }),
    ]);
    expect(fila.map(m => m.id)).toEqual(['x', 'gravada-depois']);
    // Data inválida não vira "NaN": cai no createdAt.
    expect(chegadaDe(msg('y', { receivedAt: 'lixo', createdAt: '2026-12-01T12:00:00.000Z' }))?.toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });

  it('chegada no futuro (relógio do remetente adiantado) não dá dias negativos', () => {
    const agora = new Date('2026-12-04T12:00:00.000Z');
    const futuro = new Date('2026-12-07T12:00:00.000Z');
    expect(diasEsperando(futuro, agora)).toBe(0);
    expect(quandoCurto(futuro, agora)).toBe('07/12 09:00');
  });

  it('a OS nasce com [SEDE] e o assunto sem o Re:, e as sedes não se repetem', () => {
    expect(assuntoDaNovaOs('PQL3', 'Re: Goteira na sala 12')).toBe('[PQL3] Goteira na sala 12');
    expect(sedesUnicas(['BN', 'DL', 'BN', ' ', 'PQL3'])).toEqual(['BN', 'DL', 'PQL3']);
  });
});
