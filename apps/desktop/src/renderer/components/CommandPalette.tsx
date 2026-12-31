import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot as BotIcon,
  FileDiff,
  FolderGit2,
  GitCommitHorizontal,
  Keyboard,
  Layers,
  MessageSquare,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { PROVIDER_SHORT_LABELS, type Bot, type MessageMatch, type Orchestration, type Project, type Task } from '@kumpanya/protocol';
import { LIBRARY_TABS, type LibraryTab } from '../lib/library';
import { getThemeInfo, THEME_GROUPS, type AnyThemeId } from '../lib/look';
import { useOwnThemes } from '../lib/ownThemes';
import { formatShortcut } from '../lib/shortcuts';
import type { KumpanyaPlatform } from '../env';
import { BotAvatar } from './BotAvatar';
import { ProviderIcon } from './ProviderIcon';

interface PaletteItem {
  id: string;
  group: string;
  /** Left out of the list until the user types. */
  searchOnly?: boolean;
  label: string;
  meta?: string;
  /** Second line, used for the text around a message match. */
  detail?: string;
  shortcut?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  platform: KumpanyaPlatform;
  theme: 'light' | 'dark';
  /** The theme on the window. */
  look: AnyThemeId;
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
  onOpenLibrary: (tab: LibraryTab) => void;
  onVerify: () => void;
  onToggleTheme: () => void;
  onOpenThemes: () => void;
  onSelectTheme: (theme: AnyThemeId) => void;
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
  onRescanClis: () => void;
  onSearchMessages: (query: string) => Promise<MessageMatch[]>;
}

const MIN_MESSAGE_QUERY = 3;
const SEARCH_DELAY_MS = 200;

