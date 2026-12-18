import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ETAPA } from '../../../api/_lib/etapas.js';
import { rotuloDoAmbiente, rotuloDoAndar } from '../../../api/_lib/localDaOs.js';
import {
  AguaIcon,
  AlertaCirculoIcon,
  AnexoIcon,
  AtualizarIcon,
  CalendarioIcon,
  CarregandoIcon,
  CopiarIcon,
  FecharIcon,
  FerramentaIcon,
  FiltrosIcon,
  PausaIcon,
  PessoaIcon,
  ResponderIcon,
  SetaDireitaIcon,
  TrocarEtapaIcon,
  TriarIcon,
} from '../../components/icons/src';
import { acao, acaoContornoAzul, acaoPrincipal, botaoIcone, linkBotao } from '../../components/sv/denso';
import { Placa } from '../../components/sv/Placa';
import { SUSPENSION_REASON_LABEL } from '../../constants/agenda';
import { ATTENTION_KIND_LABEL, ATTENTION_KIND_WHY } from '../../constants/attentionKind';
import { useAttachmentPreview } from '../../context/AttachmentPreviewContext';
import { carregarTerceirosDaSessao, useTerceirosDaSessao, type TerceirosDaSessao } from '../../hooks/terceirosDaSessao';
import { useHistoricoAnterior, usePrimeiraPaginaDoHistorico } from '../../hooks/useHistoricoDaOs';
import type { GuardaDeRascunhos } from '../../hooks/compositorDaOs';
import type { Ticket } from '../../types';
import { activeSuspension, resolvedAttentionOf } from '../../utils/agenda';
import { anexosDaOs } from '../../utils/anexosDaOs';
import type { LinhaDeOs } from '../../utils/linhaDaOs';
import { contarAcontecidos, lerMarcos } from '../../utils/marcos';
import { bloqueioParaAvancar } from '../../utils/statusChangeGuard';
import { repairMojibake } from '../../utils/text';
import { terceirosDaOs } from '../terceiros/vinculo';
import { rotuloDoTerceiro, temTerceiro } from './terceiroDaOs';
import { comoFechou } from './comoFechou';
import { CompositorDaOs, ID_DO_TEXTO_DO_COMPOSITOR } from './CompositorDaOs';
import { LinhaDoTempo } from './LinhaDoTempo';
import { MenuDaOs } from './MenuDaOs';

/**
 * O PAINEL DA OS NA GESTÃO NOVA (F2.1b, 12/2026).
 *
 * Desenho: o `aside.painel` de `.impeccable/prototipo/gestao.html`. Ele LÊ a OS inteira
 * e, desde a F2.1c, escreve nela pelo compositor do rodapé (nota interna ou resposta ao
 * solicitante). Desde a F2.1d tem as ações (modal, não a gaveta do protótipo: decisão do
 * dono, 07/12); desde a F2.1e os modais são os DELA (`ModalTrocarEtapa`, `ModalAtribuir`,
 * `ModalQuandoAnda`), e a OS encerrada diz "como fechou" no lugar do "quando anda". Desde
 * a F3.2 herda da Caixa os anexos da OS ("Anexos (N)", ao fim da linha de sede e local),
 * o "Ver como o solicitante vê" e o "Excluir OS" (só Admin), esses dois no "⋯" do
 * cabeçalho (`MenuDaOs`). Desde a virada (F3.12) não há mais Caixa para onde mandar.
 *
 * ⚠️ OS QUE SUMIU DA LISTA NÃO TEM AÇÃO: foi apagada ou deixou o território, o servidor
 * recusaria, e os modais leem a OS viva do contexto, onde ela não está mais.
 *
 * ⚠️ É `section`, não `aside` como no protótipo: o `index.css` pinta de BRANCO o
 * contorno de foco de todo botão dentro de `aside` (é a regra da barra lateral, que é
 * escura). No painel branco o foco sumiria.
 */

const FUSO = 'America/Fortaleza';
const DATA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: FUSO,
});
const DIA_MES_HORA = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: FUSO,
});
const DATA = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: FUSO });
const dataEHora = (data: Date) => DATA_E_HORA.format(data).replace(',', '');
const diaMesHora = (data: Date) => DIA_MES_HORA.format(data).replace(',', '');

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
/** Texto de gente e de e-mail: quebra em qualquer ponto em vez de alargar o painel. */
const quebra = '[overflow-wrap:anywhere]';

/** A linha do id com o fechar: igual com ou sem a OS na lista. */
export function CabecalhoDoPainel({ id, onFechar, children }: { id: string; onFechar: () => void; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <h2 className="font-placa text-[32px] font-extrabold leading-none tracking-[0.01em] tabular-nums">{id}</h2>
      <span className="ml-auto inline-flex items-center gap-1">
        {children}
        <button type="button" onClick={onFechar} aria-label="Fechar a OS (Esc)" title="Fechar (Esc)" className={botaoIcone}>
          <FecharIcon size={16} />
        </button>
      </span>
    </div>
  );
}

/**
 * O título da água. ⚠️ ENCERRADA NÃO ENTRA NO AVISO DE CHUVA (`selecionarPontosDeGoteira`,
 * `api/_lib/rainAlert.js`, só OS abertas): o botão mostra o campo gravado, mas prometer o
 * aviso ali seria falso (auditor, F2.1d).
 */
