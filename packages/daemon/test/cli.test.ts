import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentEvent, DiffResult } from '@kumpanya/protocol';
import { describe, expect, it } from 'vitest';
import {
  buildOrchestrationPlanPrompt,
  buildVerifyPrompt,
  getAdapter,
  listAdapters,
  parseOrchestrationPlan,
  parseVerifyOutput,
  VERIFICATION_JSON_SCHEMA,
} from '../src/cli/adapters/index.js';
import { allowOneCommand } from '../src/cli/adapters/agy.js';
import type { AdapterParserContext } from '../src/cli/adapters/types.js';
import { RunProcessManager } from '../src/cli/process.js';
import {
  parseAgyModelsOutput,
  parseClaudeCatalogJson,
  parseClaudeHelpAliases,
  parseCodexModelsCacheJson,
  parseCopilotHelpConfig,
  parseOpencodeModelsOutput,
} from '../src/cli/models.js';
import {
  parseAgyUsageJson,
  parseClaudeUsageJson,
  parseCodexRolloutRateLimits,
  parseOpencodeStatsJson,
} from '../src/cli/usage.js';
import { resolveExecutable, unwrapWindowsCmd } from '../src/cli/resolve.js';

function createCtx(provider: AdapterParserContext['provider']): AdapterParserContext {
  let seq = 0;
  return {
    runId: 'run-1',
    taskId: 'task-1',
    provider,
    nextSeq: () => ++seq,
    now: () => '2026-12-28T00:00:00.000Z',
  };
}

function collectLines(
  provider: AdapterParserContext['provider'],
  lines: string[],
): AgentEvent[] {
  const parser = getAdapter(provider).createParser(createCtx(provider));
  const events: AgentEvent[] = [];
  for (const line of lines) {
    events.push(...parser.pushLine(line));
  }
  events.push(...parser.flush());
  return events;
}

describe('unwrapWindowsCmd', () => {
  const CLAUDE_CMD = [
    '@ECHO off',
    'GOTO start',
    ':find_dp0',
    'SET dp0=%~dp0',
    'EXIT /b',
    ':start',
    'SETLOCAL',
    'CALL :find_dp0',
    '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*',
  ].join('\r\n');

  const GEMINI_CMD = [
    '@ECHO off',
    'GOTO start',
    ':find_dp0',
    'SET dp0=%~dp0',
    'EXIT /b',
    ':start',
    'SETLOCAL',
    'CALL :find_dp0',
    'IF EXIST "%dp0%\\node.exe" (',
    '  SET "_prog=%dp0%\\node.exe"',
    ') ELSE (',
    '  SET "_prog=node"',
    '  SET PATHEXT=%PATHEXT:;.JS;=;%',
    ')',
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js" %*',
  ].join('\r\n');

  it('unwraps a native .exe wrapper (claude.cmd)', () => {
    const cmdPath = 'C:\\nvm4w\\nodejs\\claude.cmd';
    const expectedExe =
      'C:\\nvm4w\\nodejs\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe';

    const resolved = unwrapWindowsCmd(
      cmdPath,
      CLAUDE_CMD,
      (p) => p === expectedExe,
      () => null,
    );

    expect(resolved).toEqual({
      command: expectedExe,
      prefixArgs: [],
      originalPath: cmdPath,
    });
  });

  it('unwraps a node JS wrapper (gemini.cmd) preferring sibling node.exe', () => {
    const cmdPath = 'C:\\nvm4w\\nodejs\\gemini.cmd';
    const siblingNode = 'C:\\nvm4w\\nodejs\\node.exe';
    const expectedJs =
      'C:\\nvm4w\\nodejs\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js';

    const resolved = unwrapWindowsCmd(
      cmdPath,
      GEMINI_CMD,
      (p) => p === siblingNode || p === expectedJs,
      () => 'C:\\other\\node.exe',
    );

    expect(resolved).toEqual({
      command: siblingNode,
      prefixArgs: [expectedJs],
      originalPath: cmdPath,
    });
  });

  it('unwraps a node JS wrapper falling back to system node.exe', () => {
    const cmdPath = 'C:\\Users\\dev\\AppData\\Roaming\\npm\\copilot.cmd';
    const systemNode = 'C:\\Program Files\\nodejs\\node.exe';
    const expectedJs =
      'C:\\Users\\dev\\AppData\\Roaming\\npm\\node_modules\\@github\\copilot\\npm-loader.js';
    const copilotCmd = GEMINI_CMD.replace(
      '@google\\gemini-cli\\bundle\\gemini.js',
      '@github\\copilot\\npm-loader.js',
    );

    const resolved = unwrapWindowsCmd(
      cmdPath,
      copilotCmd,
      (p) => p === expectedJs || p === systemNode,
      () => systemNode,
    );

    expect(resolved).toEqual({
      command: systemNode,
      prefixArgs: [expectedJs],
      originalPath: cmdPath,
    });
  });

  it('returns null when wrapped target file does not exist', () => {
    const resolved = unwrapWindowsCmd(
      'C:\\nvm4w\\nodejs\\claude.cmd',
      CLAUDE_CMD,
      () => false,
      () => 'C:\\nvm4w\\nodejs\\node.exe',
    );
    expect(resolved).toBeNull();
  });

  it('returns null for node wrapper when no node executable is available', () => {
    const cmdPath = 'C:\\nvm4w\\nodejs\\gemini.cmd';
    const expectedJs =
      'C:\\nvm4w\\nodejs\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js';

    const resolved = unwrapWindowsCmd(
      cmdPath,
      GEMINI_CMD,
      (p) => p === expectedJs,
      () => null,
    );
    expect(resolved).toBeNull();
  });

  it('handles quoted absolute .exe path without %dp0%', () => {
    const cmdPath = 'C:\\shims\\tool.cmd';
    const exePath = 'C:\\Program Files\\Tool\\tool.exe';
    const contents = '@echo off\r\n"C:\\Program Files\\Tool\\tool.exe" %*\r\n';

    const resolved = unwrapWindowsCmd(
      cmdPath,
      contents,
      (p) => p === exePath,
      () => null,
    );
    expect(resolved).toEqual({
      command: exePath,
      prefixArgs: [],
      originalPath: cmdPath,
    });
  });
  it.runIf(process.platform === 'win32')('rejects .ps1 override paths on Windows', () => {
    expect(resolveExecutable('claude', 'C:\\nvm4w\\nodejs\\claude.ps1')).toBeNull();
  });
});

