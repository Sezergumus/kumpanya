import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArchiveRestore,
  Bot as BotIcon,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleDot,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Layers,
  ListFilter,
  LoaderCircle,
  MessageSquare,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Settings,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  getOpenQuestion,
  type Bot,
  type CliUsageSummary,
  type DetectedCli,
  type Orchestration,
  type UiPart,
  type Project,
  type PullRequestList,
  type RunRecord,
  type Task,
} from '@kumpanya/protocol';
import type { KumpanyaPlatform } from '../env';
import {
  getBotStatusInfo,
  getWorkingBotIds,
  getLatestAuthorRun,
  getNeedsYouReason,
  getTaskBucket,
  type BotStatusTone,
  type TaskBucket,
} from '../lib/taskGrouping';
import { formatShortcut } from '../lib/shortcuts';
import { formatCompactAge } from '../lib/time';
import { ArchiveButton } from './ArchiveButton';
import { ArtifactsButton } from './ArtifactsButton';
import { BotAvatar, getBotAvatarMood } from './BotAvatar';
import { Button, IconButton } from './Button';
import { RescanButton } from './RescanButton';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { ProviderIcon } from './ProviderIcon';
import { PullRequestsButton } from './PullRequestsButton';
import { formatNextRun } from './ScheduleEditor';
import type { SettingsTab } from './SettingsModal';
import { UsageButton } from './UsageButton';
import { Collapse } from './Collapse';
import { usePresence } from '../lib/usePresence';
import { anchorRect } from '../lib/anchorRect';

type SidebarGroupBy = 'status' | 'project';

const GROUP_STORAGE_KEY = 'kumpanya.sidebarGroupBy';
const BOTS_COLLAPSED_KEY = 'kumpanya.sidebarBotsCollapsed';
const DONE_COLLAPSED_KEY = 'kumpanya.sidebarDoneCollapsed';
const VISIBLE_BOTS = 4;

interface SidebarProps {
  hiddenParts: readonly UiPart[];
  open: boolean;
  /** Shows or hides without the slide. */
  instant: boolean;
  platform: KumpanyaPlatform;
  projects: Project[];
  activeProjectId: string | null;
  allTasks: Task[];
  chatTasks: Task[];
  bots: Bot[];
  runsByTask: Record<string, RunRecord[]>;
  orchestrations: Orchestration[];
  activeTaskId: string | null;
  activeOrchestrationId: string | null;
  activeView: 'stream' | 'diff' | 'commits' | 'orchestrate' | 'bot';
  activeBotId: string | 'new' | null;
  recentlyFinishedTaskIds: ReadonlySet<string>;
  clis: DetectedCli[];
  canPickDirectory: boolean;
  onToggleSidebar: () => void;
  onOpenPalette: () => void;
  onSelectProject: (projectId: string) => void;
  onPickDirectory: () => void;
  onOpenProjectPath: (path: string) => void;
  onNewTask: () => void;
  onNewTaskForProject: (projectId: string) => void;
  onOpenCommitsForProject: (projectId: string) => void;
  onOpenOrchestrateForProject: (projectId: string) => void;
  onSelectOrchestration: (orchestrationId: string) => void;
  onNewChat: () => void;
  onNewBot: () => void;
  onEditBot: (bot: Bot) => void;
  onDeleteBot: (botId: string) => Promise<void>;
  onSelectTask: (taskId: string) => void;
  onRenameTask: (taskId: string, title: string) => void;
  onDeleteTask: (taskId: string) => Promise<void>;
  onArchiveTasks: (taskIds: string[], archived: boolean) => void;
  onDeleteOrchestration?: (orchestrationId: string) => Promise<void>;
  onOpenInTerminal?: (cwd: string) => void;
  onRevealFolder?: (targetPath: string) => void;
  onRescanClis: () => Promise<string | null>;
  onOpenSettings: (tab: SettingsTab) => void;
  usage: CliUsageSummary[];
  usageLoading: boolean;
  onRefreshUsage: () => void;
  onLoadPullRequests: () => Promise<PullRequestList>;
  onOpenArtifact: (taskId: string, path: string) => void;
  onFixChecks: (taskId: string) => void;
  rescanning?: boolean;
}

function readStoredGroupBy(): SidebarGroupBy {
  try {
    const val = window.localStorage.getItem(GROUP_STORAGE_KEY);
    if (val === 'project' || val === 'status') return val;
  } catch {
    // ignore storage errors
  }
  return 'status';
}

function useStoredFlag(key: string, fallback: boolean): [boolean, () => void] {
  const [value, setValue] = useState(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? fallback : raw === '1';
    } catch {
      return fallback;
    }
  });
  const toggle = () => {
    setValue(!value);
    try {
      window.localStorage.setItem(key, value ? '0' : '1');
    } catch {
      // ignore storage errors
    }
  };
  return [value, toggle];
}

const BOT_TONE_COLOR: Record<BotStatusTone, string> = {
  error: 'var(--rd)',
  waiting: 'var(--am)',
  running: 'var(--ac-fg)',
  ok: 'var(--gr)',
  muted: 'var(--fa)',
};

const BOT_TONE_ORDER: Record<BotStatusTone, number> = {
  error: 0,
  waiting: 1,
  running: 2,
  ok: 3,
  muted: 3,
};

