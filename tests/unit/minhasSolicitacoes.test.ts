import { describe, expect, it } from 'vitest';
import type { Ticket } from '../../src/types';
import { getPublicStatusLabel } from '../../src/utils/etapaPublica';
import { acompanhamentoExpirado } from '../../api/_lib/validadeDoAcompanhamento.js';
import {
  DIAS_DEPOIS_DE_FECHAR,
  SEM_FILTRO,
  acompanhamentoVencido,
  dataBR,
  desdeDe,
  emEsperaAte,
  faixaDoSolicitante,
  haQuantoTempo,
  ordenar,
  pedidoDe,
  recortar,
  urlDoAcompanhamento,
} from '../../src/views/solicitante/regras';

/** As regras puras de "Minhas solicitações" (F3.11). */

const AGORA = new Date('2026-12-16T15:00:00-03:00');
const dia = (iso: string) => new Date(`${iso}T12:00:00-03:00`);

function os(id: string, extra: Partial<Ticket> = {}): Ticket {
  return {
    id,
    subject: `Assunto ${id}`,
    requester: 'Colega',
    status: 'Aguardando Parecer Técnico',
    time: dia('2026-01-01'),
    sede: 'PE',
    history: [],
    minha: false,
    ...extra,
  } as Ticket;
}
const minha = (id: string, extra: Partial<Ticket> = {}) => os(id, { minha: true, trackingToken: `trk_${id}`, ...extra });

describe('a faixa "Precisa de você"', () => {
  it('validar: só a OS dele, com a chave, aguardando a aprovação da manutenção', () => {
    expect(pedidoDe(minha('A', { status: 'Aguardando aprovação da manutenção' }), AGORA)).toBe('validar');
    expect(pedidoDe(os('B', { status: 'Aguardando aprovação da manutenção' }), AGORA)).toBeNull();
    // `minha` sem chave abre só leitura: lá não há o que validar.
    expect(pedidoDe(os('C', { minha: true, status: 'Aguardando aprovação da manutenção' }), AGORA)).toBeNull();
  });

  it('avaliar: só a encerrada dele sem avaliação; cancelada e avaliada não pedem', () => {
    expect(pedidoDe(minha('A', { status: 'Encerrada', closedAt: dia('2026-12-10') }), AGORA)).toBe('avaliar');
    expect(pedidoDe(minha('B', { status: 'Encerrada', avaliacao: { resolveu: true, em: null } }), AGORA)).toBeNull();
    expect(pedidoDe(minha('C', { status: 'Cancelada' }), AGORA)).toBeNull();
    expect(pedidoDe(os('D', { status: 'Encerrada' }), AGORA)).toBeNull();
    expect(pedidoDe(minha('E', { status: 'Em andamento' }), AGORA)).toBeNull();
  });

  it('a do colega nunca entra; validar vem antes de avaliar, a mais antiga antes', () => {
    const faixa = faixaDoSolicitante(
      [
        minha('AV', { status: 'Encerrada', closedAt: dia('2026-12-01') }),
        os('COL', { status: 'Aguardando aprovação da manutenção', stageEnteredAt: dia('2026-11-01') }),
        minha('V2', { status: 'Aguardando aprovação da manutenção', stageEnteredAt: dia('2026-12-14') }),
        minha('V1', { status: 'Aguardando aprovação da manutenção', stageEnteredAt: dia('2026-12-10') }),
      ],
      AGORA
    );
    expect(faixa.map(f => `${f.pedido}:${f.ticket.id}`)).toEqual(['validar:V1', 'validar:V2', 'avaliar:AV']);
  });
});

