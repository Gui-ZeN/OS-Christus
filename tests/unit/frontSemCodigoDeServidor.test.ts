import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * A TELA NÃO PODE PUXAR CÓDIGO DE SERVIDOR (02/12/2026).
 *
 * O front importa regras de `api/_lib` direto (é o mesmo núcleo dos dois lados). Basta
 * um desses módulos importar `firebase-admin` — ou importar quem importa — para a tela
 * que o usa quebrar no navegador. Aconteceu: a regra do aviso de etapa foi parar num
 * módulo que puxava `dates.js` → `firebase-admin`, e a Caixa de Entrada inteira caiu.
 * Os testes unitários rodam em Node e passaram; só o E2E viu.
 *
 * Este teste segue os imports de `src/` para dentro de `api/_lib`, recursivamente, e
 * falha no primeiro que alcança pacote de servidor.
 */
const RAIZ = resolve(__dirname, '../..');
const PROIBIDOS = [/^firebase-admin/, /^node:/, /^googleapis/, /^@google-cloud\//, /^pdfkit/, /^busboy/];
const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function arquivosDoFront(pasta: string): string[] {
  return readdirSync(pasta).flatMap(nome => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivosDoFront(caminho);
    return /\.(ts|tsx)$/.test(nome) ? [caminho] : [];
  });
}

function importsDe(arquivo: string): string[] {
  const texto = readFileSync(arquivo, 'utf8');
  return [...texto.matchAll(IMPORT)].map(m => m[1] || m[2]);
}

describe('o front não alcança código de servidor por api/_lib', () => {
  it('nenhuma cadeia de import de src/ chega a firebase-admin, node:, googleapis…', () => {
    const visitados = new Set<string>();
    const violacoes: string[] = [];

    const seguir = (arquivo: string, cadeia: string[]) => {
      if (visitados.has(arquivo)) return;
      visitados.add(arquivo);
      for (const alvo of importsDe(arquivo)) {
        if (PROIBIDOS.some(re => re.test(alvo))) {
          violacoes.push([...cadeia, alvo].map(p => p.replace(RAIZ, '')).join(' → '));
        } else if (alvo.startsWith('.')) {
          seguir(resolve(dirname(arquivo), alvo), [...cadeia, resolve(dirname(arquivo), alvo)]);
        }
      }
    };

    for (const arquivo of arquivosDoFront(join(RAIZ, 'src'))) {
      for (const alvo of importsDe(arquivo)) {
        if (!alvo.includes('api/_lib/')) continue;
        const destino = resolve(dirname(arquivo), alvo);
        seguir(destino, [arquivo, destino]);
      }
    }

    expect(violacoes).toEqual([]);
  });
});
