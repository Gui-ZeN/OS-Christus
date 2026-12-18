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
  // F2.2a: o papel da AÇÃO é o mais largo dos modos; o do modo é conferido em
  // `MODOS_DE_ESCRITA`, também antes de ler a OS.
  ['escrever', Object.freeze({ papeis: Object.freeze(['Admin', 'Gestor']) })],
  // F3.5: o aceite da triagem (a ÚNICA saída de Nova OS além do cancelamento) e a correção
  // do local depois dele.
  ['aceitar', Object.freeze({ papeis: Object.freeze(['Admin', 'Gestor']) })],
  ['corrigir-local', Object.freeze({ papeis: Object.freeze(['Admin', 'Gestor']) })],
]);

/** A ação pelo nome EXATO, ou `null`. Nada de normalizar: apelido é outra ação. */
export function acaoDaOs(nome) {
  return typeof nome === 'string' && ACOES_DA_OS.has(nome) ? ACOES_DA_OS.get(nome) : null;
}

export function podeExecutarAcao(nome, papel) {
  const acao = acaoDaOs(nome);
  return Boolean(acao) && typeof papel === 'string' && acao.papeis.includes(papel);
}

/**
 * ⚠️ O `codigo` DE TODA RECUSA DA AÇÃO (F2.0b, 03/12/2026) → o HTTP com que ele sai.
 *
 * A recusa responde `{ ok: false, codigo, error }`: `error` é frase para gente, `codigo` é
 * o que a TELA usa para decidir (recarregar, pedir motivo, pedir classificação). Sucesso é
 * `{ ok: true, ticket, repetida?, avisoDeEtapa? }`.
 *
 * O mesmo código vai para a auditoria (`tickets.acao.rejected`, `before.motivo`), com UMA
 * exceção: fora do escopo responde `nao-encontrada`, igual a inexistente (R3), e só a
 * auditoria registra `fora-do-escopo`. Um código próprio na resposta seria o oráculo que
 * o R3 fechou.
 *
 * Sem `codigo`, tratar pelo HTTP: 401 (token — renovar e tentar de novo), 403 da autenticação
 * (cadastro ausente, inativo, ou papel fora de Admin/Gestor/Usuario — "Papel sem acesso."),
 * corpo ilegível e 5xx. Esses saem antes da ação ou fora dela (`requireAuthenticatedUser`,
 * `sendError`).
 */
