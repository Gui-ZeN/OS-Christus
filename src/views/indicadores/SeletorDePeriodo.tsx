import { useEffect, useId, useRef, useState } from 'react';
import { CalendarioIcon, SetaBaixoIcon, SetaDireitaIcon, SetaEsquerdaIcon } from '../../components/icons/src';
import { acao, botaoIcone, campo, linkBotao, numeroDaPlaca, placaFiltro } from '../../components/sv/denso';
import {
  MESES_CURTOS,
  NOMES_DOS_MESES,
  alternarMes,
  chaveDoMes,
  mesesEmOrdem,
  trocarMes,
  type ModoDoPeriodo,
  type Periodo,
} from './periodo';

const ATALHOS: Array<[ModoDoPeriodo, string]> = [
  // "30 dias", e não "Este mês": é o que o atalho sempre fez (defeito 6 da F3.10).
  ['month', '30 dias'],
  ['semester', '6 meses'],
  ['custom', '12 meses'],
];

/**
 * O PERÍODO (F3.10): atalhos, meses de um ano, ou intervalo de datas.
 *
 * ⚠️ CLICAR NUM MÊS TROCA DE MÊS e fecha (decisão do dono, 15/12). Juntar meses é a opção
 * EXPLÍCITA "+ juntar outro mês": com ela ligada, cada clique marca ou desmarca, e a
 * caixa fica aberta até o "Pronto". No protótipo o clique comum já somava, e quem queria
 * trocar de outubro para novembro ficava com os dois.
 */
