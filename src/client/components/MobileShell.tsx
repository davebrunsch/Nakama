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

  return (
    <div className="min-h-screen bg-slate-950 pb-20">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur px-4 py-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="flex items-center gap-2.5 text-left rounded-xl px-1.5 py-1 -ml-1.5 hover:bg-slate-900 transition-colors cursor-pointer"
            title="Modifier mon profil"
          >
            <div
              className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ backgroundColor: user.avatarColor }}
            >
              {user.displayName.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-white">{user.displayName}</span>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-300">
                  {user.role === 'PARENT' ? 'Parent' : 'Enfant'}
                </span>
              </div>
              <p className="flex items-center gap-1 text-xs text-slate-500">
                <NakamaLogo className="h-3.5 w-3.5" />
                <span>Nakama</span>
              </p>
            </div>
          </button>

          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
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

      <nav className="fixed bottom-0 inset-x-0 z-20 border-t border-slate-800 bg-slate-950/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-4xl items-center justify-around py-1.5">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => navigate(tab.id)}
                className={`relative flex flex-col items-center gap-0.5 rounded-xl px-3.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-500/12 text-indigo-400'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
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
