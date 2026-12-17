import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AdicionarIcon, AlertaCirculoIcon, AnexoIcon, CarregandoIcon, EnviarIcon, FecharIcon, ListaIcon, OkIcon } from '../../components/icons/src';
import { acao, acaoPrincipal, botaoIcone, linkBotao } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { inserirMencao, mencaoNoCursor, pessoasDaMencao, type GuardaDeRascunhos, type Mencao } from '../../hooks/compositorDaOs';
import { useCompositorDaOs } from '../../hooks/useCompositorDaOs';
import { AVISAR_DO_TETO_A_PARTIR_DE, TETO_DO_TEXTO } from '../../hooks/useEscrever';
import { fetchDirectory, type DirectoryUser } from '../../services/directoryApi';
import { enderecoDoSolicitante } from '../../services/ticketEmail/destinatarios';
import type { Ticket } from '../../types';
import { repairMojibake } from '../../utils/text';
import { parseEmailTokens, sugerirInteressados } from '../../utils/recipients';
import { emLista } from './emLista';

/** A tecla R da Gestão foca este campo. */
export const ID_DO_TEXTO_DO_COMPOSITOR = 'compositor-da-os-texto';

/*
 * O modo é um grupo de rádio de verdade (setas trocam, o leitor anuncia "marcado"): o
 * rádio fica escondido e a placa é o rótulo. O foco aparece na placa, porque o rádio
 * escondido não tem onde desenhar o anel.
 * ⚠️ Borda `--tinta-3`, e não a `--regua` do protótipo: 1,32:1 não serve de contorno de
 * controle (o mesmo desvio de `components/sv/denso`).
 */
const modoBase =
  'relative inline-flex h-[26px] cursor-pointer items-center rounded-[3px] border-[1.5px] border-sv-tinta-3 px-2 font-placa text-[12px] font-bold uppercase tracking-[0.06em] text-sv-tinta-2 hover:text-sv-tinta has-checked:border-sv-regua-forte has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sv-azul';
const TOM_DO_MODO = {
  interna: 'has-checked:bg-sv-amarelo has-checked:text-sv-sobre-amarelo',
  solicitante: 'has-checked:border-sv-azul has-checked:bg-sv-azul has-checked:text-sv-sobre-azul',
} as const;

/** A placa de um anexo ou de um e-mail: o `.chip` do protótipo. */
const chip =
  'inline-flex max-w-full items-center gap-1 rounded-[3px] border-[1.5px] border-sv-regua-forte bg-sv-placa py-px pl-2 pr-0.5 text-[13px]';
/** O × de dentro da placa: 24 px de alvo. */
const tirarDaPlaca =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-tinta';

/**
 * O TETO DO TEXTO, perto dele: a mesma regra do `AvisoDoTeto` da Caixa (teto e limiar
 * de `useEscrever`), na pele da Sinalização (F3.2). Some longe do limite; perto, conta;
 * acima, diz o que fazer. Nunca corta: `maxLength` truncaria uma colagem em silêncio.
 */
function AvisoDoTeto({ tamanho }: { tamanho: number }) {
  if (tamanho < AVISAR_DO_TETO_A_PARTIR_DE) return null;
  const passou = tamanho > TETO_DO_TEXTO;
  return (
    <p className={`-mt-1 text-[12px] tabular-nums ${passou ? 'text-sv-vermelho' : 'text-sv-tinta-2'}`}>
      {tamanho.toLocaleString('pt-BR')} de {TETO_DO_TEXTO.toLocaleString('pt-BR')} caracteres
      {passou && <span role="alert"> — passou do limite. Encurte o texto para enviar.</span>}
    </p>
  );
}

/**
 * PARA E CÓPIAS (F3.3): a linha "Para · Cc" do protótipo, só na resposta ao solicitante.
 * As cópias são DA OS: o que se mexe aqui vai ao PATCH no envio, antes da resposta
 * (`useCompositorDaOs`). O campo de digitar é desta OS (`key` no pai): o meio-endereço
 * não passa para a próxima com J/K.
 */
