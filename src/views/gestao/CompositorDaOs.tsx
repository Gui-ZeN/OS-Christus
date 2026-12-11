import { useRef, type FormEvent } from 'react';
import { AlertaCirculoIcon, AnexoIcon, CarregandoIcon, EnviarIcon, FecharIcon, OkIcon } from '../../components/icons/src';
import { acao, acaoPrincipal, botaoIcone } from '../../components/sv/denso';
import type { GuardaDeRascunhos } from '../../hooks/compositorDaOs';
import { useCompositorDaOs } from '../../hooks/useCompositorDaOs';
import { AVISAR_DO_TETO_A_PARTIR_DE, TETO_DO_TEXTO } from '../../hooks/useEscrever';
import { enderecoDoSolicitante } from '../../services/ticketEmail/destinatarios';
import type { Ticket } from '../../types';
import { repairMojibake } from '../../utils/text';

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
 * O COMPOSITOR NO RODAPÉ DO PAINEL DA OS (F2.1c, 12/2026). Desenho: o `form.compor` de
 * `.impeccable/prototipo/gestao.html`, sem a aba Diretoria (saiu em 04/12/2026).
 *
 * Quem envia é o `useCompositorDaOs`, o mesmo da conversa da Gestão antiga: aqui só a
 * pele. O "para onde vai" fica SEMPRE à vista, colado no botão, e muda junto com a cor
 * do modo e o rótulo do botão — mandar ao solicitante o que era da casa não tem desfazer.
 * Os destinatários só se leem; editá-los é da F2.2b.
 */
export function CompositorDaOs({ ticket, guarda }: { ticket: Ticket; guarda: GuardaDeRascunhos }) {
  const c = useCompositorDaOs(ticket, guarda);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const interna = c.modo === 'interna';
  const email = enderecoDoSolicitante(ticket);
  const copias = (ticket.requesterCcEmails || []).filter(Boolean);
  const solicitante = repairMojibake(ticket.requester || '') || 'o solicitante';
  const idDoDestino = `${ID_DO_TEXTO_DO_COMPOSITOR}-destino`;

  const enviar = (event?: FormEvent) => {
    event?.preventDefault();
    void c.enviar();
  };

  return (
    <form
      aria-label="Escrever na OS"
      onSubmit={enviar}
      // `mt-auto`: com pouca conversa, o compositor fica no pé do painel, e não no meio.
      className="sticky bottom-0 z-[1] mt-auto grid gap-2 border-t-2 border-sv-regua-forte bg-sv-placa px-4 pb-3 pt-2.5"
    >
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

      <textarea
        id={ID_DO_TEXTO_DO_COMPOSITOR}
        value={c.texto}
        onChange={event => c.setTexto(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) enviar(event);
        }}
        rows={3}
        aria-label={interna ? 'Nota interna' : `Mensagem a ${solicitante}`}
        aria-describedby={idDoDestino}
        placeholder={interna ? 'Nota interna… só a equipe vê' : `Escrever a ${solicitante}… vai por e-mail`}
        className={`min-h-[60px] w-full resize-y rounded-[3px] border-2 bg-sv-placa px-2.5 py-2 text-[14px] text-sv-tinta placeholder:text-sv-tinta-3 ${
          interna ? 'border-sv-regua-forte' : 'border-sv-azul'
        }`}
      />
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
          <span
            key={`${arquivo.name}-${i}`}
            className="inline-flex max-w-full items-center gap-1 rounded-[3px] border-[1.5px] border-sv-regua-forte bg-sv-placa py-px pl-2 pr-0.5 text-[13px]"
          >
            <AnexoIcon size={14} className="shrink-0" />
            <span className="min-w-0 truncate">{arquivo.name}</span>
            <button
              type="button"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-sv-tinta-2 hover:bg-sv-chao hover:text-sv-tinta"
              aria-label={`Tirar ${arquivo.name}`}
              onClick={() => c.tirarAnexo(i)}
            >
              <FecharIcon size={14} />
            </button>
          </span>
        ))}
        {/* Para onde vai, colado no botão: é aqui que a pessoa decide. */}
        <span id={idDoDestino} className="min-w-0 flex-1 text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">
          {interna ? (
            <>
              Não sai do Serv3 · <b className="font-semibold text-sv-tinta">só a equipe vê</b>
            </>
          ) : email ? (
            <>
              Vai por e-mail para <b className="font-semibold text-sv-tinta">{email}</b>
              {copias.length > 0 && <>, com cópia para {copias.join(', ')}</>}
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
