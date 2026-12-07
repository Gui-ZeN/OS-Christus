import { google } from 'googleapis';
import { ACAO, assuntoDaSombra, decidirEnvio, lerConfiguracao } from './modoDeEnvio.js';

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Variável obrigatória ausente: ${name}`);
  return value;
}

function createOAuthClient() {
  const clientId = requiredEnv('GMAIL_CLIENT_ID');
  const clientSecret = requiredEnv('GMAIL_CLIENT_SECRET');
  const refreshToken = requiredEnv('GMAIL_REFRESH_TOKEN');
  const redirectUri = process.env.GMAIL_REDIRECT_URI || 'https://developers.google.com/oauthplayground';

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  oauth2Client.setCredentials({ refresh_token: refreshToken });
  return oauth2Client;
}

/**
 * A CREDENCIAL DO GMAIL AINDA VALE? — sem mandar e-mail.
 *
 * Existe porque 213 itens da fila morreram e o motivo gravado era "[object Object]":
 * quando o refresh token é recusado, o `googleapis` rejeita com um OBJETO sem
 * `.message`, e todo `String(erro)` no caminho transformava isso em lixo.
 *
 * Pedir um access token exercita exatamente a troca que falha — refresh token por
 * token de acesso — e separa as duas causas que se parecem de fora:
 *   · credencial recusada  → `invalid_grant` (revogado/expirado) ou `unauthorized_client`
 *   · credencial boa       → o problema está na montagem da mensagem, não no acesso
 *
 * Devolve APENAS diagnóstico. Nunca o token, nunca o segredo, nunca o refresh token.
 */
export async function gmailCheckCredential() {
  const faltando = ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'GMAIL_FROM_EMAIL']
    .filter(nome => !process.env[nome]);
  if (faltando.length > 0) {
    return { ok: false, etapa: 'variaveis', faltando };
  }

  try {
    const client = createOAuthClient();
    const { token } = await client.getAccessToken();
    if (!token) {
      return { ok: false, etapa: 'token', motivo: 'O Google respondeu sem token de acesso.' };
    }
    return { ok: true, etapa: 'token', expiraEm: client.credentials?.expiry_date || null };
  } catch (erro) {
    // O objeto inteiro, achatado — é justamente a forma dele que estava se perdendo.
    return {
      ok: false,
      etapa: 'token',
      codigo: erro?.response?.data?.error || erro?.error || erro?.code || null,
      motivo:
        erro?.response?.data?.error_description ||
        erro?.error_description ||
        erro?.message ||
        null,
      tipo: erro?.constructor?.name || typeof erro,
      // Sem isto, um formato novo de erro voltaria a ser invisível.
      bruto: (() => {
        try {
          return JSON.stringify(erro?.response?.data ?? erro)?.slice(0, 600) || null;
        } catch {
          return null;
        }
      })(),
    };
  }
}

function createGmailClient() {
  return google.gmail({ version: 'v1', auth: createOAuthClient() });
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input) {
  if (!input) return '';
  const normalized = String(input).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64').toString('utf8');
}

function encodeMimeHeader(value) {
  const input = String(value || '');
  if (!input) return '';
  // eslint-disable-next-line no-control-regex -- range ASCII \x00-\x7F é intencional
  if (!/[^\x00-\x7F]/.test(input)) return input;
  return `=?UTF-8?B?${Buffer.from(input, 'utf8').toString('base64')}?=`;
}

/**
 * `From:` com NOME, não só endereço.
 *
 * Na caixa de quem recebe aparecia `remetente@christus.example` — endereço cru, que não
 * diz de onde vem nem ajuda a achar depois. Agora sai `Serv3 <remetente@christus.example>`.
 *
 * O nome sai de `GMAIL_FROM_NAME`, com "Serv3" como padrão: um remetente sem nome é
 * pior que um nome imperfeito, e ninguém precisa cadastrar nada para melhorar.
 *
 * Nome com acento vira `=?UTF-8?B?...?=`; com vírgula ou dois-pontos vai entre aspas,
 * senão o cabeçalho quebra em dois endereços. O endereço nunca é alterado — só o
 * rótulo — porque é ele que precisa continuar batendo com o alias "Enviar como".
 */
export function buildFromHeader(fromEmail, name = process.env.GMAIL_FROM_NAME) {
  const endereco = String(fromEmail || '').trim();
  const rotulo = String(name ?? 'Serv3').trim();
  if (!endereco || !rotulo) return endereco;
  const codificado = encodeMimeHeader(rotulo);
  const precisaAspas = /[",:;<>@()[\]\\]/.test(codificado);
  const seguro = precisaAspas ? `"${codificado.replace(/(["\\])/g, '\\$1')}"` : codificado;
  return `${seguro} <${endereco}>`;
}

