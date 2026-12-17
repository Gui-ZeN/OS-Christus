import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * O login pelo E-MAIL (cadastro antigo sem `authUid`) aceitava qualquer token com
 * aquele endereço. Auditoria de 14/10/2026: quem criasse uma conta no Firebase com o
 * e-mail de um funcionário herdaria o papel dele — só a configuração do projeto
 * segurava. Agora: e-mail verificado e cadastro sem outro dono.
 */

let tokenDecodificado: Record<string, unknown> = {};
let cadastros: Array<Record<string, unknown>> = [];

vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifyIdToken: async () => tokenDecodificado }),
}));

vi.mock('../../api/_lib/firebaseAdmin.js', () => ({
  getAdminDb: () => ({
    collection: () => ({
      where: (campo: string, _op: string, valor: unknown) => ({
        limit: () => ({
          get: async () => {
            const achados = cadastros.filter(c => c[campo] === valor);
            return { empty: achados.length === 0, docs: achados.map(c => ({ id: String(c.id), data: () => c })) };
          },
        }),
      }),
    }),
  }),
}));

const { requireAuthenticatedUser } = await import('../../api/_lib/authz.js');
const req = { headers: { authorization: 'Bearer qualquer' } };

beforeEach(() => {
  cadastros = [{ id: 'u1', email: 'gestora@christus.com.br', role: 'Gestor', status: 'Ativo' }];
});

describe('login pelo e-mail', () => {
  it('e-mail NÃO verificado não herda o cadastro — é o ataque da auditoria', async () => {
    tokenDecodificado = { uid: 'conta-nova', email: 'gestora@christus.com.br', email_verified: false };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('e-mail verificado, cadastro sem dono: entra (login Google de cadastro antigo)', async () => {
    tokenDecodificado = { uid: 'google-1', email: 'gestora@christus.com.br', email_verified: true };
    await expect(requireAuthenticatedUser(req)).resolves.toMatchObject({ id: 'u1', role: 'Gestor' });
  });

  it('cadastro que já pertence a OUTRA conta não é herdado, nem com e-mail verificado', async () => {
    cadastros[0].authUid = 'dona-original';
    tokenDecodificado = { uid: 'outra-conta', email: 'gestora@christus.com.br', email_verified: true };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('pelo uid continua entrando sem olhar a verificação (conta de senha criada pelo painel)', async () => {
    cadastros[0].authUid = 'uid-do-painel';
    tokenDecodificado = { uid: 'uid-do-painel', email: 'gestora@christus.com.br', email_verified: false };
    await expect(requireAuthenticatedUser(req)).resolves.toMatchObject({ id: 'u1' });
  });
});

/**
 * A recusa sem cadastro diz COM QUAL E-MAIL a pessoa entrou e o que fazer (17/12/2026: a
 * pessoa escolheu outra conta Google e lia "sem cadastro no diretório", sem saber qual).
 * O e-mail é o do PRÓPRIO token; a frase é a mesma exista ou não um cadastro com esse
 * endereço de outra conta — não vira teste de "esse e-mail está cadastrado?".
 */
describe('recusa sem cadastro', () => {
  const frase = (email: string) =>
    `Você entrou como ${email}, que não tem acesso liberado no Serv3. Entre com o e-mail cadastrado ou peça o cadastro ao administrador.`;

  it('diz o e-mail do token e o que fazer, com 403', async () => {
    tokenDecodificado = { uid: 'google-x', email: 'pessoal@gmail.com', email_verified: true };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403, message: frase('pessoal@gmail.com') });
  });

  it('mesma frase quando o e-mail TEM cadastro, mas de outra conta ou sem verificação (não vaza que existe)', async () => {
    cadastros[0].authUid = 'dona-original';
    tokenDecodificado = { uid: 'outra-conta', email: 'gestora@christus.com.br', email_verified: true };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403, message: frase('gestora@christus.com.br') });
    delete cadastros[0].authUid;
    tokenDecodificado = { uid: 'conta-nova', email: 'gestora@christus.com.br', email_verified: false };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403, message: frase('gestora@christus.com.br') });
  });

  it('caractere de controle/direção sai e o tamanho tem teto', async () => {
    tokenDecodificado = { uid: 'x', email: `a\u0000b‮c\n@x.com`, email_verified: true };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403, message: frase('abc@x.com') });
    const longo = `${'a'.repeat(400)}@x.com`;
    tokenDecodificado = { uid: 'x', email: longo, email_verified: true };
    const erro = await requireAuthenticatedUser(req).catch(e => e);
    expect(erro.statusCode).toBe(403);
    expect(erro.message).toBe(frase(`${'a'.repeat(254)}…`));
  });

  it('token sem e-mail: a frase sem o "Você entrou como"', async () => {
    tokenDecodificado = { uid: 'anonimo' };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({
      statusCode: 403,
      message: 'Esta conta não tem acesso liberado no Serv3. Entre com o e-mail cadastrado ou peça o cadastro ao administrador.',
    });
  });
});

/**
 * PAPEL FORA DA LISTA NÃO ENTRA (04/12/2026, papel Diretor aposentado; casos A1/A2 do
 * `seguranca`, a versão de unidade — a de integração está em
 * tests/integration/papel-diretor-aposentado.mjs). Comparação exata: nada de trim, caixa
 * ou herança de Object.
 */
describe('papel do cadastro', () => {
  const RECUSADOS: unknown[] = [
    'Diretor', 'diretor', 'Diretor ', ' Diretor', 'DIRETOR', 'director', 'Supervisor',
    'admin', 'Admin ', 'Gestor​', 'Usuário', 'usuario', '', null, undefined,
    ['Admin'], {}, 1, 'constructor', '__proto__', 'toString',
  ];

  it.each(RECUSADOS.map(role => [JSON.stringify(role) ?? 'undefined', role]))('%s → 403 "Papel sem acesso."', async (_rotulo, role) => {
    cadastros = [{ id: 'u1', email: 'x@christus.com.br', authUid: 'uid-1', status: 'Ativo', ...(role === undefined ? {} : { role }) }];
    tokenDecodificado = { uid: 'uid-1', email: 'x@christus.com.br', email_verified: true };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403, message: 'Papel sem acesso.' });
  });

  it.each(['Admin', 'Gestor', 'Usuario'])('%s exato entra, pelo uid e pelo e-mail verificado', async role => {
    cadastros = [{ id: 'u1', email: 'x@christus.com.br', authUid: 'uid-1', role, status: 'Ativo' }];
    tokenDecodificado = { uid: 'uid-1', email: 'x@christus.com.br', email_verified: false };
    await expect(requireAuthenticatedUser(req)).resolves.toMatchObject({ id: 'u1', role });
    cadastros = [{ id: 'u2', email: 'y@christus.com.br', role, status: 'Ativo' }];
    tokenDecodificado = { uid: 'google-2', email: 'y@christus.com.br', email_verified: true };
    await expect(requireAuthenticatedUser(req)).resolves.toMatchObject({ id: 'u2', role });
  });

  it('inativo continua "Usuário inativo." (a checagem de papel vem depois)', async () => {
    cadastros = [{ id: 'u1', email: 'x@christus.com.br', authUid: 'uid-1', role: 'Diretor', status: 'Inativo' }];
    tokenDecodificado = { uid: 'uid-1', email: 'x@christus.com.br', email_verified: true };
    await expect(requireAuthenticatedUser(req)).rejects.toMatchObject({ statusCode: 403, message: 'Usuário inativo.' });
  });
});
