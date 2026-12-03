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
  it('vai ao solicitante, com o motivo do cancelamento e o link de acompanhamento', () => {
    const corpo = montarAvisoAoSolicitante(ticket, { previousStatus: 'Em andamento' }, { baseUrl: 'https://s.teste' });
    expect(corpo?.toEmail).toBe('ana@x.example');
    expect(corpo?.trigger).toBe('EMAIL-OS-CANCELADA');
    expect(corpo?.templateData.intro).toBe('duplicada');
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

  // F2.0: a ação `trocar-etapa` grava o motivo no item da outbox — campo, não regex.
  it('o motivo que veio no item vence o texto do histórico', () => {
    const corpo = montarAvisoAoSolicitante(ticket, { previousStatus: 'Em andamento', motivo: 'obra suspensa' }, { baseUrl: 'https://s.teste' });
    expect(corpo?.templateData.intro).toBe('obra suspensa');
    expect(corpo?.variables.message.body).toBe('obra suspensa');
  });

  // Decisão do Chefe (seguranca, R5): o motivo é digitado por quem cancela e vai ao
  // solicitante. Aceito como está, mas URL nele não vira link — e-mail "do sistema" com
  // link escolhido por quem digitou é o formato de phishing.
  it('URL no motivo do cancelamento não vira link no e-mail', () => {
    for (const item of [{ motivo: 'veja https://evil.example/pagar?x=1 e www.evil.example' }, {}]) {
      const comUrl = { ...ticket, history: [{ text: 'OS cancelada. Motivo: veja https://evil.example/pagar?x=1 e www.evil.example' }] };
      const corpo = montarAvisoAoSolicitante(comUrl, { previousStatus: 'Em andamento', ...item }, { baseUrl: 'https://s.teste' });
      const intro = String(corpo?.templateData.intro);
      expect(intro).toContain('evil');
      expect(intro).not.toMatch(/https?:\/\//);
      expect(intro).not.toMatch(/www\./);
      expect(corpo?.variables.message.body).toBe(intro);
      const { html, text } = buildTicketEmailTemplate({ trigger: corpo?.trigger, intro, bodyText: corpo?.variables.message.body, ctaUrl: corpo?.templateData.ctaUrl });
      expect(html).not.toContain('href="https://evil');
      expect(html).toContain('href="https://s.teste/?tracking=trk_1"');
      expect(text).not.toContain('https://evil');
    }
  });

  // Auditor (bloqueio da F2.0): o regex começava com `\b`, e `xhttps://…` não tem fronteira
  // de palavra antes do `h` — passava inteiro, e o `linkifyEscaped` achava o `https://` no
  // meio. E domínio sem esquema o Gmail e o Outlook linkificam sozinhos.
  const MOTIVOS_COM_LINK = [
    'veja xhttps://evil.example/pagar',
    'veja 1https://evil.example/pagar',
    'veja _https://evil.example/pagar',
    'veja HTTPS://evil.example/pagar',
    'pague em christus-boleto.com/2via hoje',
    'pague em evil.example/pagar',
    'acesse portal.pagamentos.evil.example/x',
    'acesse www.evil.example',
  ];
  it.each(MOTIVOS_COM_LINK)('nenhum link externo no e-mail: %s', motivoDigitado => {
    for (const item of [{ motivo: motivoDigitado }, {}]) {
      const comUrl = { ...ticket, history: [{ text: `OS cancelada. Motivo: ${motivoDigitado}` }] };
      const corpo = montarAvisoAoSolicitante(comUrl, { previousStatus: 'Em andamento', ...item }, { baseUrl: 'https://s.teste' });
      const intro = String(corpo?.templateData.intro);
      // Nenhum "rótulo.rótulo" de domínio sobrevive inteiro.
      expect(intro).not.toMatch(/[\p{L}\p{N}-]\.\p{L}/u);
      expect(intro).not.toMatch(/https?:\/\//i);
      const { html, text } = buildTicketEmailTemplate({ trigger: corpo?.trigger, intro, bodyText: corpo?.variables.message.body, ctaUrl: corpo?.templateData.ctaUrl });
      const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map(m => m[1]);
      expect(hrefs).toEqual(['https://s.teste/?tracking=trk_1']);
      expect(text).not.toMatch(/https?:\/\/(?!s\.teste\/)/i);
    }
  });

  it('número com ponto não é tocado (valor, item 3.2)', () => {
    const corpo = montarAvisoAoSolicitante(ticket, { previousStatus: 'Em andamento', motivo: 'custaria R$ 12.480, ver item 3.2' }, { baseUrl: 'https://s.teste' });
    expect(corpo?.templateData.intro).toBe('custaria R$ 12.480, ver item 3.2');
  });
});
