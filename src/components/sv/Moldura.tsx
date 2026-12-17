import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { BuscarIcon, LuaIcon, NotificacaoIcon, SetaBaixoIcon, SolIcon } from '../icons/src';
import { useIndiceDasNovidades } from '../../novidades/estado';
import { Marca } from './Marca';

/**
 * A MOLDURA DAS TELAS REMODELADAS (F3.1, 12/2026): a barra preta no topo, no lugar da
 * lateral de ícones (ADR-037). Desenho: o `.topo` de `.impeccable/prototipo/gestao.html`
 * e `terceiros.html` — marca, espaço da busca, menu de telas, tema e, à direita, o nome
 * de quem está logado, que abre o menu da conta.
 *
 * ⚠️ UMA LINHA SÓ A PARTIR DE 1024px (`lg`). Abaixo disso (tablet e celular) a barra
 * empilha: marca e conta, depois o menu, depois a busca, como o `@media` de 760px do
 * protótipo. Com o corte em `md` (768) o tablet estourava 183px à direita, e o que
 * passava da borda era a conta e o Sair (medido pelo `largura-da-tela`). Entre 1024 e
 * 1280 o "Escuro" vira só o ícone (o nome segue para o leitor de tela).
 *
 * ⚠️ COM O INÍCIO NO MENU (F3.12, oito telas) A LINHA DE 1024 ESTOUROU 39px: a conta saía
 * da borda com a busca da Gestão no topo (medido pelo `largura-da-tela`, painel em 1024).
 * Entre 1024 e 1280 os vãos encolhem (22→16 entre os blocos, 16→14 entre as telas) e a
 * busca cede até 120px.
 *
 * Quem decide QUAIS telas aparecem é o `App`, com as flags de acesso de cada papel:
 * aqui só se desenha a lista que chega. Esconder item é conforto; quem nega é o servidor.
 *
 * ⚠️ O ANEL DE FOCO vem da regra global de `index.css` (fora de `@layer`, vence o
 * Tailwind), pintado com `--color-roman-primary`. No topo preto a variável vira a tinta
 * clara (o azul daria 2,6:1 sobre o preto); dentro do campo de busca e do menu da conta,
 * que são claros, volta ao azul.
 */

export interface TelaDaMoldura {
  view: string;
  rotulo: string;
  /**
   * O número ao lado do nome (Triagem: mensagens esperando decisão, F3.6). Zero ou
   * ausente, nada aparece. `descricao` é o que o leitor de tela ouve no lugar dele.
   */
  contador?: number;
  /** O servidor parou no teto: o número sai com "+" ("300+"). */
  contadorMais?: boolean;
  descricao?: string;
}

/** O espaço da busca: a tela o preenche com `BuscaDaMoldura`. */
const EspacoDaBusca = createContext<HTMLElement | null>(null);

export interface MolduraProps {
  telaAtual: string;
  /** O menu do topo, já filtrado pelo papel, na ordem dos protótipos. */
  telas: TelaDaMoldura[];
  onIr: (view: string) => void;
  nome: string;
  papel: string;
  /** O tema para o qual o botão leva (o "Escuro" do protótipo quando se está no claro). */
  temaSeguinte: { rotulo: string; escuro: boolean };
  onAlternarTema: () => void;
  onSair: () => void;
  children: ReactNode;
}

