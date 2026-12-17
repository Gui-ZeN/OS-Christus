import { useEffect, useMemo, useRef, useState } from 'react';
import { OkIcon, SetaDireitaIcon, SetaEsquerdaIcon } from '../components/icons/src';
import { Dialogo } from '../components/sv/Dialogo';
import { acao, acaoPrincipal, linkBotao } from '../components/sv/denso';
import { FigDePara, NOME_DA_TELA, ondeFoiParar, passosDaTela, tituloDoQuadro } from './conteudo';
import { publicarIndice, useTelaNaFrente } from './estado';
import {
  agoraEmFortaleza,
  dataHoraLegivel,
  gravarNovidades,
  lerNovidades,
  marcarVista,
  type MemoriaDeNovidades,
  type TelaDeNovidades,
} from './memoria';
import { telaParaAbrir, telasDoPapel } from './regra';

/**
 * AS NOVIDADES POR TELA (F3.12, a virada). Desenho: `.impeccable/prototipo/novidades.html`.
 *
 * Montado UMA vez no App, para quem está logado. Ele não sabe que tela está na frente: cada
 * tela conta por `useNovidadesDaTela` (ver `estado.ts`). Daqui saem três coisas:
 *  · o QUADRO, que abre sozinho na 1ª visita a cada tela do papel (regra em `regra.ts`);
 *  · o ÍNDICE, aberto pelo menu do nome › Novidades: rever qualquer quadro e religar;
 *  · o AVISO no pé da tela depois de Pular/Esc e de "Não mostrar de novo", dizendo onde rever.
 *
 * Pular, Esc e o X contam como visto: o quadro daquela tela não volta sozinho.
 */
type Fim = 'fim' | 'pular' | 'nunca';

