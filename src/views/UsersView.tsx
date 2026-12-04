import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Plus, Trash2 } from 'lucide-react';
import { fetchCatalog, type CatalogRegion, type CatalogSite } from '../services/catalogApi';
import { createUser, deleteUser, type DirectoryUser, fetchUsers, updateUser } from '../services/directoryApi';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/ui/EmptyState';
import { ModalShell } from '../components/ui/ModalShell';
import { mensagemDeErro } from '../utils/errorMessage';
type UserStatus = 'Ativo' | 'Inativo';
type UserRole = 'Admin' | 'Gestor' | 'Usuario';

type UserForm = {
  id?: string;
  name: string;
  // '' = o cadastro veio com um papel que não existe mais (ver `papelDesconhecido`).
  role: UserRole | '';
  /** O papel gravado que a tela não reconhece (ex.: 'Diretor', aposentado em 04/12/2026). */
  papelDesconhecido: string | null;
  email: string;
  status: UserStatus;
  regionIds: string[];
  siteIds: string[];
  avisoDeChuva: boolean;
};

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; description: string }> = [
  { value: 'Admin', label: 'Admin', description: 'Acesso administrativo amplo ao sistema.' },
  { value: 'Gestor', label: 'Gestor', description: 'Gerencia OS e catálogo técnico, sem acessos administrativos sensíveis.' },
  { value: 'Usuario', label: 'Usuário', description: 'Acesso operacional restrito às sedes vinculadas.' },
];

const EMPTY_FORM: UserForm = {
  name: '',
  role: 'Usuario',
  papelDesconhecido: null,
  email: '',
  status: 'Ativo',
  regionIds: [],
  siteIds: [],
  avisoDeChuva: false,
};

function isDeliverableEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

function normalizeUserForm(user: DirectoryUser): UserForm {
  // ⚠️ Papel desconhecido NÃO vira 'Usuario' calado (R7 do seguranca, 04/12/2026): o
  // Admin salvaria outra coisa sem perceber. O campo fica vazio, com aviso, e o botão
  // de salvar só acende quando alguém escolhe um papel de verdade.
  const conhecido = ROLE_OPTIONS.some(option => option.value === user.role);
  return {
    id: user.id,
    name: user.name,
    role: conhecido ? (user.role as UserRole) : '',
    papelDesconhecido: conhecido ? null : String(user.role ?? ''),
    email: user.email,
    status: user.status === 'Inativo' ? 'Inativo' : 'Ativo',
    regionIds: user.regionIds || [],
    siteIds: user.siteIds || [],
    avisoDeChuva: user.avisoDeChuva === true,
  };
}

