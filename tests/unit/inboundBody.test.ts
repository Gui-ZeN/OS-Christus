import { describe, expect, it } from 'vitest';
import { motivoParaNaoUsarSedeSolta } from '../../api/_lib/inboundSubject.js';
import {
  displayNameFromEmail,
  dropContactNoiseLines,
  ehEncaminhamento,
  extractForwardedMessageBody,
  extractInboundMessageBody,
  hasWaterIssueSignal,
  stripHtml,
  stripLeadingForwardHeader,
  stripQuotedReply,
  stripSignature,
  stripSystemEcho,
  tidyInboundText,
} from '../../api/_lib/inboundBody.js';

describe('stripQuotedReply', () => {
  it('corta o histórico citado e mantém só a resposta nova', () => {
    const email = [
      'Bom dia, pode seguir com o orçamento.',
      '',
      'Em 12 de março de 2026, Fulano <fulano@exemplo.com.br> escreveu:',
      '> Segue a cotação em anexo',
      '> Aguardo retorno',
    ].join('\n');
    expect(stripQuotedReply(email)).toBe('Bom dia, pode seguir com o orçamento.');
  });

  it('reconhece o marcador em inglês e o do Outlook', () => {
    expect(stripQuotedReply('Ok\n\nOn Mar 12, 2026, John wrote:\n> antigo')).toBe('Ok');
    expect(stripQuotedReply('Ok\n\n-----Original Message-----\nDe: alguem')).toBe('Ok');
  });

  it('corta a citação inline (quando o cliente não quebra a linha)', () => {
    const inline = 'Autorizado. Em 12/03 Fulano <f@exemplo.com.br> escreveu: coisa antiga';
    expect(stripQuotedReply(inline)).toBe('Autorizado.');
  });

  // Guard `match.index > 0`: se o marcador abre a mensagem, cortar deixaria a OS
  // sem texto nenhum. Preferimos devolver sujo a devolver vazio.
  it('não corta quando o marcador abre a mensagem (evita esvaziar a OS)', () => {
    expect(stripQuotedReply('Em 12/03 Fulano escreveu:\n> só citação')).toBe(
      'Em 12/03 Fulano escreveu:'
    );
  });

  it('remove linhas citadas soltas mesmo sem marcador', () => {
    expect(stripQuotedReply('resposta\n> citado\nfim')).toBe('resposta\nfim');
  });

  // 204 das 824 mensagens recebidas até 25/08/2026 chegaram com o cabeçalho da
  // citação partido pela quebra de linha do text/plain. Nenhum marcador casava, a
  // corrente inteira entrava no corpo, e o mesmo texto aparecia duas vezes ao ler
  // a OS — foi o que apareceu na OS-0344.
  it('corta mesmo com o cabeçalho partido no meio do endereço', () => {
    const email = [
      'Elias,',
      'Qual o fluxo de solicitação de câmeras?',
      '',
      'Em ter., 28 de jul. de 2026 às 12:31, Sonia Maria Modelo <',
      'equipe01.pq@px.example> escreveu:',
      'Murilo e Pedro, boa tarde',
    ].join('\n');
    expect(stripQuotedReply(email)).toBe('Elias,\nQual o fluxo de solicitação de câmeras?');
  });

  it('corta com o cabeçalho partido logo antes do "escreveu:"', () => {
    const email = [
      'Ciente.',
      '',
      'Em ter., 28 de abr. de 2026 às 23:48, Lívia Invenção <equipe04.su@px.example>',
      'escreveu:',
      'texto antigo',
    ].join('\n');
    expect(stripQuotedReply(email)).toBe('Ciente.');
  });

  it('NÃO corta frase legítima que começa com data e hora', () => {
    const email = 'Em 24 de ago. de 2026 às 17:50, faremos a visita ao local.\nConfirmado.';
    expect(stripQuotedReply(email)).toBe(email);
  });

  // O extrator de encaminhamento devolve tudo que vem depois do marcador SEM
  // cortar citação — correto quando a conversa encaminhada É o chamado. Só que
  // ele reivindicava também resposta comum com um encaminhamento velho no fundo
  // da corrente, e aí a corrente inteira colava no corpo da OS: 39 das 827
  // mensagens recebidas até 25/08/2026 (caso da OS-0344).
  it('resposta com encaminhamento VELHO no fundo da corrente é cortada como resposta', () => {
    const email = [
      'Elias,',
      'Ciente. Vou verificar com a equipe.',
      '',
      'Em ter., 25 de ago. de 2026 às 12:47, Elias Modelo <e@px.example> escreveu:',
      '> Murilo, bom dia!',
      '>>>> ---------- Forwarded message ---------',
      '>>>> De: Mauro Modelo <m@gmail.com>',
      '>>>> Subject: Re: Solicitação de Câmeras',
      '>>>> Prezado, dando continuidade...',
    ].join('\n');
    const limpo = extractInboundMessageBody(email, '');
    // Sem a vírgula: o acabamento tira pontuação de linha que é só vocativo.
    expect(limpo).toBe('Elias\nCiente. Vou verificar com a equipe.');
    expect(limpo).not.toContain('dando continuidade');
    expect(limpo).not.toContain('Murilo, bom dia');
  });
});

