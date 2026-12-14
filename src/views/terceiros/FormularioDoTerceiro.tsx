import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertaCirculoIcon, CarregandoIcon, OkIcon } from '../../components/icons/src';
import { mesmaEspecialidade } from './especialidades';
import { acao, acaoPrincipal, campo, rotuloDoCampo } from '../../components/sv/denso';

export interface RascunhoDoTerceiro {
  name: string;
  email: string;
  contact: string;
  tags: string[];
}

export type CampoDoTerceiro = 'name' | 'email' | 'contact';

const mesma = mesmaEspecialidade;

/**
 * O formulário do terceiro, o mesmo para cadastrar e para editar.
 *
 * As especialidades vêm da lista compartilhada: sem ela carregada, os botões não
 * aparecem e o salvar trava (a guarda mora em quem grava, `TerceirosView`).
 *
 * Com `onCriarEspecialidade` (o "Editar OS" da Gestão, F3.4), aparece o campo de
 * especialidade nova: ela entra na lista compartilhada e já sai marcada neste terceiro.
 * Na tela de Terceiros a lista se edita pela faixa "Editar especialidades".
 */
export function FormularioDoTerceiro({
  inicial,
  especialidades,
  especialidadesCarregando,
  especialidadesFalharam,
  erroNoNome,
  erroGeral,
  salvando,
  rotuloSalvar,
  rotuloSalvando,
  focoInicial,
  onSalvar,
  onCancelar,
  onNomeMudou,
  onCriarEspecialidade,
}: {
  inicial: RascunhoDoTerceiro;
  especialidades: string[];
  especialidadesCarregando: boolean;
  especialidadesFalharam: boolean;
  erroNoNome: ReactNode;
  erroGeral: ReactNode;
  salvando: boolean;
  rotuloSalvar: string;
  rotuloSalvando: string;
  focoInicial?: CampoDoTerceiro;
  onSalvar: (rascunho: RascunhoDoTerceiro) => void;
  onCancelar: () => void;
  onNomeMudou: () => void;
  /** Cria a especialidade na lista compartilhada; devolve o nome como ficou na lista. */
  onCriarEspecialidade?: (nome: string) => Promise<{ ok: true; nome: string } | { ok: false; motivo: string }>;
}) {
  const [rascunho, setRascunho] = useState<RascunhoDoTerceiro>(inicial);
  const [faltaNome, setFaltaNome] = useState(false);
  const [especialidadeNova, setEspecialidadeNova] = useState('');
  const [criandoEspecialidade, setCriandoEspecialidade] = useState(false);
  const [erroDaEspecialidade, setErroDaEspecialidade] = useState('');
  const refs = {
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    contact: useRef<HTMLInputElement>(null),
  };
  const id = useId();

  useEffect(() => {
    if (focoInicial) refs[focoInicial].current?.focus();
    // Só ao montar: o foco vai para o campo que a pessoa pediu ("adicionar e-mail").
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // O 409 devolve o foco ao nome: é o único campo que a pessoa precisa corrigir.
  useEffect(() => {
    if (erroNoNome) refs.name.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erroNoNome]);

  const enviar = (event: FormEvent) => {
    event.preventDefault();
    if (salvando) return;
    if (!rascunho.name.trim()) {
      setFaltaNome(true);
      refs.name.current?.focus();
      return;
    }
    onSalvar(rascunho);
  };

  const erroDoNome = faltaNome ? 'Informe o nome do terceiro.' : erroNoNome;
  const criarEspecialidade = async () => {
    const valor = especialidadeNova.trim();
    if (!valor || criandoEspecialidade || !onCriarEspecialidade) return;
    setCriandoEspecialidade(true);
    setErroDaEspecialidade('');
    try {
      const resultado = await onCriarEspecialidade(valor);
      if (resultado.ok === false) {
        setErroDaEspecialidade(resultado.motivo);
        return;
      }
      setRascunho(atual =>
        atual.tags.some(item => mesma(item, resultado.nome)) ? atual : { ...atual, tags: [...atual.tags, resultado.nome] }
      );
      setEspecialidadeNova('');
    } finally {
      setCriandoEspecialidade(false);
    }
  };
  const alternar = (tag: string) =>
    setRascunho(atual => ({
      ...atual,
      tags: atual.tags.some(item => mesma(item, tag))
        ? atual.tags.filter(item => !mesma(item, tag))
        : [...atual.tags, tag],
    }));

  return (
    <form className="grid gap-2.5" onSubmit={enviar} noValidate>
      <div className="grid gap-1">
        <label htmlFor={`${id}-nome`} className={rotuloDoCampo}>
          Nome
        </label>
        <input
          ref={refs.name}
          id={`${id}-nome`}
          value={rascunho.name}
          autoComplete="off"
          onChange={event => {
            setRascunho(atual => ({ ...atual, name: event.target.value }));
            setFaltaNome(false);
            onNomeMudou();
          }}
          aria-invalid={erroDoNome ? true : undefined}
          aria-describedby={erroDoNome ? `${id}-nome-erro` : undefined}
          className={`${campo} ${erroDoNome ? 'border-sv-vermelho' : ''}`}
        />
        <div id={`${id}-nome-erro`} aria-live="polite">
          {erroDoNome && (
            <p role="alert" className="flex items-start gap-1.5 text-[13px] font-semibold text-sv-vermelho">
              <AlertaCirculoIcon size={16} className="mt-px shrink-0" />
              <span>{erroDoNome}</span>
            </p>
          )}
        </div>
      </div>

      <div className="grid gap-1">
        <label htmlFor={`${id}-email`} className={rotuloDoCampo}>
          E-mail
        </label>
        <input
          ref={refs.email}
          id={`${id}-email`}
          type="email"
          value={rascunho.email}
          autoComplete="off"
          placeholder="contato@empresa.com.br"
          aria-describedby={`${id}-email-dica`}
          onChange={event => setRascunho(atual => ({ ...atual, email: event.target.value }))}
          className={campo}
        />
        <span id={`${id}-email-dica`} className="text-[12.5px] text-sv-tinta-2">
          Liga ao terceiro as OS antigas, de antes da escolha de terceiro na triagem. Sem ele, a ficha só mostra as OS
          escolhidas na triagem.
        </span>
      </div>

      <div className="grid gap-1">
        <label htmlFor={`${id}-contato`} className={rotuloDoCampo}>
          Contato (telefone ou WhatsApp)
        </label>
        <input
          ref={refs.contact}
          id={`${id}-contato`}
          type="tel"
          value={rascunho.contact}
          autoComplete="off"
          placeholder="(85) 9 0000-0000"
          onChange={event => setRascunho(atual => ({ ...atual, contact: event.target.value }))}
          className={campo}
        />
      </div>

      <div className="grid gap-1">
        <span id={`${id}-esp`} className={rotuloDoCampo}>
          Especialidades
        </span>
        {especialidadesCarregando ? (
          <span className="text-[13px] text-sv-tinta-2">Carregando as especialidades…</span>
        ) : especialidadesFalharam ? (
          <span className="text-[13px] text-sv-tinta-2">As especialidades não carregaram. Salvar fica travado até carregarem.</span>
        ) : especialidades.length === 0 ? (
          <span className="text-[13px] text-sv-tinta-2">
            Nenhuma especialidade cadastrada.{onCriarEspecialidade ? '' : ' Use “Editar especialidades”.'}
          </span>
        ) : (
          <div role="group" aria-labelledby={`${id}-esp`} className="flex flex-wrap gap-[5px]">
            {especialidades.map(tag => (
              <button
                key={tag}
                type="button"
                aria-pressed={rascunho.tags.some(item => mesma(item, tag))}
                onClick={() => alternar(tag)}
                className="h-[30px] rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-[9px] font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-tinta active:translate-y-px aria-pressed:bg-sv-amarelo aria-pressed:text-sv-sobre-amarelo"
              >
                {tag}
              </button>
            ))}
          </div>
        )}
        {onCriarEspecialidade && !especialidadesCarregando && !especialidadesFalharam && (
          <>
            <input
              value={especialidadeNova}
              onChange={event => {
                setEspecialidadeNova(event.target.value);
                setErroDaEspecialidade('');
              }}
              onKeyDown={event => {
                // Enter aqui cria a especialidade, não envia o formulário do terceiro.
                if (event.key !== 'Enter') return;
                event.preventDefault();
                void criarEspecialidade();
              }}
              aria-busy={criandoEspecialidade || undefined}
              autoComplete="off"
              placeholder="+ especialidade nova (Enter)"
              aria-label="Especialidade nova"
              aria-describedby={`${id}-esp-nova`}
              className="min-h-7 w-full max-w-[260px] rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 bg-transparent px-[9px] text-[13px] text-sv-tinta placeholder:text-sv-tinta-3"
            />
            <span id={`${id}-esp-nova`} aria-live="polite" className="text-[12.5px] text-sv-tinta-2">
              {criandoEspecialidade ? (
                'Criando a especialidade…'
              ) : erroDaEspecialidade ? (
                <span className="font-semibold text-sv-vermelho">{erroDaEspecialidade}</span>
              ) : (
                'Vale para todos os terceiros e já sai marcada neste.'
              )}
            </span>
          </>
        )}
      </div>

      {erroGeral && (
        <p role="alert" className="flex items-start gap-1.5 text-[13px] font-semibold text-sv-vermelho">
          <AlertaCirculoIcon size={16} className="mt-px shrink-0" />
          <span>{erroGeral}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button type="submit" className={`${acaoPrincipal} disabled:cursor-progress disabled:opacity-80`} disabled={salvando}>
          {salvando ? (
            <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          ) : (
            <OkIcon size={16} />
          )}
          {salvando ? rotuloSalvando : rotuloSalvar}
        </button>
        <button type="button" className={acao} onClick={onCancelar} disabled={salvando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
