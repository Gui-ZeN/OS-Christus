import { useLayoutEffect, useRef, useState, type PointerEvent as EventoDoPonteiro, type ReactNode } from 'react';

/**
 * OS GRÁFICOS DOS INDICADORES em SVG próprio (F3.10), portados do protótipo aprovado.
 *
 * Sem biblioteca e sem animação de entrada: o dado aparece onde está. Passar o ponteiro
 * mostra o dado (a `Dica`, desenhada pela tela) e, quando a tela dá `onAbrir`, clicar na
 * barra abre essas OS na Gestão. O caminho pelo teclado para as mesmas OS é a TABELA de
 * cada gráfico (botão "Tabela"): uma barra por parada do Tab encheria a tela de paradas.
 */

export interface Dica {
  x: number;
  y: number;
  linhas: string[];
}
export type OnDica = (dica: Dica | null) => void;

/** [chave do valor, nome na legenda, classe da marca] */
export type Serie = [string, string, string];

export interface Barra {
  rotulo: string;
  valores: Record<string, number>;
  dica: string[];
  /** O número escrito na ponta; sem ele, o total. `null` não escreve nada. */
  texto?: string | null;
  clicavel?: boolean;
}

function passo(max: number) {
  if (max <= 4) return 1;
  const bruto = max / 4;
  const p = 10 ** Math.floor(Math.log10(bruto));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= bruto && Number.isInteger(s)) || Math.ceil(bruto);
}

/** A largura do contêiner, medida (o SVG é desenhado em pixels, sem escalar texto). */
export function useLargura<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setLargura(Math.floor(el.clientWidth));
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  return [ref, largura] as const;
}

function Quadro({ children, rotulo, onDica }: { children: (largura: number) => ReactNode; rotulo: string; onDica: OnDica }) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  return (
    <div ref={ref} className="relative min-h-[60px] w-full" role="img" aria-label={`${rotulo}. Use o botão Tabela para ler os números.`} onPointerLeave={() => onDica(null)}>
      {largura > 0 && children(Math.max(240, largura))}
    </div>
  );
}

/** O alvo de cada barra: a faixa inteira, para o ponteiro não precisar acertar a barra fina. */
function useAlvo(onDica: OnDica, onAbrir?: (indice: number) => void) {
  const [ativo, setAtivo] = useState<number | null>(null);
  const props = (indice: number, dica: string[], clicavel: boolean) => ({
    'data-ativo': ativo === indice ? '' : undefined,
    'data-clicavel': clicavel && onAbrir ? '' : undefined,
    onPointerMove: (event: EventoDoPonteiro<SVGGElement>) => {
      setAtivo(indice);
      onDica({ x: event.clientX, y: event.clientY, linhas: dica });
    },
    onPointerLeave: () => setAtivo(atual => (atual === indice ? null : atual)),
    onClick: clicavel && onAbrir ? () => onAbrir(indice) : undefined,
  });
  return props;
}

const larguraDoTexto = (texto: string) => texto.length * 6.6;

