import { describe, expect, it } from 'vitest';
import {
  agendarAviso,
  avisoAindaVale,
  avisoChegaAoSolicitante,
  INTERVALO_ENTRE_AVISOS_MS,
  MAX_DESTINATARIOS,
  montarAvisoAoSolicitante,
  validarDestinatarios,
} from '../../api/_lib/avisoDeEtapa.js';
import { buildTicketEmailTemplate } from '../../api/_lib/emailTemplates.js';

const T0 = new Date('2026-12-02T12:00:00Z');
const depois = (min: number) => new Date(T0.getTime() + min * 60_000);

describe('agendarAviso — um aviso por OS a cada 30 minutos', () => {
  it('sem aviso anterior, sai agora', () => {
    expect(agendarAviso({ agora: T0, agendadoAte: null, status: 'Em andamento' })).toMatchObject({
      enviarEm: null,
      agendadoAte: T0,
    });
  });

  it('menos de 30 min depois do último, marca para 30 min depois dele', () => {
    const r = agendarAviso({ agora: depois(5), agendadoAte: T0, status: 'Em andamento' });
    expect(r.enviarEm).toEqual(depois(30));
    expect(r.agendadoAte).toEqual(depois(30));
  });

  it('com aviso marcado no futuro, reusa o mesmo horário (não empurra para depois)', () => {
    const r = agendarAviso({ agora: depois(10), agendadoAte: depois(30), status: 'Aguardando Parecer Técnico' });
    expect(r.enviarEm).toEqual(depois(30));
  });

  it('30 min ou mais depois, sai agora', () => {
    expect(agendarAviso({ agora: depois(30), agendadoAte: T0, status: 'Em andamento' }).enviarEm).toBeNull();
  });

  it('encerramento e cancelamento saem na hora, mesmo dentro da janela', () => {
    for (const status of ['Encerrada', 'Cancelada']) {
      const r = agendarAviso({ agora: depois(5), agendadoAte: T0, status });
      expect(r.enviarEm, status).toBeNull();
      expect(r.fechamentoAvisadoEm, status).toEqual(depois(5));
    }
  });

  it('encerrar → reabrir → encerrar em seguida NÃO fura o limite (seguranca, R7)', () => {
    // Cada encerramento saindo na hora daria a um Gestor um e-mail por ciclo, para
    // até 10 endereços que ele escolhe. Só o primeiro da janela fura a fila.
    const encerrou = agendarAviso({ agora: T0, agendadoAte: null, fechamentoAvisadoEm: null, status: 'Encerrada' });
    expect(encerrou.enviarEm).toBeNull();
    const reabriu = agendarAviso({
      agora: depois(1), agendadoAte: encerrou.agendadoAte, fechamentoAvisadoEm: encerrou.fechamentoAvisadoEm, status: 'Em andamento',
    });
    const deNovo = agendarAviso({
      agora: depois(2), agendadoAte: reabriu.agendadoAte, fechamentoAvisadoEm: encerrou.fechamentoAvisadoEm, status: 'Encerrada',
    });
    expect(deNovo.enviarEm).toEqual(depois(30));
    // E um encerramento 30 min depois do anterior volta a sair na hora.
    const depoisDaJanela = agendarAviso({
      agora: depois(61), agendadoAte: depois(30), fechamentoAvisadoEm: depois(30), status: 'Encerrada',
    });
    expect(depoisDaJanela.enviarEm).toBeNull();
  });

  it('nunca há dois avisos em menos de 30 min numa sequência de trocas', () => {
    let agendadoAte: Date | null = null;
    const saidas: number[] = [];
    for (const min of [0, 2, 9, 31, 33, 70]) {
      const r = agendarAviso({ agora: depois(min), agendadoAte, status: 'Em andamento' });
      agendadoAte = r.agendadoAte;
      const quando = (r.enviarEm ?? depois(min)).getTime();
      if (!saidas.includes(quando)) saidas.push(quando);
    }
    saidas.sort((a, b) => a - b);
    for (let i = 1; i < saidas.length; i += 1) {
      expect(saidas[i] - saidas[i - 1]).toBeGreaterThanOrEqual(INTERVALO_ENTRE_AVISOS_MS);
    }
  });
});

