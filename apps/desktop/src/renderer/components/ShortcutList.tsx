import React from 'react';
import type { KumpanyaPlatform } from '../env';
import { FIXED_KEYS, SHORTCUTS, formatShortcut } from '../lib/shortcuts';

const GROUPS = ['Go to', 'Task', 'Panels and tabs', 'Window'] as const;

export function ShortcutList({ platform }: { platform: KumpanyaPlatform }) {
  const all = [...SHORTCUTS, ...FIXED_KEYS];
  return (
    <div className="space-y-6">
      {GROUPS.map((group) => (
        <section key={group}>
          <h4 className="mb-1 text-[12px] font-[550]" style={{ color: 'var(--mu)' }}>
            {group}
          </h4>
          <dl>
            {all
              .filter((entry) => entry.group === group)
              .map(({ keys, label }) => (
                <div key={keys} className="flex h-8 items-center justify-between gap-4 text-[13px]">
                  <dt style={{ color: 'var(--ink)' }}>{label}</dt>
                  <dd>
                    <kbd
                      className="rounded-[4px] px-1.5 py-0.5 font-sans text-[12px]"
                      style={{ backgroundColor: 'var(--me)', color: 'var(--mu)' }}
                    >
                      {formatShortcut(platform, keys)}
                    </kbd>
                  </dd>
                </div>
              ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
