import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Clock } from 'lucide-react';
import { CoverImage } from './CoverImage';
import { ToastBanner, type ToastMessage } from './Toast';

interface LoanItem {
  volumeId: number;
  childSeriesId: number;
  volumeNumber: number;
  volumeNumberEnd: number | null;
  ownerName: string;
  ownerColor: string;
  seriesTitle: string;
  coverUrl: string | null;
  borrowerName: string;
  daysLoaned: number;
  isOverdue: boolean;
  canReturn: boolean;
}

export function LoansView({ onLoansUpdated }: { onLoansUpdated?: () => void }) {
  const [loans, setLoans] = useState<LoanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  function showToast(text: string) {
    const id = Date.now();
    setToast({ id, text, type: 'success' });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2400);
  }

  const loadLoans = useCallback(async () => {
    try {
      const res = await fetch('/api/loans');
      if (!res.ok) return;
      const data = (await res.json()) as { loans: LoanItem[] };
      setLoans(data.loans);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLoans();
  }, [loadLoans]);

  async function handleReturn(item: LoanItem) {
    setLoans((prev) => prev.filter((l) => l.volumeId !== item.volumeId));
    const res = await fetch(`/api/loans/volumes/${item.volumeId}/return`, { method: 'POST' });
    if (res.ok) {
      showToast(`T.${item.volumeNumber} de ${item.seriesTitle} rendu ✓`);
      onLoansUpdated?.();
    } else {
      await loadLoans();
    }
  }

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-5 w-40 rounded bg-slate-800" />
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-3"
            >
              <div className="h-20 w-14 rounded-lg bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-2/3 rounded bg-slate-800" />
                <div className="h-3 w-1/2 rounded bg-slate-800/70" />
                <div className="h-5 w-24 rounded-full bg-slate-800/70" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ArrowLeftRight className="h-4 w-4 text-amber-400" />
          <h2 className="text-base font-semibold text-white">Prêts en cours ({loans.length})</h2>
        </div>
      </div>

      {loans.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center space-y-2">
          <CheckCircle2 className="h-8 w-8 text-emerald-400 mx-auto" />
          <p className="text-sm font-medium text-white">Aucun manga prêté !</p>
          <p className="text-xs text-slate-400">
            Pour prêter un tome, ouvre une série → active « Mode Options » → tape sur le tome.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {loans.map((item) => (
            <div
              key={item.volumeId}
              className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3"
            >
              <CoverImage
                src={item.coverUrl}
                alt={item.seriesTitle}
                className="h-20 w-14 rounded-lg shrink-0"
                iconClassName="h-4 w-4"
              />

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm text-white truncate">
                    {item.seriesTitle}
                  </span>
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-300 shrink-0">
                    T.{item.volumeNumber}
                    {item.volumeNumberEnd ? `-${item.volumeNumberEnd}` : ''}
                  </span>
                </div>

                <div className="text-xs text-slate-300">
                  De <strong>{item.ownerName}</strong> → Prêté à{' '}
                  <strong className="text-amber-300">{item.borrowerName}</strong>
                </div>

                <div className="flex items-center gap-2 text-[11px]">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                      item.isOverdue
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Clock className="h-3 w-3" />
                    {item.daysLoaned === 0
                      ? "Aujourd'hui"
                      : `Depuis ${item.daysLoaned} jour${item.daysLoaned > 1 ? 's' : ''}`}
                    {item.isOverdue && ' (> 30j)'}
                  </span>
                </div>
              </div>

              {item.canReturn && (
                <button
                  onClick={() => handleReturn(item)}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white shrink-0 cursor-pointer"
                >
                  Rendu !
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <ToastBanner toast={toast} />
    </section>
  );
}
