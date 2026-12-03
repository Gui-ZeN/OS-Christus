/**
 * O logo do Serv3 (12/2026): "SERV" + o 3 numa placa de sinalização amarela.
 *
 * Texto e CSS, não imagem: nítido em qualquer tamanho, na própria Barlow Condensed do
 * sistema. `tom` diz sobre que fundo ele está — no escuro a palavra clareia; a placa
 * fica sempre amarela. Não use sobre fundo amarelo: a placa some.
 *
 * O símbolo sozinho (a placa com o 3) é `public/serv3-placa.svg`, também o favicon.
 */
export function Marca({
  tamanho = 26,
  tom = 'claro',
  className = '',
}: {
  tamanho?: number;
  tom?: 'claro' | 'escuro';
  className?: string;
}) {
  const borda = Math.max(2, Math.round(tamanho / 13));
  return (
    <span
      role="img"
      aria-label="Serv3, Grupo Christus"
      className={`inline-flex select-none items-center font-placa font-extrabold leading-none tracking-[0.02em] ${
        tom === 'escuro' ? 'text-sv-topo-tinta' : 'text-sv-tinta'
      } ${className}`}
      style={{ fontSize: tamanho, gap: '0.06em' }}
    >
      SERV
      <span
        aria-hidden="true"
        className="inline-flex items-center justify-center border-sv-sobre-amarelo bg-sv-amarelo text-sv-sobre-amarelo"
        style={{ height: '1.08em', minWidth: '0.9em', padding: '0 0.16em', borderWidth: borda, borderRadius: borda + 1 }}
      >
        3
      </span>
    </span>
  );
}
