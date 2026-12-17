import { useNovidadesDaTela } from '../../novidades/estado';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AdicionarIcon,
  AlertaCirculoIcon,
  AtualizarIcon,
  CarregandoIcon,
  FiltrosIcon,
  LixeiraIcon,
  OkIcon,
  SetaBaixoIcon,
} from '../../components/icons/src';
import { BuscaDaMoldura } from '../../components/sv/Moldura';
import { acao, acaoPrincipal, botaoIcone, linkBotao, numeroDaPlaca, placaLeve } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useAtalhosDaLista } from '../../hooks/useAtalhosDaLista';
import {
  deleteCatalogEntry,
  fetchCatalog,
  saveCatalogEntry,
  type CatalogMacroService,
  type CatalogServiceItem,
} from '../../services/catalogApi';
import { mensagemDeErro } from '../../utils/errorMessage';
import { nomeDaEntidade } from '../configuracoes/modalDeCatalogo';
import { ativo, emDuasColunas, gruposVisiveis, parecidos } from './lista';
import { ModalConfirmar } from '../../components/sv/ModalConfirmar';
import { ModalDoItem, type ItemDoModal, type TipoDoItem } from './ModalDoItem';

/**
 * CATÁLOGO TÉCNICO (F3.7): macroserviços e os serviços de cada um, a dupla que classifica
 * a OS. Tela própria na barra do topo, para Admin e Gestor (as flags que abriam a aba de
 * Configurações). Desenho: `.impeccable/prototipo/catalogo.html`, 2ª versão, aprovada
 * pelo dono em 04/12.
 *
 * Decisões do dono que esta tela carrega:
 *  · MATERIAIS ESCONDIDOS: nenhuma tela os consome. Continuam no banco, e editar um
 *    serviço devolve ao servidor os materiais sugeridos e o código que ele já tinha;
 *  · desativar SERVIÇO é na hora, com "Desfazer" (só sai dos seletores, volta num
 *    clique); desativar MACROSERVIÇO pede confirmação, porque leva junto da escolha
 *    todos os serviços dele;
 *  · criar e editar em modal (o que crescia na tela vira modal).
 *
 * Quem decide é o servidor (`api/catalog.js`): Admin e Gestor mexem igual no catálogo
 * técnico. Esconder a tela de quem não é dos dois é conforto, não segurança.
 *
 * ⚠️ A RESPOSTA DO POST É O CATÁLOGO ATIVO (é o que a criação rápida da OS consome).
 * Trocar a lista por ela faria o item recém-desativado sumir da tela que o desativou;
 * aqui entra só o `record` que o servidor gravou, no lugar do item de mesmo id.
 */
type Carga = 'carregando' | 'ok' | 'falha';
type Item = CatalogMacroService | CatalogServiceItem;

interface Confirmar {
  titulo: string;
  corpo: ReactNode;
  rotulo: ReactNode;
  verboDoErro: string;
  fazer: () => Promise<string | void>;
  emVezDisso?: { rotulo: string; fazer: () => void };
}

interface Aviso {
  texto: string;
  erro?: boolean;
  /** Devolve `false` se não começou (outra gravação da lista em andamento): o botão fica. */
  desfazer?: () => boolean;
  /** Uma ação pedida durante outra gravação: dita junto, sem apagar o "Desfazer". */
  espera?: boolean;
}

const ESPERA = 'Espere a gravação anterior terminar e tente de novo.';

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * O que volta ao servidor ao editar ou (des)ativar: o item inteiro, como ele está. O
 * `id` explícito faz o servidor gravar no MESMO documento (`upsertCatalogEntry`), e o
 * `active` explícito impede que salvar um item desativado o reative calado.
 */
const registroDoMacro = (m: CatalogMacroService, mudou: Partial<CatalogMacroService>) => ({
  id: m.id,
  code: m.code || '',
  name: m.name,
  active: ativo(m),
  ...mudou,
});
const registroDoServico = (s: CatalogServiceItem, mudou: Partial<CatalogServiceItem>) => ({
  id: s.id,
  code: s.code || '',
  name: s.name,
  macroServiceId: s.macroServiceId,
  suggestedMaterialIds: s.suggestedMaterialIds || [],
  active: ativo(s),
  ...mudou,
});

// Classes desta tela que não existem em `denso.ts` (do protótipo: `.acao.peq`, `.linha-btn`, `.etq`).
const base = 'active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-wait aria-disabled:opacity-60';
const acaoPequena = `inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-[1.5px] border-sv-regua-forte bg-sv-placa px-[9px] font-placa text-[12.5px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao ${base}`;
const linhaBtn = `inline-flex min-h-7 items-center gap-1 rounded-[3px] border-0 bg-transparent px-2 font-semibold text-sv-azul underline underline-offset-[3px] hover:bg-sv-chao ${base}`;
const linhaBtnCalmo = `inline-flex min-h-7 items-center gap-1 rounded-[3px] border-0 bg-transparent px-2 font-semibold text-sv-tinta-2 underline underline-offset-[3px] hover:bg-sv-chao hover:text-sv-tinta ${base}`;
const etiqueta = 'rounded-[2px] border-[1.5px] border-dashed border-sv-tinta-3 px-[5px] py-px font-placa text-[11px] font-bold uppercase leading-normal tracking-[0.08em] text-sv-tinta-2';
const vazio = 'grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2 max-md:px-3';
const recemCor = 'bg-[color-mix(in_srgb,var(--sv-amarelo)_22%,var(--sv-placa))]';

