import React from 'react';

export type SidePanelTab = 'changes' | 'browser' | 'terminal';

const TAB_LABELS: Record<SidePanelTab, string> = {
  changes: 'Changes',
  browser: 'Browser',
  terminal: 'Terminal',
};

/** The one panel on the right. Pages and shells need more room than a file list, so the width follows the tab. */
export function SidePanel({
  tab,
  tabs,
  onTabChange,
  children,
}: {
  tab: SidePanelTab;
  tabs: readonly SidePanelTab[];
  onTabChange: (tab: SidePanelTab) => void;
  children: React.ReactNode;
}) {
  return (
    <aside
      aria-label="Side panel"
      className={`flex shrink-0 flex-col border-l ${
        tab === 'changes' ? 'w-[280px] xl:w-[324px]' : 'w-[52%] min-w-[340px]'
      }`}
      style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--ln)' }}
    >
      {tabs.length > 1 && (
        <div
          role="tablist"
          aria-label="Side panel sections"
          className="flex h-[40px] shrink-0 items-center gap-1 border-b px-2"
          style={{ borderColor: 'var(--ln)' }}
        >
          {tabs.map((id) => (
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
              {TAB_LABELS[id]}
            </button>
          ))}
        </div>
      )}
      {children}
    </aside>
  );
}