function sanitizeFilename(value) {
  const input = String(value || 'anexo').trim() || 'anexo';
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'anexo';
}

function decodeQuotedPrintableWord(value) {
  const normalized = String(value || '')
    .replace(/_/g, ' ')
    .replace(/=([A-F0-9]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return Buffer.from(normalized, 'latin1').toString('utf8');
}

export function decodeMimeHeader(value) {
  const input = String(value || '');
  if (!input) return '';
  return input.replace(/=\?([^?]+)\?([bq])\?([^?]+)\?=/gi, (_, charset, encoding, data) => {
    const normalizedCharset = String(charset || '').toLowerCase();
    const normalizedEncoding = String(encoding || '').toLowerCase();

    try {
      if (normalizedEncoding === 'b') {
        const decoded = Buffer.from(String(data || ''), 'base64');
        return decoded.toString(normalizedCharset === 'utf-8' ? 'utf8' : 'latin1');
      }

      return decodeQuotedPrintableWord(data);
    } catch {
      return String(data || '');
    }
  });
}

function foldBase64(input) {
  return String(input || '').replace(/.{1,76}/g, '$&\r\n').trim();
}

// Remove CR/LF e caracteres de controle para impedir injeção de cabeçalhos MIME
// (ex.: Bcc oculto, Reply-To forjado) via valores controlados pelo usuário.
function sanitizeHeaderValue(value) {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim();
}

function buildRawMessage({ from, to, cc, subject, text, html, inReplyTo, references, extraHeaders = {}, attachments = [] }) {
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const mixedBoundary = `oschristus_mixed_${Math.random().toString(16).slice(2)}`;
  const alternativeBoundary = `oschristus_alt_${Math.random().toString(16).slice(2)}`;
  const safeCc = sanitizeHeaderValue(cc);
  const safeInReplyTo = sanitizeHeaderValue(inReplyTo);
  const safeReferences = Array.isArray(references)
    ? references.map(sanitizeHeaderValue).filter(Boolean)
    : [];
  const headers = [
    `From: ${sanitizeHeaderValue(from)}`,
    `To: ${sanitizeHeaderValue(to)}`,
    ...(safeCc ? [`Cc: ${safeCc}`] : []),
    `Subject: ${encodeMimeHeader(sanitizeHeaderValue(subject))}`,
    'MIME-Version: 1.0',
    `Content-Type: ${hasAttachments ? `multipart/mixed; boundary="${mixedBoundary}"` : `multipart/alternative; boundary="${alternativeBoundary}"`}`,
    ...(safeInReplyTo ? [`In-Reply-To: ${safeInReplyTo}`] : []),
    ...(safeReferences.length > 0 ? [`References: ${safeReferences.join(' ')}`] : []),
    ...Object.entries(extraHeaders).map(
      ([key, value]) => `${sanitizeHeaderValue(key)}: ${sanitizeHeaderValue(value)}`
    ),
    '',
  ];

  const parts = [];

  if (hasAttachments) {
    parts.push(
      `--${mixedBoundary}`,
      `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
      ''
    );
  }

  parts.push(
    `--${alternativeBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    text || '',
    '',
    `--${alternativeBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    '',
    html || `<pre>${(text || '').replace(/[<>&]/g, '')}</pre>`,
    '',
    `--${alternativeBoundary}--`
  );

  if (hasAttachments) {
    for (const attachment of attachments) {
      const filename = String(attachment?.filename || 'anexo');
      const safeFilename = sanitizeFilename(filename);
      const mimeType = sanitizeHeaderValue(String(attachment?.mimeType || 'application/octet-stream')) || 'application/octet-stream';
      const content = Buffer.isBuffer(attachment?.buffer) ? attachment.buffer.toString('base64') : '';
      if (!content) continue;

      parts.push(
        '',
        `--${mixedBoundary}`,
        `Content-Type: ${mimeType}; name="${safeFilename}"`,
        'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        `Content-Description: ${encodeMimeHeader(filename)}`,
        '',
        foldBase64(content)
      );
    }

    parts.push('', `--${mixedBoundary}--`);
  }

  return toBase64Url([...headers, ...parts].join('\r\n'));
}

function extractHeader(headers, name) {
  const found = (headers || []).find(header => header.name?.toLowerCase() === name.toLowerCase());
  return found?.value || null;
}

function extractPlainText(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return fromBase64Url(payload.body.data);
  }
  for (const part of payload.parts || []) {
    const value = extractPlainText(part);
    if (value) return value;
  }
  return '';
}

function extractHtml(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return fromBase64Url(payload.body.data);
  }
  for (const part of payload.parts || []) {
    const value = extractHtml(part);
    if (value) return value;
  }
  return '';
}

/**
 * A imagem está EMBUTIDA no corpo (assinatura, logo, print colado) ou é anexo de
 * verdade?
 *
 * O Gmail responde isso em dois cabeçalhos da parte: `Content-ID`, que existe para
 * a imagem ser referenciada por `cid:` no HTML, e `Content-Disposition: inline`.
 * Eles vinham na resposta e eram descartados aqui — daí o banner de assinatura
 * aparecer na OS com o mesmo peso da foto do portão quebrado.
 *
 * ⚠️ MARCA, NÃO DESCARTA. Quem manda a OS por e-mail cola foto no corpo o tempo
 * todo, e essa foto chega EXATAMENTE com os mesmos dois cabeçalhos da assinatura.
 * Jogar fora tudo que é inline apagaria a única evidência do problema em boa parte
 * das OS. O que dá para fazer sem errar é dizer qual é qual e deixar a tela ordenar.
 */
function ehEmbutida(payload) {
  const headers = Array.isArray(payload?.headers) ? payload.headers : [];
  let temContentId = false;
  let disposicaoInline = false;
  for (const header of headers) {
    const nome = String(header?.name || '').toLowerCase();
    const valor = String(header?.value || '');
    if (nome === 'content-id' && valor.trim()) temContentId = true;
    if (nome === 'content-disposition' && /^\s*inline\b/i.test(valor)) disposicaoInline = true;
  }
  return temContentId || disposicaoInline;
}

function collectAttachments(payload, items = []) {
  if (!payload) return items;

  if (payload.filename && payload.body?.attachmentId) {
    items.push({
      filename: payload.filename,
      mimeType: payload.mimeType || 'application/octet-stream',
      attachmentId: payload.body.attachmentId,
      size: Number(payload.body.size || 0),
      inline: ehEmbutida(payload),
    });
  }

  for (const part of payload.parts || []) {
    collectAttachments(part, items);
  }

  return items;
}

async function gmailGetAttachment(gmail, messageId, attachmentId) {
  const result = await gmail.users.messages.attachments.get({
    userId: 'me',
    messageId,
    id: attachmentId,
  });

  const data = result.data?.data || '';
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64');
}

/**
 * A conversa do Gmail tem mensagem ENVIADA por esta caixa (rótulo SENT): quem escreve
 * está respondendo ao Serv3 — ou à equipe, que responde pela mesma caixa.
 *
 * ⚠️ É ESTE o sinal de "resposta ao Serv3", e não o Message-Id. O Gmail API TROCA o
 * `<os-…>` que `gmailSend` põe por `<…@mail.gmail.com>` — conferido no "Mostrar
 * original" de um e-mail de encerramento em 04/12/2026 (seguranca, R1-a). Funciona
 * porque envio e leitura usam a MESMA conta (`userId: 'me'`, mesmo OAuth), e a resposta
 * volta para a conversa onde a mensagem enviada está.
 *
 * Erro na consulta → true: na dúvida a mensagem vai para a triagem, não vira OS — e o
 * aviso no log, para que a sede solta parada (escopo faltando, Gmail instável) tenha
 * explicação (seguranca, E1-b). Sem `threadId` → false: hoje só o sync chama, e o Gmail
 * sempre manda; quem chamar sem ele herda a liberação.
 */
export async function conversaTemMensagemEnviada(threadId) {
  if (!threadId) return false;
  try {
    const gmail = createGmailClient();
    const { data } = await gmail.users.threads.get({ userId: 'me', id: threadId, format: 'minimal' });
    return (data?.messages || []).some(m => (m.labelIds || []).includes('SENT'));
  } catch (erro) {
    console.warn('[gmail] threads.get falhou; a mensagem vai para a fila', { threadId, code: erro?.code ?? erro?.status ?? null });
    return true;
  }
}

/**
 * O envio real.
 *
 * ⚠️ TODA saída de e-mail do sistema passa por aqui — inclusive a fila, o inbound e
 * os sete disparos novos. Por isso o interruptor do deploy escuro mora NESTE ponto:
 * um lugar só, em vez de sete chamadas espalhadas que alguém esquece de proteger.
 *
 * Em `sombra` a mensagem sai de verdade, mas para a caixa de teste e com o assunto
 * dizendo para quem era. Em `desligado` e `piloto` fora da lista, nada sai e a rota
 * recebe de volta o motivo — envio que some sem explicação é como se descobre três
 * semanas depois que a sede nunca recebeu nada.
 */
export async function gmailSend({ toEmail, ccEmail, subject, text, html, inReplyTo, references, ticketId, trackingToken, threadId, tipoDeEnvio = '', sedeDoEnvio = '', attachments = [] }) {
  const decisao = decidirEnvio(
    { para: toEmail, ticketId, tipo: tipoDeEnvio, sede: sedeDoEnvio },
    lerConfiguracao(process.env)
  );

  if (decisao.acao === ACAO.SUPRIMIR) {
    console.warn(`[gmail] envio suprimido (${decisao.tipo}): ${decisao.motivo}`);
    // Devolve a MESMA forma de um envio real, para nenhum chamador precisar saber
    // que o modo existe — e um campo dizendo que não saiu, para quem quiser saber.
    return { enviado: false, suprimido: true, motivo: decisao.motivo, tipo: decisao.tipo, messageId: null, threadId: null };
  }

  /**
   * Sombra: destinatário trocado, CC cortado (senão o desvio vazaria para a
   * conversa real) e assunto marcado.
   *
   * ⚠️ E o resultado sai marcado como ENSAIO. A auditoria (consulta 13) pegou que
   * o desvio seguia o fluxo normal e devolvia sucesso — então as rotas gravavam
   * `agendaEnviadaEm`, `checagemEnviadaEm`, `faltaAvisadaEm` e consumiam as chaves
   * de idempotência do dia. Rodar em sombra e abrir a torneira na mesma janela
   * entregaria NADA para as pessoas reais, e o estado diria que já tinha entregue.
   * O ensaio não pode deixar rastro de estreia.
   */
  const ensaio = decisao.acao === ACAO.DESVIAR;
  if (ensaio) {
    toEmail = decisao.destino;
    ccEmail = '';
    subject = assuntoDaSombra(subject, decisao.destinoOriginal);
  }

  const gmail = createGmailClient();
  const fromEmail = requiredEnv('GMAIL_FROM_EMAIL');
  // Reply-To global: quando o "De:" é um endereço diferente da caixa que o
  // sistema vigia (ex.: remetente com domínio próprio, mas o inbound continua no
  // Gmail de recebimento), isto garante que a resposta do cliente volte para a
  // caixa vigiada. Sem ele, a resposta iria para o "De:" e a OS não a receberia.
  const replyToEmail = String(process.env.GMAIL_REPLY_TO_EMAIL || '').trim();

  // Message-Id RFC próprio: setamos explicitamente no header e o RETORNAMOS,
  // para que o In-Reply-To/References da próxima resposta case com o e-mail real.
  // Antes retornávamos result.data.id (id INTERNO do Gmail, que nunca casa) →
  // cada resposta virava uma thread nova no cliente do destinatário.
  const fromDomain = (String(fromEmail).split('@')[1] || 'serv3.local').trim();
  // ⚠️ O Gmail API troca este Message-Id pelo dele (`<…@mail.gmail.com>`, conferido em
  // 04/12/2026): o que devolvemos abaixo NÃO é o id que o destinatário recebe. A conversa
  // se mantém pelo `threadId`; não use este valor para reconhecer resposta.
  const generatedMessageId = `<os-${ticketId || 'msg'}-${Date.now()}-${Math.random().toString(16).slice(2)}@${fromDomain}>`;

  const raw = buildRawMessage({
    from: buildFromHeader(fromEmail),
    to: toEmail,
    cc: ccEmail,
    subject,
    text,
    html,
    inReplyTo,
    references,
    attachments,
    extraHeaders: {
      'Message-Id': generatedMessageId,
      'X-OS-Ticket-ID': ticketId,
      ...(replyToEmail ? { 'Reply-To': replyToEmail } : {}),
      ...(trackingToken ? { 'X-OS-Tracking-Token': trackingToken } : {}),
    },
  });

  const result = await gmail.users.messages.send({
    userId: 'me',
    requestBody: {
      raw,
      ...(threadId ? { threadId } : {}),
    },
  });

  return {
    status: 200,
    id: result.data.id || null,
    messageId: generatedMessageId,
    threadId: result.data.threadId || null,
    // `ensaio` diz que a mensagem SAIU, mas para a caixa de teste. Quem grava
    // estado ("já perguntei", "já avisei") tem que tratar isto como não-entrega:
    // o destinatário real não recebeu nada.
    ensaio,
  };
}

export async function gmailListRecentInbox(maxResults = 30) {
  const gmail = createGmailClient();

  const list = await gmail.users.messages.list({
    userId: 'me',
    labelIds: ['INBOX'],
    maxResults,
    q: 'newer_than:3d',
  });

  return list.data.messages || [];
}

export async function gmailGetMessage(messageId) {
  const gmail = createGmailClient();
  const result = await gmail.users.messages.get({
    userId: 'me',
    id: messageId,
    format: 'full',
  });

  const payload = result.data.payload;
  const headers = payload?.headers || [];
  const attachmentMetas = collectAttachments(payload);
  const attachments = [];

  for (const item of attachmentMetas) {
    if (!item.attachmentId) continue;
    const buffer = await gmailGetAttachment(gmail, messageId, item.attachmentId);
    attachments.push({
      filename: item.filename,
      mimeType: item.mimeType,
      size: item.size || buffer.length,
      inline: item.inline === true,
      buffer,
    });
  }

  return {
    id: result.data.id || null,
    threadId: result.data.threadId || null,
    historyId: result.data.historyId || null,
    labelIds: Array.isArray(result.data.labelIds) ? result.data.labelIds : [],
    internalDate: result.data.internalDate ? new Date(Number(result.data.internalDate)) : new Date(),
    from: extractHeader(headers, 'From'),
    to: extractHeader(headers, 'To'),
    cc: extractHeader(headers, 'Cc'),
    subject: decodeMimeHeader(extractHeader(headers, 'Subject') || ''),
    messageId: extractHeader(headers, 'Message-Id') || null,
    inReplyTo: extractHeader(headers, 'In-Reply-To') || null,
    references: extractHeader(headers, 'References') || '',
    autoSubmitted: extractHeader(headers, 'Auto-Submitted') || null,
    precedence: extractHeader(headers, 'Precedence') || null,
    // Sinais de mensagem de MÁQUINA (lista, resposta automática). Só a sede achada solta
    // no assunto olha para eles: uma newsletter que cita um bairro não vira OS (seguranca, E4).
    listId: extractHeader(headers, 'List-Id') || null,
    listUnsubscribe: extractHeader(headers, 'List-Unsubscribe') || null,
    autoReply: extractHeader(headers, 'X-Autoreply') || extractHeader(headers, 'X-Autorespond') || null,
    autoResponseSuppress: extractHeader(headers, 'X-Auto-Response-Suppress') || null,
    ticketId: extractHeader(headers, 'X-OS-Ticket-ID') || null,
    text: extractPlainText(payload),
    html: extractHtml(payload),
    attachments,
  };
}

export async function gmailGetProfile() {
  const gmail = createGmailClient();
  const result = await gmail.users.getProfile({ userId: 'me' });

  return {
    emailAddress: result.data.emailAddress || null,
    messagesTotal: Number(result.data.messagesTotal || 0),
    threadsTotal: Number(result.data.threadsTotal || 0),
    historyId: result.data.historyId || null,
  };
}

export async function gmailStartWatch({
  topicName,
  labelIds = ['INBOX'],
  labelFilterBehavior = 'INCLUDE',
} = {}) {
  const gmail = createGmailClient();
  const resolvedTopic = topicName || requiredEnv('GMAIL_PUBSUB_TOPIC_NAME');

  const result = await gmail.users.watch({
    userId: 'me',
    requestBody: {
      topicName: resolvedTopic,
      labelIds,
      labelFilterBehavior,
    },
  });

  return {
    historyId: result.data.historyId || null,
    expiration: result.data.expiration ? Number(result.data.expiration) : null,
  };
}

export async function gmailListHistory({
  startHistoryId,
  labelId = 'INBOX',
  historyTypes = ['messageAdded'],
  maxResults = 100,
} = {}) {
  if (!startHistoryId) throw new Error('startHistoryId é obrigatório.');

  const gmail = createGmailClient();
  const history = [];
  let pageToken;
  let latestHistoryId = null;

  do {
    const result = await gmail.users.history.list({
      userId: 'me',
      startHistoryId: String(startHistoryId),
      pageToken,
      labelId,
      historyTypes,
      maxResults,
    });

    history.push(...(result.data.history || []));
    latestHistoryId = result.data.historyId || latestHistoryId;
    pageToken = result.data.nextPageToken || null;
  } while (pageToken);

  return {
    history,
    historyId: latestHistoryId,
  };
}

