import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, User as UserIcon } from 'lucide-react';
import type { SafeUser } from '../types';
import { NakamaLogo } from './NakamaLogo';

interface AuthScreenProps {
  dbConfigured: boolean;
  needsSetup: boolean;
  reason?: string;
  onAuthenticated: (user: SafeUser) => void;
}

export function AuthScreen({ dbConfigured, needsSetup, reason, onAuthenticated }: AuthScreenProps) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const payload = needsSetup
        ? { username, displayName, password }
        : { username, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as { user?: SafeUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error ?? 'Une erreur est survenue');
        return;
      }

      onAuthenticated(data.user);
    } catch {
      setError('Impossible de contacter le serveur');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative min-h-screen flex items-center justify-center p-4 bg-slate-950 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 h-80 w-80 rounded-full bg-indigo-500/15 blur-3xl"
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-800/90 bg-slate-900/90 p-6 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-950 border border-slate-800 shadow-inner">
            <NakamaLogo className="h-9 w-9" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-white">Nakama</h1>
            <p className="text-xs text-slate-400">Bibliothèque manga familiale</p>
          </div>
        </div>

        {!dbConfigured ? (
          <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            <p className="font-semibold">Base de données MySQL non configurée</p>
            <p className="mt-1 text-xs text-amber-300/90 leading-relaxed">
              Définissez <code className="font-mono bg-slate-900/70 px-1 py-0.5 rounded">DATABASE_URL</code> et{' '}
              <code className="font-mono bg-slate-900/70 px-1 py-0.5 rounded">SESSION_SECRET</code> dans vos variables
              d&apos;environnement Infomaniak (ou <code className="font-mono">.env</code>), puis exécutez{' '}
              <code className="font-mono bg-slate-900/70 px-1 py-0.5 rounded">npm run db:push</code>.
            </p>
            {reason && (
              <p className="mt-2 rounded bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] text-amber-300">
                Détail : {reason}
              </p>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
              {needsSetup ? (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>Création du premier compte Parent</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4 text-indigo-400" />
                  <span>Connexion à votre espace</span>
                </>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Identifiant
              </label>
              <div className="relative">
                <UserIcon className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex: papa"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">
                  Prénom affiché
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="ex: Papa"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Mot de passe {needsSetup && '(8 caractères minimum)'}
              </label>
              <input
                type="password"
                required
                minLength={needsSetup ? 8 : 4}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {loading
                ? 'Chargement...'
                : needsSetup
                  ? 'Créer le compte Parent'
                  : 'Se connecter'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
