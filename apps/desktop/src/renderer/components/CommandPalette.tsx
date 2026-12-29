import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot as BotIcon,
  FileDiff,
  FolderGit2,
  GitCommitHorizontal,
  Layers,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import {
  PROVIDER_SHORT_LABELS,
  type Bot,
  type Orchestration,
  type Project,
  type Task,
} from '@pergel/protocol';
import { formatShortcut } from '../lib/shortcuts';
import type { PergelPlatform } from '../env';

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  meta?: string;
  shortcut?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  platform: PergelPlatform;
  theme: 'light' | 'dark';
  projects: Project[];
  tasks: Task[];
  bots: Bot[];
  orchestrations: Orchestration[];
  hasActiveProject: boolean;
  hasActiveTask: boolean;
  hasWorkspaceTask: boolean;
  onClose: () => void;
  onNewTask: () => void;
  onNewChat: () => void;
  onNewBot: () => void;
  onOpenCommits: () => void;
  onOpenOrchestrate: () => void;
  onSelectOrchestration: (orchestrationId: string) => void;
  onSelectTask: (taskId: string) => void;
  onSelectProject: (projectId: string) => void;
  onSwitchView: (view: 'stream' | 'diff' | 'commits' | 'orchestrate') => void;
  onVerify: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onRescanClis: () => void;
}

