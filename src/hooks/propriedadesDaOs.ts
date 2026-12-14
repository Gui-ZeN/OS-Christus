import { lerDetalhe } from '../../api/_lib/localDaOs.js';
import { TICKET_STATUS } from '../constants/ticketStatus';
import { ApiError } from '../services/apiClient';
import type { DirectoryTeam, DirectoryVendor } from '../services/directoryApi';
import type { HistoryItem, Ticket } from '../types';
import { formatDateTimeSafe, formatInputDateTime, parseInputDateTime } from '../utils/date';
import { resolverClassificacao, type ItemDeCatalogo } from '../views/inbox/classificacao';
import { normalizeForMatching } from '../views/inbox/recipients';
import { escolhaMudou, resolverVendorIds, terceirosDaOs, vendorIdsMudaram, type EscolhaDeTerceiros } from '../views/terceiros/vinculo';

/**
 * AS PROPRIEDADES DA OS — a parte pura do painel da Caixa e do "Editar OS" da Gestão (F3.4).
 *
 * Moravam dentro da `InboxView` (o "Salvar painel", a ponte da nota e o aceite). A Gestão
 * ganhou o modal "Editar OS", e duas cópias desta regra divergiriam em silêncio na primeira
 * correção. Aqui ficam as regras, sem React e sem contexto, para o vitest provar sem
 * navegador; quem guarda o estado é o `usePropriedadesDaOs`, que as duas telas usam.
 *
 * As três guardas já pagas, todas aqui:
 *  · SÓ GRAVA O QUE A PESSOA MEXEU (auditor, 03/12/2026). A escolha de terceiros é montada
 *    ao abrir a OS e o refresh não a refaz: comparar a escolha velha com a OS nova "via
 *    mudança" que ninguém fez, e salvar só a urgência devolvia o terceiro que outro gestor
 *    tinha acabado de tirar. A `base` é o que foi montado.
 *  · SEM DIRETÓRIO NÃO GRAVA TERCEIRO (F1). Sem equipes, a equipe "Terceiro" deixa de ser
 *    externa e a conta dava `vendorIds: []`: a OS perdia o terceiro sem aviso.
 *  · A CLASSIFICAÇÃO FORA DO CATÁLOGO FICA (`resolverClassificacao`).
 */

/** O formulário: o que a pessoa vê e muda. */
export interface PropriedadesDaOs {
  /** `time`, no formato do `datetime-local` (hora do navegador, como a Caixa sempre fez). */
  abertura: string;
  /** `assignedTeam`: o nome da equipe. */
  equipe: string;
  /** `priority`. Vazia na Nova OS: a urgência dela é decisão da triagem. */
  urgencia: string;
  /** `sector` ("Local"). */
  local: string;
  /** `location` ("Detalhe do local"). */
  detalhe: string;
  macroServiceId: string;
  serviceCatalogId: string;
  /** `waterIssue` (goteira/infiltração). */
  goteira: boolean;
  /** Os terceiros escolhidos (ids). A escolha só mostra os ativos. */
  terceiros: string[];
  /** O e-mail do terceiro digitado à mão. Nasce com o `assignedEmail` inteiro da OS. */
  emailDigitado: string;
}

/**
 * O formulário como foi MONTADO (ou gravado por último), campo a campo: é contra isto que se
 * decide "a pessoa mexeu?" em TODOS os campos (auditor F3.4, P1 e P2). Comparar com a OS VIVA
 * fazia o Salvar desfazer em silêncio o que outra pessoa gravou com o formulário aberto, e a
 * Nova OS (urgência montada vazia, "Trivial" de nascença) gravar `priority: ''` sem ninguém mexer.
 */
export type BaseDasPropriedades = PropriedadesDaOs;

/**
 * O diretório como a tela o tem. ⚠️ `carregado` só vira true com o diretório LIDO: antes
 * (ou se falhar) as listas estão vazias, e gravar a partir delas desligava o terceiro.
 */
