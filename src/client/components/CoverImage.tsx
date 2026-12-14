import { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface CoverImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  iconClassName?: string;
  showFallbackTitle?: boolean;
}

export function CoverImage({
  src,
  alt,
  className = 'h-24 w-16 rounded-lg',
  iconClassName = 'h-5 w-5',
  showFallbackTitle = false,
}: CoverImageProps) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`object-cover bg-slate-800 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={alt}
      className={`flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-slate-800 to-slate-900 border border-slate-700/50 text-slate-500 p-1.5 text-center ${className}`}
    >
      <BookOpen className={`${iconClassName} opacity-60 shrink-0`} />
      {showFallbackTitle && (
        <span className="text-[10px] leading-tight text-slate-400 line-clamp-3">{alt}</span>
      )}
    </div>
  );
}
