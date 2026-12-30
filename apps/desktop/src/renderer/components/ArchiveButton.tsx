import React from 'react';
import { Archive, ArchiveRestore } from 'lucide-react';
import type { Project, Task } from '@kumpanya/protocol';
import { formatCompactAge } from '../lib/time';
import { IconButton } from './Button';
import { FooterPopover } from './FooterPopover';
import { ProviderIcon } from './ProviderIcon';

interface ArchiveButtonProps {
  tasks: Task[];
  projects: Project[];
  onSelectTask: (taskId: string) => void;
  onRestore: (taskId: string) => void;
  onTaskMenu: (e: React.MouseEvent, task: Task) => void;
}

export function ArchiveButton({ tasks, projects, onSelectTask, onRestore, onTaskMenu }: ArchiveButtonProps) {
  return (
    <FooterPopover icon={<Archive size={16} strokeWidth={1.7} />} label="Archive" width={344}>
      {(close) => (
        <>
          <div className="flex h-[26px] items-center gap-1.5 pt-0.5" style={{ color: 'var(--mu)' }}>
            <span>Archive</span>
            {tasks.length > 0 && (
              <span className="tabular-nums" style={{ color: 'var(--fa)' }}>
                {tasks.length}
              </span>
            )}
          </div>
          {tasks.length === 0 && (
            <p className="mt-1.5 text-[12.5px]" style={{ color: 'var(--fa)' }}>
              Nothing here yet. Right-click a task to archive it.
            </p>
          )}
          <div className="-mx-1.5 mt-1 max-h-[min(420px,calc(100vh-130px))] overflow-y-auto">
            {tasks.map((task) => (
              <div
                key={task.id}
                onContextMenu={(e) => onTaskMenu(e, task)}
                className="flex items-center gap-1 rounded-[7px] pr-1 transition-colors hover:bg-[var(--hv)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectTask(task.id);
                    close();
                  }}
                  className="grid min-w-0 flex-1 grid-cols-[18px_1fr_auto] items-center gap-x-2 gap-y-[1px] px-1.5 py-[7px] text-left"
                >
                  <ProviderIcon provider={task.provider} size={15} />
                  <span className="truncate font-medium">{task.title}</span>
                  <span className="tabular-nums text-[12px]" style={{ color: 'var(--fa)' }}>
                    {formatCompactAge(task.updatedAt)}
                  </span>
                  <span className="col-start-2 truncate text-[12px]" style={{ color: 'var(--mu)' }}>
                    {projects.find((p) => p.id === task.projectId)?.name ?? 'Chat'}
                  </span>
                </button>
                <IconButton
                  size="sm"
                  title="Move back to the list"
                  aria-label={`Move ${task.title} back to the list`}
                  onClick={() => onRestore(task.id)}
                >
                  <ArchiveRestore size={14} strokeWidth={1.7} />
                </IconButton>
              </div>
            ))}
          </div>
        </>
      )}
    </FooterPopover>
  );
}