describe('há quanto tempo e a ordem', () => {
  it('conta pela entrada na etapa (encerrada: o fechamento), nunca pela abertura', () => {
    const aberta = os('A', { time: dia('2026-01-01'), stageEnteredAt: dia('2026-12-10') });
    expect(desdeDe(aberta)?.toISOString()).toBe(dia('2026-12-10').toISOString());
    expect(desdeDe(os('B', { status: 'Encerrada', stageEnteredAt: dia('2026-11-01'), closedAt: dia('2026-11-20') }))?.toISOString()).toBe(
      dia('2026-11-20').toISOString()
    );
    // Sem carimbo, não inventa com a abertura.
    expect(desdeDe(os('C', { time: dia('2026-01-01') }))).toBeNull();
    expect(haQuantoTempo(null, AGORA)).toBe('—');
  });

  it('em dias de calendário de Fortaleza', () => {
    expect(haQuantoTempo(new Date('2026-12-16T08:00:00-03:00'), AGORA)).toBe('hoje');
    // 23h de ontem em Fortaleza já é hoje em UTC: continua "ontem".
    expect(haQuantoTempo(new Date('2026-12-15T23:30:00-03:00'), AGORA)).toBe('ontem');
    expect(haQuantoTempo(dia('2026-12-04'), AGORA)).toBe('há 12 dias');
  });

  it('abertas paradas há mais tempo primeiro; encerradas depois, as mais recentes primeiro', () => {
    const ids = ordenar([
      os('ENC-VELHA', { status: 'Encerrada', closedAt: dia('2026-10-01') }),
      os('ABERTA-NOVA', { stageEnteredAt: dia('2026-12-15') }),
      os('SEM-DATA'),
      os('CANC-NOVA', { status: 'Cancelada', closedAt: dia('2026-12-10') }),
      os('ABERTA-VELHA', { stageEnteredAt: dia('2026-10-21'), time: dia('2026-12-15') }),
    ]).map(t => t.id);
    expect(ids).toEqual(['ABERTA-VELHA', 'ABERTA-NOVA', 'SEM-DATA', 'CANC-NOVA', 'ENC-VELHA']);
  });
});

describe('o nome público da etapa', () => {
  it('é o do acompanhamento: quatro status internos viram um nome só', () => {
    expect(getPublicStatusLabel('Nova OS')).toBe('Solicitação registrada');
    expect(getPublicStatusLabel('Aguardando aprovação da manutenção')).toBe('Execução concluída');
    for (const s of ['Aguardando Orçamento', 'Aguardando Aprovação do Orçamento', 'Aguardando Anexo de Contrato', 'Aguardando aprovação do contrato']) {
      expect(getPublicStatusLabel(s)).toBe('Planejamento administrativo');
    }
    expect(getPublicStatusLabel('Encerrada')).toBe('Obra concluída');
    expect(getPublicStatusLabel('Cancelada')).toBe('Solicitação encerrada');
  });
});

describe('em espera até', () => {
  it('só a suspensão vigente, pela data de revisão; vencida ou encerrada não', () => {
    const suspensa = (reviewAt: Date, status: Ticket['status'] = 'Aguardando Execução') =>
      os('S', { status, attention: { state: 'suspensa', reviewAt } as Ticket['attention'] });
    expect(emEsperaAte(suspensa(dia('2026-12-20')), AGORA)).toBe('20/12');
    expect(emEsperaAte(suspensa(dia('2026-12-01')), AGORA)).toBeNull();
    expect(emEsperaAte(suspensa(dia('2026-12-20'), 'Encerrada'), AGORA)).toBeNull();
    expect(emEsperaAte(os('A'), AGORA)).toBeNull();
  });
});

