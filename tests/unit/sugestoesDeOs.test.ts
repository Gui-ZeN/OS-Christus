import { describe, expect, it } from 'vitest';
import type { Ticket } from '../../src/types';
import { linhaDaOs } from '../../src/utils/linhaDaOs';
import { escolherSugestoes, podeSugerir, trechosQueCasaram } from '../../src/components/sv/sugestoesDeOs';

/**
 * AS SUGESTÕES DA BUSCA DO TOPO (pedido do dono, 17/12): até 8 OS da lista que o servidor
 * já entregou, pela MESMA regra da busca da Gestão (`textoDaBusca` + `matchesSearch`).
 */
const agora = new Date('2026-12-17T12:00:00-03:00');
const haDias = (n: number) => new Date(agora.getTime() - n * 86_400_000);

function os(id: string, campos: Partial<Ticket> = {}): Ticket {
  return {
    id,
    trackingToken: 't',
    subject: `Assunto da ${id}`,
    requester: 'Solicitante',
    time: haDias(30),
    status: 'Em andamento',
    type: 'Manutenção',
    region: 'Universidade',
    sede: 'PQL3',
    sector: '',
    priority: 'Média',
    history: [],
    stageEnteredAt: haDias(2),
    ...campos,
  } as Ticket;
}
const linhas = (tickets: Ticket[]) => tickets.map(t => linhaDaOs(t, [], agora));
const ids = (lista: { ticket: Ticket }[]) => lista.map(l => l.ticket.id);

describe('podeSugerir', () => {
  it('pede 2 caracteres, ou 1 dígito', () => {
    expect(podeSugerir('')).toBe(false);
    expect(podeSugerir(' a ')).toBe(false);
    expect(podeSugerir('7')).toBe(true);
    expect(podeSugerir('ar')).toBe(true);
  });
});

describe('escolherSugestoes', () => {
  it('no máximo 8, mesmo com mais OS casando', () => {
    const muitas = linhas(Array.from({ length: 12 }, (_, i) => os(`OS-${String(100 + i).padStart(4, '0')}`, { subject: 'Troca de lâmpada' })));
    expect(escolherSugestoes(muitas, 'lampada')).toHaveLength(8);
  });

  it('o número em qualquer formato acha a OS, e a do número exato vem primeiro', () => {
    const lista = linhas([
      os('OS-2870', { subject: 'Outra', stageEnteredAt: haDias(40) }),
      os('OS-0287', { subject: 'Vazamento' }),
      os('OS-0300', { subject: 'Nada a ver' }),
    ]);
    for (const termo of ['287', '0287', 'OS-0287', 'os 0287']) {
      expect(ids(escolherSugestoes(lista, termo))[0], termo).toBe('OS-0287');
    }
    expect(ids(escolherSugestoes(lista, '287'))).toEqual(['OS-0287', 'OS-2870']);
  });

  it('sem acento e sem maiúsculas, pelo assunto, solicitante e responsável', () => {
    const lista = linhas([
      os('OS-0001', { subject: 'Infiltração no AUDITÓRIO' }),
      os('OS-0002', { requester: 'Maria José' }),
      os('OS-0003', { responsible: { email: 'joao@test.local', name: 'João Paulo' } }),
      os('OS-0004'),
    ]);
    expect(ids(escolherSugestoes(lista, 'infiltracao auditorio'))).toEqual(['OS-0001']);
    expect(ids(escolherSugestoes(lista, 'JOSE'))).toEqual(['OS-0002']);
    expect(ids(escolherSugestoes(lista, 'joão'))).toEqual(['OS-0003']);
  });

  it('só da lista recebida: o que não está nela não aparece', () => {
    const lista = linhas([os('OS-0001', { subject: 'Telhado' })]);
    expect(ids(escolherSugestoes(lista, 'telhado'))).toEqual(['OS-0001']);
    expect(escolherSugestoes(lista, 'piscina')).toEqual([]);
    expect(escolherSugestoes([], 'telhado')).toEqual([]);
  });

  it('abaixo do mínimo, nada', () => {
    expect(escolherSugestoes(linhas([os('OS-0001', { subject: 'a' })]), 'a')).toEqual([]);
  });
});

describe('trechosQueCasaram', () => {
  const marcados = (texto: string, termo: string) =>
    trechosQueCasaram(texto, termo)
      .filter(t => t.casou)
      .map(t => t.texto);

  it('marca o trecho original, com acento e caixa, de cada palavra', () => {
    expect(marcados('PQL3 - Infiltração no Auditório', 'infiltracao auditorio')).toEqual(['Infiltração', 'Auditório']);
    expect(marcados('OS-0287', '287')).toEqual(['287']);
  });

  it('remonta o texto inteiro, sem perder nada', () => {
    const texto = 'Ação <b>não</b> é HTML';
    expect(trechosQueCasaram(texto, 'nao').map(t => t.texto).join('')).toBe(texto);
    expect(trechosQueCasaram(texto, '').every(t => !t.casou)).toBe(true);
  });
});
