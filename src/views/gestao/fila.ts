import { ETAPA, ORDEM_DAS_ETAPAS } from '../../../api/_lib/etapas.js';
import { coerceDate } from '../../utils/date';
import type { LinhaDeOs } from '../../utils/linhaDaOs';
import { matchesSearch } from '../../utils/search';
import { repairMojibake } from '../../utils/text';
import { NENHUM_RESPONSAVEL, passaNoRecorte } from '../../utils/recorte';

/**
 * A FILA DA GESTÃO NOVA — quais OS a lista mostra, em que ordem, e quanto cada placa
 * conta. Função pura sobre as linhas já montadas (`utils/linhaDaOs`), para que as
 * regras tenham onde ser afirmadas sem subir React.
 *
 * Desenho: `.impeccable/prototipo/gestao.html`, aprovado pelo dono. Sem a placa
 * "Entrada" do protótipo: a triagem vira tela própria em outra fatia.
 */

/** As seis etapas em que a OS ainda pede trabalho, na ordem da esteira. */
export const ETAPAS_DA_FILA = (ORDEM_DAS_ETAPAS as string[]).filter(
  etapa => etapa !== ETAPA.CONCLUIDA && etapa !== ETAPA.CANCELADA
);

export type PlacaDaFila = 'todas' | 'travadas' | 'suspensas' | 'agua' | 'sem-responsavel' | `etapa:${string}`;

export interface DefinicaoDaPlaca {
  id: PlacaDaFila;
  rotulo: string;
  tom: 'neutra' | 'vermelha' | 'azul';
  /** Um traço antes dela na barra: separa as etapas dos recortes de problema. */
  separada?: boolean;
}

export const PLACAS_DA_FILA: DefinicaoDaPlaca[] = [
  { id: 'todas', rotulo: 'Todas', tom: 'neutra' },
  ...ETAPAS_DA_FILA.map(etapa => ({ id: `etapa:${etapa}` as PlacaDaFila, rotulo: etapa, tom: 'neutra' as const })),
  { id: 'travadas', rotulo: 'Travadas', tom: 'vermelha', separada: true },
  { id: 'suspensas', rotulo: 'Suspensas', tom: 'neutra' },
  { id: 'agua', rotulo: 'Goteira', tom: 'azul' },
  // Não está no protótipo. Entra porque a tela Hoje manda o passivo "OS paradas sem
  // responsável" para a Gestão resolver em lote, e a Gestão nova precisa ter essa porta.
  { id: 'sem-responsavel', rotulo: 'Sem responsável', tom: 'neutra' },
];

/**
 * A ORDEM DA LISTA (F3.12, paridade com a Gestão antiga): "mais paradas" é a ordem da
 * fila (`ordenarFila`); "mais recentes" é quem entrou na etapa por último primeiro.
 */
export type OrdemDaFila = 'parada' | 'recente';
export const ORDENS_DA_FILA: OrdemDaFila[] = ['parada', 'recente'];

/** O valor da opção "Sem responsável" do filtro Responsável. */
export const SEM_RESPONSAVEL = NENHUM_RESPONSAVEL;

export interface EscolhasDaFila {
  placa: PlacaDaFila;
  minhas: boolean;
  /** Rótulos de sede; vazio = todas. */
  sedes: string[];
  concluidas: boolean;
  busca: string;
  /** De quem está logado: é o que "Minhas" compara com o responsável. */
  meuEmail: string;
  /**
   * As OS que vieram de um clique nos Indicadores (F3.10, `?recorte=`). Com ele, a lista
   * é exatamente essas OS, como a busca: placa, Minhas, Sedes e Concluídas não valem.
   */
  recorte?: string[] | null;
  /** Padrão: `parada`. */
  ordem?: OrdemDaFila;
  /** Nomes de equipe (F3.12); vazio = todas. */
  equipes?: string[];
  /** E-mails em minúsculas, e `SEM_RESPONSAVEL` para "Sem responsável" (F3.12); vazio = todos. */
  responsaveis?: string[];
}

/** A equipe da OS como o filtro Equipe a mostra. */
export const equipeDaLinha = (linha: LinhaDeOs) => repairMojibake(linha.ticket.assignedTeam || '').trim();

/**
 * "MINHAS": a OS é de quem está logado. Exportado para o Início contar igual à Gestão (C2).
 * ⚠️ Sem e-mail de quem está logado não casa com ninguém, em vez de virar "todas".
 */
export function ehMinha(linha: LinhaDeOs, meuEmail: string): boolean {
  const meu = meuEmail.trim().toLowerCase();
  return Boolean(meu) && linha.responsavelEmail === meu;
}

