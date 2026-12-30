import React, { useRef, useState } from 'react';
import { ChevronDown, Play, RotateCw, Settings2, Square, SquareTerminal, Globe } from 'lucide-react';
import type { DevServerState } from '../env';
import { anchorRect } from '../lib/anchorRect';
import { isRunning } from '../lib/devServers';
import { Button, IconButton } from './Button';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';

export interface RunButtonProps {
  /** Undefined until the project was started in this task. */
  state?: DevServerState;
  /** While the folder is made ready. */
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onShowPage: (url: string) => void;
  onShowOutput: () => void;
  onOpenSettings: () => void;
}

/** Starts the project in the folder of the open task. */
export function RunButton({
  state,
  busy,
  onStart,
  onStop,
  onShowPage,
  onShowOutput,
  onOpenSettings,
}: RunButtonProps) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const running = isRunning(state);
  const url = state?.url;

  const items: ContextMenuItem[] = [];
  if (url) {
    items.push({
      id: 'page',
      label: 'Show the page',
      icon: <Globe size={14} strokeWidth={1.6} />,
      onSelect: () => onShowPage(url),
    });
  }
  if (state) {
    items.push({
      id: 'output',
      label: 'Show the output',
      icon: <SquareTerminal size={14} strokeWidth={1.6} />,
      onSelect: onShowOutput,
    });
  }
  if (running) {
    items.push({
      id: 'restart',
      label: 'Restart',
      icon: <RotateCw size={14} strokeWidth={1.6} />,
      onSelect: onStart,
    });
  }
  items.push({
    id: 'settings',
    label: 'Run settings…',
    icon: <Settings2 size={14} strokeWidth={1.6} />,
    onSelect: onOpenSettings,
  });

  return (
    <div className="flex shrink-0 items-center">
      <Button
        variant="ghost"
        disabled={busy}
        onClick={running ? onStop : onStart}
        title={
          running
            ? `Stop the project${url ? ` on ${url}` : ''}`
            : 'Start the project in the folder of this task'
        }
      >
        {running ? (
          <Square size={11} strokeWidth={2} fill="currentColor" />
        ) : (
          <Play size={13} strokeWidth={1.8} />
        )}
        <span>{running ? 'Stop' : busy ? 'Starting…' : 'Run'}</span>
        {url && (
          <span className="tabular-nums font-mono text-[12px]" style={{ color: 'var(--gr)' }}>
            :{new URL(url).port}
          </span>
        )}
      </Button>
      <IconButton
        ref={moreRef}
        size="sm"
        title="More about running"
        aria-label="More about running"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={() => {
          const rect = moreRef.current && anchorRect(moreRef.current);
          if (rect) setMenu({ x: rect.left, y: rect.bottom + 6 });
        }}
      >
        <ChevronDown size={12} strokeWidth={1.7} />
      </IconButton>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
    </div>
  );
}