export function UsersView({ embedded = false }: { embedded?: boolean }) {
  const { currentUser } = useApp();
  const canAccess = currentUser?.role === 'Admin';
  const canManageUsers = canAccess;
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [regions, setRegions] = useState<CatalogRegion[]>([]);
  const [sites, setSites] = useState<CatalogSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<UserForm>(EMPTY_FORM);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<DirectoryUser | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  // ⚠️ O erro de salvar mora DENTRO do modal (03/12/2026, achado A-UI do `auditor`): no
  // `feedback` da página ele ficava atrás do fundo escuro, e o Admin via o modal parado
  // sem saber que o servidor recusou (o 409 do e-mail de um colega, por exemplo).
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [remoteUsers, catalog] = await Promise.all([fetchUsers(), fetchCatalog()]);
        if (!cancelled) {
          setUsers(remoteUsers);
          setRegions(catalog.regions);
          setSites(catalog.sites);
        }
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

  const regionMap = useMemo(() => new Map(regions.map(region => [region.id, region])), [regions]);
  const siteMap = useMemo(() => new Map(sites.map(site => [site.id, site])), [sites]);
  const userStats = useMemo(
    () => ({
      total: users.length,
      active: users.filter(user => user.status === 'Ativo').length,
      inactive: users.filter(user => user.status === 'Inativo').length,
      multiSite: users.filter(user => (user.siteIds || []).length > 1).length,
    }),
    [users]
  );

  const filteredSites = useMemo(() => {
    if (form.regionIds.length === 0) return [];
    return sites.filter(site => form.regionIds.includes(site.regionId));
  }, [form.regionIds, sites]);

  const openNew = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalError(null);
    setModalOpen(true);
  };

  const openEdit = (user: DirectoryUser) => {
    setEditingId(user.id);
    setForm(normalizeUserForm(user));
    setModalError(null);
    setModalOpen(true);
  };

  const toggleRegion = (regionId: string) => {
    setForm(current => {
      const hasRegion = current.regionIds.includes(regionId);
      const nextRegionIds = hasRegion ? current.regionIds.filter(id => id !== regionId) : [...current.regionIds, regionId];
      const nextSiteIds = current.siteIds.filter(siteId => {
        const site = siteMap.get(siteId);
        return site ? nextRegionIds.includes(site.regionId) : false;
      });
      return { ...current, regionIds: nextRegionIds, siteIds: nextSiteIds };
    });
  };

  const toggleSite = (siteId: string) => {
    setForm(current => {
      const site = siteMap.get(siteId);
      if (!site) return current;
      const hasSite = current.siteIds.includes(siteId);
      const nextSiteIds = hasSite ? current.siteIds.filter(id => id !== siteId) : [...current.siteIds, siteId];
      const nextRegionIds = current.regionIds.includes(site.regionId) ? current.regionIds : [...current.regionIds, site.regionId];
      return { ...current, regionIds: nextRegionIds, siteIds: nextSiteIds };
    });
  };

  const handleSave = async () => {
    if (!canManageUsers) return;
    if (!form.name.trim() || !form.email.trim() || !form.role.trim()) return;
    if (!isDeliverableEmail(form.email)) {
      setModalError('Informe um e-mail completo, com domínio válido. Exemplo: nome@empresa.com.br. E-mails como usuario@px não recebem convite de senha.');
      return;
    }

    const payload: DirectoryUser = {
      // Cadastro novo vai sem id: quem gera é o servidor (03/12/2026). A parte local do
      // e-mail colidia (`joao@a` × `joao@b`) e o POST virava troca do e-mail do outro.
      id: form.id || '',
      name: form.name.trim(),
      role: form.role,
      email: form.email.trim().toLowerCase(),
      status: form.status,
      regionIds: form.regionIds,
      siteIds: form.siteIds,
      active: form.status === 'Ativo',
      avisoDeChuva: form.avisoDeChuva,
    };

    setSaving(true);
    setFeedback(null);
    setModalError(null);
    try {
      if (editingId) {
        const anterior = users.find(user => user.id === editingId);
        const emailMudou =
          !!anterior && anterior.email.trim().toLowerCase() !== String(payload.email || '').trim().toLowerCase();
        const result = await updateUser(editingId, payload);
        if (result?.authUid) payload.authUid = result.authUid as string;
        setUsers(prev => prev.map(user => (user.id === editingId ? { ...user, ...payload } : user)));
        // Trocar o e-mail invalida a senha antiga e manda um código novo (12/2026): o
        // servidor só devolve `passwordEmailSent` nesse caso.
        if (result?.passwordEmailSent === true) {
          setFeedback({ type: 'success', text: 'Usuário atualizado. Como o e-mail mudou, a senha antiga deixou de valer e um código novo foi enviado (vale 48 horas).' });
        } else if (result?.passwordEmailSent === false) {
          setFeedback({ type: 'warning', text: `Usuário atualizado, mas o código novo não foi enviado: ${result?.passwordEmailError || 'falha desconhecida'}. A pessoa pode pedir outro no "Esqueci minha senha" do login.` });
        } else if (emailMudou) {
          // Cadastro inativo: o servidor invalida a senha e não manda código (auditor A2).
          setFeedback({ type: 'warning', text: 'Usuário atualizado. Como o e-mail mudou, a senha antiga deixou de valer. O cadastro está inativo, então nenhum código foi enviado: ao reativar, a pessoa pede um no "Esqueci minha senha" do login.' });
        } else {
          setFeedback({ type: 'success', text: 'Usuário atualizado com sucesso.' });
        }
      } else {
        const result = await createUser(payload);
        // O id da lista É o do servidor: editar logo depois mandaria o PATCH para o id certo.
        if (result?.id) payload.id = result.id;
        if (result?.authUid) payload.authUid = result.authUid as string;
        setUsers(prev => [...prev, payload].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
        if (result?.passwordEmailSent) {
          setFeedback({
            type: 'success',
            text: 'Usuário criado. O código de acesso foi enviado para o e-mail dele e vale 48 horas.',
          });
        } else if (payload.status === 'Ativo') {
          setFeedback({
            type: 'warning',
            text: `Usuário criado, mas o código de acesso não foi enviado: ${result?.passwordEmailError || 'falha desconhecida'}. A pessoa pode pedir outro no "Esqueci minha senha" do login.`,
          });
        } else {
          setFeedback({
            type: 'warning',
            text: 'Usuário criado como inativo. O código de acesso não foi enviado.',
          });
        }
      }
      setModalOpen(false);
      setForm(EMPTY_FORM);
      setEditingId(null);
    } catch (error) {
      // O modal fica aberto com o que foi digitado: o Admin corrige e salva de novo.
      setModalError(mensagemDeErro(error, 'Não foi possível salvar o usuário.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (user: DirectoryUser) => {
    if (!canManageUsers) return;
    setSaving(true);
    try {
      await deleteUser(user.id);
      setUsers(prev => prev.filter(item => item.id !== user.id));
      if (editingId === user.id) {
        setModalOpen(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
      }
    } finally {
      setSaving(false);
      setPendingDeleteUser(null);
    }
  };

  if (!canAccess) {
    return (
      <div className={embedded ? '' : 'flex-1 overflow-y-auto bg-roman-bg p-4 md:p-5 xl:p-6 2xl:p-8'}>
        <div className={embedded ? '' : 'max-w-4xl mx-auto min-h-[60vh]'}>
          <EmptyState icon={Plus} title="Acesso restrito" description="A administração de usuários está disponível apenas para perfis Admin." />
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? '' : 'flex-1 overflow-y-auto bg-roman-bg p-4 md:p-5 xl:p-6 2xl:p-8'}>
      <div className={embedded ? '' : 'max-w-6xl mx-auto'}>
        <header className="mb-8 flex flex-col gap-4 border-b border-roman-border pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className={`${embedded ? 'text-2xl' : 'text-3xl'} font-serif font-medium text-roman-text-main mb-2`}>Usuários</h1>
            <p className="text-roman-text-sub font-serif italic">Controle de acesso por perfil, região e sede vinculada.</p>
          </div>
          <button onClick={openNew} disabled={!canManageUsers} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-roman-sidebar px-4 py-2 text-sm font-medium text-white hover:text-roman-on-primary transition-colors hover:bg-roman-primary-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
            <Plus size={16} /> Novo Usuário
          </button>
        </header>
        {feedback && (
          <div
            className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
              feedback.type === 'success'
                ? 'border-roman-success/35 bg-roman-success/12 text-roman-success'
                : feedback.type === 'warning'
                  ? 'border-roman-primary/35 bg-roman-primary/12 text-roman-text-main'
                  : 'border-roman-danger/35 bg-roman-danger/12 text-roman-danger'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className={`bg-roman-surface border border-roman-border overflow-hidden ${embedded ? 'rounded-xl shadow-sm' : 'rounded-sm shadow-sm'}`}>
          {loading ? (
            <div className="p-10 text-center text-roman-text-sub flex items-center justify-center gap-3">
              <Loader2 size={16} className="animate-spin" />
              Carregando usuários...
            </div>
          ) : (
            embedded ? (
              <div className="space-y-5 bg-roman-bg p-6">
                <div className="grid gap-3 md:grid-cols-4">
                  <div className="rounded-xl border border-roman-border bg-roman-surface px-4 py-4">
                    <div className="text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Total</div>
                    <div className="mt-2 text-2xl font-serif text-roman-text-main">{userStats.total}</div>
                  </div>
                  <div className="rounded-xl border border-roman-success/35 bg-roman-surface px-4 py-4">
                    <div className="text-[11px] uppercase tracking-[0.24em] text-roman-success">Ativos</div>
                    <div className="mt-2 text-2xl font-serif text-roman-success">{userStats.active}</div>
                  </div>
                  <div className="rounded-xl border border-roman-border bg-roman-surface px-4 py-4">
                    <div className="text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Inativos</div>
                    <div className="mt-2 text-2xl font-serif text-roman-text-main">{userStats.inactive}</div>
                  </div>
                  <div className="rounded-xl border border-roman-border bg-roman-surface px-4 py-4">
                    <div className="text-[11px] uppercase tracking-[0.24em] text-roman-text-sub">Multissede</div>
                    <div className="mt-2 text-2xl font-serif text-roman-text-sub">{userStats.multiSite}</div>
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-roman-border bg-roman-surface">
                  <div className="flex items-center justify-between gap-4 border-b border-roman-border px-5 py-4">
                    <div>
                      <div className="text-sm font-medium text-roman-text-main">Base de acessos</div>
                      <div className="mt-1 text-xs text-roman-text-sub">Lista administrativa com vínculo territorial e status operacional.</div>
                    </div>
                    <div className="rounded-full border border-roman-border bg-roman-bg px-3 py-1 text-xs font-medium text-roman-text-sub">
                      {users.length} registro(s)
                    </div>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1.5fr)_140px_minmax(0,1.2fr)_150px_160px] gap-4 border-b border-roman-border bg-roman-bg px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-roman-text-sub">
                    <div>Usuário</div>
                    <div>Papel</div>
                    <div>Região / Sedes</div>
                    <div>Status</div>
                    <div className="text-right">Ações</div>
                  </div>
                  <div className="divide-y divide-roman-border">
                  {users.length === 0 && (
                    <div className="px-5 py-10 text-center text-sm text-roman-text-sub">
                      Nenhum usuário cadastrado até o momento.
                    </div>
                  )}
                  {users.map(user => {
                    const userRegions = (user.regionIds || []).map(regionId => regionMap.get(regionId)?.code || regionId).filter(Boolean);
                    const userSites = (user.siteIds || []).map(siteId => siteMap.get(siteId)?.code || siteId).filter(Boolean);
                    return (
                      <div key={user.id} className="grid grid-cols-[minmax(0,1.5fr)_140px_minmax(0,1.2fr)_150px_160px] gap-4 px-5 py-4 text-sm hover:bg-roman-bg/70">
                        <div className="min-w-0">
                          <div className="font-semibold text-roman-text-main">{user.name}</div>
                          <p className="mt-1 break-all text-roman-text-sub">{user.email}</p>
                        </div>
                        <div className="flex items-start">
                          <span className="rounded-full border border-roman-border bg-roman-bg px-3 py-1 text-xs font-medium text-roman-text-main">{user.role || '-'}</span>
                        </div>
                        <div className="text-roman-text-sub">
                          <div>{userRegions.length > 0 ? userRegions.join(', ') : 'Sem região vinculada'}</div>
                          <div className="mt-1 text-xs">{userSites.length > 0 ? userSites.join(', ') : 'Nenhuma sede vinculada'}</div>
                        </div>
                        <div className="flex items-start">
                          <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${user.status === 'Ativo' ? 'bg-roman-success/12 text-roman-success' : 'bg-roman-bg text-roman-text-sub'}`}>
                            {user.status}
                          </span>
                        </div>
                        <div className="flex items-start justify-end gap-3">
                          <button onClick={() => openEdit(user)} disabled={!canManageUsers} className="inline-flex min-h-6 items-center text-sm font-medium text-roman-primary hover:underline disabled:opacity-50 disabled:no-underline">
                            Editar
                          </button>
                          <button onClick={() => setPendingDeleteUser(user)} disabled={!canManageUsers || saving} className="inline-flex min-h-6 items-center gap-1 text-sm font-medium text-roman-danger hover:text-roman-danger disabled:opacity-50">
                            <Trash2 size={14} />
                            Excluir
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse text-left">
                  <thead>
                    <tr className="bg-roman-bg/50 border-b border-roman-border">
                      <th className="p-4 text-[11px] font-serif uppercase tracking-widest text-roman-text-sub font-semibold">Nome</th>
                      <th className="p-4 text-[11px] font-serif uppercase tracking-widest text-roman-text-sub font-semibold">Papel</th>
                      <th className="p-4 text-[11px] font-serif uppercase tracking-widest text-roman-text-sub font-semibold">E-mail</th>
                      <th className="p-4 text-[11px] font-serif uppercase tracking-widest text-roman-text-sub font-semibold">Região / Sedes</th>
                      <th className="p-4 text-[11px] font-serif uppercase tracking-widest text-roman-text-sub font-semibold">Status</th>
                      <th className="p-4 text-[11px] font-serif uppercase tracking-widest text-roman-text-sub font-semibold text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map(user => {
                      const userRegions = (user.regionIds || []).map(regionId => regionMap.get(regionId)?.code || regionId).filter(Boolean);
                      const userSites = (user.siteIds || []).map(siteId => siteMap.get(siteId)?.code || siteId).filter(Boolean);
                      return (
                        <tr key={user.id} className="border-b border-roman-border hover:bg-roman-bg/50 transition-colors align-top">
                          <td className="p-4 font-medium text-roman-text-main">{user.name}</td>
                          <td className="p-4 text-roman-text-sub">{user.role || '-'}</td>
                          <td className="p-4 text-roman-text-sub">{user.email}</td>
                          <td className="p-4 text-roman-text-sub">
                            <div className="space-y-1">
                              <div>{userRegions.length > 0 ? userRegions.join(', ') : '-'}</div>
                              <div className="text-xs text-roman-text-sub">{userSites.length > 0 ? userSites.join(', ') : 'Nenhuma sede vinculada'}</div>
                            </div>
                          </td>
                          <td className="p-4">
                            <span className={`px-2 py-1 rounded-sm text-xs font-medium ${user.status === 'Ativo' ? 'bg-roman-success/12 text-roman-success border border-roman-success/35' : 'bg-roman-bg text-roman-text-sub border border-roman-border'}`}>
                              {user.status}
                            </span>
                          </td>
                          <td className="p-4 text-right">
                            <div className="inline-flex items-center gap-3">
                              <button onClick={() => openEdit(user)} disabled={!canManageUsers} className="text-roman-primary hover:underline font-medium text-sm disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed">
                                Editar
                              </button>
                              <button onClick={() => void handleDelete(user)} disabled={!canManageUsers || saving} className="inline-flex items-center gap-1 text-roman-danger hover:text-roman-danger font-medium text-sm disabled:opacity-50 disabled:cursor-not-allowed">
                                <Trash2 size={14} />
                                Excluir
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      </div>

      {modalOpen && (
        <ModalShell
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editingId ? 'Editar usuário' : 'Novo usuário'}
          description={editingId ? 'Atualize papel e escopo territorial. A senha é só da pessoa: se ela esqueceu, pede um código no login.' : 'Cadastre o usuário com papel e escopo territorial. O sistema envia por e-mail um código para ele criar a própria senha.'}
          maxWidthClass="max-w-3xl"
          footer={(
            <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
              <button onClick={() => setModalOpen(false)} className="rounded-xl border border-roman-border px-4 py-2 text-sm font-medium text-roman-text-main transition-colors hover:bg-roman-bg">
                Cancelar
              </button>
              <button onClick={() => void handleSave()} disabled={saving || !form.name.trim() || !form.email.trim() || !form.role.trim()} className="flex items-center gap-2 rounded-xl bg-roman-sidebar px-5 py-2 text-sm font-medium text-white hover:text-roman-on-primary transition-colors hover:bg-roman-primary-hover disabled:cursor-not-allowed disabled:opacity-50">
                {saving ? <Loader2 size={16} className="animate-spin" /> : null}
                {editingId ? 'Salvar alterações' : 'Criar usuário'}
              </button>
            </div>
          )}
        >
            <div className="space-y-6">
              {modalError && (
                <div role="alert" className="rounded-xl border border-roman-danger/35 bg-roman-danger/12 px-4 py-3 text-sm text-roman-danger">
                  {modalError}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-1.5">Nome</label>
                  <input type="text" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} className="w-full rounded-xl border border-roman-border bg-roman-bg px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary" />
                </div>
                <div>
                  <label className="block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-1.5">E-mail</label>
                  <input type="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} className="w-full rounded-xl border border-roman-border bg-roman-bg px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-1.5">Papel</label>
                  <select
                    value={form.role}
                    onChange={event => setForm(current => ({ ...current, role: event.target.value as UserRole }))}
                    aria-label="Papel"
                    aria-invalid={form.role === '' || undefined}
                    aria-describedby={form.role === '' ? 'papel-desconhecido' : undefined}
                    className="w-full rounded-xl border border-roman-border bg-roman-bg px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary"
                  >
                    {form.role === '' && <option value="" disabled>Escolha um papel</option>}
                    {ROLE_OPTIONS.map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  {form.role === '' ? (
                    <p id="papel-desconhecido" className="mt-2 rounded-lg border border-roman-primary/35 bg-roman-primary/12 px-3 py-2 text-xs text-roman-text-main">
                      O papel “{form.papelDesconhecido || '(vazio)'}” não existe mais: escolha um papel para salvar.
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-roman-text-sub font-serif italic">{ROLE_OPTIONS.find(option => option.value === form.role)?.description}</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-1.5">Status</label>
                  <select value={form.status} onChange={event => setForm(current => ({ ...current, status: event.target.value as UserStatus }))} className="w-full rounded-xl border border-roman-border bg-roman-bg px-3 py-2 text-sm text-roman-text-main outline-none focus:border-roman-primary">
                    <option value="Ativo">Ativo</option>
                    <option value="Inativo">Inativo</option>
                  </select>
                </div>
              </div>

              {/* O AVISO DE CHUVA SAIU DA VARIÁVEL DE AMBIENTE.
                  Antes o destinatário era `RAIN_ALERT_TO` na Vercel: trocar quem
                  recebe exigia mexer em configuração de deploy e publicar de novo —
                  quem administra o sistema não tinha como fazer sozinho. */}
              <label className="flex cursor-pointer items-start gap-3 rounded-sm border border-roman-border bg-roman-bg px-3 py-3 transition-colors hover:border-roman-primary/50">
                <input
                  type="checkbox"
                  checked={form.avisoDeChuva}
                  onChange={event => setForm(current => ({ ...current, avisoDeChuva: event.target.checked }))}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-roman-primary"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-roman-text-main">Recebe o aviso de chuva</span>
                  <span className="block text-xs text-roman-text-sub">
                    Um e-mail quando começa a chover em Fortaleza, para conferir goteiras. Chega a qualquer hora,
                    inclusive de madrugada — só marque para quem quer ser avisado assim.
                  </span>
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-2">Regiões</label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {regions.map(region => {
                    const checked = form.regionIds.includes(region.id);
                    return (
                      <button key={region.id} type="button" onClick={() => toggleRegion(region.id)} className={`border rounded-sm px-3 py-3 text-left transition-colors ${checked ? 'border-roman-primary bg-roman-primary/10' : 'border-roman-border bg-roman-bg hover:border-roman-primary/50'}`}>
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-medium text-roman-text-main">{region.name}</div>
                            <div className="text-xs text-roman-text-sub">{region.code}</div>
                          </div>
                          {checked && <Check size={16} className="text-roman-primary" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-serif uppercase tracking-widest text-roman-text-sub mb-2">Sedes</label>
                {form.regionIds.length === 0 ? (
                  <div className="border border-dashed border-roman-border rounded-sm p-4 text-sm text-roman-text-sub font-serif italic">Selecione ao menos uma região para vincular as sedes.</div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredSites.map(site => {
                      const checked = form.siteIds.includes(site.id);
                      return (
                        <button key={site.id} type="button" onClick={() => toggleSite(site.id)} className={`border rounded-sm px-3 py-3 text-left transition-colors ${checked ? 'border-roman-primary bg-roman-primary/10' : 'border-roman-border bg-roman-bg hover:border-roman-primary/50'}`}>
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="text-sm font-medium text-roman-text-main">{site.name}</div>
                              <div className="text-xs text-roman-text-sub">{site.code} · {regionMap.get(site.regionId)?.code || site.regionId}</div>
                            </div>
                            {checked && <Check size={16} className="text-roman-primary" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
        </ModalShell>
      )}

      {pendingDeleteUser && (
        <ModalShell
          isOpen={!!pendingDeleteUser}
          onClose={() => setPendingDeleteUser(null)}
          title="Excluir usuário"
          description={`Essa ação remove o cadastro de ${pendingDeleteUser.name} e também tenta remover o acesso no Firebase Auth.`}
          maxWidthClass="max-w-lg"
          footer={(
            <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
              <button onClick={() => setPendingDeleteUser(null)} className="rounded-full border border-roman-border px-4 py-2 text-sm font-medium text-roman-text-main hover:bg-roman-bg">
                Cancelar
              </button>
              <button onClick={() => void handleDelete(pendingDeleteUser)} disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-roman-danger px-5 py-2 text-sm font-semibold text-roman-on-danger hover:bg-roman-danger disabled:opacity-60">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                Excluir usuário
              </button>
            </div>
          )}
        >
          <div className="rounded-xl border border-roman-border bg-roman-bg px-4 py-3 text-sm text-roman-text-sub">
            <div><strong>Nome:</strong> {pendingDeleteUser.name}</div>
            <div><strong>E-mail:</strong> {pendingDeleteUser.email}</div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