describe('stripSignature', () => {
  it('corta a partir do marcador de despedida', () => {
    const email = ['Segue autorizado.', '', 'Atenciosamente,', 'Fulano de Tal', 'Gerente'].join('\n');
    expect(stripSignature(email)).toBe('Segue autorizado.');
  });

  it('corta no separador -- padrão de assinatura', () => {
    expect(stripSignature('conteúdo\n\n--\nFulano')).toBe('conteúdo');
  });

  it('remove telefone, e-mail, endereço e imagem de assinatura em linhas soltas', () => {
    const email = [
      'Preciso de um eletricista.',
      'fulano@exemplo.com.br',
      '(85) 99999-8888',
      'Av. Santos Dumont, 1000',
      '[image: logo.png]',
    ].join('\n');
    expect(stripSignature(email)).toBe('Preciso de um eletricista.');
  });

  // Mesmo guard do stripQuotedReply: marcador na posição 0 não corta.
  it('não engole tudo quando a mensagem começa pela despedida', () => {
    expect(stripSignature('Atenciosamente,\nFulano')).toBe('Atenciosamente,\nFulano');
  });
});

describe('extractForwardedMessageBody', () => {
  it('devolve vazio quando não há encaminhamento', () => {
    expect(extractForwardedMessageBody('mensagem simples')).toBe('');
  });

  it('pula os cabeçalhos e devolve o corpo encaminhado junto do prefácio', () => {
    const email = [
      'Segue abaixo o chamado.',
      '',
      '---------- Mensagem encaminhada ----------',
      'De: Fulano <fulano@exemplo.com.br>',
      'Data: 12 de março de 2026',
      'Assunto: Ar condicionado',
      'Para: manutencao@exemplo.com.br',
      '',
      'O ar da sala 3 parou de gelar.',
    ].join('\n');
    expect(extractForwardedMessageBody(email)).toBe(
      'Segue abaixo o chamado.\n\nO ar da sala 3 parou de gelar.'
    );
  });

  it('aceita o marcador em inglês', () => {
    const email = ['---------- Forwarded message ----------', 'From: a@b.com', '', 'corpo real'].join(
      '\n'
    );
    expect(extractForwardedMessageBody(email)).toBe('corpo real');
  });
});

describe('extractInboundMessageBody', () => {
  it('prefere o texto puro, já limpo de citação e assinatura', () => {
    const texto = 'Lâmpada queimada na recepção.\n\nAtenciosamente,\nFulano';
    expect(extractInboundMessageBody(texto, '<p>ignorado</p>')).toBe('Lâmpada queimada na recepção.');
  });

  it('cai para o HTML quando não veio texto puro', () => {
    expect(extractInboundMessageBody('', '<p>Vazamento no <b>banheiro</b></p>')).toBe(
      'Vazamento no banheiro'
    );
  });

  it('o corpo encaminhado vence a citação (chamado repassado não vira vazio)', () => {
    const email = [
      '---------- Mensagem encaminhada ----------',
      'De: Fulano <f@exemplo.com.br>',
      '',
      'Torneira pingando no refeitório.',
    ].join('\n');
    expect(extractInboundMessageBody(email, '')).toBe('Torneira pingando no refeitório.');
  });

  it('sem conteúdo aproveitável devolve vazio', () => {
    expect(extractInboundMessageBody('', '')).toBe('');
  });
});

describe('stripHtml', () => {
  it('descarta script e style junto com as tags', () => {
    expect(stripHtml('<style>p{color:red}</style><p>oi</p><script>alert(1)</script>')).toBe('oi');
  });
});

describe('displayNameFromEmail', () => {
  it('usa o nome antes do endereço', () => {
    expect(displayNameFromEmail('"Fulano de Tal" <fulano@exemplo.com.br>')).toBe('Fulano de Tal');
    expect(displayNameFromEmail('Fulano de Tal <fulano@exemplo.com.br>')).toBe('Fulano de Tal');
  });

  it('sem nome, monta a partir do endereço', () => {
    expect(displayNameFromEmail('<joao.silva@exemplo.com.br>')).toBe('Joao Silva');
    expect(displayNameFromEmail('maria_souza@exemplo.com.br')).toBe('Maria Souza');
  });

  it('cai no rótulo genérico quando não dá para identificar', () => {
    expect(displayNameFromEmail('')).toBe('Solicitante por e-mail');
  });
});

