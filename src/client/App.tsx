import { useEffect, useState } from 'react';

interface HealthResponse {
  ok: boolean;
  app: string;
  node: string;
  timestamp: string;
}

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<HealthResponse>;
      })
      .then(setHealth)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Erreur inconnue');
      });
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight text-white">Nakama</h1>
          <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-400">
            PWA en préparation
          </span>
        </div>

        <p className="mt-2 text-sm text-slate-400">
          Bibliothèque manga familiale — Squelette Hono + React + Vite prêt pour Infomaniak.
        </p>

        <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Statut API (/api/health)
          </div>
          {health && (
            <dl className="mt-2 space-y-1 text-slate-300">
              <div className="flex justify-between">
                <dt className="text-slate-500">État</dt>
                <dd className="text-emerald-400 font-medium">Connecté</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Node.js</dt>
                <dd className="font-mono">{health.node}</dd>
              </div>
            </dl>
          )}
          {error && <p className="mt-2 text-rose-400">Erreur API : {error}</p>}
          {!health && !error && <p className="mt-2 text-slate-400">Vérification en cours...</p>}
        </div>
      </div>
    </main>
  );
}
