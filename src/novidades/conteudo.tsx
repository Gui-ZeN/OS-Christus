import type { ReactNode } from 'react';
import { CriarOsIcon, LixeiraIcon, SetaLongaDireitaIcon, VincularIcon } from '../components/icons/src';
import { Marca } from '../components/sv/Marca';
import type { TelaDeNovidades } from './memoria';
import { telasDoPapel } from './regra';

/**
 * O QUE CADA QUADRO DIZ (F3.12): um por tela do papel, de 2 a 4 passos. Texto do
 * protótipo aprovado (`.impeccable/prototipo/novidades.html`), conferido contra as telas
 * e contra `docs/onde-esta-cada-coisa.md`, com as decisões do dono de 16/12: Nova OS na
 * Gestão; Equipe, Responsável e a ordem na Gestão; Reincidência nos Indicadores;
 * "Avaliadas como não resolvidas" no Início.
 *
 * As figuras são miniaturas no idioma da tela, em texto (nunca imagem). As que mostram
 * números ou OS levam "Exemplo": no app de verdade, um "6 Nova OS" inventado seria lido
 * como dado. (Desvio do protótipo, que era todo fictício.)
 */
export interface Passo {
  titulo: string;
  texto: ReactNode;
  figura?: ReactNode;
}

export const NOME_DA_TELA: Record<TelaDeNovidades, string> = {
  inicio: 'Início',
  gestao: 'Gestão',
  financeiro: 'Financeiro',
  indicadores: 'Indicadores',
  triagem: 'Triagem',
  terceiros: 'Terceiros',
  catalogo: 'Catálogo',
  configuracoes: 'Configurações',
  minhas: 'Minhas solicitações',
};

/** O título do quadro. A tela de entrada leva a visão geral da virada, daí "no Serv3". */
const NA_TELA: Record<TelaDeNovidades, string> = {
  inicio: 'no Serv3',
  minhas: 'no Serv3',
  gestao: 'na Gestão',
  financeiro: 'no Financeiro',
  indicadores: 'nos Indicadores',
  triagem: 'na Triagem',
  terceiros: 'em Terceiros',
  catalogo: 'no Catálogo',
  configuracoes: 'nas Configurações',
};

export const tituloDoQuadro = (tela: TelaDeNovidades) => `O que mudou ${NA_TELA[tela]}`;

// ── As figuras ──────────────────────────────────────────────────────────────────────
const rotulo = 'mb-1 block text-[12.5px] text-sv-tinta-2';
const Exemplo = () => <span className={rotulo}>Exemplo</span>;
const th = 'border-b-[1.5px] border-sv-regua-forte pb-1 pr-2 text-left text-[12.5px] font-semibold text-sv-tinta-2';
const td = 'border-b border-sv-regua py-[5px] pr-2 align-top';
const placaMini = 'inline-flex h-7 items-center gap-1.5 rounded-[3px] border-[1.5px] px-[9px] font-placa text-[13px] font-bold uppercase tracking-[0.04em]';
const acaoMini = 'inline-flex h-[34px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border-2 px-3 font-placa text-[13px] font-bold uppercase tracking-[0.05em]';

