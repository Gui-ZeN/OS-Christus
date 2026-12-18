import {
  AMBIENTES,
  AMBIENTES_A_VISTA,
  AMBIENTE_OUTRO,
  ANDAR_NAO_SE_APLICA,
  MAX_AMBIENTES,
  MAX_DETALHE,
  todosSemAndar,
} from '../../../api/_lib/localDaOs.js';
import { AVISO_ETAPA_MUDOU, AVISO_SEM_RESPOSTA } from '../../hooks/useTrocaDeEtapa';
import type { DadosDoAceite } from '../../services/acoesDaOsApi';

/**
 * AS DECISÕES DO TRIAR (F3.5), sem React, para o vitest provar. O vocabulário (ambientes,
 * andares, o que é "sem andar") é o do servidor, `api/_lib/localDaOs.js`: a tela não tem
 * lista própria, e o servidor confere tudo de novo.
 */

export const URGENCIAS = ['Urgente', 'Alta', 'Trivial'] as const;
export type Urgencia = (typeof URGENCIAS)[number];

/** O formulário do Triar. */
export interface RascunhoDoTriar {
  ambientes: string[];
  /** O andar ESCOLHIDO ('' = nenhum). Com todos os ambientes sem andar, não conta (`andarEfetivo`). */
  andar: string;
  detalhe: string;
  equipe: string;
  urgencia: Urgencia | '';
  terceiros: string[];
  macroServiceId: string;
  serviceCatalogId: string;
  avisar: boolean;
}

/**
 * O andar que vai: "Não se aplica" SOZINHO quando todos os ambientes são sem andar (telhado,
 * quadra…), e a pergunta nem aparece; senão, o escolhido. A pessoa nunca escolhe "Não se
 * aplica" (decisão do dono, ajuste do `operacao`).
 */
export function andarEfetivo(ambientes: string[], andar: string): string {
  return todosSemAndar(ambientes) ? ANDAR_NAO_SE_APLICA : andar;
}

/** Tirar ou pôr um ambiente; o teto de 5 é do servidor, e a tela não deixa passar. */
export function alternarAmbiente(ambientes: string[], id: string): string[] {
  if (ambientes.includes(id)) return ambientes.filter(item => item !== id);
  return ambientes.length >= MAX_AMBIENTES ? ambientes : [...ambientes, id];
}

export type CampoDoTriar = 'ambiente' | 'andar' | 'detalhe' | 'equipe' | 'urgencia';

/** O que falta no LOCAL, na ordem do formulário: a mesma conta no Triar e no "Trocar etapa". */
export function faltaNoLocal(r: Pick<RascunhoDoTriar, 'ambientes' | 'andar' | 'detalhe'>): Array<{ campo: CampoDoTriar; frase: string }> {
  const falta: Array<{ campo: CampoDoTriar; frase: string }> = [];
  if (r.ambientes.length === 0) falta.push({ campo: 'ambiente', frase: 'o ambiente' });
  else if (!andarEfetivo(r.ambientes, r.andar)) falta.push({ campo: 'andar', frase: 'o andar (ou “Não informado”)' });
  if (r.ambientes.includes(AMBIENTE_OUTRO) && !r.detalhe.trim()) falta.push({ campo: 'detalhe', frase: 'o detalhe do local (com “Outro”)' });
  return falta;
}

/** O que falta para aceitar, na ordem do formulário. Vazio = pode mandar. */
export function faltaNoTriar(r: RascunhoDoTriar): Array<{ campo: CampoDoTriar; frase: string }> {
  const falta = faltaNoLocal(r);
  if (!r.equipe) falta.push({ campo: 'equipe', frase: 'a equipe' });
  if (!r.urgencia) falta.push({ campo: 'urgencia', frase: 'a urgência' });
  return falta;
}

