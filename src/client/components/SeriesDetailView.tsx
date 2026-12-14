import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookMarked,
  Check,
  ChevronDown,
  Gift,
  Home,
  Minus,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import {
  EDITION_LABELS,
  LOCATION_LABELS,
  VOLUME_CATEGORY_LABELS,
  VOLUME_STATUS_LABELS,
  type ChildProfile,
  type EditionVariant,
  type LibrarySeriesItem,
  type SeriesLocation,
  type VolumeCategory,
  type VolumeItem,
} from '../types';
import { ConfirmModal } from './ConfirmModal';
import { CoverImage } from './CoverImage';
import { ModalShell } from './ModalShell';
import { ToastBanner, type ToastMessage } from './Toast';

interface CharacterItem {
  id: number;
  name: string;
  imageUrl: string | null;
  rank: number | null;
}

interface SeriesDetailViewProps {
  childSeriesId: number;
  isParent: boolean;
  onBack: () => void;
}

export function SeriesDetailView({ childSeriesId, isParent, onBack }: SeriesDetailViewProps) {
  const [series, setSeries] = useState<LibrarySeriesItem | null>(null);
  const [volumes, setVolumes] = useState<VolumeItem[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'main' | 'spinoff' | 'characters'>('main');
  const [gridMode, setGridMode] = useState<'toggle' | 'options'>('toggle');
  const [showManageDrawer, setShowManageDrawer] = useState(false);

  const [batchUpTo, setBatchUpTo] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [editingVolume, setEditingVolume] = useState<VolumeItem | null>(null);
  const [secretPromptNum, setSecretPromptNum] = useState<number | null>(null);
  const [editVariant, setEditVariant] = useState<EditionVariant>('CLASSIC');
  const [editWantedCollector, setEditWantedCollector] = useState(false);
  const [editEndNum, setEditEndNum] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const [spinoffTitle, setSpinoffTitle] = useState('');
  const [spinoffCat, setSpinoffCat] = useState<VolumeCategory>('SPINOFF');
  const [spinoffNum, setSpinoffNum] = useState('0');
  const [siblings, setSiblings] = useState<ChildProfile[]>([]);
  const [friendLoanName, setFriendLoanName] = useState('');
  const [characters, setCharacters] = useState<CharacterItem[]>([]);
  const [reviewText, setReviewText] = useState('');

  function showToast(text: string, type: 'success' | 'error' = 'success') {
    const id = Date.now();
    setToast({ id, text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2400);
  }

  const loadDetail = useCallback(async () => {
    try {
      const [detailRes, childrenRes, charsRes] = await Promise.all([
        fetch(`/api/library/series/${childSeriesId}`),
        fetch('/api/library/children'),
        fetch(`/api/gifts/series/${childSeriesId}/characters`),
      ]);
      if (detailRes.ok) {
        const data = (await detailRes.json()) as {
          canEdit: boolean;
          series: LibrarySeriesItem;
          volumes: VolumeItem[];
        };
        setCanEdit(data.canEdit);
        setSeries(data.series);
        setReviewText(data.series.review ?? '');
        setVolumes(data.volumes);
      }
      if (childrenRes.ok) {
        const cData = (await childrenRes.json()) as { children: ChildProfile[] };
        setSiblings(cData.children);
      }
      if (charsRes.ok) {
        const chData = (await charsRes.json()) as { characters: CharacterItem[] };
        setCharacters(chData.characters);
      }
    } finally {
      setLoading(false);
    }
  }, [childSeriesId]);

  async function handleSecretAction(
    volumeNumber: number,
    action: 'BUY_SECRET' | 'GIFT_NOW' | 'CANCEL_SECRET',
  ) {
    const res = await fetch('/api/gifts/volumes/secret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ childSeriesId, volumeNumber, action }),
    });
    if (res.ok) {
      setEditingVolume(null);
      setSecretPromptNum(null);
      showToast(
        action === 'BUY_SECRET'
          ? `T.${volumeNumber} marqué « Acheté en secret » 🎁`
          : action === 'GIFT_NOW'
            ? `T.${volumeNumber} offert et ajouté à la biblio ✓`
            : `Cadeau secret annulé`,
      );
      await loadDetail();
    }
  }

  async function handleToggleFavoriteChar(char: CharacterItem) {
    if (!canEdit) return;
    let nextRank: number | null = null;
    if (char.rank === null) {
      const usedRanks = new Set(characters.map((c) => c.rank).filter((r): r is number => r !== null));
      nextRank = [1, 2, 3].find((r) => !usedRanks.has(r)) ?? 3;
    }

    const res = await fetch(`/api/gifts/series/${childSeriesId}/characters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterCatalogId: char.id, rank: nextRank }),
    });
    if (res.ok) {
      showToast(nextRank ? `${char.name} classé Top ${nextRank} ★` : `${char.name} retiré du Top 3`);
      await loadDetail();
    }
  }

  async function handleLoanVolume(volumeId: number, payload: { loanedToUserId?: number; loanedToName?: string }) {
    const res = await fetch(`/api/loans/volumes/${volumeId}/loan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setFriendLoanName('');
      setEditingVolume(null);
      showToast('Prêt enregistré ✓');
      await loadDetail();
    }
  }

  async function handleReturnVolume(volumeId: number) {
    const res = await fetch(`/api/loans/volumes/${volumeId}/return`, { method: 'POST' });
    if (res.ok) {
      setEditingVolume(null);
      showToast('Tome marqué comme rendu ✓');
      await loadDetail();
    }
  }

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleToggleVolume(num: number) {
    if (!canEdit || !series) return;

    const existing = volumes.find((v) => v.category === 'MAIN' && v.volumeNumber === num);
    if (existing?.status === 'LOANED') {
      showToast(`Le T.${num} est actuellement prêté`, 'error');
      return;
    }

    // Cycle step 2: Possédé (vert) -> Lu (bleu)
    if (existing?.status === 'OWNED' && num > series.lastReadVolume) {
      setSeries({ ...series, lastReadVolume: num });
      const res = await fetch(`/api/library/series/${childSeriesId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastReadVolume: num }),
      });
      if (!res.ok) {
        await loadDetail();
        showToast('Impossible de mettre à jour la lecture', 'error');
      }
      return;
    }

    // Cycle step 3: Lu (bleu) -> Manquant (gris)
    // OR Cycle step 1: Manquant (gris) -> Possédé (vert)
    const nextStatus = existing?.status === 'OWNED' ? 'MISSING' : 'OWNED';
    const shouldDecrementRead = nextStatus === 'MISSING' && num === series.lastReadVolume;
    const nextLastRead = shouldDecrementRead ? Math.max(0, num - 1) : series.lastReadVolume;

    if (shouldDecrementRead) {
      setSeries({ ...series, lastReadVolume: nextLastRead });
    }

    if (existing) {
      setVolumes((prev) =>
        prev.map((v) => (v.id === existing.id ? { ...v, status: nextStatus } : v)),
      );
    } else {
      setVolumes((prev) => [
        ...prev,
        {
          id: -num,
          childSeriesId,
          category: 'MAIN',
          volumeNumber: num,
          volumeNumberEnd: null,
          editionVariant: 'CLASSIC',
          wantedAsCollector: false,
          customTitle: null,
          isbn13: null,
          coverUrl: null,
          notes: null,
          status: 'OWNED',
          loanedToUserId: null,
          loanedToName: null,
          loanedAt: null,
        },
      ]);
    }

    const requests: Array<Promise<Response>> = [
      fetch(`/api/library/series/${childSeriesId}/toggle-volume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ volumeNumber: num }),
      }),
    ];

    if (shouldDecrementRead) {
      requests.push(
        fetch(`/api/library/series/${childSeriesId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lastReadVolume: nextLastRead }),
        }),
      );
    }

    const [toggleRes] = await Promise.all(requests);
    if (toggleRes.ok) {
      await loadDetail();
    } else {
      await loadDetail();
      showToast('Impossible de mettre à jour ce tome', 'error');
    }
  }

  async function handleQuickBuyNext() {
    if (!canEdit || !series?.nextToBuy) return;
    const target = series.nextToBuy;
    await handleToggleVolume(target);
    showToast(`Tome ${target} ajouté ✓`);
  }

  async function handleBatchOwned(e: FormEvent) {
    e.preventDefault();
    const upTo = Number(batchUpTo);
    if (!upTo || upTo < 1) return;
    const res = await fetch(`/api/library/series/${childSeriesId}/batch-owned`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upTo }),
    });
    if (res.ok) {
      setBatchUpTo('');
      showToast(`Tomes 1 à ${upTo} validés ✓`);
      await loadDetail();
    }
  }

  async function handleUpdateLastRead(nextVal: number) {
    if (!canEdit || !series) return;
    const clamped = Math.max(0, nextVal);
    setSeries({ ...series, lastReadVolume: clamped });
    await fetch(`/api/library/series/${childSeriesId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lastReadVolume: clamped }),
    });
  }

  async function handleUpdateTotalFr(nextVal: number) {
    if (!canEdit || !series) return;
    const clamped = Math.max(0, nextVal);
    await fetch(`/api/library/series/${childSeriesId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ totalVolumesEditionFr: clamped }),
    });
    await loadDetail();
  }

  async function handleUpdateLocation(nextLoc: SeriesLocation) {
    if (!canEdit || !series) return;
    setSeries({ ...series, location: nextLoc });
    const res = await fetch(`/api/library/series/${childSeriesId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location: nextLoc }),
    });
    if (res.ok) {
      showToast(`Maison : ${LOCATION_LABELS[nextLoc]}`);
    }
  }

  async function handleUpdateRating(stars: number) {
    if (!series || !canEdit) return;
    const nextRating = series.rating === stars ? null : stars;
    setSeries({ ...series, rating: nextRating });
    const res = await fetch(`/api/library/series/${childSeriesId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: nextRating }),
    });
    if (res.ok) {
      showToast(nextRating ? `Note : ${nextRating}/5 ★` : 'Note retirée');
    }
  }

  async function handleSaveReview(e: FormEvent) {
    e.preventDefault();
    if (!series || !canEdit) return;
    const clean = reviewText.trim() || null;
    const res = await fetch(`/api/library/series/${childSeriesId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ review: clean }),
    });
    if (res.ok) {
      setSeries({ ...series, review: clean });
      showToast('Avis enregistré ✓');
    }
  }

  async function confirmDeleteSeries() {
    setShowDeleteConfirm(false);
    const res = await fetch(`/api/library/series/${childSeriesId}`, { method: 'DELETE' });
    if (res.ok) onBack();
  }

  function openVolumeOptions(v: VolumeItem) {
    setEditingVolume(v);
    setEditVariant(v.editionVariant);
    setEditWantedCollector(v.wantedAsCollector);
    setEditEndNum(v.volumeNumberEnd ? String(v.volumeNumberEnd) : '');
    setEditNotes(v.notes ?? '');
  }

  async function saveVolumeOptions(e: FormEvent) {
    e.preventDefault();
    if (!editingVolume) return;
    await fetch(`/api/library/volumes/${editingVolume.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        editionVariant: editVariant,
        wantedAsCollector: editWantedCollector,
        volumeNumberEnd: editEndNum ? Number(editEndNum) : null,
        notes: editNotes.trim() || null,
      }),
    });
    setEditingVolume(null);
    showToast(`Options du T.${editingVolume.volumeNumber} enregistrées`);
    await loadDetail();
  }

  async function handleAddSpinoff(e: FormEvent) {
    e.preventDefault();
    if (!spinoffTitle.trim()) return;
    const res = await fetch(`/api/library/series/${childSeriesId}/volumes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: spinoffCat,
        volumeNumber: Number(spinoffNum) || 0,
        customTitle: spinoffTitle.trim(),
        status: 'OWNED',
      }),
    });
    if (res.ok) {
      setSpinoffTitle('');
      showToast('Hors-série ajouté ✓');
      await loadDetail();
    }
  }

  if (loading || !series) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-5 w-20 rounded bg-slate-800" />
        <div className="flex gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="h-28 w-20 rounded-xl bg-slate-800 shrink-0" />
          <div className="flex-1 space-y-2.5 py-1">
            <div className="h-5 w-2/3 rounded bg-slate-800" />
            <div className="h-4 w-1/3 rounded bg-slate-800/70" />
            <div className="h-6 w-36 rounded-full bg-slate-800" />
          </div>
        </div>
      </div>
    );
  }

  const mainVolumes = volumes.filter((v) => v.category === 'MAIN');
  const spinoffVolumes = volumes.filter((v) => v.category !== 'MAIN');

  const volumeByNumber = new Map<number, VolumeItem>();
  let maxVolInDb = 0;
  for (const v of mainVolumes) {
    const end = v.volumeNumberEnd && v.volumeNumberEnd >= v.volumeNumber ? v.volumeNumberEnd : v.volumeNumber;
    for (let n = v.volumeNumber; n <= end; n++) {
      volumeByNumber.set(n, v);
      if (n > maxVolInDb) maxVolInDb = n;
    }
  }

  const gridCount = Math.max(series.totalVolumesEditionFr, maxVolInDb, 12);
  const gridNumbers = Array.from({ length: gridCount }, (_, i) => i + 1);

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Retour</span>
        </button>

        {canEdit && (
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Retirer</span>
          </button>
        )}
      </div>

      <div className="relative overflow-hidden flex gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        {series.coverUrl && (
          <>
            <img
              src={series.coverUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-2xl scale-110"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/75 to-slate-950/60"
            />
          </>
        )}
        <CoverImage
          src={series.coverUrl}
          alt={series.titleFr}
          className="relative h-28 w-20 rounded-xl shrink-0 shadow-lg ring-1 ring-white/10"
        />

        <div className="relative min-w-0 flex-1 space-y-2">
          <div>
            <h2 className="text-lg font-bold text-white leading-tight">{series.titleFr}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 font-medium text-indigo-300">
                {EDITION_LABELS[series.trackedEdition]}
              </span>
              {series.publisherFr && (
                <span className="rounded-md bg-slate-800/90 px-2 py-0.5 text-slate-300">
                  {series.publisherFr}
                </span>
              )}
              {!canEdit && (
                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-amber-300">
                  Lecture seule
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span>
              <strong className="text-white">{series.ownedCount}</strong> /{' '}
              {series.totalVolumesEditionFr || '?'} tomes
            </span>
            {canEdit && series.nextToBuy && (
              <button
                type="button"
                onClick={handleQuickBuyNext}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer transition-colors active:scale-95"
              >
                <ShoppingBag className="h-3 w-3" />
                <span>J&apos;ai acheté le T.{series.nextToBuy}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
            <BookMarked className="h-4 w-4 text-indigo-400" />
            <span>Dernier tome lu</span>
          </div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                type="button"
                aria-label="Diminuer le dernier tome lu"
                onClick={() => handleUpdateLastRead(series.lastReadVolume - 1)}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
            )}
            <span className="min-w-10 text-center font-mono text-sm font-bold text-white">
              T.{series.lastReadVolume}
            </span>
            {canEdit && (
              <button
                type="button"
                aria-label="Augmenter le dernier tome lu"
                onClick={() => handleUpdateLastRead(series.lastReadVolume + 1)}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Home className="h-4 w-4 text-sky-400" />
            <span>Maison</span>
          </div>
          <div className="flex items-center gap-1">
            {(['PAPA', 'MAMAN', 'SHARED'] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                disabled={!canEdit}
                aria-pressed={series.location === loc}
                onClick={() => handleUpdateLocation(loc)}
                className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                  series.location === loc
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                } ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
              >
                {LOCATION_LABELS[loc]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {(canEdit || series.rating || series.review) && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowManageDrawer((prev) => !prev)}
            aria-expanded={showManageDrawer}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-slate-900/90 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300 min-w-0">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>Note, parutions VF &amp; saisie express</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {series.rating && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                  {series.rating}/5
                </span>
              )}
              <ChevronDown
                className={`h-4 w-4 text-slate-400 transition-transform ${
                  showManageDrawer ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          {showManageDrawer && (
            <div className="border-t border-slate-800/80 p-3.5 space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-300">Note &amp; Avis</span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((n) => {
                      const filled = (series.rating ?? 0) >= n;
                      return (
                        <button
                          key={n}
                          type="button"
                          disabled={!canEdit}
                          aria-label={`Noter ${n} sur 5`}
                          onClick={() => void handleUpdateRating(n)}
                          className={`p-0.5 ${canEdit ? 'cursor-pointer hover:scale-110 transition-transform' : 'cursor-default'}`}
                          title={`${n}/5`}
                        >
                          <Star
                            className={`h-4 w-4 ${
                              filled ? 'fill-amber-400 text-amber-400' : 'text-slate-600'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {canEdit ? (
                  <form onSubmit={handleSaveReview} className="flex gap-2">
                    <input
                      type="text"
                      value={reviewText}
                      onChange={(e) => setReviewText(e.target.value)}
                      placeholder="Ton avis sur la série (coup de cœur, style...)"
                      className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                    >
                      OK
                    </button>
                  </form>
                ) : (
                  series.review && (
                    <p className="text-xs text-slate-300 italic">« {series.review} »</p>
                  )
                )}
              </div>

              {canEdit && (
                <>
                  <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5">
                    <span className="text-xs font-medium text-slate-300">Tomes parus en VF</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Diminuer le nombre de tomes parus en VF"
                        onClick={() => handleUpdateTotalFr(series.totalVolumesEditionFr - 1)}
                        className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-10 text-center font-mono text-sm font-bold text-white">
                        {series.totalVolumesEditionFr}
                      </span>
                      <button
                        type="button"
                        aria-label="Augmenter le nombre de tomes parus en VF"
                        onClick={() => handleUpdateTotalFr(series.totalVolumesEditionFr + 1)}
                        className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <form
                    onSubmit={handleBatchOwned}
                    className="flex items-center gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 p-2.5"
                  >
                    <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span className="text-xs text-slate-300 shrink-0">J&apos;ai du T.1 au</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={batchUpTo}
                      onChange={(e) => setBatchUpTo(e.target.value)}
                      aria-label="Numéro du dernier tome possédé"
                      placeholder="ex: 12"
                      className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="ml-auto flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Valider</span>
                    </button>
                  </form>
                </>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto no-scrollbar border-b border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setSubTab('main')}
          aria-pressed={subTab === 'main'}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
            subTab === 'main'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-900 text-slate-400 hover:text-slate-200'
          }`}
        >
          Tomes ({series.ownedCount})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('characters')}
          aria-pressed={subTab === 'characters'}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
            subTab === 'characters'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-900 text-slate-400 hover:text-slate-200'
          }`}
        >
          Top 3 Persos ({characters.filter((c) => c.rank !== null).length}/3)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('spinoff')}
          aria-pressed={subTab === 'spinoff'}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
            subTab === 'spinoff'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-900 text-slate-400 hover:text-slate-200'
          }`}
        >
          Hors-séries ({spinoffVolumes.length})
        </button>
      </div>

      {subTab === 'main' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Lu
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Possédé
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-700" /> Manquant
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> Prêté
              </span>
              <span className="flex items-center gap-1">
                <Star className="h-3 w-3 text-yellow-400 fill-yellow-400" /> Collector
              </span>
              {isParent && (
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-purple-500" /> Secret
                </span>
              )}
            </div>

            {canEdit && (
              <button
                type="button"
                onClick={() => setGridMode(gridMode === 'toggle' ? 'options' : 'toggle')}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                  gridMode === 'options'
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>{gridMode === 'options' ? 'Mode Options (actif)' : 'Mode Options'}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-8 gap-2">
            {gridNumbers.map((num) => {
              const vol = volumeByNumber.get(num);
              const status = vol?.status ?? 'MISSING';
              const isSecret = isParent && vol?.secretGiftStatus === 'BOUGHT_SECRET';
              const isRead = status === 'OWNED' && num <= series.lastReadVolume;
              const isCollector = vol?.editionVariant === 'COLLECTOR';
              const isDouble = Boolean(vol?.volumeNumberEnd && vol.volumeNumberEnd > vol.volumeNumber);

              let colorClass = 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600';
              let stateLabel = 'Manquant';
              if (isSecret) {
                colorClass = 'border-purple-500/60 bg-purple-500/20 text-purple-200';
                stateLabel = 'Cadeau secret';
              } else if (status === 'LOANED') {
                colorClass = 'border-amber-500/60 bg-amber-500/20 text-amber-200';
                stateLabel = 'Prêté';
              } else if (isRead) {
                colorClass = 'border-sky-500/60 bg-sky-500/20 text-sky-200';
                stateLabel = 'Lu';
              } else if (status === 'OWNED') {
                colorClass = 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200';
                stateLabel = 'Possédé';
              }

              const optionsDisabled =
                gridMode === 'options' && !isParent && (!vol || vol.id < 0);

              return (
                <div key={num} className="relative">
                  <button
                    type="button"
                    disabled={!canEdit || optionsDisabled}
                    aria-label={`Tome ${num} — ${stateLabel}`}
                    title={`Tome ${num} — ${stateLabel}`}
                    onClick={() => {
                      if (gridMode === 'options') {
                        if (vol && vol.id > 0) {
                          openVolumeOptions(vol);
                        } else if (isParent) {
                          setSecretPromptNum(num);
                        }
                      } else {
                        void handleToggleVolume(num);
                      }
                    }}
                    className={`w-full min-h-11 aspect-square rounded-xl border flex flex-col items-center justify-center text-sm font-bold transition-all active:scale-95 ${colorClass} ${
                      canEdit && !optionsDisabled ? 'cursor-pointer' : 'cursor-default opacity-80'
                    } ${gridMode === 'options' && !optionsDisabled ? 'ring-1 ring-amber-400/40' : ''}`}
                  >
                    <span>{num}</span>
                    {isDouble && (
                      <span className="text-[9px] font-normal opacity-80">
                        {vol!.volumeNumber}-{vol!.volumeNumberEnd}
                      </span>
                    )}
                  </button>

                  {isCollector && (
                    <Star className="h-3 w-3 text-yellow-400 fill-yellow-400 absolute top-1 left-1 pointer-events-none" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : subTab === 'characters' ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">
            {canEdit
              ? 'Touchez un personnage pour le classer dans le Top 1, 2 ou 3 (ou pour le retirer).'
              : 'Personnages préférés pour cette série :'}
          </p>
          {characters.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
              Aucun personnage disponible pour cette série.
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {characters.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleToggleFavoriteChar(ch)}
                  className={`relative flex flex-col items-center rounded-xl border p-2 text-center transition-all ${
                    ch.rank
                      ? 'border-amber-500/60 bg-amber-500/15'
                      : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                  } ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {ch.rank && (
                    <span className="absolute top-1.5 right-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                      #{ch.rank}
                    </span>
                  )}
                  {ch.imageUrl ? (
                    <img
                      src={ch.imageUrl}
                      alt={ch.name}
                      className="h-16 w-16 rounded-full object-cover bg-slate-800"
                    />
                  ) : (
                    <div className="h-16 w-16 rounded-full bg-slate-800" />
                  )}
                  <span className="mt-1.5 text-[11px] font-medium text-slate-200 line-clamp-2">
                    {ch.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {spinoffVolumes.length === 0 ? (
            <p className="text-sm text-slate-400">Aucun hors-série ou spin-off enregistré.</p>
          ) : (
            <ul className="space-y-2">
              {spinoffVolumes.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <span className="font-medium text-white">
                      {v.customTitle || `Tome ${v.volumeNumber}`}
                    </span>
                    <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                      {VOLUME_CATEGORY_LABELS[v.category]}
                    </span>
                  </div>
                  <span className="text-xs text-emerald-400 font-medium">
                    {VOLUME_STATUS_LABELS[v.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {canEdit && (
            <form
              onSubmit={handleAddSpinoff}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5"
            >
              <div className="text-xs font-semibold text-slate-200">
                Ajouter un Tome 0 / Guidebook / Roman / Coffret
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={spinoffCat}
                  onChange={(e) => setSpinoffCat(e.target.value as VolumeCategory)}
                  aria-label="Catégorie"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                >
                  <option value="SPINOFF">Spin-off / T.0</option>
                  <option value="GUIDEBOOK">Guidebook</option>
                  <option value="NOVEL">Roman</option>
                  <option value="BOXSET">Coffret</option>
                </select>
                <input
                  type="number"
                  min={0}
                  value={spinoffNum}
                  onChange={(e) => setSpinoffNum(e.target.value)}
                  aria-label="Numéro"
                  placeholder="N°"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  required
                  value={spinoffTitle}
                  onChange={(e) => setSpinoffTitle(e.target.value)}
                  placeholder="Titre (ex: Tome 0)"
                  className="col-span-3 sm:col-span-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Ajouter
              </button>
            </form>
          )}
        </div>
      )}

      {editingVolume && (
        <ModalShell
          onClose={() => setEditingVolume(null)}
          ariaLabel={`Options du Tome ${editingVolume.volumeNumber}`}
          maxWidthClass="max-w-sm"
        >
          <form onSubmit={saveVolumeOptions} className="space-y-3">
            <h3 className="text-sm font-bold text-white">
              Options du Tome {editingVolume.volumeNumber}
            </h3>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Variante d&apos;édition</label>
              <select
                value={editVariant}
                onChange={(e) => setEditVariant(e.target.value as EditionVariant)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="CLASSIC">Classique</option>
                <option value="COLLECTOR">Collector / Limitée ★</option>
                <option value="PERFECT">Perfect</option>
                <option value="DOUBLE">Double / Omnibus</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Couvre jusqu&apos;au tome (si tome double, ex: 2)
              </label>
              <input
                type="number"
                min={editingVolume.volumeNumber}
                value={editEndNum}
                onChange={(e) => setEditEndNum(e.target.value)}
                placeholder="Laisser vide si simple"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={editWantedCollector}
                onChange={(e) => setEditWantedCollector(e.target.checked)}
                className="rounded border-slate-700"
              />
              <span>Souhaité en version Collector</span>
            </label>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Notes</label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Ex: Jaquette alternative..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Prêt</span>
              </div>

              {editingVolume.status === 'LOANED' ? (
                <button
                  type="button"
                  onClick={() => handleReturnVolume(editingVolume.id)}
                  className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  Marquer comme rendu !
                </button>
              ) : (
                <div className="space-y-2">
                  {siblings.filter((s) => s.id !== series.childId).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {siblings
                        .filter((s) => s.id !== series.childId)
                        .map((sib) => (
                          <button
                            key={sib.id}
                            type="button"
                            onClick={() =>
                              handleLoanVolume(editingVolume.id, { loanedToUserId: sib.id })
                            }
                            className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 transition-colors cursor-pointer"
                          >
                            Prêter à {sib.displayName}
                          </button>
                        ))}
                    </div>
                  )}

                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={friendLoanName}
                      onChange={(e) => setFriendLoanName(e.target.value)}
                      placeholder="Ou prénom d'un copain..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!friendLoanName.trim()}
                      onClick={() =>
                        handleLoanVolume(editingVolume.id, { loanedToName: friendLoanName.trim() })
                      }
                      className="rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      Prêter
                    </button>
                  </div>
                </div>
              )}
            </div>

            {isParent && (
              <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-300">
                  <Gift className="h-3.5 w-3.5" />
                  <span>Cadeau secret (Parents uniquement)</span>
                </div>
                {editingVolume.secretGiftStatus === 'BOUGHT_SECRET' ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleSecretAction(editingVolume.volumeNumber, 'GIFT_NOW')}
                      className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      Offrir maintenant !
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSecretAction(editingVolume.volumeNumber, 'CANCEL_SECRET')}
                      className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                ) : editingVolume.status === 'MISSING' ? (
                  <button
                    type="button"
                    onClick={() => handleSecretAction(editingVolume.volumeNumber, 'BUY_SECRET')}
                    className="w-full rounded-lg bg-purple-600 hover:bg-purple-500 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    Marquer « Acheté en secret »
                  </button>
                ) : (
                  <p className="text-[11px] text-slate-400">Déjà possédé dans sa bibliothèque.</p>
                )}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingVolume(null)}
                className="flex-1 rounded-xl border border-slate-700 py-2.5 text-xs text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {secretPromptNum !== null && isParent && (
        <ModalShell
          onClose={() => setSecretPromptNum(null)}
          ariaLabel={`Tome ${secretPromptNum} manquant`}
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white">
              Tome {secretPromptNum} (Manquant)
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Souhaitez-vous acheter ce tome en secret pour un futur cadeau ? Il restera invisible
              pour l&apos;enfant jusqu&apos;à ce que vous cliquiez sur « Offrir ».
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => handleSecretAction(secretPromptNum, 'BUY_SECRET')}
                className="w-full rounded-xl bg-purple-600 hover:bg-purple-500 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Marquer « Acheté en secret » 🎁
              </button>
              <button
                type="button"
                onClick={() => setSecretPromptNum(null)}
                className="w-full rounded-xl border border-slate-700 py-2.5 text-xs text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {showDeleteConfirm && (
        <ConfirmModal
          title="Retirer cette série ?"
          message={`« ${series.titleFr} » et ses tomes associés seront retirés de cette bibliothèque.`}
          confirmLabel="Retirer"
          onConfirm={confirmDeleteSeries}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      <ToastBanner toast={toast} />
    </div>
  );
}