describe('hasWaterIssueSignal', () => {
  it('detecta goteira/infiltração independente de acento e caixa', () => {
    expect(hasWaterIssueSignal('Tem uma INFILTRAÇÃO na parede')).toBe(true);
    expect(hasWaterIssueSignal('goteira no teto')).toBe(true);
  });

  it('não dispara em texto sem relação', () => {
    expect(hasWaterIssueSignal('trocar lâmpada')).toBe(false);
    expect(hasWaterIssueSignal('')).toBe(false);
  });
});

describe('e-mail encaminhado do mundo real (OS-0268)', () => {
  // Caso reportado: o corpo da OS trazia o cabeçalho do encaminhamento, a
  // assinatura e o e-mail AUTOMÁTICO do próprio Serv3 achatado em texto.
  const emailReal = [
    'Para: PSC;',
    'caixa1@exemplo.edu.br , Fulana de Tal <caixa2@exemplo.com.br>,',
    'Beltrano Souza <caixa3@exemplo.com.br>, Sicrano Costa <caixa4@exemplo.com.br>',
    '',
    'Pedro, boa tarde!',
    '',
    'Você consegue me ajudar com essa demanda, por favor?',
    '',
    'A botoeira utilizada para liberação da saída do setor de imagem, não está funcionando. Tme já tentou verificar e não identificou o problema.',
    '',
    'Abs;',
    '',
    'Serv3',
    'Recebimento',
    'OS-0268 registrada',
    'Ticket',
    'OS-0268',
    'Mensagem',
    'Olá Joana,',
    'Recebemos sua solicitação e ela já entrou na fila de triagem.',
    'Sede: ALD',
    'Acompanhar OS <https://serv3.vercel.app/?tracking=trk_0000000000000000>',
    'Link completo: https://serv3.vercel.app/?tracking=trk_0000000000000000',
    'Este é um comunicado automático do sistema Serv3.',
  ].join('\n');

  const limpo = extractInboundMessageBody(emailReal, '');

  it('mantém as três linhas que a pessoa realmente escreveu', () => {
    expect(limpo).toBe(
      [
        'Pedro, boa tarde!',
        '',
        'Você consegue me ajudar com essa demanda, por favor?',
        '',
        'A botoeira utilizada para liberação da saída do setor de imagem, não está funcionando. Tme já tentou verificar e não identificou o problema.',
      ].join('\n')
    );
  });

  it('não vaza endereço de e-mail de ninguém', () => {
    expect(limpo).not.toMatch(/@/);
  });

  it('não traz de volta o e-mail automático do próprio Serv3', () => {
    expect(limpo).not.toContain('comunicado automático');
    expect(limpo).not.toContain('fila de triagem');
    expect(limpo).not.toContain('tracking=');
  });
});

