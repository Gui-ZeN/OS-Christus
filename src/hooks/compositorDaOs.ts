import type { DadosDaEscrita, EmailDaEscrita } from '../services/acoesDaOsApi';
import type { EntregaDoEmail } from '../services/ticketsApi';
import type { Ticket, TicketAttachment } from '../types';
import { mergeEmails, normalizeForMatching } from '../views/inbox/recipients';
import { mesmosIds } from '../views/terceiros/vinculo';

/**
 * A PARTE PURA DO COMPOSITOR DA OS (F2.1c, 12/2026): rascunho por OS, modos e o pedido
 * da ação `escrever`. Sem React e sem contexto, para o vitest provar sem navegador. Quem
 * usa é o `useCompositorDaOs`, que a conversa da Gestão antiga e o painel da Gestão nova
 * dividem.
 */

/** Os nomes do servidor (`MODOS_DE_ESCRITA`). A Diretoria saiu em 04/12/2026. */
export type ModoDoCompositor = 'interna' | 'solicitante';

/**
 * As cópias que a pessoa está editando NESTA OS (F3.3). `base` é a lista da OS quando ela
 * começou a mexer: é contra ela que se decide se as cópias mudaram.
 */
export interface CopiasEmEdicao {
  base: string[];
  lista: string[];
}

export interface Rascunho {
  texto: string;
  modo: ModoDoCompositor;
  arquivos: File[];
  /** `null` = ninguém mexeu: valem as cópias da OS, como estão agora. */
  copias: CopiasEmEdicao | null;
}

export interface RetornoDoEnvio {
  aviso: string;
  erro: string;
}

export interface EstadoDosRascunhos {
  rascunhos: Readonly<Record<string, Rascunho>>;
  retornos: Readonly<Record<string, RetornoDoEnvio>>;
  /** A OS cuja mensagem está no ar. Um envio de cada vez, em qualquer OS. */
  enviandoDe: string | null;
  /**
   * A OS cujo envio FALHOU com a pessoa já em outra (F3.3). O erro mora no retorno dela,
   * e a OS da tela o mostra, com o caminho de volta, até a pessoa voltar lá ou dispensar.
   */
  falhaForaDaTela?: string | null;
}

/** Interna é o PADRÃO: errar para dentro custa um registro a mais; errar para fora não tem desfazer. */
export const RASCUNHO_VAZIO: Rascunho = Object.freeze({ texto: '', modo: 'interna', arquivos: [], copias: null }) as Rascunho;
export const SEM_RETORNO: RetornoDoEnvio = Object.freeze({ aviso: '', erro: '' });

export const rascunhoDe = (estado: EstadoDosRascunhos, osId: string): Rascunho => estado.rascunhos[osId] ?? RASCUNHO_VAZIO;
export const retornoDe = (estado: EstadoDosRascunhos, osId: string): RetornoDoEnvio => estado.retornos[osId] ?? SEM_RETORNO;

export function mudarRascunho(estado: EstadoDosRascunhos, osId: string, mudanca: Partial<Rascunho>): EstadoDosRascunhos {
  return { ...estado, rascunhos: { ...estado.rascunhos, [osId]: { ...rascunhoDe(estado, osId), ...mudanca } } };
}

export function comRetorno(estado: EstadoDosRascunhos, osId: string, retorno: Partial<RetornoDoEnvio>): EstadoDosRascunhos {
  return { ...estado, retornos: { ...estado.retornos, [osId]: { ...SEM_RETORNO, ...retorno } } };
}

/**
 * A OS EXCLUÍDA (F3.2): o rascunho e o retorno dela saem da guarda. Sem isto o texto
 * ficava na memória até o fim da sessão, preso a um id que não abre mais.
 */
export function semRascunhoDe(estado: EstadoDosRascunhos, osId: string): EstadoDosRascunhos {
  const { [osId]: _rascunho, ...rascunhos } = estado.rascunhos;
  const { [osId]: _retorno, ...retornos } = estado.retornos;
  const falhaForaDaTela = estado.falhaForaDaTela === osId ? null : estado.falhaForaDaTela;
  return { ...estado, rascunhos, retornos, falhaForaDaTela };
}