export function BarrasEmPe({
  rotulo,
  barras,
  series,
  alt = 210,
  onDica,
  onAbrir,
}: {
  rotulo: string;
  barras: Barra[];
  series: Serie[];
  alt?: number;
  onDica: OnDica;
  onAbrir?: (indice: number) => void;
}) {
  const alvo = useAlvo(onDica, onAbrir);
  return (
    <Quadro rotulo={rotulo} onDica={onDica}>
      {W => {
        // Rótulo que não cabe na largura da barra quebra em duas linhas, em vez de atropelar o vizinho.
        const banda0 = (W - 38) / Math.max(1, barras.length);
        const quebra = barras.some(b => larguraDoTexto(b.rotulo) > banda0 - 6 && b.rotulo.includes(' '));
        const m = { t: 16, r: 4, b: quebra ? 42 : 28, l: 34 };
        const H = alt + (quebra ? 14 : 0);
        const ph = H - m.t - m.b;
        const pw = W - m.l - m.r;
        const total = (b: Barra) => series.reduce((s, [k]) => s + (b.valores[k] || 0), 0);
        const max = Math.max(1, ...barras.map(total));
        const st = passo(max);
        const topo = Math.ceil(max / st) * st;
        const y = (v: number) => m.t + ph - (v / topo) * ph;
        const banda = pw / Math.max(1, barras.length);
        const bw = Math.min(42, banda * 0.62);
        const passoDoRotulo = Math.ceil(barras.length / Math.max(1, Math.floor(pw / 38)));
        const grade = [];
        for (let v = 0; v <= topo; v += st) grade.push(v);
        return (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible">
            {grade.map(v => (
              <g key={v}>
                <line className="grade" x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} />
                <text className="t-eixo" x={m.l - 6} y={y(v) + 4} textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
            {barras.map((b, i) => {
              const x = m.l + i * banda + (banda - bw) / 2;
              const t = total(b);
              let base = 0;
              const cx = x + bw / 2;
              const partido = larguraDoTexto(b.rotulo) > banda - 6 && b.rotulo.includes(' ');
              const palavras = b.rotulo.split(' ');
              const meio = Math.ceil(palavras.length / 2);
              return (
                <g key={b.rotulo}>
                  <g {...alvo(i, b.dica, Boolean(b.clicavel))}>
                    <rect className="alvo" x={m.l + i * banda} y={m.t} width={banda} height={ph} />
                    {series.map(([k, , classe]) => {
                      const v = b.valores[k] || 0;
                      if (!v) return null;
                      const y1 = y(base + v);
                      const y0 = y(base);
                      base += v;
                      return <rect key={k} className={classe} x={x} y={y1} width={bw} height={Math.max(0, y0 - y1 - (base < t ? 2 : 0))} />;
                    })}
                    {b.texto !== null && (
                      <text className="t-val" x={cx} y={y(t) - 4} textAnchor="middle">
                        {b.texto ?? t}
                      </text>
                    )}
                  </g>
                  {i % passoDoRotulo === 0 &&
                    (partido ? (
                      <text className="t-cat" x={cx} y={H - 22} textAnchor="middle">
                        {palavras.slice(0, meio).join(' ')}
                        <tspan x={cx} dy={14}>
                          {palavras.slice(meio).join(' ')}
                        </tspan>
                      </text>
                    ) : (
                      <text className="t-cat" x={cx} y={H - (quebra ? 22 : 8)} textAnchor="middle">
                        {b.rotulo}
                      </text>
                    ))}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Quadro>
  );
}

export function BarrasDeitadas({
  rotulo,
  barras,
  series,
  larguraDoRotulo = 170,
  onDica,
  onAbrir,
}: {
  rotulo: string;
  barras: Barra[];
  series: Serie[];
  larguraDoRotulo?: number;
  onDica: OnDica;
  onAbrir?: (indice: number) => void;
}) {
  const alvo = useAlvo(onDica, onAbrir);
  return (
    <Quadro rotulo={rotulo} onDica={onDica}>
      {W => {
        const linha = 26;
        // No celular o rótulo come o gráfico: encolhe até um terço da largura.
        const l = Math.min(larguraDoRotulo, Math.floor(W / 3));
        const total = (b: Barra) => series.reduce((s, [k]) => s + (b.valores[k] || 0), 0);
        // A margem cabe o maior número da ponta: "R$ 12.345,67" (Financeiro) não cabe nos 40 px.
        const r = Math.max(40, ...barras.map(b => (b.texto === null ? 0 : larguraDoTexto(String(b.texto ?? total(b))) + 6)));
        const m = { t: 4, r, b: 4, l };
        const H = m.t + m.b + barras.length * linha;
        const pw = W - m.l - m.r;
        const max = Math.max(1, ...barras.map(total));
        const x = (v: number) => m.l + (v / max) * pw;
        const bh = Math.min(17, linha * 0.62);
        const caber = Math.max(6, Math.floor((l - 8) / 6.6));
        return (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible">
            {barras.map((b, i) => {
              const yy = m.t + i * linha + (linha - bh) / 2;
              const t = total(b);
              let base = 0;
              const nome = b.rotulo.length > caber ? `${b.rotulo.slice(0, caber - 1)}…` : b.rotulo;
              return (
                <g key={b.rotulo} {...alvo(i, b.dica, Boolean(b.clicavel))}>
                  <rect className="alvo" x={0} y={m.t + i * linha} width={W} height={linha} />
                  <text className="t-cat" x={m.l - 8} y={yy + bh / 2 + 4} textAnchor="end">
                    {nome}
                  </text>
                  {series.map(([k, , classe]) => {
                    const v = b.valores[k] || 0;
                    if (!v) return null;
                    const x0 = x(base);
                    const x1 = x(base + v);
                    base += v;
                    return <rect key={k} className={classe} x={x0} y={yy} width={Math.max(0, x1 - x0 - (base < t ? 2 : 0))} height={bh} />;
                  })}
                  {b.texto !== null && (
                    <text className="t-val" x={x(t) + 6} y={yy + bh / 2 + 4}>
                      {b.texto ?? t}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Quadro>
  );
}

export interface PontoDoSaldo {
  rotulo: string;
  saldo: number;
  dica: string[];
}

/** Entrou menos saiu, por balde: para baixo a fila encolheu; para cima (amarela), cresceu. */
export function BarrasDeSaldo({ rotulo, pontos, onDica }: { rotulo: string; pontos: PontoDoSaldo[]; onDica: OnDica }) {
  const alvo = useAlvo(onDica);
  return (
    <Quadro rotulo={rotulo} onDica={onDica}>
      {W => {
        const m = { t: 12, r: 4, b: 26, l: 34 };
        const H = 200;
        const ph = H - m.t - m.b;
        const pw = W - m.l - m.r;
        const lim = Math.max(1, ...pontos.map(p => Math.abs(p.saldo)));
        const st = passo(lim);
        const topo = Math.ceil(lim / st) * st;
        const y = (v: number) => m.t + ph / 2 - (v / topo) * (ph / 2);
        const banda = pw / Math.max(1, pontos.length);
        const bw = Math.min(24, banda * 0.6);
        const passoDoRotulo = Math.ceil(pontos.length / Math.max(1, Math.floor(pw / 44)));
        const grade = [];
        for (let v = -topo; v <= topo; v += st) grade.push(v);
        return (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible">
            {grade.map(v => (
              <g key={v}>
                <line className={v === 0 ? 'linha-zero' : 'grade'} x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} />
                <text className="t-eixo" x={m.l - 6} y={y(v) + 4} textAnchor="end">
                  {v > 0 ? `+${v}` : v}
                </text>
              </g>
            ))}
            {pontos.map((p, i) => {
              const x = m.l + i * banda + (banda - bw) / 2;
              const y0 = y(0);
              const y1 = y(p.saldo);
              return (
                <g key={`${p.rotulo}-${i}`}>
                  <g {...alvo(i, p.dica, false)}>
                    <rect className="alvo" x={m.l + i * banda} y={m.t} width={banda} height={ph} />
                    {p.saldo !== 0 && (
                      <rect className={p.saldo > 0 ? 's-aberta' : 's-concl'} x={x} y={Math.min(y0, y1)} width={bw} height={Math.abs(y1 - y0)} />
                    )}
                  </g>
                  {i % passoDoRotulo === 0 && (
                    <text className="t-cat" x={x + bw / 2} y={H - 8} textAnchor="middle">
                      {p.rotulo}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Quadro>
  );
}

export interface PontoDeArea {
  rotulo: string;
  valores: Record<string, number>;
  dica: string[];
}
export interface Camada {
  chave: string;
  area: string;
  linha: string;
}

/** Áreas empilhadas (o fluxo acumulado) ou uma só (a fila sozinha). */
export function Areas({
  rotulo,
  pontos,
  camadas,
  alt = 220,
  onDica,
}: {
  rotulo: string;
  pontos: PontoDeArea[];
  camadas: Camada[];
  alt?: number;
  onDica: OnDica;
}) {
  const [cursor, setCursor] = useState<number | null>(null);
  return (
    <Quadro
      rotulo={rotulo}
      onDica={dica => {
        if (!dica) setCursor(null);
        onDica(dica);
      }}
    >
      {W => {
        const m = { t: 12, r: 8, b: 26, l: 38 };
        const H = alt;
        const ph = H - m.t - m.b;
        const pw = W - m.l - m.r;
        const total = (p: PontoDeArea) => camadas.reduce((s, c) => s + (p.valores[c.chave] || 0), 0);
        const max = Math.max(1, ...pontos.map(total));
        const st = passo(max);
        const topo = Math.ceil(max / st) * st;
        const x = (i: number) => m.l + (pontos.length === 1 ? pw / 2 : (i / (pontos.length - 1)) * pw);
        const y = (v: number) => m.t + ph - (v / topo) * ph;
        const grade = [];
        for (let v = 0; v <= topo; v += st) grade.push(v);
        let baixo = pontos.map(() => 0);
        const formas = camadas.map(c => {
          const cima = pontos.map((p, i) => baixo[i] + (p.valores[c.chave] || 0));
          const borda = pontos.map((_, i) => `${x(i)},${y(cima[i])}`).join(' ');
          const volta = pontos
            .map((_, i) => i)
            .reverse()
            .map(i => `${x(i)},${y(baixo[i])}`)
            .join(' ');
          baixo = cima;
          return (
            <g key={c.chave}>
              <polygon className={c.area} points={`${borda} ${volta}`} />
              <polyline className={c.linha} points={borda} />
            </g>
          );
        });
        const passoDoRotulo = Math.ceil(pontos.length / Math.max(1, Math.floor(pw / 48)));
        const banda = pontos.length > 1 ? pw / (pontos.length - 1) : pw;
        return (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible">
            {grade.map(v => (
              <g key={v}>
                <line className="grade" x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} />
                <text className="t-eixo" x={m.l - 6} y={y(v) + 4} textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
            {formas}
            {pontos.map((p, i) => (
              <g key={`${p.rotulo}-${i}`}>
                <rect
                  className="alvo"
                  x={x(i) - banda / 2}
                  y={m.t}
                  width={banda}
                  height={ph}
                  onPointerMove={event => {
                    setCursor(i);
                    onDica({ x: event.clientX, y: event.clientY, linhas: p.dica });
                  }}
                />
                {i % passoDoRotulo === 0 && (
                  <text className="t-cat" x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === pontos.length - 1 ? 'end' : 'middle'}>
                    {p.rotulo}
                  </text>
                )}
              </g>
            ))}
            {cursor !== null && <line className="cursor-v" x1={x(cursor)} x2={x(cursor)} y1={m.t} y2={m.t + ph} />}
          </svg>
        );
      }}
    </Quadro>
  );
}
