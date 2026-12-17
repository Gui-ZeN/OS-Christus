import { expect, test } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { abrirNaGestao, campoDoCompositor } from './e2e/gestaoNova';
import { loginWithPassword } from './e2e/login';

/**
 * UMA NOTA NÃO DESFAZ A ESCOLHA DE TERCEIROS DE OUTRA PESSOA (auditor, 03/12/2026).
 *
 * A seleção de terceiros da triagem é montada ao abrir a OS. Toda nota interna
 * regravava `vendorIds` e `assignedEmail` a partir dela: se outro gestor tirasse um
 * terceiro da OS enquanto esta tela estava aberta, a primeira nota daqui o devolvia,
 * sem ninguém ter mexido em terceiro. (Com `assignedEmail` o padrão já existia antes.)
 *
 * O auditor reproduziu esperando os 30 s do refresh trazerem a mudança para a tela.
 * A espera não muda o defeito — o refresh atualiza a OS, não a seleção —, então aqui
 * a outra pessoa grava e a nota sai logo em seguida. O teste confere o DOCUMENTO.
 *
 * O PAINEL tinha o mesmo defeito pelo caminho inverso: ele compara a escolha com a OS
 * já refrescada, e por isso o refresh é o que o expõe. Mudar só a urgência e salvar
 * devolvia o terceiro tirado pela outra pessoa (cenário S6 do auditor). Esse caso mora
 * no "Editar OS" da Gestão, em `gestao-editar-os`, desde a F3.12.
 */
const loginEmail = process.env.E2E_LOGIN_EMAIL || 'admin@test.local';
const loginPassword = process.env.E2E_LOGIN_PASSWORD || 'Test@123456';

const OS_ID = 'OS-9952';
const ASSUNTO = 'E2E nota não desfaz a escolha de terceiro de outra pessoa';
const COM_EMAIL = { id: 'e2e-concorrente-com', name: 'E2E Concorrente Com Email', email: 'com@e2e-concorrente.teste' };
const SEM_EMAIL = { id: 'e2e-concorrente-sem', name: 'E2E Concorrente Sem Email', email: '' };

function db() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST é obrigatório: o teste confere o documento da OS.');
  }
  const nome = 'serv3-e2e-terceiros-concorrente';
  const app = getApps().find(a => a.name === nome) || initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'os-christus' }, nome);
  return getFirestore(app);
}

const lerOs = async () => (await db().collection('tickets').doc(OS_ID).get()).data() || {};

test.describe('nota com a escolha de terceiros mudada por outra pessoa', () => {
  test.use({ viewport: { width: 1680, height: 950 } });

  test.beforeEach(async ({ page }) => {
    const agora = new Date();
    for (const v of [COM_EMAIL, SEM_EMAIL]) {
      await db().collection('vendors').doc(v.id).set({ ...v, contact: '', tags: [], active: true, createdAt: agora, updatedAt: agora });
    }
    await db().collection('tickets').doc(OS_ID).set({
      id: OS_ID,
      trackingToken: 'trk_e2eterceiroconcorrente',
      subject: ASSUNTO,
      requester: 'Solicitante E2E',
      requesterEmail: 'solicitante@test.local',
      requesterCcEmails: [],
      type: 'Manutenção Predial Estrutural',
      regionId: 'universidade',
      region: 'Universidade',
      siteId: 'pql3',
      sede: 'PQL3',
      sector: 'Recepção',
      location: 'Sala 9',
      priority: 'Alta',
      status: 'Em andamento',
      assignedTeam: 'Terceiro',
      vendorIds: [COM_EMAIL.id, SEM_EMAIL.id],
      assignedEmail: COM_EMAIL.email,
      macroServiceId: null,
      macroServiceName: null,
      serviceCatalogId: null,
      serviceCatalogName: null,
      directorIds: [],
      directorEmails: [],
      waterIssue: false,
      time: agora,
      createdAt: agora,
      updatedAt: agora,
      history: [{ id: 'h-e2e-9952', type: 'customer', sender: 'Solicitante E2E', time: agora, text: 'abertura', visibility: 'public' }],
    });
    await page.route(
      url => url.pathname === '/api/mail',
      route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
  });

  test.afterAll(async () => {
    await db().collection('tickets').doc(OS_ID).delete();
    for (const v of [COM_EMAIL, SEM_EMAIL]) await db().collection('vendors').doc(v.id).delete();
  });

  /** Outro gestor tira o terceiro sem e-mail, pelo servidor. */
  const outraPessoaTiraOSemEmail = () =>
    db().collection('tickets').doc(OS_ID).update({ vendorIds: [COM_EMAIL.id], updatedAt: new Date() });

  // F3.12 (g1): a nota é a do compositor da Gestão (a Caixa sai na virada). A tela abriu a
  // OS com os dois terceiros; a outra pessoa tira um logo depois.
  test('o documento mantém o que a outra pessoa gravou', async ({ page }) => {
    await loginWithPassword(page, loginEmail, loginPassword);
    const painel = await abrirNaGestao(page, OS_ID);
    await outraPessoaTiraOSemEmail();

    const nota = `nota sem mexer em terceiro ${Date.now()}`;
    await campoDoCompositor(page, OS_ID).fill(nota);
    await painel.getByRole('button', { name: 'Registrar' }).click();

    await expect.poll(async () => JSON.stringify((await lerOs()).history || []), { timeout: 15000 }).toContain(nota);
    const depois = await lerOs();
    expect(depois.vendorIds).toEqual([COM_EMAIL.id]);
    expect(depois.assignedEmail).toBe(COM_EMAIL.email);
  });
});
