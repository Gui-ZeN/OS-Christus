import { describe, expect, it } from 'vitest';
import {
  ALFABETO,
  TAMANHO_DO_CODIGO,
  formatarCodigo,
  gerarCodigo,
  motivoDeSenhaFraca,
  normalizarCodigo,
  normalizarEmailDeEntrada,
} from '../../api/_lib/codigoDeAcesso.js';

describe('G6 — o código é uniforme no alfabeto de 30', () => {
  it('o alfabeto tem 30 símbolos, sem 0, O, 1 nem I', () => {
    expect(ALFABETO).toHaveLength(30);
    expect(new Set(ALFABETO).size).toBe(30);
    for (const proibido of ['0', 'O', '1', 'I']) expect(ALFABETO).not.toContain(proibido);
  });

  it('10 mil códigos: 9 caracteres do alfabeto, cada símbolo entre 2,8% e 3,9%', () => {
    const contagem = new Map<string, number>();
    const N = 10_000;
    for (let i = 0; i < N; i += 1) {
      const codigo = gerarCodigo();
      expect(codigo).toHaveLength(TAMANHO_DO_CODIGO);
      expect(codigo).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{9}$/);
      for (const c of codigo) contagem.set(c, (contagem.get(c) || 0) + 1);
    }
    const total = N * TAMANHO_DO_CODIGO;
    expect(contagem.size).toBe(30);
    for (const [, n] of contagem) {
      expect(n / total).toBeGreaterThan(0.028);
      expect(n / total).toBeLessThan(0.039);
    }
  });

  it('o descarte existe: com bytes viciados (só 240–255), nenhum símbolo sai deles', () => {
    // Fonte que devolve um byte acima do teto e depois o 0: o código tem de sair só do 0.
    const sortear = (n: number) => Buffer.from(Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 250 : 0)));
    expect(gerarCodigo(sortear)).toBe(ALFABETO[0].repeat(9));
  });
});

describe('a entrada é normalizada antes do banco', () => {
  it('aceita caixa baixa, espaço e traço (inclusive o – do celular)', () => {
    expect(normalizarCodigo('k7m 4qp–92x')).toBe('K7M4QP92X');
    expect(normalizarCodigo(formatarCodigo('K7M4QP92X'))).toBe('K7M4QP92X');
  });

  it('recusa malformado sem tentar adivinhar', () => {
    for (const ruim of ['K7M4QP92', 'K7M4QP92XX', 'O0I1ABCDE', 123456789, null, undefined, { $gt: '' }, ['K7M4QP92X']]) {
      expect(normalizarCodigo(ruim as never)).toBeNull();
    }
  });

  it('e-mail só como string, sem quebra de linha', () => {
    expect(normalizarEmailDeEntrada(' Fulano@Christus.COM.BR ')).toBe('fulano@christus.com.br');
    for (const ruim of [['a@x.com'], {}, null, 'a@x.com\r\nBcc: c@z.com']) {
      expect(normalizarEmailDeEntrada(ruim as never)).toBeNull();
    }
  });
});

describe('senha fraca é recusada', () => {
  it('curta, igual ao código, ou óbvia', () => {
    expect(motivoDeSenhaFraca('1234567', 'K7M4QP92X')).toBeTruthy();
    expect(motivoDeSenhaFraca('12345678', 'K7M4QP92X')).toBeTruthy();
    expect(motivoDeSenhaFraca('k7m-4qp-92x', 'K7M4QP92X')).toBeTruthy();
    expect(motivoDeSenhaFraca(undefined, 'K7M4QP92X')).toBeTruthy();
    expect(motivoDeSenhaFraca('Caju-Verde-2026', 'K7M4QP92X')).toBeNull();
  });
});