describe('conversa encaminhada do mundo real (OS-0289 — "Tapumes salas de aula")', () => {
  // Caso reportado: a OS nasceu com QUATRO linhas de protocolo ("Bom dia, Serv3 em
  // cópia") e perdeu a conversa inteira — o problema, as fotos e seis meses de
  // decisões. Dois defeitos empilhados:
  //   1. o Gmail escreve "Forwarded Conversation" ao encaminhar uma THREAD, e só
  //      "forwarded message" era reconhecido;
  //   2. o bloco vem DENTRO da citação (prefixo ">"), então caía no filtro de
  //      citação junto com o resto.
  const emailReal = [
    'Bom dia,',
    '',
    'Serv3 em cópia.',
    '',
    'Atenciosamente,',
    '',
    'Em seg., 8 de jun. de 2026 às 15:53, Renato Modelo <',
    'oper02@exemplo.com.br> escreveu:',
    '',
    '> Beltrano em cópia.',
    '>',
    '> ---------- Forwarded Conversation',
    '> Subject: Re: [BS] Tapumes salas de aula',
    '> ------------------------',
    '>',
    '> De: Flavio Nunes <oper07@exemplo.com.br>',
    '> Date: qua., 4 de fev. de 2026 às 14:49',
    '>',
    '> Pedro, há algum projeto para ca?',
    '>',
    '> Em qua., 14 de jan. de 2026 às 15:06, Marina Gomes escreveu:',
    '>> Estamos com vários tapumes nas salas de aula estragados (os mesmo estão',
    '>> de desfazendo) podemos realizar a troca?',
  ].join('\n');

  const limpo = extractInboundMessageBody(emailReal, '');

  it('preserva o pedido original, que é a razão de a OS existir', () => {
    expect(limpo).toContain('tapumes nas salas de aula estragados');
    expect(limpo).toContain('podemos realizar a troca?');
  });

  it('preserva o histórico de decisão dentro da thread', () => {
    expect(limpo).toContain('há algum projeto para ca?');
  });

  it('mantém a atribuição de quem falou', () => {
    expect(limpo).toContain('Flavio Nunes');
    expect(limpo).toContain('Marina Gomes');
  });

  it('não vaza endereço de e-mail de ninguém', () => {
    expect(limpo).not.toMatch(/@/);
  });

  it('não vaza a lista de destinatários quebrada em várias linhas', () => {
    // Regressão de produção: o Gmail quebra a lista em linhas SEM rótulo ("Para:"),
    // e a continuação escapava da redação — endereço de todo mundo entrava na OS.
    const comListaQuebrada = [
      '---------- Forwarded Conversation',
      'De: Flavio Nunes <oper07@exemplo.com.br>',
      'To: Beltrano Souza <beltrano@exemplo.com.br>, Renato Modelo <',
      'oper02@exemplo.com.br>, Fulano de Tal Longo Filho <caixa5@exemplo.com.br>',
      '',
      'Pedro, há algum projeto para ca?',
    ].join('\n');
    const saida = extractInboundMessageBody(comListaQuebrada, '');
    expect(saida).toContain('há algum projeto para ca?');
    expect(saida).not.toMatch(/@/);
    expect(saida).not.toContain('oper02');
  });

  it('não vaza endereço pelo PREFÁCIO (a metade de baixo do cabeçalho quebrado)', () => {
    // Regressão de produção: 60 das primeiras entradas reparadas vazaram endereço
    // por esta porta. O prefácio passava só por citação/assinatura, sem redação —
    // e sem despedida para cortar, a linha "…@exemplo.com.br> escreveu:" sobrevivia.
    const semDespedida = [
      'Bom dia,',
      '',
      'Em seg., 8 de jun. de 2026 às 15:53, Renato Modelo <',
      'oper02@exemplo.com.br> escreveu:',
      '',
      '> ---------- Forwarded Conversation',
      '> Subject: Tapumes',
      '>',
      '> Porta emperrada na sala 12.',
    ].join('\n');
    const saida = extractInboundMessageBody(semDespedida, '');
    expect(saida).toContain('Porta emperrada na sala 12.');
    expect(saida).not.toMatch(/@/);
    expect(saida).not.toContain('oper02');
  });

  it('não sobra marca de citação', () => {
    expect(limpo).not.toMatch(/^\s*>/m);
  });

  it('o comportamento antigo (só a citação) devolveria quase nada', () => {
    // Guarda contra regressão: era ISTO que ia para a OS antes do conserto.
    expect(stripQuotedReply(emailReal)).not.toContain('tapumes');
    expect(limpo.length).toBeGreaterThan(stripQuotedReply(emailReal).length);
  });
});

describe('endereço nunca entra na OS — nem sem encaminhamento', () => {
  it('redige a citação inline de um e-mail comum (sem marcador de encaminhamento)', () => {
    // Este caminho nunca redigia nada: 17 entradas em produção seguiam com
    // endereço depois do primeiro mutirão de reparo por causa dele.
    const email = [
      'Pode seguir com o orçamento.',
      '',
      'Em 12 de março de 2026, Fulano <fulano@exemplo.com.br>',
      'escreveu:',
    ].join('\n');
    const saida = extractInboundMessageBody(email, '');
    expect(saida).toContain('Pode seguir com o orçamento.');
    expect(saida).not.toMatch(/@/);
  });
});

describe('tidyInboundText — acabamento final', () => {
  it('tira o asterisco do negrito achatado pelo Gmail', () => {
    expect(tidyInboundText('*Flavio Invenção Nunes*\nCoordenador *| *Infraestrutura')).toBe(
      'Flavio Invenção Nunes\nCoordenador | Infraestrutura'
    );
  });

  it('preserva marcador de lista no início da linha', () => {
    expect(tidyInboundText('* trocar o tapume\n* pintar a parede')).toBe(
      '* trocar o tapume\n* pintar a parede'
    );
  });

  it('tira o marcador de imagem inline (o anexo real já vem separado)', () => {
    const saida = tidyInboundText('Segue abaixo\n[image: WhatsApp Image 2026-01-14.jpeg]\nAtt');
    expect(saida).not.toContain('[image:');
    expect(saida).toContain('Segue abaixo');
    expect(saida).toContain('Att');
  });

  it('junta o cabeçalho de citação quebrado em duas linhas', () => {
    expect(tidyInboundText('Em qua., 14 de jan., Marina Gomes\nescreveu:')).toBe(
      'Em qua., 14 de jan., Marina Gomes escreveu:'
    );
  });

  it('não deixa três linhas em branco seguidas', () => {
    expect(tidyInboundText('um\n\n\n\ndois')).toBe('um\n\ndois');
  });
});

