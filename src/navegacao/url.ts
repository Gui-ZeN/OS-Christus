import { normalizarIdDaOs } from '../services/ticketsApi';
import type { ViewState } from '../types';
import { ORDENS_DA_FILA, PLACAS_DA_FILA, SEM_RESPONSAVEL, type OrdemDaFila, type PlacaDaFila } from '../views/gestao/fila';

/**
 * A OS SELECIONADA NA URL (`/gestao?os=OS-0123`), sem roteador.
 *
 * É o que faz a OS aberta na Gestão sobreviver ao recarregar e ir junto num link
 * copiado. Vale só dentro da Gestão: quem apaga o parâmetro ao sair da tela é
 * o efeito de URL do `AppContext`, o mesmo que já cuida de `?acompanhar=`.
 *
 * A tela vai no CAMINHO (`/gestao`, 17/12), e não mais num `view=gestao` que estas funções
 * tinham de gravar junto com cada parâmetro da Gestão: quem leva à Gestão grava o parâmetro
 * e chama `navigateTo('gestao')`, que troca o caminho.
 *
 * ⚠️ O VALOR DA URL É DE QUALQUER UM. Só passa o que tem formato de OS
 * (`normalizarIdDaOs`); o resto vira "nenhuma OS". Que a pessoa possa VER aquela OS
 * continua sendo decisão do servidor: a Gestão só acha a linha se ela veio na lista,
 * e quem não tem a Gestão é mandado embora pelo App antes de a tela montar.
 */
export const PARAMETRO_DA_OS = 'os';
const TELA = 'gestao';

/** A OS de uma query string (`?os=OS-0123`), já normalizada; `null` se não houver ou não tiver formato de OS. */
export function osDaQuery(query: string): string | null {
  return normalizarIdDaOs(new URLSearchParams(query).get(PARAMETRO_DA_OS));
}

/** A mesma query com a OS trocada (ou tirada, com `null`). Os outros parâmetros ficam como estão. */
export function queryComOs(query: string, id: string | null): string {
  const params = new URLSearchParams(query);
  const os = id ? normalizarIdDaOs(id) : null;
  if (os) params.set(PARAMETRO_DA_OS, os);
  else params.delete(PARAMETRO_DA_OS);
  const texto = params.toString();
  return texto ? `?${texto}` : '';
}

export const lerOsDaUrl = () => osDaQuery(window.location.search);

/**
 * O TRIAR NA CHEGADA (F3.5): `/gestao?os=OS-0123&triar=1`. É como o "Aceitar OS" da
 * Caixa leva à Gestão: a Caixa não aceita mais, e a Gestão abre a OS com o Triar por cima.
 * A Gestão lê o pedido ao montar e o tira da URL (`tirarTriarDaUrl`): recarregar depois de
 * fechar o modal não o reabre. Só abre se a OS ainda estiver em Nova OS (decisão da tela).
 */
export const PARAMETRO_DO_TRIAR = 'triar';

export function queryDoTriar(query: string, id: string): string {
  const params = new URLSearchParams(queryComOs(query, id));
  if (!params.has(PARAMETRO_DA_OS)) return queryComOs(query, null);
  params.set(PARAMETRO_DO_TRIAR, '1');
  return `?${params.toString()}`;
}

export const triarNaQuery = (query: string) => new URLSearchParams(query).get(PARAMETRO_DO_TRIAR) === '1';
export const lerTriarDaUrl = () => triarNaQuery(window.location.search);

/** Grava `?os=…&triar=1` na URL; quem chama troca de tela em seguida (`navigateTo('gestao')`). */
export function pedirTriarNaUrl(id: string) {
  const query = queryDoTriar(window.location.search, id);
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${window.location.hash}`);
}

export function tirarTriarDaUrl() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has(PARAMETRO_DO_TRIAR)) return;
  params.delete(PARAMETRO_DO_TRIAR);
  const texto = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${texto ? `?${texto}` : ''}${window.location.hash}`);
}

