import React, { useState } from 'react';
import { X } from 'lucide-react';
import { firstEmail, isValidEmail } from '../../../api/_lib/email.js';
import { MAX_DESTINATARIOS } from '../../../api/_lib/avisoAoSolicitante.js';

/** A lista cabe no aviso? O servidor recusa acima do teto, e a OS não encerraria. */
export function listaCabeNoAviso(lista: string[]) {
  return lista.length <= MAX_DESTINATARIOS;
}

/**
 * Somar um endereço à lista do aviso: a lista nova, ou a frase do porquê não. Mora fora
 * do componente desde a F2.1e: o modal de etapa da Gestão nova tem a mesma lista com
 * outra pele, e a regra (um endereço só, válido, até o teto) tem de ser uma.
 */
export function adicionarDestinatario(lista: string[], texto: string): { lista: string[] } | { erro: string } {
  const email = firstEmail(texto);
  if (!email || !isValidEmail(email)) return { erro: 'E-mail inválido.' };
  if (lista.includes(email)) return { lista };
  if (lista.length >= MAX_DESTINATARIOS) return { erro: `No máximo ${MAX_DESTINATARIOS} destinatários.` };
  return { lista: [...lista, email] };
}

/**
 * Para quem vai o aviso — editável (30/11/2026).
 *
 * Quem abre a OS nem sempre é quem pediu: a infra registra pela sede, e o e-mail de
 * encerramento (com o link de avaliação) iria para a própria infra. Aqui quem encerra
 * tira e põe endereços. Vale só para este envio: o solicitante da OS não muda.
 */
export function ListaDeDestinatarios({
  valor,
  aoMudar,
  desabilitado = false,
}: {
  valor: string[];
  aoMudar: (lista: string[]) => void;
  desabilitado?: boolean;
}) {
  const [novo, setNovo] = useState('');
  const [erro, setErro] = useState('');

  const adicionar = () => {
    const resultado = adicionarDestinatario(valor, novo);
    if ('erro' in resultado) {
      setErro(resultado.erro);
      return;
    }
    if (resultado.lista !== valor) aoMudar(resultado.lista);
    setNovo('');
    setErro('');
  };

  return (
    <div>
      <ul className="flex flex-wrap gap-1.5" aria-label="Destinatários do aviso">
        {valor.map(email => (
          <li
            key={email}
            className="inline-flex items-center gap-1 rounded-full border border-roman-border bg-roman-surface py-0.5 pl-2.5 pr-1 text-xs text-roman-text-main"
          >
            {email}
            <button
              type="button"
              onClick={() => aoMudar(valor.filter(item => item !== email))}
              disabled={desabilitado}
              aria-label={`Tirar ${email}`}
              className="rounded-full p-1 text-roman-text-sub hover:bg-roman-bg hover:text-roman-text-main"
            >
              <X size={12} />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-2">
        <input
          type="email"
          value={novo}
          onChange={event => {
            setNovo(event.target.value);
            setErro('');
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              adicionar();
            }
          }}
          placeholder="Adicionar e-mail"
          aria-label="Adicionar e-mail"
          disabled={desabilitado}
          className="min-w-0 flex-1 rounded-sm border border-roman-border bg-roman-surface px-2 py-1.5 text-sm text-roman-text-main outline-none focus:border-roman-primary"
        />
        <button
          type="button"
          onClick={adicionar}
          disabled={desabilitado || !novo.trim()}
          className="rounded-sm border border-roman-border px-3 py-1.5 text-sm text-roman-text-main hover:bg-roman-bg disabled:opacity-50"
        >
          Adicionar
        </button>
      </div>
      {erro && <p role="alert" className="mt-1 text-xs text-roman-danger">{erro}</p>}
      {/* A lista inicial é o solicitante + todas as cópias da OS, sem teto: pode já vir
          maior que o aviso aceita. Dizer aqui, antes do clique, é o que evita o 400. */}
      {!listaCabeNoAviso(valor) && (
        <p role="alert" className="mt-1 text-xs text-roman-danger">
          São {valor.length} endereços; o aviso vai para no máximo {MAX_DESTINATARIOS}. Tire alguns.
        </p>
      )}
    </div>
  );
}

/** A lista inicial: quem hoje recebe o aviso — o solicitante e as cópias da OS. */
export function destinatariosIniciais(ticket: { requesterEmail?: string; requesterCcEmails?: string[] }) {
  const lista = [ticket.requesterEmail, ...(Array.isArray(ticket.requesterCcEmails) ? ticket.requesterCcEmails : [])]
    .map(email => firstEmail(email || ''))
    .filter((email): email is string => Boolean(email));
  return [...new Set(lista)];
}
