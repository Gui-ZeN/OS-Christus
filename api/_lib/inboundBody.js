import { decodeMimeHeader } from './gmail.js';
import { firstEmail } from './email.js';
import { normalizeKey } from './text.js';

/**
 * Limpeza PURA do conteudo de e-mail recebido — extraida do god-file `api/mail.js`.
 * O que chega do Gmail vem embrulhado em ruido (assinatura, historico citado,
 * cabecalhos de encaminhamento) e o que sobra daqui e o que o usuario le como
 * mensagem na OS. Sem I/O: da para testar sem emulador nem Gmail.
 */

export function displayNameFromEmail(raw) {
  const input = decodeMimeHeader(String(raw || '')).trim();
  if (!input) return 'Solicitante por e-mail';

  const angleMatch = input.match(/^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/);
  const bareNameMatch = input.match(/^\s*"?([^"<@]+?)"?\s*$/);

  const candidate = (angleMatch?.[1] || bareNameMatch?.[1] || '').trim();
  if (candidate && !candidate.includes('@')) {
    return candidate.replace(/^"+|"+$/g, '').trim();
  }

  const email = firstEmail(input);
  if (!email) return 'Solicitante por e-mail';
  return email
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
}

/**
 * Sinais FORTES de água onde não devia estar. Sozinhos já bastam.
 *
 * A lista antiga tinha duas palavras (goteira, infiltração) e deixava passar
 * "Vazamento no teto do Hall do 4º andar", "reparo na calha do refeitório" e
 * "Solicitação de Reparo no Telhado". Medido nas 270 OS de produção: recupera 13 que
 * ninguém marcou, sem um falso positivo.
 */
const AGUA_FORTE = [
  /goteir/,
  /infiltra/,
  /vazament|vazando/,
  /alagad|alagament|inunda/,
  /gotejand|gotejament|pingando/,
  /\bmofo\b|bolor|umidade/,
  /pluvial/,
  /impermeabiliza/,
];

/**
 * Estrutura que conduz água. Só conta junto de um verbo de defeito — senão "instalação de
 * telhado" (obra nova) entraria como goteira.
 */
const AGUA_ESTRUTURA = /telhado|\btelhas?\b|calha|rufo|algeroz|caixa d.agua|reservatorio/;
const DEFEITO = /reparo|conserto|troca|quebrad|solta|entupid|danificad|furo|rachad|vazament|goteir|infiltra|chuva/;

/** Esta OS é problema de água? Deriva do texto — ninguém precisa marcar caixinha. */
export function hasWaterIssueSignal(value) {
  const normalized = normalizeKey(value);
  if (!normalized) return false;
  if (AGUA_FORTE.some(rx => rx.test(normalized))) return true;
  return AGUA_ESTRUTURA.test(normalized) && DEFEITO.test(normalized);
}

// ⚠️ Regex do recebimento com corpo hostil (seguranca, N1-b, 07/12/2026): qualquer
// remetente manda até 100 KB, e padrão que pode recomeçar em cada posição e varrer até
// o fim custa o quadrado disso — `<[^>]+>` num html de 100 K de "<" levava 7 s, `^\s*…`
// com /m em 100 K linhas em branco passava de 60 s. Por isso: tag sem `<` dentro
// (`<[^<>]*>`), `^[^\S\r\n\u2028\u2029]*` em vez de `^\s*` multilinha (o `\s`
// atravessava linhas; `[ \t]` deixaria de pegar NBSP; e o `^` com /m também casa depois de
// `\r`, por isso ele sai da classe), endereço com teto, e o bloco
// <style>/<script> achado por posição, não por `[\s\S]*?` (que, sem o fecho, varria
// o resto a cada abertura).
function semBloco(html, tag) {
  const abre = new RegExp(`<${tag}`, 'gi');
  const fecha = new RegExp(`</${tag}>`, 'gi');
  let saida = '';
  let desde = 0;
  for (;;) {
    abre.lastIndex = desde;
    const inicio = abre.exec(html);
    if (!inicio) break;
    fecha.lastIndex = inicio.index;
    const fim = fecha.exec(html);
    if (!fim) break;
    saida += `${html.slice(desde, inicio.index)} `;
    desde = fecha.lastIndex;
  }
  return saida + html.slice(desde);
}