/**
 * O RECORTE QUE VEM DOS INDICADORES (F3.10): `/gestao?recorte=0012.0345&de=…`.
 *
 * Clicar num número ou numa barra dos Indicadores abre ESSAS OS na Gestão. O recorte
 * leva a LISTA das OS, e não os filtros: a Gestão não sabe calcular "abertas no período
 * com urgência alta na equipe X", e refazer a conta lá seria a segunda cópia de cada
 * regra do painel. Os números vão sem o "OS-" (`0012` é `OS-0012`), separados por ponto.
 *
 * ⚠️ NÃO EXPÕE NADA: a Gestão só mostra as linhas que o servidor já lhe deu. Um id de
 * fora do território (link de outra pessoa, URL escrita à mão) simplesmente não acha
 * linha, e a faixa diz quantas não estão na lista. O texto `de` é só o rótulo da faixa:
 * vem de qualquer um, então é cortado e desenhado como texto, nunca como HTML.
 *
 * Fica na URL enquanto a Gestão mostra o recorte (sobrevive ao recarregar); a Gestão o
 * tira ao voltar à fila toda e ao sair da tela (`tirarRecorteDaUrl`).
 */
export const PARAMETRO_DO_RECORTE = 'recorte';
export const PARAMETRO_DO_ROTULO = 'de';
/** Mais que isso não é recorte de painel, é URL fabricada: o resto é ignorado. */
const TETO_DO_RECORTE = 5000;
const TETO_DO_ROTULO = 160;

export interface RecorteDaGestao {
  ids: string[];
  rotulo: string;
}

export function queryDoRecorte(query: string, ids: string[], rotulo: string, abrir: string | null = null): string {
  const params = new URLSearchParams(abrir ? queryComOs(query, abrir) : queryComOs(query, null));
  const numeros = [...new Set(ids.map(id => normalizarIdDaOs(id)).filter((id): id is string => Boolean(id)))].map(id =>
    id.slice('OS-'.length)
  );
  params.set(PARAMETRO_DO_RECORTE, numeros.join('.'));
  params.set(PARAMETRO_DO_ROTULO, rotulo.trim().slice(0, TETO_DO_ROTULO));
  return `?${params.toString()}`;
}

/** O recorte de uma query; `null` sem o parâmetro. Lista vazia é recorte de zero OS, que existe. */
export function recorteDaQuery(query: string): RecorteDaGestao | null {
  const params = new URLSearchParams(query);
  if (!params.has(PARAMETRO_DO_RECORTE)) return null;
  const ids = (params.get(PARAMETRO_DO_RECORTE) || '')
    .split('.')
    .slice(0, TETO_DO_RECORTE)
    .map(numero => normalizarIdDaOs(`OS-${numero}`))
    .filter((id): id is string => Boolean(id));
  const rotulo = (params.get(PARAMETRO_DO_ROTULO) || '').replace(/\s+/g, ' ').trim().slice(0, TETO_DO_ROTULO);
  return { ids: [...new Set(ids)], rotulo: rotulo || 'Recorte dos Indicadores' };
}

export const lerRecorteDaUrl = () => recorteDaQuery(window.location.search);

/** Grava o recorte na URL; quem chama troca de tela em seguida (`navigateTo('gestao')`). */
export function pedirRecorteNaUrl(ids: string[], rotulo: string, abrir: string | null = null) {
  const query = queryDoRecorte(window.location.search, ids, rotulo, abrir);
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${window.location.hash}`);
}

export function tirarRecorteDaUrl() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has(PARAMETRO_DO_RECORTE) && !params.has(PARAMETRO_DO_ROTULO)) return;
  params.delete(PARAMETRO_DO_RECORTE);
  params.delete(PARAMETRO_DO_ROTULO);
  const texto = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${texto ? `?${texto}` : ''}${window.location.hash}`);
}

