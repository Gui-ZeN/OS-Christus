import { describe, expect, it } from 'vitest';
import { pareceCodigoDeAcesso } from '../../src/services/passwordResetApi';

// Decide se uma senha recusada pelo Firebase ainda é tentada como código de acesso.
// Errar para "sim" manda uma senha errada à API (e pode gastar tentativa de um código
// pendente); errar para "não" deixa o código legítimo sem entrar.
describe('pareceCodigoDeAcesso', () => {
  it.each(['K7M-4QP-92X', 'k7m4qp92x', ' K7M 4QP 92X ', 'k7m–4qp–92x'])('reconhece o código %j', valor => {
    expect(pareceCodigoDeAcesso(valor)).toBe(true);
  });

  it.each(['Abc@12345', 'Senha2026!', 'K7M-4QP-92', 'K7M-4QP-92XY', '', 'K7M_4QP_92X', 'abc.def.ghi'])(
    'não trata %j como código',
    valor => {
      expect(pareceCodigoDeAcesso(valor)).toBe(false);
    }
  );
});
