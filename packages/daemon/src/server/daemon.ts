import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import {
  checkSchedule,
  getApprovalReasons,
  getLowQuota,
  getFinalText,
  guestAsBot,
  MAX_GOAL_ROUNDS,
  isTestableFile,
  isTestFile,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PERMISSION_MODE_ORDER,
  DEFAULT_SCHEDULE_PROMPT,
  joinPromptAttachments,
  NEW_CHAT_TITLE,
  splitPromptAttachments,
  RpcParamSchemas,
  type AgentEvent,
  type Bot,
  type CliUsageSummary,
  type CommandGuess,
  type DaemonWsMessage,
  type DetectedCli,
  type DiffResult,
  type GuestBot,
  type Orchestration,
  type OrchestrationSubtask,
  type Project,
  type ProjectChecks,
  type ProviderId,
  type RpcMethod,
  type RpcMethodMap,
  type RpcResponse,
  type QueuedMessage,
  type RunCommand,
  type RunFailure,
  type RunRecord,
  type Artifact,
  type Task,
  type TaskGoal,
  type TaskStatus,
  type VerificationRecord,
} from '@kumpanya/protocol';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildOrchestrationPlanPrompt,
  buildVerifyPrompt,
  getAdapter,
  ORCHESTRATION_PLAN_JSON_SCHEMA,
  parseOrchestrationPlan,
  parseVerifyOutput,
  VERIFICATION_JSON_SCHEMA,
} from '../cli/adapters/index.js';
import { prepareAttachments, removeOldPastedFiles, savePastedFile } from '../attachments.js';
import { buildTitlePrompt, parseTitle, pickSmallModel, titleFromMessage } from '../cli/chat-title.js';
import type { AdapterInvocationSpec, McpServerRef } from '../cli/adapters/types.js';
import { RunProcessManager } from '../cli/process.js';
import { detectInstalledClis, enrichCliModels, resolveExecutable } from '../cli/resolve.js';
import { collectCliUsage } from '../cli/usage.js';
import { searchMessages } from '../db/search.js';
import { DaemonStore } from '../db/store.js';
import { Crew, type CrewSeat } from './crew.js';
import { buildThemePrompt, parseThemeReply } from './theme-maker.js';
import { growTestsNote } from './tests-note.js';
import { interruptionNote, undoNote } from './interruption.js';
import { PlanRunner } from './plan-runner.js';
import { Storage } from './storage.js';
import { assignWorkers, keepGuestDistinct } from './plan-workers.js';
import { handoverNote } from './handover.js';
import {
  buildGoalPrompt,
  buildSidePrompt,
  COMPACT_PROMPT,
  commandNote,
  nextRoundPrompt,
  parseGoalReply,
} from './commands.js';
import { buildCommandPrompt, collectEvidence, parseCommandReply } from '../git/command-guess.js';
import { prepareRun, suggestChecks, suggestRun } from '../git/project-run.js';
import {
  describeFailedChecks,
  getBranchInfo,
  getPullRequest,
  findIssueUrl,
  listAllIssues,
  listIssues,
  listPullRequests,
  pushBranch,
  readIssue,
  toPullRequestBody,
} from '../git/github.js';
import { extractFileMentions, listDocuments, listFiles, readFileIn } from '../files.js';
import { changedFiles, restoreFiles, saveFiles, snapshotExists } from '../git/undo.js';
import {
  commitWorktree,
  createWorktree,
  getCommitDiff,
  getWorktreeDiff,
  inspectRepo,
  listCommits,
  listTrackedFiles,
  mergeWorktree,
  removeWorktree,
} from '../git/worktree.js';
import {
  discoverSkills,
  extractBotMentions,
  extractSkillInvocations,
  readSkillContent,
} from '../skills/discover.js';

const DAEMON_VERSION = '0.1.0';
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const DISCARD_CANCEL_WAIT_MS = 2000;
const SCHEDULE_TICK_MS = 20_000;
const SMALL_MODEL_TIMEOUT_MS = 60_000;
/** A large model with much reasoning may design the theme. */
const THEME_TIMEOUT_MS = 240_000;
const USAGE_FRESH_MS = 60_000;
const USAGE_STALE_MS = 5 * 60_000;
const MAX_ARTIFACTS = 200;

export interface StartDaemonOptions {
  port?: number;
  token?: string;
  kumpanyaHome?: string;
  /** MCP address of the built-in browser, when a desktop window hosts one. */
  browser?: { url: string; token: string };
  /** How long one tool call waits for a teammate. */
  crewWaitMs?: number;
  /** Reads what is left of the CLIs. Tests must not depend on the real ones. */
  readUsage?: typeof collectCliUsage;
}

export interface RunningDaemon {
  port: number;
  token: string;
  close: () => Promise<void>;
}

class RpcError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 200) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function constantTimeTokenMatch(provided: string | null | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractBearerToken(headerValue: string | string[] | undefined): string | null {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw) return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1]?.trim() || null;
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (origin === 'file://') return true;
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

function setCorsHeaders(req: http.IncomingMessage, res: http.ServerResponse): void {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let failed = false;

    req.on('data', (chunk: Buffer) => {
      if (failed) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        failed = true;
        reject(new RpcError('PAYLOAD_TOO_LARGE', 'Request body exceeds 10MB limit.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        reject(new RpcError('INVALID_JSON', 'Request body is empty.', 400));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new RpcError('INVALID_JSON', 'Request body must be valid JSON.', 400));
      }
    });

    req.on('error', (err) => {
      if (failed) return;
      failed = true;
      reject(new RpcError('REQUEST_ERROR', err.message, 400));
    });
  });
}

function verdictToTaskStatus(verdict: VerificationRecord['verdict']): TaskStatus {
  if (verdict === 'pass') return 'verified';
  if (verdict === 'concerns') return 'waiting';
  return 'error';
}

type ReviewResult = RpcMethodMap['task.verify']['result'] & { isUnreadable?: boolean };

