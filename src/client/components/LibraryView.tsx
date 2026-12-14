import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Check,
  Home,
  Layers,
  LayoutGrid,
  List,
  Plus,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  EDITION_LABELS,
  LOCATION_LABELS,
  type ChildProfile,
  type LibrarySeriesItem,
  type SafeUser,
  type SeriesLocation,
} from '../types';
import { AddSeriesModal } from './AddSeriesModal';
import { CoverImage } from './CoverImage';
import { SeriesDetailView } from './SeriesDetailView';
import { ToastBanner, type ToastMessage } from './Toast';

interface LibraryViewProps {
  currentUser: SafeUser;
  openSeriesId: number | null;
  onOpenSeriesChange: (id: number | null) => void;
}

export function LibraryView({
  currentUser,
  openSeriesId,
  onOpenSeriesChange,
}: LibraryViewProps) {
  const isParent = currentUser.role === 'PARENT';
  const [children, setChildren] = useState<ChildProfile[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<number | 'ALL' | null>(null);
  const [series, setSeries] = useState<LibrarySeriesItem[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);

  const [filterMode, setFilterMode] = useState<'all' | 'to_read' | 'incomplete'>('all');
  const [locationFilter, setLocationFilter] = useState<'ALL' | SeriesLocation>('ALL');
  const [sortBy, setSortBy] = useState<'title' | 'unread' | 'rating' | 'volumes'>('title');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [bagMode, setBagMode] = useState(false);
  const [bagSelectedIds, setBagSelectedIds] = useState<number[]>([]);

  function showToast(text: string, type: 'success' | 'error' = 'success') {
    const id = Date.now();
    setToast({ id, text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2600);
  }

  useEffect(() => {
    async function loadChildren() {
      const res = await fetch('/api/library/children');
      if (!res.ok) return;
      const data = (await res.json()) as { children: ChildProfile[] };
      setChildren(data.children);
      if (isParent) {
        setSelectedChildId('ALL');
      } else {
        setSelectedChildId(currentUser.id);
      }
      setLoading(false);
    }
    void loadChildren();
  }, [currentUser.id, isParent]);

  const loadSeries = useCallback(async () => {
    if (!selectedChildId) return;
    const url =
      selectedChildId === 'ALL' ? '/api/library/all' : `/api/library/${selectedChildId}`;
    const res = await fetch(url);
    if (!res.ok) return;
    const data = (await res.json()) as { canEdit: boolean; series: LibrarySeriesItem[] };
    setCanEdit(data.canEdit);
    setSeries(data.series);
  }, [selectedChildId]);

  useEffect(() => {
    void loadSeries();
  }, [loadSeries]);

  async function handleBatchMoveLocation(location: SeriesLocation) {
    if (bagSelectedIds.length === 0) return;
    const res = await fetch('/api/library/series/batch-location', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ childSeriesIds: bagSelectedIds, location }),
    });
    if (res.ok) {
      showToast(`${bagSelectedIds.length} série(s) déplacée(s) → ${LOCATION_LABELS[location]} ✓`);
      setBagSelectedIds([]);
      setBagMode(false);
      await loadSeries();
    } else {
      showToast('Erreur lors du déplacement', 'error');
    }
  }

  function toggleBagSelection(id: number) {
    setBagSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  if (openSeriesId !== null) {
    return (
      <SeriesDetailView
        childSeriesId={openSeriesId}
        isParent={isParent}
        onBack={() => {
          onOpenSeriesChange(null);
          void loadSeries();
        }}
      />
    );
  }

  if (loading) {
    return (
      <div className="space-y-3.5 animate-pulse">
        <div className="flex gap-2">
          <div className="h-8 w-20 rounded-full bg-slate-800/80" />
          <div className="h-8 w-24 rounded-full bg-slate-800/80" />
          <div className="h-8 w-24 rounded-full bg-slate-800/80" />
        </div>
        <div className="h-9 w-full rounded-xl bg-slate-900 border border-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="flex gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-3"
            >
              <div className="h-24 w-16 rounded-lg bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2 py-1">
                <div className="h-4 w-3/4 rounded bg-slate-800" />
                <div className="h-3 w-1/3 rounded bg-slate-800/70" />
                <div className="mt-4 h-1.5 w-full rounded-full bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (children.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center space-y-2">
        <BookOpen className="h-8 w-8 text-indigo-400 mx-auto" />
        <h2 className="text-base font-semibold text-white">Aucun compte Enfant</h2>
        <p className="text-sm text-slate-400">
          {isParent
            ? 'Créez un premier compte Enfant dans l’onglet Admin pour démarrer sa bibliothèque.'
            : 'Demandez à un parent de créer les profils de la famille.'}
        </p>
      </div>
    );
  }

  const activeChild =
    selectedChildId === 'ALL'
      ? children[0]
      : children.find((c) => c.id === selectedChildId) ?? children[0];

  const unreadVolumesTotal = series.reduce(
    (acc, s) => acc + Math.max(0, s.maxOwned - s.lastReadVolume),
    0,
  );

  const hasActiveFilters =
    filterMode !== 'all' || locationFilter !== 'ALL' || search.trim().length > 0;

  const filteredSeries = series
    .filter((s) => {
      if (filterMode === 'to_read' && s.maxOwned <= s.lastReadVolume) return false;
      if (filterMode === 'incomplete' && !s.nextToBuy) return false;
      if (locationFilter !== 'ALL' && s.location !== locationFilter && s.location !== 'SHARED') {
        return false;
      }
      if (search.trim() && !s.titleFr.toLowerCase().includes(search.trim().toLowerCase())) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'unread') {
        const diff =
          Math.max(0, b.maxOwned - b.lastReadVolume) - Math.max(0, a.maxOwned - a.lastReadVolume);
        if (diff !== 0) return diff;
      } else if (sortBy === 'rating') {
        const diff = (b.rating ?? 0) - (a.rating ?? 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'volumes') {
        const diff = b.ownedCount - a.ownedCount;
        if (diff !== 0) return diff;
      }
      return a.titleFr.localeCompare(b.titleFr, 'fr');
    });

  const totalOwnedInView = filteredSeries.reduce((acc, s) => acc + s.ownedCount, 0);

  function resetFilters() {
    setFilterMode('all');
    setLocationFilter('ALL');
    setSearch('');
  }

  return (
    <div className="space-y-3.5 pb-16">
      {!isParent && unreadVolumesTotal > 0 && selectedChildId === currentUser.id && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2.5 text-xs text-indigo-200">
          <span className="flex items-center gap-2 font-medium">
            <Sparkles className="h-4 w-4 text-indigo-400 shrink-0" />
            <span>
              {unreadVolumesTotal} tome{unreadVolumesTotal > 1 ? 's' : ''} non lu
              {unreadVolumesTotal > 1 ? 's' : ''} t&apos;attendent !
            </span>
          </span>
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'to_read' ? 'all' : 'to_read')}
            className="font-semibold text-indigo-300 underline shrink-0 cursor-pointer"
          >
            {filterMode === 'to_read' ? 'Tout voir' : 'Filtrer'}
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {isParent && (
          <button
            type="button"
            onClick={() => setSelectedChildId('ALL')}
            aria-pressed={selectedChildId === 'ALL'}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
              selectedChildId === 'ALL'
                ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-950/50'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Tous</span>
          </button>
        )}

        {children.map((child) => {
          const active = selectedChildId === child.id;
          return (
            <button
              key={child.id}
              type="button"
              onClick={() => setSelectedChildId(child.id)}
              aria-pressed={active}
              className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-950/50'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full ring-1 ring-white/20"
                style={{ backgroundColor: child.avatarColor }}
              />
              <span>{child.isOwn ? 'Ma biblio' : child.displayName}</span>
              {!child.canEdit && <span className="text-[10px] opacity-70">(Lecture)</span>}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Filtrer les séries"
            placeholder="Filtrer les séries..."
            className="w-full rounded-xl border border-slate-800 bg-slate-900 pl-9 pr-8 py-2 text-xs text-white placeholder-slate-500 transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Effacer la recherche"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setBagMode((v) => !v);
              setBagSelectedIds([]);
            }}
            title="Préparer le sac (déplacer plusieurs séries entre Papa et Maman)"
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium cursor-pointer ${
              bagMode
                ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            <Briefcase className="h-4 w-4" />
            <span className="hidden sm:inline">Sac</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setViewMode(viewMode === 'list' ? 'grid' : 'list')}
          aria-label={viewMode === 'list' ? 'Passer en vue couvertures' : 'Passer en vue liste'}
          title={viewMode === 'list' ? 'Vue couvertures' : 'Vue liste'}
          className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:border-slate-700 hover:text-white transition-colors cursor-pointer"
        >
          {viewMode === 'list' ? (
            <LayoutGrid className="h-4 w-4" />
          ) : (
            <List className="h-4 w-4" />
          )}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            aria-pressed={filterMode === 'all'}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              filterMode === 'all'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Toutes
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('to_read')}
            aria-pressed={filterMode === 'to_read'}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              filterMode === 'to_read'
                ? 'bg-indigo-500/20 text-indigo-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            À lire
          </button>
          {isParent && (
            <button
              type="button"
              onClick={() => setFilterMode('incomplete')}
              aria-pressed={filterMode === 'incomplete'}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                filterMode === 'incomplete'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              À compléter
            </button>
          )}
        </div>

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

      {series.length > 0 && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 px-0.5">
          <span>
            {filteredSeries.length} série{filteredSeries.length > 1 ? 's' : ''} •{' '}
            {totalOwnedInView} tome{totalOwnedInView > 1 ? 's' : ''}
          </span>
          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer"
              >
                Réinitialiser
              </button>
            )}
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'title' | 'unread' | 'rating' | 'volumes')
              }
              aria-label="Trier les séries"
              className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 focus:border-indigo-500 focus:outline-none cursor-pointer"
            >
              <option value="title">Tri : A–Z</option>
              <option value="unread">Tri : À lire</option>
              <option value="rating">Tri : Note ★</option>
              <option value="volumes">Tri : Nb tomes</option>
            </select>
          </div>
        </div>
      )}

      {filteredSeries.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center space-y-3">
          <BookOpen className="h-8 w-8 text-slate-600 mx-auto" />
          <p className="text-sm text-slate-300 font-medium">
            {hasActiveFilters
              ? 'Aucune série ne correspond à ces filtres.'
              : 'Aucune série dans cette bibliothèque.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Réinitialiser les filtres
            </button>
          ) : (
            canEdit &&
            activeChild && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Ajouter une première série</span>
              </button>
            )
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
          {filteredSeries.map((item) => {
            const denom =
              item.totalVolumesEditionFr > 0 ? item.totalVolumesEditionFr : item.ownedCount;
            const ownedPct =
              denom > 0 ? Math.min(100, Math.round((item.ownedCount / denom) * 100)) : 0;
            const readPct =
              denom > 0 ? Math.min(ownedPct, Math.round((item.lastReadVolume / denom) * 100)) : 0;
            const isComplete =
              item.totalVolumesEditionFr > 0 && item.ownedCount >= item.totalVolumesEditionFr;
            const isBagSelected = bagSelectedIds.includes(item.id);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  bagMode ? toggleBagSelection(item.id) : onOpenSeriesChange(item.id)
                }
                className={`group relative flex flex-col text-left active:scale-[0.98] transition-transform cursor-pointer ${
                  isBagSelected ? 'ring-2 ring-sky-400 rounded-xl p-0.5' : ''
                }`}
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-900 group-hover:border-indigo-500/60 transition-colors shadow-sm">
                  <CoverImage
                    src={item.coverUrl}
                    alt={item.titleFr}
                    showFallbackTitle
                    className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                  />

                  {bagMode && (
                    <span
                      className={`absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full border ${
                        isBagSelected
                          ? 'bg-sky-500 border-sky-400 text-white'
                          : 'bg-slate-950/75 border-slate-600 text-transparent'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </span>
                  )}

                  {selectedChildId === 'ALL' && item.childDisplayName && (
                    <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-slate-950/85 backdrop-blur px-1.5 py-0.5 text-[9px] font-semibold text-white">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: item.childAvatarColor ?? '#10b981' }}
                      />
                      {item.childDisplayName}
                    </span>
                  )}

                  {item.nextToBuy && (
                    <span className="absolute bottom-2 right-1.5 rounded-md bg-emerald-600/95 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                      T.{item.nextToBuy}
                    </span>
                  )}

                  {denom > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-950/75">
                      <div
                        className={`absolute inset-y-0 left-0 ${
                          isComplete ? 'bg-emerald-500/45' : 'bg-indigo-500/45'
                        }`}
                        style={{ width: `${ownedPct}%` }}
                      />
                      <div
                        className={`absolute inset-y-0 left-0 ${
                          isComplete ? 'bg-emerald-400' : 'bg-sky-400'
                        }`}
                        style={{ width: `${readPct}%` }}
                      />
                    </div>
                  )}
                </div>
                <span className="mt-1.5 text-[11px] font-medium text-slate-200 line-clamp-1">
                  {item.titleFr}
                </span>
                <span className="text-[10px] text-slate-500">
                  {item.ownedCount}
                  {item.totalVolumesEditionFr > 0 ? `/${item.totalVolumesEditionFr}` : ''} tomes
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredSeries.map((item) => {
            const denom =
              item.totalVolumesEditionFr > 0 ? item.totalVolumesEditionFr : item.ownedCount;
            const ownedPct =
              denom > 0 ? Math.min(100, Math.round((item.ownedCount / denom) * 100)) : 0;
            const readPct =
              denom > 0 ? Math.min(ownedPct, Math.round((item.lastReadVolume / denom) * 100)) : 0;
            const isComplete =
              item.totalVolumesEditionFr > 0 && item.ownedCount >= item.totalVolumesEditionFr;
            const isBagSelected = bagSelectedIds.includes(item.id);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  bagMode ? toggleBagSelection(item.id) : onOpenSeriesChange(item.id)
                }
                className={`flex gap-3 rounded-2xl border p-3 text-left active:scale-[0.99] transition-all cursor-pointer ${
                  isBagSelected
                    ? 'border-sky-400 bg-sky-500/10'
                    : 'border-slate-800/90 bg-slate-900/80 hover:bg-slate-900 hover:border-indigo-500/50'
                }`}
              >
                <CoverImage
                  src={item.coverUrl}
                  alt={item.titleFr}
                  className="h-24 w-16 rounded-lg shrink-0"
                />

                <div className="min-w-0 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-sm text-white truncate">{item.titleFr}</h3>
                      {bagMode ? (
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full border shrink-0 ${
                            isBagSelected
                              ? 'bg-sky-500 border-sky-400 text-white'
                              : 'border-slate-600 text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      ) : (
                        selectedChildId === 'ALL' &&
                        item.childDisplayName && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200 shrink-0">
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: item.childAvatarColor ?? '#10b981' }}
                            />
                            {item.childDisplayName}
                          </span>
                        )
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {EDITION_LABELS[item.trackedEdition]}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                        <Home className="h-2.5 w-2.5" />
                        {LOCATION_LABELS[item.location]}
                      </span>
                      {item.rating && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                          {item.rating}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {denom > 0 && (
                      <div
                        className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
                        title={`Possédés : ${item.ownedCount} • Lus : ${item.lastReadVolume}`}
                      >
                        <div
                          className={`absolute inset-y-0 left-0 rounded-full transition-all ${
                            isComplete ? 'bg-emerald-500/35' : 'bg-indigo-500/35'
                          }`}
                          style={{ width: `${ownedPct}%` }}
                        />
                        <div
                          className={`absolute inset-y-0 left-0 rounded-full transition-all ${
                            isComplete
                              ? 'bg-emerald-400'
                              : 'bg-gradient-to-r from-indigo-400 to-sky-400'
                          }`}
                          style={{ width: `${readPct}%` }}
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>
                        {item.ownedCount}
                        {item.totalVolumesEditionFr > 0 ? ` / ${item.totalVolumesEditionFr}` : ''} t.
                      </span>
                      <div className="flex items-center gap-2">
                        <span>Lu T.{item.lastReadVolume}</span>
                        {item.nextToBuy && (
                          <span className="rounded-md bg-emerald-500/20 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            Prochain : T.{item.nextToBuy}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {bagMode && (
        <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] inset-x-4 z-30 mx-auto max-w-xl rounded-2xl border border-sky-500/40 bg-slate-900/95 backdrop-blur-md p-3 shadow-2xl shadow-black/50 flex flex-wrap items-center justify-between gap-2 animate-sheet-in">
          <span className="text-xs font-semibold text-sky-200">
            {bagSelectedIds.length} série{bagSelectedIds.length > 1 ? 's' : ''} sélectionnée
            {bagSelectedIds.length > 1 ? 's' : ''}
          </span>
          <div className="flex items-center gap-1.5">
            {(['PAPA', 'MAMAN', 'SHARED'] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                disabled={bagSelectedIds.length === 0}
                onClick={() => void handleBatchMoveLocation(loc)}
                className="rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
              >
                → {LOCATION_LABELS[loc]}
              </button>
            ))}
          </div>
        </div>
      )}

      {canEdit && activeChild && !bagMode && (
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          aria-label="Ajouter une série"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 sm:right-6 z-30 flex h-13 w-13 items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl shadow-emerald-950/60 ring-1 ring-emerald-400/30 transition-all active:scale-95 cursor-pointer"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}

      {showAddModal && activeChild && (
        <AddSeriesModal
          childId={activeChild.id}
          childName={activeChild.displayName}
          childrenList={selectedChildId === 'ALL' ? children : undefined}
          onClose={() => setShowAddModal(false)}
          onCreated={() => {
            setShowAddModal(false);
            showToast('Série ajoutée à la bibliothèque ✓');
            void loadSeries();
          }}
        />
      )}

      <ToastBanner toast={toast} />
    </div>
  );
}