describe('o recorte', () => {
  const sede = (t: Ticket) => t.sede || '';
  const lista = [
    minha('OS-0281', { subject: 'Goteira na sala 12', sector: 'Bloco B', status: 'Aguardando aprovação da manutenção' }),
    os('OS-0233', { subject: 'Infiltração no muro', sector: 'Estacionamento', status: 'Aguardando Orçamento' }),
    os('OS-0262', { subject: 'Porta corta-fogo', sector: 'Escada leste', status: 'Aguardando Execução' }),
  ];

  it('quem abriu é múltiplo: as duas marcadas = todas; nenhuma = nada', () => {
    expect(recortar(lista, SEM_FILTRO, '', sede)).toHaveLength(3);
    expect(recortar(lista, { ...SEM_FILTRO, colegas: false }, '', sede).map(t => t.id)).toEqual(['OS-0281']);
    expect(recortar(lista, { ...SEM_FILTRO, minhas: false, colegas: false }, '', sede)).toHaveLength(0);
    // Só há um tipo: o filtro some, e desmarcado não esconde nada.
    expect(recortar([lista[0]], { ...SEM_FILTRO, minhas: false }, '', sede)).toHaveLength(1);
  });

  it('etapa por nome público, várias de uma vez; sede só vale com mais de uma', () => {
    expect(recortar(lista, { ...SEM_FILTRO, etapa: ['Planejamento administrativo', 'Aguardando execução'] }, '', sede).map(t => t.id)).toEqual([
      'OS-0233',
      'OS-0262',
    ]);
    expect(recortar(lista, { ...SEM_FILTRO, sede: ['DL'] }, '', sede)).toHaveLength(3);
    const duas = [...lista, os('OS-0279', { sede: 'DL' })];
    expect(recortar(duas, { ...SEM_FILTRO, sede: ['DL'] }, '', sede).map(t => t.id)).toEqual(['OS-0279']);
  });

  it('a busca acha por número, assunto e local, sem acento', () => {
    expect(recortar(lista, SEM_FILTRO, '281', sede).map(t => t.id)).toEqual(['OS-0281']);
    expect(recortar(lista, SEM_FILTRO, 'infiltracao', sede).map(t => t.id)).toEqual(['OS-0233']);
    expect(recortar(lista, SEM_FILTRO, 'escada', sede).map(t => t.id)).toEqual(['OS-0262']);
  });
});

describe('A5: o link de cada OS', () => {
  it('a dele com a chave; a do colega (ou sem chave) pela leitura', () => {
    expect(urlDoAcompanhamento(minha('OS-1'), AGORA)).toBe('/?tracking=trk_OS-1');
    expect(urlDoAcompanhamento(os('OS-2', { trackingToken: 'trk_vazou' }), AGORA)).toBe('/?acompanhar=OS-2');
    expect(urlDoAcompanhamento(os('OS-3', { minha: true }), AGORA)).toBe('/?acompanhar=OS-3');
  });
});

