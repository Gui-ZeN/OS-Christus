import { describe, it, expect } from 'vitest';
import {
  parseNewTicketSubject,
  parseNewTicketSubjectCandidates,
  parseTicketId,
  isLikelyThreadReply,
  stripReplyForwardPrefixes,
  motivoParaNaoUsarSedeSolta,
  respondeAoServ3,
  citaACaixaDoSistema,
} from '../../api/_lib/inboundSubject.js';
import { avaliarChuva, montarEmail, sinalSimulado } from '../../api/_lib/rainAlert.js';

describe('parseNewTicketSubject', () => {
  it('extrai [SEDE] no início, com e sem separador', () => {
    expect(parseNewTicketSubject('[PE] Vazamento')).toEqual({ siteCode: 'PE', subject: 'Vazamento' });
    expect(parseNewTicketSubject('[PE] - Vazamento')).toEqual({ siteCode: 'PE', subject: 'Vazamento' });
    expect(parseNewTicketSubject('[SUL 2] Conserto de azulejo')).toEqual({ siteCode: 'SUL 2', subject: 'Conserto de azulejo' });
  });

  it('remove prefixos Re:/Fwd: antes do colchete', () => {
    expect(parseNewTicketSubject('Re: [PE] problema')?.siteCode).toBe('PE');
    expect(parseNewTicketSubject('Fwd: [DT2] porta')?.siteCode).toBe('DT2');
  });

  it('remove o rótulo "Título:/Assunto:" antes do [SEDE] (fix do inbound)', () => {
    expect(parseNewTicketSubject('Título: [BS] TAMPAS DA CAIXA')?.siteCode).toBe('BS');
    expect(parseNewTicketSubject('Titulo: [PE] vazamento')?.siteCode).toBe('PE');
    expect(parseNewTicketSubject('Assunto: [DT2] porta')?.siteCode).toBe('DT2');
  });

  it('lida com Re: e Título: em qualquer ordem', () => {
    expect(parseNewTicketSubject('Re: Título: [BS] x')?.siteCode).toBe('BS');
    expect(parseNewTicketSubject('Título: Re: [ALD] x')?.siteCode).toBe('ALD');
  });

  it('preserva o traço interno do assunto', () => {
    expect(parseNewTicketSubject('[PE] texto - com traço')).toEqual({ siteCode: 'PE', subject: 'texto - com traço' });
  });

  it('retorna null quando não há colchete', () => {
    expect(parseNewTicketSubject('Reforma do parquinho.')).toBeNull();
    expect(parseNewTicketSubject('Assunto importante sobre goteira')).toBeNull();
    expect(parseNewTicketSubject('')).toBeNull();
    expect(parseNewTicketSubject(null as unknown as string)).toBeNull();
  });
});

describe('parseNewTicketSubjectCandidates', () => {
  it('primeiro candidato é o do início — o gabarito continua ganhando', () => {
    const c = parseNewTicketSubjectCandidates('[PE] Vazamento no [Bloco A]');
    expect(c[0]).toEqual({ siteCode: 'PE', subject: 'Vazamento no [Bloco A]' });
  });

  // Caso real, 07/08/2026: descartado com "assunto sem [SEDE] reconhecida".
  it('acha a sede no FIM do assunto', () => {
    expect(parseNewTicketSubjectCandidates('SOLICITAÇÃO DE COMPRA [BS]')).toEqual([
      { siteCode: 'BS', subject: 'SOLICITAÇÃO DE COMPRA' },
    ]);
    expect(parseNewTicketSubjectCandidates('Re: SOLICITAÇÃO DE COMPRA [BS]')).toEqual([
      { siteCode: 'BS', subject: 'SOLICITAÇÃO DE COMPRA' },
    ]);
  });

  it('acha a sede no MEIO e costura o resto do assunto', () => {
    expect(parseNewTicketSubjectCandidates('Goteira (ALD) telhado do bloco 2')).toEqual([
      { siteCode: 'ALD', subject: 'Goteira telhado do bloco 2' },
    ]);
  });

  it('devolve TODOS os grupos — quem tem o catálogo decide qual é sede', () => {
    const codes = parseNewTicketSubjectCandidates('[GitHub] alerta na sede [PE]').map(c => c.siteCode);
    expect(codes).toEqual(['GitHub', 'PE']);
  });

  it('sem colchete nenhum, não há candidato', () => {
    expect(parseNewTicketSubjectCandidates('Reforma do parquinho.')).toEqual([]);
    expect(parseNewTicketSubjectCandidates('')).toEqual([]);
  });

  it('colchete vazio ou sem sobra de assunto não vira candidato', () => {
    expect(parseNewTicketSubjectCandidates('[PE]')).toEqual([]);
    expect(parseNewTicketSubjectCandidates('[] Vazamento')).toEqual([]);
  });
});

