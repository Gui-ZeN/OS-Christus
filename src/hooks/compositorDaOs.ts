import type { DadosDaEscrita, EmailDaEscrita } from '../services/acoesDaOsApi';
import type { EntregaDoEmail } from '../services/ticketsApi';
import type { Ticket, TicketAttachment } from '../types';

/**
 * A PARTE PURA DO COMPOSITOR DA OS (F2.1c, 12/2026): rascunho por OS, modos e o pedido
 * da ação `escrever`. Sem React e sem contexto, para o vitest provar sem navegador. Quem
 * usa é o `useCompositorDaOs`, que a conversa da Gestão antiga e o painel da Gestão nova
 * dividem.
 */

/** Os nomes do servidor (`MODOS_DE_ESCRITA`). A Diretoria saiu em 04/12/2026. */
export type ModoDoCompositor = 'interna' | 'solicitante';

export interface Rascunho {
  texto: string;
  modo: ModoDoCompositor;
  arquivos: File[];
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
}

/** Interna é o PADRÃO: errar para dentro custa um registro a mais; errar para fora não tem desfazer. */
export const RASCUNHO_VAZIO: Rascunho = Object.freeze({ texto: '', modo: 'interna', arquivos: [] }) as Rascunho;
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
  return { ...estado, rascunhos, retornos };
}

/**
 * Depois de gravar, limpa O QUE FOI ENVIADO, na OS de onde saiu — nunca a OS da tela.
 *
 * ⚠️ O texto só sai se continua igual ao enviado: com o envio no ar a pessoa pode ter
 * escrito mais, e limpar apagaria o que ainda não foi a lugar nenhum. Dos anexos, saem
 * só os que foram (pela identidade do `File`).
 */
export function depoisDeGravar(estado: EstadoDosRascunhos, osId: string, enviado: Rascunho): EstadoDosRascunhos {
  const atual = rascunhoDe(estado, osId);
  return mudarRascunho(estado, osId, {
    texto: atual.texto === enviado.texto ? '' : atual.texto,
    arquivos: atual.arquivos.filter(arquivo => !enviado.arquivos.includes(arquivo)),
  });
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
