import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FileDiff,
  FolderOpen,
  MessagesSquare,
  Globe,
  RefreshCw,
  SquareTerminal,
} from 'lucide-react';
import {
  isOwnThemeId,
  DEFAULT_THEME_OPTIONS,
  NEW_CHAT_TITLE,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  splitPromptAttachments,
  type AgentEvent,
  type AppSettings,
  type UiPart,
  type Bot,
  type BranchInfo,
  type CliUsageSummary,
  type CommitSummary,
  type DaemonWsMessage,
  type DetectedCli,
  type DiffResult,
  type EffortLevel,
  type MergeStrategy,
  getOpenQuestion,
  guestAsBot,
  type Orchestration,
  type PermissionMode,
  type Project,
  type ProjectChecks,
  type ProjectRun,
  type ProviderId,
  type RunCommand,
  type RunRecord,
  type SkillInfo,
  type Task,
  type VerificationIssue,
  type VerificationRecord,
  FIRST_TESTS_PROMPT,
} from '@kumpanya/protocol';
import {
  DaemonClient,
  detectPlatform,
  getDaemonBootstrap,
  type ConnectionStatus,
} from './lib/client';
import { applyLook, getSide, getTheme, getThemeInfo, isPreviewing, readLastLook, readOwnPicture, saveLastLook, stepTheme, useShownLook, type AnyThemeId, type Look, type Side } from './lib/look';
import { setOwnThemes, useOwnThemes } from './lib/ownThemes';
import { hasTalk } from './lib/crew';
import { getTaskBucket } from './lib/taskGrouping';
import { useTestOffer } from './lib/testOffer';
import { useGithubLists, type LibraryTab } from './lib/library';
import { clearDraft, hasDraft, prependDraft, takeFromDraft, restoreDraft } from './lib/drafts';
import { matchShortcut, type ShortcutId } from './lib/shortcuts';
import { formatVerificationSummary } from './lib/verification';
import type { KumpanyaPlatform } from './env';
import { BrandMark } from './components/BrandMark';
import { Button } from './components/Button';
import { StartFrame } from './components/StartFrame';
import { TitleBar, type MainView } from './components/TitleBar';
import { ReviewMenu } from './components/ReviewMenu';
import { Sidebar } from './components/Sidebar';
import { Backdrop } from './components/Backdrop';
import { CrewTalk } from './components/CrewTalk';
import { TaskInspector } from './components/TaskInspector';
import { StreamView } from './components/StreamView';
import { DiffView, type JumpTarget } from './components/DiffView';
import { CommitReviewView } from './components/CommitReviewView';
import { PlanPage } from './components/PlanPage';
import { botsOfPlan } from './lib/planChat';
import { planOfJob, queueOf } from './lib/queue';
import type { QueueHandlers } from './components/QueuedMessages';
import { readPlanView, savePlanView, type PlanView } from './lib/planView';
import { useSideTabs, type ToolKind } from './lib/sideTabs';
import { readCommands, TerminalInsertProvider } from './lib/shellCommands';
import { getFileMentionToken } from './lib/mentions';
import {
  FileLinksProvider,
  toFileAddress,
  useFileIndex,
  useFileOpener,
  type FileSource,
  type FileTarget,
} from './lib/fileLinks';
import { ArtifactSection } from './components/ArtifactSection';
import { FilePanel } from './components/FilePanel';
import { TerminalPanel } from './components/TerminalPanel';
import { PanelActions, SidePanel, type PanelAction } from './components/SidePanel';
import { usePullRequest } from './lib/pullRequests';
import { isRunning, useDevServers } from './lib/devServers';
import { useStorageHint } from './lib/storage';
import { LibraryPage } from './components/LibraryPage';
import { ThemesPage } from './components/ThemesPage';
import { Tooltips } from './components/Tooltips';
import { RunSettingsDialog } from './components/RunSettingsDialog';
import type { RunButtonProps } from './components/RunButton';
import { useFlash } from './lib/useFlash';
import { middleRef } from './lib/middle';
import { usePresence } from './lib/usePresence';
import {
  ErrorStrip,
  NewsCards,
  type HeaderMessage,
  type NewsCard,
  type Notify,
} from './components/Messages';
import { BrowserPanel } from './components/BrowserPanel';
import { BotPage, type BotFormValues } from './components/BotPage';
import {
  getBotAvatarMood,
  pickRandomBotAvatar,
  pickUnusedBotName,
} from './components/BotAvatar';
import { CommandPalette } from './components/CommandPalette';
import { describeUndo, runsToUndo } from './lib/undo';
import { listCommands, withCommand, type ActionName, type ComposerMode } from './lib/commands';
import { showUsage } from './components/UsageButton';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { NewTaskEmptyState, NoProjectEmptyState } from './components/EmptyStates';
import { getSupportedEfforts } from './components/EffortSelector';

const DEFAULT_SETTINGS: AppSettings = {
  lightTheme: 'light',
  darkTheme: 'dark',
  themeOptions: DEFAULT_THEME_OPTIONS,
  defaultProvider: 'claude',
  cliOverrides: {},
  notifications: true,
  agentBrowser: true,
  botTalk: true,
  maxParallelJobs: 4,
  planApproval: 'big',
  reviewJobs: true,
  autoTitles: true,
  aiCommands: true,
  hiddenParts: [],
};

function deriveTaskTitle(prompt: string): string {
  const firstLine = prompt.split(/\r?\n/)[0]?.trim() ?? 'New task';
  if (firstLine.length <= 64) return firstLine;
  return `${firstLine.slice(0, 61).trimEnd()}…`;
}

function upsertById<T extends { id: string }>(list: T[], item: T, prepend = false): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) {
    return prepend ? [item, ...list] : [...list, item];
  }
  const next = list.slice();
  next[idx] = item;
  return next;
}

function toBotForm(bot: Bot): BotFormValues {
  return {
    name: bot.name,
    role: bot.role,
    instructions: bot.instructions,
    provider: bot.provider,
    model: bot.model ?? null,
    effort: bot.effort ?? null,
    permissionMode: bot.permissionMode,
    projectId: bot.projectId,
    avatar: bot.avatar,
    schedule: bot.schedule ?? null,
  };
}

function formatIssueNote(issue: VerificationIssue): string {
  const loc = issue.file ? `${issue.file}${issue.line ? `:${issue.line}` : ''}` : '';
  const header = `[${issue.severity}] ${issue.title}${loc ? ` (${loc})` : ''}`;
  const fix = issue.suggestedFix ? `\nSuggested fix: ${issue.suggestedFix}` : '';
  return `${header}\n${issue.detail}${fix}`;
}