/**
 * OS FILTROS DA FILA NA URL (F3.12, C2): `/gestao?placa=agua&minhas=1&ordem=recente
 * &equipe=Civil&equipe=Elétrica&responsavel=1a2b3c4d&responsavel=none`.
 *
 * É a porta do Início para a Gestão ("N de goteira" abre a placa Goteira) e o que faz o
 * filtro sobreviver ao recarregar. Lidos na montagem da Gestão; mexer num filtro reescreve.
 *
 * ⚠️ EQUIPE E RESPONSÁVEL SE REPETEM (`equipe=a&equipe=b`), em vez da lista separada por
 * ponto do `recorte`: nome de equipe pode ter ponto. O `recorte` pode usar o ponto porque
 * só leva números.
 *
 * ⚠️ O RESPONSÁVEL VAI COMO CÓDIGO, NUNCA COMO E-MAIL (`seguranca`, R1, F3.12): ver
 * `codigoDoResponsavel`.
 *
 * ⚠️ O VALOR DA URL É DE QUALQUER UM, como o resto deste arquivo: placa fora de
 * `PLACAS_DA_FILA` vira `todas`, ordem desconhecida vira `parada`, e equipe ou responsável
 * que não existe na lista carregada é ignorado pela Gestão (ela compara com as opções).
 * Nada daqui decide o que a pessoa vê: a lista é a que o servidor mandou.
 *
 * PRECEDÊNCIA: `os` abre por cima de tudo (o painel abre com qualquer filtro); com
 * `recorte`, os filtros da URL não valem (a lista é a do recorte, e voltar à fila toda não
 * acende de surpresa uma placa que ninguém viu). A ordem vale sempre: ela não esconde OS.
 */
export const PARAMETRO_DA_PLACA = 'placa';
export const PARAMETRO_DE_MINHAS = 'minhas';
export const PARAMETRO_DA_ORDEM = 'ordem';
export const PARAMETRO_DA_EQUIPE = 'equipe';
export const PARAMETRO_DO_RESPONSAVEL = 'responsavel';
const PARAMETROS_DA_FILA = [PARAMETRO_DA_PLACA, PARAMETRO_DE_MINHAS, PARAMETRO_DA_ORDEM, PARAMETRO_DA_EQUIPE, PARAMETRO_DO_RESPONSAVEL];
/** Mais que isso não é filtro de alguém, é URL fabricada: o resto é ignorado. */
const TETO_DA_LISTA_DA_FILA = 50;
const TETO_DO_VALOR = 160;

export interface FiltrosDaFila {
  placa: PlacaDaFila;
  minhas: boolean;
  ordem: OrdemDaFila;
  equipes: string[];
  /** Códigos (`codigoDoResponsavel`), nunca e-mails; `none` é "Sem responsável" (`SEM_RESPONSAVEL`). */
  responsaveis: string[];
}

export const FILTROS_PADRAO_DA_FILA: FiltrosDaFila = { placa: 'todas', minhas: false, ordem: 'parada', equipes: [], responsaveis: [] };

const listaDaQuery = (params: URLSearchParams, nome: string, normalizar: (v: string) => string = v => v) => [
  ...new Set(
    params
      .getAll(nome)
      .slice(0, TETO_DA_LISTA_DA_FILA)
      .map(v => normalizar(v.replace(/\s+/g, ' ').trim().slice(0, TETO_DO_VALOR)))
      .filter(Boolean)
  ),
];

/** Os filtros da fila de uma query, com a precedência acima (o recorte anula os filtros). */
export function filtrosDaQuery(query: string): FiltrosDaFila {
  const params = new URLSearchParams(query);
  const ordemPedida = params.get(PARAMETRO_DA_ORDEM) as OrdemDaFila;
  const ordem = ORDENS_DA_FILA.includes(ordemPedida) ? ordemPedida : 'parada';
  if (params.has(PARAMETRO_DO_RECORTE)) return { ...FILTROS_PADRAO_DA_FILA, ordem };
  const placaPedida = params.get(PARAMETRO_DA_PLACA);
  return {
    placa: PLACAS_DA_FILA.find(p => p.id === placaPedida)?.id ?? 'todas',
    minhas: params.get(PARAMETRO_DE_MINHAS) === '1',
    ordem,
    equipes: listaDaQuery(params, PARAMETRO_DA_EQUIPE),
    responsaveis: listaDaQuery(params, PARAMETRO_DO_RESPONSAVEL, v => v.toLowerCase()),
  };
}

/**
 * A mesma query com os filtros da fila trocados. O padrão não vai escrito (a URL de quem não
 * filtrou nada fica limpa).
 */