export function CommandPalette({
  open,
  platform,
  theme,
  projects,
  tasks,
  bots,
  orchestrations,
  hasActiveProject,
  hasActiveTask,
  hasWorkspaceTask,
  onClose,
  onNewTask,
  onNewChat,
  onNewBot,
  onOpenCommits,
  onOpenOrchestrate,
  onSelectOrchestration,
  onSelectTask,
  onSelectProject,
  onSwitchView,
  onVerify,
  onToggleTheme,
  onOpenSettings,
  onRescanClis,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      inputRef.current?.focus();
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: 'act_new_chat',
        group: 'Actions',
        label: 'New chat (no project)',
        icon: <MessageSquare size={14} strokeWidth={1.6} />,
        onSelect: onNewChat,
      },
      {
        id: 'act_new_bot',
        group: 'Actions',
        label: 'New local bot',
        icon: <BotIcon size={14} strokeWidth={1.6} />,
        onSelect: onNewBot,
      },
    ];

    if (hasActiveProject) {
      actions.push(
        {
          id: 'act_new_task',
          group: 'Actions',
          label: 'New worktree task',
          shortcut: formatShortcut(platform, 'Mod+N'),
          icon: <Plus size={14} strokeWidth={1.6} />,
          onSelect: onNewTask,
        },
        {
          id: 'act_commits',
          group: 'Actions',
          label: 'Review a commit…',
          icon: <GitCommitHorizontal size={14} strokeWidth={1.6} />,
          onSelect: onOpenCommits,
        },
        {
          id: 'act_orchestrate',
          group: 'Actions',
          label: 'Orchestrate a task…',
          icon: <Layers size={14} strokeWidth={1.6} />,
          onSelect: onOpenOrchestrate,
        },
      );
    }

    if (hasActiveTask && hasWorkspaceTask) {
      actions.push(
        {
          id: 'act_stream',
          group: 'Actions',
          label: 'Switch to Stream',
          shortcut: formatShortcut(platform, 'Mod+1'),
          icon: <MessageSquare size={14} strokeWidth={1.6} />,
          onSelect: () => onSwitchView('stream'),
        },
        {
          id: 'act_diff',
          group: 'Actions',
          label: 'Switch to Diff',
          shortcut: formatShortcut(platform, 'Mod+2'),
          icon: <FileDiff size={14} strokeWidth={1.6} />,
          onSelect: () => onSwitchView('diff'),
        },
        {
          id: 'act_verify',
          group: 'Actions',
          label: 'Verify with another CLI',
          shortcut: formatShortcut(platform, 'Mod+Shift+V'),
          icon: <ShieldCheck size={14} strokeWidth={1.6} style={{ color: 'var(--verify-accent)' }} />,
          onSelect: onVerify,
        }
      );
    }

    actions.push(
      {
        id: 'act_theme',
        group: 'Actions',
        label: theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme',
        icon: theme === 'light' ? <Moon size={14} strokeWidth={1.6} /> : <Sun size={14} strokeWidth={1.6} />,
        onSelect: onToggleTheme,
      },
      {
        id: 'act_rescan',
        group: 'Actions',
        label: 'Rescan local CLIs',
        icon: <RefreshCw size={14} strokeWidth={1.6} />,
        onSelect: onRescanClis,
      },
      {
        id: 'act_settings',
        group: 'Actions',
        label: 'Open settings',
        icon: <Settings size={14} strokeWidth={1.6} />,
        onSelect: onOpenSettings,
      }
    );

    const taskItems: PaletteItem[] = tasks.map((task) => ({
      id: `task_${task.id}`,
      group: 'Tasks',
      label: task.title,
      meta: `${PROVIDER_SHORT_LABELS[task.provider]} · ${task.branchName}`,
      icon: (
        <span
          className="inline-block h-[7px] w-[7px] rounded-full"
          style={{
            backgroundColor:
              task.status === 'idle'
                ? 'transparent'
                : task.status === 'running'
                  ? 'var(--status-running)'
                  : task.status === 'verified'
                    ? 'var(--status-verified)'
                    : task.status === 'error'
                      ? 'var(--status-error)'
                      : 'var(--status-idle)',
            border: task.status === 'idle' ? '1.25px solid var(--status-idle)' : 'none',
          }}
        />
      ),
      onSelect: () => onSelectTask(task.id),
    }));

    const projectItems: PaletteItem[] = projects.map((project) => ({
      id: `proj_${project.id}`,
      group: 'Projects',
      label: project.name,
      meta: project.baseBranch,
      icon: <FolderGit2 size={14} strokeWidth={1.6} />,
      onSelect: () => onSelectProject(project.id),
    }));

    const botItems: PaletteItem[] = bots.map((bot) => ({
      id: `bot_${bot.id}`,
      group: 'Bots',
      label: bot.name,
      meta: `${PROVIDER_SHORT_LABELS[bot.provider]}${bot.role ? ` · ${bot.role}` : ''}`,
      icon: <BotIcon size={14} strokeWidth={1.6} />,
      onSelect: () => onSelectTask(bot.taskId),
    }));

    const orchItems: PaletteItem[] = orchestrations.map((orc) => ({
      id: `orc_${orc.id}`,
      group: 'Orchestrations',
      label: orc.title,
      meta: orc.status,
      icon: <Layers size={14} strokeWidth={1.6} />,
      onSelect: () => onSelectOrchestration(orc.id),
    }));

    return [...actions, ...orchItems, ...botItems, ...taskItems, ...projectItems];
  }, [
    platform,
    theme,
    projects,
    tasks,
    bots,
    orchestrations,
    hasActiveProject,
    hasActiveTask,
    hasWorkspaceTask,
    onNewTask,
    onNewChat,
    onNewBot,
    onOpenCommits,
    onOpenOrchestrate,
    onSelectOrchestration,
    onSelectTask,
    onSelectProject,
    onSwitchView,
    onVerify,
    onToggleTheme,
    onOpenSettings,
    onRescanClis,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.meta && item.meta.toLowerCase().includes(q)) ||
        item.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => (filtered.length === 0 ? 0 : (idx + 1) % filtered.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) =>
        filtered.length === 0 ? 0 : (idx - 1 + filtered.length) % filtered.length
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) {
        onClose();
        target.onSelect();
      }
    }
  };

  // Intentionally 0ms instant — no enter/exit animation for keyboard-invoked command palette.
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh]"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-[540px] overflow-hidden rounded-[12px] border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
          boxShadow: 'var(--shadow-popover)',
        }}
        onKeyDown={handleKeyDown}
      >
        <div
          className="flex h-[48px] items-center gap-2.5 border-b px-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Search size={15} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, task, or project…"
            className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: 'var(--text-primary)' }}
          />
          <span
            className="rounded-[4px] border px-1.5 py-0.5 text-[11px]"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            Esc
          </span>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No matching commands or tasks
            </div>
          ) : (
            filtered.map((item, idx) => {
              const prev = filtered[idx - 1];
              const showHeader = !prev || prev.group !== item.group;
              const active = idx === activeIndex;
              return (
                <React.Fragment key={item.id}>
                  {showHeader && (
                    <div
                      className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-[0.04em] uppercase"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onClose();
                      item.onSelect();
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-[7px] px-2.5 py-2 text-left text-[13px]"
                    style={{
                      backgroundColor: active ? 'var(--bg-active)' : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate font-medium">{item.label}</span>
                    </span>
                    {item.shortcut ? (
                      <span
                        className="shrink-0 font-mono text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {item.shortcut}
                      </span>
                    ) : item.meta ? (
                      <span
                        className="no-ligatures max-w-[190px] truncate font-mono text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {item.meta}
                      </span>
                    ) : null}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