export function App() {
  const [platform, setPlatform] = useState<KumpanyaPlatform>(() => detectPlatform());
  const [client, setClient] = useState<DaemonClient | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<ConnectionStatus>('connecting');

  const [settings, setSettings] = useState<AppSettings>(() => {
    const { lightTheme, darkTheme, ...themeOptions } = readLastLook();
    return { ...DEFAULT_SETTINGS, lightTheme, darkTheme, themeOptions };
  });
  const [clis, setClis] = useState<DetectedCli[]>([]);
  const [rescanning, setRescanning] = useState(false);
  const [cliUsage, setCliUsage] = useState<CliUsageSummary[]>([]);
  const [usageLoading, setUsageLoading] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [bots, setBots] = useState<Bot[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [orchestrations, setOrchestrations] = useState<Orchestration[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [activeOrchestrationId, setActiveOrchestrationId] = useState<string | null>(null);
  const [planView, setPlanView] = useState<PlanView>(readPlanView);
  const [roomSlot, setRoomSlot] = useState<HTMLElement | null>(null);
  const [orchPlanningBusy, setOrchPlanningBusy] = useState(false);
  const [orchExecutingBusy, setOrchExecutingBusy] = useState(false);

  const [commits, setCommits] = useState<CommitSummary[]>([]);
  const [recentCommits, setRecentCommits] = useState<CommitSummary[]>([]);
  const [commitsLoading, setCommitsLoading] = useState(false);
  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(null);
  const [commitDiff, setCommitDiff] = useState<DiffResult | null>(null);
  const [commitDiffLoading, setCommitDiffLoading] = useState(false);
  const [commitReviewRunning, setCommitReviewRunning] = useState(false);
  const [commitReviewerProvider, setCommitReviewerProvider] = useState<ProviderId>('codex');
  const [commitVerification, setCommitVerification] = useState<VerificationRecord | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);

  const [activeBotId, setActiveBotId] = useState<string | 'new' | null>(null);
  const [botDraft, setBotDraft] = useState<BotFormValues | null>(null);
  const [botSaved, flashBotSaved] = useFlash();
  const [botSaving, setBotSaving] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);
  const [recentlyFinishedTaskIds, setRecentlyFinishedTaskIds] = useState<Set<string>>(() => new Set());

  const [runsByTask, setRunsByTask] = useState<Record<string, RunRecord[]>>({});
  const [eventsByRun, setEventsByRun] = useState<Record<string, AgentEvent[]>>({});
  const [diffByTask, setDiffByTask] = useState<Record<string, DiffResult | null>>({});
  const [branchInfoByTask, setBranchInfoByTask] = useState<Record<string, BranchInfo>>({});
  const [pendingPush, setPendingPush] = useState<{ taskId: string; title: string } | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [verificationsByTask, setVerificationsByTask] = useState<
    Record<string, VerificationRecord[]>
  >({});
  const [verifyRunningByTask, setVerifyRunningByTask] = useState<Record<string, boolean>>({});

  const [activeView, setActiveView] = useState<MainView>('stream');
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('pulls');
  const openLibrary = useCallback((tab: LibraryTab) => {
    setLibraryTab(tab);
    setActiveView('library');
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // The shortcut switches at once. Only the buttons slide the sidebar.
  const [sidebarByKey, setSidebarByKey] = useState(false);
  const toggleSidebar = () => {
    setSidebarByKey(false);
    setSidebarOpen((v) => !v);
  };
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  // The same for the right panel, which many shortcuts open and close.
  const [panelByKey, setPanelByKey] = useState(false);
  useEffect(() => {
    const onPointerDown = () => setPanelByKey(false);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, []);
  const sideTabs = useSideTabs();
  const { showAgentTab, closeTerminals, show: showTool } = sideTabs;
  const getSideTabsRef = useRef(sideTabs.get);
  getSideTabsRef.current = sideTabs.get;
  const showDevPage = useCallback(
    async (taskId: string, url: string) => {
      // An empty page would take the keyboard from the message box.
      await window.kumpanyaHost?.browser.navigate(taskId, url);
      showTool(taskId, 'browser');
    },
    [showTool],
  );
  const devServers = useDevServers(showDevPage);
  const [terminalInsert, setTerminalInsert] = useState<{ taskId: string; command: string } | null>(null);
  const [preparingRun, setPreparingRun] = useState<string | null>(null);
  /** The task whose run settings are open. */
  const [runSettingsFor, setRunSettingsFor] = useState<string | null>(null);
  /** The same dialog, opened because the start failed. */
  const [fixesRun, setFixesRun] = useState(false);
  /** Chats and bots open their side panel one by one, since most never need it. */
  const [chatPanelOpen, setChatPanelOpen] = useState<Record<string, boolean>>({});
  const [isWideForSplit, setIsWideForSplit] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1180 : true,
  );
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onResize = () => setIsWideForSplit(window.innerWidth >= 1180);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // A large interface size can leave less room than the smallest window has at 100%.
  // The sidebar steps aside then, and comes back only if it was closed here.
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 959px)');
    let closedHere = false;
    const makeRoom = () => {
      setSidebarByKey(true);
      setSidebarOpen((shown) => {
        if (!narrow.matches) return shown || closedHere;
        closedHere = shown;
        return false;
      });
    };
    if (narrow.matches) makeRoom();
    narrow.addEventListener('change', makeRoom);
    return () => narrow.removeEventListener('change', makeRoom);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const storageHint = useStorageHint(client);
  const openSettings = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const [newTaskProvider, setNewTaskProvider] = useState<ProviderId>('claude');
  const [newTaskModel, setNewTaskModel] = useState<string | null>(null);
  const [newTaskEffort, setNewTaskEffort] = useState<EffortLevel | null>(null);
  const [newTaskPermission, setNewTaskPermission] = useState<PermissionMode>('auto');
  const [newTaskUseWorktree, setNewTaskUseWorktree] = useState(false);
  /** The next message goes to a planner for several bots. */
  const [newTaskMode, setNewTaskMode] = useState<ComposerMode | null>(null);
  const [taskComposerProvider, setTaskComposerProvider] = useState<ProviderId>('claude');
  const [taskComposerModel, setTaskComposerModel] = useState<string | null>(null);
  const [taskComposerEffort, setTaskComposerEffort] = useState<EffortLevel | null>(null);
  const [taskComposerPermission, setTaskComposerPermission] = useState<PermissionMode>('auto');
  const [queuedNotesByTask, setQueuedNotesByTask] = useState<Record<string, string>>({});
  const [jumpTarget, setJumpTarget] = useState<JumpTarget | null>(null);

  const [projectBusy, setProjectBusy] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [creatingTask, setCreatingTask] = useState(false);
  const [headerMessage, setHeaderMessage] = useState<(HeaderMessage & { place: string }) | null>(null);
  const [errorsByPlace, setErrorsByPlace] = useState<Record<string, string>>({});
  const [newsCards, setNewsCards] = useState<NewsCard[]>([]);

  const messageIdRef = useRef(0);
  const jumpNonceRef = useRef(0);
  const happyTimersRef = useRef<Map<string, number>>(new Map());
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const activeTaskIdRef = useRef<string | null>(null);
  activeTaskIdRef.current = activeTaskId;
  /** The task on screen. Other pages keep the last task selected without showing it. */
  const openTaskId = activeView === 'stream' || activeView === 'diff' ? activeTaskId : null;
  /** What messages belong to: the open task, or the open page of a project. */
  const place = openTaskId ?? `${activeView}:${activeProjectId}`;
  const placeRef = useRef(place);
  placeRef.current = place;
  const botsRef = useRef<Bot[]>([]);
  botsRef.current = bots;
  const orchestrationsRef = useRef<Orchestration[]>([]);
  orchestrationsRef.current = orchestrations;
  const openPlanIdRef = useRef<string | null>(null);
  openPlanIdRef.current = activeView === 'orchestrate' ? activeOrchestrationId : null;
  const notificationsRef = useRef(true);
  notificationsRef.current = settings.notifications;
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;

  useEffect(() => {
    const timers = happyTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const getTaskName = useCallback((taskId: string) => {
    const task = tasksRef.current.find((t) => t.id === taskId);
    return task?.botId ? botsRef.current.find((b) => b.id === task.botId)?.name : task?.title;
  }, []);

  const showNews = useCallback((card: Omit<NewsCard, 'id'>) => {
    messageIdRef.current += 1;
    const id = messageIdRef.current;
    const key = JSON.stringify(card.target);
    // Newer news about the same thing replaces the old.
    setNewsCards((prev) => [
      ...prev.filter((c) => JSON.stringify(c.target) !== key).slice(-2),
      { ...card, id },
    ]);
  }, []);
  const removeNews = useCallback((id: number) => {
    setNewsCards((prev) => prev.filter((c) => c.id !== id));
  }, []);
  const openPlanId = openPlanIdRef.current;
  // What is on screen needs no card any more.
  useEffect(() => {
    setNewsCards((prev) => {
      const rest = prev.filter(
        ({ target }) =>
          !('taskId' in target && target.taskId === openTaskId) &&
          !('planId' in target && target.planId === openPlanId),
      );
      return rest.length === prev.length ? prev : rest;
    });
  }, [openTaskId, openPlanId]);

  const notify = useCallback<Notify>(
    (message, tone = 'success', taskId) => {
      const target = taskId ?? placeRef.current;
      if (tone === 'error') setErrorsByPlace((prev) => ({ ...prev, [target]: message }));
      if (taskId && taskId !== placeRef.current) {
        const title = getTaskName(taskId);
        if (title) showNews({ title, body: message, tone, target: { taskId } });
      } else if (tone !== 'error') {
        messageIdRef.current += 1;
        setHeaderMessage({ id: messageIdRef.current, message, tone, place: target });
      }
    },
    [getTaskName, showNews],
  );
  const clearHeaderMessage = useCallback(() => setHeaderMessage(null), []);
  const clearError = useCallback((target: string) => {
    setErrorsByPlace((prev) => {
      if (!(target in prev)) return prev;
      const next = { ...prev };
      delete next[target];
      return next;
    });
  }, []);

  // Opening a task answers its news.
  useEffect(() => {
    if (!openTaskId) return;
    setNewsCards((prev) =>
      prev.some((c) => 'taskId' in c.target && c.target.taskId === openTaskId)
        ? prev.filter((c) => !('taskId' in c.target && c.target.taskId === openTaskId))
        : prev,
    );
  }, [openTaskId]);

  // Apply theme to document root & native window chrome
  const ownThemes = useOwnThemes();
  // Drawn again when the computer or the clock changes between light and dark.
  useShownLook();
  const look: Look = { lightTheme: settings.lightTheme, darkTheme: settings.darkTheme, ...settings.themeOptions };
  const side = getSide(look);
  const currentTheme = getTheme(look, side);
  const themeMode = getThemeInfo(currentTheme, side).mode;
  // The side the page with the themes fills. Without a choice the one on the window.
  const [themesSide, setThemesSide] = useState<Side | null>(null);
  useLayoutEffect(() => {
    applyLook(look, readOwnPicture());
    saveLastLook(look);
    // Closing the settings without saving also brings the saved look back.
  }, [settings.lightTheme, settings.darkTheme, settings.themeOptions, ownThemes, settingsOpen]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const projectTasks = useMemo(
    () =>
      activeProjectId
        ? tasks.filter(
            (t) => t.projectId === activeProjectId && t.kind === 'workspace' && !t.archived,
          )
        : [],
    [tasks, activeProjectId]
  );

  const openTasks = useMemo(() => {
    const rank = (t: Task) => ['needs_you', 'ready', 'answered'].indexOf(getTaskBucket(t));
    return projectTasks
      .filter((t) => rank(t) !== -1)
      .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
  }, [projectTasks]);

  const chatTasks = useMemo(
    () => tasks.filter((t) => t.kind === 'chat'),
    [tasks]
  );

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeTaskId) ?? null,
    [tasks, activeTaskId]
  );

  const activeBot = useMemo(
    () => (activeTask?.botId ? bots.find((b) => b.id === activeTask.botId) ?? null : null),
    [activeTask, bots]
  );

  const activeRuns = useMemo(
    () => (activeTaskId ? runsByTask[activeTaskId] ?? [] : []),
    [runsByTask, activeTaskId]
  );
  // Guests of a plan are not in the crew, but their tasks show who worked.
  const activeGuests = useMemo(() => {
    const orch = orchestrations.find((o) => o.subtasks.some((s) => s.taskId === activeTaskId));
    const job = orch?.subtasks.find((s) => s.taskId === activeTaskId);
    const guest = orch?.guests.find((g) => g.id === job?.botId);
    return guest && job ? [guestAsBot(guest, job)] : [];
  }, [orchestrations, activeTaskId]);
  // What a bot does for a teammate is in the crew talk, not in the main conversation.
  const mainRuns = useMemo(() => activeRuns.filter((r) => r.kind !== 'ask'), [activeRuns]);

  const activeVerifications = useMemo(
    () => (activeTaskId ? verificationsByTask[activeTaskId] ?? [] : []),
    [verificationsByTask, activeTaskId]
  );

  const latestVerification = activeVerifications.length > 0
    ? activeVerifications[activeVerifications.length - 1] ?? null
    : null;

  useEffect(() => {
    if (activeTask) {
      setTaskComposerProvider(activeTask.provider);
      setTaskComposerModel(activeTask.model ?? null);
      setTaskComposerEffort(activeTask.effort ?? null);
      setTaskComposerPermission(activeTask.permissionMode);
    }
  }, [activeTask?.id, activeTask?.provider, activeTask?.model, activeTask?.effort, activeTask?.permissionMode]);

  // The jobs of a plan are listed in the plan, and its result only once nobody works on it.
  const listedTasks = useMemo(() => {
    const hidden = new Set<string | undefined>();
    for (const orch of orchestrations) {
      if (!orch.resultTaskId) continue;
      for (const job of orch.subtasks) hidden.add(job.taskId);
      if (orch.status === 'running') hidden.add(orch.resultTaskId);
    }
    return tasks.filter((t) => !hidden.has(t.id));
  }, [tasks, orchestrations]);

  // Update window attention badge for waiting/error tasks
  useEffect(() => {
    const count = listedTasks.filter(
      (t) => !t.archived && (t.status === 'waiting' || t.status === 'error'),
    ).length;
    void window.kumpanyaHost?.setAttention(count);
  }, [listedTasks]);

  const loadDiff = useCallback(
    async (c: DaemonClient, taskId: string, silent = false) => {
      if (!silent) {
        setDiffLoading(true);
        setDiffError(null);
      }
      try {
        const result = await c.rpc('task.diff', { taskId });
        setDiffByTask((prev) => ({ ...prev, [taskId]: result }));
        setDiffError(null);
        const branchInfo = await c.rpc('task.branchInfo', { taskId });
        setBranchInfoByTask((prev) => ({ ...prev, [taskId]: branchInfo }));
      } catch (err) {
        if (!silent) {
          setDiffError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!silent) {
          setDiffLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (activeTask && activeTask.kind === 'workspace' && client) {
      void loadDiff(client, activeTask.id, true);
    }
  }, [activeTask?.id, activeTask?.kind, client, loadDiff]);

  const loadTaskDetails = useCallback(
    async (c: DaemonClient, taskId: string) => {
      try {
        const [runs, verifications] = await Promise.all([
          c.rpc('run.list', { taskId }),
          c.rpc('verification.list', { taskId }),
        ]);
        // Messages that arrived while this was loading are newer than what was asked for.
        setRunsByTask((prev) => {
          const live = (prev[taskId] ?? []).filter(
            (r) => r.status !== 'running' || !runs.some((other) => other.id === r.id),
          );
          return { ...prev, [taskId]: live.reduce((list, run) => upsertById(list, run), runs) };
        });
        setVerificationsByTask((prev) => ({ ...prev, [taskId]: verifications }));

        const eventPairs = await Promise.all(
          runs.map(async (run) => {
            try {
              const evs = await c.rpc('run.events', { runId: run.id });
              return [run.id, evs] as const;
            } catch {
              return [run.id, [] as AgentEvent[]] as const;
            }
          })
        );
        setEventsByRun((prev) => {
          const next = { ...prev };
          for (const [runId, evs] of eventPairs) {
            if ((next[runId]?.length ?? 0) <= evs.length) next[runId] = evs;
          }
          return next;
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to load task history', 'error', taskId);
      }
    },
    [notify]
  );

  // The chat of a plan is made of what its bots did in all of its jobs.
  const openPlanTasks = useMemo(() => {
    const plan =
      activeView === 'orchestrate' && orchestrations.find((o) => o.id === activeOrchestrationId);
    return plan ? plan.subtasks.flatMap((s) => s.taskId ?? []).join(' ') : '';
  }, [activeView, orchestrations, activeOrchestrationId]);
  const loadedPlanTasksRef = useRef(new Set<string>());
  useEffect(() => {
    if (!client || !openPlanTasks) return;
    for (const taskId of openPlanTasks.split(' ')) {
      if (loadedPlanTasksRef.current.has(taskId)) continue;
      loadedPlanTasksRef.current.add(taskId);
      void loadTaskDetails(client, taskId);
    }
  }, [client, openPlanTasks, loadTaskDetails]);

  const refreshTasks = useCallback(async (c: DaemonClient) => {
    try {
      const allTasks = await c.rpc('task.list', {});
      setTasks(allTasks);
      return allTasks;
    } catch {
      return [];
    }
  }, []);

  const loadSkills = useCallback(
    async (c: DaemonClient, projectId: string | null, taskId: string | null) => {
      try {
        const list = await c.rpc('skill.list', { projectId, taskId });
        setSkills(list);
      } catch {
        // Keep previous skills list if discovery fails.
      }
    },
    [],
  );

  const loadCliUsage = useCallback(async (c: DaemonClient, refresh = false) => {
    setUsageLoading(true);
    try {
      const result = await c.rpc('cli.usage', { refresh });
      setCliUsage(result);
    } catch {
      // Usage panel is best-effort; never interrupt workflow.
    } finally {
      setUsageLoading(false);
    }
  }, []);

  const connectAndHydrate = useCallback(async () => {
    setBooting(true);
    setBootError(null);
    let nextClient: DaemonClient | null = null;
    try {
      const bootstrap = await getDaemonBootstrap();
      setPlatform(bootstrap.platform);
      nextClient = new DaemonClient(bootstrap);

      const [
        loadedSettings,
        loadedClis,
        loadedProjects,
        loadedTasks,
        loadedBots,
        loadedOrchestrations,
        loadedThemes,
      ] = await Promise.all([
        nextClient.rpc('settings.get', {}),
        nextClient.rpc('cli.detect', {}),
        nextClient.rpc('project.list', {}),
        nextClient.rpc('task.list', {}),
        nextClient.rpc('bot.list', {}),
        nextClient.rpc('orchestration.list', {}),
        nextClient.rpc('theme.list', {}),
      ]);

      setOwnThemes(loadedThemes);
      setSettings(loadedSettings);
      setNewTaskProvider(loadedSettings.defaultProvider);
      setClis(loadedClis);
      setProjects(loadedProjects);
      setTasks(loadedTasks);
      setBots(loadedBots);
      setOrchestrations(loadedOrchestrations);

      const defaultInstalled = loadedClis.some(
        (c) => c.id === loadedSettings.defaultProvider && c.installed
      );
      if (!defaultInstalled) {
        const firstInstalled = PROVIDER_ORDER.find((id) =>
          loadedClis.some((c) => c.id === id && c.installed)
        );
        if (firstInstalled) {
          setNewTaskProvider(firstInstalled);
        }
      }

      const reviewerPick =
        PROVIDER_ORDER.find(
          (id) => id !== loadedSettings.defaultProvider && loadedClis.some((c) => c.id === id && c.installed)
        ) ??
        PROVIDER_ORDER.find((id) => loadedClis.some((c) => c.id === id && c.installed));
      if (reviewerPick) {
        setCommitReviewerProvider(reviewerPick);
      }

      if (loadedProjects.length > 0) {
        const sorted = [...loadedProjects].sort((a, b) =>
          b.lastOpenedAt.localeCompare(a.lastOpenedAt)
        );
        const initialProject = sorted[0]!;
        setActiveProjectId(initialProject.id);
        const firstActiveTask = loadedTasks.find(
          (t) =>
            t.projectId === initialProject.id &&
            t.kind === 'workspace' &&
            !t.archived &&
            t.status !== 'settled'
        );
        if (firstActiveTask) {
          setActiveTaskId(firstActiveTask.id);
          void loadTaskDetails(nextClient, firstActiveTask.id);
        }
      }

      const waitingBotTasks = loadedTasks.filter(
        (t) => t.kind === 'bot' && t.status === 'waiting',
      );
      if (waitingBotTasks.length > 0 && nextClient) {
        const botClient = nextClient;
        const botRuns = await Promise.all(
          waitingBotTasks.map(async (bt) => {
            try {
              return [bt.id, await botClient.rpc('run.list', { taskId: bt.id })] as const;
            } catch {
              return [bt.id, [] as RunRecord[]] as const;
            }
          }),
        );
        setRunsByTask((prev) => {
          const next = { ...prev };
          for (const [taskId, list] of botRuns) {
            next[taskId] = list;
          }
          return next;
        });
      }

      setClient(nextClient);
      nextClient.connect();
      void loadCliUsage(nextClient, false);
    } catch (err) {
      nextClient?.disconnect();
      setBootError(err instanceof Error ? err.message : String(err));
    } finally {
      setBooting(false);
    }
  }, [loadTaskDetails, loadCliUsage]);

  useEffect(() => {
    if (!client) return;
    void loadSkills(client, activeProjectId, activeTaskId);
  }, [client, activeProjectId, activeTaskId, loadSkills]);

  useEffect(() => {
    void connectAndHydrate();
  }, [connectAndHydrate]);

  const notifyDesktop = useCallback((taskId: string, body: string) => {
    if (!notificationsRef.current) return;
    const title = getTaskName(taskId);
    if (title) void window.kumpanyaHost?.notify({ title, body, taskId });
  }, [getTaskName]);

  // WebSocket subscriptions
  useEffect(() => {
    if (!client) return;

    const unsubConn = client.onConnectionStatus((status) => {
      setWsStatus(status);
    });

    const unsubMsg = client.onMessage((msg: DaemonWsMessage) => {
      switch (msg.type) {
        case 'agent.event': {
          const ev = msg.event;
          setEventsByRun((prev) => {
            const existing = prev[ev.runId] ?? [];
            if (existing.some((e) => e.seq === ev.seq)) return prev;
            return { ...prev, [ev.runId]: [...existing, ev] };
          });
          break;
        }
        case 'task.updated': {
          const { goal } = msg.task;
          const goalBefore = tasksRef.current.find((t) => t.id === msg.task.id)?.goal?.state;
          if (goalBefore === 'checking' && (goal?.state === 'met' || goal?.state === 'held')) {
            const body = `${goal.state === 'met' ? 'Goal reached' : 'Goal on hold'}. ${goal.reason ?? ''}`.trim();
            notifyDesktop(msg.task.id, body);
            if (placeRef.current !== msg.task.id) {
              showNews({
                title: msg.task.title,
                body,
                tone: goal.state === 'met' ? 'success' : 'info',
                target: { taskId: msg.task.id },
              });
            }
          }
          setTasks((prev) => upsertById(prev, msg.task, true));
          break;
        }
        case 'task.deleted': {
          const deletedId = msg.taskId;
          void window.kumpanyaHost?.browser.command(deletedId, 'closeTask');
          void window.kumpanyaHost?.terminal.closeTask(deletedId);
          setTasks((prev) => prev.filter((t) => t.id !== deletedId));
          setNewsCards((prev) =>
            prev.filter((c) => !('taskId' in c.target && c.target.taskId === deletedId)),
          );
          clearError(deletedId);
          setDiffByTask((prev) => {
            const next = { ...prev };
            delete next[deletedId];
            return next;
          });
          setRunsByTask((prev) => {
            const next = { ...prev };
            delete next[deletedId];
            return next;
          });
          if (activeTaskIdRef.current === deletedId) {
            setActiveTaskId(null);
            setActiveView('stream');
          }
          break;
        }
        case 'run.updated': {
          const run = msg.run;
          if (run.status !== 'running') {
            void loadCliUsage(client, true);
          }
          if (!run.taskId) break;
          const runTaskId = run.taskId;
          if (run.kind === 'author') {
            const existingTimer = happyTimersRef.current.get(runTaskId);
            if (existingTimer !== undefined) {
              window.clearTimeout(existingTimer);
              happyTimersRef.current.delete(runTaskId);
            }
            if (run.status === 'running') {
              setRecentlyFinishedTaskIds((prev) => {
                if (!prev.has(runTaskId)) return prev;
                const next = new Set(prev);
                next.delete(runTaskId);
                return next;
              });
            } else if (run.status === 'success') {
              setRecentlyFinishedTaskIds((prev) => {
                const next = new Set(prev);
                next.add(runTaskId);
                return next;
              });
              const timer = window.setTimeout(() => {
                happyTimersRef.current.delete(runTaskId);
                setRecentlyFinishedTaskIds((prev) => {
                  if (!prev.has(runTaskId)) return prev;
                  const next = new Set(prev);
                  next.delete(runTaskId);
                  return next;
                });
              }, 60_000);
              happyTimersRef.current.set(runTaskId, timer);
            }
          }
          setRunsByTask((prev) => {
            const list = prev[runTaskId] ?? [];
            return { ...prev, [runTaskId]: upsertById(list, run) };
          });
          if (run.kind === 'ask' && run.status === 'running') {
            showAgentTab(runTaskId, 'talk');
            setChatPanelOpen((prev) => (runTaskId in prev ? prev : { ...prev, [runTaskId]: true }));
          }
          if (run.kind === 'verify' && run.status !== 'running') {
            setVerifyRunningByTask((prev) => ({ ...prev, [runTaskId]: false }));
          }
          if (run.kind === 'author' && run.status !== 'running') {
            // The plan has its own news when all of its jobs are through.
            const isPlanJob = orchestrationsRef.current.some(
              (o) =>
                (o.status === 'running' || o.id === openPlanIdRef.current) &&
                o.subtasks.some((s) => s.taskId === runTaskId),
            );
            // The next waiting message or round of a goal starts, so the task is not finished yet.
            const owner = tasksRef.current.find((t) => t.id === runTaskId);
            const goesOn =
              run.status === 'success' &&
              (owner?.queue?.length || owner?.goal?.state === 'active' || owner?.goal?.state === 'checking');
            if (!isPlanJob && !goesOn && (run.status === 'success' || run.status === 'error')) {
              const body =
                run.status === 'success' ? 'Finished and ready for you' : 'The run failed';
              notifyDesktop(runTaskId, body);
              const title = getTaskName(runTaskId);
              if (title && placeRef.current !== runTaskId) {
                showNews({
                  title,
                  body,
                  tone: run.status === 'success' ? 'success' : 'error',
                  target: { taskId: runTaskId },
                });
              }
            }
            if (activeTaskIdRef.current === runTaskId) {
              const t = tasksRef.current.find((x) => x.id === runTaskId);
              if (t && t.kind === 'workspace' && t.projectId) {
                void loadDiff(client, runTaskId, true);
              }
            }
          }
          break;
        }
        case 'verify.completed': {
          const v = msg.verification;
          if (v.commitHash) {
            setCommitVerification(v);
            setCommitReviewRunning(false);
            if (v.projectId && placeRef.current !== `commits:${v.projectId}`) {
              showNews({
                title: v.commitSubject ?? `Commit ${v.commitHash.slice(0, 7)}`,
                body: `Reviewed by ${PROVIDER_SHORT_LABELS[v.verifierProvider]} · ${formatVerificationSummary(v)}`,
                tone: v.verdict === 'pass' ? 'success' : 'info',
                target: { projectId: v.projectId, commitHash: v.commitHash },
              });
            }
            break;
          }
          if (!v.taskId) break;
          const vTaskId = v.taskId;
          setVerificationsByTask((prev) => {
            const list = prev[vTaskId] ?? [];
            return { ...prev, [vTaskId]: upsertById(list, v) };
          });
          setVerifyRunningByTask((prev) => ({ ...prev, [vTaskId]: false }));
          // The chat of a plan shows the reviews of its jobs.
          if (planOfJob(orchestrationsRef.current, vTaskId)?.job.checks) break;
          notifyDesktop(vTaskId, `Review finished: ${formatVerificationSummary(v)}`);
          if (activeTaskIdRef.current === vTaskId) {
            setRightPanelOpen(true);
          }
          notify(
            `Reviewed by ${PROVIDER_SHORT_LABELS[v.verifierProvider]} · ${formatVerificationSummary(v)}`,
            v.verdict === 'pass' ? 'success' : 'info',
            vTaskId,
          );
          break;
        }
        case 'bot.updated': {
          setBots((prev) => upsertById(prev, msg.bot));
          break;
        }
        case 'bot.deleted': {
          setBots((prev) => {
            const target = prev.find((b) => b.id === msg.botId);
            if (target && activeTaskIdRef.current === target.taskId) {
              setActiveTaskId(null);
            }
            return prev.filter((b) => b.id !== msg.botId);
          });
          setTasks((prev) => prev.filter((t) => t.botId !== msg.botId));
          break;
        }
        case 'project.updated': {
          setProjects((prev) => upsertById(prev, msg.project));
          break;
        }
        case 'orchestration.updated': {
          const plan = msg.orchestration;
          const before = orchestrationsRef.current.find((o) => o.id === plan.id);
          setOrchestrations((prev) => upsertById(prev, plan, true));
          const asked = plan.subtasks.find((job) => {
            const question = getOpenQuestion(job);
            const known = before?.subtasks.find((s) => s.id === job.id)?.questions;
            return question && before && !known?.some((q) => q.id === question.id);
          });
          if (asked && plan.resultTaskId) {
            const bot = botsOfPlan(plan, botsRef.current).find((b) => b.id === asked.botId);
            const question = getOpenQuestion(asked)!;
            const body = question.accept
              ? `${asked.title} needs a decision from you`
              : `${bot?.name ?? 'A bot'} asks: ${question.text}`;
            notifyDesktop(plan.resultTaskId, body);
            if (openPlanIdRef.current !== plan.id) {
              showNews({ title: plan.title, body, tone: 'info', target: { planId: plan.id } });
            }
          }
          const { quotaHold } = plan;
          if (quotaHold && before && before.quotaHold?.id !== quotaHold.id && plan.resultTaskId) {
            const body = `${PROVIDER_SHORT_LABELS[quotaHold.provider]} has ${quotaHold.left}% left. New jobs wait for you.`;
            notifyDesktop(plan.resultTaskId, body);
            if (openPlanIdRef.current !== plan.id) {
              showNews({ title: plan.title, body, tone: 'info', target: { planId: plan.id } });
            }
          }
          const ended = plan.status === 'completed' || plan.status === 'failed';
          if (before?.status === 'running' && ended && plan.resultTaskId) {
            const ok = plan.status === 'completed';
            const body = ok ? 'All jobs are done and ready for you' : 'The plan needs your help';
            notifyDesktop(plan.resultTaskId, body);
            if (openPlanIdRef.current !== plan.id) {
              showNews({
                title: plan.title,
                body,
                tone: ok ? 'success' : 'error',
                target: { planId: plan.id },
              });
            }
          }
          break;
        }
        case 'orchestration.deleted': {
          setOrchestrations((prev) => prev.filter((o) => o.id !== msg.orchestrationId));
          setActiveOrchestrationId((curr) =>
            curr === msg.orchestrationId ? null : curr,
          );
          break;
        }
        case 'cli.detected': {
          setClis(msg.clis);
          break;
        }
      }
    });

    return () => {
      unsubConn();
      unsubMsg();
      client.disconnect();
    };
  }, [client, loadDiff, notify, notifyDesktop, showNews, getTaskName, clearError]);

  const handleSelectProject = useCallback(
    (projectId: string) => {
      setActiveProjectId(projectId);
      setActiveView('stream');
      setCommits([]);
      setSelectedCommitHash(null);
      setCommitDiff(null);
      setCommitVerification(null);
      const nextTask = tasks.find(
        (t) =>
          t.projectId === projectId &&
          t.kind === 'workspace' &&
          !t.archived &&
          t.status !== 'settled'
      );
      if (nextTask && client) {
        setActiveTaskId(nextTask.id);
        void loadTaskDetails(client, nextTask.id);
      } else {
        setActiveTaskId(null);
      }
    },
    [tasks, client, loadTaskDetails]
  );

  const handleSelectTask = useCallback(
    (taskId: string) => {
      const target = tasks.find((t) => t.id === taskId);
      if (target && target.kind === 'workspace' && target.projectId && target.projectId !== activeProjectId) {
        setActiveProjectId(target.projectId);
      }
      setActiveTaskId(taskId);
      if (target && target.kind !== 'workspace') {
        setActiveView('stream');
      } else if (activeView === 'commits' || activeView === 'orchestrate' || activeView === 'bot' || activeView === 'library' || activeView === 'themes') {
        setActiveView('stream');
      }
      if (client) {
        void loadTaskDetails(client, taskId);
        if (activeView === 'diff' && target?.kind === 'workspace') {
          void loadDiff(client, taskId);
        }
      }
    },
    [tasks, activeProjectId, client, loadTaskDetails, loadDiff, activeView]
  );

  useEffect(() => window.kumpanyaHost?.onOpenTask(handleSelectTask), [handleSelectTask]);

  useEffect(
    () =>
      window.kumpanyaHost?.browser.onUsed((taskId) => {
        showAgentTab(taskId, 'browser');
        setChatPanelOpen((prev) => (taskId in prev ? prev : { ...prev, [taskId]: true }));
      }),
    [showAgentTab],
  );

  const handleOpenProjectPath = useCallback(
    async (repoPath: string) => {
      if (!client) return;
      setProjectBusy(true);
      setProjectError(null);
      try {
        const project = await client.rpc('project.add', { path: repoPath });
        setProjects((prev) => upsertById(prev, project, true));
        setActiveProjectId(project.id);
        const allTasks = await refreshTasks(client);
        const existing = allTasks.find(
          (t) => t.projectId === project.id && !t.archived && t.status !== 'settled'
        );
        setActiveTaskId(existing?.id ?? null);
        if (existing) {
          void loadTaskDetails(client, existing.id);
        }
        setActiveView('stream');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setProjectError(msg);
        // The start page shows the error under its own field.
        if (activeProjectId || activeTaskIdRef.current) notify(msg, 'error');
      } finally {
        setProjectBusy(false);
      }
    },
    [client, activeProjectId, refreshTasks, loadTaskDetails, notify]
  );

  const handlePickDirectory = useCallback(async () => {
    if (!window.kumpanyaHost?.pickDirectory) return;
    const picked = await window.kumpanyaHost.pickDirectory();
    if (picked) {
      await handleOpenProjectPath(picked);
    }
  }, [handleOpenProjectPath]);

  const handleNewTask = useCallback(() => {
    setActiveTaskId(null);
    setActiveView('stream');
  }, []);

  const handleStartNewTask = useCallback(
    async (prompt: string, files: readonly string[], command?: RunCommand) => {
      if (!client || !activeProject) return;
      setCreatingTask(true);
      clearError(placeRef.current);
      let createdTaskId: string | null = null;
      try {
        const task = await client.rpc('task.create', {
          projectId: activeProject.id,
          kind: 'workspace',
          permissionMode: newTaskPermission,
          title: deriveTaskTitle(prompt),
          provider: newTaskProvider,
          model: newTaskModel ?? undefined,
          effort: newTaskEffort ?? undefined,
          useWorktree: newTaskUseWorktree,
          baseBranch: activeProject.baseBranch,
        });
        createdTaskId = task.id;
        clearDraft(`new:${activeProject.id}`);
        setNewTaskMode(null);
        // A worktree is chosen for one task, the next one starts in the project again.
        setNewTaskUseWorktree(false);
        setTasks((prev) => upsertById(prev, task, true));
        setActiveTaskId(task.id);
        setActiveView('stream');
        setTaskComposerProvider(task.provider);
        setTaskComposerModel(task.model ?? null);
        setTaskComposerEffort(task.effort ?? null);
        setTaskComposerPermission(task.permissionMode);

        const run = await client.rpc('task.run', {
          taskId: task.id,
          prompt,
          provider: newTaskProvider,
          model: newTaskModel ?? undefined,
          effort: newTaskEffort ?? undefined,
          permissionMode: newTaskPermission,
          attachments: [...files],
          command,
        });
        setRunsByTask((prev) => ({
          ...prev,
          [task.id]: upsertById(prev[task.id] ?? [], run),
        }));
      } catch (err) {
        if (createdTaskId) restoreDraft(createdTaskId, withCommand(prompt, command), files);
        notify(err instanceof Error ? err.message : 'Failed to start task', 'error', createdTaskId ?? undefined);
      } finally {
        setCreatingTask(false);
      }
    },
    [client, activeProject, newTaskProvider, newTaskModel, newTaskEffort, newTaskPermission, newTaskUseWorktree, notify, clearError]
  );

  /** Chats that got a message, which the title and the runs show only a moment later. */
  const usedChatsRef = useRef(new Set<string>());
  const isUnusedChat = useCallback(
    (task: Task) =>
      task.kind === 'chat' &&
      !task.archived &&
      task.title === NEW_CHAT_TITLE &&
      !task.queue?.length &&
      !hasDraft(task.id) &&
      !usedChatsRef.current.has(task.id),
    [],
  );

  // A new chat that was left without a message goes away, also one from the last start.
  useEffect(() => {
    if (!client) return;
    for (const task of tasksRef.current) {
      if (task.id === activeTaskId || !isUnusedChat(task) || getSideTabsRef.current(task.id).tools.length > 0) continue;
      void (async () => {
        const runs = await client.rpc('run.list', { taskId: task.id });
        if (runs.length > 0 || activeTaskIdRef.current === task.id) return;
        await client.rpc('task.discard', { taskId: task.id });
      })().catch(() => {
        // It stays in the list and the next switch tries again.
      });
    }
  }, [client, activeTaskId, isUnusedChat]);

  const handleNewChat = useCallback(async (text = '') => {
    if (!client) return;
    const open = tasksRef.current.find((t) => t.id === activeTaskIdRef.current);
    if (open && !text && isUnusedChat(open)) {
      setActiveView('stream');
      window.setTimeout(() => composerRef.current?.focus(), 60);
      return;
    }
    try {
      const task = await client.rpc('task.create', {
        projectId: null,
        kind: 'chat',
        permissionMode: 'plan',
        title: NEW_CHAT_TITLE,
        provider: newTaskProvider,
        useWorktree: false,
      });
      if (text) prependDraft(task.id, text, []);
      setTasks((prev) => upsertById(prev, task, true));
      setActiveTaskId(task.id);
      setActiveView('stream');
      setTaskComposerProvider(task.provider);
      setTaskComposerPermission(task.permissionMode);
      window.setTimeout(() => composerRef.current?.focus(), 60);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create chat', 'error');
    }
  }, [client, newTaskProvider, notify, isUnusedChat]);

  const openNewBotPage = useCallback(() => {
    const newName = pickUnusedBotName(bots.map((b) => b.name));
    setActiveBotId('new');
    setBotError(null);
    setBotDraft({
      name: newName,
      role: 'New bot',
      instructions: '',
      provider: settings.defaultProvider,
      model: null,
      effort: null,
      permissionMode: 'plan',
      projectId: null,
      avatar: pickRandomBotAvatar(bots.map((b) => b.avatar)),
      schedule: null,
    });
    setActiveView('bot');
  }, [bots, settings.defaultProvider]);

  const openEditBotPage = useCallback((bot: Bot) => {
    setActiveBotId(bot.id);
    setBotError(null);
    setBotDraft(toBotForm(bot));
    setActiveView('bot');
  }, []);

  const handleSurpriseBot = useCallback(() => {
    setBotDraft((prev) => {
      if (!prev) return prev;
      const others = bots.filter((b) => b.id !== activeBotId);
      const otherNames = others.map((b) => b.name);
      return {
        ...prev,
        // A bot the user knows by name keeps it.
        name: activeBotId === 'new' ? pickUnusedBotName(otherNames) : prev.name,
        avatar: pickRandomBotAvatar(others.map((b) => b.avatar)),
      };
    });
  }, [bots, activeBotId]);

  const editingBot = useMemo(
    () => (activeBotId && activeBotId !== 'new' ? bots.find((b) => b.id === activeBotId) ?? null : null),
    [activeBotId, bots],
  );

  const isBotDraftDirty = useMemo(() => {
    if (!botDraft) return false;
    if (!editingBot) return true;
    return (
      botDraft.name.trim() !== editingBot.name ||
      botDraft.role.trim() !== editingBot.role ||
      botDraft.instructions !== editingBot.instructions ||
      botDraft.provider !== editingBot.provider ||
      (botDraft.model ?? null) !== (editingBot.model ?? null) ||
      (botDraft.effort ?? null) !== (editingBot.effort ?? null) ||
      botDraft.permissionMode !== editingBot.permissionMode ||
      botDraft.projectId !== editingBot.projectId ||
      JSON.stringify(botDraft.schedule) !== JSON.stringify(editingBot.schedule ?? null) ||
      botDraft.avatar.body !== editingBot.avatar.body ||
      botDraft.avatar.eyes !== editingBot.avatar.eyes ||
      botDraft.avatar.head !== editingBot.avatar.head ||
      botDraft.avatar.mouth !== editingBot.avatar.mouth ||
      botDraft.avatar.color !== editingBot.avatar.color
    );
  }, [botDraft, editingBot]);

  const handleSaveBot = useCallback(
    async (values: BotFormValues, botId?: string) => {
      if (!client) return;
      const trimmedName = values.name.trim();
      if (!trimmedName) {
        setBotError('Bot name is required.');
        return;
      }
      setBotSaving(true);
      setBotError(null);
      try {
        if (botId) {
          const updated = await client.rpc('bot.update', {
            botId,
            name: trimmedName,
            role: values.role.trim(),
            instructions: values.instructions,
            provider: values.provider,
            model: values.model,
            effort: values.effort,
            permissionMode: values.permissionMode,
            projectId: values.projectId,
            avatar: values.avatar,
            schedule: values.schedule,
          });
          setBots((prev) => upsertById(prev, updated));
          setBotDraft(toBotForm(updated));
          flashBotSaved();
        } else {
          const created = await client.rpc('bot.create', {
            name: trimmedName,
            role: values.role.trim(),
            instructions: values.instructions,
            provider: values.provider,
            model: values.model ?? undefined,
            effort: values.effort ?? undefined,
            permissionMode: values.permissionMode,
            projectId: values.projectId,
            avatar: values.avatar,
            schedule: values.schedule,
          });
          setBots((prev) => upsertById(prev, created));
          await refreshTasks(client);
          setActiveBotId(created.id);
          setBotDraft(toBotForm(created));
          flashBotSaved();
        }
      } catch (err) {
        setBotError(err instanceof Error ? err.message : 'Failed to save bot');
      } finally {
        setBotSaving(false);
      }
    },
    [client, refreshTasks, flashBotSaved]
  );

  const handleDeleteBot = useCallback(
    async (botId: string) => {
      if (!client) return;
      setBotSaving(true);
      setBotError(null);
      try {
        await client.rpc('bot.delete', { botId });
        setBots((prev) => prev.filter((b) => b.id !== botId));
        setTasks((prev) => prev.filter((t) => t.botId !== botId));
        if (activeTask?.botId === botId) {
          setActiveTaskId(null);
        }
        if (activeBotId === botId) {
          setActiveBotId(null);
          setBotDraft(null);
          setActiveView('stream');
        }
      } catch (err) {
        setBotError(err instanceof Error ? err.message : 'Failed to delete bot');
      } finally {
        setBotSaving(false);
      }
    },
    [client, activeTask, activeBotId]
  );

  const handlePermissionChange = useCallback(
    async (mode: PermissionMode) => {
      setTaskComposerPermission(mode);
      if (!client || !activeTask) return;
      try {
        const updated = await client.rpc('task.updatePermission', {
          taskId: activeTask.id,
          permissionMode: mode,
        });
        setTasks((prev) => upsertById(prev, updated));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to update permission mode', 'error', activeTask.id);
      }
    },
    [client, activeTask, notify]
  );

  const handleProviderModelChange = useCallback(
    async (nextProvider: ProviderId, nextModel: string | null) => {
      setTaskComposerProvider(nextProvider);
      setTaskComposerModel(nextModel);
      const supported = getSupportedEfforts(nextProvider, nextModel ?? undefined, clis);
      const nextEffort =
        taskComposerEffort && supported.levels.includes(taskComposerEffort)
          ? taskComposerEffort
          : null;
      if (nextEffort !== taskComposerEffort) {
        setTaskComposerEffort(nextEffort);
      }
      if (!client || !activeTask) return;
      if (nextProvider !== activeTask.provider) return;
      try {
        const updated = await client.rpc('task.updateModel', {
          taskId: activeTask.id,
          model: nextModel,
        });
        if (nextEffort !== (activeTask.effort ?? null)) {
          const withEffort = await client.rpc('task.updateEffort', {
            taskId: activeTask.id,
            effort: nextEffort,
          });
          setTasks((prev) => upsertById(prev, withEffort));
        } else {
          setTasks((prev) => upsertById(prev, updated));
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to update model', 'error', activeTask.id);
      }
    },
    [client, activeTask, clis, taskComposerEffort, notify]
  );

  const handleEffortChange = useCallback(
    async (effort: EffortLevel | null) => {
      setTaskComposerEffort(effort);
      if (!client || !activeTask) return;
      if (taskComposerProvider !== activeTask.provider) return;
      try {
        const updated = await client.rpc('task.updateEffort', {
          taskId: activeTask.id,
          effort,
        });
        setTasks((prev) => upsertById(prev, updated));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to update effort', 'error', activeTask.id);
      }
    },
    [client, activeTask, taskComposerProvider, notify]
  );

  const handleOpenOrchestrateForProject = useCallback((projectId: string) => {
    setActiveProjectId(projectId);
    setActiveTaskId(null);
    setNewTaskMode({ name: 'orchestrate' });
    setActiveView('stream');
  }, []);

  const handleSelectOrchestration = useCallback(
    (orchestrationId: string) => {
      const target = orchestrations.find((o) => o.id === orchestrationId);
      if (target) {
        setActiveProjectId(target.projectId);
      }
      setActiveOrchestrationId(orchestrationId);
      setActiveView('orchestrate');
    },
    [orchestrations],
  );

  /** Resolves to false when the planner did not start. */
  const handleStartPlan = async (
    goal: string,
    files: readonly string[],
    plannerProvider: ProviderId,
    plannerModel: string | null,
    fromTaskId?: string,
  ): Promise<boolean> => {
    if (!client || !activeProject || orchPlanningBusy) return false;
    setOrchPlanningBusy(true);
    try {
      const created = await client.rpc('orchestration.plan', {
        projectId: activeProject.id,
        goal,
        plannerProvider,
        plannerModel: plannerModel ?? undefined,
        attachments: [...files],
        fromTaskId,
      });
      setOrchestrations((prev) => upsertById(prev, created, true));
      setActiveOrchestrationId(created.id);
      setActiveView('orchestrate');
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to start planner', 'error', fromTaskId);
      return false;
    } finally {
      setOrchPlanningBusy(false);
    }
  };

  const handleRevisePlan = useCallback(
    async (orchestrationId: string, text?: string, kind?: 'tests'): Promise<boolean> => {
      if (!client) return false;
      try {
        const plan = await client.rpc('orchestration.revise', { orchestrationId, text, kind });
        setOrchestrations((prev) => upsertById(prev, plan));
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to start planner', 'error');
        return false;
      }
    },
    [client, notify],
  );

  const handleUpdateOrchestrationSubtask = useCallback(
    async (
      orchestrationId: string,
      subtaskId: string,
      patch: {
        botId?: string;
        title?: string;
        prompt?: string;
        provider?: ProviderId;
        model?: string | null;
        effort?: EffortLevel | null;
        permissionMode?: PermissionMode;
      },
    ) => {
      // Optimistically update local state for snappy editing.
      setOrchestrations((prev) =>
        prev.map((o) => {
          if (o.id !== orchestrationId) return o;
          return {
            ...o,
            subtasks: o.subtasks.map((s) => {
              if (s.id !== subtaskId) return s;
              const next: Orchestration['subtasks'][number] = {
                ...s,
                ...(patch.botId !== undefined ? { botId: patch.botId } : {}),
                ...(patch.title !== undefined ? { title: patch.title } : {}),
                ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
                ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
                ...(patch.permissionMode !== undefined
                  ? { permissionMode: patch.permissionMode }
                  : {}),
              };
              if (patch.model === null) {
                delete next.model;
              } else if (typeof patch.model === 'string') {
                next.model = patch.model;
              }
              if (patch.effort === null) {
                delete next.effort;
              } else if (typeof patch.effort === 'string') {
                next.effort = patch.effort;
              }
              return next;
            }),
          };
        }),
      );
      if (!client) return;
      try {
        const updated = await client.rpc('orchestration.updateSubtasks', {
          orchestrationId,
          subtasks: [{ id: subtaskId, ...patch }],
        });
        setOrchestrations((prev) => upsertById(prev, updated));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to update subtask', 'error');
      }
    },
    [client, notify],
  );

  const handleExecuteOrchestration = useCallback(
    async (orchestrationId: string) => {
      if (!client) return;
      setOrchExecutingBusy(true);
      try {
        const updated = await client.rpc('orchestration.execute', { orchestrationId });
        setOrchestrations((prev) => upsertById(prev, updated));
        await refreshTasks(client);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to execute orchestration', 'error');
      } finally {
        setOrchExecutingBusy(false);
      }
    },
    [client, refreshTasks, notify],
  );

  const handleKeepGuest = useCallback(
    async (orchestrationId: string, guestId: string) => {
      if (!client) return;
      try {
        const bot = await client.rpc('orchestration.keepGuest', { orchestrationId, guestId });
        setBots((prev) => upsertById(prev, bot));
        await refreshTasks(client);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to add the bot', 'error');
      }
    },
    [client, refreshTasks, notify],
  );

  const handleSendPlanMessage = useCallback(
    async (orchestrationId: string, text: string, jobIds?: string[], now?: boolean) => {
      if (!client) return false;
      try {
        const plan = await client.rpc('orchestration.message', {
          orchestrationId,
          text,
          jobIds,
          now,
        });
        setOrchestrations((prev) => upsertById(prev, plan));
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to send the message', 'error');
        return false;
      }
    },
    [client, notify],
  );

  const handlePlanQueueAction = useCallback(
    async (orchestrationId: string, messageId: string, action: 'sendNow' | 'unsend') => {
      if (!client) return false;
      try {
        const plan = await client.rpc(`orchestration.${action}`, { orchestrationId, messageId });
        setOrchestrations((prev) => upsertById(prev, plan));
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Something went wrong', 'error');
        return false;
      }
    },
    [client, notify],
  );

  const handleGoOn = useCallback(
    async (orchestrationId: string) => {
      if (!client) return;
      try {
        const plan = await client.rpc('orchestration.goOn', { orchestrationId });
        setOrchestrations((prev) => upsertById(prev, plan));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Something went wrong', 'error');
      }
    },
    [client, notify],
  );

  const openPlan =
    activeView === 'orchestrate' && orchestrations.find((o) => o.id === activeOrchestrationId);
  // The plan on screen was deleted.
  const hasLostPlan = activeView === 'orchestrate' && !openPlan;
  useEffect(() => {
    if (!hasLostPlan) return;
    setActiveTaskId(null);
    setActiveView('stream');
  }, [hasLostPlan]);
  /** The desks and the chat need the width more than the sidebar does. */
  const makeRoom = useCallback(() => {
    if (window.innerWidth < 1200) setSidebarOpen(false);
  }, []);

  const handleCancelOrchestration = useCallback(
    async (orchestrationId: string) => {
      if (!client) return;
      try {
        await client.rpc('orchestration.cancel', { orchestrationId });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to cancel orchestration', 'error');
      }
    },
    [client, notify],
  );

  const handleDeleteOrchestration = useCallback(
    async (orchestrationId: string) => {
      if (!client) return;
      try {
        await client.rpc('orchestration.delete', { orchestrationId });
        setOrchestrations((prev) => prev.filter((o) => o.id !== orchestrationId));
        setActiveOrchestrationId(null);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to delete plan', 'error');
      }
    },
    [client, notify],
  );

  const loadCommitDiff = useCallback(
    async (c: DaemonClient, projectId: string, commitHash: string) => {
      setCommitDiffLoading(true);
      setCommitError(null);
      try {
        const diff = await c.rpc('project.commitDiff', { projectId, commitHash });
        setCommitDiff(diff);
      } catch (err) {
        setCommitError(err instanceof Error ? err.message : 'Failed to load commit diff');
      } finally {
        setCommitDiffLoading(false);
      }
    },
    []
  );

  const loadCommits = useCallback(
    async (c: DaemonClient, projectId: string, wantedHash = selectedCommitHash) => {
      setCommitsLoading(true);
      setCommitError(null);
      try {
        const list = await c.rpc('project.commits', { projectId, limit: 30 });
        setCommits(list);
        if (list.length > 0) {
          const nextHash =
            wantedHash && list.some((x) => x.hash === wantedHash)
              ? wantedHash
              : list[0]!.hash;
          setSelectedCommitHash(nextHash);
          void loadCommitDiff(c, projectId, nextHash);
        } else {
          setSelectedCommitHash(null);
          setCommitDiff(null);
        }
      } catch (err) {
        setCommitError(err instanceof Error ? err.message : 'Failed to list commits');
      } finally {
        setCommitsLoading(false);
      }
    },
    [selectedCommitHash, loadCommitDiff]
  );

  const showsNewTask = Boolean(activeProjectId) && !activeTaskId && activeView === 'stream';
  useEffect(() => {
    if (!client || !activeProjectId || !showsNewTask) return;
    let stale = false;
    setRecentCommits([]);
    client.rpc('project.commits', { projectId: activeProjectId, limit: 3 }).then(
      (list) => {
        if (!stale) setRecentCommits(list);
      },
      () => {
        // The list is only a shortcut. The commit reviewer reports errors.
      },
    );
    return () => {
      stale = true;
    };
  }, [client, activeProjectId, showsNewTask]);

  const handleOpenCommits = useCallback(() => {
    if (!activeProject || !client) return;
    setActiveView('commits');
    void loadCommits(client, activeProject.id);
  }, [activeProject, client, loadCommits]);

  const handleSelectCommit = useCallback(
    (hash: string) => {
      setSelectedCommitHash(hash);
      setCommitVerification((prev) => (prev?.commitHash === hash ? prev : null));
      if (client && activeProject) {
        void loadCommitDiff(client, activeProject.id, hash);
      }
    },
    [client, activeProject, loadCommitDiff]
  );

  const handleReviewCommit = useCallback(async () => {
    if (!client || !activeProject || !selectedCommitHash) return;
    setCommitReviewRunning(true);
    setCommitError(null);
    try {
      const result = await client.rpc('project.reviewCommit', {
        projectId: activeProject.id,
        commitHash: selectedCommitHash,
        verifierProvider: commitReviewerProvider,
      });
      setCommitVerification(result.verification);
      setCommitDiff(result.diff);
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : 'Commit review failed');
    } finally {
      setCommitReviewRunning(false);
    }
  }, [client, activeProject, selectedCommitHash, commitReviewerProvider]);

  const handleCreateFixTaskFromCommit = useCallback(
    async (commit: CommitSummary, issue: VerificationIssue) => {
      if (!client || !activeProject) return;
      try {
        const task = await client.rpc('task.create', {
          projectId: activeProject.id,
          kind: 'workspace',
          permissionMode: 'auto',
          title: `Fix: ${issue.title}`.slice(0, 64),
          provider: newTaskProvider,
          useWorktree: true,
          baseBranch: activeProject.baseBranch,
        });
        setTasks((prev) => upsertById(prev, task, true));
        setActiveTaskId(task.id);
        setActiveView('stream');
        setQueuedNotesByTask((prev) => ({
          ...prev,
          [task.id]: `From commit ${commit.shortHash} (${commit.subject}):\n${formatIssueNote(issue)}`,
        }));
        window.setTimeout(() => composerRef.current?.focus(), 60);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to create fix task', 'error');
      }
    },
    [client, activeProject, newTaskProvider, notify]
  );

  const handleSendMessage = useCallback(
    async (
      prompt: string,
      provider: ProviderId,
      files: readonly string[] = [],
      command?: RunCommand,
    ) => {
      if (!client || !activeTask) return;
      clearError(activeTask.id);
      usedChatsRef.current.add(activeTask.id);
      try {
        const run = await client.rpc('task.run', {
          taskId: activeTask.id,
          prompt,
          provider,
          model: taskComposerModel ?? undefined,
          effort: taskComposerEffort ?? undefined,
          permissionMode: taskComposerPermission,
          attachments: [...files],
          command,
        });
        setRunsByTask((prev) => ({
          ...prev,
          [activeTask.id]: upsertById(prev[activeTask.id] ?? [], run),
        }));
      } catch (err) {
        usedChatsRef.current.delete(activeTask.id);
        restoreDraft(activeTask.id, withCommand(prompt, command), files);
        notify(err instanceof Error ? err.message : 'Failed to send message', 'error', activeTask.id);
      }
    },
    [client, activeTask, taskComposerModel, taskComposerEffort, taskComposerPermission, notify, clearError]
  );

  const handleQueueMessage = useCallback(
    async (
      prompt: string,
      provider: ProviderId,
      files: readonly string[],
      now: boolean,
      command?: RunCommand,
    ) => {
      if (!client || !activeTask) return;
      clearError(activeTask.id);
      try {
        await client.rpc('task.queue', {
          taskId: activeTask.id,
          prompt,
          provider,
          model: taskComposerModel ?? undefined,
          effort: taskComposerEffort ?? undefined,
          permissionMode: taskComposerPermission,
          attachments: [...files],
          now,
          command,
        });
      } catch (err) {
        usedChatsRef.current.delete(activeTask.id);
        restoreDraft(activeTask.id, withCommand(prompt, command), files);
        notify(err instanceof Error ? err.message : 'Failed to send message', 'error', activeTask.id);
      }
    },
    [client, activeTask, taskComposerModel, taskComposerEffort, taskComposerPermission, notify, clearError],
  );

  const activeQueue = useMemo(
    () => (activeTask ? queueOf(activeTask, orchestrations) : []),
    [activeTask, orchestrations],
  );
  const queueHandlers = useMemo((): QueueHandlers => {
    const act = async (method: 'task.sendQueued' | 'task.unqueue', messageId: string) => {
      if (!client || !activeTask) return false;
      try {
        await client.rpc(method, { taskId: activeTask.id, messageId });
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Something went wrong', 'error', activeTask.id);
        return false;
      }
    };
    return {
      onSendNow: (id) => void act('task.sendQueued', id),
      onRemove: (id) => void act('task.unqueue', id),
      onEdit: (id) => {
        if (!activeTask) return;
        const planned = planOfJob(orchestrations, activeTask.id);
        const inPlan = planned?.plan.messages.find((m) => m.id === id);
        const own = activeTask.queue?.find((m) => m.id === id);
        const { text, files } = inPlan
          ? splitPromptAttachments(inPlan.text)
          : { text: withCommand(own?.text ?? '', own?.command), files: own?.attachments ?? [] };
        void act('task.unqueue', id).then((taken) => {
          if (!taken) return;
          prependDraft(activeTask.id, text, files);
          composerRef.current?.focus();
        });
      },
    };
  }, [client, activeTask, orchestrations, notify]);

  const [pendingUndo, setPendingUndo] = useState<{
    taskId: string;
    runId: string;
    description: string;
  } | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);

  const handleAskUndo = async (runId: string) => {
    if (!client || !activeTask) return;
    const taskId = activeTask.id;
    clearError(taskId);
    try {
      const preview = await client.rpc('task.undoPreview', { taskId, runId });
      const index = activeRuns.findIndex((r) => r.id === runId);
      const hasLater = activeRuns.slice(index + 1).some((r) => r.kind === 'author' && !r.undone);
      setPendingUndo({ taskId, runId, description: describeUndo(preview, hasLater) });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not take this back', 'error', taskId);
    }
  };

  const handleUndo = async () => {
    if (!client || !pendingUndo) return;
    const { taskId, runId } = pendingUndo;
    setUndoBusy(true);
    try {
      await client.rpc('task.undo', { taskId, runId });
      // The message goes back to the message box, to be sent in better words.
      const run = activeRuns.find((r) => r.id === runId);
      if (run) {
        const { text, files } = splitPromptAttachments(run.prompt);
        prependDraft(taskId, withCommand(text, run.command), files);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not take this back', 'error', taskId);
    } finally {
      setUndoBusy(false);
      setPendingUndo(null);
    }
  };

  const handleRedo = async () => {
    if (!client || !activeTask) return;
    const { id: taskId, undo } = activeTask;
    clearError(taskId);
    try {
      await client.rpc('task.redo', { taskId });
      const run = activeRuns.find((r) => r.id === undo?.runIds[0]);
      if (run) takeFromDraft(taskId, withCommand(splitPromptAttachments(run.prompt).text, run.command));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not put this back', 'error', taskId);
    }
  };

  const handleAnswerCommand = async (run: RunRecord, command: string, allowed: boolean) => {
    if (!client || !activeTask) return;
    const { id: taskId, sessionId, permissionMode } = activeTask;
    clearError(taskId);
    // A bot that was called with @ has no session to go on with, so it gets the message again.
    const goesOn = Boolean(run.sessionId) && run.sessionId === sessionId;
    const again = splitPromptAttachments(run.prompt);
    const answer = allowed
      ? `Yes, run this command, then go on:\n${command}`
      : 'Do not run this command. Go on without it.';
    try {
      const next = await client.rpc('task.run', {
        taskId,
        prompt: goesOn ? answer : again.text,
        attachments: goesOn ? [] : [...again.files],
        provider: run.provider,
        model: run.model,
        effort: run.effort,
        permissionMode,
        allowCommand: allowed ? command : undefined,
      });
      setRunsByTask((prev) => ({ ...prev, [taskId]: upsertById(prev[taskId] ?? [], next) }));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send the answer', 'error', taskId);
    }
  };

  const handleSavePastedFile = useCallback(
    async (name: string, dataBase64: string) => {
      if (!client) throw new Error('Not connected to the daemon');
      return (await client.rpc('attachment.save', { name, dataBase64 })).path;
    },
    [client],
  );

  const handleStopRun = useCallback(async () => {
    if (!client || !activeTask) return;
    try {
      const running = (runsByTask[activeTask.id] ?? []).find(
        (r) => r.status === 'running' && r.kind !== 'btw',
      );
      await client.rpc('task.cancel', { taskId: activeTask.id, runId: running?.id });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to stop run', 'error', activeTask.id);
    }
  }, [client, activeTask, runsByTask, notify]);

  const handleRenameTask = useCallback(
    async (taskId: string, title: string) => {
      if (!client) return;
      try {
        const updated = await client.rpc('task.rename', { taskId, title });
        setTasks((prev) => upsertById(prev, updated));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to rename task', 'error');
      }
    },
    [client, notify]
  );

  const handleViewChange = useCallback(
    (view: 'stream' | 'diff' | 'commits' | 'orchestrate') => {
      setActiveView(view);
      if (view === 'diff' && client && activeTaskId) {
        void loadDiff(client, activeTaskId);
      } else if (view === 'commits' && client && activeProject) {
        void loadCommits(client, activeProject.id);
      }
    },
    [client, activeTaskId, activeProject, loadDiff, loadCommits]
  );

  const handleRunVerify = useCallback(
    async (verifierProvider: ProviderId, includeTests: boolean) => {
      if (!client || !activeTask) return;
      setVerifyRunningByTask((prev) => ({ ...prev, [activeTask.id]: true }));
      try {
        const result = await client.rpc('task.verify', {
          taskId: activeTask.id,
          verifierProvider,
          includeTests,
        });
        setRunsByTask((prev) => ({
          ...prev,
          [activeTask.id]: upsertById(prev[activeTask.id] ?? [], result.run),
        }));
        if (result.verification) {
          const verification = result.verification;
          setVerificationsByTask((prev) => ({
            ...prev,
            [activeTask.id]: upsertById(prev[activeTask.id] ?? [], verification),
          }));
          setVerifyRunningByTask((prev) => ({ ...prev, [activeTask.id]: false }));
          setRightPanelOpen(true);
        }
      } catch (err) {
        setVerifyRunningByTask((prev) => ({ ...prev, [activeTask.id]: false }));
        notify(err instanceof Error ? err.message : 'AI review failed', 'error', activeTask.id);
      }
    },
    [client, activeTask, notify]
  );

  const handleQuickVerify = useCallback(() => {
    if (!activeTask) return;
    if (activeTask.status === 'running' || verifyRunningByTask[activeTask.id]) return;
    const independent = PROVIDER_ORDER.find(
      (id) => id !== activeTask.provider && clis.some((c) => c.id === id && c.installed)
    );
    const fallback = PROVIDER_ORDER.find((id) =>
      clis.some((c) => c.id === id && c.installed)
    );
    const chosen = independent ?? fallback;
    if (!chosen) {
      notify('No installed CLI available for a review', 'error');
      return;
    }
    void handleRunVerify(chosen, false);
  }, [activeTask, verifyRunningByTask, clis, handleRunVerify, notify]);

  const handleQueueNote = useCallback(
    (note: string, switchToStream = false) => {
      if (!activeTaskId) return;
      setQueuedNotesByTask((prev) => {
        const existing = prev[activeTaskId]?.trim();
        return {
          ...prev,
          [activeTaskId]: existing ? `${existing}\n\n${note}` : note,
        };
      });
      if (switchToStream) {
        setActiveView('stream');
        window.setTimeout(() => composerRef.current?.focus(), 60);
      }
      // The message box shows the note, but it can be off screen while reading the changes.
      if (!switchToStream) notify('Note added to your next message');
    },
    [activeTaskId, notify]
  );

  const handleJumpToLocation = useCallback(
    (file: string, line?: number) => {
      if (!activeTaskId) return;
      jumpNonceRef.current += 1;
      setJumpTarget({ file, line, nonce: jumpNonceRef.current });
      setActiveView('diff');
      if (client) {
        void loadDiff(client, activeTaskId, true);
      }
    },
    [activeTaskId, client, loadDiff]
  );

  const handleCommitAndMerge = useCallback(
    async (message: string, strategy: MergeStrategy) => {
      if (!client || !activeTask) return;
      // Windows cannot remove the worktree while a shell is open in it.
      await closeTerminals(activeTask.id);
      const result = await client.rpc('task.merge', {
        taskId: activeTask.id,
        message,
        strategy,
        commitFirst: true,
      });
      if (!result.ok) {
        throw new Error(result.conflictDetails ?? `Merge (${strategy}) failed`);
      }
      await refreshTasks(client);
      await loadDiff(client, activeTask.id, true);
      notify(
        `Merged to ${activeTask.baseBranch}${result.commitHash ? ` (${result.commitHash.slice(0, 7)})` : ''}`,
        'success',
        activeTask.id,
      );
    },
    [client, activeTask, refreshTasks, loadDiff, notify]
  );

  const handleCommitOnly = useCallback(
    async (message: string) => {
      if (!client || !activeTask) return;
      const result = await client.rpc('task.commit', {
        taskId: activeTask.id,
        message,
      });
      await refreshTasks(client);
      await loadDiff(client, activeTask.id, true);
      notify(`Committed ${result.commitHash.slice(0, 7)}`, 'success', activeTask.id);
    },
    [client, activeTask, refreshTasks, loadDiff, notify]
  );

  const handleDeleteTask = useCallback(
    async (taskId: string) => {
      if (!client) return;
      const target = tasks.find((t) => t.id === taskId);
      try {
        await closeTerminals(taskId);
        await client.rpc('task.discard', { taskId });
        const allTasks = await refreshTasks(client);
        setDiffByTask((prev) => {
          const next = { ...prev };
          delete next[taskId];
          return next;
        });
        setRunsByTask((prev) => {
          const next = { ...prev };
          delete next[taskId];
          return next;
        });
        if (activeTaskIdRef.current === taskId) {
          const nextActive = allTasks.find(
            (t) =>
              t.id !== taskId &&
              t.kind !== 'bot' &&
              !t.archived &&
              t.status !== 'settled' &&
              (target?.projectId ? t.projectId === target.projectId : t.projectId === activeProjectId),
          );
          setActiveTaskId(nextActive?.id ?? null);
          setActiveView('stream');
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to delete task', 'error');
      }
    },
    [client, tasks, activeProjectId, refreshTasks, notify],
  );

  const pushTask = pendingPush ? tasks.find((t) => t.id === pendingPush.taskId) : undefined;
  const opensPullRequest = Boolean(
    pushTask && branchInfoByTask[pushTask.id]?.isGithub && !pushTask.prUrl,
  );

  const handlePushBranch = useCallback(async () => {
    if (!client || !pendingPush) return;
    setPushBusy(true);
    const { taskId } = pendingPush;
    clearError(taskId);
    try {
      const result = await client.rpc('task.push', pendingPush);
      setPendingPush(null);
      if (result.prUrl) {
        notify(`Pull request #${result.prUrl.split('/').pop()} is up to date`, 'success', taskId);
      } else if (result.compareUrl) {
        notify(
          `Pushed. Finish the pull request in your browser.${result.note ? ` ${result.note}` : ''}`,
          'success',
          taskId,
        );
        window.open(result.compareUrl, '_blank');
      } else {
        notify('Pushed to origin', 'success', taskId);
      }
      await loadDiff(client, taskId, true);
    } catch (err) {
      setPendingPush(null);
      notify(err instanceof Error ? err.message : 'Push failed', 'error', taskId);
    } finally {
      setPushBusy(false);
    }
  }, [client, pendingPush, loadDiff, notify, clearError]);

  const loadPullRequest = useCallback(
    async (taskId: string) => (client ? client.rpc('pullRequest.status', { taskId }) : null),
    [client],
  );
  const activePullRequest = usePullRequest(
    client && activeTask?.prUrl ? activeTask.id : null,
    `${activeTask?.prUrl} ${activeTask && (branchInfoByTask[activeTask.id]?.unpushed ?? 0)}`,
    loadPullRequest,
  );

  /** Puts what the failed checks said into the message box of the task. */
  const handleFixChecks = async (taskId: string) => {
    if (!client) return;
    handleSelectTask(taskId);
    setActiveView('stream');
    clearError(taskId);
    try {
      const { message } = await client.rpc('pullRequest.failedChecks', { taskId });
      setQueuedNotesByTask((prev) => ({ ...prev, [taskId]: message }));
      window.setTimeout(() => composerRef.current?.focus(), 60);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not read the checks', 'error', taskId);
    }
  };

  const { lacksTests, dismissTests } = useTestOffer(
    client,
    activeTask && !planOfJob(orchestrations, activeTask.id) ? activeTask : null,
  );
  const github = useGithubLists(client, activeView === 'library');
  /** Puts an issue into the message box of a new task, where the user can still change it. */
  const handleStartIssue = async (projectId: string, number: number) => {
    if (!client) return;
    try {
      const { message } = await client.rpc('issue.read', { projectId, number });
      prependDraft(`new:${projectId}`, message, []);
      setActiveProjectId(projectId);
      setActiveTaskId(null);
      // A pull request needs a branch of its own.
      setNewTaskUseWorktree(true);
      setActiveView('stream');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not read the issue', 'error');
    }
  };

  const handleArchiveTasks = useCallback(
    async (taskIds: string[], archived: boolean) => {
      if (!client) return;
      try {
        if (archived) {
          await Promise.all(taskIds.map(closeTerminals));
        }
        await client.rpc('task.archive', { taskIds, archived });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to archive', 'error');
      }
    },
    [client, notify],
  );

  const handleSearchMessages = useCallback(
    async (query: string) => {
      try {
        return client ? await client.rpc('message.search', { query }) : [];
      } catch {
        return [];
      }
    },
    [client],
  );

  const handleDiscardWorktree = useCallback(async () => {
    if (!activeTask) return;
    await handleDeleteTask(activeTask.id);
  }, [activeTask, handleDeleteTask]);

  /** Resolves to the error text, or null when the scan worked. */
  const scanClis = useCallback(async (): Promise<string | null> => {
    if (!client) return 'Not connected to the daemon';
    setRescanning(true);
    try {
      const detected = await client.rpc('cli.detect', { rescan: true });
      setClis(detected);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'CLI scan failed';
    } finally {
      setRescanning(false);
    }
  }, [client]);

  /** For places that cannot show the result themselves. */
  const handleRescanClis = useCallback(async () => {
    const failure = await scanClis();
    if (failure) notify(failure, 'error');
    else notify('CLI list updated');
  }, [scanClis, notify]);

  const handleSaveSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      if (!client) return;
      const updated = await client.rpc('settings.update', patch);
      setSettings(updated);
    },
    [client]
  );

  const handleSelectTheme = async (theme: AnyThemeId, forSide: Side | 'both' = side) => {
    // A theme starts with its own color and picture. A picture chosen in the settings stays, but
    // not over a theme the user made.
    // For the other side the window stays as it is.
    const { picture } = settings.themeOptions;
    const themes = {
      ...(forSide !== 'dark' && { lightTheme: theme }),
      ...(forSide !== 'light' && { darkTheme: theme }),
    };
    const themeOptions = {
      ...settings.themeOptions,
      ...((forSide === side || (forSide === 'both' && theme !== currentTheme)) && {
        accent: null,
        picture: picture === 'own' && !isOwnThemeId(theme) ? picture : ('theme' as const),
      }),
    };
    setSettings((prev) => ({ ...prev, ...themes, themeOptions }));
    try {
      await client?.rpc('settings.update', { ...themes, themeOptions });
    } catch {
      notify('The theme could not be kept for the next start', 'error');
    }
  };

  const goToTheme = (step: 1 | -1) => {
    // The window shows the theme in the editor.
    if (isPreviewing()) return;
    const theme = stepTheme(currentTheme, step);
    void handleSelectTheme(theme);
    notify(`Theme: ${getThemeInfo(theme).label}`);
  };

  const handleToggleTheme = useCallback(() => {
    const next: Side = themeMode === 'light' ? 'dark' : 'light';
    // A dark theme can be chosen for the light side too. Then the plain one has to do.
    const chosen = next === 'light' ? settings.lightTheme : settings.darkTheme;
    const theme = getThemeInfo(chosen, next).mode === next ? chosen : next;
    const patch = {
      ...(next === 'light' ? { lightTheme: theme } : { darkTheme: theme }),
      themeOptions: { ...settings.themeOptions, mode: next },
    };
    setSettings((prev) => ({ ...prev, ...patch }));
    if (client) {
      void client.rpc('settings.update', patch).catch(() => {
        // Keep local theme even if persistence fails momentarily.
      });
    }
  }, [themeMode, client, settings.lightTheme, settings.darkTheme, settings.themeOptions]);

  const handleStartProject = async (task: Task) => {
    const host = window.kumpanyaHost;
    if (!client || !host) return;
    if (!projects.find((p) => p.id === task.projectId)?.run) {
      setFixesRun(false);
      setRunSettingsFor(task.id);
      return;
    }
    clearError(task.id);
    setPreparingRun(task.id);
    try {
      const plan = await client.rpc('task.prepareRun', { taskId: task.id });
      const result = await host.devServer.start(task.id, plan);
      if (!result.ok) throw new Error(result.error);
      sideTabs.show(task.id, 'run');
      setRightPanelOpen(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start the project', 'error', task.id);
    } finally {
      setPreparingRun(null);
    }
  };

  const runSettingsTask = tasks.find((t) => t.id === runSettingsFor);
  const runSettingsProject = projects.find((p) => p.id === runSettingsTask?.projectId);
  // The new command has to be in the list of projects before it can start.
  const [startAfterSave, setStartAfterSave] = useState<Task | null>(null);
  useEffect(() => {
    if (!startAfterSave) return;
    setStartAfterSave(null);
    void handleStartProject(startAfterSave);
  });
  const handleSaveRun = async (run: ProjectRun, start: boolean): Promise<string | null> => {
    if (!client || !runSettingsTask?.projectId) return 'Not connected yet';
    try {
      const projectId = runSettingsTask.projectId;
      const updated = await client.rpc('project.setRun', { projectId, run });
      setProjects((prev) => upsertById(prev, updated));
      setRunSettingsFor(null);
      if (start) setStartAfterSave(runSettingsTask);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not save';
    }
  };

  const readFailure = async (task: Task) => {
    const run = projects.find((p) => p.id === task.projectId)?.run;
    const output = (await window.kumpanyaHost?.devServer.output(task.id)) ?? '';
    return { taskId: task.id, command: run?.command ?? '', setup: run?.setup ?? '', output };
  };
  const askCommands = async (task: Task) => {
    if (!client || !task.projectId) throw new Error('Not connected yet');
    const failure = fixesRun ? await readFailure(task) : undefined;
    return client.rpc('project.askCommands', { projectId: task.projectId, failure });
  };
  const tellBotAboutRun = async (task: Task) => {
    const { command, output } = await readFailure(task);
    const text = `The project does not start with \`${command}\`. Find the cause and fix it.\n\n\`\`\`\n${output.slice(-3000)}\n\`\`\``;
    prependDraft(task.id, text, []);
    setRunSettingsFor(null);
    window.setTimeout(() => composerRef.current?.focus(), 60);
  };

  const suggestChecks = useCallback(
    async (projectId: string) => (client ? client.rpc('project.suggestChecks', { projectId }) : null),
    [client],
  );
  const handleSaveChecks = async (projectId: string, checks: ProjectChecks): Promise<boolean> => {
    if (!client) return false;
    try {
      const updated = await client.rpc('project.setChecks', { projectId, checks });
      setProjects((prev) => upsertById(prev, updated));
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save the test command', 'error');
      return false;
    }
  };

  /** Throws, so that the settings can show the error. */
  const handleSaveProjectTests = async (projectId: string, checks: ProjectChecks, grow: boolean) => {
    if (!client) throw new Error('Not connected yet');
    // Empty commands for a project nobody has set up would keep the app from asking later.
    if (checks.test || projects.some((p) => p.id === projectId && p.checks)) {
      await client.rpc('project.setChecks', { projectId, checks });
    }
    const updated = await client.rpc('project.setGrowTests', { projectId, grow });
    setProjects((prev) => upsertById(prev, updated));
  };

  const fileTasks = (
    openPlan
      ? [openPlan.resultTaskId, ...openPlan.subtasks.map((s) => s.taskId)].map((id) =>
          tasks.find((t) => t.id === id),
        )
      : [activeTask]
  ).filter((t): t is Task => Boolean(t));
  const fileSources: FileSource[] =
    fileTasks.length > 0
      ? fileTasks.map((t) => ({ taskId: t.id }))
      : activeProject
        ? [{ projectId: activeProject.id }]
        : [];
  const fileIndex = useFileIndex(
    client,
    fileSources,
    fileTasks.map((t) => t.updatedAt).join(' '),
    fileTasks.some((t) => t.status === 'running'),
  );
  const showSidePanel = (task: Task) => {
    if (task.kind === 'workspace') setRightPanelOpen(true);
    else setChatPanelOpen((prev) => ({ ...prev, [task.id]: true }));
  };
  const openFile = (target: FileTarget, taskId = activeTask?.id) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.id !== activeTask?.id || activeView !== 'stream') handleSelectTask(task.id);
    setActiveView('stream');
    sideTabs.openFile(task.id, target);
    showSidePanel(task);
  };
  // The result of a plan holds what its jobs made.
  const mergedJobs = openPlan ? undefined : orchestrations.find((o) => o.resultTaskId === activeTask?.id);
  const madeHere = [
    ...fileTasks,
    ...tasks.filter((t) => mergedJobs?.subtasks.some((s) => s.taskId === t.id)),
  ].map((t) => t.artifacts ?? []);
  const fileLinks = useFileOpener(
    fileIndex,
    madeHere,
    openFile,
    async (path, taskId = activeTask?.id) => {
      const file = client && taskId ? await client.rpc('file.read', { taskId, path }) : null;
      const folder = file && (await window.kumpanyaHost?.shareFolder(file.root));
      if (!folder) throw new Error('No address');
      return toFileAddress(folder, file);
    },
  );
  const taskTabs = sideTabs.get(activeTask?.id ?? '');
  /** Writes a command from the chat into the shell that is open, or into a new one. */
  const insertCommand = (command: string, runs = false) => {
    if (!activeTask) return;
    const shells = taskTabs.tools.filter((tool) => tool.kind === 'terminal');
    const shell = shells.find((tool) => tool.id === taskTabs.active) ?? shells[0];
    if (shell) sideTabs.select(activeTask.id, shell.id);
    else sideTabs.add(activeTask.id, 'terminal');
    // The review covers the side panel.
    setActiveView('stream');
    setTerminalInsert({ taskId: activeTask.id, command: runs ? `${command}\r` : command });
    showSidePanel(activeTask);
  };
  const artifacts = activeTask && (
    <ArtifactSection
      artifacts={fileLinks.recent.flatMap((path) => madeHere.flat().find((a) => a.path === path) ?? [])}
      onOpen={(path) => openFile({ path })}
    />
  );

  const isWorkspaceTask = activeTask?.kind === 'workspace';
  const isVisible = (part: UiPart) => !settings.hiddenParts.includes(part);
  const canPlanHere =
    isWorkspaceTask &&
    isVisible('orchestrator') &&
    !planOfJob(orchestrations, activeTask.id) &&
    !orchestrations.some((o) => o.resultTaskId === activeTask.id);
  const startPlanHere = (goal: string, files: readonly string[]) =>
    handleStartPlan(goal, files, taskComposerProvider, taskComposerModel, activeTask?.id);
  const hasUsage = isVisible('usageBar') && cliUsage.some((entry) => entry.windows.length > 0);
  const newTaskCommands = listCommands({ canOrchestrate: isVisible('orchestrator'), hasUsage });
  const undoableRuns = activeTask ? runsToUndo(activeTask, mainRuns) : new Set<string>();
  // The rounds of a goal have no message of the user to go back to.
  const lastUndoable = mainRuns.findLast(
    (r) => undoableRuns.has(r.id) && !(r.command?.name === 'goal' && r.command.round > 1),
  );
  const lastTalk = mainRuns.findLast(
    (r) => !r.undone && (r.kind === 'author' || (r.kind === 'compact' && r.status === 'success')),
  );
  const inPlan = Boolean(activeTask && planOfJob(orchestrations, activeTask.id));
  const taskCommands = listCommands({
    canOrchestrate: Boolean(canPlanHere),
    hasUsage,
    task: activeTask ? {
      kind: activeTask.kind,
      isPlanJob: inPlan,
      isSettled: activeTask.status === 'settled',
      isRunning:
        activeTask.status === 'running' ||
        mainRuns.some((r) => r.status === 'running' && r.kind !== 'btw'),
      hasTalk: mainRuns.some((r) => r.kind === 'author'),
      canCompact: lastTalk?.kind === 'author',
      hasChanges: activeTask.changedFilesCount > 0,
      canReview: isVisible('verify'),
      canRun: isWorkspaceTask && activeTask.status !== 'settled' && Boolean(window.kumpanyaHost?.devServer),
      canUndo: Boolean(lastUndoable) && !inPlan,
      canUseTerminal: Boolean(window.kumpanyaHost?.terminal),
    } : undefined,
  });

  const runTests = (task: Task) => {
    const command = projects.find((p) => p.id === task.projectId)?.checks?.test;
    if (!command) {
      notify('This project has no test command yet. You can set it here.', 'info', task.id);
      return openSettings('tests');
    }
    insertCommand(readCommands('bash', command, platform === 'win32')[0] ?? command, true);
  };

  /** Takes the cursor to the commit message, once the changes are on screen. */
  const openCommit = () => {
    handleViewChange('diff');
    let tries = 20;
    const timer = window.setInterval(() => {
      const field = document.querySelector<HTMLInputElement>('[data-diff-footer] input');
      if (field) field.select();
      if (field || --tries === 0) window.clearInterval(timer);
    }, 100);
  };

  const askTask = async (work: (taskId: string) => Promise<unknown>): Promise<boolean> => {
    if (!activeTask) return false;
    clearError(activeTask.id);
    try {
      await work(activeTask.id);
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong', 'error', activeTask.id);
      return false;
    }
  };

  const runCommand = (name: ActionName, text: string) => {
    if (name === 'usage') {
      setSidebarOpen(true);
      if (client) void loadCliUsage(client, true);
      // The button is not there while the sidebar is closed.
      window.setTimeout(showUsage, sidebarOpen ? 0 : 320);
      return;
    }
    if (!activeTask) return;
    switch (name) {
      case 'new': {
        if (activeTask.kind === 'chat' || !activeTask.projectId) return void handleNewChat(text);
        if (text) prependDraft(`new:${activeTask.projectId}`, text, []);
        setActiveProjectId(activeTask.projectId);
        return handleNewTask();
      }
      case 'review':
        return handleQuickVerify();
      case 'commit':
        return openCommit();
      case 'run':
        if (!devServers[activeTask.id]) return void handleStartProject(activeTask);
        sideTabs.show(activeTask.id, 'run');
        setActiveView('stream');
        return setRightPanelOpen(true);
      case 'test':
        return runTests(activeTask);
      case 'undo':
        return lastUndoable && void handleAskUndo(lastUndoable.id);
      case 'compact':
        return void askTask((taskId) => client!.rpc('task.compact', { taskId }));
    }
  };

  const commandProps = {
    commands: taskCommands,
    onAction: runCommand,
    onAskAside: (question: string) =>
      askTask((taskId) =>
        client!.rpc('task.btw', {
          taskId,
          question,
          provider: taskComposerProvider,
          model: taskComposerModel ?? undefined,
          effort: taskComposerEffort ?? undefined,
        }),
      ),
    onStopAside: (runId: string) =>
      void askTask((taskId) => client!.rpc('task.cancel', { taskId, runId })),
    onGoal: (action: 'resume' | 'remove') =>
      void askTask((taskId) => client!.rpc('task.goal', { taskId, action })),
  };
  const testOffer = {
    onWriteTests: lacksTests
      ? () => void handleSendMessage(FIRST_TESTS_PROMPT, taskComposerProvider)
      : undefined,
    onDismissTests: dismissTests,
  };
  const hasTools = Boolean(window.kumpanyaHost?.browser);
  const activeTool = taskTabs.tools.find((tool) => tool.id === taskTabs.active);
  const sidePanelOpen = Boolean(
    activeTask && (isWorkspaceTask ? rightPanelOpen : hasTools && chatPanelOpen[activeTask.id]),
  );
  const sidePanel = usePresence<HTMLElement>(sidePanelOpen, 'marginRight', {
    instant: panelByKey,
    scope: `${activeTaskId}:${activeView}`,
  });
  const changesOpen = isWorkspaceTask && sidePanelOpen && !activeTool;

  const runShortcutRef = useRef<(id: ShortcutId) => void>(() => {});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (paletteOpen) setPaletteOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else return;
        e.preventDefault();
        return;
      }
      const id = matchShortcut(e, platform);
      if (!id) return;
      e.preventDefault();
      runShortcutRef.current(id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [platform, paletteOpen, settingsOpen]);

  useEffect(
    () => window.kumpanyaHost?.onShortcut((id) => runShortcutRef.current(id as ShortcutId)),
    [],
  );

  if (booting) return <StartFrame platform={platform} />;

  if (bootError || !client) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center p-6"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <div className="w-full max-w-[420px]">
          <BrandMark size={28} withWordmark />
          <h1
            className="mt-4 text-[18px] font-semibold tracking-[-0.02em]"
            style={{ color: 'var(--text-primary)' }}
          >
            Could not connect to Kumpanya daemon
          </h1>
          <p
            className="mt-2 text-[13px] leading-[1.55]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {bootError ?? 'The daemon connection was not initialized.'}
          </p>
          <Button
            variant="primary"
            onClick={() => void connectAndHydrate()}
            className="mt-5"
          >
            <RefreshCw size={14} strokeWidth={1.7} />
            <span>Retry connection</span>
          </Button>
        </div>
      </div>
    );
  }

  const runButton: RunButtonProps | undefined =
    activeTask && isWorkspaceTask && activeTask.status !== 'settled' && window.kumpanyaHost?.devServer
      ? {
          state: devServers[activeTask.id],
          busy: preparingRun === activeTask.id,
          onStart: () => void handleStartProject(activeTask),
          onStop: () => void window.kumpanyaHost?.devServer.stop(activeTask.id),
          onShowPage: (url) => {
            void showDevPage(activeTask.id, url);
            setActiveView('stream');
            setRightPanelOpen(true);
          },
          onShowOutput: () => {
            sideTabs.show(activeTask.id, 'run');
            setActiveView('stream');
            setRightPanelOpen(true);
          },
          onOpenSettings: () => {
            setFixesRun(false);
            setRunSettingsFor(activeTask.id);
          },
        }
      : undefined;
  const canPickDirectory = Boolean(window.kumpanyaHost?.pickDirectory);
  const panelActions: PanelAction[] = [];
  if (activeTask) {
    const { id, worktreePath, changedFilesCount } = activeTask;
    const countOpen = (kind: ToolKind) => {
      const count = taskTabs.tools.filter((tool) => tool.kind === kind).length;
      return count > 0 ? `${count} open` : undefined;
    };
    // With changes, the button at the bottom of the panel opens them.
    if (isWorkspaceTask && changedFilesCount === 0) {
      panelActions.push({
        id: 'changes',
        label: 'View changes',
        icon: <FileDiff size={16} strokeWidth={1.7} />,
        onSelect: () => handleViewChange('diff'),
      });
    }
    if (hasTools && hasTalk(activeRuns)) {
      panelActions.push({
        id: 'talk',
        label: 'Crew talk',
        icon: <MessagesSquare size={16} strokeWidth={1.7} />,
        onSelect: () => sideTabs.show(id, 'talk'),
      });
    }
    if (hasTools) {
      panelActions.push(
        {
          id: 'terminal',
          label: 'Terminal',
          icon: <SquareTerminal size={16} strokeWidth={1.7} />,
          detail: countOpen('terminal'),
          onSelect: () => sideTabs.show(id, 'terminal'),
        },
        {
          id: 'browser',
          label: 'Browser',
          icon: <Globe size={16} strokeWidth={1.7} />,
          detail: countOpen('browser'),
          onSelect: () => sideTabs.show(id, 'browser'),
        },
      );
      if (worktreePath) {
        panelActions.push({
          id: 'folder',
          label: 'Open folder',
          icon: <FolderOpen size={16} strokeWidth={1.7} />,
          onSelect: () => void window.kumpanyaHost?.openPath(worktreePath),
        });
      }
    }
  }
  const placeError = errorsByPlace[place] ?? null;
  const closeError = () => clearError(place);
  // The other pages show errors in a strip of their own.
  const hasMessageBox =
    (activeView === 'stream' && Boolean(activeTask || activeProject)) ||
    (activeView === 'diff' && isWideForSplit);
  const goToRow = (step: 1 | -1) => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-nav-row]')];
    if (rows.length === 0) return;
    const at = rows.findIndex((row) => row.getAttribute('aria-current') === 'true');
    const next = rows[at < 0 ? 0 : (at + step + rows.length) % rows.length];
    next?.click();
    next?.scrollIntoView({ block: 'nearest' });
  };
  const goToTab = (step: 1 | -1) => {
    if (!activeTask || !sidePanelOpen || activeView !== 'stream') return;
    const ids = [null, ...taskTabs.tools.map((tool) => tool.id)];
    const at = ids.indexOf(taskTabs.active);
    sideTabs.select(activeTask.id, ids[(at + step + ids.length) % ids.length] ?? null);
  };
  const focusMessageBox = () => {
    const box = document.querySelector<HTMLTextAreaElement>('main .kumpanya-composer textarea');
    box?.focus();
  };
  const openTool = (kind: 'terminal' | 'browser') => {
    if (!activeTask || !hasTools) return;
    setActiveView('stream');
    if (kind === 'browser') sideTabs.add(activeTask.id, kind);
    else sideTabs.show(activeTask.id, kind);
    showSidePanel(activeTask);
  };

  const runShortcut = (id: ShortcutId): void => {
    // Behind a dialog nothing may change.
    const dialogOpen = settingsOpen || document.querySelector('[aria-modal="true"]') !== null;
    if (id === 'palette') {
      if (!dialogOpen || paletteOpen) setPaletteOpen((open) => !open);
      return;
    }
    if (dialogOpen || paletteOpen) return;
    setPanelByKey(true);
    switch (id) {
      case 'newTask':
        if (activeProject) handleNewTask();
        else void handleNewChat();
        break;
      case 'newChat':
        void handleNewChat();
        break;
      case 'previousRow':
        goToRow(-1);
        break;
      case 'nextRow':
        goToRow(1);
        break;
      case 'settings':
        openSettings('general');
        break;
      case 'shortcuts':
        openSettings('shortcuts');
        break;
      case 'composer':
        focusMessageBox();
        break;
      case 'chat':
        if (activeTask) handleViewChange('stream');
        break;
      case 'changes':
        if (isWorkspaceTask) handleViewChange('diff');
        break;
      case 'review':
        if (isWorkspaceTask) handleQuickVerify();
        break;
      case 'stop':
        if (activeTask?.status === 'running') void handleStopRun();
        break;
      case 'sidebar':
        setSidebarByKey(true);
        setSidebarOpen((open) => !open);
        break;
      case 'sidePanel':
        if (activeView === 'diff') handleViewChange('stream');
        else if (activeView !== 'stream' || !activeTask) break;
        else if (isWorkspaceTask) setRightPanelOpen((open) => !open);
        else if (hasTools) setChatPanelOpen((prev) => ({ ...prev, [activeTask.id]: !sidePanelOpen }));
        break;
      case 'terminal':
        if (document.activeElement?.closest('.xterm')) focusMessageBox();
        else {
          openTool('terminal');
          // A new terminal takes the focus itself, one that is already on screen does not.
          window.requestAnimationFrame(() => {
            const shells = document.querySelectorAll<HTMLElement>('.xterm-helper-textarea');
            [...shells].find((shell) => shell.closest('.xterm')?.checkVisibility())?.focus();
          });
        }
        break;
      case 'browser':
        openTool('browser');
        break;
      case 'nextTab':
        goToTab(1);
        break;
      case 'previousTab':
        goToTab(-1);
        break;
      case 'nextTheme':
        goToTheme(1);
        break;
      case 'previousTheme':
        goToTheme(-1);
        break;
      case 'closeTab':
        if (activeView === 'diff') handleViewChange('stream');
        else if (activeView === 'stream' && activeTask && sidePanelOpen && activeTool) {
          sideTabs.close(activeTask.id, activeTool);
          // The focus was in the closed tab. Do not lose it, unless the next tab took it.
          window.setTimeout(() => {
            if (document.activeElement === document.body) focusMessageBox();
          }, 50);
        }
        break;
    }
  };
  runShortcutRef.current = runShortcut;

  const notifyTask: Notify = (message, tone) => notify(message, tone, activeTask?.id);

  const handleOpenNews = (card: NewsCard) => {
    removeNews(card.id);
    if ('taskId' in card.target) {
      handleSelectTask(card.target.taskId);
      return;
    }
    if ('planId' in card.target) {
      handleSelectOrchestration(card.target.planId);
      return;
    }
    const { projectId, commitHash } = card.target;
    setActiveProjectId(projectId);
    setActiveView('commits');
    if (client) void loadCommits(client, projectId, commitHash);
  };

  const activeVerifyRunning = Boolean(activeTask && verifyRunningByTask[activeTask.id]);

  return (
    <div
      className="relative flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)' }}
    >
      <Tooltips />
      <Backdrop quiet={activeView !== 'stream' || Boolean(activeTask)} />
      <div className="relative flex min-h-0 flex-1 overflow-clip">
      {/* Left sidebar */}
      <Sidebar
        open={sidebarOpen}
        instant={sidebarByKey}
        hiddenParts={settings.hiddenParts}
        platform={platform}
        projects={projects}
        activeProjectId={activeProjectId}
        allTasks={listedTasks}
        chatTasks={chatTasks}
        bots={bots}
        runsByTask={runsByTask}
        orchestrations={orchestrations}
        activeTaskId={activeTaskId}
        activeOrchestrationId={activeOrchestrationId}
        activeView={activeView}
        libraryTab={libraryTab}
        activeBotId={activeBotId}
        recentlyFinishedTaskIds={recentlyFinishedTaskIds}
        clis={clis}
        canPickDirectory={canPickDirectory}
        onToggleSidebar={toggleSidebar}
        onOpenPalette={() => setPaletteOpen(true)}
        onSelectProject={handleSelectProject}
        onPickDirectory={() => void handlePickDirectory()}
        onOpenProjectPath={(p) => void handleOpenProjectPath(p)}
        onNewTask={handleNewTask}
        onOpenCommitsForProject={(projectId) => {
          setActiveProjectId(projectId);
          setActiveView('commits');
          if (client) void loadCommits(client, projectId);
        }}
        onOpenOrchestrateForProject={handleOpenOrchestrateForProject}
        onSelectOrchestration={handleSelectOrchestration}
        onNewChat={() => void handleNewChat()}
        onNewBot={openNewBotPage}
        onEditBot={openEditBotPage}
        onDeleteBot={handleDeleteBot}
        onSelectTask={handleSelectTask}
        onRenameTask={(id, title) => void handleRenameTask(id, title)}
        onDeleteTask={(id) => handleDeleteTask(id)}
        onArchiveTasks={(ids, archived) => void handleArchiveTasks(ids, archived)}
        onDeleteOrchestration={handleDeleteOrchestration}
        onOpenInTerminal={
          window.kumpanyaHost?.openInTerminal
            ? (cwd) => {
                void window.kumpanyaHost?.openInTerminal(cwd).then((res) => {
                  if (res && !res.ok) notify(res.error ?? 'Failed to open terminal', 'error');
                });
              }
            : undefined
        }
        onRevealFolder={
          window.kumpanyaHost?.openPath
            ? (targetPath) => {
                void window.kumpanyaHost?.openPath(targetPath);
              }
            : undefined
        }
        onRescanClis={scanClis}
        onOpenSettings={openSettings}
        storageHint={storageHint}
        usage={cliUsage}
        usageLoading={usageLoading}
        onRefreshUsage={() => {
          if (client) void loadCliUsage(client, true);
        }}
        onOpenLibrary={openLibrary}
        rescanning={rescanning}
      />

      {/* Main workbench */}
      <div ref={middleRef} className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TitleBar
          platform={platform}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
          task={activeTask}
          activeProject={activeProject}
          activeBot={activeBot}
          activeBotMood={
            activeBot
              ? getBotAvatarMood(activeTask ?? undefined, recentlyFinishedTaskIds.has(activeBot.taskId))
              : 'open'
          }
          hasActiveProject={Boolean(activeProject)}
          activeView={activeView}
          sidePanelOpen={sidePanelOpen}
          onToggleSidePanel={
            isWorkspaceTask
              ? () => setRightPanelOpen((v) => !v)
              : activeTask && hasTools
                ? () => setChatPanelOpen((prev) => ({ ...prev, [activeTask.id]: !sidePanelOpen }))
                : undefined
          }
          onViewChange={handleViewChange}
          onRenameTask={(id, title) => void handleRenameTask(id, title)}
          onEditBot={openEditBotPage}
          botHeader={
            activeView === 'bot' && botDraft
              ? {
                  isNew: !editingBot,
                  name: botDraft.name,
                  avatar: botDraft.avatar,
                  mood: editingBot
                    ? getBotAvatarMood(
                        tasks.find((t) => t.id === editingBot.taskId),
                        recentlyFinishedTaskIds.has(editingBot.taskId),
                      )
                    : 'open',
                  saving: botSaving,
                  saved: botSaved,
                  dirty: isBotDraftDirty,
                  onSave: () => void handleSaveBot(botDraft, editingBot?.id),
                  onCancel: () => {
                    setActiveBotId(null);
                    setBotDraft(null);
                    setActiveView('stream');
                  },
                  onOpenChat: editingBot
                    ? () => handleSelectTask(editingBot.taskId)
                    : undefined,
                }
              : undefined
          }
          library={{
            tab: libraryTab,
            counts: {
              pulls: github.pulls?.items.length,
              issues: github.issues?.items.length,
              artifacts: listedTasks.reduce((sum, t) => sum + (t.artifacts?.length ?? 0), 0),
              archive: listedTasks.filter((t) => t.archived).length,
            },
            onSelect: openLibrary,
          }}
          onOpenReview={() => handleViewChange('diff')}
          run={runButton}
          roomTitle={openPlan ? openPlan.title : undefined}
          roomSlotRef={setRoomSlot}
          message={headerMessage?.place === place ? headerMessage : null}
          onMessageDone={clearHeaderMessage}
        />

        {wsStatus === 'disconnected' && (
          <div
            className="flex h-8 shrink-0 items-center justify-center gap-2 border-b px-4 text-[12px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--status-waiting)',
            }}
          >
            <AlertTriangle size={12} strokeWidth={1.7} />
            <span>Reconnecting to local daemon…</span>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <FileLinksProvider value={fileLinks}>
          <main
            className="flex min-w-0 flex-1 flex-col overflow-hidden [anchor-name:--conversation]"
          >
            {activeView === 'bot' && botDraft ? (
              <BotPage
                bot={editingBot}
                draft={botDraft}
                mood={
                  editingBot
                    ? getBotAvatarMood(
                        tasks.find((t) => t.id === editingBot.taskId),
                        recentlyFinishedTaskIds.has(editingBot.taskId),
                      )
                    : 'open'
                }
                projects={projects}
                clis={clis}
                saving={botSaving}
                error={botError}
                onChangeDraft={setBotDraft}
                onSurpriseMe={handleSurpriseBot}
                onDelete={editingBot ? handleDeleteBot : undefined}
              />
            ) : activeView === 'orchestrate' && openPlan && activeProject ? (
              <PlanPage
                project={activeProject}
                key={openPlan.id}
                orchestration={openPlan}
                tasks={tasks}
                bots={bots}
                runsByTask={runsByTask}
                eventsByRun={eventsByRun}
                clis={clis}
                executingBusy={orchExecutingBusy}
                onRevise={handleRevisePlan}
                onUpdateSubtask={(oid, sid, patch) =>
                  void handleUpdateOrchestrationSubtask(oid, sid, patch)
                }
                onKeepGuest={handleKeepGuest}
                onExecute={(oid) => void handleExecuteOrchestration(oid)}
                reviews={settings.reviewJobs}
                onSuggestChecks={suggestChecks}
                onSaveChecks={handleSaveChecks}
                onCancel={(oid) => void handleCancelOrchestration(oid)}
                onDelete={(oid) => void handleDeleteOrchestration(oid)}
                onSendMessage={handleSendPlanMessage}
                onQueueAction={handlePlanQueueAction}
                onGoOn={handleGoOn}
                view={planView}
                onViewChange={(next) => {
                  savePlanView(next);
                  setPlanView(next);
                }}
                roomSlot={roomSlot}
                onNeedRoom={makeRoom}
                onOpenTaskStream={(tid) => {
                  handleSelectTask(tid);
                  setActiveView('stream');
                }}
                onOpenTaskDiff={(tid) => {
                  handleSelectTask(tid);
                  setActiveView('diff');
                  if (client) void loadDiff(client, tid);
                }}
                onVerifyTask={(tid) => {
                  handleSelectTask(tid);
                  setActiveView('stream');
                  window.setTimeout(() => handleQuickVerify(), 120);
                }}
              />
            ) : activeView === 'library' ? (
              <LibraryPage
                key={libraryTab}
                tab={libraryTab}
                github={github}
                projects={projects}
                tasks={listedTasks}
                orchestrations={orchestrations}
                onSelectTask={handleSelectTask}
                onSelectPlan={handleSelectOrchestration}
                onFixChecks={(taskId) => void handleFixChecks(taskId)}
                onStartIssue={handleStartIssue}
                onOpenArtifact={(taskId, path) => openFile({ path }, taskId)}
                onRestore={(taskId) => void handleArchiveTasks([taskId], false)}
                onDelete={handleDeleteTask}
              />
            ) : activeView === 'themes' ? (
              <ThemesPage
                settings={settings}
                client={client}
                clis={clis}
                side={themesSide ?? side}
                onSide={setThemesSide}
                onSelect={(theme, forSide) => void handleSelectTheme(theme, forSide)}
                onSettings={setSettings}
                onAdjust={() => openSettings('appearance')}
                onNotify={notify}
              />
            ) : activeView === 'commits' && activeProject ? (
              <CommitReviewView
                project={activeProject}
                commits={commits}
                commitsLoading={commitsLoading}
                selectedCommitHash={selectedCommitHash}
                diff={commitDiff}
                diffLoading={commitDiffLoading}
                clis={clis}
                reviewerProvider={commitReviewerProvider}
                reviewRunning={commitReviewRunning}
                verification={commitVerification}
                error={commitError}
                onSelectCommit={handleSelectCommit}
                onRefreshCommits={() => void loadCommits(client, activeProject.id)}
                onReviewerChange={setCommitReviewerProvider}
                onReviewCommit={() => void handleReviewCommit()}
                onCreateFixTask={(commit, issue) => void handleCreateFixTaskFromCommit(commit, issue)}
              />
            ) : activeTask && activeView === 'stream' ? (
              <TerminalInsertProvider value={hasTools ? insertCommand : null}>
              <div className="flex min-h-0 flex-1 overflow-clip">
                <StreamView
                  platform={platform}
                  task={activeTask}
                  activeBot={activeBot}
                  activeBotMood={
                    activeBot
                      ? getBotAvatarMood(activeTask, recentlyFinishedTaskIds.has(activeBot.taskId))
                      : 'open'
                  }
                  bots={bots}
                  guests={activeGuests}
                  isPlanResult={orchestrations.some((o) => o.resultTaskId === activeTask.id)}
                  isPlanJob={Boolean(planOfJob(orchestrations, activeTask.id))}
                  skills={skills}
                  runs={mainRuns}
                  eventsByRun={eventsByRun}
                  latestVerification={latestVerification}
                  verifyRunning={activeVerifyRunning}
                  rightPanelOpen={changesOpen}
                  inReviewSplit={false}
                  clis={clis}
                  usage={cliUsage}
                  onRefreshClis={() => void handleRescanClis()}
                  selectedProvider={taskComposerProvider}
                  selectedModel={taskComposerModel ?? undefined}
                  selectedEffort={taskComposerEffort ?? undefined}
                  onProviderModelChange={(p, m) => void handleProviderModelChange(p, m)}
                  onEffortChange={(effort) => void handleEffortChange(effort)}
                  selectedPermission={taskComposerPermission}
                  onPermissionChange={(mode) => void handlePermissionChange(mode)}
                  queuedNote={queuedNotesByTask[activeTask.id] ?? null}
                  onClearQueuedNote={() =>
                    setQueuedNotesByTask((prev) => {
                      const next = { ...prev };
                      delete next[activeTask.id];
                      return next;
                    })
                  }
                  onSendMessage={(prompt, provider, files, command) =>
                    void handleSendMessage(prompt, provider, files, command)
                  }
                  queue={activeQueue}
                  queueHandlers={queueHandlers}
                  onQueueMessage={(prompt, provider, files, now, command) =>
                    void handleQueueMessage(prompt, provider, files, now, command)
                  }
                  onSavePastedFile={handleSavePastedFile}
                  onStopRun={() => void handleStopRun()}
                  onStartPlan={canPlanHere ? startPlanHere : undefined}
                  {...testOffer}
                  {...commandProps}
                  onUseVersion={(path) => handleQueueNote(`Go on with this version: ${getFileMentionToken(path)}`, true)}
                  onOpenDiff={(file, line) => {
                    if (file) {
                      handleJumpToLocation(file, line);
                    } else {
                      handleViewChange('diff');
                    }
                  }}
                  onQuickVerify={isVisible('verify') ? handleQuickVerify : undefined}
                  onSendIssueToAuthor={(issue) => handleQueueNote(formatIssueNote(issue), true)}
                  onSendAllIssuesToAuthor={() => {
                    if (!latestVerification || latestVerification.issues.length === 0) return;
                    const combined = latestVerification.issues.map(formatIssueNote).join('\n\n---\n\n');
                    handleQueueNote(combined, true);
                  }}
                  onAnswerCommand={(run, command, allowed) => void handleAnswerCommand(run, command, allowed)}
                  onUndoRun={(runId) => void handleAskUndo(runId)}
                  onRedo={() => void handleRedo()}
                  composerRef={composerRef}
                  onNotify={notifyTask}
                  error={placeError}
                  onCloseError={closeError}
                />
                {sidePanel.present && (
                  <SidePanel
                    ref={sidePanel.ref}
                    open={sidePanelOpen}
                    tabs={taskTabs}
                    hasTools={hasTools}
                    onSelect={(id) => sideTabs.select(activeTask.id, id)}
                    onAdd={(kind) => sideTabs.add(activeTask.id, kind)}
                    onClose={(tool) => sideTabs.close(activeTask.id, tool)}
                  >
                    {activeTool?.kind === 'browser' ? (
                      <BrowserPanel key={activeTool.id} taskId={activeTool.id} onNotify={notifyTask} />
                    ) : activeTool?.file ? (
                      <FilePanel
                        key={activeTool.id}
                        client={client}
                        taskId={activeTask.id}
                        {...activeTool.file}
                        onNotify={notifyTask}
                      />
                    ) : activeTool?.kind === 'talk' ? (
                      <CrewTalk runs={activeRuns} eventsByRun={eventsByRun} bots={[...bots, ...activeGuests]} />
                    ) : activeTool?.kind === 'terminal' ? (
                      <TerminalPanel
                        key={activeTool.id}
                        taskId={activeTool.id}
                        cwd={activeTask.worktreePath}
                        look={`${currentTheme} ${themeMode} ${settings.themeOptions.accent}`}
                        insert={terminalInsert?.taskId === activeTask.id ? terminalInsert.command : undefined}
                        onInserted={() => setTerminalInsert(null)}
                      />
                    ) : activeTool?.kind === 'run' ? (
                      <TerminalPanel
                        key={`${activeTool.id} ${devServers[activeTask.id]?.start}`}
                        taskId={activeTool.id}
                        cwd={activeTask.worktreePath}
                        look={`${currentTheme} ${themeMode} ${settings.themeOptions.accent}`}
                        onRestart={() => void handleStartProject(activeTask)}
                        onFix={
                          settings.aiCommands && devServers[activeTask.id]?.status === 'failed'
                            ? () => {
                                setFixesRun(true);
                                setRunSettingsFor(activeTask.id);
                              }
                            : undefined
                        }
                      />
                    ) : !isWorkspaceTask ? (
                      <>
                        <PanelActions actions={panelActions} />
                        {artifacts}
                      </>
                    ) : (
                      <TaskInspector
                        task={activeTask}
                        actions={panelActions}
                        artifacts={artifacts}
                        diff={diffByTask[activeTask.id] ?? null}
                        clis={clis}
                        verifyRunning={activeVerifyRunning}
                        latestVerification={latestVerification}
                        onRunVerify={(id, tests) => void handleRunVerify(id, tests)}
                        onOpenReview={(file) => {
                          if (file) {
                            handleJumpToLocation(file);
                          } else {
                            handleViewChange('diff');
                          }
                        }}
                        onQuickVerify={handleQuickVerify}
                        onDiscardWorktree={handleDiscardWorktree}
                        branchInfo={branchInfoByTask[activeTask.id] ?? null}
                        onPushBranch={(title) => setPendingPush({ taskId: activeTask.id, title })}
                        pullRequest={activePullRequest}
                        onFixChecks={() => void handleFixChecks(activeTask.id)}
                        onOpenInEditor={
                          window.kumpanyaHost?.openInEditor
                            ? (targetPath) => {
                                void window.kumpanyaHost?.openInEditor(targetPath, 'code').then((res) => {
                                  if (!res.ok) notifyTask(res.error ?? 'Could not open editor', 'error');
                                });
                              }
                            : undefined
                        }
                        onOpenInTerminal={
                          window.kumpanyaHost?.openInTerminal
                            ? (cwd) => {
                                void window.kumpanyaHost?.openInTerminal(cwd).then((res) => {
                                  if (!res.ok) notifyTask(res.error ?? 'Could not open terminal', 'error');
                                });
                              }
                            : undefined
                        }
                        onRevealFolder={
                          window.kumpanyaHost?.openPath
                            ? (targetPath) => {
                                void window.kumpanyaHost?.openPath(targetPath);
                              }
                            : undefined
                        }
                      />
                    )}
                  </SidePanel>
                )}
              </div>
              </TerminalInsertProvider>
            ) : activeTask && activeView === 'diff' && activeTask.kind === 'workspace' ? (
              <div className="flex min-h-0 flex-1 overflow-hidden">
                {isWideForSplit && (
                  <StreamView
                    platform={platform}
                    task={activeTask}
                    activeBot={activeBot}
                    activeBotMood={
                      activeBot
                        ? getBotAvatarMood(activeTask, recentlyFinishedTaskIds.has(activeBot.taskId))
                        : 'open'
                    }
                    bots={bots}
                    guests={activeGuests}
                    isPlanResult={orchestrations.some((o) => o.resultTaskId === activeTask.id)}
                    isPlanJob={Boolean(planOfJob(orchestrations, activeTask.id))}
                    skills={skills}
                    runs={mainRuns}
                    eventsByRun={eventsByRun}
                    latestVerification={latestVerification}
                    verifyRunning={activeVerifyRunning}
                    rightPanelOpen={false}
                    inReviewSplit
                    clis={clis}
                    usage={cliUsage}
                    onRefreshClis={() => void handleRescanClis()}
                    selectedProvider={taskComposerProvider}
                    selectedModel={taskComposerModel ?? undefined}
                    selectedEffort={taskComposerEffort ?? undefined}
                    onProviderModelChange={(p, m) => void handleProviderModelChange(p, m)}
                    onEffortChange={(effort) => void handleEffortChange(effort)}
                    selectedPermission={taskComposerPermission}
                    onPermissionChange={(mode) => void handlePermissionChange(mode)}
                    queuedNote={queuedNotesByTask[activeTask.id] ?? null}
                    onClearQueuedNote={() =>
                      setQueuedNotesByTask((prev) => {
                        const next = { ...prev };
                        delete next[activeTask.id];
                        return next;
                      })
                    }
                    onSendMessage={(prompt, provider, files, command) =>
                    void handleSendMessage(prompt, provider, files, command)
                  }
                    queue={activeQueue}
                    queueHandlers={queueHandlers}
                    onQueueMessage={(prompt, provider, files, now, command) =>
                      void handleQueueMessage(prompt, provider, files, now, command)
                    }
                    onSavePastedFile={handleSavePastedFile}
                    onStopRun={() => void handleStopRun()}
                    onStartPlan={canPlanHere ? startPlanHere : undefined}
                  {...testOffer}
                  {...commandProps}
                    onUseVersion={(path) => handleQueueNote(`Go on with this version: ${getFileMentionToken(path)}`, true)}
                    onOpenDiff={(file, line) => {
                      if (file) {
                        handleJumpToLocation(file, line);
                      } else {
                        handleViewChange('diff');
                      }
                    }}
                    onQuickVerify={isVisible('verify') ? handleQuickVerify : undefined}
                    onSendIssueToAuthor={(issue) => handleQueueNote(formatIssueNote(issue), true)}
                    onSendAllIssuesToAuthor={() => {
                      if (!latestVerification || latestVerification.issues.length === 0) return;
                      const combined = latestVerification.issues.map(formatIssueNote).join('\n\n---\n\n');
                      handleQueueNote(combined, true);
                    }}
                    onAnswerCommand={(run, command, allowed) => void handleAnswerCommand(run, command, allowed)}
                    onUndoRun={(runId) => void handleAskUndo(runId)}
                    onRedo={() => void handleRedo()}
                    composerRef={composerRef}
                    onNotify={notifyTask}
                    error={placeError}
                    onCloseError={closeError}
                  />
                )}
                <DiffView
                  task={activeTask}
                  diff={diffByTask[activeTask.id] ?? null}
                  loading={diffLoading}
                  error={diffError}
                  jumpTarget={jumpTarget}
                  latestVerification={latestVerification}
                  asSidePanel={isWideForSplit}
                  onRefresh={() => void loadDiff(client, activeTask.id)}
                  onReturnToStream={() => handleViewChange('stream')}
                  onQueueLineComment={(note) => handleQueueNote(note, false)}
                  onSendIssueToAuthor={(issue) => handleQueueNote(formatIssueNote(issue), true)}
                  onCommitAndMerge={handleCommitAndMerge}
                  onCommitOnly={handleCommitOnly}
                  branchInfo={branchInfoByTask[activeTask.id] ?? null}
                  onPushBranch={(title) => setPendingPush({ taskId: activeTask.id, title })}
                  onDiscardWorktree={handleDiscardWorktree}
                  reviewMenu={
                    isVisible('verify') && (
                      <ReviewMenu
                        task={activeTask}
                        clis={clis}
                        running={activeVerifyRunning}
                        onRun={(id, tests) => void handleRunVerify(id, tests)}
                      />
                    )
                  }
                />
              </div>
            ) : !activeProject ? (
              <NoProjectEmptyState
                clis={clis}
                canPickDirectory={canPickDirectory}
                onPickDirectory={() => void handlePickDirectory()}
                onOpenPath={(p) => void handleOpenProjectPath(p)}
                onStartChat={() => void handleNewChat()}
                loading={projectBusy}
                error={projectError}
              />
            ) : (
              <NewTaskEmptyState
                projectId={activeProject.id}
                projects={projects}
                onProjectChange={setActiveProjectId}
                platform={platform}
                baseBranch={activeProject.baseBranch}
                provider={newTaskProvider}
                model={newTaskModel ?? undefined}
                effort={newTaskEffort ?? undefined}
                permissionMode={newTaskPermission}
                useWorktree={newTaskUseWorktree}
                clis={clis}
                bots={bots}
                skills={skills}
                onRefreshClis={() => void handleRescanClis()}
                onProviderModelChange={(nextProvider, nextModel) => {
                  setNewTaskProvider(nextProvider);
                  setNewTaskModel(nextModel);
                  const supported = getSupportedEfforts(
                    nextProvider,
                    nextModel ?? undefined,
                    clis,
                  );
                  if (newTaskEffort && !supported.levels.includes(newTaskEffort)) {
                    setNewTaskEffort(null);
                  }
                }}
                onEffortChange={setNewTaskEffort}
                onPermissionChange={setNewTaskPermission}
                onWorktreeChange={setNewTaskUseWorktree}
                onStartTask={(prompt, files, command) => void handleStartNewTask(prompt, files, command)}
                commands={newTaskCommands}
                onAction={runCommand}
                mode={newTaskMode}
                onModeChange={setNewTaskMode}
                canUseCrew={isVisible('orchestrator')}
                onStartPlan={(goal, files) =>
                  void handleStartPlan(goal, files, newTaskProvider, newTaskModel).then((started) => {
                    if (!started) return;
                    clearDraft(`new:${activeProject.id}`);
                    setNewTaskMode(null);
                  })
                }
                openTasks={openTasks}
                tasks={tasks}
                commits={recentCommits}
                onSelectTask={handleSelectTask}
                onSelectCommit={(hash) => {
                  setActiveView('commits');
                  void loadCommits(client, activeProject.id, hash);
                }}
                onSavePastedFile={handleSavePastedFile}
                onNotify={notify}
                usage={cliUsage}
                onLoadIssues={() => client.rpc('issue.list', { projectId: activeProject.id })}
                onReadIssue={async (number) =>
                  (await client.rpc('issue.read', { projectId: activeProject.id, number })).message
                }
                error={placeError}
                onCloseError={closeError}
                busy={creatingTask || orchPlanningBusy}
              />
            )}
            {placeError && !hasMessageBox && (
              <ErrorStrip
                standalone
                message={placeError}
                onClose={closeError}
                className="[anchor-name:--composer]"
              />
            )}
          </main>
          </FileLinksProvider>
        </div>
      </div>
      </div>

      {/* Command Palette (Ctrl/Cmd+K) */}
      <CommandPalette
        open={paletteOpen}
        platform={platform}
        theme={themeMode}
        look={currentTheme}
        projects={projects}
        tasks={tasks}
        bots={bots}
        orchestrations={orchestrations}
        hasActiveProject={Boolean(activeProject)}
        hasActiveTask={Boolean(activeTask)}
        hasWorkspaceTask={Boolean(activeTask && activeTask.kind === 'workspace')}
        onClose={() => setPaletteOpen(false)}
        onNewTask={handleNewTask}
        onNewChat={() => void handleNewChat()}
        onNewBot={openNewBotPage}
        onOpenCommits={handleOpenCommits}
        onOpenOrchestrate={() => {
          if (activeProject) handleOpenOrchestrateForProject(activeProject.id);
        }}
        onSelectOrchestration={handleSelectOrchestration}
        onSelectTask={handleSelectTask}
        onSelectProject={handleSelectProject}
        onSwitchView={handleViewChange}
        onOpenLibrary={openLibrary}
        onVerify={handleQuickVerify}
        onToggleTheme={handleToggleTheme}
        onOpenThemes={() => {
          setThemesSide(null);
          setActiveView('themes');
        }}
        onSelectTheme={(theme) => void handleSelectTheme(theme)}
        onOpenShortcuts={() => openSettings('shortcuts')}
        onOpenSettings={() => openSettings('general')}
        onRescanClis={() => void handleRescanClis()}
        onSearchMessages={handleSearchMessages}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        clis={clis}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
        onRescanClis={scanClis}
        rescanning={rescanning}
        projects={projects}
        projectId={activeProjectId}
        onSuggestChecks={suggestChecks}
        onSaveProject={handleSaveProjectTests}
        onBrowseThemes={(forSide) => {
          setThemesSide(forSide);
          setSettingsOpen(false);
          setActiveView('themes');
        }}
        storage={{
          client,
          runningTaskIds: new Set(Object.values(devServers).filter(isRunning).map((s) => s.taskId)),
          onReleaseTask: async (taskId) => {
            await Promise.all([closeTerminals(taskId), window.kumpanyaHost?.devServer.stop(taskId)]);
          },
          onOpenTask: (taskId) => {
            setSettingsOpen(false);
            handleSelectTask(taskId);
          },
        }}
        onWriteTests={(projectId) => {
          setSettingsOpen(false);
          prependDraft(`new:${projectId}`, FIRST_TESTS_PROMPT, []);
          setActiveProjectId(projectId);
          setActiveTaskId(null);
          setActiveView('stream');
        }}
      />

      {pendingUndo && (
        <ConfirmDialog
          open
          danger={false}
          title="Take back this message?"
          description={pendingUndo.description}
          confirmLabel="Take back"
          busyLabel="Taking back…"
          busy={undoBusy}
          onCancel={() => setPendingUndo(null)}
          onConfirm={handleUndo}
        />
      )}
      {runSettingsProject && runSettingsTask && (
        <RunSettingsDialog
          key={runSettingsFor}
          project={runSettingsProject}
          onSuggest={() => client.rpc('project.suggestRun', { projectId: runSettingsProject.id })}
          onAsk={settings.aiCommands ? () => askCommands(runSettingsTask) : undefined}
          isFix={fixesRun}
          onTellBot={() => void tellBotAboutRun(runSettingsTask)}
          onSave={handleSaveRun}
          onClose={() => setRunSettingsFor(null)}
        />
      )}
      {pushTask && (
        <ConfirmDialog
          open
          danger={false}
          title={opensPullRequest ? 'Open a pull request?' : 'Push this branch?'}
          description={
            opensPullRequest
              ? `This commits any open changes, pushes ${pushTask.branchName} to origin and opens a pull request into ${pushTask.baseBranch} on GitHub. Your first message in this task becomes the description.`
              : `This commits any open changes and pushes ${pushTask.branchName} to origin.`
          }
          confirmLabel={opensPullRequest ? 'Open pull request' : 'Push'}
          busyLabel="Pushing…"
          busy={pushBusy}
          onCancel={() => setPendingPush(null)}
          onConfirm={handlePushBranch}
        />
      )}

      <NewsCards cards={newsCards} onOpen={handleOpenNews} onRemove={removeNews} />
    </div>
  );
}
