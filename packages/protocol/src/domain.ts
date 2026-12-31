import type { OwnTheme, OwnThemeId, ThemeAnswer, ThemeQuestion } from './own-themes.js';
import type { LowQuota } from './quota.js';
import type { RiskArea } from './risk.js';
import type { BotAvatar } from './bots.js';
import type { AgentEvent } from './events.js';
import type { BotSchedule } from './schedule.js';
import type {
  CliUsageSummary,
  DetectedCli,
  EffortLevel,
  PermissionMode,
  ProviderId,
} from './providers.js';

export type TaskKind = 'workspace' | 'chat' | 'bot';

export type TaskStatus =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'verified'
  | 'error'
  | 'settled';

export type VerificationVerdict = 'pass' | 'concerns' | 'fail';

export type VerificationSeverity = 'blocker' | 'major' | 'minor' | 'nit';

export interface Project {
  id: string;
  name: string;
  path: string;
  baseBranch: string;
  /** How the project starts. Missing until the user has set it up. */
  run?: ProjectRun;
  /** How the jobs of plans are tested. Missing until the user has agreed to the commands. */
  checks?: ProjectChecks;
  /** False when bots should not write tests for what they build. */
  growTests?: false;
  createdAt: string;
  lastOpenedAt: string;
}

export interface ProjectRun {
  /** Starts the project. `{port}` stands for the port of the task, which is also in PORT. */
  command: string;
  /** Runs once in a new worktree, before the first start. */
  setup: string;
  /** Files Git ignores that a new worktree needs, relative to the project. */
  copy: string[];
}

/** A start that ended with an error. */
export interface RunFailure {
  taskId: string;
  command: string;
  setup: string;
  output: string;
}

/** What a small model thinks of a project. Nothing of it runs before the user agrees. */
export interface CommandGuess {
  command: string;
  setup: string;
  test: string;
  /** One sentence for the user. */
  reason: string;
  /** The model that answered. */
  by: string;
  /** Another command does not help, something in the project has to change. */
  isProjectFault: boolean;
}

/** Commands the app runs by itself on the work of a job. */
export interface ProjectChecks {
  /** Empty when the project has no tests. */
  test: string;
  /** Runs once in a new worktree, before its first test. */
  setup: string;
}

/** What to start in the folder of a task. */
export interface RunPlan {
  folder: string;
  command: string;
  /** Only when it did not run here yet. */
  setup?: string;
  /** An empty file that says the setup went well. */
  marker?: string;
}

export interface CommitSummary {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
}

export interface Bot {
  id: string;
  slug: string;
  name: string;
  role: string;
  instructions: string;
  provider: ProviderId;
  model?: string;
  effort?: EffortLevel;
  permissionMode: PermissionMode;
  projectId: string | null;
  taskId: string;
  avatar: BotAvatar;
  schedule?: BotSchedule;
  createdAt: string;
  updatedAt: string;
}

export interface SkillInfo {
  name: string;
  description: string;
  source: 'project' | 'global';
  filePath: string;
}

/** How a message was sent. It changes what the bot is told, not what the user wrote. */
export type RunCommand =
  /** Only reads and answers with a plan. The next message has the usual rights again. */
  | { name: 'plan' }
  /** Makes several pages to choose from. */
  | { name: 'versions'; count: number }
  /** Sets the goal of the task. From round 2 on the app wrote the message. */
  | { name: 'goal'; round: number; reason?: string };

export const MAX_VERSIONS = 5;
/** Runs for one goal before the app asks. */
export const MAX_GOAL_ROUNDS = 10;

/** What a bot works on until a small model says that it is reached. */
export interface TaskGoal {
  text: string;
  round: number;
  /** The round after which the user is asked. */
  maxRounds: number;
  state: 'active' | 'checking' | 'held' | 'met';
  /** What is missing, or why it is on hold. */
  reason?: string;
  /** A limit that is nearly used up, and that the user has accepted. */
  quotaId?: string;
}

/** A message that waits until the current run of its task has ended. */
export interface QueuedMessage {
  id: string;
  at: string;
  text: string;
  attachments: string[];
  provider?: ProviderId;
  model?: string;
  effort?: EffortLevel;
  permissionMode?: PermissionMode;
  command?: RunCommand;
}

/** Work the user took back. It can come back until the next message. */
export interface TaskUndo {
  /** The runs that were taken back, the first one first. */
  runIds: string[];
  files: string[];
  /** Snapshots of the folder without and with the work. */
  without: string;
  with: string;
  sessionId?: string;
}