/**
 * Depois de gravar, limpa O QUE FOI ENVIADO, na OS de onde saiu — nunca a OS da tela.
 *
 * ⚠️ O texto só sai se continua igual ao enviado: com o envio no ar a pessoa pode ter
 * escrito mais, e limpar apagaria o que ainda não foi a lugar nenhum. Dos anexos, saem
 * só os que foram (pela identidade do `File`).
 *
 * `voltarParaInterna` (o compositor da Gestão nova, decisão do dono na F3.3): o modo
 * VOLTA para a nota interna, e a próxima mensagem não sai por e-mail só porque a anterior
 * saiu. A conversa da Gestão antiga (`ConversaModal`) mantém o modo, como sempre fez.
 */
export function depoisDeGravar(
  estado: EstadoDosRascunhos,
  osId: string,
  enviado: Rascunho,
  voltarParaInterna = false
): EstadoDosRascunhos {
  const atual = rascunhoDe(estado, osId);
  return mudarRascunho(estado, osId, {
    texto: atual.texto === enviado.texto ? '' : atual.texto,
    ...(voltarParaInterna ? { modo: 'interna' as const } : {}),
    arquivos: atual.arquivos.filter(arquivo => !enviado.arquivos.includes(arquivo)),
  });
}

/**
 * O envio da OS `osId` falhou. Se a tela já mostra outra OS (`osNaTela`), a falha fica
 * marcada para aparecer lá (F3.3): até aqui ela ficava calada na OS de onde saiu.
 */
export function comFalhaDoEnvio(estado: EstadoDosRascunhos, osId: string, erro: string, osNaTela: string | null): EstadoDosRascunhos {
  const comErro = comRetorno(estado, osId, { erro });
  return osNaTela === osId ? comErro : { ...comErro, falhaForaDaTela: osId };
}

/** A falha de outra OS para mostrar na OS da tela: a OS e o erro dela, ou `null`. */
export function falhaDeOutraOs(estado: EstadoDosRascunhos, osNaTela: string): { osId: string; erro: string } | null {
  const osId = estado.falhaForaDaTela;
  if (!osId || osId === osNaTela) return null;
  const { erro } = retornoDe(estado, osId);
  return erro ? { osId, erro } : null;
}

// ── As cópias da OS (F3.3) ──────────────────────────────────────────────────────

/** O mesmo teto do servidor (`MAX_DESTINATARIOS`): 11+ é 400 `copias-invalidas`. */
export const TETO_DE_COPIAS = 10;

/**
 * A MEXIDA aplicada sobre as cópias da OS AGORA: `(atuais − removidas) ∪ acrescentadas`,
 * com o que a pessoa tirou e pôs medido de `base` (a lista de quando ela começou) para
 * `lista` (a dela).
 *
 * ⚠️ Nunca a lista do rascunho inteira (ressalva R1 do `seguranca`, F3.3): quem mexeu e
 * saiu, e volta depois que outra pessoa tirou uma cópia, gravaria a lista velha e a cópia
 * tirada VOLTARIA (e ainda passaria a contar como "dono" em `remetenteDonoDaOs`). Aplicar
 * só a diferença respeita o que mudou na OS nesse meio-tempo.
 */
export function aplicarMexida(base: string[], lista: string[], atuais: string[] | undefined): string[] {
  const antes = mergeEmails(base);
  const depois = mergeEmails(lista);
  const removidas = new Set(antes.filter(email => !depois.includes(email)));
  const acrescentadas = depois.filter(email => !antes.includes(email));
  return mergeEmails(mergeEmails(atuais).filter(email => !removidas.has(email)), acrescentadas);
}

/**
 * As cópias que a tela mostra: as da OS AGORA, com a mexida da pessoa por cima — o mesmo
 * cálculo do envio, para a tela mostrar o que vai ser gravado. Sem mexida, as da OS.
 */
export function copiasNaTela(r: Rascunho, daOs: string[] | undefined): string[] {
  return r.copias ? aplicarMexida(r.copias.base, r.copias.lista, daOs) : mergeEmails(daOs);
}

