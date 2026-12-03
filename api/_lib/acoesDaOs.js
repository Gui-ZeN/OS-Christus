import { ETAPA, etapaConhecida, etapaDe } from './etapas.js';

/**
 * AS AÇÕES DA OS — `POST /api/tickets?route=acao` (F2.0, 02/12/2026).
 *
 * Até aqui a troca de etapa era um PATCH com o documento montado pela tela: o servidor
 * recebia "status: X" e um histórico pronto, e tinha de adivinhar a intenção. A ação diz
 * o que a pessoa quer ("trocar a etapa para Y, por este motivo") e o servidor decide o
 * resto sobre o estado que ele mesmo lê.
 *
 * ⚠️ SEM IMPORT DE SERVIDOR (lição do `avisoAoSolicitante.js`): a tela vai importar esta
 * tabela para saber o que oferecer, e um `firebase-admin` puxado por tabela derruba a
 * página no navegador. Só `etapas.js`, que não importa nada.
 *
 * ⚠️ `Map`, NÃO OBJETO LITERAL (seguranca, R2): `ACOES['constructor']` existe em todo
 * objeto, e `ACOES['__proto__']` também. Com Map a comparação é exata e não há herança.
 */
export const ACOES_DA_OS = new Map([
  ['trocar-etapa', Object.freeze({ papeis: Object.freeze(['Admin', 'Gestor']) })],
]);

/** A ação pelo nome EXATO, ou `null`. Nada de normalizar: apelido é outra ação. */
export function acaoDaOs(nome) {
  return typeof nome === 'string' && ACOES_DA_OS.has(nome) ? ACOES_DA_OS.get(nome) : null;
}

export function podeExecutarAcao(nome, papel) {
  const acao = acaoDaOs(nome);
  return Boolean(acao) && typeof papel === 'string' && acao.papeis.includes(papel);
}

// ── Formatos fechados ────────────────────────────────────────────────────────────

/** `OS-0100`. Sem isto, `OS-1/historyEntries/x` virava um caminho válido no Firestore. */
export function idDaOsValido(id) {
  return typeof id === 'string' && /^OS-\d{1,12}$/.test(id);
}

/**
 * A chave de idempotência: `etapa-<uuid>` em minúsculas (o `crypto.randomUUID()` do
 * navegador). Formato fechado porque ela vira o id da entrada de histórico, e o escritor
 * do histórico faz merge: uma chave igual ao id de outra entrada a sobrescreveria.
 */
const CHAVE_DA_ACAO = /^etapa-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function chaveDaAcaoValida(chave) {
  return typeof chave === 'string' && CHAVE_DA_ACAO.test(chave);
}

const ETAPAS_DE_DESTINO = Object.freeze(Object.values(ETAPA));

/** Igualdade exata com uma das oito etapas. O `etapaDe` tolerante é para LER o banco. */
export function etapaDeDestinoValida(etapa) {
  return typeof etapa === 'string' && ETAPAS_DE_DESTINO.includes(etapa);
}

// ── O motivo ─────────────────────────────────────────────────────────────────────

/**
 * As seis etapas operacionais, na ordem, e para onde a última anda. "Seguinte" só existe
 * aqui: Concluída e Cancelada não têm seguinte, e status fora do mapa também não — senão
 * `indexOf` devolveria -1 e o "seguinte" de um status desconhecido seria Nova OS.
 */
const OPERACIONAIS = [
  ETAPA.NOVA,
  ETAPA.ANALISE,
  ETAPA.ORCAMENTO,
  ETAPA.CONTRATACAO,
  ETAPA.AGUARDANDO_EXECUCAO,
  ETAPA.EXECUCAO,
];

/** A etapa uma casa adiante do status GRAVADO, ou `null`. */
export function etapaSeguinte(status) {
  if (!etapaConhecida(status)) return null;
  const indice = OPERACIONAIS.indexOf(etapaDe(status));
  if (indice < 0) return null;
  return OPERACIONAIS[indice + 1] || ETAPA.CONCLUIDA;
}

/**
 * Avançar uma casa é o caminho normal e não pede explicação. Pedem: voltar, pular,
 * cancelar e sair de Concluída/Cancelada (reabrir) — é o que alguém vai querer entender
 * depois, olhando a OS.
 */
export function motivoExigido(statusAtual, etapaDestino) {
  const atual = etapaDe(statusAtual);
  if (atual === ETAPA.CONCLUIDA || atual === ETAPA.CANCELADA) return true;
  if (etapaDestino === ETAPA.CANCELADA) return true;
  return etapaSeguinte(statusAtual) !== etapaDestino;
}

export const MAX_MOTIVO = 500;

// Controle C0 (menos \n), DEL e C1; e os de direção (bidi), que fazem "exe.png" parecer
// "png.exe". Recusados, não limpos: limpar esconderia a tentativa.
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/;
const BIDI = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
// Invisíveis que não mudam o sentido: saem. O NBSP vira espaço comum.
const INVISIVEIS = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

/**
 * O motivo digitado, conferido.
 * @returns {{ motivo: string | null } | { erro: string }}  `null` = não informado
 */
export function lerMotivo(valor) {
  if (valor === undefined || valor === null) return { motivo: null };
  if (typeof valor !== 'string') return { erro: 'O motivo precisa ser texto.' };
  if (CONTROLE.test(valor) || BIDI.test(valor)) {
    return { erro: 'O motivo tem caracteres não permitidos.' };
  }
  const limpo = valor.replace(INVISIVEIS, '').replace(/\u00A0/g, ' ').trim();
  if (!limpo) return { motivo: null };
  if ([...limpo].length > MAX_MOTIVO) {
    return { erro: `O motivo passa de ${MAX_MOTIVO} caracteres.` };
  }
  return { motivo: limpo };
}