/** A document, page or picture that a bot made in a task. */
export interface Artifact {
  /** Relative to the folder of the task, with forward slashes. */
  path: string;
  /** The run that made it. */
  runId: string;
  at: string;
}

const ARTIFACT_RE =
  /\.(html?|mdx?|pdf|svg|png|jpe?g|gif|webp|csv|docx?|xlsx?|pptx?|mp4|m4v|webm|mov|mp3|wav|ogg|m4a|aac|flac|opus|ipynb|mmd|mermaid)$/i;

/** Files people look at, unlike source code. */
export function isArtifactPath(file: string): boolean {
  return ARTIFACT_RE.test(file);
}

/** One sheet of a table file. Rows can differ in length. */
export interface Sheet {
  name: string;
  rows: string[][];
  /** There is more than `rows` holds. */
  isCut: boolean;
}

export interface FileContent {
  path: string;
  /** The folder it was found in. It differs from the task's once a worktree is merged. */
  root: string;
  absolutePath: string;
  kind: 'text' | 'image' | 'video' | 'audio' | 'pdf' | 'word' | 'sheets' | 'binary';
  /** Only for kind `word`: safe HTML without scripts. */
  html?: string;
  /** Only for kind `sheets`. */
  sheets?: Sheet[];
  /** Missing for files that are not text. */
  text?: string;
  /** Only the start of the file is in `text`. */
  truncated?: boolean;
  size: number;
  /** Changes whenever the file is written. */
  version: number;
}

export interface Task {
  id: string;
  projectId: string | null;
  kind: TaskKind;
  botId?: string;
  permissionMode: PermissionMode;
  title: string;
  provider: ProviderId;
  model?: string;
  effort?: EffortLevel;
  branchName: string;
  worktreePath: string;
  baseBranch: string;
  useWorktree: boolean;
  sessionId?: string;
  status: TaskStatus;
  diffAdded: number;
  diffRemoved: number;
  changedFilesCount: number;
  latestVerifyVerdict?: VerificationVerdict;
  prUrl?: string;
  archived?: boolean;
  /** Sent one by one, each after a run that went well. */
  queue?: QueuedMessage[];
  goal?: TaskGoal;
  undo?: TaskUndo;
  /** Newest last. */
  artifacts?: Artifact[];
  createdAt: string;
  updatedAt: string;
}

/** A folder of a task on the disk, or one whose project was removed. Sizes are in bytes. */
export interface StoredWorktree {
  path: string;
  /** The title of the task, or the name of the folder. */
  name: string;
  /** Null when the project is no longer in the app. */
  projectName: string | null;
  taskId: string | null;
  archived: boolean;
  usedAt: string;
  /** Why it cannot be deleted: a bot works in it, or a plan still needs it. */
  held: 'busy' | 'plan' | null;
  /** Files with changes that are not committed. */
  files: number;
  /** Commits that exist on no other branch. */
  commits: number;
  /** Git could not tell what is inside. */
  unknown: boolean;
  /** Installed packages, which can be installed again. */
  packages: number;
  code: number;
}

export interface StorageUsage {
  worktrees: StoredWorktree[];
  chats: number;
  attachments: number;
}

/** A worktree with the work the user knows is lost with it. */
export type WorktreeRef = Pick<StoredWorktree, 'path' | 'files' | 'commits' | 'unknown'>;

export type OrchestrationStatus =
  | 'planning'
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type OrchestrationSubtaskStatus =
  | 'pending'
  | 'running'
  /** The bot asked the user something and goes on with the answer. */
  | 'waiting'
  | 'done'
  | 'error'
  | 'cancelled';

/** What a bot of a plan wants to know from the user. */
export interface JobQuestion {
  id: string;
  at: string;
  text: string;
  /** Answers to pick from. The user can always write another one. */
  options: string[];
  /** The message of the plan that answered it. */
  answerId?: string;
  /** Only when the app asks, not the bot: the answer that lets the job go on as it is. */
  accept?: string;
  /** Areas the accepting answer allows. */
  risks?: RiskArea[];
  /** The state of the files that the accepting answer lets through without further checks. */
  work?: string;
}

export interface CheckResult {
  state: 'passed' | 'failed' | 'skipped';
  /** Why it was skipped, or what the reviewer said. */
  note?: string;
}

