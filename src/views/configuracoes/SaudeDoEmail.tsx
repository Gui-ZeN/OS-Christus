import { useEffect, useId, useState } from 'react';
import { AtualizarIcon, CarregandoIcon, EmailIcon, EmailSoltoIcon } from '../../components/icons/src';
import { acao, acaoPrincipal } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { getAuthenticatedActorHeaders } from '../../services/actorHeaders';
import { formatDateTimeSafe } from '../../utils/date';
import { explicaErroTecnico, mensagemDeErro } from '../../utils/errorMessage';
import { repairMojibake } from '../../utils/text';
import { bloco, tituloDeBloco } from './estilos';
import { Recado } from './Recado';

type Saude = {
  ok: boolean;
  windowHours: number;
  summary: { total: number; success: number; errors: number; outbound: number; inbound: number; sync: number };
  outbox: { pending: number; processing: number; failed: number; 'dead-letter': number };
  droppedInbound?: Array<{ id: string; createdAt: string | { _seconds?: number }; fromEmail: string | null; subject: string }>;
  recentErrors: Array<{
    id: string;
    createdAt: string | { _seconds?: number };
    provider: string | null;
    type: string | null;
    ticketId: string | null;
    error: string;
  }>;
};

/**
 * A SAÚDE DO E-MAIL (veio do `EmailHealthView` na F3.8, para a aba Integrações; a rota
 * antiga `email-health` abre a aba). Mesmos pedidos, mesmos números, mesmas ações. Só
 * Admin: reprocessar reescreve sede, thread e histórico de várias OS em 30 dias (o
 * servidor também recusa a quem não é Admin).
 */
