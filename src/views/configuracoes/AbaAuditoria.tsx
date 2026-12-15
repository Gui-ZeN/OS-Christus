import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertaCirculoIcon, AtualizarIcon, BuscarIcon, CarregandoIcon, FiltrosIcon, ListaIcon } from '../../components/icons/src';
import { BuscaDaMoldura } from '../../components/sv/Moldura';
import { acao, botaoIcone, linkBotao, placaLeve } from '../../components/sv/denso';
import { useAtalhosDaLista } from '../../hooks/useAtalhosDaLista';
import { fetchAuditLogs, type AuditLogEntry } from '../../services/auditLogsApi';
import { formatDateTimeSafe } from '../../utils/date';
import { mensagemDeErro } from '../../utils/errorMessage';
import {
  ator,
  categoriaDe,
  filtrarAuditoria,
  referenciaDaOs,
  resumo,
  rotuloDaAcao,
  ROTULO_DA_CATEGORIA,
  type CategoriaDaAuditoria,
} from './auditoria';
import { barraDaAba, cabecaDaTabela, etiqueta, faixa, vazio } from './estilos';
import { MenuDeFiltro } from './MenuDeFiltro';
import { plural } from './territorio';

/**
 * AUDITORIA (F3.8, só Admin): os últimos 150 registros, como na tela antiga
 * (`AuditLogsView`, que virou esta aba; a rota `audit-logs` abre aqui). A busca subiu
 * para o topo; OS e categoria viraram filtros de múltipla escolha.
 *
 * Cor é categoria, e categoria não se pinta: só a exclusão leva vermelho, porque apagar é
 * destrutivo. O rótulo diz a categoria, e há filtro por ela.
 */
