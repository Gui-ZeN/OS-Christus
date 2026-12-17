import { useEffect, useState, type CSSProperties, type MouseEvent } from 'react';
import { AguaIcon, ChuvaIcon, SetaDireitaIcon } from '../../components/icons/src';
import { fetchTempoAgora, type TempoAgora } from '../../services/weatherApi';
import { faixaDaChuva, quandoDoPico } from './tempo';
import './inicio.css';

/** O tempo de Fortaleza, uma leitura por visita. `null` enquanto não chegou ou se falhou. */
export function useTempoAgora() {
  const [tempo, setTempo] = useState<TempoAgora | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    void fetchTempoAgora(controle.signal).then(t => {
      if (!controle.signal.aborted) setTempo(t);
    });
    return () => controle.abort();
  }, []);
  return tempo;
}

// As gotas do protótipo: posição, atraso (negativo, para já começarem espalhadas) e onde param.
const GOTAS = [6, 14, 23, 31, 40, 49, 57, 66, 74, 83, 91].map((x, i) => ({
  '--x': `${x}%`,
  '--d': `${-((i * 0.37) % 1.15).toFixed(2)}s`,
  '--y': `${(i * 23) % 60}px`,
}));

interface Props {
  tempo: TempoAgora;
  /** OS de goteira abertas (a placa Goteira da Gestão). */
  osDeAgua: number;
  hrefDaGoteira: string;
  onGoteira: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** Na coluna da agenda (com divisória) ou no corpo, quando a agenda está vazia. */
  naAgenda: boolean;
}

/**
 * O TEMPO, LIGADO AO TRABALHO (o bloco da Hoje, `TempoEmFortaleza`, com a faixa de 90%):
 * dia seco fala baixo; chuva a caminho vira porta para as OS de goteira. Se a fonte
 * falhar, quem chama não desenha nada: clima é contexto, não fila de trabalho.
 */
export function TempoDoInicio({ tempo, osDeAgua, hrefDaGoteira, onGoteira, naAgenda }: Props) {
  const faixa = faixaDaChuva(tempo.chanceDeChuva);
  const graus = `${Math.round(tempo.temperatura)}°`;
  const caixa = naAgenda ? 'border-b border-sv-regua px-4 py-2.5' : 'px-[18px] pt-3.5 max-md:px-3';

  if (faixa === 'seca') {
    return (
      <section aria-label="Tempo em Fortaleza" data-faixa="seca" className={caixa}>
        <div className="flex items-center gap-2.5 text-[14px] text-sv-tinta-2">
          <span className="font-placa text-[20px] font-bold tabular-nums text-sv-tinta">{graus}</span>
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <ChuvaIcon size={16} />
            {tempo.chanceDeChuva}% de chuva nas próximas horas
          </span>
        </div>
      </section>
    );
  }

  const quase = faixa === 'quase';
  return (
    <section aria-label="Tempo em Fortaleza" data-faixa={faixa} className={caixa}>
      <div
        className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[3px] border-[1.5px] border-sv-azul bg-sv-azul-claro py-2 pl-3 pr-2.5 ${
          quase ? 'relative isolate overflow-hidden' : ''
        }`}
      >
        {quase && (
          <span className="inicio-gotas" aria-hidden="true">
            {GOTAS.map((estilo, i) => (
              <i key={i} style={estilo as CSSProperties} />
            ))}
          </span>
        )}
        <ChuvaIcon size={20} className="shrink-0 text-sv-azul" />
        <div className="leading-[1.2]">
          <b className="flex flex-wrap gap-x-[0.3em] font-placa text-[19px] font-bold tabular-nums">
            <span className="whitespace-nowrap">{quase ? 'Chuva quase certa' : 'Pode chover'}</span>
            <span className="whitespace-nowrap">
              · {tempo.chanceDeChuva}% {quandoDoPico(tempo.horasAteOPico)}
            </span>
          </b>
          <small className="block text-[12.5px] tabular-nums text-sv-tinta-2">{graus} agora · previsão</small>
        </div>
        {/* Só com OS de água aberta: senão o botão prometeria uma lista vazia. */}
        {osDeAgua > 0 && (
          <a
            href={hrefDaGoteira}
            onClick={onGoteira}
            aria-label={`${osDeAgua} ${osDeAgua === 1 ? 'OS de goteira aberta' : 'OS de goteira abertas'}: abre a Gestão só com as de água`}
            className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-[3px] border-[1.5px] border-sv-azul bg-sv-placa px-2.5 py-1 text-left text-sv-tinta no-underline hover:bg-sv-chao active:translate-y-px"
          >
            <AguaIcon size={16} className="shrink-0 text-sv-azul" />
            <span>
              <b className="block font-placa text-[17px] font-bold leading-none tabular-nums">{osDeAgua}</b>
              <small className="block whitespace-nowrap text-[12px] text-sv-tinta-2">de goteira</small>
            </span>
            <SetaDireitaIcon size={14} className="shrink-0 text-sv-azul" />
          </a>
        )}
      </div>
    </section>
  );
}
