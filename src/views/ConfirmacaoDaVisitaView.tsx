import { useCallback, useEffect, useState } from 'react';
import { AtualizarIcon, AvisoIcon, CalendarioIcon, CarregandoIcon, OkCirculoIcon, OkIcon } from '../components/icons/src';
import { Aviso, EstadoCarregando, PaginaPublica } from '../components/sv/PaginaPublica';
import { foco } from '../components/sv/estilos';

/**
 * A PÁGINA QUE O COORDENADOR DA SEDE ABRE — sem login, sem menu, sem sistema.
 *
 * Ela é a segunda metade de uma trava de segurança: o botão do e-mail NÃO grava,
 * porque filtro de segurança de e-mail corporativo abre links sozinho para checar
 * se são seguros — e um link que grava registraria faltas que ninguém informou.
 * O e-mail traz até aqui; o registro acontece no toque desta página.
 *
 * Por isso ela carrega em GET (que não escreve) e só grava no POST do botão.
 */

type Ordem = { id: string; assunto: string };

type Pergunta = {
  sede: string | null;
  fornecedor: string | null;
  marcadoPara: string | null;
  ordens: Ordem[];
  convidado: { nome: string | null; email: string | null };
  estado: string;
  jaRespondido: boolean;
  respondidoPor: string | null;
  respondidoEm: string | null;
  podeDesfazer: boolean;
};

const ESCOLHAS = [
  { id: 'chegou', rotulo: 'Sim, chegou', ajuda: 'a equipe está aqui ou já veio', tom: 'ok' },
  { id: 'nao-apareceu', rotulo: 'Não apareceu', ajuda: 'a manutenção é avisada na hora', tom: 'ruim' },
  { id: 'resolvido-pela-sede', rotulo: 'Já foi resolvido pela sede', ajuda: 'não precisa mais da visita', tom: 'neutro' },
] as const;

