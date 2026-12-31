import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCommandPrompt, collectEvidence, hideSecrets, parseCommandReply } from '../src/git/command-guess.js';

let repo: string;
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kumpanya-guess-'));
  execFileSync('git', ['init'], { cwd: repo, windowsHide: true });
});
afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

describe('collectEvidence', () => {
  it('shows the files about starting a project and never the values of env files', async () => {
    write('.gitignore', '.env\n');
    write('.env', 'IGNORED=one');
    write('apps/web/.env.local', 'OPEN=two');
    write('README.md', 'Run make up.');
    write('compose.yaml', 'POSTGRES_PASSWORD: hunter2\nurl: postgres://me:hunter3@db/app');
    write('apps/web/package.json', JSON.stringify({ scripts: { dev: 'vite' }, secretField: 'three' }));
    write('src/main.ts', 'const four = 4;');
    const { text, hasTests } = await collectEvidence(repo);
    expect(text).toContain('Run make up.');
    expect(text).toContain('"dev": "vite"');
    expect(text).toContain('src/main.ts');
    expect(text).not.toMatch(/IGNORED|OPEN=|hunter|three|const four/);
    expect(hasTests).toBe(false);
  });

  it('stays small in a large project', async () => {
    for (let i = 0; i < 30; i += 1) write(`packages/p${i}/README.md`, 'x'.repeat(9000));
    write('a.test.ts', '');
    const { text, hasTests } = await collectEvidence(repo);
    expect(text.length).toBeLessThan(23_000);
    expect(hasTests).toBe(true);
  });
});

describe('parseCommandReply', () => {
  const read = (reply: unknown, hasTests = true) =>
    parseCommandReply(typeof reply === 'string' ? reply : JSON.stringify(reply), { hasTests });

  it('reads JSON with text around it', () => {
    expect(read('Here:\n```json\n{"start":" make up ","reason":"From the\\n README"}\n```')).toEqual({
      command: 'make up',
      setup: '',
      test: '',
      reason: 'From the README',
      isProjectFault: false,
    });
  });

  it('drops commands that hide a second line and tests that do not exist', () => {
    expect(read({ start: 'npm run dev\nformat c:', setup: 5, test: 'npm test' }, false)).toMatchObject({
      command: '',
      setup: '',
      test: '',
    });
  });

  it('gives up on anything else', () => {
    expect(read('I cannot tell.')).toBeUndefined();
    expect(read('')).toBeUndefined();
  });
});

it('hides secrets in the output of a failed start', () => {
  expect(hideSecrets('apiKey="abc" DB_PASSWORD=x1 https://u:p@host port=3000')).toBe(
    'apiKey=(hidden) DB_PASSWORD=(hidden) https://(hidden)@host port=3000',
  );
  const failure = { taskId: 't', command: 'npm run dev', setup: '', output: 'missing script: dev TOKEN=q9' };
  const prompt = buildCommandPrompt('', true, failure);
  expect(prompt).toContain('missing script: dev');
  expect(prompt).not.toContain('q9');
});
