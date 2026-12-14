import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Layers, Plus, Search } from 'lucide-react';
import {
  EDITION_LABELS,
  type ChildProfile,
  type LibrarySeriesItem,
  type SafeUser,
} from '../types';
import { AddSeriesModal } from './AddSeriesModal';
import { SeriesDetailView } from './SeriesDetailView';

interface LibraryViewProps {
  currentUser: SafeUser;
}

export function LibraryView({ currentUser }: LibraryViewProps) {
  const isParent = currentUser.role === 'PARENT';
  const [children, setChildren] = useState<ChildProfile[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<number | 'ALL' | null>(null);
  const [series, setSeries] = useState<LibrarySeriesItem[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);

  const [filterMode, setFilterMode] = useState<'all' | 'to_read'>('all');
  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [openSeriesId, setOpenSeriesId] = useState<number | null>(null);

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

  if (openSeriesId !== null) {
    return (
      <SeriesDetailView
        childSeriesId={openSeriesId}
        isParent={isParent}
        onBack={() => {
          setOpenSeriesId(null);
          void loadSeries();
        }}
      />
    );
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-400">Chargement...</div>;
  }

  if (children.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center space-y-2">
        <BookOpen className="h-8 w-8 text-indigo-400 mx-auto" />
        <h2 className="text-base font-semibold text-white">Aucun compte Enfant</h2>
        <p className="text-sm text-slate-400">
          {isParent
            ? 'Créez un premier compte Enfant dans l’onglet Famille pour démarrer sa bibliothèque.'
            : 'Demandez à un parent de créer les profils de la famille.'}
        </p>
      </div>
    );
  }

  const activeChild =
    selectedChildId === 'ALL'
      ? children[0]
      : children.find((c) => c.id === selectedChildId) ?? children[0];

  const filteredSeries = series.filter((s) => {
    if (filterMode === 'to_read' && s.maxOwned <= s.lastReadVolume) return false;
    if (search.trim() && !s.titleFr.toLowerCase().includes(search.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const totalOwnedInView = filteredSeries.reduce((acc, s) => acc + s.ownedCount, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {isParent && (
          <button
            onClick={() => setSelectedChildId('ALL')}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
              selectedChildId === 'ALL'
                ? 'bg-indigo-600 text-white'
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
              onClick={() => setSelectedChildId(child.id)}
              className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: child.avatarColor }}
              />
              <span>{child.isOwn ? 'Ma biblio' : child.displayName}</span>
              {!child.canEdit && <span className="text-[10px] opacity-70">(Lecture)</span>}
            </button>
          );
        })}

        {canEdit && activeChild && (
          <button
            onClick={() => setShowAddModal(true)}
            className="ml-auto flex items-center gap-1 rounded-full bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer les séries..."
            className="w-full rounded-xl border border-slate-800 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <button
          onClick={() => setFilterMode(filterMode === 'all' ? 'to_read' : 'all')}
          className={`rounded-xl border px-3 py-2 text-xs font-medium shrink-0 cursor-pointer ${
            filterMode === 'to_read'
              ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300'
              : 'border-slate-800 bg-slate-900 text-slate-400'
          }`}
        >
          À lire
        </button>
      </div>

      {filteredSeries.length > 0 && (
        <div className="flex items-center justify-between text-xs text-slate-400 px-1">
          <span>
            {filteredSeries.length} série{filteredSeries.length > 1 ? 's' : ''}
          </span>
          <span>{totalOwnedInView} tomes possédés</span>
        </div>
      )}

      {filteredSeries.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center">
          <p className="text-sm text-slate-400">
            Aucune série trouvée dans cette bibliothèque.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredSeries.map((item) => (
            <button
              key={item.id}
              onClick={() => setOpenSeriesId(item.id)}
              className="flex gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3 text-left hover:border-indigo-500/50 transition-colors cursor-pointer"
            >
              {item.coverUrl ? (
                <img
                  src={item.coverUrl}
                  alt={item.titleFr}
                  className="h-24 w-16 rounded-lg object-cover shrink-0 bg-slate-800"
                />
              ) : (
                <div className="h-24 w-16 rounded-lg bg-slate-800 shrink-0" />
              )}

              <div className="min-w-0 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-sm text-white truncate">{item.titleFr}</h3>
                    {selectedChildId === 'ALL' && item.childDisplayName && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200 shrink-0">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: item.childAvatarColor ?? '#10b981' }}
                        />
                        {item.childDisplayName}
                      </span>
                    )}
                  </div>
                  <span className="inline-block mt-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {EDITION_LABELS[item.trackedEdition]}
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {item.ownedCount}
                      {item.totalVolumesEditionFr > 0 ? ` / ${item.totalVolumesEditionFr}` : ''} tomes
                    </span>
                    <span>Lu T.{item.lastReadVolume}</span>
                  </div>
                  {item.nextToBuy && (
                    <div className="inline-block rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Prochain : T.{item.nextToBuy}
                    </div>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {showAddModal && activeChild && (
        <AddSeriesModal
          childId={activeChild.id}
          childName={activeChild.displayName}
          childrenList={selectedChildId === 'ALL' ? children : undefined}
          onClose={() => setShowAddModal(false)}
          onCreated={() => {
            setShowAddModal(false);
            void loadSeries();
          }}
        />
      )}
    </div>
  );
}
