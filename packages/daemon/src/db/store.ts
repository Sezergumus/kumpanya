import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AgentEvent,
  AppSettings,
  Project,
  ProviderId,
  RunRecord,
  Task,
  TaskStatus,
  VerificationIssue,
  VerificationRecord,
  VerificationVerdict,
} from '@stave/protocol';

export function getStaveHome(): string {
  const configured = process.env.STAVE_HOME?.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), '.stave');
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  defaultProvider: 'claude',
  cliOverrides: {},
};

const SAFE_RUN_ID_RE = /^[a-zA-Z0-9_-]+$/;

interface ProjectRow {
  id: string;
  name: string;
  path: string;
  base_branch: string;
  created_at: string;
  last_opened_at: string;
}

interface TaskRow {
  id: string;
  project_id: string;
  title: string;
  provider: ProviderId;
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
  created_at: string;
  updated_at: string;
}

interface RunRow {
  id: string;
  task_id: string;
  kind: 'author' | 'verify';
  provider: ProviderId;
  prompt: string;
  status: 'running' | 'success' | 'error' | 'cancelled';
  session_id: string | null;
  exit_code: number | null;
  cost_usd: number | null;
  duration_ms: number | null;
  started_at: string;
  completed_at: string | null;
}

interface VerificationRow {
  id: string;
  task_id: string;
  run_id: string;
  author_provider: ProviderId;
  verifier_provider: ProviderId;
  verdict: VerificationVerdict;
  summary: string;
  issues_json: string;
  mutated_worktree: number;
  created_at: string;
}

function mapProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    path: row.path,
    baseBranch: row.base_branch,
    createdAt: row.created_at,
    lastOpenedAt: row.last_opened_at,
  };
}

