import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Gift,
  LogOut,
  ScanBarcode,
  Shield,
} from 'lucide-react';
import type { SafeUser, TabId } from '../types';
import { AdminView } from './AdminView';
import { LibraryView } from './LibraryView';
import { LoansView } from './LoansView';
import { NakamaLogo } from './NakamaLogo';
import { ProfileModal } from './ProfileModal';
import { ScannerView } from './ScannerView';
import { ShoppingView } from './ShoppingView';

interface MobileShellProps {
  user: SafeUser;
  onUserUpdated: (user: SafeUser) => void;
  onLogout: () => void;
}

const VALID_TABS: TabId[] = ['library', 'scanner', 'loans', 'shopping', 'family'];

function parseHashLocation(): { tab: TabId; seriesId: number | null } {
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (!raw) return { tab: 'library', seriesId: null };
  const [part0, part1] = raw.split('/');
  const tab = VALID_TABS.includes(part0 as TabId) ? (part0 as TabId) : 'library';
  if (tab === 'library' && part1) {
    const id = Number(part1);
    if (Number.isInteger(id) && id > 0) {
      return { tab: 'library', seriesId: id };
    }
  }
  return { tab, seriesId: null };
}

export function MobileShell({ user, onUserUpdated, onLogout }: MobileShellProps) {
  const initial = parseHashLocation();
  const [activeTab, setActiveTab] = useState<TabId>(
    initial.tab === 'family' && user.role !== 'PARENT' ? 'library' : initial.tab,
  );
  const [openSeriesId, setOpenSeriesId] = useState<number | null>(initial.seriesId);
  const [overdueLoans, setOverdueLoans] = useState(0);
  const [showProfile, setShowProfile] = useState(false);

  const navigate = useCallback((tab: TabId, seriesId: number | null = null) => {
    const nextHash =
      tab === 'library' && seriesId !== null ? `#/library/${seriesId}` : `#/${tab}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setActiveTab(tab);
    setOpenSeriesId(seriesId);
  }, []);

  useEffect(() => {
    function onHashChange() {
      const parsed = parseHashLocation();
      setActiveTab(parsed.tab === 'family' && user.role !== 'PARENT' ? 'library' : parsed.tab);
      setOpenSeriesId(parsed.seriesId);
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user.role]);

  const refreshOverdueCount = useCallback(async () => {
    try {
      const res = await fetch('/api/loans');
      if (!res.ok) return;
      const data = (await res.json()) as { overdueCount?: number };
      setOverdueLoans(data.overdueCount ?? 0);
    } catch {
      // Ignore offline errors
    }
  }, []);

  useEffect(() => {
    void refreshOverdueCount();
  }, [refreshOverdueCount, activeTab]);

  const tabs: Array<{
    id: TabId;
    label: string;
    icon: typeof BookOpen;
    parentOnly?: boolean;
    badge?: number;
  }> = [
    { id: 'library', label: 'Biblio', icon: BookOpen },
    { id: 'scanner', label: 'Scan', icon: ScanBarcode },
    { id: 'loans', label: 'Prêts', icon: ArrowLeftRight, badge: overdueLoans },
    { id: 'shopping', label: user.role === 'PARENT' ? 'Cadeaux' : 'Envies', icon: Gift },
    { id: 'family', label: 'Admin', icon: Shield, parentOnly: true },
  ];

  const visibleTabs = tabs.filter((t) => !t.parentOnly || user.role === 'PARENT');

  function handleTabChange(id: TabId) {
    navigate(id);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  return (
    <div className="min-h-screen bg-slate-950 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="flex items-center gap-2.5 min-w-0 text-left rounded-xl px-1.5 py-1 -ml-1.5 hover:bg-slate-900 transition-colors cursor-pointer"
            title="Modifier mon profil"
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ring-2 ring-white/10 shadow-sm"
              style={{ backgroundColor: user.avatarColor }}
              aria-hidden="true"
            >
              {user.displayName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-white truncate">{user.displayName}</span>
                <span className="rounded-full bg-slate-800/90 border border-slate-700/60 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-300 shrink-0">
                  {user.role === 'PARENT' ? 'Parent' : 'Enfant'}
                </span>
              </div>
              <p className="flex items-center gap-1 text-xs text-slate-400">
                <NakamaLogo className="h-3.5 w-3.5 shrink-0" />
                <span className="font-display font-semibold tracking-tight text-slate-300">Nakama</span>
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Se déconnecter"
            className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors active:scale-95 cursor-pointer shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Quitter</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl p-4">
        {activeTab === 'library' && (
          <LibraryView
            currentUser={user}
            openSeriesId={openSeriesId}
            onOpenSeriesChange={(id) => navigate('library', id)}
          />
        )}

        {activeTab === 'scanner' && <ScannerView currentUser={user} />}

        {activeTab === 'loans' && <LoansView onLoansUpdated={refreshOverdueCount} />}

        {activeTab === 'shopping' && <ShoppingView currentUser={user} />}

        {activeTab === 'family' && user.role === 'PARENT' && <AdminView />}
      </main>

      <nav
        aria-label="Navigation principale"
        className="fixed bottom-0 inset-x-0 z-20 border-t border-slate-800/90 bg-slate-950/90 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-4xl items-center justify-around px-2 py-1.5">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabChange(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-w-14 flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[11px] font-medium transition-all active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-indigo-500/15 text-indigo-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="relative">
                  <Icon className={`h-5 w-5 transition-transform ${active ? 'scale-105' : ''}`} />
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {showProfile && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={onUserUpdated}
        />
      )}
    </div>
  );
}

