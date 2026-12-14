/**
 * O LOCAL DA OS — vocabulário, validação, palpite e nome (F3.5, 14/12/2026).
 *
 * O "Local" antigo (`sector`) diz "E-mail" em 98% das OS: a triagem perguntava o local e a
 * pessoa respondia com o canal. O lugar estava no assunto ("GOTEIRAS TELHADO TEATRO"), e
 * `src/utils/placeTags.ts` o lia de lá para contar repetição. Agora a triagem ESCOLHE o
 * local (`ambientes` + `andar`), com o palpite do assunto pré-marcado, e o servidor grava.
 *
 * ⚠️ SEM IMPORT DE SERVIDOR (lição do `avisoAoSolicitante.js`): a tela importa este módulo
 * (chips do Triar, nome da OS, recorrência), e um `firebase-admin` puxado por ele derruba
 * a página no navegador. Não importa nada.
 *
 * ⚠️ `Map`/`Set` NA CONFERÊNCIA, NUNCA OBJETO LITERAL (seguranca, A7): `x['__proto__']` e
 * `x['constructor']` existem em todo objeto. As listas exportadas são arrays congelados de
 * objetos congelados; os `Map`/`Set` ficam DENTRO do módulo (um `Set` exportado aceitaria
 * `.add()` de quem importa, mesmo congelado).
 */

// ── Vocabulário ──────────────────────────────────────────────────────────────────

/**
 * Os ambientes, NA ORDEM da frequência medida nos assuntos (os 8 primeiros aparecem no
 * Triar; o resto vai em "mais…"). Esta ordem também é a ORDEM CANÔNICA em que a escolha é
 * gravada (A7): `['corredor','sala']` e `['sala','corredor']` gravam igual.
 *
 * `curto` é o que entra no nome da OS ("PQL1 - Telhado/Quadra - …"): o `rotulo` inteiro
 * já tem barra ("Telhado/cobertura") e o nome ficaria ilegível.
 */
export const AMBIENTES = Object.freeze([
  ['sala', 'Sala', 'Sala'],
  ['portao', 'Portão', 'Portão'],
  ['quadra', 'Quadra', 'Quadra'],
  ['telhado', 'Telhado/cobertura', 'Telhado'],
  ['refeitorio', 'Refeitório/cozinha/cantina', 'Refeitório'],
  ['estacionamento', 'Estacionamento', 'Estacionamento'],
  ['fachada', 'Fachada', 'Fachada'],
  ['banheiro', 'Banheiro/vestiário', 'Banheiro'],
  ['corredor', 'Corredor/hall', 'Corredor'],
  ['teatro', 'Teatro/auditório', 'Teatro'],
  ['recepcao', 'Recepção', 'Recepção'],
  ['patio', 'Pátio', 'Pátio'],
  ['laje', 'Laje', 'Laje'],
  ['bosque', 'Bosque/área verde', 'Bosque'],
  ['laboratorio', 'Laboratório', 'Laboratório'],
  ['portaria', 'Portaria/guarita', 'Portaria'],
  ['elevador', 'Elevador', 'Elevador'],
  ['parquinho', 'Parquinho', 'Parquinho'],
  ['clinica', 'Clínica', 'Clínica'],
  ['caixa-dagua', "Caixa d'água", "Caixa d'água"],
  ['biblioteca', 'Biblioteca', 'Biblioteca'],
  ['muro', 'Muro', 'Muro'],
  ['almoxarifado', 'Almoxarifado', 'Almoxarifado'],
  ['escada', 'Escada', 'Escada'],
  ['secretaria', 'Secretaria', 'Secretaria'],
  ['piscina', 'Piscina', 'Piscina'],
  ['coordenacao', 'Coordenação/diretoria/sala dos professores', 'Coordenação'],
  ['area-tecnica', 'Área técnica/casa de máquinas', 'Área técnica'],
  ['calcada', 'Calçada/área externa', 'Calçada'],
  ['sede-inteira', 'Sede inteira / vários locais', 'Sede inteira'],
  ['outro', 'Outro', 'Outro'],
].map(([id, rotulo, curto]) => Object.freeze({ id, rotulo, curto })));

/** Quantos ambientes o Triar mostra antes do "mais…". */
export const AMBIENTES_A_VISTA = 8;

/** No máximo 5 ambientes por OS (contrato F3.5). */
export const MAX_AMBIENTES = 5;

/** `outro` exige o detalhe: sem ele, "Outro" não diz lugar nenhum. */
export const AMBIENTE_OUTRO = 'outro';

