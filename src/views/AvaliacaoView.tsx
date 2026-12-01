import React, { useEffect, useState } from 'react';
import { CheckCircle } from 'lucide-react';
import { buscarAvaliacaoPeloLink, enviarAvaliacaoPeloLink, type AvaliacaoPeloLink } from '../services/ticketsApi';
import { FormularioDeAvaliacao, type AvaliacaoEnviada } from './avaliacao/FormularioDeAvaliacao';

/**
 * A PÁGINA DO LINK DE AVALIAÇÃO — sem login, sem menu, sem a OS (01/12/2026).
 *
 * O e-mail de encerramento vai para a lista que quem encerrou escolheu, e ela pode não
 * ser o solicitante. Por isso esta página mostra só número e assunto da OS: nada de
 * histórico, mensagens, anexos ou solicitante. Carrega em GET, que não grava — filtro
 * de e-mail corporativo abre links sozinho —; a avaliação só é gravada no botão.
 */
export default function AvaliacaoView({ token }: { token: string }) {
  const [dados, setDados] = useState<AvaliacaoPeloLink | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [enviada, setEnviada] = useState(false);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const resposta = await buscarAvaliacaoPeloLink(token);
        if (ativo) setDados(resposta);
      } catch (e) {
        if (ativo) setErro(e instanceof Error ? e.message : 'Não foi possível abrir a avaliação.');
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [token]);

  const enviar = async (avaliacao: AvaliacaoEnviada) => {
    try {
      await enviarAvaliacaoPeloLink(token, avaliacao);
      setEnviada(true);
    } catch (e) {
      // 409 = outra pessoa (ou outra aba) avaliou antes: mostra o estado que vale.
      if ((e as { status?: number })?.status === 409) {
        try {
          setDados(await buscarAvaliacaoPeloLink(token));
          return;
        } catch {
          // cai no erro abaixo
        }
      }
      throw e;
    }
  };

  return (
    <div className="min-h-screen bg-roman-bg px-4 py-10">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-6 flex items-center gap-3">
          <span className="inline-flex rounded-xl bg-roman-sidebar p-2">
            <img src="/serv3-selo.svg" alt="Serv3" className="h-7 w-7" />
          </span>
          <span className="font-serif text-lg text-roman-text-main">Avaliação do serviço</span>
        </div>

        {carregando && <p className="text-roman-text-sub">Abrindo a avaliação…</p>}

        {!carregando && erro && !dados && (
          <div className="rounded-xl border border-roman-border bg-roman-surface p-5">
            <h1 className="text-lg font-medium text-roman-text-main">Não deu para abrir</h1>
            <p className="mt-2 text-sm text-roman-text-sub">{erro}</p>
          </div>
        )}

        {dados && (
          <section aria-labelledby="titulo-avaliacao" className="rounded-xl border border-roman-border bg-roman-surface p-5">
            <div className="text-xs text-roman-text-sub">
              {dados.id}
              {dados.sede ? ` · ${dados.sede}` : ''}
            </div>
            <h1 id="titulo-avaliacao" className="mt-1 text-xl font-serif text-roman-text-main">
              {dados.subject || 'Ordem de serviço'}
            </h1>

            {enviada ? (
              <div className="mt-4 flex items-start gap-2 text-sm text-roman-text-main">
                <CheckCircle size={18} className="mt-0.5 shrink-0 text-roman-success" />
                <p>Obrigado! Sua avaliação foi registrada e já chegou à equipe.</p>
              </div>
            ) : dados.avaliada ? (
              <p className="mt-4 text-sm text-roman-text-sub">Este serviço já foi avaliado. Obrigado.</p>
            ) : !dados.podeAvaliar ? (
              <p className="mt-4 text-sm text-roman-text-sub">
                {/* Reaberta, a OS perde o link (vira "não encontrado"); com o link vivo e
                    não encerrada, só sobra Cancelada. */}
                {dados.encerrada ? 'Este serviço não pode ser avaliado.' : 'Esta OS foi cancelada e não pode ser avaliada.'}
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm text-roman-text-sub">O serviço foi concluído. Conte como foi — leva menos de um minuto.</p>
                <FormularioDeAvaliacao aoEnviar={enviar} />
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
