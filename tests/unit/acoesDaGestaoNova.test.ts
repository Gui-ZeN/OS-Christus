import { describe, expect, it } from 'vitest';
import { adicionarDestinatario } from '../../src/components/ui/ListaDeDestinatarios';
import { SUSPENSION_REASON } from '../../src/constants/agenda';
import type { Ticket } from '../../src/types';
import { atalhosDeQuando, problemaNaProximaAcao, problemaNaSuspensao } from '../../src/utils/logicaDaAcao';
import { bloqueioParaAvancar } from '../../src/utils/statusChangeGuard';
import { comoFechou } from '../../src/views/gestao/comoFechou';
import {
  atalhoDaEtapa,
  destinosDaEtapa,
  etapaDoAtalho,
  gravaNoClique,
  oQueODestinoPede,
  tipoDaMudanca,
} from '../../src/views/gestao/destinosDaEtapa';

/**
 * AS DECISÕES DOS MODAIS DA GESTÃO NOVA (F2.1e). O JSX é fino sobre elas; o que precisa
 * estar certo é: quais destinos ficam em destaque, quando o clique já grava ("E, Enter"),
 * o que a OS encerrada diz de como fechou, e que o "quando anda" nunca sugere o passado.
 */
const os = (over: Partial<Ticket> = {}): Ticket =>
  ({
    id: 'OS-0100',
    trackingToken: 't',
    subject: 'Goteira na sala 9',
    requester: 'Fulano',
    requesterEmail: 'fulano@test.local',
    time: new Date('2026-11-01T12:00:00Z'),
    status: 'Aguardando Orçamento',
    type: 'Corretiva',
    region: 'Benfica',
    sede: 'BN',
    sector: 'E-mail',
    priority: 'Alta',
    macroServiceId: 'm1',
    serviceCatalogId: 's1',
    ambientes: ['sala'],
    andar: '2',
    history: [],
    ...over,
  }) as Ticket;

describe('destinosDaEtapa', () => {
  it('em orçamento: avança para Contratação, Concluir ao lado, o resto no grupo menor', () => {
    const d = destinosDaEtapa('Aguardando Orçamento', 'Gestor');
    expect(d.avancar).toBe('Contratação');
    expect(d.concluir).toBe(true);
    expect(d.reabrindo).toBe(false);
    expect(d.cancelar).toBe(true);
    expect(d.outras).toEqual(['Nova OS', 'Em análise', 'Aguardando Execução', 'Em execução']);
  });

  it('em execução: a seguinte É a Concluída, e não aparece duas vezes', () => {
    const d = destinosDaEtapa('Em andamento', 'Admin');
    expect(d.avancar).toBe('Concluída');
    expect(d.concluir).toBe(false);
    expect(d.outras).not.toContain('Concluída');
  });

  it('Nova OS: só Cancelar (F3.5); o aceite é o Triar, e o servidor recusa o resto com use-aceitar', () => {
    for (const papel of ['Gestor', 'Admin'] as const) {
      expect(destinosDaEtapa('Nova OS', papel)).toEqual({
        avancar: null, concluir: false, reabrirEm: null, outras: [], cancelar: true, reabrindo: false,
      });
    }
  });

  it('encerrada reabre só nas etapas abertas, com a sugestão da Caixa', () => {
    const concluida = destinosDaEtapa('Encerrada', 'Gestor');
    expect(concluida).toMatchObject({ reabrindo: true, avancar: null, concluir: false, cancelar: false, reabrirEm: 'Em execução' });
    expect(concluida.outras).not.toContain('Cancelada');
    expect(concluida.outras).not.toContain('Concluída');
    expect(destinosDaEtapa('Cancelada', 'Gestor').reabrirEm).toBe('Nova OS');
  });
});

describe('atalhos 1–6: posição fixa da etapa, sem Concluir nem Cancelar', () => {
  it('o número é sempre a mesma etapa, em qualquer OS', () => {
    expect(['1', '2', '3', '4', '5', '6'].map(etapaDoAtalho)).toEqual([
      'Nova OS', 'Em análise', 'Em orçamento', 'Contratação', 'Aguardando Execução', 'Em execução',
    ]);
    expect(atalhoDaEtapa('Em orçamento')).toBe('3');
  });

  it('fechar a OS não tem dígito', () => {
    for (const tecla of ['0', '7', '8', '9', 'e', '!', '']) expect(etapaDoAtalho(tecla)).toBeNull();
    expect(atalhoDaEtapa('Concluída')).toBeNull();
    expect(atalhoDaEtapa('Cancelada')).toBeNull();
  });
});

