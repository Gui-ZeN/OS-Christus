import process from 'node:process';
import { cert } from 'firebase-admin/app';
import { readServiceAccount, resolveCredentialsPath } from './shared-auth.mjs';

/**
 * Políticas de TTL do Firestore, pela API admin (o mesmo que a tela "Time-to-live" do
 * console). Sem argumento: SÓ LÊ e lista as políticas que existem. Com `--aplicar`: cria
 * a política de `codigosDeAcesso.expiraEm` e nada mais.
 *
 * ⚠️ POR QUE (10/12/2026). O código de primeiro acesso (ADR-031) grava um documento por
 * e-mail com `expiraEm`; o servidor já recusa código vencido, mas o documento órfão fica
 * — e o id é `sha256(email)`, dado pseudonimizado. O TTL apaga sozinho o que venceu
 * (a exclusão do Firestore acontece em até ~24 h depois do vencimento; não é exata).
 *
 * ⚠️ `inboundDropped.ttlAt` é só LIDO aqui, de propósito: criar essa política APAGA os
 * descartados mais velhos que 120 dias, e as curas pós-deploy dependem de saber se ela
 * já existe. Decisão à parte.
 *
 * Uso (PowerShell, na pasta do projeto):
 *   node scripts/infra/ttl-do-firestore.mjs
 *   node scripts/infra/ttl-do-firestore.mjs --aplicar
 */

const ALVO = { colecao: 'codigosDeAcesso', campo: 'expiraEm' };
const APLICAR = process.argv.includes('--aplicar');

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
const base = `https://firestore.googleapis.com/v1/projects/${projeto}/databases/(default)/collectionGroups`;

async function chamar(metodo, url, corpo) {
  const resposta = await fetch(url, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Goog-User-Project': projeto },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const json = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    console.error(`\nA API recusou (${resposta.status}): ${json?.error?.message || resposta.statusText}`);
    process.exit(1);
  }
  return json;
}

async function listar() {
  const politicas = [];
  let pageToken = '';
  do {
    const url = `${base}/-/fields?filter=${encodeURIComponent('ttlConfig:*')}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const pagina = await chamar('GET', url);
    for (const f of pagina.fields || []) {
      // name: projects/<p>/databases/(default)/collectionGroups/<colecao>/fields/<campo>
      const [, colecao, campo] = f.name.match(/collectionGroups\/([^/]+)\/fields\/(.+)$/) || [];
      politicas.push({ colecao, campo, estado: f.ttlConfig?.state || '?' });
    }
    pageToken = pagina.nextPageToken || '';
  } while (pageToken);
  return politicas;
}

function mostrar(politicas) {
  if (politicas.length === 0) console.log('  (nenhuma política de TTL)');
  for (const p of politicas) console.log(`  ${p.colecao}.${p.campo} — ${p.estado}`);
  const tem = (colecao, campo) => politicas.some(p => p.colecao === colecao && p.campo === campo);
  console.log(`\n  codigosDeAcesso.expiraEm: ${tem('codigosDeAcesso', 'expiraEm') ? 'TEM' : 'NÃO TEM'}`);
  console.log(`  inboundDropped.ttlAt: ${tem('inboundDropped', 'ttlAt') ? 'TEM' : 'NÃO TEM'} (só leitura: ver o comentário do script)`);
}

console.log(`TTL do Firestore — PRODUÇÃO (${projeto})${APLICAR ? '' : ' — só leitura'}\n`);
const antes = await listar();
mostrar(antes);

if (!APLICAR) {
  console.log(`\nPara criar ${ALVO.colecao}.${ALVO.campo}: node scripts/infra/ttl-do-firestore.mjs --aplicar`);
} else if (antes.some(p => p.colecao === ALVO.colecao && p.campo === ALVO.campo)) {
  console.log(`\n${ALVO.colecao}.${ALVO.campo} já existe; nada a fazer.`);
} else {
  console.log(`\nCriando a política ${ALVO.colecao}.${ALVO.campo}…`);
  await chamar('PATCH', `${base}/${ALVO.colecao}/fields/${ALVO.campo}?updateMask=ttlConfig`, { ttlConfig: {} });
  console.log('Pedido aceito. A política nasce CREATING e vira ACTIVE sozinha (pode levar minutos).');
  console.log('Rode sem --aplicar mais tarde para conferir.');
}
