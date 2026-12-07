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
 * `replaceState`, e não `pushState`: andar pela lista com J/K não pode encher o
 * Voltar do navegador de uma entrada por OS.
 */
export function gravarOsNaUrl(id: string | null) {
  const query = queryComOs(window.location.search, id);
  if (query === window.location.search || (!query && !window.location.search)) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query}${window.location.hash}`);
}