/**
 * O DETALHE SÓ VAI SE A PESSOA MEXEU NELE, OU COM "OUTRO" (auditor F3.5). O campo nasce com o
 * `location` da OS, e o formulário público aceitava até 240 caracteres e quebra de linha: mandar
 * o detalhe intocado fazia o servidor recusar (`detalhe-invalido`) e TRAVAVA o Triar de uma OS
 * que ninguém pediu para mudar. Intocado, ele não vai, e o servidor mantém o `location`.
 */
export const vaiODetalhe = (r: Pick<RascunhoDoTriar, 'ambientes' | 'detalhe'>, detalheInicial: string) =>
  r.ambientes.includes(AMBIENTE_OUTRO) || r.detalhe.trim() !== detalheInicial.trim();

/** A frase de "falta": "Falta escolher o ambiente e a equipe." */
export function fraseDoQueFalta(falta: Array<{ frase: string }>): string {
  const frases = falta.map(f => f.frase);
  if (frases.length === 0) return '';
  const lista = frases.length > 1 ? `${frases.slice(0, -1).join(', ')} e ${frases[frases.length - 1]}` : frases[0];
  return `Falta escolher ${lista}.`;
}

/**
 * O corpo do aceite. Só vai o que a pessoa escolheu: classificação só com os dois ids,
 * terceiros só com equipe de terceiros, `avisar` só ligado, detalhe só preenchido.
 */
export function dadosDoAceite(
  r: RascunhoDoTriar,
  {
    equipeExterna,
    data,
    detalheInicial = '',
    classificacaoInicial = { macroServiceId: '', serviceCatalogId: '' },
  }: {
    equipeExterna: boolean;
    data?: string;
    detalheInicial?: string;
    classificacaoInicial?: { macroServiceId: string; serviceCatalogId: string };
  }
): DadosDoAceite {
  const detalhe = vaiODetalhe(r, detalheInicial) ? r.detalhe.trim() : '';
  // ⚠️ A CLASSIFICAÇÃO QUE A OS JÁ TEM SÓ VAI SE A PESSOA A TROCOU (auditor F3.5): a gravada pode
  // ter item desativado, e mandá-la de volta fazia o servidor recusar o aceite inteiro
  // (`classificacao-fora-do-catalogo`). Intocada, ela fica na OS como está.
  const mexeuNaClassificacao =
    r.macroServiceId !== classificacaoInicial.macroServiceId || r.serviceCatalogId !== classificacaoInicial.serviceCatalogId;
  return {
    de: 'Nova OS',
    equipe: r.equipe,
    urgencia: r.urgencia as Urgencia,
    ambientes: r.ambientes,
    andar: andarEfetivo(r.ambientes, r.andar),
    ...(detalhe ? { detalhe } : {}),
    ...(equipeExterna && r.terceiros.length > 0 ? { terceiros: r.terceiros } : {}),
    ...(mexeuNaClassificacao && r.macroServiceId && r.serviceCatalogId
      ? { classificacao: { macroServiceId: r.macroServiceId, serviceCatalogId: r.serviceCatalogId } }
      : {}),
    ...(data ? { data } : {}),
    ...(r.avisar ? { avisar: true } : {}),
  };
}

/**
 * Os chips de ambiente à vista: os 8 mais frequentes, MAIS o que o palpite trouxe e o que
 * já está escolhido (um palpite "Piscina" não pode ficar escondido atrás do "mais…"). Com
 * `todos`, a lista inteira. Sempre na ordem da tabela, que é a da frequência.
 */
export function ambientesAVista(
  { escolhidos, palpite, todos }: { escolhidos: string[]; palpite: string[]; todos: boolean }
): Array<{ id: string; rotulo: string }> {
  if (todos) return AMBIENTES.map(({ id, rotulo }) => ({ id, rotulo }));
  const fora = new Set([...escolhidos, ...palpite]);
  return AMBIENTES.filter((a, i) => i < AMBIENTES_A_VISTA || fora.has(a.id)).map(({ id, rotulo }) => ({ id, rotulo }));
}