export interface DiretorioDaOs {
  carregado: boolean;
  /** Equipes ativas. */
  equipes: DirectoryTeam[];
  /** Terceiros ativos: o que a escolha mostra. */
  ativos: DirectoryVendor[];
  /** Todos os terceiros, inativos incluídos: o inativo ligado a uma OS antiga continua dela. */
  todos: DirectoryVendor[];
}

export interface CatalogoDaOs {
  macroServices: ItemDeCatalogo[];
  servicos: ItemDeCatalogo[];
}

export const AVISO_SEM_DIRETORIO =
  'Os terceiros e as equipes não carregaram. Recarregue a página antes de salvar, para não gravar a OS sem o terceiro dela.';
export const AVISO_DATA_INVALIDA = 'Informe uma data de abertura válida para a OS.';
export const AVISO_NADA_MEXIDO = 'Nenhuma alteração encontrada no painel da OS.';
export const AVISO_NAO_SALVOU = 'Não foi possível salvar o painel da OS — verifique a conexão e tente de novo.';

/** A urgência que o formulário mostra ao abrir. Na Nova OS, vazia: o "Trivial" de nascença não é decisão de ninguém. */
export const urgenciaMontada = (ticket: Pick<Ticket, 'status' | 'priority'>) =>
  ticket.status === TICKET_STATUS.NEW ? '' : ticket.priority || '';

export const escolhaDe = (rascunho: PropriedadesDaOs): EscolhaDeTerceiros => ({
  ids: rascunho.terceiros,
  email: rascunho.emailDigitado,
  equipe: rascunho.equipe,
});

/** O formulário e a base, a partir da OS. A escolha de terceiros segue a regra única (`terceirosDaOs`). */
export function montarPropriedades(
  ticket: Ticket,
  ativos: DirectoryVendor[]
): { rascunho: PropriedadesDaOs; base: BaseDasPropriedades } {
  const rascunho: PropriedadesDaOs = {
    abertura: formatInputDateTime(ticket.time),
    equipe: ticket.assignedTeam || '',
    urgencia: urgenciaMontada(ticket),
    local: ticket.sector || '',
    detalhe: ticket.location || '',
    macroServiceId: ticket.macroServiceId || '',
    serviceCatalogId: ticket.serviceCatalogId || '',
    goteira: Boolean(ticket.waterIssue),
    terceiros: idsMontados(ticket, ativos),
    emailDigitado: ticket.assignedEmail || '',
  };
  return { rascunho, base: { ...rascunho, terceiros: [...rascunho.terceiros] } };
}

/**
 * A escolha de terceiros montada da OS, pela regra única. Quando o diretório chega DEPOIS
 * de a OS abrir (o caso comum), ela é refeita na tela e na base com isto: sem refazer, a
 * próxima gravação mandava `vendorIds: []` com o diretório no ar (auditor, fluxo 3).
 */
export const idsMontados = (ticket: Ticket, ativos: DirectoryVendor[]) => terceirosDaOs(ticket, ativos).map(vendor => vendor.id);

/** Trocar a equipe limpa os terceiros e o e-mail digitado: eles eram da equipe anterior. */
export function comEquipe(rascunho: PropriedadesDaOs, equipe: string): PropriedadesDaOs {
  if (equipe === rascunho.equipe) return rascunho;
  return { ...rascunho, equipe, terceiros: [], emailDigitado: '' };
}

export const equipeExterna = (equipe: string, equipes: DirectoryTeam[]) =>
  equipes.find(team => team.name === equipe)?.type === 'external';

export const terceirosEscolhidos = (rascunho: PropriedadesDaOs, ativos: DirectoryVendor[]) =>
  ativos.filter(vendor => rascunho.terceiros.includes(vendor.id));

