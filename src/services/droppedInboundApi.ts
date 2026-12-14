import { getAuthenticatedActorHeaders } from './actorHeaders';
import { ApiError } from './apiClient';

/**
 * Mensagens que entraram por e-mail e não casaram com OS nenhuma.
 *
 * Vinte e três sumiram em silêncio antes desta fila existir — todas `Re:` de
 * conversas reais, a mesma thread voltando semana após semana enquanto quem
 * escreveu achava que tinha avisado.
 */
export interface AnexoDaFila {
  id: string;
  name: string;
  contentType?: string | null;
  size?: number | null;
}

export interface DroppedInboundItem {
  id: string;
  fromEmail: string | null;
  subject: string;
  text: string;
  attachmentCount: number;
  /** Por que caiu na fila; `remetente-desconhecido` vem com a OS citada. */
  reason?: string | null;
  citedTicketId?: string | null;
  /** A OS apagada da conversa, quando o motivo é `os-apagada` (F3.6). */
  deletedTicketId?: string | null;
  /** A conversa do Gmail: as irmãs na fila têm o mesmo (F3.6). */
  threadId?: string | null;
  /** Anexos já guardados (mensagens novas), só METADADOS. Vazio = entrou antes da fila guardar. */
  attachments?: AnexoDaFila[];
  receivedAt: string | null;
  createdAt: string | null;
}

/**
 * ⚠️ O ERRO LEVA O STATUS (F3.6): a Triagem decide pelo 409 ("outra pessoa já
 * resolveu") e mostra o texto do servidor (403 de território, 404). Era um `Error` cru,
 * e o `mensagemDeErro` o trocava pela frase genérica.
 */
