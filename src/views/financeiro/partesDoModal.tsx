import { useEffect, useRef, type ReactNode } from 'react';
import { AlertaCirculoIcon, AnexoIcon, CarregandoIcon, OkIcon } from '../../components/icons/src';
import { acao, acaoPrincipal } from '../../components/sv/denso';
import { resolveAttachmentPreviewType, useAttachmentPreview } from '../../context/AttachmentPreviewContext';
import type { TicketAttachment } from '../../types';

/**
 * O QUE OS DOIS MODAIS DO FINANCEIRO TÊM IGUAL (F3.9): o rodapé com o total e os
 * botões, a caixa de erro e o botão de anexar.
 */

const girando = 'animate-spin motion-reduce:animate-none';

/** A região do erro fica sempre montada: a que nasce junto com o texto não é lida. */
export function ErroDoModal({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div role="alert">
      {texto && (
        <div className="flex items-start gap-2.5 rounded-[3px] border-2 border-sv-vermelho px-3 py-2.5 text-[13.5px]">
          <AlertaCirculoIcon size={20} className="shrink-0 text-sv-vermelho" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <b className="block text-sv-vermelho">{titulo}</b>
            {texto}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Salvar, "Salvar e próxima" e Cancelar.
 *
 * ⚠️ OCUPADO É `aria-disabled`, NÃO `disabled`: o botão desligado perde o foco, e o foco
 * ia parar no `body` no meio do modal (a mesma regra do `Dialogo`). Gravando ou com
 * arquivo subindo, nada sai: fechar no meio do envio deixaria o arquivo guardado sem
 * nada que o cite, e salvar no meio perderia o arquivo que ainda não chegou.
 */
export function RodapeDoModal({
  total,
  salvando,
  enviando,
  proxima,
  onCancelar,
  onSalvar,
}: {
  total: ReactNode;
  salvando: boolean;
  enviando: boolean;
  /** A OS que "Salvar e próxima" abre; `null` esconde o botão (não sobrou nenhuma). */
  proxima: string | null;
  onCancelar: () => void;
  onSalvar: (seguir: boolean) => void;
}) {
  const travado = salvando || enviando;
  const ocupado = `aria-disabled:cursor-wait aria-disabled:opacity-60`;
  return (
    <div className="-mx-[18px] -mb-4 mt-4 flex flex-wrap items-center gap-1.5 gap-y-2 border-t border-sv-regua px-[18px] py-3">
      <span aria-live="polite" className="mr-auto text-[14px] text-sv-tinta-2 [&_b]:text-[16px] [&_b]:text-sv-tinta [&_b]:tabular-nums">
        {total}
      </span>
      <button type="button" className={`${acao} ${ocupado}`} aria-disabled={travado || undefined} onClick={() => !travado && onCancelar()}>
        Cancelar
      </button>
      {proxima && (
        <button
          type="button"
          className={`${acao} ${ocupado}`}
          aria-disabled={travado || undefined}
          aria-description={`Grava e abre a ${proxima}`}
          title={`Grava e abre a ${proxima}`}
          onClick={() => !travado && onSalvar(true)}
        >
          Salvar e próxima
        </button>
      )}
      <button type="button" className={`${acaoPrincipal} ${ocupado}`} aria-disabled={travado || undefined} onClick={() => !travado && onSalvar(false)}>
        {salvando ? <CarregandoIcon size={16} className={girando} /> : <OkIcon size={16} />}
        {salvando ? 'Salvando…' : 'Salvar'}
      </button>
    </div>
  );
}

/**
 * Abre um anexo do modal no visualizador global do App (o mesmo do painel da OS).
 *
 * ⚠️ O ARQUIVO QUE ACABOU DE SUBIR NÃO ABRE PELO SERVIDOR ATÉ O SALVAR: o download
 * (`/api/attachments`) só entrega o que está CITADO na OS (`buscadorDeReferencia`), e a
 * citação nasce quando o orçamento é gravado — antes disso dá "Anexo não encontrado".
 * Esse abre da cópia que a própria pessoa escolheu (`lembrar`), sem ir ao servidor.
 */
export function useAbrirAnexo(ticketId: string) {
  const { openAttachment } = useAttachmentPreview();
  const locais = useRef(new Map<string, string>());
  useEffect(() => {
    const mapa = locais.current;
    return () => {
      mapa.forEach(url => URL.revokeObjectURL(url));
      mapa.clear();
    };
  }, []);
  return {
    lembrar: (anexo: TicketAttachment, arquivo: File) => locais.current.set(anexo.path, URL.createObjectURL(arquivo)),
    abrir: (anexo: TicketAttachment) => {
      const local = locais.current.get(anexo.path);
      openAttachment(
        anexo.name,
        resolveAttachmentPreviewType(anexo.contentType, anexo.name),
        local ? { url: local } : { url: anexo.url, ticketId, path: anexo.path, driveFileId: anexo.driveFileId }
      );
    },
  };
}

/** O nome do anexo, que abre o arquivo; corta com reticências em vez de alargar o modal. */
export function NomeDoAnexo({ anexo, onAbrir }: { anexo: TicketAttachment; onAbrir: (anexo: TicketAttachment) => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Abrir ${anexo.name}`}
      title={anexo.name}
      onClick={() => onAbrir(anexo)}
      className="min-w-0 flex-1 truncate border-0 bg-transparent py-1 text-left text-sv-azul underline underline-offset-[3px] hover:no-underline"
    >
      {anexo.name}
    </button>
  );
}

/** Botão que abre o seletor de arquivo (o `input` escondido não recebe foco pelo Tab). */
export function BotaoDeAnexar({
  rotulo,
  enviando,
  travado,
  multiplos = false,
  onArquivos,
  ...resto
}: {
  rotulo: string;
  enviando: boolean;
  travado: boolean;
  multiplos?: boolean;
  onArquivos: (arquivos: File[]) => void;
  'aria-label'?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label={resto['aria-label']}
        aria-disabled={travado || undefined}
        onClick={() => !travado && inputRef.current?.click()}
        className="inline-flex min-h-[34px] items-center gap-2 justify-self-start whitespace-nowrap rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 bg-transparent px-3 text-[14px] text-sv-tinta-2 hover:border-sv-regua-forte hover:text-sv-tinta aria-disabled:cursor-progress"
      >
        {enviando ? <CarregandoIcon size={16} className={girando} /> : <AnexoIcon size={16} />}
        {enviando ? 'Enviando…' : rotulo}
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple={multiplos}
        accept="application/pdf,image/*"
        className="hidden"
        tabIndex={-1}
        onChange={event => {
          const lista = Array.from(event.target.files || []);
          event.target.value = '';
          if (lista.length) onArquivos(lista);
        }}
      />
    </>
  );
}