function LinhaDasCopias({
  email,
  copias,
  onAdicionar,
  onTirar,
}: {
  email: string;
  copias: string[];
  onAdicionar: (emails: string[]) => void;
  onTirar: (email: string) => void;
}) {
  const [digitado, setDigitado] = useState('');
  const [invalidos, setInvalidos] = useState<string[]>([]);
  const idDoAviso = `${ID_DO_TEXTO_DO_COMPOSITOR}-copia-invalida`;

  /** Vários de uma vez (vírgula, ponto e vírgula, espaço): os bons entram; os ruins ficam no campo, ditos. */
  const adicionar = () => {
    const { valid, invalid } = parseEmailTokens(digitado);
    if (valid.length > 0) onAdicionar(valid);
    setInvalidos(invalid);
    setDigitado(invalid.join(', '));
  };

  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-1 text-[13px]">
        <span className="text-sv-tinta-2">Para</span>
        <span className={`${chip} pr-2 [overflow-wrap:anywhere]`}>{email || 'sem e-mail de solicitante'}</span>
        <span className="ml-1 text-sv-tinta-2">Cc</span>
        <ul role="list" aria-label="Cópias desta OS" className="contents">
          {copias.map(copia => (
            <li key={copia} className={chip}>
              <span className="min-w-0 [overflow-wrap:anywhere]">{copia}</span>
              <button type="button" className={tirarDaPlaca} aria-label={`Tirar ${copia} da cópia`} onClick={() => onTirar(copia)}>
                <FecharIcon size={14} />
              </button>
            </li>
          ))}
        </ul>
        <input
          type="text"
          inputMode="email"
          autoComplete="off"
          value={digitado}
          onChange={event => {
            setDigitado(event.target.value);
            if (invalidos.length) setInvalidos([]);
          }}
          onKeyDown={event => {
            // ⚠️ Enter num campo de formulário ENVIARIA a mensagem: aqui ele só acrescenta.
            if (event.key === 'Enter') {
              event.preventDefault();
              adicionar();
            }
          }}
          aria-label="Acrescentar cópia (e-mail; vários separados por vírgula)"
          aria-invalid={invalidos.length > 0 || undefined}
          aria-describedby={invalidos.length ? idDoAviso : undefined}
          placeholder="+ cópia (Enter)"
          className="h-7 w-44 min-w-0 max-w-full rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 bg-transparent px-2 text-[13px] text-sv-tinta placeholder:text-sv-tinta-2 focus-visible:border-solid focus-visible:border-sv-azul"
        />
      </div>
      {invalidos.length > 0 && (
        <p id={idDoAviso} role="alert" className="flex items-start gap-1.5 text-[12px] text-sv-tinta">
          <AlertaCirculoIcon size={14} className="mt-px shrink-0 text-sv-vermelho" />
          <span className="[overflow-wrap:anywhere]">
            {invalidos.length === 1 ? 'Não parece e-mail' : 'Não parecem e-mails'}: {invalidos.join(', ')}. Corrija e tecle Enter.
          </span>
        </p>
      )}
    </div>
  );
}

type Diretorio = null | 'carregando' | 'falhou' | DirectoryUser[];

/**
 * O COMPOSITOR NO RODAPÉ DO PAINEL DA OS (F2.1c, 12/2026). Desenho: o `form.compor` de
 * `.impeccable/prototipo/gestao.html`, sem a aba Diretoria (saiu em 04/12/2026).
 *
 * Quem envia é o `useCompositorDaOs`, o mesmo da conversa da Gestão antiga: aqui só a
 * pele. O "para onde vai" fica SEMPRE à vista, colado no botão, e muda junto com a cor
 * do modo e o rótulo do botão — mandar ao solicitante o que era da casa não tem desfazer.
 *
 * Desde a F3.3: as cópias se editam (com as sugestões da sede), o `@` marca uma pessoa
 * do diretório, a mensagem só com anexo vai, o modo volta à nota interna depois de
 * enviar, e o envio de outra OS que falhou aparece aqui, com o caminho de volta.
 */
