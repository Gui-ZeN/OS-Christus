import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Boxes, CheckCircle, Database, Loader2, Mail, MapPinned, Plus, RefreshCw, ShieldCheck, Trash2, TriangleAlert, Users, Wrench } from 'lucide-react';
import {
  runAttachmentSecurityMigration,
  runFirestoreLegacyBackfill,
  runTicketHistoryBackfill,
  type AttachmentMigrationResult,
  type FirestoreBackfillResult,
  type TicketHistoryBackfillResult,
} from '../services/adminActionsApi';
import { EmptyState } from '../components/ui/EmptyState';
import { useApp } from '../context/AppContext';
import { isFirebaseAuthConfigured } from '../lib/firebaseClient';
import {
  fetchCatalog,
  deleteCatalogEntry,
  type CatalogRegion,
  type CatalogSite,
  saveCatalogEntry,
  type CatalogMacroService,
  type CatalogMaterial,
  type CatalogServiceItem,
} from '../services/catalogApi';
import { fetchFirestoreLegacyHealth, type FirestoreLegacyHealth } from '../services/firestoreLegacyHealthApi';
import { fetchIntegrationsHealth, type IntegrationCheck, type IntegrationsHealthResponse } from '../services/integrationsHealthApi';
import { fetchSettings, saveSettings, type EmailTemplateSettings } from '../services/settingsApi';
import { buildEmailPreviewHtml, getTemplateTriggerLabel, SAMPLE_EMAIL_VARIABLES } from '../utils/emailTemplatePreview';
import { EmailHealthView } from './EmailHealthView';
import { UsersView } from './UsersView';
import { ModalShell } from '../components/ui/ModalShell';
import {
  descricaoDoModal,
  rotuloDoBotaoSalvar,
  tituloDoModal,
  type EntidadeDeCatalogo,
} from './configuracoes/modalDeCatalogo';
import { DirectoryVendor, fetchDirectory, upsertVendor } from '../services/directoryApi';
import { mensagemDeErro } from '../utils/errorMessage';
type SettingsSection = 'access' | 'territory' | 'catalog' | 'templates' | 'priorities' | 'integrations';

// O Gestor vê o catálogo técnico e, desde 04/12/2026, o território (cria sede e região;
// editar e excluir seguem só do Admin — o servidor recusa).
const SECOES_DO_GESTOR: SettingsSection[] = ['catalog', 'territory'];

const DEFAULT_TEMPLATE: EmailTemplateSettings = {
  trigger: 'EMAIL-NOVA-OS',
  subject: '{{ticket.id}} - {{ticket.subject}}',
  body: `Olá {{requester.name}},

Recebemos sua solicitação e ela já entrou na fila de triagem.

Sede: {{ticket.sede}}`,
  recipients: '',
};

