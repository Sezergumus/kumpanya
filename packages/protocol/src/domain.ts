import type { AgentEvent } from './events.js';
import type { DetectedCli, PermissionMode, ProviderId } from './providers.js';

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
  createdAt: string;
  lastOpenedAt: string;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  provider: ProviderId;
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
  createdAt: string;
  updatedAt: string;
}

export interface RunRecord {
  id: string;
  taskId: string;
  kind: 'author' | 'verify';
  provider: ProviderId;
  prompt: string;
  status: 'running' | 'success' | 'error' | 'cancelled';
  sessionId?: string;
  exitCode?: number | null;
  costUsd?: number;
  durationMs?: number;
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
  taskId: string;
  runId: string;
  authorProvider: ProviderId;
  verifierProvider: ProviderId;
  verdict: VerificationVerdict;
  summary: string;
  issues: VerificationIssue[];
  mutatedWorktree: boolean;
  createdAt: string;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  defaultProvider: ProviderId;
  worktreeRoot?: string;
  cliOverrides: Partial<Record<ProviderId, string>>;
}

export type MergeStrategy = 'squash' | 'rebase' | 'merge';

export interface MergeResult {
  ok: boolean;
  strategy: MergeStrategy;
  commitHash?: string;
  conflictDetails?: string;
}

export interface RpcMethodMap {
  health: {
    params: Record<string, never>;
    result: { ok: true; version: string; nodeVersion: string; pid: number; staveHome: string };
  };
  'cli.detect': {
    params: { rescan?: boolean };
    result: DetectedCli[];
  };
  'project.list': {
    params: Record<string, never>;
    result: Project[];
  };
  'project.add': {
    params: { path: string };
    result: Project;
  };
  'project.remove': {
    params: { projectId: string };
    result: { ok: true };
  };
  'task.list': {
    params: { projectId?: string };
    result: Task[];
  };
  'task.create': {
    params: {
      projectId: string;
      title: string;
      provider: ProviderId;
      useWorktree?: boolean;
      baseBranch?: string;
    };
    result: Task;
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
      permissionMode?: PermissionMode;
    };
    result: RunRecord;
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
  'task.discard': {
    params: { taskId: string };
    result: { ok: true };
  };
  'task.verify': {
    params: { taskId: string; verifierProvider: ProviderId; includeTests?: boolean };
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
  | { type: 'run.updated'; run: RunRecord }
  | { type: 'verify.completed'; verification: VerificationRecord }
  | { type: 'cli.detected'; clis: DetectedCli[] };