/** Os e-mails que vão para `assignedEmail`: os dos terceiros escolhidos mais os digitados, sem repetir. */
export function emailsDoTerceiro(rascunho: PropriedadesDaOs, ativos: DirectoryVendor[]): string {
  const escolhidos = terceirosEscolhidos(rascunho, ativos)
    .map(vendor => String(vendor.email || '').trim())
    .filter(Boolean);
  const digitados = rascunho.emailDigitado
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
  return Array.from(new Set([...escolhidos, ...digitados])).join(', ');
}

/**
 * Os terceiros que a OS passa a guardar (`vendorIds`). `undefined` = não gravar o campo. A
 * regra, com as três armadilhas já pagas, mora em `terceiros/vinculo.ts`.
 */
export function vendorIdsDoRascunho(rascunho: PropriedadesDaOs, ticket: Ticket, diretorio: DiretorioDaOs) {
  return resolverVendorIds({
    ticket,
    todos: diretorio.todos,
    ativos: diretorio.ativos,
    selecionados: rascunho.terceiros,
    equipeExterna: equipeExterna(rascunho.equipe, diretorio.equipes),
    diretorioCarregado: diretorio.carregado,
  });
}

/** Sem diretório, NADA sobre terceiro é gravado: nem `vendorIds` nem `assignedEmail`. */
export function camposDoTerceiro(
  rascunho: PropriedadesDaOs,
  ticket: Ticket,
  diretorio: DiretorioDaOs
): Pick<Ticket, 'assignedEmail' | 'vendorIds'> {
  if (!diretorio.carregado) return {};
  const vendorIds = vendorIdsDoRascunho(rascunho, ticket, diretorio);
  return {
    assignedEmail: equipeExterna(rascunho.equipe, diretorio.equipes) ? emailsDoTerceiro(rascunho, diretorio.ativos) : '',
    ...(vendorIds ? { vendorIds } : {}),
  };
}

/**
 * PONTE DA NOTA NA CAIXA: o que a pessoa MEXEU no painel e ainda não salvou, para ir num
 * PATCH só com esses campos junto da nota. Antes a nota levava urgência e equipe SEMPRE,
 * com os valores de quando a OS foi aberta, e desfazia o que outra pessoa tinha gravado
 * nesse meio-tempo. `null` = nada mexido.
 */
export function camposDoPainelMexidos(
  rascunho: PropriedadesDaOs,
  base: BaseDasPropriedades,
  ticket: Ticket,
  diretorio: DiretorioDaOs
): { campos: Partial<Ticket>; rotulos: string[] } | null {
  const campos: Partial<Ticket> = {};
  const rotulos: string[] = [];
  if (rascunho.urgencia && rascunho.urgencia !== base.urgencia) {
    campos.priority = rascunho.urgencia;
    rotulos.push('urgência');
  }
  if (escolhaMudou(escolhaDe(rascunho), escolhaDe(base))) {
    const antes = Object.keys(campos).length;
    if (rascunho.equipe && rascunho.equipe !== (ticket.assignedTeam || '')) campos.assignedTeam = rascunho.equipe;
    // Sem diretório, nada de terceiro (F1): `camposDoTerceiro` devolve vazio.
    Object.assign(campos, camposDoTerceiro(rascunho, ticket, diretorio));
    if (Object.keys(campos).length > antes) rotulos.push('equipe e terceiro');
  }
  return rotulos.length > 0 ? { campos, rotulos } : null;
}

export type PlanoDoPainel =
  | { ok: true; updates: Partial<Ticket>; mudancas: string[] }
  | { ok: false; motivo: string };

/**
 * O "SALVAR" DO PAINEL: o que vai no PATCH e o que entra no histórico.
 *
 * ⚠️ O TERCEIRO É OPCIONAL (decisão do dono, 25/08): equipe externa sem terceiro grava.
 * O fornecedor pode ainda não ter sido escolhido, não estar no cadastro, ou ter o e-mail
 * digitado à mão no campo; uma trava aqui barrava os três casos.
 */
