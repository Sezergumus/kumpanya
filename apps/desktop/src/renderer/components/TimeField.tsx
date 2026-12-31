import React, { useState } from 'react';

/** Reads 9, 930, 9:30 and 09.30. */
function readTime(text: string): string | null {
  const match = text.trim().match(/^(\d{1,2})(?:[:.\s]?(\d{2}))?$/);
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2] ?? 0)];
  return hours < 24 && minutes < 60 ? formatTime(hours * 60 + minutes) : null;
}

const formatTime = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');

/** A time of the day as `HH:MM`. The arrow keys move it by a quarter of an hour. */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const finish = () => {
    const time = typed === null ? null : readTime(typed);
    setTyped(null);
    if (time && time !== value) onChange(time);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={typed ?? value}
      maxLength={5}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setTyped(e.target.value);
        // A complete time counts at once, so that saving does not depend on leaving the field.
        if (/^\d{2}:\d{2}$/.test(e.target.value) && readTime(e.target.value)) onChange(e.target.value);
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish();
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const [hours, minutes] = (readTime(typed ?? '') ?? value).split(':').map(Number) as [number, number];
        const step = e.key === 'ArrowUp' ? 15 : -15;
        setTyped(null);
        onChange(formatTime((hours * 60 + minutes + step + 1440) % 1440));
      }}
      className="h-8 w-[60px] rounded-[8px] border px-2 text-center text-[13px] tabular-nums outline-none focus:border-[var(--ac)]"
      style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
    />
  );
}
