import { gmailSend } from './gmail.js';
import { buildAccessEmailTemplate } from './emailTemplates.js';
import { formatarCodigo } from './codigoDeAcesso.js';

/**
 * ⚠️ O BOTÃO NUNCA SAI DO `Host` DA REQUISIÇÃO (F9). Era assim: quem chamasse a rota
 * com `Host: evil.example` recebia na caixa da vítima um e-mail legítimo do Serv3
 * apontando para fora. Variável de ambiente ou a constante, como em `mail.js`.
 */
export function urlDoLogin() {
  const base = String(process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || 'https://serv3.vercel.app').trim();
  return `${base.replace(/\/+$/, '')}/`;
}

/**
 * Manda o código. Devolve `{ enviado }` — e `enviado` só é true se a mensagem saiu
 * para a pessoa de verdade: suprimida (`enviado: false`) ou desviada (`ensaio`) conta
 * como não enviada (F1).
 *
 * Direto pelo `gmailSend`, sem `emailOutbox`/`emailEvents`: a fila e o log guardam o
 * corpo, e o corpo tem a credencial (F13).
 */
export async function enviarCodigoDeAcesso({ email, nome, codigo, motivo }) {
  const convite = motivo === 'convite';
  const formatado = formatarCodigo(codigo);
  const subject = convite ? 'Serv3 - Seu código de primeiro acesso' : 'Serv3 - Código para redefinir sua senha';
  const intro = convite
    ? `Seu acesso ao Serv3 foi criado. Seu código de primeiro acesso é ${formatado}. Abra o Serv3, informe seu e-mail e digite o código no campo de senha: o sistema vai pedir para você criar a sua senha.`
    : `Recebemos um pedido para redefinir sua senha. Seu código é ${formatado}. Abra o Serv3, informe seu e-mail e digite o código no campo de senha: o sistema vai pedir para você criar uma senha nova.`;

  const template = buildAccessEmailTemplate({
    title: convite ? 'Seu acesso foi liberado' : 'Recuperação de senha',
    intro,
    aviso: `Por segurança, o código vale ${convite ? '48 horas' : '1 hora'} e só pode ser usado uma vez. Se você não pediu, ignore este e-mail.`,
    recipientName: nome || '',
    ctaUrl: urlDoLogin(),
    ctaLabel: 'Abrir o Serv3',
  });

  const resultado = await gmailSend({
    toEmail: email,
    subject,
    text: template.text,
    html: template.html,
    ticketId: 'acesso',
    tipoDeEnvio: 'acesso',
    trackingToken: undefined,
    inReplyTo: undefined,
    references: [],
    threadId: undefined,
  });
  return { enviado: resultado?.enviado !== false && !resultado?.ensaio };
}
