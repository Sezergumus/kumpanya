import React from 'react';

interface BrandMarkProps {
  size?: number;
  withWordmark?: boolean;
  className?: string;
}

export function BrandMark({ size = 24, withWordmark = false, className = '' }: BrandMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M15 40Q32 52 49 40" stroke="var(--brand-arc)" strokeWidth="5" />
        <path d="M27 19C19 31 13 45 7 61 20 50 29 38 34 24Z" fill="var(--brand-ink)" />
        <path d="M37 19C45 31 51 45 57 61 44 50 35 38 30 24Z" fill="var(--brand-ink)" />
        <path d="M29 2H35L34 8H30Z" fill="var(--brand-ink)" />
        <circle cx="32" cy="15" r="7" stroke="var(--brand-ink)" strokeWidth="6" />
      </svg>
      {withWordmark && (
        <span
          className="font-semibold tracking-[-0.025em] leading-none"
          style={{ fontSize: Math.round(size * 0.68), color: 'var(--text-primary)' }}
        >
          Pergel
        </span>
      )}
    </span>
  );
}