/**
 * O assunto em pedaços, com o que o palpite casou marcado. ⚠️ O ASSUNTO VEM DE E-MAIL
 * EXTERNO: a tela desenha os pedaços como TEXTO (nós do React), nunca como HTML. Os
 * `trechos` são índices do mesmo texto passado ao `palpiteDoLocal` (A12).
 */
export function pedacosDoAssunto(
  assunto: string,
  trechos: Array<{ inicio: number; fim: number }>
): Array<{ texto: string; casou: boolean }> {
  const pedacos: Array<{ texto: string; casou: boolean }> = [];
  let i = 0;
  for (const { inicio, fim } of trechos) {
    if (inicio < i || fim <= inicio || fim > assunto.length) continue;
    if (inicio > i) pedacos.push({ texto: assunto.slice(i, inicio), casou: false });
    pedacos.push({ texto: assunto.slice(inicio, fim), casou: true });
    i = fim;
  }
  if (i < assunto.length) pedacos.push({ texto: assunto.slice(i), casou: false });
  return pedacos;
}

/** "Recarregue": o pedido saiu de uma tela velha ou fora do formato que o servidor espera. */
export const AVISO_RECARREGUE = 'Esta tela está desatualizada. Recarregue a página (F5) e tente de novo.';
export const AVISO_TENTATIVA_GRAVADA =
  'Uma tentativa anterior já foi gravada. Confira a etapa e o histórico da OS antes de tentar de novo.';

/**
 * A frase de cada recusa das ações `aceitar` e `corrigir-local`. O código é do servidor
 * (`CODIGOS_DE_RECUSA_DA_ACAO`); o que a tela não conhece cai na frase do servidor.
 */
const FRASES: Record<string, string> = {
  'etapa-mudou': AVISO_ETAPA_MUDOU,
  'equipe-ausente': 'Escolha a equipe.',
  'equipe-invalida': 'Essa equipe não está ativa no cadastro. Escolha outra (se a lista parecer velha, recarregue).',
  'urgencia-invalida': 'Escolha a urgência: Urgente, Alta ou Trivial.',
  'ambiente-invalido': `Escolha de 1 a ${MAX_AMBIENTES} ambientes da lista.`,
  'andar-invalido': 'O andar não combina com os ambientes: “Não se aplica” só vale quando nenhum deles tem andar.',
  'detalhe-obrigatorio': 'Com “Outro”, diga no detalhe onde é.',
  'detalhe-invalido': `O detalhe precisa ser uma linha só, com até ${MAX_DETALHE} caracteres e sem caracteres especiais.`,
  'terceiro-invalido': 'Um terceiro escolhido não está ativo no cadastro, ou a equipe não é de terceiros. Confira a escolha.',
  'classificacao-fora-do-catalogo': 'A classificação escolhida não está mais ativa no catálogo. Escolha outra ou deixe para depois.',
  'classificacao-invalida': 'A classificação escolhida não está mais ativa no catálogo. Escolha outra ou deixe para depois.',
  'nao-encontrada': 'Esta OS não existe mais ou saiu do seu território.',
  papel: 'Seu perfil não pode triar OS.',
  'chave-em-uso': AVISO_TENTATIVA_GRAVADA,
  'use-aceitar': AVISO_RECARREGUE,
  'use-a-acao': AVISO_RECARREGUE,
  'de-invalido': AVISO_RECARREGUE,
  'avisar-invalido': AVISO_RECARREGUE,
  'chave-invalida': AVISO_RECARREGUE,
  'dados-invalidos': AVISO_RECARREGUE,
  'id-invalido': AVISO_RECARREGUE,
};

export function fraseDaRecusa({ codigo, status, erro }: { codigo: string | null; status: number; erro: string }): string {
  if (status === 0) return AVISO_SEM_RESPOSTA;
  return (codigo && FRASES[codigo]) || erro;
}