export function SaudeDoEmail() {
  const { refreshTickets } = useApp();
  const [carregando, setCarregando] = useState(true);
  const [sincronizando, setSincronizando] = useState(false);
  const [reprocessando, setReprocessando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [dados, setDados] = useState<Saude | null>(null);
  const id = useId();
  const ocupado = carregando || sincronizando || reprocessando;

  const carregar = async () => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch('/api/mail?route=health', { headers: await getAuthenticatedActorHeaders() });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Falha ao carregar saúde de e-mail.');
      setDados(json);
    } catch (e) {
      setErro(mensagemDeErro(e, 'Falha inesperada.'));
    } finally {
      setCarregando(false);
    }
  };

  const sincronizar = async () => {
    setSincronizando(true);
    setMensagem(null);
    setErro(null);
    try {
      const res = await fetch('/api/mail?route=gmail-sync', { method: 'POST', headers: await getAuthenticatedActorHeaders() });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Falha ao sincronizar e-mails.');
      const n = Number(json.processed || 0);
      setMensagem(`${n} ${n === 1 ? 'mensagem processada' : 'mensagens processadas'} agora.`);
      await refreshTickets();
      await carregar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Falha inesperada ao sincronizar e-mails.'));
    } finally {
      setSincronizando(false);
    }
  };

  const reprocessar = async () => {
    setReprocessando(true);
    setMensagem(null);
    setErro(null);
    try {
      const res = await fetch('/api/mail?route=reprocess-inbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await getAuthenticatedActorHeaders()) },
        body: JSON.stringify({ days: 30 }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Falha ao reprocessar inbound.');
      const recuperados = Number(json?.result?.historyRecovered || 0);
      const processados = Number(json?.result?.processed || 0);
      setMensagem(`Reprocessamento concluído (30 dias): ${processados} entrada(s), ${recuperados} histórico(s) recuperado(s).`);
      await refreshTickets();
      await carregar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Falha inesperada ao reprocessar inbound.'));
    } finally {
      setReprocessando(false);
    }
  };

  useEffect(() => {
    void carregar();
  }, []);

  const numero = (v: number | undefined) => (carregando && !dados ? '…' : (v ?? 0));
  const contagens: Array<[string, Array<[string, number | undefined]>]> = [
    [
      `Últimas ${dados?.windowHours ?? 24} horas`,
      [
        ['Total', dados?.summary.total],
        ['Sucesso', dados?.summary.success],
        ['Erros', dados?.summary.errors],
        ['Saída', dados?.summary.outbound],
        ['Entrada', dados?.summary.inbound],
        ['Sincronização', dados?.summary.sync],
      ],
    ],
    [
      'Fila de envio',
      [
        ['Pendente', dados?.outbox.pending],
        ['Em processamento', dados?.outbox.processing],
        ['Falhas com nova tentativa', dados?.outbox.failed],
        ['Intervenção necessária', dados?.outbox['dead-letter']],
      ],
    ],
  ];

  return (
    <section aria-labelledby={id} className={bloco}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id={id} className={tituloDeBloco}>
            Saúde do e-mail
          </h2>
          <p className="mt-1.5 text-[13.5px] text-sv-tinta-2">Entregas, entrada, sincronização e falhas recentes.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={acao} disabled={ocupado} onClick={() => void carregar()}>
            {carregando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <AtualizarIcon size={16} />}
            Atualizar
          </button>
          <button type="button" className={acaoPrincipal} disabled={ocupado} onClick={() => void sincronizar()}>
            {sincronizando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <EmailIcon size={16} />}
            Sincronizar e-mails
          </button>
          <button type="button" className={acao} disabled={ocupado} onClick={() => void reprocessar()}>
            {reprocessando && <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />}
            Reprocessar 30 dias
          </button>
        </div>
      </div>

      <div aria-live="polite" className="grid gap-2">
        {erro && <Recado tom="erro">{erro}</Recado>}
        {mensagem && <Recado tom="ok">{mensagem}</Recado>}
      </div>

      {contagens.map(([titulo, itens]) => (
        <div key={titulo} className="grid gap-1">
          <h3 className="text-[13px] font-semibold text-sv-tinta-2">{titulo}</h3>
          <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1.5">
            {itens.map(([rotulo, valor]) => (
              <div key={rotulo} className="flex flex-row-reverse items-baseline justify-end gap-1.5">
                <dt className="text-[13px] text-sv-tinta-2">{rotulo.toLowerCase()}</dt>
                <dd className="m-0 font-placa text-[22px] font-bold leading-none tabular-nums">{numero(valor)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}

      {/* E-mail que entrou e não virou nada: fica ANTES das falhas. Uma falha de envio o
          sistema tenta de novo; isto ninguém tenta, e quem escreveu acha que avisou. */}
      {(dados?.droppedInbound?.length || 0) > 0 && (
        <div className="grid gap-1.5">
          <h3 className="flex items-center gap-2 text-[14px] font-semibold">
            <EmailSoltoIcon size={16} />
            Entraram e não viraram OS
          </h3>
          <p className="text-[13px] text-sv-tinta-2">
            O assunto não tem [SEDE] e a mensagem não casou com nenhuma OS. Ninguém foi respondido: quem escreveu acha que avisou.
          </p>
          <ul className="m-0 grid list-none border-t border-sv-regua p-0">
            {dados!.droppedInbound!.map(item => (
              <li key={item.id} className="grid gap-0.5 border-b border-sv-regua py-1.5">
                <span className="text-[12.5px] text-sv-tinta-2 tabular-nums">
                  {formatDateTimeSafe(item.createdAt)} · {item.fromEmail || 'remetente desconhecido'}
                </span>
                <span className="[overflow-wrap:anywhere]">{repairMojibake(item.subject) || '(sem assunto)'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-1.5">
        <h3 className="text-[14px] font-semibold">Últimas falhas</h3>
        {(dados?.recentErrors.length || 0) === 0 ? (
          <p className="text-[13.5px] text-sv-tinta-2">{carregando && !dados ? 'Carregando…' : 'Nenhuma falha recente.'}</p>
        ) : (
          <ul className="m-0 grid list-none border-t border-sv-regua p-0">
            {dados!.recentErrors.map(item => (
              <li key={item.id} className="grid gap-0.5 border-b border-sv-regua py-1.5">
                <span className="text-[12.5px] text-sv-tinta-2 tabular-nums">
                  {formatDateTimeSafe(item.createdAt)} · provedor {item.provider || '—'} · tipo {item.type || '—'} · OS {item.ticketId || '—'}
                </span>
                {/* A explicação em português primeiro; o texto original embaixo, para procurar a causa lá fora. */}
                {explicaErroTecnico(item.error) && <span>{explicaErroTecnico(item.error)}</span>}
                <span className="font-mono text-[12px] text-sv-vermelho [overflow-wrap:anywhere]">{item.error}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