export function AbaAuditoria() {
  const [carga, setCarga] = useState<'carregando' | 'ok' | 'falha'>('carregando');
  const [erro, setErro] = useState<string | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [busca, setBusca] = useState('');
  const [oss, setOss] = useState<string[]>([]);
  const [categorias, setCategorias] = useState<CategoriaDaAuditoria[]>([]);
  const [tecnicos, setTecnicos] = useState(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const geracao = useRef(0);

  const carregar = async () => {
    const minha = ++geracao.current;
    setCarga('carregando');
    setErro(null);
    try {
      const r = await fetchAuditLogs(150, tecnicos);
      if (minha !== geracao.current) return;
      setLogs(r);
      setCarga('ok');
    } catch (error) {
      if (minha !== geracao.current) return;
      setErro(mensagemDeErro(error, 'Falha inesperada.'));
      setCarga('falha');
    }
  };

  useEffect(() => {
    void carregar();
  }, [tecnicos]);

  useAtalhosDaLista({ ativo: true, raizRef, buscaRef, total: 0, onMover: () => {}, onAbrir: () => {} });

  const opcoesDeOs = useMemo(() => {
    const conta = new Map<string, number>();
    for (const l of logs) {
      const os = referenciaDaOs(l);
      if (os) conta.set(os, (conta.get(os) || 0) + 1);
    }
    return [...conta.entries()].sort((a, b) => b[0].localeCompare(a[0], 'pt-BR')).map(([valor, n]) => ({ valor, rotulo: valor, conta: n }));
  }, [logs]);
  const opcoesDeCategoria = useMemo(
    () =>
      (Object.keys(ROTULO_DA_CATEGORIA) as CategoriaDaAuditoria[]).map(c => ({
        valor: c,
        rotulo: ROTULO_DA_CATEGORIA[c],
        conta: logs.filter(l => categoriaDe(l) === c).length,
      })),
    [logs]
  );
  const lista = useMemo(() => filtrarAuditoria(logs, { busca, oss, categorias }), [logs, busca, oss, categorias]);
  const termo = busca.trim();
  const temFiltro = Boolean(termo || oss.length || categorias.length);
  const limpar = () => {
    setBusca('');
    setOss([]);
    setCategorias([]);
  };

  const corpo = () => {
    if (carga === 'carregando' && logs.length === 0) {
      return (
        <div role="status" className="inline-flex items-center gap-2 px-[18px] py-11 text-[15px] text-sv-tinta-2 max-md:px-3">
          <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          Carregando a auditoria…
        </div>
      );
    }
    if (carga === 'falha') {
      return (
        <div role="alert" className={vazio}>
          <b className="inline-flex items-center gap-2 text-[18px] text-sv-vermelho">
            <AlertaCirculoIcon size={20} />A auditoria não carregou.
          </b>
          <span>{erro}</span>
          <button type="button" className={`${acao} mt-2`} onClick={() => void carregar()}>
            <AtualizarIcon size={16} />
            Tentar de novo
          </button>
        </div>
      );
    }
    if (lista.length === 0) {
      return (
        <div className={vazio}>
          <b className="text-[18px] text-sv-tinta">{logs.length ? 'Nenhum registro neste recorte.' : 'Nenhum registro de auditoria.'}</b>
          {temFiltro && (
            <button type="button" className={`${acao} mt-2`} onClick={limpar}>
              Limpar busca e filtros
            </button>
          )}
        </div>
      );
    }
    return (
      <table className="w-full max-w-[1200px] border-collapse">
        <thead className="max-md:hidden">
          <tr>
            <th scope="col" className={`${cabecaDaTabela} pl-[18px]`}>
              Quando
            </th>
            <th scope="col" className={cabecaDaTabela}>
              OS
            </th>
            <th scope="col" className={cabecaDaTabela}>
              O que aconteceu
            </th>
            <th scope="col" className={cabecaDaTabela}>
              Quem
            </th>
          </tr>
        </thead>
        <tbody>
          {lista.map(l => {
            const categoria = categoriaDe(l);
            const os = referenciaDaOs(l);
            return (
              <tr key={l.id} className="bg-sv-placa align-top max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-3 max-md:border-b max-md:border-sv-regua max-md:px-3 max-md:py-2">
                <td className="w-[1%] whitespace-nowrap border-b border-sv-regua py-2 pl-[18px] pr-2 text-[13px] text-sv-tinta-2 tabular-nums max-md:border-0 max-md:p-0">
                  {formatDateTimeSafe(l.createdAt)}
                </td>
                <td className="w-[1%] whitespace-nowrap border-b border-sv-regua px-2 py-2 font-placa text-[15px] font-bold tracking-[0.03em] tabular-nums max-md:border-0 max-md:p-0 max-md:text-right">
                  {os || <span className="font-sv text-[13px] font-normal tracking-normal text-sv-tinta-2">geral</span>}
                </td>
                <td className="border-b border-sv-regua px-2 py-2 max-md:col-span-2 max-md:border-0 max-md:p-0 max-md:pt-1">
                  <span className="flex flex-wrap items-center gap-2 font-semibold">
                    {rotuloDaAcao(l.action)}
                    <span className={categoria === 'exclusao' ? `${etiqueta} border-solid border-sv-vermelho text-sv-vermelho` : etiqueta}>
                      {ROTULO_DA_CATEGORIA[categoria]}
                    </span>
                  </span>
                  <span className="block text-[13.5px] text-sv-tinta-2 [overflow-wrap:anywhere]">{resumo(l) || 'Sem resumo disponível.'}</span>
                </td>
                <td className="border-b border-sv-regua px-2 py-2 pr-3.5 text-[13.5px] [overflow-wrap:anywhere] max-md:col-span-2 max-md:border-0 max-md:p-0">
                  {ator(l.actor)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <div ref={raizRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <BuscaDaMoldura
        inputRef={buscaRef}
        value={busca}
        onChange={event => setBusca(event.target.value)}
        placeholder="Buscar por OS, ação, pessoa ou item"
        aria-label="Buscar na auditoria por OS, ação, pessoa ou item"
      />
      <div role="toolbar" aria-label="Filtrar a auditoria" className={barraDaAba}>
        {carga !== 'falha' && (
          <span className="mr-2 font-semibold tabular-nums max-md:basis-full" aria-live="polite">
            {carga === 'carregando' ? 'Carregando…' : temFiltro ? `${lista.length} de ${plural(logs.length, 'registro', 'registros')}` : plural(logs.length, 'registro', 'registros')}
          </span>
        )}
        <MenuDeFiltro
          rotulo="OS"
          icone={<FiltrosIcon size={16} />}
          opcoes={opcoesDeOs}
          marcados={oss}
          onChange={setOss}
          disabled={carga !== 'ok' || opcoesDeOs.length === 0}
        />
        <MenuDeFiltro
          rotulo="Categoria"
          icone={<ListaIcon size={16} />}
          opcoes={opcoesDeCategoria}
          marcados={categorias}
          onChange={v => setCategorias(v as CategoriaDaAuditoria[])}
          disabled={carga !== 'ok'}
        />
        <button type="button" className={placaLeve} aria-pressed={tecnicos} disabled={carga === 'carregando'} onClick={() => setTecnicos(t => !t)}>
          Registros técnicos
        </button>
        <button
          type="button"
          className={`${botaoIcone} min-h-8 min-w-8`}
          aria-label="Recarregar a auditoria"
          title="Recarregar"
          disabled={carga === 'carregando'}
          onClick={() => void carregar()}
        >
          {carga === 'carregando' ? <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" /> : <AtualizarIcon size={16} />}
        </button>
      </div>
      <div aria-live="polite">
        {termo && carga === 'ok' && (
          <div className={faixa}>
            <BuscarIcon size={16} className="mt-0.5 shrink-0" />
            <span>
              Buscando <b className="font-semibold text-sv-tinta">“{termo}”</b> em OS, ação, pessoa e item ·{' '}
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
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-6">{corpo()}</div>
    </div>
  );
}