export async function startDaemon(options: StartDaemonOptions = {}): Promise<RunningDaemon> {
  const listenPort = options.port ?? 0;
  const token = options.token?.trim() || crypto.randomBytes(24).toString('hex');
  const store = new DaemonStore(options.kumpanyaHome);
  store.markStaleRunsCancelled();

  const processManager = new RunProcessManager();
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();

  let closePromise: Promise<void> | null = null;

  const activeRunsByTask = new Map<string, Set<string>>();
  const runTaskIndex = new Map<string, string>();
  const cancelledRunIds = new Set<string>();
  /** Runs whose folder is being saved before their CLI starts. */
  const startingRuns = new Set<string>();
  const launchingOrchestrations = new Set<string>();
  const runCompletionWaiters = new Map<string, Set<() => void>>();

  let cachedClis: DetectedCli[] | null = null;
  let pendingCliScan: Promise<DetectedCli[]> | null = null;
  let cliScanGen = 0;
  let cachedUsage: CliUsageSummary[] | null = null;
  let cachedUsageAt = 0;
  let pendingUsageFetch: Promise<CliUsageSummary[]> | null = null;
  let crewUrl = '';

  function broadcast(message: DaemonWsMessage): void {
    const frame = JSON.stringify(message);
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(frame);
        } catch {
          // Ignore send failures on closing sockets.
        }
      }
    }
  }

  function registerActiveRun(taskId: string, runId: string): void {
    let set = activeRunsByTask.get(taskId);
    if (!set) {
      set = new Set<string>();
      activeRunsByTask.set(taskId, set);
    }
    set.add(runId);
    runTaskIndex.set(runId, taskId);
  }

  /** Questions on the side. They do not make the task busy, but nothing may remove its folder under them. */
  async function stopSideRuns(taskId: string): Promise<void> {
    const ids = [...runTaskIndex].flatMap(([runId, id]) =>
      id === taskId && store.getRun(runId)?.kind === 'btw' ? [runId] : [],
    );
    for (const id of ids) await cancelTaskRuns(taskId, id);
    await Promise.all(ids.map((id) => waitForRunExit(id, DISCARD_CANCEL_WAIT_MS)));
  }

  function unregisterActiveRun(taskId: string, runId: string): void {
    const set = activeRunsByTask.get(taskId);
    if (set) {
      set.delete(runId);
      if (set.size === 0) {
        activeRunsByTask.delete(taskId);
      }
    }
    runTaskIndex.delete(runId);
    cancelledRunIds.delete(runId);

    const waiters = runCompletionWaiters.get(runId);
    if (waiters) {
      runCompletionWaiters.delete(runId);
      for (const resolve of waiters) {
        resolve();
      }
    }
  }

  function getTaskActiveRunIds(taskId: string): string[] {
    const set = activeRunsByTask.get(taskId);
    return set ? Array.from(set) : [];
  }

  function waitForRunExit(runId: string, timeoutMs: number): Promise<void> {
    if (!runTaskIndex.has(runId)) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let set = runCompletionWaiters.get(runId);
      if (!set) {
        set = new Set<() => void>();
        runCompletionWaiters.set(runId, set);
      }
      const done = () => {
        clearTimeout(timer);
        const current = runCompletionWaiters.get(runId);
        current?.delete(done);
        if (current && current.size === 0) {
          runCompletionWaiters.delete(runId);
        }
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      timer.unref?.();
      set.add(done);
    });
  }

  /** In a shared folder a task only counts the files its own bots changed. */
  async function countChanges(task: Task, diff: DiffResult) {
    let { files } = diff;
    if (!task.useWorktree && files.length > 0) {
      const own = new Set<string>();
      for (const { before, after, undone } of store.listRuns(task.id)) {
        if (!before || !after || undone) continue;
        const changed = await changedFiles(task.worktreePath, before, after).catch(() => []);
        for (const file of changed) own.add(file);
      }
      files = files.filter((f) => own.has(f.path) || (f.oldPath && own.has(f.oldPath)));
    }
    return {
      diffAdded: files.reduce((sum, f) => sum + f.added, 0),
      diffRemoved: files.reduce((sum, f) => sum + f.removed, 0),
      changedFilesCount: files.length,
    };
  }

  async function refreshTaskDiffStats(task: Task): Promise<Task> {
    if (!fs.existsSync(task.worktreePath)) {
      return task;
    }
    try {
      const diff = await getWorktreeDiff(task.worktreePath);
      const counts = await countChanges(task, diff);
      if (
        counts.diffAdded !== task.diffAdded ||
        counts.diffRemoved !== task.diffRemoved ||
        counts.changedFilesCount !== task.changedFilesCount
      ) {
        const updated = store.updateTask(task.id, counts);
        if (updated) {
          broadcast({ type: 'task.updated', task: updated });
          return updated;
        }
      }
    } catch {
      // Best-effort diff refresh.
    }
    return task;
  }

  function requireProject(projectId: string) {
    const project = store.getProject(projectId);
    if (!project) {
      throw new RpcError('NOT_FOUND', `Project not found: ${projectId}`);
    }
    return project;
  }

  function requireTask(taskId: string) {
    const task = store.getTask(taskId);
    if (!task) {
      throw new RpcError('NOT_FOUND', `Task not found: ${taskId}`);
    }
    return task;
  }

  async function detectClisCached(rescan = false): Promise<DetectedCli[]> {
    if (!rescan && cachedClis) {
      return cachedClis;
    }
    if (!rescan && pendingCliScan) {
      return pendingCliScan;
    }
    const overrides = store.getSettings().cliOverrides;
    const gen = ++cliScanGen;

    if (rescan) {
      const scanPromise = detectInstalledClis(overrides, { includeSlowModels: true })
        .then((clis) => {
          if (cliScanGen === gen) {
            cachedClis = clis;
            broadcast({ type: 'cli.detected', clis });
          }
          return clis;
        })
        .finally(() => {
          if (pendingCliScan === scanPromise) {
            pendingCliScan = null;
          }
        });
      pendingCliScan = scanPromise;
      return scanPromise;
    }

    const fastScanPromise = detectInstalledClis(overrides, { includeSlowModels: false })
      .then((clis) => {
        if (cliScanGen === gen) {
          cachedClis = clis;
          broadcast({ type: 'cli.detected', clis });
          if (clis.some((c) => c.installed && c.modelsLoading)) {
            void enrichCliModels(clis, overrides, (updated) => {
              if (cliScanGen !== gen) return;
              cachedClis = updated;
              broadcast({ type: 'cli.detected', clis: updated });
            });
          }
        }
        return clis;
      })
      .finally(() => {
        if (pendingCliScan === fastScanPromise) {
          pendingCliScan = null;
        }
      });
    pendingCliScan = fastScanPromise;
    return fastScanPromise;
  }

  async function getCliUsageCached(refresh = false): Promise<CliUsageSummary[]> {
    if (!refresh && cachedUsage && Date.now() - cachedUsageAt < USAGE_FRESH_MS) {
      return cachedUsage;
    }
    if (pendingUsageFetch) {
      return pendingUsageFetch;
    }
    const overrides = store.getSettings().cliOverrides;
    const promise = (options.readUsage ?? collectCliUsage)(overrides)
      .then((usage) => {
        cachedUsage = usage;
        cachedUsageAt = Date.now();
        return usage;
      })
      .finally(() => {
        if (pendingUsageFetch === promise) {
          pendingUsageFetch = null;
        }
      });
    pendingUsageFetch = promise;
    return promise;
  }

  /** The usage without waiting. When it is old it is read again, and the plans look once more. */
  function usageForPlans(): CliUsageSummary[] | null {
    const age = Date.now() - cachedUsageAt;
    if (age > USAGE_FRESH_MS && !pendingUsageFetch) {
      void getCliUsageCached()
        .catch(() => {
          // Without numbers nothing is held back.
          cachedUsage = [];
          cachedUsageAt = Date.now();
        })
        .then(() => plans.next());
    }
    return cachedUsage && age < USAGE_STALE_MS ? cachedUsage : null;
  }

  function setTaskTitle(taskId: string, title: string): void {
    const updated = store.updateTask(taskId, { title });
    if (updated) broadcast({ type: 'task.updated', task: updated });
  }

  /** The answer of a model that sees nothing but the prompt. Undefined when it gives none. */
  async function askModel(
    provider: ProviderId,
    /** Undefined leaves the choice to the CLI. */
    model: string | undefined,
    prompt: string,
    { id = `small-${crypto.randomUUID()}`, timeoutMs = SMALL_MODEL_TIMEOUT_MS } = {},
  ): Promise<string | undefined> {
    if (closePromise) return undefined;
    const adapter = getAdapter(provider);
    // An empty place, so that it cannot read the project or load its rules.
    const cwd = os.tmpdir();
    const spec = adapter.buildVerifySpec({ cwd, prompt, model });
    const resolved = resolveExecutable(spec.binName, store.getSettings().cliOverrides[provider]);
    if (!resolved) return undefined;

    let seq = 0;
    let finalText: string | undefined;
    const texts: string[] = [];
    const parser = adapter.createParser({ runId: id, taskId: id, provider, nextSeq: () => ++seq });
    const read = (events: AgentEvent[]) => {
      for (const event of events) {
        if (event.type === 'text.completed' && !event.parentCallId) texts.push(event.text);
        else if (event.type === 'run.completed' && event.finalText) finalText = event.finalText;
      }
    };
    return new Promise((resolve) => {
      const timer = setTimeout(() => processManager.cancel(id), timeoutMs);
      timer.unref();
      const finish = (answer?: string) => {
        clearTimeout(timer);
        resolve(answer);
      };
      processManager.start({
        runId: id,
        command: resolved.command,
        args: [...resolved.prefixArgs, ...spec.args],
        cwd,
        stdinPrompt: spec.stdinPrompt,
        env: spec.env,
        onStdoutLine: (line) => read(parser.pushLine(line)),
        onStderrLine: () => {},
        onError: () => finish(),
        onClose: (code) => {
          read(parser.flush());
          finish(code === 0 ? (finalText ?? texts.at(-1)) : undefined);
        },
      });
    });
  }

  /** Asks a small model for a title. Any failure keeps the title taken from the message. */
  async function writeChatTitle(
    taskId: string,
    provider: ProviderId,
    chatModel: string | undefined,
    message: string,
    firstTitle: string,
  ): Promise<void> {
    const cli = (await detectClisCached()).find((c) => c.id === provider);
    const model = pickSmallModel(provider, cli?.models ?? [], chatModel);
    if (!model) return;
    const title = parseTitle((await askModel(provider, model, buildTitlePrompt(message))) ?? '');
    // A different title means the user renamed or deleted the chat meanwhile.
    if (title && !closePromise && store.getTask(taskId)?.title === firstTitle) setTaskTitle(taskId, title);
  }

  /** The cheapest model of each installed CLI, the wanted CLI first. */
  async function listSmallModels(first: ProviderId) {
    const chatModels = store.getSettings().defaultModels;
    const clis = (await detectClisCached()).filter((c) => c.installed && getAdapter(c.id).supportsVerify);
    clis.sort((a, b) => Number(b.id === first) - Number(a.id === first));
    return clis.flatMap((cli) => {
      const model = pickSmallModel(cli.id, cli.models ?? [], chatModels?.[cli.id]);
      const label = cli.models?.find((m) => m.id === model)?.label ?? model;
      return model ? [{ provider: cli.id, model, label }] : [];
    });
  }

  /** The last answer about each project. The same files are not paid for twice. */
  const commandGuesses = new Map<string, { evidence: string; guess: Promise<CommandGuess> }>();

  /** Lets a small model find the commands of a project. Throws when none can tell. */
  async function askCommands(project: Project, failure?: RunFailure): Promise<CommandGuess> {
    const settings = store.getSettings();
    if (!settings.aiCommands) throw new RpcError('AI_OFF', 'Looking for commands with AI is off in the settings.');
    const folder = failure ? requireTask(failure.taskId).worktreePath : project.path;
    const evidence = await collectEvidence(folder);

    const ask = async (): Promise<CommandGuess> => {
      const small = await listSmallModels(settings.defaultProvider);
      if (small.length === 0) throw new RpcError('NO_SMALL_MODEL', 'No installed CLI has a small model for this.');
      const prompt = buildCommandPrompt(evidence.text, process.platform === 'win32', failure);
      // The first one may not be signed in.
      for (const { provider, model, label } of small.slice(0, 2)) {
        const guess = parseCommandReply((await askModel(provider, model, prompt)) ?? '', evidence);
        if (guess) return { ...guess, by: `${PROVIDER_LABELS[provider]}, ${label}` };
      }
      throw new RpcError('NO_ANSWER', 'The small model gave no answer that could be read.');
    };

    if (failure) return ask();
    const known = commandGuesses.get(project.id);
    if (known?.evidence === evidence.text) return known.guess;
    const entry = { evidence: evidence.text, guess: ask() };
    commandGuesses.set(project.id, entry);
    // The next question may find a CLI that works.
    entry.guess.catch(() => {
      if (commandGuesses.get(project.id) === entry) commandGuesses.delete(project.id);
    });
    return entry.guess;
  }

  /** The test command of a project. A small model is asked only when there are tests nobody could place. */
  async function findChecks(project: Project): Promise<ProjectChecks & { reason?: string }> {
    const checks = await suggestChecks(project.path, project.run);
    if (checks.test || !store.getSettings().aiCommands) return checks;
    if (!(await collectEvidence(project.path)).hasTests) return checks;
    try {
      const { test, setup, reason, by } = await askCommands(project);
      if (!test) return checks;
      return { test, setup: project.run?.setup || setup || checks.setup, reason: `${reason} (${by})` };
    } catch {
      return checks;
    }
  }

  function crewOf(seat: CrewSeat): Bot[] {
    if (!store.getSettings().botTalk) return [];
    return store.listBots().filter((bot) => !seat.chain.includes(bot.id));
  }

  /** The job this seat works on, when it does so for the user and not for a teammate. */
  function jobOfSeat(seat: CrewSeat) {
    const orch = store.getOrchestrationByTaskId(seat.taskId);
    const job = orch?.subtasks.find((s) => s.taskId === seat.taskId);
    const isLead = seat.runId === seat.rootRunId && job?.botId === seat.bot.id;
    return orch?.resultTaskId && job && isLead ? { orch, job } : undefined;
  }

  const canAskCrew = (seat: CrewSeat, provider: ProviderId) =>
    getAdapter(provider).supportsMcp && crewOf(seat).length > 0;
  const canAskUser = (seat: CrewSeat, provider: ProviderId) =>
    getAdapter(provider).supportsMcp && jobOfSeat(seat) !== undefined;

  /** Nobody waits for these once the run that asked has ended. */
  async function stopAskedRuns(runId: string): Promise<void> {
    team.leave(runId);
    const asked = getTaskActiveRunIds(runTaskIndex.get(runId) ?? '').filter(
      (id) => store.getRun(id)?.parentRunId === runId,
    );
    for (const id of asked) {
      cancelledRunIds.add(id);
      processManager.cancel(id);
    }
    await Promise.all(asked.map((id) => waitForRunExit(id, DISCARD_CANCEL_WAIT_MS)));
  }

  /** Runs a bot inside a teammate's task, in the same folder, to answer one message. */
  function startAskRun(asker: CrewSeat, bot: Bot, message: string): string {
    const task = requireTask(asker.taskId);
    const { provider } = bot;
    const adapter = getAdapter(provider);
    const settings = store.getSettings();
    // Asking a bot with more rights must not be a way around the limits of this run.
    const permissionMode =
      PERMISSION_MODE_ORDER.find((m) => m === bot.permissionMode || m === asker.permissionMode) ??
      'plan';
    const earlier = store
      .listRuns(task.id)
      .findLast((r) => r.kind === 'ask' && r.botId === bot.id && r.status === 'success');
    const sessionId =
      adapter.supportsResume && earlier?.provider === provider ? earlier.sessionId : undefined;

    const intro = sessionId
      ? `${asker.bot.name} has another message for you.`
      : [
          `<bot-instructions name="${bot.name.replace(/"/g, '&quot;')}">`,
          store.readBotInstructions(bot).trim() || `Respond as ${bot.name}.`,
          '</bot-instructions>',
          '',
          `Your teammate ${asker.bot.name} is working in this folder for the user and needs you. Do only what the message asks. Your last message goes to ${asker.bot.name}: keep it short and concrete, with files and lines where they help.`,
        ].join('\n');

    const runId = `run_${crypto.randomUUID()}`;
    const seat: CrewSeat = {
      runId,
      rootRunId: asker.rootRunId,
      taskId: task.id,
      bot,
      permissionMode,
      chain: [...asker.chain, bot.id],
    };
    const attachmentsDir = store.getTaskAttachmentsDir(task.id);
    const spec = adapter.buildRunSpec({
      cwd: task.worktreePath,
      prompt: `${intro}\n\nMessage from ${asker.bot.name}:\n${message}`,
      model: bot.model,
      effort: bot.effort,
      sessionId,
      permissionMode,
      extraDirs: fs.existsSync(attachmentsDir) ? [attachmentsDir] : [],
      mcpServers: canAskCrew(seat, provider) ? [team.open(seat, crewUrl)] : [],
    });
    const resolved = resolveExecutable(spec.binName, settings.cliOverrides[provider]);
    if (!resolved) {
      team.leave(runId);
      throw new Error(`${bot.name} cannot work: "${spec.binName}" is not installed.`);
    }

    const run = store.createRun({
      id: runId,
      taskId: task.id,
      kind: 'ask',
      provider,
      model: bot.model ?? null,
      effort: bot.effort ?? null,
      botId: bot.id,
      parentRunId: asker.runId,
      prompt: message,
      status: 'running',
      sessionId,
    });
    broadcast({ type: 'run.updated', run });
    registerActiveRun(task.id, runId);
    const error = followRun(run, task, spec, resolved, () => stopAskedRuns(runId));
    if (error) throw new Error(`${bot.name} could not start: ${error.message}`);
    return runId;
  }

  /** Starts the CLI for a run beside the conversation of a task, and keeps what it says. */
  function followRun(
    { id: runId, provider, sessionId }: RunRecord,
    task: Task,
    spec: AdapterInvocationSpec,
    resolved: { command: string; prefixArgs: string[] },
    beforeEnd?: () => Promise<void>,
    afterEnd?: (run: RunRecord) => void,
  ): Error | undefined {
    const adapter = getAdapter(provider);
    let seq = 0;
    let failed = false;
    let completed = false;
    let ended = false;
    let nextSessionId = sessionId;
    let costUsd: number | undefined;
    let durationMs: number | undefined;
    const nextSeq = () => ++seq;
    const parser = adapter.createParser({ runId, taskId: task.id, provider, nextSeq });
    const base = () => ({
      seq: nextSeq(),
      ts: new Date().toISOString(),
      runId,
      taskId: task.id,
      provider,
    });
    const emit = (event: AgentEvent) => {
      try {
        store.runLog.append(runId, event);
      } catch {
        // The task may have been deleted meanwhile.
      }
      broadcast({ type: 'agent.event', event });
      if (event.type === 'session.started') nextSessionId = event.sessionId;
      else if (event.type === 'usage.reported') {
        costUsd = event.costUsd ?? costUsd;
        durationMs = event.durationMs ?? durationMs;
      } else if (event.type === 'error' && event.severity === 'fatal') failed = true;
      else if (event.type === 'run.completed') completed = true;
    };
    const finish = async (exitCode: number | null, error?: Error) => {
      if (ended) return;
      ended = true;
      const cancelled = cancelledRunIds.has(runId);
      await beforeEnd?.();
      parser.flush().forEach(emit);
      if (error) emit({ ...base(), type: 'error', severity: 'fatal', message: error.message });
      const status = cancelled ? 'cancelled' : exitCode === 0 && !failed ? 'success' : 'error';
      if (!completed) emit({ ...base(), type: 'run.completed', status, exitCode });
      const updated = store.updateRun(runId, {
        status,
        exitCode,
        sessionId: nextSessionId ?? null,
        costUsd: costUsd ?? null,
        durationMs: durationMs ?? null,
        completedAt: new Date().toISOString(),
      });
      if (updated) broadcast({ type: 'run.updated', run: updated });
      unregisterActiveRun(task.id, runId);
      if (updated) afterEnd?.(updated);
    };

    try {
      processManager.start({
        runId,
        command: resolved.command,
        args: [...resolved.prefixArgs, ...spec.args],
        cwd: task.worktreePath,
        stdinPrompt: spec.stdinPrompt,
        env: spec.env,
        onStdoutLine: (line) => parser.pushLine(line).forEach(emit),
        onStderrLine: (line) => emit({ ...base(), type: 'stderr.line', line }),
        onClose: (code) => void finish(code),
        onError: (err) => void finish(null, err),
      });
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      void finish(null, error);
      return error;
    }
    return undefined;
  }

  function requireCli(provider: ProviderId, binName: string) {
    const resolved = resolveExecutable(binName, store.getSettings().cliOverrides[provider]);
    if (resolved) return resolved;
    throw new RpcError(
      'CLI_NOT_FOUND',
      `Executable for "${binName}" not found. Check PATH or CLI overrides in settings.`,
    );
  }

  function requireOpenTask(taskId: string): Task {
    const task = requireTask(taskId);
    if (plannedJob(taskId)) throw new RpcError('CONFLICT', 'This does not work in a job of a plan.');
    if (!fs.existsSync(task.worktreePath)) {
      throw new RpcError('WORKTREE_MISSING', `Working directory does not exist: ${task.worktreePath}`);
    }
    return task;
  }

  function askOnTheSide(params: RpcMethodMap['task.btw']['params']): RunRecord {
    const task = requireOpenTask(params.taskId);
    const provider = params.provider ?? task.provider;
    const isOwn = provider === task.provider;
    const model = params.model?.trim() || (isOwn ? task.model : undefined);
    const effort = params.effort ?? (isOwn ? task.effort : undefined);
    const runs = store.listRuns(task.id);
    const current = runs.findLast((r) => r.kind === 'author' && r.status === 'running');
    const readEvents = (id: string) => store.runLog.read(id);
    const attachmentsDir = store.getTaskAttachmentsDir(task.id);
    const spec = getAdapter(provider).buildRunSpec({
      cwd: task.worktreePath,
      prompt: buildSidePrompt(
        params.question,
        handoverNote(runs, readEvents, 'This is what the user and the assistant said so far.'),
        current && { run: current, events: readEvents(current.id) },
      ),
      model,
      effort,
      permissionMode: 'plan',
      extraDirs: fs.existsSync(attachmentsDir) ? [attachmentsDir] : [],
      mcpServers: [],
    });
    const resolved = requireCli(provider, spec.binName);
    const run = store.createRun({
      taskId: task.id,
      kind: 'btw',
      provider,
      model: model ?? null,
      effort: effort ?? null,
      prompt: params.question,
      status: 'running',
    });
    broadcast({ type: 'run.updated', run });
    // Known to the task, but it stays free for messages.
    runTaskIndex.set(run.id, task.id);
    const error = followRun(run, task, spec, resolved);
    if (error) throw new RpcError('SPAWN_FAILED', error.message);
    return run;
  }

  function compactTask(taskId: string): RunRecord {
    const task = requireOpenTask(taskId);
    if (getTaskActiveRunIds(task.id).length > 0) {
      throw new RpcError('CONFLICT', 'Wait until the bot is done, or stop it first.');
    }
    const runs = store.listRuns(task.id);
    const talk = runs.filter((r) => !r.undone && (r.kind === 'author' || (r.kind === 'compact' && r.status === 'success')));
    if (talk.at(-1)?.kind !== 'author') {
      throw new RpcError('CONFLICT', 'There is nothing new to summarize.');
    }
    const { provider, model, effort } = task;
    const adapter = getAdapter(provider);
    const sessionId = adapter.supportsResume ? task.sessionId : undefined;
    const context = sessionId
      ? pendingUndoNote(task.id)
      : handoverNote(runs, (id) => store.runLog.read(id));
    const spec = adapter.buildRunSpec({
      cwd: task.worktreePath,
      prompt: context ? `${context}\n\n${COMPACT_PROMPT}` : COMPACT_PROMPT,
      model,
      effort,
      sessionId,
      permissionMode: 'plan',
      extraDirs: [],
      mcpServers: [],
    });
    const resolved = requireCli(provider, spec.binName);
    const run = store.createRun({
      taskId: task.id,
      kind: 'compact',
      provider,
      model: model ?? null,
      effort: effort ?? null,
      prompt: COMPACT_PROMPT,
      status: 'running',
      sessionId,
    });
    broadcast({ type: 'run.updated', run });
    registerActiveRun(task.id, run.id);
    const busy = store.updateTask(task.id, { status: 'running', undo: null });
    if (busy) broadcast({ type: 'task.updated', task: busy });
    const error = followRun(run, task, spec, resolved, undefined, (ended) => {
      const hasSummary = ended.status === 'success' && getFinalText(store.runLog.read(run.id)) !== '';
      if (ended.status === 'success' && !hasSummary) {
        const failed = store.updateRun(run.id, { status: 'error' });
        if (failed) broadcast({ type: 'run.updated', run: failed });
      }
      const free = store.updateTask(task.id, {
        status: task.status,
        // The next message starts a new session that is told the summary.
        ...(hasSummary ? { sessionId: null } : {}),
      });
      if (free) broadcast({ type: 'task.updated', task: free });
      afterRun(task.id, ended.status === 'success' && !hasSummary ? 'error' : ended.status, run.id);
    });
    if (error) throw new RpcError('SPAWN_FAILED', error.message);
    return run;
  }

  /** What a session that goes on has to know about work the user took back. */
  function pendingUndoNote(taskId: string): string | undefined {
    const runs = store.listRuns(taskId).filter((r) => r.kind === 'author');
    const undone = runs[runs.findLastIndex((r) => !r.undone) + 1];
    return undone && undoNote(undone.prompt);
  }

  function setGoal(taskId: string, goal: TaskGoal | null): void {
    const task = store.updateTask(taskId, { goal });
    if (task) broadcast({ type: 'task.updated', task });
  }

  const holdGoal = (taskId: string, reason: string) => {
    const goal = store.getTask(taskId)?.goal;
    if (goal?.state === 'active' || goal?.state === 'checking') {
      setGoal(taskId, { ...goal, state: 'held', reason });
    }
  };

  function afterRun(taskId: string, status: RunRecord['status'], runId: string): void {
    sendNextQueued(taskId, status, runId);
    if (closePromise || getTaskActiveRunIds(taskId).length > 0) return;
    if (store.getTask(taskId)?.goal?.state !== 'active') return;
    if (status === 'success') {
      void checkGoal(taskId).catch(() => {
        if (!closePromise) holdGoal(taskId, 'The goal could not be checked.');
      });
    }
    else holdGoal(taskId, status === 'cancelled' ? 'You stopped the bot.' : 'The last run failed.');
  }

  /** Asks a small model if the goal is reached, and sends the bot back to work when it is not. */
  async function checkGoal(taskId: string): Promise<void> {
    const task = store.getTask(taskId);
    const last = store.listRuns(taskId).findLast((r) => r.kind === 'author' && !r.undone);
    if (!task?.goal || !last) return;
    setGoal(taskId, { ...task.goal, state: 'checking' });
    const prompt = buildGoalPrompt(task.goal.text, store.runLog.read(last.id));
    // Without a small model the one of the task has to do.
    const judges: Array<{ provider: ProviderId; model: string }> = (await listSmallModels(task.provider)).slice(0, 2);
    if (judges.length === 0) judges.push({ provider: task.provider, model: task.model ?? '' });
    let verdict: ReturnType<typeof parseGoalReply>;
    for (const { provider, model } of judges) {
      verdict ??= parseGoalReply((await askModel(provider, model, prompt)) ?? '');
    }
    const usage = await getCliUsageCached().catch(() => []);

    if (closePromise) return;
    // The user may have written, stopped the goal or deleted the task meanwhile.
    const now = store.getTask(taskId);
    const goal = now?.goal;
    if (!goal || goal.state !== 'checking' || goal.text !== task.goal.text) return;
    if (getTaskActiveRunIds(taskId).length > 0) return setGoal(taskId, { ...goal, state: 'active' });
    if (!verdict) return holdGoal(taskId, 'No small model could check the goal.');
    const { met, blocked, reason } = verdict;
    if (met) return setGoal(taskId, { ...goal, state: 'met', reason });
    if (blocked) return setGoal(taskId, { ...goal, state: 'held', reason });
    if (goal.round >= goal.maxRounds) {
      return setGoal(taskId, { ...goal, state: 'held', reason: `Not reached after ${goal.round} rounds. ${reason}`.trim() });
    }
    const low = getLowQuota(usage, now.provider, now.model);
    if (low && low.id !== goal.quotaId) {
      const text = `${PROVIDER_LABELS[low.provider]} has only ${low.left}% of its limit left.`;
      return setGoal(taskId, { ...goal, state: 'held', reason: text, quotaId: low.id });
    }
    startGoalRound(taskId, { ...goal, reason });
  }

  function startGoalRound(taskId: string, goal: TaskGoal): void {
    const next: TaskGoal = { ...goal, state: 'active', round: goal.round + 1 };
    setGoal(taskId, next);
    try {
      startAuthorRun({
        taskId,
        prompt: nextRoundPrompt(goal),
        command: { name: 'goal', round: next.round, reason: goal.reason },
      });
    } catch (err) {
      holdGoal(taskId, err instanceof Error ? err.message : String(err));
    }
  }

  function changeGoal(taskId: string, action: 'resume' | 'remove'): void {
    const { goal } = requireTask(taskId);
    if (action === 'remove') return setGoal(taskId, null);
    if (goal?.state !== 'held') throw new RpcError('CONFLICT', 'This goal is not on hold.');
    const isAtLimit = goal.round >= goal.maxRounds;
    const resumed: TaskGoal = {
      ...goal,
      state: 'active',
      reason: undefined,
      maxRounds: isAtLimit ? goal.round + MAX_GOAL_ROUNDS : goal.maxRounds,
    };
    // A bot that works already is checked when it is done.
    if (getTaskActiveRunIds(taskId).length > 0) return setGoal(taskId, resumed);
    startGoalRound(taskId, resumed);
  }

  const team = new Crew(
    {
      teammates: crewOf,
      ask: startAskRun,
      busyRunId: (seat, bot) =>
        getTaskActiveRunIds(seat.taskId).find((id) => store.getRun(id)?.botId === bot.id),
      answer: async (runId, waitMs) => {
        await waitForRunExit(runId, waitMs);
        const run = store.getRun(runId);
        if (!run) throw new Error('The task was deleted.');
        if (run.status === 'running') return null;
        const text = getFinalText(store.runLog.read(runId));
        if (run.status === 'success') return text || 'Done, without a message.';
        throw new Error(
          `Your teammate ${run.status === 'cancelled' ? 'was stopped' : 'failed'} before it finished.${text ? ` Its last words: ${text}` : ''}`,
        );
      },
      canAskUser: (seat) => jobOfSeat(seat) !== undefined,
      askUser: (seat, text, answers) => {
        const place = jobOfSeat(seat);
        if (!place) throw new Error('The plan was deleted.');
        plans.askUser(place.orch.id, place.job.id, text, answers);
      },
    },
    options.crewWaitMs,
  );

  /** Undefined leaves the goal as it is. */
  function goalAfterMessage(
    goal: TaskGoal | undefined,
    command: RunCommand | undefined,
    prompt: string,
  ): TaskGoal | null | undefined {
    if (command?.name === 'goal') {
      // Later rounds have set theirs already.
      return command.round > 1
        ? undefined
        : { text: prompt, round: 1, maxRounds: MAX_GOAL_ROUNDS, state: 'active' };
    }
    if (goal?.state === 'met') return null;
    if (command?.name === 'plan' && goal && goal.state !== 'held') {
      return { ...goal, state: 'held', reason: 'You asked for a plan.' };
    }
    return goal?.state === 'checking' ? { ...goal, state: 'active' } : undefined;
  }

  /** The bot that the plan gave this task to. */
  function plannedBot(taskId: string): Bot | undefined {
    const orch = store.getOrchestrationByTaskId(taskId);
    const job = orch?.subtasks.find((s) => s.taskId === taskId);
    if (!orch || !job?.botId) return undefined;
    const guest = orch.guests.find((g) => g.id === job.botId);
    return guest ? guestAsBot(guest, job) : store.getBot(job.botId);
  }

  /** The artifacts of a task with the documents that came up since `before`. */
  async function findArtifacts(
    taskId: string,
    runId: string,
    before: ReadonlySet<string> | undefined,
  ): Promise<Artifact[] | undefined> {
    const task = store.getTask(taskId);
    if (!task || !before || !fs.existsSync(task.worktreePath)) return undefined;
    const now = await listDocuments(task.worktreePath).catch(() => new Set<string>());
    const known = task.artifacts ?? [];
    const made = [...now].filter((f) => !before.has(f) && !known.some((a) => a.path === f));
    if (made.length === 0) return undefined;
    const at = new Date().toISOString();
    return [...known, ...made.map((file) => ({ path: file, runId, at }))].slice(-MAX_ARTIFACTS);
  }

  /** True for a task that changed code in a project where nothing can test it. */
  async function lacksTests(task: Task): Promise<boolean> {
    const project = task.projectId ? store.getProject(task.projectId) : undefined;
    if (!project || project.checks?.test || !fs.existsSync(task.worktreePath)) return false;
    const { files } = await getWorktreeDiff(task.worktreePath);
    if (!files.some((f) => isTestableFile(f.path)) || files.some((f) => isTestFile(f.path))) return false;
    if ((await suggestChecks(task.worktreePath)).test) return false;
    return !(await findChecks(project)).test;
  }

  /** Where the files of a task can be. The work of a merged worktree lives on in the project. */
  function foldersOfTask(task: Task): string[] {
    const plan = store.getOrchestrationByTaskId(task.id);
    const result = plan?.resultTaskId ? store.getTask(plan.resultTaskId) : undefined;
    const project = task.projectId ? store.getProject(task.projectId) : undefined;
    return [task.worktreePath, result?.worktreePath, project?.path].filter(
      (dir): dir is string => Boolean(dir) && fs.existsSync(dir!),
    );
  }

  function startAuthorRun(
    params: Omit<RpcMethodMap['task.run']['params'], 'command'> & { command?: RunCommand },
    /** Set for messages of a plan. Its text is not the user's, so a bot name in it is not a call for that bot. */
    fromPlan?: { runId: string },
    /** The run that was stopped for this message. */
    interrupted?: RunRecord,
  ): RunRecord {
    const task = requireTask(params.taskId);
    if (getTaskActiveRunIds(task.id).length > 0) {
      throw new RpcError('CONFLICT', 'Task already has an active run.');
    }
    if (!fs.existsSync(task.worktreePath)) {
      throw new RpcError('WORKTREE_MISSING', `Working directory does not exist: ${task.worktreePath}`);
    }
    const { command } = params;
    if (command?.name === 'goal' && plannedJob(task.id)) {
      throw new RpcError('CONFLICT', 'A job of a plan cannot have a goal of its own.');
    }

    const allBots = store.listBots();
    let mentionedBots = fromPlan ? [] : extractBotMentions(params.prompt, allBots);
    // The bot that was called into the task goes on, not the one that lives there.
    if (interrupted && mentionedBots.length === 0) {
      mentionedBots = extractBotMentions(interrupted.prompt, allBots);
    }
    const taskBot =
      task.kind === 'bot' && task.botId ? store.getBot(task.botId) : plannedBot(task.id);
    const leadBot = mentionedBots.length > 0 ? mentionedBots[0] : taskBot;
    const isDelegatedBot = Boolean(
      mentionedBots.length > 0 && leadBot && leadBot.id !== taskBot?.id,
    );

    const provider: ProviderId =
      isDelegatedBot && leadBot ? leadBot.provider : (params.provider ?? task.provider);
    const model =
      isDelegatedBot && leadBot
        ? leadBot.model
        : params.model?.trim() || (provider === task.provider ? task.model : undefined);
    const effort =
      isDelegatedBot && leadBot
        ? leadBot.effort
        : (params.effort ?? (provider === task.provider ? task.effort : undefined));
    const chosenPermission =
      isDelegatedBot && leadBot ? leadBot.permissionMode : (params.permissionMode ?? task.permissionMode);
    const permissionMode = command?.name === 'plan' ? 'plan' : chosenPermission;
    const adapter = getAdapter(provider);
    const settings = store.getSettings();
    const runId = fromPlan?.runId ?? `run_${crypto.randomUUID()}`;
    const seat: CrewSeat | undefined = leadBot && {
      runId,
      rootRunId: runId,
      taskId: task.id,
      bot: leadBot,
      permissionMode,
      chain: [leadBot.id],
    };
    const crew = seat && canAskCrew(seat, provider);
    const asksUser = seat && canAskUser(seat, provider);
    const switchingProvider = !isDelegatedBot && provider !== task.provider;
    const resumeSessionId =
      !isDelegatedBot && !switchingProvider && adapter.supportsResume ? task.sessionId : undefined;

    const promptSections: string[] = [];

    if (isDelegatedBot && leadBot) {
      const instructions = store.readBotInstructions(leadBot).trim();
      const roleAttr = leadBot.role ? ` role="${leadBot.role.replace(/"/g, '&quot;')}"` : '';
      const nameAttr = leadBot.name.replace(/"/g, '&quot;');
      promptSections.push(
        `<bot-instructions name="${nameAttr}"${roleAttr}>\n${instructions || `Respond as ${leadBot.name}.`}\n</bot-instructions>`,
      );
      if (mentionedBots.length > 1) {
        const hint = crew ? 'The user wants these teammates involved. Use ask_teammate.\n' : '';
        const others = mentionedBots
          .slice(1)
          .map((b) => {
            const bi = store.readBotInstructions(b).trim();
            return `- ${b.name}${b.role ? ` (${b.role})` : ''}: ${bi || 'No extra instructions.'}`;
          })
          .join('\n');
        promptSections.push(`<mentioned-bots>\n${hint}${others}\n</mentioned-bots>`);
      }
    } else if (!resumeSessionId && leadBot) {
      const instructions = store.readBotInstructions(leadBot).trim();
      if (instructions) {
        promptSections.push(`<bot-instructions>\n${instructions}\n</bot-instructions>`);
      }
    }

    if (asksUser && !resumeSessionId) {
      promptSections.push(
        "The user is not watching this run. When a decision is really the user's, ask with the tool ask_user of kumpanya_crew instead of ending with an open question.",
      );
    }

    const project = task.projectId ? store.getProject(task.projectId) : undefined;
    if (project && project.growTests !== false && permissionMode !== 'plan' && !resumeSessionId) {
      promptSections.push(growTestsNote(project.checks?.test));
    }

    // After an undo that went back to the first message there is no session that remembers it.
    const undone = resumeSessionId && pendingUndoNote(task.id);
    if (undone) promptSections.push(undone);

    // A CLI knows only its own sessions, so one that joins later has to be told.
    if (!isDelegatedBot && (switchingProvider || (adapter.supportsResume && !resumeSessionId))) {
      const note = handoverNote(store.listRuns(task.id), (id) => store.runLog.read(id));
      if (note) promptSections.push(note);
    }

    const referenced = extractFileMentions(params.prompt, task.worktreePath);
    if (referenced.length > 0) {
      promptSections.push(
        `<referenced-files>\nThe user points to these files in the working directory:\n${referenced.map((f) => `- ${f}`).join('\n')}\n</referenced-files>`,
      );
    }

    if (interrupted) {
      const remembers = Boolean(resumeSessionId) && interrupted.sessionId === resumeSessionId;
      promptSections.push(interruptionNote(remembers ? undefined : interrupted.prompt));
    }

    if (command) promptSections.push(commandNote(command));

    const invokedSkills = extractSkillInvocations(params.prompt);
    if (invokedSkills.length > 0) {
      const projectPath =
        task.kind === 'workspace'
          ? task.worktreePath
          : task.projectId
            ? store.getProject(task.projectId)?.path ?? null
            : null;
      const availableSkills = discoverSkills({
        projectPath,
        kumpanyaHome: store.kumpanyaHome,
      });
      for (const invoked of invokedSkills) {
        const skill = availableSkills.find((s) => s.name.toLowerCase() === invoked);
        if (!skill) continue;
        const content = readSkillContent(skill.filePath);
        if (!content) continue;
        const nameAttr = skill.name.replace(/"/g, '&quot;');
        const pathAttr = skill.filePath.replace(/"/g, '&quot;');
        promptSections.push(`<skill name="${nameAttr}" path="${pathAttr}">\n${content}\n</skill>`);
      }
    }

    const attachmentsDir = store.getTaskAttachmentsDir(task.id);
    let attached: string[];
    try {
      attached = prepareAttachments(attachmentsDir, task.worktreePath, params.attachments ?? []);
    } catch (err) {
      throw new RpcError('ATTACHMENT_MISSING', err instanceof Error ? err.message : String(err));
    }
    const userPrompt = joinPromptAttachments(params.prompt, attached);

    const effectivePrompt =
      promptSections.length > 0 ? `${promptSections.join('\n\n')}\n\n${userPrompt}` : userPrompt;

    const mcpServers: McpServerRef[] = [];
    if (options.browser && settings.agentBrowser && permissionMode !== 'plan') {
      mcpServers.push({
        name: 'kumpanya_browser',
        url: `${options.browser.url}/${task.id}`,
        token: options.browser.token,
        tokenEnv: 'KUMPANYA_BROWSER_TOKEN',
      });
    }
    if (seat && (crew || asksUser)) mcpServers.push(team.open(seat, crewUrl));

    const spec = adapter.buildRunSpec({
      cwd: task.worktreePath,
      prompt: effectivePrompt,
      model,
      effort,
      sessionId: resumeSessionId,
      permissionMode,
      // Files from earlier messages stay readable for the whole conversation.
      extraDirs: fs.existsSync(attachmentsDir) ? [attachmentsDir] : [],
      mcpServers,
    });

    const resolved = resolveExecutable(spec.binName, settings.cliOverrides[provider]);
    if (!resolved) {
      team.leave(runId);
      throw new RpcError(
        'CLI_NOT_FOUND',
        `Executable for "${spec.binName}" not found. Check PATH or CLI overrides in settings.`,
      );
    }

    const run = store.createRun({
      id: runId,
      taskId: task.id,
      kind: 'author',
      provider,
      model: model ?? null,
      effort: effort ?? null,
      botId: leadBot?.id ?? null,
      command,
      prompt: userPrompt,
      status: 'running',
      sessionId: resumeSessionId,
    });

    if (task.archived) store.setTaskArchived(task.id, false);
    // A run that may edit files makes the last review out of date.
    const staleReview = permissionMode === 'plan' ? {} : { latestVerifyVerdict: null };
    const goal = goalAfterMessage(task.goal, command, params.prompt);
    const updatedTask = isDelegatedBot
      ? store.updateTask(task.id, { status: 'running', undo: null, goal, ...staleReview })
      : store.updateTask(task.id, {
          status: 'running',
          undo: null,
          goal,
          ...staleReview,
          permissionMode: chosenPermission,
          model: model ?? null,
          effort: effort ?? null,
          ...(switchingProvider ? { provider, sessionId: null } : {}),
        });
    broadcast({ type: 'run.updated', run });
    if (updatedTask) {
      broadcast({ type: 'task.updated', task: updatedTask });
    }

    registerActiveRun(task.id, run.id);

    // What is there already is not the bot's work. Read before the CLI can write anything.
    const documentsBefore =
      permissionMode === 'plan' ? undefined : listDocuments(task.worktreePath).catch(() => undefined);

    let seq = 0;
    let capturedSessionId: string | undefined = resumeSessionId;
    let costUsd: number | undefined;
    let durationMs: number | undefined;
    let sawFatalError = false;
    let emittedCompleted = false;
    let finalized = false;

    const parser = adapter.createParser({
      runId: run.id,
      taskId: task.id,
      provider,
      nextSeq: () => ++seq,
    });

    const emitEvent = (event: AgentEvent) => {
      try {
        store.runLog.append(run.id, event);
      } catch {
        // Ignore log append error if task/run was deleted during shutdown.
      }
      broadcast({ type: 'agent.event', event });

      if (event.type === 'session.started') {
        capturedSessionId = event.sessionId;
        const r = store.updateRun(run.id, { sessionId: event.sessionId });
        if (r) broadcast({ type: 'run.updated', run: r });
        if (!isDelegatedBot) {
          const t = store.updateTask(task.id, { sessionId: event.sessionId });
          if (t) broadcast({ type: 'task.updated', task: t });
        }
      } else if (event.type === 'usage.reported') {
        if (event.costUsd !== undefined) costUsd = event.costUsd;
        if (event.durationMs !== undefined) durationMs = event.durationMs;
      } else if (event.type === 'error' && event.severity === 'fatal') {
        sawFatalError = true;
      } else if (event.type === 'run.completed') {
        emittedCompleted = true;
        if (event.sessionId) {
          capturedSessionId = event.sessionId;
        }
      }
    };

    const finalize = async (
      exitCode: number | null,
      signal: NodeJS.Signals | null,
      spawnError?: Error,
    ) => {
      if (finalized) return;
      finalized = true;

      const wasCancelled = cancelledRunIds.has(run.id);
      await stopAskedRuns(run.id);

      for (const evt of parser.flush()) {
        emitEvent(evt);
      }

      if (spawnError) {
        sawFatalError = true;
        emitEvent({
          seq: ++seq,
          ts: new Date().toISOString(),
          runId: run.id,
          taskId: task.id,
          provider,
          type: 'error',
          severity: 'fatal',
          message: spawnError.message,
        });
      }

      const finalStatus: RunRecord['status'] = wasCancelled
        ? 'cancelled'
        : !spawnError && exitCode === 0 && !sawFatalError
          ? 'success'
          : 'error';

      if (!emittedCompleted) {
        emitEvent({
          seq: ++seq,
          ts: new Date().toISOString(),
          runId: run.id,
          taskId: task.id,
          provider,
          type: 'run.completed',
          status: finalStatus === 'success' ? 'success' : finalStatus === 'cancelled' ? 'cancelled' : 'error',
          exitCode,
          ...(signal ? { signal } : {}),
          ...(capturedSessionId ? { sessionId: capturedSessionId } : {}),
        });
      }

      const before = store.getRun(run.id)?.before;
      const after =
        before && (await saveFiles(task.worktreePath, before).catch(() => undefined));

      const artifacts = await findArtifacts(task.id, run.id, await documentsBefore);

      const completedAt = new Date().toISOString();
      const updatedRun = store.updateRun(run.id, {
        after,
        status: finalStatus,
        exitCode,
        sessionId: capturedSessionId ?? null,
        costUsd: costUsd ?? null,
        durationMs: durationMs ?? null,
        completedAt,
      });
      if (updatedRun) {
        broadcast({ type: 'run.updated', run: updatedRun });
      }

      const currentTask = store.getTask(task.id);
      if (currentTask) {
        let diffAdded = currentTask.diffAdded;
        let diffRemoved = currentTask.diffRemoved;
        let changedFilesCount = currentTask.changedFilesCount;
        const hasFolder = currentTask.useWorktree || currentTask.kind === 'workspace';
        if (currentTask.projectId && hasFolder && fs.existsSync(currentTask.worktreePath)) {
          try {
            const diff = await getWorktreeDiff(currentTask.worktreePath);
            ({ diffAdded, diffRemoved, changedFilesCount } = await countChanges(currentTask, diff));
          } catch {
            // Keep prior diff stats if diff computation fails.
          }
        }

        const nextTaskStatus: TaskStatus = finalStatus === 'error' ? 'error' : 'waiting';
        const finalTask = store.updateTask(task.id, {
          status: nextTaskStatus,
          ...(capturedSessionId && !isDelegatedBot ? { sessionId: capturedSessionId } : {}),
          diffAdded,
          diffRemoved,
          changedFilesCount,
          artifacts,
        });
        if (finalTask) {
          broadcast({ type: 'task.updated', task: finalTask });
        }
      }

      unregisterActiveRun(task.id, run.id);
      plans.jobEnded(task.id, finalStatus);
      afterRun(task.id, finalStatus, run.id);
    };

    const start = () => {
      try {
        processManager.start({
          runId: run.id,
          command: resolved.command,
          args: [...resolved.prefixArgs, ...spec.args],
          cwd: task.worktreePath,
          stdinPrompt: spec.stdinPrompt,
          env: spec.env,
          onStdoutLine: (line) => {
            for (const evt of parser.pushLine(line)) {
              emitEvent(evt);
            }
          },
          onStderrLine: (line) => {
            emitEvent({
              seq: ++seq,
              ts: new Date().toISOString(),
              runId: run.id,
              taskId: task.id,
              provider,
              type: 'stderr.line',
              line,
            });
          },
          onClose: (code, signal) => {
            void finalize(code, signal);
          },
          onError: (err) => {
            void finalize(null, null, err);
          },
        });
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        void finalize(null, null, error);
        return error;
      }
      return undefined;
    };

    // Jobs of a plan put their work into the result, so theirs cannot be taken back alone.
    if (task.projectId && permissionMode !== 'plan' && !fromPlan && !plannedJob(task.id)) {
      startingRuns.add(run.id);
      void saveFiles(task.worktreePath)
        .then((before) => store.updateRun(run.id, { before }))
        // Without a snapshot the run just cannot be taken back.
        .catch(() => undefined)
        .then((saved) => {
          startingRuns.delete(run.id);
          if (closePromise) return;
          if (saved) broadcast({ type: 'run.updated', run: saved });
          if (cancelledRunIds.has(run.id)) void finalize(null, null);
          else start();
        });
    } else {
      const error = start();
      if (error) throw new RpcError('SPAWN_FAILED', error.message);
    }

    if (task.kind === 'chat' && task.title === NEW_CHAT_TITLE) {
      const firstTitle = titleFromMessage(params.prompt);
      if (firstTitle) {
        setTaskTitle(task.id, firstTitle);
        if (settings.autoTitles) {
          void writeChatTitle(task.id, provider, model, params.prompt, firstTitle).catch(() => {});
        }
      }
    }

    return run;
  }

  async function runVerification(
    params: RpcMethodMap['task.verify']['params'],
    /** What was asked for, when the messages in the task do not say it. */
    instructions?: string,
    earlierFindings?: string,
  ): Promise<ReviewResult> {
    const task = requireTask(params.taskId);
    if (getTaskActiveRunIds(task.id).length > 0) {
      throw new RpcError('CONFLICT', 'Task already has an active run.');
    }
    if (!fs.existsSync(task.worktreePath)) {
      throw new RpcError('WORKTREE_MISSING', `Working directory does not exist: ${task.worktreePath}`);
    }

    const verifierProvider = params.verifierProvider;
    const adapter = getAdapter(verifierProvider);
    if (!adapter.supportsVerify) {
      throw new RpcError(
        'VERIFY_UNSUPPORTED',
        `Provider "${verifierProvider}" does not support read-only verification.`,
      );
    }

    const preDiff = await getWorktreeDiff(task.worktreePath);
    const authorRuns = store.listRuns(task.id).filter((r) => r.kind === 'author');
    const originalPrompt =
      instructions ?? planOfResult(task.id)?.goal ?? authorRuns[authorRuns.length - 1]?.prompt ?? task.title;
    const project = task.projectId ? store.getProject(task.projectId) : undefined;
    const growsTests =
      project !== undefined &&
      project.growTests !== false &&
      Boolean(project.checks?.test || (await suggestChecks(task.worktreePath)).test);
    const verifyPrompt = buildVerifyPrompt({
      taskTitle: task.title,
      originalPrompt,
      diff: preDiff,
      includeTests: params.includeTests,
      testFiles: growsTests ? preDiff.files.map((f) => f.path).filter(isTestFile) : undefined,
      earlierFindings,
    });

    const spec = adapter.buildVerifySpec({
      cwd: task.worktreePath,
      prompt: verifyPrompt,
      model: params.verifierModel,
      schemaJson: VERIFICATION_JSON_SCHEMA,
    });

    const settings = store.getSettings();
    const resolved = resolveExecutable(spec.binName, settings.cliOverrides[verifierProvider]);
    if (!resolved) {
      throw new RpcError(
        'CLI_NOT_FOUND',
        `Executable for "${spec.binName}" not found. Check PATH or CLI overrides in settings.`,
      );
    }

    const run = store.createRun({
      taskId: task.id,
      kind: 'verify',
      provider: verifierProvider,
      prompt: verifyPrompt,
      status: 'running',
    });

    const runningTask = store.updateTask(task.id, { status: 'running' });
    broadcast({ type: 'run.updated', run });
    if (runningTask) {
      broadcast({ type: 'task.updated', task: runningTask });
    }

    registerActiveRun(task.id, run.id);

    let seq = 0;
    let costUsd: number | undefined;
    let durationMs: number | undefined;
    let sawFatalError = false;
    let emittedCompleted = false;
    let finalTextFromCompleted: string | undefined;
    const completedTexts: string[] = [];
    const deltaByMessage = new Map<string, string>();

    const parser = adapter.createParser({
      runId: run.id,
      taskId: task.id,
      provider: verifierProvider,
      nextSeq: () => ++seq,
    });

    const emitEvent = (event: AgentEvent) => {
      try {
        store.runLog.append(run.id, event);
      } catch {
        // Ignore log append error if task/run was deleted during shutdown.
      }
      broadcast({ type: 'agent.event', event });

      if (event.type === 'text.delta' && !event.parentCallId) {
        const prev = deltaByMessage.get(event.messageId) ?? '';
        deltaByMessage.set(event.messageId, prev + event.delta);
      } else if (event.type === 'text.completed' && !event.parentCallId) {
        if (event.text.trim()) {
          completedTexts.push(event.text);
        }
      } else if (event.type === 'usage.reported') {
        if (event.costUsd !== undefined) costUsd = event.costUsd;
        if (event.durationMs !== undefined) durationMs = event.durationMs;
      } else if (event.type === 'error' && event.severity === 'fatal') {
        sawFatalError = true;
      } else if (event.type === 'run.completed') {
        emittedCompleted = true;
        if (event.finalText?.trim()) {
          finalTextFromCompleted = event.finalText;
        }
      }
    };

    return new Promise<ReviewResult>((resolve, reject) => {
      let finalized = false;

      const finalize = async (
        exitCode: number | null,
        signal: NodeJS.Signals | null,
        spawnError?: Error,
      ) => {
        if (finalized) return;
        finalized = true;

        const wasCancelled = cancelledRunIds.has(run.id);

        for (const evt of parser.flush()) {
          emitEvent(evt);
        }

        if (spawnError) {
          sawFatalError = true;
          emitEvent({
            seq: ++seq,
            ts: new Date().toISOString(),
            runId: run.id,
            taskId: task.id,
            provider: verifierProvider,
            type: 'error',
            severity: 'fatal',
            message: spawnError.message,
          });
        }

        const finalStatus: RunRecord['status'] = wasCancelled
          ? 'cancelled'
          : !spawnError && exitCode === 0 && !sawFatalError
            ? 'success'
            : 'error';

        if (!emittedCompleted) {
          emitEvent({
            seq: ++seq,
            ts: new Date().toISOString(),
            runId: run.id,
            taskId: task.id,
            provider: verifierProvider,
            type: 'run.completed',
            status:
              finalStatus === 'success'
                ? 'success'
                : finalStatus === 'cancelled'
                  ? 'cancelled'
                  : 'error',
            exitCode,
            ...(signal ? { signal } : {}),
          });
        }

        const completedAt = new Date().toISOString();
        const updatedRun =
          store.updateRun(run.id, {
            status: finalStatus,
            exitCode,
            costUsd: costUsd ?? null,
            durationMs: durationMs ?? null,
            completedAt,
          }) ?? run;
        broadcast({ type: 'run.updated', run: updatedRun });

        let postDiff = preDiff;
        let mutatedWorktree = false;
        const currentTask = store.getTask(task.id);
        if (currentTask && fs.existsSync(currentTask.worktreePath)) {
          try {
            postDiff = await getWorktreeDiff(currentTask.worktreePath);
            mutatedWorktree = postDiff.fingerprint !== preDiff.fingerprint;
          } catch {
            mutatedWorktree = false;
          }
        }

        let verification: VerificationRecord | undefined;
        let isUnreadable = false;
        if (currentTask && finalStatus === 'success') {
          const rawText =
            finalTextFromCompleted ??
            (completedTexts.length > 0
              ? completedTexts.join('\n')
              : Array.from(deltaByMessage.values()).join('\n'));
          const parsed = parseVerifyOutput(rawText);
          isUnreadable = Boolean(parsed.isUnreadable);

          verification = store.createVerification({
            taskId: currentTask.id,
            runId: updatedRun.id,
            authorProvider: currentTask.provider,
            verifierProvider,
            verdict: parsed.verdict,
            summary: parsed.summary,
            issues: parsed.issues,
            mutatedWorktree,
          });
          broadcast({ type: 'verify.completed', verification });

          const finalTask = store.updateTask(currentTask.id, {
            status: verdictToTaskStatus(parsed.verdict),
            latestVerifyVerdict: parsed.verdict,
            ...(await countChanges(currentTask, postDiff)),
          });
          if (finalTask) {
            broadcast({ type: 'task.updated', task: finalTask });
          }
        } else if (currentTask) {
          const finalTask = store.updateTask(currentTask.id, {
            status: finalStatus === 'cancelled' ? 'waiting' : 'error',
            ...(await countChanges(currentTask, postDiff)),
          });
          if (finalTask) {
            broadcast({ type: 'task.updated', task: finalTask });
          }
        }

        unregisterActiveRun(task.id, run.id);
        afterRun(task.id, finalStatus, run.id);
        resolve({ run: updatedRun, ...(verification ? { verification, isUnreadable } : {}) });
      };

      try {
        processManager.start({
          runId: run.id,
          command: resolved.command,
          args: [...resolved.prefixArgs, ...spec.args],
          cwd: task.worktreePath,
          stdinPrompt: spec.stdinPrompt,
          env: spec.env,
          onStdoutLine: (line) => {
            for (const evt of parser.pushLine(line)) {
              emitEvent(evt);
            }
          },
          onStderrLine: (line) => {
            emitEvent({
              seq: ++seq,
              ts: new Date().toISOString(),
              runId: run.id,
              taskId: task.id,
              provider: verifierProvider,
              type: 'stderr.line',
              line,
            });
          },
          onClose: (code, signal) => {
            void finalize(code, signal);
          },
          onError: (err) => {
            void finalize(null, null, err);
          },
        });
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        void finalize(null, null, error).then(() => {
          reject(new RpcError('SPAWN_FAILED', error.message));
        });
      }
    });
  }

  async function runCommitReview(
    params: RpcMethodMap['project.reviewCommit']['params'],
  ): Promise<RpcMethodMap['project.reviewCommit']['result']> {
    const project = requireProject(params.projectId);
    const verifierProvider = params.verifierProvider;
    const adapter = getAdapter(verifierProvider);
    if (!adapter.supportsVerify) {
      throw new RpcError(
        'VERIFY_UNSUPPORTED',
        `Provider "${verifierProvider}" does not support read-only verification.`,
      );
    }

    const commits = await listCommits(project.path, 200);
    const matched = commits.find(
      (c) =>
        c.hash.toLowerCase() === params.commitHash.toLowerCase() ||
        c.hash.toLowerCase().startsWith(params.commitHash.toLowerCase()),
    );
    const diff = await getCommitDiff(project.path, params.commitHash);
    const preWorktreeDiff = await getWorktreeDiff(project.path);

    const commitHash = matched?.hash ?? params.commitHash;
    const commitSubject = matched?.subject ?? `Commit ${params.commitHash.slice(0, 8)}`;
    const commitAuthor = matched?.author ?? 'Unknown';

    const verifyPrompt = buildVerifyPrompt({
      taskTitle: commitSubject,
      originalPrompt: `Review commit ${commitHash}`,
      diff,
      includeTests: false,
      commitContext: { hash: commitHash, subject: commitSubject, author: commitAuthor },
    });

    const spec = adapter.buildVerifySpec({
      cwd: project.path,
      prompt: verifyPrompt,
      model: params.verifierModel,
      schemaJson: VERIFICATION_JSON_SCHEMA,
    });

    const settings = store.getSettings();
    const resolved = resolveExecutable(spec.binName, settings.cliOverrides[verifierProvider]);
    if (!resolved) {
      throw new RpcError(
        'CLI_NOT_FOUND',
        `Executable for "${spec.binName}" not found. Check PATH or CLI overrides in settings.`,
      );
    }

    const run = store.createRun({
      taskId: null,
      kind: 'verify',
      provider: verifierProvider,
      prompt: verifyPrompt,
      status: 'running',
    });
    broadcast({ type: 'run.updated', run });

    let seq = 0;
    let costUsd: number | undefined;
    let durationMs: number | undefined;
    let sawFatalError = false;
    let emittedCompleted = false;
    let finalTextFromCompleted: string | undefined;
    const completedTexts: string[] = [];
    const deltaByMessage = new Map<string, string>();

    const parser = adapter.createParser({
      runId: run.id,
      taskId: project.id,
      provider: verifierProvider,
      nextSeq: () => ++seq,
    });

    const emitEvent = (event: AgentEvent) => {
      try {
        store.runLog.append(run.id, event);
      } catch {
        // Ignore append failures during shutdown.
      }
      broadcast({ type: 'agent.event', event });

      if (event.type === 'text.delta' && !event.parentCallId) {
        const prev = deltaByMessage.get(event.messageId) ?? '';
        deltaByMessage.set(event.messageId, prev + event.delta);
      } else if (event.type === 'text.completed' && !event.parentCallId) {
        if (event.text.trim()) completedTexts.push(event.text);
      } else if (event.type === 'usage.reported') {
        if (event.costUsd !== undefined) costUsd = event.costUsd;
        if (event.durationMs !== undefined) durationMs = event.durationMs;
      } else if (event.type === 'error' && event.severity === 'fatal') {
        sawFatalError = true;
      } else if (event.type === 'run.completed') {
        emittedCompleted = true;
        if (event.finalText?.trim()) finalTextFromCompleted = event.finalText;
      }
    };

    return new Promise<RpcMethodMap['project.reviewCommit']['result']>((resolve, reject) => {
      let finalized = false;

      const finalize = async (
        exitCode: number | null,
        signal: NodeJS.Signals | null,
        spawnError?: Error,
      ) => {
        if (finalized) return;
        finalized = true;

        for (const evt of parser.flush()) emitEvent(evt);
        if (spawnError) {
          sawFatalError = true;
          emitEvent({
            seq: ++seq,
            ts: new Date().toISOString(),
            runId: run.id,
            taskId: project.id,
            provider: verifierProvider,
            type: 'error',
            severity: 'fatal',
            message: spawnError.message,
          });
        }

        const finalStatus: RunRecord['status'] =
          !spawnError && exitCode === 0 && !sawFatalError ? 'success' : 'error';

        if (!emittedCompleted) {
          emitEvent({
            seq: ++seq,
            ts: new Date().toISOString(),
            runId: run.id,
            taskId: project.id,
            provider: verifierProvider,
            type: 'run.completed',
            status: finalStatus === 'success' ? 'success' : 'error',
            exitCode,
            ...(signal ? { signal } : {}),
          });
        }

        const updatedRun =
          store.updateRun(run.id, {
            status: finalStatus,
            exitCode,
            costUsd: costUsd ?? null,
            durationMs: durationMs ?? null,
            completedAt: new Date().toISOString(),
          }) ?? run;
        broadcast({ type: 'run.updated', run: updatedRun });

        let mutatedWorktree = false;
        try {
          const postDiff = await getWorktreeDiff(project.path);
          mutatedWorktree = postDiff.fingerprint !== preWorktreeDiff.fingerprint;
        } catch {
          mutatedWorktree = false;
        }

        const rawText =
          finalTextFromCompleted ??
          (completedTexts.length > 0
            ? completedTexts.join('\n')
            : Array.from(deltaByMessage.values()).join('\n'));
        const parsed =
          finalStatus === 'success'
            ? parseVerifyOutput(rawText)
            : {
                verdict: 'fail' as const,
                summary: `Reviewer exited with status ${finalStatus}${exitCode !== null ? ` (code ${exitCode})` : ''}.`,
                issues: [],
              };

        const verification = store.createVerification({
          taskId: null,
          projectId: project.id,
          commitHash,
          commitSubject,
          runId: updatedRun.id,
          authorProvider: verifierProvider,
          verifierProvider,
          verdict: parsed.verdict,
          summary: parsed.summary,
          issues: parsed.issues,
          mutatedWorktree,
        });
        broadcast({ type: 'verify.completed', verification });

        resolve({ run: updatedRun, verification, diff });
      };

      try {
        processManager.start({
          runId: run.id,
          command: resolved.command,
          args: [...resolved.prefixArgs, ...spec.args],
          cwd: project.path,
          stdinPrompt: spec.stdinPrompt,
          env: spec.env,
          onStdoutLine: (line) => {
            for (const evt of parser.pushLine(line)) emitEvent(evt);
          },
          onStderrLine: (line) => {
            emitEvent({
              seq: ++seq,
              ts: new Date().toISOString(),
              runId: run.id,
              taskId: project.id,
              provider: verifierProvider,
              type: 'stderr.line',
              line,
            });
          },
          onClose: (code, signal) => {
            void finalize(code, signal);
          },
          onError: (err) => {
            void finalize(null, null, err);
          },
        });
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        void finalize(null, null, error).then(() => {
          reject(new RpcError('SPAWN_FAILED', error.message));
        });
      }
    });
  }

  async function startOrchestrationPlan(
    params: RpcMethodMap['orchestration.plan']['params'],
  ): Promise<Orchestration> {
    requireProject(params.projectId);
    if (params.fromTaskId) requireTask(params.fromTaskId);
    const title = params.goal.split(/\r?\n/)[0]?.trim().slice(0, 64) || 'Orchestrated task';
    const id = `orc_${crypto.randomUUID()}`;
    let attached: string[] = [];
    try {
      const { path: cwd } = requireProject(params.projectId);
      attached = prepareAttachments(store.getTaskAttachmentsDir(id), cwd, params.attachments ?? []);
    } catch (err) {
      throw new RpcError('INVALID_PARAMS', err instanceof Error ? err.message : String(err));
    }
    requirePlanner(params.plannerProvider);
    return runPlanner(params.projectId, () => store.createOrchestration({
      id,
      projectId: params.projectId,
      title,
      goal: joinPromptAttachments(params.goal, attached),
      plannerProvider: params.plannerProvider,
      plannerModel: params.plannerModel?.trim() || null,
      status: 'planning',
      fromTaskId: params.fromTaskId,
    }));
  }

  function requirePlanner(provider: ProviderId) {
    const adapter = getAdapter(provider);
    const resolved = resolveExecutable(
      adapter.buildVerifySpec({ cwd: '.', prompt: '' }).binName,
      store.getSettings().cliOverrides[provider],
    );
    if (!resolved) {
      throw new RpcError(
        'CLI_NOT_FOUND',
        `Executable for "${provider}" not found. Check PATH or CLI overrides in settings.`,
      );
    }
    return { adapter, resolved };
  }

  /** Makes a plan again that has not started, for what the user wants changed. */
  async function revisePlan(
    orchestrationId: string,
    text?: string,
    kind?: 'tests',
  ): Promise<Orchestration> {
    const readOpen = () => {
      const orch = store.getOrchestration(orchestrationId);
      if (!orch) throw new RpcError('NOT_FOUND', `Orchestration not found: ${orchestrationId}`);
      const isOpen = ['awaiting_approval', 'failed', 'cancelled'].includes(orch.status);
      if (!isOpen || orch.resultTaskId || launchingOrchestrations.has(orch.id)) {
        throw new RpcError('CONFLICT', 'This plan has already started. Write to its bots instead.');
      }
      return orch;
    };
    const { projectId, plannerProvider } = readOpen();
    requirePlanner(plannerProvider);
    return runPlanner(projectId, () => {
      const orch = readOpen();
      const request = text && { id: `req_${crypto.randomUUID()}`, at: new Date().toISOString(), text, ...(kind ? { kind } : {}) };
      return store.updateOrchestration(orch.id, {
        status: 'planning',
        requests: request ? [...orch.requests, request] : orch.requests,
      })!;
    });
  }

  /** `begin` gives the plan its status. It comes last, so that a plan is never left half started. */
  async function runPlanner(projectId: string, begin: () => Orchestration): Promise<Orchestration> {
    const project = requireProject(projectId);
    // Ready by the time the first job wants to start.
    usageForPlans();
    const repoFiles = await listTrackedFiles(project.path, 200);
    const testCommand =
      project.growTests === false
        ? undefined
        : project.checks?.test || (await suggestChecks(project.path, project.run)).test;
    const detected = await detectClisCached(false);
    const installedClis = detected.filter((c) => c.installed);
    const orch = begin();
    const { plannerProvider, plannerModel } = orch;
    const adapter = getAdapter(plannerProvider);
    const { resolved } = requirePlanner(plannerProvider);
    const run = store.createRun({
      taskId: null,
      kind: 'verify',
      provider: plannerProvider,
      model: plannerModel ?? null,
      prompt: orch.requests.at(-1)?.text ?? orch.goal,
      status: 'running',
    });
    const orchestration = store.updateOrchestration(orch.id, { plannerRunId: run.id })!;
    broadcast({ type: 'run.updated', run });
    broadcast({ type: 'orchestration.updated', orchestration });

    const planPrompt = buildOrchestrationPlanPrompt({
      projectName: project.name,
      baseBranch: project.baseBranch,
      goal: orch.goal,
      repoFiles,
      crew: store.listBots(),
      clis: installedClis,
      conversation: orch.fromTaskId
        ? handoverNote(store.listRuns(orch.fromTaskId), (id) => store.runLog.read(id),
            'The user talked about this with an assistant. Changes it made there are not in the folders of your workers unless they were committed.')
        : undefined,
      current: orch,
      // One that could not be done stays out, or it would fail every later try too.
      requests: orch.requests.filter((r) => !r.error),
      testCommand,
    });

    const spec = adapter.buildVerifySpec({
      cwd: project.path,
      prompt: planPrompt,
      model: plannerModel,
      schemaJson: ORCHESTRATION_PLAN_JSON_SCHEMA,
    });

    let seq = 0;
    let sawFatalError = false;
    let finalTextFromCompleted: string | undefined;
    const completedTexts: string[] = [];
    const deltaByMessage = new Map<string, string>();
    let finalized = false;

    const parser = adapter.createParser({
      runId: run.id,
      taskId: orchestration.id,
      provider: plannerProvider,
      nextSeq: () => ++seq,
    });

    const emitEvent = (event: AgentEvent) => {
      try {
        store.runLog.append(run.id, event);
      } catch {
        // Ignore append errors during shutdown.
      }
      broadcast({ type: 'agent.event', event });

      if (event.type === 'text.delta' && !event.parentCallId) {
        deltaByMessage.set(event.messageId, (deltaByMessage.get(event.messageId) ?? '') + event.delta);
      } else if (event.type === 'text.completed' && !event.parentCallId && event.text.trim()) {
        completedTexts.push(event.text);
      } else if (event.type === 'error' && event.severity === 'fatal') {
        sawFatalError = true;
      } else if (event.type === 'run.completed' && event.finalText?.trim()) {
        finalTextFromCompleted = event.finalText;
      }
    };

    const keepOldPlan = (error: string) => {
      const next = store.updateOrchestration(orch.id, {
        status: 'awaiting_approval',
        requests: orch.requests.map((r, i) => (i === orch.requests.length - 1 ? { ...r, error } : r)),
      });
      if (next) broadcast({ type: 'orchestration.updated', orchestration: next });
    };

    const finalize = (exitCode: number | null, spawnError?: Error) => {
      if (finalized) return;
      finalized = true;

      for (const evt of parser.flush()) emitEvent(evt);
      if (spawnError) {
        sawFatalError = true;
        emitEvent({
          seq: ++seq,
          ts: new Date().toISOString(),
          runId: run.id,
          taskId: orchestration.id,
          provider: plannerProvider,
          type: 'error',
          severity: 'fatal',
          message: spawnError.message,
        });
      }

      const wasCancelled = cancelledRunIds.has(run.id);
      cancelledRunIds.delete(run.id);

      const finalRunStatus: RunRecord['status'] = wasCancelled
        ? 'cancelled'
        : !spawnError && exitCode === 0 && !sawFatalError
          ? 'success'
          : 'error';

      const updatedRun = store.updateRun(run.id, {
        status: finalRunStatus,
        exitCode,
        completedAt: new Date().toISOString(),
      });
      if (updatedRun) broadcast({ type: 'run.updated', run: updatedRun });

      const currentOrch = store.getOrchestration(orchestration.id);
      if (!currentOrch) return;

      if (finalRunStatus === 'success') {
        const rawText =
          finalTextFromCompleted ??
          (completedTexts.length > 0
            ? completedTexts.join('\n')
            : Array.from(deltaByMessage.values()).join('\n'));
        const parsed = parseOrchestrationPlan(rawText, orch.goal);
        if (!parsed.structured && orch.subtasks.length > 0) {
          keepOldPlan('The planner gave an answer that could not be read.');
          return;
        }
        const { subtasks, guests } = assignWorkers(
          parsed,
          store.listBots(),
          installedClis,
          { provider: plannerProvider, model: plannerModel },
          orch.guests,
        );
        const next = store.updateOrchestration(orchestration.id, {
          status: 'awaiting_approval',
          planSummary: parsed.summary,
          assumptions: parsed.assumptions,
          subtasks,
          guests,
        });
        if (next) broadcast({ type: 'orchestration.updated', orchestration: next });
        // An answer that could not be read is for the user to look at first.
        const { planApproval } = store.getSettings();
        // Who asked for a change wants to see what became of it.
        const isSmall = next && orch.requests.length === 0 && !getApprovalReasons(next).isBig;
        const mayStart = planApproval === 'never' || (planApproval === 'big' && isSmall);
        if (next && parsed.structured && mayStart) {
          // A plan that cannot start stays open with its button.
          void (async () => {
            // The app runs a test command by itself only after the user has seen it once.
            const project = requireProject(projectId);
            const isUnseen = !project.checks && (await findChecks(project)).test !== '';
            if (planApproval === 'never' || !isUnseen) await executeOrchestration(next.id);
          })().catch(() => {});
        }
      } else if (orch.subtasks.length > 0) {
        keepOldPlan(
          spawnError?.message ??
            (wasCancelled ? 'You stopped the planner.' : `The planner exited with code ${exitCode ?? 'unknown'}.`),
        );
      } else {
        const next = store.updateOrchestration(orchestration.id, {
          status: finalRunStatus === 'cancelled' ? 'cancelled' : 'failed',
          planSummary:
            spawnError?.message ??
            (finalRunStatus === 'cancelled'
              ? 'Planning was cancelled.'
              : `Planner exited with code ${exitCode ?? 'unknown'}.`),
        });
        if (next) broadcast({ type: 'orchestration.updated', orchestration: next });
      }
    };

    processManager.start({
      runId: run.id,
      command: resolved.command,
      args: [...resolved.prefixArgs, ...spec.args],
      cwd: project.path,
      stdinPrompt: spec.stdinPrompt,
      env: spec.env,
      onStdoutLine: (line) => {
        for (const evt of parser.pushLine(line)) emitEvent(evt);
      },
      onStderrLine: (line) => {
        emitEvent({
          seq: ++seq,
          ts: new Date().toISOString(),
          runId: run.id,
          taskId: orchestration.id,
          provider: plannerProvider,
          type: 'stderr.line',
          line,
        });
      },
      onClose: (code) => {
        finalize(code);
      },
      onError: (err) => {
        finalize(null, err);
      },
    });

    return orchestration;
  }

  async function executeOrchestration(orchestrationId: string): Promise<Orchestration> {
    const orch = store.getOrchestration(orchestrationId);
    if (!orch) {
      throw new RpcError('NOT_FOUND', `Orchestration not found: ${orchestrationId}`);
    }
    if (orch.status !== 'awaiting_approval' && !(orch.resultTaskId && orch.status !== 'running')) {
      throw new RpcError('CONFLICT', `Cannot execute orchestration in state "${orch.status}".`);
    }
    if (orch.subtasks.length === 0) {
      throw new RpcError('INVALID_PARAMS', 'Orchestration has no subtasks to execute.');
    }

    if (launchingOrchestrations.has(orch.id)) {
      throw new RpcError('CONFLICT', 'Orchestration is already being launched.');
    }
    requireProject(orch.projectId);
    launchingOrchestrations.add(orch.id);
    try {
      if (orch.status === 'awaiting_approval') await plans.start(orch);
      else plans.resume(orch);
    } catch (err) {
      throw new RpcError('CONFLICT', err instanceof Error ? err.message : String(err));
    } finally {
      launchingOrchestrations.delete(orch.id);
    }
    return store.getOrchestration(orch.id)!;
  }

  const plans = new PlanRunner({
    store,
    startRun: (job, taskId, prompt, runId) => {
      const isFirst = store.listRuns(taskId).length === 0;
      const goal = isFirst ? store.getOrchestrationByTaskId(taskId)?.goal : undefined;
      startAuthorRun(
        {
          taskId,
          prompt,
          attachments: splitPromptAttachments(goal ?? '').files.filter((f) => fs.existsSync(f)),
          provider: job.provider,
          model: job.model,
          effort: job.effort,
          permissionMode: job.permissionMode,
        },
        { runId },
      );
    },
    isBusy: (taskId) => getTaskActiveRunIds(taskId).length > 0,
    stopRun: (taskId) => void cancelTaskRuns(taskId),
    review: async (job, taskId, instructions) => {
      const clis = await detectClisCached(false);
      const usable = PROVIDER_ORDER.filter((id) =>
        clis.some((cli) => cli.id === id && cli.installed && cli.supportsVerify),
      );
      // Another model sees more than the one that wrote it.
      const others = usable.filter((id) => id !== job.provider);
      const verifierProvider =
        others.find((id) => !getLowQuota(cachedUsage ?? [], id, undefined)) ?? others[0] ?? usable[0];
      if (!verifierProvider) return null;
      const result = await runVerification(
        { taskId, verifierProvider },
        instructions,
        job.checks?.findings,
      );
      return result.isUnreadable ? null : (result.verification ?? null);
    },
    usage: usageForPlans,
    isClosing: () => closePromise !== null,
    planChanged: (orchestration) => broadcast({ type: 'orchestration.updated', orchestration }),
    taskChanged: (task) => broadcast({ type: 'task.updated', task }),
    projectChanged: (project) => broadcast({ type: 'project.updated', project }),
    refreshDiff: refreshTaskDiffStats,
  });

  const planOfResult = (taskId: string) =>
    store.listOrchestrations().find((o) => o.resultTaskId === taskId);

  /** Only the combined result of a plan may leave it, and only once nothing changes it. */
  function assertCanLeavePlan(taskId: string): void {
    if (store.getOrchestrationByTaskId(taskId)?.resultTaskId) {
      throw new RpcError('CONFLICT', 'This job is part of a plan. Use the result of the plan.');
    }
    const plan = planOfResult(taskId);
    const isBusy = plan?.subtasks.some(
      (s) => plans.isChecking(s.id) || getTaskActiveRunIds(s.taskId ?? '').length > 0,
    );
    if (plan?.status === 'running' || isBusy) {
      throw new RpcError('CONFLICT', 'The plan is still working on this. Wait or stop it first.');
    }
  }

  const storage = new Storage({
    store,
    isTaskBusy: (taskId) =>
      getTaskActiveRunIds(taskId).length > 0 ||
      Boolean(planOfResult(taskId)?.subtasks.some((s) => plans.isChecking(s.id))),
    isHeldByPlan: (taskId) =>
      Boolean(store.getOrchestrationByTaskId(taskId)?.resultTaskId ?? planOfResult(taskId)),
    isAnyPlanRunning: () => store.listOrchestrations().some((o) => o.status === 'running'),
    onRemoved: (taskId) => {
      const task = store.updateTask(taskId, {
        status: 'settled',
        diffAdded: 0,
        diffRemoved: 0,
        changedFilesCount: 0,
      });
      if (task) broadcast({ type: 'task.updated', task });
    },
  });

  async function stopPlan(orch: Orchestration): Promise<void> {
    if (orch.status === 'planning' && orch.plannerRunId) {
      cancelledRunIds.add(orch.plannerRunId);
      processManager.cancel(orch.plannerRunId);
      // The planner's end puts the plan back that was there before.
      if (orch.subtasks.length > 0) return;
    }
    // First the status, so that a stopped job does not make room for a waiting one.
    const updated = store.updateOrchestration(orch.id, {
      status: 'cancelled',
      subtasks: orch.subtasks.map((s) =>
        ['running', 'pending', 'waiting'].includes(s.status) ? { ...s, status: 'cancelled' } : s,
      ),
    })!;
    broadcast({ type: 'orchestration.updated', orchestration: updated });
    await stopJobs(orch);
  }

  async function stopJobs(orch: Orchestration): Promise<void> {
    plans.forgetInterruptions(orch);
    const taskIds = orch.subtasks.flatMap((s) => (s.taskId ? [s.taskId] : []));
    const runIds = taskIds.flatMap(getTaskActiveRunIds);
    for (const id of taskIds) await cancelTaskRuns(id);
    await Promise.all(runIds.map((id) => waitForRunExit(id, DISCARD_CANCEL_WAIT_MS)));
    await plans.settle();
  }

  /** A new or renamed bot of the user wins: guests with the same looks change theirs. */
  function keepGuestsDistinct(): void {
    const crew = store.listBots();
    for (const orch of store.listOrchestrations()) {
      const guests: GuestBot[] = [];
      for (const guest of orch.guests) guests.push(keepGuestDistinct(guest, [...crew, ...guests]));
      if (JSON.stringify(guests) === JSON.stringify(orch.guests)) continue;
      const updated = store.updateOrchestration(orch.id, { guests });
      if (updated) broadcast({ type: 'orchestration.updated', orchestration: updated });
    }
  }

  function keepGuest(orchestrationId: string, guestId: string): Bot {
    const orch = store.getOrchestration(orchestrationId);
    const guest = orch?.guests.find((g) => g.id === guestId);
    const job = orch?.subtasks.find((s) => s.botId === guestId);
    if (!orch || !guest || !job) throw new RpcError('NOT_FOUND', 'This bot is no longer in the plan.');
    const created = store.createBot({
      ...keepGuestDistinct(guest, store.listBots()),
      provider: job.provider,
      model: job.model ?? null,
      effort: job.effort ?? null,
      permissionMode: job.permissionMode,
      projectId: null,
      worktreePath: '',
    });
    const updated = store.updateOrchestration(orch.id, {
      guests: orch.guests.filter((g) => g.id !== guestId),
    });
    broadcast({ type: 'bot.updated', bot: created.bot });
    broadcast({ type: 'task.updated', task: created.task });
    if (updated) broadcast({ type: 'orchestration.updated', orchestration: updated });
    keepGuestsDistinct();
    return created.bot;
  }

  async function cancelTaskRuns(taskId: string, runId?: string): Promise<boolean> {
    if (runId) {
      if (runTaskIndex.get(runId) !== taskId) {
        return false;
      }
      cancelledRunIds.add(runId);
      const cancelled = startingRuns.has(runId) || processManager.cancel(runId);
      if (!cancelled) {
        cancelledRunIds.delete(runId);
      }
      return cancelled;
    }

    const activeIds = getTaskActiveRunIds(taskId);
    let cancelledAny = false;
    for (const id of activeIds) {
      cancelledRunIds.add(id);
      if (startingRuns.has(id) || processManager.cancel(id)) {
        cancelledAny = true;
      } else {
        cancelledRunIds.delete(id);
      }
    }
    return cancelledAny;
  }

  async function dispatchRpc<M extends RpcMethod>(
    method: M,
    params: RpcMethodMap[M]['params'],
  ): Promise<RpcMethodMap[M]['result']> {
    switch (method) {
      case 'health': {
        return {
          ok: true,
          version: DAEMON_VERSION,
          nodeVersion: process.version,
          pid: process.pid,
          kumpanyaHome: store.kumpanyaHome,
          activeRuns: processManager.activeRunIds().length + startingRuns.size,
        } as RpcMethodMap[M]['result'];
      }

      case 'cli.detect': {
        const p = params as RpcMethodMap['cli.detect']['params'];
        return (await detectClisCached(Boolean(p.rescan))) as RpcMethodMap[M]['result'];
      }

      case 'cli.usage': {
        const p = params as RpcMethodMap['cli.usage']['params'];
        return (await getCliUsageCached(Boolean(p.refresh))) as RpcMethodMap[M]['result'];
      }

      case 'project.list': {
        return store.listProjects() as RpcMethodMap[M]['result'];
      }

      case 'project.add': {
        const p = params as RpcMethodMap['project.add']['params'];
        const inspected = await inspectRepo(p.path);
        return store.addProject(inspected) as RpcMethodMap[M]['result'];
      }

      case 'storage.read':
        return (await storage.read()) as RpcMethodMap[M]['result'];

      case 'storage.removePackages': {
        const p = params as RpcMethodMap['storage.removePackages']['params'];
        return { failed: await storage.removePackages(p.paths) } as RpcMethodMap[M]['result'];
      }

      case 'storage.removeWorktrees': {
        const p = params as RpcMethodMap['storage.removeWorktrees']['params'];
        return { failed: await storage.removeWorktrees(p.worktrees) } as RpcMethodMap[M]['result'];
      }

      case 'project.remove': {
        const p = params as RpcMethodMap['project.remove']['params'];
        // Detach bots bound to this project so deleting a repo preserves bot threads.
        for (const bot of store.listBots()) {
          if (bot.projectId === p.projectId) {
            const detached = store.updateBot(bot.id, { projectId: null }, store.getBotDir(bot.slug));
            if (detached) {
              broadcast({ type: 'bot.updated', bot: detached.bot });
              broadcast({ type: 'task.updated', task: detached.task });
            }
          }
        }
        const tasks = store.listTasks(p.projectId);
        for (const task of tasks) {
          await cancelTaskRuns(task.id);
        }
        store.removeProject(p.projectId);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'project.suggestRun': {
        const p = params as RpcMethodMap['project.suggestRun']['params'];
        return (await suggestRun(requireProject(p.projectId).path)) as RpcMethodMap[M]['result'];
      }

      case 'project.suggestChecks': {
        const p = params as RpcMethodMap['project.suggestChecks']['params'];
        const project = requireProject(p.projectId);
        return (await findChecks(project)) as RpcMethodMap[M]['result'];
      }

      case 'project.askCommands': {
        const p = params as RpcMethodMap['project.askCommands']['params'];
        return (await askCommands(requireProject(p.projectId), p.failure)) as RpcMethodMap[M]['result'];
      }

      case 'project.setChecks': {
        const p = params as RpcMethodMap['project.setChecks']['params'];
        requireProject(p.projectId);
        return store.setProjectChecks(p.projectId, p.checks) as RpcMethodMap[M]['result'];
      }

      case 'project.setGrowTests': {
        const p = params as RpcMethodMap['project.setGrowTests']['params'];
        requireProject(p.projectId);
        return store.setProjectGrowTests(p.projectId, p.grow) as RpcMethodMap[M]['result'];
      }

      case 'task.lacksTests': {
        const p = params as RpcMethodMap['task.lacksTests']['params'];
        return { lacksTests: await lacksTests(requireTask(p.taskId)) } as RpcMethodMap[M]['result'];
      }

      case 'project.setRun': {
        const p = params as RpcMethodMap['project.setRun']['params'];
        requireProject(p.projectId);
        return store.setProjectRun(p.projectId, p.run) as RpcMethodMap[M]['result'];
      }

      case 'task.prepareRun': {
        const p = params as RpcMethodMap['task.prepareRun']['params'];
        const task = requireTask(p.taskId);
        const project = task.projectId ? requireProject(task.projectId) : undefined;
        if (!project?.run) throw new RpcError('NOT_SET_UP', 'Say first how this project starts.');
        return (await prepareRun(task, project.path, project.run)) as RpcMethodMap[M]['result'];
      }

      case 'project.commits': {
        const p = params as RpcMethodMap['project.commits']['params'];
        const project = requireProject(p.projectId);
        return (await listCommits(project.path, p.limit)) as RpcMethodMap[M]['result'];
      }

      case 'project.commitDiff': {
        const p = params as RpcMethodMap['project.commitDiff']['params'];
        const project = requireProject(p.projectId);
        return (await getCommitDiff(project.path, p.commitHash)) as RpcMethodMap[M]['result'];
      }

      case 'project.reviewCommit': {
        const p = params as RpcMethodMap['project.reviewCommit']['params'];
        return (await runCommitReview(p)) as RpcMethodMap[M]['result'];
      }

      case 'bot.list': {
        return store.listBots() as RpcMethodMap[M]['result'];
      }

      case 'bot.create': {
        const p = params as RpcMethodMap['bot.create']['params'];
        const boundProject = p.projectId ? requireProject(p.projectId) : null;
        const created = store.createBot({
          name: p.name,
          role: p.role,
          instructions: p.instructions,
          provider: p.provider,
          model: p.model ?? null,
          effort: p.effort ?? null,
          permissionMode: p.permissionMode ?? 'plan',
          projectId: boundProject ? boundProject.id : null,
          avatar: p.avatar,
          schedule: p.schedule,
          worktreePath: boundProject ? boundProject.path : '',
        });
        broadcast({ type: 'bot.updated', bot: created.bot });
        broadcast({ type: 'task.updated', task: created.task });
        keepGuestsDistinct();
        return created.bot as RpcMethodMap[M]['result'];
      }

      case 'bot.update': {
        const p = params as RpcMethodMap['bot.update']['params'];
        const current = store.getBot(p.botId);
        if (!current) {
          throw new RpcError('NOT_FOUND', `Bot not found: ${p.botId}`);
        }
        let nextWorktreePath: string | undefined;
        if (p.projectId !== undefined) {
          if (p.projectId === null) {
            nextWorktreePath = store.getBotDir(current.slug);
          } else {
            const boundProject = requireProject(p.projectId);
            nextWorktreePath = boundProject.path;
          }
        }
        const updated = store.updateBot(
          p.botId,
          {
            name: p.name,
            role: p.role,
            instructions: p.instructions,
            provider: p.provider,
            model: p.model,
            effort: p.effort,
            permissionMode: p.permissionMode,
            projectId: p.projectId,
            avatar: p.avatar,
            schedule: p.schedule,
          },
          nextWorktreePath,
        );
        if (!updated) {
          throw new RpcError('NOT_FOUND', `Bot not found: ${p.botId}`);
        }
        broadcast({ type: 'bot.updated', bot: updated.bot });
        broadcast({ type: 'task.updated', task: updated.task });
        keepGuestsDistinct();
        return updated.bot as RpcMethodMap[M]['result'];
      }

      case 'bot.delete': {
        const p = params as RpcMethodMap['bot.delete']['params'];
        const current = store.getBot(p.botId);
        if (current) {
          await cancelTaskRuns(current.taskId);
        }
        store.deleteBot(p.botId);
        broadcast({ type: 'bot.deleted', botId: p.botId });
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'skill.list': {
        const p = params as RpcMethodMap['skill.list']['params'];
        let projectPath: string | null = null;
        if (p.taskId) {
          const t = store.getTask(p.taskId);
          if (t) {
            if (t.kind === 'workspace' && t.worktreePath) {
              projectPath = t.worktreePath;
            } else if (t.projectId) {
              projectPath = store.getProject(t.projectId)?.path ?? null;
            }
          }
        }
        if (!projectPath && p.projectId) {
          projectPath = store.getProject(p.projectId)?.path ?? null;
        }
        return discoverSkills({
          projectPath,
          kumpanyaHome: store.kumpanyaHome,
        }) as RpcMethodMap[M]['result'];
      }

      case 'task.list': {
        const p = params as RpcMethodMap['task.list']['params'];
        return store.listTasks(p.projectId, p.kind) as RpcMethodMap[M]['result'];
      }

      case 'task.create': {
        const p = params as RpcMethodMap['task.create']['params'];
        const kind = p.kind ?? (p.projectId === null ? 'chat' : 'workspace');

        if (kind === 'chat' || p.projectId === null) {
          const task = store.createTask({
            projectId: null,
            kind,
            botId: p.botId,
            permissionMode: p.permissionMode ?? 'plan',
            title: p.title,
            provider: p.provider,
            model: p.model ?? null,
            effort: p.effort ?? null,
            branchName: '',
            worktreePath: store.scratchDir,
            baseBranch: '',
            useWorktree: false,
          });
          broadcast({ type: 'task.updated', task });
          return task as RpcMethodMap[M]['result'];
        }

        const project = requireProject(p.projectId);
        const useWorktree = p.useWorktree ?? true;
        const baseBranch = p.baseBranch?.trim() || project.baseBranch;
        const settings = store.getSettings();

        let worktreePath = project.path;
        let branchName = baseBranch;
        if (useWorktree) {
          const wt = await createWorktree(
            project.path,
            p.title,
            baseBranch,
            settings.worktreeRoot,
            store.kumpanyaHome,
          );
          worktreePath = wt.worktreePath;
          branchName = wt.branchName;
        }

        const task = store.createTask({
          projectId: project.id,
          kind,
          botId: p.botId,
          permissionMode: p.permissionMode ?? 'auto',
          title: p.title,
          provider: p.provider,
          model: p.model ?? null,
          effort: p.effort ?? null,
          branchName,
          worktreePath,
          baseBranch,
          useWorktree,
        });
        broadcast({ type: 'task.updated', task });
        return task as RpcMethodMap[M]['result'];
      }

      case 'task.updatePermission': {
        const p = params as RpcMethodMap['task.updatePermission']['params'];
        requireTask(p.taskId);
        const updated = store.updateTask(p.taskId, { permissionMode: p.permissionMode });
        if (!updated) {
          throw new RpcError('NOT_FOUND', `Task not found: ${p.taskId}`);
        }
        broadcast({ type: 'task.updated', task: updated });
        return updated as RpcMethodMap[M]['result'];
      }

      case 'task.updateModel': {
        const p = params as RpcMethodMap['task.updateModel']['params'];
        requireTask(p.taskId);
        const updated = store.updateTask(p.taskId, { model: p.model?.trim() || null });
        if (!updated) {
          throw new RpcError('NOT_FOUND', `Task not found: ${p.taskId}`);
        }
        broadcast({ type: 'task.updated', task: updated });
        return updated as RpcMethodMap[M]['result'];
      }

      case 'task.updateEffort': {
        const p = params as RpcMethodMap['task.updateEffort']['params'];
        requireTask(p.taskId);
        const updated = store.updateTask(p.taskId, { effort: p.effort ?? null });
        if (!updated) {
          throw new RpcError('NOT_FOUND', `Task not found: ${p.taskId}`);
        }
        broadcast({ type: 'task.updated', task: updated });
        return updated as RpcMethodMap[M]['result'];
      }

      case 'orchestration.list': {
        const p = params as RpcMethodMap['orchestration.list']['params'];
        return store.listOrchestrations(p.projectId) as RpcMethodMap[M]['result'];
      }

      case 'orchestration.plan': {
        const p = params as RpcMethodMap['orchestration.plan']['params'];
        return (await startOrchestrationPlan(p)) as RpcMethodMap[M]['result'];
      }

      case 'orchestration.revise': {
        const p = params as RpcMethodMap['orchestration.revise']['params'];
        return (await revisePlan(p.orchestrationId, p.text, p.kind)) as RpcMethodMap[M]['result'];
      }

      case 'orchestration.updateSubtasks': {
        const p = params as RpcMethodMap['orchestration.updateSubtasks']['params'];
        const orch = store.getOrchestration(p.orchestrationId);
        if (!orch) {
          throw new RpcError('NOT_FOUND', `Orchestration not found: ${p.orchestrationId}`);
        }
        const patchById = new Map(p.subtasks.map((s) => [s.id, s]));
        const nextSubtasks: OrchestrationSubtask[] = orch.subtasks.map((sub) => {
          const patch = patchById.get(sub.id);
          if (!patch) return sub;
          const next: OrchestrationSubtask = { ...sub };
          if (patch.botId !== undefined && patch.botId !== sub.botId) {
            const bot = store.getBot(patch.botId);
            if (!bot && !orch.guests.some((g) => g.id === patch.botId)) {
              throw new RpcError('NOT_FOUND', `Bot not found: ${patch.botId}`);
            }
            if (sub.taskId) throw new RpcError('CONFLICT', 'This job has already started.');
            next.botId = patch.botId;
            delete next.modelReason;
            if (bot) {
              next.provider = bot.provider;
              next.model = bot.model;
              next.effort = bot.effort;
              next.permissionMode = bot.permissionMode;
            }
          }
          if (patch.provider || patch.model !== undefined || patch.effort !== undefined) {
            // The reason was about the planner's choice.
            delete next.modelReason;
          }
          const merged: OrchestrationSubtask = {
            ...next,
            title: patch.title !== undefined ? patch.title : sub.title,
            prompt: patch.prompt !== undefined ? patch.prompt : sub.prompt,
            ownedPaths: patch.ownedPaths !== undefined ? patch.ownedPaths : sub.ownedPaths,
            provider: patch.provider ?? next.provider,
            permissionMode: patch.permissionMode ?? next.permissionMode,
          };
          if (patch.model !== undefined) {
            if (patch.model && patch.model.trim()) {
              merged.model = patch.model.trim();
            } else {
              delete merged.model;
            }
          }
          if (patch.effort !== undefined) {
            if (patch.effort) {
              merged.effort = patch.effort;
            } else {
              delete merged.effort;
            }
          }
          return merged;
        });
        const updated = store.updateOrchestration(orch.id, { subtasks: nextSubtasks })!;
        broadcast({ type: 'orchestration.updated', orchestration: updated });
        return updated as RpcMethodMap[M]['result'];
      }

      case 'orchestration.execute': {
        const p = params as RpcMethodMap['orchestration.execute']['params'];
        return (await executeOrchestration(p.orchestrationId)) as RpcMethodMap[M]['result'];
      }

      case 'orchestration.message': {
        const p = params as RpcMethodMap['orchestration.message']['params'];
        const orch = store.getOrchestration(p.orchestrationId);
        if (!orch) {
          throw new RpcError('NOT_FOUND', `Orchestration not found: ${p.orchestrationId}`);
        }
        sendToPlan(() => plans.sendMessage(orch, p.text, p.jobIds, p.now));
        return store.getOrchestration(orch.id)! as RpcMethodMap[M]['result'];
      }

      case 'orchestration.sendNow':
      case 'orchestration.unsend': {
        const p = params as RpcMethodMap['orchestration.sendNow']['params'];
        if (!store.getOrchestration(p.orchestrationId)) {
          throw new RpcError('NOT_FOUND', `Orchestration not found: ${p.orchestrationId}`);
        }
        if (method === 'orchestration.sendNow') plans.sendNow(p.orchestrationId, p.messageId);
        else sendToPlan(() => plans.unsend(p.orchestrationId, p.messageId));
        return store.getOrchestration(p.orchestrationId)! as RpcMethodMap[M]['result'];
      }

      case 'orchestration.goOn': {
        const p = params as RpcMethodMap['orchestration.goOn']['params'];
        const orch = store.getOrchestration(p.orchestrationId);
        if (!orch) {
          throw new RpcError('NOT_FOUND', `Orchestration not found: ${p.orchestrationId}`);
        }
        plans.acceptQuota(orch);
        return store.getOrchestration(orch.id)! as RpcMethodMap[M]['result'];
      }

      case 'orchestration.keepGuest': {
        const p = params as RpcMethodMap['orchestration.keepGuest']['params'];
        return keepGuest(p.orchestrationId, p.guestId) as RpcMethodMap[M]['result'];
      }

      case 'orchestration.cancel': {
        const p = params as RpcMethodMap['orchestration.cancel']['params'];
        const orch = store.getOrchestration(p.orchestrationId);
        if (!orch) {
          throw new RpcError('NOT_FOUND', `Orchestration not found: ${p.orchestrationId}`);
        }
        // A finished plan stays finished when only an answer to a later message is stopped.
        if (orch.resultTaskId && orch.status !== 'running') await stopJobs(orch);
        else await stopPlan(orch);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'orchestration.delete': {
        const p = params as RpcMethodMap['orchestration.delete']['params'];
        const orch = store.getOrchestration(p.orchestrationId);
        if (orch) {
          if (orch.status === 'planning' || (orch.resultTaskId && orch.status === 'running')) {
            await stopPlan(orch);
          } else if (orch.resultTaskId) {
            await stopJobs(orch);
          }
          // The result stays as a task of its own.
          await plans.closeJobs(orch);
          for (const { taskId } of orch.resultTaskId ? orch.subtasks : []) {
            if (taskId && store.deleteTask(taskId)) broadcast({ type: 'task.deleted', taskId });
          }
          store.deleteOrchestration(orch.id);
          fs.rmSync(store.getTaskAttachmentsDir(orch.id), { recursive: true, force: true });
          broadcast({ type: 'orchestration.deleted', orchestrationId: orch.id });
        }
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.rename': {
        const p = params as RpcMethodMap['task.rename']['params'];
        requireTask(p.taskId);
        const updated = store.updateTask(p.taskId, { title: p.title });
        if (!updated) {
          throw new RpcError('NOT_FOUND', `Task not found: ${p.taskId}`);
        }
        broadcast({ type: 'task.updated', task: updated });
        return updated as RpcMethodMap[M]['result'];
      }

      case 'task.run': {
        const p = params as RpcMethodMap['task.run']['params'];
        return startAuthorRun(p) as RpcMethodMap[M]['result'];
      }

      case 'task.btw': {
        return askOnTheSide(params as RpcMethodMap['task.btw']['params']) as RpcMethodMap[M]['result'];
      }
      case 'task.compact': {
        const p = params as RpcMethodMap['task.compact']['params'];
        return compactTask(p.taskId) as RpcMethodMap[M]['result'];
      }
      case 'task.goal': {
        const p = params as RpcMethodMap['task.goal']['params'];
        changeGoal(p.taskId, p.action);
        return { ok: true } as RpcMethodMap[M]['result'];
      }
      case 'task.queue': {
        queueMessage(params as RpcMethodMap['task.queue']['params']);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.unqueue': {
        const p = params as RpcMethodMap['task.unqueue']['params'];
        unqueue(p.taskId, p.messageId);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.sendQueued': {
        const p = params as RpcMethodMap['task.sendQueued']['params'];
        sendQueued(p.taskId, p.messageId);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.undoPreview': {
        const p = params as RpcMethodMap['task.undoPreview']['params'];
        const { files, editedLater } = await planUndo(p.taskId, p.runId);
        return { files, editedLater } as RpcMethodMap[M]['result'];
      }

      case 'task.undo': {
        const p = params as RpcMethodMap['task.undo']['params'];
        await undoRuns(p.taskId, p.runId);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.redo': {
        const p = params as RpcMethodMap['task.redo']['params'];
        await redoRuns(p.taskId);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.cancel': {
        const p = params as RpcMethodMap['task.cancel']['params'];
        requireTask(p.taskId);
        interruptedTasks.delete(p.taskId);
        const cancelled = await cancelTaskRuns(p.taskId, p.runId);
        return { cancelled } as RpcMethodMap[M]['result'];
      }

      case 'task.diff': {
        const p = params as RpcMethodMap['task.diff']['params'];
        const task = requireTask(p.taskId);
        const diff = await getWorktreeDiff(task.worktreePath);
        const counts = await countChanges(task, diff);
        if (
          counts.diffAdded !== task.diffAdded ||
          counts.diffRemoved !== task.diffRemoved ||
          counts.changedFilesCount !== task.changedFilesCount
        ) {
          const updated = store.updateTask(task.id, counts);
          if (updated) {
            broadcast({ type: 'task.updated', task: updated });
          }
        }
        return diff as RpcMethodMap[M]['result'];
      }

      case 'task.commit': {
        const p = params as RpcMethodMap['task.commit']['params'];
        const task = requireTask(p.taskId);
        const result = await commitWorktree(task.worktreePath, p.message);
        // A commit in the project itself takes the work of all tasks there with it.
        const sharing = task.useWorktree
          ? [task]
          : store
              .listTasks()
              .filter((t) => t.kind === 'workspace' && t.worktreePath === task.worktreePath);
        for (const one of sharing) {
          const { status, changedFilesCount } = await refreshTaskDiffStats(one);
          if (one.useWorktree || status !== 'waiting' || changedFilesCount > 0) continue;
          const done = store.updateTask(one.id, { status: 'idle' });
          if (done) broadcast({ type: 'task.updated', task: done });
        }
        return result as RpcMethodMap[M]['result'];
      }

      case 'task.merge': {
        const p = params as RpcMethodMap['task.merge']['params'];
        const task = requireTask(p.taskId);
        if (!task.projectId) {
          return {
            ok: false,
            strategy: p.strategy ?? 'squash',
            conflictDetails: 'This task is not attached to a Git repository.',
          } as RpcMethodMap[M]['result'];
        }
        const project = requireProject(task.projectId);
        const strategy = p.strategy ?? 'squash';

        if (!task.useWorktree) {
          return {
            ok: false,
            strategy,
            conflictDetails: 'Task is not running in a dedicated worktree.',
          } as RpcMethodMap[M]['result'];
        }
        if (getTaskActiveRunIds(task.id).length > 0) {
          throw new RpcError('CONFLICT', 'Cancel active runs before merging this task.');
        }
        assertCanLeavePlan(task.id);
        await stopSideRuns(task.id);

        const result = await mergeWorktree(
          project.path,
          task.worktreePath,
          task.branchName,
          task.baseBranch,
          strategy,
          p.message,
          p.commitFirst ?? true,
        );

        if (result.ok) {
          const plan = planOfResult(task.id);
          if (plan) await plans.closeJobs(plan);
          await removeWorktree(project.path, task.worktreePath, task.branchName);
          const updated = store.updateTask(task.id, {
            status: 'settled',
            diffAdded: 0,
            diffRemoved: 0,
            changedFilesCount: 0,
          });
          if (updated) {
            broadcast({ type: 'task.updated', task: updated });
          }
        }
        return result as RpcMethodMap[M]['result'];
      }

      case 'task.archive': {
        const p = params as RpcMethodMap['task.archive']['params'];
        for (const taskId of p.taskIds) {
          if (p.archived && getTaskActiveRunIds(taskId).length > 0) {
            throw new RpcError('CONFLICT', 'Stop the active run before archiving this task.');
          }
        }
        for (const taskId of p.taskIds) {
          const updated = store.setTaskArchived(taskId, p.archived);
          if (updated) broadcast({ type: 'task.updated', task: updated });
        }
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.branchInfo': {
        const p = params as RpcMethodMap['task.branchInfo']['params'];
        const task = requireTask(p.taskId);
        if (!task.projectId || !task.useWorktree || task.status === 'settled') {
          return { ahead: 0, hasRemote: false, isGithub: false, unpushed: 0 } as RpcMethodMap[M]['result'];
        }
        return (await getBranchInfo(task.worktreePath, task.baseBranch)) as RpcMethodMap[M]['result'];
      }

      case 'task.push': {
        const p = params as RpcMethodMap['task.push']['params'];
        const task = requireTask(p.taskId);
        if (!task.projectId || !task.useWorktree || task.status === 'settled') {
          throw new RpcError('NOT_PUSHABLE', 'Only tasks with their own worktree can be pushed.');
        }
        if (getTaskActiveRunIds(task.id).length > 0) {
          throw new RpcError('CONFLICT', 'Stop the active run before pushing this task.');
        }
        assertCanLeavePlan(task.id);
        const firstPrompt =
          planOfResult(task.id)?.goal ??
          store.listRuns(task.id).find((r) => r.kind === 'author')?.prompt ?? '';
        const result = await pushBranch({
          worktreePath: task.worktreePath,
          branchName: task.branchName,
          baseBranch: task.baseBranch,
          title: p.title,
          // The prompt may hold local paths, so only its text before attachments is shared.
          body: toPullRequestBody(splitPromptAttachments(firstPrompt).text),
        });
        if (result.prUrl) {
          const updated = store.updateTask(task.id, { prUrl: result.prUrl });
          if (updated) broadcast({ type: 'task.updated', task: updated });
        }
        await refreshTaskDiffStats(requireTask(task.id));
        return result as RpcMethodMap[M]['result'];
      }

      case 'pullRequest.list': {
        return (await listPullRequests(store.listProjects())) as RpcMethodMap[M]['result'];
      }

      case 'pullRequest.status': {
        const p = params as RpcMethodMap['pullRequest.status']['params'];
        const task = requireTask(p.taskId);
        if (!task.projectId || !task.useWorktree) return null as RpcMethodMap[M]['result'];
        return (await getPullRequest(
          task.prUrl ?? task.branchName,
          requireProject(task.projectId),
        )) as RpcMethodMap[M]['result'];
      }

      case 'pullRequest.failedChecks': {
        const p = params as RpcMethodMap['pullRequest.failedChecks']['params'];
        const task = requireTask(p.taskId);
        if (!task.projectId) throw new RpcError('NOT_FOUND', 'This task has no pull request.');
        const cwd = requireProject(task.projectId).path;
        return {
          message: await describeFailedChecks(task.prUrl ?? task.branchName, cwd),
        } as RpcMethodMap[M]['result'];
      }

      case 'issue.list': {
        const p = params as RpcMethodMap['issue.list']['params'];
        return (await listIssues(requireProject(p.projectId))) as RpcMethodMap[M]['result'];
      }

      case 'issue.listAll': {
        const work = new Map<string, { taskId?: string; planId?: string }>();
        for (const task of store.listTasks()) {
          if (!task.projectId) continue;
          const first = store.listRuns(task.id).find((r) => r.kind === 'author');
          const url = first && findIssueUrl(first.prompt);
          if (url) work.set(url, { taskId: task.id });
        }
        for (const plan of store.listOrchestrations()) {
          const url = findIssueUrl(plan.goal);
          if (url) work.set(url, { planId: plan.id });
        }
        return (await listAllIssues(store.listProjects(), (url) =>
          work.get(url),
        )) as RpcMethodMap[M]['result'];
      }

      case 'issue.read': {
        const p = params as RpcMethodMap['issue.read']['params'];
        return {
          message: await readIssue(requireProject(p.projectId), p.number),
        } as RpcMethodMap[M]['result'];
      }

      case 'attachment.save': {
        const p = params as RpcMethodMap['attachment.save']['params'];
        const saved = savePastedFile(store.attachmentsDir, p.name, Buffer.from(p.dataBase64, 'base64'));
        return { path: saved } as RpcMethodMap[M]['result'];
      }

      case 'file.list': {
        const p = params as RpcMethodMap['file.list']['params'];
        const root =
          'taskId' in p ? foldersOfTask(requireTask(p.taskId))[0] : requireProject(p.projectId).path;
        return {
          root: root ?? '',
          files: root ? await listFiles(root) : [],
        } as RpcMethodMap[M]['result'];
      }

      case 'file.read': {
        const p = params as RpcMethodMap['file.read']['params'];
        const folders = foldersOfTask(requireTask(p.taskId));
        try {
          return (await readFileIn(folders, p.path, p.knownVersion)) as RpcMethodMap[M]['result'];
        } catch (err) {
          throw new RpcError('FILE_MISSING', err instanceof Error ? err.message : String(err));
        }
      }

      case 'message.search': {
        const p = params as RpcMethodMap['message.search']['params'];
        return (await searchMessages(store, p.query, p.limit ?? 20)) as RpcMethodMap[M]['result'];
      }

      case 'task.discard': {
        const p = params as RpcMethodMap['task.discard']['params'];
        const task = requireTask(p.taskId);
        const project = task.projectId ? store.getProject(task.projectId) : undefined;
        const plan = planOfResult(task.id);
        if (plan) {
          if (plan.status === 'running') await stopPlan(plan);
          else await stopJobs(plan);
          await plans.closeJobs(plan);
        }
        const activeIds = getTaskActiveRunIds(task.id);
        await cancelTaskRuns(task.id);
        await stopSideRuns(task.id);
        if (activeIds.length > 0) {
          await Promise.all(activeIds.map((id) => waitForRunExit(id, DISCARD_CANCEL_WAIT_MS)));
        }
        if (task.useWorktree && project && task.status !== 'settled') {
          await removeWorktree(project.path, task.worktreePath, task.branchName);
        }
        store.deleteTask(task.id);
        broadcast({ type: 'task.deleted', taskId: task.id });
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'task.verify': {
        const p = params as RpcMethodMap['task.verify']['params'];
        return (await runVerification(p)) as RpcMethodMap[M]['result'];
      }

      case 'verification.list': {
        const p = params as RpcMethodMap['verification.list']['params'];
        return store.listVerifications(p.taskId) as RpcMethodMap[M]['result'];
      }

      case 'run.list': {
        const p = params as RpcMethodMap['run.list']['params'];
        return store.listRuns(p.taskId) as RpcMethodMap[M]['result'];
      }

      case 'run.events': {
        const p = params as RpcMethodMap['run.events']['params'];
        return store.runLog.read(p.runId) as RpcMethodMap[M]['result'];
      }

      case 'theme.list': {
        return store.listThemes() as RpcMethodMap[M]['result'];
      }

      case 'theme.save': {
        store.saveTheme(params as RpcMethodMap['theme.save']['params']);
        return store.listThemes() as RpcMethodMap[M]['result'];
      }

      case 'theme.delete': {
        const p = params as RpcMethodMap['theme.delete']['params'];
        store.deleteTheme(p.id);
        return { themes: store.listThemes(), settings: store.getSettings() } as RpcMethodMap[M]['result'];
      }

      case 'theme.ask': {
        const { provider, model, requestId, ...question } = params as RpcMethodMap['theme.ask']['params'];
        const cli = (await detectClisCached()).find((c) => c.id === provider);
        if (!cli?.installed) throw new RpcError('CLI_MISSING', `${PROVIDER_LABELS[provider]} is not installed.`);
        const reply = await askModel(provider, model ?? undefined, buildThemePrompt(question), {
          id: `theme-${requestId}`,
          timeoutMs: THEME_TIMEOUT_MS,
        });
        if (reply === undefined) {
          throw new RpcError('NO_ANSWER', `${PROVIDER_LABELS[provider]} gave no answer. It may not be signed in, or its limit is used up.`);
        }
        const answer = parseThemeReply(reply);
        if (!answer) throw new RpcError('NO_ANSWER', 'The answer could not be read. Try again or choose another model.');
        return answer as RpcMethodMap[M]['result'];
      }

      case 'theme.stopAsking': {
        const { requestId } = params as RpcMethodMap['theme.stopAsking']['params'];
        processManager.cancel(`theme-${requestId}`);
        return { ok: true } as RpcMethodMap[M]['result'];
      }

      case 'settings.get': {
        return store.getSettings() as RpcMethodMap[M]['result'];
      }

      case 'settings.update': {
        const p = params as RpcMethodMap['settings.update']['params'];
        const updated = store.updateSettings(p);
        if (p.cliOverrides !== undefined) {
          cachedClis = null;
        }
        if (p.maxParallelJobs !== undefined) plans.next();
        return updated as RpcMethodMap[M]['result'];
      }

      default: {
        throw new RpcError('METHOD_NOT_FOUND', `Unknown RPC method: ${String(method)}`, 404);
      }
    }
  }

  /** Tasks whose run was stopped to make way for the first message in the queue. */
  const interruptedTasks = new Set<string>();

  function setQueue(taskId: string, queue: QueuedMessage[]): void {
    const task = store.updateTask(taskId, { queue });
    if (task) broadcast({ type: 'task.updated', task });
  }

  /** The plan and the job a task belongs to. Their messages go through the plan. */
  function plannedJob(taskId: string) {
    const orch = store.getOrchestrationByTaskId(taskId);
    const job = orch?.subtasks.find((s) => s.taskId === taskId);
    return orch?.resultTaskId && job ? { orch, job } : undefined;
  }

  /** Files can only be put back while no bot is changing them. */
  function requireQuietTask(taskId: string): Task {
    const task = requireTask(taskId);
    if (task.status === 'settled' || !fs.existsSync(task.worktreePath)) {
      throw new RpcError('CONFLICT', 'The folder of this task is gone.');
    }
    if (plannedJob(taskId)) {
      throw new RpcError('CONFLICT', 'The work of this job is already part of its plan.');
    }
    const isBusy = store
      .listTasks()
      .some((t) => t.worktreePath === task.worktreePath && getTaskActiveRunIds(t.id).length > 0);
    if (isBusy) throw new RpcError('CONFLICT', 'A bot is working in this folder. Stop it first.');
    return task;
  }

  async function planUndo(taskId: string, runId: string) {
    const task = requireQuietTask(taskId);
    const cwd = task.worktreePath;
    const all = store.listRuns(taskId);
    const from = all.findIndex((r) => r.id === runId);
    const first = all[from];
    if (!first?.before || first.undone) {
      throw new RpcError('CONFLICT', 'This message cannot be taken back.');
    }
    const runs = all.slice(from).filter((r) => !r.undone);
    const saved = runs.flatMap((r) => [r.before, r.after]).filter((c) => c !== undefined);
    for (const commit of new Set(saved)) {
      if (!(await snapshotExists(cwd, commit))) {
        throw new RpcError('CONFLICT', 'This message is too old to take back.');
      }
    }
    const now = await saveFiles(cwd);
    const touched = new Set<string>();
    const editors = runs.filter((r) => r.before);
    for (const [i, run] of editors.entries()) {
      // A run that was cut off with the app has no snapshot of its end.
      const after = run.after ?? editors[i + 1]?.before ?? now;
      for (const file of await changedFiles(cwd, run.before!, after)) touched.add(file);
    }
    const last = editors.at(-1)?.after;
    const later = new Set(last ? await changedFiles(cwd, last, now) : []);
    const files = (await changedFiles(cwd, now, first.before)).filter((f) => touched.has(f));
    return {
      task,
      runs,
      files,
      editedLater: files.filter((f) => later.has(f)),
      without: first.before,
      with: now,
      isStart: !all.slice(0, from).some((r) => r.kind === 'author'),
    };
  }

  function markUndone(runs: readonly RunRecord[], undone: boolean): void {
    for (const { id } of runs) {
      const run = store.updateRun(id, { undone });
      if (run) broadcast({ type: 'run.updated', run });
    }
  }

  async function undoRuns(taskId: string, runId: string): Promise<void> {
    const { task, runs, files, isStart, ...snapshots } = await planUndo(taskId, runId);
    requireQuietTask(taskId);
    await restoreFiles(task.worktreePath, snapshots.with, snapshots.without, new Set(files));
    holdGoal(taskId, 'You took back the last work.');
    markUndone(runs, true);
    const updated = store.updateTask(taskId, {
      undo: {
        runIds: runs.map((r) => r.id),
        files,
        without: snapshots.without,
        with: snapshots.with,
        sessionId: task.sessionId,
      },
      latestVerifyVerdict: null,
      status: 'waiting',
      // Back at the start the bot begins anew, so nothing of the undone work leaks in.
      // A session that was told a summary knows of messages that are gone now.
      ...(isStart || runs.some((r) => r.kind === 'compact') ? { sessionId: null } : {}),
    });
    if (updated) broadcast({ type: 'task.updated', task: updated });
    if (task.kind === 'workspace') await refreshTaskDiffStats(requireTask(taskId));
  }

  async function redoRuns(taskId: string): Promise<void> {
    const task = requireQuietTask(taskId);
    const { undo, worktreePath: cwd } = task;
    if (!undo) throw new RpcError('CONFLICT', 'There is nothing to put back.');
    if (!(await snapshotExists(cwd, undo.with))) {
      throw new RpcError('CONFLICT', 'This work is too old to put back.');
    }
    const files = new Set(undo.files);
    const now = await saveFiles(cwd);
    const edited = (await changedFiles(cwd, undo.without, now)).filter((f) => files.has(f));
    if (edited.length > 0) {
      throw new RpcError('CONFLICT', `These files changed in the meantime: ${edited.join(', ')}`);
    }
    requireQuietTask(taskId);
    await restoreFiles(cwd, now, undo.with, files);
    markUndone(store.listRuns(taskId).filter((r) => undo.runIds.includes(r.id)), false);
    const updated = store.updateTask(taskId, { undo: null, sessionId: undo.sessionId ?? null });
    if (updated) broadcast({ type: 'task.updated', task: updated });
    if (task.kind === 'workspace') await refreshTaskDiffStats(requireTask(taskId));
  }

  function startQueued(taskId: string, message: QueuedMessage, interrupted?: RunRecord): void {
    const { text, attachments, provider, model, effort, permissionMode, command } = message;
    startAuthorRun(
      { taskId, prompt: text, attachments, provider, model, effort, permissionMode, command },
      undefined,
      interrupted,
    );
    const rest = store.getTask(taskId)?.queue?.filter((m) => m.id !== message.id);
    setQueue(taskId, rest ?? []);
  }

  /** After a stopped or failed run the queue waits for the user. */
  function sendNextQueued(taskId: string, status: RunRecord['status'], runId: string): void {
    const wasInterrupted = interruptedTasks.delete(taskId);
    if (closePromise || (status !== 'success' && !wasInterrupted)) return;
    const [next] = store.getTask(taskId)?.queue ?? [];
    if (!next || getTaskActiveRunIds(taskId).length > 0) return;
    const run = store.getRun(runId);
    const cutOff = wasInterrupted && status === 'cancelled' && run?.kind === 'author';
    try {
      startQueued(taskId, next, cutOff ? run : undefined);
    } catch {
      // The message stays in the queue, where the user can send it again and read why it fails.
      const failed = store.updateTask(taskId, { status: 'error' });
      if (failed) broadcast({ type: 'task.updated', task: failed });
    }
  }

  function queueMessage({ now, ...message }: RpcMethodMap['task.queue']['params']): void {
    const task = requireTask(message.taskId);
    let attachments: string[];
    try {
      // Copied now, because the files may be gone when the message is sent.
      const dir = store.getTaskAttachmentsDir(task.id);
      attachments = prepareAttachments(dir, task.worktreePath, message.attachments ?? []);
    } catch (err) {
      throw new RpcError('ATTACHMENT_MISSING', err instanceof Error ? err.message : String(err));
    }
    const planned = plannedJob(task.id);
    if (planned) {
      const text = joinPromptAttachments(message.prompt, attachments);
      sendToPlan(() => plans.sendMessage(planned.orch, text, [planned.job.id], now));
      return;
    }
    const { provider, model, effort, permissionMode, command } = message;
    const queued: QueuedMessage = {
      id: `msg_${crypto.randomUUID()}`,
      at: new Date().toISOString(),
      text: message.prompt,
      attachments,
      provider,
      model,
      effort,
      permissionMode,
      command,
    };
    // The run may have ended while the user was typing.
    if (getTaskActiveRunIds(task.id).length === 0) return startQueued(task.id, queued);
    setQueue(task.id, now ? [queued, ...(task.queue ?? [])] : [...(task.queue ?? []), queued]);
    if (now) interruptTask(task.id);
  }

  function interruptTask(taskId: string): void {
    interruptedTasks.add(taskId);
    void cancelTaskRuns(taskId);
  }

  function sendQueued(taskId: string, messageId: string): void {
    const planned = plannedJob(taskId);
    if (planned) return plans.sendNow(planned.orch.id, messageId);
    const queue = requireTask(taskId).queue ?? [];
    const message = queue.find((m) => m.id === messageId);
    if (!message) throw new RpcError('NOT_FOUND', 'This message was already sent.');
    if (getTaskActiveRunIds(taskId).length === 0) return startQueued(taskId, message);
    setQueue(taskId, [message, ...queue.filter((m) => m !== message)]);
    interruptTask(taskId);
  }

  function unqueue(taskId: string, messageId: string): void {
    const planned = plannedJob(taskId);
    if (planned) return sendToPlan(() => plans.unsend(planned.orch.id, messageId));
    const queue = requireTask(taskId).queue ?? [];
    if (!queue.some((m) => m.id === messageId)) {
      throw new RpcError('NOT_FOUND', 'This message was already sent.');
    }
    setQueue(taskId, queue.filter((m) => m.id !== messageId));
  }

  function sendToPlan(work: () => void): void {
    try {
      work();
    } catch (err) {
      throw new RpcError('CONFLICT', err instanceof Error ? err.message : String(err));
    }
  }

  function runDueSchedules(): void {
    const now = new Date();
    for (const bot of store.listBots()) {
      if (!bot.schedule) continue;
      const due = checkSchedule(bot.schedule, store.getScheduleHandledAt(bot.id), now);
      // A busy bot keeps its start and gets it on a later tick.
      if (!due || (due === 'run' && getTaskActiveRunIds(bot.taskId).length > 0)) continue;
      store.markScheduleHandled(bot.id, now);
      if (due === 'skip') continue;
      try {
        startAuthorRun({
          taskId: bot.taskId,
          prompt: bot.schedule.prompt.trim() || DEFAULT_SCHEDULE_PROMPT,
        });
      } catch {
        // Nobody is watching a scheduled start, so leave the failure visible on the bot.
        const failed = store.updateTask(bot.taskId, { status: 'error' });
        if (failed) broadcast({ type: 'task.updated', task: failed });
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && !isAllowedOrigin(origin)) {
      sendJson(res, 403, {
        id: '',
        ok: false,
        error: { code: 'FORBIDDEN_ORIGIN', message: 'Origin is not allowed.' },
      });
      return;
    }

    setCorsHeaders(req, res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && reqUrl.pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        version: DAEMON_VERSION,
        nodeVersion: process.version,
        pid: process.pid,
        kumpanyaHome: store.kumpanyaHome,
      });
      return;
    }

    if (reqUrl.pathname === '/crew') {
      // Web pages always send an Origin on a POST. Agent CLIs do not.
      if (origin) return sendJson(res, 404, {});
      if (req.method !== 'POST') return sendJson(res, 405, {});
      try {
        const token = extractBearerToken(req.headers.authorization) ?? '';
        const reply = await team.handle(token, (await readJsonBody(req)) as object);
        if (reply.body) sendJson(res, reply.status, reply.body);
        else res.writeHead(reply.status).end();
      } catch {
        if (!res.headersSent) sendJson(res, 400, {});
      }
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/rpc') {
      const bearer = extractBearerToken(req.headers.authorization);
      if (!constantTimeTokenMatch(bearer, token)) {
        sendJson(res, 401, {
          id: '',
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Invalid or missing bearer token.' },
        } satisfies RpcResponse);
        return;
      }

      let requestId = '';
      try {
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          throw new RpcError('INVALID_REQUEST', 'RPC payload must be a JSON object.', 400);
        }

        const record = body as { id?: unknown; method?: unknown; params?: unknown };
        requestId = typeof record.id === 'string' ? record.id : '';

        if (typeof record.method !== 'string' || !Object.hasOwn(RpcParamSchemas, record.method)) {
          throw new RpcError(
            'METHOD_NOT_FOUND',
            `Unknown RPC method: ${String(record.method ?? '')}`,
            404,
          );
        }

        const method = record.method as RpcMethod;
        const schema = RpcParamSchemas[method];
        const rawParams = record.params === undefined ? {} : record.params;
        const parsed = schema.safeParse(rawParams);
        if (!parsed.success) {
          throw new RpcError(
            'INVALID_PARAMS',
            `Invalid params for ${method}: ${parsed.error.message}`,
            400,
          );
        }

        const result = await dispatchRpc(method, parsed.data as RpcMethodMap[typeof method]['params']);
        sendJson(res, 200, {
          id: requestId,
          ok: true,
          result,
        } satisfies RpcResponse);
      } catch (err) {
        if (err instanceof RpcError) {
          sendJson(res, err.httpStatus, {
            id: requestId,
            ok: false,
            error: { code: err.code, message: err.message },
          } satisfies RpcResponse);
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        sendJson(res, 200, {
          id: requestId,
          ok: false,
          error: { code: 'INTERNAL_ERROR', message },
        } satisfies RpcResponse);
      }
      return;
    }

    sendJson(res, 404, {
      id: '',
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Route not found.' },
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && !isAllowedOrigin(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    let reqUrl: URL;
    try {
      reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (reqUrl.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const queryToken = reqUrl.searchParams.get('token');
    if (!constantTimeTokenMatch(queryToken, token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('close', () => {
      clients.delete(ws);
    });
    ws.on('error', () => {
      clients.delete(ws);
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(listenPort, '127.0.0.1');
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to determine bound daemon port.');
  }
  crewUrl = `http://127.0.0.1:${addr.port}/crew`;

  removeOldPastedFiles(store.attachmentsDir);
  const scheduleTimer = setInterval(() => {
    runDueSchedules();
    // The limit may have been reset.
    if (store.listOrchestrations().some((o) => o.status === 'running' && o.quotaHold)) plans.next();
  }, SCHEDULE_TICK_MS);
  runDueSchedules();

  const close = (): Promise<void> => {
    if (closePromise) return closePromise;
    clearInterval(scheduleTimer);
    closePromise = (async () => {
      // Record interrupted runs as cancelled rather than failed.
      for (const id of processManager.activeRunIds()) {
        cancelledRunIds.add(id);
      }
      processManager.cancelAll();
      plans.stopChecks();
      const deadline = Date.now() + DISCARD_CANCEL_WAIT_MS;
      const activeIds = Array.from(runTaskIndex.keys());
      if (activeIds.length > 0) {
        await Promise.all(activeIds.map((id) => waitForRunExit(id, DISCARD_CANCEL_WAIT_MS)));
      }
      await plans.settle();
      // Planner and commit review processes are not linked to a task.
      while (processManager.activeRunIds().length > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }

      for (const client of clients) {
        try {
          client.close(1001, 'Daemon shutting down');
        } catch {
          // ignore
        }
      }
      clients.clear();

      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });

      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });

      store.close();
    })();
    return closePromise;
  };

  return {
    port: addr.port,
    token,
    close,
  };
}
