import React from 'react';

export type SidePanelTab = 'changes' | 'browser';

const TABS: ReadonlyArray<{ id: SidePanelTab; label: string }> = [
  { id: 'changes', label: 'Changes' },
  { id: 'browser', label: 'Browser' },
];

/** The one panel on the right. A page needs more room than a file list, so the width follows the tab. */
export function SidePanel({
  tab,
  onTabChange,
  children,
}: {
  tab: SidePanelTab;
  /** Left out when the task has a single tab, which hides the tab row. */
  onTabChange?: (tab: SidePanelTab) => void;
  children: React.ReactNode;
}) {
  return (
    <aside
      aria-label="Side panel"
      className={`flex shrink-0 flex-col border-l ${
        tab === 'browser' ? 'w-[52%] min-w-[340px]' : 'w-[280px] xl:w-[324px]'
      }`}
      style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--ln)' }}
    >
      {onTabChange && (
        <div
          role="tablist"
          aria-label="Side panel sections"
          className="flex h-[40px] shrink-0 items-center gap-1 border-b px-2"
          style={{ borderColor: 'var(--ln)' }}
        >
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className={`h-[26px] rounded-[6px] px-2.5 text-[13px] transition-colors hover:text-[var(--ink)] ${
                tab === id
                  ? 'bg-[var(--sl)] font-[550] text-[var(--ink)]'
                  : 'text-[var(--mu)] hover:bg-[var(--hv)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {children}
    </aside>
  );
}
