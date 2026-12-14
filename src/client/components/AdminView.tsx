import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Shield, X } from 'lucide-react';
import type { SafeUser, UserRole } from '../types';

const AVATAR_COLORS = [
  '#6366f1', // Indigo
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#8b5cf6', // Violet
  '#ef4444', // Red
];

export function AdminView() {
  const [family, setFamily] = useState<SafeUser[]>([]);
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

  const loadFamily = useCallback(async () => {
    const res = await fetch('/api/users');
    if (!res.ok) return;
    const data = (await res.json()) as { users?: SafeUser[] };
    if (data.users) setFamily(data.users);
  }, []);

  useEffect(() => {
    void loadFamily();
  }, [loadFamily]);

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
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white">Administration — Comptes</h2>
        </div>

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
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                  {member.role === 'PARENT' ? 'Parent' : 'Enfant'}
                </span>
                <button
                  type="button"
                  onClick={() => openEditModal(member)}
                  className="flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                  <span>Modifier</span>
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
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          >
            <option value="CHILD">Enfant</option>
            <option value="PARENT">Parent</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">Couleur :</span>
          {AVATAR_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => setNewColor(color)}
              className={`h-5 w-5 rounded-full cursor-pointer transition-transform ${
                newColor === color ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
              }`}
              style={{ backgroundColor: color }}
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
          className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2 text-sm font-semibold text-white cursor-pointer"
        >
          Créer le compte
        </button>
      </form>

      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-sm font-bold text-white">
                Modifier {editingUser.displayName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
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

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Couleur :</span>
              {AVATAR_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setEditColor(color)}
                  className={`h-5 w-5 rounded-full cursor-pointer transition-transform ${
                    editColor === color ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: color }}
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
                className="flex-1 rounded-xl border border-slate-700 py-2 text-xs font-medium text-slate-300 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="flex-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {savingEdit ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