export function queryDaFila(query: string, filtros: FiltrosDaFila): string {
  const params = new URLSearchParams(query);
  for (const nome of PARAMETROS_DA_FILA) params.delete(nome);
  if (filtros.placa !== 'todas') params.set(PARAMETRO_DA_PLACA, filtros.placa);
  if (filtros.minhas) params.set(PARAMETRO_DE_MINHAS, '1');
  if (filtros.ordem !== 'parada') params.set(PARAMETRO_DA_ORDEM, filtros.ordem);
  for (const equipe of filtros.equipes) params.append(PARAMETRO_DA_EQUIPE, equipe);
  for (const responsavel of filtros.responsaveis) params.append(PARAMETRO_DO_RESPONSAVEL, responsavel);
  const texto = params.toString();
  return texto ? `?${texto}` : '';
}

export const lerFiltrosDaUrl = () => filtrosDaQuery(window.location.search);

/**
 * O RESPONSÁVEL NA URL É UM CÓDIGO CURTO, NÃO O E-MAIL (`seguranca`, R1, F3.12).
 *
 * ⚠️ A URL VAZA: fica no histórico, vai no link colado no chat e no print, e o navegador a
 * manda no `Referer` para quem a página chamar. O código é um resumo estável do e-mail em
 * minúsculas (FNV-1a de 32 bits, 8 hex), e a Gestão o resolve contra os responsáveis que
 * ela tem na mão (`responsaveisDosCodigos`). Não é segredo — quem tem a lista recalcula —,
 * é só não escrever o e-mail. "Sem responsável" continua `none`.
 */
export function codigoDoResponsavel(email: string): string {
  if (email === SEM_RESPONSAVEL) return SEM_RESPONSAVEL;
  const texto = email.trim().toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Os e-mails dos códigos da URL, pelos responsáveis carregados. Código que não casa com
 * ninguém é ignorado; dois e-mails com o mesmo código (raro: 32 bits) ficam com o primeiro
 * na ordem alfabética, para o mesmo link dar sempre o mesmo filtro.
 */
export function responsaveisDosCodigos(codigos: string[], emails: Iterable<string>): string[] {
  const porCodigo = new Map<string, string>();
  for (const email of [...emails].sort()) {
    const codigo = codigoDoResponsavel(email);
    if (!porCodigo.has(codigo)) porCodigo.set(codigo, email);
  }
  const achados = codigos.map(codigo => (codigo === SEM_RESPONSAVEL ? SEM_RESPONSAVEL : porCodigo.get(codigo)));
  return [...new Set(achados.filter((email): email is string => Boolean(email)))];
}

export function gravarFiltrosNaUrl(filtros: FiltrosDaFila) {
  const query = queryDaFila(window.location.search, filtros);
  if (query === window.location.search || (!query && !window.location.search)) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${window.location.hash}`);
}

/** Grava os filtros (o que não vier fica no padrão); quem chama troca de tela em seguida (`navigateTo('gestao')`). */
export function pedirFilaNaUrl(filtros: Partial<FiltrosDaFila>) {
  tirarRecorteDaUrl();
  gravarFiltrosNaUrl({ ...FILTROS_PADRAO_DA_FILA, ...filtros });
}

/**
 * A BUSCA QUE VEM DO TOPO DO INÍCIO E DOS INDICADORES (17/12): `/gestao?busca=vazamento`.
 *
 * Essas telas não têm lista própria; o campo do topo leva a busca à Gestão (ou, para o
 * Usuario, às Minhas solicitações). A Gestão a lê ao montar e a mantém na URL
 * até a pessoa mexer na busca ou sair da tela; as Minhas solicitações a leem e tiram.
 *
 * ⚠️ O VALOR DA URL É DE QUALQUER UM: é só texto de busca, cortado, que filtra a lista que
 * o servidor já mandou. Não abre nada sozinho.
 */
export const PARAMETRO_DA_BUSCA = 'busca';

export const buscaDaQuery = (query: string) =>
  (new URLSearchParams(query).get(PARAMETRO_DA_BUSCA) || '').replace(/\s+/g, ' ').trim().slice(0, TETO_DO_VALOR);
export const lerBuscaDaUrl = () => buscaDaQuery(window.location.search);

/** Grava a busca; quem chama troca de tela em seguida (a Gestão, ou as Minhas solicitações). */
export function gravarBuscaNaUrl(texto: string) {
  const params = new URLSearchParams(window.location.search);
  params.set(PARAMETRO_DA_BUSCA, texto.replace(/\s+/g, ' ').trim().slice(0, TETO_DO_VALOR));
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}${window.location.hash}`);
}