/**
 * A mudança do rascunho que acrescenta ou tira cópias. A mexida é refeita sobre as cópias
 * da OS de agora (`base` = OS agora, `lista` = o que a tela mostra depois da mudança): o
 * que a pessoa tirou ou pôs antes continua valendo, e o resto segue a OS.
 */
export function mexerNasCopias(r: Rascunho, daOs: string[] | undefined, mudanca: (lista: string[]) => string[]): Pick<Rascunho, 'copias'> {
  const base = mergeEmails(daOs);
  const lista = mergeEmails(mudanca(copiasNaTela(r, daOs)));
  // Mexer e desfazer é não mexer: a lista volta a seguir a OS.
  return { copias: mesmosIds(lista, base) ? null : { base, lista } };
}

/**
 * Depois que o PATCH das cópias gravou: a mexida que foi (`enviadas`) sai do rascunho, e as
 * cópias voltam a seguir a OS. Se a pessoa mexeu de novo com o envio no ar, a mexida nova
 * fica (aplicar a diferença outra vez é inofensivo).
 */
export function depoisDeGravarCopias(estado: EstadoDosRascunhos, osId: string, enviadas: CopiasEmEdicao): EstadoDosRascunhos {
  const { copias } = rascunhoDe(estado, osId);
  if (!copias || !mesmosIds(copias.base, enviadas.base) || !mesmosIds(copias.lista, enviadas.lista)) return estado;
  return mudarRascunho(estado, osId, { copias: null });
}

export interface PlanoDasCopias {
  /** A lista para o PATCH, ou `null` se as cópias não mudam (não vai PATCH nenhum). */
  gravar: string[] | null;
  /** Por que não dá para enviar (passou do teto). Nada foi gravado. */
  erro: string | null;
}

/**
 * AS CÓPIAS SÃO DA OS, NÃO DA MENSAGEM — Caixa e Gestão decidem por aqui (F3.3).
 *
 * `montadas` é a lista de quando a pessoa começou, `editadas` a dela, `atuais` as da OS
 * agora. Vai ao PATCH a mexida aplicada sobre as atuais (`aplicarMexida`), e só se isso
 * muda alguma coisa: antes iam sempre, e a lista de quando a OS foi aberta desfazia a de
 * outra pessoa.
 *
 * ⚠️ O servidor recusa mais de 10 cópias (400 `copias-invalidas`, F2.2b-1), e o
 * `updateTicket` só devolve false: a tela culpava a conexão, e a OS aberta por e-mail com
 * 11+ interessados ficava sem resposta (achado do auditor, 10/12). Diz o motivo antes, e
 * conta sobre o RESULTADO, que é o que o servidor vai ver.
 */
export function planoDasCopias(editadas: string[], montadas: string[], atuais: string[] | undefined): PlanoDasCopias {
  const lista = aplicarMexida(montadas, editadas, atuais);
  if (mesmosIds(lista, mergeEmails(atuais))) return { gravar: null, erro: null };
  if (lista.length > TETO_DE_COPIAS) {
    return {
      gravar: null,
      erro: `Nada foi gravado: a OS aceita no máximo ${TETO_DE_COPIAS} cópias. Tire ${lista.length - TETO_DE_COPIAS} e envie de novo.`,
    };
  }
  return { gravar: lista, erro: null };
}

/** O plano a partir do rascunho da Gestão: sem mexida, nada a gravar. */
export const planoDoRascunho = (r: Rascunho, daOs: string[] | undefined): PlanoDasCopias =>
  r.copias ? planoDasCopias(r.copias.lista, r.copias.base, daOs) : { gravar: null, erro: null };

export const COPIAS_NAO_SALVARAM = 'Nada foi gravado: as cópias da mensagem não salvaram — verifique a conexão e tente de novo.';

/** A escrita falhou depois de as cópias gravarem: a frase diz o que JÁ está na OS. */
export const comCopiasSalvas = (motivo: string, copiasGravadas: string[] | null) =>
  copiasGravadas ? `As cópias da mensagem foram salvas. ${motivo}` : motivo;