export const CODIGOS_DE_RECUSA_DA_ACAO = Object.freeze({
  'metodo-nao-permitido': 405, // só POST
  'acao-desconhecida': 400,
  papel: 403, // o papel do token não executa esta ação
  'id-invalido': 400,
  'chave-invalida': 400, // fora do formato da ação: etapa-<uuid> ou nota-<uuid>
  'dados-invalidos': 400,
  'etapa-invalida': 400,
  'de-invalido': 400,
  'motivo-invalido': 400, // caractere proibido ou longo demais
  'classificacao-invalida': 400, // forma errada
  'data-invalida': 400, // não é texto
  'destinatarios-invalidos': 400,
  'nao-encontrada': 404, // inexistente OU fora do escopo (R3)
  'chave-em-uso': 409, // a chave já foi usada em OUTRO pedido: gere outra
  'etapa-mudou': 409, // `de` não é mais a etapa atual: recarregar antes de decidir
  'mesma-etapa': 409,
  'motivo-ausente': 400, // voltar, cancelar e reabrir pedem motivo
  'sem-classificacao': 409, // de Orçamento em diante: classificar o serviço
  'classificacao-fora-do-catalogo': 400,
  'sem-local': 409, // a OS não tem ambiente e andar: informe `local` para avançar (sai antes de sem-classificacao)
  'local-invalido': 400, // `local` que não é objeto; por dentro, os códigos do aceite (ambiente-, andar-, detalhe-)
  'data-sem-abertura': 400,
  'data-da-etapa-invalida': 400, // futura, antes da abertura ou da etapa atual
  // Inalcançável hoje (Admin/Gestor têm transição livre e o destino é sempre canônico);
  // fica para a resposta nunca sair sem código se a regra de transição apertar.
  'transicao-nao-permitida': 409,
  // ── escrever (F2.2a) ──
  'modo-invalido': 400, // fora de interna | solicitante, sem normalizar
  'texto-invalido': 400, // não é texto, tem caractere proibido ou passa do teto
  'texto-vazio': 400, // sem texto e sem anexo
  'anexo-invalido': 400, // forma, caminho, nome, ou o arquivo não está no bucket
  'anexos-demais': 400, // mais que MAX_ANEXOS_DA_NOTA
  // ── escrever ao solicitante pela fila (F2.2b-1) ──
  'limite-de-respostas': 429, // 21ª resposta ao solicitante da mesma pessoa em 10 min; nada gravado
  // ── aceitar / corrigir-local (F3.5) ──
  'use-aceitar': 409, // trocar-etapa saindo de Nova OS para outra que não Cancelada: use a ação aceitar
  'equipe-ausente': 400,
  'equipe-invalida': 400, // fora das equipes ativas de `teams`, igualdade exata
  'urgencia-invalida': 400, // fora de Urgente | Alta | Trivial, sem normalizar
  'ambiente-invalido': 400, // 1..5 ids de AMBIENTES, sem repetição (localDaOs.js)
  'andar-invalido': 400, // id de ANDARES; nao-se-aplica ⇔ todos os ambientes sem andar
  'detalhe-obrigatorio': 400, // "Outro" sem detalhe
  'detalhe-invalido': 400, // não é texto, tem quebra/controle/bidi, ou passa de 200
  'terceiro-invalido': 400, // forma, inexistente, inativo, ou com equipe interna
  'avisar-invalido': 400, // avisar que não é booleano
});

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

/**
 * As chaves das ações da F3.5: `aceite-<uuid>` e `local-<uuid>`, minúsculas. Prefixos
 * PRÓPRIOS pelo mesmo motivo do `nota-`: a chave vira o id da entrada de histórico, e com
 * prefixos distintos uma ação nunca alcança a entrada da outra.
 */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CHAVE_DO_ACEITE = new RegExp(`^aceite-${UUID}$`);
const CHAVE_DO_LOCAL = new RegExp(`^local-${UUID}$`);
export function chaveDoAceiteValida(chave) {
  return typeof chave === 'string' && CHAVE_DO_ACEITE.test(chave);
}
export function chaveDoLocalValida(chave) {
  return typeof chave === 'string' && CHAVE_DO_LOCAL.test(chave);
}

