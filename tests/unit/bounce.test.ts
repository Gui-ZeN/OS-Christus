import { describe, expect, it } from 'vitest';
import { detectBounce } from '../../api/_lib/bounce.js';

/**
 * Formatos reais de devolução do Gmail — os mesmos que produziram 261 bounces em
 * produção sem UM destinatário extraído.
 */
const DAEMON = 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>';

const BLOQUEADO_HTML = {
  from: DAEMON,
  subject: 'Message blocked',
  html: `<div dir="ltr"><b>** Message blocked **</b><br><br>Your message to <a href="mailto:apiio11@px.example">apiio11@px.example</a> has been blocked. See technical details below.<br><br>The response was:<br>Message rejected. For more information, go to https://support.google.com/mail/answer/69585</div>`,
};

const NAO_ENCONTRADO_HTML = {
  from: DAEMON,
  subject: 'Address not found',
  html: `<div><b>** Address not found **</b><p>Your message wasn't delivered to <a href="mailto:apiio11@px.example">apiio11@px.example</a> because the address couldn't be found.</p><p>550 5.1.1 The email account that you tried to reach does not exist.</p></div>`,
};

const DSN_TEXTO = {
  from: DAEMON,
  subject: 'Delivery Status Notification (Failure)',
  text: [
    'Delivery to the following recipient failed permanently:',
    '',
    'Final-Recipient: rfc822; ana@px.example',
    'Final-Recipient: rfc822; bruno@px.example',
    'Diagnostic-Code: smtp; 550 5.7.1 Message rejected by policy',
  ].join('\n'),
};

const PORTUGUES = {
  from: DAEMON,
  subject: 'Mensagem não foi entregue',
  html: `<div>Sua mensagem para <a href="mailto:thais@px.example">thais@px.example</a> foi bloqueada.<br>Message rejected. For more information, go to https://support.google.com/mail/answer/69585</div>`,
};

describe('detectBounce — quem não recebeu', () => {
  it('🐛 NDR do Gmail em HTML: o endereço está dentro de um <a>, e era isso que se perdia', () => {
    const r = detectBounce(BLOQUEADO_HTML);
    expect(r?.recipients).toEqual(['apiio11@px.example']);
    expect(r?.reason).toContain('Message rejected');
  });

  it('"Address not found" — a conta que não existe', () => {
    expect(detectBounce(NAO_ENCONTRADO_HTML)?.recipients).toEqual(['apiio11@px.example']);
  });

  it('DSN lista VÁRIOS destinatários — avisar só o primeiro seria mentira parcial', () => {
    expect(detectBounce(DSN_TEXTO)?.recipients).toEqual(['ana@px.example', 'bruno@px.example']);
  });

  it('mesma coisa em português', () => {
    expect(detectBounce(PORTUGUES)?.recipients).toEqual(['thais@px.example']);
  });
});

describe('detectBounce — o que NÃO é bounce', () => {
  it('mensagem normal de gente passa direto', () => {
    expect(
      detectBounce({ from: 'Ana <ana@px.example>', subject: 'Re: [ALD] Goteira', text: 'Bom dia, resolvido.' })
    ).toBeNull();
  });

  it('🩹 From sem endereço parseável não derruba o processamento', () => {
    // O remetente nulo (`<>`) é o padrão de um bounce: `firstEmail` devolve null e o
    // `.toLowerCase()` direto lançava TypeError, matando a mensagem inteira.
    expect(() => detectBounce({ from: '<>', subject: 'Delivery Status Notification (Failure)' })).not.toThrow();
    expect(() => detectBounce({})).not.toThrow();
    expect(detectBounce({})).toBeNull();
  });

  it('bounce sem endereço no corpo devolve lista vazia em vez de inventar', () => {
    const r = detectBounce({ from: DAEMON, subject: 'Undeliverable', text: 'A mensagem não pôde ser entregue.' });
    expect(r?.recipients).toEqual([]);
    expect(r?.reason).toBeTruthy();
  });

  // Auditor (07/12): `([^\s<>]+@[^\s<>]+)\s+has been blocked` sem âncora nem teto recomeçava
  // em cada letra — 100 KB de texto + 100 KB de html levavam 12,8 s, e qualquer remetente
  // dispara (basta "Undeliverable" no assunto; roda antes de tudo).
  // seguranca (B1, 07/12): o teto só nas letras não bastava — "@" seguidos e 100 K pontos
  // depois de um endereço ainda levavam 8–11 s.
  const N = 100_000;
  const rep = (s: string) => s.repeat(Math.ceil(N / s.length)).slice(0, N);
  it.each([
    ['letras', 'a'.repeat(N)],
    ['"@" seguidos', '@'.repeat(N)],
    ['"a@" seguidos', rep('a@')],
    ['Final-Recipient + pontos', `Final-Recipient: rfc822; a@${'.'.repeat(N)}x`],
    ['Your message to + pontos', `Your message to a@${'.'.repeat(N)}x`],
    ["wasn't delivered to + pontos", `wasn't delivered to a@${'.'.repeat(N)}x`],
  ])('corpo hostil de 100 KB (%s) não trava a detecção', (_nome, corpo) => {
    const inicio = performance.now();
    detectBounce({ from: 'Qualquer <alguem@fora.example>', subject: 'Undeliverable: teste', text: corpo, html: corpo });
    expect(performance.now() - inicio).toBeLessThan(1_000);
  });

  it.each([
    ['Final-Recipient', 'Final-Recipient: rfc822; fulano@x.com.br'],
    ['Your message to', 'Your message to fulano@x.com.br has been blocked.'],
    ['Sua mensagem para', 'Sua mensagem para *fulano@x.com.br* não foi entregue.'],
    ["wasn't delivered to", "Your message wasn't delivered to fulano@x.com.br because the address couldn't be found."],
  ])('o teto não perde o destinatário (%s)', (_nome, text) => {
    expect(detectBounce({ from: DAEMON, subject: 'Undeliverable', text })?.recipients).toEqual(['fulano@x.com.br']);
  });

  it('o teto não perde o destinatário de "<endereço> has been blocked"', () => {
    const r = detectBounce({ from: DAEMON, subject: 'Undeliverable', text: 'fulano.de.tal@exemplo.com.br has been blocked by policy' });
    expect(r?.recipients).toEqual(['fulano.de.tal@exemplo.com.br']);
  });
});
