import { CheckCircle2, AlertCircle } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  type?: 'success' | 'error';
}

export function ToastBanner({ toast }: { toast: ToastMessage | null }) {
  if (!toast) return null;

  const isError = toast.type === 'error';
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] inset-x-0 z-50 flex justify-center px-4 pointer-events-none"
    >
      <div
        key={toast.id}
        className={`flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold shadow-xl shadow-black/40 backdrop-blur-md animate-toast-in ${
          isError
            ? 'border-rose-500/40 bg-rose-950/95 text-rose-200'
            : 'border-emerald-500/40 bg-slate-900/95 text-emerald-300'
        }`}
      >
        {isError ? (
          <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
        ) : (
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
        )}
        <span>{toast.text}</span>
      </div>
    </div>
  );
}