describe('o link vencido (30 dias depois de encerrar): auditor, F3.11', () => {
  const encerradaHa = (dias: number, extra: Partial<Ticket> = {}) =>
    minha('OS-V', { status: 'Encerrada', closedAt: new Date(AGORA.getTime() - dias * 86_400_000), ...extra });

  it('29 dias: ainda pede "Avaliar" e abre com a chave; 31 dias: nem um nem outro', () => {
    expect(pedidoDe(encerradaHa(29), AGORA)).toBe('avaliar');
    expect(urlDoAcompanhamento(encerradaHa(29), AGORA)).toBe('/?tracking=trk_OS-V');
    expect(pedidoDe(encerradaHa(31), AGORA)).toBeNull();
    expect(urlDoAcompanhamento(encerradaHa(31), AGORA)).toBe('/?acompanhar=OS-V');
    expect(faixaDoSolicitante([encerradaHa(29), { ...encerradaHa(31), id: 'OS-W' }], AGORA).map(f => f.ticket.id)).toEqual(['OS-V']);
  });

  it('o espelho concorda com o servidor (api/_lib/validadeDoAcompanhamento.js)', () => {
    expect(DIAS_DEPOIS_DE_FECHAR).toBe(30);
    const casos = [
      encerradaHa(29),
      encerradaHa(30.5),
      encerradaHa(31),
      encerradaHa(60),
      minha('C', { status: 'Cancelada', closedAt: new Date(AGORA.getTime() - 45 * 86_400_000) }),
      minha('S', { status: 'Encerrada', stageEnteredAt: new Date(AGORA.getTime() - 10 * 86_400_000) }),
      minha('N', { status: 'Encerrada' }),
      minha('A', { status: 'Em andamento', stageEnteredAt: dia('2025-01-01') }),
      // R1 do auditor: só `updatedAt`; a ordem closedAt → stageEnteredAt (um de cada lado
      // dos 30 dias); e exatamente 30 dias no mesmo milissegundo (ainda NÃO vencido: `>`).
      minha('U', { status: 'Encerrada', updatedAt: new Date(AGORA.getTime() - 10 * 86_400_000) }),
      minha('O1', {
        status: 'Encerrada',
        closedAt: new Date(AGORA.getTime() - 10 * 86_400_000),
        stageEnteredAt: new Date(AGORA.getTime() - 40 * 86_400_000),
      }),
      minha('O2', {
        status: 'Encerrada',
        closedAt: new Date(AGORA.getTime() - 40 * 86_400_000),
        stageEnteredAt: new Date(AGORA.getTime() - 10 * 86_400_000),
      }),
      minha('E', { status: 'Encerrada', closedAt: new Date(AGORA.getTime() - 30 * 86_400_000) }),
    ];
    // Só `updatedAt`, recente: vale ele (sem ele, sem data → vencido).
    expect(acompanhamentoVencido(minha('U', { status: 'Encerrada', updatedAt: new Date(AGORA.getTime() - 10 * 86_400_000) }), AGORA)).toBe(false);
    expect(acompanhamentoVencido(minha('O1', { status: 'Encerrada', closedAt: new Date(AGORA.getTime() - 10 * 86_400_000), stageEnteredAt: new Date(AGORA.getTime() - 40 * 86_400_000) }), AGORA)).toBe(false);
    expect(acompanhamentoVencido(minha('E', { status: 'Encerrada', closedAt: new Date(AGORA.getTime() - 30 * 86_400_000) }), AGORA)).toBe(false);
    for (const t of casos) expect(acompanhamentoVencido(t, AGORA), t.id).toBe(acompanhamentoExpirado(t, AGORA));
  });

  it('sem data nenhuma de encerramento, vencido (como no servidor)', () => {
    expect(pedidoDe(minha('N', { status: 'Encerrada' }), AGORA)).toBeNull();
  });
});

// Casos do auditor (F3.11) para os mutantes que sobreviviam.
describe('auditor: fuso, chave e busca', () => {
  it('21:30 em Fortaleza (00:30 UTC do dia seguinte)', () => {
    const agora = new Date('2026-12-16T21:30:00-03:00');
    expect(haQuantoTempo(new Date('2026-12-16T08:00:00-03:00'), agora)).toBe('hoje');
    expect(haQuantoTempo(new Date('2026-12-15T22:00:00-03:00'), agora)).toBe('ontem');
    expect(haQuantoTempo(new Date('2026-12-14T21:59:00-03:00'), agora)).toBe('há 2 dias');
    expect(dataBR(new Date('2026-12-16T22:30:00-03:00'))).toBe('16/12/2026');
  });

  it('reviewAt às 22h de Fortaleza ainda é o mesmo dia', () => {
    const t = os('S', { status: 'Aguardando Execução', attention: { state: 'suspensa', reviewAt: new Date('2026-12-20T22:00:00-03:00') } as Ticket['attention'] });
    expect(emEsperaAte(t, new Date('2026-12-16T10:00:00-03:00'))).toBe('20/12');
  });

  it('chave com caractere especial é codificada', () => {
    expect(urlDoAcompanhamento(minha('X', { trackingToken: 'a&b=c' }), AGORA)).toBe('/?tracking=a%26b%3Dc');
  });

  it('a busca acha pelo detalhe do local (location), não só pelo local', () => {
    const lista = [os('OS-1', { sector: 'Bloco A', location: 'Sala dos professores' }), os('OS-2', { sector: 'Bloco B', location: 'Copa' })];
    expect(recortar(lista, SEM_FILTRO, 'professores', t => t.sede || '').map(t => t.id)).toEqual(['OS-1']);
  });
});
