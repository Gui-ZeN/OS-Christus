import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { fetchCatalog, saveCatalogEntry } from '../services/catalogApi';
import { fetchDirectory, upsertVendor } from '../services/directoryApi';
import { fetchSettings, saveSettings } from '../services/settingsApi';
import type { Ticket } from '../types';
import { mensagemDeErro } from '../utils/errorMessage';
import { mesmaEspecialidade } from '../views/terceiros/especialidades';
import {
  AVISO_NAO_SALVOU,
  ativosCom,
  baseGravada,
  cadastrarTerceiro as cadastrar,
  camposDoPainelMexidos,
  camposDoTerceiro,
  comEquipe,
  comTerceiroEscolhido,
  idsMontados,
  montarPropriedades,
  planoDoPainel,
  entradaDoPainel,
  type CadastroDoTerceiro,
  type CatalogoDaOs,
  type DiretorioDaOs,
  type NovoTerceiro,
  type PlanoDoPainel,
  type PropriedadesDaOs,
} from './propriedadesDaOs';
import { guardarTerceirosDaSessao } from './terceirosDaSessao';

/**
 * O ESTADO DAS PROPRIEDADES DE UMA OS (F3.4): o painel da Caixa e o "Editar OS" da Gestão.
 *
 * As regras são de `propriedadesDaOs.ts`; aqui fica o que é de React: o formulário, a base
 * (o que foi montado, num ref porque só é lida ao gravar), a remontagem ao trocar de OS e na
 * chegada do diretório, e a trava de uma gravação por vez.
 *
 * O diretório e o catálogo são de QUEM CHAMA (a Caixa já os tinha; a Gestão os lê ao abrir
 * o modal, `useCadastrosDaOs`). Cadastrar terceiro e criar item no catálogo devolvem as
 * listas novas para quem chama guardar.
 */