export function passaNaPlaca(linha: LinhaDeOs, placa: PlacaDaFila): boolean {
  if (placa === 'todas') return true;
  if (placa === 'travadas') return linha.travada;
  if (placa === 'suspensas') return linha.suspensa;
  if (placa === 'agua') return linha.agua;
  if (placa === 'sem-responsavel') return !linha.encerrada && !linha.responsavelEmail;
  return linha.etapa === placa.slice('etapa:'.length);
}

/**
 * O que sobra depois de Minhas, Sedes, Equipe, Responsável e Concluídas — a base das placas.
 *
 * ⚠️ AS CONTAGENS DAS PLACAS SAEM DESTA BASE, e não das OS todas: o número da placa é
 * o tamanho da lista que aparece ao clicá-la. No protótipo elas ignoravam Minhas e
 * Sedes, e "Em análise 9" abria uma lista de 2 com a sede marcada.
 */
function baseDaFila(linhas: LinhaDeOs[], escolhas: EscolhasDaFila): LinhaDeOs[] {
  const recorte = {
    sede: escolhas.sedes,
    macroService: [],
    service: [],
    team: escolhas.equipes ?? [],
    status: [],
    // Dentro da lista é OU, e "Sem responsável" soma com nomes (a regra de `utils/recorte`).
    responsible: escolhas.responsaveis ?? [],
  };
  return linhas.filter(
    linha =>
      (escolhas.concluidas || !linha.encerrada) &&
      (!escolhas.minhas || ehMinha(linha, escolhas.meuEmail)) &&
      passaNoRecorte(
        {
          siteLabel: linha.sede,
          macro: '',
          service: '',
          team: equipeDaLinha(linha),
          etapa: linha.etapa,
          // `undefined`, e não null: o recorte lê "sem e-mail" como a opção "Sem responsável".
          responsibleEmail: linha.responsavelEmail ?? undefined,
        },
        recorte
      )
  );
}

/**
 * QUANTAS OS CADA OPÇÃO DE EQUIPE E DE RESPONSÁVEL TRAZ (F3.12), como nos outros menus:
 * o número é o tamanho da lista se só ela estivesse marcada naquele menu. Vale a placa e
 * os outros filtros; o próprio menu, não (senão a opção desmarcada contaria zero).
 */
export function contarOpcoesDaFila(
  linhas: LinhaDeOs[],
  escolhas: EscolhasDaFila
): { equipes: Map<string, number>; responsaveis: Map<string, number> } {
  const contar = (base: LinhaDeOs[], chave: (l: LinhaDeOs) => string) => {
    const mapa = new Map<string, number>();
    for (const l of base) if (passaNaPlaca(l, escolhas.placa)) mapa.set(chave(l), (mapa.get(chave(l)) || 0) + 1);
    return mapa;
  };
  return {
    equipes: contar(baseDaFila(linhas, { ...escolhas, equipes: [] }), equipeDaLinha),
    responsaveis: contar(baseDaFila(linhas, { ...escolhas, responsaveis: [] }), l => l.responsavelEmail || SEM_RESPONSAVEL),
  };
}

export function contarPlacas(linhas: LinhaDeOs[], escolhas: EscolhasDaFila): Record<PlacaDaFila, number> {
  const base = baseDaFila(linhas, escolhas);
  const contagem = {} as Record<PlacaDaFila, number>;
  for (const placa of PLACAS_DA_FILA) contagem[placa.id] = base.filter(linha => passaNaPlaca(linha, placa.id)).length;
  return contagem;
}

/** Onde a busca procura: o que a lista mostra, mais solicitante e e-mail do responsável. */
export function textoDaBusca(linha: LinhaDeOs): string {
  const t = linha.ticket;
  return [
    t.id,
    repairMojibake(t.subject),
    repairMojibake(t.requester || ''),
    // A sede gravada também: colar o título do Gmail traz o `[SUL 3]` (ver utils/search).
    linha.sede,
    t.sede || '',
    linha.local,
    // O nome da OS (F3.5) traz o ambiente e o andar escolhidos no Triar: "telhado" acha a OS
    // triada como Telhado mesmo que o assunto não diga.
    linha.nome,
    linha.classificacao,
    linha.responsavel || '',
    linha.responsavelEmail || '',
  ].join(' ');
}

/**
 * Travada primeiro, depois sem andamento, depois o resto, e as encerradas no fim. Dentro
 * de cada grupo, a parada há mais tempo na etapa: é a ordem de quem vai atacar a fila.
 */
