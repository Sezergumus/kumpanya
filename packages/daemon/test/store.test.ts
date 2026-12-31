import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_THEME_OPTIONS,
  isLightTime,
  deriveBotAvatarFromId,
  RpcParamSchemas,
  type AgentEvent,
  type BotAvatar,
} from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DaemonStore } from '../src/db/store.js';

describe('DaemonStore', () => {
  let tempDir: string;
  let store: DaemonStore;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-store-${crypto.randomUUID()}-`));
    store = new DaemonStore(tempDir);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates required directories and initializes SQLite state.db', () => {
    expect(fs.existsSync(path.join(tempDir, 'state.db'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'runs'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'wt'))).toBe(true);
  });

  it('supports project CRUD and idempotent re-add by path', () => {
    const p1 = store.addProject({ name: 'alpha', path: 'C:\\repo\\alpha', baseBranch: 'main' });
    expect(p1.id).toMatch(/^prj_/);
    expect(store.listProjects()).toHaveLength(1);

    const p2 = store.addProject({ name: 'alpha-renamed', path: 'C:\\repo\\alpha', baseBranch: 'develop' });
    expect(p2.id).toBe(p1.id);
    expect(p2.name).toBe('alpha-renamed');
    expect(p2.baseBranch).toBe('develop');
    expect(store.listProjects()).toHaveLength(1);

    expect(store.removeProject(p1.id)).toBe(true);
    expect(store.removeProject(p1.id)).toBe(false);
    expect(store.listProjects()).toHaveLength(0);
  });

  it('supports task, run, and verification CRUD with cascades', () => {
    const project = store.addProject({ name: 'demo', path: 'C:\\repo\\demo', baseBranch: 'main' });
    const task = store.createTask({
      projectId: project.id,
      title: 'Add auth middleware',
      provider: 'claude',
      branchName: 'kumpanya/add-auth-middleware',
      worktreePath: path.join(tempDir, 'wt', 'abcd1234', 'add-auth-middleware'),
      baseBranch: 'main',
      useWorktree: true,
    });

    expect(task.status).toBe('idle');
    expect(task.useWorktree).toBe(true);
    expect(store.listTasks(project.id)).toHaveLength(1);

    const updated = store.updateTask(task.id, {
      title: 'Refine auth middleware',
      sessionId: 'sess_123',
      status: 'waiting',
      diffAdded: 42,
      diffRemoved: 7,
      changedFilesCount: 3,
      latestVerifyVerdict: 'concerns',
    });
    expect(updated?.title).toBe('Refine auth middleware');
    expect(updated?.sessionId).toBe('sess_123');
    expect(updated?.diffAdded).toBe(42);
    expect(updated?.latestVerifyVerdict).toBe('concerns');

    const run = store.createRun({
      taskId: task.id,
      kind: 'author',
      provider: 'claude',
      prompt: 'Implement auth',
    });
    expect(run.status).toBe('running');

    const completedRun = store.updateRun(run.id, {
      status: 'success',
      exitCode: 0,
      costUsd: 0.05,
      completedAt: new Date(Date.parse(run.startedAt) + 1200).toISOString(),
    });
    expect(completedRun?.status).toBe('success');
    expect(completedRun?.exitCode).toBe(0);
    expect(completedRun?.durationMs).toBe(1200);
    expect(store.listRuns(task.id)).toHaveLength(1);

    const verification = store.createVerification({
      taskId: task.id,
      runId: run.id,
      authorProvider: 'claude',
      verifierProvider: 'codex',
      verdict: 'concerns',
      summary: 'Missing edge-case check',
      issues: [
        {
          severity: 'minor',
          file: 'src/auth.ts',
          line: 12,
          title: 'Empty header handling',
          detail: 'Should reject whitespace-only tokens.',
        },
      ],
      mutatedWorktree: false,
    });
    expect(verification.mutatedWorktree).toBe(false);
    expect(store.listVerifications(task.id)).toHaveLength(1);

    const event: AgentEvent = {
      seq: 1,
      ts: new Date().toISOString(),
      runId: run.id,
      taskId: task.id,
      provider: 'claude',
      type: 'text.completed',
      messageId: 'msg_1',
      text: 'Done',
    };
    store.runLog.append(run.id, event);
    const logPath = store.runLog.getLogPath(run.id);
    expect(fs.existsSync(logPath)).toBe(true);

    expect(store.deleteTask(task.id)).toBe(true);
    expect(store.listRuns(task.id)).toHaveLength(0);
    expect(store.listVerifications(task.id)).toHaveLength(0);
    expect(fs.existsSync(logPath)).toBe(false);
  });

  it('appends and replays JSONL run logs safely even with truncated trailing lines', () => {
    const runId = 'run_test-123';
    const e1: AgentEvent = {
      seq: 1,
      ts: '2026-01-01T00:00:00.000Z',
      runId,
      taskId: 'tsk_1',
      provider: 'codex',
      type: 'turn.started',
      turnIndex: 0,
    };
    const e2: AgentEvent = {
      seq: 2,
      ts: '2026-01-01T00:00:01.000Z',
      runId,
      taskId: 'tsk_1',
      provider: 'codex',
      type: 'text.delta',
      messageId: 'm1',
      delta: 'hello',
    };

    store.runLog.append(runId, e1);
    store.runLog.append(runId, e2);
    // Simulate a crash leaving a blank and truncated trailing line.
    fs.appendFileSync(store.runLog.getLogPath(runId), '\n{"seq":3,"truncated\n', 'utf8');

    const replayed = store.runLog.read(runId);
    expect(replayed).toEqual([e1, e2]);
    expect(store.runLog.read('run_missing')).toEqual([]);
  });

  it('rejects path traversal run IDs in JsonlRunLog', () => {
    expect(() => store.runLog.getLogPath('../secret')).toThrow(/Invalid runId/);
    expect(() => store.runLog.getLogPath('a/b')).toThrow(/Invalid runId/);
  });

  it('marks stale running runs and tasks on startup recovery', () => {
    const project = store.addProject({ name: 'p', path: 'C:\\repo\\p', baseBranch: 'main' });
    const task = store.createTask({
      projectId: project.id,
      title: 'Stale task',
      provider: 'agy',
      branchName: 'kumpanya/stale',
      worktreePath: tempDir,
      baseBranch: 'main',
      useWorktree: false,
      status: 'running',
    });
    const run = store.createRun({
      taskId: task.id,
      kind: 'author',
      provider: 'agy',
      prompt: 'Run',
      status: 'running',
    });

    expect(store.markStaleRunsCancelled()).toBe(1);
    expect(store.getRun(run.id)?.status).toBe('cancelled');
    expect(store.getTask(task.id)?.status).toBe('waiting');
  });

  it('persists and merges settings including clearing CLI overrides', () => {
    const initial = store.getSettings();
    expect(initial).toEqual({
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
    });

    const updated = store.updateSettings({
      lightTheme: 'dark',
      defaultProvider: 'codex',
      worktreeRoot: 'D:\\kumpanya-wt',
      cliOverrides: { claude: 'C:\\bin\\claude.exe', codex: 'C:\\bin\\codex.exe' },
    });
    expect(updated.lightTheme).toBe('dark');
    expect(updated.defaultProvider).toBe('codex');
    expect(updated.worktreeRoot).toBe('D:\\kumpanya-wt');
    expect(updated.cliOverrides.claude).toBe('C:\\bin\\claude.exe');

    const cleared = store.updateSettings({
      worktreeRoot: '',
      cliOverrides: { claude: '' },
    });
    expect(cleared.worktreeRoot).toBeUndefined();
    expect(cleared.cliOverrides.claude).toBeUndefined();
    expect(cleared.cliOverrides.codex).toBe('C:\\bin\\codex.exe');

    store.updateSettings({ hiddenParts: ['usageBar', 'bots'] });
    store.updateSettings({ lightTheme: 'light' });
    expect(store.getSettings().hiddenParts).toEqual(['usageBar', 'bots']);
    expect(store.updateSettings({ hiddenParts: [] }).hiddenParts).toEqual([]);
  });

  it('keeps theme options and refuses values that are not colors', () => {
    const themeOptions = { ...DEFAULT_THEME_OPTIONS, accent: '#7a5bd0', picture: 'own' as const, chatStrength: 30 };
    store.updateSettings({ darkTheme: 'alps', themeOptions });
    store.updateSettings({ notifications: false });
    expect(store.getSettings()).toMatchObject({ lightTheme: 'light', darkTheme: 'alps', themeOptions });

    const schema = RpcParamSchemas['settings.update'];
    expect(schema.safeParse({ lightTheme: 'alps', themeOptions }).success).toBe(true);
    expect(schema.safeParse({ darkTheme: 'unknown' }).success).toBe(false);
    // Options saved before there was a motion switch.
    const { motion: _motion, ...older } = themeOptions;
    expect(schema.parse({ themeOptions: older }).themeOptions?.motion).toBe(true);
    const { mode: _mode, ...oldest } = older;
    expect(schema.parse({ themeOptions: oldest }).themeOptions?.mode).toBe('system');
    expect(schema.safeParse({ themeOptions: { ...themeOptions, darkFrom: '25:00' } }).success).toBe(false);
    expect(schema.safeParse({ themeOptions: { ...themeOptions, mode: 'dusk' } }).success).toBe(false);
    expect(schema.safeParse({ themeOptions: { ...themeOptions, accent: 'red;}' } }).success).toBe(false);
  });

  it('keeps the theme from when there was one for both', () => {
    store.updateSettings({ notifications: true });
    const db = new DatabaseSync(path.join(tempDir, 'state.db'));
    const { value_json } = db.prepare("SELECT value_json FROM settings WHERE key = 'app'").get() as { value_json: string };
    const { lightTheme: _light, darkTheme: _dark, ...old } = JSON.parse(value_json);
    db.prepare("UPDATE settings SET value_json = ? WHERE key = 'app'").run(JSON.stringify({ ...old, theme: 'orbit' }));
    db.close();
    expect(store.getSettings()).toMatchObject({ lightTheme: 'orbit', darkTheme: 'orbit' });
  });

  it('knows which part of the day is light', () => {
    const isLight = (time: string) => isLightTime(time, '07:00', '19:00');
    expect(['06:59', '07:00', '18:59', '19:00', '00:00'].map(isLight)).toEqual([false, true, true, false, false]);
    // Light over midnight, for somebody who works at night.
    const isLightAtNight = (time: string) => isLightTime(time, '20:00', '04:00');
    expect(['19:59', '20:00', '03:59', '04:00'].map(isLightAtNight)).toEqual([false, true, true, false]);
  });

  it('accepts partial provider maps from the settings form and clears blank values', () => {
    store.updateSettings({
      worktreeRoot: 'D:\\kumpanya-wt',
      cliOverrides: { claude: 'C:\\bin\\claude.exe' },
    });

    const schema = RpcParamSchemas['settings.update'];
    expect(schema.safeParse({ darkTheme: 'dark', cliOverrides: {} }).success).toBe(true);
    expect(schema.safeParse({ defaultModels: { codex: 'some-model' } }).success).toBe(true);
    expect(schema.safeParse({ cliOverrides: { unknown: 'x' } }).success).toBe(false);

    const patch = schema.parse({
      worktreeRoot: '',
      cliOverrides: { claude: '', codex: 'C:\\bin\\codex.exe' },
    });
    const saved = store.updateSettings(patch);
    expect(saved.worktreeRoot).toBeUndefined();
    expect(saved.cliOverrides).toEqual({ codex: 'C:\\bin\\codex.exe' });
  });

  it('lists task verifications oldest first so the last one is the latest', () => {
    const task = store.createTask({
      projectId: null,
      kind: 'chat',
      title: 'Ordering',
      provider: 'claude',
      branchName: '',
      worktreePath: tempDir,
      baseBranch: '',
      useWorktree: false,
    });
    const ids = ['first', 'second', 'third'].map((summary) => {
      const run = store.createRun({
        taskId: task.id,
        kind: 'verify',
        provider: 'codex',
        prompt: summary,
        status: 'success',
      });
      return store.createVerification({
        taskId: task.id,
        runId: run.id,
        authorProvider: 'claude',
        verifierProvider: 'codex',
        verdict: 'pass',
        summary,
        issues: [],
        mutatedWorktree: false,
      }).id;
    });
    expect(store.listVerifications(task.id).map((v) => v.id)).toEqual(ids);
  });

  it('supports no-project chat tasks, bot CRUD with BOT.md sync, and commit verifications', () => {
    const chat = store.createTask({
      projectId: null,
      kind: 'chat',
      permissionMode: 'plan',
      title: 'Quick question',
      provider: 'claude',
      branchName: '',
      worktreePath: store.scratchDir,
      baseBranch: '',
      useWorktree: false,
    });
    expect(chat.projectId).toBeNull();
    expect(chat.kind).toBe('chat');
    expect(chat.permissionMode).toBe('plan');
    expect(store.listTasks(null, 'chat')).toHaveLength(1);

    const updatedChat = store.updateTask(chat.id, { permissionMode: 'turbo' });
    expect(updatedChat?.permissionMode).toBe('turbo');

    const { bot, task: botTask } = store.createBot({
      name: 'Commit Reviewer',
      role: 'Code review specialist',
      instructions: 'Focus on edge cases and regressions.',
      provider: 'codex',
      permissionMode: 'plan',
      projectId: null,
      worktreePath: '',
    });
    expect(bot.slug).toBe('commit-reviewer');
    expect(botTask.kind).toBe('bot');
    expect(botTask.botId).toBe(bot.id);
    expect(fs.readFileSync(store.getBotInstructionsPath(bot.slug), 'utf8')).toContain(
      'Focus on edge cases',
    );

    const updated = store.updateBot(bot.id, {
      instructions: 'Also check security issues.',
      permissionMode: 'auto',
    });
    expect(updated?.bot.permissionMode).toBe('auto');
    expect(updated?.task.permissionMode).toBe('auto');
    expect(fs.readFileSync(store.getBotInstructionsPath(bot.slug), 'utf8')).toContain(
      'security issues',
    );

    const project = store.addProject({ name: 'demo', path: 'C:\\repo\\demo', baseBranch: 'main' });
    const verifyRun = store.createRun({
      taskId: null,
      kind: 'verify',
      provider: 'codex',
      prompt: 'Review commit abc123',
      status: 'success',
    });
    const commitVer = store.createVerification({
      taskId: null,
      projectId: project.id,
      commitHash: 'abc1234567890',
      commitSubject: 'feat: sample commit',
      runId: verifyRun.id,
      authorProvider: 'codex',
      verifierProvider: 'codex',
      verdict: 'concerns',
      summary: 'One minor edge case.',
      issues: [{ severity: 'minor', title: 'Null check', detail: 'Check empty input.' }],
      mutatedWorktree: false,
    });
    expect(commitVer.taskId).toBeNull();
    expect(commitVer.commitHash).toBe('abc1234567890');
    expect(store.listCommitVerifications(project.id, 'abc1234567890')).toHaveLength(1);

    const del = store.deleteBot(bot.id);
    expect(del.deleted).toBe(true);
    expect(store.getBot(bot.id)).toBeUndefined();
    expect(fs.existsSync(store.getBotDir(bot.slug))).toBe(false);
  });

  it('persists model fields and orchestrations CRUD with task lookup', () => {
    const project = store.addProject({ name: 'orc-demo', path: 'C:\\repo\\orc', baseBranch: 'main' });
    const task = store.createTask({
      projectId: project.id,
      kind: 'workspace',
      provider: 'claude',
      model: 'opus',
      title: 'Lead worker',
      branchName: 'kumpanya/lead',
      worktreePath: tempDir,
      baseBranch: 'main',
      useWorktree: true,
    });
    expect(task.model).toBe('opus');

    const orch = store.createOrchestration({
      projectId: project.id,
      title: 'Auth split',
      goal: 'Split backend and frontend auth changes',
      plannerProvider: 'claude',
      plannerModel: 'opus',
      status: 'awaiting_approval',
      subtasks: [
        {
          id: 'sub_1',
          title: 'Backend',
          ownedPaths: ['src/api/**'],
          prompt: 'Update API',
          provider: 'codex',
          model: 'gpt-5.4',
          permissionMode: 'auto',
          taskId: task.id,
          status: 'running',
        },
      ],
    });
    expect(orch.plannerModel).toBe('opus');
    expect(store.listOrchestrations(project.id)).toHaveLength(1);
    expect(store.getOrchestrationByTaskId(task.id)?.id).toBe(orch.id);

    const updated = store.updateOrchestration(orch.id, { status: 'completed' });
    expect(updated?.status).toBe('completed');
    expect(store.deleteOrchestration(orch.id)).toBe(true);
    expect(store.listOrchestrations(project.id)).toHaveLength(0);
  });

  it('persists explicit and derived bot avatars across create and update', () => {
    const customAvatar: BotAvatar = {
      body: 'fluff',
      eyes: 'three',
      head: 'feelers',
      mouth: 'fang',
      color: '#9c89d8',
    };

    const { bot: explicitBot } = store.createBot({
      name: 'Glorp',
      role: 'Reviewer',
      instructions: 'Inspect carefully.',
      provider: 'claude',
      permissionMode: 'plan',
      projectId: null,
      avatar: customAvatar,
      worktreePath: '',
    });
    expect(explicitBot.avatar).toEqual(customAvatar);

    const { bot: defaultBot } = store.createBot({
      name: 'Snorp',
      role: 'Helper',
      instructions: 'Help out.',
      provider: 'codex',
      permissionMode: 'plan',
      projectId: null,
      worktreePath: '',
    });
    expect(defaultBot.avatar).toEqual(deriveBotAvatarFromId(defaultBot.id));

    const updatedSame = store.updateBot(explicitBot.id, { role: 'Lead Reviewer' });
    expect(updatedSame?.bot.avatar).toEqual(customAvatar);

    const nextAvatar: BotAvatar = {
      body: 'pear',
      eyes: 'dots',
      head: 'ears',
      mouth: 'oh',
      color: '#62b0ab',
    };
    const updatedAvatar = store.updateBot(explicitBot.id, { avatar: nextAvatar });
    expect(updatedAvatar?.bot.avatar).toEqual(nextAvatar);

    expect(
      RpcParamSchemas['bot.create'].safeParse({
        name: 'Test',
        instructions: 'Hi',
        provider: 'claude',
        avatar: customAvatar,
      }).success,
    ).toBe(true);
    expect(
      RpcParamSchemas['bot.create'].safeParse({
        name: 'Test',
        instructions: 'Hi',
        provider: 'claude',
        avatar: { ...customAvatar, color: '#000000' },
      }).success,
    ).toBe(false);
    expect(
      RpcParamSchemas['bot.update'].safeParse({
        botId: explicitBot.id,
        avatar: { ...customAvatar, body: 'triangle' },
      }).success,
    ).toBe(false);
  });

  it('migrates old bots table without avatar_json column and preserves data', () => {
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), `kumpanya-legacy-${crypto.randomUUID()}-`));
    try {
      const legacyDb = new DatabaseSync(path.join(legacyDir, 'state.db'));
      legacyDb.exec(`
        CREATE TABLE projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          path TEXT NOT NULL UNIQUE,
          base_branch TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_opened_at TEXT NOT NULL
        );
        CREATE TABLE tasks (
          id TEXT PRIMARY KEY,
          project_id TEXT,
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
        CREATE TABLE bots (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT '',
          instructions TEXT NOT NULL,
          provider TEXT NOT NULL,
          permission_mode TEXT NOT NULL DEFAULT 'plan',
          project_id TEXT,
          task_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO bots (
          id, slug, name, role, instructions, provider, permission_mode, project_id, task_id, created_at, updated_at
        ) VALUES (
          'bot_legacy_1', 'legacy-bot', 'Legacy Bot', 'Old role', 'Keep me.', 'claude', 'plan', NULL, 'tsk_legacy_1',
          '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z'
        );
      `);
      legacyDb.close();

      const migrated = new DaemonStore(legacyDir);
      try {
        const bot = migrated.getBot('bot_legacy_1');
        expect(bot).toBeDefined();
        expect(bot?.name).toBe('Legacy Bot');
        expect(bot?.role).toBe('Old role');
        expect(bot?.instructions).toBe('Keep me.');
        expect(bot?.avatar).toEqual(deriveBotAvatarFromId('bot_legacy_1'));
      } finally {
        migrated.close();
      }
    } finally {
      fs.rmSync(legacyDir, { recursive: true, force: true });
    }
  });

  it('falls back to deterministic avatar when stored avatar_json is corrupt or invalid', () => {
    const { bot: created } = store.createBot({
      name: 'Corrupt',
      role: 'Tester',
      instructions: 'Stay safe.',
      provider: 'claude',
      permissionMode: 'plan',
      projectId: null,
      worktreePath: '',
    });

    const rawDb = new DatabaseSync(store.dbPath);
    try {
      rawDb.prepare('UPDATE bots SET avatar_json = ? WHERE id = ?').run('{not-json', created.id);
      expect(store.getBot(created.id)?.avatar).toEqual(deriveBotAvatarFromId(created.id));

      rawDb
        .prepare('UPDATE bots SET avatar_json = ? WHERE id = ?')
        .run(JSON.stringify({ body: 'round', eyes: 'four', head: 'none', mouth: 'smile', color: '#74b07c' }), created.id);
      expect(store.getBot(created.id)?.avatar).toEqual(deriveBotAvatarFromId(created.id));
    } finally {
      rawDb.close();
    }
  });
});
