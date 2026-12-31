import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  BotAvatarSchema,
  BotScheduleSchema,
  deriveBotAvatarFromId,
  PLAN_APPROVALS,
  type AgentEvent,
  type AppSettings,
  type Bot,
  type BotAvatar,
  type BotSchedule,
  type EffortLevel,
  type GuestBot,
  type LowQuota,
  type Orchestration,
  type OrchestrationStatus,
  type OrchestrationSubtask,
  type PlanMessage,
  type PlanRequest,
  type PermissionMode,
  type Project,
  type ProjectChecks,
  type ProjectRun,
  type ProviderId,
  type QueuedMessage,
  type RunCommand,
  type TaskGoal,
  type TaskUndo,
  type Artifact,
  type RunRecord,
  type Task,
  type TaskKind,
  type TaskStatus,
  type VerificationIssue,
  type VerificationRecord,
  type VerificationVerdict,
  DEFAULT_THEME_OPTIONS,
  OwnThemeSchema,
  type OwnTheme,
  type OwnThemeId,
  THEME_IDS,
  ThemeOptionsSchema,
  UI_PARTS,
} from '@kumpanya/protocol';

export function getKumpanyaHome(): string {
  const configured = process.env.KUMPANYA_HOME?.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), '.kumpanya');
}

function readThemeId(value: unknown): AppSettings['lightTheme'] | undefined {
  return THEME_IDS.find((id) => id === value) ?? OwnThemeSchema.shape.id.safeParse(value).data;
}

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

const SAFE_RUN_ID_RE = /^[a-zA-Z0-9_-]+$/;

interface ProjectRow {
  id: string;
  name: string;
  path: string;
  base_branch: string;
  run_json: string | null;
  checks_json: string | null;
  grow_tests: number | null;
  created_at: string;
  last_opened_at: string;
}

interface BotRow {
  id: string;
  slug: string;
  name: string;
  role: string;
  instructions: string;
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
  permission_mode: string;
  project_id: string | null;
  task_id: string;
  avatar_json: string | null;
  schedule_json: string | null;
  schedule_handled_at: string | null;
  created_at: string;
  updated_at: string;
}

interface TaskRow {
  id: string;
  project_id: string | null;
  kind: string | null;
  bot_id: string | null;
  permission_mode: string | null;
  title: string;
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
  branch_name: string;
  worktree_path: string;
  base_branch: string;
  use_worktree: number;
  session_id: string | null;
  status: TaskStatus;
  diff_added: number;
  diff_removed: number;
  changed_files_count: number;
  latest_verify_verdict: VerificationVerdict | null;
  pr_url: string | null;
  archived: number;
  queue_json: string | null;
  goal_json: string | null;
  undo_json: string | null;
  artifacts_json: string | null;
  created_at: string;
  updated_at: string;
}

interface RunRow {
  id: string;
  task_id: string | null;
  kind: RunRecord['kind'];
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
  bot_id: string | null;
  parent_run_id: string | null;
  prompt: string;
  status: 'running' | 'success' | 'error' | 'cancelled';
  session_id: string | null;
  exit_code: number | null;
  cost_usd: number | null;
  before_commit: string | null;
  after_commit: string | null;
  undone: number;
  command_json: string | null;
  started_at: string;
  completed_at: string | null;
}

interface OrchestrationRow {
  id: string;
  project_id: string;
  title: string;
  goal: string;
  planner_provider: ProviderId;
  planner_model: string | null;
  planner_run_id: string | null;
  plan_summary: string | null;
  status: OrchestrationStatus;
  subtasks_json: string;
  guests_json: string | null;
  messages_json: string | null;
  requests_json: string | null;
  assumptions_json: string | null;
  quota_json: string | null;
  from_task_id: string | null;
  result_task_id: string | null;
  result_commit: string | null;
  created_at: string;
  updated_at: string;
}

interface VerificationRow {
  id: string;
  task_id: string | null;
  project_id: string | null;
  commit_hash: string | null;
  commit_subject: string | null;
  run_id: string;
  author_provider: ProviderId;
  verifier_provider: ProviderId;
  verdict: VerificationVerdict;
  summary: string;
  issues_json: string;
  mutated_worktree: number;
  created_at: string;
}

function normalizePermissionMode(raw: string | null | undefined): PermissionMode {
  if (raw === 'plan' || raw === 'auto' || raw === 'turbo') return raw;
  return 'auto';
}

function normalizeTaskKind(raw: string | null | undefined): TaskKind {
  if (raw === 'workspace' || raw === 'chat' || raw === 'bot') return raw;
  return 'workspace';
}

function sanitizeBotSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || 'bot';
}

function parseBotAvatar(raw: string | null | undefined, botId: string): BotAvatar {
  if (!raw) return deriveBotAvatarFromId(botId);
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = BotAvatarSchema.safeParse(parsed);
    if (result.success) {
      return result.data;
    }
  } catch {
    // Fall back to deterministic avatar on invalid stored JSON.
  }
  return deriveBotAvatarFromId(botId);
}

function parseBotSchedule(raw: string | null): BotSchedule | undefined {
  if (!raw) return undefined;
  try {
    return BotScheduleSchema.safeParse(JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
}

function mapBot(row: BotRow): Bot {
  const bot: Bot = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    role: row.role,
    instructions: row.instructions,
    provider: row.provider,
    permissionMode: normalizePermissionMode(row.permission_mode),
    projectId: row.project_id,
    taskId: row.task_id,
    avatar: parseBotAvatar(row.avatar_json, row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.model !== null && row.model.trim()) {
    bot.model = row.model;
  }
  if (row.effort !== null) {
    bot.effort = row.effort;
  }
  const schedule = parseBotSchedule(row.schedule_json);
  if (schedule) {
    bot.schedule = schedule;
  }
  return bot;
}

function mapOrchestration(row: OrchestrationRow): Orchestration {
  let subtasks: OrchestrationSubtask[] = [];
  try {
    const parsed: unknown = JSON.parse(row.subtasks_json);
    if (Array.isArray(parsed)) {
      subtasks = parsed as OrchestrationSubtask[];
    }
  } catch {
    subtasks = [];
  }
  let guests: GuestBot[] = [];
  try {
    guests = JSON.parse(row.guests_json ?? '[]') as GuestBot[];
  } catch {
    // The plan still works without them.
  }
  let messages: PlanMessage[] = [];
  try {
    messages = JSON.parse(row.messages_json ?? '[]') as PlanMessage[];
  } catch {
    // The plan still works without them.
  }
  let requests: PlanRequest[] = [];
  try {
    requests = JSON.parse(row.requests_json ?? '[]') as PlanRequest[];
  } catch {
    // The plan still works without them.
  }
  let assumptions: string[] = [];
  try {
    assumptions = JSON.parse(row.assumptions_json ?? '[]') as string[];
  } catch {
    // The plan still works without them.
  }
  let quota: { hold?: LowQuota | null; accepted?: string[] } = {};
  try {
    quota = JSON.parse(row.quota_json ?? '{}') as typeof quota;
  } catch {
    // It is worked out again when the next job is about to start.
  }
  const orch: Orchestration = {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    goal: row.goal,
    plannerProvider: row.planner_provider,
    status: row.status,
    subtasks,
    guests,
    messages,
    requests,
    assumptions,
    quotaAccepted: quota.accepted ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.planner_model !== null && row.planner_model.trim()) {
    orch.plannerModel = row.planner_model;
  }
  if (row.planner_run_id !== null) {
    orch.plannerRunId = row.planner_run_id;
  }
  if (quota.hold) orch.quotaHold = quota.hold;
  if (row.from_task_id) orch.fromTaskId = row.from_task_id;
  if (row.result_task_id) orch.resultTaskId = row.result_task_id;
  if (row.result_commit) orch.resultCommit = row.result_commit;
  if (row.plan_summary !== null) {
    orch.planSummary = row.plan_summary;
  }
  return orch;
}

function mapProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    path: row.path,
    baseBranch: row.base_branch,
    ...(row.run_json ? { run: JSON.parse(row.run_json) as ProjectRun } : {}),
    ...(row.checks_json ? { checks: JSON.parse(row.checks_json) as ProjectChecks } : {}),
    ...(row.grow_tests === 0 ? { growTests: false as const } : {}),
    createdAt: row.created_at,
    lastOpenedAt: row.last_opened_at,
  };
}

