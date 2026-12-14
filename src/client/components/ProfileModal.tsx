import { useState, type FormEvent } from 'react';
import { KeyRound, LogOut, User, X } from 'lucide-react';
import type { SafeUser } from '../types';
import { ModalShell } from './ModalShell';

const AVATAR_COLORS = [
  { hex: '#6366f1', label: 'Indigo' },
  { hex: '#10b981', label: 'Émeraude' },
  { hex: '#f59e0b', label: 'Ambre' },
  { hex: '#ec4899', label: 'Rose' },
  { hex: '#06b6d4', label: 'Cyan' },
  { hex: '#8b5cf6', label: 'Violet' },
  { hex: '#ef4444', label: 'Rouge' },
];

interface ProfileModalProps {
  user: SafeUser;
  onClose: () => void;
  onUpdated: (updated: SafeUser) => void;
  onLogout: () => void;
}

export function ProfileModal({ user, onClose, onUpdated, onLogout }: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: displayName.trim(),
          avatarColor,
          ...(password ? { password } : {}),
        }),
      });
      const data = (await res.json()) as { user?: SafeUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error ?? 'Impossible de mettre à jour le profil');
        return;
      }
      onUpdated(data.user);
      onClose();
    } catch {
      setError('Erreur réseau');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} ariaLabel="Mon profil" maxWidthClass="max-w-sm">
      <div className="space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <User className="h-4 w-4 text-indigo-400" />
            <span>Mon profil</span>
            <span className="text-xs font-normal text-slate-400">@{user.username}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="profile-displayname" className="block text-xs text-slate-400 mb-1">
              Nom affiché
            </label>
            <input
              id="profile-displayname"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-2">Couleur de l’avatar</label>
            <div className="flex flex-wrap items-center gap-2.5">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  aria-label={`Couleur ${c.label}`}
                  aria-pressed={avatarColor === c.hex}
                  onClick={() => setAvatarColor(c.hex)}
                  className={`h-7 w-7 rounded-full transition-transform cursor-pointer ${
                    avatarColor === c.hex
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-105'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-password"
              className="flex items-center gap-1.5 text-xs text-slate-400 mb-1"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Nouveau mot de passe (optionnel)</span>
            </label>
            <input
              id="profile-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Laisser vide pour conserver l'actuel"
              minLength={6}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-700 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>

        <div className="border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/15 py-2 text-xs font-semibold text-rose-300 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Se déconnecter</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