export function planoDoPainel({
  rascunho,
  base,
  ticket,
  diretorio,
  catalogo,
}: {
  rascunho: PropriedadesDaOs;
  base: BaseDasPropriedades;
  ticket: Ticket;
  diretorio: DiretorioDaOs;
  catalogo: CatalogoDaOs;
}): PlanoDoPainel {
  // O painel inteiro sai do diretório (equipes, terceiros): sem ele, travar e dizer.
  if (!diretorio.carregado) return { ok: false, motivo: AVISO_SEM_DIRETORIO };

  /*
   * ⚠️ CADA CAMPO SÓ ENTRA SE A PESSOA O MEXEU (difere da `base`) E SE ISSO MUDA A OS VIVA.
   * A primeira condição impede desfazer o que outra pessoa gravou com o formulário aberto
   * (auditor F3.4, P2) e gravar a urgência vazia da Nova OS sem ninguém tocar (P1). A segunda
   * impede registrar como mudança o valor que a OS já tem (outra pessoa gravou o mesmo).
   */
  const mexeu = <K extends keyof PropriedadesDaOs>(campo: K) => rascunho[campo] !== base[campo];
  const mexeuNoTexto = (campo: 'local' | 'detalhe') => rascunho[campo].trim() !== base[campo].trim();

  const mexeuNaData = mexeu('abertura');
  const abertura = mexeuNaData ? parseInputDateTime(rascunho.abertura) : null;
  if (mexeuNaData && !abertura) return { ok: false, motivo: AVISO_DATA_INVALIDA };

  const externa = equipeExterna(rascunho.equipe, diretorio.equipes);
  const proximoEmail = externa ? emailsDoTerceiro(rascunho, diretorio.ativos) : '';
  const updates: Partial<Ticket> = {};
  const mudancas: string[] = [];

  // Equipe e terceiro: a "escolha" (equipe, ids e e-mail) é mexida como um todo.
  const mexeuNaEscolha = escolhaMudou(escolhaDe(rascunho), escolhaDe(base));
  if (mexeuNaEscolha && (rascunho.equipe || '') !== (ticket.assignedTeam || '')) {
    updates.assignedTeam = rascunho.equipe || '';
    mudancas.push('responsável técnico');
  }
  if (abertura && Math.abs(abertura.getTime() - ticket.time.getTime()) >= 60000) {
    updates.time = abertura;
    mudancas.push(`data da OS: ${formatDateTimeSafe(ticket.time)} -> ${formatDateTimeSafe(abertura)}`);
  }
  if (mexeu('urgencia') && (rascunho.urgencia || '') !== (ticket.priority || '')) {
    updates.priority = rascunho.urgencia || '';
    mudancas.push('urgência');
  }
  const local = rascunho.local.trim();
  if (mexeuNoTexto('local') && local && local !== (ticket.sector || '')) {
    updates.sector = local;
    mudancas.push(`local: ${ticket.sector || 'Não informado'} -> ${local}`);
  }
  const detalhe = rascunho.detalhe.trim();
  // ⚠️ O servidor recusa o detalhe torto com 400 `detalhe-invalido` (F3.5, A10), e o
  // `updateTicket` só devolve true/false: a recusa chegaria como "verifique a conexão". A MESMA
  // regra (`lerDetalhe`, de `localDaOs.js`) barra aqui, com a frase dela.
  if (mexeuNoTexto('detalhe')) {
    const lido = lerDetalhe(detalhe);
    if ('erro' in lido) return { ok: false, motivo: lido.erro };
  }
  if (mexeuNoTexto('detalhe') && detalhe !== (ticket.location || '')) {
    updates.location = detalhe;
    mudancas.push(`detalhe do local: ${ticket.location || 'Não informado'} -> ${detalhe || 'Não informado'}`);
  }
  if (mexeuNaEscolha && proximoEmail !== (ticket.assignedEmail || '')) {
    updates.assignedEmail = proximoEmail;
    mudancas.push('e-mail do terceiro');
  }
  // Terceiro sem e-mail só muda aqui: o `assignedEmail` dele não mexe.
  const proximosIds = mexeuNaEscolha ? vendorIdsDoRascunho(rascunho, ticket, diretorio) : undefined;
  if (proximosIds && vendorIdsMudaram(proximosIds, ticket, diretorio.todos)) {
    updates.vendorIds = proximosIds;
    if (!('assignedEmail' in updates)) mudancas.push('terceiro escolhido');
  }
  // Macroserviço e serviço andam juntos: mexer num deles regrava o par, para a OS não ficar
  // com o serviço desta pessoa sob o macroserviço que outra gravou.
  if (mexeu('macroServiceId') || mexeu('serviceCatalogId')) {
    const classificacao = resolverClassificacao(
      { macroServiceId: rascunho.macroServiceId, serviceCatalogId: rascunho.serviceCatalogId },
      catalogo,
      ticket
    );
    if ((classificacao.macroServiceId || '') !== (ticket.macroServiceId || '')) {
      updates.macroServiceId = classificacao.macroServiceId;
      updates.macroServiceName = classificacao.macroServiceName;
      mudancas.push('macroserviço');
    }
    if ((classificacao.serviceCatalogId || '') !== (ticket.serviceCatalogId || '')) {
      updates.serviceCatalogId = classificacao.serviceCatalogId;
      updates.serviceCatalogName = classificacao.serviceCatalogName;
      mudancas.push('serviço');
    }
  }
  if (mexeu('goteira') && Boolean(ticket.waterIssue) !== rascunho.goteira) {
    updates.waterIssue = rascunho.goteira;
    mudancas.push(
      `goteira/infiltração: ${ticket.waterIssue ? 'marcado' : 'não marcado'} -> ${rascunho.goteira ? 'marcado' : 'não marcado'}`
    );
  }

  if (mudancas.length === 0) return { ok: false, motivo: AVISO_NADA_MEXIDO };
  return { ok: true, updates, mudancas };
}