describe('adapters registry', () => {
  it('registers all 5 providers', () => {
    const ids = listAdapters().map((a) => a.id);
    expect(ids).toEqual(['claude', 'codex', 'agy', 'opencode', 'copilot']);
  });
});

describe('claude adapter', () => {
  const adapter = getAdapter('claude');

  it('builds run and verify specs with stdinPrompt and read-only verify flags', () => {
    const runSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Fix the bug',
      permissionMode: 'auto',
      sessionId: 'sess-42',
    });
    expect(runSpec.binName).toBe('claude');
    expect(runSpec.stdinPrompt).toBe('Fix the bug');
    expect(runSpec.args).toContain('--include-partial-messages');
    expect(runSpec.args).toContain('--permission-prompts');
    expect(runSpec.args).toContain('none');
    expect(runSpec.args).toContain('acceptEdits');
    expect(runSpec.args).toContain('--resume');
    expect(runSpec.args).toContain('sess-42');

    const turboSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Run tests',
      permissionMode: 'turbo',
    });
    expect(turboSpec.args).toContain('bypassPermissions');
    expect(turboSpec.args).toContain('--allow-dangerously-skip-permissions');

    const planSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Inspect',
      permissionMode: 'plan',
    });
    expect(planSpec.args).toContain('plan');
    expect(planSpec.args).toContain('--restricted');

    const verifySpec = adapter.buildVerifySpec({
      cwd: 'C:\\repo',
      prompt: 'Verify diff',
      schemaJson: '{"type":"object"}',
    });
    expect(verifySpec.stdinPrompt).toBe('Verify diff');
    expect(verifySpec.args).toContain('--permission-mode');
    expect(verifySpec.args).toContain('plan');
    expect(verifySpec.args).toContain('--restricted');
    expect(verifySpec.args).toContain('--no-session-persistence');
    expect(verifySpec.args).toContain('--json-schema');
    expect(verifySpec.args).toContain('{"type":"object"}');
  });

  it('deduplicates streamed deltas against assistant message, pairs tools, and reports cost', () => {
    const events = collectLines('claude', [
      'non-json startup banner',
      JSON.stringify({
        type: 'system',
        subtype: 'init',
        session_id: 'claude-sess-1',
        model: 'claude-sonnet-4-6',
        cwd: 'C:\\repo',
      }),
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'message_start',
          message: { id: 'msg-1' },
        },
      }),
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        },
      }),
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Hello ' },
        },
      }),
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'world!' },
        },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          id: 'msg-1',
          content: [
            { type: 'text', text: 'Hello world!' },
            {
              type: 'tool_use',
              id: 'toolu_1',
              name: 'Bash',
              input: { command: 'echo hi' },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_1',
              content: 'hi',
              is_error: false,
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        session_id: 'claude-sess-1',
        result: 'Hello world!',
        is_error: false,
        total_cost_usd: 0.042,
        duration_ms: 1500,
        usage: {
          input_tokens: 120,
          cache_read_input_tokens: 30,
          output_tokens: 45,
        },
      }),
    ]);

    expect(events.some((e) => e.type === 'stderr.line')).toBe(true);
    expect(events.find((e) => e.type === 'session.started')).toMatchObject({
      sessionId: 'claude-sess-1',
      model: 'claude-sonnet-4-6',
    });

    const deltas = events
      .filter((e): e is Extract<AgentEvent, { type: 'text.delta' }> => e.type === 'text.delta')
      .map((e) => e.delta);
    // Must only contain the streamed chunks, NOT a duplicate full assistant text!
    expect(deltas).toEqual(['Hello ', 'world!']);

    const completedTexts = events.filter(
      (e): e is Extract<AgentEvent, { type: 'text.completed' }> => e.type === 'text.completed',
    );
    expect(completedTexts).toHaveLength(1);
    expect(completedTexts[0]?.text).toBe('Hello world!');

    expect(events.find((e) => e.type === 'tool.started')).toMatchObject({
      callId: 'toolu_1',
      toolName: 'Bash',
      kind: 'shell',
    });
    expect(events.find((e) => e.type === 'tool.completed')).toMatchObject({
      callId: 'toolu_1',
      toolName: 'Bash',
      status: 'ok',
      output: 'hi',
    });
    expect(events.find((e) => e.type === 'usage.reported')).toMatchObject({
      inputTokens: 120,
      cachedInputTokens: 30,
      outputTokens: 45,
      costUsd: 0.042,
    });
    expect(events.find((e) => e.type === 'run.completed')).toMatchObject({
      status: 'success',
      exitCode: 0,
      finalText: 'Hello world!',
      sessionId: 'claude-sess-1',
    });
  });
});

