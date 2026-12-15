import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdicionarIcon,
  AlertaCirculoIcon,
  AtualizarIcon,
  BuscarIcon,
  CadeadoIcon,
  CarregandoIcon,
  LixeiraIcon,
  OkIcon,
} from '../../components/icons/src';
import { BuscaDaMoldura } from '../../components/sv/Moldura';
import { ModalConfirmar } from '../../components/sv/ModalConfirmar';
import { acao, acaoPrincipal, botaoIcone, linkBotao, numeroDaPlaca, placaFiltro } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useAtalhosDaLista } from '../../hooks/useAtalhosDaLista';
import { deleteCatalogEntry, fetchCatalog, saveCatalogEntry, type CatalogRegion, type CatalogSite } from '../../services/catalogApi';
import { fetchUsers } from '../../services/directoryApi';
import { mensagemDeErro } from '../../utils/errorMessage';
import {
  acaoPequena,
  apelido,
  barraDaAba,
  cabecaDaTabela,
  codigo,
  etiqueta,
  faixa,
  linhaBtn,
  recemCor,
  vazio,
} from './estilos';
import { ModalTerritorio, type DadosDoTerritorio, type PedidoDoModal } from './ModalTerritorio';
import {
  ativo,
  bateBusca,
  chave,
  daRegiao,
  GRUPO,
  plural,
  quemVeNaRegiao,
  regioesOndeCria,
  rotuloDoGrupo,
  sedesDe,
  soAdminVeRegiao,
  soAdminVeSede,
  type Cadastro,
} from './territorio';

/**
 * TERRITÓRIO (F3.8): regiões e as sedes de cada uma, numa lista agrupada por região.
 * Desenho: `.impeccable/prototipo/territorio.html`, 2ª versão (aprovada em 04/12).
 *
 *  · Admin cria, edita e exclui (pelo modal da sede/região; a linha inteira abre a edição);
 *  · Gestor só CRIA, e sede só em região que tem inteira (o servidor recusa o resto:
 *    `travarTerritorioParaGestor`, em `api/catalog.js`);
 *  · contagem de pessoas só na exceção: o sinal "só o Admin vê" na lista; os números e os
 *    nomes ficam no quadro "Quem passa a ver" do modal, para o Admin;
 *  · filtros de operação (Colégio, Universidade) de múltipla escolha; a busca, no topo,
 *    procura em código, nome, apelido e região, ignorando os filtros.
 *
 * ⚠️ A RESPOSTA DO POST É O CATÁLOGO ATIVO: trocar a lista por ela sumiria com sede ou
 * região desativada. Entra só o `record` gravado, no lugar do item de mesmo id.
 */
type Carga = 'carregando' | 'ok' | 'falha';
type Grupo = 'operacao' | 'universidade';

interface Confirmar {
  titulo: string;
  corpo: React.ReactNode;
  rotulo: React.ReactNode;
  fazer: () => Promise<string | void>;
}