function mapTask(row: TaskRow): Task {
  const task: Task = {
    id: row.id,
    projectId: row.project_id,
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
  if (row.session_id !== null) {
    task.sessionId = row.session_id;
  }
  if (row.latest_verify_verdict !== null) {
    task.latestVerifyVerdict = row.latest_verify_verdict;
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
  if (row.session_id !== null) {
    run.sessionId = row.session_id;
  }
  if (row.exit_code !== null) {
    run.exitCode = row.exit_code;
  }
  if (row.cost_usd !== null) {
    run.costUsd = row.cost_usd;
  }
  if (row.duration_ms !== null) {
    run.durationMs = row.duration_ms;
  }
  if (row.completed_at !== null) {
    run.completedAt = row.completed_at;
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
  return {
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
  projectId: string;
  title: string;
  provider: ProviderId;
  branchName: string;
  worktreePath: string;
  baseBranch: string;
  useWorktree: boolean;
  status?: TaskStatus;
}

export interface UpdateTaskPatch {
  title?: string;
  provider?: ProviderId;
  branchName?: string;
  worktreePath?: string;
  baseBranch?: string;
  sessionId?: string | null;
  status?: TaskStatus;
  diffAdded?: number;
  diffRemoved?: number;
  changedFilesCount?: number;
  latestVerifyVerdict?: VerificationVerdict | null;
}

export interface CreateRunInput {
  id?: string;
  taskId: string;
  kind: 'author' | 'verify';
  provider: ProviderId;
  prompt: string;
  status?: 'running' | 'success' | 'error' | 'cancelled';
  sessionId?: string;
}

export interface UpdateRunPatch {
  status?: 'running' | 'success' | 'error' | 'cancelled';
  sessionId?: string | null;
  exitCode?: number | null;
  costUsd?: number | null;
  durationMs?: number | null;
  completedAt?: string | null;
}

export interface CreateVerificationInput {
  id?: string;
  taskId: string;
  runId: string;
  authorProvider: ProviderId;
  verifierProvider: ProviderId;
  verdict: VerificationVerdict;
  summary: string;
  issues: VerificationIssue[];
  mutatedWorktree: boolean;
}

export class DaemonStore {
  public readonly staveHome: string;
  public readonly dbPath: string;
  public readonly runsDir: string;
  public readonly worktreesDir: string;
  public readonly runLog: JsonlRunLog;
  private readonly db: DatabaseSync;

  constructor(staveHome: string = getStaveHome()) {
    this.staveHome = path.resolve(staveHome);
    this.runsDir = path.join(this.staveHome, 'runs');
    this.worktreesDir = path.join(this.staveHome, 'wt');
    this.dbPath = path.join(this.staveHome, 'state.db');

    fs.mkdirSync(this.staveHome, { recursive: true });
    fs.mkdirSync(this.runsDir, { recursive: true });
    fs.mkdirSync(this.worktreesDir, { recursive: true });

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
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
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

      CREATE TABLE IF NOT EXISTS verifications (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        author_provider TEXT NOT NULL,
        verifier_provider TEXT NOT NULL,
        verdict TEXT NOT NULL,
        summary TEXT NOT NULL,
        issues_json TEXT NOT NULL,
        mutated_worktree INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
      CREATE INDEX IF NOT EXISTS idx_runs_task_id ON runs(task_id);
      CREATE INDEX IF NOT EXISTS idx_verifications_task_id ON verifications(task_id);
    `);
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

  public listTasks(projectId?: string): Task[] {
    if (projectId) {
      const stmt = this.db.prepare(
        'SELECT * FROM tasks WHERE project_id = ? ORDER BY updated_at DESC, created_at DESC',
      );
      return (stmt.all(projectId) as unknown as TaskRow[]).map(mapTask);
    }
    const stmt = this.db.prepare(
      'SELECT * FROM tasks ORDER BY updated_at DESC, created_at DESC',
    );
    return (stmt.all() as unknown as TaskRow[]).map(mapTask);
  }

  public getTask(taskId: string): Task | undefined {
    const stmt = this.db.prepare('SELECT * FROM tasks WHERE id = ?');
    const row = stmt.get(taskId) as unknown as TaskRow | undefined;
    return row ? mapTask(row) : undefined;
  }

  public createTask(input: CreateTaskInput): Task {
    const id = input.id ?? `tsk_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO tasks (
        id, project_id, title, provider, branch_name, worktree_path, base_branch,
        use_worktree, session_id, status, diff_added, diff_removed,
        changed_files_count, latest_verify_verdict, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, 0, 0, NULL, ?, ?)
    `);
    stmt.run(
      id,
      input.projectId,
      input.title,
      input.provider,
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

  public deleteTask(taskId: string): boolean {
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
        id, task_id, kind, provider, prompt, status, session_id,
        exit_code, cost_usd, duration_ms, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, NULL)
    `);
    stmt.run(
      id,
      input.taskId,
      input.kind,
      input.provider,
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
    if (patch.durationMs !== undefined) {
      sets.push('duration_ms = ?');
      values.push(patch.durationMs);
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
    return Number(runResult.changes);
  }

  public listVerifications(taskId: string): VerificationRecord[] {
    const stmt = this.db.prepare(
      'SELECT * FROM verifications WHERE task_id = ? ORDER BY created_at DESC',
    );
    return (stmt.all(taskId) as unknown as VerificationRow[]).map(mapVerification);
  }

  public getVerification(verificationId: string): VerificationRecord | undefined {
    const stmt = this.db.prepare('SELECT * FROM verifications WHERE id = ?');
    const row = stmt.get(verificationId) as unknown as VerificationRow | undefined;
    return row ? mapVerification(row) : undefined;
  }

  public createVerification(input: CreateVerificationInput): VerificationRecord {
    const id = input.id ?? `ver_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO verifications (
        id, task_id, run_id, author_provider, verifier_provider,
        verdict, summary, issues_json, mutated_worktree, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      input.taskId,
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
      const parsed = JSON.parse(row.value_json) as Partial<AppSettings>;
      const merged: AppSettings = {
        theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : DEFAULT_SETTINGS.theme,
        defaultProvider: parsed.defaultProvider ?? DEFAULT_SETTINGS.defaultProvider,
        cliOverrides: parsed.cliOverrides ? { ...parsed.cliOverrides } : {},
      };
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

  public updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next: AppSettings = {
      theme: patch.theme ?? current.theme,
      defaultProvider: patch.defaultProvider ?? current.defaultProvider,
      cliOverrides:
        patch.cliOverrides !== undefined
          ? { ...current.cliOverrides, ...patch.cliOverrides }
          : { ...current.cliOverrides },
    };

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