describe('codex adapter', () => {
  const adapter = getAdapter('codex');

  it('never uses removed --full-auto flag and handles resume/verify specs properly', () => {
    const freshSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Implement feature',
      permissionMode: 'auto',
    });
    expect(freshSpec.args).not.toContain('--full-auto');
    expect(freshSpec.args).not.toContain('-s');
    expect(freshSpec.args).not.toContain('--sandbox');
    expect(freshSpec.args).toContain('--skip-git-repo-check');
    expect(freshSpec.args).toContain('-C');
    expect(freshSpec.args).toContain('--approve-for-me');
    expect(freshSpec.args[freshSpec.args.length - 1]).toBe('-');
    expect(freshSpec.stdinPrompt).toBe('Implement feature');

    const turboSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Full run',
      permissionMode: 'turbo',
    });
    expect(turboSpec.args).toContain('--skip-git-repo-check');
    expect(turboSpec.args).toContain('--dangerously-bypass-approvals-and-sandbox');
    expect(turboSpec.args).not.toContain('-s');
    expect(turboSpec.args).not.toContain('--approve-for-me');

    const planSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Read only',
      permissionMode: 'plan',
    });
    expect(planSpec.args).toContain('--skip-git-repo-check');
    expect(planSpec.args).toContain('-s');
    expect(planSpec.args).toContain('read-only');
    expect(planSpec.args).not.toContain('--approve-for-me');

    const resumeSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Follow up',
      sessionId: 'thread-99',
      permissionMode: 'plan',
    });
    expect(resumeSpec.args).not.toContain('--full-auto');
    expect(resumeSpec.args).not.toContain('-C');
    expect(resumeSpec.args).not.toContain('-s');
    expect(resumeSpec.args).toContain('--skip-git-repo-check');
    expect(resumeSpec.args).toContain('resume');
    expect(resumeSpec.args).toContain('thread-99');
    expect(resumeSpec.args).toContain('sandbox_mode="read-only"');

    const resumeTurboSpec = adapter.buildRunSpec({
      cwd: 'C:\\repo',
      prompt: 'Follow up turbo',
      sessionId: 'thread-99',
      permissionMode: 'turbo',
    });
    expect(resumeTurboSpec.args).toContain('--skip-git-repo-check');
    expect(resumeTurboSpec.args).toContain('--dangerously-bypass-approvals-and-sandbox');
    expect(resumeTurboSpec.args).not.toContain('-C');
    expect(resumeTurboSpec.args).not.toContain('-s');

    const verifySpec = adapter.buildVerifySpec({
      cwd: 'C:\\repo',
      prompt: 'Review changes',
    });
    expect(verifySpec.args).not.toContain('--full-auto');
    expect(verifySpec.args).toContain('--skip-git-repo-check');
    expect(verifySpec.args).toContain('read-only');
    expect(verifySpec.args).toContain('--ephemeral');
  });

  it('parses thread, command_execution, file_change, agent_message, and turn.completed', () => {
    const events = collectLines('codex', [
      JSON.stringify({ type: 'thread.started', thread_id: 'thread-123' }),
      JSON.stringify({ type: 'turn.started' }),
      JSON.stringify({
        type: 'item.started',
        item: {
          id: 'cmd-1',
          type: 'command_execution',
          command: 'git status',
          status: 'in_progress',
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'cmd-1',
          type: 'command_execution',
          command: 'git status',
          aggregated_output: 'clean',
          exit_code: 0,
          status: 'completed',
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'fc-1',
          type: 'file_change',
          changes: [{ path: 'src/index.ts', kind: 'update' }],
          status: 'completed',
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'msg-1',
          type: 'agent_message',
          text: 'All done.',
        },
      }),
      JSON.stringify({
        type: 'turn.completed',
        usage: {
          input_tokens: 500,
          cached_input_tokens: 200,
          output_tokens: 80,
        },
      }),
    ]);

    expect(events.find((e) => e.type === 'session.started')).toMatchObject({
      sessionId: 'thread-123',
    });
    expect(events.find((e) => e.type === 'turn.started')).toMatchObject({
      turnIndex: 0,
    });
    expect(
      events.find((e) => e.type === 'tool.completed' && e.callId === 'cmd-1'),
    ).toMatchObject({
      toolName: 'shell',
      status: 'ok',
      output: 'clean',
      exitCode: 0,
    });
    expect(
      events.find((e) => e.type === 'tool.completed' && e.callId === 'fc-1'),
    ).toMatchObject({
      toolName: 'file_change',
      status: 'ok',
      changedFiles: [{ path: 'src/index.ts', kind: 'update' }],
    });
    expect(events.find((e) => e.type === 'text.completed')).toMatchObject({
      messageId: 'msg-1',
      text: 'All done.',
    });
    expect(events.find((e) => e.type === 'usage.reported')).toMatchObject({
      inputTokens: 500,
      cachedInputTokens: 200,
      outputTokens: 80,
    });
  });
});

