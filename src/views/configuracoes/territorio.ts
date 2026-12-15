import { buildAllowedScope, fecharPorCodigo, resolverMarcas } from '../../../api/_lib/ticketAccess.js';
import type { CatalogRegion, CatalogSite } from '../../services/catalogApi';

/**
 * AS CONTAS DO TERRITÓRIO NA TELA (F3.8): quem vê qual sede, para o quadro "Quem passa a
 * ver" e para o sinal "só o Admin vê" (protótipo `territorio.html`, 2ª versão).
 *
 * ⚠️ NÃO É CÓPIA: a regra é a do servidor, IMPORTADA (`buildAllowedScope`,
 * `resolverMarcas` e `fecharPorCodigo`, de `api/_lib/ticketAccess.js`; ver `escopoDe`). Aqui
 * mora só o que a tela soma por cima: quem conta como "quem vê" (`pessoasQueContam`) e as
 * contas por região. Quem DECIDE o acesso continua sendo o servidor. A regra da F3.8
 * (contrato, adendo A2, decisões do dono):
 *   · a intenção é explícita no cadastro: região em `regioesInteiras` = a região
 *     inteira, inclusive sedes criadas depois; região do cadastro fora dela = só as
 *     sedes marcadas dentro dela;
 *   · campo AUSENTE = a semântica de antes: sem sede marcada, todas as regiões do
 *     cadastro inteiras; com qualquer sede marcada, nenhuma inteira, só as sedes;
 *   · sede marcada vale mesmo fora das regiões do cadastro;
 *   · sedes com o mesmo código são um lugar só (a BN; decisão do dono de 15/12);
 *   · Admin vê tudo e não entra na conta; cadastro inativo e papel fora de Gestor/Usuario
 *     não veem nada.
 * Os casos estão em `tests/unit/configuracoes.test.ts` e `tests/unit/territorioTela.test.ts`.
 */

export interface Cadastro {
  role?: string;
  status?: string;
  name?: string;
  regionIds?: string[];
  siteIds?: string[];
  /** Ids de região (⊆ `regionIds`) que valem inteiras. Ausente: ver `regioesInteirasDe`. */
  regioesInteiras?: string[] | null;
}

export const GRUPO: Record<string, string> = { operacao: 'Colégio', universidade: 'Universidade' };

export const ativo = (x: { active?: boolean }) => x.active !== false;

/** Comparação sem acento, caixa nem pontuação (a régua do protótipo). */
export const chave = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export const rotuloDoGrupo = (r: CatalogRegion) => GRUPO[r.group || 'operacao'] || r.group || 'Colégio';

/** "a Região Sul", "a região Universidade". */
export const daRegiao = (r: CatalogRegion) => (/^regi[aã]o\b/i.test(r.name) ? `a ${r.name}` : `a região ${r.name}`);

export const sedesDe = (rid: string, sedes: CatalogSite[]) =>
  sedes
    .filter(s => s.regionId === rid)
    .sort((a, b) => String(a.code || a.name).localeCompare(String(b.code || b.name), 'pt-BR', { numeric: true }));

/**
 * Só quem enxerga POR CADASTRO: Gestor e Usuario ativos. Admin vê tudo pelo papel; inativo
 * não vê nada; papel fora da lista ('Diretor', aposentado; 'admin' minúsculo) também não vê
 * nada no servidor (`canUserAccessTicket`) e não pode esconder o "só o Admin vê".
 */
export const pessoasQueContam = <T extends Cadastro>(pessoas: T[]) =>
  pessoas.filter(p => (p.role === 'Gestor' || p.role === 'Usuario') && p.status !== 'Inativo');

/**
 * AS MARCAS DO CADASTRO LIDAS PELA REGRA DO PRÓPRIO SERVIDOR (`api/_lib/ticketAccess.js`),
 * importada, não copiada: a cópia já divergiu duas vezes (auditor, F3.8).
 *  · `resolverMarcas`: cada marca casa por id, CÓDIGO ou NOME; em branco não conta;
 *    `naoResolvidas` é só o que não casa com nada (o "não existe mais no catálogo");
 *  · `fecharPorCodigo`: sedes com o mesmo código são um lugar só (a BN, `bn` no Colégio e
 *    `bn-uni` na Universidade, decisão do dono de 15/12): quem tem uma tem as duas;
 *  · `buildAllowedScope`: as regiões inteiras e as sedes que o cadastro vê.
 * O módulo não puxa pacote de servidor (`frontSemCodigoDeServidor.test.ts` vigia).
 */
