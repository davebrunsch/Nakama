import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  Download,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X,
} from 'lucide-react';
import type { SafeUser, UserRole } from '../types';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';

interface AuditLogItem {
  id: number;
  username: string;
  action: string;
  success: boolean;
  ip: string;
  device: string;
  detail: string | null;
  createdAt: string;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: 'Connexion réussie',
  LOGIN_FAILED: 'Échec de connexion',
  LOGIN_RATE_LIMITED: 'Tentatives bloquées',
  LOGOUT: 'Déconnexion',
  MFA_ENABLED: 'MFA activée',
  MFA_DISABLED: 'MFA désactivée',
  MFA_RESET: 'MFA réinitialisée',
  PASSWORD_CHANGED: 'Mot de passe modifié',
  SESSIONS_REVOKED: 'Sessions révoquées',
  USER_CREATED: 'Compte créé',
  USER_DELETED: 'Compte supprimé',
};

interface FamilyStats {
  totalSeries: number;
  totalVolumesOwned: number;
  totalVolumesRead: number;
  totalLoans: number;
  overdueLoans: number;
  completedSeries: number;
  byLocation: { PAPA: number; MAMAN: number; SHARED: number };
  byChild: Array<{
    childId: number;
    displayName: string;
    avatarColor: string;
    seriesCount: number;
    volumesOwned: number;
    volumesRead: number;
  }>;
  topPublishers: Array<{ name: string; count: number }>;
  giftBudget: { totalEstimated: number; itemCount: number } | null;
}

const AVATAR_COLORS = [
  { hex: '#6366f1', label: 'Indigo' },
  { hex: '#10b981', label: 'Émeraude' },
  { hex: '#f59e0b', label: 'Ambre' },
  { hex: '#ec4899', label: 'Rose' },
  { hex: '#06b6d4', label: 'Cyan' },
  { hex: '#8b5cf6', label: 'Violet' },
  { hex: '#ef4444', label: 'Rouge' },
];