/**
 * Ambientes sem andar: quando TODOS os escolhidos estão aqui, o andar é `nao-se-aplica`
 * — sozinho, sem a pessoa escolher (e o Triar nem mostra a pergunta).
 */
export const SEM_ANDAR = Object.freeze([
  'telhado', 'laje', 'patio', 'quadra', 'estacionamento', 'muro', 'fachada', 'portao',
  'bosque', 'piscina', 'parquinho', 'caixa-dagua', 'calcada', 'sede-inteira',
]);

export const ANDAR_NAO_SE_APLICA = 'nao-se-aplica';
export const ANDAR_NAO_INFORMADO = 'nao-informado';

/**
 * Os andares. `oferecido: false` só no `nao-se-aplica`: ele NUNCA é escolha da pessoa, só
 * o valor automático de quando todos os ambientes são sem andar. Sem mezanino e sem
 * subsolo (0 ocorrências medidas nos assuntos).
 */
export const ANDARES = Object.freeze([
  ['terreo', 'Térreo'],
  ...Array.from({ length: 20 }, (_, i) => [String(i + 1), `${i + 1}º`]),
  ['varios', 'Vários andares'],
  [ANDAR_NAO_INFORMADO, 'Não informado no pedido'],
  [ANDAR_NAO_SE_APLICA, 'Não se aplica'],
].map(([id, rotulo]) => Object.freeze({ id, rotulo, oferecido: id !== ANDAR_NAO_SE_APLICA })));

/** Os que o Triar oferece (todos menos `nao-se-aplica`). */
export const ANDARES_OFERECIDOS = Object.freeze(ANDARES.filter(andar => andar.oferecido));

const POR_AMBIENTE = new Map(AMBIENTES.map((ambiente, ordem) => [ambiente.id, { ...ambiente, ordem }]));
const POR_ANDAR = new Map(ANDARES.map(andar => [andar.id, andar]));
const SEM_ANDAR_SET = new Set(SEM_ANDAR);

export function ambienteConhecido(id) {
  return typeof id === 'string' && POR_AMBIENTE.has(id);
}
export function andarConhecido(id) {
  return typeof id === 'string' && POR_ANDAR.has(id);
}
export function ambienteSemAndar(id) {
  return typeof id === 'string' && SEM_ANDAR_SET.has(id);
}
/** Todos os ambientes da lista são sem andar? (lista vazia: não) */
export function todosSemAndar(ambientes) {
  return Array.isArray(ambientes) && ambientes.length > 0 && ambientes.every(ambienteSemAndar);
}
export function rotuloDoAmbiente(id) {
  return ambienteConhecido(id) ? POR_AMBIENTE.get(id).rotulo : null;
}
export function rotuloDoAndar(id) {
  return andarConhecido(id) ? POR_ANDAR.get(id).rotulo : null;
}

/**
 * O andar como frase, para o nome da OS e a linha do histórico: "2º andar", "Térreo",
 * "Vários andares". `nao-informado` e `nao-se-aplica` (e o desconhecido) dão `null`: não
 * dizem onde é, e o nome some com eles.
 */
export function andarParaExibir(id) {
  if (!andarConhecido(id) || id === ANDAR_NAO_INFORMADO || id === ANDAR_NAO_SE_APLICA) return null;
  if (id === 'terreo' || id === 'varios') return POR_ANDAR.get(id).rotulo;
  return `${id}º andar`;
}

/** Os ids na ordem canônica de `AMBIENTES` (os desconhecidos saem). */
export function emOrdemCanonica(ambientes) {
  return (Array.isArray(ambientes) ? ambientes : [])
    .filter(ambienteConhecido)
    .sort((a, b) => POR_AMBIENTE.get(a).ordem - POR_AMBIENTE.get(b).ordem);
}

// ── Validação (seguranca, A7) ────────────────────────────────────────────────────

export const MAX_DETALHE = 200;

// As mesmas classes do motivo (`acoesDaOs.js`), com uma diferença: o detalhe é de UMA
// linha, então `\n`, `\r` e `\t` também são recusados. Recusados, não limpos: limpar
// esconderia a tentativa.
// U+2028/U+2029 (separador de linha e de parágrafo) também quebram a linha (seguranca R1, F3.5).
// eslint-disable-next-line no-control-regex
const CONTROLE_OU_QUEBRA = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;
const BIDI = /[؜‎‏‪-‮⁦-⁩]/;
// Invisíveis que não mudam o sentido: saem. Todo caractere de FORMATO (\p{Cf}: ZWSP, ZWJ,
// BOM, hífen suave…; os bidi já foram recusados antes) e os preenchedores Hangul, que
// "parecem vazio" e deixariam passar um detalhe em branco (seguranca R1, F3.5). O NBSP vira
// espaço comum.
const INVISIVEIS = /[\p{Cf}\u115F\u1160\u3164\uFFA0]/gu;