export function Novidades({ email, papel }: { email: string; papel: string }) {
  const frente = useTelaNaFrente();
  const [dono, setDono] = useState(email);
  const [memoria, setMemoria] = useState<MemoriaDeNovidades>(() => lerNovidades(email));
  const [aberto, setAberto] = useState<{ tela: TelaDeNovidades; origem: 'primeira' | 'indice' } | null>(null);
  const [indiceAberto, setIndiceAberto] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; vez: number } | null>(null);

  // Outra pessoa entrou nesta aba (sair e entrar sem recarregar): o "já vi" é o dela.
  if (dono !== email) {
    setDono(email);
    setMemoria(lerNovidades(email));
    setAberto(null);
    setIndiceAberto(false);
  }

  const gravar = (nova: MemoriaDeNovidades) => {
    gravarNovidades(email, nova);
    setMemoria(nova);
  };

  const paraAbrir = aberto || indiceAberto ? null : telaParaAbrir(frente, papel, memoria);
  useEffect(() => {
    if (paraAbrir) setAberto({ tela: paraAbrir, origem: 'primeira' });
  }, [paraAbrir]);

  // O item "Novidades" do menu do nome só existe enquanto este componente está montado.
  const telas = telasDoPapel(papel);
  const vistas = telas.filter(t => memoria.vistas[t]).length;
  const resumo = `${vistas} de ${telas.length} ${telas.length === 1 ? 'vista' : 'vistas'}`;
  useEffect(() => {
    if (!telas.length) return;
    publicarIndice({
      resumo,
      abrir: () => {
        setAberto(null);
        setIndiceAberto(true);
      },
    });
    return () => publicarIndice(null);
  }, [resumo, telas.length]);

  useEffect(() => {
    if (!aviso) return;
    const tempo = window.setTimeout(() => setAviso(null), 6000);
    return () => window.clearTimeout(tempo);
  }, [aviso]);
  const avisar = (texto: string) => setAviso(atual => ({ texto, vez: (atual?.vez ?? 0) + 1 }));

  const fecharQuadro = (como: Fim) => {
    if (!aberto) return;
    const vista = marcarVista(memoria, aberto.tela, agoraEmFortaleza());
    gravar(como === 'nunca' ? { ...vista, desligadas: true } : vista);
    setAberto(null);
    if (como === 'nunca') avisar('Novidades desligadas. Para rever ou religar: seu nome › Novidades.');
    else if (como === 'pular' && aberto.origem === 'primeira') avisar('Para rever depois: seu nome › Novidades.');
  };

  return (
    <>
      {aberto && <Quadro key={aberto.tela} tela={aberto.tela} papel={papel} onFechar={fecharQuadro} />}
      {indiceAberto && (
        <Indice
          papel={papel}
          memoria={memoria}
          onRever={tela => {
            setIndiceAberto(false);
            setAberto({ tela, origem: 'indice' });
          }}
          onMostrar={mostrar => gravar({ ...memoria, desligadas: !mostrar })}
          onFechar={() => setIndiceAberto(false)}
        />
      )}
      {/* A região viva existe sempre: a que nasce junto com o texto o leitor de tela costuma perder. */}
      <div
        className={`pointer-events-none fixed bottom-11 left-[18px] z-[150] flex max-w-[min(640px,calc(100vw-36px))] items-center gap-2.5 rounded-[3px] bg-sv-tinta px-3.5 py-2.5 font-sv text-[14px] text-sv-chao shadow-[0_6px_18px_var(--sv-sombra)] transition-opacity duration-200 motion-reduce:transition-none max-md:bottom-3 max-md:left-3 ${
          aviso ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {aviso && <OkIcon size={16} className="shrink-0 text-sv-amarelo" />}
        <span role="status">{aviso?.texto}</span>
      </div>
    </>
  );
}

const acaoLeve =
  'inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-2 border-transparent bg-transparent px-3 font-placa text-[13px] font-bold uppercase tracking-[0.05em] text-sv-tinta hover:bg-sv-chao active:translate-y-px';

/** A aba que está na frente no menu do topo: para onde o foco volta se quem abriu sumiu. */
const telaAtualNoTopo = () => document.querySelector<HTMLElement>('nav[aria-label="Telas"] [aria-current="page"]');

function Quadro({ tela, papel, onFechar }: { tela: TelaDeNovidades; papel: string; onFechar: (como: Fim) => void }) {
  const passos = useMemo(() => passosDaTela(tela, papel), [tela, papel]);
  const [i, setI] = useState(0);
  const [anuncio, setAnuncio] = useState('');
  const raiz = useRef<HTMLDivElement>(null);
  const proximo = useRef<HTMLButtonElement>(null);
  const ultimo = i === passos.length - 1;
  const passo = passos[i];

  const andar = (quanto: number) => {
    const novo = i + quanto;
    if (novo < 0) return;
    if (novo >= passos.length) return onFechar('fim');
    setI(novo);
    setAnuncio(`Passo ${novo + 1} de ${passos.length}: ${passos[novo].titulo}`);
  };
  const andarAgora = useRef(andar);
  useEffect(() => {
    andarAgora.current = andar;
  });

  // ← → trocam o passo com o foco em qualquer ponto do quadro, inclusive no X.
  useEffect(() => {
    const dialogo = raiz.current?.closest('dialog');
    if (!dialogo) return;
    const teclas = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      andarAgora.current(event.key === 'ArrowRight' ? 1 : -1);
    };
    dialogo.addEventListener('keydown', teclas);
    return () => dialogo.removeEventListener('keydown', teclas);
  }, []);

  // ⚠️ O botão com o foco pode ter sumido (Voltar no 1º passo): o foco iria para o `body`.
  const primeiraVez = useRef(true);
  useEffect(() => {
    if (primeiraVez.current) {
      primeiraVez.current = false;
      return;
    }
    if (raiz.current?.parentElement) raiz.current.parentElement.scrollTop = 0;
    if (!raiz.current?.closest('dialog')?.contains(document.activeElement)) proximo.current?.focus();
  }, [i]);

  if (!passo) return null;
  return (
    <Dialogo
      titulo={tituloDoQuadro(tela)}
      subtitulo={<span className="tabular-nums">{`Passo ${i + 1} de ${passos.length}`}</span>}
      onFechar={() => onFechar('pular')}
      focoDeVolta={telaAtualNoTopo}
    >
      <div ref={raiz} className="grid grid-cols-[minmax(0,1fr)] content-start gap-2">
        <h3 className="font-placa text-[21px] font-extrabold leading-[1.1] [text-wrap:balance]">{passo.titulo}</h3>
        <p className="max-w-[62ch] text-[15px] text-sv-tinta-2 max-md:text-[14.5px] [&_b]:font-semibold [&_b]:text-sv-tinta">{passo.texto}</p>
        {passo.figura}
        <div aria-hidden="true" className="mt-2 flex gap-1">
          {passos.map((_, k) => (
            <i key={k} className={`h-1 flex-1 rounded-[1px] ${k <= i ? 'bg-sv-regua-forte' : 'bg-sv-regua'}`} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="button" className={`${linkBotao} text-[13.5px]`} onClick={() => onFechar('nunca')}>
            Não mostrar de novo
          </button>
          <span className="ml-auto flex gap-2 max-md:ml-0 max-md:flex-1 max-md:justify-end">
            {!ultimo && (
              <button type="button" className={acaoLeve} onClick={() => onFechar('pular')}>
                Pular
              </button>
            )}
            {i > 0 && (
              <button type="button" className={acao} onClick={() => andar(-1)}>
                <SetaEsquerdaIcon size={16} />
                Voltar
              </button>
            )}
            <button
              ref={proximo}
              type="button"
              data-foco-inicial
              className={acaoPrincipal}
              // O 2º clique de um duplo clique não pula um passo nem fecha o quadro sem ler o último.
              onClick={event => {
                if (event.detail > 1) return;
                andar(1);
              }}
            >
              {ultimo ? (
                <>
                  <OkIcon size={16} />
                  Entendi
                </>
              ) : (
                <>
                  Próximo
                  <SetaDireitaIcon size={16} />
                </>
              )}
            </button>
          </span>
        </div>
        <span className="sr-only" aria-live="polite">
          {anuncio}
        </span>
      </div>
    </Dialogo>
  );
}

function Indice({
  papel,
  memoria,
  onRever,
  onMostrar,
  onFechar,
}: {
  papel: string;
  memoria: MemoriaDeNovidades;
  onRever: (tela: TelaDeNovidades) => void;
  onMostrar: (mostrar: boolean) => void;
  onFechar: () => void;
}) {
  const [recado, setRecado] = useState('');
  return (
    <Dialogo titulo="Novidades da atualização" onFechar={onFechar} focoDeVolta={telaAtualNoTopo} largura="w-[min(620px,calc(100vw-32px))]">
      <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3.5">
        <p className="text-[14px] text-sv-tinta-2">Escolha uma tela para rever o que mudou nela.</p>
        <ul className="m-0 list-none p-0">
          {telasDoPapel(papel).map((tela, k) => {
            const vista = memoria.vistas[tela];
            return (
              <li key={tela}>
                <button
                  type="button"
                  data-foco-inicial={k === 0 || undefined}
                  onClick={() => onRever(tela)}
                  className="flex min-h-10 w-full items-center gap-2.5 border-0 border-b border-sv-regua bg-transparent px-1.5 py-1 text-left text-sv-tinta hover:bg-sv-chao"
                >
                  <b className="text-[15px] font-semibold">{NOME_DA_TELA[tela]}</b>
                  <span className="ml-auto inline-flex items-center gap-2 whitespace-nowrap">
                    {vista ? (
                      <small className="text-[13px] text-sv-tinta-2 tabular-nums">visto em {dataHoraLegivel(vista)}</small>
                    ) : (
                      <small className="text-[13px] font-semibold">ainda não visto</small>
                    )}
                    <SetaDireitaIcon size={14} className="text-sv-tinta-2" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <label className="flex items-start gap-2 text-[14px]">
          <input
            type="checkbox"
            checked={!memoria.desligadas}
            onChange={event => {
              const mostrar = event.target.checked;
              onMostrar(mostrar);
              setRecado(
                mostrar
                  ? 'Quadros religados: aparecem nas telas que você ainda não viu.'
                  : 'Quadros desligados. Esta lista continua no menu do seu nome.'
              );
            }}
            className="mt-0.5 size-[18px] flex-none"
          />
          <span>
            Mostrar o quadro na primeira vez que eu abrir cada tela
            <small className="block text-[13px] text-sv-tinta-2">Desmarcado, nenhum quadro abre sozinho. Esta lista continua aqui.</small>
          </span>
        </label>
        <p role="status" className="min-h-[1lh] text-[13px] text-sv-tinta-2">
          {recado}
        </p>
        <h3 className="border-b-[1.5px] border-sv-regua-forte pb-1 font-placa text-[15px] font-extrabold uppercase tracking-[0.05em]">
          Onde foi parar
        </h3>
        <FigDePara linhas={ondeFoiParar(papel)} />
        <div className="flex justify-end">
          <button type="button" className={acao} onClick={onFechar}>
            Fechar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