export function AdminView() {
  const [family, setFamily] = useState<SafeUser[]>([]);
  const [stats, setStats] = useState<FamilyStats | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | 'failures'>('all');
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [adminMsg, setAdminMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [deletingUser, setDeletingUser] = useState<SafeUser | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('CHILD');
  const [newColor, setNewColor] = useState('#10b981');
  const [formMsg, setFormMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const [editingUser, setEditingUser] = useState<SafeUser | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('CHILD');
  const [editColor, setEditColor] = useState('#10b981');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadAudit = useCallback(async (filter: 'all' | 'failures') => {
    setLoadingAudit(true);
    try {
      const qs = filter === 'failures' ? '?filter=failures&limit=40' : '?limit=40';
      const res = await fetch(`/api/users/audit${qs}`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { logs?: AuditLogItem[] };
        if (data.logs) setAuditLogs(data.logs);
      }
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  const loadFamily = useCallback(async () => {
    const [usersRes, statsRes] = await Promise.all([
      fetch('/api/users'),
      fetch('/api/stats'),
    ]);
    if (usersRes.ok) {
      const data = (await usersRes.json()) as { users?: SafeUser[] };
      if (data.users) setFamily(data.users);
    }
    if (statsRes.ok) {
      const sData = (await statsRes.json()) as FamilyStats;
      setStats(sData);
    }
  }, []);

  useEffect(() => {
    void loadFamily();
  }, [loadFamily]);

  useEffect(() => {
    void loadAudit(auditFilter);
  }, [loadAudit, auditFilter]);

  async function handleRevokeSessions(member: SafeUser) {
    setAdminMsg(null);
    const res = await fetch(`/api/users/${member.id}/revoke-sessions`, { method: 'POST' });
    if (res.ok) {
      setAdminMsg({ text: `Sessions de ${member.displayName} déconnectées ✓` });
      void loadAudit(auditFilter);
    } else {
      setAdminMsg({ text: 'Impossible de révoquer les sessions', isError: true });
    }
  }

  async function handleResetMfa(member: SafeUser) {
    setAdminMsg(null);
    const res = await fetch(`/api/users/${member.id}/reset-mfa`, { method: 'POST' });
    if (res.ok) {
      setFamily((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, totpEnabled: false } : m)),
      );
      setAdminMsg({ text: `MFA de ${member.displayName} réinitialisée ✓` });
      void loadAudit(auditFilter);
    } else {
      setAdminMsg({ text: 'Impossible de réinitialiser la MFA', isError: true });
    }
  }

  async function confirmDeleteUser() {
    if (!deletingUser) return;
    const member = deletingUser;
    setDeletingUser(null);
    setAdminMsg(null);
    const res = await fetch(`/api/users/${member.id}`, { method: 'DELETE' });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminMsg({ text: data.error ?? 'Suppression impossible', isError: true });
      return;
    }
    setFamily((prev) => prev.filter((m) => m.id !== member.id));
    setAdminMsg({ text: `Compte ${member.displayName} supprimé` });
    void loadAudit(auditFilter);
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setFormMsg(null);
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: newUsername,
        displayName: newDisplayName,
        password: newPassword,
        role: newRole,
        avatarColor: newColor,
      }),
    });
    const data = (await res.json()) as { user?: SafeUser; error?: string };
    if (!res.ok || !data.user) {
      setFormMsg({ text: data.error ?? 'Erreur lors de la création', isError: true });
      return;
    }
    setFamily((prev) => [...prev, data.user!]);
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword('');
    setFormMsg({ text: `Compte ${data.user.displayName} créé !` });
  }

  function openEditModal(member: SafeUser) {
    setEditingUser(member);
    setEditUsername(member.username);
    setEditDisplayName(member.displayName);
    setEditPassword('');
    setEditRole(member.role);
    setEditColor(member.avatarColor);
    setEditError(null);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    setEditError(null);

    try {
      const res = await fetch(`/api/users/${editingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: editUsername,
          displayName: editDisplayName,
          password: editPassword,
          role: editRole,
          avatarColor: editColor,
        }),
      });
      const data = (await res.json()) as { user?: SafeUser; error?: string };
      if (!res.ok || !data.user) {
        setEditError(data.error ?? 'Impossible de modifier le profil');
        return;
      }

      setFamily((prev) => prev.map((m) => (m.id === data.user!.id ? data.user! : m)));
      setEditingUser(null);
    } catch {
      setEditError('Erreur réseau');
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <section className="space-y-4 pb-8">
      {stats && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-white">Statistiques familiales</h2>
            </div>

            <a
              href="/api/stats/export"
              download
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </a>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">Séries suivies</div>
              <div className="mt-0.5 text-lg font-bold text-white">{stats.totalSeries}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">Tomes possédés</div>
              <div className="mt-0.5 text-lg font-bold text-indigo-400">
                {stats.totalVolumesOwned}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">Tomes lus</div>
              <div className="mt-0.5 text-lg font-bold text-emerald-400">
                {stats.totalVolumesRead}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">Prêts actifs</div>
              <div className="mt-0.5 text-lg font-bold text-amber-400">
                {stats.totalLoans}
                {stats.overdueLoans > 0 && (
                  <span className="ml-1.5 text-xs text-rose-400">({stats.overdueLoans} retard)</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span className="rounded-lg bg-slate-800 px-2.5 py-1">
              Papa : <strong>{stats.byLocation.PAPA}</strong> t.
            </span>
            <span className="rounded-lg bg-slate-800 px-2.5 py-1">
              Maman : <strong>{stats.byLocation.MAMAN}</strong> t.
            </span>
            <span className="rounded-lg bg-slate-800 px-2.5 py-1">
              Partagé : <strong>{stats.byLocation.SHARED}</strong> t.
            </span>
            {stats.giftBudget && stats.giftBudget.totalEstimated > 0 && (
              <span className="rounded-lg bg-purple-500/15 text-purple-200 px-2.5 py-1">
                Budget envies : <strong>{stats.giftBudget.totalEstimated} CHF/€</strong>
              </span>
            )}
          </div>

          {stats.byChild.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {stats.byChild.map((ch) => (
                <div
                  key={ch.childId}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs"
                >
                  <span className="flex items-center gap-2 font-medium text-white">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: ch.avatarColor }}
                    />
                    {ch.displayName}
                  </span>
                  <span className="text-slate-400">
                    {ch.seriesCount} séries • {ch.volumesOwned} t. ({ch.volumesRead} lus)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white">Administration — Comptes</h2>
        </div>

        {adminMsg && (
          <p className={`mt-2 text-xs ${adminMsg.isError ? 'text-rose-400' : 'text-emerald-400'}`}>
            {adminMsg.text}
          </p>
        )}

        <ul className="mt-3 divide-y divide-slate-800">
          {family.map((member) => (
            <li key={member.id} className="flex items-center justify-between py-2.5 text-sm gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="h-3 w-3 rounded-full shrink-0"
                  style={{ backgroundColor: member.avatarColor }}
                />
                <span className="font-medium text-slate-200 truncate">{member.displayName}</span>
                <span className="text-xs text-slate-500 truncate">@{member.username}</span>
                {member.totpEnabled && (
                  <span
                    title="Double authentification (MFA) active"
                    className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300 shrink-0"
                  >
                    <ShieldCheck className="h-2.5 w-2.5" />
                    <span>MFA</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                  {member.role === 'PARENT' ? 'Parent' : 'Enfant'}
                </span>
                <button
                  type="button"
                  onClick={() => openEditModal(member)}
                  title="Modifier"
                  className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                  <span className="hidden sm:inline">Modifier</span>
                </button>
                {member.totpEnabled && (
                  <button
                    type="button"
                    onClick={() => void handleResetMfa(member)}
                    title="Réinitialiser la MFA (en cas de perte du téléphone)"
                    aria-label={`Réinitialiser la MFA de ${member.displayName}`}
                    className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-amber-300 transition-colors cursor-pointer"
                  >
                    <ShieldOff className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRevokeSessions(member)}
                  title="Déconnecter tous les appareils"
                  aria-label={`Déconnecter les appareils de ${member.displayName}`}
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-amber-300 transition-colors cursor-pointer"
                >
                  <LogOut className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingUser(member)}
                  title="Supprimer le compte"
                  aria-label={`Supprimer le compte de ${member.displayName}`}
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <form
        onSubmit={handleCreateUser}
        className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Plus className="h-4 w-4 text-indigo-400" />
          <span>Ajouter un membre</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <input
            type="text"
            required
            placeholder="Identifiant (ex: theo)"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="text"
            required
            placeholder="Prénom (ex: Théo)"
            value={newDisplayName}
            onChange={(e) => setNewDisplayName(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <input
            type="password"
            required
            minLength={6}
            placeholder="Mot de passe (6+ car.)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            aria-label="Rôle du membre"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          >
            <option value="CHILD">Enfant</option>
            <option value="PARENT">Parent</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
          <span className="text-xs text-slate-400">Couleur :</span>
          {AVATAR_COLORS.map((color) => (
            <button
              key={color.hex}
              type="button"
              aria-label={`Couleur ${color.label}`}
              aria-pressed={newColor === color.hex}
              onClick={() => setNewColor(color.hex)}
              className={`h-7 w-7 rounded-full cursor-pointer transition-transform ${
                newColor === color.hex ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-105' : 'opacity-75 hover:opacity-100'
              }`}
              style={{ backgroundColor: color.hex }}
            />
          ))}
        </div>

        {formMsg && (
          <p className={`text-xs ${formMsg.isError ? 'text-rose-400' : 'text-emerald-400'}`}>
            {formMsg.text}
          </p>
        )}

        <button
          type="submit"
          className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
        >
          Créer le compte
        </button>
      </form>

      {/* Security & Login Audit Log */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            <h2 className="text-base font-semibold text-white">Journal de sécurité &amp; connexions</h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAuditFilter('all')}
              aria-pressed={auditFilter === 'all'}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                auditFilter === 'all'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tout
            </button>
            <button
              type="button"
              onClick={() => setAuditFilter('failures')}
              aria-pressed={auditFilter === 'failures'}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                auditFilter === 'failures'
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Échecs
            </button>
            <button
              type="button"
              onClick={() => void loadAudit(auditFilter)}
              aria-label="Rafraîchir le journal"
              title="Rafraîchir"
              className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {auditLogs.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            {auditFilter === 'failures'
              ? 'Aucune tentative échouée enregistrée.'
              : 'Aucun événement enregistré pour le moment.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-800/80 max-h-96 overflow-y-auto pr-1">
            {auditLogs.map((log) => {
              const dt = new Date(log.createdAt);
              const dateLabel = Number.isNaN(dt.getTime())
                ? ''
                : dt.toLocaleString('fr-CH', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

              return (
                <li key={log.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                        log.success ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-200">
                          {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          @{log.username}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                        {log.device} • <span className="font-mono text-slate-500">{log.ip}</span>
                        {log.detail && <span className="text-slate-400"> • {log.detail}</span>}
                      </div>
                    </div>
                  </div>

                  <span className="text-[10px] text-slate-500 font-mono shrink-0">{dateLabel}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editingUser && (
        <ModalShell
          onClose={() => setEditingUser(null)}
          ariaLabel={`Modifier ${editingUser.displayName}`}
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleSaveEdit} className="space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-sm font-bold text-white">
                Modifier {editingUser.displayName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Fermer"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Prénom / Nom affiché</label>
              <input
                type="text"
                required
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Identifiant (login)</label>
              <input
                type="text"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Nouveau mot de passe (laisser vide pour ne pas changer)
              </label>
              <input
                type="password"
                minLength={6}
                placeholder="••••••••"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Rôle</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="CHILD">Enfant</option>
                <option value="PARENT">Parent</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              <span className="text-xs text-slate-400">Couleur :</span>
              {AVATAR_COLORS.map((color) => (
                <button
                  key={color.hex}
                  type="button"
                  aria-label={`Couleur ${color.label}`}
                  aria-pressed={editColor === color.hex}
                  onClick={() => setEditColor(color.hex)}
                  className={`h-7 w-7 rounded-full cursor-pointer transition-transform ${
                    editColor === color.hex ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-105' : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: color.hex }}
                />
              ))}
            </div>

            {editError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {editError}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="flex-1 rounded-xl border border-slate-700 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="flex-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                {savingEdit ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {deletingUser && (
        <ConfirmModal
          title={`Supprimer ${deletingUser.displayName} ?`}
          message={`Le compte @${deletingUser.username} et toute sa bibliothèque associée seront définitivement supprimés.`}
          confirmLabel="Supprimer"
          onConfirm={() => void confirmDeleteUser()}
          onCancel={() => setDeletingUser(null)}
        />
      )}
    </section>
  );
}

