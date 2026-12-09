import React, { useEffect, useState } from 'react';
import { Loader2, UserRound } from 'lucide-react';
import { ModalShell } from '../../components/ui/ModalShell';
import { useApp } from '../../context/AppContext';
import { useGravarResponsavel, usePessoasResponsaveis } from '../../hooks/useResponsavelDaOs';
import { repairMojibake } from '../../utils/text';

/**
 * Quem responde por esta OS não parar.
 *
 * Não confundir com a equipe: 180 das 195 OS vivas já têm `assignedTeam`, e isso não
 * moveu nenhuma das 155 paradas há 39 dias. Equipe responde pelo trabalho; pessoa
 * responde pelo prazo. "Construtora" não abre o sistema nem é cobrada por uma OS.
 *
 * A lista oferece só Admin e Gestor — são os papéis que conseguem agir sobre a OS.
 * Nomear alguém que não pode mexer seria criar responsabilidade sem poder. A lista e a
 * gravação moram em `useResponsavelDaOs` desde a F2.1e (a Gestão nova grava igual).
 */
export function ResponsavelModal({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const { tickets, currentUser } = useApp();
  const ticket = tickets.find(item => item.id === ticketId) || null;

  const { pessoas, carregando, erro: erroAoCarregar } = usePessoasResponsaveis();
  const gravar = useGravarResponsavel();
  const [escolhido, setEscolhido] = useState<string>('');
  const [salvando, setSalvando] = useState(false);
  const [erroAoSalvar, setErro] = useState('');
  const erro = erroAoSalvar || erroAoCarregar;

  useEffect(() => {
    setEscolhido(ticket?.responsible?.email || '');
  }, [ticket?.responsible?.email]);

  if (!ticket) return null;

  const atual = ticket.responsible;
  const mudou = (escolhido || '') !== (atual?.email || '');

  const salvar = async () => {
    if (!mudou || salvando) return;
    setSalvando(true);
    setErro('');
    try {
      const problema = await gravar(ticket, pessoas.find(item => item.email === escolhido) || null);
      if (problema) {
        setErro(problema);
        return;
      }
      onClose();
    } finally {
      setSalvando(false);
    }
  };

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      title="Responsável pela OS"
      description={`${ticket.id} · ${repairMojibake(ticket.subject)}`}
      maxWidthClass="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm border border-roman-border bg-roman-surface px-4 py-2 text-sm font-medium text-roman-text-sub hover:text-roman-text-main"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void salvar()}
            disabled={!mudou || salvando}
            className="inline-flex items-center gap-2 rounded-sm bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:bg-roman-sidebar-light disabled:opacity-60"
          >
            {salvando && <Loader2 size={14} className="animate-spin" />}
            Salvar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-roman-text-sub">
          Quem responde por esta OS <strong className="text-roman-text-main">não parar</strong> — não
          quem executa. A execução continua com {' '}
          <span className="text-roman-text-main">{repairMojibake(ticket.assignedTeam || 'a equipe definida na OS')}</span>.
        </p>

        {carregando ? (
          <div className="flex items-center gap-2 py-4 text-sm text-roman-text-sub">
            <Loader2 size={14} className="animate-spin" /> Carregando pessoas…
          </div>
        ) : (
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-roman-text-main">Responsável</span>
            <select
              value={escolhido}
              onChange={event => setEscolhido(event.target.value)}
              className="w-full rounded-sm border border-roman-border bg-roman-surface px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
            >
              <option value="">Sem responsável</option>
              {pessoas.map(pessoa => (
                <option key={pessoa.email} value={pessoa.email}>
                  {pessoa.name} · {pessoa.role}
                </option>
              ))}
            </select>
          </label>
        )}

        {currentUser?.email && escolhido !== currentUser.email && (
          <button
            type="button"
            onClick={() => setEscolhido(currentUser.email)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-roman-primary hover:underline"
          >
            <UserRound size={14} /> Assumir eu mesmo
          </button>
        )}

        {erro && <div className="rounded-sm border border-roman-danger/35 bg-roman-danger/12 p-3 text-sm text-roman-danger">{erro}</div>}
      </div>
    </ModalShell>
  );
}
