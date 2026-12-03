import { describe, expect, it } from 'vitest';
import { exigeClassificacao } from '../../api/_lib/transicaoDeEtapa.js';
import { ETAPA } from '../../api/_lib/etapas.js';
import { TICKET_STATUS } from '../../src/constants/ticketStatus';
import { destinoExigeClassificacao } from '../../src/utils/statusChangeGuard';

/**
 * A TELA E O SERVIDOR CONCORDAM SOBRE QUANDO A CLASSIFICAÇÃO É EXIGIDA (F2.0b, 03/12/2026).
 *
 * A regra do servidor mora num módulo que importa `node:crypto` e não pode ir ao
 * navegador; a tela tem uma cópia. Se elas divergirem, a Gestão volta a oferecer uma
 * troca que o servidor recusa ("Classifique o serviço para avançar.") sem mostrar o
 * campo para classificar — o defeito que o auditor achou.
 */
describe('espelho de exigeClassificacao', () => {
  const casos = [...Object.values(TICKET_STATUS), ...Object.values(ETAPA)];

  it.each(casos)('"%s": tela e servidor dão a mesma resposta', destino => {
    expect(destinoExigeClassificacao(destino)).toBe(exigeClassificacao(destino));
  });

  it('a regra que importa: Orçamento em diante exige; Nova OS, Análise e Cancelada não', () => {
    expect(destinoExigeClassificacao(ETAPA.ORCAMENTO)).toBe(true);
    expect(destinoExigeClassificacao(TICKET_STATUS.CLOSED)).toBe(true);
    expect(destinoExigeClassificacao(TICKET_STATUS.NEW)).toBe(false);
    expect(destinoExigeClassificacao(TICKET_STATUS.WAITING_TECH_OPINION)).toBe(false);
    expect(destinoExigeClassificacao(TICKET_STATUS.CANCELED)).toBe(false);
  });
});