/** Tests and review of a job. Its work joins the result only after both. */
export interface JobChecks {
  /** What happens right now, or where it was when the plan stopped. */
  stage?: 'test' | 'review' | 'fix';
  tests?: CheckResult;
  review?: CheckResult;
  /** How often each failed since the user last decided about this job. */
  testFails: number;
  reviewFails: number;
  /** What the last review found, for the one after it. Missing once a review passed. */
  findings?: string;
  /** The state of the files that passed. The same files are never checked twice. */
  passedWork?: string;
  /** The tests also passed on this work combined with the work of the jobs before it. */
  together?: boolean;
  /** How many test files the job added or changed. Missing when it changed no code. */
  testFiles?: number;
}

/** A bot the planner made for one plan. It joins the crew only when the user adds it. */
export interface GuestBot {
  id: string;
  name: string;
  role: string;
  instructions: string;
  avatar: BotAvatar;
}

export interface OrchestrationSubtask {
  id: string;
  /** A bot of the crew or a guest of this plan. */
  botId?: string;
  /** Why the planner left the bot's usual CLI, model or effort. */
  modelReason?: string;
  title: string;
  ownedPaths: string[];
  prompt: string;
  provider: ProviderId;
  model?: string;
  effort?: EffortLevel;
  permissionMode: PermissionMode;
  taskId?: string;
  /** Jobs that must be done first. This one starts with their work in its folder. */
  dependsOn?: string[];
  status: OrchestrationSubtaskStatus;
  /** Why the job failed, when it was not the bot. */
  error?: string;
  /** Areas the plan says this job touches. */
  risks?: RiskArea[];
  /** More areas, which the user allowed after the work was done. */
  allowedRisks?: RiskArea[];
  checks?: JobChecks;
  /** What the folder held before this job changed it. */
  base?: string;
  /** Runs the plan started. Others in the same task come from the user writing there. */
  runIds?: string[];
  /** The job's work as it was last added to the result. */
  snapshot?: string;
  /** The bot is settling lines that other jobs changed too. */
  conflict?: { mine: string; theirs: string; files: string[]; round: number };
  /** Everything the bot asked the user in this job. */
  questions?: JobQuestion[];
  /** The one it still needs an answer to. */
  openQuestionId?: string;
}

/** The question a bot waits with. A job that was stopped asks again when it needs to. */
export function getOpenQuestion(job: OrchestrationSubtask): JobQuestion | undefined {
  if (!['running', 'waiting', 'done'].includes(job.status)) return undefined;
  return job.questions?.find((q) => q.id === job.openQuestionId);
}

/** How a prompt starts when a bot was stopped to read a message. */
export const INTERRUPTION_START = 'The user interrupted your last step';
/** How prompts start that send a bot back to its work after a check. */
export const TESTS_FAILED_START = 'The app ran the tests on your work and they failed';
export const TOGETHER_FAILED_START =
  'Your work passed the tests alone. The app ran them again with the work of the other jobs and they failed';
export const REVIEW_FAILED_START = 'Another model reviewed your work and found problems';

/** What the user wrote to the bots of a running plan. */
export interface PlanMessage {
  id: string;
  at: string;
  text: string;
  /** Jobs it was written to. */
  jobIds: string[];
  /** True when it was for everyone still at work, not for bots picked by the user. */
  toAll: boolean;
  /** Jobs whose bot has not read it yet. A bot reads between two runs, never during one. */
  unreadBy: string[];
}

/** A change the user asked for before the jobs started. The planner makes the plan again for it. */
export interface PlanRequest {
  id: string;
  at: string;
  text: string;
  /** The user wants the first tests of the project as the first job. */
  kind?: 'tests';
  /** Why the planner could not do it. The plan before it stays then. */
  error?: string;
}

export interface Orchestration {
  id: string;
  projectId: string;
  title: string;
  goal: string;
  plannerProvider: ProviderId;
  plannerModel?: string;
  plannerRunId?: string;
  planSummary?: string;
  status: OrchestrationStatus;
  subtasks: OrchestrationSubtask[];
  guests: GuestBot[];
  messages: PlanMessage[];
  requests: PlanRequest[];
  /** What the planner had to guess about the goal. */
  assumptions: string[];
  /** Why no new job starts. It ends when the user goes on or the limit resets. */
  quotaHold?: LowQuota;
  /** Low limits the user went on with. */
  quotaAccepted: string[];
  /** The task whose conversation led to this plan. */
  fromTaskId?: string;
  /** The task that holds the combined work of all jobs. */
  resultTaskId?: string;
  /** Snapshot of the combined work, only for merging. */
  resultCommit?: string;
  createdAt: string;
  updatedAt: string;
}

