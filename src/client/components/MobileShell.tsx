import { useState } from 'react';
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
import { ScannerView } from './ScannerView';
import { ShoppingView } from './ShoppingView';

interface MobileShellProps {
  user: SafeUser;
  onLogout: () => void;
}

export function MobileShell({ user, onLogout }: MobileShellProps) {
  const [activeTab, setActiveTab] = useState<TabId>('library');

  const tabs: Array<{ id: TabId; label: string; icon: typeof BookOpen; parentOnly?: boolean }> = [
    { id: 'library', label: 'Biblio', icon: BookOpen },
    { id: 'scanner', label: 'Scan', icon: ScanBarcode },
    { id: 'loans', label: 'Prêts', icon: ArrowLeftRight },
    { id: 'shopping', label: user.role === 'PARENT' ? 'Cadeaux' : 'Envies', icon: Gift },
    { id: 'family', label: 'Admin', icon: Shield, parentOnly: true },
  ];

  const visibleTabs = tabs.filter((t) => !t.parentOnly || user.role === 'PARENT');

  return (
    <div className="min-h-screen bg-slate-950 pb-20">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur px-4 py-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div className="flex items-center gap-2.5">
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
          </div>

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
        {activeTab === 'library' && <LibraryView currentUser={user} />}

        {activeTab === 'scanner' && <ScannerView currentUser={user} />}

        {activeTab === 'loans' && <LoansView />}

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
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center gap-0.5 rounded-xl px-3.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-500/12 text-indigo-400'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
