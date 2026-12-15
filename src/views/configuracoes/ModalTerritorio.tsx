import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  AlertaCirculoIcon,
  CadeadoIcon,
  CarregandoIcon,
  FecharIcon,
  LixeiraIcon,
  LocalIcon,
  OkIcon,
  PessoaIcon,
  PessoasIcon,
  SetaEsquerdaIcon,
  AvisoIcon,
} from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { acao, acaoPerigo, acaoPrincipal, campo, linkBotao, rotuloDoCampo } from '../../components/sv/denso';
import type { CatalogRegion, CatalogSite } from '../../services/catalogApi';
import { quadro } from './estilos';
import {
  chave,
  daRegiao,
  donoDoApelido,
  plural,
  quemVeNaRegiao,
  regioesInteirasDe,
  rotuloDoGrupo,
  sedesDe,
  soAdminVeRegiao,
  type Cadastro,
} from './territorio';

export type TipoDoTerritorio = 'sede' | 'regiao';

export interface PedidoDoModal {
  tipo: TipoDoTerritorio;
  /** Ausente: criação. */
  id?: string;
  /** Criação a partir de um lugar da tela: a região do grupo, o termo da busca. */
  regionId?: string;
  code?: string;
}

export interface DadosDoTerritorio {
  code: string;
  name: string;
  regionId: string;
  aliases: string[];
}

/**
 * CRIAR E EDITAR SEDE OU REGIÃO (F3.8), em modal: o `dialog#modal` do protótipo
 * `territorio.html`. Um modal só; o corpo muda conforme o caso.
 *
 * Decisões do dono (04/12) que moram aqui: o código da SEDE é obrigatório (é o que vem
 * entre colchetes no assunto do e-mail); a região não tem campo Operação (região nova é
 * Colégio; a Universidade já existe); o quadro "Quem passa a ver" diz o efeito antes de
 * salvar, com nomes só para o Admin. O Gestor só cria, e só em região que tem inteira
 * (adendo A10): o seletor dele já vem recortado.
 *
 * Duplo clique: o ref trava antes do estado; o botão fica `aria-disabled` (o `disabled`
 * tiraria o foco do modal no meio do pedido). Com erro, o que foi digitado fica.
 */