/** A entrada interna do histórico. O servidor força o `sender` ao ator; o daqui é o da tela otimista. */
export function entradaDoPainel(mudancas: string[], sender: string, agora = new Date()): HistoryItem {
  return {
    id: crypto.randomUUID(),
    type: 'system',
    sender,
    time: agora,
    text: `Painel da OS atualizado: ${mudancas.join(' · ')}.`,
    visibility: 'internal',
  };
}

/**
 * Depois da NOTA ou do ACEITE da Caixa, que gravam só a escolha (equipe e terceiros) e a
 * urgência: esses campos da tela viram a base; os outros continuam "mexidos" até o Salvar.
 * O Salvar do painel grava tudo o que planejou, e a base passa a ser o formulário inteiro
 * daquele plano (`usePropriedadesDaOs`).
 */
export const baseGravada = (rascunho: PropriedadesDaOs, base: BaseDasPropriedades): BaseDasPropriedades => ({
  ...base,
  equipe: rascunho.equipe,
  terceiros: [...rascunho.terceiros],
  emailDigitado: rascunho.emailDigitado,
  urgencia: rascunho.urgencia,
});

/** Os serviços do macroserviço escolhido. Sem macroserviço, nenhum. */
export const servicosDoMacro = <T extends ItemDeCatalogo>(servicos: T[], macroServiceId: string) =>
  macroServiceId ? servicos.filter(item => item.macroServiceId === macroServiceId) : [];

// ── Cadastrar terceiro sem sair da OS ──────────────────────────────────────────────────

/**
 * ⚠️ O servidor decide a duplicata pelo slug do NOME (sem acento, sem caixa, separadores
 * viram hífen); o 409 é casado aqui pela mesma chave.
 */
