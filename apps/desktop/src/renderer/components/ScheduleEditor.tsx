import React from 'react';
import { nextScheduledRun, type BotSchedule } from '@kumpanya/protocol';
import { Switch } from './Switch';

const DEFAULT_SCHEDULE: BotSchedule = {
  enabled: true,
  days: [1, 2, 3, 4, 5],
  time: '09:00',
  prompt: '',
  catchUp: true,
};

/** Monday first, with the value Date.getDay() uses. */
const DAYS = [
  { value: 1, short: 'Mon' },
  { value: 2, short: 'Tue' },
  { value: 3, short: 'Wed' },
  { value: 4, short: 'Thu' },
  { value: 5, short: 'Fri' },
  { value: 6, short: 'Sat' },
  { value: 0, short: 'Sun' },
] as const;

export function formatNextRun(schedule: BotSchedule | null | undefined): string | null {
  if (!schedule?.enabled) return null;
  const next = nextScheduledRun(schedule);
  if (!next) return null;
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day =
    next.toDateString() === now.toDateString()
      ? 'Today'
      : next.toDateString() === tomorrow.toDateString()
        ? 'Tomorrow'
        : DAYS.find((d) => d.value === next.getDay())!.short;
  return `${day} ${schedule.time}`;
}

export function ScheduleEditor({
  schedule,
  onChange,
}: {
  schedule: BotSchedule | null;
  onChange: (next: BotSchedule) => void;
}) {
  const value = schedule ?? { ...DEFAULT_SCHEDULE, enabled: false };
  const nextRun = formatNextRun(value);

  return (
    <section className="mt-7">
      <div className="flex items-center gap-3">
        <h2 className="text-[14px] font-[550]" style={{ color: 'var(--ink)' }}>
          Schedule
        </h2>
        <span className="flex-1 text-[12.5px]" style={{ color: 'var(--fa)' }}>
          {nextRun ? `Next start: ${nextRun}` : 'Start this bot on its own at set times'}
        </span>
        <Switch
          label="Run on a schedule"
          checked={value.enabled}
          onChange={(enabled) => onChange({ ...value, enabled })}
        />
      </div>

      {value.enabled && (
        <div
          className="mt-2 space-y-3 rounded-[9px] border p-3.5"
          style={{ backgroundColor: 'var(--in)', borderColor: 'var(--ln)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {DAYS.map((day) => {
              const selected = value.days.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    const days = selected
                      ? value.days.filter((d) => d !== day.value)
                      : [...value.days, day.value].sort();
                    // A schedule without days would never start.
                    if (days.length > 0) onChange({ ...value, days });
                  }}
                  className={`h-[28px] rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors ${
                    selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                  }`}
                  style={{ color: selected ? 'var(--ink)' : 'var(--fa)' }}
                >
                  {day.short}
                </button>
              );
            })}
            <span className="flex-1" />
            <input
              type="time"
              aria-label="Start time"
              value={value.time}
              onChange={(e) => {
                if (e.target.value) onChange({ ...value, time: e.target.value });
              }}
              className="h-[30px] rounded-[7px] border px-2 text-[13px] tabular-nums outline-none focus:border-[var(--ac)]"
              style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
            />
          </div>

          <textarea
            rows={2}
            value={value.prompt}
            aria-label="Scheduled message"
            onChange={(e) => onChange({ ...value, prompt: e.target.value })}
            placeholder="Message to send at that time. Leave empty to just follow the instructions."
            className="block w-full resize-y rounded-[7px] border px-2.5 py-2 text-[13px] leading-[1.5] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
            style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
          />

          <div className="flex items-center gap-3 text-[12.5px]" style={{ color: 'var(--mu)' }}>
            <span className="flex-1">
              Kumpanya has to be open. Run a missed start when it opens again
            </span>
            <Switch
              label="Run missed starts"
              checked={value.catchUp}
              onChange={(catchUp) => onChange({ ...value, catchUp })}
            />
          </div>
        </div>
      )}
    </section>
  );
}
