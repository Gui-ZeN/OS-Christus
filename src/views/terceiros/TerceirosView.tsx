import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { slugify } from '../../../api/_lib/text.js';
import {
  AdicionarIcon,
  AlertaCirculoIcon,
  AtualizarIcon,
  AvisoIcon,
  BuscarIcon,
  CarregandoIcon,
  FecharIcon,
  FerramentaIcon,
  MaletaIcon,
  MensagemIcon,
  OkIcon,
  SetaBaixoIcon,
  SetaDireitaIcon,
} from '../../components/icons/src';
import { COMMITMENT_STATE } from '../../constants/agenda';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../hooks/useToast';
import { ApiError } from '../../services/apiClient';
import { fetchCatalog, type CatalogSite } from '../../services/catalogApi';
import { fetchCommitmentsComCobertura, type HydratedCommitment } from '../../services/commitmentsApi';
import { DirectoryVendor, fetchDirectory, upsertVendor } from '../../services/directoryApi';
import { fetchSettings, saveSettings } from '../../services/settingsApi';
import type { Ticket } from '../../types';
import { mensagemDeErro } from '../../utils/errorMessage';
import { matchesSearch } from '../../utils/search';
import { Confirmacao } from './Confirmacao';
import { tipoDoNumero } from './contato';
import {
  acao,
  acaoPrincipal,
  botaoIcone,
  linkBotao,
  modo,
  numeroDaPlaca,
  placaFiltro,
  placaFiltroAmarela,
  placaLeve,
  tag as classeTag,
} from './estilos';
import { FaixaDeEspecialidades } from './FaixaDeEspecialidades';
import { FichaDoTerceiro, linhaDaOs, quandoDaVisita, type VisitaDaFicha } from './FichaDoTerceiro';
import { FormularioDoTerceiro, type RascunhoDoTerceiro } from './FormularioDoTerceiro';
import { chaveDaEspecialidade, mesmaEspecialidade, semEspecialidade, temEspecialidade } from './especialidades';
import { osDoTerceiro, visitaDoTerceiro } from './vinculo';

/**
 * TERCEIROS — lista com a ficha ao lado, na Sinalização de Obra (12/2026).
 *
 * Desenho: `.impeccable/prototipo/terceiros.html`, aprovado pelo dono. A moldura nova
 * (barra de cima com Gestão · Financeiro · Indicadores) ainda não existe: a tela vive
 * dentro do app atual, e a busca de terceiros fica no topo dela.
 *
 * O cadastro, as especialidades compartilhadas e a propagação ao tirar uma delas são
 * os da fatia 1, com as mesmas guardas. As OS de cada terceiro saem das OS que o app
 * já carregou (o recorte de território é do servidor), pela regra de `vinculo.ts`.
 */
type Filtro = 'todos' | 'com-os' | 'incompleto';
type Ordem = 'nome' | 'os';

/** O valor de `aberto` para a ficha de cadastro. Não casa com id de terceiro (slug). */
const NOVO = ':novo';
/**
 * Lista estreita (ficha aberta num notebook de 1024px): saem Próxima visita e WhatsApp,
 * que a ficha mostra, para a tabela não rolar de lado. Medido: a 1024 a lista tem 588px
 * e pedia 716; a 1280 cabe inteira (789). No celular as linhas empilham e as duas ficam.
 */
const ESTREITA = 'md:@max-[760px]:hidden';
const RASCUNHO_VAZIO: RascunhoDoTerceiro = { name: '', email: '', contact: '', tags: [] };

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const digitos = (valor?: string) => String(valor || '').replace(/\D/g, '');
const incompleto = (v: DirectoryVendor) => !(v.email || '').trim() || !(v.contact || '').trim() || !(v.tags || []).length;
const ativo = (v: DirectoryVendor) => v.active !== false;
const porNome = (a: DirectoryVendor, b: DirectoryVendor) => a.name.localeCompare(b.name, 'pt-BR');

interface Confirmar {
  titulo: string;
  corpo: ReactNode;
  rotulo: string;
  fazer: () => Promise<void>;
}

