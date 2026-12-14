import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Gift,
  LogOut,
  Plus,
  ScanBarcode,
  Users,
} from 'lucide-react';
import type { SafeUser, TabId, UserRole } from '../types';

interface MobileShellProps {
  user: SafeUser;
  onLogout: () => void;
}

export function MobileShell({ user, onLogout }: MobileShellProps) {
  const [activeTab, setActiveTab] = useState<TabId>('library');
  const [family, setFamily] = useState<SafeUser[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('CHILD');
  const [formMsg, setFormMsg] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab === 'family' && user.role === 'PARENT') {
      fetch('/api/users')
        .then((r) => r.json())
        .then((data: { users?: SafeUser[] }) => {
          if (data.users) setFamily(data.users);
        })
        .catch(() => {});
    }
  }, [activeTab, user.role]);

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
      }),
    });
    const data = (await res.json()) as { user?: SafeUser; error?: string };
    if (!res.ok || !data.user) {
      setFormMsg(data.error ?? 'Erreur lors de la création');
      return;
    }
    setFamily((prev) => [...prev, data.user!]);
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword('');
    setFormMsg(`Compte ${data.user.displayName} créé !`);
  }

  const tabs: Array<{ id: TabId; label: string; icon: typeof BookOpen; parentOnly?: boolean }> = [
    { id: 'library', label: 'Biblio', icon: BookOpen },
    { id: 'scanner', label: 'Scan', icon: ScanBarcode },
    { id: 'loans', label: 'Prêts', icon: ArrowLeftRight },
    { id: 'shopping', label: 'Cadeaux', icon: Gift, parentOnly: true },
    { id: 'family', label: 'Famille', icon: Users, parentOnly: true },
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
              <p className="text-xs text-slate-500">Nakama</p>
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

      <main className="mx-auto max-w-2xl p-4">
        {activeTab === 'library' && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-base font-semibold text-white">Bibliothèque Manga</h2>
            <p className="mt-1 text-sm text-slate-400">
              Phase 2 : ajout de séries via AniList, choix d&apos;édition et grille des tomes.
            </p>
          </section>
        )}

        {activeTab === 'scanner' && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-base font-semibold text-white">Scanner ISBN-13</h2>
            <p className="mt-1 text-sm text-slate-400">
              Phase 3 : mode Magasin (&quot;Est-ce qu&apos;on l&apos;a ?&quot;) et mode Maison (ajout en rafale).
            </p>
          </section>
        )}

        {activeTab === 'loans' && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-base font-semibold text-white">Mes Prêts</h2>
            <p className="mt-1 text-sm text-slate-400">
              Phase 3 : suivi des tomes prêtés à la fratrie ou aux copains avec alerte &gt; 30 jours.
            </p>
          </section>
        )}

        {activeTab === 'shopping' && user.role === 'PARENT' && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-base font-semibold text-white">Cockpit Shopping & Cadeaux</h2>
            <p className="mt-1 text-sm text-slate-400">
              Phase 4 : tomes à acheter, wishlist secrète et mémo visuel des personnages préférés.
            </p>
          </section>
        )}

        {activeTab === 'family' && user.role === 'PARENT' && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-base font-semibold text-white">Comptes de la famille</h2>
              <ul className="mt-3 divide-y divide-slate-800">
                {family.map((member) => (
                  <li key={member.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: member.avatarColor }}
                      />
                      <span className="font-medium text-slate-200">{member.displayName}</span>
                      <span className="text-xs text-slate-500">@{member.username}</span>
                    </div>
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                      {member.role === 'PARENT' ? 'Parent' : 'Enfant'}
                    </span>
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
                  placeholder="Identifiant (ex: leo)"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <input
                  type="text"
                  required
                  placeholder="Prénom (ex: Léo)"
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
              {formMsg && <p className="text-xs text-indigo-300">{formMsg}</p>}
              <button
                type="submit"
                className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                Créer le compte
              </button>
            </form>
          </section>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-20 border-t border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-around py-2">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-indigo-400' : 'text-slate-500 hover:text-slate-300'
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
