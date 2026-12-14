import { useEffect, useState, type FormEvent } from 'react';
import { BookPlus, Loader2, Search, X } from 'lucide-react';
import {
  EDITION_LABELS,
  LOCATION_LABELS,
  type AniListSearchResult,
  type ChildProfile,
  type SeriesLocation,
  type TrackedEdition,
} from '../types';

interface AddSeriesModalProps {
  childId: number;
  childName: string;
  childrenList?: ChildProfile[];
  onClose: () => void;
  onCreated: () => void;
}

export function AddSeriesModal({
  childId,
  childName,
  childrenList,
  onClose,
  onCreated,
}: AddSeriesModalProps) {
  const [targetChildId, setTargetChildId] = useState(childId);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<AniListSearchResult[]>([]);
  const [selected, setSelected] = useState<AniListSearchResult | null>(null);
  const [manualMode, setManualMode] = useState(false);

  const [manualTitle, setManualTitle] = useState('');
  const [trackedEdition, setTrackedEdition] = useState<TrackedEdition>('CLASSIC');
  const [location, setLocation] = useState<SeriesLocation>('PAPA');
  const [totalVolumesEditionFr, setTotalVolumesEditionFr] = useState('0');
  const [ownedUpTo, setOwnedUpTo] = useState('0');
  const [publisherFr, setPublisherFr] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || manualMode) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      setError(null);
      try {
        const res = await fetch(`/api/catalog/search?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { results?: AniListSearchResult[]; error?: string };
        if (!res.ok) {
          setError(data.error ?? 'Erreur de recherche');
        } else {
          setResults(data.results ?? []);
        }
      } catch {
        setError('Erreur réseau lors de la recherche');
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query, manualMode]);

  function handleSelectManga(item: AniListSearchResult) {
    setSelected(item);
    setManualTitle(item.titleFr);
    setTotalVolumesEditionFr(String(item.volumes ?? 0));
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const payload = manualMode
        ? {
            childId: targetChildId,
            anilistId: null,
            titleFr: manualTitle.trim(),
            trackedEdition,
            location,
            totalVolumesEditionFr: Number(totalVolumesEditionFr) || 0,
            ownedUpTo: Number(ownedUpTo) || 0,
            publisherFr: publisherFr.trim() || null,
          }
        : {
            childId: targetChildId,
            anilistId: selected!.anilistId,
            titleFr: manualTitle.trim() || selected!.titleFr,
            titleOriginal: selected!.titleOriginal,
            synopsis: selected!.synopsis,
            coverUrl: selected!.coverUrl,
            statusFr: selected!.statusFr,
            trackedEdition,
            location,
            totalVolumesEditionFr: Number(totalVolumesEditionFr) || 0,
            ownedUpTo: Number(ownedUpTo) || 0,
            publisherFr: publisherFr.trim() || null,
          };

      const res = await fetch('/api/library/series', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Impossible d’ajouter la série');
        return;
      }

      onCreated();
    } catch {
      setError('Erreur réseau');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div>
            <h2 className="text-base font-bold text-white">Ajouter une série</h2>
            {childrenList && childrenList.length > 1 ? (
              <select
                value={targetChildId}
                onChange={(e) => setTargetChildId(Number(e.target.value))}
                className="mt-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                {childrenList.map((c) => (
                  <option key={c.id} value={c.id}>
                    Bibliothèque de {c.displayName}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-slate-400">Bibliothèque de {childName}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!selected && !manualMode ? (
          <div className="mt-4 space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un manga (ex: One Piece, Naruto, Spy x Family)..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {searching && (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Recherche sur AniList...</span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {results.map((item) => (
                <button
                  key={item.anilistId}
                  type="button"
                  onClick={() => handleSelectManga(item)}
                  className="w-full flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-left hover:border-indigo-500/60 hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  {item.coverUrl ? (
                    <img
                      src={item.coverUrl}
                      alt={item.titleFr}
                      className="h-14 w-10 rounded-md object-cover shrink-0 bg-slate-800"
                    />
                  ) : (
                    <div className="h-14 w-10 rounded-md bg-slate-800 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm text-white truncate">{item.titleFr}</div>
                    {item.titleOriginal && (
                      <div className="text-xs text-slate-500 truncate">{item.titleOriginal}</div>
                    )}
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                      <span>{item.statusFr === 'FINISHED' ? 'Terminé' : 'En cours'}</span>
                      {item.volumes && <span>• {item.volumes} tomes (VO)</span>}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setManualMode(true);
                setManualTitle(query.trim());
              }}
              className="w-full rounded-xl border border-dashed border-slate-700 py-2.5 text-xs font-medium text-slate-300 hover:border-indigo-500 hover:text-indigo-300 cursor-pointer"
            >
              Série introuvable ? Ajouter manuellement
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {selected && (
              <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                {selected.coverUrl && (
                  <img
                    src={selected.coverUrl}
                    alt={selected.titleFr}
                    className="h-14 w-10 rounded-md object-cover shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm text-white truncate">{selected.titleFr}</div>
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="text-xs text-indigo-400 hover:underline cursor-pointer"
                  >
                    Changer de série
                  </button>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-400">
                  Titre français affiché *
                </label>
                {manualMode && (
                  <button
                    type="button"
                    onClick={() => setManualMode(false)}
                    className="text-xs text-indigo-400 hover:underline cursor-pointer"
                  >
                    Rechercher sur AniList
                  </button>
                )}
              </div>
              <input
                type="text"
                required
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="Ex: L'Attaque des Titans"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Édition suivie
                </label>
                <select
                  value={trackedEdition}
                  onChange={(e) => setTrackedEdition(e.target.value as TrackedEdition)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                >
                  {Object.entries(EDITION_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Éditeur VF (optionnel)
                </label>
                <input
                  type="text"
                  value={publisherFr}
                  onChange={(e) => setPublisherFr(e.target.value)}
                  placeholder="Ex: Glénat, Kana..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  Tomes parus en VF
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={totalVolumesEditionFr}
                  onChange={(e) => setTotalVolumesEditionFr(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-400 mb-1">
                  Possédés du T.1 au T.
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={ownedUpTo}
                  onChange={(e) => setOwnedUpTo(e.target.value)}
                  className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Maison où se trouve la série
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['PAPA', 'MAMAN', 'SHARED'] as const).map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => setLocation(loc)}
                    className={`rounded-xl border py-2 text-xs font-semibold cursor-pointer transition-colors ${
                      location === loc
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {LOCATION_LABELS[loc]}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              <BookPlus className="h-4 w-4" />
              <span>{saving ? 'Ajout en cours...' : 'Ajouter à la bibliothèque'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
