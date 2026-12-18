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
  /**
   * Ambiente e andar da OS que ainda não os tem, ao avançar ou concluir (18/12/2026). Sem ele
   * o servidor responde 409 `sem-local`; na OS que já tem local, ele é ignorado.
   */
  local?: DadosDaCorrecaoDoLocal;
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

/**
 * `aceitar` (F3.5): a OS sai de Nova OS para Em análise com equipe, urgência e local numa
 * escrita só. O servidor confere tudo contra o vocabulário dele (`api/_lib/localDaOs.js`) e
 * os cadastros (`teams`, `vendors`, catálogo); a linha pública do histórico ele monta SÓ
 * com esse vocabulário (sem o detalhe e sem o motivo). Nenhum e-mail vai no corpo.
 */
export type DadosDoAceite = {
  /** Sempre 'Nova OS': é a etapa que a tela mostrava (outra = 409 `etapa-mudou`). */
  de: 'Nova OS';
  equipe: string;
  urgencia: 'Urgente' | 'Alta' | 'Trivial';
  /** Ids de `AMBIENTES`, 1 a 5. */
  ambientes: string[];
  /** Id de `ANDARES`; `nao-se-aplica` só com todos os ambientes sem andar. */
  andar: string;
  /** Vai para `location` (visível ao solicitante). Obrigatório com `outro`. */
  detalhe?: string;
  /** Ids de `vendors`, só com equipe de terceiros. */
  terceiros?: string[];
  classificacao?: { macroServiceId: string; serviceCatalogId: string };
  data?: string;
  /** Só `true` avisa (padrão: não avisa). */
  avisar?: boolean;
  motivo?: string;
};

/** `corrigir-local` (F3.5, A10): ambiente e andar de uma OS já aceita, com o mesmo validador. */
export type DadosDaCorrecaoDoLocal = { ambientes: string[]; andar: string; detalhe?: string };

export type DadosPorAcao = {
  'trocar-etapa': DadosDaTrocaDeEtapa;
  escrever: DadosDaEscrita;
  aceitar: DadosDoAceite;
  'corrigir-local': DadosDaCorrecaoDoLocal;
};

/** O aviso que a ação enfileirou, ou (aceite com `avisar`) a OS não tem e-mail para avisar. */
export type AvisoDaAcao = AvisoDeEtapa | { semDestinatario: true };

/**
 * O e-mail que a `escrever` no modo `solicitante` enfileirou (F2.2b-1): o item da fila,
 * ou a OS não tem a quem mandar. Ausente no modo `interna`.
 */
export type EmailDaEscrita = { outboxKey: string } | { semDestinatario: true };

export type ResultadoDaAcao =
  | { ok: true; ticket: Ticket; repetida: boolean; avisoDeEtapa?: AvisoDaAcao; email?: EmailDaEscrita }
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
    avisoDeEtapa?: AvisoDaAcao;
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
