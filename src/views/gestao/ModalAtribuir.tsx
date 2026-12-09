import { useRef, useState } from 'react';
import { AlertaCirculoIcon, AtualizarIcon, CarregandoIcon, PessoaIcon } from '../../components/icons/src';
import { Dialogo } from '../../components/sv/Dialogo';
import { escolha, linkBotao, rotuloDoCampo } from '../../components/sv/denso';
import { useApp } from '../../context/AppContext';
import { useGravarResponsavel, usePessoasResponsaveis } from '../../hooks/useResponsavelDaOs';
import type { Ticket } from '../../types';
import { repairMojibake } from '../../utils/text';

/**
 * ATRIBUIR NA GESTÃO NOVA (F2.1e, 12/2026). Desenho: a `gavetaAtribuir` do protótipo,
 * como modal. Clicar no nome JÁ GRAVA: não há "Salvar", porque escolher uma pessoa é a
 * decisão inteira, e um segundo clique para confirmar só dobrava o custo.
 *
 * "Eu" vem primeiro (assumir é o caso comum) e existe antes de a lista carregar: quem
 * está logado na Gestão já é Admin ou Gestor. A lista, a gravação e a entrada de
 * histórico são as da Gestão antiga (`useResponsavelDaOs`).
 *
 * Responsável é quem responde por esta OS não parar, não quem executa (a equipe).
 */
const mesmoEmail = (a?: string | null, b?: string | null) =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

export function ModalAtribuir({
  ticketId,
  onFechar,
  focoDeVolta,
}: {
  ticketId: string;
  onFechar: () => void;
  focoDeVolta?: () => HTMLElement | null;
}) {
  const { tickets } = useApp();
  const ticket = tickets.find(item => item.id === ticketId);
  if (!ticket) return null;
  return <Atribuir ticket={ticket} onFechar={onFechar} focoDeVolta={focoDeVolta} />;
}

function Atribuir({ ticket, onFechar, focoDeVolta }: { ticket: Ticket; onFechar: () => void; focoDeVolta?: () => HTMLElement | null }) {
  const { currentUser } = useApp();
  const { pessoas, carregando, erro: erroAoCarregar, tentarDeNovo } = usePessoasResponsaveis();
  const gravar = useGravarResponsavel();
  // Qual botão está gravando ('' = tirar o responsável). Um de cada vez: o ref segura o
  // segundo clique do mesmo quadro, antes de o estado mudar.
  const [gravando, setGravando] = useState<string | null>(null);
  const emCurso = useRef(false);
  const [erro, setErro] = useState('');

  const atual = ticket.responsible;
  const meuEmail = currentUser?.email || '';
  // O meu registro do diretório, se veio; senão, o da sessão (a lista pode não ter carregado).
  const eu = meuEmail
    ? pessoas.find(p => mesmoEmail(p.email, meuEmail)) || { email: meuEmail, name: currentUser?.name || meuEmail }
    : null;
  const outras = pessoas
    .filter(p => !mesmoEmail(p.email, meuEmail))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const souEu = mesmoEmail(atual?.email, meuEmail);
  // O foco começa em quem a pessoa mais provavelmente escolhe: ela mesma, se ainda não é.
  const focoInicial = !souEu && eu ? meuEmail : outras.find(p => !mesmoEmail(p.email, atual?.email))?.email ?? '';

  const escolher = async (pessoa: { email: string; name: string } | null) => {
    if (emCurso.current) return;
    // Clicar em quem já responde não muda nada: só fecha.
    if (pessoa ? mesmoEmail(pessoa.email, atual?.email) : !atual) return onFechar();
    emCurso.current = true;
    setGravando(pessoa?.email ?? '');
    setErro('');
    try {
      const problema = await gravar(ticket, pessoa);
      if (problema) return setErro(problema);
      onFechar();
    } finally {
      emCurso.current = false;
      setGravando(null);
    }
  };

  const botao = (pessoa: { email: string; name: string }, rotulo: string) => {
    const responde = mesmoEmail(pessoa.email, atual?.email);
    return (
      <button
        key={pessoa.email}
        type="button"
        className={`${escolha} max-w-full [overflow-wrap:anywhere]`}
        aria-pressed={responde}
        aria-disabled={gravando !== null || undefined}
        data-foco-inicial={mesmoEmail(pessoa.email, focoInicial) || undefined}
        title={pessoa.email}
        onClick={() => void escolher(pessoa)}
      >
        {gravando === pessoa.email ? <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" /> : <PessoaIcon size={14} />}
        {rotulo}
        {responde && <span className="font-sv text-[12px] font-semibold normal-case tracking-normal"> · atual</span>}
      </button>
    );
  };

  return (
    <Dialogo
      titulo="Responsável pela OS"
      subtitulo={`${ticket.id} · ${repairMojibake(ticket.subject)}`}
      onFechar={onFechar}
      ocupado={gravando !== null}
      focoDeVolta={focoDeVolta}
    >
      <div className="grid gap-3">
        <p className="text-[13px] text-sv-tinta-2 [overflow-wrap:anywhere]">
          Quem responde por esta OS não parar, não quem executa. A execução continua com{' '}
          <b className="font-semibold text-sv-tinta">{repairMojibake(ticket.assignedTeam || 'a equipe definida na OS')}</b>.
        </p>

        <div className="grid gap-1.5">
          <p className={rotuloDoCampo}>Clique em quem assume: grava na hora</p>
          <div className="flex flex-wrap gap-1.5">
            {eu && botao(eu, `Eu · ${eu.name}`)}
            {outras.map(p => botao(p, p.name))}
            {atual && (
              <button
                type="button"
                className={`${escolha} border-dashed`}
                aria-disabled={gravando !== null || undefined}
                data-foco-inicial={(souEu && outras.length === 0) || undefined}
                onClick={() => void escolher(null)}
              >
                {gravando === '' && <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />}
                Tirar responsável
              </button>
            )}
          </div>
          {carregando ? (
            <p role="status" className="inline-flex items-center gap-1.5 text-[13px] text-sv-tinta-2">
              <CarregandoIcon size={14} className="animate-spin motion-reduce:animate-none" />
              Carregando as outras pessoas…
            </p>
          ) : erroAoCarregar ? (
            <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-sv-tinta">
              <AlertaCirculoIcon size={14} className="shrink-0 text-sv-vermelho" />
              As outras pessoas não carregaram: dá para assumir você mesmo.
              <button type="button" className={`${linkBotao} gap-1`} onClick={tentarDeNovo}>
                <AtualizarIcon size={14} />
                tentar de novo
              </button>
            </p>
          ) : outras.length === 0 ? (
            <p className="text-[13px] text-sv-tinta-2">Não há outro Admin ou Gestor ativo no cadastro.</p>
          ) : null}
        </div>
      </div>

      {/* Sempre montada: região viva que nasce junto com o texto não é lida. */}
      <div role="alert">
        {erro ? (
          <p className="mt-3 flex items-start gap-1.5 text-[14px] text-sv-tinta [overflow-wrap:anywhere]">
            <AlertaCirculoIcon size={16} className="mt-0.5 shrink-0 text-sv-vermelho" />
            {erro}
          </p>
        ) : null}
      </div>
    </Dialogo>
  );
}