export function SeletorDePeriodo({
  periodo,
  rotulo,
  anos,
  onChange,
}: {
  periodo: Periodo;
  rotulo: string;
  anos: number[];
  onChange: (periodo: Periodo) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [juntando, setJuntando] = useState(false);
  const [ano, setAno] = useState(() => new Date().getFullYear());
  const [ini, setIni] = useState(periodo.ini);
  const [fim, setFim] = useState(periodo.fim);
  const [erro, setErro] = useState('');
  const raizRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const idDoGrupo = useId();
  const anoMin = Math.min(...anos, new Date().getFullYear());
  const anoMax = Math.max(...anos, new Date().getFullYear());
  const marcados = periodo.modo === 'meses' ? mesesEmOrdem(periodo) : [];

  const fechar = () => {
    setAberto(false);
    setJuntando(false);
    botaoRef.current?.focus();
  };

  useEffect(() => {
    if (!aberto) return;
    const fora = (event: MouseEvent) => {
      if (raizRef.current && !raizRef.current.contains(event.target as Node)) {
        setAberto(false);
        setJuntando(false);
      }
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setAberto(false);
      setJuntando(false);
      botaoRef.current?.focus();
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc, true);
    };
  }, [aberto]);

  const abrir = () => {
    if (aberto) return fechar();
    // Abre no ano do último mês marcado; sem mês, no ano de hoje.
    setAno(marcados.length ? Number(marcados[marcados.length - 1].slice(0, 4)) : new Date().getFullYear());
    setIni(periodo.ini);
    setFim(periodo.fim);
    setErro('');
    setJuntando(false);
    setAberto(true);
  };

  const escolherMes = (mes: number) => {
    const chave = chaveDoMes(ano, mes);
    if (juntando) {
      onChange(alternarMes(periodo, chave));
      return;
    }
    onChange(trocarMes(periodo, chave));
    fechar();
  };

  const aplicarIntervalo = () => {
    if (!ini || !fim) return setErro('Escolha o início e o fim do período.');
    if (fim < ini) return setErro('O fim do período vem antes do início.');
    onChange({ ...periodo, modo: 'range', ini, fim });
    fechar();
  };

  return (
    <div
      ref={raizRef}
      className="relative inline-flex"
      onBlur={event => {
        const destino = event.relatedTarget as Node | null;
        if (aberto && destino && !raizRef.current?.contains(destino)) {
          setAberto(false);
          setJuntando(false);
        }
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        className={`${placaFiltro} max-w-[320px]`}
        aria-expanded={aberto}
        aria-controls={aberto ? idDoGrupo : undefined}
        aria-label={`Período: ${rotulo}`}
        onClick={abrir}
      >
        <CalendarioIcon size={16} className="shrink-0" />
        <span className={`${numeroDaPlaca} truncate`}>{rotulo}</span>
        <SetaBaixoIcon size={16} className="shrink-0" />
      </button>
      {aberto && (
        <div
          id={idDoGrupo}
          role="group"
          aria-label="Escolher o período"
          className="absolute left-0 top-[38px] z-20 grid w-[300px] gap-2.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2.5 shadow-[0_8px_20px_var(--sv-sombra)] max-sm:fixed max-sm:left-3 max-sm:right-3 max-sm:top-auto max-sm:w-auto"
        >
          <div className="grid grid-cols-3 gap-[5px]">
            {ATALHOS.map(([modo, texto], i) => (
              <button
                key={modo}
                type="button"
                autoFocus={i === 0}
                className={opcao}
                aria-pressed={periodo.modo === modo}
                onClick={() => {
                  onChange({ ...periodo, modo, meses: [] });
                  fechar();
                }}
              >
                {texto}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between border-t border-sv-regua pt-2 font-placa text-[16px] font-bold tracking-[0.04em]">
            <button type="button" className={botaoIcone} aria-label="Ano anterior" disabled={ano <= anoMin} onClick={() => setAno(a => a - 1)}>
              <SetaEsquerdaIcon size={16} />
            </button>
            <span className="tabular-nums" aria-live="polite">
              {ano}
            </span>
            <button type="button" className={botaoIcone} aria-label="Próximo ano" disabled={ano >= anoMax} onClick={() => setAno(a => a + 1)}>
              <SetaDireitaIcon size={16} />
            </button>
          </div>
          <p className="text-[12.5px] text-sv-tinta-2" aria-live="polite">
            {juntando ? 'Clique nos meses para juntar ou tirar. Os números contam só os marcados.' : 'Clique num mês para ver só ele.'}
          </p>
          <div className="grid grid-cols-4 gap-1" role="group" aria-label={`Meses de ${ano}`}>
            {MESES_CURTOS.map((curto, mes) => (
              <button
                key={curto}
                type="button"
                className={opcao}
                aria-label={`${NOMES_DOS_MESES[mes]} de ${ano}`}
                aria-pressed={marcados.includes(chaveDoMes(ano, mes))}
                onClick={() => escolherMes(mes)}
              >
                {curto}
              </button>
            ))}
          </div>
          {marcados.length > 0 && (
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-sv-tinta-2">
              <span className="tabular-nums">
                {marcados.length} {marcados.length === 1 ? 'mês marcado' : 'meses marcados'}
              </span>
              {juntando ? (
                <button type="button" className={linkBotao} onClick={fechar}>
                  Pronto
                </button>
              ) : (
                <button type="button" className={linkBotao} onClick={() => setJuntando(true)}>
                  + juntar outro mês
                </button>
              )}
            </div>
          )}

          <div className="grid gap-1.5 border-t border-sv-regua pt-2">
            <span className="text-[12.5px] font-semibold text-sv-tinta-2">Período personalizado</span>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
              <input
                type="date"
                aria-label="Início do período"
                value={ini}
                onChange={event => {
                  setIni(event.target.value);
                  setErro('');
                }}
                className={`${campo} h-8 px-1.5 text-[13px]`}
              />
              <span className="text-[13px] text-sv-tinta-2">até</span>
              <input
                type="date"
                aria-label="Fim do período"
                value={fim}
                onChange={event => {
                  setFim(event.target.value);
                  setErro('');
                }}
                className={`${campo} h-8 px-1.5 text-[13px]`}
              />
            </div>
            <div role="alert" className="text-[13px] font-semibold text-sv-vermelho empty:hidden">
              {erro}
            </div>
            <button type="button" className={acao} onClick={aplicarIntervalo}>
              Aplicar intervalo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const opcao =
  'h-[30px] rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-sv-placa text-[13px] font-semibold text-sv-tinta hover:border-sv-regua-forte aria-pressed:border-sv-tinta aria-pressed:bg-sv-tinta aria-pressed:text-sv-chao';