function horaLegivel(iso: string | null) {
  if (!iso) return null;
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return null;
  return data.toLocaleString('pt-BR', {
    timeZone: 'America/Fortaleza',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ConfirmacaoDaVisitaView({ token }: { token: string }) {
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [registrado, setRegistrado] = useState(false);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const resposta = await fetch(`/api/tickets?route=confirm-visit&token=${encodeURIComponent(token)}`);
        const dados = await resposta.json();
        if (!ativo) return;
        if (!resposta.ok) setErro(dados?.error || 'Não foi possível abrir esta confirmação.');
        else setPergunta(dados.pergunta);
      } catch {
        if (ativo) setErro('Não foi possível abrir esta confirmação. Verifique a conexão.');
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [token]);

  const registrar = useCallback(
    async (escolha: string) => {
      setEnviando(escolha);
      setErro(null);
      try {
        const resposta = await fetch('/api/tickets?route=confirm-visit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, escolha }),
        });
        const dados = await resposta.json();
        if (dados?.pergunta) setPergunta(dados.pergunta);
        // Só declara sucesso com o servidor confirmando: a tela nunca diz
        // "registrado" por conta própria.
        if (resposta.ok) setRegistrado(true);
        else setErro(dados?.error || 'Não foi possível registrar.');
      } catch {
        setErro('Não foi possível registrar. Verifique a conexão e tente de novo.');
      } finally {
        setEnviando(null);
      }
    },
    [token]
  );

  return (
    <PaginaPublica>
      {carregando && <EstadoCarregando titulo="Abrindo a confirmação…" />}

      {!carregando && erro && !pergunta && (
        <>
          <h1 className="text-[28px] font-semibold leading-tight">Confirmação de visita</h1>
          <Aviso tom="erro" titulo="Não deu para abrir" className="mt-6">
            {erro}
          </Aviso>
        </>
      )}

      {pergunta && (
        <>
          {registrado || pergunta.jaRespondido ? (
            <Registrado pergunta={pergunta} aoDesfazer={() => registrar('apareceu-depois')} enviando={enviando} />
          ) : (
            <>
              <h1 className="text-[28px] font-semibold leading-tight">
                {pergunta.fornecedor ? `${pergunta.fornecedor} chegou` : 'A visita aconteceu'}
                {pergunta.sede ? ` na ${pergunta.sede}` : ''}?
              </h1>
              <p className="mt-2 flex items-start gap-2 text-[16px] text-sv-tinta-2 tabular-nums">
                <CalendarioIcon size={18} className="mt-0.5 shrink-0" />
                <span>
                  Marcado para {horaLegivel(pergunta.marcadoPara) || 'hoje'}
                  {pergunta.ordens.length > 0 && ` · ${pergunta.ordens.map(o => o.id).join(', ')}`}
                </span>
              </p>
              {pergunta.ordens.length > 0 && (
                <ul className="mt-4 divide-y divide-sv-regua border-y border-sv-regua">
                  {pergunta.ordens.map(ordem => (
                    <li key={ordem.id} className="flex gap-3 py-2 text-[15px]">
                      <span className="shrink-0 font-semibold tabular-nums">{ordem.id}</span>
                      <span className="min-w-0 break-words">{ordem.assunto}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-6 space-y-3">
                {ESCOLHAS.map(escolha => {
                  const Icone = escolha.tom === 'ok' ? OkCirculoIcon : escolha.tom === 'ruim' ? AvisoIcon : OkIcon;
                  const cor = escolha.tom === 'ok' ? 'text-sv-verde' : escolha.tom === 'ruim' ? 'text-sv-vermelho' : 'text-sv-tinta-2';
                  return (
                    <button
                      key={escolha.id}
                      type="button"
                      disabled={Boolean(enviando)}
                      onClick={() => registrar(escolha.id)}
                      className={escolhaClasse}
                    >
                      {enviando === escolha.id ? (
                        <CarregandoIcon size={24} className="shrink-0 animate-spin text-sv-tinta-2" />
                      ) : (
                        <Icone size={24} className={`shrink-0 ${cor}`} />
                      )}
                      <span className="min-w-0">
                        <span className="block text-[17px] font-semibold text-sv-tinta">
                          {enviando === escolha.id ? 'Registrando…' : escolha.rotulo}
                        </span>
                        <span className="block text-[15px] text-sv-tinta-2">{escolha.ajuda}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {erro && <Aviso tom="erro" titulo={erro} className="mt-4" />}
            </>
          )}

          {pergunta.convidado.nome && (
            <p className="mt-8 border-t border-sv-regua pt-4 text-[14px] text-sv-tinta-2">
              Você é {pergunta.convidado.nome}. Se não for você, ignore este e-mail.
            </p>
          )}
        </>
      )}
    </PaginaPublica>
  );
}

/** A escolha é uma placa inteira de toque: rótulo e ajuda, ícone na cor do estado. */
const escolhaClasse = `flex min-h-16 w-full items-center gap-3 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-4 py-3 text-left hover:bg-sv-chao active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-sv-placa ${foco}`;

function Registrado({
  pergunta,
  aoDesfazer,
  enviando,
}: {
  pergunta: Pergunta;
  aoDesfazer: () => void;
  enviando: string | null;
}) {
  const faltou = pergunta.estado === 'faltou';
  return (
    <>
      <div className="flex items-start gap-3">
        <OkCirculoIcon size={30} className="mt-0.5 shrink-0 text-sv-verde" />
        <h1 className="text-[28px] font-semibold leading-tight">Registrado, obrigado.</h1>
      </div>
      <p role="status" className="mt-2 text-[16px] text-sv-tinta-2">
        {faltou
          ? 'A manutenção vai ser avisada e cobrar o fornecedor.'
          : 'A manutenção já está vendo.'}
      </p>

      {pergunta.podeDesfazer && (
        <button
          type="button"
          disabled={Boolean(enviando)}
          onClick={aoDesfazer}
          className={`${escolhaClasse} mt-6`}
        >
          {enviando ? (
            <CarregandoIcon size={24} className="shrink-0 animate-spin text-sv-tinta-2" />
          ) : (
            <AtualizarIcon size={24} className="shrink-0 text-sv-tinta-2" />
          )}
          <span className="min-w-0">
            <span className="block text-[17px] font-semibold text-sv-tinta">
              {enviando ? 'Corrigindo…' : 'Apareceu depois'}
            </span>
            <span className="block text-[15px] text-sv-tinta-2">corrige o registro</span>
          </span>
        </button>
      )}

      <p className="mt-5 text-[14px] text-sv-tinta-2 tabular-nums">
        {[pergunta.sede, horaLegivel(pergunta.respondidoEm), pergunta.respondidoPor && `registrado por ${pergunta.respondidoPor}`]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </>
  );
}
