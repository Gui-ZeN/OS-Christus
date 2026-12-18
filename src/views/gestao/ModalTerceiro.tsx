import { useState } from 'react';
import { AlertaCirculoIcon, AtualizarIcon, CarregandoIcon, OkIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPrincipal, linkBotao } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { equipeExterna, type CatalogoDaOs } from '../../hooks/propriedadesDaOs';
import { useCadastrosDaOs, usePropriedadesDaOs } from '../../hooks/usePropriedadesDaOs';
import type { DirectoryVendor } from '../../services/directoryApi';
import type { Ticket } from '../../types';
import { repairMojibake } from '../../utils/text';
import { EscolhaDeTerceiros } from './EscolhaDeTerceiros';
import { alternarTerceiroNaOs, equipeDeTerceiros, ligadosForaDaEscolha } from './terceiroDaOs';

/**
 * "TERCEIRO" NA GESTÃO (18/12/2026): pôr ou tirar o terceiro da OS sem passar pelo Editar OS,
 * onde a lista só aparecia depois de trocar a equipe para "Terceiro" e ninguém achava.
 *
 * A gravação é a do Editar OS (`usePropriedadesDaOs`): o mesmo PATCH, só com o que a pessoa
 * mexeu, travado sem o diretório, e a mesma entrada no histórico. Cadastrar terceiro novo
 * continua lá. ⚠️ "Terceiro" não é "responsável": responsável é quem da equipe acompanha a OS.
 */

/** Este modal não mexe na classificação: não lê o catálogo, e o plano não o consulta. */
const SEM_CATALOGO: CatalogoDaOs = { macroServices: [], servicos: [] };

interface Props {
  onFechar: () => void;
  onSalvo: (id: string) => void;
  focoDeVolta?: () => HTMLElement | null;
}

export function ModalTerceiro({ ticketId, ...resto }: Props & { ticketId: string }) {
  const { tickets } = useApp();
  const ticket = tickets.find(item => item.id === ticketId);
  if (!ticket) return null;
  return <TerceiroDaOs ticket={ticket} {...resto} />;
}

function TerceiroDaOs({ ticket, onFechar, onSalvo, focoDeVolta }: Props & { ticket: Ticket }) {
  const cadastros = useCadastrosDaOs({ soDiretorio: true });
  const { diretorio, estadoDoDiretorio } = cadastros;
  const propriedades = usePropriedadesDaOs(ticket, diretorio, SEM_CATALOGO);
  const { rascunho, mudar, salvando } = propriedades;
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  // A equipe e o e-mail com que o modal abriu: é para onde volta quem desiste do terceiro.
  const [antes] = useState(() => ({ equipe: rascunho.equipe, emailDigitado: rascunho.emailDigitado }));

  const carregando = estadoDoDiretorio === 'carregando';
  const trocaAEquipe = diretorio.carregado && !equipeExterna(antes.equipe, diretorio.equipes);
  const semEquipeDeTerceiros = trocaAEquipe && !equipeDeTerceiros(diretorio.equipes);
  const continuam = diretorio.carregado ? ligadosForaDaEscolha(ticket, diretorio.todos, diretorio.ativos) : [];

  const alternar = (terceiro: DirectoryVendor) => {
    setErro(semEquipeDeTerceiros ? 'Não há equipe de terceiros ativa no cadastro: esta OS não pode receber um terceiro.' : '');
    mudar(r => alternarTerceiroNaOs(r, terceiro, { equipes: diretorio.equipes, antes }));
  };

  const salvar = async () => {
    if (salvando) return;
    if (carregando) return setErro('Espere os terceiros carregarem para salvar.');
    setErro('');
    const resultado = await propriedades.salvar();
    if (resultado.ok === false) {
      // Vazio = já havia um salvamento no ar (duplo clique): a frase é a dele.
      if (resultado.motivo) setErro(resultado.motivo);
      return;
    }
    onSalvo(ticket.id);
    onFechar();
  };

  return (
    <Dialogo
      titulo="Terceiro da OS"
      subtitulo={`${ticket.id} · ${repairMojibake(ticket.subject || 'sem assunto')}`}
      onFechar={onFechar}
      ocupado={salvando}
      onEnter={() => void salvar()}
      focoDeVolta={focoDeVolta}
    >
      <div className="grid gap-3">
        {trocaAEquipe && (
          <p className="rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 py-2 text-[13px] [overflow-wrap:anywhere]">
            {antes.equipe ? `Hoje a equipe desta OS é ${antes.equipe}.` : 'Esta OS está sem equipe.'}{' '}
            <b className="font-semibold">Ao salvar com um terceiro, a equipe passa a ser “Terceiro”.</b>
          </p>
        )}
        <EscolhaDeTerceiros
          ativos={diretorio.ativos}
          escolhidos={rascunho.terceiros}
          onAlternar={alternar}
          busca={busca}
          onBusca={setBusca}
          semEscolha="Nenhum terceiro escolhido."
          semLista={carregando ? 'Carregando os terceiros…' : diretorio.carregado ? undefined : 'Os terceiros não carregaram.'}
          focoInicial
        />
        {estadoDoDiretorio === 'falhou' && (
          <p role="status" className="flex flex-wrap items-start gap-x-2 text-[13px] [overflow-wrap:anywhere]">
            <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
            <span className="min-w-0 flex-1">Salvar fica travado até eles chegarem, para não gravar a OS sem o terceiro dela.</span>
            <button type="button" className={`${linkBotao} gap-1`} onClick={cadastros.tentarDeNovo}>
              <AtualizarIcon size={14} />
              tentar de novo
            </button>
          </p>
        )}
        {continuam.length > 0 && (
          <p className="text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">Continua na OS: {continuam.join(', ')}.</p>
        )}
        <p className="text-[13px] text-sv-tinta-2">Não está na lista? Cadastre pelo Editar OS.</p>
      </div>

      <div className="sticky -bottom-4 z-10 -mx-[18px] -mb-4 mt-4 border-t border-sv-regua bg-sv-placa px-[18px] pb-4 pt-3">
        <div role="alert">
          {erro ? (
            <p className="mb-2 flex items-start gap-1.5 text-[14px] text-sv-tinta [overflow-wrap:anywhere]">
              <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
              {erro}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={`${acaoPrincipal} aria-disabled:cursor-wait aria-disabled:opacity-60`}
            aria-disabled={salvando || carregando || undefined}
            onClick={() => void salvar()}
          >
            {salvando ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
          <button type="button" className={acao} aria-disabled={salvando || undefined} onClick={() => !salvando && onFechar()}>
            Cancelar
          </button>
          <span className="ml-auto text-[13px] text-sv-tinta-2 max-md:hidden">Enter salva · Esc fecha sem salvar</span>
        </div>
      </div>
    </Dialogo>
  );
}
