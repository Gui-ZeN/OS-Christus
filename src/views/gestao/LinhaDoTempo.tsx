import { memo } from 'react';
import { AnexoIcon, CarregandoIcon, HistoricoIcon } from '../../components/icons/src';
import { acao } from '../../components/sv/denso';
import type { useAttachmentPreview } from '../../context/AttachmentPreviewContext';
import type { HistoryItem } from '../../types';
import { formatDateTimeSafe } from '../../utils/date';
import { autorDoRegistro, cleanForwardedMessageText } from '../../utils/text';
import { MessageBody } from '../inbox/MessageBody';
import { lerEntrada } from '../inbox/TicketHistory';

/**
 * A LINHA DO TEMPO DA OS NA GESTÃO NOVA (F2.1c, 12/2026), na Sinalização de Obra.
 *
 * Desenho: a `.conversa` de `.impeccable/prototipo/gestao.html` — autor · data, a
 * etiqueta "Nota interna" e os anexos em chips, sem balão nem avatar. A Caixa e a
 * conversa da Gestão antiga continuam no `TicketHistory`, com a cara delas.
 *
 * ⚠️ SÓ A PELE É NOVA. O que a entrada é (nota interna, avaliação, anexos e a ordem
 * deles) vem do `lerEntrada` do `TicketHistory`, e o corpo é o mesmo `MessageBody`:
 * uma regra de visibilidade ou de anexo copiada aqui divergiria na primeira correção.
 *
 * O `MessageBody` pinta com as cores `roman-*`; a lista as troca pelas da Sinalização
 * (variáveis CSS no `ol`), em vez de ganhar uma segunda versão do corpo do e-mail.
 */

type AbrirAnexo = ReturnType<typeof useAttachmentPreview>['openAttachment'];

const CORES_DO_CORPO =
  '[--color-roman-text-main:var(--sv-tinta)] [--color-roman-text-sub:var(--sv-tinta-2)] [--color-roman-bg:var(--sv-chao)] [--color-roman-border:var(--sv-tinta-3)] [--color-roman-border-control:var(--sv-tinta-3)] [--color-roman-border-light:var(--sv-regua)]';
const quem = 'flex flex-wrap items-center gap-x-1.5 text-[12px] font-semibold text-sv-tinta-2';

interface LinhaDoTempoProps {
  ticketId: string;
  history: HistoryItem[];
  temAnteriores: boolean;
  carregandoAnteriores: boolean;
  /** Sem função, o botão aparece desligado: há outro pedido de histórico no ar. */
  onCarregarAnteriores?: () => void;
  onAbrirAnexo: AbrirAnexo;
}

function Entrada({ item, ticketId, onAbrirAnexo }: { item: HistoryItem; ticketId: string; onAbrirAnexo: AbrirAnexo }) {
  const data = <time className="tabular-nums">{formatDateTimeSafe(item.time)}</time>;

  if (item.type === 'system') {
    const autor = autorDoRegistro(item.sender);
    return (
      <>
        <p className={quem}>
          <HistoricoIcon size={14} className="shrink-0" />
          Sistema · {data}
          {autor && <> · {autor}</>}
        </p>
        <p className="mt-0.5 text-[13px] text-sv-tinta-2">{cleanForwardedMessageText(item.text)}</p>
      </>
    );
  }

  if (item.type === 'field_change') {
    return (
      <>
        <p className={quem}>
          <HistoricoIcon size={14} className="shrink-0" />
          {item.sender} · {data}
        </p>
        <p className="mt-0.5 text-[13px] text-sv-tinta-2">
          Alterou <b className="font-semibold text-sv-tinta">{item.field}</b> de <s>{item.from}</s> para{' '}
          <b className="font-semibold text-sv-tinta">{item.to}</b>
        </p>
      </>
    );
  }

  const { notaInterna, avaliacao, anexos } = lerEntrada(item, ticketId);
  return (
    <>
      <p className={quem}>
        {notaInterna && <span className="rounded-[2px] bg-sv-amarelo px-[5px] text-sv-sobre-amarelo">Nota interna</span>}
        <span>
          {item.sender}
          {/* `tech` é a resposta da equipe ao solicitante: a que saiu por e-mail. */}
          {item.type === 'tech' && !notaInterna && ' → solicitante'}
        </span>
        · {data}
      </p>
      <div className="mt-0.5 max-w-[62ch] text-[14px] text-sv-tinta">
        {avaliacao ? <div className="whitespace-pre-line">{item.text}</div> : <MessageBody text={item.text || ''} />}
      </div>
      {anexos.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {anexos.map((anexo, i) => (
            <button
              key={`${item.id}-anexo-${i}`}
              type="button"
              onClick={() =>
                onAbrirAnexo(anexo.title, anexo.type, {
                  url: anexo.url,
                  ticketId: anexo.ticketId,
                  path: anexo.path,
                  driveFileId: anexo.driveFileId,
                  items: anexos,
                })
              }
              title={anexo.embutida ? 'Imagem embutida no corpo do e-mail — costuma ser assinatura ou logo' : anexo.title}
              className={`inline-flex min-h-6 max-w-full items-center gap-1 rounded-[3px] border-[1.5px] bg-sv-placa px-1.5 text-[13px] hover:bg-sv-chao ${
                anexo.embutida ? 'border-dashed border-sv-tinta-3 text-sv-tinta-2' : 'border-sv-tinta-3 text-sv-tinta'
              }`}
            >
              <AnexoIcon size={14} className="shrink-0" />
              <span className="min-w-0 truncate">{anexo.title}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function LinhaDoTempoComponent({
  ticketId,
  history,
  temAnteriores,
  carregandoAnteriores,
  onCarregarAnteriores,
  onAbrirAnexo,
}: LinhaDoTempoProps) {
  // A mais antiga em cima, como na Caixa: a conversa termina junto do compositor.
  const emOrdem = history.map((item, i) => ({ item, i })).sort((a, b) => a.item.time.getTime() - b.item.time.getTime());
  return (
    <div className={`grid gap-3.5 ${CORES_DO_CORPO}`}>
      {temAnteriores && (
        <button
          type="button"
          className={`${acao} justify-self-center`}
          onClick={onCarregarAnteriores}
          disabled={carregandoAnteriores || !onCarregarAnteriores}
        >
          {carregandoAnteriores && <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />}
          {carregandoAnteriores ? 'Carregando mensagens...' : 'Carregar mensagens anteriores'}
        </button>
      )}
      {/* ⚠️ `anywhere` em tudo: o corpo do e-mail usa `break-words`, que não encolhe a
          largura mínima, e um link comprido alargava o painel para fora da tela. */}
      <ol className="grid gap-3.5 [&_*]:[overflow-wrap:anywhere]">
        {emOrdem.map(({ item, i }) => (
          <li key={`${item.id || 'entrada'}-${i}`} className="min-w-0">
            <Entrada item={item} ticketId={ticketId} onAbrirAnexo={onAbrirAnexo} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Memo: com `history` e as funções estáveis, digitar no compositor não redesenha a conversa. */
export const LinhaDoTempo = memo(LinhaDoTempoComponent);
