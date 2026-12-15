import { useId, useRef, useState } from 'react';
import { AlertaCirculoIcon, CarregandoIcon, ListaIcon, LixeiraIcon, OkIcon, PausaIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPerigo, acaoPrincipal, campo, rotuloDoCampo } from '../../components/sv/denso';
import type { CatalogMacroService } from '../../services/catalogApi';
import { descricaoDoModal, rotuloDoBotaoSalvar, tituloDoModal } from '../configuracoes/modalDeCatalogo';
import { ativo } from './lista';

export type TipoDoItem = 'macroServices' | 'serviceCatalog';

export interface ItemDoModal {
  tipo: TipoDoItem;
  /** O item que está sendo editado; ausente, é criação. */
  original?: { id: string; name: string; active?: boolean; macroServiceId?: string };
  /** Criação a partir de um lugar da tela: o macro do grupo, o termo da busca. */
  nome?: string;
  macroServiceId?: string;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * CRIAR E EDITAR MACROSERVIÇO OU SERVIÇO (F3.7), em modal (regra do dono: o que crescia
 * na tela vira modal). Título, descrição e botão vêm de `modalDeCatalogo.ts`: o modo
 * fica no título e o item editado é nomeado — a lição das 83 sobrescritas.
 *
 * Duplo clique: o ref trava antes de o estado mudar, e o botão fica `aria-disabled` (o
 * `disabled` tiraria o foco do modal no meio do pedido). Com erro, nada se perde: o
 * que foi digitado continua nos campos.
 */
export function ModalDoItem({
  item,
  macros,
  servicosNoMacro,
  onSalvar,
  onExcluir,
  onFechar,
}: {
  item: ItemDoModal;
  macros: CatalogMacroService[];
  /** Editando macro: quantos serviços ele tem (o aviso de renomear). */
  servicosNoMacro: number;
  /** Devolve a mensagem de erro, ou nada se gravou (aí quem chamou fecha o modal). */
  onSalvar: (dados: { name: string; macroServiceId: string }) => Promise<string | void>;
  onExcluir?: () => void;
  onFechar: () => void;
}) {
  const { tipo, original } = item;
  const ehServico = tipo === 'serviceCatalog';
  const nomeDaEntidade = ehServico ? 'serviço' : 'macroserviço';
  const [nome, setNome] = useState(original?.name ?? item.nome ?? '');
  const [macro, setMacro] = useState(original?.macroServiceId ?? item.macroServiceId ?? '');
  const [erros, setErros] = useState<{ nome?: string; macro?: string }>({});
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const emCurso = useRef(false);
  const nomeRef = useRef<HTMLInputElement>(null);
  const macroRef = useRef<HTMLSelectElement>(null);
  const idNome = useId();
  const idMacro = useId();

  // O macro atual entra mesmo desativado: senão o seletor mostraria outro e trocaria calado.
  const opcoes = macros.filter(m => ativo(m) || m.id === macro).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const salvar = async () => {
    if (emCurso.current) return;
    const limpo = nome.trim();
    const faltando = {
      nome: limpo ? undefined : `Informe o nome do ${nomeDaEntidade}.`,
      macro: ehServico && !macro ? 'Escolha o macroserviço: todo serviço mora num.' : undefined,
    };
    setErros(faltando);
    if (faltando.nome || faltando.macro) {
      (faltando.nome ? nomeRef : macroRef).current?.focus();
      return;
    }
    emCurso.current = true;
    setOcupado(true);
    setErro(null);
    try {
      const falha = await onSalvar({ name: limpo, macroServiceId: macro });
      if (falha) setErro(falha);
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  };

  const editando = original?.name || '';

  return (
    <Dialogo
      titulo={tituloDoModal(tipo, editando)}
      subtitulo={descricaoDoModal(tipo, editando)}
      onFechar={onFechar}
      ocupado={ocupado}
      onEnter={() => void salvar()}
      largura="w-[min(520px,calc(100vw-32px))]"
    >
      <div className="grid gap-3.5">
        <div role="alert">
          {erro && (
            <div className="flex items-start gap-2.5 rounded-[3px] border-2 border-sv-vermelho px-3 py-2.5 text-[13.5px]">
              <AlertaCirculoIcon size={20} className="shrink-0 text-sv-vermelho" />
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <b className="block text-sv-vermelho">Não salvou.</b>
                {erro} Nada foi gravado e o que você digitou continua aqui.
              </div>
            </div>
          )}
        </div>

        {original && !ativo(original) && (
          <p className="flex items-start gap-2 rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 py-2 text-[13.5px] text-sv-tinta-2">
            <PausaIcon size={16} className="mt-0.5 shrink-0 text-sv-tinta" />
            <span>
              Este {nomeDaEntidade} está <b className="text-sv-tinta">desativado</b>: não aparece nos seletores da OS. Salvar não
              o reativa; reative pela lista.
            </span>
          </p>
        )}

        <div className="grid gap-1.5">
          <label htmlFor={idNome} className={rotuloDoCampo}>
            Nome
          </label>
          <input
            id={idNome}
            ref={nomeRef}
            data-foco-inicial
            value={nome}
            autoComplete="off"
            placeholder="Como aparece nos seletores da OS"
            aria-invalid={erros.nome ? true : undefined}
            aria-describedby={`${idNome}-erro`}
            onChange={event => {
              setNome(event.target.value);
              if (erros.nome) setErros(atual => ({ ...atual, nome: undefined }));
            }}
            className={`${campo} aria-invalid:border-sv-vermelho`}
          />
          <Erro id={`${idNome}-erro`} texto={erros.nome} />
        </div>

        {!ehServico && original && (
          <p className="flex items-start gap-2 rounded-[3px] border-2 border-sv-regua-forte bg-sv-chao px-3 py-2 text-[13.5px] text-sv-tinta-2">
            <ListaIcon size={16} className="mt-0.5 shrink-0 text-sv-tinta" />
            <span>
              Tem <b className="text-sv-tinta">{plural(servicosNoMacro, 'serviço', 'serviços')}</b>, que continuam dentro dele. As
              OS já classificadas guardam o nome de quando foram classificadas.
            </span>
          </p>
        )}

        {ehServico && (
          <div className="grid gap-1.5">
            <label htmlFor={idMacro} className={rotuloDoCampo}>
              Macroserviço
            </label>
            <select
              id={idMacro}
              ref={macroRef}
              value={macro}
              aria-invalid={erros.macro ? true : undefined}
              aria-describedby={`${idMacro}-erro`}
              onChange={event => {
                setMacro(event.target.value);
                if (erros.macro) setErros(atual => ({ ...atual, macro: undefined }));
              }}
              className={`${campo} aria-invalid:border-sv-vermelho`}
            >
              <option value="">Escolha o macroserviço</option>
              {opcoes.map(m => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {ativo(m) ? '' : ' (desativado)'}
                </option>
              ))}
            </select>
            <Erro id={`${idMacro}-erro`} texto={erros.macro} />
          </div>
        )}
      </div>

      <div className="-mx-[18px] -mb-4 mt-4 flex flex-wrap items-center gap-1.5 border-t border-sv-regua px-[18px] py-3">
        {original && onExcluir && (
          <button type="button" className={`${acaoPerigo} mr-auto`} onClick={onExcluir} disabled={ocupado}>
            <LixeiraIcon size={16} />
            Excluir
          </button>
        )}
        <button
          type="button"
          className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60 ${original ? '' : 'ml-auto'}`}
          aria-disabled={ocupado || undefined}
          onClick={() => {
            if (!ocupado) onFechar();
          }}
        >
          Cancelar
        </button>
        <button
          type="button"
          className={`${acaoPrincipal} aria-disabled:cursor-wait aria-disabled:opacity-80`}
          aria-disabled={ocupado || undefined}
          onClick={() => void salvar()}
        >
          {ocupado ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <OkIcon size={16} />}
          {ocupado ? (original ? 'Salvando…' : 'Criando…') : rotuloDoBotaoSalvar(tipo, editando)}
        </button>
      </div>
    </Dialogo>
  );
}

/** A região do erro fica sempre montada: a que nasce junto com o texto não é lida. */
function Erro({ id, texto }: { id: string; texto?: string }) {
  return (
    <div id={id} aria-live="polite">
      {texto && (
        <span className="flex items-start gap-1.5 text-[13px] font-semibold text-sv-vermelho">
          <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0" />
          {texto}
        </span>
      )}
    </div>
  );
}