export function tirarBuscaDaUrl() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has(PARAMETRO_DA_BUSCA)) return;
  params.delete(PARAMETRO_DA_BUSCA);
  const texto = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${texto ? `?${texto}` : ''}${window.location.hash}`);
}

/** Ao sair da Gestão: os filtros são dela, não do app. */
export function tirarFiltrosDaUrl() {
  const params = new URLSearchParams(window.location.search);
  if (!PARAMETROS_DA_FILA.some(nome => params.has(nome))) return;
  for (const nome of PARAMETROS_DA_FILA) params.delete(nome);
  const texto = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${texto ? `?${texto}` : ''}${window.location.hash}`);
}

/**
 * AS URLS DE ANTES DA VIRADA (F3.12, C1). A Caixa, a Gestão de OS e a Hoje saíram, mas os
 * links delas continuam por aí: favoritos, e-mails antigos, a volta do login
 * (`redirectView`) de quem estava numa delas quando a sessão venceu. Sem tradução, a tela
 * pedida não existe e a pessoa via a tela em branco.
 *
 *  · `inbox&ticketId=X` → `gestao&os=X` (id sem formato de OS → só `gestao`);
 *  · `inbox` / `os-board` → `gestao`;  `today` → `home` (o Início);
 *  · os filtros da Caixa (`status`, `priority`, `region`, `site`, `type`) saem: nenhuma
 *    tela os lê, e a Gestão tem os dela (`placa`, `equipe`…).
 *
 * Vale para `view` e `redirectView`. O resto fica como está (`finance&ticketId=` inclusive).
 * Devolve a MESMA string quando não há nada antigo: quem chama compara para não regravar.
 * ⚠️ O `ticketId` passa por `normalizarIdDaOs`, como todo id que vem da URL.
 */
const TELAS_QUE_VIRARAM_GESTAO = ['inbox', 'os-board'];
const FILTROS_DA_CAIXA = ['status', 'priority', 'region', 'site', 'type'];

export function traduzirQueryAntiga(query: string): string {
  const params = new URLSearchParams(query);
  let mudou = false;
  for (const nome of ['view', 'redirectView']) {
    const tela = params.get(nome);
    if (tela === 'today') {
      params.set(nome, 'home');
      mudou = true;
    } else if (tela && TELAS_QUE_VIRARAM_GESTAO.includes(tela)) {
      params.set(nome, TELA);
      const os = tela === 'inbox' ? normalizarIdDaOs(params.get('ticketId')) : null;
      if (os && !params.has(PARAMETRO_DA_OS)) params.set(PARAMETRO_DA_OS, os);
      params.delete('ticketId');
      mudou = true;
    }
  }
  for (const nome of FILTROS_DA_CAIXA) {
    if (!params.has(nome)) continue;
    params.delete(nome);
    mudou = true;
  }
  if (!mudou) return query;
  const texto = params.toString();
  return texto ? `?${texto}` : '';
}

/**
 * AS TELAS DA EQUIPE TÊM CAMINHO (17/12): `/gestao?os=OS-0287`, e não mais
 * `/?view=gestao&os=OS-0287`. O resto do estado (OS, filtros, recorte, busca) continua na query.
 *
 * As rotas antigas de aba (`audit-logs`, `email-health`, `users`) abrem a aba delas nas
 * Configurações e mostram o caminho dela; recarregar ali volta à aba padrão.
 *
 * ⚠️ CADA CAMINHO DAQUI PRECISA DE UM REWRITE NO `vercel.json`: sem ele a Vercel responde
 * 404 a quem recarrega ou abre o link (o Vite de desenvolvimento esconde isso, porque devolve
 * o `index.html` para qualquer caminho).
 *
 * ⚠️ AS PÁGINAS PÚBLICAS NÃO MUDAM: `?tracking=`, `/tracking/<chave>`, `?acompanhar=`,
 * `?avaliar=`, `?confirmar=`, `?revisar=`, `?view=public-form` e `?view=login` já foram
 * mandadas por e-mail e são lidas como sempre (efeito de entrada do `AppContext`).
 */