export function stripHtml(value) {
  return semBloco(semBloco(String(value || ''), 'style'), 'script')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isForwardHeaderLine(line) {
  const normalized = String(line || '').trim();
  if (!normalized) return false;
  return /^(from|de|date|data|to|para|subject|assunto|cc|cco|enviado)\s*:/i.test(normalized);
}

// Com teto (64 antes do @, como no RFC 5321): sem âncora e sem teto, uma linha de 100 K
// letras sem @ é varrida de novo a partir de cada letra.
const EMAIL_TOKEN = /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,24}/i;

/**
 * Linha que e so CONTINUACAO de uma lista de destinatarios: "Fulano <a@x>,
 * Beltrano <b@x>," — sem rotulo `Para:`, porque o cliente de e-mail quebrou a
 * lista em varias linhas. So `Para:` era removido; o resto da lista vazava para
 * dentro da OS junto com os enderecos de todo mundo.
 */
export function isRecipientContinuationLine(line) {
  const normalized = String(line || '').trim();
  if (!normalized || !EMAIL_TOKEN.test(normalized)) return false;
  // Tira nomes, enderecos e separadores: se nao sobrar praticamente nada, a linha
  // era so lista de destinatarios.
  const resto = normalized
    .replace(/<[^<>]*>/g, ' ')
    .replace(new RegExp(EMAIL_TOKEN.source, 'gi'), ' ')
    .replace(/["',;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return resto.length <= 40;
}

/**
 * Remove o bloco de cabecalho do encaminhamento que sobrou no TOPO. Age so no
 * inicio e para na primeira linha de conteudo — assim um e-mail que legitimamente
 * cita enderecos no meio do texto nao perde nada.
 */
export function stripLeadingForwardHeader(value) {
  const lines = String(value || '').replace(/\r\n/g, '\n').split('\n');
  let pointer = 0;
  let removeu = false;
  while (pointer < lines.length) {
    const atual = lines[pointer].trim();
    if (!atual) {
      pointer += 1;
      continue;
    }
    if (isForwardHeaderLine(atual) || (removeu && isRecipientContinuationLine(atual))) {
      removeu = true;
      pointer += 1;
      continue;
    }
    break;
  }
  return removeu ? lines.slice(pointer).join('\n').trim() : String(value || '').trim();
}

// Rodape e cabecalho do e-mail que o PROPRIO Serv3 envia. Quando o solicitante
// responde ou encaminha mantendo a mensagem automatica, ela voltava inteira para
// o historico — com o layout HTML achatado em linhas soltas ("Serv3",
// "Recebimento", "Ticket", "Mensagem"...).
const SYSTEM_ECHO_MARKERS = [
  /^[^\S\r\n\u2028\u2029]*Este é um comunicado automático do sistema Serv3\.?[^\S\r\n\u2028\u2029]*$/im,
  /^[^\S\r\n\u2028\u2029]*Link completo:\s*https?:\/\//im,
  /^[^\S\r\n\u2028\u2029]*Acompanhar OS\s*<https?:\/\//im,
];

export function stripSystemEcho(value) {
  const text = String(value || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  let next = text;
  for (const marker of SYSTEM_ECHO_MARKERS) {
    const match = marker.exec(next);
    // Mesmo guard dos demais cortes: marcador na posicao 0 significa que a
    // mensagem inteira e o eco, e cortar deixaria a OS sem texto nenhum.
    if (match?.index != null && match.index > 0) {
      next = next.slice(0, match.index).trim();
    }
  }
  return next;
}

/**
 * Tira o `>` (e `>>`, `> >`) com que o cliente de e-mail marca citacao. O bloco
 * encaminhado costuma vir DENTRO da citacao: sem desmarcar, nem o marcador de
 * encaminhamento e reconhecido, e o conteudo inteiro cai no filtro de citacao.
 */
export function stripQuoteMarkers(value) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.replace(/^\s*(?:>\s?)+/, ''))
    .join('\n');
}

/**
 * Tira endereco da linha preservando o resto: a atribuicao ("De: Flavio Nunes",
 * "Em qua... Marina Gomes escreveu:") e o que faz uma conversa de decisao ter
 * sentido; o endereco nao acrescenta nada e nao pode entrar na OS.
 */
function redactForwardHeaderLine(line) {
  return line
    .replace(/<[^<>\n]*>/g, '')
    .replace(new RegExp(EMAIL_TOKEN.source, 'gi'), '')
    // `<` orfao: a lista de destinatarios quebrou no meio do endereco e a
    // continuacao (que sai fora) levava o fecho junto.
    .replace(/<\s*$/, '')
    .replace(/[,;]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trimEnd();
}

/**
 * Redacao de endereco aplicada linha a linha. Vale para o corpo encaminhado E para
 * o prefacio: o prefacio passava so por citacao/assinatura, e a metade de baixo de
 * um cabecalho quebrado ("oper02@exemplo.com.br> escreveu:") sobrevivia ali —
 * 60 das primeiras entradas reparadas em producao vazaram endereco exatamente por
 * essa porta.
 */
export function sanitizeInboundLines(value) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(line => isForwardHeaderLine(line) || !isRecipientContinuationLine(line))
    .map(line => redactForwardHeaderLine(line))
    .join('\n');
}

const MARCADOR_ENCAMINHAMENTO_LINHA =
  /^\s*(?:-+\s*)?(?:forwarded (?:message|conversation)|mensagem encaminhada|conversa encaminhada)(?:\s*-+)?\s*$/i;

/**
 * A que profundidade de citação está o marcador de encaminhamento.
 *
 * Zero é o remetente encaminhando direto. Um é quem respondeu a ele ter
 * encaminhado, e ele ter repassado — ainda é entregar uma conversa, e foi o caso
 * da OS-0289, que existe por causa do que veio dentro. De dois para cima é
 * história velha enterrada na corrente: na OS-0344 o marcador aparecia em `>>>>`
 * e `>>>>>>`, seis meses e cinco respostas atrás do assunto.
 *
 * @returns {number} profundidade, ou -1 se não há marcador
 */
function forwardMarkerDepth(value) {
  for (const linha of String(value || '').replace(/\r\n?/g, '\n').split('\n')) {
    const prefixo = linha.match(/^[ \t]*((?:>[ \t]*)*)/)?.[1] || '';
    if (!MARCADOR_ENCAMINHAMENTO_LINHA.test(linha.slice(prefixo.length))) continue;
    return (prefixo.match(/>/g) || []).length;
  }
  return -1;
}

const PROFUNDIDADE_MAXIMA_DE_ENCAMINHAMENTO = 1;

export function extractForwardedMessageBody(value) {
  // Trabalha sempre no texto SEM marca de citacao: o Gmail encaminha conversa
  // inteira citada, e o marcador aparece como "> ---------- Forwarded ...".
  const text = stripQuoteMarkers(String(value || '')).trim();
  if (!text) return '';

  // "Forwarded Conversation" e o que o Gmail escreve ao encaminhar uma THREAD
  // (varios e-mails de uma vez) — nao batia com "forwarded message" e a conversa
  // toda era descartada como citacao.
  const markerRegex =
    /^[^\S\r\n\u2028\u2029]*(?:-+[^\S\r\n\u2028\u2029]*)?(?:forwarded (?:message|conversation)|mensagem encaminhada|conversa encaminhada)(?:[^\S\r\n\u2028\u2029]*-+)?[^\S\r\n\u2028\u2029]*$/im;
  const marker = markerRegex.exec(text);
  if (!marker) return '';

  // Um marcador FUNDO na corrente não faz da mensagem um encaminhamento: é
  // resposta comum que carrega, lá atrás, um encaminhamento antigo. Como este
  // extrator devolve o que vem depois do marcador SEM cortar citação (correto
  // quando a conversa encaminhada é o chamado), reivindicar essas respostas
  // colava a corrente inteira no corpo da OS — 39 das 827 mensagens recebidas
  // até 25/08/2026, e a maior parte do texto que parecia repetido ao ler a OS.
  //
  // A profundidade é medida no valor ORIGINAL, antes de `stripQuoteMarkers`
  // apagar os `>` que são justamente a prova.
  if (forwardMarkerDepth(value) > PROFUNDIDADE_MAXIMA_DE_ENCAMINHAMENTO) return '';

  // O prefacio ("Bom dia, Serv3 em copia. Atenciosamente,") e limpo AQUI, e nao
  // depois no pipeline: a despedida dele cortaria junto todo o encaminhamento.
  const preface = sanitizeInboundLines(
    stripSignature(stripQuotedReply(text.slice(0, marker.index).trim()))
  ).trim();
  const forwardedRaw = text.slice(marker.index + marker[0].length).trim();
  if (!forwardedRaw) return preface;

  const lines = forwardedRaw.split('\n');
  let pointer = 0;
  while (pointer < lines.length && !lines[pointer].trim()) pointer += 1;

  let headerLines = 0;
  while (pointer < lines.length) {
    const current = lines[pointer].trim();
    if (!current) {
      pointer += 1;
      if (headerLines > 0) break;
      continue;
    }
    if (isForwardHeaderLine(current) || /^-+$/.test(current)) {
      headerLines += 1;
      pointer += 1;
      continue;
    }
    if (/^(on|em)\s.+(wrote|escreveu):\s*$/i.test(current)) {
      pointer += 1;
      continue;
    }
    break;
  }

  // Redacao em TODAS as linhas, nao so nas rotuladas: o Gmail quebra a lista de
  // destinatarios em varias linhas, e a continuacao vem sem `Para:` — foi por ai
  // que endereco de todo mundo vazou para dentro da OS na primeira versao disto.
  const forwardedBody = dropContactNoiseLines(
    sanitizeInboundLines(lines.slice(pointer).join('\n'))
  ).trim();
  if (!forwardedBody) return preface;
  return [preface, forwardedBody].filter(Boolean).join('\n\n').trim();
}

/**
 * Junta o cabeçalho de citação que a quebra de linha partiu.
 *
 * O text/plain quebra em ~72 colunas e corta o cabeçalho em qualquer ponto: no
 * meio do endereço (a linha termina em "<" e "fulano@ex.com> escreveu:" cai na
 * seguinte), no meio do nome, ou logo antes do "escreveu:". Nenhum marcador casa
 * numa linha partida — e sem marcador a corrente inteira entra no corpo. Era o
 * caso de 204 das 824 mensagens recebidas até 25/08/2026: o mesmo texto aparecia
 * duas vezes ao ler a OS.
 */
export function unwrapQuoteHeaders(value) {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/<[ \t]*\n[ \t>]*([^\s<>]+@[^\s<>]+>)/g, '<$1')
    .replace(/([^\n])\n[ \t>]*(<[^>\n]+>\s*(?:escreveu|wrote):)/gi, '$1 $2')
    .replace(/([^\n])\n[ \t>]*((?:escreveu|wrote):)/gi, '$1 $2')
    // ⚠️ `[^\n\u2028\u2029]`, e não `[^\n]` (auditor, 07/12/2026): o `^` com /m também casa
    // depois de U+2028/U+2029, e o `[^\n]*?` atravessava esses caracteres — 100 KB de
    // "On\u2028" custavam o quadrado (2,5 s). Mesma armadilha dos marcadores de linha.
    .replace(/^([ \t>]*(?:Em|On)\s[^\n\u2028\u2029]*?)\n[ \t>]*([^\n\u2028\u2029]*(?:escreveu|wrote):[ \t]*)$/gim, '$1 $2');
}

