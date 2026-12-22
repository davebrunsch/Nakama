import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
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
  const [showPassword, setShowPassword] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState<{
    token: string;
    displayName: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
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

      const data = (await res.json()) as {
        user?: SafeUser;
        mfaRequired?: boolean;
        mfaToken?: string;
        displayName?: string;
        error?: string;
      };

      if (res.ok && data.mfaRequired && data.mfaToken) {
        setMfaChallenge({
          token: data.mfaToken,
          displayName: data.displayName ?? username,
        });
        setMfaCode('');
        return;
      }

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

  async function handleMfaSubmit(e: FormEvent) {
    e.preventDefault();
    if (!mfaChallenge) return;
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaToken: mfaChallenge.token, code: mfaCode }),
      });

      const data = (await res.json()) as { user?: SafeUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error ?? 'Code invalide');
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
    <main className="min-h-screen bg-slate-950 text-slate-100 lg:grid lg:grid-cols-12">
      {/* Desktop editorial showcase */}
      <section
        aria-hidden="true"
        className="relative hidden lg:col-span-7 lg:flex flex-col justify-between overflow-hidden bg-slate-900 p-10 xl:p-14"
      >
        <img
          src="/login-hero.webp"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-center scale-[1.01]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/35 to-slate-950/25" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/20 via-transparent to-slate-950/85" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-950/75 border border-white/10 backdrop-blur-md shadow-lg">
              <NakamaLogo className="h-7 w-7" />
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-lg font-bold tracking-tight text-white">
                  Nakama
                </span>
                <span className="text-xs font-medium text-amber-200/75 tracking-widest">
                  仲間
                </span>
              </div>
              <p className="text-[11px] text-slate-300/80">Bibliothèque manga familiale</p>
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <div className="space-y-3">
            <h2 className="font-display text-3xl xl:text-4xl font-bold tracking-tight text-white leading-[1.12]">
              La bibliothèque manga de toute la famille.
            </h2>
            <p className="text-sm text-slate-300/90 leading-relaxed">
              Suivez chaque tome entre deux maisons, vérifiez en librairie d&apos;un scan et
              préparez vos cadeaux sans jamais faire de doublon.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-5 border-t border-white/10 pt-5">
            <div>
              <div className="text-xs font-semibold text-white">Scan ISBN-13</div>
              <div className="mt-0.5 text-[11px] text-slate-400">En rayon &amp; en rafale</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-white">2 maisons</div>
              <div className="mt-0.5 text-[11px] text-slate-400">Chez Papa &amp; Maman</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-white">Mode secret</div>
              <div className="mt-0.5 text-[11px] text-slate-400">Cadeaux sans spoiler</div>
            </div>
          </div>
        </div>
      </section>

      {/* Right auth panel (and full mobile layout) */}
      <section className="relative flex min-h-screen flex-col lg:col-span-5 lg:justify-center bg-slate-950">
        {/* Mobile editorial hero banner */}
        <div className="relative h-56 sm:h-64 w-full overflow-hidden lg:hidden">
          <img
            src="/login-hero.webp"
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover object-[center_62%]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/45 to-slate-950/20" />
          <div className="absolute inset-x-0 bottom-0 px-6 pb-4 pt-[env(safe-area-inset-top)]">
            <div className="mx-auto flex max-w-md items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-950/80 border border-white/10 backdrop-blur-md shadow-lg">
                <NakamaLogo className="h-7 w-7" />
              </div>
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-2xl font-bold tracking-tight text-white">
                    Nakama
                  </span>
                  <span className="text-xs font-medium text-amber-200/80 tracking-widest">
                    仲間
                  </span>
                </div>
                <p className="text-xs text-slate-300/90">Bibliothèque manga familiale</p>
              </div>
            </div>
          </div>
        </div>

        {/* Form container */}
        <div className="relative flex-1 lg:flex-initial flex flex-col justify-between lg:justify-center px-6 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-10 lg:px-12 xl:px-14">
          <div className="mx-auto w-full max-w-md">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-amber-300/90">
                {mfaChallenge ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Vérification en 2 étapes</span>
                  </>
                ) : needsSetup ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Première configuration</span>
                  </>
                ) : (
                  <span>Espace familial</span>
                )}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {mfaChallenge
                  ? `Bonjour ${mfaChallenge.displayName}`
                  : needsSetup
                    ? 'Créer le compte Parent'
                    : 'Bon retour'}
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                {mfaChallenge
                  ? 'Saisissez le code à 6 chiffres affiché dans votre application d’authentification.'
                  : needsSetup
                    ? 'Définissez le compte administrateur pour démarrer votre bibliothèque.'
                    : 'Connectez-vous pour accéder à vos séries, lectures et envies.'}
              </p>
            </div>

            {mfaChallenge ? (
              <form onSubmit={handleMfaSubmit} className="mt-7 space-y-4">
                <div>
                  <label
                    htmlFor="auth-mfa-code"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Code de vérification (6 chiffres)
                  </label>
                  <input
                    id="auth-mfa-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="000000"
                    className="w-full rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-3.5 text-center font-mono text-2xl tracking-[0.4em] text-white placeholder-slate-600 transition-colors hover:border-slate-700 focus:border-indigo-400 focus:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || mfaCode.length < 6}
                  className="group w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/50 transition-all active:scale-[0.99] cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Vérification...</span>
                    </>
                  ) : (
                    <>
                      <span>Valider et ouvrir</span>
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMfaChallenge(null);
                    setMfaCode('');
                    setError(null);
                  }}
                  className="w-full py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  ← Retour à la connexion
                </button>
              </form>
            ) : !dbConfigured ? (
              <div className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
                <p className="font-semibold">Base de données MySQL non configurée</p>
                <p className="mt-1.5 text-xs text-amber-200/85 leading-relaxed">
                  Définissez{' '}
                  <code className="font-mono bg-slate-950/70 px-1.5 py-0.5 rounded">
                    DATABASE_URL
                  </code>{' '}
                  et{' '}
                  <code className="font-mono bg-slate-950/70 px-1.5 py-0.5 rounded">
                    SESSION_SECRET
                  </code>{' '}
                  dans le fichier{' '}
                  <code className="font-mono">.env</code> à la racine du site (ou un niveau au-dessus),
                  puis vérifiez{' '}
                  <code className="font-mono bg-slate-950/70 px-1.5 py-0.5 rounded">
                    /api/health
                  </code>
                  . Les tables sont créées automatiquement à la première requête.
                </p>
                {reason && (
                  <p className="mt-2.5 rounded-lg bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] text-amber-300">
                    Détail : {reason}
                  </p>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-7 space-y-4">
                <div>
                  <label
                    htmlFor="auth-username"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Identifiant
                  </label>
                  <div className="relative">
                    <UserIcon className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-username"
                      type="text"
                      required
                      autoComplete="username"
                      autoCapitalize="none"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: papa"
                      className="w-full rounded-xl border border-slate-800 bg-slate-900/90 pl-10 pr-3.5 py-3 text-sm text-white placeholder-slate-500 transition-colors hover:border-slate-700 focus:border-indigo-400 focus:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                    />
                  </div>
                </div>

                {needsSetup && (
                  <div>
                    <label
                      htmlFor="auth-displayname"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Prénom affiché
                    </label>
                    <input
                      id="auth-displayname"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="ex: Papa"
                      className="w-full rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-3 text-sm text-white placeholder-slate-500 transition-colors hover:border-slate-700 focus:border-indigo-400 focus:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Mot de passe {needsSetup && <span className="text-slate-500">(8 car. min.)</span>}
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={needsSetup ? 8 : 4}
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-800 bg-slate-900/90 pl-10 pr-11 py-3 text-sm text-white placeholder-slate-500 transition-colors hover:border-slate-700 focus:border-indigo-400 focus:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="group mt-2 w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/50 transition-all active:scale-[0.99] cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Connexion...</span>
                    </>
                  ) : (
                    <>
                      <span>{needsSetup ? 'Créer le compte Parent' : 'Ouvrir ma bibliothèque'}</span>
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                    </>
                  )}
                </button>
              </form>
            )}

            <p className="mt-8 text-center text-[11px] text-slate-500 lg:text-left">
              Accès privé familial • Fonctionne hors ligne
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}


