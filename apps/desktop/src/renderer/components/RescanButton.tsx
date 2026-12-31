import React, { useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { useFlash } from '../lib/useFlash';
import { Button } from './Button';

/** Looks for installed CLIs again. The result shows on the button, a failure next to it. */
export function RescanButton({
  variant,
  scanning,
  onRescan,
}: {
  variant: 'secondary' | 'ghost';
  scanning: boolean;
  /** Resolves to the error text, or null when the scan worked. */
  onRescan: () => Promise<string | null>;
}) {
  const [done, flashDone] = useFlash();
  const [error, setError] = useState<string | null>(null);

  const scan = async () => {
    setError(null);
    const failure = await onRescan();
    if (failure) setError(failure);
    else flashDone();
  };

  return (
    <span className="flex min-w-0 items-center gap-2">
      {error && (
        <span role="alert" title={error} className="truncate text-[12px]" style={{ color: 'var(--rd)' }}>
          {error}
        </span>
      )}
      <Button variant={variant} size="sm" disabled={scanning} onClick={() => void scan()} className="shrink-0">
        {done && !scanning ? (
          <Check size={12} strokeWidth={2} style={{ color: 'var(--gr)' }} />
        ) : (
          <RefreshCw size={12} strokeWidth={1.7} className={scanning ? 'kumpanya-spin' : ''} />
        )}
        <span>{scanning ? 'Scanning…' : 'Rescan'}</span>
      </Button>
    </span>
  );
}
