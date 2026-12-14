import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, MessageCircle, Share2, Trash2, X } from 'lucide-react';
import type { ChildProfile } from '../types';
import { ModalShell } from './ModalShell';

interface ShareLinkItem {
  id: number;
  token: string;
  childId: number;
  childDisplayName: string;
  label: string;
  expiresAt: string;
  reservationCount: number;
  isExpired: boolean;
}

interface ShareModalProps {
  childrenList: ChildProfile[];
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ShareModal({ childrenList, onClose, onToast }: ShareModalProps) {
  const [links, setLinks] = useState<ShareLinkItem[]>([]);
  const [childId, setChildId] = useState<number>(childrenList[0]?.id ?? 0);
  const [label, setLabel] = useState('Noël / Anniversaire');
  const [days, setDays] = useState('30');
  const [creating, setCreating] = useState(false);

  const loadLinks = useCallback(async () => {
    const res = await fetch('/api/share/links');
    if (!res.ok) return;
    const data = (await res.json()) as { links: ShareLinkItem[] };
    setLinks(data.links);
  }, []);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!childId || !label.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/api/share/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          childId,
          label: label.trim(),
          expiresInDays: Number(days) || 30,
        }),
      });
      if (res.ok) {
        onToast('Lien de partage créé ✓');
        await loadLinks();
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: number) {
    const res = await fetch(`/api/share/links/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setLinks((prev) => prev.filter((l) => l.id !== id));
      onToast('Lien révoqué');
    }
  }

  function getFullUrl(token: string): string {
    return `${window.location.origin}/share/${token}`;
  }

  async function copyLink(token: string) {
    await navigator.clipboard.writeText(getFullUrl(token));
    onToast('Lien copié !');
  }

  function shareWhatsApp(link: ShareLinkItem) {
    const url = getFullUrl(link.token);
    const text = `Voici la liste d'idées cadeaux manga pour ${link.childDisplayName} (${link.label}) : ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  return (
    <ModalShell onClose={onClose} ariaLabel="Partager avec la famille" maxWidthClass="max-w-md">
      <div className="space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-white">Partager avec la famille</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="text-xs font-semibold text-slate-300">Créer un lien temporaire sans compte</div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={childId}
              onChange={(e) => setChildId(Number(e.target.value))}
              aria-label="Enfant concerné"
              className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
            >
              {childrenList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-label="Durée de validité en jours"
              placeholder="Jours (30)"
              className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <input
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Événement (ex: Noël 2026)"
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={creating}
            className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            {creating ? 'Création...' : 'Générer le lien'}
          </button>
        </form>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-400">Liens actifs ({links.length})</div>
          {links.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun lien créé pour le moment.</p>
          ) : (
            links.map((l) => (
              <div
                key={l.id}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">
                      {l.childDisplayName} — {l.label}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {l.reservationCount} réservation{l.reservationCount > 1 ? 's' : ''} •{' '}
                      {l.isExpired ? 'Expiré' : `Expire le ${new Date(l.expiresAt).toLocaleDateString('fr-FR')}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(l.id)}
                    aria-label={`Révoquer le lien ${l.label}`}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {!l.isExpired && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => copyLink(l.token)}
                      className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-slate-700 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copier</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => shareWhatsApp(l)}
                      className="flex-1 flex items-center justify-center gap-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600/30 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="h-3 w-3" />
                      <span>WhatsApp</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </ModalShell>
  );
}

