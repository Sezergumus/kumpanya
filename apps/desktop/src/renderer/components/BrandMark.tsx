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
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="3.5" y="6" width="12.5" height="2.2" rx="1.1" fill="var(--text-primary)" />
        <rect x="3.5" y="10.9" width="17" height="2.2" rx="1.1" fill="var(--text-primary)" />
        <rect x="3.5" y="15.8" width="10.5" height="2.2" rx="1.1" fill="var(--text-primary)" />
        <circle cx="19" cy="7.1" r="1.9" fill="var(--verify-accent)" />
      </svg>
      {withWordmark && (
        <span
          className="font-semibold tracking-[-0.025em] leading-none"
          style={{ fontSize: Math.round(size * 0.68), color: 'var(--text-primary)' }}
        >
          stave
        </span>
      )}
    </span>
  );
}
