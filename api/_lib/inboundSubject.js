// Parsing PURO do assunto de e-mails de entrada — extraído do god-file mail.js
// para ficar isolado e testável. Sem I/O.

// Extrai o id "OS-####" (>=3 dígitos) de um texto, ou null.
export function parseTicketId(text) {
  if (!text) return null;
  const match = String(text).match(/\bOS-\d{3,}\b/i);
  return match ? match[0].toUpperCase() : null;
}

// Remove prefixos de resposta/encaminhamento repetidos/aninhados (Re:/Fw:/Fwd:).
export function stripReplyForwardPrefixes(text) {
  let next = String(text || '').trim();
  let previous = '';
  while (next && previous !== next) {
    previous = next;
    next = next.replace(/^\s*(?:(?:re|fw|fwd)\s*:\s*)+/i, '').trim();
  }
  return next;
}

// Tira os prefixos que se acumulam na frente do assunto ao longo de uma thread
// ("Re: Título: [BS] ..."), em qualquer ordem, até estabilizar — assim o colchete
// volta para o início e pode casar.
export function stripSubjectPrefixes(text) {
  let normalized = String(text || '').trim();
  let previous = '';
  while (normalized && previous !== normalized) {
    previous = normalized;
    normalized = stripReplyForwardPrefixes(normalized)
      .replace(/^\s*(?:t[ií]tulo|assunto|subject)\s*:\s*/i, '')
      .trim();
  }
  return normalized;
}

/**
 * Todas as leituras plausíveis de "[SEDE] assunto", em ordem de confiança: primeiro
 * o colchete no INÍCIO (a forma que o gabarito pede), depois qualquer outro grupo
 * entre colchetes/parênteses no meio ou no fim.
 *
 * O segundo caso não é hipótese: `Re: SOLICITAÇÃO DE COMPRA [BS]` chegou em 07/08 e
 * foi descartada com "assunto sem [SEDE] reconhecida" — a sede estava lá, só que no
 * fim. Quem escreve não decora o gabarito, e cobrar isso de quem pede manutenção é
 * fazer o sistema ganhar a discussão e perder o chamado.
 *
 * Devolve CANDIDATOS, não um palpite: só quem tem o catálogo em mãos sabe se `[BS]`
 * é sede ou se é `[GitHub]`/`[Action Required]`. Aqui é parsing puro, sem I/O — a
 * validação fica com quem chama.
 */
export function parseNewTicketSubjectCandidates(text) {
  if (!text) return [];
  const normalized = stripSubjectPrefixes(text);
  if (!normalized) return [];

  const candidates = [];
  // O separador depois do [SEDE] é opcional: aceita "[PE] - assunto", "[PE]: assunto"
  // e também "[PE] assunto" (sem traço logo após o colchete — caso comum). O traço
  // interno do assunto ("texto - texto") é preservado.
  const atStart = normalized.match(/^[[({]([^\])}]+)[\])}]\s*[-–—:]?\s*(.+?)\s*$/);
  if (atStart) {
    candidates.push({
      siteCode: String(atStart[1] || '').trim(),
      subject: String(atStart[2] || '').trim(),
    });
  }

  for (const match of normalized.matchAll(/[[({]([^\])}]+)[\])}]/g)) {
    if (match.index === 0) continue; // o do início já entrou acima, com o separador tratado
    const rest = `${normalized.slice(0, match.index)} ${normalized.slice(match.index + match[0].length)}`
      .replace(/\s{2,}/g, ' ')
      .replace(/\s*[-–—:]\s*$/, '')
      .trim();
    if (!rest) continue;
    candidates.push({ siteCode: String(match[1] || '').trim(), subject: rest });
  }

  return candidates.filter(candidate => candidate.siteCode && candidate.subject);
}

// Melhor leitura de "[SEDE] ..." sem consultar catálogo, ou null.
export function parseNewTicketSubject(text) {
  return parseNewTicketSubjectCandidates(text)[0] || null;
}

// Prefixo Re:/Fw: no assunto OU headers de thread (In-Reply-To/References) = a
// mensagem é resposta a uma conversa existente, não uma OS nova.
export function isLikelyThreadReply(message) {
  const hasThreadHeaders = Boolean(
    message.inReplyTo ||
      (Array.isArray(message.references)
        ? message.references.length > 0
        : String(message.references || '').trim())
  );
  if (hasThreadHeaders) return true;
  return /^\s*(?:(?:re|res|fw|fwd|enc)\s*:\s*)+/i.test(String(message.subject || ''));
}

// `[-_.]?`: "no_reply@" e "no.reply@" também são comuns (auditor, 07/12).
const REMETENTE_DE_MAQUINA = /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster)/i;

