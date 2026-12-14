import { useId } from 'react';

interface NakamaLogoProps {
  className?: string;
  withBadge?: boolean;
}

export function NakamaLogo({ className = 'h-10 w-10', withBadge = false }: NakamaLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `nakama-grad-${uid}`;
  const softGradId = `nakama-soft-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="16" y1="112" x2="112" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6366f1" />
          <stop offset="55%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
        <linearGradient id={softGradId} x1="16" y1="112" x2="112" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6366f1" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.35" />
        </linearGradient>
      </defs>

      {withBadge && (
        <>
          <rect width="128" height="128" rx="28" fill="#090d16" />
          <rect x="2" y="2" width="124" height="124" rx="26" stroke="#1e293b" strokeWidth="2" />
        </>
      )}

      <path
        d="M25 90 L33 67 Q49 63 62 77 L62 93 Q44 84 25 90 Z"
        fill={`url(#${softGradId})`}
      />
      <path
        d="M103 90 L95 67 Q79 63 66 77 L66 93 Q84 84 103 90 Z"
        fill={`url(#${softGradId})`}
      />

      <path
        d="M20 96 Q42 88 64 101 Q86 88 108 96"
        stroke={`url(#${gradId})`}
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M24 90 L32 67 Q47 63 59 73"
        stroke={`url(#${gradId})`}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M104 90 L96 67 Q81 63 69 73"
        stroke={`url(#${gradId})`}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle cx="50.5" cy="30" r="7.5" fill={`url(#${gradId})`} />
      <path
        d="M62 91 C43 75 30 60 36 45 C40 36 52 38 60 46 C65 51 70 53 75 51 C69 58 61 59 53 53 C46 48 43 51 45 58 C48 68 56 79 62 91 Z"
        fill={`url(#${gradId})`}
      />

      <circle cx="78.5" cy="35.5" r="6.8" fill={`url(#${gradId})`} />
      <path
        d="M66 91 C85 75 97 62 91 49 C87 41 77 43 70 50 C65 55 60 57 54 55 C61 62 69 62 76 56 C82 51 85 54 83 60 C80 69 72 79 66 91 Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
}