/**
 * O detalhe do local (texto livre de UMA linha; vai para `location`).
 * Vale para a ação e para o `location` do PATCH (A10).
 * @returns {{ detalhe: string | null } | { erro: string }}  `null` = não informado
 */
export function lerDetalhe(valor) {
  if (valor === undefined || valor === null) return { detalhe: null };
  if (typeof valor !== 'string') return { erro: 'O detalhe do local precisa ser texto.' };
  if (CONTROLE_OU_QUEBRA.test(valor) || BIDI.test(valor)) {
    return { erro: 'O detalhe do local tem caracteres não permitidos (use uma linha só).' };
  }
  const limpo = valor.replace(INVISIVEIS, '').replace(/\u00A0/g, ' ').trim();
  if (!limpo) return { detalhe: null };
  if ([...limpo].length > MAX_DETALHE) {
    return { erro: `O detalhe do local passa de ${MAX_DETALHE} caracteres.` };
  }
  return { detalhe: limpo };
}

/**
 * Ambientes, andar e detalhe, conferidos juntos. Nada é normalizado: `'Sala'`, `' sala'`
 * e `'04'` são recusados, não corrigidos.
 *
 * Regras: `ambientes` é lista de 1 a 5 ids conhecidos, sem repetição (o tamanho é
 * conferido ANTES de iterar); `andar` é id conhecido, e `nao-se-aplica` vale SE E SÓ SE
 * todos os ambientes são sem andar — os dois sentidos recusam, sem corrigir calado;
 * `outro` exige detalhe.
 *
 * @returns {{ local: { ambientes: string[], andar: string, detalhe: string | null } }
 *   | { codigo: 'ambiente-invalido' | 'andar-invalido' | 'detalhe-invalido' | 'detalhe-obrigatorio', erro: string }}
 *   `ambientes` sai na ordem canônica de `AMBIENTES`.
 */
export function lerLocalDaOs({ ambientes, andar, detalhe } = {}) {
  if (!Array.isArray(ambientes) || ambientes.length < 1 || ambientes.length > MAX_AMBIENTES) {
    return { codigo: 'ambiente-invalido', erro: `Escolha de 1 a ${MAX_AMBIENTES} ambientes.` };
  }
  const vistos = new Set();
  for (const id of ambientes) {
    if (!ambienteConhecido(id) || vistos.has(id)) {
      return { codigo: 'ambiente-invalido', erro: 'Ambiente inválido.' };
    }
    vistos.add(id);
  }
  if (!andarConhecido(andar)) return { codigo: 'andar-invalido', erro: 'Andar inválido.' };
  if ((andar === ANDAR_NAO_SE_APLICA) !== todosSemAndar(ambientes)) {
    return {
      codigo: 'andar-invalido',
      erro: andar === ANDAR_NAO_SE_APLICA
        ? 'Algum ambiente escolhido tem andar: informe o andar.'
        : 'Os ambientes escolhidos não têm andar: o andar é "Não se aplica".',
    };
  }
  const lido = lerDetalhe(detalhe);
  if (lido.erro) return { codigo: 'detalhe-invalido', erro: lido.erro };
  if (vistos.has(AMBIENTE_OUTRO) && !lido.detalhe) {
    return { codigo: 'detalhe-obrigatorio', erro: 'Com "Outro", descreva o local no detalhe.' };
  }
  return { local: { ambientes: emOrdemCanonica(ambientes), andar, detalhe: lido.detalhe } };
}

// ── Palpite do assunto ───────────────────────────────────────────────────────────

/**
 * O que o assunto diz do local. `forte` pré-marca no Triar; `fraco` só sugere.
 *
 * Fraco = palavra AMBÍGUA, medida nos assuntos reais: "sala" (59 OS, só 16 com número —
 * "sala de aula", "sala dos professores", "sala 3" não dizem a mesma coisa), "passagem",
 * "copa", "poço", "depósito", "árvore", "letreiro". "diretoria" também é fraco (decisão
 * do back, F3.5): no assunto costuma ser QUEM pediu, não onde.
 *
 * O vocabulário veio de `src/utils/placeTags.ts` (que agora lê daqui): as palavras que
 * mais aparecem nos assuntos de produção. Regex sobre o texto SEM acento e em minúsculas.
 */
