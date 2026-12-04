import { describe, expect, it } from 'vitest';
import { ehQuemAbriu } from '../../api/_lib/quemAbriuAOs.js';

/**
 * QUEM ABRIU A OS (A5, 04/12/2026) — o critério que decide quem recebe a chave de
 * acompanhamento. Casos do parecer do `seguranca` (M1, M2; casos 5, 7, 8 e 21). O teste
 * de ponta a ponta é `tests/integration/acompanhar-so-leitura.mjs`.
 */
const U1 = { role: 'Usuario', emailDoCadastro: 'u1@christus.com.br' };

describe('ehQuemAbriu', () => {
  it.each([
    ['igual', 'u1@christus.com.br'],
    ['com nome de exibição e maiúsculas', 'Fulano <U1@Christus.com.br>'],
    ['com espaços', '  u1@christus.com.br  '],
    ['maiúsculas', 'U1@CHRISTUS.COM.BR'],
  ])('%s: é quem abriu', (_nome, requesterEmail) => {
    expect(ehQuemAbriu(U1, { requesterEmail })).toBe(true);
  });

  it.each([
    ['prefixo', 'mariana.u1@christus.com.br'],
    ['sufixo', 'u1@christus.com.br.evil.com'],
    ['lista legada: só o primeiro conta', 'u2@christus.com.br, u1@christus.com.br'],
    ['nome de exibição com o e-mail dele, endereço de outro', '"u1@christus.com.br" <u2@christus.com.br>'],
    ['vazio', ''],
    ['só espaços', '   '],
    ['ausente', undefined],
  ])('%s: não é', (_nome, requesterEmail) => {
    expect(ehQuemAbriu(U1, { requesterEmail })).toBe(false);
  });

  it('lista legada: o primeiro É quem abriu', () => {
    expect(ehQuemAbriu({ emailDoCadastro: 'u2@christus.com.br' }, { requesterEmail: 'u2@christus.com.br, u1@christus.com.br' })).toBe(true);
  });

  it.each([
    ['cadastro sem e-mail', {}],
    ['cadastro vazio', { emailDoCadastro: '' }],
    ['cadastro só espaços', { emailDoCadastro: '   ' }],
  ])('%s × OS sem e-mail: vazio não casa com vazio', (_nome, user) => {
    for (const requesterEmail of [undefined, null, '', '   ']) {
      expect(ehQuemAbriu(user, { requesterEmail })).toBe(false);
    }
  });

  it('o e-mail do TOKEN não conta, só o do cadastro (M1)', () => {
    const trocou = { email: 'u1@christus.com.br', emailDoCadastro: 'u2@christus.com.br' };
    expect(ehQuemAbriu(trocou, { requesterEmail: 'u1@christus.com.br' })).toBe(false);
  });

  it('CC, diretores e ccEmail não contam (não é `remetenteDonoDaOs`)', () => {
    expect(ehQuemAbriu(U1, {
      requesterEmail: 'u2@christus.com.br',
      requesterCcEmails: ['u1@christus.com.br'],
      directorEmails: ['u1@christus.com.br'],
      ccEmail: 'u1@christus.com.br',
    })).toBe(false);
  });

  it('sem usuário ou sem OS: não é', () => {
    expect(ehQuemAbriu(null, { requesterEmail: 'u1@christus.com.br' })).toBe(false);
    expect(ehQuemAbriu(U1, null)).toBe(false);
  });
});
