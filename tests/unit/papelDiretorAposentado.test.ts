import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * O PAPEL DIRETOR E A MENSAGEM À DIRETORIA SAÍRAM DO SERVIDOR (04/12/2026, decisão do dono;
 * caso A12 do parecer do `seguranca`).
 *
 * Varre `api/` atrás do que voltaria a dar efeito ao papel ou aos campos do diretor da OS.
 * Esses nomes só podem aparecer em COMENTÁRIO (a memória do porquê) e nas linhas exatas da
 * recusa, listadas abaixo. Uma ocorrência nova em código — um `role === 'Diretor'`, uma
 * leitura de `ticket.directorEmails` — quebra aqui antes de chegar à revisão.
 *
 * A detecção de comentário é por linha (`//`, `/*`, `*`), suficiente para o estilo do
 * projeto; um comentário no fim de uma linha de código também conta como comentário.
 */
const RAIZ = resolve(__dirname, '../../api');
const PROIBIDOS = [/directorIds/, /directorEmails/, /directorCcEmails/, /['"`]Diretor['"`]/, /EMAIL-DIRETORIA/];

// As únicas linhas de CÓDIGO que podem citar esses nomes: a recusa.
const PERMITIDAS: Record<string, string[]> = {
  'tickets.js': [
    "['directorIds', MENSAGEM_DIRETOR_DA_OS_APOSENTADO],",
    "['directorEmails', MENSAGEM_DIRETOR_DA_OS_APOSENTADO],",
    "['directorCcEmails', MENSAGEM_DIRETOR_DA_OS_APOSENTADO],",
  ],
  'mail.js': ["return String(trigger || '').trim().toUpperCase().startsWith('EMAIL-DIRETORIA');"],
};

function arquivosJs(dir: string): string[] {
  return readdirSync(dir).flatMap(nome => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivosJs(caminho);
    return nome.endsWith('.js') ? [caminho] : [];
  });
}

/** A parte de CÓDIGO da linha: sem o comentário de linha inteira nem o do fim. */
function codigoDaLinha(linha: string, dentroDeBloco: { valor: boolean }): string {
  let resto = linha;
  if (dentroDeBloco.valor) {
    const fim = resto.indexOf('*/');
    if (fim < 0) return '';
    dentroDeBloco.valor = false;
    resto = resto.slice(fim + 2);
  }
  const t = resto.trim();
  if (t.startsWith('//') || t.startsWith('*')) return '';
  const abre = resto.indexOf('/*');
  if (abre >= 0 && resto.indexOf('*/', abre) < 0) {
    dentroDeBloco.valor = true;
    resto = resto.slice(0, abre);
  }
  // `//` precedido de espaço (ou no começo): comentário no fim da linha. `https://` não casa.
  const comentario = resto.search(/(^|\s)\/\//);
  return comentario >= 0 ? resto.slice(0, comentario) : resto;
}

describe('papel Diretor e mensagem à Diretoria aposentados (A12)', () => {
  it('nenhuma linha de código em api/ cita o papel ou os campos fora da recusa', () => {
    const achados: string[] = [];
    const arquivos = arquivosJs(RAIZ);
    expect(arquivos.length).toBeGreaterThan(50); // a varredura achou a pasta de verdade
    for (const arquivo of arquivos) {
      const nome = relative(RAIZ, arquivo).replace(/\\/g, '/');
      const permitidas = PERMITIDAS[nome] || [];
      const bloco = { valor: false };
      readFileSync(arquivo, 'utf8').split(/\r?\n/).forEach((linha, i) => {
        const codigo = codigoDaLinha(linha, bloco);
        if (!PROIBIDOS.some(re => re.test(codigo))) return;
        if (permitidas.includes(linha.trim())) return;
        achados.push(`${nome}:${i + 1}: ${linha.trim()}`);
      });
    }
    expect(achados).toEqual([]);
  });

  it('as linhas permitidas existem (a recusa não sumiu calada)', () => {
    for (const [nome, linhas] of Object.entries(PERMITIDAS)) {
      const texto = readFileSync(join(RAIZ, nome), 'utf8').split(/\r?\n/).map(l => l.trim());
      for (const linha of linhas) expect(texto).toContain(linha);
    }
  });

  it('a varredura pega o que deve pegar', () => {
    const bloco = { valor: false };
    expect(codigoDaLinha("  if (user.role === 'Diretor') return x;", bloco)).toContain("'Diretor'");
    expect(codigoDaLinha('  const x = ticket.directorEmails; // comentário', bloco)).toContain('directorEmails');
    expect(codigoDaLinha("  // role === 'Diretor'", bloco)).toBe('');
    expect(codigoDaLinha(" * `directorIds` no comentário", bloco)).toBe('');
    expect(codigoDaLinha("  const u = 'https://x'; // directorIds", bloco)).not.toContain('directorIds');
  });
});