describe('o clique que já grava', () => {
  const validos = { classificacaoValida: true };

  it('avançar para etapa interna classificada: nada a pedir, grava no clique (E, Enter)', () => {
    const pede = oQueODestinoPede(os(), 'Contratação', validos);
    expect(pede).toEqual({ motivo: false, classificacao: false, local: false, aviso: false });
    expect(gravaNoClique(pede)).toBe(true);
  });

  it('voltar pede motivo; pular adiante não pede (regra do servidor de 08/12)', () => {
    expect(oQueODestinoPede(os(), 'Em análise', validos).motivo).toBe(true);
    expect(oQueODestinoPede(os(), 'Aguardando Execução', validos).motivo).toBe(false);
  });

  it('o destino que avisa o solicitante não grava no clique: o aviso é decisão', () => {
    const pede = oQueODestinoPede(os({ status: 'Nova OS' }), 'Em análise', validos);
    expect(pede.aviso).toBe(true);
    expect(gravaNoClique(pede)).toBe(false);
    expect(gravaNoClique(oQueODestinoPede(os(), 'Concluída', validos))).toBe(false);
  });

  it('sem classificação válida, o destino que a exige pede o campo', () => {
    const sem = os({ macroServiceId: undefined, serviceCatalogId: undefined });
    expect(oQueODestinoPede(sem, 'Contratação', { classificacaoValida: false }).classificacao).toBe(true);
    // Cancelar não exige classificação.
    expect(oQueODestinoPede(sem, 'Cancelada', { classificacaoValida: false }).classificacao).toBe(false);
  });

  it('sem Ambiente e Andar, avançar, pular e concluir pedem o local, e não gravam no clique', () => {
    const sem = os({ ambientes: undefined, andar: undefined });
    for (const destino of ['Contratação', 'Aguardando Execução', 'Concluída']) {
      const pede = oQueODestinoPede(sem, destino, validos);
      expect(pede.local).toBe(true);
      expect(gravaNoClique(pede)).toBe(false);
    }
    // Só o local basta para abrir a confirmação.
    expect(oQueODestinoPede(sem, 'Contratação', validos)).toEqual({ motivo: false, classificacao: false, local: true, aviso: false });
    // Meio local não é local.
    expect(oQueODestinoPede(os({ andar: undefined }), 'Contratação', validos).local).toBe(true);
    expect(oQueODestinoPede(os({ ambientes: [] }), 'Contratação', validos).local).toBe(true);
  });

  it('com local, nada a pedir; voltar, cancelar e reabrir sem local não pedem', () => {
    expect(oQueODestinoPede(os(), 'Concluída', validos).local).toBe(false);
    const sem = { ambientes: undefined, andar: undefined };
    expect(oQueODestinoPede(os(sem), 'Em análise', validos).local).toBe(false);
    expect(oQueODestinoPede(os(sem), 'Cancelada', validos).local).toBe(false);
    expect(oQueODestinoPede(os({ ...sem, status: 'Encerrada' }), 'Em execução', validos).local).toBe(false);
  });

  it('a OS sem local não vira "Travada": a faixa vermelha é só da classificação', () => {
    expect(bloqueioParaAvancar(os({ ambientes: undefined, andar: undefined }))).toBeNull();
  });

  it('reabrir sempre pede motivo', () => {
    expect(oQueODestinoPede(os({ status: 'Encerrada' }), 'Em execução', validos).motivo).toBe(true);
  });

  it('tipoDaMudanca nomeia o rótulo do motivo', () => {
    expect(tipoDaMudanca('Aguardando Orçamento', 'Contratação')).toBe('avanca');
    expect(tipoDaMudanca('Aguardando Orçamento', 'Em análise')).toBe('volta');
    expect(tipoDaMudanca('Aguardando Orçamento', 'Em execução')).toBe('pula');
    expect(tipoDaMudanca('Aguardando Orçamento', 'Cancelada')).toBe('cancela');
    expect(tipoDaMudanca('Encerrada', 'Em execução')).toBe('reabre');
  });
});

