import { useEffect, useId, useRef, useState } from 'react';
import { etapaDe, etapaEmAberto } from '../../../api/_lib/etapas.js';
import { CadeadoIcon, CarregandoIcon, VincularIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPrincipal, campo } from '../../components/sv/denso';
import { ApiError } from '../../services/apiClient';
import {
  buscarOsCandidatas,
  linkDroppedInbound,
  type DroppedInboundItem,
  type OsCandidata,
  type ResultadoDaFila,
} from '../../services/droppedInboundApi';
import { mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';
import { AvisoDoModal, type Desfecho } from './AvisoDoModal';
import { plural } from './fila';

/**
 * VINCULAR A UMA OS (F3.6): as OS sugeridas pelo servidor e a busca por número ou
 * assunto (rota `candidatas`). As duas já chegam filtradas pelo escopo de quem
 * pergunta: OS de outro território não aparece nem denuncia que existe. A recusa de
 * verdade continua no POST (403).
 *
 * Uma OS por linha, rádio de verdade (setas andam, espaço escolhe); Enter na busca
 * escolhe a primeira; Enter num rádio confirma.
 */
type Lista = { estado: 'carregando' } | { estado: 'falha' } | { estado: 'ok'; os: OsCandidata[] };

export function ModalVincular({
  item,
  irmas,
  admin,
  onFechar,
  onFeito,
  onConflito,
}: {
  item: DroppedInboundItem;
  irmas: number;
  admin: boolean;
  onFechar: () => void;
  onFeito: (resultado: ResultadoDaFila) => void;
  onConflito: () => void;
}) {
  const [q, setQ] = useState('');
  const [lista, setLista] = useState<Lista>({ estado: 'carregando' });
  const [escolha, setEscolha] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const emCurso = useRef(false);
  const [desfecho, setDesfecho] = useState<Desfecho | null>(null);
  const idBusca = useId();
  const idDica = useId();
  const idLista = useId();
  const listaRef = useRef<HTMLDivElement>(null);
  const conflito = desfecho?.tipo === 'conflito';
  const fecharRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (conflito) fecharRef.current?.focus();
  }, [conflito]);

  // Sugestões ao abrir; a busca espera a pessoa parar de digitar. A resposta velha
  // (de um termo já apagado) é cancelada e não sobrescreve a nova.
  const termo = q.trim();
  useEffect(() => {
    const controle = new AbortController();
    setLista({ estado: 'carregando' });
    const pedir = () =>
      buscarOsCandidatas(item.id, termo, controle.signal)
        .then(os => setLista({ estado: 'ok', os }))
        .catch(erro => {
          if (!controle.signal.aborted) {
            console.error('[triagem] OS candidatas', erro);
            setLista({ estado: 'falha' });
          }
        });
    const espera = window.setTimeout(pedir, termo ? 300 : 0);
    return () => {
      window.clearTimeout(espera);
      controle.abort();
    };
  }, [item.id, termo]);

  const vincular = async () => {
    if (!escolha || emCurso.current || conflito) return;
    emCurso.current = true;
    setOcupado(true);
    setDesfecho(null);
    try {
      onFeito(await linkDroppedInbound(item.id, escolha));
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 409) setDesfecho({ tipo: 'conflito' });
      else setDesfecho({ tipo: 'erro', texto: mensagemDeErro(erro, 'O servidor não respondeu.') });
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  };

  const os = lista.estado === 'ok' ? lista.os : [];
  // O servidor manda a mesma conversa, o mesmo remetente, a OS citada e o assunto
  // parecido numa lista só, já na ordem dele.
  const tituloDaLista = termo ? `Resultado da busca · ${plural(os.length, 'OS', 'OS')}` : 'OS sugeridas';

  return (
    <Dialogo
      titulo="Vincular a uma OS"
      subtitulo={
        <>
          A mensagem de <b className="font-semibold text-sv-tinta">{item.fromEmail || 'remetente desconhecido'}</b> entra no
          histórico da OS escolhida
          {irmas > 0 ? `, com mais ${plural(irmas, 'mensagem', 'mensagens')} da mesma conversa` : ''}. As próximas respostas
          desta conversa vão direto para ela.
        </>
      }
      onFechar={conflito ? onConflito : onFechar}
      onEnter={() => void vincular()}
      ocupado={ocupado}
      largura="w-[min(640px,calc(100vw-32px))]"
    >
      {conflito ? (
        <AvisoDoModal desfecho={desfecho} />
      ) : (
        <div className="grid gap-3.5">
          {item.reason === 'remetente-desconhecido' && item.citedTicketId && (
            <section aria-label="Quem escreveu passa a fazer parte da OS" className="grid gap-[7px] rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 pb-[11px] pt-2.5">
              <h3 className="text-[14px] font-semibold">Quem escreveu passa a fazer parte da OS</h3>
              <p className="flex items-start gap-2 text-[13.5px] text-sv-tinta-2">
                <CadeadoIcon size={16} className="mt-0.5 shrink-0 text-sv-tinta" />
                <span>
                  <b className="text-sv-tinta">{item.fromEmail}</b> não participa da {item.citedTicketId}. Vinculando, as próximas
                  mensagens dele sobre ela entram direto, sem passar pela triagem.
                </span>
              </p>
            </section>
          )}

          <div className="grid gap-[5px]">
            <label htmlFor={idBusca} className="text-[13px] font-semibold text-sv-tinta">
              Procurar OS por número ou assunto
            </label>
            <input
              id={idBusca}
              type="search"
              autoComplete="off"
              spellCheck={false}
              placeholder="ex.: 281 ou goteira"
              value={q}
              aria-describedby={idDica}
              aria-controls={idLista}
              data-foco-inicial
              onChange={event => setQ(event.target.value)}
              onKeyDown={event => {
                // Enter escolhe a primeira da lista (e não confirma o modal).
                if (event.key !== 'Enter') return;
                event.preventDefault();
                const primeira = os[0];
                if (!primeira) return;
                setEscolha(primeira.id);
                requestAnimationFrame(() => listaRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus());
              }}
              className={`${campo} h-[38px]`}
            />
            <span id={idDica} className="flex items-start gap-1.5 text-[12.5px] text-sv-tinta-2">
              <CadeadoIcon size={14} className="mt-0.5 shrink-0" />
              Só aparecem OS que você pode abrir{admin ? '' : ' (as do seu território)'}.
            </span>
          </div>

          <div
            ref={listaRef}
            id={idLista}
            role="radiogroup"
            aria-label="OS de destino"
            aria-busy={lista.estado === 'carregando' || undefined}
            className="grid gap-3"
          >
            {lista.estado === 'carregando' ? (
              <p role="status" className="inline-flex items-center gap-2 py-1.5 text-[13.5px] text-sv-tinta-2">
                <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
                {termo ? 'Procurando…' : 'Buscando OS sugeridas…'}
              </p>
            ) : lista.estado === 'falha' ? (
              <p role="alert" className="py-1.5 text-[13.5px] text-sv-tinta-2">
                <b className="text-sv-tinta">{termo ? 'A busca não respondeu.' : 'As sugestões não carregaram.'}</b> Tente
                procurar pelo número da OS.
              </p>
            ) : os.length === 0 ? (
              <p role="status" className="py-1.5 text-[13.5px] text-sv-tinta-2">
                {termo ? (
                  <>
                    <b className="text-sv-tinta">Nenhuma OS que você possa abrir com “{termo}”.</b> Confira o número.
                    {admin ? '' : ' OS de outro território não aparece aqui, mesmo que exista.'}
                  </>
                ) : (
                  'Nenhuma OS aberta da mesma conversa, do mesmo remetente nem com assunto parecido. Procure pelo número ou por uma palavra do assunto.'
                )}
              </p>
            ) : (
              <div>
                <h3 className="mb-1 text-[12.5px] font-semibold text-sv-tinta-2">{tituloDaLista}</h3>
                {os.map(o => (
                  <LinhaDaCandidata key={o.id} os={o} marcada={escolha === o.id} onEscolher={() => setEscolha(o.id)} />
                ))}
              </div>
            )}
          </div>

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
            disabled={!escolha}
            aria-disabled={ocupado || undefined}
            title={escolha ? undefined : 'Escolha a OS de destino'}
            onClick={() => void vincular()}
          >
            {ocupado ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <VincularIcon size={16} />}
            {ocupado ? 'Vinculando…' : escolha ? `Vincular à ${escolha}` : 'Vincular'}
          </button>
        )}
      </div>
    </Dialogo>
  );
}

