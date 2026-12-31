import React from 'react';
import { Layers, X } from 'lucide-react';

/** Says that the crew does the next message. It is turned on in the menu behind the plus. */
export function CrewChip({ onRemove }: { onRemove: () => void }) {
  return (
    <button
      type="button"
      aria-label="Orchestrate, back to one bot"
      title="Back to one bot"
      onClick={onRemove}
      className="kumpanya-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium whitespace-nowrap"
      style={{ color: 'var(--ac-fg)', backgroundColor: 'var(--accent-soft)' }}
    >
      <Layers size={14} strokeWidth={1.7} />
      Orchestrate
      <X size={12} strokeWidth={1.7} />
    </button>
  );
}
