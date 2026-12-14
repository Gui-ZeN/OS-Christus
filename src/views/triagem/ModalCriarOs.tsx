import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  AvisoIcon,
  CadeadoIcon,
  CarregandoIcon,
  CriarOsIcon,
  EmailSoltoIcon,
  LixeiraIcon,
  PessoasIcon,
  TriarIcon,
  VincularIcon,
} from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPrincipal, campo } from '../../components/sv/denso';
import { ApiError } from '../../services/apiClient';
import { createTicketFromDropped, type DroppedInboundItem, type ResultadoDaFila } from '../../services/droppedInboundApi';
import { mensagemDeErro } from '../../utils/errorMessage';
import { normalizeSearchText } from '../../utils/search';
import { repairMojibake } from '../../utils/text';
import { AvisoDoModal, type Desfecho } from './AvisoDoModal';
import { assuntoDaNovaOs, plural } from './fila';

/**
 * CRIAR OS A PARTIR DA MENSAGEM (F3.6). Pede SÓ a sede: era o que faltava para a
 * mensagem ter virado OS sozinha. O resto é o caminho de sempre no servidor
 * (`createTicketFromInbound`): urgência e equipe ficam para quem aceitar a OS.
 *
 * As sedes são as que o SERVIDOR mandou para esta pessoa (`sedesPermitidasPara`); a
 * recusa de sede fora do território é dele (403), a lista é conforto.
 *
 * Sedes em placas de rádio (setas andam, espaço escolhe), mais rápidas que um select de
 * 20 itens; com mais de 10, um filtro em cima, e Enter nele escolhe a primeira.
 */