describe('agy adapter', () => {
  const adapter = getAdapter('agy');

  it('maps permission modes, model, resume, and verify schema flags', () => {
    const autoSpec = adapter.buildRunSpec({
      cwd: '.',
      prompt: 'hi',
      permissionMode: 'auto',
      model: 'gemini-4-neon-high',
      sessionId: 'conv-1',
    });
    expect(autoSpec.binName).toBe('agy');
    expect(autoSpec.args).not.toContain('-p');
    // The dash would be the prompt.
    expect(autoSpec.args).not.toContain('--print');
    expect(autoSpec.stdinPrompt).toMatch(/^hi\n/);
    expect(autoSpec.args).toEqual(
      expect.arrayContaining([
        '--output-format',
        'stream-json',
        '--mode',
        'accept-edits',
        '--model',
        'gemini-4-neon-high',
        '--resume',
        'conv-1',
      ]),
    );
    expect(
      adapter.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode: 'turbo' }).args,
    ).toContain('--dangerously-skip-permissions');
    expect(
      adapter.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode: 'plan' }).args,
    ).toEqual(expect.arrayContaining(['--mode', 'plan']));

    const verifySpec = adapter.buildVerifySpec({
      cwd: '.',
      prompt: 'verify',
      model: 'gemini-4-carbon-high',
      schemaJson: VERIFICATION_JSON_SCHEMA,
    });
    expect(verifySpec.args).not.toContain('-p');
    expect(verifySpec.args).not.toContain('--print');
    expect(verifySpec.stdinPrompt).toMatch(/^verify\n/);
    expect(verifySpec.args).toEqual(
      expect.arrayContaining([
        '--output-format',
        'stream-json',
        '--mode',
        'plan',
        '--model',
        'gemini-4-carbon-high',
        '--json-schema',
        VERIFICATION_JSON_SCHEMA,
      ]),
    );
  });

  it('counts a step once although it comes with every state', () => {
    const step = (state: string) =>
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 4,
          state,
          step_type: 'tool',
          tool_name: 'write_file',
          tool_info: { name: 'write_file', parameters: { Path: 'a.txt' } },
        },
      });
    const events = collectLines('agy', [step('ACTIVE'), step('DONE')]);
    expect(events).toMatchObject([
      { type: 'tool.started', callId: 'agy-step-4', input: { Path: 'a.txt' } },
      { type: 'tool.completed', callId: 'agy-step-4', status: 'ok' },
    ]);
  });

  it('fails a run that a denied command ended without an answer', () => {
    const step = JSON.stringify({
      event: 'step_update',
      step_update: {
        step_index: 3,
        state: 'ERROR',
        tool_info: {
          name: 'run_command',
          parameters: { CommandLine: 'Get-ChildItem' },
          error: { type: 'TOOL_ERROR', message: 'permission check failed: user denied permission' },
        },
      },
    });
    const result = (response: string) =>
      JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response } });

    const denied = collectLines('agy', [step, result('')]);
    expect(denied.find((e) => e.type === 'error')).toMatchObject({
      severity: 'fatal',
      code: 'COMMAND_NOT_ALLOWED',
      command: 'Get-ChildItem',
    });
    expect(denied.find((e) => e.type === 'tool.completed')).toMatchObject({ status: 'denied' });
    expect(denied.at(-1)).toMatchObject({ type: 'run.completed', status: 'error' });

    const answered = collectLines('agy', [step, result('Here it is.')]);
    expect(answered.at(-1)).toMatchObject({ type: 'run.completed', status: 'success' });
  });

  it('tells the model not to run commands unless it has full access', () => {
    const prompt = (permissionMode: 'auto' | 'turbo') =>
      adapter.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode }).stdinPrompt;
    expect(prompt('auto')).toContain('Do not run commands');
    expect(prompt('turbo')).toBe('hi');
  });

  it('allows one command for one run and keeps the rules of the user', () => {
    const { args } = adapter.buildRunSpec({ cwd: '.', prompt: 'hi', allowCommand: 'npm test' });
    expect(args[args.indexOf('--settings') + 1]).toContain('command(npm test)');
    expect(args).not.toContain('--dangerously-skip-permissions');
    expect(adapter.buildRunSpec({ cwd: '.', prompt: 'hi' }).args).not.toContain('--settings');

    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kumpanya-agy-'));
    const folder = path.join(home, '.gemini', 'antigravity-cli');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'settings.json'),
      JSON.stringify({ permissions: { allow: ['command(git)'], deny: ['command(rm)'] } }),
    );
    expect(JSON.parse(allowOneCommand('npm test', home))).toEqual({
      permissions: { allow: ['command(git)', 'command(npm test)'], deny: ['command(rm)'] },
    });
    fs.rmSync(home, { recursive: true });
  });

  it('parses init, step_update deltas/tools, and result envelope with usage', () => {
    const events = collectLines('agy', [
      JSON.stringify({
        event: 'init',
        init: { conversation_id: 'agy-1', model: 'gemini-4-neon-high' },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: { conversation_id: 'agy-1', thinking_delta: 'Checking files...' },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          tool_call: { call_id: 'tc-1', name: 'read_file', input: { path: 'src/app.ts' } },
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          tool_result: { call_id: 'tc-1', status: 'ok', output: 'export const ok = true;' },
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: { text_delta: 'Looks ' },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: { text_delta: 'good.' },
      }),
      JSON.stringify({
        event: 'result',
        result: {
          conversation_id: 'agy-1',
          status: 'SUCCESS',
          response: 'Looks good.',
          duration_seconds: 1.5,
          usage: {
            input_tokens: 400,
            cache_read_tokens: 120,
            output_tokens: 55,
          },
        },
      }),
    ]);

    expect(events.find((e) => e.type === 'session.started')).toMatchObject({
      sessionId: 'agy-1',
      model: 'gemini-4-neon-high',
    });
    expect(events.find((e) => e.type === 'thinking.completed')).toMatchObject({
      text: 'Checking files...',
    });
    expect(events.find((e) => e.type === 'tool.started')).toMatchObject({
      callId: 'tc-1',
      toolName: 'read_file',
      kind: 'file_read',
      input: { path: 'src/app.ts' },
    });
    expect(events.find((e) => e.type === 'tool.completed')).toMatchObject({
      callId: 'tc-1',
      toolName: 'read_file',
      status: 'ok',
      output: 'export const ok = true;',
    });
    expect(events.find((e) => e.type === 'text.completed')).toMatchObject({
      text: 'Looks good.',
    });
    expect(events.find((e) => e.type === 'usage.reported')).toMatchObject({
      inputTokens: 400,
      cachedInputTokens: 120,
      outputTokens: 55,
    });
    expect(events.find((e) => e.type === 'run.completed')).toMatchObject({
      status: 'success',
      finalText: 'Looks good.',
      sessionId: 'agy-1',
    });
  });

  it('reads conversation_id from top-level init event envelope', () => {
    const events = collectLines('agy', [
      JSON.stringify({
        event: 'init',
        conversation_id: 'agy-top-1',
        init: { cwd: '.' },
      }),
    ]);
    expect(events.find((e) => e.type === 'session.started')).toMatchObject({
      sessionId: 'agy-top-1',
    });
  });

  it('handles result error envelopes and non-streamed response text', () => {
    const events = collectLines('agy', [
      JSON.stringify({
        event: 'result',
        result: {
          conversation_id: 'agy-err',
          status: 'ERROR',
          error: 'Quota exceeded',
          response: '',
        },
      }),
    ]);
    expect(events.find((e) => e.type === 'error')).toMatchObject({
      severity: 'fatal',
      message: 'Quota exceeded',
    });
    expect(events.find((e) => e.type === 'run.completed')).toMatchObject({
      status: 'error',
      exitCode: 1,
      sessionId: 'agy-err',
    });
  });
});

describe('opencode & copilot adapters', () => {
  it('omits --auto for opencode verify and omits --allow-all-tools for copilot verify', () => {
    const oc = getAdapter('opencode');
    expect(oc.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode: 'auto' }).args).toContain('--auto');
    expect(oc.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode: 'plan' }).args).not.toContain('--auto');
    expect(oc.buildVerifySpec({ cwd: '.', prompt: 'verify' }).args).not.toContain('--auto');

    const cp = getAdapter('copilot');
    expect(cp.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode: 'auto' }).args).toContain('--allow-all-tools');
    expect(cp.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode: 'plan' }).args).toContain('--plan');
    expect(cp.buildRunSpec({ cwd: '.', prompt: 'hi', permissionMode: 'plan' }).args).not.toContain('--allow-all-tools');
    const cpVerify = cp.buildVerifySpec({ cwd: '.', prompt: 'verify' }).args;
    expect(cpVerify).toContain('--plan');
    expect(cpVerify).not.toContain('--allow-all-tools');
  });

  it('parses opencode and copilot JSON events with stderr fallback', () => {
    const ocEvents = collectLines('opencode', [
      'plain log',
      JSON.stringify({ type: 'step_start', sessionID: 'oc-1' }),
      JSON.stringify({
        type: 'tool_use',
        sessionID: 'oc-1',
        part: {
          callID: 'c1',
          tool: 'bash',
          state: { status: 'completed', input: { command: 'ls' }, output: 'README.md' },
        },
      }),
      JSON.stringify({
        type: 'text',
        sessionID: 'oc-1',
        part: { id: 't1', text: 'Done' },
      }),
      JSON.stringify({
        type: 'step_finish',
        sessionID: 'oc-1',
        part: { tokens: { input: 50, output: 10, cache: { read: 5 } }, cost: 0.01 },
      }),
    ]);
    expect(ocEvents.some((e) => e.type === 'stderr.line')).toBe(true);
    expect(ocEvents.find((e) => e.type === 'session.started')).toMatchObject({
      sessionId: 'oc-1',
    });
    expect(ocEvents.find((e) => e.type === 'tool.completed')).toMatchObject({
      callId: 'c1',
      status: 'ok',
    });
    expect(ocEvents.find((e) => e.type === 'usage.reported')).toMatchObject({
      inputTokens: 50,
      outputTokens: 10,
      cachedInputTokens: 5,
      costUsd: 0.01,
    });

    const cpEvents = collectLines('copilot', [
      JSON.stringify({ type: 'session.start', data: { sessionId: 'cp-1' } }),
      JSON.stringify({
        type: 'tool.execution_start',
        data: { toolCallId: 'tc-1', toolName: 'shell', arguments: { cmd: 'pwd' } },
      }),
      JSON.stringify({
        type: 'tool.execution_complete',
        data: { toolCallId: 'tc-1', success: true, result: '/repo' },
      }),
      JSON.stringify({
        type: 'assistant.message',
        data: { messageId: 'cm-1', content: 'Verified.' },
      }),
    ]);
    expect(cpEvents.find((e) => e.type === 'session.started')).toMatchObject({
      sessionId: 'cp-1',
    });
    expect(cpEvents.find((e) => e.type === 'tool.started')).toMatchObject({
      callId: 'tc-1',
      toolName: 'shell',
    });
    expect(cpEvents.find((e) => e.type === 'tool.completed')).toMatchObject({
      callId: 'tc-1',
      status: 'ok',
      output: '/repo',
    });
    expect(cpEvents.find((e) => e.type === 'text.completed')).toMatchObject({
      text: 'Verified.',
    });
  });
});