describe('parseTicketId', () => {
  it('extrai OS-#### (>=3 dígitos), case-insensitive', () => {
    expect(parseTicketId('Re: assunto - OS-000123')).toBe('OS-000123');
    expect(parseTicketId('os-045 minúsculo')).toBe('OS-045');
  });
  it('ignora IDs curtos e ausência', () => {
    expect(parseTicketId('OS-45')).toBeNull(); // 2 dígitos
    expect(parseTicketId('sem id aqui')).toBeNull();
    expect(parseTicketId('')).toBeNull();
  });
});

describe('isLikelyThreadReply', () => {
  it('detecta prefixo de resposta/encaminhamento', () => {
    expect(isLikelyThreadReply({ subject: 'Re: [PE] x' })).toBe(true);
    expect(isLikelyThreadReply({ subject: 'RES: algo' })).toBe(true);
    expect(isLikelyThreadReply({ subject: 'Fwd: algo' })).toBe(true);
  });
  it('detecta headers de thread', () => {
    expect(isLikelyThreadReply({ subject: '[PE] x', inReplyTo: '<abc@mail>' })).toBe(true);
    expect(isLikelyThreadReply({ subject: '[PE] x', references: ['<a@m>'] })).toBe(true);
    expect(isLikelyThreadReply({ subject: '[PE] x', references: '<a@m> <b@m>' })).toBe(true);
  });
  it('assunto novo, sem headers, não é resposta', () => {
    expect(isLikelyThreadReply({ subject: '[PE] Vazamento novo' })).toBe(false);
    expect(isLikelyThreadReply({ subject: '[PE] x', references: [] })).toBe(false);
  });
});

describe('stripReplyForwardPrefixes', () => {
  it('remove prefixos repetidos e aninhados', () => {
    expect(stripReplyForwardPrefixes('Re: Re: Fwd: assunto')).toBe('assunto');
    expect(stripReplyForwardPrefixes('assunto normal')).toBe('assunto normal');
  });
});


