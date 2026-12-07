import { normalizeKey } from './text.js';
import { stripSubjectPrefixes } from './inboundSubject.js';

// Casamento do [SEDE] do assunto de e-mail com uma sede do catálogo. Lógica PURA
// (recebe o array de sites já carregado) — extraída de mail.js para ficar testável
// e isolada (foi a origem de vários bugs de inbound: CESIU, PRÉ SUL, DT1, PQL 2/3).

// Apelidos que o pessoal REALMENTE escreve no [ ] do assunto e que não são o
// código da sede no catálogo. Sem isto o e-mail não casa nenhuma sede e a OS não
// é criada. Chave já em `tightKey` (sem acento/espaço/pontuação); valor = código
// canônico da sede.
export const SITE_ALIASES = {
  cesiu: 'ALD',
  cvu: 'ALD',
  // Medido na fila "sem sede" (04/12/2026, 120 dias): a triagem pôs as 3 em ALD, e o
  // dono confirmou que [UNICHRISTUS] é sempre ALD; [PRE JF] foi as 3 vezes para PJF.
  unichristus: 'ALD',
  presul: 'PSUL',
  prenunes: 'PNV',
  dt1: 'DT',
  sul: 'SUL1',
  jv: 'PJF',
  prejovita: 'PJF',
  prejf: 'PJF',
  pql23: 'PQL3',
};

// Número romano de I a X como ÚLTIMA palavra, separada das letras ("SUL II", "PQL-III").
// ⚠️ Só separado: colado ("SULII") ficaria ambíguo, e um código inteiro como "DL" ou
// "CVU" é feito de letras que também são romanas (D, L, C, V) e não pode virar número.
const ROMANO_FINAL = /^(.*[a-z])[^a-z0-9]+(i{1,3}|iv|vi{0,3}|ix|x)$/;
const VALOR_ROMANO = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

// Casamento "apertado": remove tudo que não é letra/dígito e zera leading zeros
// nos grupos numéricos, para que "PQL 3", "PQL03", "PQL 03" e "D.L" casem com os
// códigos canônicos "PQL3" e "DL" do catálogo. "SUL II" vira "sul2" (dez/2026: o
// pessoal passou a numerar as sedes em romano e os e-mails caíam na fila sem sede).
export function tightKey(value) {
  return normalizeKey(value)
    .replace(ROMANO_FINAL, (_, antes, romano) => `${antes}${VALOR_ROMANO[romano]}`)
    .replace(/[^a-z0-9]/g, '')
    .replace(/\d+/g, match => String(Number(match)));
}

// Resolve um código de sede (o que veio no [ ] do assunto) para o doc da sede.
// Ordem: exato → apertado → apelido conhecido → fallback aproximado por substring.
// Retorna o item de `sites` ou null.
export function matchSiteCode(siteCode, sites) {
  const normalized = normalizeKey(siteCode);
  if (!normalized || !Array.isArray(sites)) return null;
  const normalizedTight = tightKey(siteCode);

  const exact =
    sites.find(item =>
      [item.id, item.code, item.name].some(value => normalizeKey(value) === normalized)
    ) ||
    (normalizedTight
      ? sites.find(item => [item.id, item.code].some(value => tightKey(value) === normalizedTight))
      : null);
  if (exact) return exact;

  // Apelido POR-SEDE no catálogo (`site.aliases[]`): editável no banco, sem
  // precisar de deploy para cada apelido novo. Tem precedência sobre o mapa
  // hardcoded abaixo. Ausente em todas as sedes hoje → sem efeito até preencher.
  const bySiteAlias = sites.find(
    item => Array.isArray(item.aliases) && item.aliases.some(alias => tightKey(alias) === normalizedTight)
  );
  if (bySiteAlias) return bySiteAlias;

  // Apelido hardcoded (CESIU/CVU → ALD, PRÉ SUL → PSUL, ...): resolve direto no
  // código canônico. Vem antes do fallback por substring, que é aproximado.
  const aliasCode = SITE_ALIASES[normalizedTight];
  if (aliasCode) {
    const aliased = sites.find(item => tightKey(item.code) === tightKey(aliasCode));
    if (aliased) return aliased;
  }

  // Fallback para assuntos com nome de sede parcial/completo (ex.: "(aldeota)").
  const ranked = sites
    .map(item => {
      const id = normalizeKey(item.id);
      const code = normalizeKey(item.code);
      const name = normalizeKey(item.name);
      let score = 0;
      if (code && normalized.includes(code)) score = Math.max(score, 95);
      if (name && normalized.includes(name)) score = Math.max(score, 92);
      if (name && name.includes(normalized)) score = Math.max(score, 90);
      if (code && code.includes(normalized)) score = Math.max(score, 88);
      if (id && (id === normalized || normalized.includes(id) || id.includes(normalized))) score = Math.max(score, 85);
      return { item, score };
    })
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  return ranked[0]?.item || null;
}


const ROMANO_OU_NUMERO = /^(\d+|i{1,3}|iv|vi{0,3}|ix|x)$/;

/**
 * Sede pelo código, id ou `site.aliases[]` do catálogo, SÓ exato.
 *
 * ⚠️ Sem o `SITE_ALIASES` fixo e sem a busca aproximada de `matchSiteCode`. Aqueles
 * apelidos ("sul", "unichristus", "cvu") foram escolhidos para o colchete, onde a
 * pessoa escreveu a sede de propósito; soltos no texto são palavras comuns ("ala sul",
 * "Unichristus convida") e mandariam a OS para a equipe errada (seguranca, E2b).
 */