export function usePropriedadesDaOs(ticket: Ticket, diretorio: DiretorioDaOs, catalogo: CatalogoDaOs) {
  const { updateTicket, currentUser } = useApp();
  const [montagem] = useState(() => montarPropriedades(ticket, diretorio.ativos));
  const [rascunho, setRascunho] = useState<PropriedadesDaOs>(montagem.rascunho);
  const base = useRef(montagem.base);
  const emCurso = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [criandoNoCatalogo, setCriandoNoCatalogo] = useState(false);

  // Lidos na hora: as funções abaixo podem ser chamadas depois de um `await`.
  // Este efeito vem antes dos outros: eles leem `atual` no mesmo commit.
  const atual = useRef({ ticket, diretorio, catalogo, rascunho });
  useEffect(() => {
    atual.current = { ticket, diretorio, catalogo, rascunho };
  });

  // Trocar de OS remonta tudo (a Caixa troca de OS com o painel montado).
  const montadaPara = useRef(ticket.id);
  useEffect(() => {
    if (montadaPara.current === ticket.id) return;
    montadaPara.current = ticket.id;
    const montada = montarPropriedades(ticket, atual.current.diretorio.ativos);
    setRascunho(montada.rascunho);
    base.current = montada.base;
    // Só na troca de OS: o refresh traz a OS nova, e refazer o formulário apagaria o que a pessoa digitou.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket.id]);

  // A seleção de terceiros se monta ao abrir a OS, e a OS costuma abrir ANTES de o diretório
  // responder. Quando ele chega, a seleção é refeita pela regra única. A pessoa não consegue
  // escolher terceiro antes disso: a escolha vem da mesma lista.
  useEffect(() => {
    if (!diretorio.carregado) return;
    const ids = idsMontados(atual.current.ticket, diretorio.ativos);
    // Funcional: na troca de OS o efeito de cima acabou de pedir o formulário novo, e ele
    // ainda não está em `atual`.
    setRascunho(r => ({ ...r, terceiros: ids }));
    base.current = { ...base.current, terceiros: ids };
    // Só na chegada do diretório e na troca de OS. `ativos` muda também quando se cadastra um
    // terceiro, e aí refazer apagaria a escolha em curso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diretorio.carregado, ticket.id]);

  const mudar = useCallback((parcial: Partial<PropriedadesDaOs> | ((r: PropriedadesDaOs) => PropriedadesDaOs)) => {
    setRascunho(r => (typeof parcial === 'function' ? parcial(r) : { ...r, ...parcial }));
  }, []);
  const trocarEquipe = useCallback((equipe: string) => setRascunho(r => comEquipe(r, equipe)), []);

  /** Depois de gravar (o painel, a nota com o painel ou o aceite), a tela vira a base. */
  const marcarComoGravado = useCallback(() => {
    base.current = baseGravada(atual.current.rascunho, base.current);
  }, []);

  // O formulário do último plano: gravado o plano, ele inteiro vira a base (o que a pessoa
  // digitar enquanto a gravação está no ar continua "mexido").
  const planejadoCom = useRef(rascunho);
  const planejar = (): PlanoDoPainel => {
    planejadoCom.current = rascunho;
    return planoDoPainel({ rascunho, base: base.current, ticket, diretorio, catalogo });
  };

  /**
   * Grava o plano e a entrada "Painel da OS atualizado: …". Devolve se PERSISTIU: o
   * `updateTicket` não lança, devolve false e desfaz o otimista. Uma gravação por vez: o
   * ref segura o segundo clique antes de o estado mudar.
   */
  const gravar = async (plano: Extract<PlanoDoPainel, { ok: true }>, autor: string): Promise<boolean> => {
    if (emCurso.current) return false;
    emCurso.current = true;
    setSalvando(true);
    try {
      const os = atual.current.ticket;
      const persistiu = await updateTicket(os.id, {
        ...plano.updates,
        history: [...(os.history || []), entradaDoPainel(plano.mudancas, autor)],
      });
      if (persistiu) base.current = { ...planejadoCom.current, terceiros: [...planejadoCom.current.terceiros] };
      return persistiu;
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  };

  /** O "Salvar" inteiro: planeja e grava. `motivo` é a frase para a tela. */
  const salvar = async (): Promise<{ ok: true } | { ok: false; motivo: string }> => {
    if (emCurso.current) return { ok: false, motivo: '' };
    const plano = planejar();
    if (plano.ok === false) return plano;
    const autor = currentUser?.role ? `${currentUser.name || 'Gestor'} (${currentUser.role})` : currentUser?.name || 'Gestor';
    return (await gravar(plano, autor)) ? { ok: true } : { ok: false, motivo: AVISO_NAO_SALVOU };
  };

  /**
   * Cria o macroserviço ou o serviço e já o escolhe. ⚠️ O id vem do SERVIDOR, e não de
   * procurar pelo nome na lista: dois itens podem ter o mesmo nome (o id ganha sufixo quando
   * o slug já existe), e a busca por nome escolheria um dos dois por sorte.
   */
  const criarNoCatalogo = async (
    entidade: 'macroServices' | 'serviceCatalog',
    nome: string
  ): Promise<{ ok: true; catalogo: Awaited<ReturnType<typeof saveCatalogEntry>> } | { ok: false; motivo: string }> => {
    const name = nome.trim();
    const macroServiceId = atual.current.rascunho.macroServiceId.trim();
    if (!name || criandoNoCatalogo) return { ok: false, motivo: '' };
    if (entidade === 'serviceCatalog' && !macroServiceId) return { ok: false, motivo: 'Escolha o macroserviço antes.' };
    setCriandoNoCatalogo(true);
    try {
      const novo = await saveCatalogEntry(entidade, entidade === 'macroServices' ? { name } : { name, macroServiceId });
      const id = novo.record?.id;
      if (id) {
        setRascunho(r =>
          entidade === 'macroServices' ? { ...r, macroServiceId: id, serviceCatalogId: '' } : { ...r, serviceCatalogId: id }
        );
      }
      return { ok: true, catalogo: novo };
    } catch (erro) {
      // ⚠️ Sem isto a recusa não aparecia em lugar nenhum: "nada aconteceu" se lê como "salvou".
      const oQue = entidade === 'macroServices' ? 'Macroserviço' : 'Serviço';
      return { ok: false, motivo: `${oQue} não foi criado: ${mensagemDeErro(erro, 'falha inesperada.')}` };
    } finally {
      setCriandoNoCatalogo(false);
    }
  };

  /** Cadastra o terceiro e o escolhe; no 409, escolhe o que já existia. */
  const cadastrarTerceiro = async (dados: NovoTerceiro): Promise<CadastroDoTerceiro> => {
    const resultado = await cadastrar(dados, atual.current.diretorio.ativos, { upsertVendor, fetchDirectory });
    if (resultado.tipo !== 'erro') setRascunho(r => comTerceiroEscolhido(r, resultado.terceiro.id));
    return resultado;
  };

  return {
    rascunho,
    mudar,
    trocarEquipe,
    salvando,
    criandoNoCatalogo,
    planejar,
    gravar,
    salvar,
    marcarComoGravado,
    /** A ponte da nota da Caixa (`camposDoPainelMexidos`). */
    camposMexidos: () => camposDoPainelMexidos(rascunho, base.current, ticket, diretorio),
    /** O aceite da Caixa grava terceiro também, com a mesma guarda. */
    camposDoTerceiro: () => camposDoTerceiro(rascunho, ticket, diretorio),
    criarNoCatalogo,
    cadastrarTerceiro,
  };
}

type Estado = 'carregando' | 'pronto' | 'falhou';

/**
 * Os cadastros que o "Editar OS" da Gestão lê AO ABRIR: diretório (equipes e terceiros),
 * catálogo (macroserviços e serviços) e as especialidades dos terceiros. Lidos a cada
 * abertura, e não uma vez na tela: o modal abre pouco, e assim mostra o cadastro de agora.
 *
 * ⚠️ `diretorio.carregado` só vira true com a leitura BEM-SUCEDIDA (a guarda F1 depende disso).
 *
 * `soDiretorio`: o modal "Terceiro" não usa o catálogo nem as especialidades, e não os pede
 * (cada leitura conta na cota gratuita do Firebase).
 */
export function useCadastrosDaOs({ soDiretorio = false }: { soDiretorio?: boolean } = {}) {
  const [diretorio, setDiretorio] = useState<DiretorioDaOs>({ carregado: false, equipes: [], ativos: [], todos: [] });
  const [estadoDoDiretorio, setEstadoDoDiretorio] = useState<Estado>('carregando');
  const [catalogo, setCatalogo] = useState<CatalogoDaOs>({ macroServices: [], servicos: [] });
  const [estadoDoCatalogo, setEstadoDoCatalogo] = useState<Estado>('carregando');
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [estadoDasEspecialidades, setEstadoDasEspecialidades] = useState<Estado>('carregando');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    fetchDirectory()
      .then(d => {
        if (!vivo) return;
        setDiretorio({
          carregado: true,
          equipes: (d.teams || []).filter(team => team.active !== false),
          ativos: (d.vendors || []).filter(vendor => vendor.active !== false),
          todos: d.vendors || [],
        });
        setEstadoDoDiretorio('pronto');
      })
      .catch(erro => {
        console.error('Editar OS: o diretório não carregou.', erro);
        if (vivo) setEstadoDoDiretorio('falhou');
      });
    if (soDiretorio) {
      return () => {
        vivo = false;
      };
    }
    fetchCatalog()
      .then(c => {
        if (!vivo) return;
        setCatalogo({ macroServices: c.macroServices, servicos: c.serviceCatalog });
        setEstadoDoCatalogo('pronto');
      })
      .catch(erro => {
        console.error('Editar OS: o catálogo não carregou.', erro);
        if (vivo) setEstadoDoCatalogo('falhou');
      });
    fetchSettings()
      .then(s => {
        if (!vivo) return;
        setEspecialidades(s.thirdPartyTags?.tags || []);
        setEstadoDasEspecialidades('pronto');
      })
      .catch(erro => {
        console.error('Editar OS: as especialidades não carregaram.', erro);
        if (vivo) setEstadoDasEspecialidades('falhou');
      });
    return () => {
      vivo = false;
    };
  }, [tentativa, soDiretorio]);

  // O que chegou (e o terceiro cadastrado aqui) renova a cópia que o painel da OS mostra.
  useEffect(() => {
    if (diretorio.carregado) guardarTerceirosDaSessao(diretorio.todos);
  }, [diretorio]);

  /** Tenta de novo só o que falhou; o que carregou fica (e a escolha em curso também). */
  const tentarDeNovo = useCallback(() => {
    setEstadoDoDiretorio(e => (e === 'falhou' ? 'carregando' : e));
    setEstadoDoCatalogo(e => (e === 'falhou' ? 'carregando' : e));
    setEstadoDasEspecialidades(e => (e === 'falhou' ? 'carregando' : e));
    setTentativa(n => n + 1);
  }, []);

  /** O terceiro cadastrado (ou o existente do 409) entra nas listas. */
  const guardarTerceiro = useCallback((resultado: CadastroDoTerceiro) => {
    if (resultado.tipo === 'erro') return;
    setDiretorio(d => {
      if (resultado.tipo === 'existente' && resultado.ativos) {
        return { ...d, ativos: resultado.ativos, todos: ativosCom(d.todos, resultado.terceiro) };
      }
      return { ...d, ativos: ativosCom(d.ativos, resultado.terceiro), todos: ativosCom(d.todos, resultado.terceiro) };
    });
  }, []);

  const guardarCatalogo = useCallback((novo: { macroServices: CatalogoDaOs['macroServices']; serviceCatalog: CatalogoDaOs['servicos'] }) => {
    setCatalogo({ macroServices: novo.macroServices, servicos: novo.serviceCatalog });
  }, []);

  /**
   * Especialidade nova na lista compartilhada. ⚠️ Grava ANTES de mostrar: engolir o erro
   * dizia "salva" para uma tag que não foi gravada (auditor A2, Terceiros). A comparação é a
   * do servidor (sem acento, sem caixa): "eletrica" e "Elétrica" são a mesma.
   */
  const criarEspecialidade = async (nome: string): Promise<{ ok: true; nome: string } | { ok: false; motivo: string }> => {
    const valor = nome.trim();
    if (!valor) return { ok: false, motivo: '' };
    if (estadoDasEspecialidades !== 'pronto') return { ok: false, motivo: 'As especialidades não carregaram.' };
    const existente = especialidades.find(item => mesmaEspecialidade(item, valor));
    if (existente) return { ok: true, nome: existente };
    const proximas = [...especialidades, valor].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    try {
      await saveSettings('thirdPartyTags', { tags: proximas });
      setEspecialidades(proximas);
      return { ok: true, nome: valor };
    } catch (erro) {
      return { ok: false, motivo: mensagemDeErro(erro, 'Falha ao salvar a especialidade.') };
    }
  };

  return {
    diretorio,
    estadoDoDiretorio,
    catalogo,
    estadoDoCatalogo,
    especialidades,
    estadoDasEspecialidades,
    tentarDeNovo,
    guardarTerceiro,
    guardarCatalogo,
    criarEspecialidade,
  };
}