/** A guest in the shape everything else expects from a bot. */
export function guestAsBot(guest: GuestBot, job: OrchestrationSubtask): Bot {
  return {
    ...guest,
    slug: guest.id,
    provider: job.provider,
    model: job.model,
    effort: job.effort,
    permissionMode: job.permissionMode,
    projectId: null,
    taskId: job.taskId ?? '',
    createdAt: '',
    updatedAt: '',
  };
}

export interface RunRecord {
  id: string;
  taskId: string | null;
  /**
   * 'ask' is a bot answering a teammate inside another bot's run, 'btw' a question on the side that
   * the conversation never hears of, and 'compact' a summary that takes the place of what was said.
   */
  kind: 'author' | 'verify' | 'ask' | 'btw' | 'compact';
  command?: RunCommand;
  /** The run that asked. Only for 'ask'. */
  parentRunId?: string;
  provider: ProviderId;
  model?: string;
  effort?: EffortLevel;
  botId?: string;
  prompt: string;
  status: 'running' | 'success' | 'error' | 'cancelled';
  sessionId?: string;
  exitCode?: number | null;
  costUsd?: number;
  durationMs?: number;
  /** Snapshots of the folder around the run. The same one when it changed no files. */
  before?: string;
  after?: string;
  /** The user took its work back. */
  undone?: boolean;
  startedAt: string;
  completedAt?: string;
}

export interface DiffFileStat {
  path: string;
  oldPath?: string;
  status: 'M' | 'A' | 'D' | 'R' | 'U';
  added: number;
  removed: number;
  binary: boolean;
}

export interface DiffResult {
  files: DiffFileStat[];
  patch: string;
  totalAdded: number;
  totalRemoved: number;
  fingerprint: string;
}

export interface VerificationIssue {
  severity: VerificationSeverity;
  file?: string;
  line?: number;
  title: string;
  detail: string;
  suggestedFix?: string;
}

export interface VerificationRecord {
  id: string;
  taskId: string | null;
  projectId?: string;
  commitHash?: string;
  commitSubject?: string;
  runId: string;
  authorProvider: ProviderId;
  verifierProvider: ProviderId;
  verdict: VerificationVerdict;
  summary: string;
  issues: VerificationIssue[];
  mutatedWorktree: boolean;
  createdAt: string;
}

/** Parts of the window a user can hide. Hidden parts stay reachable from the command palette. */
export const UI_PARTS = ['usageBar', 'bots', 'verify', 'commitReview', 'orchestrator'] as const;
export type UiPart = (typeof UI_PARTS)[number];

