import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Bot } from '@kumpanya/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { startDaemon } from '../src/server/daemon.js';
import {
  discoverSkills,
  extractBotMentions,
  extractSkillInvocations,
} from '../src/skills/discover.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  }
});

function makeFakeClaudeEcho(binDir: string, captureFile: string): string {
  const jsPath = path.join(binDir, 'fake-claude-echo.js');
  const cmdPath = path.join(binDir, 'fake-claude-echo.cmd');
  const script = `
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('--version') || args.includes('-v')) {
  console.log('2.0.0-fake');
  process.exit(0);
}
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(captureFile)}, input, 'utf8');
  const emit = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  emit({ type: 'system', subtype: 'init', session_id: 'bot-sess-99', model: 'claude-sonnet-4-6' });
  emit({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Done.' }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, session_id: 'bot-sess-99', total_cost_usd: 0.01, duration_ms: 50, result: 'Done.' });
  process.exit(0);
});
`;
  fs.writeFileSync(jsPath, script, 'utf8');
  if (process.platform === 'win32') {
    fs.writeFileSync(cmdPath, `@echo off\r\n"${process.execPath}" "${jsPath}" %*\r\n`, 'utf8');
    return cmdPath;
  }
  fs.writeFileSync(jsPath, `#!/usr/bin/env node\n${script}`, { mode: 0o755 });
  return jsPath;
}

