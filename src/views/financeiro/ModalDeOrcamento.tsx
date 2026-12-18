import { useRef, useState } from 'react';
import { AdicionarIcon, DocumentoIcon, LixeiraIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { botaoIcone, campo, linkBotao, rotuloDoCampo } from '../../components/sv/denso';
import { formatCurrency, sanitizeCurrencyTypingInput } from '../../utils/currency';
import { mensagemDeErro } from '../../utils/errorMessage';
import { uploadOrcamentoAttachment } from '../../services/ticketStorage';
import { anexosDoOrcamento, totalDosItens, valorDe } from './orcamento';
import { BotaoDeAnexar, ErroDoModal, NomeDoAnexo, RodapeDoModal, useAbrirAnexo } from './partesDoModal';
import type { ItemDoOrcamento, Ticket, TicketAttachment } from '../../types';

/**
 * O ORÇAMENTO DE UMA OS — o PDF do fornecedor, as linhas à mão, ou os dois.
 *
 * ⚠️ O PDF NÃO É LIDO. Ele fica anexado para quem quiser conferir; o número que entra
 * na conta é sempre o que alguém digitou. Extrair valor de PDF e apresentar como dado
 * do sistema seria inventar precisão que ninguém verificou.
 *
 * F3.9: sai do `ModalShell` antigo para o `Dialogo` (ADR-036), com o foco na primeira
 * linha, e ganha "Salvar e próxima". Só fecha se gravou: quem chama devolve o erro, e o
 * que foi digitado continua aqui.
 */

const novaLinha = (): ItemDoOrcamento => ({
  id: globalThis.crypto?.randomUUID?.() || String(Date.now() + Math.random()),
  descricao: '',
  valor: '',
});

export interface EntradaDoOrcamento {
  previsto: string;
  itens: ItemDoOrcamento[];
  anexos: TicketAttachment[];
}

export function ModalDeOrcamento({
  ticket,
  proxima,
  onFechar,
  onSalvar,
}: {
  ticket: Ticket;
  proxima: string | null;
  onFechar: () => void;
  /** Devolve a mensagem de erro, ou nada se gravou (aí quem chamou fecha ou abre a próxima). */
  onSalvar: (entrada: EntradaDoOrcamento, seguir: boolean) => Promise<string | void>;
}) {
  // O modal monta a cada abertura (a `key` é a OS): o estado nasce do que está gravado.
  const [itens, setItens] = useState<ItemDoOrcamento[]>(() => (ticket.orcamento?.itens?.length ? ticket.orcamento.itens : [novaLinha()]));
  const [total, setTotal] = useState(ticket.orcamento?.previsto ?? '');
  const [anexos, setAnexos] = useState<TicketAttachment[]>(() => anexosDoOrcamento(ticket.orcamento));
  const [enviando, setEnviando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  /*
   * ⚠️ O TÍTULO DIZ O QUE FALHOU, como no Realizado: "Não salvou." em falha de anexo
   * fazia parecer que o valor digitado se perdeu, quando só o arquivo não subiu.
   */
  const [erro, setErro] = useState<{ titulo: string; texto: string }>({ titulo: '', texto: '' });
  const emCurso = useRef(false);
  const corpoRef = useRef<HTMLDivElement>(null);
  const visualizar = useAbrirAnexo(ticket.id);

  const soma = totalDosItens(itens);
  const comValor = itens.filter(i => valorDe(i.valor) !== null).length;

  /**
   * Vários de uma vez (15/10/2026): proposta, segunda proposta, fotos do serviço.
   *
   * ⚠️ UM POR VEZ, E O QUE SUBIU FICA. Se o terceiro de cinco falhar, os dois
   * primeiros já estão na lista e o erro diz qual faltou — perder tudo por causa de
   * um arquivo obrigaria a escolher os cinco de novo.
   */
  const anexar = async (arquivos: File[]) => {
    setEnviando(true);
    setErro({ titulo: '', texto: '' });
    const falharam: string[] = [];
    for (const arquivo of arquivos) {
      try {
        const novo = await uploadOrcamentoAttachment(ticket.id, arquivo);
        visualizar.lembrar(novo, arquivo);
        setAnexos(lista => [...lista, novo]);
      } catch (e) {
        falharam.push(`${arquivo.name}: ${mensagemDeErro(e, 'falha ao enviar')}`);
      }
    }
    if (falharam.length) setErro({ titulo: 'Não anexou.', texto: falharam.join(' · ') });
    setEnviando(false);
  };

  // Duplo clique: o ref trava antes de o estado mudar.
  const salvar = async (seguir: boolean) => {
    if (emCurso.current || enviando) return;
    emCurso.current = true;
    setSalvando(true);
    setErro({ titulo: '', texto: '' });
    try {
      const falha = await onSalvar({ previsto: total, itens, anexos }, seguir);
      if (falha) setErro({ titulo: 'Não salvou.', texto: falha });
    } finally {
      emCurso.current = false;
      setSalvando(false);
    }
  };

  const focarUltimaDescricao = () =>
    requestAnimationFrame(() => [...(corpoRef.current?.querySelectorAll<HTMLInputElement>('[data-descricao]') || [])].pop()?.focus());

  return (
    <Dialogo
      titulo={`Orçamento da ${ticket.id}`}
      subtitulo={ticket.subject}
      onFechar={onFechar}
      ocupado={salvando || enviando}
      onEnter={() => void salvar(false)}
      largura="w-[min(680px,calc(100vw-32px))]"
    >
      <div ref={corpoRef} className="grid gap-4">
        <ErroDoModal titulo={erro.titulo} texto={erro.texto} />

        <section aria-labelledby="orcamento-anexos" className="grid gap-1.5">
          <h3 id="orcamento-anexos" className="text-[13.5px] font-semibold text-sv-tinta-2">
            Propostas e fotos
          </h3>
          {/* ⚠️ `grid-cols-1` (minmax(0,1fr)) e não a coluna implícita `auto`: a `auto` tem
              como mínimo a largura do nome inteiro (`truncate` não corta o mínimo), e um nome
              de 120 letras alargava o modal todo, com rolagem de lado (dono, 18/12). */}
          {anexos.length > 0 && (
            <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0">
              {anexos.map((item, i) => (
                <li key={item.id || item.path || i} className="flex min-h-9 items-center gap-2 rounded-[3px] border-[1.5px] border-sv-regua bg-sv-chao pl-2.5 pr-1 text-[14px]">
                  <DocumentoIcon size={16} className="shrink-0 text-sv-tinta-2" />
                  <NomeDoAnexo anexo={item} onAbrir={visualizar.abrir} />
                  {/* Só tira daqui: o arquivo continua guardado, e apagá-lo de dentro de um
                      modal de valor seria uma exclusão sem confirmação. */}
                  <button
                    type="button"
                    className={`${botaoIcone} hover:text-sv-vermelho`}
                    title="Tirar do orçamento (o arquivo continua guardado)"
                    aria-label={`Tirar ${item.name} do orçamento`}
                    onClick={() => setAnexos(lista => lista.filter(x => x !== item))}
                  >
                    <LixeiraIcon size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <BotaoDeAnexar
            multiplos
            enviando={enviando}
            travado={enviando || salvando}
            rotulo={anexos.length > 0 ? 'Anexar mais PDFs ou fotos' : 'Anexar PDFs ou fotos do orçamento'}
            onArquivos={lista => void anexar(lista)}
          />
        </section>

        <section aria-labelledby="orcamento-linhas" className="grid gap-1.5">
          <h3 id="orcamento-linhas" className="text-[13.5px] font-semibold text-sv-tinta-2">
            Materiais e serviços
          </h3>
          <div className="grid gap-1.5">
            {itens.map((item, i) => (
              <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_130px_32px] items-center gap-1.5 max-md:grid-cols-[minmax(0,1fr)_110px_32px]">
                <input
                  data-descricao
                  data-foco-inicial={i === 0 || undefined}
                  className={campo}
                  placeholder="Material ou serviço"
                  aria-label={`Descrição da linha ${i + 1}`}
                  value={item.descricao}
                  onChange={e => setItens(l => l.map(x => (x.id === item.id ? { ...x, descricao: e.target.value } : x)))}
                />
                <input
                  className={`${campo} text-right tabular-nums`}
                  placeholder="0,00"
                  inputMode="decimal"
                  aria-label={`Valor da linha ${i + 1}, em reais`}
                  value={item.valor}
                  onChange={e => setItens(l => l.map(x => (x.id === item.id ? { ...x, valor: sanitizeCurrencyTypingInput(e.target.value) } : x)))}
                />
                <button
                  type="button"
                  className={`${botaoIcone} hover:text-sv-vermelho`}
                  aria-label={`Remover a linha ${i + 1}`}
                  onClick={() => {
                    setItens(l => (l.length > 1 ? l.filter(x => x.id !== item.id) : [novaLinha()]));
                    focarUltimaDescricao();
                  }}
                >
                  <LixeiraIcon size={16} />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className={`${linkBotao} inline-flex gap-1.5 justify-self-start no-underline`}
            onClick={() => {
              setItens(l => [...l, novaLinha()]);
              focarUltimaDescricao();
            }}
          >
            <AdicionarIcon size={16} />
            Adicionar linha
          </button>
        </section>

        {/* ⚠️ COM LINHAS, O TOTAL É A SOMA E O CAMPO SAI DE CENA. Deixá-lo editável
            permitiria gravar um total que o próprio detalhamento contradiz — e é a
            soma que a tabela usa (`previstoEfetivo`). Some em vez de ficar cinza:
            campo desabilitado convida a tentar e não explica por quê. */}
        <section className="grid gap-1 border-t border-sv-regua pt-3">
          {soma !== null ? (
            <>
              <span className={rotuloDoCampo}>Valor orçado</span>
              <p className="text-[14px] text-sv-tinta-2">
                <b className="mr-2 font-placa text-[22px] font-extrabold tabular-nums text-sv-tinta">{formatCurrency(soma)}</b>
                somado {comValor === 1 ? 'da linha acima' : `das ${comValor} linhas acima`}
              </p>
            </>
          ) : (
            <>
              <label htmlFor="orcamento-total" className={rotuloDoCampo}>
                Valor orçado
              </label>
              <input
                id="orcamento-total"
                className={`${campo} w-[170px] text-right tabular-nums`}
                placeholder="0,00"
                inputMode="decimal"
                value={total}
                onChange={e => setTotal(sanitizeCurrencyTypingInput(e.target.value))}
              />
            </>
          )}
        </section>
      </div>

      <RodapeDoModal
        total={soma !== null ? <>Total das linhas: <b>{formatCurrency(soma)}</b></> : 'Sem linhas: vale o total informado.'}
        salvando={salvando}
        enviando={enviando}
        proxima={proxima}
        onCancelar={onFechar}
        onSalvar={seguir => void salvar(seguir)}
      />
    </Dialogo>
  );
}