function LinhaDaCandidata({ os, marcada, onEscolher }: { os: OsCandidata; marcada: boolean; onEscolher: () => void }) {
  const aberta = etapaEmAberto(os.etapa);
  return (
    <label className="relative -mt-[1.5px] grid min-h-10 cursor-pointer grid-cols-[20px_74px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 rounded-[3px] border-[1.5px] border-sv-tinta-3 px-2 py-[5px] hover:bg-sv-chao has-[input:checked]:z-[1] has-[input:checked]:border-sv-azul has-[input:checked]:bg-sv-azul-claro has-[input:focus-visible]:z-[1] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-1 has-[input:focus-visible]:outline-sv-azul max-md:grid-cols-[20px_64px_minmax(0,1fr)]">
      <input
        type="radio"
        name="os-de-destino"
        value={os.id}
        checked={marcada}
        onChange={onEscolher}
        className="m-0 h-4 w-4 focus-visible:outline-none"
      />
      <span className="font-placa text-[16px] font-bold tracking-[0.02em] tabular-nums">{os.id}</span>
      <span className="grid min-w-0">
        <span className="truncate text-[14px]">{repairMojibake(os.subject) || '(sem assunto)'}</span>
        <span className="truncate text-[12.5px] text-sv-tinta-2">{os.sede}</span>
      </span>
      <span
        className={`inline-flex h-[22px] items-center whitespace-nowrap rounded-[3px] border-[1.5px] px-1.5 font-placa text-[12px] font-bold uppercase tracking-[0.05em] max-md:col-start-3 max-md:justify-self-start ${
          aberta ? 'border-sv-regua-forte' : 'border-dashed border-sv-tinta-3 text-sv-tinta-2'
        }`}
      >
        {etapaDe(os.etapa)}
      </span>
    </label>
  );
}