// A sede achada SOLTA no assunto só vale para e-mail novo, de gente, sem colchete.
// Casos de ataque A16–A19 e A26 do seguranca (revisão de desenho, 04/12).
describe('motivoParaNaoUsarSedeSolta', () => {
  const de = 'Fulana <fulana@test.local>';
  it.each([
    // A16 (resposta a e-mail do Serv3) não é decidida aqui: o Message-Id que o Gmail
    // entrega não é o nosso. Quem barra é a consulta à conversa, em mail.js — ver
    // tests/integration/sede-solta-no-assunto.mjs.
    ['A18 X-Autoreply', { subject: 'Resposta automática: Fora do escritório - Aldeota', from: de, autoReply: 'yes' }, 'maquina'],
    ['A18 X-Auto-Response-Suppress', { subject: 'Fora do escritório - Aldeota', from: de, autoResponseSuppress: 'All' }, 'maquina'],
    ['A19 List-Unsubscribe', { subject: 'Promoção Aldeota', from: de, listUnsubscribe: '<mailto:sair@lista>' }, 'maquina'],
    ['A19 List-Id', { subject: 'Promoção Aldeota', from: de, listId: '<lista.exemplo>' }, 'maquina'],
    ['Precedence bulk', { subject: 'Promoção Aldeota', from: de, precedence: 'bulk' }, 'maquina'],
    ['Auto-Submitted', { subject: 'Aldeota', from: de, autoSubmitted: 'auto-generated' }, 'maquina'],
    ['noreply', { subject: 'Aldeota', from: 'Sistema <no-reply@exemplo.com>' }, 'maquina'],
    ['no_reply', { subject: 'Aldeota', from: 'Sistema <no_reply@exemplo.com>' }, 'maquina'],
    ['do.not.reply', { subject: 'Aldeota', from: 'Sistema <do.not.reply@exemplo.com>' }, 'maquina'],
    ['mailer-daemon', { subject: 'Aldeota', from: 'MAILER-DAEMON@exemplo.com' }, 'maquina'],
    ['A26 colchete que não é sede', { subject: '[GitHub] Aldeota build failed', from: de }, 'colchete-que-nao-e-sede'],
    ['A26 parêntese', { subject: 'Vazamento (urgente) Aldeota', from: de }, 'colchete-que-nao-e-sede'],
  ])('%s → %s', (_caso, mensagem, esperado) => {
    expect(motivoParaNaoUsarSedeSolta(mensagem)).toBe(esperado);
  });

  it.each([
    ['e-mail novo de gente', { subject: 'Vazamento Aldeota', from: de }],
    // Resposta e encaminhamento ENTRE PESSOAS passam: na medição de 04/12, 43 de 43.
    ['resposta entre pessoas', { subject: 'Re: TELHADO PERCURSO', from: de, inReplyTo: '<CAabc@mail.gmail.com>' }],
    ['A17 RES: sem cabeçalho', { subject: 'RES: lâmpada Aldeota', from: de }],
    ['A17 ENC:', { subject: 'ENC: Orçamento portão Aldeota', from: de }],
    ['parece nosso, mas não é o formato', { subject: 'Re: Aldeota', from: de, inReplyTo: '<os-qualquer@outro.com>' }],
    ['Auto-Submitted: no', { subject: 'Vazamento Aldeota', from: de, autoSubmitted: 'no' }],
    ['Título: na frente', { subject: 'Título: Vazamento Aldeota', from: de }],
    ['remetente que só contém reply', { subject: 'Vazamento Aldeota', from: 'replyana@test.local' }],
  ])('%s → pode usar', (_caso, mensagem) => {
    expect(motivoParaNaoUsarSedeSolta(mensagem)).toBeNull();
  });
});

// O rodapé (seguranca, R1-b) e o CONTRATO com o aviso de chuva: se o rodapé mudar sem
// mudar `respondeAoServ3`, a trava morre em silêncio — e estes testes ficam vermelhos.
// A conversa com mensagem enviada pela caixa é barrada em mail.js (integração).
describe('respondeAoServ3', () => {
  const de = 'Fulana <fulana@test.local>';
  it.each([
    ['ENC do aviso de chuva, sem cabeçalho, com o rodapé no corpo',
      { subject: 'ENC: Começou a chover na sede DL — verificar pontos de goteira', from: de,
        text: 'Pessoal, vejam.\n\n---------- Forwarded message ---------\nAviso automático do Serv3. Fontes: CEMADEN e aviationweather.gov (NOAA).' }],
    ['Re: sem In-Reply-To nem References, rodapé citado',
      { subject: 'Re: Começou a chover na sede DL', from: de, text: 'Ciente.\n\n> Aviso automático do Serv3. Fontes: CEMADEN' }],
    ['rodapé de OS no HTML', { subject: 'Re: Aldeota', from: de, html: '<p>Acompanhar OS <https://serv3.exemplo/?tracking=x></p>' }],
  ])('%s → é do Serv3', (_caso, mensagem) => {
    expect(respondeAoServ3(mensagem)).toBe(true);
    expect(motivoParaNaoUsarSedeSolta(mensagem)).toBe('resposta-ao-serv3');
  });

  // ⚠️ O Gmail API troca o Message-Id `<os-…>` pelo dele (R1-a, "Mostrar original" em
  // 04/12/2026). Confiar no cabeçalho era trava que nunca disparava em produção.
  it('o Message-Id não é sinal: o Gmail o troca, e nada aqui depende dele', () => {
    expect(respondeAoServ3({ inReplyTo: '<os-msg-1733330000000-9f3a1c@christus.com.br>' })).toBe(false);
  });

  it('contrato: o e-mail do aviso de chuva leva o rodapé que a trava reconhece', () => {
    const sinal = sinalSimulado(avaliarChuva({ lista: [], metar: null, now: new Date() }), 'chovendo');
    const aviso = montarEmail(sinal, '04/12/2026 10:00', 'ALD');
    expect(respondeAoServ3({ text: aviso.text })).toBe(true);
    expect(respondeAoServ3({ html: aviso.html })).toBe(true);
  });

  it('conversa entre pessoas, sem nada do Serv3, não é', () => {
    expect(respondeAoServ3({ inReplyTo: '<CAabc@mail.gmail.com>', text: 'Re: telhado. O pessoal da manutenção passa amanhã.' })).toBe(false);
  });
});