const CAMINHO_DA_TELA = new Map<ViewState, string>([
  ['home', '/inicio'],
  ['gestao', '/gestao'],
  ['finance', '/financeiro'],
  ['kpi', '/indicadores'],
  ['triagem', '/triagem'],
  ['terceiros', '/terceiros'],
  ['catalogo', '/catalogo'],
  ['settings', '/configuracoes'],
  ['audit-logs', '/configuracoes'],
  ['email-health', '/configuracoes'],
  ['users', '/configuracoes'],
]);
/** O caminho leva à tela "dona" dele; as rotas de aba ficam de fora (o 1º da lista vence). */
const TELA_DO_CAMINHO = new Map<string, ViewState>([...CAMINHO_DA_TELA].reverse().map(([tela, caminho]) => [caminho, tela]));

/** O caminho de uma tela da equipe (`/financeiro`); `null` para as públicas, o login e a entrada. */
export const caminhoDaTela = (tela: string): string | null => CAMINHO_DA_TELA.get(tela as ViewState) ?? null;

/** A tela de um caminho, com ou sem a barra final; `null` se não for de tela (inclusive `/`). */
export const telaDoCaminho = (caminho: string): ViewState | null =>
  TELA_DO_CAMINHO.get(caminho.length > 1 && caminho.endsWith('/') ? caminho.slice(0, -1) : caminho) ?? null;

/**
 * A tela de um nome guardado na URL (`redirectView`): o caminho novo, com ou sem a barra
 * (`indicadores`), ou o nome antigo (`kpi`), que ainda chega em link velho. Só devolve tela
 * da lista: nada da URL vira destino livre.
 */
export function telaDoNome(nome: string | null): ViewState | null {
  if (!nome) return null;
  if (CAMINHO_DA_TELA.has(nome as ViewState)) return nome as ViewState;
  return telaDoCaminho(nome.startsWith('/') ? nome : `/${nome}`);
}

/**
 * O ENDEREÇO DO BOOT, JÁ NO FORMATO NOVO: traduz as URLs antigas (`traduzirQueryAntiga`) e
 * tira a tela da query para o caminho (`/?view=finance` → `/financeiro`). O `ticketId` sai
 * junto: era o id da OS na Caixa, e nenhuma tela de hoje o lê.
 *
 * O `?view=` vence o caminho: um link antigo relativo, aberto de dentro de uma tela
 * (`/inicio?view=gestao&minhas=1`), vai para a Gestão. `tela` é `null` quando o endereço
 * não diz tela nenhuma (a raiz, um caminho desconhecido, as páginas públicas, que o efeito de
 * entrada resolve): quem chama mostra a entrada, nunca uma tela em branco.
 */
export function traduzirEndereco(caminho: string, query: string): { caminho: string; query: string; tela: ViewState | null } {
  const traduzida = traduzirQueryAntiga(query);
  const params = new URLSearchParams(traduzida);
  const pedida = params.get('view');
  const tela = pedida && CAMINHO_DA_TELA.has(pedida as ViewState) ? (pedida as ViewState) : null;
  if (tela) {
    params.delete('view');
    params.delete('ticketId');
    const texto = params.toString();
    return { caminho: caminhoDaTela(tela)!, query: texto ? `?${texto}` : '', tela };
  }
  if (pedida === 'login' || pedida === 'public-form') return { caminho, query: traduzida, tela: pedida };
  return { caminho, query: traduzida, tela: telaDoCaminho(caminho) };
}

/**
 * `replaceState`, e não `pushState`: andar pela lista com J/K não pode encher o
 * Voltar do navegador de uma entrada por OS.
 */
export function gravarOsNaUrl(id: string | null) {
  const query = queryComOs(window.location.search, id);
  if (query === window.location.search || (!query && !window.location.search)) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${window.location.hash}`);
}