describe('verify-prompt', () => {
  it('exposes valid JSON schema string', () => {
    const schema = JSON.parse(VERIFICATION_JSON_SCHEMA) as { required: string[] };
    expect(schema.required).toEqual(['verdict', 'summary', 'issues']);
  });

  it('filters lockfiles and binary diffs and enforces the 100KB patch cap', () => {
    const largeBody = '+' + 'x'.repeat(110 * 1024);
    const diff: DiffResult = {
      files: [
        { path: 'src/small.ts', status: 'M', added: 1, removed: 0, binary: false },
        { path: 'pnpm-lock.yaml', status: 'M', added: 500, removed: 20, binary: false },
        { path: 'assets/logo.png', status: 'A', added: 0, removed: 0, binary: true },
        { path: 'src/huge.ts', status: 'A', added: 1, removed: 0, binary: false },
      ],
      patch: [
        'diff --git a/src/small.ts b/src/small.ts',
        '+export const a = 1;',
        'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml',
        '+lockfile-entry: true',
        'diff --git a/assets/logo.png b/assets/logo.png',
        'Binary files /dev/null and b/assets/logo.png differ',
        'diff --git a/src/huge.ts b/src/huge.ts',
        largeBody,
      ].join('\n'),
      totalAdded: 502,
      totalRemoved: 20,
      fingerprint: 'fp-1',
    };

    const prompt = buildVerifyPrompt({
      taskTitle: 'Add helper',
      originalPrompt: 'Add export a',
      diff,
      includeTests: false,
    });

    expect(prompt).toContain('+export const a = 1;');
    expect(prompt).toContain('## How to judge');
    expect(prompt).not.toContain('review before this one');
    expect(
      buildVerifyPrompt({ taskTitle: 'a', originalPrompt: 'a', diff, earlierFindings: '- **Old point**' }),
    ).toContain('- **Old point**');
    expect(prompt).not.toContain('+lockfile-entry: true');
    expect(prompt).not.toContain('x'.repeat(1000));
    expect(prompt).toContain('Omitted lockfiles (1): pnpm-lock.yaml');
    expect(prompt).toContain('Omitted binary files (1): assets/logo.png');
    expect(prompt).toContain('Omitted due to 100KB diff cap (1): src/huge.ts');
  });

  it('parses raw JSON, fenced JSON, embedded JSON, and falls back gracefully', () => {
    const valid = {
      verdict: 'pass' as const,
      summary: 'Everything looks solid.',
      issues: [],
    };

    expect(parseVerifyOutput(JSON.stringify(valid))).toEqual(valid);
    // Antigravity gives its answer twice.
    expect(parseVerifyOutput(`${JSON.stringify(valid)}\n${JSON.stringify(valid)}\n`)).toEqual(valid);

    expect(
      parseVerifyOutput(`Here is my review:\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\`\nDone.`),
    ).toEqual(valid);

    const withIssues = {
      verdict: 'fail' as const,
      summary: 'Found a bug.',
      issues: [
        {
          severity: 'blocker' as const,
          file: 'src/a.ts',
          line: 12,
          title: 'Null deref',
          detail: 'Checks missing before dereferencing value.',
        },
      ],
    };
    expect(
      parseVerifyOutput(`Note: {not json} -> ${JSON.stringify(withIssues)}`),
    ).toEqual(withIssues);

    const fallback = parseVerifyOutput('Sorry, I could not format JSON.');
    expect(fallback).toEqual({
      verdict: 'concerns',
      summary: 'Sorry, I could not format JSON.',
      isUnreadable: true,
      issues: [],
    });

    expect(parseVerifyOutput('   ').summary).toBe('Verifier returned unparseable output.');
  });
});

describe('RunProcessManager', () => {
  it('strips ELECTRON_RUN_AS_NODE, buffers UTF-8 lines, delivers stdin, and flushes trailing line', async () => {
    const manager = new RunProcessManager();
    const stdoutLines: string[] = [];
    const stderrLines: string[] = [];

    const script = [
      'let data = "";',
      'process.stdin.setEncoding("utf8");',
      'process.stdin.on("data", (c) => data += c);',
      'process.stdin.on("end", () => {',
      '  process.stdout.write(JSON.stringify({ prompt: data, electron: process.env.ELECTRON_RUN_AS_NODE ?? null, noColor: process.env.NO_COLOR }) + "\\r\\n");',
      '  process.stdout.write("trailing-partial");',
      '});',
    ].join('');

    const prevElectron = process.env['ELECTRON_RUN_AS_NODE'];
    process.env['ELECTRON_RUN_AS_NODE'] = '1';

    try {
      const code = await new Promise<number | null>((resolve, reject) => {
        manager.start({
          runId: 'proc-test-1',
          command: process.execPath,
          args: ['-e', script],
          cwd: process.cwd(),
          stdinPrompt: 'hello 🌍',
          onStdoutLine: (l) => stdoutLines.push(l),
          onStderrLine: (l) => stderrLines.push(l),
          onClose: (exitCode) => resolve(exitCode),
          onError: reject,
        });
      });

      expect(code).toBe(0);
      expect(stderrLines).toEqual([]);
      expect(stdoutLines).toHaveLength(2);
      expect(JSON.parse(stdoutLines[0]!)).toEqual({
        prompt: 'hello 🌍',
        electron: null,
        noColor: '1',
      });
      expect(stdoutLines[1]).toBe('trailing-partial');
      expect(manager.isRunning('proc-test-1')).toBe(false);
    } finally {
      if (prevElectron === undefined) {
        delete process.env['ELECTRON_RUN_AS_NODE'];
      } else {
        process.env['ELECTRON_RUN_AS_NODE'] = prevElectron;
      }
    }
  });
});

