import { useEffect, useId, useMemo, useState } from 'react';
import { AtualizarIcon, CarregandoIcon, EscudoOkIcon, FerramentaIcon, BancoDadosIcon } from '../../components/icons/src';
import { acao, acaoPrincipal } from '../../components/sv/denso';
import { isFirebaseAuthConfigured } from '../../lib/firebaseClient';
import {
  runAttachmentSecurityMigration,
  runFirestoreLegacyBackfill,
  runTicketHistoryBackfill,
  type AttachmentMigrationResult,
  type FirestoreBackfillResult,
  type TicketHistoryBackfillResult,
} from '../../services/adminActionsApi';
import { fetchFirestoreLegacyHealth, type FirestoreLegacyHealth } from '../../services/firestoreLegacyHealthApi';
import { fetchIntegrationsHealth, type IntegrationsHealthResponse } from '../../services/integrationsHealthApi';
import { mensagemDeErro } from '../../utils/errorMessage';
import { bloco, cabecaDaTabela, tituloDeBloco } from './estilos';
import { Recado } from './Recado';
import { SaudeDoEmail } from './SaudeDoEmail';

/**
 * INTEGRAÇÕES (F3.8, só Admin): a saúde do ambiente, a Saúde do E-mail e as ações técnicas
 * de saneamento (backfill, cópia do histórico para a subcoleção, segurança dos anexos
 * legados). Os mesmos pedidos e regras do `SettingsView`; a tela é que mudou.
 */

// Acumula os lotes do backfill de histórico: sem isto a tela mostra só o lote atual e não
// dá para saber quanto falta no total.
function juntarHistorico(atual: TicketHistoryBackfillResult | null, proximo: TicketHistoryBackfillResult): TicketHistoryBackfillResult {
  if (!atual || atual.nextCursor === null) return proximo;
  const soma = (a: number | undefined, b: number | undefined) => (a ?? 0) + (b ?? 0);
  return {
    ...proximo,
    scannedTickets: soma(atual.scannedTickets, proximo.scannedTickets),
    ticketsWithHistory: soma(atual.ticketsWithHistory, proximo.ticketsWithHistory),
    alreadyMigrated: soma(atual.alreadyMigrated, proximo.alreadyMigrated),
    pendingTickets: soma(atual.pendingTickets, proximo.pendingTickets),
    entriesToCopy: soma(atual.entriesToCopy, proximo.entriesToCopy),
    copiedEntries: soma(atual.copiedEntries, proximo.copiedEntries),
    entriesWithoutId: soma(atual.entriesWithoutId, proximo.entriesWithoutId),
    // Maior histórico é um máximo, não uma soma.
    largestHistory: Math.max(atual.largestHistory ?? 0, proximo.largestHistory ?? 0),
    sample: [...(atual.sample ?? []), ...(proximo.sample ?? [])].slice(0, 10),
  };
}

function juntarAnexos(atual: AttachmentMigrationResult | null, proximo: AttachmentMigrationResult): AttachmentMigrationResult {
  if (!atual || atual.nextCursor === null) return proximo;
  return {
    ...proximo,
    scannedTickets: atual.scannedTickets + proximo.scannedTickets,
    scannedDocuments: atual.scannedDocuments + proximo.scannedDocuments,
    changedDocuments: atual.changedDocuments + proximo.changedDocuments,
    updatedDocuments: atual.updatedDocuments + proximo.updatedDocuments,
    storagePaths: atual.storagePaths + proximo.storagePaths,
    invalidStoragePaths: atual.invalidStoragePaths + proximo.invalidStoragePaths,
    invalidStoragePathSamples: [...atual.invalidStoragePathSamples, ...proximo.invalidStoragePathSamples].slice(0, 20),
    removedUrlFields: atual.removedUrlFields + proximo.removedUrlFields,
    firebaseTokenUrls: atual.firebaseTokenUrls + proximo.firebaseTokenUrls,
    signedUrls: atual.signedUrls + proximo.signedUrls,
    otherLegacyUrls: atual.otherLegacyUrls + proximo.otherLegacyUrls,
    unresolvedUrls: atual.unresolvedUrls + proximo.unresolvedUrls,
    unresolvedSamples: [...atual.unresolvedSamples, ...proximo.unresolvedSamples].slice(0, 20),
    storage: {
      inspectedObjects: atual.storage.inspectedObjects + proximo.storage.inspectedObjects,
      tokenizedObjects: atual.storage.tokenizedObjects + proximo.storage.tokenizedObjects,
      revokedTokens: atual.storage.revokedTokens + proximo.storage.revokedTokens,
      missingObjects: atual.storage.missingObjects + proximo.storage.missingObjects,
      failedObjects: atual.storage.failedObjects + proximo.storage.failedObjects,
      failures: [...atual.storage.failures, ...proximo.storage.failures].slice(0, 20),
    },
  };
}