function FigTopo({ telas, destaque }: { telas: TelaDeNovidades[]; destaque: TelaDeNovidades }) {
  return (
    <div aria-hidden="true" className="mt-1.5 grid grid-cols-[54px_minmax(0,1fr)] gap-2.5 max-md:grid-cols-[36px_minmax(0,1fr)]">
      <div>
        <span className={rotulo}>Antes</span>
        <div className="grid content-start justify-items-center gap-1.5 rounded-[3px] bg-sv-topo py-2 opacity-45">
          {[0, 1, 2, 3, 4].map(i => (
            <i key={i} className="block size-[22px] rounded-[3px] border-[1.5px] border-sv-borda-topo" />
          ))}
        </div>
      </div>
      <div>
        <span className={rotulo}>Agora</span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[3px] bg-sv-topo px-2.5 py-2 text-sv-topo-tinta">
          <Marca tamanho={17} tom="escuro" />
          <span className="order-3 flex basis-full flex-wrap gap-x-2.5 gap-y-0.5 text-[12.5px]">
            {telas.map(t => (
              <span key={t} className={`whitespace-nowrap border-b-2 pb-px ${t === destaque ? 'border-sv-amarelo' : 'border-transparent opacity-65'}`}>
                {NOME_DA_TELA[t]}
              </span>
            ))}
          </span>
          <span className="ml-auto flex gap-1.5 text-[12px]">
            <span className="whitespace-nowrap rounded-[2px] border-[1.5px] border-sv-borda-topo px-1.5 py-px">Escuro</span>
            <span className="whitespace-nowrap rounded-[2px] border-[1.5px] border-sv-amarelo px-1.5 py-px">Seu nome ▾</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export function FigDePara({ linhas }: { linhas: Array<[string, string]> }) {
  return (
    <table className="mt-1.5 w-full border-collapse text-[14px]">
      <thead>
        <tr>
          <th scope="col" className={th}>
            Antes
          </th>
          <th scope="col" className={th}>
            Agora
          </th>
        </tr>
      </thead>
      <tbody>
        {linhas.map(([antes, agora]) => (
          <tr key={antes}>
            <td className={`${td} w-[46%] text-sv-tinta-2`}>{antes}</td>
            <td className={`${td} font-semibold`}>
              <SetaLongaDireitaIcon size={14} className="mr-1.5 inline align-[-2px] text-sv-tinta-2" />
              {agora}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FigSaiu({ linhas }: { linhas: Array<[string, string]> }) {
  return (
    <table className="mt-1.5 w-full border-collapse text-[14px]">
      <thead>
        <tr>
          <th scope="col" className={th}>
            O que saiu
          </th>
          <th scope="col" className={th}>
            Uso medido
          </th>
        </tr>
      </thead>
      <tbody>
        {linhas.map(([oque, uso]) => (
          <tr key={oque}>
            <td className={td}>{oque}</td>
            <td className={`${td} whitespace-nowrap text-sv-tinta-2 tabular-nums`}>{uso}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FigTeclas({ lista }: { lista: Array<[string[], string]> }) {
  return (
    <dl aria-label="Atalhos" className="mt-1.5 grid grid-cols-3 gap-x-3.5 gap-y-1.5 max-md:grid-cols-2">
      {lista.map(([teclas, oque]) => (
        <div key={oque} className="flex min-w-0 items-center gap-1.5">
          <dt className="inline-flex flex-none gap-[3px]">
            {teclas.map(t => (
              <kbd
                key={t}
                className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[2px] border-[1.5px] border-b-[2.5px] border-sv-tinta-3 bg-sv-placa px-[5px] font-placa text-[12px] font-bold tracking-[0.04em] text-sv-tinta"
              >
                {t}
              </kbd>
            ))}
          </dt>
          <dd className="text-[13.5px] text-sv-tinta-2">{oque}</dd>
        </div>
      ))}
    </dl>
  );
}

function FigNumeros({ linhas }: { linhas: Array<[number, string, string]> }) {
  return (
    <div aria-hidden="true" className="mt-1.5">
      <Exemplo />
      <div className="border-t-2 border-sv-regua-forte">
        {linhas.map(([n, oque, destino]) => (
          <div key={oque} className="grid min-h-10 grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-sv-regua">
            <b className="text-right font-placa text-[26px] font-extrabold leading-none tabular-nums">{n}</b>
            <span className="font-semibold">{oque}</span>
            <small className="whitespace-nowrap text-[12.5px] text-sv-tinta-2">{destino}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function FigAbas({ abas }: { abas: string[] }) {
  return (
    <div aria-hidden="true" className="mt-1.5 flex flex-wrap gap-x-4 border-b border-sv-regua">
      {abas.map((aba, i) => (
        <span
          key={aba}
          className={`whitespace-nowrap border-b-[3px] py-1 text-[14px] ${i === 0 ? 'border-sv-amarelo font-semibold text-sv-tinta' : 'border-transparent text-sv-tinta-2'}`}
        >
          {aba}
        </span>
      ))}
    </div>
  );
}

// ── O conteúdo ──────────────────────────────────────────────────────────────────────
const SAIU_DA_VIRADA: Array<[string, string]> = [
  ['Cobrar e “o fornecedor apareceu?”', '0 cobranças'],
  ['Sino de notificações', '1 clique'],
  ['Duplicar OS', '0 vezes'],
  ['Negrito, itálico e foto no texto', '0 em 712 textos'],
  ['Editar a hora de um registro', '0 em 828'],
  ['Aguardo retorno', '0 vezes'],
];

export function passosDaTela(tela: TelaDeNovidades, papel: string | null | undefined): Passo[] {
  if (!telasDoPapel(papel).includes(tela)) return [];
  const admin = papel === 'Admin';
  const usuario = papel === 'Usuario';
  const telas = telasDoPapel(papel);

  switch (tela) {
    case 'inicio':
      return [
        {
          titulo: 'As telas agora ficam no alto',
          texto: (
            <>
              A barra de ícones da esquerda saiu. Cada tela tem o nome escrito aqui em cima. À direita ficam o tema e o seu nome; o{' '}
              <b>Sair</b> e as <b>Novidades</b> estão no menu do seu nome.
            </>
          ),
          figura: <FigTopo telas={telas} destaque="inicio" />,
        },
        {
          titulo: 'Onde foi parar',
          texto: 'Nada do que acontece com a OS mudou: as etapas, os e-mails e o link de acompanhamento são os mesmos. Mudou o lugar das coisas.',
          figura: (
            <FigDePara
              linhas={[
                ['Hoje', 'Início (esta tela)'],
                ['Caixa de Entrada', 'Gestão, no painel da OS'],
                ['Gestão de OS', 'Gestão'],
                ['Nova OS, na Caixa', 'Nova OS, na Gestão'],
                ['E-mails sem OS, no topo da Caixa', 'Triagem'],
                ['Terceiros e Catálogo, em Configurações', 'Terceiros e Catálogo, no alto'],
                ...(admin ? ([['Auditoria', 'Configurações › Auditoria']] as Array<[string, string]>) : []),
              ]}
            />
          ),
        },
        {
          titulo: 'O Início mostra o que precisa de você',
          texto: (
            <>
              Cada número abre a <b>Gestão já filtrada</b>. Número zerado não aparece. As OS que o solicitante avaliou como{' '}
              <b>não resolvidas</b> também aparecem aqui. As próximas ações (vencidas, hoje e esta semana) ficam na coluna da direita, com o
              tempo de Fortaleza.
            </>
          ),
          figura: (
            <FigNumeros
              linhas={[
                [3, 'Nova OS para triar', 'Gestão › Nova OS'],
                [5, 'Sem responsável', 'Gestão › Sem responsável'],
                [2, 'Avaliadas como não resolvidas', 'Gestão · estas OS'],
              ]}
            />
          ),
        },
        {
          titulo: 'O que saiu, porque ninguém usava',
          texto: 'Medido em produção nos últimos 60 dias. A lista e a @menção no texto continuam.',
          figura: <FigSaiu linhas={SAIU_DA_VIRADA} />,
        },
      ];

    case 'gestao':
      return [
        {
          titulo: 'A Caixa e a Gestão de OS viraram uma tela só',
          texto: (
            <>
              Clique numa OS e o <b>painel abre ao lado</b>: conversa, nota interna, resposta ao solicitante, anexos, cópias e as ações. A lista
              não sai do lugar. A <b>Nova OS</b> que ficava na Caixa agora fica aqui.
            </>
          ),
          figura: (
            <FigDePara
              linhas={[
                ['Caixa de Entrada: conversa e propriedades', 'Painel da OS'],
                ['Gestão de OS: a tabela', 'A lista, à esquerda'],
                ['Nova OS, na Caixa', 'Nova OS, aqui na Gestão'],
                ['Aceitar OS', 'Triar'],
                ['Duplicar OS', 'Saiu (0 vezes em 60 dias)'],
              ]}
            />
          ),
        },
        {
          titulo: 'Placas no lugar dos filtros',
          texto: (
            <>
              O número de cada placa aparece antes do clique. <b>Sedes</b>, <b>Equipe</b>, <b>Responsável</b>, <b>Minhas</b> e{' '}
              <b>Concluídas</b> completam o recorte, e todo filtro aceita várias opções. Clique em <b>Etapa · dias</b>, no cabeçalho da lista, para alternar entre as{' '}
              <b>mais paradas</b> e as <b>mais recentes</b>.
            </>
          ),
          figura: (
            <div aria-hidden="true" className="mt-1.5">
              <Exemplo />
              <div className="flex flex-wrap gap-1.5">
                <span className={`${placaMini} border-sv-tinta bg-sv-tinta text-sv-chao`}>
                  Todas <b className="tabular-nums">96</b>
                </span>
                <span className={`${placaMini} border-sv-regua-forte`}>
                  Nova OS <b className="tabular-nums">3</b>
                </span>
                <span className={`${placaMini} border-sv-vermelho text-sv-vermelho`}>
                  Travadas <b className="tabular-nums">7</b>
                </span>
                <span className={`${placaMini} border-sv-regua-forte`}>
                  Suspensas <b className="tabular-nums">2</b>
                </span>
                <span className={`${placaMini} border-sv-azul text-sv-azul`}>
                  Goteira <b className="tabular-nums">3</b>
                </span>
                <span className={`${placaMini} border-sv-regua-forte`}>
                  Sem responsável <b className="tabular-nums">5</b>
                </span>
              </div>
            </div>
          ),
        },
        {
          titulo: 'Sem tirar a mão do teclado',
          texto: (
            <>
              A busca (<b>Ctrl K</b>) procura em <b>todas</b> as OS, mesmo fora dos filtros. A lista de atalhos fica sempre no pé da tela.
            </>
          ),
          figura: (
            <FigTeclas
              lista={[
                [['Ctrl', 'K'], 'busca em tudo'],
                [['↑', '↓'], 'anda na lista'],
                [['Enter'], 'abre a OS'],
                [['E'], 'troca a etapa'],
                [['1–6'], 'escolhe a etapa'],
                [['A'], 'atribui'],
                [['P'], 'edita a OS'],
                [['R'], 'escreve'],
                [['Ctrl', 'Enter'], 'envia'],
              ]}
            />
          ),
        },
        {
          titulo: 'Nova OS se aceita no Triar',
          texto: (
            <>
              Na OS em Nova OS, o <b>Triar</b> (tecla T) pede equipe, urgência, ambiente e andar de uma vez. Recusar não pede ambiente nem
              andar. Depois do aceite, a OS ganha um nome que diz onde é:
            </>
          ),
          figura: (
            <div className="mt-1.5 grid gap-1.5">
              {(
                [
                  ['Antes do Triar', 'DL - Torneira do banheiro quebrada'],
                  ['Depois', 'DL - Banheiro - 2º - Torneira do banheiro quebrada'],
                  ['No e-mail', 'O assunto não muda, para a conversa não se partir.'],
                ] as Array<[string, string]>
              ).map(([quando, nome]) => (
                <div
                  key={quando}
                  className="grid grid-cols-[112px_minmax(0,1fr)] items-baseline gap-2 border-b border-sv-regua py-1.5 max-md:grid-cols-[minmax(0,1fr)] max-md:gap-0"
                >
                  <span className="text-[12.5px] text-sv-tinta-2">{quando}</span>
                  <span className="font-semibold [overflow-wrap:anywhere]">{nome}</span>
                </div>
              ))}
            </div>
          ),
        },
      ];

    case 'financeiro':
      return [
        {
          titulo: 'As mesmas contas, com filtros que lembram de você',
          texto: (
            <>
              Orçado, realizado e diferença seguem as regras de antes. Os filtros aceitam várias opções e ficam guardados para a próxima visita.{' '}
              <b>Vermelho só quando o realizado passou do orçado.</b>
            </>
          ),
          figura: (
            <div aria-hidden="true" className="mt-1.5">
              <Exemplo />
              <table className="w-full border-collapse text-[13.5px] tabular-nums">
                <thead>
                  <tr>
                    {['OS', 'Orçado', 'Realizado', 'Diferença'].map((c, i) => (
                      <th key={c} className={`${th} ${i ? 'pl-2 pr-0 text-right' : ''}`}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className={td}>OS-0287</td>
                    <td className={`${td} pr-0 text-right`}>R$ 4.800,00</td>
                    <td className={`${td} pr-0 text-right`}>R$ 5.150,00</td>
                    <td className={`${td} pr-0 text-right font-semibold text-sv-vermelho`}>+R$ 350,00</td>
                  </tr>
                  <tr>
                    <td className={td}>OS-0264</td>
                    <td className={`${td} pr-0 text-right`}>R$ 2.300,00</td>
                    <td className={`${td} pr-0 text-right`}>R$ 2.100,00</td>
                    <td className={`${td} pr-0 text-right`}>−R$ 200,00</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ),
        },
        {
          titulo: 'Salvar e próxima',
          texto: (
            <>
              Ao salvar um orçado ou um realizado, a <b>próxima OS que ainda não tem aquele valor</b> já abre, na ordem da tela. Uma fila de
              notas se lança sem voltar à lista.
            </>
          ),
          figura: (
            // Como no rodapé do modal (`RodapeDoModal`): o principal é o Salvar; o "Salvar e próxima" é de apoio.
            <div aria-hidden="true" className="mt-1.5 flex flex-wrap gap-2">
              <span className={`${acaoMini} border-sv-regua-forte bg-sv-placa`}>Salvar e próxima</span>
              <span className={`${acaoMini} border-sv-azul bg-sv-azul text-sv-sobre-azul`}>Salvar</span>
            </div>
          ),
        },
        {
          titulo: 'Solte o PDF na linha',
          texto:
            'Arraste o PDF da nota até a linha da OS: o Realizado abre com a nota anexada. Para achar uma OS, digite o número (287, 0287 ou OS-0287), mesmo fora dos filtros. Clicar no número abre a OS na Gestão.',
          figura: (
            <FigTeclas
              lista={[
                [['↑', '↓'], 'anda na lista'],
                [['Enter'], 'abre o orçado'],
                [['Esc'], 'fecha'],
              ]}
            />
          ),
        },
      ];

    case 'indicadores':
      return [
        {
          titulo: 'Fila agora e No período',
          texto: (
            <>
              Em cima, como a fila está neste momento. Embaixo, o que aconteceu nos meses marcados: clicar num mês <b>troca</b> o período, e
              “+ juntar outro mês” soma.
            </>
          ),
          figura: (
            <div aria-hidden="true" className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13.5px]">
              <span className="inline-flex h-7 items-center rounded-[3px] border-[1.5px] border-sv-regua px-2.5">out/2026</span>
              <span className="inline-flex h-7 items-center rounded-[3px] border-[1.5px] border-sv-regua px-2.5">nov/2026</span>
              <span className="inline-flex h-7 items-center rounded-[3px] border-[1.5px] border-sv-tinta bg-sv-tinta px-2.5 font-semibold text-sv-chao">
                dez/2026
              </span>
              <em className="font-semibold not-italic text-sv-azul">+ juntar outro mês</em>
            </div>
          ),
        },
        usuario
          ? {
              titulo: 'Filtros de várias opções, guardados para você',
              texto:
                'Os seis filtros aceitam várias opções e mostram quantas OS há em cada uma. Ficam guardados para a próxima visita. O PDF sai com os mesmos números da tela.',
            }
          : {
              titulo: 'Clique no número e veja as OS',
              texto: (
                <>
                  Um número, uma barra ou um nome abre a <b>Gestão só com aquelas OS</b>. Os filtros aceitam várias opções e ficam guardados. O
                  PDF sai com os mesmos números da tela.
                </>
              ),
              figura: <FigNumeros linhas={[[9, 'Paradas há mais de 30 dias', 'abre a Gestão · estas OS']]} />,
            },
        ...(usuario
          ? []
          : [
              {
                titulo: 'A Reincidência veio para cá',
                texto: (
                  <>
                    Os lugares com mais de uma OS no período, que ficavam na Reincidência da Gestão de OS, agora estão em{' '}
                    <b>Locais com repetição</b>, com o “Só goteira”. Clique no número para abrir essas OS na Gestão.
                  </>
                ),
                figura: <FigDePara linhas={[['Gestão de OS › Reincidência', 'Indicadores › Locais com repetição']]} />,
              },
            ]),
        {
          titulo: 'Saiu o que sempre dava zero',
          texto: 'Medido em produção em 15/12, nas 521 OS.',
          figura: (
            <FigSaiu
              linhas={[
                ['Painel de cobrança', '0 cobranças em 60 dias'],
                ['Aguardando pagamento', '0 OS'],
                ['Em garantia', '0 OS'],
              ]}
            />
          ),
        },
      ];

    case 'triagem':
      return [
        {
          titulo: 'E-mails sem OS têm tela própria',
          texto: (
            <>
              O número ao lado de <b>Triagem</b>, no alto, diz quantas mensagens esperam decisão. Dá para ver sem abrir a tela.
            </>
          ),
          figura: <FigDePara linhas={[['Faixa no topo da Caixa de Entrada', 'Triagem, no alto, com o número']]} />,
        },
        {
          titulo: 'Vincular, Criar OS ou Descartar',
          texto: (
            <>
              Cada mensagem sugere <b>até 5 OS</b> para vincular. Se outra pessoa resolveu a mesma mensagem antes, aparece “Fechar e ir para a
              próxima”.
            </>
          ),
          figura: (
            <div aria-hidden="true" className="mt-1.5 flex flex-wrap gap-2">
              <span className={`${acaoMini} border-sv-azul bg-sv-azul text-sv-sobre-azul`}>
                <VincularIcon size={16} />
                Vincular
              </span>
              <span className={`${acaoMini} border-sv-regua-forte bg-sv-placa`}>
                <CriarOsIcon size={16} />
                Criar OS
              </span>
              <span className={`${acaoMini} border-sv-regua-forte bg-sv-placa`}>
                <LixeiraIcon size={16} />
                Descartar
              </span>
            </div>
          ),
        },
      ];

    case 'terceiros':
      return [
        {
          titulo: 'Terceiros saiu de Configurações',
          texto: (
            <>
              Lista à esquerda e ficha ao lado, com as <b>OS abertas</b> de cada terceiro, as próximas visitas e o contato.
            </>
          ),
          figura: <FigDePara linhas={[['Configurações › Catálogo técnico › Terceiros', 'Terceiros, no alto']]} />,
        },
        {
          titulo: 'A lista pronta para o WhatsApp',
          texto: 'Na ficha, copie as OS abertas do terceiro num texto pronto para colar na conversa. O terceiro não recebe e-mail do Serv3.',
          figura: (
            <>
              <div aria-hidden="true" className="mt-1.5">
                <Exemplo />
                <div className="whitespace-pre-wrap rounded-[3px] border-[1.5px] border-sv-regua bg-sv-chao px-2.5 py-2 text-[13px] leading-normal tabular-nums [overflow-wrap:anywhere]">
                  {'*OS abertas com Refrigeração Aldeota* (2)\nOS-0291 · DL, Sala · Em execução\nOS-0305 · EUS, Piscina · Em orçamento'}
                </div>
              </div>
              <FigTeclas
                lista={[
                  [['N'], 'novo terceiro'],
                  [['Ctrl', 'K'], 'busca'],
                  [['↑', '↓'], 'anda'],
                ]}
              />
            </>
          ),
        },
      ];

    case 'catalogo':
      return [
        {
          titulo: 'O catálogo tem tela própria',
          texto: 'Os serviços ficam agrupados por macroserviço, com filtro de várias opções e a busca no alto.',
          figura: <FigDePara linhas={[['Configurações › Catálogo técnico', 'Catálogo, no alto']]} />,
        },
        {
          titulo: 'Parecidos antes de criar, Desfazer depois de desativar',
          texto: (
            <>
              Ao digitar um serviço novo, os <b>parecidos</b> aparecem antes, para não nascer repetido. Desativar um serviço tem <b>Desfazer</b>{' '}
              por 8 segundos. Renomear um macroserviço não muda as OS já classificadas.
            </>
          ),
        },
      ];

    case 'configuracoes':
      return admin
        ? [
            {
              titulo: 'Seis abas, uma por assunto',
              texto: (
                <>
                  A <b>Auditoria</b> virou a última aba. A Saúde do E-mail está em Integrações, e “Quem autoriza” em Comunicação. Catálogo e
                  Terceiros saíram daqui: têm tela própria.
                </>
              ),
              figura: <FigAbas abas={['Acessos', 'Território', 'Comunicação', 'Prioridades', 'Integrações', 'Auditoria']} />,
            },
            {
              titulo: 'Território: inteira ou só estas sedes',
              texto: (
                <>
                  Cada região de uma pessoa é “<b>inteira</b> (inclui sedes futuras)” ou “<b>só estas sedes</b>”. Antes de salvar, o quadro “Quem
                  passa a ver” mostra quem ganha acesso.
                </>
              ),
            },
          ]
        : [
            {
              titulo: 'Aqui fica o Território',
              texto: 'Você cria sedes e regiões. Editar e excluir ficam com o Admin. Catálogo e Terceiros saíram daqui e têm tela própria no alto.',
              figura: <FigAbas abas={['Território']} />,
            },
            {
              titulo: 'Sede nova, só onde a região é sua inteira',
              texto: (
                <>
                  Você cria sede nas regiões que tem <b>inteiras</b> (as que incluem sedes futuras). A busca procura em código, nome, apelido e
                  região, por cima dos filtros.
                </>
              ),
            },
          ];

    case 'minhas':
      return [
        {
          titulo: 'As telas agora ficam no alto',
          texto: (
            <>
              <b>Minhas solicitações</b> e <b>Indicadores</b> ficam aqui em cima. O <b>Sair</b> e as <b>Novidades</b> estão no menu do seu
              nome, à direita.
            </>
          ),
          figura: <FigTopo telas={telas} destaque="minhas" />,
        },
        {
          titulo: 'Precisa de você',
          texto: (
            <>
              Quando uma entrega espera a sua validação, ou uma OS concluída espera a sua avaliação, ela aparece <b>primeiro</b>, com o botão
              pronto.
            </>
          ),
          figura: (
            <div aria-hidden="true" className="mt-1.5">
              <Exemplo />
              <div className="rounded-[3px] border-2 border-sv-regua-forte">
                <b className="block border-b border-sv-regua px-2.5 py-1.5 font-placa text-[14px] font-extrabold uppercase tracking-[0.05em]">
                  Precisa de você (2)
                </b>
                {(
                  [
                    ['OS-0291', 'Ar da sala 204 pingando', 'Validar', true],
                    ['OS-0270', 'Lâmpadas do corredor queimadas', 'Avaliar', false],
                  ] as Array<[string, string, string, boolean]>
                ).map(([os, assunto, botao, principal]) => (
                  <div key={os} className="flex items-center gap-2.5 border-b border-sv-regua px-2.5 py-1.5 text-[13.5px] last:border-b-0">
                    <span className="min-w-0 truncate">
                      <b>{os}</b> · {assunto}
                    </span>
                    <span
                      className={`${acaoMini} ml-auto h-7 ${principal ? 'border-sv-azul bg-sv-azul text-sv-sobre-azul' : 'border-sv-regua-forte bg-sv-placa'}`}
                    >
                      {botao}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ),
        },
        {
          titulo: 'Uma lista só',
          texto: (
            <>
              As abertas vêm primeiro, com as paradas há mais tempo no topo. A etapa tem o mesmo nome do link de acompanhamento.{' '}
              <b>Nova solicitação</b> já vem com seu nome e e-mail e volta para esta lista.
            </>
          ),
        },
      ];
  }
}

/** "Onde foi parar", no fim do índice (menu do nome › Novidades). */
export function ondeFoiParar(papel: string | null | undefined): Array<[string, string]> {
  if (papel === 'Usuario') {
    return [
      ['Início (Painel de Tickets)', 'Minhas solicitações'],
      ['Validar e avaliar', 'Minhas solicitações › Precisa de você'],
      ['Sair', 'seu nome › Sair'],
    ];
  }
  return [
    ['Hoje', 'Início'],
    ['Caixa de Entrada', 'Gestão › painel da OS'],
    ['Gestão de OS', 'Gestão'],
    ['Nova OS, na Caixa', 'Gestão › Nova OS'],
    ['Aceitar OS', 'Gestão › Triar'],
    ['Reincidência, na Gestão de OS', 'Indicadores › Locais com repetição'],
    ['E-mails sem OS', 'Triagem'],
    ['Sair', 'seu nome › Sair'],
    ...(papel === 'Admin' ? ([['Auditoria', 'Configurações › Auditoria']] as Array<[string, string]>) : []),
  ];
}
