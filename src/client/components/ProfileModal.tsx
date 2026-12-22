import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  ShieldCheck,
  ShieldOff,
  User,
  X,
} from 'lucide-react';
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

  // MFA state
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);
  const [mfaMsg, setMfaMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [showDisableMfa, setShowDisableMfa] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');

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

  async function handleStartMfaSetup() {
    setMfaLoading(true);
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/setup', { method: 'POST' });
      const data = (await res.json()) as {
        secret?: string;
        otpauthUrl?: string;
        qrDataUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.secret || (!data.qrDataUrl && !data.otpauthUrl)) {
        setMfaMsg({ text: data.error ?? 'Impossible de démarrer la configuration MFA', isError: true });
        return;
      }
      let qrDataUrl = data.qrDataUrl;
      if (!qrDataUrl && data.otpauthUrl) {
        const QRCode = await import('qrcode');
        qrDataUrl = await QRCode.toDataURL(data.otpauthUrl, {
          width: 220,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
      }
      setMfaSetup({ secret: data.secret, qrDataUrl: qrDataUrl! });
      setMfaCode('');
    } catch {
      setMfaMsg({ text: 'Erreur réseau', isError: true });
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleEnableMfa(e: FormEvent) {
    e.preventDefault();
    setMfaLoading(true);
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: mfaCode }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setMfaMsg({ text: data.error ?? 'Code invalide', isError: true });
        return;
      }
      setMfaSetup(null);
      setMfaCode('');
      setMfaMsg({ text: 'Double authentification activée ✓' });
      onUpdated({ ...user, totpEnabled: true });
    } catch {
      setMfaMsg({ text: 'Erreur réseau', isError: true });
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleDisableMfa(e: FormEvent) {
    e.preventDefault();
    setMfaLoading(true);
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: disablePassword }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setMfaMsg({ text: data.error ?? 'Mot de passe incorrect', isError: true });
        return;
      }
      setShowDisableMfa(false);
      setDisablePassword('');
      setMfaMsg({ text: 'Double authentification désactivée' });
      onUpdated({ ...user, totpEnabled: false });
    } catch {
      setMfaMsg({ text: 'Erreur réseau', isError: true });
    } finally {
      setMfaLoading(false);
    }
  }

  async function copySecret() {
    if (!mfaSetup) return;
    await navigator.clipboard.writeText(mfaSetup.secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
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

        {/* Optional MFA (TOTP) section */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <ShieldCheck
                className={`h-4 w-4 ${user.totpEnabled ? 'text-emerald-400' : 'text-slate-400'}`}
              />
              <span>Double authentification (MFA)</span>
            </div>
            {user.totpEnabled && (
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Active
              </span>
            )}
          </div>

          {mfaMsg && (
            <p className={`text-xs ${mfaMsg.isError ? 'text-rose-400' : 'text-emerald-400'}`}>
              {mfaMsg.text}
            </p>
          )}

          {user.totpEnabled ? (
            showDisableMfa ? (
              <form onSubmit={handleDisableMfa} className="space-y-2">
                <input
                  type="password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Confirmez votre mot de passe"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDisableMfa(false);
                      setDisablePassword('');
                    }}
                    className="flex-1 rounded-lg border border-slate-700 py-1.5 text-xs text-slate-300 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={mfaLoading}
                    className="flex-1 rounded-lg bg-rose-600 hover:bg-rose-500 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    Confirmer
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowDisableMfa(true)}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
              >
                <ShieldOff className="h-3.5 w-3.5" />
                <span>Désactiver la MFA</span>
              </button>
            )
          ) : mfaSetup ? (
            <form onSubmit={handleEnableMfa} className="space-y-3">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Scannez ce QR code avec <strong>Apple Mots de passe</strong>,{' '}
                <strong>Google Authenticator</strong> ou <strong>1Password</strong>, puis saisissez
                le code à 6 chiffres.
              </p>
              <div className="flex justify-center">
                <img
                  src={mfaSetup.qrDataUrl}
                  alt="QR code MFA Nakama"
                  className="h-44 w-44 rounded-xl bg-white p-2 shadow"
                />
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5">
                <code className="flex-1 truncate font-mono text-[11px] text-slate-300">
                  {mfaSetup.secret}
                </code>
                <button
                  type="button"
                  onClick={() => void copySecret()}
                  aria-label="Copier la clé secrète"
                  className="rounded p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  {copiedSecret ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="Code 6 chiffres"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-center font-mono text-sm tracking-widest text-white focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={mfaLoading || mfaCode.length < 6}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  Valider
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Protégez votre compte avec un code à 6 chiffres (recommandé pour les Parents).
              </p>
              <button
                type="button"
                disabled={mfaLoading}
                onClick={() => void handleStartMfaSetup()}
                className="w-full rounded-lg border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 py-2 text-xs font-semibold text-indigo-300 transition-colors cursor-pointer"
              >
                {mfaLoading ? 'Génération...' : 'Configurer avec un QR code'}
              </button>
            </div>
          )}
        </div>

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