export function TerceirosView() {
  const { currentUser, tickets, ticketsLoading, navigateTo, setActiveTicketId } = useApp();
  const canAccess = currentUser?.role === 'Admin' || currentUser?.role === 'Gestor';

  // ── Dados ────────────────────────────────────────────────────────────────────
  const [directoryVendors, setDirectoryVendors] = useState<DirectoryVendor[]>([]);
  const [vendorsLoading, setVendorsLoading] = useState(true);
  // ⚠️ Lista que não carregou não é lista vazia: remover uma tag com ela vazia não
  // propagaria para ninguém, e a tela diria "Nenhum terceiro cadastrado".
  const [vendorsLoadFailed, setVendorsLoadFailed] = useState(false);
  const [thirdPartyTags, setThirdPartyTags] = useState<string[]>([]);
  const [tagsLoading, setTagsLoading] = useState(true);
  // ⚠️ Idem para as tags: gravar com a lista vazia por falha de leitura apagaria as
  // tags de todo mundo, e salvar um terceiro filtraria as tags dele para nenhuma.
  const [tagsLoadFailed, setTagsLoadFailed] = useState(false);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const [visitas, setVisitas] = useState<{ estado: 'carregando' | 'ok' | 'falha'; lista: HydratedCommitment[]; truncado: boolean }>({
    estado: 'carregando',
    lista: [],
    truncado: false,
  });

  // ── Tela ─────────────────────────────────────────────────────────────────────
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [especialidadesEscolhidas, setEspecialidadesEscolhidas] = useState<string[]>([]);
  const [inativos, setInativos] = useState(false);
  const [ordem, setOrdem] = useState<Ordem>('nome');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);
  const [rascunhoNovo, setRascunhoNovo] = useState<RascunhoDoTerceiro>(RASCUNHO_VAZIO);
  const [foco, setFoco] = useState(0);
  const [faixaAberta, setFaixaAberta] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erroForm, setErroForm] = useState<{ campo: 'nome' | 'geral'; conteudo: ReactNode } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [confirmar, setConfirmar] = useState<Confirmar | null>(null);
  const { toast, showToast } = useToast(2800);
  const [toastErro, setToastErro] = useState(false);
  const buscaRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const botaoEspRef = useRef<HTMLButtonElement>(null);
  const botaoFaixaRef = useRef<HTMLButtonElement>(null);
  const gravandoAtivo = useRef(false);

  const avisar = (mensagem: string, comoErro = false) => {
    setToastErro(comoErro);
    showToast(mensagem, comoErro ? 5000 : 2800);
  };

  const loadVendors = async () => {
    setVendorsLoading(true);
    try {
      const directory = await fetchDirectory();
      setDirectoryVendors([...(directory.vendors || [])].sort(porNome));
      setVendorsLoadFailed(false);
    } catch {
      setVendorsLoadFailed(true);
    } finally {
      setVendorsLoading(false);
    }
  };

  // O /api/settings não tem leitura parcial: as tags vêm junto com os templates.
  const loadTags = async () => {
    setTagsLoading(true);
    try {
      const remote = await fetchSettings();
      setThirdPartyTags(
        Array.isArray(remote.thirdPartyTags?.tags)
          ? remote.thirdPartyTags!.tags.map(item => String(item || '').trim()).filter(Boolean)
          : []
      );
      setTagsLoadFailed(false);
    } catch {
      setTagsLoadFailed(true);
    } finally {
      setTagsLoading(false);
    }
  };

  const recarregar = () => {
    setErro(null);
    void loadVendors();
    void loadTags();
  };

  useEffect(() => {
    if (!canAccess) return;
    recarregar();
    let vivo = true;
    // A sigla da sede como a Gestão mostra; sem catálogo, cai no nome gravado na OS.
    void fetchCatalog()
      .then(catalogo => vivo && setSites(catalogo.sites))
      .catch(() => {});
    // Uma leitura só, para a coluna da lista e para as fichas.
    void fetchCommitmentsComCobertura()
      .then(r => vivo && setVisitas({ estado: 'ok', lista: r.commitments, truncado: Boolean(r.cobertura?.truncado) }))
      .catch(() => vivo && setVisitas({ estado: 'falha', lista: [], truncado: false }));
    return () => {
      vivo = false;
    };
    // Carga única ao abrir a tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccess]);

  // ── O que cada terceiro tem ──────────────────────────────────────────────────
  const osCarregando = ticketsLoading && tickets.length === 0;
  const osPorTerceiro = useMemo(() => {
    const mapa = new Map<string, { abertas: Ticket[]; encerradas: Ticket[]; completo: boolean }>();
    for (const v of directoryVendors) mapa.set(v.id, osDoTerceiro(tickets, v));
    return mapa;
  }, [tickets, directoryVendors]);
  const nAbertas = (v: DirectoryVendor) => osPorTerceiro.get(v.id)?.abertas.length ?? 0;
  /** Sem e-mail e com OS antiga no recorte: a contagem não é a verdade inteira. */
  const naoSabe = (v: DirectoryVendor) => osPorTerceiro.get(v.id)?.completo === false;

  const visitasMarcadas = useMemo(
    () =>
      visitas.lista
        .filter(c => c.effectiveState === COMMITMENT_STATE.SCHEDULED)
        .sort((a, b) => a.startAt.getTime() - b.startAt.getTime()),
    [visitas.lista]
  );
  const visitasDe = (v: DirectoryVendor) => visitasMarcadas.filter(c => visitaDoTerceiro(c, v));

  const especialidadesEmUso = (especialidade: string, somenteAtivos = false) =>
    directoryVendors.filter(
      v => (!somenteAtivos || ativo(v)) && temEspecialidade(v.tags, especialidade)
    );

  // ── Recorte da lista ─────────────────────────────────────────────────────────
  const termo = busca.trim();
  const linhas = useMemo(() => {
    // Lidos do mapa aqui dentro, e não pelas funções do corpo do componente, que
    // nascem a cada render e obrigariam o memo a recalcular sempre.
    const nAbertas = (v: DirectoryVendor) => osPorTerceiro.get(v.id)?.abertas.length ?? 0;
    const naoSabe = (v: DirectoryVendor) => osPorTerceiro.get(v.id)?.completo === false;
    let base: DirectoryVendor[];
    if (termo) {
      // Como na Gestão: a busca ignora os filtros e procura também nos inativos.
      const termoDigitos = digitos(termo);
      base = directoryVendors.filter(
        v =>
          matchesSearch(`${v.name} ${v.email || ''}`, termo) ||
          (termoDigitos.length >= 3 && digitos(v.contact).includes(termoDigitos))
      );
    } else {
      base = directoryVendors.filter(v => inativos || ativo(v));
      if (filtro === 'com-os') base = base.filter(v => nAbertas(v) > 0);
      if (filtro === 'incompleto') base = base.filter(incompleto);
      if (especialidadesEscolhidas.length) {
        base = base.filter(v => especialidadesEscolhidas.some(e => temEspecialidade(v.tags, e)));
      }
    }
    return [...base].sort(
      (a, b) =>
        Number(ativo(b)) - Number(ativo(a)) ||
        (ordem === 'os' ? nAbertas(b) - nAbertas(a) || Number(naoSabe(a)) - Number(naoSabe(b)) : 0) ||
        porNome(a, b)
    );
  }, [directoryVendors, termo, inativos, filtro, especialidadesEscolhidas, ordem, osPorTerceiro]);

  const focoNaLista = Math.min(foco, Math.max(linhas.length - 1, 0));
  const aberta = aberto && aberto !== NOVO ? directoryVendors.find(v => v.id === aberto) || null : null;
  const fichaAberta = aberto === NOVO || Boolean(aberta);

  // ── Ações ────────────────────────────────────────────────────────────────────
  const abrir = (id: string) => {
    setErroForm(null);
    setAberto(id);
  };
  const abrirNovo = (nome = '') => {
    setErroForm(null);
    setRascunhoNovo({ ...RASCUNHO_VAZIO, name: nome });
    setAberto(NOVO);
  };
  const fechar = () => {
    const id = aberto;
    setAberto(null);
    setErroForm(null);
    // O foco volta para a linha de onde a ficha saiu, não para o topo da página.
    requestAnimationFrame(() => {
      const alvo = id && id !== NOVO ? document.querySelector<HTMLElement>(`[data-terceiro="${CSS.escape(id)}"]`) : null;
      (alvo || buscaRef.current)?.focus();
    });
  };

  const limparBusca = () => {
    setBusca('');
    setFoco(0);
    buscaRef.current?.focus();
  };

  const abrirOs = (id: string) => {
    setActiveTicketId(id);
    navigateTo('inbox');
  };

  const copiar = (texto: string, aviso: string) => {
    if (!navigator.clipboard?.writeText) {
      avisar('O navegador não deixou copiar. Abra “Ver o texto” e copie à mão.', true);
      return;
    }
    navigator.clipboard.writeText(texto).then(
      () => avisar(aviso),
      () => avisar('O navegador não deixou copiar. Abra “Ver o texto” e copie à mão.', true)
    );
  };

  /**
   * Cadastra (sem `existente`) ou edita. Devolve o terceiro gravado, ou `null` com o
   * erro já no formulário: no 409 o rascunho fica como está e a pessoa corrige só o
   * nome, com um atalho para abrir o terceiro que já existe.
   */
  const salvarTerceiro = async (rascunho: RascunhoDoTerceiro, existente?: DirectoryVendor) => {
    if (salvando) return null;
    const name = rascunho.name.trim();
    if (tagsLoadFailed || tagsLoading) {
      setErroForm({ campo: 'geral', conteudo: 'As especialidades não carregaram. Atualize a tela antes de salvar.' });
      return null;
    }
    // ⚠️ Mesma regra do servidor (api/users.js, R2): compara sem acento e sem caixa, e o
    // que o terceiro JÁ tinha passa mesmo fora da lista. A triagem grava "eletrica" para
    // "Elétrica", e o seed tem tags antigas como "civil": filtrar só pela lista apagava
    // essas tags em silêncio a cada edição.
    const chave = chaveDaEspecialidade;
    const permitidas = new Set([...thirdPartyTags, ...(existente?.tags || [])].map(chave));
    const tags = rascunho.tags
      .map(item => item.trim())
      .filter(Boolean)
      .filter((item, i, todas) => todas.findIndex(outra => chave(outra) === chave(item)) === i)
      .filter(item => permitidas.has(chave(item)));

    setSalvando(true);
    setErroForm(null);
    try {
      // Sem `id` = cadastro novo; o servidor recusa (409) nome que já existe. A edição
      // mantém o estado ativo/inativo de hoje (era `active: true` fixo).
      const resposta = await upsertVendor({
        id: existente?.id,
        name,
        email: rascunho.email.trim() || undefined,
        contact: rascunho.contact.trim() || undefined,
        tags,
        active: existente ? ativo(existente) : true,
      });
      await loadVendors();
      return resposta.vendor || { id: existente?.id || slugify(name), name };
    } catch (error) {
      const mensagem = mensagemDeErro(error, 'Falha ao salvar terceiro.');
      const status = error instanceof ApiError ? error.status : 0;
      if (status === 409) {
        const outro = directoryVendors.find(v => v.id !== existente?.id && slugify(v.name) === slugify(name));
        setErroForm({
          campo: 'nome',
          conteudo: (
            <>
              {mensagem}{' '}
              {outro && (
                <>
                  <button type="button" className={linkBotao} onClick={() => abrir(outro.id)}>
                    Abrir {outro.name}
                  </button>
                  {ativo(outro) ? '' : ' (está inativo)'}
                </>
              )}
            </>
          ),
        });
      } else {
        setErroForm({ campo: status === 400 && /nome/i.test(mensagem) ? 'nome' : 'geral', conteudo: mensagem });
      }
      // 404 = o terceiro em edição sumiu do cadastro: a lista na tela está velha.
      if (status === 404) void loadVendors();
      return null;
    } finally {
      setSalvando(false);
    }
  };

  const alternarAtivo = async (v: DirectoryVendor, proximo: boolean) => {
    // ⚠️ Trava síncrona: os dois cliques do duplo clique chegam antes de o React
    // desabilitar o botão, e "Reativar" gravava dois `vendors.update` (auditor F4).
    if (gravandoAtivo.current) return;
    gravandoAtivo.current = true;
    setSalvando(true);
    setErro(null);
    try {
      await upsertVendor({
        id: v.id,
        name: v.name,
        email: v.email || undefined,
        contact: v.contact || undefined,
        tags: v.tags || [],
        active: proximo,
      });
      await loadVendors();
      avisar(`${v.name} ${proximo ? 'reativado' : 'desativado'}`);
    } catch (error) {
      setErro(mensagemDeErro(error, proximo ? 'Falha ao reativar o terceiro.' : 'Falha ao desativar o terceiro.'));
      if (error instanceof ApiError && error.status === 404) void loadVendors();
    } finally {
      gravandoAtivo.current = false;
      setSalvando(false);
    }
  };

  const pedirDesativar = (v: DirectoryVendor) => {
    const n = nAbertas(v);
    const semEmail = naoSabe(v);
    setConfirmar({
      titulo: `Desativar ${v.name}?`,
      rotulo: 'Desativar',
      corpo: (
        <>
          <p>
            {semEmail && n === 0 ? (
              'Sem e-mail no cadastro: não dá para saber quantas OS abertas estão com ele.'
            ) : n ? (
              <>
                Tem <b>{plural(n, 'OS aberta', 'OS abertas')}</b> com ele
                {semEmail ? ' pela escolha na triagem; sem e-mail, as OS antigas não entram nessa conta.' : '.'}
              </>
            ) : (
              'Não tem OS aberta com ele.'
            )}
          </p>
          <p>
            {n ? 'Elas continuam com ele. ' : ''}Ele sai da escolha de responsável técnico e da lista (fica em “Mostrar
            inativos”). Dá para reativar depois.
          </p>
        </>
      ),
      fazer: () => alternarAtivo(v, false),
    });
  };

  const persistThirdPartyTags = async (nextTags: string[]) => {
    const sanitized = Array.from(new Set(nextTags.map(item => String(item || '').trim()).filter(Boolean)));
    // ⚠️ Grava ANTES de mostrar, e a falha sobe: engolir o erro dizia "salva" para uma
    // tag que não foi gravada, e a remoção seguia propagando aos terceiros (auditor A2).
    await saveSettings('thirdPartyTags', { tags: sanitized });
    setThirdPartyTags(sanitized);
  };

  const handleAddSharedTag = async (normalized: string) => {
    if (!normalized || tagsLoadFailed) return false;
    if (thirdPartyTags.some(item => mesmaEspecialidade(item, normalized))) {
      avisar(`“${normalized}” já existe`);
      return false;
    }
    setErro(null);
    try {
      await persistThirdPartyTags([...thirdPartyTags, normalized].sort((a, b) => a.localeCompare(b, 'pt-BR')));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Falha ao salvar a especialidade.'));
      return false;
    }
    avisar(`“${normalized}” criada`);
    return true;
  };

  const handleRemoveSharedTag = async (tag: string) => {
    if (tagsLoadFailed || vendorsLoadFailed || vendorsLoading) return;
    setErro(null);
    try {
      // A lista compartilhada primeiro: se ela não gravar, nenhum terceiro é tocado.
      await persistThirdPartyTags(semEspecialidade(thirdPartyTags, tag));
      const impactedVendors = directoryVendors.filter(vendor => temEspecialidade(vendor.tags, tag));
      if (impactedVendors.length > 0) {
        await Promise.all(
          impactedVendors.map(vendor =>
            upsertVendor({
              id: vendor.id,
              name: vendor.name,
              email: vendor.email || undefined,
              contact: vendor.contact || undefined,
              // Sai em qualquer grafia ("eletrica" da triagem); as outras vão como foram lidas.
              tags: semEspecialidade(vendor.tags, tag),
              active: vendor.active !== false,
            })
          )
        );
        await loadVendors();
      }
      setEspecialidadesEscolhidas(atual => semEspecialidade(atual, tag));
      avisar(`“${tag}” tirada${impactedVendors.length ? ` de ${plural(impactedVendors.length, 'terceiro', 'terceiros')}` : ''}`);
    } catch (error) {
      setErro(mensagemDeErro(error, 'Falha ao tirar a especialidade.'));
    }
  };

  const pedirTirar = (tag: string) => {
    const quem = especialidadesEmUso(tag);
    if (!quem.length) {
      void handleRemoveSharedTag(tag);
      return;
    }
    setConfirmar({
      titulo: `Tirar “${tag}”?`,
      rotulo: 'Tirar',
      corpo: (
        <>
          <p>
            Está no cadastro de <b>{plural(quem.length, 'terceiro', 'terceiros')}</b>: {quem.map(v => v.name).join(', ')}.
          </p>
          <p>Eles perdem essa especialidade. As OS não mudam.</p>
        </>
      ),
      fazer: () => handleRemoveSharedTag(tag),
    });
  };

  // ── Teclado: Ctrl K busca, J/K anda, Enter abre, N novo, Esc fecha ────────────
  const teclas = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    teclas.current = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const ativoEl = document.activeElement as HTMLElement | null;
      const digitando = Boolean(ativoEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ativoEl.tagName));
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        buscaRef.current?.focus();
        buscaRef.current?.select();
        return;
      }
      if (event.key === 'Escape') {
        if (menuAberto) {
          setMenuAberto(false);
          botaoEspRef.current?.focus();
        } else if (digitando) ativoEl?.blur();
        else if (fichaAberta) fechar();
        return;
      }
      if (digitando || event.ctrlKey || event.metaKey || event.altKey) return;
      if (vendorsLoading || vendorsLoadFailed) return;
      if (event.key === 'n') {
        event.preventDefault();
        abrirNovo();
        return;
      }
      if (!linhas.length) return;
      const mover = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0;
      if (mover) {
        event.preventDefault();
        const proximo = Math.min(Math.max(focoNaLista + mover, 0), linhas.length - 1);
        setFoco(proximo);
        if (aberta) abrir(linhas[proximo].id);
        document.querySelector(`[data-linha="${proximo}"]`)?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (event.key === 'Enter' && !ativoEl?.closest('button, a, summary, dialog')) abrir(linhas[focoNaLista].id);
    };
  });
  useEffect(() => {
    if (!canAccess) return;
    const ouvir = (event: KeyboardEvent) => teclas.current(event);
    document.addEventListener('keydown', ouvir);
    return () => document.removeEventListener('keydown', ouvir);
  }, [canAccess]);

  // O menu de especialidades fecha ao clicar fora dele.
  useEffect(() => {
    if (!menuAberto) return;
    const fora = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [menuAberto]);

  if (!canAccess) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-sv-chao font-sv text-sv-tinta">
        <div className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          <h1 className="text-[18px] font-semibold text-sv-tinta">Terceiros é do Admin e do Gestor.</h1>
          <p>
            Seu perfil{currentUser?.role ? ` (${currentUser.role})` : ''} não abre o cadastro de terceiros. As OS continuam
            mostrando o responsável técnico na Gestão.
          </p>
        </div>
      </div>
    );
  }

  // ── Desenho ──────────────────────────────────────────────────────────────────
  const bloqueado = vendorsLoading || vendorsLoadFailed;
  const semFiltro = bloqueado || directoryVendors.length === 0;
  const ativos = directoryVendors.filter(ativo);
  const semEmailAtivos = ativos.filter(naoSabe).length;
  // Sem a lista de terceiros completa, a remoção não chegaria a todos os que usam a tag.
  const tagsBloqueadas = tagsLoadFailed || vendorsLoadFailed || vendorsLoading;
  const maxTags = fichaAberta ? 2 : 3;

  const placas: { id: Filtro; rotulo: string; n: number; classe: string }[] = [
    { id: 'todos', rotulo: 'Todos', n: ativos.length, classe: placaFiltro },
    { id: 'com-os', rotulo: 'Com OS abertas', n: ativos.filter(v => nAbertas(v) > 0).length, classe: placaFiltro },
    { id: 'incompleto', rotulo: 'Cadastro incompleto', n: ativos.filter(incompleto).length, classe: placaFiltroAmarela },
  ];

  const erroNoNome = erroForm?.campo === 'nome' ? erroForm.conteudo : null;
  const erroGeral = erroForm?.campo === 'geral' ? erroForm.conteudo : null;

  const visitasDaFicha = (v: DirectoryVendor): VisitaDaFicha[] =>
    visitasDe(v).map(c => {
      const primeira = tickets.find(t => t.id === c.ticketIds[0]);
      const linha = primeira ? linhaDaOs(primeira, sites, new Date()) : null;
      return {
        id: c.id,
        quando: quandoDaVisita(c.startAt),
        os: `${c.ticketIds[0] || ''}${c.ticketIds.length > 1 ? ` +${c.ticketIds.length - 1}` : ''}`,
        onde: linha ? [linha.sede, linha.local].filter(Boolean).join(', ') : c.sede || '',
      };
    });

  const corpoDaLista = () => {
    if (vendorsLoading && directoryVendors.length === 0) {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando os terceiros…
        </div>
      );
    }
    if (vendorsLoadFailed) {
      return (
        <div role="alert" className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />
            Os terceiros não carregaram.
          </b>
          <span>
            Nada foi alterado. Enquanto a lista não carrega, cadastrar e editar especialidades ficam travados, para não gravar
            por cima do que já existe.
          </span>
          <button type="button" className={`${acao} mt-2`} onClick={recarregar} disabled={vendorsLoading}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (linhas.length === 0) {
      return (
        <div aria-live="polite" className="grid max-w-[70ch] justify-items-start gap-1.5 px-[18px] py-11 text-[15px] text-sv-tinta-2">
          {directoryVendors.length === 0 ? (
            <>
              <b className="text-[18px] text-sv-tinta">Nenhum terceiro cadastrado.</b>
              <span>
                Cadastre os prestadores que atendem as OS (gesso, elétrica, hidráulica…). Eles passam a aparecer na escolha de
                responsável técnico da triagem.
              </span>
              <button type="button" className={`${acaoPrincipal} mt-2`} onClick={() => abrirNovo()}>
                <AdicionarIcon size={16} />
                Novo terceiro
              </button>
            </>
          ) : termo ? (
            <>
              <b className="text-[18px] text-sv-tinta">Nenhum terceiro com “{termo}”.</b>
              <span>Procurei no nome, no e-mail e no telefone, inclusive entre os inativos.</span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button type="button" className={acao} onClick={limparBusca}>
                  Limpar busca
                </button>
                <button type="button" className={acaoPrincipal} onClick={() => abrirNovo(termo)}>
                  <AdicionarIcon size={16} />
                  Cadastrar “{termo}”
                </button>
              </div>
            </>
          ) : (
            <>
              <b className="text-[18px] text-sv-tinta">Nenhum terceiro neste filtro.</b>
              <span>Tire a especialidade ou volte para Todos.</span>
            </>
          )}
        </div>
      );
    }
    return (
      <table className="w-full border-collapse max-md:block">
        <thead className="max-md:hidden">
          <tr>
            {['Terceiro', 'Especialidades', 'OS abertas', 'Próxima visita', 'WhatsApp'].map((titulo, i) => (
              <th
                key={titulo}
                scope="col"
                className={`sticky top-0 z-[1] whitespace-nowrap border-b-2 border-sv-regua-forte bg-sv-chao px-2 pb-1.5 pt-2 text-left text-[12px] font-semibold text-sv-tinta-2 ${
                  i === 0 ? 'pl-[18px]' : ''
                } ${i === 2 ? 'w-[1%] text-right' : ''} ${i === 3 ? `w-[1%] ${ESTREITA}` : ''} ${i === 4 ? `w-[1%] text-center ${ESTREITA}` : ''}`}
              >
                {titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-md:block">
          {linhas.map((v, i) => {
            const estaAberta = aberto === v.id;
            const os = osPorTerceiro.get(v.id);
            const n = os?.abertas.length ?? 0;
            const proxima = visitasDe(v)[0];
            const numero = tipoDoNumero(v.contact);
            const tags = (v.tags || []).filter(Boolean);
            const fundo = estaAberta ? 'bg-sv-azul-claro' : i === focoNaLista ? 'bg-sv-placa' : 'group-hover:bg-sv-placa/70';
            const cor = estaAberta || (!fichaAberta && ativo(v)) ? 'text-sv-tinta' : 'text-sv-tinta-2';
            const celula = `h-10 whitespace-nowrap border-b border-sv-regua px-2 align-middle ${fundo} ${cor} max-md:h-auto max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:whitespace-normal`;
            return (
              <tr
                key={v.id}
                data-linha={i}
                onClick={() => {
                  setFoco(i);
                  abrir(v.id);
                }}
                className="group cursor-pointer max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-2 max-md:gap-y-1 max-md:border-b max-md:border-sv-regua max-md:px-3 max-md:py-[9px]"
              >
                <td className={`${celula} pl-[18px] max-md:col-start-1 max-md:row-start-1`}>
                  <button
                    type="button"
                    data-terceiro={v.id}
                    onClick={event => {
                      event.stopPropagation();
                      setFoco(i);
                      abrir(v.id);
                    }}
                    aria-current={estaAberta ? 'true' : undefined}
                    className="inline-flex min-h-6 items-center gap-1.5 border-0 bg-transparent p-0 text-left text-[14.5px] font-semibold text-inherit"
                  >
                    <span className="inline-flex w-3.5 shrink-0 text-sv-azul" aria-hidden="true">
                      {estaAberta && <SetaDireitaIcon size={14} />}
                    </span>
                    {v.name}
                    {!ativo(v) && (
                      <span className="rounded-[2px] border-[1.5px] border-dashed border-sv-tinta-3 px-[5px] py-px font-placa text-[11px] font-bold uppercase tracking-[0.08em] text-sv-tinta-2">
                        inativo
                      </span>
                    )}
                  </button>
                </td>
                <td className={`${celula} max-md:col-start-1 max-md:row-start-2`}>
                  {tags.length ? (
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {tags.slice(0, maxTags).map(t => (
                        <span key={t} className={classeTag}>
                          {t}
                        </span>
                      ))}
                      {tags.length > maxTags && (
                        <span className={`${classeTag} border-dashed`} title={tags.slice(maxTags).join(', ')}>
                          +{tags.length - maxTags}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-[13px] text-sv-tinta-2">sem especialidade</span>
                  )}
                </td>
                <td className={`${celula} w-[1%] max-md:w-auto text-right max-md:col-start-2 max-md:row-start-1 max-md:self-center`}>
                  {osCarregando ? (
                    <span className="text-sv-tinta-2" title="Carregando as OS">
                      …
                    </span>
                  ) : os && !os.completo && n === 0 ? (
                    <span
                      className="inline-flex items-center gap-[5px] text-[12.5px] text-sv-tinta-2"
                      title="Sem e-mail no cadastro: as OS antigas não se ligam a ele"
                    >
                      <AvisoIcon size={14} />
                      sem e-mail: OS não ligadas
                    </span>
                  ) : n === 0 ? (
                    <span className="text-[13px] text-sv-tinta-2">nenhuma</span>
                  ) : (
                    <span className="inline-flex items-center justify-end gap-1 font-semibold tabular-nums">
                      {os && !os.completo && (
                        <span title="Sem e-mail no cadastro: OS antigas podem faltar" className="text-sv-tinta-2">
                          <AvisoIcon size={14} />
                          <span className="sr-only">sem e-mail, OS antigas podem faltar:</span>
                        </span>
                      )}
                      {plural(n, 'OS', 'OS')}
                    </span>
                  )}
                </td>
                <td className={`${celula} ${ESTREITA} w-[1%] max-md:w-auto tabular-nums max-md:col-span-2 max-md:col-start-1 max-md:row-start-3 max-md:text-[13px] ${proxima ? '' : 'max-md:hidden'}`}>
                  {proxima && (
                    <>
                      <span className="text-sv-tinta-2 md:hidden">Próxima visita </span>
                      {quandoDaVisita(proxima.startAt)}
                    </>
                  )}
                </td>
                <td className={`${celula} ${ESTREITA} w-[1%] max-md:w-auto text-center max-md:col-start-2 max-md:row-start-2 max-md:self-center max-md:text-right`}>
                  {numero.tipo === 'celular' ? (
                    <span className="inline-flex items-center justify-center text-sv-tinta" title={`Tem WhatsApp (celular): ${v.contact}`}>
                      <MensagemIcon size={16} />
                      <span className="sr-only">tem WhatsApp</span>
                    </span>
                  ) : (
                    <span className="text-[13px] text-sv-tinta-2">{numero.tipo === 'fixo' ? 'fixo' : 'sem número'}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta caret-sv-azul accent-sv-azul selection:bg-[var(--sv-selecao)] selection:text-sv-tinta [--color-roman-primary:var(--sv-azul)]">
      {/* Topo da tela: o nome e a busca. A busca procura terceiro, não OS. */}
      <div className={`flex min-h-[52px] items-center gap-4 border-b border-sv-regua px-[18px] py-2 max-md:flex-wrap max-md:gap-2 max-md:px-3 ${fichaAberta ? 'max-md:hidden' : ''}`}>
        <h1 className="font-placa text-[26px] font-extrabold leading-none tracking-[0.02em]">Terceiros</h1>
        <label className="flex h-[34px] max-w-[600px] flex-1 items-center gap-2.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa px-3 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sv-azul max-md:basis-full">
          <BuscarIcon size={16} className="shrink-0 text-sv-tinta-2" />
          <input
            ref={buscaRef}
            type="search"
            value={busca}
            onChange={event => {
              setBusca(event.target.value);
              setFoco(0);
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && linhas[0]) {
                setFoco(0);
                abrir(linhas[0].id);
              }
            }}
            placeholder="Buscar terceiro: nome, e-mail ou telefone"
            autoComplete="off"
            aria-label="Buscar terceiro por nome, e-mail ou telefone"
            className="min-w-0 flex-1 self-stretch border-0 bg-transparent text-[15px] placeholder:text-sv-tinta-3 [&:focus-visible]:outline-none"
          />
          <kbd className="rounded-[2px] bg-sv-tinta px-1.5 py-0.5 font-placa text-[11px] font-bold tracking-[0.06em] text-sv-chao max-md:hidden">CTRL K</kbd>
        </label>
      </div>

      {/* Placas-filtro, ordem e ações da tela. */}
      <div
        role="toolbar"
        aria-label="Filtrar e ordenar os terceiros"
        className={`flex flex-wrap items-center gap-1.5 border-b border-sv-regua px-[18px] py-3 max-md:px-3 max-md:py-2.5 ${fichaAberta ? 'max-md:hidden' : ''}`}
      >
        {placas.map(p => (
          <button
            key={p.id}
            type="button"
            aria-pressed={!termo && filtro === p.id}
            disabled={semFiltro}
            onClick={() => {
              setFiltro(p.id);
              setBusca('');
              setFoco(0);
            }}
            className={`${p.classe} ${termo ? 'opacity-45' : ''}`}
          >
            {p.rotulo}
            <span className={numeroDaPlaca}>{bloqueado ? '' : p.n}</span>
          </button>
        ))}
        <span className="mx-1 w-px self-stretch bg-sv-regua" aria-hidden="true" />
        <div className="relative inline-flex" ref={menuRef}>
          <button
            ref={botaoEspRef}
            type="button"
            className={placaLeve}
            aria-expanded={menuAberto}
            aria-haspopup="true"
            aria-pressed={especialidadesEscolhidas.length > 0}
            disabled={semFiltro}
            onClick={() => setMenuAberto(atual => !atual)}
          >
            <FerramentaIcon size={16} />
            Especialidade
            {especialidadesEscolhidas.length > 0 && <span className={numeroDaPlaca}>{especialidadesEscolhidas.length}</span>}
            <SetaBaixoIcon size={16} />
          </button>
          {menuAberto && (
            <div
              role="group"
              aria-label="Especialidades"
              className="absolute left-0 top-[38px] z-10 grid min-w-[210px] gap-0.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2 shadow-[0_8px_20px_var(--sv-sombra)]"
            >
              {thirdPartyTags.length === 0 && (
                <span className="px-1 text-[13px] text-sv-tinta-2">
                  {tagsLoading ? 'Carregando…' : tagsLoadFailed ? 'As especialidades não carregaram.' : 'Nenhuma especialidade cadastrada.'}
                </span>
              )}
              {thirdPartyTags.map((t, i) => (
                <label key={t} className="flex min-h-7 items-center gap-2 rounded-[2px] px-1 text-[14px] hover:bg-sv-chao">
                  <input
                    type="checkbox"
                    autoFocus={i === 0}
                    className="h-4 w-4"
                    checked={temEspecialidade(especialidadesEscolhidas, t)}
                    onChange={event => {
                      setFoco(0);
                      setEspecialidadesEscolhidas(atual =>
                        event.target.checked ? [...atual, t] : semEspecialidade(atual, t)
                      );
                    }}
                  />
                  {t}
                  <span className="ml-auto text-[13px] text-sv-tinta-3 tabular-nums">{especialidadesEmUso(t, true).length}</span>
                </label>
              ))}
              {especialidadesEscolhidas.length > 0 && (
                <div className="mt-1 border-t border-sv-regua pt-1.5">
                  <button type="button" className={linkBotao} onClick={() => setEspecialidadesEscolhidas([])}>
                    Limpar especialidades
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          className={placaLeve}
          aria-pressed={inativos}
          disabled={semFiltro}
          onClick={() => {
            setInativos(atual => !atual);
            setFoco(0);
          }}
        >
          Mostrar inativos
          <span className={numeroDaPlaca}>{bloqueado ? '' : directoryVendors.length - ativos.length}</span>
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1.5 max-md:ml-0">
          <span role="group" aria-label="Ordem da lista" className="inline-flex items-center gap-1 text-[12px] text-sv-tinta-2">
            <span className="max-md:hidden">Ordem</span>
            <button type="button" className={modo} aria-pressed={ordem === 'nome'} onClick={() => setOrdem('nome')}>
              Nome
            </button>
            <button type="button" className={modo} aria-pressed={ordem === 'os'} onClick={() => setOrdem('os')}>
              Mais OS abertas
            </button>
          </span>
          <button
            ref={botaoFaixaRef}
            type="button"
            className={placaLeve}
            aria-expanded={faixaAberta}
            disabled={bloqueado}
            onClick={() => setFaixaAberta(atual => !atual)}
          >
            <FerramentaIcon size={16} />
            Editar especialidades
          </button>
          <button type="button" className={acaoPrincipal} disabled={bloqueado} onClick={() => abrirNovo()}>
            <AdicionarIcon size={16} />
            Novo terceiro
          </button>
        </div>
      </div>

      <div aria-live="polite" className={fichaAberta ? 'max-md:hidden' : ''}>
        {termo ? (
          <div className="border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta-2">
            Buscando <b className="text-sv-tinta">“{termo}”</b> em todos os terceiros, inclusive inativos:{' '}
            {plural(linhas.length, 'resultado', 'resultados')} ·{' '}
            <button type="button" className={linkBotao} onClick={limparBusca}>
              limpar busca
            </button>
          </div>
        ) : filtro === 'com-os' && semEmailAtivos > 0 && !bloqueado ? (
          <div className="border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta-2">
            {plural(semEmailAtivos, 'terceiro sem e-mail pode ficar', 'terceiros sem e-mail podem ficar')} de fora deste filtro:
            sem o e-mail, as OS antigas não se ligam a eles.
          </div>
        ) : null}
        {tagsLoadFailed && (
          <div className="flex flex-wrap items-center gap-2 border-b border-sv-regua bg-sv-placa px-[18px] py-1.5 text-[13px] text-sv-tinta-2">
            <AvisoIcon size={16} className="shrink-0" />
            As especialidades não carregaram. Salvar um terceiro e editar especialidades ficam travados até elas carregarem.
            <button type="button" className={linkBotao} onClick={() => void loadTags()} disabled={tagsLoading}>
              Tentar de novo
            </button>
          </div>
        )}
        {erro && (
          <div role="alert" className="flex items-start gap-2 border-b-2 border-sv-vermelho bg-sv-placa px-[18px] py-2 text-[13.5px]">
            <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
            <span className="flex-1">{erro}</span>
            <button type="button" className={`${botaoIcone} p-1`} aria-label="Fechar o aviso" onClick={() => setErro(null)}>
              <FecharIcon size={16} />
            </button>
          </div>
        )}
      </div>

      {faixaAberta && !bloqueado && (
        <div className={fichaAberta ? 'max-md:hidden' : ''}>
          <FaixaDeEspecialidades
            especialidades={thirdPartyTags}
            usoDe={t => especialidadesEmUso(t).length}
            tirarTravado={tagsBloqueadas}
            criarTravado={tagsLoadFailed || tagsLoading}
            aviso={tagsLoading ? 'Carregando as especialidades…' : null}
            onTirar={pedirTirar}
            onCriar={handleAddSharedTag}
            onFechar={() => {
              setFaixaAberta(false);
              botaoFaixaRef.current?.focus();
            }}
          />
        </div>
      )}

      <div
        className={`grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] ${fichaAberta ? 'md:grid-cols-[minmax(0,1fr)_clamp(380px,34vw,480px)]' : ''}`}
      >
        <div className={`@container min-h-0 overflow-auto ${fichaAberta ? 'max-md:hidden' : ''}`}>{corpoDaLista()}</div>
        {fichaAberta && (
          <section
            aria-label={aberta ? `Ficha de ${aberta.name}` : 'Novo terceiro'}
            className="flex min-h-0 flex-col border-l-2 border-sv-regua-forte bg-sv-placa max-md:border-l-0"
          >
            {aberta ? (
              <FichaDoTerceiro
                key={aberta.id}
                terceiro={aberta}
                os={
                  osCarregando
                    ? null
                    : (() => {
                        const r = osPorTerceiro.get(aberta.id) || { abertas: [], encerradas: [], completo: true };
                        const agora = new Date();
                        return {
                          abertas: r.abertas.map(t => linhaDaOs(t, sites, agora)),
                          encerradas: r.encerradas.map(t => linhaDaOs(t, sites, agora)),
                          completo: r.completo,
                        };
                      })()
                }
                visitas={{ estado: visitas.estado, lista: visitasDaFicha(aberta), truncado: visitas.truncado }}
                recortado={currentUser?.role !== 'Admin'}
                especialidades={thirdPartyTags}
                especialidadesCarregando={tagsLoading}
                especialidadesFalharam={tagsLoadFailed}
                erroNoNome={erroNoNome}
                erroGeral={erroGeral}
                salvando={salvando}
                onFechar={fechar}
                onLimparErro={() => setErroForm(null)}
                onSalvar={async rascunho => {
                  const salvo = await salvarTerceiro(rascunho, aberta);
                  if (!salvo) return false;
                  const emailMudou = rascunho.email.trim().toLowerCase() !== (aberta.email || '').trim().toLowerCase();
                  avisar(emailMudou ? 'Cadastro salvo · as OS antigas passam a ser ligadas pelo e-mail novo' : 'Cadastro salvo');
                  return true;
                }}
                onDesativar={() => pedirDesativar(aberta)}
                onReativar={() => void alternarAtivo(aberta, true)}
                onAbrirOs={abrirOs}
                onVerGestao={() => navigateTo('os-board')}
                onCopiar={copiar}
              />
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="grid gap-2 border-b border-sv-regua px-4 pb-3 pt-3.5">
                  <div className="flex items-center gap-2">
                    <MaletaIcon size={20} className="shrink-0 text-sv-tinta-2" />
                    <h2 className="font-placa text-[28px] font-extrabold leading-[1.05] tracking-[0.01em]">Novo terceiro</h2>
                    <button
                      type="button"
                      onClick={fechar}
                      aria-label="Fechar sem cadastrar (Esc)"
                      title="Fechar (Esc)"
                      className={`${botaoIcone} ml-auto`}
                    >
                      <FecharIcon size={16} />
                    </button>
                  </div>
                  <p className="text-[13px] text-sv-tinta-2">
                    Só o nome é obrigatório. O e-mail liga ao terceiro as OS antigas, de antes da escolha na triagem.
                  </p>
                </div>
                <div className="px-4 pb-3.5 pt-3">
                  <FormularioDoTerceiro
                    key={rascunhoNovo.name}
                    inicial={rascunhoNovo}
                    especialidades={thirdPartyTags}
                    especialidadesCarregando={tagsLoading}
                    especialidadesFalharam={tagsLoadFailed}
                    erroNoNome={erroNoNome}
                    erroGeral={erroGeral}
                    salvando={salvando}
                    rotuloSalvar="Cadastrar terceiro"
                    rotuloSalvando="Cadastrando…"
                    focoInicial="name"
                    onNomeMudou={() => setErroForm(null)}
                    onCancelar={fechar}
                    onSalvar={async rascunho => {
                      const salvo = await salvarTerceiro(rascunho);
                      if (!salvo) return;
                      avisar(`${salvo.name} cadastrado`);
                      setAberto(salvo.id);
                    }}
                  />
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      <div className="flex h-[30px] shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-sv-regua px-[18px] text-[12px] text-sv-tinta-2 max-md:hidden">
        {[
          [['CTRL K'], 'busca'],
          [['J', 'K'], 'anda'],
          [['ENTER'], 'abre'],
          [['N'], 'novo terceiro'],
          [['ESC'], 'fecha'],
        ].map(([teclasDoAtalho, oQue]) => (
          <span key={String(oQue)} className="inline-flex items-center gap-1">
            {(teclasDoAtalho as string[]).map(t => (
              <kbd key={t} className="rounded-[2px] border-[1.5px] border-sv-tinta-3 px-1 font-placa text-[11px] font-bold text-sv-tinta">
                {t}
              </kbd>
            ))}{' '}
            {oQue as string}
          </span>
        ))}
      </div>

      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none absolute bottom-11 left-[18px] z-20 flex max-w-[calc(100%-36px)] items-center gap-2.5 rounded-[3px] px-3.5 py-2.5 text-[14px] shadow-[0_6px_18px_var(--sv-sombra)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${
          toastErro ? 'border-2 border-sv-vermelho bg-sv-placa text-sv-tinta' : 'bg-sv-tinta text-sv-chao'
        } ${toast ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'}`}
      >
        {toast &&
          (toastErro ? (
            <AlertaCirculoIcon size={16} className="shrink-0 text-sv-vermelho" />
          ) : (
            <OkIcon size={16} className="shrink-0 text-sv-amarelo" />
          ))}
        <span>{toast}</span>
      </div>

      <Confirmacao
        aberta={Boolean(confirmar)}
        titulo={confirmar?.titulo || ''}
        rotulo={confirmar?.rotulo || ''}
        onCancelar={() => setConfirmar(null)}
        onConfirmar={async () => {
          await confirmar?.fazer();
          setConfirmar(null);
        }}
      >
        {confirmar?.corpo}
      </Confirmacao>
    </div>
  );
}