export function CatalogoView() {
  const { currentUser } = useApp();
  const canAccess = currentUser?.role === 'Admin' || currentUser?.role === 'Gestor';

  const [macros, setMacros] = useState<CatalogMacroService[]>([]);
  const [servicos, setServicos] = useState<CatalogServiceItem[]>([]);
  const [carga, setCarga] = useState<Carga>('carregando');
  const [busca, setBusca] = useState('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const [desativados, setDesativados] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [modal, setModal] = useState<ItemDoModal | null>(null);
  const [confirmar, setConfirmar] = useState<Confirmar | null>(null);
  /** O item que a lista está gravando (desativar/reativar): o botão dele mostra que está indo. */
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [recem, setRecem] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const raizRef = useRef<HTMLDivElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const botaoMenuRef = useRef<HTMLButtonElement>(null);
  const avisoRef = useRef<HTMLDivElement>(null);
  /** A chave do item que a lista está gravando agora, ou `null`. */
  const emCurso = useRef<string | null>(null);
  const geracao = useRef(0);
  const relogio = useRef<number | undefined>(undefined);
  const duracao = useRef(3200);
  // O "Desfazer" pode ser clicado depois de outras gravações: lê o item como está AGORA.
  const atual = useRef({ macros, servicos });
  useEffect(() => {
    atual.current = { macros, servicos };
  });

  // ── Depois de gravar: para onde vai o foco e o que entra na tela ────────────────
  // ⚠️ Num efeito, e não logo após o `set`: o modal que fecha devolve o foco a quem o
  // abriu na limpeza dele, que roda antes dos efeitos do mesmo commit. Daqui o foco
  // vai para onde a ação levou (o "Desfazer", o "Reativar") por cima disso.
  const depoisRef = useRef<{ seletor: string; focar: boolean } | null>(null);
  const [, setTique] = useState(0);
  const depois = (seletor: string, focar: boolean) => {
    depoisRef.current = { seletor, focar };
    setTique(n => n + 1);
  };
  useEffect(() => {
    const d = depoisRef.current;
    if (!d) return;
    depoisRef.current = null;
    const alvo = raizRef.current?.querySelector<HTMLElement>(d.seletor);
    alvo?.scrollIntoView({ block: 'nearest' });
    if (d.focar) (alvo || listaRef.current)?.focus({ preventScroll: true });
  });

  // ── Aviso (some sozinho; com "Desfazer", fica 8 s e para enquanto o mouse ou o foco estão nele)
  const esconderAviso = () => {
    window.clearTimeout(relogio.current);
    if (avisoRef.current?.contains(document.activeElement)) listaRef.current?.focus({ preventScroll: true });
    setAviso(null);
  };
  const contar = () => {
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(esconderAviso, duracao.current);
  };
  const avisar = (novo: Aviso) => {
    duracao.current = novo.desfazer ? 8000 : novo.erro ? 5000 : 3200;
    setAviso(novo);
    contar();
  };
  useEffect(() => () => window.clearTimeout(relogio.current), []);

  // ── Dados ─────────────────────────────────────────────────────────────────────
  const carregar = async () => {
    const minha = ++geracao.current;
    setCarga('carregando');
    try {
      // Só esta tela (e a aba antiga de Configurações) pede os desativados: é aqui que se reativa.
      const catalogo = await fetchCatalog({ incluirInativos: true });
      if (minha !== geracao.current) return;
      setMacros(catalogo.macroServices);
      setServicos(catalogo.serviceCatalog);
      setCarga('ok');
    } catch {
      if (minha === geracao.current) setCarga('falha');
    }
  };

  useEffect(() => {
    // Carga única ao abrir a tela.
    if (canAccess) void carregar();
  }, [canAccess]);

  const aplicar = (tipo: TipoDoItem, salvo: Item) => {
    const juntar = <T extends Item>(lista: T[]) =>
      lista.some(x => x.id === salvo.id) ? lista.map(x => (x.id === salvo.id ? ({ ...x, ...salvo } as T) : x)) : [...lista, salvo as T];
    if (tipo === 'macroServices') setMacros(juntar);
    else setServicos(juntar);
  };

  /** Grava e põe na tela o que o servidor gravou. Lança o erro para quem chamou dizer onde. */
  const gravar = async (tipo: TipoDoItem, registro: Record<string, unknown>) => {
    const resposta = await saveCatalogEntry(tipo, registro);
    const salvo = { ...registro, ...(resposta.record || {}) } as unknown as Item;
    aplicar(tipo, salvo);
    return salvo;
  };

  /** Liga ou desliga um item pela lista. Devolve a mensagem de erro, se não gravou. */
  const alternar = async (tipo: TipoDoItem, item: Item, ligar: boolean): Promise<string | void> => {
    try {
      await gravar(
        tipo,
        tipo === 'macroServices'
          ? registroDoMacro(item as CatalogMacroService, { active: ligar })
          : registroDoServico(item as CatalogServiceItem, { active: ligar })
      );
    } catch (error) {
      return mensagemDeErro(error, ligar ? 'Falha ao reativar o item.' : 'Falha ao desativar o item.');
    }
  };

  /**
   * Uma gravação por vez a partir da lista. Devolve se começou, e decide na hora (sem
   * esperar): o "Desfazer" só some se a reativação começou de fato.
   *
   * ⚠️ O MESMO item de novo é o duplo clique, e cala. OUTRO item durante a gravação não
   * pode ser engolido calado (auditor, F3.7): a pessoa clicou e nada aconteceu. Diz para
   * esperar — sem tirar o "Desfazer" que estiver no aviso.
   */
  const naLista = (chave: string, fazer: () => Promise<void>): boolean => {
    if (emCurso.current) {
      if (emCurso.current !== chave) {
        window.clearTimeout(relogio.current);
        setAviso(atual => (atual?.desfazer ? { ...atual, espera: true } : { texto: ESPERA }));
        duracao.current = Math.max(duracao.current, 5000);
        contar();
      }
      return false;
    }
    emCurso.current = chave;
    setOcupado(chave);
    void (async () => {
      try {
        await fazer();
      } finally {
        emCurso.current = null;
        setOcupado(null);
      }
    })();
    return true;
  };

  const macroDe = (s: CatalogServiceItem) => atual.current.macros.find(m => m.id === s.macroServiceId);
  const servicosDe = (id: string) => servicos.filter(s => s.macroServiceId === id);

  // ── Ações ───────────────────────────────────────────────────────────────────
  const desativarServico = (s: CatalogServiceItem) =>
    naLista(`serviceCatalog:${s.id}`, async () => {
      const falha = await alternar('serviceCatalog', s, false);
      if (falha) return avisar({ texto: falha, erro: true });
      setRecem(null);
      avisar({ texto: `“${s.name}” desativado · saiu dos seletores`, desfazer: () => reativar('serviceCatalog', s.id, true) });
      depois('[data-desfazer]', true);
    });

  const desativarMacro = async (m: CatalogMacroService): Promise<string | void> => {
    const falha = await alternar('macroServices', m, false);
    if (falha) return falha;
    setRecem(null);
    avisar({ texto: `“${m.name}” desativado · ele e os serviços dele saíram dos seletores` });
    depois(`[data-acao="reativar:macroServices:${CSS.escape(m.id)}"]`, true);
  };

  const pedirDesativarMacro = (m: CatalogMacroService) => {
    const n = servicosDe(m.id).filter(ativo).length;
    setConfirmar({
      titulo: `Desativar “${m.name}”?`,
      corpo: (
        <>
          <p>
            Sai dos seletores de classificação.
            {n > 0 && (
              <>
                {' '}
                {n === 1 ? 'O ' : 'Os '}
                <b>{plural(n, 'serviço ativo', 'serviços ativos')}</b> dele {n === 1 ? 'sai' : 'saem'} junto da escolha, porque o
                serviço é escolhido dentro do macroserviço.
              </>
            )}
          </p>
          <p>As OS já classificadas aqui continuam mostrando o nome. Dá para reativar em “Mostrar desativados”.</p>
        </>
      ),
      rotulo: 'Desativar',
      verboDoErro: 'Não desativou.',
      fazer: async () => {
        const falha = await desativarMacro(m);
        if (falha) return falha;
        setConfirmar(null);
      },
    });
  };

  /**
   * Reativar não pede confirmação: só devolve o item aos seletores. O serviço de um macro
   * desativado leva o macro junto — sem ele, o serviço voltaria sem ter onde ser escolhido.
   */
  const reativar = (tipo: TipoDoItem, id: string, doDesfazer = false) =>
    naLista(`${tipo}:${id}`, async () => {
      const lista: Item[] = tipo === 'macroServices' ? atual.current.macros : atual.current.servicos;
      const item = lista.find(x => x.id === id);
      if (!item) return;
      // O serviço de um macro desativado: o macro volta primeiro.
      const macro = tipo === 'serviceCatalog' ? macroDe(item as CatalogServiceItem) : undefined;
      const levaMacro = Boolean(macro && !ativo(macro));
      if (macro && levaMacro) {
        const falha = await alternar('macroServices', macro, true);
        if (falha) return avisar({ texto: falha, erro: true });
      }
      const falha = await alternar(tipo, item, true);
      if (falha) {
        // ⚠️ São dois pedidos: se o do serviço falhar, o macro JÁ voltou, e o aviso diz isso.
        return avisar({
          texto: levaMacro ? `O macroserviço “${macro!.name}” já foi reativado, mas “${item.name}” não: ${falha}` : falha,
          erro: true,
        });
      }
      setRecem(id);
      setBusca('');
      avisar({ texto: doDesfazer ? `“${item.name}” voltou aos seletores` : `“${item.name}” reativado · volta aos seletores` });
      depois(`[data-acao="desativar:${tipo}:${CSS.escape(id)}"]`, true);
    });

  const salvarDoModal = async ({ name, macroServiceId }: { name: string; macroServiceId: string }): Promise<string | void> => {
    if (!modal) return;
    const { tipo, original } = modal;
    const ehServico = tipo === 'serviceCatalog';
    const antes = original
      ? (ehServico ? servicos : macros).find(x => x.id === original.id)
      : undefined;
    let registro: Record<string, unknown>;
    if (ehServico) {
      registro = antes
        ? registroDoServico(antes as CatalogServiceItem, { name, macroServiceId })
        : { id: '', code: '', name, macroServiceId, suggestedMaterialIds: [] };
    } else {
      registro = antes ? registroDoMacro(antes as CatalogMacroService, { name }) : { id: '', code: '', name };
    }
    try {
      const salvo = await gravar(tipo, registro);
      setModal(null);
      setRecem(salvo.id);
      setBusca('');
      // O serviço criado num macro fora do filtro: o macro entra no filtro, senão ele some.
      if (ehServico && marcados.length && !marcados.includes(macroServiceId)) setMarcados(atual => [...atual, macroServiceId]);
      const nomeDoMacro = macros.find(m => m.id === macroServiceId)?.name;
      avisar({
        texto: original
          ? 'Alterações salvas'
          : `${maiuscula(nomeDaEntidade(tipo))} “${name}” criado${ehServico && nomeDoMacro ? ` em ${nomeDoMacro}` : ''}`,
      });
      depois(`[data-item="${tipo}:${CSS.escape(salvo.id)}"]`, false);
    } catch (error) {
      return mensagemDeErro(error, 'O servidor não respondeu.');
    }
  };

  const pedirExclusao = () => {
    if (!modal?.original) return;
    const { tipo } = modal;
    const item = (tipo === 'serviceCatalog' ? servicos : macros).find(x => x.id === modal.original!.id);
    if (!item) return;
    const nome = nomeDaEntidade(tipo);
    setConfirmar({
      titulo: `Excluir “${item.name}” de vez?`,
      corpo: (
        <p>
          Não tem volta. Se o {nome} já foi usado, o sistema recusa e nada muda. Nesse caso, o caminho é <b>desativar</b>.
        </p>
      ),
      rotulo: (
        <>
          <LixeiraIcon size={16} />
          Excluir
        </>
      ),
      verboDoErro: 'Não excluiu.',
      fazer: async () => {
        try {
          await deleteCatalogEntry(tipo, item.id);
        } catch (error) {
          return mensagemDeErro(error, 'Falha ao excluir item do catálogo.');
        }
        if (tipo === 'macroServices') setMacros(lista => lista.filter(x => x.id !== item.id));
        else setServicos(lista => lista.filter(x => x.id !== item.id));
        setConfirmar(null);
        setModal(null);
        avisar({ texto: `“${item.name}” excluído` });
        depois('[data-nada]', true);
      },
      emVezDisso: ativo(item)
        ? {
            rotulo: 'Desativar em vez disso',
            fazer: () => {
              setConfirmar(null);
              setModal(null);
              if (tipo === 'serviceCatalog') void desativarServico(item as CatalogServiceItem);
              else void naLista(`macroServices:${item.id}`, async () => {
                const falha = await desativarMacro(item as CatalogMacroService);
                if (falha) avisar({ texto: falha, erro: true });
              });
            },
          }
        : undefined,
    });
  };

  const abrirNovo = (tipo: TipoDoItem, preset: { nome?: string; macroServiceId?: string } = {}) =>
    setModal({
      tipo,
      nome: preset.nome,
      macroServiceId: preset.macroServiceId ?? (tipo === 'serviceCatalog' && marcados.length === 1 ? marcados[0] : undefined),
    });
  const abrirEditar = (tipo: TipoDoItem, item: Item) =>
    setModal({
      tipo,
      original: {
        id: item.id,
        name: item.name,
        active: item.active,
        macroServiceId: tipo === 'serviceCatalog' ? (item as CatalogServiceItem).macroServiceId : undefined,
      },
    });

  const limparBusca = () => {
    setBusca('');
    buscaRef.current?.focus();
  };

  // ── Teclado: Ctrl K busca, N novo serviço, Esc fecha o menu ─────────────────────
  const temMacroAtivo = macros.some(ativo);
  useAtalhosDaLista({
    ativo: canAccess,
    raizRef,
    buscaRef,
    total: 0,
    travado: carga !== 'ok',
    onEscapePrimeiro: () => {
      if (!menuAberto) return false;
      setMenuAberto(false);
      botaoMenuRef.current?.focus();
      return true;
    },
    onTecla: tecla => {
      if (tecla !== 'n') return false;
      abrirNovo(temMacroAtivo ? 'serviceCatalog' : 'macroServices');
      return true;
    },
    onMover: () => {},
    onAbrir: () => {},
  });

  // Duas colunas a partir de 1600 px de largura útil (a da lista, não a da janela).
  // ⚠️ Abaixo disso a lista é UMA tabela, como antes: o cabeçalho "Serviço" fixo no topo
  // só acompanha a rolagem dentro da tabela dele, e duas empilhadas o perderiam no meio.
  const [duasColunas, setDuasColunas] = useState(false);
  useLayoutEffect(() => {
    const el = listaRef.current;
    if (!el) return;
    const medir = () => setDuasColunas(el.clientWidth >= 1600);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [canAccess]);

  // O menu de macroserviços fecha ao clicar fora dele.
  useEffect(() => {
    if (!menuAberto) return;
    const fora = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [menuAberto]);

  const termo = busca.trim();
  const grupos = useMemo(
    () => gruposVisiveis(macros, servicos, { busca, macros: marcados, desativados }),
    [macros, servicos, busca, marcados, desativados]
  );

  useNovidadesDaTela('catalogo', canAccess && carga === 'ok');

  if (!canAccess) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta">
        <div className={vazio}>
          <h1 className="text-[18px] font-semibold text-sv-tinta">O catálogo técnico é do Admin e do Gestor.</h1>
          <p>
            Seu perfil{currentUser?.role ? ` (${currentUser.role === 'Usuario' ? 'Usuário' : currentUser.role})` : ''} vê a
            classificação das OS, mas não muda os itens do catálogo.
          </p>
        </div>
      </div>
    );
  }

  // ── Desenho ──────────────────────────────────────────────────────────────────
  const bloqueado = carga !== 'ok';
  const macroAtivoIds = new Set(macros.filter(ativo).map(m => m.id));
  const nServicos = servicos.filter(s => ativo(s) && macroAtivoIds.has(s.macroServiceId)).length;
  const nInativos = macros.filter(m => !ativo(m)).length + servicos.filter(s => !ativo(s)).length;
  const nResultados = grupos.reduce((t, g) => t + g.servicos.length, 0);

  const botoesDoItem = (tipo: TipoDoItem, item: Item) => {
    const nome = nomeDaEntidade(tipo);
    const indo = ocupado === `${tipo}:${item.id}`;
    return (
      <>
        <button
          type="button"
          className={linhaBtn}
          data-acao={`editar:${tipo}:${item.id}`}
          aria-label={`Editar ${nome} ${item.name}`}
          onClick={event => {
            event.stopPropagation();
            abrirEditar(tipo, item);
          }}
        >
          Editar
        </button>
        {ativo(item) ? (
          <button
            type="button"
            className={linhaBtnCalmo}
            data-acao={`desativar:${tipo}:${item.id}`}
            aria-label={`Desativar ${nome} ${item.name}`}
            aria-disabled={indo || undefined}
            onClick={event => {
              event.stopPropagation();
              if (tipo === 'serviceCatalog') void desativarServico(item as CatalogServiceItem);
              else pedirDesativarMacro(item as CatalogMacroService);
            }}
          >
            {indo && <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />}
            Desativar
          </button>
        ) : (
          <button
            type="button"
            className={linhaBtn}
            data-acao={`reativar:${tipo}:${item.id}`}
            aria-label={`Reativar ${nome} ${item.name}`}
            aria-disabled={indo || undefined}
            onClick={event => {
              event.stopPropagation();
              void reativar(tipo, item.id);
            }}
          >
            {indo && <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />}
            Reativar
          </button>
        )}
      </>
    );
  };

  const corpo = () => {
    if (carga === 'carregando') {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-11 text-[15px] text-sv-tinta-2 max-md:px-3">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando o catálogo…
        </div>
      );
    }
    if (carga === 'falha') {
      return (
        <div role="alert" className={vazio}>
          <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />O catálogo não carregou.
          </b>
          <span>
            Nada foi alterado. Enquanto não carrega, criar e editar ficam travados, para não gravar por cima do que já existe.
          </span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void carregar()}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (macros.length === 0) {
      return (
        <div className={vazio}>
          <b className="text-[18px] text-sv-tinta">Nenhum macroserviço cadastrado.</b>
          <span>
            Comece pelos macroserviços (Hidráulica, Elétrica, Coberta e Fachada…). Os serviços ficam dentro deles, e é essa dupla
            que classifica a OS.
          </span>
          <button type="button" className={`${acaoPrincipal} mt-2`} onClick={() => abrirNovo('macroServices')}>
            <AdicionarIcon size={16} />
            Novo macroserviço
          </button>
        </div>
      );
    }
    if (grupos.length === 0) {
      if (!termo) {
        return (
          <div className={vazio}>
            <b className="text-[18px] text-sv-tinta">Nada neste filtro.</b>
            <span>Tire o filtro de macroserviço ou ligue “Mostrar desativados”.</span>
          </div>
        );
      }
      const lista = parecidos(termo, servicos);
      return (
        <div className={vazio}>
          <b className="text-[18px] text-sv-tinta">Nenhum serviço com “{termo}”.</b>
          <span>Procurei no nome dos serviços e dos macroserviços, inclusive desativados.</span>
          {lista.length > 0 ? (
            <section aria-labelledby="catalogo-parecidos" className="mt-1.5 w-full max-w-[640px] rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa">
              <h2 id="catalogo-parecidos" className="border-b border-sv-regua px-3 py-2 text-[14px] font-semibold text-sv-tinta">
                Parecidos: confira antes de criar
              </h2>
              <ul className="m-0 list-none p-0">
                {lista.map(s => {
                  const m = macros.find(x => x.id === s.macroServiceId);
                  const usavel = ativo(s) && (!m || ativo(m));
                  return (
                    <li key={s.id} className="flex min-h-10 flex-wrap items-center gap-x-2.5 border-b border-sv-regua py-1 pl-3 pr-2 text-[14px] last:border-b-0">
                      <span className="text-sv-tinta">{s.name}</span>
                      <span className="text-[13px]">{m?.name}</span>
                      {!usavel && <span className={etiqueta}>desativado</span>}
                      <span className="ml-auto">
                        {ativo(s) ? (
                          <button type="button" className={linhaBtn} aria-label={`Abrir ${s.name}`} onClick={() => abrirEditar('serviceCatalog', s)}>
                            Abrir
                          </button>
                        ) : (
                          <button type="button" className={linhaBtn} aria-label={`Reativar ${s.name}`} onClick={() => void reativar('serviceCatalog', s.id)}>
                            Reativar
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : (
            <span>Nenhum serviço parecido.</span>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={acao} onClick={limparBusca}>
              Limpar busca
            </button>
            <button
              type="button"
              className={acaoPrincipal}
              disabled={!temMacroAtivo}
              onClick={() => abrirNovo('serviceCatalog', { nome: termo })}
            >
              <AdicionarIcon size={16} />
              {lista.length ? 'Nenhum serve: criar' : 'Criar'} serviço “{termo}”
            </button>
          </div>
        </div>
      );
    }

    const celula = (fundo: string) =>
      `border-b border-sv-regua px-2 align-middle ${fundo} group-hover:bg-[color-mix(in_srgb,var(--sv-azul-claro)_55%,var(--sv-placa))]`;

    const tabela = (blocos: typeof grupos, rotulo?: string) => (
      <table aria-label={rotulo} className="w-full max-w-[960px] border-collapse">
        <thead className="max-md:hidden">
          <tr>
            <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap border-b-2 border-sv-regua-forte bg-sv-chao pb-1.5 pl-[18px] pr-2 pt-2 text-left text-[12px] font-semibold text-sv-tinta-2">
              Serviço
            </th>
            <th scope="col" className="sticky top-0 z-[2] border-b-2 border-sv-regua-forte bg-sv-chao">
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        {blocos.map(({ macro: m, servicos: lista }) => {
          const nAtivos = servicosDe(m.id).filter(ativo).length;
          const idDoGrupo = `catalogo-grupo-${m.id}`;
          return (
            <tbody key={m.id} aria-labelledby={idDoGrupo}>
              <tr>
                <th
                  colSpan={2}
                  scope="rowgroup"
                  id={idDoGrupo}
                  data-item={`macroServices:${m.id}`}
                  className={`border-b-2 border-sv-regua-forte pb-2 pl-[18px] pr-3.5 pt-4 text-left font-normal max-md:px-3 ${recem === m.id ? recemCor : 'bg-sv-chao'}`}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span
                      className={`font-placa text-[21px] font-extrabold uppercase leading-none tracking-[0.03em] [overflow-wrap:anywhere] ${
                        ativo(m) ? '' : 'text-sv-tinta-2 line-through decoration-2'
                      }`}
                    >
                      {m.name}
                    </span>
                    {!ativo(m) && <span className={etiqueta}>desativado</span>}
                    <span className="text-[13px] text-sv-tinta-2 tabular-nums">{plural(nAtivos, 'serviço ativo', 'serviços ativos')}</span>
                    <span className="ml-auto flex flex-wrap items-center gap-1.5 max-md:ml-0">
                      {ativo(m) && (
                        <button
                          type="button"
                          className={acaoPequena}
                          aria-label={`Novo serviço em ${m.name}`}
                          onClick={() => abrirNovo('serviceCatalog', { macroServiceId: m.id })}
                        >
                          <AdicionarIcon size={14} />
                          Serviço aqui
                        </button>
                      )}
                      {botoesDoItem('macroServices', m)}
                    </span>
                  </div>
                </th>
              </tr>
              {lista.length > 0 ? (
                lista.map(s => {
                  const usavel = ativo(s) && ativo(m);
                  return (
                    <tr
                      key={s.id}
                      data-item={`serviceCatalog:${s.id}`}
                      className="group cursor-pointer"
                      onClick={() => abrirEditar('serviceCatalog', s)}
                    >
                      <td className={`${celula(recem === s.id ? recemCor : 'bg-sv-placa')} h-[38px] pl-[18px] font-medium max-md:py-2 max-md:pl-3 ${usavel ? '' : 'text-sv-tinta-2'}`}>
                        <span className="inline-flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                          {s.name}
                          {!ativo(s) && <span className={etiqueta}>desativado</span>}
                        </span>
                      </td>
                      <td className={`${celula(recem === s.id ? recemCor : 'bg-sv-placa')} w-[1%] whitespace-nowrap pr-3.5 text-right`}>
                        {botoesDoItem('serviceCatalog', s)}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={2} className="h-11 border-b border-sv-regua bg-sv-placa px-[18px] text-[13.5px] text-sv-tinta-2 max-md:px-3">
                    {servicosDe(m.id).length ? (
                      <>
                        Os serviços deste macroserviço estão desativados.{' '}
                        <button type="button" className={linkBotao} onClick={() => setDesativados(true)}>
                          Mostrar desativados
                        </button>
                      </>
                    ) : (
                      <>
                        Nenhum serviço neste macroserviço.{' '}
                        {ativo(m) && (
                          <button type="button" className={linkBotao} onClick={() => abrirNovo('serviceCatalog', { macroServiceId: m.id })}>
                            Criar o primeiro
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
    );

    if (!duasColunas || grupos.length < 2) return tabela(grupos);
    const [esquerda, direita] = emDuasColunas(grupos);
    const faixa = (blocos: typeof grupos) =>
      blocos.length === 1
        ? `Macroserviço ${blocos[0].macro.name}`
        : `Macroserviços de ${blocos[0].macro.name} a ${blocos[blocos.length - 1].macro.name}`;
    return (
      <div className="grid grid-cols-2 items-start gap-x-6">
        {tabela(esquerda, faixa(esquerda))}
        {tabela(direita, faixa(direita))}
      </div>
    );
  };

  const servicosNoMacro = modal?.tipo === 'macroServices' && modal.original ? servicosDe(modal.original.id).length : 0;

  return (
    <div
      ref={raizRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]"
    >
      {/* O nome da tela fica para o leitor de tela; quem vê lê o item aceso no menu do topo. */}
      <h1 className="sr-only">Catálogo técnico</h1>
      <BuscaDaMoldura
        inputRef={buscaRef}
        value={busca}
        onChange={event => {
          setBusca(event.target.value);
          setRecem(null);
        }}
        placeholder="Buscar serviço ou macroserviço"
        aria-label="Buscar serviço ou macroserviço, inclusive desativados"
      />

      <div
        role="toolbar"
        aria-label="Filtrar e criar itens do catálogo"
        className="flex flex-wrap items-center gap-1.5 border-b border-sv-regua px-[18px] py-3 max-md:px-3 max-md:py-2.5"
      >
        {!bloqueado && (
          <span className="mr-2 font-semibold tabular-nums max-md:basis-full">
            {plural(nServicos, 'serviço', 'serviços')} em {plural(macroAtivoIds.size, 'macroserviço', 'macroserviços')}
          </span>
        )}
        <div className="relative inline-flex" ref={menuRef}>
          <button
            ref={botaoMenuRef}
            type="button"
            className={placaLeve}
            aria-expanded={menuAberto}
            aria-haspopup="true"
            aria-pressed={marcados.length > 0}
            disabled={bloqueado || macros.length === 0 || Boolean(termo)}
            onClick={() => setMenuAberto(aberto => !aberto)}
          >
            <FiltrosIcon size={16} />
            Macroserviço
            {marcados.length > 0 && <span className={numeroDaPlaca}>{marcados.length}</span>}
            <SetaBaixoIcon size={16} />
          </button>
          {menuAberto && (
            <div
              role="group"
              aria-label="Filtrar por macroserviço"
              className="absolute left-0 top-[38px] z-10 grid max-h-[60vh] min-w-[250px] gap-0.5 overflow-y-auto rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2 shadow-[0_8px_20px_var(--sv-sombra)]"
            >
              {[...macros]
                .filter(m => desativados || ativo(m))
                .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
                .map((m, i) => (
                  <label key={m.id} className="flex min-h-7 items-center gap-2 rounded-[2px] px-1 text-[14px] hover:bg-sv-chao">
                    <input
                      type="checkbox"
                      autoFocus={i === 0}
                      className="h-4 w-4"
                      checked={marcados.includes(m.id)}
                      onChange={event =>
                        setMarcados(atual => (event.target.checked ? [...atual, m.id] : atual.filter(id => id !== m.id)))
                      }
                    />
                    {m.name}
                    <span className="ml-auto pl-3 text-[13px] text-sv-tinta-2 tabular-nums">
                      {servicosDe(m.id).filter(s => desativados || ativo(s)).length}
                    </span>
                  </label>
                ))}
              {marcados.length > 0 && (
                <div className="mt-1 border-t border-sv-regua pt-1.5">
                  <button type="button" className={linkBotao} onClick={() => setMarcados([])}>
                    Limpar macroserviços
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          className={placaLeve}
          aria-pressed={desativados}
          disabled={bloqueado || Boolean(termo)}
          onClick={() => setDesativados(ligado => !ligado)}
        >
          Mostrar desativados
          <span className={numeroDaPlaca}>{bloqueado ? '' : nInativos}</span>
        </button>
        <button
          type="button"
          className={`${botaoIcone} min-h-8 min-w-8`}
          aria-label="Recarregar o catálogo"
          title="Recarregar"
          disabled={carga === 'carregando'}
          onClick={() => void carregar()}
        >
          <AtualizarIcon size={16} />
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1.5 max-md:ml-0">
          <button type="button" className={acao} disabled={bloqueado} onClick={() => abrirNovo('macroServices')}>
            <AdicionarIcon size={16} />
            Novo macroserviço
          </button>
          <button
            type="button"
            className={acaoPrincipal}
            disabled={bloqueado || !temMacroAtivo}
            title={!bloqueado && !temMacroAtivo ? 'Crie um macroserviço antes: todo serviço mora num' : undefined}
            onClick={() => abrirNovo('serviceCatalog')}
          >
            <AdicionarIcon size={16} />
            Novo serviço
          </button>
        </div>
      </div>

      <div aria-live="polite">
        {termo && carga === 'ok' && (
          <div className="border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta-2 max-md:px-3">
            Buscando <b className="text-sv-tinta">“{termo}”</b> em serviços e macroserviços, inclusive desativados:{' '}
            <span className="tabular-nums">{plural(nResultados, 'resultado', 'resultados')}</span> ·{' '}
            <button type="button" className={linkBotao} onClick={limparBusca}>
              limpar busca
            </button>
          </div>
        )}
      </div>

      <div ref={listaRef} tabIndex={-1} className="min-h-0 flex-1 overflow-auto pb-6">
        {corpo()}
      </div>

      <div className="flex h-[30px] shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-sv-regua px-[18px] text-[12px] text-sv-tinta-2 max-md:hidden">
        {[
          ['CTRL K', 'busca'],
          ['N', 'novo serviço'],
          ['ESC', 'fecha o modal'],
        ].map(([tecla, oQue]) => (
          <span key={oQue} className="inline-flex items-center gap-1">
            <kbd className="rounded-[2px] border-[1.5px] border-sv-tinta-3 px-1 font-placa text-[11px] font-bold text-sv-tinta">{tecla}</kbd> {oQue}
          </span>
        ))}
      </div>

      <div
        ref={avisoRef}
        onMouseEnter={() => window.clearTimeout(relogio.current)}
        onFocus={() => window.clearTimeout(relogio.current)}
        onMouseLeave={() => aviso && contar()}
        onBlur={event => {
          if (aviso && !avisoRef.current?.contains(event.relatedTarget as Node | null)) contar();
        }}
        className={`absolute bottom-11 left-[18px] z-20 flex min-h-11 max-w-[calc(100%-36px)] items-center gap-2.5 rounded-[3px] py-2 pl-3.5 pr-2 text-[14px] shadow-[0_6px_18px_var(--sv-sombra)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none max-md:bottom-3 max-md:left-3 ${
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
          {aviso?.espera && <b className="font-semibold"> · {ESPERA}</b>}
        </span>
        {aviso?.desfazer && (
          <button
            type="button"
            data-desfazer
            className="h-[30px] shrink-0 rounded-[3px] border-[1.5px] border-sv-chao bg-transparent px-2.5 font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-chao hover:bg-sv-chao/15 [--color-roman-primary:var(--sv-chao)]"
            onClick={() => {
              // Só some se a reativação começou; senão o aviso pede para esperar e o botão fica.
              if (aviso.desfazer?.()) setAviso(atual => (atual ? { ...atual, desfazer: undefined, espera: false } : atual));
            }}
          >
            Desfazer
          </button>
        )}
      </div>

      {modal && (
        <ModalDoItem
          key={`${modal.tipo}:${modal.original?.id || 'novo'}`}
          item={modal}
          macros={macros}
          servicosNoMacro={servicosNoMacro}
          onSalvar={salvarDoModal}
          onExcluir={pedirExclusao}
          onFechar={() => setModal(null)}
        />
      )}
      {confirmar && (
        <ModalConfirmar
          titulo={confirmar.titulo}
          rotulo={confirmar.rotulo}
          verboDoErro={confirmar.verboDoErro}
          onConfirmar={confirmar.fazer}
          emVezDisso={confirmar.emVezDisso}
          onFechar={() => setConfirmar(null)}
        >
          {confirmar.corpo}
        </ModalConfirmar>
      )}
    </div>
  );
}
