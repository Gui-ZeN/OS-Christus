import { useCallback, useEffect, useState } from 'react';
import { AtualizarIcon, CarregandoIcon, RelogioIcon } from '../components/icons/src';
import { Aviso, EstadoCarregando, PaginaPublica } from '../components/sv/PaginaPublica';
import { Placa } from '../components/sv/Placa';
import { botaoApoio, foco } from '../components/sv/estilos';

/**
 * A REVISÃO SEMANAL — a página do fechamento assistido.
 *
 * O e-mail diz "estas 7 OS não têm atividade há 30 dias" e traz até aqui. Encerrar
 * é a ação mais destrutiva do sistema, então nada acontece ao abrir: o e-mail não
 * encerra, a página não encerra sozinha, e cada linha só muda no toque.
 *
 * Tudo numa página só, e não uma por OS: a gestora resolve as sete de uma sentada.
 */

type Ordem = {
  id: string;
  assunto: string;
  sede: string;
  status: string;
  dias: number | null;
  encerradaAqui: boolean;
  podeDesfazer: boolean;
  adiadaAte: string | null;
};

const RESPOSTAS = [
  { id: 'encerrar', rotulo: 'Encerrar', ajuda: 'já foi resolvida' },
  { id: 'ainda-pendente', rotulo: 'Ainda pendente', ajuda: 'continua em aberto' },
  { id: 'ver-depois', rotulo: 'Ver depois', ajuda: 'some por 30 dias' },
] as const;

export default function RevisaoSemanalView({ token }: { token: string }) {
  const [ordens, setOrdens] = useState<Ordem[]>([]);
  const [gestora, setGestora] = useState<{ nome: string | null } | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const r = await fetch(`/api/tickets?route=revisao-pagina&token=${encodeURIComponent(token)}`);
        const d = await r.json();
        if (!ativo) return;
        if (!r.ok) setErro(d?.error || 'Não foi possível abrir esta revisão.');
        else {
          setOrdens(d.ordens || []);
          setGestora(d.gestora || null);
        }
      } catch {
        if (ativo) setErro('Não foi possível abrir esta revisão. Verifique a conexão.');
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [token]);

  const responder = useCallback(
    async (ticketId: string, resposta: string) => {
      setEnviando(`${ticketId}:${resposta}`);
      setErro(null);
      try {
        const r = await fetch('/api/tickets?route=revisao-pagina', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, ticketId, resposta }),
        });
        const d = await r.json();
        // Só muda a tela com o servidor confirmando — nunca por conta própria.
        if (r.ok) setOrdens(d.ordens || []);
        else setErro(d?.error || 'Não foi possível registrar.');
      } catch {
        setErro('Não foi possível registrar. Verifique a conexão e tente de novo.');
      } finally {
        setEnviando(null);
      }
    },
    [token]
  );

  const pendentes = ordens.filter(o => !o.encerradaAqui && !o.adiadaAte);

  return (
    <PaginaPublica largura="media">
      {carregando && <EstadoCarregando titulo="Abrindo a revisão…" />}

      {!carregando && erro && ordens.length === 0 && (
        <>
          <h1 className="text-[28px] font-semibold leading-tight">Revisão semanal</h1>
          <Aviso tom="erro" titulo="Não deu para abrir" className="mt-6">
            {erro}
          </Aviso>
        </>
      )}

      {ordens.length > 0 && (
        <>
          <h1 className="text-[28px] font-semibold leading-tight tabular-nums">
            {pendentes.length > 0
              ? `${pendentes.length} ${pendentes.length === 1 ? 'OS parada' : 'OS paradas'} há mais de 30 dias`
              : 'Tudo revisado. Obrigado.'}
          </h1>
          <p className="mt-1.5 text-[16px] text-sv-tinta-2">
            {gestora?.nome ? `${gestora.nome}, n` : 'N'}ada é encerrado sem você dizer.
          </p>

          <ul className="mt-6 divide-y divide-sv-regua border-y border-sv-regua">
            {ordens.map(ordem => (
              <li key={ordem.id} className="py-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="text-[17px] font-semibold tabular-nums">{ordem.id}</span>
                  {ordem.sede && <span className="text-[15px] text-sv-tinta-2">{ordem.sede}</span>}
                  {/* Amarelo é "sem andamento" na Sinalização: é exatamente o que a OS é aqui. */}
                  {ordem.dias !== null && !ordem.encerradaAqui && (
                    <Placa tom="amarelo" className="tabular-nums">parada há {ordem.dias} dias</Placa>
                  )}
                  {ordem.encerradaAqui && <Placa tom="verde">Encerrada</Placa>}
                </div>
                <p className="mt-1 text-[16px]">{ordem.assunto}</p>

                {ordem.encerradaAqui ? (
                  ordem.podeDesfazer && (
                    <button
                      type="button"
                      disabled={Boolean(enviando)}
                      onClick={() => responder(ordem.id, 'desfazer')}
                      className={`${botaoApoio} mt-3`}
                    >
                      {enviando === `${ordem.id}:desfazer` ? (
                        <>
                          <CarregandoIcon size={18} className="animate-spin" /> Reabrindo…
                        </>
                      ) : (
                        <>
                          <AtualizarIcon size={18} /> Desfazer
                        </>
                      )}
                    </button>
                  )
                ) : ordem.adiadaAte ? (
                  <p className="mt-3 flex items-center gap-2 text-[15px] text-sv-tinta-2">
                    <RelogioIcon size={18} className="shrink-0" /> Volta a aparecer daqui a 30 dias.
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {RESPOSTAS.map(resposta => (
                      <button
                        key={resposta.id}
                        type="button"
                        disabled={Boolean(enviando)}
                        onClick={() => responder(ordem.id, resposta.id)}
                        className={`flex min-h-11 items-baseline justify-between gap-2 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-3 py-2 text-left hover:bg-sv-chao active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-sv-placa sm:flex-col sm:items-start sm:justify-start sm:gap-0 ${foco}`}
                      >
                        <span className="text-[15px] font-semibold text-sv-tinta">
                          {enviando === `${ordem.id}:${resposta.id}` ? 'Registrando…' : resposta.rotulo}
                        </span>
                        <span className="text-[14px] text-sv-tinta-2">{resposta.ajuda}</span>
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {erro && <Aviso tom="erro" titulo={erro} className="mt-4" />}
        </>
      )}
    </PaginaPublica>
  );
}
