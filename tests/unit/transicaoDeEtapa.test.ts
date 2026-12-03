import { describe, expect, it } from 'vitest';
import { exigeClassificacao, lerClassificacao } from '../../api/_lib/transicaoDeEtapa.js';

/**
 * A CLASSIFICAÇÃO É EXIGIDA PELO DESTINO (decisão do dono, F2.0, seguranca item 2).
 *
 * Antes a regra olhava a ORIGEM ("sair de Em análise"): Nova OS → Orçamento e Encerrada →
 * Orçamento passavam sem classificação. Agora todo destino de Orçamento em diante exige
 * classificação válida, venha de onde vier. Cancelada continua livre.
 */
describe('exigeClassificacao — pelo destino', () => {
  it('de Orçamento em diante, todo status exige', () => {
    for (const status of [
      'Aguardando Orçamento', 'Aguardando Aprovação do Orçamento',
      'Aguardando Anexo de Contrato', 'Aguardando Ações Preliminares',
      'Aguardando Execução',
      'Em andamento', 'Aguardando aprovação da manutenção', 'Aguardando pagamento',
      'Encerrada',
    ]) {
      expect(exigeClassificacao(status), status).toBe(true);
    }
  });

  it('Nova OS, Em análise e Cancelada não exigem', () => {
    for (const status of ['Nova OS', 'Aguardando Parecer Técnico', 'Aguardando Aprovação da Solução', 'Cancelada']) {
      expect(exigeClassificacao(status), status).toBe(false);
    }
  });

  it('status fora do mapa não exige (o PATCH já o recusa como inválido antes)', () => {
    expect(exigeClassificacao('Status Legado X')).toBe(false);
    expect(exigeClassificacao('')).toBe(false);
  });
});

describe('lerClassificacao — a forma, antes do catálogo', () => {
  it('ausente é null', () => {
    expect(lerClassificacao(undefined)).toEqual({ classificacao: null });
    expect(lerClassificacao(null)).toEqual({ classificacao: null });
  });

  it('ids em texto, sem virar caminho do Firestore', () => {
    expect(lerClassificacao({ macroServiceId: 'm', serviceCatalogId: 's' })).toEqual({ classificacao: { macroServiceId: 'm', serviceCatalogId: 's' } });
    for (const ruim of ['pintura', ['m'], { macroServiceId: ['m'], serviceCatalogId: 's' }, { macroServiceId: 'a/b', serviceCatalogId: 's' },
      { macroServiceId: '..', serviceCatalogId: 's' }, { macroServiceId: '__x__', serviceCatalogId: 's' }, { macroServiceId: 'm', serviceCatalogId: '' }]) {
      expect(lerClassificacao(ruim)).toHaveProperty('erro');
    }
  });
});
