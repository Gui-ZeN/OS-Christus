const ATTACHMENT_PATH_KEYS = new Set([
  'path',
  'attachmentPath',
  'signedFilePath',
]);

const ATTACHMENT_NAME_KEYS = [
  'name',
  'filename',
  'attachmentName',
  'signedFileName',
];

const ATTACHMENT_CONTENT_TYPE_KEYS = [
  'contentType',
  'mimeType',
  'signedFileContentType',
];

function firstString(source, keys) {
  for (const key of keys) {
    const value = String(source?.[key] || '').trim();
    if (value) return value;
  }
  return '';
}

export function isAttachmentPathInTicketScope(path, ticketId) {
  const normalizedPath = String(path || '').trim();
  const normalizedTicketId = String(ticketId || '').trim();
  if (!normalizedPath || !normalizedTicketId || normalizedPath.includes('\\')) return false;
  const parts = normalizedPath.split('/');
  return (
    parts.length > 4 &&
    parts[0] === 'attachments' &&
    parts[1] === 'tickets' &&
    parts[3] === normalizedTicketId &&
    parts.every(part => part && part !== '.' && part !== '..')
  );
}

/**
 * QUEM PODE LER UM ANEXO, pelo papel: Admin e Gestor, que operam o fluxo inteiro, sem
 * restrição de pasta (o escopo territorial continua sendo aplicado à parte, por OS).
 *
 * ⚠️ PAPEL FORA DA LISTA NÃO LÊ (04/12/2026, seguranca R6). Até aqui a matriz restringia
 * só o Diretor (lista de pastas) e liberava por omissão qualquer outro papel — inclusive
 * um desconhecido. Com o Diretor aposentado, a regra virou o inverso: só os dois papéis
 * da equipe; o resto recusa. Comparação exata, sem trim.
 *
 * A pasta não decide mais nada aqui (o formato já foi validado por
 * `isAttachmentPathInTicketScope`); os chamadores ainda passam o caminho como 2º
 * argumento, que é ignorado.
 */
export function canRoleReadAttachmentPath(role) {
  return role === 'Admin' || role === 'Gestor';
}

// Campos de um anexo que só o SERVIDOR grava (o job de arquivamento no Drive).
// O download confia em `driveFileId` como o ponteiro do arquivo: se o cliente
// pudesse escrevê-lo, um Gestor plantaria numa OS DELE o id de um arquivo de outra
// OS (outra região) e o proxy entregaria — a service account lê o Drive inteiro.
const SERVER_ONLY_ATTACHMENT_FIELDS = ['driveFileId', 'archived', 'archivedAt'];

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Identidade do anexo = TODAS as chaves de path juntas, não uma delas. Casar por
// qualquer uma deixava o cliente montar `{ path: <messages>, attachmentPath:
// <payments> }`: o pin colava o driveFileId do pagamento, a matriz de papel olhava
// só `messages` e o Diretor (papel aposentado em 04/12/2026) baixava o comprovante.
function attachmentIdentityOf(value) {
  return [...ATTACHMENT_PATH_KEYS]
    .map(key => [key, String(value[key] || '').trim()])
    .filter(([, path]) => path)
    .map(([key, path]) => `${key}=${path}`)
    .join('\n');
}

function indexServerOnlyAttachmentFields(value, index, seen) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (!Array.isArray(value)) {
    const stored = {};
    for (const field of SERVER_ONLY_ATTACHMENT_FIELDS) {
      if (value[field] !== undefined) stored[field] = value[field];
    }
    const identity = attachmentIdentityOf(value);
    if (identity && Object.keys(stored).length > 0 && !index.has(identity)) {
      index.set(identity, stored);
    }
  }
  for (const child of Array.isArray(value) ? value : Object.values(value)) {
    indexServerOnlyAttachmentFields(child, index, seen);
  }
}

function pinValue(value, index) {
  if (Array.isArray(value)) return value.map(item => pinValue(item, index));
  if (!isPlainObject(value)) return value;
  const next = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SERVER_ONLY_ATTACHMENT_FIELDS.includes(key)) continue;
    next[key] = pinValue(entry, index);
  }
  const identity = attachmentIdentityOf(value);
  const stored = identity ? index.get(identity) : undefined;
  return stored ? { ...next, ...stored } : next;
}

/**
 * Descarta `driveFileId`/`archived`/`archivedAt` vindos do cliente em qualquer
 * profundidade do PATCH e devolve, para cada anexo, o valor que JÁ estava gravado
 * na OS para o mesmo conjunto de paths. Anexo arquivado reenviado pela tela continua
 * arquivado; anexo novo nunca nasce apontando para o Drive.
 */
export function pinServerOnlyAttachmentFields(updates, storedTicket) {
  const index = new Map();
  indexServerOnlyAttachmentFields(storedTicket, index, new Set());
  return pinValue(updates, index);
}

/**
 * Há, em QUALQUER profundidade, uma chave que `findAttachmentReference` leria como caminho
 * de anexo (`path`, `attachmentPath`, `signedFilePath`)? Basta a chave existir.
 *
 * F2.2a (ressalva A do seguranca): é a trava do PATCH para entrada NOVA de histórico. Sem
 * ela, `{ meta: { attachmentPath } }` registrava um anexo por fora de `attachments`, e o
 * arquivo passava a contar como "gravado na OS" para o download e para o e-mail.
 */
export function temChaveDeCaminhoDeAnexo(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  if (!Array.isArray(value) && [...ATTACHMENT_PATH_KEYS].some(key => Object.prototype.hasOwnProperty.call(value, key))) {
    return true;
  }
  return (Array.isArray(value) ? value : Object.values(value)).some(child => temChaveDeCaminhoDeAnexo(child, seen));
}

export function findAttachmentReference(value, locator, seen = new Set()) {
  if (!value || typeof value !== 'object') return null;
  if (seen.has(value)) return null;
  seen.add(value);

  if (!Array.isArray(value)) {
    const matchingPathKey = [...ATTACHMENT_PATH_KEYS].find(
      key => String(value[key] || '').trim() === locator.path
    );
    const sourceDriveFileId = String(value.driveFileId || '').trim();
    const driveMatches = !locator.driveFileId || sourceDriveFileId === locator.driveFileId;
    if (matchingPathKey && driveMatches) {
      return {
        path: locator.path,
        driveFileId: sourceDriveFileId || null,
        name: firstString(value, ATTACHMENT_NAME_KEYS) || locator.path.split('/').pop() || 'anexo',
        contentType: firstString(value, ATTACHMENT_CONTENT_TYPE_KEYS) || null,
      };
    }
  }

  const children = Array.isArray(value) ? value : Object.values(value);
  for (const child of children) {
    const match = findAttachmentReference(child, locator, seen);
    if (match) return match;
  }
  return null;
}