export const tituloDaAgua = (encerrada: boolean) =>
  encerrada
    ? 'Goteira: OS encerrada, fica fora do aviso de chuva'
    : 'Goteira: entra no aviso de chuva';

/** A água da OS como placa que se aperta: o mesmo campo do botão da lista (`useAlternarAgua`). */
export interface AguaDoPainel {
  onAlternar: () => void;
  salvando: boolean;
}

/** O "Assumir" da placa "Sem responsável": grava a pessoa logada, sem modal. */
export interface AssumirDoPainel {
  onAssumir: () => void;
  assumindo: boolean;
}

/** Os dois controles da goteira no painel (a placa marcada e o "Marcar goteira"): um some quando o outro aparece. */
const CONTROLE_DA_AGUA = '[data-agua-do-painel]';

/**
 * Etapa, responsável, goteira, suspensão e trava, em placas. Com `agua`, a goteira marcada
 * é uma placa que se aperta (e desmarca); desmarcada, não ocupa lugar entre os sinais e
 * vira o "Marcar goteira" discreto no fim da linha. Encerrada não tem botão de goteira.
 * ("Água" virou "Goteira" na tela em 08/12/2026, decisão do dono; o campo é `waterIssue`.)
 */
function Sinais({
  linha,
  agua,
  assumir,
  onApertarAgua,
  onClassificar,
}: {
  linha: LinhaDeOs;
  agua?: AguaDoPainel;
  assumir?: AssumirDoPainel;
  onApertarAgua: () => void;
  /** Abre o Editar OS no campo da classificação: quem pode editar destrava pela própria faixa. */
  onClassificar?: () => void;
}) {
  const bloqueio = linha.travada ? bloqueioParaAvancar(linha.ticket) : null;
  const zebra = (
    <span
      aria-hidden="true"
      className="inline-block h-3.5 w-3.5 shrink-0 rounded-[2px] bg-[repeating-linear-gradient(-45deg,var(--sv-amarelo)_0_4px,var(--sv-zebra-escura)_4px_8px)]"
    />
  );
  const etapa = linha.encerrada ? (
    <Placa tom={linha.etapa === ETAPA.CONCLUIDA ? 'verde' : 'neutra'}>{linha.etapa}</Placa>
  ) : (
    <Placa tom={linha.semAndamento ? 'amarelo' : 'neutra'}>
      <span title={linha.semAndamento ? 'Sem andamento' : undefined}>
        {linha.etapa}
        {!linha.suspensa && <span className="tabular-nums"> · {plural(linha.dias, 'dia', 'dias')}</span>}
        {linha.semAndamento && <span className="sr-only">, sem andamento</span>}
      </span>
    </Placa>
  );
  /*
   * ⚠️ O "MARCAR GOTEIRA" MORA NUMA COLUNA À PARTE, alinhado ao centro da 1ª fileira de
   * placas. No mesmo `flex-wrap` com `ml-auto`, uma faixa "Travada" longa o empurrava para
   * uma linha só dele, solto na direita (print do dono, painel de ~460 px, 17/12).
   */
  return (
    <div className="flex items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {etapa}
        {!linha.encerrada && (
          <Placa className={`max-w-full ${quebra}`}>
            <PessoaIcon size={14} className="shrink-0" />
            <span className="min-w-0">{linha.responsavel ? `Com ${linha.responsavel}` : 'Sem responsável'}</span>
          </Placa>
        )}
        {/* Assumir num clique, sem abrir o modal: é o caso comum de quem acha a OS sem dono. */}
        {!linha.encerrada && !linha.responsavel && assumir && (
          <button
            type="button"
            className={`${linkBotao} gap-1 text-[13px] aria-disabled:cursor-wait`}
            aria-disabled={assumir.assumindo || undefined}
            onClick={assumir.onAssumir}
          >
            {assumir.assumindo && <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />}
            Assumir
          </button>
        )}
        {/*
         * ⚠️ O ESTADO É O DO DOCUMENTO (`waterIssue`) e o `linha.agua` é que diz se há botão:
         * ele já esconde a água das encerradas (o aviso de chuva só lê OS abertas,
         * `api/_lib/rainAlert.js`), e um botão ali ligaria o que não avisa ninguém.
         * Marcada: placa azul cheia que se aperta para desmarcar (`aria-pressed`).
         */}
        {agua && linha.agua && (
          <button
            type="button"
            data-agua-do-painel
            aria-pressed="true"
            aria-disabled={agua.salvando || undefined}
            onClick={() => {
              onApertarAgua();
              agua.onAlternar();
            }}
            title={`${tituloDaAgua(false)} · clique para desmarcar`}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-[3px] border-2 border-sv-azul bg-sv-azul px-2.5 py-0.5 font-placa text-[14px] font-extrabold uppercase leading-tight tracking-[0.05em] text-sv-sobre-azul hover:brightness-110 aria-disabled:cursor-wait"
          >
            <AguaIcon size={14} />
            Goteira
          </button>
        )}
        {!agua && linha.agua && (
          <Placa tom="azul">
            <AguaIcon size={14} />
            Goteira
          </Placa>
        )}
        {linha.suspensa && (
          <Placa>
            <PausaIcon size={14} />
            Suspensa{linha.suspensaAte ? ` até ${linha.suspensaAte}` : ''}
          </Placa>
        )}
        {/*
         * A trava de classificação se resolve ali mesmo: a faixa abre o Editar OS no campo
         * que falta (`campo` existe para isso, ver `bloqueioParaAvancar`). Outro motivo, ou
         * quem não edita (a OS que sumiu da lista), vê a faixa como placa, sem clique.
         */}
        {bloqueio && bloqueio.campo === 'classificacao' && onClassificar ? (
          <button
            type="button"
            aria-haspopup="dialog"
            title="Classificar o serviço para destravar"
            // O nome lido começa pelo que se vê (WCAG 2.5.3) e diz o que o clique faz.
            aria-label={`Travada · ${bloqueio.motivo}: classificar o serviço para destravar`}
            onClick={onClassificar}
            className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-[3px] border-2 border-sv-vermelho bg-sv-vermelho px-2.5 py-0.5 text-left font-placa text-[14px] font-extrabold uppercase leading-tight tracking-[0.05em] text-sv-sobre-vermelho hover:brightness-110 ${quebra}`}
          >
            {zebra}
            <span className="min-w-0">Travada · {bloqueio.motivo}</span>
          </button>
        ) : (
          bloqueio && (
            <Placa tom="vermelho" className={`max-w-full ${quebra}`}>
              {zebra}
              <span className="min-w-0">Travada · {bloqueio.motivo}</span>
            </Placa>
          )
        )}
      </div>
      {/* Desmarcada, a goteira não é sinal: é uma ação discreta, à parte das placas. */}
      {agua && !linha.encerrada && !linha.ticket.waterIssue && (
        <button
          type="button"
          data-agua-do-painel
          aria-disabled={agua.salvando || undefined}
          onClick={() => {
            onApertarAgua();
            agua.onAlternar();
          }}
          title={tituloDaAgua(false)}
          className={`${linkBotao} h-8 shrink-0 gap-1 text-[13px] aria-disabled:cursor-wait`}
        >
          <AguaIcon size={14} />
          Marcar goteira
        </button>
      )}
    </div>
  );
}

/**
 * "Como fechou": a encerrada não tem quando andar, tem como terminou. Concluída diz a
 * avaliação do solicitante; cancelada, o motivo gravado, se houver (`comoFechou`).
 */
function ComoFechou({ ticket }: { ticket: Ticket }) {
  const fechou = comoFechou(ticket);
  if (!fechou) return null;
  const em = fechou.em ? (
    <>
      {' '}
      em <span className="tabular-nums">{DATA.format(fechou.em)}</span>
    </>
  ) : null;
  return (
    <p className={`text-[14px] ${quebra}`}>
      <b className="mr-2 text-[12px] font-semibold text-sv-tinta-2">Como fechou</b>
      {fechou.etapa}
      {em}
      {fechou.avaliacao && (
        <>
          {' · '}avaliação: <span className={fechou.naoResolveu ? 'font-semibold' : undefined}>{fechou.avaliacao}</span>
        </>
      )}
      {fechou.motivo && <> · motivo: {fechou.motivo}</>}
    </p>
  );
}

/**
 * "Quando anda": a mesma leitura da faixa da Caixa (`NextActionStrip`, apagada na F3.12):
 * a próxima ação escrita por alguém ganha da proposta do sistema; suspensa diz até quando. Com
 * `onCombinar`, o link "combinar" (nada escrito por ninguém) ou "mudar" abre o modal.
 */
function QuandoAnda({ ticket, agora, onCombinar }: { ticket: Ticket; agora: Date; onCombinar?: () => void }) {
  const suspensao = activeSuspension(ticket, agora);
  const resolvida = suspensao ? null : resolvedAttentionOf(ticket);
  const vencida = Boolean(resolvida && resolvida.dueAt.getTime() < agora.getTime());
  /*
   * ⚠️ "ATRASADA" SÓ PARA A AÇÃO QUE ALGUÉM COMBINOU, como na Caixa. A proposta do
   * sistema vencida não é promessa descumprida de ninguém: lá ela só ganha destaque,
   * e aqui ganha peso no texto, sem o vermelho de alerta.
   */
  const atrasada = vencida && !resolvida?.proposta;
  let texto: ReactNode;
  if (suspensao) {
    texto = (
      <>
        Suspensa por {SUSPENSION_REASON_LABEL[suspensao.reason] || 'outro motivo'} · revisar em{' '}
        <span className="tabular-nums">{diaMesHora(suspensao.reviewAt)}</span>
        {suspensao.note ? ` · ${suspensao.note}` : ''}
      </>
    );
  } else if (resolvida?.proposta) {
    texto = (
      <>
        <span className={vencida ? 'font-semibold' : undefined}>{ATTENTION_KIND_LABEL[resolvida.kind || ''] || 'Requer atenção'}</span>
        {ATTENTION_KIND_WHY[resolvida.kind || ''] && (
          <span className="text-sv-tinta-2"> ({ATTENTION_KIND_WHY[resolvida.kind || '']})</span>
        )}{' '}
        · até <span className="tabular-nums">{diaMesHora(resolvida.dueAt)}</span>
      </>
    );
  } else if (resolvida) {
    texto = (
      <>
        {resolvida.what} · <span className="tabular-nums">{diaMesHora(resolvida.dueAt)}</span>
        {ticket.nextAction?.ownerName ? ` · ${ticket.nextAction.ownerName}` : ''}
      </>
    );
  } else {
    texto = <span className="text-sv-tinta-2">nada combinado</span>;
  }
  return (
    <p className={`text-[14px] ${quebra}`}>
      <b className="mr-2 text-[12px] font-semibold text-sv-tinta-2">Quando anda</b>
      {/* Vermelho só para o atraso: é a única coisa aqui que é alerta. */}
      {atrasada && <b className="mr-1 font-semibold text-sv-vermelho">Atrasada:</b>}
      {texto}
      {onCombinar && (
        <>
          {' '}
          {/* "mudar" quando alguém já escreveu (a próxima ação ou a suspensão); a proposta do
              sistema não é de ninguém, e sobre ela ainda é preciso "combinar". */}
          {/* Botão pequeno, não link (dono, 17/12: "combinar podia ter mais destaque"): é a
              ação que põe a OS na agenda. */}
          <button
            type="button"
            aria-haspopup="dialog"
            className="ml-1.5 inline-flex h-7 items-center gap-1 rounded-[3px] border-[1.5px] border-sv-azul bg-sv-placa px-2 align-middle text-[13px] font-semibold text-sv-azul hover:bg-sv-azul-claro active:translate-y-px"
            onClick={onCombinar}
          >
            <CalendarioIcon size={14} className="shrink-0" />
            {ticket.nextAction?.what || suspensao ? 'Mudar' : 'Combinar'}
          </button>
        </>
      )}
    </p>
  );
}

function Terceiros({ ticket, diretorio }: { ticket: Ticket; diretorio: TerceirosDaSessao }) {
  if (!temTerceiro(ticket)) return <>nenhum</>;
  if (diretorio === 'falhou') return <span className="text-sv-tinta-2">o cadastro de terceiros não carregou</span>;
  if (!Array.isArray(diretorio)) return <span className="text-sv-tinta-2">carregando…</span>;
  const achados = terceirosDaOs(ticket, diretorio);
  const fora = Array.isArray(ticket.vendorIds) ? ticket.vendorIds.length - achados.length : 0;
  const nomes = achados.map(t => t.name);
  if (fora > 0) nomes.push(plural(fora, 'fora do cadastro', 'fora do cadastro'));
  return <>{nomes.join(', ') || 'nenhum no cadastro'}</>;
}

/** O link público de acompanhamento, o mesmo que a Caixa copia. */
async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Fora de contexto seguro (http na rede interna) a API não existe: o mesmo recurso da Caixa.
    const campo = document.createElement('textarea');
    campo.value = texto;
    document.body.appendChild(campo);
    campo.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(campo);
    return ok;
  }
}

function Marcos({ ticket }: { ticket: Ticket }) {
  const marcos = lerMarcos(ticket);
  return (
    <div className="px-4 pb-3">
      <p className="text-[12px] font-semibold text-sv-tinta-2">
        Marcos · <span className="tabular-nums">{contarAcontecidos(ticket)} de 6</span> aconteceram
      </p>
      <ol className="mt-1.5 grid grid-cols-3 gap-x-2 gap-y-2">
        {marcos.map(marco => (
          <li
            key={marco.chave}
            className={`min-w-0 border-t-[3px] pt-1 text-[12px] ${quebra} ${
              marco.estado === 'com-data'
                ? 'border-sv-tinta text-sv-tinta'
                : marco.estado === 'sem-data'
                  ? 'border-dashed border-sv-tinta-3 text-sv-tinta-2'
                  : 'border-sv-regua text-sv-tinta-3'
            }`}
          >
            <b className="block font-semibold">{marco.rotulo}</b>
            {marco.data ? (
              <span className="tabular-nums">{DATA.format(marco.data)}</span>
            ) : marco.estado === 'sem-data' ? (
              'sem data'
            ) : (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">ainda não</span>
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * C4, "N ABERTAS NESTE LOCAL · VER" (F3.5): constatação, não alerta. O "ver" abre a lista
 * ali mesmo, e cada OS dela abre no painel. Sem nenhuma outra, a linha não aparece.
 */
function MesmoLocal({ outras, onAbrirOs }: { outras: LinhaDeOs[]; onAbrirOs: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  if (outras.length === 0) return null;
  return (
    <div className="grid gap-1 text-[13px] text-sv-tinta-2">
      <p>
        <span className="tabular-nums">{plural(outras.length, 'outra aberta', 'outras abertas')}</span> neste local ·{' '}
        <button type="button" className={linkBotao} aria-expanded={aberto} onClick={() => setAberto(a => !a)}>
          {aberto ? 'esconder' : 'ver'}
        </button>
      </p>
      {aberto && (
        <ul aria-label="OS abertas neste local" className="grid gap-0.5 border-l-2 border-sv-regua pl-2">
          {outras.map(outra => (
            <li key={outra.ticket.id} className={quebra}>
              <button type="button" className={`${linkBotao} tabular-nums`} onClick={() => onAbrirOs(outra.ticket.id)}>
                {outra.ticket.id}
              </button>{' '}
              · {outra.nome} · <span className="text-sv-tinta-2">{outra.etapa}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AcoesDaEncerrada({
  naoResolveu,
  onEscrever,
  onReabrir,
}: {
  naoResolveu: boolean;
  onEscrever: () => void;
  onReabrir: () => void;
}) {
  const escrever = (
    <button
      key="escrever"
      type="button"
      aria-keyshortcuts="R"
      title="Escrever na OS (R)"
      className={`${naoResolveu ? acao : acaoPrincipal} grow`}
      onClick={onEscrever}
    >
      <ResponderIcon size={16} />
      Escrever
    </button>
  );
  const reabrir = (
    <button
      key="reabrir"
      type="button"
      data-acao-da-os="etapa"
      aria-haspopup="dialog"
      aria-keyshortcuts="E"
      title="Reabrir a OS (E)"
      className={`${naoResolveu ? acaoPrincipal : acao} grow`}
      onClick={onReabrir}
    >
      <AtualizarIcon size={16} />
      Reabrir
    </button>
  );
  return (
    <div className="flex flex-wrap gap-1.5 border-b border-sv-regua px-4 py-2.5">
      {naoResolveu ? [reabrir, escrever] : [escrever, reabrir]}
    </div>
  );
}

export interface PainelDaOsProps {
  linha: LinhaDeOs;
  agora: Date;
  /** A OS saiu da lista com o painel aberto (o poll não a trouxe): mostra o último estado. */
  sumiu: boolean;
  /** Está na lista, mas fora do filtro marcado. */
  foraDoFiltro: boolean;
  onFechar: () => void;
  /** Abre outra OS no painel: o "Voltar à OS-A" do envio que falhou com a pessoa aqui (F3.3). */
  onAbrirOs: (id: string) => void;
  /** Os rascunhos do compositor, por OS: moram na Gestão para sobreviver ao painel fechado. */
  rascunhos: GuardaDeRascunhos;
  /** Abre o modal da ação. A moldura (`Dialogo`) devolve o foco, ao fechar, ao botão que o abriu. */
  onAcao: (acao: AcaoDoPainel) => void;
  agua: AguaDoPainel;
  assumir: AssumirDoPainel;
  /** Admin: o "⋯" ganha o "Excluir OS". Esconder é conforto; quem nega é o servidor. */
  podeExcluir: boolean;
  /** C4 (F3.5): as outras OS abertas no mesmo local, contadas na lista da tela (`mesmoLocal`). */
  noMesmoLocal: LinhaDeOs[];
}

/** `classificar`: o mesmo Editar OS, com o foco no campo da classificação (a faixa "Travada"). */
export type AcaoDoPainel = 'etapa' | 'responsavel' | 'proxima' | 'excluir' | 'editar' | 'classificar' | 'triar' | 'terceiro';

/** O seletor do "Trocar etapa" (ou do "Reabrir", na encerrada): a tecla E aperta este botão (`GestaoView`). */
export const BOTAO_TROCAR_ETAPA = '[data-acao-da-os="etapa"]';
/**
 * O seletor do "Triar" (F3.5): a ação principal da OS em Nova OS, no lugar do "Trocar
 * etapa" (de Nova OS só se sai aceitando ou recusando). Tecla T, e o E também: na Nova OS,
 * "a etapa" é o Triar.
 */
export const BOTAO_TRIAR = '[data-acao-da-os="triar"]';
/** O seletor do "Atribuir": a tecla A. Encerrada não tem. */
export const BOTAO_ATRIBUIR = '[data-acao-da-os="responsavel"]';
/** O seletor do "Editar" (F3.4): a tecla P, de "painel da OS". Encerrada não tem, como na Caixa. */
export const BOTAO_EDITAR = '[data-acao-da-os="editar"]';

export function PainelDaOs({
  linha,
  agora,
  sumiu,
  foraDoFiltro,
  onFechar,
  onAbrirOs,
  rascunhos,
  onAcao,
  agua,
  assumir,
  podeExcluir,
  noMesmoLocal,
}: PainelDaOsProps) {
  const { ticket } = linha;
  /*
   * ⚠️ O CONTROLE DA GOTEIRA TROCA DE LUGAR AO APERTAR (a placa vira "Marcar goteira" e
   * vice-versa), e o botão apertado some com o foco nele: o foco ia para o `body`. Quem
   * apertou pelo painel recebe o foco no controle novo; se a gravação falhar e ele voltar,
   * o foco volta junto. A gota da lista não passa por aqui.
   */
  const focarAgua = useRef(false);
  useEffect(() => {
    if (!focarAgua.current) return;
    document.querySelector<HTMLElement>(CONTROLE_DA_AGUA)?.focus();
    if (!agua.salvando) focarAgua.current = false;
  }, [ticket.waterIssue, agua.salvando]);
  const { openAttachment } = useAttachmentPreview();
  // A OS que sumiu não está mais na lista do contexto: buscar o histórico dela não teria onde gravar.
  const viva = sumiu ? null : ticket;
  const primeira = usePrimeiraPaginaDoHistorico(viva);
  // As OS cujo "carregar anteriores" falhou: o aviso fica na OS que pediu, mesmo que a resposta chegue com outra aberta.
  const [anterioresFalharam, setAnterioresFalharam] = useState<ReadonlySet<string>>(() => new Set());
  const anteriores = useHistoricoAnterior(viva, id => setAnterioresFalharam(atual => new Set(atual).add(id)));
  const { carregar: carregarAnteriores } = anteriores;
  // Estável: a `LinhaDoTempo` é memo, e uma função nova a cada render o repintaria inteiro.
  const pedirAnteriores = useCallback(() => {
    setAnterioresFalharam(atual => {
      if (!atual.has(ticket.id)) return atual;
      const sem = new Set(atual);
      sem.delete(ticket.id);
      return sem;
    });
    void carregarAnteriores();
  }, [carregarAnteriores, ticket.id]);
  // Um pedido de cada vez (o freio da Caixa): com o de outra OS no ar, o botão desta não faria nada.
  const anterioresDeOutra = anteriores.ocupadoCom && anteriores.ocupadoCom !== ticket.id ? anteriores.ocupadoCom : null;

  // O nome do terceiro no botão: um pedido por sessão, e só se a OS aberta tem terceiro.
  const diretorio = useTerceirosDaSessao();
  const querONome = !sumiu && !linha.encerrada && temTerceiro(ticket) && diretorio === 'ocioso';
  useEffect(() => {
    if (querONome) carregarTerceirosDaSessao();
  }, [querONome]);
  const terceiro = rotuloDoTerceiro(ticket, diretorio);

  const [copiadoDe, setCopiadoDe] = useState<{ id: string; ok: boolean } | null>(null);
  const copiarLink = async () => {
    const url = `${window.location.origin}/?tracking=${encodeURIComponent(ticket.trackingToken)}`;
    setCopiadoDe({ id: ticket.id, ok: await copiarTexto(url) });
  };
  // O aviso de "copiado" é daquela OS; trocar de OS com J/K o apaga.
  useEffect(() => {
    setCopiadoDe(null);
  }, [ticket.id]);

  const historia = ticket.history || [];
  const requester = repairMojibake(ticket.requester || '');
  const meta = [linha.sede, linha.local, linha.classificacao || 'sem classificação', requester].filter(Boolean).join(' · ');
  /*
   * Os anexos da OS inteira, a mesma lista da Caixa (`anexosDaOs`). Sem anexo, o controle
   * NÃO aparece (em vez do "Sem anexos" desligado da Caixa): a maioria das OS não tem, e um
   * botão morto em todas elas é ruído; os anexos de cada mensagem seguem na linha do tempo.
   */
  const anexos = anexosDaOs(ticket);
  const abrirAnexos = () => {
    const [primeiro] = anexos;
    openAttachment(`Anexos: ${repairMojibake(ticket.subject)}`, primeiro.type, {
      url: primeiro.url,
      ticketId: primeiro.ticketId,
      path: primeiro.path,
      driveFileId: primeiro.driveFileId,
      items: anexos,
    });
  };

  return (
    <>
      <div className="grid gap-2 border-b border-sv-regua px-4 pb-3 pt-3.5">
        <CabecalhoDoPainel id={ticket.id} onFechar={onFechar}>
          {/* `key`: trocar de OS (J/K) com o menu aberto o fecha, em vez de mostrá-lo na OS seguinte.
              Excluir não vale para a OS que sumiu (o servidor recusaria, ou ela já não existe). */}
          <MenuDaOs
            key={ticket.id}
            trackingToken={ticket.trackingToken}
            onExcluir={podeExcluir && !sumiu ? () => onAcao('excluir') : undefined}
          />
        </CabecalhoDoPainel>
        {/* O NOME DA OS (F3.5): "Sede - Ambiente - Andar - Assunto"; o assunto gravado não muda. */}
        <p className={`text-[16px] font-semibold leading-snug ${quebra}`}>{linha.nome}</p>
        <p className={`text-[13px] text-sv-tinta-2 ${quebra}`}>
          {meta}
          {anexos.length > 0 && (
            <>
              {' · '}
              <button type="button" aria-haspopup="dialog" className={`${linkBotao} gap-1 align-bottom`} onClick={abrirAnexos}>
                <AnexoIcon size={14} className="shrink-0" />
                {/* Um texto só: num botão flex, cada pedaço vira item, e o nome lido saía "Anexos ( 3 )". */}
                <span className="tabular-nums">{`Anexos (${anexos.length})`}</span>
              </button>
            </>
          )}
        </p>
        <MesmoLocal key={ticket.id} outras={noMesmoLocal} onAbrirOs={onAbrirOs} />
        <Sinais
          linha={linha}
          agua={sumiu ? undefined : agua}
          assumir={sumiu ? undefined : assumir}
          onApertarAgua={() => {
            focarAgua.current = true;
          }}
          // Quem vê o EDITAR (OS na lista e aberta) destrava pela faixa; a OS que sumiu, não.
          onClassificar={sumiu || linha.encerrada ? undefined : () => onAcao('classificar')}
        />
        {linha.encerrada ? (
          <ComoFechou ticket={ticket} />
        ) : (
          <QuandoAnda ticket={ticket} agora={agora} onCombinar={sumiu ? undefined : () => onAcao('proxima')} />
        )}
      </div>

      {/*
       * As ações em duas linhas (dono, 18/12): o que faz a OS andar (a principal em azul e um
       * pouco mais larga, e Escrever) e, embaixo, Atribuir, Terceiro e Editar, do mesmo
       * tamanho. O nome do terceiro corta com reticências e vai inteiro no `title`.
       *
       * Encerrada (F2.1e): "Escrever" e "Reabrir", sem "Atribuir" (responsável é de quem faz
       * a OS andar). O "Reabrir" vira a principal quando o solicitante disse que não resolveu.
       */}
      {!sumiu && linha.encerrada && (
        <AcoesDaEncerrada
          naoResolveu={Boolean(comoFechou(ticket)?.naoResolveu)}
          onEscrever={() => document.getElementById(ID_DO_TEXTO_DO_COMPOSITOR)?.focus()}
          onReabrir={() => onAcao('etapa')}
        />
      )}
      {!sumiu && !linha.encerrada && (
        <div className="grid gap-1.5 border-b border-sv-regua px-4 py-2.5">
          <div className="flex flex-wrap gap-1.5">
            {linha.etapa === ETAPA.NOVA ? (
              <button
                type="button"
                data-acao-da-os="triar"
                aria-haspopup="dialog"
                aria-keyshortcuts="T"
                title="Triar: aceitar ou recusar a OS (T)"
                className={`${acaoPrincipal} grow-[1.25]`}
                onClick={() => onAcao('triar')}
              >
                <TriarIcon size={16} />
                Triar
              </button>
            ) : (
              <button
                type="button"
                data-acao-da-os="etapa"
                aria-haspopup="dialog"
                aria-keyshortcuts="E"
                title="Trocar etapa (E)"
                className={`${acaoPrincipal} grow-[1.25]`}
                onClick={() => onAcao('etapa')}
              >
                <TrocarEtapaIcon size={16} />
                Trocar etapa
              </button>
            )}
            <button
              type="button"
              aria-keyshortcuts="R"
              title="Escrever na OS (R)"
              className={`${acao} grow`}
              onClick={() => document.getElementById(ID_DO_TEXTO_DO_COMPOSITOR)?.focus()}
            >
              <ResponderIcon size={16} />
              Escrever
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              data-acao-da-os="responsavel"
              aria-haspopup="dialog"
              aria-keyshortcuts="A"
              title="Atribuir (A)"
              className={`${acao} min-w-0 px-1.5!`}
              onClick={() => onAcao('responsavel')}
            >
              <PessoaIcon size={16} className="shrink-0" />
              Atribuir
            </button>
            {/* Terceiro (18/12): a empresa que faz o serviço, não o responsável da equipe. */}
            <button
              type="button"
              data-acao-da-os="terceiro"
              aria-haspopup="dialog"
              title={terceiro.extenso ? `Terceiro da OS: ${terceiro.extenso}` : 'Escolher o terceiro da OS'}
              aria-label={terceiro.extenso ? `Terceiro: ${terceiro.extenso}` : undefined}
              className={`${acao} min-w-0 px-1.5!`}
              onClick={() => onAcao('terceiro')}
            >
              <FerramentaIcon size={16} className="shrink-0" />
              <span className="flex min-w-0">
                <span className="truncate">{terceiro.texto}</span>
                {terceiro.mais && <span className="shrink-0 whitespace-pre">{` ${terceiro.mais}`}</span>}
              </span>
            </button>
            {/* Editar OS (F3.4): o painel de propriedades da Caixa, em modal. Só com a OS aberta:
                a Caixa também só mostra o painel enquanto a OS está viva. */}
            <button
              type="button"
              data-acao-da-os="editar"
              aria-haspopup="dialog"
              aria-keyshortcuts="P"
              title="Editar OS: local, equipe, urgência, classificação, terceiros (P)"
              className={`${acaoContornoAzul} min-w-0 px-1.5!`}
              onClick={() => onAcao('editar')}
            >
              <FiltrosIcon size={16} className="shrink-0" />
              Editar
            </button>
          </div>
        </div>
      )}

      {(sumiu || foraDoFiltro) && (
        <p role="status" className="flex items-start gap-2 border-b border-sv-regua bg-sv-chao px-4 py-2 text-[13px] text-sv-tinta-2">
          <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0" />
          {sumiu
            ? 'Esta OS saiu da sua lista: foi apagada ou deixou o seu território. O que aparece aqui é o último estado que chegou, e ela não abre na Caixa.'
            : 'Ela está fora do filtro atual da lista.'}
        </p>
      )}

      <details
        className="group border-b border-sv-regua"
        onToggle={event => {
          if (event.currentTarget.open) carregarTerceirosDaSessao();
        }}
      >
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-4 py-2 text-[13px] font-semibold text-sv-tinta-2 hover:text-sv-tinta focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sv-azul [&::-webkit-details-marker]:hidden">
          <SetaDireitaIcon size={14} className="shrink-0 group-open:rotate-90" />
          Detalhe da OS
        </summary>
        <dl className={`grid grid-cols-[112px_minmax(0,1fr)] gap-x-2.5 gap-y-1 px-4 pb-3 text-[13px] ${quebra}`}>
          <dt className="text-sv-tinta-2">Aberta em</dt>
          <dd className="tabular-nums">{dataEHora(ticket.time)}</dd>
          <dt className="text-sv-tinta-2">Quem abriu</dt>
          <dd>{requester || '—'}</dd>
          <dt className="text-sv-tinta-2">E-mail</dt>
          <dd>{ticket.requesterEmail || 'não informado'}</dd>
          <dt className="text-sv-tinta-2">Em cópia (CC)</dt>
          <dd>{Array.isArray(ticket.requesterCcEmails) && ticket.requesterCcEmails.length > 0 ? ticket.requesterCcEmails.join(', ') : 'ninguém'}</dd>
          <dt className="text-sv-tinta-2">Ambiente</dt>
          <dd>{(ticket.ambientes || []).map(rotuloDoAmbiente).filter(Boolean).join(', ') || 'não triado por ambiente'}</dd>
          <dt className="text-sv-tinta-2">Andar</dt>
          <dd>{rotuloDoAndar(ticket.andar) || '—'}</dd>
          <dt className="text-sv-tinta-2">Local</dt>
          <dd>{linha.local || '—'}</dd>
          <dt className="text-sv-tinta-2">Classificação</dt>
          <dd>{linha.classificacao || 'sem classificação'}</dd>
          <dt className="text-sv-tinta-2">Equipe</dt>
          <dd>{ticket.assignedTeam || 'sem equipe'}</dd>
          <dt className="text-sv-tinta-2">Urgência</dt>
          <dd>{ticket.priority || 'não definida'}</dd>
          <dt className="text-sv-tinta-2">Terceiros</dt>
          <dd>
            <Terceiros ticket={ticket} diretorio={diretorio} />
            {diretorio === 'falhou' && (
              <>
                {' · '}
                <button type="button" className={linkBotao} onClick={carregarTerceirosDaSessao}>
                  tentar de novo
                </button>
              </>
            )}
          </dd>
          <dt className="text-sv-tinta-2">Acompanhamento</dt>
          <dd>
            {ticket.trackingToken ? (
              <span className="inline-flex flex-wrap items-center gap-x-2">
                <button type="button" className={`${linkBotao} gap-1`} onClick={() => void copiarLink()}>
                  <CopiarIcon size={14} />
                  copiar link
                </button>
                <span aria-live="polite" className="text-sv-tinta-2">
                  {copiadoDe?.id === ticket.id && (copiadoDe.ok ? 'copiado' : 'não deu para copiar')}
                </span>
              </span>
            ) : (
              'sem link'
            )}
          </dd>
        </dl>
        <Marcos ticket={ticket} />
      </details>

      <section aria-label="Linha do tempo" className="px-4 pb-4 pt-3">
        <h3 className="mb-2 text-[13px] font-semibold text-sv-tinta-2">Linha do tempo</h3>
        {/* Sempre montado (vazio quando não há o que dizer): região viva que nasce junto com o texto não é lida. */}
        <div aria-live="polite" className="[&>*]:mb-2">
          {primeira.carregando ? (
            <p className="inline-flex items-center gap-2 text-[13px] text-sv-tinta-2">
              <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />
              Carregando o histórico completo…
            </p>
          ) : primeira.falhou ? (
            <div className="grid justify-items-start gap-1.5 text-[13px]">
              <p className="inline-flex items-start gap-2 text-sv-tinta">
                <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
                {historia.length > 0
                  ? `O histórico completo não carregou. Abaixo, ${plural(historia.length, 'registro recente que veio', 'registros recentes que vieram')} com a lista.`
                  : 'O histórico desta OS não carregou.'}
              </p>
              <button type="button" className={acao} onClick={primeira.tentarDeNovo}>
                <AtualizarIcon size={16} />
                Tentar de novo
              </button>
            </div>
          ) : anterioresFalharam.has(ticket.id) ? (
            <p className="text-[13px] text-sv-tinta">As mensagens anteriores não carregaram. Tente de novo pelo botão abaixo.</p>
          ) : anterioresDeOutra && anteriores.temAnteriores ? (
            <p className="text-[13px] text-sv-tinta-2">
              As mensagens anteriores da {anterioresDeOutra} ainda estão chegando; depois, dá para pedir as desta.
            </p>
          ) : null}
        </div>
        {historia.length > 0 ? (
          <LinhaDoTempo
            ticketId={ticket.id}
            history={historia}
            temAnteriores={anteriores.temAnteriores}
            carregandoAnteriores={anteriores.carregando}
            onCarregarAnteriores={anterioresDeOutra ? undefined : pedirAnteriores}
            onAbrirAnexo={openAttachment}
          />
        ) : (
          !primeira.carregando && !primeira.falhou && <p className="text-[13px] text-sv-tinta-2">Nada registrado nesta OS ainda.</p>
        )}
      </section>

      {/* ⚠️ A OS que saiu da lista não recebe mensagem: foi apagada ou deixou o território, e
          o servidor recusaria. O aviso lá em cima já diz por quê. */}
      {!sumiu && <CompositorDaOs ticket={ticket} guarda={rascunhos} onAbrirOs={onAbrirOs} />}
    </>
  );
}
