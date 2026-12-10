import { getAuthenticatedActorHeaders } from './actorHeaders';
import { readApiJson, resolveApiError } from './apiClient';
import { hydrateTicket, type AvisoDeEtapa } from './ticketsApi';
import type { Ticket } from '../types';

/**
 * AS AÇÕES DA OS pela tela — `POST /api/tickets?route=acao` (F2.0b, 03/12/2026).
 *
 * A tela diz a INTENÇÃO ("trocar a etapa para Y, por este motivo") e o servidor decide o
 * resto sobre o estado que ele lê. O contrato e as regras estão em `api/_lib/acoesDaOs.js`.
 *
 * ⚠️ NÃO ENGOLE A MENSAGEM DO SERVIDOR. O `updateTicket` devolve só `true/false`, e por
 * isso a trava de classificação (409) chegava à pessoa como "verifique a conexão". Aqui a
 * recusa volta com o `error` que o servidor escreveu, e a tela mostra ele.
 */

export type DadosDaTrocaDeEtapa = {
  /** Uma das oito etapas (`ETAPA` em api/_lib/etapas.js), nunca o status cru. */
  etapa: string;
  /** A etapa que a tela MOSTRAVA quando a pessoa decidiu. Diferente da gravada = 409. */
  de?: string;
  motivo?: string;
  /** Só os ids: os nomes o servidor tira do catálogo. */
  classificacao?: { macroServiceId: string; serviceCatalogId: string };
  /** AAAA-MM-DD em que a OS entrou na etapa. */
  data?: string;
  /** Só `false` cala o aviso ao solicitante. */
  avisar?: boolean;
  destinatarios?: string[];
};

/**
 * `escrever` (F2.2a): nota interna ou resposta ao solicitante (a mensagem à Diretoria saiu
 * em 04/12/2026; o servidor responde 400 ao modo `diretoria`). O
 * servidor monta a entrada (tipo, visibilidade, remetente, hora) e ACRESCENTA os anexos
 * à lista da OS — a tela nunca mais manda a lista inteira.
 */
export type DadosDaEscrita = {
  modo: 'interna' | 'solicitante';
  texto: string;
  /** Só o caminho e o nome: tipo e tamanho o servidor lê do arquivo no bucket. */
  anexos?: Array<{ path: string; name: string }>;
};

type DadosPorAcao = { 'trocar-etapa': DadosDaTrocaDeEtapa; escrever: DadosDaEscrita };

/**
 * O e-mail que a `escrever` no modo `solicitante` enfileirou (F2.2b-1): o item da fila,
 * ou a OS não tem a quem mandar. Ausente no modo `interna`.
 */
export type EmailDaEscrita = { outboxKey: string } | { semDestinatario: true };

export type ResultadoDaAcao =
  | { ok: true; ticket: Ticket; repetida: boolean; avisoDeEtapa?: AvisoDeEtapa; email?: EmailDaEscrita }
  /** `status` 0 = a resposta não chegou (rede). `codigo` pode faltar em servidor antigo. */
  | { ok: false; status: number; codigo: string | null; error: string };

/** A chave de idempotência de UMA tentativa: `<prefixo>-<uuid>`. */
export function novaChave(prefixo: string) {
  return `${prefixo}-${crypto.randomUUID()}`;
}

export async function executarAcao<A extends keyof DadosPorAcao>(
  id: string,
  acao: A,
  chave: string,
  dados: DadosPorAcao[A]
): Promise<ResultadoDaAcao> {
  let response: Response;
  try {
    const headers = await getAuthenticatedActorHeaders();
    response = await fetch('/api/tickets?route=acao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ id, acao, chave, dados }),
    });
  } catch {
    // Não dá para dizer "nada mudou": a gravação pode ter acontecido e só a resposta se
    // perdido. Tentar de novo com a MESMA chave é seguro — o servidor responde `repetida`.
    return {
      ok: false,
      status: 0,
      codigo: null,
      error: 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.',
    };
  }

  const json = await readApiJson<{
    ok?: boolean;
    ticket?: Parameters<typeof hydrateTicket>[0];
    repetida?: boolean;
    avisoDeEtapa?: AvisoDeEtapa;
    email?: EmailDaEscrita;
    codigo?: unknown;
    error?: unknown;
  }>(response);

  if (response.ok && json?.ok && json.ticket) {
    return {
      ok: true,
      ticket: hydrateTicket(json.ticket),
      repetida: json.repetida === true,
      ...(json.avisoDeEtapa ? { avisoDeEtapa: json.avisoDeEtapa } : {}),
      ...(json.email ? { email: json.email } : {}),
    };
  }
  return {
    ok: false,
    status: response.status,
    codigo: typeof json?.codigo === 'string' ? json.codigo : null,
    error: resolveApiError(json, `O servidor recusou a ação (HTTP ${response.status}).`),
  };
}
