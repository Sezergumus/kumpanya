import React, { useEffect, useRef, useState } from 'react';
import { File, Globe, LayoutList, MessagesSquare, Play, Plus, SquareTerminal, X } from 'lucide-react';
import type { SideTabs, ToolKind, ToolTab } from '../lib/sideTabs';
import { usePanelWidth, type PanelName } from '../lib/panelWidth';
import { IconButton } from './Button';
import { PanelResizer } from './PanelResizer';
import { FileIcon } from './FileIcon';
import { ContextMenu } from './ContextMenu';
import { anchorRect } from '../lib/anchorRect';
import { withKeys } from '../lib/shortcuts';

const TOOL_ICONS = {
  browser: Globe,
  terminal: SquareTerminal,
  talk: MessagesSquare,
  run: Play,
  file: File,
};

const showTab = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

/** The one panel on the right: an overview, plus the pages and shells opened from it. */
export function SidePanel({
  ref,
  open,
  tabs,
  hasTools,
  onSelect,
  onAdd,
  onClose,
  children,
}: {
  ref: React.Ref<HTMLElement>;
  /** False while it slides out. */
  open: boolean;
  tabs: SideTabs;
  /** Only the desktop window has a browser and a terminal. */
  hasTools: boolean;
  onSelect: (id: string | null) => void;
  onAdd: (kind: ToolKind) => void;
  onClose: (tool: ToolTab) => void;
  children: React.ReactNode;
}) {
  // Pages and shells need more room than the overview, so the width follows the tab.
  const panel: PanelName = !tabs.active
    ? 'overview'
    : tabs.tools.find((tool) => tool.id === tabs.active)?.kind === 'talk'
      ? 'talk'
      : 'tools';
  const width = usePanelWidth(panel);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const pageIds = tabs.tools
    .filter((tool) => tool.kind === 'browser')
    .map((tool) => tool.id)
    .join(' ');

  useEffect(() => {
    const api = window.kumpanyaHost?.browser;
    if (!api || !pageIds) return;
    let active = true;
    const keep = ({ taskId, title }: { taskId: string; title: string }) => {
      if (active) setTitles((prev) => (prev[taskId] === title ? prev : { ...prev, [taskId]: title }));
    };
    const unsubscribe = api.onState(keep);
    for (const id of pageIds.split(' ')) void api.getState(id).then(keep);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [pageIds]);

  return (
    <>
    {open && <PanelResizer name={panel} />}
    <aside
      ref={ref}
      inert={!open}
      aria-label="Side panel"
      className="flex shrink-0 flex-col border-l"
      style={{ width, backgroundColor: 'var(--bg)', borderColor: 'var(--ln)' }}
    >
      {hasTools && (
        <div
          className="flex h-10 shrink-0 items-center gap-1 border-b px-2.5"
          style={{ borderColor: 'var(--ln)' }}
        >
          <IconButton
            active={!tabs.active}
            title="Overview"
            aria-label="Overview"
            aria-pressed={!tabs.active}
            onClick={() => onSelect(null)}
          >
            <LayoutList size={16} strokeWidth={1.7} />
          </IconButton>
          <div className="flex min-w-0 items-center gap-1 kumpanya-no-scrollbar overflow-x-auto">
          {tabs.tools.map((tool) => {
            const selected = tool.id === tabs.active;
            const label = titles[tool.id] || tool.label;
            const Icon = TOOL_ICONS[tool.kind];
            return (
              <div
                key={tool.id}
                ref={selected ? showTab : undefined}
                onAuxClick={(e) => {
                  if (e.button === 1) onClose(tool);
                }}
                className={`flex h-[28px] max-w-[180px] min-w-[96px] items-center rounded-[8px] pr-1 transition-colors hover:text-[var(--ink)] ${
                  selected
                    ? 'bg-[var(--sl)] text-[var(--ink)]'
                    : 'text-[var(--mu)] hover:bg-[var(--hv)]'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  title={tool.file?.path ?? label}
                  onClick={() => onSelect(tool.id)}
                  className="flex h-full min-w-0 items-center gap-1.5 pr-1 pl-2 text-[13px]"
                >
                  {tool.file ? (
                    <FileIcon path={tool.file.path} size={14} />
                  ) : (
                    <Icon size={14} strokeWidth={1.7} className="shrink-0" />
                  )}
                  <span className="truncate">{label}</span>
                </button>
                <button
                  type="button"
                  title={selected ? withKeys('Close tab', 'closeTab') : 'Close tab'}
                  aria-label={`Close ${label}`}
                  onClick={() => onClose(tool)}
                  className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[6px] transition-colors hover:bg-[var(--hv)]"
                >
                  <X size={12} strokeWidth={1.7} />
                </button>
              </div>
            );
          })}
          </div>
          <IconButton
            ref={addRef}
            title="New tab"
            aria-label="New tab"
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            onClick={() => {
              const rect = addRef.current && anchorRect(addRef.current);
              if (rect) setMenu({ x: rect.left, y: rect.bottom + 6 });
            }}
          >
            <Plus size={16} strokeWidth={1.7} />
          </IconButton>
          {menu && (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              onClose={() => setMenu(null)}
              items={[
                {
                  id: 'terminal',
                  label: 'Terminal',
                  icon: <SquareTerminal size={14} strokeWidth={1.7} />,
                  onSelect: () => onAdd('terminal'),
                },
                {
                  id: 'browser',
                  label: 'Browser',
                  icon: <Globe size={14} strokeWidth={1.7} />,
                  onSelect: () => onAdd('browser'),
                },
              ]}
            />
          )}
        </div>
      )}
      {children}
    </aside>
    </>
  );
}

export interface PanelAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  detail?: React.ReactNode;
  onSelect: () => void;
}

/** The list at the top of the overview. */
export function PanelActions({ actions }: { actions: readonly PanelAction[] }) {
  return (
    <div className="shrink-0 pt-2">
      {actions.map(({ id, label, icon, detail, onSelect }) => (
        <button
          key={id}
          type="button"
          onClick={onSelect}
          className="flex h-[32px] w-full items-center gap-2.5 px-4 text-left text-[13px] transition-colors hover:bg-[var(--hv)]"
          style={{ color: 'var(--ink)' }}
        >
          <span className="grid shrink-0 place-items-center" style={{ color: 'var(--mu)' }}>
            {icon}
          </span>
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {detail && (
            <span className="tabular-nums shrink-0 text-[12px]" style={{ color: 'var(--mu)' }}>
              {detail}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