// E1-a (seguranca, 07/12): o e-mail do Serv3 SEM rodapé (checagem de visita, revisão
// semanal) encaminhado ou respondido numa conversa NOVA — a consulta à conversa do Gmail
// não vê o envio, mas o cabeçalho citado entrega.
describe('citaACaixaDoSistema', () => {
  const CAIXAS = ['serv3@exemplo.com.br', 'equipe.manutencao@exemplo.com'];
  it.each([
    ['encaminhamento do Gmail', { text: 'Vejam.\n\n---------- Forwarded message ---------\nFrom: SERV3 <serv3@exemplo.com.br>\nSubject: 3 visitas sem confirmação na Dom Luís' }],
    ['encaminhamento do Outlook', { text: 'De: SERV3 <serv3@exemplo.com.br>\nEnviado: quarta\nAssunto: 3 visitas' }],
    ['resposta citando, com o "escreveu:" quebrado na linha de baixo', { text: 'ok, vou ver\n\nEm qua., 3 de dez. de 2026 às 10:00, SERV3 <serv3@exemplo.com.br>\nescreveu:\n> 3 visitas' }],
    ['só no HTML', { text: '', html: '<p><b>De:</b> SERV3 &lt;serv3@exemplo.com.br&gt;<br><b>Assunto:</b> 3 visitas</p>' }],
    ['e-mail citado da caixa da equipe (Reply-To)', { text: 'From: Manutenção <equipe.manutencao@exemplo.com>\nSubject: Telhado' }],
  ])('%s → cita a caixa do sistema', (_nome, message) => {
    expect(citaACaixaDoSistema(message, CAIXAS)).toBe(true);
    expect(motivoParaNaoUsarSedeSolta({ subject: 'Fwd: 3 visitas sem confirmação na Dom Luís', from: 'Fulana <f@test.local>', ...message },
      { enderecosDoSistema: CAIXAS })).toBe('resposta-ao-serv3');
  });

  it.each([
    ['o endereço só mencionado no texto', { text: 'Mandem as fotos para serv3@exemplo.com.br, por favor.' }],
    ['encaminhamento entre pessoas', { text: '---------- Forwarded message ---------\nFrom: Maria <maria@forn.local>\nSubject: Portão' }],
    ['sem endereços configurados', { text: 'From: SERV3 <serv3@exemplo.com.br>' }, []],
  ])('%s → não', (_nome, message, caixas = CAIXAS) => {
    expect(citaACaixaDoSistema(message, caixas)).toBe(false);
  });

  // Residual do E1-a (seguranca, 07/12): o Outlook mostra remetente conhecido só pelo nome.
  it.each([
    ['Outlook só com o nome', { text: 'Veja.\n\nDe: SERV3\nEnviado: quarta\nAssunto: 3 visitas' }],
    ['Outlook só-HTML só com o nome', { text: '', html: '<p><b>De:</b> SERV3<br><b>Enviado:</b> quarta</p>' }],
    ['rótulo "Remetente:"', { text: 'Remetente: "Serv3" <outra@exemplo.com>' }],
    ['rótulo "Enviado por:" com o endereço', { text: 'Enviado por: serv3@exemplo.com.br' }],
  ])('%s → cita o sistema', (_nome, message) => {
    expect(citaACaixaDoSistema(message, CAIXAS, ['Serv3'])).toBe(true);
  });

  it.each([
    ['nome que só começa igual', { text: 'De: Serv3000 Ltda <vendas@serv3000.exemplo>' }],
    ['o nome citado no texto, sem rótulo', { text: 'O Serv3 mandou o aviso ontem.' }],
    ['outra pessoa', { text: 'De: Maria Terceira\nEnviado: quarta' }],
  ])('%s → não', (_nome, message) => {
    expect(citaACaixaDoSistema(message, CAIXAS, ['Serv3'])).toBe(false);
  });
});