const PALPITES = [
  ['telhado', /telhado|telhas?\b|cobertura|coberta\b/g, null],
  ['laje', /\blaje/g, null],
  ['patio', /\bpatio/g, null],
  ['quadra', /\bquadra/g, null],
  ['refeitorio', /refeitorio|cantina|cozinha/g, /\bcopa\b/g],
  ['banheiro', /banheiro|vestiario|sanitario/g, null],
  ['biblioteca', /biblioteca/g, null],
  ['recepcao', /recepcao|acolhida/g, null],
  ['portaria', /portaria|guarita/g, null],
  ['portao', /portao|portoes/g, null],
  ['elevador', /elevador/g, null],
  ['estacionamento', /estacionamento|garagem/g, null],
  ['teatro', /teatro|auditorio/g, null],
  ['laboratorio', /laboratorio|\blab\b/g, null],
  ['sala', null, /\bsalas?\b/g],
  ['corredor', /corredor|\bhall\b/g, /passagem/g],
  ['escada', /escada/g, null],
  ['parquinho', /parquinho|playground/g, null],
  ['piscina', /piscina/g, null],
  ['almoxarifado', /almoxarifado/g, /deposito/g],
  ['secretaria', /secretaria/g, null],
  ['bosque', /bosque|jardim|area verde/g, /arvore/g],
  ['clinica', /clinica|odontologia|enfermaria/g, null],
  ['muro', /\bmuro/g, null],
  ['fachada', /fachada/g, /letreiro/g],
  ['caixa-dagua', /caixa d.?agua|reservatorio|cisterna/g, /\bpoco\b/g],
  ['coordenacao', /coordenacao|sala dos professores/g, /\bdiretoria\b/g],
  ['area-tecnica', /area tecnica|casa de maquinas|casa de bombas/g, null],
  ['calcada', /calcada|area externa/g, null],
];

/**
 * Andar, quando dito: "4º andar", "térreo". A classe do indicador ordinal tem o ZERO
 * SOBRESCRITO (U+2070) porque o dado real traz "4⁰ andar". Mezanino e subsolo casam para
 * não virarem outro andar, mas dão `null` (não estão no vocabulário).
 *
 * ⚠️ BORDA À ESQUERDA (`(?<!\d)`, auditor F3.5): sem ela o número pegava o FIM de um número
 * maior — "Sala 104 andar 1" virava 4º e "112º andar" virava 12º.
 */
const ANDAR_NO_ASSUNTO = /(?<!\d)(\d{1,2})\s*[oa°ºª⁰]?\s*andar|\bterreo\b|\bsubsolo\b|\bmezanino\b/g;

/** Teto da entrada (A12): o assunto passa disso só por erro, e regex não precisa ver mais. */
export const MAX_ASSUNTO_DO_PALPITE = 500;

/**
 * O assunto sem acento, em minúsculas e sem o colchete CURTO do código de sede ("[PQL 02]"
 * — muitos assuntos vêm INTEIROS dentro de colchetes, e apagar todos apagaria o texto).
 *
 * ⚠️ COM O MAPA DE VOLTA AO ORIGINAL (A12): os `trechos` destacam o assunto ORIGINAL, e o
 * NFD muda o tamanho ("ã" vira "a" + til). Cada caractere normalizado guarda de que
 * trecho do original veio; o colchete vira espaços do MESMO tamanho.
 */
function normalizarComMapa(original) {
  let texto = '';
  const inicio = [];
  const fim = [];
  let i = 0;
  for (const ponto of original) {
    const convertido = ponto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\p{M}/gu, '');
    for (let k = 0; k < convertido.length; k += 1) {
      inicio.push(i);
      fim.push(i + ponto.length);
    }
    texto += convertido;
    i += ponto.length;
  }
  texto = texto.replace(/\[[a-z0-9 ./-]{1,12}\]/g, trecho => ' '.repeat(trecho.length));
  return { texto, inicio, fim };
}

function andarDoTrecho(casado) {
  if (casado[1] !== undefined) {
    const numero = Number.parseInt(casado[1], 10);
    return numero >= 1 && numero <= 20 ? String(numero) : null;
  }
  return casado[0].trim() === 'terreo' ? 'terreo' : null;
}