export { resolverMarcas, fecharPorCodigo };

const listaOuAusente = (v: unknown) => v === undefined || v === null || Array.isArray(v);

/**
 * O ESCOPO DE UM CADASTRO, como o servidor o calcula. O papel fica de fora de propósito
 * (vai como Usuário): aqui se lê o TERRITÓRIO marcado; quem conta como "quem vê" é decidido
 * por `pessoasQueContam` (Admin vê tudo pelo papel; inativo, nada).
 */
export function escopoDe(c: Cadastro, regioes: CatalogRegion[], sedes: CatalogSite[]) {
  if (![c.siteIds, c.regionIds, c.regioesInteiras].every(listaOuAusente)) {
    return { regioes: [] as string[], inteiras: [] as string[], sedesMarcadas: [] as string[], vê: new Set<string>() };
  }
  const e = buildAllowedScope({ ...c, role: 'Usuario' }, regioes, sedes) as {
    allowedSiteIds: string[];
    fullRegionIds: string[];
    explicitSiteIds: string[];
  };
  return {
    regioes: resolverMarcas(c.regionIds, regioes).ids as string[],
    inteiras: e.fullRegionIds,
    sedesMarcadas: e.explicitSiteIds,
    vê: new Set<string>(e.allowedSiteIds),
  };
}

/** As regiões que o cadastro tem INTEIRAS, inclusive no cadastro antigo, sem o campo. */
export const regioesInteirasDe = (c: Cadastro, regioes: CatalogRegion[], sedes: CatalogSite[] = []) =>
  escopoDe(c, regioes, sedes).inteiras;

/** As sedes que um cadastro vê. */
export const sedesQueVe = (c: Cadastro, regioes: CatalogRegion[], sedes: CatalogSite[]) => escopoDe(c, regioes, sedes).vê;

/**
 * Para uma sede NOVA (ou que chega) na região: quem a vê sozinho (tem a região inteira) e
 * quem não a vê até alguém marcá-la (tem a região só por algumas sedes).
 */
export function quemVeNaRegiao<T extends Cadastro>(pessoas: T[], rid: string, regioes: CatalogRegion[], sedes: CatalogSite[]) {
  const inteira: T[] = [];
  const marcadas: T[] = [];
  for (const p of pessoasQueContam(pessoas)) {
    const e = escopoDe(p, regioes, sedes);
    if (e.inteiras.includes(rid)) inteira.push(p);
    else if (e.regioes.includes(rid) || e.sedesMarcadas.some(id => sedes.find(s => s.id === id)?.regionId === rid)) marcadas.push(p);
  }
  return { inteira, marcadas };
}

/** Sede que ninguém além do Admin enxerga. */
export const soAdminVeSede = (pessoas: Cadastro[], sede: CatalogSite, regioes: CatalogRegion[], sedes: CatalogSite[]) =>
  !pessoasQueContam(pessoas).some(p => sedesQueVe(p, regioes, sedes).has(sede.id));

/** Região que ninguém além do Admin tem no cadastro (nem inteira, nem por sede). */
export const soAdminVeRegiao = (pessoas: Cadastro[], rid: string, regioes: CatalogRegion[], sedes: CatalogSite[]) => {
  const { inteira, marcadas } = quemVeNaRegiao(pessoas, rid, regioes, sedes);
  return inteira.length === 0 && marcadas.length === 0;
};

/**
 * Onde o Gestor cria sede: só nas regiões que ele tem INTEIRAS (adendo A10, decisão do
 * dono). Numa região que ele tem por sede, a sede nova nasceria fora da vista dele.
 */
export const regioesOndeCria = (c: Cadastro, regioes: CatalogRegion[]) => {
  const inteiras = regioesInteirasDe(c, regioes);
  return regioes.filter(r => inteiras.includes(r.id));
};

/** A busca: código, nome e apelidos da sede, nome da região, código exato da região. */
export function bateBusca(s: CatalogSite, r: CatalogRegion, termo: string) {
  const q = chave(termo);
  if (!q) return true;
  return (
    [s.code, s.name, ...(s.aliases || [])].some(v => chave(v).includes(q)) || chave(r.name).includes(q) || chave(r.code) === q
  );
}

/** A sede que já leva e-mails com esse texto no assunto (código ou apelido), fora a própria. */
export const donoDoApelido = (apelido: string, sedes: CatalogSite[], idDaPropria?: string) =>
  sedes.find(s => s.id !== idDaPropria && [s.code, ...(s.aliases || [])].some(v => chave(v) && chave(v) === chave(apelido)));
