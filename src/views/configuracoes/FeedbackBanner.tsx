import React from 'react';
import { AlertCircle, CheckCircle, Database } from 'lucide-react';

// Saiu do SettingsView quando Terceiros ganhou tela própria (12/2026): as duas telas
// usam o mesmo aviso, e importar a view inteira só por ele puxaria o Settings para o
// pacote de Terceiros.
export function FeedbackBanner({
  tone,
  children,
}: {
  tone: 'success' | 'error' | 'info';
  children: React.ReactNode;
}) {
  const palette =
    tone === 'success'
      ? 'border-roman-success/35 bg-roman-success/12 text-roman-success'
      : tone === 'error'
        ? 'border-roman-danger/35 bg-roman-danger/12 text-roman-danger'
        : 'border-roman-border bg-roman-bg text-roman-text-sub';

  const Icon = tone === 'success' ? CheckCircle : tone === 'error' ? AlertCircle : Database;

  return (
    <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${palette}`}>
      <Icon size={16} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