function mapTask(row: TaskRow): Task {
  const task: Task = {
    id: row.id,
    projectId: row.project_id,
    kind: normalizeTaskKind(row.kind),
    permissionMode: normalizePermissionMode(row.permission_mode),
    title: row.title,
    provider: row.provider,
    branchName: row.branch_name,
    worktreePath: row.worktree_path,
    baseBranch: row.base_branch,
    useWorktree: row.use_worktree === 1,
    status: row.status,
    diffAdded: row.diff_added,
    diffRemoved: row.diff_removed,
    changedFilesCount: row.changed_files_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.model !== null && row.model.trim()) {
    task.model = row.model;
  }
  if (row.effort !== null) {
    task.effort = row.effort;
  }
  if (row.bot_id !== null) {
    task.botId = row.bot_id;
  }
  if (row.session_id !== null) {
    task.sessionId = row.session_id;
  }
  if (row.latest_verify_verdict !== null) {
    task.latestVerifyVerdict = row.latest_verify_verdict;
  }
  if (row.pr_url) {
    task.prUrl = row.pr_url;
  }
  if (row.archived === 1) {
    task.archived = true;
  }
  if (row.queue_json) {
    task.queue = JSON.parse(row.queue_json) as QueuedMessage[];
  }
  if (row.goal_json) {
    task.goal = JSON.parse(row.goal_json) as TaskGoal;
  }
  if (row.undo_json) {
    task.undo = JSON.parse(row.undo_json) as TaskUndo;
  }
  if (row.artifacts_json) {
    task.artifacts = JSON.parse(row.artifacts_json) as Artifact[];
  }
  return task;
}

function mapRun(row: RunRow): RunRecord {
  const run: RunRecord = {
    id: row.id,
    taskId: row.task_id,
    kind: row.kind,
    provider: row.provider,
    prompt: row.prompt,
    status: row.status,
    startedAt: row.started_at,
  };
  if (row.model !== null && row.model.trim()) {
    run.model = row.model;
  }
  if (row.effort !== null) {
    run.effort = row.effort;
  }
  if (row.bot_id !== null && row.bot_id.trim()) {
    run.botId = row.bot_id;
  }
  if (row.parent_run_id !== null) {
    run.parentRunId = row.parent_run_id;
  }
  if (row.session_id !== null) {
    run.sessionId = row.session_id;
  }
  if (row.exit_code !== null) {
    run.exitCode = row.exit_code;
  }
  if (row.cost_usd !== null) {
    run.costUsd = row.cost_usd;
  }
  if (row.before_commit) run.before = row.before_commit;
  if (row.after_commit) run.after = row.after_commit;
  if (row.undone) run.undone = true;
  if (row.command_json) run.command = JSON.parse(row.command_json) as RunCommand;
  if (row.completed_at !== null) {
    run.completedAt = row.completed_at;
    // Measured here: some CLIs report no time, others the time of the whole conversation.
    // A run that was cut off by a restart has no known end.
    if (row.status !== 'cancelled' || row.exit_code !== null) {
      run.durationMs = Math.max(0, Date.parse(row.completed_at) - Date.parse(row.started_at));
    }
  }
  return run;
}

function mapVerification(row: VerificationRow): VerificationRecord {
  let issues: VerificationIssue[] = [];
  try {
    const parsed: unknown = JSON.parse(row.issues_json);
    if (Array.isArray(parsed)) {
      issues = parsed as VerificationIssue[];
    }
  } catch {
    issues = [];
  }
  const record: VerificationRecord = {
    id: row.id,
    taskId: row.task_id,
    runId: row.run_id,
    authorProvider: row.author_provider,
    verifierProvider: row.verifier_provider,
    verdict: row.verdict,
    summary: row.summary,
    issues,
    mutatedWorktree: row.mutated_worktree === 1,
    createdAt: row.created_at,
  };
  if (row.project_id !== null) record.projectId = row.project_id;
  if (row.commit_hash !== null) record.commitHash = row.commit_hash;
  if (row.commit_subject !== null) record.commitSubject = row.commit_subject;
  return record;
}

export class JsonlRunLog {
  public readonly runsDir: string;

  constructor(runsDir: string) {
    this.runsDir = runsDir;
    fs.mkdirSync(this.runsDir, { recursive: true });
  }

  public getLogPath(runId: string): string {
    if (!SAFE_RUN_ID_RE.test(runId)) {
      throw new Error(`Invalid runId: ${runId}`);
    }
    return path.join(this.runsDir, `${runId}.jsonl`);
  }

  public append(runId: string, event: AgentEvent): void {
    const logPath = this.getLogPath(runId);
    fs.appendFileSync(logPath, `${JSON.stringify(event)}\n`, 'utf8');
  }

  public read(runId: string): AgentEvent[] {
    const logPath = this.getLogPath(runId);
    let raw: string;
    try {
      raw = fs.readFileSync(logPath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const events: AgentEvent[] = [];
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        events.push(JSON.parse(trimmed) as AgentEvent);
      } catch {
        // Skip truncated or malformed trailing lines safely.
      }
    }
    return events;
  }