describe('validarDestinatarios — recusa, não limpa', () => {
  it('aceita a lista, em caixa baixa e sem repetir', () => {
    expect(validarDestinatarios(['a@x.example', 'A@X.example', 'b@y.example'])).toEqual({
      lista: ['a@x.example', 'b@y.example'],
    });
  });

  it(`recusa mais de ${MAX_DESTINATARIOS}`, () => {
    const lista = Array.from({ length: MAX_DESTINATARIOS + 1 }, (_, i) => `p${i}@x.example`);
    expect(validarDestinatarios(lista).erro).toBeTruthy();
  });

  it.each([
    'a@x.example\r\nBcc: z@evil.example',
    'a@x.example, b@evil.example',
    'a@x.example; b@evil.example',
    '"chefe@christus.com.br" <x@evil.example>',
    'Nome <a@x.example>',
    'sem-arroba',
    42,
    { email: 'a@x.example' },
  ])('recusa item malformado: %j', item => {
    expect(validarDestinatarios([item]).erro).toBeTruthy();
  });

  it('recusa o que não é lista', () => {
    expect(validarDestinatarios('a@x.example').erro).toBeTruthy();
  });

  it('lista vazia é válida (quem encerra tirou todo mundo)', () => {
    expect(validarDestinatarios([])).toEqual({ lista: [] });
  });
});

describe('avisoAindaVale — item de transição velha não sai', () => {
  const ticket = { status: 'Encerrada', etapaRegistradaEm: new Date(5_000) };
  it('mesma etapa e mesmo carimbo: vale', () => {
    expect(avisoAindaVale(ticket, { etapa: 'Encerrada', etapaRegistradaEm: 5_000 })).toBe(true);
  });
  it('encerrar → reabrir → encerrar: o item do 1º encerramento não vale', () => {
    expect(avisoAindaVale(ticket, { etapa: 'Encerrada', etapaRegistradaEm: 1_000 })).toBe(false);
  });
  it('a OS já saiu desta etapa: não vale', () => {
    expect(avisoAindaVale(ticket, { etapa: 'Em andamento', etapaRegistradaEm: 5_000 })).toBe(false);
  });
});

describe('avisoChegaAoSolicitante', () => {
  it('etapas internas não avisam', () => {
    expect(avisoChegaAoSolicitante({}, 'Aguardando Orçamento', 'Aguardando Parecer Técnico')).toBe(false);
    expect(avisoChegaAoSolicitante({}, 'Aguardando Execução', 'Aguardando Orçamento')).toBe(false);
  });
  it('triagem só avisa ao sair de Nova OS', () => {
    expect(avisoChegaAoSolicitante({}, 'Aguardando Parecer Técnico', 'Nova OS')).toBe(true);
    expect(avisoChegaAoSolicitante({}, 'Aguardando Parecer Técnico', 'Aguardando Orçamento')).toBe(false);
  });
  it('encerramento avisa', () => {
    expect(avisoChegaAoSolicitante({}, 'Encerrada', 'Em andamento')).toBe(true);
  });
});

