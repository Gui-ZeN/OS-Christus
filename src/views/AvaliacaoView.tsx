import React, { useEffect, useState } from 'react';
import { OkCirculoIcon } from '../components/icons/src';
import { Aviso, EstadoCarregando, PaginaPublica } from '../components/sv/PaginaPublica';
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
    <PaginaPublica>
      <h1 className="text-[28px] font-semibold leading-tight">Avaliação do serviço</h1>

      {carregando && <EstadoCarregando titulo="Abrindo a avaliação…" />}

      {!carregando && erro && !dados && (
        <Aviso tom="erro" titulo="Não deu para abrir" className="mt-6">
          {erro}
        </Aviso>
      )}

      {dados && (
        <section aria-labelledby="titulo-avaliacao" className="mt-5">
          {/* A OS em placa: só número, sede e assunto. Nada de histórico ou solicitante. */}
          <div className="rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-4 py-3">
            <h2 id="titulo-avaliacao" className="text-[19px] font-semibold leading-snug">
              {dados.subject || 'Ordem de serviço'}
            </h2>
            <p className="mt-0.5 text-[14px] text-sv-tinta-2 tabular-nums">
              {dados.id}
              {dados.sede ? ` · ${dados.sede}` : ''}
            </p>
          </div>

          {enviada ? (
            <Aviso tom="sucesso" titulo="Obrigado! Sua avaliação foi registrada e já chegou à equipe." className="mt-6" />
          ) : dados.avaliada ? (
            <p className="mt-6 flex items-start gap-2 text-[16px]">
              <OkCirculoIcon size={20} className="mt-0.5 shrink-0 text-sv-verde" />
              Este serviço já foi avaliado. Obrigado.
            </p>
          ) : !dados.podeAvaliar ? (
            <p className="mt-6 text-[16px] text-sv-tinta-2">
              {/* Reaberta, a OS perde o link (vira "não encontrado"); com o link vivo e
                  não encerrada, só sobra Cancelada. */}
              {dados.encerrada ? 'Este serviço não pode ser avaliado.' : 'Esta OS foi cancelada e não pode ser avaliada.'}
            </p>
          ) : (
            <>
              <p className="mt-5 text-[16px] text-sv-tinta-2">O serviço foi concluído. Conte como foi, leva menos de um minuto.</p>
              <FormularioDeAvaliacao aoEnviar={enviar} />
            </>
          )}
        </section>
      )}
    </PaginaPublica>
  );
}
