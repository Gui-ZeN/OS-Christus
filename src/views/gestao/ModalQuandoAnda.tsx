import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertaCirculoIcon, CarregandoIcon, OkIcon, PausaIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPrincipal, campo, escolha, linkBotao, rotuloDoCampo } from '../../components/sv/denso';
import { DEFAULT_SUSPENSION_DAYS, SUSPENSION_REASON, SUSPENSION_REASON_LABEL } from '../../constants/agenda';
import { useApp } from '../../context/AppContext';
import type { SuspensionReason, Ticket } from '../../types';
import { activeSuspension } from '../../utils/agenda';
import { mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';
import {
  atalhosDeQuando,
  dataCurta,
  emDias,
  montarProximaAcao,
  montarSuspensao,
  paraCampoLocal,
  problemaNaProximaAcao,
  problemaNaSuspensao,
} from '../agenda/logicaDaAcao';
import { useProximaAcao } from '../agenda/useProximaAcao';

/**
 * "QUANDO ANDA" NA GESTÃO NOVA (F2.1e, 12/2026): a próxima ação, a suspensão e o
 * retomar, no mesmo modal. Grava pelo mesmo gancho das outras telas (`useProximaAcao`)
 * e monta o mesmo objeto (`logicaDaAcao`); a pele e duas regras são novas:
 *
 *  · ⚠️ NADA NO PASSADO. O editor antigo sugere "Hoje 14h" e, salvo depois das 14h, a
 *    ação nasce VENCIDA ("atrasada" no mesmo segundo). Aqui os atalhos são só futuros
 *    (`atalhosDeQuando`), a data sugerida é a primeira deles, e gravar no passado é
 *    recusado com o motivo (`problemaNaProximaAcao`, conferido na hora de gravar);
 *  · ⚠️ O MOTIVO DA SUSPENSÃO NÃO VEM MARCADO. O antigo pré-marcava "Aguardando
 *    material", e quem não lia gravava esse motivo. Aqui escolher é obrigatório.
 */
type Modo = 'acao' | 'suspender';

export function ModalQuandoAnda({
  ticketId,
  onFechar,
  focoDeVolta,
}: {
  ticketId: string;
  onFechar: () => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const { tickets } = useApp();
  const ticket = tickets.find(item => item.id === ticketId);
  if (!ticket) return null;
  return <QuandoAnda ticket={ticket} onFechar={onFechar} focoDeVolta={focoDeVolta} />;
}

function QuandoAnda({ ticket, onFechar, focoDeVolta }: { ticket: Ticket; onFechar: () => void; focoDeVolta?: () => HTMLElement | null }) {
  const editor = useProximaAcao(ticket);
  const autor = { email: editor.autorEmail, nome: editor.autorNome };
  // O relógio da abertura sugere os horários; o de gravar é lido na hora (o modal pode ficar aberto).
  const [agora] = useState(() => new Date());
  const atalhos = useMemo(() => atalhosDeQuando(agora), [agora]);
  const suspensao = activeSuspension(ticket, agora);
  const acaoAtual = ticket.nextAction;

  const [modo, setModo] = useState<Modo>('acao');
  // Suspensa e ninguém pediu para mudar: a tela é "retomar".
  const [mudandoSuspensao, setMudandoSuspensao] = useState(false);
  const [oQue, setOQue] = useState(acaoAtual?.what || '');
  const [quando, setQuando] = useState(() => {
    const combinado = acaoAtual?.dueAt ? new Date(acaoAtual.dueAt) : null;
    // A data já combinada fica só se ainda vale; vencida, a sugestão é o próximo atalho.
    return paraCampoLocal(combinado && combinado.getTime() > agora.getTime() ? combinado : atalhos[0][1]);
  });
  const [ehVisita, setEhVisita] = useState(Boolean(acaoAtual?.commitmentId));
  const [fornecedor, setFornecedor] = useState('');
  const [motivo, setMotivo] = useState<SuspensionReason | null>(suspensao?.reason ?? null);
  const [detalhe, setDetalhe] = useState(suspensao?.note || '');
  const [voltaEm, setVoltaEm] = useState(paraCampoLocal(suspensao?.reviewAt || emDias(agora, DEFAULT_SUSPENSION_DAYS, 9)));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const emCurso = useRef(false);
  const corpoRef = useRef<HTMLDivElement>(null);

  const vendoSuspensa = Boolean(suspensao) && !mudandoSuspensao && modo === 'acao';
  const suspendendo = modo === 'suspender' || (Boolean(suspensao) && mudandoSuspensao);

  // Trocar de tela dentro do modal leva o foco para o primeiro controle da tela nova.
  const [trocouDeTela, setTrocouDeTela] = useState(0);
  useEffect(() => {
    if (!trocouDeTela) return;
    corpoRef.current?.querySelector<HTMLElement>('[data-foco-da-tela]')?.focus();
  }, [trocouDeTela]);
  const irPara = (proximo: Modo, mudando = false) => {
    setModo(proximo);
    setMudandoSuspensao(mudando);
    setErro('');
    setTrocouDeTela(n => n + 1);
  };

  /** Uma gravação por vez; fecha no sucesso, e no erro mantém o que foi digitado. */
  const executar = async (gravar: () => Promise<boolean>, falhou: string) => {
    if (emCurso.current) return;
    emCurso.current = true;
    setSalvando(true);
    setErro('');
    try {
      if (await gravar()) onFechar();
      else setErro(falhou);
    } catch (e) {
      setErro(mensagemDeErro(e, falhou));
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  };

  const salvarAcao = () => {
    const data = new Date(quando);
    const problema = problemaNaProximaAcao(oQue, data, new Date());
    if (problema) return setErro(problema);
    void executar(async () => {
      const nova = montarProximaAcao(acaoAtual, oQue.trim(), data, autor);
      // O compromisso nasce ANTES da ação: se ele falhar, a ação não é salva prometendo
      // uma confirmação da sede que nunca vai existir.
      if (ehVisita && !nova.commitmentId) nova.commitmentId = await editor.virarVisita(nova, fornecedor.trim());
      return editor.salvar(nova);
    }, 'Não foi possível salvar. Tente de novo.');
  };

  const suspender = () => {
    const data = new Date(voltaEm);
    const problema = problemaNaSuspensao(motivo, detalhe, data, new Date());
    if (problema || !motivo) return setErro(problema || '');
    void executar(() => editor.suspender(montarSuspensao(motivo, detalhe, data, autor)), 'Não foi possível suspender.');
  };

  const ocupado = salvando || undefined;
  const minimo = paraCampoLocal(new Date());

  let corpo;
  if (vendoSuspensa && suspensao) {
    corpo = (
      <div className="grid gap-3">
        <div className="grid gap-1 text-[14px] [overflow-wrap:anywhere]">
          <p>
            Suspensa por <b className="font-semibold">{SUSPENSION_REASON_LABEL[suspensao.reason] || 'outro motivo'}</b> até{' '}
            <b className="font-semibold tabular-nums">{dataCurta(suspensao.reviewAt)}</b>
            {suspensao.setByName ? ` · por ${suspensao.setByName}` : ''}
          </p>
          {suspensao.note && <p className="text-sv-tinta-2">{suspensao.note}</p>}
          <p className="text-[13px] text-sv-tinta-2">Na data da revisão ela volta sozinha para "sem próxima ação".</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            data-foco-inicial
            className={acaoPrincipal}
            aria-disabled={ocupado}
            onClick={() => void executar(() => editor.suspender(null), 'Não foi possível retomar.')}
          >
            {salvando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
            Retomar agora
          </button>
          <button type="button" className={acao} aria-disabled={ocupado} onClick={() => irPara('acao', true)}>
            <PausaIcon size={16} />
            Mudar motivo ou data
          </button>
        </div>
      </div>
    );
  } else if (suspendendo) {
    corpo = (
      <div className="grid gap-3">
        <fieldset className="grid gap-1.5">
          <legend className={`${rotuloDoCampo} mb-1.5`}>Por que a OS fica parada? Escolha um</legend>
          <div className="flex flex-wrap gap-1.5">
            {Object.values(SUSPENSION_REASON).map((valor, i) => (
              <label
                key={valor}
                className={`${escolha} cursor-pointer has-checked:bg-sv-amarelo has-checked:text-sv-sobre-amarelo has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sv-azul`}
              >
                <input
                  type="radio"
                  name="motivo-da-suspensao"
                  value={valor}
                  checked={motivo === valor}
                  onChange={() => setMotivo(valor)}
                  // Nada marcado: o Tab entra no primeiro, e as setas escolhem.
                  data-foco-da-tela={(motivo ? motivo === valor : i === 0) || undefined}
                  className="sr-only"
                />
                {SUSPENSION_REASON_LABEL[valor]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="grid gap-1">
          <span className={rotuloDoCampo}>Detalhe {motivo === SUSPENSION_REASON.OTHER ? '(obrigatório com "Outro")' : '(opcional)'}</span>
          <input
            type="text"
            value={detalhe}
            onChange={event => setDetalhe(event.target.value)}
            maxLength={140}
            autoComplete="off"
            placeholder="Ex.: aguardando a reforma do bloco B terminar"
            className={campo}
          />
        </label>
        <div className="grid gap-1.5">
          <span className={rotuloDoCampo} id="rever-em">
            Rever em
          </span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-labelledby="rever-em">
            {[7, 15, 30].map(dias => {
              const data = paraCampoLocal(emDias(agora, dias, 9));
              return (
                <button key={dias} type="button" className={escolha} aria-pressed={voltaEm === data} onClick={() => setVoltaEm(data)}>
                  {dias} dias
                </button>
              );
            })}
            <input
              type="datetime-local"
              value={voltaEm}
              min={minimo}
              onChange={event => setVoltaEm(event.target.value)}
              aria-label="Data e hora da revisão"
              className={`${campo} h-8 w-auto tabular-nums`}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={acaoPrincipal} aria-disabled={ocupado} onClick={suspender}>
            {salvando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <PausaIcon size={16} />}
            Suspender
          </button>
          <button type="button" className={acao} aria-disabled={ocupado} onClick={() => irPara('acao')}>
            Voltar
          </button>
        </div>
      </div>
    );
  } else {
    corpo = (
      <div className="grid gap-3">
        <label className="grid gap-1">
          <span className={rotuloDoCampo}>O que vai acontecer</span>
          <input
            type="text"
            data-foco-inicial
            data-foco-da-tela
            value={oQue}
            onChange={event => setOQue(event.target.value)}
            autoComplete="off"
            placeholder="Ex.: cobrar a proposta do eletricista"
            className={campo}
          />
        </label>
        <div className="grid gap-1.5">
          <span className={rotuloDoCampo} id="quando-anda">
            Quando
          </span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-labelledby="quando-anda">
            {atalhos.map(([rotulo, data]) => (
              <button
                key={rotulo}
                type="button"
                className={escolha}
                aria-pressed={quando === paraCampoLocal(data)}
                onClick={() => setQuando(paraCampoLocal(data))}
              >
                {rotulo}
              </button>
            ))}
            <input
              type="datetime-local"
              value={quando}
              min={minimo}
              onChange={event => setQuando(event.target.value)}
              aria-label="Data e hora da próxima ação"
              className={`${campo} h-8 w-auto tabular-nums`}
            />
          </div>
        </div>
        {/* Marcar como visita é o que faz a OS cair em "Aguardando a sede" quando o
            horário passa, em vez de continuar cobrando quem não pode responder. */}
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={ehVisita}
              disabled={Boolean(acaoAtual?.commitmentId)}
              onChange={event => setEhVisita(event.target.checked)}
              className="h-[18px] w-[18px]"
            />
            É uma visita de fornecedor
          </label>
          {ehVisita && !acaoAtual?.commitmentId && (
            <input
              type="text"
              value={fornecedor}
              onChange={event => setFornecedor(event.target.value)}
              aria-label="Quem prometeu vir"
              placeholder="quem prometeu vir"
              className={`${campo} h-8 w-auto flex-1`}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={acaoPrincipal} aria-disabled={ocupado} onClick={salvarAcao}>
            {salvando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
            Salvar
          </button>
          <button type="button" className={acao} aria-disabled={ocupado} onClick={() => irPara('suspender')}>
            <PausaIcon size={16} />
            Suspender…
          </button>
          {acaoAtual && (
            <button
              type="button"
              className={`${linkBotao} ml-auto text-[13px]`}
              aria-disabled={ocupado}
              onClick={() => void executar(() => editor.salvar(null), 'Não foi possível remover.')}
            >
              Remover a próxima ação
            </button>
          )}
        </div>
        <p className="-mt-1 text-[13px] text-sv-tinta-2">Enter salva</p>
      </div>
    );
  }

  return (
    <Dialogo
      titulo="Quando anda"
      subtitulo={`${ticket.id} · ${repairMojibake(ticket.subject || 'sem assunto')}`}
      onFechar={onFechar}
      ocupado={salvando}
      onEnter={vendoSuspensa ? undefined : suspendendo ? suspender : salvarAcao}
      focoDeVolta={focoDeVolta}
    >
      <div ref={corpoRef}>{corpo}</div>
      {/* Sempre montada: região viva que nasce junto com o texto não é lida. */}
      <div role="alert">
        {erro ? (
          <p className="mt-3 flex items-start gap-1.5 text-[14px] text-sv-tinta [overflow-wrap:anywhere]">
            <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
            {erro}
          </p>
        ) : null}
      </div>
    </Dialogo>
  );
}
