import { useEffect, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { MobileShell } from './components/MobileShell';
import { NakamaLogo } from './components/NakamaLogo';
import { SharePublicPage } from './components/SharePublicPage';
import type { SafeUser } from './types';

interface SetupStatus {
  dbConfigured: boolean;
  needsSetup: boolean;
  reason?: string;
}

function AuthenticatedApp() {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function init() {
      try {
        const [setupRes, meRes] = await Promise.all([
          fetch('/api/auth/setup-status', { cache: 'no-store' }),
          fetch('/api/auth/me', { cache: 'no-store' }),
        ]);
        const setupData = (await setupRes.json()) as SetupStatus;
        setStatus(setupData);

        if (meRes.ok) {
          const meData = (await meRes.json()) as { user: SafeUser };
          setUser(meData.user);
        }
      } catch (err) {
        setStatus({
          dbConfigured: false,
          needsSetup: false,
          reason: err instanceof Error ? err.message : 'Erreur réseau',
        });
      } finally {
        setLoading(false);
      }
    }
    void init();
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
  }

  if (loading) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-950 text-slate-400 text-sm">
        <NakamaLogo className="h-12 w-12 animate-pulse" />
        <span className="text-xs tracking-wide text-slate-500">Chargement de Nakama...</span>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        dbConfigured={status?.dbConfigured ?? false}
        needsSetup={status?.needsSetup ?? false}
        reason={status?.reason}
        onAuthenticated={(loggedUser) => {
          setUser(loggedUser);
          setStatus({ dbConfigured: true, needsSetup: false });
        }}
      />
    );
  }

  return <MobileShell user={user} onUserUpdated={setUser} onLogout={handleLogout} />;
}

export function App() {
  const shareMatch =
    typeof window !== 'undefined'
      ? window.location.pathname.match(/^\/share\/([a-f0-9]+)$/i)
      : null;

  if (shareMatch?.[1]) {
    return <SharePublicPage token={shareMatch[1]} />;
  }

  return <AuthenticatedApp />;
}