/**
 * O palpite do local a partir do assunto.
 * @returns {{ ambientes: string[], sugeridos: string[], andar: string | null, trechos: { inicio: number, fim: number }[] }}
 *   `ambientes` = fortes (pré-marcados); `sugeridos` = só fracos (e não fortes); os dois na
 *   ordem canônica. `andar` = o 1º andar dito e reconhecido. `trechos` = onde casou, em
 *   índices do assunto ORIGINAL (`assunto.slice(inicio, fim)`), ordenados e sem sobreposição.
 */
export function palpiteDoLocal(assunto) {
  const vazio = { ambientes: [], sugeridos: [], andar: null, trechos: [] };
  if (typeof assunto !== 'string' || !assunto) return vazio;
  const cortado = [...assunto].slice(0, MAX_ASSUNTO_DO_PALPITE).join('');
  const { texto, inicio, fim } = normalizarComMapa(cortado);

  const casados = [];
  const marcar = casado => {
    if (casado[0].length > 0) casados.push([casado.index, casado.index + casado[0].length]);
  };
  const fortes = new Set();
  const fracos = new Set();
  for (const [id, forte, fraco] of PALPITES) {
    for (const casado of forte ? texto.matchAll(forte) : []) {
      fortes.add(id);
      marcar(casado);
    }
    for (const casado of fraco ? texto.matchAll(fraco) : []) {
      fracos.add(id);
      marcar(casado);
    }
  }
  let andar = null;
  for (const casado of texto.matchAll(ANDAR_NO_ASSUNTO)) {
    marcar(casado);
    if (andar === null) andar = andarDoTrecho(casado);
  }

  // Do normalizado para o original, e junta o que se sobrepõe.
  const trechos = [];
  for (const [de, ate] of casados
    .map(([de, ate]) => [inicio[de], fim[ate - 1]])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const ultimo = trechos[trechos.length - 1];
    if (ultimo && de <= ultimo.fim) ultimo.fim = Math.max(ultimo.fim, ate);
    else trechos.push({ inicio: de, fim: ate });
  }

  return {
    ambientes: emOrdemCanonica([...fortes]),
    sugeridos: emOrdemCanonica([...fracos].filter(id => !fortes.has(id))),
    andar,
    trechos,
  };
}

/**
 * A escolha é EXATAMENTE o conjunto forte do palpite? Calculado no servidor (o corpo não
 * diz): mede quanto o palpite acerta. Sem forte, `false`.
 */
export function escolhaEhOPalpite(assunto, ambientes) {
  const fortes = palpiteDoLocal(assunto).ambientes;
  if (fortes.length === 0 || !Array.isArray(ambientes)) return false;
  const escolhidos = new Set(ambientes);
  return escolhidos.size === fortes.length && fortes.every(id => escolhidos.has(id));
}

// ── Nome da OS ───────────────────────────────────────────────────────────────────

/**
 * "Sede - Ambiente[/Ambiente] - Andar - Assunto" quando a OS tem `ambientes`; sem eles,
 * "Sede - Assunto". Andar não informado / não se aplica some. Parte vazia some (sem sede,
 * o nome começa no ambiente).
 *
 * ⚠️ SÓ EXIBIÇÃO (decisão do dono): o `subject` gravado e o assunto dos e-mails não mudam.
 */
export function nomeDaOs(ticket) {
  const sede = String(ticket?.sede || '').trim();
  const assunto = String(ticket?.subject || '').trim();
  const ambientes = emOrdemCanonica(ticket?.ambientes);
  const partes = [sede];
  if (ambientes.length > 0) {
    partes.push(ambientes.map(id => POR_AMBIENTE.get(id).curto).join('/'));
    partes.push(andarParaExibir(ticket?.andar) || '');
  }
  partes.push(assunto);
  return partes.filter(Boolean).join(' - ');
}

/**
 * O local por extenso, para a linha do histórico: "Banheiro/vestiário e Corredor/hall, 2º
 * andar". Só com vocabulário daqui (A2) — nada digitado. Sem ambiente conhecido, `''`.
 */
export function localPorExtenso(ambientes, andar) {
  const nomes = emOrdemCanonica(ambientes).map(rotuloDoAmbiente);
  if (nomes.length === 0) return '';
  const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}` : nomes[0];
  const doAndar = andarParaExibir(andar);
  return doAndar ? `${lista}, ${doAndar}` : lista;
}
