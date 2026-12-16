import { CHAVES_DOS_FILTROS, filtrosVazios, type FiltrosDoPainel } from './painel';
import { PERIODO_PADRAO, periodoValido, type Periodo } from './periodo';

/**
 * OS FILTROS LEMBRADOS ENTRE VISITAS (facilitador aprovado pelo dono, 15/12): quem volta
 * aos Indicadores, ou volta da Gestão depois de um clique, encontra o recorte em que estava.
 *
 * ⚠️ POR PESSOA: a chave leva o e-mail de quem está logado. No computador da sala que
 * duas pessoas usam, uma não abre a tela no recorte da outra.
 *
 * O que sai daqui é desconfiado como qualquer entrada: valor de forma errada vira o
 * padrão, e valor que deixou de ser opção (a sede saiu do território) é podado pela tela
 * ao calcular — nunca vira filtro que esconde OS sem aparecer.
 */
const PREFIXO = 'serv3-indicadores:';
const TETO_POR_FILTRO = 200;

export interface Memoria {
  periodo: Periodo;
  filtros: FiltrosDoPainel;
}

const chave = (pessoa: string) => `${PREFIXO}${pessoa.trim().toLowerCase()}`;

export function lerMemoria(pessoa: string): Memoria {
  const padrao = { periodo: { ...PERIODO_PADRAO }, filtros: filtrosVazios() };
  if (!pessoa.trim()) return padrao;
  try {
    const bruto = JSON.parse(window.localStorage.getItem(chave(pessoa)) || 'null');
    if (!bruto || typeof bruto !== 'object') return padrao;
    const filtros = filtrosVazios();
    for (const k of CHAVES_DOS_FILTROS) {
      const valores = (bruto as { filtros?: Record<string, unknown> }).filtros?.[k];
      if (Array.isArray(valores)) {
        filtros[k] = [...new Set(valores.filter((v): v is string => typeof v === 'string' && v.length > 0))].slice(0, TETO_POR_FILTRO);
      }
    }
    return { periodo: periodoValido((bruto as { periodo?: unknown }).periodo), filtros };
  } catch {
    return padrao;
  }
}

export function gravarMemoria(pessoa: string, memoria: Memoria) {
  if (!pessoa.trim()) return;
  try {
    window.localStorage.setItem(chave(pessoa), JSON.stringify(memoria));
  } catch {
    // Navegador sem espaço ou em modo privado: a tela funciona, só não lembra.
  }
}