/**
 * A ORDEM DA RESPOSTA AO SOLICITANTE: cópias (se mudaram) → escrita.
 *
 * As cópias vão ANTES: se falharem, nada foi gravado e nenhum e-mail sai com uma cópia que
 * a OS não registra (o item da fila não guarda cópia: o despacho relê a OS na hora de
 * despachar). `gravarCopias`
 * é o `updateTicket(id, { requesterCcEmails })`; `escrever`, a ação `escrever`. Injetados
 * para o vitest provar a ordem.
 */
export async function escreverDepoisDasCopias<R>(
  plano: PlanoDasCopias,
  gravarCopias: (copias: string[]) => Promise<boolean>,
  escrever: () => Promise<R>
): Promise<{ erroDasCopias: string } | { resultado: R; copiasGravadas: string[] | null }> {
  if (plano.erro) return { erroDasCopias: plano.erro };
  if (plano.gravar && !(await gravarCopias(plano.gravar))) return { erroDasCopias: COPIAS_NAO_SALVARAM };
  return { resultado: await escrever(), copiasGravadas: plano.gravar };
}

// ── @menção (F3.3) ──────────────────────────────────────────────────────────────

export interface Mencao {
  /** O que vem depois do @, até o cursor. */
  consulta: string;
  /** Onde está o @. */
  inicio: number;
}