describe('montarAvisoAoSolicitante', () => {
  const ticket = {
    id: 'OS-1', status: 'Cancelada', subject: 'Goteira', trackingToken: 'trk_1',
    requester: 'Ana', requesterEmail: 'ana@x.example', sede: 'PQL3',
    history: [{ text: 'OS cancelada. Motivo: duplicada' }],
  };
  it('vai ao solicitante, com o texto genérico do cancelamento e o link de acompanhamento', () => {
    const corpo = montarAvisoAoSolicitante(ticket, { previousStatus: 'Em andamento' }, { baseUrl: 'https://s.teste' });
    expect(corpo?.toEmail).toBe('ana@x.example');
    expect(corpo?.trigger).toBe('EMAIL-OS-CANCELADA');
    expect(corpo?.templateData.intro).toBe('Status alterado de "Em andamento" para "Cancelada".');
    expect(corpo?.templateData.ctaUrl).toBe('https://s.teste/?tracking=trk_1');
    expect(corpo).not.toHaveProperty('overrideConversationCopies');
  });
  it('com a lista do encerramento, vai SÓ para ela', () => {
    const corpo = montarAvisoAoSolicitante(
      { ...ticket, status: 'Encerrada' },
      { previousStatus: 'Em andamento', destinatarios: ['b@y.example'] },
      { baseUrl: 'https://s.teste' }
    );
    expect(corpo?.toEmail).toBe('b@y.example');
    expect(corpo?.overrideConversationCopies).toBe(true);
    expect(corpo?.ccEmail).toBe('');
  });
  it('sem ninguém para receber, não monta', () => {
    expect(montarAvisoAoSolicitante({ ...ticket, requesterEmail: '' }, {}, { baseUrl: 'x' })).toBeNull();
    expect(montarAvisoAoSolicitante(ticket, { destinatarios: [] }, { baseUrl: 'x' })).toBeNull();
  });

  /**
   * ⚠️ O MOTIVO DO CANCELAMENTO É INTERNO (decisão do dono, F2.0b, 03/12/2026). Antes ele
   * era a intro do e-mail — "o fornecedor X cobrou R$ 12.480 e brigou com a coordenação"
   * chegou ao solicitante. Nem pelo campo do item (a ação gravava), nem pelo histórico (o
   * PATCH: "OS cancelada. Motivo: X", "OS cancelada por <nome>.", "Motivo do cancelamento:
   * X.", e a linha pública nova "OS cancelada."). Nada do que foi digitado, nem quem
   * cancelou, aparece em campo nenhum do corpo nem no e-mail montado.
   */
  const SENSIVEL = 'o fornecedor X cobrou R$ 12.480 e brigou com a coordenação, ver https://evil.example/pagar e christus-boleto.com/2via';
  const HISTORICOS = [
    [],
    [{ text: `OS cancelada. Motivo: ${SENSIVEL}` }],
    [{ text: 'OS cancelada por Fulano de Tal.' }, { text: `Motivo do cancelamento: ${SENSIVEL}.`, visibility: 'internal' }],
    [{ text: 'OS cancelada.', sender: 'Sistema', visibility: 'public' }, { text: `Etapa alterada de "Em execução" para "Cancelada". Motivo: ${SENSIVEL}`, visibility: 'internal' }],
  ];
  it.each(HISTORICOS.flatMap(h => [[h, { motivo: SENSIVEL }], [h, {}]]))('nem o motivo nem quem cancelou vão no e-mail: %j %j', (history, item) => {
    const corpo = montarAvisoAoSolicitante({ ...ticket, history }, { previousStatus: 'Em andamento', ...item }, { baseUrl: 'https://s.teste' });
    const tudo = JSON.stringify(corpo);
    expect(tudo).not.toContain('12.480');
    expect(tudo).not.toContain('fornecedor');
    expect(tudo).not.toContain('Fulano');
    expect(tudo).not.toContain('evil');
    expect(corpo?.templateData.intro).toBe('Status alterado de "Em andamento" para "Cancelada".');
    expect(corpo?.variables.message.body).toBe(corpo?.templateData.intro);
    const { html, text } = buildTicketEmailTemplate({ trigger: corpo?.trigger, intro: corpo?.templateData.intro, bodyText: corpo?.variables.message.body, ctaUrl: corpo?.templateData.ctaUrl });
    for (const saida of [html, text]) {
      expect(saida).not.toContain('12.480');
      expect(saida).not.toContain('fornecedor');
      expect(saida).not.toContain('Fulano');
      expect(saida).not.toContain('evil');
    }
    // O único link do e-mail é o do acompanhamento.
    expect([...html.matchAll(/href="([^"]*)"/g)].map(m => m[1])).toEqual(['https://s.teste/?tracking=trk_1']);
  });
});