describe('model selection flags and orchestration prompt helpers', () => {
  it('passes model flags cleanly across all 5 adapters in run and verify modes', () => {
    expect(getAdapter('claude').buildRunSpec({ cwd: '.', prompt: 'hi', model: 'opus' }).args).toEqual(
      expect.arrayContaining(['--model', 'opus']),
    );
    expect(getAdapter('claude').buildVerifySpec({ cwd: '.', prompt: 'v', model: 'sonnet' }).args).toEqual(
      expect.arrayContaining(['--model', 'sonnet']),
    );
    expect(getAdapter('codex').buildRunSpec({ cwd: '.', prompt: 'hi', model: 'gpt-5.4' }).args).toEqual(
      expect.arrayContaining(['-m', 'gpt-5.4']),
    );
    expect(
      getAdapter('codex').buildRunSpec({ cwd: '.', prompt: 'hi', sessionId: 't1', model: 'o3' }).args,
    ).toEqual(expect.arrayContaining(['-m', 'o3']));
    expect(getAdapter('codex').buildVerifySpec({ cwd: '.', prompt: 'v', model: 'gpt-5.4' }).args).toEqual(
      expect.arrayContaining(['-m', 'gpt-5.4']),
    );
    expect(
      getAdapter('agy').buildRunSpec({ cwd: '.', prompt: 'hi', model: 'gemini-4-neon-high' }).args,
    ).toEqual(expect.arrayContaining(['--model', 'gemini-4-neon-high']));
    expect(
      getAdapter('opencode').buildRunSpec({ cwd: '.', prompt: 'hi', model: 'openai/gpt-5' }).args,
    ).toEqual(expect.arrayContaining(['-m', 'openai/gpt-5']));
    expect(
      getAdapter('copilot').buildRunSpec({ cwd: '.', prompt: 'hi', model: 'gpt-5' }).args,
    ).toEqual(expect.arrayContaining(['--model', 'gpt-5']));
  });

  it('builds orchestration prompt and parses raw, fenced, and invalid planner outputs', () => {
    const prompt = buildOrchestrationPlanPrompt({
      projectName: 'demo',
      baseBranch: 'main',
      goal: 'Split API and UI updates',
      repoFiles: ['src/api.ts', 'src/ui.tsx'],
      crew: [],
      clis: [],
    });
    expect(prompt).toContain('READ-ONLY');
    expect(prompt).toContain('src/api.ts');
    expect(prompt).toContain('Split API and UI updates');

    const raw = parseOrchestrationPlan(
      JSON.stringify({
        summary: 'Two disjoint tasks',
        subtasks: [
          { title: 'API', ownedPaths: ['src/api.ts'], prompt: 'Update api', provider: 'codex' },
          { title: 'UI', ownedPaths: ['src/ui.tsx'], prompt: 'Update ui', provider: 'made up' },
        ],
      }),
      'fallback',
    );
    expect(raw.subtasks).toHaveLength(2);
    expect(raw.subtasks.map((s) => s.provider)).toEqual(['codex', null]);

    const fenced = parseOrchestrationPlan(
      'Here is the plan:\n```json\n{"summary":"One","subtasks":[{"title":"Only","ownedPaths":["a.ts"],"prompt":"do a"}]}\n```',
      'fallback',
    );
    expect(fenced.subtasks).toHaveLength(1);
    expect(fenced.subtasks[0]?.title).toBe('Only');

    const fallback = parseOrchestrationPlan('not json at all', 'Fallback goal');
    expect(fallback.subtasks).toHaveLength(1);
    expect(fallback.subtasks[0]?.prompt).toBe('Fallback goal');
    expect(fallback.structured).toBe(false);
  });
});

