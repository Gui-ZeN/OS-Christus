import { getAuth } from 'firebase-admin/auth';
import { HttpError, readJsonBody, sendError, sendJson } from './_lib/http.js';
import { enviarCodigoDeAcesso } from './_lib/passwordAccess.js';
import { enforceRateLimit } from './_lib/rateLimit.js';
import { writeAuditLog } from './_lib/auditLogs.js';
import {
  MENSAGEM_GENERICA,
  emitirCodigo,
  lerIdentidade,
  motivoDeSenhaFraca,
  normalizarCodigo,
  normalizarEmailDeEntrada,
  verificarCodigo,
} from './_lib/codigoDeAcesso.js';

/**
 * O código de primeiro acesso, em três ações na mesma rota (teto de 12 funções da
 * Vercel). Ver `_lib/codigoDeAcesso.js`.
 *
 *   pedir    {email}                    → 200 sempre igual (não diz se a conta existe)
 *   conferir {email, codigo}            → 200 {nome} · 401 genérico
 *   definir  {email, codigo, novaSenha} → 200 · 400 senha fraca · 401 genérico
 *
 * `acao` ausente é `pedir`: é o que o cliente antigo manda.
 */

const SUCCESS_MESSAGE = 'Se o e-mail estiver cadastrado, voce recebera instrucoes para redefinir sua senha.';

// Piso de tempo do `pedir` (F8): sem ele, o e-mail cadastrado (grava, scrypt, Gmail)
// responde visivelmente mais devagar que o inexistente. Não cobre um Gmail lento
// além do piso — isso fica fora do que o teste prova.
const PISO_DO_PEDIR_MS = 1500;
const TETO_DO_CORPO = 4 * 1024;

function falhaGenerica(res) {
  return sendJson(res, 401, { ok: false, error: MENSAGEM_GENERICA });
}

async function esperarPiso(inicio) {
  const alvo = PISO_DO_PEDIR_MS + Math.floor(Math.random() * 250);
  const falta = alvo - (Date.now() - inicio);
  if (falta > 0) await new Promise(resolve => setTimeout(resolve, falta));
}

function logSemSegredo(rotulo, error) {
  // Nunca o objeto de erro inteiro: o do Gmail carrega a requisição, e a requisição
  // tem o código (F13).
  console.error(rotulo, error?.code || String(error?.message || error).slice(0, 200));
}

async function pedir(req, res, body) {
  const inicio = Date.now();
  // Limita tentativas por IP (anti email-bombing / enumeração).
  await enforceRateLimit(req, {
    bucket: 'password-reset',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    message: 'Muitas tentativas de recuperação. Aguarde alguns minutos e tente novamente.',
  });

  const email = normalizarEmailDeEntrada(body?.email);
  if (!email) {
    return sendJson(res, 400, { ok: false, error: 'Informe um e-mail valido.' });
  }

  // Conta inexistente, inativa ou com a cadeia quebrada recebe a MESMA resposta, e
  // falha no envio também: nada aqui pode revelar se a conta existe.
  try {
    const identidade = await lerIdentidade(email);
    if (identidade) {
      const codigo = await emitirCodigo({ email, uid: identidade.uid, motivo: 'esqueci', respeitarLimite: true });
      if (codigo) {
        const { enviado } = await enviarCodigoDeAcesso({ email, nome: identidade.nome, codigo, motivo: 'esqueci' });
        if (!enviado) console.warn('[acesso] o código de recuperação não saiu para o destinatário');
      }
    }
  } catch (error) {
    logSemSegredo('[acesso] falha ao pedir código:', error);
  }

  await esperarPiso(inicio);
  return sendJson(res, 200, { ok: true, message: SUCCESS_MESSAGE });
}

async function conferirOuDefinir(req, res, body, acao) {
  // Bucket próprio, mais largo que o do `pedir`: o campus inteiro sai por um NAT.
  await enforceRateLimit(req, {
    bucket: 'codigo-de-acesso',
    limit: 20,
    windowMs: 15 * 60 * 1000,
    message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  });

  // Malformado é recusado antes do banco e não gasta tentativa.
  const email = normalizarEmailDeEntrada(body?.email);
  const codigo = normalizarCodigo(body?.codigo);
  if (!email || !codigo) return falhaGenerica(res);

  if (acao === 'definir') {
    // Senha fraca volta ANTES de tocar no código: errar a senha não queima o código.
    const motivo = motivoDeSenhaFraca(body?.novaSenha, codigo);
    if (motivo) return sendJson(res, 400, { ok: false, error: motivo });
  }

  const resultado = await verificarCodigo({ email, codigo, consumir: acao === 'definir' });
  if (!resultado.ok) return falhaGenerica(res);

  if (acao === 'conferir') {
    return sendJson(res, 200, { ok: true, nome: resultado.nome.split(/\s+/)[0] || '' });
  }

  /**
   * O código já foi consumido na transação. Se o Auth falhar daqui em diante, a
   * pessoa pede outro — melhor que deixar um código reaproveitável.
   *
   * ⚠️ CONTA SÓ-GOOGLE TAMBÉM GANHA SENHA (decisão do dono, 02/12/2026, F7). Quem
   * entra pelo Google e pede o código passa a ter os dois provedores. O
   * `emailVerified: true` não é enfeite: sem ele, o próximo login Google desvincula a
   * senha que acabou de ser criada.
   */
  try {
    await getAuth().updateUser(resultado.uid, { password: body.novaSenha, emailVerified: true });
  } catch (error) {
    logSemSegredo('[acesso] falha ao gravar a senha:', error);
    throw new HttpError(500, 'Não foi possível criar a senha agora. Peça um novo código.');
  }
  try {
    await getAuth().revokeRefreshTokens(resultado.uid);
  } catch (error) {
    logSemSegredo('[acesso] senha gravada, mas as sessões antigas não foram revogadas:', error);
  }

  await writeAuditLog({
    // O ator é a própria pessoa: ninguém mais tem o código.
    actor: resultado.nome || email,
    action: 'users.password.define',
    entity: 'user',
    entityId: resultado.userId,
    before: null,
    after: { senhaDefinida: true },
    metadata: { via: 'codigo-de-acesso', motivo: resultado.motivo || null, uid: resultado.uid },
  });
  return sendJson(res, 200, { ok: true });
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Metodo nao permitido.' });
    }

    /**
     * ⚠️ TETO DE 4 KB ANTES DO PARSE (R5 do `seguranca`). A rota é pública e o limite
     * por IP depende da `acao`, que está no corpo: sem teto, quem quisesse fazia o
     * servidor ler e parsear megabytes antes de qualquer limite. O `content-length`
     * barra antes de tocar no corpo; sem ele (chunked), a leitura para em 4 KB.
     * Na Vercel, `req.body` já vem lido pela plataforma — o teto pelo cabeçalho ainda
     * impede o parse.
     */
    const declarado = Number(req.headers?.['content-length']);
    if (Number.isFinite(declarado) && declarado > TETO_DO_CORPO) {
      return sendJson(res, 413, { ok: false, error: 'Corpo da requisição muito grande.' });
    }
    const body = await readJsonBody(req, { maxBytes: TETO_DO_CORPO });
    const acao = body?.acao == null ? 'pedir' : body.acao;
    if (acao === 'pedir') return await pedir(req, res, body);
    if (acao === 'conferir' || acao === 'definir') return await conferirOuDefinir(req, res, body, acao);
    return sendJson(res, 400, { ok: false, error: 'Ação desconhecida.' });
  } catch (error) {
    return sendError(res, error, 'Falha ao processar o acesso.');
  }
}
