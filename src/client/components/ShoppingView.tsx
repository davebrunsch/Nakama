import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  ExternalLink,
  Gift,
  Heart,
  Home,
  Lock,
  Plus,
  Share2,
  ShoppingBag,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  EDITION_LABELS,
  LOCATION_LABELS,
  type ChildProfile,
  type SafeUser,
  type SeriesLocation,
  type TrackedEdition,
} from '../types';
import { CoverImage } from './CoverImage';
import { ModalShell } from './ModalShell';
import { ShareModal } from './ShareModal';
import { ToastBanner, type ToastMessage } from './Toast';

interface GiftReservation {
  id: number;
  itemType: 'VOLUME' | 'WISHLIST';
  childSeriesId: number | null;
  volumeNumber: number | null;
  wishlistItemId: number | null;
  reservedByName: string;
}

interface ToBuyItem {
  childSeriesId: number;
  childId: number;
  childDisplayName: string;
  childAvatarColor: string;
  seriesTitle: string;
  coverUrl: string | null;
  trackedEdition: TrackedEdition;
  location: SeriesLocation;
  volumeNumber: number;
  isNextLogical: boolean;
  wantedAsCollector: boolean;
  secretGiftStatus: 'NONE' | 'SPOTTED' | 'BOUGHT_SECRET';
  secretBoughtByName: string | null;
  siblingOwnedBy?: Array<{ childDisplayName: string; location: SeriesLocation }>;
}

interface WishlistItem {
  id: number;
  childId: number;
  childDisplayName?: string;
  childAvatarColor?: string;
  seriesCatalogId: number | null;
  characterCatalogId: number | null;
  title: string;
  imageUrl: string | null;
  childNotes: string | null;
  isParentSecret?: boolean;
  giftStatus?: 'IDEA' | 'SPOTTED' | 'BOUGHT' | 'GIFTED';
  estimatedPrice?: number | null;
  merchantUrl?: string | null;
  parentNotes?: string | null;
}

interface MemoCharItem {
  favId: number;
  rank: number;
  childId: number;
  childDisplayName: string;
  childAvatarColor: string;
  seriesCatalogId: number;
  seriesTitle: string;
  characterCatalogId: number;
  characterName: string;
  characterImageUrl: string | null;
}

const GIFT_STATUS_LABELS: Record<'IDEA' | 'SPOTTED' | 'BOUGHT' | 'GIFTED', string> = {
  IDEA: 'Idée',
  SPOTTED: 'Repéré',
  BOUGHT: 'Acheté',
  GIFTED: 'Offert',
};

