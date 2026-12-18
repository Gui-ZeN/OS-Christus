import { etapaSeguinte, motivoExigido, pedeLocal } from '../../../api/_lib/acoesDaOs.js';
import { avisoChegaAoSolicitante } from '../../../api/_lib/avisoAoSolicitante.js';
import { ETAPA, ORDEM_DAS_ETAPAS, etapaDe, etapaEmAberto, statusCanonicoDaEtapa } from '../../../api/_lib/etapas.js';
import { getAllowedNextStatuses, type AppActorRole } from '../../constants/statusFlow';
import type { TicketStatus } from '../../constants/ticketStatus';
import type { Ticket } from '../../types';
import { destinoExigeClassificacao, motivoQueImpedeEtapa } from '../../utils/statusChangeGuard';

/**
 * PARA ONDE A OS PODE IR, NA ORDEM EM QUE A PESSOA PROCURA (F2.1e, 12/2026).
 *
 * Medido pelo `operacao`: trocar etapa é 85% das ações de Gestor, e o caminho comum é
 * andar uma casa ou PULAR para o fim (de Em análise, 75% das saídas de agosto foram
 * direto a Encerrada). Por isso "Avançar" e "Concluir" ficam em destaque, e o resto
 * (voltar, pular para o meio, cancelar) num grupo menor.
 *
 * As etapas oferecidas são as mesmas da Caixa e da Gestão antiga
 * (`getAllowedNextStatuses`, em etapas); a regra do motivo é a do SERVIDOR.
 */
export interface DestinosDaEtapa {
  /** A casa seguinte (saindo da execução, é a própria Concluída). `null` encerrada. */
  avancar: string | null;
  /** "Concluir" em destaque ao lado do avançar, quando a seguinte não é ela. */
  concluir: boolean;
  /** Reabrindo: onde a OS volta por padrão (Concluída → Em execução; Cancelada → Nova OS). */
  reabrirEm: string | null;
  /** As demais etapas, na ordem do fluxo, sem Concluída e sem Cancelada. */
  outras: string[];
  cancelar: boolean;
  reabrindo: boolean;
}

export function destinosDaEtapa(status: string, papel: AppActorRole): DestinosDaEtapa {
  const atual = etapaDe(status);
  const permitidas = new Set(getAllowedNextStatuses(papel, 'inbox', status as TicketStatus).map(etapaDe));
  // A etapa atual a ação recusaria (`mesma-etapa`).
  const opcoes = ORDEM_DAS_ETAPAS.filter(etapa => etapa !== atual && permitidas.has(etapa));

  if (!etapaEmAberto(status)) {
    /*
     * ⚠️ REABRIR É VOLTAR AO TRABALHO: só as etapas abertas. Concluída → Cancelada (ou o
     * contrário) não reabre nada, e no botão "Reabrir" seria uma surpresa. A sugerida é a
     * mesma da Caixa (`resolveReopenStatus`).
     */
    const abertas = opcoes.filter(etapa => etapa !== ETAPA.CONCLUIDA && etapa !== ETAPA.CANCELADA);
    const sugerida = atual === ETAPA.CONCLUIDA ? ETAPA.EXECUCAO : ETAPA.NOVA;
    const reabrirEm = abertas.includes(sugerida) ? sugerida : abertas[0] ?? null;
    return {
      avancar: null,
      concluir: false,
      reabrirEm,
      outras: abertas.filter(etapa => etapa !== reabrirEm),
      cancelar: false,
      reabrindo: true,
    };
  }

  /*
   * ⚠️ DE NOVA OS SE SAI PELO TRIAR OU CANCELANDO (F3.5, guarda G do servidor): a ação
   * `trocar-etapa` recusa qualquer outro destino com `use-aceitar`, porque aceitar exige
   * equipe, urgência e local. Oferecer "Avançar · Em análise" aqui seria um botão que
   * sempre falha; o aceite é o modal Triar (`ModalTriar`).
   */
  if (atual === ETAPA.NOVA) {
    return { avancar: null, concluir: false, reabrirEm: null, outras: [], cancelar: opcoes.includes(ETAPA.CANCELADA), reabrindo: false };
  }

  const seguinte = etapaSeguinte(status);
  const avancar = seguinte && opcoes.includes(seguinte) ? seguinte : null;
  return {
    avancar,
    concluir: avancar !== ETAPA.CONCLUIDA && opcoes.includes(ETAPA.CONCLUIDA),
    reabrirEm: null,
    outras: opcoes.filter(etapa => etapa !== avancar && etapa !== ETAPA.CONCLUIDA && etapa !== ETAPA.CANCELADA),
    cancelar: opcoes.includes(ETAPA.CANCELADA),
    reabrindo: false,
  };
}