/** As urgências da OS, por igualdade exata (`'alta'` e `' Alta'` são recusadas). */
const URGENCIAS = new Set(['Urgente', 'Alta', 'Trivial']);
export function urgenciaValida(valor) {
  return typeof valor === 'string' && URGENCIAS.has(valor);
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
 * Andar PARA A FRENTE não pede explicação — uma casa ou várias, até Concluída. Pedem:
 * voltar, cancelar e sair de Concluída/Cancelada (reabrir) — é o que alguém vai querer
 * entender depois, olhando a OS. Status fora do mapa também pede: não há "frente" nele.
 *
 * ⚠️ PULAR ADIANTE EXIGIA MOTIVO ATÉ 08/12 (decisão do dono): o pulo é o caminho comum —
 * 75% das saídas de Em análise foram direto a Encerrada (medido em ago/2026) — e o motivo
 * obrigatório ali vira "serviço feito" toda vez, o texto de fachada que ninguém lê. Os
 * marcos já mostram o que foi pulado.
 */
export function motivoExigido(statusAtual, etapaDestino) {
  if (!etapaConhecida(statusAtual)) return true;
  const atual = etapaDe(statusAtual);
  if (atual === ETAPA.CONCLUIDA || atual === ETAPA.CANCELADA) return true;
  if (etapaDestino === ETAPA.CANCELADA) return true;
  const frente = [...OPERACIONAIS, ETAPA.CONCLUIDA];
  const para = frente.indexOf(etapaDestino);
  return para < 0 || para < frente.indexOf(atual);
}

/**
 * A TROCA DE ETAPA PEDE O LOCAL (dono, 18/12/2026)? Só a OS que saiu de Nova OS antes do
 * Triar (F3.5) não tem Ambiente e Andar; ela ganha ao AVANÇAR ou concluir. Voltar, cancelar
 * e reabrir não pedem (os mesmos destinos que pedem motivo): ali a pessoa está desfazendo.
 * Não é trava: a OS sem local não vira "Travada" na lista.
 */
export function pedeLocal(ticket, etapaDestino) {
  const temLocal = Array.isArray(ticket?.ambientes) && ticket.ambientes.length > 0 && Boolean(ticket.andar);
  return !temLocal && !motivoExigido(ticket?.status, etapaDestino);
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

// ── escrever (F2.2a, 03/12/2026) ─────────────────────────────────────────────────

/**
 * OS DOIS MODOS DE ESCREVER NA OS, e o que cada um grava. O terceiro, a mensagem à
 * Diretoria (`channel: 'director'`), saiu com o papel Diretor (decisão do dono, 04/12/2026):
 * pedir esse modo é `modo-invalido`. As entradas antigas dele continuam no histórico, como
 * internas.
 *
 * `entrada` é decidida AQUI, nunca pelo corpo (seguranca, M8): tipo, visibilidade e
 * canal forjados no pedido não chegam ao banco. `solicitante` é a única que sai no
 * acompanhamento público (`tech` + `public`).
 *
 * `textoSoComAnexo`: a frase que a tela já gravava quando a pessoa só anexava. Sem texto,
 * a linha pública não apareceria no acompanhamento (ele pula entrada sem texto).
 *
 * ⚠️ `Map`, como `ACOES_DA_OS`: `MODOS['__proto__']` existe em objeto literal.
 */
const PAPEIS_DA_EQUIPE = Object.freeze(['Admin', 'Gestor']);
export const MODOS_DE_ESCRITA = new Map([
  ['interna', Object.freeze({
    papeis: PAPEIS_DA_EQUIPE,
    entrada: Object.freeze({ type: 'internal', visibility: 'internal' }),
    textoSoComAnexo: 'Mensagem interna enviada com anexo.',
  })],
  ['solicitante', Object.freeze({
    papeis: PAPEIS_DA_EQUIPE,
    entrada: Object.freeze({ type: 'tech', visibility: 'public', channel: 'public' }),
    textoSoComAnexo: 'Mensagem enviada com anexo.',
  })],
]);

/** O modo pelo nome EXATO, ou `null`. `' interna'` e `'Solicitante'` são outro modo. */
export function modoDeEscrita(nome) {
  return typeof nome === 'string' && MODOS_DE_ESCRITA.has(nome) ? MODOS_DE_ESCRITA.get(nome) : null;
}

export function podeEscreverNoModo(nome, papel) {
  const modo = modoDeEscrita(nome);
  return Boolean(modo) && typeof papel === 'string' && modo.papeis.includes(papel);
}

/**
 * A chave do `escrever`: `nota-<uuid>` em minúsculas. Prefixo PRÓPRIO, diferente do
 * `etapa-` da troca: a chave vira o id da entrada, e com prefixos distintos uma ação
 * nunca alcança a entrada da outra — nem `avaliacao-`, `dropped-`, `dup-` do servidor.
 */
const CHAVE_DA_NOTA = /^nota-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function chaveDaNotaValida(chave) {
  return typeof chave === 'string' && CHAVE_DA_NOTA.test(chave);
}

/** Teto do texto (decisão do Chefe, 03/12). Acima dele é recusa, nunca corte. */
export const MAX_TEXTO_DA_NOTA = 5000;

/**
 * O texto da nota, conferido (seguranca, M6). Mesmas classes do motivo, com duas
 * diferenças: o teto, e a quebra de linha do Outlook (`\r\n`, `\r`) e o `\t` colados são
 * NORMALIZADOS antes da recusa — são o texto normal de quem cola um e-mail.
 * @returns {{ texto: string } | { erro: string }}  `''` = sem texto
 */
export function lerTextoDaNota(valor) {
  if (valor === undefined || valor === null) return { texto: '' };
  if (typeof valor !== 'string') return { erro: 'O texto precisa ser texto.' };
  const normalizado = valor.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  if (CONTROLE.test(normalizado) || BIDI.test(normalizado)) {
    return { erro: 'O texto tem caracteres não permitidos.' };
  }
  const limpo = normalizado.replace(INVISIVEIS, '').replace(/\u00A0/g, ' ').trim();
  if ([...limpo].length > MAX_TEXTO_DA_NOTA) {
    return { erro: `O texto passa de ${MAX_TEXTO_DA_NOTA} caracteres.` };
  }
  return { texto: limpo };
}

/** O mesmo teto do upload em lote (`MAX_ATTACHMENTS` de tickets.js e mail.js). */
export const MAX_ANEXOS_DA_NOTA = 10;
const MAX_NOME_DO_ANEXO = 180;

/**
 * Os anexos da nota, conferidos na FORMA (seguranca, M4). O arquivo já subiu pelo
 * `/api/attachments`; daqui só se lê `path` e `name`. Todo o resto do objeto
 * (`driveFileId`, `archived`, `url`, `attachmentPath`, `signedFilePath`, `contentType`,
 * `size`…) é ignorado: o servidor remonta o anexo a partir do bucket.
 *
 * O caminho é o EXATO que o upload de mensagem produz, desta OS, num dos dois canais (a
 * imagem colada sobe com o canal do modo daquele momento, então qualquer um vale). O canal
 * `director` saiu com a mensagem à Diretoria (04/12/2026): o upload não o aceita mais. O nome
 * do arquivo segue o que `slugFilename` deixa — sem `..`, `%`, `\`, espaço ou barra.
 *
 * Repetido sai (vale o primeiro). Se o arquivo EXISTE no bucket é conferido depois do
 * escopo, na transação: aqui seria um oráculo sobre a pasta de uma OS alheia.
 * @returns {{ anexos: {path: string, name: string}[] } | { codigo: string, erro: string }}
 */
export function lerAnexosDaNota(valor, idDaOs) {
  if (valor === undefined || valor === null) return { anexos: [] };
  if (!Array.isArray(valor)) return { codigo: 'anexo-invalido', erro: 'anexos precisa ser uma lista.' };
  if (valor.length > MAX_ANEXOS_DA_NOTA) {
    return { codigo: 'anexos-demais', erro: `No máximo ${MAX_ANEXOS_DA_NOTA} anexos por mensagem.` };
  }
  if (!idDaOsValido(idDaOs)) return { codigo: 'anexo-invalido', erro: 'Anexo inválido para esta OS.' };
  const caminhoValido = new RegExp(
    `^attachments/tickets/messages/${idDaOs}/(internal|public)/[A-Za-z0-9][A-Za-z0-9._-]{0,400}$`
  );
  const porCaminho = new Map();
  for (const item of valor) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { codigo: 'anexo-invalido', erro: 'Anexo inválido.' };
    }
    const { path, name } = item;
    if (typeof path !== 'string' || !caminhoValido.test(path)) {
      return { codigo: 'anexo-invalido', erro: 'Anexo inválido para esta OS.' };
    }
    const doCaminho = path.split('/').pop();
    let nome = doCaminho;
    if (name !== undefined && name !== null && name !== '') {
      if (typeof name !== 'string' || CONTROLE.test(name) || BIDI.test(name)) {
        return { codigo: 'anexo-invalido', erro: 'Nome de anexo inválido.' };
      }
      nome = name.replace(INVISIVEIS, '').replace(/\u00A0/g, ' ').trim() || doCaminho;
      if ([...nome].length > MAX_NOME_DO_ANEXO) {
        return { codigo: 'anexo-invalido', erro: `Nome de anexo passa de ${MAX_NOME_DO_ANEXO} caracteres.` };
      }
    }
    if (!porCaminho.has(path)) porCaminho.set(path, { path, name: nome });
  }
  return { anexos: [...porCaminho.values()] };
}