const carregando16 = <CarregandoIcon size={16} className="animate-spin motion-reduce:animate-none" />;

export function AbaIntegracoes() {
  const id = useId();
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [legado, setLegado] = useState<FirestoreLegacyHealth | null>(null);
  const [saude, setSaude] = useState<IntegrationsHealthResponse | null>(null);
  const [backfill, setBackfill] = useState<{ indo: boolean; erro: string | null; resultado: FirestoreBackfillResult | null }>({
    indo: false,
    erro: null,
    resultado: null,
  });
  const [historico, setHistorico] = useState<{ indo: boolean; erro: string | null; resultado: TicketHistoryBackfillResult | null }>({
    indo: false,
    erro: null,
    resultado: null,
  });
  const [anexosIndo, setAnexosIndo] = useState(false);
  const [anexosErro, setAnexosErro] = useState<string | null>(null);
  const [ensaio, setEnsaio] = useState<AttachmentMigrationResult | null>(null);
  const [aplicado, setAplicado] = useState<AttachmentMigrationResult | null>(null);

  const carregar = async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [l, s] = await Promise.all([fetchFirestoreLegacyHealth(), fetchIntegrationsHealth()]);
      setLegado(l);
      setSaude(s);
    } catch (error) {
      setErro(mensagemDeErro(error, 'Falha ao carregar integrações.'));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    void carregar();
  }, []);

  const firebaseWeb = useMemo(
    () => ({
      ok: isFirebaseAuthConfigured(),
      detail: isFirebaseAuthConfigured() ? 'Variáveis VITE_FIREBASE_* disponíveis no frontend.' : 'Configuração web do Firebase ausente no frontend.',
      meta: null as Record<string, unknown> | null,
    }),
    []
  );

  const rodarBackfill = async () => {
    setBackfill(a => ({ ...a, indo: true, erro: null }));
    try {
      const r = await runFirestoreLegacyBackfill();
      setBackfill({ indo: false, erro: null, resultado: r.result });
      await carregar();
    } catch (error) {
      setBackfill(a => ({ ...a, indo: false, erro: mensagemDeErro(error, 'Falha ao executar backfill.') }));
    }
  };

  const rodarHistorico = async (dryRun: boolean) => {
    setHistorico(a => ({ ...a, indo: true, erro: null }));
    try {
      // Cada modo tem seu próprio cursor: o ensaio avança pelos lotes sem consumir o
      // progresso da execução real, e vice-versa. Ao alternar de modo, recomeça.
      const anterior = historico.resultado;
      const mesmoModo = Boolean(anterior) && Boolean(anterior?.dryRun) === dryRun;
      const cursor = mesmoModo ? anterior?.nextCursor ?? null : null;
      const r = await runTicketHistoryBackfill(cursor, { dryRun });
      setHistorico({ indo: false, erro: null, resultado: mesmoModo ? juntarHistorico(anterior, r.result) : r.result });
    } catch (error) {
      setHistorico(a => ({ ...a, indo: false, erro: mensagemDeErro(error, 'Falha ao copiar o histórico das OS.') }));
    }
  };

  const rodarAnexos = async (dryRun: boolean) => {
    setAnexosIndo(true);
    setAnexosErro(null);
    try {
      const anterior = dryRun ? ensaio : aplicado;
      const r = await runAttachmentSecurityMigration(anterior?.nextCursor, { dryRun });
      const junto = juntarAnexos(anterior, r.result);
      if (dryRun) {
        if (anterior?.nextCursor === null) setAplicado(null);
        setEnsaio(junto);
      } else {
        setAplicado(junto);
      }
    } catch (error) {
      setAnexosErro(mensagemDeErro(error, 'Falha ao migrar anexos legados.'));
    } finally {
      setAnexosIndo(false);
    }
  };

  const h = historico.resultado;
  const algumIndo = backfill.indo || historico.indo || carregando;
  const checagens = saude
    ? [
        ['Firebase Web', firebaseWeb],
        ['Firebase Admin', saude.checks.firebaseAdmin],
        ['Auth', saude.checks.auth],
        ['Storage', saude.checks.storage],
        ['E-mail', saude.checks.email],
      ]
    : [];
  const naoMigram = (ensaio?.unresolvedSamples?.length || 0) + (ensaio?.invalidStoragePathSamples?.length || 0);

  return (
    <div className="min-h-0 flex-1 overflow-auto pb-6">
      <section aria-labelledby={`${id}-amb`} className={bloco}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-amb`} className={tituloDeBloco}>
              Ambiente
            </h2>
            <p className="mt-1.5 text-[13.5px] text-sv-tinta-2">O que o servidor alcança agora, e os dados antigos que ainda pedem saneamento.</p>
          </div>
          <button type="button" className={acao} disabled={algumIndo} onClick={() => void carregar()}>
            {carregando ? carregando16 : <AtualizarIcon size={16} />}
            Atualizar
          </button>
        </div>
        <div aria-live="polite">{erro && <Recado tom="erro">{erro}</Recado>}</div>
        {carregando && !saude && (
          <span role="status" className="inline-flex items-center gap-2 text-sv-tinta-2">
            {carregando16}
            Validando integrações…
          </span>
        )}
        {checagens.length > 0 && (
          <table className="w-full max-w-[1100px] border-collapse">
            <thead className="max-md:hidden">
              <tr>
                <th scope="col" className={cabecaDaTabela}>
                  Serviço
                </th>
                <th scope="col" className={cabecaDaTabela}>
                  Estado
                </th>
                <th scope="col" className={cabecaDaTabela}>
                  Detalhe
                </th>
              </tr>
            </thead>
            <tbody>
              {checagens.map(([nome, c]) => {
                const check = c as { ok: boolean; detail: string; meta: Record<string, unknown> | null };
                return (
                  <tr key={nome as string} className="align-top max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:border-b max-md:border-sv-regua">
                    <th scope="row" className="border-b border-sv-regua px-2 py-1.5 text-left font-semibold max-md:border-0">
                      {nome as string}
                    </th>
                    <td className={`whitespace-nowrap border-b border-sv-regua px-2 py-1.5 font-semibold max-md:border-0 ${check.ok ? '' : 'text-sv-vermelho'}`}>
                      {check.ok ? 'Operacional' : 'Atenção'}
                    </td>
                    <td className="border-b border-sv-regua px-2 py-1.5 text-[13.5px] text-sv-tinta-2 max-md:col-span-2 max-md:border-0 max-md:pt-0">
                      {check.detail}
                      {check.meta && Object.keys(check.meta).length > 0 && (
                        <span className="block text-[12.5px] [overflow-wrap:anywhere]">
                          {Object.entries(check.meta)
                            .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
                            .join(' · ')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {legado && (
          <div className="grid gap-1.5">
            <h3 className="text-[14px] font-semibold">Dados antigos</h3>
            <dl className="m-0 grid max-w-[1100px] grid-cols-[minmax(0,260px)_minmax(0,1fr)] border-t border-sv-regua text-[13.5px] max-md:grid-cols-1">
              {[
                ['Usuários com papel antigo', legado.summary.legacyUsers, legado.samples.legacyUsers.map(u => `${u.email} (${u.role})`).join(', ')],
                ['OS sem região/sede do catálogo', legado.summary.ticketsMissingCatalog, legado.samples.ticketsMissingCatalog.map(t => t.id).join(', ')],
                ['Notificações com equipe antiga', legado.summary.notificationsLegacy, legado.samples.notificationsLegacy.map(n => n.id).join(', ')],
              ].map(([rotulo, n, amostra]) => (
                <div key={rotulo as string} className="contents">
                  <dt className="border-b border-sv-regua py-1.5 pr-3 font-semibold max-md:border-0 max-md:pb-0">
                    <span className="tabular-nums">{n as number}</span> · {String(rotulo).toLowerCase()}
                  </dt>
                  <dd className="m-0 border-b border-sv-regua py-1.5 text-sv-tinta-2 [overflow-wrap:anywhere]">{(amostra as string) || 'Nenhum.'}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>

      <SaudeDoEmail />

      <section aria-labelledby={`${id}-san`} className={bloco}>
        <div>
          <h2 id={`${id}-san`} className={tituloDeBloco}>
            Saneamento
          </h2>
          <p className="mt-1.5 text-[13.5px] text-sv-tinta-2">Ações técnicas sobre dados antigos. Os ensaios só leem; nada é gravado.</p>
        </div>

        <div className="grid gap-2">
          <h3 className="text-[14px] font-semibold">Backfill e histórico das OS</h3>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={acaoPrincipal} disabled={algumIndo} onClick={() => void rodarBackfill()}>
              {backfill.indo ? carregando16 : <FerramentaIcon size={16} />}
              Executar backfill
            </button>
            <button
              type="button"
              className={acao}
              disabled={algumIndo}
              title="Ensaio: mostra o que seria migrado, sem escrever nada"
              onClick={() => void rodarHistorico(true)}
            >
              {historico.indo ? carregando16 : <BancoDadosIcon size={16} />}
              {h?.dryRun && h?.nextCursor ? 'Próximo lote do ensaio' : h?.dryRun ? 'Refazer ensaio' : 'Simular histórico (ensaio)'}
            </button>
            <button type="button" className={acao} disabled={algumIndo} onClick={() => void rodarHistorico(false)}>
              {historico.indo ? carregando16 : <BancoDadosIcon size={16} />}
              {h?.nextCursor && !h?.dryRun ? 'Próximo lote do histórico' : 'Copiar histórico das OS'}
            </button>
          </div>
          <div aria-live="polite" className="grid gap-2">
            {backfill.erro && <Recado tom="erro">{backfill.erro}</Recado>}
            {historico.erro && <Recado tom="erro">{historico.erro}</Recado>}
            {backfill.resultado && (
              <Recado tom="ok">
                <b>Backfill executado.</b>{' '}
                <span className="tabular-nums">
                  Usuários: {backfill.resultado.updatedUsers} · OS: {backfill.resultado.updatedTickets} · notificações:{' '}
                  {backfill.resultado.updatedNotifications} · prioridades antigas: {backfill.resultado.updatedSla}
                </span>
              </Recado>
            )}
            {h && (
              <Recado tom={h.dryRun ? 'aviso' : 'ok'}>
                <b>{h.dryRun ? 'Ensaio (nada foi gravado).' : 'Lote de histórico copiado.'}</b>{' '}
                <span className="tabular-nums">
                  OS verificadas: {h.scannedTickets} · já migradas: {h.alreadyMigrated ?? 0} · a migrar: {h.pendingTickets ?? 0} · entradas:{' '}
                  {h.dryRun ? h.entriesToCopy ?? 0 : h.copiedEntries}
                  {h.nextCursor ? ' · há mais lotes.' : ' · fim da varredura.'}
                </span>
                {(h.entriesWithoutId ?? 0) > 0 && (
                  <span className="block">
                    Entradas antigas sem id: {h.entriesWithoutId}. Recebem id determinístico pelo conteúdo (são preservadas).
                  </span>
                )}
              </Recado>
            )}
          </div>
        </div>

        <div className="grid gap-2 border-t border-sv-regua pt-3">
          <h3 className="flex items-center gap-2 text-[14px] font-semibold">
            <EscudoOkIcon size={16} />
            Segurança dos anexos antigos
          </h3>
          <p className="text-[13px] text-sv-tinta-2">
            Remove URLs permanentes quando já existe um caminho protegido e revoga tokens do Firebase Storage. Aplicar só depois de ensaiar
            todos os lotes.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={acao} disabled={anexosIndo} onClick={() => void rodarAnexos(true)}>
              {anexosIndo ? carregando16 : <EscudoOkIcon size={16} />}
              {ensaio?.nextCursor ? 'Próximo lote do ensaio' : ensaio ? 'Refazer ensaio' : 'Simular anexos'}
            </button>
            <button
              type="button"
              className={acaoPrincipal}
              disabled={anexosIndo || !ensaio || Boolean(ensaio.nextCursor) || Boolean(aplicado && !aplicado.nextCursor)}
              title="Disponível somente depois de concluir o ensaio de todos os lotes"
              onClick={() => void rodarAnexos(false)}
            >
              {anexosIndo ? carregando16 : <FerramentaIcon size={16} />}
              {aplicado?.nextCursor ? 'Aplicar próximo lote' : 'Remover URLs e revogar tokens'}
            </button>
          </div>
          <div aria-live="polite" className="grid gap-2">
            {anexosErro && <Recado tom="erro">{anexosErro}</Recado>}
            {(ensaio || aplicado) && (
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-sv-tinta-2 tabular-nums">
                {ensaio && (
                  <>
                    <span>Ensaio: {ensaio.scannedTickets} OS verificadas</span>
                    <span>documentos afetados: {ensaio.changedDocuments}</span>
                    <span>URLs removíveis: {ensaio.removedUrlFields}</span>
                    <span>sem caminho seguro: {ensaio.unresolvedUrls}</span>
                    {ensaio.invalidStoragePaths > 0 && <span className="text-sv-vermelho">caminhos inválidos: {ensaio.invalidStoragePaths}</span>}
                  </>
                )}
                {aplicado && (
                  <>
                    <span>Atualizados: {aplicado.updatedDocuments}</span>
                    <span>tokens revogados: {aplicado.storage.revokedTokens}</span>
                    <span>objetos ausentes: {aplicado.storage.missingObjects}</span>
                    <span>falhas no Storage: {aplicado.storage.failedObjects}</span>
                  </>
                )}
              </p>
            )}
          </div>
          {/* Contador sozinho não permite agir: para sanear é preciso saber QUAIS anexos
              ficaram de fora. Eles seguem acessíveis pela URL antiga, de propósito. */}
          {naoMigram > 0 && (
            <details className="rounded-[3px] border-[1.5px] border-sv-tinta-3 px-3 text-[13px]">
              <summary className="flex min-h-9 cursor-pointer items-center font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sv-azul">
                <span className="tabular-nums">{naoMigram}</span>&nbsp;anexos NÃO serão migrados: pedem saneamento manual
              </summary>
              <div className="grid gap-3 pb-3">
                {ensaio?.unresolvedSamples?.length ? (
                  <div>
                    <div className="font-semibold">Sem caminho protegido</div>
                    <p className="mb-1 text-sv-tinta-2">Só existe a URL antiga: removê-la apagaria o único acesso ao arquivo.</p>
                    <ul className="list-disc pl-4 text-sv-tinta-2">
                      {ensaio.unresolvedSamples.map(item => (
                        <li key={`${item.location}-${item.kind}`}>
                          <code className="break-all">{item.location}</code> ({item.kind})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {ensaio?.invalidStoragePathSamples?.length ? (
                  <div>
                    <div className="font-semibold text-sv-vermelho">Caminho fora do escopo da OS</div>
                    <p className="mb-1 text-sv-tinta-2">
                      O caminho gravado não pertence à OS do anexo: a URL é preservada e o arquivo não passa pelo proxy.
                    </p>
                    <ul className="list-disc pl-4 text-sv-tinta-2">
                      {ensaio.invalidStoragePathSamples.map(item => (
                        <li key={`${item.ticketId}-${item.path}`}>
                          <b className="text-sv-tinta">{item.ticketId}</b>: <code className="break-all">{item.path}</code>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </details>
          )}
          {(ensaio?.signedUrls ?? 0) > 0 && (
            <p className="text-[13px] text-sv-tinta">
              Signed URLs encontradas: <span className="tabular-nums">{ensaio?.signedUrls}</span>. Elas saem dos documentos, mas a revogação
              externa exige rotação de chave ou migração do objeto.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