describe('extractForwardedMessageBody — variações do marcador', () => {
  const corpo = (marcador: string) =>
    [marcador, 'De: Fulano <f@exemplo.com.br>', '', 'Porta emperrada na sala 12.'].join('\n');

  it.each([
    '---------- Forwarded message ----------',
    '---------- Forwarded Conversation',
    '---------- Mensagem encaminhada ----------',
    'Conversa encaminhada',
  ])('reconhece %s', marcador => {
    expect(extractForwardedMessageBody(corpo(marcador))).toContain('Porta emperrada na sala 12.');
  });

  it('reconhece o marcador mesmo citado com ">"', () => {
    const citado = corpo('---------- Forwarded Conversation')
      .split('\n')
      .map(linha => `> ${linha}`)
      .join('\n');
    expect(extractForwardedMessageBody(citado)).toContain('Porta emperrada na sala 12.');
  });
});

describe('dropContactNoiseLines', () => {
  it('tira contato solto sem cortar na despedida (o encaminhado depende disso)', () => {
    const texto = ['Atenciosamente,', 'Fernando', 'fernando@exemplo.com.br', '(85) 9000-0000', 'Segue o pedido.'].join('\n');
    const saida = dropContactNoiseLines(texto);
    expect(saida).toContain('Segue o pedido.');
    expect(saida).toContain('Atenciosamente,');
    expect(saida).not.toMatch(/@/);
    expect(saida).not.toContain('9000');
  });

  it('pega o telefone mesmo com o negrito do Gmail achatado em asterisco', () => {
    // Visto em produção na OS-0289: `*(85) 9 9000-0000*` escapava do filtro.
    const saida = dropContactNoiseLines(['*(85) 9 9000-0000*', 'Trocar o tapume.'].join('\n'));
    expect(saida).toContain('Trocar o tapume.');
    expect(saida).not.toContain('9000');
  });

  it('não confunde número de OS nem valor com telefone', () => {
    const saida = dropContactNoiseLines(['OS-0289', 'R$ 1.250,00', 'Sala 12'].join('\n'));
    expect(saida).toContain('OS-0289');
    expect(saida).toContain('R$ 1.250,00');
    expect(saida).toContain('Sala 12');
  });
});

describe('stripSignature — despedidas com ; e :', () => {
  it('corta "Abs;" (era o caso da OS-0268)', () => {
    expect(stripSignature('conteúdo\n\nAbs;\nJosy')).toBe('conteúdo');
  });

  it('corta as demais variantes de pontuação', () => {
    for (const despedida of ['Abs;', 'Abs:', 'Atenciosamente:', 'Cordialmente;', 'Abraços,', 'Obrigada!']) {
      expect(stripSignature(`texto útil\n\n${despedida}\nFulano`)).toBe('texto útil');
    }
  });

  it('não corta quando a palavra faz parte de uma frase', () => {
    const frase = 'Preciso de abraços de verdade nesse setor';
    expect(stripSignature(frase)).toBe(frase);
  });
});

describe('stripLeadingForwardHeader', () => {
  it('remove o cabeçalho e a lista de destinatários quebrada em linhas', () => {
    const texto = [
      'Para: PSC;',
      'a@x.com , Fulano <b@x.com>,',
      'Beltrano <c@x.com>',
      '',
      'Conteúdo real aqui.',
    ].join('\n');
    expect(stripLeadingForwardHeader(texto)).toBe('Conteúdo real aqui.');
  });

  it('não toca em e-mail citado no MEIO do texto', () => {
    const texto = 'Favor contatar Fulano <fulano@exemplo.com.br> sobre o reparo.';
    expect(stripLeadingForwardHeader(texto)).toBe(texto);
  });

  it('sem cabeçalho, devolve o texto intacto', () => {
    expect(stripLeadingForwardHeader('Só o conteúdo.')).toBe('Só o conteúdo.');
  });
});

describe('stripSystemEcho', () => {
  it('corta a partir do rodapé do próprio sistema', () => {
    const texto = 'Minha dúvida.\n\nEste é um comunicado automático do sistema Serv3.';
    expect(stripSystemEcho(texto)).toBe('Minha dúvida.');
  });

  it('corta também pelo link de acompanhamento', () => {
    const texto = 'Minha dúvida.\n\nLink completo: https://serv3.vercel.app/?tracking=abc';
    expect(stripSystemEcho(texto)).toBe('Minha dúvida.');
  });

  it('mensagem que é SÓ o eco não vira vazia', () => {
    const texto = 'Este é um comunicado automático do sistema Serv3.';
    expect(stripSystemEcho(texto)).toBe(texto);
  });
});