describe('CLI model discovery parsers', () => {
  it('parses Claude model catalog with main before overflow and excludes deprecated/hidden', () => {
    const raw = JSON.stringify({
      version: 2,
      fetchedAt: 1798534903542,
      catalog: {
        surface: 'cc',
        config: {
          id: 'cc',
          models: [
            {
              id: 'claude-opus-5-5',
              name: 'Opus 5.5',
              short_name: 'Opus',
              section: 'overflow',
            },
            {
              id: 'claude-opus-5-6',
              name: 'Opus 5.6',
              short_name: 'Opus',
              section: 'main',
              description: 'For complex work',
              thinking: {
                effort_options: [
                  { id: 'low' },
                  { id: 'medium' },
                  { id: 'high' },
                  { id: 'xhigh' },
                  { id: 'max' },
                ],
              },
            },
            {
              id: 'claude-sonnet-4-6',
              name: 'Sonnet 4.6',
              section: 'deprecated',
            },
            {
              id: 'claude-hidden',
              name: 'Hidden',
              section: 'main',
              hidden: true,
            },
          ],
        },
      },
    });

    expect(parseClaudeCatalogJson(raw)).toEqual([
      {
        id: 'claude-opus-5-6',
        label: 'Opus 5.6',
        group: 'Recommended',
        description: 'For complex work',
        effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
      },
      {
        id: 'claude-opus-5-5',
        label: 'Opus 5.5',
        group: 'More',
        effortLevels: [],
      },
    ]);
    expect(parseClaudeCatalogJson('{not-json')).toEqual([]);
  });

  it('parses Claude --help --model quoted aliases', () => {
    const help = [
      'Options:',
      '  --model <model>                       Model for the current session. Use an',
      "                                        alias for the latest model (e.g.",
      "                                        'fable', 'opus', or 'sonnet') or a",
      "                                        model's full name.",
      '  -p, --print                           Print response',
    ].join('\n');

    expect(parseClaudeHelpAliases(help)).toEqual([
      { id: 'fable', label: 'Fable', group: 'Aliases' },
      { id: 'opus', label: 'Opus', group: 'Aliases' },
      { id: 'sonnet', label: 'Sonnet', group: 'Aliases' },
    ]);
  });

  it('parses Codex models_cache.json filtering hidden entries and sorting by priority', () => {
    const raw = JSON.stringify({
      models: [
        { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list', priority: 9 },
        { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide', priority: 1 },
        {
          slug: 'gpt-6.3-astra',
          display_name: 'GPT-6.3-Astra',
          visibility: 'list',
          priority: 2,
          default_reasoning_level: 'low',
          supported_reasoning_levels: [
            { effort: 'low' },
            { effort: 'medium' },
            { effort: 'ultra' },
          ],
        },
        { slug: 'gpt-no-priority', display_name: 'No Priority', visibility: 'list' },
      ],
    });

    expect(parseCodexModelsCacheJson(raw)).toEqual([
      {
        id: 'gpt-6.3-astra',
        label: 'GPT-6.3-Astra',
        effortLevels: ['low', 'medium', 'ultra'],
        defaultEffort: 'low',
      },
      { id: 'gpt-6-luna', label: 'GPT-6-Luna' },
      { id: 'gpt-no-priority', label: 'No Priority' },
    ]);
  });

  it('makes one model of the levels that agy lists', () => {
    const raw = [
      'Fetching available models...',
      'gemini-4-neon-high\tGemini Neon (High)',
      'gemini-4-neon-xhigh\tGemini Neon (XHigh)',
      'gemini-4-neon-low\tGemini Neon (Low)',
      'gemini-pro-orchestrator-neon\tOrchestrator (Neon)',
      'claude-opus-5-5-low\tClaude Opus 5.5 (Low)',
      'claude-opus-5-5-medium\tClaude Opus 5.5 (Medium)',
      '',
    ].join('\n');

    expect(parseAgyModelsOutput(raw)).toEqual([
      { id: 'gemini-4-neon-high', label: 'Gemini Neon', group: 'Gemini', effortLevels: ['low', 'high', 'xhigh'], defaultEffort: 'high' },
      { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', group: 'Orchestrator', effortLevels: [] },
      { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5', group: 'Claude', effortLevels: ['low', 'medium'], defaultEffort: 'medium' },
    ]);
  });

  it('puts the chosen level into the name of an agy model', () => {
    const argsFor = (model: string | undefined, effort?: 'low' | 'none') =>
      getAdapter('agy').buildRunSpec({ cwd: '.', prompt: 'hi', model, effort }).args.join(' ');
    expect(argsFor('gemini-4-neon-high', 'low')).toContain('--model gemini-4-neon-low');
    expect(argsFor('gemini-4-neon-high', 'low')).not.toContain('--effort');
    expect(argsFor('gemini-4-neon-high')).toContain('--model gemini-4-neon-high');
    expect(argsFor('gemini-4-neon-high', 'none')).toContain('--model gemini-4-neon-high');
    expect(argsFor('gemini-4-neon-high', 'none')).not.toContain('--effort');
    expect(argsFor('my-model', 'low')).toContain('--model my-model --effort low');
    expect(argsFor(undefined, 'low')).toContain('--effort low');
  });

  it('parses OpenCode models output stripping ANSI codes and grouping by provider', () => {
    const raw = [
      '',
      '\u001b[32mllamacpp/qwen3.6-35b\u001b[0m',
      'opencode/deepseek-v4.1-flash-free',
      'some warning message with spaces',
      '   ',
    ].join('\n');

    expect(parseOpencodeModelsOutput(raw)).toEqual([
      { id: 'llamacpp/qwen3.6-35b', label: 'qwen3.6-35b', group: 'llamacpp' },
      { id: 'opencode/deepseek-v4.1-flash-free', label: 'deepseek-v4.1-flash-free', group: 'opencode' },
    ]);
  });

  it('parses Copilot help config strictly under the model section, orders groups, and prepends auto', () => {
    const raw = [
      '  `stayInAutopilot`: whether to stay in autopilot mode.',
      '  `model`: AI model to use for Copilot CLI; can be changed with /model.',
      '    - "claude-sonnet-5.5"',
      '    - "gpt-6.1-sol"',
      '    - "mai-code-1.1-flash"',
      '    - "gemini-4-argon"',
      '    - "grok-4.7"',
      '    - "kimi-k3"',
      '',
      '  `contextTier`: context window tier.',
      '    - "should-not-match"',
    ].join('\n');

    expect(parseCopilotHelpConfig(raw)).toEqual([
      {
        id: 'auto',
        label: 'Auto',
        group: 'Default',
        description: 'Let Copilot pick automatically',
      },
      { id: 'claude-sonnet-5.5', label: 'claude-sonnet-5.5', group: 'Claude' },
      { id: 'gpt-6.1-sol', label: 'gpt-6.1-sol', group: 'OpenAI' },
      { id: 'gemini-4-argon', label: 'gemini-4-argon', group: 'Gemini' },
      { id: 'grok-4.7', label: 'grok-4.7', group: 'xAI' },
      { id: 'mai-code-1.1-flash', label: 'mai-code-1.1-flash', group: 'Other' },
      { id: 'kimi-k3', label: 'kimi-k3', group: 'Other' },
    ]);
  });
});

describe('CLI usage parsers', () => {
  it('parses agy usage --json ordering 5h before weekly and handling expired reset', () => {
    const now = Date.parse('2026-12-29T10:00:00.000Z');
    const raw = JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                {
                  id: 'gemini-weekly',
                  name: 'Weekly Limit Remaining',
                  window: 'weekly',
                  remaining_fraction: 0.85,
                  reset_time: '2027-01-05T00:00:00Z',
                },
                {
                  id: 'gemini-5h',
                  name: 'Five Hour Limit Remaining',
                  window: '5h',
                  remaining_fraction: 0.46,
                  reset_time: '2026-12-29T13:00:00Z',
                },
              ],
            },
            {
              name: 'Claude and GPT models',
              buckets: [
                {
                  id: '3p-weekly',
                  name: 'Weekly Limit Remaining',
                  window: 'weekly',
                  remaining_fraction: 0.44,
                  reset_time: '2026-12-29T09:00:00Z',
                },
                {
                  id: '3p-5h',
                  name: 'Five Hour Limit Remaining',
                  window: '5h',
                  remaining_fraction: 1,
                },
              ],
            },
          ],
        },
      },
    });

    const result = parseAgyUsageJson(raw, now);
    expect(result.provider).toBe('agy');
    expect(result.source).toBe('cli_stats');
    expect(result.windows).toEqual([
      {
        id: 'gemini-5h',
        label: 'Gemini · 5h',
        usedPercent: 54,
        remainingPercent: 46,
        resetsAt: '2026-12-29T13:00:00Z',
        windowReset: false,
      },
      {
        id: 'gemini-weekly',
        label: 'Gemini · weekly',
        usedPercent: 15,
        remainingPercent: 85,
        resetsAt: '2027-01-05T00:00:00Z',
        windowReset: false,
      },
      {
        id: '3p-5h',
        label: 'Claude / GPT · 5h',
        usedPercent: 0,
        remainingPercent: 100,
        windowReset: false,
      },
      {
        id: '3p-weekly',
        label: 'Claude / GPT · weekly',
        usedPercent: 0,
        remainingPercent: 100,
        resetsAt: '2026-12-29T09:00:00Z',
        windowReset: true,
      },
    ]);
  });
  it('parses Claude cachedUsageUtilization with active and expired windows', () => {
    const now = Date.parse('2026-12-29T10:00:00.000Z');
    const raw = JSON.stringify({
      secretToken: 'should-not-leak',
      cachedUsageUtilization: {
        fetchedAtMs: now - 60_000,
        utilization: {
          five_hour: {
            utilization: 2,
            utilization_precise: 1.2,
            resets_at: '2026-12-29T09:00:00.000Z',
          },
          seven_day: {
            utilization: 32,
            utilization_precise: 32,
            resets_at: '2027-01-01T04:00:00.000Z',
          },
          seven_day_opus: null,
        },
      },
    });
    const result = parseClaudeUsageJson(raw, now);
    expect(result.source).toBe('quota_cache');
    expect(result.windows).toEqual([
      {
        id: 'five_hour',
        label: '5-hour session',
        usedPercent: 0,
        remainingPercent: 100,
        resetsAt: '2026-12-29T09:00:00.000Z',
        windowReset: true,
      },
      {
        id: 'seven_day',
        label: '7-day weekly',
        usedPercent: 32,
        remainingPercent: 68,
        resetsAt: '2027-01-01T04:00:00.000Z',
        windowReset: false,
      },
    ]);
  });

  it('parses Codex rollout rate_limits including expired reset and plan_type', () => {
    const now = Date.parse('2026-12-29T10:00:00.000Z');
    const jsonl = [
      JSON.stringify({ timestamp: '2026-12-29T09:00:00.000Z', payload: { type: 'other' } }),
      JSON.stringify({
        timestamp: '2026-12-29T09:30:00.000Z',
        payload: {
          rate_limits: {
            plan_type: 'plus',
            primary: {
              used_percent: 45,
              window_minutes: 300,
              resets_at: Math.floor((now - 10_000) / 1000),
            },
            secondary: {
              used_percent: 12,
              window_minutes: 10080,
              resets_at: Math.floor((now + 86_400_000) / 1000),
            },
          },
        },
      }),
    ].join('\n');

    const result = parseCodexRolloutRateLimits(jsonl, now);
    expect(result.source).toBe('session_log');
    expect(result.plan).toBe('Plus');
    expect(result.windows[0]?.windowReset).toBe(true);
    expect(result.windows[0]?.remainingPercent).toBe(100);
    expect(result.windows[1]?.label).toBe('7-day limit');
    expect(result.windows[1]?.usedPercent).toBe(12);
    expect(result.windows[1]?.remainingPercent).toBe(88);
  });

  it('parses OpenCode stats JSON with noisy preamble', () => {
    const raw = [
      'Loading stats...',
      JSON.stringify({
        range: { from: 1793806614149, to: 1798537728981 },
        sessions: 160,
        prompts: 191,
        tokens: {
          input: 1000,
          output: 200,
          reasoning: 300,
          cache: { read: 500, write: 0 },
        },
        cost: 0,
      }),
    ].join('\n');
    const result = parseOpencodeStatsJson(raw);
    expect(result.source).toBe('cli_stats');
    expect(result.metrics).toEqual({
      periodLabel: 'All time',
      sessions: 160,
      requests: 191,
      inputTokens: 1000,
      outputTokens: 200,
      totalTokens: 2000,
      costUsd: 0,
    });
  });
});

