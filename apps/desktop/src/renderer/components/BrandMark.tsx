import React from 'react';
import appIcon from '../../../assets/kumpanya-app-icon.svg';

interface BrandMarkProps {
  size?: number;
  withWordmark?: boolean;
  className?: string;
}

export function BrandMark({ size = 24, withWordmark = false, className = '' }: BrandMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <img src={appIcon} width={size} height={size} alt="" className="shrink-0" />
      {withWordmark && (
        <span
          className="font-semibold tracking-[-0.025em] leading-none"
          style={{ fontSize: Math.round(size * 0.68), color: 'var(--text-primary)' }}
        >
          Kumpanya
        </span>
      )}
    </span>
  );
}