export function ModalCriarOs({
  item,
  sedes,
  irmas,
  admin,
  onFechar,
  onFeito,
  onConflito,
}: {
  item: DroppedInboundItem;
  sedes: string[];
  irmas: number;
  admin: boolean;
  onFechar: () => void;
  onFeito: (resultado: ResultadoDaFila, sede: string) => void;
  onConflito: () => void;
}) {
  const [sede, setSede] = useState('');
  const [filtro, setFiltro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const emCurso = useRef(false);
  const [desfecho, setDesfecho] = useState<Desfecho | null>(null);
  const idRotulo = useId();
  const idFiltro = useId();
  const grupoRef = useRef<HTMLDivElement>(null);

  const conflito = desfecho?.tipo === 'conflito';
  // O botão que tinha o foco some com o 409: o foco vai para a única saída que sobrou.
  const fecharRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (conflito) fecharRef.current?.focus();
  }, [conflito]);
  const apagada = item.reason === 'os-apagada';
  const assunto = repairMojibake(item.subject) || '(sem assunto)';
  const guardados = item.attachments?.length || 0;
  const termo = normalizeSearchText(filtro.trim());
  const visiveis = termo ? sedes.filter(s => normalizeSearchText(s).includes(termo)) : sedes;

  const criar = async () => {
    if (!sede || emCurso.current || conflito) return;
    emCurso.current = true;
    setOcupado(true);
    setDesfecho(null);
    try {
      onFeito(await createTicketFromDropped(item.id, sede), sede);
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 409) setDesfecho({ tipo: 'conflito' });
      else setDesfecho({ tipo: 'erro', texto: mensagemDeErro(erro, 'O servidor não respondeu.') });
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  };

  return (
    <Dialogo
      titulo={apagada ? 'Criar OS nova para um assunto encerrado' : 'Criar OS a partir desta mensagem'}
      subtitulo={
        <>
          <b className="font-semibold text-sv-tinta">{assunto}</b>, de {item.fromEmail || 'remetente desconhecido'}. Falta só a
          sede: é o que impediu a OS de nascer sozinha.
        </>
      }
      onFechar={conflito ? onConflito : onFechar}
      onEnter={() => void criar()}
      ocupado={ocupado}
      largura="w-[min(640px,calc(100vw-32px))]"
    >
      {conflito ? (
        <AvisoDoModal desfecho={desfecho} />
      ) : (
        <div className="grid gap-3.5">
          {apagada && (
            <Placa icone={<LixeiraIcon size={20} />} titulo="Esta conversa já teve uma OS, e ela foi apagada de propósito.">
              {item.deletedTicketId ? `A ${item.deletedTicketId} foi apagada. ` : ''}Criar aqui abre uma OS nova, com outro número,
              para o mesmo assunto. Se a mensagem só comenta o que já foi encerrado, descarte.
            </Placa>
          )}

          <fieldset className="grid min-w-0 gap-1.5 border-0 p-0">
            <legend id={idRotulo} className="mb-1.5 p-0 text-[13px] font-semibold text-sv-tinta">
              Sede da nova OS
            </legend>
            {sedes.length > 10 && (
              <input
                id={idFiltro}
                type="search"
                autoComplete="off"
                spellCheck={false}
                placeholder="Filtrar sede"
                aria-label="Filtrar sede"
                value={filtro}
                onChange={event => setFiltro(event.target.value)}
                onKeyDown={event => {
                  // Enter escolhe a primeira que sobrou (e não confirma o modal).
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  const primeira = visiveis[0];
                  if (!primeira) return;
                  setSede(primeira);
                  requestAnimationFrame(() => grupoRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus());
                }}
                className={`${campo} max-w-[220px]`}
              />
            )}
            <div ref={grupoRef} role="radiogroup" aria-labelledby={idRotulo} className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-[5px]">
              {visiveis.length === 0 ? (
                <p className="col-span-full py-1.5 text-[13.5px] text-sv-tinta-2">
                  {sedes.length === 0 ? 'Nenhuma sede disponível para o seu perfil.' : `Nenhuma sede com “${filtro.trim()}”.`}
                </p>
              ) : (
                visiveis.map(s => (
                  <label
                    key={s}
                    className="relative inline-flex h-[34px] cursor-pointer items-center justify-center rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-2 font-placa text-[14px] font-bold uppercase tracking-[0.05em] hover:bg-sv-chao has-[input:checked]:bg-sv-amarelo has-[input:checked]:text-sv-sobre-amarelo has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-sv-azul"
                  >
                    <input
                      type="radio"
                      name="sede-da-nova-os"
                      value={s}
                      checked={sede === s}
                      onChange={() => setSede(s)}
                      className="absolute inset-0 m-0 cursor-pointer opacity-0"
                    />
                    {s}
                  </label>
                ))
              )}
            </div>
            <span className="flex items-start gap-1.5 text-[12.5px] text-sv-tinta-2">
              <CadeadoIcon size={14} className="mt-0.5 shrink-0" />
              {admin
                ? 'Todas as sedes do catálogo.'
                : 'Só aparecem as sedes do seu território: OS criada fora dele sumiria da sua vista.'}
            </span>
          </fieldset>

          <p aria-live="polite" className="text-[13.5px] text-sv-tinta-2 [overflow-wrap:anywhere]">
            {sede ? (
              <>
                Assunto da OS: <b className="font-semibold text-sv-tinta">{assuntoDaNovaOs(sede, assunto)}</b>
              </>
            ) : (
              'Escolha a sede para ver o assunto com que a OS nasce.'
            )}
          </p>

          <section aria-label="O que acontece" className="grid gap-[7px] rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 pb-[11px] pt-2.5">
            <h3 className="text-[14px] font-semibold">O que acontece</h3>
            <Efeito icone={<CriarOsIcon size={16} />}>
              Nasce como <b className="text-sv-tinta">Nova OS</b>, com o texto do e-mail
              {guardados ? ` e ${plural(guardados, 'anexo guardado', 'anexos guardados')}` : ''}. Se falar de água ou goteira, já
              nasce marcada.
            </Efeito>
            {!guardados && item.attachmentCount > 0 && (
              <Efeito icone={<AvisoIcon size={16} />}>
                {plural(item.attachmentCount, 'anexo não foi guardado', 'anexos não foram guardados')}: a OS nasce sem{' '}
                {item.attachmentCount === 1 ? 'ele' : 'eles'}.
              </Efeito>
            )}
            <Efeito icone={<PessoasIcon size={16} />}>
              Os gestores da sede recebem o aviso de OS nova, como em qualquer OS que chega por e-mail.
            </Efeito>
            <Efeito icone={<TriarIcon size={16} />}>Urgência e equipe ficam para quem aceitar a OS.</Efeito>
            {irmas > 0 && (
              <Efeito icone={<EmailSoltoIcon size={16} />}>
                Leva junto <b className="text-sv-tinta">{plural(irmas, 'mensagem', 'mensagens')}</b> da mesma conversa.
              </Efeito>
            )}
            <Efeito icone={<VincularIcon size={16} />}>As próximas respostas desta conversa entram direto na OS.</Efeito>
          </section>

          <AvisoDoModal desfecho={desfecho} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-1.5 border-t border-sv-regua pt-3">
        <button
          type="button"
          ref={fecharRef}
          className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60`}
          aria-disabled={ocupado || undefined}
          onClick={() => {
            if (!ocupado) (conflito ? onConflito : onFechar)();
          }}
        >
          {conflito ? 'Fechar e ir para a próxima' : 'Cancelar'}
        </button>
        {!conflito && (
          <button
            type="button"
            className={`${acaoPrincipal} aria-disabled:cursor-wait`}
            disabled={!sede}
            aria-disabled={ocupado || undefined}
            title={sede ? undefined : 'Escolha a sede'}
            onClick={() => void criar()}
          >
            {ocupado ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <CriarOsIcon size={16} />}
            {ocupado ? 'Criando…' : sede ? `Criar OS em ${sede}` : 'Criar OS'}
          </button>
        )}
      </div>
    </Dialogo>
  );
}

function Efeito({ icone, children }: { icone: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-[13.5px] text-sv-tinta-2">
      <span className="mt-0.5 shrink-0 text-sv-tinta">{icone}</span>
      <span>{children}</span>
    </p>
  );
}

export function Placa({ icone, titulo, children }: { icone: ReactNode; titulo: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 rounded-[3px] border-2 border-sv-regua-forte px-3 py-2.5">
      <span className="row-span-2 mt-px">{icone}</span>
      <b className="text-[15px]">{titulo}</b>
      <p className="col-start-2 text-[13.5px] text-sv-tinta-2">{children}</p>
    </div>
  );
}