export function ShoppingView({ currentUser }: { currentUser: SafeUser }) {
  const isParent = currentUser.role === 'PARENT';
  const [subTab, setSubTab] = useState<'to-buy' | 'wishlist' | 'memo'>(
    isParent ? 'to-buy' : 'wishlist',
  );
  const [children, setChildren] = useState<ChildProfile[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<number | 'ALL'>('ALL');
  const [onlyNextLogical, setOnlyNextLogical] = useState(true);
  const [locationFilter, setLocationFilter] = useState<'ALL' | SeriesLocation>('ALL');

  const [toBuyItems, setToBuyItems] = useState<ToBuyItem[]>([]);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [memoChars, setMemoChars] = useState<MemoCharItem[]>([]);
  const [reservations, setReservations] = useState<GiftReservation[]>([]);
  const [showShareModal, setShowShareModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Add wishlist modal
  const [showAddWish, setShowAddWish] = useState(false);
  const [wishChildId, setWishChildId] = useState<number>(currentUser.id);
  const [wishTitle, setWishTitle] = useState('');
  const [wishNotes, setWishNotes] = useState('');
  const [wishSecret, setWishSecret] = useState(isParent);
  const [wishPrice, setWishPrice] = useState('');
  const [wishUrl, setWishUrl] = useState('');
  const [wishImageUrl, setWishImageUrl] = useState<string | null>(null);
  const [wishCharId, setWishCharId] = useState<number | null>(null);
  const [wishSeriesId, setWishSeriesId] = useState<number | null>(null);

  function showToast(text: string) {
    const id = Date.now();
    setToast({ id, text, type: 'success' });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2400);
  }

  const loadAll = useCallback(async () => {
    try {
      const requests: Array<Promise<Response>> = [
        fetch('/api/gifts/wishlist'),
        fetch('/api/library/children'),
      ];
      if (isParent) {
        requests.push(
          fetch('/api/gifts/to-buy'),
          fetch('/api/gifts/memo'),
          fetch('/api/share/reservations'),
        );
      }

      const [wishRes, childRes, buyRes, memoRes, resRes] = await Promise.all(requests);

      if (wishRes.ok) {
        const wData = (await wishRes.json()) as { items: WishlistItem[] };
        setWishlist(wData.items);
      }
      if (childRes.ok) {
        const cData = (await childRes.json()) as { children: ChildProfile[] };
        setChildren(cData.children);
        if (isParent && cData.children[0]) {
          setWishChildId((prev) => (prev === currentUser.id ? cData.children[0].id : prev));
        }
      }
      if (buyRes?.ok) {
        const bData = (await buyRes.json()) as { items: ToBuyItem[] };
        setToBuyItems(bData.items);
      }
      if (memoRes?.ok) {
        const mData = (await memoRes.json()) as { memo: MemoCharItem[] };
        setMemoChars(mData.memo);
      }
      if (resRes?.ok) {
        const rData = (await resRes.json()) as { reservations: GiftReservation[] };
        setReservations(rData.reservations);
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser.id, isParent]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleVolumeAction(
    item: ToBuyItem,
    action: 'BUY_DIRECT' | 'BUY_SECRET' | 'GIFT_NOW' | 'CANCEL_SECRET',
  ) {
    const res = await fetch('/api/gifts/volumes/secret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        childSeriesId: item.childSeriesId,
        volumeNumber: item.volumeNumber,
        action,
      }),
    });
    if (res.ok) {
      showToast(
        action === 'BUY_SECRET'
          ? `T.${item.volumeNumber} acheté en secret 🎁`
          : action === 'GIFT_NOW'
            ? `T.${item.volumeNumber} offert à ${item.childDisplayName} ✓`
            : action === 'BUY_DIRECT'
              ? `T.${item.volumeNumber} ajouté à la biblio ✓`
              : 'Cadeau secret annulé',
      );
      await loadAll();
    }
  }

  async function handleCreateWish(e: FormEvent) {
    e.preventDefault();
    if (!wishTitle.trim()) return;
    const res = await fetch('/api/gifts/wishlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        childId: isParent ? wishChildId : currentUser.id,
        seriesCatalogId: wishSeriesId,
        characterCatalogId: wishCharId,
        title: wishTitle.trim(),
        imageUrl: wishImageUrl,
        childNotes: !wishSecret ? wishNotes.trim() || null : null,
        parentNotes: wishSecret ? wishNotes.trim() || null : null,
        isParentSecret: isParent ? wishSecret : false,
        estimatedPrice: wishPrice ? Number(wishPrice) : null,
        merchantUrl: wishUrl.trim() || null,
      }),
    });
    if (res.ok) {
      setShowAddWish(false);
      setWishTitle('');
      setWishNotes('');
      setWishPrice('');
      setWishUrl('');
      setWishImageUrl(null);
      setWishCharId(null);
      setWishSeriesId(null);
      showToast(wishSecret ? 'Idée secrète ajoutée 🔒' : 'Envie ajoutée ✓');
      await loadAll();
    }
  }

  async function handleUpdateWishStatus(
    id: number,
    giftStatus: 'IDEA' | 'SPOTTED' | 'BOUGHT' | 'GIFTED',
  ) {
    setWishlist((prev) => prev.map((w) => (w.id === id ? { ...w, giftStatus } : w)));
    await fetch(`/api/gifts/wishlist/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ giftStatus }),
    });
  }

  async function handleDeleteWish(id: number) {
    setWishlist((prev) => prev.filter((w) => w.id !== id));
    await fetch(`/api/gifts/wishlist/${id}`, { method: 'DELETE' });
    showToast('Supprimé');
  }

  function openSecretIdeaFromMemo(ch: MemoCharItem) {
    setWishChildId(ch.childId);
    setWishTitle(`Figurine / Goodie ${ch.characterName} (${ch.seriesTitle})`);
    setWishImageUrl(ch.characterImageUrl);
    setWishCharId(ch.characterCatalogId);
    setWishSeriesId(ch.seriesCatalogId);
    setWishSecret(true);
    setShowAddWish(true);
  }

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="flex gap-2">
          <div className="h-8 w-16 rounded-full bg-slate-800/80" />
          <div className="h-8 w-24 rounded-full bg-slate-800/80" />
          <div className="h-8 w-24 rounded-full bg-slate-800/80" />
        </div>
        <div className="h-10 w-full rounded-xl bg-slate-900 border border-slate-800" />
        <div className="space-y-2.5">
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
    );
  }

  // Child view: simple & safe "Mes Envies"
  if (!isParent) {
    return (
      <section className="space-y-4 pb-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Heart className="h-4 w-4 text-pink-400" />
            <h2 className="text-base font-semibold text-white">Mes Envies (Figurines & Goodies)</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setWishSecret(false);
              setShowAddWish(true);
            }}
            className="flex items-center gap-1 rounded-full bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter</span>
          </button>
        </div>

        {wishlist.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center space-y-2">
            <Sparkles className="h-8 w-8 text-pink-400 mx-auto" />
            <p className="text-sm font-medium text-white">Ta liste d&apos;envies est vide</p>
            <p className="text-xs text-slate-400">
              Ajoute ici les figurines, posters ou coffrets qui te feraient plaisir !
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {wishlist.map((w) => (
              <div
                key={w.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-white">{w.title}</div>
                  {w.childNotes && <p className="mt-0.5 text-xs text-slate-400">{w.childNotes}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteWish(w.id)}
                  aria-label={`Supprimer ${w.title}`}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {showAddWish && (
          <ModalShell
            onClose={() => setShowAddWish(false)}
            ariaLabel="Nouvelle envie"
            maxWidthClass="max-w-md"
          >
            <form onSubmit={handleCreateWish} className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">Nouvelle envie</h3>
                <button
                  type="button"
                  onClick={() => setShowAddWish(false)}
                  aria-label="Fermer"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <input
                type="text"
                required
                autoFocus
                value={wishTitle}
                onChange={(e) => setWishTitle(e.target.value)}
                placeholder="Ex: Figurine Luffy Gear 5"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                value={wishNotes}
                onChange={(e) => setWishNotes(e.target.value)}
                placeholder="Précision (taille, modèle...)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Ajouter à ma liste
              </button>
            </form>
          </ModalShell>
        )}

        <ToastBanner toast={toast} />
      </section>
    );
  }

  // Parent Cockpit
  const filteredToBuy = toBuyItems.filter((item) => {
    if (selectedChildId !== 'ALL' && item.childId !== selectedChildId) return false;
    if (onlyNextLogical && !item.isNextLogical && item.secretGiftStatus !== 'BOUGHT_SECRET') {
      return false;
    }
    if (
      locationFilter !== 'ALL' &&
      item.location !== locationFilter &&
      item.location !== 'SHARED'
    ) {
      return false;
    }
    return true;
  });

  const filteredWishlist = wishlist.filter((w) =>
    selectedChildId === 'ALL' ? true : w.childId === selectedChildId,
  );

  const filteredMemo = memoChars.filter((m) =>
    selectedChildId === 'ALL' ? true : m.childId === selectedChildId,
  );

  return (
    <section className="space-y-4 pb-8">
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => setSelectedChildId('ALL')}
          aria-pressed={selectedChildId === 'ALL'}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
            selectedChildId === 'ALL'
              ? 'bg-indigo-600 text-white'
              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
          }`}
        >
          Tous
        </button>
        {children.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setSelectedChildId(c.id)}
            aria-pressed={selectedChildId === c.id}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
              selectedChildId === c.id
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.avatarColor }} />
            <span>{c.displayName}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => setShowShareModal(true)}
          className="ml-auto flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 shrink-0 hover:bg-emerald-500/25 transition-colors cursor-pointer"
        >
          <Share2 className="h-3.5 w-3.5" />
          <span>Partager</span>
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => setSubTab('to-buy')}
          aria-pressed={subTab === 'to-buy'}
          className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subTab === 'to-buy' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          <span>Tomes</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('wishlist')}
          aria-pressed={subTab === 'wishlist'}
          className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subTab === 'wishlist'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Gift className="h-3.5 w-3.5" />
          <span>Wishlist</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('memo')}
          aria-pressed={subTab === 'memo'}
          className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subTab === 'memo' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>Persos</span>
        </button>
      </div>

      {subTab === 'to-buy' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOnlyNextLogical(!onlyNextLogical)}
              aria-pressed={onlyNextLogical}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                onlyNextLogical
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {onlyNextLogical ? 'Prochain tome uniquement ✓' : 'Tous les manquants'}
            </button>

            <div className="flex items-center gap-1">
              {(['ALL', 'PAPA', 'MAMAN'] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocationFilter(loc)}
                  aria-pressed={locationFilter === loc}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    locationFilter === loc
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                      : 'border border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {loc !== 'ALL' && <Home className="h-3 w-3" />}
                  <span>{loc === 'ALL' ? '2 maisons' : LOCATION_LABELS[loc]}</span>
                </button>
              ))}
            </div>
          </div>

          {filteredToBuy.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400">
              Aucun tome à acheter pour ce filtre !
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredToBuy.map((item) => (
                <div
                  key={`${item.childSeriesId}-${item.volumeNumber}`}
                  className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3"
                >
                  <CoverImage
                    src={item.coverUrl}
                    alt={item.seriesTitle}
                    className="h-16 w-12 rounded-lg shrink-0"
                    iconClassName="h-4 w-4"
                  />

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-sm text-white truncate">
                        {item.seriesTitle}
                      </span>
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300 shrink-0">
                        T.{item.volumeNumber}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-slate-200">
                        {item.childDisplayName}
                      </span>
                      <span>{EDITION_LABELS[item.trackedEdition]}</span>
                      <span>• {LOCATION_LABELS[item.location]}</span>
                    </div>

                    {item.secretGiftStatus === 'BOUGHT_SECRET' && (
                      <div className="inline-flex items-center gap-1 rounded-full bg-purple-500/20 px-2 py-0.5 text-[10px] font-semibold text-purple-300">
                        <Lock className="h-2.5 w-2.5" />
                        <span>
                          Acheté en secret{item.secretBoughtByName ? ` (${item.secretBoughtByName})` : ''}
                        </span>
                      </div>
                    )}
                    {(() => {
                      const res = reservations.find(
                        (r) =>
                          r.itemType === 'VOLUME' &&
                          r.childSeriesId === item.childSeriesId &&
                          r.volumeNumber === item.volumeNumber,
                      );
                      return res ? (
                        <div className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          <Gift className="h-2.5 w-2.5" />
                          <span>Réservé par {res.reservedByName}</span>
                        </div>
                      ) : null;
                    })()}

                    {item.siblingOwnedBy && item.siblingOwnedBy.length > 0 && (
                      <div className="text-[10px] text-amber-300">
                        ⚠ Déjà chez{' '}
                        {item.siblingOwnedBy
                          .map((s) => `${s.childDisplayName} (${LOCATION_LABELS[s.location]})`)
                          .join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5 shrink-0">
                    {item.secretGiftStatus === 'BOUGHT_SECRET' ? (
                      <button
                        onClick={() => handleVolumeAction(item, 'GIFT_NOW')}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        Offrir !
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => handleVolumeAction(item, 'BUY_DIRECT')}
                          className="flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          <Check className="h-3 w-3" />
                          <span>Biblio</span>
                        </button>
                        <button
                          onClick={() => handleVolumeAction(item, 'BUY_SECRET')}
                          className="flex items-center gap-1 rounded-lg bg-purple-600 hover:bg-purple-500 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          <Gift className="h-3 w-3" />
                          <span>Secret</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'wishlist' && (
        <div className="space-y-3">
          {filteredWishlist.some((w) => w.estimatedPrice && w.giftStatus !== 'GIFTED') && (
            <div className="flex items-center justify-between rounded-xl border border-purple-500/30 bg-purple-500/10 px-3.5 py-2 text-xs text-purple-200">
              <span>Budget cadeaux estimé (hors déjà offerts)</span>
              <strong className="font-mono text-sm text-white">
                {filteredWishlist
                  .filter((w) => w.giftStatus !== 'GIFTED')
                  .reduce((sum, w) => sum + (w.estimatedPrice ?? 0), 0)
                  .toFixed(2)}{' '}
                CHF/€
              </strong>
            </div>
          )}

          <button
            onClick={() => {
              setWishSecret(true);
              setWishTitle('');
              setWishNotes('');
              setWishImageUrl(null);
              setWishCharId(null);
              setWishSeriesId(null);
              setShowAddWish(true);
            }}
            className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 py-2.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Ajouter une idée cadeau (ou secrète)</span>
          </button>

          {filteredWishlist.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400">
              Aucune idée dans la wishlist pour le moment.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredWishlist.map((w) => (
                <div
                  key={w.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {w.imageUrl && (
                        <img
                          src={w.imageUrl}
                          alt={w.title}
                          className="h-12 w-12 rounded-lg object-cover shrink-0 bg-slate-800"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-sm text-white">{w.title}</span>
                          {w.isParentSecret && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/20 px-2 py-0.5 text-[10px] font-semibold text-purple-300">
                              <Lock className="h-2.5 w-2.5" /> Secret
                            </span>
                          )}
                          {(() => {
                            const res = reservations.find(
                              (r) => r.itemType === 'WISHLIST' && r.wishlistItemId === w.id,
                            );
                            return res ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                <Gift className="h-2.5 w-2.5" /> Réservé par {res.reservedByName}
                              </span>
                            ) : null;
                          })()}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Pour <strong>{w.childDisplayName}</strong>
                          {w.estimatedPrice ? ` • ~${w.estimatedPrice} CHF/€` : ''}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => handleDeleteWish(w.id)}
                      className="rounded-lg p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {(w.childNotes || w.parentNotes) && (
                    <p className="text-xs text-slate-300">{w.parentNotes || w.childNotes}</p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex gap-1">
                      {(['IDEA', 'SPOTTED', 'BOUGHT', 'GIFTED'] as const).map((st) => (
                        <button
                          key={st}
                          onClick={() => handleUpdateWishStatus(w.id, st)}
                          className={`rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                            w.giftStatus === st
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {GIFT_STATUS_LABELS[st]}
                        </button>
                      ))}
                    </div>

                    {w.merchantUrl && (
                      <a
                        href={w.merchantUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Lien</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'memo' && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">
            Mémo visuel en boutique : touchez un personnage préféré pour noter une idée cadeau secrète.
          </p>

          {filteredMemo.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-xs text-slate-400">
              Aucun Top 3 de personnages défini. Les enfants peuvent les choisir sur chaque fiche série (onglet « Top 3 Persos »).
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredMemo.map((ch) => (
                <button
                  key={ch.favId}
                  type="button"
                  onClick={() => openSecretIdeaFromMemo(ch)}
                  className="flex flex-col items-center rounded-2xl border border-slate-800 bg-slate-900/80 p-3 text-center hover:border-purple-500/50 transition-colors cursor-pointer"
                >
                  <div className="relative">
                    {ch.characterImageUrl ? (
                      <img
                        src={ch.characterImageUrl}
                        alt={ch.characterName}
                        className="h-24 w-24 rounded-full object-cover bg-slate-800"
                      />
                    ) : (
                      <div className="h-24 w-24 rounded-full bg-slate-800" />
                    )}
                    <span className="absolute -top-1 -right-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                      #{ch.rank}
                    </span>
                  </div>
                  <div className="mt-2 font-semibold text-xs text-white line-clamp-1">
                    {ch.characterName}
                  </div>
                  <div className="text-[10px] text-slate-400 line-clamp-1">{ch.seriesTitle}</div>
                  <span className="mt-1.5 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200">
                    {ch.childDisplayName}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {showAddWish && (
        <ModalShell
          onClose={() => setShowAddWish(false)}
          ariaLabel="Ajouter à la Wishlist"
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleCreateWish} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Ajouter à la Wishlist</h3>
              <button
                type="button"
                onClick={() => setShowAddWish(false)}
                aria-label="Fermer"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <select
              value={wishChildId}
              onChange={(e) => setWishChildId(Number(e.target.value))}
              aria-label="Enfant concerné"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  Pour {c.displayName}
                </option>
              ))}
            </select>

            <input
              type="text"
              required
              autoFocus
              value={wishTitle}
              onChange={(e) => setWishTitle(e.target.value)}
              placeholder="Titre (ex: Figurine Zoro, Poster...)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />

            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.5"
                min="0"
                value={wishPrice}
                onChange={(e) => setWishPrice(e.target.value)}
                placeholder="Prix estimé"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="url"
                value={wishUrl}
                onChange={(e) => setWishUrl(e.target.value)}
                placeholder="Lien marchand (https://...)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <input
              type="text"
              value={wishNotes}
              onChange={(e) => setWishNotes(e.target.value)}
              placeholder="Notes (ex: Vu chez Cultura rayon fond droite)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />

            <label className="flex items-center gap-2 text-xs text-purple-300 cursor-pointer">
              <input
                type="checkbox"
                checked={wishSecret}
                onChange={(e) => setWishSecret(e.target.checked)}
                className="rounded border-slate-700"
              />
              <span>Idée secrète (100 % invisible pour l&apos;enfant)</span>
            </label>

            <button
              type="submit"
              className="w-full rounded-xl bg-purple-600 hover:bg-purple-500 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              Enregistrer
            </button>
          </form>
        </ModalShell>
      )}

      {showShareModal && (
        <ShareModal
          childrenList={children}
          onClose={() => {
            setShowShareModal(false);
            void loadAll();
          }}
          onToast={showToast}
        />
      )}

      <ToastBanner toast={toast} />
    </section>
  );
}