function BucketIcon({ bucket, size = 15 }: { bucket: TaskBucket; size?: number }) {
  switch (bucket) {
    case 'needs_you':
      return <CircleDot size={size} strokeWidth={1.7} style={{ color: 'var(--am)' }} className="shrink-0" />;
    case 'running':
      return (
        <LoaderCircle
          size={size}
          strokeWidth={1.7}
          className="kumpanya-spin shrink-0"
          style={{ color: 'var(--ac-fg)' }}
        />
      );
    case 'ready':
      return <CircleCheck size={size} strokeWidth={1.7} style={{ color: 'var(--gr)' }} className="shrink-0" />;
    case 'idle':
      return <CircleDashed size={size} strokeWidth={1.7} style={{ color: 'var(--fa)' }} className="shrink-0" />;
    case 'done':
      return <GitMerge size={size} strokeWidth={1.7} style={{ color: 'var(--fa)' }} className="shrink-0" />;
  }
}

/** Tint that lifts a waiting or failed task out of the list. */
const NEEDS_YOU_ROW = {
  waiting:
    'bg-[color-mix(in_srgb,var(--am)_10%,transparent)] hover:bg-[color-mix(in_srgb,var(--am)_16%,transparent)]',
  error:
    'bg-[color-mix(in_srgb,var(--rd)_9%,transparent)] hover:bg-[color-mix(in_srgb,var(--rd)_15%,transparent)]',
} as const;

function DiffCounts({ added, removed }: { added: number; removed: number }) {
  if (added === 0 && removed === 0) return null;
  return (
    <span className="mo tabular-nums shrink-0 whitespace-nowrap font-mono text-[11.5px]">
      <span style={{ color: 'var(--gr)' }}>+{added}</span>
      {removed > 0 && (
        <span className="ml-1" style={{ color: 'var(--rd)' }}>
          {'\u2212'}
          {removed}
        </span>
      )}
    </span>
  );
}

function CollapsibleHeader({
  label,
  count,
  collapsed,
  onToggle,
  action,
  className = 'mt-2.5',
}: {
  label: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  action?: React.ReactNode;
  className?: string;
}) {
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <div className={`flex h-[30px] shrink-0 items-center pr-1 ${className}`}>
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="flex h-[26px] min-w-0 flex-1 items-center gap-[7px] rounded-[6px] pl-2 text-left text-[13px] font-[550] transition-colors hover:bg-[var(--hv)]"
        style={{ color: 'var(--ink)' }}
      >
        <Chevron size={15} strokeWidth={1.7} style={{ color: 'var(--mu)' }} />
        <span>{label}</span>
        {count > 0 && (
          <span className="tabular-nums font-normal" style={{ color: 'var(--fa)' }}>
            {count}
          </span>
        )}
      </button>
      {action}
    </div>
  );
}

const STATUS_GROUP_META: ReadonlyArray<{ id: TaskBucket; label: string }> = [
  { id: 'needs_you', label: 'Needs you' },
  { id: 'running', label: 'Running' },
  { id: 'ready', label: 'Ready to review' },
  { id: 'idle', label: 'Idle' },
  { id: 'done', label: 'Done' },
];