describe('skill discovery and prompt parsing', () => {
  it('discovers project and global skills, parses frontmatter, and lets project override global', () => {
    const root = makeTempDir('kumpanya-skills-');
    const kumpanyaHome = path.join(root, 'kumpanya-home');
    const homeDir = path.join(root, 'home');
    const projectDir = path.join(root, 'project');

    fs.mkdirSync(path.join(projectDir, '.agents', 'skills', 'repo-audit'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, '.agents', 'skills', 'repo-audit', 'SKILL.md'),
      `---\nname: repo-audit\ndescription: "Project audit guide"\n---\n# Repo Audit\nBody here.\n`,
      'utf8',
    );

    fs.mkdirSync(path.join(kumpanyaHome, 'skills', 'repo-audit'), { recursive: true });
    fs.writeFileSync(
      path.join(kumpanyaHome, 'skills', 'repo-audit', 'SKILL.md'),
      `---\nname: repo-audit\ndescription: Global version should be overridden\n---\nGlobal body.\n`,
      'utf8',
    );

    fs.mkdirSync(path.join(homeDir, '.claude', 'skills', 'animate'), { recursive: true });
    fs.writeFileSync(
      path.join(homeDir, '.claude', 'skills', 'animate', 'SKILL.md'),
      `---\nname: animate\ndescription: >\n  Build smooth web animations\n  with CSS transforms.\n---\n# Animate\n`,
      'utf8',
    );

    fs.mkdirSync(path.join(homeDir, '.agents', 'skills', 'no-frontmatter'), { recursive: true });
    fs.writeFileSync(
      path.join(homeDir, '.agents', 'skills', 'no-frontmatter', 'SKILL.md'),
      `# Heading\n\nFallback description line.\n`,
      'utf8',
    );

    const skills = discoverSkills({ projectPath: projectDir, kumpanyaHome, homeDir });
    const byName = new Map(skills.map((s) => [s.name, s]));

    expect(byName.get('repo-audit')?.source).toBe('project');
    expect(byName.get('repo-audit')?.description).toBe('Project audit guide');
    expect(byName.get('animate')?.source).toBe('global');
    expect(byName.get('animate')?.description).toBe('Build smooth web animations with CSS transforms.');
    expect(byName.get('no-frontmatter')?.description).toBe('Fallback description line.');
  });

  it('extracts /skill invocations without matching file paths or URLs', () => {
    const prompt =
      'Please check src/api/client.ts and https://example.com/docs/foo then run /animate and /break-ui, /animate again.';
    expect(extractSkillInvocations(prompt)).toEqual(['animate', 'break-ui']);
  });

  it('extracts @bot mentions without matching emails or npm scopes', () => {
    const makeBot = (id: string, slug: string, name: string): Bot => ({
      id,
      slug,
      name,
      role: 'Helper',
      instructions: 'Help',
      provider: 'claude',
      permissionMode: 'plan',
      projectId: null,
      taskId: `t_${id}`,
      avatar: { body: 'round', eyes: 'two', head: 'antenna', mouth: 'smile', color: '#7296d8' },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const bots = [
      makeBot('b1', 'scout', 'Scout'),
      makeBot('b2', 'bug-hunter', 'Bug Hunter'),
    ];

    const prompt = 'Email user@example.com about @kumpanya/protocol, then ask @scout and @bug-hunter.';
    expect(extractBotMentions(prompt, bots).map((b) => b.id)).toEqual(['b1', 'b2']);
  });

  it('serves skill.list and routes @bot + /skill prompts without overwriting parent task state', async () => {
    const root = makeTempDir('kumpanya-daemon-skills-');
    const kumpanyaHome = path.join(root, 'kumpanya-home');
    const binDir = path.join(root, 'bin');
    const captureFile = path.join(root, 'captured-stdin.txt');
    fs.mkdirSync(kumpanyaHome, { recursive: true });
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(path.join(kumpanyaHome, 'skills', 'repo-audit'), { recursive: true });
    fs.writeFileSync(
      path.join(kumpanyaHome, 'skills', 'repo-audit', 'SKILL.md'),
      `---\nname: repo-audit\ndescription: Audit repository issues\n---\nSKILL_AUDIT_MARKER\n`,
      'utf8',
    );

    const fakeClaude = makeFakeClaudeEcho(binDir, captureFile);
    const daemon = await startDaemon({ kumpanyaHome });
    const rpc = async <T>(method: string, params: unknown): Promise<T> => {
      const res = await fetch(`http://127.0.0.1:${daemon.port}/rpc`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${daemon.token}`,
        },
        body: JSON.stringify({ id: '1', method, params }),
      });
      const json = (await res.json()) as { ok: boolean; result: T; error?: { message: string } };
      if (!json.ok) throw new Error(json.error?.message ?? 'RPC failed');
      return json.result;
    };

    try {
      await rpc('settings.update', { cliOverrides: { claude: fakeClaude } });

      const skills = await rpc<Array<{ name: string; source: string }>>('skill.list', {});
      expect(skills.some((s) => s.name === 'repo-audit' && s.source === 'global')).toBe(true);

      const bot = await rpc<Bot>('bot.create', {
        name: 'Scout',
        role: 'Code reviewer',
        instructions: 'SCOUT_INSTRUCTION_MARKER',
        provider: 'claude',
        permissionMode: 'plan',
      });

      const chat = await rpc<{ id: string; provider: string; sessionId?: string }>('task.create', {
        projectId: null,
        kind: 'chat',
        title: 'General chat',
        provider: 'codex',
        useWorktree: false,
      });

      const prompt = '@Scout /repo-audit check retry logic';
      const run = await rpc<{ id: string; botId?: string; provider: string; prompt: string }>(
        'task.run',
        { taskId: chat.id, prompt },
      );

      expect(run.botId).toBe(bot.id);
      expect(run.provider).toBe('claude');
      expect(run.prompt).toBe(prompt);

      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && !fs.existsSync(captureFile)) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const captured = fs.readFileSync(captureFile, 'utf8');
      expect(captured).toContain('<bot-instructions name="Scout" role="Code reviewer">');
      expect(captured).toContain('SCOUT_INSTRUCTION_MARKER');
      expect(captured).toContain('<skill name="repo-audit"');
      expect(captured).toContain('SKILL_AUDIT_MARKER');

      const tasks = await rpc<Array<{ id: string; provider: string; sessionId?: string }>>(
        'task.list',
        {},
      );
      const updatedChat = tasks.find((t) => t.id === chat.id);
      expect(updatedChat?.provider).toBe('codex');
      expect(updatedChat?.sessionId).toBeUndefined();
    } finally {
      await daemon.close();
    }
  });
});