export const slugDoNome = (valor?: string) =>
  normalizeForMatching(valor).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * ⚠️ Só pelo NOME atual. O id guarda o slug do nome de cadastro: "Acme" renomeado para
 * "Outra Empresa" mantém o id `acme`, e casar pelo id selecionaria outra empresa para quem
 * digitou "Acme" (seguranca, 02/12/2026).
 */
export const terceiroPeloNome = (lista: DirectoryVendor[], nome: string) =>
  lista.find(item => slugDoNome(item.name) === slugDoNome(nome));

export interface NovoTerceiro {
  name: string;
  email: string;
  contact: string;
  tags: string[];
}

export type CadastroDoTerceiro =
  /** Gravou: `terceiro` é o que o servidor devolveu. */
  | { tipo: 'novo'; terceiro: DirectoryVendor }
  /** 409: o nome já existia e é ESTE. `ativos` vem quando a lista precisou ser relida. */
  | { tipo: 'existente'; terceiro: DirectoryVendor; ativos?: DirectoryVendor[] }
  | { tipo: 'erro'; erro: unknown };

export const avisoDoExistente = (terceiro: DirectoryVendor) =>
  `${terceiro.name} já estava cadastrado e foi selecionado. O e-mail e o contato digitados não foram aplicados; edite em Terceiros se precisar.`;

/**
 * Cadastra o terceiro. Nome que já existe (409) não é falha: devolve o existente, para a
 * tela escolhê-lo sem mexer no que já estava escolhido. As chamadas à API entram por
 * parâmetro, para o vitest provar sem servidor.
 */
export async function cadastrarTerceiro(
  dados: NovoTerceiro,
  ativos: DirectoryVendor[],
  api: {
    upsertVendor: (vendor: Partial<DirectoryVendor> & { name: string }) => Promise<{ vendor?: DirectoryVendor }>;
    fetchDirectory: () => Promise<{ vendors: DirectoryVendor[] }>;
  }
): Promise<CadastroDoTerceiro> {
  const name = dados.name.trim();
  try {
    // Sem id = cadastro novo, e vazio vai como ausente: `email: ''` apagaria o e-mail de um
    // terceiro que já existisse (02/12/2026).
    const resposta = await api.upsertVendor({
      name,
      email: dados.email.trim() || undefined,
      contact: dados.contact.trim() || undefined,
      tags: dados.tags,
      active: true,
    });
    return {
      tipo: 'novo',
      terceiro: resposta.vendor || {
        id: normalizeForMatching(name).replace(/[^a-z0-9-]/g, '-') || `terceiro-${Date.now()}`,
        name,
        email: dados.email.trim(),
        contact: dados.contact.trim(),
        tags: dados.tags,
        active: true,
      },
    };
  } catch (erro) {
    if (!(erro instanceof ApiError && erro.status === 409)) return { tipo: 'erro', erro };
    const naTela = terceiroPeloNome(ativos, name);
    if (naTela) return { tipo: 'existente', terceiro: naTela };
    try {
      const relidos = (await api.fetchDirectory()).vendors.filter(vendor => vendor.active !== false);
      const existente = terceiroPeloNome(relidos, name);
      return existente ? { tipo: 'existente', terceiro: existente, ativos: relidos } : { tipo: 'erro', erro };
    } catch {
      // Fica com a mensagem do servidor (o 409), que diz qual nome já existe.
      return { tipo: 'erro', erro };
    }
  }
}

/** O terceiro escolhido no formulário, sem repetir e sem mexer nos outros. */
export const comTerceiroEscolhido = (rascunho: PropriedadesDaOs, id: string): PropriedadesDaOs =>
  rascunho.terceiros.includes(id) ? rascunho : { ...rascunho, terceiros: [...rascunho.terceiros, id] };

/** A lista de ativos com o terceiro novo, em ordem de nome. */
export const ativosCom = (ativos: DirectoryVendor[], terceiro: DirectoryVendor) =>
  [...ativos.filter(item => item.id !== terceiro.id), terceiro].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