// ⚠️ O corpo de um encaminhamento é só da equipe (dono, 04/12/2026): a página de
// acompanhamento é um link que se repassa, e o encaminhamento é a conversa de outros.
describe('ehEncaminhamento', () => {
  const MARCADOR = ['Segue para providência.', '', '---------- Forwarded message ---------',
    'De: Fulana <f@exemplo.com.br>', '', 'O valor aprovado pela direção é R$ 3.500,00.'].join('\n');

  it.each([
    'ENC: Portão emperrado',
    'Fwd: Portão emperrado',
    'FW: Portão emperrado',
    'enc : Portão emperrado',
    '[DL] ENC: Portão emperrado',
    '[DL] Título: Fwd: Portão emperrado',
    'Fwd: Re: Portão emperrado',
  ])('assunto %s é encaminhamento, mesmo sem marcador no corpo (Outlook)', subject => {
    expect(ehEncaminhamento({ subject, text: 'O portão não fecha.' })).toBe(true);
  });

  it('marcador do Gmail no corpo, com o assunto reescrito', () => {
    expect(ehEncaminhamento({ subject: 'Portão emperrado', text: MARCADOR })).toBe(true);
  });

  it('sem text/plain: marcador no HTML (achatado numa linha só)', () => {
    const html = '<div>Segue.</div><div>---------- Forwarded message ---------</div><div>De: a</div><div>corpo dos outros</div>';
    expect(ehEncaminhamento({ subject: 'Portão', text: '', html })).toBe(true);
  });

  it('resposta a quem encaminhou (marcador a um ">") também entrega a conversa', () => {
    const text = ['Ok, obrigado.', '', '> ---------- Forwarded message ---------', '> De: a', '> conversa dos outros'].join('\n');
    expect(ehEncaminhamento({ subject: 'Re: Portão', text })).toBe(true);
  });

  it.each([
    ['e-mail comum', { subject: 'Portão emperrado', text: 'O portão não fecha.' }],
    ['resposta comum', { subject: 'Re: Portão emperrado', text: 'Ainda não fecha.' }],
    ['resposta a um encaminhamento, sem a conversa no corpo', { subject: 'Re: Fwd: Portão', text: 'Já vou ver.' }],
    ['"enc" que não é prefixo', { subject: 'Encanamento: vazamento no bloco B', text: 'Vaza.' }],
    ['ENC no meio do assunto', { subject: '[DL] Portão ENC: urgente', text: 'x' }],
    ['marcador velho no fundo da corrente (OS-0344)', { subject: 'Re: Câmeras',
      text: ['Ciente.', '', '>>>> ---------- Forwarded message ---------', '>>>> De: a', '>>>> velho'].join('\n') }],
    ['mensagem vazia', {}],
  ])('%s não é encaminhamento', (_nome, message) => {
    expect(ehEncaminhamento(message)).toBe(false);
  });

  // Achado 3 do seguranca (04/12): assunto reescrito, sem ENC/Fw no começo.
  it('Outlook sem prefácio: corpo começa com o cabeçalho De:/Enviado:', () => {
    const text = ['De: Maria Terceira', 'Enviado: quarta-feira, 3 de dezembro de 2026 10:00', 'Para: Manutenção',
      'Assunto: Ar', '', 'Telefone da Maria 85 99999-0000, valor combinado R$ 900.'].join('\n');
    expect(ehEncaminhamento({ subject: 'Ar-condicionado sala 3', text })).toBe(true);
  });

  it('Outlook só-HTML com o cabeçalho no topo', () => {
    const html = '<p><b>De:</b> Maria Terceira</p><p><b>Enviado:</b> quarta</p><p>CPF 000.000.000-00</p>';
    expect(ehEncaminhamento({ subject: 'Ar-condicionado sala 3', text: '', html })).toBe(true);
  });

  it.each(['RV: Portão', 'TR: Portão', 'WG: Portão', 'ENC.: Portão', 'ENC： Portão', '[DL] RV: Portão'])(
    'prefixo de outra língua/teclado %s',
    subject => expect(ehEncaminhamento({ subject, text: 'x' })).toBe(true)
  );

  // E3-a (seguranca, 07/12): a conferência é no texto que VAI PARA A OS.
  it.each([
    ['Apple Mail em inglês', { text: ['Vejam abaixo.', '', 'Begin forwarded message:', '', 'From: Maria Terceira <maria@forn.local>',
      'Subject: Telhado', 'Date: 3 December 2026', '', 'Valor R$ 35.000, a diretora aprovou.'].join('\n') }],
    ['Gmail em alemão', { text: ['Siehe unten.', '', '---------- Weitergeleitete Nachricht ---------', 'Von: Maria <maria@forn.local>',
      'Betreff: Dach', '', 'Valor R$ 35.000, a diretora aprovou.'].join('\n') }],
    ['Outlook só-HTML com prefácio', { text: '', html: '<p>Segue abaixo.</p><hr><p><b>De:</b> Maria Terceira<br><b>Enviado:</b> quarta<br><b>Assunto:</b> Telhado</p><p>Valor R$ 35.000.</p>' }],
    ['resposta do Outlook só-HTML (a citação passa inteira)', { text: '', html: '<p>Ok, pode seguir.</p><hr><p><b>De:</b> Joao<br><b>Enviado:</b> quarta<br><b>Assunto:</b> Telhado</p><p>texto antigo</p>' }],
  ])('%s, com o assunto reescrito: é encaminhamento', (_nome, corpo) => {
    expect(ehEncaminhamento({ subject: 'Telhado bloco B', ...corpo })).toBe(true);
  });

  it('resposta do Outlook em texto: o extrator corta a citação, e o que fica é da pessoa', () => {
    const text = ['Ok, pode seguir.', '', '________________________________', 'De: Joao <j@x.local>', 'Enviado: quarta',
      'Para: Maria', 'Assunto: Telhado', '', 'texto antigo citado'].join('\n');
    expect(ehEncaminhamento({ subject: 'RE: Telhado', text })).toBe(false);
  });

  it('"De manhã… Assunto urgente:" sem os dois-pontos colados não é cabeçalho', () => {
    expect(ehEncaminhamento({ subject: 'Portão', text: 'Desde ontem o portão não fecha. De manhã piora. Assunto urgente: favor ver.' })).toBe(false);
  });

  // N1 (seguranca, 07/12): "Em"/"On" sem âncora e `.+?` sem teto eram quadráticos — 100 KB
  // de "Em Em Em…" levavam ~8 s no extrator, e o detector o roda de novo. Teto folgado
  // de propósito (medido ~0,2 s): a trava é contra voltar ao quadrático, não contra ruído.
  // N1-b: as outras famílias quadráticas do mesmo caminho (`<[^>]+>` sem fecho, e-mail sem
  // teto, `^\s*` multilinha). Antes da correção: "Em <" e as linhas em branco passavam de
  // 40 s; "a" × 100 K, 10 s; html de "<", 7 s no extrator e 3 s no motivo.
  const N = 100_000;
  const rep = (s: string) => s.repeat(Math.ceil(N / s.length)).slice(0, N);
  it.each([
    ['"Em "', { text: rep('Em ') }],
    ['"On "', { text: rep('On ') }],
    ['"Em <"', { text: rep('Em <') }],
    ['"On <"', { text: rep('On <') }],
    ['letras sem @', { text: `oi\n${'a'.repeat(N)}` }],
    ['linhas em branco', { text: `oi\n${'\n'.repeat(N)}x` }],
    ['linhas de "> "', { text: `oi\n${rep('>\n')}x` }],
    ['"De:" e letras', { text: `De: x\n${'a'.repeat(N)}` }],
    ['html de "<"', { html: `<p>oi</p>${'<'.repeat(N)}` }],
    ['html de letras', { html: `<p>oi</p>${'a'.repeat(N)}` }],
    ['html de "<style" sem fecho', { html: `<p>oi</p>${rep('<style')}` }],
    // N1-c (seguranca, 07/12): o MARCADOR_NO_HTML com `-{2,}` sem âncora passava de 30 s.
    ['html só de "-"', { html: '-'.repeat(N) }],
    ['"\\r" soltos', { text: `oi${'\r'.repeat(N)}x` }],
    ['NBSP', { text: `oi\n${' '.repeat(N)}x` }],
    ['"[image:" sem fecho', { text: `oi\n${rep('[image:')}` }],
    // Auditor (07/12): `unwrapQuoteHeaders` com `[^\n]` atravessava o separador de linha
    // Unicode, onde o `^` com /m também casa — 2,5 s. (Montado por código: o caractere
    // literal num arquivo-fonte vira quebra de linha.)
    ['"On" + separador de linha Unicode', { text: rep(`On${String.fromCharCode(0x2028)}`) }],
    ['"Em" + separador de parágrafo Unicode', { text: rep(`Em${String.fromCharCode(0x2029)}`) }],
  ])('corpo hostil de 100 KB (%s) não trava o recebimento', (_nome, corpo) => {
    const message = { subject: 'Vazamento Aldeota', text: '', html: '', ...corpo };
    // Por FUNÇÃO, não somado (auditor, 07/12): um caso de 1,7 s numa delas passava raspando
    // num teto de 3 s para as três juntas.
    const tempo = (rodar: () => unknown) => { const inicio = performance.now(); rodar(); return performance.now() - inicio; };
    expect(tempo(() => extractInboundMessageBody(message.text, message.html))).toBeLessThan(1_000);
    expect(tempo(() => ehEncaminhamento(message))).toBeLessThan(1_000);
    expect(tempo(() => motivoParaNaoUsarSedeSolta(message, { enderecosDoSistema: ['caixa@exemplo.com.br'], nomesDoSistema: ['Serv3'] }))).toBeLessThan(1_000);
  });

  // A classe que troca o `\s` dos marcadores de linha não pode perder o NBSP (o `[ \t]` da 1ª
  // tentativa perdia, e a citação/assinatura voltava para a OS) nem atravessar a linha.
  const nb = ' ';
  it.each([
    ['NBSP antes de "Atenciosamente"', `Trocar a lâmpada do bloco B.\n${nb}Atenciosamente,\nFulano`, 'Trocar a lâmpada do bloco B.'],
    ['NBSP depois de "Atenciosamente,"', `Trocar a lâmpada do bloco B.\nAtenciosamente,${nb}\nFulano`, 'Trocar a lâmpada do bloco B.'],
    ['"--" com NBSP', `Texto da OS.\n--${nb}\nassinatura`, 'Texto da OS.'],
    ['"De:" com quebra de linha', 'Pode seguir.\n\nDe:\nFulano <f@x.com>\nEnviado: seg\n\ntexto antigo', 'Pode seguir.'],
    ['"De:" com NBSP', `Pode seguir.\n\nDe:${nb}Fulano <f@x.com>\nEnviado: seg\n\ntexto antigo`, 'Pode seguir.'],
    ['eco do Serv3 com NBSP', `Ok, obrigado.\n${nb}Acompanhar OS <https://x.exemplo/y>\n`, 'Ok, obrigado.'],
  ])('corte de citação/assinatura: %s', (_nome, texto, esperado) => {
    expect(extractInboundMessageBody(texto, '')).toBe(esperado);
  });

  it('marcador de encaminhamento com NBSP continua reconhecido', () => {
    const text = `Vejam\n\n----------${nb}Forwarded message${nb}---------\nDe: A <a@x.com>\nAssunto: z\n\nconteudo encaminhado`;
    expect(extractInboundMessageBody(text, '')).toContain('conteudo encaminhado');
    expect(extractInboundMessageBody(text, '')).not.toContain('Forwarded message');
  });

  it('MARCADOR_NO_HTML com âncora "--" ainda casa o marcador do Gmail no html', () => {
    expect(ehEncaminhamento({ subject: 'x', text: '', html: '<div>---------- Forwarded message ---------<br>De: A</div>' })).toBe(true);
  });

  it('marcador [image:] com colchete no nome sai inteiro', () => {
    const texto = extractInboundMessageBody('Segue a foto do portão [image: IMG [1].jpg] quebrado.', '');
    expect(texto).not.toContain('image');
    expect(texto).not.toContain('.jpg');
    expect(texto).toContain('quebrado.');
  });

  it('stripHtml sem `[\\s\\S]*?`: tira <style>/<script> fechados e deixa o resto', () => {
    expect(stripHtml('<p>oi</p><STYLE>p{x:1}</style><b>ok</b><script>a()</SCRIPT>fim'))
      .toBe('oi ok fim');
    expect(stripHtml('<p>oi</p><style>sem fecho')).toBe('oi sem fecho');
  });

  it('o teto não corta cabeçalho de citação real, com nome e endereço longos', () => {
    const text = ['Ok, pode seguir.', '', 'Em qua., 3 de dez. de 2026 às 10:00, Fulano de Tal da Silva Sauro Junior <fulano.de.tal.junior@exemplo.com.br> escreveu:',
      '> texto antigo da conversa'].join('\n');
    expect(extractInboundMessageBody(text, '')).toBe('Ok, pode seguir.');
  });

  it('"De" no meio da primeira frase não é cabeçalho', () => {
    expect(ehEncaminhamento({ subject: 'Portão', text: 'Desde ontem o portão não fecha.\nDe manhã piora.' })).toBe(false);
  });

  it('casa com o extrator: o que ele cola de conversa, o detector pega', () => {
    expect(extractInboundMessageBody(MARCADOR, '')).toContain('3.500,00');
    expect(ehEncaminhamento({ subject: 'x', text: MARCADOR })).toBe(true);
  });
});
