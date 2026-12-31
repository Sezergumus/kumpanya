import React from 'react';
import { Layers, X } from 'lucide-react';

/** Lets the crew do the next message instead of one bot. */
export function CrewToggle({
  on,
  onChange,
  compact = false,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  /** Only the icon while it is off. */
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label="Crew"
      title={on ? 'Back to one bot' : 'Split the work between several bots (/orchestrate)'}
      onClick={() => onChange(!on)}
      className={`kumpanya-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12px] font-medium whitespace-nowrap ${
        on ? '' : 'hover:bg-[var(--hv)]'
      }`}
      style={{
        color: on ? 'var(--ac-fg)' : 'var(--mu)',
        backgroundColor: on ? 'var(--accent-soft)' : undefined,
      }}
    >
      <Layers size={14} strokeWidth={1.7} />
      {(on || !compact) && <span className={on ? '' : '@max-[720px]:hidden'}>Crew</span>}
      {on && <X size={12} strokeWidth={1.7} />}
    </button>
  );
}