  public delete(runId: string): void {
    const logPath = this.getLogPath(runId);
    try {
      fs.unlinkSync(logPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }
}

export interface CreateTaskInput {
  id?: string;
  projectId: string | null;
  kind?: TaskKind;
  botId?: string;
  permissionMode?: PermissionMode;
  title: string;
  provider: ProviderId;
  model?: string | null;
  effort?: EffortLevel | null;
  branchName: string;
  worktreePath: string;
  baseBranch: string;
  useWorktree: boolean;
  status?: TaskStatus;
}

export interface UpdateTaskPatch {
  title?: string;
  provider?: ProviderId;
  model?: string | null;
  effort?: EffortLevel | null;
  projectId?: string | null;
  permissionMode?: PermissionMode;
  branchName?: string;
  worktreePath?: string;
  baseBranch?: string;
  sessionId?: string | null;
  status?: TaskStatus;
  diffAdded?: number;
  diffRemoved?: number;
  changedFilesCount?: number;
  latestVerifyVerdict?: VerificationVerdict | null;
  prUrl?: string | null;
  queue?: QueuedMessage[];
  goal?: TaskGoal | null;
  undo?: TaskUndo | null;
  artifacts?: Artifact[];
}

export interface CreateBotInput {
  /** Only for a guest that joins the crew: its earlier runs keep pointing to it. */
  id?: string;
  name: string;
  role?: string;
  instructions: string;
  provider: ProviderId;
  model?: string | null;
  effort?: EffortLevel | null;
  permissionMode?: PermissionMode;
  projectId?: string | null;
  avatar?: BotAvatar;
  schedule?: BotSchedule | null;
  worktreePath: string;
}

export interface UpdateBotPatch {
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
}

export interface CreateRunInput {
  id?: string;
  taskId: string | null;
  kind: RunRecord['kind'];
  provider: ProviderId;
  model?: string | null;
  effort?: EffortLevel | null;
  botId?: string | null;
  parentRunId?: string;
  command?: RunCommand;
  prompt: string;
  status?: 'running' | 'success' | 'error' | 'cancelled';
  sessionId?: string;
}

export interface CreateOrchestrationInput {
  id?: string;
  projectId: string;
  title: string;
  goal: string;
  plannerProvider: ProviderId;
  plannerModel?: string | null;
  plannerRunId?: string | null;
  planSummary?: string | null;
  status?: OrchestrationStatus;
  subtasks?: OrchestrationSubtask[];
  guests?: GuestBot[];
  fromTaskId?: string;
}

export interface UpdateOrchestrationPatch {
  title?: string;
  plannerRunId?: string | null;
  planSummary?: string | null;
  status?: OrchestrationStatus;
  subtasks?: OrchestrationSubtask[];
  resultTaskId?: string | null;
  resultCommit?: string;
  guests?: GuestBot[];
  messages?: PlanMessage[];
  requests?: PlanRequest[];
  assumptions?: string[];
  /** Null when nothing holds the plan back. */
  quotaHold?: LowQuota | null;
  quotaAccepted?: string[];
}

export interface UpdateRunPatch {
  status?: 'running' | 'success' | 'error' | 'cancelled';
  sessionId?: string | null;
  exitCode?: number | null;
  costUsd?: number | null;
  before?: string;
  after?: string;
  undone?: boolean;
  completedAt?: string | null;
}

export interface CreateVerificationInput {
  id?: string;
  taskId: string | null;
  projectId?: string | null;
  commitHash?: string | null;
  commitSubject?: string | null;
  runId: string;
  authorProvider: ProviderId;
  verifierProvider: ProviderId;
  verdict: VerificationVerdict;
  summary: string;
  issues: VerificationIssue[];
  mutatedWorktree: boolean;
}

export class DaemonStore {
  public readonly kumpanyaHome: string;
  public readonly dbPath: string;
  public readonly runsDir: string;
  public readonly worktreesDir: string;
  public readonly scratchDir: string;
  public readonly botsDir: string;
  public readonly attachmentsDir: string;
  public readonly runLog: JsonlRunLog;
  private readonly db: DatabaseSync;

  constructor(kumpanyaHome: string = getKumpanyaHome()) {
    this.kumpanyaHome = path.resolve(kumpanyaHome);
    this.runsDir = path.join(this.kumpanyaHome, 'runs');
    this.worktreesDir = path.join(this.kumpanyaHome, 'wt');
    this.scratchDir = path.join(this.kumpanyaHome, 'scratch');
    this.botsDir = path.join(this.kumpanyaHome, 'bots');
    this.attachmentsDir = path.join(this.kumpanyaHome, 'attachments');
    this.dbPath = path.join(this.kumpanyaHome, 'state.db');

    fs.mkdirSync(this.kumpanyaHome, { recursive: true });
    fs.mkdirSync(this.runsDir, { recursive: true });
    fs.mkdirSync(this.worktreesDir, { recursive: true });
    fs.mkdirSync(this.scratchDir, { recursive: true });
    fs.mkdirSync(this.botsDir, { recursive: true });

    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
    `);
    this.migrate();
    this.runLog = new JsonlRunLog(this.runsDir);
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        path TEXT NOT NULL UNIQUE,
        base_branch TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_opened_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'workspace',
        bot_id TEXT,
        permission_mode TEXT NOT NULL DEFAULT 'auto',
        title TEXT NOT NULL,
        provider TEXT NOT NULL,
        branch_name TEXT NOT NULL,
        worktree_path TEXT NOT NULL,
        base_branch TEXT NOT NULL,
        use_worktree INTEGER NOT NULL DEFAULT 1,
        session_id TEXT,
        status TEXT NOT NULL,
        diff_added INTEGER NOT NULL DEFAULT 0,
        diff_removed INTEGER NOT NULL DEFAULT 0,
        changed_files_count INTEGER NOT NULL DEFAULT 0,
        latest_verify_verdict TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bots (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT '',
        instructions TEXT NOT NULL,
        provider TEXT NOT NULL,
        permission_mode TEXT NOT NULL DEFAULT 'plan',
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        task_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        provider TEXT NOT NULL,
        bot_id TEXT,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL,
        session_id TEXT,
        exit_code INTEGER,
        cost_usd REAL,
        duration_ms INTEGER,
        started_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS verifications (
        id TEXT PRIMARY KEY,
        task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        commit_hash TEXT,
        commit_subject TEXT,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        author_provider TEXT NOT NULL,
        verifier_provider TEXT NOT NULL,
        verdict TEXT NOT NULL,
        summary TEXT NOT NULL,
        issues_json TEXT NOT NULL,
        mutated_worktree INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS themes (
        id TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS orchestrations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        goal TEXT NOT NULL,
        planner_provider TEXT NOT NULL,
        planner_model TEXT,
        planner_run_id TEXT,
        plan_summary TEXT,
        status TEXT NOT NULL,
        subtasks_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
      CREATE INDEX IF NOT EXISTS idx_runs_task_id ON runs(task_id);
      CREATE INDEX IF NOT EXISTS idx_verifications_task_id ON verifications(task_id);
      CREATE INDEX IF NOT EXISTS idx_orchestrations_project_id ON orchestrations(project_id);
    `);

    this.migrateLegacyTables();
    this.ensureColumn('tasks', 'model', 'TEXT');
    this.ensureColumn('bots', 'model', 'TEXT');
    this.ensureColumn('runs', 'model', 'TEXT');
    this.ensureColumn('tasks', 'effort', 'TEXT');
    this.ensureColumn('bots', 'effort', 'TEXT');
    this.ensureColumn('bots', 'avatar_json', 'TEXT');
    this.ensureColumn('runs', 'effort', 'TEXT');
    this.ensureColumn('runs', 'bot_id', 'TEXT');
    this.ensureColumn('runs', 'parent_run_id', 'TEXT');
    this.ensureColumn('orchestrations', 'guests_json', 'TEXT');
    this.ensureColumn('orchestrations', 'messages_json', 'TEXT');
    this.ensureColumn('orchestrations', 'requests_json', 'TEXT');
    this.ensureColumn('orchestrations', 'assumptions_json', 'TEXT');
    this.ensureColumn('orchestrations', 'quota_json', 'TEXT');
    this.ensureColumn('orchestrations', 'from_task_id', 'TEXT');
    this.ensureColumn('orchestrations', 'result_task_id', 'TEXT');
    this.ensureColumn('orchestrations', 'result_commit', 'TEXT');
    this.ensureColumn('projects', 'run_json', 'TEXT');
    this.ensureColumn('projects', 'checks_json', 'TEXT');
    this.ensureColumn('projects', 'grow_tests', 'INTEGER');
    this.ensureColumn('tasks', 'pr_url', 'TEXT');
    this.ensureColumn('tasks', 'archived', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('tasks', 'queue_json', 'TEXT');
    this.ensureColumn('tasks', 'goal_json', 'TEXT');
    this.ensureColumn('tasks', 'undo_json', 'TEXT');
    this.ensureColumn('tasks', 'artifacts_json', 'TEXT');
    this.ensureColumn('runs', 'before_commit', 'TEXT');
    this.ensureColumn('runs', 'after_commit', 'TEXT');
    this.ensureColumn('runs', 'undone', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('runs', 'command_json', 'TEXT');
    this.ensureColumn('bots', 'schedule_json', 'TEXT');
    this.ensureColumn('bots', 'schedule_handled_at', 'TEXT');
    this.db.exec(`
      UPDATE tasks SET provider = 'agy', model = NULL WHERE provider = 'gemini';
      UPDATE bots SET provider = 'agy', model = NULL WHERE provider = 'gemini';
      UPDATE runs SET provider = 'agy' WHERE provider = 'gemini';
      UPDATE verifications SET author_provider = 'agy' WHERE author_provider = 'gemini';
      UPDATE verifications SET verifier_provider = 'agy' WHERE verifier_provider = 'gemini';
      UPDATE orchestrations SET planner_provider = 'agy', planner_model = NULL WHERE planner_provider = 'gemini';
    `);
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db
      .prepare(`PRAGMA table_info(${table})`)
      .all() as unknown as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private migrateLegacyTables(): void {
    const taskCols = this.db
      .prepare('PRAGMA table_info(tasks)')
      .all() as unknown as Array<{ name: string; notnull: number }>;
    const projectCol = taskCols.find((c) => c.name === 'project_id');
    const needsTasksRebuild =
      Boolean(projectCol && projectCol.notnull === 1) ||
      !taskCols.some((c) => c.name === 'kind') ||
      !taskCols.some((c) => c.name === 'permission_mode');

    const runCols = this.db
      .prepare('PRAGMA table_info(runs)')
      .all() as unknown as Array<{ name: string; notnull: number }>;
    const runTaskCol = runCols.find((c) => c.name === 'task_id');
    const needsRunsRebuild = Boolean(runTaskCol && runTaskCol.notnull === 1);

    const verCols = this.db
      .prepare('PRAGMA table_info(verifications)')
      .all() as unknown as Array<{ name: string; notnull: number }>;
    const verTaskCol = verCols.find((c) => c.name === 'task_id');
    const needsVerRebuild =
      Boolean(verTaskCol && verTaskCol.notnull === 1) ||
      !verCols.some((c) => c.name === 'commit_hash');

    if (!needsTasksRebuild && !needsRunsRebuild && !needsVerRebuild) {
      this.db.exec(
        'CREATE INDEX IF NOT EXISTS idx_tasks_kind ON tasks(kind); CREATE INDEX IF NOT EXISTS idx_verifications_project_commit ON verifications(project_id, commit_hash);',
      );
      return;
    }

    this.db.exec('PRAGMA foreign_keys = OFF;');
    this.db.exec('BEGIN;');
    try {
      if (needsTasksRebuild) {
        this.db.exec(`
          CREATE TABLE tasks_new (
            id TEXT PRIMARY KEY,
            project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
            kind TEXT NOT NULL DEFAULT 'workspace',
            bot_id TEXT,
            permission_mode TEXT NOT NULL DEFAULT 'auto',
            title TEXT NOT NULL,
            provider TEXT NOT NULL,
            branch_name TEXT NOT NULL,
            worktree_path TEXT NOT NULL,
            base_branch TEXT NOT NULL,
            use_worktree INTEGER NOT NULL DEFAULT 1,
            session_id TEXT,
            status TEXT NOT NULL,
            diff_added INTEGER NOT NULL DEFAULT 0,
            diff_removed INTEGER NOT NULL DEFAULT 0,
            changed_files_count INTEGER NOT NULL DEFAULT 0,
            latest_verify_verdict TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO tasks_new (
            id, project_id, kind, bot_id, permission_mode, title, provider,
            branch_name, worktree_path, base_branch, use_worktree, session_id,
            status, diff_added, diff_removed, changed_files_count,
            latest_verify_verdict, created_at, updated_at
          )
          SELECT
            id, project_id, 'workspace', NULL, 'auto', title, provider,
            branch_name, worktree_path, base_branch, use_worktree, session_id,
            status, diff_added, diff_removed, changed_files_count,
            latest_verify_verdict, created_at, updated_at
          FROM tasks;
          DROP TABLE tasks;
          ALTER TABLE tasks_new RENAME TO tasks;
        `);
      }

      if (needsRunsRebuild) {
        this.db.exec(`
          CREATE TABLE runs_new (
            id TEXT PRIMARY KEY,
            task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
            kind TEXT NOT NULL,
            provider TEXT NOT NULL,
            prompt TEXT NOT NULL,
            status TEXT NOT NULL,
            session_id TEXT,
            exit_code INTEGER,
            cost_usd REAL,
            duration_ms INTEGER,
            started_at TEXT NOT NULL,
            completed_at TEXT
          );
          INSERT INTO runs_new SELECT * FROM runs;
          DROP TABLE runs;
          ALTER TABLE runs_new RENAME TO runs;
        `);
      }

      if (needsVerRebuild) {
        this.db.exec(`
          CREATE TABLE verifications_new (
            id TEXT PRIMARY KEY,
            task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
            project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
            commit_hash TEXT,
            commit_subject TEXT,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            author_provider TEXT NOT NULL,
            verifier_provider TEXT NOT NULL,
            verdict TEXT NOT NULL,
            summary TEXT NOT NULL,
            issues_json TEXT NOT NULL,
            mutated_worktree INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
          INSERT INTO verifications_new (
            id, task_id, project_id, commit_hash, commit_subject, run_id,
            author_provider, verifier_provider, verdict, summary,
            issues_json, mutated_worktree, created_at
          )
          SELECT
            id, task_id, NULL, NULL, NULL, run_id,
            author_provider, verifier_provider, verdict, summary,
            issues_json, mutated_worktree, created_at
          FROM verifications;
          DROP TABLE verifications;
          ALTER TABLE verifications_new RENAME TO verifications;
        `);
      }

      this.db.exec(`
        UPDATE tasks SET provider = 'agy', model = NULL WHERE provider = 'gemini';
        UPDATE bots SET provider = 'agy', model = NULL WHERE provider = 'gemini';
        UPDATE runs SET provider = 'agy' WHERE provider = 'gemini';
        UPDATE verifications SET author_provider = 'agy' WHERE author_provider = 'gemini';
        UPDATE verifications SET verifier_provider = 'agy' WHERE verifier_provider = 'gemini';
        UPDATE orchestrations SET planner_provider = 'agy', planner_model = NULL WHERE planner_provider = 'gemini';

        CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
        CREATE INDEX IF NOT EXISTS idx_tasks_kind ON tasks(kind);
        CREATE INDEX IF NOT EXISTS idx_runs_task_id ON runs(task_id);
        CREATE INDEX IF NOT EXISTS idx_verifications_task_id ON verifications(task_id);
        CREATE INDEX IF NOT EXISTS idx_verifications_project_commit ON verifications(project_id, commit_hash);
      `);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  public getBotDir(slug: string): string {
    return path.join(this.botsDir, slug);
  }

  public getBotInstructionsPath(slug: string): string {
    return path.join(this.getBotDir(slug), 'BOT.md');
  }

  public readBotInstructions(bot: Bot): string {
    try {
      return fs.readFileSync(this.getBotInstructionsPath(bot.slug), 'utf8');
    } catch {
      return bot.instructions;
    }
  }

  private writeBotFile(slug: string, instructions: string): void {
    const dir = this.getBotDir(slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'BOT.md'), instructions, 'utf8');
  }

  private uniqueBotSlug(name: string): string {
    const base = sanitizeBotSlug(name);
    let candidate = base;
    let suffix = 2;
    const stmt = this.db.prepare('SELECT 1 FROM bots WHERE slug = ?');
    while (stmt.get(candidate)) {
      candidate = `${base.slice(0, 26)}-${suffix}`;
      suffix++;
    }
    return candidate;
  }

  public listBots(): Bot[] {
    const stmt = this.db.prepare('SELECT * FROM bots ORDER BY created_at ASC, name ASC');
    return (stmt.all() as unknown as BotRow[]).map(mapBot);
  }

  public getBot(botId: string): Bot | undefined {
    const stmt = this.db.prepare('SELECT * FROM bots WHERE id = ?');
    const row = stmt.get(botId) as unknown as BotRow | undefined;
    return row ? mapBot(row) : undefined;
  }

  public createBot(input: CreateBotInput): { bot: Bot; task: Task } {
    const botId = input.id ?? `bot_${crypto.randomUUID()}`;
    const taskId = `tsk_${crypto.randomUUID()}`;
    const slug = this.uniqueBotSlug(input.name);
    const now = new Date().toISOString();
    const permissionMode: PermissionMode = input.permissionMode ?? 'plan';
    const projectId = input.projectId ?? null;
    const role = input.role?.trim() ?? '';
    const model = input.model?.trim() || null;
    const instructions = input.instructions;
    const worktreePath = input.worktreePath || this.getBotDir(slug);
    const effort = input.effort ?? null;
    const avatar = input.avatar ?? deriveBotAvatarFromId(botId);

    this.writeBotFile(slug, instructions);

    this.db
      .prepare(`
        INSERT INTO tasks (
          id, project_id, kind, bot_id, permission_mode, title, provider, model, effort,
          branch_name, worktree_path, base_branch, use_worktree, session_id,
          status, diff_added, diff_removed, changed_files_count,
          latest_verify_verdict, created_at, updated_at
        ) VALUES (?, ?, 'bot', ?, ?, ?, ?, ?, ?, '', ?, '', 0, NULL, 'idle', 0, 0, 0, NULL, ?, ?)
      `)
      .run(
        taskId,
        projectId,
        botId,
        permissionMode,
        input.name.trim(),
        input.provider,
        model,
        effort,
        worktreePath,
        now,
        now,
      );

    this.db
      .prepare(`
        INSERT INTO bots (
          id, slug, name, role, instructions, provider, model, effort,
          permission_mode, project_id, task_id, avatar_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        botId,
        slug,
        input.name.trim(),
        role,
        instructions,
        input.provider,
        model,
        effort,
        permissionMode,
        projectId,
        taskId,
        JSON.stringify(avatar),
        now,
        now,
      );

    if (input.schedule) this.setBotSchedule(botId, input.schedule);
    return { bot: this.getBot(botId)!, task: this.getTask(taskId)! };
  }

  public updateBot(
    botId: string,
    patch: UpdateBotPatch,
    nextWorktreePath?: string,
  ): { bot: Bot; task: Task } | undefined {
    const current = this.getBot(botId);
    if (!current) return undefined;

    const name = patch.name !== undefined ? patch.name.trim() : current.name;
    const role = patch.role !== undefined ? patch.role.trim() : current.role;
    const instructions = patch.instructions !== undefined ? patch.instructions : current.instructions;
    const provider = patch.provider ?? current.provider;
    const model =
      patch.model !== undefined
        ? patch.model?.trim() || null
        : (current.model ?? null);
    const effort =
      patch.effort !== undefined ? (patch.effort ?? null) : (current.effort ?? null);
    const permissionMode = patch.permissionMode ?? current.permissionMode;
    const projectId = patch.projectId !== undefined ? patch.projectId : current.projectId;
    const avatar = patch.avatar ?? current.avatar;
    const now = new Date().toISOString();

    this.writeBotFile(current.slug, instructions);

    this.db
      .prepare(`
        UPDATE bots
        SET name = ?, role = ?, instructions = ?, provider = ?, model = ?, effort = ?,
            permission_mode = ?, project_id = ?, avatar_json = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        name,
        role,
        instructions,
        provider,
        model,
        effort,
        permissionMode,
        projectId,
        JSON.stringify(avatar),
        now,
        botId,
      );

    if (patch.schedule !== undefined) this.setBotSchedule(botId, patch.schedule);

    const taskPatch: UpdateTaskPatch = {
      title: name,
      provider,
      model,
      effort,
      permissionMode,
      projectId,
    };
    if (nextWorktreePath !== undefined) {
      taskPatch.worktreePath = nextWorktreePath;
    }
    if (provider !== current.provider) {
      taskPatch.sessionId = null;
    }
    const task = this.updateTask(current.taskId, taskPatch)!;
    return { bot: this.getBot(botId)!, task };
  }

  /** A changed schedule counts from now, so an earlier time today does not start at once. */
  private setBotSchedule(botId: string, schedule: BotSchedule | null): void {
    const next = schedule ? JSON.stringify(schedule) : null;
    const current = this.getBot(botId)?.schedule;
    if (next === (current ? JSON.stringify(current) : null)) return;
    this.db
      .prepare('UPDATE bots SET schedule_json = ?, schedule_handled_at = ? WHERE id = ?')
      .run(next, new Date().toISOString(), botId);
  }

  public getScheduleHandledAt(botId: string): Date {
    const row = this.db
      .prepare('SELECT schedule_handled_at FROM bots WHERE id = ?')
      .get(botId) as unknown as { schedule_handled_at: string | null } | undefined;
    return new Date(row?.schedule_handled_at ?? 0);
  }

  public markScheduleHandled(botId: string, at: Date): void {
    this.db
      .prepare('UPDATE bots SET schedule_handled_at = ? WHERE id = ?')
      .run(at.toISOString(), botId);
  }

  public deleteBot(botId: string): { deleted: boolean; taskId?: string } {
    const current = this.getBot(botId);
    if (!current) return { deleted: false };

    this.deleteTask(current.taskId);
    this.db.prepare('DELETE FROM bots WHERE id = ?').run(botId);
    try {
      fs.rmSync(this.getBotDir(current.slug), { recursive: true, force: true });
    } catch {
      // Ignore cleanup failures for bot directory.
    }
    return { deleted: true, taskId: current.taskId };
  }

  public close(): void {
    this.db.close();
  }

  public listProjects(): Project[] {
    const stmt = this.db.prepare(
      'SELECT * FROM projects ORDER BY last_opened_at DESC, created_at DESC',
    );
    const rows = stmt.all() as unknown as ProjectRow[];
    return rows.map(mapProject);
  }

  public getProject(projectId: string): Project | undefined {
    const stmt = this.db.prepare('SELECT * FROM projects WHERE id = ?');
    const row = stmt.get(projectId) as unknown as ProjectRow | undefined;
    return row ? mapProject(row) : undefined;
  }

  public getProjectByPath(repoPath: string): Project | undefined {
    const stmt = this.db.prepare('SELECT * FROM projects WHERE path = ?');
    const row = stmt.get(repoPath) as unknown as ProjectRow | undefined;
    return row ? mapProject(row) : undefined;
  }

  public addProject(input: { name: string; path: string; baseBranch: string }): Project {
    const existing = this.getProjectByPath(input.path);
    const now = new Date().toISOString();
    if (existing) {
      const stmt = this.db.prepare(
        'UPDATE projects SET name = ?, base_branch = ?, last_opened_at = ? WHERE id = ?',
      );
      stmt.run(input.name, input.baseBranch, now, existing.id);
      return this.getProject(existing.id)!;
    }

    const id = `prj_${crypto.randomUUID()}`;
    const stmt = this.db.prepare(
      'INSERT INTO projects (id, name, path, base_branch, created_at, last_opened_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    stmt.run(id, input.name, input.path, input.baseBranch, now, now);
    return this.getProject(id)!;
  }

  public setProjectChecks(projectId: string, checks: ProjectChecks): Project | undefined {
    this.db
      .prepare('UPDATE projects SET checks_json = ? WHERE id = ?')
      .run(JSON.stringify(checks), projectId);
    return this.getProject(projectId);
  }

  public setProjectGrowTests(projectId: string, grow: boolean): Project | undefined {
    this.db.prepare('UPDATE projects SET grow_tests = ? WHERE id = ?').run(grow ? 1 : 0, projectId);
    return this.getProject(projectId);
  }

  public setProjectRun(projectId: string, run: ProjectRun): Project | undefined {
    this.db
      .prepare('UPDATE projects SET run_json = ? WHERE id = ?')
      .run(JSON.stringify(run), projectId);
    return this.getProject(projectId);
  }

  public removeProject(projectId: string): boolean {
    const runs = this.db
      .prepare(
        'SELECT r.id FROM runs r INNER JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ?',
      )
      .all(projectId) as unknown as Array<{ id: string }>;
    const stmt = this.db.prepare('DELETE FROM projects WHERE id = ?');
    const result = stmt.run(projectId);
    if (Number(result.changes) > 0) {
      for (const run of runs) {
        this.runLog.delete(run.id);
      }
      return true;
    }
    return false;
  }

  public listTasks(projectId?: string | null, kind?: TaskKind): Task[] {
    const clauses: string[] = [];
    const values: Array<string | null> = [];
    if (projectId === null) {
      clauses.push('project_id IS NULL');
    } else if (projectId !== undefined) {
      clauses.push('project_id = ?');
      values.push(projectId);
    }
    if (kind !== undefined) {
      clauses.push('kind = ?');
      values.push(kind);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const stmt = this.db.prepare(
      `SELECT * FROM tasks ${where} ORDER BY updated_at DESC, created_at DESC`,
    );
    return (stmt.all(...values) as unknown as TaskRow[]).map(mapTask);
  }

  public getTask(taskId: string): Task | undefined {
    const stmt = this.db.prepare('SELECT * FROM tasks WHERE id = ?');
    const row = stmt.get(taskId) as unknown as TaskRow | undefined;
    return row ? mapTask(row) : undefined;
  }

  public createTask(input: CreateTaskInput): Task {
    const id = input.id ?? `tsk_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const kind: TaskKind = input.kind ?? (input.projectId === null ? 'chat' : 'workspace');
    const permissionMode: PermissionMode =
      input.permissionMode ?? (kind === 'workspace' ? 'auto' : 'plan');
    const stmt = this.db.prepare(`
      INSERT INTO tasks (
        id, project_id, kind, bot_id, permission_mode, title, provider, model, effort,
        branch_name, worktree_path, base_branch, use_worktree, session_id,
        status, diff_added, diff_removed, changed_files_count,
        latest_verify_verdict, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, 0, 0, NULL, ?, ?)
    `);
    stmt.run(
      id,
      input.projectId,
      kind,
      input.botId ?? null,
      permissionMode,
      input.title,
      input.provider,
      input.model?.trim() || null,
      input.effort ?? null,
      input.branchName,
      input.worktreePath,
      input.baseBranch,
      input.useWorktree ? 1 : 0,
      input.status ?? 'idle',
      now,
      now,
    );
    return this.getTask(id)!;
  }

  public updateTask(taskId: string, patch: UpdateTaskPatch): Task | undefined {
    const current = this.getTask(taskId);
    if (!current) return undefined;

    const sets: string[] = [];
    const values: Array<string | number | null> = [];

    if (patch.title !== undefined) {
      sets.push('title = ?');
      values.push(patch.title);
    }
    if (patch.provider !== undefined) {
      sets.push('provider = ?');
      values.push(patch.provider);
    }
    if (patch.model !== undefined) {
      sets.push('model = ?');
      values.push(patch.model?.trim() || null);
    }
    if (patch.effort !== undefined) {
      sets.push('effort = ?');
      values.push(patch.effort ?? null);
    }
    if (patch.projectId !== undefined) {
      sets.push('project_id = ?');
      values.push(patch.projectId);
    }
    if (patch.permissionMode !== undefined) {
      sets.push('permission_mode = ?');
      values.push(patch.permissionMode);
    }
    if (patch.branchName !== undefined) {
      sets.push('branch_name = ?');
      values.push(patch.branchName);
    }
    if (patch.worktreePath !== undefined) {
      sets.push('worktree_path = ?');
      values.push(patch.worktreePath);
    }
    if (patch.baseBranch !== undefined) {
      sets.push('base_branch = ?');
      values.push(patch.baseBranch);
    }
    if (patch.sessionId !== undefined) {
      sets.push('session_id = ?');
      values.push(patch.sessionId);
    }
    if (patch.status !== undefined) {
      sets.push('status = ?');
      values.push(patch.status);
    }
    if (patch.diffAdded !== undefined) {
      sets.push('diff_added = ?');
      values.push(patch.diffAdded);
    }
    if (patch.diffRemoved !== undefined) {
      sets.push('diff_removed = ?');
      values.push(patch.diffRemoved);
    }
    if (patch.changedFilesCount !== undefined) {
      sets.push('changed_files_count = ?');
      values.push(patch.changedFilesCount);
    }
    // Nobody can answer in a task whose folder is gone.
    const queue = patch.status === 'settled' ? [] : patch.queue;
    if (queue !== undefined) {
      sets.push('queue_json = ?');
      values.push(queue.length > 0 ? JSON.stringify(queue) : null);
    }
    const goal = patch.status === 'settled' ? null : patch.goal;
    if (goal !== undefined) {
      sets.push('goal_json = ?');
      values.push(goal && JSON.stringify(goal));
    }
    const undo = patch.status === 'settled' ? null : patch.undo;
    if (undo !== undefined) {
      sets.push('undo_json = ?');
      values.push(undo && JSON.stringify(undo));
    }
    if (patch.artifacts !== undefined) {
      sets.push('artifacts_json = ?');
      values.push(JSON.stringify(patch.artifacts));
    }
    if (patch.prUrl !== undefined) {
      sets.push('pr_url = ?');
      values.push(patch.prUrl);
    }
    if (patch.latestVerifyVerdict !== undefined) {
      sets.push('latest_verify_verdict = ?');
      values.push(patch.latestVerifyVerdict);
    }

    sets.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(taskId);

    const stmt = this.db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`);
    stmt.run(...values);
    return this.getTask(taskId);
  }

  /** Keeps updated_at, so archiving does not reorder the list. */
  public setTaskArchived(taskId: string, archived: boolean): Task | undefined {
    this.db.prepare('UPDATE tasks SET archived = ? WHERE id = ?').run(archived ? 1 : 0, taskId);
    return this.getTask(taskId);
  }

  public getTaskAttachmentsDir(taskId: string): string {
    return path.join(this.attachmentsDir, taskId);
  }

  public deleteTask(taskId: string): boolean {
    try {
      fs.rmSync(this.getTaskAttachmentsDir(taskId), { recursive: true, force: true });
    } catch {
      // Ignore cleanup failures for attached files.
    }
    const runs = this.db
      .prepare('SELECT id FROM runs WHERE task_id = ?')
      .all(taskId) as unknown as Array<{ id: string }>;
    const stmt = this.db.prepare('DELETE FROM tasks WHERE id = ?');
    const result = stmt.run(taskId);
    if (Number(result.changes) > 0) {
      for (const run of runs) {
        this.runLog.delete(run.id);
      }
      return true;
    }
    return false;
  }

  public listRuns(taskId: string): RunRecord[] {
    const stmt = this.db.prepare(
      'SELECT * FROM runs WHERE task_id = ? ORDER BY started_at ASC, id ASC',
    );
    return (stmt.all(taskId) as unknown as RunRow[]).map(mapRun);
  }

  public listRecentAuthorRuns(limit: number): RunRecord[] {
    const stmt = this.db.prepare(
      "SELECT * FROM runs WHERE kind = 'author' AND task_id IS NOT NULL ORDER BY started_at DESC LIMIT ?",
    );
    return (stmt.all(limit) as unknown as RunRow[]).map(mapRun);
  }

  public getRun(runId: string): RunRecord | undefined {
    const stmt = this.db.prepare('SELECT * FROM runs WHERE id = ?');
    const row = stmt.get(runId) as unknown as RunRow | undefined;
    return row ? mapRun(row) : undefined;
  }

  public createRun(input: CreateRunInput): RunRecord {
    const id = input.id ?? `run_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO runs (
        id, task_id, kind, provider, model, effort, bot_id, parent_run_id, command_json, prompt, status, session_id,
        exit_code, cost_usd, duration_ms, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, NULL)
    `);
    stmt.run(
      id,
      input.taskId,
      input.kind,
      input.provider,
      input.model?.trim() || null,
      input.effort ?? null,
      input.botId ?? null,
      input.parentRunId ?? null,
      input.command ? JSON.stringify(input.command) : null,
      input.prompt,
      input.status ?? 'running',
      input.sessionId ?? null,
      now,
    );
    return this.getRun(id)!;
  }

  public updateRun(runId: string, patch: UpdateRunPatch): RunRecord | undefined {
    const current = this.getRun(runId);
    if (!current) return undefined;

    const sets: string[] = [];
    const values: Array<string | number | null> = [];

    if (patch.status !== undefined) {
      sets.push('status = ?');
      values.push(patch.status);
    }
    if (patch.sessionId !== undefined) {
      sets.push('session_id = ?');
      values.push(patch.sessionId);
    }
    if (patch.exitCode !== undefined) {
      sets.push('exit_code = ?');
      values.push(patch.exitCode);
    }
    if (patch.costUsd !== undefined) {
      sets.push('cost_usd = ?');
      values.push(patch.costUsd);
    }
    if (patch.before !== undefined) {
      sets.push('before_commit = ?');
      values.push(patch.before);
    }
    if (patch.after !== undefined) {
      sets.push('after_commit = ?');
      values.push(patch.after);
    }
    if (patch.undone !== undefined) {
      sets.push('undone = ?');
      values.push(patch.undone ? 1 : 0);
    }
    if (patch.completedAt !== undefined) {
      sets.push('completed_at = ?');
      values.push(patch.completedAt);
    }

    if (sets.length === 0) return current;

    values.push(runId);
    const stmt = this.db.prepare(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`);
    stmt.run(...values);
    return this.getRun(runId);
  }

  public markStaleRunsCancelled(): number {
    const now = new Date().toISOString();
    const runResult = this.db
      .prepare(
        "UPDATE runs SET status = 'cancelled', completed_at = ? WHERE status = 'running'",
      )
      .run(now);
    this.db
      .prepare("UPDATE tasks SET status = 'waiting', updated_at = ? WHERE status = 'running'")
      .run(now);
    for (const task of this.listTasks()) {
      if (task.goal?.state !== 'active' && task.goal?.state !== 'checking') continue;
      this.updateTask(task.id, { goal: { ...task.goal, state: 'held', reason: 'The app was closed.' } });
    }
    // Waiting jobs stop too: opening the app must not spend quota by itself.
    for (const orch of this.listOrchestrations()) {
      if (orch.status !== 'running' && orch.status !== 'planning') continue;
      if (orch.status === 'planning' && orch.subtasks.length > 0) {
        this.updateOrchestration(orch.id, { status: 'awaiting_approval' });
        continue;
      }
      this.updateOrchestration(orch.id, {
        status: 'cancelled',
        subtasks: orch.subtasks.map((s) =>
          s.status === 'running' || s.status === 'pending' ? { ...s, status: 'cancelled' } : s,
        ),
      });
    }
    return Number(runResult.changes);
  }

  public listVerifications(taskId: string): VerificationRecord[] {
    const stmt = this.db.prepare(
      // Oldest first, so clients can append live results and read the last one as the latest.
      'SELECT * FROM verifications WHERE task_id = ? ORDER BY created_at ASC, rowid ASC',
    );
    return (stmt.all(taskId) as unknown as VerificationRow[]).map(mapVerification);
  }

  public getVerification(verificationId: string): VerificationRecord | undefined {
    const stmt = this.db.prepare('SELECT * FROM verifications WHERE id = ?');
    const row = stmt.get(verificationId) as unknown as VerificationRow | undefined;
    return row ? mapVerification(row) : undefined;
  }

  public listCommitVerifications(projectId: string, commitHash?: string): VerificationRecord[] {
    if (commitHash) {
      const stmt = this.db.prepare(
        'SELECT * FROM verifications WHERE project_id = ? AND commit_hash = ? ORDER BY created_at DESC',
      );
      return (stmt.all(projectId, commitHash) as unknown as VerificationRow[]).map(mapVerification);
    }
    const stmt = this.db.prepare(
      'SELECT * FROM verifications WHERE project_id = ? AND commit_hash IS NOT NULL ORDER BY created_at DESC',
    );
    return (stmt.all(projectId) as unknown as VerificationRow[]).map(mapVerification);
  }

  public createVerification(input: CreateVerificationInput): VerificationRecord {
    const id = input.id ?? `ver_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO verifications (
        id, task_id, project_id, commit_hash, commit_subject, run_id,
        author_provider, verifier_provider, verdict, summary,
        issues_json, mutated_worktree, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      input.taskId,
      input.projectId ?? null,
      input.commitHash ?? null,
      input.commitSubject ?? null,
      input.runId,
      input.authorProvider,
      input.verifierProvider,
      input.verdict,
      input.summary,
      JSON.stringify(input.issues),
      input.mutatedWorktree ? 1 : 0,
      now,
    );
    return this.getVerification(id)!;
  }

  public listOrchestrations(projectId?: string): Orchestration[] {
    if (projectId) {
      const stmt = this.db.prepare(
        'SELECT * FROM orchestrations WHERE project_id = ? ORDER BY updated_at DESC, created_at DESC',
      );
      return (stmt.all(projectId) as unknown as OrchestrationRow[]).map(mapOrchestration);
    }
    const stmt = this.db.prepare(
      'SELECT * FROM orchestrations ORDER BY updated_at DESC, created_at DESC',
    );
    return (stmt.all() as unknown as OrchestrationRow[]).map(mapOrchestration);
  }

  public getOrchestration(orchestrationId: string): Orchestration | undefined {
    const stmt = this.db.prepare('SELECT * FROM orchestrations WHERE id = ?');
    const row = stmt.get(orchestrationId) as unknown as OrchestrationRow | undefined;
    return row ? mapOrchestration(row) : undefined;
  }

  public getOrchestrationByTaskId(taskId: string): Orchestration | undefined {
    const all = this.listOrchestrations();
    return all.find((o) => o.subtasks.some((s) => s.taskId === taskId));
  }

  public createOrchestration(input: CreateOrchestrationInput): Orchestration {
    const id = input.id ?? `orc_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO orchestrations (
          id, project_id, title, goal, planner_provider, planner_model,
          planner_run_id, plan_summary, status, subtasks_json, guests_json, from_task_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.projectId,
        input.title,
        input.goal,
        input.plannerProvider,
        input.plannerModel?.trim() || null,
        input.plannerRunId ?? null,
        input.planSummary ?? null,
        input.status ?? 'planning',
        JSON.stringify(input.subtasks ?? []),
        JSON.stringify(input.guests ?? []),
        input.fromTaskId ?? null,
        now,
        now,
      );
    return this.getOrchestration(id)!;
  }

  public updateOrchestration(
    orchestrationId: string,
    patch: UpdateOrchestrationPatch,
  ): Orchestration | undefined {
    const current = this.getOrchestration(orchestrationId);
    if (!current) return undefined;

    const sets: string[] = [];
    const values: Array<string | null> = [];
    if (patch.title !== undefined) {
      sets.push('title = ?');
      values.push(patch.title);
    }
    if (patch.plannerRunId !== undefined) {
      sets.push('planner_run_id = ?');
      values.push(patch.plannerRunId);
    }
    if (patch.planSummary !== undefined) {
      sets.push('plan_summary = ?');
      values.push(patch.planSummary);
    }
    if (patch.status !== undefined) {
      sets.push('status = ?');
      values.push(patch.status);
    }
    if (patch.subtasks !== undefined) {
      sets.push('subtasks_json = ?');
      values.push(JSON.stringify(patch.subtasks));
    }
    if (patch.guests !== undefined) {
      sets.push('guests_json = ?');
      values.push(JSON.stringify(patch.guests));
    }
    if (patch.messages !== undefined) {
      sets.push('messages_json = ?');
      values.push(JSON.stringify(patch.messages));
    }
    if (patch.requests !== undefined) {
      sets.push('requests_json = ?');
      values.push(JSON.stringify(patch.requests));
    }
    if (patch.quotaHold !== undefined || patch.quotaAccepted !== undefined) {
      sets.push('quota_json = ?');
      const { quotaHold = current.quotaHold, quotaAccepted = current.quotaAccepted } = patch;
      values.push(JSON.stringify({ hold: quotaHold, accepted: quotaAccepted }));
    }
    if (patch.assumptions !== undefined) {
      sets.push('assumptions_json = ?');
      values.push(JSON.stringify(patch.assumptions));
    }
    if (patch.resultTaskId !== undefined) {
      sets.push('result_task_id = ?');
      values.push(patch.resultTaskId);
    }
    if (patch.resultCommit !== undefined) {
      sets.push('result_commit = ?');
      values.push(patch.resultCommit);
    }
    sets.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(orchestrationId);

    this.db
      .prepare(`UPDATE orchestrations SET ${sets.join(', ')} WHERE id = ?`)
      .run(...values);
    return this.getOrchestration(orchestrationId);
  }

  public deleteOrchestration(orchestrationId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM orchestrations WHERE id = ?')
      .run(orchestrationId);
    return Number(result.changes) > 0;
  }

  public getSettings(): AppSettings {
    const stmt = this.db.prepare('SELECT value_json FROM settings WHERE key = ?');
    const row = stmt.get('app') as unknown as { value_json: string } | undefined;
    if (!row) {
      return {
        ...DEFAULT_SETTINGS,
        cliOverrides: {},
      };
    }

    try {
      const parsed = JSON.parse(row.value_json) as Omit<
        Partial<AppSettings>,
        'defaultProvider' | 'cliOverrides' | 'defaultModels'
      > & {
        defaultProvider?: string;
        cliOverrides?: Record<string, string>;
        theme?: string;
        defaultModels?: Record<string, string>;
        autoStartPlans?: boolean;
      };
      const rawDefault = parsed.defaultProvider;
      const defaultProvider: ProviderId =
        rawDefault === 'gemini'
          ? 'agy'
          : (rawDefault as ProviderId | undefined) ?? DEFAULT_SETTINGS.defaultProvider;
      const cliOverrides: Record<string, string> = parsed.cliOverrides
        ? { ...parsed.cliOverrides }
        : {};
      delete cliOverrides['gemini'];
      const merged: AppSettings = {
        // Until 2026-12-31 there was one theme for both.
        lightTheme: readThemeId(parsed.lightTheme) ?? readThemeId(parsed.theme) ?? DEFAULT_SETTINGS.lightTheme,
        darkTheme: readThemeId(parsed.darkTheme) ?? readThemeId(parsed.theme) ?? DEFAULT_SETTINGS.darkTheme,
        themeOptions:
          ThemeOptionsSchema.safeParse(parsed.themeOptions).data ?? DEFAULT_SETTINGS.themeOptions,
        defaultProvider,
        cliOverrides: cliOverrides as Partial<Record<ProviderId, string>>,
        notifications: parsed.notifications !== false,
        agentBrowser: parsed.agentBrowser !== false,
        botTalk: parsed.botTalk !== false,
        maxParallelJobs: parsed.maxParallelJobs ?? DEFAULT_SETTINGS.maxParallelJobs,
        // Before there were three choices, this was a switch for starting without asking.
        planApproval:
          PLAN_APPROVALS.find((id) => id === parsed.planApproval) ??
          (parsed.autoStartPlans ? 'never' : DEFAULT_SETTINGS.planApproval),
        reviewJobs: parsed.reviewJobs !== false,
        autoTitles: parsed.autoTitles !== false,
        aiCommands: parsed.aiCommands !== false,
        hiddenParts: UI_PARTS.filter((part) => parsed.hiddenParts?.includes(part)),
      };
      if (parsed.defaultModels) {
        const defaultModels: Record<string, string> = { ...parsed.defaultModels };
        delete defaultModels['gemini'];
        merged.defaultModels = defaultModels as Partial<Record<ProviderId, string>>;
      }
      if (parsed.worktreeRoot) {
        merged.worktreeRoot = parsed.worktreeRoot;
      }
      return merged;
    } catch {
      return {
        ...DEFAULT_SETTINGS,
        cliOverrides: {},
      };
    }
  }

  /** The themes the user made, in the order they were made. */
  public listThemes(): OwnTheme[] {
    const rows = this.db.prepare('SELECT value_json FROM themes ORDER BY rowid').all() as { value_json: string }[];
    return rows.flatMap(({ value_json }) => {
      const read = OwnThemeSchema.safeParse(JSON.parse(value_json));
      return read.success ? [read.data] : [];
    });
  }

  public saveTheme(theme: OwnTheme): void {
    this.db
      .prepare(
        'INSERT INTO themes (id, value_json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value_json = excluded.value_json',
      )
      .run(theme.id, JSON.stringify(theme));
  }

  /** A deleted theme that is in use leaves the plain one of the same brightness behind. */
  public deleteTheme(id: OwnThemeId): void {
    const theme = this.listThemes().find((t) => t.id === id);
    this.db.prepare('DELETE FROM themes WHERE id = ?').run(id);
    const { lightTheme, darkTheme } = this.getSettings();
    const plain = theme?.mode ?? 'light';
    if (lightTheme === id) this.updateSettings({ lightTheme: plain });
    if (darkTheme === id) this.updateSettings({ darkTheme: plain });
  }

  public updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next: AppSettings = {
      lightTheme: patch.lightTheme ?? current.lightTheme,
      darkTheme: patch.darkTheme ?? current.darkTheme,
      themeOptions: patch.themeOptions ?? current.themeOptions,
      defaultProvider: patch.defaultProvider ?? current.defaultProvider,
      cliOverrides:
        patch.cliOverrides !== undefined
          ? { ...current.cliOverrides, ...patch.cliOverrides }
          : { ...current.cliOverrides },
      notifications: patch.notifications ?? current.notifications,
      agentBrowser: patch.agentBrowser ?? current.agentBrowser,
      botTalk: patch.botTalk ?? current.botTalk,
      maxParallelJobs: patch.maxParallelJobs ?? current.maxParallelJobs,
      planApproval: patch.planApproval ?? current.planApproval,
      reviewJobs: patch.reviewJobs ?? current.reviewJobs,
      autoTitles: patch.autoTitles ?? current.autoTitles,
      aiCommands: patch.aiCommands ?? current.aiCommands,
      hiddenParts: patch.hiddenParts ?? current.hiddenParts,
    };

    if (patch.defaultModels !== undefined || current.defaultModels !== undefined) {
      const models = { ...(current.defaultModels ?? {}), ...(patch.defaultModels ?? {}) };
      for (const [key, value] of Object.entries(models)) {
        if (typeof value === 'string' && value.trim() === '') {
          delete models[key as ProviderId];
        }
      }
      if (Object.keys(models).length > 0) {
        next.defaultModels = models;
      }
    }

    // Allow clearing an override with an empty string.
    for (const [key, value] of Object.entries(next.cliOverrides)) {
      if (typeof value === 'string' && value.trim() === '') {
        delete next.cliOverrides[key as ProviderId];
      }
    }

    const worktreeRoot =
      patch.worktreeRoot !== undefined ? patch.worktreeRoot.trim() : current.worktreeRoot;
    if (worktreeRoot) {
      next.worktreeRoot = worktreeRoot;
    }

    const stmt = this.db.prepare(`
      INSERT INTO settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `);
    stmt.run('app', JSON.stringify(next));
    return next;
  }
}