async function pedir<T>(init: RequestInit, query = ''): Promise<T> {
  const res = await fetch(`/api/mail?route=dropped-inbound${query}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(await getAuthenticatedActorHeaders()) },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) {
    throw new ApiError(json?.error || 'Falha ao falar com a fila de mensagens.', res.status);
  }
  return json as T;
}

/**
 * A fila e as sedes que ESTA pessoa pode escolher como destino.
 *
 * ⚠️ AS SEDES VÊM DO SERVIDOR, não do catálogo do cliente. O seletor listava as 23
 * sedes do catálogo para qualquer Gestor — a Thais tem acesso a 6 —, e criar a OS
 * numa sede fora do território a fazia nascer invisível para quem a criou. Território
 * se resolve por região OU por sede, e quem sabe essa regra é `buildAllowedScope`;
 * refazê-la aqui seria uma segunda implementação da mesma coisa.
 *
 * `truncado`: o servidor parou no teto de pendentes (F3.6, D2) e há mais do que veio.
 */
export async function fetchDroppedInbound(): Promise<{ items: DroppedInboundItem[]; sedes: string[]; truncado: boolean }> {
  const json = await pedir<{ items: DroppedInboundItem[]; sedes?: string[]; truncado?: boolean }>({ method: 'GET' });
  return { items: json.items || [], sedes: json.sedes || [], truncado: Boolean(json.truncado) };
}

/**
 * Quantas a Triagem mostraria para ESTA pessoa (F3.6, rota 3): o número do menu do topo.
 * `truncado`: o servidor parou no teto, e o menu mostra "300+".
 */
export async function contarPendentesDaTriagem(): Promise<{ pendentes: number; truncado: boolean }> {
  const json = await pedir<{ pendentes?: number; truncado?: boolean }>({ method: 'GET' }, '&contar=1');
  return { pendentes: Number(json.pendentes || 0), truncado: Boolean(json.truncado) };
}

/**
 * Uma OS sugerida para receber a mensagem (F3.6, rota 4). O servidor já filtrou pelo
 * escopo de quem pergunta: OS fora dele não vem, nem denuncia que existe. Projeção
 * fechada: só os campos de lista.
 */
export interface OsCandidata {
  id: string;
  subject: string;
  sede: string;
  /** Já no vocabulário das seis etapas (`etapaDe`). */
  etapa: string;
}

/** As sugestões para a mensagem `id` e, com `q`, a busca por número ou assunto. */
export async function buscarOsCandidatas(id: string, q = '', signal?: AbortSignal): Promise<OsCandidata[]> {
  const query = `&candidatas=${encodeURIComponent(id)}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`;
  const json = await pedir<{ candidatas?: OsCandidata[] }>({ method: 'GET', signal }, query);
  return Array.isArray(json.candidatas) ? json.candidatas : [];
}

/**
 * ⚠️ A COMBINAR COM O SERVIDOR (F3.6, rota 2): o anexo da fila não tem OS, e o
 * `/api/attachments` de hoje exige `ticketId`. A tela pede pelo id da mensagem e o id do
 * anexo (nunca pelo caminho no bucket) e recebe os bytes com o login de quem pede; o
 * visualizador global abre o endereço local (`blob:`). Trocar a rota é trocar esta linha.
 */
let ultimoAnexo: string | null = null;
export async function abrirAnexoDaFila(itemId: string, anexoId: string): Promise<string> {
  const query = new URLSearchParams({ route: 'dropped-inbound', item: itemId, anexo: anexoId });
  const res = await fetch(`/api/mail?${query.toString()}`, {
    headers: await getAuthenticatedActorHeaders(),
    cache: 'no-store',
  });
  if (!res.ok) {
    const json = await res.json().catch(() => null);
    throw new ApiError(json?.error || 'Não foi possível abrir o anexo.', res.status);
  }
  soltarAnexoDaFila();
  ultimoAnexo = URL.createObjectURL(await res.blob());
  return ultimoAnexo;
}

/**
 * Solta o arquivo da memória da aba. ⚠️ Chamado ao FECHAR o visualizador (e ao sair da
 * Triagem), não só ao abrir o próximo: um atestado ou PDF aberto ficava preso na aba
 * até ela fechar (seguranca, F3.6).
 */
export function soltarAnexoDaFila() {
  if (ultimoAnexo) URL.revokeObjectURL(ultimoAnexo);
  ultimoAnexo = null;
}

/**
 * O que o servidor varreu junto com a mensagem escolhida.
 *
 * `irmasVinculadas` é quantas OUTRAS mensagens da mesma conversa foram para a mesma
 * OS. A tela precisa deste número: sem ele, a fila encolhe mais do que o clique
 * explica e parece defeito.
 */
export interface ResultadoDaFila {
  ticketId: string;
  irmasVinculadas: number;
}

/** Anexa a mensagem — e as irmãs da mesma conversa — ao histórico de uma OS. */
export async function linkDroppedInbound(id: string, ticketId: string): Promise<ResultadoDaFila> {
  const json = await pedir<{ ticketId: string; irmasVinculadas?: number }>({
    method: 'POST',
    body: JSON.stringify({ id, action: 'vincular', ticketId }),
  });
  return { ticketId: json.ticketId || ticketId, irmasVinculadas: Number(json.irmasVinculadas || 0) };
}

/**
 * Cria uma OS nova a partir da mensagem.
 *
 * Só a SEDE é pedida: era exatamente o que faltava para a mensagem virar OS sozinha.
 * O resto (número, token, anexos, cópia, detecção de água, e-mail de confirmação)
 * passa pelo mesmo caminho de sempre — segundo botão não é segundo fluxo.
 */
export async function createTicketFromDropped(id: string, sede: string): Promise<ResultadoDaFila> {
  const json = await pedir<{ ticketId: string; irmasVinculadas?: number }>({
    method: 'POST',
    body: JSON.stringify({ id, action: 'criar', sede }),
  });
  return { ticketId: json.ticketId, irmasVinculadas: Number(json.irmasVinculadas || 0) };
}

/**
 * Tira da fila sem anexar a nada.
 *
 * Existe porque nem toda mensagem perdida é trabalho: propaganda, resposta
 * automática, conversa que não era pedido. Sem esta saída, a fila encheria de coisa
 * que ninguém quer resolver e as pessoas parariam de olhar — que é exatamente o
 * problema que ela veio resolver.
 */
export async function dismissDroppedInbound(id: string): Promise<void> {
  await pedir({ method: 'POST', body: JSON.stringify({ id, action: 'descartar' }) });
}