export function Moldura({
  telaAtual,
  telas,
  onIr,
  nome,
  papel,
  temaSeguinte,
  onAlternarTema,
  onSair,
  children,
}: MolduraProps) {
  const [espacoDaBusca, setEspacoDaBusca] = useState<HTMLElement | null>(null);
  // ponytail: a busca-padrão do topo ("procura OS e abre a Gestão", Q5) não existe ainda.
  // Gestão e Terceiros trazem a própria; ela nasce com a primeira tela remodelada sem busca.
  const TemaIcon = temaSeguinte.escuro ? LuaIcon : SolIcon;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-sv-chao font-sv text-[14px] leading-[1.45] text-sv-tinta">
      <header className="relative z-[90] flex min-h-[52px] shrink-0 items-center gap-[22px] bg-sv-topo px-[18px] max-xl:gap-4 text-sv-topo-tinta [--color-roman-primary:var(--sv-topo-tinta)] max-lg:flex-wrap max-lg:gap-x-3.5 max-lg:gap-y-2 max-lg:px-3 max-lg:py-2">
        {/* O logo leva à tela de entrada (pedido do dono, 17/12): `home` é o Início de
            Admin/Gestor e as Minhas solicitações do Usuario — o App decide o que desenhar. */}
        <button
          type="button"
          onClick={() => onIr('home')}
          aria-label="Serv3: ir para o Início"
          title="Ir para o Início"
          className="shrink-0 rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sv-amarelo"
        >
          <Marca tamanho={26} tom="escuro" />
        </button>
        <div ref={setEspacoDaBusca} className="flex min-w-[140px] max-w-[600px] flex-1 empty:hidden max-xl:min-w-[120px] max-lg:order-4 max-lg:min-w-0 max-lg:max-w-none max-lg:basis-full" />
        <nav aria-label="Telas" className="flex shrink-0 gap-5 max-xl:gap-3.5 max-lg:order-3 max-lg:shrink max-lg:basis-full max-lg:flex-wrap max-lg:gap-x-3.5 max-lg:gap-y-0">
          {telas.map(tela => {
            const conta = tela.contador && tela.contador > 0 ? tela.contador : 0;
            return (
              <button
                key={tela.view}
                type="button"
                aria-current={telaAtual === tela.view ? 'page' : undefined}
                onClick={() => onIr(tela.view)}
                // ⚠️ O NÚMERO É DESENHADO PELO CSS (`::after` com `data-conta`), não é texto do
                // botão: o nome continua "Triagem" para o leitor de tela (o número vai na
                // descrição) e para os E2E que andam pelo menu pelo nome (`irPara`,
                // `descobrirTelas`). O `aria-label` segura o nome: o Chrome somaria o `::after`.
                aria-label={conta ? tela.rotulo : undefined}
                aria-description={conta ? tela.descricao : undefined}
                data-conta={conta ? `${conta}${tela.contadorMais ? '+' : ''}` : undefined}
                className="inline-flex min-h-[30px] items-center gap-1.5 whitespace-nowrap border-0 border-b-[3px] border-transparent bg-transparent px-0 py-1 text-[15px] text-sv-topo-tinta/65 hover:text-sv-topo-tinta aria-[current=page]:border-sv-amarelo aria-[current=page]:text-sv-topo-tinta data-[conta]:text-sv-topo-tinta data-[conta]:after:inline-flex data-[conta]:after:h-[18px] data-[conta]:after:min-w-5 data-[conta]:after:items-center data-[conta]:after:justify-center data-[conta]:after:rounded-[2px] data-[conta]:after:bg-sv-amarelo data-[conta]:after:px-[5px] data-[conta]:after:text-[13px] data-[conta]:after:font-bold data-[conta]:after:leading-none data-[conta]:after:text-sv-sobre-amarelo data-[conta]:after:tabular-nums data-[conta]:after:content-[attr(data-conta)] max-lg:text-[14px]"
              >
                {tela.rotulo}
              </button>
            );
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2 max-lg:order-2">
          <button
            type="button"
            onClick={onAlternarTema}
            title={`Mudar para o tema ${temaSeguinte.rotulo.toLowerCase()}`}
            className={botaoTopo}
          >
            <TemaIcon size={16} />
            <span className="max-xl:sr-only">{temaSeguinte.rotulo}</span>
          </button>
          <MenuDaConta nome={nome} papel={papel} onSair={onSair} />
        </div>
      </header>
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <EspacoDaBusca.Provider value={espacoDaBusca}>{children}</EspacoDaBusca.Provider>
      </main>
    </div>
  );
}

const botaoTopo =
  'inline-flex h-[30px] items-center gap-1.5 rounded-[3px] border-[1.5px] border-sv-borda-topo bg-transparent px-2.5 text-[13px] text-sv-topo-tinta hover:border-sv-topo-tinta active:translate-y-px';

const itemDoMenu =
  'flex min-h-8 w-full items-center rounded-[2px] border-0 bg-transparent px-2 text-left text-[14px] text-sv-tinta hover:bg-sv-chao';

/**
 * O MENU DA CONTA (decisão do dono, Q1): o nome à direita do topo abre papel e Sair.
 * Botão que mostra/esconde um grupo (padrão "disclosure"), e não `role="menu"`: os itens
 * são botões comuns, alcançados pelo Tab, sem as setas que um menu ARIA prometeria.
 * Fecha com Esc (o foco volta ao nome), clique fora e Tab para fora dele.
 */
function MenuDaConta({ nome, papel, onSair }: Pick<MolduraProps, 'nome' | 'papel' | 'onSair'>) {
  const [aberto, setAberto] = useState(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const idDoMenu = useId();
  // As Novidades da virada (F3.12): o item só existe com o `<Novidades>` montado no App.
  const novidades = useIndiceDasNovidades();

  useEffect(() => {
    if (!aberto) return;
    const fora = (event: MouseEvent) => {
      if (raizRef.current && !raizRef.current.contains(event.target as Node)) setAberto(false);
    };
    // ⚠️ Na CAPTURA e parando ali: o Esc é deste menu. Sem isto o mesmo Esc chegava ao
    // `useAtalhosDaLista` da tela, que fecharia a ficha/o painel aberto junto.
    const esc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setAberto(false);
      botaoRef.current?.focus();
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc, true);
    };
  }, [aberto]);

  return (
    <div
      ref={raizRef}
      className="relative"
      onBlur={event => {
        // Tab para fora fecha; `null` é a janela perdendo o foco, que não é sair do menu.
        const destino = event.relatedTarget as Node | null;
        if (aberto && destino && !raizRef.current?.contains(destino)) setAberto(false);
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        aria-expanded={aberto}
        aria-controls={idDoMenu}
        aria-label={`${nome}, menu da conta`}
        onClick={() => setAberto(atual => !atual)}
        className={`${botaoTopo} max-w-[220px] aria-expanded:border-sv-topo-tinta max-xl:max-w-[170px] max-lg:max-w-[160px]`}
      >
        <span className="truncate">{nome}</span>
        <SetaBaixoIcon size={14} className="shrink-0" />
      </button>
      {aberto && (
        <div
          id={idDoMenu}
          role="group"
          aria-label="Conta"
          className="absolute right-0 top-[calc(100%+6px)] z-[200] grid w-[240px] gap-0.5 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa p-2 text-sv-tinta shadow-[0_8px_20px_var(--sv-sombra)] [--color-roman-primary:var(--sv-azul)]"
        >
          <div className="grid gap-0.5 px-2 pb-2 pt-1">
            <span className="font-semibold [overflow-wrap:anywhere]">{nome}</span>
            <span className="text-[13px] text-sv-tinta-2">{papel}</span>
          </div>
          {novidades && (
            <div className="border-t border-sv-regua pt-1.5">
              <button
                type="button"
                className={`${itemDoMenu} gap-2 font-semibold`}
                onClick={() => {
                  // ⚠️ O foco vai ao nome ANTES: o índice devolve o foco a quem estava com ele
                  // ao abrir, e este item some junto com o menu.
                  botaoRef.current?.focus();
                  setAberto(false);
                  novidades.abrir();
                }}
              >
                <NotificacaoIcon size={16} className="shrink-0 text-sv-tinta-2" />
                Novidades
                <small className="ml-auto text-[12.5px] font-normal text-sv-tinta-2 tabular-nums">{novidades.resumo}</small>
              </button>
            </div>
          )}
          <div className="mt-1 border-t border-sv-regua pt-1.5">
            <button
              type="button"
              className={`${itemDoMenu} font-semibold`}
              onClick={() => {
                setAberto(false);
                onSair();
              }}
            >
              Sair
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * O CAMPO DE BUSCA DA TELA, desenhado no espaço do topo (portal). O estado, o `ref` e
 * as teclas continuam na tela: só o lugar na página muda. Fora de uma Moldura não
 * aparece. `inputRef` e não `ref` para não disputar o nome com o React.
 *
 * ⚠️ O CAMPO TEM 26px DENTRO DOS 34px DA PLACA: o anel de foco global (2px a 2px de
 * distância) cabe inteiro no claro do campo. Com o campo na altura toda, o anel caía
 * sobre o topo preto, onde o azul mede 2,6:1. E a placa tem borda `tinta-3`: no tema
 * escuro o chão do campo contra o topo dá 1,1:1, e sem borda o campo sumia
 * (desvio do protótipo, por contraste, como os de `denso.ts`).
 *
 * Sem o selo "CTRL K" dentro do campo (pedido do dono, 17/12): o atalho continua, em
 * silêncio, e segue na lista de atalhos do pé das telas com lista. `abaixo` é o que desce do campo
 * (as sugestões de OS, `BuscaDeOs`).
 */
export function BuscaDaMoldura({
  inputRef,
  className = '',
  abaixo,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { inputRef: Ref<HTMLInputElement>; abaixo?: ReactNode }) {
  const espaco = useContext(EspacoDaBusca);
  if (!espaco) return null;
  return createPortal(
    <div className="relative flex w-full">
      <label className="flex h-[34px] w-full items-center gap-2.5 rounded-[3px] border-[1.5px] border-sv-tinta-3 bg-sv-chao px-3 text-sv-tinta caret-sv-azul [--color-roman-primary:var(--sv-azul)]">
        <BuscarIcon size={16} className="shrink-0 text-sv-tinta-2" />
        <input
          ref={inputRef}
          type="search"
          autoComplete="off"
          {...input}
          className={`h-[26px] min-w-0 flex-1 border-0 bg-transparent text-[15px] placeholder:text-sv-tinta-3 ${className}`}
        />
      </label>
      {abaixo}
    </div>,
    espaco
  );
}