function sedesPeloCodigo(trecho, sites) {
  const chave = tightKey(trecho);
  if (!chave) return [];
  return sites.filter(site =>
    [site.id, site.code].some(valor => tightKey(valor) === chave) ||
    (Array.isArray(site.aliases) && site.aliases.some(apelido => tightKey(apelido) === chave))
  );
}

/** Nome da sede sem o "(ALD)" do fim, em palavras normalizadas; curto ou igual ao código não conta. */
function nomeDaSede(site) {
  const nome = normalizeKey(String(site.name || '').replace(/\([^)]*\)/g, ' '))
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(' ');
  return nome.replace(/ /g, '').length >= 4 && tightKey(nome) !== tightKey(site.code) ? nome : null;
}

/**
 * A sede citada em QUALQUER lugar do assunto, sem colchete ("Re: TELHADO PERCURSO",
 * "Portão da Aldeota quebrado"), ou null.
 *
 * ⚠️ POR QUE EXISTE (04/12/2026). 82% dos e-mails da fila "sem sede" chegam sem
 * colchete nenhum. Medido em 120 dias de produção (`medir-fila-sem-sede.mjs`, bloco 6):
 * dos que citavam exatamente UMA sede, 57 de 59 viraram OS nessa mesma sede pela mão
 * da triagem (pelo nome, 33 de 33). O dono decidiu: automático.
 *
 * As travas, cada uma por um motivo (revisão de desenho do seguranca, E2):
 *  - Só devolve sede quando exatamente UMA (por documento) foi citada. Duas = a pessoa
 *    está falando de mais de um lugar, e quem decide é a triagem. `BN` existe em duas
 *    regiões DE PROPÓSITO: o código sozinho casa dois documentos e cai na triagem.
 *  - CÓDIGO só conta escrito em MAIÚSCULAS sem acento, como no catálogo ("PE", "SUL II").
 *    Em texto solto o código é palavra comum: "pé direito", "Pé", "pe" não são a PE.
 *    Limite que fica: "PE DIREITO" e "ENTREGA SP" em maiúsculas ainda casam.
 *  - Os apelidos fixos do colchete (`SITE_ALIASES`) não valem aqui; ver `sedesPeloCodigo`.
 *  - NOME conta com qualquer caixa, palavra inteira, e só com 4+ letras e diferente do
 *    código: "Aldeotas" não é "Aldeota".
 *  - A leitura mais longa vence: em "SUL II", o "SUL" sozinho não conta.
 *  - Código de duas palavras só na forma "PQL 3", "SUL II" ou "PRE JF": juntar letras
 *    soltas ("D" + "L") inventaria sede onde não há.
 *  - Sede desativada, ou cuja região não existe ou está desativada, não conta — sem
 *    região a OS nasceria fora de todo território. Sem a lista de regiões, nada conta.
 *  - Letra de outro alfabeto ou caractere invisível no meio da palavra não casa nada
 *    (falha fechado: a mensagem vai para a triagem).
 *
 * Devolve { site, trecho, tipo: 'código' | 'nome' }, onde `trecho` é a forma
 * normalizada do que casou — por construção, um nome ou código do catálogo.
 */
export function sedeCitadaNoAssunto(assunto, sites, regions) {
  const achadas = sedesCitadasNoAssunto(assunto, sites, regions);
  return achadas.length === 1 ? achadas[0] : null;
}

/** Todas as sedes citadas no assunto (uma por documento), com as mesmas travas. */
export function sedesCitadasNoAssunto(assunto, sites, regions) {
  if (!Array.isArray(sites) || !Array.isArray(regions)) return [];
  const regioesAtivas = new Set(
    regions.filter(region => region && region.active !== false).map(region => String(region.id))
  );
  const ativas = sites.filter(
    site => site && site.active !== false && regioesAtivas.has(String(site.regionId || ''))
  );
  if (ativas.length === 0) return [];

  const palavras = stripSubjectPrefixes(assunto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(original => ({ chave: normalizeKey(original), maiuscula: /^[A-Z0-9]+$/.test(original) }));
  const achadas = new Map(); // id do documento → { site, trecho, tipo }
  const usadas = new Set();

  for (let tamanho = 3; tamanho >= 1; tamanho -= 1) {
    for (let i = 0; i + tamanho <= palavras.length; i += 1) {
      const posicoes = Array.from({ length: tamanho }, (_, k) => i + k);
      if (posicoes.some(p => usadas.has(p))) continue;
      const pedaco = palavras.slice(i, i + tamanho);
      const chaves = pedaco.map(palavra => palavra.chave);
      const trecho = chaves.join(' ');
      const formaDeCodigo =
        pedaco.every(palavra => palavra.maiuscula) &&
        (tamanho === 1 || (tamanho === 2 && (ROMANO_OU_NUMERO.test(chaves[1]) || chaves[0] === 'pre')));
      const encontradas = [
        ...(formaDeCodigo ? sedesPeloCodigo(trecho, ativas).map(site => ({ site, tipo: 'código' })) : []),
        ...ativas.filter(site => nomeDaSede(site) === trecho).map(site => ({ site, tipo: 'nome' })),
      ];
      if (encontradas.length === 0) continue;
      posicoes.forEach(p => usadas.add(p));
      for (const { site, tipo } of encontradas) {
        if (!achadas.has(site.id)) achadas.set(site.id, { site, trecho, tipo });
      }
    }
  }

  return [...achadas.values()];
}