/** `@` + letras logo antes do cursor (no começo ou depois de um espaço), como na Caixa. */
export function mencaoNoCursor(texto: string, cursor: number): Mencao | null {
  const achou = texto.slice(0, cursor).match(/(?:^|\s)@([\p{L}\p{N}._'-]*)$/u);
  return achou ? { consulta: achou[1], inicio: cursor - achou[1].length - 1 } : null;
}

type PessoaDoDiretorio = { name?: string; email?: string; status?: string; active?: boolean };

/**
 * Quem a @menção oferece: com nome e e-mail, por nome ou e-mail, sem acento e sem caixa.
 * ⚠️ Desativado não entra (a Caixa oferece): marcar quem saiu poria em cópia um endereço
 * que ninguém lê.
 */
export function pessoasDaMencao<P extends PessoaDoDiretorio>(pessoas: P[], consulta: string, limite = 6): P[] {
  const q = normalizeForMatching(consulta);
  return pessoas
    .filter(p => String(p.email || '').trim() && String(p.name || '').trim())
    .filter(p => p.status !== 'Inativo' && p.active !== false)
    .filter(p => !q || normalizeForMatching(p.name).includes(q) || normalizeForMatching(p.email).includes(q))
    .slice(0, limite);
}

/** Troca o `@consulta` por `@Nome ` e diz onde o cursor fica. */
export function inserirMencao(texto: string, mencao: Mencao, nome: string): { texto: string; cursor: number } {
  const antes = `${texto.slice(0, mencao.inicio)}@${nome} `;
  return { texto: `${antes}${texto.slice(mencao.inicio + 1 + mencao.consulta.length)}`, cursor: antes.length };
}

/** Só a equipe (Admin/Gestor) responde ao solicitante; o servidor recusa o resto. */
export function modosPara(papel: string | null | undefined): readonly ModoDoCompositor[] {
  return papel === 'Admin' || papel === 'Gestor' ? ['interna', 'solicitante'] : ['interna'];
}

/** O modo guardado no rascunho, se a pessoa ainda pode usá-lo; senão, a nota interna. */
export function modoValido(modo: ModoDoCompositor, modos: readonly ModoDoCompositor[]): ModoDoCompositor {
  return modos.includes(modo) ? modo : 'interna';
}

/** Para onde vai a resposta ao solicitante: o e-mail de quem abriu e as cópias. */
export function destinatariosDe(ticket: Pick<Ticket, 'requesterEmail' | 'requesterCcEmails'> | null): string[] {
  if (!ticket) return [];
  return [ticket.requesterEmail, ...(ticket.requesterCcEmails || [])].filter((email): email is string => Boolean(email));
}

/**
 * O mesmo teto do servidor (`MAX_ANEXOS_DA_NOTA`). ⚠️ Conferido ANTES de subir: o servidor
 * recusa a ação depois dos uploads, e os arquivos ficavam órfãos no Storage.
 */
export const TETO_DE_ANEXOS = 10;

export function anexosPassamDoTeto(quantos: number): string | null {
  if (quantos <= TETO_DE_ANEXOS) return null;
  return `São ${quantos} anexos; o limite é ${TETO_DE_ANEXOS} por mensagem. Tire ${quantos - TETO_DE_ANEXOS} e envie de novo — nada foi gravado.`;
}

/** O corpo da ação `escrever`: só o texto e os anexos DESTA mensagem (caminho e nome). */
export function montarEscrita(modo: ModoDoCompositor, texto: string, anexos: TicketAttachment[]): DadosDaEscrita {
  return {
    modo,
    texto,
    anexos: anexos.filter(anexo => anexo.path).map(anexo => ({ path: String(anexo.path), name: anexo.name })),
  };
}

/** `sem-retorno` = o servidor gravou e não disse nada do e-mail (repetição sem item na fila). */
export type DestinoDoEmail = EntregaDoEmail | 'sem-destinatario' | 'sem-retorno';

/**
 * Depois da `escrever` no modo `solicitante` (F2.2b-1): o servidor JÁ enfileirou o e-mail
 * na mesma gravação, e aqui só se pede a entrega imediata daquele item. A Caixa e o
 * compositor passam por aqui; `entregar` é o `entregarEmailAgora` (injetado para o vitest).
 *
 * ⚠️ A tela não monta mais destinatário, cópia nem corpo: eram do cliente, e o Gestor
 * mandava o que quisesse para quem quisesse (C13).
 */
export async function entregarOEmail(
  osId: string,
  email: EmailDaEscrita | undefined,
  entregar: (osId: string, outboxKey: string) => Promise<EntregaDoEmail>
): Promise<DestinoDoEmail> {
  if (!email) return 'sem-retorno';
  if ('semDestinatario' in email) return 'sem-destinatario';
  return entregar(osId, email.outboxKey);
}

/**
 * O que o compositor diz depois do e-mail ao solicitante. A mensagem já está gravada em
 * todos os casos.
 *
 * ⚠️ `na-fila` NÃO diz "reenvie" (era assim até a F2.2b-1): o item continua na fila e o
 * worker tenta de novo; reenviar gravaria outra entrada e mandaria o e-mail duas vezes.
 */
export function avisoDoEmail(envio: DestinoDoEmail): string {
  if (envio === 'sem-destinatario') return 'Mensagem registrada na OS, mas ela não tem e-mail de solicitante — nada foi enviado.';
  if (envio === 'na-fila') return 'Mensagem registrada. O e-mail não saiu agora; o sistema tenta de novo sozinho.';
  if (envio === 'sem-retorno') return 'Mensagem registrada na OS.';
  return 'Mensagem registrada e enviada.';
}

export interface GuardaDeRascunhos {
  /** A chave de idempotência da tentativa em aberto, por OS: vive tanto quanto o rascunho. */
  chaves: Map<string, string>;
  ler: () => EstadoDosRascunhos;
  ouvir: (ouvinte: () => void) => () => void;
  mudar: (mudanca: (estado: EstadoDosRascunhos) => EstadoDosRascunhos) => void;
}

/**
 * Onde os rascunhos moram: na memória, por OS, e nunca no `localStorage` (texto de RH e
 * de obra não fica no disco de computador compartilhado).
 *
 * ⚠️ É uma guarda de fora do React, e não estado do painel, por dois motivos: o envio que
 * termina com a pessoa já em outra OS (J/K) grava o resultado na OS de onde saiu, sem
 * depender do painel ainda estar nela; e a Gestão segura a guarda sem redesenhar a lista
 * inteira a cada tecla (só o compositor a ouve).
 */
export function criarGuardaDeRascunhos(): GuardaDeRascunhos {
  let estado: EstadoDosRascunhos = { rascunhos: {}, retornos: {}, enviandoDe: null };
  const ouvintes = new Set<() => void>();
  return {
    chaves: new Map(),
    ler: () => estado,
    ouvir: ouvinte => {
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
    mudar: mudanca => {
      estado = mudanca(estado);
      ouvintes.forEach(ouvinte => ouvinte());
    },
  };
}
