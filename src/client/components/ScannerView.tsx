import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Gift,
  Heart,
  Loader2,
  PackagePlus,
  Search,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  EDITION_LABELS,
  LOCATION_LABELS,
  type ChildProfile,
  type LibrarySeriesItem,
  type SafeUser,
  type SeriesLocation,
} from '../types';
import { ToastBanner, type ToastMessage } from './Toast';

interface IsbnMetadata {
  isbn13: string;
  title: string | null;
  publisher: string | null;
  coverUrl: string | null;
  detectedSeriesTitle: string | null;
  detectedVolumeNumber: number | null;
  detectedVariant: 'CLASSIC' | 'COLLECTOR' | 'PERFECT' | 'DOUBLE';
  source: string;
}

interface LookupMatch {
  childSeriesId: number;
  childId: number;
  childDisplayName: string;
  childAvatarColor: string;
  seriesTitle: string;
  trackedEdition: 'CLASSIC' | 'PERFECT' | 'DOUBLE' | 'COLOSSAL';
  lastReadVolume: number;
  targetVolume: number | null;
  volumeStatus: 'OWNED' | 'MISSING' | 'LOANED';
  siblingOwnedBy?: Array<{ childDisplayName: string; location: SeriesLocation }>;
  secretBoughtWarning?: boolean;
}

interface ScannerViewProps {
  currentUser: SafeUser;
}

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // Ignore audio errors
  }
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate(70);
  }
}

