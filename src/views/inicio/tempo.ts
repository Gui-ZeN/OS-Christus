/**
 * AS TRÊS FAIXAS DO TEMPO NO INÍCIO (F3.12), do protótipo aprovado:
 *   - abaixo de 40%: uma linha discreta (o corte da `TempoEmFortaleza` da Hoje);
 *   - 40–89%: "Pode chover", com fundo e ícone parado;
 *   - 90% ou mais (pedido do dono): "Chuva quase certa", com gotas caindo no bloco.
 *
 * ⚠️ PREVISÃO, NUNCA "CHOVENDO". A fonte é um modelo de grade larga que já errou nos dois
 * sentidos (ver `services/weatherApi.ts`); quem diz se está chovendo é o METAR/CEMADEN
 * do aviso por e-mail.
 */
export const CHANCE_RELEVANTE = 40;
export const CHANCE_QUASE_CERTA = 90;

export type FaixaDaChuva = 'seca' | 'pode' | 'quase';

export function faixaDaChuva(chance: number): FaixaDaChuva {
  if (chance >= CHANCE_QUASE_CERTA) return 'quase';
  if (chance >= CHANCE_RELEVANTE) return 'pode';
  return 'seca';
}

export const quandoDoPico = (horas: number) => (horas === 0 ? 'nesta hora' : `em ${horas} h`);