const DEFAULT_EMAIL_TEMPLATES: EmailTemplateSettings[] = [
  DEFAULT_TEMPLATE,
  {
    trigger: 'EMAIL-TRIAGEM-EM-ANDAMENTO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação está em triagem com a equipe de manutenção.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-PARECER-TECNICO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

O parecer técnico foi concluído e a solicitação seguiu para definição da solução.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-AGUARDANDO-ORCAMENTO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação entrou na etapa de orçamento e comparação com fornecedores.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-EM-APROVACAO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação avançou para a etapa de aprovação.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-DIRETORIA-SOLUCAO',
    subject: '{{ticket.id}} - Avaliação da Diretoria',
    body: `A OS {{ticket.id}} entrou na etapa de solução e requer acompanhamento.

Status atual: {{ticket.status}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-DIRETORIA-APROVACAO',
    subject: '{{ticket.id}} - Aprovação da Diretoria',
    body: `A OS {{ticket.id}} está em aprovação e aguarda decisão.

Status atual: {{ticket.status}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-ACOES-PRELIMINARES',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua solicitação entrou em ações preliminares.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-EXECUCAO-INICIADA',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A execução do serviço foi iniciada.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-VALIDACAO-SOLICITANTE',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A execução foi concluída e agora depende da sua validação para seguir com o encerramento.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-AGUARDANDO-PAGAMENTO',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

Sua validação foi registrada. A OS seguiu para pagamento e encerramento.`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-FINANCEIRO-PAGAMENTO',
    subject: '{{ticket.id}} - Pagamento pendente',
    body: `A OS {{ticket.id}} entrou em etapa de pagamento e precisa de tratativa.

Status atual: {{ticket.status}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-OS-ENCERRADA',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A {{ticket.id}} foi encerrada com sucesso.

Garantia: {{guarantee.summary}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-OS-CANCELADA',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

A {{ticket.id}} foi cancelada.

Motivo:
{{message.body}}`,
    recipients: '',
  },
  {
    trigger: 'EMAIL-NOVA-MENSAGEM',
    subject: '{{ticket.id}} - {{ticket.subject}}',
    body: `Olá {{requester.name}},

{{message.sender}} enviou uma nova mensagem.

{{message.body}}`,
    recipients: '',
  },
];
const PRIORITY_MARKERS = ['Urgente', 'Alta', 'Trivial'] as const;

// Acumula os lotes do backfill de histórico (mesmo princípio do de anexos): sem isto
// a tela mostra só o lote atual e não dá para saber quanto falta no total.
function mergeHistoryBackfillResults(
  current: TicketHistoryBackfillResult | null,
  next: TicketHistoryBackfillResult
): TicketHistoryBackfillResult {
  if (!current || current.nextCursor === null) return next;
  const soma = (a: number | undefined, b: number | undefined) => (a ?? 0) + (b ?? 0);
  return {
    ...next,
    scannedTickets: soma(current.scannedTickets, next.scannedTickets),
    ticketsWithHistory: soma(current.ticketsWithHistory, next.ticketsWithHistory),
    alreadyMigrated: soma(current.alreadyMigrated, next.alreadyMigrated),
    pendingTickets: soma(current.pendingTickets, next.pendingTickets),
    entriesToCopy: soma(current.entriesToCopy, next.entriesToCopy),
    copiedEntries: soma(current.copiedEntries, next.copiedEntries),
    entriesWithoutId: soma(current.entriesWithoutId, next.entriesWithoutId),
    // Maior histórico é um máximo, não uma soma.
    largestHistory: Math.max(current.largestHistory ?? 0, next.largestHistory ?? 0),
    sample: [...(current.sample ?? []), ...(next.sample ?? [])].slice(0, 10),
  };
}

function mergeAttachmentMigrationResults(
  current: AttachmentMigrationResult | null,
  next: AttachmentMigrationResult
): AttachmentMigrationResult {
  if (!current || current.nextCursor === null) return next;
  return {
    ...next,
    scannedTickets: current.scannedTickets + next.scannedTickets,
    scannedDocuments: current.scannedDocuments + next.scannedDocuments,
    changedDocuments: current.changedDocuments + next.changedDocuments,
    updatedDocuments: current.updatedDocuments + next.updatedDocuments,
    storagePaths: current.storagePaths + next.storagePaths,
    invalidStoragePaths: current.invalidStoragePaths + next.invalidStoragePaths,
    invalidStoragePathSamples: [
      ...current.invalidStoragePathSamples,
      ...next.invalidStoragePathSamples,
    ].slice(0, 20),
    removedUrlFields: current.removedUrlFields + next.removedUrlFields,
    firebaseTokenUrls: current.firebaseTokenUrls + next.firebaseTokenUrls,
    signedUrls: current.signedUrls + next.signedUrls,
    otherLegacyUrls: current.otherLegacyUrls + next.otherLegacyUrls,
    unresolvedUrls: current.unresolvedUrls + next.unresolvedUrls,
    unresolvedSamples: [
      ...current.unresolvedSamples,
      ...next.unresolvedSamples,
    ].slice(0, 20),
    storage: {
      inspectedObjects: current.storage.inspectedObjects + next.storage.inspectedObjects,
      tokenizedObjects: current.storage.tokenizedObjects + next.storage.tokenizedObjects,
      revokedTokens: current.storage.revokedTokens + next.storage.revokedTokens,
      missingObjects: current.storage.missingObjects + next.storage.missingObjects,
      failedObjects: current.storage.failedObjects + next.storage.failedObjects,
      failures: [...current.storage.failures, ...next.storage.failures].slice(0, 20),
    },
  };
}

const SECTION_META: Record<
  SettingsSection,
  {
    eyebrow: string;
    title: string;
    description: string;
    navLabel: string;
    accent: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }
> = {
  access: {
    eyebrow: 'Governança',
    title: 'Acessos e perfis',
    description: 'Defina quem entra no sistema, qual papel assume e qual alcance operacional consegue visualizar.',
    navLabel: 'Acessos',
    accent: 'from-amber-100 via-white to-stone-100',
    icon: Users,
  },
  territory: {
    eyebrow: 'Estrutura',
    title: 'Território operacional',
    description: 'Organize regiões e sedes que alimentam usuários, OS, filtros e painéis executivos.',
    navLabel: 'Território',
    accent: 'from-sky-100 via-white to-cyan-50',
    icon: MapPinned,
  },
  catalog: {
    eyebrow: 'Base operacional',
    title: 'Catálogo técnico',
    description: 'Mantenha serviços, materiais, terceiros e tags usados na classificação, orçamento e execução.',
    navLabel: 'Catálogo Técnico',
    accent: 'from-orange-100 via-white to-amber-50',
    icon: Boxes,
  },
  templates: {
    eyebrow: 'Comunicação',
    title: 'Comunicação por e-mail',
    description: 'Padronize mensagens e decida quem recebe cada fluxo do solicitante, diretoria e financeiro.',
    navLabel: 'Comunicação',
    accent: 'from-rose-100 via-white to-orange-50',
    icon: Mail,
  },
  priorities: {
    eyebrow: 'Regras',
    title: 'Marcadores de prioridade',
    description: 'As prioridades funcionam somente como marcação operacional, sem prazo fixo.',
    navLabel: 'Prioridades',
    accent: 'from-violet-100 via-white to-fuchsia-50',
    icon: ShieldCheck,
  },
  integrations: {
    eyebrow: 'Observabilidade',
    title: 'Integrações e saneamento',
    description: 'Acompanhe saúde do ambiente, compatibilidade de dados e ações técnicas de correção.',
    navLabel: 'Integrações',
    accent: 'from-stone-200 via-white to-slate-100',
    icon: Database,
  },
};

function IntegrationStatusCard({
  title,
  check,
}: {
  title: string;
  check: IntegrationCheck | { ok: boolean; detail: string; meta: Record<string, unknown> | null };
}) {
  return (
    <div className="border border-roman-border rounded-sm p-4 bg-roman-bg">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div className="text-[11px] font-serif uppercase tracking-widest text-roman-text-sub">{title}</div>
          <div className="text-base font-serif text-roman-text-main mt-1">{check.ok ? 'Operacional' : 'Atenção'}</div>
        </div>
        <div className={`shrink-0 ${check.ok ? 'text-roman-success' : 'text-roman-primary'}`}>
          {check.ok ? <ShieldCheck size={16} /> : <TriangleAlert size={16} />}
        </div>
      </div>
      <p className="text-sm text-roman-text-sub">{check.detail}</p>
      {check.meta && Object.keys(check.meta).length > 0 && (
        <div className="mt-3 pt-3 border-t border-roman-border space-y-1">
          {Object.entries(check.meta).map(([key, value]) => (
            <div key={key} className="text-xs text-roman-text-sub flex items-start justify-between gap-3">
              <span className="font-medium text-roman-text-main">{key}</span>
              <span className="text-right break-all">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FeedbackBanner({
  tone,
  children,
}: {
  tone: 'success' | 'error' | 'info';
  children: React.ReactNode;
}) {
  const palette =
    tone === 'success'
      ? 'border-roman-success/35 bg-roman-success/12 text-roman-success'
      : tone === 'error'
        ? 'border-roman-danger/35 bg-roman-danger/12 text-roman-danger'
        : 'border-roman-border bg-roman-bg text-roman-text-sub';

  const Icon = tone === 'success' ? CheckCircle : tone === 'error' ? AlertCircle : Database;

  return (
    <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${palette}`}>
      <Icon size={16} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function SettingsView() {
  const { currentUser } = useApp();
  const isGestor = currentUser?.role === 'Gestor';
  const canAccess = currentUser?.role === 'Admin' || isGestor;
  const canEditSettings = canAccess;
  const [section, setSection] = useState<SettingsSection>(isGestor ? 'catalog' : 'access');
  const [loading, setLoading] = useState(true);
  const [templateSaved, setTemplateSaved] = useState(false);
  const [templateSaving, setTemplateSaving] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [integrationsLoading, setIntegrationsLoading] = useState(false);
  const [integrationsError, setIntegrationsError] = useState<string | null>(null);
  const [backfillLoading, setBackfillLoading] = useState(false);
  const [backfillError, setBackfillError] = useState<string | null>(null);
  const [backfillResult, setBackfillResult] = useState<FirestoreBackfillResult | null>(null);
  const [historyBackfillLoading, setHistoryBackfillLoading] = useState(false);
  const [historyBackfillError, setHistoryBackfillError] = useState<string | null>(null);
  const [historyBackfillResult, setHistoryBackfillResult] = useState<TicketHistoryBackfillResult | null>(null);
  const [attachmentMigrationLoading, setAttachmentMigrationLoading] = useState(false);
  const [attachmentMigrationError, setAttachmentMigrationError] = useState<string | null>(null);
  const [attachmentDryRunResult, setAttachmentDryRunResult] = useState<AttachmentMigrationResult | null>(null);
  const [attachmentApplyResult, setAttachmentApplyResult] = useState<AttachmentMigrationResult | null>(null);
  const [legacyHealth, setLegacyHealth] = useState<FirestoreLegacyHealth | null>(null);
  const [integrationsHealth, setIntegrationsHealth] = useState<IntegrationsHealthResponse | null>(null);
  const [template, setTemplate] = useState<EmailTemplateSettings>(DEFAULT_TEMPLATE);
  const [emailTemplatesCatalog, setEmailTemplatesCatalog] = useState<EmailTemplateSettings[]>(DEFAULT_EMAIL_TEMPLATES);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogSaved, setCatalogSaved] = useState<string | null>(null);
  const [catalogDeleting, setCatalogDeleting] = useState(false);
  const [catalogSavingEntity, setCatalogSavingEntity] = useState<null | 'regions' | 'sites' | 'macroServices' | 'serviceCatalog' | 'materials'>(null);
  const [regions, setRegions] = useState<CatalogRegion[]>([]);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const [macroServices, setMacroServices] = useState<CatalogMacroService[]>([]);
  const [serviceCatalog, setServiceCatalog] = useState<CatalogServiceItem[]>([]);
  const [materials, setMaterials] = useState<CatalogMaterial[]>([]);
  const [directoryVendors, setDirectoryVendors] = useState<DirectoryVendor[]>([]);
  const [vendorsLoading, setVendorsLoading] = useState(false);
  const [vendorSaving, setVendorSaving] = useState(false);
  const [catalogSubSection, setCatalogSubSection] = useState<'catalog' | 'third-parties' | 'tags' | 'authorizers'>('catalog');
  const [authorizerEmails, setAuthorizerEmails] = useState<string[]>([]);
  const [authorizerDraft, setAuthorizerDraft] = useState('');
  const [authorizerError, setAuthorizerError] = useState<string | null>(null);
  const [vendorDraft, setVendorDraft] = useState({ id: '', name: '', email: '', contact: '', tags: [] as string[] });
  const [thirdPartyTags, setThirdPartyTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [regionDraft, setRegionDraft] = useState({ id: '', code: '', name: '', group: 'operacao' });
  // `aliases` é editado como texto separado por vírgula; vira array no save.
  const [siteDraft, setSiteDraft] = useState({ id: '', code: '', name: '', regionId: '', aliases: '' });
  const [macroDraft, setMacroDraft] = useState({ id: '', code: '', name: '' });
  const [serviceDraft, setServiceDraft] = useState({ id: '', code: '', name: '', macroServiceId: '', suggestedMaterialIds: [] as string[] });
  const [materialDraft, setMaterialDraft] = useState({ id: '', code: '', name: '', unit: '' });
  /**
   * Qual entidade o modal está editando, e o nome do item carregado ('' = item novo).
   * O nome fica aqui, e não é lido do rascunho, porque o rascunho MUDA enquanto a
   * pessoa digita — o título viraria um espelho do campo em vez de dizer em que item
   * ela entrou.
   */
  const [catalogModal, setCatalogModal] = useState<null | { entity: EntidadeDeCatalogo; editando: string }>(null);
  const [pendingCatalogDelete, setPendingCatalogDelete] = useState<{
    entity: 'regions' | 'sites' | 'macroServices' | 'serviceCatalog' | 'materials';
    id: string;
    label: string;
  } | null>(null);

  useEffect(() => {
    if (isGestor && !SECOES_DO_GESTOR.includes(section)) {
      setSection('catalog');
    }
  }, [isGestor, section]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const remote = await fetchSettings();
        if (cancelled) return;
        const remoteTemplates = remote.emailTemplates?.length ? remote.emailTemplates : DEFAULT_EMAIL_TEMPLATES;
        setEmailTemplatesCatalog(remoteTemplates);
        setTemplate(remote.emailTemplate || remoteTemplates[0] || DEFAULT_TEMPLATE);
        setThirdPartyTags(
          Array.isArray(remote.thirdPartyTags?.tags)
            ? remote.thirdPartyTags!.tags.map(tag => String(tag || '').trim()).filter(Boolean)
            : []
        );
        setAuthorizerEmails(
          Array.isArray(remote.authorizers?.emails)
            ? remote.authorizers!.emails.map(item => String(item || '').trim()).filter(Boolean)
            : []
        );
      } catch {
        if (cancelled) return;
        setEmailTemplatesCatalog(DEFAULT_EMAIL_TEMPLATES);
        setTemplate(DEFAULT_EMAIL_TEMPLATES[0] || DEFAULT_TEMPLATE);
        setThirdPartyTags([]);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const loadIntegrations = async () => {
    setIntegrationsLoading(true);
    setIntegrationsError(null);

    try {
      const [legacy, integrations] = await Promise.all([fetchFirestoreLegacyHealth(), fetchIntegrationsHealth()]);
      setLegacyHealth(legacy);
      setIntegrationsHealth(integrations);
    } catch (error) {
      setIntegrationsError(mensagemDeErro(error, 'Falha ao carregar integrações.'));
    } finally {
      setIntegrationsLoading(false);
    }
  };

  const loadCatalog = async () => {
    setCatalogLoading(true);
    setCatalogError(null);

    try {
      // A tela do catálogo é a única que precisa enxergar o desativado — sem isso,
      // desativar seria caminho de mão única: o item sumiria daqui também, e não
      // haveria de onde reativá-lo.
      const catalog = await fetchCatalog({ incluirInativos: true });
      setRegions(catalog.regions);
      setSites(catalog.sites);
      setMacroServices(catalog.macroServices);
      setServiceCatalog(catalog.serviceCatalog);
      setMaterials(catalog.materials);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao carregar catalogo.'));
    } finally {
      setCatalogLoading(false);
    }
  };

  const loadVendors = async () => {
    setVendorsLoading(true);
    try {
      const directory = await fetchDirectory();
      const ordered = [...(directory.vendors || [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      setDirectoryVendors(ordered);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao carregar terceiros.'));
    } finally {
      setVendorsLoading(false);
    }
  };

  useEffect(() => {
    if (section !== 'integrations') return;
    void loadIntegrations();
  }, [section]);

  useEffect(() => {
    if (!['territory', 'catalog'].includes(section)) return;
    if (section === 'catalog') {
      setCatalogSubSection('catalog');
    }
    void loadCatalog();
    if (section === 'catalog') {
      void loadVendors();
    }
  }, [section]);

  const handleSaveTemplate = async () => {
    if (!canEditSettings) return;
    setTemplateSaving(true);
    setTemplateError(null);
    try {
      await saveSettings('emailTemplates', template);
      setEmailTemplatesCatalog(current =>
        [...current.filter(item => item.trigger !== template.trigger), template].sort((a, b) =>
          a.trigger.localeCompare(b.trigger, 'pt-BR')
        )
      );
      // Só confirma "salvo" se a API confirmou — antes mostrava sucesso mesmo
      // quando saveSettings falhava (perda silenciosa de dados).
      setTemplateSaved(true);
      setTimeout(() => setTemplateSaved(false), 3000);
    } catch (error) {
      setTemplateError(mensagemDeErro(error, 'Falha ao salvar o template. Tente novamente.'));
    } finally {
      setTemplateSaving(false);
    }
  };

  const handleRunBackfill = async () => {
    setBackfillLoading(true);
    setBackfillError(null);

    try {
      const result = await runFirestoreLegacyBackfill();
      setBackfillResult(result.result);
      await loadIntegrations();
    } catch (error) {
      setBackfillError(mensagemDeErro(error, 'Falha ao executar backfill.'));
    } finally {
      setBackfillLoading(false);
    }
  };

  const handleRunHistoryBackfill = async (options?: { dryRun?: boolean }) => {
    setHistoryBackfillLoading(true);
    setHistoryBackfillError(null);
    try {
      // Cada modo tem seu próprio cursor: o ensaio avança pelos lotes sem consumir o
      // progresso da execução real, e vice-versa. Ao alternar de modo, recomeça do
      // início. (Antes o ensaio forçava cursor null e ficava preso no 1º lote.)
      const dryRun = Boolean(options?.dryRun);
      const sameMode = Boolean(historyBackfillResult) && Boolean(historyBackfillResult?.dryRun) === dryRun;
      const cursor = sameMode ? historyBackfillResult?.nextCursor ?? null : null;
      const response = await runTicketHistoryBackfill(cursor, { dryRun });
      setHistoryBackfillResult(
        sameMode ? mergeHistoryBackfillResults(historyBackfillResult, response.result) : response.result
      );
    } catch (error) {
      setHistoryBackfillError(mensagemDeErro(error, 'Falha ao copiar o histórico das OS.'));
    } finally {
      setHistoryBackfillLoading(false);
    }
  };

  const handleRunAttachmentMigration = async (dryRun: boolean) => {
    setAttachmentMigrationLoading(true);
    setAttachmentMigrationError(null);
    try {
      const previous = dryRun ? attachmentDryRunResult : attachmentApplyResult;
      const response = await runAttachmentSecurityMigration(previous?.nextCursor, { dryRun });
      const combined = mergeAttachmentMigrationResults(previous, response.result);
      if (dryRun) {
        if (previous?.nextCursor === null) setAttachmentApplyResult(null);
        setAttachmentDryRunResult(combined);
      } else {
        setAttachmentApplyResult(combined);
      }
    } catch (error) {
      setAttachmentMigrationError(
        mensagemDeErro(error, 'Falha ao migrar anexos legados.')
      );
    } finally {
      setAttachmentMigrationLoading(false);
    }
  };

  const VAZIO = {
    macroServices: { id: '', code: '', name: '' },
    serviceCatalog: { id: '', code: '', name: '', macroServiceId: '', suggestedMaterialIds: [] as string[] },
    materials: { id: '', code: '', name: '', unit: '' },
  };

  /**
   * ⚠️ LIMPA O RASCUNHO ANTES DE ABRIR. Sem isto, "Novo" herdaria o `id` de uma edição
   * anterior e o que parece criação viraria sobrescrita — que é literalmente o defeito
   * que este modal existe para impedir.
   */
  const abrirNovoItem = (entity: EntidadeDeCatalogo) => {
    setCatalogError(null);
    if (entity === 'macroServices') setMacroDraft(VAZIO.macroServices);
    if (entity === 'serviceCatalog') setServiceDraft(VAZIO.serviceCatalog);
    if (entity === 'materials') setMaterialDraft(VAZIO.materials);
    setCatalogModal({ entity, editando: '' });
  };

  const nomeDoRascunho = (entity: EntidadeDeCatalogo) =>
    entity === 'macroServices' ? macroDraft.name : entity === 'serviceCatalog' ? serviceDraft.name : materialDraft.name;

  const codigoDoRascunho = (entity: EntidadeDeCatalogo) =>
    entity === 'macroServices' ? macroDraft.code : entity === 'serviceCatalog' ? serviceDraft.code : materialDraft.code;

  const fecharModalDeCatalogo = () => {
    setCatalogModal(null);
    setMacroDraft(VAZIO.macroServices);
    setServiceDraft(VAZIO.serviceCatalog);
    setMaterialDraft(VAZIO.materials);
  };

  const handleSaveMacroService = async () => {
    setCatalogSavingEntity('macroServices');
    try {
      const catalog = await saveCatalogEntry('macroServices', macroDraft);
      setRegions(catalog.regions);
      setSites(catalog.sites);
      setMacroServices(catalog.macroServices);
      setServiceCatalog(catalog.serviceCatalog);
      setMaterials(catalog.materials);
      setMacroDraft(VAZIO.macroServices);
      setCatalogModal(null);
      setCatalogSaved('Macroserviço salvo.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao salvar macroserviço.'));
    } finally {
      setCatalogSavingEntity(null);
    }
  };

  const handleSaveService = async () => {
    setCatalogSavingEntity('serviceCatalog');
    try {
      const catalog = await saveCatalogEntry('serviceCatalog', serviceDraft);
      setRegions(catalog.regions);
      setSites(catalog.sites);
      setMacroServices(catalog.macroServices);
      setServiceCatalog(catalog.serviceCatalog);
      setMaterials(catalog.materials);
      setServiceDraft(VAZIO.serviceCatalog);
      setCatalogModal(null);
      setCatalogSaved('Serviço salvo.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao salvar serviço.'));
    } finally {
      setCatalogSavingEntity(null);
    }
  };

  const handleSaveMaterial = async () => {
    setCatalogSavingEntity('materials');
    try {
      const catalog = await saveCatalogEntry('materials', materialDraft);
      setRegions(catalog.regions);
      setSites(catalog.sites);
      setMacroServices(catalog.macroServices);
      setServiceCatalog(catalog.serviceCatalog);
      setMaterials(catalog.materials);
      setMaterialDraft(VAZIO.materials);
      setCatalogModal(null);
      setCatalogSaved('Material salvo.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao salvar material.'));
    } finally {
      setCatalogSavingEntity(null);
    }
  };

  const handleSaveRegion = async () => {
    setCatalogSavingEntity('regions');
    try {
      const catalog = await saveCatalogEntry('regions', regionDraft);
      setRegions(catalog.regions);
      setSites(catalog.sites);
      setMacroServices(catalog.macroServices);
      setServiceCatalog(catalog.serviceCatalog);
      setMaterials(catalog.materials);
      setRegionDraft({ id: '', code: '', name: '', group: 'operacao' });
      setCatalogSaved('Região salva.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao salvar região.'));
    } finally {
      setCatalogSavingEntity(null);
    }
  };

  const handleSaveSite = async () => {
    setCatalogSavingEntity('sites');
    try {
      const aliases = siteDraft.aliases.split(',').map(value => value.trim()).filter(Boolean);
      const catalog = await saveCatalogEntry('sites', { ...siteDraft, aliases });
      setRegions(catalog.regions);
      setSites(catalog.sites);
      setMacroServices(catalog.macroServices);
      setServiceCatalog(catalog.serviceCatalog);
      setMaterials(catalog.materials);
      setSiteDraft({ id: '', code: '', name: '', regionId: '', aliases: '' });
      setCatalogSaved('Sede salva.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao salvar sede.'));
    } finally {
      setCatalogSavingEntity(null);
    }
  };

  /**
   * DESATIVAR É A LIMPEZA POSSÍVEL — excluir, na maioria dos casos, não é.
   *
   * ⚠️ Medido em produção em 11/09/2026: **16 dos 20 macroserviços e 23 dos 27
   * serviços não podem ser excluídos**, porque estão vinculados a OS ou têm filhos —
   * e vínculo com OS é permanente, já que a classificação fica na OS para sempre.
   * Dos 12 materiais, nenhum. Quem quer reorganizar as categorias não tem como, e
   * era isso que a tela dizia com "Falha ao excluir item do catálogo".
   *
   * Desativado some dos seletores (o catálogo filtra por `active`) e as OS antigas
   * continuam legíveis — elas guardam o NOME junto com o id. O resgate de quem já
   * usa o item está em `inbox/classificacao.ts`.
   *
   * ⚠️ RECARREGA EM VEZ DE USAR A RESPOSTA. O POST devolve o catálogo ATIVO — é o que
   * a Inbox consome quando cria macroserviço na hora. Usar essa resposta aqui faria
   * o item recém-desativado sumir da própria tela que acabou de desativá-lo.
   */
  const handleToggleCatalogActive = async (
    entity: 'macroServices' | 'serviceCatalog' | 'materials',
    item: { id: string; name: string; code?: string; active?: boolean; macroServiceId?: string; suggestedMaterialIds?: string[]; unit?: string | null }
  ) => {
    const ativando = item.active === false;
    setCatalogSavingEntity(entity);
    setCatalogError(null);
    try {
      await saveCatalogEntry(entity, { ...item, active: ativando });
      await loadCatalog();
      setCatalogSaved(ativando ? 'Item reativado.' : 'Item desativado — sai dos seletores e as OS antigas continuam legíveis.');
      setTimeout(() => setCatalogSaved(null), 4000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, ativando ? 'Falha ao reativar o item.' : 'Falha ao desativar o item.'));
    } finally {
      setCatalogSavingEntity(null);
    }
  };

  const handleDeleteCatalogItem = async (
    entity: 'regions' | 'sites' | 'macroServices' | 'serviceCatalog' | 'materials',
    id: string,
    _label: string
  ) => {
    setCatalogDeleting(true);
    try {
      const catalog = await deleteCatalogEntry(entity, id);
      setRegions(catalog.regions);
      setSites(catalog.sites);
      setMacroServices(catalog.macroServices);
      setServiceCatalog(catalog.serviceCatalog);
      setMaterials(catalog.materials);
      if (entity === 'regions' && regionDraft.id === id) {
        setRegionDraft({ id: '', code: '', name: '', group: 'operacao' });
      }
      if (entity === 'sites' && siteDraft.id === id) {
        setSiteDraft({ id: '', code: '', name: '', regionId: '', aliases: '' });
      }
      if (entity === 'macroServices' && macroDraft.id === id) {
        setMacroDraft({ id: '', code: '', name: '' });
      }
      if (entity === 'serviceCatalog' && serviceDraft.id === id) {
        setServiceDraft({ id: '', code: '', name: '', macroServiceId: '', suggestedMaterialIds: [] });
      }
      if (entity === 'materials' && materialDraft.id === id) {
        setMaterialDraft({ id: '', code: '', name: '', unit: '' });
      }
      const deletedLabelByEntity: Record<typeof entity, string> = {
        regions: 'Região excluída.',
        sites: 'Sede excluída.',
        macroServices: 'Macroserviço excluído.',
        serviceCatalog: 'Serviço excluído.',
        materials: 'Material excluído.',
      };
      setCatalogSaved(deletedLabelByEntity[entity]);
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao excluir item do catálogo.'));
    } finally {
      setCatalogDeleting(false);
      setPendingCatalogDelete(null);
    }
  };

  const handleSaveVendor = async () => {
    const name = vendorDraft.name.trim();
    if (!name) {
      setCatalogError('Informe o nome do terceiro.');
      return;
    }

    const allowedTags = new Set(thirdPartyTags.map(tag => tag.toLowerCase()));
    const tags = vendorDraft.tags
      .map(tag => tag.trim())
      .filter(Boolean)
      .filter((tag, index, self) => self.findIndex(item => item.toLowerCase() === tag.toLowerCase()) === index)
      .filter(tag => allowedTags.has(tag.toLowerCase()));

    setVendorSaving(true);
    setCatalogError(null);
    try {
      await upsertVendor({
        id: vendorDraft.id || undefined,
        name,
        email: vendorDraft.email.trim() || undefined,
        contact: vendorDraft.contact.trim() || undefined,
        tags,
        active: true,
      });
      await loadVendors();
      setVendorDraft({ id: '', name: '', email: '', contact: '', tags: [] });
      setCatalogSaved('Terceiro salvo.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao salvar terceiro.'));
    } finally {
      setVendorSaving(false);
    }
  };

  const persistThirdPartyTags = async (nextTags: string[]) => {
    const sanitized = Array.from(new Set(nextTags.map(tag => String(tag || '').trim()).filter(Boolean)));
    setThirdPartyTags(sanitized);
    try {
      await saveSettings('thirdPartyTags', { tags: sanitized });
    } catch {
      // Mantém estado local em caso de falha temporária.
    }
  };

  const persistAuthorizers = async (lista: string[]) => {
    const limpa = Array.from(new Set(lista.map(item => item.trim().toLowerCase()).filter(Boolean)));
    setAuthorizerEmails(limpa);
    await saveSettings('authorizers', { emails: limpa });
  };

  const handleAddAuthorizer = async () => {
    const candidato = authorizerDraft.trim().toLowerCase();
    if (!candidato) return;
    // Valida ANTES de salvar: endereço torto vira autorizador que nunca casa com
    // remetente nenhum, e o recurso pareceria simplesmente não funcionar.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(candidato)) {
      setAuthorizerError('Endereço inválido.');
      return;
    }
    if (authorizerEmails.includes(candidato)) {
      setAuthorizerError('Esse endereço já está na lista.');
      return;
    }
    setAuthorizerError(null);
    try {
      await persistAuthorizers([...authorizerEmails, candidato]);
      setAuthorizerDraft('');
      setCatalogSaved('Autorizador salvo.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch {
      setAuthorizerError('Não foi possível salvar.');
    }
  };

  const handleRemoveAuthorizer = async (email: string) => {
    setAuthorizerError(null);
    try {
      await persistAuthorizers(authorizerEmails.filter(item => item !== email));
    } catch {
      setAuthorizerError('Não foi possível remover.');
    }
  };

  const handleAddSharedTag = async () => {
    const normalized = tagDraft.trim();
    if (!normalized) return;
    await persistThirdPartyTags([...thirdPartyTags, normalized]);
    setTagDraft('');
    setCatalogSaved('Tag de terceiro salva.');
    setTimeout(() => setCatalogSaved(null), 3000);
  };

  const handleRemoveSharedTag = async (tag: string) => {
    const normalized = String(tag || '').trim().toLowerCase();
    setCatalogError(null);
    try {
      await persistThirdPartyTags(thirdPartyTags.filter(item => item.toLowerCase() !== normalized));
      const impactedVendors = directoryVendors.filter(vendor => (vendor.tags || []).some(item => item.toLowerCase() === normalized));
      if (impactedVendors.length > 0) {
        await Promise.all(
          impactedVendors.map(vendor =>
            upsertVendor({
              id: vendor.id,
              name: vendor.name,
              email: vendor.email || undefined,
              contact: vendor.contact || undefined,
              tags: (vendor.tags || []).filter(item => item.toLowerCase() !== normalized),
              active: vendor.active !== false,
            })
          )
        );
        await loadVendors();
        setVendorDraft(current => ({
          ...current,
          tags: current.tags.filter(item => item.toLowerCase() !== normalized),
        }));
      }
      setCatalogSaved('Tag de terceiro removida.');
      setTimeout(() => setCatalogSaved(null), 3000);
    } catch (error) {
      setCatalogError(mensagemDeErro(error, 'Falha ao remover a tag de terceiro.'));
    }
  };

  const clientFirebaseCheck = useMemo(
    () => ({
      ok: isFirebaseAuthConfigured(),
      detail: isFirebaseAuthConfigured()
        ? 'Variáveis VITE_FIREBASE_* disponíveis no frontend.'
        : 'Configuração web do Firebase ausente no frontend.',
      meta: null,
    }),
    []
  );
  // Hooks antes de qualquer early-return (Rules of Hooks): renderizar o preview
  // após o `return` de acesso negado mudava a contagem de hooks por papel.
  const renderedTemplatePreview = useMemo(() => buildEmailPreviewHtml(template, SAMPLE_EMAIL_VARIABLES), [template]);

  if (!canAccess) {
    return (
      <div className="flex-1 overflow-y-auto bg-roman-bg p-4 md:p-5 xl:p-6 2xl:p-8">
        <div className="max-w-4xl mx-auto min-h-[60vh]">
          <EmptyState
            icon={Mail}
            title="Acesso restrito"
            description="As configurações do sistema estão disponíveis para Admin; Gestor acessa o catálogo operacional e cria sedes e regiões novas."
          />
        </div>
      </div>
    );
  }

  const legacyCards = legacyHealth
    ? [
        { label: 'Usuários com papel legado', value: legacyHealth.summary.legacyUsers },
        { label: 'Tickets sem regionId/siteId', value: legacyHealth.summary.ticketsMissingCatalog },
        { label: 'Notificações com time legado', value: legacyHealth.summary.notificationsLegacy },
      ]
    : [];
  const visibleSections = (Object.entries(SECTION_META) as Array<[SettingsSection, (typeof SECTION_META)[SettingsSection]]>)
    .filter(([key]) => !isGestor || SECOES_DO_GESTOR.includes(key as SettingsSection));
  const sectionMeta = SECTION_META[section];

  return (
    <>
      <div className="flex-1 overflow-y-auto bg-roman-bg p-4 md:p-5 xl:p-6 2xl:p-8">
      <div className="mx-auto max-w-[1500px] space-y-5">
        <section className="rounded-xl border border-roman-border bg-roman-surface px-6 py-6 shadow-sm md:px-8">
          <div className="text-[11px] uppercase tracking-[0.3em] text-roman-primary">Configurações</div>
          <h1 className="mt-2 text-[2rem] font-serif tracking-tight text-roman-text-main">Estrutura e governança</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-roman-text-sub">
            Centralize acessos, território, catálogo, comunicação e integrações sem precisar percorrer uma página longa para encontrar cada ajuste.
          </p>

          <div className="-mx-1 mt-5 overflow-x-auto pb-1">
            <div className="flex min-w-max gap-2 px-1">
              {visibleSections.map(([key, meta]) => {
                const Icon = meta.icon;
                const isActive = section === key;
                return (
                  <button
                    key={key}
                    onClick={() => setSection(key)}
                    className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? 'border-roman-border bg-roman-sidebar text-white'
                        : 'border-roman-border bg-roman-bg text-roman-text-sub hover:border-roman-primary hover:bg-roman-bg hover:text-roman-text-main'
                    }`}
                  >
                    <Icon size={14} />
                    {meta.navLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <div className="min-w-0 rounded-xl border border-roman-border bg-roman-surface p-6 shadow-sm md:p-8">
          <div className="mb-6 flex flex-col gap-4 border-b border-roman-border pb-6 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.3em] text-roman-primary">{sectionMeta.eyebrow}</div>
              <div className="mt-3 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-roman-border bg-roman-bg text-roman-primary">
                  <sectionMeta.icon size={20} />
                </div>
                <div>
                  <h2 className="text-2xl font-serif text-roman-text-main">{sectionMeta.title}</h2>
                  <p className="mt-1 max-w-3xl text-sm leading-6 text-roman-text-sub">{sectionMeta.description}</p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-roman-border bg-roman-bg px-4 py-4 text-sm text-roman-text-sub md:max-w-[320px]">
              <div className="text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Módulo ativo</div>
              <div className="mt-2 font-medium text-roman-text-main">{sectionMeta.navLabel}</div>
              <div className="mt-1 leading-6">Troque de aba no topo para acessar outro bloco sem percorrer a página inteira.</div>
            </div>
          </div>
            {loading ? (
              <div className="py-12 text-center text-roman-text-sub flex items-center justify-center gap-3">
                <Loader2 size={16} className="animate-spin" />
                Carregando configurações...
              </div>
            ) : (
              <>
                {section === 'access' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="rounded-xl border border-roman-primary/35 bg-roman-primary/12 p-5">
                        <div className="text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-2">Administração</div>
                        <div className="text-lg font-serif text-roman-text-main">Usuários e papéis</div>
                        <p className="mt-2 text-sm text-roman-text-sub">Cadastre acessos, ajuste perfis e mantenha a estrutura territorial vinculada.</p>
                      </div>
                      <div className="rounded-xl border border-roman-border bg-roman-bg p-5">
                        <div className="text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-2">Acesso</div>
                        <div className="text-lg font-serif text-roman-text-main">Firebase Auth</div>
                        <p className="mt-2 text-sm text-roman-text-sub">O cadastro acompanha autenticação, status e ciclo de acesso ao sistema.</p>
                      </div>
                      <div className="rounded-xl border border-roman-success/35 bg-roman-success/12 p-5">
                        <div className="text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-2">Escopo</div>
                        <div className="text-lg font-serif text-roman-text-main">Regiões e sedes</div>
                        <p className="mt-2 text-sm text-roman-text-sub">Cada perfil enxerga apenas a malha operacional vinculada ao seu cadastro.</p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-roman-border bg-roman-surface/90 p-6 shadow-sm">
                      <UsersView embedded />
                    </div>
                  </div>
                )}

                {section === 'territory' && (
                  <>
                    <div className="flex items-center justify-between mb-6 gap-4">
                      <div>
                        <h2 className="font-serif text-xl font-medium text-roman-text-main">Regiões e Sedes</h2>
                        <p className="text-sm text-roman-text-sub font-serif italic">Estrutura territorial usada em usuários, OS e dashboards.</p>
                      </div>

                      <button
                        onClick={() => void loadCatalog()}
                        className="px-4 py-2 border border-roman-border rounded-xl text-sm font-medium text-roman-text-main hover:border-roman-primary flex items-center gap-2"
                        disabled={catalogLoading}
                      >
                        <RefreshCw size={14} className={catalogLoading ? 'animate-spin' : ''} />
                        Atualizar
                      </button>
                    </div>

                    <div className="mb-4 space-y-3">
                      {catalogError && <FeedbackBanner tone="error">{catalogError}</FeedbackBanner>}
                      {catalogSaved && <FeedbackBanner tone="success">{catalogSaved}</FeedbackBanner>}
                    </div>

                    {catalogLoading ? (
                      <div className="py-12 text-center text-roman-text-sub flex items-center justify-center gap-3">
                        <Loader2 size={16} className="animate-spin" />
                        Carregando estrutura...
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                        <section className="rounded-xl border border-roman-border bg-roman-bg p-5 space-y-4">
                          <div>
                            <h3 className="font-serif text-lg text-roman-text-main">Regiões</h3>
                            <p className="text-xs text-roman-text-sub mt-1">Base de agrupamento operacional do sistema.</p>
                          </div>
                          <div className="overflow-hidden rounded-xl border border-roman-border bg-roman-surface">
                            {regions.map(item => (
                              <div key={item.id} className="flex items-start justify-between gap-3 border-b border-roman-border px-4 py-3 last:border-b-0">
                                <div>
                                  <div className="text-sm font-medium text-roman-text-main">{item.name}</div>
                                  <div className="text-[11px] text-roman-text-sub">{item.code || item.id}</div>
                                </div>
                                <div className="flex items-center gap-3">
                                  {/* Editar (até o nome) e excluir região são só do Admin: o nome e o código decidem quem vê as OS (04/12/2026). */}
                                  {!isGestor && <button onClick={() => setRegionDraft({ id: item.id, code: item.code || '', name: item.name, group: item.group || 'operacao' })} className="inline-flex min-h-6 items-center text-xs font-medium text-roman-primary hover:underline">Editar</button>}
                                  {!isGestor && <button onClick={() => setPendingCatalogDelete({ entity: 'regions', id: item.id, label: `a região ${item.name}` })} className="inline-flex min-h-6 items-center gap-1 text-xs font-medium text-roman-danger hover:underline"><Trash2 size={14} />Excluir</button>}
                                </div>
                              </div>
                            ))}
                            {regions.length === 0 && <div className="px-4 py-6 text-sm text-roman-text-sub">Nenhuma região cadastrada.</div>}
                          </div>
                          <div className="grid gap-3 border-t border-roman-border pt-4 md:grid-cols-[minmax(0,1fr)_120px_auto]">
                            <input type="text" value={regionDraft.name} onChange={event => setRegionDraft(current => ({ ...current, name: event.target.value }))} placeholder="Nome da região" className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary" />
                            <input type="text" value={regionDraft.code} onChange={event => setRegionDraft(current => ({ ...current, code: event.target.value }))} placeholder="Código" className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary" />
                            <button onClick={() => void handleSaveRegion()} disabled={catalogSavingEntity === 'regions'} className="inline-flex items-center justify-center gap-2 rounded-xl bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary hover:bg-roman-primary-hover disabled:cursor-not-allowed disabled:opacity-60">
                              {catalogSavingEntity === 'regions' ? <Loader2 size={14} className="animate-spin" /> : null}
                              {catalogSavingEntity === 'regions' ? 'Salvando...' : regionDraft.id ? 'Salvar' : 'Criar'}
                            </button>
                          </div>
                        </section>

                        <section className="rounded-xl border border-roman-border bg-roman-bg p-5 space-y-4">
                          <div>
                            <h3 className="font-serif text-lg text-roman-text-main">Sedes</h3>
                            <p className="text-xs text-roman-text-sub mt-1">Unidades vinculadas a cada região.</p>
                          </div>
                          <div className="overflow-hidden rounded-xl border border-roman-border bg-roman-surface">
                            {sites.map(item => (
                              <div key={item.id} className="flex items-start justify-between gap-3 border-b border-roman-border px-4 py-3 last:border-b-0">
                                <div>
                                  <div className="text-sm font-medium text-roman-text-main">{item.name}</div>
                                  <div className="text-[11px] text-roman-text-sub">{item.code || item.id} · {regions.find(region => region.id === item.regionId)?.code || item.regionId}</div>
                                  {Array.isArray(item.aliases) && item.aliases.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {item.aliases.map(alias => (
                                        <span key={alias} className="inline-flex items-center rounded-full bg-roman-primary/10 px-2 py-0.5 text-[11px] font-medium text-roman-primary">{alias}</span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-3">
                                  {/* Editar (até o nome) e excluir sede são só do Admin: região, código e nome decidem quem vê as OS. */}
                                  {!isGestor && <button onClick={() => setSiteDraft({ id: item.id, code: item.code || '', name: item.name, regionId: item.regionId, aliases: (item.aliases || []).join(', ') })} className="inline-flex min-h-6 items-center text-xs font-medium text-roman-primary hover:underline">Editar</button>}
                                  {!isGestor && <button onClick={() => setPendingCatalogDelete({ entity: 'sites', id: item.id, label: `a sede ${item.name}` })} className="inline-flex min-h-6 items-center gap-1 text-xs font-medium text-roman-danger hover:underline"><Trash2 size={14} />Excluir</button>}
                                </div>
                              </div>
                            ))}
                            {sites.length === 0 && <div className="px-4 py-6 text-sm text-roman-text-sub">Nenhuma sede cadastrada.</div>}
                          </div>
                          <div className="grid gap-3 border-t border-roman-border pt-4 md:grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)_auto]">
                            <input type="text" value={siteDraft.name} onChange={event => setSiteDraft(current => ({ ...current, name: event.target.value }))} placeholder="Nome da sede" className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary" />
                            <input type="text" value={siteDraft.code} onChange={event => setSiteDraft(current => ({ ...current, code: event.target.value }))} placeholder="Código" className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary" />
                            <select value={siteDraft.regionId} onChange={event => setSiteDraft(current => ({ ...current, regionId: event.target.value }))} className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary">
                              <option value="">Selecione a região</option>
                              {regions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                            </select>
                            <button onClick={() => void handleSaveSite()} disabled={catalogSavingEntity === 'sites'} className="inline-flex items-center justify-center gap-2 rounded-xl bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary hover:bg-roman-primary-hover disabled:cursor-not-allowed disabled:opacity-60">
                              {catalogSavingEntity === 'sites' ? <Loader2 size={14} className="animate-spin" /> : null}
                              {catalogSavingEntity === 'sites' ? 'Salvando...' : siteDraft.id ? 'Salvar' : 'Criar'}
                            </button>
                          </div>
                          <div className="pt-3">
                            <label className="mb-1 block text-[11px] font-medium text-roman-text-sub">Apelidos no assunto do e-mail (separados por vírgula)</label>
                            <input
                              type="text"
                              value={siteDraft.aliases}
                              onChange={event => setSiteDraft(current => ({ ...current, aliases: event.target.value }))}
                              placeholder="ex.: CESIU, CVU"
                              className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                            />
                            <p className="mt-1 text-[11px] text-roman-text-sub">Quando um e-mail chega com <span className="font-mono">[APELIDO]</span> no assunto, a OS entra nesta sede — sem precisar de deploy.</p>
                          </div>
                        </section>
                      </div>
                    )}
                  </>
                )}

                {section === 'templates' && (
                  <>
                    <div className="mb-6">
                      <h2 className="font-serif text-xl font-medium text-roman-text-main">Templates de comunicação</h2>
                      <p className="mt-1 text-sm text-roman-text-sub">Edite o texto usado nas notificações de cada etapa e valide o tom antes do disparo.</p>
                    </div>
                    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
                      <section className="rounded-xl border border-roman-border bg-roman-bg p-4">
                        <div className="text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Gatilhos</div>
                        <div className="mt-4 overflow-hidden rounded-xl border border-roman-border bg-roman-surface">
                          {emailTemplatesCatalog.map(item => (
                            <button
                              key={item.trigger}
                              onClick={() => setTemplate(item)}
                              className={`flex w-full items-start justify-between gap-3 border-b border-roman-border px-4 py-3 text-left last:border-b-0 ${
                                template.trigger === item.trigger ? 'bg-roman-sidebar text-white' : 'bg-roman-surface text-roman-text-main hover:bg-roman-bg'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-medium">{getTemplateTriggerLabel(item.trigger)}</div>
                                <div className={`mt-1 text-[11px] ${template.trigger === item.trigger ? 'text-white/70' : 'text-roman-text-sub'}`}>
                                  {item.subject || 'Sem assunto definido'}
                                </div>
                                <div className={`mt-1 text-[11px] uppercase tracking-[0.2em] ${template.trigger === item.trigger ? 'text-white/50' : 'text-roman-text-sub'}`}>
                                  {item.trigger}
                                </div>
                                <div className={`mt-1 text-[11px] ${template.trigger === item.trigger ? 'text-white/60' : 'text-roman-text-sub'}`}>
                                  {item.recipients?.trim() ? `Destinatários: ${item.recipients}` : 'Destinatário definido pelo fluxo'}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </section>

                      <section className="rounded-xl border border-roman-border bg-roman-bg p-5">
                        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
                          <div className="space-y-4">
                            <div>
                              <label className="mb-1.5 block text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Assunto</label>
                              <input
                                type="text"
                                value={template.subject}
                                disabled
                                className="w-full rounded-xl border border-roman-border bg-roman-bg px-3 py-2 text-sm font-medium text-roman-text-main outline-none"
                              />
                              <div className="mt-2 text-xs text-roman-text-sub">
                                O assunto fica fixo por OS para manter toda a conversa no mesmo thread do e-mail.
                              </div>
                            </div>
                            <div>
                              <label className="mb-1.5 block text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Destinatários padrão</label>
                              <input
                                type="text"
                                value={template.recipients}
                                onChange={event => setTemplate(current => ({ ...current, recipients: event.target.value }))}
                                placeholder="email1@dominio.com, email2@dominio.com"
                                className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                              />
                              <div className="mt-2 text-xs text-roman-text-sub">
                                Opcional. Quando preenchido, o sistema usa estes e-mails no gatilho sem depender do destinatário do ticket.
                              </div>
                            </div>
                            <div>
                              <label className="mb-1.5 block text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Corpo do e-mail</label>
                              <textarea
                                className="h-72 w-full rounded-xl border border-roman-border bg-roman-surface p-3 font-mono text-sm text-roman-text-sub outline-none focus:border-roman-primary"
                                value={template.body}
                                onChange={event => setTemplate(current => ({ ...current, body: event.target.value }))}
                              />
                            </div>
                          </div>

                          <div className="rounded-xl border border-roman-border bg-roman-surface p-4">
                            <div className="text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Preview</div>
                            <div className="mt-4 space-y-3">
                              <div>
                                <div className="text-[11px] text-roman-text-sub">Assunto</div>
                                <div className="mt-1 text-sm font-medium text-roman-text-main">{template.subject || 'Sem assunto definido'}</div>
                              </div>
                              <div>
                                <div className="text-[11px] text-roman-text-sub">Variáveis úteis</div>
                                <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                                  {['{{ticket.id}}', '{{ticket.subject}}', '{{ticket.status}}', '{{ticket.region}}', '{{ticket.sede}}', '{{tracking.url}}', '{{requester.name}}', '{{message.body}}', '{{guarantee.summary}}'].map(token => (
                                    <span key={token} className="rounded-full border border-roman-border bg-roman-bg px-2 py-1 text-roman-text-sub">
                                      {token}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] text-roman-text-sub">Prévia visual renderizada</div>
                                {/* Era `bg-[#efe8de]` — bege cravado no código, fora do
                                    tema e por isso invisível para a guarda de paleta,
                                    que só olha as classes nomeadas do Tailwind. */}
                                <div className="mt-2 overflow-hidden rounded-xl border border-roman-border bg-roman-bg">
                                  <iframe
                                    title="Prévia do e-mail"
                                    srcDoc={renderedTemplatePreview}
                                    // sandbox sem allow-scripts: a prévia renderiza um template
                                    // editável (por Gestor); sem isto, um <script> no corpo
                                    // executaria na origem do app na sessão de quem visualiza
                                    // (vetor de XSS Gestor→Admin).
                                    sandbox=""
                                    className="h-[620px] w-full bg-transparent"
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        {templateError && (
                          <div className="mt-4 rounded-xl border border-roman-danger/35 bg-roman-danger/12 px-4 py-3 text-sm text-roman-danger">
                            {templateError}
                          </div>
                        )}
                        <div className="mt-5 flex justify-end">
                          <button
                            onClick={() => void handleSaveTemplate()}
                            disabled={templateSaving}
                            // A cor do rótulo entra no ternário junto com o fundo, e não
                            // pode ficar fixa em branco: nos temas escuros o verde de
                            // sucesso é claro (#34d399) e branco em cima dele dá 1,92:1.
                            className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-colors ${
                              templateSaved
                                ? 'bg-roman-success text-roman-on-success hover:bg-roman-success'
                                : 'bg-roman-sidebar text-white hover:bg-roman-primary-hover hover:text-roman-on-primary'
                            }`}
                          >
                            {templateSaving ? (
                              <>
                                <Loader2 size={14} className="animate-spin" /> Salvando...
                              </>
                            ) : templateSaved ? (
                              <>
                                <CheckCircle size={14} /> Template salvo
                              </>
                            ) : (
                              'Salvar template'
                            )}
                          </button>
                        </div>
                      </section>
                    </div>
                  </>
                )}

                {section === 'priorities' && (
                  <>
                    <div className="mb-6">
                      <h2 className="font-serif text-xl font-medium text-roman-text-main">Marcadores de prioridade</h2>
                      <p className="mt-1 text-sm text-roman-text-sub">As prioridades não têm prazo fixo. Elas servem apenas para classificar a urgência operacional.</p>
                    </div>
                    <div className="space-y-5">
                      {PRIORITY_MARKERS.map(priority => (
                        <div key={priority} className="flex items-center justify-between rounded-xl border border-roman-border bg-roman-bg p-4">
                          <span className="font-medium text-sm text-roman-text-main">{priority}</span>
                          <span className="rounded-full border border-roman-border bg-roman-surface px-3 py-1 text-sm text-roman-text-main">Marcação</span>
                        </div>
                      ))}

                      <p className="text-xs text-roman-text-sub font-serif italic">Não há cronômetro ou prazo automático por prioridade.</p>
                    </div>
                  </>
                )}

                {section === 'catalog' && (
                  <>
                    <div className="flex items-center justify-between mb-6 gap-4">
                      <div>
                        <h2 className="font-serif text-xl font-medium text-roman-text-main">Serviços e Materiais</h2>
                        <p className="text-sm text-roman-text-sub font-serif italic">
                          Base de macroserviços, serviços e materiais usada no formulário, histórico e procurement.
                        </p>
                      </div>

                      <button
                        onClick={() => void loadCatalog()}
                        className="px-4 py-2 border border-roman-border rounded-xl text-sm font-medium text-roman-text-main hover:border-roman-primary flex items-center gap-2"
                        disabled={catalogLoading}
                      >
                        <RefreshCw size={14} className={catalogLoading ? 'animate-spin' : ''} />
                        Atualizar
                      </button>
                    </div>

                    <div className="mb-4 space-y-3">
                      {catalogError && <FeedbackBanner tone="error">{catalogError}</FeedbackBanner>}
                      {catalogSaved && <FeedbackBanner tone="success">{catalogSaved}</FeedbackBanner>}
                    </div>

                    <div className="mb-4 flex flex-wrap gap-2">
                      {([
                        ['catalog', 'Catálogo'],
                        ['third-parties', 'Terceiros'],
                        ['tags', 'Tags compartilhadas'],
                        ['authorizers', 'Quem autoriza'],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setCatalogSubSection(key)}
                          className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                            catalogSubSection === key
                              ? 'bg-roman-sidebar text-white'
                              : 'border border-roman-border bg-roman-surface text-roman-text-main hover:border-roman-primary'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {catalogLoading ? (
                      <div className="py-12 text-center text-roman-text-sub flex items-center justify-center gap-3">
                        <Loader2 size={16} className="animate-spin" />
                        Carregando catálogo...
                      </div>
                    ) : (
                      <div className="space-y-5">
                        {catalogSubSection === 'catalog' && (
                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                          <section className="rounded-xl border border-roman-border bg-roman-bg p-4 space-y-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="font-serif text-lg text-roman-text-main">Macroserviços</h3>
                                <p className="text-xs text-roman-text-sub mt-1">Classificação macro da manutenção.</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => abrirNovoItem('macroServices')}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-roman-border bg-roman-surface px-3 py-1.5 text-xs font-medium text-roman-text-main transition-colors hover:border-roman-primary hover:text-roman-primary"
                              >
                                <Plus size={13} />
                                Novo
                              </button>
                            </div>
                            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                              {macroServices.map(item => (
                                <div key={item.id} className="rounded-xl border border-roman-border bg-roman-surface px-3 py-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className={`text-sm font-medium truncate ${item.active === false ? 'text-roman-text-sub line-through' : 'text-roman-text-main'}`}>{item.name}</div>
                                      <div className="text-[11px] text-roman-text-sub">{item.code || item.id}</div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCatalogError(null);
                                          setMacroDraft({ id: item.id, name: item.name || '', code: item.code || '' });
                                          setCatalogModal({ entity: 'macroServices', editando: item.name || item.id });
                                        }}
                                        className="inline-flex min-h-6 items-center text-xs font-medium text-roman-primary hover:underline"
                                      >
                                        Editar
                                      </button>
                                      <button
                                        type="button"
                                        disabled={catalogSavingEntity === 'macroServices'}
                                        onClick={() => handleToggleCatalogActive('macroServices', item)}
                                        className="inline-flex min-h-6 items-center text-xs font-medium text-roman-text-sub hover:text-roman-text-main hover:underline disabled:opacity-50"
                                        title={item.active === false ? 'Voltar a oferecer nos seletores' : 'Tira dos seletores; as OS antigas continuam legíveis'}
                                      >
                                        {item.active === false ? 'Reativar' : 'Desativar'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPendingCatalogDelete({
                                            entity: 'macroServices',
                                            id: item.id,
                                            label: item.name || item.id,
                                          })
                                        }
                                        className="text-xs font-medium text-roman-danger hover:underline"
                                      >
                                        Excluir
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </section>

                          <section className="rounded-xl border border-roman-border bg-roman-bg p-4 space-y-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="font-serif text-lg text-roman-text-main">Serviços</h3>
                                <p className="text-xs text-roman-text-sub mt-1">Detalham o tipo real de intervenção.</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => abrirNovoItem('serviceCatalog')}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-roman-border bg-roman-surface px-3 py-1.5 text-xs font-medium text-roman-text-main transition-colors hover:border-roman-primary hover:text-roman-primary"
                              >
                                <Plus size={13} />
                                Novo
                              </button>
                            </div>
                            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                              {serviceCatalog.map(item => (
                                <div key={item.id} className="rounded-xl border border-roman-border bg-roman-surface px-3 py-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className={`text-sm font-medium truncate ${item.active === false ? 'text-roman-text-sub line-through' : 'text-roman-text-main'}`}>{item.name}</div>
                                      <div className="text-[11px] text-roman-text-sub">
                                        {(macroServices.find(macro => macro.id === item.macroServiceId)?.name || item.macroServiceId)} · {item.code || item.id}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCatalogError(null);
                                          setServiceDraft({
                                            id: item.id,
                                            name: item.name || '',
                                            code: item.code || '',
                                            macroServiceId: item.macroServiceId || '',
                                            suggestedMaterialIds: Array.isArray(item.suggestedMaterialIds) ? item.suggestedMaterialIds : [],
                                          });
                                          setCatalogModal({ entity: 'serviceCatalog', editando: item.name || item.id });
                                        }}
                                        className="inline-flex min-h-6 items-center text-xs font-medium text-roman-primary hover:underline"
                                      >
                                        Editar
                                      </button>
                                      <button
                                        type="button"
                                        disabled={catalogSavingEntity === 'serviceCatalog'}
                                        onClick={() => handleToggleCatalogActive('serviceCatalog', item)}
                                        className="inline-flex min-h-6 items-center text-xs font-medium text-roman-text-sub hover:text-roman-text-main hover:underline disabled:opacity-50"
                                        title={item.active === false ? 'Voltar a oferecer nos seletores' : 'Tira dos seletores; as OS antigas continuam legíveis'}
                                      >
                                        {item.active === false ? 'Reativar' : 'Desativar'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPendingCatalogDelete({
                                            entity: 'serviceCatalog',
                                            id: item.id,
                                            label: item.name || item.id,
                                          })
                                        }
                                        className="text-xs font-medium text-roman-danger hover:underline"
                                      >
                                        Excluir
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </section>

                          <section className="rounded-xl border border-roman-border bg-roman-bg p-4 space-y-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="font-serif text-lg text-roman-text-main">Materiais</h3>
                                <p className="text-xs text-roman-text-sub mt-1">Materiais sugeridos para padronização de orçamento.</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => abrirNovoItem('materials')}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-roman-border bg-roman-surface px-3 py-1.5 text-xs font-medium text-roman-text-main transition-colors hover:border-roman-primary hover:text-roman-primary"
                              >
                                <Plus size={13} />
                                Novo
                              </button>
                            </div>
                            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                              {materials.map(item => (
                                <div key={item.id} className="rounded-xl border border-roman-border bg-roman-surface px-3 py-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className={`text-sm font-medium truncate ${item.active === false ? 'text-roman-text-sub line-through' : 'text-roman-text-main'}`}>{item.name}</div>
                                      <div className="text-[11px] text-roman-text-sub">{item.code || item.id}{item.unit ? ` · ${item.unit}` : ''}</div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCatalogError(null);
                                          setMaterialDraft({
                                            id: item.id,
                                            name: item.name || '',
                                            code: item.code || '',
                                            unit: item.unit || '',
                                          });
                                          setCatalogModal({ entity: 'materials', editando: item.name || item.id });
                                        }}
                                        className="inline-flex min-h-6 items-center text-xs font-medium text-roman-primary hover:underline"
                                      >
                                        Editar
                                      </button>
                                      <button
                                        type="button"
                                        disabled={catalogSavingEntity === 'materials'}
                                        onClick={() => handleToggleCatalogActive('materials', item)}
                                        className="inline-flex min-h-6 items-center text-xs font-medium text-roman-text-sub hover:text-roman-text-main hover:underline disabled:opacity-50"
                                        title={item.active === false ? 'Voltar a oferecer nos seletores' : 'Tira dos seletores; as OS antigas continuam legíveis'}
                                      >
                                        {item.active === false ? 'Reativar' : 'Desativar'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPendingCatalogDelete({
                                            entity: 'materials',
                                            id: item.id,
                                            label: item.name || item.id,
                                          })
                                        }
                                        className="text-xs font-medium text-roman-danger hover:underline"
                                      >
                                        Excluir
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </section>
                        </div>
                        )}

                        {catalogSubSection === 'third-parties' && (
                        <section className="rounded-xl border border-roman-border bg-roman-bg p-4">
                          <div className="flex items-center justify-between gap-4 mb-4">
                            <div>
                              <h3 className="font-serif text-lg text-roman-text-main">Terceiros e especialidades</h3>
                              <p className="text-xs text-roman-text-sub mt-1">
                                Cadastro central para o campo Responsável Técnico (Terceiro), com tags como Gesso, Elétrica e Hidráulica.
                              </p>
                            </div>
                            <div className="text-xs text-roman-text-sub">{directoryVendors.length} terceiro(s)</div>
                          </div>

                          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-4">
                            <div className="rounded-xl border border-roman-border bg-roman-surface p-3">
                              {vendorsLoading ? (
                                <div className="py-8 text-center text-sm text-roman-text-sub flex items-center justify-center gap-2">
                                  <Loader2 size={14} className="animate-spin" />
                                  Carregando terceiros...
                                </div>
                              ) : directoryVendors.length === 0 ? (
                                <div className="py-8 text-center text-sm text-roman-text-sub">Nenhum terceiro cadastrado.</div>
                              ) : (
                                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                                  {directoryVendors.map(vendor => (
                                    <div key={vendor.id} className="rounded-xl border border-roman-border bg-roman-bg p-3">
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                          <div className="text-sm font-medium text-roman-text-main truncate">{vendor.name}</div>
                                          <div className="text-[11px] text-roman-text-sub truncate">{vendor.email || 'Sem e-mail'}</div>
                                          <div className="text-[11px] text-roman-text-sub truncate">{vendor.contact || 'Sem contato'}</div>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setVendorDraft({
                                              id: vendor.id,
                                              name: vendor.name || '',
                                              email: vendor.email || '',
                                              contact: vendor.contact || '',
                                              tags: (vendor.tags || []).filter(Boolean),
                                            })
                                          }
                                          className="inline-flex min-h-6 items-center text-xs font-medium text-roman-primary hover:underline"
                                        >
                                          Editar
                                        </button>
                                      </div>
                                      <div className="mt-2 flex flex-wrap gap-1.5">
                                        {(vendor.tags || []).length > 0 ? (
                                          (vendor.tags || []).map(tag => (
                                            <span key={`${vendor.id}-${tag}`} className="rounded-full border border-roman-primary/30 bg-roman-primary/10 px-2 py-0.5 text-[11px] text-roman-primary">
                                              {tag}
                                            </span>
                                          ))
                                        ) : (
                                          <span className="text-[11px] text-roman-text-sub">Sem tags</span>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="rounded-xl border border-roman-border bg-roman-surface p-3 space-y-3">
                              <div className="text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">
                                {vendorDraft.id ? 'Editar terceiro' : 'Novo terceiro'}
                              </div>
                              <input
                                type="text"
                                value={vendorDraft.name}
                                onChange={event => setVendorDraft(current => ({ ...current, name: event.target.value }))}
                                placeholder="Nome do terceiro"
                                className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                              />
                              <input
                                type="email"
                                value={vendorDraft.email}
                                onChange={event => setVendorDraft(current => ({ ...current, email: event.target.value }))}
                                placeholder="terceiro@email.com"
                                className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                              />
                              <input
                                type="text"
                                value={vendorDraft.contact}
                                onChange={event => setVendorDraft(current => ({ ...current, contact: event.target.value }))}
                                placeholder="Contato (telefone/WhatsApp)"
                                className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                              />
                              <div>
                                <div className="mb-1 block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub">Tags compartilhadas</div>
                                {thirdPartyTags.length === 0 ? (
                                  <div className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm text-roman-text-sub">
                                    Cadastre tags na aba "Tags compartilhadas" para selecionar aqui.
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap gap-2">
                                    {thirdPartyTags.map(tag => {
                                      const selected = vendorDraft.tags.some(item => item.toLowerCase() === tag.toLowerCase());
                                      return (
                                        <button
                                          key={`preset-tag-${tag}`}
                                          type="button"
                                          onClick={() =>
                                            setVendorDraft(prev => ({
                                              ...prev,
                                              tags: selected
                                                ? prev.tags.filter(item => item.toLowerCase() !== tag.toLowerCase())
                                                : [...prev.tags, tag],
                                            }))
                                          }
                                          className={`rounded-sm border px-2.5 py-1 text-xs transition-colors ${
                                            selected
                                              ? 'border-roman-primary bg-roman-primary text-roman-on-primary'
                                              : 'border-roman-border bg-roman-surface text-roman-text-main hover:border-roman-primary'
                                          }`}
                                        >
                                          {tag}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleSaveVendor()}
                                  disabled={vendorSaving}
                                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary hover:bg-roman-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {vendorSaving ? <Loader2 size={14} className="animate-spin" /> : null}
                                  {vendorSaving ? 'Salvando...' : vendorDraft.id ? 'Salvar terceiro' : 'Cadastrar terceiro'}
                                </button>
                                {vendorDraft.id && (
                                  <button
                                    type="button"
                                    onClick={() => setVendorDraft({ id: '', name: '', email: '', contact: '', tags: [] })}
                                    className="inline-flex items-center justify-center rounded-xl border border-roman-border px-4 py-2 text-sm font-medium text-roman-text-main hover:bg-roman-bg"
                                  >
                                    Limpar
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </section>
                        )}

                        {catalogSubSection === 'tags' && (
                        <section className="rounded-xl border border-roman-border bg-roman-bg p-4">
                          <div className="flex items-center justify-between gap-4 mb-4">
                            <div>
                              <h3 className="font-serif text-lg text-roman-text-main">Tags compartilhadas de terceiros</h3>
                              <p className="text-xs text-roman-text-sub mt-1">
                                Padronize especialidades disponíveis para seleção (ex: Gesso, Elétrica, Hidráulica).
                              </p>
                            </div>
                            <div className="text-xs text-roman-text-sub">{thirdPartyTags.length} tag(s)</div>
                          </div>

                          <div className="rounded-xl border border-roman-border bg-roman-surface p-3">
                            <div className="flex flex-wrap gap-2">
                              {thirdPartyTags.length === 0 && (
                                <span className="text-sm text-roman-text-sub">Nenhuma tag cadastrada.</span>
                              )}
                              {thirdPartyTags.map(tag => (
                                <span key={tag} className="inline-flex items-center gap-1.5 rounded-full border border-roman-primary/30 bg-roman-primary/10 px-2.5 py-1 text-xs text-roman-primary">
                                  {tag}
                                  <button
                                    type="button"
                                    onClick={() => void handleRemoveSharedTag(tag)}
                                    className="text-roman-primary hover:opacity-70"
                                    aria-label={`Remover tag ${tag}`}
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="mt-4 flex flex-col gap-3 md:flex-row">
                            <input
                              type="text"
                              value={tagDraft}
                              onChange={event => setTagDraft(event.target.value)}
                              placeholder="Nova tag de especialidade"
                              className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                            />
                            <button
                              type="button"
                              onClick={() => void handleAddSharedTag()}
                              className="inline-flex items-center justify-center gap-2 rounded-xl bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary hover:bg-roman-primary-hover"
                            >
                              Salvar tag
                            </button>
                          </div>
                        </section>
                        )}
                        {catalogSubSection === 'authorizers' && (
                        <section className="rounded-xl border border-roman-border bg-roman-bg p-4">
                          <div className="mb-4 flex items-center justify-between gap-4">
                            <div>
                              <h3 className="font-serif text-lg text-roman-text-main">Quem pode autorizar por e-mail</h3>
                              <p className="mt-1 text-xs text-roman-text-sub">
                                Quando alguém desta lista responder “autorizado”, “aprovado” ou “pode seguir”
                                na conversa de uma OS, o sistema registra a autorização no histórico — com a
                                frase exata e quem escreveu.
                              </p>
                            </div>
                            <div className="text-xs text-roman-text-sub">{authorizerEmails.length} endereço(s)</div>
                          </div>

                          {authorizerEmails.length === 0 && (
                            <div className="mb-3 rounded-xl border border-roman-primary/35 bg-roman-primary/12 px-3 py-2 text-sm text-roman-text-main">
                              <strong>Desligado.</strong> Sem ninguém cadastrado, nenhuma mensagem é lida como
                              autorização.
                            </div>
                          )}

                          <div className="rounded-xl border border-roman-border bg-roman-surface p-3">
                            <div className="flex flex-wrap gap-2">
                              {authorizerEmails.map(email => (
                                <span
                                  key={email}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-roman-primary/30 bg-roman-primary/10 px-2.5 py-1 text-xs text-roman-primary"
                                >
                                  {email}
                                  <button
                                    type="button"
                                    onClick={() => void handleRemoveAuthorizer(email)}
                                    className="text-roman-primary hover:opacity-70"
                                    aria-label={`Remover ${email}`}
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="mt-4 flex flex-col gap-3 md:flex-row">
                            <input
                              type="email"
                              value={authorizerDraft}
                              onChange={event => setAuthorizerDraft(event.target.value)}
                              onKeyDown={event => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  void handleAddAuthorizer();
                                }
                              }}
                              placeholder="email@dominio.com"
                              className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                            />
                            <button
                              type="button"
                              onClick={() => void handleAddAuthorizer()}
                              className="inline-flex items-center justify-center gap-2 rounded-xl bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary hover:bg-roman-primary-hover"
                            >
                              Adicionar
                            </button>
                          </div>
                          {authorizerError && (
                            <p className="mt-2 text-xs text-roman-danger">{authorizerError}</p>
                          )}
                          <p className="mt-3 text-[11px] text-roman-text-sub">
                            O sistema apenas REGISTRA: a etapa da OS não anda sozinha. Frases como “ainda não
                            está autorizado” são ignoradas de propósito.
                          </p>
                        </section>
                        )}
                      </div>
                    )}
                  </>
                )}

                {section === 'integrations' && (
                  <>
                    <div className="flex items-center justify-between mb-6 gap-4">
                      <div>
                        <h2 className="font-serif text-xl font-medium text-roman-text-main">Integrações e Legado</h2>
                        <p className="text-sm text-roman-text-sub font-serif italic">Status operacional do ambiente e compatibilidade com dados antigos.</p>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => void handleRunBackfill()}
                          className="px-4 py-2 bg-roman-sidebar text-white hover:text-roman-on-primary rounded-xl text-sm font-medium hover:bg-roman-primary-hover flex items-center gap-2 disabled:opacity-60"
                          disabled={backfillLoading || integrationsLoading}
                        >
                          {backfillLoading ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />}
                          Executar Backfill
                        </button>
                        <button
                          onClick={() => void handleRunHistoryBackfill({ dryRun: true })}
                          className="px-4 py-2 border border-roman-border rounded-xl text-sm font-medium text-roman-text-main hover:border-roman-primary flex items-center gap-2 disabled:opacity-60"
                          disabled={historyBackfillLoading || backfillLoading || integrationsLoading}
                          title="Ensaio: mostra o que seria migrado, sem escrever nada"
                        >
                          {historyBackfillLoading ? <Loader2 size={14} className="animate-spin" /> : <Database size={14} />}
                          {historyBackfillResult?.dryRun && historyBackfillResult?.nextCursor
                            ? 'Próximo lote do ensaio'
                            : historyBackfillResult?.dryRun
                              ? 'Refazer ensaio'
                              : 'Simular histórico (ensaio)'}
                        </button>
                        <button
                          onClick={() => void handleRunHistoryBackfill()}
                          className="px-4 py-2 border border-roman-border rounded-xl text-sm font-medium text-roman-text-main hover:border-roman-primary flex items-center gap-2 disabled:opacity-60"
                          disabled={historyBackfillLoading || backfillLoading || integrationsLoading}
                        >
                          {historyBackfillLoading ? <Loader2 size={14} className="animate-spin" /> : <Database size={14} />}
                          {historyBackfillResult?.nextCursor && !historyBackfillResult?.dryRun
                            ? 'Próximo lote do histórico'
                            : 'Copiar histórico das OS'}
                        </button>
                        <button
                          onClick={() => void loadIntegrations()}
                          className="px-4 py-2 border border-roman-border rounded-xl text-sm font-medium text-roman-text-main hover:border-roman-primary flex items-center gap-2"
                          disabled={integrationsLoading || backfillLoading}
                        >
                          <RefreshCw size={14} className={integrationsLoading ? 'animate-spin' : ''} />
                          Atualizar
                        </button>
                      </div>
                    </div>

                    <div className="mb-4 space-y-3">
                      {integrationsError && <FeedbackBanner tone="error">{integrationsError}</FeedbackBanner>}
                      {backfillError && <FeedbackBanner tone="error">{backfillError}</FeedbackBanner>}
                      {historyBackfillError && <FeedbackBanner tone="error">{historyBackfillError}</FeedbackBanner>}
                      {attachmentMigrationError && <FeedbackBanner tone="error">{attachmentMigrationError}</FeedbackBanner>}
                      {backfillResult && (
                        <FeedbackBanner tone="success">
                          <div>
                            <div className="font-medium">Backfill executado com sucesso.</div>
                            <div className="mt-2 grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
                              <div>Usuários: {backfillResult.updatedUsers}</div>
                              <div>Tickets: {backfillResult.updatedTickets}</div>
                              <div>Notificações: {backfillResult.updatedNotifications}</div>
                              <div>Prioridades legadas: {backfillResult.updatedSla}</div>
                            </div>
                          </div>
                        </FeedbackBanner>
                      )}
                      {historyBackfillResult && (
                        <FeedbackBanner tone={historyBackfillResult.dryRun ? 'info' : 'success'}>
                          <div>
                            <div className="font-medium">
                              {historyBackfillResult.dryRun
                                ? 'Ensaio (nada foi gravado).'
                                : 'Lote de histórico copiado.'}
                            </div>
                            <div className="mt-1 text-xs">
                              OS verificadas: {historyBackfillResult.scannedTickets}
                              {' · '}já migradas: {historyBackfillResult.alreadyMigrated ?? 0}
                              {' · '}a migrar: {historyBackfillResult.pendingTickets ?? 0}
                              {' · '}entradas: {historyBackfillResult.dryRun
                                ? historyBackfillResult.entriesToCopy ?? 0
                                : historyBackfillResult.copiedEntries}
                              {historyBackfillResult.nextCursor
                                ? ' · há mais lotes.'
                                : ' · fim da varredura.'}
                            </div>
                            {(historyBackfillResult.entriesWithoutId ?? 0) > 0 && (
                              <div className="mt-1 text-xs">
                                Entradas legadas sem id: {historyBackfillResult.entriesWithoutId} — recebem id
                                determinístico pelo conteúdo (são preservadas).
                              </div>
                            )}
                          </div>
                        </FeedbackBanner>
                      )}
                      <div className="border-t border-roman-border pt-4">
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                          <div>
                            <div className="flex items-center gap-2 font-medium text-roman-text-main">
                              <ShieldCheck size={16} />
                              Segurança dos anexos legados
                            </div>
                            <p className="mt-1 text-xs text-roman-text-sub">
                              Remove URLs permanentes quando já existe um caminho protegido e revoga tokens do Firebase Storage.
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => void handleRunAttachmentMigration(true)}
                              disabled={attachmentMigrationLoading}
                              className="inline-flex min-h-10 items-center gap-2 rounded-sm border border-roman-border px-3 py-2 text-xs font-medium text-roman-text-main hover:border-roman-primary disabled:opacity-50"
                            >
                              {attachmentMigrationLoading ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                              {attachmentDryRunResult?.nextCursor
                                ? 'Próximo lote do ensaio'
                                : attachmentDryRunResult
                                  ? 'Refazer ensaio'
                                  : 'Simular anexos'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRunAttachmentMigration(false)}
                              disabled={
                                attachmentMigrationLoading ||
                                !attachmentDryRunResult ||
                                Boolean(attachmentDryRunResult.nextCursor) ||
                                Boolean(attachmentApplyResult && !attachmentApplyResult.nextCursor)
                              }
                              className="inline-flex min-h-10 items-center gap-2 rounded-sm bg-roman-sidebar px-3 py-2 text-xs font-medium text-white hover:text-roman-on-primary hover:bg-roman-primary-hover disabled:opacity-50"
                              title="Disponível somente depois de concluir o ensaio de todos os lotes"
                            >
                              {attachmentMigrationLoading ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />}
                              {attachmentApplyResult?.nextCursor ? 'Aplicar próximo lote' : 'Remover URLs e revogar tokens'}
                            </button>
                          </div>
                        </div>

                        {(attachmentDryRunResult || attachmentApplyResult) && (
                          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-roman-text-sub md:grid-cols-4">
                            {attachmentDryRunResult && (
                              <>
                                <div>Ensaio: {attachmentDryRunResult.scannedTickets} OS verificadas</div>
                                <div>Documentos afetados: {attachmentDryRunResult.changedDocuments}</div>
                                <div>URLs removíveis: {attachmentDryRunResult.removedUrlFields}</div>
                                <div>Sem path seguro: {attachmentDryRunResult.unresolvedUrls}</div>
                                {attachmentDryRunResult.invalidStoragePaths > 0 && (
                                  <div className="text-roman-danger">
                                    Paths inválidos: {attachmentDryRunResult.invalidStoragePaths}
                                  </div>
                                )}
                              </>
                            )}
                            {attachmentApplyResult && (
                              <>
                                <div>Atualizados: {attachmentApplyResult.updatedDocuments}</div>
                                <div>Tokens revogados: {attachmentApplyResult.storage.revokedTokens}</div>
                                <div>Objetos ausentes: {attachmentApplyResult.storage.missingObjects}</div>
                                <div>Falhas no Storage: {attachmentApplyResult.storage.failedObjects}</div>
                              </>
                            )}
                          </div>
                        )}

                        {/* Contador sozinho não permite agir: para sanear é preciso saber QUAIS
                            anexos ficaram de fora. Estes seguem acessíveis pela URL antiga (não
                            são migrados de propósito) — é a lista de trabalho manual. */}
                        {(attachmentDryRunResult?.unresolvedSamples?.length ||
                          attachmentDryRunResult?.invalidStoragePathSamples?.length) ? (
                          <details className="mt-3 rounded-sm border border-roman-border bg-roman-bg/60 p-3 text-xs">
                            <summary className="min-h-11 cursor-pointer font-medium text-roman-text-main">
                              Anexos que NÃO serão migrados (
                              {(attachmentDryRunResult?.unresolvedSamples?.length || 0) +
                                (attachmentDryRunResult?.invalidStoragePathSamples?.length || 0)}
                              ) — exigem saneamento manual
                            </summary>
                            <div className="mt-2 space-y-3">
                              {attachmentDryRunResult?.unresolvedSamples?.length ? (
                                <div>
                                  <div className="font-medium text-roman-text-main">Sem caminho protegido</div>
                                  <p className="mb-1 text-roman-text-sub">
                                    Só existe a URL antiga — removê-la apagaria o único acesso ao arquivo.
                                  </p>
                                  <ul className="list-disc space-y-0.5 pl-4 text-roman-text-sub">
                                    {attachmentDryRunResult.unresolvedSamples.map(item => (
                                      <li key={`${item.location}-${item.kind}`}>
                                        <code className="break-all">{item.location}</code> ({item.kind})
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ) : null}
                              {attachmentDryRunResult?.invalidStoragePathSamples?.length ? (
                                <div>
                                  <div className="font-medium text-roman-danger">Caminho fora do escopo da OS</div>
                                  <p className="mb-1 text-roman-text-sub">
                                    O caminho gravado não pertence à OS do anexo — a URL é preservada e o
                                    arquivo não passa pelo proxy.
                                  </p>
                                  <ul className="list-disc space-y-0.5 pl-4 text-roman-text-sub">
                                    {attachmentDryRunResult.invalidStoragePathSamples.map(item => (
                                      <li key={`${item.ticketId}-${item.path}`}>
                                        <strong>{item.ticketId}</strong>: <code className="break-all">{item.path}</code>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ) : null}
                            </div>
                          </details>
                        ) : null}
                        {(attachmentDryRunResult?.signedUrls ?? 0) > 0 && (
                          <p className="mt-2 text-xs text-roman-primary">
                            Signed URLs encontradas: {attachmentDryRunResult?.signedUrls}. Elas serão removidas dos documentos,
                            mas a revogação externa exige rotação de chave ou migração do objeto.
                          </p>
                        )}
                      </div>
                    </div>

                    {integrationsLoading && (
                      <div className="py-10 text-center text-roman-text-sub flex items-center justify-center gap-3">
                        <Loader2 size={16} className="animate-spin" />
                        Validando integrações...
                      </div>
                    )}

                    {!integrationsLoading && integrationsHealth && (
                      <div className="space-y-5">
                        <EmailHealthView embedded />

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <IntegrationStatusCard title="Firebase Web" check={clientFirebaseCheck} />
                          <IntegrationStatusCard title="Firebase Admin" check={integrationsHealth.checks.firebaseAdmin} />
                          <IntegrationStatusCard title="Auth" check={integrationsHealth.checks.auth} />
                          <IntegrationStatusCard title="Storage" check={integrationsHealth.checks.storage} />
                          <IntegrationStatusCard title="E-mail" check={integrationsHealth.checks.email} />
                        </div>

                        {legacyHealth && (
                          <>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {legacyCards.map(card => (
                                <div key={card.label} className="rounded-xl border border-roman-border bg-roman-bg p-4">
                                  <div className="text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-2">{card.label}</div>
                                  <div className="text-3xl font-serif text-roman-text-main">{card.value}</div>
                                </div>
                              ))}
                            </div>

                            <div className="rounded-xl border border-roman-border bg-roman-bg p-4">
                              <div className="flex items-center gap-2 text-roman-text-main font-medium mb-3">
                                <Database size={16} />
                                Amostras de legado
                              </div>

                              <div className="space-y-3 text-sm text-roman-text-sub">
                                <div>
                                  <div className="font-medium text-roman-text-main">Usuários legados</div>
                                  <div>
                                    {legacyHealth.samples.legacyUsers.length > 0
                                      ? legacyHealth.samples.legacyUsers.map(user => `${user.email} (${user.role})`).join(', ')
                                      : 'Nenhum.'}
                                  </div>
                                </div>

                                <div>
                                  <div className="font-medium text-roman-text-main">Tickets sem catálogo</div>
                                  <div>
                                    {legacyHealth.samples.ticketsMissingCatalog.length > 0
                                      ? legacyHealth.samples.ticketsMissingCatalog.map(ticket => ticket.id).join(', ')
                                      : 'Nenhum.'}
                                  </div>
                                </div>

                                <div>
                                  <div className="font-medium text-roman-text-main">Notificações com time legado</div>
                                  <div>
                                    {legacyHealth.samples.notificationsLegacy.length > 0
                                      ? legacyHealth.samples.notificationsLegacy.map(item => item.id).join(', ')
                                      : 'Nenhuma.'}
                                  </div>
                                </div>

                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {catalogModal && (
        <ModalShell
          isOpen
          onClose={fecharModalDeCatalogo}
          title={tituloDoModal(catalogModal.entity, catalogModal.editando)}
          description={descricaoDoModal(catalogModal.entity, catalogModal.editando)}
          maxWidthClass="max-w-lg"
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={fecharModalDeCatalogo}
                disabled={catalogSavingEntity === catalogModal.entity}
                className="rounded-xl border border-roman-border px-4 py-2 text-sm font-medium text-roman-text-main hover:bg-roman-bg disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (catalogModal.entity === 'macroServices') void handleSaveMacroService();
                  if (catalogModal.entity === 'serviceCatalog') void handleSaveService();
                  if (catalogModal.entity === 'materials') void handleSaveMaterial();
                }}
                disabled={catalogSavingEntity === catalogModal.entity || !nomeDoRascunho(catalogModal.entity).trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-roman-sidebar px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-roman-primary-hover hover:text-roman-on-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {catalogSavingEntity === catalogModal.entity ? <Loader2 size={14} className="animate-spin" /> : null}
                {catalogSavingEntity === catalogModal.entity
                  ? 'Salvando...'
                  : rotuloDoBotaoSalvar(catalogModal.entity, catalogModal.editando)}
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            {catalogError && (
              <div className="rounded-xl border border-roman-danger/35 bg-roman-danger/10 px-3 py-2 text-xs text-roman-danger" role="alert">
                {catalogError}
              </div>
            )}

            <label className="block">
              <span className="mb-1.5 block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub">Nome</span>
              <input
                type="text"
                value={nomeDoRascunho(catalogModal.entity)}
                onChange={event => {
                  const name = event.target.value;
                  if (catalogModal.entity === 'macroServices') setMacroDraft(current => ({ ...current, name }));
                  if (catalogModal.entity === 'serviceCatalog') setServiceDraft(current => ({ ...current, name }));
                  if (catalogModal.entity === 'materials') setMaterialDraft(current => ({ ...current, name }));
                }}
                placeholder="Como aparece nos seletores da OS"
                className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub">Código (opcional)</span>
              <input
                type="text"
                value={codigoDoRascunho(catalogModal.entity)}
                onChange={event => {
                  const code = event.target.value;
                  if (catalogModal.entity === 'macroServices') setMacroDraft(current => ({ ...current, code }));
                  if (catalogModal.entity === 'serviceCatalog') setServiceDraft(current => ({ ...current, code }));
                  if (catalogModal.entity === 'materials') setMaterialDraft(current => ({ ...current, code }));
                }}
                placeholder="Sigla curta, ex.: CIV"
                className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
              />
              {/* ⚠️ Este campo já foi a chave primária calada: todo serviço civil ganhou
                  código "CIV", virou o mesmo id, e cada novo renomeou o anterior — 83
                  itens engolidos. Hoje o servidor desempata sozinho, e a tela diz isso. */}
              <span className="mt-1.5 block text-[11px] text-roman-text-sub">
                Só uma sigla para a lista. Pode repetir entre itens — não é o que identifica o registro.
              </span>
            </label>

            {catalogModal.entity === 'serviceCatalog' && (
              <>
                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub">Macroserviço</span>
                  <select
                    value={serviceDraft.macroServiceId}
                    onChange={event => setServiceDraft(current => ({ ...current, macroServiceId: event.target.value }))}
                    className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                  >
                    <option value="">Selecione o macroserviço</option>
                    {macroServices.map(item => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>

                <div>
                  <span className="mb-1.5 block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub">Materiais sugeridos</span>
                  <div className="max-h-40 space-y-2 overflow-y-auto rounded-xl border border-roman-border bg-roman-surface px-3 py-2">
                    {materials.length === 0 && <span className="text-xs text-roman-text-sub">Nenhum material cadastrado.</span>}
                    {materials.map(item => {
                      const checked = serviceDraft.suggestedMaterialIds.includes(item.id);
                      return (
                        <label key={item.id} className="flex items-center gap-2 text-xs text-roman-text-main">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setServiceDraft(current => ({
                                ...current,
                                suggestedMaterialIds: checked
                                  ? current.suggestedMaterialIds.filter(id => id !== item.id)
                                  : [...current.suggestedMaterialIds, item.id],
                              }))
                            }
                          />
                          {item.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {catalogModal.entity === 'materials' && (
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub">Unidade</span>
                <input
                  type="text"
                  value={materialDraft.unit}
                  onChange={event => setMaterialDraft(current => ({ ...current, unit: event.target.value }))}
                  placeholder="Ex.: m², saco, unidade"
                  className="w-full rounded-xl border border-roman-border bg-roman-surface px-3 py-2 text-sm font-medium text-roman-text-main outline-none focus:border-roman-primary"
                />
              </label>
            )}
          </div>
        </ModalShell>
      )}

      {pendingCatalogDelete && (
        <ModalShell
          isOpen={!!pendingCatalogDelete}
          onClose={() => setPendingCatalogDelete(null)}
          title={
            pendingCatalogDelete.entity === 'regions'
              ? 'Excluir região'
              : pendingCatalogDelete.entity === 'sites'
                ? 'Excluir sede'
                : pendingCatalogDelete.entity === 'macroServices'
                  ? 'Excluir macroserviço'
                  : pendingCatalogDelete.entity === 'serviceCatalog'
                    ? 'Excluir serviço'
                    : 'Excluir material'
          }
          description={`Essa ação remove permanentemente ${pendingCatalogDelete.label}. Se houver vínculo operacional, a exclusão será bloqueada pelo sistema.`}
          maxWidthClass="max-w-lg"
          footer={(
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setPendingCatalogDelete(null)}
                disabled={catalogDeleting}
                className="rounded-full border border-roman-border px-4 py-2 text-sm font-medium text-roman-text-main hover:bg-roman-bg disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleDeleteCatalogItem(pendingCatalogDelete.entity, pendingCatalogDelete.id, pendingCatalogDelete.label)}
                disabled={catalogDeleting}
                className="inline-flex items-center gap-2 rounded-full bg-roman-danger px-5 py-2 text-sm font-semibold text-roman-on-danger hover:bg-roman-danger disabled:cursor-not-allowed disabled:opacity-60"
              >
                {catalogDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {catalogDeleting ? 'Excluindo...' : 'Confirmar exclusão'}
              </button>
            </div>
          )}
        >
          <div className="rounded-xl border border-roman-border bg-roman-bg px-4 py-3 text-sm text-roman-text-sub">
            <strong>Item:</strong> {pendingCatalogDelete.label}
          </div>
        </ModalShell>
      )}
    </>
  );
}