/*
 * ATALHOS 1–6 NO MODAL DE ETAPA (dono, 09/12). O número é a POSIÇÃO FIXA da etapa no
 * fluxo, não a do botão na tela: "3" é sempre Em orçamento, em qualquer OS — a posição
 * do botão muda com a etapa atual, e a mão não decora o que muda. Concluir e Cancelar
 * ficam sem número: fechar uma OS não pode depender de um dígito escapado.
 */
const ETAPAS_DOS_ATALHOS = ORDEM_DAS_ETAPAS.slice(0, 6);

export function etapaDoAtalho(tecla: string): string | null {
  return /^[1-6]$/.test(tecla) ? ETAPAS_DOS_ATALHOS[Number(tecla) - 1] : null;
}

export function atalhoDaEtapa(etapa: string): string | null {
  const i = ETAPAS_DOS_ATALHOS.indexOf(etapa);
  return i >= 0 ? String(i + 1) : null;
}

/** Para onde a OS vai em relação a onde está: é o que o rótulo do motivo diz. */
export type TipoDaMudanca = 'avanca' | 'volta' | 'pula' | 'cancela' | 'reabre';

export function tipoDaMudanca(status: string, destino: string): TipoDaMudanca {
  if (!etapaEmAberto(status)) return 'reabre';
  if (destino === ETAPA.CANCELADA) return 'cancela';
  if (etapaSeguinte(status) === destino) return 'avanca';
  const daqui = ORDEM_DAS_ETAPAS.indexOf(etapaDe(status));
  return daqui >= 0 && ORDEM_DAS_ETAPAS.indexOf(destino) < daqui ? 'volta' : 'pula';
}

/**
 * O QUE O DESTINO PEDE ALÉM DO CLIQUE. Sem nada, o clique já grava: é o "E, Enter" de
 * dois toques. Com qualquer um, o modal abre a confirmação com o campo que falta.
 *
 *  · `motivo`: a MESMA função da ação (`motivoExigido`), não um espelho;
 *  · `classificacao`: o destino exige o serviço classificado e a OS não tem uma
 *    classificação válida, ou a trava do Parecer (`motivoQueImpedeEtapa`) segura;
 *  · `local`: a OS não tem Ambiente e Andar e o destino avança ou conclui (`pedeLocal`, a
 *    regra do servidor). Não é trava: a OS sem local não vira "Travada" na lista;
 *  · `aviso`: o destino avisa o solicitante (`avisoChegaAoSolicitante`, a regra do
 *    servidor). ⚠️ O servidor AVISA quando a tela não diz nada (`avisar !== false`): um
 *    clique direto num destino que avisa decidiria o e-mail sem a pessoa ver.
 */
export interface OQueODestinoPede {
  motivo: boolean;
  classificacao: boolean;
  local: boolean;
  aviso: boolean;
}

export function oQueODestinoPede(
  ticket: Ticket,
  destino: string,
  { classificacaoValida }: { classificacaoValida: boolean }
): OQueODestinoPede {
  const statusDestino = statusCanonicoDaEtapa(destino) as string | null;
  if (!statusDestino) return { motivo: true, classificacao: false, local: false, aviso: false };
  return {
    motivo: motivoExigido(ticket.status, destino),
    classificacao:
      (destinoExigeClassificacao(statusDestino) && !classificacaoValida) ||
      motivoQueImpedeEtapa(ticket, statusDestino) !== null,
    local: pedeLocal(ticket, destino),
    aviso: avisoChegaAoSolicitante(ticket, statusDestino, ticket.status),
  };
}

export const gravaNoClique = (pede: OQueODestinoPede) => !pede.motivo && !pede.classificacao && !pede.local && !pede.aviso;
