import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/client';

/** How long the check stays before the menu closes. */
const DONE_MS = 700;

/** A menu row that copies text, shows a check, and then closes its menu. */
export function CopyMenuItem({
  label,
  text,
  onDone,
  className = '',
}: {
  label: string;
  text: string;
  onDone: () => void;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    if (copied) return;
    if (!(await copyToClipboard(text))) return;
    setCopied(true);
    timer.current = window.setTimeout(onDone, DONE_MS);
  };

  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => void copy()}
      className={`flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--hv)] ${className}`}
      style={{ color: 'var(--ink)' }}
    >
      {copied ? (
        <Check size={13.5} strokeWidth={2} style={{ color: 'var(--gr)' }} />
      ) : (
        <Copy size={13.5} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />
      )}
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  );
}