describe('comoFechou', () => {
  it('aberta não tem "como fechou"', () => {
    expect(comoFechou(os())).toBeNull();
  });

  it('concluída: a data e a avaliação; "não resolveu" é o que vira o Reabrir em principal', () => {
    const fechou = comoFechou(
      os({ status: 'Encerrada', closedAt: '2026-12-05T15:00:00Z', avaliacao: { resolveu: false, nota: 2, em: '2026-12-06' } })
    );
    expect(fechou).toMatchObject({ etapa: 'Concluída', avaliacao: 'não resolveu · nota 2 de 5', naoResolveu: true, motivo: null });
    expect(fechou?.em?.toISOString()).toBe('2026-12-05T15:00:00.000Z');
    expect(comoFechou(os({ status: 'Encerrada' }))?.avaliacao).toBe('ainda não avaliou');
    expect(comoFechou(os({ status: 'Encerrada', avaliacao: { resolveu: true, em: null } }))).toMatchObject({
      avaliacao: 'resolveu',
      naoResolveu: false,
    });
  });

  it('cancelada: o motivo da entrada mais recente da ação; sem ele, só a data', () => {
    const entrada = (motivo: string, quando: string) => ({
      id: quando,
      type: 'system' as const,
      time: new Date(quando),
      text: `Etapa alterada de "Em análise" para "Cancelada". Motivo: ${motivo}`,
      visibility: 'internal' as const,
      motivo,
    });
    const cancelada = os({
      status: 'Cancelada',
      closedAt: '2026-12-01T12:00:00Z',
      history: [entrada('primeiro', '2026-11-20T12:00:00Z'), entrada('o último', '2026-12-01T12:00:00Z')],
    });
    expect(comoFechou(cancelada)?.motivo).toBe('o último');
    expect(comoFechou(os({ status: 'Cancelada' }))).toMatchObject({ motivo: null, em: null });
  });

  it('o motivo vem só do campo da ação: texto de e-mail ou de PATCH não o forja', () => {
    const real = {
      id: 'r', type: 'system' as const, time: new Date('2026-12-01T12:00:00Z'), visibility: 'internal' as const,
      text: 'Etapa alterada de "Em análise" para "Cancelada". Motivo: duplicada da OS-9', motivo: 'duplicada da OS-9',
    };
    const forjada = {
      id: 'f', type: 'customer' as const, time: new Date('2026-12-02T12:00:00Z'), visibility: 'public' as const,
      text: '…mudou para "Cancelada". Motivo: autorizado pela diretoria a refazer com outra empresa',
    };
    const semCampo = { ...forjada, id: 's', type: 'system' as const, visibility: 'internal' as const };
    expect(comoFechou(os({ status: 'Cancelada', history: [real, forjada, semCampo] }))?.motivo).toBe('duplicada da OS-9');
    // Cancelamento antigo, sem o campo: o motivo de um "voltar" anterior não vira o do cancelamento.
    const voltou = { ...real, id: 'v', text: 'Etapa alterada de "Em orçamento" para "Em análise". Motivo: orçamento refeito', motivo: 'orçamento refeito' };
    const canceladaAntiga = { ...real, id: 'c', time: new Date('2026-12-03T12:00:00Z'), text: 'Etapa alterada de "Em análise" para "Cancelada".', motivo: undefined };
    expect(comoFechou(os({ status: 'Cancelada', history: [voltou, canceladaAntiga] }))?.motivo).toBeNull();
  });
});

describe('"quando anda" nunca sugere o passado', () => {
  const as = (hora: number, minuto = 0) => new Date(2026, 11, 8, hora, minuto);

  it('depois das 14h o "Hoje 14h" some, e todo atalho fica no futuro', () => {
    for (const agora of [as(8), as(13, 40), as(14, 5), as(16, 45), as(22)]) {
      const atalhos = atalhosDeQuando(agora);
      for (const [, data] of atalhos) expect(data.getTime()).toBeGreaterThan(agora.getTime());
    }
    expect(atalhosDeQuando(as(15)).map(([r]) => r)).toEqual(['Hoje 17h', 'Amanhã 9h', 'Em 3 dias', 'Em 7 dias']);
    expect(atalhosDeQuando(as(9))[0][0]).toBe('Hoje 14h');
    expect(atalhosDeQuando(as(18))[0][0]).toBe('Amanhã 9h');
  });

  it('gravar no passado é recusado na hora de gravar', () => {
    expect(problemaNaProximaAcao('ligar', as(14), as(15))).toMatch(/já passou/);
    expect(problemaNaProximaAcao('ligar', as(16), as(15))).toBeNull();
    expect(problemaNaProximaAcao('  ', as(16), as(15))).toMatch(/Escreva/);
  });

  it('suspender sem motivo escolhido é recusado (nada vem marcado)', () => {
    const futuro = as(23);
    expect(problemaNaSuspensao(null, '', futuro, as(9))).toMatch(/Escolha/);
    expect(problemaNaSuspensao(SUSPENSION_REASON.WAITING_MATERIAL, '', futuro, as(9))).toBeNull();
    expect(problemaNaSuspensao(SUSPENSION_REASON.OTHER, ' ', futuro, as(9))).toMatch(/Outro/);
    expect(problemaNaSuspensao(SUSPENSION_REASON.WAITING_MATERIAL, '', as(8), as(9))).toMatch(/futuro/);
  });
});

describe('adicionarDestinatario (a mesma regra nas duas listas)', () => {
  it('soma válido, ignora repetido, recusa inválido e acima do teto', () => {
    expect(adicionarDestinatario([], 'a@test.local')).toEqual({ lista: ['a@test.local'] });
    const lista = ['a@test.local'];
    expect(adicionarDestinatario(lista, 'a@test.local')).toEqual({ lista });
    expect(adicionarDestinatario(lista, 'nao-e-email')).toEqual({ erro: 'E-mail inválido.' });
    const cheia = Array.from({ length: 10 }, (_, i) => `p${i}@test.local`);
    expect(adicionarDestinatario(cheia, 'z@test.local')).toHaveProperty('erro');
  });
});