/** Lista de e-mail, resposta automática ou remetente de sistema. */
export function pareceMensagemDeMaquina(message) {
  if (message.listId || message.listUnsubscribe || message.autoReply || message.autoResponseSuppress) return true;
  const autoSubmitted = String(message.autoSubmitted || '').trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return true;
  if (/^(?:bulk|list|junk|auto_reply)$/i.test(String(message.precedence || '').trim())) return true;
  const local = (String(message.from || '').match(/([^\s<>"@]+)@/) || [])[1] || '';
  return REMETENTE_DE_MAQUINA.test(local);
}

// O rodapé que o Serv3 escreve nos próprios e-mails. Pega o ENCAMINHAMENTO do aviso de
// chuva, que chega numa conversa NOVA — a consulta à conversa (`conversaTemMensagemEnviada`,
// em mail.js) não o vê — e a resposta que cita o aviso.
//
// ⚠️ Não há camada de Message-Id aqui, e não é esquecimento: o Gmail API troca o
// `<os-…>` que `gmailSend` põe pelo `<…@mail.gmail.com>` dele (conferido no "Mostrar
// original" em 04/12/2026). A 1ª versão confiava nele e nunca dispararia em produção.
const RODAPE_DO_SERV3 = /Aviso automático do Serv3|comunicado automático do sistema Serv3|Acompanhar OS\s*<https?:\/\//i;

/** A mensagem traz, citado ou encaminhado, um e-mail que o PRÓPRIO Serv3 mandou. */
export function respondeAoServ3(message) {
  return RODAPE_DO_SERV3.test(`${message.text || ''}\n${message.html || ''}`);
}

const escaparRegExp = valor => String(valor).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * O corpo cita um e-mail ESCRITO pela caixa do sistema: "De: Serv3 <caixa@…>" de um
 * encaminhamento, ou "… <caixa@…> escreveu:" de uma resposta.
 *
 * ⚠️ É o que pega o e-mail do Serv3 SEM rodapé — checagem de visita, revisão semanal,
 * aviso aos gestores — quando alguém o encaminha ou responde numa conversa NOVA, onde a
 * consulta à conversa do Gmail não vê o envio (seguranca, E1-a, 07/12/2026). Só o
 * cabeçalho conta: citar o endereço no meio do texto ("mandem para …") não barra.
 */
export function citaACaixaDoSistema(message, enderecos = [], nomes = []) {
  const corpo = `${message.text || ''}\n${String(message.html || '').replace(/<[^<>]*>/g, ' ')}`; // ⚠️ `<[^<>]*>`: ver stripHtml (N1-b)
  const ROTULO = '\\b(?:de|from|von|remetente|enviado por)\\s*:';
  const peloEndereco = enderecos.filter(Boolean).some(endereco => {
    const e = escaparRegExp(String(endereco).trim());
    return new RegExp(`${ROTULO}[^\\n]{0,160}?${e}`, 'i').test(corpo)
      || new RegExp(`${e}[\\s\\S]{0,40}?\\b(?:escreveu|wrote|schrieb)\\b`, 'i').test(corpo);
  });
  // O Outlook mostra remetente conhecido SÓ pelo nome ("De: SERV3", sem endereço). O nome
  // de exibição do sistema (GMAIL_FROM_NAME, "Serv3") é distintivo; se um dia virar algo
  // genérico como "Manutenção", isto passa a mandar e-mail de gente para a fila.
  return peloEndereco || nomes.map(n => String(n || '').trim()).filter(Boolean)
    .some(nome => new RegExp(`${ROTULO}\\s*["']?${escaparRegExp(nome)}(?![\\p{L}\\p{N}])`, 'iu').test(corpo));
}

/**
 * Por que esta mensagem NÃO pode ganhar uma sede achada solta no assunto, ou null.
 *
 * ⚠️ Vale só para a sede SOLTA (`sedeCitadaNoAssunto`); o `[SEDE]` em colchete segue
 * como sempre. Cada trava é um caso de ataque do seguranca (revisão de desenho, 04/12):
 *  - 'resposta-ao-serv3': "Re: Começou a chover na sede ALD" responde ao aviso do
 *    PRÓPRIO sistema e viraria "Nova OS" com um "Ciente" (E3). Resposta a e-mail do
 *    Serv3 que não achou OS pelos caminhos de conversa é coisa para gente olhar.
 *    ⚠️ Resposta ENTRE PESSOAS passa. A 1ª versão barrava toda resposta, e a medição
 *    de produção (04/12, 120 dias) mostrou o preço: 43 das 45 OS que nasceriam sozinhas
 *    eram respostas ("Re: TELHADO PERCURSO", alguém pondo o Serv3 em cópia depois), e
 *    nas 43 a triagem escolheu exatamente a sede citada. A alternativa foi do próprio
 *    seguranca: barrar só a conversa que tem mensagem do sistema. Aqui só o rodapé; a
 *    conversa com mensagem ENVIADA pela caixa é barrada em mail.js, que fala com o Gmail.
 *  - 'maquina': newsletter que cita um bairro viraria OS, e a confirmação voltaria para
 *    o remetente (E4).
 *  - 'colchete-que-nao-e-sede': "[GitHub] Aldeota build failed". O colchete é a marca
 *    de notificação; quem quis dar a sede no colchete e errou também cai aqui (A26).
 */
export function motivoParaNaoUsarSedeSolta(message, { enderecosDoSistema = [], nomesDoSistema = [] } = {}) {
  if (respondeAoServ3(message) || citaACaixaDoSistema(message, enderecosDoSistema, nomesDoSistema)) return 'resposta-ao-serv3';
  if (pareceMensagemDeMaquina(message)) return 'maquina';
  if (/[[({][^\])}]+[\])}]/.test(stripSubjectPrefixes(message.subject))) return 'colchete-que-nao-e-sede';
  return null;
}
