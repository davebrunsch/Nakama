import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BookOpen, Calendar, CheckCircle2, Gift, Heart, Sparkles, X } from 'lucide-react';
import { EDITION_LABELS, type TrackedEdition } from '../types';
import { CoverImage } from './CoverImage';
import { ModalShell } from './ModalShell';
import { NakamaLogo } from './NakamaLogo';
import { ToastBanner, type ToastMessage } from './Toast';

interface PublicShareData {
  childName: string;
  label: string;
  expiresAt: string;
  nextVolumes: Array<{
    childSeriesId: number;
    seriesTitle: string;
    coverUrl: string | null;
    trackedEdition: TrackedEdition;
    volumeNumber: number;
  }>;
  wishlist: Array<{
    id: number;
    title: string;
    imageUrl: string | null;
    childNotes: string | null;
  }>;
  favoriteCharacters: Array<{
    rank: number;
    name: string;
    imageUrl: string | null;
    seriesTitle: string;
  }>;
}

export function SharePublicPage({ token }: { token: string }) {
  const [data, setData] = useState<PublicShareData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [reservingTarget, setReservingTarget] = useState<
    | { itemType: 'VOLUME'; childSeriesId: number; volumeNumber: number; label: string }
    | { itemType: 'WISHLIST'; wishlistItemId: number; label: string }
    | null
  >(null);
  const [reserverName, setReserverName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function showToast(text: string, type: 'success' | 'error' = 'success') {
    const id = Date.now();
    setToast({ id, text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2800);
  }

  const loadShare = useCallback(async () => {
    try {
      const res = await fetch(`/api/share/public/${encodeURIComponent(token)}`);
      const json = (await res.json()) as PublicShareData & { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Lien invalide ou expiré');
      } else {
        setData(json);
      }
    } catch {
      setError('Impossible de charger la liste');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadShare();
  }, [loadShare]);

  async function handleConfirmReserve(e: FormEvent) {
    e.preventDefault();
    if (!reservingTarget || !reserverName.trim()) return;
    setSubmitting(true);
    try {
      const payload =
        reservingTarget.itemType === 'VOLUME'
          ? {
              itemType: 'VOLUME',
              childSeriesId: reservingTarget.childSeriesId,
              volumeNumber: reservingTarget.volumeNumber,
              reservedByName: reserverName.trim(),
            }
          : {
              itemType: 'WISHLIST',
              wishlistItemId: reservingTarget.wishlistItemId,
              reservedByName: reserverName.trim(),
            };

      const res = await fetch(`/api/share/public/${encodeURIComponent(token)}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        showToast(json.error ?? 'Erreur lors de la réservation', 'error');
      } else {
        showToast(`Merci ${reserverName.trim()} ! Cadeau réservé ✓`);
        setReservingTarget(null);
        await loadShare();
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-950 p-4">
        <div className="mx-auto max-w-xl space-y-5 pt-6 animate-pulse">
          <div className="space-y-2">
            <div className="h-5 w-32 rounded-full bg-slate-800" />
            <div className="h-7 w-64 rounded bg-slate-800" />
            <div className="h-4 w-full rounded bg-slate-900" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-3"
              >
                <div className="h-16 w-12 rounded-lg bg-slate-800 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-2/3 rounded bg-slate-800" />
                  <div className="h-3 w-1/3 rounded bg-slate-800/70" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center space-y-2">
          <Gift className="h-8 w-8 text-slate-500 mx-auto" />
          <h1 className="text-base font-bold text-white">Lien indisponible</h1>
          <p className="text-xs text-slate-400">{error ?? 'Ce lien a expiré.'}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 pb-12">
      <header className="relative overflow-hidden border-b border-slate-800/80 bg-slate-900 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-6">
        <img
          src="/login-hero.webp"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_62%] opacity-35"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-slate-950/50"
        />
        <div className="relative mx-auto max-w-xl space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-purple-500/20 border border-purple-400/30 backdrop-blur-sm px-2.5 py-0.5 text-[11px] font-semibold text-purple-200">
              <Gift className="h-3 w-3" />
              <span>{data.label}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <NakamaLogo className="h-4 w-4" />
              <span className="font-display font-semibold text-white">Nakama</span>
              <span className="text-[10px] text-amber-200/75 tracking-widest">仲間</span>
            </div>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Idées cadeaux pour {data.childName}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300/90 leading-relaxed">
            Cliquez sur « Je m&apos;en occupe ! » pour réserver un cadeau et éviter les doublons en famille.
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-xl p-4 space-y-6">
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <BookOpen className="h-4 w-4 text-emerald-400" />
            <span>Prochains mangas sûrs à offrir</span>
          </div>

          {data.nextVolumes.length === 0 ? (
            <p className="text-xs text-slate-400">
              Tous les prochains tomes sont déjà réservés ou à jour !
            </p>
          ) : (
            <div className="space-y-2.5">
              {data.nextVolumes.map((v) => (
                <div
                  key={`${v.childSeriesId}-${v.volumeNumber}`}
                  className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3"
                >
                  <CoverImage
                    src={v.coverUrl}
                    alt={v.seriesTitle}
                    className="h-16 w-12 rounded-lg shrink-0"
                    iconClassName="h-4 w-4"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm text-white truncate">{v.seriesTitle}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-300">
                        Tome {v.volumeNumber}
                      </span>
                      <span className="text-slate-400">{EDITION_LABELS[v.trackedEdition]}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setReservingTarget({
                        itemType: 'VOLUME',
                        childSeriesId: v.childSeriesId,
                        volumeNumber: v.volumeNumber,
                        label: `${v.seriesTitle} — Tome ${v.volumeNumber}`,
                      })
                    }
                    className="rounded-xl bg-purple-600 hover:bg-purple-500 px-3 py-2 text-xs font-semibold text-white shrink-0 transition-colors active:scale-95 cursor-pointer"
                  >
                    Je m&apos;en occupe !
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {data.wishlist.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Heart className="h-4 w-4 text-pink-400" />
              <span>Envies (Figurines & Goodies)</span>
            </div>

            <div className="space-y-2.5">
              {data.wishlist.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-white">{w.title}</div>
                    {w.childNotes && <p className="mt-0.5 text-xs text-slate-400">{w.childNotes}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setReservingTarget({
                        itemType: 'WISHLIST',
                        wishlistItemId: w.id,
                        label: w.title,
                      })
                    }
                    className="rounded-xl bg-purple-600 hover:bg-purple-500 px-3 py-2 text-xs font-semibold text-white shrink-0 transition-colors active:scale-95 cursor-pointer"
                  >
                    Je m&apos;en occupe !
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {data.favoriteCharacters.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span>Ses personnages préférés (pour inspiration)</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {data.favoriteCharacters.slice(0, 9).map((ch, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 text-center"
                >
                  {ch.imageUrl ? (
                    <img
                      src={ch.imageUrl}
                      alt={ch.name}
                      loading="lazy"
                      className="h-14 w-14 rounded-full object-cover bg-slate-800"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-full bg-slate-800" />
                  )}
                  <span className="mt-1.5 text-[11px] font-semibold text-white line-clamp-1">
                    {ch.name}
                  </span>
                  <span className="text-[10px] text-slate-400 line-clamp-1">{ch.seriesTitle}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <footer className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-slate-500">
          <Calendar className="h-3 w-3" />
          <span>Lien valide jusqu&apos;au {new Date(data.expiresAt).toLocaleDateString('fr-FR')}</span>
        </footer>
      </div>

      {reservingTarget && (
        <ModalShell
          onClose={() => setReservingTarget(null)}
          ariaLabel="Réserver ce cadeau"
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={handleConfirmReserve} className="space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Réserver ce cadeau</h3>
              <button
                type="button"
                onClick={() => setReservingTarget(null)}
                aria-label="Fermer"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-indigo-300 font-medium">{reservingTarget.label}</p>
            <input
              type="text"
              required
              autoFocus
              value={reserverName}
              onChange={(e) => setReserverName(e.target.value)}
              placeholder="Votre prénom (ex: Mamie, Tonton Marc...)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{submitting ? 'Réservation...' : 'Confirmer la réservation'}</span>
            </button>
          </form>
        </ModalShell>
      )}

      <ToastBanner toast={toast} />
    </main>
  );
}

