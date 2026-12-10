import process from 'node:process';
import { cert } from 'firebase-admin/app';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';

/**
 * LEITURA (só leitura) da configuração do Firebase Auth que o deploy depende do console:
 * URL de ação dos e-mails nativos, domínio de remetente, proteção contra enumeração,
 * cadastro público e provedor de senha. Pela API admin v2 do Identity Toolkit.
 *
 * ⚠️ POR QUE (achado F15 do `seguranca`, 03/12; 10/12/2026). Qualquer pessoa pede ao
 * Firebase, com a chave web pública (`sendOobCode`), o e-mail NATIVO de redefinição de
 * senha; com a URL de ação no padrão (`<projeto>.firebaseapp.com/__/auth/action`), a página
 * do Firebase troca a senha sem a auditoria do Serv3. A correção era apontar a URL para o
 * Serv3, mas o console falhou sem motivo e a API devolveu **400
 * `EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`**: o Google não deixa alterar os templates deste
 * projeto. O dono ACEITOU o risco (10/12): só o usuário ATIVO troca a senha por esse link —
 * o inativo tem a conta do Auth desativada (`api/users.js`) e o servidor recusa quem não
 * está Ativo (`api/_lib/authz.js`). Por isso a gravação saiu do script; não a reponha
 * sem antes conferir que o Google passou a aceitar.
 *
 * ⚠️ Só os campos abaixo são impressos: a config pode ter senha de SMTP.
 *
 * Uso (PowerShell, na pasta do projeto):
 *   node scripts/infra/url-de-acao-do-firebase.mjs
 */

const serviceAccount = readServiceAccount(resolveCredentialsPath());
const projeto = serviceAccount.project_id;
// Erro curto: o do gaxios despeja a requisição inteira no terminal.
const token = await cert(serviceAccount).getAccessToken().then(
  r => r.access_token,
  error => {
    console.error(`Falha ao autenticar com a credencial (${projeto}): ${error?.message || error}`);
    process.exit(1);
  }
);

const resposta = await fetch(`https://identitytoolkit.googleapis.com/admin/v2/projects/${projeto}/config`, {
  headers: { Authorization: `Bearer ${token}`, 'X-Goog-User-Project': projeto },
});
const config = await resposta.json().catch(() => ({}));
if (!resposta.ok) {
  console.error(`A API recusou (${resposta.status}): ${config?.error?.message || resposta.statusText}`);
  process.exit(1);
}

const envio = config.notification?.sendEmail || {};
const dns = envio.dnsInfo || {};
console.log(`Configuração do Auth — PRODUÇÃO (${projeto}) — só leitura\n`);
console.log(`  URL de ação: ${envio.callbackUri || '(padrão do Firebase)'}`);
console.log(`  domínio de remetente personalizado: ${dns.customDomain || '(nenhum)'}${dns.customDomainState ? ` — estado ${dns.customDomainState}` : ''}`);
if (dns.pendingCustomDomain) console.log(`  domínio pendente: ${dns.pendingCustomDomain}`);
console.log(`  proteção contra enumeração de e-mail: ${config.emailPrivacyConfig?.enableImprovedEmailPrivacy ? 'LIGADA' : 'desligada'}`);
console.log(`  cadastro público (sign-up pelo cliente): ${config.client?.permissions?.disabledUserSignup ? 'desligado' : 'LIGADO'}`);
console.log(`  exclusão da própria conta pelo cliente: ${config.client?.permissions?.disabledUserDeletion ? 'desligada' : 'LIGADA'}`);
console.log(`  provedor e-mail/senha: ${config.signIn?.email?.enabled ? 'ligado' : 'desligado'}`);