export function CommandPalette({
  open,
  platform,
  theme,
  look,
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
  onOpenLibrary,
  onVerify,
  onToggleTheme,
  onOpenThemes,
  onSelectTheme,
  onOpenShortcuts,
  onOpenSettings,
  onRescanClis,
  onSearchMessages,
}: CommandPaletteProps) {
  const ownThemes = useOwnThemes();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [matches, setMatches] = useState<MessageMatch[]>([]);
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
        label: 'New chat without a project',
        shortcut: formatShortcut(platform, 'Mod+Shift+N'),
        icon: <MessageSquare size={14} strokeWidth={1.7} />,
        onSelect: onNewChat,
      },
      {
        id: 'act_new_bot',
        group: 'Actions',
        label: 'New bot',
        icon: <BotIcon size={14} strokeWidth={1.7} />,
        onSelect: onNewBot,
      },
    ];

    if (hasActiveProject) {
      actions.push(
        {
          id: 'act_new_task',
          group: 'Actions',
          label: 'New task',
          shortcut: formatShortcut(platform, 'Mod+N'),
          icon: <Plus size={14} strokeWidth={1.7} />,
          onSelect: onNewTask,
        },
        {
          id: 'act_commits',
          group: 'Actions',
          label: 'Review a commit…',
          icon: <GitCommitHorizontal size={14} strokeWidth={1.7} />,
          onSelect: onOpenCommits,
        },
        {
          id: 'act_orchestrate',
          group: 'Actions',
          label: 'Plan with several bots…',
          icon: <Layers size={14} strokeWidth={1.7} />,
          onSelect: onOpenOrchestrate,
        },
      );
    }

    if (hasActiveTask && hasWorkspaceTask) {
      actions.push(
        {
          id: 'act_stream',
          group: 'Actions',
          label: 'Show the chat',
          shortcut: formatShortcut(platform, 'Mod+1'),
          icon: <MessageSquare size={14} strokeWidth={1.7} />,
          onSelect: () => onSwitchView('stream'),
        },
        {
          id: 'act_diff',
          group: 'Actions',
          label: 'Show the changes',
          shortcut: formatShortcut(platform, 'Mod+2'),
          icon: <FileDiff size={14} strokeWidth={1.7} />,
          onSelect: () => onSwitchView('diff'),
        },
        {
          id: 'act_verify',
          group: 'Actions',
          label: 'AI review with another CLI',
          shortcut: formatShortcut(platform, 'Mod+Shift+R'),
          icon: <ShieldCheck size={14} strokeWidth={1.7} style={{ color: 'var(--verify-accent)' }} />,
          onSelect: onVerify,
        }
      );
    }

    for (const { id, label, Icon } of LIBRARY_TABS) {
      actions.push({
        id: `act_${id}`,
        group: 'Actions',
        label,
        icon: <Icon size={14} strokeWidth={1.7} />,
        onSelect: () => onOpenLibrary(id),
      });
    }
    actions.push(
      {
        id: 'act_themes',
        group: 'Actions',
        label: 'Themes',
        icon: <Palette size={14} strokeWidth={1.7} />,
        onSelect: onOpenThemes,
      },
      {
        id: 'act_theme',
        group: 'Actions',
        label: theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme',
        icon: theme === 'light' ? <Moon size={14} strokeWidth={1.7} /> : <Sun size={14} strokeWidth={1.7} />,
        onSelect: onToggleTheme,
      },
      {
        id: 'act_rescan',
        group: 'Actions',
        label: 'Look for CLIs again',
        icon: <RefreshCw size={14} strokeWidth={1.7} />,
        onSelect: onRescanClis,
      },
      {
        id: 'act_settings',
        group: 'Actions',
        label: 'Open settings',
        shortcut: formatShortcut(platform, 'Mod+,'),
        icon: <Settings size={14} strokeWidth={1.7} />,
        onSelect: onOpenSettings,
      },
      {
        id: 'act_shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        shortcut: formatShortcut(platform, 'Mod+/'),
        icon: <Keyboard size={14} strokeWidth={1.7} />,
        onSelect: onOpenShortcuts,
      }
    );

    const taskItems: PaletteItem[] = tasks.map((task) => ({
      id: `task_${task.id}`,
      group: 'Tasks',
      label: task.title,
      meta: `${PROVIDER_SHORT_LABELS[task.provider]} · ${task.branchName}`,
      icon: <ProviderIcon provider={task.provider} size={14} decorative />,
      onSelect: () => onSelectTask(task.id),
    }));

    const projectItems: PaletteItem[] = projects.map((project) => ({
      id: `proj_${project.id}`,
      group: 'Projects',
      label: project.name,
      meta: project.baseBranch,
      icon: <FolderGit2 size={14} strokeWidth={1.7} />,
      onSelect: () => onSelectProject(project.id),
    }));

    const botItems: PaletteItem[] = bots.map((bot) => ({
      id: `bot_${bot.id}`,
      group: 'Bots',
      label: bot.name,
      meta: `${PROVIDER_SHORT_LABELS[bot.provider]}${bot.role ? ` · ${bot.role}` : ''}`,
      icon: <BotAvatar avatar={bot.avatar} size={18} mood="open" />,
      onSelect: () => onSelectTask(bot.taskId),
    }));

    const orchItems: PaletteItem[] = orchestrations.map((orc) => ({
      id: `orc_${orc.id}`,
      group: 'Orchestrations',
      label: orc.title,
      meta: orc.status,
      icon: <Layers size={14} strokeWidth={1.7} />,
      onSelect: () => onSelectOrchestration(orc.id),
    }));

    const themeIds: AnyThemeId[] = [...ownThemes.map(({ id }) => id), ...THEME_GROUPS.flatMap(({ ids }) => ids)];
    const themeItems = themeIds.map<PaletteItem>((id) => ({
      id: `theme_${id}`,
      group: 'Themes',
      label: getThemeInfo(id).label,
      meta: id === look ? 'In use' : undefined,
      icon: (
        <span
          className="h-3.5 w-3.5 rounded-full"
          style={{ backgroundColor: getThemeInfo(id).bg, border: `3px solid ${getThemeInfo(id).accent}` }}
        />
      ),
      searchOnly: true,
      onSelect: () => onSelectTheme(id),
    }));

    return [...actions, ...themeItems, ...orchItems, ...botItems, ...taskItems, ...projectItems];
  }, [
    platform,
    theme,
    look,
    ownThemes,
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
    onOpenLibrary,
    onVerify,
    onToggleTheme,
    onOpenThemes,
    onSelectTheme,
    onOpenShortcuts,
    onOpenSettings,
    onRescanClis,
  ]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < MIN_MESSAGE_QUERY) {
      setMatches([]);
      return;
    }
    let stale = false;
    const timer = window.setTimeout(() => {
      void onSearchMessages(q).then((found) => {
        if (!stale) setMatches(found);
      });
    }, SEARCH_DELAY_MS);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [open, query, onSearchMessages]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.filter((item) => !item.searchOnly);
    const messageItems = matches.flatMap<PaletteItem>((match) => {
      const task = tasks.find((t) => t.id === match.taskId);
      if (!task) return [];
      const bot = bots.find((b) => b.taskId === task.id);
      return [
        {
          id: `msg_${match.runId}`,
          group: 'Messages',
          label: bot?.name ?? task.title,
          detail: match.snippet,
          icon: <ProviderIcon provider={task.provider} size={14} decorative />,
          onSelect: () => onSelectTask(task.id),
        },
      ];
    });
    const named = items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.meta && item.meta.toLowerCase().includes(q)) ||
        item.group.toLowerCase().includes(q)
    );
    return [...named, ...messageItems];
  }, [items, query, matches, tasks, bots, onSelectTask]);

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

  // Intentionally 0ms instant, no enter/exit animation for keyboard-invoked command palette.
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
          backgroundColor: 'var(--in)',
          borderColor: 'var(--l2)',
          boxShadow: 'var(--shadow-popover)',
        }}
        onKeyDown={handleKeyDown}
      >
        <div
          className="flex h-[48px] items-center gap-2.5 border-b px-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Search size={16} strokeWidth={1.7} style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search commands, tasks and messages…"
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

        <div className="max-h-[340px] overflow-y-auto p-1.5 [scrollbar-gutter:stable]">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No matches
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
                      className="px-2.5 pt-2 pb-1 text-[12px] font-medium"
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
                    className={`flex w-full items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 text-left text-[13px] transition-colors ${
                      active ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                    }`}
                    style={{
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
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.label}</span>
                        {item.detail && (
                          <span className="block truncate text-[12px]" style={{ color: 'var(--mu)' }}>
                            {item.detail}
                          </span>
                        )}
                      </span>
                    </span>
                    {item.shortcut ? (
                      <span
                        className="shrink-0 text-[12px]"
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