export function AbaTerritorio({ onAbrirAcessos }: { onAbrirAcessos?: () => void }) {
  const { currentUser } = useApp();
  const admin = currentUser?.role === 'Admin';
  const voce: Cadastro = currentUser || {};

  const [regioes, setRegioes] = useState<CatalogRegion[]>([]);
  const [sedes, setSedes] = useState<CatalogSite[]>([]);
  const [pessoas, setPessoas] = useState<Cadastro[] | null>(null);
  const [carga, setCarga] = useState<Carga>('carregando');
  const [busca, setBusca] = useState('');
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [modal, setModal] = useState<PedidoDoModal | null>(null);
  const [confirmar, setConfirmar] = useState<Confirmar | null>(null);
  const [recem, setRecem] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);

  const raizRef = useRef<HTMLDivElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const relogio = useRef<number | undefined>(undefined);
  const geracao = useRef(0);

  const avisar = (texto: string, erro = false) => {
    window.clearTimeout(relogio.current);
    setAviso({ texto, erro });
    relogio.current = window.setTimeout(() => setAviso(null), erro ? 5000 : 3600);
  };
  useEffect(() => () => window.clearTimeout(relogio.current), []);

  const carregar = async () => {
    const minha = ++geracao.current;
    setCarga('carregando');
    try {
      const [catalogo, cadastros] = await Promise.all([
        fetchCatalog({ incluirInativos: true }),
        // Só o Admin lê os cadastros: são eles que dizem "quem vê". Se falharem, a lista
        // carrega igual e o modal diz que não dá para contar.
        admin ? fetchUsers().catch(() => null) : Promise.resolve(null),
      ]);
      if (minha !== geracao.current) return;
      setRegioes(catalogo.regions);
      setSedes(catalogo.sites);
      setPessoas(cadastros);
      setCarga('ok');
    } catch {
      if (minha === geracao.current) setCarga('falha');
    }
  };

  useEffect(() => {
    // Carga única ao abrir a aba.
    void carregar();
  }, []);

  // Onde o Gestor cria sede: só nas regiões que tem inteiras (adendo A10).
  const regioesDoSeletor = useMemo(
    () => (admin ? regioes : regioesOndeCria(voce, regioes)).filter(ativo),
    [admin, regioes, voce]
  );
  const podeCriarSede = (rid: string) => regioesDoSeletor.some(r => r.id === rid);

  // ── Foco depois de gravar: a linha nova, ou a lista ────────────────────────────────
  const depoisRef = useRef<string | null>(null);
  useEffect(() => {
    const seletor = depoisRef.current;
    if (!seletor) return;
    depoisRef.current = null;
    raizRef.current?.querySelector<HTMLElement>(seletor)?.scrollIntoView({ block: 'nearest' });
  });

  const salvar = async ({ code, name, regionId, aliases }: DadosDoTerritorio): Promise<string | void> => {
    if (!modal) return;
    const ehSede = modal.tipo === 'sede';
    const original = modal.id ? (ehSede ? sedes : regioes).find(x => x.id === modal.id) : undefined;
    const registro: Record<string, unknown> = ehSede
      ? { id: original?.id || '', code, name, regionId, aliases, ...(original ? { active: ativo(original) } : {}) }
      : {
          id: original?.id || '',
          code,
          name,
          // Sem campo Operação (decisão do dono): editar mantém a operação; região nova é Colégio.
          group: (original as CatalogRegion | undefined)?.group || 'operacao',
          ...(original ? { active: ativo(original) } : {}),
        };
    try {
      const resposta = await saveCatalogEntry(ehSede ? 'sites' : 'regions', registro);
      const salvo = { ...registro, ...(resposta.record || {}) } as CatalogSite & CatalogRegion;
      const juntar = <T extends { id: string }>(lista: T[]) =>
        lista.some(x => x.id === salvo.id) ? lista.map(x => (x.id === salvo.id ? { ...x, ...salvo } : x)) : [...lista, salvo as unknown as T];
      if (ehSede) setSedes(juntar);
      else setRegioes(juntar);
      setModal(null);
      setRecem(salvo.id);
      setBusca('');
      // A sede criada numa operação fora do filtro: o filtro sai, senão ela some.
      const grupoDela = (ehSede ? regioes.find(r => r.id === regionId)?.group : salvo.group) || 'operacao';
      if (grupos.length && !grupos.includes(grupoDela as Grupo)) setGrupos([]);
      if (original) avisar(ehSede ? 'Sede salva' : 'Região salva');
      else if (!ehSede) avisar(`Região ${name} criada · agora crie as sedes dela`);
      else {
        const r = regioes.find(x => x.id === regionId)!;
        const ni = pessoas ? quemVeNaRegiao(pessoas, regionId, regioes, [...sedes, salvo]).inteira.length : null;
        avisar(
          `Sede ${code} criada em ${r.name}${
            ni ? ` · aparece para ${plural(ni, 'pessoa', 'pessoas')}` : admin && pessoas ? ' · por enquanto só o Admin vê' : ''
          }`
        );
      }
      depoisRef.current = ehSede ? `[data-sede="${CSS.escape(salvo.id)}"]` : `[data-regiao="${CSS.escape(salvo.id)}"]`;
    } catch (error) {
      // A recusa do Gestor (403 de `travarTerritorioParaGestor`: nome repetido, valor de OS
      // antiga, região que ele não tem inteira) chega com a frase do servidor: o POST passa
      // por `expectApiJson`, que lança `ApiError` com o texto de qualquer resposta não-2xx.
      return mensagemDeErro(error, 'O servidor não respondeu.');
    }
  };

  const pedirExclusao = () => {
    if (!modal?.id) return;
    const ehSede = modal.tipo === 'sede';
    const item = (ehSede ? sedes : regioes).find(x => x.id === modal.id);
    if (!item) return;
    const nSedes = ehSede ? 0 : sedesDe(item.id, sedes).length;
    setConfirmar({
      titulo: ehSede ? `Excluir a sede ${item.code || item.name}?` : `Excluir ${daRegiao(item as CatalogRegion)}?`,
      corpo: ehSede ? (
        <p>
          Não tem volta. Se houver OS ou pessoa ligada a <b>{item.code || item.name}</b>, o sistema recusa e nada muda.
        </p>
      ) : (
        <p>
          Não tem volta.{' '}
          {nSedes ? (
            <>
              Ela tem <b>{plural(nSedes, 'sede', 'sedes')}</b>: o sistema recusa enquanto houver sede, pessoa ou OS ligada a ela.
            </>
          ) : (
            'O sistema recusa se houver pessoa ou OS ligada a ela.'
          )}
        </p>
      ),
      rotulo: (
        <>
          <LixeiraIcon size={16} />
          Excluir {ehSede ? 'sede' : 'região'}
        </>
      ),
      fazer: async () => {
        try {
          await deleteCatalogEntry(ehSede ? 'sites' : 'regions', item.id);
        } catch (error) {
          return mensagemDeErro(error, ehSede ? 'Falha ao excluir a sede.' : 'Falha ao excluir a região.');
        }
        if (ehSede) setSedes(lista => lista.filter(x => x.id !== item.id));
        else setRegioes(lista => lista.filter(x => x.id !== item.id));
        setConfirmar(null);
        setModal(null);
        avisar(ehSede ? `Sede ${item.code || item.name} excluída` : `${item.name} excluída`);
        listaRef.current?.focus({ preventScroll: true });
      },
    });
  };

  const abrirSede = (preset: { regionId?: string; code?: string } = {}) =>
    setModal({ tipo: 'sede', regionId: preset.regionId, code: preset.code });

  // ── Teclado: Ctrl K busca, N nova sede ──────────────────────────────────────────────
  useAtalhosDaLista({
    ativo: true,
    raizRef,
    buscaRef,
    total: 0,
    travado: carga !== 'ok' || regioes.length === 0,
    onTecla: tecla => {
      if (tecla !== 'n' || regioesDoSeletor.length === 0) return false;
      abrirSede({ regionId: grupos.length === 1 && grupos[0] === 'universidade' ? 'universidade' : undefined });
      return true;
    },
    onMover: () => {},
    onAbrir: () => {},
  });

  // ── Desenho ─────────────────────────────────────────────────────────────────────────
  const termo = busca.trim();
  const bloqueado = carga !== 'ok';
  const daOperacao = (g: Grupo | 'todas') => sedes.filter(s => g === 'todas' || (regioes.find(r => r.id === s.regionId)?.group || 'operacao') === g).length;
  const visiveis = regioes.filter(r => termo || grupos.length === 0 || grupos.includes((r.group || 'operacao') as Grupo));
  const nResultados = termo ? regioes.reduce((t, r) => t + sedesDe(r.id, sedes).filter(s => bateBusca(s, r, termo)).length, 0) : 0;
  const alternarGrupo = (g: Grupo) => setGrupos(atual => (atual.includes(g) ? atual.filter(x => x !== g) : [...atual, g]));

  const SoAdmin = () => (
    <span className={etiqueta} title="Ninguém além do Admin tem isto no cadastro">
      <CadeadoIcon size={14} />
      só o Admin vê
    </span>
  );

  const celula = (fundo: string) =>
    `border-b border-sv-regua px-2 align-middle ${fundo} group-hover:bg-[color-mix(in_srgb,var(--sv-azul-claro)_55%,var(--sv-placa))] max-md:block max-md:h-auto max-md:border-0`;

  const corpo = () => {
    if (carga === 'carregando') {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-11 text-[15px] text-sv-tinta-2 max-md:px-3">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando regiões e sedes…
        </div>
      );
    }
    if (carga === 'falha') {
      return (
        <div role="alert" className={vazio}>
          <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />
            Regiões e sedes não carregaram.
          </b>
          <span>
            Nada foi alterado. Enquanto a lista não carrega, criar fica travado: sem ela não dá para conferir código repetido nem dizer quem
            passa a ver a sede.
          </span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void carregar()}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (regioes.length === 0) {
      return (
        <div className={vazio}>
          <b className="text-[18px] text-sv-tinta">Nenhuma região cadastrada.</b>
          <span>
            Toda sede mora numa região, e é pela região que se decide quem vê as OS. Comece pela região (ex.: Universidade, Região Sul) e
            depois crie as sedes dentro dela.
          </span>
          <button type="button" className={`${acaoPrincipal} mt-2`} onClick={() => setModal({ tipo: 'regiao' })}>
            <AdicionarIcon size={16} />
            Nova região
          </button>
        </div>
      );
    }
    const blocos = visiveis
      .map(r => ({ r, lista: sedesDe(r.id, sedes).filter(s => bateBusca(s, r, termo)) }))
      .filter(({ lista }) => !termo || lista.length > 0);
    if (blocos.length === 0) {
      return (
        <div className={vazio}>
          <b className="text-[18px] text-sv-tinta">{termo ? `Nenhuma sede com “${termo}”.` : 'Nada neste filtro.'}</b>
          <span>{termo ? 'Procurei no código, no nome, nos apelidos e no nome da região.' : 'Tire o filtro de operação.'}</span>
          {termo && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                className={acao}
                onClick={() => {
                  setBusca('');
                  buscaRef.current?.focus();
                }}
              >
                Limpar busca
              </button>
              {regioesDoSeletor.length > 0 && (
                <button type="button" className={acaoPrincipal} onClick={() => abrirSede({ code: termo.toUpperCase() })}>
                  <AdicionarIcon size={16} />
                  Criar sede “{termo.toUpperCase()}”
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    return (
      <table className="w-full border-collapse">
        <thead className="max-md:hidden">
          <tr>
            <th scope="col" className={`${cabecaDaTabela} pl-[18px]`}>
              Código
            </th>
            <th scope="col" className={cabecaDaTabela}>
              Nome da sede
            </th>
            <th scope="col" className={cabecaDaTabela}>
              Apelidos no assunto do e-mail
            </th>
            <th scope="col" className={cabecaDaTabela}>
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        {blocos.map(({ r, lista }) => {
          const idDoGrupo = `territorio-grupo-${r.id}`;
          const g = rotuloDoGrupo(r);
          const nTotal = sedesDe(r.id, sedes).length;
          return (
            <tbody key={r.id} aria-labelledby={idDoGrupo}>
              <tr>
                <th
                  colSpan={4}
                  scope="rowgroup"
                  id={idDoGrupo}
                  data-regiao={r.id}
                  className={`border-b-2 border-sv-regua-forte pb-2 pl-[18px] pr-3.5 pt-4 text-left font-normal max-md:px-3 ${
                    recem === r.id ? recemCor : 'bg-sv-chao'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="font-placa text-[21px] font-extrabold uppercase leading-none tracking-[0.03em] [overflow-wrap:anywhere]">
                      {r.name}
                    </span>
                    <span className={codigo} title="Código da região">
                      {r.code || '—'}
                    </span>
                    {chave(g) !== chave(r.name) && (
                      <span className="inline-flex h-[22px] items-center rounded-[3px] border-[1.5px] border-sv-tinta-3 px-[7px] font-placa text-[12px] font-bold uppercase tracking-[0.06em] text-sv-tinta-2">
                        {g}
                      </span>
                    )}
                    {!ativo(r) && <span className={etiqueta}>desativada</span>}
                    <span className="text-[13px] text-sv-tinta-2 tabular-nums">{plural(nTotal, 'sede', 'sedes')}</span>
                    {admin && pessoas && soAdminVeRegiao(pessoas, r.id, regioes, sedes) && <SoAdmin />}
                    <span className="ml-auto flex flex-wrap items-center gap-1.5 max-md:ml-0">
                      {podeCriarSede(r.id) && (
                        <button type="button" className={acaoPequena} aria-label={`Nova sede em ${r.name}`} onClick={() => abrirSede({ regionId: r.id })}>
                          <AdicionarIcon size={14} />
                          Sede aqui
                        </button>
                      )}
                      {admin && (
                        <button
                          type="button"
                          className={acaoPequena}
                          aria-label={`Editar ${daRegiao(r)}`}
                          onClick={() => setModal({ tipo: 'regiao', id: r.id })}
                        >
                          Editar região
                        </button>
                      )}
                    </span>
                  </div>
                </th>
              </tr>
              {lista.length > 0 ? (
                lista.map(s => {
                  const fundo = recem === s.id ? recemCor : 'bg-sv-placa';
                  const nomeIgual = !s.name || chave(s.name) === chave(s.code);
                  return (
                    <tr
                      key={s.id}
                      data-sede={s.id}
                      className={`group max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:items-center max-md:border-b max-md:border-sv-regua ${fundo} ${
                        admin ? 'cursor-pointer' : ''
                      }`}
                      onClick={admin ? () => setModal({ tipo: 'sede', id: s.id }) : undefined}
                    >
                      <td
                        className={`${celula(fundo)} h-[38px] w-[110px] whitespace-nowrap pl-[18px] font-placa text-[17px] font-bold tracking-[0.03em] max-md:pl-3 max-md:pt-2`}
                      >
                        {s.code || '—'}
                      </td>
                      <td className={`${celula(fundo)} w-[260px] font-medium max-md:w-auto max-md:pt-2`}>
                        <span className="inline-flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                          {nomeIgual ? (
                            <span className="text-[13px] font-normal text-sv-tinta-2" title="O nome cadastrado é igual ao código">
                              igual ao código
                            </span>
                          ) : (
                            s.name
                          )}
                          {!ativo(s) && <span className={etiqueta}>desativada</span>}
                          {admin && pessoas && soAdminVeSede(pessoas, s, regioes, sedes) && <SoAdmin />}
                        </span>
                      </td>
                      <td className={`${celula(fundo)} max-md:col-span-3 max-md:px-3 max-md:pb-1.5 ${(s.aliases || []).length ? '' : 'max-md:hidden'}`}>
                        {(s.aliases || []).length ? (
                          <span className="inline-flex flex-wrap items-center gap-1 py-1.5">
                            {(s.aliases || []).map(a => (
                              <span key={a} className={apelido}>
                                {a}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="text-[13px] text-sv-tinta-2">nenhum</span>
                        )}
                      </td>
                      <td className={`${celula(fundo)} w-[1%] whitespace-nowrap pr-3.5 text-right max-md:col-start-3 max-md:row-start-1 max-md:pr-2 max-md:pt-2`}>
                        {admin && (
                          <button
                            type="button"
                            className={linhaBtn}
                            aria-label={`Editar a sede ${s.code || s.name}`}
                            onClick={event => {
                              event.stopPropagation();
                              setModal({ tipo: 'sede', id: s.id });
                            }}
                          >
                            Editar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={4} className="h-11 border-b border-sv-regua bg-sv-placa px-[18px] text-[13.5px] text-sv-tinta-2 max-md:px-3">
                    Nenhuma sede nesta região.{' '}
                    {podeCriarSede(r.id) && (
                      <button type="button" className={linkBotao} onClick={() => abrirSede({ regionId: r.id })}>
                        Criar a primeira
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
    );
  };

  const original = modal?.id ? (modal.tipo === 'sede' ? sedes : regioes).find(x => x.id === modal.id) : undefined;

  return (
    <div ref={raizRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <BuscaDaMoldura
        inputRef={buscaRef}
        value={busca}
        onChange={event => {
          setBusca(event.target.value);
          setRecem(null);
        }}
        placeholder="Buscar sede: código, nome ou apelido"
        aria-label="Buscar sede por código, nome, apelido ou região"
      />

      <div role="toolbar" aria-label="Filtrar sedes e criar" className={barraDaAba}>
        <button
          type="button"
          className={`${placaFiltro} ${termo ? 'opacity-45' : ''}`}
          aria-pressed={!termo && grupos.length === 0}
          disabled={bloqueado || regioes.length === 0}
          onClick={() => setGrupos([])}
        >
          Todas as sedes
          <span className={numeroDaPlaca}>{bloqueado ? '' : daOperacao('todas')}</span>
        </button>
        {(Object.keys(GRUPO) as Grupo[]).map(g => (
          <button
            key={g}
            type="button"
            className={`${placaFiltro} ${termo ? 'opacity-45' : ''}`}
            aria-pressed={!termo && grupos.includes(g)}
            disabled={bloqueado || regioes.length === 0}
            onClick={() => alternarGrupo(g)}
          >
            {GRUPO[g]}
            <span className={numeroDaPlaca}>{bloqueado ? '' : daOperacao(g)}</span>
          </button>
        ))}
        <button
          type="button"
          className={`${botaoIcone} min-h-8 min-w-8`}
          aria-label="Recarregar sedes e regiões"
          title="Recarregar"
          disabled={carga === 'carregando'}
          onClick={() => void carregar()}
        >
          <AtualizarIcon size={16} />
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1.5 max-md:ml-0">
          <button type="button" className={acao} disabled={bloqueado} onClick={() => setModal({ tipo: 'regiao' })}>
            <AdicionarIcon size={16} />
            Nova região
          </button>
          <button
            type="button"
            className={acaoPrincipal}
            disabled={bloqueado || regioesDoSeletor.length === 0}
            title={
              bloqueado
                ? undefined
                : regioes.length === 0
                  ? 'Crie uma região antes'
                  : regioesDoSeletor.length === 0
                    ? 'Você só cria sede em região que tem inteira no cadastro'
                    : undefined
            }
            onClick={() => abrirSede({ regionId: grupos.length === 1 && grupos[0] === 'universidade' ? 'universidade' : undefined })}
          >
            <AdicionarIcon size={16} />
            Nova sede
          </button>
        </div>
      </div>

      <div aria-live="polite">
        {termo && carga === 'ok' ? (
          <div className={faixa}>
            <BuscarIcon size={16} className="mt-0.5 shrink-0" />
            <span>
              Buscando <b className="font-semibold text-sv-tinta">“{termo}”</b> em código, nome, apelido e região:{' '}
              <span className="tabular-nums">{plural(nResultados, 'sede', 'sedes')}</span> ·{' '}
              <button
                type="button"
                className={linkBotao}
                onClick={() => {
                  setBusca('');
                  buscaRef.current?.focus();
                }}
              >
                limpar busca
              </button>
            </span>
          </div>
        ) : (
          !admin &&
          carga === 'ok' && (
            <div className={faixa}>
              <CadeadoIcon size={16} className="mt-0.5 shrink-0" />
              <span>
                Você cria sedes e regiões. <b className="font-semibold text-sv-tinta">Editar e excluir é do Admin</b>: nome, código e região
                decidem quem vê as OS.
              </span>
            </div>
          )
        )}
      </div>

      <div ref={listaRef} tabIndex={-1} className="min-h-0 flex-1 overflow-auto pb-6" aria-label="Regiões e sedes">
        {corpo()}
      </div>

      <div className="flex h-[30px] shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-sv-regua px-[18px] text-[12px] text-sv-tinta-2 max-md:hidden">
        {[
          ['CTRL K', 'busca'],
          ['N', 'nova sede'],
          ['ESC', 'fecha o modal'],
        ].map(([tecla, oQue]) => (
          <span key={oQue} className="inline-flex items-center gap-1">
            <kbd className="rounded-[2px] border-[1.5px] border-sv-tinta-3 px-1 font-placa text-[11px] font-bold text-sv-tinta">{tecla}</kbd> {oQue}
          </span>
        ))}
      </div>

      <div
        className={`absolute bottom-11 left-[18px] z-20 flex min-h-11 max-w-[calc(100%-36px)] items-center gap-2.5 rounded-[3px] py-2 pl-3.5 pr-3 text-[14px] shadow-[0_6px_18px_var(--sv-sombra)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none max-md:bottom-3 max-md:left-3 ${
          aviso?.erro ? 'border-2 border-sv-vermelho bg-sv-placa text-sv-tinta' : 'bg-sv-tinta text-sv-chao'
        } ${aviso ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}`}
      >
        {aviso &&
          (aviso.erro ? (
            <AlertaCirculoIcon size={16} className="shrink-0 text-sv-vermelho" />
          ) : (
            <OkIcon size={16} className="shrink-0 text-sv-amarelo" />
          ))}
        <span role="status" className={aviso ? '' : 'sr-only'}>
          {aviso?.texto}
        </span>
      </div>

      {modal && (
        <ModalTerritorio
          key={`${modal.tipo}:${modal.id || 'novo'}`}
          pedido={modal}
          original={original}
          regioesDoSeletor={
            // Editando, a região atual entra mesmo desativada: senão o seletor trocaria calado.
            original && modal.tipo === 'sede' && !regioesDoSeletor.some(r => r.id === (original as CatalogSite).regionId)
              ? [...regioesDoSeletor, ...regioes.filter(r => r.id === (original as CatalogSite).regionId)]
              : regioesDoSeletor
          }
          regioes={regioes}
          sedes={sedes}
          pessoas={pessoas}
          admin={admin}
          voce={voce}
          onSalvar={salvar}
          onExcluir={admin ? pedirExclusao : undefined}
          onAbrirAcessos={
            onAbrirAcessos
              ? () => {
                  setModal(null);
                  onAbrirAcessos();
                }
              : undefined
          }
          onFechar={() => setModal(null)}
        />
      )}
      {confirmar && (
        <ModalConfirmar
          titulo={confirmar.titulo}
          rotulo={confirmar.rotulo}
          verboDoErro="Não excluiu."
          onConfirmar={confirmar.fazer}
          onFechar={() => setConfirmar(null)}
        >
          {confirmar.corpo}
        </ModalConfirmar>
      )}
    </div>
  );
}