export function Sidebar({
  hiddenParts,
  open,
  instant,
  platform,
  projects,
  activeProjectId,
  allTasks,
  chatTasks,
  bots,
  runsByTask,
  orchestrations,
  activeTaskId,
  activeOrchestrationId,
  activeView,
  activeBotId,
  recentlyFinishedTaskIds,
  clis,
  canPickDirectory,
  onToggleSidebar,
  onOpenPalette,
  onSelectProject,
  onPickDirectory,
  onOpenProjectPath,
  onNewTask,
  onNewTaskForProject,
  onOpenCommitsForProject,
  onOpenOrchestrateForProject,
  onSelectOrchestration,
  onNewChat,
  onNewBot,
  onEditBot,
  onDeleteBot,
  onSelectTask,
  onRenameTask,
  onDeleteTask,
  onArchiveTasks,
  onDeleteOrchestration,
  onOpenInTerminal,
  onRevealFolder,
  onRescanClis,
  onOpenSettings,
  usage,
  usageLoading,
  onRefreshUsage,
  onLoadPullRequests,
  onOpenArtifact,
  onFixChecks,
  rescanning,
}: SidebarProps) {
  const slide = usePresence<HTMLElement>(open, 'marginLeft', { instant });
  const [groupBy, setGroupBy] = useState<SidebarGroupBy>(readStoredGroupBy);
  const [botsCollapsed, toggleBotsCollapsed] = useStoredFlag(BOTS_COLLAPSED_KEY, false);
  const [doneCollapsed, toggleDoneCollapsed] = useStoredFlag(DONE_COLLAPSED_KEY, true);
  const [showAllBots, setShowAllBots] = useState(false);
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [manualPath, setManualPath] = useState('');
  const [cliPopoverOpen, setCliPopoverOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [renamingTaskId, setRenamingTaskId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [cliPos, setCliPos] = useState<{
    left: number;
    bottom: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const cliBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(GROUP_STORAGE_KEY, groupBy);
    } catch {
      // ignore storage errors
    }
  }, [groupBy]);

  useEffect(() => {
    if (!cliPopoverOpen && !showManualAdd) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCliPopoverOpen(false);
        setShowManualAdd(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cliPopoverOpen, showManualAdd]);

  useLayoutEffect(() => {
    if (!cliPopoverOpen) {
      setCliPos(null);
      return;
    }
    const updatePosition = () => {
      const el = cliBtnRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(304, vw - 20);
      const left = Math.max(10, Math.min(rect.left, vw - width - 10));
      const bottom = Math.max(10, vh - rect.top + 6);
      const maxHeight = Math.max(160, Math.min(420, rect.top - 16));
      setCliPos({ left, bottom, width, maxHeight });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [cliPopoverOpen]);

  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const taskById = useMemo(() => {
    const map = new Map<string, Task>();
    for (const t of allTasks) map.set(t.id, t);
    return map;
  }, [allTasks]);

  // Bots that failed or wait for an answer come first, then running ones, then by recency.
  const sortedBots = useMemo(() => {
    const working = getWorkingBotIds(runsByTask);
    return bots
      .map((bot) => {
        const task = taskById.get(bot.taskId);
        const status = getBotStatusInfo(
          task,
          getLatestAuthorRun(runsByTask[bot.taskId]),
          working.has(bot.id),
        );
        const time = Math.max(Date.parse(bot.updatedAt) || 0, Date.parse(task?.updatedAt ?? '') || 0);
        return { bot, task, status, time };
      })
      .sort(
        (a, b) =>
          BOT_TONE_ORDER[a.status.tone] - BOT_TONE_ORDER[b.status.tone] || b.time - a.time,
      );
  }, [bots, taskById, runsByTask]);

  const visibleBots = useMemo(() => {
    if (showAllBots) return sortedBots;
    return sortedBots.filter(({ bot }, idx) => {
      if (idx < VISIBLE_BOTS) return true;
      if (activeView === 'bot' && activeBotId === bot.id) return true;
      if (activeTaskId && bot.taskId === activeTaskId) return true;
      return false;
    });
  }, [sortedBots, showAllBots, activeView, activeBotId, activeTaskId]);

  // Workspace and no-project chat tasks (bots have their own section).
  const { nonBotTasks, archivedTasks } = useMemo(() => {
    const sorted = allTasks
      .filter((t) => t.kind !== 'bot')
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
    const needsYou = (t: Task) => getTaskBucket(t) === 'needs_you';
    // Tasks that need an answer come first, each part by recency.
    sorted.sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)));
    return {
      nonBotTasks: sorted.filter((t) => !t.archived),
      archivedTasks: sorted.filter((t) => t.archived),
    };
  }, [allTasks]);

  const groupedByStatus = useMemo(() => {
    const buckets: Record<TaskBucket, Task[]> = {
      needs_you: [],
      running: [],
      ready: [],
      idle: [],
      done: [],
    };
    for (const task of nonBotTasks) {
      buckets[getTaskBucket(task)].push(task);
    }
    return buckets;
  }, [nonBotTasks]);

  if (!slide.present) return null;

  const visibleChats = chatTasks.filter((t) => !t.archived);
  const readyCount = clis.filter((c) => c.installed).length;
  const hiddenBotsCount = Math.max(0, sortedBots.length - visibleBots.length);

  const openContextMenu = (e: React.MouseEvent, items: ContextMenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setCliPopoverOpen(false);
    setContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  const openMenuBelow = (e: React.MouseEvent<HTMLElement>, items: ContextMenuItem[]) => {
    const rect = anchorRect(e.currentTarget);
    setCliPopoverOpen(false);
    setContextMenu({ x: rect.left, y: rect.bottom + 5, items });
  };

  const activeProject = activeProjectId ? projectById.get(activeProjectId) : undefined;

  const isVisible = (part: UiPart) => !hiddenParts.includes(part);

  const newMenuItems: ContextMenuItem[] = [
    ...(activeProject
      ? [
          {
            id: 'new-task',
            label: `Task in ${activeProject.name}`,
            icon: <GitBranch size={14} strokeWidth={1.6} />,
            shortcut: formatShortcut(platform, 'Mod+N'),
            onSelect: onNewTask,
          },
        ]
      : []),
    {
      id: 'new-chat',
      label: 'Chat without a project',
      icon: <MessageSquare size={14} strokeWidth={1.6} />,
      ...(activeProject ? {} : { shortcut: formatShortcut(platform, 'Mod+N') }),
      onSelect: onNewChat,
    },
    ...(activeProject && isVisible('orchestrator')
      ? [
          {
            id: 'new-plan',
            label: 'Plan with several agents',
            icon: <Layers size={14} strokeWidth={1.6} />,
            onSelect: () => onOpenOrchestrateForProject(activeProject.id),
          },
        ]
      : []),
    {
      id: 'new-bot',
      label: 'Bot',
      icon: <BotIcon size={14} strokeWidth={1.6} />,
      onSelect: onNewBot,
    },
    { type: 'separator', id: 'sep-repo' },
    {
      id: 'open-repo',
      label: 'Open repository…',
      icon: <FolderOpen size={14} strokeWidth={1.6} />,
      onSelect: () => {
        if (canPickDirectory) onPickDirectory();
        else setShowManualAdd(true);
      },
    },
  ];

  const listMenuItems: ContextMenuItem[] = [
    {
      id: 'group-status',
      label: 'Group by status',
      checked: groupBy === 'status',
      onSelect: () => setGroupBy('status'),
    },
    {
      id: 'group-project',
      label: 'Group by project',
      checked: groupBy === 'project',
      onSelect: () => setGroupBy('project'),
    },
    ...(groupedByStatus.done.length > 0
      ? [
          { type: 'separator' as const, id: 'sep-archive' },
          {
            id: 'archive-done',
            label: `Archive done (${groupedByStatus.done.length})`,
            icon: <Archive size={14} strokeWidth={1.6} />,
            onSelect: () => onArchiveTasks(groupedByStatus.done.map((t) => t.id), true),
          },
        ]
      : []),
  ];

  const commitTaskRename = (task: Task) => {
    const next = renameDraft.trim();
    setRenamingTaskId(null);
    if (next && next !== task.title) {
      onRenameTask(task.id, next);
    }
  };

  const buildTaskMenuItems = (task: Task): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      {
        id: 'open',
        label: task.kind === 'chat' ? 'Open chat' : 'Open task',
        icon: <MessageSquare size={14} strokeWidth={1.6} />,
        onSelect: () => onSelectTask(task.id),
      },
      {
        id: 'rename',
        label: 'Rename',
        icon: <Pencil size={14} strokeWidth={1.6} />,
        onSelect: () => {
          setRenameDraft(task.title);
          setRenamingTaskId(task.id);
        },
      },
    ];

    if (task.kind === 'workspace' && task.worktreePath) {
      if (onOpenInTerminal) {
        items.push({
          id: 'terminal',
          label: 'Open in Terminal',
          icon: <Terminal size={14} strokeWidth={1.6} />,
          onSelect: () => onOpenInTerminal(task.worktreePath),
        });
      }
      if (onRevealFolder) {
        items.push({
          id: 'reveal',
          label: 'Reveal folder',
          icon: <FolderOpen size={14} strokeWidth={1.6} />,
          onSelect: () => onRevealFolder(task.worktreePath),
        });
      }
    }

    if (task.status !== 'running') {
      items.push({
        id: 'archive',
        label: task.archived ? 'Unarchive' : 'Archive',
        icon: task.archived ? (
          <ArchiveRestore size={14} strokeWidth={1.6} />
        ) : (
          <Archive size={14} strokeWidth={1.6} />
        ),
        onSelect: () => onArchiveTasks([task.id], !task.archived),
      });
    }

    items.push(
      { type: 'separator', id: 'sep-del' },
      {
        id: 'delete',
        label: task.kind === 'chat' ? 'Delete chat' : 'Delete task',
        description:
          task.kind === 'workspace' && task.useWorktree && task.status !== 'settled'
            ? 'Removes worktree & branch'
            : undefined,
        icon: <Trash2 size={14} strokeWidth={1.6} />,
        danger: true,
        onSelect: () => {
          const isChat = task.kind === 'chat';
          setPendingDelete({
            title: isChat ? 'Delete chat?' : 'Delete task?',
            description: isChat
              ? `Are you sure you want to delete "${task.title}"? This action cannot be undone.`
              : task.useWorktree && task.status !== 'settled'
                ? `Are you sure you want to delete "${task.title}"? Its worktree and branch will be removed.`
                : `Are you sure you want to delete "${task.title}"? This action cannot be undone.`,
            confirmLabel: isChat ? 'Delete chat' : 'Delete task',
            onConfirm: () => onDeleteTask(task.id),
          });
        },
      },
    );

    return items;
  };

  const buildBotMenuItems = (bot: Bot): ContextMenuItem[] => [
    {
      id: 'open-bot-chat',
      label: 'Open chat',
      icon: <MessageSquare size={14} strokeWidth={1.6} />,
      onSelect: () => onSelectTask(bot.taskId),
    },
    {
      id: 'edit-bot',
      label: 'Edit bot',
      icon: <Settings size={14} strokeWidth={1.6} />,
      onSelect: () => onEditBot(bot),
    },
    { type: 'separator', id: 'sep-bot-del' },
    {
      id: 'delete-bot',
      label: 'Delete bot',
      icon: <Trash2 size={14} strokeWidth={1.6} />,
      danger: true,
      onSelect: () => {
        setPendingDelete({
          title: 'Delete bot?',
          description: `Are you sure you want to delete "${bot.name}"? Its conversation history will also be removed.`,
          confirmLabel: 'Delete bot',
          onConfirm: () => onDeleteBot(bot.id),
        });
      },
    },
  ];

  const renderStatusTaskRow = (task: Task) => {
    const selected =
      task.id === activeTaskId &&
      activeView !== 'commits' &&
      activeView !== 'orchestrate' &&
      activeView !== 'bot';
    const isRunning = task.status === 'running';
    const isRenaming = renamingTaskId === task.id;
    const projectLabel =
      task.kind === 'chat'
        ? 'Chat'
        : (task.projectId ? projectById.get(task.projectId)?.name : undefined) ?? 'Chat';
    const age = formatCompactAge(task.updatedAt);
    const reason = getTaskBucket(task) === 'needs_you' ? getNeedsYouReason(task) : null;

    return (
      <button
        key={task.id}
        type="button"
        onClick={() => {
          if (!isRenaming) onSelectTask(task.id);
        }}
        onContextMenu={(e) => openContextMenu(e, buildTaskMenuItems(task))}
        className={`grid w-full grid-cols-[18px_1fr_auto] items-center gap-x-[9px] gap-y-[1px] rounded-[7px] p-2 text-left transition-colors ${
          selected ? 'bg-[var(--sl)]' : reason ? NEEDS_YOU_ROW[reason.tone] : 'hover:bg-[var(--hv)]'
        }`}
      >
        <span className="grid place-items-center">
          <ProviderIcon provider={task.provider} size={15} />
        </span>
        {isRenaming ? (
          <input
            type="text"
            autoFocus
            value={renameDraft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitTaskRename(task)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTaskRename(task);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setRenamingTaskId(null);
              }
            }}
            className="h-5 w-full rounded-[4px] border px-1 text-[13px] font-medium outline-none"
            style={{
              backgroundColor: 'var(--in)',
              borderColor: 'var(--ac)',
              color: 'var(--ink)',
            }}
          />
        ) : (
          <span
            className="truncate text-[13.5px] font-medium leading-[1.3]"
            style={{ color: task.status === 'settled' ? 'var(--mu)' : 'var(--ink)' }}
          >
            {task.title}
          </span>
        )}
        {isRunning ? (
          <LoaderCircle
            size={13}
            strokeWidth={1.8}
            className="kumpanya-spin"
            style={{ color: 'var(--ac-fg)' }}
          />
        ) : (
          <span
            className="tabular-nums whitespace-nowrap text-[12px]"
            style={{ color: 'var(--fa)' }}
          >
            {age}
          </span>
        )}
        <span className="col-start-2 col-end-4 flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--mu)' }}>
          {reason ? (
            <span
              className="truncate"
              title={projectLabel}
              style={{ color: reason.tone === 'error' ? 'var(--rd)' : 'var(--am)' }}
            >
              {reason.label}
            </span>
          ) : (
            <span className="truncate">{projectLabel}</span>
          )}
          <span className="flex-1" />
          <DiffCounts added={task.diffAdded} removed={task.diffRemoved} />
        </span>
      </button>
    );
  };

  const renderOrchestrationRow = (orc: Orchestration) => {
    const done = orc.subtasks.filter((s) => s.status === 'done').length;
    const asks = orc.status !== 'cancelled' && orc.subtasks.some(getOpenQuestion);
    const selected =
      activeView === 'orchestrate'
        ? activeOrchestrationId === orc.id
        : Boolean(orc.resultTaskId) && orc.subtasks.some((s) => s.taskId === activeTaskId);
    return (
      <button
        key={orc.id}
        type="button"
        onClick={() => onSelectOrchestration(orc.id)}
        onContextMenu={(e) => {
          const menuItems: ContextMenuItem[] = [
            {
              id: 'open-plan',
              label: 'Open plan',
              icon: <Layers size={14} strokeWidth={1.6} />,
              onSelect: () => onSelectOrchestration(orc.id),
            },
          ];
          if (onDeleteOrchestration) {
            menuItems.push(
              { type: 'separator', id: 'sep-orch-del' },
              {
                id: 'delete-plan',
                label: 'Delete plan',
                icon: <Trash2 size={14} strokeWidth={1.6} />,
                danger: true,
                onSelect: () => {
                  setPendingDelete({
                    title: 'Delete plan?',
                    description: `"${orc.title}" and the tasks of its jobs are deleted. What they finished stays in the result. This action cannot be undone.`,
                    confirmLabel: 'Delete plan',
                    onConfirm: () => onDeleteOrchestration(orc.id),
                  });
                },
              },
            );
          }
          openContextMenu(e, menuItems);
        }}
        className={`flex h-[34px] w-full items-center gap-2 rounded-[7px] px-2 text-left transition-colors ${
          selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
        }`}
      >
        <Layers
          size={14}
          strokeWidth={1.6}
          className="shrink-0"
          style={{
            color:
              orc.status === 'running' || orc.status === 'planning'
                ? 'var(--ac-fg)'
                : orc.status === 'completed'
                  ? 'var(--gr)'
                  : orc.status === 'failed'
                    ? 'var(--rd)'
                    : 'var(--mu)',
          }}
        />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
          {orc.title}
        </span>
        <span
          className="tabular-nums shrink-0 text-[12px]"
          style={{ color: asks ? 'var(--am)' : 'var(--fa)' }}
        >
          {asks
            ? 'asks you'
            : orc.status === 'awaiting_approval'
              ? 'plan'
              : orc.status === 'planning'
                ? '…'
                : `${done}/${orc.subtasks.length}`}
        </span>
      </button>
    );
  };

  const renderProjectTaskRow = (task: Task) => {
    const selected =
      task.id === activeTaskId &&
      activeView !== 'commits' &&
      activeView !== 'orchestrate' &&
      activeView !== 'bot';
    const bucket = getTaskBucket(task);
    const reason = bucket === 'needs_you' ? getNeedsYouReason(task) : null;
    const isRenaming = renamingTaskId === task.id;
    const age = formatCompactAge(task.updatedAt);

    return (
      <button
        key={task.id}
        type="button"
        onClick={() => {
          if (!isRenaming) onSelectTask(task.id);
        }}
        onContextMenu={(e) => openContextMenu(e, buildTaskMenuItems(task))}
        className={`grid w-full grid-cols-[18px_1fr_auto] items-center gap-x-[9px] gap-y-[1px] rounded-[7px] p-2 text-left transition-colors ${
          selected ? 'bg-[var(--sl)]' : reason ? NEEDS_YOU_ROW[reason.tone] : 'hover:bg-[var(--hv)]'
        }`}
      >
        <span className="grid place-items-center">
          <BucketIcon bucket={bucket} size={15} />
        </span>
        {isRenaming ? (
          <input
            type="text"
            autoFocus
            value={renameDraft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitTaskRename(task)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTaskRename(task);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setRenamingTaskId(null);
              }
            }}
            className="h-5 w-full rounded-[4px] border px-1 text-[13px] font-medium outline-none"
            style={{
              backgroundColor: 'var(--in)',
              borderColor: 'var(--ac)',
              color: 'var(--ink)',
            }}
          />
        ) : (
          <span
            className="truncate text-[13.5px] font-medium leading-[1.3]"
            style={{ color: task.status === 'settled' ? 'var(--mu)' : 'var(--ink)' }}
          >
            {task.title}
          </span>
        )}
        <span className="tabular-nums whitespace-nowrap text-[12px]" style={{ color: 'var(--fa)' }}>
          {age}
        </span>
        <span className="col-start-2 col-end-4 flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--mu)' }}>
          <ProviderIcon provider={task.provider} size={13} decorative />
          {reason ? (
            <span
              className="truncate"
              style={{ color: reason.tone === 'error' ? 'var(--rd)' : 'var(--am)' }}
            >
              {reason.label}
            </span>
          ) : (
            <span className="truncate">{PROVIDER_LABELS[task.provider]}</span>
          )}
          <span className="flex-1" />
          <DiffCounts added={task.diffAdded} removed={task.diffRemoved} />
        </span>
      </button>
    );
  };

  return (
    <aside
      ref={slide.ref}
      inert={!open}
      className="kumpanya-sidebar relative z-10 flex h-full w-[252px] shrink-0 flex-col border-r lg:w-[288px]"
      style={{
        backgroundColor: 'var(--side-bg)',
        borderColor: 'var(--ln)',
      }}
    >
      {/* Top header */}
      <div
        className={`app-drag flex h-[48px] shrink-0 items-center gap-1 pr-2.5 ${
          platform === 'darwin' ? 'pl-[76px]' : 'pl-4'
        }`}
      >
        <span className="text-[14px] font-semibold tracking-[-0.02em] select-none">Kumpanya</span>
        <span className="flex-1" />
        <IconButton
          onClick={onToggleSidebar}
          title="Hide sidebar"
          aria-label="Hide sidebar"
          className="app-no-drag"
        >
          <PanelLeft size={15} strokeWidth={1.7} />
        </IconButton>
      </div>

      {/* New menu + list options */}
      <div className="flex shrink-0 items-center gap-1.5 px-3 pb-1">
        <Button
          variant="secondary"
          fullWidth
          className="min-w-0 !shrink !justify-start"
          aria-haspopup="menu"
          onClick={(e) => openMenuBelow(e, newMenuItems)}
        >
          <Plus size={15} strokeWidth={1.7} />
          <span>New</span>
          <span className="flex-1" />
          <ChevronDown size={13} strokeWidth={1.7} style={{ color: 'var(--fa)' }} />
        </Button>
        <IconButton onClick={onOpenPalette} title="Search commands and tasks" aria-label="Search">
          <Search size={15} strokeWidth={1.7} />
        </IconButton>
        <IconButton
          title="List options"
          aria-label="List options"
          aria-haspopup="menu"
          onClick={(e) => openMenuBelow(e, listMenuItems)}
        >
          <ListFilter size={15} strokeWidth={1.7} />
        </IconButton>
      </div>

      {showManualAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = manualPath.trim();
            if (!trimmed) return;
            onOpenProjectPath(trimmed);
            setManualPath('');
            setShowManualAdd(false);
          }}
          className="flex shrink-0 items-center gap-1 px-3 pt-1"
        >
          <input
            type="text"
            autoFocus
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            placeholder="C:\path\to\repo"
            className="no-ligatures h-7 min-w-0 flex-1 rounded-[6px] border px-2 font-mono text-[11.5px] outline-none focus:border-[var(--ac)]"
            style={{
              backgroundColor: 'var(--in)',
              borderColor: 'var(--l2)',
              color: 'var(--ink)',
            }}
          />
          <Button type="submit" variant="primary" size="sm" disabled={!manualPath.trim()}>
            Add
          </Button>
        </form>
      )}

      {/* Grouped tasks list */}
      <nav className="flex-1 overflow-y-auto px-2 pt-1 pb-3">
        {groupBy === 'status' ? (
          <>
            {STATUS_GROUP_META.map(({ id, label }) => {
              const items = groupedByStatus[id];
              if (items.length === 0) return null;
              if (id === 'done') {
                return (
                  <div key={id}>
                    <CollapsibleHeader
                      label={label}
                      count={items.length}
                      collapsed={doneCollapsed}
                      onToggle={toggleDoneCollapsed}
                    />
                    {!doneCollapsed && (
                      <div className="space-y-0.5">{items.map(renderStatusTaskRow)}</div>
                    )}
                  </div>
                );
              }
              return (
                <div key={id}>
                  <div
                    className="mt-2.5 flex h-[30px] items-center gap-[7px] pr-1 pl-2 text-[13px] font-[550]"
                    style={{ color: 'var(--ink)' }}
                  >
                    <BucketIcon bucket={id} size={15} />
                    <span>{label}</span>
                    <span className="tabular-nums font-normal" style={{ color: 'var(--fa)' }}>
                      {items.length}
                    </span>
                  </div>
                  <div className="space-y-0.5">{items.map(renderStatusTaskRow)}</div>
                </div>
              );
            })}

            {orchestrations.length > 0 && (
              <div>
                <div
                  className="mt-2.5 flex h-[30px] items-center gap-[7px] pr-1 pl-2 text-[13px] font-[550]"
                  style={{ color: 'var(--ink)' }}
                >
                  <Layers size={15} strokeWidth={1.6} style={{ color: 'var(--fa)' }} />
                  <span>Plans</span>
                  <span className="tabular-nums font-normal" style={{ color: 'var(--fa)' }}>
                    {orchestrations.length}
                  </span>
                </div>
                {orchestrations.map(renderOrchestrationRow)}
              </div>
            )}

            {nonBotTasks.length === 0 && orchestrations.length === 0 && (
              <div className="px-2 py-4 text-[12.5px]" style={{ color: 'var(--fa)' }}>
                No tasks yet. Start a task or open a repository.
              </div>
            )}
          </>
        ) : (
          <>
            {projects.map((project) => {
              const pTasks = nonBotTasks.filter(
                (t) => t.projectId === project.id && t.kind === 'workspace',
              );
              const pOrchs = orchestrations.filter((o) => o.projectId === project.id);
              const isCurrentProject = project.id === activeProjectId;

              return (
                <div key={project.id} className="group/proj">
                  <div className="mt-2.5 flex h-[30px] items-center gap-1 pr-1 pl-2">
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className="-ml-1.5 min-w-0 flex-1 truncate rounded-[6px] px-1.5 py-0.5 text-left text-[13px] font-[550] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
                      style={{ color: isCurrentProject ? 'var(--ink)' : 'var(--mu)' }}
                    >
                      {project.name}
                    </button>
                    <div
                      className={`flex shrink-0 items-center gap-0.5 ${
                        isCurrentProject
                          ? 'opacity-100'
                          : 'opacity-0 focus-within:opacity-100 group-hover/proj:opacity-100'
                      }`}
                    >
                      {isVisible('commitReview') && (
                        <IconButton
                          size="sm"
                          onClick={() => onOpenCommitsForProject(project.id)}
                          title={`Review commits in ${project.name}`}
                          aria-label={`Review commits in ${project.name}`}
                          active={activeView === 'commits' && isCurrentProject}
                        >
                          <GitCommitHorizontal size={13} strokeWidth={1.6} />
                        </IconButton>
                      )}
                      {isVisible('orchestrator') && (
                        <IconButton
                          size="sm"
                          onClick={() => onOpenOrchestrateForProject(project.id)}
                          title={`Orchestrate in ${project.name}`}
                          aria-label={`Orchestrate in ${project.name}`}
                          active={
                            activeView === 'orchestrate' &&
                            isCurrentProject &&
                            !activeOrchestrationId
                          }
                        >
                          <Layers size={13} strokeWidth={1.6} />
                        </IconButton>
                      )}
                      <IconButton
                        size="sm"
                        onClick={() => onNewTaskForProject(project.id)}
                        title={`New task in ${project.name}`}
                        aria-label={`New task in ${project.name}`}
                      >
                        <Plus size={14} strokeWidth={1.7} />
                      </IconButton>
                    </div>
                  </div>

                  {pOrchs.map(renderOrchestrationRow)}

                  <div className="space-y-0.5">{pTasks.map(renderProjectTaskRow)}</div>

                  {pTasks.length === 0 && pOrchs.length === 0 && (
                    <div className="px-2 py-1 text-[12px]" style={{ color: 'var(--fa)' }}>
                      No tasks
                    </div>
                  )}
                </div>
              );
            })}

            {/* No-project chats */}
            <div>
              <div className="mt-2.5 flex h-[30px] items-center gap-1 pr-1 pl-2">
                <span className="text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
                  Chats
                </span>
                <span className="flex-1" />
                <IconButton
                  size="sm"
                  onClick={onNewChat}
                  title="New chat"
                  aria-label="New chat"
                >
                  <Plus size={14} strokeWidth={1.7} />
                </IconButton>
              </div>
              {visibleChats.length === 0 ? (
                <button
                  type="button"
                  onClick={onNewChat}
                  className="flex h-[32px] w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12.5px] transition-colors hover:bg-[var(--hv)]"
                  style={{ color: 'var(--fa)' }}
                >
                  <span>Start a chat</span>
                </button>
              ) : (
                <div className="space-y-0.5">{visibleChats.map(renderProjectTaskRow)}</div>
              )}
            </div>
          </>
        )}

      </nav>

      {/* Bots */}
      {isVisible('bots') && (
        <div
          className="flex max-h-[40%] shrink-0 flex-col border-t px-2 pb-1.5"
          style={{ borderColor: 'var(--ln)' }}
        >
          <CollapsibleHeader
            label="Bots"
            count={bots.length}
            collapsed={botsCollapsed}
            onToggle={toggleBotsCollapsed}
            className="mt-1"
            action={
              <IconButton size="sm" onClick={onNewBot} title="New bot" aria-label="New bot">
                <Plus size={15} strokeWidth={1.7} />
              </IconButton>
            }
          />
          <Collapse open={!botsCollapsed} className="min-h-0 overflow-x-hidden overflow-y-auto">
            {sortedBots.length === 0 && (
              <button
                type="button"
                onClick={onNewBot}
                className="flex h-[32px] w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12.5px] transition-colors hover:bg-[var(--hv)]"
                style={{ color: 'var(--mu)' }}
              >
                <Plus size={13.5} strokeWidth={1.6} />
                <span>Create a bot</span>
              </button>
            )}
            {visibleBots.map(({ bot, task: botTask, status }) => {
              const selected =
                (activeView === 'bot' && activeBotId === bot.id) ||
                (bot.taskId === activeTaskId &&
                  activeView !== 'commits' &&
                  activeView !== 'orchestrate' &&
                  activeView !== 'bot');
              const mood = status.isRunning
                ? 'work'
                : getBotAvatarMood(botTask, recentlyFinishedTaskIds.has(bot.taskId));
              const nextRun = formatNextRun(bot.schedule);
              const showLabel = status.tone === 'error' || status.tone === 'waiting';
              return (
                <button
                  key={bot.id}
                  type="button"
                  title={nextRun ? `${status.label}. Next start: ${nextRun}` : status.label}
                  onClick={() => onSelectTask(bot.taskId)}
                  onContextMenu={(e) => openContextMenu(e, buildBotMenuItems(bot))}
                  className={`flex h-[34px] w-full min-w-0 items-center gap-2 rounded-[7px] px-2 text-left text-[13px] transition-colors ${
                    selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                  }`}
                >
                  <BotAvatar avatar={bot.avatar} size={26} mood={mood} />
                  <span className="max-w-[60%] shrink-0 truncate font-medium" style={{ color: 'var(--ink)' }}>
                    {bot.name}
                  </span>
                  <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--mu)' }}>
                    {bot.role}
                  </span>
                  <span
                    className="tabular-nums shrink-0 text-[12px]"
                    style={{ color: BOT_TONE_COLOR[status.tone] }}
                  >
                    {status.isRunning ? (
                      <LoaderCircle size={13} strokeWidth={1.8} className="kumpanya-spin" />
                    ) : showLabel ? (
                      status.label
                    ) : (
                      formatCompactAge(botTask?.updatedAt)
                    )}
                  </span>
                </button>
              );
            })}
            {(hiddenBotsCount > 0 || (showAllBots && sortedBots.length > VISIBLE_BOTS)) && (
              <button
                type="button"
                onClick={() => setShowAllBots((v) => !v)}
                className="w-full rounded-[7px] py-[5px] pr-2 pl-[42px] text-left text-[12.5px] transition-colors hover:bg-[var(--hv)]"
                style={{ color: 'var(--mu)' }}
              >
                {showAllBots ? 'Show less' : `Show ${hiddenBotsCount} more`}
              </button>
            )}
          </Collapse>
        </div>
      )}

      {/* Sidebar footer */}
      <div
        className="relative flex h-[46px] shrink-0 items-center gap-0.5 border-t px-2"
        style={{ borderColor: 'var(--ln)' }}
      >
        <IconButton onClick={() => onOpenSettings('general')} title="Settings" aria-label="Settings">
          <Settings size={16} strokeWidth={1.7} />
        </IconButton>
        {isVisible('usageBar') && (
          <UsageButton usage={usage} loading={usageLoading} onRefresh={onRefreshUsage} />
        )}
        <PullRequestsButton
          projects={projects}
          tasks={allTasks}
          onLoad={onLoadPullRequests}
          onSelectTask={onSelectTask}
          onFixChecks={onFixChecks}
        />
        <ArtifactsButton tasks={allTasks} projects={projects} onOpen={onOpenArtifact} />
        <ArchiveButton
          tasks={archivedTasks}
          projects={projects}
          onSelectTask={onSelectTask}
          onRestore={(taskId) => onArchiveTasks([taskId], false)}
          // Renaming happens in the task's own row, which an archived task does not have.
          onTaskMenu={(e, task) =>
            openContextMenu(e, buildTaskMenuItems(task).filter((item) => item.id !== 'rename'))
          }
        />

        <span className="flex-1" />

        <div className="relative">
          <button
            ref={cliBtnRef}
            type="button"
            data-cli-popover-trigger=""
            aria-expanded={cliPopoverOpen}
            onClick={() => setCliPopoverOpen((v) => !v)}
            title={`${readyCount} ${readyCount === 1 ? 'CLI' : 'CLIs'} ready`}
            aria-label={`${readyCount} ${readyCount === 1 ? 'CLI' : 'CLIs'} ready`}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[7px] px-1.5 text-[12px] transition-colors ${
              cliPopoverOpen ? 'bg-[var(--hv)]' : 'hover:bg-[var(--hv)]'
            }`}
            style={{ color: cliPopoverOpen ? 'var(--ink)' : 'var(--mu)' }}
          >
            <span
              className="inline-block h-[6px] w-[6px] rounded-full"
              style={{
                backgroundColor: readyCount > 0 ? 'var(--gr)' : 'var(--am)',
              }}
            />
            <span className="tabular-nums">{readyCount}</span>
          </button>

          {cliPopoverOpen &&
            cliPos &&
            createPortal(
              <>
                <div className="fixed inset-0 z-[70]" onClick={() => setCliPopoverOpen(false)} />
                <div
                  data-cli-popover=""
                  role="dialog"
                  aria-label="Local coding CLIs"
                  className="kumpanya-popover-up fixed z-[80] overflow-y-auto rounded-[11px] border p-2"
                  style={
                    {
                      left: `${cliPos.left}px`,
                      bottom: `${cliPos.bottom}px`,
                      width: `${cliPos.width}px`,
                      maxHeight: `${cliPos.maxHeight}px`,
                      backgroundColor: 'var(--in)',
                      borderColor: 'var(--l2)',
                      boxShadow: 'var(--shadow-popover)',
                    } as React.CSSProperties
                  }
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 px-1.5">
                    <span className="shrink-0 text-[12.5px] font-[550]" style={{ color: 'var(--ink)' }}>
                      Local coding CLIs
                    </span>
                    <RescanButton
                      variant="ghost"
                      scanning={Boolean(rescanning)}
                      onRescan={onRescanClis}
                    />
                  </div>
                  <div className="space-y-1">
                    {PROVIDER_ORDER.map((id) => {
                      const cli = clis.find((c) => c.id === id);
                      const installed = Boolean(cli?.installed);
                      return (
                        <div
                          key={id}
                          className="rounded-[7px] px-2 py-1.5"
                          style={{ backgroundColor: 'var(--pn)' }}
                        >
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="flex items-center gap-1.5 font-medium">
                              <ProviderIcon provider={id} size={13} decorative />
                              <span style={{ color: installed ? 'var(--ink)' : 'var(--fa)' }}>
                                {PROVIDER_LABELS[id]}
                              </span>
                            </span>
                            <span className="tabular-nums text-[11px]" style={{ color: 'var(--fa)' }}>
                              {installed ? (cli?.version ?? 'installed') : 'missing'}
                            </span>
                          </div>
                          {cli?.resolvedPath && (
                            <div
                              className="no-ligatures mt-0.5 truncate font-mono text-[10.5px]"
                              style={{ color: 'var(--fa)' }}
                            >
                              {cli.resolvedPath}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>,
              document.body,
            )}
        </div>
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.title ?? ''}
        description={pendingDelete?.description ?? ''}
        confirmLabel={pendingDelete?.confirmLabel ?? 'Delete'}
        danger
        busy={deleteBusy}
        onCancel={() => {
          if (!deleteBusy) setPendingDelete(null);
        }}
        onConfirm={async () => {
          if (!pendingDelete) return;
          setDeleteBusy(true);
          try {
            await pendingDelete.onConfirm();
          } finally {
            setDeleteBusy(false);
            setPendingDelete(null);
          }
        }}
      />
    </aside>
  );
}