export function ScannerView({ currentUser }: ScannerViewProps) {
  const [mode, setMode] = useState<'shop' | 'burst'>('shop');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [manualIsbn, setManualIsbn] = useState('');
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupResult, setLookupResult] = useState<{
    metadata: IsbnMetadata;
    matches: LookupMatch[];
  } | null>(null);

  const [children, setChildren] = useState<ChildProfile[]>([]);
  const [burstChildId, setBurstChildId] = useState<number | null>(null);
  const [burstSeriesList, setBurstSeriesList] = useState<LibrarySeriesItem[]>([]);
  const [burstSeriesId, setBurstSeriesId] = useState<number | null>(null);
  const [burstLog, setBurstLog] = useState<string[]>([]);

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const modeRef = useRef(mode);
  const burstSeriesIdRef = useRef(burstSeriesId);

  modeRef.current = mode;
  burstSeriesIdRef.current = burstSeriesId;

  function showToast(text: string, type: 'success' | 'error' = 'success') {
    const id = Date.now();
    setToast({ id, text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2500);
  }

  useEffect(() => {
    async function loadChildren() {
      const res = await fetch('/api/library/children');
      if (!res.ok) return;
      const data = (await res.json()) as { children: ChildProfile[] };
      const editable = data.children.filter((c) => c.canEdit);
      setChildren(editable);
      if (currentUser.role === 'CHILD') {
        setBurstChildId(currentUser.id);
      } else if (editable[0]) {
        setBurstChildId(editable[0].id);
      }
    }
    void loadChildren();
  }, [currentUser.id, currentUser.role]);

  useEffect(() => {
    if (!burstChildId) return;
    fetch(`/api/library/${burstChildId}`)
      .then((r) => r.json())
      .then((data: { series?: LibrarySeriesItem[] }) => {
        const list = data.series ?? [];
        setBurstSeriesList(list);
        setBurstSeriesId(list[0]?.id ?? null);
      })
      .catch(() => {});
  }, [burstChildId]);

  const handleIsbn = useCallback(async (rawCode: string) => {
    const cleaned = rawCode.replace(/[^0-9]/g, '');
    if (cleaned.length !== 13) {
      showToast('Code-barres ISBN-13 requis (13 chiffres)', 'error');
      return;
    }

    setLoadingLookup(true);
    try {
      const res = await fetch(`/api/scanner/lookup?isbn=${encodeURIComponent(cleaned)}`);
      const data = (await res.json()) as {
        metadata?: IsbnMetadata;
        matches?: LookupMatch[];
        error?: string;
      };
      if (!res.ok || !data.metadata) {
        showToast(data.error ?? 'Erreur de recherche ISBN', 'error');
        return;
      }

      setLookupResult({ metadata: data.metadata, matches: data.matches ?? [] });

      if (modeRef.current === 'burst' && burstSeriesIdRef.current) {
        const volNum = data.metadata.detectedVolumeNumber;
        if (volNum !== null) {
          const addRes = await fetch('/api/scanner/burst-add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              childSeriesId: burstSeriesIdRef.current,
              volumeNumber: volNum,
              isbn13: data.metadata.isbn13,
              editionVariant: data.metadata.detectedVariant,
            }),
          });
          if (addRes.ok) {
            const addData = (await addRes.json()) as { alreadyExisted?: boolean };
            const label = data.metadata.title || `ISBN ${data.metadata.isbn13}`;
            setBurstLog((prev) => [
              `T.${volNum} — ${label}${addData.alreadyExisted ? ' (déjà possédé)' : ' ✓'}`,
              ...prev.slice(0, 14),
            ]);
            showToast(`Tome ${volNum} ajouté ✓`);
          }
        } else {
          showToast('Numéro de tome non détecté sur cet ISBN', 'error');
        }
      }
    } catch {
      showToast('Erreur réseau', 'error');
    } finally {
      setLoadingLookup(false);
    }
  }, []);

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    if (inst) {
      scannerRef.current = null;
      await inst.stop().catch(() => {});
      inst.clear();
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  async function startCamera() {
    setCameraError(null);
    try {
      const scanner = new Html5Qrcode('nakama-qr-reader', {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
        ],
        verbose: false,
      });
      scannerRef.current = scanner;
      setCameraActive(true);

      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 120 } },
        (decodedText) => {
          const now = Date.now();
          if (
            lastScanRef.current.code === decodedText &&
            now - lastScanRef.current.at < 2500
          ) {
            return;
          }
          lastScanRef.current = { code: decodedText, at: now };
          playBeep();
          void handleIsbn(decodedText);
        },
        () => {},
      );
    } catch {
      setCameraActive(false);
      setCameraError(
        "Impossible d'accéder à la caméra (vérifiez les permissions HTTPS ou utilisez la saisie manuelle ci-dessous).",
      );
    }
  }

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualIsbn.trim()) return;
    await handleIsbn(manualIsbn.trim());
  }

  async function handleQuickAddFromShop(match: LookupMatch) {
    if (match.targetVolume === null) return;
    const res = await fetch('/api/scanner/burst-add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        childSeriesId: match.childSeriesId,
        volumeNumber: match.targetVolume,
        isbn13: lookupResult?.metadata.isbn13,
        editionVariant: lookupResult?.metadata.detectedVariant,
      }),
    });
    if (res.ok && lookupResult) {
      showToast(`T.${match.targetVolume} ajouté pour ${match.childDisplayName} ✓`);
      await handleIsbn(lookupResult.metadata.isbn13);
    }
  }

  async function handleQuickSecretFromShop(match: LookupMatch) {
    if (match.targetVolume === null) return;
    const res = await fetch('/api/gifts/volumes/secret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        childSeriesId: match.childSeriesId,
        volumeNumber: match.targetVolume,
        action: 'BUY_SECRET',
      }),
    });
    if (res.ok && lookupResult) {
      showToast(`T.${match.targetVolume} marqué cadeau secret pour ${match.childDisplayName} 🎁`);
      await handleIsbn(lookupResult.metadata.isbn13);
    }
  }

  async function handleQuickWishlistFromShop(match: LookupMatch) {
    if (match.targetVolume === null) return;
    const res = await fetch('/api/gifts/wishlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        childId: match.childId,
        title: `${match.seriesTitle} — Tome ${match.targetVolume}`,
        imageUrl: lookupResult?.metadata.coverUrl ?? null,
        childNotes: `Scanné en magasin (ISBN ${lookupResult?.metadata.isbn13 ?? ''})`,
      }),
    });
    if (res.ok) {
      showToast(`T.${match.targetVolume} ajouté à tes envies ♥`);
    }
  }

  return (
    <section className="space-y-4 pb-8">
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => setMode('shop')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer transition-colors ${
            mode === 'shop'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          <span>Mode Magasin</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('burst')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer transition-colors ${
            mode === 'burst'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Ajout en rafale</span>
        </button>
      </div>

      {mode === 'burst' && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2.5">
          <p className="text-xs text-emerald-200 font-medium">
            Chaque manga scanné sera ajouté directement dans la série sélectionnée :
          </p>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={burstChildId ?? ''}
              onChange={(e) => setBurstChildId(Number(e.target.value))}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
            <select
              value={burstSeriesId ?? ''}
              onChange={(e) => setBurstSeriesId(Number(e.target.value))}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              {burstSeriesList.length === 0 ? (
                <option value="">Aucune série</option>
              ) : (
                burstSeriesList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.titleFr}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div id="nakama-qr-reader" className={cameraActive ? 'w-full overflow-hidden rounded-xl' : 'hidden'} />

        {cameraError && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            {cameraError}
          </div>
        )}

        <button
          type="button"
          onClick={() => (cameraActive ? void stopCamera() : void startCamera())}
          className={`w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white cursor-pointer ${
            cameraActive ? 'bg-rose-600 hover:bg-rose-500' : 'bg-indigo-600 hover:bg-indigo-500'
          }`}
        >
          {cameraActive ? (
            <>
              <CameraOff className="h-4 w-4" />
              <span>Arrêter la caméra</span>
            </>
          ) : (
            <>
              <Camera className="h-4 w-4" />
              <span>Activer la caméra (ISBN-13)</span>
            </>
          )}
        </button>

        <form onSubmit={handleManualSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              inputMode="numeric"
              value={manualIsbn}
              onChange={(e) => setManualIsbn(e.target.value)}
              placeholder="Ou saisir ISBN-13 (ex: 9782723492539)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loadingLookup}
            className="rounded-xl bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            {loadingLookup ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Vérifier'}
          </button>
        </form>
      </div>

      {lookupResult && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
          <div className="flex gap-3">
            {lookupResult.metadata.coverUrl ? (
              <img
                src={lookupResult.metadata.coverUrl}
                alt={lookupResult.metadata.title ?? 'Couverture'}
                className="h-20 w-14 rounded-lg object-cover shrink-0 bg-slate-800"
              />
            ) : (
              <div className="h-20 w-14 rounded-lg bg-slate-800 shrink-0" />
            )}

            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-white">
                {lookupResult.metadata.title ?? `ISBN ${lookupResult.metadata.isbn13}`}
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                {lookupResult.metadata.detectedVolumeNumber !== null && (
                  <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-semibold text-indigo-300">
                    Tome {lookupResult.metadata.detectedVolumeNumber}
                  </span>
                )}
                {lookupResult.metadata.detectedVariant !== 'CLASSIC' && (
                  <span className="rounded bg-yellow-500/20 px-2 py-0.5 font-semibold text-yellow-300">
                    {lookupResult.metadata.detectedVariant}
                  </span>
                )}
                {lookupResult.metadata.publisher && (
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400">
                    {lookupResult.metadata.publisher}
                  </span>
                )}
              </div>
            </div>
          </div>

          {lookupResult.matches.length === 0 ? (
            <p className="text-xs text-slate-400">
              Aucune série correspondante trouvée dans les bibliothèques de la famille.
            </p>
          ) : (
            <div className="space-y-2">
              {lookupResult.matches.map((m) => (
                <div
                  key={m.childSeriesId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: m.childAvatarColor }}
                      />
                      <span>{m.childDisplayName}</span>
                      <span className="text-slate-500">•</span>
                      <span className="truncate text-slate-300">
                        {m.seriesTitle} ({EDITION_LABELS[m.trackedEdition]})
                      </span>
                    </div>

                    <div className="mt-1 text-xs space-y-1">
                      {m.secretBoughtWarning ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-purple-300">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          STOP : Déjà acheté en secret !
                        </span>
                      ) : m.volumeStatus === 'MISSING' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          MANQUANT : bon à prendre !
                        </span>
                      ) : m.volumeStatus === 'LOANED' ? (
                        <span className="text-amber-300 font-medium">Déjà possédé (actuellement prêté)</span>
                      ) : (
                        <span className="text-slate-400">Déjà possédé</span>
                      )}

                      {m.siblingOwnedBy && m.siblingOwnedBy.length > 0 && (
                        <div className="text-[11px] text-amber-300">
                          ⚠ Déjà chez{' '}
                          {m.siblingOwnedBy
                            .map((s) => `${s.childDisplayName} (${LOCATION_LABELS[s.location]})`)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  </div>

                  {mode === 'shop' && m.volumeStatus === 'MISSING' && m.targetVolume !== null && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleQuickAddFromShop(m)}
                        className="flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        <span>Prendre</span>
                      </button>

                      {currentUser.role === 'PARENT' && !m.secretBoughtWarning && (
                        <button
                          type="button"
                          onClick={() => handleQuickSecretFromShop(m)}
                          title="Acheter en secret"
                          className="flex items-center gap-1 rounded-lg bg-purple-600 hover:bg-purple-500 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Gift className="h-3.5 w-3.5" />
                          <span>Secret</span>
                        </button>
                      )}

                      {currentUser.role === 'CHILD' && (
                        <button
                          type="button"
                          onClick={() => handleQuickWishlistFromShop(m)}
                          title="Ajouter à mes envies"
                          className="flex items-center gap-1 rounded-lg bg-pink-600 hover:bg-pink-500 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Heart className="h-3.5 w-3.5" />
                          <span>Envie</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === 'burst' && burstLog.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
          <div className="text-xs font-semibold text-slate-300">Historique rafale</div>
          <ul className="space-y-1 text-xs text-slate-400">
            {burstLog.map((entry, idx) => (
              <li key={idx}>{entry}</li>
            ))}
          </ul>
        </div>
      )}

      <ToastBanner toast={toast} />
    </section>
  );
}