export function CompositorDaOs({
  ticket,
  guarda,
  onAbrirOs,
}: {
  ticket: Ticket;
  guarda: GuardaDeRascunhos;
  onAbrirOs?: (id: string) => void;
}) {
  // O modo volta à nota interna depois de enviar (decisão do dono, F3.3).
  const c = useCompositorDaOs(ticket, guarda, { voltarParaInterna: true });
  const { tickets } = useApp();
  const arquivoRef = useRef<HTMLInputElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const interna = c.modo === 'interna';
  const email = enderecoDoSolicitante(ticket);
  const solicitante = repairMojibake(ticket.requester || '') || 'o solicitante';
  const idDoDestino = `${ID_DO_TEXTO_DO_COMPOSITOR}-destino`;
  const idDaLista = `${ID_DO_TEXTO_DO_COMPOSITOR}-pessoas`;

  /*
   * SUGESTÕES, não preenchimento: quem decide quem recebe e-mail é quem escreve. O "8 de
   * 12" deixa a sugestão conferível (a mesma regra da Caixa, `sugerirInteressados`).
   */
  const chaveDasCopias = c.copias.join(',');
  const sede = ticket.siteId || ticket.sede;
  const sugestoes = useMemo(
    () => (interna ? [] : sugerirInteressados(tickets, { sede, jaEscolhidos: chaveDasCopias ? chaveDasCopias.split(',') : [] })),
    [interna, tickets, sede, chaveDasCopias]
  );

  // ── @menção ────────────────────────────────────────────────────────────────────
  // ⚠️ Mora no componente, que segue vivo de uma OS para outra: fecha no `blur`, e
  // trocar de OS sempre passa por um clique ou tecla fora do campo.
  const [mencao, setMencao] = useState<Mencao | null>(null);
  const [indice, setIndice] = useState(0);
  // O `@` que a pessoa dispensou com Esc não reabre a lista a cada letra.
  const dispensada = useRef<number | null>(null);
  // O diretório só é pedido no primeiro `@`: quem nunca marca ninguém não paga a consulta.
  const [diretorio, setDiretorio] = useState<Diretorio>(null);
  const pessoas = mencao && Array.isArray(diretorio) ? pessoasDaMencao(diretorio, mencao.consulta) : [];
  const ativa = pessoas.length ? Math.min(indice, pessoas.length - 1) : -1;

  const carregarDiretorio = () => {
    if (diretorio !== null && diretorio !== 'falhou') return;
    setDiretorio('carregando');
    fetchDirectory()
      .then(d => setDiretorio(d.users))
      .catch(erro => {
        console.error('Gestão: o diretório da @menção não carregou.', erro);
        setDiretorio('falhou');
      });
  };

  const lerMencao = (campo: HTMLTextAreaElement) => {
    const achada = mencaoNoCursor(campo.value, campo.selectionStart ?? campo.value.length);
    if (achada && achada.inicio === dispensada.current) return setMencao(null);
    dispensada.current = null;
    setMencao(achada);
    setIndice(0);
    if (achada) carregarDiretorio();
  };

  /**
   * Insere `@Nome ` no texto e, na resposta ao solicitante, põe o e-mail nas cópias.
   * ⚠️ Na nota interna, SÓ o texto (decisão do Chefe, ressalva R2 do `seguranca`): a Caixa
   * punha em cópia em qualquer modo, e quem foi marcado numa nota que não sai do Serv3
   * entrava em silêncio na cópia da próxima resposta.
   */
  const escolher = (pessoa: DirectoryUser) => {
    if (!mencao) return;
    const { texto, cursor } = inserirMencao(c.texto, mencao, repairMojibake(pessoa.name));
    c.setTexto(texto);
    if (!interna) c.adicionarCopias([pessoa.email]);
    setMencao(null);
    requestAnimationFrame(() => {
      campoRef.current?.focus();
      campoRef.current?.setSelectionRange(cursor, cursor);
    });
  };

  const enviar = (event?: FormEvent) => {
    event?.preventDefault();
    void c.enviar();
  };

  /** "Lista": as linhas da seleção (ou a do cursor) viram itens "- "; o foco volta ao texto. */
  const formatarLista = () => {
    const campo = campoRef.current;
    if (!campo) return;
    const feito = emLista(c.texto, campo.selectionStart ?? c.texto.length, campo.selectionEnd ?? c.texto.length);
    c.setTexto(feito.texto);
    requestAnimationFrame(() => {
      campo.focus();
      campo.setSelectionRange(feito.inicio, feito.fim);
    });
  };

  const teclaNoTexto = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mencao) {
      // ⚠️ Esc fecha SÓ a lista: sem parar aqui, a Gestão tiraria o foco do campo.
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dispensada.current = mencao.inicio;
        setMencao(null);
        return;
      }
      if (pessoas.length > 0 && !event.ctrlKey && !event.metaKey) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const passo = event.key === 'ArrowDown' ? 1 : -1;
          setIndice((ativa + passo + pessoas.length) % pessoas.length);
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          escolher(pessoas[ativa]);
          return;
        }
      }
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) enviar(event);
  };

  const falha = c.falhaDeOutra;
  const voltarA = (id: string) => {
    onAbrirOs?.(id);
    requestAnimationFrame(() => document.getElementById(ID_DO_TEXTO_DO_COMPOSITOR)?.focus());
  };

  return (
    <form
      aria-label="Escrever na OS"
      onSubmit={enviar}
      // `mt-auto`: com pouca conversa, o compositor fica no pé do painel, e não no meio.
      className="sticky bottom-0 z-[1] mt-auto grid gap-2 border-t-2 border-sv-regua-forte bg-sv-placa px-4 pb-3 pt-2.5"
    >
      {/* O ENVIO DE OUTRA OS QUE FALHOU com a pessoa aqui (F3.3): antes ficava calado na OS
          de onde saiu. Sempre montado, para o leitor de tela ouvir quando chega. */}
      {/* Vazio, a margem negativa come o vão da grade: sem aviso, o desenho não muda. */}
      <div aria-live="assertive" className="empty:-mb-2">
        {falha && (
          <div className="flex flex-wrap items-start gap-x-2 gap-y-1 border-l-4 border-sv-vermelho bg-sv-chao py-1.5 pl-2 pr-1 text-[13px] text-sv-tinta">
            <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
            <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {/* ⚠️ Não diz "não saiu": o erro incerto é "pode ter sido gravada", e a frase dele vale. */}
              Envio da <b className="font-semibold tabular-nums">{falha.osId}</b>: {falha.erro}
            </p>
            <button type="button" className={linkBotao} onClick={() => voltarA(falha.osId)}>
              Voltar à {falha.osId}
            </button>
            <button
              type="button"
              className={tirarDaPlaca}
              aria-label={`Dispensar o aviso da ${falha.osId}`}
              onClick={c.dispensarFalhaDeOutra}
            >
              <FecharIcon size={14} />
            </button>
          </div>
        )}
      </div>

      <fieldset className="flex flex-wrap items-center gap-1">
        <legend className="sr-only">Para quem</legend>
        {c.modos.map(m => (
          <label key={m} className={`${modoBase} ${TOM_DO_MODO[m]}`}>
            <input
              type="radio"
              name="modo-do-compositor"
              value={m}
              checked={c.modo === m}
              onChange={() => c.setModo(m)}
              className="sr-only"
            />
            {m === 'interna' ? 'Nota interna' : 'Solicitante'}
          </label>
        ))}
      </fieldset>

      {!interna && (
        <>
          <LinhaDasCopias
            key={ticket.id}
            email={email}
            copias={c.copias}
            onAdicionar={c.adicionarCopias}
            onTirar={c.tirarCopia}
          />
          {sugestoes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-[12px]">
              <span className="text-sv-tinta-2">Costumam entrar nesta sede:</span>
              {sugestoes.map(s => (
                <button
                  key={s.email}
                  type="button"
                  onClick={() => c.adicionarCopias([s.email])}
                  title={`Em ${s.vezes} das ${s.de} OS desta sede`}
                  aria-label={`Pôr ${s.email} em cópia (em ${s.vezes} das ${s.de} OS desta sede)`}
                  className="inline-flex min-h-6 max-w-full items-center gap-1 rounded-[3px] border-[1.5px] border-dashed border-sv-tinta-3 px-1.5 text-sv-tinta hover:border-solid hover:bg-sv-chao"
                >
                  <AdicionarIcon size={14} className="shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{s.email}</span>
                  <span className="shrink-0 tabular-nums text-sv-tinta-2">
                    {s.vezes} de {s.de}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <textarea
        ref={campoRef}
        id={ID_DO_TEXTO_DO_COMPOSITOR}
        value={c.texto}
        onChange={event => {
          c.setTexto(event.target.value);
          lerMencao(event.target);
        }}
        onKeyDown={teclaNoTexto}
        onBlur={() => setMencao(null)}
        rows={3}
        aria-label={interna ? 'Nota interna' : `Mensagem a ${solicitante}`}
        aria-describedby={idDoDestino}
        aria-autocomplete="list"
        aria-controls={pessoas.length ? idDaLista : undefined}
        aria-activedescendant={ativa >= 0 ? `${idDaLista}-${ativa}` : undefined}
        placeholder={interna ? 'Nota interna… @ marca uma pessoa' : `Escrever a ${solicitante}… vai por e-mail · @ marca uma pessoa`}
        className={`min-h-[60px] w-full resize-y rounded-[3px] border-2 bg-sv-placa px-2.5 py-2 text-[14px] text-sv-tinta placeholder:text-sv-tinta-3 ${
          interna ? 'border-sv-regua-forte' : 'border-sv-azul'
        }`}
      />

      {mencao && (
        <div className="-mt-1 rounded-[3px] border-2 border-sv-regua-forte bg-sv-placa">
          <p id={`${idDaLista}-titulo`} className="border-b border-sv-tinta-3 px-2 py-1 text-[12px] text-sv-tinta-2">
            {interna ? 'Marcar pessoa · só no texto da nota' : 'Marcar pessoa · entra em cópia'}
          </p>
          {diretorio === null || diretorio === 'carregando' ? (
            <p className="px-2 py-1.5 text-[13px] text-sv-tinta-2">Buscando pessoas…</p>
          ) : diretorio === 'falhou' ? (
            <p className="px-2 py-1.5 text-[13px] text-sv-tinta">A lista de pessoas não carregou. Digite de novo para tentar.</p>
          ) : pessoas.length === 0 ? (
            <p className="px-2 py-1.5 text-[13px] text-sv-tinta-2">Ninguém com “{mencao.consulta}” no cadastro.</p>
          ) : (
            <ul id={idDaLista} role="listbox" aria-labelledby={`${idDaLista}-titulo`} className="max-h-44 overflow-y-auto py-0.5">
              {pessoas.map((pessoa, i) => (
                <li
                  key={pessoa.id}
                  id={`${idDaLista}-${i}`}
                  role="option"
                  aria-selected={i === ativa}
                  // `mousedown`, e não `click`: o campo não perde o foco (o `blur` fecharia a lista).
                  onMouseDown={event => {
                    event.preventDefault();
                    escolher(pessoa);
                  }}
                  className={`flex min-h-7 cursor-pointer flex-wrap items-baseline gap-x-2 px-2 py-1 text-[13px] ${
                    i === ativa ? 'bg-sv-azul-claro shadow-[inset_3px_0_0_var(--sv-azul)]' : 'hover:bg-sv-chao'
                  }`}
                >
                  <span className="font-semibold text-sv-tinta">{repairMojibake(pessoa.name)}</span>
                  <span className="min-w-0 text-sv-tinta-2 [overflow-wrap:anywhere]">{pessoa.email}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {pessoas.length ? `${pessoas.length} ${pessoas.length === 1 ? 'pessoa' : 'pessoas'}; setas escolhem, Enter marca.` : ''}
      </span>

      <AvisoDoTeto tamanho={c.texto.trim().length} />

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <button
          type="button"
          className={botaoIcone}
          aria-label="Anexar arquivo"
          title="Anexar arquivo"
          onClick={() => arquivoRef.current?.click()}
        >
          <AnexoIcon size={16} />
        </button>
        {/* O ADR-037 manda a lista ficar (11 usos, 7 pessoas). Negrito e itálico, não. */}
        <button
          type="button"
          className={botaoIcone}
          aria-label="Lista"
          title="Lista: põe “- ” no começo das linhas selecionadas (ou da linha do cursor)"
          onClick={formatarLista}
        >
          <ListaIcon size={16} />
        </button>
        <input
          ref={arquivoRef}
          type="file"
          multiple
          hidden
          onChange={event => {
            // ⚠️ Ler os arquivos ANTES de limpar o campo (o mesmo cuidado do modal).
            const novos = Array.from(event.target.files || []);
            c.anexar(novos);
            event.target.value = '';
          }}
        />
        {c.arquivos.map((arquivo, i) => (
          <span key={`${arquivo.name}-${i}`} className={chip}>
            <AnexoIcon size={14} className="shrink-0" />
            <span className="min-w-0 truncate">{arquivo.name}</span>
            <button type="button" className={tirarDaPlaca} aria-label={`Tirar ${arquivo.name}`} onClick={() => c.tirarAnexo(i)}>
              <FecharIcon size={14} />
            </button>
          </span>
        ))}
        {/* Para onde vai, colado no botão: é aqui que a pessoa decide. */}
        <span id={idDoDestino} className="min-w-0 flex-1 text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">
          {/* Nota interna: sem aviso na tela (dono, 17/12) — a etiqueta "Nota interna" já diz; a
              regra de quem vê continua no servidor. */}
          {interna ? null : email ? (
            <>
              Vai por e-mail para <b className="font-semibold text-sv-tinta">{email}</b>
              {c.copias.length > 0 && (
                <>
                  , com cópia para <span className="tabular-nums">{c.copias.length}</span> {c.copias.length === 1 ? 'pessoa' : 'pessoas'}
                </>
              )}
            </>
          ) : (
            'Esta OS não tem e-mail de solicitante: a mensagem fica registrada, mas nada é enviado.'
          )}
        </span>
        <button
          type="submit"
          className={`${interna ? acao : acaoPrincipal} ml-auto`}
          disabled={!c.podeEnviar}
          title={c.ocupadoCom ? `A mensagem da ${c.ocupadoCom} ainda está saindo` : 'Ctrl Enter'}
        >
          {c.enviando ? (
            <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />
          ) : interna ? (
            <OkIcon size={16} />
          ) : (
            <EnviarIcon size={16} />
          )}
          {c.enviando ? (interna ? 'Registrando…' : 'Enviando…') : interna ? 'Registrar' : 'Enviar e-mail'}
        </button>
      </div>

      {/* Sempre montado: região viva que nasce junto com o texto não é lida. */}
      <div aria-live="polite" className="-mt-2 text-[13px] [&>p]:mt-2">
        {c.enviando ? (
          <p className="sr-only">{interna ? 'Registrando a nota…' : 'Enviando a mensagem…'}</p>
        ) : c.ocupadoCom ? (
          <p className="text-sv-tinta-2">A mensagem da {c.ocupadoCom} ainda está saindo; depois, dá para enviar esta.</p>
        ) : c.erro ? (
          <p role="alert" className="flex items-start gap-1.5 text-sv-tinta">
            <AlertaCirculoIcon size={14} className="mt-0.5 shrink-0 text-sv-vermelho" />
            {c.erro}
          </p>
        ) : c.aviso ? (
          <p className="text-sv-tinta-2">{c.aviso}</p>
        ) : null}
      </div>
    </form>
  );
}