export function ModalTerritorio({
  pedido,
  original,
  regioesDoSeletor,
  regioes,
  sedes,
  pessoas,
  admin,
  voce,
  onSalvar,
  onExcluir,
  onAbrirAcessos,
  onFechar,
}: {
  pedido: PedidoDoModal;
  original?: CatalogSite | CatalogRegion;
  regioesDoSeletor: CatalogRegion[];
  regioes: CatalogRegion[];
  sedes: CatalogSite[];
  /** Os cadastros (só o Admin os lê); `null` se não carregaram ou se é o Gestor. */
  pessoas: Cadastro[] | null;
  admin: boolean;
  /** O cadastro de quem está logado (o "você" do Gestor). */
  voce: Cadastro;
  onSalvar: (dados: DadosDoTerritorio) => Promise<string | void>;
  onExcluir?: () => void;
  onAbrirAcessos?: () => void;
  onFechar: () => void;
}) {
  const { tipo } = pedido;
  const ehSede = tipo === 'sede';
  const sedeOriginal = ehSede ? (original as CatalogSite | undefined) : undefined;
  const novo = !original;
  const regiaoPedida = regioesDoSeletor.some(r => r.id === pedido.regionId) ? pedido.regionId! : '';

  const [regionId, setRegionId] = useState(sedeOriginal?.regionId ?? regiaoPedida);
  const [code, setCode] = useState(original?.code ?? pedido.code ?? '');
  const [name, setName] = useState(original?.name ?? '');
  const [aliases, setAliases] = useState<string[]>([...(sedeOriginal?.aliases || [])]);
  const [apelidoDigitado, setApelidoDigitado] = useState('');
  const [msgApelido, setMsgApelido] = useState('');
  const [erros, setErros] = useState<{ regionId?: string; code?: string; name?: string }>({});
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const emCurso = useRef(false);
  const refs = {
    regionId: useRef<HTMLSelectElement>(null),
    code: useRef<HTMLInputElement>(null),
    name: useRef<HTMLInputElement>(null),
  };
  const apelidoRef = useRef<HTMLInputElement>(null);
  const id = useId();

  const rotuloDoOriginal = original
    ? ehSede
      ? `${original.code}${chave(original.name) !== chave(original.code) ? ` · ${original.name}` : ''}`
      : original.name
    : '';

  // ── Apelidos: Enter ou vírgula incluem; Backspace no campo vazio tira o último ──────
  const incluirApelido = () => {
    const a = apelidoDigitado.replace(/,/g, '').trim().toUpperCase();
    if (!a) return;
    const dono = donoDoApelido(a, sedes, original?.id);
    if (dono) {
      const r = regioes.find(x => x.id === dono.regionId);
      setMsgApelido(`[${a}] já leva e-mails para ${dono.code}${r ? ` (${r.name})` : ''}. Escolha outro apelido.`);
    } else if (aliases.some(v => chave(v) === chave(a))) {
      setMsgApelido(`[${a}] já está na lista.`);
    } else {
      setAliases(atual => [...atual, a]);
      setApelidoDigitado('');
      setMsgApelido('');
    }
    apelidoRef.current?.focus();
  };
  const teclaNoApelido = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      incluirApelido();
    } else if (event.key === 'Backspace' && !apelidoDigitado && aliases.length) {
      setAliases(atual => atual.slice(0, -1));
    }
  };

  // ── Salvar ──────────────────────────────────────────────────────────────────────
  const salvar = async () => {
    if (emCurso.current) return;
    // Um apelido digitado e não incluído entra junto: ninguém espera perdê-lo ao salvar.
    if (ehSede && apelidoDigitado.trim()) {
      incluirApelido();
      return;
    }
    const c = code.trim().toUpperCase();
    const n = name.trim();
    const faltando: typeof erros = {
      regionId: ehSede && !regionId ? 'Escolha a região: é ela que decide quem vê a sede.' : undefined,
      code: !ehSede
        ? undefined
        : !c
          ? 'Informe o código: é o que vem entre colchetes no assunto do e-mail.'
          : sedes.some(s => s.id !== original?.id && s.regionId === regionId && chave(s.code) === chave(c))
            ? `Já existe a sede ${c} nesta região.`
            : undefined,
      name: n ? undefined : `Informe o nome da ${ehSede ? 'sede' : 'região'}.`,
    };
    setErros(faltando);
    const primeiro = (['regionId', 'code', 'name'] as const).find(k => faltando[k]);
    if (primeiro) {
      refs[primeiro].current?.focus();
      return;
    }
    emCurso.current = true;
    setOcupado(true);
    setErro(null);
    try {
      const falha = await onSalvar({ code: c, name: n, regionId, aliases });
      if (falha) setErro(falha);
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  };

  // ── Quem passa a ver ──────────────────────────────────────────────────────────────
  const efeitoDaSede = (): ReactNode => {
    const r = regioes.find(x => x.id === regionId);
    if (!r) return <Linha icone={<PessoasIcon size={16} />}>Escolha a região para ver quem passa a enxergar esta sede.</Linha>;
    const de = sedeOriginal && sedeOriginal.regionId !== regionId ? regioes.find(x => x.id === sedeOriginal.regionId) : undefined;
    const linhas: ReactNode[] = [];
    if (pessoas) {
      const q = quemVeNaRegiao(pessoas, r.id, regioes, sedes);
      if (de) {
        const nd = quemVeNaRegiao(pessoas, de.id, regioes, sedes).inteira.length;
        linhas.push(
          <Linha key="sai" icone={<SetaEsquerdaIcon size={16} />}>
            Sai de quem tem {daRegiao(de)} inteira:{' '}
            {nd ? (
              <>
                <b>{plural(nd, 'pessoa deixa', 'pessoas deixam')}</b> de ver as OS desta sede.
              </>
            ) : (
              'ninguém tinha a região inteira.'
            )}
          </Linha>
        );
      }
      const ni = q.inteira.length;
      linhas.push(
        <Linha key="ve" icone={<PessoasIcon size={16} />}>
          {ni ? (
            <>
              {de ? 'Entra' : 'Aparece sozinha'} para <b>{plural(ni, 'pessoa', 'pessoas')}</b> que {ni === 1 ? 'tem' : 'têm'} {daRegiao(r)} inteira.
            </>
          ) : (
            <>
              Ninguém tem {daRegiao(r)} inteira no cadastro. Por enquanto, <b>só o Admin</b> vê esta sede.
            </>
          )}
        </Linha>
      );
      const nm = q.marcadas.length;
      if (nm) {
        linhas.push(
          <Linha key="nao" icone={<CadeadoIcon size={16} />}>
            Não {nm === 1 ? 'vê' : 'veem'} esta até alguém marcá-la no cadastro, porque {nm === 1 ? 'tem' : 'têm'} {daRegiao(r)} só
            por algumas sedes: <span className="text-sv-tinta">{q.marcadas.map(p => p.name || 'sem nome').join(', ')}</span>.
            {onAbrirAcessos && (
              <>
                {' '}
                <button type="button" className={linkBotao} onClick={onAbrirAcessos}>
                  Abrir Acessos
                </button>
              </>
            )}
          </Linha>
        );
      }
    } else if (admin) {
      linhas.push(
        <Linha key="sem" icone={<AvisoIcon size={16} />}>
          Os cadastros não carregaram: não dá para dizer quantas pessoas passam a ver. A regra vale igual: quem tem {daRegiao(r)} inteira vê
          sozinho; quem a tem só por algumas sedes, não.
        </Linha>
      );
    } else {
      // O Gestor não lê os cadastros dos outros: a regra fica dita sem números.
      linhas.push(
        <Linha key="regra" icone={<PessoasIcon size={16} />}>
          Aparece sozinha para quem tem {daRegiao(r)} inteira no cadastro. Quem a tem só por algumas sedes não a vê até o Admin marcá-la.
        </Linha>
      );
    }
    if (!admin) {
      const inteira = regioesInteirasDe(voce, regioes).includes(r.id);
      linhas.push(
        <Linha key="voce" icone={<PessoaIcon size={16} />} voce>
          {inteira ? (
            <>
              <b>Você vê esta sede:</b> tem {daRegiao(r)} inteira.
            </>
          ) : (
            <>
              <b>Você não vai ver esta sede:</b> no seu cadastro, {daRegiao(r)} não está inteira.
            </>
          )}
        </Linha>
      );
    }
    return linhas;
  };

  const efeitoDaRegiao = (): ReactNode => {
    if (novo) {
      return (
        <>
          <Linha icone={<PessoasIcon size={16} />}>
            Começa sem sedes e sem ninguém. Para alguém ver, a região precisa ser marcada no cadastro da pessoa
            {admin ? ' (Acessos)' : ', pelo Admin'}.
          </Linha>
          <Linha icone={<LocalIcon size={16} />}>Quem tiver a região inteira passa a ver, sozinho, toda sede criada nela depois.</Linha>
          <Linha icone={<AvisoIcon size={16} />}>
            Região nova conta como <b>Colégio</b> nos Indicadores. Sede da faculdade entra na região Universidade, que já existe.
          </Linha>
        </>
      );
    }
    return (
      <Linha icone={<PessoasIcon size={16} />}>
        Nome e código decidem quem vê as OS desta região.
        {pessoas && soAdminVeRegiao(pessoas, original!.id, regioes, sedes) && (
          <>
            {' '}
            Hoje <b>só o Admin</b> vê esta região: ninguém mais a tem no cadastro.
          </>
        )}
      </Linha>
    );
  };

  const mostraEfeitoDaSede = ehSede && (novo || regionId !== sedeOriginal!.regionId);
  const regiaoDoOriginal = !ehSede && original ? (original as CatalogRegion) : undefined;
  const nDeSedes = regiaoDoOriginal ? sedesDe(regiaoDoOriginal.id, sedes).length : 0;

  return (
    <Dialogo
      titulo={`${novo ? 'Nova' : 'Editar'} ${ehSede ? 'sede' : 'região'}`}
      subtitulo={
        novo ? (
          ehSede ? (
            'Cria uma sede numa região. Nenhuma sede existente é alterada.'
          ) : (
            'Cria uma região vazia. Nenhuma região existente é alterada.'
          )
        ) : (
          <>
            Alterando <b className="font-semibold text-sv-tinta">{rotuloDoOriginal}</b>. {ehSede ? 'A sede' : 'A região'} continua a mesma;
            muda o que está escrito nela.
          </>
        )
      }
      onFechar={onFechar}
      ocupado={ocupado}
      onEnter={() => void salvar()}
      largura="w-[min(580px,calc(100vw-32px))]"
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

        {ehSede && (
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-regiao`} className={rotuloDoCampo}>
              Região
            </label>
            <select
              id={`${id}-regiao`}
              ref={refs.regionId}
              data-foco-inicial={!regionId || undefined}
              value={regionId}
              aria-invalid={erros.regionId ? true : undefined}
              aria-describedby={`${id}-regiao-erro`}
              onChange={event => {
                setRegionId(event.target.value);
                if (erros.regionId) setErros(a => ({ ...a, regionId: undefined }));
              }}
              className={`${campo} aria-invalid:border-sv-vermelho`}
            >
              <option value="">Escolha a região</option>
              {regioesDoSeletor.map(r => {
                const g = rotuloDoGrupo(r);
                return (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {chave(g) === chave(r.name) ? '' : ` · ${g}`}
                  </option>
                );
              })}
            </select>
            <Erro id={`${id}-regiao-erro`} texto={erros.regionId} />
            {!admin && <span className="text-[12.5px] text-sv-tinta-2">Só aparecem as regiões que você tem inteiras no cadastro.</span>}
          </div>
        )}

        <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-3 max-md:grid-cols-1">
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${id}-cod`} className={rotuloDoCampo}>
              Código{!ehSede && <span className="font-normal"> (opcional)</span>}
            </label>
            <input
              id={`${id}-cod`}
              ref={refs.code}
              data-foco-inicial={(ehSede && regionId) || !ehSede ? true : undefined}
              value={code}
              autoComplete="off"
              spellCheck={false}
              aria-required={ehSede || undefined}
              aria-invalid={erros.code ? true : undefined}
              aria-describedby={`${id}-cod-dica ${id}-cod-erro`}
              onChange={event => {
                setCode(event.target.value);
                if (erros.code) setErros(a => ({ ...a, code: undefined }));
              }}
              className={`${campo} font-semibold uppercase tracking-[0.04em] aria-invalid:border-sv-vermelho`}
            />
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${id}-nome`} className={rotuloDoCampo}>
              Nome
            </label>
            <input
              id={`${id}-nome`}
              ref={refs.name}
              value={name}
              autoComplete="off"
              aria-invalid={erros.name ? true : undefined}
              aria-describedby={`${id}-nome-erro`}
              onChange={event => {
                setName(event.target.value);
                if (erros.name) setErros(a => ({ ...a, name: undefined }));
              }}
              className={`${campo} aria-invalid:border-sv-vermelho`}
            />
          </div>
        </div>
        <div className="-mt-2 grid gap-1">
          <Erro id={`${id}-cod-erro`} texto={erros.code} />
          <Erro id={`${id}-nome-erro`} texto={erros.name} />
          <span id={`${id}-cod-dica`} className="text-[12.5px] text-sv-tinta-2">
            {ehSede
              ? 'O código é o que vem entre colchetes no assunto do e-mail, ex.: [PQL3]. Sem ele, o e-mail não acha a sede.'
              : 'Sigla curta da região, ex.: RSU.'}
          </span>
        </div>

        {ehSede && (
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-apelido`} className={rotuloDoCampo}>
              Apelidos no assunto do e-mail <span className="font-normal">(opcional)</span>
            </label>
            <div
              className="flex min-h-[36px] cursor-text flex-wrap items-center gap-[5px] rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-1.5 py-1 focus-within:border-sv-azul"
              onClick={event => {
                if (event.target === event.currentTarget) apelidoRef.current?.focus();
              }}
            >
              {aliases.map(a => (
                <span
                  key={a}
                  className="inline-flex min-h-[26px] items-center gap-0.5 rounded-[3px] border-[1.5px] border-sv-regua-forte pl-2 font-placa text-[13px] font-bold tracking-[0.05em]"
                >
                  {a}
                  <button
                    type="button"
                    aria-label={`Tirar o apelido ${a}`}
                    onClick={() => {
                      setAliases(atual => atual.filter(x => x !== a));
                      apelidoRef.current?.focus();
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[2px] border-0 bg-transparent text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-vermelho"
                  >
                    <FecharIcon size={14} />
                  </button>
                </span>
              ))}
              <input
                id={`${id}-apelido`}
                ref={apelidoRef}
                value={apelidoDigitado}
                autoComplete="off"
                spellCheck={false}
                placeholder={aliases.length ? 'mais um…' : 'ex.: CESIU'}
                aria-describedby={`${id}-apelido-msg ${id}-apelido-dica`}
                onChange={event => {
                  setApelidoDigitado(event.target.value);
                  if (msgApelido) setMsgApelido('');
                }}
                onKeyDown={teclaNoApelido}
                className="h-[26px] min-w-[160px] flex-1 border-0 bg-transparent px-1 font-semibold uppercase tracking-[0.04em] placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-sv-tinta-3"
              />
            </div>
            <Erro id={`${id}-apelido-msg`} texto={msgApelido} />
            <span id={`${id}-apelido-dica`} className="text-[12.5px] text-sv-tinta-2">
              Enter ou vírgula para incluir. E-mail com [APELIDO] no assunto entra nesta sede, sem precisar de deploy.
            </span>
          </div>
        )}

        {regiaoDoOriginal && (
          <p className="text-[12.5px] text-sv-tinta-2">
            Operação: <b className="text-sv-tinta">{rotuloDoGrupo(regiaoDoOriginal)}</b> (não muda por aqui) · {plural(nDeSedes, 'sede', 'sedes')}
          </p>
        )}

        {ehSede && !mostraEfeitoDaSede ? (
          <p className="text-[12.5px] text-sv-tinta-2">
            Nome, código e região decidem quem vê as OS desta sede. Trocar a região mostra aqui quem ganha e quem perde.
          </p>
        ) : (
          <section aria-labelledby={`${id}-ef`} className={quadro}>
            <h3 id={`${id}-ef`} className="text-[14px] font-semibold">
              {ehSede
                ? novo
                  ? 'Quem passa a ver esta sede'
                  : 'Trocar a região muda quem vê as OS desta sede'
                : novo
                  ? 'Quem vê esta região'
                  : 'Quem vê esta região hoje'}
            </h3>
            <div aria-live="polite" className="grid gap-[7px]">
              {ehSede ? efeitoDaSede() : efeitoDaRegiao()}
            </div>
          </section>
        )}

        {!admin && (
          <p className="flex items-start gap-2 text-[13px] text-sv-tinta-2">
            <CadeadoIcon size={16} className="mt-0.5 shrink-0" />
            <span>
              Depois de criada, mudar nome, código{ehSede ? ', região ou apelidos' : ''} é com o Admin. Confira antes de criar.
            </span>
          </p>
        )}
      </div>

      <div className="-mx-[18px] -mb-4 mt-4 flex flex-wrap items-center gap-1.5 border-t border-sv-regua px-[18px] py-3">
        {original && onExcluir && (
          <button type="button" className={`${acaoPerigo} mr-auto`} onClick={onExcluir} disabled={ocupado}>
            <LixeiraIcon size={16} />
            Excluir {ehSede ? 'sede' : 'região'}
          </button>
        )}
        <button
          type="button"
          className={`${acao} aria-disabled:cursor-wait aria-disabled:opacity-60 ${original && onExcluir ? '' : 'ml-auto'}`}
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
          {ocupado ? (novo ? 'Criando…' : 'Salvando…') : novo ? (ehSede ? 'Criar sede' : 'Criar região') : 'Salvar alterações'}
        </button>
      </div>
    </Dialogo>
  );
}

function Linha({ icone, children, voce }: { icone: ReactNode; children: ReactNode; voce?: boolean }) {
  return (
    <p
      className={`flex items-start gap-2 text-[13.5px] [&_b]:font-bold [&_b]:text-sv-tinta ${
        voce ? 'border-t border-sv-regua pt-[7px] text-sv-tinta' : 'text-sv-tinta-2'
      }`}
    >
      <span className="mt-0.5 shrink-0 text-sv-tinta">{icone}</span>
      <span className="min-w-0">{children}</span>
    </p>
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