export function stripQuotedReply(value) {
  const text = unwrapQuoteHeaders(value).trim();
  if (!text) return '';

  const markers = [
    /^[^\S\r\n\u2028\u2029]*On .+ wrote:?[^\S\r\n\u2028\u2029]*$/im,
    /^[^\S\r\n\u2028\u2029]*Em .+ escreveu:?[^\S\r\n\u2028\u2029]*$/im,
    /^[^\S\r\n\u2028\u2029]*-----Original Message-----[^\S\r\n\u2028\u2029]*$/im,
    /^[^\S\r\n\u2028\u2029]*De:\s.+$/im,
  ];
  let next = text;

  for (const marker of markers) {
    const match = marker.exec(next);
    if (match?.index != null && match.index > 0) {
      next = next.slice(0, match.index).trim();
      break;
    }
  }

  // ⚠️ `.{1,300}?`, e não `.+?`: "Em"/"On" sem âncora tentam casar em CADA ocorrência
  // da palavra, e o `.+?` sem teto varre o resto da linha a cada tentativa — quadrático.
  // Um corpo de 100 KB de "Em Em Em…" levava ~8 s no extrator, e qualquer remetente pode
  // mandá-lo (seguranca, N1, 07/12/2026). Cabeçalho real de citação cabe com folga em 300.
  const inlineMarkers = [
    /\bEm\s.{1,300}?<[^<>\n]{1,320}>\s+escreveu:\s*/i,
    /\bOn\s.{1,300}?<[^<>\n]{1,320}>\s+wrote:\s*/i,
    /\bEm\s.{1,300}?[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,24}\s+escreveu:\s*/i,
    /\bOn\s.{1,300}?[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,24}\s+wrote:\s*/i,
    /\bEm\s.{1,300}?escreveu:\s*/i,
    /\bOn\s.{1,300}?wrote:\s*/i,
  ];

  for (const marker of inlineMarkers) {
    const match = marker.exec(next);
    if (match?.index != null && match.index > 0) {
      next = next.slice(0, match.index).trim();
      break;
    }
  }

  return next
    .split('\n')
    .filter(line => {
      const normalized = line.trim();
      if (!normalized.startsWith('>')) return true;
      return false;
    })
    .join('\n')
    .trim();
}

