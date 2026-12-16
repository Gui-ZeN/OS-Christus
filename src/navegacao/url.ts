import { normalizarIdDaOs } from '../services/ticketsApi';

/**
 * A OS SELECIONADA NA URL (`?view=gestao&os=OS-0123`), sem roteador.
 *
 * É o que faz a OS aberta na Gestão sobreviver ao recarregar e ir junto num link
 * copiado. Vale só dentro da Gestão: quem apaga os dois parâmetros ao sair da tela é
 * o efeito de URL do `AppContext`, o mesmo que já cuida de `?acompanhar=`.
 *
 * ⚠️ O `view=gestao` VAI JUNTO COM O `os`. Sem ele o link copiado era `/?os=OS-0123`,
 * e o colega que o abria caía na última tela DELE (guardada no navegador), que apaga
 * o `os`: o link não levava a lugar nenhum. O `AppContext` tira o `view` ao entrar na
 * tela; é a Gestão que o devolve, aqui, sempre que grava a OS.
 *
 * ⚠️ O VALOR DA URL É DE QUALQUER UM. Só passa o que tem formato de OS
 * (`normalizarIdDaOs`); o resto vira "nenhuma OS". Que a pessoa possa VER aquela OS
 * continua sendo decisão do servidor: a Gestão só acha a linha se ela veio na lista,
 * e quem não tem a Gestão é mandado embora pelo App antes de a tela montar.
 */
export const PARAMETRO_DA_OS = 'os';
const TELA = 'gestao';

/** A OS de uma query string (`?view=x&os=OS-0123`), já normalizada; `null` se não houver ou não tiver formato de OS. */
export function osDaQuery(query: string): string | null {
  return normalizarIdDaOs(new URLSearchParams(query).get(PARAMETRO_DA_OS));
}

/**
 * A mesma query com a OS trocada (ou tirada, com `null`), e o `view=gestao` que a
 * acompanha. Os outros parâmetros ficam como estão; um `view` de outra tela não é tocado ao tirar.
 */
export function queryComOs(query: string, id: string | null): string {
  const params = new URLSearchParams(query);
  const os = id ? normalizarIdDaOs(id) : null;
  if (os) {
    params.set(PARAMETRO_DA_OS, os);
    params.set('view', TELA);
  } else {
    params.delete(PARAMETRO_DA_OS);
    if (params.get('view') === TELA) params.delete('view');
  }
  const texto = params.toString();
  return texto ? `?${texto}` : '';
}

export const lerOsDaUrl = () => osDaQuery(window.location.search);

/**
 * O TRIAR NA CHEGADA (F3.5): `?view=gestao&os=OS-0123&triar=1`. É como o "Aceitar OS" da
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
 * O RECORTE QUE VEM DOS INDICADORES (F3.10): `?view=gestao&recorte=0012.0345&de=…`.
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
  params.set('view', TELA);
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
 * `replaceState`, e não `pushState`: andar pela lista com J/K não pode encher o
 * Voltar do navegador de uma entrada por OS.
 */
export function gravarOsNaUrl(id: string | null) {
  const query = queryComOs(window.location.search, id);
  if (query === window.location.search || (!query && !window.location.search)) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${window.location.hash}`);
}