export const THEME_IDS = [
  'light',
  'dark',
  'alps',
  'rain',
  'orbit',
  'horizon',
  'dunes',
  'aurora',
  'volcano',
  'library',
  'street',
  'hills',
  'lantern',
  'grotesque',
  'lagoon',
  'meadow',
  'winter',
  'babel',
  'wave',
  'amphora',
  'iznik',
  'karagoz',
  'kilim',
  'bosphorus',
  'terminal',
  'amber',
  'blueprint',
  'manuscript',
  'newsprint',
  'ink',
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/** Which picture is behind the window: the theme's, the user's own, or none. */
export const PICTURE_SOURCES = ['theme', 'own', 'none'] as const;
export type PictureSource = (typeof PICTURE_SOURCES)[number];

/** Which of the two chosen themes the window has. `system` follows the computer, `schedule` the clock. */
export const THEME_MODES = ['system', 'light', 'dark', 'schedule'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** Whether a time of the day lies in the light part. All of them are `HH:MM`. */
export function isLightTime(time: string, lightFrom: string, darkFrom: string): boolean {
  if (lightFrom <= darkFrom) return time >= lightFrom && (time < darkFrom || lightFrom === darkFrom);
  return time >= lightFrom || time < darkFrom;
}

export interface ThemeOptions {
  mode: ThemeMode;
  /** For `schedule`, as `HH:MM`. */
  lightFrom: string;
  darkFrom: string;
  /** Hex color such as #2a62e4, or null for the theme's own. */
  accent: string | null;
  picture: PictureSource;
  /** Draw the user's own picture as large dithered pixels. */
  pixels: boolean;
  /** Let the pictures of the themes move. */
  motion: boolean;
  /** Percent of the picture that shows on the start screen. */
  strength: number;
  /** The same for a conversation, where text has to stay easy to read. */
  chatStrength: number;
  /** Let the picture go on behind the sidebar. Without it the sidebar is solid and only takes its hues. */
  sidebarPicture: boolean;
  /** Percent of the sidebar's own color. The rest comes from the picture. */
  sidebarTint: number;
  /** Percent of what lies behind the window that shows through it. */
  transparency: number;
  /** Use the CSS that themes of the user bring along. */
  customStyles: boolean;
}

/** Above this, text is hard to read. */
export const MAX_TRANSPARENCY = 50;

export const DEFAULT_THEME_OPTIONS: ThemeOptions = {
  mode: 'system',
  lightFrom: '07:00',
  darkFrom: '19:00',
  accent: null,
  picture: 'theme',
  pixels: false,
  motion: true,
  strength: 90,
  chatStrength: 30,
  sidebarPicture: true,
  sidebarTint: 62,
  transparency: 0,
  customStyles: true,
};

/** When a plan waits for the user before it starts. */
export const PLAN_APPROVALS = ['always', 'big', 'never'] as const;
export type PlanApproval = (typeof PLAN_APPROVALS)[number];

export interface AppSettings {
  /** The theme for a light and for a dark window. Any theme fits in both, also the same one. */
  lightTheme: ThemeId | OwnThemeId;
  darkTheme: ThemeId | OwnThemeId;
  themeOptions: ThemeOptions;
  defaultProvider: ProviderId;
  defaultModels?: Partial<Record<ProviderId, string>>;
  worktreeRoot?: string;
  cliOverrides: Partial<Record<ProviderId, string>>;
  /** Desktop notification when an agent finishes in the background. */
  notifications: boolean;
  /** Let agents use the built-in browser. */
  agentBrowser: boolean;
  /** Let bots ask each other for help while they work. */
  botTalk: boolean;
  /** How many jobs of plans may run at the same time. The rest wait. */
  maxParallelJobs: number;
  planApproval: PlanApproval;
  /** Let another CLI review the work of every job in a plan. */
  reviewJobs: boolean;
  /** Let a small model name new chats. */
  autoTitles: boolean;
  /** Let a small model look for the commands that start and test a project. */
  aiCommands: boolean;
  hiddenParts: UiPart[];
}

/** Title of a chat before its first message. */
export const NEW_CHAT_TITLE = 'New chat';

export const MAX_PARALLEL_JOBS = 8;

export type MergeStrategy = 'squash' | 'rebase' | 'merge';

export interface MergeResult {
  ok: boolean;
  strategy: MergeStrategy;
  commitHash?: string;
  conflictDetails?: string;
}

export interface BranchInfo {
  /** Commits on the task branch that the base branch does not have. */
  ahead: number;
  hasRemote: boolean;
  isGithub: boolean;
  /** Commits that no branch on the remote has. */
  unpushed: number;
}

export interface PushResult {
  pushed: true;
  prUrl?: string;
  /** Page for opening the pull request by hand when gh could not do it. */
  compareUrl?: string;
  note?: string;
}

export interface PullRequest {
  projectId: string;
  number: number;
  title: string;
  url: string;
  branch: string;
  draft: boolean;
  updatedAt: string;
  checks: 'failed' | 'running' | 'passed' | null;
  review: 'approved' | 'changes' | null;
}

export interface Issue {
  number: number;
  title: string;
  url: string;
  labels: string[];
  updatedAt: string;
}

export interface ProjectIssue extends Issue {
  projectId: string;
  /** The task or plan that was started from it. */
  taskId?: string;
  planId?: string;
}

export interface IssueList {
  /** Open issues, latest change first. */
  items: ProjectIssue[];
  /** One line for each project that could not be read. */
  errors: string[];
  githubProjects: number;
}

export interface PullRequestList {
  /** Open pull requests, latest change first. */
  items: PullRequest[];
  /** One line for each project that could not be read. */
  errors: string[];
  githubProjects: number;
}

export interface MessageMatch {
  taskId: string;
  runId: string;
  snippet: string;
}

export interface RpcMethodMap {
  health: {
    params: Record<string, never>;
    result: {
      ok: true;
      version: string;
      nodeVersion: string;
      pid: number;
      kumpanyaHome: string;
      /** Agent processes currently running, including planners and reviewers. */
      activeRuns: number;
    };
  };
  'cli.detect': {
    params: { rescan?: boolean };
    result: DetectedCli[];
  };
  'cli.usage': {
    params: { refresh?: boolean };
    result: CliUsageSummary[];
  };
  'project.list': {
    params: Record<string, never>;
    result: Project[];
  };
  'project.add': {
    params: { path: string };
    result: Project;
  };
  'storage.read': {
    params: Record<string, never>;
    result: StorageUsage;
  };
  /** Both give back the folders that were left alone, because they are in use or hold new work. */
  'storage.removePackages': {
    params: { paths: string[] };
    result: { failed: string[] };
  };
  'storage.removeWorktrees': {
    params: { worktrees: WorktreeRef[] };
    result: { failed: string[] };
  };
  'project.remove': {
    params: { projectId: string };
    result: { ok: true };
  };
  'project.suggestRun': {
    params: { projectId: string };
    result: ProjectRun;
  };
  /** Asks a small model how the project starts, or why a start failed. */
  'project.askCommands': {
    params: { projectId: string; failure?: RunFailure };
    result: CommandGuess;
  };
  'project.setRun': {
    params: { projectId: string; run: ProjectRun };
    result: Project;
  };
  'project.suggestChecks': {
    params: { projectId: string };
    /** `reason` says where a small model found the command. */
    result: ProjectChecks & { reason?: string };
  };
  'project.setChecks': {
    params: { projectId: string; checks: ProjectChecks };
    result: Project;
  };
  'project.setGrowTests': {
    params: { projectId: string; grow: boolean };
    result: Project;
  };
  /** Whether a task changed code in a project without tests. */
  'task.lacksTests': {
    params: { taskId: string };
    result: { lacksTests: boolean };
  };
  'project.commits': {
    params: { projectId: string; limit?: number };
    result: CommitSummary[];
  };
  'project.commitDiff': {
    params: { projectId: string; commitHash: string };
    result: DiffResult;
  };
  'project.reviewCommit': {
    params: {
      projectId: string;
      commitHash: string;
      verifierProvider: ProviderId;
      verifierModel?: string;
    };
    result: { run: RunRecord; verification: VerificationRecord; diff: DiffResult };
  };
  'bot.list': {
    params: Record<string, never>;
    result: Bot[];
  };
  'bot.create': {
    params: {
      name: string;
      role?: string;
      instructions: string;
      provider: ProviderId;
      model?: string;
      effort?: EffortLevel;
      permissionMode?: PermissionMode;
      projectId?: string | null;
      avatar?: BotAvatar;
      schedule?: BotSchedule | null;
    };
    result: Bot;
  };
  'bot.update': {
    params: {
      botId: string;
      name?: string;
      role?: string;
      instructions?: string;
      provider?: ProviderId;
      model?: string | null;
      effort?: EffortLevel | null;
      permissionMode?: PermissionMode;
      projectId?: string | null;
      avatar?: BotAvatar;
      schedule?: BotSchedule | null;
    };
    result: Bot;
  };
  'bot.delete': {
    params: { botId: string };
    result: { ok: true };
  };
  'skill.list': {
    params: { projectId?: string | null; taskId?: string | null };
    result: SkillInfo[];
  };
  'task.list': {
    params: { projectId?: string | null; kind?: TaskKind };
    result: Task[];
  };
  'task.create': {
    params: {
      projectId: string | null;
      kind?: TaskKind;
      botId?: string;
      permissionMode?: PermissionMode;
      title: string;
      provider: ProviderId;
      model?: string;
      effort?: EffortLevel;
      useWorktree?: boolean;
      baseBranch?: string;
    };
    result: Task;
  };
  'task.updatePermission': {
    params: { taskId: string; permissionMode: PermissionMode };
    result: Task;
  };
  'task.updateModel': {
    params: { taskId: string; model: string | null };
    result: Task;
  };
  'task.updateEffort': {
    params: { taskId: string; effort: EffortLevel | null };
    result: Task;
  };
  'orchestration.list': {
    params: { projectId?: string };
    result: Orchestration[];
  };
  'orchestration.plan': {
    params: {
      projectId: string;
      goal: string;
      plannerProvider: ProviderId;
      plannerModel?: string;
      attachments?: string[];
      /** The planner reads what was said in this task. */
      fromTaskId?: string;
    };
    result: Orchestration;
  };
  /** Makes a plan that has not started again. Without a text it only tries once more. */
  'orchestration.revise': {
    params: { orchestrationId: string; text?: string; kind?: 'tests' };
    result: Orchestration;
  };
  'orchestration.updateSubtasks': {
    params: {
      orchestrationId: string;
      subtasks: Array<{
        id: string;
        /** A new bot brings its own CLI, model, effort and permission. */
        botId?: string;
        title?: string;
        prompt?: string;
        ownedPaths?: string[];
        provider?: ProviderId;
        model?: string | null;
        effort?: EffortLevel | null;
        permissionMode?: PermissionMode;
      }>;
    };
    result: Orchestration;
  };
  'orchestration.execute': {
    params: { orchestrationId: string };
    result: Orchestration;
  };
  /** Writes to the bots of a started plan. Without jobs, to everyone who is not done. */
  'orchestration.message': {
    params: {
      orchestrationId: string;
      text: string;
      jobIds?: string[];
      /** Stops what these bots are doing, so that they read it at once. */
      now?: boolean;
    };
    result: Orchestration;
  };
  /** Stops the bots that have not read a message yet, so that they read it at once. */
  'orchestration.sendNow': {
    params: { orchestrationId: string; messageId: string };
    result: Orchestration;
  };
  /** Takes a message back from the bots that have not read it yet. */
  'orchestration.unsend': {
    params: { orchestrationId: string; messageId: string };
    result: Orchestration;
  };
  /** Adds a guest of a plan to the crew. */
  'orchestration.goOn': {
    params: { orchestrationId: string };
    result: Orchestration;
  };
  'orchestration.keepGuest': {
    params: { orchestrationId: string; guestId: string };
    result: Bot;
  };
  'orchestration.cancel': {
    params: { orchestrationId: string };
    result: { ok: true };
  };
  'orchestration.delete': {
    params: { orchestrationId: string };
    result: { ok: true };
  };
  'task.rename': {
    params: { taskId: string; title: string };
    result: Task;
  };
  'task.run': {
    params: {
      taskId: string;
      prompt: string;
      provider?: ProviderId;
      model?: string;
      effort?: EffortLevel;
      permissionMode?: PermissionMode;
      /** Absolute paths of files the agent should look at. */
      attachments?: string[];
      command?: RunCommand;
      /** A command line the user allows for this run only, exactly as written. */
      allowCommand?: string;
    };
    result: RunRecord;
  };
  /** Answers a question about the task without changing anything, also while a bot works. */
  'task.btw': {
    params: { taskId: string; question: string; provider?: ProviderId; model?: string; effort?: EffortLevel };
    result: RunRecord;
  };
  /** Replaces the memory of the bot by a summary. The messages stay. */
  'task.compact': {
    params: { taskId: string };
    result: RunRecord;
  };
  /** Goes on with a goal that is on hold, or forgets it. */
  'task.goal': {
    params: { taskId: string; action: 'resume' | 'remove' };
    result: { ok: true };
  };
  /** Sends a message once the task is free. In a job of a plan it goes to the plan's messages. */
  'task.queue': {
    params: RpcMethodMap['task.run']['params'] & {
      /** Stops the current run first, so that the bot reads it at once. */
      now?: boolean;
    };
    result: { ok: true };
  };
  'task.unqueue': {
    params: { taskId: string; messageId: string };
    result: { ok: true };
  };
  /** Sends a waiting message before all others, and stops the current run for it. */
  'task.sendQueued': {
    params: { taskId: string; messageId: string };
    result: { ok: true };
  };
  /** What taking back a run and everything after it would change. */
  'task.undoPreview': {
    params: { taskId: string; runId: string };
    /** `editedLater` are those that changed after the bot was done, for example by the user. */
    result: { files: string[]; editedLater: string[] };
  };
  'task.undo': {
    params: { taskId: string; runId: string };
    result: { ok: true };
  };
  /** Brings back what was taken back last. */
  'task.redo': {
    params: { taskId: string };
    result: { ok: true };
  };
  /** Gets the folder of a task ready for starting the project in it. */
  'task.prepareRun': {
    params: { taskId: string };
    result: RunPlan;
  };
  'task.cancel': {
    params: { taskId: string; runId?: string };
    result: { cancelled: boolean };
  };
  'task.diff': {
    params: { taskId: string };
    result: DiffResult;
  };
  'task.commit': {
    params: { taskId: string; message: string };
    result: { commitHash: string };
  };
  'task.merge': {
    params: { taskId: string; message?: string; strategy?: MergeStrategy; commitFirst?: boolean };
    result: MergeResult;
  };
  'task.archive': {
    params: { taskIds: string[]; archived: boolean };
    result: { ok: true };
  };
  'task.branchInfo': {
    params: { taskId: string };
    result: BranchInfo;
  };
  'task.push': {
    params: { taskId: string; title: string };
    result: PushResult;
  };
  'pullRequest.list': {
    params: Record<string, never>;
    result: PullRequestList;
  };
  /** The pull request of a task as it is now, or null when GitHub has none. */
  'pullRequest.status': {
    params: { taskId: string };
    result: PullRequest | null;
  };
  /** A message for the bot with what the failed checks of its pull request said. */
  'pullRequest.failedChecks': {
    params: { taskId: string };
    result: { message: string };
  };
  /** Open issues of a project on GitHub, latest change first. */
  'issue.list': {
    params: { projectId: string };
    result: Issue[];
  };
  /** The same for every project on GitHub, with the tasks that work on them. */
  'issue.listAll': {
    params: Record<string, never>;
    result: IssueList;
  };
  /** An issue with its comments, as the first message of a task. */
  'issue.read': {
    params: { projectId: string; number: number };
    result: { message: string };
  };
  'attachment.save': {
    params: { name: string; dataBase64: string };
    result: { path: string };
  };
  /** Files of a task's folder, or of a project before its task starts. */
  'file.list': {
    params: { taskId: string } | { projectId: string };
    result: { root: string; files: string[] };
  };
  /** Null when the file still has the known version. */
  'file.read': {
    params: { taskId: string; path: string; knownVersion?: number };
    result: FileContent | null;
  };
  'message.search': {
    params: { query: string; limit?: number };
    result: MessageMatch[];
  };
  'task.discard': {
    params: { taskId: string };
    result: { ok: true };
  };
  'task.verify': {
    params: {
      taskId: string;
      verifierProvider: ProviderId;
      verifierModel?: string;
      includeTests?: boolean;
    };
    result: { run: RunRecord; verification?: VerificationRecord };
  };
  'verification.list': {
    params: { taskId: string };
    result: VerificationRecord[];
  };
  'run.list': {
    params: { taskId: string };
    result: RunRecord[];
  };
  'run.events': {
    params: { runId: string };
    result: AgentEvent[];
  };
  'theme.list': {
    params: Record<string, never>;
    result: OwnTheme[];
  };
  'theme.save': {
    params: OwnTheme;
    result: OwnTheme[];
  };
  /** The settings change too when the deleted theme was in use. */
  'theme.delete': {
    params: { id: OwnThemeId };
    result: { themes: OwnTheme[]; settings: AppSettings };
  };
  /** Asks the theme maker. Nothing is saved, the editor applies the changes. */
  'theme.ask': {
    params: ThemeQuestion;
    result: ThemeAnswer;
  };
  'theme.stopAsking': {
    params: { requestId: string };
    result: { ok: true };
  };
  'settings.get': {
    params: Record<string, never>;
    result: AppSettings;
  };
  'settings.update': {
    params: Partial<AppSettings>;
    result: AppSettings;
  };
}

export type RpcMethod = keyof RpcMethodMap;
export type RpcParams<M extends RpcMethod> = RpcMethodMap[M]['params'];
export type RpcResult<M extends RpcMethod> = RpcMethodMap[M]['result'];

export interface RpcRequest<M extends RpcMethod = RpcMethod> {
  id: string;
  method: M;
  params: RpcParams<M>;
}

export interface RpcResponse<T = unknown> {
  id: string;
  ok: boolean;
  result?: T;
  error?: { code: string; message: string };
}

export type DaemonWsMessage =
  | { type: 'agent.event'; event: AgentEvent }
  | { type: 'task.updated'; task: Task }
  | { type: 'task.deleted'; taskId: string }
  | { type: 'run.updated'; run: RunRecord }
  | { type: 'verify.completed'; verification: VerificationRecord }
  | { type: 'bot.updated'; bot: Bot }
  | { type: 'bot.deleted'; botId: string }
  | { type: 'project.updated'; project: Project }
  | { type: 'orchestration.updated'; orchestration: Orchestration }
  | { type: 'orchestration.deleted'; orchestrationId: string }
  | { type: 'cli.detected'; clis: DetectedCli[] };