export function stripSignature(value) {
  const text = String(value || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';

  // A pontuacao aceita inclui `;` e `:` — "Abs;" e "Atenciosamente:" sao comuns e
  // escapavam do corte, arrastando junto TUDO que vinha depois da despedida
  // (assinatura, e-mail citado, rodape do sistema) para dentro da OS.
  const farewell = '(?:[,;:!.]|[^\\S\\r\\n\\u2028\\u2029])*';
  const markers = [
    /^[^\S\r\n\u2028\u2029]*--[^\S\r\n\u2028\u2029]*$/m,
    /^[^\S\r\n\u2028\u2029]*__+[^\S\r\n\u2028\u2029]*$/m,
    new RegExp(`^[^\\S\\r\\n\\u2028\\u2029]*Atenciosamente${farewell}$`, 'im'),
    new RegExp(`^[^\\S\\r\\n\\u2028\\u2029]*Cordialmente${farewell}$`, 'im'),
    new RegExp(`^[^\\S\\r\\n\\u2028\\u2029]*Abs${farewell}$`, 'im'),
    new RegExp(`^[^\\S\\r\\n\\u2028\\u2029]*Abra[çc]os${farewell}$`, 'im'),
    new RegExp(`^[^\\S\\r\\n\\u2028\\u2029]*Obrigad[oa]${farewell}$`, 'im'),
    /^[^\S\r\n\u2028\u2029]*Assinatura(?::|[^\S\r\n\u2028\u2029])*$/im,
    /^[^\S\r\n\u2028\u2029]*\[image:.*\][^\S\r\n\u2028\u2029]*$/im,
  ];

  let next = text;
  for (const marker of markers) {
    const match = marker.exec(next);
    if (match?.index != null && match.index > 0) {
      next = next.slice(0, match.index).trim();
      break;
    }
  }

  return dropContactNoiseLines(next);
}

/**
 * Linhas que so carregam contato (e-mail solto, telefone, endereco, `[image:]`).
 * Separado do corte de despedida porque o corpo ENCAMINHADO precisa deste filtro
 * — para nao vazar contato de ninguem — mas nao pode sofrer o corte na despedida:
 * ali "Atenciosamente" e de um participante do meio da conversa, e cortar jogaria
 * fora justamente o historico que se quis encaminhar.
 */
export function dropContactNoiseLines(value) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(line => {
      const normalized = line.trim();
      if (!normalized) return true;
      if (/^\[image:.*\]$/i.test(normalized)) return false;
      if (/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(normalized)) return false;
      // Telefone em linha propria. Tolera o `*` do negrito que o Gmail achata em
      // texto (`*(85) 9 9000-0000*`) e o nono digito separado — sem isso o numero
      // sobrevivia dentro da assinatura encaminhada.
      const soDigitos = normalized.replace(/[*_\s()-]/g, '');
      if (/^\+?\d{10,13}$/.test(soDigitos) && /^[*_\s(]*\+?\d/.test(normalized)) return false;
      if (/^(R\.|Av\.|Rua|Avenida)\s/i.test(normalized)) return false;
      return true;
    })
    .join('\n')
    .trim();
}

/**
 * Acabamento final, depois de todo o recorte. Roda por ULTIMO de proposito: o
 * corte por `[image: ...]` em `stripSignature` depende de o marcador ainda existir,
 * entao limpar antes mudaria onde a assinatura e cortada.
 *
 * Tres residuos vistos em producao (OS-0289):
 *  · `*negrito*` — o Gmail achata o negrito em asterisco no texto plano;
 *  · `[image: foto.jpeg]` — marcador inline; o anexo de verdade ja vem separado,
 *    entao isto e ruido duplicado;
 *  · "…Marina Gomes \n escreveu:" — cabecalho de citacao quebrado em duas linhas.
 */
export function tidyInboundText(value) {
  const semImagem = String(value || '')
    .replace(/\r\n/g, '\n')
    // Aceita um nível de colchete no nome ("IMG [1].jpg"): `[^\]]*` cortava no 1º "]" e
    // deixava ".jpg]" no texto; `[^\][]*` (N1) deixava o marcador inteiro. Linear: as duas
    // alternativas começam por caracteres diferentes.
    .replace(/\[image:(?:[^\][]|\[[^\][]*\])*\]/g, '');

  const juntandoCitacao = semImagem.replace(/([^\n])\n[ \t]*(escreveu|wrote):/gi, '$1 $2:');

  return juntandoCitacao
    .split('\n')
    .map(line => {
      // Marcador de lista no inicio da linha e conteudo, nao negrito: preserva.
      const bullet = /^(\s*\*\s)/.exec(line);
      const resto = (bullet ? line.slice(bullet[1].length) : line).replace(/\*/g, '');
      return `${bullet ? bullet[1] : ''}${resto}`.replace(/[ \t]+$/, '');
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Ordem deliberada: encaminhamento primeiro (o corpo util esta DEPOIS do marcador),
// depois citacao/assinatura. Cada candidato (texto puro, depois HTML) so e
// descartado se a limpeza nao sobrar nada — melhor devolver sujo que vazio.
/**
 * CORTA O QUE A OS JÁ SABE — a citação sem marcador.
 *
 * `stripQuotedReply` procura marcas: "Em … escreveu:", "-----Original Message-----",
 * "De:". Elas cobrem a maioria, e não cobrem o Outlook corporativo quando a pessoa
 * responde por cima sem deixar cabeçalho: o texto citado começa colado no novo, sem
 * nada assinalando onde um acaba e o outro começa. Reproduzido com a OS-0332 — o
 * mesmo parágrafo aparecia duas vezes na conversa, e cada resposta seguinte
 * carregaria todas as anteriores.
 *
 * ⚠️ A REGRA NÃO É HEURÍSTICA DE FORMATO, É IDENTIDADE. Só corta um trecho FINAL que
 * bate linha a linha com o COMEÇO de uma mensagem que já está nesta OS. Texto novo
 * nunca casa com nada e nunca é tocado — a função é segura por construção, e é por
 * isso que ela vale mais que mais um marcador.
 *
 * Os dois mínimos existem para o mesmo fim: "Ciente." repetido de uma resposta para
 * a outra não é citação, é educação. Sem eles, uma linha curta coincidente cortaria
 * conteúdo de verdade — que é o único jeito de esta função causar dano.
 */
export function cortarTrechoJaConhecido(novo, anteriores = [], opcoes = {}) {
  const minimoDeCaracteres = Number(opcoes.minimoDeCaracteres ?? 60);
  const minimoDeLinhas = Number(opcoes.minimoDeLinhas ?? 2);

  const texto = String(novo || '').replace(/\r\n/g, '\n');
  if (!texto.trim()) return texto;

  const chave = linha => linha.trim().replace(/\s+/g, ' ').toLowerCase();
  const linhas = texto.split('\n');
  // Guarda o índice ORIGINAL de cada linha com conteúdo: o corte acontece no texto
  // cru, para não reescrever espaçamento que não é problema nosso.
  const cheias = linhas
    .map((linha, indice) => ({ indice, valor: chave(linha) }))
    .filter(item => item.valor);
  if (cheias.length === 0) return texto;

  const conhecidos = (Array.isArray(anteriores) ? anteriores : [])
    .map(item => String(item || '').replace(/\r\n/g, '\n').split('\n').map(chave).filter(Boolean))
    .filter(lista => lista.length >= minimoDeLinhas);
  if (conhecidos.length === 0) return texto;

  // Começa em 1: a primeira linha nunca é cortada. Uma resposta que fosse SÓ a
  // citação viraria mensagem vazia, e vazio some da tela — perder é pior que repetir.
  for (let inicio = 1; inicio < cheias.length; inicio += 1) {
    const restante = cheias.slice(inicio);
    for (const anterior of conhecidos) {
      let casadas = 0;
      let tamanho = 0;
      while (
        casadas < anterior.length &&
        casadas < restante.length &&
        restante[casadas].valor === anterior[casadas]
      ) {
        tamanho += anterior[casadas].length;
        casadas += 1;
      }
      if (casadas >= minimoDeLinhas && tamanho >= minimoDeCaracteres) {
        return linhas.slice(0, cheias[inicio].indice).join('\n').trimEnd();
      }
    }
  }

  return texto;
}

// ENC:/Fw:/Fwd: como PRIMEIRO prefixo, depois de um "[SEDE]" ou "Título:" na frente
// (a Triagem monta "[DL] ENC: …"). "Re: Fwd: …" é resposta a um encaminhamento: o
// texto é de quem respondeu, e o corpo dele cai na regra de baixo se trouxer a conversa.
// RV (es), TR (fr), WG (de) e "ENC." chegam de cliente em outra língua; ':' de largura
// cheia, de teclado asiático.
const ASSUNTO_DE_ENCAMINHAMENTO =
  /^\s*(?:[[(][^\])]*[\])]\s*)*(?:(?:t[ií]tulo|assunto|subject)\s*:\s*)*(?:fw|fwd|enc\.?|rv|tr|wg)\s*[:：]/i;

/**
 * A mensagem entrega a conversa de OUTRAS pessoas — um encaminhamento.
 *
 * ⚠️ O CORPO DE UM ENCAMINHAMENTO É SÓ DA EQUIPE (decisão do dono, 04/12/2026). Quem
 * encaminha entrega a conversa inteira: nomes, telefones, valores, o que a direção
 * disse. Como `customer` público, tudo isso saía na página de acompanhamento, que é
 * um link que se repassa. O assunto pega o encaminhamento do Outlook, que vem sem
 * marcador; o corpo pega o do Gmail com assunto reescrito — pela MESMA regra que faz
 * `extractInboundMessageBody` colar a conversa no texto, para que tudo o que ele cola
 * caia aqui.
 */
export function ehEncaminhamento(message) {
  if (ASSUNTO_DE_ENCAMINHAMENTO.test(String(message?.subject || ''))) return true;
  const texto = String(message?.text || '').trim();
  const corpo = texto || stripHtml(message?.html);
  // Corpo que COMEÇA com "De:/Enviado:/Para:/Assunto:" é o Outlook encaminhando sem
  // escrever nada: o cabeçalho sai no extrator e o texto do terceiro ficava público.
  if (corpo && stripLeadingForwardHeader(corpo) !== corpo) return true;
  // Sem text/plain, `stripHtml` achata tudo numa linha e o marcador nunca fica sozinho
  // nela: procura no meio. Sem profundidade de citação para medir, erra para o lado
  // da equipe.
  if (!texto ? MARCADOR_NO_HTML.test(corpo) : Boolean(extractForwardedMessageBody(texto))) return true;
  // Conferência NA SAÍDA: se o texto que vai para a OS ainda carrega um cabeçalho de
  // e-mail ("De:… Assunto:") ou um marcador que o extrator não conhece, é conversa de
  // outros que passou. Pega o que a entrada não lista: Apple Mail em inglês ("Begin
  // forwarded message"), Gmail em alemão, Outlook só-HTML com prefácio (seguranca, E3-a,
  // 07/12/2026). Erra para o lado da equipe: a resposta do Outlook só-HTML, que deixa a
  // citação inteira passar, também fica interna.
  return CONVERSA_NO_TEXTO.some(re => re.test(extractInboundMessageBody(message?.text, message?.html)));
}

const CONVERSA_NO_TEXTO = [
  /\b(?:de|from|von)\s*:[\s\S]{0,300}?\b(?:assunto|subject|betreff)\s*:/i,
  /begin forwarded message|in[ií]cio da mensagem encaminhada|weitergeleitete nachricht|mensaje reenviado|message transf[ée]r[ée]/i,
];

const MARCADOR_NO_HTML =
  /--\s*(?:forwarded (?:message|conversation)|mensagem encaminhada|conversa encaminhada)\s*-{2,}/i;

export function extractInboundMessageBody(textValue, htmlValue) {
  const candidates = [String(textValue || '').trim(), stripHtml(htmlValue)].filter(Boolean);
  for (const raw of candidates) {
    // Cabecalho de encaminhamento sobrando no topo sai antes de tudo: ele nao e
    // conteudo em nenhuma das ramificacoes abaixo.
    const candidate = stripLeadingForwardHeader(raw);

    const forwarded = extractForwardedMessageBody(candidate);
    if (forwarded) {
      // Sem `stripSignature` aqui: o prefacio ja saiu limpo de dentro do extrator,
      // e aplicar o corte de despedida sobre o conjunto derrubaria a conversa
      // encaminhada na primeira "Atenciosamente" de qualquer participante.
      const cleanedForwarded = tidyInboundText(stripSystemEcho(forwarded));
      if (cleanedForwarded) return cleanedForwarded;
      if (forwarded) return tidyInboundText(forwarded);
    }
    // `sanitizeInboundLines` tambem aqui: nenhum corpo de OS deve carregar endereco,
    // e o caminho sem encaminhamento nao redigia nada — a citacao inline
    // ("Em … Fulano <f@exemplo.com.br> escreveu:") entrava inteira.
    const stripped = tidyInboundText(
      sanitizeInboundLines(stripSystemEcho(stripSignature(stripQuotedReply(candidate))))
    );
    if (stripped) return stripped;
    const plain = tidyInboundText(sanitizeInboundLines(stripSystemEcho(stripSignature(candidate))));
    if (plain) return plain;
  }
  return '';
}