describe('CLI adapter effort flags', () => {
  it('wires effort flags across all 5 adapters correctly', () => {
    expect(
      getAdapter('claude').buildRunSpec({ cwd: '.', prompt: 'hi', effort: 'xhigh' }).args,
    ).toEqual(expect.arrayContaining(['--effort', 'xhigh']));

    const codexFresh = getAdapter('codex').buildRunSpec({
      cwd: '.',
      prompt: 'hi',
      effort: 'ultra',
    }).args;
    expect(codexFresh).toEqual(expect.arrayContaining(['-c', 'model_reasoning_effort="ultra"']));
    expect(codexFresh[codexFresh.length - 1]).toBe('-');

    const codexResume = getAdapter('codex').buildRunSpec({
      cwd: '.',
      prompt: 'hi',
      sessionId: 'sess-1',
      effort: 'high',
    }).args;
    expect(codexResume).toEqual(expect.arrayContaining(['-c', 'model_reasoning_effort="high"']));
    expect(codexResume[codexResume.length - 1]).toBe('-');

    expect(
      getAdapter('agy').buildRunSpec({ cwd: '.', prompt: 'hi', effort: 'max' }).args,
    ).toEqual(expect.arrayContaining(['--effort', 'max']));

    expect(
      getAdapter('copilot').buildRunSpec({ cwd: '.', prompt: 'hi', effort: 'minimal' }).args,
    ).toEqual(expect.arrayContaining(['--reasoning-effort', 'minimal']));

    expect(
      getAdapter('opencode').buildRunSpec({
        cwd: '.',
        prompt: 'hi',
        model: 'opencode/big-pickle',
        effort: 'high',
      }).args,
    ).toEqual(expect.arrayContaining(['-m', 'opencode/big-pickle#high']));

    expect(
      getAdapter('opencode').buildRunSpec({
        cwd: '.',
        prompt: 'hi',
        model: 'opencode/big-pickle#low',
        effort: 'high',
      }).args,
    ).toEqual(expect.arrayContaining(['-m', 'opencode/big-pickle#low']));

    expect(
      getAdapter('opencode').buildRunSpec({
        cwd: '.',
        prompt: 'hi',
        effort: 'high',
      }).args,
    ).not.toContain('-m');
  });
});