const peso = (linha: LinhaDeOs) => (linha.encerrada ? 0 : linha.travada ? 3 : linha.semAndamento ? 2 : 1);
const porNumero = (a: LinhaDeOs, b: LinhaDeOs) => a.ticket.id.localeCompare(b.ticket.id, 'pt-BR', { numeric: true });
const entrouNaEtapa = (linha: LinhaDeOs) => coerceDate(linha.ticket.stageEnteredAt, linha.ticket.time).getTime();

/**
 * "Mais recentes" (`recente`), como o "Parada há ↑" da Gestão antiga: a que entrou na etapa
 * por último primeiro, sem os grupos de travada e sem andamento. ⚠️ As encerradas continuam
 * no fim nas duas ordens: a recém-concluída no topo esconderia a fila que ainda anda.
 */
export function ordenarFila(linhas: LinhaDeOs[], ordem: OrdemDaFila = 'parada'): LinhaDeOs[] {
  if (ordem === 'recente') {
    return [...linhas].sort(
      (a, b) => Number(a.encerrada) - Number(b.encerrada) || entrouNaEtapa(b) - entrouNaEtapa(a) || porNumero(a, b)
    );
  }
  return [...linhas].sort((a, b) => peso(b) - peso(a) || b.dias - a.dias || porNumero(a, b));
}

/**
 * A lista da tela.
 *
 * ⚠️ COM BUSCA, IGNORA PLACA, MINHAS, SEDES E CONCLUÍDAS. Quem digita o número de uma
 * OS quer achar AQUELA OS, e escondê-la porque a placa marcada era outra, ou porque
 * ela já fechou, é a tela dizendo que a OS não existe.
 *
 * O recorte dos Indicadores vale do mesmo jeito (abaixo da busca): o número clicado lá
 * conta concluídas e suspensas, e esconder as que a placa não mostra abriria outro número.
 */
export function recortarFila(linhas: LinhaDeOs[], escolhas: EscolhasDaFila): LinhaDeOs[] {
  const termo = escolhas.busca.trim();
  // A ordem vale nos três caminhos: ela não esconde OS, só as arruma.
  const { ordem } = escolhas;
  if (termo) return ordenarFila(linhas.filter(linha => matchesSearch(textoDaBusca(linha), termo)), ordem);
  if (escolhas.recorte) {
    const ids = new Set(escolhas.recorte);
    return ordenarFila(linhas.filter(linha => ids.has(linha.ticket.id)), ordem);
  }
  return ordenarFila(baseDaFila(linhas, escolhas).filter(linha => passaNaPlaca(linha, escolhas.placa)), ordem);
}

/**
 * O recorte da lista na língua do "PDF da lista" (`descreverRecorte` em
 * `api/_lib/listaPdf.js`), que o escreve no cabeçalho do papel.
 *
 * ⚠️ COM BUSCA, SÓ A BUSCA, como em `recortarFila`: ela ignora placa, Minhas, Sedes e
 * Concluídas. Mandar a placa marcada junto escreveria no papel um filtro que a lista
 * não aplicou.
 */
export function filtrosDoPdf(
  escolhas: EscolhasDaFila,
  /** O nome de cada responsável marcado (o papel não mostra e-mail no lugar de gente). */
  nomeDoResponsavel: (valor: string) => string = valor => (valor === SEM_RESPONSAVEL ? 'Sem responsável' : valor)
): Record<string, unknown> {
  // "fila" e "recentes" são as duas frases de `descreverRecorte` para as duas ordens desta tela.
  const ordem = escolhas.ordem === 'recente' ? 'recentes' : 'fila';
  const termo = escolhas.busca.trim();
  if (termo) return { busca: termo, mostrarEncerradas: true, ordem };
  const { placa } = escolhas;
  const equipe = escolhas.equipes ?? [];
  const responsavel = (escolhas.responsaveis ?? []).map(nomeDoResponsavel);
  return {
    sede: escolhas.sedes,
    // Só quando marcados: sem eles, o pedido é o mesmo de antes da F3.12.
    ...(equipe.length ? { equipe } : {}),
    ...(responsavel.length ? { responsavel } : {}),
    etapa: placa.startsWith('etapa:') ? [placa.slice('etapa:'.length)] : [],
    travadas: placa === 'travadas',
    suspensas: placa === 'suspensas',
    agua: placa === 'agua',
    semResponsavel: placa === 'sem-responsavel',
    minhas: escolhas.minhas,
    // ⚠️ Só "Todas" deixa a encerrada passar: Travadas, Suspensas, Goteira, Sem responsável e
    // as etapas nunca a mostram, com Concluídas ligado ou não. Seguir só o botão escrevia
    // "Inclui encerradas" num papel sem nenhuma (auditor, F2.1d).
    mostrarEncerradas: escolhas.concluidas && placa === 'todas',
    ordem,
  };
}
