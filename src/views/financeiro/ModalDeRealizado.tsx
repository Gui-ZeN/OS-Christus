import { useEffect, useRef, useState } from 'react';
import { AdicionarIcon, DocumentoIcon, LixeiraIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { botaoIcone, campo, linkBotao, rotuloDoCampo } from '../../components/sv/denso';
import { formatCurrency, sanitizeCurrencyTypingInput } from '../../utils/currency';
import { mensagemDeErro } from '../../utils/errorMessage';
import { uploadOrcamentoAttachment } from '../../services/ticketStorage';
import { notaPreenchida, problemasNasNotas, totalDasNotas, valorDe } from './orcamento';
import { BotaoDeAnexar, ErroDoModal, NomeDoAnexo, RodapeDoModal, useAbrirAnexo } from './partesDoModal';
import type { NotaFiscalDaOs, Ticket } from '../../types';

/**
 * O REALIZADO DE UMA OS — as notas fiscais do que se pagou (16/10/2026).
 *
 * Antes o realizado era um número digitado direto na tabela, sem comprovante: 19 OS
 * tinham valor e nenhuma tinha nota. Agora cada nota leva o valor, a DATA DO PAGAMENTO
 * (é ela que fecha o custo por mês contra o teto) e o arquivo; o realizado é a soma.
 *
 * ⚠️ O ARQUIVO NÃO É LIDO, como no orçamento: o valor que conta é o digitado.
 *
 * F3.9: `Dialogo` no lugar do `ModalShell`, "Salvar e próxima", e o arquivo que chega
 * ARRASTADO na linha da OS (`arquivoInicial`): o modal abre com ele já subindo numa
 * nota, e o foco no valor dessa nota — o que falta é o que só a pessoa sabe.
 */

const novaNota = (): NotaFiscalDaOs => ({
  id: globalThis.crypto?.randomUUID?.() || String(Date.now() + Math.random()),
  valor: '',
  pagoEm: null,
  anexo: null,
});

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * As notas com que o modal abre, e qual recebe o arquivo arrastado: a linha em branco
 * de quem ainda não tem nota, ou uma nota nova no fim. ⚠️ NUNCA UMA NOTA QUE JÁ EXISTE
 * "sem arquivo": com duas assim, não há como saber de qual o PDF é.
 */
function notasIniciais(ticket: Ticket, comArquivo: boolean): { notas: NotaFiscalDaOs[]; alvo: string } {
  const atuais = ticket.orcamento?.notas?.length ? ticket.orcamento.notas : [];
  if (atuais.length === 0) {
    const primeira = novaNota();
    return { notas: [primeira], alvo: primeira.id };
  }
  if (!comArquivo) return { notas: atuais, alvo: atuais[0].id };
  const nova = novaNota();
  return { notas: [...atuais, nova], alvo: nova.id };
}

export function ModalDeRealizado({
  ticket,
  proxima,
  arquivoInicial,
  onFechar,
  onSalvar,
}: {
  ticket: Ticket;
  proxima: string | null;
  /** O PDF solto na linha da OS: sobe numa nota assim que o modal abre. */
  arquivoInicial?: File | null;
  onFechar: () => void;
  /** Devolve a mensagem de erro, ou nada se gravou. */
  onSalvar: (entrada: { notas: NotaFiscalDaOs[] }, seguir: boolean) => Promise<string | void>;
}) {
  const [inicio] = useState(() => notasIniciais(ticket, Boolean(arquivoInicial)));
  const [notas, setNotas] = useState<NotaFiscalDaOs[]>(inicio.notas);
  const [enviandoDe, setEnviandoDe] = useState<string | null>(arquivoInicial ? inicio.alvo : null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<{ titulo: string; texto: string }>({ titulo: '', texto: '' });
  /** Depois de um Salvar recusado, as notas com falta ficam marcadas. */
  const [tentou, setTentou] = useState(false);
  const emCurso = useRef(false);
  const corpoRef = useRef<HTMLDivElement>(null);
  const visualizar = useAbrirAnexo(ticket.id);

  const total = totalDasNotas(notas);
  const digitadoAntes = valorDe(ticket.orcamento?.realizado);
  const mudar = (id: string, campos: Partial<NotaFiscalDaOs>) => setNotas(lista => lista.map(n => (n.id === id ? { ...n, ...campos } : n)));

  const anexar = async (id: string, arquivo: File) => {
    setEnviandoDe(id);
    setErro({ titulo: '', texto: '' });
    try {
      const anexo = await uploadOrcamentoAttachment(ticket.id, arquivo);
      visualizar.lembrar(anexo, arquivo);
      mudar(id, { anexo });
    } catch (e) {
      setErro({ titulo: 'Não anexou.', texto: `${arquivo.name}: ${mensagemDeErro(e, 'falha ao anexar a nota.')}` });
    } finally {
      setEnviandoDe(null);
    }
  };

  // O arquivo arrastado sobe uma vez só (o StrictMode monta duas vezes; o ref segura).
  const subiu = useRef(false);
  useEffect(() => {
    if (!arquivoInicial || subiu.current) return;
    subiu.current = true;
    void anexar(inicio.alvo, arquivoInicial);
    // Só na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const salvar = async (seguir: boolean) => {
    if (emCurso.current || enviandoDe) return;
    const problemas = problemasNasNotas(notas);
    if (problemas.length) {
      setTentou(true);
      setErro({ titulo: 'Falta dado em nota preenchida.', texto: problemas.join(' ') });
      requestAnimationFrame(() => corpoRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    emCurso.current = true;
    setSalvando(true);
    setErro({ titulo: '', texto: '' });
    try {
      const falha = await onSalvar({ notas }, seguir);
      if (falha) setErro({ titulo: 'Não salvou.', texto: falha });
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  };

  const focarUltimoValor = () =>
    requestAnimationFrame(() => [...(corpoRef.current?.querySelectorAll<HTMLInputElement>('[data-valor-da-nota]') || [])].pop()?.focus());

  return (
    <Dialogo
      titulo={`Realizado da ${ticket.id}`}
      subtitulo={ticket.subject}
      onFechar={onFechar}
      // Fechar no meio do envio deixaria o arquivo órfão, sem nota que o cite.
      ocupado={salvando || Boolean(enviandoDe)}
      onEnter={() => void salvar(false)}
      largura="w-[min(680px,calc(100vw-32px))]"
    >
      <div ref={corpoRef} className="grid gap-4">
        <ErroDoModal titulo={erro.titulo} texto={erro.texto} />

        {digitadoAntes !== null && !ticket.orcamento?.notas?.length && (
          <p className="rounded-[3px] border-[1.5px] border-sv-regua bg-sv-chao px-3 py-2 text-[13.5px] text-sv-tinta-2">
            Valor digitado antes, sem nota: <b className="tabular-nums text-sv-tinta">{formatCurrency(digitadoAntes)}</b>. Ao lançar notas, o
            realizado passa a ser a soma delas.
          </p>
        )}

        <section aria-labelledby="realizado-notas" className="grid gap-1.5">
          <h3 id="realizado-notas" className="text-[13.5px] font-semibold text-sv-tinta-2">
            Notas fiscais
          </h3>
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {notas.map((nota, i) => {
              const marcar = tentou && notaPreenchida(nota);
              const faltaValor = marcar && valorDe(nota.valor) === null;
              const faltaData = marcar && !DATA.test(String(nota.pagoEm || ''));
              const subindo = enviandoDe === nota.id;
              return (
                <li
                  key={nota.id}
                  className="grid grid-cols-[140px_160px_minmax(0,1fr)_32px] items-end gap-2 rounded-[3px] border-[1.5px] border-sv-regua bg-sv-chao py-2 pl-2.5 pr-1.5 max-md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px]"
                >
                  <label className={`grid gap-0.5 ${rotuloDoCampo}`}>
                    Valor
                    <input
                      data-valor-da-nota
                      data-foco-inicial={nota.id === inicio.alvo || undefined}
                      className={`${campo} text-right tabular-nums aria-invalid:border-sv-vermelho`}
                      placeholder="0,00"
                      inputMode="decimal"
                      aria-label={`Valor da nota ${i + 1}, em reais`}
                      aria-invalid={faltaValor || undefined}
                      value={nota.valor}
                      onChange={e => mudar(nota.id, { valor: sanitizeCurrencyTypingInput(e.target.value) })}
                    />
                  </label>
                  <label className={`grid gap-0.5 ${rotuloDoCampo}`}>
                    Data do pagamento
                    <input
                      type="date"
                      className={`${campo} aria-invalid:border-sv-vermelho`}
                      aria-label={`Data do pagamento da nota ${i + 1}`}
                      aria-invalid={faltaData || undefined}
                      value={nota.pagoEm || ''}
                      onChange={e => mudar(nota.id, { pagoEm: e.target.value || null })}
                    />
                  </label>
                  <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[14px] max-md:col-span-3 max-md:row-start-2">
                    {nota.anexo ? (
                      <>
                        <DocumentoIcon size={16} className="shrink-0 text-sv-tinta-2" />
                        <NomeDoAnexo anexo={nota.anexo} onAbrir={visualizar.abrir} />
                        {/* Só tira daqui: o arquivo continua guardado — apagar de dentro de um
                            modal de valor seria exclusão sem confirmação. */}
                        <button
                          type="button"
                          className={`${botaoIcone} hover:text-sv-vermelho aria-disabled:opacity-40`}
                          aria-label={`Tirar o arquivo da nota ${i + 1}`}
                          aria-disabled={Boolean(enviandoDe) || undefined}
                          onClick={() => !enviandoDe && mudar(nota.id, { anexo: null })}
                        >
                          <LixeiraIcon size={16} />
                        </button>
                      </>
                    ) : (
                      <>
                        <BotaoDeAnexar
                          enviando={subindo}
                          travado={Boolean(enviandoDe) || salvando}
                          rotulo="Anexar a nota"
                          aria-label={subindo ? undefined : `Anexar o arquivo da nota ${i + 1} (PDF ou foto)`}
                          onArquivos={([arquivo]) => void anexar(nota.id, arquivo)}
                        />
                        {notaPreenchida(nota) && !subindo && <span className="whitespace-nowrap text-[12.5px] font-semibold text-sv-vermelho">sem arquivo</span>}
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`${botaoIcone} mb-1 hover:text-sv-vermelho aria-disabled:opacity-40`}
                    aria-label={`Remover a nota ${i + 1}`}
                    aria-disabled={Boolean(enviandoDe) || undefined}
                    onClick={() => {
                      if (enviandoDe) return;
                      setNotas(l => (l.length > 1 ? l.filter(n => n.id !== nota.id) : [novaNota()]));
                      setTentou(false);
                      focarUltimoValor();
                    }}
                  >
                    <LixeiraIcon size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className={`${linkBotao} inline-flex gap-1.5 justify-self-start no-underline`}
            onClick={() => {
              setNotas(l => [...l, novaNota()]);
              focarUltimoValor();
            }}
          >
            <AdicionarIcon size={16} />
            Adicionar nota
          </button>
        </section>
      </div>

      <RodapeDoModal
        total={total !== null ? <>Realizado: <b>{formatCurrency(total)}</b></> : 'Sem nota com valor.'}
        salvando={salvando}
        enviando={Boolean(enviandoDe)}
        proxima={proxima}
        onCancelar={onFechar}
        onSalvar={seguir => void salvar(seguir)}
      />
    </Dialogo>
  );
}
